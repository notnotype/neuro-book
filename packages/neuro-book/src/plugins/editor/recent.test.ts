/**
 * 最近打开的记录（docs/specs/workbench/editor.md 输出 31）：真实 Storage 场地上绑定项目的窗口里，打开的地址移到最前、
 * 去重、至多 10 个，已经在最前时不写；改名、移动、删除时跟着文件走；同一客户端的另一个窗口读到同一份。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createMemoryFiles} from "nbook/plugins/explorer/web/lab/memory-files";
import type {FilesService, WatchMessage} from "nbook/plugins/files/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {storageWorld} from "nbook/plugins/storage/testing/world";
import type {StorageWorld} from "nbook/plugins/storage/testing/world";
import type {StorageService} from "nbook/shared/storage";

import {followRecent} from "./web/recent-follow";
import {EDITOR_RECENT_RECORD, editorRecentStore, MAX_RECENT} from "./web/recent-record";
import type {EditorRecentStore} from "./web/recent-record";

let tmp = "";
let counter = 0;
const worlds: StorageWorld[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-editor", "recent");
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
    await created.project(1, []);
    return created;
}

/** 绑定项目 `book` 的窗口里建最近打开的 store（插件 id 与产品的编辑器一致），等记录读完。 */
async function openRecent(w: StorageWorld, id: string): Promise<{store: EditorRecentStore; storage: StorageService}> {
    const hosted: {current: {store: EditorRecentStore; storage: StorageService} | null} = {current: null};
    const plugin: PluginDefinition = {
        id: "nbook.editor",
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: diagnosticsKey}, {key: storageKey}],
            activate: (context) => {
                const storage = context.services.require(storageKey);
                hosted.current = {store: editorRecentStore.create(context, {storage, diagnostics: context.services.require(diagnosticsKey)}), storage};
                return {};
            },
        }],
    };
    await w.window(id, "c", [plugin], {bound: true});
    if (hosted.current === null) throw new Error("store 没有创建");
    const {store} = hosted.current;
    await waitUntil(`${id} 的最近打开读完`, () => store.state.recent.ready);
    return hosted.current;
}

async function stored(storage: StorageService): Promise<unknown> {
    const opened = await storage.open(EDITOR_RECENT_RECORD);
    if (!opened.ok) throw new Error(`${opened.code} ${opened.detail}`);
    const snapshot = await opened.handle.read();
    return snapshot.status === "ok" ? snapshot.value : snapshot.status;
}

async function settled(store: EditorRecentStore): Promise<void> {
    await waitUntil("最近打开写完", () => store.state.recent.queue === 0);
}

describe("Spec workbench.editor 输出 31：最近打开", () => {
    it("打开的地址移到最前、去重；已经在最前时不写；另一个窗口读到同一份", async () => {
        const w = await world();
        const {store, storage} = await openRecent(w, "a");
        expect(store.state.recent.display.addresses).toEqual([]);
        for (const address of ["project://a.md", "project://b.md", "project://a.md"]) store.actions.opened(address);
        await settled(store);
        expect(await stored(storage)).toEqual({addresses: ["project://a.md", "project://b.md"]});
        store.actions.opened("project://a.md");
        expect(store.state.recent.queue).toBe(0);

        const other = await openRecent(w, "b");
        expect(other.store.state.recent.display.addresses).toEqual(["project://a.md", "project://b.md"]);
    });

    it(`至多 ${String(MAX_RECENT)} 个：超出时丢掉最早的`, async () => {
        const w = await world();
        const {store, storage} = await openRecent(w, "a");
        const addresses = Array.from({length: MAX_RECENT + 2}, (_, index) => `project://${String(index)}.md`);
        for (const address of addresses) store.actions.opened(address);
        await settled(store);
        expect(await stored(storage)).toEqual({addresses: addresses.slice(2).reverse()});
    });

    it("文件改名、移动（含整个文件夹）后换成新地址、次序不变；删掉的去掉，先删后建的保存不去掉；窗口关着时没了的打开后去掉", async () => {
        const w = await world();
        const {store, storage} = await openRecent(w, "a");
        for (const address of ["project://外面删的.md", "project://notes/人物.md", "project://notes/地名.md", "project://大纲.md"]) store.actions.opened(address);
        const memory = createMemoryFiles({project: [["大纲.md", "纲"], ["notes/人物.md", "人"], ["notes/地名.md", "地"]], user: []});
        const stop = followRecent(store, memory.files);
        await waitUntil("打开后去掉已经不在的", () => store.state.recent.display.addresses.length === 3);

        expect(await memory.files.rename("project://大纲.md", "总纲.md")).toMatchObject({ok: true});
        expect(await memory.files.rename("project://notes", "资料")).toMatchObject({ok: true});
        await waitUntil("地址跟到新名字", () => store.state.recent.display.addresses.includes("project://资料/地名.md"));
        expect(store.state.recent.display.addresses).toEqual(["project://总纲.md", "project://资料/地名.md", "project://资料/人物.md"]);

        await memory.files.delete([{address: "project://资料/地名.md"}]).result;
        await waitUntil("删掉的去掉", () => store.state.recent.display.addresses.length === 2);
        await settled(store);
        expect(await stored(storage)).toEqual({addresses: ["project://总纲.md", "project://资料/人物.md"]});

        stop();
        await memory.files.delete([{address: "project://总纲.md"}]).result;
        expect(store.state.recent.display.addresses).toEqual(["project://总纲.md", "project://资料/人物.md"]);
    });

    it("只收到删除事件、文件其实还在（别的编辑器原子保存）或核对失败时，一条都不去掉", async () => {
        const w = await world();
        const {store} = await openRecent(w, "a");
        store.actions.opened("project://a.md");
        await settled(store);
        const listeners: Array<(message: WatchMessage) => void> = [];
        let answer: Awaited<ReturnType<FilesService["identify"]>> = {ok: true, value: {items: [{kind: "file", token: "t"}]}};
        let asked = 0;
        const stop = followRecent(store, {
            watch: (unit, listener) => {
                if (unit.scheme === "project") listeners.push(listener);
                return () => undefined;
            },
            identify: async () => {
                asked += 1;
                return answer;
            },
        });
        const deleted: WatchMessage = {kind: "batch", events: [{type: "deleted", path: "a.md", source: {kind: "external"} as never, group: undefined as never}]};
        for (const listener of listeners) listener(deleted);
        answer = {ok: false, code: "unavailable", detail: "断线"};
        for (const listener of listeners) listener({kind: "resync"});
        await waitUntil("两次都核对过", () => asked === 2);
        await Promise.resolve();
        expect(store.state.recent.display.addresses).toEqual(["project://a.md"]);
        stop();
    });
});
