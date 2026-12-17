/**
 * `nbstory config test` 的连通性检查在 nb-harness 新内核上的结果映射（docs/specs/story/qa.md 输出 18 到 23 的“配置检查”）：
 * 经真实 OMP 适配器发往本机的 OpenAI 兼容端点；端口解析不出模型用内核的测试模型端口。
 */

import {afterEach, describe, expect, test} from "bun:test";
import {createTestModel} from "@notnotype/nb-harness/kernel/testing";

import {startEndpoint, type Endpoint, type EndpointReply} from "../../testing/openai-endpoint";
import type {QaConfig} from "./config";
import {probeModelKernel} from "./probe";

const KEY_ENV = "NBSTORY_QA_PROBE_TEST_CREDENTIAL";
const KEY = "probe-test-credential-0042";

const endpoints: Endpoint[] = [];
afterEach(() => {
    for (const endpoint of endpoints.splice(0)) endpoint.stop();
    delete process.env[KEY_ENV];
});

function configFor(endpoint: Endpoint): QaConfig {
    return {providers: {local: {api: "openai-completions", baseUrl: endpoint.url, apiKeyEnv: KEY_ENV, models: [{id: "m", reasoning: true}]}}, models: ["local/m"], model: {use: "local/m", thinking: "low"}, qa: {answer: "markdown"}};
}

function endpointOf(...replies: EndpointReply[]): Endpoint {
    const endpoint = startEndpoint(replies);
    endpoints.push(endpoint);
    process.env[KEY_ENV] = KEY;
    return endpoint;
}

describe("probeModelKernel", () => {
    test("模型回话：通过，带耗时与用量；发出的是配置的推理档和一条用户消息", async () => {
        const endpoint = endpointOf({kind: "text", text: "好"});
        const result = await probeModelKernel(configFor(endpoint), {keyEnv: {[KEY_ENV]: KEY}});
        expect(result).toMatchObject({ok: true, usage: {input: 100, output: 10}});
        expect(endpoint.bodies).toHaveLength(1);
        expect(endpoint.bodies[0]).toMatchObject({reasoning_effort: "low"});
        expect(JSON.stringify(endpoint.bodies[0]!.messages)).toContain("请回复。");
    });

    test("撞上输出上限没有说完：not_finished，带停止原因", async () => {
        const endpoint = endpointOf({kind: "text", text: "好", finishReason: "length"});
        expect(await probeModelKernel(configFor(endpoint), {keyEnv: {[KEY_ENV]: KEY}})).toMatchObject({ok: false, reason: "not_finished", stopReason: "length"});
    });

    test("服务端拒绝：failed，错误类别按状态码归类，错误文字里没有密钥", async () => {
        const endpoint = endpointOf({kind: "status", status: 401, echoKey: true});
        const result = await probeModelKernel(configFor(endpoint), {keyEnv: {[KEY_ENV]: KEY}});
        expect(result).toMatchObject({ok: false, reason: "failed", error: {kind: "auth"}});
        expect(JSON.stringify(result)).not.toContain(KEY);
    });

    test("指定的环境里没有密钥：不发请求，按认证失败", async () => {
        const endpoint = endpointOf({kind: "text", text: "好"});
        const result = await probeModelKernel(configFor(endpoint), {keyEnv: {}});
        expect(result).toMatchObject({ok: false, reason: "failed", error: {kind: "auth"}});
        expect(endpoint.bodies).toEqual([]);
    });

    test("调用方取消：aborted", async () => {
        const endpoint = endpointOf({kind: "hang"});
        const controller = new AbortController();
        const probing = probeModelKernel(configFor(endpoint), {keyEnv: {[KEY_ENV]: KEY}, signal: controller.signal});
        await endpoint.firstRequest;
        controller.abort();
        expect(await probing).toMatchObject({ok: false, reason: "aborted"});
    });

    test("模型端口解析不出模型：failed，本机错误，写明内核的码", async () => {
        const endpoint = endpointOf();
        const model = createTestModel();
        model.unavailable.set("background", "no-credentials");
        const result = await probeModelKernel(configFor(endpoint), {models: model.port});
        expect(result).toMatchObject({ok: false, reason: "failed", error: {kind: "local", message: expect.stringContaining("no-credentials")}});
        expect(endpoint.bodies).toEqual([]);
    });
});
