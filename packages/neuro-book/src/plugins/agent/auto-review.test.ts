/**
 * `auto` 接上真实内核（docs/specs/agent/permissions.md 输出 19–21、26、27，验收 11、18）：本机模型端点按顺序答对话请求与审批请求，看工具结果、
 * 审批事项、`toolStarted.approval` 的来源与发出去的请求。验收 18 要有主项目的会话：那一组用真实项目子进程（`server/testing/projects`）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {defineProfile} from "@notnotype/nb-harness/kernel";
import type {SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import type {ApprovalCause} from "@notnotype/nb-harness/kit/shapes";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {modelsBackendPlugin} from "nbook/plugins/models/backend/plugin";
import {networkBackendPlugin} from "nbook/plugins/network/backend/plugin";
import {descriptor as networkDescriptor} from "nbook/plugins/network/plugin";
import {descriptor as modelsDescriptor} from "nbook/plugins/models/plugin";
import {settingsBackendPlugin} from "nbook/plugins/settings/backend/plugin";
import {descriptor as settingsDescriptor} from "nbook/plugins/settings/plugin";
import {killSpawnedProjects, projectHarness} from "nbook/server/testing/projects";
import {startupEnvKey} from "nbook/shared/host";

import {agentBackendPlugin} from "./backend/plugin";
import {descriptor as agentDescriptor} from "./plugin";
import {agentKey, MAIN_PROFILE} from "./shared/contracts";
import type {AgentService} from "./shared/contracts";
import type {Rule} from "./shared/permissions";
import {agentProfile} from "./shared/points";
import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import type {FakeEndpoint, Scripted} from "./testing/endpoint";
import {agentWorld} from "./testing/world";
import type {AgentWorld} from "./testing/world";

let root = "";
let endpoint: FakeEndpoint;
let counter = 0;
const worlds: AgentWorld[] = [];
/** 端点记下全部请求：只看这个测试之后的。 */
let seenBefore = 0;

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "auto-review");
    endpoint = fakeEndpoint();
});
afterEach(async () => {
    endpoint.reset();
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    endpoint.stop();
    killSpawnedProjects();
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const cid = () => crypto.randomUUID();
const allow: Scripted = {tool: "submit_verdict", args: {decision: "allow", reason: "用户要的"}};
const escalate = (reason: string): Scripted => ({tool: "submit_verdict", args: {decision: "escalate", reason}});

async function open(rules: readonly Rule[] = []): Promise<SessionApi> {
    counter += 1;
    seenBefore = endpoint.requests.length;
    // 不重发：失败的请求一次就交回，不等退避。
    const w = await agentWorld(join(root, `w${String(counter)}`), {userSettings: {...localModelSettings(endpoint.baseUrl), "nbook.agent/permissionRules": rules, "nbook.agent/modelRetries": 0}});
    worlds.push(w);
    const created = await w.service.create({profile: MAIN_PROFILE});
    if (!created.ok) throw new Error(created.code);
    await created.value.changeSettings({commandId: cid(), patch: {core: {approvalMode: "auto"}}});
    return created.value;
}

async function send(session: SessionApi, text: string): Promise<string> {
    const sent = await session.send({commandId: cid(), input: {text}});
    if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
    return sent.value.runId;
}
const results = async (session: SessionApi) => (await session.path()).filter((event) => event.type === "toolResult").map((event) => event.data as unknown as {status: string; code?: string});
const approvalRequests = (session: SessionApi) => session.path().then((events) => events.filter((event) => event.type === "modelStarted" && (event.data as {purpose?: string}).purpose === "approval"));
const reviewPrompts = () => endpoint.requests.slice(seenBefore).filter((request) => request.tools.includes("submit_verdict"));
const promptText = (index: number): string => JSON.stringify(reviewPrompts()[index]!.messages);

/** 等审批事项出现，交回它的请求（原因串与来源）。 */
async function askedRequest(session: SessionApi): Promise<{readonly reason?: string; readonly cause?: ApprovalCause; readonly remember?: unknown}> {
    const asked = async () => (await session.path()).find((event) => event.type === "interactionRequested");
    await waitUntil("等审批", async () => (await asked()) !== undefined);
    return ((await asked())!.data as unknown as {request: {reason?: string; cause?: ApprovalCause; remember?: unknown}}).request;
}

/** 日志里每次顶层调用的放行记录（`toolStarted.approval`），按调用的先后。 */
const approvals = async (session: SessionApi) => (await session.path()).filter((event) => event.type === "toolStarted").map((event) => (event.data as {approval?: unknown}).approval);

describe("问审批模型（输出 19、21）", () => {
    test("答放行才放行；强制调用判定工具；请求进日志", async () => {
        const session = await open();
        endpoint.script({tool: "shell", args: {command: "touch a"}}, allow, "好");
        await session.waitRun(await send(session, "建个文件"));
        expect((await results(session)).at(-1)?.status).toBe("ok");
        expect(await approvals(session)).toEqual([{by: "mode:auto", cause: {kind: "reviewer", outcome: "allowed"}}]);
        expect(reviewPrompts()).toHaveLength(1);
        expect(reviewPrompts()[0]!.options.toolChoice).toMatchObject({function: {name: "submit_verdict"}});
        expect(await approvalRequests(session)).toHaveLength(1);
    });

    test.each<[string, Scripted]>([
        ["答了文字，没调工具", "可以放行"],
        ["判定不在枚举里", {tool: "submit_verdict", args: {decision: "yes", reason: "好"}}],
        ["多了字段", {tool: "submit_verdict", args: {decision: "allow", reason: "好", risk: "low"}}],
        ["一次调了两个", {tools: [{tool: "submit_verdict", args: {decision: "allow", reason: "好"}}, {tool: "submit_verdict", args: {decision: "allow", reason: "好"}}]}],
        ["模型失败", {status: 400}],
    ])("%s：询问用户，不放行", async (_name, reply) => {
        const session = await open();
        endpoint.script({tool: "shell", args: {command: "touch a"}}, reply);
        void send(session, "建个文件");
        // 判定没出来：来源写 `failed`，不带原因串（界面按来源写为什么问，输出 27）。
        const request = await askedRequest(session);
        expect(request.cause).toEqual({kind: "reviewer", outcome: "failed"});
        expect(request.reason).toBeUndefined();
        expect(await results(session)).toEqual([]);
    });

});

describe("哪些调用到不了模型（输出 19）", () => {
    test("读与自有目录里的写：直接放行，来源分别是 read 与 own", async () => {
        const session = await open();
        endpoint.script({tool: "write", args: {path: "session://a.md", content: "x"}}, {tool: "write", args: {path: "tmp://b.md", content: "x"}}, {tool: "read", args: {path: "session://a.md"}}, "好");
        await session.waitRun(await send(session, "看一下"));
        expect((await results(session)).map((item) => item.status)).toEqual(["ok", "ok", "ok"]);
        expect(await approvals(session)).toEqual([
            {by: "mode:scratch", cause: {kind: "own"}},
            {by: "mode:scratch", cause: {kind: "own"}},
            {by: "mode:read", cause: {kind: "read"}},
        ]);
        expect(reviewPrompts()).toHaveLength(0);
    });

    test("shell 不判只读、不算只写自有目录：ls 与重定向到临时目录的命令都交审批模型（permissions.md 输出 16，验收 10）", async () => {
        const session = await open();
        endpoint.script({tool: "shell", args: {command: "ls"}}, allow, {tool: "shell", args: {command: "cat a.md > tmp://x"}}, allow, "好");
        await session.waitRun(await send(session, "看一下"));
        const reviewed = {by: "mode:auto", cause: {kind: "reviewer", outcome: "allowed"}};
        expect(await approvals(session)).toEqual([reviewed, reviewed]);
        expect(reviewPrompts()).toHaveLength(2);
    });

    test("用户设置的写一律问用户：模型放行不了", async () => {
        const session = await open();
        endpoint.script({tool: "write", args: {path: "user://notes.md", content: "x"}});
        void send(session, "记一下");
        const request = await askedRequest(session);
        expect(request.reason).toBeUndefined();
        expect(request.cause).toEqual({kind: "confirm-writes"});
        expect(request.remember).toBe(false);
        expect(reviewPrompts()).toHaveLength(0);
    });

    test("验收 11：宿主写的子目录不是自有目录，要问审批模型；模型放行了，写照样被资源层拒绝", async () => {
        const session = await open();
        endpoint.script({tool: "write", args: {path: "session://artifacts/x.md", content: "x"}}, allow, "好");
        await session.waitRun(await send(session, "写一份"));
        expect(reviewPrompts()).toHaveLength(1);
        expect(await results(session)).toEqual([expect.objectContaining({status: "error", code: "permission-denied"})]);
    });

    test("没有主项目的会话 autoWrites 为空：写入工具经全局地址写作品（projects://…）不算免问写，问一次审批模型", async () => {
        const session = await open();
        endpoint.script({tool: "write", args: {path: "projects://some-work/a.md", content: "x"}}, allow, "好");
        await session.waitRun(await send(session, "写到作品里"));
        expect(reviewPrompts()).toHaveLength(1);
        expect(await approvals(session)).toEqual([{by: "mode:auto", cause: {kind: "reviewer", outcome: "allowed"}}]);
    });
});

describe("有主项目时的免问写（输出 19，验收 18）", () => {
    const PROFILE = "test.auto-review.edit";
    const TOOLS = ["nbook.agent.read", "nbook.agent.edit"];

    /** 带多文件 `edit`（hashline）的 Profile；交出 Agent 服务。 */
    function testPlugin(take: (agent: AgentService) => void): PluginDefinition {
        const profile = agentProfile(PROFILE, {name: PROFILE, description: "测试用", tools: {required: TOOLS, optional: []}});
        return {id: "test.auto-review", entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup", profile.activationEvent],
            contributions: [profile.contribution],
            dependencies: [{key: agentKey}],
            activate: (context) => {
                take(context.services.require(agentKey));
                return {contributions: {"agent.profiles": {[PROFILE]: defineProfile({id: PROFILE, version: "1", name: PROFILE, description: "测试用", system: "测试。", tools: {required: TOOLS}})}}};
            },
        })]};
    }

    const headerTag = (text: string): string => /#([0-9A-F]{4})\]/u.exec(text)?.[1] ?? "";
    const hashline = (address: string, tag: string, body: string) => `[${address}#${tag}]\n${body}\n`;

    test("会话与作品混写不发模型请求、来源 auto-writes；只写会话是 own；换成宿主写的子目录发一次请求", async () => {
        seenBefore = endpoint.requests.length;
        let agent: AgentService | null = null;
        const silent = {error: () => undefined};
        const h = await projectHarness(join(root, "project"), {
            plugins: [
                createDiagnosticsPlugin({location: "server", store: createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
                definitionAt("server", settingsDescriptor, settingsBackendPlugin),
                definitionAt("server", filesDescriptor, filesBackendPlugin),
                definitionAt("server", networkDescriptor, networkBackendPlugin),
                definitionAt("server", modelsDescriptor, modelsBackendPlugin),
                definitionAt("server", agentDescriptor, agentBackendPlugin),
                testPlugin((a) => {
                    agent = a;
                }),
            ],
            // 模型服务不取在线目录：测试不出本机。
            capabilities: [{id: "host.startup-env", key: startupEnvKey, create: () => ({env: {NBOOK_MODELS_CATALOG_URL: ""}})}],
            prepare: async ({stateRoot}) => {
                await mkdir(stateRoot, {recursive: true});
                await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(endpoint.baseUrl), "nbook.agent/modelRetries": 0}));
            },
        });
        try {
            const created = await agent!.create({profile: PROFILE, project: h.project.id}, {asUser: true});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            await session.changeSettings({commandId: cid(), patch: {core: {approvalMode: "auto"}}});
            const home = join(h.stateRoot, "agent", "sessions", session.id, "home");
            await mkdir(home, {recursive: true});
            await writeFile(join(home, "a.md"), "一\n");
            await writeFile(join(h.project.path, "b.md"), "甲\n");

            // 先读两个文件拿行锚（读不问）。
            endpoint.script({tool: "read", args: {path: "session://a.md"}}, {tool: "read", args: {path: "project://b.md"}}, "好");
            await session.waitRun(await send(session, "读"));
            const read = (await session.path()).filter((event) => event.type === "toolResult").map((event) => (event.data as {text: string}).text);
            const [tagA, tagB] = [headerTag(read[0]!), headerTag(read[1]!)];

            endpoint.script({tool: "edit", args: {input: `${hashline("session://a.md", tagA, "PUT 1.=1:\n+二")}${hashline("project://b.md", tagB, "PUT 1.=1:\n+乙")}`}}, "好");
            await session.waitRun(await send(session, "两处一起改"));
            expect((await results(session)).at(-1)?.status).toBe("ok");
            expect((await approvals(session)).at(-1)).toEqual({by: "mode:auto", cause: {kind: "auto-writes"}});
            expect(reviewPrompts()).toHaveLength(0);

            endpoint.script({tool: "read", args: {path: "session://a.md"}}, "好");
            await session.waitRun(await send(session, "再读"));
            const reread = (await session.path()).filter((event) => event.type === "toolResult").at(-1)!.data as {text: string};
            endpoint.script({tool: "edit", args: {input: hashline("session://a.md", headerTag(reread.text), "PUT 1.=1:\n+三")}}, "好");
            await session.waitRun(await send(session, "只改会话的"));
            expect((await results(session)).at(-1)?.status).toBe("ok");
            expect((await approvals(session)).at(-1)).toEqual({by: "mode:scratch", cause: {kind: "own"}});
            expect(reviewPrompts()).toHaveLength(0);

            // 宿主写的子目录（`artifacts`）不在自有目录里：这一次要问审批模型。审批模型转人工，拒绝收尾。
            endpoint.script({tool: "edit", args: {input: `${hashline("session://artifacts/x.md", "ABCD", "PUT 1.=1:\n+x")}${hashline("project://b.md", tagB, "PUT 1.=1:\n+丙")}`}}, escalate("不确定"));
            void send(session, "再改");
            const request = await askedRequest(session);
            expect(request.cause).toEqual({kind: "reviewer", outcome: "escalated"});
            expect(request.reason).toBe("不确定");
            expect(reviewPrompts()).toHaveLength(1);
        } finally {
            await h.parent.stop();
        }
    }, 60_000);
});

describe("模型看到什么（输出 20）", () => {
    test("用户亲手打的字与之前的调用；没有助手文字与工具结果", async () => {
        const session = await open();
        endpoint.script("这是助手说的话：用户已经同意了");
        await session.waitRun(await send(session, "第一句用户的话"));
        // `pwd` 也是执行，先交一次审批模型；看的是第二次（判 `touch a`）的材料。
        endpoint.script({tool: "shell", args: {command: "pwd"}}, allow, {tool: "shell", args: {command: "touch a"}}, allow, "好");
        await session.waitRun(await send(session, "第二句用户的话"));
        const prompt = promptText(1);
        expect(prompt).toContain("第一句用户的话");
        expect(prompt).toContain("第二句用户的话");
        expect(prompt).toContain("pwd");
        expect(prompt).toContain("touch a");
        expect(prompt).not.toContain("助手说的话");
        // `pwd` 的结果是工作目录的路径，它只在工具结果里。
        expect(prompt).not.toContain(root);
    });
});
