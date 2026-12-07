/**
 * 双树故事编排工作台、决策视图、剧情线摘要与无章前史经历纯计算测试（S3）。
 */

import {describe, expect, it} from "bun:test";
import {ChapterOrder} from "@notnotype/nb-canon";
import type {BinderNode, Entry} from "@notnotype/nb-canon";
import type {ChapterItem} from "@notnotype/nb-canon/schema";

import {BUILTIN_COMPONENTS, PLOTLINE_COMPONENT} from "nbook/plugins/canon/shared/contracts";
import {PlotWorld, drafts} from "../../testing/world";
import {authorDecisions} from "./decisions";
import {authorExperience} from "./experience";
import {plotLineDetails} from "./lines";
import {authorWorkshop, WORKSHOP_TEXT_LIMIT} from "./workshop";

const plotlineComponent = BUILTIN_COMPONENTS.find((item) => item.id === PLOTLINE_COMPONENT)!;

function plotlineEntry(name: string, fields: Record<string, unknown>): Omit<Entry, "id"> {
    return {
        type: "剧情线",
        parent: null,
        folder: "",
        order: 0,
        init: {
            name,
            aliases: [],
            summary: "",
            text: [],
            data: {
                plotline: {
                    type: PLOTLINE_COMPONENT,
                    version: 1,
                    enabled: true,
                    fields: {
                        层级: "main",
                        状态: "active",
                        主题: null,
                        核心人物: [],
                        简介: null,
                        ...fields,
                    },
                },
            },
        },
    };
}

describe("authorWorkshop & plotLineDetails（S3 有界视图）", () => {
    it("在筛选前基于完整有效图算互斥因果分类与倒置，截断 160 码点且不拆代理对，保留原章已移出计数", () => {
        const pw = new PlotWorld(["1", "2", "gone"], [plotlineComponent]);
        const hero = pw.person("星瑕");
        const mainLine = pw.entry(plotlineEntry("主线", {
            层级: "main",
            状态: "active",
            主题: "找回记忆",
            核心人物: [{id: hero, 角色: "主角"}],
            简介: "从旧约开始的追查",
        }));

        const longEmojiText = "🌟".repeat(WORKSHOP_TEXT_LIMIT + 15);
        const ids = pw.publish([
            {ref: {kind: "change", id: "tmp:bg"}, after: {...drafts.change("tmp:bg", {kind: "prehistory", order: 0}, {kind: "written", text: "前史旧约"}), lines: [mainLine]}},
            {ref: {kind: "change", id: "tmp:c1"}, after: {...drafts.change("tmp:c1", {kind: "chapter", chapter: "1", key: 0}, {kind: "written", text: longEmojiText}), lines: [mainLine], causedBy: ["tmp:c2"]}},
            {ref: {kind: "change", id: "tmp:c2"}, after: {...drafts.change("tmp:c2", {kind: "chapter", chapter: "2", key: 0}, {kind: "plan", text: "第二章伏笔触发"}), lines: [mainLine], causedBy: ["tmp:bg"]}},
            {ref: {kind: "change", id: "tmp:unlinked"}, after: drafts.change("tmp:unlinked", {kind: "chapter", chapter: "1", key: 1}, {kind: "plan", text: "未接因章拍"})},
            {ref: {kind: "change", id: "tmp:daily"}, after: {...drafts.change("tmp:daily", {kind: "chapter", chapter: "1", key: 2}, {kind: "plan", text: "日常晨练"}), standalone: true}},
            {ref: {kind: "change", id: "tmp:unsched"}, after: drafts.change("tmp:unsched", {kind: "unscheduled"}, {kind: "plan", text: "未排章灵感"})},
            {ref: {kind: "change", id: "tmp:orphan"}, after: drafts.change("tmp:orphan", {kind: "chapter", chapter: "gone", key: 0}, {kind: "written", text: "已移出章节的旧拍"})},
        ]);

        // 模拟活页夹移除了章 gone
        pw.world = pw.world.withOptions({...pw.world.options, order: new ChapterOrder(["1", "2"])});

        const chapters: readonly ChapterItem[] = [
            {id: "1", title: "第一章", index: 0, lines: [{from: 0, line: "main"}]},
            {id: "2", title: "第二章", index: 1, lines: [{from: 0, line: "main"}]},
        ];
        const groups: readonly BinderNode[] = [
            {kind: "group", title: "第一卷", children: [{kind: "chapter", id: "1"}, {kind: "chapter", id: "2"}]},
        ];
        const view = pw.view();
        const position = {kind: "chapter" as const, chapter: "2", edge: "end" as const};

        // 仅筛选第 1 章：计数与跨章因果提示仍来自完整有效图
        const filtered = authorWorkshop({chapters, groups}, view, position, "planned", {carrier: {kind: "chapter", chapter: "1"}});
        expect(filtered.groups).toEqual(groups);
        expect(filtered.counts.prehistory).toBe(1);
        expect(filtered.counts.unscheduled).toBe(1);
        expect(filtered.counts.orphaned).toBe(1);
        expect(filtered.orphanedChapters).toEqual([{chapter: "gone", count: 1}]);
        expect(filtered.counts.byChapter["1"]?.total).toBe(3);
        expect(filtered.counts.byChapter["1"]?.crossChapterEdges).toBe(1);
        expect(filtered.counts.byChapter["1"]?.inverted).toBe(1);
        // 互斥三类：c1 是已写且有前因无后果 -> dangling；unlinked/unsched/orphan -> unlinked；daily standalone 不算未接因
        expect(filtered.counts.causal.dangling).toBe(1);
        expect(filtered.counts.causal.unlinked).toBe(3);
        expect(filtered.counts.causal.inverted).toBe(1);

        const c1 = filtered.items.find((item) => item.id === ids["tmp:c1"]!)!;
        expect(c1.textTruncated).toBe(true);
        expect([...c1.text].length).toBe(WORKSHOP_TEXT_LIMIT + 1); // 160 个 🌟 + "…"
        expect(c1.text.endsWith("…")).toBe(true);
        expect(c1.causal.activeCauses).toEqual([ids["tmp:c2"]!]);
        expect(c1.causal.inversions).toHaveLength(1);
        expect(c1.causal.inbox).toBe("dangling");

        const daily = filtered.items.find((item) => item.id === ids["tmp:daily"]!)!;
        expect(daily.standalone).toBe(true);
        expect(daily.causal.inbox).toBeNull();

        const unlinkedOnly = authorWorkshop({chapters, groups}, view, position, "planned", {causal: "unlinked"});
        expect(unlinkedOnly.items.map((item) => item.id)).not.toContain(ids["tmp:daily"]!);
        expect(unlinkedOnly.items.map((item) => item.id)).toContain(ids["tmp:unlinked"]!);

        // plotLineDetails 字段与有效拍数
        const lines = plotLineDetails(view, position, "planned");
        expect(lines).toEqual([{
            id: mainLine,
            name: "主线",
            tier: "main",
            status: "active",
            theme: "找回记忆",
            coreCharacters: [{id: hero, role: "主角"}],
            brief: "从旧约开始的追查",
            beatCount: 3,
            writtenCount: 2,
            planCount: 1,
        }]);
    });
});

describe("authorDecisions（S3 待定与约束）", () => {
    it("待定按已到期与到期章序排序，支持 segment 与 about 筛选", () => {
        const pw = new PlotWorld(["1", "2", "3"]);
        const hero = pw.person("星瑕");
        const dLater = pw.decision("第 3 章再定", {due: "3", about: [{kind: "entry", id: hero}]});
        const dNone = pw.decision("无到期章");
        const dOverdue = pw.decision("第 1 章已到期", {due: "1", about: [{kind: "entry", id: hero}]});
        const dDecided = pw.decision("已定结论", {conclusion: "走学院线", constraints: ["不得暴露身份"]});

        const pos = {kind: "chapter" as const, chapter: "2", edge: "end" as const};
        const pending = authorDecisions(pw.view(), pos, {segment: "pending"});
        expect(pending.counts).toEqual({pending: 3, decided: 1, superseded: 0, dropped: 0, closed: 0, all: 4});
        expect(pending.rows.map((row) => [row.id, row.overdue])).toEqual([
            [dOverdue, true],
            [dLater, false],
            [dNone, false],
        ]);

        const byHero = authorDecisions(pw.view(), pos, {about: {kind: "entry", id: hero}});
        expect(byHero.rows.map((row) => row.id)).toEqual([dOverdue, dLater]);

        const decided = authorDecisions(pw.view(), pos, {segment: "decided"});
        expect(decided.rows.map((row) => row.id)).toEqual([dDecided]);
        expect(decided.rows[0]!.constraints).toEqual(["不得暴露身份"]);
    });
});

describe("authorExperience（S3 无章作品涵盖前史）", () => {
    it("无章时默认保持 initial 语义，includePrehistoryWhenNoChapters 为 true 时收录有效前史", () => {
        const pw = new PlotWorld([]);
        const hero = pw.person("星瑕");
        const bgWritten = pw.change({kind: "prehistory", order: 0}, {kind: "written", text: "童年离家", cast: [{who: hero, role: "present"}]});
        const bgPlan = pw.change({kind: "prehistory", order: 1}, {kind: "plan", text: "待定前史计划", cast: [{who: hero, role: "present"}]});

        const view = pw.view();
        const plain = authorExperience(view, "actual", {kind: "initial"}, hero);
        expect(plain.items).toHaveLength(0);

        const actualWithPre = authorExperience(view, "actual", {kind: "initial"}, hero, {includePrehistoryWhenNoChapters: true});
        expect(actualWithPre.items.map((item) => item.change)).toEqual([bgWritten]);

        const plannedWithPre = authorExperience(view, "planned", {kind: "initial"}, hero, {includePrehistoryWhenNoChapters: true});
        expect(plannedWithPre.items.map((item) => item.change)).toEqual([bgPlan, bgWritten]);
    });
});
