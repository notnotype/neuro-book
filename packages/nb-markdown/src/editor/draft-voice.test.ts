/** 模型回来的稿怎么读（docs/specs/workbench/inline-ai.md 输出 8）：分段，星号读成写法，作者自己的星号留着。 */
import {describe, expect, test} from "bun:test";

import {draftParagraphs, readDraft} from "./draft-voice";

/** 强调写成 `<字>`，加粗写成 `[字]`。 */
function shown(raw: string, options: {readonly original?: string; readonly writing?: boolean} = {}): string {
    const {text, styles} = readDraft(raw, options);
    let out = "";
    let now = 0;
    for (let at = 0; at <= text.length; at += 1) {
        const style = styles[at] ?? 0;
        if (style !== now) {
            out += {0: "", 1: ">", 2: "]", 3: ">]"}[now];
            out += {0: "", 1: "<", 2: "[", 3: "[<"}[style];
            now = style;
        }
        out += text[at] ?? "";
    }
    return out;
}

describe("读稿", () => {
    test("包在代码围栏里、带段首缩进与空行时照样按段认", () => {
        expect(draftParagraphs("```markdown\n　　他走过去。\n\n　　门开着。\n```")).toEqual(["他走过去。", "门开着。"]);
    });

    test.each([
        ["*她在等我开口。*他想。", "<她在等我开口。>他想。"],
        ["他说：**“走。”**她没动。", "他说：[“走。”]她没动。"],
        ["***快跑。***", "[<快跑。>]"],
        ["**他说*快*走**", "[他说][<快>][走]"],
        ["一句*没关上的，\n下一段*也没有。", "一句*没关上的，\n下一段*也没有。"],
        ["* 第一条", "* 第一条"],
        ["3*4*5 等于 60", "3*4*5 等于 60"],
        ["写成 \\*这样\\* 的是字", "写成 *这样* 的是字"],
    ])("%s", (raw, expected) => {
        expect(shown(raw)).toBe(expected);
    });

    test("作者原文里的星号是字：照样留着，旁边模型写的星号照读", () => {
        expect(shown("纸上写着*保密*两个字。", {original: "纸上写着*保密*两个字。"})).toBe("纸上写着*保密*两个字。");
        expect(shown("纸上潦草地写着*保密*两个字。*别碰。*", {original: "纸上写着*保密*两个字。"})).toBe("纸上潦草地写着*保密*两个字。<别碰。>");
        expect(shown("他*注一。", {original: "他*注一。"})).toBe("他*注一。");
    });

    test("还在写：开头的记号先当真，星号不闪出来；写完了没关上就是字", () => {
        expect(shown("他想。*她在等", {writing: true})).toBe("他想。<她在等>");
        expect(shown("他想。*", {writing: true})).toBe("他想。");
        expect(shown("他想。**她在等*", {writing: true})).not.toContain("*");
        expect(shown("他想。*她在等")).toBe("他想。*她在等");
    });
});
