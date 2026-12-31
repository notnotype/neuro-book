/** 正文里的 AI 改稿（docs/specs/workbench/inline-ai.md 输出 3 到 9）：真实语言与真实 Tiptap，断言画在正文里的稿、写进去的文档与撤销。 */
import {Editor} from "@tiptap/core";
import {TextSelection} from "@tiptap/pm/state";
import {afterEach, describe, expect, it} from "vitest";

import {codecFor, defaultMarkdownLanguage} from "../language";
import type {SourceMap} from "../language";
import {applyInlineDraft, closeInlineDraft, decideInlineDraft, findInlineDraftPlace, inlineDraft, inlineDraftPlace, inlineDraftSource, MarkdownInlineDraft, openInlineDraft, plainInlineDraft, reviewInlineDraft, streamInlineDraft} from "./inline-draft";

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
    const editor = new Editor({element, extensions: [...language.extensions, MarkdownInlineDraft]});
    editors.push(editor);
    // 建好时的内容不进历史：撤销到底就是这份原文。
    const {doc, map} = codecFor(editor.schema, language).read(markdown);
    maps.set(editor, map);
    editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, doc.content).setMeta("addToHistory", false));
    return editor;
}
/** 交给宿主画的新稿，一段一行，心声用 `*` 包着。 */
const lines = (editor: Editor): string[] => inlineDraft(editor.state)!.lines.map((line) => line.map((part) => (part.emphasis ? `*${part.text}*` : part.text)).join(""));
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
const file = (editor: Editor): string => codecFor(editor.schema, language).write(editor.state.doc, maps.get(editor)!).text;
/** 真的存一次盘：写出全文，再像宿主那样把读回的写法（`**` 还是 `__`）填回编辑器，不进历史。 */
const save = (editor: Editor): string => {
    const result = codecFor(editor.schema, language).write(editor.state.doc, maps.get(editor)!);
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

    it("稿盖着的几段退淡；收下后没换掉的字转浓，新写的不动，放完就撤掉", () => {
        const editor = open(STORY);
        select(editor, "他只停了两秒", "门关上了。");
        openInlineDraft(editor);
        reviewInlineDraft(editor, `${DRAFT}\n门关上了。\n灯灭了。`);
        expect(editor.view.dom.querySelectorAll(".nb-inline-draft-block").length).toBe(2);
        plainInlineDraft(editor, true);
        expect(editor.view.dom.querySelectorAll(".nb-inline-draft-block").length).toBe(0);
        plainInlineDraft(editor, false);
        applyInlineDraft(editor);
        expect(paragraphs(editor)).toEqual(["雨停了。", DRAFT, "门关上了。", "灯灭了。"]);
        expect(editor.view.dom.querySelectorAll(".nb-inline-draft-block").length).toBe(0);
        const old = ["他", "，便上前。“包起来。”他", "。", "门关上了。"];
        expect(drawn(editor, ".nb-inline-draft-accepted")).toEqual(old);
        cursorAfter(editor, "雨停了");
        type(editor, "又下");
        expect(drawn(editor, ".nb-inline-draft-accepted")).toEqual(old);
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
