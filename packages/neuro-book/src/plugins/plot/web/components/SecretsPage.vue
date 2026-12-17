<script setup lang="ts">
/**
 * “谁知道什么”可写页（docs/specs/plot/author-ui.md 输出 12–13）：
 * canon 交的页头、分段筛选、选要看的人、`+ 新建秘密`、矩阵（点击角色格与揭示列打开快照绑定的 `KnowingCellPopover`）。
 */
import {computed, shallowRef} from "vue";

import {Button, FloatingWindow, Field, Input, SegmentedControl, Select} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {SecretRow, SecretSegment} from "../../core/author/secrets";
import {COMPONENT_IDS, ENTRY_TYPES, SECRECY} from "../../shared/declarations";
import type {Secrecy} from "../../shared/declarations";
import type {AuthorOutputs, PlotAuthorClient} from "../author";
import {chapterIndex, secrecyLabel} from "../labels";
import {NARROW_WIDTH, pagedNames, useContainerWidth} from "../page-shell";
import type {SecretsPageState} from "../pages";
import {usePlotText} from "../text";
import {formatCanonFailure, useBoundPopover} from "../write-queue";
import type {PopoverSnapshot} from "../write-queue";
import KnowingCellPopover from "./KnowingCellPopover.vue";
import type {KnowingPopoverTarget} from "./KnowingCellPopover.vue";
import PeoplePicker from "./PeoplePicker.vue";
import ReadFailure from "./ReadFailure.vue";
import SecretsMatrix from "./SecretsMatrix.vue";

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    state: SecretsPageState;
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
const mode = computed(() => (state.planned ? "planned" as const : "actual" as const));

type Page = AuthorOutputs["secrets"];
const list = props.reads.useExternalList<{readonly position: NonNullable<typeof position.value>["position"]; readonly mode: "actual" | "planned"; readonly segment: SecretSegment; readonly people?: string[]}, Page>(
    "secrets",
    () => (position.value === null ? null : {position: position.value.position, mode: mode.value, segment: state.segment, ...(state.people === null ? {} : {people: state.people})}),
    (input, cursor, limit) => props.client.call("secrets", {...input, ...(cursor === undefined ? {} : {cursor}), limit}),
    200,
);
const data = computed(() => list.state.value?.data);
const rows = computed(() => list.state.value?.items ?? []);
const people = computed(() => state.people ?? [...(data.value?.people ?? [])]);
const names = computed(() => pagedNames(list.state.value));
const candidates = computed(() => (data.value?.candidates ?? []).map((id) => ({id, name: names.value[id]?.name ?? id})).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)));
const SEGMENT_LABELS = {all: "secrets.segments.all", readerOnly: "secrets.segments.readerOnly", readerUnaware: "secrets.segments.readerUnaware", noPlan: "secrets.segments.noPlan"} as const;
const segments = computed(() => (["all", "readerOnly", "readerUnaware", "noPlan"] as const).map((value) => ({value, label: text(SEGMENT_LABELS[value]), count: data.value?.counts[value] ?? 0})));
const now = computed(() => {
    const at = position.value?.position;
    return at === undefined || at.kind === "initial" ? 0 : (chapters.value.get(at.chapter) ?? 0);
});
const failure = computed(() => list.state.value?.error ?? null);
const remaining = computed(() => {
    const total = data.value?.counts[state.segment];
    return total === undefined ? null : Math.max(0, total - rows.value.length);
});

const root = shallowRef<HTMLElement | null>(null);
const width = useContainerWidth(root);

const blockedReason = computed(() => {
    if (state.planned) return text("secrets.plannedReadOnly");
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

const popover = useBoundPopover<KnowingPopoverTarget>(
    () => currentSnapshot.value,
    (target) => {
        const exists = rows.value.some((item) => item.point === target.row.point);
        if (!exists) return false;
        return target.kind === "plan" || people.value.includes(target.person);
    },
);

const openCell = (row: SecretRow, person: string, anchor: HTMLElement | null): void => {
    const snap = currentSnapshot.value;
    if (snap === null) return;
    popover.show({kind: "cell", row, person}, anchor, snap);
};
const openPlan = (row: SecretRow, anchor: HTMLElement | null): void => {
    const snap = currentSnapshot.value;
    if (snap === null) return;
    popover.show({kind: "plan", row}, anchor, snap);
};
const recheckPopover = (): void => {
    const snap = currentSnapshot.value;
    const prev = popover.target.value;
    if (snap === null || prev === null) return;
    const found = rows.value.find((item) => item.point === prev.row.point);
    if (found === undefined) {
        popover.close();
        return;
    }
    popover.rebind(snap, {...prev, row: found});
};

/* ---------- 新建秘密窗口 ---------- */
const NONE = "__none__";
const createOpen = shallowRef(false);
const createSaving = shallowRef(false);
const createError = shallowRef("");
const createName = shallowRef("");
const createSecrecy = shallowRef<Secrecy>("secret");
const createSubject = shallowRef(NONE);
const createQuestion = shallowRef("");
const createRules = shallowRef("");
const createManifest = shallowRef("");
const subjectEntries = shallowRef<readonly {readonly id: string; readonly name: string; readonly kind: string}[]>([]);

const createWindow = shallowRef<{raise: () => void} | null>(null);

/** 与打开时的初值比较：改过任一项就算有没保存的改动，关窗先问“放弃没保存的修改？”。 */
const createDirty = computed(
    () => createName.value !== "" || createSecrecy.value !== "secret" || createSubject.value !== NONE
        || createQuestion.value !== "" || createRules.value !== "" || createManifest.value !== "",
);

const openCreate = async (): Promise<void> => {
    if (!canWrite.value) return;
    if (createOpen.value) {
        createWindow.value?.raise();
        return;
    }
    createName.value = "";
    createSecrecy.value = "secret";
    createSubject.value = NONE;
    createQuestion.value = "";
    createRules.value = "";
    createManifest.value = "";
    createError.value = "";
    createOpen.value = true;
    const res = await props.client.canonRead("findEntries", {query: "", limit: 200, ...(position.value === null ? {} : {position: position.value.position})});
    if (res.ok) subjectEntries.value = res.value.items.map((item) => ({id: item.id, name: item.name, kind: item.kind}));
};

const secrecyOptions = computed(() => SECRECY.map((value) => ({value, label: secrecyLabel(value, text)})));
const subjectOptions = computed(() => [
    {value: NONE, label: text("secrets.subjectNone")},
    ...subjectEntries.value.map((item) => ({value: item.id, label: `${item.name} (${item.kind})`})),
]);

const submitCreate = async (): Promise<void> => {
    if (createSaving.value || !canWrite.value) return;
    const trimmed = createName.value.trim();
    if (trimmed === "") {
        createError.value = text("secrets.nameRequired");
        return;
    }
    createSaving.value = true;
    createError.value = "";
    try {
        const res = await props.reads.write("editEntries", {
            input: {
                requestId: `secret-create-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title: text("secrets.createdTitle", {name: trimmed}),
                intent: "creative",
                position: position.value?.position ?? {kind: "initial"},
                ops: [{
                    op: "create",
                    id: "tmp:sec",
                    entry: {
                        name: trimmed,
                        kind: ENTRY_TYPES.point,
                        parent: createSubject.value === NONE ? null : createSubject.value,
                        components: [{
                            type: COMPONENT_IDS.point,
                            fields: {
                                保密: createSecrecy.value,
                                规则: createRules.value.trim() === "" ? null : createRules.value.trim(),
                                表现: createManifest.value.trim() === "" ? null : createManifest.value.trim(),
                                揭穿: null,
                                读者问题: createQuestion.value.trim() === "" ? null : createQuestion.value.trim(),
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
    <div ref="root" class="min-h-full" data-plot-page="secrets">
        <PageHead :title="text('editorPages.secrets.title')" :position="state.position" :planned="state.planned" wide @update:position="(value: string) => (state.position = value)" @update:planned="(value: boolean) => (state.planned = value)" />
        <div class="mx-auto max-w-[1100px] px-8 py-5 max-[480px]:px-4">
            <p v-if="props.reads.connection.value === 'no-project'" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.unbound") }}</p>
            <template v-else>
                <p v-if="list.state.value === null || list.state.value.loading" role="status" aria-busy="true" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.loading") }}</p>
                <template v-else-if="list.state.value.data !== undefined">
                    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <SegmentedControl size="sm" wrap :aria-label="text('secrets.segments.label')" :options="segments" :model-value="state.segment" @update:model-value="(value) => (state.segment = value as SecretSegment)" />
                        <div class="flex flex-wrap items-center gap-2">
                            <PeoplePicker :candidates="candidates" :model-value="people" @update:model-value="(value: string[]) => (state.people = value)" />
                            <Button size="sm" variant="secondary" :disabled="!canWrite" :title="blockedReason || undefined" data-secrets-create @click="openCreate">
                                <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                                <span>{{ text("secrets.create") }}</span>
                            </Button>
                        </div>
                    </div>
                    <p v-if="rows.length === 0" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("secrets.empty") }}</p>
                    <SecretsMatrix
                        v-else
                        :rows="rows"
                        :people="people"
                        :names="names"
                        :chapters="chapters"
                        :now="now"
                        :compact="width < NARROW_WIDTH"
                        interactive
                        @open="props.open"
                        @edit-cell="openCell"
                        @edit-plan="openPlan"
                    />
                    <Button v-if="list.state.value.more" class="mt-3" size="sm" variant="ghost" @click="list.more()">{{ remaining === null ? text("page.moreUnknown") : text("page.more", {count: remaining}) }}</Button>
                </template>
                <!-- 失败的那一条放在内容后面、吸在视口底部：出现时已经画出的内容不移动（canon/author-ui.md 输出 26）；没读到过时它就在内容的位置上。 -->
                <ReadFailure v-if="failure !== null" class="mt-4" :failure="failure" @retry="props.reads.retry()" />
            </template>
        </div>

        <KnowingCellPopover
            :open="popover.open.value"
            :anchor="popover.anchor.value"
            :target="popover.target.value"
            :snapshot="popover.snapshot.value"
            :stale="popover.stale.value"
            :blocked-reason="blockedReason"
            :position="position?.position ?? {kind: 'initial'}"
            :line="position?.line ?? MAIN_LINE"
            :chapters="chapterItems"
            :chapter-index="chapters"
            :candidates="candidates"
            :names="names"
            :reads="props.reads"
            :client="props.client"
            @update:open="(v: boolean) => { if (!v) popover.close(); }"
            @saving="(v: boolean) => { popover.saving.value = v; }"
            @recheck="recheckPopover"
        />

        <FloatingWindow
            ref="createWindow"
            :open="createOpen"
            size="md"
            :title="text('secrets.createTitle')"
            :busy="createSaving"
            :dirty="createDirty"
            @update:open="(v: boolean) => (createOpen = v)"
        >
            <div class="flex flex-col gap-3 text-[length:var(--text-sm)]" data-secrets-create-dialog>
                <Field :label="text('secrets.nameLabel')">
                    <Input size="sm" :disabled="createSaving" :placeholder="text('secrets.namePlaceholder')" :model-value="createName" data-secrets-create-name @update:model-value="(v: string) => (createName = v)" />
                </Field>
                <div class="grid grid-cols-2 gap-2 max-[480px]:grid-cols-1">
                    <Field :label="text('secrets.secrecyLabel')">
                        <Select size="sm" :disabled="createSaving" :options="secrecyOptions" :model-value="createSecrecy" @update:model-value="(v: string) => (createSecrecy = v as Secrecy)" />
                    </Field>
                    <Field :label="text('secrets.subjectLabel')">
                        <Select size="sm" :disabled="createSaving" :options="subjectOptions" :model-value="createSubject" @update:model-value="(v: string) => (createSubject = v)" />
                    </Field>
                </div>
                <Field :label="text('secrets.questionLabel')">
                    <Input size="sm" :disabled="createSaving" :placeholder="text('secrets.questionPlaceholder')" :model-value="createQuestion" @update:model-value="(v: string) => (createQuestion = v)" />
                </Field>
                <div class="grid grid-cols-2 gap-2 max-[480px]:grid-cols-1">
                    <Field :label="text('secrets.rulesLabel')">
                        <Input size="sm" :disabled="createSaving" :model-value="createRules" @update:model-value="(v: string) => (createRules = v)" />
                    </Field>
                    <Field :label="text('secrets.manifestLabel')">
                        <Input size="sm" :disabled="createSaving" :model-value="createManifest" @update:model-value="(v: string) => (createManifest = v)" />
                    </Field>
                </div>
                <p v-if="createError !== ''" role="alert" class="text-[length:var(--text-xs)] text-[var(--status-danger)]">{{ createError }}</p>
            </div>
            <template #footer="{cancel}">
                <Button variant="ghost" :disabled="createSaving" @click="cancel()">{{ text("decisions.cancel") }}</Button>
                <Button :disabled="createSaving" data-secrets-create-submit @click="submitCreate">{{ text("decisions.save") }}</Button>
            </template>
        </FloatingWindow>
    </div>
</template>
