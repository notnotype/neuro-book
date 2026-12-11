/**
 * 选区锚点：矩形跟着此刻的选区。happy-dom 没有布局，位置到坐标的换算用一份按文档位置排开的替身（每个位置宽 10、一行高 20）。
 */
import {Editor} from "@tiptap/core";
import {afterEach, describe, expect, it} from "vitest";

import {defaultMarkdownLanguage} from "../language/syntax";
import {createSelectionAnchor} from "./selection-anchor";

const editors: Editor[] = [];

afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
});

function open(): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = new Editor({element, extensions: [...defaultMarkdownLanguage().extensions], content: {type: "doc", content: [{type: "paragraph", content: [{type: "text", text: "一二三四五六"}]}]}});
    editor.view.coordsAtPos = (pos) => ({left: pos * 10, right: pos * 10, top: 0, bottom: 20});
    editors.push(editor);
    return editor;
}

describe("createSelectionAnchor", () => {
    it("建好之后选区变了，下一次量的是新选区；折叠时是光标", () => {
        const editor = open();
        const anchor = createSelectionAnchor(editor);
        editor.commands.setTextSelection({from: 2, to: 5});
        expect(anchor.getBoundingClientRect()).toMatchObject({left: 20, width: 30, top: 0, height: 20});
        editor.commands.setTextSelection(6);
        expect(anchor.getBoundingClientRect()).toMatchObject({left: 60, width: 0});
        expect("contextElement" in anchor).toBe(false);
    });

    it("带上滚动容器；`adjust` 改量到的矩形，每次都调", () => {
        const editor = open();
        const scroller = document.createElement("div");
        let reserve = 5;
        const anchor = createSelectionAnchor(editor, scroller, (rect) => new DOMRect(rect.left, rect.top + reserve, rect.width, rect.height));
        editor.commands.setTextSelection({from: 2, to: 5});
        expect(anchor.contextElement).toBe(scroller);
        expect(anchor.getBoundingClientRect()).toMatchObject({left: 20, top: 5});
        reserve = 8;
        expect(anchor.getBoundingClientRect()).toMatchObject({top: 8});
    });
});
