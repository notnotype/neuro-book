/**
 * 正文里的 AI 改稿（docs/specs/workbench/inline-ai.md 输出 3 到 9）：从选区或光标处开一份草稿，收下时才一次写进文档。没收下之前文档
 * 一个字都不变，停手的写出、自动保存与撤销历史都看不到它。
 *
 * - **改写的稿以装饰画在正文原处**：新写的字画在被换掉的字前面。稿边来边画时还不知道哪些字会被换掉，新字先插在那里，等稿回到原文上，后面
 *   的旧字原地划掉，两者都不挪位。每处改动的元素带 `data-draft-hunk`，点了改取舍由宿主经 `decideInlineDraft` 做。
 * - **写新稿时正文里只有一条竖线**，稿由宿主在自己的浮层里画，要画的是 `inlineDraft()` 给的 `lines`。
 * - **一份草稿的三步**：`prompt`（还没有稿，宿主在写要求）、`streaming`（稿正在来）、`review`（逐字对照，几处改动各自能收能拒）。
 * - **草稿盖着的原文改不了**：用户的输入落在上面时整个事务被拒（`filterTransaction`），否则对照会对不上。程序换的内容（重载、
 *   写回回填，`addToHistory: false`）与撤销不拦：拦了文档就与磁盘、历史脱节；它们动到这段原文时草稿作废，宿主从
 *   `inlineDraft()` 变成 null 知道。
 * - **收下是撤销历史里单独的一步**：写入的事务前后各封一次组（`closeHistory`），之前之后的打字都不并进来，Ctrl+Z 一步整个退回。
 *   改写时退淡的字慢慢回到正文的墨色，写新稿时新写的那几段由淡到浓（`ACCEPTED_CLASS`，时长在样式里），放完就撤掉装饰。
 */

import {Extension} from "@tiptap/core";
import type {Editor} from "@tiptap/core";
import {closeHistory} from "@tiptap/pm/history";
import {Fragment} from "@tiptap/pm/model";
import type {Node as PMNode} from "@tiptap/pm/model";
import {Plugin, PluginKey, TextSelection} from "@tiptap/pm/state";
import type {EditorState, Transaction} from "@tiptap/pm/state";
import {Decoration, DecorationSet} from "@tiptap/pm/view";

import {cutDraft, followDraft} from "./draft-follow";
import {draftHunks} from "./draft-hunks";
import type {DraftEdit, DraftHunk, DraftParagraph} from "./draft-hunks";
import {draftLines, EMPHASIS, joinText, plainText, readDraft, sliceText, STRONG} from "./draft-voice";
import type {DraftText} from "./draft-voice";
import {DRAFT_ATOM, inlineNodes, marksFor, styleDraft, stylesIn, writeDraft} from "./draft-write";
import {HELD_SELECTION_CLASS, heldCaret} from "./held-selection";
import {inProse, PROSE_INDENT_CLASS} from "./prose-indent";

export {DRAFT_ATOM};

/** 稿画在正文里的时候，盖着的几段：样式把它们退淡，新字才认得出来。 */
const DRAFT_BLOCK_CLASS = "nb-inline-draft-block";
/** 刚收下、正由淡转浓的字；动画的名字与它相同，在 `display/markdown.css`。 */
const ACCEPTED_CLASS = "nb-inline-draft-accepted";

/** 草稿改的是哪里：选中的一段原文，或在光标所在的段落后面写新的（所在段落是空的就写在那里）。 */
export type InlineDraftKind = "rewrite" | "insert";

/** 一截连着的字。`emphasis` 是心声（中文的强调是楷体），`strong` 是加粗；行内的原子节点（图片、表情）是一个 `DRAFT_ATOM`。 */
export interface InlineDraftPart {
    readonly text: string;
    readonly emphasis: boolean;
    readonly strong?: boolean;
}

/** 一处改动的两种提示：留着时点了会怎样、不留时点了会怎样。画在正文里的稿用它当说明与读屏名称。 */
export interface InlineDraftLabels {
    readonly keepOriginal: string;
    readonly takeChange: string;
}

export interface InlineDraftView {
    readonly kind: InlineDraftKind;
    readonly phase: "prompt" | "streaming" | "review";
    readonly text: string;
    /** 改写盖着的范围；写新稿时两者相同，是光标的位置。宿主的浮层贴着它。 */
    readonly from: number;
    readonly to: number;
    /** 对照里的几处改动；写新稿时没有。 */
    readonly hunks: ReadonlyArray<{readonly id: number; readonly accepted: boolean}>;
    /** 写新稿时要画的稿，一段一项；改写的稿画在正文里，这里为空。 */
    readonly lines: ReadonlyArray<readonly InlineDraftPart[]>;
    /** 只看新稿：划掉的字藏着，取舍不变。 */
    readonly plain: boolean;
    /** 写新稿时，这几段收下以后算不算正文（`prose-indent.ts`）：宿主据此给稿里的段落同样的首行缩进。改写恒为 false，它只是段落里的一截。 */
    readonly prose: boolean;
}

/** 交给模型的上下文：要改的原文（段之间一个换行；写新稿时为空）与它前后的正文。 */
export interface InlineDraftSource {
    readonly selection: string;
    readonly before: string;
    readonly after: string;
}

interface Segment {
    /** 段落（文本块）节点的位置。 */
    readonly block: number;
    readonly from: number;
    readonly to: number;
    readonly text: string;
}

interface DraftState {
    readonly kind: InlineDraftKind;
    /** `rewrite` 是选中的范围；`insert` 时两者相同，是光标所在文本块里的位置。 */
    readonly from: number;
    readonly to: number;
    /** 打开时的原文，用来认出这段原文被动过。 */
    readonly original: string;
    readonly phase: InlineDraftView["phase"];
    readonly text: string;
    readonly hunks: readonly DraftHunk[];
    readonly rejected: ReadonlySet<number>;
    /** 改写的稿正在来：写到了原文的第几个字；`fresh` 是正在写原文里没有的字，竖线跟在那几个新字后面。 */
    readonly caret: {readonly at: number; readonly fresh: boolean} | null;
    readonly plain: boolean;
    /** 稿停在半截。 */
    readonly cut: boolean;
    readonly labels: InlineDraftLabels;
    /** 作者往盖着的原文里打字、被拦下时调一次。 */
    readonly onBlocked: () => void;
}

interface PluginValue {
    readonly draft: DraftState | null;
    readonly decorations: DecorationSet;
}

type Meta =
    | {readonly type: "open"; readonly draft: DraftState}
    | {readonly type: "update"; readonly draft: Partial<DraftState>}
    | {readonly type: "toggle"; readonly hunk: number; readonly accepted: boolean}
    /** 收掉草稿；收下时带上刚写进去的几截（事务之后的位置）。 */
    | {readonly type: "close"; readonly accepted?: ReadonlyArray<{readonly from: number; readonly to: number}>};

const inlineDraftKey = new PluginKey<PluginValue>("markdownInlineDraft");
const EMPTY: PluginValue = {draft: null, decorations: DecorationSet.empty};

// ── 原文 ──

/** 一个文本块的文字，每个位置恰好一个字符：文字节点照写，别的节点按它占的长度写占位符。 */
function blockText(block: PMNode): string {
    let text = "";
    block.forEach((child) => {
        text += child.isText ? child.text! : DRAFT_ATOM.repeat(child.nodeSize);
    });
    return text;
}

function segmentsOf(doc: PMNode, from: number, to: number): Segment[] {
    const segments: Segment[] = [];
    doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isTextblock) return true;
        const start = pos + 1;
        const segment = {block: pos, from: Math.max(from, start), to: Math.min(to, start + node.content.size)};
        if (segment.to > segment.from) segments.push({...segment, text: blockText(node).slice(segment.from - start, segment.to - start)});
        return false;
    });
    return segments;
}

const textOf = (segments: readonly Segment[]): string => segments.map((segment) => segment.text).join("\n");

/** 光标所在的文本块；不在文本块里为 null。 */
function textblockAt(doc: PMNode, pos: number): {readonly node: PMNode; readonly pos: number; readonly end: number} | null {
    const $pos = doc.resolve(pos);
    return $pos.parent.isTextblock ? {node: $pos.parent, pos: $pos.before(), end: $pos.after()} : null;
}

// ── 稿 ──

/** 同一种写法的字连成一截。 */
function partsOf({text, styles}: {readonly text: string; readonly styles?: readonly number[]}): InlineDraftPart[] {
    const parts: InlineDraftPart[] = [];
    for (let from = 0, to = 0; from < text.length; from = to) {
        const style = styles?.[from] ?? 0;
        while (to < text.length && (styles?.[to] ?? 0) === style) to += 1;
        parts.push({text: text.slice(from, to), emphasis: (style & EMPHASIS) !== 0, strong: (style & STRONG) !== 0});
    }
    return parts;
}
/** 读好的稿：改写时认得出作者自己的星号。 */
const read = (draft: DraftState): DraftText => readDraft(draft.text, {original: draft.kind === "rewrite" ? draft.original : "", writing: draft.phase === "streaming" || draft.cut});

const linesOf = (draft: DraftState): ReadonlyArray<readonly InlineDraftPart[]> => (draft.kind === "rewrite" || draft.phase === "prompt" ? [] : draftLines(read(draft)).map(partsOf));

// ── 装饰 ──

const CARET_CLASS = "nb-inline-draft-caret";
/** 稿的末尾这几个字由淡到实，像墨刚落下。 */
const FRESH_INK = 3;

function caretElement(): HTMLElement {
    const element = document.createElement("span");
    element.className = CARET_CLASS;
    element.setAttribute("aria-hidden", "true");
    return element;
}
/** 稿里拆开一段的地方：一个折行的小记号，后面的字另起一段（段距与缩进在样式里）。 */
function breakElements(): Node[] {
    return ["return", "break", "indent"].map((name) => {
        const element = document.createElement("span");
        element.className = `nb-inline-draft-${name}`;
        element.setAttribute("aria-hidden", "true");
        return element;
    });
}
function inkOf(parts: readonly InlineDraftPart[], writing: boolean): Node[] {
    return parts.flatMap((part, index) => {
        const nodes: Node[] = [];
        const fresh = writing && index === parts.length - 1 ? [...part.text].slice(-FRESH_INK).filter((char) => char !== "\n") : [];
        const settled = part.text.slice(0, part.text.length - fresh.join("").length);
        settled.split("\n").forEach((line, at) => nodes.push(...(at === 0 ? [] : breakElements()), document.createTextNode(line)));
        fresh.forEach((char, at) => {
            const ink = document.createElement("span");
            ink.className = "nb-inline-draft-fresh";
            ink.dataset.age = String(fresh.length - at);
            ink.textContent = char;
            nodes.push(ink);
        });
        return [[part.emphasis, "em"], [part.strong, "strong"]].reduce<Node[]>((inner, [on, tag]) => {
            if (on !== true) return inner;
            const voice = document.createElement(tag as string);
            voice.append(...inner);
            return [voice];
        }, nodes);
    });
}
interface HunkMark {
    readonly hunk: number;
    readonly accepted: boolean;
    /** 键盘与读屏停在这里：一处改动断成几截时只有头一截。 */
    readonly head: boolean;
}
/** `about`：只删不加的一处没有新字，读屏报删掉的是什么。 */
function addedElement(mark: HunkMark, parts: readonly InlineDraftPart[], draft: DraftState, writing: boolean, about = ""): HTMLElement {
    const element = document.createElement("ins");
    element.className = "nb-inline-draft-added";
    element.dataset.draftHunk = String(mark.hunk);
    element.dataset.accepted = String(mark.accepted);
    if (draft.plain) element.dataset.plain = "";
    if (draft.phase === "review") {
        const label = mark.accepted ? draft.labels.keepOriginal : draft.labels.takeChange;
        element.title = label;
        if (mark.head) {
            element.setAttribute("role", "checkbox");
            element.setAttribute("aria-checked", String(mark.accepted));
            element.setAttribute("aria-label", `${parts.map((part) => part.text).join("") || about} ${label}`);
            element.tabIndex = 0;
        }
    }
    element.append(...inkOf(parts, writing), ...(writing ? [caretElement()] : []));
    return element;
}

/** 原文第 `offset` 个字（段与段之间算一个换行）在文档里的位置。 */
function positionAt(segments: readonly Segment[], offset: number): number {
    let rest = offset;
    for (const segment of segments) {
        if (rest <= segment.text.length) return segment.from + rest;
        rest -= segment.text.length + 1;
    }
    return segments.at(-1)!.to;
}

/** 一处段内的改动在文档里从哪到哪，换掉的是哪几截字。 */
function placeOf(segments: readonly Segment[], {segment, from, toSegment = segment, to}: DraftEdit): {readonly from: number; readonly to: number; readonly old: ReadonlyArray<{readonly from: number; readonly text: string}>} {
    const old = segments.slice(segment, toSegment + 1).map((item, index) => {
        const start = index === 0 ? from : 0;
        return {from: item.from + start, text: item.text.slice(start, segment + index === toSegment ? to : undefined)};
    });
    return {from: segments[segment]!.from + from, to: segments[toSegment]!.from + to, old};
}

const heldOver = (segments: readonly Segment[], from: number): Decoration[] =>
    segments.filter((segment) => segment.to > from).map((segment) => Decoration.inline(Math.max(segment.from, from), segment.to, {class: HELD_SELECTION_CLASS}));

/** 改写的稿在正文里的样子。没走到的原文还亮着，走过去就暗下来：看得出写到哪了。 */
function rewriteDecorations(doc: PMNode, draft: DraftState, segments: readonly Segment[]): Decoration[] {
    const out: Decoration[] = [];
    const caretAt = draft.caret === null ? null : positionAt(segments, draft.caret.at);
    /** 竖线已经跟在新写的字后面，不用再单独画。 */
    let trailing = false;
    const last = draft.caret?.fresh === true ? draft.hunks.at(-1) : undefined;
    const headed = new Set<number>();
    const markOf = (hunk: number): HunkMark => {
        const head = !headed.has(hunk);
        headed.add(hunk);
        return {hunk, accepted: !draft.rejected.has(hunk), head};
    };
    /** 换掉的字：换上的那一截已经给读屏与键盘用，这里只画。 */
    const attributes = (hunk: number): Record<string, string> => {
        const accepted = !draft.rejected.has(hunk);
        return {"data-draft-hunk": String(hunk), "data-accepted": String(accepted), ...(draft.plain ? {"data-plain": ""} : {}), ...(draft.phase === "review" ? {title: accepted ? draft.labels.keepOriginal : draft.labels.takeChange} : {})};
    };
    const removed = (from: number, to: number, hunk: number): void => {
        if (to > from) out.push(Decoration.inline(from, to, {nodeName: "del", class: "nb-inline-draft-removed", ...attributes(hunk)}));
    };
    /** 两段并成一段：前一段末尾一个划掉的折行记号。只看新稿时两段接着排，就是收下以后的样子。 */
    const joined = (edit: DraftEdit, hunk: number): void => {
        const given = attributes(hunk);
        out.push(Decoration.widget(segments[edit.segment]!.to, () => {
            const element = document.createElement("del");
            element.className = "nb-inline-draft-removed";
            for (const [name, value] of Object.entries(given)) element.setAttribute(name, value);
            element.append(breakElements()[0]!);
            return element;
        }, {side: 1, ignoreSelection: true, stopEvent: () => true, key: `join:${Object.values(given).join(":")}`}));
        if (!draft.plain || draft.rejected.has(hunk)) return;
        for (const segment of segments.slice(edit.segment, edit.toSegment! + 1)) out.push(Decoration.node(segment.block, segment.block + doc.nodeAt(segment.block)!.nodeSize, {class: "nb-inline-draft-joined"}));
    };
    const plain = draft.plain ? "plain" : "";
    if (!draft.plain) for (const {block} of segments) out.push(Decoration.node(block, block + doc.nodeAt(block)!.nodeSize, {class: DRAFT_BLOCK_CLASS}));
    for (const hunk of draft.hunks) {
        for (const edit of hunk.edits) {
            const {from, to, old} = placeOf(segments, edit);
            const mark = markOf(hunk.id);
            if (edit.insert !== "" || mark.head) {
                // 前面刚换过的字离得近时并成一处，新字接在那一处里：认它的末尾，不认开头。
                const live = hunk === last && hunk.added === null && caretAt === to && edit.insert !== "";
                trailing ||= live;
                const parts = partsOf({text: edit.insert, styles: edit.styles});
                out.push(Decoration.widget(from, () => addedElement(mark, parts, draft, live, old.map((part) => part.text).join("")), {side: -2, marks: edit.insert.trim() === "" ? [] : marksFor(doc, from, to), ignoreSelection: true, stopEvent: () => true, key: `add:${String(hunk.id)}:${String(mark.accepted)}:${draft.phase}:${String(live)}:${plain}:${edit.styles?.join("") ?? ""}:${edit.insert}`}));
            }
            for (const part of old) removed(part.from, part.from + part.text.length, hunk.id);
            if (edit.toSegment !== undefined) joined(edit, hunk.id);
        }
        if (hunk.removed !== null) {
            const segment = segments[hunk.removed]!;
            const mark = markOf(hunk.id);
            out.push(Decoration.widget(segment.from, () => addedElement(mark, [], draft, false, segment.text), {side: -2, ignoreSelection: true, stopEvent: () => true, key: `gone:${String(hunk.id)}:${String(mark.accepted)}:${draft.phase}:${plain}`}));
            removed(segment.from, segment.to, hunk.id);
        }
        if (hunk.added !== null) {
            const after = segments[hunk.added.after];
            const at = after === undefined ? segments[0]!.block : after.block + doc.nodeAt(after.block)!.nodeSize;
            const indent = inProse(doc.resolve(at));
            const {paragraphs} = hunk.added;
            const mark = markOf(hunk.id);
            const live = hunk === last;
            trailing ||= live;
            out.push(Decoration.widget(at, () => {
                const block = document.createElement("div");
                block.className = "nb-inline-draft-paragraphs";
                paragraphs.forEach((line, index) => {
                    const writing = live && index === paragraphs.length - 1;
                    const paragraph = document.createElement("p");
                    if (indent) paragraph.className = PROSE_INDENT_CLASS;
                    paragraph.append(addedElement({...mark, head: mark.head && index === 0}, partsOf(line), draft, writing));
                    block.append(paragraph);
                });
                return block;
            }, {side: after === undefined ? -1 : 1, ignoreSelection: true, stopEvent: () => true, key: `para:${String(hunk.id)}:${String(mark.accepted)}:${draft.phase}:${String(live)}:${plain}:${JSON.stringify(paragraphs)}`}));
        }
    }
    if (caretAt !== null) {
        if (!trailing) out.push(Decoration.widget(caretAt, caretElement, {side: -1, ignoreSelection: true, key: "draft-caret"}));
        out.push(...heldOver(segments, caretAt));
    }
    return out;
}

function decorationsOf(doc: PMNode, draft: DraftState): DecorationSet {
    if (draft.kind === "insert") return DecorationSet.create(doc, [heldCaret(draft.from)]);
    const segments = segmentsOf(doc, draft.from, draft.to);
    return DecorationSet.create(doc, draft.phase === "prompt" ? heldOver(segments, 0) : rewriteDecorations(doc, draft, segments));
}

// ── 状态 ──

const valueOf = (doc: PMNode, draft: DraftState | null): PluginValue => (draft === null ? EMPTY : {draft, decorations: decorationsOf(doc, draft)});

/** 文档变了：位置跟着走；盖着的原文变了（或所在的段落没了）就作废，返回 null。 */
function mapped(tr: Transaction, draft: DraftState): DraftState | null {
    const from = tr.mapping.map(draft.from, draft.kind === "insert" ? -1 : 1);
    const to = draft.kind === "insert" ? from : tr.mapping.map(draft.to, -1);
    if (to < from || to > tr.doc.content.size) return null;
    if (draft.kind === "insert") return textblockAt(tr.doc, from)?.node.textContent === draft.original ? {...draft, from, to} : null;
    return textOf(segmentsOf(tr.doc, from, to)) === draft.original ? {...draft, from, to} : null;
}

export const MarkdownInlineDraft = Extension.create({
    name: "markdownInlineDraft",
    addProseMirrorPlugins() {
        return [new Plugin<PluginValue>({
            key: inlineDraftKey,
            state: {
                init: () => EMPTY,
                apply(tr, value) {
                    const meta = tr.getMeta(inlineDraftKey) as Meta | undefined;
                    if (meta?.type === "open") return valueOf(tr.doc, meta.draft);
                    if (meta?.type === "close") {
                        const accepted = meta.accepted ?? [];
                        return accepted.length === 0 ? EMPTY : {draft: null, decorations: DecorationSet.create(tr.doc, accepted.map(({from, to}) => Decoration.inline(from, to, {class: ACCEPTED_CLASS})))};
                    }
                    if (value.draft === null) return tr.docChanged && value !== EMPTY ? {draft: null, decorations: value.decorations.map(tr.mapping, tr.doc)} : value;
                    const draft = tr.docChanged ? mapped(tr, value.draft) : value.draft;
                    if (draft === null) return EMPTY;
                    if (meta?.type === "update") return valueOf(tr.doc, {...draft, ...meta.draft});
                    if (meta?.type === "toggle") {
                        const rejected = new Set(draft.rejected);
                        if (meta.accepted) rejected.delete(meta.hunk);
                        else rejected.add(meta.hunk);
                        return valueOf(tr.doc, {...draft, rejected});
                    }
                    return tr.docChanged ? valueOf(tr.doc, draft) : value;
                },
            },
            filterTransaction(tr, state) {
                const draft = inlineDraftKey.getState(state)?.draft ?? null;
                if (draft === null || !tr.docChanged || tr.getMeta(inlineDraftKey) !== undefined) return true;
                if (tr.getMeta("addToHistory") === false || tr.getMeta("history$") !== undefined) return true;
                if (mapped(tr, draft) !== null) return true;
                draft.onBlocked();
                return false;
            },
            props: {
                decorations: (state) => inlineDraftKey.getState(state)?.decorations,
                handleDOMEvents: {
                    animationend(view, event) {
                        const value = inlineDraftKey.getState(view.state);
                        if (event.animationName === ACCEPTED_CLASS && value?.draft === null && value !== EMPTY) view.dispatch(view.state.tr.setMeta(inlineDraftKey, {type: "close"} satisfies Meta).setMeta("addToHistory", false));
                        return false;
                    },
                },
            },
        })];
    },
});

/** 去掉一段原文：整段都在内时连段落一起去掉（列表项里只剩它时连列表项），否则只删字。前面的内容还没改，位置照原文的。 */
function removeSegment(tr: Transaction, segment: Segment): void {
    const $from = tr.doc.resolve(segment.from);
    if (segment.from !== $from.start() || segment.to !== $from.end()) {
        tr.delete(segment.from, segment.to);
        return;
    }
    let depth = $from.depth;
    while (depth > 1 && $from.node(depth - 1).childCount === 1) depth -= 1;
    if ($from.node(depth - 1).childCount === 1) tr.delete(segment.from, segment.to);
    else tr.delete($from.before(depth), $from.after(depth));
}

const BLANK = {text: "", hunks: [], rejected: new Set<number>(), caret: null, cut: false} as const;

const draftOf = (state: EditorState): DraftState | null => inlineDraftKey.getState(state)?.draft ?? null;
const send = (editor: Editor, meta: Meta): void => editor.view.dispatch(editor.state.tr.setMeta(inlineDraftKey, meta).setMeta("addToHistory", false));

/** 此刻的草稿；没有（没开、收下了、作废了）为 null。 */
export function inlineDraft(state: EditorState): InlineDraftView | null {
    const draft = draftOf(state);
    if (draft === null) return null;
    const {kind, phase, text, from, to} = draft;
    const block = kind === "insert" ? textblockAt(state.doc, to) : null;
    return {kind, phase, text, from, to, hunks: draft.hunks.map((hunk) => ({id: hunk.id, accepted: !draft.rejected.has(hunk.id)})), lines: linesOf(draft), plain: draft.plain, prose: block !== null && inProse(state.doc.resolve(block.end))};
}

/**
 * 从此刻的选区开草稿：选着文字是改写，只有光标（或 `kind` 指定）是写新稿。选区里没有文字、光标不在段落里时不开，返回 false。
 * 已有的草稿被换掉。
 */
export function openInlineDraft(editor: Editor, options: {readonly kind?: InlineDraftKind; readonly labels?: InlineDraftLabels; /** 作者往盖着的原文里打字、被拦下时调一次。 */ readonly onBlocked?: () => void; /** 不取选区，开在这里。 */ readonly at?: {readonly from: number; readonly to: number}} = {}): boolean {
    const {doc} = editor.state;
    const selection = options.at === undefined ? editor.state.selection : TextSelection.create(doc, options.at.from, options.at.to);
    const kind = options.kind ?? (selection.empty ? "insert" : "rewrite");
    const common = {...BLANK, phase: "prompt", plain: false, labels: options.labels ?? {keepOriginal: "", takeChange: ""}, onBlocked: options.onBlocked ?? (() => undefined)} as const;
    if (kind === "insert") {
        const block = textblockAt(doc, selection.to);
        if (block === null || block.node.type.spec.code === true) return false;
        send(editor, {type: "open", draft: {...common, kind, from: selection.to, to: selection.to, original: block.node.textContent}});
        return true;
    }
    const segments = segmentsOf(doc, selection.from, selection.to);
    const first = segments[0];
    if (first === undefined || textOf(segments).trim() === "") return false;
    send(editor, {type: "open", draft: {...common, kind, from: first.from, to: segments.at(-1)!.to, original: textOf(segments)}});
    return true;
}

/** 要改的原文与它前后各多少字的正文。 */
export function inlineDraftSource(state: EditorState, limits: {readonly before: number; readonly after: number}): InlineDraftSource | null {
    const draft = draftOf(state);
    if (draft === null) return null;
    const {doc} = state;
    // 写新稿接在光标所在的段落后面：整段都算前文。
    const end = draft.kind === "insert" ? textblockAt(doc, draft.to)!.end : draft.to;
    const start = draft.kind === "insert" ? end : draft.from;
    return {
        selection: draft.kind === "insert" ? "" : draft.original,
        before: doc.textBetween(0, start, "\n", DRAFT_ATOM).trimEnd().slice(-limits.before),
        after: doc.textBetween(end, doc.content.size, "\n", DRAFT_ATOM).trimStart().slice(0, limits.after),
    };
}

/** 回到写要求那一步：已有的稿不画了。 */
export function resetInlineDraft(editor: Editor): void {
    send(editor, {type: "update", draft: {...BLANK, phase: "prompt"}});
}

/** 稿正在来：`text` 是到此刻为止的全文。改写时画在正文原处，写新稿时由宿主画。 */
export function streamInlineDraft(editor: Editor, text: string): void {
    const draft = draftOf(editor.state);
    if (draft === null) return;
    if (draft.kind === "insert") {
        send(editor, {type: "update", draft: {...BLANK, phase: "streaming", text}});
        return;
    }
    const segments = segmentsOf(editor.state.doc, draft.from, draft.to);
    const body = readDraft(text, {original: draft.original, writing: true});
    const {at, shown, fresh} = followDraft(draft.original, body.text);
    const settled = hunksOf(editor.state.doc, draft, segments, joinText(sliceText(body, 0, shown - fresh.length), plainText(draft.original.slice(at))));
    // 刚另起一段、字还没来：可能是把这一段从这里拆开，等看得出来再画，免得下面的字先跳下去又跳回来。
    const writing = sliceText(body, shown - fresh.length, shown - (fresh.endsWith("\n") ? 1 : 0));
    const hunks = writing.text === "" ? settled : [...settled, freshHunk(editor.state.doc, draft, segments, settled.length, at, writing)];
    send(editor, {type: "update", draft: {phase: "streaming", text, hunks, rejected: new Set(), caret: {at, fresh: writing.text !== ""}, cut: false}});
}

/**
 * 正在写的几个字当成一处只加的改动，不参与比较：它每来一个字就比一遍的话，前面已经定下的改动会跟着变来变去。写到下一段了，后面几段画在这一段
 * 之后；那里还有没选中的字时就地拆开。
 */
function freshHunk(doc: PMNode, draft: DraftState, segments: readonly Segment[], id: number, at: number, fresh: DraftText): DraftHunk {
    const position = positionAt(segments, at);
    const segment = segments.findIndex((item) => position <= item.to);
    const from = position - segments[segment]!.from;
    const [first, ...paragraphs]: DraftParagraph[] = endsOf(doc, draft).openEnd && segment === segments.length - 1 ? [fresh] : fresh.text.startsWith("\n") ? [plainText(""), ...draftLines(sliceText(fresh, 1))] : draftLines(fresh);
    return {id, edits: first!.text === "" ? [] : [{segment, from, to: from, insert: first!.text, styles: first!.styles}], removed: null, added: paragraphs.length === 0 ? null : {after: segment, paragraphs}};
}

/** 选区的两头还有没有没选中的字。 */
const endsOf = (doc: PMNode, draft: DraftState): {readonly openStart: boolean; readonly openEnd: boolean} => ({openStart: draft.from > doc.resolve(draft.from).start(), openEnd: draft.to < doc.resolve(draft.to).end()});

function hunksOf(doc: PMNode, draft: DraftState, segments: readonly Segment[], text: DraftText): readonly DraftHunk[] {
    return draftHunks(segments.map((segment) => ({text: segment.text, styles: stylesIn(doc, segment.from, segment.to)})), text, endsOf(doc, draft));
}

/**
 * 稿齐了，画成对照，每处都先当收下。返回有没有可收的东西：改稿与原文一字不差时为 false。`cut` 是停在半截的稿：没写到的那些原文照留，不当成
 * 删掉了。
 */
export function reviewInlineDraft(editor: Editor, text: string, options: {readonly cut?: boolean} = {}): boolean {
    const draft = draftOf(editor.state);
    if (draft === null) return false;
    const cut = options.cut === true;
    const body = readDraft(text, {original: draft.kind === "rewrite" ? draft.original : "", writing: cut});
    if (draft.kind === "insert") {
        send(editor, {type: "update", draft: {...BLANK, phase: "review", text, cut}});
        return body.text !== "";
    }
    const {doc} = editor.state;
    const segments = segmentsOf(doc, draft.from, draft.to);
    let whole = body;
    if (cut) {
        const {read: upTo, at} = cutDraft(draft.original, body.text);
        whole = joinText(sliceText(body, 0, upTo), plainText(draft.original.slice(at)));
    }
    const hunks = hunksOf(doc, draft, segments, whole);
    send(editor, {type: "update", draft: {phase: "review", text, hunks, rejected: new Set(), caret: null, cut}});
    return hunks.length > 0;
}

/** 改一处改动的取舍：`accepted` 为假是这一处保留原文。 */
export function decideInlineDraft(editor: Editor, hunk: number, accepted: boolean): void {
    if (draftOf(editor.state)?.phase === "review") send(editor, {type: "toggle", hunk, accepted});
}

/** 只看新稿，或把划掉的字也画出来。 */
export function plainInlineDraft(editor: Editor, plain: boolean): void {
    if (draftOf(editor.state) !== null) send(editor, {type: "update", draft: {plain}});
}

/** 草稿开在哪、盖着的原文是什么。 */
export interface InlineDraftPlace {
    readonly kind: InlineDraftKind;
    readonly from: number;
    readonly to: number;
    readonly original: string;
}

/** 换文档时宿主记下它，换回来经 `findInlineDraftPlace` 找到那里再开。 */
export function inlineDraftPlace(state: EditorState): InlineDraftPlace | null {
    const draft = draftOf(state);
    return draft === null ? null : {kind: draft.kind, from: draft.from, to: draft.to, original: draft.original};
}

/**
 * 记下的那段原文此刻在哪：还在原处就是那里；前面多了、少了字时在全文里找，只有一处一样才算。找不到（被改过，或有几处一样）为 null。
 */
export function findInlineDraftPlace(doc: PMNode, place: InlineDraftPlace): {readonly from: number; readonly to: number} | null {
    const {kind, from, to, original} = place;
    if (to <= doc.content.size) {
        const there = kind === "insert" ? textblockAt(doc, to)?.node.textContent : textOf(segmentsOf(doc, from, to));
        if (there === original) return {from, to};
    }
    const blocks = segmentsOf(doc, 0, doc.content.size);
    if (kind === "insert") {
        const same = blocks.filter((block) => block.text === original);
        return same.length === 1 ? {from: same[0]!.to, to: same[0]!.to} : null;
    }
    const whole = textOf(blocks);
    const at = whole.indexOf(original);
    if (at < 0 || whole.includes(original, at + 1)) return null;
    return {from: positionAt(blocks, at), to: positionAt(blocks, at + original.length)};
}

/** 收掉草稿，文档不变。 */
export function closeInlineDraft(editor: Editor): void {
    if (draftOf(editor.state) !== null) send(editor, {type: "close"});
}

/** `from` 到 `to` 碰到的几段里，`fresh`（按位置排好）以外的字：它们在稿里是退淡的，新写的本来就是正文的墨色。 */
function restOf(doc: PMNode, from: number, to: number, fresh: ReadonlyArray<{readonly from: number; readonly to: number}>): Array<{readonly from: number; readonly to: number}> {
    const rest: Array<{readonly from: number; readonly to: number}> = [];
    doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isTextblock) return true;
        let at = pos + 1;
        const end = at + node.content.size;
        for (const range of fresh) {
            if (range.to <= at || range.from >= end) continue;
            if (range.from > at) rest.push({from: at, to: range.from});
            at = range.to;
        }
        if (at < end) rest.push({from: at, to: end});
        return false;
    });
    return rest;
}

/** 把收下的几处一次写进文档，成为撤销历史里单独的一步；一处都没收下（或草稿已经作废）时文档不变，返回 false。 */
export function applyInlineDraft(editor: Editor): boolean {
    const {state} = editor;
    const draft = draftOf(state);
    if (draft === null || draft.phase !== "review") return false;
    const {doc, schema} = state;
    const paragraph = schema.nodes.paragraph!;
    const blocks = (paragraphs: readonly DraftParagraph[]): Fragment => Fragment.from(paragraphs.map(({text, styles = []}) => paragraph.create(null, inlineNodes(schema, {text, styles}))));
    const tr = closeHistory(state.tr);
    /** 换上、加上的几截，位置是第 `after` 步之后的；全部写完再映到最后。 */
    const written: Array<{readonly from: number; readonly to: number; readonly after: number}> = [];
    const wrote = (from: number, size: number): void => void written.push({from, to: from + size, after: tr.steps.length});
    if (draft.kind === "insert") {
        const paragraphs = draftLines(read(draft));
        if (paragraphs.length === 0) return false;
        const target = textblockAt(doc, draft.to)!;
        const content = blocks(paragraphs);
        const start = target.node.content.size === 0 ? target.pos : target.end;
        tr.replaceWith(start, target.end, content);
        wrote(start, content.size);
        tr.setSelection(TextSelection.near(tr.doc.resolve(start + content.size), -1));
    } else {
        const segments = segmentsOf(doc, draft.from, draft.to);
        const hunks = draft.hunks.filter((hunk) => !draft.rejected.has(hunk.id));
        if (hunks.length === 0) return false;
        // 从后往前改，前面的位置一直有效。同一段里“后面加的段”排在这一段的末尾之后，先做。
        const steps: Array<{readonly at: number; readonly run: () => void}> = [];
        for (const hunk of hunks) {
            for (const edit of hunk.edits) {
                const {from, to, old} = placeOf(segments, edit);
                const styles = edit.styles ?? plainText(edit.insert).styles;
                steps.push({
                    at: from,
                    run: () => {
                        if (edit.restyle === true) styleDraft(tr, from, styles);
                        const end = edit.restyle === true ? to : writeDraft(tr, doc, {from, to, text: {text: edit.insert, styles}, old});
                        wrote(from, end - from);
                    },
                });
            }
            if (hunk.removed !== null) {
                const segment = segments[hunk.removed]!;
                steps.push({at: segment.from, run: () => removeSegment(tr, segment)});
            }
            if (hunk.added !== null) {
                const after = segments[hunk.added.after];
                const at = after === undefined ? segments[0]!.block : after.block + doc.nodeAt(after.block)!.nodeSize;
                const content = blocks(hunk.added.paragraphs);
                steps.push({
                    at,
                    run: () => {
                        tr.insert(at, content);
                        wrote(at, content.size);
                    },
                });
            }
        }
        // 位置相同时后面的先写：紧挨着的一处加字、一处换字，先加的话后一处就错了位。
        for (const step of steps.reverse().sort((a, b) => b.at - a.at)) step.run();
        tr.setSelection(TextSelection.near(tr.doc.resolve(tr.mapping.map(draft.to)), -1));
    }
    const fresh = written.map(({from, to, after}) => {
        const mapping = tr.mapping.slice(after);
        return {from: mapping.map(from, 1), to: mapping.map(to, -1)};
    }).sort((a, b) => a.from - b.from);
    // 只看新稿时没有退淡过，不用再回来。
    const accepted = draft.kind === "insert" ? fresh : draft.plain ? [] : restOf(tr.doc, tr.mapping.map(draft.from, -1), tr.mapping.map(draft.to, 1), fresh);
    editor.view.dispatch(tr.setMeta(inlineDraftKey, {type: "close", accepted} satisfies Meta).setMeta("preventAutolink", true));
    // 再封一次：接着打的字另起一步。没有改动的事务只影响历史的分组。
    editor.view.dispatch(closeHistory(editor.state.tr));
    return true;
}
