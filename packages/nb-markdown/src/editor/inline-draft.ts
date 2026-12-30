/**
 * 正文里的 AI 改稿（docs/specs/workbench/inline-ai.md 输出 3 到 9）：从选区或光标处开一份草稿，流式的新稿与改动都画在正文里，
 * 收下时才一次写进文档。草稿全是装饰：没收下之前文档一个字都不变，停手的写出、自动保存与撤销历史都看不到它。
 *
 * - **一份草稿的三步**：`prompt`（还没有稿，宿主在写要求）、`streaming`（稿正在来：原文压淡，新稿接在下面）、`review`（逐字对照，
 *   几处改动各自能收能拒）。宿主的界面（指令卡、审阅条）放在 `host` 元素里，作为挂件排在草稿下面，真的占着正文的位置，后面的段落
 *   被推下去。`host` 里的事件不给 ProseMirror。
 * - **草稿盖着的原文改不了**：用户的输入落在上面时整个事务被拒（`filterTransaction`），否则对照会对不上。程序换的内容（重载、
 *   写回回填，`addToHistory: false`）与撤销不拦：拦了文档就与磁盘、历史脱节；它们动到这段原文时草稿作废，宿主从
 *   `inlineDraft()` 变成 null 知道。
 * - **收下是撤销历史里单独的一步**：写入的事务前后各封一次组（`closeHistory`），之前之后的打字都不并进来，Ctrl+Z 一步整个退回。
 */

import {Extension} from "@tiptap/core";
import type {Editor} from "@tiptap/core";
import {closeHistory} from "@tiptap/pm/history";
import {Fragment} from "@tiptap/pm/model";
import type {Mark, Node as PMNode, Schema} from "@tiptap/pm/model";
import {Plugin, PluginKey, TextSelection} from "@tiptap/pm/state";
import type {EditorState, Transaction} from "@tiptap/pm/state";
import {Decoration, DecorationSet} from "@tiptap/pm/view";
import type {EditorView} from "@tiptap/pm/view";

import {draftHunks, draftParagraphs} from "./draft-hunks";
import type {DraftHunk} from "./draft-hunks";
import {inProse, PROSE_INDENT_CLASS} from "./prose-indent";

/** 行内的原子节点（图片、表情、看不懂的标签）在交给模型的原文里读成这个字符，占一个位置。 */
export const DRAFT_ATOM = "\uFFFC";

export interface InlineDraftLabels {
    readonly accept: string;
    readonly reject: string;
}

/** 草稿改的是哪里：选中的一段原文，或在光标所在的段落后面写新的（所在段落是空的就写在那里）。 */
export type InlineDraftKind = "rewrite" | "insert";

export interface InlineDraftView {
    readonly kind: InlineDraftKind;
    readonly phase: "prompt" | "streaming" | "review";
    readonly text: string;
    /** 对照里的几处改动；写新稿时没有。 */
    readonly hunks: ReadonlyArray<{readonly id: number; readonly accepted: boolean}>;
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
    readonly host: HTMLElement;
    readonly labels: InlineDraftLabels;
}

interface PluginValue {
    readonly draft: DraftState | null;
    readonly decorations: DecorationSet;
}

type Meta =
    | {readonly type: "open"; readonly draft: DraftState}
    | {readonly type: "update"; readonly draft: Partial<DraftState>}
    | {readonly type: "toggle"; readonly hunk: number; readonly accepted: boolean}
    | {readonly type: "close"};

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

// ── 装饰 ──

/** 一段新稿的行内内容：`*心声*` 读成强调（中文的强调是楷体），别的写法当文字。 */
function inlineContent(schema: Schema, text: string, marks: readonly Mark[] = []): PMNode[] {
    const italic = schema.marks.italic;
    if (italic === undefined) return [schema.text(text, marks)];
    return text.split(/(\*[^*\n]+\*)/u).filter((part) => part !== "").map((part) => (/^\*[^*\n]+\*$/u.test(part) ? schema.text(part.slice(1, -1), italic.create().addToSet(marks)) : schema.text(part, marks)));
}

/** `prose`：插在正文里，新稿的段落和收下以后一样带首行缩进记号（`prose-indent.ts`）。 */
function addedBlock(view: EditorView, paragraphs: readonly string[], rejected: boolean, prose: boolean): HTMLElement {
    const element = document.createElement("div");
    element.className = "nb-inline-draft-added";
    if (rejected) element.dataset.rejected = "";
    for (const paragraph of paragraphs) {
        const line = document.createElement("p");
        if (prose) line.className = PROSE_INDENT_CLASS;
        const added = document.createElement("ins");
        added.className = "nb-inline-draft-add";
        for (const node of inlineContent(view.state.schema, paragraph)) {
            const emphasized = node.marks.length > 0;
            const target = emphasized ? added.appendChild(document.createElement("em")) : added;
            target.append(node.text!);
        }
        line.append(added);
        element.append(line);
    }
    return element;
}

function addedInline(text: string): HTMLElement {
    const element = document.createElement("ins");
    element.className = "nb-inline-draft-add";
    element.textContent = text;
    return element;
}

/** 一处改动末尾的“收下、不要”两颗小按钮。点过以后挂件重画，用键盘点的把焦点接到重画后的同一颗上。 */
function decideControl(view: EditorView, hunk: number, accepted: boolean, labels: InlineDraftLabels): HTMLElement {
    const element = document.createElement("span");
    element.className = "nb-inline-draft-decide";
    element.setAttribute("role", "group");
    element.dataset.inlineDraftHunk = String(hunk);
    for (const [choice, label, pressed] of [["accept", labels.accept, accepted], ["reject", labels.reject, !accepted]] as const) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.choice = choice;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-pressed", String(pressed));
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", (event) => {
            view.dispatch(view.state.tr.setMeta(inlineDraftKey, {type: "toggle", hunk, accepted: choice === "accept"} satisfies Meta).setMeta("addToHistory", false));
            if (event.detail === 0) view.dom.querySelector<HTMLElement>(`[data-inline-draft-hunk="${String(hunk)}"] [data-choice="${choice}"]`)?.focus();
        });
        element.append(button);
    }
    return element;
}

const WIDGET = {stopEvent: () => true, ignoreSelection: true} as const;

function decorationsOf(doc: PMNode, draft: DraftState): DecorationSet {
    const out: Decoration[] = [];
    const block = (at: number, key: string, paragraphs: readonly string[], rejected = false): void => {
        // 键里带上内容：同一个键的挂件 ProseMirror 不重画，流式的新稿就不会长。
        const prose = inProse(doc.resolve(at));
        out.push(Decoration.widget(at, (view) => addedBlock(view, paragraphs, rejected, prose), {...WIDGET, side: 1, key: `${key}:${String(rejected)}:${String(prose)}:${paragraphs.join("\n")}`}));
    };
    const last = textblockAt(doc, draft.to);
    const end = last?.end ?? doc.content.size;
    const paragraphs = draft.phase === "prompt" ? [] : draftParagraphs(draft.text);
    if (draft.kind === "insert") {
        // 空段落让位给新稿：否则稿子上面多出一个空行。
        if (last !== null && last.node.content.size === 0 && paragraphs.length > 0) out.push(Decoration.node(last.pos, last.end, {class: "nb-inline-draft-empty"}));
        if (paragraphs.length > 0) block(end, "draft", paragraphs);
    } else {
        const segments = segmentsOf(doc, draft.from, draft.to);
        const chosen = draft.phase === "prompt" ? "nb-markdown-held-selection" : draft.phase === "streaming" && paragraphs.length > 0 ? "nb-inline-draft-pending" : null;
        if (chosen !== null) for (const segment of segments) out.push(Decoration.inline(segment.from, segment.to, {class: chosen}));
        if (draft.phase !== "prompt") {
            for (const segment of segments) out.push(Decoration.node(segment.block, segment.block + doc.nodeAt(segment.block)!.nodeSize, {class: "nb-inline-draft-block"}));
        }
        if (draft.phase === "streaming" && paragraphs.length > 0) block(end, "draft", paragraphs);
        if (draft.phase === "review") {
            const deleted = (from: number, to: number): void => void out.push(Decoration.inline(from, to, {class: "nb-inline-draft-del", nodeName: "del"}));
            for (const hunk of draft.hunks) {
                const accepted = !draft.rejected.has(hunk.id);
                let tail = 0;
                for (const edit of hunk.edits) {
                    const base = segments[edit.segment]!.from;
                    tail = base + edit.to;
                    if (!accepted) continue;
                    if (edit.to > edit.from) deleted(base + edit.from, base + edit.to);
                    if (edit.insert !== "") out.push(Decoration.widget(tail, () => addedInline(edit.insert), {...WIDGET, side: 1, key: `add:${String(hunk.id)}:${edit.insert}`}));
                }
                if (hunk.removed !== null) {
                    const segment = segments[hunk.removed]!;
                    tail = segment.to;
                    if (accepted) deleted(segment.from, segment.to);
                }
                if (hunk.added !== null) {
                    const after = segments[hunk.added.after];
                    block(after === undefined ? segments[0]!.block : after.block + doc.nodeAt(after.block)!.nodeSize, `added:${String(hunk.id)}`, hunk.added.paragraphs, !accepted);
                    tail = after === undefined ? segments[0]!.from : after.to;
                }
                // 只有一处时不画：下面的审阅条收下或拒绝的就是它。
                if (draft.hunks.length > 1) out.push(Decoration.widget(tail, (view) => decideControl(view, hunk.id, accepted, draft.labels), {...WIDGET, side: 2, key: `decide:${String(hunk.id)}:${String(accepted)}`}));
            }
        }
    }
    out.push(Decoration.widget(end, draft.host, {...WIDGET, side: 9, key: "inline-draft-host"}));
    return DecorationSet.create(doc, out);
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
                    if (meta?.type === "close") return EMPTY;
                    if (value.draft === null) return value;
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
                return mapped(tr, draft) !== null;
            },
            props: {decorations: (state) => inlineDraftKey.getState(state)?.decorations},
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

/** 换上、加上的字带什么标记：被换掉的那段（只加时是它两边）从头到尾都有的才带，强调与批注不会漫到旁边的字上。 */
function marksFor(doc: PMNode, from: number, to: number): readonly Mark[] {
    const [first, last] = to > from ? [doc.nodeAt(from), doc.nodeAt(to - 1)] : [doc.resolve(from).nodeBefore, doc.resolve(from).nodeAfter];
    return first === null || last === null ? [] : first.marks.filter((mark) => mark.isInSet(last.marks));
}

const draftOf = (state: EditorState): DraftState | null => inlineDraftKey.getState(state)?.draft ?? null;
const send = (editor: Editor, meta: Meta): void => editor.view.dispatch(editor.state.tr.setMeta(inlineDraftKey, meta).setMeta("addToHistory", false));

/** 此刻的草稿；没有（没开、收下了、作废了）为 null。 */
export function inlineDraft(state: EditorState): InlineDraftView | null {
    const draft = draftOf(state);
    return draft === null ? null : {kind: draft.kind, phase: draft.phase, text: draft.text, hunks: draft.hunks.map((hunk) => ({id: hunk.id, accepted: !draft.rejected.has(hunk.id)}))};
}

/**
 * 从此刻的选区开草稿：选着文字是改写，只有光标（或 `kind` 指定）是写新稿。选区里没有文字、光标不在段落里时不开，返回 false。
 * 已有的草稿被换掉。
 */
export function openInlineDraft(editor: Editor, options: {readonly host: HTMLElement; readonly labels: InlineDraftLabels; readonly kind?: InlineDraftKind}): boolean {
    const {doc, selection} = editor.state;
    const kind = options.kind ?? (selection.empty ? "insert" : "rewrite");
    const common = {phase: "prompt", text: "", hunks: [], rejected: new Set<number>(), host: options.host, labels: options.labels} as const;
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
    send(editor, {type: "update", draft: {phase: "prompt", text: "", hunks: [], rejected: new Set()}});
}

/** 稿正在来：`text` 是到此刻为止的全文。 */
export function streamInlineDraft(editor: Editor, text: string): void {
    send(editor, {type: "update", draft: {phase: "streaming", text, hunks: [], rejected: new Set()}});
}

/** 稿齐了，画成对照，每处都先当收下。返回有没有可收的东西：改稿与原文一字不差时为 false。 */
export function reviewInlineDraft(editor: Editor, text: string): boolean {
    const draft = draftOf(editor.state);
    if (draft === null) return false;
    if (draft.kind === "insert") {
        send(editor, {type: "update", draft: {phase: "review", text}});
        return draftParagraphs(text).length > 0;
    }
    const segments = segmentsOf(editor.state.doc, draft.from, draft.to);
    const block = textblockAt(editor.state.doc, draft.to)!;
    const hunks = draftHunks(segments.map((segment) => segment.text), text, draft.to < block.end - 1);
    send(editor, {type: "update", draft: {phase: "review", text, hunks, rejected: new Set()}});
    return hunks.length > 0;
}

/** 收掉草稿，文档不变。 */
export function closeInlineDraft(editor: Editor): void {
    if (draftOf(editor.state) !== null) send(editor, {type: "close"});
}

/** 把收下的几处一次写进文档，成为撤销历史里单独的一步；一处都没收下（或草稿已经作废）时文档不变，返回 false。 */
export function applyInlineDraft(editor: Editor): boolean {
    const {state} = editor;
    const draft = draftOf(state);
    if (draft === null || draft.phase !== "review") return false;
    const {doc, schema} = state;
    const paragraph = schema.nodes.paragraph!;
    const blocks = (paragraphs: readonly string[]): Fragment => Fragment.from(paragraphs.map((text) => paragraph.create(null, inlineContent(schema, text))));
    const tr = closeHistory(state.tr);
    if (draft.kind === "insert") {
        const paragraphs = draftParagraphs(draft.text);
        if (paragraphs.length === 0) return false;
        const target = textblockAt(doc, draft.to)!;
        const content = blocks(paragraphs);
        const start = target.node.content.size === 0 ? target.pos : target.end;
        tr.replaceWith(start, target.end, content);
        tr.setSelection(TextSelection.near(tr.doc.resolve(start + content.size), -1));
    } else {
        const segments = segmentsOf(doc, draft.from, draft.to);
        const hunks = draft.hunks.filter((hunk) => !draft.rejected.has(hunk.id));
        if (hunks.length === 0) return false;
        // 从后往前改，前面的位置一直有效。同一段里“后面加的段”排在这一段的末尾之后，先做。
        const steps: Array<{readonly at: number; readonly run: () => void}> = [];
        for (const hunk of hunks) {
            for (const edit of hunk.edits) {
                const from = segments[edit.segment]!.from + edit.from;
                const to = segments[edit.segment]!.from + edit.to;
                const marks = marksFor(doc, from, to);
                steps.push({at: from, run: () => void (edit.insert === "" ? tr.delete(from, to) : tr.replaceWith(from, to, schema.text(edit.insert, marks)))});
            }
            if (hunk.removed !== null) {
                const segment = segments[hunk.removed]!;
                steps.push({at: segment.from, run: () => removeSegment(tr, segment)});
            }
            if (hunk.added !== null) {
                const after = segments[hunk.added.after];
                const at = after === undefined ? segments[0]!.block : after.block + doc.nodeAt(after.block)!.nodeSize;
                const {paragraphs} = hunk.added;
                steps.push({at, run: () => void tr.insert(at, blocks(paragraphs))});
            }
        }
        for (const step of steps.sort((a, b) => b.at - a.at)) step.run();
        tr.setSelection(TextSelection.near(tr.doc.resolve(tr.mapping.map(draft.to)), -1));
    }
    editor.view.dispatch(tr.setMeta(inlineDraftKey, {type: "close"} satisfies Meta).setMeta("preventAutolink", true));
    // 再封一次：接着打的字另起一步。没有改动的事务只影响历史的分组。
    editor.view.dispatch(closeHistory(editor.state.tr));
    return true;
}
