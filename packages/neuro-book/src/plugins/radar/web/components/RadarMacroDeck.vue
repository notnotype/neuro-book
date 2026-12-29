<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch} from "vue";

import type {GenreDistributionItem} from "@notnotype/nb-radar/contracts";
import {Tabs, Tooltip, type TabsItem} from "@notnotype/nb-ui/components";

import type {RadarDashboardController} from "../dashboard-controller";
import {formatMetricValue} from "../formatters";
import {useRadarText} from "../text";
import RadarGenreTrendChart from "./RadarGenreTrendChart.vue";

defineOptions({name: "RadarMacroDeck"});

/** 新书榜热度中位达到主榜的七成就用绿标，门槛写在标记的悬停说明里。 */
const HIGH_RATIO = 0.7;

const props = defineProps<{
    controller: RadarDashboardController;
}>();

const t = useRadarText();

/** 窄于这个宽度时上半区会把榜单挤到首屏之外，默认收起（docs/specs/radar/dashboard-ui.md 输出 5）。 */
const COMPACT_BELOW_PX = 760;
const sectionEl = ref<HTMLElement | null>(null);
const deckWidth = ref(0);
/** 作者自己展开或收起过就照作者的；null 时按宽度定。 */
const userExpanded = ref<boolean | null>(null);
const compact = computed(() => deckWidth.value > 0 && deckWidth.value < COMPACT_BELOW_PX);
const expanded = computed(() => userExpanded.value ?? !compact.value);

let observer: ResizeObserver | null = null;
watch(sectionEl, (el) => {
    observer?.disconnect();
    observer = null;
    if (el === null) return;
    deckWidth.value = el.getBoundingClientRect().width;
    if (typeof ResizeObserver === "undefined") return;
    observer = new ResizeObserver((entries) => {
        deckWidth.value = entries[0]?.contentRect.width ?? deckWidth.value;
    });
    observer.observe(el);
}, {flush: "post"});
onBeforeUnmount(() => observer?.disconnect());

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
    /** 新书热度中位接近主榜。 */
    readonly high?: boolean;
} {
    if (g.veteranMonopoly) {
        return {
            kind: "veteran",
            label: t("macro.veteranMonopolyLabel"),
            tooltip: g.veteranMonopolyNote ?? t("macro.veteranMonopolyLabel"),
        };
    }
    const q = g.newBookRatioQualification;
    if (q.reason === "new-board-uncollected") {
        const label = g.sparse
            ? t("macro.sparseAndUncollectedLabel", {count: g.workCount})
            : t("macro.uncollectedNewBoard");
        return {
            kind: "uncollected",
            label,
            tooltip: label,
        };
    }
    if (g.sparse) {
        return {
            kind: "sparse",
            label: t("macro.sparseLabel", {count: g.workCount}),
            tooltip: t("macro.sparseLabel", {count: g.workCount}),
        };
    }
    if (q.basis === "heat-ratio" && q.value !== null) {
        const valText = `${q.value.toFixed(2)}×`;
        return {
            kind: "heat",
            label: t("macro.heatRatioTag", {val: valText}),
            tooltip: t("macro.ratioTooltipHeat", {num: q.numeratorCount, den: q.denominatorCount}),
            high: q.value >= HIGH_RATIO,
        };
    }
    if (q.basis === "seat-penetration" && q.value !== null) {
        const pctText = `${Math.round(q.value * 100)}%`;
        const tooltipKey = q.denominatorSource === "union_dedup"
            ? "macro.ratioTooltipSeatUnion"
            : "macro.ratioTooltipSeat";
        return {
            kind: "seat",
            label: t("macro.seatPenetrationTag", {val: pctText}),
            tooltip: t(tooltipKey, {num: q.numeratorCount, den: q.denominatorCount}),
        };
    }
    return {
        kind: "incomparable",
        label: t("macro.incomparableLabel"),
        tooltip: t("macro.incomparableTooltip"),
    };
}

const genreRows = computed(() =>
    genres.value.map((g) => {
        const p25 = pctPos(g.heatP25 ?? g.heatMedian);
        const p75 = pctPos(g.heatP75 ?? g.heatMedian);
        const pMed = pctPos(g.heatMedian);
        const pMax = g.heatMax !== null ? pctPos(g.heatMax) : null;
        const isUncollected = g.newBookRatioQualification.reason === "new-board-uncollected";
        return {
            item: g,
            p25,
            whiskerWidth: pMax !== null ? Math.max(2, pMax - p25) : 0,
            boxWidth: Math.max(4, p75 - p25),
            pMed,
            pMax,
            medianText: g.heatMedian !== null ? formatHeat(g.heatMedian) : "—",
            totalSeatWidthPct: Math.min(100, (g.workCount / maxSeatScale.value) * 100),
            newSeatWidthPct: Math.min(100, (g.newBookCount / maxSeatScale.value) * 100),
            seatRatioText: isUncollected ? t("table.missingMetricDash") : `${g.newBookCount}/${g.workCount}`,
            badge: ratioBadgeOf(g),
        };
    }),
);

const rightTabItems = computed<TabsItem[]>(() => [
    {value: "movers", label: t("macro.tabMoversAndCombos")},
    {value: "trends", label: t("macro.tabGenreTrends")},
]);

function pctText(pct: number | null): string {
    if (pct === null || !Number.isFinite(pct) || Math.abs(pct) < 0.05) return "";
    return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

const notableMovers = computed(() => {
    const rep = overview.value;
    if (!rep) return [];
    const out: Array<{
        readonly workUid: string;
        readonly title: string;
        readonly category: string;
        readonly badge: string;
        readonly tone: "up" | "new" | "cross" | "down";
        readonly heatText: string;
    }> = [];
    const seen = new Set<string>();

    for (const s of rep.trends.surging.slice(0, 2)) {
        // `heatDeltaPct` 已经是百分数；名次没升、热度涨幅又算不出时这一条没有可说的。
        const badge = s.rankDelta !== null && s.rankDelta > 0
            ? t("macro.badgeRankUp", {delta: s.rankDelta})
            : s.heatDeltaPct !== null && s.heatDeltaPct > 0
                ? `+${Math.round(s.heatDeltaPct)}%`
                : null;
        if (badge === null) continue;
        seen.add(s.workUid);
        out.push({
            workUid: s.workUid,
            title: s.title,
            category: s.mainCategory,
            badge,
            tone: "up",
            heatText: badge.endsWith("%") ? "" : pctText(s.heatDeltaPct),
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
            heatText: e.currentHeat !== null ? formatHeat(e.currentHeat) : "",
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
            heatText: cb.primaryMetricValue !== null ? formatHeat(cb.primaryMetricValue) : "",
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
            heatText: pctText(sl.heatDeltaPct),
        });
    }
    return out;
});

const tagCombos = computed(() => (overview.value?.tagCombos ?? []).slice(0, 4));

interface KeywordChip {
    readonly key: string;
    readonly label: string;
    readonly count: number;
    readonly active: boolean;
    readonly toggle: () => void;
}

/** 高频标签按标签筛，书名构词按书名搜；再点一次取消。 */
const keywordChips = computed<KeywordChip[]>(() => {
    const rep = overview.value;
    if (rep === null) return [];
    const {filter} = props.controller;
    return [
        ...rep.topTags.slice(0, 6).map((item): KeywordChip => {
            const active = filter.tagsAll.includes(item.tag);
            return {
                key: `tag:${item.tag}`,
                label: item.tag,
                count: item.count,
                active,
                toggle: () => void props.controller.updateFilter({
                    tagsAll: active ? filter.tagsAll.filter((tag) => tag !== item.tag) : [...filter.tagsAll, item.tag],
                }),
            };
        }),
        ...rep.titleGrams.slice(0, 3).map((item): KeywordChip => {
            const active = filter.keyword === item.gram;
            return {
                key: `gram:${item.gram}`,
                label: t("macro.titleGram", {gram: item.gram}),
                count: item.count,
                active,
                toggle: () => void props.controller.updateFilter({keyword: active ? "" : item.gram}),
            };
        }),
    ];
});
</script>

<template>
    <section
        v-if="overview && genres.length > 0"
        ref="sectionEl"
        data-testid="radar-macro-deck"
        :data-expanded="expanded"
        class="@container shrink-0 border-t border-[var(--divider)] select-none"
    >
        <button
            v-if="compact"
            type="button"
            data-testid="radar-macro-toggle"
            class="nb-ui-focus-ring-inset flex h-8 w-full items-center justify-between gap-2 px-3.5 text-[length:var(--text-xs)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            :aria-expanded="expanded"
            @click="userExpanded = !expanded"
        >
            <span>{{ expanded ? t("macro.collapse") : t("macro.expand") }}</span>
            <span class="i-lucide-chevron-down radar-macro-chevron h-4 w-4" :class="{'rotate-180': expanded}" aria-hidden="true" />
        </button>
        <Transition name="radar-macro">
        <div v-if="expanded" class="radar-macro-body">
            <div :class="compact ? 'max-h-[44vh] overflow-y-auto nb-ui-scrollbar-thin' : ''">
                <div class="grid min-h-0 grid-cols-1 px-5 pt-3 @max-[640px]:px-3.5 @[760px]:h-[280px] @[760px]:grid-cols-2">
                    <!-- 左联：题材水位箱线尺 -->
                    <div class="flex min-h-0 min-w-0 flex-col pb-2 @[760px]:border-r @[760px]:border-[var(--divider)] @[760px]:pr-5">
                        <div class="flex h-7 shrink-0 items-center justify-between gap-2">
                            <h2 class="shrink-0 text-[length:var(--text-sm)] font-bold text-[var(--text-main)]">
                                {{ t("macro.scaleTitle") }}
                            </h2>
                            <span class="truncate text-[length:var(--text-xs)] text-[var(--text-muted)]">
                                {{ isPureRankMode ? t("macro.scaleSubtitlePureRank") : t("macro.scaleSubtitleBox") }}
                            </span>
                        </div>
                        <div class="radar-genre-grid mt-1 h-5 shrink-0 text-[length:var(--text-2xs)] text-[var(--text-muted)]" aria-hidden="true">
                            <span class="col-span-2">{{ t("macro.colGenre") }}</span>
                            <span class="truncate">{{ isPureRankMode ? t("macro.colSeats") : t("macro.colDistribution") }}</span>
                            <span class="text-right">{{ isPureRankMode ? "" : t("macro.colMedian") }}</span>
                            <span class="truncate text-right">{{ t("macro.colRatio") }}</span>
                        </div>

                        <!-- 高度正好放七行，第八行起滚动，不露半行。 -->
                        <div class="-mx-2 h-[203px] shrink-0 snap-y overflow-y-auto nb-ui-scrollbar-thin">
                            <button
                                v-for="row in genreRows"
                                :key="row.item.genre"
                                type="button"
                                :data-testid="`radar-genre-row-${row.item.genre}`"
                                :aria-pressed="controller.filter.mainCategory === row.item.genre"
                                class="radar-genre-grid nb-ui-focus-ring-inset h-[29px] w-full cursor-pointer snap-start rounded-[var(--radius-control)] px-2 text-left"
                                :class="controller.filter.mainCategory === row.item.genre
                                    ? 'bg-[var(--accent-bg)] text-[var(--accent-text)]'
                                    : 'text-[var(--text-main)] hover:bg-[var(--bg-hover)]'"
                                style="transition: background-color var(--motion-fast) var(--ease-layout);"
                                @click="controller.toggleCategoryFilter(row.item.genre)"
                            >
                                <span class="truncate text-[length:var(--text-sm)]">{{ row.item.genre }}</span>
                                <span class="text-right text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">
                                    {{ t("macro.worksUnit", {count: row.item.workCount}) }}
                                </span>

                                <template v-if="!isPureRankMode && row.item.heatMedian !== null">
                                    <span class="relative h-3.5">
                                        <span class="absolute inset-x-0 top-1/2 h-px bg-[var(--divider)]" />
                                        <span
                                            v-if="row.pMax !== null"
                                            class="absolute top-1/2 h-px bg-[var(--text-muted)] opacity-60"
                                            :style="{left: `${row.p25}%`, width: `${row.whiskerWidth}%`}"
                                        />
                                        <span
                                            v-if="row.pMax !== null"
                                            class="absolute top-1/2 h-[5px] w-[5px] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-pill)] bg-[var(--text-secondary)]"
                                            :style="{left: `${row.pMax}%`}"
                                        />
                                        <span
                                            class="radar-boxplot-box absolute inset-y-[2px] rounded-[2px] border border-[var(--border-accent)]"
                                            :style="{left: `${row.p25}%`, width: `${row.boxWidth}%`}"
                                        />
                                        <span class="absolute inset-y-0 w-[2px] bg-[var(--accent-main)]" :style="{left: `${row.pMed}%`}" />
                                    </span>
                                    <span class="text-right text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">{{ row.medianText }}</span>
                                </template>
                                <template v-else>
                                    <span class="relative h-2 overflow-hidden rounded-[var(--radius-pill)] bg-[var(--bg-subtle)]">
                                        <span class="absolute inset-y-0 left-0 bg-[var(--border-strong)]" :style="{width: `${row.totalSeatWidthPct}%`}" />
                                        <span
                                            v-if="row.item.newBookCount > 0 && row.badge.kind !== 'uncollected'"
                                            class="absolute inset-y-0 left-0 bg-[var(--accent-main)]"
                                            :style="{width: `${row.newSeatWidthPct}%`}"
                                        />
                                    </span>
                                    <span class="text-right text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">{{ row.seatRatioText }}</span>
                                </template>

                                <!-- 形状与颜色各说一遍：实心、空心、三角斜纹、虚线框四种标记去掉颜色也分得开 -->
                                <span class="flex min-w-0 justify-end">
                                    <Tooltip :text="row.badge.tooltip">
                                        <span
                                            class="inline-flex h-5 max-w-full items-center gap-1 rounded-[var(--radius-tag)] border px-1.5 text-[length:var(--text-2xs)] tabular-nums"
                                            :class="{
                                                'radar-veteran-hatch border-[var(--status-warning-border)] text-[var(--status-warning)]': row.badge.kind === 'veteran',
                                                'border-dashed border-[var(--border-strong)] text-[var(--text-muted)]': row.badge.kind === 'sparse',
                                                'border-dotted border-[var(--border-strong)] text-[var(--text-muted)]': row.badge.kind === 'uncollected' || row.badge.kind === 'incomparable',
                                                'border-transparent bg-[var(--status-success-bg)] text-[var(--status-success)]': row.badge.high,
                                                'border-transparent bg-[var(--bg-subtle)] text-[var(--text-secondary)]': !row.badge.high && (row.badge.kind === 'heat' || row.badge.kind === 'seat'),
                                            }"
                                            :data-badge-kind="row.badge.kind"
                                        >
                                            <span v-if="row.badge.kind === 'veteran'" class="shrink-0" aria-hidden="true">▲</span>
                                            <span
                                                v-else-if="row.badge.kind === 'heat' || row.badge.kind === 'seat'"
                                                class="h-1.5 w-1.5 shrink-0 rounded-[var(--radius-pill)] border border-current"
                                                :class="row.badge.high ? 'bg-current' : ''"
                                                aria-hidden="true"
                                            />
                                            <template v-if="row.badge.kind === 'veteran'">
                                                <!-- 一格放不下整句：屏上写短的，全句给读屏与悬停说明 -->
                                                <span class="truncate" aria-hidden="true">{{ t("macro.veteranMonopolyShort") }}</span>
                                                <span class="sr-only">{{ row.badge.label }}</span>
                                            </template>
                                            <span v-else class="truncate">{{ row.badge.label }}</span>
                                        </span>
                                    </Tooltip>
                                </span>
                            </button>
                        </div>
                    </div>

                    <!-- 右联：单画布双页签 -->
                    <div class="flex min-h-0 min-w-0 flex-col pb-2 @max-[760px]:border-t @max-[760px]:border-[var(--divider)] @max-[760px]:pt-2 @[760px]:pl-5">
                        <div class="flex h-7 shrink-0 items-center">
                            <Tabs
                                size="sm"
                                variant="plate"
                                :baseline="false"
                                class="-ml-2"
                                :model-value="controller.macroRightTab.value"
                                :items="rightTabItems"
                                @update:model-value="(val) => (controller.macroRightTab.value = val as 'movers' | 'trends')"
                            />
                        </div>

                        <div
                            v-if="controller.macroRightTab.value === 'movers'"
                            data-testid="radar-macro-movers-panel"
                            class="-mx-2 mt-1.5 flex min-h-0 flex-1 flex-col overflow-y-auto nb-ui-scrollbar-thin"
                        >
                            <button
                                v-for="mv in notableMovers"
                                :key="mv.workUid"
                                type="button"
                                :data-testid="`radar-mover-${mv.workUid}`"
                                class="nb-ui-focus-ring-inset flex h-[29px] w-full shrink-0 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] px-2 text-left hover:bg-[var(--bg-hover)]"
                                :class="controller.selectedWorkUid.value === mv.workUid ? 'bg-[var(--accent-bg)]' : ''"
                                style="transition: background-color var(--motion-fast) var(--ease-layout);"
                                @click="controller.selectWork(mv.workUid)"
                            >
                                <span
                                    class="inline-flex h-5 min-w-[54px] shrink-0 items-center justify-center rounded-[var(--radius-tag)] px-1.5 text-[length:var(--text-2xs)] font-semibold tabular-nums"
                                    :class="{
                                        'bg-[var(--status-success-bg)] text-[var(--status-success)]': mv.tone === 'up',
                                        'bg-[var(--accent-bg)] text-[var(--accent-text)]': mv.tone === 'new' || mv.tone === 'cross',
                                        'bg-[var(--bg-subtle)] text-[var(--text-secondary)]': mv.tone === 'down',
                                    }"
                                >
                                    {{ mv.badge }}
                                </span>
                                <span class="truncate font-[family-name:var(--font-display)] text-[length:var(--text-sm)] text-[var(--text-main)]">{{ mv.title }}</span>
                                <span class="shrink-0 text-[length:var(--text-2xs)] text-[var(--text-muted)]">{{ mv.category }}</span>
                                <span class="ml-auto shrink-0 text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">{{ mv.heatText }}</span>
                            </button>
                            <p v-if="notableMovers.length === 0" class="px-2 py-3 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                                {{ t("macro.noMoversYet") }}
                            </p>

                            <div class="mx-2 mt-auto border-t border-dashed border-[var(--border-color)] pt-1.5">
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
                                            class="nb-ui-focus-ring-inset inline-flex min-h-6 min-w-0 cursor-pointer items-center gap-1 rounded-[var(--radius-inline)] font-medium text-[var(--text-main)] hover:text-[var(--accent-text)]"
                                            @click="controller.applyTagComboFilter(combo.tags)"
                                        >
                                            <span class="truncate">{{ combo.tags[0] }} + {{ combo.tags[1] }}</span>
                                            <span v-if="combo.liftRatio !== null" class="shrink-0 tabular-nums text-[var(--accent-text)]">
                                                {{ t("macro.comboLift", {ratio: combo.liftRatio.toFixed(2)}) }}
                                            </span>
                                            <span class="shrink-0 tabular-nums text-[var(--text-muted)]">
                                                {{ t("macro.comboVotes", {count: combo.workCount, total: combo.taggedComparableCount}) }}
                                            </span>
                                        </button>
                                        <button
                                            v-if="combo.counterExamples.length > 0"
                                            type="button"
                                            class="nb-ui-focus-ring-inset min-h-6 max-w-[120px] cursor-pointer truncate rounded-[var(--radius-inline)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                                            :title="t('macro.comboCounterExample', {title: combo.counterExamples[0]!.title, rank: combo.counterExamples[0]!.bestRank})"
                                            @click="controller.selectWork(combo.counterExamples[0]!.workUid)"
                                        >
                                            {{ t("macro.comboCounterExample", {title: combo.counterExamples[0]!.title, rank: combo.counterExamples[0]!.bestRank}) }}
                                        </button>
                                    </div>
                                </div>
                                <p v-else class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                                    {{ t("macro.noCombosYet") }}
                                </p>
                            </div>
                        </div>
                        <RadarGenreTrendChart v-else class="mt-1.5" :controller="controller" />
                    </div>
                </div>

                <!-- 点了筛书的高频标签与书名构词；一行放不下时横向滚动，不占榜单的高度 -->
                <div
                    v-if="keywordChips.length > 0"
                    data-testid="radar-keyword-chips"
                    class="radar-keyword-row mx-5 flex items-center gap-1.5 overflow-x-auto border-t border-dashed border-[var(--border-color)] py-1.5 text-[length:var(--text-xs)] @max-[640px]:mx-3.5"
                >
                    <span class="shrink-0 pr-1 text-[var(--text-muted)]">{{ t("macro.keywordsHeading") }}</span>
                    <button
                        v-for="chip in keywordChips"
                        :key="chip.key"
                        type="button"
                        :aria-pressed="chip.active"
                        class="nb-ui-focus-ring-inset inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-tag)] px-2 tabular-nums"
                        :class="chip.active
                            ? 'bg-[var(--accent-bg)] font-medium text-[var(--accent-text)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-main)] hover:bg-[var(--bg-hover)]'"
                        style="transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);"
                        @click="chip.toggle()"
                    >
                        {{ chip.label }}
                        <span class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">{{ chip.count }}</span>
                    </button>
                </div>
            </div>
        </div>
        </Transition>
    </section>
</template>

<style scoped>
.radar-macro-body {
    display: grid;
    grid-template-rows: 1fr;
}

.radar-macro-body > * {
    min-height: 0;
}

.radar-macro-enter-active,
.radar-macro-leave-active {
    overflow: hidden;
    transition: grid-template-rows var(--motion-layout) var(--ease-layout), opacity var(--motion-layout) var(--ease-layout);
}

.radar-macro-enter-from,
.radar-macro-leave-to {
    grid-template-rows: 0fr;
    opacity: 0;
}

.radar-macro-chevron {
    transition: transform var(--motion-base) var(--ease-layout);
}

@media (prefers-reduced-motion: reduce) {
    .radar-macro-enter-active,
    .radar-macro-leave-active,
    .radar-macro-chevron {
        transition: none;
    }
}

.radar-genre-grid {
    display: grid;
    grid-template-columns: minmax(64px, 1.1fr) 40px minmax(48px, 2fr) 48px 120px;
    align-items: center;
    column-gap: 10px;
}

/* 右端渐隐，说明后面还有、可以横向滚；末尾留白，滚到底时最后一枚不会被淡掉。 */
.radar-keyword-row {
    padding-right: 20px;
    scrollbar-width: none;
    mask-image: linear-gradient(to right, black calc(100% - 20px), transparent);
}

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
