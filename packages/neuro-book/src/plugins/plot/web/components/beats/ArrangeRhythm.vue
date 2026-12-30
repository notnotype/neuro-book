<script setup lang="ts">
/**
 * 结构节奏带（docs/specs/plot/chapter-arrange.md 输出 27）：章列上面 36px 的一条，每章一格，与章列同一条横轴。柱是这一章正文的字数
 * （以最长的一章为满格），柱右边写字数；柱左边一拍一根短线（写了的深、没写的浅），伏笔节点一颗菱形。悬停一格，提示里把每种记号
 * 连同它的数写出来。数都来自正文文件与世界，没读到的不画。
 *
 * 横向位置由 `axis-planes.ts` 带动；横滚满一步才换画哪几章。
 */
import {computed} from "vue";

import {Tooltip} from "@notnotype/nb-ui/components";

import {chaptersInView, centerOf, rhythmColumns} from "../../beats/arrange-axis";
import type {ArrangeAxis} from "../../beats/arrange-axis";
import {useAxisPlanes} from "../../beats/axis-planes";
import {usePlotText} from "../../text";

const props = defineProps<{
    axis: ArrangeAxis;
    /** 正文字数；没读到或没有文件时为 null。 */
    words: (chapter: string) => number | null;
    beats: (chapter: string) => number;
    /** 其中已经写进正文的拍数。 */
    written: (chapter: string) => number;
    nodes: (chapter: string) => number;
    /** 写到哪一章（章 id）；还没到第一章时为 null。 */
    now: string | null;
}>();

const text = usePlotText();
/** 短线与菱形最多画这么多，再多就写成数。 */
const MARKS_MAX = 18;

/** 横滚这么多像素换一次窗口；窗口两侧各宽出一步，步子中间看得见的章都已经画着。 */
const STEP = 360;
const axisChapters = computed(() => props.axis.chapters);
const step = computed(() => Math.floor(props.axis.scrollX / STEP));
const all = computed(() => rhythmColumns(axisChapters.value, props.words, props.beats, props.nodes));
const columns = computed(() => {
    const shown = new Set(chaptersInView({chapters: axisChapters.value, scrollX: step.value * STEP, viewW: props.axis.viewW}, STEP * 2).map((chapter) => chapter.id));
    return all.value.filter((column) => shown.has(column.chapter.id));
});
const vPlane = useAxisPlanes(() => -props.axis.scrollX);
const format = new Intl.NumberFormat();
type Column = (typeof columns.value)[number];
const chapterLabel = (column: Column): string => text("chapter.of", {index: column.chapter.order});
const writtenLabel = (column: Column): string => text("arrange.rhythm.written", {count: props.written(column.chapter.id)});
const unwrittenLabel = (column: Column): string => text("arrange.rhythm.unwritten", {count: column.beats - props.written(column.chapter.id)});
const wordsLabel = (column: Column): string =>
    column.words === null ? text("arrange.rhythm.noWords") : text("arrange.rhythm.words", {count: column.words, value: format.format(column.words)});
const nodesLabel = (column: Column): string => text("arrange.rhythm.nodes", {count: column.nodes});
const label = (column: Column): string => [chapterLabel(column), writtenLabel(column), unwrittenLabel(column), wordsLabel(column), nodesLabel(column)].join(" · ");
</script>

<template>
    <div class="arh" role="group" :aria-label="text('arrange.rhythm.label')" data-ba-rhythm>
        <div v-plane class="arh-plane">
            <Tooltip v-for="column in columns" :key="column.chapter.id" side="bottom">
            <div
                class="arh-col"
                :class="{'is-now': column.chapter.id === now}"
                :style="{left: `${column.chapter.x}px`, width: `${column.chapter.w}px`}"
                role="img"
                :aria-label="label(column)"
                :data-ba-rhythm-chapter="column.chapter.id"
                :data-ba-rhythm-center="centerOf(column.chapter)"
            >
                <span class="arh-marks">
                    <template v-if="column.beats + column.nodes <= MARKS_MAX">
                        <i v-for="n in column.nodes" :key="`n${n}`" class="arh-node" />
                        <i v-for="n in column.beats" :key="`b${n}`" class="arh-beat" :class="{'is-written': n <= written(column.chapter.id)}" />
                    </template>
                    <span v-else class="arh-num">{{ text("arrange.rhythm.beats", {count: column.beats}) }}</span>
                </span>
                <span class="arh-bar" :class="{'is-empty': column.words === null || column.words === 0}">
                    <i :style="{transform: `scaleY(${column.bar})`}" />
                </span>
                <span class="arh-num">{{ column.words === null || column.words === 0 ? "" : format.format(column.words) }}</span>
            </div>
                <template #content>
                    <div class="arh-tip">
                        <strong>{{ chapterLabel(column) }}</strong>
                        <span class="arh-tip-mark"><i class="arh-beat is-written" /></span><span>{{ writtenLabel(column) }}</span>
                        <span class="arh-tip-mark"><i class="arh-beat" /></span><span>{{ unwrittenLabel(column) }}</span>
                        <span class="arh-tip-mark"><i class="arh-tip-bar" /></span><span>{{ wordsLabel(column) }}</span>
                        <span class="arh-tip-mark"><i class="arh-node" /></span><span>{{ nodesLabel(column) }}</span>
                    </div>
                </template>
            </Tooltip>
        </div>
    </div>
</template>

<style scoped>
.arh {
    /* 写到的那一章用朱砂，口径同伏笔脉络轴。 */
    --arh-now: var(--status-danger);
    position: relative;
    height: 36px;
    overflow: hidden;
    border-bottom: var(--border-w) solid var(--divider);
    background: var(--bg-panel);
}
.arh-plane {
    position: absolute;
    inset: 0;
}
.arh-col {
    position: absolute;
    top: 0;
    bottom: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 14px minmax(0, 1fr);
    align-items: end;
    gap: 8px;
    padding: 5px 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 12px;
}
.arh-marks {
    display: flex;
    min-width: 0;
    align-items: flex-end;
    justify-content: flex-end;
    gap: 3px;
    overflow: hidden;
    height: 12px;
}
.arh-beat {
    width: 2px;
    height: 10px;
    flex-shrink: 0;
    border-radius: 1px;
    background: color-mix(in srgb, currentColor 34%, transparent);
}
.arh-beat.is-written {
    background: color-mix(in srgb, currentColor 88%, transparent);
}
/* 悬停提示：左边是带子上的记号，右边是它说的数。 */
.arh-tip {
    display: grid;
    grid-template-columns: 12px auto;
    align-items: center;
    gap: 3px 8px;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 18px;
}
.arh-tip > strong {
    grid-column: 1 / -1;
    font-weight: var(--weight-strong);
}
.arh-tip-mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
}
.arh-tip-mark .arh-node {
    margin: 0;
}
.arh-tip-bar {
    width: 8px;
    height: 12px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--accent-main) 62%, transparent);
}
.arh-node {
    width: 6px;
    height: 6px;
    flex-shrink: 0;
    margin: 0 1px 2px;
    background: var(--status-warning);
    transform: rotate(45deg);
}
.arh-bar {
    position: relative;
    height: 26px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    overflow: hidden;
}
.arh-bar > i {
    position: absolute;
    inset: 0;
    background: color-mix(in srgb, var(--accent-main) 62%, transparent);
    transform-origin: bottom;
    transition: transform var(--motion-move) var(--ease-layout);
}
.arh-bar.is-empty {
    background: none;
    box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--text-main) 18%, transparent);
}
.arh-num {
    min-width: 0;
    overflow: hidden;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.arh-col.is-now .arh-num {
    color: var(--arh-now);
}
.arh-col.is-now .arh-bar > i {
    background: var(--arh-now);
}
@media (prefers-reduced-motion: reduce) {
    .arh-bar > i {
        transition: none;
    }
}
</style>
