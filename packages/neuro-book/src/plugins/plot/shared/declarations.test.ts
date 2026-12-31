/**
 * 剧情插件的记录、标注与调色板声明（docs/specs/plot/beats.md 输入与前置条件）：全部声明经内核登记表核对零诊断，
 * 并在真实内存世界里验证合法与非法载荷的收放与引用检查。
 */

import {describe, expect, test} from "bun:test";

import {buildDiagnosticRegistry, buildMarkRegistry, buildRecordRegistry} from "@notnotype/nb-canon";

import {MARK_IDS, PALETTE_COLORS, PLOT_DIAGNOSTICS, PLOT_MARKS, PLOT_PLUGIN_ID, PLOT_RECORDS, RECORD_IDS} from "./declarations";
import {chapter, PlotWorld} from "../testing/world";

describe("plot.beats 输入：插件记录、标注与调色板声明", () => {
    test("全部记录、标注与诊断声明经内核登记表校验零诊断", () => {
        const records = buildRecordRegistry(PLOT_RECORDS.map((declaration) => ({plugin: PLOT_PLUGIN_ID, declaration})));
        const marks = buildMarkRegistry(PLOT_MARKS.map((declaration) => ({plugin: PLOT_PLUGIN_ID, declaration})));
        const diagnostics = buildDiagnosticRegistry(PLOT_DIAGNOSTICS.map((declaration) => ({plugin: PLOT_PLUGIN_ID, declaration})));
        expect(records.diagnostics).toEqual([]);
        expect(marks.diagnostics).toEqual([]);
        expect(diagnostics.diagnostics).toEqual([]);
        expect(PALETTE_COLORS).toEqual(["indigo", "jade", "ochre", "plum", "terracotta", "teal", "olive", "rose"]);
    });

    test("三种插件记录与八种拍/讲述标注在真实世界里收合法载荷、拒非法载荷", () => {
        const w = new PlotWorld(["ch1", "ch2"]);
        const place = w.entry({type: "地点", parent: null, folder: "地点", order: 0, init: {name: "老宅", aliases: [], summary: "", text: [], data: {}}});
        const person = w.person("星瑕");

        const ids = w.publish([
            {ref: {kind: "record", id: "tmp:sc1"}, after: {id: "tmp:sc1", kind: RECORD_IDS.beatScene, version: 1, data: {title: "雨夜", place: {entry: place}}}},
            {ref: {kind: "record", id: "tmp:sc2"}, after: {id: "tmp:sc2", kind: RECORD_IDS.beatScene, version: 1, data: {title: "咖啡馆", place: {label: "街角咖啡馆"}}}},
            {ref: {kind: "record", id: "tmp:pv1"}, after: {id: "tmp:pv1", kind: RECORD_IDS.perspective, version: 1, data: {name: "星瑕线", color: "indigo", order: 0, link: {kind: "person", entry: person}, start: "ch1"}}},
            {ref: {kind: "record", id: "tmp:pv2"}, after: {id: "tmp:pv2", kind: RECORD_IDS.perspective, version: 1, data: {name: "悬疑主题", color: "jade", order: 1, link: {kind: "theme", text: "身份暴露"}}}},
            {ref: {kind: "record", id: "tmp:lb1"}, after: {id: "tmp:lb1", kind: RECORD_IDS.label, version: 1, data: {name: "主线", color: "ochre", hidden: false}}},
        ]);
        const [scene, persp, label] = [ids["tmp:sc1"]!, ids["tmp:pv1"]!, ids["tmp:lb1"]!];

        const beatId = w.change(chapter("ch1", 1), {
            marks: [
                {kind: MARK_IDS.inScene, version: 1, scene},
                {kind: MARK_IDS.where, version: 1, label: "走廊"},
                {kind: MARK_IDS.labels, version: 1, labels: [label]},
                {kind: MARK_IDS.opening, version: 1},
                {kind: MARK_IDS.ending, version: 1},
            ],
            told: [{
                source: "outline",
                chapter: "ch1",
                anchor: "第一段",
                marks: [
                    {kind: MARK_IDS.tellingPerspective, version: 1, perspective: persp},
                    {kind: MARK_IDS.sceneBreak, version: 1, before: true},
                    {kind: MARK_IDS.key, version: 1},
                ],
            }],
        });
        expect(w.world.data.changes.get(beatId)?.marks).toHaveLength(5);

        // place 同时给 entry 与 label 被拒；perspective link.kind 为 theme 给 entry 被拒；inScene 指错记录种类被拒。
        const badPlace = w.world.publish({requestId: "bad-1", by: {kind: "author"}, what: "edit", title: "坏", baseVersion: w.world.version, puts: [{ref: {kind: "record", id: "tmp:b1"}, after: {id: "tmp:b1", kind: RECORD_IDS.beatScene, version: 1, data: {title: "坏", place: {entry: place, label: "x"}}}}]}, "t");
        expect(badPlace.ok).toBe(false);
        const badLink = w.world.publish({requestId: "bad-2", by: {kind: "author"}, what: "edit", title: "坏", baseVersion: w.world.version, puts: [{ref: {kind: "record", id: "tmp:b2"}, after: {id: "tmp:b2", kind: RECORD_IDS.perspective, version: 1, data: {name: "坏", color: "indigo", order: 0, link: {kind: "theme", entry: person}}}}]}, "t");
        expect(badLink.ok).toBe(false);
        const badRefKind = w.world.publish({requestId: "bad-3", by: {kind: "author"}, what: "edit", title: "坏", baseVersion: w.world.version, puts: [{ref: {kind: "change", id: "tmp:b3"}, after: {id: "tmp:b3", text: "坏", told: [], involves: [], patches: [], status: "active", by: {kind: "author"}, marks: [{kind: MARK_IDS.inScene, version: 1, scene: label}]}}]}, "t");
        expect(badRefKind.ok).toBe(false);
    });
});
