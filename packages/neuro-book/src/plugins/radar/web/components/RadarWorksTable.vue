<script setup lang="ts">
import {computed, ref} from "vue";

import type {BoardWorkRowView, InlineSparklinePoint, MetricDescriptor, SerialStatus} from "@notnotype/nb-radar/contracts";
import {
    Button,
    Checkbox,
    FilterBar,
    IconButton,
    Input,
    Popover,
    Select,
    Switch,
    TagInput,
    Tooltip,
    type FilterBarOption,
    type SelectOption,
} from "@notnotype/nb-ui/components";

import type {RadarDashboardController, WordSegmentKey} from "../dashboard-controller";
import {
    distinctFormerTitles,
    formatMetricValue,
    formatShortMonthDay,
    formatWordCount,
    isMetricSortable,
    resolveBoardDisplayName,
    resolveMetricLabel,
} from "../formatters";
import {useRadarText} from "../text";

defineOptions({name: "RadarWorksTable"});

const props = withDefaults(defineProps<{
    controller: RadarDashboardController;
    compact?: boolean;
}>(), {
    compact: false,
});

const t = useRadarText();

const scrollContainerRef = ref<HTMLElement | null>(null);
const savedFilterPopoverOpen = ref(false);
const columnPickerOpen = ref(false);
const newPresetName = ref("");

function getScrollTop(): number {
    return scrollContainerRef.value?.scrollTop ?? 0;
}

function setScrollTop(top: number): void {
    if (scrollContainerRef.value) {
        scrollContainerRef.value.scrollTop = top;
    }
}

function focusWorkRow(workUid: string): void {
    const container = scrollContainerRef.value;
    if (!container) return;
    const btn = container.querySelector<HTMLElement>(`[data-work-row-btn="${CSS.escape(workUid)}"]`);
    btn?.focus({preventScroll: true});
}

defineExpose({
    getScrollTop,
    setScrollTop,
    focusWorkRow,
});

const wordOptions = computed<FilterBarOption[]>(() => [
    {value: "all", label: t("table.wordsAll"), iconClass: "i-lucide-layers"},
    {value: "seedling", label: t("table.wordsSeedling"), iconClass: "i-lucide-sprout"},
    {value: "growing", label: t("table.wordsGrowing"), iconClass: "i-lucide-book-open"},
    {value: "long", label: t("table.wordsLong"), iconClass: "i-lucide-library"},
]);

const statusOptions = computed<SelectOption[]>(() => [
    {value: "", label: t("table.statusAll")},
    {value: "ongoing", label: t("table.statusOngoing")},
    {value: "completed", label: t("table.statusCompleted")},
    {value: "hiatus", label: t("table.statusHiatus")},
]);

const updatedOptions = computed<SelectOption[]>(() => [
    {value: "0", label: t("table.updatedAny")},
    {value: "7", label: t("table.updatedWithin", {days: 7})},
    {value: "14", label: t("table.updatedWithin", {days: 14})},
]);

/** 输入标签时的候选：当前页作品身上的标签。 */
const tagSuggestions = computed(() => [...new Set(rows.value.flatMap((row) => row.tags))]);

/**
 * 每个生效的筛选条件一枚可移除的标签：窄屏上藏起控件的条件、组合词点出来的条件、保存筛选带出来的条件都看得见。
 */
const activeFilterChips = computed(() => {
    const filter = props.controller.filter;
    const update = (patch: Parameters<RadarDashboardController["updateFilter"]>[0]) => () => void props.controller.updateFilter(patch);
    const chips: Array<{readonly key: string; readonly label: string; readonly remove: () => void}> = [];
    const add = (key: string, label: string, remove: () => void): void => void chips.push({key, label, remove});
    if (filter.watchlistOnly) add("watchlist", t("table.chipWatchlist"), update({watchlistOnly: false}));
    if (filter.wordSegment !== "all") {
        add("words", wordOptions.value.find((o) => o.value === filter.wordSegment)!.label ?? "", update({wordSegment: "all"}));
    }
    if (filter.serialStatus !== "") {
        add("status", statusOptions.value.find((o) => o.value === filter.serialStatus)!.label ?? "", update({serialStatus: ""}));
    }
    if (filter.updatedWithinDays !== 0) add("updated", t("table.updatedWithin", {days: filter.updatedWithinDays}), update({updatedWithinDays: 0}));
    if (filter.onlyWithSampledChapters) add("sampled", t("table.onlySampled"), update({onlyWithSampledChapters: false}));
    if (filter.onlyNewEntries) add("new", t("table.chipNewEntries"), update({onlyNewEntries: false}));
    if (filter.onlyComparable) add("comparable", t("table.chipComparable"), update({onlyComparable: false}));
    if (filter.mainCategory !== "") add("category", filter.mainCategory, update({mainCategory: ""}));
    for (const tag of filter.tagsAll) add(`tag:${tag}`, `#${tag}`, update({tagsAll: filter.tagsAll.filter((x) => x !== tag)}));
    for (const tag of filter.tagsExclude) {
        add(`not:${tag}`, t("table.chipExcluded", {tag}), update({tagsExclude: filter.tagsExclude.filter((x) => x !== tag)}));
    }
    if (filter.keyword.trim() !== "") add("keyword", t("table.chipKeyword", {keyword: filter.keyword.trim()}), update({keyword: ""}));
    return chips;
});

const literal = computed(() => props.controller.overviewData.value?.literalSnapshot ?? null);
const rows = computed(() => props.controller.worksPage.value?.rows ?? []);
const totalMatched = computed(() => props.controller.worksPage.value?.totalMatched ?? 0);
const trendAvailable = computed(() => props.controller.worksPage.value?.trendAvailable ?? false);
const isMergedOverview = computed(() => props.controller.overviewData.value?.sliceContext.isMergedOverview ?? true);

const compareSelectedSet = computed(() => new Set(props.controller.compareSelection.value.map((r) => r.workUid)));

function metricHeaderOf(desc: MetricDescriptor): {readonly label: string; readonly unit: string} {
    return resolveMetricLabel(desc.key, props.controller.metrics.value, literal.value, props.controller.locale.value);
}

function cellMetricValueOf(row: BoardWorkRowView, desc: MetricDescriptor): string {
    const raw = row.visibleMetrics[desc.key]
        ?? (row.primaryMetricKey === desc.key ? row.primaryMetricValue : null);
    return formatMetricValue(raw, desc, {
        locale: props.controller.locale.value,
        literalSnapshot: literal.value,
        metricKey: desc.key,
        dash: t("table.missingMetricDash"),
    });
}

function hasSeparatedLastValidHeat(row: BoardWorkRowView, desc: MetricDescriptor): boolean {
    const raw = row.visibleMetrics[desc.key]
        ?? (row.primaryMetricKey === desc.key ? row.primaryMetricValue : null);
    return (
        (raw === null || raw === undefined)
        && row.primaryMetricKey === desc.key
        && row.lastKnownMetricDate !== null
        && row.lastKnownMetricValue !== null
    );
}

function formatLastValidHeat(row: BoardWorkRowView, desc: MetricDescriptor): string {
    const val = formatMetricValue(row.lastKnownMetricValue, desc, {
        locale: props.controller.locale.value,
        literalSnapshot: literal.value,
        metricKey: desc.key,
    });
    return t("table.lastValidMetric", {
        date: formatShortMonthDay(row.lastKnownMetricDate),
        value: val,
    });
}

function serialStatusText(status: SerialStatus): string {
    if (status === "ongoing") return t("table.statusOngoing");
    if (status === "completed") return t("table.statusCompleted");
    if (status === "hiatus") return t("table.statusHiatus");
    return "";
}

function deltaDisplayOf(row: BoardWorkRowView): {readonly text: string; readonly tone: "up" | "down" | "neutral" | "reset"} {
    if (row.periodResetCrossed) {
        const resetLabel = row.periodResetKind === "weekly"
            ? t("table.periodResetWeeklyBadge")
            : t("table.periodResetBadge");
        const rk = row.rankDelta !== null && row.rankDelta !== 0
            ? (row.rankDelta > 0 ? ` ▲${row.rankDelta}` : ` ▼${Math.abs(row.rankDelta)}`)
            : "";
        return {text: `${resetLabel}${rk}`, tone: "reset"};
    }
    if (row.rankDelta !== null && row.rankDelta !== 0) {
        return row.rankDelta > 0
            ? {text: `▲${row.rankDelta}`, tone: "up"}
            : {text: `▼${Math.abs(row.rankDelta)}`, tone: "down"};
    }
    if (row.metricDeltaPct !== null && Number.isFinite(row.metricDeltaPct)) {
        const pct = row.metricDeltaPct;
        if (Math.abs(pct) >= 0.1) {
            const sign = pct > 0 ? "+" : "";
            return {
                text: `${sign}${pct.toFixed(1).replace(/\.0$/u, "")}%`,
                tone: pct > 0 ? "up" : "down",
            };
        }
    }
    return {text: "—", tone: "neutral"};
}

function daysBetweenDates(a: string, b: string): number {
    const msA = Date.parse(`${a}T00:00:00Z`);
    const msB = Date.parse(`${b}T00:00:00Z`);
    if (Number.isNaN(msA) || Number.isNaN(msB)) return 1;
    return Math.round((msB - msA) / 86_400_000);
}

/** 56×18 行内迷你走势线 SVG 路径：rank 轴 `#1` 在顶，metric 轴大值在顶；缺失值或跨 >1 日断口立即以 `M` 断开。 */
function buildSparklinePath(points: readonly InlineSparklinePoint[], axis: "rank" | "metric"): string | null {
    if (points.length < 2) return null;
    const rawValues = points.map((pt) => (axis === "rank" ? pt.rankPos : pt.metricValue));
    const numericVals = rawValues.filter((v): v is number => v !== null && Number.isFinite(v));
    if (numericVals.length < 2) return null;

    let minV = Number.POSITIVE_INFINITY;
    let maxV = Number.NEGATIVE_INFINITY;
    for (const v of numericVals) {
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
    }
    const span = maxV - minV;
    const W = 56;
    const H = 16;
    const pad = 2;

    const firstMs = Date.parse(`${points[0]!.date}T00:00:00Z`);
    const lastMs = Date.parse(`${points[points.length - 1]!.date}T00:00:00Z`);
    const useTimeAxis = !Number.isNaN(firstMs) && !Number.isNaN(lastMs) && lastMs > firstMs;
    const totalIdx = Math.max(1, points.length - 1);

    const runs: Array<Array<{readonly x: number; readonly y: number}>> = [];
    let currentRun: Array<{readonly x: number; readonly y: number}> = [];
    let prevDate: string | null = null;

    points.forEach((pt, idx) => {
        const val = rawValues[idx] ?? null;
        if (val === null || !Number.isFinite(val)) {
            if (currentRun.length > 0) {
                runs.push(currentRun);
                currentRun = [];
            }
            prevDate = null;
            return;
        }
        const ptMs = Date.parse(`${pt.date}T00:00:00Z`);
        const ratioX = useTimeAxis && !Number.isNaN(ptMs)
            ? (ptMs - firstMs) / (lastMs - firstMs)
            : idx / totalIdx;
        const x = Number((pad + Math.min(1, Math.max(0, ratioX)) * (W - pad * 2)).toFixed(1));
        let norm = span === 0 ? 0.5 : (val - minV) / span;
        // 名次越小越靠顶（#1 在顶），热度越大越靠顶
        if (axis === "rank") norm = 1 - norm;
        const y = Number((H - pad - norm * (H - pad * 2)).toFixed(1));

        if (prevDate !== null && daysBetweenDates(prevDate, pt.date) > 1) {
            if (currentRun.length > 0) {
                runs.push(currentRun);
            }
            currentRun = [{x, y}];
        } else {
            currentRun.push({x, y});
        }
        prevDate = pt.date;
    });
    if (currentRun.length > 0) {
        runs.push(currentRun);
    }
    if (runs.length === 0) return null;

    return runs
        .map((run) => {
            if (run.length === 1) {
                const p = run[0]!;
                return `M ${p.x} ${p.y} L ${p.x} ${p.y}`;
            }
            return run.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
        })
        .join(" ");
}

const visibleColumns = computed(() =>
    props.controller.visibleMetricDescriptors.value.map((desc) => {
        const header = metricHeaderOf(desc);
        return {
            desc,
            label: header.label,
            unit: header.unit,
            sortable: isMetricSortable(desc),
        };
    }),
);

const rowViewModels = computed(() => {
    const cols = visibleColumns.value;
    const loc = props.controller.locale.value;
    const dash = t("table.missingMetricDash");
    const bds = props.controller.boards.value;
    const lit = literal.value;

    return rows.value.map((row) => {
        const boardBadge = row.boardLabel
            ?? (row.boardId !== null ? resolveBoardDisplayName(row.boardId, bds, lit, loc) : null)
            ?? t("table.mergedRankMark");
        const delta = deltaDisplayOf(row);
        const sparkPath = trendAvailable.value ? buildSparklinePath(row.sparkline, row.sparklineAxis) : null;
        const sparkAxisTitle = row.sparklineAxis === "rank"
            ? t("table.sparkAxisRank")
            : t("table.sparkAxisMetric");
        const cells = cols.map((col) => {
            const separated = hasSeparatedLastValidHeat(row, col.desc);
            const valueText = separated ? dash : cellMetricValueOf(row, col.desc);
            return {
                key: col.desc.key,
                separated,
                valueText,
                isMissing: valueText === dash,
                lastValidText: separated ? formatLastValidHeat(row, col.desc) : "",
            };
        });
        return {
            row,
            boardBadge,
            wordsText: formatWordCount(row.wordCount, loc, dash),
            serialText: serialStatusText(row.serialStatus),
            dailyWordsText: row.dailyWordsAvg && row.dailyWordsAvg > 0
                ? t("table.dailyWords", {words: Math.round(row.dailyWordsAvg).toLocaleString("en-US")})
                : "",
            delta,
            sparkPath,
            sparkAxisTitle,
            cells,
        };
    });
});

const sparkAxisCaption = computed(() => {
    const axes = new Set(
        rowViewModels.value
            .filter((vm) => vm.sparkPath !== null)
            .map((vm) => vm.row.sparklineAxis),
    );
    if (axes.size === 0) return "";
    if (axes.size > 1) return t("table.sparkAxisMixed");
    return axes.has("rank") ? t("table.sparkAxisRank") : t("table.sparkAxisMetric");
});

async function handleSavePreset(): Promise<void> {
    const ok = await props.controller.saveCurrentFilterPreset(newPresetName.value);
    if (ok) {
        newPresetName.value = "";
    }
}
</script>

<template>
    <div class="flex min-h-0 flex-1 flex-col bg-[var(--bg-panel)]">
        <!-- 复合筛选栏 -->
        <div
            data-testid="radar-filter-bar"
            class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--divider)] bg-[var(--panel-surface)] px-3.5 py-2 select-none"
        >
            <div class="flex flex-wrap items-center gap-1.5">
                <!-- 首项固定：★ 盯盘池 (N) -->
                <button
                    type="button"
                    data-testid="radar-watchlist-toggle"
                    :aria-pressed="controller.filter.watchlistOnly"
                    class="nb-focus-ring inline-flex h-[var(--control-h-sm)] items-center gap-1 rounded-[var(--radius-button-sm)] border px-2.5 text-[length:var(--text-xs)] font-medium tabular-nums"
                    :class="controller.filter.watchlistOnly
                        ? 'border-[var(--border-accent)] bg-[var(--accent-bg)] text-[var(--accent-text)]'
                        : 'border-[var(--control-outline)] bg-[var(--control-surface)] text-[var(--text-secondary)] hover:text-[var(--text-main)]'"
                    style="transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);"
                    @click="controller.updateFilter({watchlistOnly: !controller.filter.watchlistOnly})"
                >
                    <span>{{ t("table.watchlistToggle", {count: controller.overviewData.value?.watchlistCount ?? 0}) }}</span>
                </button>

                <!-- 已保存筛选预设菜单 -->
                <Popover
                    v-model:open="savedFilterPopoverOpen"
                    align="start"
                    :title="t('table.savedFilters')"
                    content-class="w-[280px]"
                >
                    <template #trigger>
                        <Button size="sm" variant="secondary" icon-class="i-lucide-bookmark" data-testid="radar-saved-filters-btn">
                            {{ t("table.savedFilters") }}
                        </Button>
                    </template>
                    <div class="flex flex-col gap-2.5 px-3.5 py-3 text-[length:var(--text-xs)]">
                        <div class="flex items-center gap-1.5">
                            <Input
                                v-model="newPresetName"
                                size="sm"
                                :placeholder="t('table.saveFilterPromptPlaceholder')"
                                data-testid="radar-save-filter-input"
                                @keydown.enter="handleSavePreset"
                            />
                            <Button
                                size="sm"
                                variant="primary"
                                :disabled="newPresetName.trim() === ''"
                                data-testid="radar-save-filter-confirm"
                                @click="handleSavePreset"
                            >
                                {{ t("table.saveFilterConfirm") }}
                            </Button>
                        </div>

                        <div
                            v-if="(controller.overviewData.value?.savedFilters.length ?? 0) > 0"
                            class="flex max-h-[180px] flex-col gap-1 overflow-y-auto border-t border-[var(--divider)] pt-2 nb-ui-scrollbar-thin"
                        >
                            <div
                                v-for="preset in controller.overviewData.value?.savedFilters"
                                :key="preset.filterId"
                                class="flex items-center justify-between gap-1 rounded-[var(--radius-inline)] px-2 py-1 hover:bg-[var(--bg-hover)]"
                            >
                                <button
                                    type="button"
                                    class="nb-focus-ring flex-1 truncate text-left text-[var(--text-main)]"
                                    @click="savedFilterPopoverOpen = false; controller.applySavedFilter(preset)"
                                >
                                    {{ preset.name }}
                                </button>
                                <IconButton
                                    size="xs"
                                    variant="danger"
                                    icon-class="i-lucide-trash-2"
                                    :aria-label="t('table.deleteFilter')"
                                    @click="controller.removeSavedFilter(preset.filterId)"
                                />
                            </div>
                        </div>
                        <p v-else class="text-[var(--text-muted)]">
                            {{ t("table.noSavedFilters") }}
                        </p>
                    </div>
                </Popover>

                <!-- 字数单行浮纸筛选 -->
                <div
                    v-if="!compact"
                    class="min-w-0 max-w-full shrink-0"
                    :class="controller.locale.value.startsWith('en') ? 'w-[444px]' : 'w-[412px]'"
                >
                    <FilterBar
                        size="sm"
                        :model-value="controller.filter.wordSegment"
                        :options="wordOptions"
                        :aria-label="t('table.wordsAll')"
                        data-testid="radar-word-filter"
                        @update:model-value="(val) => controller.updateFilter({wordSegment: val as WordSegmentKey})"
                    />
                </div>

                <!-- 连载状态 -->
                <div class="w-[112px] shrink-0">
                    <Select
                        size="sm"
                        :model-value="controller.filter.serialStatus"
                        :options="statusOptions"
                        @update:model-value="(val) => controller.updateFilter({serialStatus: val as '' | SerialStatus})"
                    />
                </div>

                <!-- 仅看已采样章 -->
                <Switch
                    v-if="!compact"
                    size="sm"
                    :model-value="controller.filter.onlyWithSampledChapters"
                    :label="t('table.onlySampled')"
                    label-tone="secondary"
                    @update:model-value="(val) => controller.updateFilter({onlyWithSampledChapters: val})"
                />

                <!-- 更新时间 -->
                <div class="w-[132px] shrink-0">
                    <Select
                        size="sm"
                        :model-value="String(controller.filter.updatedWithinDays)"
                        :options="updatedOptions"
                        data-testid="radar-filter-updated"
                        @update:model-value="(val) => controller.updateFilter({updatedWithinDays: Number(val) as 0 | 7 | 14})"
                    />
                </div>

                <!-- 标签包含与排除 -->
                <Popover :title="t('table.tagFilterTitle')" content-class="w-[280px] max-w-[calc(100vw-24px)]">
                    <template #trigger>
                        <Button size="sm" variant="secondary" icon-class="i-lucide-tags" data-testid="radar-filter-tags-btn">
                            {{ t("table.tagFilter") }}
                        </Button>
                    </template>
                    <div class="flex flex-col gap-2 px-4 py-3 text-[length:var(--text-xs)]">
                        <span class="text-[var(--text-secondary)]">{{ t("table.tagsInclude") }}</span>
                        <TagInput
                            size="sm"
                            :model-value="controller.filter.tagsAll"
                            :suggestions="tagSuggestions"
                            :aria-label="t('table.tagsInclude')"
                            data-testid="radar-filter-tags-include"
                            @update:model-value="(val) => controller.updateFilter({tagsAll: val})"
                        />
                        <span class="text-[var(--text-secondary)]">{{ t("table.tagsExclude") }}</span>
                        <TagInput
                            size="sm"
                            :model-value="controller.filter.tagsExclude"
                            :suggestions="tagSuggestions"
                            :aria-label="t('table.tagsExclude')"
                            data-testid="radar-filter-tags-exclude"
                            @update:model-value="(val) => controller.updateFilter({tagsExclude: val})"
                        />
                    </div>
                </Popover>
            </div>

            <TransitionGroup
                v-if="activeFilterChips.length > 0"
                tag="div"
                name="radar-chip"
                class="flex flex-wrap items-center gap-1.5"
                data-testid="radar-active-filters"
            >
                <button
                    v-for="chip in activeFilterChips"
                    :key="chip.key"
                    type="button"
                    :data-filter-chip="chip.key"
                    class="nb-focus-ring inline-flex h-6 items-center gap-1 rounded-[var(--radius-tag)] bg-[var(--accent-bg)] px-2 text-[length:var(--text-xs)] text-[var(--accent-text)]"
                    :aria-label="t('table.removeFilter', {name: chip.label})"
                    @click="chip.remove()"
                >
                    <span>{{ chip.label }}</span>
                    <span class="i-lucide-x h-3 w-3" aria-hidden="true" />
                </button>
            </TransitionGroup>

            <div class="flex flex-wrap items-center gap-1.5">
                <div class="w-[184px] max-w-full">
                    <Input
                        size="sm"
                        clearable
                        icon-class="i-lucide-search"
                        :model-value="controller.filter.keyword"
                        :placeholder="t('table.searchPlaceholder')"
                        data-testid="radar-search-input"
                        @update:model-value="(val) => controller.updateFilter({keyword: val})"
                    />
                </div>

                <span class="text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]" data-testid="radar-matched-count">
                    {{ t("table.matchedCount", {count: totalMatched}) }}
                </span>

                <Button
                    v-if="controller.hasActiveTableFilters.value"
                    size="xs"
                    variant="ghost"
                    data-testid="radar-clear-filters-btn"
                    @click="controller.clearAllFilters()"
                >
                    {{ t("table.clearFilters") }}
                </Button>

                <!-- 动态指标列显示 (+N) 浮层 -->
                <Popover
                    v-if="!compact && controller.metrics.value.length > 0"
                    v-model:open="columnPickerOpen"
                    align="end"
                    :title="t('table.columnPickerTitle')"
                    content-class="w-[264px]"
                >
                    <template #trigger>
                        <Button
                            size="sm"
                            variant="subtle"
                            icon-class="i-lucide-columns-3"
                            data-testid="radar-column-picker-btn"
                        >
                            {{
                                controller.hiddenMetricCount.value > 0
                                    ? t("table.columnPicker", {hidden: controller.hiddenMetricCount.value})
                                    : t("table.columnPickerAllShown")
                            }}
                        </Button>
                    </template>
                    <div class="flex max-h-[280px] flex-col gap-1.5 overflow-y-auto px-3.5 py-3 nb-ui-scrollbar-thin">
                        <Checkbox
                            v-for="m in controller.metrics.value"
                            :key="m.key"
                            size="sm"
                            :model-value="controller.visibleMetricKeys.value.includes(m.key)"
                            :label="`${metricHeaderOf(m).label}${metricHeaderOf(m).unit ? ` (${metricHeaderOf(m).unit})` : ''}`"
                            @update:model-value="() => controller.toggleVisibleMetricColumn(m.key)"
                        />
                    </div>
                </Popover>
            </div>
        </div>

        <!-- 主列表滚动区（唯一滚动容器） -->
        <div
            ref="scrollContainerRef"
            data-testid="radar-works-scroll"
            class="min-h-0 flex-1 overflow-y-auto nb-ui-scrollbar-stable nb-ui-scrollbar-thin"
        >
            <!-- 筛选无结果空态 -->
            <div
                v-if="rows.length === 0 && !controller.pageLoading.value"
                data-testid="radar-table-empty-filtered"
                class="flex h-full min-h-[200px] flex-col items-center justify-center gap-3 px-6 py-10 text-center select-none"
            >
                <p class="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                    {{ t("table.emptyFilteredTitle") }}
                </p>
                <Button
                    v-if="controller.hasActiveTableFilters.value"
                    size="sm"
                    variant="secondary"
                    @click="controller.clearAllFilters()"
                >
                    {{ t("table.emptyFilteredAction") }}
                </Button>
            </div>

            <!-- < 640px 窄容器零横向溢出双行紧凑目录 -->
            <div v-else-if="compact" class="divide-y divide-[var(--divider)]">
                <div
                    v-for="vm in rowViewModels"
                    :key="vm.row.workUid"
                    :data-testid="`radar-work-card-${vm.row.workUid}`"
                    class="flex items-start gap-2.5 px-3 py-2.5"
                    :class="controller.selectedWorkUid.value === vm.row.workUid ? 'bg-[var(--accent-bg)]' : 'hover:bg-[var(--bg-hover)]'"
                >
                    <div class="flex shrink-0 flex-col items-center gap-1 pt-0.5">
                        <template v-if="vm.row.rankPos !== null && !isMergedOverview">
                            <span class="text-[length:var(--text-xs)] font-semibold tabular-nums text-[var(--text-muted)]">
                                #{{ vm.row.rankPos }}
                            </span>
                        </template>
                        <template v-else-if="vm.row.rankPos !== null && isMergedOverview">
                            <div class="flex flex-col items-center leading-tight">
                                <span
                                    class="max-w-[54px] truncate rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-1 text-[length:var(--text-2xs)] text-[var(--text-muted)]"
                                    :title="vm.boardBadge"
                                >
                                    {{ vm.boardBadge }}
                                </span>
                                <span class="text-[length:var(--text-2xs)] font-semibold tabular-nums text-[var(--text-secondary)]">
                                    #{{ vm.row.rankPos }}
                                </span>
                            </div>
                        </template>
                        <template v-else>
                            <span class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                                {{ isMergedOverview ? t("table.mergedRankMark") : t("table.missingMetricDash") }}
                            </span>
                        </template>
                        <button
                            type="button"
                            :aria-label="vm.row.isStarred ? t('table.starRemove') : t('table.starAdd')"
                            class="nb-focus-ring inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-inline)]"
                            :class="vm.row.isStarred ? 'text-[var(--status-warning)]' : 'text-[var(--text-muted)]'"
                            @click.stop="controller.toggleWorkStar(vm.row.workUid, !vm.row.isStarred)"
                        >
                            <span :class="vm.row.isStarred ? 'i-lucide-star fill-current' : 'i-lucide-star'" class="h-3.5 w-3.5" />
                        </button>
                    </div>

                    <button
                        type="button"
                        :data-work-row-btn="vm.row.workUid"
                        class="nb-focus-ring flex min-w-0 flex-1 flex-col gap-1 text-left"
                        @click="controller.selectWork(vm.row.workUid)"
                    >
                        <div class="flex items-baseline justify-between gap-2">
                            <span class="truncate font-[family-name:var(--font-display)] text-[length:var(--text-sm)] font-semibold text-[var(--text-main)]">
                                {{ vm.row.title }}
                            </span>
                            <span
                                v-if="vm.cells[0]"
                                class="shrink-0 text-[length:var(--text-xs)] font-medium tabular-nums text-[var(--text-main)]"
                            >
                                {{ vm.cells[0]!.valueText }}
                            </span>
                        </div>
                        <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[length:var(--text-2xs)] text-[var(--text-secondary)]">
                            <span>{{ vm.row.author }}</span>
                            <span v-if="vm.row.mainCategory">· {{ vm.row.mainCategory }}</span>
                            <span class="tabular-nums">· {{ vm.wordsText }}</span>
                            <span
                                v-if="trendAvailable && vm.delta.text !== '—'"
                                class="tabular-nums"
                                :class="{
                                    'text-[var(--status-success)]': vm.delta.tone === 'up',
                                    'text-[var(--text-muted)]': vm.delta.tone !== 'up',
                                }"
                            >
                                · {{ vm.delta.text }}
                            </span>
                        </div>
                    </button>
                </div>
            </div>

            <!-- 桌面声明驱动数据表 -->
            <table v-else class="w-full border-collapse text-left text-[length:var(--text-xs)]" data-testid="radar-works-table">
                <thead class="sticky top-0 z-10 bg-[var(--panel-surface)] text-[length:var(--text-2xs)] text-[var(--text-muted)] shadow-[0_1px_0_var(--divider)] select-none">
                    <tr>
                        <th class="w-9 px-2.5 py-2 text-center font-medium">
                            <span class="sr-only">{{ t("table.compareCheck") }}</span>
                        </th>
                        <th :class="isMergedOverview ? 'w-24' : 'w-14'" class="px-2 py-2 font-medium">
                            <button
                                type="button"
                                class="nb-focus-ring inline-flex items-center gap-0.5 hover:text-[var(--text-main)]"
                                @click="controller.toggleSort('rankPos')"
                            >
                                <span>{{ t("table.colRank") }}</span>
                                <span
                                    v-if="controller.filter.sortField === 'rankPos'"
                                    :class="controller.filter.sortDir === 'asc' ? 'i-lucide-arrow-up' : 'i-lucide-arrow-down'"
                                    class="h-3 w-3"
                                />
                            </button>
                        </th>
                        <th class="min-w-[220px] px-2.5 py-2 font-medium">
                            {{ t("table.colWork") }}
                        </th>
                        <th class="w-[116px] px-2.5 py-2 text-right font-medium">
                            <button
                                type="button"
                                class="nb-focus-ring inline-flex items-center justify-end gap-0.5 hover:text-[var(--text-main)]"
                                @click="controller.toggleSort('wordCount')"
                            >
                                <span>{{ t("table.colWordsStatus") }}</span>
                                <span
                                    v-if="controller.filter.sortField === 'wordCount'"
                                    :class="controller.filter.sortDir === 'asc' ? 'i-lucide-arrow-up' : 'i-lucide-arrow-down'"
                                    class="h-3 w-3"
                                />
                            </button>
                        </th>
                        <!-- 合并「周期涨跌 + 56px 行内迷你走势线」单列（Day-1 无对比基线时自动隐藏，绝不画 0% 假涨跌） -->
                        <th v-if="trendAvailable" class="w-[104px] px-2.5 py-2 text-right font-medium" data-testid="radar-col-trend-spark">
                            <div class="flex flex-col items-end leading-tight">
                                <span>{{ t("table.colTrendSpark") }}</span>
                                <span v-if="sparkAxisCaption" class="text-[10px] font-normal text-[var(--text-muted)]">
                                    {{ sparkAxisCaption }}
                                </span>
                            </div>
                        </th>
                        <!-- 100% MetricDescriptor 声明驱动指标列（含 derivedRatio 安全派生列） -->
                        <th
                            v-for="col in visibleColumns"
                            :key="col.desc.key"
                            :data-testid="`radar-col-metric-${col.desc.key}`"
                            class="w-[112px] px-2.5 py-2 text-right font-medium"
                        >
                            <button
                                v-if="col.sortable"
                                type="button"
                                class="nb-focus-ring inline-flex flex-col items-end leading-tight hover:text-[var(--text-main)]"
                                @click="controller.toggleSort(col.desc.key)"
                            >
                                <span class="inline-flex items-center gap-0.5">
                                    <span>{{ col.label }}</span>
                                    <span
                                        v-if="controller.filter.sortField === col.desc.key"
                                        :class="controller.filter.sortDir === 'asc' ? 'i-lucide-arrow-up' : 'i-lucide-arrow-down'"
                                        class="h-3 w-3"
                                    />
                                </span>
                                <span v-if="col.unit" class="text-[10px] font-normal text-[var(--text-muted)]">
                                    {{ col.unit }}
                                </span>
                            </button>
                            <div v-else class="flex flex-col items-end leading-tight">
                                <span>{{ col.label }}</span>
                                <span v-if="col.unit" class="text-[10px] font-normal text-[var(--text-muted)]">
                                    {{ col.unit }}
                                </span>
                            </div>
                        </th>
                    </tr>
                </thead>

                <tbody class="divide-y divide-[var(--divider)]">
                    <tr
                        v-for="vm in rowViewModels"
                        :key="vm.row.workUid"
                        :data-testid="`radar-work-row-${vm.row.workUid}`"
                        class="group cursor-pointer"
                        :class="controller.selectedWorkUid.value === vm.row.workUid
                            ? 'bg-[var(--accent-bg)]'
                            : 'hover:bg-[var(--bg-hover)]'"
                        style="transition: background-color var(--motion-fast) var(--ease-layout);"
                        @click="controller.selectWork(vm.row.workUid)"
                    >
                        <!-- 勾选并排对照 -->
                        <td class="px-2.5 py-2 text-center" @click.stop>
                            <Checkbox
                                size="sm"
                                :model-value="compareSelectedSet.has(vm.row.workUid)"
                                :aria-label="t('table.compareCheck')"
                                :data-testid="`radar-compare-check-${vm.row.workUid}`"
                                @update:model-value="() => controller.toggleCompareWork(vm.row)"
                            />
                        </td>

                        <!-- 名次（多榜合并总览必须带来源子榜标识，绝不渲染无来源裸 #1） -->
                        <td class="px-2 py-2 align-middle tabular-nums select-none" :data-testid="`radar-rank-cell-${vm.row.workUid}`">
                            <span
                                v-if="!isMergedOverview && vm.row.rankPos !== null"
                                class="font-semibold"
                                :class="vm.row.rankPos <= 3 ? 'text-[var(--accent-text)]' : 'text-[var(--text-secondary)]'"
                            >
                                #{{ vm.row.rankPos }}
                            </span>
                            <div
                                v-else-if="isMergedOverview && vm.row.rankPos !== null"
                                class="flex flex-col items-start gap-0.5 leading-tight"
                            >
                                <span
                                    class="max-w-[82px] truncate rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-1 py-0.5 text-[length:var(--text-2xs)] text-[var(--text-muted)]"
                                    :title="vm.boardBadge"
                                >
                                    {{ vm.boardBadge }}
                                </span>
                                <span
                                    class="text-[length:var(--text-xs)] font-semibold"
                                    :class="vm.row.rankPos <= 3 ? 'text-[var(--accent-text)]' : 'text-[var(--text-secondary)]'"
                                >
                                    #{{ vm.row.rankPos }}
                                </span>
                            </div>
                            <span
                                v-else
                                class="rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[length:var(--text-2xs)] text-[var(--text-muted)]"
                            >
                                {{ isMergedOverview ? t("table.mergedRankMark") : t("table.missingMetricDash") }}
                            </span>
                        </td>

                        <!-- 星标 + 宋体书名 + 曾用名 + 分类/标签/盯盘跨日状态 -->
                        <td class="px-2.5 py-2 align-middle">
                            <div class="flex items-start gap-1.5">
                                <button
                                    type="button"
                                    :data-testid="`radar-star-btn-${vm.row.workUid}`"
                                    :aria-label="vm.row.isStarred ? t('table.starRemove') : t('table.starAdd')"
                                    :aria-pressed="vm.row.isStarred"
                                    class="nb-focus-ring mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-inline)] hover:bg-[var(--bg-subtle)]"
                                    :class="vm.row.isStarred ? 'text-[var(--status-warning)]' : 'text-[var(--text-muted)]'"
                                    @click.stop="controller.toggleWorkStar(vm.row.workUid, !vm.row.isStarred)"
                                >
                                    <span class="h-3.5 w-3.5" :class="vm.row.isStarred ? 'i-lucide-star fill-current' : 'i-lucide-star'" />
                                </button>

                                <div class="min-w-0 flex-1">
                                    <div class="flex flex-wrap items-center gap-1.5">
                                        <button
                                            type="button"
                                            :data-work-row-btn="vm.row.workUid"
                                            class="nb-focus-ring max-w-[260px] truncate text-left font-[family-name:var(--font-display)] text-[length:var(--text-sm)] font-semibold text-[var(--text-main)] hover:text-[var(--accent-text)]"
                                            @click.stop="controller.selectWork(vm.row.workUid)"
                                        >
                                            {{ vm.row.title }}
                                        </button>

                                        <Tooltip
                                            v-if="distinctFormerTitles(vm.row.formerTitles, [vm.row.title]).length > 0"
                                            :text="t('table.formerTitleBadge', {titles: distinctFormerTitles(vm.row.formerTitles, [vm.row.title]).join(' / ')})"
                                        >
                                            <span
                                                data-testid="radar-former-title-badge"
                                                class="rounded-[var(--radius-inline)] border border-[var(--border-color)] bg-[var(--bg-subtle)] px-1 text-[length:var(--text-2xs)] text-[var(--text-secondary)]"
                                            >
                                                {{ t("table.formerTitleBadge", {titles: distinctFormerTitles(vm.row.formerTitles, [vm.row.title])[0]!}) }}
                                            </span>
                                        </Tooltip>

                                        <span
                                            v-if="vm.row.watchlistStatusBadge"
                                            data-testid="radar-watchlist-status-badge"
                                            class="rounded-[var(--radius-inline)] bg-[var(--status-warning-bg)] px-1.5 py-0.5 text-[length:var(--text-2xs)] text-[var(--status-warning)]"
                                        >
                                            {{ vm.row.watchlistStatusBadge }}
                                        </span>

                                        <span
                                            v-if="vm.row.sampledChapterCount > 0"
                                            class="rounded-[var(--radius-inline)] bg-[var(--status-info-bg)] px-1.5 py-0.5 text-[length:var(--text-2xs)] tabular-nums text-[var(--status-info)]"
                                        >
                                            {{ t("table.sampledChaptersBadge", {count: vm.row.sampledChapterCount}) }}
                                        </span>
                                    </div>

                                    <div class="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[length:var(--text-2xs)] text-[var(--text-secondary)]">
                                        <span class="truncate">{{ vm.row.author }}</span>
                                        <span v-if="vm.row.authorTier" class="text-[var(--text-muted)]">({{ vm.row.authorTier }})</span>
                                        <span v-if="vm.row.mainCategory" class="text-[var(--text-muted)]">· {{ vm.row.mainCategory }}</span>
                                        <span
                                            v-for="tag in vm.row.tags.slice(0, 3)"
                                            :key="tag"
                                            class="rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-1 text-[var(--text-muted)]"
                                        >
                                            {{ tag }}
                                        </span>
                                        <span
                                            v-for="hb in vm.row.honorBadges.slice(0, 1)"
                                            :key="hb"
                                            class="rounded-[var(--radius-inline)] border border-[var(--border-accent)] px-1 text-[var(--accent-text)]"
                                        >
                                            {{ hb }}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </td>

                        <!-- 字数 · 连载节律 -->
                        <td class="px-2.5 py-2 text-right align-middle tabular-nums select-none">
                            <div class="font-medium text-[var(--text-main)]">
                                {{ vm.wordsText }}
                            </div>
                            <div class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                                <span>{{ vm.serialText }}</span>
                                <span v-if="vm.dailyWordsText">
                                    · {{ vm.dailyWordsText }}
                                </span>
                            </div>
                        </td>

                        <!-- 合并「周期涨跌 + 56px 行内迷你走势线」单列 -->
                        <td v-if="trendAvailable" class="px-2.5 py-2 text-right align-middle tabular-nums select-none">
                            <div class="flex flex-col items-end gap-0.5" :title="vm.sparkPath ? vm.sparkAxisTitle : undefined">
                                <span
                                    class="text-[length:var(--text-2xs)] font-medium"
                                    :class="{
                                        'text-[var(--status-success)]': vm.delta.tone === 'up',
                                        'text-[var(--text-secondary)]': vm.delta.tone === 'down',
                                        'text-[var(--status-warning)]': vm.delta.tone === 'reset',
                                        'text-[var(--text-muted)]': vm.delta.tone === 'neutral',
                                    }"
                                >
                                    {{ vm.delta.text }}
                                </span>
                                <svg
                                    v-if="vm.sparkPath"
                                    width="56"
                                    height="16"
                                    viewBox="0 0 56 16"
                                    class="overflow-visible"
                                    aria-hidden="true"
                                >
                                    <path
                                        :d="vm.sparkPath"
                                        fill="none"
                                        :stroke="vm.delta.tone === 'up' ? 'var(--status-success)' : 'var(--accent-main)'"
                                        stroke-width="1.5"
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                    />
                                </svg>
                            </div>
                        </td>

                        <!-- 动态声明指标列（含昨日最后有效热度严格分离展示） -->
                        <td
                            v-for="cell in vm.cells"
                            :key="cell.key"
                            class="px-2.5 py-2 text-right align-middle tabular-nums"
                        >
                            <template v-if="cell.separated">
                                <div class="font-medium text-[var(--text-muted)]">
                                    {{ t("table.missingMetricDash") }}
                                </div>
                                <div
                                    data-testid="radar-separated-yesterday-heat"
                                    class="text-[length:var(--text-2xs)] text-[var(--status-warning)]"
                                >
                                    {{ cell.lastValidText }}
                                </div>
                            </template>
                            <template v-else>
                                <span
                                    class="font-medium"
                                    :class="cell.isMissing ? 'text-[var(--text-muted)]' : 'text-[var(--text-main)]'"
                                    :title="cell.isMissing ? t('table.missingMetricReason') : undefined"
                                >
                                    {{ cell.valueText }}
                                </span>
                            </template>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>

        <!-- 黄金三章并排对照勾选条 + 跨站警告 -->
        <div
            v-if="controller.compareSelection.value.length > 0 || controller.compareCrossPlatformWarning.value"
            data-testid="radar-compare-action-bar"
            class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border-accent)] bg-[var(--accent-bg)] px-3.5 py-1.5 text-[length:var(--text-xs)] select-none"
        >
            <div class="flex flex-wrap items-center gap-2">
                <span class="font-medium tabular-nums text-[var(--text-main)]">
                    {{ t("table.compareBarCount", {count: controller.compareSelection.value.length}) }}
                </span>
                <span
                    v-for="item in controller.compareSelection.value"
                    :key="item.workUid"
                    class="max-w-[132px] truncate rounded-[var(--radius-tag)] bg-[var(--bg-panel)] px-2 py-0.5 font-[family-name:var(--font-display)] text-[var(--text-main)]"
                >
                    {{ item.title }}
                </span>
                <span
                    v-if="controller.compareCrossPlatformWarning.value"
                    role="alert"
                    class="text-[var(--status-danger)]"
                >
                    {{ t("table.compareCrossPlatformWarn") }}
                </span>
            </div>
            <div class="flex items-center gap-1.5">
                <Button
                    size="xs"
                    variant="ghost"
                    @click="controller.clearCompareSelection()"
                >
                    {{ t("table.compareBarClear") }}
                </Button>
                <Button
                    size="xs"
                    variant="primary"
                    icon-class="i-lucide-columns-3"
                    :disabled="controller.compareSelection.value.length < 2 || controller.compareSelection.value.length > 4"
                    data-testid="radar-open-triptych-btn"
                    @click="controller.openTriptychDialog()"
                >
                    {{ t("table.compareBarOpen") }}
                </Button>
            </div>
        </div>

        <!-- 服务端稳定游标翻页底栏 -->
        <div class="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--divider)] bg-[var(--panel-surface)] px-3.5 py-1.5 text-[length:var(--text-xs)] select-none">
            <span class="tabular-nums text-[var(--text-muted)]">
                {{ t("table.pageIndicator", {page: controller.pageIndex.value + 1, size: controller.filter.pageSize}) }}
            </span>
            <div class="flex items-center gap-1.5">
                <Button
                    size="xs"
                    variant="secondary"
                    :disabled="controller.pageIndex.value <= 0 || controller.pageLoading.value"
                    data-testid="radar-prev-page-btn"
                    @click="controller.prevPage()"
                >
                    {{ t("table.prevPage") }}
                </Button>
                <Button
                    size="xs"
                    variant="secondary"
                    :disabled="controller.worksPage.value?.nextCursor === null || controller.pageLoading.value"
                    data-testid="radar-next-page-btn"
                    @click="controller.nextPage()"
                >
                    {{ t("table.nextPage") }}
                </Button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.radar-chip-enter-active,
.radar-chip-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.radar-chip-enter-from,
.radar-chip-leave-to {
    opacity: 0;
}
</style>
