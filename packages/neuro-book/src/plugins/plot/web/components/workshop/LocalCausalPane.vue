<script setup lang="ts">
/**
 * 故事编排右栏：局部因果面板（docs/specs/plot/author-ui.md 输出 8，`t48-r3-local-causal-default=auto`）。
 * 展示当前选中拍或当前承载节点内的跨章前因、跨章后果与本章未接因拍，支持快速接因与一键标日常独立拍。
 */
import {computed, shallowRef} from "vue";

import {Button, Select} from "@notnotype/nb-ui/components";

import type {WorkshopBeat} from "../../../core/author/workshop";
import {chapterLabel} from "../../labels";
import type {ChapterIndex} from "../../labels";
import {usePlotText} from "../../text";
import {shortBeatTitle} from "./workshop-model";

const props = defineProps<{
    beats: readonly WorkshopBeat[];
    allBeatsById: ReadonlyMap<string, WorkshopBeat>;
    allBeats: readonly WorkshopBeat[];
    selected: WorkshopBeat | null;
    chapters: ChapterIndex;
    canWrite: boolean;
    blockedReason: string;
}>();

const emit = defineEmits<{
    (event: "select-beat", id: string): void;
    (event: "mark-standalone", beat: WorkshopBeat, value: boolean): void;
    (event: "link-cause", beat: WorkshopBeat, causeId: string): void;
    (event: "unlink-cause", beat: WorkshopBeat, causeId: string): void;
}>();

const text = usePlotText();
const NONE = "__none__";
const pickCause = shallowRef(NONE);

const placeText = (beat: WorkshopBeat): string => {
    if (beat.orphaned && beat.at.kind === "chapter") return text("workshop.orphanedChapter", {id: beat.at.chapter});
    if (beat.at.kind === "prehistory") return text("workshop.prehistory");
    if (beat.at.kind === "unscheduled") return text("chapter.unscheduled");
    return chapterLabel(beat.at.chapter, props.chapters, text);
};

const sameChapter = (a: WorkshopBeat, b: WorkshopBeat): boolean =>
    a.at.kind === "chapter" && b.at.kind === "chapter" && a.at.chapter === b.at.chapter && !a.orphaned && !b.orphaned;

const crossCauses = computed(() => {
    const scope = props.selected !== null ? [props.selected] : props.beats;
    const out: {beat: WorkshopBeat; cause: WorkshopBeat}[] = [];
    const seen = new Set<string>();
    for (const beat of scope) {
        for (const causeId of beat.causal.activeCauses) {
            const cause = props.allBeatsById.get(causeId);
            if (cause === undefined) continue;
            if (props.selected === null && sameChapter(beat, cause)) continue;
            const key = `${cause.id}->${beat.id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({beat, cause});
        }
    }
    return out;
});

const crossEffects = computed(() => {
    const scope = props.selected !== null ? [props.selected] : props.beats;
    const out: {beat: WorkshopBeat; effect: WorkshopBeat}[] = [];
    const seen = new Set<string>();
    for (const beat of scope) {
        for (const effectId of beat.causal.activeEffects) {
            const effect = props.allBeatsById.get(effectId);
            if (effect === undefined) continue;
            if (props.selected === null && sameChapter(beat, effect)) continue;
            const key = `${beat.id}->${effect.id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({beat, effect});
        }
    }
    return out;
});

const unlinkedInScope = computed(() => props.beats.filter((beat) => beat.causal.inbox === "unlinked"));

const causeOptions = computed(() => {
    const target = props.selected;
    if (target === null) return [];
    const existing = new Set(target.causedBy);
    return [
        {value: NONE, label: text("workshop.pickCause")},
        ...props.allBeats
            .filter((b) => b.id !== target.id && !existing.has(b.id))
            .map((b) => ({value: b.id, label: `${placeText(b)} · ${shortBeatTitle(b.text, 22)}`})),
    ];
});

const applyLinkCause = (): void => {
    if (props.selected === null || pickCause.value === NONE) return;
    emit("link-cause", props.selected, pickCause.value);
    pickCause.value = NONE;
};
</script>

<template>
    <aside class="flex flex-col gap-4 text-[length:var(--text-xs)]" :aria-label="text('workshop.localCausal')" data-local-causal-pane>
        <div class="flex items-center justify-between gap-2 border-b border-[var(--divider)] pb-2">
            <h2 class="font-semibold text-[var(--text-main)]">{{ text("workshop.localCausal") }}</h2>
            <span v-if="props.selected !== null" class="truncate text-[var(--text-muted)]">{{ shortBeatTitle(props.selected.text, 14) }}</span>
        </div>

        <div v-if="props.selected !== null && props.canWrite" class="flex flex-col gap-1.5">
            <span class="text-[var(--text-muted)]">{{ text("workshop.addCause") }}</span>
            <div class="flex items-center gap-1.5">
                <Select class="min-w-0 flex-1" size="sm" :options="causeOptions" :model-value="pickCause" data-local-pick-cause @update:model-value="(v: string) => (pickCause = v)" />
                <Button size="sm" variant="secondary" :disabled="pickCause === NONE" data-local-link-cause @click="applyLinkCause">+</Button>
            </div>
        </div>

        <section v-if="crossCauses.length > 0" class="flex flex-col gap-1.5" data-local-causes>
            <h3 class="font-medium text-[var(--text-muted)]">{{ text("workshop.localCrossCauses") }}</h3>
            <ul class="flex flex-col gap-1">
                <li v-for="item in crossCauses" :key="`${item.cause.id}-${item.beat.id}`" class="flex items-start justify-between gap-1 rounded-[var(--radius-control)] border border-[var(--divider)] px-2 py-1.5">
                    <button type="button" class="min-w-0 flex-1 cursor-pointer text-left text-[var(--text-main)] hover:text-[var(--accent-main)] nb-ui-focus-ring" @click="emit('select-beat', item.cause.id)">
                        <span class="block text-[11px] tabular-nums text-[var(--text-muted)]">{{ placeText(item.cause) }}</span>
                        <span class="block truncate">{{ shortBeatTitle(item.cause.text, 34) }}</span>
                    </button>
                    <button
                        v-if="props.selected?.id === item.beat.id && props.canWrite"
                        type="button"
                        class="shrink-0 rounded px-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--status-danger)] nb-ui-focus-ring"
                        :aria-label="text('workshop.removeCause')"
                        :title="text('workshop.removeCause')"
                        @click="emit('unlink-cause', item.beat, item.cause.id)"
                    >×</button>
                </li>
            </ul>
        </section>

        <section v-if="crossEffects.length > 0" class="flex flex-col gap-1.5" data-local-effects>
            <h3 class="font-medium text-[var(--text-muted)]">{{ text("workshop.localCrossEffects") }}</h3>
            <ul class="flex flex-col gap-1">
                <li v-for="item in crossEffects" :key="`${item.beat.id}-${item.effect.id}`" class="rounded-[var(--radius-control)] border border-[var(--divider)] px-2 py-1.5">
                    <button type="button" class="w-full cursor-pointer text-left text-[var(--text-main)] hover:text-[var(--accent-main)] nb-ui-focus-ring" @click="emit('select-beat', item.effect.id)">
                        <span class="block text-[11px] tabular-nums text-[var(--text-muted)]">{{ placeText(item.effect) }}</span>
                        <span class="block truncate">{{ shortBeatTitle(item.effect.text, 34) }}</span>
                    </button>
                </li>
            </ul>
        </section>

        <section v-if="unlinkedInScope.length > 0" class="flex flex-col gap-1.5" data-local-unlinked>
            <h3 class="flex items-center gap-1.5 font-medium text-[var(--text-muted)]">
                <span class="size-2.5 rounded-full border border-dashed border-[var(--text-muted)]" aria-hidden="true" />
                <span>{{ text("workshop.localUnlinked") }} ({{ unlinkedInScope.length }})</span>
            </h3>
            <ul class="flex flex-col gap-1">
                <li v-for="beat in unlinkedInScope" :key="beat.id" class="flex items-center justify-between gap-1.5 rounded-[var(--radius-control)] border border-dashed border-[var(--divider)] px-2 py-1.5">
                    <button type="button" class="min-w-0 flex-1 cursor-pointer truncate text-left text-[var(--text-secondary)] hover:text-[var(--text-main)] nb-ui-focus-ring" @click="emit('select-beat', beat.id)">
                        {{ shortBeatTitle(beat.text, 24) }}
                    </button>
                    <Button
                        size="sm"
                        variant="ghost"
                        :disabled="!props.canWrite"
                        :title="props.blockedReason || undefined"
                        :data-local-standalone="beat.id"
                        @click="emit('mark-standalone', beat, true)"
                    >{{ text("workshop.markStandalone") }}</Button>
                </li>
            </ul>
        </section>

        <p v-if="crossCauses.length === 0 && crossEffects.length === 0 && unlinkedInScope.length === 0" class="text-[var(--text-muted)]">
            {{ text("workshop.localEmpty") }}
        </p>
    </aside>
</template>
