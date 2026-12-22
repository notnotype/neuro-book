/**
 * 统计视图的计算（docs/specs/stats/local.md 输出 8、13）：从只读接口读到的日记录算出汇总、热力图、条形与用量表。只是纯函数，不碰
 * Vue 与远程合同；组件与测试共用。日期都是本机日 `YYYY-MM-DD`，彼此的先后与间隔按 `dayNumber`（日历日序号）算，不经 `Date` 的本地
 * 时区，跨夏令时的那天不会差一天。
 */

import type {USAGE_METRICS as DeclaredUsageMetrics} from "nbook/plugins/models/shared/usage";
import type {WORD_METRICS as DeclaredWordMetrics} from "nbook/plugins/projects/shared/word-metrics";

import {dayNumber, dayOfNumber, OVERFLOW_LABEL} from "../shared/contracts";
import type {LocalDay, StatsDay} from "../shared/contracts";

/**
 * 要读的字数与模型用量指标的 id。声明在项目与模型插件里（不在它们的 `shared/contracts.ts`），跨插件在运行时只能引对方的合同，所以
 * 这里写字面量，类型取声明方的常量：两边对不上时类型检查不过。
 */
const WORD_METRICS: typeof DeclaredWordMetrics = {
    added: "nbook.projects.words-added",
    total: "nbook.projects.words-total",
};
const USAGE_METRICS: typeof DeclaredUsageMetrics = {
    requests: "nbook.models.model-requests",
    failures: "nbook.models.model-failures",
    input: "nbook.models.input-tokens",
    output: "nbook.models.output-tokens",
    cacheRead: "nbook.models.cache-read-tokens",
    cacheWrite: "nbook.models.cache-write-tokens",
    cost: "nbook.models.cost-micro-usd",
    unpriced: "nbook.models.unpriced-requests",
    incomplete: "nbook.models.incomplete-usage-requests",
};

/** 整页的时间范围（t09 决定 2）：近 7 天、近 30 天、近一年、全部；热力图不随它。 */
export type StatsRange = "7d" | "30d" | "1y" | "all";
export const STATS_RANGES: ReadonlyArray<StatsRange> = ["7d", "30d", "1y", "all"];

/**
 * 一次读今天往前多少天（含今天）：热力图从 52 周前那一周的周一画到今天，最多 52 × 7 + 7 = 371 天；近 30 天与近一年都在里面。
 */
export const YEAR_READ_DAYS = 371;
/** “全部”从这一天读起；服务端从记下的最早一天开始扫，不会真的走过半个世纪。 */
export const ALL_FROM: LocalDay = "1970-01-01";

/** 热力图四档的下界（决定 5）：1 到 499 是第 1 档，500 到 1,999 第 2 档，2,000 到 4,999 第 3 档，5,000 以上第 4 档。 */
export const LEVEL_THRESHOLDS = [500, 2000, 5000] as const;

/** 一天的字数：当天交过数的项目相加（输出 8）。 */
export interface DayWords {
    readonly day: LocalDay;
    readonly added: number;
    readonly total: number;
}

/** 本机日在日历上的序号；读数与计算只经合法的日期，不合法时抛错（调用方的程序错误）。 */
function numberOf(day: LocalDay): number {
    const value = dayNumber(day);
    if (value === null) throw new Error(`not a local day: ${day}`);
    return value;
}

/** 一周的第几天，周一为 0。1970-01-01（序号 0）是周四。 */
function weekdayOf(value: number): number {
    return (((value + 3) % 7) + 7) % 7;
}

export function shiftDay(day: LocalDay, by: number): LocalDay {
    return dayOfNumber(numberOf(day) + by);
}

/** 读数的起点：今天往前 `YEAR_READ_DAYS - 1` 天。 */
export function yearReadFrom(today: LocalDay): LocalDay {
    return shiftDay(today, -(YEAR_READ_DAYS - 1));
}

const sumLabels = (values: Readonly<Record<string, number>> | undefined): number => Object.values(values ?? {}).reduce((sum, value) => sum + value, 0);
const hasLabels = (values: Readonly<Record<string, number>> | undefined): boolean => values !== undefined && Object.keys(values).length > 0;

/**
 * 每天的字数，按日期。两个指标的标签是项目：只加当天交过数的项目，不把别的日子的总数往后带（输出 8）；当天没有任何项目交过字数的
 * 日子不在表里（缺测）。只有模型用量、没有字数的日子同样缺测。
 */
export function dayWords(days: ReadonlyArray<StatsDay>): ReadonlyMap<LocalDay, DayWords> {
    const words = new Map<LocalDay, DayWords>();
    for (const {day, metrics} of days) {
        const added = metrics[WORD_METRICS.added];
        const total = metrics[WORD_METRICS.total];
        if (!hasLabels(added) && !hasLabels(total)) continue;
        words.set(day, {day, added: sumLabels(added), total: sumLabels(total)});
    }
    return words;
}

/** `from` 到 `to`（含两端）之间有数的日子的净增之和；一天也没有时为 null（显示“—”）。 */
export function sumAdded(words: ReadonlyMap<LocalDay, DayWords>, from: LocalDay, to: LocalDay): number | null {
    const start = numberOf(from);
    const end = numberOf(to);
    let sum: number | null = null;
    for (const entry of words.values()) {
        const at = numberOf(entry.day);
        if (at >= start && at <= end) sum = (sum ?? 0) + entry.added;
    }
    return sum;
}

export interface Summary {
    readonly today: number | null;
    readonly week: number | null;
    readonly year: number | null;
}

/** 汇总（输出 13）：今天、本周（周一起到今天）、近一年（含今天的 365 天）。 */
export function summarize(words: ReadonlyMap<LocalDay, DayWords>, today: LocalDay): Summary {
    const monday = shiftDay(today, -weekdayOf(numberOf(today)));
    return {
        today: words.get(today)?.added ?? null,
        week: sumAdded(words, monday, today),
        year: sumAdded(words, shiftDay(today, -364), today),
    };
}

// ---------- 热力图 ----------

/** 格子的深浅：`none` 缺测（只留细框），`zero` 打开过作品但净增为零或为负（淡底），1 到 4 是四档。 */
export type HeatLevel = "none" | "zero" | 1 | 2 | 3 | 4;

/** 写作热力图的档位：固定阈值（`LEVEL_THRESHOLDS`）。 */
export function levelOf(words: DayWords | undefined): HeatLevel {
    return levelFor(words?.added ?? null, LEVEL_THRESHOLDS);
}

export interface HeatCell {
    readonly day: LocalDay;
    readonly level: HeatLevel;
}

export interface HeatWeek {
    /** 这一列的周一。 */
    readonly monday: LocalDay;
    /** 周一到周日七格；今天之后的为 null（不画）。 */
    readonly cells: ReadonlyArray<HeatCell | null>;
}

/** 画满一年的列数：今天所在的周加前 52 周。 */
export const FULL_WEEKS = 53;

/** 热力图的周列：`weeks` 列（缺省画满一年），最后一列是本周，周一在上；格子的档位由调用方按那一天给（输出 13）。 */
export function heatmapWeeks(today: LocalDay, weeks: number, levelAt: (day: LocalDay) => HeatLevel): HeatWeek[] {
    const end = numberOf(today);
    const lastMonday = end - weekdayOf(end);
    const columns: HeatWeek[] = [];
    for (let column = weeks - 1; column >= 0; column -= 1) {
        const monday = lastMonday - column * 7;
        const cells: Array<HeatCell | null> = [];
        for (let row = 0; row < 7; row += 1) {
            const at = monday + row;
            if (at > end) {
                cells.push(null);
                continue;
            }
            const day = dayOfNumber(at);
            cells.push({day, level: levelAt(day)});
        }
        columns.push({monday: dayOfNumber(monday), cells});
    }
    return columns;
}

/** 格子的尺寸与间隔、左边星期一列的宽度（像素）。 */
export const HEAT_CELL = {max: 12, min: 10, gap: 3, label: 28} as const;

/**
 * 热力图按容器宽度排版（输出 13）：放得下一年时格子在 `min` 到 `max` 之间取最大的；放不下就固定在 `min`，从左边去掉早的周（至少留 4 列）。
 * 宽度还没量到（`null`）时按画满一年、最大格子排。
 */
export function heatmapGeometry(width: number | null): {readonly size: number; readonly weeks: number} {
    if (width === null) return {size: HEAT_CELL.max, weeks: FULL_WEEKS};
    const room = Math.max(0, width - HEAT_CELL.label);
    const fitted = Math.floor((room + HEAT_CELL.gap) / FULL_WEEKS - HEAT_CELL.gap);
    if (fitted >= HEAT_CELL.min) return {size: Math.min(HEAT_CELL.max, fitted), weeks: FULL_WEEKS};
    return {size: HEAT_CELL.min, weeks: Math.max(4, Math.floor((room + HEAT_CELL.gap) / (HEAT_CELL.min + HEAT_CELL.gap)))};
}

/** 按三个阈值分档：null 是缺测，零与负是淡底。 */
export function levelFor(value: number | null, thresholds: readonly [number, number, number]): HeatLevel {
    if (value === null) return "none";
    if (value <= 0) return "zero";
    if (value < thresholds[0]) return 1;
    if (value < thresholds[1]) return 2;
    if (value < thresholds[2]) return 3;
    return 4;
}

/** 月份标签放在含这个月 1 日的那一列上方；`month` 是那个 1 日。 */
export function monthStarts(weeks: ReadonlyArray<HeatWeek>): Array<{readonly column: number; readonly month: LocalDay}> {
    return weeks.flatMap((week, column) => {
        const first = week.cells.find((cell) => cell !== null && cell.day.endsWith("-01"));
        return first === undefined || first === null ? [] : [{column, month: first.day}];
    });
}

// ---------- 条形 ----------

export type BarUnit = "day" | "week" | "month";

export interface Bar {
    /** 这一根的起始日，也是它的键（`data-stats-bar`）：按天是那一天，按周、按月是这段在范围里的第一天。 */
    readonly key: LocalDay;
    readonly from: LocalDay;
    readonly to: LocalDay;
    /** 这段里有数的日子的净增之和；整段缺测时为 null（没有条）。 */
    readonly added: number | null;
    /** 这段里最后一个有数的日子打开的作品共多少字；整段缺测时为 null。 */
    readonly total: number | null;
}

export interface BarSeries {
    readonly unit: BarUnit;
    readonly bars: ReadonlyArray<Bar>;
}

/** 范围的第一天：近 7 天、近 30 天、近一年含今天；全部从最早有字数或用量的那天起，一天也没有时只有今天。 */
export function rangeFrom(range: StatsRange, today: LocalDay, earliest: LocalDay | null): LocalDay {
    if (range === "7d") return shiftDay(today, -6);
    if (range === "30d") return shiftDay(today, -29);
    if (range === "1y") return shiftDay(today, -364);
    return earliest === null || numberOf(earliest) > numberOf(today) ? today : earliest;
}

/** 一根条代表多长（输出 13）：近 7 天、近 30 天按天，近一年按周，全部按跨度——90 天内按天、730 天内按周、更长按月。 */
export function barUnit(range: StatsRange, from: LocalDay, today: LocalDay): BarUnit {
    if (range === "7d" || range === "30d") return "day";
    if (range === "1y") return "week";
    const span = numberOf(today) - numberOf(from) + 1;
    return span <= 90 ? "day" : span <= 730 ? "week" : "month";
}

/** 这一天所在段的第一天（不早于范围的第一天）：按周是周一，按月是 1 日。 */
function bucketStart(value: number, unit: BarUnit): number {
    if (unit === "day") return value;
    if (unit === "week") return value - weekdayOf(value);
    return numberOf(`${dayOfNumber(value).slice(0, 7)}-01`);
}

/** 条形：按周时周一起切，最后一根是本周（今天所在的周）；按月时按自然月切。 */
export function barSeries(range: StatsRange, words: ReadonlyMap<LocalDay, DayWords>, today: LocalDay, earliest: LocalDay | null): BarSeries {
    const from = rangeFrom(range, today, earliest);
    const unit = barUnit(range, from, today);
    const start = numberOf(from);
    const end = numberOf(today);
    const bars: Bar[] = [];
    let current: {from: number; to: number; added: number | null; total: number | null} | null = null;
    const close = (): void => {
        if (current === null) return;
        const key = dayOfNumber(current.from);
        bars.push({key, from: key, to: dayOfNumber(current.to), added: current.added, total: current.total});
    };
    for (let at = start; at <= end; at += 1) {
        const bucket = Math.max(start, bucketStart(at, unit));
        if (current === null || current.from !== bucket) {
            close();
            current = {from: bucket, to: at, added: null, total: null};
        }
        current.to = at;
        const entry = words.get(dayOfNumber(at));
        if (entry !== undefined) {
            current.added = (current.added ?? 0) + entry.added;
            current.total = entry.total;
        }
    }
    close();
    return {unit, bars};
}

/** 条形的纵轴：上下沿与刻度。 */
export interface BarAxis {
    readonly top: number;
    /** 没有负数时为 0。 */
    readonly bottom: number;
    /** 从上到下的刻度值，含 0；都是步长的整数倍。 */
    readonly ticks: ReadonlyArray<number>;
}

/**
 * 纵轴的步长取 1、2、5 乘 10 的幂里不小于幅度一半的那个，至少是 1（字数是整数，最大值很小时也不出 0.5 这样的刻度）；
 * 上下沿是步长的整数倍，所以零线两边各至多两格。
 */
export function barAxis(values: ReadonlyArray<number>): BarAxis {
    const max = Math.max(1, ...values);
    const min = Math.min(0, ...values);
    const raw = Math.max(max, -min) / 2;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = Math.max(1, [1, 2, 5, 10].map((unit) => unit * power).find((value) => value >= raw) ?? raw);
    const top = Math.ceil(max / step) * step;
    const bottom = min < 0 ? -Math.ceil(-min / step) * step : 0;
    const ticks: number[] = [];
    for (let value = top; value >= bottom; value -= step) ticks.push(value);
    return {top, bottom, ticks};
}

/** 读到的日记录里最早有字数或模型用量的一天（“全部”的起点）；都没有时为 null。 */
export function earliestDay(days: ReadonlyArray<StatsDay>): LocalDay | null {
    const counted = new Set<string>([WORD_METRICS.added, WORD_METRICS.total, ...Object.values(USAGE_METRICS)]);
    let earliest: number | null = null;
    for (const {day, metrics} of days) {
        if (!Object.entries(metrics).some(([metric, values]) => counted.has(metric) && hasLabels(values))) continue;
        const at = numberOf(day);
        if (earliest === null || at < earliest) earliest = at;
    }
    return earliest === null ? null : dayOfNumber(earliest);
}

// ---------- 用量表 ----------

/** 一个模型在范围里的用量；九个指标都以模型全名为标签（`models/shared/usage.ts`）。 */
export interface UsageRow {
    readonly model: string;
    readonly requests: number;
    readonly failures: number;
    /** 没走缓存的输入 token：不含 `cacheRead` 与 `cacheWrite`，三者相加才是送给模型的全部输入。 */
    readonly input: number;
    readonly output: number;
    readonly cacheRead: number;
    /** 服务商不单独报缓存写时为 0，那部分算在 `input` 里，三者之和不变。 */
    readonly cacheWrite: number;
    /** 有单价的请求的估算费用之和，微美元。 */
    readonly costMicroUsd: number;
    /** 没有单价的请求数。 */
    readonly unpriced: number;
    /** 用量报得不全的请求数（服务商没给 token 数）；表上不单列。 */
    readonly incomplete: number;
}

const USAGE_FIELDS: ReadonlyArray<readonly [Exclude<keyof UsageRow, "model">, string]> = [
    ["requests", USAGE_METRICS.requests],
    ["failures", USAGE_METRICS.failures],
    ["input", USAGE_METRICS.input],
    ["output", USAGE_METRICS.output],
    ["cacheRead", USAGE_METRICS.cacheRead],
    ["cacheWrite", USAGE_METRICS.cacheWrite],
    ["costMicroUsd", USAGE_METRICS.cost],
    ["unpriced", USAGE_METRICS.unpriced],
    ["incomplete", USAGE_METRICS.incomplete],
];

/** `from` 到 `to` 之间每个用过的模型一行，费用多的在前，同费用请求多的在前，再同按名字（输出 13 的用量表）。 */
export function usageRows(days: ReadonlyArray<StatsDay>, from: LocalDay, to: LocalDay): UsageRow[] {
    const start = numberOf(from);
    const end = numberOf(to);
    const rows = new Map<string, Record<Exclude<keyof UsageRow, "model">, number>>();
    for (const {day, metrics} of days) {
        const at = numberOf(day);
        if (at < start || at > end) continue;
        for (const [field, metric] of USAGE_FIELDS) {
            for (const [model, value] of Object.entries(metrics[metric] ?? {})) {
                let row = rows.get(model);
                if (row === undefined) {
                    row = {requests: 0, failures: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costMicroUsd: 0, unpriced: 0, incomplete: 0};
                    rows.set(model, row);
                }
                row[field] += value;
            }
        }
    }
    return [...rows.entries()]
        .map(([model, row]) => ({model, ...row}))
        .sort((a, b) => b.costMicroUsd - a.costMicroUsd || b.requests - a.requests || (a.model < b.model ? -1 : a.model > b.model ? 1 : 0));
}

/**
 * 估算费用的写法（决定 6）：有没有单价的请求、又没有任何记下的费用时没有金额（“—”）；有费用、也有没单价的请求时金额不全（后面加“+”）。
 *
 * 不按“没单价的请求数等于请求数”判：调用抛错的请求只记请求与失败，不记没有单价，也不记费用，所以全是没单价加几次抛错的模型，
 * 没单价的请求数小于请求数，却一分钱费用也没有。
 */
export type UsageCost =
    | {readonly kind: "none"}
    | {readonly kind: "priced"; readonly usd: number; readonly partial: boolean};

export function usageCost(row: UsageRow): UsageCost {
    if (row.unpriced > 0 && row.costMicroUsd === 0) return {kind: "none"};
    return {kind: "priced", usd: row.costMicroUsd / 1_000_000, partial: row.unpriced > 0};
}

/** 用量表的合计行：各列相加，`model` 为空串。 */
export function usageTotals(rows: ReadonlyArray<UsageRow>): UsageRow {
    const total: UsageRow = {model: "", requests: 0, failures: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costMicroUsd: 0, unpriced: 0, incomplete: 0};
    const sum = total as {-readonly [K in keyof UsageRow]: UsageRow[K]};
    for (const row of rows) for (const [field] of USAGE_FIELDS) sum[field] += row[field];
    return total;
}

/** 设置窗口里的三个数（输出 14）：今天与这个月（一号到今天）的净增，没打开过作品是 null；这个月模型的估算费用。 */
export interface SettingsFigures {
    readonly today: number | null;
    readonly month: number | null;
    readonly cost: UsageCost;
}

export function settingsFigures(days: ReadonlyArray<StatsDay>, today: LocalDay): SettingsFigures {
    const first = `${today.slice(0, 7)}-01`;
    const words = dayWords(days);
    return {today: words.get(today)?.added ?? null, month: sumAdded(words, first, today), cost: usageCost(usageTotals(usageRows(days, first, today)))};
}

/** 缓存命中：缓存读占全部输入（输入、缓存读、缓存写之和）的比例，与对话状态栏同一算法；全部输入为 0 时为 null。 */
export function cacheRate(row: UsageRow): number | null {
    const prompt = row.input + row.cacheRead + row.cacheWrite;
    return prompt === 0 ? null : row.cacheRead / prompt;
}

/** 失败率：没有请求时为 null。 */
export function failureRate(row: UsageRow): number | null {
    return row.requests === 0 ? null : row.failures / row.requests;
}

/** 失败率到这个比例就用警示色（输出 13）。 */
export const FAILURE_WARNING = 0.03;

/** 单独画的模型至多几个，其余并进“其他”（输出 13）。 */
export const MAX_MODEL_SERIES = 4;

/**
 * 模型的颜色序号：按全部日子的用量（费用、再请求）排定至多 `MAX_MODEL_SERIES` 个，颜色跟着模型、不跟着名次，换范围时同一个
 * 模型颜色不变（输出 13）。统计插件记下的“取值太多”标签不单独画。
 */
export function modelPalette(allDays: ReadonlyArray<StatsDay>): ReadonlyArray<string> {
    if (allDays.length === 0) return [];
    return usageRows(allDays, allDays[0]!.day, allDays.at(-1)!.day)
        .filter((row) => row.model !== OVERFLOW_LABEL)
        .slice(0, MAX_MODEL_SERIES)
        .map((row) => row.model);
}

/** 一天全部模型的 token（输入加输出）；那天没有任何模型用量时为 null。 */
export function dayTokens(day: StatsDay | undefined): number | null {
    if (day === undefined) return null;
    const requests = sumLabels(day.metrics[USAGE_METRICS.requests]);
    const tokens = sumLabels(day.metrics[USAGE_METRICS.input]) + sumLabels(day.metrics[USAGE_METRICS.output]);
    return requests === 0 && tokens === 0 ? null : tokens;
}

/** 一天全部模型的请求数。 */
export function dayRequests(day: StatsDay): number {
    return sumLabels(day.metrics[USAGE_METRICS.requests]);
}

/** 模型热力图的三个阈值：有用量的日子的四分位（输出 13）。一天也没有时给 1，所有格都是缺测。 */
export function quartileThresholds(values: ReadonlyArray<number>): readonly [number, number, number] {
    const sorted = values.filter((value) => value > 0).sort((a, b) => a - b);
    const at = (share: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 1;
    return [at(0.25), at(0.5), at(0.75)];
}

/** 模型走势按什么画（输出 13）。 */
export type ModelMetric = "tokens" | "cost" | "requests";

/** 一天里一个模型的那项用量；费用是美元。 */
export function modelValue(day: StatsDay, model: string, metric: ModelMetric): number {
    const read = (metricId: string): number => day.metrics[metricId]?.[model] ?? 0;
    if (metric === "tokens") return read(USAGE_METRICS.input) + read(USAGE_METRICS.output);
    if (metric === "cost") return read(USAGE_METRICS.cost) / 1_000_000;
    return read(USAGE_METRICS.requests);
}

/** 走势的一条线：`model` 为 null 是“其他”；`values` 与条形的段一一对应，整段没用过为 null。 */
export interface ModelLine {
    readonly model: string | null;
    readonly values: ReadonlyArray<number | null>;
}

/**
 * 按模型的走势：段与净增条形相同（`barSeries` 的切法），`shown` 里的模型各一条，范围里用过的别的模型并成“其他”一条（没有就不画）。
 */
export function modelLines(days: ReadonlyArray<StatsDay>, segments: ReadonlyArray<Pick<Bar, "from" | "to">>, shown: ReadonlyArray<string>, metric: ModelMetric): ModelLine[] {
    const byDay = new Map(days.map((day) => [day.day, day]));
    const usedModels = new Set<string>();
    if (segments.length > 0) for (const row of usageRows(days, segments[0]!.from, segments.at(-1)!.to)) usedModels.add(row.model);
    const others = [...usedModels].filter((model) => !shown.includes(model));
    const line = (models: ReadonlyArray<string>): Array<number | null> => segments.map(({from, to}) => {
        let sum: number | null = null;
        for (let at = numberOf(from); at <= numberOf(to); at += 1) {
            const day = byDay.get(dayOfNumber(at));
            if (day === undefined) continue;
            for (const model of models) {
                if (day.metrics[USAGE_METRICS.requests]?.[model] === undefined && day.metrics[USAGE_METRICS.input]?.[model] === undefined) continue;
                sum = (sum ?? 0) + modelValue(day, model, metric);
            }
        }
        return sum;
    });
    return [
        ...shown.filter((model) => usedModels.has(model)).map((model) => ({model, values: line([model])})),
        ...(others.length === 0 ? [] : [{model: null, values: line(others)}]),
    ];
}

// ---------- 写作页的关键数与分项 ----------

export interface WritingFigures {
    /** 今天的净增；今天没打开作品为 null。 */
    readonly today: number | null;
    /** 截至今天（今天还没净增就截至昨天）连着净增为正的天数。 */
    readonly streak: number;
    readonly longestStreak: number;
    /** 范围里的净增之和；范围里一天也没有为 null。 */
    readonly rangeAdded: number | null;
    /** 范围里净增为正的日子（“写了几天”）：打开了没写、删得比写得多的不算。 */
    readonly activeDays: number;
    /** 范围里净增最多的一天（净增为正的才算）。 */
    readonly best: {readonly day: LocalDay; readonly added: number} | null;
}

/** 写作页的四个关键数（输出 13）。`words` 要含整个“全部”时才能算对最长连续；只读了近一年时按近一年算。 */
export function writingFigures(words: ReadonlyMap<LocalDay, DayWords>, today: LocalDay, from: LocalDay): WritingFigures {
    const start = numberOf(from);
    const end = numberOf(today);
    let activeDays = 0;
    let best: {day: LocalDay; added: number} | null = null;
    for (const entry of words.values()) {
        const at = numberOf(entry.day);
        if (at < start || at > end) continue;
        if (entry.added <= 0) continue;
        activeDays += 1;
        if (best === null || entry.added > best.added) best = {day: entry.day, added: entry.added};
    }
    const wrote = (at: number): boolean => (words.get(dayOfNumber(at))?.added ?? 0) > 0;
    let streak = 0;
    for (let at = wrote(end) ? end : end - 1; wrote(at); at -= 1) streak += 1;
    let longestStreak = 0;
    let run = 0;
    let previous: number | null = null;
    for (const at of [...words.keys()].map(numberOf).filter((at) => at <= end && wrote(at)).sort((a, b) => a - b)) {
        run = previous === at - 1 ? run + 1 : 1;
        previous = at;
        longestStreak = Math.max(longestStreak, run);
    }
    return {today: words.get(today)?.added ?? null, streak, longestStreak, rangeAdded: sumAdded(words, from, today), activeDays, best};
}

/** 按作品的一行：范围里的净增与最后一次交的总字数。 */
export interface ProjectRow {
    readonly project: string;
    readonly added: number;
    readonly total: number;
}

/** 范围里每个打开过的作品一行，净增多的在前（输出 13 的“按作品”）。 */
export function projectRows(days: ReadonlyArray<StatsDay>, from: LocalDay, to: LocalDay): ProjectRow[] {
    const start = numberOf(from);
    const end = numberOf(to);
    const rows = new Map<string, {added: number; total: number}>();
    for (const {day, metrics} of days) {
        const at = numberOf(day);
        if (at < start || at > end) continue;
        for (const [project, added] of Object.entries(metrics[WORD_METRICS.added] ?? {})) {
            const row = rows.get(project) ?? {added: 0, total: 0};
            row.added += added;
            row.total = metrics[WORD_METRICS.total]?.[project] ?? row.total;
            rows.set(project, row);
        }
    }
    return [...rows.entries()].map(([project, row]) => ({project, ...row})).sort((a, b) => b.added - a.added || (a.project < b.project ? -1 : 1));
}

/** 周一到周日，范围里那个星期几打开作品的日子的平均净增（取整）；那个星期几一天也没打开为 null。 */
export function weekdayAverages(words: ReadonlyMap<LocalDay, DayWords>, from: LocalDay, to: LocalDay): Array<number | null> {
    const start = numberOf(from);
    const end = numberOf(to);
    const sums = Array.from({length: 7}, () => ({sum: 0, count: 0}));
    for (const entry of words.values()) {
        const at = numberOf(entry.day);
        if (at < start || at > end) continue;
        const slot = sums[weekdayOf(at)]!;
        slot.sum += entry.added;
        slot.count += 1;
    }
    return sums.map(({sum, count}) => (count === 0 ? null : Math.round(sum / count)));
}

// ---------- 数字的写法 ----------

/** 没有数时写的“—”（汇总、范围净增、全部没有单价的费用）。 */
export const NO_VALUE = "—";

/** 净增：正数带“+”，零与负数照写；没有数写“—”。 */
export function formatSigned(value: number | null, locale: string): string {
    return value === null ? NO_VALUE : new Intl.NumberFormat(locale, {signDisplay: "exceptZero"}).format(value);
}

export function formatInteger(value: number, locale: string): string {
    return new Intl.NumberFormat(locale).format(value);
}

/** 一万以下写千分位，一万以上一律一位小数的紧凑记法（中文“3842.0万”“2.4亿”，英文“38.4M”）：同一列量级一致（输出 13）。 */
export function formatCompact(value: number, locale: string): string {
    if (Math.abs(value) < 10_000) return new Intl.NumberFormat(locale).format(value);
    return new Intl.NumberFormat(locale, {notation: "compact", minimumFractionDigits: 1, maximumFractionDigits: 1}).format(value);
}

/** 坐标轴的刻度：刻度是整段，不补“.0”。 */
export function formatAxis(value: number, locale: string): string {
    if (Math.abs(value) < 10_000) return new Intl.NumberFormat(locale).format(value);
    return new Intl.NumberFormat(locale, {notation: "compact", maximumFractionDigits: 1}).format(value);
}

/** 比例写成整数百分数；没有数写“—”。 */
export function formatPercent(value: number | null, locale: string): string {
    return value === null ? NO_VALUE : new Intl.NumberFormat(locale, {style: "percent", maximumFractionDigits: 0}).format(value);
}

/** 失败率：0 写“0%”，不到 0.1% 写“<0.1%”，其余一位小数。 */
export function formatFailureRate(value: number | null, locale: string): string {
    if (value === null) return NO_VALUE;
    if (value > 0 && value < 0.001) return `<${new Intl.NumberFormat(locale, {style: "percent", maximumFractionDigits: 1}).format(0.001)}`;
    return new Intl.NumberFormat(locale, {style: "percent", maximumFractionDigits: 1}).format(value);
}

/** 本机日当作 UTC 零点交给 `Intl`：只取日历上的年月日，不经运行环境的时区。 */
function utcOf(day: LocalDay): number {
    return numberOf(day) * 24 * 60 * 60 * 1000;
}

/** 提示里的日期（中文“2026年11月27日”，英文“Nov 27, 2026”）。 */
export function formatDay(day: LocalDay, locale: string): string {
    return new Intl.DateTimeFormat(locale, {year: "numeric", month: "short", day: "numeric", timeZone: "UTC"}).format(utcOf(day));
}

/** 月份：热力图上方的标签用 `short`（“11月”“Nov”），按月的条形的提示用 `long`（“2026年11月”“November 2026”）。 */
export function formatMonth(day: LocalDay, locale: string, style: "short" | "long"): string {
    const options: Intl.DateTimeFormatOptions = style === "short" ? {month: "short", timeZone: "UTC"} : {year: "numeric", month: "long", timeZone: "UTC"};
    return new Intl.DateTimeFormat(locale, options).format(utcOf(day));
}

/** 条形横轴的刻度：按天、按周写月与日，按月写年与月。 */
export function formatTick(day: LocalDay, unit: BarUnit, locale: string): string {
    const options: Intl.DateTimeFormatOptions = unit === "month" ? {year: "numeric", month: "numeric", timeZone: "UTC"} : {month: "numeric", day: "numeric", timeZone: "UTC"};
    return new Intl.DateTimeFormat(locale, options).format(utcOf(day));
}

/** 估算费用：美元两位小数，一部分请求没有单价时后加“+”，全部没有单价写“—”。 */
export function formatCost(cost: UsageCost, locale: string): string {
    if (cost.kind === "none") return NO_VALUE;
    const amount = new Intl.NumberFormat(locale, {style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: 2, maximumFractionDigits: 2}).format(cost.usd);
    return cost.partial ? `${amount}+` : amount;
}
