/** 目录里的查找：章号的几种写法、拍点与章名命中、命中处的截取。 */

import {describe, expect, it} from "bun:test";

import {chapterNumberOf, excerpt, markMatch, searchOutline} from "./chapters-search";
import type {OutlineChapter, OutlineNode} from "./chapters-outline";

const chapter = (index: number, title: string | null): OutlineChapter => ({kind: "chapter", chapter: String(index), index, title});
const group = (title: string, children: readonly OutlineChapter[]): OutlineNode => ({kind: "group", key: `group:/${title}`, volume: 0, title, children, chapters: children.length});
const outline = [group("第一卷", [chapter(1, "好哥哥真难当"), chapter(2, "用钱说话"), chapter(12, null)]), group("第二卷", [chapter(21, null), chapter(120, null)])];
const digests = {
    "2": {beats: 3, written: 1, line: "用钱说话；订蛋糕", list: [{id: "a", text: "办一张卡，存进零花钱", written: true}, {id: "b", text: "订草莓蛋糕", written: false}, {id: "c", text: "星瑾看见蛋糕和那张卡", written: false}]},
    "21": {beats: 1, written: 0, line: "巡检组重查旧址魔偶"},
};
const find = (query: string) => {
    const got = searchOutline(outline, query, digests, (index) => `第 ${String(index)} 章`);
    const ids: string[] = [];
    const walk = (nodes: readonly OutlineNode[]): void => nodes.forEach((node) => (node.kind === "chapter" ? ids.push(node.chapter) : walk(node.children)));
    walk(got.nodes);
    return {...got, ids};
};

describe("章号", () => {
    it("阿拉伯数字与中文数字、带不带“第”“章”与空格都认；不是章号的不认", () => {
        expect(["第12章", "第 12 章", "第十二章", "十二"].map((query) => chapterNumberOf(query)?.index)).toEqual([12, 12, 12, 12]);
        expect([chapterNumberOf("一百零五")?.index, chapterNumberOf("二十")?.index, chapterNumberOf("一二")?.index]).toEqual([105, 20, 12]);
        expect([chapterNumberOf("12")?.exact, chapterNumberOf("第12")?.exact, chapterNumberOf("蛋糕")]).toEqual([false, true, null]);
    });

    it("写了“第”或“章”只认这个号；只写数字时别的章也留下，同号的排最前、它的卷跟着提前", () => {
        expect(find("第12章").ids).toEqual(["12"]);
        expect(find("第十二章").ids).toEqual(["12"]);
        expect(find("第2章").ids).toEqual(["2"]);
        expect(find("120").ids).toEqual(["120"]);
        expect(find("21").ids[0]).toBe("21");
        expect(find("12").ids).toEqual(["12", "120"]);
    });
});

describe("拍点与卷名", () => {
    it("按拍点的字找到那一章，说得出是哪几拍；只有微摘的章按微摘算", () => {
        const cake = find("蛋糕");
        expect(cake.ids).toEqual(["2"]);
        expect(cake.hits.get("2")).toEqual({number: false, beats: [1, 2], line: false});
        expect([cake.chapters, cake.beats]).toEqual([1, 2]);
        expect(find("魔偶").hits.get("21")).toEqual({number: false, beats: [], line: true});
    });

    it("卷名命中时整卷留下", () => {
        expect(find("第二卷").ids).toEqual(["21", "120"]);
    });
});

describe("标亮与截取", () => {
    it("不计较空白；远处的命中只留前后几个字，命中词总在里面", () => {
        expect(markMatch("第 12 章", "第12章")).toEqual({before: "", hit: "第 12 章", after: ""});
        expect(markMatch("好哥哥", "姐姐")).toBeNull();
        const cut = excerpt(markMatch("被软禁在旧址的那几年里靠彗做的魔偶逃脱以后就一直没有再回去过那个地方了", "魔偶")!);
        expect(cut).toEqual({before: "…年里靠彗做的", hit: "魔偶", after: "逃脱以后就一直没有再回去过那…"});
    });
});
