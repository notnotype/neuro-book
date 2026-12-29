<script setup lang="ts">
import {computed, ref} from "vue";

import type {RadarDashboardController} from "../dashboard-controller";
import {formatMetricValue, formatShortMonthDay} from "../formatters";
import {useRadarText} from "../text";
import {buildTrendChart, TREND_PAD, type TrendSeriesModel} from "./RadarGenreTrendChart";
import {useMeasuredWidth} from "./useMeasuredWidth";

defineOptions({name: "RadarGenreTrendChart"});

const props = defineProps<{
    controller: RadarDashboardController;
}>();

const t = useRadarText();
const CHART_HEIGHT = 158;

const hostEl = ref<HTMLElement | null>(null);
const svgEl = ref<SVGSVGElement | null>(null);
const width = useMeasuredWidth(hostEl, 380);
const hoveredIdx = ref<number | null>(null);

const overviewData = computed(() => props.controller.overviewData.value);
const report = computed(() => overviewData.value?.overview ?? null);

const chart = computed(() => {
    if (report.value?.trends.trendAvailable !== true) return null;
    return buildTrendChart((overviewData.value?.genreDailySeries ?? []).slice(0, 4), width.value, CHART_HEIGHT);
});

/** 没有指着哪一天时读最新一天。 */
const activeIdx = computed(() => {
    const model = chart.value;
    if (model === null) return 0;
    const last = model.dates.length - 1;
    return hoveredIdx.value !== null && hoveredIdx.value <= last ? hoveredIdx.value : last;
});

function heat(val: number | null): string {
    return formatMetricValue(val, props.controller.primaryMetric.value ?? undefined, {
        locale: props.controller.locale.value,
        literalSnapshot: overviewData.value?.literalSnapshot ?? null,
    });
}

function signedHeat(val: number | null): string {
    if (val === null || !Number.isFinite(val)) return "—";
    const text = heat(val);
    return val > 0 && !text.startsWith("+") ? `+${text}` : text;
}

const readouts = computed(() => {
    const model = chart.value;
    if (model === null) return [];
    const date = model.dates[activeIdx.value]!;
    return model.series.map((s) => {
        const pt = s.source.points.find((p) => p.snapshotDate === date);
        const genre = report.value?.genres.find((g) => g.genre === s.genre);
        return {
            genre: s.genre,
            stroke: s.stroke,
            median: heat(pt?.boardMedian ?? null),
            matched: t("macro.trendHoverMatched", {
                delta: signedHeat(pt?.matchedSampleMedianDelta ?? genre?.matchedSampleMedianDelta ?? null),
                count: pt?.matchedCount ?? genre?.matchedCount ?? 0,
                rotated: genre?.rotatedInCount ?? 0,
            }),
        };
    });
});

function stopLabel(date: string): string {
    const details = (chart.value?.series ?? [])
        .map((s) => `${s.genre} ${heat(s.source.points.find((p) => p.snapshotDate === date)?.boardMedian ?? null)}`)
        .join(t("common.listSeparator"));
    return t("macro.trendPointAria", {date, details});
}

function activeDot(s: TrendSeriesModel): TrendSeriesModel["dots"][number] | undefined {
    return s.dots.find((dot) => dot.dateIdx === activeIdx.value);
}

function stopWidth(dates: readonly string[]): number {
    return Math.max(24, (width.value - TREND_PAD.left - TREND_PAD.right) / Math.max(1, dates.length - 1));
}

function handleKeydown(ev: KeyboardEvent, idx: number): void {
    const model = chart.value;
    if (model === null) return;
    const last = model.dates.length - 1;
    const next = {ArrowLeft: Math.max(0, idx - 1), ArrowRight: Math.min(last, idx + 1), Home: 0, End: last}[ev.key];
    if (next === undefined) return;
    ev.preventDefault();
    hoveredIdx.value = next;
    svgEl.value?.querySelector<SVGElement>(`[data-trend-date-stop="${model.dates[next]}"]`)?.focus();
}
</script>

<template>
    <div ref="hostEl" data-testid="radar-macro-trends-panel" class="flex min-h-0 min-w-0 flex-1 flex-col">
        <template v-if="chart">
            <svg
                ref="svgEl"
                :width="chart.width"
                :height="chart.height"
                :viewBox="`0 0 ${chart.width} ${chart.height}`"
                class="block max-w-full shrink-0 text-[length:var(--text-2xs)] tabular-nums"
                role="group"
                :aria-label="t('macro.tabGenreTrends')"
                @mouseleave="hoveredIdx = null"
            >
                <g v-for="tick in chart.yTicks" :key="tick.y">
                    <line :x1="TREND_PAD.left" :x2="chart.width - TREND_PAD.right" :y1="tick.y" :y2="tick.y" stroke="var(--divider)" stroke-dasharray="3 3" />
                    <text :x="TREND_PAD.left - 8" :y="tick.y + 4" text-anchor="end" fill="var(--text-muted)">{{ heat(Math.round(tick.val)) }}</text>
                </g>
                <text
                    v-for="idx in chart.xTickIdx"
                    :key="idx"
                    :x="chart.xOf(idx)"
                    :y="chart.height - 5"
                    text-anchor="middle"
                    fill="var(--text-muted)"
                >
                    {{ formatShortMonthDay(chart.dates[idx]) }}
                </text>
                <line
                    :x1="chart.xOf(activeIdx)"
                    :x2="chart.xOf(activeIdx)"
                    :y1="TREND_PAD.top"
                    :y2="chart.height - TREND_PAD.bottom"
                    stroke="var(--border-strong)"
                    stroke-dasharray="2 3"
                />
                <g v-for="s in chart.series" :key="s.genre">
                    <path :d="s.path" fill="none" :stroke="s.stroke" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                    <circle
                        v-if="activeDot(s)"
                        :cx="activeDot(s)!.x"
                        :cy="activeDot(s)!.y"
                        r="3.5"
                        fill="var(--bg-panel)"
                        :stroke="s.stroke"
                        stroke-width="1.8"
                    />
                    <text
                        v-if="s.labelY !== null"
                        :x="chart.width - TREND_PAD.right + 8"
                        :y="s.labelY + 4"
                        :fill="s.stroke"
                        font-weight="600"
                    >
                        {{ s.genre }}
                    </text>
                </g>
                <rect
                    v-for="(date, idx) in chart.dates"
                    :key="date"
                    tabindex="0"
                    role="button"
                    :data-trend-date-stop="date"
                    :data-testid="`radar-trend-date-stop-${date}`"
                    :aria-label="stopLabel(date)"
                    :x="chart.xOf(idx) - stopWidth(chart.dates) / 2"
                    y="0"
                    :width="stopWidth(chart.dates)"
                    :height="chart.height"
                    fill="transparent"
                    class="nb-ui-focus-ring-inset"
                    @mouseenter="hoveredIdx = idx"
                    @focus="hoveredIdx = idx"
                    @keydown="handleKeydown($event, idx)"
                />
            </svg>
            <div class="mt-auto flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-1 text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
                <span class="text-[var(--text-muted)]">{{ t("macro.trendReadout", {date: formatShortMonthDay(chart.dates[activeIdx])}) }}</span>
                <span v-for="item in readouts" :key="item.genre" class="inline-flex items-center gap-1.5" :title="item.matched">
                    <span class="h-1.5 w-1.5 rounded-[var(--radius-pill)]" :style="{backgroundColor: item.stroke}" aria-hidden="true" />
                    {{ item.genre }}
                    <span class="font-semibold text-[var(--text-main)]">{{ item.median }}</span>
                </span>
            </div>
        </template>

        <div
            v-else
            data-testid="radar-day1-trend-locked"
            class="flex flex-1 flex-col items-center justify-center gap-1 rounded-[var(--radius-control)] border border-dashed border-[var(--border-strong)] px-3 py-2 text-center"
        >
            <div class="text-[length:var(--text-sm)] font-medium text-[var(--text-main)]">
                {{ t("macro.day1TrendLockedTitle") }}
            </div>
            <p class="max-w-[34em] text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {{ t("macro.day1TrendLockedBody", {date: controller.currentSnapshotDate.value ?? "—"}) }}
            </p>
        </div>
    </div>
</template>
