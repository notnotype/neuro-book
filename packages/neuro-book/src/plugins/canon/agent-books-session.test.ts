/**
 * 设定工具指明一本书，接真实的 `nbook.agent`（docs/specs/canon/agent-tools.md 输出 27 到 30、验收 7 到 13；
 * docs/specs/agent/permissions.md 输出 8 的限制句）：真实项目子进程与世界服务，真实内核、工具装配与审批流程，模型是本机的假端点
 * （脚本化）。工具层的落点、标注与失败文字在 `agent-books.test.ts` 里直接调工具实现测过；这里只测经过内核才有的部分：参数声明的校验、
 * 审批请求带什么、用户规则怎么拦、子会话继承会话头的作品。
 *
 * 装配照 `agent/permissions.test.ts` 的 `projectWorld` 与 `canon-object.llm.test.ts`：真实项目子进程加真实 `nbook.agent`，再装
 * `nbook.canon` 的服务端入口；场地里有两部作品（短名 `book` 与 `other`），各有两章。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import type {SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {agentBackendPlugin} from "nbook/plugins/agent/backend/plugin";
import {descriptor as agentDescriptor} from "nbook/plugins/agent/plugin";
import {agentKey, MAIN_PROFILE} from "nbook/plugins/agent/shared/contracts";
import type {AgentService} from "nbook/plugins/agent/shared/contracts";
import type {Rule} from "nbook/plugins/agent/shared/permissions";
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
import {createProjectRegistry} from "nbook/server/projects/registry";
import {killSpawnedProjects, projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {startupEnvKey} from "nbook/shared/host";
import {projectsKey} from "nbook/shared/projects";
import type {ProjectsService} from "nbook/shared/projects";

import type {CanonClient} from "./shared/contracts";

import {canonServerPlugin} from "./backend/agent-tools";
import {descriptor as canonDescriptor} from "./plugin";
import {windowOf} from "./testing/harness";
import type {TestWindow} from "./testing/harness";

let root = "";
let endpoint: FakeEndpoint;
const harnesses: ProjectHarness[] = [];
const windows: TestWindow[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-canon", "agent-books-session");
    endpoint = fakeEndpoint();
});
afterEach(async () => {
    endpoint.reset();
    try {
        for (const window of windows.splice(0)) await window.close();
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
const BINDER = `<binder><chapter id="1"/><chapter id="2"/></binder>`;
let counter = 0;

/**
 * 真实项目子进程上的 `nbook.agent` 与 `nbook.canon`：`book` 是场地自带的作品，`other` 在启动前登记（第一次用到才起子进程）。
 * `rules` 是用户层的权限规则。交回场地、Agent 服务、两部作品的 id 与短名；`authorOf` 开一个绑着某部作品的作者窗口（场地关闭时一并关）。
 */
async function world(rules: readonly Rule[] | ((other: {readonly name: string}) => readonly Rule[]) = []) {
    let agent: AgentService | null = null;
    let projects: ProjectsService | null = null;
    const take: PluginDefinition = {id: "test.books-session", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: agentKey}, {key: projectsKey}],
        activate: (context) => {
            agent = context.services.require(agentKey);
            projects = context.services.require(projectsKey);
            return {};
        },
    })]};
    const silent = {error: () => undefined};
    const other = {id: "", name: "", path: ""};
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
            take,
        ],
        // 模型服务不取在线目录：测试不出本机。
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
            other.path = join(caseRoot, "Other");
            await mkdir(stateRoot, {recursive: true});
            await writeFile(join(stateRoot, "settings.json"), JSON.stringify({
                ...localModelSettings(endpoint.baseUrl),
                "nbook.agent/modelRetries": 0,
                "nbook.agent/permissionRules": typeof rules === "function" ? rules(other) : rules,
                "nbook.agent/profileSettings": {[MAIN_PROFILE]: {agents: {added: [MAIN_PROFILE], removed: []}}},
            }));
        },
    });
    harnesses.push(h);
    if (agent === null || projects === null) throw new Error("the test plugin did not activate");
    // 登记表里的书名：已登记清单写“短名（书名）”。
    for (const [id, title] of [[h.project.id, "长夜"], [other.id, "雾港"]] as const) {
        expect(await (projects as ProjectsService).updateMetadata(id, {title})).toMatchObject({ok: true});
    }
    const authorOf = async (reference: string): Promise<TestWindow> => {
        const window = await windowOf(h, `browser-${String(windows.length + 1)}`, `profile-${String(windows.length + 1)}`, [], reference);
        windows.push(window);
        return window;
    };
    /** 建一个会话：`project` 缺省是没有所属作品的（bot 主对话一类），给 id 是绑着那部作品的；审批模式缺省 `yolo`（不问，被拒只能是规则或校验拦的）。 */
    const open = async (project?: string, approval: "ask" | "allow-writes" | "auto" | "yolo" = "yolo"): Promise<SessionApi> => {
        const created = await (agent as AgentService).create({profile: MAIN_PROFILE, ...(project === undefined ? {} : {project})}, {asUser: true});
        if (!created.ok) throw new Error(created.code);
        const changed = await created.value.changeSettings({commandId: cid(), patch: {core: {approvalMode: approval}}});
        if (!changed.ok) throw new Error(changed.code);
        return created.value;
    };
    return {h, agent: agent as AgentService, projects: projects as ProjectsService, book: {id: h.project.id, name: h.project.name}, other, authorOf, open};
}

/** 这本书的改动记录里 Agent 写的修订（场地建库时作者那边另有一条系统的“章序调整”）：标题与写入的会话。 */
async function agentRevisions(window: {readonly canon: CanonClient}): Promise<Array<{title: string; session: string}>> {
    const read = await window.canon.call("revisions", {});
    if (!read.ok) throw new Error(JSON.stringify(read.failure));
    return read.value.items.flatMap((item) => (item.by.kind === "agent" ? [{title: item.title, session: item.by.session}] : []));
}

interface Outcome {
    readonly tool: string;
    readonly status: string;
    readonly code?: string;
    readonly text: string;
    readonly details?: {readonly sessionId?: string; readonly revision?: string};
}
/** 会话日志里的工具结果，按调用的先后。 */
const outcomes = async (session: SessionApi): Promise<Outcome[]> => (await session.path()).filter((event) => event.type === "toolResult").map((event) => event.data as unknown as Outcome);

/** 模型调一次工具再说“好”；交回这次的工具结果。 */
async function call(session: SessionApi, tool: string, args: Readonly<Record<string, unknown>>): Promise<Outcome> {
    const before = (await outcomes(session)).length;
    endpoint.script({tool, args}, "好");
    await run(session);
    return (await outcomes(session))[before]!;
}

/** 发一句话，等这次运行收口。 */
async function run(session: SessionApi, text = "做"): Promise<void> {
    const sent = await session.send({commandId: cid(), input: {text}});
    if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
    await session.waitRun(sent.value.runId);
}

/** 审批请求里测试要看的几项（日志事件 `interactionRequested` 的 `request`）。 */
interface Asked {
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
    readonly remember?: unknown;
}

/**
 * 发一句话，每来一个审批请求就交给 `decide` 答复，直到这次运行收口；交回这次问过的请求，按先后。
 * 答复的是这次发话之后才有的请求（之前问过的不再答）。
 */
async function runAnswering(session: SessionApi, decide: (asked: Asked) => "allow" | "deny" | "allow-session"): Promise<Asked[]> {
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

describe("两类会话都装得起来", () => {
    test("没有所属作品的会话与绑着作品的会话各建一个，模型都拿得到四个设定工具", async () => {
        const {book, open} = await world();
        const loose = await open();
        const bound = await open(book.id);
        endpoint.script("好", "好");
        await run(loose);
        await run(bound);
        expect((await loose.snapshot()).header.project).toBeUndefined();
        expect((await bound.snapshot()).header.project).toBe(book.id);
        for (const request of endpoint.requests) expect(request.tools).toEqual(expect.arrayContaining(["canon_lookup", "canon_tree", "canon_read", "canon_write"]));
        expect(endpoint.requests).toHaveLength(2);
    }, 90_000);
});

const person = (name: string, extra: Readonly<Record<string, unknown>> = {}) => ({title: `建${name}`, edits: [{op: "create", name, kind: "人物"}], ...extra});
const firstLine = (outcome: Outcome): string => outcome.text.split("\n")[0]!;

describe("没有所属作品的会话（验收 7）", () => {
    test("带 project 读写别的书：写入落在那本书、写入者是这个会话，读取第一行标作品；漏写 project 在内核的参数校验就被拒（invalid-arguments），文字指出缺 project、不含项目 id", async () => {
        const {book, other, open, authorOf} = await world();
        const session = await open();

        const refused = await call(session, "canon_lookup", {names: ["星瑕"]});
        expect(refused).toMatchObject({status: "error", code: "invalid-arguments"});
        expect(refused.text).toContain("project");
        for (const id of [book.id, other.id]) expect(refused.text).not.toContain(id);
        // 不列已登记的作品：短名与书名也不在里面（模型不该从这句话里读到有哪些书可选）。
        for (const name of [book.name, other.name]) expect(refused.text).not.toMatch(new RegExp(`(?<![\\w.])${name}(?![\\w.])`, "u"));
        for (const title of ["雾港", "长夜"]) expect(refused.text).not.toContain(title);
        expect(await call(session, "canon_write", person("漏写"))).toMatchObject({status: "error", code: "invalid-arguments"});

        const written = await call(session, "canon_write", person("星瑕", {project: other.name}));
        expect(written.status).toBe("ok");
        expect(written.text).toStartWith("作品：other｜已写入：");
        const read = await call(session, "canon_read", {project: other.id, entry: "星瑕"});
        expect(read.status).toBe("ok");
        expect(firstLine(read)).toStartWith("作品：other｜位置：");

        expect(await agentRevisions(await authorOf(other.name))).toEqual([{title: "建星瑕", session: session.id}]);
        expect(await agentRevisions(await authorOf(book.name))).toEqual([]);
    }, 90_000);
});

describe("没有所属作品的会话漏写 project 不先审批（permissions.md 输出 29，验收 21）", () => {
    /** 日志里问过的审批请求数。 */
    const asks = async (session: SessionApi): Promise<number> => (await session.path()).filter((event) => event.type === "interactionRequested").length;

    test("ask 下四个设定工具都在批准之前被拒：写、读、看树、查名字漏写 project 都是 invalid-arguments，一次都没问用户，没有写入", async () => {
        const {book, other, open, authorOf} = await world();
        const session = await open(undefined, "ask");
        for (const [tool, args] of [["canon_write", person("漏写")], ["canon_read", {entry: "x"}], ["canon_tree", {}], ["canon_lookup", {names: ["x"]}]] as const) {
            expect(await call(session, tool, args), tool).toMatchObject({status: "error", code: "invalid-arguments"});
        }
        expect(await asks(session)).toBe(0);
        // 真实内核告诉模型的是带 +book 的版本：没有所属作品的会话与有所属作品的会话工具集不同，版本号是它们的区别。
        expect((await toolVersions(session)).get("nbook.canon.write")).toBe("4+book");
        // 补上 project 之后才走到审批：模型据拒绝的文字补参数重试，用户只被问这一次。
        const asked = await runAnsweringTool(session, "canon_write", person("补上", {project: other.name}));
        expect(asked).toEqual([expect.objectContaining({tool: "nbook.canon.write"})]);
        expect(await asks(session)).toBe(1);
        expect(await agentRevisions(await authorOf(other.name))).toEqual([{title: "建补上", session: session.id}]);
        expect(await agentRevisions(await authorOf(book.name))).toEqual([]);
    }, 90_000);

    test("经 eval 的嵌套调用同样：canon.edit 漏写 project 抛 invalid-arguments，嵌套的写入不单独问用户、没有写入", async () => {
        const {book, other, open, authorOf} = await world();
        const session = await open(undefined, "ask");
        const code = [
            "let seen;",
            "try { await canon.edit({title: '漏写', edits: [{op: 'create', name: '漏写', kind: '人物'}]}); seen = '没拦' }",
            "catch (e) { seen = [e.name, e.code].join('/') }",
            "seen",
        ].join("\n");
        // eval 自己要批准（它是 exec 级）；嵌套的写入漏写 project，没到批准就被拒，所以只问这一次。
        endpoint.script({tool: "eval", args: {code}}, "好");
        const asked = await runAnswering(session, () => "allow");
        expect(asked.map((item) => item.tool)).toEqual(["nbook.agent.eval"]);
        expect((await outcomes(session)).at(-1)).toMatchObject({status: "ok"});
        expect((await outcomes(session)).at(-1)!.text).toContain("ToolCallError/invalid-arguments");
        for (const name of [book.name, other.name]) expect(await agentRevisions(await authorOf(name))).toEqual([]);
    }, 90_000);

    test("有所属作品的会话里声明不变：不写 project 照常问用户、写入落在所属的书", async () => {
        const {book, open, authorOf} = await world();
        const session = await open(book.id, "ask");
        const asked = await runAnsweringTool(session, "canon_write", person("本书的"));
        expect(asked).toHaveLength(1);
        expect(await agentRevisions(await authorOf(book.name))).toEqual([{title: "建本书的", session: session.id}]);
        // 真实内核记下的工具集：有所属作品的会话告诉模型的是原声明的版本（没有 +book），整段会话里没有 tools-changed 提醒。
        const announced = await toolVersions(session);
        expect(announced.get("nbook.canon.write")).toBe("4");
        expect(await toolsChangedNotices(session)).toEqual([]);
    }, 90_000);
});

/** 会话日志里最后一次告诉模型的工具集（`toolsAnnounced`）：工具 id 到声明版本。 */
async function toolVersions(session: SessionApi): Promise<Map<string, string>> {
    const events = (await session.path()).filter((event) => event.type === "toolsAnnounced");
    const last = events.at(-1)?.data as {tools: ReadonlyArray<{id: string; version: string}>} | undefined;
    return new Map((last?.tools ?? []).map((tool) => [tool.id, tool.version]));
}
/** 会话日志里的 `tools-changed` 提醒。 */
async function toolsChangedNotices(session: SessionApi): Promise<unknown[]> {
    return (await session.path()).filter((event) => event.type === "notice" && (event.data as {code?: string}).code === "tools-changed");
}

/** 模型调一次 `tool`，每个审批请求都批准；交回这次问过的请求。 */
async function runAnsweringTool(session: SessionApi, tool: string, args: Readonly<Record<string, unknown>>): Promise<Asked[]> {
    endpoint.script({tool, args}, "好");
    return runAnswering(session, () => "allow");
}

describe("绑着作品的会话指别的书（验收 8）", () => {
    test("不写 project 落在所属的书，写别的书的短名落在那本书；写没登记的名字得 unknown-project，文字不含项目 id", async () => {
        const {book, other, open, authorOf} = await world();
        const session = await open(book.id);

        const mine = await call(session, "canon_write", person("甲"));
        expect(mine.text).toStartWith("作品：book｜已写入：");
        const theirs = await call(session, "canon_write", person("乙", {project: other.name}));
        expect(theirs.text).toStartWith("作品：other｜已写入：");
        const plain = await call(session, "canon_read", {entry: "甲"});
        expect(firstLine(plain)).toStartWith("位置：");

        const unknown = await call(session, "canon_lookup", {project: "没有这本", names: ["甲"]});
        expect(unknown).toMatchObject({status: "error", code: "unknown-project"});
        expect(unknown.text).toContain("没有叫“没有这本”的作品");
        for (const id of [book.id, other.id]) expect(unknown.text).not.toContain(id);

        expect(await agentRevisions(await authorOf(book.name))).toEqual([{title: "建甲", session: session.id}]);
        expect(await agentRevisions(await authorOf(other.name))).toEqual([{title: "建乙", session: session.id}]);
    }, 90_000);

    test("project 写成空串或非字符串：内核按参数声明拒收（invalid-arguments），不回落所属的书，没有写入（验收 11）", async () => {
        const {book, open, authorOf} = await world();
        const session = await open(book.id);
        for (const given of ["", 3]) {
            const refused = await call(session, "canon_write", person("不该有", {project: given}));
            expect(refused, String(given)).toMatchObject({status: "error", code: "invalid-arguments"});
        }
        expect(await agentRevisions(await authorOf(book.name))).toEqual([]);
    }, 90_000);
});

describe("审批（验收 12）", () => {
    test("ask：写别的书停在审批上，请求的参数里有 project；拒绝后没有写入", async () => {
        const {book, other, open, authorOf} = await world();
        const session = await open(book.id, "ask");
        endpoint.script({tool: "canon_write", args: person("甲", {project: other.name})}, "好");
        const sent = await session.send({commandId: cid(), input: {text: "做"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        const asked = async () => (await session.path()).find((event) => event.type === "interactionRequested");
        await waitUntil("等审批", async () => (await asked()) !== undefined);
        const data = (await asked())!.data as unknown as {id: string; request: {tool: string; args: {project?: unknown}}};
        expect(data.request.tool).toBe("nbook.canon.write");
        expect(data.request.args.project).toBe(other.name);
        expect((await session.resolve({commandId: cid(), id: data.id, decision: "deny"})).ok).toBe(true);
        await session.waitRun(sent.value.runId);
        expect((await outcomes(session)).at(-1)).toMatchObject({status: "denied", code: "user-denied"});
        expect(await agentRevisions(await authorOf(other.name))).toEqual([]);
    }, 90_000);

    test("auto：发给审批模型的请求里 pending_action.subjects 是写的那本书；不带 project 的调用没有 subjects", async () => {
        const {book, other, open} = await world();
        const session = await open(book.id, "auto");
        const allow = {tool: "submit_verdict", args: {decision: "allow", reason: "用户要的"}};
        /** 发给审批模型的请求：用户消息是一段 JSON 文字（`agent/auto-review.test.ts` 同一种读法）。 */
        const reviewed = (): Array<{pending_action: {args: Record<string, unknown>; subjects?: unknown}}> => endpoint.requests
            .filter((request) => request.tools.includes("submit_verdict"))
            .map((request) => {
                const content = request.messages.findLast((message) => message.role === "user")!.content as Array<{text: string}>;
                return JSON.parse(content.map((part) => part.text).join(""));
            });

        endpoint.script({tool: "canon_write", args: person("乙", {project: other.name})}, allow, "好");
        await run(session);
        expect((await outcomes(session)).at(-1)).toMatchObject({status: "ok"});
        expect(reviewed()).toHaveLength(1);
        expect(reviewed()[0]!.pending_action.subjects).toEqual([{kind: "project", value: other.name}]);
        expect(reviewed()[0]!.pending_action.args.project).toBe(other.name);

        endpoint.script({tool: "canon_write", args: person("甲")}, allow, "好");
        await run(session);
        expect((await outcomes(session)).at(-1)).toMatchObject({status: "ok"});
        expect(reviewed()).toHaveLength(2);
        expect(reviewed()[1]!.pending_action).not.toHaveProperty("subjects");
    }, 90_000);

    test("用户层的 subject 规则：写乙书得 rule-denied、没有写入；写甲书不受影响；读乙书不受影响", async () => {
        const rule = (other: {readonly name: string}): Rule[] => [{tool: "nbook.canon.write", when: {type: "subject", kind: "project", glob: other.name}, action: "deny"}];
        const {book, other, open, authorOf} = await world(rule);
        const session = await open(book.id);
        expect(await call(session, "canon_write", person("乙", {project: other.name}))).toMatchObject({status: "denied", code: "rule-denied"});
        expect((await call(session, "canon_write", person("甲"))).status).toBe("ok");
        expect((await call(session, "canon_lookup", {project: other.name, names: ["乙"]})).status).toBe("ok");
        expect(await agentRevisions(await authorOf(other.name))).toEqual([]);
        expect(await agentRevisions(await authorOf(book.name))).toEqual([{title: "建甲", session: session.id}]);
    }, 90_000);
});

describe("子会话继承（验收 13）", () => {
    test("绑甲书的会话派出的子会话不写 project 读到甲书；没有所属作品的会话派出的子会话漏写 project 得 invalid-arguments", async () => {
        const {agent, book, open} = await world();
        const parent = await open(book.id);
        expect((await call(parent, "canon_write", person("甲"))).status).toBe("ok");

        /** 父会话派一个子会话（子会话的回复按派它时的 prompt 取），交回子会话在日志里的第一个工具结果。 */
        const childResult = async (session: SessionApi, prompt: string, args: Readonly<Record<string, unknown>>): Promise<{readonly header: {readonly project?: string}; readonly outcome: Outcome}> => {
            endpoint.scriptFor(prompt, {tool: "canon_lookup", args}, "查完了");
            endpoint.script({tool: "agent_spawn", args: {profile: MAIN_PROFILE, prompt}}, "好");
            await run(session);
            const spawned = (await outcomes(session)).findLast((item) => item.tool === "nbook.agent.spawn")!;
            const child = agent.session(spawned.details!.sessionId!);
            return {header: (await child.snapshot()).header, outcome: (await outcomes(child))[0]!};
        };

        const inherited = await childResult(parent, "查本书的甲", {names: ["甲"]});
        expect(inherited.header.project).toBe(book.id);
        expect(inherited.outcome.status).toBe("ok");
        expect(inherited.outcome.text).toContain("「甲」");

        const loose = await childResult(await open(), "查没有所属作品的", {names: ["甲"]});
        expect(loose.header.project).toBeUndefined();
        expect(loose.outcome).toMatchObject({status: "error", code: "invalid-arguments"});
    }, 90_000);
});

describe("作品层规则文件的缺口（已知限制，permissions.md 输出 8）", () => {
    test("乙书的 .nbook/permissions.json 里按工具名的拒绝规则：绑乙书的会话写乙书被拒，绑甲书的会话带 project 写乙书照样成功", async () => {
        const {book, other, open, authorOf} = await world();
        await mkdir(join(other.path, ".nbook"), {recursive: true});
        await writeFile(join(other.path, ".nbook", "permissions.json"), JSON.stringify([{tool: "nbook.canon.write", action: "deny"}]));

        // 对照：规则本身有效，绑乙书的会话直接写乙书被它拦下。
        const own = await open(other.id);
        expect(await call(own, "canon_write", person("本书写"))).toMatchObject({status: "denied", code: "rule-denied"});

        // 现状：作品层的规则文件只读会话所属作品那本，带 project 写乙书时读不到乙书的规则。以后补上读目标书的规则时，这条与 Spec 一起改。
        const session = await open(book.id);
        const written = await call(session, "canon_write", person("绕过", {project: other.name}));
        expect(written.status).toBe("ok");
        expect(written.text).toStartWith("作品：other｜已写入：");
        expect(await agentRevisions(await authorOf(other.name))).toEqual([{title: "建绕过", session: session.id}]);
    }, 90_000);
});

describe("经真实 eval 的 canon 对象（验收 11、12、14；输出 15、27、30）", () => {
    /** 模型调一次 eval 跑 `code`；交回这次的工具结果（`text` 是代码最后一个表达式的值）。 */
    const evaluated = (session: SessionApi, code: string): Promise<Outcome> => call(session, "eval", {code});
    /** 代码里建一个人物的 `canon.edit` 参数；`project` 缺省不写。 */
    const creating = (name: string, project?: string): string => `{${project === undefined ? "" : `project: ${JSON.stringify(project)}, `}title: '建${name}', edits: [{op: 'create', name: '${name}', kind: '人物'}]}`;

    test("project 写成空串或非字符串：六个方法都抛 ToolCallError（code 是 invalid-arguments、没有 details），没有写入、不落到所属的书", async () => {
        const {book, other, open, authorOf} = await world();
        const session = await open(book.id);
        const code = [
            "const methods = {query: {}, get: {entry: 'x'}, schema: {}, history: {}, edit: {title: '不该写', edits: [{op: 'create', name: '不该有', kind: '人物'}]}, revert: {revision: 'x'}};",
            "const shapes = new Set(), thrown = new Set();",
            "for (const [method, args] of Object.entries(methods)) for (const given of ['', 3, null]) {",
            "  try { await canon[method]({...args, project: given}); shapes.add('没抛') }",
            "  catch (e) { shapes.add([e.name, e.status, e.code, e.details === undefined].join('/')); thrown.add(method) }",
            "}",
            "JSON.stringify({shapes: [...shapes], thrown: [...thrown]})",
        ].join("\n");
        const outcome = await evaluated(session, code);
        expect(outcome.status).toBe("ok");
        // 六个方法、三种写法（空串、数、null）全部抛同一种错：没有一个调用被放过。
        expect(JSON.parse(outcome.text)).toEqual({shapes: ["ToolCallError/error/invalid-arguments/true"], thrown: ["query", "get", "schema", "history", "edit", "revert"]});
        for (const name of [book.name, other.name]) expect(await agentRevisions(await authorOf(name))).toEqual([]);
    }, 90_000);

    test("嵌套调用写了 project：auto 下发给审批模型的判定对象是写的那本书、不写没有；用户层 subject 规则让代码里写乙书的 canon.edit 得 rule-denied，写甲书与读乙书不受影响", async () => {
        const rule = (other: {readonly name: string}): Rule[] => [{tool: "nbook.canon.edit", when: {type: "subject", kind: "project", glob: other.name}, action: "deny"}];
        const allow = {tool: "submit_verdict", args: {decision: "allow", reason: "用户要的"}};
        /** 发给审批模型的请求里的待批动作（`agent/auto-review.test.ts` 同一种读法）：只看嵌套的 canon.edit。 */
        const reviewedEdits = (): Array<{args: Record<string, unknown>; subjects?: unknown}> => endpoint.requests
            .filter((request) => request.tools.includes("submit_verdict"))
            .map((request) => {
                const content = request.messages.findLast((message) => message.role === "user")!.content as Array<{text: string}>;
                return (JSON.parse(content.map((part) => part.text).join("")) as {pending_action: {tool: string; args: Record<string, unknown>; subjects?: unknown}}).pending_action;
            })
            .filter((action) => action.tool === "nbook.canon.edit");

        const auto = await world();
        const session = await auto.open(auto.book.id, "auto");
        // eval 自己也交审批模型一次，嵌套的 canon.edit 再一次：两次都放行。
        endpoint.script({tool: "eval", args: {code: `typeof await canon.edit(${creating("乙", auto.other.name)})`}}, allow, allow, "好");
        await run(session);
        expect((await outcomes(session)).at(-1)).toMatchObject({status: "ok", text: "object"});
        expect(reviewedEdits().map((action) => action.subjects)).toEqual([[{kind: "project", value: auto.other.name}]]);
        endpoint.script({tool: "eval", args: {code: `typeof await canon.edit(${creating("甲")})`}}, allow, allow, "好");
        await run(session);
        expect((await outcomes(session)).at(-1)).toMatchObject({status: "ok", text: "object"});
        expect(reviewedEdits()).toHaveLength(2);
        expect(reviewedEdits()[1]).not.toHaveProperty("subjects");

        const {book, other, open, authorOf} = await world(rule);
        const ruled = await open(book.id);
        const code = [
            "const seen = [];",
            `try { await canon.edit(${creating("乙", other.name)}); seen.push('没拦') } catch (e) { seen.push([e.name, e.status, e.code]) }`,
            `seen.push(typeof await canon.edit(${creating("甲")}));`,
            `seen.push(typeof await canon.query({project: ${JSON.stringify(other.name)}}));`,
            "JSON.stringify(seen)",
        ].join("\n");
        const outcome = await evaluated(ruled, code);
        expect(JSON.parse(outcome.text)).toEqual([["ToolCallError", "denied", "rule-denied"], "object", "object"]);
        expect(await agentRevisions(await authorOf(other.name))).toEqual([]);
        expect(await agentRevisions(await authorOf(book.name))).toEqual([{title: "建甲", session: ruled.id}]);
    }, 120_000);

    test("ask 下“本会话都批准”记整个工具、不按 project 区分：批准了写乙书的 canon.edit，写甲书的 canon.edit 不再问；别的工具（canon.revert）仍问", async () => {
        const {book, other, open, authorOf} = await world();
        const session = await open(book.id, "ask");
        /** eval 本身的审批不能记（permissions.md），嵌套的写入可以记整个工具。 */
        const answer = (asked: Asked) => (asked.tool === "nbook.canon.edit" ? "allow-session" : "allow");
        const evalRun = async (code: string): Promise<string[]> => {
            endpoint.script({tool: "eval", args: {code}}, "好");
            return (await runAnswering(session, answer)).map((asked) => asked.tool);
        };

        const first = await evalRun(`typeof await canon.edit(${creating("乙", other.name)})`);
        expect(first).toEqual(["nbook.agent.eval", "nbook.canon.edit"]);
        expect((await outcomes(session)).at(-1)).toMatchObject({status: "ok", text: "object"});

        const second = await evalRun(`const made = await canon.edit(${creating("甲")}); typeof made.revision`);
        expect(second).toEqual(["nbook.agent.eval"]);
        const third = await evalRun(`const made = await canon.edit(${creating("丙", book.name)}); typeof (await canon.revert({revision: made.revision})).revision`);
        expect(third).toEqual(["nbook.agent.eval", "nbook.canon.revert"]);

        expect(await agentRevisions(await authorOf(other.name))).toEqual([{title: "建乙", session: session.id}]);
        const titles = (await agentRevisions(await authorOf(book.name))).map((item) => item.title);
        expect(titles).toHaveLength(3);
        expect(titles).toEqual(expect.arrayContaining(["建甲", "建丙"]));
        expect(titles.filter((title) => title.startsWith("还原"))).toHaveLength(1);
    }, 120_000);

    test("docs://eval/canon.md：对象的说明写明每个方法都可以写 project，六个方法的签名各带它的说明", async () => {
        const {book, open} = await world();
        const session = await open(book.id);
        const code = [
            "let doc = '', offset = 1;",
            "for (;;) { const page = await tool.read({path: 'docs://eval/canon.md', offset}); doc += page.content; if (!page.more) break; offset = page.next }",
            "const section = (method) => { const from = doc.indexOf('### canon.' + method); const to = doc.indexOf('### canon.', from + 1); return doc.slice(from, to < 0 ? undefined : to) };",
            "JSON.stringify({object: doc.includes('每个方法都可以写 `project`') && doc.includes('读写别的书时每次都写'), methods: ['query', 'get', 'schema', 'history', 'edit', 'revert'].map((method) => [method, section(method).includes('project?: string') && section(method).includes('哪本书：作品的短名')])})",
        ].join("\n");
        const outcome = await evaluated(session, code);
        expect(JSON.parse(outcome.text)).toEqual({object: true, methods: ["query", "get", "schema", "history", "edit", "revert"].map((method) => [method, true])});
    }, 90_000);
});
