/**
 * 正文段落的首行缩进记号（docs/specs/workbench/editor.md 输出 32）：真实语言与真实 Tiptap，判据是哪些段落的 DOM 带记号、写回的文件不变。
 * 缩多少、开不开由宿主的样式决定，这里不管。
 */
import {Editor} from "@tiptap/core";
import {EditorState} from "@tiptap/pm/state";
import {afterEach, describe, expect, it} from "vitest";

import {codecFor, defaultMarkdownLanguage} from "../language";
import {MarkdownInlineDraft, openInlineDraft, streamInlineDraft} from "./inline-draft";
import {MarkdownProseIndent, PROSE_INDENT_CLASS} from "./prose-indent";

const language = defaultMarkdownLanguage();
const editors: Editor[] = [];
afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
});

function open(source: string) {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = new Editor({element, extensions: [...language.extensions, MarkdownProseIndent, MarkdownInlineDraft]});
    editors.push(editor);
    const codec = codecFor(editor.schema, language);
    const read = codec.read(source);
    editor.view.updateState(EditorState.create({doc: read.doc, plugins: editor.state.plugins}));
    return {
        editor,
        save(): string {
            const result = codec.write(editor.state.doc, read.map);
            if (!result.ok) throw new Error(`写不出：${result.reason}`);
            return result.text;
        },
    };
}

/** 带记号的段落的文字，按文档顺序。 */
const indented = (editor: Editor): string[] => [...editor.view.dom.querySelectorAll(`p.${PROSE_INDENT_CLASS}`)].map((p) => p.textContent ?? "");

describe("哪些段落缩进", () => {
    it("普通正文、两端对齐、批注块与双语块里的段落缩进；原文一个字节不改", () => {
        const source = "甲\n\n<align value=\"justify\">\n乙\n</align>\n\n<align value=\"left\">\n丙\n</align>\n\n<comment body=\"看\">\n丁\n</comment>\n\n<bilingual text=\"e\">\n戊\n</bilingual>\n";
        const {editor, save} = open(source);
        expect(indented(editor)).toEqual(["甲", "乙", "丙", "丁", "戊"]);
        expect(save()).toBe(source);
    });

    it("标题、列表、引用、提示块、代码、表格、居中与右对齐、只有图片的段落不缩进", () => {
        const {editor} = open([
            "# 题", "- 项", "1. 序", "> 引", "> [!note]\n> 提", "```\n码\n```", "| 头 |\n| --- |\n| 格 |",
            "<align value=\"center\">\n中\n</align>", "<align value=\"right\">\n右\n</align>", "![图](a.png)", "![图](a.png) ![图](b.png)", "字 ![图](a.png)", "末",
        ].join("\n\n") + "\n");
        expect(indented(editor).map((text) => text.trim())).toEqual(["字", "末"]);
    });

    it("空段落缩进（光标停在缩进后的位置）", () => {
        const {editor} = open("");
        expect(indented(editor)).toEqual([""]);
    });
});

describe("段首自己有空白", () => {
    it("全角空格、不换行空格开头的段落不再缩进，原文不变", () => {
        const source = "　　甲\n\n&nbsp;&nbsp;乙\n\n丙　丁\n";
        const {editor, save} = open(source);
        expect(indented(editor)).toEqual(["丙　丁"]);
        expect(save()).toBe(source);
    });

    it("打上与删掉段首空格，记号跟着摘下与补上", () => {
        const {editor} = open("甲\n");
        editor.commands.insertContentAt(1, "　");
        expect(indented(editor)).toEqual([]);
        editor.commands.insertContentAt(2, "　");
        editor.commands.deleteRange({from: 1, to: 2});
        expect(indented(editor)).toEqual([]);
        editor.commands.deleteRange({from: 1, to: 2});
        expect(indented(editor)).toEqual(["甲"]);
    });

    it("改对齐、套引用，记号跟着变", () => {
        const {editor} = open("甲\n");
        editor.commands.setTextSelection(1);
        editor.commands.setMarkdownAlign("center");
        expect(indented(editor)).toEqual([]);
        editor.commands.setMarkdownAlign("left");
        editor.commands.toggleBlockquote();
        expect(indented(editor)).toEqual([]);
        editor.commands.toggleBlockquote();
        expect(indented(editor)).toEqual(["甲"]);
    });
});

describe("行内改写的新稿", () => {
    const labels = {accept: "收下", reject: "不要"};
    const draft = (source: string, text: string) => {
        const {editor} = open(source);
        editor.commands.focus("end");
        openInlineDraft(editor, {kind: "insert", host: document.createElement("div"), labels});
        streamInlineDraft(editor, text);
        return [...editor.view.dom.querySelectorAll(".nb-inline-draft-added p")].map((p) => p.classList.contains(PROSE_INDENT_CLASS));
    };

    it("新稿的段落和收下以后一样缩进（模型自带的段首空格收下时本来就去掉）", () => {
        expect(draft("甲\n", "乙\n\n　　丙")).toEqual([true, true]);
    });

    it("在引用里写的新稿不缩进", () => {
        expect(draft("> 甲\n", "乙")).toEqual([false]);
    });
});
