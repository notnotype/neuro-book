/**
 * 时间栏的就地解析（w00039 t54 第九段）：作者在编辑窗口的时间栏里打一句话（“2025 年 9 月”“三天后”“持续两年”“十五岁那年”“第 3 天夜里”
 * “在「某拍」之后三天”），这里把它读成 nb-time 的说法（种类、对象、间隔），给出几种读法让作者挑；读不成的整句存成原话（卡上照样显示、
 * 不进计算）。只认样本里常见的几种写法，不是通用的中文时间解析（正式实现要另做，见第九段报告第 9 节）。
 *
 * 也给已有的说法写成同一套字（{@link readTime}）：时间栏里列着的、解析出来的候选，都是“种类 · 对象 · 间隔”三段，作者一眼看得出
 * 这句话被读成了什么。计算都交给 nb-time（`lowerStatement`、`solveNetwork`），这里只认字、写字。
 */
import {dateRange, type DateParts, type GapSpec, type Statement} from "@notnotype/nb-time";

import {isSimultaneityStatement, type Beat, type BeatIndex, type BeatTime} from "./story-beat-model";
import {bt} from "./beat-text";

/** 一条说法读成的三段字（时间栏的一行、解析出来的候选都这样写）。 */
export interface TimeReading {
    /** 读不成说法、只存了原话。 */
    readonly quoted?: true;
    /** 种类：日期、之后、之前、持续、年龄、同时、原话。 */
    readonly kind: string;
    /** 对象：「某拍」（结束时写“的结束”）、某人；没有为 null。 */
    readonly object: string | null;
    /** 间隔或值：“3 天”“两年”“2025.9”“15 岁”；原话是那句话。 */
    readonly value: string | null;
}

/** 一种读法：说法本身与它的三段字。`ref` 是之后、之前参照的那一拍（时间栏里可以换成那一拍的开始或结束）。 */
export interface TimeCandidate {
    readonly statement: Statement;
    readonly reading: TimeReading;
    readonly ref?: string;
}

export interface TimeInputContext {
    readonly idx: BeatIndex;
    /** 正在写时间的那一拍。 */
    readonly selfId: string;
    /** 这条世界线上看得到的拍（“在某拍之后”按一句话找它们）。 */
    readonly beats: readonly Beat[];
    /** 没写对谁的“三天后”“三天前”参照哪一拍：最晚的前因，没有前因时是先后里的前一拍。 */
    readonly defaultRef: string | null;
    /** “十五岁那年”是谁：这一拍的参与者（第一个是缺省的读法）。 */
    readonly people: readonly string[];
}

// ---------------------------------------------------------------------------
// 数与间隔
// ---------------------------------------------------------------------------

const CN_DIGIT: Readonly<Record<string, number>> = {零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9};
const NUM = "[0-9零〇一二两三四五六七八九十百千]+";

/** “15”“十五”“二十三”“两”“一百零五”读成整数；读不了为 null。 */
export function readNumber(s: string): number | null {
    if (/^\d+$/u.test(s)) return Number(s);
    let total = 0;
    let cur = 0;
    let any = false;
    for (const ch of s) {
        if (ch in CN_DIGIT) {
            cur = CN_DIGIT[ch]!;
            any = true;
        } else if (ch === "十" || ch === "百" || ch === "千") {
            total += (any || cur > 0 ? cur : 1) * (ch === "十" ? 10 : ch === "百" ? 100 : 1000);
            cur = 0;
            any = false;
        } else return null;
    }
    return total + cur;
}

const UNIT: Readonly<Record<string, {readonly unit: "minute" | "hour" | "day" | "month" | "year"; readonly times: number}>> = {
    年: {unit: "year", times: 1},
    月: {unit: "month", times: 1},
    天: {unit: "day", times: 1},
    日: {unit: "day", times: 1},
    周: {unit: "day", times: 7},
    星期: {unit: "day", times: 7},
    礼拜: {unit: "day", times: 7},
    小时: {unit: "hour", times: 1},
    钟头: {unit: "hour", times: 1},
    分钟: {unit: "minute", times: 1},
};
/** 模糊词（nb-time 缺省词表里有的）。 */
const FUZZY = ["几天", "几个月", "几年", "不久", "多年"] as const;

/** 模糊词存进作品的是中文词表里的那一个，显示时按界面语言写。 */
function fuzzyLabel(word: string): string {
    const i = (FUZZY as readonly string[]).indexOf(word);
    return i < 0 ? word : [bt("aFewDays"), bt("aFewMonths"), bt("aFewYears"), bt("notLong"), bt("manyYears")][i]!;
}

/** 一段间隔：“三天”“两年”“半年”“一年半”“18 个月”“几天”“不久”。 */
export function readGap(s: string): {readonly gap: GapSpec} | null {
    const t = s.replace(/\s+/gu, "");
    if (!t) return null;
    const fuzzy = FUZZY.find((w) => t === w || t === bt("later", {w}) || t === bt("later2", {w}));
    if (fuzzy) return {gap: {word: fuzzy}};
    if (t === "半年") return {gap: {min: 6, max: 6, unit: "month"}};
    if (t === "半个月") return {gap: {min: 15, max: 15, unit: "day"}};
    if (t === "半天") return {gap: {min: 12, max: 12, unit: "hour"}};
    const m = new RegExp(`^(${NUM})(个)?(年|月|天|日|周|星期|礼拜|小时|钟头|分钟)(半)?(多)?$`, "u").exec(t);
    if (!m) return null;
    const n = readNumber(m[1]!);
    const u = UNIT[m[3]!];
    if (n === null || !u || n <= 0) return null;
    if (m[3] === "月" && !m[2] && n > 12) return null;
    const half = Boolean(m[4]);
    if (half && u.unit === "year") return {gap: {min: n * 12 + 6, max: n * 12 + 6, unit: "month"}};
    const v = n * u.times;
    // “三年多”：三年到四年
    if (m[5]) return {gap: {min: v, max: v + u.times, unit: u.unit}};
    return {gap: {min: v, max: v, unit: u.unit}};
}

const GAP_KEY = {year: "gapYears", month: "gapMonths", day: "gapDays", hour: "gapHours", minute: "gapMinutes"} as const;

function gapLabel(gap: GapSpec | undefined): string | null {
    if (!gap) return null;
    if ("word" in gap) return fuzzyLabel(gap.word);
    const span = (n: number) => bt(GAP_KEY[gap.unit], {count: n});
    if (gap.min === gap.max && gap.min !== undefined) {
        if (gap.unit === "day" && gap.min % 7 === 0 && gap.min > 0 && gap.min < 70) return bt("gapWeeks", {count: gap.min / 7});
        return gap.min === 0 ? bt("simultaneous") : span(gap.min);
    }
    if (gap.max === undefined) return gap.min ? bt("gapAtLeast", {span: span(gap.min)}) : null;
    return bt("gapBetween", {from: gap.min ?? 0, span: span(gap.max)});
}

// ---------------------------------------------------------------------------
// 一条说法写成字
// ---------------------------------------------------------------------------

/** 日期说法照写的那几级写成短写法（“2025.9”“2025.9.3 夜里”“约 2025 年”）；算出的范围另写（“第 185 到 214 天”）。 */
function dateText(idx: BeatIndex, d: DateParts & {readonly approx?: boolean}): string {
    const m = d.month ? (idx.compiled.monthIndex(d.month) ?? 0) + 1 : null;
    const period = d.period ? (idx.compiled.calendar.periods ?? []).find((p) => p.id === d.period)?.name : undefined;
    const base = m === null ? bt("year", {year: d.year}) : d.day === undefined ? `${d.year}.${m}` : `${d.year}.${m}.${d.day}`;
    return `${d.approx ? bt("about") : ""}${base}${period ? ` ${period}` : ""}`;
}

/** 已有的一条说法写成“种类 · 对象 · 值”。 */
export function readTime(idx: BeatIndex, t: BeatTime): TimeReading {
    if (t.kind === "quote") return {kind: bt("asWritten"), object: null, value: t.quote, quoted: true};
    switch (t.kind) {
        case "date":
            return {kind: bt("date"), object: null, value: dateText(idx, t)};
        case "after":
        case "before": {
            const other = idx.beatById.get(t.of);
            // 一句话相同的拍不止一拍（星瑕有两拍“深夜敲门”）时带上场名，候选与已写的那一条才分得开
            const twin = other ? idx.state.beats.some((x) => x.id !== other.id && x.text === other.text) : false;
            const where = other && twin ? bt("text4", {value: (other.sceneId ? idx.sceneById.get(other.sceneId)?.title : null) ?? bt("notInAScene")}) : "";
            const object = other ? bt("text5", {text: other.text, where, value: t.edge === "end" ? bt("end") : ""}) : bt("thatBeatNoLongerExists2");
            if (isSimultaneityStatement(t)) return {kind: bt("simultaneous"), object, value: null};
            return {kind: t.kind === "after" ? bt("kindAfter") : bt("kindBefore"), object, value: gapLabel(t.gap)};
        }
        case "lasts":
            return {kind: bt("lasts"), object: null, value: gapLabel(t.lasts)};
        case "age":
            return {kind: bt("age"), object: t.who, value: t.years.min === t.years.max ? bt("age2", {min: t.years.min}) : bt("ageTo", {min: t.years.min, max: t.years.max})};
        case "birth":
            return {kind: bt("birth"), object: t.who, value: null};
    }
}

// ---------------------------------------------------------------------------
// 一句话读成几种说法
// ---------------------------------------------------------------------------

const author = {kind: "author"} as const;

/** 按一句话找“在某拍之后”的那一拍：一句话相同的在前，再是包含它的；离这一拍近的在前。最多三拍。 */
function findBeats(ctx: TimeInputContext, text: string): Beat[] {
    const t = text.trim();
    if (!t) return [];
    const self = ctx.idx.beatById.get(ctx.selfId);
    const near = (b: Beat) => (self?.at !== null && self?.at !== undefined && b.at !== null ? Math.abs(b.at - self.at) : Number.POSITIVE_INFINITY);
    const exact = ctx.beats.filter((b) => b.id !== ctx.selfId && b.text === t);
    const part = ctx.beats.filter((b) => b.id !== ctx.selfId && b.text !== t && (b.text.includes(t) || t.includes(b.text)));
    return [...exact.sort((a, b) => near(a) - near(b)), ...part.sort((a, b) => near(a) - near(b))].slice(0, 3);
}

function periodOf(idx: BeatIndex, word: string | undefined): string | undefined | null {
    if (!word) return undefined;
    return (idx.compiled.calendar.periods ?? []).find((p) => p.name === word)?.id ?? null;
}

/** “第 N 天”换成日期（按作品的第 1 天推）；没有第 1 天时为 null。 */
function dayN(idx: BeatIndex, n: number): DateParts | null {
    const d = idx.state.time.dayOne;
    if (!d?.month) return null;
    const c = idx.compiled;
    const mi = c.monthIndex(d.month);
    if (mi === undefined) return null;
    const parts = c.dayParts(c.monthStart(d.year, mi) + (d.day ?? 1) - 1 + n - 1);
    return {year: parts.year, month: c.calendar.months[parts.month]!.id, day: parts.day};
}

function candidate(idx: BeatIndex, statement: Statement, ref?: string): TimeCandidate {
    return {statement, reading: readTime(idx, statement), ...(ref ? {ref} : {})};
}

const EN_UNIT: Readonly<Record<string, string>> = {year: "年", month: "个月", week: "周", day: "天", hour: "小时", minute: "分钟"};

/**
 * 英文界面里的几种常用写法换成下面认的写法，读法只有一套：“day 3”“three days later”里的数字式、“2 years before”“for 3 days”“age 15”。
 * 不是这几种时为 null，照原样读。
 */
function fromEnglish(raw: string, idx: BeatIndex): string | null {
    const t = raw.toLowerCase().replace(/\s+/gu, " ");
    const day = /^day (\d+)(?:[ ,]+(.+))?$/u.exec(t);
    if (day) {
        const period = day[2] ? (idx.compiled.calendar.periods ?? []).find((p) => p.name.toLowerCase() === day[2])?.name : "";
        return period === undefined ? null : `第${day[1]}天${period}`;
    }
    const age = /^(?:age|aged) (\d+)$/u.exec(t);
    if (age) return `${age[1]}岁`;
    const gap = /^(for )?(\d+|an?|half an?) (year|month|week|day|hour|minute)s?(?: (later|after|afterwards|earlier|before|ago))?$/u.exec(t);
    if (!gap || (gap[1] && gap[4])) return null;
    const unit = EN_UNIT[gap[3]!]!;
    const half = gap[2]!.startsWith("half");
    if (half && !["year", "month", "day"].includes(gap[3]!)) return null;
    const span = half ? `半${unit}` : `${/^a/u.test(gap[2]!) ? "1" : gap[2]}${unit}`;
    if (gap[1]) return `持续${span}`;
    return gap[4] ? `${span}${/^(?:later|after)/u.test(gap[4]) ? "后" : "前"}` : span;
}

/**
 * 一句话读成几种说法（第一种是缺省的读法；读不成为空数组，时间栏把整句存成原话）。认的写法：
 * - 日期：“2025 年 9 月”“2025年9月3日夜里”“2025.9”“2025-09-03”“约 2025 年”“第 3 天夜里”（按作品的第 1 天）；
 * - 之后、之前：“三天后”“两年前”“过了三天”（对着缺省的参照：最晚的前因）；“在「某拍」之后三天”“某拍结束以后两天”（按一句话找那一拍，
 *   找到几拍时每拍一种读法）；
 * - 持续：“持续两年”“整整三天”；只写一段间隔（“两年”）时先读成持续，再给一种“两年后”；
 * - 年龄：“十五岁那年”“星瑕 15 岁时”（没写是谁时按这一拍的参与者，每人一种读法）。
 */
export function parseTimeInput(text: string, ctx: TimeInputContext): TimeCandidate[] {
    const idx = ctx.idx;
    const raw = text.trim();
    if (!raw) return [];
    const t = fromEnglish(raw, idx) ?? raw.replace(/\s+/gu, "");
    const quote = raw;
    const periods = (idx.compiled.calendar.periods ?? []).map((p) => p.name).sort((a, b) => b.length - a.length);
    const P = periods.length > 0 ? `(${periods.join("|")})?` : "()?";
    const out: TimeCandidate[] = [];

    // 日期：年、月、日、时段
    // 年份要写全（三位以上的数字或“二〇二五”）：“两年”“三年”是一段间隔，不是公元二年
    const ymd = new RegExp(`^(约|大约|大概|差不多)?(\\d{3,4}|[零〇一二三四五六七八九]{4})年(?:(${NUM})月(?:(${NUM})[日号])?)?${P}(左右|前后)?$`, "u").exec(t);
    const dot = new RegExp(`^(约|大约|大概)?(\\d{3,4})[.\\-/](\\d{1,2})(?:[.\\-/](\\d{1,2}))?${P}$`, "u").exec(t);
    const date = ymd ?? dot;
    if (date) {
        const approx = Boolean(date[1]) || Boolean(ymd?.[6]);
        const year = readNumber(date[2]!);
        const month = date[3] ? readNumber(date[3]) : null;
        const day = date[4] ? readNumber(date[4]) : null;
        const period = periodOf(idx, date[5] || undefined);
        const months = idx.compiled.calendar.months;
        if (year !== null && year > 0 && period !== null && (month === null || (month >= 1 && month <= months.length)) && !(date[5] && day === null)) {
            const parts: DateParts = {year, ...(month !== null ? {month: months[month - 1]!.id} : {}), ...(month !== null && day !== null ? {day} : {}), ...(period ? {period} : {})};
            if (!("invalid" in dateRange(idx.compiled, parts))) out.push(candidate(idx, {kind: "date", ...parts, ...(approx ? {approx: true} : {}), quote, basis: author}));
        }
        return out;
    }
    const nth = new RegExp(`^第(${NUM})天${P}$`, "u").exec(t);
    if (nth) {
        const n = readNumber(nth[1]!);
        const period = periodOf(idx, nth[2] || undefined);
        const parts = n !== null && n > 0 ? dayN(idx, n) : null;
        if (parts && period !== null) out.push(candidate(idx, {kind: "date", ...parts, ...(period ? {period} : {}), quote, basis: author}));
        return out;
    }

    // 年龄
    const age = new RegExp(`^(.*?)(${NUM})岁(?:那年|时|的时候|那会儿|左右)?$`, "u").exec(t);
    if (age) {
        const years = readNumber(age[2]!);
        const who = age[1]!.replace(/^(在|当)/u, "");
        if (years !== null) {
            const people = who ? [who] : ctx.people;
            for (const p of people) out.push(candidate(idx, {kind: "age", who: p, years: {min: years, max: years}, quote, basis: author}));
        }
        return out;
    }

    // 持续
    const lasts = /^(?:持续|一共|整整|足足|前后|历时|用了|花了)(.+?)(?:之久)?$/u.exec(t);
    if (lasts) {
        const g = readGap(lasts[1]!);
        if (g) out.push(candidate(idx, {kind: "lasts", lasts: g.gap, quote, basis: author}));
        return out;
    }

    // 之后、之前：先认“几天后”（参照缺省的那一拍），再认“某拍之后几天”。一句话里可能本来就有“后”“前”（“最后的晚餐之后三天”），
    // 所以每一处“后”“前”都试一遍：后面是空的或一段间隔、前面是一段间隔或能找到一拍的，才算
    const passed = /^(?:过了|隔了|又过了)(.+)$/u.exec(t);
    if (passed) {
        const g = readGap(passed[1]!);
        if (g && ctx.defaultRef) out.push(candidate(idx, {kind: "after", of: ctx.defaultRef, gap: g.gap, quote, basis: author}, ctx.defaultRef));
        return out;
    }
    for (const m of t.matchAll(/之后|以后|过后|之前|以前|后|前/gu)) {
        const kind = /后/u.test(m[0]) ? "after" : "before";
        const tail = t.slice(m.index + m[0].length);
        const tailGap = tail ? readGap(tail) : null;
        if (tail && !tailGap) continue;
        let head = t.slice(0, m.index).replace(/^在/u, "");
        const edge = /(的)?结束$/u.test(head) ? "end" : undefined;
        head = head.replace(/(的)?(开始|结束)$/u, "").replace(/^「(.*)」$/u, "$1");
        const headGap = readGap(head);
        if (headGap && !tail) {
            if (ctx.defaultRef) out.push(candidate(idx, {kind, of: ctx.defaultRef, gap: headGap.gap, quote, basis: author}, ctx.defaultRef));
            return out;
        }
        const found = findBeats(ctx, head);
        if (found.length === 0) continue;
        for (const b of found) out.push(candidate(idx, {kind, of: b.id, ...(edge ? {edge} : {}), ...(tailGap ? {gap: tailGap.gap} : {}), quote, basis: author}, b.id));
        return out;
    }

    // 只写一段间隔：先读成持续，再给一种“之后”
    const bare = /^(.+?)(?:间|里|之间|多年来)?$/u.exec(t);
    const g = bare ? readGap(bare[1]!) : null;
    if (g) {
        out.push(candidate(idx, {kind: "lasts", lasts: g.gap, quote, basis: author}));
        if (ctx.defaultRef) out.push(candidate(idx, {kind: "after", of: ctx.defaultRef, gap: g.gap, quote, basis: author}, ctx.defaultRef));
    }
    return out;
}

/** 读不成的整句：存成原话。 */
export function quoteTime(text: string): BeatTime {
    return {kind: "quote", quote: text.trim()};
}
