/**
 * 改动记账与撤回在真实拓扑里（docs/specs/workspace/history.md 验收 1、2、3、5；输出 1、4–12）：服务端实例、项目管理器与项目
 * 子进程是真实的，子进程跑产品插件（含 `nbook.files` 与 `nbook.history` 的项目入口）。测试插件以 `nbook.agent` 的身份经产品的
 * 资源视图（`sessionResources(...).call(ctx)`，与内置工具同一条路）写 `projects://`；窗口是本进程里的浏览器内核实例，经远程
 * 服务 `nbook.history/project` 列出与撤回。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {tryLock} from "@notnotype/nb-flock";
import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import type {ToolSessionContext} from "@notnotype/nb-harness/kernel/contracts";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import {createLinkPair} from "@notnotype/nb-runtime/remote/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {ProjectNameTable} from "nbook/plugins/agent/backend/project-names";
import {sessionResources} from "nbook/plugins/agent/backend/resources";
import type {OwnerRoots} from "nbook/plugins/agent/shared/owner-roots";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {killSpawnedProjects, projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {projectsKey, windowProjectKey} from "nbook/shared/projects";
import type {ProjectsService} from "nbook/shared/projects";

import {historyProjectContract} from "./shared/contracts";
import type {Changes, ChangeSelector, HistoryStatus, RevertResult} from "./shared/contracts";

type Remote = ActivationContext["remote"];

let tmp = "";
const harnesses: ProjectHarness[] = [];
const windows: Array<() => Promise<void>> = [];
const NO_OWNER_ROOTS: OwnerRoots = new Map();
const silent = {error: () => undefined};

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-history", "project");
});
afterEach(async () => {
    try {
        for (const close of windows.splice(0)) await close();
        for (const harness of harnesses.splice(0)) expect(await harness.parent.stop()).toMatchObject({status: "closed"});
    } finally {
        killSpawnedProjects();
    }
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

interface Scene {
    readonly book: string;
    /** 以会话 `session` 的一次工具调用 `invocation` 写：同一次调用里的写入成一组。 */
    agent(session: string, invocation: string): ReturnType<ReturnType<typeof sessionResources>["call"]>;
    /** 以写作管线（`nbook.writing`）或其它系统插件的分组写入写作品文件。 */
    systemGroupWrite(plugin: "nbook.writing" | "nbook.other", path: string, content: string, title: string): Promise<void>;
    status(): Promise<HistoryStatus>;
    changes(selector: ChangeSelector): Promise<Changes>;
    latest(path: string): Promise<Changes>;
    revert(entries: number[]): Promise<RevertResult | {readonly code: string}>;
    text(path: string): Promise<string | null>;
}

async function scene(options: {readonly prepare?: (book: string) => Promise<void>} = {}): Promise<Scene> {
    const held: {
        files: WorkspaceFiles | null;
        writingFiles: WorkspaceFiles | null;
        otherFiles: WorkspaceFiles | null;
        projects: ProjectsService | null;
    } = {files: null, writingFiles: null, otherFiles: null, projects: null};
    const consumer: PluginDefinition = {id: "nbook.agent", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: workspaceFilesKey}, {key: projectsKey}],
        activate: (context) => {
            held.files = context.services.require(workspaceFilesKey);
            held.projects = context.services.require(projectsKey);
            return {};
        },
    })]};
    const writingConsumer: PluginDefinition = {id: "nbook.writing", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: workspaceFilesKey}],
        activate: (context) => {
            held.writingFiles = context.services.require(workspaceFilesKey);
            return {};
        },
    })]};
    const otherConsumer: PluginDefinition = {id: "nbook.other", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: workspaceFilesKey}],
        activate: (context) => {
            held.otherFiles = context.services.require(workspaceFilesKey);
            return {};
        },
    })]};
    const h = await projectHarness(tmp, {
        prepare: async ({root}) => options.prepare?.(join(root, "Book")),
        plugins: [
            createDiagnosticsPlugin({location: "server", store: createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
            definitionAt("server", filesDescriptor, filesBackendPlugin),
            consumer,
            writingConsumer,
            otherConsumer,
        ],
    });
    harnesses.push(h);
    const files = held.files as WorkspaceFiles | null;
    if (files === null || held.writingFiles === null || held.otherFiles === null || held.projects === null) throw new Error("测试插件没有激活");
    const writingFiles = held.writingFiles as WorkspaceFiles;
    const otherFiles = held.otherFiles as WorkspaceFiles;
    const names = new ProjectNameTable(held.projects, () => undefined);
    await names.refresh();
    const book = join(h.root, "Book");
    // 第一次写会拉起项目子进程；窗口要等子进程在，才能绑定这本书。
    expect(await files.write(`projects://${h.project.id}/.keep`, "", {expect: "any"})).toMatchObject({ok: true});
    const remote = await windowOf(h);
    const client = remote.use(historyProjectContract);
    return {
        book,
        agent: (session, invocation) => sessionResources(files, {sessionId: session, profile: "p", project: h.project.id} as ToolSessionContext, "nbook.agent.edit", NO_OWNER_ROOTS, names).call({invocation, signal: new AbortController().signal}),
        systemGroupWrite: async (plugin, path, content, title) => {
            const target = plugin === "nbook.writing" ? writingFiles : otherFiles;
            const addr = `projects://${h.project.id}/${path}`;
            const read = await target.read(addr);
            await target.group({title}, async (scoped) => {
                expect(await scoped.write(addr, content, {expect: read.ok ? read.value.baseline : "absent"})).toMatchObject({ok: true});
            });
        },
        status: async () => {
            const result = await client.status({});
            if (!result.ok) throw new Error(`status 失败：${result.code}`);
            return result.value;
        },
        changes: async (selector) => {
            const result = await client.changes({selector});
            if (!result.ok) throw new Error(`changes 失败：${result.code}`);
            return result.value;
        },
        latest: async (path) => {
            const result = await client.latest({path});
            if (!result.ok) throw new Error(`latest 失败：${result.code}`);
            return result.value;
        },
        revert: async (entries) => {
            const result = await client.revert({entries});
            return result.ok ? result.value : {code: result.code};
        },
        text: (path) => readFile(join(book, path), "utf8").catch(() => null),
    };
}

/** 绑定 `book` 的窗口：浏览器内核实例，装一个声明了 `nbook.history/project` 的测试插件，交出它的远程入口。 */
async function windowOf(h: ProjectHarness): Promise<Remote> {
    const id = `w${String(windows.length + 1)}`;
    const node = createRemoteNode({instance: {id, kind: "browser", role: "client", project: null, client: `client-${id}`}, bind: {project: "book"}});
    const pair = createLinkPair();
    h.router.accept(pair.right);
    expect(await node.connect(pair.left)).toEqual({ok: true});
    const binding = node.binding!;
    const held: {remote: Remote | null} = {remote: null};
    const app = createApplication(
        {identity: {location: "browser", instanceId: id, client: `client-${id}`}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {
            capabilities: [{id: "window.project", key: windowProjectKey, create: () => ({project: {id: binding.id, name: binding.name, generation: binding.generation}})}],
            plugins: [
                createDiagnosticsPlugin({location: "browser", store: createDiagnosticsStore({identity: {location: "browser", instanceId: id}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
                {id: "x.history-caller", entries: [defineEntry({id: "main", location: "browser", activationEvents: ["onStartup"], remoteDelegates: [historyProjectContract], activate: (context) => {
                    held.remote = context.remote;
                    return {};
                }})]},
            ],
            gates: [],
            remote: node,
        },
    );
    expect(await app.startup).toMatchObject({status: "available", failures: []});
    windows.push(async () => {
        await app.stop();
        pair.left.close();
    });
    return held.remote!;
}

const ids = (changes: Changes): number[] => changes.groups.flatMap((group) => group.entries.map((entry) => entry.id));

describe("Spec workspace.history 撤回 AI 的一轮改动", () => {
    it("验收 1：一次调用改两个文件，按会话与调用撤回后字节等于改前；再撤回为 nothing；撤回那组撤回即重做", async () => {
        const s = await scene({prepare: async (book) => {
            await writeFile(join(book, "一.md"), "甲\n乙\n");
            await writeFile(join(book, "二.md"), "丙\r\n丁\r\n");
        }});
        const call = s.agent("s1", "inv-1");
        // 同一个 invocation 的两次写：同一组。
        const one = await call.read("project://一.md");
        const two = await call.read("project://二.md");
        if (!one.ok || !two.ok) throw new Error("读不到");
        expect(await call.write("project://一.md", "甲\n乙，AI 改\n", {expect: one.value.baseline})).toMatchObject({ok: true});
        expect(await call.write("project://二.md", "丙\r\n丁，AI 改\r\n", {expect: two.value.baseline})).toMatchObject({ok: true});
        // 别的调用的改动不在这一轮里。
        expect(await s.agent("s1", "inv-2").write("project://三.md", "AI 新写\n", {expect: "absent"})).toMatchObject({ok: true});

        const turn = await s.changes({session: "s1", entries: ["inv-1"]});
        expect(await s.status()).toEqual({available: true});
        expect(turn.available).toBe(true);
        expect(turn.groups).toHaveLength(1);
        expect(turn.groups[0]!.source).toEqual({kind: "agent", session: "s1", entry: "inv-1"});
        expect(turn.groups[0]!.entries.map((entry) => [entry.path, entry.op])).toEqual([["一.md", "edited"], ["二.md", "edited"]]);

        const undone = await s.revert(ids(turn));
        expect(undone).toMatchObject({status: "reverted", files: [{path: "一.md", result: "reverted"}, {path: "二.md", result: "reverted"}]});
        expect(await s.text("一.md")).toBe("甲\n乙\n");
        expect(await s.text("二.md")).toBe("丙\r\n丁\r\n");
        expect(await s.text("三.md")).toBe("AI 新写\n");
        expect((await s.changes({session: "s1", entries: ["inv-1"]})).groups[0]!.reverted).toBe(true);
        expect(await s.revert(ids(turn))).toEqual({status: "nothing", files: []});

        // 撤回自成一组，来源是带还原标记的用户；撤回它就是重做。
        const group = "group" in undone ? undone.group! : "";
        const redo = await s.changes({groups: [group]});
        expect(redo.groups[0]!.source).toEqual({kind: "user", restore: true});
        expect(await s.revert(ids(redo))).toMatchObject({status: "reverted"});
        expect(await s.text("一.md")).toBe("甲\n乙，AI 改\n");
        expect((await s.changes({session: "s1", entries: ["inv-1"]})).groups[0]!.reverted).toBe(false);
    });

    it("验收 2：作者之后改了远处的段，撤回保留它；改了相邻段时整组 blocked、两个文件都不动", async () => {
        const original = "第一段\n第二段\n第三段\n第四段\n第五段\n";
        const s = await scene({prepare: async (book) => {
            await writeFile(join(book, "章.md"), original);
            await writeFile(join(book, "另.md"), original);
        }});
        const call = s.agent("s1", "inv-1");
        for (const path of ["章.md", "另.md"]) {
            const read = await call.read(`project://${path}`);
            if (!read.ok) throw new Error("读不到");
            expect(await call.write(`project://${path}`, original.replace("第二段", "第二段，AI 改"), {expect: read.value.baseline})).toMatchObject({ok: true});
        }
        // 作者（经文件外的编辑器）改了：“章”改远处，“另”改相邻段。
        await writeFile(join(s.book, "章.md"), original.replace("第二段", "第二段，AI 改").replace("第五段", "第五段，作者"));
        await writeFile(join(s.book, "另.md"), original.replace("第二段", "第二段，AI 改").replace("第三段", "第三段，作者"));
        const turn = await s.changes({session: "s1", entries: ["inv-1"]});
        expect(await s.revert(ids(turn))).toEqual({status: "blocked", files: [{path: "另.md", result: "conflict"}]});
        expect(await s.text("章.md")).toBe(original.replace("第二段", "第二段，AI 改").replace("第五段", "第五段，作者"));

        // 作者把相邻段改回去之后，这一轮能撤，远处的修改保留。
        await writeFile(join(s.book, "另.md"), original.replace("第二段", "第二段，AI 改"));
        expect(await s.revert(ids(turn))).toMatchObject({status: "reverted"});
        expect(await s.text("章.md")).toBe(original.replace("第五段", "第五段，作者"));
        expect(await s.text("另.md")).toBe(original);
    });

    it("验收 3：AI 新建的文件撤回即删除；新建后作者写了字、AI 又改一处，撤回为 conflict、文件还在", async () => {
        const s = await scene();
        expect(await s.agent("s1", "inv-1").write("project://新章.md", "AI 写的\n", {expect: "absent", createParents: true})).toMatchObject({ok: true});
        expect(await s.revert(ids(await s.changes({session: "s1", entries: ["inv-1"]})))).toMatchObject({status: "reverted", files: [{path: "新章.md", result: "deleted"}]});
        expect(await s.text("新章.md")).toBeNull();

        expect(await s.agent("s1", "inv-2").write("project://又一章.md", "AI 写的\n", {expect: "absent"})).toMatchObject({ok: true});
        await writeFile(join(s.book, "又一章.md"), "AI 写的\n作者写的\n");
        const fix = s.agent("s1", "inv-3");
        const read = await fix.read("project://又一章.md");
        if (!read.ok) throw new Error("读不到");
        expect(await fix.write("project://又一章.md", "AI 写的。\n作者写的\n", {expect: read.value.baseline})).toMatchObject({ok: true});
        const both = await s.changes({session: "s1", entries: ["inv-2", "inv-3"]});
        expect(await s.revert(ids(both))).toEqual({status: "blocked", files: [{path: "又一章.md", result: "conflict"}]});
        expect(await s.text("又一章.md")).toBe("AI 写的。\n作者写的\n");
    });

    it("验收 5：账本锁被别的进程持有时 available 为 false、撤回为 history-unavailable，AI 的写入照常落盘", async () => {
        let lock: ReturnType<typeof tryLock> = null;
        try {
            const s = await scene({prepare: async (book) => {
                await mkdir(join(book, ".nbook"), {recursive: true});
                lock = tryLock(join(book, ".nbook", "history.lock"));
            }});
            expect(lock).not.toBeNull();
            expect(await s.agent("s1", "inv-1").write("project://a.md", "写了\n", {expect: "absent"})).toMatchObject({ok: true});
            expect(await s.text("a.md")).toBe("写了\n");
            expect(await s.status()).toEqual({available: false, reason: "locked"});
            expect(await s.changes({session: "s1"})).toEqual({available: false, groups: []});
            expect(await s.latest("a.md")).toEqual({available: false, groups: []});
            expect(await s.revert([1])).toEqual({code: "history-unavailable"});
        } finally {
            (lock as ReturnType<typeof tryLock>)?.release();
        }
    });

    it("这份文件最近一次 AI 改动：带这一轮的别的文件；新建、作者与撤回自己的写入不算；撤回后是更早的一轮，重做后又是它", async () => {
        const s = await scene({prepare: (book) => writeFile(join(book, "二.md"), "丙\n")});
        const edit = async (invocation: string, texts: Record<string, string>): Promise<void> => {
            const call = s.agent("s1", invocation);
            for (const [path, text] of Object.entries(texts)) {
                const read = await call.read(`project://${path}`);
                expect(await call.write(`project://${path}`, text, {expect: read.ok ? read.value.baseline : "absent"})).toMatchObject({ok: true});
            }
        };
        const latest = async (path: string): Promise<ReadonlyArray<string>> => (await s.latest(path)).groups.map((group) => (group.source.kind === "agent" ? group.source.entry! : group.source.kind));
        await edit("inv-0", {"一.md": "甲\n乙\n丙\n丁\n"});
        expect(await latest("一.md")).toEqual([]);
        await edit("inv-1", {"一.md": "甲，改\n乙\n丙\n丁\n"});
        expect(await latest("一.md")).toEqual(["inv-1"]);
        await edit("inv-3", {"一.md": "甲，改\n乙\n丙\n丁，改\n", "二.md": "丙，改\n"});
        const found = await s.latest("一.md");
        expect(found.groups.map((group) => group.entries.map((entry) => entry.path))).toEqual([["一.md", "二.md"]]);

        const undone = await s.revert(ids(found));
        expect(await latest("一.md")).toEqual(["inv-1"]);
        expect(await latest("二.md")).toEqual([]);
        await s.revert(ids(await s.changes({groups: ["group" in undone ? undone.group! : ""]})));
        expect(await latest("一.md")).toEqual(["inv-3"]);
    });

    it("撤回不存在的条目：not-found，什么都不写", async () => {
        const s = await scene();
        expect(await s.revert([9999])).toEqual({code: "not-found"});
    });

    it("输出 16：nbook.writing 的分组修改被 latest 认领并可整组撤回，其它系统插件写入不误认领", async () => {
        const s = await scene({prepare: (book) => writeFile(join(book, "章一.md"), "第一段。\n第二段。\n")});
        await s.systemGroupWrite("nbook.other", "章一.md", "第一段。\n其它系统整理。\n", "系统整理");
        expect((await s.latest("章一.md")).groups).toEqual([]);

        await s.systemGroupWrite("nbook.writing", "章一.md", "第一段。\n写作管线精修落稿。\n", "写作管线定稿 v1");
        const found = await s.latest("章一.md");
        expect(found.groups).toHaveLength(1);
        expect(found.groups[0]!.source).toEqual({kind: "system", plugin: "nbook.writing"});
        expect(found.groups[0]!.title).toBe("写作管线定稿 v1");

        const reverted = await s.revert(ids(found));
        expect(reverted).toMatchObject({status: "reverted", files: [{path: "章一.md", result: "reverted"}]});
        expect(await s.text("章一.md")).toBe("第一段。\n其它系统整理。\n");
        expect((await s.latest("章一.md")).groups).toEqual([]);
    });
});
