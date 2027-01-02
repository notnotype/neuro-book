/** 点拍跳正文：按段与段内位置换成源码区间；正文改过以后认最近的一处原句。 */

import {describe, expect, it} from "bun:test";

import {beatRange} from "./beat-spot";

const SOURCE = "# 好哥哥真难当\n\n　　锅里的蛋煎得有点焦。\r\n\n“吃完再走，今天降温。”\n\n锅里的蛋凉了。\n";
const cut = (range: ReturnType<typeof beatRange>): string | null => (range === null ? null : SOURCE.slice(range.rawStart, range.rawEnd));

describe("beatRange", () => {
    it("空行不算段、行首的空格不算段内位置；同一句出现两次时取记着的那一段", () => {
        const first = beatRange(SOURCE, {paragraph: 2, offset: 0, quote: "锅里的蛋"});
        const second = beatRange(SOURCE, {paragraph: 4, offset: 0, quote: "锅里的蛋"});
        expect([cut(first), cut(second)]).toEqual(["锅里的蛋", "锅里的蛋"]);
        expect(first?.rawStart).toBe(SOURCE.indexOf("锅里的蛋"));
        expect(second?.rawStart).toBe(SOURCE.lastIndexOf("锅里的蛋"));
    });

    it("前面插过段落、段号对不上时认最近的一处；整章里没有这一句时为 null", () => {
        expect(cut(beatRange(SOURCE, {paragraph: 9, offset: 0, quote: "今天降温"}))).toBe("今天降温");
        expect(beatRange(SOURCE, {paragraph: 1, offset: 0, quote: "删掉的一句"})).toBeNull();
    });
});
