/**
 * 拍、一场戏、视角与标签的读取推导测试（docs/specs/plot/beats.md 输出 1、10、11、12、18、21）。
 */

import {describe, expect, it} from "bun:test";
import type {PluginRecord, StoryChange} from "@notnotype/nb-canon/schema";

import {MARK_IDS, PALETTE_COLORS, RECORD_IDS} from "../../shared/declarations";
import {PlotWorld} from "../../testing/world";
import {
    beatCardColor,
    beatLabels,
    beatLook,
    beatPairKey,
    beatPlace,
    chapterTellingsView,
    joinSceneHints,
    listPerspectives,
    resolvePerspective,
} from "./read";

function putRecord(world: PlotWorld, id: string, kind: string, data: unknown): string {
    return world.publish([{ref: {kind: "record", id}, after: {id, kind, version: 1, data} satisfies PluginRecord}])[id]!;
}

function updateChange(world: PlotWorld, id: string, patch: Partial<StoryChange>): void {
    const existing = world.world.data.changes.get(id)!;
    world.publish([{ref: {kind: "change", id}, after: {...existing, ...patch}}]);
}

function deleteRecord(world: PlotWorld, id: string, mergedInto?: string): void {
    const existing = world.world.data.records.get(id)!;
    world.publish([{ref: {kind: "record", id}, after: {...existing, deleted: true, ...(mergedInto === undefined ? {} : {mergedInto})}}]);
}

describe("plot.beats 读取推导：拍的样子、讲 N 次、地点与圆点颜色", () => {
    it("拍的样子按确定度与讲述推出，讲 N 次不含读取位置讲述，待定拍带 held 标记", () => {
        const w = new PlotWorld(["1", "2"]);
        w.texts.set("1", "夜雨落进院子。这一句稍后会被删掉。\n");
        const idea = w.change({kind: "chapter", chapter: "1", key: 1}, {
            text: "设想",
            certainty: "idea",
            told: [{source: "chapter", chapter: "1", quote: "夜雨落进院子"}],
        });
        const written = w.change({kind: "chapter", chapter: "1", key: 2}, {
            text: "已写",
            told: [
                {source: "chapter", chapter: "1", quote: "夜雨落进院子"},
                {source: "outline", chapter: "2", anchor: "再提一次"},
            ],
        });
        const unwritten = w.change({kind: "chapter", chapter: "1", key: 3}, {
            text: "未写",
            told: [{source: "outline", chapter: "1", anchor: "细纲"}],
        });
        const lostWritten = w.change({kind: "chapter", chapter: "1", key: 4}, {
            text: "失联正文",
            told: [{source: "chapter", chapter: "1", quote: "这一句稍后会被删掉"}],
        });
        const untold = w.change({kind: "unscheduled"}, {text: "暗线", told: []});
        updateChange(w, unwritten, {status: "held"});
        // 删掉正文里的那一句，使 lostWritten 的正文讲述失联
        w.texts.set("1", "夜雨落进院子。\n");

        const view = w.view();
        const get = (id: string) => view.object({kind: "change", id}) as StoryChange;
        expect(beatLook(view, get(idea))).toEqual({look: "idea", held: false, toldCount: 1});
        expect(beatLook(view, get(written))).toEqual({look: "written", held: false, toldCount: 2});
        expect(beatLook(view, get(unwritten))).toEqual({look: "unwritten", held: true, toldCount: 1});
        expect(beatLook(view, get(lostWritten))).toEqual({look: "unwritten", held: false, toldCount: 1});
        expect(beatLook(view, get(untold))).toEqual({look: "untold", held: false, toldCount: 0});
    });

    it("地点：显式 where 优先；没写时跟着未删除一场戏的 place；场已删不继承", () => {
        const w = new PlotWorld(["1"]);
        const placeEntry = w.entry({type: "地点", parent: null, folder: "", order: 0, init: {name: "长街", aliases: [], summary: "", text: [], data: {}}});
        const sc = putRecord(w, "tmp:s1", RECORD_IDS.beatScene, {title: "长街夜谈", place: {entry: placeEntry}});
        const scDel = putRecord(w, "tmp:s2", RECORD_IDS.beatScene, {title: "旧场", place: {label: "屋顶"}});

        const inherited = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "跟场", marks: [{kind: MARK_IDS.inScene, version: 1, scene: sc}]});
        const explicit = w.change({kind: "chapter", chapter: "1", key: 2}, {
            text: "自写地点",
            marks: [{kind: MARK_IDS.inScene, version: 1, scene: sc}, {kind: MARK_IDS.where, version: 1, label: "小巷"}],
        });
        const orphan = w.change({kind: "chapter", chapter: "1", key: 3}, {text: "场已删", marks: [{kind: MARK_IDS.inScene, version: 1, scene: scDel}]});
        deleteRecord(w, scDel);

        const view = w.view();
        const get = (id: string) => view.object({kind: "change", id}) as StoryChange;
        expect(beatPlace(view, get(inherited))).toEqual({place: {entry: placeEntry}, inherited: true, sceneId: sc});
        expect(beatPlace(view, get(explicit))).toEqual({place: {label: "小巷"}, inherited: false, sceneId: sc});
        expect(beatPlace(view, get(orphan))).toEqual({place: null, inherited: false, sceneId: null});
    });

    it("标签沿 mergedInto 解析、去重并忽略已删/隐藏；未知调色板格名归中性色 null", () => {
        const w = new PlotWorld(["1"]);
        const lHidden = putRecord(w, "tmp:lh", RECORD_IDS.label, {name: "隐藏", color: PALETTE_COLORS[0], hidden: true});
        const lTarget = putRecord(w, "tmp:lt", RECORD_IDS.label, {name: "主线", color: PALETTE_COLORS[1], hidden: false});
        const lMerged = putRecord(w, "tmp:lm", RECORD_IDS.label, {name: "旧名", color: PALETTE_COLORS[2], hidden: false});
        const lUnknown = putRecord(w, "tmp:lu", RECORD_IDS.label, {name: "外色", color: "custom-unknown", hidden: false});
        const lDeleted = putRecord(w, "tmp:ld", RECORD_IDS.label, {name: "已删", color: PALETTE_COLORS[3], hidden: false});

        const beat = w.change({kind: "chapter", chapter: "1", key: 1}, {
            text: "带标签",
            marks: [{kind: MARK_IDS.labels, version: 1, labels: [lHidden, lDeleted, lMerged, lTarget, lUnknown]}],
        });
        const beatUnknown = w.change({kind: "chapter", chapter: "1", key: 2}, {
            text: "未知色",
            marks: [{kind: MARK_IDS.labels, version: 1, labels: [lUnknown]}],
        });
        deleteRecord(w, lMerged, lTarget);
        deleteRecord(w, lDeleted);

        const view = w.view();
        const get = (id: string) => view.object({kind: "change", id}) as StoryChange;
        expect(beatLabels(view, get(beat)).map((item) => item.id)).toEqual([lHidden, lTarget, lUnknown]);
        expect(beatCardColor(view, get(beat))).toBe(PALETTE_COLORS[1]);
        expect(beatCardColor(view, get(beatUnknown))).toBeNull();
    });

    it("分场缺省与显式标注：同场同视角不断开，显式 before=true 只在缺省不断开处生效，章首恒不断开", () => {
        const w = new PlotWorld(["1"]);
        const pA = putRecord(w, "tmp:pa", RECORD_IDS.perspective, {name: "甲", color: "indigo", order: 1});
        const pB = putRecord(w, "tmp:pb", RECORD_IDS.perspective, {name: "乙", color: "jade", order: 0});
        const pMerged = putRecord(w, "tmp:pm", RECORD_IDS.perspective, {name: "甲旧", color: "ochre", order: 2});
        const sc = putRecord(w, "tmp:s1", RECORD_IDS.beatScene, {title: "茶馆"});

        // 第 1 条（章首，即使写了 sceneBreak 也读作不断开）
        w.change({kind: "chapter", chapter: "1", key: 1}, {
            text: "拍1",
            marks: [{kind: MARK_IDS.inScene, version: 1, scene: sc}],
            told: [{source: "outline", chapter: "1", order: 1, anchor: "a", marks: [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: pA}, {kind: MARK_IDS.sceneBreak, version: 1, before: true}]}],
        });
        // 第 2 条（同场、视角经 mergedInto 解析同为 pA -> 默认不断开）
        w.change({kind: "chapter", chapter: "1", key: 2}, {
            text: "拍2",
            marks: [{kind: MARK_IDS.inScene, version: 1, scene: sc}],
            told: [{source: "outline", chapter: "1", order: 2, anchor: "b", marks: [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: pMerged}]}],
        });
        // 第 3 条（同场同视角，但显式标了 before: true -> effectiveBreak = true）
        w.change({kind: "chapter", chapter: "1", key: 3}, {
            text: "拍3",
            marks: [{kind: MARK_IDS.inScene, version: 1, scene: sc}],
            told: [{source: "outline", chapter: "1", order: 3, anchor: "c", marks: [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: pA}, {kind: MARK_IDS.sceneBreak, version: 1, before: true}]}],
        });
        // 第 4 条（同场但换视角 pB -> 默认断开）
        w.change({kind: "chapter", chapter: "1", key: 4}, {
            text: "拍4",
            marks: [{kind: MARK_IDS.inScene, version: 1, scene: sc}],
            told: [{source: "outline", chapter: "1", order: 4, anchor: "d", marks: [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: pB}]}],
        });
        deleteRecord(w, pMerged, pA);

        const view = w.view();
        expect(listPerspectives(view).map((p) => p.id)).toEqual([pB, pA]);
        expect(resolvePerspective(view, pMerged)?.id).toBe(pA);

        const rows = chapterTellingsView(view, "1");
        expect(rows.map((row) => ({
            perspective: row.perspectiveId,
            defaultBreak: row.defaultBreak,
            explicitBreak: row.explicitBreak,
            effectiveBreak: row.effectiveBreak,
        }))).toEqual([
            {perspective: pA, defaultBreak: false, explicitBreak: false, effectiveBreak: false},
            {perspective: pA, defaultBreak: false, explicitBreak: false, effectiveBreak: false},
            {perspective: pA, defaultBreak: false, explicitBreak: true, effectiveBreak: true},
            {perspective: pB, defaultBreak: true, explicitBreak: false, effectiveBreak: true},
        ]);
    });
});

describe("plot.beats 输出 10：合成一场的提示", () => {
    it("线性相邻链提示合成一场；地点不同、时间差超一天（含设想拍自身说法与 lasts）、已忽略拍对与分支均不提示", () => {
        const w = new PlotWorld(["1", "2"]);
        // 链 1：a1 -> a2 -> a3（可合成，中间夹一个与 a2 同时的拍不阻断）
        const a1 = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "进门"});
        const a2 = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "落座", causedBy: [{change: a1}]});
        w.change({kind: "chapter", chapter: "1", key: 3}, {
            text: "窗外下雨（同时）",
            when: [{kind: "after", of: a2, gap: {min: 0, max: 0, unit: "day"}, basis: {kind: "author"}}],
        });
        const a3 = w.change({kind: "chapter", chapter: "1", key: 4}, {text: "倒茶", causedBy: [{change: a2}]});

        // 链 2：显式地点冲突 -> 不提示
        const p1 = w.change({kind: "chapter", chapter: "1", key: 10}, {text: "城东", marks: [{kind: MARK_IDS.where, version: 1, label: "城东"}]});
        w.change({kind: "chapter", chapter: "1", key: 11}, {text: "城西", causedBy: [{change: p1}], marks: [{kind: MARK_IDS.where, version: 1, label: "城西"}]});

        // 链 3：设想拍不进时间网络，但自身日期相差 3 天 -> 不提示
        const d1 = w.change({kind: "chapter", chapter: "1", key: 20}, {
            text: "初一设想",
            certainty: "idea",
            when: [{kind: "date", year: 2025, month: "m1", day: 1, basis: {kind: "author"}}],
        });
        w.change({kind: "chapter", chapter: "1", key: 21}, {
            text: "初五设想",
            certainty: "idea",
            causedBy: [{change: d1}],
            when: [{kind: "date", year: 2025, month: "m1", day: 5, basis: {kind: "author"}}],
        });

        // 链 4：持续时间超过一天 -> 不提示
        const l1 = w.change({kind: "chapter", chapter: "2", key: 1}, {
            text: "长途跋涉",
            when: [{kind: "lasts", lasts: {min: 3, max: 5, unit: "day"}, basis: {kind: "author"}}],
        });
        w.change({kind: "chapter", chapter: "2", key: 2}, {text: "抵达", causedBy: [{change: l1}]});

        const view = w.view();
        expect(joinSceneHints(view)).toEqual([{line: "main", beats: [a1, a2, a3]}]);
        // 忽略 (a2, a3) 拍对后，只剩 [a1, a2]
        expect(joinSceneHints(view, new Set([beatPairKey(a2, a3)]))).toEqual([{line: "main", beats: [a1, a2]}]);
    });
});
