/** 哪几段注音要撑开（docs/specs/workbench/markdown-editing.md 输出 27）：真实语言与真实 Tiptap，看页面上挂了记号的读音。 */
import {Editor} from "@tiptap/core";
import {afterEach, expect, it} from "vitest";

import {codecFor} from "../../codec/codec";
import {defaultMarkdownLanguage} from "..";

const language = defaultMarkdownLanguage();
const editors: Editor[] = [];
afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
});

function open(markdown: string): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = new Editor({element, extensions: [...language.extensions]});
    editors.push(editor);
    editor.commands.setContent(codecFor(editor.schema, language).read(markdown).doc.toJSON());
    return editor;
}
const ruby = (base: string, reading: string): string => `<ruby text="${reading}">${base}</ruby>`;
const close = (editor: Editor): (string | null)[] => [...editor.view.dom.querySelectorAll("ruby")].filter((item) => item.querySelector(".nb-ruby-close") !== null).map((item) => item.getAttribute("data-reading"));

it("挨着、读音又比字宽的两段撑开；读音窄的、中间隔着字的、单独一段的都不撑", () => {
    expect(close(open(`前${ruby("星", "xīng")}${ruby("瑕", "xiá")}${ruby("状", "zhuàng")}后`))).toEqual(["xīng", "xiá", "zhuàng"]);
    expect(close(open(`${ruby("一", "yī")}${ruby("衣", "yī")}`))).toEqual([]);
    expect(close(open(`${ruby("星瑕", "xīng xiá")}决定，${ruby("装", "zhuāng")}和${ruby("状", "zhuàng")}`))).toEqual([]);
});

it("同一段注音被粗体切成两截：两截各画一份读音，也撑开", () => {
    expect(close(open(`**${ruby("星", "xīng")}**${ruby("星", "xīng")}`))).toEqual(["xīng", "xīng"]);
});

it("把两段之间的字删掉，两段都撑开；再打回去又合拢", () => {
    const editor = open(`${ruby("装", "zhuāng")}和${ruby("状", "zhuàng")}`);
    editor.commands.deleteRange({from: 2, to: 3});
    expect(close(editor)).toEqual(["zhuāng", "zhuàng"]);
    editor.view.dispatch(editor.state.tr.insert(2, editor.schema.text("和")));
    expect(close(editor)).toEqual([]);
});
