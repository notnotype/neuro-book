<script setup lang="ts">
import {computed, ref} from "vue";

import type {GenreDistributionItem} from "@notnotype/nb-radar/contracts";
import {Tabs, Tooltip, type TabsItem} from "@notnotype/nb-ui/components";

import type {RadarDashboardController} from "../dashboard-controller";
import {formatMetricValue, formatShortMonthDay} from "../formatters";
import {useRadarText} from "../text";

defineOptions({name: "RadarMacroDeck"});

const props = defineProps<{
    controller: RadarDashboardController;
}>();

const t = useRadarText();
const hoveredDateIdx = ref<number | null>(null);

const overview = computed(() => props.controller.overviewData.value?.overview ?? null);
const genres = computed(() => overview.value?.genres ?? []);
const primaryMetric = computed(() => props.controller.primaryMetric.value);
const literal = computed(() => props.controller.overviewData.value?.literalSnapshot ?? null);

const isPureRankMode = computed(() => {
    if (primaryMetric.value === null) return true;
    return genres.value.length > 0 && genres.value.every((g) => g.heatKnownCount === 0);
});

const maxHeatScale = computed(() => {
    let maxVal = 0;
    for (const g of genres.value) {
        const candidate = g.heatMax ?? g.heatP75 ?? g.heatMedian ?? 0;
        if (typeof candidate === "number" && candidate > maxVal) maxVal = candidate;
    }
    return maxVal > 0 ? maxVal : 1;
});

const maxSeatScale = computed(() => {
    let maxCount = 0;
    for (const g of genres.value) {
        if (g.workCount > maxCount) maxCount = g.workCount;
    }
    return maxCount > 0 ? maxCount : 1;
});

function pctPos(val: number | null): number {
    if (val === null || !Number.isFinite(val) || val <= 0) return 0;
    return Math.min(100, Math.max(0, (val / maxHeatScale.value) * 100));
}

function formatHeat(val: number | null): string {
    return formatMetricValue(val, primaryMetric.value ?? undefined, {
        locale: props.controller.locale.value,
        literalSnapshot: literal.value,
    });
}

function ratioBadgeOf(g: GenreDistributionItem): {
    readonly kind: "veteran" | "sparse" | "uncollected" | "heat" | "seat" | "incomparable";
    readonly label: string;
    readonly tooltip: string;
} {
    if (g.veteranMonopoly) {
        return {
            kind: "veteran",
            label: t("macro.veteranMonopolyLabel"),
            tooltip: g.veteranMonopolyNote ?? t("macro.veteranMonopolyLabel"),
        };
    }
    if (g.sparse) {
        return {
            kind: "sparse",
            label: t("macro.sparseLabel", {count: g.workCount}),
            tooltip: t("macro.sparseLabel", {count: g.workCount}),
        };
    }
    const q = g.newBookRatioQualification;
    if (q.reason === "new-board-uncollected") {
        return {
            kind: "uncollected",
            label: t("macro.uncollectedNewBoard"),
            tooltip: t("macro.uncollectedNewBoard"),
        };
    }
    if (q.basis === "heat-ratio" && q.value !== null) {
        const valText = `${q.value.toFixed(2)}×`;
        return {
            kind: "heat",
            label: t("macro.heatRatioTag", {val: valText}),
            tooltip: t("macro.ratioTooltipHeat", {num: q.numeratorCount, den: q.denominatorCount}),
        };
    }
    if (q.basis === "seat-penetration" && q.value !== null) {
        const pctText = `${Math.round(q.value * 100)}%`;
        return {
            kind: "seat",
            label: t("macro.seatPenetrationTag", {val: pctText}),
            tooltip: t("macro.ratioTooltipSeat", {num: q.numeratorCount, den: q.denominatorCount}),
        };
    }
    return {
        kind: "incomparable",
        label: t("macro.incomparableLabel"),
        tooltip: q.reason ?? t("macro.incomparableLabel"),
    };
}

const rightTabItems = computed<TabsItem[]>(() => [
    {value: "movers", label: t("macro.tabMoversAndCombos")},
    {value: "trends", label: t("macro.tabGenreTrends")},
]);

const notableMovers = computed(() => {
    const rep = overview.value;
    if (!rep) return [];
    const out: Array<{
        readonly workUid: string;
        readonly title: string;
        readonly category: string;
        readonly badge: string;
        readonly tone: "up" | "new" | "cross" | "down";
    }> = [];
    const seen = new Set<string>();

    for (const s of rep.trends.surging.slice(0, 2)) {
        seen.add(s.workUid);
        out.push({
            workUid: s.workUid,
            title: s.title,
            category: s.mainCategory,
            badge: s.rankDelta !== null && s.rankDelta > 0
                ? t("macro.badgeRankUp", {delta: s.rankDelta})
                : `+${Math.round((s.heatDeltaPct ?? 0) * 100)}%`,
            tone: "up",
        });
    }
    for (const e of rep.trends.entered.slice(0, 2)) {
        if (seen.has(e.workUid) || out.length >= 4) continue;
        seen.add(e.workUid);
        out.push({
            workUid: e.workUid,
            title: e.title,
            category: e.mainCategory,
            badge: t("macro.badgeNewEntry", {rank: e.currentRank ?? 1}),
            tone: "new",
        });
    }
    for (const cb of rep.crossBoardBreakouts.slice(0, 2)) {
        if (seen.has(cb.workUid) || out.length >= 5) continue;
        seen.add(cb.workUid);
        out.push({
            workUid: cb.workUid,
            title: cb.title,
            category: cb.mainCategory,
            badge: t("macro.badgeCrossBoard"),
            tone: "cross",
        });
    }
    for (const sl of rep.trends.slumping.slice(0, 1)) {
        if (seen.has(sl.workUid) || out.length >= 5) continue;
        seen.add(sl.workUid);
        out.push({
            workUid: sl.workUid,
            title: sl.title,
            category: sl.mainCategory,
            badge: sl.rankDelta !== null && sl.rankDelta < 0
                ? t("macro.badgeRankDown", {delta: Math.abs(sl.rankDelta)})
                : t("macro.badgeVisibleDrop"),
            tone: "down",
        });
    }
    return out;
});

const tagCombos = computed(() => (overview.value?.tagCombos ?? []).slice(0, 4));

// 多赛道走势 SVG 曲线计算（缺采日期自然分段断开）
const trendSeriesChart = computed(() => {
    const rawSeries = (props.controller.overviewData.value?.genreDailySeries ?? []).slice(0, 4);
    const trendAvailable = overview.value?.trends.trendAvailable ?? false;
    const allDatesSet = new Set<string>();
    for (const s of rawSeries) {
        for (const pt of s.points) allDatesSet.add(pt.snapshotDate);
    }
    const dates = [...allDatesSet].sort();
    if (!trendAvailable || dates.length < 2 || rawSeries.length === 0) {
        return {ready: false as const, dates, series: []};
    }

    // 检查是否存在跨 > 1 天漏采缺口，若相邻点间隔超过 1 天则在 SVG path 中断开 M，绝不伪连直线
    function daysBetween(a: string, b: string): number {
        const msA = Date.parse(`${a}T00:00:00Z`);
        const msB = Date.parse(`${b}T00:00:00Z`);
        return Math.round((msB - msA) / 86_400_000);
    }

    let minVal = Number.POSITIVE_INFINITY;
    let maxVal = Number.NEGATIVE_INFINITY;
    for (const s of rawSeries) {
        for (const pt of s.points) {
            if (pt.boardMedian !== null && Number.isFinite(pt.boardMedian)) {
                if (pt.boardMedian < minVal) minVal = pt.boardMedian;
                if (pt.boardMedian > maxVal) maxVal = pt.boardMedian;
            }
        }
    }
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
        return {ready: false as const, dates, series: []};
    }
    const span = maxVal - minVal || 1;
    const W = 320;
    const H = 96;
    const padX = 12;
    const padY = 10;

    const xOf = (dateIdx: number) =>
        padX + (dates.length <= 1 ? 0 : (dateIdx / (dates.length - 1)) * (W - padX * 2));
    const yOf = (v: number) =>
        H - padY - ((v - minVal) / span) * (H - padY * 2);

    const strokeStyles = [
        {stroke: "var(--accent-main)", dash: "none"},
        {stroke: "var(--status-info)", dash: "none"},
        {stroke: "var(--status-success)", dash: "4 2"},
        {stroke: "var(--status-warning)", dash: "2 2"},
    ];

    const builtSeries = rawSeries.map((s, sIdx) => {
        const ptByDate = new Map(s.points.map((p) => [p.snapshotDate, p]));
        const segments: string[] = [];
        const dots: Array<{readonly dateIdx: number; readonly x: number; readonly y: number; readonly val: number}> = [];
        let prevValidDate: string | null = null;

        dates.forEach((d, dIdx) => {
            const pt = ptByDate.get(d);
            const val = pt?.boardMedian ?? null;
            if (val === null || !Number.isFinite(val)) {
                prevValidDate = null;
                return;
            }
            const x = Number(xOf(dIdx).toFixed(1));
            const y = Number(yOf(val).toFixed(1));
            const hasGap = prevValidDate !== null && daysBetween(prevValidDate, d) > 2;
            if (prevValidDate === null || hasGap) {
                segments.push(`M ${x} ${y}`);
            } else {
                segments.push(`L ${x} ${y}`);
            }
            prevValidDate = d;
            dots.push({dateIdx: dIdx, x, y, val});
        });

        const genreSummary = genres.value.find((g) => g.genre === s.genre) ?? null;
        const style = strokeStyles[sIdx % strokeStyles.length]!;
        return {
            genre: s.genre,
            path: segments.join(" "),
            dots,
            stroke: style.stroke,
            dash: style.dash,
            ptByDate,
            matchedCount: genreSummary?.matchedCount ?? 0,
            rotatedInCount: genreSummary?.rotatedInCount ?? 0,
            matchedDelta: genreSummary?.matchedSampleMedianDelta ?? null,
        };
    });

    return {
        ready: true as const,
        width: W,
        height: H,
        dates,
        xOf,
        series: builtSeries,
    };
});

const activeHoverDateIdx = computed(() => {
    if (!trendSeriesChart.value.ready) return null;
    const len = trendSeriesChart.value.dates.length;
    if (hoveredDateIdx.value !== null && hoveredDateIdx.value >= 0 && hoveredDateIdx.value < len) {
        return hoveredDateIdx.value;
    }
    return len - 1;
});
</script>

<template>
    <section
        v-if="overview && genres.length > 0"
        data-testid="radar-macro-deck"
        class="shrink-0 border-b border-[var(--divider)] bg-[var(--panel-surface)] select-none"
    >
        <div class="grid grid-cols-1 lg:h-[204px] lg:grid-cols-12">
            <!-- 左联（7 列）：题材水位箱线尺 + 双轨新书友好度 + 长篇集中斜纹警示 -->
            <div class="flex min-h-0 flex-col px-3.5 py-2.5 lg:col-span-7">
                <div class="mb-1.5 flex items-baseline justify-between gap-2">
                    <div class="flex items-baseline gap-2">
                        <h2 class="text-[length:var(--text-xs)] font-semibold text-[var(--text-main)]">
                            {{ t("macro.scaleTitle") }}
                        </h2>
                        <span class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                            {{ isPureRankMode ? t("macro.scaleSubtitlePureRank") : t("macro.scaleSubtitleBox") }}
                        </span>
                    </div>
                    <span
                        v-if="overview.isEqualCapped && overview.perGenreCap"
                        class="shrink-0 rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)]"
                    >
                        {{ t("macro.equalCapBadge", {cap: overview.perGenreCap}) }}
                    </span>
                </div>

                <div class="-mx-1 flex-1 space-y-1 overflow-y-auto p-1 nb-ui-scrollbar-thin">
                    <button
                        v-for="g in genres"
                        :key="g.genre"
                        type="button"
                        :data-testid="`radar-genre-row-${g.genre}`"
                        :aria-pressed="controller.filter.mainCategory === g.genre"
                        class="nb-focus-ring grid min-h-6 w-full grid-cols-12 items-center gap-2 rounded-[var(--radius-inline)] px-1.5 py-1 text-left"
                        :class="controller.filter.mainCategory === g.genre
                            ? 'bg-[var(--accent-bg)]'
                            : 'hover:bg-[var(--bg-hover)]'"
                        style="transition: background-color var(--motion-fast) var(--ease-layout);"
                        @click="controller.toggleCategoryFilter(g.genre)"
                    >
                        <!-- 题材名 + 在榜本数 -->
                        <div class="col-span-3 flex min-w-0 items-baseline justify-between gap-1">
                            <span class="truncate text-[length:var(--text-xs)] font-medium text-[var(--text-main)]">
                                {{ g.genre }}
                            </span>
                            <span class="shrink-0 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)]">
                                {{ t("macro.worksUnit", {count: g.workCount}) }}
                            </span>
                        </div>

                        <!-- 中部：箱线 P25–P50–P75 或 纯名次席位条 -->
                        <div class="col-span-5 flex items-center gap-2">
                            <template v-if="!isPureRankMode && g.heatMedian !== null">
                                <div class="relative h-3.5 flex-1">
                                    <!-- 基准细轴 -->
                                    <div class="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[var(--divider)]" />
                                    <!-- 最大值须线 -->
                                    <div
                                        v-if="g.heatMax !== null"
                                        class="absolute top-1/2 h-px -translate-y-1/2 bg-[var(--border-strong)]"
                                        :style="{
                                            left: `${pctPos(g.heatP25 ?? g.heatMedian)}%`,
                                            width: `${Math.max(2, pctPos(g.heatMax) - pctPos(g.heatP25 ?? g.heatMedian))}%`,
                                        }"
                                    />
                                    <!-- P25–P75 箱体 -->
                                    <div
                                        class="radar-boxplot-box absolute top-0.5 bottom-0.5 rounded-[2px] border border-[var(--border-accent)]"
                                        :style="{
                                            left: `${pctPos(g.heatP25 ?? g.heatMedian)}%`,
                                            width: `${Math.max(4, pctPos(g.heatP75 ?? g.heatMedian) - pctPos(g.heatP25 ?? g.heatMedian))}%`,
                                        }"
                                    />
                                    <!-- P50 中位刻度线 -->
                                    <div
                                        class="absolute top-0 bottom-0 w-0.5 bg-[var(--accent-main)]"
                                        :style="{left: `${pctPos(g.heatMedian)}%`}"
                                    />
                                </div>
                                <span class="w-14 shrink-0 text-right text-[length:var(--text-2xs)] font-medium tabular-nums text-[var(--text-secondary)]">
                                    {{ formatHeat(g.heatMedian) }}
                                </span>
                            </template>
                            <template v-else>
                                <div class="relative h-2.5 flex-1 overflow-hidden rounded-[var(--radius-pill)] bg-[var(--bg-subtle)]">
                                    <div
                                        class="h-full bg-[var(--border-strong)]"
                                        :style="{width: `${Math.min(100, (g.workCount / maxSeatScale) * 100)}%`}"
                                    />
                                    <div
                                        v-if="g.newBookCount > 0"
                                        class="absolute inset-y-0 left-0 bg-[var(--accent-main)]"
                                        :style="{width: `${Math.min(100, (g.newBookCount / maxSeatScale) * 100)}%`}"
                                    />
                                </div>
                                <span class="w-14 shrink-0 text-right text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)]">
                                    {{ g.newBookCount }}/{{ g.workCount }}
                                </span>
                            </template>
                        </div>

                        <!-- 右侧：双轨新书友好度 / 斜纹长篇集中标 / 虚线稀疏标 / 点线未采标 -->
                        <div class="col-span-4 flex justify-end">
                            <Tooltip :text="ratioBadgeOf(g).tooltip">
                                <span
                                    class="inline-flex max-w-full items-center truncate rounded-[var(--radius-tag)] px-1.5 py-0.5 text-[length:var(--text-2xs)] tabular-nums"
                                    :class="{
                                        'radar-veteran-hatch border border-[var(--status-warning-border)] text-[var(--text-main)]': ratioBadgeOf(g).kind === 'veteran',
                                        'border border-dashed border-[var(--border-strong)] text-[var(--text-muted)]': ratioBadgeOf(g).kind === 'sparse',
                                        'border border-dotted border-[var(--border-color)] text-[var(--text-muted)]': ratioBadgeOf(g).kind === 'uncollected' || ratioBadgeOf(g).kind === 'incomparable',
                                        'bg-[var(--bg-subtle)] text-[var(--text-secondary)]': ratioBadgeOf(g).kind === 'heat' || ratioBadgeOf(g).kind === 'seat',
                                    }"
                                    :data-badge-kind="ratioBadgeOf(g).kind"
                                >
                                    {{ ratioBadgeOf(g).label }}
                                </span>
                            </Tooltip>
                        </div>
                    </button>
                </div>
            </div>

            <!-- 右联（5 列）：单画布轻量双页签（异动与高溢价组合词 ↔ 多赛道走势） -->
            <div class="flex min-h-0 flex-col border-t border-[var(--divider)] px-3.5 py-2 lg:col-span-5 lg:border-t-0 lg:border-l">
                <Tabs
                    size="sm"
                    flush
                    :model-value="controller.macroRightTab.value"
                    :items="rightTabItems"
                    @update:model-value="(val) => (controller.macroRightTab.value = val as 'movers' | 'trends')"
                />

                <!-- 页签 1：异动样本 + 二元组合词热度溢价 -->
                <div
                    v-if="controller.macroRightTab.value === 'movers'"
                    data-testid="radar-macro-movers-panel"
                    class="-mx-1 mt-1.5 flex flex-1 flex-col justify-between gap-2 overflow-y-auto p-1 nb-ui-scrollbar-thin"
                >
                    <div class="flex flex-wrap items-center gap-1.5">
                        <template v-if="notableMovers.length > 0">
                            <button
                                v-for="mv in notableMovers"
                                :key="mv.workUid"
                                type="button"
                                :data-testid="`radar-mover-${mv.workUid}`"
                                class="nb-focus-ring inline-flex min-h-6 max-w-full items-center gap-1 rounded-[var(--radius-tag)] border border-[var(--border-color)] bg-[var(--bg-panel)] px-2 py-0.5 text-[length:var(--text-xs)] hover:border-[var(--border-strong)]"
                                @click="controller.selectWork(mv.workUid)"
                            >
                                <span
                                    class="shrink-0 text-[length:var(--text-2xs)] font-medium tabular-nums"
                                    :class="{
                                        'text-[var(--status-success)]': mv.tone === 'up',
                                        'text-[var(--accent-text)]': mv.tone === 'new' || mv.tone === 'cross',
                                        'text-[var(--text-muted)]': mv.tone === 'down',
                                    }"
                                >
                                    {{ mv.badge }}
                                </span>
                                <span class="max-w-[126px] truncate font-[family-name:var(--font-display)] text-[var(--text-main)]">
                                    {{ mv.title }}
                                </span>
                            </button>
                        </template>
                        <span v-else class="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                            {{ t("macro.noMoversYet") }}
                        </span>
                    </div>

                    <div class="border-t border-[var(--divider)] pt-1.5">
                        <div class="mb-1 text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                            {{ t("macro.combosHeading") }}
                        </div>
                        <div v-if="tagCombos.length > 0" class="flex flex-wrap items-center gap-1.5">
                            <div
                                v-for="combo in tagCombos"
                                :key="combo.comboKey"
                                class="inline-flex max-w-full items-center gap-1 rounded-[var(--radius-tag)] bg-[var(--bg-subtle)] px-2 text-[length:var(--text-2xs)]"
                            >
                                <button
                                    type="button"
                                    :data-testid="`radar-tag-combo-${combo.comboKey}`"
                                    class="nb-focus-ring inline-flex min-h-6 items-center gap-1 font-medium text-[var(--text-main)] hover:text-[var(--accent-text)]"
                                    @click="controller.applyTagComboFilter(combo.tags)"
                                >
                                    <span>{{ combo.tags[0] }} + {{ combo.tags[1] }}</span>
                                    <span
                                        v-if="combo.liftRatio !== null"
                                        class="tabular-nums text-[var(--accent-text)]"
                                    >
                                        {{ t("macro.comboLift", {ratio: combo.liftRatio.toFixed(2)}) }}
                                    </span>
                                    <span class="tabular-nums text-[var(--text-muted)]">
                                        ({{ t("macro.comboVotes", {count: combo.workCount, total: combo.taggedComparableCount}) }})
                                    </span>
                                </button>
                                <button
                                    v-if="combo.counterExamples.length > 0"
                                    type="button"
                                    class="nb-focus-ring inline-flex min-h-6 max-w-[116px] items-center truncate text-[var(--text-muted)] hover:text-[var(--text-main)]"
                                    @click="controller.selectWork(combo.counterExamples[0]!.workUid)"
                                >
                                    · {{ t("macro.comboCounterExample", {title: combo.counterExamples[0]!.title, rank: combo.counterExamples[0]!.bestRank}) }}
                                </button>
                            </div>
                        </div>
                        <p v-else class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                            {{ t("macro.noCombosYet") }}
                        </p>
                    </div>
                </div>

                <!-- 页签 2：多赛道走势 SVG（或 Day-1 单快照诚实解锁提示） -->
                <div
                    v-else
                    data-testid="radar-macro-trends-panel"
                    class="mt-1.5 flex flex-1 flex-col justify-between overflow-hidden"
                >
                    <template v-if="trendSeriesChart.ready">
                        <div class="relative flex-1">
                            <svg
                                :viewBox="`0 0 ${trendSeriesChart.width} ${trendSeriesChart.height}`"
                                class="h-[96px] w-full overflow-visible"
                                role="img"
                                :aria-label="t('macro.tabGenreTrends')"
                            >
                                <line
                                    v-if="activeHoverDateIdx !== null"
                                    :x1="trendSeriesChart.xOf(activeHoverDateIdx)"
                                    y1="4"
                                    :x2="trendSeriesChart.xOf(activeHoverDateIdx)"
                                    :y2="trendSeriesChart.height - 4"
                                    stroke="var(--divider)"
                                    stroke-dasharray="2 2"
                                />
                                <g v-for="s in trendSeriesChart.series" :key="s.genre">
                                    <path
                                        :d="s.path"
                                        fill="none"
                                        :stroke="s.stroke"
                                        :stroke-dasharray="s.dash"
                                        stroke-width="1.6"
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                    />
                                    <circle
                                        v-for="dot in s.dots"
                                        :key="`${s.genre}-${dot.dateIdx}`"
                                        :cx="dot.x"
                                        :cy="dot.y"
                                        :r="activeHoverDateIdx === dot.dateIdx ? 3 : 1.8"
                                        :fill="s.stroke"
                                    />
                                </g>
                                <!-- 日期热区 -->
                                <rect
                                    v-for="(d, dIdx) in trendSeriesChart.dates"
                                    :key="d"
                                    :x="trendSeriesChart.xOf(dIdx) - 14"
                                    y="0"
                                    width="28"
                                    :height="trendSeriesChart.height"
                                    fill="transparent"
                                    class="cursor-pointer"
                                    @mouseenter="hoveredDateIdx = dIdx"
                                />
                            </svg>
                        </div>

                        <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border-t border-[var(--divider)] pt-1 text-[length:var(--text-2xs)]">
                            <span
                                v-if="activeHoverDateIdx !== null"
                                class="tabular-nums font-medium text-[var(--text-secondary)]"
                            >
                                {{ formatShortMonthDay(trendSeriesChart.dates[activeHoverDateIdx]) }}
                            </span>
                            <div class="flex flex-wrap items-center gap-2">
                                <span
                                    v-for="s in trendSeriesChart.series"
                                    :key="s.genre"
                                    class="inline-flex items-center gap-1 tabular-nums text-[var(--text-secondary)]"
                                    :title="t('macro.trendHoverMatched', {
                                        delta: s.matchedDelta !== null ? formatHeat(s.matchedDelta) : '—',
                                        count: s.matchedCount,
                                        rotated: s.rotatedInCount,
                                    })"
                                >
                                    <span class="inline-block h-1.5 w-3 rounded-[1px]" :style="{backgroundColor: s.stroke}" />
                                    <span>{{ s.genre }}</span>
                                    <span class="text-[var(--text-main)]">
                                        {{
                                            activeHoverDateIdx !== null
                                                ? formatHeat(s.ptByDate.get(trendSeriesChart.dates[activeHoverDateIdx]!)?.boardMedian ?? null)
                                                : "—"
                                        }}
                                    </span>
                                </span>
                            </div>
                        </div>
                    </template>

                    <div
                        v-else
                        data-testid="radar-day1-trend-locked"
                        class="flex flex-1 flex-col justify-center gap-1 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-3 py-2"
                    >
                        <div class="text-[length:var(--text-xs)] font-medium text-[var(--text-main)]">
                            {{ t("macro.day1TrendLockedTitle") }}
                        </div>
                        <p class="max-w-[34em] text-[length:var(--text-2xs)] text-[var(--text-secondary)]">
                            {{ t("macro.day1TrendLockedBody", {date: controller.currentSnapshotDate.value ?? "—"}) }}
                        </p>
                    </div>
                </div>
            </div>
        </div>
    </section>
</template>

<style scoped>
.radar-boxplot-box {
    background-color: color-mix(in srgb, var(--accent-main) 18%, var(--bg-panel));
}

.radar-veteran-hatch {
    background-image: repeating-linear-gradient(
        -45deg,
        color-mix(in srgb, var(--status-warning) 16%, transparent) 0px,
        color-mix(in srgb, var(--status-warning) 16%, transparent) 4px,
        transparent 4px,
        transparent 8px
    );
}
</style>
