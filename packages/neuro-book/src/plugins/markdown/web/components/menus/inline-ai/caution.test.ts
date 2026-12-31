import {describe, expect, test} from "bun:test";

import type {InlineBeat, InlineKnowing} from "nbook/plugins/inline-ai/shared/contracts";

import {cautionFor} from "./caution";

const knowing: readonly InlineKnowing[] = [
    {id: "a", text: "星瑾还不知道哥哥是谁", guarded: true, beats: ["b2"]},
    {id: "b", text: "店长只是起疑", guarded: false, beats: ["b2", "b3"]},
];
const beat = (id: string): InlineBeat => ({id, order: 1, text: "", detail: "", written: false, quote: null});

describe("文末的“留意”（输出 12）", () => {
    test("带子上的那一拍讲到它才提，标了保密的在前；别的拍、没有拍时不提", () => {
        expect(cautionFor(knowing, beat("b2"))).toBe("星瑾还不知道哥哥是谁");
        expect(cautionFor(knowing, beat("b3"))).toBe("店长只是起疑");
        expect(cautionFor(knowing, beat("b1"))).toBeNull();
        expect(cautionFor(knowing, null)).toBeNull();
    });
});
