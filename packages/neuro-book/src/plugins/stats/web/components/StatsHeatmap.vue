<script setup lang="ts">
/**
 * 日历热力图（同名 .md）：写作页按每天的净增、模型用量页按每天的 token。档位与提示的字由调用方按日期给；这里按容器宽度决定画几周
 * （`heatmapGeometry`），管唯一的悬停提示与键盘的当前格。
 */
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId} from "vue";

import type {LocalDay} from "../../shared/contracts";
import {FULL_WEEKS, HEAT_CELL, formatMonth, heatmapGeometry, heatmapWeeks, monthStarts, shiftDay} from "../dashboard";
import type {HeatLevel} from "../dashboard";
import {hintPlacement} from "../hint";
import type {HintPlacement} from "../hint";
import {useStatsText} from "../text";

const props = defineProps<{
    today: LocalDay;
    /** 那一天的档位。 */
    level: (day: LocalDay) => HeatLevel;
    /** 那一天的提示，一行一句，第一行是日期。 */
    hint: (day: LocalDay) => string[];
    /** 网格的读屏名字。 */
    label: string;
    /** 图例里两种空格的说法。 */
    legend: {readonly none: string; readonly zero: string};
}>();

const text = useStatsText();
const port = useText();
const idBase = useId();

const host = ref<HTMLElement | null>(null);
const grid = ref<HTMLElement | null>(null);

/** 容器的内容宽度；挂上之前与量不到时为 null，按画满一年排。 */
const width = shallowRef<number | null>(null);
let observer: ResizeObserver | undefined;
onMounted(() => {
    if (host.value === null || typeof ResizeObserver === "undefined") return;
    observer = new ResizeObserver(([entry]) => {
        if (entry !== undefined && entry.contentRect.width > 0) width.value = entry.contentRect.width;
    });
    observer.observe(host.value);
});
onBeforeUnmount(() => observer?.disconnect());

const geometry = computed(() => heatmapGeometry(width.value));
const weeks = computed(() => heatmapWeeks(props.today, geometry.value.weeks, props.level));
const months = computed(() => monthStarts(weeks.value).map((start) => ({column: start.column, label: formatMonth(start.month, port.locale.value, "short")})));
const first = computed(() => weeks.value[0]!.monday);
const title = computed(() => (geometry.value.weeks === FULL_WEEKS ? text("heatmap.title.year") : text("heatmap.title.weeks", {count: geometry.value.weeks})));

/** 提示对着的格：指针悬停的优先，没有时是键盘的当前格（网格有焦点且没按 Esc）。 */
const hovered = shallowRef<LocalDay | null>(null);
const current = shallowRef<LocalDay | null>(null);
const focused = ref(false);
const dismissed = ref(false);
const placement = shallowRef<HintPlacement | null>(null);

const keyboardDay = computed(() => (focused.value && !dismissed.value ? current.value : null));
const target = computed(() => hovered.value ?? keyboardDay.value);
const lines = computed(() => (target.value === null ? [] : props.hint(target.value)));
/** 读屏播报的只是键盘的当前格：指针悬停只给看得见的提示，读屏用户不经指针。 */
const spoken = computed(() => (keyboardDay.value === null ? [] : props.hint(keyboardDay.value)));
const cellId = (day: LocalDay): string => `${idBase}-${day}`;

const cellOf = (day: LocalDay): HTMLElement | null => grid.value?.querySelector<HTMLElement>(`[data-stats-day="${day}"]`) ?? null;

function place(day: LocalDay | null): void {
    const cell = day === null ? null : cellOf(day);
    if (cell === null || host.value === null) {
        placement.value = null;
        return;
    }
    placement.value = hintPlacement(cell.getBoundingClientRect(), host.value.getBoundingClientRect());
}

function onPointerOver(event: PointerEvent): void {
    const cell = (event.target as Element | null)?.closest<HTMLElement>("[data-stats-day]");
    const day = cell?.dataset["statsDay"] ?? null;
    if (day === null || day === hovered.value) return;
    hovered.value = day;
    place(day);
}

function onPointerLeave(): void {
    hovered.value = null;
    place(target.value);
}

function onFocus(): void {
    focused.value = true;
    dismissed.value = false;
    current.value ??= props.today;
    if (hovered.value === null) place(current.value);
}

function onBlur(): void {
    focused.value = false;
    if (hovered.value === null) place(null);
}

/** 方向键：上下一天、左右一周；Home、End 到画出来的最早一格与今天。超出范围时停在边上。 */
const STEPS: Readonly<Record<string, number>> = {ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7};

async function onKeydown(event: KeyboardEvent): Promise<void> {
    if (event.key === "Escape") {
        if (!dismissed.value) {
            dismissed.value = true;
            event.stopPropagation();
        }
        return;
    }
    const from = current.value ?? props.today;
    let next: LocalDay | null = null;
    if (event.key in STEPS) {
        const moved = shiftDay(from, STEPS[event.key]!);
        next = moved < first.value ? first.value : moved > props.today ? props.today : moved;
    } else if (event.key === "Home") next = first.value;
    else if (event.key === "End") next = props.today;
    if (next === null) return;
    event.preventDefault();
    current.value = next;
    dismissed.value = false;
    await nextTick();
    if (hovered.value === null) place(next);
}

const weekdays = computed(() => [text("heatmap.weekdays.mon"), "", text("heatmap.weekdays.wed"), "", text("heatmap.weekdays.fri"), "", ""]);
const hintStyle = computed(() => (placement.value === null ? {} : {left: `${String(placement.value.left)}px`, top: `${String(placement.value.top)}px`}));
const sizes = computed(() => ({"--stats-cell": `${String(geometry.value.size)}px`, "--stats-gap": `${String(HEAT_CELL.gap)}px`, "--stats-label": `${String(HEAT_CELL.label)}px`, "--stats-weeks": String(geometry.value.weeks)}));
</script>

<template>
    <section class="stats-heatmap" :style="sizes" :data-stats-weeks="geometry.weeks">
        <header class="stats-heatmap__head">
            <h3 class="stats-heatmap__title" data-stats-heatmap-title>{{ title }}</h3>
            <div class="stats-heatmap__legend" aria-hidden="true" data-stats-legend>
                <span class="stats-heatmap__legend-item"><span class="stats-heatmap__cell" data-stats-level="none"></span>{{ props.legend.none }}</span>
                <span class="stats-heatmap__legend-item"><span class="stats-heatmap__cell" data-stats-level="zero"></span>{{ props.legend.zero }}</span>
                <span class="stats-heatmap__legend-item">
                    {{ text("heatmap.legend.less") }}
                    <span v-for="level in [1, 2, 3, 4]" :key="level" class="stats-heatmap__cell" :data-stats-level="level"></span>
                    {{ text("heatmap.legend.more") }}
                </span>
            </div>
        </header>
        <div ref="host" class="stats-heatmap__body">
            <div class="stats-heatmap__frame">
                <div class="stats-heatmap__months" aria-hidden="true">
                    <span v-for="month in months" :key="month.column" :style="{gridColumnStart: month.column + 1}">{{ month.label }}</span>
                </div>
                <div class="stats-heatmap__weekdays" aria-hidden="true">
                    <span v-for="(label, row) in weekdays" :key="row">{{ label }}</span>
                </div>
                <!-- 读屏：组的名字加 aria-activedescendant 指着当前格，当前格的文字由下面视觉隐藏的实时区播报；看得见的提示不进读屏。 -->
                <div
                    ref="grid"
                    class="stats-heatmap__grid"
                    role="group"
                    tabindex="0"
                    :aria-label="props.label"
                    :aria-activedescendant="keyboardDay === null ? undefined : cellId(keyboardDay)"
                    @pointerover="onPointerOver"
                    @pointerleave="onPointerLeave"
                    @focus="onFocus"
                    @blur="onBlur"
                    @keydown="onKeydown"
                >
                    <div v-for="week in weeks" :key="week.monday" class="stats-heatmap__week">
                        <template v-for="(cell, row) in week.cells" :key="row">
                            <span
                                v-if="cell !== null"
                                :id="cellId(cell.day)"
                                class="stats-heatmap__cell"
                                :data-stats-day="cell.day"
                                :data-stats-level="cell.level"
                                :data-current="focused && cell.day === current ? '' : undefined"
                            ></span>
                        </template>
                    </div>
                </div>
            </div>
            <p class="sr-only" aria-live="polite" data-stats-live>
                <span v-for="(line, index) in spoken" :key="index">{{ line }}{{ " " }}</span>
            </p>
            <div
                class="stats-heatmap__hint nb-ui-tooltip-surface"
                aria-hidden="true"
                data-stats-hint
                :data-open="placement !== null && lines.length > 0 ? '' : undefined"
                :data-align="placement?.align"
                :style="hintStyle"
            >
                <span v-for="(line, index) in lines" :key="index" class="stats-heatmap__hint-line">{{ line }}</span>
            </div>
        </div>
    </section>
</template>

<style scoped>
.stats-heatmap {
    min-width: 0;
}

.stats-heatmap__head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3) var(--space-6);
    margin-bottom: var(--space-4);
}

.stats-heatmap__title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

/* 宿主量的是这一块的宽度；格子按它排，所以不出横向滚动。上下左右留 3px 给当前格的焦点框。 */
.stats-heatmap__body {
    position: relative;
    min-width: 0;
    padding: 3px;
}

.stats-heatmap__frame {
    display: grid;
    grid-template-columns: calc(var(--stats-label) - var(--stats-gap)) auto;
    grid-template-rows: auto auto;
    gap: var(--space-2) var(--stats-gap);
    width: max-content;
}

.stats-heatmap__months {
    grid-column: 2;
    display: grid;
    grid-template-columns: repeat(var(--stats-weeks), calc(var(--stats-cell) + var(--stats-gap)));
    font-size: var(--text-2xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.stats-heatmap__weekdays {
    grid-column: 1;
    display: grid;
    grid-template-rows: repeat(7, var(--stats-cell));
    gap: var(--stats-gap);
    font-size: var(--text-2xs);
    line-height: var(--stats-cell);
    color: var(--text-muted);
    white-space: nowrap;
}

.stats-heatmap__grid {
    display: flex;
    gap: var(--stats-gap);
    border-radius: 3px;
    outline: none;
}

.stats-heatmap__grid:focus-visible {
    box-shadow: var(--focus-ring);
}

.stats-heatmap__week {
    display: grid;
    grid-template-rows: repeat(7, var(--stats-cell));
    gap: var(--stats-gap);
}

.stats-heatmap__cell {
    display: inline-block;
    width: var(--stats-cell, 12px);
    height: var(--stats-cell, 12px);
    box-sizing: border-box;
    border-radius: 2px;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.stats-heatmap__legend .stats-heatmap__cell {
    width: 10px;
    height: 10px;
}

/*
 * 各档的颜色：四档对 --bg-panel 的对比度按 nbook、macos 两套主题的亮暗四种配色算过（t06 S8 审查第 7 条）：相邻两档都在 1.5 以上，
 * 第 4 档 6.8 以上；第 4 档往正文色里混一半，只用强调色本身时暗色下它对底只有 3.8 左右，四档之间拉不开。
 * 两种空格（t09 评审板“直接修”）：缺测最退后，只是一层极淡的底；打开了没增加稍重。两者靠深浅分，与四档靠灰与蓝的色相分开。
 */
.stats-heatmap__cell[data-stats-level="none"] {
    background: color-mix(in srgb, var(--text-main) 6%, var(--bg-panel));
}

.stats-heatmap__cell[data-stats-level="zero"] {
    background: color-mix(in srgb, var(--text-main) 16%, var(--bg-panel));
}

.stats-heatmap__cell[data-stats-level="1"] { background: color-mix(in srgb, var(--accent-main) 40%, var(--bg-panel)); }
.stats-heatmap__cell[data-stats-level="2"] { background: color-mix(in srgb, var(--accent-main) 69%, var(--bg-panel)); }
.stats-heatmap__cell[data-stats-level="3"] { background: var(--accent-main); }
.stats-heatmap__cell[data-stats-level="4"] { background: color-mix(in srgb, var(--accent-main) 50%, var(--text-main)); }

.stats-heatmap__cell[data-current] {
    box-shadow: 0 0 0 2px var(--focus-outline);
}

.stats-heatmap__legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-6);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.stats-heatmap__legend-item {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}

/* 唯一的提示：纸面同 nb-ui 的 Tooltip（`.nb-ui-tooltip-surface`），画在锚点上方 6px；对齐方式见 `hintPlacement`。 */
.stats-heatmap__hint {
    position: absolute;
    z-index: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    white-space: nowrap;
    opacity: 0;
    visibility: hidden;
    transform: translate(-50%, calc(-100% - 6px));
    transition: opacity var(--motion-fast) var(--ease-layout), visibility 0s linear var(--motion-fast);
}

.stats-heatmap__hint[data-align="start"] { transform: translate(0, calc(-100% - 6px)); }
.stats-heatmap__hint[data-align="end"] { transform: translate(-100%, calc(-100% - 6px)); }

.stats-heatmap__hint[data-open] {
    opacity: 1;
    visibility: visible;
    transition: opacity var(--motion-fast) var(--ease-layout), visibility 0s;
}

.stats-heatmap__hint-line:first-child {
    font-weight: var(--weight-medium);
}
</style>
