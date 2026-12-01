/**
 * w00053 t09 静态稿的推算：从日记录算出两页的关键数、热力图的格子、走势与按模型的序列。只用已经记下的数据（开发者 2026-12-01 定），
 * 定稿后挪进 `stats/web/dashboard.ts`。字数的每日合计沿用产品的 `dayWords`（只加当天交过数的作品）。
 */

import {USAGE_METRICS} from "nbook/plugins/models/shared/usage";
import {WORD_METRICS} from "nbook/plugins/projects/shared/word-metrics";
import {dayNumber, dayOfNumber, OVERFLOW_LABEL} from "nbook/plugins/stats/shared/contracts";
import type {LocalDay, StatsDay} from "nbook/plugins/stats/shared/contracts";
import {dayWords} from "nbook/plugins/stats/web/dashboard";
import type {DayWords} from "nbook/plugins/stats/web/dashboard";

export type Range = "7d" | "30d" | "1y" | "all";
export const RANGES: ReadonlyArray<Range> = ["7d", "30d", "1y", "all"];

const num = (day: LocalDay): number => dayNumber(day) as number;
/** 周一为 0。1970-01-01 是周四。 */
export const weekdayOf = (value: number): number => (((value + 3) % 7) + 7) % 7;

export function rangeStart(range: Range, today: LocalDay, earliest: LocalDay | null): number {
    const end = num(today);
    if (range === "7d") return end - 6;
    if (range === "30d") return end - 29;
    if (range === "1y") return end - 364;
    return earliest === null ? end : Math.min(end, num(earliest));
}

export function earliestDay(days: ReadonlyArray<StatsDay>): LocalDay | null {
    return days[0]?.day ?? null;
}

// ---------- 写作 ----------

export interface WritingFigures {
    readonly today: number | null;
    /** 截至今天（今天还没写就截至昨天）连着净增为正的天数。 */
    readonly streak: number;
    readonly longestStreak: number;
    readonly rangeAdded: number | null;
    /** 范围里打开过作品的日子。 */
    readonly activeDays: number;
    readonly dailyAverage: number | null;
    readonly best: {readonly day: LocalDay; readonly added: number} | null;
}

export function writingFigures(words: ReadonlyMap<LocalDay, DayWords>, today: LocalDay, start: number): WritingFigures {
    const end = num(today);
    let rangeAdded: number | null = null;
    let activeDays = 0;
    let best: {day: LocalDay; added: number} | null = null;
    for (const entry of words.values()) {
        const at = num(entry.day);
        if (at < start || at > end) continue;
        rangeAdded = (rangeAdded ?? 0) + entry.added;
        activeDays += 1;
        if (entry.added > 0 && (best === null || entry.added > best.added)) best = {day: entry.day, added: entry.added};
    }
    const wrote = (at: number): boolean => (words.get(dayOfNumber(at))?.added ?? 0) > 0;
    let streak = 0;
    for (let at = wrote(end) ? end : end - 1; wrote(at); at -= 1) streak += 1;
    let longestStreak = 0;
    let run = 0;
    const first = Math.min(...[...words.keys()].map(num), end);
    for (let at = first; at <= end; at += 1) {
        run = wrote(at) ? run + 1 : 0;
        longestStreak = Math.max(longestStreak, run);
    }
    return {
        today: words.get(today)?.added ?? null,
        streak,
        longestStreak,
        rangeAdded,
        activeDays,
        dailyAverage: rangeAdded === null || activeDays === 0 ? null : Math.round(rangeAdded / activeDays),
        best,
    };
}

export type BarUnit = "day" | "week" | "month";

export interface Bucket {
    readonly from: LocalDay;
    readonly to: LocalDay;
    /** 整段缺测时为 null。 */
    readonly value: number | null;
}

export function unitOf(range: Range, start: number, end: number): BarUnit {
    if (range === "7d" || range === "30d") return "day";
    if (range === "1y") return "week";
    const span = end - start + 1;
    return span <= 90 ? "day" : span <= 730 ? "week" : "month";
}

function bucketStart(value: number, unit: BarUnit): number {
    if (unit === "day") return value;
    if (unit === "week") return value - weekdayOf(value);
    return num(`${dayOfNumber(value).slice(0, 7)}-01`);
}

/** 把逐日的值按天、周或月切段相加；`read` 返回 null 是那天缺测。 */
export function buckets(start: number, end: number, unit: BarUnit, read: (day: LocalDay) => number | null): Bucket[] {
    const out: Bucket[] = [];
    let current: {from: number; to: number; value: number | null} | null = null;
    const close = (): void => {
        if (current !== null) out.push({from: dayOfNumber(current.from), to: dayOfNumber(current.to), value: current.value});
    };
    for (let at = start; at <= end; at += 1) {
        const head = Math.max(start, bucketStart(at, unit));
        if (current === null || current.from !== head) {
            close();
            current = {from: head, to: at, value: null};
        }
        current.to = at;
        const value = read(dayOfNumber(at));
        if (value !== null) current.value = (current.value ?? 0) + value;
    }
    close();
    return out;
}

/** 按作品：范围里的净增与最后一次交的总字数，净增多的在前。 */
export interface ProjectRow {
    readonly project: string;
    readonly added: number;
    readonly total: number;
    readonly days: number;
}

export function projectRows(days: ReadonlyArray<StatsDay>, start: number, end: number): ProjectRow[] {
    const rows = new Map<string, {added: number; total: number; days: number}>();
    for (const {day, metrics} of days) {
        const at = num(day);
        if (at < start || at > end) continue;
        for (const [project, added] of Object.entries(metrics[WORD_METRICS.added] ?? {})) {
            const row = rows.get(project) ?? {added: 0, total: 0, days: 0};
            row.added += added;
            row.days += 1;
            row.total = metrics[WORD_METRICS.total]?.[project] ?? row.total;
            rows.set(project, row);
        }
    }
    return [...rows.entries()].map(([project, row]) => ({project, ...row})).sort((a, b) => b.added - a.added);
}

/** 周一到周日，范围里每个星期几打开过作品的日子的平均净增（没打开过的星期几为 null）。 */
export function weekdayAverages(words: ReadonlyMap<LocalDay, DayWords>, start: number, end: number): Array<number | null> {
    const sums = Array.from({length: 7}, () => ({sum: 0, count: 0}));
    for (const entry of words.values()) {
        const at = num(entry.day);
        if (at < start || at > end) continue;
        const slot = sums[weekdayOf(at)]!;
        slot.sum += entry.added;
        slot.count += 1;
    }
    return sums.map(({sum, count}) => (count === 0 ? null : Math.round(sum / count)));
}

// ---------- 热力图 ----------

export type HeatLevel = "none" | "zero" | 1 | 2 | 3 | 4;

export interface HeatCell {
    readonly day: LocalDay;
    readonly level: HeatLevel;
    readonly label: string;
}

/** 从今天所在的一周往前 `weeks` 列，每列周一到周日；今天之后的格为 null。 */
export function heatColumns(today: LocalDay, weeks: number, cell: (day: LocalDay) => {level: HeatLevel; label: string}): Array<{monday: LocalDay; cells: Array<HeatCell | null>}> {
    const end = num(today);
    const lastMonday = end - weekdayOf(end);
    const columns: Array<{monday: LocalDay; cells: Array<HeatCell | null>}> = [];
    for (let column = weeks - 1; column >= 0; column -= 1) {
        const monday = lastMonday - column * 7;
        const cells: Array<HeatCell | null> = [];
        for (let row = 0; row < 7; row += 1) {
            const at = monday + row;
            cells.push(at > end ? null : {day: dayOfNumber(at), ...cell(dayOfNumber(at))});
        }
        columns.push({monday: dayOfNumber(monday), cells});
    }
    return columns;
}

/** 按固定阈值分四档（写作页沿用 `stats.local` 输出 13 的 500、2000、5000）。 */
export function fixedLevel(value: number | null, thresholds: readonly [number, number, number]): HeatLevel {
    if (value === null) return "none";
    if (value <= 0) return "zero";
    return value < thresholds[0] ? 1 : value < thresholds[1] ? 2 : value < thresholds[2] ? 3 : 4;
}

/** 模型用量没有天然的阈值：按这一年有用量的日子的四分位分档。 */
export function quartiles(values: ReadonlyArray<number>): [number, number, number] {
    const sorted = values.filter((value) => value > 0).sort((a, b) => a - b);
    const at = (share: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 1;
    return [at(0.25), at(0.5), at(0.75)];
}

// ---------- 模型用量 ----------

export interface ModelRow {
    readonly model: string;
    readonly requests: number;
    readonly failures: number;
    readonly input: number;
    readonly output: number;
    readonly cacheRead: number;
    readonly costMicroUsd: number;
    readonly unpriced: number;
}

const FIELDS = [
    ["requests", USAGE_METRICS.requests],
    ["failures", USAGE_METRICS.failures],
    ["input", USAGE_METRICS.input],
    ["output", USAGE_METRICS.output],
    ["cacheRead", USAGE_METRICS.cacheRead],
    ["costMicroUsd", USAGE_METRICS.cost],
    ["unpriced", USAGE_METRICS.unpriced],
] as const;

type Totals = Record<(typeof FIELDS)[number][0], number>;
const zero = (): Totals => ({requests: 0, failures: 0, input: 0, output: 0, cacheRead: 0, costMicroUsd: 0, unpriced: 0});

export function modelRows(days: ReadonlyArray<StatsDay>, start: number, end: number): ModelRow[] {
    const rows = new Map<string, Totals>();
    for (const {day, metrics} of days) {
        const at = num(day);
        if (at < start || at > end) continue;
        for (const [field, metric] of FIELDS) {
            for (const [model, value] of Object.entries(metrics[metric] ?? {})) {
                const row = rows.get(model) ?? zero();
                row[field] += value;
                rows.set(model, row);
            }
        }
    }
    return [...rows.entries()].map(([model, row]) => ({model, ...row})).sort((a, b) => b.costMicroUsd - a.costMicroUsd || b.requests - a.requests);
}

export function sumRows(rows: ReadonlyArray<ModelRow>): ModelRow {
    const total = zero();
    for (const row of rows) for (const [field] of FIELDS) total[field] += row[field];
    return {model: "", ...total};
}

/** 一天里一个模型的某项用量。 */
export type ModelMetric = "tokens" | "cost" | "requests";

export function modelValue(day: StatsDay | undefined, model: string, metric: ModelMetric): number {
    if (day === undefined) return 0;
    const read = (id: string): number => day.metrics[id]?.[model] ?? 0;
    if (metric === "tokens") return read(USAGE_METRICS.input) + read(USAGE_METRICS.output);
    if (metric === "cost") return read(USAGE_METRICS.cost) / 1_000_000;
    return read(USAGE_METRICS.requests);
}

/** 一天里全部模型的 token。 */
export function dayTokens(day: StatsDay | undefined): number | null {
    if (day === undefined) return null;
    const sum = (id: string): number => Object.values(day.metrics[id] ?? {}).reduce((total, value) => total + value, 0);
    const tokens = sum(USAGE_METRICS.input) + sum(USAGE_METRICS.output);
    return tokens === 0 && sum(USAGE_METRICS.requests) === 0 ? null : tokens;
}

/** 图上单独画的模型至多四个（按范围里的费用排），其余并进“其他”。 */
export const MAX_SERIES = 4;

export function seriesModels(rows: ReadonlyArray<ModelRow>): {shown: string[]; others: string[]} {
    const named = rows.filter((row) => row.model !== OVERFLOW_LABEL).map((row) => row.model);
    const shown = named.slice(0, MAX_SERIES);
    return {shown, others: rows.map((row) => row.model).filter((model) => !shown.includes(model))};
}

export {dayWords};
export type {DayWords};
