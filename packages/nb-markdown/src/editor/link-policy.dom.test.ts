/**
 * 链接的协议白名单（扩展组的 `linkProtocols`）：名单外的地址经哪条路都进不了文档，也不从页面与剪贴板带出去；不给名单时照旧。
 * 真实的内置语言、编解码器与 TipTap。
 */
import {Editor} from "@tiptap/core";
import {EditorState} from "@tiptap/pm/state";
import {afterEach, describe, expect, it} from "vitest";

import {defaultChipEnv} from "../chip/chip";
import {codecFor} from "../language/codec/codec";
import {defaultMarkdownLanguage} from "../language/syntax";
import {markdownEditingActions} from "./editing-actions";
import {isAllowedHref, MARKDOWN_HOST_TRANSACTION} from "./link-policy";
import {createMarkdownEditorExtensions} from "./markdown-editor-extensions";

const PROTOCOLS = ["http", "https", "mailto"];
const language = defaultMarkdownLanguage();
const editors: Editor[] = [];

afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
});

function open(source: string, linkProtocols?: ReadonlyArray<string>): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = new Editor({element, extensions: createMarkdownEditorExtensions({language, placeholder: "", host: {base: () => null, assets: null, chips: defaultChipEnv}, commentMarkerLabel: null, ...(linkProtocols === undefined ? {} : {linkProtocols})})});
    editors.push(editor);
    const read = codecFor(editor.schema, language).read(source);
    // 同宿主的读入：整篇换状态，不经事务。
    editor.view.updateState(EditorState.create({doc: read.doc, plugins: editor.state.plugins}));
    return editor;
}

function hrefs(editor: Editor): string[] {
    const found: string[] = [];
    editor.state.doc.descendants((node) => {
        for (const mark of node.marks) if (mark.type.name === "link") found.push(String(mark.attrs.href));
    });
    return found;
}

/** 页面上各个链接元素实际带的地址。 */
const rendered = (editor: Editor): string[] => [...editor.view.dom.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href") ?? "");

/** 走键盘输入的路径，输入规则按它触发。 */
function type(editor: Editor, text: string): void {
    for (const char of text) {
        const {from, to} = editor.state.selection;
        const handled = editor.view.someProp("handleTextInput", (handle) => handle(editor.view, from, to, char, () => editor.state.tr.insertText(char, from, to)));
        if (handled !== true) editor.view.dispatch(editor.state.tr.insertText(char, from, to));
    }
}

const link = (editor: Editor, href: string): boolean => markdownEditingActions.link!.run(editor, {href});

const BAD = ["javascript:alert(1)", "paragraph://41.20", "ftp://example.com/a", "file:///etc/passwd", "//evil.example/a", "/a", "#x", "example.com"];

describe("地址判定", () => {
    it("只认名单里协议的绝对地址", () => {
        const allowed = ["https://a.example/x", "HTTPS://A.example", " https://a.example", "http://x", "mailto:a@b.example"];
        const refused = [...BAD, "a/b.md", "JaVa\nScript:alert(1)", "\u0000javascript:alert(1)", "java\u007fscript:alert(1)", "data:text/html,x", "vbscript:x", "", "   "];
        expect(allowed.filter((href) => !isAllowedHref(href, PROTOCOLS))).toEqual([]);
        expect(refused.filter((href) => isAllowedHref(href, PROTOCOLS))).toEqual([]);
        expect(isAllowedHref(null, PROTOCOLS)).toBe(false);
        expect(isAllowedHref(undefined, PROTOCOLS)).toBe(false);
        expect(isAllowedHref("https://a.example", [])).toBe(false);
    });

    it("名单不能放开执行类方案", () => {
        expect(isAllowedHref("javascript:alert(1)", ["javascript"])).toBe(false);
        expect(isAllowedHref("data:text/html,x", ["data"])).toBe(false);
    });
});

describe("给了 linkProtocols", () => {
    it("编辑动作 link：名单外返回 false、文档不变；名单内写上", () => {
        const editor = open("一句话\n", PROTOCOLS);
        for (const href of BAD) {
            editor.commands.selectAll();
            const before = editor.state.doc;
            expect({href, ran: link(editor, href), same: editor.state.doc === before}).toEqual({href, ran: false, same: true});
        }
        editor.commands.selectAll();
        expect(link(editor, "mailto:a@b.example")).toBe(true);
        expect(hrefs(editor)).toEqual(["mailto:a@b.example"]);
    });

    it("命令 setLink 返回 false", () => {
        const editor = open("一句话\n", PROTOCOLS);
        editor.commands.selectAll();
        expect(editor.commands.setLink({href: "ftp://example.com/a"})).toBe(false);
        expect(editor.commands.setLink({href: "https://a.example/"})).toBe(true);
    });

    it("绕过链接命令直接写标记（setMark、插入带标记的内容、给图片节点加标记）：事务整笔被拒", () => {
        const editor = open("一句话 ![图](a.png)\n", PROTOCOLS);
        const before = editor.state.doc;
        editor.commands.setTextSelection({from: 1, to: 4});
        editor.commands.setMark("link", {href: "ftp://example.com/a"});
        editor.commands.insertContent({type: "text", text: "插入", marks: [{type: "link", attrs: {href: "paragraph://1"}}]});
        let image = -1;
        editor.state.doc.descendants((node, pos) => {
            if (node.type.name === "image") image = pos;
        });
        expect(image).toBeGreaterThan(0);
        editor.view.dispatch(editor.state.tr.addNodeMark(image, editor.schema.marks.link!.create({href: "javascript:alert(1)"})));
        expect(editor.state.doc.eq(before)).toBe(true);
    });

    it("粘贴 HTML：名单外的链接落成纯文字，字还在", () => {
        const editor = open("\n", PROTOCOLS);
        editor.view.pasteHTML("<p><a href=\"javascript:alert(1)\">甲</a><a href=\"JaVa\nScript:alert(2)\">乙</a><a href=\"paragraph://1\">丙</a><a href=\"/rel\">丁</a></p>");
        expect(editor.getText()).toContain("甲乙丙丁");
        expect(hrefs(editor)).toEqual([]);
        editor.view.pasteHTML("<p><a href=\"https://a.example/\">好</a></p>");
        expect(hrefs(editor)).toEqual(["https://a.example/"]);
    });

    it("粘贴纯文字网址（粘贴规则）与打字：名单外的不成链接", () => {
        const editor = open("\n", PROTOCOLS);
        editor.view.pasteText("见 ftp://example.com/a 与 https://example.com/b");
        expect(hrefs(editor)).toEqual(["https://example.com/b"]);

        const typed = open("\n", PROTOCOLS);
        type(typed, "ftp://example.com/a [甲](javascript:alert(1)) [乙](paragraph://1) ");
        expect(hrefs(typed)).toEqual([]);
    });

    it("读入已有的名单外链接：写回原字节，页面与复制出的内容里没有地址，粘回来是纯文字", () => {
        const source = "[甲](javascript:alert(1))与[乙](paragraph://41.20)与[丙](https://a.example/)\n";
        const editor = open(source, PROTOCOLS);
        expect(hrefs(editor)).toEqual(["javascript:alert(1)", "paragraph://41.20", "https://a.example/"]);
        expect(rendered(editor)).toEqual(["", "", "https://a.example/"]);
        const codec = codecFor(editor.schema, language);
        const read = codec.read(source);
        expect(codec.write(read.doc, read.map)).toMatchObject({ok: true, text: source});

        editor.commands.selectAll();
        const copied = editor.view.serializeForClipboard(editor.state.selection.content());
        expect(`${copied.dom.innerHTML}\n${copied.text}`).not.toMatch(/javascript:|paragraph:/u);

        const target = open("\n", PROTOCOLS);
        target.view.pasteHTML(copied.dom.innerHTML);
        expect(target.getText()).toContain("甲与乙与丙");
        expect(hrefs(target)).toEqual(["https://a.example/"]);
    });

    it("宿主搬运已有内容的事务（换稿、回填写法）带 MARKDOWN_HOST_TRANSACTION 放行", () => {
        const editor = open("一句话\n", PROTOCOLS);
        const codec = codecFor(editor.schema, language);
        const reload = (meta: boolean): string[] => {
            const tr = editor.state.tr;
            codec.reload(tr, "换稿[出处](ftp://x/y)\n");
            if (meta) tr.setMeta(MARKDOWN_HOST_TRANSACTION, true);
            editor.view.dispatch(tr);
            return hrefs(editor);
        };
        expect(reload(false)).toEqual([]);
        expect(editor.getText()).toBe("一句话");
        expect(reload(true)).toEqual(["ftp://x/y"]);
    });

    it("删掉已有的名单外链接再撤销，链接原样回来", () => {
        const editor = open("旧[出处](paragraph://41.20)\n", PROTOCOLS);
        editor.commands.selectAll();
        editor.commands.deleteSelection();
        expect(hrefs(editor)).toEqual([]);
        editor.commands.undo();
        expect(hrefs(editor)).toEqual(["paragraph://41.20"]);
    });
});

describe("不给 linkProtocols（缺省照旧）", () => {
    it("作品内地址与自定义方案照常能设、能粘贴、页面上带着地址；执行类方案仍写不上", () => {
        const editor = open("一句话\n");
        for (const href of ["paragraph://41.20", "../a.md", "ftp://example.com/a"]) {
            editor.commands.selectAll();
            expect(link(editor, href)).toBe(true);
            expect(hrefs(editor)).toEqual([href]);
        }
        expect(rendered(editor)).toEqual(["ftp://example.com/a"]);
        editor.commands.selectAll();
        expect(link(editor, "javascript:alert(1)")).toBe(false);

        const pasted = open("\n");
        pasted.view.pasteHTML("<p><a href=\"paragraph://1\">丙</a></p>");
        expect(hrefs(pasted)).toEqual(["paragraph://1"]);
        expect(rendered(pasted)).toEqual(["paragraph://1"]);
    });
});
