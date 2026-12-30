/**
 * 目录里的查找（`ChaptersView.md` 的“查找”）：按章号、章名、拍点与微摘认一章，并给出命中在哪，视图据此标亮、截取。纯函数。
 *
 * 匹配不计较空白（“第12章”与“第 12 章”是一回事）、不分大小写。
 */

import type {ChapterDigest} from "../../../shared/contracts";
import {countChapters} from "./chapters-outline";
import type {OutlineChapter, OutlineNode} from "./chapters-outline";

const DIGITS = "零一二三四五六七八九";
const UNITS: Readonly<Record<string, number>> = {十: 10, 百: 100};

/** 按章号找：`exact` 是写了“第”或“章”，这时只认这个号，不把第 120 章也带出来。 */
export interface ChapterNumber {
    readonly index: number;
    readonly exact: boolean;
}

/** 把“12”“第12章”“第 十二 章”认成章号；不是章号的写法为 null。 */
export function chapterNumberOf(query: string): ChapterNumber | null {
    const match = /^(第?)(\d+|[零一二三四五六七八九十百]+)(章?)$/u.exec(query.replace(/\s/gu, ""));
    if (match === null) return null;
    const written = match[2]!;
    const exact = match[1] !== "" || match[3] !== "";
    if (/\d/u.test(written)) return {index: Number(written), exact};
    if (!/[十百]/u.test(written)) return {index: Number([...written].map((char) => DIGITS.indexOf(char)).join("")), exact};
    let total = 0;
    let digit = 0;
    for (const char of written) {
        const unit = UNITS[char];
        if (unit === undefined) digit = DIGITS.indexOf(char);
        else {
            // “十二”前面没有数字，当“一十二”。
            total += (digit === 0 ? 1 : digit) * unit;
            digit = 0;
        }
    }
    return {index: total + digit, exact};
}

/** 一段文字拆成命中前、命中、命中后。 */
export interface Marked {
    readonly before: string;
    readonly hit: string;
    readonly after: string;
}

/** 第一处命中；没有为 null。 */
export function markMatch(text: string, query: string): Marked | null {
    const chars = [...query.replace(/\s/gu, "")];
    if (chars.length === 0) return null;
    const found = new RegExp(chars.map((char) => char.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("\\s*"), "iu").exec(text);
    return found === null ? null : {before: text.slice(0, found.index), hit: found[0], after: text.slice(found.index + found[0].length)};
}

/** 命中词前后各留几个字：窄侧栏里一行放得下，命中词总在前几个字之内，不会被省略号吃掉。 */
const LEAD = 6;
const TAIL = 14;

/** 只取命中处附近的一截，截掉的一头写省略号。 */
export function excerpt(marked: Marked): Marked {
    const before = marked.before.length > LEAD + 2 ? `…${marked.before.slice(-LEAD)}` : marked.before;
    const after = marked.after.length > TAIL + 2 ? `${marked.after.slice(0, TAIL)}…` : marked.after;
    return {before, hit: marked.hit, after};
}

/** 一章为什么算命中。 */
export interface ChapterHit {
    readonly number: boolean;
    /** 命中的拍在这一章清单里的下标。 */
    readonly beats: readonly number[];
    /** 只有微摘命中（来源没给逐拍清单时）。 */
    readonly line: boolean;
}

export interface OutlineSearch {
    readonly nodes: readonly OutlineNode[];
    /** 命中的章；整卷因卷名命中而留下的章不在里面，画成普通的一行。 */
    readonly hits: ReadonlyMap<string, ChapterHit>;
    readonly chapters: number;
    readonly beats: number;
}

/**
 * 留下命中的章与它们所在的卷。卷名命中时整卷留下。按章号找时，同号的那一章排到最前，它所在的卷也跟着提前。
 * `untitled` 给没有标题的章的叫法。
 */
export function searchOutline(outline: readonly OutlineNode[], query: string, digests: Readonly<Record<string, ChapterDigest>>, untitled: (index: number) => string): OutlineSearch {
    const wanted = chapterNumberOf(query);
    const hits = new Map<string, ChapterHit>();
    const hitOf = (node: OutlineChapter): ChapterHit | null => {
        const digest = digests[node.chapter];
        const number = wanted?.index === node.index;
        // 写明了是章号时，没有标题的章不按“第 120 章”里的“第 12”去碰。
        const name = markMatch(node.title ?? (wanted?.exact === true ? "" : untitled(node.index)), query) !== null;
        const beats = (digest?.list ?? []).flatMap((beat, at) => (markMatch(beat.text, query) === null ? [] : [at]));
        const line = beats.length === 0 && digest !== undefined && markMatch(digest.line, query) !== null;
        return number || name || beats.length > 0 || line ? {number, beats, line} : null;
    };
    const holdsNumber = (node: OutlineNode): boolean => (node.kind === "chapter" ? wanted?.index === node.index : node.children.some(holdsNumber));
    const keep = (nodes: readonly OutlineNode[]): OutlineNode[] => {
        const kept = nodes.flatMap((node): OutlineNode[] => {
            if (node.kind === "chapter") {
                const hit = hitOf(node);
                if (hit === null) return [];
                hits.set(node.chapter, hit);
                return [node];
            }
            const children = keep(node.children);
            if (markMatch(node.title, query) !== null) return [node];
            return children.length === 0 ? [] : [{...node, children, chapters: countChapters(children)}];
        });
        return wanted === null ? kept : [...kept.filter(holdsNumber), ...kept.filter((node) => !holdsNumber(node))];
    };
    const nodes = keep(outline);
    return {nodes, hits, chapters: countChapters(nodes), beats: [...hits.values()].reduce((sum, hit) => sum + hit.beats.length, 0)};
}
