/**
 * 大图排版（issue #286）：约 1500 拍、没有分场景的整张因果图，在栈很小的线程里也要排得完；仓库给 elkjs 打的补丁
 * （`patches/elkjs@0.12.2.patch`，三个按图深度递归的函数改成显式栈）不改变排版结果。
 *
 * 排版在 Node 子进程里跑：栈的大小只能在进程启动时定，V8 又与桌面版、浏览器的 Worker 是同一个引擎。
 */

import {cp, readFile, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import type {ElkNode} from "elkjs/lib/elk-api";

import {causalChainState} from "../../testing/causal-chain";
import {buildBeatGraph, readElkLayout, THOROUGH_LIMIT, toElkGraph, type BeatDirection, type BeatGraphSpec} from "./story-beat-graph";
import {buildBeatIndex, buildWorldView} from "./story-beat-model";

const ELK = fileURLToPath(import.meta.resolve("elkjs/lib/elk.bundled.js"));
const PATCH = fileURLToPath(new URL("../../../../../../../patches/elkjs@0.12.2.patch", import.meta.url));
/** 单位 KB。桌面版报栈溢出时的读数在 450 到 550 之间，取更小的。 */
const SMALL_STACK = 300;

const RUNNER = `
const [elkPath, input, output] = process.argv.slice(2);
const {readFileSync, writeFileSync} = require("node:fs");
const Elk = require(elkPath);
new Elk().layout(JSON.parse(readFileSync(input, "utf8"))).then(
    (result) => writeFileSync(output, JSON.stringify(result)),
    (error) => { console.error(String(error.message)); process.exitCode = 1; },
);
`;

let root = "";
beforeEach(async () => {
    root = await createTestTmpRoot("causal-net-elk");
    await writeFile(join(root, "run.cjs"), RUNNER);
});
afterEach(async () => {
    await rm(root, {recursive: true, force: true});
});

function specOf(beatCount: number): BeatGraphSpec {
    const idx = buildBeatIndex(causalChainState(beatCount));
    return buildBeatGraph(idx, buildWorldView(idx, "main"));
}

/** 排一张图，返回结果的 JSON 文本；失败时 `error` 是 elkjs 报的话。 */
async function layout(name: string, elk: string, graph: ElkNode, nodeArgs: readonly string[] = []): Promise<{readonly error: string; readonly text: string}> {
    const input = join(root, `${name}.in.json`);
    const output = join(root, `${name}.out.json`);
    await writeFile(input, JSON.stringify(graph));
    const child = Bun.spawn(["node", ...nodeArgs, join(root, "run.cjs"), elk, input, output], {stdin: "ignore", stdout: "ignore", stderr: "pipe"});
    const [error, exit] = await Promise.all([new Response(child.stderr).text(), child.exited]);
    return exit === 0 ? {error: "", text: await readFile(output, "utf8")} : {error: error || `exit ${String(exit)}`, text: ""};
}

/** 没打补丁的 elkjs：把补丁从装好的那一份上反着打回去。 */
async function unpatchedElk(): Promise<string> {
    const directory = join(root, "unpatched");
    await cp(ELK, join(directory, "lib", "elk.bundled.js"));
    const undo = Bun.spawn(["git", "apply", "--reverse", PATCH], {cwd: directory, env: {...process.env, GIT_CEILING_DIRECTORIES: dirname(directory)}, stdin: "ignore", stdout: "ignore", stderr: "pipe"});
    const [error, exit] = await Promise.all([new Response(undo.stderr).text(), undo.exited]);
    if (exit !== 0) throw new Error(`补丁打不回去：${error}`);
    return join(directory, "lib", "elk.bundled.js");
}

describe("约 1500 拍的整张因果图", () => {
    test.each<[BeatDirection]>([["horizontal"], ["vertical"]])("%s：栈只有 300 KB 也排得完，每一拍都有位置", async (dir) => {
        const spec = specOf(1565);
        const graph = toElkGraph(spec, dir);
        expect(graph.children!.length).toBeGreaterThan(3500);
        expect(graph.edges!.length).toBeGreaterThan(3700);
        const result = await layout("big", ELK, graph, [`--stack-size=${String(SMALL_STACK)}`]);
        expect(result.error).toBe("");
        const placed = readElkLayout(spec, JSON.parse(result.text) as ElkNode, dir);
        expect([...placed.nodes.values()].filter((rect) => Number.isFinite(rect.x) && Number.isFinite(rect.y))).toHaveLength(1565);
    }, 180_000);

    test("节点多过上限才降细致度，明确指定的不动", () => {
        const thoroughness = (beatCount: number, overrides = {}): readonly [boolean, string | undefined] => {
            const graph = toElkGraph(specOf(beatCount), "horizontal", overrides);
            return [graph.children!.length > THOROUGH_LIMIT, graph.layoutOptions?.["elk.layered.thoroughness"]];
        };
        expect(thoroughness(300)).toEqual([false, "10"]);
        expect(thoroughness(800)).toEqual([true, "1"]);
        expect(thoroughness(800, {"elk.layered.thoroughness": "4"})).toEqual([true, "4"]);
    });
});

describe("elkjs 的补丁", () => {
    test.each<[BeatDirection]>([["horizontal"], ["vertical"]])("%s：300 拍的图，坐标与连线和没打补丁时逐字节相同", async (dir) => {
        // 细致度只决定同一段算法重复几遍，1 遍已经走到三个改过的函数
        const graph = toElkGraph(specOf(300), dir, {"elk.layered.thoroughness": "1"});
        const original = await unpatchedElk();
        const [before, after] = await Promise.all([layout("before", original, graph), layout("after", ELK, graph)]);
        expect([before.error, after.error]).toEqual(["", ""]);
        expect(after.text === before.text).toBe(true);
    }, 180_000);

    test("没打补丁时同一张大图在同样小的栈里排不出来", async () => {
        const result = await layout("overflow", await unpatchedElk(), toElkGraph(specOf(1565), "horizontal"), [`--stack-size=${String(SMALL_STACK)}`]);
        expect(result.error).toContain("Maximum call stack size exceeded");
    }, 180_000);
});
