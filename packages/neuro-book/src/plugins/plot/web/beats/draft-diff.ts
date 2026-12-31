/** 两份草稿哪里不一样（docs/specs/plot/author-ui.md 输出 36“两个窗口改同一章”）。 */

/** 不一样的一段，和前后各几个一样的字，用来认出是哪里。 */
export interface DraftDiff {
    readonly head: string;
    readonly mine: string;
    readonly theirs: string;
    readonly tail: string;
    /** 前后还有没写出来的一样的字。 */
    readonly more: {readonly head: boolean; readonly tail: boolean};
}

const CONTEXT = 10;

/** 从第一处不一样到最后一处不一样算一段；一样时为 null。按字数，不把一个表情切成两半。 */
export function draftDiff(mine: string, theirs: string): DraftDiff | null {
    if (mine === theirs) return null;
    const [a, b] = [[...mine], [...theirs]];
    const shorter = Math.min(a.length, b.length);
    let start = 0;
    while (start < shorter && a[start] === b[start]) start += 1;
    let end = 0;
    while (end < shorter - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
    const tail = a.slice(a.length - end);
    return {
        head: a.slice(Math.max(0, start - CONTEXT), start).join(""),
        mine: a.slice(start, a.length - end).join(""),
        theirs: b.slice(start, b.length - end).join(""),
        tail: tail.slice(0, CONTEXT).join(""),
        more: {head: start > CONTEXT, tail: end > CONTEXT},
    };
}
