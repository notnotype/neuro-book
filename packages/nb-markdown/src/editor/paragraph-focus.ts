/**
 * “只亮当前段”要的标记：选区碰到的顶层块与它前后各一块带上类名，亮暗由宿主的样式画。缺省关着，不加任何装饰。
 *
 * 开关记在编辑器实例上（`editor.storage`），不在编辑状态里：宿主换文档时整个换掉编辑状态，开着的仍然开着。
 */

import {Extension} from "@tiptap/core";
import type {Editor} from "@tiptap/core";
import type {EditorState} from "@tiptap/pm/state";
import {Plugin, PluginKey} from "@tiptap/pm/state";
import {Decoration, DecorationSet} from "@tiptap/pm/view";

/** 选区所在的顶层块；多选时是选区碰到的每一块。 */
export const PARAGRAPH_HERE_CLASS = "nb-paragraph-here";
/** 紧挨着它们的前后各一块。 */
export const PARAGRAPH_NEAR_CLASS = "nb-paragraph-near";

interface ParagraphFocusStorage {
    enabled: boolean;
}

declare module "@tiptap/core" {
    interface Storage {
        paragraphFocus: ParagraphFocusStorage;
    }
}

const key = new PluginKey("nbMarkdownParagraphFocus");

function decorate(state: EditorState): DecorationSet {
    const {doc, selection} = state;
    const last = doc.childCount - 1;
    const first = Math.min(selection.$from.index(0), last);
    const end = Math.min(selection.$to.index(0), last);
    if (last < 0) return DecorationSet.empty;
    const marks: Decoration[] = [];
    let position = 0;
    for (let index = 0; index <= Math.min(end + 1, last); index += 1) {
        const node = doc.child(index);
        if (index >= first - 1) marks.push(Decoration.node(position, position + node.nodeSize, {class: index >= first && index <= end ? PARAGRAPH_HERE_CLASS : PARAGRAPH_NEAR_CLASS}));
        position += node.nodeSize;
    }
    return DecorationSet.create(doc, marks);
}

export const MarkdownParagraphFocus = Extension.create<Record<string, never>, ParagraphFocusStorage>({
    name: "paragraphFocus",

    addStorage() {
        return {enabled: false};
    },

    addProseMirrorPlugins() {
        const {storage} = this;
        return [new Plugin({key, props: {decorations: (state) => (storage.enabled ? decorate(state) : null)}})];
    },
});

/** 开关“只亮当前段”的标记；不改文档、不进撤销历史。 */
export function setParagraphFocus(editor: Editor, enabled: boolean): void {
    if (editor.storage.paragraphFocus.enabled === enabled) return;
    editor.storage.paragraphFocus.enabled = enabled;
    editor.view.dispatch(editor.state.tr.setMeta(key, enabled).setMeta("addToHistory", false));
}
