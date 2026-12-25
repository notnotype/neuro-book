/**
 * 按历法的写法给出时间（docs/specs/canon/time.md 输出 8）：精度到两端落在同一个单位里的最细一级（“王历 612 年霜月”）；跨年时两端
 * 各写到日；无穷的一端写“之前”“之后”。同时给结构化的各级，界面可以自己排。文字固定用中文（年、月、日、时、分、天）。
 */

import {timeParts, type CalendarPeriod, type CompiledCalendar} from "./calendar";

export type Level = "year" | "month" | "day" | "hour" | "minute";

/** 一个时刻按历法拆开的各级，截到某一级（界面可以自己排、自己选语言）。年是绝对年份，在某个纪里时另给纪与纪内的年。 */
export interface TimeLevels {
    readonly year: number;
    readonly era?: {readonly id: string; readonly name: string; readonly year: number};
    readonly month?: {readonly id: string; readonly name: string};
    readonly day?: number;
    readonly hour?: number;
    readonly minute?: number;
}

export interface FormattedRange {
    readonly text: string;
    /** 两端落在同一个单位里的最细一级；跨年时为 null。 */
    readonly level: Level | null;
    /** 两端的各级，精度与 `text` 相同（跨年时写到日）；无穷的一端没有。 */
    readonly from?: TimeLevels;
    readonly to?: TimeLevels;
    /** 范围正好是某一天的一个时段，或落在一个跨零点的时段里时，那个时段；`from`、`to` 这时都写时段开头的那一天。 */
    readonly period?: {readonly id: string; readonly name: string};
}

/**
 * 一个范围所属的时段与它开头的那一天（日序号）。“3 日深夜”（23 时到次日 3 时）跨过零点，按两端各在哪一天写会变成“3 日到 4 日”，
 * 历法写法与“第 N 天”都要按时段开头的那一天说，所以两处共用这一条判断。只认两种：范围正好是一个时段；范围跨过零点、整个落在
 * 一个跨零点的时段里（几个都装得下时取最短的）。
 */
export function periodOfRange(compiled: CompiledCalendar, lo: number, hi: number): {readonly period: CalendarPeriod; readonly day: number} | null {
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || compiled.ticksPerHour === 0) return null;
    const {ticksPerDay: tpd, ticksPerHour: tph} = compiled;
    const day = Math.floor(lo / tpd);
    const crosses = Math.floor(hi / tpd) > day;
    let best: {period: CalendarPeriod; day: number; length: number} | null = null;
    for (const period of compiled.calendar.periods ?? []) {
        const start = day * tpd + period.from * tph;
        const length = (period.to > period.from ? period.to - period.from : period.to + compiled.calendar.hoursPerDay - period.from) * tph;
        const end = start + length - 1;
        const exact = lo === start && hi === end;
        if (!exact && !(crosses && lo >= start && hi <= end)) continue;
        if (best === null || length < best.length) best = {period, day, length};
    }
    return best === null ? null : {period: best.period, day: best.day};
}

/**
 * 一个范围的晚端算在哪一天（日序号）：正好停在跨零点的时段（深夜）结束的那一刻时算前一天，因为那段时间属于前一天的深夜。
 * 用在跨了几天、或只有晚端的范围上；整个落在一个时段里的用 {@link periodOfRange}。
 */
export function lastDayOf(compiled: CompiledCalendar, hi: number): number {
    const day = Math.floor(hi / compiled.ticksPerDay);
    const within = hi - day * compiled.ticksPerDay + 1;
    return (compiled.calendar.periods ?? []).some((period) => period.to < period.from && period.to > 0 && period.to * compiled.ticksPerHour === within) ? day - 1 : day;
}

const DEPTH: Readonly<Record<Level, number>> = {year: 0, month: 1, day: 2, hour: 3, minute: 4};

/** 一个绝对时间拆到某一级。 */
export function levelsOf(compiled: CompiledCalendar, tick: number, level: Level): TimeLevels {
    const parts = timeParts(compiled, tick);
    const depth = DEPTH[level];
    return {
        year: parts.year,
        ...(parts.era === undefined ? {} : {era: {id: parts.era.id, name: parts.era.name, year: parts.eraYear!}}),
        ...(depth >= 1 ? {month: {id: parts.month.id, name: parts.month.name}} : {}),
        ...(depth >= 2 ? {day: parts.day} : {}),
        ...(depth >= 3 && parts.hour !== undefined ? {hour: parts.hour} : {}),
        ...(depth >= 4 && parts.minute !== undefined ? {minute: parts.minute} : {}),
    };
}

/** 一个绝对时间写到某一级。 */
export function formatTick(compiled: CompiledCalendar, tick: number, level: Level): string {
    const parts = timeParts(compiled, tick);
    const first = compiled.calendar.eras?.[0];
    const year = parts.era !== undefined ? `${parts.era.name}${String(parts.eraYear)}年` : first !== undefined ? `${first.name}前${String(first.start - parts.year)}年` : `${String(parts.year)}年`;
    if (level === "year") return year;
    const month = `${year}${parts.month.name}`;
    if (level === "month") return month;
    const day = `${month}${String(parts.day)}日`;
    if (level === "day" || parts.hour === undefined) return day;
    const hour = `${day}${String(parts.hour)}时`;
    if (level === "hour" || parts.minute === undefined) return hour;
    return `${hour}${String(parts.minute)}分`;
}

/** 一个闭区间 `[lo, hi]` 按历法写出来。 */
export function formatRange(compiled: CompiledCalendar, lo: number, hi: number): FormattedRange {
    if (!Number.isFinite(lo) && !Number.isFinite(hi)) return {text: "不知道", level: null};
    // 晚端停在跨零点的时段结束那一刻时算前一天，与“第 N 天”的写法（dayNumbers）是同一天
    const ended = Number.isFinite(hi) && lastDayOf(compiled, hi) < Math.floor(hi / compiled.ticksPerDay) ? (lastDayOf(compiled, hi) + 1) * compiled.ticksPerDay - 1 : hi;
    if (!Number.isFinite(lo)) return {text: `${formatTick(compiled, ended, "day")}之前`, level: null, to: levelsOf(compiled, ended, "day")};
    if (!Number.isFinite(hi)) return {text: `${formatTick(compiled, lo, "day")}之后`, level: null, from: levelsOf(compiled, lo, "day")};
    const within = periodOfRange(compiled, lo, hi);
    if (within !== null) {
        const start = within.day * compiled.ticksPerDay;
        const day = levelsOf(compiled, start, "day");
        return {text: `${formatTick(compiled, start, "day")}${within.period.name}`, level: "day", from: day, to: day, period: {id: within.period.id, name: within.period.name}};
    }
    // 只有后半夜那几个小时的范围不往前挪：晚端不能早于早端
    const end = ended < lo ? hi : ended;
    const a = timeParts(compiled, lo);
    const b = timeParts(compiled, end);
    let level: Level | null = null;
    if (a.year === b.year) {
        level = "year";
        if (a.month.id === b.month.id) {
            level = "month";
            if (a.day === b.day) {
                level = "day";
                if (a.hour !== undefined && a.hour === b.hour) {
                    level = "hour";
                    if (a.minute !== undefined && a.minute === b.minute) level = "minute";
                }
            }
        }
    }
    if (level === null) return {text: `${formatTick(compiled, lo, "day")}至${formatTick(compiled, end, "day")}`, level, from: levelsOf(compiled, lo, "day"), to: levelsOf(compiled, end, "day")};
    return {text: formatTick(compiled, lo, level), level, from: levelsOf(compiled, lo, level), to: levelsOf(compiled, end, level)};
}

/** 一段时长（tick）写成天、时、分；相对范围用。 */
export function formatSpan(compiled: CompiledCalendar, ticks: number): string {
    if (!Number.isFinite(ticks)) return ticks > 0 ? "无穷久" : "无穷久之前";
    const sign = ticks < 0 ? "-" : "";
    let rest = Math.abs(ticks);
    const days = Math.floor(rest / compiled.ticksPerDay);
    rest -= days * compiled.ticksPerDay;
    const hours = compiled.ticksPerHour === 0 ? 0 : Math.floor(rest / compiled.ticksPerHour);
    const minutes = compiled.ticksPerHour === 0 ? 0 : rest - hours * compiled.ticksPerHour;
    const pieces = [days > 0 ? `${String(days)}天` : "", hours > 0 ? `${String(hours)}时` : "", minutes > 0 ? `${String(minutes)}分` : ""].filter((piece) => piece !== "");
    return `${sign}${pieces.length === 0 ? "0" : pieces.join("")}`;
}
