import {describe, expect, it} from "bun:test";

import {edge, node, snapshot, twoRoundLoop} from "../testing/graphs";
import {foldLoopRounds, roundsOfNode} from "./fold";

const labels = (graph: ReturnType<typeof foldLoopRounds>) => graph.nodes.map((item) => item.label);
const links = (graph: ReturnType<typeof foldLoopRounds>) => graph.edges.map((item) => `${item.from.split("/").at(-1)} > ${item.to.split("/").at(-1)}`);

describe("把循环的多轮折成一轮", () => {
    it("缺省留最新一轮：入边改接这一轮的开头，回边合成一条", () => {
        const graph = foldLoopRounds(twoRoundLoop());
        expect(labels(graph)).toEqual(["prepare", "检查甲", "检查乙", "修订", "finish"]);
        expect(graph.nodes.filter((item) => item.label !== "prepare" && item.label !== "finish").every((item) => item.round === 2)).toBe(true);
        expect(links(graph)).toEqual(["prepare > 0:check:b0", "prepare > 0:check:b1", "0:check:b0 > 1:fix", "0:check:b1 > 1:fix", "1:fix > finish"]);
        expect(graph.edges.every((item) => item.kind !== "loop_back")).toBe(true);
        const [loop] = graph.loops;
        expect(loop).toMatchObject({rounds: [1, 2], shownRound: 2, back: {label: "仍有问题", taken: true}});
        expect(loop!.back!.from).toContain(":r2/1:fix");
        expect(loop!.back!.to).toContain(":r2/0:check:b1");
    });

    it("换看第一轮：出边改接第一轮的末尾，出口的字保留", () => {
        const graph = foldLoopRounds(twoRoundLoop(), {polish: 1});
        expect(graph.loops[0]!.shownRound).toBe(1);
        const exit = graph.edges.find((item) => item.to === "finish")!;
        expect(exit.from).toContain(":r1/1:fix");
        expect(exit.label).toBe("收敛通过");
    });

    it("要看的轮次不存在时看最新一轮", () => {
        expect(foldLoopRounds(twoRoundLoop(), {polish: 9}).loops[0]!.shownRound).toBe(2);
    });

    it("各轮共用节点的循环不折，回边留在原来的两端", () => {
        const loop = {stageId: "tick", label: "推演", loopKind: "tick" as const, currentRound: 3, maxRounds: 4};
        const graph = foldLoopRounds(snapshot(
            [node("a", {stageId: "tick", round: 3}), node("b", {stageId: "tick", round: 3}), node("end")],
            [edge("a", "b"), edge("b", "a", "loop_back", "推进"), edge("b", "end")],
            {loopStates: [loop]},
        ));
        expect(graph.nodes).toHaveLength(3);
        expect(graph.loops[0]!.back).toEqual({from: "b", to: "a", label: "推进", taken: true});
    });

    it("还没回过的循环：上限多于一轮时给一条没走过的回边，只有一轮时没有", () => {
        const make = (maxRounds: number) => foldLoopRounds(snapshot([node("a", {stageId: "l", round: 1}), node("b", {stageId: "l", round: 1})], [edge("a", "b")], {loopStates: [{stageId: "l", label: "l", loopKind: "reflect", currentRound: 1, maxRounds}]}));
        expect(make(2).loops[0]!.back).toEqual({from: "b", to: "a", taken: false});
        expect(make(1).loops[0]!.back).toBeNull();
    });

    it("循环一轮都没进时没有这口井；两端不在快照里的边丢掉", () => {
        const graph = foldLoopRounds(snapshot([node("a")], [edge("a", "gone")], {loopStates: [{stageId: "l", label: "l", loopKind: "reflect", currentRound: 0, maxRounds: 2}]}));
        expect(graph.loops).toEqual([]);
        expect(graph.edges).toEqual([]);
    });

    it("内层循环跟着外层的轮次走", () => {
        const id = (outer: number, inner: number) => `run/loop[out]:r${outer}/loop[in]:r${inner}/0:step`;
        const all = [[1, 1], [1, 2], [2, 1]] as const;
        const graph = foldLoopRounds(snapshot(
            all.map(([o, i]) => node(id(o, i), {round: i, label: `${o}-${i}`})),
            [edge(id(1, 1), id(1, 2), "loop_back"), edge(id(1, 2), id(2, 1), "loop_back")],
            {loopStates: [
                {stageId: "out", label: "外", loopKind: "tick", currentRound: 2, maxRounds: 2},
                {stageId: "in", label: "内", loopKind: "reflect", currentRound: 1, maxRounds: 2},
            ]},
        ));
        expect(labels(graph)).toEqual(["2-1"]);
        expect(graph.loops.map((loop) => loop.state.stageId)).toEqual(["out", "in"]);
    });

    it("按节点查它在哪一轮", () => {
        const graph = twoRoundLoop();
        expect(roundsOfNode(graph, graph.nodes[1]!.nodeId)).toEqual({polish: 1});
        expect(roundsOfNode(graph, "prepare")).toEqual({});
        expect(roundsOfNode(graph, "没有这个")).toEqual({});
    });
});
