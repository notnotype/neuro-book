/**
 * 外部 Agent 经 `nbook.agent/external` 调设定工具（w00035 t01 plan/external.md）：真实项目子进程与世界服务，真实的 `nbook.agent` 与
 * `nbook.canon`，命令行位置（`tui`）的客户端经进程内链路连服务端。工具层的落点与失败文字见 `agent-books.test.ts` 与
 * `agent-books-session.test.ts`；这里只测经过外部会话才有的部分：会话绑作品、写入者是外部会话、同一调用号重发不重复写入、
 * canon 对象方法与剧情方法的对外开放（docs/specs/canon/agent-tools.md 输出 33）。
 *
 * 装配照 `agent-books-session.test.ts`，场地里有两部作品（短名 `book` 与 `other`）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import {createLinkPair} from "@notnotype/nb-runtime/remote/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {agentBackendPlugin} from "nbook/plugins/agent/backend/plugin";
import {descriptor as agentDescriptor} from "nbook/plugins/agent/plugin";
import {agentKey, EXTERNAL_PROFILE} from "nbook/plugins/agent/shared/contracts";
import type {AgentService} from "nbook/plugins/agent/shared/contracts";
import {agentExternalContract} from "nbook/plugins/agent/shared/external";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {modelsBackendPlugin} from "nbook/plugins/models/backend/plugin";
import {descriptor as modelsDescriptor} from "nbook/plugins/models/plugin";
import {networkBackendPlugin} from "nbook/plugins/network/backend/plugin";
import {descriptor as networkDescriptor} from "nbook/plugins/network/plugin";
import {plotServerPlugin} from "nbook/plugins/plot/backend/server";
import {descriptor as plotDescriptor} from "nbook/plugins/plot/plugin";
import {settingsBackendPlugin} from "nbook/plugins/settings/backend/plugin";
import {descriptor as settingsDescriptor} from "nbook/plugins/settings/plugin";
import {createProjectRegistry} from "nbook/server/projects/registry";
import {killSpawnedProjects, projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {startupEnvKey} from "nbook/shared/host";

import type {CanonClient} from "./shared/contracts";

import {canonServerPlugin} from "./backend/agent-tools";
import {descriptor as canonDescriptor} from "./plugin";
import {windowOf} from "./testing/harness";
import type {TestWindow} from "./testing/harness";

let root = "";
const harnesses: ProjectHarness[] = [];
const windows: TestWindow[] = [];
const closers: Array<() => void> = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-canon", "agent-external");
});
afterEach(async () => {
    try {
        for (const close of closers.splice(0)) close();
        for (const window of windows.splice(0)) await window.close();
        for (const harness of harnesses.splice(0)) await harness.parent.stop();
    } finally {
        killSpawnedProjects();
    }
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const BINDER = `<binder><chapter id="1"/><chapter id="2"/></binder>`;
let counter = 0;
let callNumber = 0;
const callId = () => `call-${String((callNumber += 1)).padStart(6, "0")}`;

function ok<T>(result: {readonly ok: boolean; readonly value?: T; readonly code?: string}): T {
    if (!result.ok) throw new Error(`remote call failed: ${JSON.stringify(result)}`);
    return result.value as T;
}

/** 真实项目子进程上的 `nbook.agent` 与 `nbook.canon`；`book` 是场地自带的作品，`other` 在启动前登记。 */
async function world() {
    let agent: AgentService | null = null;
    const take: PluginDefinition = {id: "test.external-books", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: agentKey}],
        activate: (context) => {
            agent = context.services.require(agentKey);
            return {};
        },
    })]};
    const silent = {error: () => undefined};
    const other = {id: "", name: ""};
    counter += 1;
    const h = await projectHarness(join(root, `w${String(counter)}`), {
        plugins: [
            createDiagnosticsPlugin({location: "server", store: createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
            definitionAt("server", settingsDescriptor, settingsBackendPlugin),
            definitionAt("server", filesDescriptor, filesBackendPlugin),
            definitionAt("server", networkDescriptor, networkBackendPlugin),
            definitionAt("server", modelsDescriptor, modelsBackendPlugin),
            definitionAt("server", agentDescriptor, agentBackendPlugin),
            definitionAt("server", canonDescriptor, canonServerPlugin),
            definitionAt("server", plotDescriptor, plotServerPlugin),
            take,
        ],
        capabilities: [{id: "host.startup-env", key: startupEnvKey, create: () => ({env: {NBOOK_MODELS_CATALOG_URL: ""}})}],
        prepare: async ({root: caseRoot, stateRoot, home, project}) => {
            for (const dir of [project.path, join(caseRoot, "Other")]) {
                await mkdir(join(dir, "manuscripts.binder"), {recursive: true});
                await writeFile(join(dir, "manuscripts.binder", "binder.xml"), BINDER);
            }
            const registered = await createProjectRegistry({stateRoot, cwd: caseRoot, home}).register("Other");
            if (!registered.ok) throw new Error(registered.detail);
            other.id = registered.project.id;
            other.name = registered.project.name;
            await mkdir(stateRoot, {recursive: true});
            await writeFile(join(stateRoot, "settings.json"), JSON.stringify({"nbook.network/catalogAutoUpdate": false, "nbook.agent/externalApprovalMode": "allow-writes"}));
        },
    });
    harnesses.push(h);
    if (agent === null) throw new Error("the test plugin did not activate");
    const authorOf = async (reference: string): Promise<TestWindow> => {
        const window = await windowOf(h, `browser-${String(windows.length + 1)}`, `profile-${String(windows.length + 1)}`, [], reference);
        windows.push(window);
        return window;
    };
    let clients = 0;
    /** 命令行那样的客户端：位置 `tui`，不绑定作品，经进程内链路连服务端。 */
    const tui = async () => {
        clients += 1;
        const node = createRemoteNode({instance: {id: `tui-${String(clients)}`, kind: "tui", role: "client", project: null, client: `cli-${String(clients)}`}, bind: null});
        const pair = createLinkPair();
        h.router.accept(pair.right);
        expect(await node.connect(pair.left)).toEqual({ok: true});
        let captured: ActivationContext | null = null;
        const page: PluginDefinition = {id: `test.external-cli-${String(clients)}`, entries: [defineEntry({id: "tui", location: "tui", activationEvents: ["onStartup"], activate: (context) => {
            captured = context;
            return {};
        }})]};
        const app = createApplication(
            {identity: {location: "tui", instanceId: `tui-${String(clients)}`, client: `cli-${String(clients)}`}, stopSignal: new AbortController().signal, emergency: () => undefined},
            {capabilities: [], plugins: [page], gates: [], remote: node},
        );
        expect(await app.startup).toMatchObject({status: "available", failures: []});
        closers.push(() => {
            void app.stop();
            pair.left.close();
        });
        if (captured === null) throw new Error("the test client did not activate");
        return (captured as ActivationContext).remote.use(agentExternalContract);
    };
    return {h, agent: agent as AgentService, book: {id: h.project.id, name: h.project.name}, other, authorOf, tui};
}

/** 这本书的改动记录里 Agent 写的修订：标题与写入的会话。 */
async function agentRevisions(window: {readonly canon: CanonClient}): Promise<Array<{title: string; session: string}>> {
    const read = await window.canon.call("revisions", {});
    if (!read.ok) throw new Error(JSON.stringify(read.failure));
    return read.value.items.flatMap((item) => (item.by.kind === "agent" ? [{title: item.title, session: item.by.session}] : []));
}

const person = (name: string, extra: Readonly<Record<string, unknown>> = {}) => ({title: `建${name}`, edits: [{op: "create", name, kind: "人物"}], ...extra});

describe("外部会话绑作品", () => {
    test("按短名开会话：作品信息来自登记表，会话头记着作品 id；已有句柄时客户端再传的作品不改变归属", async () => {
        const {agent, book, other, tui} = await world();
        const external = await tui();
        const opened = ok(await external.open({client: {name: "claude-code"}, cwd: null, project: book.name, session: null}));
        expect(opened).toMatchObject({created: true, project: {id: book.id, name: book.name}});
        const header = await agent.header(opened.session);
        expect(header).toMatchObject({ok: true, value: {profile: EXTERNAL_PROFILE, project: book.id}});
        const again = ok(await external.open({client: {name: "claude-code"}, cwd: null, project: other.name, session: opened.session}));
        expect(again).toMatchObject({session: opened.session, project: {id: book.id}});
        const reopened = ok(await external.open({client: {name: "claude-code"}, cwd: null, project: book.name, session: null}));
        expect(reopened).toMatchObject({session: opened.session, created: false});
    }, 90_000);

    test("同一个作品、不同客户端各有各的会话；不同作品各有各的会话", async () => {
        const {book, other, tui} = await world();
        const external = await tui();
        const open = async (client: string, project: string) => ok(await external.open({client: {name: client}, cwd: null, project, session: null})).session;
        const ids = new Set([await open("claude-code", book.name), await open("codex", book.name), await open("claude-code", other.name), await open("claude-code", book.id)]);
        expect(ids.size).toBe(3);
    }, 90_000);

    test("找不到的作品：project-not-found，没有建会话", async () => {
        const {tui} = await world();
        const external = await tui();
        expect(await external.open({client: {name: "claude-code"}, cwd: null, project: "没有这本", session: null})).toMatchObject({ok: false, code: "project-not-found"});
    }, 90_000);
});

describe("经外部会话调设定工具", () => {
    test("目录里有设定工具的读写，写入落在会话所属的书，写入者是这个外部会话", async () => {
        const {book, authorOf, tui} = await world();
        const external = await tui();
        const {session} = ok(await external.open({client: {name: "claude-code"}, cwd: null, project: book.name, session: null}));
        const {items} = ok(await external.tools({session}));
        const names = items.map((item) => item.name);
        expect(names).toEqual(expect.arrayContaining(["canon_lookup", "canon_tree", "canon_read", "canon_write"]));
        expect(items.find((item) => item.name === "canon_write")).toMatchObject({effect: "write", book: true});

        const written = ok(await external.call({session, callId: callId(), tool: "canon_write", args: person("星瑕")}));
        expect(written).toMatchObject({status: "ok", effect: "write"});
        expect(written.text).toStartWith("作品：book｜已写入：");
        const read = ok(await external.call({session, callId: callId(), tool: "canon_read", args: {entry: "星瑕"}}));
        expect(read).toMatchObject({status: "ok", effect: "read"});
        expect(await agentRevisions(await authorOf(book.name))).toEqual([{title: "建星瑕", session}]);
    }, 90_000);

    test("同一个调用号重发不重复写入：改动记录里只有一条修订，两次结果都指向它", async () => {
        const {book, authorOf, tui} = await world();
        const external = await tui();
        const {session} = ok(await external.open({client: {name: "claude-code"}, cwd: null, project: book.name, session: null}));
        const id = callId();
        const first = ok(await external.call({session, callId: id, tool: "canon_write", args: person("甲")}));
        const second = ok(await external.call({session, callId: id, tool: "canon_write", args: person("甲")}));
        expect(first.status).toBe("ok");
        expect(second.status).toBe("ok");
        expect(second.details).toMatchObject({revision: (first.details as {revision: string}).revision});
        expect(await agentRevisions(await authorOf(book.name))).toEqual([{title: "建甲", session}]);
    }, 90_000);

    test("同一个调用号换了内容重发：交回第一次的结果，不写第二条，改动记录里只有第一次的修订", async () => {
        const {book, authorOf, tui} = await world();
        const external = await tui();
        const {session} = ok(await external.open({client: {name: "claude-code"}, cwd: null, project: book.name, session: null}));
        const id = callId();
        const first = ok(await external.call({session, callId: id, tool: "canon_write", args: person("甲")}));
        const reused = ok(await external.call({session, callId: id, tool: "canon_write", args: person("乙")}));
        expect(reused.details).toMatchObject({revision: (first.details as {revision: string}).revision});
        expect(reused.text).toContain("同一次调用重发");
        expect(await agentRevisions(await authorOf(book.name))).toEqual([{title: "建甲", session}]);
    }, 90_000);

    test("两个外部会话用同一个调用号各写各的：两条修订，写入者各是自己的会话", async () => {
        const {book, authorOf, tui} = await world();
        const external = await tui();
        const open = async (client: string) => ok(await external.open({client: {name: client}, cwd: null, project: book.name, session: null})).session;
        const [one, two] = [await open("claude-code"), await open("codex")];
        const id = callId();
        expect(ok(await external.call({session: one, callId: id, tool: "canon_write", args: person("甲")})).status).toBe("ok");
        expect(ok(await external.call({session: two, callId: id, tool: "canon_write", args: person("乙")})).status).toBe("ok");
        const revisions = await agentRevisions(await authorOf(book.name));
        expect(revisions).toHaveLength(2);
        expect(revisions).toEqual(expect.arrayContaining([{title: "建甲", session: one}, {title: "建乙", session: two}]));
    }, 90_000);

    test("没有作品的外部会话：设定工具要求写明 project，写了就落在那本书", async () => {
        const {book, other, authorOf, tui} = await world();
        const external = await tui();
        const {session} = ok(await external.open({client: {name: "claude-code"}, cwd: join(root, "anywhere"), project: null, session: null}));
        const bare = ok(await external.call({session, callId: callId(), tool: "canon_write", args: person("丙")}));
        expect(bare).toMatchObject({status: "error", code: "invalid-arguments"});
        const given = ok(await external.call({session, callId: callId(), tool: "canon_write", args: person("丙", {project: other.name})}));
        expect(given.status).toBe("ok");
        expect(await agentRevisions(await authorOf(other.name))).toEqual([{title: "建丙", session}]);
        expect(await agentRevisions(await authorOf(book.name))).toEqual([]);
    }, 90_000);
});

describe("canon 与剧情的对象方法对外开放（canon/agent-tools 输出 33）", () => {
    test("目录里有 canon 对象的方法与剧情追加的方法，用 `canon.<方法>` 的名字列出；读写等级按声明；内置的读写文件工具在，命令、提问这些不在", async () => {
        const {book, tui} = await world();
        const external = await tui();
        const {session} = ok(await external.open({client: {name: "claude-code"}, cwd: null, project: book.name, session: null}));
        const {items} = ok(await external.tools({session}));
        const effects = new Map(items.map((item) => [item.name, item.effect]));
        for (const method of ["query", "get", "schema", "history", "chapters", "changes", "records", "decisions", "foreshadowing", "secrets", "goals", "brief", "viewpoint", "checkRecord"]) expect(effects.get(`canon.${method}`), method).toBe("read");
        for (const method of ["edit", "revert", "writeChanges", "writeDecisions", "writeGoal", "writeForeshadow", "writeSecret", "runCheck"]) expect(effects.get(`canon.${method}`), method).toBe("write");
        expect(effects.has("canon_write")).toBe(true);
        for (const file of ["read", "grep", "glob"]) expect(effects.get(file), file).toBe("read");
        for (const file of ["write", "edit"]) expect(effects.get(file), file).toBe("write");
        for (const internal of ["shell", "eval", "ask", "switch_mode"]) expect(effects.has(internal), internal).toBe(false);
    }, 90_000);

    test("经 `canon.<方法>` 调对象方法：edit 写入、query 与 history 读回，写入者是这个外部会话；同一调用号重发 edit 不新增修订", async () => {
        const {book, authorOf, tui} = await world();
        const external = await tui();
        const {session} = ok(await external.open({client: {name: "claude-code"}, cwd: null, project: book.name, session: null}));
        const id = callId();
        const args = {title: "建星瑕", edits: [{op: "create", name: "星瑕", kind: "人物"}]};
        const first = ok(await external.call({session, callId: id, tool: "canon.edit", args}));
        expect(first).toMatchObject({status: "ok", effect: "write"});
        const again = ok(await external.call({session, callId: id, tool: "canon.edit", args}));
        expect(again.status).toBe("ok");
        const queried = ok(await external.call({session, callId: callId(), tool: "canon.query", args: {kind: "人物"}}));
        expect(queried).toMatchObject({status: "ok", effect: "read"});
        expect(JSON.stringify(queried.details)).toContain("星瑕");
        const history = ok(await external.call({session, callId: callId(), tool: "canon.history", args: {}}));
        expect(history.status).toBe("ok");
        expect(await agentRevisions(await authorOf(book.name))).toEqual([{title: "建星瑕", session}]);
    }, 90_000);

    test("剧情方法：writeGoal、writeForeshadow 写入后 goals、foreshadowing 读回，写入者是外部会话；没有作品时要求写 project", async () => {
        const {book, other, authorOf, tui} = await world();
        const external = await tui();
        const {session} = ok(await external.open({client: {name: "claude-code"}, cwd: null, project: book.name, session: null}));
        const built = ok(await external.call({session, callId: callId(), tool: "canon.edit", args: {title: "建人物与物件", edits: [
            {op: "create", key: "hero", name: "星瑕", kind: "人物"},
            {op: "create", key: "ring", name: "银戒", kind: "物件"},
        ]}}));
        expect(built.status).toBe("ok");
        const {ids, version} = built.details as {ids: Record<string, string>; version: string};
        const goal = ok(await external.call({session, callId: callId(), tool: "canon.writeGoal", args: {title: "建目标", version, ops: [{op: "create", key: "g1", holder: ids.hero, name: "找到旧友", 轻重: "major", 层次: "want"}]}}));
        expect(goal).toMatchObject({status: "ok", effect: "write"});
        const goals = ok(await external.call({session, callId: callId(), tool: "canon.goals", args: {holder: ids.hero}}));
        expect(goals).toMatchObject({status: "ok", effect: "read"});
        expect(JSON.stringify(goals.details)).toContain("找到旧友");
        const foreshadow = ok(await external.call({session, callId: callId(), tool: "canon.writeForeshadow", args: {title: "建伏笔", version: (goal.details as {version: string}).version, ops: [{op: "create", key: "f1", name: "银戒来源", 物件: [ids.ring]}]}}));
        expect(foreshadow).toMatchObject({status: "ok", effect: "write"});
        const foreshadowing = ok(await external.call({session, callId: callId(), tool: "canon.foreshadowing", args: {}}));
        expect(foreshadowing.status).toBe("ok");
        expect(JSON.stringify(foreshadowing.details)).toContain("银戒来源");
        const revisions = await agentRevisions(await authorOf(book.name));
        expect(revisions).toEqual(expect.arrayContaining([{title: "建目标", session}, {title: "建伏笔", session}]));
        expect(revisions.every((revision) => revision.session === session)).toBe(true);

        // 没有作品的会话：剧情方法同样要求写 project，写了落在那本书。
        const bare = ok(await external.open({client: {name: "codex"}, cwd: join(root, "anywhere"), project: null, session: null})).session;
        expect(ok(await external.call({session: bare, callId: callId(), tool: "canon.goals", args: {}}))).toMatchObject({status: "error", code: "invalid-arguments"});
        expect(ok(await external.call({session: bare, callId: callId(), tool: "canon.goals", args: {project: other.name}})).status).toBe("ok");
    }, 90_000);

    test("没有开放的工具得 not-external-tool：内置的命令工具、hashline 写法的 edit，用完整 id 或服务商名都一样", async () => {
        const {book, tui} = await world();
        const external = await tui();
        const {session} = ok(await external.open({client: {name: "claude-code"}, cwd: null, project: book.name, session: null}));
        for (const tool of ["nbook.agent.edit", "shell", "nbook.agent.shell", "canon.nonexistent"]) {
            expect(await external.call({session, callId: callId(), tool, args: {}}), tool).toMatchObject({ok: false, code: "not-external-tool"});
        }
    }, 90_000);
});
