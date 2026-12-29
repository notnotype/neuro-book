/**
 * 历法编辑的草稿（docs/specs/plot/timeline-worldlines-ui.md 输出 21 到 30）：作品设置里的历法、第 1 天与词表换成一格一格能改的样子，再换
 * 回去；哪一格不对、哪些写着的日子会掉出来都在这里算。数字留着作者打的字，合不合法一律问 nb-time。
 */

import {compileCalendar, dateRange, DEFAULT_FUZZY, GREGORIAN, resolveFuzzy, validateCalendar, dayOneProblem} from "@notnotype/nb-time";
import type {Calendar, CompiledCalendar, GapUnit, Statement} from "@notnotype/nb-time";

/** 存在作品设置里的三项，没设是 null。 */
export interface StoredTime {
    readonly calendar: unknown;
    readonly dayOne: unknown;
    readonly fuzzy: unknown;
}

export interface DraftWord {
    word: string;
    min: string;
    /** 空着是没有上限。 */
    max: string;
    unit: GapUnit;
    builtin: boolean;
}

export interface CalendarDraft {
    version: number;
    unit: Calendar["unit"];
    hours: string;
    minutes: string;
    months: {id: string; name: string; days: string}[];
    leap: {every: string; offset: string; months: {id: string; days: string}[]}[];
    eras: {id: string; name: string; start: string}[];
    periods: {id: string; name: string; from: string; to: string}[];
    dayOne: {era: string; year: string; month: string; day: string} | null;
    words: DraftWord[];
    approx: {year: string; month: string; day: string; hour: string};
}

const APPROX = ["year", "month", "day", "hour"] as const;
const text = (value: unknown): string => (value === undefined || value === null ? "" : String(value));
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const records = (value: unknown): readonly Record<string, unknown>[] | null => (value === undefined ? [] : Array.isArray(value) && value.every(isRecord) ? value : null);

/** 存着的三项换成草稿；形状差得太远、一格一格放不下时为 null（那时只能改源文字）。 */
export function draftOf(stored: StoredTime): CalendarDraft | null {
    const calendar = stored.calendar ?? GREGORIAN;
    if (!isRecord(calendar)) return null;
    const [months, leap, eras, periods] = [records(calendar.months), records(calendar.leap), records(calendar.eras), records(calendar.periods)];
    if (months === null || leap === null || eras === null || periods === null || (stored.dayOne !== null && stored.dayOne !== undefined && !isRecord(stored.dayOne))) return null;
    if (leap.some((rule) => rule.months !== undefined && !isRecord(rule.months))) return null;
    const {fuzzy} = stored;
    if (fuzzy !== null && fuzzy !== undefined && !isRecord(fuzzy)) return null;
    const [own, loosened] = [fuzzy?.words ?? {}, fuzzy?.approx ?? {}];
    if (!isRecord(own) || !isRecord(loosened) || !Object.values(own).every(isRecord)) return null;
    const approx = {...DEFAULT_FUZZY.approx, ...loosened};
    const wordOf = (word: string, value: Record<string, unknown>): DraftWord => {
        return {word, min: text(value.min ?? 0), max: text(value.max), unit: (value.unit ?? "day") as GapUnit, builtin: word in DEFAULT_FUZZY.words};
    };
    return {
        version: typeof calendar.version === "number" ? calendar.version : 1,
        unit: calendar.unit === "hour" || calendar.unit === "day" ? calendar.unit : "minute",
        hours: text(calendar.hoursPerDay),
        minutes: text(calendar.minutesPerHour),
        months: months.map((month) => ({id: text(month.id), name: text(month.name), days: text(month.days)})),
        leap: leap.map((rule) => ({every: text(rule.every), offset: text(rule.offset ?? 0), months: Object.entries(isRecord(rule.months) ? rule.months : {}).map(([id, days]) => ({id, days: text(days)}))})),
        eras: eras.map((era) => ({id: text(era.id), name: text(era.name), start: text(era.start)})),
        periods: periods.map((period) => ({id: text(period.id), name: text(period.name), from: text(period.from), to: text(period.to)})),
        dayOne: isRecord(stored.dayOne) ? {era: text(stored.dayOne.era), year: text(stored.dayOne.year), month: text(stored.dayOne.month), day: text(stored.dayOne.day)} : null,
        words: Object.entries({...DEFAULT_FUZZY.words, ...own}).map(([word, gap]) => wordOf(word, gap as Record<string, unknown>)),
        approx: {year: text(approx.year), month: text(approx.month), day: text(approx.day), hour: text(approx.hour)},
    };
}

/** 一个月最多填几天：再长就画不出来，也快到时间轴算不准的地方。 */
export const MAX_DAYS = 9999;

/** 空着的、读不成数的、大到不精确的格子写成 null，校验会指出来。 */
const number = (value: string): number | null => {
    const read = value.trim() === "" ? Number.NaN : Number(value);
    return Number.isNaN(read) || Math.abs(read) > Number.MAX_SAFE_INTEGER ? null : read;
};
/** 能当天数用的数；空着、0、负数、小数都不是。 */
const wholeDays = (value: string): number | null => {
    const read = number(value);
    return read !== null && Number.isInteger(read) && read >= 1 ? read : null;
};
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function rawCalendar(draft: CalendarDraft): Record<string, unknown> {
    const written = {
        version: draft.version, unit: draft.unit, hoursPerDay: number(draft.hours), minutesPerHour: number(draft.minutes),
        months: draft.months.map((month) => ({id: month.id, name: month.name, days: number(month.days)})),
        ...(draft.leap.length === 0 ? {} : {leap: draft.leap.map((rule) => ({every: number(rule.every), ...(rule.offset.trim() === "" || number(rule.offset) === 0 ? {} : {offset: number(rule.offset)}), months: Object.fromEntries(rule.months.map((month) => [month.id, number(month.days)]))}))}),
        ...(draft.eras.length === 0 ? {} : {eras: draft.eras.map((era) => ({id: era.id, name: era.name, start: number(era.start)}))}),
        ...(draft.periods.length === 0 ? {} : {periods: draft.periods.map((period) => ({id: period.id, name: period.name, from: number(period.from), to: number(period.to)}))}),
    };
    return draft.unit === "minute" ? written : withoutHidden(written, draft);
}

/**
 * 最小单位不到分时，每小时几分、每天几小时与时段在表单里收起来，作者看不见也改不到：里面不对的不拦保存（输出 24 的问题要写在看得见的
 * 那一项旁边），存的时候换成内置的数、去掉不成立的时段。打过的字还在草稿里，单位换回去就又列出来。
 */
function withoutHidden(written: Record<string, unknown>, draft: CalendarDraft): Record<string, unknown> {
    const wrong = (calendar: Record<string, unknown>): readonly string[] => {
        const checked = validateCalendar(calendar);
        return checked.ok ? [] : checked.problems.map((problem) => problem.path);
    };
    const paths = wrong(written);
    const fixed: Record<string, unknown> = {
        ...written,
        ...(paths.includes("/minutesPerHour") ? {minutesPerHour: GREGORIAN.minutesPerHour} : {}),
        ...(draft.unit === "day" && paths.includes("/hoursPerDay") ? {hoursPerDay: GREGORIAN.hoursPerDay} : {}),
    };
    if (draft.unit !== "day" || draft.periods.length === 0) return fixed;
    const left = wrong(fixed);
    const periods = (fixed.periods as readonly unknown[]).filter((_period, index) => draft.periods[index]!.name.trim() !== "" && !left.some((path) => path === `/periods/${String(index)}` || path.startsWith(`/periods/${String(index)}/`)));
    const {periods: _dropped, ...rest} = fixed;
    return periods.length === 0 ? rest : {...rest, periods};
}
const GREGORIAN_RAW = rawCalendar(draftOf({calendar: null, dayOne: null, fuzzy: null})!);

/** 草稿换回要存的三项：与内置的一样时存“没设”。 */
export function storedOf(draft: CalendarDraft): StoredTime {
    const calendar = rawCalendar(draft);
    const words: Record<string, unknown> = {};
    for (const item of draft.words) {
        const [min, max] = [item.min.trim() === "" ? 0 : number(item.min), item.max.trim() === "" ? undefined : number(item.max)];
        const builtin = DEFAULT_FUZZY.words[item.word];
        if (builtin !== undefined && (builtin.min ?? 0) === min && builtin.max === max && builtin.unit === item.unit) continue;
        words[item.word] = {min, ...(max === undefined ? {} : {max}), unit: item.unit};
    }
    // “约几点”的放宽在最小单位是日时也收起来：写得不对就当没改
    const hiddenHour = draft.unit === "day" && !(Number.isInteger(number(draft.approx.hour)) && number(draft.approx.hour)! >= 0);
    const approx = Object.fromEntries(APPROX.flatMap((level) => ((level === "hour" && hiddenHour) || number(draft.approx[level]) === DEFAULT_FUZZY.approx[level] ? [] : [[level, number(draft.approx[level])]])));
    const fuzzy = {...(Object.keys(words).length === 0 ? {} : {words}), ...(Object.keys(approx).length === 0 ? {} : {approx})};
    const day = draft.dayOne;
    return {
        calendar: same({...calendar, version: 1}, {...GREGORIAN_RAW, version: 1}) ? null : calendar,
        dayOne: day === null ? null : {...(day.era === "" ? {} : {era: day.era}), year: number(day.year), month: day.month, day: number(day.day)},
        fuzzy: Object.keys(fuzzy).length === 0 ? null : fuzzy,
    };
}

/** 一处不对：落在哪一格、是哪一种；`message` 是 nb-time 的原话，没有专门写法的才用。 */
export interface DraftProblem {
    readonly path: string;
    readonly kind: "name" | "positive" | "noMonths" | "offset" | "monthGone" | "leapLong" | "eraOrder" | "eraRange" | "hour" | "dayOne" | "word" | "wordOrder" | "wordTwice" | "approx" | "yearLong" | "tooLong" | "other";
    readonly message: string;
}

function kindOf(path: string, message: string): DraftProblem["kind"] {
    if (path === "" && message.includes("too long")) return "yearLong";
    if (path === "/months") return "noMonths";
    if (path === "/leap") return "leapLong";
    if (path === "/dayOne") return "dayOne";
    if (/^\/(hoursPerDay|minutesPerHour|months\/\d+\/days|leap\/\d+\/every)$/u.test(path)) return "positive";
    if (/^\/leap\/\d+\/offset$/u.test(path)) return "offset";
    if (/^\/leap\/\d+\/months\//u.test(path)) return message.includes("not in months") ? "monthGone" : "positive";
    if (/^\/eras\/\d+\/start$/u.test(path)) return message.includes("within") ? "eraRange" : "eraOrder";
    if (/^\/eras\/\d+$/u.test(path)) return "eraRange";
    if (/^\/periods\/\d+\/(from|to)$/u.test(path)) return "hour";
    if (path.startsWith("/words/")) return message.includes("min must not exceed") ? "wordOrder" : "word";
    return path.startsWith("/approx/") ? "approx" : "other";
}

/** 读得成的一份历法。 */
export interface CalendarShape {
    readonly calendar: Calendar;
    readonly compiled: CompiledCalendar;
}
/** 不合法时也带 `shape`：历法本身读得成、只是第 1 天或词表不对时，月格仍要照新的历法画，不然看不出第 1 天掉到了哪里。 */
export type CheckedTime = ({readonly ok: true} & CalendarShape) | {readonly ok: false; readonly problems: readonly DraftProblem[]; readonly shape: CalendarShape | null};

/** 三项一起查（输出 24）：历法不合法时只报历法，另两项没有依据。 */
export function checkStored(stored: StoredTime): CheckedTime {
    const checked = stored.calendar === null ? {ok: true as const, calendar: GREGORIAN} : validateCalendar(stored.calendar);
    const found: DraftProblem[] = [];
    if (isRecord(stored.calendar)) for (const list of ["months", "eras", "periods"] as const) for (const [index, item] of (records(stored.calendar[list]) ?? []).entries()) {
        if (typeof item.name !== "string" || item.name.trim() === "") found.push({path: `/${list}/${String(index)}/name`, kind: "name", message: "name is empty"});
    }
    if (!checked.ok) return {ok: false, problems: [...found, ...checked.problems.map(({path, message}) => ({path, message, kind: kindOf(path, message)}))], shape: null};
    const compiled = compileCalendar(checked.calendar);
    const day = stored.dayOne === null ? null : dayOneProblem(compiled, stored.dayOne);
    if (day !== null) found.push({path: "/dayOne", kind: "dayOne", message: day.message});
    for (const {path, message} of resolveFuzzy(stored.fuzzy, checked.calendar).problems) found.push({path, message, kind: kindOf(path, message)});
    if (isRecord(stored.fuzzy) && stored.fuzzy.approx !== undefined && !isRecord(stored.fuzzy.approx)) found.push({path: "/approx", kind: "other", message: "approx must be {year?, month?, day?, hour?}"});
    return found.length > 0 ? {ok: false, problems: found, shape: {calendar: checked.calendar, compiled}} : {ok: true, calendar: checked.calendar, compiled};
}

/** 草稿自己的检查：多查存下来以后就看不出的（没起名与重名的词），和长得离谱的月。 */
export function checkDraft(draft: CalendarDraft): CheckedTime {
    const checked = checkStored(storedOf(draft));
    const own = draft.words.flatMap((item, index): DraftProblem[] => (item.word.trim() === "" ? [{path: `/words/${item.word}`, kind: "name" as const, message: "word is empty"}] : draft.words.findIndex((other) => other.word === item.word) < index ? [{path: `/words/${item.word}`, kind: "wordTwice" as const, message: "word appears twice"}] : []));
    const long = (path: string, days: string): readonly DraftProblem[] => ((number(days) ?? 0) > MAX_DAYS ? [{path, kind: "tooLong", message: `at most ${String(MAX_DAYS)} days`}] : []);
    const tooLong = [
        ...draft.months.flatMap((month, index) => long(`/months/${String(index)}/days`, month.days)),
        ...draft.leap.flatMap((rule, index) => rule.months.flatMap((month) => long(`/leap/${String(index)}/months/${month.id}`, month.days))),
    ];
    if (own.length + tooLong.length === 0) return checked;
    // 已经指出是哪个月太长，就不再笼统地说一年太长
    const rest = checked.ok ? [] : checked.problems.filter((problem) => problem.kind !== "yearLong" || tooLong.length === 0);
    return {ok: false, problems: [...rest, ...tooLong, ...own], shape: shapeOf(checked)};
}

/** 这一份里读得成的历法；历法本身不合法时为 null。 */
export const shapeOf = (checked: CheckedTime | null): CalendarShape | null => (checked === null ? null : checked.ok ? checked : checked.shape);

const unused = (prefix: string, taken: readonly {readonly id: string}[]): string => {
    for (let n = taken.length + 1; ; n += 1) if (!taken.some((item) => item.id === `${prefix}${String(n)}`)) return `${prefix}${String(n)}`;
};
export const addMonth = (draft: CalendarDraft, name: string): void => void draft.months.push({id: unused("m", draft.months), name, days: draft.months.at(-1)?.days ?? "30"});
export const addEra = (draft: CalendarDraft, name: string): void => void draft.eras.push({id: unused("e", draft.eras), name, start: String((number(draft.eras.at(-1)?.start ?? "0") ?? 0) + (draft.eras.length === 0 ? 1 : 100))});
export const addPeriod = (draft: CalendarDraft, name: string): void => {
    const hours = number(draft.hours) ?? 24;
    const from = (number(draft.periods.at(-1)?.to ?? "0") ?? 0) % hours;
    draft.periods.push({id: unused("p", draft.periods), name, from: String(from), to: String((from + 2) % hours)});
};
export const addLeap = (draft: CalendarDraft): void => {
    const month = draft.months.at(-1);
    draft.leap.push({every: "4", offset: "0", months: month === undefined ? [] : [{id: month.id, days: String((number(month.days) ?? 30) + 1)}]});
};
/** 去掉一个月：闰年规则里提到它的那一格一起去掉，规则空了整条去掉。 */
export function removeMonth(draft: CalendarDraft, index: number): void {
    const [gone] = draft.months.splice(index, 1);
    for (const rule of draft.leap) rule.months = rule.months.filter((month) => month.id !== gone?.id);
    draft.leap = draft.leap.filter((rule) => rule.months.length > 0);
}
export function moveMonth(draft: CalendarDraft, index: number, by: 1 | -1): void {
    const [month] = draft.months.splice(index, 1);
    if (month !== undefined) draft.months.splice(index + by, 0, month);
}

/** 闰年规则里写着这个月的那几格。 */
const leapCells = (draft: CalendarDraft, id: string): {id: string; days: string}[] => draft.leap.flatMap((rule) => rule.months.filter((month) => month.id === id));
/** 改天数之前的样子：打字会经过“3”再到“38”，闰年多出的几天要按打字之前的差来算。 */
export interface DaysAnchor {
    readonly days: number;
    /** 填得不对的那一格是 null：没有差可守，不动它。 */
    readonly leap: readonly (number | null)[];
}
/** 那个月现在填得不对时为 null：拿半截的数当依据，会把闰年的天数推得很高。 */
export function daysAnchor(draft: CalendarDraft, id: string): DaysAnchor | null {
    const days = wholeDays(draft.months.find((month) => month.id === id)?.days ?? "");
    return days === null ? null : {days, leap: leapCells(draft, id).map((cell) => wholeDays(cell.days))};
}
/** 改一个月的天数：闰年规则里的这个月跟着多或少同样几天，闰年比平年多出来的天数不变。 */
export function setMonthDays(draft: CalendarDraft, id: string, value: string, anchor: DaysAnchor | null = daysAnchor(draft, id)): void {
    const month = draft.months.find((item) => item.id === id);
    if (month === undefined) return;
    month.days = value;
    const days = wholeDays(value);
    if (anchor === null || days === null) return;
    for (const [index, cell] of leapCells(draft, id).entries()) {
        const was = anchor.leap[index] ?? null;
        if (was !== null) cell.days = String(Math.max(1, was + days - anchor.days));
    }
}
export const stepMonthDays = (draft: CalendarDraft, id: string, by: 1 | -1): void => {
    const days = number(draft.months.find((month) => month.id === id)?.days ?? "") ?? 0;
    if (days + by >= 1) setMonthDays(draft, id, String(days + by));
};
/** 把一个月放长到装得下第 `day` 天，平年与闰年都装得下，闰年多出的几天照旧；本来就够长的不动。 */
export function fitMonth(draft: CalendarDraft, id: string, day: number): void {
    if ((number(draft.months.find((month) => month.id === id)?.days ?? "") ?? 0) < day) setMonthDays(draft, id, String(day));
    for (const cell of leapCells(draft, id)) if ((number(cell.days) ?? 0) < day) cell.days = String(day);
}
/** 草稿里的历法和这一份是不是一样（版本号不算）。 */
export const sameCalendar = (draft: CalendarDraft, calendar: Calendar): boolean => same({...rawCalendar(draft), version: 1}, {...rawCalendar(draftOf({calendar, dayOne: null, fuzzy: null})!), version: 1});

/** 套模板只换历法：词表不动；第 1 天按第几个月、第几日挪过去，放不下的收到那个月最后一天（输出 22）。 */
export function applyTemplate(draft: CalendarDraft, calendar: Calendar): CalendarDraft {
    const next = draftOf({calendar, dayOne: null, fuzzy: null})!;
    let dayOne: CalendarDraft["dayOne"] = null;
    if (draft.dayOne !== null) {
        const month = next.months[Math.max(0, Math.min(next.months.length - 1, draft.months.findIndex((item) => item.id === draft.dayOne!.month)))]!;
        const era = draft.eras.find((item) => item.id === draft.dayOne!.era);
        const absolute = (number(draft.dayOne.year) ?? 1) + (era === undefined ? 0 : (number(era.start) ?? 1) - 1);
        dayOne = {era: "", year: String(absolute), month: month.id, day: String(Math.max(1, Math.min(number(draft.dayOne.day) ?? 1, number(month.days) ?? 1)))};
    }
    return {...next, version: draft.version, dayOne, words: draft.words, approx: draft.approx};
}

/** 作品里写着的一条日期说法。 */
export interface UsedDate {
    readonly change: string;
    readonly text: string;
    readonly statement: Extract<Statement, {kind: "date"}>;
}

/** 写着的日子落在月格的哪里（输出 25、26）：`out` 是这个月放不下它了。 */
export interface DayMark {
    readonly month: string;
    readonly day: number;
    readonly out: boolean;
    readonly used: UsedDate;
}

export function marksOf(calendar: Calendar, compiled: CompiledCalendar, used: readonly UsedDate[]): readonly DayMark[] {
    return used.flatMap((item) => {
        const {day} = item.statement;
        const month = monthInYear(calendar, compiled, item.statement);
        return day === undefined || month === null ? [] : [{month: month.id, day, out: day > month.days, used: item}];
    });
}

/** 一条日期写的那个月，在它写的那一年有几天；没写月、或这个月不在历法里时为 null。 */
export function monthInYear(calendar: Calendar, compiled: CompiledCalendar, date: UsedDate["statement"]): {readonly id: string; readonly name: string; readonly days: number} | null {
    const index = date.month === undefined ? undefined : compiled.monthIndex(date.month);
    if (index === undefined) return null;
    const start = date.era === undefined ? undefined : compiled.era(date.era);
    // 纪没了就按写着的年数当绝对年份：只为知道那一年是不是闰年
    const absolute = start === undefined ? date.year : start.start + date.year - 1;
    const {id, name} = calendar.months[index]!;
    return {id, name, days: compiled.monthDays(absolute)[index] ?? 0};
}

/** 有几句话在用它（输出 23）。 */
export const usesOf = (used: readonly UsedDate[], list: "month" | "era" | "period", id: string): number => used.filter((item) => item.statement[list] === id).length;

/** 由草稿算出来的样子（输出 25）。 */
export interface CalendarLook {
    readonly common: number;
    /** 与平年天数不同的几种年份各多少天。 */
    readonly leap: readonly number[];
    /** 从 `from` 起最近的几个闰年（绝对年份）。 */
    readonly leapYears: readonly number[];
}

export function lookOf(compiled: CompiledCalendar, from: number): CalendarLook {
    const total = (year: number): number => compiled.monthDays(year).reduce((sum, days) => sum + days, 0);
    const common = compiled.calendar.months.reduce((sum, month) => sum + month.days, 0);
    const leapYears: number[] = [];
    const lengths = new Set<number>();
    for (let year = from; year < from + Math.min(compiled.cycle * 3, 2000) && leapYears.length < 3; year += 1) {
        const days = total(year);
        const plain = compiled.monthDays(year).every((value, index) => value === compiled.calendar.months[index]!.days);
        if (plain) continue;
        leapYears.push(year);
        lengths.add(days);
    }
    return {common, leap: [...lengths], leapYears};
}

/** 第 1 天所在的绝对年份；没有第 1 天时从最后一纪的元年看起。 */
export function yearOfDayOne(compiled: CompiledCalendar, dayOne: unknown): number {
    if (isRecord(dayOne)) {
        const range = dateRange(compiled, dayOne as never);
        if (!("invalid" in range)) return compiled.dayParts(Math.floor(range.lo / compiled.ticksPerDay)).year;
    }
    return compiled.calendar.eras?.at(-1)?.start ?? 1;
}
