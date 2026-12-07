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
    test("带 project 读写别的书：写入落在那本书、写入者是这个会话，读取第一行标作品；漏写 project 得 no-project，文字不含项目 id", async () => {
        const {book, other, open, authorOf} = await world();
        const session = await open();

        const refused = await call(session, "canon_lookup", {names: ["星瑕"]});
        expect(refused).toMatchObject({status: "error", code: "no-project"});
        expect(refused.text).toContain("other（");
        for (const id of [book.id, other.id]) expect(refused.text).not.toContain(id);
        expect(await call(session, "canon_write", person("漏写"))).toMatchObject({status: "error", code: "no-project"});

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
    test("绑甲书的会话派出的子会话不写 project 读到甲书；没有所属作品的会话派出的子会话得 no-project", async () => {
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
        expect(loose.outcome).toMatchObject({status: "error", code: "no-project"});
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
