/** 章节目录改动的位置计算（同目录 `ChaptersView.md` 的“改动”）：名字的毛病、上移下移、拖动的落点。 */

import {describe, expect, it} from "bun:test";

import type {BinderNode, ChapterItem} from "@notnotype/nb-canon/schema";

import {dropOn, nameProblem, orderedChaptersIn, stepChapters, stepMove, volumesIn, wouldChangeOutline} from "./chapters-edit";
import {buildOutline} from "./chapters-outline";

const chapter = (id: string): BinderNode => ({kind: "chapter", id});
const group = (title: string, children: readonly BinderNode[]): BinderNode => ({kind: "group", title, children});
const items = (count: number): ChapterItem[] => Array.from({length: count}, (_, at) => ({id: String(at + 1), index: at + 1, title: null, lines: []}));

/** 序章散在最前，两卷，一个空卷，后记散在最后。 */
const outline = buildOutline(items(6), [chapter("1"), group("卷一", [chapter("2"), chapter("3")]), group("卷二", [chapter("4"), chapter("5")]), group("空卷", []), chapter("6")]);
const [one, two, empty] = ["group:/卷一", "group:/卷二", "group:/空卷"] as const;
const inUpper = () => true;
const inLower = () => false;

describe("名字", () => {
    it("空的、有写不进文件名的字符时说出毛病，章与卷同一条规矩；全角标点可以用", () => {
        for (const kind of ["chapter", "volume"] as const) {
            expect(nameProblem(kind, "  ", [])).toBe("nameEmpty");
            expect(nameProblem(kind, "谁/是谁?", [])).toBe("nameChars");
            expect(nameProblem(kind, "<script>alert(1)</script>", [])).toBe("nameChars");
            expect(nameProblem(kind, "你是谁？《上》", [])).toBeNull();
        }
    });

    it("长度按写进文件名的字节数算：80 个汉字可以，81 个不行；英文能写到 240 个字母", () => {
        expect(nameProblem("chapter", "长".repeat(80), [])).toBeNull();
        expect(nameProblem("chapter", "长".repeat(81), [])).toBe("nameLong");
        expect(nameProblem("volume", "a".repeat(240), [])).toBeNull();
        expect(nameProblem("volume", "a".repeat(241), [])).toBe("nameLong");
        expect(nameProblem("chapter", "🌊".repeat(61), [])).toBe("nameLong");
    });

    it("与同级的重名时说出毛病，前后空白与大小写不算不同", () => {
        expect(nameProblem("chapter", " Dawn ", ["dawn"])).toBe("nameTakenChapter");
        expect(nameProblem("volume", "卷一", ["卷一", "卷二"])).toBe("nameTakenVolume");
        expect(nameProblem("volume", "卷三", ["卷一", "卷二"])).toBeNull();
    });
});

describe("上移、下移", () => {
    it("章在卷里越过相邻的章；到了卷边进相邻的那一卷，全书的头尾为止", () => {
        expect(stepMove(outline, "chapter:3", -1)).toEqual({kind: "chapter", chapter: "3", place: {before: "2"}});
        expect(stepMove(outline, "chapter:4", 1)).toEqual({kind: "chapter", chapter: "4", place: {after: "5"}});
        expect(stepMove(outline, "chapter:3", 1)).toEqual({kind: "chapter", chapter: "3", place: {before: "4"}});
        expect(stepMove(outline, "chapter:4", -1)).toEqual({kind: "chapter", chapter: "4", place: {volume: 0}});
        expect(stepMove(outline, "chapter:5", 1)).toEqual({kind: "chapter", chapter: "5", place: {volume: 2}});
        expect(stepMove(outline, "chapter:2", -1)).toEqual({kind: "chapter", chapter: "2", place: {after: "1"}});
        expect(stepMove(outline, "chapter:1", -1)).toBeNull();
        expect(stepMove(outline, "chapter:6", 1)).toBeNull();
    });

    it("卷越过相邻的卷，不把散章当成卷；头一卷不能上移，末一卷不能下移", () => {
        expect(stepMove(outline, two, -1)).toEqual({kind: "volume", volume: 1, place: {before: 0}});
        expect(stepMove(outline, two, 1)).toEqual({kind: "volume", volume: 1, place: {after: 2}});
        expect(stepMove(outline, one, -1)).toBeNull();
        expect(stepMove(outline, empty, 1)).toBeNull();
    });
});

describe("拖动的落点", () => {
    it("章落在章的上半边放在它前面，下半边放在它后面；落在卷头上放进那一卷", () => {
        expect(dropOn(outline, "chapter:2", "chapter:5", inUpper)).toEqual({how: "before", target: "chapter:5", move: {kind: "chapter", chapter: "2", place: {before: "5"}}});
        expect(dropOn(outline, "chapter:2", "chapter:5", inLower)).toEqual({how: "after", target: "chapter:5", move: {kind: "chapter", chapter: "2", place: {after: "5"}}});
        expect(dropOn(outline, "chapter:2", empty, inUpper)).toEqual({how: "into", target: empty, move: {kind: "chapter", chapter: "2", place: {volume: 2}}});
    });

    it("放下也不会变的位置没有落点：自己、紧挨着自己的那条缝、已经是最后一章的卷", () => {
        expect(dropOn(outline, "chapter:2", "chapter:2", inUpper)).toBeNull();
        expect(dropOn(outline, "chapter:2", "chapter:3", inUpper)).toBeNull();
        expect(dropOn(outline, "chapter:3", "chapter:2", inLower)).toBeNull();
        expect(dropOn(outline, "chapter:3", one, inUpper)).toBeNull();
        expect(dropOn(outline, "chapter:2", one, inUpper)).not.toBeNull();
    });

    it("空白处是全书末尾：最后一项是章时跟在它后面，是卷时放进去", () => {
        expect(dropOn(outline, "chapter:2", null, inUpper)?.move).toEqual({kind: "chapter", chapter: "2", place: {after: "6"}});
        expect(dropOn(buildOutline(items(2), [group("甲", [chapter("1")]), group("乙", [chapter("2")])]), "chapter:1", null, inUpper)?.move).toEqual({kind: "chapter", chapter: "1", place: {volume: 1}});
    });

    it("卷贴着指针所在的那一卷放，在它里面的章上也算；散章上、自己里面没有落点", () => {
        expect(dropOn(outline, one, "chapter:5", inLower)).toEqual({how: "after", target: two, move: {kind: "volume", volume: 0, place: {after: 1}}});
        expect(dropOn(outline, empty, two, inUpper)?.move).toEqual({kind: "volume", volume: 2, place: {before: 1}});
        expect(dropOn(outline, one, two, inUpper)).toBeNull();
        expect(dropOn(outline, one, "chapter:2", inUpper)).toBeNull();
        expect(dropOn(outline, one, "chapter:6", inUpper)).toBeNull();
    });

    it("嵌套的卷只在自己那一层里排；卷的序号按从上到下含嵌套数", () => {
        const nested = buildOutline(items(3), [group("上部", [group("甲", [chapter("1")]), group("乙", [chapter("2")])]), group("下部", [chapter("3")])]);
        expect(volumesIn(nested).map((item) => [item.title, item.volume])).toEqual([["上部", 0], ["甲", 1], ["乙", 2], ["下部", 3]]);
        expect(dropOn(nested, "group:group:/上部/甲", "chapter:2", inLower)?.move).toEqual({kind: "volume", volume: 1, place: {after: 2}});
        expect(dropOn(nested, "group:group:/上部/甲", "chapter:3", inLower)).toBeNull();
    });

    it("多选章拖拽：倒序传入也按原目录阅读相对序保序，连续章原地放下为 null，分散章拖到已选章旁可聚拢且锚点合法", () => {
        // 倒序传入 [chapter:5, chapter:2]，拖入空卷 -> 保序 [2, 5]
        expect(dropOn(outline, ["chapter:5", "chapter:2"], empty, inUpper)).toEqual({
            how: "into",
            target: empty,
            move: {kind: "chapters", chapters: ["2", "5"], place: {volume: 2}},
        });
        // 连续相邻章 [2, 3] 拖到自己或卷一末尾 -> 整树无变化，返回 null
        expect(dropOn(outline, ["chapter:2", "chapter:3"], "chapter:2", inUpper)).toBeNull();
        expect(dropOn(outline, ["chapter:2", "chapter:3"], "chapter:3", inLower)).toBeNull();
        expect(dropOn(outline, ["chapter:2", "chapter:3"], one, inUpper)).toBeNull();
        // 分散多选 [1, 4, 6] 拖到已选的 chapter:4 下半边：聚拢到卷二且后端锚点取非选中的 chapter:5，绝不自指
        const gathered = dropOn(outline, ["chapter:6", "chapter:1", "chapter:4"], "chapter:4", inLower);
        expect(gathered).toEqual({
            how: "after",
            target: "chapter:4",
            move: {kind: "chapters", chapters: ["1", "4", "6"], place: {before: "5"}},
        });
        expect(wouldChangeOutline(outline, ["1", "4", "6"], {before: "5"})).toBe(true);
        expect(orderedChaptersIn(outline, new Set(["6", "2", "1"]))).toEqual(["1", "2", "6"]);
    });

    it("多选章批量上下移：同卷保持相对次序整体移一格，跨卷返回 cross-volume", () => {
        const vol = buildOutline(items(4), [group("卷一", [chapter("1"), chapter("2"), chapter("3"), chapter("4")])]);
        expect(stepChapters(vol, ["3", "2"], -1)).toEqual({
            status: "ok",
            move: {kind: "chapters", chapters: ["2", "3"], place: {before: "1"}},
        });
        expect(stepChapters(vol, ["2", "3"], 1)).toEqual({
            status: "ok",
            move: {kind: "chapters", chapters: ["2", "3"], place: {after: "4"}},
        });
        expect(stepChapters(vol, ["1", "2"], -1)).toEqual({status: "edge"});
        expect(stepChapters(vol, ["3", "4"], 1)).toEqual({status: "edge"});
        expect(stepChapters(outline, ["2", "4"], -1)).toEqual({status: "cross-volume"});
    });
});
