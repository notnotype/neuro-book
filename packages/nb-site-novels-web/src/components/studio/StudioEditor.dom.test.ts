/**
 * 写作台编辑器宿主（`docs/specs/site/novels.md` 输出 26a、26c）：真实的方言语言、真实的编解码器与 TipTap，只有浏览器环境是 happy-dom。
 * 输入法组字的真实顺序、真机粘贴的剪贴板内容在 e2e 与真机里看；这里按它们的事件形状逐类对照。
 */
import {mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";
import {markdownEditingActions} from "@notnotype/nb-markdown/editor";
import {markdownRef} from "@notnotype/nb-markdown/locales";
import {defaultTextPort} from "@notnotype/nb-ui/text-port";
import {Slice} from "@tiptap/pm/model";
import type {Editor} from "@tiptap/core";
import {afterEach, describe, expect, it, vi} from "vitest";

import StudioEditor from "./StudioEditor.vue";
import {sanitizePastedHtml} from "./editor-language";
import {WORD_COUNT_DEBOUNCE_MS} from "./editor-model";
import type {StudioEditorFlushResult, StudioEditorStats} from "./editor-model";

const mounted: VueWrapper[] = [];

/** 写出靠真实的 150 ms 与 300 ms 计时器：机器负载高时缺省的 1000 ms 不够，只放宽等待上限，不改被测的节奏。 */
const WAIT = {timeout: 10_000};

afterEach(() => {
    for (const wrapper of mounted.splice(0)) if (wrapper.exists()) wrapper.unmount();
});

/** 含 html 块、图片、脚注、数学、批注的章节：站点语言读不懂的写法都要原字节留着。 */
const RICH = [
    "# 第一章",
    "",
    "正文段落，含<comment body=\"这句要改\">被批注文字</comment>与**粗体**。",
    "",
    "<html>",
    "<div class=\"card\">状态面板</div>",
    "</html>",
    "",
    "![江面](https://example.com/river.png)",
    "",
    "脚注引用[^1]，行内数学 $a+b=c$。",
    "",
    "$$",
    "x^2 + y^2 = z^2",
    "$$",
    "",
    "[^1]: 脚注的内容",
    "",
    "尾段。",
    "",
].join("\n");

interface Opened {
    readonly wrapper: VueWrapper;
    readonly editor: Editor;
    readonly texts: string[];
    readonly stats: StudioEditorStats[];
    /** 与 `stats` 一一对应：每次收到的时刻（毫秒）。 */
    readonly times: number[];
    readonly notices: string[];
    flush(): StudioEditorFlushResult;
    reload(text: string): void;
    settled(): Promise<void>;
    isComposing(): boolean;
}

function open(modelValue: string): Opened {
    const texts: string[] = [];
    const stats: StudioEditorStats[] = [];
    const times: number[] = [];
    const notices: string[] = [];
    const wrapper = mount(StudioEditor, {
        props: {
            modelValue,
            "onUpdate:modelValue": (text: string) => texts.push(text),
            onStats: (next: StudioEditorStats) => {
                stats.push(next);
                times.push(performance.now());
            },
            onNotice: (message: string) => notices.push(message),
        },
        attachTo: document.body,
    });
    mounted.push(wrapper);
    const root = wrapper.get("[data-studio-editor-body]").element as HTMLElement & {editor: Editor};
    const exposed = wrapper.vm as unknown as {flush(): StudioEditorFlushResult; reload(text: string): void; settled(): Promise<void>; isComposing(): boolean};
    return {wrapper, editor: root.editor, texts, stats, times, notices, flush: () => exposed.flush(), reload: (text) => exposed.reload(text), settled: () => exposed.settled(), isComposing: () => exposed.isComposing()};
}

/** 稿面获得、失去焦点（happy-dom 里 `commands.blur()` 不触发事件，直接发 Tiptap 听的 DOM 事件）。 */
function focusEditor(editor: Editor): void {
    editor.view.dom.dispatchEvent(new FocusEvent("focus"));
}
function blurEditor(editor: Editor): void {
    editor.view.dom.dispatchEvent(new FocusEvent("blur"));
}

/** 文档里第一处这段文字的位置。 */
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

/** 作者改了一处：在这段文字前插入文字。 */
function typeBefore(editor: Editor, needle: string, text: string): void {
    editor.view.dispatch(editor.state.tr.insertText(text, positionOf(editor, needle)));
}

const lastStats = (opened: Opened): StudioEditorStats => opened.stats.at(-1)!;

describe("读入与写出（输出 26a）", () => {
    it("读入后什么都没改：不交出新稿，立即写出也是原字节", () => {
        const opened = open(RICH);
        expect(opened.flush()).toBe("flushed");
        expect(opened.texts).toEqual([]);
        expect(lastStats(opened).unwritable).toBe(false);
    });

    it("改一处之后交出的稿子只有那一处不同：html 块、图片、脚注、数学、批注的字节不变", async () => {
        const opened = open(RICH);
        typeBefore(opened.editor, "尾段", "新增");
        // 停手之前不交出。
        expect(opened.texts).toEqual([]);
        await vi.waitFor(() => expect(opened.texts).toEqual([RICH.replace("尾段。", "新增尾段。")]), WAIT);
    });

    it("页面接着给回同一份文字时不重读；给了别的文字就整篇换成它，且不进撤销栈", async () => {
        const opened = open(RICH);
        const before = opened.editor.state.doc;
        await opened.wrapper.setProps({modelValue: RICH});
        expect(opened.editor.state.doc).toBe(before);

        await opened.wrapper.setProps({modelValue: "全新的一章\n"});
        expect(opened.editor.getText()).toContain("全新的一章");
        expect(opened.editor.can().undo()).toBe(false);
        expect(opened.texts).toEqual([]);
    });

    it("reload(text) 与页面换稿同样：换成新稿、不进撤销栈、不触发 update:modelValue，之后的编辑照新稿的原字节写出", async () => {
        const opened = open("旧稿\n");
        opened.reload(RICH);
        expect(opened.editor.getText()).toContain("状态面板");
        expect(opened.editor.can().undo()).toBe(false);
        typeBefore(opened.editor, "尾段", "新增");
        await vi.waitFor(() => expect(opened.texts).toEqual([RICH.replace("尾段。", "新增尾段。")]), WAIT);
    });
});

describe("交出稿子之后的回声与离开前的补写（输出 26a、26d）", () => {
    it("页面把编辑器交出的新稿原样回给 modelValue：不重读；回声到达前作者又打的字不丢", async () => {
        const opened = open(RICH);
        typeBefore(opened.editor, "尾段", "甲");
        expect(opened.flush()).toBe("flushed");
        expect(opened.texts).toHaveLength(1);
        // 页面异步回声：回声到达前作者又打了一个字。
        typeBefore(opened.editor, "尾段", "乙");
        const during = opened.editor.state.doc;
        await opened.wrapper.setProps({modelValue: opened.texts[0]});
        expect(opened.editor.state.doc).toBe(during);
        expect(opened.editor.getText()).toContain("甲乙尾段");
        expect(opened.flush()).toBe("flushed");
        expect(opened.texts).toEqual([RICH.replace("尾段。", "甲尾段。"), RICH.replace("尾段。", "甲乙尾段。")]);
    });

    it("写出被接受后新建的块带着回填的写法，再改别处时它写回同样的字节", () => {
        const opened = open("前文\n\n- 甲\n- 乙\n");
        const {editor} = opened;
        editor.commands.setTextSelection(1);
        editor.commands.toggleBold();
        editor.commands.insertContent([{type: "bulletList", content: [{type: "listItem", content: [{type: "paragraph", content: [{type: "text", text: "新项", marks: [{type: "bold"}]}]}]}]}]);
        const boldStyles = (): unknown[] => {
            const found: unknown[] = [];
            editor.state.doc.descendants((node) => {
                for (const mark of node.marks) if (mark.type.name === "bold") found.push(mark.attrs.markdown);
            });
            return found;
        };
        expect(boldStyles()).toEqual([null]);
        expect(opened.flush()).toBe("flushed");
        expect(opened.texts).toEqual(["- **新项**\n\n前文\n\n- 甲\n- 乙\n"]);
        expect(boldStyles()).toEqual(["**"]);
        typeBefore(editor, "乙", "丙");
        expect(opened.flush()).toBe("flushed");
        expect(opened.texts.at(-1)).toBe("- **新项**\n\n前文\n\n- 甲\n- 丙乙\n");
    });

    it("卸载前补写：打字后立即卸载，不等停手计时器", () => {
        const opened = open(RICH);
        typeBefore(opened.editor, "尾段", "新增");
        expect(opened.texts).toEqual([]);
        opened.wrapper.unmount();
        expect(opened.texts).toEqual([RICH.replace("尾段。", "新增尾段。")]);
    });

    it("失焦立即写出", () => {
        const opened = open(RICH);
        focusEditor(opened.editor);
        typeBefore(opened.editor, "尾段", "新增");
        expect(opened.texts).toEqual([]);
        blurEditor(opened.editor);
        expect(opened.texts).toEqual([RICH.replace("尾段。", "新增尾段。")]);
    });

    it("只读：可写时的待写改动在变成只读的当下交出；只读后不可编辑，写不出的改动仍报 unwritable；切回可写后照常", async () => {
        const opened = open(RICH);
        typeBefore(opened.editor, "尾段", "新增");
        await opened.wrapper.setProps({readonly: true});
        expect(opened.texts).toEqual([RICH.replace("尾段。", "新增尾段。")]);
        expect(opened.editor.isEditable).toBe(false);
        expect(opened.flush()).toBe("flushed");
        await opened.wrapper.setProps({readonly: false});
        expect(opened.editor.isEditable).toBe(true);
        typeBefore(opened.editor, "尾段", "再");
        expect(opened.flush()).toBe("flushed");
        expect(opened.texts).toHaveLength(2);
    });
});

/** 经 ProseMirror 的 `handleTextInput` 逐字打字：输入规则（`---` 变分割线、frontmatter）只在这条入口上触发，直接改文档触发不了。 */
function typeText(editor: Editor, text: string): void {
    const view = editor.view;
    for (const char of text) {
        const {from, to} = view.state.selection;
        const handled = view.someProp("handleTextInput", (handle) => handle(view, from, to, char, () => view.state.tr.insertText(char, from, to)));
        if (handled !== true) view.dispatch(view.state.tr.insertText(char, from, to));
    }
}

describe("不带 frontmatter（输出 26a）", () => {
    it("第一块空段落里打 ---：成为分割线，写出的稿子没有 frontmatter（作者拿 --- 当场景分隔）", async () => {
        const opened = open("\n");
        opened.editor.commands.setTextSelection(1);
        typeText(opened.editor, "---");
        expect(opened.editor.state.doc.attrs.frontmatter ?? null).toBeNull();
        expect(opened.editor.state.doc.firstChild?.type.name).toBe("horizontalRule");
        expect(opened.flush()).toBe("flushed");
        expect(opened.texts).toHaveLength(1);
        expect(opened.texts[0]).not.toMatch(/^---\n---\n/u);
        expect(opened.texts[0]).toMatch(/^---\n/u);
    });

    it("稿子以 ---\\nx\\n--- 开头：读入后不拆成属性，改别处时这三行的字节不变", async () => {
        const source = "---\nx\n---\n\n正文\n";
        const opened = open(source);
        expect(opened.editor.state.doc.attrs.frontmatter ?? null).toBeNull();
        expect(opened.flush()).toBe("flushed");
        expect(opened.texts).toEqual([]);
        typeBefore(opened.editor, "正文", "新增");
        expect(opened.flush()).toBe("flushed");
        expect(opened.texts).toHaveLength(1);
        expect(opened.texts[0]!.startsWith("---\nx\n---\n")).toBe(true);
        expect(opened.texts[0]).toContain("新增正文");
    });
});

describe("不提供图片入口（输出 26a）", () => {
    it("打 ![替代](地址) 只是纯文字，不插入图片节点", () => {
        const opened = open("\n");
        opened.editor.commands.setTextSelection(1);
        typeText(opened.editor, "![a](https://a.example/x.png)");
        let images = 0;
        opened.editor.state.doc.descendants((node) => void (images += node.type.name === "image" ? 1 : 0));
        expect(images).toBe(0);
        expect(opened.editor.state.doc.textContent).toBe("![a](https://a.example/x.png)");
    });
});

describe("写不出 Markdown（输出 26a）", () => {
    /** 段首是会开启 HTML 块的原样片段：读回会成为别的块，哪一级写法都写不出。 */
    function breakDocument(editor: Editor): void {
        const {schema} = editor;
        const broken = schema.nodes.paragraph!.create(null, [schema.nodes.rawInline!.create({raw: "<div>"}), schema.text("文字")]);
        editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, broken));
    }

    it("真实的 codec 写不出时：不交出任何稿子（更不交出上一版）、置 unwritable；作者改回能写出的文档后恢复", async () => {
        const opened = open(RICH);
        typeBefore(opened.editor, "尾段", "新增");
        await vi.waitFor(() => expect(opened.texts).toHaveLength(1), WAIT);

        breakDocument(opened.editor);
        await vi.waitFor(() => expect(lastStats(opened).unwritable).toBe(true), WAIT);
        expect(opened.texts).toHaveLength(1);
        expect(opened.wrapper.get("[data-studio-editor]").classes()).toContain("se--unwritable");
        expect(opened.flush()).toBe("unwritable");

        opened.editor.commands.undo();
        await vi.waitFor(() => expect(lastStats(opened).unwritable).toBe(false), WAIT);
        expect(opened.flush()).toBe("flushed");
    });

    it("写不出之后页面换稿：恢复为可写", () => {
        const opened = open(RICH);
        breakDocument(opened.editor);
        expect(opened.flush()).toBe("unwritable");
        expect(lastStats(opened).unwritable).toBe(true);
        opened.reload("换稿\n");
        expect(lastStats(opened).unwritable).toBe(false);
    });
});

describe("组字期间（输出 26d 顺延的部分）", () => {
    it("组字期间不写出，组字结束后补写", async () => {
        const opened = open(RICH);
        const dom = opened.editor.view.dom;
        dom.dispatchEvent(new Event("compositionstart"));
        typeBefore(opened.editor, "尾段", "新增");
        // 不按固定时长等“没写出”：改走同一条写出路径上结果看得见的动作，立即写出也被顺延。
        expect(opened.flush()).toBe("composing");
        expect(opened.isComposing()).toBe(true);
        expect(opened.texts).toEqual([]);

        dom.dispatchEvent(new Event("compositionend"));
        await vi.waitFor(() => expect(opened.texts).toEqual([RICH.replace("尾段。", "新增尾段。")]), WAIT);
    });

    it("settled() 在组字结束后放行，文字没变（组字被取消）也有这个信号；之后 flush 不再是 composing", async () => {
        const opened = open(RICH);
        const dom = opened.editor.view.dom;
        await expect(opened.settled()).resolves.toBeUndefined();
        dom.dispatchEvent(new Event("compositionstart"));
        let released = false;
        const waiting = opened.settled().then(() => (released = true));
        await Promise.resolve();
        expect(released).toBe(false);
        dom.dispatchEvent(new Event("compositionend"));
        await waiting;
        expect(opened.flush()).toBe("flushed");
        expect(opened.texts).toEqual([]);
    });

    it("没收到 compositionend 也不会卡死：下一次不在组字中的按键复位，失焦时直接写出", async () => {
        const opened = open(RICH);
        const dom = opened.editor.view.dom;
        dom.dispatchEvent(new Event("compositionstart"));
        typeBefore(opened.editor, "尾段", "新增");
        expect(opened.flush()).toBe("composing");
        dom.dispatchEvent(new KeyboardEvent("keydown", {key: "a", isComposing: true}));
        expect(opened.isComposing()).toBe(true);
        dom.dispatchEvent(new KeyboardEvent("keydown", {key: "a", isComposing: false}));
        expect(opened.isComposing()).toBe(false);
        expect(opened.flush()).toBe("flushed");
        expect(opened.texts).toEqual([RICH.replace("尾段。", "新增尾段。")]);

        dom.dispatchEvent(new Event("compositionstart"));
        focusEditor(opened.editor);
        typeBefore(opened.editor, "尾段", "再");
        blurEditor(opened.editor);
        expect(opened.texts).toHaveLength(2);
        expect(opened.isComposing()).toBe(false);
    });

    it("卸载时组字中的稿子也交出", () => {
        const opened = open(RICH);
        opened.editor.view.dom.dispatchEvent(new Event("compositionstart"));
        typeBefore(opened.editor, "尾段", "新增");
        opened.wrapper.unmount();
        expect(opened.texts).toEqual([RICH.replace("尾段。", "新增尾段。")]);
    });
});

describe("字数与上限（输出 26c）", () => {
    it("字数与发布时的口径一致：被批注的正文计入，批注意见不计", () => {
        const text = "甲乙丙<comment body=\"这条意见写得很长很长很长\">被批注文字</comment>丁戊。\n";
        const opened = open(text);
        expect(lastStats(opened).wordCount).toBe(countWords(text, BUILTIN_DIALECT_TABLE));
        expect(lastStats(opened).wordCount).toBe(countWords("甲乙丙被批注文字丁戊。\n", BUILTIN_DIALECT_TABLE));
        expect(lastStats(opened).commentCount).toBe(1);
    });

    it("打字时字数延后算：停手写出后先报码点与批注数，再过一会儿补字数", async () => {
        const opened = open("一二三\n");
        const before = countWords("一二三\n", BUILTIN_DIALECT_TABLE);
        const after = countWords("四五六七一二三\n", BUILTIN_DIALECT_TABLE);
        expect(lastStats(opened).wordCount).toBe(before);
        typeBefore(opened.editor, "一二三", "四五六七");
        await vi.waitFor(() => expect(lastStats(opened).wordCount).toBe(after), WAIT);
        // 按事件的先后看：先有“码点已是新的、字数还是旧的”那一次，再有字数补上的那一次。
        const sequence = opened.stats.map((stats) => `${stats.codePointCount}/${stats.wordCount}`);
        expect(sequence.slice(-2)).toEqual([`${"四五六七一二三\n".length}/${before}`, `${"四五六七一二三\n".length}/${after}`]);
        // 计时器不会提前触发，所以间隔不足说明字数是同步算的。
        expect(opened.times.at(-1)! - opened.times.at(-2)!).toBeGreaterThanOrEqual(WORD_COUNT_DEBOUNCE_MS / 2);
    });

    it("按码点数上限：100,000 个以内不超，100,001 个超；两个 UTF-16 单元的字按一个算", () => {
        expect(lastStats(open("字".repeat(100_000))).overLimit).toBe(false);
        expect(lastStats(open("字".repeat(100_001))).overLimit).toBe(true);
        const astral = open("𠮷".repeat(60_000));
        expect(lastStats(astral).codePointCount).toBe(60_000);
        expect(lastStats(astral).overLimit).toBe(false);
    });
});

describe("界面文字", () => {
    it("站点没有注入翻译端口：编辑器带来的 nb-markdown 目录登记进了缺省端口，悬停提示等文字翻得出，不显示键名", () => {
        open("一\n");
        expect(defaultTextPort().t(markdownRef("chip.reference", {label: "甲"}))).toBe("引用：甲");
    });
});

describe("粘贴与链接（输出 26a）", () => {
    const PNG = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "shot.png", {type: "image/png"});

    /** 走 ProseMirror 的粘贴入口：返回有没有人接手，以及 `preventDefault` 调了几次。 */
    function paste(editor: Editor, pasted: {files?: File[]; text?: string; html?: string}): {handled: boolean; prevented: number} {
        let prevented = 0;
        const event = {
            clipboardData: {
                files: pasted.files ?? [],
                getData: (type: string) => (type === "text/plain" ? pasted.text ?? "" : type === "text/html" ? pasted.html ?? "" : ""),
            },
            preventDefault: () => {
                prevented += 1;
            },
        } as unknown as ClipboardEvent;
        const {view} = editor;
        const handled = view.someProp("handlePaste", (handle) => handle(view, event, Slice.empty)) === true;
        return {handled, prevented};
    }

    const hasImage = (editor: Editor): boolean => JSON.stringify(editor.getJSON()).includes("\"type\":\"image\"");

    it("只有图片（截图、从文件管理器复制文件）的粘贴被拦下，文档不变并提示作者", () => {
        const opened = open("前文\n");
        const before = opened.editor.state.doc;
        expect(paste(opened.editor, {files: [PNG]})).toEqual({handled: true, prevented: 1});
        expect(paste(opened.editor, {files: [PNG], text: "shot.png"})).toEqual({handled: true, prevented: 1});
        expect(paste(opened.editor, {files: [PNG], text: "/home/林/图/shot.png"})).toEqual({handled: true, prevented: 1});
        expect(opened.editor.state.doc).toBe(before);
        expect(opened.notices).toHaveLength(3);
    });

    it("拖进来的图片文件被拦下并提示；别的文件也拦下默认动作（不然浏览器离开页面）但不提示；拖文字不受影响", () => {
        const opened = open("前文\n");
        const {view} = opened.editor;
        let prevented = 0;
        const drop = (files: File[]): boolean => view.someProp("handleDrop", (handle) => handle(view, {dataTransfer: {files, types: files.length > 0 ? ["Files"] : ["text/plain"]}, preventDefault: () => (prevented += 1)} as unknown as DragEvent, Slice.empty, false)) === true;
        expect(drop([PNG])).toBe(true);
        expect(prevented).toBe(1);
        expect(opened.notices).toHaveLength(1);
        expect(drop([new File(["x"], "第一章.docx", {type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"})])).toBe(true);
        expect(prevented).toBe(2);
        expect(opened.notices).toHaveLength(1);
        expect(drop([])).toBe(false);
        expect(prevented).toBe(2);
    });

    it("只读时 ProseMirror 不处理拖放：落在稿面上的文件仍被拦下默认动作", async () => {
        const opened = open("前文\n");
        await opened.wrapper.setProps({readonly: true});
        const dropEvent = (files: File[]): Event => {
            const event = new Event("drop", {bubbles: true, cancelable: true});
            Object.defineProperty(event, "dataTransfer", {value: {files, types: files.length > 0 ? ["Files"] : []}});
            return event;
        };
        const withFile = dropEvent([new File(["x"], "第一章.pdf", {type: "application/pdf"})]);
        opened.editor.view.dom.dispatchEvent(withFile);
        expect(withFile.defaultPrevented).toBe(true);
        const plain = dropEvent([]);
        opened.editor.view.dom.dispatchEvent(plain);
        expect(plain.defaultPrevented).toBe(false);
    });

    it("图文混排的粘贴放行，HTML 里的 <img> 只留替代文字", () => {
        const opened = open("前文\n");
        expect(paste(opened.editor, {files: [PNG], text: "说明文字", html: "<p>说明文字<img src=\"https://example.com/a.png\"></p>"}).handled).toBe(false);
        expect(opened.notices).toHaveLength(1);

        opened.editor.view.pasteHTML("<p>前<img src=\"https://example.com/a.png\" alt=\"图说\">后</p>");
        expect(hasImage(opened.editor)).toBe(false);
        expect(opened.editor.getText()).toContain("前图说后");
    });

    it("粘贴的链接只认 http、https、mailto：javascript: 与引用地址落成纯文字", () => {
        const opened = open("\n");
        const marks = (): string[] => {
            const found: string[] = [];
            opened.editor.state.doc.descendants((node) => {
                for (const mark of node.marks) if (mark.type.name === "link") found.push(String(mark.attrs.href));
            });
            return found;
        };
        opened.editor.view.pasteHTML("<p><a href=\"javascript:alert(1)\">点我</a> <a href=\"JaVa\nScript:alert(2)\">再点</a> <a href=\"paragraph://41.20\">出处</a></p>");
        expect(marks()).toEqual([]);
        expect(opened.editor.getText()).toContain("点我");

        opened.editor.view.pasteHTML("<p><a href=\"https://example.com/a\">站内</a> <a href=\"mailto:a@example.com\">邮件</a></p>");
        expect(marks()).toEqual(["https://example.com/a", "mailto:a@example.com"]);
    });

    it("粘贴清洗本身就去掉名单外的链接（编辑器的白名单之外再一层）：字留着，名单内的地址保留", () => {
        const cleaned = sanitizePastedHtml("<p><a href=\"javascript:alert(1)\">甲</a><a href=\"paragraph://1\">乙</a><a href=\"/rel\">丙</a><a href=\"https://a.example/\">丁</a></p>");
        expect(cleaned).toBe("<p>甲乙丙<a href=\"https://a.example/\">丁</a></p>");
    });

    it("命令也设不上不允许的链接", () => {
        const opened = open("一句话\n");
        opened.editor.commands.selectAll();
        expect(opened.editor.commands.setLink({href: "javascript:alert(1)"})).toBe(false);
        expect(opened.editor.commands.setLink({href: "paragraph://41.20"})).toBe(false);
        expect(opened.editor.commands.setLink({href: "https://example.com"})).toBe(true);
    });

    describe("nb-markdown 自己的链接动作（工具条与链接卡用它，不经 Tiptap 的 setLink）", () => {
        const linkHrefs = (editor: Editor): string[] => {
            const found: string[] = [];
            editor.state.doc.descendants((node) => {
                for (const mark of node.marks) if (mark.type.name === "link") found.push(String(mark.attrs.href));
            });
            return found;
        };
        const link = (editor: Editor, href: string, label?: string): boolean => markdownEditingActions.link!.run(editor, {href, label});

        it("选中文字设 ftp、paragraph、file 地址：动作返回 false，文档不变；设 https 通过", () => {
            const opened = open("一句话\n");
            for (const href of ["ftp://example.com/a", "paragraph://41.20", "file:///etc/passwd"]) {
                opened.editor.commands.selectAll();
                const before = opened.editor.state.doc;
                const ran = link(opened.editor, href);
                expect({href, ran, links: linkHrefs(opened.editor), same: opened.editor.state.doc === before}).toEqual({href, ran: false, links: [], same: true});
            }
            opened.editor.commands.selectAll();
            expect(link(opened.editor, "https://example.com/")).toBe(true);
            expect(linkHrefs(opened.editor)).toEqual(["https://example.com/"]);
        });

        it("光标处插入链接文字的写法同样被拒；改已有链接的地址不能改成不允许的", () => {
            const opened = open("一句话\n");
            opened.editor.commands.setTextSelection(1);
            const before = opened.editor.state.doc;
            link(opened.editor, "ftp://example.com/a", "标签");
            expect(opened.editor.state.doc).toBe(before);

            opened.editor.commands.selectAll();
            link(opened.editor, "https://example.com/");
            opened.editor.commands.setTextSelection(2);
            link(opened.editor, "ftp://example.com/a");
            expect(linkHrefs(opened.editor)).toEqual(["https://example.com/"]);
            link(opened.editor, "mailto:a@example.com");
            expect(linkHrefs(opened.editor)).toEqual(["mailto:a@example.com"]);
        });

        it("读入的旧链接不受影响：删掉它再撤销，仍然是原来的链接", async () => {
            const source = "旧[出处](paragraph://41.20)。\n";
            const opened = open(source);
            expect(linkHrefs(opened.editor)).toEqual(["paragraph://41.20"]);
            opened.editor.commands.selectAll();
            opened.editor.commands.deleteSelection();
            expect(linkHrefs(opened.editor)).toEqual([]);
            opened.editor.commands.undo();
            expect(linkHrefs(opened.editor)).toEqual(["paragraph://41.20"]);
            expect(opened.flush()).toBe("flushed");
            // 撤销回到读入的文字，没有新稿要交出。
            expect(opened.texts).toEqual([]);
            opened.reload("换稿[出处](ftp://x/y)\n");
            expect(linkHrefs(opened.editor)).toEqual(["ftp://x/y"]);
        });
    });

    it("读入的不规范链接在稿面与复制出的内容里不带地址；纯文字网址与打字也造不出名单外的链接", () => {
        const opened = open("旧[出处](paragraph://41.20)与[坏](javascript:alert(1))。\n");
        const {view} = opened.editor;
        expect([...view.dom.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"))).toEqual(["", ""]);
        opened.editor.commands.selectAll();
        const copied = view.serializeForClipboard(opened.editor.state.selection.content());
        expect(`${copied.dom.innerHTML}\n${copied.text}`).not.toMatch(/javascript:|paragraph:/u);

        const blank = open("\n");
        blank.editor.view.pasteText("ftp://example.com/a");
        typeText(blank.editor, " [甲](javascript:alert(1)) ");
        expect(JSON.stringify(blank.editor.getJSON())).not.toContain("\"type\":\"link\"");
        expect(blank.editor.getText()).toContain("ftp://example.com/a");
    });

    it("读入的草稿里已有的不规范链接照样原字节写回", async () => {
        const source = "旧[出处](paragraph://41.20)与[坏](javascript:alert(1))。\n\n尾。\n";
        const opened = open(source);
        typeBefore(opened.editor, "尾", "新");
        await vi.waitFor(() => expect(opened.texts).toEqual([source.replace("尾。", "新尾。")]), WAIT);
    });
});
