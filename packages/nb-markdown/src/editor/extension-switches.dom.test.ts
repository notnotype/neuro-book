/**
 * 扩展组的开关：缺省全开；关掉一项只去掉它自己的界面层行为，别的照常。真实的内置语言（带表情语法与 frontmatter）。
 */
import {Editor} from "@tiptap/core";
import {Slice} from "@tiptap/pm/model";
import {afterEach, describe, expect, it, vi} from "vitest";

import {defaultChipEnv} from "../chip/chip";
import {codecFor} from "../language/codec/codec";
import {defaultMarkdownLanguage} from "../language/syntax";
import {markdownEditingActions} from "./editing-actions";
import {setFrontmatterEol} from "./frontmatter";
import {createMarkdownEditorExtensions} from "./markdown-editor-extensions";
import type {MarkdownEditorExtensionOptions} from "./markdown-editor-extensions";
import {activeSticker} from "./sticker-trigger";
import type {MarkdownViewImages} from "./view-host";

const language = defaultMarkdownLanguage();
const editors: Editor[] = [];

afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
});

type Switches = Pick<MarkdownEditorExtensionOptions, "imagePaste" | "imageInput" | "stickers" | "frontmatter">;

function open(switches: Switches, images?: MarkdownViewImages): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = new Editor({element, extensions: createMarkdownEditorExtensions({language, placeholder: "", host: {base: () => null, assets: null, chips: defaultChipEnv, images}, commentMarkerLabel: null, ...switches})});
    editors.push(editor);
    return editor;
}

/** 走键盘输入的路径，输入规则按它触发。 */
function type(editor: Editor, text: string): void {
    for (const char of text) {
        const {from, to} = editor.state.selection;
        const handled = editor.view.someProp("handleTextInput", (handle) => handle(editor.view, from, to, char, () => editor.state.tr.insertText(char, from, to)));
        if (handled !== true) editor.view.dispatch(editor.state.tr.insertText(char, from, to));
    }
}

/** 粘一张截图：返回有没有插件接手。 */
function pasteImage(editor: Editor): boolean {
    const file = new File([new Uint8Array([0x89, 0x50])], "shot.png", {type: "image/png"});
    const event = {clipboardData: {files: [file], getData: () => ""}, preventDefault: () => {}} as unknown as ClipboardEvent;
    return editor.view.someProp("handlePaste", (handle) => handle(editor.view, event, Slice.empty)) === true;
}

describe("扩展组的开关", () => {
    it("缺省与显式打开：图片粘贴上传、`:` 补全、打 `---` 新建 frontmatter 都在", () => {
        for (const switches of [{}, {imagePaste: true, stickers: true, frontmatter: true}]) {
            const upload = vi.fn(async () => ({ok: false, code: "x", detail: ""}) as const);
            const pasting = open(switches, {upload, failed: () => {}});
            expect(pasteImage(pasting)).toBe(true);
            expect(upload).toHaveBeenCalledTimes(1);

            const stickering = open(switches);
            type(stickering, "好 :开心");
            expect(activeSticker(stickering)?.query).toBe("开心");

            const fronting = open(switches);
            type(fronting, "---");
            expect(fronting.state.doc.attrs.frontmatter).toBe("---\n---\n");
        }
    });

    it("imagePaste: false：宿主给了上传能力也不接手图片的粘贴", () => {
        const upload = vi.fn(async () => ({ok: false, code: "x", detail: ""}) as const);
        const editor = open({imagePaste: false}, {upload, failed: () => {}});
        expect(pasteImage(editor)).toBe(false);
        expect(upload).not.toHaveBeenCalled();
    });

    it("imageInput: false：打 `![a](地址)` 只是纯文字；已有的图片照样读入、写回原字节；缺省仍变成图片节点", () => {
        const images = (editor: Editor): number => {
            let count = 0;
            editor.state.doc.descendants((node) => void (count += node.type.name === "image" ? 1 : 0));
            return count;
        };
        const typed = "![a](https://a.example/x.png)";
        const standard = open({});
        type(standard, typed);
        expect(images(standard)).toBe(1);

        const off = open({imageInput: false});
        type(off, typed);
        expect(images(off)).toBe(0);
        expect(off.state.doc.textContent).toBe(typed);

        const codec = codecFor(off.schema, language);
        const source = "看图 ![a](https://a.example/x.png) 完\n";
        const read = codec.read(source);
        off.commands.setContent(read.doc.toJSON());
        expect(images(off)).toBe(1);
        expect(codec.write(off.state.doc, read.map)).toMatchObject({ok: true, text: source});
    });

    it("stickers: false：打 `:查询` 不起补全；语言里的表情照样读写原字节", () => {
        const editor = open({stickers: false});
        type(editor, "好 :开心");
        expect(activeSticker(editor)).toBeNull();

        const codec = codecFor(editor.schema, language);
        const read = codec.read("早 :开心: 好\n");
        editor.commands.setContent(read.doc.toJSON());
        expect(codec.write(editor.state.doc, read.map)).toMatchObject({ok: true, text: "早 :开心: 好\n"});
    });

    it("frontmatter: false：第一块的 `---` 归分割线；`properties` 置灰且执行返回 false，写换行符不抛错", () => {
        const editor = open({frontmatter: false});
        type(editor, "---");
        expect(editor.state.doc.attrs.frontmatter).toBeNull();
        expect(editor.state.doc.firstChild?.type.name).toBe("horizontalRule");

        const properties = markdownEditingActions.properties!;
        expect(properties.enabled(editor, {})).toBe(false);
        const before = editor.state.doc;
        expect(properties.run(editor, {})).toBe(false);
        expect(editor.state.doc).toBe(before);
        expect(() => setFrontmatterEol(editor, "\r\n")).not.toThrow();
    });
});
