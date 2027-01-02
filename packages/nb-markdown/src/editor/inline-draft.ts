/**
 * 正文里的 AI 改稿（docs/specs/workbench/inline-ai.md 输出 3 到 9）：从选区或光标处开草稿，收下时才写进文档。没收下之前文档一个字都不变，
 * 停手的写出、自动保存与撤销历史都看不到它。
 *
 * - **可以同时开着几处**，各有自己的 `id`、稿与取舍，按在正文里的先后排，互不重叠。收下一处时别处的位置跟着映过去；其中一处的原文被改过，只作废
 *   那一处。
 * - **稿以装饰画在正文原处**：新写的字画在被换掉的字前面。稿边来边画时还不知道哪些字会被换掉，新字先插在那里，等稿回到原文上，后面的旧字原地
 *   划掉，两者都不挪位。每处改动的元素带 `data-draft-hunk` 与 `data-draft-place`，点了改取舍由宿主经 `decideInlineDraft` 做。接着写的稿画成
 *   光标所在的一段后面的几段（那一段是空的就占它的位置），没有取舍。
 * - **一处的三步**：`prompt`（还没有稿，宿主在写要求）、`streaming`（稿正在来）、`review`（逐字对照，几处改动各自能收能拒）。
 * - **草稿盖着的原文改不了**：用户的输入落在上面时整个事务被拒（`filterTransaction`），否则对照会对不上。程序换的内容（重载、
 *   写回回填，`addToHistory: false`）与撤销不拦：拦了文档就与磁盘、历史脱节；它们动到这段原文时这一处作废，宿主从 `inlineDrafts()` 里少了它知道。
 * - **收下是撤销历史里单独的一步**：写入的事务前后各封一次组（`closeHistory`），之前之后的打字都不并进来，Ctrl+Z 一步整个退回；一次收下几处也是
 *   一步。新写进去的字从改稿的笔色（接着写的从一层淡底）慢慢干成正文的墨色（`ACCEPTED_CLASS`，时长在样式里），放完就撤掉装饰。
 */

import {Extension} from "@tiptap/core";
import type {Editor} from "@tiptap/core";
import {closeHistory} from "@tiptap/pm/history";
import {Fragment} from "@tiptap/pm/model";
import type {Node as PMNode} from "@tiptap/pm/model";
import {EditorState, Plugin, PluginKey, TextSelection} from "@tiptap/pm/state";
import type {Transaction} from "@tiptap/pm/state";
import {AddMarkStep, AttrStep, RemoveMarkStep, ReplaceAroundStep} from "@tiptap/pm/transform";
import type {Step} from "@tiptap/pm/transform";
import {Decoration, DecorationSet} from "@tiptap/pm/view";

import {preserveUnresolvedCommentsInTransaction, resolvedCommentsInTransaction} from "./comments";
import type {ResolvedCommentsInTx} from "./comments";
import {cutDraft, followDraft} from "./draft-follow";
import {draftHunks} from "./draft-hunks";
import type {DraftEdit, DraftHunk, DraftParagraph} from "./draft-hunks";
import {draftLines, EMPHASIS, joinText, plainText, readDraft, sliceText, STRONG} from "./draft-voice";
import type {DraftText} from "./draft-voice";
import {DRAFT_ATOM, inlineNodes, marksFor, styleDraft, stylesIn, writeDraft} from "./draft-write";
import {HELD_SELECTION_CLASS, heldCaret} from "./held-selection";
import {inProse, PROSE_INDENT_CLASS} from "./prose-indent";

export {DRAFT_ATOM};

/** 刚收下、墨还没干的字；动画的名字与它相同，在 `display/markdown.css`。 */
const ACCEPTED_CLASS = "nb-inline-draft-accepted";

/** 草稿改的是哪里：选中的一段原文，或在光标所在的段落后面写新的（所在段落是空的就写在那里）。 */
export type InlineDraftKind = "rewrite" | "insert";

/** 一截连着的字。`emphasis` 是心声（中文的强调是楷体），`strong` 是加粗；行内的原子节点（图片、表情）是一个 `DRAFT_ATOM`。 */
export interface InkPart {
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
    /** 认这一处；同一个编辑器里不重复，换文档重开以后是新的。 */
    readonly id: number;
    readonly kind: InlineDraftKind;
    readonly phase: "prompt" | "streaming" | "review";
    readonly text: string;
    /** 改写盖着的范围；写新稿时两者相同，是光标的位置。宿主的浮层贴着它。 */
    readonly from: number;
    readonly to: number;
    /** 盖着的原文有多少字；写新稿时为 0。 */
    readonly length: number;
    /** 对照里的几处改动；写新稿时没有。 */
    readonly hunks: ReadonlyArray<{readonly id: number; readonly accepted: boolean}>;
    /** 只看新稿：划掉的字藏着，取舍不变。 */
    readonly plain: boolean;
}

/** 交给模型的上下文：几处要改的原文（段之间一个换行；写新稿时为空）、各自前面的正文，与最后一处后面的正文。 */
export interface InlineDraftSource {
    /** `before`：第一处是它前面的正文，后面的各处是与上一处之间的正文，太长时去掉中间。 */
    readonly places: ReadonlyArray<{readonly before: string; readonly selection: string}>;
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
    readonly id: number;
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
    readonly onBlocked: (id: number) => void;
}

/** 宿主给几处标的号与正看着的那一处；一次只改一处时不标。 */
interface Marks {
    readonly numbers: ReadonlyMap<number, number>;
    readonly current: number | null;
}
/** 刚写进去、墨还没干的几截；一次收下是一批，各自放完动画各自撤。`bare`：接着写的稿，画着时就没有底，干的时候也没有。 */
interface Ink {
    readonly bare: boolean;
    readonly batch: number;
    readonly from: number;
    readonly to: number;
}

interface PluginValue {
    /** 按在正文里的先后排。 */
    readonly drafts: readonly DraftState[];
    readonly marks: Marks;
    /** 鼠标悬停在进度珠或总览行上时高亮的那一处 id；没有为 null。 */
    readonly hovered: number | null;
    readonly ink: readonly Ink[];
    readonly decorations: DecorationSet;
}

type Meta =
    | {readonly type: "open"; readonly draft: DraftState}
    /** `ids` 为 null 是每一处。 */
    | {readonly type: "update"; readonly ids: readonly number[] | null; readonly draft: Partial<DraftState>}
    | {readonly type: "toggle"; readonly id: number; readonly hunk: number; readonly accepted: boolean}
    | {readonly type: "mark"; readonly marks: Marks}
    | {readonly type: "hover"; readonly id: number | null}
    /** 收掉几处；收下时带上刚写进去的几截（事务之后的位置）。 */
    | {readonly type: "close"; readonly ids: readonly number[]; readonly accepted?: ReadonlyArray<{readonly bare: boolean; readonly from: number; readonly to: number}>}
    | {readonly type: "dry"; readonly batch: number};

const inlineDraftKey = new PluginKey<PluginValue>("markdownInlineDraft");
const UNMARKED: Marks = {numbers: new Map(), current: null};
const EMPTY: PluginValue = {drafts: [], marks: UNMARKED, hovered: null, ink: [], decorations: DecorationSet.empty};
/** 几处草稿、几批刚收下的字各取一个号，整个窗口里不重复。 */
let issued = 0;
export const issue = (): number => (issued += 1);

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
export function partsOf({text, styles}: {readonly text: string; readonly styles?: readonly number[]}): InkPart[] {
    const parts: InkPart[] = [];
    for (let from = 0, to = 0; from < text.length; from = to) {
        const style = styles?.[from] ?? 0;
        while (to < text.length && (styles?.[to] ?? 0) === style) to += 1;
        parts.push({text: text.slice(from, to), emphasis: (style & EMPHASIS) !== 0, strong: (style & STRONG) !== 0});
    }
    return parts;
}
/** 读好的稿：改写时认得出作者自己的星号。 */
const read = (draft: DraftState): DraftText => readDraft(draft.text, {original: draft.kind === "rewrite" ? draft.original : "", writing: draft.phase === "streaming" || draft.cut});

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
function inkOf(parts: readonly InkPart[], writing: boolean): Node[] {
    /** 从中间拆成两段时，底由每一行字自己垫：垫在整个元素上，后一段的缩进也会染上。 */
    const broken = parts.some((part) => part.text.includes("\n"));
    const lineOf = (line: string): Node => {
        const text = document.createTextNode(line);
        if (!broken || line === "") return text;
        const element = document.createElement("span");
        element.className = "nb-inline-draft-line";
        element.append(text);
        return element;
    };
    return parts.flatMap((part, index) => {
        const nodes: Node[] = [];
        const fresh = writing && index === parts.length - 1 ? [...part.text].slice(-FRESH_INK).filter((char) => char !== "\n") : [];
        const settled = part.text.slice(0, part.text.length - fresh.join("").length);
        settled.split("\n").forEach((line, at) => nodes.push(...(at === 0 ? [] : breakElements()), lineOf(line)));
        fresh.forEach((char, at) => {
            const ink = document.createElement("span");
            ink.className = broken ? "nb-inline-draft-fresh nb-inline-draft-line" : "nb-inline-draft-fresh";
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
/** 画一截新字要知道的几样。 */
export type InkDraft = Pick<DraftState, "id" | "phase" | "plain" | "labels">;
interface HunkMark {
    readonly hunk: number;
    readonly accepted: boolean;
    /** 键盘与读屏停在这里：一处改动断成几截时只有头一截。 */
    readonly head: boolean;
}
/** 新写的一截；`mark` 为 null 是接着写的稿，没有取舍可改。`about`：只删不加的一处没有新字，读屏报删掉的是什么。 */
export function addedElement(mark: HunkMark | null, parts: readonly InkPart[], draft: InkDraft, writing: boolean, about = ""): HTMLElement {
    const element = document.createElement("ins");
    element.className = "nb-inline-draft-added";
    element.dataset.draftPlace = String(draft.id);
    if (draft.plain) element.dataset.plain = "";
    if (mark !== null) {
        element.dataset.draftHunk = String(mark.hunk);
        element.dataset.accepted = String(mark.accepted);
    }
    if (mark !== null && draft.phase === "review") {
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
/** 新加的几段，画成正文里的段落。`fresh`：接着写的稿，样式给它垫一层淡底。 */
export function paragraphsElement(lines: readonly DraftParagraph[], indent: boolean, inkAt: (line: DraftParagraph, index: number) => HTMLElement, fresh = false): HTMLElement {
    const block = document.createElement("div");
    block.className = fresh ? "nb-inline-draft-paragraphs nb-inline-draft-new" : "nb-inline-draft-paragraphs";
    lines.forEach((line, index) => {
        const paragraph = document.createElement("p");
        if (indent) paragraph.className = PROSE_INDENT_CLASS;
        paragraph.append(inkAt(line, index));
        block.append(paragraph);
    });
    return block;
}
/** 头一个字带着注音时，它是这个注音里的第几个字（从 0 起）；没有注音为 null。 */
function rubyLead(doc: PMNode, at: number): number | null {
    const $at = doc.resolve(at);
    const {parent} = $at;
    let index = $at.index();
    const mark = parent.maybeChild(index)?.marks.find((item) => item.type.name === "markdownRuby" && Boolean(item.attrs.text));
    if (mark === undefined) return null;
    let lead = $at.textOffset;
    while (index > 0 && mark.isInSet(parent.child(index - 1).marks)) {
        index -= 1;
        lead += parent.child(index).nodeSize;
    }
    return lead;
}
/** 几处一起改时，每一处开头的号。字由样式写出来，不进正文的文字。`lead`：头一个字带注音时让到注音左边。 */
function numberAt(at: number, number: number, current: boolean | null, lead: number | null): Decoration {
    return Decoration.widget(at, () => {
        const element = document.createElement("span");
        element.className = "nb-inline-draft-number";
        element.dataset.number = String(number);
        if (current !== null) element.dataset.current = String(current);
        if (lead !== null) {
            element.dataset.ruby = "";
            element.style.setProperty("--nb-inline-draft-lead", String(lead));
        }
        element.setAttribute("aria-hidden", "true");
        return element;
    }, {side: -3, ignoreSelection: true, key: `number:${String(number)}:${String(current)}:${String(lead)}`});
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
    segments.filter((segment) => segment.to > from).map((segment) => Decoration.inline(Math.max(segment.from, from), segment.to, {class: `${HELD_SELECTION_CLASS} nb-inline-draft-target`}));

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
        return {"data-draft-place": String(draft.id), "data-draft-hunk": String(hunk), "data-accepted": String(accepted), ...(draft.plain ? {"data-plain": ""} : {}), ...(draft.phase === "review" ? {title: accepted ? draft.labels.keepOriginal : draft.labels.takeChange} : {})};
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
    for (const hunk of draft.hunks) {
        for (const edit of hunk.edits) {
            const {from, to, old} = placeOf(segments, edit);
            const mark = markOf(hunk.id);
            if (edit.insert !== "" || mark.head) {
                // 前面刚换过的字离得近时并成一处，新字接在那一处里：认它的末尾，不认开头。
                const live = hunk === last && hunk.added === null && caretAt === to && edit.insert !== "";
                trailing ||= live;
                const parts = partsOf({text: edit.insert, styles: edit.styles});
                out.push(Decoration.widget(from, () => addedElement(mark, parts, draft, live, old.map((part) => part.text).join("")), {side: -2, marks: edit.insert.trim() === "" ? [] : marksFor(doc, from, to), ignoreSelection: true, stopEvent: () => true, key: `add:${String(draft.id)}:${String(hunk.id)}:${String(mark.accepted)}:${draft.phase}:${String(live)}:${plain}:${edit.styles?.join("") ?? ""}:${edit.insert}`}));
            }
            for (const part of old) removed(part.from, part.from + part.text.length, hunk.id);
            if (edit.toSegment !== undefined) joined(edit, hunk.id);
        }
        if (hunk.removed !== null) {
            const segment = segments[hunk.removed]!;
            const mark = markOf(hunk.id);
            out.push(Decoration.widget(segment.from, () => addedElement(mark, [], draft, false, segment.text), {side: -2, ignoreSelection: true, stopEvent: () => true, key: `gone:${String(draft.id)}:${String(hunk.id)}:${String(mark.accepted)}:${draft.phase}:${plain}`}));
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
            out.push(Decoration.widget(at, () => paragraphsElement(paragraphs, indent, (line, index) => addedElement({...mark, head: mark.head && index === 0}, partsOf(line), draft, live && index === paragraphs.length - 1)),
                {side: after === undefined ? -1 : 1, ignoreSelection: true, stopEvent: () => true, key: `para:${String(draft.id)}:${String(hunk.id)}:${String(mark.accepted)}:${draft.phase}:${String(live)}:${plain}:${JSON.stringify(paragraphs)}`}));
        }
    }
    if (caretAt !== null) {
        if (!trailing) out.push(Decoration.widget(caretAt, caretElement, {side: -1, ignoreSelection: true, key: `draft-caret:${String(draft.id)}`}));
        out.push(...heldOver(segments, caretAt));
    }
    return out;
}

/** 接着写的稿：光标所在的一段后面的几段；那一段是空的时占它的位置，收下以后也是这样。 */
function insertDecorations(doc: PMNode, draft: DraftState, isHovered: boolean): Decoration[] {
    const block = textblockAt(doc, draft.from)!;
    if (draft.phase === "prompt") {
        return [
            ...(isHovered ? [Decoration.node(block.pos, block.end, {class: "nb-inline-draft-hover nb-inline-draft-hover-block", "data-draft-hover": String(draft.id)})] : []),
            heldCaret(draft.from),
        ];
    }
    const written = draftLines(read(draft));
    const writing = draft.phase === "streaming";
    const lines = written.length === 0 && writing ? [plainText("")] : written;
    const indent = inProse(doc.resolve(block.end));
    return [
        ...(block.node.content.size === 0 ? [Decoration.node(block.pos, block.end, {class: "nb-inline-draft-blank"})] : []),
        Decoration.widget(block.end, () => {
            const root = paragraphsElement(lines, indent, (line, index) => addedElement(null, partsOf(line), draft, writing && index === lines.length - 1), true);
            if (isHovered) {
                root.classList.add("nb-inline-draft-hover");
                root.dataset.draftHover = String(draft.id);
            }
            return root;
        }, {side: 1, ignoreSelection: true, stopEvent: () => true, key: `new:${String(draft.id)}:${draft.phase}:${String(draft.plain)}:${String(isHovered)}:${JSON.stringify(lines)}`}),
    ];
}

function decorationsOf(doc: PMNode, draft: DraftState, marks: Marks, hovered: number | null): Decoration[] {
    const isHovered = hovered === draft.id;
    if (draft.kind === "insert") return insertDecorations(doc, draft, isHovered);
    const segments = segmentsOf(doc, draft.from, draft.to);
    const number = marks.numbers.get(draft.id);
    const hoverDecos: Decoration[] = isHovered
        ? [
            ...segments.map((segment) => Decoration.inline(segment.from, segment.to, {class: "nb-inline-draft-hover", "data-draft-hover": String(draft.id)})),
            ...[...new Set(segments.map((segment) => segment.block))].map((block) => Decoration.node(block, block + doc.nodeAt(block)!.nodeSize, {class: "nb-inline-draft-hover-block", "data-draft-hover-block": String(draft.id)})),
        ]
        : [];
    return [
        ...(number === undefined ? [] : [numberAt(draft.from, number, marks.current === null ? null : marks.current === draft.id, rubyLead(doc, draft.from))]),
        ...hoverDecos,
        ...(draft.phase === "prompt" ? heldOver(segments, 0) : rewriteDecorations(doc, draft, segments)),
    ];
}

// ── 状态 ──

function valueOf(doc: PMNode, value: Omit<PluginValue, "decorations">): PluginValue {
    if (value.drafts.length === 0 && value.ink.length === 0) return EMPTY;
    const drafts = [...value.drafts].sort((a, b) => a.from - b.from);
    const hovered = value.hovered !== null && drafts.some((draft) => draft.id === value.hovered) ? value.hovered : null;
    return {...value, drafts, hovered, decorations: DecorationSet.create(doc, [
        ...drafts.flatMap((draft) => decorationsOf(doc, draft, value.marks, hovered)),
        ...value.ink.filter(({from, to}) => to > from).map(({batch, bare, from, to}) => Decoration.inline(from, to, {class: ACCEPTED_CLASS, "data-draft-ink": String(batch), ...(bare ? {"data-bare": ""} : {})})),
    ])};
}

/** 文档变了：位置跟着走；盖着的原文变了（或所在的段落没了）就作废，返回 null。 */
function mapped(tr: Transaction, draft: DraftState): DraftState | null {
    const from = tr.mapping.map(draft.from, draft.kind === "insert" ? -1 : 1);
    const to = draft.kind === "insert" ? from : tr.mapping.map(draft.to, -1);
    if (to < from || to > tr.doc.content.size) return null;
    if (draft.kind === "insert") return textblockAt(tr.doc, from)?.node.textContent === draft.original ? {...draft, from, to} : null;
    return textOf(segmentsOf(tr.doc, from, to)) === draft.original ? {...draft, from, to} : null;
}

/** 两处盖着同一个字；写新稿的那一处落在另一处里面也算。 */
const overlaps = (left: DraftState, right: DraftState): boolean => (left.from === right.from && left.to === right.to) || (left.from < right.to && right.from < left.to);

export const MarkdownInlineDraft = Extension.create({
    name: "markdownInlineDraft",
    addProseMirrorPlugins() {
        return [new Plugin<PluginValue>({
            key: inlineDraftKey,
            state: {
                init: () => EMPTY,
                apply(tr, value) {
                    const meta = tr.getMeta(inlineDraftKey) as Meta | undefined;
                    if (meta === undefined && !tr.docChanged) return value;
                    const closed = new Set(meta?.type === "close" ? meta.ids : []);
                    let drafts = value.drafts.filter((draft) => !closed.has(draft.id));
                    let {ink, marks, hovered} = value;
                    if (tr.docChanged) {
                        drafts = drafts.map((draft) => mapped(tr, draft)).filter((draft) => draft !== null);
                        ink = ink.map((item) => ({...item, from: tr.mapping.map(item.from, 1), to: tr.mapping.map(item.to, -1)}));
                    }
                    if (meta?.type === "open") drafts = [...drafts.filter((draft) => !overlaps(draft, meta.draft)), meta.draft];
                    else if (meta?.type === "update") drafts = drafts.map((draft) => (meta.ids === null || meta.ids.includes(draft.id) ? {...draft, ...meta.draft} : draft));
                    else if (meta?.type === "toggle") {
                        drafts = drafts.map((draft) => {
                            if (draft.id !== meta.id) return draft;
                            const rejected = new Set(draft.rejected);
                            if (meta.accepted) rejected.delete(meta.hunk);
                            else rejected.add(meta.hunk);
                            return {...draft, rejected};
                        });
                    } else if (meta?.type === "mark") marks = meta.marks;
                    else if (meta?.type === "hover") hovered = meta.id;
                    else if (meta?.type === "dry") ink = ink.filter((item) => item.batch !== meta.batch);
                    else if (meta?.type === "close" && (meta.accepted ?? []).length > 0) {
                        const batch = issue();
                        ink = [...ink, ...meta.accepted!.map((range) => ({...range, batch}))];
                    }
                    return valueOf(tr.doc, {drafts, marks, hovered, ink});
                },
            },
            filterTransaction(tr, state) {
                if (!tr.docChanged || tr.getMeta(inlineDraftKey) !== undefined) return true;
                if (tr.getMeta("addToHistory") === false || tr.getMeta("history$") !== undefined) return true;
                const hit = draftsOf(state).find((draft) => mapped(tr, draft) === null);
                if (hit === undefined) return true;
                hit.onBlocked(hit.id);
                return false;
            },
            props: {
                decorations: (state) => inlineDraftKey.getState(state)?.decorations,
                handleDOMEvents: {
                    animationend(view, event) {
                        const batch = event.animationName === ACCEPTED_CLASS && event.target instanceof Element ? event.target.closest<HTMLElement>("[data-draft-ink]")?.dataset.draftInk : undefined;
                        if (batch !== undefined) view.dispatch(view.state.tr.setMeta(inlineDraftKey, {type: "dry", batch: Number(batch)} satisfies Meta).setMeta("addToHistory", false));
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

/** 没有稿的样子。 */
const BLANK = {text: "", hunks: [], rejected: new Set<number>(), caret: null, cut: false} as const;

/** 这个事务写进了 `from` 到 `to` 这一截新字（事务之后的位置）：像刚收下的改稿一样，墨慢慢干。 */
export const inkIn = (tr: Transaction, from: number, to: number): Transaction => tr.setMeta(inlineDraftKey, {type: "close", ids: [], accepted: [{bare: true, from, to}]} satisfies Meta);

const draftsOf = (state: EditorState): readonly DraftState[] => inlineDraftKey.getState(state)?.drafts ?? [];
const draftOf = (state: EditorState, id: number): DraftState | null => draftsOf(state).find((draft) => draft.id === id) ?? null;
const send = (editor: Editor, meta: Meta): void => editor.view.dispatch(editor.state.tr.setMeta(inlineDraftKey, meta).setMeta("addToHistory", false));
const update = (editor: Editor, id: number, draft: Partial<DraftState>): void => send(editor, {type: "update", ids: [id], draft});

/** 此刻开着的几处，按在正文里的先后；没开、收下了、作废了的不在里面。 */
export function inlineDrafts(state: EditorState): readonly InlineDraftView[] {
    return draftsOf(state).map(({id, kind, phase, text, from, to, original, hunks, rejected, plain}) => ({
        id, kind, phase, text, from, to, plain, length: kind === "insert" ? 0 : original.length, hunks: hunks.map((hunk) => ({id: hunk.id, accepted: !rejected.has(hunk.id)})),
    }));
}

/**
 * 从此刻的选区开一处草稿，返回它的 `id`：选着文字是改写，只有光标（或 `kind` 指定）是写新稿。选区里没有文字、光标不在段落里时不开，返回 null。
 * 别处开着的留着，盖着同一个字的换成这一处。
 */
export function openInlineDraft(editor: Editor, options: {readonly kind?: InlineDraftKind; readonly labels?: InlineDraftLabels; /** 作者往盖着的原文里打字、被拦下时调一次。 */ readonly onBlocked?: (id: number) => void; /** 不取选区，开在这里。 */ readonly at?: {readonly from: number; readonly to: number}} = {}): number | null {
    const {doc} = editor.state;
    const selection = options.at === undefined ? editor.state.selection : TextSelection.create(doc, options.at.from, options.at.to);
    const kind = options.kind ?? (selection.empty ? "insert" : "rewrite");
    const common = {...BLANK, id: issue(), phase: "prompt", plain: false, labels: options.labels ?? {keepOriginal: "", takeChange: ""}, onBlocked: options.onBlocked ?? (() => undefined)} as const;
    if (kind === "insert") {
        const block = textblockAt(doc, selection.to);
        if (block === null || block.node.type.spec.code === true) return null;
        send(editor, {type: "open", draft: {...common, kind, from: selection.to, to: selection.to, original: block.node.textContent}});
        return common.id;
    }
    const segments = segmentsOf(doc, selection.from, selection.to);
    const first = segments[0];
    if (first === undefined || textOf(segments).trim() === "") return null;
    send(editor, {type: "open", draft: {...common, kind, from: first.from, to: segments.at(-1)!.to, original: textOf(segments)}});
    return common.id;
}

/** 给几处标号，`current` 是正看着的那一处，不分主次时为 null；一处都不标时给空的。 */
export function markInlineDrafts(editor: Editor, numbers: ReadonlyMap<number, number>, current: number | null): void {
    const {marks} = inlineDraftKey.getState(editor.state) ?? EMPTY;
    const same = marks.numbers.size === numbers.size && [...numbers].every(([id, number]) => marks.numbers.get(id) === number);
    if (!same || (numbers.size > 0 && marks.current !== current)) send(editor, {type: "mark", marks: {numbers, current}});
}

/** 悬停进度珠或总览行时高亮对应的正文草稿处，不修改文档；传入 null 清除高亮。 */
export function hoverInlineDraft(editor: Editor, id: number | null): void {
    const current = inlineDraftKey.getState(editor.state)?.hovered ?? null;
    const next = id !== null && draftOf(editor.state, id) !== null ? id : null;
    if (current !== next) send(editor, {type: "hover", id: next});
}

/** 去掉中间的省略处：读得出不是连着的。 */
const GAP = "\n……\n";
/** 这几处的原文与它们前后的正文。`between` 是两处之间最多带多少字。选中的字在段首、段末时，与邻段之间的换行也带着：圈回正文里看得出分段。 */
export function inlineDraftSource(state: EditorState, ids: readonly number[], limits: {readonly before: number; readonly between: number; readonly after: number}): InlineDraftSource | null {
    const drafts = draftsOf(state).filter((draft) => ids.includes(draft.id));
    const last = drafts.at(-1);
    if (last === undefined) return null;
    const {doc} = state;
    const said = (from: number, to: number): string => doc.textBetween(from, to, "\n", DRAFT_ATOM);
    // 写新稿接在光标所在的段落后面：整段都算前文。
    const endOf = (draft: DraftState): number => (draft.kind === "insert" ? textblockAt(doc, draft.to)!.end : draft.to);
    const startOf = (draft: DraftState): number => (draft.kind === "insert" ? endOf(draft) : draft.from);
    const places = drafts.map((draft, index) => {
        const selection = draft.kind === "insert" ? "" : draft.original;
        if (index === 0) return {before: (draft.kind === "insert" ? said(0, startOf(draft)).trimEnd() : said(0, startOf(draft))).slice(-limits.before), selection};
        const between = said(endOf(drafts[index - 1]!), startOf(draft));
        const half = Math.floor((limits.between - GAP.length) / 2);
        return {before: between.length <= limits.between ? between : `${between.slice(0, half)}${GAP}${between.slice(-half)}`, selection};
    });
    const after = said(endOf(last), doc.content.size);
    return {places, after: (last.kind === "insert" ? after.trimStart() : after).slice(0, limits.after)};
}

/** 回到写要求那一步：已有的稿不画了。 */
export function resetInlineDraft(editor: Editor, id: number): void {
    update(editor, id, {...BLANK, phase: "prompt"});
}

/** 稿正在来：`text` 是到此刻为止的全文，画在正文原处。 */
export function streamInlineDraft(editor: Editor, id: number, text: string): void {
    const draft = draftOf(editor.state, id);
    if (draft === null) return;
    if (draft.kind === "insert") {
        update(editor, id, {...BLANK, phase: "streaming", text});
        return;
    }
    const segments = segmentsOf(editor.state.doc, draft.from, draft.to);
    const body = readDraft(text, {original: draft.original, writing: true});
    const {at, shown, fresh} = followDraft(draft.original, body.text);
    const settled = hunksOf(editor.state.doc, draft, segments, joinText(sliceText(body, 0, shown - fresh.length), plainText(draft.original.slice(at))));
    // 刚另起一段、字还没来：可能是把这一段从这里拆开，等看得出来再画，免得下面的字先跳下去又跳回来。
    const writing = sliceText(body, shown - fresh.length, shown - (fresh.endsWith("\n") ? 1 : 0));
    const hunks = writing.text === "" ? settled : [...settled, freshHunk(editor.state.doc, draft, segments, settled.length, at, writing)];
    update(editor, id, {phase: "streaming", text, hunks, rejected: new Set(), caret: {at, fresh: writing.text !== ""}, cut: false});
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
export function reviewInlineDraft(editor: Editor, id: number, text: string, options: {readonly cut?: boolean} = {}): boolean {
    const draft = draftOf(editor.state, id);
    if (draft === null) return false;
    const cut = options.cut === true;
    const body = readDraft(text, {original: draft.kind === "rewrite" ? draft.original : "", writing: cut});
    if (draft.kind === "insert") {
        update(editor, id, {...BLANK, phase: "review", text, cut});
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
    update(editor, id, {phase: "review", text, hunks, rejected: new Set(), caret: null, cut});
    return hunks.length > 0;
}

/** 改一处改动的取舍：`accepted` 为假是这一处保留原文。 */
export function decideInlineDraft(editor: Editor, id: number, hunk: number, accepted: boolean): void {
    if (draftOf(editor.state, id)?.phase === "review") send(editor, {type: "toggle", id, hunk, accepted});
}

/** 每一处都只看新稿，或把划掉的字也画出来。 */
export function plainInlineDraft(editor: Editor, plain: boolean): void {
    if (draftsOf(editor.state).some((draft) => draft.plain !== plain)) send(editor, {type: "update", ids: null, draft: {plain}});
}

/** 草稿开在哪、盖着的原文是什么。 */
export interface InlineDraftPlace {
    readonly kind: InlineDraftKind;
    readonly from: number;
    readonly to: number;
    readonly original: string;
}

/** 换文档时宿主记下它，换回来经 `findInlineDraftPlace` 找到那里再开。 */
export function inlineDraftPlace(state: EditorState, id: number): InlineDraftPlace | null {
    const draft = draftOf(state, id);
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

/** 收掉这几处，文档不变。 */
export function closeInlineDraft(editor: Editor, ids: readonly number[]): void {
    if (draftsOf(editor.state).some((draft) => ids.includes(draft.id))) send(editor, {type: "close", ids});
}

/** 把一处留着的改动写进事务，写了哪几截经 `wrote` 报出去，`touched` 收集在原文档 `doc` 里真正动到的范围；一处都没留时不写，返回 false。位置照 `doc`（这一处还没写之前的文档）。 */
function writePlace(
    tr: Transaction,
    doc: PMNode,
    draft: DraftState,
    wrote: (from: number, size: number) => void,
    touched: Array<{readonly from: number; readonly to: number}>,
): boolean {
    const {schema} = doc.type;
    const paragraph = schema.nodes.paragraph!;
    const blocks = (paragraphs: readonly DraftParagraph[]): Fragment => Fragment.from(paragraphs.map(({text, styles = []}) => paragraph.create(null, inlineNodes(schema, {text, styles}))));
    if (draft.kind === "insert") {
        const paragraphs = draftLines(read(draft));
        if (paragraphs.length === 0) return false;
        const target = textblockAt(doc, draft.to)!;
        const content = blocks(paragraphs);
        const start = target.node.content.size === 0 ? target.pos : target.end;
        tr.replaceWith(start, target.end, content);
        wrote(start, content.size);
        touched.push({from: start, to: target.end});
        return true;
    }
    const segments = segmentsOf(doc, draft.from, draft.to);
    const hunks = draft.hunks.filter((hunk) => !draft.rejected.has(hunk.id));
    if (hunks.length === 0) return false;
    // 从后往前改，前面的位置一直有效。同一段里“后面加的段”排在这一段的末尾之后，先做。
    const steps: Array<{readonly at: number; readonly run: () => void}> = [];
    for (const hunk of hunks) {
        for (const edit of hunk.edits) {
            const {from, to, old} = placeOf(segments, edit);
            touched.push({from, to});
            const styles = edit.styles ?? plainText(edit.insert).styles;
            steps.push({
                at: from,
                run: () => {
                    if (edit.restyle === true) styleDraft(tr, from, styles);
                    const end = edit.restyle === true ? to : writeDraft(tr, doc, {from, to, text: {text: edit.insert, styles}, old});
                    // 只拆开、只并起来的没有新字。
                    if (edit.insert.trim() !== "") wrote(from, end - from);
                },
            });
        }
        if (hunk.removed !== null) {
            const segment = segments[hunk.removed]!;
            touched.push({from: segment.from, to: segment.to});
            steps.push({at: segment.from, run: () => removeSegment(tr, segment)});
        }
        if (hunk.added !== null) {
            const after = segments[hunk.added.after];
            const at = after === undefined ? segments[0]!.block : after.block + doc.nodeAt(after.block)!.nodeSize;
            touched.push({from: at, to: at});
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
    return true;
}

/** 收下改稿被底层底线拦截的原因。 */
export type InlineDraftRejectReason = "comment-unplaceable" | "unrepresentable";

/** 收下改稿后交给可选回调的上下文：写进文档的那几处草稿 id、写之前的文档、每处实际动到的原文档范围与位置映射。 */
export interface InlineDraftApplied {
    /** 实际写了字的草稿 id（按文档先后）。 */
    readonly ids: readonly number[];
    /** 写入改稿之前的文档（查原批注用）。 */
    readonly before: PMNode;
    /** 从 `before` 到写完改稿后的文档的位置映射。 */
    readonly mapping: Transaction["mapping"];
    /** 每一处草稿在 `before` 文档里被实际收下的改动所触碰到的范围（退掉的 hunk 不在内）。 */
    readonly touched: ReadonlyMap<number, ReadonlyArray<{readonly from: number; readonly to: number}>>;
}

export interface ApplyInlineDraftOptions {
    /**
     * 改稿写进事务之后、派发之前调用，用于把对应批注在同一撤销步里标为已处理。
     * 只允许改批注标记或批注块属性，不允许改字或结构；抛错或出现越界步骤时整段丢弃，正文照常收下。
     */
    readonly after?: (tr: Transaction, applied: InlineDraftApplied) => void;
    /**
     * 派发前的底线校验（例如试写一遍 Markdown）：返回 false 时整次收下取消，正文不变、草稿原样留着。
     * 收到的是已经跑完所有插件追加事务（含批注继承与未处理批注守护）后的最终文档。
     */
    readonly validate?: (doc: PMNode) => boolean;
    /** 收下因未处理批注无处可挂或底线校验未通过而被拦截时回调，供界面向作者说明原因。 */
    readonly onRejected?: (reason: InlineDraftRejectReason) => void;
}

/** 回调只许动批注标记或批注块属性，不许改字、改结构或动别的标记。 */
function isCommentOnlyStep(doc: PMNode, step: Step): boolean {
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) return step.mark.type.name === "comment";
    if (step instanceof AttrStep) return doc.nodeAt(step.pos)?.type.name === "commentBlock";
    if (step instanceof ReplaceAroundStep) {
        const node = doc.nodeAt(step.from);
        return node?.type.name === "commentBlock"
            && step.to === step.from + node.nodeSize
            && step.gapFrom === step.from + 1
            && step.gapTo === step.to - 1
            && step.insert === 1
            && step.slice.openStart === 0
            && step.slice.openEnd === 0
            && step.slice.content.childCount === 1
            && step.slice.content.firstChild?.type.name === "commentBlock";
    }
    return false;
}

/**
 * 把这几处留着的改动一次写进文档，成为撤销历史里单独的一步，并收掉它们；别处的草稿位置跟着映过去。一处改动都没留（或都还没有对照、已经作废）
 * 时文档与草稿都不变，返回 false。
 */
export function applyInlineDraft(editor: Editor, ids: readonly number[], options?: ApplyInlineDraftOptions): boolean {
    const {state} = editor;
    const drafts = draftsOf(state).filter((draft) => ids.includes(draft.id) && draft.phase === "review");
    const tr = closeHistory(state.tr);
    /** 换上、加上的几截，位置是第 `after` 步之后的；全部写完再映到最后。 */
    const written: Array<{readonly from: number; readonly to: number; readonly after: number}> = [];
    const touched = new Map<number, ReadonlyArray<{readonly from: number; readonly to: number}>>();
    // 后面的先写：几处互不重叠，前面几处的位置一直有效。
    const wrote = [...drafts].reverse().filter((draft) => {
        const ranges: Array<{readonly from: number; readonly to: number}> = [];
        const ok = writePlace(tr, state.doc, draft, (from, size) => void written.push({from, to: from + size, after: tr.steps.length}), ranges);
        if (ok) touched.set(draft.id, ranges);
        return ok;
    });
    const first = wrote.at(-1);
    if (first === undefined) return false;
    let resolved: ResolvedCommentsInTx = {groups: new Set(), blocks: new Set()};
    if (options?.after !== undefined) {
        try {
            // 在独立的空状态事务里试跑回调：抛错或动了批注之外的内容时一步也不合进 `tr`，正文照常收下。
            const extra = EditorState.create({doc: tr.doc, schema: state.schema}).tr;
            options.after(extra, {ids: [...wrote].reverse().map((draft) => draft.id), before: state.doc, mapping: tr.mapping, touched});
            if (extra.steps.every((step, index) => isCommentOnlyStep(extra.docs[index]!, step))) {
                resolved = resolvedCommentsInTransaction(extra);
                for (const step of extra.steps) tr.step(step);
            }
        } catch {
            // 回调出错时正文照样收下、批注留着不标。
        }
    }
    // 守护本次未标已处理的所有其他未处理批注：不许缩水、不许消失；整段删空时挂到最近文字，实在无处可挂则拒绝本次收下。
    const preserved = preserveUnresolvedCommentsInTransaction(tr, state.doc, tr.mapping, resolved);
    if (!preserved.ok) {
        options?.onRejected?.(preserved.reason);
        return false;
    }
    const accepted = written.map(({from, to, after}) => {
        const mapping = tr.mapping.slice(after);
        return {bare: first.kind === "insert", from: mapping.map(from, 1), to: mapping.map(to, -1)};
    });
    // 光标放到最前面那一处的末尾；接着写的稿是新写的几段的末尾。
    const end = first.kind === "insert" ? accepted[0]!.to : tr.mapping.map(first.to);
    tr.setSelection(TextSelection.near(tr.doc.resolve(end), -1));
    tr.setMeta(inlineDraftKey, {type: "close", ids, accepted} satisfies Meta).setMeta("preventAutolink", true);
    if (options?.validate !== undefined) {
        // 用真实状态试演这一笔事务（包含 inheritComments 等所有 appendTransaction），确认最终文档写得回 Markdown 再落盘。
        const preview = state.applyTransaction(tr);
        let valid = false;
        try {
            valid = options.validate(preview.state.doc);
        } catch {
            valid = false;
        }
        if (!valid) {
            options.onRejected?.("unrepresentable");
            return false;
        }
    }
    editor.view.dispatch(tr);
    // 再封一次：接着打的字另起一步。没有改动的事务只影响历史的分组。
    editor.view.dispatch(closeHistory(editor.state.tr));
    return true;
}
