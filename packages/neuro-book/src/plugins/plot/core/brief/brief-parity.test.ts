/**
 * 本章剧情怎么分页、怎么画都不碰这里：程序算细纲、拼简报与发给写手模型的内容一个字都不能变（w76 item 245）。
 * 用真实的 PlotWorld、chapterOutline、composeBrief 与 composePipelineBrief 核对同一章在含节拍注释、整章注释、
 * 历史组注释与保密红线下的完整模型输入，确保界面合并前后发给模型的内容逐字相同。
 */

import {describe, expect, test} from "bun:test";

import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import type {InstructionSnapshot} from "../../shared/instructions";
import {addRow, chapter, PlotWorld, present} from "../../testing/world";
import {chapterOutline} from "../outline";
import {composeBrief, composePipelineBrief} from "./index";

const digest = (text: string) => `sha:${String(text.length)}`;

function buildSampleChapter() {
    const w = new PlotWorld(["1", "2"]);
    const xia = w.person("星瑕");
    const jin = w.person("星瑾");
    const secretGuarded = w.point("哥哥真实身份", xia, {保密: "secret", 表现: "提到旧名就岔开"});
    const secretTouched = w.point("账本里的密钥", xia, {保密: "secret"});
    const seed = w.foreshadow("旧怀表");

    w.change(chapter("1", 1), {
        text: "星瑾在家中枯等多年",
        cast: [present(jin)],
        patches: [addRow(xia, secretGuarded, {程度: "knows"})],
        told: [{source: "outline", chapter: "1", order: 1, anchor: "枯等"}],
    });
    const b1 = w.change(chapter("2", 1), {
        text: "星瑕在钟楼拆开旧信",
        cast: [present(xia), present(jin)],
        told: [{source: "outline", chapter: "2", order: 1, anchor: "拆信", marks: [{kind: MARK_IDS.node, version: 1, foreshadow: seed, role: "plant"}]}],
    });
    const b2 = w.change(chapter("2", 2), {
        text: "星瑾追问账本下落",
        cast: [present(xia), present(jin)],
        told: [{source: "outline", chapter: "2", order: 2, anchor: "追问", marks: [{kind: MARK_IDS.reveal, version: 1, point: secretTouched, mode: "hint"}]}],
    });

    // 同一章带齐节拍注释、历史组注释、整章注释，确保全部原样进入模型简报。
    w.publish([
        {ref: {kind: "record", id: "tmp:n-beat"}, after: {id: "tmp:n-beat", kind: RECORD_IDS.outlineNote, version: 1, data: {text: "先写手指发抖再看信封", chapter: "2", beat: b1}}},
        {ref: {kind: "record", id: "tmp:n-group"}, after: {id: "tmp:n-group", kind: RECORD_IDS.outlineNote, version: 1, data: {text: "这一段节奏压慢", chapter: "2", beats: [b1, b2]}}},
        {ref: {kind: "record", id: "tmp:n-chapter"}, after: {id: "tmp:n-chapter", kind: RECORD_IDS.outlineNote, version: 1, data: {text: "整章雨声不断，对话压短", chapter: "2"}}},
    ]);

    const instruction: InstructionSnapshot = {
        chapter: "2",
        version: "v1",
        readerChange: "让读者怀疑星瑕藏了事",
        avoid: ["不要提父母下落"],
    };
    return {w, b1, b2, instruction};
}

describe("界面怎么改，发给模型的内容逐字不变", () => {
    test("同一章的 chapterOutline、composeBrief 与 composePipelineBrief 逐字保持原样", () => {
        const {w, b1, b2, instruction} = buildSampleChapter();
        const view = w.view();
        const outline = chapterOutline(view, "2");
        expect(outline.groups).toHaveLength(1);
        expect(outline.groups[0]!.beats.map((beat) => beat.text)).toEqual(["星瑕在钟楼拆开旧信", "星瑾追问账本下落"]);
        expect(outline.notes.map((note) => note.text)).toEqual(["整章雨声不断，对话压短"]);
        expect(outline.groups[0]!.notes.map((note) => note.text)).toEqual(["这一段节奏压慢"]);
        expect(outline.groups[0]!.beats[0]!.notes.map((note) => note.text)).toEqual(["先写手指发抖再看信封"]);

        const brief = composeBrief({
            view,
            chapter: "2",
            targetWords: 3000,
            pluginVersion: "test",
            digest,
            instruction,
        });
        if (typeof brief === "string") throw new Error(brief);

        const pipeline = composePipelineBrief({
            view,
            chapter: "2",
            title: "雨夜钟楼",
            targetWords: 3000,
            pluginVersion: "test",
            digest,
            instruction,
        });
        if (typeof pipeline === "string") throw new Error(pipeline);

        const expectedBrief = [
            "## 写作指示",
            "读完这一章读者该有什么变化：让读者怀疑星瑕藏了事",
            "不写的：不要提父母下落",
            "",
            "## 细纲",
            "作者注释：整章雨声不断，对话压短",
            "接上一章：停在“星瑾在家中枯等多年”；在场：星瑾",
            "第 1 场",
            "在场：星瑕、星瑾",
            "作者注释：这一段节奏压慢",
            "- 星瑕在钟楼拆开旧信",
            "作者注释：先写手指发抖再看信封",
            "- 星瑾追问账本下落",
            "",
            "## 本章计划",
            "星瑕在钟楼拆开旧信",
            "星瑾追问账本下落",
            "",
            "## 简报",
            "",
            "### 通则",
            "没列为知道的人一律当作不知道。",
            "读者已知只是事实，不是要写出的效果。",
            "简报里的人名、设定以外的东西，按本章允许新增的规则处理。",
            "",
            "### 这一场的秘密",
            "哥哥真实身份",
            "真相：哥哥真实身份（哥哥真实身份）",
            "写手知道；知道的：星瑕；不知道的：星瑾；误信的：无",
            "账本里的密钥",
            "真相：账本里的密钥（账本里的密钥）",
            "写手知道；知道的：无；不知道的：星瑕、星瑾；误信的：无",
            "",
            "### 在场的人",
            "以下是动机，只用来决定他说什么、做什么。",
            "星瑕",
            "星瑾",
            "其他人之间没有特别的态度",
            "",
            "### 场景条件",
            "细纲与计划没写场景条件",
            "",
            "### 称谓",
            "无",
            "",
            "### 伏笔",
            "旧怀表",
            "埋下；不要点破",
            "",
            "### 决策",
            "无",
            "",
            "### 读者已知",
            "无",
            "",
            "### 本章允许新增什么",
            "场景里的小细节可以编，以不透露技术水平、社会制度、地理为限，拿不准就用泛称。",
            "不许新增有名字的人物、地点、物品、世界设定、数值（数量也算）。",
            "不许改变细纲写定的结果。",
            "",
            "### 自陈的格式",
            "自陈分三栏：新出现的名字与事实、拿不准的、偏离细纲的。",
            "",
            "## 涉及条目的样子",
            "星瑕",
            "星瑾",
            "",
            "## 上一章末尾",
            "无",
            "",
            "## 目标字数",
            "3000",
        ].join("\n");

        // 核对简报逐字与改动前一致（含细纲、接上一章、三类作者注释、保密红线、人物与伏笔）。
        expect(brief.text).toBe(expectedBrief);
        // 核对写手管线发给模型的简报：带章名、去自陈格式，其余细纲/注释/秘密/人物/伏笔逐字不变。
        expect(pipeline.text).toContain("章名：雨夜钟楼");
        expect(pipeline.text).toContain([
            "## 细纲",
            "作者注释：整章雨声不断，对话压短",
            "接上一章：停在“星瑾在家中枯等多年”；在场：星瑾",
            "第 1 场",
            "在场：星瑕、星瑾",
            "作者注释：这一段节奏压慢",
            "- 星瑕在钟楼拆开旧信",
            "作者注释：先写手指发抖再看信封",
            "- 星瑾追问账本下落",
        ].join("\n"));
        expect(pipeline.text).toContain("哥哥真实身份");
        expect(pipeline.text).toContain("账本里的密钥");
        expect(pipeline.beats.map((beat) => beat.id)).toEqual([b1, b2]);
    });
});
