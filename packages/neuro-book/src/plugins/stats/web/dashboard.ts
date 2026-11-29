/**
 * 统计视图的计算（docs/specs/stats/local.md 输出 8、13）：从只读接口读到的日记录算出汇总、热力图、条形与用量表。只是纯函数，不碰
 * Vue 与远程合同；组件与测试共用。日期都是本机日 `YYYY-MM-DD`，彼此的先后与间隔按 `dayNumber`（日历日序号）算，不经 `Date` 的本地
 * 时区，跨夏令时的那天不会差一天。
 */

import type {USAGE_METRICS as DeclaredUsageMetrics} from "nbook/plugins/models/shared/usage";
import type {WORD_METRICS as DeclaredWordMetrics} from "nbook/plugins/projects/shared/word-metrics";

import {dayNumber, dayOfNumber} from "../shared/contracts";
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

/** 条形与用量表的时间范围（决定 3）：近 30 天、近一年、全部。 */
export type StatsRange = "30d" | "1y" | "all";
export const STATS_RANGES: ReadonlyArray<StatsRange> = ["30d", "1y", "all"];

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

export function levelOf(words: DayWords | undefined): HeatLevel {
    if (words === undefined) return "none";
    if (words.added <= 0) return "zero";
    if (words.added < LEVEL_THRESHOLDS[0]) return 1;
    if (words.added < LEVEL_THRESHOLDS[1]) return 2;
    if (words.added < LEVEL_THRESHOLDS[2]) return 3;
    return 4;
}

export interface HeatCell {
    readonly day: LocalDay;
    readonly level: HeatLevel;
    /** 缺测时为 null。 */
    readonly words: DayWords | null;
}

export interface HeatWeek {
    /** 这一列的周一。 */
    readonly monday: LocalDay;
    /** 周一到周日七格；今天之后的为 null（不画）。 */
    readonly cells: ReadonlyArray<HeatCell | null>;
}

/** 热力图的周列：53 列，最后一列是本周，周一在上（输出 13）。 */
export function heatmapWeeks(words: ReadonlyMap<LocalDay, DayWords>, today: LocalDay): HeatWeek[] {
    const end = numberOf(today);
    const lastMonday = end - weekdayOf(end);
    const weeks: HeatWeek[] = [];
    for (let column = 52; column >= 0; column -= 1) {
        const monday = lastMonday - column * 7;
        const cells: Array<HeatCell | null> = [];
        for (let row = 0; row < 7; row += 1) {
            const at = monday + row;
            if (at > end) {
                cells.push(null);
                continue;
            }
            const day = dayOfNumber(at);
            const entry = words.get(day);
            cells.push({day, level: levelOf(entry), words: entry ?? null});
        }
        weeks.push({monday: dayOfNumber(monday), cells});
    }
    return weeks;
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

/** 范围的第一天：近 30 天、近一年含今天；全部从最早有字数或用量的那天起，一天也没有时只有今天。 */
export function rangeFrom(range: StatsRange, today: LocalDay, earliest: LocalDay | null): LocalDay {
    if (range === "30d") return shiftDay(today, -29);
    if (range === "1y") return shiftDay(today, -364);
    return earliest === null || numberOf(earliest) > numberOf(today) ? today : earliest;
}

/** 一根条代表多长（决定 4）：近 30 天按天，近一年按周，全部按跨度——90 天内按天、730 天内按周、更长按月。 */
export function barUnit(range: StatsRange, from: LocalDay, today: LocalDay): BarUnit {
    if (range === "30d") return "day";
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
    readonly input: number;
    readonly output: number;
    readonly cacheRead: number;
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

/** `from` 到 `to` 之间每个用过的模型一行，请求多的在前（同数按名字）。 */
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
        .sort((a, b) => b.requests - a.requests || (a.model < b.model ? -1 : a.model > b.model ? 1 : 0));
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

/** token 数用紧凑记法（中文“3842万”，英文“38.4M”）。 */
export function formatCompact(value: number, locale: string): string {
    return new Intl.NumberFormat(locale, {notation: "compact", maximumFractionDigits: 1}).format(value);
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
