<script setup lang="ts">
/**
 * 页头右上角的时光胶囊（同名 .md，docs/specs/canon/author-ui.md 输出 7）：写这一页看的是哪一章、哪条线，两边顺着章走，点中间展开时光
 * 书签带。受控：展开与否、位置都由外面给。要停在某章开头、搜索一章，用展开以后带子上的“在看”。
 */
import {computed} from "vue";

import {IconButton} from "@notnotype/nb-ui/components";

import type {LineOption} from "../../../shared/reads";
import {INITIAL_POSITION} from "../../positions";
import type {PositionChapter} from "../../positions";
import {useCanonText} from "../../text";

const props = withDefaults(defineProps<{
    chapters: readonly PositionChapter[];
    position: string;
    open: boolean;
    /** 展开的那一块的元素 id。 */
    controls: string;
    /** 这个条目一共变过几处；还不知道时为 null，不写。 */
    changes?: number | null;
    planned?: boolean;
    locked?: string;
    notAppeared?: boolean;
    positionGone?: boolean;
    lineOptions?: readonly LineOption[];
    line?: string;
    resolvedLine?: string;
}>(), {changes: null, planned: false, locked: "", notAppeared: false, positionGone: false, lineOptions: () => [], line: "", resolvedLine: ""});
const emit = defineEmits<{
    (event: "update:position", value: string): void;
    (event: "update:open", value: boolean): void;
}>();

const text = useCanonText();
/** 在第几站：0 是最初，之后一章一站（停在一章的开头或末尾都算那一章）；认不出的位置为 -1。 */
const stop = computed(() => (props.position === INITIAL_POSITION ? 0 : props.chapters.findIndex((chapter) => chapter.start === props.position || chapter.end === props.position) + 1 || -1));
const stops = computed(() => [INITIAL_POSITION, ...props.chapters.map((chapter) => chapter.end)]);
const chapterName = (index: number): string => (index <= 0 ? text("position.initial") : text("place.chapter", {index: props.chapters[index - 1]!.index}));
const previous = computed(() => (stop.value > 0 ? stop.value - 1 : null));
const following = computed(() => (stop.value >= 0 && stop.value < stops.value.length - 1 ? stop.value + 1 : null));
const step = (index: number | null): void => {
    if (index !== null && props.locked === "") emit("update:position", stops.value[index]!);
};

const lineName = computed(() => {
    if (props.lineOptions.length < 2) return "";
    const id = props.line === "" ? props.resolvedLine : props.line;
    return props.lineOptions.find((option) => option.id === id)?.name ?? text("line.main");
});
const branch = computed(() => props.lineOptions.length > 1 && props.line !== "");
const short = computed(() => [chapterName(Math.max(0, stop.value)), ...(lineName.value === "" ? [] : [lineName.value])].join(" · "));
/** 读屏与悬停写全：一章的开头还是末尾、哪条线、算没算计划。 */
const full = computed(() => {
    const chapter = props.chapters.find((item) => item.start === props.position || item.end === props.position);
    const at = chapter === undefined ? text("position.initial") : text(chapter.start === props.position ? "position.start" : "position.end", {index: chapter.index});
    return [at, ...(lineName.value === "" ? [] : [lineName.value]), ...(props.planned ? [text("viewPoint.withPlans")] : [])].join(" · ");
});
const mark = computed(() => (props.positionGone ? text("entry.positionGone") : props.notAppeared ? text("entry.notAppeared") : ""));
</script>

<template>
    <div class="time-capsule" :data-time-locked="props.locked === '' ? undefined : ''">
        <Transition name="nb-ui-switch" mode="out-in">
            <span v-if="mark !== ''" :key="mark" class="time-capsule__mark" role="status" :title="mark" :data-not-appeared="props.positionGone ? undefined : ''">{{ mark }}</span>
        </Transition>
        <div class="time-capsule__pill" :data-open="props.open ? '' : undefined" :data-branch="branch ? '' : undefined">
            <IconButton v-if="stops.length > 1" class="time-capsule__step" size="sm" icon-class="i-lucide-chevron-left" :disabled="props.locked !== '' || previous === null" :aria-label="text('capsule.prev')" :title="props.locked !== '' ? props.locked : previous === null ? text('viewPoint.atStart') : text('viewPoint.prev', {position: chapterName(previous)})" data-time-prev @click="step(previous)" />
            <button type="button" class="time-capsule__trigger nb-ui-focus-ring" :aria-label="text('viewPoint.aria', {summary: full})" :title="full" :aria-expanded="props.open" :aria-controls="props.controls" data-time-capsule @click="emit('update:open', !props.open)">
                <span :class="branch ? 'i-lucide-git-branch' : 'i-lucide-bookmark'" class="time-capsule__icon size-3.5 shrink-0" aria-hidden="true" />
                <span class="time-capsule__name">{{ short }}</span>
                <span v-if="props.changes !== null" class="time-capsule__count" data-time-changes>{{ text("capsule.changes", {count: props.changes}) }}</span>
                <span class="time-capsule__chevron i-lucide-chevron-down size-3.5 shrink-0" aria-hidden="true" />
            </button>
            <IconButton v-if="stops.length > 1" class="time-capsule__step" size="sm" icon-class="i-lucide-chevron-right" :disabled="props.locked !== '' || following === null" :aria-label="text('capsule.next')" :title="props.locked !== '' ? props.locked : following === null ? text('viewPoint.atEnd') : text('viewPoint.next', {position: chapterName(following)})" data-time-next @click="step(following)" />
        </div>
    </div>
</template>

<style scoped>
.time-capsule {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 8px;
}
.time-capsule__mark {
    overflow: hidden;
    color: var(--status-danger);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}
.time-capsule__pill {
    display: inline-flex;
    min-width: 0;
    height: 32px;
    align-items: center;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    padding-inline: 3px;
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}
.time-capsule__pill:hover,
.time-capsule__pill[data-open],
.time-capsule__pill[data-branch] {
    border-color: var(--border-accent);
}
.time-capsule__pill[data-open] {
    background: var(--panel-surface);
}
.time-capsule__step {
    width: 26px;
    height: 26px;
    flex-shrink: 0;
    border-radius: var(--radius-pill);
}
.time-capsule__trigger {
    display: inline-flex;
    min-width: 0;
    height: 26px;
    align-items: center;
    gap: 6px;
    border-radius: var(--radius-pill);
    padding-inline: 8px;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}
.time-capsule__trigger:hover {
    background: var(--bg-hover);
}
.time-capsule__icon {
    color: var(--accent-text);
}
.time-capsule__name {
    overflow: hidden;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
}
.time-capsule__count {
    flex-shrink: 0;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    padding: 1px 6px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}
.time-capsule__chevron {
    color: var(--text-muted);
    transition: transform var(--motion-base) var(--ease-layout);
}
.time-capsule__pill[data-open] .time-capsule__chevron {
    transform: rotate(180deg);
}
/* 手机宽（按页头的宽，页头是查询容器）：胶囊占满“双章对比”剩下的一行；“还没登场”另起一行。 */
@container (max-width: 560px) {
    .time-capsule {
        flex: 1;
        flex-wrap: wrap;
    }
    .time-capsule__pill {
        flex: 1;
        height: 30px;
    }
    .time-capsule__step {
        width: 24px;
        height: 24px;
    }
    .time-capsule__trigger {
        flex: 1;
        justify-content: center;
        gap: 4px;
        padding-inline: 4px;
    }
}
@media (prefers-reduced-motion: reduce) {
    .time-capsule__chevron {
        transition: none;
    }
}
</style>
