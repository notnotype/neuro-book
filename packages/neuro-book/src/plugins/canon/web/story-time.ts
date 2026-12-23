/**
 * “故事时间”设置页的判断与读写（docs/specs/canon/time.md 输出 13、20）：设置里存的是 nb-time 的历法、日期与词表，这里换成一行能写下的
 * 字，再把写的字换回去。合不合法一律问 nb-time，与项目端读设置时用的是同一套检查。
 */

import {compileCalendar, dayOneProblem, GREGORIAN, resolveFuzzy, validateCalendar} from "@notnotype/nb-time";
import type {Calendar} from "@notnotype/nb-time";

/** 存着的历法：没填是公历；`broken` 是填了但不合法，项目端会沿用上一份合法的。 */
export type StoryCalendar =
    | {readonly kind: "gregorian" | "custom"; readonly calendar: Calendar}
    | {readonly kind: "broken"; readonly calendar: Calendar; readonly problem: string};

export function storyCalendar(value: unknown): StoryCalendar {
    if (value === null || value === undefined) return {kind: "gregorian", calendar: GREGORIAN};
    const checked = validateCalendar(value);
    if (checked.ok) return {kind: "custom", calendar: checked.calendar};
    return {kind: "broken", calendar: GREGORIAN, problem: problemLine(checked.problems[0])};
}

/** 第一处不对写成一行：位置加原因。 */
function problemLine(problem: {readonly path: string; readonly message: string} | undefined): string {
    if (problem === undefined) return "";
    return problem.path === "" ? problem.message : `${problem.path}: ${problem.message}`;
}

/** 日期写成一行：`1999-10-04`，带纪年时写在前面（`靖安 3-2-1`）；存着的不是一个完整的日子时是空串。 */
export function dayOneText(value: unknown, calendar: Calendar): string {
    if (value === null || value === undefined || dayOneProblem(compileCalendar(calendar), value) !== null) return "";
    const date = value as {readonly era?: string; readonly year: number; readonly month: string; readonly day: number};
    const month = calendar.months.findIndex((item) => item.id === date.month) + 1;
    const era = date.era === undefined ? "" : `${calendar.eras?.find((item) => item.id === date.era)?.name ?? date.era} `;
    return `${era}${String(date.year)}-${String(month)}-${String(date.day)}`;
}

/** 一行字读成日期；空的是不填（null），读不出或历法里没有这一天是 undefined。 */
export function readDayOne(text: string, calendar: Calendar): Record<string, unknown> | null | undefined {
    const written = text.trim();
    if (written === "") return null;
    const parts = /^(?:(\S+)\s+)?(-?\d+)-(\d+)-(\d+)$/u.exec(written);
    if (parts === null) return undefined;
    const month = calendar.months[Number(parts[3]) - 1];
    const era = parts[1] === undefined ? undefined : calendar.eras?.find((item) => item.name === parts[1] || item.id === parts[1]);
    if (month === undefined || (parts[1] !== undefined && era === undefined)) return undefined;
    const date = {...(era === undefined ? {} : {era: era.id}), year: Number(parts[2]), month: month.id, day: Number(parts[4])};
    return dayOneProblem(compileCalendar(calendar), date) === null ? date : undefined;
}

/** 词表里自己定了几个词；没填或一个都没定时是 0。 */
export function ownWords(value: unknown): number {
    const words = value === null || typeof value !== "object" ? null : (value as {readonly words?: unknown}).words;
    return words === null || words === undefined || typeof words !== "object" ? 0 : Object.keys(words).length;
}

/** 窗口里写的一段 JSON：读得出、也合法时给出要存的值，否则给出哪里不对。 */
export type SourceReading = {readonly ok: true; readonly value: Record<string, unknown>} | {readonly ok: false; readonly problem: string};

function readObject(source: string): SourceReading {
    let value: unknown;
    try {
        value = JSON.parse(source);
    } catch (error) {
        return {ok: false, problem: error instanceof Error ? error.message : String(error)};
    }
    return value !== null && typeof value === "object" && !Array.isArray(value) ? {ok: true, value: value as Record<string, unknown>} : {ok: false, problem: "expected {…}"};
}

export function readCalendarSource(source: string): SourceReading {
    const read = readObject(source);
    if (!read.ok) return read;
    const checked = validateCalendar(read.value);
    return checked.ok ? read : {ok: false, problem: problemLine(checked.problems[0])};
}

export function readWordsSource(source: string, calendar: Calendar): SourceReading {
    const read = readObject(source);
    if (!read.ok) return read;
    const problem = resolveFuzzy(read.value, calendar).problems[0];
    return problem === undefined ? read : {ok: false, problem: problemLine(problem)};
}
