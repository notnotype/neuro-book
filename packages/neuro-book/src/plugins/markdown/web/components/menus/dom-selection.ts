/**
 * 按快捷键那一刻，让编辑器的选区跟上浏览器的。
 *
 * ProseMirror 靠 `selectionchange` 得知作者选了什么，而这个事件是排队发的：机器忙时按住 Shift 选完字立刻按快捷键，浏览器里已经选中，
 * `editor.state.selection` 还是空的或只有前几个字。要按选区决定做什么的快捷键先调它，否则会改错范围，或把“改写”当成“接着写”。
 */
import type {Editor} from "@tiptap/core";
import {TextSelection} from "@tiptap/pm/state";

export function catchUpSelection(editor: Editor): void {
    const {view, state} = editor;
    // 选中整块、整格时浏览器里的选区不等于编辑器的选区，照编辑器的。
    if (!(state.selection instanceof TextSelection)) return;
    const range = view.dom.ownerDocument.getSelection();
    if (range === null || range.anchorNode === null || range.focusNode === null) return;
    if (!view.dom.contains(range.anchorNode) || !view.dom.contains(range.focusNode)) return;
    const anchor = view.posAtDOM(range.anchorNode, range.anchorOffset);
    const head = view.posAtDOM(range.focusNode, range.focusOffset);
    if (anchor === state.selection.anchor && head === state.selection.head) return;
    const next = TextSelection.between(state.doc.resolve(anchor), state.doc.resolve(head));
    if (!next.eq(state.selection)) view.dispatch(state.tr.setSelection(next));
}
