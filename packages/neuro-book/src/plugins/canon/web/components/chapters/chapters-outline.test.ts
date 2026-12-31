/**
 * “章节”目录的纯逻辑（同目录 `ChaptersView.md`）：卷与章折成树、折叠后的可见行、编辑器文档地址对应哪一章、字数的写法。
 */

import {describe, expect, it} from "bun:test";

import type {BinderNode, ChapterItem} from "@notnotype/nb-canon/schema";

import {buildOutline, chapterOfAddress, chapterRowId, chaptersToRead, countChapters, formatCount, outlineRows, shortCount, volumeLabel} from "./chapters-outline";

const item = (id: string, index: number, title: string | null = null): ChapterItem => ({id, index, title, lines: []});
const chapter = (id: string): BinderNode => ({kind: "chapter", id});
const group = (title: string, children: readonly BinderNode[]): BinderNode => ({kind: "group", title, children});

describe("buildOutline", () => {
    it("没有卷时是按章表顺序平铺的章", () => {
        const outline = buildOutline([item("1", 1, "入学"), item("2", 2)], []);
        expect(outline.map((node) => node.kind === "chapter" ? [node.chapter, node.index, node.title] : null)).toEqual([["1", 1, "入学"], ["2", 2, null]]);
    });

    it("卷带着它里面的章（含嵌套的卷），章数含嵌套", () => {
        const outline = buildOutline(
            [item("1", 1), item("2", 2), item("3", 3)],
            [group("卷一", [chapter("1"), group("上篇", [chapter("2")])]), chapter("3")],
        );
        const first = outline[0]!;
        expect(first.kind === "group" ? [first.title, first.chapters, first.children.length] : null).toEqual(["卷一", 2, 2]);
        expect(countChapters(outline)).toBe(3);
    });

    it("章表里有、活页夹没点名的章补在末尾；活页夹点名了、章表里没有的章不画", () => {
        const outline = buildOutline([item("1", 1), item("2", 2)], [group("卷一", [chapter("1"), chapter("9")])]);
        expect(countChapters(outline)).toBe(2);
        const last = outline.at(-1)!;
        expect(last.kind === "chapter" ? last.chapter : null).toBe("2");
    });

    it("同一层重名的卷各有各的键，折叠一卷不连累另一卷", () => {
        const outline = buildOutline([item("1", 1), item("2", 2)], [group("卷", [chapter("1")]), group("卷", [chapter("2")])]);
        const keys = outline.map((node) => (node.kind === "group" ? node.key : ""));
        expect(new Set(keys).size).toBe(2);
        const rows = outlineRows(outline, [keys[0]!]);
        expect(rows.map((row) => row.id)).toEqual([keys[0]!, keys[1]!, chapterRowId("2")]);
    });
});

describe("outlineRows", () => {
    const outline = buildOutline(
        [item("1", 1), item("2", 2), item("3", 3)],
        [group("卷一", [chapter("1"), chapter("2")]), chapter("3")],
    );

    it("卷默认展开，章缩进一层，带同级里的位置", () => {
        const rows = outlineRows(outline, []);
        expect(rows.map((row) => [row.id, row.depth, row.parent, row.posinset, row.setsize])).toEqual([
            ["group:/卷一", 0, null, 1, 2],
            ["chapter:1", 1, "group:/卷一", 1, 2],
            ["chapter:2", 1, "group:/卷一", 2, 2],
            ["chapter:3", 0, null, 2, 2],
        ]);
        expect(rows[0]).toMatchObject({expandable: true, expanded: true});
        expect(rows[1]).toMatchObject({expandable: false});
    });

    it("收起的卷只留自己一行", () => {
        const rows = outlineRows(outline, ["group:/卷一"]);
        expect(rows.map((row) => row.id)).toEqual(["group:/卷一", "chapter:3"]);
        expect(rows[0]).toMatchObject({expanded: false});
    });
});

describe("chapterOfAddress", () => {
    it("活页夹里的章节文件对应它的章 id，补零不影响", () => {
        expect(chapterOfAddress("project://manuscripts.binder/00012-入学.md")).toBe("12");
    });

    it("别的文件、别的目录与别的方案都不是章", () => {
        expect(chapterOfAddress("project://notes.md")).toBeNull();
        expect(chapterOfAddress("project://manuscripts.binder/binder.xml")).toBeNull();
        expect(chapterOfAddress("project://other.binder/00001-x.md")).toBeNull();
    });

    it("作者挪进活页夹子文件夹的章节文件照样是那一章", () => {
        expect(chapterOfAddress("project://manuscripts.binder/第二卷/00001-x.md")).toBe("1");
        expect(chapterOfAddress("user://manuscripts.binder/00001-x.md")).toBeNull();
        expect(chapterOfAddress("not an address")).toBeNull();
    });
});

describe("volumeLabel", () => {
    it("“第几卷”和卷名之间补中点；没有编号、只有编号、已经有中点的原样", () => {
        expect(["第一卷 伪装日常", "第12卷　穹顶之下", "第一卷", "番外 夏天", "第一卷 · 伪装日常", "第一卷伪装"].map(volumeLabel))
            .toEqual(["第一卷 · 伪装日常", "第12卷 · 穹顶之下", "第一卷", "番外 夏天", "第一卷 · 伪装日常", "第一卷伪装"]);
    });
});

describe("字数的写法", () => {
    it("完整的数用千位分隔；合计一万起按大单位写一位小数，整数不带 .0，不到一万不缩写", () => {
        expect([0, 999, 4210, 1_234_567].map(formatCount)).toEqual(["0", "999", "4,210", "1,234,567"]);
        expect(shortCount(9999, 10_000)).toBeNull();
        expect([10_000, 12_345, 114_000].map((words) => shortCount(words, 10_000))).toEqual(["1", "1.2", "11.4"]);
        expect([10_000, 12_345].map((words) => shortCount(words, 1000))).toEqual(["10", "12.3"]);
    });
});

describe("chaptersToRead", () => {
    it("每一章恰好一次：当前章最先，展开的卷次之，收起的卷里的最后", () => {
        const outline = buildOutline([item("1", 1), item("2", 2), item("3", 3), item("4", 4)], [group("卷一", [chapter("1"), chapter("2")]), group("卷二", [chapter("3")])]);
        expect(chaptersToRead(outline, ["group:/卷一"], null)).toEqual(["3", "4", "1", "2"]);
        expect(chaptersToRead(outline, ["group:/卷一"], "2")).toEqual(["2", "3", "4", "1"]);
        expect(chaptersToRead(outline, [], "不在书里")).toEqual(["1", "2", "3", "4"]);
    });
});
