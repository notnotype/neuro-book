/**
 * eval 的对象 `canon` 接真实模型（docs/specs/canon/agent-tools.md 的“eval 里的 canon 对象”）：模型只拿到任务与 eval 的说明，照
 * `docs://eval/canon.md` 用对象开书：建一个组织与它下面的五个人物（带数值），再按数值挑人加别名。真实服务端、真实项目子进程与
 * 世界服务（`server/testing/projects`），真实 eval 内核。判据是世界里最后的条目与字段，不看模型的措辞；另打印用了几轮模型请求、
 * 调了哪些工具，记进 Task 的证据。只在 `NBOOK_LLM_TESTS=1` 时运行（docs/testing/README.md 的“真实模型测试”）。
 */

import {afterAll, describe, expect, test} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {defineProfile} from "@notnotype/nb-harness/kernel";
import type {LogEvent} from "@notnotype/nb-harness/kernel/contracts";
import {splitReference} from "@notnotype/nb-models/config";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {llmTestConfig} from "@notnotype/neuro-book-test-support/llm";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {definitionAt} from "nbook/manifest";
import {agentBackendPlugin} from "nbook/plugins/agent/backend/plugin";
import {descriptor as agentDescriptor} from "nbook/plugins/agent/plugin";
import {agentKey} from "nbook/plugins/agent/shared/contracts";
import type {AgentService} from "nbook/plugins/agent/shared/contracts";
import {agentProfile} from "nbook/plugins/agent/shared/points";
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

import {canonServerPlugin} from "./backend/agent-tools";
import {descriptor as canonDescriptor} from "./plugin";
import {windowOf} from "./testing/harness";

const config = llmTestConfig();
let root = "";

afterAll(async () => {
    killSpawnedProjects();
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const PROFILE = "test.llm.canon-object.profile";
const TOOLS = ["nbook.agent.eval", "nbook.agent.read"];

/** 测试用的 Profile：只给 eval 与 read；canon 的方法与四个工具是给所有会话的，照常带上。 */
function testPlugin(take: (agent: AgentService) => void): PluginDefinition {
    const profile = agentProfile(PROFILE, {name: PROFILE, description: "测试用", tools: {required: TOOLS, optional: []}});
    return {id: "test.llm.canon-object", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup", profile.activationEvent],
        contributions: [profile.contribution],
        dependencies: [{key: agentKey}],
        activate: (context) => {
            take(context.services.require(agentKey));
            return {contributions: {"agent.profiles": {[PROFILE]: defineProfile({id: PROFILE, version: "1", name: PROFILE, description: "测试用", system: "你是小说的写作助手，用工具读写这部作品的设定。任务做完后用一句话说明结果。", tools: {required: TOOLS}})}}};
        },
    })]};
}

const TASK = "这部作品还没有设定。请用 eval 里的 canon 对象（先读它的文档）完成：建一个组织“青岚宗”；在它下面建五个人物（名字你定），每人在“数值”模块里加一个数“修为”，五人的修为是 1 到 10 之间各不相同的整数；然后给修为大于 5 的每个人加一个别名：“内门”加上他的名字。";

describe.skipIf(config === null)("eval 的对象 canon 接真实模型", () => {
    test("开书：建宗门与五个带修为的弟子，按修为挑人加别名；落在世界里的条目、字段与别名都对", async () => {
        const {provider, model} = splitReference(config!.model)!;
        root = await createTestTmpRoot("neuro-book-canon-llm", "canon-object");
        let agent: AgentService | null = null;
        const silent = {error: () => undefined};
        const h = await projectHarness(join(root, "world"), {
            plugins: [
                createDiagnosticsPlugin({location: "server", store: createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
                definitionAt("server", settingsDescriptor, settingsBackendPlugin),
                definitionAt("server", filesDescriptor, filesBackendPlugin),
                definitionAt("server", networkDescriptor, networkBackendPlugin),
                definitionAt("server", modelsDescriptor, modelsBackendPlugin),
                definitionAt("server", agentDescriptor, agentBackendPlugin),
                definitionAt("server", canonDescriptor, canonServerPlugin),
                testPlugin((value) => {
                    agent = value;
                }),
            ],
            // 模型服务不取在线目录；密钥只交给这个实例的启动环境。
            capabilities: [{id: "host.startup-env", key: startupEnvKey, create: () => ({env: {NBOOK_MODELS_CATALOG_URL: "", [config!.apiKeyEnv]: config!.apiKey}})}],
            prepare: async ({stateRoot}) => {
                await mkdir(stateRoot, {recursive: true});
                await writeFile(join(stateRoot, "settings.json"), JSON.stringify({
                    "nbook.models/providers": [{id: provider, kind: "catalog", name: provider, ...(config!.baseUrl === null ? {} : {baseUrl: config!.baseUrl}), apiKeyEnv: config!.apiKeyEnv, auth: "default", models: [{id: model, enabled: true}]}],
                    "nbook.models/roles": {items: ["tiny", "fast", "main", "deep"].map((id) => ({id, axis: "gradient", name: "", description: "", model: id === "main" ? config!.model : null}))},
                    // 放行：这条冒烟只看模型会不会用对象，审批另有用例。
                    "nbook.agent/profileSettings": {[PROFILE]: {approvalMode: "yolo"}},
                }));
            },
        });
        try {
            const created = await agent!.create({profile: PROFILE, project: h.project.id}, {asUser: true});
            if (!created.ok) throw new Error(created.code);
            const session = created.value;
            const sent = await session.send({commandId: crypto.randomUUID(), input: {text: TASK}});
            if (!sent.ok || sent.value.runId === null) throw new Error(`send failed: ${JSON.stringify(sent)}`);
            await session.waitRun(sent.value.runId);

            const path = await session.path();
            const tools = path.filter((event: LogEvent) => event.type === "toolStarted").map((event) => (event.data as {tool: string}).tool);
            const nested = path.filter((event: LogEvent) => event.type === "nestedToolStarted").map((event) => (event.data as {tool: string}).tool);
            const requests = path.filter((event: LogEvent) => event.type === "modelStarted").length;
            // 每次工具调用的结局：没成的写出前 400 字，看模型在哪一步、因为什么重来（改说明的依据）。
            const results = path.filter((event: LogEvent) => event.type === "toolResult").map((event) => {
                const data = event.data as {status?: string; code?: string; text?: string};
                return data.status === "ok" || data.status === undefined ? "ok" : `${data.status}/${data.code ?? ""}: ${(data.text ?? "").slice(0, 400)}`;
            });
            console.log(JSON.stringify({model: config!.model, requests, tools, nested, results}, null, 1));

            const author = await windowOf(h, "browser-1", "profile-1");
            try {
                const read = await author.canon.call("entries", {include: {fields: true}});
                if (!read.ok) throw new Error(JSON.stringify(read.failure));
                const sect = read.value.items.find((item) => item.name === "青岚宗");
                expect(sect).toBeDefined();
                const disciples = read.value.items.filter((item) => item.parent === sect!.id);
                expect(disciples).toHaveLength(5);
                const levels = disciples.map((item) => {
                    const panel = Object.values(item.namespaces ?? {}).find((data) => Object.values(data.fields).some((state) => typeof state.value === "number"));
                    return Object.values(panel?.fields ?? {}).find((state) => typeof state.value === "number")?.value as number;
                });
                expect(new Set(levels).size).toBe(5);
                expect(levels.every((level) => Number.isInteger(level) && level >= 1 && level <= 10)).toBe(true);
                for (const [index, item] of disciples.entries()) {
                    const inner = item.aliases.includes(`内门${item.name}`);
                    expect(inner, `${item.name} 修为 ${String(levels[index])}`).toBe(levels[index]! > 5);
                }
                expect(tools).toContain("nbook.agent.eval");
                expect(nested).toContain("nbook.canon.edit");
            } finally {
                await author.close();
            }
        } finally {
            await h.parent.stop();
        }
    }, 300_000);
});
