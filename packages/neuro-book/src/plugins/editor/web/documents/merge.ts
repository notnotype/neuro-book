/**
 * 同一份正文两边都改过时按段合并（docs/specs/workbench/editor.md 输出 13、16）：`base` 是两边共同的起点。改的不是同一段就两边都留，
 * 有一处拿不准就整个不并（返回 null），由调用方走冲突，绝不挑一边丢另一边。
 *
 * 一段是空行隔开的一块，空行自己也是一格：两边各改相邻的两段时，中间那格空行没变，仍分得开。比较的是文字，不解析 Markdown，
 * 所以没动过的地方逐字节不变，源码文件也用同一套。
 */

import {diffArrays} from "diff";

/** 一边改动的格数超过它就不并：两份几乎不相干的正文没有可信的对应关系，比较的耗时也按它的平方涨。 */
const MAX_EDITS = 1000;

/** 空行与文末的换行各成一格；捕获组让 `split` 把它们留在结果里。 */
const SEPARATOR = /(\r?\n(?:[ \t]*\r?\n)+|\r?\n$)/u;

/** `base` 的 `[from, to)` 换成 `insert`。 */
interface Hunk {
    readonly from: number;
    readonly to: number;
    readonly insert: ReadonlyArray<string>;
}

const cells = (text: string): string[] => text.split(SEPARATOR);

function hunksOf(base: string[], next: string[]): Hunk[] | null {
    const changes = diffArrays(base, next, {maxEditLength: MAX_EDITS});
    if (changes === undefined) return null;
    const hunks: Hunk[] = [];
    let at = 0;
    let open: {from: number; to: number; insert: string[]} | null = null;
    for (const change of changes) {
        if (!change.added && !change.removed) {
            open = null;
            at += change.value.length;
            continue;
        }
        if (open === null) {
            open = {from: at, to: at, insert: []};
            hunks.push(open);
        }
        if (change.added) {
            open.insert.push(...change.value);
        } else {
            at += change.value.length;
            open.to = at;
        }
    }
    return hunks;
}

const sameHunk = (left: Hunk, right: Hunk): boolean => left.from === right.from && left.to === right.to && left.insert.length === right.insert.length && left.insert.every((cell, index) => cell === right.insert[index]);

/**
 * 在两段之间插入一段，记成“前一个空行之后”还是“后一个空行之前”是一回事，比较只会给出其中一种。挨着另一边的改动时换成另一种记法，
 * 免得把“改了下一段”也算成撞在一起。
 */
const slideLeft = (base: ReadonlyArray<string>, hunk: Hunk): Hunk | null => {
    const last = hunk.insert.at(-1);
    return hunk.from === hunk.to && hunk.from > 0 && last !== undefined && last === base[hunk.from - 1] ? {from: hunk.from - 1, to: hunk.to - 1, insert: [last, ...hunk.insert.slice(0, -1)]} : null;
};
const slideRight = (base: ReadonlyArray<string>, hunk: Hunk): Hunk | null => {
    const first = hunk.insert[0];
    return hunk.from === hunk.to && first !== undefined && first === base[hunk.to] ? {from: hunk.from + 1, to: hunk.to + 1, insert: [...hunk.insert.slice(1), first]} : null;
};

/** 两边都改过的正文并成一份；有一处撞在一起时为 null。 */
export function mergeParagraphs(base: string, mine: string, theirs: string): string | null {
    if (mine === theirs || theirs === base) return mine;
    if (mine === base) return theirs;
    const origin = cells(base);
    const left = hunksOf(origin, cells(mine));
    const right = hunksOf(origin, cells(theirs));
    if (left === null || right === null) return null;
    const merged: Hunk[] = [];
    let l = 0;
    let r = 0;
    while (l < left.length || r < right.length) {
        const a = left[l];
        const b = right[r];
        if (a !== undefined && b !== undefined && sameHunk(a, b)) {
            merged.push(a);
            l += 1;
            r += 1;
            continue;
        }
        const takeLeft = b === undefined || (a !== undefined && (a.from < b.from || (a.from === b.from && a.to <= b.to)));
        const next = (takeLeft ? a : b) as Hunk;
        if (takeLeft) l += 1;
        else r += 1;
        const other = takeLeft ? b : a;
        if (other === undefined || next.to < other.from) {
            merged.push(next);
            continue;
        }
        // 两边都在同一处插入：先后说不清，算冲突。
        if (next.to > other.from || (next.from === next.to && other.from === other.to)) return null;
        const moved = slideLeft(origin, next);
        if (moved !== null && moved.from > (merged.at(-1)?.to ?? -1)) {
            merged.push(moved);
            continue;
        }
        const pushed = slideRight(origin, other);
        const following = (takeLeft ? right[r + 1] : left[l + 1])?.from ?? Number.POSITIVE_INFINITY;
        if (pushed === null || pushed.to >= following) return null;
        merged.push(next);
        if (takeLeft) right[r] = pushed;
        else left[l] = pushed;
    }
    const out: string[] = [];
    let at = 0;
    for (const hunk of merged) {
        out.push(...origin.slice(at, hunk.from), ...hunk.insert);
        at = hunk.to;
    }
    return [...out, ...origin.slice(at)].join("");
}
