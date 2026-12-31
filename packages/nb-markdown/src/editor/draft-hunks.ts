/**
 * 改稿与原文的对照（docs/specs/workbench/inline-ai.md 输出 6）：把一段原文（按段切开）与新稿算成一处处可以单独取舍的改动。只算文字，
 * 不认识编辑器；位置是“第几段的第几个字”，由 `inline-draft.ts` 换成文档里的位置。
 *
 * 逐字比较用 `@notnotype/nb-ui/diff`。中文逐字比出来常有一两个字碰巧相同，把一句话切成满屏碎片，所以这里再做两步：
 * 夹在两处改动之间的一两个字并进改动；同一句里的几处改动合成一处取舍（作者按句决定要不要，不按字）。
 */

import {diffRows} from "@notnotype/nb-ui/diff";
import type {DiffPiece} from "@notnotype/nb-ui/diff";

/** 段里的一处替换：原文 `[from, to)` 换成 `insert`；`from === to` 是只加，`insert` 为空是只删。 */
export interface DraftEdit {
    readonly segment: number;
    readonly from: number;
    readonly to: number;
    readonly insert: string;
}

/** 一处取舍。`edits` 是段内的替换；`removed` 是整段删掉；`added` 是在第 `after` 段后面（-1 是最前面）加的几段。 */
export interface DraftHunk {
    readonly id: number;
    readonly edits: readonly DraftEdit[];
    readonly removed: number | null;
    readonly added: {readonly after: number; readonly paragraphs: readonly string[]} | null;
}

interface Op {
    readonly kind: "same" | "change";
    readonly before: string;
    readonly after: string;
}

/** 两处改动之间不超过这么多字的相同文字并进改动。 */
const ABSORB_MAX = 2;
/** 同一句里两处改动离得比这还远时仍分成两处取舍。 */
const SAME_HUNK_MAX = 40;
const SENTENCE_END = /[。！？!?…]/u;
/** 改写可以把一句话全换掉，不按缺省的“改动超过两成就整行标记”。 */
const DIFF_OPTIONS = {maxEditRatio: 1, maxCharDiffLength: 6000, budgetMs: 200} as const;

/** 模型回来的文字按段切开：去掉整体包着的代码围栏与空行，每段去掉首尾空白（含全角空格的段首缩进）。 */
export function draftParagraphs(text: string): string[] {
    const body = text.replace(/\r\n?/gu, "\n").trim().replace(/^```[^\n]*\n([\s\S]*?)\n?```$/u, "$1");
    return body.split("\n").map((line) => line.replace(/^[\s\u3000]+|[\s\u3000]+$/gu, "")).filter((line) => line !== "");
}

/** 左右两列的片段并成一串“相同、改动”：两列里没标记的文字逐字相等，按它对齐。 */
function opsOf(left: readonly DiffPiece[], right: readonly DiffPiece[]): Op[] {
    const flat = (pieces: readonly DiffPiece[]): Array<{text: string; mark: boolean}> => {
        const out: Array<{text: string; mark: boolean}> = [];
        for (const piece of pieces) {
            const last = out.at(-1);
            if (last !== undefined && last.mark === piece.mark) last.text += piece.text;
            else if (piece.text !== "") out.push({text: piece.text, mark: piece.mark});
        }
        return out;
    };
    const a = flat(left);
    const b = flat(right);
    const ops: Op[] = [];
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
        const before = a[i]?.mark === true ? a[i++]!.text : "";
        const after = b[j]?.mark === true ? b[j++]!.text : "";
        if (before !== "" || after !== "") {
            ops.push({kind: "change", before, after});
            continue;
        }
        const x = a[i];
        const y = b[j];
        if (x === undefined || y === undefined) break;
        // 一侧的相同文字中间没有断开、另一侧断开了（那里只加或只删）：先走到较近的断点。
        const length = Math.min(x.text.length, y.text.length);
        ops.push({kind: "same", before: x.text.slice(0, length), after: x.text.slice(0, length)});
        x.text = x.text.slice(length);
        y.text = y.text.slice(length);
        if (x.text === "") i += 1;
        if (y.text === "") j += 1;
    }
    return ops;
}

/** 一处改动两头一样的字仍算没改：改得多的一行会整行标成换掉，并进来的一两个字也可能正好在头尾，不收掉就是划掉几个字又原样写一遍。 */
function trimmed(op: Op): Op[] {
    if (op.kind === "same") return [op];
    const {before, after} = op;
    const max = Math.min(before.length, after.length);
    let head = 0;
    while (head < max && before[head] === after[head]) head += 1;
    let tail = 0;
    while (tail < max - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
    const same = (text: string): Op => ({kind: "same", before: text, after: text});
    const middle: Op = {kind: "change", before: before.slice(head, before.length - tail), after: after.slice(head, after.length - tail)};
    return [same(before.slice(0, head)), middle, same(before.slice(before.length - tail))].filter((part) => part.before !== "" || part.after !== "");
}

function absorbed(ops: readonly Op[]): Op[] {
    const out: Op[] = [];
    ops.forEach((op, index) => {
        const last = out.at(-1);
        const joins = op.kind === "change" || (op.before.length <= ABSORB_MAX && ops[index + 1]?.kind === "change");
        if (last?.kind === "change" && joins) out[out.length - 1] = {kind: "change", before: last.before + op.before, after: last.after + op.after};
        else out.push(op);
    });
    return out;
}

/**
 * `segments` 是原文各段（不含空段），`draft` 是新稿。`openEnd`：原文最后一段后面还有没选中的字，多出来的段不能接在它后面，
 * 并进最后一段。
 */
export function draftHunks(segments: readonly string[], draft: string, openEnd = false): readonly DraftHunk[] {
    const lines = draftParagraphs(draft);
    if (openEnd && lines.length > segments.length) lines.splice(segments.length - 1, lines.length, lines.slice(segments.length - 1).join(""));
    const hunks: DraftHunk[] = [];
    const push = (hunk: Omit<DraftHunk, "id">): void => void hunks.push({id: hunks.length, ...hunk});
    // 段里的换行（代码块）按空格比，长度不变，位置仍对得上。
    const {rows} = diffRows(segments.map((segment) => segment.replaceAll("\n", " ")).join("\n"), lines.join("\n"), DIFF_OPTIONS);
    let reached = -1;
    for (const row of rows) {
        if (row.leftLine !== null) reached = row.leftLine;
        if (row.kind === "same") continue;
        if (row.kind === "del") {
            push({edits: [], removed: reached, added: null});
            continue;
        }
        if (row.kind === "add") {
            const paragraph = row.right!.map((piece) => piece.text).join("");
            const last = hunks.at(-1);
            if (last?.added?.after === reached) hunks[hunks.length - 1] = {...last, added: {after: reached, paragraphs: [...last.added.paragraphs, paragraph]}};
            else push({edits: [], removed: null, added: {after: reached, paragraphs: [paragraph]}});
            continue;
        }
        let at = 0;
        let edits: DraftEdit[] = [];
        const settle = (): void => {
            if (edits.length > 0) push({edits, removed: null, added: null});
            edits = [];
        };
        for (const op of absorbed(opsOf(row.left!, row.right!)).flatMap(trimmed)) {
            if (op.kind === "same") {
                if (op.before.length > SAME_HUNK_MAX || SENTENCE_END.test(op.before)) settle();
            } else edits.push({segment: reached, from: at, to: at + op.before.length, insert: op.after});
            at += op.before.length;
        }
        settle();
    }
    return hunks;
}
