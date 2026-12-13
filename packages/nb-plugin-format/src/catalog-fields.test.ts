/**
 * 分类与标签的读取规则（plugin-manifest 字段表与场景 19，site.market 输出 30）：丢掉不合写法的、去重、截到上限，
 * 整个字段形状不对当作没写。
 */

import {describe, expect, it} from "bun:test";

import {CATALOG_FIELD_LIMITS, normalizeKeyword, PLUGIN_CATEGORY_IDS, readCategories, readKeywords} from "./catalog-fields";

describe("分类", () => {
    it("只留表里的、重复的留第一个，不在表里的进 dropped", () => {
        expect(readCategories(["writing", "nope", "writing"])).toEqual({values: ["writing"], dropped: ["nope"], overflow: [], malformed: false});
    });

    it("不做大小写与空白归一：写成 Writing 当作不在表里", () => {
        expect(readCategories(["Writing", " writing"]).values).toEqual([]);
    });

    it("至多 3 个，多的进 overflow；传入的表决定“当时的表”", () => {
        const read = readCategories(["writing", "review", "plotting", "research"]);
        expect(read.values).toEqual(["writing", "review", "plotting"]);
        expect(read.overflow).toEqual(["research"]);
        expect(readCategories(["writing", "review"], PLUGIN_CATEGORY_IDS.filter((id) => id !== "review")).values).toEqual(["writing"]);
    });

    it("整个字段不是字符串数组：malformed，当作没写", () => {
        for (const value of [[1], "x", null, undefined, {}, ["writing", 1]]) expect(readCategories(value)).toEqual({values: [], dropped: [], overflow: [], malformed: true});
    });
});

describe("标签", () => {
    it("规范成小写、去重（规范化之后相同的算重复）、含空格的整条丢掉", () => {
        expect(readKeywords(["Fantasy", "fantasy", " 世界观 ", "a b"])).toEqual({values: ["fantasy", "世界观"], dropped: ["a b"], overflow: [], malformed: false});
    });

    it("全角字母先做 NFKC：ＦＡＮＴＡＳＹ 规范成 fantasy", () => {
        expect(normalizeKeyword("ＦＡＮＴＡＳＹ")).toBe("fantasy");
    });

    it("长度按码位计：24 个收、25 个丢；一个码位占两个 UTF-16 单元的字也算一个", () => {
        expect(normalizeKeyword("a".repeat(CATALOG_FIELD_LIMITS.keywordChars))).not.toBeNull();
        expect(normalizeKeyword("a".repeat(CATALOG_FIELD_LIMITS.keywordChars + 1))).toBeNull();
        expect(normalizeKeyword("𠮷".repeat(CATALOG_FIELD_LIMITS.keywordChars))).not.toBeNull();
    });

    it("必须以字母或数字开头、只含字母、数字与连字符；空串、`-abc`、`C++`、`c#`、下划线都丢", () => {
        for (const raw of ["", "  ", "-abc", "C++", "c#", "a_b", "a.b"]) expect(normalizeKeyword(raw)).toBeNull();
        expect(normalizeKeyword("sci-fi")).toBe("sci-fi");
        expect(normalizeKeyword("2024")).toBe("2024");
    });

    it("至多 10 个，第 11 个起进 overflow", () => {
        const raw = Array.from({length: 11}, (_, index) => `tag${String(index)}`);
        const read = readKeywords(raw);
        expect(read.values).toHaveLength(CATALOG_FIELD_LIMITS.keywords);
        expect(read.overflow).toEqual(["tag10"]);
    });

    it("整个字段不是字符串数组：malformed", () => {
        expect(readKeywords("fantasy").malformed).toBe(true);
        expect(readKeywords([1]).malformed).toBe(true);
    });
});
