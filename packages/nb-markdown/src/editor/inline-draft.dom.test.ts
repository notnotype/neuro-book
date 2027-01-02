/** 正文里的 AI 改稿（docs/specs/workbench/inline-ai.md 输出 3 到 9）：真实语言与真实 Tiptap，断言画在正文里的稿、写进去的文档与撤销。 */
import {Editor} from "@tiptap/core";
import {TextSelection} from "@tiptap/pm/state";
import {afterEach, describe, expect, it} from "vitest";

import {codecFor, defaultMarkdownLanguage} from "../language";
import type {SourceMap} from "../language";
import {listComments, refOf, resolveCommentInTransaction} from "./comments";
import * as drafts from "./inline-draft";
import type {InlineDraftView} from "./inline-draft";

const editors: Editor[] = [];
afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
    document.body.innerHTML = "";
});
const language = defaultMarkdownLanguage();
/** 读进来时每一块原来的写法：存盘时没动过的块照抄。 */
const maps = new WeakMap<Editor, SourceMap>();

function open(markdown: string): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = new Editor({element, extensions: [...language.extensions, drafts.MarkdownInlineDraft]});
    editors.push(editor);
    // 建好时的内容不进历史：撤销到底就是这份原文。
    const {doc, map} = codecFor(editor.schema, language).read(markdown);
    maps.set(editor, map);
    editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, doc.content).setMeta("addToHistory", false));
    return editor;
}

// 大多数用例只开一处：下面几个不写是哪一处，指此刻开着的第一处。
const {findInlineDraftPlace} = drafts;
const inlineDraft = (state: Editor["state"]): InlineDraftView | null => drafts.inlineDrafts(state)[0] ?? null;
const only = (editor: Editor): number => inlineDraft(editor.state)?.id ?? -1;
const openInlineDraft = (editor: Editor, options: Parameters<typeof drafts.openInlineDraft>[1] = {}): boolean => drafts.openInlineDraft(editor, options) !== null;
const streamInlineDraft = (editor: Editor, text: string): void => drafts.streamInlineDraft(editor, only(editor), text);
const reviewInlineDraft = (editor: Editor, text: string, options: {readonly cut?: boolean} = {}): boolean => drafts.reviewInlineDraft(editor, only(editor), text, options);
const decideInlineDraft = (editor: Editor, hunk: number, accepted: boolean): void => drafts.decideInlineDraft(editor, only(editor), hunk, accepted);
const applyInlineDraft = (editor: Editor): boolean => drafts.applyInlineDraft(editor, [only(editor)]);
const closeInlineDraft = (editor: Editor): void => drafts.closeInlineDraft(editor, [only(editor)]);
const inlineDraftPlace = (state: Editor["state"]) => drafts.inlineDraftPlace(state, inlineDraft(state)!.id);
const inlineDraftSource = (editor: Editor, limits: {before: number; between?: number; after: number}) => drafts.inlineDraftSource(editor.state, drafts.inlineDrafts(editor.state).map((draft) => draft.id), {between: 600, ...limits});

/** 正文里看得见的字，一段一行：换上的字写成 `+字+`，划掉的写成 `-字-`，不收的前面加 `!`；光标处的竖线是 `|`。 */
const page = (editor: Editor): string[] => {
    const say = (node: Node): string => {
        if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
        const element = node as HTMLElement;
        if (element.classList.contains("nb-inline-draft-caret")) return "|";
        const inner = [...element.childNodes].map(say).join("");
        const sign = element.tagName === "INS" ? "+" : element.tagName === "DEL" ? "-" : "";
        return sign === "" || inner === "" ? inner : `${element.dataset.accepted === "false" ? "!" : ""}${sign}${inner}${sign}`;
    };
    return [...editor.view.dom.querySelectorAll("p")].map(say);
};
const paragraphs = (editor: Editor): string[] => {
    const out: string[] = [];
    editor.state.doc.descendants((node) => {
        if (node.isTextblock) out.push(node.textContent);
        return !node.isTextblock;
    });
    return out;
};
/** 存盘时写进文件的全文。 */
const file = (editor: Editor): string => {
    const result = codecFor(editor.schema, language).write(editor.state.doc, maps.get(editor)!);
    if (!result.ok) throw new Error(`写出失败：${result.reason}`);
    return result.text;
};
/** 真的存一次盘：写出全文，再像宿主那样把读回的写法（`**` 还是 `__`）填回编辑器，不进历史。 */
const save = (editor: Editor): string => {
    const result = codecFor(editor.schema, language).write(editor.state.doc, maps.get(editor)!);
    if (!result.ok) throw new Error(`写出失败：${result.reason}`);
    const {tr} = editor.state;
    result.accept(tr);
    editor.view.dispatch(tr.setMeta("addToHistory", false));
    return result.text;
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
    it("稿在原处一个个出字：没变的字不动，后面的原文留着，稿回到原文上才把换掉的划掉；文档一直没变", () => {
        const editor = open(STORY);
        const before = editor.state.doc;
        const body = editor.view.dom.innerHTML;
        select(editor, "他只停了两秒，便上前。“包起来。”他语气平板。");
        openInlineDraft(editor);
        expect(drawn(editor, ".nb-markdown-held-selection").join("")).toBe("他只停了两秒，便上前。“包起来。”他语气平板。");
        streamInlineDraft(editor, "他才停了半");
        expect(page(editor)[1]).toBe("他+才停了半|+只停了两秒，便上前。“包起来。”他语气平板。");
        expect(drawn(editor, ".nb-markdown-held-selection").join("")).toBe("只停了两秒，便上前。“包起来。”他语气平板。");
        streamInlineDraft(editor, "他才停了半拍，便上前");
        expect(page(editor)[1]).toBe("他+才停了半拍+-只停了两秒-，便上前|。“包起来。”他语气平板。");
        reviewInlineDraft(editor, DRAFT);
        expect(page(editor)).toEqual(["雨停了。", "他+才停了半拍+-只停了两秒-，便上前。“包起来。”他+垂眼核对钞票+-语气平板-。", "门关上了。"]);
        expect(drawn(editor, ".nb-markdown-held-selection")).toEqual([]);
        expect(editor.state.doc.eq(before)).toBe(true);
        closeInlineDraft(editor);
        expect(inlineDraft(editor.state)).toBeNull();
        expect(editor.view.dom.innerHTML).toBe(body);
    });

    it("大改一句：开头没变的字一直不动，写完那一刻画出来的与写着的时候接得上", () => {
        const editor = open("她看着蛋糕上的字，看了很久。\n");
        select(editor, "她看着蛋糕上的字，看了很久。");
        openInlineDraft(editor);
        const long = "她看着蛋糕上的字，一个一个地看过去，像是在认一封写错了地址的信。奶油的边缘已经有点化了，她也没有去擦。过了很久，她才把目光挪开。";
        for (let length = 9; length < long.length; length += 1) {
            streamInlineDraft(editor, long.slice(0, length));
            expect(page(editor)[0]).toMatch(/^她看着蛋糕上的字，/u);
        }
        reviewInlineDraft(editor, long);
        expect(page(editor)[0]).toBe("她看着蛋糕上的字，+一个一个地看过去，像是在认一封写错了地址的信。奶油的边缘已经有点化了，她也没有去擦。过了很久，她才把目光挪开+-看了很久-。");
    });

    it("新加的段画成正文里的一段，写着的时候竖线跟在末尾", () => {
        const editor = open(STORY);
        select(editor, "门关上了。");
        openInlineDraft(editor);
        streamInlineDraft(editor, "门关上了。\n灯灭");
        expect(page(editor)).toEqual(["雨停了。", "他只停了两秒，便上前。“包起来。”他语气平板。", "门关上了。", "+灯灭|+"]);
        reviewInlineDraft(editor, "门关上了。\n灯灭了。");
        expect(page(editor).at(-1)).toBe("+灯灭了。+");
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
        expect(page(editor)[1]).toBe("他!+才停了半拍+!-只停了两秒-，便上前。“包起来。”他+垂眼核对钞票+-语气平板-。");
        expect(inlineDraft(editor.state)!.hunks).toEqual([{id: 0, accepted: false}, {id: 1, accepted: true}]);
        decideInlineDraft(editor, 1, false);
        const before = editor.state.doc;
        expect(applyInlineDraft(editor)).toBe(false);
        expect(editor.state.doc.eq(before)).toBe(true);
        decideInlineDraft(editor, 1, true);
        expect(applyInlineDraft(editor)).toBe(true);
        expect(paragraphs(editor)[1]).toBe("他只停了两秒，便上前。“包起来。”他垂眼核对钞票。");
    });

    it("收下后只有新写进去的字带着没干的墨，放完就撤掉", () => {
        const editor = open(STORY);
        select(editor, "他只停了两秒", "门关上了。");
        openInlineDraft(editor);
        reviewInlineDraft(editor, `${DRAFT}\n门关上了。\n灯灭了。`);
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["雨停了。", DRAFT, "门关上了。", "灯灭了。"]);
        const fresh = ["才停了半拍", "垂眼核对钞票", "灯灭了。"];
        expect(drawn(editor, ".nb-inline-draft-accepted")).toEqual(fresh);
        cursorAfter(editor, "雨停了");
        type(editor, "又下");
        expect(drawn(editor, ".nb-inline-draft-accepted")).toEqual(fresh);
        const ended = Object.assign(new Event("animationend", {bubbles: true}), {animationName: "nb-inline-draft-accepted"});
        editor.view.dom.querySelector(".nb-inline-draft-accepted")!.dispatchEvent(ended);
        expect(drawn(editor, ".nb-inline-draft-accepted")).toEqual([]);
    });

    it("跨段改写：段数变多、变少都落在原来的地方，没改的字上的强调还在", () => {
        const editor = open("雨停了。\n\n第一段*想着*。\n\n第二段。\n\n门关上了。\n");
        select(editor, "第一段", "第二段。");
        openInlineDraft(editor);
        expect(inlineDraftSource(editor, {before: 100, after: 100})).toEqual({places: [{selection: "第一段想着。\n第二段。", before: "雨停了。\n"}], after: "\n门关上了。"});
        reviewInlineDraft(editor, "第一段想着，改了。\n第二段。\n第三段。");
        expect(page(editor)).toEqual(["雨停了。", "第一段想着+，改了+。", "第二段。", "+第三段。+", "门关上了。"]);
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["雨停了。", "第一段想着，改了。", "第二段。", "第三段。", "门关上了。"]);
        expect(drawn(editor, "em")).toEqual(["想着"]);
        select(editor, "第一段", "第三段。");
        openInlineDraft(editor);
        reviewInlineDraft(editor, "第一段想着，改了。");
        expect(page(editor)).toEqual(["雨停了。", "第一段想着，改了。", "-第二段。-", "-第三段。-", "门关上了。"]);
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["雨停了。", "第一段想着，改了。", "门关上了。"]);
    });

    it("停在半截的稿：没写到的原文照留，收下不会把它删掉", () => {
        const editor = open(STORY);
        select(editor, "他只停了两秒，便上前。“包起来。”他语气平板。");
        openInlineDraft(editor);
        expect(reviewInlineDraft(editor, "他才停了半拍，便上前", {cut: true})).toBe(true);
        expect(page(editor)[1]).toBe("他+才停了半拍+-只停了两秒-，便上前。“包起来。”他语气平板。");
        applyInlineDraft(editor);
        expect(paragraphs(editor)[1]).toBe("他才停了半拍，便上前。“包起来。”他语气平板。");
        select(editor, "他才停了半拍，便上前。“包起来。”他语气平板。");
        openInlineDraft(editor);
        reviewInlineDraft(editor, "他才停了半拍，便上前。“包起来。”他低头看语气", {cut: true});
        expect(page(editor)[1]).toBe("他才停了半拍，便上前。“包起来。”他+低头看+语气平板。");
        applyInlineDraft(editor);
        expect(paragraphs(editor)[1]).toBe("他才停了半拍，便上前。“包起来。”他低头看语气平板。");
    });

    it("拆段就在原处断开、并段在前一段末尾有一处记号；不要的改动保留原文", () => {
        const editor = open("雨檐很窄，谁也没动。\n\n门关上了。\n\n灯灭了。\n");
        editor.commands.selectAll();
        openInlineDraft(editor, {kind: "rewrite"});
        reviewInlineDraft(editor, "雨檐很窄，\n谁也没动。\n门关上了。灯灭了。");
        const [first] = editor.view.dom.querySelectorAll("p");
        expect(first!.querySelectorAll("ins .nb-inline-draft-break")).toHaveLength(1);
        expect(editor.view.dom.querySelectorAll("del .nb-inline-draft-return")).toHaveLength(1);
        expect(inlineDraft(editor.state)!.hunks).toHaveLength(2);
        decideInlineDraft(editor, 0, false);
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["雨檐很窄，谁也没动。", "门关上了。灯灭了。"]);
    });

    it("稿与原文一字不差时没有可收的", () => {
        const editor = open("他走过去。\n");
        select(editor, "他走过去。");
        openInlineDraft(editor);
        expect(reviewInlineDraft(editor, "他走过去。")).toBe(false);
    });
});

/** 选中 `from` 到 `to`（不给就是整篇），按 `draft` 改完全部收下，返回写进文件的样子；顺便核对撤销一步退回原样。 */
function rewritten(markdown: string, draft: string, options: {readonly from?: string; readonly to?: string; readonly cut?: boolean} = {}): string {
    const editor = open(markdown);
    if (options.from === undefined) editor.commands.selectAll();
    else select(editor, options.from, options.to);
    expect(openInlineDraft(editor, {kind: "rewrite"})).toBe(true);
    reviewInlineDraft(editor, draft, {cut: options.cut === true});
    expect(applyInlineDraft(editor)).toBe(true);
    const out = save(editor);
    editor.commands.undo();
    expect(file(editor)).toBe(file(open(markdown)));
    return out;
}

describe("写进文件的全文", () => {
    it("一段拆成两段、三段：没改到的注音、批注、加粗、心声一个不少", () => {
        const marked = `雨檐很窄，<ruby text="shuí">谁</ruby>也没动。<comment body="慢一点">半天没动</comment>的人，**夏天**，*别看我*。\n`;
        expect(rewritten(marked, "雨檐很窄，谁也没动。\n半天没动的人，夏天，别看我。")).toBe(`雨檐很窄，<ruby text="shuí">谁</ruby>也没动。\n\n<comment body="慢一点">半天没动</comment>的人，**夏天**，*别看我*。\n`);
        expect(rewritten(marked, "雨檐很窄，\n谁也没动。半天没动的人，\n夏天，别看我。")).toBe(`雨檐很窄，\n\n<ruby text="shuí">谁</ruby>也没动。<comment body="慢一点">半天没动</comment>的人，\n\n**夏天**，*别看我*。\n`);
    });

    it("拆在每一个字后面、再从那里并回来：每个字的格式都不变", () => {
        const marked = `雨檐很窄，<ruby text="shuí">谁</ruby>也没动。<comment body="慢一点">半天**没动**</comment>的人，**夏天**，*别看我*。\n`;
        /** 每个字与它身上的标记，不分段。 */
        const chars = (editor: Editor): string[] => {
            const out: string[] = [];
            editor.state.doc.descendants((node) => {
                if (node.isText) for (const char of node.text!) out.push([char, ...node.marks.map((mark) => mark.type.name).sort()].join(" "));
            });
            return out;
        };
        const whole = chars(open(marked));
        const text = paragraphs(open(marked))[0]!;
        for (let at = 1; at < text.length; at += 1) {
            const editor = open(marked);
            for (const draft of [`${text.slice(0, at)}\n${text.slice(at)}`, text]) {
                editor.commands.selectAll();
                openInlineDraft(editor, {kind: "rewrite"});
                reviewInlineDraft(editor, draft);
                applyInlineDraft(editor);
                expect(paragraphs(editor)).toEqual(draft.split("\n"));
                expect(chars(editor)).toEqual(whole);
            }
        }
    });

    it("拆在注音、批注、加粗的正中间：两边都还带着，读音各拿各的", () => {
        expect(rewritten(`看，<ruby text="xīng xiá">星瑕</ruby>来了。\n`, "看，星\n瑕来了。")).toBe(`看，<ruby text="xīng">星</ruby>\n\n<ruby text="xiá">瑕</ruby>来了。\n`);
        // 读音数不出哪个字是哪个：两边都留着整段，由作者改。
        expect(rewritten(`看，<ruby text="xīngxiá">星瑕</ruby>来了。\n`, "看，星\n瑕来了。")).toBe(`看，<ruby text="xīngxiá">星</ruby>\n\n<ruby text="xīngxiá">瑕</ruby>来了。\n`);
        expect(rewritten("他说**夏天来了**。\n", "他说夏天\n来了。")).toBe("他说**夏天**\n\n**来了**。\n");
        const split = open(`他<comment body="慢一点">半天没动</comment>。\n`);
        split.commands.setTextSelection(1 + "他半天".length);
        split.commands.splitBlock();
        // 与作者自己在那里按回车写出来的一样。
        expect(rewritten(`他<comment body="慢一点">半天没动</comment>。\n`, "他半天\n没动。")).toBe(file(split));
        expect(file(split).match(/慢一点/gu)?.length).toBeGreaterThan(0);
    });

    it("几段并成一段：两边的格式都在，段落只少一个分界", () => {
        expect(rewritten(`雨檐很窄，**谁**也没动。\n\n<ruby text="xīng xiá">星瑕</ruby>先开口。\n\n门关上了。\n`, "雨檐很窄，谁也没动。星瑕先开口。\n门关上了。")).toBe(`雨檐很窄，**谁**也没动。<ruby text="xīng xiá">星瑕</ruby>先开口。\n\n门关上了。\n`);
        expect(rewritten("一*甲*。\n\n二**乙**。\n\n三丙。\n", "一甲。二乙。三丙。")).toBe("一*甲*。二**乙**。三丙。\n");
    });

    it("拆段的同时改了旁边的字：画成划掉又重写的那一两个字，格式也还在", () => {
        expect(rewritten(`两个人**站着**，<ruby text="shuí">谁</ruby>也没动。\n`, "两个人并肩站着。\n谁也没动。")).toBe(`两个人并肩**站着**。\n\n<ruby text="shuí">谁</ruby>也没动。\n`);
        // 注音的字整个换掉了：原来的读音不留给新字。
        expect(rewritten(`看，<ruby text="shuí">谁</ruby>来了。\n`, "看，她来了。")).toBe("看，她来了。\n");
    });

    it("只选一段的中间也能拆，没选中的字跟在后面；标题、引用、列表里拆出来的还在原来的容器里", () => {
        expect(rewritten("雨停了。他推开门，外面还黑着。\n", "他推开门。\n没有人，", {from: "他推开门，"})).toBe("雨停了。他推开门。\n\n没有人，外面还黑着。\n");
        expect(rewritten("> 雨停了，门开着。\n", "雨停了，\n门开着。")).toBe("> 雨停了，\n>\n> 门开着。\n");
        expect(rewritten("## 雨停了，门开着\n", "雨停了，\n门开着")).toBe("## 雨停了，\n\n门开着\n");
    });

    it("星号读成强调和加粗，不留在字里；原来就是心声的不再套一层；作者自己的星号照样在", () => {
        expect(rewritten("他想，*她在等我先开口。*\n", "他想，*她在等我开口。*")).toBe("他想，*她在等我开口。*\n");
        expect(rewritten("他想，她在等。门开了。\n", "他想，*她在等我。***门**开了。")).toBe("他想，*她在等我。***门**开了。\n");
        expect(rewritten("别看我。他想。\n", "*别看我。*他想。")).toBe("*别看我。*他想。\n");
        // 只给注音里的一个字加粗：注音不拆开。
        expect(rewritten(`<ruby text="xīng xiá">星瑕</ruby>没说话。\n`, "**星**瑕没说话。")).toBe(`**<ruby text="xīng xiá">星瑕</ruby>**没说话。\n`);
        const literal = "纸上写着\\*保密\\*两个字，他没动。\n";
        expect(rewritten(literal, "纸上写着*保密*两个字，他没有动。")).toBe("纸上写着\\*保密*两个字，他没有动。\n");
        expect(rewritten(literal, "纸上写着*保密*两个字，*他没有动。*")).toBe("纸上写着\\*保密\\*两个字，*他没有动。*\n");
    });

    it("稿停在原文的任意一个字上：收下以后这个字后面接着原文，不重也不漏", () => {
        const original = "星瑾没去碰那张卡。她看着蛋糕上的字，看了很久。";
        const draft = "星瑾没去碰那张卡，指尖在桌沿上停了一下。她看着蛋糕上的字，看了很久。";
        const fresh = "，指尖在桌沿上停了一下";
        for (let length = 9 + fresh.length; length < draft.length; length += 1) {
            expect(rewritten(`雨停了。\n\n${original}\n`, draft.slice(0, length), {from: original, cut: true})).toBe(`雨停了。\n\n${draft}\n`);
        }
        // 报告里的那一处：停在“。她”。
        expect(rewritten(`${original}\n`, "星瑾没去碰那张卡，指尖在桌沿上停了一下。她", {cut: true})).toBe(`${draft}\n`);
    });

    it("图片夹在改动里：没被改掉的图还在", () => {
        expect(rewritten("他看![图](a.png)了。\n", `她看了看${"\uFFFC"}了一眼。`)).toContain("![图](a.png)");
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
        expect(page(editor)[1]).toContain("+垂眼核对钞票+-语气平板-");
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["雨停了又下。", DRAFT, "门关上了。"]);
    });

    it("打不进去的时候说一声；别处打字、程序重载不说", () => {
        const editor = open(STORY);
        let blocked = 0;
        select(editor, "语气平板");
        openInlineDraft(editor, {onBlocked: () => void (blocked += 1)});
        type(editor, "坏");
        expect(blocked).toBe(1);
        cursorAfter(editor, "雨停了");
        type(editor, "又下");
        expect(blocked).toBe(1);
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

describe("换走再回来", () => {
    it("前面多了字，原文只有一处一样时找得到；改过了、有两处一样时找不到", () => {
        const editor = open(STORY);
        select(editor, "语气平板");
        openInlineDraft(editor);
        const place = inlineDraftPlace(editor.state)!;
        closeInlineDraft(editor);
        expect(findInlineDraftPlace(editor.state.doc, place)).toEqual({from: place.from, to: place.to});
        cursorAfter(editor, "雨停了");
        type(editor, "又下");
        const at = findInlineDraftPlace(editor.state.doc, place)!;
        expect(editor.state.doc.textBetween(at.from, at.to)).toBe("语气平板");
        expect(openInlineDraft(editor, {at})).toBe(true);
        closeInlineDraft(editor);
        cursorAfter(editor, "门关上了");
        type(editor, "，语气平板");
        expect(findInlineDraftPlace(editor.state.doc, place)).toBeNull();
        expect(findInlineDraftPlace(open("雨停了。\n").state.doc, place)).toBeNull();
    });
});

describe("写新稿", () => {
    it("空段落：稿画在它的位置，一个个出字；收下后替掉它，星号里的心声成了强调；撤销一步退回", () => {
        const editor = open("门关上了。\n");
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
        editor.commands.splitBlock();
        expect(openInlineDraft(editor)).toBe(true);
        expect(drawn(editor, "p:last-child .nb-markdown-held-caret")).toHaveLength(1);
        expect(inlineDraftSource(editor, {before: 3, after: 9})).toEqual({places: [{selection: "", before: "上了。"}], after: ""});
        streamInlineDraft(editor, "");
        expect(page(editor)).toEqual(["门关上了。", "", "+|+"]);
        expect(drawn(editor, ".nb-inline-draft-blank")).toHaveLength(1);
        streamInlineDraft(editor, "雨檐在滴水。\n*别看");
        expect(page(editor).slice(2)).toEqual(["+雨檐在滴水。+", "+别看|+"]);
        reviewInlineDraft(editor, "雨檐在滴水。\n\n*别看我。*他想。");
        expect(page(editor).slice(2)).toEqual(["+雨檐在滴水。+", "+别看我。他想。+"]);
        expect(drawn(editor, "ins em")).toEqual(["别看我。"]);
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
        expect(inlineDraftSource(editor, {before: 99, after: 99})).toEqual({places: [{selection: "", before: "雨停了。"}], after: "门关上了。"});
        reviewInlineDraft(editor, "风还在。");
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["雨停了。", "风还在。", "门关上了。"]);
        expect(drawn(editor, ".nb-inline-draft-blank")).toEqual([]);
        const code = open("```\nx\n```\n");
        code.commands.setTextSelection(2);
        expect(openInlineDraft(code)).toBe(false);
    });
});

describe("几处一起改", () => {
    const THREE = `雨停了，**谁**也没动。\n\n<ruby text="xīng xiá">星瑕</ruby>先开口。门开着。\n\n门关上了，灯灭了。\n`;
    /** 圈上三处，各自交一份稿；返回各处的 id。 */
    const three = (editor: Editor): number[] => {
        // 故意不按先后圈：排序由编辑器管。
        const ids = ["灯灭了。", "雨停了，", "先开口。"].map((text) => {
            select(editor, text);
            return drafts.openInlineDraft(editor)!;
        });
        const [last, first, middle] = ids as [number, number, number];
        drafts.reviewInlineDraft(editor, first, "雨停了，屋檐还在滴水。\n");
        drafts.reviewInlineDraft(editor, middle, "先开口，\n声音很轻。");
        drafts.reviewInlineDraft(editor, last, "灯灭了。\n*没人说话。*");
        return [first, middle, last];
    };

    it("按正文里的先后排；要改的原文与夹在中间的正文一起交出去，中间太长时去掉一截", () => {
        const editor = open(THREE);
        const ids = three(editor);
        expect(drafts.inlineDrafts(editor.state).map((draft) => draft.id)).toEqual(ids);
        expect(inlineDraftSource(editor, {before: 99, after: 99})).toEqual({places: [{before: "", selection: "雨停了，"}, {before: "谁也没动。\n星瑕", selection: "先开口。"}, {before: "门开着。\n门关上了，", selection: "灯灭了。"}], after: ""});
        expect(inlineDraftSource(editor, {before: 99, between: 9, after: 99})!.places[2]!.before).toBe("门开\n……\n了，");
    });

    it("收下一处：只写这一处，别处的稿还画在各自的字上，再收照样落对；各退各的一步", () => {
        const editor = open(THREE);
        const [first, middle, last] = three(editor) as [number, number, number];
        const steps: string[] = [file(editor)];
        for (const id of [middle, first, last]) {
            expect(drafts.applyInlineDraft(editor, [id])).toBe(true);
            steps.push(save(editor));
        }
        expect(steps.slice(1)).toEqual([
            `雨停了，**谁**也没动。\n\n<ruby text="xīng xiá">星瑕</ruby>先开口，\n\n声音很轻。门开着。\n\n门关上了，灯灭了。\n`,
            `雨停了，屋檐还在滴水。**谁**也没动。\n\n<ruby text="xīng xiá">星瑕</ruby>先开口，\n\n声音很轻。门开着。\n\n门关上了，灯灭了。\n`,
            `雨停了，屋檐还在滴水。**谁**也没动。\n\n<ruby text="xīng xiá">星瑕</ruby>先开口，\n\n声音很轻。门开着。\n\n门关上了，灯灭了。\n\n*没人说话。*\n`,
        ]);
        for (const before of [steps[2], steps[1], steps[0]]) {
            editor.commands.undo();
            expect(file(editor)).toBe(before);
        }
    });

    it("整轮收下是一步撤销，与一处一处收写出来的一样；退掉的一处原文不动", () => {
        const one = open(THREE);
        for (const id of three(one)) drafts.applyInlineDraft(one, [id]);
        const all = open(THREE);
        expect(drafts.applyInlineDraft(all, three(all))).toBe(true);
        expect(drafts.inlineDrafts(all.state)).toEqual([]);
        expect(save(all)).toBe(save(one));
        all.commands.undo();
        expect(file(all)).toBe(file(open(THREE)));
        const some = open(THREE);
        const [first, middle, last] = three(some) as [number, number, number];
        drafts.closeInlineDraft(some, [middle]);
        drafts.applyInlineDraft(some, [first, last]);
        expect(save(some)).toBe(`雨停了，屋檐还在滴水。**谁**也没动。\n\n<ruby text="xīng xiá">星瑕</ruby>先开口。门开着。\n\n门关上了，灯灭了。\n\n*没人说话。*\n`);
    });

    it("同一段里挨着的两处：先收哪一处都不错位", () => {
        for (const order of [[0, 1], [1, 0]]) {
            const editor = open("他走过去，推开门。\n");
            const ids = ["他走过去，", "推开门。"].map((text) => {
                select(editor, text);
                return drafts.openInlineDraft(editor)!;
            });
            drafts.reviewInlineDraft(editor, ids[0]!, "他慢慢走过去，站了一会儿，");
            drafts.reviewInlineDraft(editor, ids[1]!, "才推开那扇门。");
            for (const at of order) drafts.applyInlineDraft(editor, [ids[at]!]);
            expect(save(editor)).toBe("他慢慢走过去，站了一会儿，才推开那扇门。\n");
        }
    });

    it("其中一处的原文被别处改了：只作废那一处，别的照收", () => {
        const editor = open(THREE);
        const [first, middle, last] = three(editor) as [number, number, number];
        select(editor, "先开口");
        editor.view.dispatch(editor.state.tr.insertText("没开口").setMeta("addToHistory", false));
        expect(drafts.inlineDrafts(editor.state).map((draft) => draft.id)).toEqual([first, last]);
        expect(drafts.applyInlineDraft(editor, [middle])).toBe(false);
        drafts.applyInlineDraft(editor, [first, last]);
        expect(paragraphs(editor)).toEqual(["雨停了，屋檐还在滴水。谁也没动。", "星瑕没开口。门开着。", "门关上了，灯灭了。", "没人说话。"]);
    });

    it("往哪一处打字都打不进去，说得出是哪一处；圈在同一个字上的换成后圈的", () => {
        const editor = open(STORY);
        const blocked: number[] = [];
        const onBlocked = (id: number): void => void blocked.push(id);
        select(editor, "两秒");
        drafts.openInlineDraft(editor, {onBlocked});
        select(editor, "语气平板");
        const second = drafts.openInlineDraft(editor, {onBlocked});
        type(editor, "坏");
        expect(blocked).toEqual([second]);
        select(editor, "只停了两秒，便上前");
        drafts.openInlineDraft(editor, {onBlocked});
        expect(drafts.inlineDrafts(editor.state).map((draft) => editor.state.doc.textBetween(draft.from, draft.to))).toEqual(["只停了两秒，便上前", "语气平板"]);
    });

    it("标了号的几处各有一个号，正看着的那一处认得出；号不混进正文的字", () => {
        const editor = open(STORY);
        const ids = ["两秒", "语气平板"].map((text) => {
            select(editor, text);
            return drafts.openInlineDraft(editor)!;
        });
        const numbers = (): string[] => [...editor.view.dom.querySelectorAll<HTMLElement>(".nb-inline-draft-number")].map((item) => `${item.dataset.number!}${item.dataset.current === "true" ? "*" : ""}`);
        expect(numbers()).toEqual([]);
        drafts.markInlineDrafts(editor, new Map([[ids[0]!, 1], [ids[1]!, 2]]), ids[1]!);
        expect(numbers()).toEqual(["1", "2*"]);
        expect(page(editor)[1]).toBe("他只停了两秒，便上前。“包起来。”他语气平板。");
        drafts.closeInlineDraft(editor, [ids[0]!]);
        expect(numbers()).toEqual(["2*"]);
    });

    it("从带注音的字圈起时号让开注音，从注音中间圈起也一样；别处不让", () => {
        const editor = open("雨停了，<ruby text=\"xīng xiá\">星瑕</ruby>没动。\n");
        for (const [text, lead] of [["星瑕没动", "0"], ["瑕没动", "1"], ["没动", null]] as const) {
            select(editor, text);
            const id = drafts.openInlineDraft(editor)!;
            drafts.markInlineDrafts(editor, new Map([[id, 1]]), id);
            const number = editor.view.dom.querySelector<HTMLElement>(".nb-inline-draft-number")!;
            expect(number.dataset.ruby === undefined ? null : number.style.getPropertyValue("--nb-inline-draft-lead"), text).toBe(lead);
            drafts.closeInlineDraft(editor, [id]);
        }
    });
});

describe("收下时在同一撤销步标批注已处理", () => {
    /** 校验存成 Markdown 再读回来、一次撤销逐字节回原样、再重做又回来。 */
    function checkRoundTrip(editor: Editor, originalMarkdown: string, expectedAfter: {readonly unresolved: readonly string[]; readonly mustContain?: readonly string[]; readonly mustNotContain?: readonly string[]}): void {
        const written = save(editor);
        for (const part of expectedAfter.mustContain ?? []) expect(written).toContain(part);
        for (const part of expectedAfter.mustNotContain ?? []) expect(written).not.toContain(part);
        const reloaded = open(written);
        expect(listComments(reloaded.state.doc).map((item) => item.body)).toEqual([...expectedAfter.unresolved]);
        expect(save(reloaded)).toBe(written);
        // 一次 Ctrl+Z：正文与批注一起逐字节回到收下之前。
        editor.commands.undo();
        expect(save(editor)).toBe(originalMarkdown);
        // 再重做：改好的正文与已处理批注一起回来。
        editor.commands.redo();
        expect(save(editor)).toBe(written);
    }

    it("不传回调时行为与以前完全一样：批注留着没标，一次撤销回到原样", () => {
        const source = `星瑾轻哼一声叫了声“<comment body="只叫哥哥">老哥</comment>”，转身进了屋。\n`;
        const editor = open(source);
        select(editor, "星瑾轻哼一声叫了声“老哥”，转身进了屋。");
        const id = drafts.openInlineDraft(editor)!;
        drafts.reviewInlineDraft(editor, id, "星瑾轻哼一声叫了声“哥哥”，转身进了屋。");
        expect(drafts.applyInlineDraft(editor, [id])).toBe(true);
        expect(listComments(editor.state.doc).map((item) => item.body)).toEqual(["只叫哥哥"]);
        checkRoundTrip(editor, source, {unresolved: ["只叫哥哥"], mustContain: [`<comment body="只叫哥哥">哥哥</comment>`]});
    });

    it("标两字改整句：只改那两字、或连着边界整段换掉时，批注都带着意见标成已处理；一次撤销与重做逐字节还原", () => {
        // 1) 仅改那两字（批注标记原位保留）
        const source = `星瑾轻哼一声叫了声“<comment body="只叫哥哥" at="2026-12-31T10:00:00.000Z">老哥</comment>”，转身进了屋。\n`;
        const exact = open(source);
        const refExact = refOf(listComments(exact.state.doc)[0]!);
        select(exact, "星瑾轻哼一声叫了声“老哥”，转身进了屋。");
        const idExact = drafts.openInlineDraft(exact)!;
        drafts.reviewInlineDraft(exact, idExact, "星瑾轻哼一声叫了声“哥哥”，转身进了屋。");
        expect(drafts.applyInlineDraft(exact, [idExact], {after: (tr, {before, mapping}) => void resolveCommentInTransaction(tr, before, refExact, mapping)})).toBe(true);
        expect(listComments(exact.state.doc)).toEqual([]);
        checkRoundTrip(exact, source, {unresolved: [], mustContain: [`<comment body="只叫哥哥" at="2026-12-31T10:00:00.000Z" done="true">哥哥</comment>`]});

        // 2) 批注所在的那一截连着周围一起被换掉：批注不消失，挂到换上来的新字上并标已处理
        const wider = open(source);
        const refWider = refOf(listComments(wider.state.doc)[0]!);
        select(wider, "星瑾轻哼一声叫了声“老哥”，转身进了屋。");
        const idWider = drafts.openInlineDraft(wider)!;
        drafts.reviewInlineDraft(wider, idWider, "星瑾低头叫了声哥哥，转身进了屋。");
        expect(drafts.applyInlineDraft(wider, [idWider], {after: (tr, {before, mapping}) => void resolveCommentInTransaction(tr, before, refWider, mapping)})).toBe(true);
        expect(listComments(wider.state.doc)).toEqual([]);
        checkRoundTrip(wider, source, {unresolved: [], mustContain: [`<comment body="只叫哥哥" at="2026-12-31T10:00:00.000Z" done="true">哥哥</comment>`]});

        // 3) 整句全换掉、原批注文字一字不留：批注挂到新句上并标已处理
        const replaced = open(source);
        const refReplaced = refOf(listComments(replaced.state.doc)[0]!);
        select(replaced, "星瑾轻哼一声叫了声“老哥”，转身进了屋。");
        const idReplaced = drafts.openInlineDraft(replaced)!;
        drafts.reviewInlineDraft(replaced, idReplaced, "她什么都没说，合上门走了。");
        expect(drafts.applyInlineDraft(replaced, [idReplaced], {after: (tr, {before, mapping}) => void resolveCommentInTransaction(tr, before, refReplaced, mapping)})).toBe(true);
        expect(listComments(replaced.state.doc)).toEqual([]);
        checkRoundTrip(replaced, source, {unresolved: [], mustContain: [`<comment body="只叫哥哥" at="2026-12-31T10:00:00.000Z" done="true">她什么都没说，合上门走了</comment>。`]});
    });

    it("改完一个字都不剩（整段删掉）：批注随字一起走，一次撤销连段带批注一起回来，重做再删", () => {
        const source = `第一段。\n\n<comment body="这一段多余，整段删掉">废话连篇的一整段。</comment>\n\n第三段。\n`;
        const editor = open(source);
        const ref = refOf(listComments(editor.state.doc)[0]!);
        select(editor, "废话连篇的一整段。", "第三段。");
        const id = drafts.openInlineDraft(editor)!;
        drafts.reviewInlineDraft(editor, id, "第三段。");
        expect(drafts.applyInlineDraft(editor, [id], {after: (tr, {before, mapping}) => void resolveCommentInTransaction(tr, before, ref, mapping)})).toBe(true);
        expect(listComments(editor.state.doc)).toEqual([]);
        checkRoundTrip(editor, source, {unresolved: [], mustNotContain: ["废话连篇", "这一段多余"]});
    });

    it("重叠批注与相邻批注：只标收下的那一条，别的批注意见与未处理状态都不被动到", () => {
        const source = `<comment body="外层留着">她<comment body="里层要改">快步</comment>走过门口</comment>，<comment body="相邻留着">没回头</comment>。\n`;
        const editor = open(source);
        const all = listComments(editor.state.doc);
        const inner = refOf(all.find((item) => item.body === "里层要改")!);
        select(editor, "她快步走过门口，没回头。");
        const id = drafts.openInlineDraft(editor)!;
        drafts.reviewInlineDraft(editor, id, "她放慢脚步走过门口，没回头。");
        expect(drafts.applyInlineDraft(editor, [id], {after: (tr, {before, mapping}) => void resolveCommentInTransaction(tr, before, inner, mapping)})).toBe(true);
        expect(listComments(editor.state.doc).map((item) => item.body)).toEqual(["外层留着", "相邻留着"]);
        checkRoundTrip(editor, source, {unresolved: ["外层留着", "相邻留着"], mustContain: [`body="里层要改" done="true"`, `body="外层留着"`, `body="相邻留着"`]});
    });

    it("多处里收两处退一处：两处批注标已处理、退回的那处留着，一次撤销全回原样", () => {
        const source = [
            `甲句里的<comment body="改甲">旧甲</comment>结束。`,
            `乙句里的<comment body="改乙">旧乙</comment>结束。`,
            `丙句里的<comment body="改丙">旧丙</comment>结束。`,
        ].join("\n\n") + "\n";
        const editor = open(source);
        const refs = listComments(editor.state.doc).map(refOf);
        const ids = ["甲句里的旧甲结束。", "乙句里的旧乙结束。", "丙句里的旧丙结束。"].map((sentence) => {
            select(editor, sentence);
            return drafts.openInlineDraft(editor)!;
        }) as [number, number, number];
        drafts.reviewInlineDraft(editor, ids[0], "甲句里的新甲结束。");
        drafts.reviewInlineDraft(editor, ids[1], "乙句里的新乙结束。");
        drafts.reviewInlineDraft(editor, ids[2], "丙句里的新丙结束。");
        // 退回第二处，一起收下第一、第三处
        drafts.closeInlineDraft(editor, [ids[1]]);
        const byId = new Map([[ids[0], refs[0]!], [ids[1], refs[1]!], [ids[2], refs[2]!]]);
        expect(drafts.applyInlineDraft(editor, [ids[0], ids[2]], {
            after: (tr, {ids: wrote, before, mapping}) => {
                for (const id of wrote) {
                    const target = byId.get(id);
                    if (target !== undefined) resolveCommentInTransaction(tr, before, target, mapping);
                }
            },
        })).toBe(true);
        expect(listComments(editor.state.doc).map((item) => item.body)).toEqual(["改乙"]);
        checkRoundTrip(editor, source, {
            unresolved: ["改乙"],
            mustContain: [`<comment body="改甲" done="true">新甲</comment>`, `<comment body="改乙">旧乙</comment>`, `<comment body="改丙" done="true">新丙</comment>`],
        });
    });

    it("回调抛错或试图改字：正文照样收下，批注留着不标，不让整次收下失败", () => {
        const source = `她看了<comment body="改掉">一眼</comment>表。\n`;
        // 1) 抛错
        const throwing = open(source);
        const ref1 = refOf(listComments(throwing.state.doc)[0]!);
        select(throwing, "她看了一眼表。");
        const id1 = drafts.openInlineDraft(throwing)!;
        drafts.reviewInlineDraft(throwing, id1, "她抬腕看了眼表。");
        expect(drafts.applyInlineDraft(throwing, [id1], {
            after: (tr, {before, mapping}) => {
                resolveCommentInTransaction(tr, before, ref1, mapping);
                throw new Error("boom");
            },
        })).toBe(true);
        expect(paragraphs(throwing)).toEqual(["她抬腕看了眼表。"]);
        // 抛错前加的那一步也不生效
        expect(listComments(throwing.state.doc).map((item) => item.body)).toEqual(["改掉"]);
        throwing.commands.undo();
        expect(save(throwing)).toBe(source);

        // 2) 试图改字
        const mutating = open(source);
        const ref2 = refOf(listComments(mutating.state.doc)[0]!);
        select(mutating, "她看了一眼表。");
        const id2 = drafts.openInlineDraft(mutating)!;
        drafts.reviewInlineDraft(mutating, id2, "她抬腕看了眼表。");
        expect(drafts.applyInlineDraft(mutating, [id2], {
            after: (tr, {before, mapping}) => {
                resolveCommentInTransaction(tr, before, ref2, mapping);
                tr.insertText("偷加的字", 1);
            },
        })).toBe(true);
        expect(paragraphs(mutating)).toEqual(["她抬腕看了眼表。"]);
        expect(listComments(mutating.state.doc).map((item) => item.body)).toEqual(["改掉"]);
    });

    it("块批注收下后标已处理，一次撤销与重做还原", () => {
        const source = `<comment body="整段收紧">\n他站在门外，等了足足十分钟。\n</comment>\n`;
        const editor = open(source);
        const ref = refOf(listComments(editor.state.doc)[0]!);
        select(editor, "他站在门外，等了足足十分钟。");
        const id = drafts.openInlineDraft(editor)!;
        drafts.reviewInlineDraft(editor, id, "他在门外等了十分钟。");
        expect(drafts.applyInlineDraft(editor, [id], {after: (tr, {before, mapping}) => void resolveCommentInTransaction(tr, before, ref, mapping)})).toBe(true);
        expect(listComments(editor.state.doc)).toEqual([]);
        checkRoundTrip(editor, source, {unresolved: [], mustContain: [`<comment body="整段收紧" done="true">`, "他在门外等了十分钟。"]});
    });

    it("hoverInlineDraft 只叠加与清除悬停高亮装饰，不修改文档内容也不进撤销历史", () => {
        const source = "第一句要改。\n\n第二句也要改。\n";
        const editor = open(source);
        select(editor, "第一句要改。");
        const first = drafts.openInlineDraft(editor)!;
        select(editor, "第二句也要改。");
        const second = drafts.openInlineDraft(editor)!;

        drafts.hoverInlineDraft(editor, first);
        expect(editor.view.dom.querySelectorAll(`[data-draft-hover="${String(first)}"]`).length).toBeGreaterThan(0);
        expect(editor.view.dom.querySelectorAll(".nb-inline-draft-hover").length).toBeGreaterThan(0);
        expect(editor.view.dom.querySelectorAll(`[data-draft-hover-block="${String(first)}"]`).length).toBe(1);
        expect(save(editor)).toBe(source);

        drafts.hoverInlineDraft(editor, second);
        expect(editor.view.dom.querySelectorAll(`[data-draft-hover="${String(first)}"]`).length).toBe(0);
        expect(editor.view.dom.querySelectorAll(`[data-draft-hover="${String(second)}"]`).length).toBeGreaterThan(0);

        drafts.hoverInlineDraft(editor, null);
        expect(editor.view.dom.querySelectorAll(".nb-inline-draft-hover").length).toBe(0);
        expect(editor.view.dom.querySelectorAll(".nb-inline-draft-hover-block").length).toBe(0);

        // 传入不存在的 id 自动清除高亮，关闭被悬停的草稿后自动清理
        drafts.hoverInlineDraft(editor, first);
        drafts.closeInlineDraft(editor, [first]);
        expect(editor.view.dom.querySelectorAll(".nb-inline-draft-hover").length).toBe(0);
        expect(save(editor)).toBe(source);
    });

    it("hoverInlineDraft 对空段落上的 insert 草稿在对照态直接高亮渲染出的新稿段落 widget", () => {
        const editor = open("前一段。\n\n\n\n后一段。\n");
        // 将光标放到中间空段落
        let blankPos = -1;
        editor.state.doc.descendants((node, pos) => {
            if (node.type.name === "paragraph" && node.content.size === 0 && blankPos < 0) blankPos = pos + 1;
        });
        expect(blankPos).toBeGreaterThan(0);
        const id = drafts.openInlineDraft(editor, {kind: "insert", at: {from: blankPos, to: blankPos}})!;
        expect(drafts.reviewInlineDraft(editor, id, "新补写的一段过渡正文。")).toBe(true);
        // 空段落自身带 .nb-inline-draft-blank，悬停高亮必须叠加到可见的 .nb-inline-draft-paragraphs widget 根元素上
        drafts.hoverInlineDraft(editor, id);
        const hoveredWidget = editor.view.dom.querySelector<HTMLElement>(`.nb-inline-draft-paragraphs.nb-inline-draft-hover[data-draft-hover="${String(id)}"]`);
        expect(hoveredWidget).not.toBeNull();
        expect(hoveredWidget!.textContent).toContain("新补写的一段过渡正文。");

        drafts.hoverInlineDraft(editor, null);
        expect(editor.view.dom.querySelector(".nb-inline-draft-paragraphs.nb-inline-draft-hover")).toBeNull();
    });
});
