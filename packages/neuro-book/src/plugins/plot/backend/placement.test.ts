/**
 * 因果网画布摆放存储（docs/specs/plot/beats.md 输出 22）持久化单测：
 * 使用真实 SQLite 分区存储与 StorageFacade，重开即代表项目重启。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {Database} from "bun:sqlite";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {createPartitionOwner} from "nbook/plugins/storage/backend/owner";
import {createPartition} from "nbook/plugins/storage/backend/partition";
import {createStorageFacade} from "nbook/plugins/storage/shared/facade";

import {emptyCanvasPlacement, linePlacementOf} from "../shared/beats";
import {PlacementStore, remoteBeatsPlacement} from "./placement";

let root = "";
let closers: (() => void | Promise<void>)[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-plot-placement", "unit");
});

afterEach(async () => {
    for (const close of closers) await close();
    closers = [];
});

afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const consumer = {plugin: "nbook.plot", instanceId: "project-1", entry: "project", client: null, location: "project"} as never;

async function openPlacement(name: string): Promise<{store: PlacementStore; dbPath: string; warnings: string[]; close: () => void}> {
    const warnings: string[] = [];
    const dbPath = join(root, name, "project.sqlite");
    const owner = createPartitionOwner(createPartition({path: dbPath}), "project", () => undefined);
    const facade = createStorageFacade(consumer, {
        user: () => ({ok: false, code: "no-project", detail: "测试不用"}),
        project: () => owner.route(consumer),
    });
    let closed = false;
    const close = () => {
        if (!closed) owner.close();
        closed = true;
    };
    closers.push(close);
    const store = new PlacementStore(facade.service, (event, detail) => warnings.push(`${event} ${detail}`));
    await store.load();
    return {store, dbPath, warnings, close};
}

describe("画布摆放私有存储（plot.beats 输出 22）", () => {
    test("空作品读取为空，按线写入手摆与无先后位置后重启完整恢复", async () => {
        const a = await openPlacement("persist");
        const initial = await a.store.read();
        expect(initial).toEqual({ok: true, placement: emptyCanvasPlacement()});

        const updatedMain = await a.store.updateLine("main", {
            crossOrder: [["b2", "scene:s1", "b1"], ["single-dropped"]],
            freePositions: {
                f1: {nearBeatId: "b1", dCol: 1, dy: 40, rel: "card"},
            },
        });
        expect(updatedMain.ok).toBe(true);

        const updatedBranch = await a.store.updateLine("r1", {
            crossOrder: [["r1-b2", "r1-b1"]],
        });
        expect(updatedBranch.ok).toBe(true);
        a.close();

        const b = await openPlacement("persist");
        const reloaded = await b.store.read();
        expect(reloaded.ok).toBe(true);
        if (!reloaded.ok) return;
        expect(linePlacementOf(reloaded.placement, "main")).toEqual({
            crossOrder: [["b2", "scene:s1", "b1"]],
            freePositions: {f1: {nearBeatId: "b1", dCol: 1, dy: 40, rel: "card"}},
        });
        expect(linePlacementOf(reloaded.placement, "r1")).toEqual({
            crossOrder: [["r1-b2", "r1-b1"]],
            freePositions: {},
        });
    });

    test("删拍与清理孤立项（prune）只移除失效拍/场并规范化单节点组，重置（reset）只清指定线手摆", async () => {
        const {store} = await openPlacement("prune-reset");
        const remote = remoteBeatsPlacement(store);
        const callCtx = {} as never;

        await remote.methods.updateLinePlacement({
            line: "main",
            crossOrder: [["b1", "b2"], ["scene:s1", "b3", "b4"]],
            freePositions: {
                f1: {nearBeatId: "b1", dCol: 1, dy: 0},
                f2: {nearBeatId: "b2", dCol: 2, dy: 120, rel: "edge"},
            },
        }, callCtx);
        await remote.methods.updateLinePlacement({
            line: "r1",
            crossOrder: [["r1-1", "r1-2"]],
        }, callCtx);

        // 删拍 b1：["b1","b2"] 只剩一项被自动清掉，指向 b1 的 f1 也被清掉；f2 留着
        const pruned = await remote.methods.prunePlacement({removeBeatIds: ["b1"], removeSceneIds: ["s1"]}, callCtx);
        expect(pruned.ok).toBe(true);
        if (!pruned.ok) return;
        expect(linePlacementOf(pruned.value.placement, "main")).toEqual({
            crossOrder: [["b3", "b4"]],
            freePositions: {f2: {nearBeatId: "b2", dCol: 2, dy: 120, rel: "edge"}},
        });

        // 按线重置（重新整理）：只清 main 的 crossOrder，保留 main 的 freePositions 与 r1 的 crossOrder
        const resetMain = await remote.methods.resetPlacement({line: "main"}, callCtx);
        expect(resetMain.ok).toBe(true);
        if (!resetMain.ok) return;
        expect(linePlacementOf(resetMain.value.placement, "main")).toEqual({
            crossOrder: [],
            freePositions: {f2: {nearBeatId: "b2", dCol: 2, dy: 120, rel: "edge"}},
        });
        expect(linePlacementOf(resetMain.value.placement, "r1").crossOrder).toEqual([["r1-1", "r1-2"]]);

        // 整份覆盖保存（撤销恢复）
        const restored = await remote.methods.savePlacement({placement: pruned.value.placement}, callCtx);
        expect(restored.ok).toBe(true);
        if (!restored.ok) return;
        expect(linePlacementOf(restored.value.placement, "main").crossOrder).toEqual([["b3", "b4"]]);
    });

    test("存储损坏时启动不崩并告警，下次写入自动 reset 恢复", async () => {
        const a = await openPlacement("corrupt");
        await a.store.updateLine("main", {crossOrder: [["b1", "b2"]]});
        const dbPath = a.dbPath;
        a.close();

        const db = new Database(dbPath);
        db.run("UPDATE records SET value = '{broken' WHERE key = 'plot-canvas-placement'");
        db.close();

        const b = await openPlacement("corrupt");
        expect(b.warnings.some((item) => item.includes("plot.placement.broken"))).toBe(true);
        const readAfterCorrupt = await b.store.read();
        expect(readAfterCorrupt).toEqual({ok: true, placement: emptyCanvasPlacement()});

        const recovered = await b.store.updateLine("main", {crossOrder: [["b3", "b4"]]});
        expect(recovered.ok).toBe(true);
        b.close();

        const c = await openPlacement("corrupt");
        expect(c.warnings).toEqual([]);
        const readAfterRecover = await c.store.read();
        expect(readAfterRecover.ok).toBe(true);
        if (readAfterRecover.ok) {
            expect(linePlacementOf(readAfterRecover.placement, "main").crossOrder).toEqual([["b3", "b4"]]);
        }
    });
});
