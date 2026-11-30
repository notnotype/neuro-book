/**
 * 设置窗口尺寸的记录端口（docs/specs/settings/settings-window.md“副作用与数据”与输出 16）：真实内核实例、真实
 * `nbook.storage` 与 SQLite、真实 store（`window-size.ts`）。“重读”是同一客户端的另一个窗口新建一份 store，从记录读起。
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
import type {StorageService} from "nbook/shared/storage";

import type {SettingsWindowSizeStore} from "./settings-window";
import {SETTINGS_WINDOW_SIZE_RECORD, settingsWindowSizeStore, sizeStorePort} from "./window-size";
import type {SettingsWindowSizeRecordStore} from "./window-size";

const PLUGIN = "test.settings-window";
const CLIENT = "profile-1";

let tmp = "";
let counter = 0;
const worlds: StorageWorld[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-settings", "window-size");
});

afterEach(async () => {
    const results = [];
    for (const world of worlds.splice(0)) results.push(...(await world.close()));
    for (const result of results) expect(result).toMatchObject({status: "closed"});
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

async function world(): Promise<StorageWorld> {
    counter += 1;
    const created = await storageWorld(join(tmp, `case-${String(counter)}`), []);
    worlds.push(created);
    return created;
}

interface Opened {
    readonly port: SettingsWindowSizeStore;
    readonly store: SettingsWindowSizeRecordStore;
    readonly storage: StorageService;
}

/** 在同一客户端起一个窗口，建尺寸记录的 store 与端口，等首个快照到达。 */
async function openWindow(w: StorageWorld, id: string): Promise<Opened> {
    let opened: Opened | null = null;
    const plugin: PluginDefinition = {id: PLUGIN, entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: diagnosticsKey}, {key: storageKey}], activate: (context) => {
        const storage = context.services.require(storageKey);
        const store = settingsWindowSizeStore.create(context, {storage, diagnostics: context.services.require(diagnosticsKey)});
        opened = {port: sizeStorePort(store), store, storage};
        return {contributions: store.contributions};
    }}]};
    await w.window(id, CLIENT, [plugin]);
    const result = opened as Opened | null;
    if (result === null) throw new Error("窗口没有激活");
    await waitUntil("尺寸记录就绪", () => result.store.state.size.ready);
    return result;
}

async function settled(opened: Opened): Promise<void> {
    await waitUntil("尺寸写完", () => opened.store.state.size.queue === 0);
    expect(opened.store.state.size.save).toEqual({state: "idle"});
}

describe("窗口尺寸的记录（输出 16）", () => {
    it("没记过时两条边都没有；记过后重读交回记过的边，恰为下限 600×400 也算记过", async () => {
        const w = await world();
        const first = await openWindow(w, "browser-a");
        expect(first.port.remembered.value).toEqual({});

        first.port.remember({width: 600, height: 400});
        expect(first.port.remembered.value).toEqual({width: 600, height: 400});
        await settled(first);

        const reread = await openWindow(w, "browser-b");
        expect(reread.port.remembered.value).toEqual({width: 600, height: 400});
    });

    it("只记给出的边：先记宽度、再记高度，两条都在；只记过宽度时重读只有宽度", async () => {
        const w = await world();
        const first = await openWindow(w, "browser-a");
        first.port.remember({width: 1100});
        await settled(first);
        expect((await openWindow(w, "browser-b")).port.remembered.value).toEqual({width: 1100});

        // 角手柄同步先后交回两条边：第二次叠在第一次上，不盖掉它。
        first.port.remember({width: 1000});
        first.port.remember({height: 650});
        expect(first.port.remembered.value).toEqual({width: 1000, height: 650});
        await settled(first);
        expect((await openWindow(w, "browser-c")).port.remembered.value).toEqual({width: 1000, height: 650});
    });

    it("旧记录两条边都有：照旧当作两条都调过", async () => {
        const w = await world();
        const writer = await openWindow(w, "browser-a");
        const opened = await writer.storage.open(SETTINGS_WINDOW_SIZE_RECORD);
        if (!opened.ok) throw new Error(`打开记录失败：${opened.code}`);
        expect(await opened.handle.save({width: 960, height: 640}, {expect: null})).toMatchObject({ok: true});

        expect((await openWindow(w, "browser-b")).port.remembered.value).toEqual({width: 960, height: 640});
    });
});
