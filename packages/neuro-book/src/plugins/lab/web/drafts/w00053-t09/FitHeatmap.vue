<script setup lang="ts">
/**
 * w00053 t09 静态稿：放得下才画的日历热力图（同名 .md）。宽时格子从 13 缩到 10 也要画满 53 周；再窄就保持 10，从左边裁掉早的周，
 * 标题跟着写“近 N 周”。星期标签在左边固定一列，不滚动，整块从不出横向滚动条。
 */
import {computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef} from "vue";

import type {LocalDay} from "nbook/plugins/stats/shared/contracts";

import {heatColumns} from "./model";
import type {HeatLevel} from "./model";

const props = defineProps<{
    today: LocalDay;
    cell: (day: LocalDay) => {level: HeatLevel; label: string};
    /** 图例两端与两种空格的说法。 */
    legend: {readonly none: string; readonly zero: string};
    /** 标题：画满一年时写“近一年”，裁过时写“近 N 周”。 */
    title: (weeks: number) => string;
}>();

const FULL_WEEKS = 53;
const MAX_CELL = 13;
const MIN_CELL = 10;
const GAP = 3;
const LABEL_COLUMN = 30;

const root = useTemplateRef<HTMLElement>("root");
const width = shallowRef(0);
let observer: ResizeObserver | undefined;

onMounted(() => {
    observer = new ResizeObserver(([entry]) => {
        width.value = entry?.contentRect.width ?? 0;
    });
    observer.observe(root.value!);
});
onBeforeUnmount(() => observer?.disconnect());

/** 先试画满 53 周时一格多大；小于下限就固定在下限、按放得下的列数裁。 */
const geometry = computed(() => {
    const room = Math.max(0, width.value - LABEL_COLUMN);
    const fitted = Math.floor((room + GAP) / FULL_WEEKS - GAP);
    if (fitted >= MIN_CELL) return {size: Math.min(MAX_CELL, fitted), weeks: FULL_WEEKS};
    return {size: MIN_CELL, weeks: Math.max(4, Math.floor((room + GAP) / (MIN_CELL + GAP)))};
});

const columns = computed(() => heatColumns(props.today, geometry.value.weeks, props.cell));

const months = computed(() =>
    columns.value.flatMap((column, index) => {
        const first = column.cells.find((cell) => cell?.day.endsWith("-01"));
        return first === undefined || first === null ? [] : [{index, label: `${Number(first.day.slice(5, 7))}月`}];
    }),
);

const WEEKDAYS = ["周一", "", "周三", "", "周五", "", ""];
const step = computed(() => geometry.value.size + GAP);
</script>

<template>
    <section ref="root" class="fit-heatmap" :style="{'--cell': `${geometry.size}px`, '--gap': `${GAP}px`, '--label': `${LABEL_COLUMN}px`}">
        <header class="fit-heatmap__head">
            <h3 class="fit-heatmap__title">{{ props.title(geometry.weeks === FULL_WEEKS ? 0 : geometry.weeks) }}</h3>
            <div class="fit-heatmap__legend" aria-hidden="true">
                <span class="fit-heatmap__key"><i class="fit-heatmap__cell" data-level="none" />{{ props.legend.none }}</span>
                <span class="fit-heatmap__key"><i class="fit-heatmap__cell" data-level="zero" />{{ props.legend.zero }}</span>
                <span class="fit-heatmap__key">少<i v-for="level in [1, 2, 3, 4]" :key="level" class="fit-heatmap__cell" :data-level="level" />多</span>
            </div>
        </header>
        <div class="fit-heatmap__body">
            <div class="fit-heatmap__months" aria-hidden="true">
                <span v-for="month in months" :key="month.index" :style="{left: `${month.index * step}px`}">{{ month.label }}</span>
            </div>
            <div class="fit-heatmap__grid">
                <div class="fit-heatmap__weekdays" aria-hidden="true">
                    <span v-for="(label, row) in WEEKDAYS" :key="row">{{ label }}</span>
                </div>
                <div v-for="column in columns" :key="column.monday" class="fit-heatmap__column">
                    <template v-for="(cell, row) in column.cells" :key="row">
                        <i v-if="cell !== null" class="fit-heatmap__cell" :data-level="cell.level" :title="cell.label" />
                        <i v-else class="fit-heatmap__cell" data-level="future" />
                    </template>
                </div>
            </div>
        </div>
    </section>
</template>

<style scoped>
.fit-heatmap {
    min-width: 0;
}

.fit-heatmap__head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3) var(--space-6);
    margin-bottom: var(--space-4);
}

.fit-heatmap__title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.fit-heatmap__legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-5);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.fit-heatmap__key {
    display: inline-flex;
    align-items: center;
    gap: 3px;
}

.fit-heatmap__key .fit-heatmap__cell {
    width: 10px;
    height: 10px;
}

.fit-heatmap__key:first-child .fit-heatmap__cell,
.fit-heatmap__key:nth-child(2) .fit-heatmap__cell {
    margin-right: 3px;
}

.fit-heatmap__body {
    position: relative;
    padding-top: 18px;
}

.fit-heatmap__months {
    position: absolute;
    top: 0;
    left: var(--label);
    right: 0;
    height: 16px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.fit-heatmap__months span {
    position: absolute;
    white-space: nowrap;
}

.fit-heatmap__grid {
    display: flex;
    gap: var(--gap);
}

.fit-heatmap__weekdays {
    display: grid;
    grid-template-rows: repeat(7, var(--cell));
    gap: var(--gap);
    width: calc(var(--label) - var(--gap));
    flex: none;
    font-size: 10px;
    line-height: var(--cell);
    color: var(--text-secondary);
}

.fit-heatmap__column {
    display: grid;
    grid-template-rows: repeat(7, var(--cell));
    gap: var(--gap);
}

.fit-heatmap__cell {
    display: block;
    width: var(--cell);
    height: var(--cell);
    border-radius: 2px;
    transition: background-color var(--motion-base) var(--ease-layout);
}

/* 深浅是同一个强调色按比例叠在面板上，明暗两态都是越深（暗色里越亮）越多；没打开作品最退后，打开了没写稍重一点。 */
.fit-heatmap__cell[data-level="none"] { background: color-mix(in srgb, var(--text-main) 5%, transparent); }
.fit-heatmap__cell[data-level="zero"] { background: color-mix(in srgb, var(--text-main) 14%, transparent); }
.fit-heatmap__cell[data-level="1"] { background: color-mix(in srgb, var(--accent-main) 28%, transparent); }
.fit-heatmap__cell[data-level="2"] { background: color-mix(in srgb, var(--accent-main) 52%, transparent); }
.fit-heatmap__cell[data-level="3"] { background: color-mix(in srgb, var(--accent-main) 78%, transparent); }
.fit-heatmap__cell[data-level="4"] { background: var(--accent-main); }
.fit-heatmap__cell[data-level="future"] { visibility: hidden; }
</style>
