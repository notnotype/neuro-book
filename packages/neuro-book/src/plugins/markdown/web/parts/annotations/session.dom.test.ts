/**
 * 正文标记的画法与调度（docs/specs/workbench/prose-marks.md）：happy-dom 里真实的 Tiptap 编辑器加全部语法扩展，正文经编解码器读入；
 * 时钟由用例推进。命中由用例给的贡献方交来，对话用真实的那一份。
 */

import {Editor} from "@tiptap/core";
import {TextSelection} from "@tiptap/pm/state";
import {closeHistory, undo} from "@tiptap/pm/history";
import {afterEach, describe, expect, it} from "vitest";

import {defaultChipEnv} from "@notnotype/nb-markdown/chip";
import {createMarkdownEditorExtensions} from "@notnotype/nb-markdown/editor";
import {codecFor, defaultMarkdownLanguage} from "@notnotype/nb-markdown/language";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {AnnotationChannel} from "../../../shared/annotations";
import type {AnnotationHit, AnnotationProvider, AnnotationRequest} from "../../contracts";
import type {ActiveAnnotation} from "./catalog";
import {createDialogueProvider} from "./dialogue";
import {MarkdownAnnotations, paintedNotes} from "./paint";
import {AnnotationSession, INPUT_IDLE_MS, INPUT_MAX_MS, SCAN_TIMEOUT_MS} from "./session";

const language = defaultMarkdownLanguage();
const cleanups: Array<() => void> = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function kindOf(id: string, channel: AnnotationChannel, provider: AnnotationProvider): ActiveAnnotation {
    return {id, declaration: {title: id, channel, setting: "test/on", order: 1, sample: {text: "样", tone: "person"}}, setting: {} as ActiveAnnotation["setting"], provider: () => provider};
}

/** 把给定的词都标出来；`words` 换了以后 `changed()`。 */
function wordProvider(words: string[]) {
    const listeners = new Set<() => void>();
    const requests: AnnotationRequest[] = [];
    const provider: AnnotationProvider = {
        scan: async (request) => {
            requests.push(request);
            const hits: AnnotationHit[] = [];
            for (const {key, text} of request.blocks) for (const word of words) for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) hits.push({block: key, from: at, to: at + word.length, tone: "person"});
            return {ok: true, value: hits};
        },
        onDidInvalidate: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
    return {provider, requests, listeners, change: (...next: string[]) => {
        words.splice(0, words.length, ...next);
        for (const listener of listeners) listener();
    }};
}

const dialogue = (straight = true): ActiveAnnotation => kindOf("test.dialogue", "speech", createDialogueProvider({straightQuotes: () => straight, enable: async () => true, disable: async () => true, onDidChange: () => () => undefined}));

function open(markdown: string, kinds: ReadonlyArray<ActiveAnnotation>, binding = "甲") {
    const host = document.createElement("div");
    document.body.append(host);
    const editor = new Editor({element: host, extensions: [...createMarkdownEditorExtensions({language, placeholder: "", host: {base: () => null, assets: null, chips: defaultChipEnv}, commentMarkerLabel: null}), MarkdownAnnotations]});
    editor.commands.setContent(codecFor(editor.schema, language).read(markdown).doc.toJSON());
    const clock = new ManualClock();
    const problems: string[] = [];
    const session = new AnnotationSession({clock, viewport: () => null, changed: () => undefined, report: (_kind, code) => problems.push(code)});
    editor.on("transaction", ({transaction}) => session.transaction(transaction));
    session.attach(editor, binding, "project://a.md", kinds);
    cleanups.push(() => {
        session.detach();
        editor.destroy();
        host.remove();
    });
    /** 画着的字。名字一片一个；对话切成几片，从开引号起并成一处。 */
    const marked = (channel: "name" | "speech" = "name"): string[] => (channel === "name" ? [...host.querySelectorAll(".nb-mark-name")].map((item) => item.textContent ?? "") : speechOf(host).map((pieces) => pieces.map((piece) => piece.textContent ?? "").join("")));
    const settledTo = (expected: readonly string[], channel: "name" | "speech" = "name") => waitUntil(`画成 ${expected.join("、")}`, () => (JSON.stringify(marked(channel)) === JSON.stringify(expected) ? true : null));
    /** 在文字 `after` 后面打字。 */
    const type = (after: string, text: string): void => {
        let at = -1;
        editor.state.doc.descendants((node, pos) => {
            const found = node.isText ? node.text!.indexOf(after) : -1;
            if (at < 0 && found >= 0) at = pos + found + after.length;
        });
        editor.view.dispatch(editor.state.tr.insertText(text, at));
    };
    return {editor, host, clock, session, problems, marked, settledTo, type};
}

/** 每一处对话的各片，中间的字有里外两层时取最外一层。 */
function speechOf(host: HTMLElement): HTMLElement[][] {
    const out: HTMLElement[][] = [];
    for (const piece of host.querySelectorAll<HTMLElement>(".nb-mark-speech")) {
        if (piece.parentElement?.closest(".nb-mark-speech")) continue;
        if (piece.classList.contains("nb-mark-speech-open")) out.push([]);
        out.at(-1)!.push(piece);
    }
    return out;
}

describe("画法", () => {
    it("名字跨过粗体照样整个标出来，两头才有圆角", async () => {
        const {host, settledTo} = open("见到星**瑕**了\n", [kindOf("a", "name", wordProvider(["星瑕"]).provider)]);
        await settledTo(["星", "瑕"]);
        const [first, last] = [...host.querySelectorAll(".nb-mark-name")];
        expect([first!.classList.contains("nb-mark-start"), first!.classList.contains("nb-mark-end")]).toEqual([true, false]);
        expect([last!.classList.contains("nb-mark-start"), last!.classList.contains("nb-mark-end")]).toEqual([false, true]);
    });

    it("名字里一个字有注音：整个名字标出来，底色都避开读音，读音原样还在", async () => {
        const {host, settledTo} = open("见到星<ruby text=\"xiá\">瑕</ruby>了\n", [kindOf("a", "name", wordProvider(["星瑕"]).provider)]);
        await settledTo(["星", "瑕"]);
        expect([...host.querySelectorAll(".nb-mark-name")].every((item) => item.classList.contains("nb-mark-ruby"))).toBe(true);
        expect(host.querySelector("rt")?.textContent).toBe("xiá");
        expect(host.querySelector("rt")?.closest(".nb-mark-name")).toBeNull();
    });

    it("一句对话连引号一起标，首尾引号各是一片，中间的字有里外两层；没有内容的一对引号不标", async () => {
        const {host, settledTo} = open("她说：“走**吧**。”没回答：“”\n", [dialogue()]);
        await settledTo(["“走吧。”"], "speech");
        const [pieces] = speechOf(host);
        expect(pieces!.map(({textContent}) => textContent)).toEqual(["“", "走", "吧", "。", "”"]);
        expect(pieces!.map((piece) => piece.querySelectorAll(".nb-mark-speech").length)).toEqual([0, 1, 1, 1, 0]);
        expect([host.querySelector(".nb-mark-speech-open")?.textContent, host.querySelector(".nb-mark-speech-close")?.textContent]).toEqual(["“", "”"]);
    });

    it("台词里的名字两种画法都在，各占一层元素", async () => {
        const {host, settledTo} = open("“给星瑾”她说\n", [kindOf("a", "name", wordProvider(["星瑾"]).provider), dialogue()]);
        await settledTo(["“给星瑾”"], "speech");
        await settledTo(["星瑾"]);
        const name = host.querySelector(".nb-mark-name")!;
        expect(name.classList.contains("nb-mark-speech")).toBe(false);
        expect(name.closest(".nb-mark-speech") ?? name.querySelector(".nb-mark-speech")).not.toBeNull();
    });

    it("长章里离视口远的段落从简：对话的底照样从开引号铺到闭引号，圆头也在，只有折行的断口不淡", async () => {
        // happy-dom 不排版：每段高 100，窗口高 768，前一段在视口里、后面的都在很远的下面。
        const measured = HTMLElement.prototype.getBoundingClientRect;
        HTMLElement.prototype.getBoundingClientRect = function () {
            const at = [...(this.parentElement?.children ?? [])].indexOf(this);
            return this.matches(".ProseMirror") ? new DOMRect(0, 0, 600, 9000) : this.matches(".ProseMirror > p") ? new DOMRect(0, at * 3000, 600, 3000) : new DOMRect(0, 0, 600, 20);
        };
        cleanups.push(() => void (HTMLElement.prototype.getBoundingClientRect = measured));
        const {host, settledTo} = open("“走吧。”她说\n\n雨停了。\n\n“给星瑾**留**着。”她说\n", [kindOf("a", "name", wordProvider(["星瑾"]).provider), dialogue()]);
        await settledTo(["“走吧。”", "“给星瑾留着。”"], "speech");
        // 滚一下，停下来以后量出视口在哪。
        document.dispatchEvent(new Event("scroll"));
        await waitUntil("后面的段落从简", () => (host.querySelector("p:last-child .nb-mark-speech .nb-mark-speech") === null ? true : null));
        const [near, far] = speechOf(host);
        const shape = (pieces: HTMLElement[]): string[] => pieces.map((piece) => `${piece.textContent ?? ""}${piece.classList.contains("nb-mark-speech-open") ? " 左圆头" : ""}${piece.classList.contains("nb-mark-speech-close") ? " 右圆头" : ""}${piece.querySelector(".nb-mark-speech") === null ? "" : " 断口淡"}`);
        expect(shape(near!)).toEqual(["“ 左圆头", "走吧。 断口淡", "” 右圆头"]);
        expect(shape(far!)).toEqual(["“ 左圆头", "给", "星瑾", "留", "着。", "” 右圆头"]);
        expect(far!.map((piece) => piece.querySelectorAll("span").length)).toEqual([0, 0, 0, 0, 0, 0]);
    });

    it("手写了底色、字色的字各有记号，轮到哪样就让哪样；行内代码与链接里的名字不认，对话照样穿过去", async () => {
        const {host, settledTo, marked} = open("<mark style=\"background-color: #ffee00\">星瑕</mark>与星瑕，`星瑕`，[星瑕](https://a.b)。“<span style=\"color: #ff0000\">红</span>[链](https://a.b)”\n", [kindOf("a", "name", wordProvider(["星瑕"]).provider), dialogue()]);
        await settledTo(["“红链”"], "speech");
        expect(marked()).toEqual(["星瑕", "星瑕"]);
        expect([...host.querySelectorAll(".nb-mark-name")].map((item) => item.classList.contains("nb-mark-own-wash"))).toEqual([true, false]);
        expect(speechOf(host)[0]!.map((piece) => piece.classList.contains("nb-mark-own-ink"))).toEqual([false, true, true, false]);
    });

    it("选区碰到的名字收起底色，放开又回来；光标所在的段另有记号", async () => {
        const {editor, host, settledTo} = open("星瑕来了\n\n星瑕走了\n", [kindOf("a", "name", wordProvider(["星瑕"]).provider)]);
        await settledTo(["星瑕", "星瑕"]);
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2, 4)));
        expect([...host.querySelectorAll(".nb-mark-name")].map((item) => item.classList.contains("nb-mark-yield"))).toEqual([true, false]);
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 9)));
        expect(host.querySelectorAll(".nb-mark-yield").length).toBe(0);
        expect(host.querySelector(".nb-mark-here")?.textContent).toBe("星瑕走了");
    });

    it("选区碰到一句对话的一角：整句的每一层都收起，里面没碰到的名字与旁边那句不动", async () => {
        const {editor, host, settledTo} = open("“走**吧**，星瑾，去星家。”她说，“好。”\n", [dialogue(), kindOf("a", "name", wordProvider(["星瑾", "星家"]).provider)]);
        await settledTo(["“走吧，星瑾，去星家。”", "“好。”"], "speech");
        await settledTo(["星瑾", "星家"]);
        const yields = (selector: string): ReadonlyArray<string> => [...new Set([...host.querySelectorAll(selector)].map((item) => `${item.textContent}：${item.classList.contains("nb-mark-yield")}`))];
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2, 3)));
        const [first, second] = [host.querySelectorAll(".nb-mark-speech:not(.nb-mark-yield)"), yields(".nb-mark-name")];
        // 名词把一句话切开以后，每一截上里外两层的先后不一定相同：逐层查，不只查最外面那层。
        expect([...first].map((item) => item.textContent).every((text) => ["“", "好。", "”"].includes(text ?? ""))).toBe(true);
        expect(second).toEqual(["星瑾：false", "星家：false"]);
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 6, 7)));
        expect(yields(".nb-mark-name")).toEqual(["星瑾：true", "星家：false"]);
    });

    it("不进文档、不进撤销：标完以后正文没变，撤销退的是作者打的字", async () => {
        const {editor, clock, settledTo, type} = open("星瑕来了\n", [kindOf("a", "name", wordProvider(["星瑕"]).provider)]);
        await settledTo(["星瑕"]);
        const before = editor.state.doc.toJSON();
        // 载入正文与打字离得太近，撤销历史会并成一步。
        editor.view.dispatch(closeHistory(editor.state.tr));
        type("来了", "，星瑕");
        clock.advance(INPUT_IDLE_MS);
        await settledTo(["星瑕", "星瑕"]);
        expect(editor.getHTML()).not.toContain("nb-mark");
        undo(editor.state, editor.view.dispatch);
        expect(editor.state.doc.toJSON()).toEqual(before);
    });
});

describe("对话", () => {
    it("嵌套的引号算在外层里，引号本身不着色；漏了半边的不染这一段后面，也不染下一段", async () => {
        const {settledTo} = open("他说：“她喊‘快走’就跑了。”然后“没说完\n\n下一段“好”\n", [dialogue()]);
        await settledTo(["“她喊‘快走’就跑了。”", "“好”"], "speech");
    });

    it("直引号按设置认或不认", async () => {
        const on = open("他说 \"好\"，“行”\n", [dialogue(true)]);
        await on.settledTo(["\"好\"", "“行”"], "speech");
        const off = open("他说 \"好\"，“行”\n", [dialogue(false)]);
        await off.settledTo(["“行”"], "speech");
    });
});

describe("调度", () => {
    it("连着打字：停手才算；一直不停也在上限内算一次，而且只算改过的段", async () => {
        const words = wordProvider(["星瑕"]);
        const {clock, settledTo, type} = open("甲\n\n星瑕\n", [kindOf("a", "name", words.provider)]);
        await settledTo(["星瑕"]);
        const asked = words.requests.length;
        let typed = "甲";
        for (let at = 0; at < INPUT_MAX_MS - 20; at += 20) {
            type(typed, "字");
            typed += "字";
            clock.advance(20);
        }
        expect(words.requests.length).toBe(asked);
        type(typed, "字");
        clock.advance(20);
        await waitUntil("一直在打字也算了一次", () => (words.requests.length === asked + 1 ? true : null));
        expect(words.requests.at(-1)!.blocks.map(({text}) => text)).toEqual([`${typed}字`]);
    });

    it("输入法选字中途不派发事务、不重算，选完再算", async () => {
        const words = wordProvider(["星瑕"]);
        const {editor, clock, session, settledTo, type} = open("甲\n", [kindOf("a", "name", words.provider)]);
        await waitUntil("第一遍算完", () => (words.requests.length === 1 ? true : null));
        let composing = true;
        Object.defineProperty(editor.view, "composing", {configurable: true, get: () => composing});
        type("甲", "星瑕");
        const during: string[] = [];
        const watch = (): void => void during.push("事务");
        editor.on("transaction", watch);
        clock.advance(INPUT_MAX_MS * 5);
        await Promise.resolve();
        editor.off("transaction", watch);
        expect({during, asked: words.requests.length}).toEqual({during: [], asked: 1});
        composing = false;
        session.compositionEnd();
        clock.advance(INPUT_IDLE_MS);
        await settledTo(["星瑕"]);
    });

    it("改名：失效以后整份重标，旧名字不留", async () => {
        const words = wordProvider(["星瑕"]);
        const {settledTo} = open("星瑕与星瑾\n", [kindOf("a", "name", words.provider)]);
        await settledTo(["星瑕"]);
        words.change("星瑾");
        await settledTo(["星瑾"]);
    });

    it("插件停用：当场撤掉它的，别的留着，也不再听它的失效通知", async () => {
        const words = wordProvider(["星瑕"]);
        const names = kindOf("a", "name", words.provider);
        const talk = dialogue();
        const {session, marked, settledTo} = open("星瑕说“好”\n", [names, talk]);
        await settledTo(["星瑕"]);
        await settledTo(["“好”"], "speech");
        session.use([talk]);
        expect({names: marked(), talk: marked("speech"), listeners: words.listeners.size}).toEqual({names: [], talk: ["“好”"], listeners: 0});
    });

    it("迟到的结果不画：算到一半这一段改了，画的是新一段的结果", async () => {
        const waiting: Array<() => void> = [];
        const inner = wordProvider(["星瑕"]).provider;
        const slow: AnnotationProvider = {scan: async (request, signal) => {
            const result = await inner.scan(request, signal);
            await new Promise<void>((resolve) => waiting.push(resolve));
            return result;
        }};
        const {clock, settledTo, marked, type} = open("甲星瑕\n", [kindOf("a", "name", slow)]);
        await waitUntil("第一次在算", () => (waiting.length === 1 ? true : null));
        type("甲星", "x");
        waiting[0]!();
        await waitUntil("第二次在算", () => {
            clock.advance(INPUT_IDLE_MS / 10);
            return waiting.length === 2 ? true : null;
        });
        expect(marked()).toEqual([]);
        waiting[1]!();
        type("x", "星瑕");
        clock.advance(INPUT_IDLE_MS);
        await waitUntil("第三次在算", () => (waiting.length === 3 ? true : null));
        waiting[2]!();
        await settledTo(["星瑕"]);
    });

    it("太慢：超时按失败算，连着三次就清掉并停下，记一次诊断；失效通知让它重新开始", async () => {
        const words = wordProvider(["星瑕"]);
        let stuck = false;
        const provider: AnnotationProvider = {...words.provider, scan: (request, signal) => (stuck ? new Promise(() => undefined) : words.provider.scan(request, signal))};
        const {clock, session, problems, settledTo, type} = open("星瑕\n\n星瑕\n", [kindOf("a", "name", provider)]);
        await settledTo(["星瑕", "星瑕"]);
        stuck = true;
        type("星瑕", "来");
        await waitUntil("停下", () => {
            clock.advance(SCAN_TIMEOUT_MS);
            return session.status("a") === "failed" ? true : null;
        });
        await settledTo([]);
        expect(problems).toEqual(["timeout"]);
        stuck = false;
        words.change("星瑕");
        await settledTo(["星瑕", "星瑕"]);
    });

    it("交来的命中越界、切开一个字、段不对：只丢那一处，别的照画", async () => {
        const provider: AnnotationProvider = {scan: async ({blocks}) => ({ok: true, value: blocks.flatMap(({key}) => [
            {block: key, from: 0, to: 2, tone: "person" as const}, {block: key, from: 1, to: 99, tone: "person" as const}, {block: key, from: 2, to: 3, tone: "person" as const}, {block: "没有", from: 0, to: 1, tone: "person" as const},
        ])})};
        const {problems, settledTo} = open("星瑕𠮷\n", [kindOf("a", "name", provider)]);
        await settledTo(["星瑕"]);
        expect(problems).toEqual(["invalid-hit"]);
    });

    it("两个分屏各算各的：代号不同，关掉一边不影响另一边", async () => {
        const words = wordProvider(["星瑕"]);
        const names = kindOf("a", "name", words.provider);
        const left = open("星瑕\n", [names], "左");
        const right = open("星瑕\n", [names], "右");
        await left.settledTo(["星瑕"]);
        await right.settledTo(["星瑕"]);
        expect(new Set(words.requests.map(({binding}) => binding))).toEqual(new Set(["左", "右"]));
        left.session.detach();
        expect({left: left.marked(), right: right.marked()}).toEqual({left: [], right: ["星瑕"]});
    });
});

describe("行下的小字", () => {
    const noteKind = (hits: (text: string) => ReadonlyArray<Omit<AnnotationHit, "block" | "tone">>): ActiveAnnotation => kindOf("test.note", "note", {scan: async ({blocks}) => ({ok: true, value: blocks.flatMap(({key, text}) => hits(text).map((hit) => ({block: key, tone: "caution" as const, ...hit})))})});
    const notesOf = (editor: Editor) => paintedNotes(editor).map(({from, to, note}) => [editor.state.doc.textBetween(from, to), note.text]);

    it("一处跨过粗体只算一句；一句话上重叠的几句都留着，说得一样的只留一句", async () => {
        const {editor, host} = open("他把那张**卡**推了回来\n", [noteKind((text) => {
            const at = text.indexOf("那张卡");
            return [{from: at, to: at + 3, note: {text: "埋下"}}, {from: at, to: at + 5, note: {text: "星瑾还不知道"}}, {from: at, to: at + 3, note: {text: " 埋下 "}}];
        })]);
        await waitUntil("画出两句", () => (paintedNotes(editor).length === 2 ? true : null));
        expect(notesOf(editor)).toEqual(expect.arrayContaining([["那张卡", "埋下"], ["那张卡推了", "星瑾还不知道"]]));
        expect(host.querySelector("strong .nb-mark-note, .nb-mark-note strong, .nb-mark-note")).not.toBeNull();
    });

    it("没带小字的命中丢掉并记诊断；小字不写进文档", async () => {
        const {editor, problems} = open("那张卡\n", [noteKind(() => [{from: 0, to: 2}, {from: 0, to: 3, note: {text: "埋下"}}])]);
        await waitUntil("画出一句", () => (paintedNotes(editor).length === 1 ? true : null));
        expect(problems).toEqual(["invalid-hit"]);
        expect(editor.state.doc.textContent).toBe("那张卡");
    });

    it("在前面打字，小字跟着它那句话走；手写了底色与字色的字照样画线", async () => {
        const {editor, type} = open("看着==那张卡==\n", [noteKind((text) => [{from: text.indexOf("那张卡"), to: text.indexOf("那张卡") + 3, note: {text: "埋下"}}])]);
        await waitUntil("画出一句", () => (paintedNotes(editor).length === 1 ? true : null));
        type("看", "了又看");
        expect(notesOf(editor)).toEqual([["那张卡", "埋下"]]);
    });
});
