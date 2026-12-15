/**
 * 作品管理的 Agent 工具（docs/specs/runtime/projects.md 输出 24 到 26）：真实项目子进程上的真实 `nbook.agent`、`nbook.projects` 与登记表，
 * 模型是本机的假端点（脚本化）；外部调用走真实的 `nbook.agent/external`，命令行位置（`tui`）的客户端经进程内链路连服务端。
 * 工具的参数声明、审批、工具集可见性与幂等都是经过内核才有的，所以在真实内核里测；`findProject` 的各种写法在
 * `server/projects/find.test.ts`，命令行别名在 `cli/cli.test.ts`。
 *
 * 场地里已登记一部作品（短名 `book`）；新建的作品放进场地的“作品目录”，加登记的目录在场地根下。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {mkdir, readdir, readFile, rm, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import {RouteTable, validateRouteContribution} from "@notnotype/nb-host/testing";
import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {defineProfile} from "@notnotype/nb-harness/kernel";
import type {SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import {createLinkPair} from "@notnotype/nb-runtime/remote/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {agentBackendPlugin} from "nbook/plugins/agent/backend/plugin";
import {descriptor as agentDescriptor} from "nbook/plugins/agent/plugin";
import {agentKey, MAIN_PROFILE} from "nbook/plugins/agent/shared/contracts";
import type {AgentService} from "nbook/plugins/agent/shared/contracts";
import {agentExternalContract} from "nbook/plugins/agent/shared/external";
import {agentProfile} from "nbook/plugins/agent/shared/points";
import {fakeEndpoint, localModelSettings} from "nbook/plugins/agent/testing/endpoint";
import type {FakeEndpoint} from "nbook/plugins/agent/testing/endpoint";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {modelsBackendPlugin} from "nbook/plugins/models/backend/plugin";
import {descriptor as modelsDescriptor} from "nbook/plugins/models/plugin";
import {networkBackendPlugin} from "nbook/plugins/network/backend/plugin";
import {descriptor as networkDescriptor} from "nbook/plugins/network/plugin";
import {settingsBackendPlugin} from "nbook/plugins/settings/backend/plugin";
import {descriptor as settingsDescriptor} from "nbook/plugins/settings/plugin";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {PROJECT_IDENTITY_FILE} from "nbook/server/projects/identity";
import {killSpawnedProjects, projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {startupEnvKey} from "nbook/shared/host";

import {projectsBackendPlugin} from "./backend/plugin";
import {descriptor} from "./plugin";

let root = "";
let endpoint: FakeEndpoint;
const harnesses: ProjectHarness[] = [];
const closers: Array<() => void> = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-projects", "agent-tools");
    endpoint = fakeEndpoint();
});
afterEach(async () => {
    endpoint.reset();
    try {
        for (const close of closers.splice(0)) close();
        for (const harness of harnesses.splice(0)) await harness.parent.stop();
    } finally {
        killSpawnedProjects();
    }
});
afterAll(async () => {
    endpoint.stop();
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const cid = () => crypto.randomUUID();
let counter = 0;
let callNumber = 0;
const callId = () => `call-${String((callNumber += 1)).padStart(6, "0")}`;

/** 只带读的 Profile：没有声明任何工具，只拿到 `defaultForAll` 的工具。 */
const READER = "test.projects.reader";

function readerProfile(): PluginDefinition {
    const declared = agentProfile(READER, {name: "只读", description: "测试用", tools: {required: [], optional: []}});
    return {id: "test.projects", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup", declared.activationEvent], contributions: [declared.contribution], activate: () => ({contributions: {
        "agent.profiles": {[READER]: defineProfile({id: READER, version: "1", name: "只读", description: "测试用", system: "你只读。"})},
    }})})]};
}

function ok<T>(result: {readonly ok: boolean; readonly value?: T; readonly code?: string}): T {
    if (!result.ok) throw new Error(`remote call failed: ${JSON.stringify(result)}`);
    return result.value as T;
}

/** 真实项目子进程上的 `nbook.agent` 与 `nbook.projects`；`book` 是场地自带的作品，`library` 是设置里的作品目录。 */
async function world() {
    let agent: AgentService | null = null;
    const take: PluginDefinition = {id: "test.projects-tools", entries: [defineEntry({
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
    // `http.routes` 的接收者：作品插件交封面等路由，这里只要有人接。
    const routes = new RouteTable();
    const http: PluginDefinition = {id: "nbook.http", contributionPoints: [{id: HTTP_ROUTES_POINT, implementation: "required", validate: validateRouteContribution}], entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], receives: [HTTP_ROUTES_POINT], activate: () => ({receivers: {[HTTP_ROUTES_POINT]: routes.receiver()}})})]};
    const place = {caseRoot: "", library: ""};
    counter += 1;
    const h = await projectHarness(join(root, `w${String(counter)}`), {
        plugins: [
            createDiagnosticsPlugin({location: "server", store: createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
            http,
            storageBackendPlugin,
            definitionAt("server", settingsDescriptor, settingsBackendPlugin),
            definitionAt("server", filesDescriptor, filesBackendPlugin),
            definitionAt("server", networkDescriptor, networkBackendPlugin),
            definitionAt("server", modelsDescriptor, modelsBackendPlugin),
            definitionAt("server", agentDescriptor, agentBackendPlugin),
            definitionAt("server", descriptor, projectsBackendPlugin),
            readerProfile(),
            take,
        ],
        capabilities: [{id: "host.startup-env", key: startupEnvKey, create: () => ({env: {NBOOK_MODELS_CATALOG_URL: ""}})}],
        prepare: async ({root: caseRoot, stateRoot}) => {
            place.caseRoot = caseRoot;
            place.library = join(caseRoot, "Library");
            await mkdir(stateRoot, {recursive: true});
            await writeFile(join(stateRoot, "settings.json"), JSON.stringify({
                ...localModelSettings(endpoint.baseUrl),
                "nbook.agent/modelRetries": 0,
                "nbook.network/catalogAutoUpdate": false,
                "nbook.projects/library": place.library,
            }));
        },
    });
    harnesses.push(h);
    if (agent === null) throw new Error("the test plugin did not activate");
    let clients = 0;
    /** 命令行那样的客户端：位置 `tui`，不绑定作品，经进程内链路连服务端。 */
    const tui = async () => {
        clients += 1;
        const node = createRemoteNode({instance: {id: `tui-${String(clients)}`, kind: "tui", role: "client", project: null, client: `cli-${String(clients)}`}, bind: null});
        const pair = createLinkPair();
        h.router.accept(pair.right);
        expect(await node.connect(pair.left)).toEqual({ok: true});
        let captured: ActivationContext | null = null;
        const page: PluginDefinition = {id: `test.projects-cli-${String(clients)}`, entries: [defineEntry({id: "tui", location: "tui", activationEvents: ["onStartup"], activate: (context) => {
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
    /** 外部会话：没绑作品、工作目录随意；经它调工具。 */
    const external = async () => {
        const client = await tui();
        const {session} = ok(await client.open({client: {name: "claude-code"}, cwd: place.caseRoot, project: null, session: null}));
        return {
            client,
            session,
            call: async (tool: string, args: Readonly<Record<string, unknown>>, id: string = callId()) => ok(await client.call({session, callId: id, tool, args: {...args}})),
        };
    };
    const open = async (profile: string, approval: "ask" | "allow-writes" | "auto" | "yolo" = "yolo"): Promise<SessionApi> => {
        const created = await (agent as AgentService).create({profile}, {asUser: true});
        if (!created.ok) throw new Error(created.code);
        const changed = await created.value.changeSettings({commandId: cid(), patch: {core: {approvalMode: approval}}});
        if (!changed.ok) throw new Error(changed.code);
        return created.value;
    };
    return {h, book: {id: h.project.id, name: h.project.name, path: h.project.path}, caseRoot: place.caseRoot, library: place.library, external, open};
}

interface Outcome {
    readonly tool: string;
    readonly status: string;
    readonly code?: string;
    readonly text: string;
    readonly details?: Readonly<Record<string, unknown>>;
}
const outcomes = async (session: SessionApi): Promise<Outcome[]> => (await session.path()).filter((event) => event.type === "toolResult").map((event) => event.data as unknown as Outcome);

interface Asked {
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
}

/** 发一句话，每来一个审批请求就交给 `decide` 答复，直到这次运行收口；交回这次问过的请求。 */
async function runAnswering(session: SessionApi, decide: (asked: Asked) => "allow" | "deny"): Promise<Asked[]> {
    const requested = async () => (await session.path()).filter((event) => event.type === "interactionRequested").map((event) => event.data as unknown as {id: string; request: Asked});
    const seen = new Set((await requested()).map((item) => item.id));
    const sent = await session.send({commandId: cid(), input: {text: "做"}});
    if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
    let finished = false;
    void session.waitRun(sent.value.runId).then(() => { finished = true; });
    const asked: Asked[] = [];
    for (;;) {
        await waitUntil("等审批或运行收口", async () => finished || (await requested()).some((item) => !seen.has(item.id)));
        const next = (await requested()).find((item) => !seen.has(item.id));
        if (next === undefined) return asked;
        seen.add(next.id);
        asked.push(next.request);
        const resolved = await session.resolve({commandId: cid(), id: next.id, decision: decide(next.request)});
        if (!resolved.ok) throw new Error(`答复被拒：${JSON.stringify(resolved)}`);
    }
}

const exists = (path: string): Promise<boolean> => readdir(path).then(() => true, () => false);

describe("外部会话各调一次（输出 24 到 26）", () => {
    test("list、info、create、add：登记表里多出新建的与加进来的两本，info 按短名、id、目录与子目录都找到同一本", async () => {
        const {book, caseRoot, library, external} = await world();
        const session = await external();
        const listed = await session.call("project_list", {});
        expect(listed).toMatchObject({status: "ok", effect: "read"});
        expect(listed.details).toMatchObject({projects: [{id: book.id, name: book.name, path: book.path, running: false}]});

        const created = await session.call("project_create", {name: "雾港", description: "港口的故事", color: "#336699"});
        expect(created).toMatchObject({status: "ok", effect: "write"});
        const made = created.details as {id: string; name: string; path: string};
        expect(made.path.startsWith(library)).toBe(true);
        expect(JSON.parse(await readFile(join(made.path, PROJECT_IDENTITY_FILE), "utf8"))).toMatchObject({title: "雾港", description: "港口的故事", color: "#336699"});

        const plain = join(caseRoot, "Plain");
        await mkdir(plain, {recursive: true});
        const added = await session.call("project_add", {path: plain});
        expect(added).toMatchObject({status: "ok", effect: "write"});
        const addedDetails = added.details as {id: string; name: string; path: string};
        expect(addedDetails.path).toBe(plain);

        const all = (await session.call("project_list", {})).details as {projects: Array<{id: string}>};
        expect(all.projects.map((project) => project.id).sort()).toEqual([book.id, made.id, addedDetails.id].sort());

        await mkdir(join(made.path, "chapters"), {recursive: true});
        for (const reference of [made.name, made.id, made.path, `${made.path}/`, join(made.path, "chapters")]) {
            const info = await session.call("project_info", {project: reference});
            expect(info, reference).toMatchObject({status: "ok", effect: "read", details: {id: made.id, name: made.name, title: "雾港", description: "港口的故事", color: "#336699", path: made.path}});
        }
    }, 120_000);

    test("目录不在登记表里或写成相对路径：project-not-found，文字不列出别的作品", async () => {
        const {book, caseRoot, external} = await world();
        const session = await external();
        const stranger = join(caseRoot, "Stranger");
        await mkdir(stranger, {recursive: true});
        for (const reference of [stranger, join(stranger, "sub"), "没有这本", "./Book"]) {
            const info = await session.call("project_info", {project: reference});
            expect(info, reference).toMatchObject({status: "error", code: "project-not-found", details: {reference}});
            expect(info.text).not.toContain(book.path);
        }
    }, 120_000);

    test("external open 认目录：登记目录与里面的子目录、符号链接都开到同一本，没登记的目录得 project-not-found", async () => {
        const {book, caseRoot, external} = await world();
        const {client} = await external();
        await mkdir(join(book.path, "chapters"), {recursive: true});
        await symlink(book.path, join(caseRoot, "link"));
        const open = async (project: string) => client.open({client: {name: "codex"}, cwd: null, project, session: null});
        for (const reference of [book.path, join(book.path, "chapters"), join(caseRoot, "link"), book.name]) {
            expect(await open(reference), reference).toMatchObject({ok: true, value: {project: {id: book.id, name: book.name}}});
        }
        expect(await open(caseRoot)).toMatchObject({ok: false, code: "project-not-found"});
    }, 120_000);
});

describe("写工具的幂等与失败", () => {
    test("同一个调用号重发 create：第二次得 exists，目录只有一个、登记只有一条；换了书名重发是另一次新建（调用号不影响）", async () => {
        const {book, library, external} = await world();
        const session = await external();
        const id = callId();
        const first = await session.call("project_create", {name: "重发"}, id);
        const second = await session.call("project_create", {name: "重发"}, id);
        expect(first.status).toBe("ok");
        expect(second).toMatchObject({status: "error", code: "exists", details: {path: (first.details as {path: string}).path}});
        expect((await readdir(library)).length).toBe(1);
        const all = (await session.call("project_list", {})).details as {projects: Array<{id: string}>};
        expect(all.projects).toHaveLength(2);
        expect(all.projects.map((project) => project.id)).toContain(book.id);
    }, 120_000);

    test("同一个目录再 add：同一条登记，短名不变；符号链接与末尾分隔符的写法也是同一本", async () => {
        const {caseRoot, external} = await world();
        const session = await external();
        const dir = join(caseRoot, "Plain");
        await mkdir(dir, {recursive: true});
        await symlink(dir, join(caseRoot, "plain-link"));
        const first = await session.call("project_add", {path: dir}, callId());
        expect(first.status).toBe("ok");
        for (const path of [dir, `${dir}/`, join(caseRoot, "plain-link")]) {
            const again = await session.call("project_add", {path});
            expect(again, path).toMatchObject({status: "ok", details: first.details});
        }
        const all = (await session.call("project_list", {})).details as {projects: unknown[]};
        expect(all.projects).toHaveLength(2);
    }, 120_000);

    test("create 的参数不合规：书名、主题色、相对的父目录各得对应的码，什么都没建", async () => {
        const {library, caseRoot, external} = await world();
        const session = await external();
        const blank = await session.call("project_create", {name: "   "});
        expect(blank).toMatchObject({status: "error", code: "invalid-metadata", details: {field: "title"}});
        const color = await session.call("project_create", {name: "丑色", color: "red"});
        expect(color).toMatchObject({status: "error", code: "invalid-metadata", details: {field: "color"}});
        const relative = await session.call("project_create", {name: "相对", parent: "relative/dir"});
        expect(relative).toMatchObject({status: "error", code: "invalid-parent"});
        expect(await exists(library)).toBe(false);
        expect(await exists(join(caseRoot, "relative"))).toBe(false);
        const unknown = await session.call("project_create", {name: "多余", extra: 1});
        expect(unknown).toMatchObject({status: "error", code: "invalid-arguments"});
    }, 120_000);

    test("add 写成相对路径或不存在的目录：register-failed，登记表不变", async () => {
        const {caseRoot, external} = await world();
        const session = await external();
        expect(await session.call("project_add", {path: "relative"})).toMatchObject({status: "error", code: "register-failed"});
        expect(await session.call("project_add", {path: join(caseRoot, "Nowhere")})).toMatchObject({status: "error", code: "register-failed"});
        const all = (await session.call("project_list", {})).details as {projects: unknown[]};
        expect(all.projects).toHaveLength(1);
    }, 120_000);
});

describe("内部会话的工具集与审批", () => {
    test("主创拿到四个工具：list、info 是默认的，create、add 在可选里；没有写工具的 Profile 只看得到 list 与 info", async () => {
        const {open} = await world();
        const main = await open(MAIN_PROFILE);
        const reader = await open(READER);
        endpoint.script("好", "好");
        for (const session of [main, reader]) {
            const sent = await session.send({commandId: cid(), input: {text: "做"}});
            if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
            await session.waitRun(sent.value.runId);
        }
        const [mainTools, readerTools] = endpoint.requests.map((request) => request.tools);
        expect(mainTools).toEqual(expect.arrayContaining(["project_list", "project_info", "project_create", "project_add"]));
        expect(readerTools).toEqual(expect.arrayContaining(["project_list", "project_info"]));
        expect(readerTools).not.toContain("project_create");
        expect(readerTools).not.toContain("project_add");
    }, 120_000);

    test("主创在 ask 下调 create：问一次用户，批准后新建，拒绝则什么都没建；list 与 info 不问", async () => {
        const {library, open} = await world();
        const session = await open(MAIN_PROFILE, "ask");

        endpoint.script({tool: "project_list", args: {}}, "好");
        expect(await runAnswering(session, () => "allow")).toEqual([]);
        expect((await outcomes(session)).at(-1)).toMatchObject({status: "ok"});

        endpoint.script({tool: "project_create", args: {name: "被拒"}}, "好");
        const denied = await runAnswering(session, () => "deny");
        expect(denied.map((asked) => asked.tool)).toEqual(["nbook.projects.create"]);
        expect(await exists(library)).toBe(false);

        endpoint.script({tool: "project_create", args: {name: "批准"}}, "好");
        const allowed = await runAnswering(session, () => "allow");
        expect(allowed.map((asked) => asked.tool)).toEqual(["nbook.projects.create"]);
        const last = (await outcomes(session)).at(-1)!;
        expect(last).toMatchObject({status: "ok"});
        const made = last.details as {path: string};
        expect(made.path.startsWith(library)).toBe(true);
        expect((await readdir(library)).length).toBe(1);

        endpoint.script({tool: "project_info", args: {project: made.path}}, "好");
        expect(await runAnswering(session, () => "allow")).toEqual([]);
        expect((await outcomes(session)).at(-1)).toMatchObject({status: "ok", details: {path: made.path}});
    }, 120_000);

    test("主创在 ask 下调 add：登记前问用户，审批请求带着目录", async () => {
        const {caseRoot, open, external} = await world();
        const dir = join(caseRoot, "Plain");
        await mkdir(dir, {recursive: true});
        const session = await open(MAIN_PROFILE, "ask");
        endpoint.script({tool: "project_add", args: {path: dir}}, "好");
        const asked = await runAnswering(session, () => "deny");
        expect(asked).toEqual([expect.objectContaining({tool: "nbook.projects.add", args: {path: dir}})]);
        const probe = await external();
        expect(((await probe.call("project_list", {})).details as {projects: unknown[]}).projects).toHaveLength(1);
    }, 120_000);
});
