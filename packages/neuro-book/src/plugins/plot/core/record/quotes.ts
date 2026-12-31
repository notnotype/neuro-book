/**
 * 正文里的原句（docs/specs/writing/record.md 输出 2、5）：照模型给的话逐字找，存下来的总是正文里的字；作者改了几个字以后，再认出是哪一句。
 * 纯函数。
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

/** 与内核同一种数法：一段里从头往后找，不重叠。 */
function countUpTo(prose: Prose, quote: string, stop: Range | null): number {
    let count = 0;
    for (const [index, paragraph] of prose.paragraphs.entries()) {
        for (let at = paragraph.indexOf(quote); at >= 0; at = paragraph.indexOf(quote, at + quote.length)) {
            if (stop !== null && (index > stop.paragraph || (index === stop.paragraph && at >= stop.end))) return count;
            count += 1;
        }
    }
    return count;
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
    while (countUpTo(prose, quoteOf(start, end), null) > 1 && (first > 0 || last < cuts.length - 1)) {
        if (last < cuts.length - 1) last += 1;
        else first -= 1;
        [start, end] = [cuts[first]!.start, cuts[last]!.end];
    }
    const quote = quoteOf(start, end);
    if (countUpTo(prose, quote, null) <= 1) return {quote};
    return {quote, nth: Math.max(1, countUpTo(prose, quote, {paragraph: range.paragraph, start, end}))};
}

/**
 * 模型说的那句在正文里哪一处；一个字对不上就是没有。`paragraph` 是它给的段号（从 1 数，只数正文），不止一处时取最近的，别的时候不看它。
 * 跨了几段的只取其中找得到的最长一行。
 */
export function locateQuote(prose: Prose, quote: string, paragraph: number | null): Spot | null {
    const lines = quote.split(/\r?\n/u).map((line) => line.trim()).filter((line) => fold(line).text !== "").sort((a, b) => b.length - a.length);
    for (const line of lines) {
        const found = findIn(prose, line);
        if (found.length === 0) continue;
        const wanted = prose.from + (paragraph ?? 1) - 1;
        return settle(prose, found.reduce((best, item) => (Math.abs(item.paragraph - wanted) < Math.abs(best.paragraph - wanted) ? item : best)));
    }
    return null;
}

/** 改动不超过原句的这么多，才当作还是那一句。 */
const CHANGED_MAX = 0.3;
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

/** 记着的那句一字不差地在正文里；不止一处时照旧是第几处。 */
export function sameQuote(prose: Prose, {quote, nth}: Spot): Spot | null {
    const count = countUpTo(prose, quote, null);
    return count === 0 ? null : count === 1 ? {quote} : {quote, nth: Math.min(nth ?? 1, count)};
}

/**
 * 记着的那句此刻在哪：原样在的照旧；作者改过几个字、还认得出是同一句的，换成现在的写法。差得多、有两处差不多像、多了或少了“没”“不”这类字的
 * 都算不在了。
 */
export function followQuote(prose: Prose, spot: Spot): Spot | null {
    const same = sameQuote(prose, spot);
    if (same !== null) return same;
    const {quote} = spot;
    const wanted = fold(quote).text;
    const near = prose.paragraphs.flatMap((paragraph, index) => (index < prose.from ? [] : nearest(paragraph, index, wanted) ?? [])).sort((a, b) => a.distance - b.distance);
    const [best, second] = near;
    if (best === undefined || best.distance > Math.max(1, Math.floor(wanted.length * CHANGED_MAX))) return null;
    if (second !== undefined && second.distance - best.distance < CLEARLY) return null;
    const now = prose.paragraphs[best.paragraph]!.slice(best.start, best.end);
    if ((now.match(NEGATIONS)?.length ?? 0) !== (quote.match(NEGATIONS)?.length ?? 0)) return null;
    return settle(prose, best);
}
