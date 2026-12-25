/** 打出 `**`、`*`、`~~` 变成强调（docs/specs/workbench/markdown-editing.md）：中文连着写也触发，算式、转义与打到一半的不误转。 */
import {Editor} from "@tiptap/core";
import {afterEach, expect, it} from "vitest";

import {codecFor, defaultMarkdownLanguage} from "../language";

const language = defaultMarkdownLanguage();
const editors: Editor[] = [];
afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
});

/** 逐字打进一个空编辑器（走键盘输入的路径，输入规则按它触发）。 */
function typed(text: string): Editor {
    const editor = new Editor({element: document.createElement("div"), extensions: [...language.extensions]});
    editors.push(editor);
    for (const char of text) {
        const {from, to} = editor.state.selection;
        const handled = editor.view.someProp("handleTextInput", (handle) => handle(editor.view, from, to, char, () => editor.state.tr.insertText(char, from, to)));
        if (handled !== true) editor.view.dispatch(editor.state.tr.insertText(char, from, to));
    }
    return editor;
}

/** 写进文件的 Markdown，不带末尾换行。 */
function written(editor: Editor): string {
    const codec = codecFor(editor.schema, language);
    const result = codec.write(editor.state.doc, codec.read("").map);
    if (!result.ok) throw new Error(JSON.stringify(result));
    return result.text.trimEnd();
}

it("中文连着写：闭合的符号一打出就变成粗体、斜体、删除线，后面接着打的不带强调；写回仍是原来的写法", () => {
    const editor = typed("正文包含**加粗强调**和*楷体文字*以及~~划掉~~测试。");
    expect(editor.getHTML()).toBe("<p>正文包含<strong>加粗强调</strong>和<em>楷体文字</em>以及<s>划掉</s>测试。</p>");
    expect(written(editor)).toBe("正文包含**加粗强调**和*楷体文字*以及~~划掉~~测试。");
});

it("行首、空格后、标点后与只有一个字的都算；一行里可以接着打几处", () => {
    expect(typed("**头**，“*低声*”他说 **尾**").getHTML()).toBe("<p><strong>头</strong>，“<em>低声</em>”他说 <strong>尾</strong></p>");
});

it.each([
    ["打到一半的粗体不当成斜体", "正文**加粗*"],
    ["算式与代码里的星号照旧", "3*4*5 与 a**b**"],
    ["符号内侧是空白的不算", "甲* 乙 *丙"],
    ["空的不算", "分隔****线"],
])("%s", (_name, text) => {
    const editor = typed(text);
    expect(editor.getText()).toBe(text);
    expect(editor.getHTML()).not.toMatch(/<(strong|em|s)>/u);
});

it("前面有反斜杠的是要写出星号本身", () => {
    expect(typed("评分\\*五星*").getHTML()).not.toMatch(/<em>/u);
});
