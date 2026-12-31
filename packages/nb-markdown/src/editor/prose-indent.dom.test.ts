/**
 * 正文段落的首行缩进记号（docs/specs/workbench/editor.md 输出 32）：真实语言与真实 Tiptap，判据是哪些段落的 DOM 带记号、写回的文件不变。
 * 缩多少、开不开由宿主的样式决定，这里不管。
 */
import {Editor} from "@tiptap/core";
import {EditorState} from "@tiptap/pm/state";
import {afterEach, describe, expect, it} from "vitest";

import {codecFor, defaultMarkdownLanguage} from "../language";
import {MarkdownInlineDraft, openInlineDraft, streamInlineDraft} from "./inline-draft";
import {MarkdownProseIndent, PROSE_INDENT_CLASS, PROSE_LIST_CLASS} from "./prose-indent";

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

describe("哪些列表跟着缩进", () => {
    const marked = (editor: Editor): string[] => [...editor.view.dom.querySelectorAll(`.${PROSE_LIST_CLASS}`)].map((list) => `${list.tagName.toLowerCase()}:${list.querySelector("li p")?.textContent ?? ""}`);

    it("正文里的有序、无序、任务列表挂记号，套在里面的与引用、提示块里的不挂", () => {
        const source = ["1. 一\n   - 内", "- 圆", "- [ ] 办", "> - 引", "> [!note]\n> - 提", "<align value=\"center\">\n- 中\n</align>", "<comment body=\"看\">\n- 批\n</comment>"].join("\n\n末\n\n") + "\n";
        const {editor, save} = open(source);
        expect(marked(editor)).toEqual(["ol:一", "ul:圆", "ul:办", "ul:批"]);
        expect(save()).toBe(source);
    });

    it("有序列表带上最大序号的位数（两位数的序号要留得下），套在里面的各算各的", () => {
        const items = Array.from({length: 3}, (_, index) => `${String(index + 9)}. 项`).join("\n");
        const {editor} = open(`${items}\n    1. 内\n`);
        const digits = [...editor.view.dom.querySelectorAll<HTMLElement>("ol")].map((list) => list.style.getPropertyValue("--nb-list-digits"));
        expect(digits).toEqual(["2", "1"]);
    });
});

describe("有序列表的序号", () => {
    /** 每条有序列表项写着的序号与它自己的字，按文档顺序。 */
    const numbers = (editor: Editor): string[] => [...editor.view.dom.querySelectorAll<HTMLElement>("ol > li")].map((item) => `${String(item.dataset.nbListNumber)}.${item.querySelector("p")?.textContent ?? ""}`);
    /** 光标放到写着 `text` 的那一条末尾。 */
    const caretAfter = (editor: Editor, text: string): void => {
        editor.state.doc.descendants((node, pos) => {
            if (node.isText && node.text === text) editor.commands.setTextSelection(pos + text.length);
        });
    };

    it("加一条再撤销，后面的仍连着", () => {
        const {editor} = open("1. 一\n2. 二\n3. 三\n");
        caretAfter(editor, "一");
        editor.commands.splitListItem("listItem");
        expect(numbers(editor)).toEqual(["1.一", "2.", "3.二", "4.三"]);
        editor.commands.undo();
        expect(numbers(editor)).toEqual(["1.一", "2.二", "3.三"]);
    });

    it("删一条再撤销", () => {
        const {editor} = open("1. 一\n2. 二\n3. 三\n");
        const list = editor.state.doc.firstChild!;
        const from = 1 + list.child(0).nodeSize;
        editor.commands.deleteRange({from, to: from + list.child(1).nodeSize});
        expect(numbers(editor)).toEqual(["1.一", "2.三"]);
        editor.commands.undo();
        expect(numbers(editor)).toEqual(["1.一", "2.二", "3.三"]);
    });

    it("从别的数起头的接着那个数；套在里面的各数各的，任务与圆点列表不写", () => {
        const {editor, save} = open("7. 一\n   1. 内一\n   2. 内二\n8. 二\n   - 圆\n");
        expect(numbers(editor)).toEqual(["7.一", "1.内一", "2.内二", "8.二"]);
        expect(editor.view.dom.querySelectorAll("ul > li[data-nb-list-number]")).toHaveLength(0);
        caretAfter(editor, "内一");
        editor.commands.splitListItem("listItem");
        expect(numbers(editor)).toEqual(["7.一", "1.内一", "2.", "3.内二", "8.二"]);
        editor.commands.undo();
        expect(numbers(editor)).toEqual(["7.一", "1.内一", "2.内二", "8.二"]);
        expect(save()).toBe("7. 一\n   1. 内一\n   2. 内二\n8. 二\n   - 圆\n");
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
    /** 画在正文里的几段新稿各缩不缩进。 */
    const prose = (source: string, text = "乙\n\n　　丙", kind: "insert" | "rewrite" = "insert"): boolean[] => {
        const {editor} = open(source);
        if (kind === "insert") editor.commands.focus("end");
        else editor.commands.selectAll();
        streamInlineDraft(editor, openInlineDraft(editor, {kind})!, text);
        return [...editor.view.dom.querySelectorAll(".nb-inline-draft-paragraphs > p")].map((paragraph) => paragraph.classList.contains(PROSE_INDENT_CLASS));
    };

    it("接在正文后面写的、改写时新加的几段，都和收下以后一样缩进", () => {
        expect(prose("甲\n")).toEqual([true, true]);
        expect(prose("甲\n", "甲\n乙", "rewrite")).toEqual([true]);
    });

    it("在引用里写的新稿不缩进", () => {
        expect(prose("> 甲\n")).toEqual([false, false]);
    });
});
