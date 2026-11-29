<script setup lang="ts">
/**
 * w00053 t06 第 1 轮静态稿：编辑区里的“统计”标签页（同名 .md）。从上到下是一行汇总与近一年的热力图、按天的净增字数条形、
 * 按模型的用量表（开发者 2026-11-28 定的注意力排序）。候选只出在汇总的位置与热力图的分档上；样本写死在 samples.ts。
 */
import {SegmentedControl, Table} from "@notnotype/nb-ui/components";
import type {TableColumn} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import {TODAY, USAGE, yearOfDays} from "./samples";
import type {DayRecord, UsageRow} from "./samples";

type Range = "30d" | "1y" | "all";

const props = withDefaults(defineProps<{
    /** “没打开作品”与“打开了没写”的画法：前者只留细框、后者淡底，或反过来前者淡底、后者细框。 */
    marks?: "outline-missing" | "fill-missing";
    /** 热力图分档：这一年自己的四分位，或固定阈值 500、2000、5000 字。 */
    levels?: "quantile" | "fixed";
    /** 样本：一年里常写、刚装上只有零星几天、清除之后什么都没有。 */
    data?: "typical" | "sparse" | "empty";
    /** 条形与用量表的范围；默认近 30 天。 */
    range?: Range;
}>(), {marks: "outline-missing", levels: "fixed", data: "typical", range: "30d"});

const range = ref<Range>(props.range);
watch(() => props.range, (value) => { range.value = value; });

const RANGE_OPTIONS = [
    {value: "30d", label: "近 30 天"},
    {value: "1y", label: "近一年"},
    {value: "all", label: "全部"},
];
const RANGE_LABEL: Record<Range, string> = {"30d": "近 30 天", "1y": "近一年", all: "全部"};

const days = computed<DayRecord[]>(() => {
    if (props.data === "empty") return yearOfDays(371).map((day) => ({...day, added: null, total: null}));
    return yearOfDays(371, props.data === "sparse" ? "sparse" : "typical");
});

// 汇总 ---------------------------------------------------------------------------------------------------------------

const integer = new Intl.NumberFormat("zh-CN");
const signed = (value: number): string => (value > 0 ? `+${integer.format(value)}` : integer.format(value));
const sumAdded = (list: DayRecord[]): number | null => {
    const known = list.filter((day) => day.added !== null);
    return known.length === 0 ? null : known.reduce((sum, day) => sum + (day.added ?? 0), 0);
};

const show = (value: number | null): string => (value === null ? "—" : signed(value));

/**
 * 汇总与热力图同属固定的时间段（今天、本周、近一年），不随下面的范围变：范围控件只管它下面的条形与用量表。
 * 不放“总字数”：每天的总字数只加当天打开过的作品（Spec 输出 8），拿最近一天的当总字数，没打开大部头的那天会断崖。
 */
const summaryItems = computed(() => {
    const list = days.value;
    const today = list[list.length - 1];
    const weekday = (new Date(`${TODAY}T00:00:00Z`).getUTCDay() + 6) % 7;
    const week = list.slice(list.length - 1 - weekday);
    return [
        {key: "today", label: "今天", value: show(today?.added ?? null)},
        {key: "week", label: "本周", value: show(sumAdded(week))},
        {key: "year", label: "近一年", value: show(sumAdded(list.slice(-365)))},
    ];
});

const rangeSpan = computed(() => (range.value === "30d" ? days.value.slice(-30) : range.value === "1y" ? days.value.slice(-365) : days.value));
const rangeAdded = computed(() => show(sumAdded(rangeSpan.value)));

const describe = (label: string, added: number | null, total: number | null): string => {
    if (added === null) return `${label}\n没有打开作品`;
    const change = added === 0 ? "字数没有变" : added > 0 ? `净增 ${integer.format(added)} 字` : `净减 ${integer.format(-added)} 字`;
    return `${label}\n${change}\n当天打开的作品共 ${integer.format(total ?? 0)} 字`;
};

// 热力图 -------------------------------------------------------------------------------------------------------------

type Cell = {date: string; level: "none" | "zero" | 1 | 2 | 3 | 4; title: string};

/** 每列一周，周一在上；最右一列是本周，今天之后的格子不画。 */
const weeks = computed<(Cell | null)[][]>(() => {
    const list = days.value;
    const positive = list.flatMap((day) => (day.added !== null && day.added > 0 ? [day.added] : [])).sort((a, b) => a - b);
    const quantile = (q: number): number => positive[Math.min(positive.length - 1, Math.floor(q * positive.length))] ?? 0;
    const cuts = props.levels === "fixed" ? [500, 2000, 5000] : [quantile(0.25), quantile(0.5), quantile(0.75)];
    const levelOf = (added: number | null): Cell["level"] => {
        if (added === null) return "none";
        if (added <= 0) return "zero";
        if (added < cuts[0]!) return 1;
        if (added < cuts[1]!) return 2;
        if (added < cuts[2]!) return 3;
        return 4;
    };
    const todayWeekday = (new Date(`${TODAY}T00:00:00Z`).getUTCDay() + 6) % 7;
    const visible = list.slice(-(52 * 7 + todayWeekday + 1));
    const columns: (Cell | null)[][] = [];
    visible.forEach((day, index) => {
        if (index % 7 === 0) columns.push([]);
        const title = describe(day.date, day.added, day.total);
        columns[columns.length - 1]!.push({date: day.date, level: levelOf(day.added), title});
    });
    const last = columns[columns.length - 1]!;
    while (last.length < 7) last.push(null);
    return columns;
});

/** 月份标签放在这个月第一天所在的那一列上方。 */
const monthLabels = computed(() => weeks.value.flatMap((week, column) => {
    const first = week.find((cell) => cell?.date.endsWith("-01"));
    return first ? [{column, label: `${String(Number(first.date.slice(5, 7)))}月`}] : [];
}));

// 条形 ---------------------------------------------------------------------------------------------------------------

type Bar = {key: string; label: string; added: number | null; total: number | null};

type Unit = "day" | "week" | "month";

/** 一根条代表多长：近 30 天按天；近一年按周；全部按跨度，90 天内按天、两年内按周、再长按月。合并后有一天交过数就算有数。 */
const unit = computed<Unit>(() => {
    if (range.value === "30d") return "day";
    if (range.value === "1y") return "week";
    const span = days.value.length;
    return span <= 90 ? "day" : span <= 730 ? "week" : "month";
});
const UNIT_TITLE: Record<Unit, string> = {day: "每日净增", week: "每周净增", month: "每月净增"};

const bars = computed<Bar[]>(() => {
    const span = rangeSpan.value;
    if (unit.value === "day") return span.map((day) => ({key: day.date, label: day.date.slice(5), added: day.added, total: day.total}));
    const groups = new Map<string, DayRecord[]>();
    // 按周时以今天所在的周为最后一组往前切，最后一根总是本周。
    const offset = (7 - (span.length % 7)) % 7;
    span.forEach((day, index) => {
        const key = unit.value === "week" ? `w${String(Math.floor((index + offset) / 7))}` : day.date.slice(0, 7);
        groups.set(key, [...(groups.get(key) ?? []), day]);
    });
    return [...groups.entries()].map(([key, group]) => ({
        key,
        label: unit.value === "week" ? `${group[0]!.date.slice(5)} 起` : `${String(Number(key.slice(5)))}月`,
        added: sumAdded(group),
        total: [...group].reverse().find((day) => day.total !== null)?.total ?? null,
    }));
});

const CHART_H = 140;
const CHART_W = 760;
const chart = computed(() => {
    const values = bars.value.flatMap((bar) => (bar.added === null ? [] : [bar.added]));
    const max = Math.max(1, ...values);
    const min = Math.min(0, ...values);
    const step = niceStep(max);
    const top = Math.ceil(max / step) * step;
    const bottom = min < 0 ? -Math.ceil(-min / step) * step : 0;
    const scale = CHART_H / (top - bottom);
    const zeroY = top * scale;
    const slot = CHART_W / bars.value.length;
    const width = Math.max(2, Math.min(18, slot - 2));
    return {
        zeroY,
        grid: [top, top / 2, ...(bottom < 0 ? [bottom] : [])].map((value) => ({value, y: (top - value) * scale})),
        bars: bars.value.map((bar, index) => {
            const x = index * slot + (slot - width) / 2;
            if (bar.added === null) return {...bar, x, width, y: zeroY, height: 0, kind: "none" as const};
            if (bar.added === 0) return {...bar, x, width, y: zeroY - 1, height: 2, kind: "zero" as const};
            const height = Math.max(2, Math.abs(bar.added) * scale);
            return {...bar, x, width, y: bar.added > 0 ? zeroY - height : zeroY, height, kind: bar.added > 0 ? "up" as const : "down" as const};
        }),
        ticks: bars.value.flatMap((bar, index) => (index % Math.ceil(bars.value.length / 6) === 0 ? [{x: index * slot + slot / 2, label: bar.label.replace(" 起", "")}] : [])),
    };
});

function niceStep(max: number): number {
    const raw = max / 2;
    const power = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 5, 10].map((unit) => unit * power).find((value) => value >= raw) ?? raw;
}

const barTitle = (bar: Bar): string => describe(bar.label, bar.added, bar.total);

const hasBars = computed(() => bars.value.some((bar) => bar.added !== null));

// 用量表 -------------------------------------------------------------------------------------------------------------

const compact = new Intl.NumberFormat("zh-CN", {notation: "compact", maximumFractionDigits: 1});
type UsageCells = {model: string; requests: string; failures: string; input: string; inputNote: string; output: string; cost: string; costNote: string};

const usageRows = computed<UsageCells[]>(() => {
    if (props.data === "empty") return [];
    const factor = range.value === "30d" ? 0.18 : range.value === "1y" ? 0.92 : 1;
    const scaled = (value: number): number => Math.round(value * factor);
    const rows: UsageRow[] = USAGE.map((row) => ({...row, requests: scaled(row.requests), failures: scaled(row.failures), input: scaled(row.input), output: scaled(row.output), cacheRead: scaled(row.cacheRead), cacheWrite: scaled(row.cacheWrite), cost: row.cost === null ? null : row.cost * factor, unpriced: scaled(row.unpriced)}));
    return rows.map((row) => ({
        model: row.model,
        requests: integer.format(row.requests),
        failures: row.failures === 0 ? "" : integer.format(row.failures),
        input: compact.format(row.input),
        // 缓存读写是输入的一部分，放进悬停，不单占一列。
        inputNote: `${integer.format(row.input)}\n其中缓存读 ${integer.format(row.cacheRead)}，缓存写 ${integer.format(row.cacheWrite)}`,
        output: compact.format(row.output),
        // 一部分请求没有单价：金额后加“+”，悬停写明没算进去的次数；全部没有单价写“—”。
        cost: row.cost === null ? "—" : `$${row.cost.toFixed(2)}${row.unpriced > 0 ? "+" : ""}`,
        costNote: row.unpriced === 0 ? "" : row.cost === null ? "没有单价" : `${integer.format(row.unpriced)} 次请求没有单价，没有算进去`,
    }));
});

const USAGE_COLUMNS: TableColumn<UsageCells>[] = [
    {key: "model", label: "模型"},
    {key: "requests", label: "请求", align: "right", width: "72px"},
    {key: "failures", label: "失败", align: "right", width: "56px"},
    {key: "input", label: "输入", align: "right", width: "80px"},
    {key: "output", label: "输出", align: "right", width: "80px"},
    {key: "cost", label: "估算费用", align: "right", width: "96px"},
];
</script>

<template>
    <div class="stats-draft" :data-marks="marks">
        <section class="stats-draft__top" aria-label="写作日历">
            <dl class="stats-draft__summary">
                <div v-for="item in summaryItems" :key="item.key" class="stats-draft__figure" :data-figure="item.key">
                    <dt>{{ item.label }}</dt>
                    <dd>{{ item.value }}</dd>
                </div>
            </dl>
            <div class="stats-draft__heatmap-scroll">
                <div class="stats-draft__heatmap">
                    <div class="stats-draft__months" aria-hidden="true">
                        <span v-for="month in monthLabels" :key="month.column" :style="{gridColumnStart: month.column + 1}">{{ month.label }}</span>
                    </div>
                    <div class="stats-draft__weekdays" aria-hidden="true">
                        <span>一</span><span></span><span>三</span><span></span><span>五</span><span></span><span></span>
                    </div>
                    <div class="stats-draft__grid" role="img" aria-label="近一年每天的净增字数">
                        <div v-for="(week, column) in weeks" :key="column" class="stats-draft__week">
                            <span
                                v-for="(cell, row) in week"
                                :key="row"
                                class="stats-draft__cell"
                                :data-level="cell?.level ?? 'future'"
                                :title="cell?.title"
                            ></span>
                        </div>
                    </div>
                    <div class="stats-draft__legend" aria-hidden="true">
                        <span class="stats-draft__legend-item"><span class="stats-draft__cell" data-level="none"></span>没打开作品</span>
                        <span class="stats-draft__legend-item"><span class="stats-draft__cell" data-level="zero"></span>没有增加</span>
                        <span class="stats-draft__legend-scale">
                            少
                            <span v-for="level in [1, 2, 3, 4]" :key="level" class="stats-draft__cell" :data-level="level"></span>
                            多
                        </span>
                    </div>
                </div>
            </div>
        </section>

        <div class="stats-draft__range">
            <p class="stats-draft__range-total"><span>{{ RANGE_LABEL[range] }}净增</span><strong>{{ rangeAdded }}</strong><span v-if="rangeAdded !== '—'">字</span></p>
            <SegmentedControl v-model="range" :options="RANGE_OPTIONS" size="sm" aria-label="时间范围" />
        </div>

        <section class="stats-draft__section" aria-labelledby="stats-draft-words">
            <h3 id="stats-draft-words" class="stats-draft__title">{{ UNIT_TITLE[unit] }}</h3>
            <div class="stats-draft__chart">
                <svg v-if="hasBars" :viewBox="`-44 -8 ${CHART_W + 52} ${CHART_H + 30}`" class="stats-draft__svg" role="img" aria-label="按天的净增字数">
                    <g class="stats-draft__axis">
                        <template v-for="line in chart.grid" :key="line.value">
                            <line :x1="0" :x2="CHART_W" :y1="line.y" :y2="line.y" />
                            <text :x="-8" :y="line.y + 4" text-anchor="end">{{ integer.format(line.value) }}</text>
                        </template>
                        <line class="stats-draft__baseline" :x1="0" :x2="CHART_W" :y1="chart.zeroY" :y2="chart.zeroY" />
                        <text v-for="tick in chart.ticks" :key="tick.x" :x="tick.x" :y="CHART_H + 20" text-anchor="middle">{{ tick.label }}</text>
                    </g>
                    <rect
                        v-for="bar in chart.bars"
                        :key="bar.key"
                        class="stats-draft__bar"
                        :data-kind="bar.kind"
                        :x="bar.x"
                        :y="bar.y"
                        :width="bar.width"
                        :height="bar.height"
                        rx="2"
                    ><title>{{ barTitle(bar) }}</title></rect>
                </svg>
                <p v-else class="stats-draft__empty">这段时间没有记下字数</p>
            </div>
        </section>

        <section class="stats-draft__section" aria-labelledby="stats-draft-models">
            <h3 id="stats-draft-models" class="stats-draft__title">模型用量</h3>
            <Table :columns="USAGE_COLUMNS" :rows="usageRows" row-key="model" density="compact" nowrap :hoverable="false">
                <!-- 与条形区的空态同一种写法：一行淡字，不配图标。 -->
                <template #empty>
                    <p class="stats-draft__empty">这段时间没有用过模型</p>
                </template>
                <template #cell-model="{value}">
                    <span class="stats-draft__model">{{ value }}</span>
                </template>
                <template #cell-input="{row, value}">
                    <span :title="row.inputNote">{{ value }}</span>
                </template>
                <template #cell-cost="{row, value}">
                    <span :title="row.costNote || undefined" :class="{'stats-draft__partial': row.costNote !== ''}">{{ value }}</span>
                </template>
            </Table>
        </section>
    </div>
</template>

<style scoped>
.stats-draft {
    box-sizing: border-box;
    width: 100%;
    max-width: 880px;
    margin: 0 auto;
    padding: var(--space-8) var(--space-7);
    color: var(--text-main);
    font-variant-numeric: tabular-nums;
}

.stats-draft__top {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
}

.stats-draft__summary {
    display: flex;
    gap: var(--space-8);
    margin: 0;
}

.stats-draft__figure dt {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.stats-draft__figure dd {
    margin: var(--space-2) 0 0;
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: 1.2;
}

/* 编辑区窄时热力图横向滚动，停在最右（最近）；产品里由组件在挂载时滚到底。 */
.stats-draft__heatmap-scroll {
    min-width: 0;
    overflow-x: auto;
}

.stats-draft__heatmap {
    display: grid;
    grid-template-columns: 20px auto;
    grid-template-rows: auto auto auto;
    gap: var(--space-2) var(--space-3);
    width: max-content;
}

.stats-draft__months {
    grid-column: 2;
    display: grid;
    grid-auto-flow: column;
    grid-template-columns: repeat(53, 15px);
    font-size: var(--text-2xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.stats-draft__weekdays {
    grid-column: 1;
    display: grid;
    grid-template-rows: repeat(7, 15px);
    font-size: var(--text-2xs);
    line-height: 12px;
    color: var(--text-muted);
}

.stats-draft__grid {
    display: flex;
    gap: 3px;
}

.stats-draft__week {
    display: grid;
    grid-template-rows: repeat(7, 12px);
    gap: 3px;
}

.stats-draft__cell {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 2px;
    box-sizing: border-box;
}

/* 候选 outline-missing：没打开作品只留一圈细框，打开了没增加是淡底。fill-missing 反过来。 */
.stats-draft[data-marks="outline-missing"] .stats-draft__cell[data-level="none"],
.stats-draft[data-marks="fill-missing"] .stats-draft__cell[data-level="zero"] {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 22%, transparent);
}

.stats-draft[data-marks="outline-missing"] .stats-draft__cell[data-level="zero"],
.stats-draft[data-marks="fill-missing"] .stats-draft__cell[data-level="none"] {
    background: color-mix(in srgb, var(--text-main) 9%, transparent);
}

.stats-draft__cell[data-level="1"] { background: color-mix(in srgb, var(--accent-main) 28%, var(--bg-panel)); }
.stats-draft__cell[data-level="2"] { background: color-mix(in srgb, var(--accent-main) 50%, var(--bg-panel)); }
.stats-draft__cell[data-level="3"] { background: color-mix(in srgb, var(--accent-main) 74%, var(--bg-panel)); }
.stats-draft__cell[data-level="4"] { background: var(--accent-main); }

.stats-draft__legend {
    grid-column: 2;
    display: flex;
    justify-content: flex-end;
    gap: var(--space-6);
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.stats-draft__legend-item,
.stats-draft__legend-scale {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}

.stats-draft__legend-scale .stats-draft__cell:first-of-type {
    margin-left: var(--space-1);
}

.stats-draft__range {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: var(--space-8) 0 var(--space-5);
    padding-top: var(--space-6);
    border-top: var(--border-w) solid var(--divider);
}

.stats-draft__range-total {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.stats-draft__range-total strong {
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.stats-draft__section + .stats-draft__section {
    margin-top: var(--space-8);
}

.stats-draft__title {
    margin: 0 0 var(--space-5);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.stats-draft__chart {
    min-height: 170px;
}

.stats-draft__svg {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
}

.stats-draft__axis line {
    stroke: var(--divider);
    stroke-width: 1;
}

.stats-draft__axis .stats-draft__baseline {
    stroke: var(--text-muted);
}

.stats-draft__axis text {
    fill: var(--text-muted);
    font-size: 11px;
}

.stats-draft__bar[data-kind="up"] { fill: var(--accent-main); }
.stats-draft__bar[data-kind="down"] { fill: color-mix(in srgb, var(--text-main) 32%, transparent); }
.stats-draft__bar[data-kind="zero"] { fill: color-mix(in srgb, var(--text-main) 32%, transparent); }

.stats-draft__empty {
    margin: 0;
    padding: var(--space-8) 0;
    text-align: center;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.stats-draft__model {
    color: var(--text-main);
}

.stats-draft__partial {
    text-decoration: underline dotted var(--text-muted);
    text-underline-offset: 3px;
}
</style>
