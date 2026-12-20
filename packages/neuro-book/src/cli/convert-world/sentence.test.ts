/** 旧描述拆成一句话与描述（docs/specs/canon/conversion.md 输出 4）。 */

import {describe, expect, test} from "bun:test";

import {EMPTY_SENTENCE, sentenceOf} from "./sentence";

describe("一句话取第一句", () => {
    const cases: readonly [text: string, sentence: string, description: boolean][] = [
        ["只有一句", "只有一句", false],
        ["一句。", "一句。", false],
        ["第一句。第二句。", "第一句。", true],
        ["真的吗？！她问。", "真的吗？！", true],
        ["“走吧。”她说，“别回头。”然后关门。下一句。", "“走吧。”她说，“别回头。”然后关门。", true],
        ["她说（声音很轻。）走吧。再见。", "她说（声音很轻。）走吧。", true],
        ["引号“没有配对。下一句。", "引号“没有配对。", true],
        ["第一行\n第二行", "第一行", true],
        ["  前后有空白  ", "前后有空白", true],
    ];
    for (const [text, sentence, described] of cases) {
        test(JSON.stringify(text), () => {
            const found = sentenceOf(text);
            expect([found.sentence, found.description]).toEqual([sentence, described ? text : undefined]);
        });
    }

    test("太长的截到 200 个码元以内，不拆开一个字，原文留在描述里", () => {
        const text = `${"字".repeat(198)}😀${"字".repeat(50)}`;
        const found = sentenceOf(text);
        expect([found.cut, found.sentence.length, found.sentence.isWellFormed(), found.description]).toEqual([true, 199, true, text]);
    });

    test("没有文字的写成占位", () => expect(sentenceOf(" \n ")).toEqual({sentence: EMPTY_SENTENCE, cut: false}));
});
