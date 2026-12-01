/**
 * 浏览器访问已注册的方案（docs/specs/workspace/resources.md 的“浏览器访问已注册的方案”）：真实服务端实例装真实的
 * `nbook.files`，测试插件经贡献点注册挂载方案，窗口里的测试插件经 `schemesFilesContract` 调用与订阅。文件在真实临时目录里，
 * 监视是真实的递归 `fs.watch`，一批的合并与空闲关闭用场地的手动时钟推进。
 *
 * “没有某个事件”用屏障判定：之后再做一次外部修改，等它的事件到达；inotify 按发生顺序投递，屏障到了，之前的事件也已处理完。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {appendFile, chmod, lstat, mkdir, readFile, rename, rm, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteHandler} from "@notnotype/nb-host/http/contracts";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {settingsWorld} from "nbook/plugins/settings/testing/world";
import type {SettingsWorld} from "nbook/plugins/settings/testing/world";

import {filesBackendPlugin} from "./backend/plugin";
import {BATCH_DELAY_MS} from "./backend/changes";
import {IDLE_CLOSE_MS, ROOT_BATCH_MS} from "./backend/mounted";
import {descriptor} from "./plugin";
import {schemeRawUrlOf, schemesFilesContract} from "./shared/contracts";
import type {ChangesMessage, FileChange, RootsMessage} from "./shared/contracts";
import {SCHEMES_POINT, writesTo} from "./shared/schemes";
import type {MountedSchemeSpec, SchemeCaller} from "./shared/schemes";
import {probe, probePlugin, remote} from "./testing/scene";
import {filesBrowserPlugin} from "./web/plugin";

let tmp = "";
let counter = 0;
const worlds: SettingsWorld[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-files", "schemes-remote");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) {
        for (const result of await world.close()) expect(result).toMatchObject({status: "closed"});
    }
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

type Client = RemoteClient<typeof schemesFilesContract>;

/** 根订阅的登记：测试看得到 Files 何时调用、何时撤掉。 */
interface RootHooks {
    notify: (() => void) | null;
    watched: number;
    unwatched: number;
    /** 为 true 时 `mount` 的结果先挂起，由测试 `pump` 放行：造出“取声明的空档”里的退订与叫醒。 */
    deferred?: boolean;
    pending?: Array<() => void>;
}

/** 放行所有挂起的取声明。 */
function pump(hooks: RootHooks): void {
    for (const resolve of (hooks.pending ?? []).splice(0)) resolve();
}

/**
 * 测试方案 `board://`，形状同会话：挂载点 `a`、`b`、`c`，各有 `home/`，只监视 `home/`。`secret` 开头的段只给 `x.admin` 读写，
 * `home/locked/` 下不能改动，`home/pinned` 开头的能改名、不能移动（注册方区分 `rename` 与 `move`）。
 */
function boardSpec(container: string, hooks: RootHooks): MountedSchemeSpec {
    return {
        capabilities: ["read", "write", "list", "realPath"],
        container,
        root: () => ({description: "测试用的会话", entries: [{name: "a", title: "甲", meta: {profile: "p"}}, {name: "b"}]}),
        mount: (name) => {
            const declaration = ["a", "b", "c"].includes(name) ? {create: true, ensure: ["home"], watch: "home"} : null;
            if (hooks.deferred !== true) return declaration;
            return new Promise((resolve) => (hooks.pending ??= []).push(() => resolve(declaration)));
        },
        authorize: (caller: SchemeCaller, _mount, operation, path) => {
            if (/(^|\/)secret/u.test(path) && caller.consumer.plugin !== "x.admin") return "protected-path";
            if (writesTo(operation) && path.startsWith("home/locked")) return "permission-denied";
            if (operation === "move" && path.startsWith("home/pinned")) return "permission-denied";
            // 只收不看的投递目录：能往里放，不能读或复制出来。
            if (path.startsWith("home/inbox") && !writesTo(operation)) return "protected-path";
            return true;
        },
        presentation: {group: "agent", order: 1},
        watchRoot: (notify) => {
            hooks.notify = notify;
            hooks.watched += 1;
            return () => {
                hooks.notify = null;
                hooks.unwatched += 1;
            };
        },
    };
}

function readOnlySpec(container: string, presentation?: MountedSchemeSpec["presentation"]): MountedSchemeSpec {
    return {
        capabilities: ["read", "list"],
        container,
        root: () => ({description: "只读", entries: []}),
        mount: () => ({create: false}),
        authorize: (_caller, _mount, operation) => (writesTo(operation) ? "permission-denied" : true),
        ...(presentation === undefined ? {} : {presentation}),
    };
}

function schemePlugin(id: string, scheme: string, spec: () => MountedSchemeSpec): PluginDefinition {
    return {id, entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        contributions: [{capability: SCHEMES_POINT, id: scheme, declaration: {}}],
        activate: () => ({contributions: {[SCHEMES_POINT]: {[scheme]: spec()}}}),
    })]};
}

/**
 * 接住 `nbook.files` 交给 `http.routes` 的处理器：测试场地里没有 HTTP 宿主插件，路由由它直接调用（与宿主的分发器交给处理器的
 * 是同一个 `fetch`）。
 */
function routesPlugin(holder: {handler: HttpRouteHandler | null}): PluginDefinition {
    return {
        id: "x.http",
        contributionPoints: [{id: HTTP_ROUTES_POINT, implementation: "required"}],
        entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            receives: [HTTP_ROUTES_POINT],
            activate: () => ({receivers: {[HTTP_ROUTES_POINT]: {
                prepare: () => ({}),
                published: (handle) => {
                    if (handle.id === descriptor.id) holder.handler = handle.implementation() as HttpRouteHandler;
                },
                revoke: () => undefined,
            }}}),
        })],
    };
}

interface Scene {
    readonly world: SettingsWorld;
    /** 文件服务的 HTTP 处理器；路径去掉了 `/api/nbook.files` 前缀。 */
    readonly get: (url: string, headers?: Record<string, string>, method?: string) => Promise<Response>;
    readonly root: string;
    readonly container: string;
    readonly hooks: RootHooks;
    /** 窗口里的普通插件（读不到 `secret`）。 */
    readonly explorer: Client;
    /** 窗口里读得到 `secret` 的插件。 */
    readonly admin: Client;
}

async function scene(): Promise<Scene> {
    counter += 1;
    const root = join(tmp, `w${String(counter)}`);
    const container = join(root, "board");
    await mkdir(container, {recursive: true});
    await mkdir(join(root, "refs"), {recursive: true});
    const hooks: RootHooks = {notify: null, watched: 0, unwatched: 0};
    const routes = {handler: null as HttpRouteHandler | null};
    const world = await settingsWorld(root, [
        routesPlugin(routes),
        definitionAt("server", descriptor, filesBackendPlugin),
        schemePlugin("nbook.test-board", "board", () => boardSpec(container, hooks)),
        schemePlugin("nbook.test-refs", "refs", () => readOnlySpec(join(root, "refs"), {group: "reference", order: 1})),
        schemePlugin("nbook.test-misc", "misc", () => readOnlySpec(join(root, "refs"))),
        // 只有读能力、授权一律放行：能力本身要挡住写入。
        schemePlugin("nbook.test-lax", "lax", () => ({...readOnlySpec(join(root, "refs"), {group: "reference", order: 9}), authorize: () => true})),
        // 注册方的挂载声明与根监视都抛错：订阅要按合同结束，不推 ready。
        schemePlugin("nbook.test-broken", "broken", () => ({
            ...readOnlySpec(join(root, "refs"), {group: "reference", order: 8}),
            mount: () => Promise.reject(new Error("挂载声明出错")),
            watchRoot: () => {
                throw new Error("根监视出错");
            },
        })),
    ]);
    worlds.push(world);
    const explorer = probe();
    const admin = probe();
    await world.window("w1", [definitionAt("browser", descriptor, filesBrowserPlugin), probePlugin("x.explorer", "browser", explorer), probePlugin("x.admin", "browser", admin)], {bound: false});
    const get = async (url: string, headers: Record<string, string> = {}, method = "GET"): Promise<Response> => {
        if (routes.handler === null) throw new Error("文件服务没有交出 HTTP 处理器");
        return routes.handler.fetch(new Request(`http://127.0.0.1${url.replace(/^\/api\/nbook\.files/u, "")}`, {headers, method}), {registerEventStream: () => undefined});
    };
    return {world, get, root, container, hooks, explorer: remote(explorer).use(schemesFilesContract), admin: remote(admin).use(schemesFilesContract)};
}

interface Watching {
    readonly messages: ChangesMessage[];
    release(): void;
}

/** 订阅一个挂载点并等到 `ready`。 */
async function watching(client: Client, mount: string): Promise<Watching> {
    const messages: ChangesMessage[] = [];
    const subscribed = await client.events.changes.subscribe({scheme: "board", mount}, (message) => messages.push(message));
    if (!subscribed.ok) throw new Error(`订阅失败：${subscribed.code}`);
    await waitUntil(`board://${mount} 的订阅就绪`, () => messages.some((message) => message.kind === "ready"));
    return {messages, release: () => subscribed.value.release()};
}

const events = (watched: Watching): FileChange[] => watched.messages.flatMap((message) => (message.kind === "batch" ? message.events : []));
const kinds = (watched: Watching): string[] => watched.messages.map((message) => message.kind);

/** 推进手动时钟直到条件成立：原始事件到了之后，合并窗口过去才处理一批。 */
function settle<T>(world: SettingsWorld, description: string, check: () => T): Promise<NonNullable<T>> {
    return waitUntil(description, () => {
        world.clock.advance(BATCH_DELAY_MS);
        return check();
    }, {timeoutMs: 10_000}) as Promise<NonNullable<T>>;
}

let fences = 0;

/** 屏障：在 `mount` 的 `home/` 里外部写一个新文件，等这个订阅看到它。 */
async function fence(created: Scene, mount: string, watched: Watching): Promise<void> {
    fences += 1;
    const name = `fence-${String(fences)}.txt`;
    await writeFile(join(created.container, mount, "home", name), "f");
    await settle(created.world, `屏障 ${name} 到达`, () => events(watched).some((event) => event.path === `${mount}/home/${name}`));
}

describe("方案与读写", () => {
    test("方案表按组与组内顺序排、标出只读；列出虚拟根带标题与元数据；读写落在挂载点里、不碰 user://；不在的方案与不支持的操作有各自的码", async () => {
        const {explorer, container, root} = await scene();
        const schemes = await explorer.schemes({});
        expect(schemes.ok && schemes.value).toEqual([
            {name: "board", capabilities: ["read", "write", "list", "realPath"], readOnly: false, group: "agent", order: 1, focus: null, mounts: null},
            {name: "refs", capabilities: ["read", "list"], readOnly: true, group: "reference", order: 1, focus: null, mounts: null},
            {name: "broken", capabilities: ["read", "list"], readOnly: true, group: "reference", order: 8, focus: null, mounts: null},
            {name: "lax", capabilities: ["read", "list"], readOnly: true, group: "reference", order: 9, focus: null, mounts: null},
            {name: "misc", capabilities: ["read", "list"], readOnly: true, group: "reference", order: Number.MAX_SAFE_INTEGER, focus: null, mounts: null},
        ]);
        expect(await explorer.list({scheme: "board", path: ""})).toEqual({ok: true, value: {kind: "virtual", description: "测试用的会话", entries: [{name: "a", title: "甲", meta: {profile: "p"}, address: "board://a"}, {name: "b", address: "board://b"}]}});

        expect(await explorer.create({scheme: "board", path: "a/home/x.md", kind: "file"})).toMatchObject({ok: true});
        const read = await explorer.read({scheme: "board", path: "a/home/x.md"});
        if (!read.ok) throw new Error(read.code);
        expect(await explorer.write({scheme: "board", path: "a/home/x.md", text: "正文", baseline: read.value.baseline})).toMatchObject({ok: true});
        expect(await readFile(join(container, "a", "home", "x.md"), "utf8")).toBe("正文");
        // 不当成 user:// 的同名路径读写：用户资产根里没有它。
        expect(await lstat(join(root, "state", "user", "a")).catch(() => null)).toBeNull();
        expect(await explorer.list({scheme: "board", path: "a/home"})).toMatchObject({ok: true, value: {entries: [{name: "x.md", kind: "file"}]}});

        expect(await explorer.read({scheme: "nowhere", path: "a/x.md"})).toMatchObject({ok: false, code: "unknown-scheme"});
        expect(await explorer.read({scheme: "board", path: "a/../b"})).toMatchObject({ok: false, code: "invalid-address"});
        expect(await explorer.create({scheme: "refs", path: "a/x.md", kind: "file"})).toMatchObject({ok: false, code: "unsupported"});
        expect(await explorer.read({scheme: "board", path: "a/home/secret.md"})).toMatchObject({ok: false, code: "protected-path"});
    });

    test("取真实路径不建目录：没建过的挂载点为 not-found、目录仍不在；建过的给出真实路径", async () => {
        const {explorer, container} = await scene();
        expect(await explorer.realPath({scheme: "board", path: "c/home"})).toMatchObject({ok: false, code: "not-found"});
        expect(await lstat(join(container, "c")).catch(() => null)).toBeNull();
        expect(await explorer.create({scheme: "board", path: "c/home/x.md", kind: "file"})).toMatchObject({ok: true});
        expect(await explorer.realPath({scheme: "board", path: "c/home/x.md"})).toEqual({ok: true, value: {path: join(container, "c", "home", "x.md"), kind: "file"}});
    });

    test("在挂载点里找文件：名字开头的在前、路径里有的在后，子目录也找；受保护的与只收不看的目录里的不出现；虚拟根与没有的挂载点各有各的码", async () => {
        const {explorer, admin, container} = await scene();
        await mkdir(join(container, "a", "home", "草稿"), {recursive: true});
        await mkdir(join(container, "a", "home", "inbox"), {recursive: true});
        await writeFile(join(container, "a", "home", "plan.md"), "计划");
        await writeFile(join(container, "a", "home", "草稿", "old-plan.md"), "旧计划");
        await writeFile(join(container, "a", "home", "plan-notes"), "");
        await writeFile(join(container, "a", "home", "secret-plan.md"), "机密");
        await writeFile(join(container, "a", "home", "inbox", "plan-drop.md"), "投递");
        await writeFile(join(container, "a", "home", ".plan-hidden.md"), "隐藏");
        const found = await explorer.find({scheme: "board", path: "a/home", query: "plan"});
        expect(found).toEqual({ok: true, value: {truncated: false, items: [
            {path: "a/home/plan-notes", name: "plan-notes"},
            {path: "a/home/plan.md", name: "plan.md"},
            {path: "a/home/草稿/old-plan.md", name: "old-plan.md"},
        ]}});
        // 受保护的只对读得到的调用方出现。
        expect(await admin.find({scheme: "board", path: "a/home", query: "secret"})).toMatchObject({ok: true, value: {items: [{path: "a/home/secret-plan.md"}]}});
        expect(await explorer.find({scheme: "board", path: "a/home", query: "plan", limit: 1})).toMatchObject({ok: true, value: {truncated: true, items: [{path: "a/home/plan-notes"}]}});
        expect(await explorer.find({scheme: "board", path: "", query: "plan"})).toMatchObject({ok: false, code: "unsupported"});
        expect(await explorer.find({scheme: "board", path: "zzz", query: "plan"})).toMatchObject({ok: false, code: "not-found"});
        expect(await explorer.find({scheme: "nope", path: "a", query: "plan"})).toMatchObject({ok: false, code: "unknown-scheme"});

        // 只有路径里有的排在名字有的之后；路径只算起点以下的那一截，查起点自己的名字（挂载点、home）不命中起点下的每个文件。
        await writeFile(join(container, "a", "home", "草稿", "notes.md"), "笔记");
        await writeFile(join(container, "a", "home", "草稿记.md"), "");
        expect(await explorer.find({scheme: "board", path: "a/home", query: "草稿"})).toEqual({ok: true, value: {truncated: false, items: [
            {path: "a/home/草稿记.md", name: "草稿记.md"},
            {path: "a/home/草稿/notes.md", name: "notes.md"},
            {path: "a/home/草稿/old-plan.md", name: "old-plan.md"},
        ]}});
        expect(await explorer.find({scheme: "board", path: "a/home", query: "home"})).toEqual({ok: true, value: {truncated: false, items: []}});
        expect(await explorer.find({scheme: "board", path: "a", query: "a/h"})).toEqual({ok: true, value: {truncated: false, items: []}});

        // 起点本身读不了：交回与列它相同的失败（受保护、只收不看、是文件、不存在）。
        for (const path of ["a/home/secret-plan.md", "a/home/inbox", "a/home/plan.md", "a/home/nope"]) {
            const listed = await explorer.list({scheme: "board", path});
            expect(listed.ok).toBe(false);
            expect(await explorer.find({scheme: "board", path, query: "plan"})).toMatchObject({ok: false, code: (listed as {code: string}).code});
        }
    });
});

describe("文件操作", () => {
    test("改名、移动、复制、删除；挂载点本身与 home 不能改名、移动、删除，也不能被占名（经链接也不行）；复制的源按读判；指向受保护文件的链接能删；跨挂载点为 outside-root；没有写能力的方案不能复制进去", async () => {
        const created = await scene();
        const {explorer, container} = created;
        const home = join(container, "a", "home");
        await mkdir(join(home, "sub"), {recursive: true});
        await mkdir(join(container, "b", "home"), {recursive: true});
        await writeFile(join(home, "doc.md"), "稿");
        await writeFile(join(home, "secret.md"), "秘");
        await writeFile(join(container, "a", "secret-log.md"), "日志");
        await symlink("../secret-log.md", join(home, "log.md"));

        expect(await explorer.rename({scheme: "board", path: "a/home/doc.md", name: "notes.md"})).toEqual({ok: true, value: {}});
        expect(await readFile(join(home, "notes.md"), "utf8")).toBe("稿");
        const moved = await explorer.move({scheme: "board", operation: "m1", items: [{source: "a/home/notes.md", target: "a/home/sub/notes.md"}]});
        expect(moved.ok && moved.value.items).toEqual([{status: "done"}]);
        const copied = await explorer.copy({scheme: "board", operation: "c1", items: [{source: "a/home/sub/notes.md", target: "a/home/copy.md"}]});
        expect(copied.ok && copied.value.items).toEqual([{status: "done"}]);
        expect(await readFile(join(home, "copy.md"), "utf8")).toBe("稿");

        // 结构性保护：挂载点本身、home 本身。
        expect(await explorer.rename({scheme: "board", path: "a/home", name: "elsewhere"})).toMatchObject({ok: false, code: "permission-denied"});
        expect(await explorer.delete({scheme: "board", operation: "d1", items: [{path: "a/home"}]})).toMatchObject({ok: false, code: "permission-denied"});
        expect(await explorer.delete({scheme: "board", operation: "d2", items: [{path: "a"}]})).toMatchObject({ok: false, code: "permission-denied"});
        expect(await explorer.move({scheme: "board", operation: "m2", items: [{source: "a/home", target: "a/home2"}]})).toMatchObject({ok: false, code: "permission-denied"});
        await rm(join(container, "b", "home"), {recursive: true});
        expect(await explorer.rename({scheme: "board", path: "b/home-old", name: "home"})).toMatchObject({ok: false, code: "permission-denied"});
        expect((await lstat(home)).isDirectory()).toBe(true);
        // 不分大小写：不区分大小写的文件系统上 `HOME` 就是 `home`。这里（区分大小写）建一个真叫 `HOME` 的目录，照样挡住。
        await mkdir(join(container, "a", "HOME"));
        expect(await explorer.delete({scheme: "board", operation: "d3", items: [{path: "a/HOME"}]})).toMatchObject({ok: false, code: "permission-denied"});

        // 搬运的目标按新建判，不按源的操作：投递目录能放进去（读它会被拒）；从里面复制出来按读判，被拒。
        await mkdir(join(home, "inbox"));
        const dropped = await explorer.copy({scheme: "board", operation: "c5", items: [{source: "a/home/copy.md", target: "a/home/inbox/copy.md"}]});
        expect(dropped.ok && dropped.value.items).toEqual([{status: "done"}]);
        expect(await explorer.copy({scheme: "board", operation: "c6", items: [{source: "a/home/inbox/copy.md", target: "a/home/out.md"}]})).toMatchObject({ok: false, code: "protected-path"});

        // 复制的源按读判：受保护的文件复制不出来。
        expect(await explorer.copy({scheme: "board", operation: "c2", items: [{source: "a/home/secret.md", target: "a/home/leak.md"}]})).toMatchObject({ok: false, code: "protected-path"});
        expect(await lstat(join(home, "leak.md")).catch(() => null)).toBeNull();
        // 经链接也一样：源的授权跟随链接，按它指向的位置判。
        expect(await explorer.copy({scheme: "board", operation: "c3", items: [{source: "a/home/log.md", target: "a/home/leak.md"}]})).toMatchObject({ok: false, code: "protected-path"});
        expect(await lstat(join(home, "leak.md")).catch(() => null)).toBeNull();
        // 删除按目录项本身判：链接本身在 home 里，删得掉；它指向的文件还在。
        const removed = await explorer.delete({scheme: "board", operation: "d3", items: [{path: "a/home/log.md"}]});
        expect(removed.ok && removed.value.items).toEqual([{status: "done"}]);
        expect(await readFile(join(container, "a", "secret-log.md"), "utf8")).toBe("日志");
        // 授权回调拒绝的位置照样拒绝。
        await mkdir(join(home, "locked"));
        await writeFile(join(home, "locked", "x.md"), "锁");
        expect(await explorer.delete({scheme: "board", operation: "d4", items: [{path: "a/home/locked/x.md"}]})).toMatchObject({ok: false, code: "permission-denied"});

        expect(await explorer.move({scheme: "board", operation: "m3", items: [{source: "a/home/copy.md", target: "b/home/copy.md"}]})).toMatchObject({ok: false, code: "outside-root"});
        expect(await explorer.delete({scheme: "board", operation: "d5", items: []})).toEqual({ok: true, value: {items: [], manifests: []}});
        // 结构性保护也按真实目录项判：经指向挂载点根的链接，`home/up/home` 就是 home 本身。
        await symlink("..", join(home, "up"));
        expect(await explorer.delete({scheme: "board", operation: "d6", items: [{path: "a/home/up/home"}]})).toMatchObject({ok: false, code: "permission-denied"});
        expect(await explorer.rename({scheme: "board", path: "a/home/up/home", name: "gone"})).toMatchObject({ok: false, code: "permission-denied"});
        expect(await explorer.move({scheme: "board", operation: "m4", items: [{source: "a/home/copy.md", target: "a/home/up/home"}]})).toMatchObject({ok: false, code: "permission-denied"});
        expect((await lstat(home)).isDirectory()).toBe(true);
        // 没有写能力的方案：复制不能落文件。
        await mkdir(join(created.root, "refs", "x"), {recursive: true});
        await writeFile(join(created.root, "refs", "x", "a.md"), "源");
        expect(await explorer.copy({scheme: "lax", operation: "c4", items: [{source: "x/a.md", target: "x/b.md"}]})).toMatchObject({ok: false, code: "unsupported"});
        expect(await lstat(join(created.root, "refs", "x", "b.md")).catch(() => null)).toBeNull();
        const identified = await explorer.identify({scheme: "board", paths: ["a/home/copy.md", "a/home/secret.md", "a/home/none.md"]});
        expect(identified.ok && identified.value.items.map((item) => ("token" in item ? item.kind : item.code))).toEqual(["file", "protected-path", "not-found"]);
    });

    test("改名的源在入口与执行时都按 rename 判：注册方对同一路径放行改名、拒绝移动时，改名照常完成，移动被拒", async () => {
        const {explorer, container} = await scene();
        const home = join(container, "a", "home");
        await mkdir(home, {recursive: true});
        await writeFile(join(home, "pinned.md"), "钉住");

        expect(await explorer.rename({scheme: "board", path: "a/home/pinned.md", name: "pinned-2.md"})).toEqual({ok: true, value: {}});
        expect(await readFile(join(home, "pinned-2.md"), "utf8")).toBe("钉住");
        expect(await lstat(join(home, "pinned.md")).catch(() => null)).toBeNull();
        expect(await explorer.move({scheme: "board", operation: "m1", items: [{source: "a/home/pinned-2.md", target: "a/home/moved.md"}]})).toMatchObject({ok: false, code: "permission-denied"});
        expect(await readFile(join(home, "pinned-2.md"), "utf8")).toBe("钉住");
    });
});

describe("订阅", () => {
    test("只推 home 下的变化，路径带挂载点；自己的保存以写作者为来源、不另报外部变化；两个挂载点的订阅互不影响；受保护的路径只推给读得到的调用方", async () => {
        const created = await scene();
        const {world, explorer, admin, container} = created;
        expect(await explorer.create({scheme: "board", path: "a/home/own.md", kind: "file"})).toMatchObject({ok: true});
        await mkdir(join(container, "b", "home"), {recursive: true});
        const a = await watching(explorer, "a");
        const b = await watching(explorer, "b");
        const privileged = await watching(admin, "a");

        await writeFile(join(container, "a", "home", "ext.md"), "外");
        await appendFile(join(container, "a", "session.jsonl"), "{}\n");
        await writeFile(join(container, "a", "home", "secret.md"), "秘");
        await settle(world, "外部新建推到", () => events(a).some((event) => event.path === "a/home/ext.md" && event.source.kind === "external"));
        await settle(world, "受保护的文件推给读得到的调用方", () => events(privileged).some((event) => event.path === "a/home/secret.md"));

        const read = await explorer.read({scheme: "board", path: "a/home/own.md"});
        if (!read.ok) throw new Error(read.code);
        expect(await explorer.write({scheme: "board", path: "a/home/own.md", text: "改", baseline: read.value.baseline})).toMatchObject({ok: true});
        await waitUntil("自己的保存推到", () => events(a).some((event) => event.path === "a/home/own.md" && event.source.kind === "user" && event.source.plugin === "x.explorer"));

        await fence(created, "a", a);
        await fence(created, "b", b);
        expect(events(a).filter((event) => event.path === "a/home/own.md").map((event) => event.source.kind)).toEqual(["user"]);
        expect(events(a).some((event) => event.path.endsWith("session.jsonl") || event.path.includes("secret"))).toBe(false);
        expect(events(b).every((event) => event.path.startsWith("b/home/fence-"))).toBe(true);
        a.release();
        b.release();
        privileged.release();
    });

    test("挂载点与 home 还不在时订阅照样就绪；第一次经这里写入后推 resync，之后的外部变化照常推；home 被删掉再经这里重建后同样恢复", async () => {
        const created = await scene();
        const {world, explorer, container} = created;
        const c = await watching(explorer, "c");
        expect(await lstat(join(container, "c")).catch(() => null)).toBeNull();

        expect(await explorer.create({scheme: "board", path: "c/home/new.md", kind: "file"})).toMatchObject({ok: true});
        await waitUntil("建出目录后推 resync", () => kinds(c).includes("resync"));
        await writeFile(join(container, "c", "home", "ext.md"), "外");
        await settle(world, "之后的外部变化推到", () => events(c).some((event) => event.path === "c/home/ext.md"));

        const resyncs = kinds(c).filter((kind) => kind === "resync").length;
        await rm(join(container, "c", "home"), {recursive: true});
        await settle(world, "home 不在了：推 resync、订阅不结束", () => kinds(c).filter((kind) => kind === "resync").length > resyncs);
        expect(kinds(c)).not.toContain("ended");
        const waited = kinds(c).filter((kind) => kind === "resync").length;
        expect(await explorer.create({scheme: "board", path: "c/home/again.md", kind: "file"})).toMatchObject({ok: true});
        await waitUntil("重建后再推 resync", () => kinds(c).filter((kind) => kind === "resync").length > waited);
        await writeFile(join(container, "c", "home", "later.md"), "后");
        await settle(world, "重建后的外部变化推到", () => events(c).some((event) => event.path === "c/home/later.md"));
        c.release();
    });

    test("订阅期间挂载点不因空闲关闭；挂载点的目录被整个换掉时订阅以 root-gone 结束；方案撤回时订阅以 unknown-scheme 结束、撤回不被订阅卡住", async () => {
        const created = await scene();
        const {world, explorer, container} = created;
        await mkdir(join(container, "a", "home"), {recursive: true});
        await mkdir(join(container, "b", "home"), {recursive: true});
        const a = await watching(explorer, "a");
        world.clock.advance(IDLE_CLOSE_MS * 2);
        await writeFile(join(container, "a", "home", "late.md"), "晚");
        await settle(world, "空闲时长过去之后仍推得到", () => events(a).some((event) => event.path === "a/home/late.md"));

        // 目录被换掉，先由监视发现。
        await mkdir(join(container, "c", "home"), {recursive: true});
        const c = await watching(explorer, "c");
        await rm(join(container, "c"), {recursive: true});
        await mkdir(join(container, "c", "home"), {recursive: true});
        await settle(world, "目录被换掉：订阅结束", () => c.messages.find((message) => message.kind === "ended"));
        expect(c.messages.at(-1)).toEqual({kind: "ended", reason: "root-gone"});
        // 目录被换掉，先由请求发现（不推时钟，监视那一批还没处理）：请求重开挂载点，旧挂载点上的订阅同样结束。
        const b = await watching(explorer, "b");
        await rm(join(container, "b"), {recursive: true});
        await mkdir(join(container, "b", "home"), {recursive: true});
        expect(await explorer.list({scheme: "board", path: "b/home"})).toMatchObject({ok: true});
        await waitUntil("请求发现目录被换掉：订阅结束", () => b.messages.some((message) => message.kind === "ended"));
        expect(b.messages.at(-1)).toEqual({kind: "ended", reason: "root-gone"});

        const changed: string[] = [];
        const listened = await explorer.events.schemesChanged.subscribe({}, () => changed.push("schemes"));
        expect(listened.ok).toBe(true);
        const scope = world.hub.root.createChild("revoke board");
        // 另注册一个方案再撤回：撤回时它上面的订阅结束。
        await mkdir(join(created.root, "later", "x"), {recursive: true});
        const laterHooks: RootHooks = {notify: null, watched: 0, unwatched: 0};
        expect(world.hub.plugins.register(schemePlugin("nbook.test-later", "later", () => ({...boardSpec(join(created.root, "later"), laterHooks), mount: () => ({create: false})})), {scope})).toMatchObject({status: "accepted"});
        expect(await world.hub.plugins.activate({plugin: "nbook.test-later", entry: "server"})).toMatchObject({status: "activated"});
        await waitUntil("方案集合变了", () => changed.length > 0);
        const later: ChangesMessage[] = [];
        expect((await explorer.events.changes.subscribe({scheme: "later", mount: "x"}, (message) => later.push(message))).ok).toBe(true);
        await waitUntil("later 的订阅就绪", () => later.some((message) => message.kind === "ready"));
        const before = changed.length;
        await scope.close();
        await waitUntil("撤回时订阅结束", () => later.some((message) => message.kind === "ended"));
        expect(later.at(-1)).toEqual({kind: "ended", reason: "unknown-scheme"});
        expect(await explorer.read({scheme: "later", path: "x/a.md"})).toMatchObject({ok: false, code: "unknown-scheme"});
        await waitUntil("撤回也推方案集合变了", () => changed.length > before);
        a.release();
    });

    test("根：有人订阅时才调 watchRoot、退完才撤掉；注册方的通知合并后推 changed；第一次建出挂载点的目录也推 changed", async () => {
        const {world, explorer, hooks} = await scene();
        expect(hooks.watched).toBe(0);
        const first: RootsMessage[] = [];
        const second: RootsMessage[] = [];
        const one = await explorer.events.roots.subscribe({scheme: "board"}, (message) => first.push(message));
        const two = await explorer.events.roots.subscribe({scheme: "board"}, (message) => second.push(message));
        if (!one.ok || !two.ok) throw new Error("根订阅失败");
        await waitUntil("两个根订阅就绪", () => first.length > 0 && second.length > 0);
        expect(hooks.watched).toBe(1);

        hooks.notify?.();
        hooks.notify?.();
        hooks.notify?.();
        world.clock.advance(ROOT_BATCH_MS);
        await waitUntil("合并后推一次", () => first.filter((message) => message.kind === "changed").length === 1);
        expect(second.filter((message) => message.kind === "changed")).toHaveLength(1);

        expect(await explorer.create({scheme: "board", path: "c/home/x.md", kind: "file"})).toMatchObject({ok: true});
        world.clock.advance(ROOT_BATCH_MS);
        await waitUntil("建出挂载点后推 changed", () => first.filter((message) => message.kind === "changed").length === 2);

        one.value.release();
        // 往返一次当屏障：退订与之后的调用走同一条链路，按先后处理。
        await explorer.schemes({});
        expect(hooks.unwatched).toBe(0);
        two.value.release();
        await waitUntil("最后一个退订后撤掉", () => hooks.unwatched === 1);
    });
});

describe("字节地址", () => {
    test("按方案地址读字节：原始字节、类型、nosniff 与 sandbox，ETag 与 HEAD；别的网页来的请求 403；受保护、不存在、没建的挂载点与没有的方案都是 404", async () => {
        const {get, container} = await scene();
        await mkdir(join(container, "a", "home"), {recursive: true});
        await writeFile(join(container, "a", "home", "page.html"), "<script>1</script>");
        await writeFile(join(container, "a", "home", "secret.png"), "秘");
        const url = schemeRawUrlOf("board", "a/home/page.html");
        expect(url).toBe("/api/nbook.files/raw/scheme/board/a/home/page.html");
        const response = await get(url);
        expect([response.status, await response.text()]).toEqual([200, "<script>1</script>"]);
        expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
        expect(response.headers.get("x-content-type-options")).toBe("nosniff");
        expect(response.headers.get("content-security-policy")).toBe("sandbox");
        const etag = response.headers.get("etag");
        expect(etag).not.toBeNull();
        expect((await get(url, {"If-None-Match": etag as string})).status).toBe(304);
        const head = await get(url, {}, "HEAD");
        expect([head.status, head.headers.get("etag"), head.headers.get("content-length")]).toEqual([200, etag, "18"]);

        expect((await get(url, {"Sec-Fetch-Site": "cross-site"})).status).toBe(403);
        expect((await get(url, {"Sec-Fetch-Site": "same-origin"})).status).toBe(200);
        for (const missing of [schemeRawUrlOf("board", "a/home/secret.png"), schemeRawUrlOf("board", "a/home/none.png"), schemeRawUrlOf("board", "c/home/x.png"), schemeRawUrlOf("nowhere", "a/x.png")]) {
            expect([missing, (await get(missing)).status]).toEqual([missing, 404]);
        }
        expect(await lstat(join(container, "c")).catch(() => null)).toBeNull();
        expect((await get(url, {}, "PUT")).status).toBe(404);
    });

    test.skipIf(process.platform === "win32")("路径按段解码：编码过的合法名字照读；解码后不合法的（含反斜杠）不读，即使磁盘上真有这样名字的文件", async () => {
        const {get, container} = await scene();
        await mkdir(join(container, "a", "home"), {recursive: true});
        await writeFile(join(container, "a", "home", "空 格.txt"), "合法");
        // Linux 允许文件名里有反斜杠；Files 的路径规则不允许，字节地址也不能读到它（URL 层不会把 `%5C` 归一化掉）。
        await writeFile(join(container, "a", "home", "x\\y.txt"), "不该读到");
        const legal = await get(schemeRawUrlOf("board", "a/home/空 格.txt"));
        expect([legal.status, await legal.text()]).toEqual([200, "合法"]);
        expect((await get("/api/nbook.files/raw/scheme/board/a/home/x%5Cy.txt")).status).toBe(404);
    });

    test("挂载点的目录被整个换掉后，字节地址自己就摘下旧根重开、读到新目录里的内容", async () => {
        const {get, container} = await scene();
        await mkdir(join(container, "a", "home"), {recursive: true});
        await writeFile(join(container, "a", "home", "p.txt"), "旧内容");
        const url = schemeRawUrlOf("board", "a/home/p.txt");
        expect(await (await get(url)).text()).toBe("旧内容");
        await rename(join(container, "a"), join(container, "a-old"));
        await mkdir(join(container, "a", "home"), {recursive: true});
        await writeFile(join(container, "a", "home", "p.txt"), "新内容");
        const replaced = await get(url);
        expect([replaced.status, await replaced.text()]).toEqual([200, "新内容"]);
    });
});

describe("订阅的放手", () => {
    /** 等这个挂载点按空闲关闭：边推时钟边等诊断。借用或监视没还时永远等不到。 */
    function closedAfterIdle(created: Scene, mount: string): Promise<unknown> {
        const closed = () => created.world.diagnostics("hub").query({}).records.filter((record) => record.event === "files.mount.idle-closed" && (record.data as {mount?: string}).mount === mount).length;
        const before = closed();
        return waitUntil(`${mount} 空闲关闭`, () => {
            created.world.clock.advance(IDLE_CLOSE_MS);
            return closed() > before;
        }, {timeoutMs: 5_000});
    }

    test("退订之后挂载点按空闲关闭：就绪后退订、建立途中就退订、两次写入交错叫醒后退订都一样", async () => {
        const created = await scene();
        const {explorer, container} = created;
        await mkdir(join(container, "a", "home"), {recursive: true});
        const a = await watching(explorer, "a");
        a.release();
        await closedAfterIdle(created, "a");

        await mkdir(join(container, "b", "home"), {recursive: true});
        const early = await explorer.events.changes.subscribe({scheme: "board", mount: "b"}, () => undefined);
        if (!early.ok) throw new Error(early.code);
        early.value.release();
        await closedAfterIdle(created, "b");

        const c = await watching(explorer, "c");
        await Promise.all([1, 2, 3].map((n) => explorer.create({scheme: "board", path: `c/home/${String(n)}.md`, kind: "file"})));
        await waitUntil("叫醒后推 resync", () => kinds(c).includes("resync"));
        c.release();
        await closedAfterIdle(created, "c");
    });

    test("取声明的空档里退订、两次叫醒交错：不留下订阅方，也不开第二次监视", async () => {
        const created = await scene();
        const {explorer, container, hooks} = created;
        await mkdir(join(container, "b", "home"), {recursive: true});
        hooks.deferred = true;
        const early = await explorer.events.changes.subscribe({scheme: "board", mount: "b"}, () => undefined);
        if (!early.ok) throw new Error(early.code);
        await waitUntil("订阅在取声明", () => (hooks.pending ?? []).length > 0);
        early.value.release();
        await explorer.schemes({});
        pump(hooks);
        hooks.deferred = false;
        // 退订之后没人再借 b：它是被一次请求打开的，请求结算后按空闲关闭。
        expect(await explorer.list({scheme: "board", path: "b/home"})).toMatchObject({ok: true});
        await closedAfterIdle(created, "b");

        const c = await watching(explorer, "c");
        hooks.deferred = true;
        const writes = Promise.all([1, 2].map((n) => explorer.create({scheme: "board", path: `c/home/${String(n)}.md`, kind: "file"})));
        // 每轮只放行一个：第一次叫醒开好监视之后，第二次（若有）才取到声明。
        let settled = false;
        void writes.then(() => (settled = true));
        await waitUntil("两次写入与叫醒都走完、推了 resync", () => {
            hooks.pending?.shift()?.();
            return settled && kinds(c).includes("resync") && (hooks.pending ?? []).length === 0;
        });
        hooks.deferred = false;
        // 屏障：外部写一个文件，等它的事件到。之后只该有一次叫醒开出的监视（一次 resync）；第二次激活会再推一次、并丢下前一份借用。
        await fence(created, "c", c);
        expect(kinds(c).filter((kind) => kind === "resync")).toHaveLength(1);
        c.release();
        await closedAfterIdle(created, "c");
    });

    test("注册方的挂载声明或根监视出错：订阅以 io-failed 结束、不推 ready，下一个订阅方照样得到结束", async () => {
        const {explorer} = await scene();
        for (const label of ["第一个", "第二个"]) {
            const roots: RootsMessage[] = [];
            const changes: ChangesMessage[] = [];
            const ends: string[] = [];
            const rooted = await explorer.events.roots.subscribe({scheme: "broken"}, (message) => roots.push(message));
            const mounted = await explorer.events.changes.subscribe({scheme: "broken", mount: "x"}, (message) => changes.push(message), {onEnd: (reason) => ends.push(reason)});
            if (!rooted.ok || !mounted.ok) throw new Error("订阅被拒");
            await waitUntil(`${label}两种订阅都结束`, () => roots.length > 0 && changes.length > 0);
            expect(roots).toEqual([{kind: "ended", reason: "io-failed"}]);
            expect(changes).toEqual([{kind: "ended", reason: "io-failed"}]);
            expect(ends).not.toContain("provider-error");
            rooted.value.release();
            mounted.value.release();
        }
    });

    test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("监视目录在、却查不了（权限）时订阅以 io-failed 结束、不推 ready，后来的订阅方同样，不留着借用", async () => {
        const created = await scene();
        const {explorer, container} = created;
        await mkdir(join(container, "a", "home"), {recursive: true});
        await chmod(join(container, "a"), 0o600);
        try {
            for (const label of ["第一个", "第二个"]) {
                const messages: ChangesMessage[] = [];
                const subscribed = await explorer.events.changes.subscribe({scheme: "board", mount: "a"}, (message) => messages.push(message));
                if (!subscribed.ok) throw new Error(`订阅失败：${subscribed.code}`);
                await waitUntil(`${label}订阅结束`, () => messages.length > 0);
                expect(messages).toEqual([{kind: "ended", reason: "io-failed"}]);
                subscribed.value.release();
            }
        } finally {
            await chmod(join(container, "a"), 0o700);
        }
        await closedAfterIdle(created, "a");
    });
});
