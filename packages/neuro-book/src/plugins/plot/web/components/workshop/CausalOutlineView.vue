<script setup lang="ts">
/**
 * 模式 2 缩进因果大纲（docs/specs/plot/author-ui.md 输出 9）。
 * 键盘编排：
 * - `Enter`：同级新建拍（继承当前拍主前因与安放位置）；
 * - `Tab`：在当前拍下生后果（自动挂 `causedBy: [beat.id]`）；
 * - `Shift+Tab`：为当前拍补前因（在行内打开前因输入/选择器）；
 * - `Esc`：退出行内编辑并把焦点交还给对应大纲行按钮（不构成焦点陷阱）。
 * 多前因拍以副行 `↳ 另源于 <前因名>` 标注除主前因外的其余有效前因。
 */
import {computed, nextTick, shallowRef} from "vue";

import {Button, Input, Select} from "@notnotype/nb-ui/components";

import type {PlotLineSummary} from "../../../core/author/lines";
import type {WorkshopBeat} from "../../../core/author/workshop";
import {chapterLabel} from "../../labels";
import type {ChapterIndex} from "../../labels";
import {usePlotText} from "../../text";
import {buildCausalOutline, shortBeatTitle} from "./workshop-model";

export interface InlineDraft {
    readonly kind: "sibling" | "effect" | "cause";
    readonly anchorId: string;
    readonly primaryCause: string | null;
}

const props = defineProps<{
    beats: readonly WorkshopBeat[];
    allBeats: readonly WorkshopBeat[];
    allBeatsById: ReadonlyMap<string, WorkshopBeat>;
    plotLinesById: ReadonlyMap<string, PlotLineSummary>;
    chapters: ChapterIndex;
    selectedId: string | null;
    canWrite: boolean;
    blockedReason: string;
    externalDraft: InlineDraft | null;
}>();

const emit = defineEmits<{
    (event: "select", id: string): void;
    (event: "edit", beat: WorkshopBeat, anchor: HTMLElement | null): void;
    (event: "create-sibling", anchor: WorkshopBeat, primaryCause: string | null, text: string): void;
    (event: "create-effect", anchor: WorkshopBeat, text: string): void;
    (event: "add-cause-link", anchor: WorkshopBeat, causeId: string): void;
    (event: "create-cause-beat", anchor: WorkshopBeat, text: string): void;
    (event: "fix-inversion", beat: WorkshopBeat, causeId: string, anchor: HTMLElement | null): void;
    (event: "clear-external-draft"): void;
}>();

const text = usePlotText();
const localDraft = shallowRef<InlineDraft | null>(null);
const draftText = shallowRef("");
const pickCause = shallowRef("__new__");
const rowButtons = new Map<string, HTMLButtonElement>();

const activeDraft = computed(() => localDraft.value ?? props.externalDraft);
const rows = computed(() => buildCausalOutline(props.beats));

const setRowRef = (id: string, el: unknown): void => {
    if (el instanceof HTMLButtonElement) rowButtons.set(id, el);
    else rowButtons.delete(id);
};

const anchorOf = (event: Event): HTMLElement | null =>
    event.currentTarget instanceof HTMLElement ? event.currentTarget : null;

const placeText = (beat: WorkshopBeat): string => {
    if (beat.orphaned && beat.at.kind === "chapter") return text("workshop.orphanedChapter", {id: beat.at.chapter});
    if (beat.at.kind === "prehistory") return text("workshop.prehistory");
    if (beat.at.kind === "unscheduled") return text("chapter.unscheduled");
    return chapterLabel(beat.at.chapter, props.chapters, text);
};

const lineTier = (id: string): "main" | "side" =>
    props.plotLinesById.get(id)?.tier === "main" ? "main" : "side";

const focusInlineInput = async (): Promise<void> => {
    await nextTick();
    const input = document.querySelector<HTMLInputElement>("[data-outline-inline-input]");
    input?.focus();
};

const openDraft = (draft: InlineDraft): void => {
    if (!props.canWrite) return;
    localDraft.value = draft;
    draftText.value = "";
    pickCause.value = "__new__";
    void focusInlineInput();
};

const cancelDraft = async (): Promise<void> => {
    const returnId = activeDraft.value?.anchorId ?? props.selectedId;
    localDraft.value = null;
    draftText.value = "";
    emit("clear-external-draft");
    await nextTick();
    if (returnId !== null) rowButtons.get(returnId)?.focus();
};

const submitDraft = async (anchor: WorkshopBeat): Promise<void> => {
    const draft = activeDraft.value;
    if (draft === null || !props.canWrite) return;
    if (draft.kind === "cause" && pickCause.value !== "__new__") {
        emit("add-cause-link", anchor, pickCause.value);
        await cancelDraft();
        return;
    }
    const value = draftText.value.trim();
    if (value === "") return;
    if (draft.kind === "sibling") emit("create-sibling", anchor, draft.primaryCause, value);
    else if (draft.kind === "effect") emit("create-effect", anchor, value);
    else emit("create-cause-beat", anchor, value);
    await cancelDraft();
};

const onRowKeydown = (event: KeyboardEvent, beat: WorkshopBeat, primaryCause: string | null): void => {
    if (!props.canWrite) return;
    if (event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        openDraft({kind: "sibling", anchorId: beat.id, primaryCause});
    } else if (event.key === "Tab" && !event.shiftKey) {
        event.preventDefault();
        openDraft({kind: "effect", anchorId: beat.id, primaryCause});
    } else if (event.key === "Tab" && event.shiftKey) {
        event.preventDefault();
        openDraft({kind: "cause", anchorId: beat.id, primaryCause});
    } else if (event.key === "Escape" && activeDraft.value !== null) {
        event.preventDefault();
        void cancelDraft();
    }
};

const causeChoices = (anchor: WorkshopBeat) => {
    const existing = new Set(anchor.causedBy);
    return [
        {value: "__new__", label: `+ ${text("workshop.newBeat")}`},
        ...props.allBeats
            .filter((b) => b.id !== anchor.id && !existing.has(b.id))
            .map((b) => ({value: b.id, label: `${placeText(b)} · ${shortBeatTitle(b.text, 24)}`})),
    ];
};
</script>

<template>
    <section class="flex min-w-0 flex-col gap-2" data-causal-outline>
        <p class="text-[11px] text-[var(--text-muted)]">{{ text("workshop.outlineShortcuts") }}</p>

        <p v-if="rows.length === 0" class="py-8 text-center text-[length:var(--text-sm)] text-[var(--text-muted)]">
            {{ text("workshop.empty") }}
        </p>

        <ul v-else class="flex flex-col divide-y divide-[var(--divider)] border-y border-[var(--divider)]">
            <li
                v-for="row in rows"
                :key="row.beat.id"
                class="flex flex-col"
                :data-beat-id="row.beat.id"
                :data-outline-depth="row.depth"
                :data-beat-inverted="row.beat.causal.inversions.length > 0 ? 'true' : 'false'"
                :data-beat-unlinked="row.beat.causal.inbox === 'unlinked' ? 'true' : 'false'"
                :data-beat-standalone="row.beat.standalone ? 'true' : 'false'"
            >
                <div
                    class="flex items-center gap-2 py-2 pr-2 transition-colors hover:bg-[var(--surface-hover)]"
                    :class="row.beat.id === props.selectedId ? 'bg-[var(--surface-selected)]' : ''"
                    :style="{paddingLeft: `${10 + row.depth * 22}px`}"
                >
                    <button
                        :ref="(el) => setRowRef(row.beat.id, el)"
                        type="button"
                        class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left nb-ui-focus-ring"
                        :data-outline-row="row.beat.id"
                        @click="emit('select', row.beat.id)"
                        @keydown="onRowKeydown($event, row.beat, row.primaryCause)"
                    >
                        <span
                            v-if="row.beat.causal.inbox === 'unlinked'"
                            class="size-2.5 shrink-0 rounded-full border border-dashed border-[var(--text-muted)]"
                            aria-hidden="true"
                        />
                        <span
                            v-else-if="row.beat.causal.inversions.length > 0"
                            class="size-2.5 shrink-0 rounded-full bg-[var(--status-danger)]"
                            aria-hidden="true"
                        />
                        <span
                            v-else-if="row.beat.lines.length > 0"
                            class="size-2 shrink-0 rounded-full"
                            :class="lineTier(row.beat.lines[0]!) === 'main' ? 'bg-[var(--accent-main)]' : 'bg-[var(--text-muted)]'"
                            aria-hidden="true"
                        />
                        <span v-else class="size-2 shrink-0 rounded-full bg-[var(--text-muted)]" aria-hidden="true" />
                        <span class="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">{{ placeText(row.beat) }}</span>
                        <span
                            class="min-w-0 flex-1 truncate text-[length:var(--text-sm)]"
                            :class="row.beat.causal.inbox === 'unlinked' ? 'text-[var(--text-secondary)]' : 'text-[var(--text-main)]'"
                        >{{ row.beat.text }}</span>
                    </button>

                    <button
                        v-for="inv in row.beat.causal.inversions"
                        :key="inv.causeId"
                        type="button"
                        class="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--status-danger)] hover:bg-[var(--surface-secondary)] nb-ui-focus-ring"
                        :data-inversion-badge="`${row.beat.id}:${inv.causeId}`"
                        @click.stop="emit('fix-inversion', row.beat, inv.causeId, anchorOf($event))"
                    >
                        <span class="i-lucide-alert-triangle size-3" aria-hidden="true" />
                        <span>{{ text("workshop.inverted") }}</span>
                    </button>

                    <div class="flex shrink-0 items-center gap-1">
                        <Button
                            size="sm"
                            variant="ghost"
                            :disabled="!props.canWrite"
                            :title="props.blockedReason || text('workshop.addEffect')"
                            :data-outline-add-effect="row.beat.id"
                            @click.stop="openDraft({kind: 'effect', anchorId: row.beat.id, primaryCause: row.primaryCause})"
                        >+→</Button>
                        <Button
                            size="sm"
                            variant="ghost"
                            :disabled="!props.canWrite"
                            :title="props.blockedReason || undefined"
                            :data-outline-edit="row.beat.id"
                            @click.stop="emit('edit', row.beat, anchorOf($event))"
                        >{{ text("edit.edit") }}</Button>
                    </div>
                </div>

                <!-- 多前因副行：↳ 另源于 <前因名> -->
                <div
                    v-for="extraId in row.extraCauses"
                    :key="extraId"
                    class="flex items-center gap-1.5 pb-1 text-[11px] text-[var(--text-muted)]"
                    :style="{paddingLeft: `${30 + row.depth * 22}px`}"
                    :data-also-from="`${row.beat.id}:${extraId}`"
                >
                    <button
                        type="button"
                        class="cursor-pointer truncate hover:text-[var(--accent-main)] nb-ui-focus-ring"
                        @click="emit('select', extraId)"
                    >{{ text("workshop.alsoFrom", {name: shortBeatTitle(props.allBeatsById.get(extraId)?.text ?? extraId, 28)}) }}</button>
                </div>

                <!-- 行内快捷键编辑条（Enter / Tab / Shift+Tab 触发，Esc 退出并回焦原行） -->
                <form
                    v-if="activeDraft?.anchorId === row.beat.id"
                    class="flex flex-wrap items-center gap-1.5 bg-[var(--surface-secondary)] py-1.5 pr-2"
                    :style="{paddingLeft: `${10 + (row.depth + (activeDraft.kind === 'effect' ? 1 : 0)) * 22}px`}"
                    :data-outline-inline-form="activeDraft.kind"
                    @submit.prevent="void submitDraft(row.beat)"
                    @keydown.esc.prevent.stop="void cancelDraft()"
                >
                    <span class="text-[11px] font-medium text-[var(--text-muted)]">
                        {{ activeDraft.kind === "effect" ? text("workshop.addEffect") : activeDraft.kind === "cause" ? text("workshop.addCause") : text("workshop.newBeat") }}
                    </span>
                    <Select
                        v-if="activeDraft.kind === 'cause'"
                        size="sm"
                        class="w-48"
                        :options="causeChoices(row.beat)"
                        :model-value="pickCause"
                        data-outline-pick-cause
                        @update:model-value="(v: string) => (pickCause = v)"
                    />
                    <Input
                        v-if="activeDraft.kind !== 'cause' || pickCause === '__new__'"
                        size="sm"
                        class="min-w-[160px] flex-1"
                        :model-value="draftText"
                        :placeholder="text('workshop.quickAddPlaceholder')"
                        data-outline-inline-input
                        @update:model-value="(v: string) => (draftText = v)"
                    />
                    <Button size="sm" variant="primary" type="submit" data-outline-inline-submit>{{ text("workshop.saveBeat") }}</Button>
                    <Button size="sm" variant="ghost" type="button" data-outline-inline-cancel @click="void cancelDraft()">{{ text("edit.cancel") }}</Button>
                </form>
            </li>
        </ul>
    </section>
</template>
