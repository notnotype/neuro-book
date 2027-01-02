/**
 * 正文里的 AI（docs/specs/workbench/inline-ai.md 输出 3 到 9）：真实的 Tiptap 编辑器、真实的菜单层与真实的草稿装饰，只有生成服务是照合同写的
 * 替身：来字、写完、失败都由用例推进。模型那一侧的合同在 `inline-ai/inline-ai.test.ts`。浮层的位置与外观在 e2e 里看。
 */
import {createMarkdownEditorExtensions, listComments, refOf, removeComment} from "@notnotype/nb-markdown/editor";
import {schemeTargets} from "@notnotype/nb-markdown";
import {codecFor, defaultMarkdownLanguage} from "@notnotype/nb-markdown/language";
import {parsePromptText} from "@notnotype/nb-markdown/prompt";
import {TEXT_PORT_KEY} from "@notnotype/nb-ui/text-port";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Editor} from "@tiptap/core";
import type {Node as PMNode} from "@tiptap/pm/model";
import {EditorState} from "@tiptap/pm/state";
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {effectScope, markRaw, nextTick, ref, shallowRef} from "vue";

import type {EditorEditing, EditorMenus} from "nbook/plugins/editor/shared/contracts";
import {keyEventMatches} from "nbook/plugins/editor/web/key-event";
import type {ChangeGroup, HistoryRevert, RevertOutcome} from "nbook/plugins/history/shared/contracts";
import type {AiAssist, InlineAiService, InlineChapterSource, InlineModelPicker, InlineTalk} from "nbook/plugins/inline-ai/shared/contracts";
import {memoryTalk} from "nbook/plugins/inline-ai/web/testing/talk";
import type {Generation, ScriptedResult} from "nbook/plugins/inline-ai/web/testing/talk";
import {markdownCatalogs} from "nbook/plugins/markdown/web/text";
import {clearAvoidZones, getAvoidZones} from "nbook/shared/floating-avoid";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {markdownInlineAiKey} from "../../../parts/inline-ai";
import {markdownReferencesKey} from "../../../parts/references";
import type {MarkdownReferencesHost} from "../../../parts/references";
import MarkdownMenus from "../MarkdownMenus.vue";
import {createInlineAiSession} from "./session";

const BASE = "project://manuscripts.binder/00002-用钱说话.md";
const language = defaultMarkdownLanguage();
const cleanups: Array<() => void> = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    clearAvoidZones();
    document.body.innerHTML = "";
});
/** 打开动效：没有样式时时长读出来是零，等于减弱动效，稿子不一个个出字。令牌落到每个元素上：happy-dom 的子元素不继承根上的自定义属性。 */
function animated(): void {
    const sheet = document.createElement("style");
    sheet.textContent = "* {--motion-move: 280ms;}";
    document.head.append(sheet);
    cleanups.push(() => sheet.remove());
}

/** 写完：一处的稿。 */
const written = (text: string, cut = false): ScriptedResult => ({outcome: "text", texts: [{text, cut}]});

const CHAPTER: InlineChapterSource = {
    open: () => ({
        beats: shallowRef([
            {id: "b1", order: 1, text: "掏钱买单", detail: "掏钱买单 · 星瑕", written: true, quote: "他掏"},
            {id: "b2", order: 2, text: "雨檐下僵持", detail: "雨檐下僵持 · 星瑕、星瑾", written: false, quote: null},
            {id: "b3", order: 3, text: "回家复盘", detail: "回家复盘 · 星瑕", written: false, quote: null},
        ]),
        knowing: shallowRef([{id: "k1", text: "星瑾还不知道哥哥是谁", guarded: true, beats: ["b3"]}]),
        foreshadows: shallowRef<readonly string[]>([]),
    }),
};

function harness(markdown: string, options: {readonly assist?: AiAssist; readonly immersive?: boolean; readonly commands?: readonly string[]; readonly history?: HistoryRevert; readonly validateMarkdown?: (doc: PMNode) => boolean; readonly talks?: ReturnType<typeof memoryTalk>; readonly window?: string; readonly picker?: InlineModelPicker; readonly references?: MarkdownReferencesHost} = {}) {
    const scroller = document.createElement("div");
    const element = document.createElement("div");
    const head = document.createElement("div");
    const foot = document.createElement("div");
    scroller.append(head, element, foot);
    document.body.append(scroller);
    const editor = new Editor({element, extensions: createMarkdownEditorExtensions({language, placeholder: "", host: {base: () => BASE, assets: null, chips: {targets: schemeTargets, fileIcon: () => null as never}}, commentMarkerLabel: null})});
    const {doc, map} = codecFor(editor.schema, language).read(markdown);
    editor.view.updateState(EditorState.create({doc, plugins: editor.state.plugins}));
    /** 此刻存盘会写进文件的全文。 */
    const file = (): string => {
        const result = codecFor(editor.schema, language).write(editor.state.doc, map);
        if (!result.ok) throw new Error("写不出来");
        return result.text;
    };
    const talks = options.talks ?? memoryTalk();
    const {generations} = talks;
    const talk: InlineTalk = talks.window(options.window);
    const executed: Array<{command: string; args: unknown}> = [];
    const service: InlineAiService = {
        assist: ref(options.assist ?? "light"),
        chapterSource: shallowRef(CHAPTER),
        registerChapterSource: () => () => undefined,
        chapterDraft: () => shallowRef(null),
        registerChapterDrafts: () => () => undefined,
        history: shallowRef(options.history ?? null),
        registerHistory: () => () => undefined,
        talk,
        ...(options.picker === undefined ? {} : {picker: options.picker}),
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
        props: {editor: markRaw(editor), scroller, editing, menus, readonly: false, binding: "a", marginDrawn: false, sheet: null, base: () => BASE, address: BASE, media: null, immersive: options.immersive ?? false, head, foot, read: () => editor.state.doc, ...(options.validateMarkdown === undefined ? {} : {validateMarkdown: options.validateMarkdown})},
        attachTo: document.body,
        global: {
            provide: {
                [markdownInlineAiKey as symbol]: service,
                [TEXT_PORT_KEY as symbol]: text.port,
                ...(options.references === undefined ? {} : {[markdownReferencesKey as symbol]: options.references}),
            },
        },
    });
    cleanups.push(() => {
        wrapper.unmount();
        editor.destroy();
        scroller.remove();
        // 没收下的稿记在标签页里，刷新后接得回来：下一份是新开的标签页。
        sessionStorage.clear();
    });
    editor.view.focus();
    /** 换章：控件先让菜单层存下没定的改稿，再换编辑状态与绑定。回来时正文可以是改过的（`changed`）。 */
    const kept = {state: editor.state};
    const leave = async (): Promise<void> => {
        (wrapper.vm as unknown as {parkDraft(): void}).parkDraft();
        kept.state = editor.state;
        editor.view.updateState(EditorState.create({doc: codecFor(editor.schema, language).read("别的一章。\n").doc, plugins: editor.state.plugins}));
        await wrapper.setProps({binding: "b", address: "project://manuscripts.binder/00003-别的.md"});
        await flushPromises();
    };
    const back = async (binding = "a", changed: string | null = null): Promise<void> => {
        editor.view.updateState(changed === null ? kept.state : EditorState.create({doc: codecFor(editor.schema, language).read(changed).doc, plugins: editor.state.plugins}));
        await wrapper.setProps({binding, address: BASE});
        await flushPromises();
    };
    return {editor, wrapper, generations, talks, talk, executed, service, leave, back, file};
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
const input = (): HTMLElement => find("[data-inline-ai-prompt] [data-inline-ai-line] .ProseMirror");
const pmEditorOf = (element: HTMLElement): Editor => {
    const ed = (element as HTMLElement & {editor?: Editor}).editor;
    if (ed === undefined) throw new Error("PromptEditor 未挂载 ProseMirror 实例");
    return ed;
};
const valueOf = (element: HTMLElement): string => {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return element.value;
    const ed = pmEditorOf(element);
    return ed.state.doc.textBetween(0, ed.state.doc.content.size, "\n");
};
const write = async (element: HTMLElement, value: string): Promise<void> => {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
        element.value = value;
        element.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        return;
    }
    const ed = pmEditorOf(element);
    const parsed = parsePromptText(value, {commands: []});
    const node = ed.state.schema.nodeFromJSON(parsed);
    ed.view.dispatch(ed.state.tr.replaceWith(0, ed.state.doc.content.size, node.content));
    await nextTick();
    await flushPromises();
};
const click = async (selector: string): Promise<void> => {
    find(selector).click();
    await flushPromises();
};
const openDropdown = async (target: string | HTMLElement): Promise<void> => {
    const el = typeof target === "string" ? find<HTMLElement>(target) : target;
    el.focus();
    key(el, {key: "ArrowDown"});
    await flushPromises();
    await nextTick();
};
const clickMenuItem = async (prefix: string): Promise<void> => {
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]')];
    const item = items.find((element) => element.textContent?.trim().startsWith(prefix));
    if (item === undefined) throw new Error(`菜单里没有 ${prefix}（现有：${items.map((el) => el.textContent?.trim()).join(" / ")}）`);
    item.click();
    await flushPromises();
};
const clickBatch = async (prefix: "全部收下" | "全部退回", root: ParentNode = document): Promise<void> => {
    const trigger = root.querySelector<HTMLElement>("[data-inline-ai-batch]");
    if (trigger === null) {
        const single = root.querySelector<HTMLElement>(prefix === "全部收下" ? "[data-inline-ai-accept]" : "[data-inline-ai-reject]");
        if (single === null) throw new Error(`找不到批量按钮或单处按钮（${prefix}）`);
        single.click();
        await flushPromises();
        return;
    }
    await openDropdown(trigger);
    await clickMenuItem(prefix);
};
/** 选中第一段、让选区菜单出来，打开“改写”的小箭头；返回菜单里各项的文字。 */
async function openAiMenu(editor: Editor): Promise<string[]> {
    document.querySelector("body > div")!.dispatchEvent(new Event("pointerdown"));
    select(editor, "他掏钱。");
    window.dispatchEvent(new Event("pointerup"));
    await flushPromises();
    key(find("[data-inline-ai-more]"), {key: "Enter"});
    await flushPromises();
    return texts('[role="menuitem"]').map((label) => label.trim());
}
async function pickMenu(label: string): Promise<void> {
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((element) => element.textContent?.trim().startsWith(label));
    if (item === undefined) throw new Error(`菜单里没有 ${label}`);
    item.click();
    await flushPromises();
}
/** 圈着的几处在正文里的号，按正文的先后；`current` 是正看着的那一处。 */
const numbers = (): string[] => [...document.querySelectorAll<HTMLElement>(".nb-inline-draft-number")].map((element) => element.dataset.number!);
const current = (): string | undefined => document.querySelector<HTMLElement>('.nb-inline-draft-number[data-current="true"]')?.dataset.number;
/** 从框里跳到第 `number` 处（≤4 处直接点顶栏进度珠，>4 处亦支持翻页钮）。 */
const goTo = async (number: string): Promise<void> => {
    const bead = document.querySelector<HTMLElement>(`[data-inline-ai-bead="${number}"]`);
    if (bead !== null) {
        bead.click();
        await flushPromises();
        return;
    }
    for (let step = 0; current() !== number; step += 1) {
        if (step > 10) throw new Error(`跳不到第 ${number} 处`);
        await click("[data-inline-ai-next]");
    }
};
/** 框里一处一行时各处自己的意见。 */
const notes = (): string[] => [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input[data-inline-ai-place-note], textarea[data-inline-ai-place-note], [data-inline-ai-place-note] textarea")].map(({value}) => value);
const refine = (): HTMLElement => find("[data-inline-ai-review] [data-inline-ai-line] .ProseMirror");
const texts = (selector: string): string[] => [...document.querySelectorAll(selector)].map((element) => element.textContent ?? "");
/** 画在正文原处、还没写进文档的新字；没有时为空。 */
const added = (editor: Editor): string[] => [...editor.view.dom.querySelectorAll("ins")].map((element) => element.textContent ?? "").filter((text) => text !== "");
const body = (editor: Editor): string => editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n");

describe("改写", () => {
    it("选着字按 Ctrl+J：选区留着高亮，要求交给模型；写完在原处逐字对照，收下一次写进正文，撤回退到原样", async () => {
        const {editor, generations} = harness("他掏出一叠钱。\n\n后来下雨了。\n");
        select(editor, "他掏出一叠钱。");
        expect((await pressJ(editor)).defaultPrevented).toBe(true);
        expect(texts(".nb-markdown-held-selection")).toEqual(["他掏出一叠钱。"]);
        expect(document.activeElement).toBe(input());

        await write(input(), "更笨拙一点");
        key(input(), {key: "Enter"});
        await flushPromises();
        expect(generations).toHaveLength(1);
        expect(generations[0]!.request).toMatchObject({task: "rewrite", instruction: "更笨拙一点", places: [{selection: "他掏出一叠钱。", before: ""}], after: "\n后来下雨了。", beats: ["掏钱买单 · 星瑕", "雨檐下僵持 · 星瑕、星瑾", "回家复盘 · 星瑕"], knowing: ["星瑾还不知道哥哥是谁"], previous: ""});

        generations[0]!.finish(written("他慌忙掏出一叠钱。"));
        await flushPromises();
        expect(added(editor)).toEqual(["慌忙"]);
        expect(body(editor)).toBe("他掏出一叠钱。\n后来下雨了。");

        await click("[data-inline-ai-accept]");
        expect(body(editor)).toBe("他慌忙掏出一叠钱。\n后来下雨了。");
        expect(document.querySelector("[data-inline-ai-review]")).toBeNull();

        await click("[data-inline-ai-undo-action]");
        expect(body(editor)).toBe("他掏出一叠钱。\n后来下雨了。");
        expect(document.querySelector("[data-inline-ai-undo]")).toBeNull();
    });

    it("收下以后作者又打了字：撤回条收起，不会把那几个字退掉", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏钱。"));
        await flushPromises();
        await click("[data-inline-ai-accept]");
        expect(document.querySelector("[data-inline-ai-undo]")).not.toBeNull();
        editor.commands.insertContent("雨");
        await waitUntil("撤回条收起", () => document.querySelector("[data-inline-ai-undo]") === null);
    });

    it("换一版：带上前一版，两版之间能翻；停下回到写好的那一版", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏钱。"));
        await flushPromises();
        expect(document.querySelector("[data-inline-ai-version]")).toBeNull();
        await click("[data-inline-ai-again]");
        expect(generations[1]!.request).toMatchObject({previous: "他慌忙掏钱。", refine: false});
        generations[1]!.finish(written("他笨手笨脚地掏钱。"));
        await flushPromises();
        expect(find("[data-inline-ai-version]").textContent).toBe("2/2");
        expect(added(editor)).toEqual(["笨手笨脚地"]);

        await write(refine(), "短一点");
        key(refine(), {key: "Enter"});
        await flushPromises();
        expect(generations[2]!.request).toMatchObject({instruction: "短一点", previous: "他笨手笨脚地掏钱。", refine: true});
        await click("[data-inline-ai-stop]");
        expect(generations[2]!.signal.aborted).toBe(true);
        expect(find("[data-inline-ai-version]").textContent).toBe("2/2");
        expect(valueOf(refine())).toBe("短一点");
        expect(added(editor)).toEqual(["笨手笨脚地"]);
    });

    it("退回：正文一个字没变，焦点回到正文", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏钱。"));
        await flushPromises();
        await click("[data-inline-ai-reject]");
        expect(body(editor)).toBe("他掏钱。");
        expect(document.querySelector("[data-inline-ai-review]")).toBeNull();
        expect(editor.isFocused).toBe(true);
    });

    it("逐处取舍：点正文里的一处保留原文，再点回来；收下只写进留着的；全不留时不能收下", async () => {
        const {editor, generations} = harness("他掏出一叠钱。店员抬起头。\n");
        select(editor, "他掏出一叠钱。店员抬起头。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏出一叠钱。店员慢慢抬起头。"));
        await flushPromises();
        const states = (): string[] => [...editor.view.dom.querySelectorAll<HTMLElement>("[role='checkbox']")].map((element) => element.dataset.accepted!);
        expect(states()).toEqual(["true", "true"]);
        await click("[data-draft-hunk='0']");
        expect(states()).toEqual(["false", "true"]);
        expect(find("[data-inline-ai-accept]").textContent).toContain("收下 1 处");
        await click("[data-draft-hunk='1']");
        expect(find<HTMLButtonElement>("[data-inline-ai-accept]").disabled).toBe(true);
        find("[data-draft-hunk='1']").focus();
        key(find("[data-draft-hunk='1']"), {key: "Enter"});
        await flushPromises();
        expect(states()).toEqual(["false", "true"]);
        expect((document.activeElement as HTMLElement).dataset.draftHunk).toBe("1");
        await click("[data-inline-ai-accept]");
        expect(body(editor)).toBe("他掏出一叠钱。店员慢慢抬起头。");
    });

    it("稿子一个字一个字在原处出来，点一下就全出完；退回以后正文与打开之前一样", async () => {
        animated();
        const {editor, generations} = harness("他掏钱。\n\n后来下雨了。\n");
        select(editor, "他掏钱。");
        const before = editor.view.dom.innerHTML;
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        const long = "他慌忙把手伸进口袋，摸了半天，先摸出来的是一张皱巴巴的收据，然后才是钱。";
        generations[0]!.text(long);
        await waitUntil("先出来几个字", () => added(editor).join("").length > 0);
        expect(added(editor).join("").length).toBeLessThan(long.length - 1);
        editor.view.dom.dispatchEvent(new MouseEvent("click", {bubbles: true}));
        await waitUntil("来了多少画多少", () => added(editor).join("").length > 30);
        expect(find("[data-inline-ai-review]").dataset.inlineAiReview).toBe("streaming");
        generations[0]!.finish(written(long));
        await flushPromises();
        expect(find("[data-inline-ai-review]").dataset.inlineAiReview).toBe("ready");
        await click("[data-inline-ai-reject]");
        expect(editor.view.dom.innerHTML).toBe(before);
    });

    it("减弱动效：写的时候正文不动，写完直接给结果", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.text("他慌忙");
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await flushPromises();
        expect(added(editor)).toEqual([]);
        generations[0]!.finish(written("他慌忙掏钱。"));
        await flushPromises();
        expect(added(editor)).toEqual(["慌忙"]);
    });

    it("读完按回车就收下；写了一句再回车是接着改；催它写完的那一下、按住不放的不算收下", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        key(input(), {key: "Enter"});
        await flushPromises();
        generations[0]!.finish(written("他慌忙掏钱。"));
        await flushPromises();
        expect(document.activeElement).toBe(refine());
        key(refine(), {key: "Enter"});
        await flushPromises();
        expect(body(editor)).toBe("他掏钱。");
        const now = performance.now;
        cleanups.push(() => void (performance.now = now));
        performance.now = () => now.call(performance) + 1000;
        key(refine(), {key: "Enter", repeat: true});
        await flushPromises();
        expect(body(editor)).toBe("他掏钱。");
        await write(refine(), "再短");
        key(refine(), {key: "Enter"});
        await flushPromises();
        expect(generations[1]!.request).toMatchObject({instruction: "再短", refine: true});
        generations[1]!.finish(written("他忙掏钱。"));
        await flushPromises();
        expect(valueOf(refine())).toBe("");
        performance.now = () => now.call(performance) + 3000;
        key(refine(), {key: "Enter"});
        await flushPromises();
        expect(body(editor)).toBe("他忙掏钱。");
    });

    it("接着改没写成：说明原因，那句话还在框里，上一版还能收下", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏钱。"));
        await flushPromises();
        await write(refine(), "再短");
        await click("[data-inline-ai-send]");
        generations[1]!.finish({outcome: "failed", reason: "network"});
        await flushPromises();
        expect(find("[data-inline-ai-failure]").textContent).toContain("连不上模型服务");
        expect(valueOf(refine())).toBe("再短");
        await write(refine(), "");
        await click("[data-inline-ai-accept]");
        expect(body(editor)).toBe("他慌忙掏钱。");
    });

    it("停在半截的稿：说明白，没写到的原文不动", async () => {
        const {editor, generations} = harness("他掏钱。店员抬起头看了一眼。\n");
        select(editor, "他掏钱。店员抬起头看了一眼。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏钱。店员", true));
        await flushPromises();
        expect(find("[data-inline-ai-cut]").textContent).toContain("停在半截");
        await click("[data-inline-ai-accept]");
        expect(body(editor)).toBe("他慌忙掏钱。店员抬起头看了一眼。");
    });

    it("Esc 退一步：正在写时停下，对照时退回；退回后选区还在，改写框变回选区菜单", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await write(input(), "更笨");
        await click("[data-inline-ai-submit]");
        generations[0]!.text("他慌忙掏");
        key(find("[data-inline-ai-stop]"), {key: "Escape"});
        await flushPromises();
        expect(generations[0]!.signal.aborted).toBe(true);
        expect(valueOf(input())).toBe("更笨");
        await click("[data-inline-ai-submit]");
        generations[1]!.finish(written("他慌忙掏钱。"));
        await flushPromises();
        key(refine(), {key: "Escape"});
        await flushPromises();
        expect(find("[data-markdown-float]").dataset.mode).toBe("menu");
        expect(document.querySelector("[data-inline-ai-entry='rewrite']")).not.toBeNull();
        expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe("他掏钱。");
        expect(body(editor)).toBe("他掏钱。");
    });

    it("稿子还没定时在别处按 Ctrl+J 或 Esc：回到它的框里，接着打的字不落进正文，稿子也不丢", async () => {
        const {editor, generations} = harness("他掏钱。\n\n后来下雨了。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏钱。"));
        await flushPromises();
        for (const init of [{code: "KeyJ", key: "j", ctrlKey: true}, {code: "Escape", key: "Escape"}]) {
            select(editor, "后来下雨了。");
            editor.view.focus();
            expect(key(editor.view.dom, init).defaultPrevented).toBe(true);
            await flushPromises();
            expect(document.activeElement).toBe(refine());
            expect(added(editor)).toEqual(["慌忙"]);
        }
        expect(generations).toHaveLength(1);
    });

    it("选区菜单在时按 Ctrl+J：同一块浮层变成改写框，先按下的 Ctrl 与别的组合键不把菜单收掉", async () => {
        const {editor} = harness("他掏钱。\n");
        document.querySelector("body > div")!.dispatchEvent(new Event("pointerdown"));
        select(editor, "他掏钱。");
        window.dispatchEvent(new Event("pointerup"));
        await flushPromises();
        const float = find("[data-markdown-float]");
        expect(float.dataset.mode).toBe("menu");
        key(editor.view.dom, {key: "Control", code: "ControlLeft", ctrlKey: true});
        await flushPromises();
        key(editor.view.dom, {key: "b", code: "KeyB", ctrlKey: true});
        await flushPromises();
        expect(document.querySelector("[data-markdown-selection-menu]")).not.toBeNull();
        await pressJ(editor);
        expect(find("[data-markdown-float]")).toBe(float);
        expect(float.dataset.mode).toBe("card");
    });

    it.each([["还停在光标处", 1], ["只跟上了一半", 2]])("刚选中就按 Ctrl+J，编辑器自己的选区%s：按浏览器里选中的那几个字改写", async (_, to) => {
        const {editor} = harness("他掏钱。\n");
        editor.commands.setTextSelection({from: 1, to});
        // 机器忙时 `selectionchange` 晚到：拦住它，浏览器已经选中三个字，编辑器还不知道。
        const late = (event: Event): void => event.stopImmediatePropagation();
        window.addEventListener("selectionchange", late, true);
        cleanups.push(() => window.removeEventListener("selectionchange", late, true));
        const text = editor.view.dom.querySelector("p")!.firstChild!;
        document.getSelection()!.setBaseAndExtent(text, 0, text, 3);
        expect(editor.state.selection.to).toBe(to);
        await pressJ(editor);
        expect(texts(".nb-markdown-held-selection")).toEqual(["他掏钱"]);
        expect(document.querySelector("[data-inline-ai-presets]")).not.toBeNull();
    });

    it("开着时再按 Ctrl+J 不丢写了一半的要求，也不让浏览器拿去开下载记录", async () => {
        const {editor} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await write(input(), "更笨");
        const cancel = find("[data-inline-ai-cancel]");
        cancel.focus();
        expect(key(cancel, {code: "KeyJ", key: "j", ctrlKey: true}).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(input());
        expect(valueOf(input())).toBe("更笨");
    });

    it("选中的字不在眼前时先滚过去；不要了滚回原处，作者自己滚过就留在他看的地方", async () => {
        const {editor} = harness("他掏钱。\n");
        const scroller = document.querySelector<HTMLElement>("body > div")!;
        // happy-dom 没有布局：露出来的一块给定高宽，滚到 400 时选中的字刚好滚出顶边，往回滚就露出来。
        Object.defineProperties(scroller, {clientWidth: {value: 800}, clientHeight: {value: 500}, getBoundingClientRect: {value: () => new DOMRect(0, scroller.scrollTop - 400, 800, 500)}});
        for (const touched of [false, true]) {
            scroller.scrollTop = 400;
            select(editor, "他掏钱。");
            await pressJ(editor);
            const revealed = scroller.scrollTop;
            expect(revealed).not.toBe(400);
            if (touched) scroller.dispatchEvent(new Event("wheel"));
            key(input(), {key: "Escape", code: "Escape"});
            await flushPromises();
            expect(document.querySelector("[data-inline-ai-prompt]")).toBeNull();
            expect(scroller.scrollTop).toBe(touched ? revealed : 400);
        }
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
        // 一个字没写、也没写要求：没有可拿回来的，不出提示。
        expect(document.querySelector("[data-inline-ai-lost]")).toBeNull();
    });

    it("分屏在另一栏改到那一句：说明放不回去了，能拿走看着的那一版；关掉、或另开一份才没有", async () => {
        const {editor, generations} = harness("他掏钱。\n\n后来下雨了。\n");
        const copied: string[] = [];
        Object.defineProperty(navigator, "clipboard", {configurable: true, value: {writeText: async (value: string) => void copied.push(value)}});
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏钱。\n*别看我。*"));
        await flushPromises();
        editor.view.dispatch(editor.state.tr.insertText("她", 1, 2).setMeta("addToHistory", false));
        await flushPromises();
        expect(body(editor)).toBe("她掏钱。\n后来下雨了。");
        await click("[data-inline-ai-lost-copy]");
        expect(copied).toEqual(["他慌忙掏钱。\n别看我。"]);
        expect(find("[data-inline-ai-lost]").textContent).toContain("已复制");
        select(editor, "后来下雨了。");
        await pressJ(editor);
        expect(document.querySelector("[data-inline-ai-lost]")).toBeNull();
        // 只写了要求就作废：要求能拿走。
        await write(input(), "再冷一点");
        editor.view.dispatch(editor.state.tr.insertText("又", 7, 8).setMeta("addToHistory", false));
        await flushPromises();
        await click("[data-inline-ai-lost-copy]");
        expect(copied.at(-1)).toBe("再冷一点");
    });

    it("收下、退回以后不说放不回去", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        for (const [index, action] of ["reject", "accept"].entries()) {
            select(editor, "他掏钱。");
            await pressJ(editor);
            await click("[data-inline-ai-submit]");
            generations[index]!.finish(written("他慌忙掏钱。"));
            await flushPromises();
            await click(`[data-inline-ai-${action}]`);
            expect(document.querySelector("[data-inline-ai-lost]")).toBeNull();
        }
    });

    it("那一段滚出视野、框藏着时：第一下回车、Esc 只滚回去，不收下也不丢掉", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        const scroller = document.querySelector<HTMLElement>("body > div")!;
        // happy-dom 没有布局：露出来的一块给定高宽，没滚时文字的盒子都在它顶边下面 100 像素，往下滚就出了视野。
        Object.defineProperties(scroller, {clientWidth: {value: 800}, clientHeight: {value: 500}, getBoundingClientRect: {value: () => new DOMRect(0, scroller.scrollTop - 100, 800, 500)}});
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏钱。"));
        await flushPromises();
        // 对照刚出来那一瞬间的回车本来就不算：拨过去，才看得出是藏着才不算。
        const now = performance.now;
        cleanups.push(() => void (performance.now = now));
        performance.now = () => now.call(performance) + 1000;
        refine().focus();
        for (const name of ["Enter", "Escape"]) {
            scroller.scrollTop = 900;
            scroller.dispatchEvent(new Event("scroll"));
            await flushPromises();
            expect(document.querySelector("[data-inline-ai-away]")).not.toBeNull();
            key(refine(), {key: name});
            await flushPromises();
            expect(added(editor)).toEqual(["慌忙"]);
            expect(body(editor)).toBe("他掏钱。");
            expect(scroller.scrollTop).toBeLessThan(900);
            scroller.dispatchEvent(new Event("scroll"));
            await flushPromises();
            expect(document.querySelector("[data-inline-ai-away]")).toBeNull();
        }
        key(refine(), {key: "Enter"});
        await flushPromises();
        expect(body(editor)).toBe("他慌忙掏钱。");
    });

    it("改动一行都没露着、只剩没改的原文看得见：续写、按拍起稿、长长一处改写，回车与 Esc 都只滚回去，再按才算", async () => {
        const starts: ReadonlyArray<readonly [string, (editor: Editor) => Promise<unknown>, string, string]> = [
            ["续写", async (editor) => {
                editor.commands.setTextSelection(3);
                await pressJ(editor);
                await click("[data-inline-ai-submit]");
            }, "伞收了起来。", "他掏钱。\n\n伞收了起来。\n\n后来下雨了。\n"],
            ["按拍起稿", () => click("[data-inline-ai-beat]"), "伞收了起来。", "他掏钱。\n\n后来下雨了。\n\n伞收了起来。\n"],
            ["改写", async (editor) => {
                editor.commands.selectAll();
                await pressJ(editor);
                await click("[data-inline-ai-submit]");
            }, "他掏钱。\n\n后来下大雨了。", "他掏钱。\n\n后来下大雨了。\n"],
        ];
        for (const [name, begin, draft, whole] of starts) for (const pressed of ["Enter", "Escape"]) {
            const {editor, generations, file} = harness("他掏钱。\n\n后来下雨了。\n", {assist: "deep", immersive: true});
            const scroller = document.querySelector<HTMLElement>("body > div")!;
            // happy-dom 没有布局：稿面 500 高，原文在最上面，画出来的改动都在 900 像素以下。
            Object.defineProperties(scroller, {clientWidth: {value: 800}, clientHeight: {value: 500}, scrollHeight: {value: 2000}, getBoundingClientRect: {value: () => new DOMRect(0, 0, 800, 500)}});
            const {getClientRects} = Element.prototype;
            const textRects = Range.prototype.getClientRects;
            Range.prototype.getClientRects = () => [new DOMRect(0, 20 - scroller.scrollTop, 100, 20)] as unknown as DOMRectList;
            Element.prototype.getClientRects = function () {
                return (this.matches("[data-draft-place]") && this.textContent !== "" ? [new DOMRect(0, 900 - scroller.scrollTop, 100, 20)] : []) as unknown as DOMRectList;
            };
            const {now} = performance;
            cleanups.push(() => {
                Element.prototype.getClientRects = getClientRects;
                Range.prototype.getClientRects = textRects;
                performance.now = now;
            });
            await flushPromises();
            await begin(editor);
            generations[0]!.finish(written(draft));
            await flushPromises();
            // 对照刚出来那一瞬间的回车本来就不算：拨过去。
            performance.now = () => now.call(performance) + 1000;
            scroller.scrollTop = 0;
            refine().focus();
            expect(document.querySelector("[data-inline-ai-away]"), name).toBeNull();
            key(refine(), {key: pressed});
            await flushPromises();
            expect(file(), name).toBe("他掏钱。\n\n后来下雨了。\n");
            expect(added(editor).length, name).toBeGreaterThan(0);
            expect(scroller.scrollTop, name).toBeGreaterThan(400);
            scroller.dispatchEvent(new Event("scroll"));
            await flushPromises();
            key(refine(), {key: pressed});
            await flushPromises();
            expect(file(), name).toBe(pressed === "Enter" ? whole : "他掏钱。\n\n后来下雨了。\n");
            if (pressed === "Enter" || name === "改写") {
                expect(added(editor), name).toEqual([]);
            } else {
                // 停底对照态按 Esc 收口到松烟墨底条（保留待收草稿，不直接丢弃）
                expect(document.querySelector('[data-inline-ai-dock][data-kind="diff"]'), name).not.toBeNull();
            }
            cleanups.splice(0).reverse().forEach((cleanup) => cleanup());
        }
    });

    it("往正在改的原文里打字：字打不进去，框示意一下；别处照常打，不示意", async () => {
        const {editor, generations} = harness("他掏钱。\n\n后来下雨了。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏钱。"));
        await flushPromises();
        const float = find("[data-markdown-float]");
        editor.view.dispatch(editor.state.tr.insertText("又", 8));
        await nextTick();
        expect(float.dataset.nudged).toBeUndefined();
        editor.view.dispatch(editor.state.tr.insertText("坏", 3));
        await nextTick();
        expect(float.dataset.nudged).toBe("");
        expect(body(editor)).toBe("他掏钱。\n后又来下雨了。");
        await waitUntil("示意完了收起来", () => float.dataset.nudged === undefined);
    });
});

describe("几处一起改", () => {
    const THREE = "雨停了，**谁**也没动。\n\n他掏钱，手在抖。\n\n门关上了，灯灭了。\n";
    /** 框里引用着的几处。 */
    const quotes = (): string[] => texts('[data-inline-ai-place][data-state="cited"] .markdown-ai-box__place-quote');
    /** 圈上这几段字，写好要求、发出去。 */
    const circled = async (editor: Editor, ...places: readonly string[]): Promise<void> => {
        for (const text of places) {
            editor.view.focus();
            select(editor, text);
            await pressJ(editor);
        }
    };
    const DRAFTS = ["雨停了，屋檐还在滴水。", "他慌忙掏钱，", "灯灭了。\n*没人说话。*"] as const;
    const all = (...items: ReadonlyArray<string | null>): ScriptedResult => ({outcome: "text", texts: items.map((text) => (text === null ? null : {text, cut: false}))});
    /** 三处都写完，停在第一处等着定。 */
    const reviewed = async (editor: Editor, generations: readonly Generation[]): Promise<void> => {
        await circled(editor, "雨停了，", "他掏钱，", "灯灭了。");
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(all(...DRAFTS));
        await flushPromises();
    };
    const WRITTEN = "雨停了，屋檐还在滴水。**谁**也没动。\n\n他慌忙掏钱，手在抖。\n\n门关上了，灯灭了。\n\n*没人说话。*\n";

    it("写要求时再选别处按 Ctrl+J：也圈上，写了一半的话留着；框里按正文的先后列着，能去掉一处；一句话一次发出去", async () => {
        const {editor, generations} = harness(THREE);
        select(editor, "他掏钱，");
        await pressJ(editor);
        await write(input(), "更笨");
        expect(document.querySelector("[data-inline-ai-places]")).toBeNull();
        await circled(editor, "灯灭了。", "雨停了，");
        expect(quotes()).toEqual(["雨停了，", "他掏钱，", "灯灭了。"]);
        expect(document.activeElement).toBe(input());
        find<HTMLElement>('[data-inline-ai-place="3"] [data-inline-ai-place-drop]').click();
        await flushPromises();
        expect(quotes().slice(0, 2)).toEqual(["雨停了，", "他掏钱，"]);
        await click("[data-inline-ai-submit]");
        expect(generations.map(({request}) => [request.instruction, request.places.map(({before, selection}) => ({before, selection})), request.after])).toEqual([["更笨", [{before: "", selection: "雨停了，"}, {before: "谁也没动。\n", selection: "他掏钱，"}], "手在抖。\n门关上了，灯灭了。"]]);
    });

    it("一处一处出字：前一处写完就能看，竖线到了下一处；写完从头一处定起，回车收一处就到下一处，最后一条撤回条整轮退掉", async () => {
        animated();
        const {editor, generations, file} = harness(THREE);
        await circled(editor, "雨停了，", "他掏钱，", "灯灭了。");
        await click("[data-inline-ai-submit]");
        generations[0]!.text(DRAFTS[0]);
        generations[0]!.text("他慌", 1);
        await waitUntil("写到第二处", () => current() === "2" && added(editor).includes("慌"));
        expect(added(editor)[0]).toBe("屋檐还在滴水。");
        expect(file()).toBe(THREE);
        generations[0]!.finish(all(...DRAFTS));
        await waitUntil("三处都写完", () => document.querySelector('[data-inline-ai-review="ready"]') !== null);
        expect(current()).toBe("1");
        expect(texts("[data-inline-ai-left]")).toEqual(["3 处改稿待收"]);
        await waitUntil("回车算收下", () => {
            key(refine(), {key: "Enter"});
            return file() !== THREE;
        });
        await flushPromises();
        expect(file()).toBe("雨停了，屋檐还在滴水。**谁**也没动。\n\n他掏钱，手在抖。\n\n门关上了，灯灭了。\n");
        expect(current()).toBe("2");
        // 刚换过来的一处还没看：紧跟着的回车不算。
        key(refine(), {key: "Enter"});
        expect(current()).toBe("2");
        await click("[data-inline-ai-accept]");
        await click("[data-inline-ai-accept]");
        expect(file()).toBe(WRITTEN);
        expect(find("[data-inline-ai-undo]").textContent).toContain("已收下 3 处");
        await click("[data-inline-ai-undo-action]");
        expect(file()).toBe(THREE);
    });

    it("退一处、收一处、跳着看：别处都不受影响；点正文里的改动只留原文；全部收下一步写进去", async () => {
        const {editor, generations, file} = harness(THREE);
        await reviewed(editor, generations);
        key(refine(), {key: "ArrowDown", altKey: true});
        await flushPromises();
        expect(current()).toBe("2");
        await click("[data-inline-ai-reject]");
        expect([current(), numbers()]).toEqual(["3", ["1", "3"]]);
        await goTo("1");
        expect(current()).toBe("1");
        await clickBatch("全部收下");
        expect(file()).toBe("雨停了，屋檐还在滴水。**谁**也没动。\n\n他掏钱，手在抖。\n\n门关上了，灯灭了。\n\n*没人说话。*\n");
        editor.commands.undo();
        expect(file()).toBe(THREE);

        const other = harness(THREE);
        await reviewed(other.editor, other.generations);
        const first = other.editor.view.dom.querySelector<HTMLElement>("ins[data-draft-hunk]")!;
        first.click();
        await flushPromises();
        expect(find<HTMLButtonElement>("[data-inline-ai-accept]").disabled).toBe(true);
        await clickBatch("全部收下");
        expect(other.file()).toBe("雨停了，**谁**也没动。\n\n他慌忙掏钱，手在抖。\n\n门关上了，灯灭了。\n\n*没人说话。*\n");
    });

    it("全部退回：收下过的留着，没定的都回原样，撤回条只退收下过的", async () => {
        const {editor, generations, file} = harness(THREE);
        await reviewed(editor, generations);
        await click("[data-inline-ai-accept]");
        await clickBatch("全部退回");
        expect(added(editor)).toEqual([]);
        expect(file()).toBe("雨停了，屋檐还在滴水。**谁**也没动。\n\n他掏钱，手在抖。\n\n门关上了，灯灭了。\n");
        await click("[data-inline-ai-undo-action]");
        expect(file()).toBe(THREE);
    });

    it("全部退回以后能找回：几处、看着哪一处都照旧；前面收下过的还能一起撤回", async () => {
        const {editor, generations, file} = harness(THREE);
        await reviewed(editor, generations);
        await click("[data-inline-ai-accept]");
        await goTo("3");
        await clickBatch("全部退回");
        expect(added(editor)).toEqual([]);
        expect(document.querySelector("[data-inline-ai-undo-action]")).not.toBeNull();
        await click("[data-inline-ai-restore]");
        expect(current()).toBe("3");
        expect(added(editor)).toContain("慌忙");
        await clickBatch("全部收下");
        expect(file()).toBe(WRITTEN);
        await click("[data-inline-ai-undo-action]");
        expect(file()).toBe(THREE);
    });

    it("全部退回以后又打了字：照样找得回来，那几个字不会被一起撤掉", async () => {
        const {editor, generations, file} = harness(THREE);
        await reviewed(editor, generations);
        await clickBatch("全部退回");
        editor.view.dispatch(editor.state.tr.insertText("昨夜", 1));
        await flushPromises();
        await click("[data-inline-ai-restore]");
        await clickBatch("全部收下");
        await click("[data-inline-ai-undo-action]");
        expect(file()).toBe(`昨夜${THREE}`);
    });

    it("圈着的字里再选一小段按 Ctrl+J：换成新圈的那几个字，只有一处时框还浮在旁边；正好选着圈的那几个字时只回到框里", async () => {
        const {editor, generations} = harness(THREE);
        await circled(editor, "他掏钱，手在抖。");
        await write(input(), "更笨");
        await circled(editor, "手在抖");
        await circled(editor, "手在抖");
        expect(document.querySelector("[data-inline-ai-places]")).toBeNull();
        expect(valueOf(input())).toBe("更笨");
        await circled(editor, "雨停了，", "灯灭了。", "灯灭了");
        expect(quotes()).toEqual(["雨停了，", "手在抖", "灯灭了"]);
        await click("[data-inline-ai-submit]");
        expect(generations[0]!.request.places.map((place) => place.selection)).toEqual(["雨停了，", "手在抖", "灯灭了"]);
    });

    it("中途作者自己改了别的字：收过的几处不再归撤回条管，免得连作者的字一起退掉", async () => {
        const {editor, generations, file} = harness(THREE);
        await reviewed(editor, generations);
        await click("[data-inline-ai-accept]");
        editor.commands.insertContentAt(editor.state.doc.content.size - 1, "很黑。");
        await clickBatch("全部收下");
        expect(find("[data-inline-ai-undo]").textContent).toContain("已收下 2 处");
        await click("[data-inline-ai-undo-action]");
        expect(file()).toBe("雨停了，屋檐还在滴水。**谁**也没动。\n\n他掏钱，手在抖。\n\n门关上了，灯灭了。很黑。\n");
    });

    it("其中一处的原文在别处被改了：只作废那一处并说一声，改稿拿得走；别的照收", async () => {
        const {editor, generations, file} = harness(THREE);
        await reviewed(editor, generations);
        select(editor, "掏钱");
        editor.view.dispatch(editor.state.tr.insertText("付账").setMeta("addToHistory", false));
        await flushPromises();
        expect(numbers()).toEqual(["1", "3"]);
        expect(find("[data-inline-ai-lost]").textContent).toContain("第 2 处在别处改过");
        expect(document.querySelector("[data-inline-ai-lost-copy]")).not.toBeNull();
        await clickBatch("全部收下");
        expect(file()).toBe("雨停了，屋檐还在滴水。**谁**也没动。\n\n他付账，手在抖。\n\n门关上了，灯灭了。\n\n*没人说话。*\n");
    });

    it("写着的时候其中一处作废：别的几处接着写完", async () => {
        const {editor, generations, file} = harness(THREE);
        await circled(editor, "雨停了，", "他掏钱，", "灯灭了。");
        await click("[data-inline-ai-submit]");
        generations[0]!.text("雨停");
        select(editor, "雨停了");
        editor.view.dispatch(editor.state.tr.insertText("雨没停").setMeta("addToHistory", false));
        await flushPromises();
        expect(generations[0]!.signal.aborted).toBe(false);
        generations[0]!.finish(all(...DRAFTS));
        await flushPromises();
        await clickBatch("全部收下");
        expect(file()).toBe("雨没停，**谁**也没动。\n\n他慌忙掏钱，手在抖。\n\n门关上了，灯灭了。\n\n*没人说话。*\n");
    });

    it("漏了一处：说得出是哪一处，单独再写它；停在半截的那一处接着原文，不丢字", async () => {
        const {editor, generations, file} = harness(THREE);
        await circled(editor, "雨停了，", "他掏钱，手在抖。", "灯灭了。");
        await click("[data-inline-ai-submit]");
        generations[0]!.finish({outcome: "text", texts: [null, {text: "他慌忙掏钱，手", cut: true}, {text: DRAFTS[2], cut: false}]});
        await flushPromises();
        expect(find("[data-inline-ai-stat]").textContent).toContain("这一处没写出来");
        await click("[data-inline-ai-write]");
        expect(generations[1]!.request.places).toMatchObject([{before: "", selection: "雨停了，"}]);
        generations[1]!.finish(written(DRAFTS[0]));
        await flushPromises();
        await clickBatch("全部收下");
        expect(file()).toBe(WRITTEN);
    });

    it("边写边看时模型跳过了一处、先写后一处：跳过的不当成删掉，原文一个字不动；最后补来了就用它", async () => {
        for (const late of [null, DRAFTS[0]]) {
            const {editor, generations, file} = harness(THREE);
            await circled(editor, "雨停了，", "他掏钱，");
            await click("[data-inline-ai-submit]");
            generations[0]!.text(DRAFTS[1], 1);
            await new Promise((resolve) => requestAnimationFrame(resolve));
            generations[0]!.finish(all(late, DRAFTS[1]));
            await flushPromises();
            expect(editor.view.dom.querySelectorAll("del")).toHaveLength(0);
            expect(added(editor)).toEqual(late === null ? ["慌忙"] : ["屋檐还在滴水。", "慌忙"]);
            await clickBatch("全部收下");
            expect(file()).toBe(`雨停了，${late === null ? "" : "屋檐还在滴水。"}**谁**也没动。\n\n他慌忙掏钱，手在抖。\n\n门关上了，灯灭了。\n`);
            cleanups.splice(0).reverse().forEach((cleanup) => cleanup());
        }
    });

    it("写到一半停下：写完的几处留着，没写完的那一处能再写；一处都没写完就回到要求", async () => {
        animated();
        const {editor, generations, file} = harness(THREE);
        await circled(editor, "雨停了，", "他掏钱，");
        await write(input(), "更笨");
        await click("[data-inline-ai-submit]");
        generations[0]!.text("雨停");
        await click("[data-inline-ai-stop]");
        expect(valueOf(input())).toBe("更笨");
        expect(added(editor)).toEqual([]);
        await click("[data-inline-ai-submit]");
        generations[1]!.text(DRAFTS[0]);
        generations[1]!.text("他慌", 1);
        await waitUntil("写到第二处", () => current() === "2");
        await click("[data-inline-ai-stop]");
        expect(added(editor)).toEqual(["屋檐还在滴水。"]);
        // 没写到的那一处连同话一起回到框里；写好的一处照样收得了。
        expect([quotes(), valueOf(refine()), current()]).toEqual([["他掏钱，"], "更笨", "1"]);
        await click("[data-inline-ai-accept]");
        expect(file()).toBe("雨停了，屋檐还在滴水。**谁**也没动。\n\n他掏钱，手在抖。\n\n门关上了，灯灭了。\n");
    });

    it("接着改、换一版只对正看着的那一处", async () => {
        const {editor, generations, file} = harness(THREE);
        await reviewed(editor, generations);
        await goTo("2");
        await write(refine(), "再慌一点");
        key(refine(), {key: "Enter"});
        await flushPromises();
        expect(generations[1]!.request).toMatchObject({instruction: "再慌一点", previous: DRAFTS[1], refine: true, places: [{selection: "他掏钱，"}]});
        generations[1]!.finish(written("他手忙脚乱地掏钱，"));
        await flushPromises();
        expect([current(), texts("[data-inline-ai-version]")]).toEqual(["2", ["2/2"]]);
        await clickBatch("全部收下");
        expect(file()).toBe(WRITTEN.replace("他慌忙掏钱", "他手忙脚乱地掏钱"));
    });

    it("换章再回来：几处都在原处，取舍照旧；其中一处在别处改过时只作废它", async () => {
        const {editor, generations, leave, back} = harness(THREE);
        await reviewed(editor, generations);
        editor.view.dom.querySelector<HTMLElement>("ins[data-draft-hunk]")!.click();
        await flushPromises();
        await leave();
        expect(document.querySelector("[data-inline-ai-review]")).toBeNull();
        await back();
        expect(numbers()).toEqual(["1", "2", "3"]);
        expect(editor.view.dom.querySelector<HTMLElement>("ins")!.dataset.accepted).toBe("false");
        await leave();
        await back("a", THREE.replace("掏钱", "付账"));
        expect(numbers()).toEqual(["1", "3"]);
        expect(document.querySelector("[data-inline-ai-lost]")).not.toBeNull();
        await clickBatch("全部收下");
        expect(body(editor)).toBe("雨停了，谁也没动。\n他付账，手在抖。\n门关上了，灯灭了。\n没人说话。");
    });

    it("写新稿的要求还没发、又选了字按 Ctrl+J：换成改那几个字，话带着走", async () => {
        const {editor, generations} = harness(THREE);
        editor.commands.setTextSelection(3);
        await pressJ(editor);
        await write(input(), "更笨");
        await circled(editor, "他掏钱，");
        await click("[data-inline-ai-submit]");
        expect(generations[0]!.request).toMatchObject({task: "rewrite", instruction: "更笨", places: [{selection: "他掏钱，"}]});
    });
});

describe("换章再回来", () => {
    it("切去“设定”再回来（控件藏起来，绑定一起没了）：写完的、正在写的、写了一半的要求都还在，请求不停", async () => {
        const {editor, wrapper, generations} = harness("他掏出一叠钱。店员抬起头。\n");
        const away = async (): Promise<void> => {
            await wrapper.setProps({binding: null, address: null});
            await flushPromises();
            expect(added(editor)).toEqual([]);
            expect(document.querySelector("[data-markdown-float]")).toBeNull();
        };
        const back = async (): Promise<void> => {
            await wrapper.setProps({binding: "a", address: BASE});
            await flushPromises();
        };
        select(editor, "他掏出一叠钱。店员抬起头。");
        await pressJ(editor);
        await write(input(), "更笨拙");
        await away();
        await back();
        expect(valueOf(input())).toBe("更笨拙");
        await click("[data-inline-ai-submit]");
        await away();
        expect(generations[0]!.signal.aborted).toBe(false);
        generations[0]!.finish(written("他慌忙掏出一叠钱。店员慢慢抬起头。"));
        await flushPromises();
        await back();
        expect(added(editor)).toEqual(["慌忙", "慢慢"]);
        await click("[data-draft-hunk='0']");
        await away();
        await back();
        expect(find("[data-inline-ai-accept]").textContent).toContain("1");
        await click("[data-inline-ai-accept]");
        expect(body(editor)).toBe("他掏出一叠钱。店员慢慢抬起头。");
    });

    it("还在这份文档里就变只读：这一次作废，不存", async () => {
        const {editor, wrapper, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        await wrapper.setProps({readonly: true});
        await flushPromises();
        expect(generations[0]!.signal.aborted).toBe(true);
        await wrapper.setProps({readonly: false});
        await wrapper.setProps({binding: null, address: null});
        await wrapper.setProps({binding: "a", address: BASE});
        await flushPromises();
        expect(document.querySelector("[data-markdown-float]")).toBeNull();
    });

    it("没定的改稿还在原处：取舍、写了一半的话都在，绑定换过也认得，不抢焦点", async () => {
        const {editor, generations, leave, back} = harness("他掏出一叠钱。店员抬起头。\n");
        select(editor, "他掏出一叠钱。店员抬起头。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏出一叠钱。店员慢慢抬起头。"));
        await flushPromises();
        await click("[data-draft-hunk='0']");
        await write(refine(), "再短");
        await leave();
        expect(document.querySelector("[data-inline-ai-review]")).toBeNull();
        expect(added(editor)).toEqual([]);
        (document.activeElement as HTMLElement | null)?.blur();
        await back("c");
        expect(added(editor)).toEqual(["慌忙", "慢慢"]);
        expect(valueOf(refine())).toBe("再短");
        expect(document.activeElement).toBe(document.body);
        await write(refine(), "");
        await click("[data-inline-ai-accept]");
        expect(body(editor)).toBe("他掏出一叠钱。店员慢慢抬起头。");
        expect(document.querySelector("[data-inline-ai-lost]")).toBeNull();
    });

    it("正在写时换走，请求不停；回来时已经写完就直接是结果", async () => {
        const {editor, generations, leave, back} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        await leave();
        expect(generations[0]!.signal.aborted).toBe(false);
        generations[0]!.finish(written("他慌忙掏钱。"));
        await flushPromises();
        expect(added(editor)).toEqual([]);
        await back();
        expect(find("[data-inline-ai-review]").dataset.inlineAiReview).toBe("ready");
        expect(added(editor)).toEqual(["慌忙"]);
    });

    it("那段原文不在了：说一声，正文不动；改回来以后再进这一章又接上", async () => {
        const {editor, generations, leave, back} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏钱。"));
        await flushPromises();
        await leave();
        await back("a", "她走了。\n");
        expect(document.querySelector("[data-inline-ai-review]")).toBeNull();
        expect(body(editor)).toBe("她走了。");
        expect(find("[data-inline-ai-lost]").textContent).toContain("放不回去");
        await leave();
        expect(document.querySelector("[data-inline-ai-lost]")).toBeNull();
        await back("a", "雨停了。\n\n他掏钱。\n");
        expect(added(editor)).toEqual(["慌忙"]);
        await click("[data-inline-ai-accept]");
        expect(body(editor)).toBe("雨停了。\n他慌忙掏钱。");
    });
});

describe("入口", () => {
    it("没有选区按 Ctrl+J：接着这一段写新的，收下后落在它后面", async () => {
        const {editor, generations} = harness("他掏钱。\n\n后来下雨了。\n");
        editor.commands.setTextSelection(3);
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        expect(generations[0]!.request).toMatchObject({task: "continue", places: [{selection: "", before: "他掏钱。"}], after: "后来下雨了。"});
        generations[0]!.finish(written("店员愣住了。"));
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
        expect(find("[data-inline-ai-failure]").textContent).toContain("主力还没选模型");
        expect(valueOf(input())).toBe("更笨拙");
        await click("[data-inline-ai-settings]");
        expect(executed).toEqual([{command: "nbook.settings.open", args: {section: "nbook.models.roles", focus: "main", layer: "user"}}]);
    });

    it("纯手搓：Ctrl+J 不响应，也不拦浏览器自己的", async () => {
        const {editor} = harness("他掏钱。\n", {assist: "manual"});
        select(editor, "他掏钱。");
        expect((await pressJ(editor)).defaultPrevented).toBe(false);
        expect(document.querySelector("[data-inline-ai-prompt]")).toBeNull();
    });

    it("改写框的输入框里按 Ctrl+K 不开链接卡片；Esc 收起改写框，焦点回到正文", async () => {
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

    it("转交写作搭子在选区菜单与轻舱底栏均可用：选区菜单只带章地址，轻舱/浮条会把选区与要求一并拼进 text 交过去；没有搭子时隐藏", async () => {
        const first = harness("他掏钱。\n");
        expect(await openAiMenu(first.editor)).toEqual(["扩写", "短一点", "去 AI 味", "冷一点", "换语气"]);
        cleanups.splice(0).reverse().forEach((cleanup) => cleanup());
        document.body.innerHTML = "";

        const {editor, executed, generations} = harness("他掏钱。\n", {commands: ["nbook.agent.reference-files"]});
        expect(await openAiMenu(editor)).toContain("转交写作搭子");
        await pickMenu("转交写作搭子");
        expect(executed).toEqual([{command: "nbook.agent.reference-files", args: {addresses: [BASE]}}]);
        expect(generations).toEqual([]);
        await pressJ(editor);
        await write(input(), "帮我顺一下人物情绪");
        await click("[data-inline-ai-handoff]");
        expect(executed.at(-1)).toEqual({
            command: "nbook.agent.reference-files",
            args: {addresses: [BASE], text: expect.stringContaining("他掏钱。")},
        });
        expect((executed.at(-1)!.args as {text: string}).text).toContain("帮我顺一下人物情绪");
    });
});

describe("预设", () => {
    const rows = (): string[] => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((element) => element.textContent?.trim() ?? "");
    const press = async (name: string): Promise<KeyboardEvent> => {
        const event = key(input(), {key: name});
        await flushPromises();
        return event;
    };

    const SHORTER = "删掉多余修饰与解释，句子收短，节奏更紧";
    const COLDER = "压低情绪温度，克制留白，不直接点破心理";
    const pick = async (label: string): Promise<void> => {
        await openDropdown("[data-inline-ai-presets]");
        await clickMenuItem(label);
    };

    it("点预设不发请求：这句话写进输入框、清单收起、光标回到输入框，回车才带着它生成", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        expect(document.querySelector("[data-inline-ai-prompt]")!.textContent).not.toMatch(/参考|留意/u);
        await openDropdown("[data-inline-ai-presets]");
        expect(rows().map((row) => row.slice(0, 2))).toEqual(["扩写", "短一", "去 ", "冷一", "换语"]);
        await clickMenuItem("短一点");
        expect(generations).toEqual([]);
        expect(rows()).toEqual([]);
        expect(document.activeElement).toBe(input());
        expect(valueOf(input())).toBe(SHORTER);

        await press("Enter");
        expect(generations[0]!.request).toMatchObject({instruction: SHORTER, knowing: ["星瑾还不知道哥哥是谁"], beats: ["掏钱买单 · 星瑕", "雨檐下僵持 · 星瑕、星瑾", "回家复盘 · 星瑕"]});
    });

    it("框里还是上一条预设的原话就换掉；作者写过或改过的接在后面，不覆盖", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await pick("短一点");
        await pick("换语气");
        expect(valueOf(input())).toBe("换一种语气：");
        await pick("冷一点");
        expect(valueOf(input())).toBe(COLDER);

        await write(input(), `${COLDER}，对白别动`);
        await pick("短一点");
        expect(valueOf(input())).toBe(`${COLDER}，对白别动\n${SHORTER}`);

        await write(input(), "更笨拙\n");
        await pick("冷一点");
        expect(valueOf(input())).toBe(`更笨拙\n${COLDER}`);
        expect(generations).toEqual([]);
    });

    it("空框按下方向键打开共用 DropdownMenu，Escape 先收清单且焦点回输入框；回车只填字不连带生成", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        expect((await press("ArrowDown")).defaultPrevented).toBe(true);
        expect(rows()).toHaveLength(5);
        key(document.activeElement ?? document.body, {key: "Escape"});
        await flushPromises();
        expect(rows()).toEqual([]);
        expect(document.activeElement).toBe(input());

        await pick("短一点");
        expect(valueOf(input())).toBe(SHORTER);
        expect(rows()).toEqual([]);
        // 按住没放的回车也不算。
        input().dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", repeat: true, bubbles: true, cancelable: true}));
        await flushPromises();
        expect(generations).toEqual([]);
        await press("Enter");
        expect(generations.map(({request}) => request.instruction)).toEqual([SHORTER]);
    });

    it("框里有字时下方向键归光标；清单开着时打字就收起，回车发打的这句", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await write(input(), "更笨");
        expect((await press("ArrowDown")).defaultPrevented).toBe(false);
        expect(rows()).toEqual([]);
        await openDropdown("[data-inline-ai-presets]");
        await write(input(), "更笨拙");
        expect(rows()).toEqual([]);
        await press("Enter");
        expect(generations.map(({request}) => request.instruction)).toEqual(["更笨拙"]);
    });

    it("没接模型时点一条再生成：说明要先接模型，这句话留在框里", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        select(editor, "他掏钱。");
        await pressJ(editor);
        await pick("冷一点");
        await press("Enter");
        generations[0]!.finish({outcome: "failed", reason: "unconfigured"});
        await flushPromises();
        expect(find("[data-inline-ai-failure]").textContent).toContain("主力还没选模型");
        expect(valueOf(input())).toBe(COLDER);
    });

    it("小箭头里的同一份：打开改写框、填好这句话，不生成", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        expect(await openAiMenu(editor)).toEqual(["扩写", "短一点", "去 AI 味", "冷一点", "换语气"]);
        await pickMenu("冷一点");
        expect(valueOf(input())).toBe(COLDER);
        expect(document.activeElement).toBe(input());
        expect(generations).toEqual([]);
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

    it("行首打“、”：没写的拍排在最前，回车按第一拍起稿；写完是新稿，收下落进正文，撤回一步退掉", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        await typeSlash(editor, "、");
        expect(options().slice(0, 3)).toEqual([expect.stringContaining("节拍 2 · 雨檐下僵持"), expect.stringContaining("节拍 3 · 回家复盘"), expect.stringContaining("续写下一段")]);
        key(editor.view.dom, {key: "Enter"});
        await flushPromises();
        expect(generations.map(({request}) => [request.task, request.beat, request.places[0]!.before])).toEqual([["beat", "雨檐下僵持 · 星瑕、星瑾", "他掏钱。"]]);
        generations[0]!.finish(written("雨落下来。"));
        await flushPromises();
        expect(plain(editor)).toEqual(["他掏钱。", ""]);
        expect(added(editor)).toEqual(["雨落下来。"]);
        await click("[data-inline-ai-accept]");
        expect(plain(editor)).toEqual(["他掏钱。", "雨落下来。"]);
        await click("[data-inline-ai-undo-action]");
        expect(plain(editor)).toEqual(["他掏钱。", ""]);
    });

    it("按拍名筛，筛不出拍时只剩对得上的；上下键换一拍", async () => {
        const {editor, generations} = harness("他掏钱。\n");
        await typeSlash(editor, "/回家");
        expect(options()).toEqual([expect.stringContaining("节拍 3 · 回家复盘")]);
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
        generations[0]!.finish(written("雨落下来。"));
        await flushPromises();
        await click("[data-inline-ai-reject]");
        expect(plain(editor)).toEqual(["他掏钱。"]);
        expect(document.querySelector("[data-inline-ai-continue]")).not.toBeNull();

        await click("[data-inline-ai-pick]");
        await flushPromises();
        expect(options()[0]).toContain("节拍 2");
        expect(document.querySelector("[data-inline-ai-continue]")).toBeNull();
        key(editor.view.dom, {key: "Enter"});
        await flushPromises();
        generations[1]!.finish(written("雨落下来。"));
        await flushPromises();
        await click("[data-inline-ai-reject]");
        expect(plain(editor)).toEqual(["他掏钱。"]);
    });

    it("轻量协作：文末什么都不摆，Ctrl+J 与斜杠菜单里的没写的拍、续写下一段照常能写", async () => {
        const {editor, generations} = harness("他掏钱。\n", {immersive: true});
        await flushPromises();
        expect(document.querySelector("[data-inline-ai-continue]")).toBeNull();
        editor.commands.setTextSelection(3);
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        expect(generations[0]!.request.task).toBe("continue");
        generations[0]!.finish(written("雨落下来。"));
        await flushPromises();
        await click("[data-inline-ai-reject]");

        editor.commands.focus("end");
        editor.commands.splitBlock();
        await typeSlash(editor, "/");
        expect(options().slice(0, 3)).toEqual([expect.stringContaining("节拍 2"), expect.stringContaining("节拍 3"), expect.stringContaining("续写下一段")]);
        key(editor.view.dom, {key: "Enter"});
        await flushPromises();
        expect(generations[1]!.request).toMatchObject({task: "beat", beat: "雨檐下僵持 · 星瑕、星瑾"});
    });

    it("文末的带子只在深度共创的写作景里、本章还有没写的拍时出现", async () => {
        for (const off of [{assist: "manual", immersive: true}, {assist: "light", immersive: true}, {assist: "deep", immersive: false}] as const) {
            cleanups.splice(0).reverse().forEach((cleanup) => cleanup());
            const {editor} = harness("他掏钱。\n", off);
            await flushPromises();
            expect(document.querySelector("[data-inline-ai-continue], [data-inline-ai-beats]")).toBeNull();
            if (off.assist === "manual") {
                await typeSlash(editor, "/");
                expect(options().filter((option) => /节拍 \d|续写/u.test(option))).toEqual([]);
                expect(options().length).toBeGreaterThan(0);
            }
        }
    });
});

describe("批注转入改写（输出 16）", () => {
    const hold = (editor: Editor): void => {
        const commented = editor.view.dom.querySelector("comment");
        if (commented === null) throw new Error("没有批注的字");
        commented.dispatchEvent(new MouseEvent("pointermove", {bubbles: true, ctrlKey: true, clientX: 5, clientY: 5}));
    };

    it("批注卡上按“按批注改写”：选中它批注的那几个字、意见填进要求，没有自己发出去；批注本身还在", async () => {
        const {editor, generations} = harness('他<comment body="这里更笨拙些">掏钱</comment>买单。\n');
        // 按住 Ctrl 停在批注的字上：打开它的卡片（`MarkdownCommentLayer.dom.test.ts` 逐条看打开的方式）。
        hold(editor);
        await waitUntil("批注卡出现", () => document.querySelector("[data-markdown-comment-rewrite]") !== null);
        await click("[data-markdown-comment-rewrite]");
        expect(valueOf(input())).toBe("这里更笨拙些");
        expect(generations).toEqual([]);
        key(input(), {key: "Enter"});
        await flushPromises();
        expect(generations[0]!.request).toMatchObject({instruction: "这里更笨拙些"});
        expect(JSON.stringify(generations[0]!.request)).toContain("掏钱");
        await click("[data-inline-ai-stop]");
        await flushPromises();
        expect(listComments(editor.state.doc).map((info) => info.body)).toEqual(["这里更笨拙些"]);
    });

    it("纯手搓时批注卡上没有这颗按钮", async () => {
        const {editor} = harness('他<comment body="更笨拙些">掏钱</comment>买单。\n', {assist: "manual"});
        // 按住 Ctrl 停在批注的字上：打开它的卡片（`MarkdownCommentLayer.dom.test.ts` 逐条看打开的方式）。
        hold(editor);
        await waitUntil("批注卡出现", () => document.querySelector("[data-markdown-comment-card]") !== null);
        expect(document.querySelector("[data-markdown-comment-rewrite]")).toBeNull();
    });
});

describe("纸顶的撤回标记（输出 15）", () => {
    const group = (id: string, at: string, paths: readonly string[] = ["章.md"]): ChangeGroup => ({id, title: "加强掏钱的僵硬感", source: {kind: "agent", session: "s"}, at, reverted: false, entries: paths.map((path, index) => ({id: index + 1, path, op: "edited", reverted: false}))});
    /** 照合同写的历史替身：`rounds` 是还没撤回的助手改动，新的在前；撤回自成一组，再撤它就是重做。 */
    function historyOf(rounds: ChangeGroup[]) {
        const undone = new Map<string, ChangeGroup>();
        const calls: string[] = [];
        const held: {next: RevertOutcome | null} = {next: null};
        const history: HistoryRevert = {
            latest: async () => rounds[0] ?? null,
            revert: async (selector) => {
                const id = "groups" in selector ? selector.groups[0]! : "";
                calls.push(id);
                if (held.next !== null) return held.next;
                const redo = undone.get(id);
                if (redo !== undefined) rounds.unshift(redo);
                else undone.set(`undo-${id}`, rounds.shift()!);
                return {status: "reverted", group: redo === undefined ? `undo-${id}` : `redo-${id}`, files: []};
            },
            restore: async () => ({status: "unchanged"}),
        };
        return {history, calls, held};
    }
    const marker = (): string | null => document.querySelector("[data-inline-ai-safety]")?.textContent?.trim() ?? null;
    /** 磁盘变了、编辑器重载：程序改的事务，不进撤销历史。 */
    const reload = (editor: Editor): void => editor.view.dispatch(editor.state.tr.insertText("新", 1).setMeta("addToHistory", false));

    it("助手改过这一章：点开写明哪一轮、连带几个文件；撤回后能重做；纯手搓时一样有", async () => {
        const {history, calls} = historyOf([group("g2", "2026-12-23T10:00:00Z", ["章.md", "乙.md", "乙.md"]), group("g1", "2026-12-22T10:00:00Z")]);
        const {editor} = harness("他掏钱。\n", {immersive: true, assist: "manual", history});
        await flushPromises();
        expect(marker()).toBe("助手改过");
        await click("[data-inline-ai-safety]");
        expect(find("[data-inline-ai-safety-panel]").textContent).toContain("加强掏钱的僵硬感");
        expect(find("[data-inline-ai-safety-panel]").textContent).toContain("还改了 1 个文件");
        await click("[data-inline-ai-safety-action]");
        expect(calls).toEqual(["g2"]);
        expect(marker()).toBe("已撤回");
        // 撤回写盘引起的重载读到的是更早的一轮：重做还在。
        let reads = 0;
        const latest = history.latest;
        history.latest = (address) => {
            reads += 1;
            return latest(address);
        };
        reload(editor);
        await waitUntil("重载后重新读", () => reads === 1);
        await flushPromises();
        expect(marker()).toBe("已撤回");
        await click("[data-inline-ai-safety-action]");
        expect(calls).toEqual(["g2", "undo-g2"]);
        expect(marker()).toBe("助手改过");
    });

    it("没撤成时说明为什么、还能再按；作者打字不重新读，助手又改了才换成新的一轮", async () => {
        const rounds = [group("g1", "2026-12-22T10:00:00Z")];
        const {history, calls, held} = historyOf(rounds);
        const {editor} = harness("他掏钱。\n", {immersive: true, history});
        await flushPromises();
        await click("[data-inline-ai-safety]");
        const failures: Array<[RevertOutcome, string]> = [
            [{status: "blocked", files: [{path: "章.md", result: "conflict"}]}, "又改过"],
            [{status: "documents-blocked", documents: ["project://章.md"]}, "没存下来"],
            [{status: "failed", code: "history-unavailable"}, "再试一次"],
        ];
        for (const [outcome, reason] of failures) {
            held.next = outcome;
            await click("[data-inline-ai-safety-action]");
            expect(find("[data-inline-ai-safety-panel] [role=alert]").textContent).toContain(reason);
            expect(marker()).toBe("助手改过");
        }
        held.next = null;
        rounds.unshift(group("g3", "2026-12-23T10:00:00Z"));
        reload(editor);
        await waitUntil("换成新的一轮", () => document.querySelector("[data-inline-ai-safety-panel] [role=alert]") === null);
        await click("[data-inline-ai-safety-action]");
        expect(calls.at(-1)).toBe("g3");
    });

    it("助手没改过、不在写作景、没有历史服务时没有标记", async () => {
        for (const options of [{immersive: true, history: historyOf([]).history}, {immersive: false, history: historyOf([group("g1", "2026-12-22T10:00:00Z")]).history}, {immersive: true}]) {
            harness("他掏钱。\n", options);
            await flushPromises();
            expect(marker()).toBeNull();
            cleanups.splice(0).reverse().forEach((cleanup) => cleanup());
        }
    });
});

describe("松烟墨收起条与轻舱开合（输出 3）", () => {
    it("平时在底边有可访问名称；没选字点开停在底部，能直接接着写，也能再去选字圈上改写；点收起或 Esc 回底条", async () => {
        const {editor, generations} = harness("雨停了。\n\n他站在门口。\n");
        const dock = () => document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]");
        expect(dock()?.getAttribute("data-kind")).toBe("idle");
        expect(dock()?.getAttribute("aria-label")).toBe("打开行内编辑器");

        // 没选字点开：停在底部，进入接着写，松烟墨底条让位于轻舱
        dock()!.click();
        await flushPromises();
        expect(dock()).toBeNull();
        expect(document.querySelector('[data-markdown-float][data-side="docked"]')).not.toBeNull();
        expect(document.querySelector("[data-inline-ai-prompt]")).not.toBeNull();

        // 在“接着写”时去正文选字：出现“也说说这几个字”，点它转成改写第一处并保留写了一半的话
        await write(input(), "冷一点");
        select(editor, "他站在门口。");
        editor.view.focus();
        await flushPromises();
        await waitUntil("出现也说说这几个字", () => document.querySelector("[data-inline-ai-circle]") !== null);
        document.querySelector<HTMLButtonElement>("[data-inline-ai-circle]")!.click();
        await flushPromises();
        expect(document.querySelectorAll("[data-inline-ai-place]")).toHaveLength(1);
        expect(valueOf(input())).toBe("冷一点");

        // 点顶部收起按钮回到松烟墨底条
        await click("[data-inline-ai-collapse]");
        expect(dock()).not.toBeNull();
        expect(document.querySelector("[data-inline-ai-prompt]")).toBeNull();

        // 选着字点底条：那几个字直接作为第一处停底打开；按 Esc 先收抽屉再回底条
        select(editor, "雨停了。");
        dock()!.click();
        await flushPromises();
        expect(document.querySelectorAll("[data-inline-ai-place]")).toHaveLength(1);
        expect(document.querySelector("[data-inline-ai-place]")?.textContent).toContain("雨停了");
        key(input(), {key: "Escape"});
        await flushPromises();
        expect(document.querySelector("[data-inline-ai-places]")).toBeNull();
        key(input(), {key: "Escape"});
        await flushPromises();
        expect(dock()).not.toBeNull();
        expect(document.querySelector("[data-inline-ai-prompt]")).toBeNull();
        expect(generations).toHaveLength(0);
    });

    it("写完待收时点收起先落回松烟墨底条、不丢草稿，再点升回来；收下后撤回条占着底边时底条让位", async () => {
        const {editor, generations} = harness("雨停了。\n");
        const dock = () => document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]");
        select(editor, "雨停了。");
        dock()!.click();
        await flushPromises();
        document.querySelector<HTMLButtonElement>("[data-inline-ai-submit]")!.click();
        await flushPromises();
        generations[0]!.finish(written("雨刚停。"));
        await flushPromises();
        expect(document.querySelector('[data-inline-ai-review="ready"]')).not.toBeNull();

        // 点收起落回松烟墨底条：草稿仍在正文，底条切到绿笔待收态
        await click("[data-inline-ai-collapse]");
        expect(dock()?.getAttribute("data-kind")).toBe("diff");
        expect(dock()?.hasAttribute("data-pending")).toBe(true);
        expect(document.querySelector('[data-inline-ai-review="ready"]')).toBeNull();
        expect(editor.view.dom.querySelector("ins")?.textContent).toContain("刚停");

        // 再点底条升回对照
        dock()!.click();
        await flushPromises();
        expect(dock()).toBeNull();
        expect(document.querySelector('[data-inline-ai-review="ready"]')).not.toBeNull();

        // 收下后撤回条在底边时底条让位，关掉撤回条后底条回来
        document.querySelector<HTMLButtonElement>("[data-inline-ai-accept]")!.click();
        await flushPromises();
        expect(document.querySelector("[data-inline-ai-undo]")).not.toBeNull();
        expect(dock()).toBeNull();
        document.querySelector<HTMLButtonElement>('[data-inline-ai-undo] button[aria-label="关闭提示"]')!.click();
        await flushPromises();
        expect(dock()).not.toBeNull();
    });

    it("只读文档、纯手搓、浮在字旁改写时不显示松烟墨底条", async () => {
        const {editor, wrapper} = harness("雨停了。\n");
        const dock = () => document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]");
        expect(dock()).not.toBeNull();
        // 选中字按 Ctrl+J：浮在字旁，底条隐藏
        select(editor, "雨停了。");
        await pressJ(editor);
        expect(document.querySelector('[data-markdown-float][data-side="below"], [data-markdown-float][data-side="above"]')).not.toBeNull();
        expect(dock()).toBeNull();
        key(input(), {key: "Escape"});
        await flushPromises();
        expect(dock()).not.toBeNull();
        // 只读不显示
        await wrapper.setProps({readonly: true});
        await flushPromises();
        expect(dock()).toBeNull();
        // 纯手搓不显示
        const manual = harness("雨停了。\n", {assist: "manual"});
        await flushPromises();
        expect(manual.wrapper.find("[data-inline-ai-dock]").exists()).toBe(false);
    });
});

describe("先标后改（输出 16）", () => {
    it("有三条未处理批注时拉手显示条数；点开看到各处与意见，可去掉一处，发送时短批注自动带整句与 focus；收下同一步标已处理、退回留着、一次撤销全回", async () => {
        const source = [
            `雨停了。星瑾轻哼一声叫了声“<comment body="她只叫哥哥">老哥</comment>”，转身进了屋。门关上了。`,
            `他<comment body="补个动作">看了一眼表</comment>，没有说话。`,
            `桌上的<comment body="太直白">蛋糕已经塌了</comment>。`,
        ].join("\n\n") + "\n";
        const {editor, generations, file} = harness(source);
        await flushPromises();
        const handle = () => document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]");
        expect(document.querySelector("[data-inline-ai-dock-count]")?.textContent?.trim()).toContain("3");

        // 没选字点拉手：载入全部 3 条批注，展示引文与各自意见
        handle()!.click();
        await flushPromises();
        const rows = () => [...document.querySelectorAll<HTMLElement>("[data-inline-ai-place]")];
        expect(rows()).toHaveLength(3);
        expect(rows()[0]!.textContent).toContain("老哥");
        expect(notes()).toEqual(["她只叫哥哥", "补个动作", "太直白"]);

        // 去掉其中一处后仍保留其余两处，且不删文档里的批注
        rows()[2]!.querySelector<HTMLButtonElement>("[data-inline-ai-place-drop]")!.click();
        await flushPromises();
        expect(rows()).toHaveLength(2);
        expect(listComments(editor.state.doc)).toHaveLength(3);

        // 重开载入全部 3 条，写一句管所有处的话后一起改
        await click("[data-inline-ai-collapse]");
        handle()!.click();
        await flushPromises();
        expect(rows()).toHaveLength(3);
        await write(input(), "整体语气克制一点");
        document.querySelector<HTMLButtonElement>("[data-inline-ai-submit]")!.click();
        await flushPromises();

        // 核对发给模型的内容：第 1 处只标了两字“老哥”，发出去带上了整句 + focus="老哥" + 各自意见 + 总体要求
        expect(generations).toHaveLength(1);
        const req = generations[0]!.request;
        expect(req.instruction).toBe("整体语气克制一点");
        expect(req.places).toHaveLength(3);
        expect(req.places[0]).toMatchObject({
            selection: "星瑾轻哼一声叫了声“老哥”，转身进了屋。",
            focus: "老哥",
            note: "她只叫哥哥",
        });
        expect(req.places[1]).toMatchObject({
            selection: "他看了一眼表，没有说话。",
            focus: "看了一眼表",
            note: "补个动作",
        });
        expect(req.places[2]).toMatchObject({
            selection: "桌上的蛋糕已经塌了。",
            focus: "蛋糕已经塌了",
            note: "太直白",
        });

        generations[0]!.finish({
            outcome: "text",
            texts: [
                {text: "星瑾轻哼一声叫了声“哥哥”，转身进了屋。", cut: false},
                {text: "他抬腕看了一眼表，没有说话。", cut: false},
                {text: "桌上的蛋糕边缘已经发软。", cut: false},
            ],
        });
        await flushPromises();

        // 退回第 2 处，一起收下第 1 与第 3 处（收两退一）
        await goTo("2");
        document.querySelector<HTMLButtonElement>("[data-inline-ai-reject]")!.click();
        await flushPromises();
        expect(numbers()).toEqual(["1", "3"]);
        await clickBatch("全部收下");

        // 收下的两处批注已标 done="true"，退回的第 2 处批注留着，未处理条数变成 1
        expect(listComments(editor.state.doc).map((info) => info.body)).toEqual(["补个动作"]);
        const saved = file();
        expect(saved).toContain(`<comment body="她只叫哥哥" done="true">哥哥</comment>`);
        expect(saved).toContain(`<comment body="补个动作">看了一眼表</comment>`);
        expect(saved).toContain(`桌上的<comment body="太直白" done="true">蛋糕边缘已经发软</comment>。`);
        expect(editor.getText()).toContain("桌上的蛋糕边缘已经发软。");

        // 一次 Ctrl+Z：两处正文和两条批注的已处理状态一起退回原样
        editor.commands.undo();
        await flushPromises();
        expect(listComments(editor.state.doc).map((info) => info.body)).toEqual(["她只叫哥哥", "补个动作", "太直白"]);
        expect(file()).toBe(source);
    });

    it("十一条批注时先载入前十条并明示剩余一条，收下前十条后拉手显示剩余一条可继续改", async () => {
        const lines = Array.from({length: 11}, (_, i) => `第${String(i + 1)}段里的<comment body="意见${String(i + 1)}">词${String(i + 1)}</comment>结束。`).join("\n\n") + "\n";
        const {editor, generations} = harness(lines);
        await flushPromises();
        expect(document.querySelector("[data-inline-ai-dock-count]")?.textContent?.trim()).toContain("11");

        document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]")!.click();
        await flushPromises();
        expect(document.querySelectorAll("[data-inline-ai-place]")).toHaveLength(10);
        expect(document.querySelector("[data-inline-ai-overflow]")?.textContent).toContain("10");
        expect(document.querySelector("[data-inline-ai-overflow]")?.textContent).toContain("1");

        // 改完并全部收下前 10 条
        document.querySelector<HTMLButtonElement>("[data-inline-ai-submit]")!.click();
        await flushPromises();
        generations[0]!.finish({
            outcome: "text",
            texts: Array.from({length: 10}, (_, i) => ({text: `第${String(i + 1)}段里的新${String(i + 1)}结束。`, cut: false})),
        });
        await flushPromises();
        await clickBatch("全部收下");

        // 关掉撤回条后，拉手上清晰显示剩余的 1 条批注（第 11 条），再点就能改它
        document.querySelector<HTMLButtonElement>('[data-inline-ai-undo] button[aria-label="关闭提示"]')!.click();
        await flushPromises();
        expect(listComments(editor.state.doc).map((info) => info.body)).toEqual(["意见11"]);
        expect(document.querySelector("[data-inline-ai-dock-count]")?.textContent?.trim()).toContain("1");
        document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]")!.click();
        await flushPromises();
        expect(document.querySelectorAll("[data-inline-ai-place]")).toHaveLength(1);
        expect(notes()).toEqual(["意见11"]);
        expect(document.querySelector("[data-inline-ai-overflow]")).toBeNull();
    });

    it("同句两条未处理批注扩句以相邻批注为硬边界（单条按批注改写同用），收下不吞掉也不缩水另一条", async () => {
        const source = `他<comment body="改动作">伸手</comment>拿起<comment body="换物件">木杯</comment>喝了一口。\n`;
        const {editor, generations, file} = harness(source);
        await flushPromises();

        // 单条“按批注改写”：按住 Ctrl 悬停在第一条批注上打开批注卡片，再点“按批注改写”
        const firstComment = editor.view.dom.querySelector("comment");
        if (firstComment === null) throw new Error("没有批注元素");
        firstComment.dispatchEvent(new MouseEvent("pointermove", {bubbles: true, ctrlKey: true, clientX: 5, clientY: 5}));
        await waitUntil("出现按批注改写", () => document.querySelector("[data-markdown-comment-rewrite]") !== null);
        document.querySelector<HTMLButtonElement>("[data-markdown-comment-rewrite]")!.click();
        await flushPromises();
        document.querySelector<HTMLButtonElement>("[data-inline-ai-submit]")!.click();
        await flushPromises();

        // 扩句止步于第二条批注“木杯”之前，不吞并第二条批注
        expect(generations[0]!.request.places[0]!.selection).not.toContain("木杯");
        expect(generations[0]!.request.places[0]!.focus).toBe("伸手");

        generations[0]!.finish(written(generations[0]!.request.places[0]!.selection.replace("伸手", "慢慢抬手")));
        await flushPromises();
        document.querySelector<HTMLButtonElement>("[data-inline-ai-accept]")!.click();
        await flushPromises();

        // 第二条未处理批注完好无损（原文与意见都没动）
        const left = listComments(editor.state.doc);
        expect(left).toHaveLength(1);
        expect(left[0]!.body).toBe("换物件");
        expect(left[0]!.quote).toBe("木杯");
        expect(file()).toContain(`<comment body="换物件">木杯</comment>`);

        // 一次撤回回到逐字节原样
        editor.commands.undo();
        await flushPromises();
        expect(file()).toBe(source);
    });

    it("重叠批注不到 10 条时不误报“最多 10 处”，单独说明顺延原因", async () => {
        const source = `他看着<comment body="整句紧一点">门外的<comment body="换个词">细雨</comment>发呆</comment>。\n`;
        harness(source);
        await flushPromises();

        document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]")!.click();
        await flushPromises();
        expect(document.querySelectorAll("[data-inline-ai-place]")).toHaveLength(1);
        expect(document.querySelector("[data-inline-ai-overflow]")).toBeNull();
        const notice = document.querySelector("[data-inline-ai-overlap]")?.textContent ?? "";
        expect(notice).toContain("重叠");
        expect(notice).not.toContain("10");
    });

    it("有批注时点拉手也能一键切到“接着写”，写了一半的话带过去，也能切回批注清单", async () => {
        const source = `雨停了。<comment body="换个说法">老哥</comment>推开了门。\n`;
        harness(source);
        await flushPromises();

        document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]")!.click();
        await flushPromises();
        expect(document.querySelectorAll("[data-inline-ai-place]")).toHaveLength(1);
        await write(input(), "接着往下写两句");
        document.querySelector<HTMLButtonElement>("[data-inline-ai-switch-continue]")!.click();
        await flushPromises();
        expect(document.querySelector("[data-inline-ai-places]")).toBeNull();
        expect(valueOf(input())).toBe("接着往下写两句");
        expect(document.querySelector("[data-inline-ai-switch-comments]")?.textContent).toContain("1");

        document.querySelector<HTMLButtonElement>("[data-inline-ai-switch-comments]")!.click();
        await flushPromises();
        expect(document.querySelectorAll("[data-inline-ai-place]")).toHaveLength(1);
        expect(valueOf(input())).toBe("接着往下写两句");
    });

    it("生成中在别处删掉一条批注时，那一处立刻从清单与草稿里移出，其余照常改完收下", async () => {
        const source = `第一段里的<comment body="改一">旧词</comment>。\n\n第二段里的<comment body="改二">另一词</comment>。\n`;
        const {editor, generations} = harness(source);
        await flushPromises();

        document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]")!.click();
        await flushPromises();
        document.querySelector<HTMLButtonElement>("[data-inline-ai-submit]")!.click();
        await flushPromises();
        expect(numbers()).toEqual(["1", "2"]);

        // 生成途中在别处删掉第一条批注
        const first = listComments(editor.state.doc)[0]!;
        removeComment(editor, refOf(first));
        await flushPromises();
        expect(numbers()).toEqual(["2"]);
        expect(document.querySelector("[data-inline-ai-lost]")).not.toBeNull();

        generations[0]!.finish({
            outcome: "text",
            texts: [
                {text: "第一段里的新词。", cut: false},
                {text: "第二段里的新另一词。", cut: false},
            ],
        });
        await flushPromises();
        document.querySelector<HTMLButtonElement>("[data-inline-ai-accept]")!.click();
        await flushPromises();
        expect(body(editor)).toContain("第一段里的旧词。");
        expect(body(editor)).toContain("第二段里的新另一词。");
    });

    it("“再说一句，接着改”带上各处自己的批注意见；只改了同句别处、没改动批注标出的字时不标已处理", async () => {
        const source = `星瑾站在门口迟疑片刻，这才轻声叫了声“<comment body="她只叫哥哥">老哥</comment>”，转身进了屋。\n`;
        const {editor, generations} = harness(source);
        await flushPromises();

        document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]")!.click();
        await flushPromises();
        document.querySelector<HTMLButtonElement>("[data-inline-ai-submit]")!.click();
        await flushPromises();
        generations[0]!.finish(written("星瑾站在门口停了一步，这才轻声叫了声“哥哥”，转身进了屋。"));
        await flushPromises();

        // 再说一句接着改：请求仍带着该处的 note 和 focus
        await write(refine(), "再利落些");
        key(refine(), {key: "Enter"});
        await flushPromises();
        expect(generations).toHaveLength(2);
        expect(generations[1]!.request).toMatchObject({refine: true, instruction: "再利落些"});
        expect(generations[1]!.request.places[0]).toMatchObject({note: "她只叫哥哥", focus: "老哥"});

        generations[1]!.finish(written("星瑾站在门口停了一步，这才轻声叫了声“老哥”，转身进了屋。"));
        await flushPromises();

        // 这一版只改了同句前半段（迟疑片刻 -> 停了一步），批注标的“老哥”一字未改：收下后批注保持未处理
        document.querySelector<HTMLButtonElement>("[data-inline-ai-accept]")!.click();
        await flushPromises();

        expect(body(editor)).toContain("星瑾站在门口停了一步，这才轻声叫了声“老哥”");
        expect(listComments(editor.state.doc).map((info) => info.body)).toEqual(["她只叫哥哥"]);
        expect(document.querySelector("[data-inline-ai-undo]")?.textContent).toContain("还有 1 条没改到标出的字，留着");
    });

    it("收下前 Markdown 试写失败时拦下不收，正文不动、草稿留着并给出明确提示", async () => {
        const source = `他掏钱。\n`;
        let allowWrite = true;
        const {editor, generations} = harness(source, {validateMarkdown: () => allowWrite});
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("他慌忙掏钱。"));
        await flushPromises();

        allowWrite = false;
        await click("[data-inline-ai-accept]");
        expect(body(editor)).toBe("他掏钱。");
        expect(document.querySelector("[data-inline-ai-review]")).not.toBeNull();
        expect(document.querySelector("[data-inline-ai-accept-blocked]")?.textContent).toContain("Markdown");

        // 放行后仍可正常收下
        allowWrite = true;
        await click("[data-inline-ai-accept]");
        expect(body(editor)).toBe("他慌忙掏钱。");
    });

    it("打开停底批注清单并触发位置重算时不会进入 watch/follow 死循环，且给稿面垫高底缘（5 秒时限）", async () => {
        const source = `第一段里的<comment body="改一">旧词</comment>。\n\n第二段里的<comment body="改二">另一词</comment>。\n`;
        const {editor} = harness(source);
        const scroller = document.querySelector<HTMLElement>("body > div")!;
        let scrollCalls = 0;
        // 位置重算一帧一次：成了循环时几帧里就看得出来。
        const frames = async (): Promise<void> => {
            for (let frame = 0; frame < 5; frame += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
        };
        Object.defineProperties(scroller, {
            clientWidth: {value: 480, configurable: true},
            clientHeight: {value: 600, configurable: true},
            scrollHeight: {value: 1200, configurable: true},
            scrollTo: {
                value: ({top}: ScrollToOptions) => {
                    scrollCalls += 1;
                    if (typeof top === "number") scroller.scrollTop = Math.max(0, Math.min(top, 600));
                },
                configurable: true,
            },
        });
        await flushPromises();

        // 打开底边拉手载入批注并切换选中处：若 watch 返回新数组会导致 dockBox -> follow -> place -> dock 无限循环
        document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]")!.click();
        await flushPromises();
        await frames();
        await flushPromises();

        const rows = document.querySelectorAll<HTMLButtonElement>("[data-inline-ai-place] button");
        expect(rows.length).toBeGreaterThanOrEqual(2);
        rows[1]!.click();
        await flushPromises();
        await frames();
        await flushPromises();

        // 微任务与定时器均正常收敛，没有发生失控滚动风暴，且可干净收起并撤销底缘垫高
        expect(scrollCalls).toBeLessThan(20);
        await click("[data-inline-ai-collapse]");
        expect(scroller.style.getPropertyValue("--markdown-dock-tail")).toBe("");
        expect(editor.state.doc.textContent).toContain("旧词");
    }, 5_000);

    describe("块批注跟踪与外部删除提示", () => {
        const BLOCK_SOURCE = [
            "章首这一段没有批注。",
            "",
            '第二段里有<comment body="换个词">旧词</comment>结束。',
            "",
            '<comment body="整段收紧">',
            "",
            "块批注里的这一段话有点拖沓。",
            "",
            "</comment>",
            "",
        ].join("\n");

        it("生成中在章首打字：块批注不消失，生成完照常收下；真删掉块批注时退出清单并走作废可找回提示", async () => {
            const {editor, generations, file} = harness(BLOCK_SOURCE);
            await flushPromises();
            document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]")!.click();
            await flushPromises();
            expect(numbers()).toHaveLength(2);

            document.querySelector<HTMLButtonElement>("[data-inline-ai-submit]")!.click();
            await flushPromises();
            // 生成中在章首打字：块批注位置顺移，但不应被误判成已删除
            editor.view.dispatch(editor.state.tr.insertText("新", 1));
            await flushPromises();
            expect(numbers()).toHaveLength(2);
            expect(document.querySelector("[data-inline-ai-lost]")).toBeNull();

            // 生成途中已有半截稿，此时真把块批注删掉：退出清单并弹出作废可找回提示，不静默
            generations[0]!.text("块批注里的这一段改紧凑了。", 1);
            await flushPromises();
            const blockComment = listComments(editor.state.doc).find((info) => info.block)!;
            removeComment(editor, refOf(blockComment));
            await flushPromises();
            expect(numbers()).toHaveLength(1);
            expect(document.querySelector("[data-inline-ai-lost]")).not.toBeNull();
            expect(file()).not.toContain('<comment body="整段收紧">');
        });

        it("待收时在章首打字：块批注与已生成改稿不消失，照常收下并标已处理；真删掉时弹出作废可找回提示", async () => {
            const {editor, generations, file} = harness(BLOCK_SOURCE);
            await flushPromises();
            document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]")!.click();
            await flushPromises();
            document.querySelector<HTMLButtonElement>("[data-inline-ai-submit]")!.click();
            await flushPromises();
            generations[0]!.finish({
                outcome: "text",
                texts: [
                    {text: "第二段里的新词结束。", cut: false},
                    {text: "块批注里的这段话干脆利落。", cut: false},
                ],
            });
            await flushPromises();

            // 待收时在章首打字：块批注与改稿都在
            editor.view.dispatch(editor.state.tr.insertText("先写一字", 1));
            await flushPromises();
            expect(numbers()).toHaveLength(2);
            expect(document.querySelector("[data-inline-ai-lost]")).toBeNull();

            // 全部收下：两处改稿都落盘且块批注标 done="true"
            await clickBatch("全部收下");
            expect(body(editor)).toContain("块批注里的这段话干脆利落。");
            expect(listComments(editor.state.doc)).toHaveLength(0);
            expect(file()).toContain('body="整段收紧" done="true"');

            // 待收时真把块批注删掉：退出清单并走作废可找回提示，已生成的改稿可复制
            const second = harness(BLOCK_SOURCE);
            await flushPromises();
            second.wrapper.find<HTMLButtonElement>("[data-inline-ai-dock]").element.click();
            await flushPromises();
            second.wrapper.find<HTMLButtonElement>("[data-inline-ai-submit]").element.click();
            await flushPromises();
            second.generations[0]!.finish({
                outcome: "text",
                texts: [
                    {text: "第二段里的新词结束。", cut: false},
                    {text: "块批注里的这段话干脆利落。", cut: false},
                ],
            });
            await flushPromises();
            const block = listComments(second.editor.state.doc).find((info) => info.block)!;
            removeComment(second.editor, refOf(block));
            await flushPromises();
            expect(second.editor.view.dom.querySelectorAll(".nb-inline-draft-number")).toHaveLength(1);
            expect(second.wrapper.find("[data-inline-ai-lost]").exists()).toBe(true);
            expect(second.wrapper.find("[data-inline-ai-lost-copy]").exists()).toBe(true);
        });

        it("已收下前面一处后再打字：后面那处块批注不消失，仍可正常收下", async () => {
            const {editor, generations, file} = harness(BLOCK_SOURCE);
            await flushPromises();
            document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]")!.click();
            await flushPromises();
            document.querySelector<HTMLButtonElement>("[data-inline-ai-submit]")!.click();
            await flushPromises();
            generations[0]!.finish({
                outcome: "text",
                texts: [
                    {text: "第二段里换成了更长的一段新词结束。", cut: false},
                    {text: "块批注里的这段话干脆利落。", cut: false},
                ],
            });
            await flushPromises();

            // 先收下第 1 处（行内批注，字数变化导致后面块批注位置偏移）
            document.querySelector<HTMLButtonElement>("[data-inline-ai-accept]")!.click();
            await flushPromises();
            expect(numbers()).toHaveLength(1);

            // 再在章首打字：第 2 处块批注不能消失
            editor.view.dispatch(editor.state.tr.insertText("再打两字", 1));
            await flushPromises();
            expect(numbers()).toHaveLength(1);
            expect(document.querySelector("[data-inline-ai-review]")).not.toBeNull();

            // 继续收下第 2 处块批注
            document.querySelector<HTMLButtonElement>("[data-inline-ai-accept]")!.click();
            await flushPromises();
            expect(body(editor)).toContain("块批注里的这段话干脆利落。");
            expect(file()).toContain('body="整段收紧" done="true"');
        });

        it("分屏另一栏在章首打字同步过来（codec.reload）：块批注与改稿都在，不消失且可收下", async () => {
            const {editor, generations, file} = harness(BLOCK_SOURCE);
            await flushPromises();
            document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]")!.click();
            await flushPromises();
            document.querySelector<HTMLButtonElement>("[data-inline-ai-submit]")!.click();
            await flushPromises();
            generations[0]!.finish({
                outcome: "text",
                texts: [
                    {text: "第二段里的新词结束。", cut: false},
                    {text: "块批注里的这段话干脆利落。", cut: false},
                ],
            });
            await flushPromises();

            // 模拟分屏另一栏在章首改了字并经 codec.reload 同步进本编辑器
            const codec = codecFor(editor.schema, language);
            const tr = editor.state.tr;
            codec.reload(tr, BLOCK_SOURCE.replace("章首这一段没有批注。", "另一栏在章首加了几个字。"));
            editor.view.dispatch(tr.setMeta("addToHistory", false));
            await flushPromises();

            expect(numbers()).toHaveLength(2);
            expect(document.querySelector("[data-inline-ai-lost]")).toBeNull();
            await clickBatch("全部收下");
            expect(body(editor)).toContain("块批注里的这段话干脆利落。");
            expect(file()).toContain('body="整段收紧" done="true"');
        });

        it("换章回来后在章首打字：块批注与改稿都在，不消失且可收下", async () => {
            const {editor, generations, leave, back, file} = harness(BLOCK_SOURCE);
            await flushPromises();
            document.querySelector<HTMLButtonElement>("[data-inline-ai-dock]")!.click();
            await flushPromises();
            document.querySelector<HTMLButtonElement>("[data-inline-ai-submit]")!.click();
            await flushPromises();
            generations[0]!.finish({
                outcome: "text",
                texts: [
                    {text: "第二段里的新词结束。", cut: false},
                    {text: "块批注里的这段话干脆利落。", cut: false},
                ],
            });
            await flushPromises();

            await leave();
            // 模拟换章回来（包含从磁盘 Markdown 重读的场景）
            await back("a", BLOCK_SOURCE);
            expect(numbers()).toHaveLength(2);

            editor.view.dispatch(editor.state.tr.insertText("回来后再打字", 1));
            await flushPromises();
            expect(numbers()).toHaveLength(2);
            expect(document.querySelector("[data-inline-ai-lost]")).toBeNull();

            await clickBatch("全部收下");
            expect(body(editor)).toContain("块批注里的这段话干脆利落。");
            expect(file()).toContain('body="整段收紧" done="true"');
        });
    });
});

describe("同一场对话", () => {
    const THREE = "雨停了，**谁**也没动。\n\n他掏钱，手在抖。\n\n门关上了，灯灭了。\n";
    const quotes = (): string[] => texts('[data-inline-ai-place][data-state="cited"] .markdown-ai-box__place-quote');
    const ensureQueueOpen = async (): Promise<void> => {
        if (document.querySelector("[data-inline-ai-queue]") !== null) return;
        const toggle = document.querySelector<HTMLButtonElement>("[data-inline-ai-drawer-queue]");
        if (toggle !== null) {
            toggle.click();
            await flushPromises();
        }
    };
    const queued = async (): Promise<string[]> => {
        await ensureQueueOpen();
        return [...document.querySelectorAll("[data-inline-ai-queue] li[data-queued]")].map((row) => `${row.querySelector(".acv-queued__tag-label")!.textContent!}：${row.querySelector(".acv-queued__text")!.textContent!}`);
    };
    const line = (): HTMLElement => find("[data-inline-ai-line] .ProseMirror");
    const cite = async (editor: Editor, ...places: readonly string[]): Promise<void> => {
        for (const text of places) {
            editor.view.focus();
            select(editor, text);
            await pressJ(editor);
        }
    };
    const say = async (text: string, init: KeyboardEventInit = {}): Promise<void> => {
        await write(line(), text);
        key(line(), {key: "Enter", ...init});
        await flushPromises();
    };
    const all = (...items: ReadonlyArray<string | null>): ScriptedResult => ({outcome: "text", texts: items.map((text) => (text === null ? null : {text, cut: false}))});

    it("正在写时回车是补充说明：跟着正在写的几处，写完这一版接着改；原文不重发", async () => {
        const {editor, generations, talks, file} = harness(THREE);
        await cite(editor, "雨停了，", "他掏钱，");
        await say("更笨");
        await say("别加道具");
        expect(talks.deliveries).toEqual(["prompt", "steer"]);
        expect(await queued()).toEqual(["补充说明：¹ ² 别加道具"]);
        expect([generations.length, valueOf(line())]).toEqual([1, ""]);
        generations[0]!.finish(all("雨刚停，", "他慌忙掏钱，"));
        await flushPromises();
        expect(generations[1]!.request).toMatchObject({instruction: "别加道具", places: [{again: true, selection: "", before: ""}, {again: true, selection: "", before: ""}]});
        expect(generations[1]!.request.places.map((place) => place.key)).toEqual(generations[0]!.request.places.map((place) => place.key));
        expect(await queued()).toEqual([]);
        generations[1]!.finish(all("雨歇了，", "他掏出钱，"));
        await flushPromises();
        expect(texts("[data-inline-ai-version]")).toEqual(["2/2"]);
        await clickBatch("全部收下");
        expect(file()).toBe("雨歇了，**谁**也没动。\n\n他掏出钱，手在抖。\n\n门关上了，灯灭了。\n");
    });

    it("正在写时另引用一处、Ctrl+回车是稍后发送：几句话各管各的几处，写回各自的位置", async () => {
        const {editor, generations, talks, file} = harness(THREE);
        await cite(editor, "他掏钱，");
        await say("更笨");
        await cite(editor, "灯灭了。", "雨停了，");
        expect(quotes()).toEqual(["雨停了，", "灯灭了。"]);
        await say("收短", {ctrlKey: true});
        expect(talks.deliveries).toEqual(["prompt", "followup"]);
        expect(await queued()).toEqual(["稍后发送：² ³ 收短"]);
        generations[0]!.finish(all("他慌忙掏钱，"));
        await flushPromises();
        expect(generations[1]!.request.places.map(({selection}) => selection)).toEqual(["雨停了，", "灯灭了。"]);
        // 前一句的稿还等着收，后一句照写。
        expect(added(editor)).toEqual(["慌忙"]);
        generations[1]!.finish(all("雨停，", "灯灭。"));
        await flushPromises();
        await clickBatch("全部收下");
        expect(file()).toBe("雨停，**谁**也没动。\n\n他慌忙掏钱，手在抖。\n\n门关上了，灯灭。\n");
    });

    it("排着的能取出来改：话与引用的几处都回到框里，改完再发；框里已经写了一半的话不丢", async () => {
        const {editor, generations} = harness(THREE);
        await cite(editor, "他掏钱，");
        await say("更笨");
        await cite(editor, "灯灭了。");
        await say("收短", {ctrlKey: true});
        await write(line(), "还没写完");
        await ensureQueueOpen();
        await click("[data-queued-edit]");
        expect(await queued()).toEqual([]);
        expect(quotes()).toEqual(["灯灭了。"]);
        expect(valueOf(line())).toContain("收短");
        expect(valueOf(line())).toContain("还没写完");
        await say("收短一半", {ctrlKey: true});
        generations[0]!.finish(all("他慌忙掏钱，"));
        await flushPromises();
        expect(generations[1]!.request).toMatchObject({instruction: "收短一半", places: [{selection: "灯灭了。"}]});
    });

    it("排着的能删：它引用的几处一起放开，别的照旧", async () => {
        const {editor, generations} = harness(THREE);
        await cite(editor, "他掏钱，");
        await say("更笨");
        await cite(editor, "灯灭了。");
        await say("收短", {ctrlKey: true});
        await ensureQueueOpen();
        await click("[data-queued-remove]");
        expect([await queued(), numbers()]).toEqual([[], ["1"]]);
        expect(document.querySelector("[data-inline-ai-lost]")).toBeNull();
        generations[0]!.finish(all("他慌忙掏钱，"));
        await flushPromises();
        expect(generations).toHaveLength(1);
        expect(added(editor)).toEqual(["慌忙"]);
    });

    it("停下以后排着的留着，点继续才接着写", async () => {
        const {editor, generations} = harness(THREE);
        await cite(editor, "他掏钱，");
        await say("更笨");
        await cite(editor, "灯灭了。");
        await say("收短", {ctrlKey: true});
        await click("[data-inline-ai-stop]");
        expect(generations).toHaveLength(1);
        expect(valueOf(line())).toBe("更笨");
        expect(await queued()).toEqual(["稍后发送：² 收短"]);
        await ensureQueueOpen();
        expect(find("[data-queued-head]").textContent).toContain("已暂停");
        await click("[data-queued-continue]");
        expect(generations[1]!.request).toMatchObject({instruction: "收短", places: [{selection: "灯灭了。"}]});
        // 停下的那一处没丢：它和那句话还在框里。
        expect(valueOf(line())).toBe("更笨");
    });

    it.each(["点继续，补充的那一句带着原文去", "删掉它，那几处和前一句话都还在"])("补充说明排着时停下：那几处留在框里；%s", async (then) => {
        const {editor, generations} = harness(THREE);
        await cite(editor, "他掏钱，");
        await say("更笨");
        await say("别加道具");
        await click("[data-inline-ai-stop]");
        expect(await queued()).toEqual(["补充说明：¹ 别加道具"]);
        expect(valueOf(line())).toBe("更笨");
        if (then.startsWith("点继续")) {
            await click("[data-queued-continue]");
            expect(generations[1]!.request.places).toMatchObject([{selection: "他掏钱，", before: expect.stringContaining("雨停了")}]);
            expect(generations[1]!.request.places[0]!.again).toBeUndefined();
            generations[1]!.finish(all("他慌忙掏钱，"));
            await flushPromises();
            expect(added(editor)).toEqual(["慌忙"]);
        } else {
            await ensureQueueOpen();
        await click("[data-queued-remove]");
            expect(valueOf(line())).toBe("更笨");
            key(line(), {key: "Enter"});
            await flushPromises();
            expect(generations[1]!.request).toMatchObject({instruction: "更笨", places: [{selection: "他掏钱，"}]});
        }
    });

    it("对正在写的那几处稍后发送：到了下一轮才答，原文一起带上", async () => {
        const {editor, generations} = harness(THREE);
        await cite(editor, "他掏钱，");
        await say("更笨");
        await say("再短一点", {ctrlKey: true});
        generations[0]!.finish(all("他慌忙掏钱，"));
        await flushPromises();
        expect(generations[1]!.request.places).toMatchObject([{again: true, selection: "他掏钱，"}]);
    });

    it("排着的话说的字被删了：说出来是哪一处；一句话管的几处都没了，话放回框里", async () => {
        const {editor, generations} = harness(THREE);
        await cite(editor, "他掏钱，");
        await say("更笨");
        await cite(editor, "雨停了，", "灯灭了。");
        await say("收短", {ctrlKey: true});
        const erase = async (text: string): Promise<void> => {
            select(editor, text);
            editor.view.dispatch(editor.state.tr.deleteSelection().setMeta("addToHistory", false));
            await flushPromises();
        };
        await erase("灯灭了。");
        expect(find("[data-inline-ai-lost]").textContent).toContain("第 3 处");
        expect(await queued()).toEqual(["稍后发送：² 收短"]);
        await erase("雨停了，");
        expect(await queued()).toEqual([]);
        expect(valueOf(line())).toBe("收短");
        generations[0]!.finish(all("他慌忙掏钱，"));
        await flushPromises();
        expect(generations).toHaveLength(1);
        expect(added(editor)).toEqual(["慌忙"]);
    });

    it("两个窗口同开：各画各说的那几处；别的窗口排的话看得到、不能在这里取出来", async () => {
        const talks = memoryTalk();
        const one = harness(THREE, {talks, window: "window-a"});
        await cite(one.editor, "他掏钱，");
        await say("更笨");
        // 两个标签页各有各的会话存储。
        sessionStorage.clear();
        const two = harness(THREE, {talks, window: "window-b"});
        two.editor.view.focus();
        select(two.editor, "灯灭了。");
        await pressJ(two.editor);
        const box = two.wrapper.get<HTMLElement>("[data-inline-ai-line] .ProseMirror").element;
        await write(box, "收短");
        key(box, {key: "Enter", ctrlKey: true});
        await flushPromises();
        await one.wrapper.get("[data-inline-ai-drawer-queue]").trigger("click");
        await two.wrapper.get("[data-inline-ai-drawer-queue]").trigger("click");
        await flushPromises();
        expect(one.wrapper.findAll("[data-inline-ai-queue] li[data-queued]")).toHaveLength(1);
        expect(one.wrapper.find("[data-queued-edit]").exists()).toBe(false);
        expect(two.wrapper.find("[data-queued-edit]").exists()).toBe(true);
        talks.generations[0]!.finish(all("他慌忙掏钱，"));
        await flushPromises();
        talks.generations[1]!.finish(all("灯灭。"));
        await flushPromises();
        expect([added(one.editor), added(two.editor)]).toEqual([["慌忙"], []]);
        expect(two.editor.view.dom.querySelectorAll("del")).toHaveLength(1);
    });

    it("刷新页面：等着收的稿、正在写的、排着的都接得回来", async () => {
        const talks = memoryTalk();
        const before = harness(THREE, {talks});
        await cite(before.editor, "雨停了，");
        await say("更短");
        talks.generations[0]!.finish(all("雨停，"));
        await flushPromises();
        await cite(before.editor, "他掏钱，");
        await say("更笨");
        await cite(before.editor, "灯灭了。");
        await say("收短", {ctrlKey: true});
        before.wrapper.unmount();

        const after = harness(THREE, {talks});
        await flushPromises();
        expect([...after.editor.view.dom.querySelectorAll<HTMLElement>(".nb-inline-draft-number")].map((element) => element.dataset.number)).toEqual(["1", "2", "3"]);
        expect(after.editor.view.dom.querySelectorAll("del")).toHaveLength(1);
        talks.generations[1]!.finish(all("他慌忙掏钱，"));
        await flushPromises();
        talks.generations[2]!.finish(all("灯灭。"));
        await flushPromises();
        await clickBatch("全部收下", after.wrapper.element);
        expect(after.file()).toBe("雨停，**谁**也没动。\n\n他慌忙掏钱，手在抖。\n\n门关上了，灯灭。\n");
    });

    it("同一章分屏：说话的那一栏画稿，另一栏打开时不接过去；说话的那一栏关了，再打开才接得上", async () => {
        const talks = memoryTalk();
        const one = harness(THREE, {talks});
        await cite(one.editor, "他掏钱，");
        await say("更笨");
        talks.generations[0]!.finish(all("他慌忙掏钱，"));
        await flushPromises();

        const two = harness(THREE, {talks});
        await flushPromises();
        expect([added(one.editor), added(two.editor)]).toEqual([["慌忙"], []]);
        two.wrapper.unmount();
        one.wrapper.unmount();

        const again = harness(THREE, {talks});
        await flushPromises();
        expect(added(again.editor)).toEqual(["慌忙"]);
    });

    it("停下以后刷新：放回框里的话、几处、排着的补充说明都在，点继续稿画回那几处", async () => {
        const talks = memoryTalk();
        const before = harness(THREE, {talks});
        await cite(before.editor, "他掏钱，");
        await say("更笨");
        await say("别加道具");
        await click("[data-inline-ai-stop]");
        before.wrapper.unmount();

        const after = harness(THREE, {talks});
        await flushPromises();
        expect(valueOf(after.wrapper.get<HTMLElement>("[data-inline-ai-line] .ProseMirror").element)).toBe("更笨");
        expect(after.wrapper.findAll("[data-inline-ai-queue] li[data-queued]")).toHaveLength(1);
        await after.wrapper.get("[data-queued-continue]").trigger("click");
        await flushPromises();
        talks.generations[1]!.finish(all("他慌忙掏钱，"));
        await flushPromises();
        expect(added(after.editor)).toEqual(["慌忙"]);
    });

    it("正文里的批注、注音、加粗与强调不带标记：交给模型的只有字", async () => {
        const {editor, generations} = harness('他**慌忙**<comment body="再慢些">掏钱</comment>，<ruby text="shuí">谁</ruby>也没看*她*。\n\n雨停了。<comment body="别动">灯</comment>灭了。\n');
        await cite(editor, "雨停了。");
        await say("更短");
        const [place] = generations[0]!.request.places;
        expect([place!.before.trim(), place!.selection, generations[0]!.request.after.trim()]).toEqual(["他慌忙掏钱，谁也没看她。", "雨停了。", "灯灭了。"]);
        expect(JSON.stringify(generations[0]!.request)).not.toMatch(/[<*]|别动|再慢些/u);
    });

    it("收了、退了哪几处，跟着下一句告诉模型", async () => {
        const {editor, generations} = harness(THREE);
        await cite(editor, "雨停了，", "他掏钱，");
        await say("更笨");
        generations[0]!.finish(all("雨刚停，", "他慌忙掏钱，"));
        await flushPromises();
        await click("[data-inline-ai-accept]");
        await click("[data-inline-ai-reject]");
        await cite(editor, "灯灭了。");
        await say("收短");
        expect(generations[1]!.request.outcomes).toEqual([{quote: "雨停了，", kept: "all"}, {quote: "他掏钱，", kept: "none"}]);
        generations[1]!.finish(all("灯灭。"));
        await flushPromises();
        await say("再短");
        expect(generations[2]!.request.outcomes).toEqual([]);
    });

    it("每处自己的意见看得到、改得了、去得掉，只管这一句话；回车回到总的那句，不发送", async () => {
        const source = `雨停了，<comment body="换个动作">他掏钱</comment>，手在抖。\n\n<comment body="收短">门关上了</comment>，灯灭了。\n`;
        const {editor, generations} = harness(source);
        await flushPromises();
        await click("[data-inline-ai-dock]");
        const fields = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>("input[data-inline-ai-place-note], textarea[data-inline-ai-place-note]")];
        expect(notes()).toEqual(["换个动作", "收短"]);
        await write(fields()[0]!, "换成摸口袋");
        key(fields()[0]!, {key: "Enter"});
        await flushPromises();
        expect(generations).toEqual([]);
        expect(document.activeElement).toBe(line());
        await write(fields()[1]!, "");
        await say("连起来读");
        expect(generations[0]!.request.places.map(({note}) => note)).toEqual(["换成摸口袋", undefined]);
        expect(listComments(editor.state.doc).map(({body: said}) => said)).toEqual(["换个动作", "收短"]);
    });

    it("输入法组字中的回车不发送、不补充", async () => {
        const {editor, generations, talks} = harness(THREE);
        await cite(editor, "他掏钱，");
        await write(line(), "geng");
        key(line(), {key: "Enter", isComposing: true});
        key(line(), {key: "Enter", keyCode: 229});
        await flushPromises();
        expect(generations).toEqual([]);
        await say("更笨");
        await write(line(), "bie");
        key(line(), {key: "Enter", isComposing: true});
        key(line(), {key: "Enter", ctrlKey: true, isComposing: true});
        await flushPromises();
        expect(talks.deliveries).toEqual(["prompt"]);
    });

    it("前面说过的收着，点开看得到；正在写、有话排着时不能换话题，换了就空了", async () => {
        const {editor, generations} = harness(THREE);
        await click("[data-inline-ai-dock]");
        expect(document.querySelector("[data-inline-ai-drawer-thread]")).toBeNull();
        await cite(editor, "他掏钱，");
        await say("更笨");
        generations[0]!.finish(all("他慌忙掏钱，"));
        await flushPromises();
        await click("[data-inline-ai-accept]");
        await click('[data-inline-ai-undo] button[aria-label="关闭提示"]');
        await click("[data-inline-ai-dock]");
        expect(document.querySelector("[data-inline-ai-thread]")).toBeNull();
        await click("[data-inline-ai-drawer-thread]");
        expect(find("[data-inline-ai-turn]").textContent).toContain("更笨");
        expect(find("[data-inline-ai-turn]").textContent).toContain("他慌忙掏钱，");
        await click("[data-inline-ai-new-session]");
        expect(document.querySelector("[data-inline-ai-thread]")).toBeNull();
        expect(document.querySelector("[data-inline-ai-drawer-thread]")).toBeNull();
    });

    it.each(["停下", "没写成"])("接着写的时候又圈了一句，这一轮%s：两处回到引用里；再发时圈着的原文按改写带上，接着写另成一句，全部收下一个字都不丢", async (how) => {
        const {editor, generations, talk, file} = harness("他掏出一叠钱。\n\n雨停了。\n");
        editor.commands.focus("end");
        await pressJ(editor);
        await say("往下写");
        expect(generations[0]!.request.task).toBe("continue");
        generations[0]!.text("她没");
        await cite(editor, "他掏出一叠钱。");
        // 圈着字时停止键让给发送：停下的是别处（另一栏、另一个窗口）按的。
        if (how === "停下") await talk.stop();
        else generations[0]!.finish({outcome: "failed", reason: "provider"});
        await flushPromises();
        expect([quotes(), valueOf(line())]).toEqual([["他掏出一叠钱。"], "往下写"]);
        await say("冷一点");
        expect(generations[1]!.request).toMatchObject({task: "rewrite", instruction: "冷一点", places: [{selection: "他掏出一叠钱。"}]});
        generations[1]!.finish(all("他转身走了。"));
        await flushPromises();
        expect(generations[2]!.request).toMatchObject({task: "continue", instruction: "冷一点", places: [{selection: "", before: expect.stringContaining("雨停了。")}]});
        generations[2]!.finish(all("风从巷口吹进来。"));
        await flushPromises();
        await clickBatch("全部收下");
        expect(file()).toBe("他转身走了。\n\n雨停了。\n\n风从巷口吹进来。\n");
    });

    it("一句话最多 10 处：写着 10 处时再圈说明上限；停下后 10 处回到引用里，再发还是 10 处", async () => {
        const lines = [..."甲乙丙丁戊己庚辛壬癸子"].map((name) => `${name}${name}走了。`);
        const {editor, generations, talk} = harness(`${lines.join("\n\n")}\n`);
        await cite(editor, ...lines.slice(0, 10));
        await say("都短一点");
        expect(generations[0]!.request.places).toHaveLength(10);
        await cite(editor, lines[10]!);
        expect(find("[data-inline-ai-box] > [role=alert]").textContent).toContain("最多说 10 处");
        expect(quotes()).toEqual([]);
        await talk.stop();
        await flushPromises();
        expect(quotes()).toHaveLength(10);
        await cite(editor, lines[10]!);
        expect(quotes()).toHaveLength(10);
        await say("再短");
        expect(generations.map(({request}) => request.places.length)).toEqual([10, 10]);
    });

    it("排着的话取出来改，引用超过 10 处：引用都留着、发不出去，说明去掉几处；去掉以后照常发", async () => {
        const lines = [..."甲乙丙丁戊己庚辛壬癸子丑寅卯"].map((name) => `${name}${name}走了。`);
        const {editor, generations, talks} = harness(`${lines.join("\n\n")}\n`);
        await cite(editor, ...lines.slice(0, 3));
        await say("短一点");
        // 正在写的 3 处也占数：还能再圈 7 处。
        await cite(editor, ...lines.slice(3, 10));
        await say("冷一点", {ctrlKey: true});
        await cite(editor, ...lines.slice(10, 14));
        await ensureQueueOpen();
        await click("[data-queued-edit]");
        expect(quotes()).toHaveLength(11);
        expect(find("[data-inline-ai-box] > [role=alert]").textContent).toContain("去掉几处再发");
        key(line(), {key: "Enter"});
        await flushPromises();
        expect(talks.deliveries).toEqual(["prompt", "followup"]);
        await click("[data-inline-ai-place-drop]");
        key(line(), {key: "Enter"});
        await flushPromises();
        expect(talks.deliveries).toEqual(["prompt", "followup", "steer"]);
        generations[0]!.finish(all("甲。", "乙。", "丙。"));
        await flushPromises();
        expect(generations[1]!.request.places).toHaveLength(10);
    });

    it("模型不按先后写时停下：已经写完的那一处留着，写到一半的与没写的回到引用里", async () => {
        const {editor, generations} = harness(THREE);
        await cite(editor, "雨停了，", "他掏钱，", "灯灭了。");
        await say("更笨");
        generations[0]!.text("灯全灭了。", 2);
        generations[0]!.text("雨", 0);
        await click("[data-inline-ai-stop]");
        expect(added(editor)).toEqual(["全"]);
        expect([quotes(), valueOf(line())]).toEqual([["雨停了，", "他掏钱，"], "更笨"]);
    });
});

describe("R7 呼吸式 Agent 轻舱新能力", () => {
    const createMockPicker = (options: {readonly needsModel?: boolean} = {}): InlineModelPicker & {readonly usedKeys: string[]; readonly starred: Array<{key: string; starred: boolean}>; readonly setNeedsModel: (value: boolean) => void} => {
        const usedKeys: string[] = [];
        const starred: Array<{key: string; starred: boolean}> = [];
        const needsModel = shallowRef(options.needsModel ?? false);
        const models = shallowRef([
            {key: "anthropic/claude-sonnet-4", label: "Claude Sonnet 4", group: "Anthropic", groupId: "anthropic", supportsImages: false, reasoning: true},
            {key: "openai/gpt-4o-mini", label: "GPT-4o mini", group: "OpenAI", groupId: "openai", supportsImages: false, reasoning: false},
        ]);
        const groups = shallowRef([
            {id: "anthropic", name: "Anthropic"},
            {id: "openai", name: "OpenAI"},
        ]);
        return {
            usedKeys,
            starred,
            setNeedsModel: (value: boolean) => {
                needsModel.value = value;
            },
            models,
            groups,
            handy: shallowRef({starred: [], recent: []}),
            needsModel,
            ready: shallowRef(true),
            roles: shallowRef([]),
            rolesFor: (taskRole) => [{
                key: `role:${taskRole}`,
                name: taskRole === "fast" ? "快速" : "主力",
                axis: "gradient",
                description: taskRole === "fast" ? "快速改写" : "主力写作",
                modelLabel: taskRole === "fast" ? "GPT-4o mini" : "Claude Sonnet 4",
                isDefault: true,
            }],
            resolveFor: ({taskRole, override}) => {
                const key = override.model ?? (taskRole === "fast" ? "openai/gpt-4o-mini" : "anthropic/claude-sonnet-4");
                const supports = key.startsWith("anthropic/");
                return {
                    model: key,
                    role: taskRole,
                    reasoning: supports ? {kind: "levels", off: "none", unset: "medium", verified: true, levels: ["low", "medium", "high"]} : {kind: "none"},
                    effort: override.effort ?? (supports ? "medium" : null),
                    defaultEffort: supports ? "medium" : null,
                    effortSource: supports ? (override.effort ? "session" : "role") : null,
                };
            },
            effortFor: (resolved) => (resolved?.reasoning?.kind === "levels"
                ? {kind: "levels", levels: ["low", "medium", "high"], canOff: false, verified: true, value: resolved.effort, source: resolved.effortSource, follow: {source: "role", name: "主力", value: resolved.defaultEffort}}
                : null),
            effectiveModelName: (key) => models.value.find((m) => m.key === key)?.label ?? key,
            ensure: () => undefined,
            refresh: async () => undefined,
            used: (key) => void usedKeys.push(key),
            star: (key, flag) => void starred.push({key, starred: flag}),
        };
    };

    it("生成中收起为松烟墨底条活态，微型停下按钮可直接中止生成", async () => {
        const {generations} = harness("雨停了。\n\n他掏钱。\n");
        await click("[data-inline-ai-dock]");
        await write(input(), "接着往下写一段");
        await click("[data-inline-ai-submit]");
        expect(generations).toHaveLength(1);
        await click("[data-inline-ai-collapse]");
        const dock = find("[data-inline-ai-dock]");
        expect(dock.getAttribute("data-kind")).toBe("generating");
        expect(document.querySelector("[data-inline-ai-dock-stop]")).not.toBeNull();
        await click("[data-inline-ai-dock-stop]");
        expect(generations[0]!.signal.aborted).toBe(true);
    });

    it("7 种任务类型共用 DropdownMenu：切到对话模式仅在舱内抽屉回复、不修改正文；切到承接发 bridge", async () => {
        const {editor, generations} = harness("雨停了。\n\n他站在门口。\n");
        await click("[data-inline-ai-dock]");
        await openDropdown("[data-inline-ai-task]");
        const labels = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].map((el) => el.textContent?.trim() ?? "");
        expect(labels).toHaveLength(7);
        expect(labels[0]).toContain("对话");
        expect(labels[6]).toContain("承接");
        await clickMenuItem("对话");

        await write(input(), "这一章的伏笔在哪？");
        key(input(), {key: "Enter"});
        await flushPromises();
        expect(generations[0]!.request.task).toBe("chat");
        generations[0]!.reply("雨檐下的停顿呼应了前文的旧伞。");
        generations[0]!.finish({outcome: "text", texts: [], reply: "雨檐下的停顿呼应了前文的旧伞。"});
        await flushPromises();
        await waitUntil("MarkdownDisplay 完成首次渲染", () => (document.querySelector("[data-inline-ai-reply]")?.textContent ?? "").includes("雨檐下的停顿呼应了前文的旧伞。"));
        expect(added(editor)).toEqual([]);
        expect(body(editor)).toBe("雨停了。\n他站在门口。");

        // 切到“承接”任务发送
        await openDropdown("[data-inline-ai-task]");
        await clickMenuItem("承接");
        await write(input(), "补一段自然过渡");
        key(input(), {key: "Enter"});
        await flushPromises();
        expect(generations[1]!.request.task).toBe("bridge");
    });

    it("共用 AgentRoleModelPicker 渲染且无可用模型时展示前置引导卡，可重检与跳转设置", async () => {
        const picker = createMockPicker({needsModel: true});
        const {executed} = harness("雨停了。\n", {picker});
        await click("[data-inline-ai-dock]");
        expect(document.querySelector("[data-inline-ai-nomodel]")).not.toBeNull();
        await click("[data-inline-ai-setup-models]");
        expect(executed).toEqual([{command: "nbook.settings.open", args: {section: "nbook.models.roles", focus: "main", layer: "user"}}]);

        // 模型可用后正常嵌入 AgentRoleModelPicker
        picker.setNeedsModel(false);
        await flushPromises();
        expect(document.querySelector("[data-inline-ai-nomodel]")).toBeNull();
        const slot = find("[data-inline-ai-model-picker]");
        expect(slot.textContent).toContain("Claude Sonnet 4");
    });

    it("严格互斥面板与悬停高亮：进入对照态自动收折对话流、点开 N 轮收起总览且原地展开思考不隐藏说明、悬停进度珠高亮正文", async () => {
        const {editor, generations} = harness("雨停了。\n\n他掏钱。\n");
        select(editor, "雨停了。");
        await pressJ(editor);
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.thinking("先收紧第一句节奏，再补掏钱动作。");
        generations[0]!.finish({
            outcome: "text",
            texts: [{text: "雨刚停。", cut: false}, {text: "他慌忙掏钱。", cut: false}],
            thinking: "先收紧第一句节奏，再补掏钱动作。",
            reply: "已按两处节奏微调完成。",
        });
        await flushPromises();

        // 进入对照态时自动收折对话流，释放稿纸视野
        expect(document.querySelector("[data-inline-ai-thread]")).toBeNull();

        await click("[data-inline-ai-drawer-places]");
        expect(document.querySelector("[data-inline-ai-places]")).not.toBeNull();
        expect(document.querySelector("[data-inline-ai-thread]")).toBeNull();

        // 切到 N 轮对话流：收起总览，同时展示内联思考行与修改说明（原地点开思考不隐藏下方说明）
        await click("[data-inline-ai-drawer-thread]");
        expect(document.querySelector("[data-inline-ai-places]")).toBeNull();
        expect(find("[data-inline-ai-reply]").textContent).toContain("已按两处节奏微调完成");
        await click("[data-inline-ai-thinking-toggle]");
        await flushPromises();
        expect(find("[data-inline-ai-thinking-full]").textContent).toContain("先收紧第一句节奏");
        expect(find("[data-inline-ai-reply]").textContent).toContain("已按两处节奏微调完成");

        // 悬停进度珠高亮正文草稿，移出取消高亮
        const bead2 = find<HTMLButtonElement>('[data-inline-ai-bead="2"]');
        bead2.dispatchEvent(new MouseEvent("mouseenter", {bubbles: true}));
        await flushPromises();
        expect(editor.view.dom.querySelector(".nb-inline-draft-hover")).not.toBeNull();
        bead2.dispatchEvent(new MouseEvent("mouseleave", {bubbles: true}));
        await flushPromises();
        expect(editor.view.dom.querySelector(".nb-inline-draft-hover")).toBeNull();
    });

    it("⤢ 一键放大多行大编辑框：展开后回车换行、Ctrl+Enter 发送；Esc 逐层收口（大框 → 底条）", async () => {
        const {generations} = harness("雨停了。\n");
        await click("[data-inline-ai-dock]");
        await click("[data-inline-ai-expand]");
        expect(find("[data-inline-ai-box]").classList.contains("is-expanded")).toBe(true);
        await write(input(), "第一行要求");
        key(input(), {key: "Enter"});
        await flushPromises();
        expect(generations).toHaveLength(0);

        // Esc 第一层：先收起大编辑框，轻舱仍在
        key(input(), {key: "Escape"});
        await flushPromises();
        expect(find("[data-inline-ai-box]").classList.contains("is-expanded")).toBe(false);
        expect(document.querySelector("[data-inline-ai-dock]")).toBeNull();

        // 再展开并用 Ctrl+Enter 直接发送
        await click("[data-inline-ai-expand]");
        key(input(), {key: "Enter", ctrlKey: true});
        await flushPromises();
        expect(generations).toHaveLength(1);
    });

    it("`@` 文件引用与 `$` 技能经 PromptEditor 解析并在发送前按预算注入请求", async () => {
        const references: MarkdownReferencesHost = {
            bound: true,
            find: async () => [{path: "world/星瑾.md", name: "星瑾.md", title: "星瑾人物卡"}],
            read: async (address) => {
                if (address.includes("星瑾.md")) return "星瑾：妹妹，嘴硬心软。";
                if (address.includes("SKILL.md")) return "保持对话克制，多写细节动作。";
                return null;
            },
            skills: async () => [{id: "skill.polish", name: "细腻润色", description: "强化感官与克制动作", address: "user://skills/polish/SKILL.md"}],
        };
        const {editor, generations} = harness("他掏钱。\n", {references});
        select(editor, "他掏钱。");
        await pressJ(editor);
        await write(input(), "参考 @[星瑾人物卡](/world/星瑾.md) 用 $细腻润色 改这句");
        key(input(), {key: "Enter"});
        await waitUntil("带引用与技能发送", () => generations.length === 1);
        expect(generations[0]!.request.references).toEqual([
            expect.objectContaining({label: "星瑾人物卡", excerpt: "星瑾：妹妹，嘴硬心软。"}),
        ]);
        expect(generations[0]!.request.skills).toEqual([
            expect.objectContaining({id: "skill.polish", name: "细腻润色", instructions: "保持对话克制，多写细节动作。"}),
        ]);
    });

    it("单处选区轻浮条支持「落底」与「存为批注」、空态隐藏无意义下拉与「打开到右栏」、对照态减负", async () => {
        const {editor, generations} = harness("他掏出一叠钱。\n\n后来下雨了。\n", {commands: ["nbook.agent.reference-files"]});
        select(editor, "他掏出一叠钱。");
        await pressJ(editor);
        expect(document.querySelector('[data-markdown-float][data-side="docked"]')).toBeNull();
        // 单处浮条无历史时不显示「换话题」
        expect(document.querySelector("[data-inline-ai-renew]")).toBeNull();
        await write(input(), "这里补个停顿");
        await click("[data-inline-ai-save-comment]");
        expect(listComments(editor.state.doc).map((c) => c.body)).toEqual(["这里补个停顿"]);
        expect(document.querySelector('[data-markdown-float][data-side="docked"]')).not.toBeNull();

        // 切回浮条验证“落底”
        await click("[data-inline-ai-collapse]");
        select(editor, "后来下雨了。");
        await pressJ(editor);
        await click("[data-inline-ai-dock-down]");
        expect(document.querySelector('[data-markdown-float][data-side="docked"]')).not.toBeNull();

        // 空态无历史单会话：显轻盈星辉标识「写作助手」，无无效会话下拉与 +，也无「打开到右栏」
        await click("[data-inline-ai-collapse]");
        editor.commands.setTextSelection(1);
        await click("[data-inline-ai-dock]");
        await click("[data-inline-ai-switch-continue]");
        expect(document.querySelector("[data-inline-ai-promote]")).toBeNull();
        expect(document.querySelector("[data-inline-ai-crest]")?.textContent).toContain("写作助手");
        expect(document.querySelector("[data-inline-ai-session-menu]")).toBeNull();
        expect(document.querySelector("[data-inline-ai-new-session]")).toBeNull();

        // 对照态（≤4 处）：隐去转交搭子钮，不重复摆 < 1/2 >
        await click("[data-inline-ai-collapse]");
        select(editor, "他掏出一叠钱。");
        await pressJ(editor);
        select(editor, "后来下雨了。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish({outcome: "text", texts: [{text: "他慌忙掏出一叠钱。", cut: false}, {text: "后来下起细雨。", cut: false}]});
        await flushPromises();
        expect(document.querySelector("[data-inline-ai-handoff]")).toBeNull();
        expect(document.querySelector("[data-inline-ai-place-pager]")).toBeNull();
    });

    it("P1 回归：抽屉切换/收起清理悬停高亮、收起态正文 Esc 透传不误弹、对话流式收起显生成中带停下钮、missing 拆分按钮类名正确", async () => {
        const {editor, generations} = harness("雨停了。\n\n他掏钱。\n");
        select(editor, "雨停了。");
        await pressJ(editor);
        select(editor, "他掏钱。");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        // 第 1 处漏写（missing）、第 2 处成功：核对 split-caret 类名正确
        generations[0]!.finish({outcome: "text", texts: [null, {text: "他慌忙掏钱。", cut: false}]});
        await flushPromises();
        const missingBatch = find<HTMLButtonElement>("[data-inline-ai-batch]");
        expect(missingBatch.classList.contains("markdown-ai-box__split-caret")).toBe(true);

        // 悬停总览行挂上高亮后，切到对话流面板立刻清理高亮（不残留 .nb-inline-draft-hover）
        await click("[data-inline-ai-drawer-places]");
        const placeRow2 = find<HTMLElement>('[data-inline-ai-place="2"]');
        placeRow2.dispatchEvent(new MouseEvent("mouseenter", {bubbles: true}));
        await flushPromises();
        expect(editor.view.dom.querySelector(".nb-inline-draft-hover")).not.toBeNull();
        await click("[data-inline-ai-drawer-thread]");
        expect(editor.view.dom.querySelector(".nb-inline-draft-hover")).toBeNull();

        // 悬停进度珠挂上高亮后，点收起为松烟墨底条同样清理高亮
        const bead2 = find<HTMLButtonElement>('[data-inline-ai-bead="2"]');
        bead2.dispatchEvent(new MouseEvent("mouseenter", {bubbles: true}));
        await flushPromises();
        expect(editor.view.dom.querySelector(".nb-inline-draft-hover")).not.toBeNull();
        await click("[data-inline-ai-collapse]");
        expect(editor.view.dom.querySelector(".nb-inline-draft-hover")).toBeNull();

        // 收起态（minimized = true）下正文按 Esc：不误弹轻舱、不调用 preventDefault/stopPropagation，正常透传给外层工作台/禅模式
        const scroller = document.querySelector<HTMLElement>("body > div")!;
        const escEvent = key(scroller, {key: "Escape"});
        await flushPromises();
        expect(escEvent.defaultPrevented).toBe(false);
        expect(document.querySelector("[data-inline-ai-dock]")).not.toBeNull();
        expect(document.querySelector("[data-inline-ai-review]")).toBeNull();

        // 退回改稿，切到对话模式发起流式回复并立即收起：底条应为 generating 态且带微型停下钮，不误显绿笔待收
        await click("[data-inline-ai-dock]");
        await clickBatch("全部退回");
        // 退回后会短暂亮起 8s 撤回条，先关掉撤回条再从松烟墨底条重新展开轻舱
        await click("[data-inline-ai-undo] button[aria-label='关闭提示']");
        await click("[data-inline-ai-dock]");
        await openDropdown("[data-inline-ai-task]");
        await clickMenuItem("对话");
        await write(input(), "这章伏笔是什么？");
        key(input(), {key: "Enter"});
        await flushPromises();
        await click("[data-inline-ai-collapse]");
        const chatDock = find("[data-inline-ai-dock]");
        expect(chatDock.getAttribute("data-kind")).toBe("generating");
        expect(document.querySelector("[data-inline-ai-dock-stop]")).not.toBeNull();
        await click("[data-inline-ai-dock-stop]");
        expect(generations.at(-1)!.signal.aborted).toBe(true);
    });

    it("单处选区轻浮条（!docked）滚动时经 rAF 实时更新避让矩形，关闭后清除不留幽灵避让", async () => {
        const {editor} = harness("雨停了。\n\n他掏钱。\n");
        const scroller = document.querySelector<HTMLElement>("body > div")!;
        scroller.getBoundingClientRect = () => new DOMRect(200, 80, 600, 700);

        select(editor, "他掏钱。");
        await pressJ(editor);
        const floatEl = find<HTMLElement>("[data-markdown-float]");
        expect(floatEl.dataset.side).not.toBe("docked");

        let cardTop = 420;
        floatEl.getBoundingClientRect = () => new DOMRect(260, cardTop, 480, 130);
        scroller.dispatchEvent(new Event("scroll"));
        await waitUntil("单处浮条首次发布避让矩形", () => getAvoidZones().some((zone) => zone.top === 420 && zone.width === 480));
        expect(getAvoidZones()).toContainEqual({left: 260, top: 420, width: 480, height: 130});

        // 模拟滚动正文使单处浮条上移，避让矩形应同步更新到新位置
        cardTop = 210;
        scroller.dispatchEvent(new Event("scroll"));
        await waitUntil("单处浮条滚动后更新避让矩形", () => getAvoidZones().some((zone) => zone.top === 210 && zone.width === 480));
        expect(getAvoidZones()).toContainEqual({left: 260, top: 210, width: 480, height: 130});

        // 关闭单处浮条：不再保留旧单处浮条的幽灵避让矩形
        await click("[data-inline-ai-cancel]");
        await flushPromises();
        expect(getAvoidZones().some((zone) => zone.top === 210 && zone.width === 480)).toBe(false);
    });

    it("底栏重排与防打字滚底回归：无空态引导芯片、无双续写、对照态打字切发送印章、停底打开与连续打字 0px 滚动正文", async () => {
        const longText = `${Array.from({length: 30}, (_, index) => `第${index + 1}段正文内容，星瑕站在窗边看着远处的雨幕慢慢停歇。`).join("\n\n")}\n`;
        const {editor, generations} = harness(longText);
        const scroller = document.querySelector<HTMLElement>("body > div")!;
        Object.defineProperty(scroller, "clientHeight", {configurable: true, value: 400});
        Object.defineProperty(scroller, "scrollHeight", {configurable: true, value: 2400});
        let scrollCalls = 0;
        scroller.scrollTo = ((...args: unknown[]) => {
            scrollCalls += 1;
            const first = args[0] as ScrollToOptions | number | undefined;
            if (typeof first === "object" && first !== null && typeof first.top === "number") scroller.scrollTop = first.top;
            else if (typeof args[1] === "number") scroller.scrollTop = args[1];
        }) as typeof scroller.scrollTo;

        // 滚到顶部（0）并把光标放在章末，验证展开底条与连续输入文字都不应滚正文
        editor.commands.setTextSelection(editor.state.doc.content.size);
        scroller.scrollTop = 0;
        await click("[data-inline-ai-dock]");
        expect(scrollCalls).toBe(0);
        expect(scroller.scrollTop).toBe(0);

        // 确认空态引导芯片整行已移除，且底栏左右无双“续写”（任务切换与紧凑发送印章成组在右侧）
        expect(document.querySelector("[data-inline-ai-guide]")).toBeNull();
        const rightGroup = find(".markdown-ai-box__footer-right");
        const taskBtn = rightGroup.querySelector<HTMLButtonElement>("[data-inline-ai-task]");
        const submitBtn = rightGroup.querySelector<HTMLButtonElement>("[data-inline-ai-submit]");
        expect(taskBtn).not.toBeNull();
        expect(submitBtn).not.toBeNull();
        expect(submitBtn!.textContent?.trim()).toBe("");
        expect(submitBtn!.getAttribute("aria-label")).toContain("续写");

        // 连续输入多行文字、触发原生 input 冒泡、删除文字、切换任务：全程 scrollTo 调用为 0
        const pm = input();
        await write(pm, "第一行要求\n第二行补充细节");
        pm.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
        await write(pm, "");
        pm.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
        await openDropdown("[data-inline-ai-task]");
        await clickMenuItem("对话");
        await write(pm, "测试提问");
        pm.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
        expect(scrollCalls).toBe(0);
        expect(scroller.scrollTop).toBe(0);

        // 对照态：空输入仅摆对照操作（无任务切换），输入追问后切换为任务切换 + 赤陶发送印章（保留次级退回与收下，收起新稿/换一版），清空立即恢复完整对照操作
        await click("[data-inline-ai-collapse]");
        select(editor, "第1段正文内容");
        await pressJ(editor);
        await click("[data-inline-ai-submit]");
        generations[0]!.finish(written("第1段改写内容"));
        await flushPromises();
        expect(document.querySelector("[data-inline-ai-task]")).toBeNull();
        expect(document.querySelector("[data-inline-ai-accept]")).not.toBeNull();
        expect(document.querySelector("[data-inline-ai-plain]")).not.toBeNull();
        await write(refine(), "再收紧一点");
        expect(document.querySelector("[data-inline-ai-task]")).not.toBeNull();
        expect(document.querySelector("[data-inline-ai-send]")).not.toBeNull();
        expect(document.querySelector("[data-inline-ai-plain]")).toBeNull();
        await write(refine(), "");
        expect(document.querySelector("[data-inline-ai-task]")).toBeNull();
        expect(document.querySelector("[data-inline-ai-accept]")).not.toBeNull();
        expect(document.querySelector("[data-inline-ai-plain]")).not.toBeNull();
    });

    it("默认续写档多轮对话与内联思考：第 0 秒呼吸读秒、600ms 反闪退、原地展开思考不藏回答、进入对照态自动收折", async () => {
        const {editor, generations} = harness("星瑕办了一张两万的卡，顺手订了草莓蛋糕。\n\n星瑾没去碰那张卡。\n");
        const beforeBody = body(editor);
        await click("[data-inline-ai-dock]");
        await write(input(), "这一章写了什么？");
        key(input(), {key: "Enter"});
        await flushPromises();
        expect(generations).toHaveLength(1);
        expect(generations[0]!.request.task).toBe("continue");

        // 1) 发出第 0 秒即平滑展开对话流，呈现用户泡 + 呼吸思考行（绝不死静、无顶栏三胶囊打架）
        expect(find("[data-inline-ai-now]").textContent).toContain("正在思考");
        expect(find("[data-inline-ai-thread]").textContent).toContain("这一章写了什么？");
        expect(find("[data-inline-ai-thinking-toggle]").textContent).toContain("正在思考");
        expect(document.querySelector("[data-inline-ai-thinking-live]")).toBeNull();

        // 2) 首片思考到达：原地展开 3–4 行实时滚动视口
        generations[0]!.thinking("先通读本章正文：星瑕办卡买蛋糕想弥补妹妹，却因多年失联引发隔阂。这是总结提问，应走 reply。");
        await flushPromises();
        expect(find("[data-inline-ai-thinking-live]").textContent).toContain("先通读本章正文");

        // 3) 模拟 Gemini 突发短思考后立刻吐出回复：600ms 反闪退期内思考视口保持可见不被瞬杀，同时下方实时显示回答
        generations[0]!.reply("这一章主要写了星瑕办卡订蛋糕想给妹妹零花钱，");
        await flushPromises();
        expect(document.querySelector("[data-inline-ai-thinking-live]")).not.toBeNull();
        expect(find("[data-inline-ai-reply]").textContent).toContain("星瑕办卡订蛋糕");

        // 4) 纯回复完成（0 处正文改动）：600ms 反闪退结束后自动平滑折成单行 `已思考 1.2s` 原地留在回答正上方
        generations[0]!.finish({
            outcome: "text",
            texts: [null],
            reply: "这一章主要写了星瑕办卡订蛋糕想给妹妹零花钱，但星瑾仍介意当年的疏离。",
            thinking: "先通读本章正文：星瑕办卡买蛋糕想弥补妹妹，却因多年失联引发隔阂。这是总结提问，应走 reply。",
            thinkingMs: 1200,
        });
        await flushPromises();
        expect(body(editor)).toBe(beforeBody);
        expect(added(editor)).toEqual([]);
        expect(document.querySelector("[data-inline-ai-review]")).toBeNull();
        await waitUntil("反闪退满 600ms 后自动收折思考视口", () => document.querySelector("[data-inline-ai-thinking-live]") === null, {timeoutMs: 2000});
        expect(find("[data-inline-ai-thinking-toggle]").textContent).toContain("已思考 1.2s");
        expect(find("[data-inline-ai-reply]").textContent).toContain("仍介意当年的疏离");

        // 5) 原地点击 `已思考 1.2s` 展开思考全文：回答依然同屏可见，绝不隐藏回答！
        await click("[data-inline-ai-thinking-toggle]");
        await flushPromises();
        expect(find("[data-inline-ai-thinking-full]").textContent).toContain("却因多年失联引发隔阂");
        expect(find("[data-inline-ai-reply]").textContent).toContain("仍介意当年的疏离");

        // 6) 多轮追问 + 一键折展对话流：两轮问答连续可见，点顶栏 `2 轮` 可一键收折与重开
        await write(input(), "那后面怎么推进好？");
        key(input(), {key: "Enter"});
        await flushPromises();
        expect(generations).toHaveLength(2);
        generations[1]!.finish({
            outcome: "text",
            texts: [null],
            reply: "可以借星瑾收拾蛋糕盒时发现小票，悄悄把心结拉近一步。",
            thinking: "结合前文伏笔给推进建议。",
            thinkingMs: 800,
        });
        await flushPromises();
        expect(document.querySelectorAll("[data-inline-ai-turn]")).toHaveLength(2);
        expect(find("[data-inline-ai-drawer-thread]").textContent).toContain("2 轮");
        await click("[data-inline-ai-drawer-thread]");
        expect(document.querySelector("[data-inline-ai-thread]")).toBeNull();
        await click("[data-inline-ai-drawer-thread]");
        expect(document.querySelectorAll("[data-inline-ai-turn]")).toHaveLength(2);

        // 7) 追问要求写入：自然切回正文续写，进入对照态后自动收折对话流释放稿纸视野
        await write(input(), "好，接着写星瑾转身回房后的细节");
        key(input(), {key: "Enter"});
        await flushPromises();
        expect(generations).toHaveLength(3);
        generations[2]!.finish(written("客厅里只剩空调低低的嗡鸣，蛋糕盒上的红丝带微微滑落。"));
        await flushPromises();
        expect(document.querySelector('[data-inline-ai-review="ready"]')).not.toBeNull();
        expect(document.querySelector("[data-inline-ai-thread]")).toBeNull();
        expect(added(editor)).toEqual(["客厅里只剩空调低低的嗡鸣，蛋糕盒上的红丝带微微滑落。"]);
    });

    it("session.stop() 遇已完成纯 reply 竞态时走 advance 放行：不调用 talk.stop、不退回原指令、保留纯回复", async () => {
        const element = document.createElement("div");
        document.body.append(element);
        const editor = new Editor({element, extensions: createMarkdownEditorExtensions({language, placeholder: "", host: {base: () => BASE, assets: null, chips: {targets: schemeTargets, fileIcon: () => null as never}}, commentMarkerLabel: null})});
        const {doc} = codecFor(editor.schema, language).read("星瑕推开了门。\n");
        editor.view.updateState(EditorState.create({doc, plugins: editor.state.plugins}));
        cleanups.push(() => {
            editor.destroy();
            element.remove();
        });

        const talks = memoryTalk();
        const baseTalk = talks.window("stop-reply-race");
        let stopCalls = 0;
        const talk: InlineTalk = {
            ...baseTalk,
            stop: async () => {
                stopCalls += 1;
                return await baseTalk.stop();
            },
        };
        const service: InlineAiService = {
            assist: ref("light"),
            chapterSource: shallowRef(CHAPTER),
            registerChapterSource: () => () => undefined,
            chapterDraft: () => shallowRef(null),
            registerChapterDrafts: () => () => undefined,
            history: shallowRef(null),
            registerHistory: () => () => undefined,
            talk,
        };
        let editorAvailable = true;
        const scope = effectScope();
        const session = scope.run(() => createInlineAiSession({
            editor: () => (editorAvailable ? editor : null),
            service,
            chapter: shallowRef(null),
            address: () => BASE,
            labels: () => ({keepOriginal: "保留原文", takeChange: "采用新稿"}),
            onBlocked: () => undefined,
        }))!;
        cleanups.push(() => scope.stop());

        expect(session.open({task: "continue", docked: true})).toBe(true);
        session.instruction.value = "这一章写了什么？";
        expect(session.send()).toBe(true);
        expect(talks.generations).toHaveLength(1);

        // 模拟竞态：纯 reply 刚到达并写入 run.result = {outcome: "reply"} 的瞬间 editor 暂不可用，advance() 尚未执行
        editorAvailable = false;
        talks.generations[0]!.finish({outcome: "text", texts: [null], reply: "这一章写了星瑕推门进屋后的对峙。"});
        editorAvailable = true;

        // 此时触发 stop()：应放行 advance() 正常收口纯回复，不得调用 talk.stop()，也不得把原指令退回输入框
        session.stop();
        await flushPromises();
        expect(stopCalls).toBe(0);
        expect(session.phase.value).toBe("prompt");
        expect(session.instruction.value).toBe("");
        expect(session.activeChat.value?.reply).toBe("这一章写了星瑕推门进屋后的对峙。");
        expect(body(editor)).toBe("星瑕推开了门。");
    });

    it("思考实时滚动视口动态挂载：用户上滚暂停跟底并钉住不自动收折，对照轮收折时不抢先切全文视图", async () => {
        const {generations} = harness("星瑕办了一张两万的卡，顺手订了草莓蛋糕。\n");
        await click("[data-inline-ai-dock]");
        await write(input(), "分析这一章的叙事张力");
        key(input(), {key: "Enter"});
        await flushPromises();

        // 1) 首片思考到达后动态挂载实时视口，模拟溢出滚动容器并让其贴底
        generations[0]!.thinking("第一段分析：星瑕用办卡和买蛋糕来弥补多年缺席。");
        await flushPromises();
        const liveEl = find("[data-inline-ai-thinking-live]");
        let mockScrollHeight = 260;
        Object.defineProperty(liveEl, "clientHeight", {configurable: true, get: () => 76});
        Object.defineProperty(liveEl, "scrollHeight", {configurable: true, get: () => mockScrollHeight});
        generations[0]!.thinking("第二段分析：星瑾的冷淡其实是未说出口的委屈。");
        await flushPromises();
        expect(liveEl.scrollTop).toBe(184);

        // 2) 用户主动向上滚动查看前文：暂停自动跟底并钉住展开态
        liveEl.scrollTop = 30;
        liveEl.dispatchEvent(new Event("scroll"));
        await flushPromises();
        mockScrollHeight = 320;
        generations[0]!.thinking("第三段分析：后续可借蛋糕盒小票埋下伏笔。");
        await flushPromises();
        expect(liveEl.scrollTop).toBe(30);

        // 3) 第 1 轮输出完成；发第 2 轮（不滚动）作为真实 600ms 时间栅栏验证第 1 轮保持钉住不折
        generations[0]!.finish({
            outcome: "text",
            texts: [null],
            reply: "本章核心张力在于补偿方式与真实心结的错位。",
            thinking: "第一段分析：星瑕用办卡和买蛋糕来弥补多年缺席。第二段分析：星瑾的冷淡其实是未说出口的委屈。第三段分析：后续可借蛋糕盒小票埋下伏笔。",
            thinkingMs: 900,
        });
        await flushPromises();

        await write(input(), "简短总结一句");
        key(input(), {key: "Enter"});
        await flushPromises();
        generations[1]!.thinking("只需一句极短总结。");
        await flushPromises();
        generations[1]!.finish({
            outcome: "text",
            texts: [null],
            reply: "一笔钱和一只蛋糕，照出了兄妹俩多年的隔阂。",
            thinking: "只需一句极短总结。",
            thinkingMs: 400,
        });
        await flushPromises();

        // 等第 2 轮完整经过 600ms 反闪退后自动收折
        await waitUntil(
            "第 2 轮自动收折且未误挂载全文区",
            () => {
                const turns = document.querySelectorAll("[data-inline-ai-turn]");
                return turns.length === 2
                    && turns[1]!.querySelector("[data-inline-ai-thinking-live]") === null
                    && turns[1]!.querySelector("[data-inline-ai-thinking-full]") === null;
            },
            {timeoutMs: 2000},
        );

        // 第 1 轮因用户上滚被钉住，此时早已超过 600ms 仍保持实时视口可见且停留在用户所滚位置
        const firstTurn = document.querySelectorAll("[data-inline-ai-turn]")[0]!;
        expect(firstTurn.querySelector("[data-inline-ai-thinking-live]")).not.toBeNull();
        expect(firstTurn.querySelector("[data-inline-ai-thinking-live]")!.scrollTop).toBe(30);

        // 用户主动点击第 1 轮思考开关后正常收折
        (firstTurn.querySelector("[data-inline-ai-thinking-toggle]") as HTMLButtonElement).click();
        await flushPromises();
        expect(firstTurn.querySelector("[data-inline-ai-thinking-live]")).toBeNull();
    });
});
