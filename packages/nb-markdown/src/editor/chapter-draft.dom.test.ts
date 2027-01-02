/** 画在稿纸上的整章新稿（docs/specs/workbench/inline-ai.md 的“整章的稿”）：真实语言与真实 Tiptap，断言画在稿纸上的稿、不变的文档与变成正文那一下。 */
import {Editor} from "@tiptap/core";
import {closeHistory} from "@tiptap/pm/history";
import {afterEach, describe, expect, it} from "vitest";

import {codecFor, defaultMarkdownLanguage} from "../language";
import {chapterDraftCovers, chapterDraftLands, chapterDraftShown, landChapterDraft, MarkdownChapterDraft, paintChapterDraft} from "./chapter-draft";
import type {ChapterDraftCovers} from "./chapter-draft";
import {MarkdownInlineDraft} from "./inline-draft";

const editors: Editor[] = [];
afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
    document.body.innerHTML = "";
});
const language = defaultMarkdownLanguage();

function open(markdown: string): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = new Editor({element, extensions: [...language.extensions, MarkdownInlineDraft, MarkdownChapterDraft]});
    editors.push(editor);
    const {doc} = codecFor(editor.schema, language).read(markdown);
    editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, doc.content).setMeta("addToHistory", false));
    return editor;
}
/** 稿纸上看得见的字，一段一行；画上去的稿写成 `+字+`，竖线是 `|`，让开的空段、藏起来的那一版不算。 */
const page = (editor: Editor): string[] => [...editor.view.dom.querySelectorAll("p:not(.nb-inline-draft-blank, .nb-chapter-draft-covered)")].map((paragraph) => [...paragraph.childNodes].map((node) => {
    if (node instanceof HTMLElement && node.classList.contains("nb-chapter-draft-covered")) return "";
    if (!(node instanceof HTMLElement) || node.tagName !== "INS") return node instanceof HTMLElement && node.tagName === "BR" ? "" : node.textContent ?? "";
    return `+${node.textContent ?? ""}+${node.querySelector(".nb-inline-draft-caret") === null ? "" : "|"}`;
}).join(""));
const paragraphs = (editor: Editor): string[] => {
    const out: string[] = [];
    editor.state.doc.forEach((node) => void out.push(node.textContent));
    return out;
};
const paint = (editor: Editor, text: string, given: {readonly writing?: boolean; readonly joinsAfter?: string; readonly covers?: ChapterDraftCovers} = {}): void => paintChapterDraft(editor, {text, writing: given.writing ?? false, waiting: "正在起笔…", joinsAfter: given.joinsAfter ?? null, covers: given.covers ?? null});
/** 在用的那一版在 Markdown 里的原文，与它大约从第几个字起。 */
const part = (editor: Editor, markdown: string, near = 0): ChapterDraftCovers => ({doc: codecFor(editor.schema, language).read(markdown).doc, near});
/** 宿主重新读入正文：同一个事务里换内容、收掉画着的稿，自成撤销历史里的一步。 */
function land(editor: Editor, markdown: string): void {
    const before = editor.state.doc;
    const tr = closeHistory(editor.state.tr);
    tr.replaceWith(0, before.content.size, codecFor(editor.schema, language).read(markdown).doc.content);
    editor.view.dispatch(landChapterDraft(tr));
}

describe("画在稿纸上", () => {
    it("接在末尾，一段一段；文档一个字不变", () => {
        const editor = open("雨停了。\n\n她没动。");
        paint(editor, "第一段。\n\n第二", {writing: true});
        expect(page(editor)).toEqual(["雨停了。", "她没动。", "+第一段。+", "+第二+|"]);
        expect(paragraphs(editor)).toEqual(["雨停了。", "她没动。"]);
    });

    it("空章占着那一段空的，还没来字时只有竖线", () => {
        const editor = open("");
        paint(editor, "", {writing: true});
        expect(page(editor)).toEqual(["++|"]);
        paint(editor, "天亮了。");
        expect(page(editor)).toEqual(["+天亮了。+"]);
        expect(paragraphs(editor)).toEqual([""]);
    });

    it("上一稿断在半句：头一行接在那一段里", () => {
        const editor = open("雨停了。\n\n她伸手去");
        paint(editor, "拿那张卡。\n\n门响了。", {joinsAfter: "她伸手去"});
        expect(page(editor)).toEqual(["雨停了。", "她伸手去+拿那张卡。+", "+门响了。+"]);
        // 作者在断的地方接着打了字：收下时另起一段，画的也跟着另起；删掉又接回去。
        const end = editor.state.doc.content.size - 1;
        editor.commands.insertContentAt(end, "关灯。");
        expect(page(editor)).toEqual(["雨停了。", "她伸手去关灯。", "+拿那张卡。+", "+门响了。+"]);
        editor.commands.deleteRange({from: end, to: end + 3});
        expect(page(editor)).toEqual(["雨停了。", "她伸手去+拿那张卡。+", "+门响了。+"]);
    });

    it("作者接着改正文：不拦，稿照样跟在末尾", () => {
        const editor = open("雨停了。");
        paint(editor, "天亮了。");
        editor.commands.insertContentAt(editor.state.doc.content.size - 1, "她笑了。");
        editor.commands.insertContentAt(editor.state.doc.content.size, {type: "paragraph", content: [{type: "text", text: "又一段。"}]});
        expect(page(editor)).toEqual(["雨停了。她笑了。", "又一段。", "+天亮了。+"]);
    });

    it("往后写时，前面写完的几段不重画", () => {
        const editor = open("雨停了。");
        paint(editor, "一。\n\n二。\n\n三", {writing: true});
        const first = editor.view.dom.querySelectorAll("ins")[0];
        paint(editor, "一。\n\n二。\n\n三和四", {writing: true});
        expect(editor.view.dom.querySelectorAll("ins")[0]).toBe(first!);
    });

    it("收掉以后稿纸照旧，撤销历史里没有它", () => {
        const editor = open("雨停了。");
        paint(editor, "天亮了。");
        expect(chapterDraftShown(editor.state)).toBe(true);
        paintChapterDraft(editor, null);
        expect(page(editor)).toEqual(["雨停了。"]);
        expect(chapterDraftShown(editor.state)).toBe(false);
        editor.commands.undo();
        expect(paragraphs(editor)).toEqual(["雨停了。"]);
    });
});

describe("换一版：画在在用那一段的位置上", () => {
    const TEXT = "作者的头。\n\n第一版，一。\n\n第一版，二。\n\n作者的尾。";
    const IN_USE = "第一版，一。\n\n第一版，二。";

    it("在用的那一段藏起来，新稿画在原处，前后作者的字照常；收掉以后回到正文", () => {
        const editor = open(TEXT);
        paint(editor, "第二版。", {covers: part(editor, IN_USE)});
        expect(page(editor)).toEqual(["作者的头。", "+第二版。+", "作者的尾。"]);
        expect(paragraphs(editor)).toEqual(["作者的头。", "第一版，一。", "第一版，二。", "作者的尾。"]);
        expect(chapterDraftCovers(editor.state)).toBe(true);
        paintChapterDraft(editor, null);
        expect(page(editor)).toEqual(["作者的头。", "第一版，一。", "第一版，二。", "作者的尾。"]);
        expect(chapterDraftCovers(editor.state)).toBe(false);
    });

    it("作者在前后打字：稿还在原处，藏着的那一段跟着挪", () => {
        const editor = open(TEXT);
        paint(editor, "第二版。", {covers: part(editor, IN_USE)});
        editor.commands.insertContentAt(editor.state.doc.content.size - 1, "又一句。");
        editor.commands.insertContentAt(0, {type: "paragraph", content: [{type: "text", text: "新起的头。"}]});
        expect(page(editor)).toEqual(["新起的头。", "作者的头。", "+第二版。+", "作者的尾。又一句。"]);
    });

    it("看不见的字改不掉：全选删除、往藏着的段里打字、把前一段并进去都不收", () => {
        const editor = open(TEXT);
        paint(editor, "第二版。", {covers: part(editor, IN_USE)});
        const before = editor.state.doc;
        editor.commands.selectAll();
        editor.commands.deleteSelection();
        editor.commands.insertContentAt("作者的头。".length + 4, "混进去");
        editor.view.dispatch(editor.state.tr.join("作者的头。".length + 2));
        expect(editor.state.doc.eq(before)).toBe(true);
        paintChapterDraft(editor, null);
        editor.commands.selectAll();
        editor.commands.deleteSelection();
        expect(paragraphs(editor)).toEqual([""]);
    });

    it("撤销照常：藏着的是上一步写进来的，撤掉以后它没了，稿画在正文后面", () => {
        const editor = open("作者的头。");
        const tr = closeHistory(editor.state.tr);
        editor.view.dispatch(tr.replaceWith(0, editor.state.doc.content.size, codecFor(editor.schema, language).read("作者的头。\n\n第一版。").doc.content));
        paint(editor, "第二版。", {covers: part(editor, "第一版。")});
        expect(page(editor)).toEqual(["作者的头。", "+第二版。+"]);
        editor.commands.undo();
        expect(paragraphs(editor)).toEqual(["作者的头。"]);
        expect(page(editor)).toEqual(["作者的头。", "+第二版。+"]);
    });

    it("那一段从半句起：头一行接在同一段里；同样的字有两处时取近的；加粗、注音不影响认", () => {
        const half = open("她伸手去拿那张卡。\n\n门响了。\n\n作者的尾。");
        paint(half, "抓他的手。\n\n没人应。", {covers: part(half, "拿那张卡。\n\n门响了。", 4)});
        expect(page(half)).toEqual(["她伸手去+抓他的手。+", "+没人应。+", "作者的尾。"]);
        const twice = open("雨停了。\n\n她没动。\n\n雨停了。");
        paint(twice, "风也停了。", {covers: part(twice, "雨停了。", 9)});
        expect(page(twice)).toEqual(["雨停了。", "她没动。", "+风也停了。+"]);
        const marked = open("**雨停了。**\n\n她没动。");
        paint(marked, "风停了。", {covers: part(marked, "**雨停了。**")});
        expect(page(marked)).toEqual(["+风停了。+", "她没动。"]);
    });

    it("换整章的：原来的全藏起来；那一段找不到时照旧画在后面，什么也不藏", () => {
        const editor = open(TEXT);
        paint(editor, "整章新的。", {covers: "whole"});
        expect(page(editor)).toEqual(["+整章新的。+"]);
        paint(editor, "整章新的。", {covers: part(editor, "没写过的一段。")});
        expect(page(editor)).toEqual(["作者的头。", "第一版，一。", "第一版，二。", "作者的尾。", "+整章新的。+"]);
        expect(chapterDraftCovers(editor.state)).toBe(false);
    });

    it("换好了：正文在原处变成新的一版，只有一份，能一次撤销", () => {
        const editor = open(TEXT);
        paint(editor, "第二版。", {covers: part(editor, IN_USE)});
        const next = "作者的头。\n\n第二版。\n\n作者的尾。\n";
        expect(chapterDraftLands(editor.state, next, "第二版。")).toBe(true);
        expect(chapterDraftLands(editor.state, TEXT, "第二版。")).toBe(false);
        land(editor, next);
        expect(page(editor)).toEqual(["作者的头。", "第二版。", "作者的尾。"]);
        editor.commands.undo();
        expect(page(editor)).toEqual(["作者的头。", "第一版，一。", "第一版，二。", "作者的尾。"]);
    });
});

describe("变成正文", () => {
    it("认得出正文已经带着这一稿：不看空白，画到一半也按全文认", () => {
        const editor = open("雨停了。");
        expect(chapterDraftLands(editor.state, "雨停了。\n\n天亮了。\n", "天亮了。")).toBe(false);
        paint(editor, "天", {writing: true});
        expect(chapterDraftLands(editor.state, "雨停了。\n\n天亮了。\n\n门响了。\n", "天亮了。\n门响了。")).toBe(true);
        expect(chapterDraftLands(editor.state, "雨停了。她笑了。\n", "天亮了。")).toBe(false);
        expect(chapterDraftLands(editor.state, "雨停了。\n", "")).toBe(false);
    });

    it("稿换成正文，只有一份；一次撤销退回原样，之前打的字留着", () => {
        const editor = open("雨停了。");
        editor.commands.insertContentAt(editor.state.doc.content.size - 1, "她笑了。");
        paint(editor, "天亮了。\n\n门响了。");
        land(editor, "雨停了。她笑了。\n\n天亮了。\n\n门响了。\n");
        expect(page(editor)).toEqual(["雨停了。她笑了。", "天亮了。", "门响了。"]);
        expect(paragraphs(editor)).toEqual(["雨停了。她笑了。", "天亮了。", "门响了。"]);
        editor.commands.undo();
        expect(paragraphs(editor)).toEqual(["雨停了。她笑了。"]);
        expect(chapterDraftShown(editor.state)).toBe(false);
    });
});
