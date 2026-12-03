/**
 * 同一棵会话树里的 `project://`（docs/specs/agent/builtin-tools.md 输出 1 的最后一句）：带主项目的真实会话、它 fork 出的会话与
 * 它派出的子代理，读 `project://a.md` 得到同一个文件，结果里的地址写法也相同。真实项目子进程、真实 `nbook.agent`、真实内核与会话存储，
 * 模型是本机假端点。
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

import {definitionAt} from "nbook/manifest";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {modelsBackendPlugin} from "nbook/plugins/models/backend/plugin";
import {descriptor as modelsDescriptor} from "nbook/plugins/models/plugin";
import {networkBackendPlugin} from "nbook/plugins/network/backend/plugin";
import {descriptor as networkDescriptor} from "nbook/plugins/network/plugin";
import {settingsBackendPlugin} from "nbook/plugins/settings/backend/plugin";
import {descriptor as settingsDescriptor} from "nbook/plugins/settings/plugin";
import {killSpawnedProjects, projectHarness} from "nbook/server/testing/projects";
import {startupEnvKey} from "nbook/shared/host";

import {agentBackendPlugin} from "./backend/plugin";
import {descriptor as agentDescriptor} from "./plugin";
import {ADHOC_PROFILE, agentKey, MAIN_PROFILE} from "./shared/contracts";
import type {AgentService} from "./shared/contracts";
import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import type {FakeEndpoint} from "./testing/endpoint";

let root = "";
let endpoint: FakeEndpoint;

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "session-tree-project");
    endpoint = fakeEndpoint();
});
afterEach(() => {
    endpoint.reset();
});
afterAll(async () => {
    endpoint.stop();
    killSpawnedProjects();
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const cid = () => crypto.randomUUID();

/** 真实项目子进程上的 `nbook.agent`：交回场地与服务端的 Agent 服务。调用方用完 `h.parent.stop()`。 */
async function projectWorld(name: string) {
    let agent: AgentService | null = null;
    const take: PluginDefinition = {id: "test.session-tree-project", entries: [defineEntry({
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
    const h = await projectHarness(join(root, name), {
        plugins: [
            createDiagnosticsPlugin({location: "server", store: createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
            definitionAt("server", settingsDescriptor, settingsBackendPlugin),
            definitionAt("server", filesDescriptor, filesBackendPlugin),
            definitionAt("server", networkDescriptor, networkBackendPlugin),
            definitionAt("server", modelsDescriptor, modelsBackendPlugin),
            definitionAt("server", agentDescriptor, agentBackendPlugin),
            take,
        ],
        // 模型服务不取在线目录：测试不出本机。
        capabilities: [{id: "host.startup-env", key: startupEnvKey, create: () => ({env: {NBOOK_MODELS_CATALOG_URL: ""}})}],
        prepare: async ({stateRoot}) => {
            await mkdir(stateRoot, {recursive: true});
            await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(endpoint.baseUrl), "nbook.agent/modelRetries": 0}));
        },
    });
    if (agent === null) throw new Error("the test plugin did not activate");
    return {h, agent: agent as AgentService};
}

interface ToolOutcome {
    readonly tool: string;
    readonly status: string;
    readonly text: string;
}
const toolResults = async (session: SessionApi, tool: string): Promise<ToolOutcome[]> => (await session.path()).filter((event) => event.type === "toolResult").map((event) => event.data as unknown as ToolOutcome).filter((data) => data.tool === tool);

/** 模型这一轮的回复排在全局队列里，发话、等运行收口。 */
async function turn(session: SessionApi, replies: readonly Parameters<FakeEndpoint["script"]>[number][]): Promise<void> {
    endpoint.script(...replies);
    const sent = await session.send({commandId: cid(), input: {text: "做"}});
    if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
    await session.waitRun(sent.value.runId);
}

describe("builtin-tools.md 输出 1：同一棵会话树里的 project:// 指同一个文件", () => {
    test("主会话、它 fork 出的会话与它派出的子代理读 project://a.md，读到同一份内容，文件头写成同一个 project:// 地址，不露出项目 id", async () => {
        const {h, agent} = await projectWorld("tree");
        try {
            const content = "树里的同一份内容";
            await writeFile(join(h.project.path, "a.md"), `${content}\n`);
            const created = await agent.create({profile: MAIN_PROFILE, project: h.project.id}, {asUser: true});
            if (!created.ok) throw new Error(created.code);
            const main = created.value;
            const read = {tool: "read", args: {path: "project://a.md"}};

            await turn(main, [read, "好"]);
            const [fromMain] = await toolResults(main, "nbook.agent.read");

            const forked = await main.fork({commandId: cid()});
            if (!forked.ok) throw new Error(forked.code);
            const fork = agent.session(forked.value.sessionId, {asUser: true});
            await turn(fork, [read, "好"]);
            const fromFork = (await toolResults(fork, "nbook.agent.read")).at(-1);

            endpoint.scriptFor("子代理读文件", read, "读完了");
            await turn(main, [{tool: "agent_spawn", args: {profile: ADHOC_PROFILE, prompt: "子代理读文件", initial: {role: "读者"}}}, "好"]);
            const [spawned] = await toolResults(main, "nbook.agent.spawn");
            const childId = (spawned as unknown as {details: {sessionId: string}}).details.sessionId;
            const fromChild = (await toolResults(agent.session(childId, {asUser: true}), "nbook.agent.read")).at(-1);

            for (const outcome of [fromMain, fromFork, fromChild]) {
                expect(outcome?.status).toBe("ok");
                expect(outcome?.text.split("\n")[0]).toMatch(/^\[project:\/\/a\.md#[0-9A-F]{4}\]$/u);
                expect(outcome?.text).toContain(`1:${content}`);
                expect(outcome?.text).not.toContain(h.project.id);
            }
            expect(fromFork?.text).toBe(fromMain?.text);
            expect(fromChild?.text).toBe(fromMain?.text);
        } finally {
            await h.parent.stop();
        }
    }, 90_000);
});
