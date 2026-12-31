import {describe, expect, test} from "bun:test";

import {draftDiff} from "./draft-diff";

describe("两份草稿不一样的一段", () => {
    test("只取第一处到最后一处不一样，前后各带几个一样的字", () => {
        expect(draftDiff("星瑕回家，先把卡放在桌上，星瑾没有看。", "星瑕回家，先把钱放在桌上，星瑾没有看。")).toEqual({head: "星瑕回家，先把", mine: "卡", theirs: "钱", tail: "放在桌上，星瑾没有看", more: {head: false, tail: true}});
        expect(draftDiff("一样", "一样")).toBeNull();
    });

    test("一边是空的、一边接着往下写、重复的字、表情不切半", () => {
        expect(draftDiff("", "那边写的")).toMatchObject({mine: "", theirs: "那边写的", head: "", tail: ""});
        expect(draftDiff("雨夜", "雨夜，钟停了")).toMatchObject({head: "雨夜", mine: "", theirs: "，钟停了", tail: ""});
        expect(draftDiff("哈哈", "哈哈哈")).toMatchObject({head: "哈哈", mine: "", theirs: "哈", tail: ""});
        expect(draftDiff("他😀了", "他😁了")).toMatchObject({mine: "😀", theirs: "😁"});
    });
});
