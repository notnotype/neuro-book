/**
 * 时间栏的就地解析：作者在编辑窗口的时间栏里打一句话（“2025 年 9 月”“三天后”“持续两年”“十五岁那年”“在「某拍」之后三天”），
 * 经 nb-time 的 `readChineseTime` 读成说法，给出几种读法让作者挑；读不成的整句存成原话（卡上照样显示、不进计算）。
 *
 * 也给已有的说法写成同一套字（{@link readTime}）：时间栏里列着的、解析出来的候选，都是“种类 · 对象 · 间隔”三段，作者一眼看得出
 * 这句话被读成了什么。
 */
import {readChineseTime, type DateParts, type GapSpec, type Statement} from "@notnotype/nb-time";

import {isSimultaneityStatement, type Beat, type BeatIndex, type BeatTime} from "./story-beat-model";

/** 一条说法读成的三段字（时间栏的一行、解析出来的候选都这样写）。 */
export interface TimeReading {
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

function gapLabel(gap: GapSpec | undefined): string | null {
    if (!gap) return null;
    if ("word" in gap) return gap.word;
    const unit = {year: "年", month: "个月", day: "天", hour: "小时", minute: "分钟"}[gap.unit];
    if (gap.min === gap.max && gap.min !== undefined) {
        if (gap.unit === "day" && gap.min % 7 === 0 && gap.min > 0 && gap.min < 70) return `${gap.min / 7} 周`;
        return gap.min === 0 ? "同时" : `${gap.min} ${unit}`;
    }
    if (gap.max === undefined) return gap.min ? `${gap.min} ${unit}以上` : null;
    return `${gap.min ?? 0} 到 ${gap.max} ${unit}`;
}

/** 日期说法照写的那几级写成短写法（“2025.9”“2025.9.3 夜里”“约 2025 年”）；算出的范围另写（“第 185 到 214 天”）。 */
function dateText(idx: BeatIndex, d: DateParts & {readonly approx?: boolean}): string {
    const m = d.month ? (idx.compiled.monthIndex(d.month) ?? 0) + 1 : null;
    const period = d.period ? (idx.compiled.calendar.periods ?? []).find((p) => p.id === d.period)?.name : undefined;
    const base = m === null ? `${d.year} 年` : d.day === undefined ? `${d.year}.${m}` : `${d.year}.${m}.${d.day}`;
    return `${d.approx ? "约 " : ""}${base}${period ? ` ${period}` : ""}`;
}

/** 条目的名字；读不到（条目已删）时照写 id。 */
const nameOf = (idx: BeatIndex, entry: string): string => idx.state.entryNames?.get(entry) ?? entry;

/** 已有的一条说法写成“种类 · 对象 · 值”。 */
export function readTime(idx: BeatIndex, t: BeatTime): TimeReading {
    if (t.kind === "quote") return {kind: "原话", object: null, value: t.quote};
    switch (t.kind) {
        case "date":
            return {kind: "日期", object: null, value: dateText(idx, t)};
        case "after":
        case "before": {
            const other = idx.beatById.get(t.of);
            // 一句话相同的拍不止一拍（星瑕有两拍“深夜敲门”）时带上场名，候选与已写的那一条才分得开
            const twin = other ? idx.state.beats.some((x) => x.id !== other.id && x.text === other.text) : false;
            const where = other && twin ? `（${(other.sceneId ? idx.sceneById.get(other.sceneId)?.title : null) ?? "没归场"}）` : "";
            const object = other ? `「${other.text}」${where}${t.edge === "end" ? "的结束" : ""}` : "（那一拍不在了）";
            if (isSimultaneityStatement(t)) return {kind: "同时", object, value: null};
            return {kind: t.kind === "after" ? "之后" : "之前", object, value: gapLabel(t.gap)};
        }
        case "lasts":
            return {kind: "持续", object: null, value: gapLabel(t.lasts)};
        case "age":
            return {kind: "年龄", object: nameOf(idx, t.who), value: t.years.min === t.years.max ? `${t.years.min} 岁` : `${t.years.min} 到 ${t.years.max} 岁`};
        case "birth":
            return {kind: "出生", object: nameOf(idx, t.who), value: null};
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

/**
 * 一句话读成几种说法（第一种是缺省的读法；读不成为空数组，时间栏把整句存成原话）。认哪些写法见 nb-time 的 `readChineseTime`
 * （docs/specs/canon/time.md 输出 19）；这里只交代“某拍”“某人”怎么找，再把读出的说法写成三段字。
 */
export function parseTimeInput(text: string, ctx: TimeInputContext): TimeCandidate[] {
    const {calendar, dayOne, fuzzy} = ctx.idx.state.time;
    const readings = readChineseTime(text, {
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
        statement,
        reading: readTime(ctx.idx, statement),
        ...(statement.kind === "after" || statement.kind === "before" ? {ref: statement.of} : {}),
    }));
}

/** 读不成的整句：存成原话。 */
export function quoteTime(text: string): BeatTime {
    return {kind: "quote", quote: text.trim()};
}
