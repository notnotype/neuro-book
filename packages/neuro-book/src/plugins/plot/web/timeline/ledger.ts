/**
 * 打架对账（docs/specs/plot/timeline-worldlines-ui.md 输出 10）：把同一段日子按“这句话说的”和“别的几句容得下的”各量一遍，差多少一眼
 * 看得见。可行的数由内核试算（canon/time.md 输出 23），这里只挑离原话最近的一个，并算两把尺画在哪里。
 */

import {dateRange, gapRange, levelsOf, type CompiledCalendar, type FuzzyTable, type GapUnit, type Statement} from "@notnotype/nb-time";
import type {TimeRepairRow} from "@notnotype/nb-canon/schema";

/** 改这一句的办法；只改这一句解不开时为 null。 */
export function suggestion(row: TimeRepairRow, compiled: CompiledCalendar, fuzzy: FuzzyTable): Statement | null {
    const {repair, statement} = row;
    switch (repair.kind) {
        case "none": return null;
        case "age": {
            if (statement.kind !== "age") return null;
            // 整段都行就不动；否则缩进可行的那一段
            const min = Math.max(statement.years.min, repair.min);
            const max = Math.min(statement.years.max, repair.max ?? Number.POSITIVE_INFINITY);
            const near = statement.years.max < repair.min ? repair.min : (repair.max ?? repair.min);
            return {...statement, years: min <= max ? {min, max} : {min: near, max: near}};
        }
        case "gap": {
            if (statement.kind !== "after" && statement.kind !== "before" && statement.kind !== "lasts") return null;
            const said = statement.kind === "lasts" ? statement.lasts : statement.gap;
            const value = nearest(saidIn(repair.unit, said, compiled, fuzzy), repair);
            const gap = {min: value.min, max: value.max, unit: repair.unit};
            return statement.kind === "lasts" ? {...statement, lasts: gap} : {...statement, gap};
        }
        case "date": {
            if (statement.kind !== "date") return null;
            const said = dateRange(compiled, statement);
            const target = "invalid" in said || repair.lo === null ? (repair.lo ?? repair.hi) : said.hi < repair.lo ? repair.lo : (repair.hi ?? repair.lo);
            if (target === null) return null;
            const level = "invalid" in said ? "day" : said.precision;
            const parts = levelsOf(compiled, target, level === "period" ? "day" : level);
            const {kind, quote, basis} = statement;
            // 原话用纪年说的，改后的也用那一天所在的纪年说；没用纪年的写直算的年
            const {era, year, month, day, hour, minute} = parts;
            return {
                kind, ...(quote === undefined ? {} : {quote}), basis,
                ...(statement.era === undefined || era === undefined ? {year} : {era: era.id, year: era.year}),
                ...(month === undefined ? {} : {month: month.id}), ...(day === undefined ? {} : {day}),
                ...(hour === undefined ? {} : {hour}), ...(minute === undefined ? {} : {minute}),
            };
        }
    }
}

/** 说的间隔换成 `unit` 的个数（取整到最近）；没说或词表里没有时为 null。 */
function saidIn(unit: GapUnit, said: Parameters<typeof gapRange>[2] | undefined, compiled: CompiledCalendar, fuzzy: FuzzyTable): {readonly min: number; readonly max: number} | null {
    if (said === undefined) return null;
    if (!("word" in said) && said.unit === unit) return {min: said.min ?? 0, max: said.max ?? Number.POSITIVE_INFINITY};
    const range = gapRange(compiled, fuzzy, said);
    const one = gapRange(compiled, fuzzy, {min: 1, max: 1, unit});
    return "invalid" in range || "invalid" in one || one.hi === 0 ? null : {min: Math.round(range.lo / one.hi), max: Math.round(range.hi / one.hi)};
}

/** 离原话最近、又可行的数：原话的一部分可行时取那一部分，都不行时取靠近原话的那一头。 */
function nearest(said: {readonly min: number; readonly max: number} | null, allowed: {readonly min: number; readonly max: number | null}): {readonly min: number; readonly max: number} {
    const max = allowed.max ?? Number.POSITIVE_INFINITY;
    if (said !== null) {
        const [low, high] = [Math.max(said.min, allowed.min), Math.min(said.max, max)];
        if (low <= high && Number.isFinite(high)) return {min: low, max: high};
        if (said.min > max) return {min: max, max};
    }
    return {min: allowed.min, max: allowed.min};
}

/** 一段（tick，闭区间）；`hi` 没有上界时为 null。 */
export interface LedgerSpan {
    readonly lo: number;
    readonly hi: number | null;
}

export interface Ledger {
    /** `gap`：从参照那一拍数起的间隔；`date`：绝对时间。年龄与只有原话的说法没有尺。 */
    readonly kind: "gap" | "date";
    readonly said: LedgerSpan;
    readonly allowed: LedgerSpan;
    /** 中间接不上的那一段；接得上为 null。 */
    readonly tear: {readonly lo: number; readonly hi: number} | null;
    /** 尺子的两头。 */
    readonly from: number;
    readonly to: number;
}

const tearOf = (said: LedgerSpan, allowed: LedgerSpan): Ledger["tear"] => {
    if (allowed.hi !== null && said.lo > allowed.hi) return {lo: allowed.hi, hi: said.lo};
    return said.hi !== null && allowed.lo > said.hi ? {lo: said.hi, hi: allowed.lo} : null;
};

export function ledgerOf(row: TimeRepairRow, compiled: CompiledCalendar, fuzzy: FuzzyTable): Ledger | null {
    const {repair, statement} = row;
    if (repair.kind === "gap" && (statement.kind === "after" || statement.kind === "before" || statement.kind === "lasts")) {
        const written = statement.kind === "lasts" ? statement.lasts : statement.gap;
        const range = written === undefined ? null : gapRange(compiled, fuzzy, written);
        const [low, high] = [gapRange(compiled, fuzzy, {min: repair.min, max: repair.min, unit: repair.unit}), repair.max === null ? null : gapRange(compiled, fuzzy, {min: repair.max, max: repair.max, unit: repair.unit})];
        if (range === null || "invalid" in range || "invalid" in low || (high !== null && "invalid" in high)) return null;
        const said: LedgerSpan = {lo: range.lo, hi: Number.isFinite(range.hi) ? range.hi : null};
        const allowed: LedgerSpan = {lo: low.lo, hi: high === null ? null : high.hi};
        const end = Math.max(said.hi ?? said.lo, allowed.hi ?? allowed.lo, compiled.ticksPerDay);
        return {kind: "gap", said, allowed, tear: tearOf(said, allowed), from: 0, to: Math.ceil(end * 1.06)};
    }
    if (repair.kind === "date" && statement.kind === "date") {
        const range = dateRange(compiled, statement);
        const [lo, hi] = [repair.lo ?? repair.hi, repair.hi ?? repair.lo];
        if ("invalid" in range || lo === null || hi === null) return null;
        const said = {lo: range.lo, hi: range.hi};
        const allowed = {lo, hi};
        const [first, last] = [Math.min(said.lo, allowed.lo), Math.max(said.hi, allowed.hi)];
        const pad = Math.max(compiled.ticksPerDay, Math.round((last - first) * 0.06));
        return {kind: "date", said, allowed, tear: tearOf(said, allowed), from: first - pad, to: last + pad};
    }
    return null;
}

/** 把打架的几句按首尾相接排成一圈：从写着日期的那句出发，顺着它们指到的拍往下走（输出 10）。 */
export function chainOf(rows: readonly TimeRepairRow[]): readonly TimeRepairRow[] {
    const left = [...rows];
    const touches = (row: TimeRepairRow): readonly string[] => [row.change, ...(row.statement.kind === "after" || row.statement.kind === "before" ? [row.statement.of] : [])];
    const found = left.splice(Math.max(0, left.findIndex((row) => row.statement.kind === "date")), 1);
    let end = found[0]?.change;
    while (left.length > 0) {
        const index = Math.max(0, left.findIndex((row) => touches(row).includes(end!)));
        const [next] = left.splice(index, 1);
        found.push(next!);
        end = touches(next!).find((beat) => beat !== end) ?? end;
    }
    return found;
}

/** 先看哪一句：作者最可能要改的相对说法在前，别的能改的其次。 */
export function firstFixable(rows: readonly TimeRepairRow[]): TimeRepairRow | null {
    return rows.find((row) => row.repair.kind === "gap") ?? rows.find((row) => row.repair.kind !== "none") ?? rows[0] ?? null;
}
