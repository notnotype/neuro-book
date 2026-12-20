/**
 * 作品管理的 Agent 工具（docs/specs/runtime/projects.md 输出 24 到 26）：真实项目子进程上的真实 `nbook.agent`、`nbook.projects` 与登记表，
 * 模型是本机的假端点（脚本化）；外部调用走真实的 `nbook.agent/external`，命令行位置（`tui`）的客户端经进程内链路连服务端。
 * 工具的参数声明、审批、工具集可见性与幂等都是经过内核才有的，所以在真实内核里测；`findProject` 的各种写法在
 * `server/projects/find.test.ts`，命令行别名在 `cli/cli.test.ts`。
 *
 * 场地里已登记一部作品（短名 `book`）；新建的作品放进场地的“作品目录”，加登记的目录在场地根下。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {mkdir, readdir, readFile, rm, stat, symlink, writeFile} from "node:fs/promises";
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
import {agentKey, EXTERNAL_PROFILE, MAIN_PROFILE} from "nbook/plugins/agent/shared/contracts";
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
import {projectFilesContract} from "nbook/plugins/files/shared/contracts";
import type {ChangesMessage} from "nbook/plugins/files/shared/contracts";
import {PROJECT_IDENTITY_FILE} from "nbook/server/projects/identity";
import {killSpawnedProjects, projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {startupEnvKey} from "nbook/shared/host";
import {projectsKey} from "nbook/shared/projects";
import type {ProjectsService} from "nbook/shared/projects";

import {projectsBackendPlugin} from "./backend/plugin";
import {PROJECT_CHECKS_POINT} from "./shared/contracts";
import type {CheckImplementation} from "./shared/contracts";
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

/** 假端点的请求记录跨用例累积（`reset` 只清脚本）：用例先记下条数，之后只看自己发出的请求。 */
const requestsSince = (seen: number): ReadonlyArray<readonly string[]> => endpoint.requests.slice(seen).map((request) => request.tools);
let counter = 0;
let callNumber = 0;
const callId = () => `call-${String((callNumber += 1)).padStart(6, "0")}`;

/** 只带读的 Profile：没有声明任何工具，只拿到 `defaultForAll` 的工具。 */
const READER = "test.projects.reader";
/** 同样没有声明工具，但 `defaultTools: false`：不取缺省工具（builtin-profiles 输出 22）。 */
const BARE = "test.bare.profile";

/** 只声明一个没有必选与可选工具的 Profile 的测试插件；`defaultTools: false` 不取缺省工具。 */
function profilePlugin(pluginId: string, key: string, name: string, system: string, defaultTools?: false): PluginDefinition {
    const declared = agentProfile(key, {name, description: "测试用", tools: {required: [], optional: []}, ...(defaultTools === undefined ? {} : {defaultTools})});
    return {id: pluginId, entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup", declared.activationEvent], contributions: [declared.contribution], activate: () => ({contributions: {
        "agent.profiles": {[key]: defineProfile({id: key, version: "1", name, description: "测试用", system})},
    }})})]};
}

const readerProfile = (): PluginDefinition => profilePlugin("test.projects", READER, "只读", "你只读。");
const bareProfile = (): PluginDefinition => profilePlugin("test.bare", BARE, "不取缺省", "你什么工具都没有。", false);

function ok<T>(result: {readonly ok: boolean; readonly value?: T; readonly code?: string}): T {
    if (!result.ok) throw new Error(`remote call failed: ${JSON.stringify(result)}`);
    return result.value as T;
}

/** 真实项目子进程上的 `nbook.agent` 与 `nbook.projects`；`book` 是场地自带的作品，`library` 是设置里的作品目录。 */
async function world(options: {readonly rules?: ReadonlyArray<unknown>; readonly plugins?: ReadonlyArray<PluginDefinition>} = {}) {
    let agent: AgentService | null = null;
    let projects: ProjectsService | null = null;
    let remote: ActivationContext["remote"] | null = null;
    const take: PluginDefinition = {id: "test.projects-tools", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: agentKey}, {key: projectsKey}],
        activate: (context) => {
            agent = context.services.require(agentKey);
            projects = context.services.require(projectsKey);
            remote = context.remote;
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
            bareProfile(),
            take,
            ...(options.plugins ?? []),
        ],
        capabilities: [{id: "host.startup-env", key: startupEnvKey, create: () => ({env: {NBOOK_MODELS_CATALOG_URL: ""}})}],
        prepare: async ({root: caseRoot, stateRoot}) => {
            place.caseRoot = caseRoot;
            place.library = join(caseRoot, "Library");
            await mkdir(stateRoot, {recursive: true});
            await writeFile(join(stateRoot, "settings.json"), JSON.stringify({
                ...localModelSettings(endpoint.baseUrl),
                "nbook.agent/externalApprovalMode": "allow-writes",
                "nbook.agent/modelRetries": 0,
                "nbook.network/catalogAutoUpdate": false,
                "nbook.projects/library": place.library,
                ...(options.rules === undefined ? {} : {"nbook.agent/permissionRules": options.rules}),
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
    /** 内部会话；给了 `project` 就是绑定那本作品的会话（工具的 `project` 参数可以不写）。 */
    const open = async (profile: string, approval: "ask" | "allow-writes" | "auto" | "yolo" = "yolo", project?: string): Promise<SessionApi> => {
        const created = await (agent as AgentService).create({profile, ...(project === undefined ? {} : {project})}, {asUser: true});
        if (!created.ok) throw new Error(created.code);
        const changed = await created.value.changeSettings({commandId: cid(), patch: {core: {approvalMode: approval}}});
        if (!changed.ok) throw new Error(changed.code);
        return created.value;
    };
    /**
     * 订阅这本作品的文件变更事件（持有一份租约，作品在跑）：交回收到的批次里每个变更的路径与写入来源。工具调用的写入经服务端文件服务
     * 带着会话来源转给项目实例，来源在事件上看得到（workspace.resources 的“写入来源”）。
     */
    const watchChanges = async (): Promise<{readonly sources: (path: string) => ReadonlyArray<ChangeSourceOf>; readonly release: () => void}> => {
        const acquired = await (projects as ProjectsService | null)!.acquire(h.project.id);
        if (acquired.status !== "acquired") throw new Error(`没取到作品租约：${acquired.status}`);
        const messages: ChangesMessage[] = [];
        const subscribed = await (remote as ActivationContext["remote"] | null)!.use(projectFilesContract).at({project: h.project.id}).events.changes.subscribe({}, (message) => messages.push(message));
        expect(subscribed.ok).toBe(true);
        await waitUntil("文件变更订阅就绪", () => messages.some((message) => message.kind === "ready"));
        closers.push(acquired.lease.release);
        return {
            sources: (path) => messages.flatMap((message) => (message.kind === "batch" ? message.events.filter((event) => event.path === path).map((event) => event.source) : [])),
            release: acquired.lease.release,
        };
    };
    return {h, book: {id: h.project.id, name: h.project.name, path: h.project.path}, caseRoot: place.caseRoot, library: place.library, external, open, watchChanges};
}

type ChangeSourceOf = Extract<ChangesMessage, {readonly kind: "batch"}>["events"][number]["source"];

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
        const seen = endpoint.requests.length;
        for (const session of [main, reader]) {
            const sent = await session.send({commandId: cid(), input: {text: "做"}});
            if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
            await session.waitRun(sent.value.runId);
        }
        const [mainTools, readerTools] = requestsSince(seen);
        expect(mainTools).toEqual(expect.arrayContaining(["project_list", "project_info", "project_create", "project_add"]));
        expect(readerTools).toEqual(expect.arrayContaining(["project_list", "project_info"]));
        expect(readerTools).not.toContain("project_create");
        expect(readerTools).not.toContain("project_add");
    }, 120_000);

    test("缺省工具只给没声明 defaultTools:false 的 Profile；外部会话的 Profile 没有任何工具（builtin-profiles 验收 5）", async () => {
        const {open} = await world();
        const external = await open(EXTERNAL_PROFILE);
        const bare = await open(BARE);
        const reader = await open(READER);
        endpoint.script("好", "好", "好");
        const seen = endpoint.requests.length;
        for (const session of [external, bare, reader]) {
            const sent = await session.send({commandId: cid(), input: {text: "做"}});
            if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
            await session.waitRun(sent.value.runId);
        }
        const [externalTools, bareTools, readerTools] = requestsSince(seen);
        expect(externalTools).toEqual([]);
        expect(bareTools).toEqual([]);
        // 对照：不写 defaultTools 的 Profile 拿得到三个读工具，写工具不在缺省里。
        expect(readerTools).toEqual(expect.arrayContaining(["project_list", "project_info", "project_check"]));
        for (const write of ["project_create", "project_add", "project_fix"]) expect(readerTools, write).not.toContain(write);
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

/** 作品里造出清单的问题：`chapters.content` 里 b.md 没列入、gone.md 列了而不存在（都可修）；`broken` 另加一份读不懂的清单（不可修）。 */
async function seedManifests(book: string, kind: "fixable" | "broken"): Promise<{readonly manifest: string}> {
    const tree = join(book, "chapters.content");
    await mkdir(tree, {recursive: true});
    await writeFile(join(tree, "content.xml"), '<content><item name="a.md"/><item name="gone.md"/></content>');
    await writeFile(join(tree, "a.md"), "甲\n");
    await writeFile(join(tree, "b.md"), "乙\n");
    if (kind === "broken") {
        await mkdir(join(book, "bad.content"), {recursive: true});
        await writeFile(join(book, "bad.content", "content.xml"), "<content><oops/></content>");
    }
    return {manifest: join(tree, "content.xml")};
}

interface Issue {
    readonly code: string;
    readonly path: string;
    readonly severity: string;
    readonly fixable: boolean;
}
const issuesOf = (outcome: {readonly details?: unknown}): Issue[] => (outcome.details as {issues: Issue[]}).issues;
const codesOf = (outcome: {readonly details?: unknown}): string[] => issuesOf(outcome).map((issue) => `${issue.code} ${issue.path}`);

describe("作品检查与修复（输出 27 到 29）", () => {
    test("check：清单不合法、未列入、缺失三种问题按严重度排好；作品里的子目录、短名、id 查的都是整本；没登记的目录是 project-not-found；没有所属作品又不写 project 是 invalid-arguments", async () => {
        const {book, caseRoot, external} = await world();
        await seedManifests(book.path, "broken");
        const session = await external();
        const whole = await session.call("project_check", {project: book.path});
        expect(whole).toMatchObject({status: "error", code: "check-failed", effect: "read"});
        expect(codesOf(whole)).toEqual([
            "manifest-invalid bad.content/content.xml",
            "manifest-unlisted chapters.content/b.md",
            "manifest-missing chapters.content/gone.md",
        ]);
        expect(issuesOf(whole).map((issue) => [issue.severity, issue.fixable])).toEqual([["error", false], ["warning", true], ["warning", true]]);
        expect(whole.text).toContain("chapters.content/b.md");
        expect((whole.details as {checks: Array<{id: string; status: string}>}).checks.map((entry) => `${entry.id} ${entry.status}`).sort()).toEqual(["nbook.files.manifests done", "nbook.projects.identity done"]);
        for (const reference of [book.name, book.id, join(book.path, "chapters.content"), `${book.path}/`]) {
            const again = await session.call("project_check", {project: reference});
            expect(codesOf(again), reference).toEqual(codesOf(whole));
        }
        const stranger = join(caseRoot, "Stranger");
        await mkdir(stranger, {recursive: true});
        expect(await session.call("project_check", {project: stranger})).toMatchObject({status: "error", code: "project-not-found"});
        expect(await session.call("project_check", {})).toMatchObject({status: "error", code: "invalid-arguments"});
        expect(await session.call("project_fix", {})).toMatchObject({status: "error", code: "invalid-arguments"});
    }, 120_000);

    test("check：只有警告时状态是 ok；清单修好以后没有问题", async () => {
        const {book, external} = await world();
        await seedManifests(book.path, "fixable");
        const session = await external();
        const warned = await session.call("project_check", {project: book.name});
        expect(warned.status).toBe("ok");
        expect(codesOf(warned)).toEqual(["manifest-unlisted chapters.content/b.md", "manifest-missing chapters.content/gone.md"]);
        await writeFile(join(book.path, "chapters.content", "content.xml"), '<content><item name="a.md"/><item name="b.md"/></content>');
        const clean = await session.call("project_check", {project: book.name});
        expect(clean).toMatchObject({status: "ok", details: {issues: []}});
    }, 120_000);

    test("check 的“身份与登记”（输出 27）：身份文件缺失、读不懂、id 与登记表不一致各得 error，作品信息不合规是 warning 且状态仍是 ok；都不可修", async () => {
        const {book, external} = await world();
        const identityFile = join(book.path, PROJECT_IDENTITY_FILE);
        const original = await readFile(identityFile, "utf8");
        const session = await external();
        const check = async () => {
            const result = await session.call("project_check", {project: book.name});
            return {result, found: issuesOf(result).filter((issue) => issue.code.startsWith("identity-"))};
        };
        expect((await check()).found).toEqual([]);

        // 作品信息的字段不合规：按没写处理，只是警告。
        const record = JSON.parse(original) as Record<string, unknown>;
        await writeFile(identityFile, JSON.stringify({...record, color: "red", description: "x".repeat(5000)}));
        const warned = await check();
        expect(warned.result.status).toBe("ok");
        expect(warned.found.map((issue) => [issue.code, issue.severity, issue.fixable])).toEqual([
            ["identity-metadata", "warning", false],
            ["identity-metadata", "warning", false],
        ]);

        // 身份文件的 id 与登记表里这本不是同一个。
        await writeFile(identityFile, JSON.stringify({...record, id: crypto.randomUUID()}));
        const mismatched = await check();
        expect(mismatched.result).toMatchObject({status: "error", code: "check-failed"});
        expect(mismatched.found.map((issue) => [issue.code, issue.severity, issue.fixable])).toEqual([["identity-mismatch", "error", false]]);
        expect(mismatched.result.text).toContain(book.id);

        // 读不懂：不是 JSON。
        await writeFile(identityFile, "{不是 json");
        expect((await check()).found.map((issue) => [issue.code, issue.severity, issue.fixable])).toEqual([["identity-invalid", "error", false]]);
        // 读不出来：身份路径上是目录而不是文件。
        await rm(identityFile);
        await mkdir(identityFile);
        expect((await check()).found.map((issue) => [issue.code, issue.severity])).toEqual([["identity-invalid", "error"]]);
        await rm(identityFile, {recursive: true});

        // 已登记的作品没有身份文件。
        const missing = await check();
        expect(missing.result).toMatchObject({status: "error", code: "check-failed"});
        expect(missing.found.map((issue) => [issue.code, issue.severity, issue.fixable])).toEqual([["identity-missing", "error", false]]);

        // 不可修：fix 不碰身份文件，问题仍在。
        const fixed = await session.call("project_fix", {project: book.name});
        expect((fixed.details as {fixed: Issue[]}).fixed).toEqual([]);
        expect(await exists(identityFile)).toBe(false);
        expect((await check()).found.map((issue) => issue.code)).toEqual(["identity-missing"]);

        // 写回原样：问题消失。
        await writeFile(identityFile, original);
        expect((await check()).found).toEqual([]);
    }, 120_000);

    test("fix（外部会话）：修掉未列入与缺失，不可修的清单错误照报；再修一遍没有新写入；未登记的目录是 project-not-found、什么都没写", async () => {
        const {book, caseRoot, external} = await world();
        const {manifest} = await seedManifests(book.path, "broken");
        const session = await external();
        const fixed = await session.call("project_fix", {project: book.name});
        expect(fixed).toMatchObject({status: "ok", effect: "write"});
        expect((fixed.details as {fixed: Issue[]}).fixed.map((issue) => issue.code).sort()).toEqual(["manifest-missing", "manifest-unlisted"]);
        expect((fixed.details as {issues: Issue[]}).issues.map((issue) => issue.code)).toEqual(["manifest-invalid"]);
        const text = await readFile(manifest, "utf8");
        expect(text).toContain('name="b.md"');
        expect(text).not.toContain("gone.md");
        expect(await readdir(join(book.path, "chapters.content"))).toEqual(expect.arrayContaining(["a.md", "b.md"]));
        expect(codesOf(await session.call("project_check", {project: book.name}))).toEqual(["manifest-invalid bad.content/content.xml"]);

        const before = await stat(manifest);
        const again = await session.call("project_fix", {project: book.name});
        // 这一遍什么都没修：可修的已经没有了，剩下的只有读不懂的清单。
        expect(again).toMatchObject({status: "ok", details: {fixed: []}});
        expect((again.details as {left: Issue[]}).left.map((issue) => issue.code)).toEqual(["manifest-invalid"]);
        // 没有新写入：清单文件的修改时间没动（内容相同的重写也会动它）。
        expect((await stat(manifest)).mtimeMs).toBe(before.mtimeMs);

        const stranger = join(caseRoot, "Stranger");
        await mkdir(stranger, {recursive: true});
        expect(await session.call("project_fix", {project: stranger})).toMatchObject({status: "error", code: "project-not-found"});
    }, 120_000);

    test("fix 的写入来源是调用它的会话（输出 29、验收 23）：外部会话与内部会话各修一次，清单文件的变更事件都带着那个会话的 id", async () => {
        const {book, external, open, watchChanges} = await world();
        await seedManifests(book.path, "fixable");
        const watched = await watchChanges();
        const manifest = "chapters.content/content.xml";

        const outside = await external();
        expect((await outside.call("project_fix", {project: book.name})).status).toBe("ok");
        await waitUntil("外部会话的修复事件", () => watched.sources(manifest).length > 0);
        expect(watched.sources(manifest).every((source) => source.kind === "agent" && source.session === outside.session)).toBe(true);

        // 内部会话：先把清单弄坏一次再修，事件里的来源换成这个内部会话。
        await writeFile(join(book.path, "chapters.content", "content.xml"), '<content><item name="a.md"/><item name="gone.md"/></content>');
        const before = watched.sources(manifest).length;
        const inside = await open(MAIN_PROFILE, "yolo", book.id);
        endpoint.script({tool: "project_fix", args: {}}, "好");
        await runAnswering(inside, () => "allow");
        expect((await outcomes(inside)).at(-1)).toMatchObject({status: "ok"});
        await waitUntil("内部会话的修复事件", () => watched.sources(manifest).some((source) => source.kind === "agent" && source.session === inside.id));
        expect(watched.sources(manifest).slice(before).filter((source) => source.kind === "agent").every((source) => source.kind === "agent" && source.session === inside.id)).toBe(true);
    }, 120_000);

    test("fix 修复清单时保留手写的注释与其余条目的顺序与属性，只加入未列入的、移除缺失的（folder-kinds 验收 10）", async () => {
        const {book, external} = await world();
        const tree = join(book.path, "chapters.content");
        await mkdir(tree, {recursive: true});
        const manifest = join(tree, "content.xml");
        await writeFile(manifest, [
            "<content>",
            "  <!-- 手写的说明：别删 -->",
            '  <item name="z.md" title="末"/>',
            '  <item name="gone.md"/>',
            '  <item name="a.md" title="首"/>',
            "</content>",
            "",
        ].join("\n"));
        for (const name of ["z.md", "a.md", "b.md"]) await writeFile(join(tree, name), `${name}\n`);
        const session = await external();
        const fixed = await session.call("project_fix", {project: book.name});
        expect((fixed.details as {fixed: Issue[]}).fixed.map((issue) => issue.code).sort()).toEqual(["manifest-missing", "manifest-unlisted"]);
        const text = await readFile(manifest, "utf8");
        expect(text).toContain("<!-- 手写的说明：别删 -->");
        expect(text).not.toContain("gone.md");
        // 原有条目的相对顺序与属性不变，新加入的 b.md 在后面。
        const order = ["z.md", "a.md", "b.md"].map((name) => text.indexOf(`name="${name}"`));
        expect(order.every((index) => index >= 0)).toBe(true);
        expect(order).toEqual([...order].sort((left, right) => left - right));
        expect(text).toContain('title="末"');
        expect(text).toContain('title="首"');
        // 磁盘上的文件一个没动。
        expect((await readdir(tree)).sort()).toEqual(["a.md", "b.md", "content.xml", "z.md"]);
    }, 120_000);

    test("fix：清单列了且磁盘上存在的点开头文件不报缺失、修复不动它（与资源管理器的判据一致）", async () => {
        const {book, external} = await world();
        const tree = join(book.path, "chapters.content");
        await mkdir(tree, {recursive: true});
        await writeFile(join(tree, "content.xml"), '<content><item name=".draft.md" title="草稿"/><item name="gone.md"/></content>');
        await writeFile(join(tree, ".draft.md"), "草稿\n");
        const session = await external();
        expect(codesOf(await session.call("project_check", {project: book.name}))).toEqual(["manifest-missing chapters.content/gone.md"]);
        const fixed = await session.call("project_fix", {project: book.name});
        expect((fixed.details as {fixed: Issue[]}).fixed.map((issue) => issue.path)).toEqual(["chapters.content/gone.md"]);
        const text = await readFile(join(tree, "content.xml"), "utf8");
        expect(text).toContain('name=".draft.md"');
        expect(text).toContain('title="草稿"');
        expect(text).not.toContain("gone.md");
    }, 120_000);

    test("工具集：主创有 check 与 fix，只读 Profile 有 check 没有 fix", async () => {
        const {book, open} = await world();
        const main = await open(MAIN_PROFILE, "yolo", book.id);
        const reader = await open(READER, "yolo", book.id);
        endpoint.script("好", "好");
        const seen = endpoint.requests.length;
        for (const session of [main, reader]) {
            const sent = await session.send({commandId: cid(), input: {text: "做"}});
            if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
            await session.waitRun(sent.value.runId);
        }
        const [mainTools, readerTools] = requestsSince(seen);
        expect(mainTools).toEqual(expect.arrayContaining(["project_check", "project_fix"]));
        expect(readerTools).toContain("project_check");
        expect(readerTools).not.toContain("project_fix");
    }, 120_000);

    test("主创在 ask 下调 fix：问一次用户，拒绝则清单不变，批准才修；check 不问，缺省 project 取会话所属的作品", async () => {
        const {book, open} = await world();
        const {manifest} = await seedManifests(book.path, "fixable");
        const original = await readFile(manifest, "utf8");
        const session = await open(MAIN_PROFILE, "ask", book.id);

        endpoint.script({tool: "project_check", args: {}}, "好");
        expect(await runAnswering(session, () => "allow")).toEqual([]);
        const checked = (await outcomes(session)).at(-1)!;
        expect(checked).toMatchObject({status: "ok"});
        expect(codesOf(checked)).toEqual(["manifest-unlisted chapters.content/b.md", "manifest-missing chapters.content/gone.md"]);

        endpoint.script({tool: "project_fix", args: {}}, "好");
        const denied = await runAnswering(session, () => "deny");
        expect(denied.map((asked) => asked.tool)).toEqual(["nbook.projects.fix"]);
        expect(await readFile(manifest, "utf8")).toBe(original);

        endpoint.script({tool: "project_fix", args: {}}, "好");
        const allowed = await runAnswering(session, () => "allow");
        expect(allowed.map((asked) => asked.tool)).toEqual(["nbook.projects.fix"]);
        expect((await outcomes(session)).at(-1)).toMatchObject({status: "ok"});
        expect(await readFile(manifest, "utf8")).toContain('name="b.md"');
    }, 120_000);

    test("用户规则拒绝写这本书：内部会话（yolo 也一样）的 fix 被拒、清单不变；check 照常", async () => {
        // `fix` 把 `project` 参数交给规则当作“哪本书”（项目对象）：拒绝改某本书的规则在写了 `project` 的调用上起作用。
        const rules = [{tool: "nbook.projects.fix", when: {type: "subject", kind: "project", glob: "*"}, action: "deny"}];
        const {book, open} = await world({rules});
        const {manifest} = await seedManifests(book.path, "fixable");
        const original = await readFile(manifest, "utf8");
        const session = await open(MAIN_PROFILE, "yolo", book.id);

        endpoint.script({tool: "project_fix", args: {project: book.name}}, "好");
        await runAnswering(session, () => "allow");
        const refused = (await outcomes(session)).at(-1)!;
        expect(refused).toMatchObject({status: "denied", code: "rule-denied"});
        expect(await readFile(manifest, "utf8")).toBe(original);

        endpoint.script({tool: "project_check", args: {project: book.name}}, "好");
        await runAnswering(session, () => "allow");
        expect((await outcomes(session)).at(-1)).toMatchObject({status: "ok"});
    }, 120_000);
});

/** 别的插件经 `projects.checks` 加进来的一项检查（在线时参与，命令行离线时没有）。 */
function checkPlugin(id: string, implementation: CheckImplementation): PluginDefinition {
    return {id: "test.check-plugin", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        contributions: [{capability: PROJECT_CHECKS_POINT, id, declaration: {title: "测试检查"}}],
        activate: () => ({contributions: {[PROJECT_CHECKS_POINT]: {[id]: implementation}}}),
    })]};
}

describe("插件贡献的检查（输出 28）", () => {
    test("贡献的检查与内置两项一起跑，问题进同一份结果；它抛错只让它自己没跑成，别的照常，状态是 check-failed", async () => {
        const sample = checkPlugin("test.check-plugin.sample", {run: async ({files}) => (await files.stat("notes")) === null ? [] : [{code: "sample-notes", path: "notes", severity: "warning", message: "notes 不该有", fixable: false}]});
        const {book, external} = await world({plugins: [sample]});
        await mkdir(join(book.path, "notes"), {recursive: true});
        const session = await external();
        const found = await session.call("project_check", {project: book.name});
        expect(found.status).toBe("ok");
        expect(codesOf(found)).toEqual(["sample-notes notes"]);
        expect((found.details as {checks: Array<{id: string}>}).checks.map((entry) => entry.id)).toEqual(["nbook.files.manifests", "nbook.projects.identity", "test.check-plugin.sample"]);
        expect(found.text).toContain("测试检查：已查，1 项");
    }, 120_000);

    test("贡献的检查抛错：这一项没跑成（不等于没问题），其余照常", async () => {
        const broken = checkPlugin("test.check-plugin.broken", {run: async () => { throw new Error("坏了"); }});
        const {book, external} = await world({plugins: [broken]});
        await seedManifests(book.path, "fixable");
        const session = await external();
        const result = await session.call("project_check", {project: book.name});
        expect(result).toMatchObject({status: "error", code: "check-failed"});
        expect(codesOf(result)).toEqual(["manifest-unlisted chapters.content/b.md", "manifest-missing chapters.content/gone.md"]);
        expect((result.details as {checks: Array<{id: string; status: string; reason?: string}>}).checks.find((entry) => entry.id === "test.check-plugin.broken")).toMatchObject({status: "failed", reason: "坏了"});
        expect(result.text).toContain("没跑成（坏了）");
    }, 120_000);
});
