<script setup lang="ts">
/**
 * w00053 t09 第 1 轮静态稿：编辑区里的“统计”标签页改版（同名 .md）。开发者 2026-12-01 定：“写作”“模型用量”两个分页，顶上一个管整页的
 * 时间范围，每页一排四个关键数；模型页也有日历热力图；只用已经记下的数据。热力图放得下才画、不出横向滚动；坐标图用 ECharts。
 * 样本写死在 samples.ts（今天是 2026-11-28），不接统计的只读接口。
 */
import {SegmentedControl, Table, Tabs} from "@notnotype/nb-ui/components";
import type {TableColumn} from "@notnotype/nb-ui/components";
import {computed, shallowRef, watch} from "vue";

import {dayNumber, OVERFLOW_LABEL} from "nbook/plugins/stats/shared/contracts";
import type {LocalDay, StatsDay} from "nbook/plugins/stats/shared/contracts";

import {baseOption, tooltipElement} from "./charts";
import type {ChartOption, ChartTheme} from "./charts";
import DraftChart from "./DraftChart.vue";
import FitHeatmap from "./FitHeatmap.vue";
import {buckets, dayTokens, dayWords, earliestDay, fixedLevel, modelRows, modelValue, projectRows, quartiles, RANGES, rangeStart, seriesModels, sumRows, unitOf, weekdayAverages, writingFigures} from "./model";
import type {BarUnit, ModelMetric, ModelRow, Range} from "./model";
import {PROJECT_NAMES, sampleDays, TODAY} from "./samples";
import type {SampleData} from "./samples";

type Tab = "writing" | "models";

const props = withDefaults(defineProps<{
    tab?: Tab;
    range?: Range;
    data?: SampleData;
    metric?: ModelMetric;
}>(), {tab: "writing", range: "30d", data: "typical", metric: "tokens"});

const tab = shallowRef<Tab>(props.tab);
const range = shallowRef<Range>(props.range);
const metric = shallowRef<ModelMetric>(props.metric);
watch(() => [props.tab, props.range, props.metric] as const, ([nextTab, nextRange, nextMetric]) => {
    tab.value = nextTab;
    range.value = nextRange;
    metric.value = nextMetric;
});

const days = computed<StatsDay[]>(() => sampleDays(props.data));
const byDay = computed(() => new Map(days.value.map((day) => [day.day, day])));
const words = computed(() => dayWords(days.value));
const end = dayNumber(TODAY) as number;
const start = computed(() => rangeStart(range.value, TODAY, earliestDay(days.value)));
const unit = computed<BarUnit>(() => unitOf(range.value, start.value, end));

// ---------- 数字的写法 ----------

const NO_VALUE = "—";
const grouped = new Intl.NumberFormat("zh-CN");
const signed = new Intl.NumberFormat("zh-CN", {signDisplay: "exceptZero"});
/** 一万以下写千分位，一万以上一律一位小数加“万”“亿”，同一列量级一致。 */
/** 坐标轴上的刻度是整数段，去掉“.0”。 */
const axisCompact = (value: number): string => compact(value).replace(".0", "");
function compact(value: number): string {
    if (Math.abs(value) >= 1e8) return `${(value / 1e8).toFixed(1)}亿`;
    if (Math.abs(value) >= 1e4) return `${(value / 1e4).toFixed(1)}万`;
    return grouped.format(value);
}
const usd = (value: number): string => `$${value.toFixed(2)}`;
const words$ = (value: number | null): string => (value === null ? NO_VALUE : `${signed.format(value)} 字`);
const shortDay = (day: LocalDay): string => `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;

const RANGE_LABELS: Record<Range, string> = {"7d": "近 7 天", "30d": "近 30 天", "1y": "近一年", all: "全部"};
const rangeOptions = RANGES.map((value) => ({value, label: RANGE_LABELS[value]}));
const tabs = [
    {value: "writing", label: "写作", iconClass: "i-lucide-pen-line"},
    {value: "models", label: "模型用量", iconClass: "i-lucide-cpu"},
];

// ---------- 写作 ----------

const writing = computed(() => writingFigures(words.value, TODAY, start.value));

const writingTiles = computed(() => {
    const figures = writing.value;
    return [
        {key: "today", label: "今天", value: words$(figures.today), note: figures.today === null ? "还没打开作品" : `日均 ${figures.dailyAverage === null ? NO_VALUE : grouped.format(figures.dailyAverage)} 字`},
        {key: "streak", label: "连续写作", value: `${figures.streak} 天`, note: `最长 ${figures.longestStreak} 天`},
        {key: "range", label: `${RANGE_LABELS[range.value]}净增`, value: words$(figures.rangeAdded), note: `写了 ${figures.activeDays} 天`},
        {key: "best", label: "单日最高", value: figures.best === null ? NO_VALUE : words$(figures.best.added), note: figures.best === null ? "" : shortDay(figures.best.day)},
    ];
});

function wordCell(day: LocalDay) {
    const entry = words.value.get(day);
    const level = fixedLevel(entry?.added ?? null, [500, 2000, 5000]);
    const label = entry === undefined ? `${shortDay(day)}：没打开作品` : `${shortDay(day)}：${entry.added >= 0 ? "净增" : "净减"} ${grouped.format(Math.abs(entry.added))} 字，作品共 ${grouped.format(entry.total)} 字`;
    return {level, label};
}

const UNIT_TITLES: Record<BarUnit, string> = {day: "每日净增", week: "每周净增", month: "每月净增"};

const netBuckets = computed(() => buckets(start.value, end, unit.value, (day) => words.value.get(day)?.added ?? null));

function axisLabel(day: LocalDay): string {
    return unit.value === "month" ? `${day.slice(2, 4)}/${Number(day.slice(5, 7))}` : `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
}

const netAverage = computed(() => {
    const counted = netBuckets.value.filter((bucket) => bucket.value !== null);
    return counted.length === 0 ? null : Math.round(counted.reduce((sum, bucket) => sum + (bucket.value as number), 0) / counted.length);
});

const netOption = computed(() => {
    const series = netBuckets.value;
    const average = netAverage.value;
    return (theme: ChartTheme, animation: boolean): ChartOption => ({
        ...baseOption(theme, animation),
        tooltip: {
            ...baseOption(theme, animation).tooltip,
            formatter: (params) => {
                const index = (Array.isArray(params) ? params[0] : params)?.dataIndex ?? 0;
                const bucket = series[index]!;
                const title = bucket.from === bucket.to ? shortDay(bucket.from) : `${shortDay(bucket.from)} 到 ${shortDay(bucket.to)}`;
                return tooltipElement(title, [{name: bucket.value === null ? "没打开作品" : bucket.value >= 0 ? "净增" : "净减", value: bucket.value === null ? "" : `${grouped.format(Math.abs(bucket.value))} 字`}]);
            },
        },
        xAxis: {
            type: "category",
            data: series.map((bucket) => axisLabel(bucket.from)),
            axisLine: {lineStyle: {color: theme.grid}},
            axisTick: {show: false},
            axisLabel: {color: theme.muted, fontSize: 11, hideOverlap: true},
        },
        yAxis: {
            type: "value",
            splitNumber: 3,
            axisLabel: {color: theme.muted, fontSize: 11, formatter: (value: number) => axisCompact(value)},
            splitLine: {lineStyle: {color: theme.grid}},
        },
        series: [{
            type: "bar",
            barMaxWidth: 18,
            barCategoryGap: series.length > 40 ? "25%" : "35%",
            data: series.map((bucket) => (bucket.value === null ? null : {value: bucket.value, itemStyle: {color: bucket.value < 0 ? theme.negative : theme.accent, borderRadius: bucket.value < 0 ? [0, 0, 2, 2] : [2, 2, 0, 0]}})),
            markLine: average === null ? undefined : {
                symbol: "none",
                silent: true,
                lineStyle: {color: theme.muted, type: "dashed", width: 1},
                label: {show: false},
                data: [{yAxis: average}],
            },
        }],
    });
});

const projects = computed(() => {
    const rows = projectRows(days.value, start.value, end);
    const top = Math.max(1, ...rows.map((row) => Math.abs(row.added)));
    return rows.map((row) => ({...row, name: PROJECT_NAMES[row.project] ?? row.project, share: Math.abs(row.added) / top}));
});

const WEEKDAY_NAMES = ["一", "二", "三", "四", "五", "六", "日"];
const weekdays = computed(() => {
    const averages = weekdayAverages(words.value, start.value, end);
    const top = Math.max(1, ...averages.map((value) => Math.max(0, value ?? 0)));
    return averages.map((value, index) => ({name: WEEKDAY_NAMES[index]!, value, share: Math.max(0, value ?? 0) / top}));
});

// ---------- 模型用量 ----------

const rows = computed(() => modelRows(days.value, start.value, end));
const total = computed(() => sumRows(rows.value));
/** 颜色跟着模型走，不跟着名次：按全部日子的费用排定一次，换时间范围时同一个模型颜色不变。 */
const models = computed(() => {
    const ranked = seriesModels(modelRows(days.value, -Infinity, Infinity)).shown;
    const present = new Set(rows.value.map((row) => row.model));
    const shown = ranked.filter((model) => present.has(model));
    return {shown, ranked, others: rows.value.map((row) => row.model).filter((model) => !shown.includes(model))};
});
const modelName = (model: string): string => (model === OVERFLOW_LABEL ? "其他模型" : model.slice(model.indexOf("/") + 1));
const cacheRate = (row: ModelRow): number | null => (row.input === 0 ? null : row.cacheRead / row.input);
const percent = (value: number | null): string => (value === null ? NO_VALUE : `${Math.round(value * 100)}%`);

const modelTiles = computed(() => {
    const sum = total.value;
    const added = writing.value.rangeAdded;
    const favourite = [...rows.value].sort((a, b) => b.requests - a.requests)[0];
    const empty = sum.requests === 0;
    return [
        {key: "cost", label: "估算费用", value: empty ? NO_VALUE : `${usd(sum.costMicroUsd / 1e6)}${sum.unpriced > 0 ? "+" : ""}`, note: empty || added === null || added <= 0 ? "" : `每万字 ${usd(sum.costMicroUsd / 1e6 / (added / 1e4))}`},
        {key: "tokens", label: "Token", value: empty ? NO_VALUE : compact(sum.input + sum.output), note: empty ? "" : `输入 ${compact(sum.input)}，输出 ${compact(sum.output)}`},
        {key: "cache", label: "缓存命中", value: empty ? NO_VALUE : percent(cacheRate(sum)), note: empty ? "" : `缓存读 ${compact(sum.cacheRead)}`},
        {key: "favourite", label: "最常用", value: favourite === undefined ? NO_VALUE : modelName(favourite.model), note: favourite === undefined ? "" : `占请求 ${percent(favourite.requests / sum.requests)}`},
    ];
});

const tokenThresholds = computed(() => quartiles(days.value.map((day) => dayTokens(day) ?? 0)));
function modelCell(day: LocalDay) {
    const tokens = dayTokens(byDay.value.get(day));
    return {level: tokens === null ? ("none" as const) : fixedLevel(tokens, tokenThresholds.value), label: tokens === null ? `${shortDay(day)}：没用模型` : `${shortDay(day)}：${compact(tokens)} token`};
}

const METRIC_OPTIONS = [
    {value: "tokens", label: "Token"},
    {value: "cost", label: "费用"},
    {value: "requests", label: "请求"},
];
const formatMetric = (value: number): string => (metric.value === "cost" ? usd(value) : compact(value));
const formatAxis = (value: number): string => (metric.value === "cost" ? `$${value}` : axisCompact(value));

const legend = computed(() => {
    const shown = models.value.shown.map((model) => ({model, name: modelName(model), index: models.value.ranked.indexOf(model)}));
    return models.value.others.length === 0 ? shown : [...shown, {model: "", name: "其他", index: -1}];
});

const usageOption = computed(() => {
    const {shown, others} = models.value;
    const read = (model: string | null) => (day: LocalDay): number | null => {
        const record = byDay.value.get(day);
        const value = model === null ? others.reduce((sum, other) => sum + modelValue(record, other, metric.value), 0) : modelValue(record, model, metric.value);
        return value === 0 ? null : value;
    };
    const lines = [...shown.map((model) => ({model, series: buckets(start.value, end, unit.value, read(model))})), ...(others.length === 0 ? [] : [{model: null, series: buckets(start.value, end, unit.value, read(null))}])];
    const axis = buckets(start.value, end, unit.value, () => null);
    return (theme: ChartTheme, animation: boolean): ChartOption => {
        const color = (at: number): string => {
            const model = lines[at]?.model;
            const slot = model === null || model === undefined ? -1 : models.value.ranked.indexOf(model);
            return slot < 0 ? theme.other : theme.series[slot]!;
        };
        return {
            ...baseOption(theme, animation),
            tooltip: {
                ...baseOption(theme, animation).tooltip,
                formatter: (params) => {
                    const index = (Array.isArray(params) ? params[0] : params)?.dataIndex ?? 0;
                    const bucket = axis[index]!;
                    const title = bucket.from === bucket.to ? shortDay(bucket.from) : `${shortDay(bucket.from)} 到 ${shortDay(bucket.to)}`;
                    const items = lines
                        .map((line, at) => ({color: color(at), name: line.model === null ? "其他" : modelName(line.model), value: line.series[index]?.value ?? null}))
                        .filter((item) => item.value !== null)
                        .map((item) => ({...item, value: formatMetric(item.value as number)}));
                    return tooltipElement(title, items.length === 0 ? [{name: "没用模型", value: ""}] : items);
                },
            },
            xAxis: {
                type: "category",
                data: axis.map((bucket) => axisLabel(bucket.from)),
                axisLine: {lineStyle: {color: theme.grid}},
                axisTick: {show: false},
                axisLabel: {color: theme.muted, fontSize: 11, hideOverlap: true},
            },
            yAxis: {
                type: "value",
                splitNumber: 3,
                axisLabel: {color: theme.muted, fontSize: 11, formatter: (value: number) => formatAxis(value)},
                splitLine: {lineStyle: {color: theme.grid}},
            },
            // 段与段之间留 1px 面板色的缝，相邻两段颜色接近时也分得开。
            series: lines.map((line, at) => ({
                type: "bar",
                stack: "usage",
                barMaxWidth: 18,
                barCategoryGap: axis.length > 40 ? "25%" : "35%",
                data: line.series.map((bucket) => bucket.value),
                itemStyle: {color: color(at), borderColor: theme.surface, borderWidth: 1},
            })),
        };
    };
});

const shares = computed(() => {
    const sum = total.value;
    const parts = (pick: (row: ModelRow) => number, whole: number) => {
        const {shown} = models.value;
        const named = shown.map((model) => {
            const row = rows.value.find((candidate) => candidate.model === model)!;
            return {key: model, index: models.value.ranked.indexOf(model), share: whole === 0 ? 0 : pick(row) / whole};
        });
        const rest = 1 - named.reduce((acc, part) => acc + part.share, 0);
        return rest > 0.001 ? [...named, {key: "other", index: -1, share: rest}] : named;
    };
    return [
        {key: "tokens", label: "Token", parts: parts((row) => row.input + row.output, sum.input + sum.output)},
        {key: "cost", label: "费用", parts: parts((row) => row.costMicroUsd, sum.costMicroUsd)},
    ];
});

interface UsageCells {
    readonly key: string;
    readonly name: string;
    readonly index: number;
    readonly requests: string;
    readonly failure: string;
    readonly failureHigh: boolean;
    readonly input: string;
    readonly output: string;
    readonly cache: string;
    readonly cost: string;
    readonly total: boolean;
}

function cells(row: ModelRow, index: number, isTotal: boolean): UsageCells {
    const failure = row.requests === 0 ? null : row.failures / row.requests;
    const cost = row.unpriced > 0 && row.costMicroUsd === 0 ? NO_VALUE : `${usd(row.costMicroUsd / 1e6)}${row.unpriced > 0 ? "+" : ""}`;
    return {
        key: isTotal ? "__total" : row.model,
        name: isTotal ? "合计" : modelName(row.model),
        index,
        requests: grouped.format(row.requests),
        failure: failure === null || failure === 0 ? "0%" : failure < 0.001 ? "<0.1%" : `${(failure * 100).toFixed(1)}%`,
        failureHigh: failure !== null && failure >= 0.03,
        input: compact(row.input),
        output: compact(row.output),
        cache: percent(cacheRate(row)),
        cost,
        total: isTotal,
    };
}

const tableRows = computed(() => {
    const {shown} = models.value;
    const body = rows.value.map((row) => cells(row, shown.includes(row.model) ? models.value.ranked.indexOf(row.model) : -1, false));
    return body.length === 0 ? [] : [...body, cells(total.value, -2, true)];
});

const columns: TableColumn<UsageCells>[] = [
    {key: "name", label: "模型"},
    {key: "requests", label: "请求", align: "right", width: "68px"},
    {key: "failure", label: "失败", align: "right", width: "60px"},
    {key: "input", label: "输入 token", align: "right", width: "84px"},
    {key: "output", label: "输出 token", align: "right", width: "84px"},
    {key: "cache", label: "缓存命中", align: "right", width: "72px"},
    {key: "cost", label: "估算费用", align: "right", width: "84px"},
];

function seriesColor(index: number): string {
    return index < 0 ? "var(--draft-other)" : `var(--draft-series-${index + 1})`;
}

function pickRange(value: unknown): void {
    if (RANGES.includes(value as Range)) range.value = value as Range;
}
</script>

<template>
    <div class="stats-r1" data-stats-r1>
        <header class="stats-r1__bar">
            <Tabs v-model="tab" :items="tabs" aria-label="统计" :baseline="false" />
            <SegmentedControl :model-value="range" :options="rangeOptions" size="sm" aria-label="时间范围" @update:model-value="pickRange" />
        </header>

        <Transition name="nb-ui-switch" mode="out-in">
            <div v-if="tab === 'writing'" key="writing" class="stats-r1__page">
                <dl class="stats-r1__tiles">
                    <div v-for="tile in writingTiles" :key="tile.key" class="stats-r1__tile">
                        <dt>{{ tile.label }}</dt>
                        <dd>
                            <strong>{{ tile.value }}</strong>
                            <span>{{ tile.note }}</span>
                        </dd>
                    </div>
                </dl>

                <FitHeatmap :today="TODAY" :cell="wordCell" :legend="{none: '没打开作品', zero: '没有增加'}" :title="(weeks) => (weeks === 0 ? '近一年' : `近 ${weeks} 周`)" />

                <section class="stats-r1__block">
                    <h3 class="stats-r1__title">
                        {{ UNIT_TITLES[unit] }}
                        <span v-if="netAverage !== null" class="stats-r1__title-note">虚线是平均 {{ grouped.format(netAverage) }} 字</span>
                    </h3>
                    <DraftChart v-if="netBuckets.some((bucket) => bucket.value !== null)" :build="netOption" :label="UNIT_TITLES[unit]" :height="200" />
                    <p v-else class="stats-r1__empty">这段时间没有打开作品</p>
                </section>

                <div class="stats-r1__split">
                    <section class="stats-r1__block">
                        <h3 class="stats-r1__title">按作品</h3>
                        <ul v-if="projects.length > 0" class="stats-r1__projects">
                            <li v-for="project in projects" :key="project.project">
                                <span class="stats-r1__project-name">{{ project.name }}</span>
                                <span class="stats-r1__meter"><i :style="{width: `${project.share * 100}%`}" :data-negative="project.added < 0" /></span>
                                <span class="stats-r1__project-value">{{ words$(project.added) }}</span>
                                <span class="stats-r1__project-total">共 {{ compact(project.total) }} 字</span>
                            </li>
                        </ul>
                        <p v-else class="stats-r1__empty">这段时间没有打开作品</p>
                    </section>
                    <section class="stats-r1__block">
                        <h3 class="stats-r1__title">周几写得多</h3>
                        <p v-if="weekdays.every((day) => day.value === null)" class="stats-r1__empty">这段时间没有打开作品</p>
                        <ol v-else class="stats-r1__weekdays">
                            <li v-for="day in weekdays" :key="day.name" :title="day.value === null ? '没打开作品' : `平均 ${words$(day.value)}`">
                                <span class="stats-r1__weekday-bar"><i :style="{height: `${day.share * 100}%`}" /></span>
                                <span>{{ day.name }}</span>
                            </li>
                        </ol>
                    </section>
                </div>
            </div>

            <div v-else key="models" class="stats-r1__page">
                <dl class="stats-r1__tiles">
                    <div v-for="tile in modelTiles" :key="tile.key" class="stats-r1__tile">
                        <dt>{{ tile.label }}</dt>
                        <dd>
                            <strong :title="tile.value">{{ tile.value }}</strong>
                            <span>{{ tile.note }}</span>
                        </dd>
                    </div>
                </dl>

                <FitHeatmap :today="TODAY" :cell="modelCell" :legend="{none: '没用模型', zero: '没有 token'}" :title="(weeks) => (weeks === 0 ? '近一年' : `近 ${weeks} 周`)" />

                <section class="stats-r1__block">
                    <div class="stats-r1__block-head">
                        <h3 class="stats-r1__title">{{ unit === "day" ? "每日用量" : unit === "week" ? "每周用量" : "每月用量" }}</h3>
                        <SegmentedControl v-model="metric" :options="METRIC_OPTIONS" size="xs" aria-label="按什么画" />
                    </div>
                    <template v-if="rows.length > 0">
                        <ul class="stats-r1__legend">
                            <li v-for="item in legend" :key="item.name"><i :style="{background: seriesColor(item.index)}" />{{ item.name }}</li>
                        </ul>
                        <DraftChart :build="usageOption" label="按模型的用量" :height="200" />
                        <div class="stats-r1__shares">
                            <div v-for="share in shares" :key="share.key" class="stats-r1__share">
                                <span>{{ share.label }}</span>
                                <span class="stats-r1__share-bar">
                                    <i v-for="part in share.parts" :key="part.key" :style="{width: `${part.share * 100}%`, background: seriesColor(part.index)}" :title="`${part.key === 'other' ? '其他' : modelName(part.key)} ${percent(part.share)}`" />
                                </span>
                            </div>
                        </div>
                    </template>
                    <p v-else class="stats-r1__empty">这段时间没有用模型</p>
                </section>

                <section v-if="rows.length > 0" class="stats-r1__block">
                    <Table :columns="columns" :rows="tableRows" row-key="key" density="compact" nowrap :hoverable="false">
                        <template #cell-name="{row}">
                            <span class="stats-r1__model" :data-total="row.total">
                                <i v-if="!row.total" :style="{background: seriesColor(row.index)}" />{{ row.name }}
                            </span>
                        </template>
                        <template #cell-failure="{row}">
                            <span :class="{'stats-r1__warn': row.failureHigh}">{{ row.failure }}</span>
                        </template>
                        <template #cell-cost="{row}">
                            <span :class="{'stats-r1__strong': row.total}">{{ row.cost }}</span>
                        </template>
                    </Table>
                </section>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.stats-r1 {
    --draft-series-1: #2a78d6;
    --draft-series-2: #eb6834;
    --draft-series-3: #1baf7a;
    --draft-series-4: #eda100;
    --draft-other: #b5aea3;
    --draft-negative: #c8622f;

    container-type: inline-size;
    box-sizing: border-box;
    width: 100%;
    max-width: 920px;
    margin: 0 auto;
    padding: var(--space-6) var(--space-7) var(--space-8);
    color: var(--text-main);
    font-variant-numeric: tabular-nums;
}

:root[data-nb-appearance="dark"] .stats-r1 {
    --draft-series-1: #3987e5;
    --draft-series-2: #d95926;
    --draft-series-3: #199e70;
    --draft-series-4: #c98500;
    --draft-other: #6f6a63;
    --draft-negative: #d97a4a;
}

.stats-r1__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    margin-bottom: var(--space-7);
    border-bottom: var(--border-w) solid var(--divider);
}

.stats-r1__bar > :last-child {
    margin-bottom: var(--space-3);
}

.stats-r1__page {
    display: flex;
    flex-direction: column;
    gap: var(--space-8);
}

.stats-r1__tiles {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    margin: 0;
}

.stats-r1__tile {
    min-width: 0;
    padding: 0 var(--space-5);
    border-left: var(--border-w) solid var(--divider);
}

.stats-r1__tile:first-child {
    padding-left: 0;
    border-left: none;
}

.stats-r1__tile dt {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.stats-r1__tile dd {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: var(--space-2) 0 0;
}

.stats-r1__tile strong {
    overflow: hidden;
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: 1.25;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.stats-r1__tile span {
    min-height: 1.5em;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.stats-r1__block {
    min-width: 0;
}

.stats-r1__block-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    margin-bottom: var(--space-3);
}

.stats-r1__block-head .stats-r1__title {
    margin: 0;
}

.stats-r1__title {
    margin: 0 0 var(--space-4);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.stats-r1__title-note {
    margin-left: var(--space-4);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.stats-r1__empty {
    margin: 0;
    padding: var(--space-8) 0;
    text-align: center;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.stats-r1__split {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: var(--space-8);
}

.stats-r1__projects {
    display: grid;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
}

.stats-r1__projects li {
    display: grid;
    grid-template-columns: minmax(4em, 8em) minmax(0, 1fr) auto auto;
    align-items: center;
    gap: var(--space-4);
    font-size: var(--text-sm);
}

.stats-r1__project-name {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.stats-r1__meter {
    height: 6px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}

.stats-r1__meter i {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--accent-main);
    transition: width var(--motion-base) var(--ease-layout);
}

.stats-r1__meter i[data-negative="true"] {
    background: var(--draft-negative);
}

.stats-r1__project-total {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.stats-r1__weekdays {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
}

.stats-r1__weekdays li {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.stats-r1__weekday-bar {
    display: flex;
    align-items: flex-end;
    width: 100%;
    max-width: 18px;
    height: 64px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.stats-r1__weekday-bar i {
    display: block;
    width: 100%;
    border-radius: 2px;
    background: color-mix(in srgb, var(--accent-main) 70%, transparent);
    transition: height var(--motion-base) var(--ease-layout);
}

.stats-r1__legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-5);
    margin: 0 0 var(--space-3);
    padding: 0;
    list-style: none;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.stats-r1__legend li,
.stats-r1__model {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}

.stats-r1__legend i,
.stats-r1__model i {
    width: 8px;
    height: 8px;
    border-radius: 2px;
}

.stats-r1__model[data-total="true"] {
    font-weight: var(--weight-strong);
}

.stats-r1__shares {
    display: grid;
    gap: var(--space-3);
    margin-top: var(--space-5);
}

.stats-r1__share {
    display: grid;
    grid-template-columns: 3em minmax(0, 1fr);
    align-items: center;
    gap: var(--space-4);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.stats-r1__share-bar {
    display: flex;
    gap: 2px;
    height: 8px;
    overflow: hidden;
    border-radius: 4px;
}

.stats-r1__share-bar i {
    display: block;
    height: 100%;
    transition: width var(--motion-base) var(--ease-layout);
}

.stats-r1__warn {
    color: var(--status-warning);
}

.stats-r1__strong {
    font-weight: var(--weight-strong);
}

/* 按编辑区的宽度而不是窗口：统计页常和正文并排。 */
@container (max-width: 680px) {
    .stats-r1__tiles {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        row-gap: var(--space-6);
    }

    .stats-r1__tile:nth-child(3) {
        padding-left: 0;
        border-left: none;
    }

    .stats-r1__split {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
