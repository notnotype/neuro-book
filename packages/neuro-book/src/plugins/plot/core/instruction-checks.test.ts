import {describe, expect, test} from "bun:test";

import {INSTRUCTION_DIAGNOSTIC_IDS, MARK_IDS, RECORD_IDS} from "../shared/declarations";
import type {InstructionSnapshot} from "../shared/instructions";
import {chapter, drafts, end, PlotWorld, present} from "../testing/world";
import {instructionDiagnostics} from "./instruction-checks";

const CHAPTERS = Array.from({length: 12}, (_, index) => `ch${String(index + 1)}`);
const snap = (chapterId: string, extra: Partial<InstructionSnapshot> = {}): InstructionSnapshot => ({chapter: chapterId, version: "v1", ...extra});
function setup(snapshots: InstructionSnapshot[]) {
    const diagnostics = instructionDiagnostics({all: () => snapshots});
    return (w: PlotWorld, id: keyof typeof INSTRUCTION_DIAGNOSTIC_IDS, at = end("ch12")) => diagnostics[INSTRUCTION_DIAGNOSTIC_IDS[id]]!(w.view(), at, "actual");
}

describe("plot.decisions 输出 8、验收 4：写作指示的检查", () => {
    test("视角人物不在场：第 6 章指示的视角人物是星瑾，本章的变更里她都不在场：提示；有一条里在场、或有没记参与者的变更、或本章没有变更：不报", () => {
        const w = new PlotWorld(CHAPTERS);
        const [jin, brother] = [w.person("星瑾"), w.person("哥哥")];
        const run = setup([snap("ch6", {pov: {kind: "entry", id: jin}})]);
        // 本章没有任何变更：不知道，不报。
        expect(run(w, "povAbsent")).toEqual([]);
        w.change(chapter("ch6"), {cast: [present(brother)]});
        const found = run(w, "povAbsent");
        expect(found.map((finding) => finding.key)).toEqual([{objects: [{kind: "entry", id: jin}], range: {from: "ch6", to: "ch6"}}]);
        // 有一条没记参与者的变更：不知道她在不在，不报。
        const uncast = w.change(chapter("ch6", 5));
        expect(run(w, "povAbsent")).toEqual([]);
        expect(uncast).toBeDefined();
        // 另一章：她在场了就不报。
        const w2 = new PlotWorld(CHAPTERS);
        const [jin2, brother2] = [w2.person("星瑾"), w2.person("哥哥")];
        const run2 = setup([snap("ch6", {pov: {kind: "entry", id: jin2}})]);
        w2.change(chapter("ch6"), {cast: [present(brother2)]});
        w2.change(chapter("ch6", 5), {cast: [present(jin2)]});
        expect(run2(w2, "povAbsent")).toEqual([]);
        // 读取位置在第 6 章之前：这一章还没发生，不报。
        const w3 = new PlotWorld(CHAPTERS);
        const [jin3, brother3] = [w3.person("星瑾"), w3.person("哥哥")];
        const run3 = setup([snap("ch6", {pov: {kind: "entry", id: jin3}})]);
        w3.change(chapter("ch6"), {cast: [present(brother3)]});
        expect(run3(w3, "povAbsent", end("ch5"))).toEqual([]);
    });

    test("补叙的那一拍对不上：补叙某一拍 X，本章补叙讲述里没有 X、同场拍或同时拍时提示；X 不存在或没有先后也报", () => {
        const w = new PlotWorld(CHAPTERS);
        w.texts.set("ch2", "第二章的事。\n");
        w.texts.set("ch6", "第六章当下。第六章推进。回忆起老屋。\n");
        const target = w.change(chapter("ch2", 1), {told: [{source: "chapter", chapter: "ch2", quote: "第二章的事"}]});
        // 第 6 章已有两条主序拍，随后讲早期拍的讲述因先后早于前面主序被判为补叙（class === "flashback"）。
        w.change(chapter("ch6", 1), {told: [{source: "chapter", chapter: "ch6", quote: "第六章当下"}]});
        w.change(chapter("ch6", 2), {told: [{source: "chapter", chapter: "ch6", quote: "第六章推进"}]});
        const run = setup([snap("ch6", {timeMode: {flashback: target}})]);
        expect(run(w, "flashbackMismatch").map((finding) => finding.key)).toEqual([{range: {from: "ch6", to: "ch6"}}]);

        // 同属一场戏的另一拍在第 6 章补叙讲述：对得上。
        const sceneIds = w.publish([{ref: {kind: "record", id: "tmp:sc"}, after: {id: "tmp:sc", kind: RECORD_IDS.beatScene, version: 1, data: {title: "老屋"}}}]);
        const scene = sceneIds["tmp:sc"]!;
        const storedTarget = structuredClone(w.world.data.changes.get(target)!);
        w.publish([{ref: {kind: "change", id: target}, after: {...storedTarget, marks: [{kind: MARK_IDS.inScene, version: 1, scene}]}}]);
        w.change(chapter("ch2", 2), {marks: [{kind: MARK_IDS.inScene, version: 1, scene}], told: [{source: "chapter", chapter: "ch6", quote: "回忆起老屋"}]});
        expect(run(w, "flashbackMismatch")).toEqual([]);

        // 与 X 同时的拍在第 6 章补叙讲述：也对得上。
        const wSim = new PlotWorld(CHAPTERS);
        wSim.texts.set("ch2", "甲。\n");
        wSim.texts.set("ch6", "当下。推进。同时乙。\n");
        const x = wSim.change(chapter("ch2", 1), {told: [{source: "chapter", chapter: "ch2", quote: "甲"}]});
        wSim.change(chapter("ch6", 1), {told: [{source: "chapter", chapter: "ch6", quote: "当下"}]});
        wSim.change(chapter("ch6", 2), {told: [{source: "chapter", chapter: "ch6", quote: "推进"}]});
        wSim.change(chapter("ch2", 2), {
            when: [{kind: "after", of: x, edge: "start", gap: {min: 0, max: 0, unit: "minute"}, basis: {kind: "author"}}],
            told: [{source: "chapter", chapter: "ch6", quote: "同时乙"}],
        });
        expect(setup([snap("ch6", {timeMode: {flashback: x}})])(wSim, "flashbackMismatch")).toEqual([]);

        // X 不存在或没有先后：报。
        const wBad = new PlotWorld(CHAPTERS);
        const unordered = wBad.change({kind: "unscheduled"});
        expect(setup([snap("ch6", {timeMode: {flashback: "c9999"}})])(wBad, "flashbackMismatch")).toHaveLength(1);
        expect(setup([snap("ch6", {timeMode: {flashback: unordered}})])(wBad, "flashbackMismatch")).toHaveLength(1);
    });

    test("写作指示反复出现：同一句“不写的”连续出现在 3 章以上相邻的快照里：一条，范围是第一章到最后一章；中间隔着没有快照的章就断开", () => {
        const w = new PlotWorld(CHAPTERS);
        const run = setup([
            snap("ch2", {avoid: ["别写天气"]}),
            snap("ch3", {avoid: ["别写天气", "别写梦"]}),
            snap("ch4", {avoid: ["别写天气"]}),
            snap("ch6", {avoid: ["别写天气"]}),
            snap("ch7", {avoid: ["别写天气"]}),
            snap("ch8", {other: "语气冷一点"}),
            snap("ch9", {other: "语气冷一点"}),
            snap("ch10", {other: "语气冷一点"}),
        ]);
        expect(run(w, "repeated").map((finding) => finding.key)).toEqual([{range: {from: "ch2", to: "ch4"}}, {range: {from: "ch8", to: "ch10"}}]);
        // 读取位置在第 9 章：第 10 章的快照还没到，只有两章，不报“其他”。
        expect(run(w, "repeated", end("ch9")).map((finding) => finding.key)).toEqual([{range: {from: "ch2", to: "ch4"}}]);
    });

    test("相关的已定决策（挂在本章或视角人物上）追加进发现的对象里", () => {
        const w = new PlotWorld(CHAPTERS);
        const [jin, brother] = [w.person("星瑾"), w.person("哥哥")];
        const decision = w.decision("第 6 章从星瑾的视角写", {about: [{kind: "chapter", id: "ch6"}], conclusion: "x"});
        const run = setup([snap("ch6", {pov: {kind: "entry", id: jin}})]);
        w.change(chapter("ch6"), {cast: [present(brother)]});
        expect(run(w, "povAbsent")[0]!.objects).toContainEqual({kind: "decision", id: decision});
    });
});

describe("plot.decisions 输出 8：分段讲两条线的章，视角人物的在场按各段的线合起来判", () => {
    test("视角人物只在回溯段那条线上在场：不报；各段里都不在场才报", () => {
        const w = new PlotWorld(CHAPTERS);
        const [jin, brother] = [w.person("星瑾"), w.person("哥哥")];
        const cut = w.change(chapter("ch7", 10));
        const ids = w.publish([
            {ref: {kind: "change", id: "tmp:f"}, after: {...drafts.change("tmp:f", chapter("ch7", 90)), nature: "fork", fork: {line: "tmp:r1", name: "回溯", parent: "main", cut, type: "branch"}}},
            {ref: {kind: "change", id: "tmp:own"}, after: drafts.change("tmp:own", {...chapter("ch9", 40), line: "tmp:r1"}, {cast: [present(jin)]})},
        ]);
        w.change(chapter("ch9", 1), {cast: [present(brother)]});
        w.world = w.world.withOptions({...w.world.options, chapterLines: new Map([["ch9", [{line: "main", from: 1}, {line: ids["tmp:r1"]!, from: 30}]]])});
        const run = setup([snap("ch9", {pov: {kind: "entry", id: jin}})]);
        expect(run(w, "povAbsent")).toEqual([]);
        const w2 = new PlotWorld(CHAPTERS);
        const [jin2, brother2] = [w2.person("星瑾"), w2.person("哥哥")];
        w2.change(chapter("ch9", 1), {cast: [present(brother2)]});
        expect(setup([snap("ch9", {pov: {kind: "entry", id: jin2}})])(w2, "povAbsent")).toHaveLength(1);
    });
});
