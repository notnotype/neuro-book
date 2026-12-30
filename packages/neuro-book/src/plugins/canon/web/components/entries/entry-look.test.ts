/** 人物的单字印章：取分得开的那个字；分类的色相。 */

import {describe, expect, it} from "bun:test";

import {entryStamps, kindTone} from "./entry-look";

const stamps = (...names: string[]): (string | undefined)[] => {
    const got = entryStamps(names.map((name) => ({id: name, name})));
    return names.map((name) => got.get(name));
};

describe("印章", () => {
    it("同姓的取各自不同的字，不机械取首字；括号里的补充不算；全和别人重时取末字", () => {
        expect(stamps("星瑕", "星瑾", "彗", "刻薄的亲戚", "魔法精灵（名字未定）")).toEqual(["瑕", "瑾", "彗", "戚", "灵"]);
        expect(stamps("林小雨", "林雨")).toEqual(["小", "雨"]);
        expect(stamps("白", "白")).toEqual(["白", "白"]);
    });

    it("没有汉字的名字取第一个字母；没有字的不刻", () => {
        expect(stamps("alice", "No. 7", "……")).toEqual(["A", "N", undefined]);
    });
});

it("认得的分类各有色相，作者自建的种类用中性色", () => {
    expect([kindTone("人物"), kindTone(" 地点 "), kindTone("潮汐"), kindTone("")]).toEqual(["var(--side-tone-person)", "var(--side-tone-place)", "var(--side-tone-plain)", "var(--side-tone-plain)"]);
});
