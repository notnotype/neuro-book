/**
 * 粗纲切成小段，与“一句原话此刻在粗纲的哪几个字上”（docs/specs/plot/split.md 输出 3、5）。
 *
 * 拆的时候给模型的是编了号的小段，模型只回号，原话由程序按号取，所以原话总在粗纲里。比对只看字与数：作者改了标点、空格、换行，
 * 说的还是同一句。
 */

export interface Span {
    readonly start: number;
    readonly end: number;
}

/** 作者一口气写下来、没有标点的一长串，按词切成这么长的几段。 */
const RUN_MAX = 40;
const RUN_CUT = 24;

/** 一段的结尾：句读、换行，连同后面收尾的引号括号。数字里的逗号与小数点不算。 */
const BREAK = /(?:[。！？；…!?;，]+|(?<!\d),|,(?!\d)|\n+|(?<=\p{L})\.(?=\s|$))[”」』’）)】》"']*/gu;
const WORD = /[\p{L}\p{N}]/u;

const words = new Intl.Segmenter("zh", {granularity: "word"});

export function cutClauses(text: string): Span[] {
    const spans: Span[] = [];
    const push = (from: number, to: number): void => {
        const piece = text.slice(from, to);
        const start = from + (piece.length - piece.trimStart().length);
        const end = to - (piece.length - piece.trimEnd().length);
        // 只有标点的归前一段。
        if (start >= end || !WORD.test(text.slice(start, end))) return;
        if (end - start <= RUN_MAX) {
            spans.push({start, end});
            return;
        }
        let at = start;
        for (const word of words.segment(text.slice(start, end))) {
            const edge = start + word.index + word.segment.length;
            if (edge - at < RUN_CUT || end - edge < RUN_CUT / 2) continue;
            spans.push({start: at, end: edge});
            at = edge;
        }
        if (at < end) spans.push({start: at, end});
    };
    let from = 0;
    for (const found of text.matchAll(BREAK)) {
        const to = found.index + found[0].length;
        push(from, to);
        from = to;
    }
    push(from, text.length);
    return spans;
}

/** 只留字与数，`at` 是每个字原来在第几位。 */
interface Plain {
    readonly chars: string;
    readonly at: readonly number[];
}

function plainOf(text: string): Plain {
    let chars = "";
    const at: number[] = [];
    for (let index = 0; index < text.length; index += 1) {
        const code = text.codePointAt(index)!;
        const char = String.fromCodePoint(code);
        if (WORD.test(char)) for (let unit = 0; unit < char.length; unit += 1) {
            chars += char[unit]!.toLowerCase();
            at.push(index + unit);
        }
        index += char.length - 1;
    }
    return {chars, at};
}

export const plainText = (text: string): string => plainOf(text).chars;

/** 粗纲此刻的几段，与在里面找原话的办法。 */
export interface DraftText {
    readonly text: string;
    readonly clauses: readonly Span[];
    /** 从第 `from` 段到第 `to` 段（含）的原话。 */
    quote(from: number, to: number): string;
    /** 一段只留字的写法：改了标点也认得出是同一段。 */
    plain(index: number): string;
    /** 一句原话在哪几处，每处是从第几段到第几段（含）。要和段的头尾对齐：多写了半句的，那一句就算改过。 */
    find(quote: string): readonly {readonly from: number; readonly to: number}[];
}

export function readDraft(text: string): DraftText {
    const clauses = cutClauses(text);
    const plain = plainOf(text);
    /** 每一段在只留字的文本里的起止。 */
    const edges: {readonly start: number; readonly end: number}[] = [];
    let cursor = 0;
    for (const clause of clauses) {
        while (cursor < plain.at.length && plain.at[cursor]! < clause.start) cursor += 1;
        const start = cursor;
        while (cursor < plain.at.length && plain.at[cursor]! < clause.end) cursor += 1;
        edges.push({start, end: cursor});
    }
    const starts = new Map(edges.map((edge, index) => [edge.start, index] as const));
    const ends = new Map(edges.map((edge, index) => [edge.end, index] as const));
    return {
        text,
        clauses,
        quote: (from, to) => text.slice(clauses[from]!.start, clauses[to]!.end),
        plain: (index) => plainText(text.slice(clauses[index]!.start, clauses[index]!.end)),
        find: (quote) => {
            const wanted = plainText(quote);
            const found: {from: number; to: number}[] = [];
            if (wanted === "") return found;
            for (let at = plain.chars.indexOf(wanted); at >= 0; at = plain.chars.indexOf(wanted, at + 1)) {
                const [from, to] = [starts.get(at), ends.get(at + wanted.length)];
                if (from !== undefined && to !== undefined) found.push({from, to});
            }
            return found;
        },
    };
}

/** 两句话有多像，0 到 1：相邻两个字的组合有多少是一样的。 */
export function likeness(a: string, b: string): number {
    const [left, right] = [plainText(a), plainText(b)];
    if (left === right) return left === "" ? 0 : 1;
    if (left.length < 2 || right.length < 2) return 0;
    const pairs = new Map<string, number>();
    for (let index = 0; index < left.length - 1; index += 1) {
        const pair = left.slice(index, index + 2);
        pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
    }
    let same = 0;
    for (let index = 0; index < right.length - 1; index += 1) {
        const pair = right.slice(index, index + 2);
        const left = pairs.get(pair) ?? 0;
        if (left === 0) continue;
        pairs.set(pair, left - 1);
        same += 1;
    }
    return (2 * same) / (left.length + right.length - 2);
}

/** 一段话里相邻两个字的组合，数字不算：“三百”改成“五百”说的还是同一件事。 */
function pairsOf(text: string): string[] {
    const plain = plainText(text).replace(/[\d零〇一二两三四五六七八九十百千万亿]/gu, "");
    return Array.from({length: Math.max(0, plain.length - 1)}, (_none, index) => plain.slice(index, index + 2));
}

/** `text` 说的有多少在 `within` 里也说了，0 到 1；短得没法比时为 0。`except` 里说过的那部分先从 `within` 里去掉。 */
export function coverage(text: string, within: string, except = ""): number {
    const pairs = pairsOf(text);
    const spent = new Set(pairsOf(except));
    const known = new Set(pairsOf(within).filter((pair) => !spent.has(pair)));
    return pairs.length === 0 ? 0 : pairs.filter((pair) => known.has(pair)).length / pairs.length;
}
