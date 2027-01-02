<script setup lang="ts">
/**
 * 「待定与约束」完整可写页（docs/specs/plot/author-ui.md 输出 14–15）：
 * - 每项带编号（点击复制）；页头即时搜索，在当前分段里筛；
 * - 分段切换：待定（按到期紧迫度排序，已到期标警告色）/ 已定（展示结论、理由、约束清单与挂点）/ 已放弃与被取代 / 全部；
 * - 页头 `+ 新建待定` 弹窗；
 * - 行内点击操作打开快照绑定的 `DecisionPopover`，受保护状态转换携带 `authorConfirm: {previewVersion}` 经宿主签发。
 */
import {computed, onScopeDispose, shallowRef, watch} from "vue";

import type {Decision} from "@notnotype/nb-canon/schema";
import {Badge, Button, FilterBar, FloatingWindow, Field, Input, Select} from "@notnotype/nb-ui/components";
import type {FilterBarOption} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorDecisionItem, AuthorDecisionSegment} from "../../core/author/decisions";
import type {AuthorOutputs, PlotAuthorClient} from "../author";
import {searchDecisions} from "../decision-search";
import {chapterIndex, chapterLabel} from "../labels";
import {pagedNames} from "../page-shell";
import type {DecisionsPageState} from "../pages";
import {useHubActive, useHubWindow, useKeptHubRead} from "../hub-pane";
import {usePlotText} from "../text";
import {useBoundPopover, writeFailureText} from "../write-queue";
import type {PopoverSnapshot} from "../write-queue";
import DecisionPopover from "./DecisionPopover.vue";
import type {DecisionAction, DecisionPopoverTarget} from "./DecisionPopover.vue";
import HubBar from "./HubBar.vue";
import ReadFailure from "./ReadFailure.vue";

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    state: DecisionsPageState;
    open: (id: string) => void;
    /** 在因果景的枢纽里：工具在岛头，“在看”跟着内容，不画独立页头。 */
    hub?: boolean;
}>();

const text = usePlotText();
const port = useText();
const state = props.state;
const active = useHubActive("decisions");
const PageHead = props.reads.PageHead;
const position = props.reads.usePosition(() => state.position);
const chaptersRead = useKeptHubRead(props.reads.useRead("chapters", () => (active.value ? {} : null)));
const chapterItems = computed(() => chaptersRead.value?.data?.items ?? []);
const chapters = computed(() => chapterIndex(chapterItems.value));
const mode = computed(() => (state.planned ? "planned" as const : "actual" as const));

type Page = AuthorOutputs["decisions"];
// 总是读全部分段、读完所有页：搜索要覆盖每一项，分段在这里筛，切换分段不重读。
const list = props.reads.useExternalList<{readonly position?: NonNullable<typeof position.value>["position"]}, Page>(
    "decisions",
    () => (!active.value || position.value === null ? null : {position: position.value.position}),
    (input, cursor, limit) => props.client.call("decisions", {...input, segment: "all", ...(cursor === undefined ? {} : {cursor}), limit}),
    100,
);
const listState = useKeptHubRead(() => list.state.value);
// 读失败时停下，由底部的“重试”重读。
watch(() => list.state.value, (value) => {
    if (active.value && value !== null && value.more && !value.loading && value.error === null) list.more();
}, {immediate: true});
const data = computed(() => listState.value?.data);
const items = computed(() => listState.value?.items ?? []);
const names = computed(() => pagedNames(listState.value));
const nameOf = (id: string): string => names.value[id]?.name ?? id;

/* ---------- 分段与搜索 ---------- */
const inSegment = (item: AuthorDecisionItem, segment: AuthorDecisionSegment): boolean => {
    if (segment === "all") return true;
    if (segment === "closed") return item.status === "dropped" || item.status === "superseded";
    return item.status === segment;
};
const searchNames = {
    entry: nameOf,
    chapter: (id: string): string => {
        const title = chapterItems.value.find((chapter) => chapter.id === id)?.title ?? "";
        return `${chapterLabel(id, chapters.value, text)} ${title}`;
    },
};
const segmentItems = computed(() => items.value.filter((item) => inSegment(item, state.segment)));
const searching = computed(() => state.query.trim() !== "");
const shown = computed(() => searchDecisions(segmentItems.value, state.query, searchNames));
/** 当前分段没命中时，别的分段里有几项命中。 */
const hitsElsewhere = computed(() => (searching.value && shown.value.length === 0 ? searchDecisions(items.value, state.query, searchNames).length : 0));
const loadingMore = computed(() => list.state.value?.more === true && list.state.value.error === null);
const clearSearch = (event?: KeyboardEvent): void => {
    if (state.query === "") return;
    event?.stopPropagation();
    state.query = "";
};

/* ---------- 编号 ---------- */
// 编号列按最长的编号定宽，各行的正文对齐；数全部项，切分段、搜索时列宽不跳。
const idWidth = computed(() => `calc(${Math.max(3, ...items.value.map((item) => item.id.length))}ch + 1.25rem)`);
const copiedId = shallowRef("");
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
const copyId = async (id: string): Promise<void> => {
    // 写不进剪贴板（没有权限）时不显示“已复制”。
    const copied = await navigator.clipboard?.writeText(id).then(() => true, () => false);
    if (copied !== true) return;
    copiedId.value = id;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copiedId.value = ""), 1500);
};
onScopeDispose(() => clearTimeout(copiedTimer));

const SEGMENT_META: Readonly<Record<AuthorDecisionSegment, {readonly label: "decisions.segments.pending" | "decisions.segments.decided" | "decisions.segments.closed" | "decisions.segments.all"; readonly iconClass: string}>> = {
    pending: {label: "decisions.segments.pending", iconClass: "i-lucide-clock"},
    decided: {label: "decisions.segments.decided", iconClass: "i-lucide-circle-check"},
    closed: {label: "decisions.segments.closed", iconClass: "i-lucide-archive"},
    all: {label: "decisions.segments.all", iconClass: "i-lucide-layout-grid"},
};
const segments = computed<FilterBarOption[]>(() => (["pending", "decided", "closed", "all"] as const).map((value) => ({
    value,
    label: text(SEGMENT_META[value].label),
    iconClass: SEGMENT_META[value].iconClass,
    count: data.value?.counts[value] ?? 0,
})));

const statusLabel = (item: AuthorDecisionItem): string => text(`decisions.status.${item.status}`);
const statusTone = (item: AuthorDecisionItem): "danger" | "warning" | "success" | "neutral" => {
    if (item.status === "pending") return item.overdue ? "danger" : "warning";
    if (item.status === "decided") return "success";
    return "neutral";
};
const dueText = (item: AuthorDecisionItem): string | null => {
    if (item.due === null) return null;
    const ch = chapterLabel(item.due, chapters.value, text);
    return item.overdue ? text("decisions.overdueAt", {chapter: ch}) : text("decisions.dueAt", {chapter: ch});
};

const blockedReason = computed(() => {
    const reason = props.reads.writeBlocked.value;
    return reason === null ? "" : port.t(reason);
});
const canWrite = computed(() => blockedReason.value === "");

const currentSnapshot = computed<PopoverSnapshot | null>(() => {
    const stamp = data.value;
    if (stamp === undefined || position.value === null) return null;
    return {
        version: stamp.version,
        inputDigest: stamp.inputDigest,
        line: stamp.line,
        position: state.position,
        mode: mode.value,
    };
});

const popover = useBoundPopover<DecisionPopoverTarget>(
    () => currentSnapshot.value,
    (target) => items.value.some((item) => item.id === target.item.id),
);

const openAction = (item: AuthorDecisionItem, initialAction: DecisionAction, event: MouseEvent): void => {
    const snap = currentSnapshot.value;
    if (snap === null) return;
    popover.show({item, initialAction}, event.currentTarget instanceof HTMLElement ? event.currentTarget : null, snap);
};

const recheckPopover = (): void => {
    const snap = currentSnapshot.value;
    const prev = popover.target.value;
    if (snap === null || prev === null) return;
    const found = items.value.find((item) => item.id === prev.item.id);
    if (found === undefined) {
        popover.close();
        return;
    }
    popover.rebind(snap, {...prev, item: found});
};

/* ---------- 新建待定窗口 ---------- */
const NONE = "__none__";
const createOpen = shallowRef(false);
const createSaving = shallowRef(false);
const createError = shallowRef("");
const createText = shallowRef("");
const createDue = shallowRef(NONE);
const createCandidates = shallowRef("");
const createAbout = shallowRef<string[]>([]);
const pickAbout = shallowRef(NONE);
const entryOptions = shallowRef<readonly {readonly id: string; readonly name: string; readonly kind: string}[]>([]);

const createWindow = shallowRef<{raise: () => void} | null>(null);

const openCreate = async (): Promise<void> => {
    if (!canWrite.value) return;
    if (createOpen.value) {
        createWindow.value?.raise();
        return;
    }
    createText.value = "";
    createDue.value = NONE;
    createCandidates.value = "";
    createAbout.value = [];
    pickAbout.value = NONE;
    createError.value = "";
    createOpen.value = true;
    const res = await props.client.canonRead("findEntries", {query: "", limit: 200, ...(position.value === null ? {} : {position: position.value.position})});
    if (res.ok) entryOptions.value = res.value.items.map((item) => ({id: item.id, name: item.name, kind: item.kind}));
};

/** 填了任一项就算有没保存的改动：关窗先问“放弃没保存的修改？”。 */
const createDirty = computed(
    () => createText.value !== "" || createDue.value !== NONE || createCandidates.value !== "" || createAbout.value.length > 0 || pickAbout.value !== NONE,
);
const createShown = useHubWindow({tab: "decisions", open: () => createOpen.value, dirty: () => createDirty.value || createSaving.value, close: () => (createOpen.value = false)});

const dueOptions = computed(() => [
    {value: NONE, label: text("decisions.dueNone")},
    ...chapterItems.value.map((ch) => ({value: ch.id, label: ch.title ? `${text("chapter.of", {index: ch.index})} · ${ch.title}` : text("chapter.of", {index: ch.index})})),
]);
const aboutOptions = computed(() => [
    {value: NONE, label: text("decisions.aboutNone")},
    ...entryOptions.value.filter((item) => !createAbout.value.includes(item.id)).map((item) => ({value: item.id, label: `${item.name} (${item.kind})`})),
]);
const entryNameOf = (id: string): string => entryOptions.value.find((e) => e.id === id)?.name ?? nameOf(id);

const submitCreate = async (): Promise<void> => {
    if (createSaving.value || !canWrite.value) return;
    const trimmed = createText.value.trim();
    if (trimmed === "") {
        createError.value = text("decisions.textRequired");
        return;
    }
    const baseVersion = props.reads.version.value ?? data.value?.version;
    if (baseVersion === null || baseVersion === undefined) return;
    const cands = createCandidates.value.split("\n").map((s) => s.trim()).filter(Boolean);
    const decision: Decision = {
        id: "tmp:dec",
        text: trimmed,
        status: "pending",
        about: createAbout.value.map((id) => ({kind: "entry" as const, id})),
        ...(createDue.value === NONE ? {} : {due: createDue.value}),
        ...(cands.length === 0 ? {} : {candidates: cands}),
        hints: [],
    };
    createSaving.value = true;
    createError.value = "";
    try {
        const res = await props.reads.write("publish", {
            request: {
                requestId: `dec-create-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "creative",
                baseVersion,
                title: text("decisions.createdTitle", {text: trimmed.slice(0, 24)}),
                puts: [{ref: {kind: "decision", id: "tmp:dec"}, after: decision}],
            },
        });
        if (!res.ok) {
            createError.value = writeFailureText(res.failure, text);
            return;
        }
        createOpen.value = false;
    } finally {
        createSaving.value = false;
    }
};
</script>

<template>
    <div :class="props.hub ? 'flex h-full min-h-0 flex-col' : 'min-h-full'" data-plot-page="decisions">
        <HubBar v-if="props.hub" :label="text('hub.tabs.decisions')">
            <template #toolbar>
                <div v-if="data !== undefined" class="flex min-w-0 flex-wrap items-center justify-end gap-2">
                    <span v-if="searching" class="tabular-nums text-[length:var(--text-xs)] text-[var(--text-muted)]" role="status" data-decisions-hits>{{ text("decisions.searchHits", {hits: shown.length, total: segmentItems.length}) }}</span>
                    <Input
                        class="w-48 max-w-full"
                        size="sm"
                        icon-class="i-lucide-search"
                        clearable
                        :clear-label="text('decisions.searchClear')"
                        :placeholder="text('decisions.searchPlaceholder')"
                        :aria-label="text('decisions.searchLabel')"
                        :model-value="state.query"
                        data-decisions-search
                        @update:model-value="(value: string) => (state.query = value)"
                        @keydown.esc="clearSearch"
                    />
                    <Button size="sm" variant="primary" :disabled="!canWrite" :title="blockedReason || undefined" data-decisions-create @click="openCreate">
                        <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                        <span>{{ text("decisions.create") }}</span>
                    </Button>
                </div>
            </template>
        </HubBar>
        <PageHead v-else :title="text('editorPages.decisions.title')" :position="state.position" :planned="state.planned" wide @update:position="(value: string) => (state.position = value)" @update:planned="(value: boolean) => (state.planned = value)" />
        <!-- 按本页所在栏的宽度排版（分屏后一栏可能只有一百多像素），不按视口。 -->
        <div class="@container" :class="props.hub ? 'min-h-0 flex-1 overflow-y-auto' : ''">
            <div class="mx-auto max-w-[1100px] px-8 py-5 @max-[30rem]:px-3">
                <p v-if="props.reads.connection.value === 'no-project'" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.unbound") }}</p>
                <template v-else>
                    <p v-if="listState === null || listState.loading" role="status" aria-busy="true" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.loading") }}</p>
                    <template v-else-if="listState.data !== undefined">
                        <div class="mb-4 flex items-center justify-between gap-3 @max-[580px]:flex-col @max-[580px]:items-stretch">
                            <FilterBar
                                class="min-w-0 flex-1 @max-[580px]:w-full @max-[580px]:flex-none"
                                size="sm"
                                hide-empty
                                :aria-label="text('decisions.segments.label')"
                                :options="segments"
                                :model-value="state.segment"
                                data-decisions-filter
                                @update:model-value="(value) => (state.segment = value as AuthorDecisionSegment)"
                            />
                            <PageHead v-if="props.hub" bare :title="text('hub.tabs.decisions')" :position="state.position" :planned="state.planned" @update:position="(value: string) => (state.position = value)" @update:planned="(value: boolean) => (state.planned = value)" />
                            <div v-else class="flex shrink-0 flex-wrap items-center justify-end gap-2 @max-[580px]:justify-between">
                                <span v-if="searching" class="tabular-nums text-[length:var(--text-xs)] text-[var(--text-muted)]" role="status" data-decisions-hits>{{ text("decisions.searchHits", {hits: shown.length, total: segmentItems.length}) }}</span>
                                <Input
                                    class="w-56 max-w-full @max-[580px]:min-w-0 @max-[580px]:flex-1"
                                    size="sm"
                                    icon-class="i-lucide-search"
                                    clearable
                                    :clear-label="text('decisions.searchClear')"
                                    :placeholder="text('decisions.searchPlaceholder')"
                                    :aria-label="text('decisions.searchLabel')"
                                    :model-value="state.query"
                                    data-decisions-search
                                    @update:model-value="(value: string) => (state.query = value)"
                                    @keydown.esc="clearSearch"
                                />
                                <Button size="sm" variant="secondary" :disabled="!canWrite" :title="blockedReason || undefined" data-decisions-create @click="openCreate">
                                    <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                                    <span>{{ text("decisions.create") }}</span>
                                </Button>
                            </div>
                        </div>
                        <p v-if="shown.length === 0 && loadingMore" role="status" aria-busy="true" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.loading") }}</p>
                        <div v-else-if="shown.length === 0 && searching" class="flex flex-col items-center gap-3 border-y border-[var(--divider)] py-10 text-center text-[length:var(--text-sm)] text-[var(--text-muted)]" data-decisions-no-match>
                            <p>{{ text("decisions.noMatch", {query: state.query.trim()}) }}</p>
                            <div class="flex flex-wrap justify-center gap-2">
                                <Button size="sm" variant="secondary" data-decisions-clear-filter @click="clearSearch()">{{ text("decisions.clearFilter") }}</Button>
                                <Button v-if="hitsElsewhere > 0" size="sm" variant="ghost" data-decisions-search-all @click="state.segment = 'all'">{{ text("decisions.searchAll", {count: hitsElsewhere}) }}</Button>
                            </div>
                        </div>
                        <p v-else-if="shown.length === 0" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("decisions.empty") }}</p>
                        <ul v-else class="divide-y divide-[var(--divider)] border-y border-[var(--divider)] text-[length:var(--text-sm)]" data-decisions-list>
                            <li v-for="item in shown" :key="item.id" class="grid grid-cols-[var(--decision-id-width)_minmax(0,1fr)] items-start gap-x-3 py-3 @max-[20rem]:grid-cols-[minmax(0,1fr)]" :style="{'--decision-id-width': idWidth}" :data-decision-row="item.id" :data-decision-status="item.status">
                                <button
                                    type="button"
                                    class="flex min-h-7 items-center gap-1 rounded-[var(--radius-control)] text-left font-mono text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)] hover:text-[var(--accent-text)] nb-ui-focus-ring"
                                    :aria-label="text('decisions.copyId', {id: item.id})"
                                    :title="text('decisions.copyId', {id: item.id})"
                                    :data-decision-id-copy="item.id"
                                    @click="copyId(item.id)"
                                >
                                    <span data-decision-id>{{ item.id }}</span>
                                    <span v-if="copiedId === item.id" class="i-lucide-check size-3 text-[var(--status-success)]" aria-hidden="true" data-decision-id-copied />
                                </button>
                                <div class="flex min-w-0 flex-col gap-1.5">
                                    <!-- 按首行对齐：标题换行时状态、按钮仍与左侧编号在同一行。 -->
                                    <div class="flex flex-wrap items-start gap-2">
                                        <div class="flex min-h-7 flex-wrap items-center gap-2">
                                            <Badge size="sm" :tone="statusTone(item)">{{ statusLabel(item) }}</Badge>
                                            <span v-if="item.status === 'pending' && dueText(item) !== null" class="tabular-nums text-[length:var(--text-xs)]" :class="item.overdue ? 'font-medium text-[var(--status-danger)]' : 'text-[var(--status-warning)]'" data-decision-due>
                                                {{ dueText(item) }}
                                            </span>
                                        </div>
                                        <span class="min-w-[min(14rem,100%)] flex-1 py-1 font-medium leading-5 text-[var(--text-main)]">{{ item.text }}</span>
                                        <div v-if="item.status !== 'superseded'" class="ml-auto flex min-h-7 max-w-full flex-wrap items-center justify-end gap-1">
                                            <Button
                                                v-if="item.status === 'pending'"
                                                size="sm"
                                                variant="secondary"
                                                :data-decision-decide="item.id"
                                                @click="openAction(item, 'decide', $event)"
                                            >{{ text("decisions.actionDecide") }}</Button>
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                :data-decision-manage="item.id"
                                                @click="openAction(item, item.status === 'pending' ? 'edit-pending' : item.status === 'decided' ? 'edit-decided' : 'reopen', $event)"
                                            >{{ text(item.status === "dropped" ? "decisions.actionReopen" : "decisions.actionManage") }}</Button>
                                        </div>
                                    </div>

                                    <p v-if="item.conclusion" class="text-[var(--text-main)]" data-decision-conclusion-text>{{ item.conclusion }}</p>
                                    <p v-if="item.reason" class="text-[length:var(--text-xs)] text-[var(--text-secondary)]">{{ item.reason }}</p>
                                    <ul v-if="item.constraints.length > 0" class="flex flex-wrap gap-1.5" data-decision-constraints-list>
                                        <li v-for="(c, idx) in item.constraints" :key="idx">
                                            <Badge size="sm" tone="neutral">{{ c }}</Badge>
                                        </li>
                                    </ul>
                                    <p v-if="item.status === 'pending' && item.candidates.length > 0" class="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                                        <span class="text-[var(--text-muted)]">{{ text("decisions.candidatesHeading") }}</span>{{ item.candidates.join(text("fmt.listSemi")) }}
                                    </p>
                                    <p v-if="item.groups.length > 0" class="text-[length:var(--text-xs)] text-[var(--text-secondary)]" data-decision-groups>
                                        <span class="text-[var(--text-muted)]">{{ text("decisions.groupsHeading") }}</span>{{ item.groups.map((g) => text("decisions.groupBeats", {label: g.label, count: g.changes.length})).join(text("fmt.listSemi")) }}
                                    </p>
                                    <p v-if="item.status === 'pending' && item.suggestion !== null" class="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                                        <span class="text-[var(--text-muted)]">{{ text("decisions.suggestionHeading") }}</span>{{ item.suggestion.conclusion }}
                                    </p>
                                    <p v-if="item.status === 'superseded' && item.supersededBy !== null" class="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                                        {{ text("decisions.supersededBy", {id: item.supersededBy}) }}
                                    </p>
                                    <div v-if="item.about.length > 0" class="flex flex-wrap items-center gap-1.5 text-[length:var(--text-xs)]">
                                        <template v-for="(about, idx) in item.about" :key="idx">
                                            <button
                                                v-if="about.kind === 'entry'"
                                                type="button"
                                                class="text-[var(--accent-main)] hover:underline nb-ui-focus-ring"
                                                @click="props.open(about.id)"
                                            >{{ nameOf(about.id) }}</button>
                                            <button
                                                v-else-if="about.kind === 'address'"
                                                type="button"
                                                class="text-[var(--accent-main)] hover:underline nb-ui-focus-ring"
                                                @click="props.open(about.entry)"
                                            >{{ nameOf(about.entry) }}.{{ about.path }}</button>
                                            <span v-else-if="about.kind === 'chapter'" class="text-[var(--text-muted)]">{{ chapterLabel(about.id, chapters, text) }}</span>
                                            <span v-else class="text-[var(--text-muted)]">{{ about.id }}</span>
                                        </template>
                                    </div>
                                </div>
                            </li>
                        </ul>
                    </template>
                    <!-- 失败的那一条放在内容后面、吸在视口底部：出现时已经画出的内容不移动（canon/author-ui.md 输出 26）；没读到过时它就在内容的位置上。 -->
                    <ReadFailure v-if="listState?.error" class="mt-4" :failure="listState.error" @retry="props.reads.retry()" />
                </template>
            </div>
        </div>

        <DecisionPopover
            :open="popover.open.value"
            :anchor="popover.anchor.value"
            :target="popover.target.value"
            :snapshot="popover.snapshot.value"
            :stale="popover.stale.value"
            :blocked-reason="blockedReason"
            :chapters="chapterItems"
            :reads="props.reads"
            :client="props.client"
            @update:open="(v: boolean) => { if (!v) popover.close(); }"
            @saving="(v: boolean) => { popover.saving.value = v; }"
            @recheck="recheckPopover"
        />

        <FloatingWindow
            ref="createWindow"
            :open="createShown"
            size="md"
            :title="text('decisions.createTitle')"
            :busy="createSaving"
            :dirty="createDirty"
            @update:open="(v: boolean) => (createOpen = v)"
        >
            <div class="flex flex-col gap-3 text-[length:var(--text-sm)]" data-decisions-create-dialog>
                <Field :label="text('decisions.textLabel')">
                    <Input size="sm" :disabled="createSaving" :placeholder="text('decisions.textPlaceholder')" :model-value="createText" data-decisions-create-text @update:model-value="(v: string) => (createText = v)" />
                </Field>
                <Field :label="text('decisions.dueLabel')">
                    <Select size="sm" :disabled="createSaving" :options="dueOptions" :model-value="createDue" data-decisions-create-due @update:model-value="(v: string) => (createDue = v)" />
                </Field>
                <Field :label="text('decisions.candidatesLabel')">
                    <textarea
                        v-model="createCandidates"
                        rows="3"
                        :disabled="createSaving"
                        class="w-full rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[var(--panel-surface)] px-2 py-1 text-[length:var(--text-xs)] text-[var(--text-main)] nb-ui-focus-ring"
                    />
                </Field>
                <div class="flex flex-col gap-1.5 text-[length:var(--text-xs)]">
                    <span class="font-medium text-[var(--text-secondary)]">{{ text("decisions.aboutLabel") }}</span>
                    <div v-if="createAbout.length > 0" class="flex flex-wrap gap-1">
                        <Badge v-for="id in createAbout" :key="id" size="sm" tone="neutral">
                            {{ entryNameOf(id) }}
                            <button type="button" class="ml-1 opacity-70 hover:opacity-100" @click="createAbout = createAbout.filter((x) => x !== id)">×</button>
                        </Badge>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <Select class="min-w-0 flex-1" size="sm" :disabled="createSaving" :options="aboutOptions" :model-value="pickAbout" @update:model-value="(v: string) => (pickAbout = v)" />
                        <Button size="sm" variant="secondary" :disabled="createSaving || pickAbout === NONE" @click="() => { if (pickAbout !== NONE) { createAbout = [...createAbout, pickAbout]; pickAbout = NONE; } }">{{ text("decisions.aboutAdd") }}</Button>
                    </div>
                </div>
                <p v-if="createError !== ''" role="alert" class="text-[length:var(--text-xs)] text-[var(--status-danger)]">{{ createError }}</p>
            </div>
            <template #footer="{cancel}">
                <Button variant="ghost" :disabled="createSaving" @click="cancel()">{{ text("decisions.cancel") }}</Button>
                <Button :disabled="createSaving" data-decisions-create-submit @click="submitCreate">{{ text("decisions.save") }}</Button>
            </template>
        </FloatingWindow>
    </div>
</template>
