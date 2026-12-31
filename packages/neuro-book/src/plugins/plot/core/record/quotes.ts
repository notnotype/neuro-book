/**
 * 正文里的原句（docs/specs/writing/record.md 输出 2、5）：照模型给的话逐字找，存下来的总是正文里的字；作者改了正文以后，拿改动前后的整章
 * 对照，认出那一句变成了哪一句。纯函数。
 */

import {paragraphsOf} from "@notnotype/nb-canon/schema";

import {markdownBodyOffset} from "nbook/shared/prose-spans";

/** 存进讲述的一句：在一段里，原样取自正文；`nth` 只在全章不止一处时有。 */
export interface Spot {
    readonly quote: string;
    readonly nth?: number;
}

/** 一章的正文：段与内核的切法相同，`from` 是正文第一段的下标（前面几段是文件开头的属性）。 */
export interface Prose {
    readonly paragraphs: readonly string[];
    readonly from: number;
}

export function proseOf(text: string): Prose {
    return {paragraphs: paragraphsOf(text).map((item) => item.text), from: paragraphsOf(text.slice(0, markdownBodyOffset(text))).length};
}

/** 再长的句子不整句存：改一个字的机会大，占的地方也多。 */
const SENTENCE_MAX = 80;
/** 比这短的认不准，总是扩成整句。 */
const QUOTE_MIN = 8;

const SAME: Readonly<Record<string, string>> = {"“": "\"", "”": "\"", "「": "\"", "」": "\"", "『": "\"", "』": "\"", "‘": "'", "’": "'", ",": "，", ";": "；", ":": "：", "!": "！", "?": "？", "(": "（", ")": "）"};

interface Folded {
    readonly text: string;
    /** 每个字在原文里的下标。 */
    readonly at: readonly number[];
}

/** 比较用的写法：不管空白、加粗记号与引号标点的全半角。一个字对一个字，好换回原文。 */
function fold(text: string): Folded {
    let folded = "";
    const at: number[] = [];
    for (let index = 0; index < text.length; index += 1) {
        const char = text[index]!;
        if (/[\s\u200b\ufeff*]/u.test(char)) continue;
        folded += SAME[char] ?? char;
        at.push(index);
    }
    return {text: folded, at};
}

interface Range {
    readonly paragraph: number;
    readonly start: number;
    readonly end: number;
}

function findIn(prose: Prose, wanted: string): Range[] {
    const {text} = fold(wanted);
    if (text === "") return [];
    const found: Range[] = [];
    for (let index = prose.from; index < prose.paragraphs.length; index += 1) {
        const paragraph = fold(prose.paragraphs[index]!);
        for (let at = paragraph.text.indexOf(text); at >= 0; at = paragraph.text.indexOf(text, at + text.length)) found.push({paragraph: index, start: paragraph.at[at]!, end: paragraph.at[at + text.length - 1]! + 1});
    }
    return found;
}

const ENDS = /[。！？!?…]/u;
const CLOSES = /[”」』’"'）)]/u;

/** 一段切成句，句尾的引号括号跟着上一句。 */
function sentences(paragraph: string): readonly {readonly start: number; readonly end: number}[] {
    const cut: {start: number; end: number}[] = [];
    let start = 0;
    for (let index = 0; index < paragraph.length; index += 1) {
        if (!ENDS.test(paragraph[index]!)) continue;
        while (index + 1 < paragraph.length && (ENDS.test(paragraph[index + 1]!) || CLOSES.test(paragraph[index + 1]!))) index += 1;
        cut.push({start, end: index + 1});
        start = index + 1;
    }
    if (paragraph.slice(start).trim() !== "") cut.push({start, end: paragraph.length});
    return cut;
}

/** 一字不差的每一处。与内核同一种数法：一段里从头往后找，不重叠。 */
function occurrences(prose: Prose, quote: string): readonly Range[] {
    return prose.paragraphs.flatMap((paragraph, index) => {
        const found: Range[] = [];
        for (let at = paragraph.indexOf(quote); at >= 0; at = paragraph.indexOf(quote, at + quote.length)) found.push({paragraph: index, start: at, end: at + quote.length});
        return found;
    });
}

/** 落成要存的一句：扩成整句，全章不止一处时再往两边带上邻句；整段都重复才记第几处。 */
function settle(prose: Prose, range: Range): Spot {
    const paragraph = prose.paragraphs[range.paragraph]!;
    const cuts = sentences(paragraph);
    let first = cuts.findIndex((cut) => cut.end > range.start);
    let last = cuts.findIndex((cut) => cut.end >= range.end);
    if (last < 0) last = cuts.length - 1;
    const quoteOf = (start: number, end: number): string => paragraph.slice(start, end).trim();
    let {start, end} = range;
    const whole = quoteOf(cuts[first]!.start, cuts[last]!.end);
    if (whole.length <= SENTENCE_MAX || quoteOf(start, end).length < QUOTE_MIN) [start, end] = [cuts[first]!.start, cuts[last]!.end];
    while (occurrences(prose, quoteOf(start, end)).length > 1 && (first > 0 || last < cuts.length - 1)) {
        if (last < cuts.length - 1) last += 1;
        else first -= 1;
        [start, end] = [cuts[first]!.start, cuts[last]!.end];
    }
    const quote = quoteOf(start, end);
    const all = occurrences(prose, quote);
    if (all.length <= 1) return {quote};
    return {quote, nth: Math.max(1, all.filter((item) => item.paragraph < range.paragraph || (item.paragraph === range.paragraph && item.start < end)).length)};
}

/** 短于这么多字的认不准：“她”“的”哪一句里都有。本来就是一整句的（“走。”）除外。 */
const LEAST = 4;
const wordsOnly = (text: string): string => text.replace(/[^\p{L}\p{N}]/gu, "");

function tooShort(prose: Prose, line: string, {paragraph, start}: Range): boolean {
    if ([...fold(line).text].length >= LEAST) return false;
    const text = prose.paragraphs[paragraph]!;
    const whole = sentences(text).find((cut) => cut.start <= start && start < cut.end);
    const words = wordsOnly(line);
    return words === "" || whole === undefined || wordsOnly(text.slice(whole.start, whole.end)) !== words;
}

/**
 * 模型说的那句在正文里哪一处；一个字对不上就是没有。`paragraph` 是它给的段号（从 1 数，只数正文），不止一处时取最近的，别的时候不看它。
 * 跨了几段的只取其中找得到的最长一行。
 */
export function locateQuote(prose: Prose, quote: string, paragraph: number | null): Spot | null {
    const lines = quote.split(/\r?\n/u).map((line) => line.trim()).filter((line) => fold(line).text !== "").sort((a, b) => b.length - a.length);
    for (const line of lines) {
        const found = findIn(prose, line).filter((range) => !tooShort(prose, line, range));
        if (found.length === 0) continue;
        const wanted = prose.from + (paragraph ?? 1) - 1;
        return settle(prose, found.reduce((best, item) => (Math.abs(item.paragraph - wanted) < Math.abs(best.paragraph - wanted) ? item : best)));
    }
    return null;
}

/** 改动不超过原句的这么多，才当作还是那一句。 */
const mostChanged = (length: number): number => Math.max(1, Math.floor(length * 0.3));
/** 次像的一处至少要多差这么多字，否则分不清是哪一句。 */
const CLEARLY = 2;
const NEGATIONS = /[不没未别无]/gu;

interface Near extends Range {
    readonly distance: number;
}

/** 一段里与 `wanted` 最像的一截（子串编辑距离）。 */
function nearest(paragraph: string, index: number, wanted: string): Near | null {
    const {text, at} = fold(paragraph);
    if (text === "") return null;
    // `row[j]`：`wanted` 的前 j 个字与此刻为止的某个后缀之间的距离；`from[j]` 是那个后缀从哪个字起。
    let row = Array.from({length: wanted.length + 1}, (_, position) => position);
    let from = new Array<number>(wanted.length + 1).fill(0);
    let best: {distance: number; start: number; end: number} | null = null;
    for (let i = 1; i <= text.length; i += 1) {
        const next = [0];
        const nextFrom = [i];
        for (let j = 1; j <= wanted.length; j += 1) {
            const replaced = row[j - 1]! + (text[i - 1] === wanted[j - 1] ? 0 : 1);
            const inserted = row[j]! + 1;
            const removed = next[j - 1]! + 1;
            const least = Math.min(replaced, inserted, removed);
            next.push(least);
            nextFrom.push(least === replaced ? from[j - 1]! : least === inserted ? from[j]! : nextFrom[j - 1]!);
        }
        row = next;
        from = nextFrom;
        const distance = row[wanted.length]!;
        if (from[wanted.length]! < i && (best === null || distance < best.distance)) best = {distance, start: from[wanted.length]!, end: i};
    }
    return best === null ? null : {paragraph: index, start: at[best.start]!, end: at[best.end - 1]! + 1, distance: best.distance};
}

/* ---------- 改动前后对照 ---------- */

interface Sentence extends Range {
    readonly key: string;
}

function sentencesIn(prose: Prose): readonly Sentence[] {
    return prose.paragraphs.flatMap((paragraph, index) => (index < prose.from ? [] : sentences(paragraph).map((cut) => ({paragraph: index, ...cut, key: fold(paragraph.slice(cut.start, cut.end)).text})))).filter((item) => item.key !== "");
}
const overlaps = (one: Range, other: Range): boolean => one.paragraph === other.paragraph && one.start < other.end && other.start < one.end;

/** 挨着的几句连成一截。 */
function joined(list: readonly Sentence[]): readonly Range[] {
    const runs: {paragraph: number; start: number; end: number}[] = [];
    for (const {paragraph, start, end} of list) {
        const last = runs.at(-1);
        if (last !== undefined && last.paragraph === paragraph && last.end === start) last.end = end;
        else runs.push({paragraph, start, end});
    }
    return runs;
}

/** 一处的前一句与后一句：几处一字不差时靠它分清哪一处是哪一处。 */
function neighbours(all: readonly Sentence[], range: Range): readonly [string, string] {
    const first = all.findIndex((item) => overlaps(item, range));
    const last = all.findLastIndex((item) => overlaps(item, range));
    return [all[first - 1]?.key ?? "", all[last + 1]?.key ?? ""];
}

/** 原句一字不差地还在：是哪一处。改动前有几处一样、现在少了，而剩下的看不出是它的，算不在了。 */
function unchanged(before: Prose, {quote, nth}: Spot, now: Prose): Spot | null {
    const [was, are] = [occurrences(before, quote), occurrences(now, quote)];
    if (are.length === 0 || was.length === 0) return null;
    const mine = Math.min(nth ?? 1, was.length) - 1;
    const spotAt = (index: number): Spot => (are.length === 1 ? {quote} : {quote, nth: index + 1});
    if (are.length === was.length) return spotAt(mine);
    const [old, fresh] = [sentencesIn(before), sentencesIn(now)];
    const alike = was.map((one) => {
        const [left, right] = neighbours(old, one);
        return are.map((other) => {
            const [before, after] = neighbours(fresh, other);
            return Number(left === before) + Number(right === after);
        });
    });
    const scores = alike[mine]!;
    const best = scores.findIndex((score, index) => score > 0 && score === Math.max(...scores) && alike.every((others, other) => other === mine || others[index]! < score));
    if (best >= 0) return spotAt(best);
    return are.length > was.length ? spotAt(Math.min(mine, are.length - 1)) : null;
}

/** 改动前的一份正文，与原句那时的写法。 */
interface Standing {
    readonly before: Prose;
    readonly spot: Spot;
}

/** 改动前后都有的句子一句对一句地配掉，剩下的各是哪些；`place` 是原句那时在哪，它自己不算在别的句子里。 */
function pairedOff({before, spot}: Standing, present: readonly Sentence[]) {
    const places = occurrences(before, spot.quote);
    const place = places[Math.min(spot.nth ?? 1, places.length) - 1];
    if (place === undefined) return null;
    const all = sentencesIn(before);
    const mine = new Set(all.filter((item) => overlaps(item, place)).map((item) => item.key));
    const others = all.filter((item) => !overlaps(item, place));
    const left = new Map<string, number>();
    for (const {key} of others) left.set(key, (left.get(key) ?? 0) + 1);
    const kept = new Map<string, number>();
    const fresh = new Set(present.filter(({key}) => {
        const count = left.get(key) ?? 0;
        // 原句带着邻句才认得出的，邻句没变也不能配掉，要整个来比。
        if (count === 0 || (mine.size > 1 && mine.has(key))) return true;
        left.set(key, count - 1);
        kept.set(key, (kept.get(key) ?? 0) + 1);
        return false;
    }));
    const [still, gone] = [[] as Sentence[], [] as Sentence[]];
    for (const item of others) {
        const count = kept.get(item.key) ?? 0;
        (count > 0 ? still : gone).push(item);
        if (count > 0) kept.set(item.key, count - 1);
    }
    return {before, fresh, still: joined(still), gone: joined(gone), beside: neighbours(all, place).join("\n")};
}

/**
 * 原句改了几个字，变成了哪一句。先把前后都有的句子配掉：本来就在、没动过的那些，再像也不是它。剩下的里面找最像的一处；差得多、有两处差不多像、
 * 多了或少了“没”“不”、改动前的别的句子也能变成它的，都算不在了；只有前后两句都没变时，才不怕还留在原处的那些和它像。
 * `later` 是原句后来又站过的一份：那时候和它同时在的，也都不是它。
 */
function rewritten(from: Standing, now: Prose, later: Standing | null = null): Spot | null {
    const {quote} = from.spot;
    const wanted = fold(quote).text;
    const present = sentencesIn(now);
    const pairs = (later === null ? [from] : [from, later]).map((standing) => pairedOff(standing, present));
    if (wanted === "" || !pairs.every((pair) => pair !== null)) return null;
    const near = joined(present.filter((item) => pairs.every((pair) => pair.fresh.has(item)))).flatMap(({paragraph, start, end}) => {
        const text = now.paragraphs[paragraph]!;
        const within = (from: number, to: number): readonly Near[] => {
            const found = nearest(text.slice(from, to), paragraph, wanted);
            return found === null ? [] : [{...found, start: from + found.start, end: from + found.end}];
        };
        return within(start, end).flatMap((one) => [one, ...within(start, one.start), ...within(one.end, end)]);
    }).sort((a, b) => a.distance - b.distance);
    const [best, second] = near;
    if (best === undefined || best.distance > mostChanged(wanted.length)) return null;
    if (second !== undefined && second.distance - best.distance < CLEARLY) return null;
    const text = now.paragraphs[best.paragraph]!.slice(best.start, best.end);
    if (negations(text) !== negations(quote)) return null;
    const folded = fold(text).text;
    const beside = neighbours(present, best).join("\n");
    for (const {before, still, gone, beside: was} of pairs) {
        const costFrom = (range: Range): number => nearest(before.paragraphs[range.paragraph]!.slice(range.start, range.end), 0, folded)?.distance ?? Infinity;
        if (gone.some((range) => costFrom(range) < best.distance + CLEARLY)) return null;
        if (was !== beside && still.some((range) => costFrom(range) <= best.distance)) return null;
    }
    return settle(now, best);
}

const negations = (text: string): number => text.match(NEGATIONS)?.length ?? 0;
/** 整个看，这一阵改得还认得出：一步步都只改一点，加起来也不能换了一句。 */
const stillIs = (was: string, now: string): boolean => {
    const wanted = fold(was).text;
    return (nearest(now, 0, wanted)?.distance ?? Infinity) <= mostChanged(wanted.length) && negations(was) === negations(now);
};

/** 这么久以内的几次改动算一口气改的：改了多少总和改动前的那一句比，停在一半存过盘的样子不算数。 */
export const ONE_GO_MS = 5 * 60 * 1000;

/** 早先某一刻的一章，早的在前。 */
export interface PastProse {
    readonly at: number;
    readonly prose: Prose;
}
/** 一句原句；`was` 是这一阵改动以前的写法，`at` 是从什么时候改起的。 */
export interface Traced extends Spot {
    readonly was?: Spot & {readonly at: number};
}

const plain = ({quote, nth}: Spot): Spot => ({quote, ...(nth === undefined ? {} : {nth})});

/** 一章的来历与此刻：记着的原句现在在哪。 */
export class ProseTrail {
    constructor(private readonly past: readonly PastProse[], private readonly now: Prose, private readonly at: number) {}

    /** 记着的那句此刻在哪；不在了为 null。没有来历的只认一字不差。 */
    follow(traced: Traced): Traced | null {
        const base = this.#base(traced.quote);
        const kept = traced.was === undefined ? {} : {was: traced.was};
        const same = this.#same(traced, base);
        if (same !== null) return {...same, ...kept};
        if (base < 0) return null;
        const now = this.#chain(base, traced);
        const {was} = traced;
        return this.#inOneGo(was) ? this.#sum(was, now, {before: this.past[base]!.prose, spot: traced}) : now === null ? null : {...now, was: {...plain(traced), at: this.at}};
    }

    /** 没了的那句（`at` 是哪一刻没的）又回来了没有：一字不差的随时算；刚没的，改完了还认得出也算。 */
    back(gone: Traced & {readonly at: number}): Traced | null {
        for (const spot of [gone, ...(gone.was === undefined ? [] : [gone.was])]) {
            const now = this.#same(spot, this.#base(spot.quote, spot.at));
            if (now !== null) return {...now, ...(gone.was === undefined || gone.was.quote === now.quote ? {} : {was: gone.was})};
        }
        const {was} = gone;
        if (!this.#inOneGo(was)) return null;
        const from = this.#base(gone.quote, gone.at);
        return from < 0 ? null : this.#sum(was, this.#moved(from, gone), {before: this.past[from]!.prose, spot: gone});
    }

    /** 作者退掉的那句，不管隔多久都认：它此刻的写法；找不到的照旧记着。 */
    refused(traced: Traced): Traced {
        const base = this.#base(traced.quote);
        const from = traced.was === undefined ? -1 : this.#base(traced.was.quote, traced.was.at);
        const now = this.#same(traced, base) ?? (base < 0 ? null : this.#chain(base, traced)) ?? (from < 0 ? null : this.#moved(from, traced.was!, base < 0 ? null : {before: this.past[base]!.prose, spot: traced}));
        return now === null || now.quote === traced.quote ? traced : {...now, was: traced.was ?? {...plain(traced), at: this.at}};
    }

    /** 刚开始的一阵改动，或接着上一阵。 */
    since(traced: Traced): Spot & {readonly at: number} {
        return this.#inOneGo(traced.was) ? traced.was : {...plain(traced), at: this.at};
    }

    /** 这一阵改完的结果：`now` 是从上一步认出来的，整个看还是那一句才算；上一步认不出的，直接从改动前认。 */
    #sum(was: NonNullable<Traced["was"]>, now: Spot | null, last: Standing): Traced | null {
        const from = this.#base(was.quote, was.at);
        const found = now !== null && stillIs(was.quote, now.quote) ? now : from < 0 ? null : this.#moved(from, was, last);
        return found === null ? null : found.quote === was.quote ? found : {...found, was};
    }

    #inOneGo(was: Traced["was"]): was is NonNullable<Traced["was"]> {
        return was !== undefined && this.at - was.at <= ONE_GO_MS;
    }
    /** 最近一份里有这句的；给了 `before` 只看那一刻以前的。没有为 -1。 */
    #base(quote: string, before = Infinity): number {
        return this.past.findLastIndex((item) => item.at < before && occurrences(item.prose, quote).length > 0);
    }
    #same(spot: Spot, base: number): Spot | null {
        if (base >= 0) return unchanged(this.past[base]!.prose, spot, this.now);
        const count = occurrences(this.now, spot.quote).length;
        return count === 0 ? null : count === 1 ? {quote: spot.quote} : {quote: spot.quote, nth: Math.min(spot.nth ?? 1, count)};
    }
    #moved(base: number, spot: Spot, later: Standing | null = null): Spot | null {
        const {prose} = this.past[base]!;
        return unchanged(prose, spot, this.now) ?? rewritten({before: prose, spot}, this.now, later);
    }
    /** 从那一份起一份一份地跟到此刻；中间有一份认不出的跳过去，还从上一份比。 */
    #chain(base: number, spot: Spot): Spot | null {
        let [from, at] = [this.past[base]!.prose, spot];
        for (const next of [...this.past.slice(base + 1).map((item) => item.prose), this.now]) {
            const moved = unchanged(from, at, next) ?? rewritten({before: from, spot: at}, next);
            if (moved !== null) [from, at] = [next, moved];
        }
        return from === this.now ? at : null;
    }
}

/** `quote` 是不是作者退掉的那句：一个含着另一个（扩句的边界会变，半截稿断在句子中间），或只差几个字。宁可多认，留着未写。 */
export function isRefused(refused: Traced, quote: string): boolean {
    const two = fold(quote).text;
    return [refused, ...(refused.was === undefined ? [] : [refused.was])].some((item) => {
        const one = fold(item.quote).text;
        return (nearest(quote, 0, one)?.distance ?? Infinity) <= mostChanged(one.length) || (nearest(item.quote, 0, two)?.distance ?? Infinity) <= mostChanged(two.length);
    });
}
/** 这一稿里写着这一句。 */
export const holds = (draft: string, quote: string): boolean => fold(draft).text.includes(fold(quote).text);
/** 正文里还有没有一字不差的这一句。 */
export const stands = (prose: Prose, quote: string): boolean => occurrences(prose, quote).length > 0;
