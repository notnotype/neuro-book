import {describe, expect, it} from "bun:test";

import {edge, node, snapshot, twoRoundLoop} from "../testing/graphs";
import {causalPath} from "./causal";
import {miniChain} from "./chain";
import {nextReplayStep, replayStatus} from "./replay";

describe("因果路径", () => {
    const edges = [edge("a", "b"), edge("b", "c"), edge("c", "d"), edge("x", "c"), edge("d", "b", "loop_back")];

    it("只亮直接相连的上下游，别的边不亮", () => {
        const path = causalPath(edges, "c");
        expect([...path.upstream].sort()).toEqual(["b", "x"]);
        expect([...path.downstream]).toEqual(["d"]);
        expect([...path.edges].sort()).toEqual([edge("b", "c").id, edge("c", "d").id, edge("x", "c").id].sort());
        expect(path.nodes.has("a")).toBe(false);
    });

    it("走到底时有环也会停", () => {
        expect([...causalPath(edges, "c", Infinity).upstream].sort()).toEqual(["a", "b", "d", "x"]);
    });
});

describe("迷你进度链", () => {
    it("并行的放在一格，循环的最后一格写轮次", () => {
        const chain = miniChain(twoRoundLoop());
        expect(chain.steps.map((step) => step.nodes.length)).toEqual([1, 2, 1, 1]);
        expect(chain.steps.map((step) => step.loop?.round ?? null)).toEqual([null, null, 2, null]);
        expect(chain.steps[2]!.loop).toEqual({label: "审修循环", round: 2, maxRounds: 2, repeats: true});
    });

    it("步骤多时只留正在进行的一段，两头写省略了几格", () => {
        const ids = Array.from({length: 20}, (_, index) => `n${index}`);
        const graph = (running: number) => snapshot(ids.map((id, index) => node(id, {status: index < running ? "completed" : index === running ? "running" : "pending"})), ids.slice(1).map((id, index) => edge(ids[index]!, id)));
        const middle = miniChain(graph(10), 7);
        expect(middle.steps.map((step) => step.key)).toEqual(ids.slice(7, 14));
        expect([middle.before, middle.after]).toEqual([7, 6]);
        const done = miniChain(graph(20), 7);
        expect([done.before, done.after]).toEqual([13, 0]);
    });

    it("超过四路的并行折成“还有几个”", () => {
        const ids = ["a", "b", "c", "d", "e", "f"];
        const [step] = miniChain(snapshot(ids.map((id) => node(id)), [])).steps;
        expect([step!.nodes.length, step!.more]).toEqual([4, 2]);
    });
});

describe("单步回放", () => {
    it("走过的列照实，当前列在跑，后面的列没开始；失败的只在走过之后才显示", () => {
        const failed = node("a", {status: "failed"});
        expect([replayStatus(failed, 0, 1), replayStatus(failed, 1, 1), replayStatus(failed, 2, 1), replayStatus(failed, 2, null)]).toEqual(["failed", "running", "pending", "failed"]);
        expect(replayStatus(node("b", {status: "skipped"}), 1, 1)).toBe("skipped");
    });

    it("从头一列列往后，走完回到实时", () => {
        const steps: Array<number | null> = [null];
        for (let index = 0; index < 4; index += 1) steps.push(nextReplayStep(steps.at(-1)!, 3));
        expect(steps).toEqual([null, 0, 1, 2, null]);
        expect(nextReplayStep(null, 0)).toBeNull();
    });
});
