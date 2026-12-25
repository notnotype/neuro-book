/**
 * 资源管理器的会话、偏好记录与命令（docs/specs/workbench/files-explorer.md 的“新应用的插件、命令与界面”，验收 4、16；
 * docs/specs/workbench/commands.md 的“命令目录（资源管理器）”）：文件来自真实的 Files 场地，偏好记录在真实的 Storage
 * 场地（真实 SQLite），两处都是真实内核实例。命令经真实的命令表执行；声明用命令系统登记时的同一份校验。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {Database} from "bun:sqlite";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {shallowRef} from "@vue/reactivity";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {completeCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import type {CommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {contextTable} from "nbook/plugins/commands/shared/context-keys";
import {commandDeclarationProblems, createCommandRegistry} from "nbook/plugins/commands/shared/registry";
import type {CommandRegistry} from "nbook/plugins/commands/shared/registry";
import {BATCH_DELAY_MS} from "nbook/plugins/files/backend/changes";
import {MAX_PATH_BYTES} from "nbook/plugins/files/shared/contracts";
import {files, filesScene, mountedSchemePlugin} from "nbook/plugins/files/testing/scene";
import type {Scene} from "nbook/plugins/files/testing/scene";
import {createLinkTap} from "nbook/plugins/files/testing/tap";
import type {LinkTap} from "nbook/plugins/files/testing/tap";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {storageWorld} from "nbook/plugins/storage/testing/world";
import type {StorageWorld, WorldWindow} from "nbook/plugins/storage/testing/world";
import {testTextPort} from "nbook/shared/testing/text-port";

import {descriptor} from "./plugin";
import {Type} from "typebox";

import {COLLAPSE_ALL_COMMAND, EXPLORER_COMMAND_DECLARATIONS, explorerCommands, REFRESH_FILES_COMMAND, RENAME_COMMAND, REVEAL_COMMAND, TOGGLE_MANIFESTS_COMMAND} from "./web/commands";
import {explorerCatalogs} from "./web/text";
import {EXPANDED_LIMIT, EXPLORER_RECORDS, explorerStoreFor, limitBranches} from "./web/preferences";
import type {ExplorerStore} from "./web/preferences";
import {createExplorerSession} from "./web/session";
import type {ExplorerSession} from "./web/session";
import {explorerState} from "./web/state";

let tmp = "";
let counter = 0;
const cleanups: Array<() => Promise<ReadonlyArray<unknown>>> = [];
const sessions: ExplorerSession[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-explorer", "session");
});

afterEach(async () => {
    for (const session of sessions.splice(0)) session.dispose();
    const results = [];
    for (const close of cleanups.splice(0)) results.push(...(await close()));
    for (const result of results) expect(result).toMatchObject({status: "closed"});
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

interface Worlds {
    readonly scene: Scene;
    readonly storage: StorageWorld;
    readonly tap: LinkTap;
}

async function worlds(serverPlugins: ReadonlyArray<PluginDefinition> = []): Promise<Worlds> {
    counter += 1;
    const root = join(tmp, `case-${String(counter)}`);
    const tap = createLinkTap();
    const scene = await filesScene(join(root, "files"), {project: {"plain/a.md": "A", "plain/sub/b.md": "B", "lore.content/content.xml": "<content/>"}, user: {"notes.md": "U"}}, {wrapLink: tap.wrap, serverPlugins});
    cleanups.push(async () => {
        const closed = await scene.world.close();
        await rm(scene.root, {recursive: true, force: true});
        return closed;
    });
    const storage = await storageWorld(join(root, "storage"), []);
    cleanups.push(() => storage.close());
    // 项目作用域的记录由项目实例里的 Storage 拥有。
    await storage.project(1, []);
    return {scene, storage, tap};
}

/** 在 Storage 场地里以 `nbook.explorer` 的身份开一个窗口，返回建资源管理器 store 的函数（记录地址与产品一致）。 */
async function storeFactory(world: StorageWorld, id: string, client: string): Promise<() => ExplorerStore> {
    return (await storeWindow(world, id, client)).create;
}

/** 同 `storeFactory`，另带窗口的 Storage 链路（断线与重连）。 */
async function storeWindow(world: StorageWorld, id: string, client: string): Promise<{readonly create: () => ExplorerStore; readonly link: WorldWindow}> {
    const hosted: {create: (() => ExplorerStore) | null} = {create: null};
    const plugin: PluginDefinition = {
        id: descriptor.id,
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: diagnosticsKey}, {key: storageKey}],
            activate: (context) => {
                const storage = context.services.require(storageKey);
                const diagnostics = context.services.require(diagnosticsKey);
                hosted.create = () => explorerStoreFor(true).create(context, {storage, diagnostics});
                return {};
            },
        }],
    };
    const link = await world.window(id, client, [plugin], {bound: true});
    const create = hosted.create as (() => ExplorerStore) | null;
    if (create === null) throw new Error("没有激活");
    return {create, link};
}

function registry(session: ExplorerSession): CommandRegistry {
    const commands = createCommandRegistry({contextKeys: contextTable({}), report: (error) => {
        throw error;
    }});
    const implementations = explorerCommands(session, testTextPort("zh-CN", {[descriptor.id]: explorerCatalogs}), commands);
    for (const [id, declaration] of Object.entries(EXPLORER_COMMAND_DECLARATIONS)) {
        // `when` 读产品的公开状态，这里的本地命令表没有那些键：只登记声明的其余部分。
        const {when: _when, ...rest} = declaration as Partial<CommandDeclaration>;
        // 补全与产品登记同一条路径（标题补成约定键）；补全返回 unknown，声明形状由下面的 `commandDeclarationProblems` 与登记校验兜底。
        const registered = commands.register({id, source: descriptor.id, declaration: completeCommandDeclaration({plugin: descriptor.id, id, declaration: rest}) as CommandDeclaration, run: (args) => (implementations[id] as {run: (args: unknown) => never}).run(args)});
        if (!registered.ok) throw new Error(registered.reason);
    }
    return commands;
}

function session(at: Worlds, createStore: () => ExplorerStore): ExplorerSession {
    const created = createExplorerSession({files: files(at.scene.window), commands: {execute: async () => ({ok: false, code: "unknown-command", reason: "测试里没有编辑器"})}, bound: true, createStore, report: (error) => {
        throw error;
    }});
    sessions.push(created);
    return created;
}

const view = {id: "nbook.explorer", generation: 1, visible: shallowRef(true)};

async function listed(at: Worlds, current: ExplorerSession, address: string): Promise<void> {
    await waitUntil(`${address} 列出`, () => {
        at.scene.world.clock.advance(BATCH_DELAY_MS);
        return current.controller.value?.rows.value.some((row) => row.id === address) ?? false;
    });
}

describe("Spec workbench.commands 命令目录（资源管理器）：声明", () => {
    it("声明通过命令系统的校验；when 只引用资源管理器声明的公开键", () => {
        const declared = new Set((Object.keys(explorerState.declarations) as Array<keyof typeof explorerState.declarations>).map((name) => explorerState.key(name)));
        for (const [id, declaration] of Object.entries(EXPLORER_COMMAND_DECLARATIONS)) {
            // 校验的是登记时补全过的声明（标题补成约定键），与产品里贡献点的 `complete` 同一条路径。
            expect(commandDeclarationProblems(id, descriptor.id, completeCommandDeclaration({plugin: descriptor.id, id, declaration})), id).toEqual([]);
            for (const key of (declaration as Partial<CommandDeclaration>).when?.requires ?? []) expect(declared.has(key), key).toBe(true);
        }
    });
});

describe("Spec workbench.files-explorer 新应用的插件、命令与界面：会话与命令", () => {
    it("视图挂上之前命令为 unavailable（预先打开了记录也一样）；挂上并首读结束后可用；刷新带错的代次为 stale-target", async () => {
        const at = await worlds();
        const current = session(at, await storeFactory(at.storage, "w", "c"));
        const commands = registry(current);
        expect(await commands.execute(COLLAPSE_ALL_COMMAND)).toEqual({ok: false, code: "unavailable", reason: "资源管理器尚未打开"});
        // 视图没挂上之前不打开偏好记录、不列目录。
        expect(current.store.value).toBeNull();
        expect(at.tap.requests.filter((request) => request.method === "list")).toEqual([]);
        // 入口激活时预先打开记录（与工作台的挂载同时首读）：记录读完了也不建控制器、不列目录，命令仍不可用。
        current.prepare();
        const store = current.store.value;
        if (store === null) throw new Error("prepare 没有打开记录");
        await waitUntil("偏好首读结束", () => store.state.preferences.ready && store.state.userExpanded.ready);
        expect(current.controller.value).toBeNull();
        expect(at.tap.requests.filter((request) => request.method === "list")).toEqual([]);
        expect(await commands.execute(COLLAPSE_ALL_COMMAND)).toEqual({ok: false, code: "unavailable", reason: "资源管理器尚未打开"});

        current.attach(view);
        await listed(at, current, "project://plain");
        expect(await commands.execute(REFRESH_FILES_COMMAND, {viewId: "nbook.explorer", generation: 2})).toEqual({ok: false, code: "stale-target", reason: "资源管理器视图已重建"});
        const before = at.tap.requests.filter((request) => request.method === "list").length;
        expect(await commands.execute(REFRESH_FILES_COMMAND, {viewId: "nbook.explorer", generation: 1})).toEqual({ok: true, value: null});
        // 在途的列出结束后才重列：等新的列出请求发出。
        await waitUntil("刷新后重新列出", () => at.tap.requests.filter((request) => request.method === "list").length > before);
        expect(await commands.execute(TOGGLE_MANIFESTS_COMMAND)).toEqual({ok: true, value: null});
        expect(current.controller.value?.showManifests.value).toBe(true);
    });

    it("揭示命令接受挂载方案的地址（bots://lyra 与它下面的文件）：展开祖先、选中；expand 连它自己一起展开；不是合法地址的参数被命令表拒收", async () => {
        const bots = join(tmp, `bots-${String(counter + 1)}`);
        await mkdir(join(bots, "lyra", "memory"), {recursive: true});
        await writeFile(join(bots, "lyra", "persona.md"), "人设");
        await writeFile(join(bots, "lyra", "memory", "a.md"), "记忆");
        const at = await worlds([mountedSchemePlugin("nbook.test-bots", "bots", bots, {
            root: () => ({description: "测试用的 bot 目录", entries: [{name: "lyra", title: "星璃"}]}),
            mount: () => ({create: false}),
            presentation: {group: "agent", order: 4},
        })]);
        const current = session(at, await storeFactory(at.storage, "w", "c"));
        const commands = registry(current);
        current.attach(view);
        await listed(at, current, "project://plain");
        await listed(at, current, "bots://");
        const controller = current.controller.value!;

        expect(await commands.execute(REVEAL_COMMAND, {address: "bots://lyra", expand: true})).toEqual({ok: true, value: null});
        expect(controller.model.expanded.value.has("bots://")).toBe(true);
        // 挂载点行要等根列出才有：到了才选中。
        await listed(at, current, "bots://lyra");
        await waitUntil("挂载点被选中", () => controller.selection.value.selected[0] === "bots://lyra");
        expect(controller.model.expanded.value.has("bots://lyra")).toBe(true);
        await listed(at, current, "bots://lyra/persona.md");
        await listed(at, current, "bots://lyra/memory");

        expect(await commands.execute(REVEAL_COMMAND, {address: "bots://lyra/memory/a.md"})).toEqual({ok: true, value: null});
        await listed(at, current, "bots://lyra/memory/a.md");
        await waitUntil("文件被选中", () => controller.selection.value.selected[0] === "bots://lyra/memory/a.md");

        // 目标在 Agent 设定视图里，它没挂着（缺省收起）：揭示时打开它。
        const opened: unknown[] = [];
        commands.register({id: "nbook.view.open", source: "nbook.workbench", declaration: {title: "打开视图", description: "打开视图", args: Type.Object({viewId: Type.String()}, {additionalProperties: false}), effect: "write"}, run: (args) => {
            opened.push(args);
            return {ok: true, value: null};
        }});
        expect(await commands.execute(REVEAL_COMMAND, {address: "bots://lyra"})).toEqual({ok: true, value: null});
        expect(opened).toEqual([{viewId: "nbook.explorer.agent"}]);
        // 目标在挂着、看得见的视图里时不动布局。
        expect(await commands.execute(REVEAL_COMMAND, {address: "project://plain"})).toEqual({ok: true, value: null});
        expect(opened).toHaveLength(1);

        expect(await commands.execute(REVEAL_COMMAND, {address: "bots://../x"})).toMatchObject({ok: false, code: "invalid-args"});
    });

    it("资源管理器还没打开过（场景里没有它）时，揭示命令先打开它、等它读完记录再揭示；打不开时交回打开的原因", async () => {
        const at = await worlds();
        const current = session(at, await storeFactory(at.storage, "w", "c"));
        const commands = registry(current);
        let answer: {ok: true; value: null} | {ok: false; code: "unavailable"; reason: string} = {ok: false, code: "unavailable", reason: "布局还没有打开"};
        commands.register({id: "nbook.view.open", source: "nbook.workbench", declaration: {title: "打开视图", description: "打开视图", args: Type.Object({viewId: Type.String()}, {additionalProperties: false}), effect: "write"}, run: () => {
            if (answer.ok) current.attach(view);
            return answer;
        }});
        expect(await commands.execute(REVEAL_COMMAND, {address: "project://plain"})).toEqual({ok: false, code: "unavailable", reason: "布局还没有打开"});
        answer = {ok: true, value: null};
        expect(await commands.execute(REVEAL_COMMAND, {address: "project://plain"})).toEqual({ok: true, value: null});
        await waitUntil("目录被选中", () => current.controller.value?.selection.value.selected[0] === "project://plain");
    });

    it("还没打开过时揭示挂载方案的地址：等方案表到了才认得出它归哪个视图，把那个视图也打开", async () => {
        const bots = join(tmp, `bots-${String(counter + 1)}`);
        await mkdir(join(bots, "lyra"), {recursive: true});
        const at = await worlds([mountedSchemePlugin("nbook.test-bots", "bots", bots, {
            root: () => ({description: "测试用的 bot 目录", entries: [{name: "lyra", title: "星璃"}]}),
            mount: () => ({create: false}),
            presentation: {group: "agent", order: 4},
        })]);
        const current = session(at, await storeFactory(at.storage, "w", "c"));
        const commands = registry(current);
        const opened: string[] = [];
        commands.register({id: "nbook.view.open", source: "nbook.workbench", declaration: {title: "打开视图", description: "打开视图", args: Type.Object({viewId: Type.String()}, {additionalProperties: false}), effect: "write"}, run: (args) => {
            opened.push((args as {viewId: string}).viewId);
            current.attach(view);
            return {ok: true, value: null};
        }});
        expect(await commands.execute(REVEAL_COMMAND, {address: "bots://lyra", expand: true})).toEqual({ok: true, value: null});
        expect(opened).toEqual(["nbook.explorer", "nbook.explorer.agent"]);
        await listed(at, current, "bots://lyra");
        await waitUntil("挂载点被选中", () => current.controller.value?.selection.value.selected[0] === "bots://lyra");
    });

    it("需要界面输入的命令要求视图可见；可见时按选择核对，不合格的原因说明", async () => {
        const at = await worlds();
        const current = session(at, await storeFactory(at.storage, "w", "c"));
        const commands = registry(current);
        const visible = shallowRef(false);
        current.attach({id: "nbook.explorer", generation: 1, visible});
        await listed(at, current, "project://plain");
        expect(await commands.execute(RENAME_COMMAND)).toEqual({ok: false, code: "unavailable", reason: "资源管理器没有显示"});
        // 不需要输入的命令不看可见性。
        expect(await commands.execute(COLLAPSE_ALL_COMMAND)).toEqual({ok: true, value: null});
        visible.value = true;
        expect(await commands.execute(RENAME_COMMAND)).toEqual({ok: false, code: "unavailable", reason: "没有选中可以操作的项"});
        current.controller.value!.contextSelect("project://plain");
        expect(await commands.execute(RENAME_COMMAND)).toEqual({ok: true, value: null});
        expect(current.controller.value!.editing.value).toMatchObject({mode: "rename", address: "project://plain"});
    });

    it("显示偏好与各树的展开写进记录；同一客户端的下一个会话按记录恢复（项目树、用户资产树、挂载方案按完整地址、显示清单文件）", async () => {
        const at = await worlds();
        const first = session(at, await storeFactory(at.storage, "w1", "c"));
        first.attach(view);
        await listed(at, first, "project://plain");
        const controller = first.controller.value!;
        controller.model.expand("project://plain");
        controller.model.expand("user://");
        // 场地里没有这个方案：展开集合照样记下，方案出现时再展开（会话、Profile 跨作品，记录在用户层）。
        controller.model.expand("sessions://s1/home");
        first.setShowManifests(true);
        const store = first.store.value!;
        await waitUntil("四条记录保存完", () => store.state.preferences.base?.status === "ok" && store.state.expanded?.base?.status === "ok" && store.state.userExpanded.base?.status === "ok" && store.state.mountedExpanded.base?.status === "ok" && store.state.preferences.save.state === "idle" && store.state.expanded.save.state === "idle" && store.state.userExpanded.save.state === "idle" && store.state.mountedExpanded.save.state === "idle" && store.state.expanded.queue === 0 && store.state.userExpanded.queue === 0 && store.state.mountedExpanded.queue === 0 && store.state.preferences.queue === 0);
        expect(store.state.expanded?.base).toMatchObject({value: {paths: ["", "plain"]}});
        expect(store.state.userExpanded.base).toMatchObject({value: {paths: [""]}});
        expect(store.state.mountedExpanded.base).toMatchObject({value: {addresses: ["sessions://s1/home"]}});

        const second = session(at, await storeFactory(at.storage, "w2", "c"));
        second.attach(view);
        await waitUntil("第二个会话的控制器建立", () => second.controller.value);
        expect([...second.controller.value!.model.expanded.value]).toEqual(["project://", "project://plain", "user://", "sessions://s1/home"]);
        expect(second.controller.value!.showManifests.value).toBe(true);
        await listed(at, second, "project://plain/a.md");
        await listed(at, second, "user://notes.md");
        await waitUntil("收起全部", async () => (await registry(second).execute(COLLAPSE_ALL_COMMAND)).ok);
        expect([...second.controller.value!.model.expanded.value]).toEqual(["project://", "user://"]);
    });
});

describe("Spec workbench.files-explorer 持久化：记录被外部改坏", () => {
    /** 先由一个会话把用户资产树的展开存进真实 SQLite，再在库里直接改写它的值（模拟外部改坏）。 */
    async function rewritten(at: Worlds, paths: ReadonlyArray<string>): Promise<void> {
        const first = session(at, await storeFactory(at.storage, "w1", "c"));
        first.attach(view);
        await waitUntil("控制器建立", () => first.controller.value);
        first.controller.value!.model.expand("user://");
        const record = first.store.value!.state.userExpanded;
        await waitUntil("展开保存上", () => record.base?.status === "ok" && record.base.value.paths.length === 1 && record.queue === 0 && record.save.state === "idle");
        const db = new Database(at.storage.userPath);
        db.query("UPDATE records SET value = ?1 WHERE owner = ?2 AND key = ?3").run(JSON.stringify({paths}), descriptor.id, EXPLORER_RECORDS.userExpanded.key);
        db.close();
    }

    it("路径含 .. 或空段：记录判为损坏并保护，树按缺省展开照常浏览，提示原因", async () => {
        const at = await worlds();
        await rewritten(at, ["", ".."]);
        const second = session(at, await storeFactory(at.storage, "w2", "c"));
        second.attach(view);
        await waitUntil("控制器建立", () => second.controller.value);
        expect(second.problem.value).toEqual({kind: "protected", code: "corrupt"});
        expect([...second.controller.value!.model.expanded.value]).toEqual(["project://"]);
        await listed(at, second, "project://plain");
    });

    it("字符数没超、UTF-8 字节超出上限的路径：报告后忽略，其余展开照常恢复", async () => {
        const at = await worlds();
        const long = "字".repeat(Math.floor(MAX_PATH_BYTES / 3) + 1);
        await rewritten(at, ["", long]);
        const reported: unknown[] = [];
        const second = createExplorerSession({files: files(at.scene.window), commands: {execute: async () => ({ok: false, code: "unknown-command", reason: "测试里没有编辑器"})}, bound: true, createStore: await storeFactory(at.storage, "w2", "c"), report: (error) => reported.push(error)});
        sessions.push(second);
        second.attach(view);
        await waitUntil("控制器建立", () => second.controller.value);
        expect([...second.controller.value!.model.expanded.value]).toEqual(["project://", "user://"]);
        expect(reported).toEqual([expect.any(RangeError)]);
        await listed(at, second, "user://notes.md");
    });
});

describe("Spec workbench.files-explorer 持久化：按分支淘汰", () => {
    it("超出上限时从最早展开的开始去掉，连同记录里它的后代；方案根不淘汰", () => {
        expect(limitBranches(["project://a", "project://b", "project://a/x", "project://c"], 3)).toEqual(["project://b", "project://c"]);
        expect(limitBranches(["project://", "project://a", "project://b"], 3)).toEqual(["project://", "project://a", "project://b"]);
        // 方案根是全部地址的祖先，不淘汰。
        expect(limitBranches(["user://", "project://a", "project://b"], 2)).toEqual(["user://", "project://b"]);
        const many = Array.from({length: EXPANDED_LIMIT + 5}, (_, index) => `project://d${String(index)}`);
        expect(limitBranches(many, EXPANDED_LIMIT)).toEqual(many.slice(5));
    });
});

describe("Spec workbench.files-explorer 验收 16：保存暂停时的重试与放弃", () => {
    it("Storage 断线时展开没保存上：视图得到“未保存”；暂停期间的展开只改显示、合并成最后一份；重连后重试提交最后一份", async () => {
        const at = await worlds();
        const {create, link} = await storeWindow(at.storage, "w1", "c");
        const current = session(at, create);
        current.attach(view);
        await listed(at, current, "project://plain");
        const store = current.store.value!;
        const expanded = store.state.expanded!;
        await waitUntil("记录就绪", () => expanded.ready && expanded.save.state === "idle" && expanded.queue === 0);

        link.disconnect();
        current.controller.value!.model.expand("project://plain");
        await waitUntil("保存暂停", () => current.problem.value?.kind === "unsaved");
        await listed(at, current, "project://plain/sub");
        current.controller.value!.model.expand("project://plain/sub");
        current.controller.value!.model.collapse("project://plain/sub");
        current.controller.value!.model.expand("project://lore.content");
        expect(expanded.display.paths).toEqual(["", "plain", "lore.content"]);
        expect(expanded.queue).toBe(1);
        // 显示偏好同样：暂停后来回切换只记最后一份，不在队列里堆积。
        const preferences = store.state.preferences;
        current.setShowManifests(true);
        await waitUntil("显示偏好的保存暂停", () => preferences.save.state === "failed" || preferences.save.state === "unknown");
        for (const show of [false, true, false, true]) current.setShowManifests(show);
        expect(preferences.queue).toBe(1);
        expect(preferences.display.showManifests).toBe(true);

        await link.reconnect();
        await current.retryPreferences();
        await waitUntil("最后一份保存上", () => expanded.save.state === "idle" && expanded.queue === 0 && expanded.base?.status === "ok" && expanded.base.value.paths.length === 3 && preferences.queue === 0 && preferences.save.state === "idle");
        expect(preferences.base).toMatchObject({value: {showManifests: true}});
        expect(expanded.base).toMatchObject({value: {paths: ["", "plain", "lore.content"]}});
        expect(current.problem.value).toBeNull();
    });

    it("放弃：没保存上的修改丢掉，记录的显示与树都回到已保存的值", async () => {
        const at = await worlds();
        const {create, link} = await storeWindow(at.storage, "w1", "c");
        const current = session(at, create);
        current.attach(view);
        await listed(at, current, "project://plain");
        const store = current.store.value!;
        const expanded = store.state.expanded!;
        await waitUntil("记录就绪", () => expanded.ready && expanded.save.state === "idle" && expanded.queue === 0);

        link.disconnect();
        current.controller.value!.model.expand("project://plain");
        await waitUntil("保存暂停", () => current.problem.value?.kind === "unsaved");
        current.controller.value!.model.expand("project://lore.content");
        current.setShowManifests(true);
        // 在途的队首不能放弃（store.md）：等显示偏好的保存也停下来。
        const preferences = store.state.preferences;
        await waitUntil("显示偏好的保存暂停", () => preferences.save.state === "failed" || preferences.save.state === "unknown");
        current.discardPreferences();
        expect(expanded.display.paths).toEqual([""]);
        expect(current.controller.value!.showManifests.value).toBe(false);
        expect(current.problem.value).toBeNull();
        // 树也回到记录：放弃的展开不再显示，之后也不会被存回去。
        expect([...current.controller.value!.model.expanded.value]).toEqual(["project://"]);
    });

    it("首读失败时照常浏览：期间的展开没保存上；重连后点一次“重新读取”就重开记录并保存暂停的修改", async () => {
        const at = await worlds();
        const {create, link} = await storeWindow(at.storage, "w1", "c");
        link.disconnect();
        const current = session(at, create);
        current.attach(view);
        await waitUntil("首读失败后照常建控制器", () => current.controller.value !== null && current.problem.value?.kind === "unread");
        await listed(at, current, "project://plain");
        current.controller.value!.model.expand("project://plain");
        const expanded = current.store.value!.state.expanded!;
        await waitUntil("修改停在队里", () => expanded.queue > 0 && expanded.save.state !== "saving");

        await link.reconnect();
        await current.retryPreferences();
        await waitUntil("一次重试就保存上", () => expanded.queue === 0 && expanded.save.state === "idle" && expanded.base?.status === "ok");
        expect(expanded.base).toMatchObject({value: {paths: ["", "plain"]}});
        expect(current.problem.value).toBeNull();
        expect([...current.controller.value!.model.expanded.value]).toEqual(["project://", "project://plain"]);
    });
});
