<script setup lang="ts">
/**
 * 近一年的写作热力图（同名 .md）。周列与分档在 `web/dashboard.ts`；这里画格子，管唯一的悬停提示与键盘的当前格。
 */
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onMounted, ref, shallowRef, useId} from "vue";

import type {LocalDay} from "../../shared/contracts";
import {formatDay, formatMonth, heatmapWeeks, monthStarts, shiftDay} from "../dashboard";
import type {DayWords} from "../dashboard";
import {hintLines, hintPlacement} from "../hint";
import type {HintPlacement} from "../hint";
import {useStatsText} from "../text";

const props = defineProps<{
    words: ReadonlyMap<LocalDay, DayWords>;
    today: LocalDay;
}>();

const text = useStatsText();
const port = useText();
const idBase = useId();

const weeks = computed(() => heatmapWeeks(props.words, props.today));
const months = computed(() => monthStarts(weeks.value).map((start) => ({column: start.column, label: formatMonth(start.month, port.locale.value, "short")})));
const first = computed(() => weeks.value[0]!.monday);

const host = ref<HTMLElement | null>(null);
const scroller = ref<HTMLElement | null>(null);
const grid = ref<HTMLElement | null>(null);

/** 提示对着的格：指针悬停的优先，没有时是键盘的当前格（网格有焦点且没按 Esc）。 */
const hovered = shallowRef<LocalDay | null>(null);
const current = shallowRef<LocalDay | null>(null);
const focused = ref(false);
const dismissed = ref(false);
const placement = shallowRef<HintPlacement | null>(null);

/** 键盘的当前格：网格有焦点且没按 Esc 时才有。 */
const keyboardDay = computed(() => (focused.value && !dismissed.value ? current.value : null));
const target = computed(() => hovered.value ?? keyboardDay.value);
const linesOf = (day: LocalDay | null): string[] => (day === null ? [] : hintLines(text, formatDay(day, port.locale.value), props.words.get(day) ?? null));
const lines = computed(() => linesOf(target.value));
/** 读屏播报的只是键盘的当前格：指针悬停只给看得见的提示，读屏用户不经指针。 */
const spoken = computed(() => linesOf(keyboardDay.value));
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

/** 方向键：上下一天、左右一周；Home、End 到最早一格与今天。超出范围时停在边上。 */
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
    cellOf(next)?.scrollIntoView({block: "nearest", inline: "nearest"});
    if (hovered.value === null) place(next);
}

onMounted(() => {
    // 打开时停在最近一周（输出 13）：最右是本周。
    if (scroller.value !== null) scroller.value.scrollLeft = scroller.value.scrollWidth;
});

const weekdays = computed(() => [text("heatmap.weekdays.mon"), "", text("heatmap.weekdays.wed"), "", text("heatmap.weekdays.fri"), "", ""]);
const hintStyle = computed(() => (placement.value === null ? {} : {left: `${String(placement.value.left)}px`, top: `${String(placement.value.top)}px`}));
</script>

<template>
    <div ref="host" class="stats-heatmap">
        <div ref="scroller" class="stats-heatmap__scroll" @scroll="place(target)">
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
                    :aria-label="text('heatmap.label')"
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
        </div>
        <!-- 图例在滚动区外：按可视宽度折行，窄时不被滚动区挡住。 -->
        <div class="stats-heatmap__legend" aria-hidden="true" data-stats-legend>
            <span class="stats-heatmap__legend-item"><span class="stats-heatmap__cell" data-stats-level="none"></span>{{ text("heatmap.legend.none") }}</span>
            <span class="stats-heatmap__legend-item"><span class="stats-heatmap__cell" data-stats-level="zero"></span>{{ text("heatmap.legend.zero") }}</span>
            <span class="stats-heatmap__legend-item">
                {{ text("heatmap.legend.less") }}
                <span v-for="level in [1, 2, 3, 4]" :key="level" class="stats-heatmap__cell" :data-stats-level="level"></span>
                {{ text("heatmap.legend.more") }}
            </span>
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
</template>

<style scoped>
.stats-heatmap {
    position: relative;
    min-width: 0;
}

/* 容器窄时横向滚动；外边距给当前格的焦点框留出余地，不被滚动框裁掉。 */
.stats-heatmap__scroll {
    min-width: 0;
    overflow-x: auto;
    padding: 3px;
}

.stats-heatmap__frame {
    display: grid;
    grid-template-columns: 24px auto;
    grid-template-rows: auto auto;
    gap: var(--space-2) var(--space-3);
    width: max-content;
}

.stats-heatmap__months {
    grid-column: 2;
    display: grid;
    grid-template-columns: repeat(53, 15px);
    font-size: var(--text-2xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.stats-heatmap__weekdays {
    grid-column: 1;
    display: grid;
    grid-template-rows: repeat(7, 15px);
    font-size: var(--text-2xs);
    line-height: 12px;
    color: var(--text-muted);
    white-space: nowrap;
}

.stats-heatmap__grid {
    display: flex;
    gap: 3px;
    border-radius: 3px;
    outline: none;
}

.stats-heatmap__grid:focus-visible {
    box-shadow: var(--focus-ring);
}

.stats-heatmap__week {
    display: grid;
    grid-template-rows: repeat(7, 12px);
    gap: 3px;
}

.stats-heatmap__cell {
    display: inline-block;
    width: 12px;
    height: 12px;
    box-sizing: border-box;
    border-radius: 2px;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

/*
 * 各档的颜色：对 --bg-panel 的对比度按 nbook、macos 两套主题的亮暗四种配色算过（Task t06 S8 审查第 7 条）：细框约 1.6 到 2.0，
 * 相邻两档都在 1.5 以上，第 4 档 6.8 以上。第 4 档往正文色里混一半：只用强调色本身时暗色下它对底只有 3.8 左右，四档之间拉不开。
 * 淡底与第 1 档的亮度只差 1.2 到 1.5 倍，靠灰与蓝的色相分开；它们要按亮度拉开，相邻档就得挤到 1.5 以下。
 */
.stats-heatmap__cell[data-stats-level="none"] {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 22%, var(--bg-panel));
}

.stats-heatmap__cell[data-stats-level="zero"] {
    background: color-mix(in srgb, var(--text-main) 10%, var(--bg-panel));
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
    justify-content: flex-end;
    gap: var(--space-2) var(--space-6);
    margin-top: var(--space-2);
    padding: 0 3px;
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
