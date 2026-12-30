/** 正文里的 AI 改稿（docs/specs/workbench/inline-ai.md 输出 3 到 9）：真实语言与真实 Tiptap，断言交给宿主画的稿、写进去的文档与撤销。 */
import {Editor} from "@tiptap/core";
import {TextSelection} from "@tiptap/pm/state";
import {afterEach, describe, expect, it} from "vitest";

import {codecFor, defaultMarkdownLanguage} from "../language";
import {applyInlineDraft, closeInlineDraft, decideInlineDraft, inlineDraft, inlineDraftSource, MarkdownInlineDraft, openInlineDraft, reviewInlineDraft, streamInlineDraft} from "./inline-draft";
import type {InlineDraftPart} from "./inline-draft";

const editors: Editor[] = [];
afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
    document.body.innerHTML = "";
});
const language = defaultMarkdownLanguage();

function open(markdown: string): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = new Editor({element, extensions: [...language.extensions, MarkdownInlineDraft]});
    editors.push(editor);
    // 建好时的内容不进历史：撤销到底就是这份原文。
    editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, codecFor(editor.schema, language).read(markdown).doc.content).setMeta("addToHistory", false));
    return editor;
}
/** 宿主要画的稿，一段一行：没改的字照写，改动写成 `[换掉的→换上的]`，保留原文的前面加 `!`，心声用 `*` 包着。 */
const lines = (editor: Editor): string[] => {
    const say = (parts: readonly InlineDraftPart[]): string => parts.map((part) => (part.emphasis ? `*${part.text}*` : part.text)).join("");
    return inlineDraft(editor.state)!.lines.map((line) => line.map((run) => (run.hunk === null ? say(run.parts) : `${run.accepted ? "" : "!"}[${say(run.removed)}→${say(run.added)}]`)).join(""));
};
const paragraphs = (editor: Editor): string[] => {
    const out: string[] = [];
    editor.state.doc.descendants((node) => {
        if (node.isTextblock) out.push(node.textContent);
        return !node.isTextblock;
    });
    return out;
};
const select = (editor: Editor, text: string, end = text): void => {
    let from = -1;
    let to = -1;
    editor.state.doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        const start = node.textContent.indexOf(text);
        if (from < 0 && start >= 0) from = pos + 1 + start;
        const stop = node.textContent.indexOf(end);
        if (stop >= 0) to = pos + 1 + stop + end.length;
        return false;
    });
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)));
};
const drawn = (editor: Editor, selector: string): string[] => [...editor.view.dom.querySelectorAll(selector)].map((element) => element.textContent ?? "");
const type = (editor: Editor, text: string): void => editor.view.dispatch(editor.state.tr.insertText(text));
const cursorAfter = (editor: Editor, text: string): void => {
    select(editor, text);
    editor.commands.setTextSelection(editor.state.selection.to);
};

const STORY = "雨停了。\n\n他只停了两秒，便上前。“包起来。”他语气平板。\n\n门关上了。\n";
const DRAFT = "他才停了半拍，便上前。“包起来。”他垂眼核对钞票。";
const rewrite = (editor: Editor): void => {
    select(editor, "他只停了两秒，便上前。“包起来。”他语气平板。");
    expect(openInlineDraft(editor)).toBe(true);
    expect(reviewInlineDraft(editor, DRAFT)).toBe(true);
};

describe("改写选中的一段", () => {
    it("没收下之前正文一个元素都不多：只有选中的字亮着；稿来的时候逐段给宿主，齐了给出对照", () => {
        const editor = open(STORY);
        const before = editor.state.doc;
        select(editor, "他只停了两秒，便上前。“包起来。”他语气平板。");
        const text = editor.view.dom.textContent;
        const untouched = (): void => {
            expect(drawn(editor, ".nb-markdown-held-selection").join("")).toBe("他只停了两秒，便上前。“包起来。”他语气平板。");
            expect(editor.view.dom.textContent).toBe(text);
            expect(editor.view.dom.children).toHaveLength(3);
        };
        openInlineDraft(editor);
        untouched();
        expect(lines(editor)).toEqual([]);
        streamInlineDraft(editor, "他才停");
        streamInlineDraft(editor, "他才停了半拍\n\n*别看我");
        untouched();
        expect(lines(editor)).toEqual(["他才停了半拍", "*别看我"]);
        reviewInlineDraft(editor, DRAFT);
        untouched();
        expect(lines(editor)).toEqual(["他[只停了两秒→才停了半拍]，便上前。“包起来。”他[语气平板→垂眼核对钞票]。"]);
        const {from, to} = inlineDraft(editor.state)!;
        expect(editor.state.doc.textBetween(from, to)).toBe("他只停了两秒，便上前。“包起来。”他语气平板。");
        expect(editor.state.doc.eq(before)).toBe(true);
        closeInlineDraft(editor);
        expect(inlineDraft(editor.state)).toBeNull();
        expect(drawn(editor, ".nb-markdown-held-selection")).toEqual([]);
    });

    it("收下是撤销里单独的一步：前面打的字、后面打的字都不跟着退", () => {
        const editor = open(STORY);
        cursorAfter(editor, "门关上了");
        type(editor, "，很轻");
        rewrite(editor);
        expect(applyInlineDraft(editor)).toBe(true);
        expect(paragraphs(editor)).toEqual(["雨停了。", DRAFT, "门关上了，很轻。"]);
        type(editor, "店员愣住。");
        editor.commands.undo();
        expect(paragraphs(editor)[1]).toBe(DRAFT);
        editor.commands.undo();
        expect(paragraphs(editor)).toEqual(["雨停了。", "他只停了两秒，便上前。“包起来。”他语气平板。", "门关上了，很轻。"]);
        editor.commands.undo();
        expect(paragraphs(editor)[2]).toBe("门关上了。");
    });

    it("只收一处：另一处照原文；一处都不收时不写", () => {
        const editor = open(STORY);
        rewrite(editor);
        decideInlineDraft(editor, 0, false);
        expect(lines(editor)).toEqual(["他![只停了两秒→才停了半拍]，便上前。“包起来。”他[语气平板→垂眼核对钞票]。"]);
        expect(inlineDraft(editor.state)!.hunks).toEqual([{id: 0, accepted: false}, {id: 1, accepted: true}]);
        decideInlineDraft(editor, 1, false);
        const before = editor.state.doc;
        expect(applyInlineDraft(editor)).toBe(false);
        expect(editor.state.doc.eq(before)).toBe(true);
        decideInlineDraft(editor, 1, true);
        expect(applyInlineDraft(editor)).toBe(true);
        expect(paragraphs(editor)[1]).toBe("他只停了两秒，便上前。“包起来。”他垂眼核对钞票。");
    });

    it("刚写进去的字亮一下：只标换上、加上的，动画放完就撤掉", () => {
        const editor = open(STORY);
        select(editor, "他只停了两秒", "门关上了。");
        openInlineDraft(editor);
        reviewInlineDraft(editor, `${DRAFT}\n门关上了。\n灯灭了。`);
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["雨停了。", DRAFT, "门关上了。", "灯灭了。"]);
        expect(drawn(editor, ".nb-inline-draft-accepted")).toEqual(["才停了半拍", "垂眼核对钞票", "灯灭了。"]);
        cursorAfter(editor, "雨停了");
        type(editor, "又下");
        expect(drawn(editor, ".nb-inline-draft-accepted")).toEqual(["才停了半拍", "垂眼核对钞票", "灯灭了。"]);
        const ended = Object.assign(new Event("animationend", {bubbles: true}), {animationName: "nb-inline-draft-accepted"});
        editor.view.dom.querySelector(".nb-inline-draft-accepted")!.dispatchEvent(ended);
        expect(drawn(editor, ".nb-inline-draft-accepted")).toEqual([]);
    });

    it("跨段改写：段数变多、变少都落在原来的地方，没改的字上的强调还在", () => {
        const editor = open("雨停了。\n\n第一段*想着*。\n\n第二段。\n\n门关上了。\n");
        select(editor, "第一段", "第二段。");
        openInlineDraft(editor);
        expect(inlineDraftSource(editor.state, {before: 100, after: 100})).toEqual({selection: "第一段想着。\n第二段。", before: "雨停了。", after: "门关上了。"});
        reviewInlineDraft(editor, "第一段想着，改了。\n第二段。\n第三段。");
        expect(lines(editor)).toEqual(["第一段*想着*[→，改了]。", "第二段。", "[→第三段。]"]);
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["雨停了。", "第一段想着，改了。", "第二段。", "第三段。", "门关上了。"]);
        expect(drawn(editor, "em")).toEqual(["想着"]);
        select(editor, "第一段", "第三段。");
        openInlineDraft(editor);
        reviewInlineDraft(editor, "第一段想着，改了。");
        expect(lines(editor)).toEqual(["第一段*想着*，改了。", "[第二段。→]", "[第三段。→]"]);
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["雨停了。", "第一段想着，改了。", "门关上了。"]);
    });

    it("稿与原文一字不差时没有可收的", () => {
        const editor = open("他走过去。\n");
        select(editor, "他走过去。");
        openInlineDraft(editor);
        expect(reviewInlineDraft(editor, "他走过去。")).toBe(false);
    });
});

describe("草稿开着时改正文", () => {
    it("盖着的原文打不进字，别处照常打，草稿跟着挪", () => {
        const editor = open(STORY);
        rewrite(editor);
        cursorAfter(editor, "只停了");
        type(editor, "坏");
        expect(paragraphs(editor)[1]).toBe("他只停了两秒，便上前。“包起来。”他语气平板。");
        cursorAfter(editor, "雨停了");
        type(editor, "又下");
        expect(paragraphs(editor)[0]).toBe("雨停了又下。");
        expect(drawn(editor, ".nb-markdown-held-selection").join("")).toBe("他只停了两秒，便上前。“包起来。”他语气平板。");
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["雨停了又下。", DRAFT, "门关上了。"]);
    });

    it("程序换掉了那段原文（外部修改重载）：草稿作废，换的内容留下", () => {
        const editor = open(STORY);
        rewrite(editor);
        select(editor, "两秒");
        editor.view.dispatch(editor.state.tr.insertText("三秒").setMeta("addToHistory", false));
        expect(paragraphs(editor)[1]).toContain("三秒");
        expect(inlineDraft(editor.state)).toBeNull();
        expect(applyInlineDraft(editor)).toBe(false);
    });
});

describe("写新稿", () => {
    it("空段落：光标处一条竖线标出接在哪，收下后替掉它；星号里的心声成了强调；撤销一步退回", () => {
        const editor = open("门关上了。\n");
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
        editor.commands.splitBlock();
        expect(openInlineDraft(editor)).toBe(true);
        expect(inlineDraftSource(editor.state, {before: 3, after: 9})).toEqual({selection: "", before: "上了。", after: ""});
        reviewInlineDraft(editor, "雨檐在滴水。\n\n*别看我。*他想。");
        expect(drawn(editor, "p:last-child .nb-markdown-held-caret")).toHaveLength(1);
        expect(lines(editor)).toEqual(["雨檐在滴水。", "*别看我。*他想。"]);
        expect(paragraphs(editor)).toEqual(["门关上了。", ""]);
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["门关上了。", "雨檐在滴水。", "别看我。他想。"]);
        expect(drawn(editor, "em")).toEqual(["别看我。"]);
        editor.commands.undo();
        expect(paragraphs(editor)).toEqual(["门关上了。", ""]);
    });

    it("光标在有字的段落里：写在这一段后面，不把它切开；代码块里不开", () => {
        const editor = open("雨停了。\n\n门关上了。\n");
        cursorAfter(editor, "雨");
        openInlineDraft(editor);
        expect(inlineDraftSource(editor.state, {before: 99, after: 99})).toEqual({selection: "", before: "雨停了。", after: "门关上了。"});
        reviewInlineDraft(editor, "风还在。");
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["雨停了。", "风还在。", "门关上了。"]);
        const code = open("```\nx\n```\n");
        code.commands.setTextSelection(2);
        expect(openInlineDraft(code)).toBe(false);
    });
});
