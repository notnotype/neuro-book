<script setup lang="ts">
import {computed, ref} from "vue";

import type {BoardWorkRowView, MetricDescriptor, SerialStatus} from "@notnotype/nb-radar/contracts";
import {
    Button,
    Checkbox,
    IconButton,
    Input,
    Popover,
    Select,
    Switch,
    TagInput,
    Tooltip,
    ViewSwitch,
    type SelectOption,
    type ViewSwitchOption,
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
import {buildSparklinePath} from "./RadarWorksTable";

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

const wordOptions = computed<ViewSwitchOption[]>(() => [
    {value: "all", label: t("table.wordsAll")},
    {value: "seedling", label: t("table.wordsSeedling")},
    {value: "growing", label: t("table.wordsGrowing")},
    {value: "long", label: t("table.wordsLong")},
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

/** 收在“更多筛选”里的条件有几类在起作用。 */
const secondaryFilterCount = computed(() => {
    const {filter} = props.controller;
    return [
        filter.serialStatus !== "",
        filter.updatedWithinDays !== 0,
        filter.onlyWithSampledChapters,
        filter.tagsAll.length > 0 || filter.tagsExclude.length > 0,
    ].filter(Boolean).length;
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
    if (row.rankDelta !== null && row.rankDelta !== 0) {
        return row.rankDelta > 0
            ? {text: `▲${row.rankDelta}`, tone: "up"}
            : {text: `▼${Math.abs(row.rankDelta)}`, tone: "down"};
    }
    return {text: "—", tone: "neutral"};
}

/** 单榜名次补成两位，一列数字对得齐。 */
function rankText(rank: number): string {
    return String(rank).padStart(2, "0");
}

/** 名次下方的升降；换榜期与新入榜都不画成持平。 */
function rankMoveOf(row: BoardWorkRowView): {readonly text: string; readonly tone: "up" | "down" | "flat"} | null {
    if (!trendAvailable.value || row.periodResetCrossed || row.rankDelta === null) return null;
    if (row.rankDelta === 0) return {text: "—", tone: "flat"};
    return row.rankDelta > 0
        ? {text: `▲${row.rankDelta}`, tone: "up"}
        : {text: `▼${Math.abs(row.rankDelta)}`, tone: "down"};
}

function rowMetaText(row: BoardWorkRowView): string {
    const author = row.authorTier ? `${row.author}（${row.authorTier}）` : row.author;
    const genre = [row.mainCategory, row.subCategory].filter(Boolean).join(" / ");
    return [author, genre, row.tags.slice(0, 3).join("、")].filter(Boolean).join(" · ");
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

function ariaSortOf(field: string): "ascending" | "descending" | "none" {
    if (props.controller.filter.sortField !== field) return "none";
    return props.controller.filter.sortDir === "asc" ? "ascending" : "descending";
}

function moveClass(tone: "up" | "down" | "flat"): string {
    if (tone === "up") return "text-[var(--status-success)]";
    if (tone === "down") return "text-[var(--status-danger)]";
    return "text-[var(--text-muted)]";
}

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
            ? t("table.sparkAxisRankHint")
            : t("table.sparkAxisMetricHint");
        const cells = cols.map((col) => {
            const separated = hasSeparatedLastValidHeat(row, col.desc);
            const valueText = separated ? dash : cellMetricValueOf(row, col.desc);
            return {
                key: col.desc.key,
                separated,
                valueText,
                isMissing: valueText === dash,
                unit: col.unit,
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
            move: rankMoveOf(row),
            metaText: rowMetaText(row),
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
    if (axes.size === 0) return {label: t("table.colTrendSpark"), hint: undefined};
    if (axes.size > 1) return {label: t("table.colTrendSpark"), hint: t("table.sparkAxisMixed")};
    return axes.has("rank")
        ? {label: t("table.sparkAxisRank"), hint: t("table.sparkAxisRankHint")}
        : {label: t("table.sparkAxisMetric"), hint: t("table.sparkAxisMetricHint")};
});

async function handleSavePreset(): Promise<void> {
    const ok = await props.controller.saveCurrentFilterPreset(newPresetName.value);
    if (ok) {
        newPresetName.value = "";
    }
}
</script>

<template>
    <div class="@container flex min-h-0 flex-1 flex-col border-t border-[var(--divider)]">
        <!-- 复合筛选栏 -->
        <div
            data-testid="radar-filter-bar"
            class="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pt-2.5 pb-2 select-none @max-[640px]:px-3.5"
        >
            <div class="flex flex-wrap items-center gap-1.5">
                <!-- 首项固定：★ 盯盘池 (N) -->
                <button
                    type="button"
                    data-testid="radar-watchlist-toggle"
                    :aria-pressed="controller.filter.watchlistOnly"
                    class="nb-focus-ring inline-flex h-[var(--control-h-sm)] items-center gap-1 cursor-pointer rounded-[var(--radius-control)] border px-2.5 text-[length:var(--text-xs)] font-medium tabular-nums"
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
                        <IconButton
                            size="sm"
                            icon-class="i-lucide-bookmark"
                            :aria-label="t('table.savedFilters')"
                            :title="t('table.savedFilters')"
                            data-testid="radar-saved-filters-btn"
                        />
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

                <!-- 字数分段 -->
                <ViewSwitch
                    v-if="!compact"
                    size="sm"
                    :model-value="controller.filter.wordSegment"
                    :options="wordOptions"
                    :aria-label="t('table.wordsAll')"
                    data-testid="radar-word-filter"
                    @update:model-value="(val) => controller.updateFilter({wordSegment: val as WordSegmentKey})"
                />

                <!-- 次要条件收在一处；生效的条件在旁边逐个列出，不会藏着起作用 -->
                <Popover :title="t('table.moreFilters')" align="start" content-class="w-[300px] max-w-[calc(100vw-24px)]">
                    <template #trigger>
                        <Button size="sm" variant="subtle" icon-class="i-lucide-sliders-horizontal" data-testid="radar-more-filters-btn">
                            {{ secondaryFilterCount > 0 ? t("table.moreFiltersActive", {count: secondaryFilterCount}) : t("table.moreFilters") }}
                        </Button>
                    </template>
                    <div class="flex flex-col gap-3 px-4 py-3 text-[length:var(--text-xs)]">
                        <div class="flex items-center justify-between gap-3">
                            <span class="shrink-0 text-[var(--text-secondary)]">{{ t("table.filterStatus") }}</span>
                            <div class="w-[168px]">
                                <Select
                                    size="sm"
                                    :model-value="controller.filter.serialStatus"
                                    :options="statusOptions"
                                    :aria-label="t('table.filterStatus')"
                                    data-testid="radar-filter-status"
                                    @update:model-value="(val) => controller.updateFilter({serialStatus: val as '' | SerialStatus})"
                                />
                            </div>
                        </div>
                        <div class="flex items-center justify-between gap-3">
                            <span class="shrink-0 text-[var(--text-secondary)]">{{ t("table.filterUpdated") }}</span>
                            <div class="w-[168px]">
                                <Select
                                    size="sm"
                                    :model-value="String(controller.filter.updatedWithinDays)"
                                    :options="updatedOptions"
                                    :aria-label="t('table.filterUpdated')"
                                    data-testid="radar-filter-updated"
                                    @update:model-value="(val) => controller.updateFilter({updatedWithinDays: Number(val) as 0 | 7 | 14})"
                                />
                            </div>
                        </div>
                        <Switch
                            size="sm"
                            :model-value="controller.filter.onlyWithSampledChapters"
                            :label="t('table.onlySampled')"
                            label-tone="secondary"
                            @update:model-value="(val) => controller.updateFilter({onlyWithSampledChapters: val})"
                        />
                        <div class="flex flex-col gap-1.5">
                            <span class="text-[var(--text-secondary)]">{{ t("table.tagsInclude") }}</span>
                            <TagInput
                                size="sm"
                                :model-value="controller.filter.tagsAll"
                                :suggestions="tagSuggestions"
                                :aria-label="t('table.tagsInclude')"
                                data-testid="radar-filter-tags-include"
                                @update:model-value="(val) => controller.updateFilter({tagsAll: val})"
                            />
                        </div>
                        <div class="flex flex-col gap-1.5">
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

            <div class="ml-auto flex min-w-0 items-center gap-1.5 @max-[640px]:ml-0 @max-[640px]:grow">
                <div class="w-[184px] min-w-[96px] shrink @max-[920px]:w-[136px] @max-[640px]:grow">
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

                <span class="text-[length:var(--text-xs)] whitespace-nowrap tabular-nums text-[var(--text-muted)]" data-testid="radar-matched-count">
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
                            variant="ghost"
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
            class="min-h-0 flex-1 overflow-y-auto px-3 nb-ui-scrollbar-thin @max-[640px]:px-0"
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
                            <span class="font-[family-name:var(--font-display)] text-[length:var(--text-lg)] leading-6 font-bold tabular-nums text-[var(--text-main)]">
                                {{ rankText(vm.row.rankPos) }}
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
                            <span class="truncate font-[family-name:var(--font-display)] text-[length:var(--text-lg)] leading-6 font-semibold" :class="controller.selectedWorkUid.value === vm.row.workUid ? 'text-[var(--accent-text)]' : 'text-[var(--text-main)]'">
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
            <table v-else class="radar-table w-full table-fixed text-left text-[length:var(--text-xs)]" data-testid="radar-works-table">
                <colgroup>
                    <col class="w-[34px]" />
                    <col :class="isMergedOverview ? 'w-[92px]' : 'w-[58px]'" />
                    <col />
                    <col v-for="col in visibleColumns" :key="col.desc.key" :class="col.desc.derivedRatio ? 'w-[112px]' : visibleColumns.length > 2 ? 'w-[88px]' : 'w-[98px]'" />
                    <col class="w-[136px]" />
                    <col v-if="trendAvailable" class="w-[98px]" />
                </colgroup>
                <thead class="sticky top-0 z-10 text-[length:var(--text-xs)] text-[var(--text-secondary)] select-none">
                    <tr>
                        <th class="py-2 pl-3 font-medium">
                            <span class="sr-only">{{ t("table.compareCheck") }}</span>
                        </th>
                        <th class="px-2 py-2 font-medium" :aria-sort="ariaSortOf('rankPos')">
                            <button
                                type="button"
                                class="nb-ui-focus-ring-inset inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-inline)] hover:text-[var(--text-main)]"
                                :class="controller.filter.sortField === 'rankPos' ? 'font-semibold text-[var(--accent-text)]' : ''"
                                @click="controller.toggleSort('rankPos')"
                            >
                                <span>{{ t("table.colRank") }}</span>
                                <span
                                    class="h-3 w-3 shrink-0"
                                    :class="controller.filter.sortField === 'rankPos'
                                        ? (controller.filter.sortDir === 'asc' ? 'i-lucide-arrow-up' : 'i-lucide-arrow-down')
                                        : 'i-lucide-chevrons-up-down opacity-50'"
                                    aria-hidden="true"
                                />
                            </button>
                        </th>
                        <th class="truncate px-2 py-2 font-medium">
                            {{ t("table.colWork") }}
                        </th>
                        <!-- 指标列由 MetricDescriptor 声明驱动（含 derivedRatio 派生列）；单位写在每格第二行 -->
                        <th
                            v-for="col in visibleColumns"
                            :key="col.desc.key"
                            :data-testid="`radar-col-metric-${col.desc.key}`"
                            class="px-2 py-2 text-right font-medium"
                            :aria-sort="col.sortable ? ariaSortOf(col.desc.key) : undefined"
                        >
                            <button
                                v-if="col.sortable"
                                type="button"
                                class="nb-ui-focus-ring-inset inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-inline)] hover:text-[var(--text-main)] justify-end text-right"
                                :class="controller.filter.sortField === col.desc.key ? 'font-semibold text-[var(--accent-text)]' : ''"
                                @click="controller.toggleSort(col.desc.key)"
                            >
                                <span class="whitespace-nowrap">{{ col.label }}</span>
                                <span
                                    class="h-3 w-3 shrink-0"
                                    :class="controller.filter.sortField === col.desc.key
                                        ? (controller.filter.sortDir === 'asc' ? 'i-lucide-arrow-up' : 'i-lucide-arrow-down')
                                        : 'i-lucide-chevrons-up-down opacity-50'"
                                    aria-hidden="true"
                                />
                            </button>
                            <span v-else>{{ col.label }}</span>
                        </th>
                        <th class="px-2 py-2 text-right font-medium" :aria-sort="ariaSortOf('wordCount')">
                            <button
                                type="button"
                                class="nb-ui-focus-ring-inset inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-inline)] hover:text-[var(--text-main)] justify-end text-right"
                                :class="controller.filter.sortField === 'wordCount' ? 'font-semibold text-[var(--accent-text)]' : ''"
                                @click="controller.toggleSort('wordCount')"
                            >
                                <span>{{ t("table.colWordsStatus") }}</span>
                                <span
                                    class="h-3 w-3 shrink-0"
                                    :class="controller.filter.sortField === 'wordCount'
                                        ? (controller.filter.sortDir === 'asc' ? 'i-lucide-arrow-up' : 'i-lucide-arrow-down')
                                        : 'i-lucide-chevrons-up-down opacity-50'"
                                    aria-hidden="true"
                                />
                            </button>
                        </th>
                        <!-- 单日快照没有对比基线时整列不出现，不画 0% 假涨跌 -->
                        <th v-if="trendAvailable" class="py-2 pr-3 pl-2 text-right font-medium" data-testid="radar-col-trend-spark">
                            <span class="whitespace-nowrap" :title="sparkAxisCaption.hint">{{ sparkAxisCaption.label }}</span>
                        </th>
                    </tr>
                </thead>

                <tbody>
                    <tr
                        v-for="vm in rowViewModels"
                        :key="vm.row.workUid"
                        :data-testid="`radar-work-row-${vm.row.workUid}`"
                        :data-selected="controller.selectedWorkUid.value === vm.row.workUid || undefined"
                        class="radar-row cursor-pointer"
                        @click="controller.selectWork(vm.row.workUid)"
                    >
                        <!-- 勾选并排对照 -->
                        <td class="pl-3" @click.stop>
                            <Checkbox
                                size="sm"
                                class="align-middle"
                                :model-value="compareSelectedSet.has(vm.row.workUid)"
                                :aria-label="t('table.compareCheck')"
                                :data-testid="`radar-compare-check-${vm.row.workUid}`"
                                @update:model-value="() => controller.toggleCompareWork(vm.row)"
                            />
                        </td>

                        <!-- 名次：多榜合并时必须带来源榜名，不给没有出处的名次 -->
                        <td class="px-2 tabular-nums select-none" :data-testid="`radar-rank-cell-${vm.row.workUid}`">
                            <div class="flex flex-col items-start leading-tight">
                                <template v-if="vm.row.rankPos !== null">
                                    <span
                                        v-if="isMergedOverview"
                                        class="max-w-full truncate text-[length:var(--text-2xs)] text-[var(--text-muted)]"
                                        :title="vm.boardBadge"
                                    >
                                        {{ vm.boardBadge }}
                                    </span>
                                    <span class="flex items-baseline gap-1.5">
                                        <span class="font-[family-name:var(--font-display)] text-[length:var(--text-lg)] leading-6 font-bold text-[var(--text-main)]">
                                            {{ isMergedOverview ? `#${vm.row.rankPos}` : rankText(vm.row.rankPos) }}
                                        </span>
                                        <span v-if="isMergedOverview && vm.move" class="text-[length:var(--text-2xs)]" :class="moveClass(vm.move.tone)">{{ vm.move.text }}</span>
                                    </span>
                                    <span v-if="!isMergedOverview && vm.move" class="text-[length:var(--text-2xs)]" :class="moveClass(vm.move.tone)">{{ vm.move.text }}</span>
                                </template>
                                <span v-else class="text-[var(--text-muted)]">
                                    {{ isMergedOverview ? t("table.mergedRankMark") : t("table.missingMetricDash") }}
                                </span>
                            </div>
                        </td>

                        <!-- 星标 + 宋体书名 + 标记 + 作者、题材与标签 -->
                        <td class="px-2">
                            <div class="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    :data-testid="`radar-star-btn-${vm.row.workUid}`"
                                    :aria-label="vm.row.isStarred ? t('table.starRemove') : t('table.starAdd')"
                                    :aria-pressed="vm.row.isStarred"
                                    class="nb-focus-ring -ml-1 inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-inline)] hover:bg-[var(--bg-hover)]"
                                    :class="vm.row.isStarred ? 'text-[var(--status-warning)]' : 'text-[var(--text-muted)]'"
                                    @click.stop="controller.toggleWorkStar(vm.row.workUid, !vm.row.isStarred)"
                                >
                                    <span class="h-3.5 w-3.5" :class="vm.row.isStarred ? 'i-lucide-star fill-current' : 'i-lucide-star'" />
                                </button>

                                <div class="min-w-0 flex-1">
                                    <div class="flex min-w-0 items-center gap-1.5">
                                        <button
                                            type="button"
                                            :data-work-row-btn="vm.row.workUid"
                                            :title="vm.row.title"
                                            class="radar-row-title nb-focus-ring min-w-[96px] cursor-pointer truncate rounded-[var(--radius-inline)] text-left font-[family-name:var(--font-display)] text-[length:var(--text-lg)] leading-6 font-semibold"
                                            @click.stop="controller.selectWork(vm.row.workUid)"
                                        >
                                            {{ vm.row.title }}
                                        </button>
                                        <span
                                            v-if="vm.row.sampledChapterCount > 0"
                                            class="shrink-0 rounded-[var(--radius-tag)] bg-[var(--accent-bg)] px-1.5 text-[length:var(--text-2xs)] leading-[18px] tabular-nums text-[var(--accent-text)]"
                                        >
                                            {{ t("table.sampledChaptersBadge", {count: vm.row.sampledChapterCount}) }}
                                        </span>
                                        <span
                                            v-for="hb in vm.row.honorBadges.slice(0, 1)"
                                            :key="hb"
                                            class="shrink-0 rounded-[var(--radius-tag)] bg-[var(--status-success-bg)] px-1.5 text-[length:var(--text-2xs)] leading-[18px] text-[var(--status-success)]"
                                        >
                                            {{ hb }}
                                        </span>
                                        <span
                                            v-if="vm.row.watchlistStatusBadge"
                                            data-testid="radar-watchlist-status-badge"
                                            class="min-w-0 truncate rounded-[var(--radius-tag)] bg-[var(--status-warning-bg)] px-1.5 text-[length:var(--text-2xs)] leading-[18px] text-[var(--status-warning)]"
                                            :title="vm.row.watchlistStatusBadge"
                                        >
                                            {{ vm.row.watchlistStatusBadge }}
                                        </span>
                                        <Tooltip
                                            v-if="distinctFormerTitles(vm.row.formerTitles, [vm.row.title]).length > 0"
                                            :text="t('table.formerTitleBadge', {titles: distinctFormerTitles(vm.row.formerTitles, [vm.row.title]).join(' / ')})"
                                        >
                                            <span
                                                data-testid="radar-former-title-badge"
                                                class="min-w-0 truncate rounded-[var(--radius-tag)] border border-[var(--border-color)] px-1.5 text-[length:var(--text-2xs)] leading-[16px] text-[var(--text-secondary)]"
                                            >
                                                {{ t("table.formerTitleBadge", {titles: distinctFormerTitles(vm.row.formerTitles, [vm.row.title])[0]!}) }}
                                            </span>
                                        </Tooltip>
                                    </div>
                                    <div class="truncate leading-[18px] text-[var(--text-secondary)]" :title="vm.metaText">
                                        {{ vm.metaText }}
                                    </div>
                                </div>
                            </div>
                        </td>

                        <!-- 指标：数值一行、单位一行；今天没取到而昨天有的，只在第二行写明是哪天的 -->
                        <td v-for="cell in vm.cells" :key="cell.key" class="px-2 text-right tabular-nums">
                            <div
                                class="text-[length:var(--text-sm)] font-semibold"
                                :class="cell.isMissing ? 'text-[var(--text-muted)]' : 'text-[var(--text-main)]'"
                                :title="cell.isMissing ? t('table.missingMetricReason') : undefined"
                            >
                                {{ cell.valueText }}
                            </div>
                            <div
                                v-if="cell.separated"
                                data-testid="radar-separated-yesterday-heat"
                                class="text-[length:var(--text-2xs)] text-[var(--status-warning)]"
                            >
                                {{ cell.lastValidText }}
                            </div>
                            <div v-else-if="cell.unit" class="truncate text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                                {{ cell.unit }}
                            </div>
                        </td>

                        <!-- 字数与连载节律 -->
                        <td class="px-2 text-right tabular-nums">
                            <div class="text-[length:var(--text-sm)] text-[var(--text-main)]">
                                {{ vm.wordsText }}
                            </div>
                            <div class="truncate text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                                {{ [vm.serialText, vm.dailyWordsText].filter(Boolean).join(" · ") }}
                            </div>
                        </td>

                        <!-- 涨跌读数与 56px 走势线叠在一列 -->
                        <td v-if="trendAvailable" class="pr-3 pl-2 text-right tabular-nums">
                            <div class="flex flex-col items-end gap-0.5" :title="vm.sparkPath ? vm.sparkAxisTitle : undefined">
                                <span
                                    class="font-medium"
                                    :class="{
                                        'text-[length:var(--text-sm)] text-[var(--status-success)]': vm.delta.tone === 'up',
                                        'text-[length:var(--text-sm)] text-[var(--text-secondary)]': vm.delta.tone === 'down',
                                        'text-[length:var(--text-2xs)] leading-tight text-[var(--status-warning)]': vm.delta.tone === 'reset',
                                        'text-[length:var(--text-sm)] text-[var(--text-muted)]': vm.delta.tone === 'neutral',
                                    }"
                                >
                                    {{ vm.delta.text }}
                                </span>
                                <svg v-if="vm.sparkPath" width="56" height="16" viewBox="0 0 56 16" class="overflow-visible" aria-hidden="true">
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
        <div class="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--divider)] px-5 py-1.5 text-[length:var(--text-xs)] select-none @max-[640px]:px-3.5">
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
/* 圆角软色带要落在单元格上：`tr` 不认圆角，`collapse` 边框模型下 `td` 的圆角也不生效。 */
.radar-table {
    border-collapse: separate;
    border-spacing: 0;
}

.radar-table th {
    background-color: color-mix(in srgb, var(--bg-subtle) 82%, var(--bg-panel));
}

.radar-table :is(th, td):first-child {
    border-start-start-radius: var(--radius-control);
    border-end-start-radius: var(--radius-control);
}

.radar-table :is(th, td):last-child {
    border-start-end-radius: var(--radius-control);
    border-end-end-radius: var(--radius-control);
}

.radar-row td {
    height: 55px;
    border-bottom: 1px solid var(--divider);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.radar-row:hover td {
    background-color: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.radar-row[data-selected] td {
    border-bottom-color: transparent;
    background-color: var(--accent-bg);
}

.radar-row-title {
    color: var(--text-main);
    transition: color var(--motion-fast) var(--ease-layout);
}

.radar-row-title:hover,
.radar-row[data-selected] .radar-row-title {
    color: var(--accent-text);
}

.radar-chip-enter-active,
.radar-chip-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.radar-chip-enter-from,
.radar-chip-leave-to {
    opacity: 0;
}
</style>
