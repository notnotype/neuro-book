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
