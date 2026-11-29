<script setup lang="ts">
/**
 * 净增条形（同名 .md）。分段在 `web/dashboard.ts` 的 `barSeries`、纵轴在 `barAxis`；这里按值画 SVG，管唯一的悬停提示与换范围时条长出来的
 * 过渡，另给读屏一张视觉隐藏的表。
 *
 * SVG 一个单位就是一个像素：宽度取容器量到的宽（`ResizeObserver`），高度固定。按比例缩放会让轴上的字跟着缩到读不出来。
 */
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch} from "vue";

import {barAxis, formatInteger, formatSigned, formatTick} from "../dashboard";
import type {Bar, BarSeries} from "../dashboard";
import {barLabel, hintLines, hintPlacement} from "../hint";
import type {HintPlacement} from "../hint";
import {useStatsText} from "../text";

const props = defineProps<{
    series: BarSeries;
}>();

const text = useStatsText();
const port = useText();

/** 图区四周：左边至少留这么宽给纵轴刻度（按刻度的字加宽，见 `padLeft`），下面留给横轴，上面留半行字（最上一条刻度的字），右边留一点让最后一根条不贴边。 */
const PAD = {left: 44, right: 8, top: 8, bottom: 30} as const;
/** 纵轴的字右对齐在 -8 处；11px 的数字约 6.5px 一个字符，逗号、负号按同宽算，宁宽勿窄。 */
const AXIS_GAP = 8;
const AXIS_CHAR_W = 7;
/** 条的区域高 140，整张图 178：空态与读取中按同一个高度占位（`.stats-bars__plot`）。 */
const CHART_H = 140;
const PLOT_H = CHART_H + PAD.top + PAD.bottom;
/** 还没量到宽度时（第一次绘制之前、没有布局的环境）按页面最宽时的宽度画。 */
const FALLBACK_W = 832;
/** 横轴两个刻度之间至少留这么宽，免得窄的时候字挤在一起：按月的刻度（“2026/11”）比按天、按周的长。 */
const TICK_GAP = {day: 52, week: 52, month: 68} as const;

const plot = ref<HTMLElement | null>(null);
const measured = ref(0);
let observer: ResizeObserver | null = null;
onMounted(() => {
    const element = plot.value;
    if (element === null) return;
    measured.value = element.clientWidth;
    if (typeof ResizeObserver === "undefined") return;
    observer = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect.width;
        if (width !== undefined) measured.value = width;
    });
    observer.observe(element);
});
onBeforeUnmount(() => observer?.disconnect());

const plotWidth = computed(() => (measured.value > 0 ? measured.value : FALLBACK_W));
const axis = computed(() => barAxis(props.series.bars.flatMap((bar) => (bar.added === null ? [] : [bar.added]))));
const axisLabels = computed(() => axis.value.ticks.map((value) => ({value, label: formatInteger(value, port.locale.value)})));
/** 左边按最长的刻度字留宽：“100,000” 在 44px 里放不下。 */
const padLeft = computed(() => Math.max(PAD.left, AXIS_GAP + AXIS_CHAR_W * Math.max(...axisLabels.value.map((tick) => tick.label.length))));
const chartWidth = computed(() => Math.max(1, plotWidth.value - padLeft.value - PAD.right));

type Kind = "none" | "zero" | "up" | "down";
interface DrawnBar {
    readonly bar: Bar;
    readonly kind: Kind;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly slotX: number;
    readonly slot: number;
}

const chart = computed(() => {
    const bars = props.series.bars;
    const {top, bottom} = axis.value;
    const scale = CHART_H / (top - bottom);
    const zeroY = top * scale;
    const slot = chartWidth.value / Math.max(1, bars.length);
    const width = Math.max(2, Math.min(18, slot - 2));
    const drawn: DrawnBar[] = bars.map((bar, index) => {
        const slotX = index * slot;
        const x = slotX + (slot - width) / 2;
        const base = {bar, x, width, slotX, slot};
        if (bar.added === null) return {...base, kind: "none", y: zeroY, height: 0};
        if (bar.added === 0) return {...base, kind: "zero", y: zeroY - 1, height: 2};
        const height = Math.max(2, Math.abs(bar.added) * scale);
        return {...base, kind: bar.added > 0 ? "up" : "down", y: bar.added > 0 ? zeroY - height : zeroY, height};
    });
    const most = Math.max(2, Math.min(7, Math.floor(chartWidth.value / TICK_GAP[props.series.unit])));
    const every = Math.max(1, Math.ceil(bars.length / most));
    return {
        zeroY,
        grid: axisLabels.value.map(({value, label}) => ({value, label, y: (top - value) * scale})),
        bars: drawn,
        ticks: drawn.filter((_, index) => index % every === 0).map((item) => ({x: item.slotX + item.slot / 2, label: formatTick(item.bar.from, props.series.unit, port.locale.value)})),
    };
});

const hasBars = computed(() => props.series.bars.some((bar) => bar.added !== null));
const TITLE_KEYS = {day: "bars.day", week: "bars.week", month: "bars.month"} as const;
const title = computed(() => text(TITLE_KEYS[props.series.unit]));
const titleId = useId();
/**
 * 换范围时新的条从零线长出来：条带上 `stats-bars--grow` 时由 `@starting-style` 从 `scaleY(0)` 过渡。首次挂载不播，所以开关等到分段
 * 第一次变了才打开（`flush: "pre"`：在新的条插进文档之前），之后一直开着；同一段的条重读后不是新插入的，不会再播。
 */
const grow = ref(false);
watch(() => `${props.series.unit}:${props.series.bars[0]?.key ?? ""}:${String(props.series.bars.length)}`, () => {
    grow.value = true;
}, {flush: "pre"});

const host = ref<HTMLElement | null>(null);
const hovered = shallowRef<DrawnBar | null>(null);
const placement = shallowRef<HintPlacement | null>(null);

/** 换范围或重读后提示里的是旧数：收起，指针再动一下就按新的条写。 */
watch(() => props.series, () => {
    hovered.value = null;
    placement.value = null;
});

/** 读屏的表：每段一行，时间、净增、那段打开的作品共多少字（同提示）。 */
const rows = computed(() => props.series.bars.map((bar) => ({
    key: bar.key,
    label: barLabel(text, props.series.unit, bar, port.locale.value),
    change: bar.added === null ? text("hint.none") : formatSigned(bar.added, port.locale.value),
    total: bar.total === null ? "" : formatInteger(bar.total, port.locale.value),
})));

const lines = computed(() => {
    const item = hovered.value;
    if (item === null) return [];
    const {bar} = item;
    return hintLines(text, barLabel(text, props.series.unit, bar, port.locale.value), bar.added === null ? null : {added: bar.added, total: bar.total ?? 0});
});

function onPointerOver(event: PointerEvent): void {
    const slot = (event.target as Element | null)?.closest<SVGElement>("[data-stats-slot]");
    const key = slot?.dataset["statsSlot"];
    const item = key === undefined ? null : chart.value.bars.find((drawn) => drawn.bar.key === key) ?? null;
    if (item === null || item === hovered.value || host.value === null || slot === null || slot === undefined) return;
    hovered.value = item;
    const bar = slot.parentElement?.querySelector<SVGElement>(`[data-stats-bar="${item.bar.key}"]`);
    const anchor = (item.kind === "up" ? bar : slot)?.getBoundingClientRect() ?? slot.getBoundingClientRect();
    placement.value = hintPlacement(anchor, host.value.getBoundingClientRect());
}

function onPointerLeave(): void {
    hovered.value = null;
    placement.value = null;
}

const hintStyle = computed(() => (placement.value === null ? {} : {left: `${String(placement.value.left)}px`, top: `${String(placement.value.top)}px`}));
</script>

<template>
    <section ref="host" class="stats-bars" :class="{'stats-bars--grow': grow}">
        <h3 :id="titleId" class="stats-bars__title">{{ title }}</h3>
        <!-- 有条与空态占同一个高度：换到没有字数的范围时下面的用量表不跳。 -->
        <div ref="plot" class="stats-bars__plot" :style="{height: `${String(PLOT_H)}px`}">
            <svg
                v-if="hasBars"
                class="stats-bars__svg"
                :viewBox="`${String(-padLeft)} ${String(-PAD.top)} ${String(plotWidth)} ${String(PLOT_H)}`"
                :width="plotWidth"
                :height="PLOT_H"
                aria-hidden="true"
                @pointerover="onPointerOver"
                @pointerleave="onPointerLeave"
            >
                <g class="stats-bars__axis">
                    <template v-for="line in chart.grid" :key="line.value">
                        <line v-if="line.value !== 0" :x1="0" :x2="chartWidth" :y1="line.y" :y2="line.y" />
                        <text :x="-AXIS_GAP" :y="line.y + 4" text-anchor="end">{{ line.label }}</text>
                    </template>
                    <line class="stats-bars__baseline" :x1="0" :x2="chartWidth" :y1="chart.zeroY" :y2="chart.zeroY" />
                    <text v-for="tick in chart.ticks" :key="tick.x" :x="tick.x" :y="CHART_H + 20" text-anchor="middle">{{ tick.label }}</text>
                </g>
                <g v-for="item in chart.bars" :key="item.bar.key">
                    <!-- 整列接指针：细条与缺测的段也悬停得到。 -->
                    <rect class="stats-bars__slot" :data-stats-slot="item.bar.key" :x="item.slotX" :y="0" :width="item.slot" :height="CHART_H" />
                    <rect
                        class="stats-bars__bar"
                        :data-stats-bar="item.bar.key"
                        :data-stats-bar-kind="item.kind"
                        :x="item.x"
                        :y="item.y"
                        :width="item.width"
                        :height="item.height"
                        rx="2"
                    />
                </g>
            </svg>
            <p v-else class="stats-bars__empty">{{ text("bars.empty") }}</p>
        </div>
        <table v-if="hasBars" class="sr-only" :aria-labelledby="titleId" data-stats-bars-table>
            <thead>
                <tr>
                    <th scope="col">{{ text("bars.table.period") }}</th>
                    <th scope="col">{{ text("bars.table.change") }}</th>
                    <th scope="col">{{ text("bars.table.total") }}</th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="row in rows" :key="row.key">
                    <th scope="row">{{ row.label }}</th>
                    <td>{{ row.change }}</td>
                    <td>{{ row.total }}</td>
                </tr>
            </tbody>
        </table>
        <div
            class="stats-bars__hint nb-ui-tooltip-surface"
            aria-hidden="true"
            data-stats-hint
            :data-open="placement !== null && lines.length > 0 ? '' : undefined"
            :data-align="placement?.align"
            :style="hintStyle"
        >
            <span v-for="(line, index) in lines" :key="index" class="stats-bars__hint-line">{{ line }}</span>
        </div>
    </section>
</template>

<style scoped>
.stats-bars {
    position: relative;
}

.stats-bars__title {
    margin: 0 0 var(--space-5);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.stats-bars__plot {
    position: relative;
}

.stats-bars__svg {
    display: block;
    overflow: visible;
}

.stats-bars__axis line {
    stroke: var(--divider);
    stroke-width: 1;
}

.stats-bars__axis .stats-bars__baseline {
    stroke: var(--text-muted);
}

.stats-bars__axis text {
    fill: var(--text-muted);
    font-size: var(--text-2xs);
}

.stats-bars__slot {
    fill: transparent;
}

.stats-bars__bar {
    pointer-events: none;
    transform-box: fill-box;
    transform-origin: bottom;
}

.stats-bars__bar[data-stats-bar-kind="up"] { fill: var(--accent-main); }
.stats-bars__bar[data-stats-bar-kind="down"],
.stats-bars__bar[data-stats-bar-kind="zero"] { fill: color-mix(in srgb, var(--text-main) 32%, transparent); }
.stats-bars__bar[data-stats-bar-kind="down"] { transform-origin: top; }

.stats-bars--grow .stats-bars__bar {
    transition: transform var(--motion-move) var(--ease-layout);
}

@starting-style {
    .stats-bars--grow .stats-bars__bar {
        transform: scaleY(0);
    }
}

.stats-bars__empty {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    margin: 0;
    text-align: center;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.stats-bars__hint {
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

.stats-bars__hint[data-align="start"] { transform: translate(0, calc(-100% - 6px)); }
.stats-bars__hint[data-align="end"] { transform: translate(-100%, calc(-100% - 6px)); }

.stats-bars__hint[data-open] {
    opacity: 1;
    visibility: visible;
    transition: opacity var(--motion-fast) var(--ease-layout), visibility 0s;
}

.stats-bars__hint-line:first-child {
    font-weight: var(--weight-medium);
}
</style>
