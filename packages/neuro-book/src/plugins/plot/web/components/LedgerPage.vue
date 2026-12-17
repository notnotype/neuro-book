<script setup lang="ts">
/**
 * 伏笔账本一页（docs/specs/plot/author-ui.md 输出 10–11；foreshadowing.md 输出 9）：
 * canon 交的页头、分段筛选、+ 新建伏笔、固定等高对齐表（名字与重要程度、阶段、上次提到、接下来、节点带含未排章、关联芯片区分物件与相关）。
 * 所有写入均经 `CanonReads.write`（窗口 `world.write` 协调层）；锚定浮层绑定打开快照 `{version, inputDigest, line, position, mode}`。
 */
import {computed, shallowRef} from "vue";

import {Badge, Button, FloatingWindow, Field, Input, SegmentedControl, Select} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorLedgerNode, AuthorLedgerRow, LedgerSegment} from "../../core/author/ledger";
import type {ForeshadowRelated} from "../../core/foreshadowing";
import {COMPONENT_IDS, ENTRY_TYPES} from "../../shared/declarations";
import type {AuthorOutputs, PlotAuthorClient} from "../author";
import {chapterIndex, chapterLabel, stageLabel} from "../labels";
import {NARROW_WIDTH, pagedNames, useContainerWidth} from "../page-shell";
import type {LedgerPageState} from "../pages";
import {usePlotText} from "../text";
import {formatCanonFailure, useBoundPopover} from "../write-queue";
import type {PopoverSnapshot} from "../write-queue";
import ForeshadowPopover from "./ForeshadowPopover.vue";
import type {EntryOption, ForeshadowPopoverTarget} from "./ForeshadowPopover.vue";
import NodeBand from "./NodeBand.vue";
import ReadFailure from "./ReadFailure.vue";

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    state: LedgerPageState;
    open: (id: string) => void;
}>();

const text = usePlotText();
const port = useText();
const state = props.state;
const PageHead = props.reads.PageHead;
const position = props.reads.usePosition(() => state.position);
const chaptersRead = props.reads.useRead("chapters", () => ({}));
const chapterItems = computed(() => chaptersRead.value?.data?.items ?? []);
const chapters = computed(() => chapterIndex(chapterItems.value));
const now = computed(() => {
    const at = position.value?.position;
    return at === undefined || at.kind === "initial" ? 0 : (chapters.value.get(at.chapter) ?? 0);
});
const mode = computed(() => (state.planned ? "planned" as const : "actual" as const));

type Page = AuthorOutputs["ledger"];
const list = props.reads.useExternalList<{readonly position: NonNullable<typeof position.value>["position"]; readonly mode: "actual" | "planned"; readonly segment: LedgerSegment}, Page>(
    "ledger",
    () => (position.value === null ? null : {position: position.value.position, mode: mode.value, segment: state.segment}),
    (input, cursor, limit) => props.client.call("ledger", {...input, ...(cursor === undefined ? {} : {cursor}), limit}),
    200,
);
const data = computed(() => list.state.value?.data);
const rows = computed(() => list.state.value?.items ?? []);
const SEGMENTS = {unpaid: "ledger.segments.unpaid", silent: "ledger.segments.silent", unplanned: "ledger.segments.unplanned", dropped: "ledger.segments.dropped", all: "ledger.segments.all"} as const;
const segments = computed(() => (["unpaid", "silent", "unplanned", "dropped", "all"] as const).map((value) => ({value, label: text(SEGMENTS[value]), count: data.value?.counts[value] ?? 0})));
const IMPORTANCE = {main: "ledger.importance.main", side: "ledger.importance.side", minor: "ledger.importance.minor"} as const;
const ROLES = {plant: "ledger.role.plant", echo: "ledger.role.echo", mislead: "ledger.role.mislead", partial: "ledger.role.partial", payoff: "ledger.role.payoff"} as const;
const stage = (row: AuthorLedgerRow): string => stageLabel(row.stage, row.dropped, text);
const importance = (row: AuthorLedgerRow): string => (row.importance !== null && row.importance in IMPORTANCE ? text(IMPORTANCE[row.importance as keyof typeof IMPORTANCE]) : "");
const last = (row: AuthorLedgerRow): string => (row.lastMentioned === null ? text("fmt.none") : chapterLabel(row.lastMentioned, chapters.value, text));
const next = (row: AuthorLedgerRow): {readonly text: string; readonly warning: boolean; readonly showUnplannedTag: boolean} => {
    if (row.next !== null) {
        return {
            text: text("ledger.next", {chapter: chapterLabel(row.next.chapter, chapters.value, text), role: text(ROLES[row.next.role])}),
            warning: false,
            showUnplannedTag: row.unplanned && !row.dropped,
        };
    }
    return row.stage === "paidOff" || row.dropped
        ? {text: text("fmt.none"), warning: false, showUnplannedTag: false}
        : {text: text("ledger.none"), warning: true, showUnplannedTag: false};
};
const names = computed(() => pagedNames(list.state.value));
const nameOf = (id: string): string => names.value[id]?.name ?? id;
const failure = computed(() => list.state.value?.error ?? null);
const remaining = computed(() => {
    const total = data.value?.counts[state.segment];
    return total === undefined ? null : Math.max(0, total - rows.value.length);
});
const root = shallowRef<HTMLElement | null>(null);
const width = useContainerWidth(root);

const blockedReason = computed(() => {
    if (state.planned) return text("ledger.plannedReadOnly");
    const reason = props.reads.writeBlocked.value;
    return reason === null ? "" : port.t(reason);
});
const canWrite = computed(() => blockedReason.value === "");

const currentSnapshot = computed<PopoverSnapshot | null>(() => {
    const stamp = data.value;
    const pos = position.value;
    if (stamp === undefined || pos === null) return null;
    return {
        version: stamp.version,
        inputDigest: stamp.inputDigest,
        line: stamp.line,
        position: state.position,
        mode: mode.value,
    };
});

/* ---------- 条目候选（用于答案 / 敏感物件 / 一般关联设定选择器，打开弹层时懒加载） ---------- */
const entryOptions = shallowRef<readonly EntryOption[]>([]);
const loadEntryOptions = async (): Promise<void> => {
    const res = await props.client.canonRead("findEntries", {query: "", limit: 200, ...(position.value === null ? {} : {position: position.value.position})});
    if (!res.ok) return;
    entryOptions.value = res.value.items.map((item) => ({id: item.id, name: item.name, kind: item.kind}));
};

/* ---------- 快照绑定锚定浮层 ---------- */
const popover = useBoundPopover<ForeshadowPopoverTarget>(
    () => currentSnapshot.value,
    (target) => {
        const row = rows.value.find((item) => item.id === target.row.id);
        if (row === undefined) return false;
        if (target.kind !== "edit-node") return true;
        const loc = target.node.editableTarget;
        return [...row.nodes, ...row.unscheduledNodes].some((n) => n.editableTarget.ownerId === loc.ownerId && n.editableTarget.tellingId === loc.tellingId && n.editableTarget.markIndex === loc.markIndex);
    },
);

const openEntryPopover = (row: AuthorLedgerRow, event: MouseEvent): void => {
    const snap = currentSnapshot.value;
    if (snap === null) return;
    void loadEntryOptions();
    popover.show({kind: "entry", row}, event.currentTarget instanceof HTMLElement ? event.currentTarget : null, snap);
};
const openAddNodePopover = (row: AuthorLedgerRow, anchor: HTMLElement | null): void => {
    const snap = currentSnapshot.value;
    if (snap === null) return;
    popover.show({kind: "add-node", row}, anchor, snap);
};
const openEditNodePopover = (row: AuthorLedgerRow, node: AuthorLedgerNode, anchor: HTMLElement | null): void => {
    const snap = currentSnapshot.value;
    if (snap === null) return;
    popover.show({kind: "edit-node", row, node}, anchor, snap);
};
const recheckPopover = (): void => {
    const snap = currentSnapshot.value;
    const prev = popover.target.value;
    if (snap === null || prev === null) return;
    const row = rows.value.find((item) => item.id === prev.row.id);
    if (row === undefined) {
        popover.close();
        return;
    }
    if (prev.kind === "edit-node") {
        const loc = prev.node.editableTarget;
        const node = [...row.nodes, ...row.unscheduledNodes].find((n) => n.editableTarget.ownerId === loc.ownerId && n.editableTarget.tellingId === loc.tellingId && n.editableTarget.markIndex === loc.markIndex);
        if (node === undefined) {
            popover.close();
            return;
        }
        popover.rebind(snap, {kind: "edit-node", row, node});
        return;
    }
    popover.rebind(snap, {...prev, row});
};

/* ---------- 新建伏笔窗口 ---------- */
const NONE = "__none__";
const createOpen = shallowRef(false);
const createSaving = shallowRef(false);
const createError = shallowRef("");
const createName = shallowRef("");
const createKind = shallowRef("setupPayoff");
const createImportance = shallowRef("side");
const createInterval = shallowRef("");
const createObjects = shallowRef<string[]>([]);
const createRelated = shallowRef<ForeshadowRelated[]>([]);
const pickCreateObj = shallowRef(NONE);
const pickCreateRel = shallowRef(NONE);
const pickCreateRelNote = shallowRef("");
const createWindow = shallowRef<{raise: () => void} | null>(null);

/** 与打开时的初值比较：改过任一项就算有没保存的改动，关窗先问“放弃没保存的修改？”。 */
const createDirty = computed(
    () => createName.value !== "" || createKind.value !== "setupPayoff" || createImportance.value !== "side" || createInterval.value !== ""
        || createObjects.value.length > 0 || createRelated.value.length > 0 || pickCreateObj.value !== NONE || pickCreateRel.value !== NONE || pickCreateRelNote.value !== "",
);

const openCreate = (): void => {
    if (!canWrite.value) return;
    if (createOpen.value) {
        createWindow.value?.raise();
        return;
    }
    createName.value = "";
    createKind.value = "setupPayoff";
    createImportance.value = "side";
    createInterval.value = "";
    createObjects.value = [];
    createRelated.value = [];
    pickCreateObj.value = NONE;
    pickCreateRel.value = NONE;
    pickCreateRelNote.value = "";
    createError.value = "";
    createOpen.value = true;
    void loadEntryOptions();
};

const kindOptions = computed(() => (["setupPayoff", "mystery", "prophecy", "motif"] as const).map((value) => ({value, label: text(`ledger.kind.${value}`)})));
const importanceOptions = computed(() => (["main", "side", "minor"] as const).map((value) => ({value, label: text(`ledger.importance.${value}`)})));
const createObjectOptions = computed(() => [
    {value: NONE, label: text("ledger.entryPickerPlaceholder")},
    ...entryOptions.value.filter((item) => !createObjects.value.includes(item.id)).map((item) => ({value: item.id, label: `${item.name} (${item.kind})`})),
]);
const createRelatedOptions = computed(() => [
    {value: NONE, label: text("ledger.entryPickerPlaceholder")},
    ...entryOptions.value.filter((item) => !createRelated.value.some((r) => r.id === item.id)).map((item) => ({value: item.id, label: `${item.name} (${item.kind})`})),
]);
const optionName = (id: string): string => entryOptions.value.find((item) => item.id === id)?.name ?? nameOf(id);

const submitCreate = async (): Promise<void> => {
    if (createSaving.value || !canWrite.value) return;
    const trimmed = createName.value.trim();
    if (trimmed === "") {
        createError.value = text("ledger.nameRequired");
        return;
    }
    const parsedInterval = createInterval.value.trim() === "" ? null : Number(createInterval.value.trim());
    if (parsedInterval !== null && (!Number.isInteger(parsedInterval) || parsedInterval < 1)) {
        createError.value = text("ledger.intervalPlaceholder");
        return;
    }
    createSaving.value = true;
    createError.value = "";
    try {
        const res = await props.reads.write("editEntries", {
            input: {
                requestId: `fs-create-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title: text("ledger.createdTitle", {name: trimmed}),
                intent: "creative",
                position: position.value?.position ?? {kind: "initial"},
                ops: [{
                    op: "create",
                    id: "tmp:fs",
                    entry: {
                        name: trimmed,
                        kind: ENTRY_TYPES.foreshadow,
                        parent: null,
                        components: [{
                            type: COMPONENT_IDS.foreshadow,
                            fields: {
                                种类: createKind.value,
                                重要程度: createImportance.value,
                                意图: "active",
                                答案: null,
                                物件: createObjects.value.map((id) => ({id})),
                                相关: createRelated.value.map((r) => (r.note === null ? {id: r.id} : {id: r.id, 说明: r.note})),
                                参考间隔: parsedInterval,
                            },
                        }],
                    },
                }],
            },
        });
        if (!res.ok) {
            createError.value = formatCanonFailure(res.failure);
            return;
        }
        createOpen.value = false;
    } finally {
        createSaving.value = false;
    }
};
</script>

<template>
    <div ref="root" class="min-h-full" data-plot-page="ledger">
        <PageHead :title="text('editorPages.ledger.title')" :position="state.position" :planned="state.planned" wide @update:position="(value: string) => (state.position = value)" @update:planned="(value: boolean) => (state.planned = value)" />
        <div class="mx-auto max-w-[1100px] px-8 py-5 max-[480px]:px-4">
            <p v-if="props.reads.connection.value === 'no-project'" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.unbound") }}</p>
            <template v-else>
                <p v-if="list.state.value === null || list.state.value.loading" role="status" aria-busy="true" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.loading") }}</p>
                <template v-else-if="list.state.value.data !== undefined">
                    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <SegmentedControl size="sm" wrap :aria-label="text('ledger.segments.label')" :options="segments" :model-value="state.segment" @update:model-value="(value) => (state.segment = value as LedgerSegment)" />
                        <Button size="sm" variant="secondary" :disabled="!canWrite" :title="blockedReason || undefined" data-ledger-create @click="openCreate">
                            <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                            <span>{{ text("ledger.create") }}</span>
                        </Button>
                    </div>
                    <p v-if="rows.length === 0" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("ledger.empty") }}</p>
                    <div v-else-if="width < NARROW_WIDTH" class="flex flex-col gap-3" data-ledger-list>
                        <article v-for="row in rows" :key="row.id" class="rounded-[var(--radius-control)] border border-[var(--divider)] px-3 py-2 text-[length:var(--text-sm)]" data-ledger-row>
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <div class="flex flex-wrap items-baseline gap-2">
                                    <button type="button" class="font-medium text-[var(--accent-main)] hover:underline nb-ui-focus-ring" @click="props.open(row.id)">{{ nameOf(row.id) }}</button>
                                    <span class="text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ importance(row) }}</span>
                                </div>
                                <button type="button" class="rounded-[var(--radius-control)] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)] nb-ui-focus-ring" :aria-label="text('ledger.editEntry')" :data-ledger-edit="row.id" @click="openEntryPopover(row, $event)">
                                    <span class="i-lucide-sliders-horizontal size-3.5" aria-hidden="true" />
                                </button>
                            </div>
                            <p class="mt-0.5 tabular-nums text-[var(--text-secondary)]">
                                {{ stage(row) }}{{ text("fmt.dot") }}{{ last(row) }}
                                <span v-if="row.silence?.long" class="text-[var(--status-warning)]">{{ text("fmt.note", {text: text("ledger.silent", {count: row.silence.chapters})}) }}</span>
                                {{ text("fmt.dot") }}
                                <span :class="next(row).warning ? 'text-[var(--status-warning)]' : ''" data-cell="next">{{ next(row).text }}</span>
                                <span v-if="next(row).showUnplannedTag" class="ml-1.5 text-[length:var(--text-xs)] text-[var(--status-warning)]" data-unplanned-tag>{{ text("ledger.unplannedNote") }}</span>
                            </p>
                            <NodeBand
                                class="mt-2"
                                :nodes="row.nodes"
                                :unscheduled="row.unscheduledNodes"
                                :chapters="chapters"
                                :now="now"
                                interactive
                                :add-disabled="!canWrite"
                                :add-title="blockedReason || undefined"
                                @select-node="(node, anchor) => openEditNodePopover(row, node, anchor)"
                                @add-node="(anchor) => openAddNodePopover(row, anchor)"
                            />
                            <div v-if="row.objects.length > 0 || row.related.length > 0" class="mt-2 flex flex-wrap gap-1" data-ledger-links>
                                <Badge v-for="id in row.objects" :key="`obj-${id}`" size="sm" tone="warning" data-link-kind="object">
                                    <span class="i-lucide-box mr-1 size-3" aria-hidden="true" />{{ nameOf(id) }}
                                </Badge>
                                <Badge v-for="rel in row.related" :key="`rel-${rel.id}`" size="sm" tone="neutral" data-link-kind="related">
                                    <span class="i-lucide-link-2 mr-1 size-3" aria-hidden="true" />{{ rel.note ? `${nameOf(rel.id)} · ${rel.note}` : nameOf(rel.id) }}
                                </Badge>
                            </div>
                        </article>
                    </div>
                    <div v-else class="overflow-x-auto" data-ledger-table>
                        <table class="w-full border-collapse text-left text-[length:var(--text-sm)]" :aria-label="text('ledger.tableLabel')">
                            <thead>
                                <tr class="border-b border-[var(--divider)] text-[length:var(--text-xs)] text-[var(--text-muted)]">
                                    <th scope="col" class="py-2 pr-4 font-normal">{{ text("ledger.columns.name") }}</th>
                                    <th scope="col" class="py-2 pr-4 font-normal">{{ text("ledger.columns.stage") }}</th>
                                    <th scope="col" class="py-2 pr-4 font-normal">{{ text("ledger.columns.last") }}</th>
                                    <th scope="col" class="py-2 pr-4 font-normal">{{ text("ledger.columns.next") }}</th>
                                    <th scope="col" class="py-2 pr-4 font-normal">{{ text("ledger.columns.band") }}</th>
                                    <th scope="col" class="py-2 font-normal">{{ text("ledger.columns.links") }}</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr v-for="row in rows" :key="row.id" class="h-12 border-b border-[var(--divider)] align-middle" data-ledger-row>
                                    <th scope="row" class="py-2 pr-4 font-normal">
                                        <div class="flex items-center gap-2">
                                            <button type="button" class="text-left text-[var(--accent-main)] hover:underline nb-ui-focus-ring" @click="props.open(row.id)">{{ nameOf(row.id) }}</button>
                                            <span v-if="importance(row)" class="text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ importance(row) }}</span>
                                        </div>
                                    </th>
                                    <td class="whitespace-nowrap py-2 pr-4">{{ stage(row) }}</td>
                                    <td class="whitespace-nowrap py-2 pr-4 tabular-nums">
                                        <span>{{ last(row) }}</span>
                                        <span v-if="row.silence?.long" class="block text-[length:var(--text-xs)] text-[var(--status-warning)]">{{ text("ledger.silent", {count: row.silence.chapters}) }}</span>
                                    </td>
                                    <td class="whitespace-nowrap py-2 pr-4 tabular-nums" :class="next(row).warning ? 'text-[var(--status-warning)]' : ''" data-cell="next">
                                        <span>{{ next(row).text }}</span>
                                        <span v-if="next(row).showUnplannedTag" class="block text-[length:var(--text-xs)] text-[var(--status-warning)]" data-unplanned-tag>{{ text("ledger.unplannedNote") }}</span>
                                    </td>
                                    <td class="py-2 pr-4">
                                        <NodeBand
                                            :nodes="row.nodes"
                                            :unscheduled="row.unscheduledNodes"
                                            :chapters="chapters"
                                            :now="now"
                                            interactive
                                            :add-disabled="!canWrite"
                                            :add-title="blockedReason || undefined"
                                            @select-node="(node, anchor) => openEditNodePopover(row, node, anchor)"
                                            @add-node="(anchor) => openAddNodePopover(row, anchor)"
                                        />
                                    </td>
                                    <td class="py-2">
                                        <div class="flex flex-wrap items-center gap-1" data-ledger-links>
                                            <Badge v-for="id in row.objects" :key="`obj-${id}`" size="sm" tone="warning" data-link-kind="object">
                                                <span class="i-lucide-box mr-1 size-3" aria-hidden="true" />{{ nameOf(id) }}
                                            </Badge>
                                            <Badge v-for="rel in row.related" :key="`rel-${rel.id}`" size="sm" tone="neutral" data-link-kind="related">
                                                <span class="i-lucide-link-2 mr-1 size-3" aria-hidden="true" />{{ rel.note ? `${nameOf(rel.id)} · ${rel.note}` : nameOf(rel.id) }}
                                            </Badge>
                                            <button
                                                type="button"
                                                class="rounded-[var(--radius-control)] p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)] nb-ui-focus-ring"
                                                :aria-label="text('ledger.editEntry')"
                                                :title="text('ledger.editEntry')"
                                                :data-ledger-edit="row.id"
                                                @click="openEntryPopover(row, $event)"
                                            >
                                                <span class="i-lucide-sliders-horizontal size-3.5" aria-hidden="true" />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                        <p class="mt-2 text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ text("ledger.legend", {written: text("ledger.legendWritten"), planned: text("ledger.legendPlanned"), roles: text("ledger.legendRoles")}) }}</p>
                    </div>
                    <Button v-if="list.state.value.more" class="mt-3" size="sm" variant="ghost" @click="list.more()">{{ remaining === null ? text("page.moreUnknown") : text("page.more", {count: remaining}) }}</Button>
                </template>
                <!-- 失败的那一条放在内容后面、吸在视口底部：出现时已经画出的内容不移动（canon/author-ui.md 输出 26）；没读到过时它就在内容的位置上。 -->
                <ReadFailure v-if="failure !== null" class="mt-4" :failure="failure" @retry="props.reads.retry()" />
            </template>
        </div>

        <ForeshadowPopover
            :open="popover.open.value"
            :anchor="popover.anchor.value"
            :target="popover.target.value"
            :snapshot="popover.snapshot.value"
            :stale="popover.stale.value"
            :blocked-reason="blockedReason"
            :position="position?.position ?? {kind: 'initial'}"
            :line="position?.line ?? MAIN_LINE"
            :chapters="chapterItems"
            :entries="entryOptions"
            :names="names"
            :reads="props.reads"
            :client="props.client"
            @update:open="(v: boolean) => { if (!v) popover.close(); }"
            @saving="(v: boolean) => { popover.saving.value = v; }"
            @recheck="recheckPopover"
            @open-entry="props.open"
        />

        <FloatingWindow
            ref="createWindow"
            :open="createOpen"
            size="md"
            :title="text('ledger.createTitle')"
            :busy="createSaving"
            :dirty="createDirty"
            @update:open="(v: boolean) => (createOpen = v)"
        >
            <div class="flex flex-col gap-3 text-[length:var(--text-sm)]" data-ledger-create-dialog>
                <Field :label="text('ledger.nameLabel')">
                    <Input size="sm" :disabled="createSaving" :placeholder="text('ledger.namePlaceholder')" :model-value="createName" data-ledger-create-name @update:model-value="(v: string) => (createName = v)" />
                </Field>
                <div class="grid grid-cols-3 gap-2 max-[480px]:grid-cols-1">
                    <Field :label="text('ledger.kindLabel')">
                        <Select size="sm" :disabled="createSaving" :options="kindOptions" :model-value="createKind" @update:model-value="(v: string) => (createKind = v)" />
                    </Field>
                    <Field :label="text('ledger.importanceLabel')">
                        <Select size="sm" :disabled="createSaving" :options="importanceOptions" :model-value="createImportance" @update:model-value="(v: string) => (createImportance = v)" />
                    </Field>
                    <Field :label="text('ledger.intervalLabel')">
                        <Input size="sm" :disabled="createSaving" :placeholder="text('ledger.intervalPlaceholder')" :model-value="createInterval" @update:model-value="(v: string) => (createInterval = v)" />
                    </Field>
                </div>
                <div class="flex flex-col gap-1.5 text-[length:var(--text-xs)]">
                    <span class="font-medium text-[var(--text-secondary)]">{{ text("ledger.objectsLabel") }}</span>
                    <div v-if="createObjects.length > 0" class="flex flex-wrap gap-1">
                        <Badge v-for="id in createObjects" :key="id" size="sm" tone="warning">
                            {{ optionName(id) }}
                            <button type="button" class="ml-1 opacity-70 hover:opacity-100" @click="createObjects = createObjects.filter((x) => x !== id)">×</button>
                        </Badge>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <Select class="min-w-0 flex-1" size="sm" :disabled="createSaving" :options="createObjectOptions" :model-value="pickCreateObj" @update:model-value="(v: string) => (pickCreateObj = v)" />
                        <Button size="sm" variant="secondary" :disabled="createSaving || pickCreateObj === NONE" @click="() => { if (pickCreateObj !== NONE) { createObjects = [...createObjects, pickCreateObj]; pickCreateObj = NONE; } }">{{ text("ledger.objectsAdd") }}</Button>
                    </div>
                </div>
                <div class="flex flex-col gap-1.5 text-[length:var(--text-xs)]">
                    <span class="font-medium text-[var(--text-secondary)]">{{ text("ledger.relatedLabel") }}</span>
                    <div v-if="createRelated.length > 0" class="flex flex-wrap gap-1">
                        <Badge v-for="item in createRelated" :key="item.id" size="sm" tone="neutral">
                            {{ item.note ? `${optionName(item.id)} · ${item.note}` : optionName(item.id) }}
                            <button type="button" class="ml-1 opacity-70 hover:opacity-100" @click="createRelated = createRelated.filter((x) => x.id !== item.id)">×</button>
                        </Badge>
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5">
                        <Select class="min-w-0 flex-1" size="sm" :disabled="createSaving" :options="createRelatedOptions" :model-value="pickCreateRel" @update:model-value="(v: string) => (pickCreateRel = v)" />
                        <Input class="w-36" size="sm" :disabled="createSaving" :placeholder="text('ledger.relatedNotePlaceholder')" :model-value="pickCreateRelNote" @update:model-value="(v: string) => (pickCreateRelNote = v)" />
                        <Button size="sm" variant="secondary" :disabled="createSaving || pickCreateRel === NONE" @click="() => { if (pickCreateRel !== NONE) { const n = pickCreateRelNote.trim(); createRelated = [...createRelated, {id: pickCreateRel, note: n === '' ? null : n}]; pickCreateRel = NONE; pickCreateRelNote = ''; } }">{{ text("ledger.relatedAdd") }}</Button>
                    </div>
                </div>
                <p v-if="createError !== ''" role="alert" class="text-[length:var(--text-xs)] text-[var(--status-danger)]">{{ createError }}</p>
            </div>
            <template #footer="{cancel}">
                <Button variant="ghost" :disabled="createSaving" @click="cancel()">{{ text("decisions.cancel") }}</Button>
                <Button :disabled="createSaving" data-ledger-create-submit @click="submitCreate">{{ text("decisions.save") }}</Button>
            </template>
        </FloatingWindow>
    </div>
</template>
