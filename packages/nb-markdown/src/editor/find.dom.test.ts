/** 文内查找与替换（`find.ts`）：真实语言与真实 Tiptap，判据是正文里画出来的命中、光标与写出的 Markdown。 */
import {Editor} from "@tiptap/core";
import {undoDepth} from "@tiptap/pm/history";
import {afterEach, describe, expect, it} from "vitest";

import {codecFor, defaultMarkdownLanguage} from "../language";
import {clearFind, FIND_CLASS, FIND_CURRENT_CLASS, findState, MarkdownFind, moveFind, placeCaretAtFound, replaceAllFound, replaceFound, selectFound, setFind} from "./find";

const editors: Editor[] = [];
afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
});

const language = defaultMarkdownLanguage();

function open(markdown: string): Editor {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = new Editor({element, extensions: [...language.extensions, MarkdownFind]});
    editors.push(editor);
    editor.commands.setContent(codecFor(editor.schema, language).read(markdown).doc.toJSON(), {emitUpdate: false});
    return editor;
}

const painted = (editor: Editor, className = FIND_CLASS): string[] => [...editor.view.dom.querySelectorAll(`.${className}`)].map((element) => element.textContent ?? "");
const at = (editor: Editor): [number, number] => [findState(editor).current, findState(editor).matches.length];
const plain = (query: string, matchCase = false) => ({query, matchCase});

describe("文内查找", () => {
    it("每一处都画出来，当前的那处另有标记；从起点往后数第一处，到头接着另一端", () => {
        const editor = open("雾起了。雾很大。\n\n灯塔在雾里。\n");
        setFind(editor, plain("雾"), 4);
        expect(painted(editor)).toEqual(["雾", "雾", "雾"]);
        expect(painted(editor, FIND_CURRENT_CLASS)).toEqual(["雾"]);
        expect(at(editor)).toEqual([1, 3]);
        expect([moveFind(editor, 1), moveFind(editor, 1)]).toEqual([true, true]);
        expect(at(editor)).toEqual([0, 3]);
        moveFind(editor, -1);
        expect(at(editor)).toEqual([2, 3]);
        clearFind(editor);
        expect(painted(editor)).toEqual([]);
    });

    it("起点后面没有了就从头数；找不到、清空都没有命中，也不报错", () => {
        const editor = open("雾起了，船没有动。\n");
        setFind(editor, plain("雾"), 6);
        expect(at(editor)).toEqual([0, 1]);
        setFind(editor, plain("没有的字"));
        expect(at(editor)).toEqual([-1, 0]);
        expect([moveFind(editor, 1), selectFound(editor), replaceFound(editor, "x"), replaceAllFound(editor, "x")]).toEqual([false, false, false, 0]);
        setFind(editor, plain(""));
        expect(at(editor)).toEqual([-1, 0]);
    });

    it("缺省不分大小写，打开开关后区分；变小写后会变长的字母不让后面的位置错开", () => {
        const editor = open("İİ Anna met ANNA\n");
        setFind(editor, plain("anna"), 0);
        expect(painted(editor)).toEqual(["Anna", "ANNA"]);
        setFind(editor, plain("ANNA", true), 0);
        expect(painted(editor)).toEqual(["ANNA"]);
    });

    it("一个词中间换了格式也找得到；换行两边、两段之间不连着算", () => {
        const editor = open("林**汐**走了。\\\n灯塔\n\n塔里\n");
        setFind(editor, plain("林汐"), 0);
        expect(at(editor)).toEqual([0, 1]);
        setFind(editor, plain("。灯"), 0);
        expect(at(editor)).toEqual([-1, 0]);
        setFind(editor, plain("塔塔"), 0);
        expect(at(editor)).toEqual([-1, 0]);
        // 换行占一个位置：它后面的命中不偏。
        setFind(editor, plain("灯塔"), 0);
        expect(painted(editor)).toEqual(["灯塔"]);
    });

    it("正文变了跟着重找，当前的那处不乱跳", () => {
        const editor = open("雾一。雾二。雾三。\n");
        setFind(editor, plain("雾"), 4);
        expect(at(editor)).toEqual([1, 3]);
        editor.commands.insertContentAt(1, "起雾了。");
        expect(at(editor)).toEqual([2, 4]);
        expect(painted(editor)).toEqual(["雾", "雾", "雾", "雾"]);
    });

    it("查找不动选区也不进撤销历史；要时才把光标放过去，或选中那一处", () => {
        const editor = open("船没有动，雾起了。\n");
        editor.commands.setTextSelection(2);
        const depth = undoDepth(editor.state);
        setFind(editor, plain("雾"));
        moveFind(editor, 1);
        expect(editor.state.selection.from).toBe(2);
        placeCaretAtFound(editor);
        expect([editor.state.selection.empty, editor.state.selection.from]).toEqual([true, 6]);
        expect(selectFound(editor)).toBe(true);
        const {from, to} = editor.state.selection;
        expect(editor.state.doc.textBetween(from, to)).toBe("雾");
        expect(undoDepth(editor.state)).toBe(depth);
    });
});

describe("文内替换", () => {
    it("换掉当前这一处并移到下一处；换上的字里又有要找的字时不原地打转", () => {
        const editor = open("雾一。雾二。\n");
        setFind(editor, plain("雾"), 0);
        expect(replaceFound(editor, "大雾")).toBe(true);
        expect(editor.getText()).toBe("大雾一。雾二。");
        const state = findState(editor);
        expect(state.matches[state.current]?.from).toBe(5);
        replaceFound(editor, "大雾");
        expect(editor.getText()).toBe("大雾一。大雾二。");
    });

    it("全部替换沿用各处的格式，换成空就是删掉，一次撤销全部还原", () => {
        const editor = open("雾一，**雾二**。\n\n雾三。\n");
        setFind(editor, plain("雾"), 0);
        expect(replaceAllFound(editor, "霾霾")).toBe(3);
        expect(editor.getHTML()).toContain("<strong>霾霾二</strong>");
        expect(editor.getText({blockSeparator: "\n"})).toBe("霾霾一，霾霾二。\n霾霾三。");
        editor.commands.undo();
        expect(editor.getText({blockSeparator: "\n"})).toBe("雾一，雾二。\n雾三。");
        expect(replaceAllFound(editor, "")).toBe(3);
        expect(editor.getText({blockSeparator: "\n"})).toBe("一，二。\n三。");
    });

    it("只读时不换", () => {
        const editor = open("雾一。\n");
        setFind(editor, plain("雾"), 0);
        editor.setEditable(false);
        expect([replaceFound(editor, "x"), replaceAllFound(editor, "x")]).toEqual([false, 0]);
        expect(editor.getText()).toBe("雾一。");
    });
});
