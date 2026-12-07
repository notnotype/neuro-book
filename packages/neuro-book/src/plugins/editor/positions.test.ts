/**
 * 记下位置的记录（docs/specs/workbench/editor.md 输出 74）：真实 Storage 场地上绑定项目的窗口里，按地址取最近记下的那条、
 * 同一地址只留一条、至多 50 条；写完立刻能取到。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {storageWorld} from "nbook/plugins/storage/testing/world";
import type {StorageWorld} from "nbook/plugins/storage/testing/world";

import {editorPositionsStore} from "./web/positions-record";
import type {EditorPositionsStore} from "./web/positions-record";

let tmp = "";
const worlds: StorageWorld[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-editor", "positions");
});

afterEach(async () => {
    const results = [];
    for (const world of worlds.splice(0)) results.push(...(await world.close()));
    for (const result of results) expect(result).toMatchObject({status: "closed"});
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 绑定项目的窗口里建 store（插件 id 与产品的编辑器一致），等记录读完。 */
async function openPositions(w: StorageWorld, id: string): Promise<EditorPositionsStore> {
    const hosted: {current: EditorPositionsStore | null} = {current: null};
    const plugin: PluginDefinition = {
        id: "nbook.editor",
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: diagnosticsKey}, {key: storageKey}],
            activate: (context) => {
                hosted.current = editorPositionsStore.create(context, {storage: context.services.require(storageKey), diagnostics: context.services.require(diagnosticsKey)});
                return {};
            },
        }],
    };
    await w.window(id, "c", [plugin], {bound: true});
    const store = hosted.current;
    if (store === null) throw new Error("store 没有创建");
    await waitUntil(`${id} 的位置记录读完`, () => store.state.positions.ready);
    return store;
}

describe("Spec workbench.editor 输出 74：记下位置的记录", () => {
    it("写完立刻取得到；同一地址只留最近的一条；超过 50 条丢最早的；另一个窗口读到同一份", async () => {
        const w = await storageWorld(join(tmp, "case"), []);
        worlds.push(w);
        await w.project(1, []);
        const store = await openPositions(w, "w1");
        const at = (index: number) => ({address: `project://${String(index)}.md`, editor: "nbook.editor.markdown", top: index});

        store.actions.put(at(0));
        expect(store.actions.get("project://0.md")).toEqual(at(0));
        for (let index = 1; index < 50; index += 1) store.actions.put(at(index));
        // 重新记第 0 条：它挪到最前，下一条超出上限时丢的是第 1 条。
        store.actions.put({...at(0), top: 7});
        store.actions.put(at(50));
        expect(store.actions.get("project://0.md")).toEqual({...at(0), top: 7});
        expect(store.actions.get("project://1.md")).toBeNull();
        expect(store.actions.get("project://2.md")).toEqual(at(2));
        await waitUntil("写入落地", () => store.state.positions.save.state === "idle" && store.state.positions.base?.status === "ok" && store.state.positions.base.value.entries[0]?.address === "project://50.md");

        const other = await openPositions(w, "w2");
        expect(other.state.positions.display.entries).toHaveLength(50);
        expect(other.actions.get("project://50.md")).toEqual(at(50));
    });
});
