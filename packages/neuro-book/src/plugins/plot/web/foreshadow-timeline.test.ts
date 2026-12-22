/**
 * 伏笔脉络轴的摆法（docs/specs/plot/author-ui.md 输出 10–11）：丝弦的实线、虚线与点线，同章节点并珠，透镜分组，卷的范围，待排与刻度。
 */

import {describe, expect, it} from "bun:test";

import type {AuthorLedgerNode, AuthorLedgerRow} from "../core/author/ledger";
import type {Role} from "../core/foreshadowing";
import {laneMatches, suggestedChapter, tickStep, ticksOf, timelineGroups, timelineLane, timelineVolumes, unplacedItems} from "./foreshadow-timeline";

const chapters = new Map(Array.from({length: 120}, (_, at) => [`c${String(at + 1)}`, at + 1]));

const node = (role: Role, chapter: number, written: boolean, source: "node" | "reveal" = "node"): AuthorLedgerNode => ({
    role,
    chapter: `c${String(chapter)}`,
    written,
    note: null,
    ownerKind: "change",
    ownerId: `beat-${String(chapter)}-${role}`,
    tellingId: `t-${String(chapter)}`,
    markIndex: 0,
    source,
    editableTarget: {ownerKind: "change", ownerId: `beat-${String(chapter)}-${role}`, tellingId: `t-${String(chapter)}`, markIndex: 0},
});

const row = (id: string, nodes: readonly AuthorLedgerNode[], extra: Partial<AuthorLedgerRow> = {}): AuthorLedgerRow => ({
    id,
    name: id,
    kind: "setupPayoff",
    importance: "main",
    stage: nodes.some((item) => item.written) ? "planted" : "unplanted",
    dropped: false,
    answer: null,
    objects: [],
    related: [],
    interval: null,
    lastMentioned: [...nodes].reverse().find((item) => item.written)?.chapter ?? null,
    silence: null,
    next: null,
    unplanned: false,
    nodes,
    ...extra,
});

describe("一条丝弦", () => {
    it("写了的节点之间实线，最后写的到所选位置虚线（久没提用警告），之后到打算写的点线", () => {
        const lane = timelineLane(row("ledger", [node("plant", 4, true), node("echo", 16, true), node("echo", 29, true), node("payoff", 56, false)], {silence: {chapters: 13, long: true}}), chapters, 42);
        expect(lane.beads.map((bead) => [bead.index, bead.written])).toEqual([[4, true], [16, true], [29, true], [56, false]]);
        expect(lane.solid).toEqual({from: 4, to: 29});
        expect(lane.tail).toEqual({from: 29, to: 42, stale: true});
        expect(lane.future).toEqual({from: 42, to: 56});
        expect(lane.tone).toBe("stale");
        expect(lane.attention).toBe(true);
    });

    it("收完的、放弃的不画到所选位置的虚线；放弃的不算需留心", () => {
        const paid = timelineLane(row("paid", [node("plant", 1, true), node("payoff", 41, true)], {stage: "paidOff"}), chapters, 42);
        expect(paid.tail).toBeNull();
        expect(paid.tone).toBe("paid");
        const dropped = timelineLane(row("dropped", [node("plant", 6, true), node("echo", 12, true)], {dropped: true, silence: {chapters: 30, long: true}}), chapters, 42);
        expect(dropped.tail).toBeNull();
        expect(dropped.attention).toBe(false);
        expect(dropped.tone).toBe("dropped");
    });

    it("同一章上的几个节点并成一颗珠子：写了的、角色靠后的画在前面；全是答案派生的标出来", () => {
        const lane = timelineLane(row("merge", [node("echo", 10, false), node("mislead", 10, true), node("payoff", 20, true, "reveal")]), chapters, 30);
        expect(lane.beads).toHaveLength(2);
        expect(lane.beads[0]).toMatchObject({index: 10, role: "mislead", written: true, derived: false});
        expect(lane.beads[0]!.nodes).toHaveLength(2);
        expect(lane.beads[1]).toMatchObject({index: 20, derived: true});
    });

    it("还没写过的只画打算写的点线；章表里没有的章不画", () => {
        const lane = timelineLane(row("idea", [node("plant", 50, false), node("payoff", 90, false), {...node("echo", 1, false), chapter: "gone"}]), chapters, 42);
        expect(lane.beads.map((bead) => bead.index)).toEqual([50, 90]);
        expect(lane.solid).toBeNull();
        expect(lane.tail).toBeNull();
        expect(lane.future).toEqual({from: 50, to: 90});
    });
});

describe("透镜分组", () => {
    const names = {
        shen: {name: "沈砚", type: "人物"},
        mother: {name: "母亲", type: "人物"},
        bell: {name: "钟摆插销", type: "物品"},
        gone: {name: "删了的人", type: "人物", deleted: true as const},
    };
    const lanes = [
        timelineLane(row("a", [], {related: [{id: "shen", note: null}, {id: "mother", note: null}]}), chapters, 1),
        timelineLane(row("b", [], {objects: ["bell"], answer: "shen"}), chapters, 1),
        timelineLane(row("c", [], {related: [{id: "gone", note: null}]}), chapters, 1),
    ];

    it("按卷看是一组", () => {
        expect(timelineGroups(lanes, "volume", names).map((group) => group.lanes.length)).toEqual([3]);
    });

    it("按人物：答案、敏感物件、一般关联里的人物各成一组，一条可在几组；条数多的在前，没有人物的最后", () => {
        const groups = timelineGroups(lanes, "person", names);
        expect(groups.map((group) => [group.entry, group.lanes.map((lane) => lane.id)])).toEqual([
            ["shen", ["a", "b"]],
            ["mother", ["a"]],
            [null, ["c"]],
        ]);
    });

    it("按物件：只按敏感物件分", () => {
        expect(timelineGroups(lanes, "object", names).map((group) => [group.entry, group.lanes.map((lane) => lane.id)])).toEqual([
            ["bell", ["b"]],
            [null, ["a", "c"]],
        ]);
    });
});

describe("卷、待排与刻度", () => {
    it("活页夹顶层分组是卷，范围是它下面的章；顶层直接放的章不成卷，没有章的分组不画", () => {
        const groups = [
            {kind: "chapter" as const, id: "c1"},
            {kind: "group" as const, title: "第一卷", children: [{kind: "chapter" as const, id: "c2"}, {kind: "group" as const, title: "上", children: [{kind: "chapter" as const, id: "c30"}]}]},
            {kind: "group" as const, title: "空卷", children: []},
            {kind: "group" as const, title: "第二卷", children: [{kind: "chapter" as const, id: "c31"}, {kind: "chapter" as const, id: "c60"}]},
        ];
        expect(timelineVolumes(groups, chapters)).toEqual([
            {title: "第一卷", from: 2, to: 30},
            {title: "第二卷", from: 31, to: 60},
        ]);
    });

    it("一个节点都没有的排埋设，没打算怎么收的排回收，放弃的不排；建议章不早于所选位置的下一章、隔一个参考间隔", () => {
        const rows = [
            row("idea", []),
            row("open", [node("plant", 10, true)], {unplanned: true, interval: 8}),
            row("gone", [], {dropped: true}),
            row("planned", [node("plant", 10, true), node("payoff", 80, false)]),
        ];
        const items = unplacedItems(rows);
        expect(items.map((item) => [item.row.id, item.role])).toEqual([["idea", "plant"], ["open", "payoff"]]);
        expect(suggestedChapter(items[0]!, chapters, 42, 120)).toBe(43);
        expect(suggestedChapter(items[1]!, chapters, 42, 120)).toBe(43);
        expect(suggestedChapter(items[1]!, chapters, 5, 120)).toBe(18);
        expect(suggestedChapter(items[1]!, chapters, 119, 120)).toBe(120);
    });

    it("刻度间隔取 1、2、5 的十倍数里够宽的最小一个；第一章总在", () => {
        expect(tickStep(20)).toBe(5);
        expect(tickStep(10)).toBe(10);
        expect(tickStep(4.4)).toBe(20);
        expect(tickStep(0.5)).toBe(200);
        expect(ticksOf(1, 120, 10)).toEqual([1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]);
        expect(ticksOf(31, 60, 10)).toEqual([31, 40, 50, 60]);
    });

    it("搜索按名字、种类与关联条目的名字，几个词都要有", () => {
        const target = row("x", [], {objects: ["bell"], related: [{id: "shen", note: "停摆当夜"}]});
        const nameOf = (id: string) => ({x: "钟楼十一点未响", bell: "钟摆插销", shen: "沈砚"})[id] ?? id;
        const kind = () => "悬念";
        expect(laneMatches(target, "", nameOf, kind)).toBe(true);
        expect(laneMatches(target, "钟楼 沈砚", nameOf, kind)).toBe(true);
        expect(laneMatches(target, "插销", nameOf, kind)).toBe(true);
        expect(laneMatches(target, "悬念 当夜", nameOf, kind)).toBe(true);
        expect(laneMatches(target, "钟楼 母亲", nameOf, kind)).toBe(false);
    });
});
