import {describe, expect, it} from "bun:test";

import type {WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import {edge, node, snapshot, twoRoundLoop} from "../testing/graphs";
import {GRAPH_METRICS, GRAPH_TYPE, layoutWorkflowGraph} from "./graph";
import type {LayoutNode, WorkflowLayout} from "./graph";
import {textWidth} from "./text-metrics";

const find = (layout: WorkflowLayout, id: string): LayoutNode => layout.nodes.find((item) => item.id.endsWith(id))!;
const middle = (item: LayoutNode): number => item.y + item.height / 2;
const overlap = (a: {x: number; y: number; width: number; height: number}, b: typeof a) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** 每种布局都要成立的三件事：卡片互不相压、都在画布里、没有 NaN。 */
function expectSound(layout: WorkflowLayout): void {
    for (const [index, item] of layout.nodes.entries()) {
        expect({id: item.id, inside: item.x >= 0 && item.y >= 0 && item.x + item.width <= layout.width && item.y + item.height <= layout.height}).toEqual({id: item.id, inside: true});
        for (const other of layout.nodes.slice(index + 1)) expect({pair: `${item.id} / ${other.id}`, overlap: overlap(item, other)}).toEqual({pair: `${item.id} / ${other.id}`, overlap: false});
    }
    expect(JSON.stringify(layout)).not.toContain("NaN");
}

const BATCH = {total: 28, completed: 26, running: 0, failed: 0, flagged: 2};

const CASES: Readonly<Record<string, WorkflowGraphSnapshot>> = {
    "一个节点": snapshot([node("a")], []),
    "两轮循环": twoRoundLoop(),
    "四路并行": snapshot([node("a"), ...["b", "c", "d", "e"].map((id) => node(id, {branchKey: id})), node("z")], ["b", "c", "d", "e"].flatMap((id) => [edge("a", id, "fork"), edge(id, "z", "join")])),
    "叠卡加人工门加分支": snapshot(
        [node("a"), node("m", {kind: "batch", batchSummary: BATCH}), node("g", {kind: "human_gate", status: "running"}), node("x"), node("y", {status: "skipped"})],
        [edge("a", "m"), edge("m", "g"), edge("g", "x", "fork", "采纳"), edge("g", "y", "fork", "放弃这一支")],
    ),
    "循环旁边有并行的长支线": snapshot(
        [node("a"), node("l1", {stageId: "l", round: 1}), node("l2", {stageId: "l", round: 1}), node("side"), node("z")],
        [edge("a", "l1", "fork"), edge("l1", "l2"), edge("l2", "l1", "loop_back"), edge("a", "side", "fork"), edge("l2", "z", "join"), edge("side", "z", "join"), edge("a", "z")],
        {loopStates: [{stageId: "l", label: "循环", loopKind: "tick", currentRound: 1, maxRounds: 3}]},
    ),
    ...Object.fromEntries([2, 3].map((count) => {
        const sides = Array.from({length: count}, (_, index) => `side${String(index)}`);
        return [`循环外 ${String(count)} 路并行`, snapshot(
            [node("pre"), node("l1", {stageId: "l", round: 1}), ...sides.map((id) => node(id)), node("post")],
            [edge("pre", "l1", "fork"), edge("l1", "post", "join"), ...sides.flatMap((id) => [edge("pre", id, "fork"), edge(id, "post", "join")])],
            {loopStates: [{stageId: "l", label: "循环", loopKind: "tick" as const, currentRound: 1, maxRounds: 3}]},
        )];
    })),
    "有环的不合规输入": snapshot([node("a"), node("b"), node("c")], [edge("a", "b"), edge("b", "c"), edge("c", "b")]),
};

describe("拓扑图布局", () => {
    for (const [name, graph] of Object.entries(CASES)) {
        it(`${name}：卡片不相压、不出画布，两次结果相同`, () => {
            const layout = layoutWorkflowGraph(graph);
            expectSound(layout);
            expect(layoutWorkflowGraph(structuredClone(graph))).toEqual(layout);
        });
    }

    it("循环外的并行都排在井外", () => {
        const layout = layoutWorkflowGraph(CASES["循环外 3 路并行"]!);
        for (const id of ["side0", "side1", "side2"]) expect({id, overlap: overlap(find(layout, id), layout.loops[0]!)}).toEqual({id, overlap: false});
    });

    it("空快照给一张空图", () => {
        expect(layoutWorkflowGraph(snapshot([], []))).toEqual({width: 0, height: 0, columnCount: 0, nodes: [], edges: [], loops: []});
    });

    it("串行的节点在同一条水平线上，从左到右", () => {
        const layout = layoutWorkflowGraph(snapshot([node("a"), node("b", {kind: "batch", batchSummary: BATCH}), node("c")], [edge("a", "b"), edge("b", "c")]));
        const [a, b, c] = ["a", "b", "c"].map((id) => find(layout, id)) as [LayoutNode, LayoutNode, LayoutNode];
        expect([a.column, b.column, c.column]).toEqual([0, 1, 2]);
        expect(middle(b)).toBe(middle(a));
        expect(middle(c)).toBe(middle(a));
        expect(b.x).toBeGreaterThan(a.x + a.width);
    });

    it("并行的节点同列、对称地分在主轴两侧，汇合的节点回到主轴", () => {
        const layout = layoutWorkflowGraph(CASES["四路并行"]!);
        const branches = ["b", "c", "d", "e"].map((id) => find(layout, id));
        expect(new Set(branches.map((item) => item.column)).size).toBe(1);
        const mean = branches.reduce((sum, item) => sum + middle(item), 0) / 4;
        expect(mean).toBeCloseTo(middle(find(layout, "a")), 0);
        expect(find(layout, "z").column).toBe(2);
    });

    it("循环的井包住它的全部成员、不包别的节点；回边从末尾的底边绕到井底下面、回到开头的底边", () => {
        const layout = layoutWorkflowGraph(CASES["循环旁边有并行的长支线"]!);
        const well = layout.loops[0]!;
        expect(overlap(find(layout, "l1"), well) && overlap(find(layout, "l2"), well)).toBe(true);
        for (const id of ["a", "side", "z"]) expect({id, overlap: overlap(find(layout, id), well)}).toEqual({id, overlap: false});
        const numbers = [...well.back!.path.matchAll(/-?\d+(?:\.\d+)?/gu)].map(Number);
        const start = find(layout, "l2");
        expect(numbers.slice(0, 2)).toEqual([start.x + start.width / 2, start.y + start.height]);
        const depth = (index: number): number => numbers[index * 2 + 1]!;
        const lowest = (depth(0) + 3 * depth(1) + 3 * depth(2) + depth(3)) / 8;
        expect(lowest).toBeCloseTo(well.y + well.height + GRAPH_METRICS.loopArc, 0);
        expect(lowest).toBeLessThan(layout.height);
        // 旁边的支线让到弧的下面，不被弧穿过。
        expect(find(layout, "side").y).toBeGreaterThan(lowest);
        expect(numbers.at(-2)).toBeLessThan(numbers[0]!);
    });

    it("回边从那一列最下面的一张接，不穿过下面的卡片；字落在井外", () => {
        const layout = layoutWorkflowGraph(twoRoundLoop());
        const well = layout.loops[0]!;
        const lower = find(layout, "0:check:b1");
        const numbers = [...well.back!.path.matchAll(/-?\d+(?:\.\d+)?/gu)].map(Number);
        expect(numbers.at(-1)!).toBeGreaterThan(lower.y + lower.height);
        const {label} = well.back!;
        expect(label!.text).toBe("仍有问题");
        expect(label!.y - GRAPH_METRICS.labelHeight / 2).toBeGreaterThan(well.y + well.height);
        expect(label!.y + GRAPH_METRICS.labelHeight / 2).toBeLessThan(layout.height);
    });

    it("只有一个节点的循环，回边两头分开", () => {
        const layout = layoutWorkflowGraph(snapshot([node("a", {stageId: "l", round: 1})], [], {loopStates: [{stageId: "l", label: "l", loopKind: "tick", currentRound: 1, maxRounds: 5}]}));
        const numbers = [...layout.loops[0]!.back!.path.matchAll(/-?\d+(?:\.\d+)?/gu)].map(Number);
        expect(numbers[0]! - numbers.at(-2)!).toBeGreaterThan(40);
    });

    it("边上的字放在两列之间的空隙里，不压卡片，也不压井壁", () => {
        for (const layout of [layoutWorkflowGraph(twoRoundLoop()), layoutWorkflowGraph(CASES["叠卡加人工门加分支"]!)]) {
            const labelled = layout.edges.filter((item) => item.label !== null);
            expect(labelled.length).toBeGreaterThan(0);
            for (const {label} of labelled) {
                const box = {x: label!.x - label!.width / 2, y: label!.y - GRAPH_METRICS.labelHeight / 2, width: label!.width, height: GRAPH_METRICS.labelHeight};
                for (const item of layout.nodes) expect({label: label!.text, node: item.id, overlap: overlap(box, item)}).toEqual({label: label!.text, node: item.id, overlap: false});
                for (const well of layout.loops) expect(overlap(box, well)).toBe(false);
            }
        }
    });

    it("回退、跳过的去向画虚线，正常的画实线", () => {
        const branch = layoutWorkflowGraph(CASES["叠卡加人工门加分支"]!);
        expect(branch.edges.find((item) => item.to === "y")!.dashed).toBe(true);
        expect(branch.edges.find((item) => item.to === "x")!.dashed).toBe(false);
        const base = twoRoundLoop();
        const regressed = layoutWorkflowGraph({...base, loopStates: [{...base.loopStates![0]!, exitReason: "regressed_rolled_back"}]});
        expect(regressed.edges.find((item) => item.to === "finish")!.dashed).toBe(true);
        expect(layoutWorkflowGraph(base).edges.find((item) => item.to === "finish")!.dashed).toBe(false);
    });

    it("长标题截断到卡片里放得下；JSON 原文不当摘要", () => {
        const layout = layoutWorkflowGraph(snapshot([node("a", {label: "一个特别特别长的步骤名字长到无论如何都放不进一张卡片里面去", ioPreview: "{\"a\":1}"}), node("b", {ioPreview: "写了 3200 字"})], [edge("a", "b")]));
        const [a, b] = layout.nodes;
        expect(a!.width).toBe(GRAPH_METRICS.maxWidth);
        expect(a!.title.endsWith("…")).toBe(true);
        expect(textWidth(a!.title, GRAPH_TYPE.title)).toBeLessThan(a!.width - GRAPH_METRICS.paddingX * 2);
        expect(a!.sub).toBeNull();
        expect(b!.sub).toBe("写了 3200 字");
    });
});
