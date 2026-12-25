/**
 * 文内查找与替换：查找的文字、命中的位置与当前是哪一处都在插件状态里，命中画成装饰。查找框归宿主，它调这里的函数、读 `findState`。
 *
 * 命中按文字块找，不跨段。块里的非文字节点（图片、换行）在查找用的字符串里各占同样长的占位字符，所以字符串里的下标加块的起点就是
 * 文档位置，也不会把节点两边的字连起来命中。
 */

import {Extension} from "@tiptap/core";
import type {Editor} from "@tiptap/core";
import {closeHistory} from "@tiptap/pm/history";
import type {Node as PMNode} from "@tiptap/pm/model";
import {Plugin, PluginKey, TextSelection} from "@tiptap/pm/state";
import type {EditorState, Transaction} from "@tiptap/pm/state";
import {Decoration, DecorationSet} from "@tiptap/pm/view";

export interface FindMatch {
    readonly from: number;
    readonly to: number;
}

interface FindOptions {
    readonly query: string;
    readonly matchCase: boolean;
}

export interface FindState extends FindOptions {
    readonly matches: ReadonlyArray<FindMatch>;
    /** 当前是第几处，从 0 起；没有命中为 -1。 */
    readonly current: number;
}

interface PluginState extends FindState {
    /** 从这里往后数的第一处是当前的那处：继续打字缩小范围、正文变了重找时，当前的那处不乱跳。 */
    readonly origin: number;
    readonly decorations: DecorationSet;
}

type FindMeta = {readonly set: FindOptions & {readonly origin: number}} | {readonly go: number};

const findKey = new PluginKey<PluginState>("markdownFind");
const EMPTY: PluginState = {query: "", matchCase: false, matches: [], current: -1, origin: 0, decorations: DecorationSet.empty};

export const FIND_CLASS = "nb-markdown-find";
export const FIND_CURRENT_CLASS = "nb-markdown-find-current";

/** 非文字节点的占位（对象替换字符）；查找的文字里有它时什么也找不到。 */
const FILLER = "\u{FFFC}";

/** 逐字变小写：少数字母变小写后变长（例如 İ），留原样，下标才不会错位。 */
const fold = (text: string): string => [...text].map((char) => {
    const lower = char.toLowerCase();
    return lower.length === char.length ? lower : char;
}).join("");

/** 文字块的内容，每个文档位置一个字符。 */
function textOf(block: PMNode): string {
    let text = "";
    block.forEach((child) => {
        if (child.isText) text += child.text ?? "";
        else if (child.isLeaf) text += FILLER.repeat(child.nodeSize);
        else text += FILLER + textOf(child) + FILLER;
    });
    return text;
}

function search(doc: PMNode, {query, matchCase}: FindOptions): FindMatch[] {
    if (query === "" || query.includes(FILLER)) return [];
    const needle = matchCase ? query : fold(query);
    const matches: FindMatch[] = [];
    doc.descendants((node, position) => {
        if (!node.isTextblock) return true;
        const text = matchCase ? textOf(node) : fold(textOf(node));
        for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) {
            const from = position + 1 + at;
            matches.push({from, to: from + needle.length});
        }
        return false;
    });
    return matches;
}

function decorate(doc: PMNode, matches: ReadonlyArray<FindMatch>, current: number): DecorationSet {
    if (matches.length === 0) return DecorationSet.empty;
    return DecorationSet.create(doc, matches.map(({from, to}, index) => Decoration.inline(from, to, {class: index === current ? `${FIND_CLASS} ${FIND_CURRENT_CLASS}` : FIND_CLASS})));
}

function found(doc: PMNode, options: FindOptions, origin: number): PluginState {
    const matches = search(doc, options);
    // 往后没有了就从头数。
    const next = matches.findIndex((match) => match.from >= origin);
    const current = matches.length === 0 ? -1 : Math.max(next, 0);
    return {query: options.query, matchCase: options.matchCase, matches, current, origin, decorations: decorate(doc, matches, current)};
}

export const MarkdownFind = Extension.create({
    name: "markdownFind",
    addProseMirrorPlugins() {
        return [new Plugin<PluginState>({
            key: findKey,
            state: {
                init: () => EMPTY,
                apply(tr, state) {
                    const meta = tr.getMeta(findKey) as FindMeta | undefined;
                    if (meta !== undefined && "set" in meta) return meta.set.query === "" ? EMPTY : found(tr.doc, meta.set, meta.set.origin);
                    if (state.query === "") return state;
                    const origin = tr.mapping.map(state.origin);
                    if (tr.docChanged) return found(tr.doc, state, origin);
                    if (meta === undefined) return state;
                    return {...state, current: meta.go, origin: state.matches[meta.go]?.from ?? origin, decorations: decorate(tr.doc, state.matches, meta.go)};
                },
            },
            props: {decorations: (state) => findKey.getState(state)?.decorations},
        })];
    },
});

const stateIn = (state: EditorState): PluginState => findKey.getState(state) ?? EMPTY;
const currentIn = (state: EditorState): FindMatch | null => {
    const {matches, current} = stateIn(state);
    return matches[current] ?? null;
};
const send = (editor: Editor, meta: FindMeta): void => editor.view.dispatch(editor.state.tr.setMeta(findKey, meta).setMeta("addToHistory", false));

export function findState(editor: Editor): FindState {
    return stateIn(editor.state);
}

/** 找这段文字；`origin` 是从哪个位置往后数第一处，不给时沿用上次的（继续打字、切换大小写）。空文字等于 `clearFind`。 */
export function setFind(editor: Editor, options: FindOptions, origin?: number): void {
    send(editor, {set: {...options, origin: origin ?? stateIn(editor.state).origin}});
}

export function clearFind(editor: Editor): void {
    if (stateIn(editor.state) !== EMPTY) send(editor, {set: {query: "", matchCase: false, origin: 0}});
}

/** 下一处（1）或上一处（-1），到头从另一端接着；没有命中时返回 false。 */
export function moveFind(editor: Editor, step: 1 | -1): boolean {
    const {matches, current} = stateIn(editor.state);
    if (matches.length === 0) return false;
    send(editor, {go: (current + step + matches.length) % matches.length});
    return true;
}

/** 把光标放到当前这一处的前面，不要焦点；光标在哪里，收起的提示块就在哪里展开。 */
export function placeCaretAtFound(editor: Editor): void {
    const match = currentIn(editor.state);
    if (match === null || editor.state.selection.from === match.from) return;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, match.from)).setMeta("addToHistory", false));
}

/** 选中当前这一处；没有命中时返回 false，选区不动。 */
export function selectFound(editor: Editor): boolean {
    const match = currentIn(editor.state);
    if (match === null) return false;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, match.from, match.to)));
    return true;
}

/** 替换自成一步撤销，不和半秒内刚敲的字并在一起；也不让自动链接给换上的字加链接。 */
const ownStep = (editor: Editor): Transaction => closeHistory(editor.state.tr).setMeta("preventAutolink", true);

/** 换掉一处：新的字沿用原来那几个字的格式。 */
function replaceIn(tr: Transaction, {from, to}: FindMatch, text: string): void {
    if (text === "") tr.delete(from, to);
    else tr.insertText(text, from, to);
}

/** 替换当前这一处，当前移到它后面的下一处；没有命中或只读时返回 false。 */
export function replaceFound(editor: Editor, text: string): boolean {
    const match = currentIn(editor.state);
    if (match === null || !editor.isEditable) return false;
    const tr = ownStep(editor);
    replaceIn(tr, match, text);
    // 从换上的字后面接着数：换上的字里又有要找的字时不会原地打转。
    tr.setMeta(findKey, {set: {...pick(stateIn(editor.state)), origin: match.from + text.length}} satisfies FindMeta);
    editor.view.dispatch(tr);
    return true;
}

/** 替换全部，返回换了几处；一次撤销全部还原。 */
export function replaceAllFound(editor: Editor, text: string): number {
    const {matches} = stateIn(editor.state);
    if (matches.length === 0 || !editor.isEditable) return 0;
    const tr = ownStep(editor);
    // 从后往前换，前面的位置不用跟着算。
    for (const match of [...matches].reverse()) replaceIn(tr, match, text);
    editor.view.dispatch(tr);
    return matches.length;
}

const pick = ({query, matchCase}: FindOptions): FindOptions => ({query, matchCase});
