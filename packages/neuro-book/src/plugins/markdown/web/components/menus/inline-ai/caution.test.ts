import {describe, expect, test} from "bun:test";

import type {InlineBeat, InlineKnowing} from "nbook/plugins/inline-ai/shared/contracts";

import {cautionFor} from "./caution";

const knowing: readonly InlineKnowing[] = [
    {id: "a", text: "星瑾还不知道哥哥是谁", guarded: true, passages: ["魔法少女的身份", "散开了"], beats: ["b2"]},
    {id: "b", text: "店长只是起疑", guarded: false, passages: ["", "假钞"], beats: []},
];
const beat = (id: string): InlineBeat => ({id, order: 1, text: "", detail: "", written: false, quote: null});

describe("留意（输出 4）", () => {
    test("段落里有揭示它的原句或它的名字才提，标了保密的在前", () => {
        expect(cautionFor(knowing, {paragraphs: ["镜子里的少年像水面一样晃了晃，散开了。"]})).toBe("星瑾还不知道哥哥是谁");
        expect(cautionFor(knowing, {paragraphs: ["他掏出一张假钞。"]})).toBe("店长只是起疑");
        expect(cautionFor(knowing, {paragraphs: ["假钞散开了。"]})).toBe("星瑾还不知道哥哥是谁");
    });

    test("碰不到时不提：空的一段、别的段落、别的拍；空的原句不算碰到", () => {
        expect(cautionFor(knowing, {})).toBeNull();
        expect(cautionFor(knowing, {paragraphs: ["", "后来下雨了。"], beat: beat("b1")})).toBeNull();
    });

    test("正要写的那一拍讲到它就提", () => {
        expect(cautionFor(knowing, {beat: beat("b2")})).toBe("星瑾还不知道哥哥是谁");
    });
});
