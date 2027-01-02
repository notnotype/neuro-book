/**
 * 画在稿纸上、不进文档的整章新稿（docs/specs/workbench/inline-ai.md 的“整章的稿”）：正在写的、写好没定的、作者翻看的别的版，都是平常的墨色，
 * 读着就是用了以后的样子。接着写的画在正文后面；换掉在用那一版的，把那一段藏起来、画在它的位置上。写进文件的不是编辑器，是写作服务端；正文
 * 带着这一稿重新读入时，宿主用 `landChapterDraft` 让它在原处变成正文。
 *
 * 和行内改稿不同的三处：不拦作者改别处的字；一次一份；一段一个装饰，写长了也只重画正在写的那一段。藏起来的那一段作者看不见，改不到它：会动到它
 * 的键入一律不收，撤销与别处来的修改照常。
 */

import {Extension} from "@tiptap/core";
import type {Editor} from "@tiptap/core";
import type {Node as PMNode} from "@tiptap/pm/model";
import {Plugin, PluginKey} from "@tiptap/pm/state";
import type {EditorState, Transaction} from "@tiptap/pm/state";
import {Decoration, DecorationSet} from "@tiptap/pm/view";

import {draftLines, plainText, readDraft} from "./draft-voice";
import type {DraftText} from "./draft-voice";
import {addedElement, issue, paragraphsElement, partsOf} from "./inline-draft";
import type {InkDraft} from "./inline-draft";
import {inProse} from "./prose-indent";

/** 让开的是正文里哪里：整章，或照原文读出来的这几段（`doc`），`near` 是它在原文里大约从第几个字符起，同样的字有几处时取最近的。 */
export type ChapterDraftCovers = "whole" | {readonly doc: PMNode; readonly near: number};

export interface ChapterDraftPaint {
    /** 此刻画到的全文。 */
    readonly text: string;
    /** 稿正在来：末尾有竖线，最后几个字由淡到实。 */
    readonly writing: boolean;
    /** 稿正在来、还没有字时写在那里的一句。 */
    readonly waiting: string;
    /**
     * 上一稿断在这几个字上（Markdown）：正文还停在这里时头一行接在同一段里，作者在后面接着写了、改过了就另起一段。一律另起一段为 null。
     */
    readonly joinsAfter: string | null;
    /** 画在哪一段的位置上；接在正文后面为 null。在正文里找不到那一段时也画在后面。 */
    readonly covers: ChapterDraftCovers | null;
}

interface Range {
    readonly from: number;
    readonly to: number;
}
interface Painted extends ChapterDraftPaint {
    readonly id: number;
    /** 藏起来的那一段此刻在哪，跟着作者在别处的修改走。 */
    readonly hidden: Range | null;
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

/** 文档里每一个不是空白的字，与它的位置。 */
function lettersOf(doc: PMNode): {readonly text: string; readonly at: readonly number[]} {
    let text = "";
    const at: number[] = [];
    doc.descendants((node, pos) => {
        if (!node.isText) return;
        for (let index = 0; index < node.text!.length; index += 1) {
            const char = node.text![index]!;
            if (/[\s\u3000]/u.test(char)) continue;
            text += char;
            at.push(pos + index);
        }
    });
    return {text, at};
}
/** `covers` 说的那一段在 `doc` 里从哪到哪：只比字，不比空白与写法；头尾正好是整段的连段一起算。找不到为 null。 */
function locate(doc: PMNode, covers: ChapterDraftCovers): Range | null {
    if (covers === "whole") return doc.textContent.trim() === "" ? null : {from: 0, to: doc.content.size};
    const wanted = lettersOf(covers.doc).text;
    if (wanted === "") return null;
    const {text, at} = lettersOf(doc);
    let best = -1;
    for (let found = text.indexOf(wanted); found !== -1; found = text.indexOf(wanted, found + 1)) {
        if (best === -1 || Math.abs(found - covers.near) < Math.abs(best - covers.near)) best = found;
    }
    if (best === -1) return null;
    const [first, last] = [at[best]!, at[best + wanted.length - 1]! + 1];
    const [$first, $last] = [doc.resolve(first), doc.resolve(last)];
    const startsBlock = best === 0 || at[best - 1]! < $first.before(1);
    const endsBlock = best + wanted.length === at.length || at[best + wanted.length]! >= $last.after(1);
    return {from: startsBlock ? $first.before(1) : first, to: endsBlock ? $last.after(1) : last};
}
function hiddenDecorations(doc: PMNode, {from, to}: Range): Decoration[] {
    const out: Decoration[] = [];
    doc.forEach((node, offset) => {
        const end = offset + node.nodeSize;
        if (end <= from || offset >= to) return;
        if (offset >= from && end <= to) out.push(Decoration.node(offset, end, {class: "nb-chapter-draft-covered"}));
        else out.push(Decoration.inline(Math.max(from, offset + 1), Math.min(to, end - 1), {class: "nb-chapter-draft-covered"}));
    });
    return out;
}

function decorationsOf(doc: PMNode, paint: Painted): DecorationSet {
    const {text, writing, waiting, joinsAfter, hidden} = paint;
    const draft: InkDraft = {id: paint.id, phase: writing ? "streaming" : "review", plain: true, labels: {keepOriginal: "", takeChange: ""}};
    const written = draftLines(readDraft(text, {writing}));
    const lines = written.length === 0 && writing ? [plainText("")] : written;
    const out: Decoration[] = hidden === null ? [] : hiddenDecorations(doc, hidden);
    const last = doc.lastChild;
    // 空章、末尾空着的一段让给新稿，用了以后就是这样。
    if (hidden === null && last !== null && last.type.name === "paragraph" && last.content.size === 0) out.push(Decoration.node(doc.content.size - last.nodeSize, doc.content.size, {class: "nb-inline-draft-blank"}));
    // 头一行接在哪个字后面：那一段从段中间起，或上一稿断在半句。
    const inside = hidden !== null && doc.resolve(hidden.from).depth > 0 ? hidden.from : null;
    const inline = hidden === null ? (joinsAfter === null ? null : stoppedAt(doc, joinsAfter)) : inside;
    const place = hidden === null ? doc.content.size : inside === null ? hidden.from : doc.resolve(inside).after(1);
    const indent = inProse(doc.resolve(place));
    const keyOf = (line: DraftText, index: number, live: boolean): string => `chapter:${String(paint.id)}:${String(index)}:${String(live)}:${line.styles.some((style) => style !== 0) ? line.styles.join("") : ""}:${line.text}`;
    lines.forEach((line, index) => {
        const live = writing && index === lines.length - 1;
        const element = (): HTMLElement => {
            const ink = addedElement(null, partsOf(line), draft, live);
            ink.dataset.chapterInk = "";
            if (written.length === 0) ink.dataset.waiting = waiting;
            return ink;
        };
        const spec = {ignoreSelection: true, stopEvent: () => true, key: keyOf(line, index, live)};
        // 稿从藏着的那一段前面画起，接在正文后面的画在最后。
        const side = hidden === null ? 1 : -1;
        if (index === 0 && inline !== null) out.push(Decoration.widget(inline, element, {...spec, side}));
        else out.push(Decoration.widget(place, () => paragraphsElement([line], indent, element), {...spec, side: inside === null ? side : 1}));
    });
    return DecorationSet.create(doc, out);
}
const valueOf = (doc: PMNode, paint: Painted | null): PluginValue => (paint === null ? NOTHING : {paint, decorations: decorationsOf(doc, paint)});
/** 作者在别处改了字，藏着的那一段跟着挪；整个没了（撤销、换成了别的）就不再藏。 */
function follow(paint: Painted, tr: Transaction): Painted {
    if (paint.hidden === null) return paint;
    if (paint.covers === "whole") return {...paint, hidden: locate(tr.doc, "whole")};
    const [from, to] = [tr.mapping.map(paint.hidden.from, 1), tr.mapping.map(paint.hidden.to, -1)];
    return {...paint, hidden: from < to ? {from, to} : null};
}
/** 藏着的那一段一个字、一处写法都没动。 */
function untouched(before: PMNode, tr: Transaction, {from, to}: Range): boolean {
    const now = {from: tr.mapping.map(from, 1), to: tr.mapping.map(to, -1)};
    return now.from <= now.to && before.slice(from, to).eq(tr.doc.slice(now.from, now.to));
}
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
                    return tr.docChanged ? valueOf(tr.doc, value.paint === null ? null : follow(value.paint, tr)) : value;
                },
            },
            // 撤销（带着历史插件自己的标记）、宿主换正文（不进历史）、这一稿变成正文照常：那不是作者在改看不见的字。
            filterTransaction(tr, state) {
                const hidden = paintOf(state)?.hidden ?? null;
                return hidden === null || !tr.docChanged || tr.getMeta(chapterDraftKey) !== undefined || tr.getMeta("addToHistory") === false || tr.getMeta("history$") !== undefined || untouched(state.doc, tr, hidden);
            },
            props: {decorations: (state) => chapterDraftKey.getState(state)?.decorations},
        })];
    },
});

/** 画上、换掉或收掉（null）这份稿；文档不变。 */
export function paintChapterDraft(editor: Editor, next: ChapterDraftPaint | null): void {
    const {state} = editor;
    const now = paintOf(state);
    if (next === null ? now === null : now !== null && now.text === next.text && now.writing === next.writing && now.joinsAfter === next.joinsAfter && now.covers === next.covers) return;
    const paint: Painted | null = next === null ? null : {...next, id: now?.id ?? issue(), hidden: next.covers === null ? null : now !== null && now.covers === next.covers ? now.hidden : locate(state.doc, next.covers)};
    editor.view.dispatch(state.tr.setMeta(chapterDraftKey, {paint}).setMeta("addToHistory", false));
}

/** 稿纸上此刻画着稿。 */
export const chapterDraftShown = (state: EditorState): boolean => paintOf(state) !== null;

/** 画着的稿让正文里的一段藏了起来：那一段后面的字跟着稿的长短挪，稿放着字时正文没变也在挪。 */
export const chapterDraftCovers = (state: EditorState): boolean => paintOf(state)?.hidden != null;

/** `source`（正文的新原文）是不是把画着的这一稿写进去了：`whole` 是这一稿的全文，画出来的可能还没放完。没画着稿时都不是。 */
export function chapterDraftLands(state: EditorState, source: string, whole: string): boolean {
    const paint = paintOf(state);
    const text = squeeze(whole);
    if (text === "" || paint === null) return false;
    return paint.hidden === null ? squeeze(source).endsWith(text) : squeeze(source).includes(text);
}

/** 这个事务把画着的稿换成了正文：收掉装饰。两边的字与墨色一样，看着没有动。 */
export const landChapterDraft = (tr: Transaction): Transaction => tr.setMeta(chapterDraftKey, {paint: null});
