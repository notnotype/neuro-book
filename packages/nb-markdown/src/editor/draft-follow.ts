/**
 * 稿还没来完时，来到的这一截对着原文的哪里（docs/specs/workbench/inline-ai.md 输出 5）。只算文字，不认识编辑器。
 *
 * 还没来的后半截不能算成“删掉了”，所以每次都把原文剩下的接在后面再去对照：没变的字原地不动，换上的字在它的位置一个个出来，等稿又回到
 * 原文上，才看得出中间哪几个字被换掉。
 */

/** 连着这么多个字与原文相同，才算回到原文上：两三个字的巧合太多。 */
const REJOIN = 4;
/** 只在原文接下来这么多字里找：隔得更远的相同多半是巧合。 */
const WINDOW = 300;

export interface DraftFollow {
    /** 稿走到了原文的第几个字。 */
    readonly at: number;
    /** 稿里能画出来的前多少个字。末尾几个字像是回到了原文、还没凑够 `REJOIN` 个时先不画，免得刚打出来又收回去。 */
    readonly shown: number;
    /** 最后这一截里新写的字；稿正走在原文上时为空。 */
    readonly fresh: string;
}

export function followDraft(original: string, draft: string): DraftFollow {
    let at = 0;
    let read = 0;
    for (;;) {
        while (read < draft.length && at < original.length && draft[read] === original[at]) {
            read += 1;
            at += 1;
        }
        if (read === draft.length) return {at, shown: read, fresh: ""};
        const ahead = original.slice(at, at + WINDOW);
        let next = -1;
        for (let start = read; next < 0 && start + REJOIN <= draft.length; start += 1) {
            const found = ahead.indexOf(draft.slice(start, start + REJOIN));
            if (found < 0) continue;
            next = start;
            at += found;
        }
        if (next >= 0) {
            read = next;
            continue;
        }
        let held = Math.min(REJOIN - 1, draft.length - read);
        while (held > 0 && !ahead.includes(draft.slice(draft.length - held))) held -= 1;
        return {at, shown: draft.length - held, fresh: draft.slice(read, draft.length - held)};
    }
}

/** 跳过一截原文以后连着这么多个字相同，就算跳得远也不是巧合。 */
const SURE = 8;

/** 与 `text` 从头起一样的有几个字。 */
function sameRun(text: string, other: string): number {
    let length = 0;
    while (length < text.length && length < other.length && text[length] === other[length]) length += 1;
    return length;
}

export interface DraftCut {
    /** 稿里留下前多少个字。 */
    readonly read: number;
    /** 后面接上原文从第几个字起的部分。 */
    readonly at: number;
}

/**
 * 停在半截的稿接回原文：`draft.slice(0, read) + original.slice(at)`，不把几个字写两遍，也不丢没写到的原文。
 *
 * 稿的末尾几个字可能已经走回原文上，只是没写够、还认不准。离得近（跳过的原文不比新写的长）就从那里接；离得远时去掉稿里这几个字，原文里
 * 本来就有它们，跳过去反而丢掉中间一大截。
 */
export function cutDraft(original: string, draft: string): DraftCut {
    let at = 0;
    let read = 0;
    for (;;) {
        const same = sameRun(draft.slice(read), original.slice(at));
        read += same;
        at += same;
        if (read === draft.length) return {read, at};
        const ahead = original.slice(at, at + WINDOW);
        const near = (found: number, start: number, run: number): boolean => run >= SURE || found <= start - read + run;
        let next: DraftCut | null = null;
        for (let start = read; next === null && start + REJOIN <= draft.length; start += 1) {
            const found = ahead.indexOf(draft.slice(start, start + REJOIN));
            if (found >= 0 && near(found, start, sameRun(draft.slice(start), ahead.slice(found)))) next = {read: start, at: at + found};
        }
        if (next !== null) {
            ({read, at} = next);
            continue;
        }
        for (let start = read; start < draft.length; start += 1) {
            const size = draft.length - start;
            const found = ahead.indexOf(draft.slice(start));
            if (found < 0 || /[\uDC00-\uDFFF]/u.test(draft[start]!)) continue;
            // 只有一两个字相同时多半是巧合，紧挨着才算。
            return (size < REJOIN - 1 ? found <= size : near(found, start, size)) ? {read: draft.length, at: at + found + size} : {read: start, at};
        }
        return {read: draft.length, at};
    }
}
