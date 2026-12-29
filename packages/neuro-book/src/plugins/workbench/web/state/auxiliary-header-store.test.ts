/** 右栏顶头的钉选（docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）：真实 Storage 上存、别的窗口读得到。 */

import {afterAll, afterEach, beforeAll, expect, it} from "bun:test";
import {rm} from "node:fs/promises";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {storageWorld} from "nbook/plugins/storage/testing/world";
import type {StorageWorld} from "nbook/plugins/storage/testing/world";

import {auxiliaryHeaderStore} from "./auxiliary-header-store";
import type {AuxiliaryHeaderStore} from "./auxiliary-header-store";

let root: string;
const worlds: StorageWorld[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-workbench", "auxiliary-header-store");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => rm(root, {recursive: true, force: true}));

async function openStore(world: StorageWorld, id: string, client: string): Promise<AuxiliaryHeaderStore> {
    const hosted: {current: AuxiliaryHeaderStore | null} = {current: null};
    const plugin: PluginDefinition = {
        id: "nbook.workbench",
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: diagnosticsKey}, {key: storageKey}],
            activate: (context) => {
                hosted.current = auxiliaryHeaderStore.create(context, {storage: context.services.require(storageKey), diagnostics: context.services.require(diagnosticsKey)});
                return {};
            },
        }],
    };
    await world.window(id, client, [plugin], {});
    const store = hosted.current;
    if (store === null) throw new Error("store 没有创建");
    await waitUntil(`${id} 的钉选读完`, () => store.state.field.ready);
    return store;
}

it("新用户一个都不钉；钉上与取消各存一次，之后开的窗口读到最后的样子", async () => {
    const world = await storageWorld(root, []);
    worlds.push(world);
    const first = await openStore(world, "a", "c");
    expect(first.state.pinned).toEqual([]);
    first.actions.setPinned("view:flow", true);
    first.actions.setPinned("view:acme.stats", true);
    first.actions.setPinned("view:acme.stats", true);
    first.actions.setPinned("view:flow", false);
    expect(first.state.pinned).toEqual(["view:acme.stats"]);
    await waitUntil("写完", () => first.state.field.queue === 0);
    const second = await openStore(world, "b", "c");
    expect(second.state.pinned).toEqual(["view:acme.stats"]);
});
