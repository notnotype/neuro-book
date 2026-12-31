/**
 * 接在正文后面的整章新稿（docs/specs/workbench/inline-ai.md 的“整章的稿”）：画在稿纸上、不进文档，画法与接着写的改稿（`inline-draft.ts`）
 * 相同。写进文件的不是编辑器，是写作服务端；正文带着这一稿重新读入时，宿主用 `landChapterDraft` 让它在原处变成正文。
 *
 * 和行内改稿不同的三处：它不拦作者打字，作者改了前面的正文，稿照样跟在末尾；一次一份；一段一个装饰，写长了也只重画正在写的那一段。
 */

import {Extension} from "@tiptap/core";
import type {Editor} from "@tiptap/core";
import type {Node as PMNode} from "@tiptap/pm/model";
import {Plugin, PluginKey, Selection} from "@tiptap/pm/state";
import type {EditorState, Transaction} from "@tiptap/pm/state";
import {Decoration, DecorationSet} from "@tiptap/pm/view";

import {draftLines, plainText, readDraft} from "./draft-voice";
import type {DraftText} from "./draft-voice";
import {addedElement, inkIn, issue, paragraphsElement, partsOf} from "./inline-draft";
import type {InkDraft} from "./inline-draft";
import {inProse} from "./prose-indent";

export interface ChapterDraftPaint {
    /** 此刻画到的全文。 */
    readonly text: string;
    /** 稿正在来：末尾有竖线，最后几个字由淡到实。 */
    readonly writing: boolean;
    /**
     * 上一稿断在这几个字上（Markdown）：正文还停在这里时头一行接在同一段里，作者在后面接着写了、改过了就另起一段。一律另起一段为 null。
     */
    readonly joinsAfter: string | null;
    /** 不画笔的颜色，读着就是收下以后的样子。 */
    readonly plain: boolean;
}

interface Painted extends ChapterDraftPaint {
    readonly id: number;
}
interface PluginValue {
    readonly paint: Painted | null;
    readonly decorations: DecorationSet;
}

const chapterDraftKey = new PluginKey<PluginValue>("markdownChapterDraft");
const NOTHING: PluginValue = {paint: null, decorations: DecorationSet.empty};

const squeeze = (text: string): string => text.replace(/[\s\u3000]+/gu, "");
/** 正文最后写着字的那一段末尾；它不停在 `tail` 上时为 null。后面空着的几段不算。 */
function stoppedAt(doc: PMNode, tail: string): number | null {
    let [at, index] = [doc.content.size, doc.childCount - 1];
    while (index > 0 && doc.child(index).isTextblock && doc.child(index).content.size === 0) at -= doc.child(index--).nodeSize;
    const block = index < 0 ? null : doc.child(index);
    const words = squeeze(draftLines(readDraft(tail)).at(-1)?.text ?? "");
    return block?.isTextblock === true && words !== "" && squeeze(block.textContent).endsWith(words) ? at - 1 : null;
}

function decorationsOf(doc: PMNode, paint: Painted): DecorationSet {
    const {text, writing, joinsAfter, plain} = paint;
    const draft: InkDraft = {id: paint.id, phase: writing ? "streaming" : "review", plain, labels: {keepOriginal: "", takeChange: ""}};
    const written = draftLines(readDraft(text, {writing}));
    const lines = written.length === 0 && writing ? [plainText("")] : written;
    const end = doc.content.size;
    const last = doc.lastChild;
    const indent = inProse(doc.resolve(end));
    const out: Decoration[] = [];
    // 空章、末尾空着的一段让给新稿，收下以后就是这样。
    if (last !== null && last.type.name === "paragraph" && last.content.size === 0) out.push(Decoration.node(end - last.nodeSize, end, {class: "nb-inline-draft-blank"}));
    const inline = joinsAfter === null ? null : stoppedAt(doc, joinsAfter);
    const keyOf = (line: DraftText, index: number, live: boolean): string => `chapter:${String(paint.id)}:${String(index)}:${String(live)}:${String(plain)}:${line.styles.some((style) => style !== 0) ? line.styles.join("") : ""}:${line.text}`;
    lines.forEach((line, index) => {
        const live = writing && index === lines.length - 1;
        const element = (): HTMLElement => addedElement(null, partsOf(line), draft, live);
        const spec = {ignoreSelection: true, stopEvent: () => true, key: keyOf(line, index, live)};
        if (index === 0 && inline !== null) out.push(Decoration.widget(inline, element, {...spec, side: 1}));
        else out.push(Decoration.widget(end, () => paragraphsElement([line], indent, element), {...spec, side: 1}));
    });
    return DecorationSet.create(doc, out);
}
const valueOf = (doc: PMNode, paint: Painted | null): PluginValue => (paint === null ? NOTHING : {paint, decorations: decorationsOf(doc, paint)});
const paintOf = (state: EditorState): Painted | null => chapterDraftKey.getState(state)?.paint ?? null;

export const MarkdownChapterDraft = Extension.create({
    name: "markdownChapterDraft",
    addProseMirrorPlugins() {
        return [new Plugin<PluginValue>({
            key: chapterDraftKey,
            state: {
                init: () => NOTHING,
                apply(tr, value) {
                    const next = tr.getMeta(chapterDraftKey) as {readonly paint: Painted | null} | undefined;
                    if (next !== undefined) return valueOf(tr.doc, next.paint);
                    return tr.docChanged ? valueOf(tr.doc, value.paint) : value;
                },
            },
            props: {decorations: (state) => chapterDraftKey.getState(state)?.decorations},
        })];
    },
});

/** 画上、换掉或收掉（null）这份稿；文档不变。 */
export function paintChapterDraft(editor: Editor, next: ChapterDraftPaint | null): void {
    const {state} = editor;
    const now = paintOf(state);
    if (next === null ? now === null : now !== null && now.text === next.text && now.writing === next.writing && now.joinsAfter === next.joinsAfter && now.plain === next.plain) return;
    const paint = next === null ? null : {text: next.text, writing: next.writing, joinsAfter: next.joinsAfter, plain: next.plain, id: now?.id ?? issue()};
    editor.view.dispatch(state.tr.setMeta(chapterDraftKey, {paint}).setMeta("addToHistory", false));
}

/** 画着的稿：号与正文末尾的位置，宿主的浮层按它们认。没画为 null。 */
export function chapterDraftAt(state: EditorState): {readonly id: number; readonly from: number; readonly to: number} | null {
    const paint = paintOf(state);
    if (paint === null) return null;
    const at = Selection.atEnd(state.doc).to;
    return {id: paint.id, from: at, to: at};
}

/** `source`（正文的新原文）是不是把画着的这一稿写进去了：`whole` 是这一稿的全文，画出来的可能还没放完。没画着稿时都不是。 */
export function chapterDraftLands(state: EditorState, source: string, whole: string): boolean {
    const text = squeeze(whole);
    return text !== "" && paintOf(state) !== null && squeeze(source).endsWith(text);
}

/** 这个事务把画着的稿换成了正文：收掉装饰，新字慢慢干成正文的墨色。`before` 是事务之前的文档。 */
export function landChapterDraft(tr: Transaction, before: PMNode): Transaction {
    const last = before.lastChild;
    // 末尾是空段时那一段被稿子占了。
    const from = last !== null && last.isTextblock && last.content.size === 0 ? before.content.size - last.nodeSize : Selection.atEnd(before).to;
    return inkIn(tr, tr.mapping.map(from, -1), tr.doc.content.size).setMeta(chapterDraftKey, {paint: null});
}
