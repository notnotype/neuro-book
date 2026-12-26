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
/** 数在原话里用到的字（阿拉伯数字、中文数字与十百千万）。 */
const NUMBER_CHARS = "0-9零〇一二两三四五六七八九十百千万";
/** 一个数在原话里的写法；正则里用，之后交给 {@link readNumber} 读值。 */
const NUMBER_TEXT = `[${NUMBER_CHARS}]+`;
/** 两个数之间隔着空白：去掉空白会把它们拼成一个数（“3 5天后”读成 35 天），所以这样的原话不读。 */
const SPLIT_NUMBER = new RegExp(`[${NUMBER_CHARS}]\\s+[${NUMBER_CHARS}]`, "u");
/** 全是数字、没有单位的中文写法（“二〇二五”）。 */
const DIGIT_RUN = /^[零〇一二两三四五六七八九]+$/u;

/**
 * 读一个非负整数：阿拉伯数字（全角同半角）与中文数字（“十五”“二十三”“一百零五”“一万二千”“两”）。没有单位的中文写法只在三位及以上
 * 时按位读（“二〇二五”是 2025，年份常这样写；两位的“五五”“九八”不读，它们更像“两三”这样的连写或别的意思）；“一百五”这样省了
 * 末位单位的口语写法读成 150。“两”只作单个数或写在百、千、万前（“二两”“一百两”不读）。读不出或超出安全整数时为 null。
 */
export function readNumber(text: string): number | null {
    const s = text.normalize("NFKC").trim();
    if (s === "") return null;
    if (/^[0-9]+$/u.test(s)) return safe(Number(s));
    if (DIGIT_RUN.test(s)) {
        // 没有单位的中文数按位读，只认三位及以上的年份写法：两位的“五五”“九八”、以零开头与含“两”的都不读。
        if (s.length === 1) return DIGITS.get(s)!;
        if (s.length < 3 || s.includes("两") || DIGITS.get(s[0]!) === 0) return null;
        return safe(Number([...s].map((char) => DIGITS.get(char)!).join("")));
    }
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

/** 万以下的中文数：单位从大到小各出现一次，单位前要有数（开头的“十”除外）；空串不是数。 */
function readSection(s: string): number | null {
    if (s === "") return null;
    let total = 0;
    let digit: number | null = null;
    let lastUnit = Number.POSITIVE_INFINITY;
    let zero = false;
    const chars = [...s];
    for (const [index, char] of chars.entries()) {
        const value = DIGITS.get(char);
        if (value !== undefined) {
            if (digit !== null) return null;
            // “两”只能是单个数，或写在百、千前（“两百”“一万两千”）；“二两”“二十两”不是数。
            if (char === "两" && s !== "两" && chars[index + 1] !== "百" && chars[index + 1] !== "千") return null;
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
export type ReadingRule = "date" | "day-number" | "relative" | "fuzzy" | "simultaneous" | "lasts" | "age";
// “day-number”按作品的第 1 天读成绝对日期（time 输出 20），而小说里的“第二天”常指紧接着的次日：界面给这类候选时应提示“按故事第 N 天读”。

export interface ChineseReading {
    readonly statement: Statement;
    readonly rule: ReadingRule;
    /**
     * 原话没写、按第 1 天补上的那一级：只写了月（“3 月”“霜月 5 号”）时年取第 1 天的。补出来的不如原话写明的可靠，
     * 调用方可以据此提示作者核对。只写日不补月，直接读不出。
     */
    readonly assumed: readonly "year"[];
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
    /**
     * 写了是哪件事的相对说法（“深夜敲门之后三天”“宴会结束以后两天”）按这段话找事件，像的在前；找到几件就各给一种读法。没给时这种
     * 写法读不出。话里的「」已经去掉。
     */
    readonly findEvents?: (text: string) => readonly string[];
    /** 年龄说的是谁（条目 id）：给了名字按名字找，名字为 null 是没写（“十五岁那年”），调用方给这件事里的人。没给时年龄读不出。 */
    readonly findPeople?: (name: string | null) => readonly string[];
    /**
     * 作者在挑读法时为真：光写一段间隔（“两年”）也给读法，先是持续、再是参照事件之后。没有人挑的场合（抽取正文）不要给，
     * 这种话单独看没有把握。
     */
    readonly bareGap?: boolean;
}

/** 按历法对象缓存编译结果：调用方不得原地修改传进来的历法，改了要换一个新对象，否则读到的是旧历法的编译结果。 */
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
 * 一句中文读成说法候选；读不出时为空列表。有歧义的写法（“三月后”可能是三月份之后）一律读不出。只有三种情形给出几种读法，把握大的在前：
 * `findEvents` 找到几件事、`findPeople` 找到几个人、`bareGap` 时光写一段间隔。认的写法（例子按王历：一年十二个月、纪“王历”、时段“清晨”“深夜”）：
 * - 日期（`date`）：“王历 612 年霜月 3 日清晨”“612 年”“霜月”“十二月 3 号”“2025-09-03”，给到哪一级就到哪一级；前后带“约”“大约”
 *   “左右”时加 `approx`。没写年时年取第 1 天的；只写日没写月（“三日”）读不出；不写纪的“N 年”只在后面跟着月、日，或写成四位数
 *   （“2025 年”“二〇二五年”）时才是年份，否则是一段时间；
 * - 第 N 天（输出 20）：“第三天清晨”，要给第 1 天；
 * - 相对：“三天后”“两个月前”“过了一年”“两三天后”“三年半以后”，月份只认带“个”的（“三月后”多半是三月份之后，不读），换成对参照事件起点的 `after`、`before`，间隔的 `min`、`max`
 *   都是写的数（“三天”是 3 到 3）；“几天后”“不久之后”“多年以后”按模糊词表换成 `{word}`；
 * - 对着写明的那件事：“深夜敲门之后三天”“「宴会」结束以后两天”，要给 `findEvents`；
 * - 同时：“同时”“与此同时”换成间隔为零的 `after`；
 * - 持续：“持续两年”“整整三天”“历时半年之久”；
 * - 年龄：“十五岁那年”“星瑕十五六岁时”，要给 `findPeople`。
 * 说法的 `quote` 是原话，`basis` 取自 `options`。读出的说法都过了 `validateStatements` 与 `lowerStatement`（日期不成立、单位比历法
 * 细、词不在词表里的都不返回）。原话去掉首尾空白后超过 200 个 UTF-16 码元、含换行、或数字之间隔着空白时读不出。
 */
export function readChineseTime(text: string, options: ChineseReadingOptions): ChineseReading[] {
    const quote = text.trim();
    // 含换行的读不出：quote 与只有原话的说法同样不含换行（输出 9）。
    if (quote.length > MAX_QUOTE_LENGTH || /[\r\n\u2028\u2029]/u.test(quote)) return [];
    // NFKC 把全角数字、标点与字母换成半角；空白在中文说法里没有意义（“第 3 天”“王历 612 年”），但不能把两个数拼成一个。
    const normalized = quote.normalize("NFKC");
    if (SPLIT_NUMBER.test(normalized)) return [];
    const body = normalized.replace(/\s+/gu, "").replace(/[,.;:!?，。；：！？、]+$/u, "");
    if (body === "") return [];
    const compiled = compiledOf(options.calendar);
    const dayOne = options.dayOne !== undefined && dayOneProblem(compiled, options.dayOne) === null ? options.dayOne : undefined;
    const context: Context = {calendar: options.calendar, compiled, fuzzy: options.fuzzy ?? DEFAULT_FUZZY, dayOne, ref: options.ref};
    const found: ChineseReading[] = [];
    const accept = (statement: Statement, rule: ReadingRule, assumed: readonly "year"[] = []) => {
        // validateStatements 与 lowerStatement 的拒收有重叠，两道都留着：前者是写入端的合规门，读出的说法必须过同一道，
        // 不依赖降成约束时刚好也拒收。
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
    const lasts = readLasts(body, context);
    if (lasts !== null) accept(withBasis({kind: "lasts", lasts}), "lasts");
    const age = options.findPeople === undefined ? null : readAge(body);
    if (age !== null) for (const who of options.findPeople!(age.name)) accept(withBasis({kind: "age", who, years: age.years}), "age");
    // 写明了是哪件事的，只在上面都读不出时试：一件事的名字里可能本来就有“后”“前”“岁”。
    if (found.length === 0 && options.findEvents !== undefined) {
        for (const {statement, rule} of readAnchored(body, context, options.findEvents)) accept(withBasis(statement), rule);
    }
    if (found.length === 0 && options.bareGap === true) {
        const gap = readGap(body, context);
        if (gap !== null) {
            accept(withBasis({kind: "lasts", lasts: gap}), "lasts");
            if (options.ref !== undefined) accept(withBasis({kind: "after", of: options.ref, gap}), "word" in gap ? "fuzzy" : "relative");
        }
    }
    return found;
}

// ---------------------------------------------------------------------------
// 持续、年龄
// ---------------------------------------------------------------------------

function readLasts(body: string, context: Context): GapSpec | null {
    const match = /^(?:持续了?|一共|整整|足足|前后|历时|用了|花了)(.+?)(?:之久)?$/u.exec(body);
    return match === null ? null : readGap(match[1]!, context);
}

/** “十五岁那年”“星瑕十五六岁时”“二十到二十三岁”；没写名字时 `name` 为 null。 */
function readAge(body: string): {readonly name: string | null; readonly years: {readonly min: number; readonly max: number}} | null {
    // 名字尽量短、数尽量长：“星瑕十五岁”的名字是“星瑕”。
    const match = new RegExp(`^(?:在|当)?(.*?)(${NUMBER_TEXT}(?:[到至]${NUMBER_TEXT})?)岁(?:那年|那一年|的?时候?|那会儿)?$`, "u").exec(body);
    if (match === null) return null;
    const count = readCount(match[2]!) ?? readNextAge(match[2]!);
    return count === null ? null : {name: match[1] === "" ? null : match[1]!, years: count};
}

/** “十五六岁”“二十三四岁”：末位两个相邻的数字，是两个岁数。 */
function readNextAge(text: string): {readonly min: number; readonly max: number} | null {
    const match = /^(.*十)([一二三四五六七八])([二三四五六七八九])$/u.exec(text);
    if (match === null || DIGITS.get(match[3]!)! !== DIGITS.get(match[2]!)! + 1) return null;
    const min = readNumber(`${match[1]!}${match[2]!}`);
    return min === null ? null : {min, max: min + 1};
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

/** 原话里写出来的年、月、日，和它们后面剩下的部分（交给时段）。 */
interface WrittenDate {
    readonly year?: number;
    readonly month?: string;
    readonly day?: number;
    readonly rest: string;
}

/** 纪名放在最前；名字长的先试，免得“王”挡住“王历”。 */
function readEra(body: string, calendar: Calendar): {readonly era?: CalendarEra; readonly rest: string} {
    for (const item of longestFirst(calendar.eras ?? [], (candidate) => candidate.name)) {
        if (body.startsWith(item.name)) return {era: item, rest: body.slice(item.name.length)};
    }
    return {rest: body};
}

/** ISO 写法：年份四位，月（和日）用同一种分隔，“2025-09”“2025.9”“2025/9/3”。三位的“300.5”更像别的东西，不读。 */
const ISO_DATE = /^(\d{4})([-/.])(\d{1,2})(?:\2(\d{1,2}))?/u;

function readIso(rest: string, calendar: Calendar): WrittenDate | null {
    const match = ISO_DATE.exec(rest);
    const month = match === null ? undefined : calendar.months[Number(match[3]) - 1];
    if (match === null || month === undefined) return null;
    return {year: Number(match[1]), month: month.id, ...(match[4] === undefined ? {} : {day: Number(match[4])}), rest: rest.slice(match[0].length)};
}

/** 年份的写法像不像年份：四位阿拉伯数字，或逐位写的四位中文（“二〇二五”）。 */
const looksLikeYear = (text: string): boolean => /^[0-9]{4,}$/u.test(text) || /^[零〇一二三四五六七八九]{4,}$/u.test(text);

/** “〈年〉〈月〉〈日〉”各级都可省，但写了纪就必须写年。 */
function readYmd(body: string, context: Context, hasEra: boolean): WrittenDate | null {
    let rest = body;
    let year: number | undefined;
    let month: string | undefined;
    let day: number | undefined;
    const yearMatch = new RegExp(`^(${NUMBER_TEXT})年`, "u").exec(rest);
    if (yearMatch !== null) {
        const value = readNumber(yearMatch[1]!);
        if (value === null || value < 1) return null;
        year = value;
        rest = rest.slice(yearMatch[0].length);
    } else if (hasEra) return null;
    const monthMatch = readMonth(rest, context);
    if (monthMatch !== null) {
        month = monthMatch.id;
        rest = rest.slice(monthMatch.length);
    }
    const dayMatch = new RegExp(`^(${NUMBER_TEXT})[日号]`, "u").exec(rest);
    if (dayMatch !== null) {
        const value = readNumber(dayMatch[1]!);
        if (value === null) return null;
        day = value;
        rest = rest.slice(dayMatch[0].length);
    }
    // 不写纪、后面又没有月日的“N 年”多半是一段时间（“三年”“一百年”“约三百年”），只有写成四位数才当年份。
    if (yearMatch !== null && !hasEra && month === undefined && day === undefined && !looksLikeYear(yearMatch[1]!)) return null;
    return {...(year === undefined ? {} : {year}), ...(month === undefined ? {} : {month}), ...(day === undefined ? {} : {day}), rest};
}

function readDate(body: string, context: Context): {readonly parts: DateParts; readonly assumed: "year"[]} | null {
    const {era, rest} = readEra(body, context.calendar);
    const written = era === undefined && ISO_DATE.test(rest) ? readIso(rest, context.calendar) : readYmd(rest, context, era !== undefined);
    const period = written === null ? null : readPeriod(written.rest, context);
    if (written === null || period === null) return null;
    const {month, day} = written;
    let {year} = written;
    let eraId = era?.id;
    const assumed: "year"[] = [];
    if (year === undefined) {
        // 没写年：取第 1 天的年（和纪）。只写日没有月时年月都没处定，不补：“三日”也常是“历时三日”，补出来的日期风险太高。
        if (month === undefined || context.dayOne === undefined) return null;
        year = context.dayOne.year;
        eraId = context.dayOne.era === undefined ? undefined : context.compiled.era(context.dayOne.era)?.id;
        assumed.push("year");
    }
    return {parts: {...(eraId === undefined ? {} : {era: eraId}), year, ...(month === undefined ? {} : {month}), ...(day === undefined ? {} : {day}), ...period}, assumed};
}

// ---------------------------------------------------------------------------
// 相对
// ---------------------------------------------------------------------------

/**
 * “〈某件事〉之后三天”“〈某件事〉三天后”“〈某件事〉结束以后”：每一处“后”“前”都试一遍，因为事件的名字里可能本来就有这些字
 * （“最后的晚餐之后三天”）。后面要么是空的、要么是一段间隔；间隔写在“后”前面时从最长的间隔（最短的事件名）试起，免得“敲门十三天后”
 * 读成“敲门十”之后三天。“三天前敲门”不读：它既可以是敲门在三天前，也可以是敲门的三天前，两种读法正好相反。
 */
function readAnchored(body: string, context: Context, findEvents: (text: string) => readonly string[]): {readonly statement: Unbased; readonly rule: ReadingRule}[] {
    for (const match of body.matchAll(/之后|以后|过后|之前|以前|后|前/gu)) {
        const direction = match[0].includes("后") ? "after" : "before";
        const tail = body.slice(match.index + match[0].length);
        const head = body.slice(0, match.index).replace(/^在/u, "");
        const splits: {readonly name: string; readonly gap: GapSpec | null}[] = [];
        if (tail === "") {
            splits.push({name: head, gap: null});
            for (let cut = head.length - 1; cut > 0; cut -= 1) {
                const gap = readGap(head.slice(cut), context);
                if (gap !== null) splits.unshift({name: head.slice(0, cut), gap});
            }
        } else {
            const gap = readGap(tail, context);
            if (gap !== null) splits.push({name: head, gap});
        }
        for (const {name, gap} of splits) {
            const edge = /的?结束$/u.test(name) ? {edge: "end" as const} : {};
            const text = name.replace(/的?(?:开始|结束)$/u, "").replace(/^「(.*)」$/u, "$1");
            const events = text === "" ? [] : findEvents(text);
            if (events.length > 0) return events.map((of) => ({statement: {kind: direction, of, ...edge, ...(gap === null ? {} : {gap})}, rule: gap !== null && "word" in gap ? "fuzzy" : "relative"}));
        }
    }
    return [];
}

const AFTER_SUFFIXES = ["之后", "以后", "过后", "后"];
const BEFORE_SUFFIXES = ["之前", "以前", "前"];
/** 间隔的单位写法；`classifier` 是能不能带量词“个”（“三个月”“两个小时”，没有“三个年”）。 */
const GAP_UNITS: Readonly<Record<string, {readonly unit: GapUnit; readonly classifier: boolean; readonly times?: number}>> = {
    年: {unit: "year", classifier: false},
    月: {unit: "month", classifier: true},
    天: {unit: "day", classifier: false},
    日: {unit: "day", classifier: false},
    // 历法里没有周，照平常说话一周按七天。
    周: {unit: "day", classifier: false, times: 7},
    星期: {unit: "day", classifier: true, times: 7},
    礼拜: {unit: "day", classifier: true, times: 7},
    小时: {unit: "hour", classifier: true},
    钟头: {unit: "hour", classifier: true},
    分钟: {unit: "minute", classifier: false},
};
/** 加单位只改上面的表：长的先，免得“小时”被“时”之类的短写法挡住。 */
const GAP_UNIT_PATTERN = Object.keys(GAP_UNITS).sort((a, b) => b.length - a.length).join("|");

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
    // 一年几个月按历法算：十个月的历法半年是五个月，奇数个月的历法没有“半年”。
    const monthsPerYear = calendar.months.length;
    const halfYear = monthsPerYear % 2 === 0 ? monthsPerYear / 2 : null;
    if (s === "半年") return halfYear === null ? null : {min: halfYear, max: halfYear, unit: "month"};
    if (s === "半天" || s === "半日") return calendar.hoursPerDay % 2 === 0 ? {min: calendar.hoursPerDay / 2, max: calendar.hoursPerDay / 2, unit: "hour"} : null;
    if (s === "半小时" || s === "半个小时" || s === "半钟头") return calendar.minutesPerHour % 2 === 0 ? {min: calendar.minutesPerHour / 2, max: calendar.minutesPerHour / 2, unit: "minute"} : null;
    if (s === "半个月") {
        const days = calendar.months.map((month) => month.days);
        return {min: Math.floor(Math.min(...days) / 2), max: Math.ceil(Math.max(...days) / 2), unit: "day"};
    }
    const yearAndHalf = new RegExp(`^(${NUMBER_TEXT})年半$`, "u").exec(s);
    if (yearAndHalf !== null) {
        const years = readNumber(yearAndHalf[1]!);
        if (years === null || years < 1 || halfYear === null) return null;
        return {min: years * monthsPerYear + halfYear, max: years * monthsPerYear + halfYear, unit: "month"};
    }
    const match = new RegExp(`^(${NUMBER_TEXT}(?:[到至]${NUMBER_TEXT})?)(个)?(${GAP_UNIT_PATTERN})(多)?$`, "u").exec(s);
    if (match === null) return null;
    const range = readCount(match[1]!);
    const unit = GAP_UNITS[match[3]!]!;
    if (range === null || range.min < 1 || (match[2] !== undefined && !unit.classifier)) return null;
    // 不带“个”的“三月后”“二月之前”在小说里多半是三月份之后、二月份之前，不读成“三个月后”。
    if (match[3] === "月" && match[2] === undefined) return null;
    // “三年多”是三年到四年之间；和范围同时写（“三到五年多”）没有明确的意思。
    const times = unit.times ?? 1;
    if (match[4] !== undefined) return range.min === range.max ? {min: range.min * times, max: (range.min + 1) * times, unit: unit.unit} : null;
    return {min: range.min * times, max: range.max * times, unit: unit.unit};
}

/** 间隔里的数：一个数、“三到五”“三至五”，或两位个位数连写的“两三”“三五”（后一位比前一位大）。 */
function readCount(text: string): {readonly min: number; readonly max: number} | null {
    const pair = /^([一二两三四五六七八九])([一二两三四五六七八九])$/u.exec(text);
    if (pair !== null) {
        const [low, high] = [DIGITS.get(pair[1]!)!, DIGITS.get(pair[2]!)!];
        if (high > low) return {min: low, max: high};
    }
    const [from, to] = text.split(/[到至]/u);
    // 逐位写的数是年份的写法，不是间隔的数（“二〇二五天后”）。
    if (DIGIT_RUN.test(from!) && from!.length > 1) return null;
    if (to !== undefined && DIGIT_RUN.test(to) && to.length > 1) return null;
    const min = readNumber(from!);
    const max = to === undefined ? min : readNumber(to);
    return min === null || max === null || min > max ? null : {min, max};
}
