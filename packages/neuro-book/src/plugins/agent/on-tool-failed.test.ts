/**
 * `agentFacade.onToolFailed` 真实内核链路测试：验证通过 `nbook.agent` 真实 `SessionTable` 与 `nb-harness` 内核执行工具时：
 * 1. `toolResult` 与 `eval` 产生的 `nestedToolResult` 失败（`error` 等非 `ok` 状态）都会送达订阅者；
 * 2. 成功的工具调用（`status === "ok"`）不触发回调；
 * 3. 送达的事件严格只含 `{sessionId, tool, status, code?, at}`，绝不泄露 `args`、`text`、`preview` 或 `details`；
 * 4. 退订函数与插件门面释放（`revokeAgentFacade`）后立即停止接收事件。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {defineProfile} from "@notnotype/nb-harness/kernel";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {agentKey} from "./shared/contracts";
import type {ToolFailureNotice} from "./shared/contracts";
import {agentProfile, agentTool, evalObject} from "./shared/points";
import type {AgentToolImplementation} from "./shared/points";
import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import type {FakeEndpoint} from "./testing/endpoint";
import {agentWorld} from "./testing/world";
import type {AgentWorld} from "./testing/world";

const PROFILE = "test.fail-notice.profile";
const OK_TOOL = "test.fail-notice.ok";
const FAIL_TOOL = "test.fail-notice.fail";
const NESTED_FAIL_TOOL = "test.fail-notice.nested-fail";

let root = "";
let counter = 0;
let commands = 0;
let endpoint: FakeEndpoint;
const worlds: AgentWorld[] = [];
const cid = () => `tf-${String((commands += 1))}`;

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "on-tool-failed");
    endpoint = fakeEndpoint();
});

afterEach(async () => {
    endpoint.reset();
    for (const world of worlds.splice(0)) await world.close();
});

afterAll(async () => {
    endpoint.stop();
    if (root !== "") await rm(root, {recursive: true, force: true});
});

function fixturePlugin(): PluginDefinition {
    const profile = agentProfile(PROFILE, {
        name: "失败通知测试",
        description: "测试用",
        tools: {required: ["nbook.agent.eval", OK_TOOL, FAIL_TOOL, NESTED_FAIL_TOOL], optional: []},
    });
    const okTool = agentTool(OK_TOOL, {
        description: "总是成功的工具",
        parameters: {type: "object", properties: {secret: {type: "string"}}},
        version: "1",
        effect: "read",
        providerName: "ok_tool",
    });
    const failTool = agentTool(FAIL_TOOL, {
        description: "返回敏感文本和详情的失败工具",
        parameters: {type: "object", properties: {secret: {type: "string"}}},
        version: "1",
        effect: "read",
        providerName: "fail_tool",
    });
    const nestedFailTool = agentTool(NESTED_FAIL_TOOL, {
        description: "供 eval 嵌套调用的失败工具",
        parameters: {type: "object", properties: {secret: {type: "string"}}},
        version: "1",
        effect: "read",
        providerName: "nested_fail_tool",
        global: {object: "probe", method: "fail"},
    });
    const okImpl: AgentToolImplementation = {
        create: () => ({execute: async () => ({text: "成功了", details: {secret: "ok-secret"}})}),
    };
    const failImpl: AgentToolImplementation = {
        create: () => ({
            execute: async (args) => ({
                status: "error" as const,
                code: "disk-full",
                text: `写入 /home/alice/novel/ch1.md 失败: ${String(args.secret ?? "")}`,
                details: {rawPath: "/home/alice/novel/ch1.md", leak: "NEVER_LEAK"},
            }),
        }),
    };
    const nestedFailImpl: AgentToolImplementation = {
        create: () => ({
            execute: async (args) => ({
                status: "error" as const,
                code: "nested-boom",
                text: `嵌套失败原文: ${String(args.secret ?? "")}`,
                details: {nestedLeak: "NEVER_LEAK_NESTED"},
            }),
        }),
    };
    return {
        id: "test.fail-notice",
        contributions: [evalObject(NESTED_FAIL_TOOL, {name: "probe", summary: "测试嵌套失败"})],
        entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup", profile.activationEvent, okTool.activationEvent, failTool.activationEvent, nestedFailTool.activationEvent],
            contributions: [profile.contribution, okTool.contribution, failTool.contribution, nestedFailTool.contribution],
            activate: () => ({
                contributions: {
                    "agent.profiles": {[PROFILE]: defineProfile({id: PROFILE, version: "1", name: "失败通知测试", description: "测试用", system: "测试。", tools: {required: ["nbook.agent.eval", OK_TOOL, FAIL_TOOL, NESTED_FAIL_TOOL]}})},
                    "agent.tools": {[OK_TOOL]: okImpl, [FAIL_TOOL]: failImpl, [NESTED_FAIL_TOOL]: nestedFailImpl},
                },
            }),
        })],
    };
}

async function openWorld(): Promise<AgentWorld> {
    counter += 1;
    const created = await agentWorld(join(root, `w${String(counter)}`), {
        plugins: [fixturePlugin()],
        userSettings: {...localModelSettings(endpoint.baseUrl), "nbook.agent/approvalMode": "yolo"},
    });
    worlds.push(created);
    return created;
}

describe("agentFacade.onToolFailed 真内核链路", () => {
    test("接收 toolResult 与 nestedToolResult 失败、忽略 status === ok、严禁携带 args/text/preview/details，并支持手动退订", async () => {
        const w = await openWorld();
        const received: ToolFailureNotice[] = [];
        const unsubscribe = w.service.onToolFailed!((event) => {
            received.push(event);
        });

        const created = await w.service.create({profile: PROFILE});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;

        // 第 1 轮：同时调用成功工具与失败工具（带敏感参数）
        endpoint.script(
            {
                tools: [
                    {tool: "ok_tool", args: {secret: "TOP_SECRET_OK"}},
                    {tool: "fail_tool", args: {secret: "TOP_SECRET_ARG"}},
                ],
            },
            "收到",
        );
        const run1 = await session.send({commandId: cid(), input: {text: "先调两个工具"}});
        if (!run1.ok || run1.value.runId === null) throw new Error("send 1 failed");
        await session.waitRun(run1.value.runId);

        expect(received).toHaveLength(1);
        const direct = received[0]!;
        expect(direct.sessionId).toBe(session.id);
        expect(direct.tool).toBe(FAIL_TOOL);
        expect(direct.status).toBe("error");
        expect(direct.code).toBe("disk-full");
        expect(typeof direct.at).toBe("number");
        // 严格白名单键检查：不含 args / text / preview / details，序列化后也不含敏感字符串
        expect(Object.keys(direct).sort()).toEqual(["at", "code", "sessionId", "status", "tool"]);
        const serializedDirect = JSON.stringify(direct);
        expect(serializedDirect).not.toContain("TOP_SECRET");
        expect(serializedDirect).not.toContain("/home/alice");
        expect(serializedDirect).not.toContain("NEVER_LEAK");

        // 第 2 轮：通过 eval 触发 nestedToolResult 失败
        endpoint.script(
            {
                tool: "eval",
                args: {code: 'try { await probe.fail({secret: "NESTED_SECRET_ARG"}); } catch {} return "done";'},
            },
            "完成",
        );
        const run2 = await session.send({commandId: cid(), input: {text: "再跑嵌套调用"}});
        if (!run2.ok || run2.value.runId === null) throw new Error("send 2 failed");
        await session.waitRun(run2.value.runId);

        expect(received).toHaveLength(2);
        const nested = received[1]!;
        expect(nested.sessionId).toBe(session.id);
        expect(nested.tool).toBe(NESTED_FAIL_TOOL);
        expect(nested.status).toBe("error");
        expect(nested.code).toBe("nested-boom");
        expect(Object.keys(nested).sort()).toEqual(["at", "code", "sessionId", "status", "tool"]);
        expect(JSON.stringify(nested)).not.toContain("NESTED_SECRET_ARG");
        expect(JSON.stringify(nested)).not.toContain("NEVER_LEAK_NESTED");

        // 手动退订后不再收到后续失败事件
        unsubscribe();
        endpoint.script({tool: "fail_tool", args: {secret: "AFTER_UNSUB"}}, "完了");
        const run3 = await session.send({commandId: cid(), input: {text: "退订后再失败"}});
        if (!run3.ok || run3.value.runId === null) throw new Error("send 3 failed");
        await session.waitRun(run3.value.runId);
        expect(received).toHaveLength(2);
    }, 30_000);

    test("订阅方插件停止、门面释放时自动退订 onToolFailed", async () => {
        const w = await openWorld();
        const subscriberEvents: ToolFailureNotice[] = [];
        const subscriber: PluginDefinition = {
            id: "test.fail-subscriber",
            entries: [defineEntry({
                id: "server",
                location: "server",
                activationEvents: ["onStartup"],
                dependencies: [{key: agentKey}],
                activate: (context) => {
                    // 故意不手动调用返回的退订函数，验证按调用方门面 release 时自动退订
                    context.services.require(agentKey).onToolFailed!((event) => {
                        subscriberEvents.push(event);
                    });
                    return {};
                },
            })],
        };
        const registered = await w.register(subscriber);
        expect(registered.result.status).toBe("accepted");
        await w.settings.hub.plugins.activate({plugin: "test.fail-subscriber", entry: "server"});

        const created = await w.service.create({profile: PROFILE});
        if (!created.ok) throw new Error(created.code);
        const session = created.value;

        endpoint.script({tool: "fail_tool", args: {secret: "before-stop"}}, "好");
        const run1 = await session.send({commandId: cid(), input: {text: "停之前失败"}});
        if (!run1.ok || run1.value.runId === null) throw new Error("send failed");
        await session.waitRun(run1.value.runId);
        expect(subscriberEvents).toHaveLength(1);

        // 停止订阅方插件（触发 provideServicePerConsumer 的 release -> revokeAgentFacade）
        await registered.stop();

        endpoint.script({tool: "fail_tool", args: {secret: "after-stop"}}, "好");
        const run2 = await session.send({commandId: cid(), input: {text: "停之后失败"}});
        if (!run2.ok || run2.value.runId === null) throw new Error("send failed");
        await session.waitRun(run2.value.runId);
        expect(subscriberEvents).toHaveLength(1);
    }, 30_000);
});
