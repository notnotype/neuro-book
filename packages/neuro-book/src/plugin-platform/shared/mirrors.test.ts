/**
 * 镜像表（mirrors.ts，plugin-sources 的设置项）：读取与校验，最长前缀与“每个前缀至多替换一次”。
 */

import {describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {MAX_MIRRORS, MirrorsSchema, pickMirror, readMirrors} from "./mirrors";

describe("readMirrors", () => {
    it("合格的项按原顺序留下，不合格的忽略并说明原因", () => {
        const result = readMirrors([
            {from: "https://github.com/", to: "https://mirror.example/gh/"},
            {from: "https://a/", to: "http://example.com/"},
            {from: "https://b/", to: "http://127.0.0.1:8080/"},
            {from: "", to: "https://x/"},
            {from: "https://c/"},
            {from: "https://d/", to: "not a url"},
            {from: "https://e/", to: "ftp://x/"},
            "text",
            null,
            {from: "https://f/", to: "https://u:p@x/"},
            {from: "x".repeat(513), to: "https://x/"},
            {from: "https://g/", to: `https://x/${"y".repeat(512)}`},
        ]);
        expect(result.mirrors).toEqual([{from: "https://github.com/", to: "https://mirror.example/gh/"}, {from: "https://b/", to: "http://127.0.0.1:8080/"}]);
        expect(result.ignored.map((item) => item.index)).toEqual([1, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
        expect(result.ignored.every((item) => item.reason !== "")).toBe(true);
    });

    it("至多取前 20 条，多出的忽略", () => {
        const many = Array.from({length: MAX_MIRRORS + 3}, (_, index) => ({from: `https://h${String(index)}/`, to: "https://m.example/"}));
        const result = readMirrors(many);
        expect(result.mirrors).toHaveLength(MAX_MIRRORS);
        expect(result.ignored.map((item) => item.index)).toEqual([20, 21, 22]);
    });

    it("没设置或不是数组：空表；不是数组的非空值记一条", () => {
        expect(readMirrors(undefined)).toEqual({mirrors: [], ignored: []});
        expect(readMirrors([])).toEqual({mirrors: [], ignored: []});
        expect(readMirrors({from: "a", to: "b"}).mirrors).toEqual([]);
        expect(readMirrors({from: "a", to: "b"}).ignored).toHaveLength(1);
    });
});

describe("MirrorsSchema", () => {
    it("设置项的形状：至多 20 条，各至多 512 字符，缺项或空文字都拒", () => {
        expect(Value.Check(MirrorsSchema, [{from: "a", to: "b"}])).toBe(true);
        expect(Value.Check(MirrorsSchema, Array.from({length: 21}, () => ({from: "a", to: "b"})))).toBe(false);
        expect(Value.Check(MirrorsSchema, [{from: "x".repeat(513), to: "b"}])).toBe(false);
        expect(Value.Check(MirrorsSchema, [{from: "a"}])).toBe(false);
        expect(Value.Check(MirrorsSchema, [{from: "", to: "b"}])).toBe(false);
    });
});

describe("pickMirror", () => {
    const mirrors = [
        {from: "https://github.com/", to: "https://m1/"},
        {from: "https://github.com/o/r/", to: "https://m2/"},
        {from: "https://github.com/o/", to: "https://m3/"},
    ];

    it("最长前缀优先", () => {
        expect(pickMirror("https://github.com/o/r/releases.atom", mirrors, new Set())).toEqual({index: 1, url: "https://m2/releases.atom"});
        expect(pickMirror("https://github.com/o/x", mirrors, new Set())).toEqual({index: 2, url: "https://m3/x"});
        expect(pickMirror("https://github.com/z", mirrors, new Set())).toEqual({index: 0, url: "https://m1/z"});
        expect(pickMirror("https://other/", mirrors, new Set())).toBeNull();
    });

    it("用过的前缀不再替换，轮到次长的", () => {
        expect(pickMirror("https://github.com/o/r/x", mirrors, new Set([1]))).toEqual({index: 2, url: "https://m3/r/x"});
        expect(pickMirror("https://github.com/o/r/x", mirrors, new Set([0, 1, 2]))).toBeNull();
    });

    it("相同长度取靠前的", () => {
        expect(pickMirror("https://a/x", [{from: "https://a/", to: "https://one/"}, {from: "https://a/", to: "https://two/"}], new Set())?.index).toBe(0);
    });
});
