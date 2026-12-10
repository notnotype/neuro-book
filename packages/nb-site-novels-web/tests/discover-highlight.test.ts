import {describe, expect, it} from "bun:test";

import {highlightSegments, splitQueryTerms} from "../src/components/discover/highlight";

const seg = (text: string, matched: boolean) => ({text, matched});

describe("splitQueryTerms", () => {
    it("按任意空白拆词，去掉空串与重复词", () => {
        expect(splitQueryTerms("  雾港\t灯塔　雾港 \n")).toEqual(["雾港", "灯塔"]);
        expect(splitQueryTerms("   ")).toEqual([]);
    });
});

describe("highlightSegments", () => {
    it("没有词或没有命中时整段不标亮；空文本没有段", () => {
        expect(highlightSegments("雾港来信", "")).toEqual([seg("雾港来信", false)]);
        expect(highlightSegments("雾港来信", "灯塔")).toEqual([seg("雾港来信", false)]);
        expect(highlightSegments("", "雾港")).toEqual([]);
    });

    it("命中处切成标亮段，同一个词出现多次都标", () => {
        expect(highlightSegments("雾港与雾港", "雾港")).toEqual([seg("雾港", true), seg("与", false), seg("雾港", true)]);
        expect(highlightSegments("雾港来信", "来信")).toEqual([seg("雾港", false), seg("来信", true)]);
    });

    it("大小写不敏感，标亮段保留原文的大小写", () => {
        expect(highlightSegments("The Harbor Lights", "harbor")).toEqual([seg("The ", false), seg("Harbor", true), seg(" Lights", false)]);
    });

    it("多个词各自标亮；重叠或相接的命中并成一段", () => {
        expect(highlightSegments("雾港来信", "来信 雾")).toEqual([seg("雾", true), seg("港", false), seg("来信", true)]);
        expect(highlightSegments("abcdef", "abc cde")).toEqual([seg("abcde", true), seg("f", false)]);
        expect(highlightSegments("abcdef", "abc def")).toEqual([seg("abcdef", true)]);
    });

    it("词按字面匹配：正则元字符不生效，也不抛错", () => {
        expect(highlightSegments("a.b axb", "a.b")).toEqual([seg("a.b", true), seg(" axb", false)]);
        expect(highlightSegments("(x", "(")).toEqual([seg("(", true), seg("x", false)]);
        expect(highlightSegments("a+b", "[a-z")).toEqual([seg("a+b", false)]);
    });

    it("转小写会变长的字符不让后面的下标错位", () => {
        // “İ”（U+0130）转小写是两个码元；命中下标仍要对回原文。
        expect(highlightSegments("İstanbul 港", "港")).toEqual([seg("İstanbul ", false), seg("港", true)]);
        expect(highlightSegments("İSTANBUL", "stan")).toEqual([seg("İ", false), seg("STAN", true), seg("BUL", false)]);
    });

    it("代理对字符（如罕用汉字）按原文切段", () => {
        expect(highlightSegments("𠮷野家", "野")).toEqual([seg("𠮷", false), seg("野", true), seg("家", false)]);
    });
});
