/** 候选稿的对照（docs/specs/writing/pipeline.md 的“窗口里的写作”）。 */

import {describe, expect, it} from "bun:test";

import {draftView, foldDraft} from "./draft-view";
import type {DraftParagraph, DraftView} from "./draft-view";

/** 一段画出来的样子：`[-删掉-]`、`[+补上+]`、`{留住}`、`#` 是小印。 */
const drawn = (paragraph: DraftParagraph): string => paragraph.pieces.map((piece) => {
    const text = piece.keep ? `{${piece.text}}` : piece.text;
    return `${piece.mark === "same" ? text : piece.mark === "del" ? `[-${text}-]` : `[+${text}+]`}${piece.sealed ? "#" : ""}`;
}).join("");
const lines = (view: DraftView): string[] => view.paragraphs.map(drawn);

describe("改动写在同一段里", () => {
    it("删掉的字留在它原来的位置，不堆到段尾", () => {
        const view = draftView("“今夜不渡了。”船家头也不抬，“水涨了三尺，过不去。”", "“今夜不渡。”船家头也不抬，“水涨了三尺。”", []);
        expect(lines(view)).toEqual(["“今夜不渡[-了-]。”船家头也不抬，“水涨了三尺[-，过不去-]。”"]);
        expect(view.changes).toBe(1);
    });

    it("换掉的字先写旧的再写新的", () => {
        expect(lines(draftView("他把灯笼挂在船头。", "他把灯笼挂在桅杆。", []))).toEqual(["他把灯笼挂在[-船头-][+桅杆+]。"]);
    });

    it("整句重写：先写完整的旧句再写完整的新句，不按碰巧相同的字切碎", () => {
        const view = draftView("这一刻，她终于明白了金钱与尊严之间那种难以言喻的重量。", "她用指甲把卡边翘起的一角压平，压了两次才平。", []);
        expect(lines(view)).toEqual(["[-这一刻，她终于明白了金钱与尊严之间那种难以言喻的重量-][+她用指甲把卡边翘起的一角压平，压了两次才平+]。"]);
    });

    it("去掉删掉的字，正好是新的一稿；去掉补上的字，正好是旧的一稿", () => {
        const before = "雨是在戌时落下来的。\n\n沈砚心中一沉，一种难以言喻的不安涌上心头。\n\n对岸什么都看不见。\n\n“上来吧。”";
        const after = "雨是在戌时落下来的。\n\n沈砚没有走。他用拇指抹掉铜符上的雨水。\n\n对岸只有水声。\n\n船家把灯挂了回去。\n\n“上来吧。”";
        const pieces = draftView(before, after, ["只有水声"]).paragraphs.flatMap((paragraph) => paragraph.pieces);
        const without = (mark: "add" | "del"): string => pieces.filter((piece) => piece.mark !== mark).map((piece) => piece.text).join("");
        expect(without("del")).toBe(after.replaceAll("\n", ""));
        expect(without("add")).toBe(before.replaceAll("\n", ""));
    });

    it("一字没改：没有改动", () => {
        expect(draftView("甲\n\n乙", "甲\n\n乙", []).changes).toBe(0);
    });
});

describe("留住的原句", () => {
    it("整句标出来，句尾一枚小印；句子中间改过也还是一句", () => {
        expect(lines(draftView(null, "他停住了。雨水连成一条线。", ["雨水连成一条线"]))).toEqual(["他停住了。{雨水连成一条线}#。"]);
        const edited = draftView("火苗晃了晃，才站稳。", "火苗晃了两晃，才站稳。", ["火苗晃了两晃"]);
        expect(drawn(edited.paragraphs[0]!).match(/#/gu)).toHaveLength(1);
        expect(edited.keeps).toBe(1);
    });

    it("这一稿里已经找不到的原句不算留住", () => {
        expect(draftView(null, "他停住了。", ["雨水连成一条线", " "]).keeps).toBe(0);
    });
});

describe("没改的段收起来", () => {
    const paragraphs = (changed: readonly boolean[]): DraftParagraph[] => changed.map((value) => ({pieces: [], changed: value}));
    const shape = (changed: readonly boolean[]): Array<number | string> => foldDraft(paragraphs(changed)).map((block) => (block.kind === "fold" ? `${String(block.index)}+${String(block.count)}` : block.index));

    it("改动上下各留一段，其余折成一行", () => {
        expect(shape([false, false, false, false, true, false, false, false])).toEqual(["0+3", 3, 4, 5, "6+2"]);
    });

    it("有留住的原句的段不折", () => {
        const plain: DraftParagraph = {pieces: [{text: "平", mark: "same", keep: false, sealed: false}], changed: false};
        const kept: DraftParagraph = {pieces: [{text: "留", mark: "same", keep: true, sealed: true}], changed: false};
        const blocks = foldDraft([plain, plain, kept, plain, plain, plain]);
        expect(blocks.map((block) => (block.kind === "fold" ? `折${String(block.count)}` : block.index))).toEqual(["折2", 2, "折3"]);
    });

    it("只剩一段没改的不值得折", () => {
        expect(shape([false, false, true, false, false])).toEqual([0, 1, 2, 3, 4]);
    });
});
