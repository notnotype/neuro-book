/** “只亮当前段”的标记（`paragraph-focus.ts`）：真实语言与真实 Tiptap，判据是正文里带着类名的块。 */
import {Editor} from "@tiptap/core";
import {undoDepth} from "@tiptap/pm/history";
import {EditorState} from "@tiptap/pm/state";
import {afterEach, describe, expect, it} from "vitest";

import {codecFor, defaultMarkdownLanguage} from "../language";
import {MarkdownParagraphFocus, PARAGRAPH_HERE_CLASS, PARAGRAPH_NEAR_CLASS, setParagraphFocus} from "./paragraph-focus";

const editors: Editor[] = [];
afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
});

const language = defaultMarkdownLanguage();

function open(markdown: string): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = new Editor({element, extensions: [...language.extensions, MarkdownParagraphFocus]});
    editors.push(editor);
    editor.view.updateState(EditorState.create({doc: codecFor(editor.schema, language).read(markdown).doc, plugins: editor.state.plugins}));
    return editor;
}

const painted = (editor: Editor): Record<"here" | "near", string[]> => {
    const texts = (name: string): string[] => [...editor.view.dom.querySelectorAll(`.${name}`)].map((element) => element.textContent ?? "");
    return {here: texts(PARAGRAPH_HERE_CLASS), near: texts(PARAGRAPH_NEAR_CLASS)};
};
const select = (editor: Editor, from: string, to = from): void => {
    const at = (text: string): number => {
        let found = -1;
        editor.state.doc.descendants((node, position) => {
            if (node.isText && node.text?.includes(text) === true) found = position;
        });
        return found;
    };
    editor.commands.setTextSelection({from: at(from), to: at(to)});
};

describe("只亮当前段", () => {
    it("光标在哪一段哪一段亮，前后各一段半亮；跨段选中的每一段都亮；关掉不留标记", () => {
        const editor = open("甲\n\n乙\n\n丙\n\n丁\n\n戊\n");
        expect(painted(editor)).toEqual({here: [], near: []});
        setParagraphFocus(editor, true);
        select(editor, "丙");
        expect(painted(editor)).toEqual({here: ["丙"], near: ["乙", "丁"]});
        select(editor, "乙", "丁");
        expect(painted(editor)).toEqual({here: ["乙", "丙", "丁"], near: ["甲", "戊"]});
        select(editor, "甲");
        expect(painted(editor)).toEqual({here: ["甲"], near: ["乙"]});
        expect(undoDepth(editor.state)).toBe(0);
        setParagraphFocus(editor, false);
        expect(painted(editor)).toEqual({here: [], near: []});
    });

    it("列表、引文整块算一段；换了整个编辑状态仍开着", () => {
        const editor = open("- 甲\n- 乙\n\n> 丙\n\n丁\n");
        setParagraphFocus(editor, true);
        select(editor, "乙");
        expect(painted(editor)).toEqual({here: ["甲乙"], near: ["丙"]});
        editor.view.updateState(EditorState.create({doc: codecFor(editor.schema, language).read("子\n\n丑\n").doc, plugins: editor.state.plugins}));
        expect(painted(editor)).toEqual({here: ["子"], near: ["丑"]});
    });
});
