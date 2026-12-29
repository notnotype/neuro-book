<script setup lang="ts">
/**
 * 统计视图（同名 .md；docs/specs/stats/local.md 输出 13）：受控页面。读数、分页、范围与模型图的画法由宿主（`web/plugin.ts` 的编辑页）
 * 传入，这里只按 `web/dashboard.ts` 算好的结果排版。“写作”“模型用量”两个分页共用顶上的时间范围；热力图总是近一年，读近一年那份。
 */
import {Button, Select, Table, Tabs, Tooltip, ViewSwitch} from "@notnotype/nb-ui/components";
import type {SelectOption, TableColumn, ViewSwitchOption, ViewSwitchValue} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed} from "vue";

import {OVERFLOW_LABEL} from "../../shared/contracts";
import type {LocalDay, StatsDay} from "../../shared/contracts";
import type {ChartOption, ChartTheme, ChartTooltip, ModelTooltip, TooltipRenderer} from "../charts/options";
import {modelOption, netOption} from "../charts/options";
import {
    barSeries, cacheRate, dayRequests, dayTokens, dayWords, earliestDay, failureRate, FAILURE_WARNING, formatAxis, formatCompact, formatCost, formatDay, formatFailureRate,
    formatInteger, formatPercent, formatSigned, formatTick, levelFor, levelOf, modelLines, modelPalette, NO_VALUE, projectRows, quartileThresholds, rangeFrom,
    STATS_RANGES, summarize, usageCost, usageRows, usageTotals, weekdayAverages, writingFigures,
} from "../dashboard";
import type {ModelMetric, StatsRange, UsageRow} from "../dashboard";
import type {DashboardRead} from "../dashboard-store";
import {barLabel, hintLines} from "../hint";
import {useStatsText} from "../text";
import StatsChart from "./StatsChart.vue";
import StatsHeatmap from "./StatsHeatmap.vue";

export type StatsTab = "writing" | "models";
export type ModelChartKind = "line" | "bar";

const props = defineProps<{
    year: DashboardRead;
    all: DashboardRead | null;
    range: StatsRange;
    tab: StatsTab;
    metric: ModelMetric;
    chart: ModelChartKind;
    /** 作品 id 到作品名；还没读到为 null（先写 id 的位置留空，读到再填）。 */
    projects: ReadonlyMap<string, string> | null;
}>();

const emit = defineEmits<{
    "update:range": [range: StatsRange];
    "update:tab": [tab: StatsTab];
    "update:metric": [metric: ModelMetric];
    "update:chart": [chart: ModelChartKind];
    retry: [];
}>();

const text = useStatsText();
const port = useText();
const locale = computed(() => port.locale.value);

const RANGE_KEYS = {"7d": "range.7d", "30d": "range.30d", "1y": "range.1y", all: "range.all"} as const;
const TOTAL_KEYS = {"7d": "range.total.7d", "30d": "range.total.30d", "1y": "range.total.1y", all: "range.total.all"} as const;
const rangeOptions = computed<SelectOption[]>(() => STATS_RANGES.map((value) => ({value, label: text(RANGE_KEYS[value])})));
const tabs = computed(() => [
    {value: "writing", label: text("page.tabs.writing"), iconClass: "i-lucide-pen-line", attrs: {"data-stats-tab": "writing"}},
    {value: "models", label: text("page.tabs.models"), iconClass: "i-lucide-cpu", attrs: {"data-stats-tab": "models"}},
]);
const metricOptions = computed<ViewSwitchOption[]>(() => (["tokens", "cost", "requests"] as const).map((value) => ({value, label: text(`models.metric.${value}`)})));
const kindOptions = computed<ViewSwitchOption[]>(() => [
    {value: "line", label: text("models.kind.line"), iconClass: "i-lucide-activity"},
    {value: "bar", label: text("models.kind.bar"), iconClass: "i-lucide-chart-column"},
]);

function pickRange(value: string): void {
    if (STATS_RANGES.includes(value as StatsRange)) emit("update:range", value as StatsRange);
}
function pickTab(value: string): void {
    if (value === "writing" || value === "models") emit("update:tab", value);
}
function pickMetric(value: ViewSwitchValue): void {
    if (value === "tokens" || value === "cost" || value === "requests") emit("update:metric", value);
}
function pickChart(value: ViewSwitchValue): void {
    if (value === "line" || value === "bar") emit("update:chart", value);
}

// ---------- 读数 ----------

type Ready = Extract<DashboardRead, {status: "ready"}>;
const year = computed<Ready | null>(() => (props.year.status === "ready" ? props.year : null));
const all = computed<Ready | null>(() => (props.all?.status === "ready" ? props.all : null));
/** 页面这一刻读什么、读不到时写什么：近一年那份没到或读不到写在整页；选了“全部”而那份还没到，写在分页里。 */
const state = computed<"loading" | "failed" | "ready">(() => {
    const read = props.range === "all" && year.value !== null ? props.all ?? {status: "loading" as const} : props.year;
    return read.status;
});

interface View {
    readonly today: LocalDay;
    readonly days: ReadonlyArray<StatsDay>;
    readonly from: LocalDay;
}

/** 范围的读数与起点：“全部”用另读的那份，其余用近一年那份。 */
const view = computed<View | null>(() => {
    if (state.value !== "ready" || year.value === null) return null;
    const read = props.range === "all" ? all.value! : year.value;
    return {today: read.today, days: read.days, from: rangeFrom(props.range, read.today, props.range === "all" ? earliestDay(read.days) : null)};
});

const yearWords = computed(() => dayWords(year.value?.days ?? []));
/** 最长连续按读到的最长的一份算：读过“全部”就用它。 */
const longestWords = computed(() => (all.value === null ? yearWords.value : dayWords(all.value.days)));
const rangeWords = computed(() => (props.range === "all" && all.value !== null ? dayWords(all.value.days) : yearWords.value));
const series = computed(() => (view.value === null ? null : barSeries(props.range, rangeWords.value, view.value.today, props.range === "all" ? earliestDay(view.value.days) : null)));

const words = (value: number | null): string => (value === null ? NO_VALUE : text("writing.words", {value: formatSigned(value, locale.value)}));
const dayLabel = (day: LocalDay): string => formatDay(day, locale.value);

// ---------- 写作页 ----------

const writingTiles = computed(() => {
    if (view.value === null) return [];
    const figures = writingFigures(longestWords.value, view.value.today, view.value.from);
    const week = summarize(yearWords.value, view.value.today).week;
    const ranged = writingFigures(rangeWords.value, view.value.today, view.value.from);
    return [
        {key: "today", label: text("writing.today.label"), value: words(figures.today), note: figures.today === null ? text("writing.today.none") : text("writing.today.week", {value: formatSigned(week ?? 0, locale.value)})},
        {key: "streak", label: text("writing.streak.label"), value: text("writing.streak.days", {count: figures.streak}), note: text("writing.streak.longest", {count: figures.longestStreak})},
        {key: "range", label: text(TOTAL_KEYS[props.range]), value: words(ranged.rangeAdded), note: text("writing.range.days", {count: ranged.activeDays})},
        {key: "best", label: text("writing.best.label"), value: ranged.best === null ? NO_VALUE : words(ranged.best.added), note: ranged.best === null ? "" : dayLabel(ranged.best.day)},
    ];
});

const BAR_TITLES = {day: "bars.day", week: "bars.week", month: "bars.month"} as const;

const netAverage = computed(() => {
    const values = (series.value?.bars ?? []).flatMap((bar) => (bar.added === null ? [] : [bar.added]));
    return values.length === 0 ? null : Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
});

function netTooltip(index: number): ChartTooltip {
    const current = series.value!;
    const bar = current.bars[index]!;
    return {title: barLabel(text, current.unit, bar, locale.value), rows: hintLines(text, "", bar.added === null ? null : {added: bar.added, total: bar.total ?? 0}).slice(1).map((line) => ({color: null, name: line, value: ""}))};
}

const netChart = computed(() => {
    const current = series.value;
    if (current === null || current.bars.every((bar) => bar.added === null)) return null;
    const chart = {
        labels: current.bars.map((bar) => formatTick(bar.from, current.unit, locale.value)),
        values: current.bars.map((bar) => bar.added),
        average: netAverage.value,
        axis: (value: number) => formatAxis(value, locale.value),
        tooltip: netTooltip,
    };
    return (theme: ChartTheme, render: TooltipRenderer, animation: boolean): ChartOption => netOption(chart, theme, render, animation);
});

const projectList = computed(() => {
    if (view.value === null) return [];
    const rows = projectRows(view.value.days, view.value.from, view.value.today);
    const top = Math.max(1, ...rows.map((row) => Math.abs(row.added)));
    return rows.map((row) => ({
        id: row.project,
        name: props.projects === null ? row.project.slice(0, 8) : props.projects.get(row.project) ?? text("writing.projects.removed"),
        removed: props.projects !== null && !props.projects.has(row.project),
        added: words(row.added),
        negative: row.added < 0,
        total: text("writing.projects.total", {value: formatCompact(row.total, locale.value)}),
        share: Math.abs(row.added) / top,
    }));
});

const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const weekdays = computed(() => {
    if (view.value === null) return [];
    const averages = weekdayAverages(rangeWords.value, view.value.from, view.value.today);
    const top = Math.max(1, ...averages.map((value) => Math.max(0, value ?? 0)));
    return averages.map((value, index) => ({
        key: WEEKDAY_KEYS[index]!,
        name: text(`writing.weekdays.names.${WEEKDAY_KEYS[index]!}`),
        hint: value === null ? text("hint.none") : text("writing.weekdays.average", {value: formatSigned(value, locale.value)}),
        share: Math.max(0, value ?? 0) / top,
        empty: value === null,
    }));
});

function wordLevel(day: LocalDay) {
    return levelOf(yearWords.value.get(day));
}
function wordHint(day: LocalDay): string[] {
    return hintLines(text, dayLabel(day), yearWords.value.get(day) ?? null);
}

// ---------- 模型用量页 ----------

const rows = computed<UsageRow[]>(() => (view.value === null ? [] : usageRows(view.value.days, view.value.from, view.value.today)));
const totals = computed(() => usageTotals(rows.value));
/**
 * 颜色序号按近一年那份排定：它总是先读到，按“全部”排的话第一次切到“全部”时前几名会变、同一个模型换色。一年前才用过的模型
 * 在“全部”里并进“其他”。
 */
const palette = computed(() => modelPalette(year.value?.days ?? []));
const slotOf = (model: string): number => palette.value.indexOf(model);
const modelName = (model: string): string => (model === OVERFLOW_LABEL ? text("usage.overflow") : model);
/** 关键数里只写模型名，不带服务商前缀（全名在悬停与用量表里）。 */
const shortModelName = (model: string): string => (model === OVERFLOW_LABEL ? modelName(model) : model.slice(model.indexOf("/") + 1));

const modelTiles = computed(() => {
    const sum = totals.value;
    const empty = sum.requests === 0;
    const cost = usageCost(sum);
    const added = view.value === null ? null : writingFigures(rangeWords.value, view.value.today, view.value.from).rangeAdded;
    const favourite = [...rows.value].sort((a, b) => b.requests - a.requests)[0];
    return [
        {
            key: "cost",
            label: text("models.cost.label"),
            value: empty ? NO_VALUE : formatCost(cost, locale.value),
            note: empty || cost.kind === "none" || added === null || added <= 0 ? "" : text("models.cost.perWords", {value: formatCost({...cost, usd: cost.usd / (added / 10_000)}, locale.value)}),
        },
        {key: "tokens", label: text("models.tokens.label"), value: empty ? NO_VALUE : formatCompact(sum.input + sum.output, locale.value), note: empty ? "" : text("models.tokens.split", {input: formatCompact(sum.input, locale.value), output: formatCompact(sum.output, locale.value)})},
        {key: "cache", label: text("models.cache.label"), value: empty ? NO_VALUE : formatPercent(cacheRate(sum), locale.value), note: empty ? "" : text("models.cache.read", {value: formatCompact(sum.cacheRead, locale.value)})},
        {key: "favourite", label: text("models.favourite.label"), value: favourite === undefined ? NO_VALUE : shortModelName(favourite.model), full: favourite === undefined ? NO_VALUE : modelName(favourite.model), note: favourite === undefined ? "" : text("models.favourite.share", {value: formatPercent(favourite.requests / sum.requests, locale.value)})},
    ];
});

const yearByDay = computed(() => new Map((year.value?.days ?? []).map((day) => [day.day, day])));
const tokenThresholds = computed(() => quartileThresholds((year.value?.days ?? []).map((day) => dayTokens(day) ?? 0)));
function modelLevel(day: LocalDay) {
    return levelFor(dayTokens(yearByDay.value.get(day)), tokenThresholds.value);
}
function modelHint(day: LocalDay): string[] {
    const record = yearByDay.value.get(day);
    const tokens = dayTokens(record);
    if (record === undefined || tokens === null) return [dayLabel(day), text("models.none")];
    return [dayLabel(day), text("models.heatmap.tokens", {value: formatCompact(tokens, locale.value)}), text("models.heatmap.requests", {count: dayRequests(record)})];
}

const CHART_TITLES = {day: "models.chart.day", week: "models.chart.week", month: "models.chart.month"} as const;
const formatMetric = (value: number): string => (props.metric === "cost" ? formatCost({kind: "priced", usd: value, partial: false}, locale.value) : formatCompact(value, locale.value));

const lines = computed(() => {
    if (view.value === null || series.value === null) return [];
    return modelLines(view.value.days, series.value.bars, palette.value, props.metric).map((line) => ({
        name: line.model === null ? text("models.other") : modelName(line.model),
        slot: line.model === null ? -1 : slotOf(line.model),
        values: line.values,
    }));
});

const legend = computed(() => lines.value.map((line) => ({name: line.name, slot: line.slot})));

const modelChart = computed(() => {
    const current = series.value;
    if (current === null || lines.value.length === 0) return null;
    const drawn = lines.value;
    const tooltip = (index: number): ModelTooltip => {
        const bar = current.bars[index]!;
        const items = drawn.flatMap((line) => {
            const value = line.values[index] ?? null;
            return value === null ? [] : [{slot: line.slot, name: line.name, value: formatMetric(value)}];
        });
        return {title: barLabel(text, current.unit, bar, locale.value), rows: items.length === 0 ? [{slot: null, name: text("models.none"), value: ""}] : items};
    };
    const chart = {
        labels: current.bars.map((bar) => formatTick(bar.from, current.unit, locale.value)),
        lines: drawn,
        kind: props.chart,
        integer: props.metric !== "cost",
        axis: (value: number) => (props.metric === "cost" ? formatCost({kind: "priced", usd: value, partial: false}, locale.value) : formatAxis(value, locale.value)),
        tooltip,
    };
    return (theme: ChartTheme, render: TooltipRenderer, animation: boolean): ChartOption => modelOption(chart, theme, render, animation);
});

const shares = computed(() => {
    const sum = totals.value;
    const parts = (pick: (row: UsageRow) => number, whole: number) => {
        if (whole <= 0) return [];
        const grouped = new Map<number, number>();
        for (const row of rows.value) {
            const slot = slotOf(row.model);
            grouped.set(slot, (grouped.get(slot) ?? 0) + pick(row) / whole);
        }
        return [...grouped.entries()].sort(([a], [b]) => (a < 0 ? 1 : b < 0 ? -1 : a - b)).map(([slot, share]) => ({slot, share}));
    };
    return [
        {key: "tokens", label: text("models.shares.tokens"), parts: parts((row) => row.input + row.output, sum.input + sum.output)},
        {key: "cost", label: text("models.shares.cost"), parts: parts((row) => row.costMicroUsd, sum.costMicroUsd)},
    ].filter((share) => share.parts.length > 0);
});

interface UsageCells {
    readonly key: string;
    readonly model: string;
    readonly label: string;
    readonly slot: number;
    readonly total: boolean;
    readonly requests: string;
    readonly failures: string;
    readonly failureHigh: boolean;
    readonly input: string;
    readonly inputHint: ReadonlyArray<string>;
    readonly output: string;
    readonly cache: string;
    readonly cost: string;
    readonly costHint: string;
    readonly partial: boolean;
}

function usageCell(row: UsageRow, total: boolean): UsageCells {
    const cost = usageCost(row);
    const failure = failureRate(row);
    return {
        key: total ? "" : row.model,
        model: row.model,
        label: total ? text("usage.total") : modelName(row.model),
        slot: total ? -2 : slotOf(row.model),
        total,
        requests: formatInteger(row.requests, locale.value),
        failures: formatFailureRate(failure, locale.value),
        failureHigh: failure !== null && failure >= FAILURE_WARNING,
        input: formatCompact(row.input, locale.value),
        inputHint: [formatInteger(row.input, locale.value), text("usage.cache", {read: formatInteger(row.cacheRead, locale.value), write: formatInteger(row.cacheWrite, locale.value)})],
        output: formatCompact(row.output, locale.value),
        cache: formatPercent(cacheRate(row), locale.value),
        cost: formatCost(cost, locale.value),
        costHint: cost.kind === "none" ? text("usage.noPrice") : cost.partial ? text("usage.unpriced", {count: row.unpriced}) : "",
        partial: cost.kind === "priced" && cost.partial,
    };
}

const usageCells = computed(() => (rows.value.length === 0 ? [] : [...rows.value.map((row) => usageCell(row, false)), usageCell(totals.value, true)]));

const usageColumns = computed<TableColumn<UsageCells>[]>(() => [
    {key: "label", label: text("usage.columns.model")},
    {key: "requests", label: text("usage.columns.requests"), align: "right", width: "68px"},
    {key: "failures", label: text("usage.columns.failures"), align: "right", width: "64px"},
    {key: "input", label: text("usage.columns.input"), align: "right", width: "92px"},
    {key: "output", label: text("usage.columns.output"), align: "right", width: "92px"},
    {key: "cache", label: text("usage.columns.cache"), align: "right", width: "76px"},
    {key: "cost", label: text("usage.columns.cost"), align: "right", width: "92px"},
]);

const keyColor = (slot: number): string => (slot < 0 ? "var(--stats-other)" : `var(--stats-series-${String(slot + 1)})`);
</script>

<template>
    <div class="stats-page" data-stats-page :data-stats-state="state" :data-stats-tab-current="props.tab">
        <header class="stats-page__bar">
            <Tabs class="stats-page__tabs" :model-value="props.tab" :items="tabs" :aria-label="text('page.label')" :baseline="false" data-stats-tabs @update:model-value="pickTab" />
            <div class="stats-page__range">
                <Select :model-value="props.range" :options="rangeOptions" size="sm" :aria-label="text('range.label')" data-stats-range @update:model-value="pickRange" />
            </div>
        </header>

        <Transition name="nb-ui-switch" mode="out-in">
            <div v-if="state !== 'ready'" :key="`state:${state}`" class="stats-page__state">
                <p v-if="state === 'loading'" role="status">{{ text("page.loading") }}</p>
                <div v-else class="stats-page__failed" role="alert">
                    <span>{{ text("page.failed") }}</span>
                    <Button size="sm" data-stats-retry @click="emit('retry')">{{ text("page.retry") }}</Button>
                </div>
            </div>

            <div v-else-if="props.tab === 'writing'" key="writing" class="stats-page__body" data-stats-panel="writing">
                <dl class="stats-page__tiles">
                    <div v-for="tile in writingTiles" :key="tile.key" class="stats-page__tile">
                        <dt>{{ tile.label }}</dt>
                        <dd>
                            <strong :data-stats-figure="tile.key">{{ tile.value }}</strong>
                            <span>{{ tile.note }}</span>
                        </dd>
                    </div>
                </dl>

                <StatsHeatmap :today="year!.today" :level="wordLevel" :hint="wordHint" :label="text('heatmap.label')" :legend="{none: text('heatmap.legend.none'), zero: text('heatmap.legend.zero')}" />

                <section class="stats-page__block" data-stats-net>
                    <h3 class="stats-page__title">
                        {{ text(BAR_TITLES[series!.unit]) }}
                        <span v-if="netAverage !== null" class="stats-page__title-note">{{ text("writing.average", {value: formatSigned(netAverage, locale)}) }}</span>
                    </h3>
                    <StatsChart v-if="netChart !== null" :label="text(BAR_TITLES[series!.unit])" :height="200" :option="netChart" />
                    <p v-else class="stats-page__empty">{{ text("bars.empty") }}</p>
                </section>

                <div class="stats-page__split">
                    <section class="stats-page__block" data-stats-projects>
                        <h3 class="stats-page__title">{{ text("writing.projects.title") }}</h3>
                        <ul v-if="projectList.length > 0" class="stats-page__projects">
                            <li v-for="project in projectList" :key="project.id" :data-stats-project="project.id">
                                <span class="stats-page__project-name" :data-removed="project.removed ? '' : undefined">{{ project.name }}</span>
                                <span class="stats-page__meter" aria-hidden="true"><i :style="{width: `${String(project.share * 100)}%`}" :data-negative="project.negative ? '' : undefined"></i></span>
                                <span class="stats-page__project-added">{{ project.added }}</span>
                                <span class="stats-page__muted">{{ project.total }}</span>
                            </li>
                        </ul>
                        <p v-else class="stats-page__empty">{{ text("writing.projects.empty") }}</p>
                    </section>
                    <section class="stats-page__block" data-stats-weekdays>
                        <h3 class="stats-page__title">{{ text("writing.weekdays.title") }}</h3>
                        <p v-if="weekdays.every((day) => day.empty)" class="stats-page__empty">{{ text("writing.weekdays.empty") }}</p>
                        <ol v-else class="stats-page__weekdays">
                            <li v-for="day in weekdays" :key="day.key" :data-stats-weekday="day.key">
                                <Tooltip :text="day.hint">
                                    <span class="stats-page__weekday-bar" tabindex="0" :aria-label="`${day.name} ${day.hint}`"><i :style="{height: `${String(day.share * 100)}%`}"></i></span>
                                </Tooltip>
                                <span aria-hidden="true">{{ day.name }}</span>
                            </li>
                        </ol>
                    </section>
                </div>
            </div>

            <div v-else key="models" class="stats-page__body" data-stats-panel="models">
                <dl class="stats-page__tiles">
                    <div v-for="tile in modelTiles" :key="tile.key" class="stats-page__tile">
                        <dt>{{ tile.label }}</dt>
                        <dd>
                            <strong :data-stats-figure="tile.key" :title="tile.key === 'favourite' ? tile.full : tile.value">{{ tile.value }}</strong>
                            <span>{{ tile.note }}</span>
                        </dd>
                    </div>
                </dl>

                <StatsHeatmap :today="year!.today" :level="modelLevel" :hint="modelHint" :label="text('models.heatmap.label')" :legend="{none: text('models.heatmap.none'), zero: text('models.heatmap.zero')}" />

                <section class="stats-page__block" data-stats-usage-chart>
                    <div class="stats-page__block-head">
                        <h3 class="stats-page__title">{{ text(CHART_TITLES[series!.unit]) }}</h3>
                        <div class="stats-page__controls">
                            <ViewSwitch :model-value="props.metric" :options="metricOptions" size="xs" :aria-label="text('models.chart.metric')" data-stats-metric @update:model-value="pickMetric" />
                            <span class="stats-page__controls-sep" aria-hidden="true"></span>
                            <ViewSwitch :model-value="props.chart" :options="kindOptions" size="xs" :aria-label="text('models.chart.kind')" data-stats-chart-kind @update:model-value="pickChart" />
                        </div>
                    </div>
                    <template v-if="modelChart !== null">
                        <ul class="stats-page__legend" data-stats-legend-models>
                            <li v-for="item in legend" :key="item.name"><i :style="{background: keyColor(item.slot)}"></i>{{ item.name }}</li>
                        </ul>
                        <StatsChart :label="text('models.chart.label')" :height="200" :option="modelChart" />
                        <div v-if="shares.length > 0" class="stats-page__shares">
                            <div v-for="share in shares" :key="share.key" class="stats-page__share" :data-stats-share="share.key">
                                <span>{{ share.label }}</span>
                                <span class="stats-page__share-bar">
                                    <i v-for="part in share.parts" :key="part.slot" :style="{width: `${String(part.share * 100)}%`, background: keyColor(part.slot)}" :title="formatPercent(part.share, locale)"></i>
                                </span>
                            </div>
                        </div>
                    </template>
                    <p v-else class="stats-page__empty">{{ text("usage.empty") }}</p>
                </section>

                <section v-if="usageCells.length > 0" class="stats-page__block" :aria-label="text('usage.title')">
                    <Table :columns="usageColumns" :rows="usageCells" row-key="key" density="compact" nowrap :hoverable="false">
                        <template #cell-label="{row}">
                            <span class="stats-page__model" :data-stats-model="row.total ? undefined : row.model" :data-total="row.total ? '' : undefined" :title="row.label">
                                <i v-if="!row.total" aria-hidden="true" :style="{background: keyColor(row.slot)}"></i><span class="stats-page__model-name">{{ row.label }}</span>
                            </span>
                        </template>
                        <template #cell-failures="{row}">
                            <span :class="{'stats-page__warn': row.failureHigh}">{{ row.failures }}</span>
                        </template>
                        <template #cell-input="{row}">
                            <Tooltip>
                                <span class="stats-page__hinted" tabindex="0">{{ row.input }}</span>
                                <template #content>
                                    <span v-for="(line, index) in row.inputHint" :key="index" class="stats-page__hint-line">{{ line }}</span>
                                </template>
                            </Tooltip>
                        </template>
                        <template #cell-cost="{row}">
                            <Tooltip v-if="row.costHint !== ''" :text="row.costHint">
                                <span class="stats-page__hinted" :class="{'stats-page__partial': row.partial, 'stats-page__strong': row.total}" tabindex="0">{{ row.cost }}</span>
                            </Tooltip>
                            <span v-else :class="{'stats-page__strong': row.total}">{{ row.cost }}</span>
                        </template>
                    </Table>
                </section>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
/*
 * 模型的类别色与净减的暖色：四个类别色过了 dataviz 的校验（色盲下相邻两色 ΔE 至少 8.4），亮色里第 3、4 色对底低于 3:1，靠图例、
 * 用量表的色块与名字补足；明暗各取一份。净减不是错误，不用状态色。
 */
.stats-page {
    --stats-series-1: #2a78d6;
    --stats-series-2: #eb6834;
    --stats-series-3: #1baf7a;
    --stats-series-4: #eda100;
    --stats-other: #b5aea3;
    --stats-negative: #c8622f;

    container-type: inline-size;
    box-sizing: border-box;
    width: 100%;
    max-width: 920px;
    margin: 0 auto;
    padding: var(--space-6) var(--space-7) var(--space-8);
    color: var(--text-main);
    font-variant-numeric: tabular-nums;
}

:root[data-nb-appearance="dark"] .stats-page {
    --stats-series-1: #3987e5;
    --stats-series-2: #d95926;
    --stats-series-3: #199e70;
    --stats-series-4: #c98500;
    --stats-other: #6f6a63;
    --stats-negative: #d97a4a;
}

.stats-page__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3) var(--space-4);
    margin-bottom: var(--space-7);
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

/* 两个分页的标签不收缩：放不下时时间范围折到下一行，标签栏自己不出横向滚动。 */
.stats-page__tabs {
    flex: none;
}

.stats-page__range {
    flex: none;
    width: max-content;
    min-width: 112px;
}

.stats-page__body {
    display: flex;
    flex-direction: column;
    gap: var(--space-8);
}

.stats-page__state {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 320px;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.stats-page__state p {
    margin: 0;
}

.stats-page__failed {
    display: flex;
    align-items: center;
    gap: var(--space-4);
}

.stats-page__tiles {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    margin: 0;
}

.stats-page__tile {
    min-width: 0;
    padding: 0 var(--space-5);
    border-left: var(--border-w) solid var(--divider);
}

.stats-page__tile:first-child {
    padding-left: 0;
    border-left: none;
}

.stats-page__tile dt {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.stats-page__tile dd {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: var(--space-2) 0 0;
}

.stats-page__tile strong {
    overflow: hidden;
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: 1.25;
    white-space: nowrap;
    text-overflow: ellipsis;
}

/* 副标即使为空也占一行：四格的底边对齐，换范围时不跳。 */
.stats-page__tile dd > span {
    min-height: 1.5em;
    overflow: hidden;
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
    text-overflow: ellipsis;
}

.stats-page__block {
    min-width: 0;
}

.stats-page__block-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3) var(--space-4);
    margin-bottom: var(--space-4);
}

.stats-page__block-head .stats-page__title {
    margin: 0;
}

.stats-page__controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.stats-page__controls-sep {
    flex: none;
    width: var(--border-w);
    height: 14px;
    background: var(--divider);
}

.stats-page__title {
    margin: 0 0 var(--space-4);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.stats-page__title-note {
    margin-left: var(--space-4);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.stats-page__empty {
    margin: 0;
    padding: var(--space-8) 0;
    text-align: center;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.stats-page__muted {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.stats-page__split {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: var(--space-8);
}

.stats-page__projects {
    display: grid;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
}

.stats-page__projects li {
    display: grid;
    grid-template-columns: minmax(4em, 9em) minmax(0, 1fr) auto auto;
    align-items: center;
    gap: var(--space-4);
    font-size: var(--text-sm);
}

.stats-page__project-name {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.stats-page__project-name[data-removed] {
    color: var(--text-muted);
}

.stats-page__meter {
    height: 6px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--text-main) 6%, var(--bg-panel));
}

.stats-page__meter i {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--accent-main);
    transition: width var(--motion-base) var(--ease-layout);
}

.stats-page__meter i[data-negative] {
    background: var(--stats-negative);
}

.stats-page__weekdays {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
}

.stats-page__weekdays li {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.stats-page__weekday-bar {
    display: flex;
    align-items: flex-end;
    width: 18px;
    height: 64px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--text-main) 6%, var(--bg-panel));
    outline: none;
}

.stats-page__weekday-bar:focus-visible {
    box-shadow: var(--focus-ring);
}

.stats-page__weekday-bar i {
    display: block;
    width: 100%;
    border-radius: 2px;
    background: color-mix(in srgb, var(--accent-main) 69%, var(--bg-panel));
    transition: height var(--motion-base) var(--ease-layout);
}

.stats-page__legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-5);
    margin: 0 0 var(--space-3);
    padding: 0;
    list-style: none;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.stats-page__legend li,
.stats-page__model {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}

.stats-page__legend i,
.stats-page__model i {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 2px;
}

.stats-page__model {
    color: var(--text-main);
}

.stats-page__model-name {
    overflow: hidden;
    text-overflow: ellipsis;
}

.stats-page__model[data-total] {
    font-weight: var(--weight-strong);
}

.stats-page__shares {
    display: grid;
    gap: var(--space-3);
    margin-top: var(--space-5);
}

.stats-page__share {
    display: grid;
    grid-template-columns: 4em minmax(0, 1fr);
    align-items: center;
    gap: var(--space-4);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.stats-page__share-bar {
    display: flex;
    gap: 2px;
    height: 8px;
    overflow: hidden;
    border-radius: 4px;
}

.stats-page__share-bar i {
    display: block;
    height: 100%;
    transition: width var(--motion-base) var(--ease-layout);
}

.stats-page__warn {
    color: var(--status-warning);
}

.stats-page__strong {
    font-weight: var(--weight-strong);
}

.stats-page__hinted {
    border-radius: 2px;
    outline: none;
}

.stats-page__hinted:focus-visible {
    box-shadow: var(--focus-ring);
}

.stats-page__partial {
    text-decoration: underline dotted var(--text-muted);
    text-underline-offset: 3px;
}

.stats-page__hint-line {
    display: block;
}

/* 按编辑区的宽度而不是窗口：统计页常和正文并排。 */
@container (max-width: 680px) {
    .stats-page__tiles {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        row-gap: var(--space-6);
    }

    .stats-page__tile:nth-child(3) {
        padding-left: 0;
        border-left: none;
    }

    .stats-page__split {
        grid-template-columns: minmax(0, 1fr);
    }

    /* 窄时模型名截断：表格不换行，长模型名会把最右一列挤出去（悬停看全名）。 */
    .stats-page__model {
        max-width: 8em;
    }
}
</style>
