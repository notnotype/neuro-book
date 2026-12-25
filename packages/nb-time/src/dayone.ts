/**
 * 第 1 天（docs/specs/canon/time.md 输出 20）：作品的时间设置里可选的 `dayOne`，一个至少给到日的日期。
 *
 * 这里只做纯计算：校验它合不合历法、第 N 天换成哪个日期、一个范围落在第几天到第几天。存取它是作品设置的事（nb-canon），
 * 读法（`readChineseTime`）与查询结果的“第 N 天”写法都把它当参数收，不自己存。
 */

import {dateRange, type CalendarProblem, type CompiledCalendar, type DateParts} from "./calendar";
import {lastDayOf, periodOfRange} from "./format";

/** 第 1 天：写法同 `date` 说法的日期部分（可带纪），必须给到日；不带时段与时分。 */
export type DayOne = Pick<DateParts, "era" | "year"> & {readonly month: string; readonly day: number};

/** 第 N 天到第 M 天；`last` 为 null 表示范围没有终点（无穷的一端）。 */
export interface DayNumbers {
    readonly first: number;
    readonly last: number | null;
    /** 写法：“第 3 天”“第 3 天到第 9 天”“第 3 天之后”。 */
    readonly text: string;
}

/**
 * 第 1 天不合历法（不是给到日的日期、月或日不在历法里、纪不存在……）时给出诊断，合法时返回 null。输出 20 要求不合法时作废、写
 * `calendar-invalid` 指出这一项、按没给算：调用方拿这个结果决定写不写诊断，并且不再把它传给 {@link dateOfDayNumber}。
 */
export function dayOneProblem(compiled: CompiledCalendar, dayOne: unknown): CalendarProblem | null {
    const fail = (message: string): CalendarProblem => ({path: "/dayOne", code: "calendar-invalid", message});
    if (dayOne === null || typeof dayOne !== "object" || Array.isArray(dayOne)) return fail("dayOne must be a date");
    const value = dayOne as Record<string, unknown>;
    for (const key of Object.keys(value)) if (!["era", "year", "month", "day"].includes(key)) return fail(`dayOne is a date up to the day, "${key}" is not allowed`);
    if (typeof value.month !== "string" || typeof value.day !== "number") return fail("dayOne must be given up to the day");
    if (value.era !== undefined && typeof value.era !== "string") return fail("era must be text");
    if (typeof value.year !== "number") return fail("year must be an integer");
    const range = dateRange(compiled, value as unknown as DateParts);
    return "invalid" in range ? fail(`dayOne is not a day of the calendar (${range.invalid})`) : null;
}

/** 第 1 天那一天零点的 tick。要求 `dayOne` 已通过 {@link dayOneProblem}。 */
export function dayOneTick(compiled: CompiledCalendar, dayOne: DayOne): number {
    const range = dateRange(compiled, dayOne);
    if ("invalid" in range) throw new Error(`dayOne is not valid: ${range.invalid}`);
    return range.lo;
}

/**
 * 第 N 天（N 是不小于 1 的整数）读成的日期：第 1 天之后 N−1 天那一天，按历法算月与年，给到日。结果带不带纪随第 1 天；
 * 算出的日期超出时间的范围时为 null。
 */
export function dateOfDayNumber(compiled: CompiledCalendar, dayOne: DayOne, n: number): DayOne | null {
    if (!Number.isSafeInteger(n) || n < 1) return null;
    const start = dayOneTick(compiled, dayOne);
    // dateRange 的 lo 是 tick；整天的序号在这里换回来，一天的 tick 数对各个最小单位都是整数。
    const serial = Math.floor(start / compiled.ticksPerDay) + n - 1;
    const parts = compiled.dayParts(serial);
    const era = dayOne.era === undefined ? undefined : compiled.era(dayOne.era);
    const date = {
        ...(era === undefined ? {} : {era: era.id}),
        year: era === undefined ? parts.year : parts.year - era.start + 1,
        month: compiled.calendar.months[parts.month]!.id,
        day: parts.day,
    };
    // 经纪元年换算后重新核对：超出年份上限的日期不当作读成了。
    return "invalid" in dateRange(compiled, date) ? null : date;
}

/**
 * 查询结果的范围 `[lo, hi]`（tick，闭区间）落在第几天到第几天。范围早于第 1 天（含没有下限）时为 null：输出 20 只在范围不早于
 * 第 1 天时才另给这个写法。
 */
export function dayNumbers(compiled: CompiledCalendar, dayOne: DayOne, lo: number, hi: number): DayNumbers | null {
    const start = dayOneTick(compiled, dayOne);
    if (!Number.isFinite(lo) || lo < start) return null;
    const dayOf = (tick: number) => Math.floor((tick - start) / compiled.ticksPerDay) + 1;
    const first = dayOf(lo);
    if (!Number.isFinite(hi)) return {first, last: null, text: `第 ${String(first)} 天之后`};
    // 跨零点的时段算在它开头的那一天，与历法写法（formatRange）一致：“第 3 天深夜”不写成“第 3 天到第 4 天”。
    const within = periodOfRange(compiled, lo, hi);
    if (within !== null) return {first, last: first, text: `第 ${String(first)} 天${within.period.name}`};
    const last = Math.max(first, lastDayOf(compiled, hi) - Math.floor(start / compiled.ticksPerDay) + 1);
    return {first, last, text: last === first ? `第 ${String(first)} 天` : `第 ${String(first)} 天到第 ${String(last)} 天`};
}
