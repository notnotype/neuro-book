/**
 * 历法编辑器正看着的那一天，与一页月历上的格子（docs/specs/plot/timeline-worldlines-ui.md 输出 21、25、26）。年一律是绝对年份，纪年只在
 * 写出来与写进第 1 天时才换算；月用 id，挪了次序、改了名字还认得。
 */

import {dateOfDayNumber, formatRange, GREGORIAN} from "@notnotype/nb-time";
import type {CompiledCalendar, DayOne} from "@notnotype/nb-time";

import {sameCalendar, yearOfDayOne} from "./calendar-draft";
import type {CalendarDraft, DayMark, UsedDate} from "./calendar-draft";

export interface CalendarView {
    readonly year: number;
    readonly month: string;
    readonly day: number;
}

/** 一页最多画这么多格；更长的月只在天数框里改。 */
export const MAX_CELLS = 400;

const whole = (value: string): number => (/^\d+$/u.test(value.trim()) ? Number(value) : 0);
export const baseDays = (draft: CalendarDraft, id: string): number => whole(draft.months.find((month) => month.id === id)?.days ?? "");
/** 闰年规则里这个月最多几天。 */
export const longestDays = (draft: CalendarDraft, id: string): number => Math.max(baseDays(draft, id), ...draft.leap.flatMap((rule) => rule.months.filter((month) => month.id === id).map((month) => whole(month.days))));

const eraOf = (compiled: CompiledCalendar, year: number) => compiled.calendar.eras?.findLast((era) => era.start <= year);
/** 纪没了的日期按写着的年数当绝对年份。 */
const absoluteYear = (compiled: CompiledCalendar, date: {readonly era?: string; readonly year: number}): number => {
    const era = date.era === undefined ? undefined : compiled.era(date.era);
    return era === undefined ? date.year : era.start + date.year - 1;
};

/** 写着的日期落在哪；不查那个月放不放得下，放不下的也要指得出是哪一天。没写到日的为 null。 */
export function viewOf(compiled: CompiledCalendar, date: {readonly era?: string; readonly year: number; readonly month?: string; readonly day?: number}): CalendarView | null {
    if (date.month === undefined || date.day === undefined || compiled.monthIndex(date.month) === undefined || !Number.isInteger(date.year) || !Number.isInteger(date.day)) return null;
    return {year: absoluteYear(compiled, date), month: date.month, day: date.day};
}

/** 这一天写成日期，带上它所在的那一纪。 */
export function dateOf(compiled: CompiledCalendar, view: CalendarView): DayOne {
    const era = eraOf(compiled, view.year);
    return {...(era === undefined ? {} : {era: era.id}), year: era === undefined ? view.year : view.year - era.start + 1, month: view.month, day: view.day};
}

const serialOf = (compiled: CompiledCalendar, view: CalendarView): number => compiled.monthStart(view.year, compiled.monthIndex(view.month) ?? 0) + view.day - 1;
/** 是故事的第几天；早于第 1 天时是 0 或负数。 */
export const dayNumberOf = (compiled: CompiledCalendar, origin: CalendarView, view: CalendarView): number => serialOf(compiled, view) - serialOf(compiled, origin) + 1;
export function viewOfDayNumber(compiled: CompiledCalendar, dayOne: DayOne, n: number): CalendarView | null {
    const date = dateOfDayNumber(compiled, dayOne, n);
    return date === null ? null : viewOf(compiled, date);
}

/** 界面里数字两边留空，和时间轴的写法一致。 */
const spaced = (written: string): string => written.replace(/\d+/gu, " $& ").trim();
export function yearText(compiled: CompiledCalendar, year: number): string {
    const day = compiled.ticksPerDay;
    return spaced(formatRange(compiled, compiled.daysBefore(year) * day, compiled.daysBefore(year + 1) * day - 1).text);
}
/** 哪年哪月哪日；放不下的那一天也写得出来。 */
export const viewText = (compiled: CompiledCalendar, view: CalendarView, month: string): string => `${yearText(compiled, view.year)} ${spaced(`${month}${String(view.day)}日`)}`;

/** 离这一年最近、这个月更长的那一年（往后优先）；没有时为 null。 */
export function longerYearNear(compiled: CompiledCalendar, month: string, year: number): number | null {
    const index = compiled.monthIndex(month);
    if (index === undefined) return null;
    const now = compiled.monthDays(year)[index]!;
    for (let step = 1; step <= Math.min(compiled.cycle, 5000); step += 1) for (const other of [year + step, year - step]) if (compiled.monthDays(other)[index]! > now) return other;
    return null;
}

/**
 * 打开时先看哪一天：第 1 天；没定就看书里最早写着的日子；一处都没写过时，公历停在今年，自定的历法停在最后一纪的元年。
 */
export function homeOf(draft: CalendarDraft, compiled: CompiledCalendar, origin: CalendarView | null, used: readonly UsedDate[], thisYear: number): CalendarView {
    if (origin !== null) return origin;
    const written = used.flatMap((item) => viewOf(compiled, item.statement) ?? []);
    if (written.length > 0) return written.reduce((first, view) => (serialOf(compiled, view) < serialOf(compiled, first) ? view : first));
    return {year: sameCalendar(draft, GREGORIAN) ? thisYear : yearOfDayOne(compiled, null), month: draft.months[0]?.id ?? "", day: 1};
}

export interface DayCell {
    readonly day: number;
    /** `leap` 是闰年多出来的一天；`leap-off` 是这一年没有、闰年才有；`gap` 与 `out` 在月末之后，`out` 写着放不下的日子。 */
    readonly kind: "day" | "leap" | "leap-off" | "gap" | "out";
    readonly dayOne: boolean;
    /** 正好写着这一年这一天的。 */
    readonly here: readonly DayMark[];
    /** 写着别的年份同一天的。 */
    readonly elsewhere: readonly DayMark[];
}
export interface MonthPage {
    /** 这一年这个月有几天。 */
    readonly days: number;
    readonly cells: readonly DayCell[];
    /** “加一天”的格子放在第几个：下一天的位置空着就紧跟月末，被占着就放到最后。 */
    readonly growAt: number;
    /** 要装下全部掉出去的日子，得有几天；没有掉出去的为 0。 */
    readonly fit: number;
}

/** 掉出去的日子离月末太远时，中间空着的不一格一格画。 */
const MAX_GAP = 21;

/** `compiled` 为 null 是草稿里的历法现在读不成：按填着的天数画，不分平年闰年。 */
export function monthPage(draft: CalendarDraft, compiled: CompiledCalendar | null, view: CalendarView, marks: readonly DayMark[], origin: CalendarView | null): MonthPage {
    const base = baseDays(draft, view.month);
    const index = compiled?.monthIndex(view.month);
    const days = compiled === null || index === undefined ? base : (compiled.monthDays(view.year)[index] ?? base);
    const own = marks.filter((mark) => mark.month === view.month);
    const yearOf = (mark: DayMark): number => (compiled === null ? view.year : absoluteYear(compiled, mark.used.statement));
    const originHere = origin !== null && origin.month === view.month;
    const originOut = originHere && compiled !== null && index !== undefined && origin.day > (compiled.monthDays(origin.year)[index] ?? 0);
    const cell = (day: number, kind: DayCell["kind"]): DayCell => {
        const written = own.filter((mark) => mark.day === day);
        return {day, kind, dayOne: originHere && origin.day === day && (origin.year === view.year || kind === "out"), here: written.filter((mark) => yearOf(mark) === view.year), elsewhere: written.filter((mark) => yearOf(mark) !== view.year)};
    };
    const cells = Array.from({length: Math.min(days, MAX_CELLS)}, (_, at) => cell(at + 1, at + 1 > base ? "leap" : "day"));
    const outs = new Set([...own.filter((mark) => mark.out).map((mark) => mark.day), ...(originOut ? [origin.day] : [])]);
    const fit = Math.max(0, ...outs);
    const longest = longestDays(draft, view.month);
    const last = Math.min(Math.max(fit, longest), days + MAX_GAP);
    const after: DayCell[] = [];
    if (days <= MAX_CELLS) {
        for (let day = days + 1; day <= last; day += 1) after.push(cell(day, outs.has(day) ? "out" : day <= longest ? "leap-off" : "gap"));
        for (const day of [...outs].sort((a, b) => a - b)) if (day > last) after.push(cell(day, "out"));
    }
    // 紧跟月末的空格就是“加一天”自己的位置
    const nextFree = after[0] === undefined || after[0].kind === "gap" || after[0].day !== days + 1;
    if (nextFree && after[0]?.day === days + 1) after.shift();
    return {days, cells: [...cells, ...after], growAt: nextFree ? cells.length : cells.length + after.length, fit};
}

/** 几个月里格子最多的那一页要几行：翻月时下面的东西不上下跳。 */
export function pageRows(draft: CalendarDraft, marks: readonly DayMark[]): number {
    const cells = Math.max(1, ...draft.months.map((month) => Math.max(longestDays(draft, month.id), ...marks.filter((mark) => mark.out && mark.month === month.id).map((mark) => Math.min(mark.day, longestDays(draft, month.id) + MAX_GAP))) + 1));
    return Math.ceil(Math.min(cells, 56) / 7);
}
