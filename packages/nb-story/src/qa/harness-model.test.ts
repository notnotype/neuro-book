/**
 * 问答的模型端口（docs/specs/story/qa.md 的“配置”、输出 17、36；docs/adr/0032）：一轮选定的模型经 nb-harness 新内核的
 * 真实 OMP 适配器发往本机的 OpenAI 兼容端点，断言发出去的推理档与认证头；密钥只认指定的环境。
 */

import {afterEach, describe, expect, test} from "bun:test";
import {createTestSession} from "@notnotype/nb-harness/kernel/testing";

import {startEndpoint, type Endpoint} from "../../testing/openai-endpoint";
import type {QaConfig} from "./config";
import {keyVariables, onlyKeysIn, qaModelPort, resolveQaModel, type QaModel} from "./harness-model";

const KEY_ENV = "NBSTORY_QA_PORT_TEST_CREDENTIAL";
const KEY = "port-test-credential-0042";

const endpoints: Endpoint[] = [];
afterEach(() => {
    for (const endpoint of endpoints.splice(0)) endpoint.stop();
    delete process.env[KEY_ENV];
});

function configFor(endpoint: Endpoint, model: Partial<QaConfig["model"]> = {}): QaConfig {
    return {providers: {local: {api: "openai-completions", baseUrl: endpoint.url, apiKeyEnv: KEY_ENV, models: [{id: "m", reasoning: true}, {id: "plain"}]}}, models: ["local/m", "local/plain"], model: {use: "local/m", ...model}, qa: {answer: "markdown"}};
}

/** 用这个端口跑一轮最简单的对话，交回运行的结果。 */
async function runOnce(chosen: QaModel) {
    await using session = await createTestSession({models: qaModelPort(chosen)});
    return (await session.say("你好")).result;
}

describe("qaModelPort", () => {
    test("推理档：选定的档作为 reasoning_effort 发给端点；不发推理档时请求里没有这个字段", async () => {
        const endpoint = startEndpoint([{kind: "text", text: "好"}, {kind: "text", text: "好"}]);
        endpoints.push(endpoint);
        process.env[KEY_ENV] = KEY;
        const high = await runOnce(resolveQaModel(configFor(endpoint, {thinking: "high"})));
        expect(high).toMatchObject({reason: "completed", text: "好"});
        const plain = await runOnce(resolveQaModel(configFor(endpoint)));
        expect(plain.reason).toBe("completed");
        expect(endpoint.bodies.map(body => body.reasoning_effort)).toEqual(["high", undefined]);
        expect(endpoint.bodies.map(body => "reasoning_effort" in body)).toEqual([true, false]);
        // 认证头用的是指定变量里的密钥。
        expect(endpoint.authorizations).toEqual([`Bearer ${KEY}`, `Bearer ${KEY}`]);
    });

    test("不论用途与角色，都交这一轮选定的模型：模型 id 是引用，推理档是默认档", () => {
        const endpoint = startEndpoint([]);
        endpoints.push(endpoint);
        const port = qaModelPort(resolveQaModel(configFor(endpoint, {thinking: "medium"}), {model: "local/m"}));
        const settings = {model: null, effort: null, approvalMode: "yolo", readOnly: false} as const;
        for (const purpose of ["turn", "background", "compaction", "approval"] as const) {
            const resolution = port.resolve({settings, purpose, profile: "story.qa", role: "any"});
            expect(resolution).toMatchObject({ok: true, defaultEffort: "medium", info: {id: "local/m"}});
        }
    });

    test("密钥限定：指定的环境里没有这个模型认的变量时不发请求，运行以 auth 失败；环境里有就照常", async () => {
        const endpoint = startEndpoint([{kind: "text", text: "好"}]);
        endpoints.push(endpoint);
        // 进程环境里有（OMP 导入时读进的 .env 也是这种），但指定的环境里没有：不算。
        process.env[KEY_ENV] = KEY;
        const config = configFor(endpoint);
        const chosen = resolveQaModel(config);
        const limited = (env: Record<string, string>): QaModel => ({...chosen, resolved: onlyKeysIn(chosen.resolved, keyVariables(config, chosen.ref), env)});
        const refused = await runOnce(limited({}));
        expect(refused).toMatchObject({reason: "error", error: {kind: "auth"}});
        expect(endpoint.bodies).toEqual([]);
        const allowed = await runOnce(limited({[KEY_ENV]: KEY}));
        expect(allowed).toMatchObject({reason: "completed", text: "好"});
        expect(endpoint.authorizations).toEqual([`Bearer ${KEY}`]);
    });
});
