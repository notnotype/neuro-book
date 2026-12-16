/**
 * 中文时间说法的规则读法（docs/specs/canon/time.md 输出 19、20）：一句中文读成 nb-time 的说法候选。
 *
 * 不是通用的中文日期解析：小说里的时间大多按自定义历法（纪、月名、时段名都是作者起的）写，现成的日期解析库（例如 chrono-node）
 * 只会给出公历日期，认不了这些名字，所以读法对着传入的历法写。读不出就返回空列表，由调用方存成只有原话的说法（输出 18）；
 * 宁可读不出，也不把没把握的话读成会进网络的说法。纯函数：同一份输入总给同一份结果，不读时钟，不调用模型。
 */

import {compileCalendar, type Calendar, type CalendarEra, type CompiledCalendar, type DateParts} from "./calendar";
import {dateOfDayNumber, dayOneProblem, type DayOne} from "./dayone";
import {DEFAULT_FUZZY, type FuzzyTable, type GapSpec, type GapUnit} from "./fuzzy";
import {lowerStatement, validateStatements, type Basis, type Statement} from "./statements";

/** 原话的长度上限（UTF-16 码元，输出 9 对只有原话的说法的同一条限制）。 */
const MAX_QUOTE_LENGTH = 200;

// ---------------------------------------------------------------------------
// 数
// ---------------------------------------------------------------------------

const DIGITS: ReadonlyMap<string, number> = new Map([["零", 0], ["〇", 0], ["一", 1], ["二", 2], ["两", 2], ["三", 3], ["四", 4], ["五", 5], ["六", 6], ["七", 7], ["八", 8], ["九", 9]]);
const SMALL_UNITS: ReadonlyMap<string, number> = new Map([["十", 10], ["百", 100], ["千", 1000]]);
/** 一个数在原话里的写法（阿拉伯数字、中文数字与十百千万）；正则里用，之后交给 {@link readNumber} 读值。 */
const NUMBER_TEXT = "[0-9零〇一二两三四五六七八九十百千万]+";

/**
 * 读一个非负整数：阿拉伯数字（全角同半角）与中文数字（“十五”“二十三”“一百零五”“一万二千”“两”）。全是数字没有单位的中文写法按位读
 * （“二〇二五”是 2025，年份常这样写）；“一百五”这样省了末位单位的口语写法读成 150。读不出或超出安全整数时为 null。
 */
export function readNumber(text: string): number | null {
    const s = text.normalize("NFKC").trim();
    if (s === "") return null;
    if (/^[0-9]+$/u.test(s)) return safe(Number(s));
    if ([...s].every((char) => DIGITS.has(char))) return safe(Number([...s].map((char) => DIGITS.get(char)!).join("")));
    const wan = s.indexOf("万");
    if (wan < 0) return readSection(s);
    const high = readSection(s.slice(0, wan));
    if (high === null || s.indexOf("万", wan + 1) >= 0) return null;
    const rest = s.slice(wan + 1);
    if (rest === "") return safe(high * 10000);
    // “一万二”这种省略末位单位的写法在万以下不明确，不读。
    if (/^[一二两三四五六七八九]$/u.test(rest)) return null;
    const low = readSection(rest);
    return low === null ? null : safe(high * 10000 + low);
}

const safe = (value: number): number | null => (Number.isSafeInteger(value) ? value : null);

/** 万以下的中文数：单位从大到小各出现一次，单位前要有数（开头的“十”除外）。 */
function readSection(s: string): number | null {
    let total = 0;
    let digit: number | null = null;
    let lastUnit = Number.POSITIVE_INFINITY;
    let zero = false;
    for (const char of s) {
        const value = DIGITS.get(char);
        if (value !== undefined) {
            if (digit !== null) return null;
            if (value === 0) zero = true;
            else digit = value;
            continue;
        }
        const unit = SMALL_UNITS.get(char);
        if (unit === undefined || unit >= lastUnit) return null;
        if (digit === null) {
            if (unit !== 10 || total !== 0 || lastUnit !== Number.POSITIVE_INFINITY || zero) return null;
            digit = 1;
        }
        total += digit * unit;
        digit = null;
        lastUnit = unit;
    }
    if (digit === null) return zero ? null : total;
    if (lastUnit === Number.POSITIVE_INFINITY) return digit;
    // “一百零五”“二十三”末位就是个位；“一百五”省了单位，读成一百五十。
    return total + (zero || lastUnit === 10 ? digit : (digit * lastUnit) / 10);
}

// ---------------------------------------------------------------------------
// 读法
// ---------------------------------------------------------------------------

/** 读出的说法属于哪一类（输出 19 的几类；界面可以按它给候选起名）。 */
export type ReadingRule = "date" | "day-number" | "relative" | "fuzzy" | "simultaneous";

export interface ChineseReading {
    readonly statement: Statement;
    readonly rule: ReadingRule;
    /**
     * 原话没写、按第 1 天补上的那几级：只写了“3 月”“5 号”时年（和月）取第 1 天的。补出来的不如原话写明的可靠，
     * 调用方可以据此提示作者核对。
     */
    readonly assumed: readonly ("year" | "month")[];
}

export interface ChineseReadingOptions {
    readonly calendar: Calendar;
    /** 读出的说法的来源，调用方定（作者手输写 `author`）。 */
    readonly basis: Basis;
    /** 模糊词表；缺省用内置的。 */
    readonly fuzzy?: FuzzyTable;
    /** 第 1 天。不合历法时按没给算（用 `dayOneProblem` 给诊断）。 */
    readonly dayOne?: DayOne;
    /** 参照事件（剧情变更 id）：“三天后”“同时”这类相对的写法相对它的起点；没给时相对的写法读不出。 */
    readonly ref?: string;
}

const compiledCache = new WeakMap<Calendar, CompiledCalendar>();
function compiledOf(calendar: Calendar): CompiledCalendar {
    let compiled = compiledCache.get(calendar);
    if (compiled === undefined) compiledCache.set(calendar, (compiled = compileCalendar(calendar)));
    return compiled;
}

/** 名字长的先试：“十二月”要先于“十月”，“清晨”要先于它的子串。 */
const longestFirst = <T>(items: readonly T[], name: (item: T) => string): T[] => [...items].sort((a, b) => name(b).length - name(a).length);

/** 还没带原话与来源的说法：读法各处只管说法的内容，`quote` 与 `basis` 在 {@link readChineseTime} 里统一补。 */
type Unbased = Statement extends infer S ? (S extends unknown ? Omit<S, "quote" | "basis"> : never) : never;

interface Context {
    readonly calendar: Calendar;
    readonly compiled: CompiledCalendar;
    readonly fuzzy: FuzzyTable;
    readonly dayOne: DayOne | undefined;
    readonly ref: string | undefined;
}

/**
 * 一句中文读成说法候选，按把握从高到低排；读不出时为空列表。认的写法（例子按王历：一年十二个月、纪“王历”、时段“清晨”“深夜”）：
 * - 日期（`date`）：“王历 612 年霜月 3 日清晨”“612 年”“霜月”“十二月 3 号”“2025-09-03”，给到哪一级就到哪一级；前后带“约”“大约”
 *   “左右”时加 `approx`。只写月、日没写年时，年取第 1 天的；
 * - 第 N 天（输出 20）：“第三天清晨”，要给第 1 天；
 * - 相对：“三天后”“两个月前”“过了一年”“两三天后”“三年半以后”，换成对参照事件起点的 `after`、`before`，间隔的 `min`、`max`
 *   都是写的数（“三天”是 3 到 3）；“几天后”“不久之后”“多年以后”按模糊词表换成 `{word}`；
 * - 同时：“同时”“与此同时”换成间隔为零的 `after`。
 * 说法的 `quote` 是原话，`basis` 取自 `options`。读出的说法都过了 `validateStatements` 与 `lowerStatement`（日期不成立、单位比历法
 * 细、词不在词表里的都不返回）。原话超过 200 个 UTF-16 码元时读不出。
 */
export function readChineseTime(text: string, options: ChineseReadingOptions): ChineseReading[] {
    if (text.length > MAX_QUOTE_LENGTH) return [];
    const quote = text.trim();
    // NFKC 把全角数字、标点与字母换成半角；空白在中文说法里没有意义（“第 3 天”“王历 612 年”）。
    const body = quote.normalize("NFKC").replace(/\s+/gu, "").replace(/[,.;:!?，。；：！？、]+$/u, "");
    if (body === "") return [];
    const compiled = compiledOf(options.calendar);
    const dayOne = options.dayOne !== undefined && dayOneProblem(compiled, options.dayOne) === null ? options.dayOne : undefined;
    const context: Context = {calendar: options.calendar, compiled, fuzzy: options.fuzzy ?? DEFAULT_FUZZY, dayOne, ref: options.ref};
    const found: ChineseReading[] = [];
    const accept = (statement: Statement, rule: ReadingRule, assumed: readonly ("year" | "month")[] = []) => {
        if (validateStatements([statement], options.calendar).length > 0 || lowerStatement(statement, compiled, context.fuzzy).kind === "invalid") return;
        found.push({statement, rule, assumed});
    };
    const withBasis = (statement: Unbased): Statement => ({...statement, quote, basis: options.basis});

    const simultaneous = readSimultaneous(body, context);
    if (simultaneous !== null) accept(withBasis(simultaneous), "simultaneous");

    // “约”“左右”只对日期有意义；相对的写法不接受它们，所以下面两类读的是去掉它们的话，相对的读原句。
    const approx = APPROX_PREFIX.test(body) || APPROX_SUFFIX.test(body);
    const dateBody = body.replace(APPROX_PREFIX, "").replace(APPROX_SUFFIX, "");
    const dayNumber = readDayNumber(dateBody, context);
    if (dayNumber !== null) accept(withBasis({kind: "date", ...dayNumber, ...(approx ? {approx: true} : {})}), "day-number");
    const date = readDate(dateBody, context);
    if (date !== null) accept(withBasis({kind: "date", ...date.parts, ...(approx ? {approx: true} : {})}), "date", date.assumed);

    const relative = readRelative(body, context);
    if (relative !== null) accept(withBasis(relative.statement), relative.rule);
    return found;
}

// ---------------------------------------------------------------------------
// 同时
// ---------------------------------------------------------------------------

function readSimultaneous(body: string, context: Context): Unbased | null {
    if (context.ref === undefined || !/^(?:与此同时|同时|同一时间|同一时刻)$/u.test(body)) return null;
    // 间隔的单位不能比历法的最小单位细，所以零间隔也用历法自己的单位。
    return {kind: "after", of: context.ref, gap: {min: 0, max: 0, unit: context.calendar.unit}};
}

// ---------------------------------------------------------------------------
// 日期与第 N 天
// ---------------------------------------------------------------------------

const APPROX_PREFIX = /^(?:大约|大概|差不多|约)/u;
const APPROX_SUFFIX = /(?:左右|前后|上下)$/u;

/** 时段名放在日后面；没有时段是空，不认识的词读不出。 */
function readPeriod(rest: string, context: Context): {readonly period?: string} | null {
    if (rest === "") return {};
    const period = (context.calendar.periods ?? []).find((item) => item.name === rest);
    return period === undefined ? null : {period: period.id};
}

function readDayNumber(body: string, context: Context): DateParts | null {
    const match = new RegExp(`^第(${NUMBER_TEXT})[天日](.*)$`, "u").exec(body);
    if (match === null || context.dayOne === undefined) return null;
    const n = readNumber(match[1]!);
    const period = readPeriod(match[2]!, context);
    if (n === null || period === null) return null;
    const date = n === 0 ? null : dateOfDayNumber(context.compiled, context.dayOne, n);
    return date === null ? null : {...date, ...period};
}

/** 月：历法里月的名字先认，再认“N 月”（N 是第几个月，月名是数字的历法也走名字）。 */
function readMonth(rest: string, context: Context): {readonly id: string; readonly length: number} | null {
    const months = context.calendar.months;
    for (const month of longestFirst(months, (item) => item.name)) if (rest.startsWith(month.name)) return {id: month.id, length: month.name.length};
    const match = new RegExp(`^(${NUMBER_TEXT})月`, "u").exec(rest);
    const n = match === null ? null : readNumber(match[1]!);
    return match !== null && n !== null && n >= 1 && n <= months.length ? {id: months[n - 1]!.id, length: match[0].length} : null;
}

function readDate(body: string, context: Context): {readonly parts: DateParts; readonly assumed: ("year" | "month")[]} | null {
    const {calendar} = context;
    let rest = body;
    let era: CalendarEra | undefined;
    for (const item of longestFirst(calendar.eras ?? [], (candidate) => candidate.name)) {
        if (!rest.startsWith(item.name)) continue;
        era = item;
        rest = rest.slice(item.name.length);
        break;
    }
    let year: number | undefined;
    let month: string | undefined;
    let day: number | undefined;
    const iso = era === undefined ? /^(\d{3,})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?/u.exec(rest) : null;
    if (iso !== null) {
        const monthOfCalendar = calendar.months[Number(iso[2]) - 1];
        if (monthOfCalendar === undefined) return null;
        year = Number(iso[1]);
        month = monthOfCalendar.id;
        if (iso[3] !== undefined) day = Number(iso[3]);
        rest = rest.slice(iso[0].length);
    } else {
        const yearMatch = new RegExp(`^(${NUMBER_TEXT})年`, "u").exec(rest);
        if (yearMatch !== null) {
            const value = readNumber(yearMatch[1]!);
            // 不写纪时三位以下的“N 年”留给间隔（“三年”“十年”是一段时间，不是第 3 年）。
            if (value === null || value < 1 || (era === undefined && value < 100)) return null;
            year = value;
            rest = rest.slice(yearMatch[0].length);
        } else if (era !== undefined) return null;
        const monthMatch = readMonth(rest, context);
        if (monthMatch !== null) {
            month = monthMatch.id;
            rest = rest.slice(monthMatch.length);
        }
        const dayMatch = new RegExp(`^(${NUMBER_TEXT})[日号]`, "u").exec(rest);
        const value = dayMatch === null ? null : readNumber(dayMatch[1]!);
        if (dayMatch !== null) {
            if (value === null) return null;
            day = value;
            rest = rest.slice(dayMatch[0].length);
        }
    }
    const period = readPeriod(rest, context);
    if (period === null || (year === undefined && month === undefined && day === undefined)) return null;
    const assumed: ("year" | "month")[] = [];
    if (year === undefined) {
        // 没写年：取第 1 天的年（和纪）；只写了日时月也取第 1 天的。没有第 1 天就没处可取。
        if (context.dayOne === undefined) return null;
        year = context.dayOne.year;
        if (context.dayOne.era !== undefined) era = context.compiled.era(context.dayOne.era);
        assumed.push("year");
        if (month === undefined) {
            month = context.dayOne.month;
            assumed.push("month");
        }
    }
    return {parts: {...(era === undefined ? {} : {era: era.id}), year, ...(month === undefined ? {} : {month}), ...(day === undefined ? {} : {day}), ...period}, assumed};
}

// ---------------------------------------------------------------------------
// 相对
// ---------------------------------------------------------------------------

const AFTER_SUFFIXES = ["之后", "以后", "过后", "后"];
const BEFORE_SUFFIXES = ["之前", "以前", "前"];
const GAP_UNITS: Readonly<Record<string, {readonly unit: GapUnit; readonly classifier: boolean}>> = {
    年: {unit: "year", classifier: false},
    月: {unit: "month", classifier: true},
    天: {unit: "day", classifier: false},
    日: {unit: "day", classifier: false},
    小时: {unit: "hour", classifier: true},
    钟头: {unit: "hour", classifier: true},
    分钟: {unit: "minute", classifier: false},
};

function readRelative(body: string, context: Context): {readonly statement: Unbased; readonly rule: ReadingRule} | null {
    if (context.ref === undefined) return null;
    let rest = body;
    const lead = /^(?:又过了|过了|隔了)/u.exec(rest);
    if (lead !== null) rest = rest.slice(lead[0].length);
    let direction: "after" | "before" | null = null;
    for (const [suffixes, name] of [[AFTER_SUFFIXES, "after"], [BEFORE_SUFFIXES, "before"]] as const) {
        const suffix = suffixes.find((item) => rest.endsWith(item));
        if (suffix === undefined) continue;
        direction = name;
        rest = rest.slice(0, -suffix.length);
        break;
    }
    // “过了三天”说的是之后，不写后缀；写了“前”就矛盾，不读。
    if (lead !== null) direction ??= "after";
    if (direction === null || (lead !== null && direction !== "after")) return null;
    const gap = readGap(rest, context);
    if (gap === null) return null;
    return {statement: {kind: direction, of: context.ref, gap}, rule: "word" in gap ? "fuzzy" : "relative"};
}

/** 一段间隔：“三天”“两个月”“两三天”“三到五年”“三年多”“三年半”“半年”“半天”“半小时”，或词表里的模糊词。 */
function readGap(s: string, context: Context): GapSpec | null {
    if (Object.hasOwn(context.fuzzy.words, s)) return {word: s};
    const {calendar} = context;
    if (s === "半年") return {min: 6, max: 6, unit: "month"};
    if (s === "半天" || s === "半日") return calendar.hoursPerDay % 2 === 0 ? {min: calendar.hoursPerDay / 2, max: calendar.hoursPerDay / 2, unit: "hour"} : null;
    if (s === "半小时" || s === "半个小时" || s === "半钟头") return calendar.minutesPerHour % 2 === 0 ? {min: calendar.minutesPerHour / 2, max: calendar.minutesPerHour / 2, unit: "minute"} : null;
    const yearAndHalf = new RegExp(`^(${NUMBER_TEXT})年半$`, "u").exec(s);
    if (yearAndHalf !== null) {
        const years = readNumber(yearAndHalf[1]!);
        return years === null || years < 1 ? null : {min: years * 12 + 6, max: years * 12 + 6, unit: "month"};
    }
    const match = new RegExp(`^(${NUMBER_TEXT}(?:[到至]${NUMBER_TEXT})?)(个)?(年|月|天|日|小时|钟头|分钟)(多)?$`, "u").exec(s);
    if (match === null) return null;
    const range = readCount(match[1]!);
    const unit = GAP_UNITS[match[3]!]!;
    if (range === null || range.min < 1 || (match[2] !== undefined && !unit.classifier)) return null;
    // “三月后”是三个月后，但只认到十二：再大的写法更像别的意思。
    if (match[3] === "月" && match[2] === undefined && range.max > 12) return null;
    // “三年多”是三年到四年之间；和范围同时写（“三到五年多”）没有明确的意思。
    if (match[4] !== undefined) return range.min === range.max ? {min: range.min, max: range.min + 1, unit: unit.unit} : null;
    return {min: range.min, max: range.max, unit: unit.unit};
}

/** 间隔里的数：一个数、“三到五”“三至五”，或两位个位数连写的“两三”“三五”（后一位比前一位大）。 */
function readCount(text: string): {readonly min: number; readonly max: number} | null {
    const pair = /^([一二两三四五六七八九])([一二两三四五六七八九])$/u.exec(text);
    if (pair !== null) {
        const [low, high] = [DIGITS.get(pair[1]!)!, DIGITS.get(pair[2]!)!];
        if (high > low) return {min: low, max: high};
    }
    const [from, to] = text.split(/[到至]/u);
    const min = readNumber(from!);
    const max = to === undefined ? min : readNumber(to);
    return min === null || max === null || min > max ? null : {min, max};
}
