/**
 * 时间栏的就地解析：作者在编辑窗口的时间栏里打一句话（“2025 年 9 月”“三天后”“持续两年”“十五岁那年”“在「某拍」之后三天”），
 * 经 nb-time 的 `readChineseTime` 读成说法，给出几种读法让作者挑；读不成的整句存成原话（卡上照样显示、不进计算）。
 *
 * 也给已有的说法写成同一套字（{@link readTime}）：时间栏里列着的、解析出来的候选，都是“种类 · 对象 · 间隔”三段，作者一眼看得出
 * 这句话被读成了什么。
 */
import {readChineseTime, type DateParts, type GapSpec, type Statement} from "@notnotype/nb-time";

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
    /** “十五岁那年”没写是谁时给哪些人（条目 id，第一个是缺省的读法）：这一拍的参与者。 */
    readonly people: readonly string[];
    /** 写了名字时按名字或别名找人（条目 id）。 */
    readonly peopleNamed: (name: string) => readonly string[];
}

// ---------------------------------------------------------------------------
// 一条说法写成字
// ---------------------------------------------------------------------------

/** 几个常用的模糊词，与文案键一一对应；作品自己加的词照原样写。 */
const FUZZY = ["几天", "几个月", "几年", "不久", "多年"] as const;

/** 模糊词存进作品的是中文词表里的那一个，显示时按界面语言写。 */
function fuzzyLabel(word: string): string {
    const i = (FUZZY as readonly string[]).indexOf(word);
    return i < 0 ? word : [bt("aFewDays"), bt("aFewMonths"), bt("aFewYears"), bt("notLong"), bt("manyYears")][i]!;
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

/** 日期说法照写的那几级写成短写法（“2025.9”“2025.9.3 夜里”“约 2025 年”）；算出的范围另写（“第 185 到 214 天”）。 */
function dateText(idx: BeatIndex, d: DateParts & {readonly approx?: boolean}): string {
    const m = d.month ? (idx.compiled.monthIndex(d.month) ?? 0) + 1 : null;
    const period = d.period ? (idx.compiled.calendar.periods ?? []).find((p) => p.id === d.period)?.name : undefined;
    const base = m === null ? bt("year", {year: d.year}) : d.day === undefined ? `${d.year}.${m}` : `${d.year}.${m}.${d.day}`;
    return `${d.approx ? bt("about") : ""}${base}${period ? ` ${period}` : ""}`;
}

/** 条目的名字；读不到（条目已删）时照写 id。 */
const nameOf = (idx: BeatIndex, entry: string): string => idx.state.entryNames?.get(entry) ?? entry;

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
            return {kind: bt("age"), object: nameOf(idx, t.who), value: t.years.min === t.years.max ? bt("age2", {min: t.years.min}) : bt("ageTo", {min: t.years.min, max: t.years.max})};
        case "birth":
            return {kind: bt("birth"), object: nameOf(idx, t.who), value: null};
    }
}

// ---------------------------------------------------------------------------
// 一句话读成几种说法
// ---------------------------------------------------------------------------

/** 按一句话找“在某拍之后”的那一拍：一句话相同的在前，再是包含它的；离这一拍近的在前。最多三拍。 */
function findBeats(ctx: TimeInputContext, text: string): Beat[] {
    // 读法交来的话已经去掉空白、全角换成半角，拍的一句话要照样处理才比得上
    const plain = (value: string) => value.normalize("NFKC").replace(/\s+/gu, "");
    const t = plain(text);
    if (!t) return [];
    const self = ctx.idx.beatById.get(ctx.selfId);
    const near = (b: Beat) => (self?.at !== null && self?.at !== undefined && b.at !== null ? Math.abs(b.at - self.at) : Number.POSITIVE_INFINITY);
    const exact = ctx.beats.filter((b) => b.id !== ctx.selfId && plain(b.text) === t);
    const part = ctx.beats.filter((b) => b.id !== ctx.selfId && plain(b.text) !== t && (plain(b.text).includes(t) || (plain(b.text) !== "" && t.includes(plain(b.text)))));
    return [...exact.sort((a, b) => near(a) - near(b)), ...part.sort((a, b) => near(a) - near(b))].slice(0, 3);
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
 * 一句话读成几种说法（第一种是缺省的读法；读不成为空数组，时间栏把整句存成原话）。认哪些写法见 nb-time 的 `readChineseTime`
 * （docs/specs/canon/time.md 输出 19）；这里只交代“某拍”“某人”怎么找，再把读出的说法写成三段字。
 */
export function parseTimeInput(text: string, ctx: TimeInputContext): TimeCandidate[] {
    const {calendar, dayOne, fuzzy} = ctx.idx.state.time;
    const readings = readChineseTime(fromEnglish(text.trim(), ctx.idx) ?? text, {
        calendar,
        basis: {kind: "author"},
        ...(fuzzy === undefined ? {} : {fuzzy}),
        ...(dayOne === undefined ? {} : {dayOne}),
        ...(ctx.defaultRef === null ? {} : {ref: ctx.defaultRef}),
        findEvents: (name) => findBeats(ctx, name).map((beat) => beat.id),
        findPeople: (name) => (name === null ? ctx.people : ctx.peopleNamed(name)),
        bareGap: true,
    });
    return readings.map(({statement}) => ({
        // 英文写法换过一道才读，存下的原话仍是作者打的那句
        statement: {...statement, quote: text.trim()},
        reading: readTime(ctx.idx, statement),
        ...(statement.kind === "after" || statement.kind === "before" ? {ref: statement.of} : {}),
    }));
}

/** 读不成的整句：存成原话。 */
export function quoteTime(text: string): BeatTime {
    return {kind: "quote", quote: text.trim()};
}
