/**
 * 把批注的范围扩到它所在的整句，且保证同一批里的几条批注互不重叠。
 *
 * 作者批注时常常只标两三个字（例如“老哥”）；只把这两个字发给模型改不出东西，扩成整句发给模型并标明原批注的 `focus`，
 * 模型就能通顺改写且只改该改的地方。同一句里若标了两条互不重叠的批注，两者的范围在中间的逗号/停顿处（或后一条的起点）切开，
 * 各自都能独立去掉、收下或退回。
 */

import type {CommentInfo} from "@notnotype/nb-markdown/editor";
import type {Node as PMNode} from "@tiptap/pm/model";

export interface ExpandedCommentSpan {
    readonly comment: CommentInfo;
    /** 扩成整句后的范围（给 `openInlineDraft` 用）。 */
    readonly from: number;
    readonly to: number;
    /** 批注原本标出的字；与整句文字相同时为空串。 */
    readonly focus: string;
    /** 显示在列表里的原批注引文（短一些，方便一眼认出标的是哪几个字）。 */
    readonly quote: string;
}

export interface CommentBatchPlan {
    readonly items: readonly ExpandedCommentSpan[];
    /** 没放进这一批的未处理批注条数（超出单次上限或与已选批注原范围重叠）。 */
    readonly overflow: number;
}

/** 句末标点；中文句号/感叹号/问号，或英文句末标点。 */
const SENTENCE_END = new Set(["。", "！", "？", "!", "?"]);
/** 紧跟在句末标点后面的收尾引号与括号，归入这一句。 */
const CLOSING_PUNCT = new Set(["”", "’", "」", "』", "）", "》", ")", "\"", "'"]);
/** 同句内切开两条批注时优先找的停顿标点。 */
const CLAUSE_BREAK = new Set(["，", "、", "；", ",", ";", "："]);
/** 省略号算句末？只算双省略号（……）或句末标点；单点 `.` 仅在后面是空白/收尾符号/段尾时算句末（避开 3.5）。 */
function isSentenceEnd(text: string, index: number): boolean {
    const ch = text[index];
    if (ch === undefined) return false;
    if (SENTENCE_END.has(ch)) return true;
    if (ch === ".") {
        const next = text[index + 1];
        return next === undefined || /\s/u.test(next) || CLOSING_PUNCT.has(next);
    }
    return false;
}

/** `at` 落在一个文本块里时，把 `[from, to]` 向左、向右扩到所在整句的边界，且不越过 `[floor, ceil]`。 */
function expandRange(doc: PMNode, rawFrom: number, rawTo: number, floor: number, ceil: number): {readonly from: number; readonly to: number} {
    let from = rawFrom;
    let to = rawTo;

    const $from = doc.resolve(rawFrom);
    if ($from.parent.isTextblock && $from.parent.type.spec.code !== true) {
        const blockStart = $from.start();
        const text = $from.parent.textBetween(0, $from.parent.content.size, "", "\uFFFC");
        const localFrom = rawFrom - blockStart;
        const localFloor = Math.max(0, floor - blockStart);
        let start = localFloor;
        for (let i = localFrom - 1; i >= localFloor; i -= 1) {
            if (isSentenceEnd(text, i)) {
                let candidate = i + 1;
                while (candidate < localFrom && CLOSING_PUNCT.has(text[candidate]!)) candidate += 1;
                while (candidate < localFrom && /\s/u.test(text[candidate]!)) candidate += 1;
                start = candidate;
                break;
            }
        }
        from = Math.max(floor, blockStart + start);
    }

    const $to = doc.resolve(rawTo);
    if ($to.parent.isTextblock && $to.parent.type.spec.code !== true) {
        const blockStart = $to.start();
        const text = $to.parent.textBetween(0, $to.parent.content.size, "", "\uFFFC");
        const localTo = rawTo - blockStart;
        const localCeil = Math.min(text.length, ceil - blockStart);
        let end = localCeil;
        // 如果原批注末尾本身就已经是句末标点（或紧跟着收尾引号），只收尾引号即可，不跨进下一句。
        let alreadyEnded = localTo > 0 && isSentenceEnd(text, localTo - 1);
        if (!alreadyEnded && localTo > 1 && CLOSING_PUNCT.has(text[localTo - 1]!) && isSentenceEnd(text, localTo - 2)) alreadyEnded = true;
        if (alreadyEnded) {
            let cursor = localTo;
            while (cursor < localCeil && CLOSING_PUNCT.has(text[cursor]!)) cursor += 1;
            end = cursor;
        } else {
            for (let i = localTo; i < localCeil; i += 1) {
                if (isSentenceEnd(text, i)) {
                    let candidate = i + 1;
                    while (candidate < localCeil && CLOSING_PUNCT.has(text[candidate]!)) candidate += 1;
                    end = candidate;
                    break;
                }
            }
        }
        to = Math.min(ceil, blockStart + end);
    }

    return {from, to};
}

/** 两条都在同一文本块、紧挨或同句里的批注，在它们原范围之间找一个不截断词的切点（优先句末/逗号，否则后一条起点）；不在同一文本块返回 null。 */
function splitBetween(doc: PMNode, leftEnd: number, rightStart: number): number | null {
    if (rightStart <= leftEnd) return rightStart;
    const $left = doc.resolve(leftEnd);
    const $right = doc.resolve(rightStart);
    if (!$left.sameParent($right) || !$left.parent.isTextblock) return null;
    const blockStart = $left.start();
    const text = $left.parent.textBetween(0, $left.parent.content.size, "", "\uFFFC");
    const from = leftEnd - blockStart;
    const to = rightStart - blockStart;
    // 先找句末标点，再找逗号/顿号/分号。
    for (let i = from; i < to; i += 1) {
        if (isSentenceEnd(text, i)) {
            let at = i + 1;
            while (at < to && CLOSING_PUNCT.has(text[at]!)) at += 1;
            return blockStart + at;
        }
    }
    for (let i = from; i < to; i += 1) {
        if (CLAUSE_BREAK.has(text[i]!)) {
            let at = i + 1;
            while (at < to && CLOSING_PUNCT.has(text[at]!)) at += 1;
            return blockStart + at;
        }
    }
    return rightStart;
}

const QUOTE_MAX = 14;
const shorten = (text: string): string => {
    const chars = [...text.replace(/\s+/gu, " ").trim()];
    return chars.length > QUOTE_MAX ? `${chars.slice(0, QUOTE_MAX).join("")}…` : chars.join("");
};

/** 取出批注对应的文档正文范围；代码块或空批注返回 null。 */
function commentRawRange(doc: PMNode, info: CommentInfo): {readonly from: number; readonly to: number; readonly rawText: string} | null {
    const first = info.segments[0];
    const last = info.segments.at(-1);
    if (first === undefined || last === undefined) return null;
    const from = info.block ? info.start : first.from;
    const to = info.block ? info.end : last.to;
    if (to <= from || to > doc.content.size) return null;
    const rawText = doc.textBetween(from, to, "\n", "\uFFFC").trim();
    if (rawText === "") return null;
    // 代码块里不开行内改写
    let hasEditable = false;
    doc.nodesBetween(from, to, (node) => {
        if (node.isTextblock && node.type.spec.code !== true) hasEditable = true;
        return !hasEditable;
    });
    return hasEditable ? {from, to, rawText} : null;
}

/** 规划单条批注的整句范围（给“按批注改写”卡片用）。 */
export function expandSingleComment(doc: PMNode, comment: CommentInfo): ExpandedCommentSpan | null {
    const raw = commentRawRange(doc, comment);
    if (raw === null) return null;
    const {from, to} = expandRange(doc, raw.from, raw.to, 0, doc.content.size);
    const expanded = doc.textBetween(from, to, "\n", "\uFFFC").trim();
    return {comment, from, to, focus: expanded === raw.rawText ? "" : raw.rawText, quote: shorten(raw.rawText)};
}

/**
 * 规划一批待处理批注（最多 `limit` 条）：
 * - 按正文先后挑选互不重叠的批注，每条扩到所在整句；同句两条在中间标点处切开，互不盖住。
 * - 超出 `limit` 或与已选批注原范围重叠的计入 `overflow`，留到下一批处理，不悄悄漏掉。
 */
export function expandCommentSpans(doc: PMNode, comments: readonly CommentInfo[], limit: number): CommentBatchPlan {
    const eligible: Array<{readonly comment: CommentInfo; readonly from: number; readonly to: number; readonly rawText: string}> = [];
    for (const comment of comments) {
        const raw = commentRawRange(doc, comment);
        if (raw !== null) eligible.push({comment, ...raw});
    }
    const chosen: typeof eligible = [];
    let skipped = 0;
    for (const entry of eligible) {
        const prev = chosen.at(-1);
        if (prev !== undefined && entry.from < prev.to) {
            skipped += 1;
            continue;
        }
        if (chosen.length >= limit) {
            skipped += 1;
            continue;
        }
        chosen.push(entry);
    }
    const items: ExpandedCommentSpan[] = [];
    for (let index = 0; index < chosen.length; index += 1) {
        const entry = chosen[index]!;
        const prev = chosen[index - 1];
        const next = chosen[index + 1];
        const prevSplit = prev === undefined ? null : splitBetween(doc, prev.to, entry.from);
        const floor = prev === undefined ? 0 : prevSplit === null ? items[index - 1]!.to : Math.max(items[index - 1]!.to, prevSplit);
        const nextSplit = next === undefined ? null : splitBetween(doc, entry.to, next.from);
        const ceil = nextSplit ?? doc.content.size;
        const {from, to} = expandRange(doc, entry.from, entry.to, floor, ceil);
        const expanded = doc.textBetween(from, to, "\n", "\uFFFC").trim();
        items.push({
            comment: entry.comment,
            from,
            to,
            focus: expanded === entry.rawText ? "" : entry.rawText,
            quote: shorten(entry.rawText),
        });
    }
    return {items, overflow: skipped};
}
