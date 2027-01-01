/**
 * 把批注的范围扩到它所在的整句，且保证同一批里的几条批注互不重叠。
 *
 * 作者批注时常常只标两三个字（例如“老哥”）；只把这两个字发给模型改不出东西，扩成整句发给模型并标明原批注的 `focus`，
 * 模型就能通顺改写且只改该改的地方。同一句里若标了两条互不重叠的批注，两者的范围在中间的逗号/停顿处（或后一条的起点）切开，
 * 各自都能独立去掉、收下或退回。
 */

import {listComments} from "@notnotype/nb-markdown/editor";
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
    /** 真正超过单次上限 `limit` 而留到下一批处理的条数。 */
    readonly overflow: number;
    /** 因与本批已选批注原范围重叠而留到下一批处理的条数。 */
    readonly overlapDeferred: number;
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

interface RawEntry {
    readonly comment: CommentInfo;
    readonly from: number;
    readonly to: number;
    readonly rawText: string;
}

/**
 * 找出文档里与目标批注 `entry` 原范围不重叠的最近左、右未处理批注作为扩句硬边界：
 * 同句或同段有邻居批注时，扩句绝不跨进邻居批注半个字；同文本块内优先在中间标点切开。
 */
function neighborBounds(doc: PMNode, entry: RawEntry, peers: readonly RawEntry[]): {readonly floor: number; readonly ceil: number} {
    let leftEnd: number | null = null;
    let rightStart: number | null = null;
    for (const peer of peers) {
        if (peer.comment.identity === entry.comment.identity && peer.from === entry.from && peer.to === entry.to) continue;
        // 仅以不与自身原范围重叠的邻居作为外边界；真重叠的切不开，交由底层收下时挂回。
        if (peer.to <= entry.from) {
            if (leftEnd === null || peer.to > leftEnd) leftEnd = peer.to;
        } else if (peer.from >= entry.to) {
            if (rightStart === null || peer.from < rightStart) rightStart = peer.from;
        }
    }
    const leftSplit = leftEnd === null ? null : splitBetween(doc, leftEnd, entry.from);
    const floor = leftEnd === null ? 0 : leftSplit === null ? leftEnd : Math.max(leftEnd, leftSplit);
    const rightSplit = rightStart === null ? null : splitBetween(doc, entry.to, rightStart);
    const ceil = rightStart === null ? doc.content.size : rightSplit === null ? rightStart : Math.min(rightStart, rightSplit);
    return {floor, ceil};
}

/** 规划单条批注的整句范围（给“按批注改写”卡片用）：与批量走同一套邻居切分，不跨进别的未处理批注。 */
export function expandSingleComment(doc: PMNode, comment: CommentInfo, allComments: readonly CommentInfo[] = listComments(doc)): ExpandedCommentSpan | null {
    const raw = commentRawRange(doc, comment);
    if (raw === null) return null;
    const entry: RawEntry = {comment, ...raw};
    const peers: RawEntry[] = [];
    for (const peer of allComments) {
        const peerRaw = commentRawRange(doc, peer);
        if (peerRaw !== null) peers.push({comment: peer, ...peerRaw});
    }
    const {floor, ceil} = neighborBounds(doc, entry, peers);
    const {from, to} = expandRange(doc, entry.from, entry.to, floor, ceil);
    const expanded = doc.textBetween(from, to, "\n", "\uFFFC").trim();
    return {comment, from, to, focus: expanded === raw.rawText ? "" : raw.rawText, quote: shorten(raw.rawText)};
}

/**
 * 规划一批待处理批注（最多 `limit` 条）：
 * - 按正文先后挑选互不重叠的批注，每条扩到所在整句，并以文档内其余未处理批注为硬边界，同句两条在中间标点处切开，互不盖住。
 * - 真正超出 `limit` 的计入 `overflow`，与已选批注原范围重叠的单独计入 `overlapDeferred`，界面分别说明，不混淆也不漏掉。
 */
export function expandCommentSpans(doc: PMNode, comments: readonly CommentInfo[], limit: number): CommentBatchPlan {
    const eligible: RawEntry[] = [];
    for (const comment of comments) {
        const raw = commentRawRange(doc, comment);
        if (raw !== null) eligible.push({comment, ...raw});
    }
    const chosen: RawEntry[] = [];
    let overflow = 0;
    let overlapDeferred = 0;
    for (const entry of eligible) {
        const overlapsChosen = chosen.some((picked) => entry.from < picked.to && entry.to > picked.from);
        if (overlapsChosen) {
            overlapDeferred += 1;
            continue;
        }
        if (chosen.length >= limit) {
            overflow += 1;
            continue;
        }
        chosen.push(entry);
    }
    const items: ExpandedCommentSpan[] = [];
    for (let index = 0; index < chosen.length; index += 1) {
        const entry = chosen[index]!;
        const prev = chosen[index - 1];
        const next = chosen[index + 1];
        const bounds = neighborBounds(doc, entry, eligible);
        const prevSplit = prev === undefined ? null : splitBetween(doc, prev.to, entry.from);
        const prevFloor = prev === undefined ? 0 : prevSplit === null ? items[index - 1]!.to : Math.max(items[index - 1]!.to, prevSplit);
        const floor = Math.max(prevFloor, bounds.floor);
        const nextSplit = next === undefined ? null : splitBetween(doc, entry.to, next.from);
        const nextCeil = nextSplit ?? doc.content.size;
        const ceil = Math.min(nextCeil, bounds.ceil);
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
    return {items, overflow, overlapDeferred};
}
