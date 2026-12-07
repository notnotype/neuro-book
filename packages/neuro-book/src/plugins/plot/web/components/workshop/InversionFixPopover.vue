<script setup lang="ts">
/**
 * 非阻断时间倒置修正浮层（docs/specs/plot/author-ui.md 输出 9，`[data-inversion-fix-popover]`）。
 * 提供三项操作：把本拍挪到前因之后、把前因挪到本拍之前、解除该因果边。
 */
import {Button, Popover} from "@notnotype/nb-ui/components";

import type {WorkshopBeat} from "../../../core/author/workshop";
import {chapterLabel} from "../../labels";
import type {ChapterIndex} from "../../labels";
import {usePlotText} from "../../text";
import {shortBeatTitle} from "./workshop-model";

export interface InversionFixTarget {
    readonly beat: WorkshopBeat;
    readonly causeId: string;
}

const props = defineProps<{
    open: boolean;
    anchor: HTMLElement | null;
    target: InversionFixTarget | null;
    cause: WorkshopBeat | null;
    chapters: ChapterIndex;
    stale: boolean;
    busy: boolean;
    error: string;
    canWrite: boolean;
    blockedReason: string;
}>();

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "recheck"): void;
    (event: "move-self-after", target: InversionFixTarget): void;
    (event: "move-cause-before", target: InversionFixTarget): void;
    (event: "remove-edge", target: InversionFixTarget): void;
}>();

const text = usePlotText();

const placeText = (beat: WorkshopBeat | null): string => {
    if (beat === null) return "";
    if (beat.orphaned && beat.at.kind === "chapter") return text("workshop.orphanedChapter", {id: beat.at.chapter});
    if (beat.at.kind === "prehistory") return text("workshop.prehistory");
    if (beat.at.kind === "unscheduled") return text("chapter.unscheduled");
    return chapterLabel(beat.at.chapter, props.chapters, text);
};
</script>

<template>
    <Popover
        :open="props.open && props.target !== null"
        :anchor="props.anchor"
        side="bottom"
        align="start"
        @update:open="(v: boolean) => emit('update:open', v)"
    >
        <div
            v-if="props.target !== null"
            role="dialog"
            :aria-label="text('workshop.fixInversion')"
            class="flex w-72 flex-col gap-2.5 p-3 text-[length:var(--text-xs)]"
            data-inversion-fix-popover
        >
            <div class="flex items-start justify-between gap-2">
                <div class="flex items-center gap-1.5 font-semibold text-[var(--status-danger)]">
                    <span class="i-lucide-alert-triangle size-3.5 shrink-0" aria-hidden="true" />
                    <span>{{ text("workshop.fixInversion") }}</span>
                </div>
                <button
                    type="button"
                    class="rounded px-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-main)] nb-ui-focus-ring"
                    :aria-label="text('edit.cancel')"
                    @click="emit('update:open', false)"
                >×</button>
            </div>

            <div class="flex flex-col gap-1 rounded-[var(--radius-control)] border border-[var(--divider)] bg-[var(--surface-secondary)] px-2.5 py-2">
                <p class="truncate text-[var(--text-main)]">
                    <span class="tabular-nums text-[var(--text-muted)]">{{ placeText(props.target.beat) }} · </span>
                    {{ shortBeatTitle(props.target.beat.text, 26) }}
                </p>
                <p class="truncate text-[var(--status-danger)]">
                    ← {{ placeText(props.cause) }} · {{ props.cause !== null ? shortBeatTitle(props.cause.text, 26) : props.target.causeId }}
                </p>
            </div>

            <div v-if="props.stale" class="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning)] px-2 py-1 text-[var(--status-warning)]" data-popover-stale>
                <span>{{ text("edit.stale") }}</span>
                <Button size="sm" variant="ghost" @click="emit('recheck')">{{ text("edit.recheck") }}</Button>
            </div>

            <p v-if="props.error !== ''" role="alert" class="rounded-[var(--radius-control)] border border-[var(--status-danger)] px-2 py-1 text-[var(--status-danger)]" data-popover-error>
                {{ props.error }}
            </p>

            <p v-if="!props.canWrite && props.blockedReason !== ''" class="text-[var(--text-muted)]">
                {{ props.blockedReason }}
            </p>

            <div class="flex flex-col gap-1.5">
                <Button
                    size="sm"
                    variant="secondary"
                    class="w-full justify-start"
                    :disabled="!props.canWrite || props.busy || props.stale || props.cause === null || props.cause.at.kind === 'unscheduled'"
                    data-fix-move-self
                    @click="emit('move-self-after', props.target)"
                >{{ text("workshop.fixMoveSelfAfter") }}</Button>
                <Button
                    size="sm"
                    variant="secondary"
                    class="w-full justify-start"
                    :disabled="!props.canWrite || props.busy || props.stale || props.cause === null || props.target.beat.at.kind === 'unscheduled'"
                    data-fix-move-cause
                    @click="emit('move-cause-before', props.target)"
                >{{ text("workshop.fixMoveCauseBefore") }}</Button>
                <Button
                    size="sm"
                    variant="ghost"
                    class="w-full justify-start text-[var(--status-danger)]"
                    :disabled="!props.canWrite || props.busy || props.stale"
                    data-fix-remove-edge
                    @click="emit('remove-edge', props.target)"
                >{{ text("workshop.fixRemoveEdge") }}</Button>
            </div>
        </div>
    </Popover>
</template>
