<script setup lang="ts">
/**
 * 节拍编辑/新建/拆合锚定浮层（docs/specs/plot/author-ui.md 输出 8）。
 * 打开已有拍时通过 `client.canonRead("object", {ref: {kind: "change", id}})` 延迟读取完整 `StoryChange`
 * （保留完整未截断 `text`、`patches`、`told`、`links`），保存经编辑意图队列重建提交。
 */
import {computed, shallowRef, watch} from "vue";

import type {ChapterItem, Placement, StoryChange} from "@notnotype/nb-canon/schema";
import {Button, Input, Popover, Select} from "@notnotype/nb-ui/components";

import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";

import type {PlotLineSummary} from "../../../core/author/lines";
import type {WorkshopBeat} from "../../../core/author/workshop";
import type {PlotAuthorClient} from "../../author";
import {usePlotText} from "../../text";
import {shortBeatTitle} from "./workshop-model";

export interface BeatEditorTarget {
    readonly mode: "create" | "edit";
    readonly beat?: WorkshopBeat;
    readonly defaultCarrier?: string | null;
    readonly defaultLine?: string | null;
}

export interface BeatSavePayload {
    readonly text: string;
    readonly kind: "written" | "plan";
    readonly at: Placement;
    readonly lines: readonly string[];
    readonly castWho: readonly string[];
    readonly causedBy: readonly string[];
    readonly standalone: boolean;
}

const props = defineProps<{
    open: boolean;
    anchor: HTMLElement | null;
    target: BeatEditorTarget | null;
    client: PlotAuthorClient;
    chapters: readonly ChapterItem[];
    plotLines: readonly PlotLineSummary[];
    allBeats: readonly WorkshopBeat[];
    personOptions: readonly {readonly id: string; readonly name: string}[];
    line: string;
    stale: boolean;
    busy: boolean;
    error: string;
    canWrite: boolean;
    blockedReason: string;
}>();

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "recheck"): void;
    (event: "create", payload: BeatSavePayload): void;
    (event: "save", beat: WorkshopBeat, payload: BeatSavePayload, baseline: {readonly text: string; readonly at: Placement}): void;
    (event: "split-plan", beat: WorkshopBeat, firstText: string, secondText: string): void;
    (event: "merge-plan", beat: WorkshopBeat, otherId: string, mergedText: string): void;
}>();

const text = usePlotText();
const NONE = "__none__";

const loadingFull = shallowRef(false);
const localError = shallowRef("");
const beatText = shallowRef("");
const beatKind = shallowRef<"written" | "plan">("plan");
const carrierKey = shallowRef("unscheduled");
const orderNum = shallowRef("1");
const selectedLines = shallowRef<string[]>([]);
const selectedCast = shallowRef<string[]>([]);
const selectedCauses = shallowRef<string[]>([]);
const standalone = shallowRef(false);
const confirmWrittenMove = shallowRef(false);
const baselineRef = shallowRef<{readonly text: string; readonly at: Placement} | null>(null);
const hasChapterTelling = shallowRef(false);

// 拆分 / 合并未写计划的折叠子表单
const subAction = shallowRef<"none" | "split" | "merge">("none");
const splitSecondText = shallowRef("");
const mergeOtherId = shallowRef(NONE);
const mergeResultText = shallowRef("");

const placeKeyOf = (at: Placement): string => {
    if (at.kind === "prehistory") return "prehistory";
    if (at.kind === "unscheduled") return "unscheduled";
    return `chapter:${at.chapter}`;
};

const orderOf = (at: Placement): string => {
    if (at.kind === "prehistory") return String(at.order);
    if (at.kind === "chapter") return String(at.key);
    return "1";
};

const buildPlacement = (): Placement => {
    const num = Number.parseInt(orderNum.value, 10);
    const safeOrder = Number.isFinite(num) ? num : 1;
    const linePart = props.line !== MAIN_LINE ? {line: props.line} : {};
    if (carrierKey.value === "prehistory") return {kind: "prehistory", order: safeOrder, ...linePart};
    if (carrierKey.value.startsWith("chapter:")) {
        return {kind: "chapter", chapter: carrierKey.value.slice("chapter:".length), key: safeOrder, ...linePart};
    }
    return {kind: "unscheduled"};
};

const keyOfTarget = computed(() => {
    if (!props.open || props.target === null) return "";
    return props.target.mode === "edit" ? `edit:${props.target.beat?.id ?? ""}` : `create:${props.target.defaultCarrier ?? ""}:${props.target.defaultLine ?? ""}`;
});

let loadSeq = 0;
watch(keyOfTarget, async (key) => {
    localError.value = "";
    confirmWrittenMove.value = false;
    subAction.value = "none";
    splitSecondText.value = "";
    mergeOtherId.value = NONE;
    mergeResultText.value = "";
    if (key === "" || props.target === null) return;

    if (props.target.mode === "create") {
        loadingFull.value = false;
        beatText.value = "";
        beatKind.value = "plan";
        const def = props.target.defaultCarrier;
        carrierKey.value = def && def !== "all" && def !== "orphaned" ? def : (props.chapters.length > 0 ? `chapter:${props.chapters[props.chapters.length - 1]!.id}` : "unscheduled");
        orderNum.value = "1";
        selectedLines.value = props.target.defaultLine ? [props.target.defaultLine] : [];
        selectedCast.value = [];
        selectedCauses.value = [];
        standalone.value = false;
        hasChapterTelling.value = false;
        baselineRef.value = null;
        return;
    }

    const beat = props.target.beat;
    if (beat === undefined) return;
    // 先用摘要占位，再按需读完整 StoryChange 对象
    beatText.value = beat.text;
    beatKind.value = beat.kind;
    carrierKey.value = placeKeyOf(beat.at);
    orderNum.value = orderOf(beat.at);
    selectedLines.value = [...beat.lines];
    selectedCast.value = beat.cast.flatMap((m) => (m.who !== undefined && m.role === "present" ? [m.who] : []));
    selectedCauses.value = [...beat.causedBy];
    standalone.value = beat.standalone;
    hasChapterTelling.value = beat.hasChapterTelling;
    baselineRef.value = {text: beat.text, at: beat.at};

    const seq = ++loadSeq;
    loadingFull.value = true;
    const res = await props.client.canonRead("object", {ref: {kind: "change", id: beat.id}});
    if (seq !== loadSeq) return;
    loadingFull.value = false;
    if (!res.ok || res.value.object === null || res.value.object === undefined) return;
    const full = res.value.object as StoryChange;
    beatText.value = full.text;
    beatKind.value = full.kind;
    carrierKey.value = placeKeyOf(full.at);
    orderNum.value = orderOf(full.at);
    selectedLines.value = [...full.lines];
    selectedCast.value = (full.cast ?? []).flatMap((m) => (m.who !== undefined && m.role === "present" ? [m.who] : []));
    selectedCauses.value = [...(full.causedBy ?? [])];
    standalone.value = full.standalone === true;
    hasChapterTelling.value = full.told.some((t) => t.source === "chapter");
    baselineRef.value = {text: full.text, at: full.at};
});

const placementOptions = computed(() => {
    const base = [
        {value: "prehistory", label: text("workshop.prehistory")},
        ...props.chapters.map((ch) => ({value: `chapter:${ch.id}`, label: `${text("chapter.of", {index: ch.index})}${ch.title ? ` ${ch.title}` : ""}`})),
        {value: "unscheduled", label: text("workshop.unscheduled")},
    ];
    // 若编辑的是“原章已移出”的拍，保留当前选项避免下拉错乱
    if (carrierKey.value.startsWith("chapter:") && !base.some((o) => o.value === carrierKey.value)) {
        const id = carrierKey.value.slice("chapter:".length);
        base.push({value: carrierKey.value, label: text("workshop.orphanedChapter", {id})});
    }
    return base;
});

const kindOptions = computed(() => [
    {value: "plan", label: text("workshop.beatKindPlan")},
    {value: "written", label: text("workshop.beatKindWritten")},
]);

const pickLine = shallowRef(NONE);
const pickCast = shallowRef(NONE);
const pickCause = shallowRef(NONE);

const availableLineOptions = computed(() => [
    {value: NONE, label: "+"},
    ...props.plotLines.filter((l) => !selectedLines.value.includes(l.id)).map((l) => ({value: l.id, label: l.name})),
]);

const availableCastOptions = computed(() => [
    {value: NONE, label: "+"},
    ...props.personOptions.filter((p) => !selectedCast.value.includes(p.id)).map((p) => ({value: p.id, label: p.name})),
]);

const availableCauseOptions = computed(() => {
    const selfId = props.target?.beat?.id;
    return [
        {value: NONE, label: text("workshop.pickCause")},
        ...props.allBeats
            .filter((b) => b.id !== selfId && !selectedCauses.value.includes(b.id))
            .map((b) => ({value: b.id, label: shortBeatTitle(b.text, 24)})),
    ];
});

const mergeCandidateOptions = computed(() => {
    const selfId = props.target?.beat?.id;
    return [
        {value: NONE, label: text("workshop.pickTarget")},
        ...props.allBeats
            .filter((b) => b.id !== selfId && b.kind === "plan" && b.status === "active")
            .map((b) => ({value: b.id, label: shortBeatTitle(b.text, 24)})),
    ];
});

const addLine = (id: string): void => {
    if (id !== NONE && !selectedLines.value.includes(id)) selectedLines.value = [...selectedLines.value, id];
    pickLine.value = NONE;
};
const removeLine = (id: string): void => {
    selectedLines.value = selectedLines.value.filter((x) => x !== id);
};

const addCast = (id: string): void => {
    if (id !== NONE && !selectedCast.value.includes(id)) selectedCast.value = [...selectedCast.value, id];
    pickCast.value = NONE;
};
const removeCast = (id: string): void => {
    selectedCast.value = selectedCast.value.filter((x) => x !== id);
};

const addCause = (id: string): void => {
    if (id !== NONE && !selectedCauses.value.includes(id)) {
        selectedCauses.value = [...selectedCauses.value, id];
        standalone.value = false;
    }
    pickCause.value = NONE;
};
const removeCause = (id: string): void => {
    selectedCauses.value = selectedCauses.value.filter((x) => x !== id);
};

const labelOfLine = (id: string): string => props.plotLines.find((l) => l.id === id)?.name ?? id;
const labelOfPerson = (id: string): string => props.personOptions.find((p) => p.id === id)?.name ?? id;
const labelOfBeat = (id: string): string => {
    const found = props.allBeats.find((b) => b.id === id);
    return found === undefined ? id : shortBeatTitle(found.text, 22);
};

const isCrossChapterWrittenMove = computed(() => {
    if (props.target?.mode !== "edit" || !hasChapterTelling.value || baselineRef.value === null) return false;
    return placeKeyOf(baselineRef.value.at) !== carrierKey.value;
});

const submitSave = (): void => {
    localError.value = "";
    const trimmed = beatText.value.trim();
    if (trimmed === "") {
        localError.value = text("workshop.textRequired");
        return;
    }
    if (isCrossChapterWrittenMove.value && !confirmWrittenMove.value) {
        confirmWrittenMove.value = true;
        return;
    }
    const payload: BeatSavePayload = {
        text: trimmed,
        kind: beatKind.value,
        at: buildPlacement(),
        lines: selectedLines.value,
        castWho: selectedCast.value,
        causedBy: selectedCauses.value,
        standalone: selectedCauses.value.length === 0 ? standalone.value : false,
    };
    if (props.target?.mode === "create") {
        emit("create", payload);
    } else if (props.target?.beat !== undefined && baselineRef.value !== null) {
        emit("save", props.target.beat, payload, baselineRef.value);
    }
};

const submitSplit = (): void => {
    localError.value = "";
    const first = beatText.value.trim();
    const second = splitSecondText.value.trim();
    if (first === "" || second === "") {
        localError.value = text("workshop.textRequired");
        return;
    }
    if (props.target?.beat !== undefined) emit("split-plan", props.target.beat, first, second);
};

const submitMerge = (): void => {
    localError.value = "";
    if (mergeOtherId.value === NONE) return;
    const merged = mergeResultText.value.trim() || `${beatText.value.trim()}；${props.allBeats.find((b) => b.id === mergeOtherId.value)?.text ?? ""}`;
    if (merged.trim() === "") {
        localError.value = text("workshop.textRequired");
        return;
    }
    if (props.target?.beat !== undefined) emit("merge-plan", props.target.beat, mergeOtherId.value, merged.trim());
};

const openMerge = (): void => {
    subAction.value = subAction.value === "merge" ? "none" : "merge";
    mergeResultText.value = beatText.value.trim();
};

const displayError = computed(() => localError.value || props.error);
</script>

<template>
    <Popover
        :open="props.open && props.target !== null"
        :anchor="props.anchor"
        side="bottom"
        align="end"
        @update:open="(v: boolean) => emit('update:open', v)"
    >
        <div
            v-if="props.target !== null"
            role="dialog"
            :aria-label="props.target.mode === 'create' ? text('workshop.newBeat') : text('workshop.editBeat')"
            class="flex max-h-[80vh] w-[360px] max-w-[92vw] flex-col gap-3 overflow-y-auto p-3.5 text-[length:var(--text-xs)]"
            data-beat-editor-popover
        >
            <div class="flex items-center justify-between gap-2">
                <h3 class="text-[length:var(--text-sm)] font-semibold text-[var(--text-main)]">
                    {{ props.target.mode === "create" ? text("workshop.newBeat") : text("workshop.editBeat") }}
                </h3>
                <button
                    type="button"
                    class="rounded px-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-main)] nb-ui-focus-ring"
                    :aria-label="text('edit.cancel')"
                    @click="emit('update:open', false)"
                >×</button>
            </div>

            <div v-if="props.stale" class="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning)] px-2 py-1 text-[var(--status-warning)]" data-popover-stale>
                <span>{{ text("edit.stale") }}</span>
                <Button size="sm" variant="ghost" @click="emit('recheck')">{{ text("edit.recheck") }}</Button>
            </div>

            <p v-if="displayError !== ''" role="alert" class="rounded-[var(--radius-control)] border border-[var(--status-danger)] px-2 py-1 text-[var(--status-danger)]" data-popover-error>
                {{ displayError }}
            </p>

            <p v-if="loadingFull" class="text-[var(--text-muted)]">{{ text("page.loading") }}</p>

            <label class="flex flex-col gap-1">
                <span class="text-[var(--text-muted)]">{{ text("workshop.textLabel") }}</span>
                <textarea
                    v-model="beatText"
                    rows="3"
                    :placeholder="text('workshop.textPlaceholder')"
                    class="w-full resize-y rounded-[var(--radius-control)] border border-[var(--border-control,var(--divider))] bg-[var(--surface-primary,var(--bg-base))] px-2.5 py-1.5 text-[length:var(--text-sm)] text-[var(--text-main)] nb-ui-focus-ring"
                    data-beat-text-input
                />
            </label>

            <div class="grid grid-cols-2 gap-2">
                <label class="flex flex-col gap-1">
                    <span class="text-[var(--text-muted)]">{{ text("workshop.kindLabel") }}</span>
                    <Select size="sm" :options="kindOptions" :model-value="beatKind" data-beat-kind-select @update:model-value="(v: string) => (beatKind = v as 'written' | 'plan')" />
                </label>
                <label v-if="carrierKey !== 'unscheduled'" class="flex flex-col gap-1">
                    <span class="text-[var(--text-muted)]">{{ text("workshop.orderLabel") }}</span>
                    <Input size="sm" type="number" :model-value="orderNum" data-beat-order-input @update:model-value="(v: string) => (orderNum = v)" />
                </label>
            </div>

            <label class="flex flex-col gap-1">
                <span class="text-[var(--text-muted)]">{{ text("workshop.placementLabel") }}</span>
                <Select size="sm" :options="placementOptions" :model-value="carrierKey" data-beat-placement-select @update:model-value="(v: string) => {carrierKey = v; confirmWrittenMove = false;}" />
            </label>

            <p v-if="confirmWrittenMove" class="rounded-[var(--radius-control)] border border-[var(--status-warning)] bg-[var(--surface-secondary)] px-2 py-1.5 text-[var(--status-warning)]" data-written-move-warning>
                {{ text("workshop.moveWrittenWarning") }}
            </p>

            <div v-if="props.plotLines.length > 0" class="flex flex-col gap-1">
                <span class="text-[var(--text-muted)]">{{ text("workshop.linesLabel") }}</span>
                <div class="flex flex-wrap gap-1">
                    <span v-for="id in selectedLines" :key="id" class="inline-flex items-center gap-1 rounded border border-[var(--divider)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                        <span>{{ labelOfLine(id) }}</span>
                        <button type="button" class="cursor-pointer hover:text-[var(--status-danger)]" @click="removeLine(id)">×</button>
                    </span>
                </div>
                <Select v-if="availableLineOptions.length > 1" size="sm" :options="availableLineOptions" :model-value="pickLine" @update:model-value="addLine" />
            </div>

            <div v-if="props.personOptions.length > 0" class="flex flex-col gap-1">
                <span class="text-[var(--text-muted)]">{{ text("workshop.castLabel") }}</span>
                <div class="flex flex-wrap gap-1">
                    <span v-for="id in selectedCast" :key="id" class="inline-flex items-center gap-1 rounded border border-[var(--divider)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                        <span>{{ labelOfPerson(id) }}</span>
                        <button type="button" class="cursor-pointer hover:text-[var(--status-danger)]" @click="removeCast(id)">×</button>
                    </span>
                </div>
                <Select v-if="availableCastOptions.length > 1" size="sm" :options="availableCastOptions" :model-value="pickCast" @update:model-value="addCast" />
            </div>

            <div class="flex flex-col gap-1">
                <span class="text-[var(--text-muted)]">{{ text("workshop.causesLabel") }}</span>
                <div v-if="selectedCauses.length > 0" class="flex flex-wrap gap-1">
                    <span v-for="id in selectedCauses" :key="id" class="inline-flex items-center gap-1 rounded border border-[var(--divider)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                        <span class="max-w-[220px] truncate">{{ labelOfBeat(id) }}</span>
                        <button type="button" class="cursor-pointer hover:text-[var(--status-danger)]" @click="removeCause(id)">×</button>
                    </span>
                </div>
                <Select v-if="availableCauseOptions.length > 1" size="sm" :options="availableCauseOptions" :model-value="pickCause" data-beat-add-cause @update:model-value="addCause" />
            </div>

            <label v-if="selectedCauses.length === 0" class="flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
                <input v-model="standalone" type="checkbox" class="rounded" data-beat-standalone-checkbox>
                <span>{{ text("workshop.standalone") }}</span>
            </label>

            <!-- 未写计划的合法原子拆分与合并 -->
            <div v-if="props.target.mode === 'edit' && props.target.beat?.kind === 'plan'" class="flex flex-col gap-2 border-t border-[var(--divider)] pt-2">
                <div class="flex items-center gap-2">
                    <Button size="sm" variant="ghost" data-beat-open-split @click="subAction = subAction === 'split' ? 'none' : 'split'">{{ text("workshop.splitPlan") }}</Button>
                    <Button size="sm" variant="ghost" :disabled="mergeCandidateOptions.length <= 1" data-beat-open-merge @click="openMerge">{{ text("workshop.mergePlan") }}</Button>
                </div>

                <div v-if="subAction === 'split'" class="flex flex-col gap-1.5 rounded-[var(--radius-control)] border border-[var(--divider)] bg-[var(--surface-secondary)] p-2" data-split-panel>
                    <label class="flex flex-col gap-1">
                        <span class="text-[var(--text-muted)]">{{ text("workshop.splitSecondLabel") }}</span>
                        <Input size="sm" :model-value="splitSecondText" :placeholder="text('workshop.splitPlaceholder')" data-split-second-input @update:model-value="(v: string) => (splitSecondText = v)" />
                    </label>
                    <Button size="sm" variant="secondary" :disabled="!props.canWrite || props.busy || props.stale" data-split-submit @click="submitSplit">{{ text("workshop.splitConfirm") }}</Button>
                </div>

                <div v-if="subAction === 'merge'" class="flex flex-col gap-1.5 rounded-[var(--radius-control)] border border-[var(--divider)] bg-[var(--surface-secondary)] p-2" data-merge-panel>
                    <label class="flex flex-col gap-1">
                        <span class="text-[var(--text-muted)]">{{ text("workshop.mergeWithLabel") }}</span>
                        <Select size="sm" :options="mergeCandidateOptions" :model-value="mergeOtherId" data-merge-target-select @update:model-value="(v: string) => (mergeOtherId = v)" />
                    </label>
                    <label class="flex flex-col gap-1">
                        <span class="text-[var(--text-muted)]">{{ text("workshop.mergeResultLabel") }}</span>
                        <Input size="sm" :model-value="mergeResultText" data-merge-result-input @update:model-value="(v: string) => (mergeResultText = v)" />
                    </label>
                    <Button size="sm" variant="secondary" :disabled="!props.canWrite || props.busy || props.stale || mergeOtherId === NONE" data-merge-submit @click="submitMerge">{{ text("workshop.mergeConfirm") }}</Button>
                </div>
            </div>

            <div class="flex items-center justify-end gap-2 border-t border-[var(--divider)] pt-2">
                <Button size="sm" variant="ghost" @click="emit('update:open', false)">{{ text("edit.cancel") }}</Button>
                <Button
                    size="sm"
                    variant="primary"
                    :disabled="!props.canWrite || props.busy || props.stale || loadingFull"
                    :title="props.blockedReason || undefined"
                    data-beat-save
                    @click="submitSave"
                >{{ text("workshop.saveBeat") }}</Button>
            </div>
        </div>
    </Popover>
</template>
