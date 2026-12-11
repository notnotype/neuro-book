/**
 * 写作台工具条与浮层（`docs/specs/site/novels.md` 输出 26b）：真实的 `StudioEditor`、方言语言与编解码器，只有浏览器环境是 happy-dom。
 * 断言作者看得到的结果：按钮点下去后交出的 Markdown、按钮的按下与禁用、浮层里的输入与反馈。
 * 画布取样、真实选区几何与软键盘在 e2e 与真机里看；浮层的锚点位置不在这里断言。
 */
import {flushPromises, mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import type {Editor} from "@tiptap/core";
import {defineComponent, h, nextTick, ref, shallowRef} from "vue";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import StudioEditor from "./StudioEditor.vue";
import StudioEditorTools from "./StudioEditorTools.vue";
import {useEditorTools} from "./use-editor-tools";
import {useNovelsText} from "../../text";

const WAIT = {timeout: 10_000};
const mounted: VueWrapper[] = [];

interface Studio {
    readonly editor: Editor;
    readonly tools: VueWrapper;
    readonly texts: string[];
    /** 立即写出并返回此刻交出的最新稿。 */
    md(): string;
    /** 立即写出并返回宿主的结果（`flushed`、`unwritable`……）。 */
    flush(): string;
    /** 页面整篇换稿（载入远端草稿）。 */
    reload(text: string): void;
}

interface StudioOptions {
    readonly readonly?: boolean;
    readonly touch?: boolean;
}

function openStudio(markdown: string, options: StudioOptions = {}): Studio {
    const texts: string[] = [];
    const editorWrapper = mount(StudioEditor, {
        props: {modelValue: markdown, readonly: options.readonly ?? false, "onUpdate:modelValue": (text: string) => texts.push(text)},
        attachTo: document.body,
    });
    mounted.push(editorWrapper);
    // 编辑器实例由宿主暴露（`StudioEditor.md`），工具条从这里拿，不去翻 DOM。
    const exposed = editorWrapper.vm as unknown as {editor: Editor | null; flush(): string; reload(text: string): void};
    const editor = exposed.editor;
    if (editor === null) throw new Error("宿主没有暴露编辑器");
    const tools = mount(StudioEditorTools, {
        props: {editor, readonly: options.readonly ?? false, touch: options.touch ?? false},
        attachTo: document.body,
    });
    mounted.push(tools);
    return {
        editor,
        tools,
        texts,
        flush: () => exposed.flush(),
        reload: (text: string) => exposed.reload(text),
        md: () => {
            exposed.flush();
            return texts.at(-1) ?? markdown;
        },
    };
}

beforeEach(() => {
    // happy-dom 解析不了 color-mix：只给能直接解析的两个文字色变量，色板里就有这两枚。
    document.documentElement.style.setProperty("--text-muted", "rgb(10, 20, 30)");
    document.documentElement.style.setProperty("--accent-text", "rgb(200, 30, 40)");
});

afterEach(() => {
    for (const wrapper of mounted.splice(0).reverse()) if (wrapper.exists()) wrapper.unmount();
    document.documentElement.removeAttribute("style");
    document.body.replaceChildren();
});

function positionOf(editor: Editor, needle: string): number {
    let found = -1;
    editor.state.doc.descendants((node, pos) => {
        if (found >= 0 || !node.isText) return;
        const at = (node.text ?? "").indexOf(needle);
        if (at >= 0) found = pos + at;
    });
    if (found < 0) throw new Error(`文档里没有“${needle}”`);
    return found;
}

/** 选中文档里第一处这段文字，并让稿面处于聚焦状态。 */
async function select(editor: Editor, needle: string): Promise<void> {
    const from = positionOf(editor, needle);
    editor.view.dom.dispatchEvent(new FocusEvent("focus"));
    editor.commands.setTextSelection({from, to: from + needle.length});
    await nextTick();
}

async function caretIn(editor: Editor, needle: string, offset = 0): Promise<void> {
    editor.view.dom.dispatchEvent(new FocusEvent("focus"));
    editor.commands.setTextSelection(positionOf(editor, needle) + offset);
    await nextTick();
}

/** 在“前文”之后插一个空段落并把光标放进去：斜杠菜单只在空段落的行首触发。 */
async function emptyLineAfter(editor: Editor, needle: string): Promise<void> {
    await caretIn(editor, needle, needle.length);
    editor.commands.splitBlock();
    await nextTick();
}

const action = (studio: Studio, id: string) => studio.tools.get(`[data-editor-action="${id}"]`);
const pressed = (studio: Studio, id: string) => action(studio, id).attributes("aria-pressed");
const isDisabled = (studio: Studio, id: string) => (action(studio, id).element as HTMLButtonElement).disabled;
const body = (selector: string): HTMLElement | null => document.body.querySelector<HTMLElement>(selector);

/** 让 Vue 的更新与 reka 的浮层挂载落定：排空微任务队列，不按固定时长等。 */
const settle = async (): Promise<void> => {
    for (let round = 0; round < 4; round += 1) await flushPromises();
};

/** 在稿面上按键：与真实键盘一样先到 ProseMirror 的按键处理；`keyCode` 给基于它的快捷键（Shift+S）。 */
function press(editor: Editor, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const code = key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0;
    const event = new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true, ...init});
    Object.defineProperty(event, "keyCode", {value: code});
    editor.view.dom.dispatchEvent(event);
    return event;
}

/** 输入法的按键：WebKit 上确认候选词的那一下 Enter，`isComposing` 已为假、`keyCode` 是 229。 */
function pressIme(target: Element, key: string): KeyboardEvent {
    const event = new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true, isComposing: false});
    Object.defineProperty(event, "keyCode", {value: 229});
    target.dispatchEvent(event);
    return event;
}

/** 打开工具条上的菜单（reka 的下拉在触发器上按下方向键即开）并选一项。 */
async function chooseFromMenu(studio: Studio, actionId: string, label: string): Promise<void> {
    action(studio, actionId).element.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true, cancelable: true}));
    await settle();
    const item = [...document.body.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((candidate) => candidate.textContent?.trim().startsWith(label));
    if (item === undefined) throw new Error(`菜单里没有“${label}”`);
    item.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
    await settle();
}

async function setInput(selector: string, value: string): Promise<void> {
    const input = body(selector) as HTMLInputElement | HTMLTextAreaElement | null;
    if (input === null) throw new Error(`没有 ${selector}`);
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
    await settle();
}

async function clickBody(selector: string): Promise<void> {
    const element = body(selector);
    if (element === null) throw new Error(`没有 ${selector}`);
    element.click();
    await settle();
}

describe("工具条按钮改文档（输出 26b）", () => {
    it("粗体、斜体、删除线：选中文字点按钮，交出的稿子里这段文字带上对应的标记，再点一次去掉", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        await action(studio, "bold").trigger("click");
        expect(studio.md()).toBe("一段**文字**\n");
        await action(studio, "bold").trigger("click");
        expect(studio.md()).toBe("一段文字\n");

        await select(studio.editor, "文字");
        await action(studio, "italic").trigger("click");
        expect(studio.md()).toMatch(/一段[*_]文字[*_]\n/u);
        await action(studio, "italic").trigger("click");

        await select(studio.editor, "文字");
        await action(studio, "strike").trigger("click");
        expect(studio.md()).toBe("一段~~文字~~\n");
    });

    it("文字颜色：选色板里的一色，文字带上它的 6 位十六进制色值；选“默认”清除", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        await action(studio, "color").trigger("click");
        await settle();
        await clickBody('[data-editor-text-swatches] [data-color-swatch="#0a141e"]');
        expect(studio.md()).toContain("0a141e");
        expect(studio.md()).toContain("文字");

        await select(studio.editor, "文字");
        await action(studio, "color").trigger("click");
        await settle();
        await clickBody('[data-editor-text-swatches] [data-color-swatch="auto"]');
        expect(studio.md()).toBe("一段文字\n");
    });

    it("无序列表、有序列表、引用、提示块：点一次变成对应的块，再点一次变回正文", async () => {
        const studio = openStudio("一段文字\n");
        for (const [id, written] of [
            ["bullet-list", "- 一段文字\n"],
            ["ordered-list", "1. 一段文字\n"],
            ["quote", "> 一段文字\n"],
        ] as const) {
            await caretIn(studio.editor, "文字");
            await action(studio, id).trigger("click");
            expect(studio.md()).toBe(written);
            await action(studio, id).trigger("click");
            expect(studio.md()).toBe("一段文字\n");
        }
        await caretIn(studio.editor, "文字");
        await action(studio, "callout").trigger("click");
        expect(studio.md()).toMatch(/^> \[!NOTE\]/u);
        expect(studio.md()).toContain("一段文字");
    });

    it("标题级别菜单：选二级标题写成 ##，选正文变回", async () => {
        const studio = openStudio("一段文字\n");
        await caretIn(studio.editor, "文字");
        await chooseFromMenu(studio, "heading-menu", "二级标题");
        expect(studio.md()).toBe("## 一段文字\n");
        await chooseFromMenu(studio, "heading-menu", "正文");
        expect(studio.md()).toBe("一段文字\n");
    });

    it("对齐菜单：选居中写成对齐块，选左对齐变回", async () => {
        const studio = openStudio("一段文字\n");
        await caretIn(studio.editor, "文字");
        await chooseFromMenu(studio, "align-menu", "居中对齐");
        expect(studio.md()).toBe('<align value="center">\n一段文字\n</align>\n');
        expect(pressed(studio, "align-menu")).toBeUndefined();
        await chooseFromMenu(studio, "align-menu", "左对齐");
        expect(studio.md()).toBe("一段文字\n");
    });

    it("撤销与重做：改了文档才能撤销，撤销后才能重做", async () => {
        const studio = openStudio("一段文字\n");
        expect(isDisabled(studio, "undo")).toBe(true);
        expect(isDisabled(studio, "redo")).toBe(true);
        await select(studio.editor, "文字");
        await action(studio, "bold").trigger("click");
        expect(isDisabled(studio, "undo")).toBe(false);
        await action(studio, "undo").trigger("click");
        expect(studio.md()).toBe("一段文字\n");
        expect(isDisabled(studio, "redo")).toBe(false);
        await action(studio, "redo").trigger("click");
        expect(studio.md()).toBe("一段**文字**\n");
    });
});

describe("按钮的按下与禁用跟着选区（输出 26b）", () => {
    it("光标进了粗体、列表、引用里，对应按钮按下；离开后恢复", async () => {
        const studio = openStudio("**粗**字\n\n- 项\n\n> 引\n\n平文\n");
        await caretIn(studio.editor, "粗", 1);
        expect(pressed(studio, "bold")).toBe("true");
        expect(pressed(studio, "bullet-list")).toBe("false");
        await caretIn(studio.editor, "项", 1);
        expect(pressed(studio, "bullet-list")).toBe("true");
        expect(pressed(studio, "bold")).toBe("false");
        await caretIn(studio.editor, "引", 1);
        expect(pressed(studio, "quote")).toBe("true");
        await caretIn(studio.editor, "平文", 1);
        expect(pressed(studio, "quote")).toBe("false");
    });

    it("批注按钮：没有选中文字且不在批注里时禁用；选中文字或光标在批注里时可用并按下", async () => {
        const studio = openStudio('甲<comment body="批语">乙乙</comment>丙\n');
        await caretIn(studio.editor, "甲", 0);
        expect(isDisabled(studio, "comment")).toBe(true);
        expect(pressed(studio, "comment")).toBe("false");
        await select(studio.editor, "丙");
        expect(isDisabled(studio, "comment")).toBe(false);
        await caretIn(studio.editor, "乙乙", 1);
        expect(isDisabled(studio, "comment")).toBe(false);
        expect(pressed(studio, "comment")).toBe("true");
    });

    it("只读：全部按钮禁用", () => {
        const studio = openStudio("一段文字\n", {readonly: true});
        const buttons = studio.tools.findAll("[data-editor-action]");
        expect(buttons.length).toBeGreaterThan(10);
        for (const button of buttons) expect((button.element as HTMLButtonElement).disabled).toBe(true);
    });

    it("只读：三个下拉与色板的按钮外层可聚焦，聚焦后提示写只读原因", async () => {
        const studio = openStudio("一段文字\n", {readonly: true});
        for (const id of ["heading-menu", "align-menu", "color", "more-menu"]) {
            const host = action(studio, id).element.parentElement!;
            expect(host.getAttribute("tabindex"), id).toBe("0");
            host.dispatchEvent(new FocusEvent("focus"));
            await settle();
            expect(document.querySelector('[role="tooltip"]')?.textContent, id).toContain("只读");
            host.dispatchEvent(new FocusEvent("blur"));
            await settle();
        }
    });
});

describe("工具条的定位属性与触发器的无障碍属性（输出 26b）", () => {
    it("15 个工具按钮各有一个 data-studio-tool；三个下拉与色板的 aria-haspopup、aria-expanded 在按钮上并随展开态变化", async () => {
        const studio = openStudio("一段文字\n");
        for (const id of ["undo", "redo", "block", "bold", "italic", "strike", "color", "bullet", "ordered", "quote", "callout", "align", "comment", "link", "more"]) {
            expect(studio.tools.findAll(`[data-studio-tool="${id}"]`), id).toHaveLength(1);
        }
        for (const [id, tool] of [["heading-menu", "block"], ["align-menu", "align"], ["more-menu", "more"]] as const) {
            expect(studio.tools.get(`[data-studio-tool="${tool}"]`).element).toBe(action(studio, id).element);
            expect(action(studio, id).attributes("aria-haspopup")).toBe("menu");
            expect(action(studio, id).attributes("aria-expanded")).toBe("false");
            action(studio, id).element.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true, cancelable: true}));
            await settle();
            expect(action(studio, id).attributes("aria-expanded")).toBe("true");
            document.querySelector('[role="menu"]')?.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
            await settle();
            expect(action(studio, id).attributes("aria-expanded")).toBe("false");
        }
        expect(action(studio, "color").attributes("aria-haspopup")).toBe("dialog");
        expect(action(studio, "color").attributes("aria-expanded")).toBe("false");
        await action(studio, "color").trigger("click");
        await settle();
        expect(action(studio, "color").attributes("aria-expanded")).toBe("true");
    });
});

describe("两种布局的按钮尺寸（输出 26b）", () => {
    const sizeOf = (studio: Studio, id: string): string => action(studio, id).classes().join(" ");

    it("桌面按钮是 sm 档，触控布局全部是 44 像素档；属性变了两种布局随之切换", async () => {
        const studio = openStudio("一段文字\n");
        const ids = studio.tools.findAll("[data-editor-action]").map((button) => button.attributes("data-editor-action")!);
        expect(ids).toContain("bold");
        for (const id of ids) {
            expect(sizeOf(studio, id)).not.toContain("h-[44px]");
            expect(sizeOf(studio, id)).toContain("h-[var(--control-h-sm)]");
        }
        expect(studio.tools.get("[data-studio-toolbar]").attributes("data-touch")).toBe("false");

        await studio.tools.setProps({touch: true});
        for (const id of ids) expect(sizeOf(studio, id)).toContain("h-[44px]");
        expect(studio.tools.get("[data-studio-toolbar]").attributes("data-touch")).toBe("true");
    });
});

describe("私有批注卡（输出 26b）", () => {
    it("选中文字点批注：卡片标明“私有批注”并带锁图标；写下意见保存，文字被批注、意见写进稿子", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        await action(studio, "comment").trigger("click");
        await settle();
        const card = body("[data-editor-comment-card]");
        expect(card).not.toBeNull();
        expect(card!.textContent).toContain("私有批注");
        expect(card!.querySelector(".i-lucide-lock")).not.toBeNull();
        // 意见为空时不能保存。
        expect((body("[data-comment-save]") as HTMLButtonElement).disabled).toBe(true);
        await setInput("[data-comment-input]", "这里要改");
        await clickBody("[data-comment-save]");
        expect(studio.md()).toBe('一段<comment body="这里要改">文字</comment>\n');
        expect(body("[data-editor-comment-card]")).toBeNull();
    });

    it("光标在批注里点批注：卡片带着原意见，改完保存只换意见、文字不变", async () => {
        const studio = openStudio('甲<comment body="批语">乙乙</comment>丙\n');
        await caretIn(studio.editor, "乙乙", 1);
        await action(studio, "comment").trigger("click");
        await settle();
        expect((body("[data-comment-input]") as HTMLTextAreaElement).value).toBe("批语");
        await setInput("[data-comment-input]", "新批语");
        await clickBody("[data-comment-save]");
        expect(studio.md()).toBe('甲<comment body="新批语">乙乙</comment>丙\n');
    });

    it("点批注末尾的小符号查看；删除批注只去掉批注，被批注的文字留着", async () => {
        const studio = openStudio('甲<comment body="批语">乙乙</comment>丙\n');
        studio.editor.view.dom.querySelector<HTMLElement>("[data-comment-marker]")!.click();
        await settle();
        expect(body("[data-comment-body]")!.textContent).toContain("批语");
        await clickBody("[data-comment-delete]");
        expect(studio.md()).toBe("甲乙乙丙\n");
        expect(body("[data-editor-comment-card]")).toBeNull();
    });

    it("只读：能看批注，编辑与删除不可用", async () => {
        const studio = openStudio('甲<comment body="批语">乙乙</comment>丙\n', {readonly: true});
        studio.editor.view.dom.querySelector<HTMLElement>("[data-comment-marker]")!.click();
        await settle();
        expect(body("[data-comment-body]")!.textContent).toContain("批语");
        expect((body("[data-comment-edit]") as HTMLButtonElement).disabled).toBe(true);
        expect((body("[data-comment-delete]") as HTMLButtonElement).disabled).toBe(true);
    });
});

describe("链接卡（输出 26b）", () => {
    it("选中文字点链接，填 https 地址应用：文字成了链接，卡片关闭", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        await action(studio, "link").trigger("click");
        await settle();
        await setInput("[data-link-href-input]", "https://example.com/a");
        await clickBody("[data-link-save]");
        expect(studio.md()).toBe("一段[文字](https://example.com/a)\n");
        expect(body("[data-editor-link-card]")).toBeNull();
    });

    it("不在站点名单里的协议：卡里显示原因并禁用应用，文档不变", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        await action(studio, "link").trigger("click");
        await settle();
        await setInput("[data-link-href-input]", "javascript:alert(1)");
        expect(body("[data-link-error]")!.textContent).toContain("仅支持 http / https / mailto");
        expect((body("[data-link-save]") as HTMLButtonElement).disabled).toBe(true);
        expect(studio.md()).toBe("一段文字\n");
        // 改回合法地址后提示消失、可以应用。
        await setInput("[data-link-href-input]", "mailto:me@example.com");
        expect(body("[data-link-error]")!.textContent).toBe("");
        expect((body("[data-link-save]") as HTMLButtonElement).disabled).toBe(false);
    });

    it("光标在链接里：卡里带着原地址，可改地址，也可移除链接保留文字", async () => {
        const studio = openStudio("一段[文字](https://example.com/a)\n");
        await caretIn(studio.editor, "文字", 1);
        expect(pressed(studio, "link")).toBe("true");
        await action(studio, "link").trigger("click");
        await settle();
        expect((body("[data-link-href-input]") as HTMLInputElement).value).toBe("https://example.com/a");
        await setInput("[data-link-href-input]", "https://example.com/b");
        await clickBody("[data-link-save]");
        expect(studio.md()).toBe("一段[文字](https://example.com/b)\n");

        await caretIn(studio.editor, "文字", 1);
        await action(studio, "link").trigger("click");
        await settle();
        await clickBody("[data-link-remove]");
        expect(studio.md()).toBe("一段文字\n");
    });

    it("没有选区的光标处点链接：卡里多一个显示文字框，应用后插入一段链接", async () => {
        const studio = openStudio("一段文字\n");
        await caretIn(studio.editor, "文字", 2);
        await action(studio, "link").trigger("click");
        await settle();
        await setInput("[data-link-label-input]", "官网");
        await setInput("[data-link-href-input]", "https://example.com");
        await clickBody("[data-link-save]");
        expect(studio.md()).toBe("一段文字[官网](https://example.com)\n");
    });
});

/** 直接拿控制器：编辑器拒收链接时的失败反馈走不到界面里（界面先按同一名单禁用了应用），只能在这一层断言。 */
describe("链接没能写进文档（输出 26b）", () => {
    it("控制器收到不在名单里的地址：不改文档，给出失败反馈，卡片不关；改地址后清除", async () => {
        const texts: string[] = [];
        const editorWrapper = mount(StudioEditor, {props: {modelValue: "一段文字\n", "onUpdate:modelValue": (text: string) => texts.push(text)}, attachTo: document.body});
        mounted.push(editorWrapper);
        const editor = (editorWrapper.vm as unknown as {editor: Editor}).editor;
        const Probe = defineComponent({
            setup(_props, {expose}) {
                const t = useNovelsText();
                const tools = useEditorTools({editor: shallowRef<Editor | null>(editor), scroller: ref(null), readonly: ref(false), touch: ref(false), bottomReserve: ref(0), slashMenuId: "test-slash", t});
                expose(tools);
                return () => h("div");
            },
        });
        const probe = mount(Probe, {attachTo: document.body});
        mounted.push(probe);
        const tools = probe.vm as unknown as ReturnType<typeof useEditorTools>;
        await select(editor, "文字");
        tools.runAction("link");
        expect(tools.linkOpen).toBe(true);
        const before = editor.state.doc;
        tools.handleLinkSave({href: "javascript:alert(1)", label: ""});
        expect(editor.state.doc).toBe(before);
        expect(tools.linkFailure).toBe("rejected");
        expect(tools.linkOpen).toBe(true);
        tools.handleLinkSave({href: "https://example.com", label: ""});
        expect(tools.linkFailure).toBeNull();
        expect(tools.linkOpen).toBe(false);
        expect(editor.state.doc).not.toBe(before);
    });
});

describe("斜杠块菜单（输出 26b）", () => {
    const options = (): string[] => [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].map((option) => option.textContent?.trim() ?? "");

    it("空段落行首打 / 弹出菜单，只列站点能发布的块，没有图片、表情与 HTML 嵌入", async () => {
        const studio = openStudio("前文\n\n后文\n");
        await emptyLineAfter(studio.editor, "前文");
        studio.editor.commands.insertContent("/");
        await settle();
        expect(document.querySelectorAll("[data-studio-slash]")).toHaveLength(1);
        const labels = options();
        expect(labels.length).toBeGreaterThan(8);
        for (const wanted of ["正文", "一级标题", "无序列表", "有序列表", "任务列表", "引用", "提示块", "双语对照", "分隔线", "代码块"]) {
            expect(labels.some((label) => label.includes(wanted))).toBe(true);
        }
        for (const banned of ["图片", "表情", "HTML", "表格"]) expect(labels.some((label) => label.includes(banned))).toBe(false);
        // 右侧的提示是 Markdown 的起手写法，不出现内部词。
        expect(labels.join("")).not.toMatch(/markdown|internal|dialect|callout|bilingual/iu);
    });

    it("输入继续过滤，方向键移动，Enter 确认：删掉输入的 /查询 再插入块", async () => {
        const studio = openStudio("前文\n\n后文\n");
        await emptyLineAfter(studio.editor, "前文");
        studio.editor.commands.insertContent("/列表");
        await settle();
        expect(options().every((label) => label.includes("列表"))).toBe(true);
        expect(options()).toHaveLength(3);
        const down = press(studio.editor, "ArrowDown");
        expect(down.defaultPrevented).toBe(true);
        await settle();
        const enter = press(studio.editor, "Enter");
        expect(enter.defaultPrevented).toBe(true);
        await settle();
        expect(options()).toEqual([]);
        studio.editor.commands.insertContent("项");
        expect(studio.md()).toBe("前文\n\n1. 项\n\n后文\n");
    });

    it("Esc 收起菜单、斜杠留作文字；正文中间打 / 不弹；行首的 、 同样触发", async () => {
        const studio = openStudio("前文\n\n后文\n");
        await emptyLineAfter(studio.editor, "前文");
        studio.editor.commands.insertContent("/");
        await settle();
        expect(options().length).toBeGreaterThan(0);
        const escape = press(studio.editor, "Escape");
        expect(escape.defaultPrevented).toBe(true);
        await settle();
        expect(options()).toEqual([]);
        expect(studio.editor.getText()).toContain("/");

        await caretIn(studio.editor, "后文", 1);
        studio.editor.commands.insertContent("/");
        await settle();
        expect(options()).toEqual([]);

        const second = openStudio("前文\n\n后文\n");
        await emptyLineAfter(second.editor, "前文");
        second.editor.commands.insertContent("、");
        await settle();
        expect(options().length).toBeGreaterThan(0);
    });

    it("非空段落的行首打 / 不弹；点击选项（触屏点选）与键盘一样写出块", async () => {
        const studio = openStudio("前文\n\n后文\n");
        await caretIn(studio.editor, "后文", 0);
        studio.editor.commands.insertContent("/");
        await settle();
        expect(options()).toEqual([]);

        const second = openStudio("前文\n\n后文\n");
        await emptyLineAfter(second.editor, "前文");
        second.editor.commands.insertContent("/列表");
        await settle();
        const bullet = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((option) => option.textContent?.includes("无序列表"));
        expect(bullet).toBeDefined();
        bullet!.click();
        await settle();
        expect(options()).toEqual([]);
        second.editor.commands.insertContent("项");
        expect(second.md()).toBe("前文\n\n- 项\n\n后文\n");
    });

    it("稿面带着 aria-controls 与 aria-activedescendant：指向菜单与当前项，方向键后跟着换，收起后拿掉", async () => {
        const studio = openStudio("前文\n\n后文\n");
        await emptyLineAfter(studio.editor, "前文");
        const dom = studio.editor.view.dom;
        expect(dom.getAttribute("aria-activedescendant")).toBeNull();
        studio.editor.commands.insertContent("/列表");
        await settle();
        const selected = (): HTMLElement => document.body.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')!;
        expect(dom.getAttribute("aria-controls")).toBe(document.body.querySelector('[role="listbox"]')!.id);
        expect(dom.getAttribute("aria-activedescendant")).toBe(selected().id);
        const first = selected().id;
        press(studio.editor, "ArrowDown");
        await settle();
        expect(selected().id).not.toBe(first);
        expect(dom.getAttribute("aria-activedescendant")).toBe(selected().id);
        press(studio.editor, "Escape");
        await settle();
        expect(dom.getAttribute("aria-activedescendant")).toBeNull();
        expect(dom.getAttribute("aria-controls")).toBeNull();
    });

    it("输入法：组字期间插入 / 不弹，组字结束后弹；输入法按键（isComposing 为假、keyCode 229）不被菜单截走", async () => {
        const studio = openStudio("前文\n\n后文\n");
        await emptyLineAfter(studio.editor, "前文");
        const dom = studio.editor.view.dom;
        dom.dispatchEvent(new CompositionEvent("compositionstart", {bubbles: true}));
        studio.editor.commands.insertContent("、");
        await settle();
        expect(options()).toEqual([]);
        dom.dispatchEvent(new CompositionEvent("compositionend", {bubbles: true}));
        await settle();
        expect(options().length).toBeGreaterThan(0);
        // 输入法的方向键（keyCode 229）归输入法：菜单不拿去移动当前项。
        const current = document.body.querySelector('[role="option"][aria-selected="true"]')!.id;
        const ime = pressIme(dom, "ArrowDown");
        await settle();
        expect(ime.defaultPrevented).toBe(false);
        expect(document.body.querySelector('[role="option"][aria-selected="true"]')!.id).toBe(current);
        press(studio.editor, "ArrowDown");
        await settle();
        expect(document.body.querySelector('[role="option"][aria-selected="true"]')!.id).not.toBe(current);
    });

    it("漏发 compositionend：下一个不在组字中的按键结束组字，菜单照常出现", async () => {
        const studio = openStudio("前文\n\n后文\n");
        await emptyLineAfter(studio.editor, "前文");
        const dom = studio.editor.view.dom;
        dom.dispatchEvent(new CompositionEvent("compositionstart", {bubbles: true}));
        studio.editor.commands.insertContent("/");
        await settle();
        expect(options()).toEqual([]);
        dom.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true, cancelable: true, isComposing: false}));
        await settle();
        expect(options().length).toBeGreaterThan(0);
    });

    it("只读不弹出：变成只读的当下已弹出的菜单也收起", async () => {
        const studio = openStudio("前文\n\n后文\n");
        await emptyLineAfter(studio.editor, "前文");
        studio.editor.commands.insertContent("/");
        await settle();
        expect(options().length).toBeGreaterThan(0);
        await studio.tools.setProps({readonly: true});
        await settle();
        expect(options()).toEqual([]);
        studio.editor.commands.insertContent("/");
        await settle();
        expect(options()).toEqual([]);
    });
});

describe("编辑器实例更换（输出 26b）", () => {
    it("切章重建编辑器后，旧实例上开着的卡片收起，工具条跟着新实例", async () => {
        const first = openStudio("一段文字\n");
        await select(first.editor, "文字");
        await action(first, "link").trigger("click");
        await settle();
        expect(body("[data-editor-link-card]")).not.toBeNull();

        const second = openStudio("**另一章**\n");
        await first.tools.setProps({editor: second.editor});
        await settle();
        expect(body("[data-editor-link-card]")).toBeNull();
        await caretIn(second.editor, "另一章", 1);
        expect(pressed(first, "bold")).toBe("true");
    });
});

describe("方言块微条与注音（输出 26b）", () => {
    it("提示块：光标在里面时出现微条，改标题写进稿子，转为正文去掉提示块", async () => {
        const studio = openStudio("一段文字\n");
        await caretIn(studio.editor, "文字");
        await action(studio, "callout").trigger("click");
        await settle();
        const title = body("[data-dialect-callout-title]");
        expect(title).not.toBeNull();
        await setInput("[data-dialect-callout-title]", "要点");
        expect(studio.md()).toContain("要点");
        await clickBody("[data-dialect-unwrap]");
        expect(studio.md()).toBe("要点\n\n一段文字\n");
    });

    it("提示块标题带首尾空格时：写进文档的是去掉空格的标题，页面不进入“写不出”，输入框里留着作者敲的原串", async () => {
        const studio = openStudio("> [!NOTE] 旧\n> 内容\n");
        await caretIn(studio.editor, "内容", 1);
        await settle();
        await setInput("[data-dialect-callout-title]", " lead ");
        expect(studio.flush()).toBe("flushed");
        expect(studio.md()).toBe("> [!NOTE] lead\n> 内容\n");
        expect((body("[data-dialect-callout-title]") as HTMLInputElement).value).toBe(" lead ");
    });

    it("双语对照：从“更多”里加，微条里填译文写进稿子；取消双语对照去掉块", async () => {
        const studio = openStudio("一段文字\n");
        await caretIn(studio.editor, "文字");
        await chooseFromMenu(studio, "more-menu", "双语对照");
        await settle();
        await setInput("[data-dialect-bilingual-text]", "A line of text");
        expect(studio.md()).toContain("A line of text");
        expect(studio.md()).toContain("一段文字");
        await clickBody("[data-dialect-unwrap]");
        expect(studio.md()).not.toContain("A line of text");
        expect(studio.md()).toContain("一段文字");
    });

    it("注音：选中文字从“更多”里加，填读音应用；再打开留空应用或点移除，去掉注音", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        await chooseFromMenu(studio, "more-menu", "注音");
        await settle();
        expect(body('[data-dialect-editor="ruby"]')).not.toBeNull();
        await setInput("[data-ruby-input]", "wenzi");
        await clickBody("[data-ruby-save]");
        expect(studio.md()).toContain("wenzi");
        expect(studio.md()).toContain("文字");

        await caretIn(studio.editor, "文字", 1);
        await chooseFromMenu(studio, "more-menu", "编辑注音");
        await settle();
        expect((body("[data-ruby-input]") as HTMLInputElement).value).toBe("wenzi");
        await clickBody("[data-ruby-remove]");
        expect(studio.md()).toBe("一段文字\n");
    });

    it("对齐块：触控布局的微条里点右对齐，稿子里的对齐值改了", async () => {
        const studio = openStudio('<align value="center">\n一段文字\n</align>\n', {touch: true});
        await caretIn(studio.editor, "文字");
        await settle();
        const control = body("[data-dialect-align-control]");
        expect(control).not.toBeNull();
        const right = [...control!.querySelectorAll<HTMLElement>("button")].find((button) => button.getAttribute("aria-label") === "右对齐");
        right!.click();
        await settle();
        expect(studio.md()).toBe('<align value="right">\n一段文字\n</align>\n');
    });

    it("编辑器没有焦点时不显示微条", async () => {
        const studio = openStudio('<align value="center">\n一段文字\n</align>\n');
        studio.editor.commands.setTextSelection(positionOf(studio.editor, "文字"));
        await settle();
        expect(body("[data-dialect-align-control]")).toBeNull();
    });
});

/** 在当前焦点元素里打字：真实输入进的是 `document.activeElement`，所以这里也只认它。 */
function typeIntoActive(text: string): void {
    const active = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
    if (active === null || !("value" in active)) throw new Error("焦点不在输入框里");
    active.value = text;
    active.dispatchEvent(new Event("input", {bubbles: true}));
}

describe("浮层打开后输入框直接获得焦点（输出 26b）", () => {
    it("批注卡：Ctrl+Alt+M 打开后焦点在意见框，打的字进卡片而不是稿面", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        press(studio.editor, "m", {ctrlKey: true, altKey: true});
        await settle();
        expect(document.activeElement).toBe(body("[data-comment-input]"));
        typeIntoActive("先打字");
        await settle();
        await clickBody("[data-comment-save]");
        expect(studio.md()).toBe('一段<comment body="先打字">文字</comment>\n');
    });

    it("批注卡：已开着的查看卡点“编辑”切到写模式后，焦点也进意见框", async () => {
        const studio = openStudio('甲<comment body="批语">乙乙</comment>丙\n');
        studio.editor.view.dom.querySelector<HTMLElement>("[data-comment-marker]")!.click();
        await settle();
        expect(body("[data-comment-input]")).toBeNull();
        await clickBody("[data-comment-edit]");
        expect(document.activeElement).toBe(body("[data-comment-input]"));
    });

    it("链接卡：选中文字按 Ctrl+K 后焦点在地址框；没有选区时在显示文字框", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        press(studio.editor, "k", {ctrlKey: true});
        await settle();
        expect(document.activeElement).toBe(body("[data-link-href-input]"));
        press(studio.editor, "Escape");
        await settle();
        await caretIn(studio.editor, "文字", 2);
        await action(studio, "link").trigger("click");
        await settle();
        expect(document.activeElement).toBe(body("[data-link-label-input]"));
    });

    it("注音卡：从“更多”选注音后焦点在读音框", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        await chooseFromMenu(studio, "more-menu", "注音");
        await settle();
        expect(document.activeElement).toBe(body("[data-ruby-input]"));
    });

    it("双语对照：插入后焦点交给微条里的译文框；光标只是移进别的提示块时不抢焦点", async () => {
        const studio = openStudio("一段文字\n\n> [!NOTE] 题\n> 内容\n");
        await caretIn(studio.editor, "一段文字", 1);
        await chooseFromMenu(studio, "more-menu", "双语对照");
        // Tiptap 的 focus() 下一帧才把焦点抢回稿面，微条的聚焦要排在它之后：等到焦点真的落进译文框。
        await vi.waitFor(() => expect(document.activeElement).toBe(body("[data-dialect-bilingual-text]")), WAIT);
        studio.editor.commands.focus();
        await caretIn(studio.editor, "内容", 1);
        await settle();
        expect(body("[data-dialect-callout-title]")).not.toBeNull();
        expect(document.activeElement).not.toBe(body("[data-dialect-callout-title]"));
    });
});

describe("卡片的收起、输入法与锚点（输出 26b）", () => {
    it("点卡片外面与点工具条收起卡片，点卡片里面不收", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        await action(studio, "link").trigger("click");
        await settle();
        const input = body("[data-link-href-input]")!;
        input.dispatchEvent(new Event("pointerdown", {bubbles: true}));
        await settle();
        expect(body("[data-editor-link-card]")).not.toBeNull();
        document.body.dispatchEvent(new Event("pointerdown", {bubbles: true}));
        await settle();
        expect(body("[data-editor-link-card]")).toBeNull();

        await select(studio.editor, "文字");
        await action(studio, "link").trigger("click");
        await settle();
        expect(body("[data-editor-link-card]")).not.toBeNull();
        action(studio, "bold").element.dispatchEvent(new Event("pointerdown", {bubbles: true}));
        await settle();
        expect(body("[data-editor-link-card]")).toBeNull();
    });

    it("注音卡里确认候选词的 Enter（keyCode 229）不提交；真正的 Enter 才提交", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        await chooseFromMenu(studio, "more-menu", "注音");
        await settle();
        await setInput("[data-ruby-input]", "wen");
        const ime = pressIme(body("[data-ruby-input]")!, "Enter");
        await settle();
        expect(ime.defaultPrevented).toBe(false);
        expect(body('[data-dialect-editor="ruby"]')).not.toBeNull();
        expect(studio.md()).toBe("一段文字\n");
        body("[data-ruby-input]")!.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await settle();
        expect(studio.md()).toContain("wen");
    });

    it("链接卡与批注卡里同样：keyCode 229 的 Enter 与 Ctrl+Enter 不提交", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        await action(studio, "link").trigger("click");
        await settle();
        await setInput("[data-link-href-input]", "https://example.com");
        pressIme(body("[data-link-href-input]")!, "Enter");
        await settle();
        expect(body("[data-editor-link-card]")).not.toBeNull();
        expect(studio.md()).toBe("一段文字\n");
        press(studio.editor, "Escape");
        await settle();

        await select(studio.editor, "文字");
        await action(studio, "comment").trigger("click");
        await settle();
        await setInput("[data-comment-input]", "意见");
        const event = new KeyboardEvent("keydown", {key: "Enter", ctrlKey: true, bubbles: true, cancelable: true, isComposing: false});
        Object.defineProperty(event, "keyCode", {value: 229});
        body("[data-comment-input]")!.dispatchEvent(event);
        await settle();
        expect(body("[data-editor-comment-card]")).not.toBeNull();
        expect(studio.md()).toBe("一段文字\n");
    });

    it("双语对照里再从“更多”点一次双语对照：取消，不再多包一层", async () => {
        const studio = openStudio("一段文字\n");
        await caretIn(studio.editor, "文字");
        await chooseFromMenu(studio, "more-menu", "双语对照");
        await settle();
        expect(studio.md()).not.toBe("一段文字\n");
        await chooseFromMenu(studio, "more-menu", "双语对照");
        await settle();
        expect(studio.md()).toBe("一段文字\n");
    });

    it("页面整篇换稿（载入远端草稿）时开着的批注卡收起，写模式里没存的意见随之丢弃", async () => {
        const studio = openStudio('甲<comment body="批语">乙乙</comment>丙\n');
        await caretIn(studio.editor, "乙乙", 1);
        await action(studio, "comment").trigger("click");
        await settle();
        await setInput("[data-comment-input]", "没存的意见");
        expect(body("[data-editor-comment-card]")).not.toBeNull();
        studio.reload("全新内容\n");
        await settle();
        expect(body("[data-editor-comment-card]")).toBeNull();
        expect(studio.editor.getText()).toBe("全新内容");
    });

    it("软键盘弹出后才变大的底部留白：已打开的卡片的锚点现读，不按打开那一刻的值", async () => {
        const editorWrapper = mount(StudioEditor, {props: {modelValue: "一段文字\n"}, attachTo: document.body});
        mounted.push(editorWrapper);
        const editor = (editorWrapper.vm as unknown as {editor: Editor}).editor;
        // happy-dom 没有版面：稿面容器给一个 400 x 600 的窄屏矩形，光标矩形停在 y=500。
        const scroller = document.createElement("div");
        scroller.getBoundingClientRect = () => new DOMRect(0, 0, 400, 600);
        editor.view.coordsAtPos = () => ({left: 10, right: 12, top: 500, bottom: 520});
        const bottomReserve = ref(0);
        const Probe = defineComponent({
            setup(_props, {expose}) {
                const t = useNovelsText();
                expose(useEditorTools({editor: shallowRef<Editor | null>(editor), scroller: shallowRef<HTMLElement | null>(scroller), readonly: ref(false), touch: ref(true), bottomReserve, slashMenuId: "test-slash", t}));
                return () => h("div");
            },
        });
        const probe = mount(Probe, {attachTo: document.body});
        mounted.push(probe);
        const tools = probe.vm as unknown as ReturnType<typeof useEditorTools>;
        await select(editor, "文字");
        tools.runAction("link");
        // 经 `vm` 暴露后 ref 已被解开，类型仍是 ref。
        const anchor = tools.linkAnchor as unknown as {getBoundingClientRect(): DOMRect};
        const before = anchor.getBoundingClientRect().top;
        expect(before).toBe(500);
        bottomReserve.value = 300;
        expect(anchor.getBoundingClientRect().top).toBeLessThan(300);
    });
});

describe("编辑器用 key 真重建（输出 26b）", () => {
    it("重建 StudioEditor：开着的链接卡收起，旧实例上的监听撤净，工具条跟着新实例", async () => {
        const slot = ref(0);
        const docs = ["一段文字\n", "**另一章**\n"];
        const Host = defineComponent({
            setup() {
                const editorRef = shallowRef<{editor: Editor | null} | null>(null);
                return () => [
                    h(StudioEditor, {key: slot.value, ref: editorRef, modelValue: docs[slot.value]!}),
                    h(StudioEditorTools, {editor: editorRef.value?.editor ?? null}),
                ];
            },
        });
        const host = mount(Host, {attachTo: document.body});
        mounted.push(host);
        await settle();
        const first = (host.findComponent(StudioEditor).vm as unknown as {editor: Editor}).editor;
        await select(first, "文字");
        press(first, "k", {ctrlKey: true});
        await settle();
        expect(body("[data-editor-link-card]")).not.toBeNull();

        slot.value = 1;
        await settle();
        const second = (host.findComponent(StudioEditor).vm as unknown as {editor: Editor}).editor;
        expect(second).not.toBe(first);
        expect(body("[data-editor-link-card]")).toBeNull();
        await caretIn(second, "另一章", 1);
        expect(host.get('[data-editor-action="bold"]').attributes("aria-pressed")).toBe("true");
    });
});

describe("两个工具条先后接管同一个编辑器（输出 26b、26f）", () => {
    it("新实例先登记、旧实例后卸载（壳在桌面与手机之间切换的补丁顺序）：稿面的 Ctrl+K 仍打开链接卡", async () => {
        const editorWrapper = mount(StudioEditor, {props: {modelValue: "一段文字\n"}, attachTo: document.body});
        mounted.push(editorWrapper);
        const editor = (editorWrapper.vm as unknown as {editor: Editor}).editor;
        const old = mount(StudioEditorTools, {props: {editor}, attachTo: document.body});
        mounted.push(old);
        const next = mount(StudioEditorTools, {props: {editor}, attachTo: document.body});
        mounted.push(next);
        old.unmount();
        await settle();

        await select(editor, "文字");
        press(editor, "k", {ctrlKey: true});
        await settle();
        expect(body("[data-editor-link-card]")).not.toBeNull();
    });
});

describe("快捷键（输出 26b）", () => {
    it("Ctrl+B、Ctrl+I、Ctrl+Shift+S、Ctrl+E：粗体、斜体、删除线、行内代码", async () => {
        const studio = openStudio("一段文字\n");
        for (const [init, key, pattern] of [
            [{ctrlKey: true}, "b", /一段\*\*文字\*\*\n/u],
            [{ctrlKey: true}, "i", /一段[*_]文字[*_]\n/u],
            [{ctrlKey: true, shiftKey: true}, "s", /一段~~文字~~\n/u],
            [{ctrlKey: true}, "e", /一段`文字`\n/u],
        ] as const) {
            await select(studio.editor, "文字");
            press(studio.editor, key, init);
            expect(studio.md()).toMatch(pattern);
            press(studio.editor, key, init);
            expect(studio.md()).toBe("一段文字\n");
        }
    });

    it("Ctrl+K 打开链接卡；Ctrl+Alt+M 在选中文字时打开批注卡；卡片开着时 Esc 先关卡片", async () => {
        const studio = openStudio("一段文字\n");
        await select(studio.editor, "文字");
        const link = press(studio.editor, "k", {ctrlKey: true});
        expect(link.defaultPrevented).toBe(true);
        await settle();
        expect(body("[data-editor-link-card]")).not.toBeNull();
        const escape = press(studio.editor, "Escape");
        expect(escape.defaultPrevented).toBe(true);
        await settle();
        expect(body("[data-editor-link-card]")).toBeNull();

        await select(studio.editor, "文字");
        press(studio.editor, "m", {ctrlKey: true, altKey: true});
        await settle();
        expect(body("[data-editor-comment-card]")).not.toBeNull();
    });

    it("只读：快捷键不打开卡片", async () => {
        const studio = openStudio("一段文字\n", {readonly: true});
        await select(studio.editor, "文字");
        press(studio.editor, "k", {ctrlKey: true});
        await settle();
        expect(body("[data-editor-link-card]")).toBeNull();
    });
});
