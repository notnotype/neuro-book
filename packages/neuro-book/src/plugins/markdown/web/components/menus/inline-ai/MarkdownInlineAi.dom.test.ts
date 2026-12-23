/**
 * 正文里的 AI（docs/specs/workbench/inline-ai.md 输出 3 到 9）：真实的 Tiptap 编辑器、真实的菜单层与真实的草稿装饰，只有生成服务是照合同写的
 * 替身：来字、写完、失败都由用例推进。模型那一侧的合同在 `inline-ai/inline-ai.test.ts`。浮笺的位置与外观在 e2e 里看。
 */
import {createMarkdownEditorExtensions} from "@notnotype/nb-markdown/editor";
import {schemeTargets} from "@notnotype/nb-markdown";
import {codecFor, defaultMarkdownLanguage} from "@notnotype/nb-markdown/language";
import {TEXT_PORT_KEY} from "@notnotype/nb-ui/text-port";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Editor} from "@tiptap/core";
import {EditorState} from "@tiptap/pm/state";
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {markRaw, nextTick, ref, shallowRef} from "vue";

import type {EditorEditing, EditorMenus} from "nbook/plugins/editor/shared/contracts";
import {keyEventMatches} from "nbook/plugins/editor/web/key-event";
import type {AiAssist, InlineAiService, InlineChapterSource, InlineRequest, InlineResult} from "nbook/plugins/inline-ai/shared/contracts";
import {markdownCatalogs} from "nbook/plugins/markdown/web/text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {markdownInlineAiKey} from "../../../parts/inline-ai";
import MarkdownMenus from "../MarkdownMenus.vue";

const BASE = "project://manuscripts.binder/00002-用钱说话.md";
const language = defaultMarkdownLanguage();
const cleanups: Array<() => void> = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    document.body.innerHTML = "";
});

interface Generation {
    readonly request: InlineRequest;
    readonly signal: AbortSignal;
    text(value: string): void;
    finish(result: InlineResult): void;
}

const CHAPTER: InlineChapterSource = {
    open: () => ({
        beats: shallowRef([
            {id: "b1", order: 1, text: "掏钱买单", detail: "掏钱买单 · 星瑕", written: true, quote: "他掏"},
            {id: "b2", order: 2, text: "雨檐下僵持", detail: "雨檐下僵持 · 星瑕、星瑾", written: false, quote: null},
            {id: "b3", order: 3, text: "回家复盘", detail: "回家复盘 · 星瑕", written: false, quote: null},
        ]),
        knowing: shallowRef([{id: "k1", text: "星瑾还不知道哥哥是谁", guarded: true}]),
        foreshadows: shallowRef<readonly string[]>([]),
    }),
};

function harness(markdown: string, options: {readonly assist?: AiAssist; readonly immersive?: boolean; readonly commands?: readonly string[]} = {}) {
    const scroller = document.createElement("div");
    const element = document.createElement("div");
    const foot = document.createElement("div");
    scroller.append(element, foot);
    document.body.append(scroller);
    const editor = new Editor({element, extensions: createMarkdownEditorExtensions({language, placeholder: "", host: {base: () => BASE, assets: null, chips: {targets: schemeTargets, fileIcon: () => null as never}}, commentMarkerLabel: null})});
    editor.view.updateState(EditorState.create({doc: codecFor(editor.schema, language).read(markdown).doc, plugins: editor.state.plugins}));
    const generations: Generation[] = [];
    const executed: Array<{command: string; args: unknown}> = [];
    const service: InlineAiService = {
        assist: ref(options.assist ?? "light"),
        chapterSource: shallowRef(CHAPTER),
        registerChapterSource: () => () => undefined,
        generate: (request, {signal, onText}) => new Promise((resolve) => {
            generations.push({request, signal, text: onText, finish: resolve});
            signal.addEventListener("abort", () => resolve({outcome: "aborted"}), {once: true});
        }),
    };
    const editing: EditorEditing = {run: () => true, active: () => false, enabled: () => true, hasSelection: ref(false)};
    const menus = {
        label: (key: string) => key,
        title: (action: string) => action,
        matches: (action: string, event: KeyboardEvent) => action === "link" && keyEventMatches("Mod+K", "other", event),
        keyMatches: (keybinding: string, event: KeyboardEvent) => keyEventMatches(keybinding, "other", event),
        run: () => undefined,
        notify: () => undefined,
        shortcut: () => null,
        has: (command: string) => (options.commands ?? []).includes(command),
        execute: (command: string, args: unknown) => executed.push({command, args}),
        keyLabel: (keybinding: string) => keybinding,
        contributed: () => [],
        runContributed: () => undefined,
        toolbarVisible: ref(true),
        toolbarPlacement: ref("full"),
        commentMargin: ref(false),
        reportError: () => undefined,
    } as unknown as EditorMenus;
    const text = createHostTextEngine({locale: "zh-CN"});
    text.register("nbook.markdown", markdownCatalogs.catalogs, markdownCatalogs.source);
    const wrapper = mount(MarkdownMenus, {
        props: {editor: markRaw(editor), scroller, editing, menus, readonly: false, binding: "a", marginDrawn: false, sheet: null, base: () => BASE, address: BASE, media: null, immersive: options.immersive ?? false, foot},
        attachTo: document.body,
        global: {provide: {[markdownInlineAiKey as symbol]: service, [TEXT_PORT_KEY as symbol]: text.port}},
    });
    cleanups.push(() => {
        wrapper.unmount();
        editor.destroy();
        scroller.remove();
    });
    editor.view.focus();
    return {editor, wrapper, generations, executed, service};
}

const key = (target: EventTarget, init: KeyboardEventInit): KeyboardEvent => {
    const event = new KeyboardEvent("keydown", {bubbles: true, cancelable: true, ...init});
    Object.defineProperty(event, "getModifierState", {value: () => false});
    target.dispatchEvent(event);
    return event;
};
const pressJ = async (editor: Editor): Promise<KeyboardEvent> => {
    const event = key(editor.view.dom, {code: "KeyJ", key: "j", ctrlKey: true});
    await flushPromises();
    return event;
};
function select(editor: Editor, text: string): void {
    editor.state.doc.descendants((node, pos) => {
        const at = node.isText ? node.text!.indexOf(text) : -1;
        if (at >= 0) editor.commands.setTextSelection({from: pos + at, to: pos + at + text.length});
    });
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe(text);
}
const find = <T extends HTMLElement>(selector: string): T => {
    const element = document.querySelector<T>(selector);
    if (element === null) throw new Error(`没有 ${selector}`);
    return element;
};
const input = (): HTMLInputElement => find("[data-inline-ai-prompt] input");
const write = async (element: HTMLInputElement, value: string): Promise<void> => {
    element.value = value;
    element.dispatchEvent(new Event("input", {bubbles: true}));
    await nextTick();
};
const click = async (selector: string): Promise<void> => {
    find(selector).click();
    await flushPromises();
};
const texts = (selector: string): string[] => [...document.querySelectorAll(selector)].map((element) => element.textContent ?? "");
const body = (editor: Editor): string => editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n");

describe("改写", () => {
    it("选着字按 Ctrl+J：选区留着高亮，要求交给模型；边写边看，写完逐字对照，采纳一次写进正文，撤回退到原样", async () => {
        const {editor, generations} = harness("他掏出一叠钱。\n\n后来下雨了。\n");
        select(editor, "他掏出一叠钱。");
        expect((await pressJ(editor)).defaultPrevented).toBe(true);
        expect(texts(".nb-markdown-held-selection")).toEqual(["他掏出一叠钱。"]);
        expect(document.activeElement).toBe(input());

        await write(input(), "更笨拙一点");
        key(input(), {key: "Enter"});
        await flushPromises();
        expect(generations).toHaveLength(1);
        expect(generations[0]!.request).toMatchObject({task: "rewrite", instruction: "更笨拙一点", selection: "他掏出一叠钱。", before: "", after: "后来下雨了。", beats: ["掏钱买单 · 星瑕", "雨檐下僵持 · 星瑕、星瑾", "回家复盘 · 星瑕"], knowing: ["星瑾还不知道哥哥是谁"], previous: ""});

        generations[0]!.text("他慌忙");
        await waitUntil("新稿边来边画", () => texts(".nb-inline-draft-add").join("") === "他慌忙");
        expect(body(editor)).toBe("他掏出一叠钱。\n后来下雨了。");

        generations[0]!.finish({outcome: "text", text: "他慌忙掏出一叠钱。", cut: false});
        await flushPromises();
        expect(texts(".nb-inline-draft-add")).toEqual(["慌忙"]);
        expect(find("[data-inline-ai-stat]").textContent).toContain("改了一处");
        expect(body(editor)).toBe("他掏出一叠钱。\n后来下雨了。");

        await click("[data-inline-ai-accept]");
        expect(body(editor)).toBe("他慌忙掏出一叠钱。\n后来下雨了。");
        expect(document.querySelector("[data-inline-ai-review]")).toBeNull();

        await click("[data-inline-ai-undo-action]");
        expect(body(editor)).toBe("他掏出一叠钱。\n后来下雨了。");
        expect(document.querySelector("[data-inline-ai-undo]")).toBeNull();
    });

    it("采纳以后作者又打了字：撤回条收起，不会把那几个字退掉", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish({outcome: "text", text: "他慌忙掏钱。", cut: false});
        await flushPromises();
        await click("[data-inline-ai-accept]");
        expect(document.querySelector("[data-inline-ai-undo]")).not.toBeNull();
        editor.commands.insertContent("雨");
        await waitUntil("撤回条收起", () => document.querySelector("[data-inline-ai-undo]") === null);
    });

    it("关掉的参考不交给模型，提醒也跟着收起；没有内容的一类不出现", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        expect(document.querySelector("[data-context='foreshadows']")).toBeNull();
        expect(find("[data-inline-ai-caution]").textContent).toContain("星瑾还不知道哥哥是谁");
        await click("[data-context='knowing']");
        expect(document.querySelector("[data-inline-ai-caution]")).toBeNull();
        await click("[data-inline-ai-submit]");
        expect(generations[0]!.request.knowing).toEqual([]);
        expect(generations[0]!.request.beats).toHaveLength(3);
    });

    it("换一版：带上前一版，两版之间能翻；停下回到写好的那一版", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish({outcome: "text", text: "他慌忙掏钱。", cut: false});
        await flushPromises();
        expect(document.querySelector("[data-inline-ai-version]")).toBeNull();
        await click("[data-inline-ai-again]");
        expect(generations[1]!.request).toMatchObject({previous: "他慌忙掏钱。", refine: false});
        generations[1]!.finish({outcome: "text", text: "他笨手笨脚地掏钱。", cut: false});
        await flushPromises();
        expect(find("[data-inline-ai-version]").textContent).toBe("2/2");
        expect(texts(".nb-inline-draft-add")).toEqual(["笨手笨脚地"]);

        await write(find("[data-inline-ai-refine] input, input[data-inline-ai-refine]"), "短一点");
        key(find("[data-inline-ai-refine] input, input[data-inline-ai-refine]"), {key: "Enter"});
        await flushPromises();
        expect(generations[2]!.request).toMatchObject({instruction: "短一点", previous: "他笨手笨脚地掏钱。", refine: true});
        await click("[data-inline-ai-stop]");
        expect(generations[2]!.signal.aborted).toBe(true);
        expect(find("[data-inline-ai-version]").textContent).toBe("2/2");
        expect(texts(".nb-inline-draft-add")).toEqual(["笨手笨脚地"]);
    });

    it("拒绝：正文一个字没变，焦点回到正文", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish({outcome: "text", text: "他慌忙掏钱。", cut: false});
        await flushPromises();
        await click("[data-inline-ai-reject]");
        expect(body(editor)).toBe("他掏钱。");
        expect(document.querySelector("[data-inline-ai-review], .nb-inline-draft-add")).toBeNull();
        expect(editor.isFocused).toBe(true);
    });

    it("写到一半原文被别处换掉：这一次作废，请求停下，迟到的稿不再画出来", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        editor.view.dispatch(editor.state.tr.insertText("她", 1, 2).setMeta("addToHistory", false));
        await flushPromises();
        expect(generations[0]!.signal.aborted).toBe(true);
        expect(document.querySelector("[data-inline-ai-review]")).toBeNull();
        expect(body(editor)).toBe("她掏钱。");
    });
});

describe("入口", () => {
    it("没有选区按 Ctrl+J：接着这一段写新的，采纳后落在它后面", async () => {
        const {editor, generations} = harness("他掏钱。\n\n后来下雨了。\n");
        editor.commands.setTextSelection(3);
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        expect(generations[0]!.request).toMatchObject({task: "continue", selection: "", before: "他掏钱。", after: "后来下雨了。"});
        generations[0]!.finish({outcome: "text", text: "店员愣住了。", cut: false});
        await flushPromises();
        expect(find("[data-inline-ai-stat]").textContent).toContain("6");
        await click("[data-inline-ai-accept]");
        expect(body(editor)).toBe("他掏钱。\n店员愣住了。\n后来下雨了。");
    });

    it("还没选好模型：说清楚，写好的要求留着，能直接去设置", async () => {
        const {editor, generations, executed} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await write(input(), "更笨拙");
        await click("[data-inline-ai-submit]");
        generations[0]!.finish({outcome: "failed", reason: "unconfigured"});
        await flushPromises();
        expect(find("[data-inline-ai-failure]").textContent).toContain("还没有选好写作用的模型");
        expect(input().value).toBe("更笨拙");
        await click("[data-inline-ai-settings]");
        expect(executed).toEqual([{command: "nbook.settings.open", args: {section: "nbook.models.roles"}}]);
    });

    it("纯手搓：Ctrl+J 不响应，也不拦浏览器自己的", async () => {
        const {editor} = harness("他掏钱。\n", {assist: "manual"});
        select(editor, "他掏钱。");
        expect((await pressJ(editor)).defaultPrevented).toBe(false);
        expect(document.querySelector("[data-inline-ai-prompt]")).toBeNull();
    });

    it("浮笺的输入框里按 Ctrl+K 不开链接卡片；Esc 收起浮笺，焦点回到正文", async () => {
        const {editor} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        key(input(), {code: "KeyK", key: "k", ctrlKey: true});
        await flushPromises();
        expect(document.querySelector("[data-markdown-text-prompt]")).toBeNull();
        key(input(), {key: "Escape"});
        await flushPromises();
        expect(document.querySelector("[data-inline-ai-prompt]")).toBeNull();
        expect(editor.isFocused).toBe(true);
        // 回到正文以后，链接卡片照常开。
        select(editor, "掏钱");
        key(editor.view.dom, {code: "KeyK", key: "k", ctrlKey: true});
        await flushPromises();
        expect(document.querySelector("[data-markdown-text-prompt]")).not.toBeNull();
    });

    it("转交写作搭子：只把这一章作为引用交过去；没有搭子时没有这个入口", async () => {
        const first = harness("他掏钱。\n");
        select(first.editor, "他掏钱。");
        await pressJ(first.editor);
        expect(document.querySelector("[data-inline-ai-handoff]")).toBeNull();
        cleanups.splice(0).reverse().forEach((cleanup) => cleanup());

        const {editor, executed, generations} = harness("他掏钱。\n", {commands: ["nbook.agent.reference-files"]});
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-handoff]");
        expect(executed).toEqual([{command: "nbook.agent.reference-files", args: {addresses: [BASE]}}]);
        expect(generations).toEqual([]);
        expect(document.querySelector("[data-inline-ai-prompt]")).toBeNull();
    });
});

describe("写新稿", () => {
    const options = (): string[] => [...document.querySelectorAll('[role="option"]')].map((element) => element.textContent?.replace(/\s+/gu, " ").trim() ?? "");
    const typeSlash = async (editor: Editor, trigger: string): Promise<void> => {
        editor.commands.focus("end");
        editor.commands.splitBlock();
        editor.commands.insertContent(trigger);
        await flushPromises();
    };
    const plain = (editor: Editor): string[] => {
        const lines: string[] = [];
        editor.state.doc.forEach((node) => void lines.push(node.textContent));
        return lines;
    };

    it("行首打“、”：没写的拍排在最前，回车按第一拍起稿；写完是新稿，采纳落进正文，撤回一步退掉", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        await typeSlash(editor, "、");
        expect(options().slice(0, 3)).toEqual([expect.stringContaining("拍 2 · 雨檐下僵持"), expect.stringContaining("拍 3 · 回家复盘"), expect.stringContaining("续写下一段")]);
        key(editor.view.dom, {key: "Enter"});
        await flushPromises();
        expect(generations.map(({request}) => [request.task, request.beat, request.before])).toEqual([["beat", "雨檐下僵持 · 星瑕、星瑾", "他掏钱。"]]);
        generations[0]!.finish({outcome: "text", text: "雨落下来。", cut: false});
        await flushPromises();
        expect(plain(editor)).toEqual(["他掏钱。", ""]);
        await click("[data-inline-ai-accept]");
        expect(plain(editor)).toEqual(["他掏钱。", "雨落下来。"]);
        await click("[data-inline-ai-undo-action]");
        expect(plain(editor)).toEqual(["他掏钱。", ""]);
    });

    it("按拍名筛，筛不出拍时只剩对得上的；上下键换一拍", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        await typeSlash(editor, "/回家");
        expect(options()).toEqual([expect.stringContaining("拍 3 · 回家复盘")]);
        editor.commands.deleteRange({from: editor.state.selection.from - 2, to: editor.state.selection.from});
        await flushPromises();
        // 筛选时选中的那一拍留着，往上是前一拍。
        key(editor.view.dom, {key: "ArrowUp"});
        await flushPromises();
        key(editor.view.dom, {key: "Enter"});
        await flushPromises();
        expect(generations.map(({request}) => request.beat)).toEqual(["雨檐下僵持 · 星瑕、星瑾"]);
    });

    it("深度共创：文末摆着下一拍，一按就写；写的时候入口让开，不要了连空出来的一段一起收掉", async () => {
        const {editor, generations} = harness("他掏钱。\n", {assist: "deep", immersive: true});
        await flushPromises();
        expect(find("[data-inline-ai-continue]").dataset.inlineAiContinue).toBe("beat");
        expect(find("[data-inline-ai-continue]").textContent).toContain("雨檐下僵持");
        await click("[data-inline-ai-beat]");
        expect(generations[0]!.request.beat).toBe("雨檐下僵持 · 星瑕、星瑾");
        expect(document.querySelector("[data-inline-ai-continue]")).toBeNull();
        generations[0]!.finish({outcome: "text", text: "雨落下来。", cut: false});
        await flushPromises();
        await click("[data-inline-ai-reject]");
        expect(plain(editor)).toEqual(["他掏钱。"]);
        expect(document.querySelector("[data-inline-ai-continue]")).not.toBeNull();

        await click("[data-inline-ai-pick]");
        await flushPromises();
        expect(options()[0]).toContain("拍 2");
        expect(document.querySelector("[data-inline-ai-continue]")).toBeNull();
        key(editor.view.dom, {key: "Enter"});
        await flushPromises();
        generations[1]!.finish({outcome: "text", text: "雨落下来。", cut: false});
        await flushPromises();
        await click("[data-inline-ai-reject]");
        expect(plain(editor)).toEqual(["他掏钱。"]);
    });

    it("轻量协作：文末只有一枚胶囊，“继续写”先问想写什么；纯手搓、不在写作景时什么都没有", async () => {
        const light = harness("他掏钱。\n", {immersive: true});
        await flushPromises();
        expect(find("[data-inline-ai-continue]").dataset.inlineAiContinue).toBe("plain");
        await click("[data-inline-ai-write]");
        expect(document.querySelector("[data-inline-ai-prompt]")).not.toBeNull();
        expect(light.generations).toEqual([]);
        for (const off of [{assist: "manual", immersive: true}, {assist: "deep", immersive: false}] as const) {
            cleanups.splice(0).reverse().forEach((cleanup) => cleanup());
            const {editor} = harness("他掏钱。\n", off);
            await flushPromises();
            expect(document.querySelector("[data-inline-ai-continue], [data-inline-ai-beats]")).toBeNull();
            if (off.assist === "manual") {
                await typeSlash(editor, "/");
                expect(options().filter((option) => /拍 \d|续写/u.test(option))).toEqual([]);
                expect(options().length).toBeGreaterThan(0);
            }
        }
    });
});
