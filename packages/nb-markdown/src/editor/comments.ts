/**
 * 批注的数据操作（docs/specs/workbench/markdown-editing.md 输出 28–35、38）：列出、找、改意见、去掉、跳转、标出、页边按段排位要的“段”的判断，
 * 与批注末尾的小符号。纯 Tiptap，不认识
 * 界面；浮层、页边与卡片在宿主的控件里。批注的格式见 docs/specs/workspace/markdown-dialect.md 输出 11，语法与编解码器在
 * `language/syntax/comment`。
 *
 * - **一条批注**：行内与分截批注是 `comment` 标记，同一条的各截带同一个 `key`（只在内存里，读入时按文件先后编号）；块批注是
 *   `commentBlock` 节点，没有 `key`。所以对外按“序号加指纹”找（`CommentRef`）：序号是按下面的先后排的第几条，指纹是意见与被批注的
 *   开头文字。控件拿不到“正文是不是被程序重载过”的可靠信号（重载与写回回填走同一条不进历史的事务），卡片显示之后文档可能已经
 *   变了，所以每个动作都在最新的文档里按指纹核对，对不上就不做。
 * - **先后**：起点靠前的在前（块批注的起点是块里第一个文字处，分截的批注按第一截），起点相同时终点靠前的在前，仍相同时块批注在
 *   前（外层），再相同时 `key` 里的数小的在前。不依赖标记集合里的顺序：改意见会重排标记，序号不能因此变。
 * - **只动目标那一条**：两条批注可以盖住同一段（`excludes: ""`），按标记类型 `removeMark`/`unsetMark` 会把它们一起去掉；这里只
 *   按标记实例动手，并把排在目标后面的批注标记按原先后加回，编辑器里标记集合的顺序不变。已知限制：写回文件时编解码器按它的规则
 *   排同一段上重叠批注的内外（读入时里层的编号靠前，写出时第一个标记当外层），保存并重新打开后这两条的先后可能互换（不改意见只打字
 *   也一样，是编解码器既有的行为）；批注靠意见加开头文字认，所以不会因此改错。
 */

import {Extension} from "@tiptap/core";
import type {Editor} from "@tiptap/core";
import type {Mark, Node as PMNode, NodeRange} from "@tiptap/pm/model";
import {Plugin, PluginKey, TextSelection} from "@tiptap/pm/state";
import type {EditorState, Transaction} from "@tiptap/pm/state";
import {findWrapping} from "@tiptap/pm/transform";
import {Decoration, DecorationSet} from "@tiptap/pm/view";

import {newCommentKey} from "../language/syntax/comment";

interface Range {
    from: number;
    to: number;
}

export interface CommentInfo {
    /** 按文档先后排的序号，从 0 起；只在这一个文档状态里有效。 */
    readonly index: number;
    readonly body: string;
    /** 写下的时刻（ISO）；以前写的批注没有。 */
    readonly at: string | null;
    /** 被批注的开头文字（至多 `QUOTE_LENGTH` 个字），与意见一起是指纹。 */
    readonly quote: string;
    readonly block: boolean;
    /** 光标放到“开头”时的位置：行内是第一截的起点，块批注是块里第一个文字处。 */
    readonly start: number;
    readonly end: number;
    /** 各截的范围；块批注是整个节点（含两端）。 */
    readonly segments: ReadonlyArray<Readonly<Range>>;
    /** 身份：标记的 `key`，块批注是 `b` 加位置。同一个事务里区分各条批注（卡片的 `v-for`），块批注的位置一变它就变，所以不能当跨事务稳定的 key（页边卡片的 key 见 `MarkdownCommentLayer`）。 */
    readonly identity: string;
    /** 同一条的各截的分组键（标记的 `key`；没有 `key` 的退回 `id` 加意见）；块批注为 null。 */
    readonly group: string | null;
}

/** 指纹：序号加上显示卡片那一刻的意见与开头文字。 */
export interface CommentRef {
    readonly index: number;
    readonly body: string;
    readonly quote: string;
}

const QUOTE_LENGTH = 40;

const atOf = (attrs: Readonly<Record<string, unknown>>): string | null => (typeof attrs.at === "string" && attrs.at !== "" ? attrs.at : null);
const isComment = (mark: Mark): boolean => mark.type.name === "comment";
const groupOf = (mark: Mark): string => (typeof mark.attrs.key === "string" && mark.attrs.key !== "" ? mark.attrs.key : `~${String(mark.attrs.id ?? "")}|${String(mark.attrs.body ?? "")}`);

/** `key` 是 `k` 加 base36 计数（`newCommentKey`）；按数比，字符串序里 `k10` 在 `k2` 之前。 */
function keyRank(group: string): number {
    const match = /^k([0-9a-z]+)$/u.exec(group);
    return match === null ? Number.MAX_SAFE_INTEGER : Number.parseInt(match[1] as string, 36);
}

/** 块里第一个与最后一个文本块的内容范围；没有文本块时取节点内部。 */
function textBounds(node: PMNode, pos: number): Range {
    let from = -1;
    let to = -1;
    node.descendants((child, offset) => {
        if (!child.isTextblock) return true;
        const at = pos + 1 + offset;
        if (from < 0) from = at + 1;
        to = at + 1 + child.content.size;
        return false;
    });
    return from < 0 ? {from: pos + 1, to: pos + node.nodeSize - 1} : {from, to};
}

interface Raw {
    readonly block: boolean;
    readonly group: string | null;
    readonly body: string;
    readonly at: string | null;
    readonly segments: Range[];
    readonly start: number;
    end: number;
    readonly quote: string;
}

/** 文档里还没处理的批注，按先后排好并编号。标为已处理的留在文件里，但不画、不算、也点不到；要找回来用撤销或源码。每个事务现算：五万字、两百条批注约 0.1 毫秒，不值得缓存（缓存反而让序号对着旧文档）。 */
export function listComments(doc: PMNode): CommentInfo[] {
    const grouped = new Map<string, Raw>();
    const raws: Raw[] = [];
    doc.descendants((node, pos) => {
        if (node.type.name === "commentBlock") {
            if (node.attrs.done === true) return true;
            const bounds = textBounds(node, pos);
            raws.push({
                block: true,
                group: null,
                body: String(node.attrs.body ?? ""),
                at: atOf(node.attrs),
                segments: [{from: pos, to: pos + node.nodeSize}],
                start: bounds.from,
                end: bounds.to,
                quote: doc.textBetween(pos + 1, pos + node.nodeSize - 1, " ", " ").slice(0, QUOTE_LENGTH),
            });
            return true;
        }
        if (!node.isText) return true;
        for (const mark of node.marks) {
            if (!isComment(mark) || mark.attrs.done === true) continue;
            const group = groupOf(mark);
            const found = grouped.get(group);
            if (found === undefined) {
                const raw: Raw = {block: false, group, body: String(mark.attrs.body ?? ""), at: atOf(mark.attrs), segments: [{from: pos, to: pos + node.nodeSize}], start: pos, end: pos + node.nodeSize, quote: ""};
                grouped.set(group, raw);
                raws.push(raw);
                continue;
            }
            const last = found.segments[found.segments.length - 1] as Range;
            // 同一条的相邻文本节点（别的格式把它切开）接成一截。
            if (last.to === pos) last.to = pos + node.nodeSize;
            else found.segments.push({from: pos, to: pos + node.nodeSize});
            found.end = pos + node.nodeSize;
        }
        return true;
    });
    const rank = (raw: Raw): number => (raw.group === null ? 0 : keyRank(raw.group));
    raws.sort((a, b) => a.start - b.start || a.end - b.end || Number(b.block) - Number(a.block) || rank(a) - rank(b));
    return raws.map((raw, index): CommentInfo => ({
        index,
        body: raw.body,
        at: raw.at,
        quote: raw.block ? raw.quote : doc.textBetween((raw.segments[0] as Range).from, (raw.segments[0] as Range).to, " ", " ").slice(0, QUOTE_LENGTH),
        block: raw.block,
        start: raw.start,
        end: raw.end,
        segments: raw.segments,
        identity: raw.block ? `b${(raw.segments[0] as Range).from}` : (raw.group as string),
        group: raw.group,
    }));
}

/**
 * 光标处的批注（输出 30）：行内批注是光标落在文字上或紧挨着它的两端（只有一个字的批注也有光标位置），块批注是光标在块里任何一处。
 * 选区不空时没有。
 */
export function commentsAt(state: EditorState): CommentInfo[] {
    const {selection} = state;
    return selection.empty ? commentsAtPos(state.doc, selection.from) : [];
}

/** 某个位置上的批注（悬停，输出 30）：判断同 `commentsAt`，不看选区。重叠的几条按先后排。 */
export function commentsAtPos(doc: PMNode, pos: number): CommentInfo[] {
    return listComments(doc).filter((info) => info.segments.some((segment) => (info.block ? pos > segment.from && pos < segment.to : pos >= segment.from && pos <= segment.to)));
}

/** 在这个位置结束的批注（点小符号时用，输出 38）：比 `commentsAtPos` 窄，不含只是盖过这个位置或从这里开始的。 */
export const commentsEndingAt = (doc: PMNode, pos: number): CommentInfo[] => listComments(doc).filter((info) => info.end === pos);

/** 页边按“段”排槽位（输出 33）：文字块、表格的行、叶子块各是一段，别的容器（引用、列表、提示块、批注块、表格）不是。 */
const isTerritory = (node: PMNode): boolean => node.isTextblock || node.type.name === "tableRow" || (node.isBlock && node.isLeaf);

/**
 * 位置所在的那一段的起点（输出 33）：位置在文字里取最里面的文字块，在表格里取所在的行；位置在一个块之前（块批注的 `start`
 * 没有文字时、块菜单给的位置）就往里下降到这个块里的第一段。文档外的位置夹进文档。
 */
export function territoryAt(doc: PMNode, pos: number): number {
    const at = Math.max(0, Math.min(pos, doc.content.size));
    const after = at < doc.content.size ? doc.nodeAt(at) : null;
    if (after !== null && after.isBlock) {
        let node = after;
        let found = at;
        while (!isTerritory(node) && node.firstChild !== null) {
            node = node.firstChild;
            found += 1;
        }
        return found;
    }
    const $at = doc.resolve(at);
    let textblock = -1;
    for (let depth = $at.depth; depth >= 1; depth -= 1) {
        const node = $at.node(depth);
        if (node.type.name === "tableRow") return $at.before(depth);
        if (textblock < 0 && node.isTextblock) textblock = $at.before(depth);
    }
    return textblock >= 0 ? textblock : at;
}

/** 这条批注所在的段（起点位置）：按它第一截的起点，块批注按块里第一个文字处。 */
export const territoryOf = (doc: PMNode, info: CommentInfo): number => territoryAt(doc, info.start);

/** 这个节点里（含它自己）文档顺序最前的一段的起点；`at` 是节点之前的位置，里面没有段为 null。 */
function firstTerritoryIn(node: PMNode, at: number): number | null {
    if (isTerritory(node)) return at;
    let offset = at + 1;
    for (let index = 0; index < node.childCount; index += 1) {
        const child = node.child(index);
        const found = firstTerritoryIn(child, offset);
        if (found !== null) return found;
        offset += child.nodeSize;
    }
    return null;
}

/**
 * 文档顺序里下一段的起点，没有为 null。`pos` 是一段的起点（`territoryAt` 的结果）。从这一段的末尾沿深度往外找下一个兄弟再往里下降：
 * 代价与嵌套深度成正比，不随文档长度涨（页边每个槽位每次重排都要问一次）。
 */
export function nextTerritory(doc: PMNode, pos: number): number | null {
    const node = pos < doc.content.size ? doc.nodeAt(pos) : null;
    if (node === null) return null;
    const $end = doc.resolve(pos + node.nodeSize);
    for (let depth = $end.depth; depth >= 0; depth -= 1) {
        const parent = $end.node(depth);
        for (let index = $end.indexAfter(depth); index < parent.childCount; index += 1) {
            const found = firstTerritoryIn(parent.child(index), $end.posAtIndex(index, depth));
            if (found !== null) return found;
        }
    }
    return null;
}

/**
 * 按指纹找：序号处的批注指纹对得上就是它；对不上时（前面多了或少了几条）在整份文档里找指纹相同的，只有唯一一条才算；
 * 意见或开头文字变了、或有几条指纹相同，都找不到。
 */
export function findComment(doc: PMNode, ref: CommentRef): CommentInfo | null {
    return matchComment(listComments(doc), ref);
}

/** `findComment` 的规则用在已经排好的一份列表上（页边按它决定哪张卡片展开，两条指纹相同的批注不能一起展开）。 */
export function matchComment(list: ReadonlyArray<CommentInfo>, ref: CommentRef): CommentInfo | null {
    const same = (info: CommentInfo): boolean => info.body === ref.body && info.quote === ref.quote;
    const at = list[ref.index];
    if (at !== undefined && same(at)) return at;
    const matches = list.filter(same);
    return matches.length === 1 ? (matches[0] as CommentInfo) : null;
}

export const refOf = (info: CommentInfo): CommentRef => ({index: info.index, body: info.body, quote: info.quote});

/** 目标那一条在 `from`–`to` 这一段文字上的标记，及排在它后面的批注标记（先后要保持）。 */
function inTextNodes(doc: PMNode, info: CommentInfo, visit: (range: Range, target: Mark, later: Mark[]) => void): void {
    for (const segment of info.segments) {
        doc.nodesBetween(segment.from, segment.to, (node, pos) => {
            if (!node.isText) return true;
            const comments = node.marks.filter(isComment);
            const at = comments.findIndex((mark) => groupOf(mark) === info.group);
            if (at < 0) return false;
            visit({from: Math.max(pos, segment.from), to: Math.min(pos + node.nodeSize, segment.to)}, comments[at] as Mark, comments.slice(at + 1));
            return false;
        });
    }
}

/** 改意见：这条批注的各截同一步（输出 35）。找不到返回 false；意见没变不动文档，返回 true。 */
export function setCommentBody(editor: Editor, ref: CommentRef, body: string): boolean {
    const info = findComment(editor.state.doc, ref);
    return info?.body === body || patchComment(editor, ref, {body});
}

/** 标为已处理：批注和意见留在文件里，正文上不再画。找不到返回 false。 */
export const resolveComment = (editor: Editor, ref: CommentRef): boolean => patchComment(editor, ref, {done: true});

/** 单个事务里经 `resolveCommentInTransaction` 显式结算的批注，供未处理批注保命逻辑排除本次目标批注。 */
export interface ResolvedCommentsInTx {
    readonly groups: Set<string>;
    readonly blocks: Set<number>;
}

const resolvedByTx = new WeakMap<Transaction, ResolvedCommentsInTx>();

function recordResolved(tr: Transaction, info: CommentInfo): void {
    let entry = resolvedByTx.get(tr);
    if (entry === undefined) {
        entry = {groups: new Set(), blocks: new Set()};
        resolvedByTx.set(tr, entry);
    }
    if (info.block) entry.blocks.add((info.segments[0] as Range).from);
    else if (info.group !== null) entry.groups.add(info.group);
}

/** 取出本事务中已由 `resolveCommentInTransaction` 结算的批注集合。 */
export function resolvedCommentsInTransaction(tr: Transaction): ResolvedCommentsInTx {
    return resolvedByTx.get(tr) ?? {groups: new Set(), blocks: new Set()};
}

/** 判断 `before` 中的批注 `ref` 所标出的那几个字，是否与本次实际收下的改动范围 `ranges` 有交集。 */
export function commentTouchedByRanges(before: PMNode, ref: CommentRef, ranges: ReadonlyArray<Readonly<Range>>): boolean {
    if (ranges.length === 0) return false;
    const info = findComment(before, ref);
    if (info === null) return false;
    const targets: ReadonlyArray<Readonly<Range>> = info.block ? [{from: info.start, to: info.end}] : info.segments;
    for (const seg of targets) {
        for (const edit of ranges) {
            if (edit.from === edit.to) {
                // 纯插入：落在批注范围内部（含紧贴边界）才算改到了这条批注。
                if (edit.from >= seg.from && edit.from <= seg.to) return true;
            } else if (edit.from < seg.to && edit.to > seg.from) {
                return true;
            }
        }
    }
    return false;
}

/** 往 `[from, to]` 中所有允许 `comment` 且尚无同 `group` 标记的文字节点补加 `mark`，避免重复挂同一批注。 */
function addCommentMarkIfAbsent(tr: Transaction, from: number, to: number, mark: Mark, group: string): boolean {
    const commentType = tr.doc.type.schema.marks.comment;
    if (commentType === undefined || to <= from) return false;
    const clampedFrom = Math.max(0, Math.min(from, tr.doc.content.size));
    const clampedTo = Math.max(clampedFrom, Math.min(to, tr.doc.content.size));
    if (clampedTo <= clampedFrom) return false;
    const spans: Range[] = [];
    tr.doc.nodesBetween(clampedFrom, clampedTo, (node, pos, parent) => {
        if (!node.isText || parent === null || !parent.isTextblock || !parent.type.allowsMarkType(commentType)) return true;
        if (node.marks.some((existing) => isComment(existing) && groupOf(existing) === group)) return false;
        const start = Math.max(clampedFrom, pos);
        const end = Math.min(clampedTo, pos + node.nodeSize);
        if (end > start) spans.push({from: start, to: end});
        return false;
    });
    for (const span of spans) tr.addMark(span.from, span.to, mark);
    return spans.length > 0;
}

/** 在 `doc` 里找距离 `anchor` 最近的可挂 `comment` 标记的非空白文字片段（整段删空时保住未处理批注用）。 */
function nearestCommentSpan(doc: PMNode, anchor: number): Range | null {
    const commentType = doc.type.schema.marks.comment;
    if (commentType === undefined) return null;
    const clamped = Math.max(0, Math.min(anchor, doc.content.size));
    const picked: {best: {readonly dist: number; readonly range: Range} | null} = {best: null};
    const MAX_CHARS = 6;

    doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        if (node.type.spec.code === true || !node.type.allowsMarkType(commentType)) return false;
        const blockStart = pos + 1;
        const blockEnd = pos + node.nodeSize - 1;
        if (blockEnd <= blockStart) return false;
        // 只挑带实际文字节点、非纯空白的块
        const text = node.textBetween(0, node.content.size, "", "\uFFFC");
        if (text.replace(/\uFFFC/gu, "").trim() === "") return false;

        // 在当前文本块中找具体文字节点上的非空白字符区间
        const textSpans: Array<{readonly from: number; readonly to: number; readonly text: string}> = [];
        node.forEach((child, offset) => {
            if (!child.isText || (child.text ?? "") === "") return;
            textSpans.push({from: blockStart + offset, to: blockStart + offset + child.nodeSize, text: child.text ?? ""});
        });
        if (textSpans.length === 0) return false;

        let candidate: Range | null = null;
        let dist = 0;
        if (clamped >= blockStart && clamped <= blockEnd) {
            dist = 0;
            // 在块内：优先紧贴 anchor 之后，否则紧贴 anchor 之前
            const after = textSpans.find((s) => s.to > clamped && s.text.slice(Math.max(0, clamped - s.from)).trim() !== "");
            if (after !== undefined) {
                let start = Math.max(clamped, after.from);
                while (start < after.to && /\s/u.test(after.text[start - after.from]!)) start += 1;
                const end = Math.min(after.to, start + MAX_CHARS);
                if (end > start) candidate = {from: start, to: end};
            }
            if (candidate === null) {
                for (let i = textSpans.length - 1; i >= 0; i -= 1) {
                    const s = textSpans[i]!;
                    if (s.from >= clamped) continue;
                    let end = Math.min(clamped, s.to);
                    while (end > s.from && /\s/u.test(s.text[end - 1 - s.from]!)) end -= 1;
                    const start = Math.max(s.from, end - MAX_CHARS);
                    if (end > start) {
                        candidate = {from: start, to: end};
                        break;
                    }
                }
            }
        } else if (blockEnd < clamped) {
            dist = clamped - blockEnd;
            for (let i = textSpans.length - 1; i >= 0; i -= 1) {
                const s = textSpans[i]!;
                let end = s.to;
                while (end > s.from && /\s/u.test(s.text[end - 1 - s.from]!)) end -= 1;
                const start = Math.max(s.from, end - MAX_CHARS);
                if (end > start) {
                    candidate = {from: start, to: end};
                    break;
                }
            }
        } else {
            dist = blockStart - clamped;
            for (const s of textSpans) {
                let start = s.from;
                while (start < s.to && /\s/u.test(s.text[start - s.from]!)) start += 1;
                const end = Math.min(s.to, start + MAX_CHARS);
                if (end > start) {
                    candidate = {from: start, to: end};
                    break;
                }
            }
        }

        if (candidate !== null && (picked.best === null || dist < picked.best.dist)) {
            picked.best = {dist, range: candidate};
        }
        return false;
    });

    return picked.best?.range ?? null;
}

/** 收集 `doc` 中某个行内批注 `group` 当前覆盖的所有文字节点区间与合并文本。 */
function commentSpansInDoc(doc: PMNode, group: string): {readonly spans: Range[]; readonly text: string} {
    const spans: Range[] = [];
    let text = "";
    doc.descendants((node, pos) => {
        if (!node.isText) return true;
        if (node.marks.some((mark) => isComment(mark) && mark.attrs.done !== true && groupOf(mark) === group)) {
            spans.push({from: pos, to: pos + node.nodeSize});
            text += node.text ?? "";
        }
        return false;
    });
    return {spans, text};
}

export type PreserveCommentsResult =
    | {readonly ok: true}
    | {readonly ok: false; readonly reason: "comment-unplaceable"; readonly body: string};

/**
 * 守护 `before` 中除 `resolved` 之外的所有未处理批注：任何一次收下都不允许把未处理的批注吃掉或缩水到残缺。
 *
 * - 未受改动波及且原文完好的批注不动；
 * - 重叠/嵌套/被改写覆盖导致消失或缩水的，带着原意见补挂到经 `mapping` 映过去的新字上；
 * - 整段删掉导致映过去无字可挂时，挂到距离最近的可标文字上；
 * - 全篇改完无任何可标文字可挂时返回 `{ok: false, reason: "comment-unplaceable"}`，由调用方拒绝本次收下。
 */
export function preserveUnresolvedCommentsInTransaction(
    tr: Transaction,
    before: PMNode,
    mapping: Transaction["mapping"],
    resolved: ResolvedCommentsInTx = {groups: new Set(), blocks: new Set()},
): PreserveCommentsResult {
    const commentType = tr.doc.type.schema.marks.comment;
    if (commentType === undefined) return {ok: true};

    for (const peer of listComments(before)) {
        if (peer.block) {
            const at = (peer.segments[0] as Range).from;
            if (resolved.blocks.has(at)) continue;
            const mapped = mapping.mapResult(at, 1);
            const node = !mapped.deleted && mapped.pos < tr.doc.content.size ? tr.doc.nodeAt(mapped.pos) : null;
            if (node !== null && node.type.name === "commentBlock" && node.attrs.done !== true) {
                const inside = node.textBetween(0, node.content.size, "", "\uFFFC").replace(/\uFFFC/gu, "").trim();
                if (inside !== "") continue;
            }
            // 未处理的块批注被删掉或掏空：带着原意见转为行内批注，优先挂在映过去的新字上，否则挂到最近文字。
            const fallbackMark = commentType.create({id: null, body: peer.body, at: peer.at, done: false, key: newCommentKey()});
            const fallbackGroup = groupOf(fallbackMark);
            const mappedFrom = mapping.map(peer.start, -1);
            const mappedTo = mapping.map(peer.end, 1);
            let placed = false;
            if (mappedTo > mappedFrom && tr.doc.textBetween(mappedFrom, mappedTo, "", "\uFFFC").replace(/\uFFFC/gu, "").trim() !== "") {
                placed = addCommentMarkIfAbsent(tr, mappedFrom, mappedTo, fallbackMark, fallbackGroup);
            }
            if (!placed) {
                const nearest = nearestCommentSpan(tr.doc, mappedFrom);
                if (nearest === null) return {ok: false, reason: "comment-unplaceable", body: peer.body};
                addCommentMarkIfAbsent(tr, nearest.from, nearest.to, fallbackMark, fallbackGroup);
            }
            continue;
        }

        if (peer.group === null || resolved.groups.has(peer.group)) continue;
        // 取出原批注在 `before` 中的 Mark 实例与原文本
        let original: Mark | null = null;
        let origText = "";
        inTextNodes(before, peer, (range, target) => {
            original ??= target;
            origText += before.textBetween(range.from, range.to, "", "");
        });
        if (original === null) continue;

        const now = commentSpansInDoc(tr.doc, peer.group);
        // 映射范围：检查原批注范围对应到新文档的区间
        const mappedRanges = peer.segments
            .map((seg) => ({from: mapping.map(seg.from, -1), to: mapping.map(seg.to, 1)}))
            .filter((r) => r.to > r.from);
        const mappedHasText = mappedRanges.some((r) => tr.doc.textBetween(r.from, r.to, "", "\uFFFC").replace(/\uFFFC/gu, "").trim() !== "");

        // 情况 1：原文完好无损（未被改到）
        if (now.spans.length > 0 && now.text === origText && now.text.trim() !== "") continue;

        // 情况 2：消失了，或部分被改掉导致缩水/新字没继承批注 -> 先往映射的新字区间补挂
        if (mappedHasText) {
            for (const range of mappedRanges) {
                addCommentMarkIfAbsent(tr, range.from, range.to, original, peer.group);
            }
        }

        // 复查挂完之后是否有非空白文字承接这条未处理批注
        const afterCheck = commentSpansInDoc(tr.doc, peer.group);
        if (afterCheck.text.trim() !== "") continue;

        // 情况 3：原范围整段删空（映过去无字或仅空白）-> 清理残留空壳标记，挂到最近的非空白字上
        for (const span of afterCheck.spans) tr.removeMark(span.from, span.to, original);
        const nearest = nearestCommentSpan(tr.doc, mapping.map(peer.start, -1));
        if (nearest === null) return {ok: false, reason: "comment-unplaceable", body: peer.body};
        addCommentMarkIfAbsent(tr, nearest.from, nearest.to, original, peer.group);
    }

    return {ok: true};
}

/**
 * 在已有事务 `tr` 里把 `before` 文档中的批注 `ref` 标为已处理（`done: true`），不另派事务，供 `applyInlineDraft` 在同一个撤销步里一并结算。
 *
 * - 批注的标记或块仍在 `tr.doc` 里时，只改这一条的 `done` 并保持与重叠批注的先后（正向逆序移除、正序加回，撤销后标记顺序也逐字节一致）。
 * - 批注所在的字整段被换掉（`tr.doc` 里已经没有这一条的标记）时，把原批注带着意见与 `done: true` 挂到 `mapping` 映过去的新字上；
 *   改完一个字都不剩（整段删掉）时不挂，批注随字一起走，撤销时一起回来。
 * - 相邻或重叠的别的批注不动；找不到原批注返回 false。
 */
export function resolveCommentInTransaction(tr: Transaction, before: PMNode, ref: CommentRef, mapping: Transaction["mapping"]): boolean {
    const info = findComment(before, ref);
    if (info === null) return false;
    recordResolved(tr, info);
    if (info.block) {
        const at = (info.segments[0] as Range).from;
        const result = mapping.mapResult(at, 1);
        if (result.deleted) return false;
        const node = tr.doc.nodeAt(result.pos);
        if (node === null || node.type.name !== "commentBlock") return false;
        tr.setNodeMarkup(result.pos, undefined, {...node.attrs, done: true});
        return true;
    }
    const found: {mark: Mark | null} = {mark: null};
    inTextNodes(before, info, (_range, target) => {
        found.mark ??= target;
    });
    const original = found.mark;
    if (original === null) return false;
    const surviving: Array<{readonly from: number; readonly to: number; readonly targets: Mark[]; readonly later: Mark[]}> = [];
    tr.doc.descendants((node, pos) => {
        if (!node.isText) return true;
        const comments = node.marks.filter(isComment);
        const firstAt = comments.findIndex((mark) => groupOf(mark) === info.group);
        if (firstAt < 0) return false;
        const targets = comments.filter((mark) => groupOf(mark) === info.group);
        const later = comments.slice(firstAt + 1).filter((mark) => groupOf(mark) !== info.group);
        surviving.push({from: pos, to: pos + node.nodeSize, targets, later});
        return false;
    });
    if (surviving.length > 0) {
        for (const {from, to, targets, later} of surviving) {
            // 先逆序移除排在后面的批注、再移除目标，最后按原先后加回：这样撤销（逆序回放）时 `addMark` 顺序与原来完全一致。
            for (const mark of [...later].reverse()) tr.removeMark(from, to, mark);
            for (const mark of [...targets].reverse()) tr.removeMark(from, to, mark);
            tr.addMark(from, to, (targets[0] as Mark).type.create({...(targets[0] as Mark).attrs, done: true}));
            for (const mark of later) tr.addMark(from, to, mark);
        }
        return true;
    }
    const commentType = tr.doc.type.schema.marks.comment;
    if (commentType === undefined) return false;
    const resolved = original.type.create({...original.attrs, done: true});
    let attached = false;
    for (const segment of info.segments) {
        const from = mapping.map(segment.from, -1);
        const to = mapping.map(segment.to, 1);
        if (to <= from) continue;
        if (addCommentMarkIfAbsent(tr, from, to, resolved, info.group!)) attached = true;
    }
    return attached;
}

function patchComment(editor: Editor, ref: CommentRef, patch: {readonly body?: string; readonly done?: boolean}): boolean {
    const {state} = editor;
    const info = findComment(state.doc, ref);
    if (info === null) return false;
    const tr = state.tr;
    if (info.block) {
        const at = (info.segments[0] as Range).from;
        const node = state.doc.nodeAt(at);
        if (node === null) return false;
        tr.setNodeMarkup(at, undefined, {...node.attrs, ...patch});
    } else {
        inTextNodes(state.doc, info, (range, target, later) => {
            // 先逆序去掉排在后面的、再去掉目标，最后按原先后加回：正向与撤销后标记集合顺序都保持不变。
            for (const mark of [...later].reverse()) tr.removeMark(range.from, range.to, mark);
            tr.removeMark(range.from, range.to, target);
            tr.addMark(range.from, range.to, target.type.create({...target.attrs, ...patch}));
            for (const mark of later) tr.addMark(range.from, range.to, mark);
        });
    }
    editor.view.dispatch(tr);
    return true;
}

/** 去掉这一条批注（输出 34）：标记（块批注是容器）去掉，文字留着。块批注里的内容放不回它所在的位置时不动，返回 false。 */
export function removeComment(editor: Editor, ref: CommentRef): boolean {
    const {state} = editor;
    const info = findComment(state.doc, ref);
    if (info === null) return false;
    const tr = state.tr;
    if (info.block) {
        const at = (info.segments[0] as Range).from;
        const node = state.doc.nodeAt(at);
        if (node === null) return false;
        const $at = state.doc.resolve(at);
        if (!$at.parent.canReplace($at.index(), $at.index() + 1, node.content)) return false;
        // 优先用 `tr.lift` 只解开 `commentBlock` 壳：内部文字不整体替换，光标、装饰与行内草稿位置都按 -1 精确映射，
        // 既不误触发行内草稿的“正文被改”拦截，又让上层会话感知到块批注已被删除并走作废可找回提示。
        const inner = node.childCount > 0 ? state.doc.resolve(at + 1).blockRange(state.doc.resolve(at + node.nodeSize - 1)) : null;
        if (inner !== null && inner.parent === node && inner.depth === $at.depth + 1) {
            tr.lift(inner, $at.depth);
        } else {
            tr.replaceWith(at, at + node.nodeSize, node.content);
        }
        // 整个容器换成它的内容，容器的开标记没有了，里面的位置各减 1，后面的各减 2（输出 34：删后光标留在原处）。
        const {anchor, head} = state.selection;
        const end = at + node.nodeSize;
        const shift = (pos: number): number => (pos <= at ? pos : pos < end ? pos - 1 : pos - 2);
        if (state.selection instanceof TextSelection) tr.setSelection(TextSelection.create(tr.doc, shift(anchor), shift(head)));
    } else {
        inTextNodes(state.doc, info, (range, target) => {
            tr.removeMark(range.from, range.to, target);
        });
    }
    editor.view.dispatch(tr);
    return true;
}

/** 把这一块包进批注块要的范围与包装；位置上没有块、批注块放不进它的父级时为 null。 */
function wrapBlock(doc: PMNode, pos: number, body: string, at: string | null = null): {readonly range: NodeRange; readonly wrapping: NonNullable<ReturnType<typeof findWrapping>>} | null {
    // 位置可能是卡片显示之后文档变短之前记下的：`nodeAt` 对文档外的位置抛错。
    const node = pos > doc.content.size ? null : doc.nodeAt(pos);
    const type = doc.type.schema.nodes.commentBlock;
    if (node === null || !node.isBlock || type === undefined) return null;
    const range = doc.resolve(pos).blockRange(doc.resolve(pos + node.nodeSize));
    const wrapping = range === null ? null : findWrapping(range, type, {body, id: null, at});
    return range === null || wrapping === null ? null : {range, wrapping};
}

/**
 * 这一块能不能包进块批注（输出 28：块菜单给代码块、引用、表格、分割线等整块加批注）。按位置，不看选区：表格的节点选区会被表格插件
 * 换成单元格选区，靠选区做不稳。
 */
export const canCommentBlockAt = (doc: PMNode, pos: number): boolean => wrapBlock(doc, pos, "") !== null;

/** 把这一块整个包进一条块批注（输出 28）。包不进去或意见为空返回 false，文档不变。 */
export function addBlockComment(editor: Editor, pos: number, body: string, at: string | null = null): boolean {
    const found = body === "" ? null : wrapBlock(editor.state.doc, pos, body, at);
    if (found === null) return false;
    editor.view.dispatch(editor.state.tr.wrap(found.range, found.wrapping));
    return true;
}

/** 光标放到这条批注的开头并滚进视野（输出 31）；不聚焦，焦点归宿主管。 */
export function gotoComment(editor: Editor, ref: CommentRef): boolean {
    const {state} = editor;
    const info = findComment(state.doc, ref);
    if (info === null) return false;
    editor.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, info.start)).scrollIntoView());
    return true;
}

/** 正在显示卡片的那条批注在正文里的标出（输出 32）。 */
export const SHOWN_COMMENT_CLASS = "nb-comment-current";

type Shown = {readonly ranges: ReadonlyArray<{readonly from: number; readonly to: number; readonly block: boolean}>} | "clear";

const shownCommentKey = new PluginKey<DecorationSet>("markdownShownComment");

/**
 * 用装饰标出来，不改标记属性：装饰不进撤销历史、不写进文件，随编辑映射；换文档时编辑器状态整个重建，插件状态回到空
 * （宿主在存状态之前也清一次，同 `held-selection.ts`）。
 */
export const MarkdownShownComment = Extension.create({
    name: "markdownShownComment",
    addProseMirrorPlugins() {
        return [new Plugin<DecorationSet>({
            key: shownCommentKey,
            state: {
                init: () => DecorationSet.empty,
                apply(tr, shown) {
                    const next = tr.getMeta(shownCommentKey) as Shown | undefined;
                    if (next === "clear") return DecorationSet.empty;
                    if (next !== undefined) {
                        return DecorationSet.create(tr.doc, next.ranges.map(({from, to, block}) => (block ? Decoration.node(from, to, {class: SHOWN_COMMENT_CLASS}) : Decoration.inline(from, to, {class: SHOWN_COMMENT_CLASS}))));
                    }
                    return shown.map(tr.mapping, tr.doc);
                },
            },
            props: {decorations: (state) => shownCommentKey.getState(state)},
        })];
    },
});

/** 标出这一条；`null` 或找不到时撤掉。已经是空的时什么都不做。 */
export function markShownComment(editor: Editor, ref: CommentRef | null): boolean {
    const info = ref === null ? null : findComment(editor.state.doc, ref);
    if (info === null) {
        if (shownCommentKey.getState(editor.state) !== DecorationSet.empty) editor.view.dispatch(editor.state.tr.setMeta(shownCommentKey, "clear" satisfies Shown).setMeta("addToHistory", false));
        return false;
    }
    const ranges = info.segments.map((segment) => ({from: segment.from, to: segment.to, block: info.block}));
    editor.view.dispatch(editor.state.tr.setMeta(shownCommentKey, {ranges} satisfies Shown).setMeta("addToHistory", false));
    return true;
}

const markerKey = new PluginKey<DecorationSet>("markdownCommentMarkers");

/** 小符号的 DOM：点击由宿主在滚动容器上按 `data-comment-marker` 接，这里只管长什么样。条数大于 1 才带 `data-count`。 */
function markerElement(count: number, label: string): HTMLElement {
    const element = document.createElement("span");
    element.className = "nb-comment-marker";
    element.contentEditable = "false";
    element.setAttribute("data-comment-marker", "");
    if (count > 1) element.setAttribute("data-count", String(count));
    // 只有指针能点它（键盘走 Ctrl+Alt+M 与页边）：不写 `button`，免得声明了按钮语义却按不了。
    element.setAttribute("role", "img");
    element.setAttribute("aria-label", label);
    element.title = label;
    return element;
}

function markersOf(doc: PMNode, label: string): DecorationSet {
    const counts = new Map<number, number>();
    for (const info of listComments(doc)) counts.set(info.end, (counts.get(info.end) ?? 0) + 1);
    return DecorationSet.create(doc, [...counts].map(([pos, count]) => Decoration.widget(pos, () => markerElement(count, label), {
        // `side: 1`：光标在这个位置时在符号之前，末尾打的字不会落到符号后面；`marks: []`：画在批注标记之外，符号不带波浪线。
        side: 1,
        marks: [],
        // 按条数认，位置变了（前面打了字）沿用同一个 DOM，不随输入重建。
        key: `comment-marker-${count}`,
        // 符号上的事件由宿主处理：ProseMirror 不据此移动光标或选区。
        stopEvent: () => true,
        ignoreSelection: true,
    })));
}

/**
 * 批注末尾的小符号（docs/specs/workbench/markdown-editing.md 输出 38）：每条批注的末尾（块批注是块里最后一个文字之后）一个挂件，同一处结束的
 * 几条合成一个并带条数。只是显示：用装饰画，不进文档、撤销历史与剪贴板；页边画出来时由宿主用样式隐藏。`label` 是符号的可访问名称，宿主按显示语言
 * 给（本包不认识翻译）。
 */
export const MarkdownCommentMarkers = Extension.create<{label: string}>({
    name: "markdownCommentMarkers",
    addOptions: () => ({label: ""}),
    addProseMirrorPlugins() {
        const {label} = this.options;
        return [new Plugin<DecorationSet>({
            key: markerKey,
            state: {
                init: (_config, state) => markersOf(state.doc, label),
                apply: (tr, markers) => (tr.docChanged ? markersOf(tr.doc, label) : markers),
            },
            props: {decorations: (state) => markerKey.getState(state)},
        })];
    },
});
