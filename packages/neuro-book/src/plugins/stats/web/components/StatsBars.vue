<script setup lang="ts">
/**
 * 净增字数条形（同名 .md）。分段在 `web/dashboard.ts` 的 `barSeries`；这里按值画 SVG，管唯一的悬停提示与换范围时条长出来的过渡。
 */
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, shallowRef, watch} from "vue";

import {formatInteger, formatTick} from "../dashboard";
import type {Bar, BarSeries} from "../dashboard";
import {barLabel, hintLines, hintPlacement} from "../hint";
import type {HintPlacement} from "../hint";
import {useStatsText} from "../text";

const props = defineProps<{
    series: BarSeries;
}>();

const text = useStatsText();
const port = useText();

/** SVG 的坐标：图宽 760、高 140，左边 44 留给纵轴刻度，下面 30 留给横轴。随容器宽度等比缩放。 */
const CHART_W = 760;
const CHART_H = 140;

/** 纵轴的步长取 1、2、5 乘 10 的幂里不小于最大值一半的那个：刻度是整数，至多三条线。 */
function niceStep(max: number): number {
    const raw = max / 2;
    const power = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 5, 10].map((unit) => unit * power).find((value) => value >= raw) ?? raw;
}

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
    const values = bars.flatMap((bar) => (bar.added === null ? [] : [bar.added]));
    const max = Math.max(1, ...values);
    const min = Math.min(0, ...values);
    const step = niceStep(Math.max(max, -min));
    const top = Math.ceil(max / step) * step;
    const bottom = min < 0 ? -Math.ceil(-min / step) * step : 0;
    const scale = CHART_H / (top - bottom);
    const zeroY = top * scale;
    const slot = CHART_W / Math.max(1, bars.length);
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
    const every = Math.max(1, Math.ceil(bars.length / 7));
    return {
        zeroY,
        grid: [top, top / 2, ...(bottom < 0 ? [bottom] : [])].map((value) => ({value, y: (top - value) * scale})),
        bars: drawn,
        ticks: drawn.filter((_, index) => index % every === 0).map((item) => ({x: item.slotX + item.slot / 2, label: formatTick(item.bar.from, props.series.unit, port.locale.value)})),
    };
});

const hasBars = computed(() => props.series.bars.some((bar) => bar.added !== null));
const TITLE_KEYS = {day: "bars.day", week: "bars.week", month: "bars.month"} as const;
const title = computed(() => text(TITLE_KEYS[props.series.unit]));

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
        <h3 class="stats-bars__title">{{ title }}</h3>
        <svg
            v-if="hasBars"
            class="stats-bars__svg"
            :viewBox="`-44 -8 ${CHART_W + 52} ${CHART_H + 30}`"
            role="img"
            :aria-label="title"
            @pointerover="onPointerOver"
            @pointerleave="onPointerLeave"
        >
            <g class="stats-bars__axis" aria-hidden="true">
                <template v-for="line in chart.grid" :key="line.value">
                    <line :x1="0" :x2="CHART_W" :y1="line.y" :y2="line.y" />
                    <text :x="-8" :y="line.y + 4" text-anchor="end">{{ formatInteger(line.value, port.locale.value) }}</text>
                </template>
                <line class="stats-bars__baseline" :x1="0" :x2="CHART_W" :y1="chart.zeroY" :y2="chart.zeroY" />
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

.stats-bars__svg {
    display: block;
    width: 100%;
    height: auto;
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
    font-size: 11px;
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
    margin: 0;
    padding: var(--space-8) 0;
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
