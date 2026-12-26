/**
 * 引导第四步“填写我自己的 AI 密钥”的流程（web/connect-ai.ts，docs/specs/onboarding/first-run.md“连接 AI”）：真实的模型服务端与设置文件，
 * 窗口经真实的远程合同调用；模型请求发往本机起的 OpenAI 兼容端点，密钥都是假的、只发往本机端点。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {modelsWorld} from "nbook/plugins/models/testing/world";
import type {ModelsClient, ModelsWorld} from "nbook/plugins/models/testing/world";

import {createConnectAi, PROVIDER_OPTIONS} from "./web/connect-ai";
import type {ConnectAi} from "./web/connect-ai";

const KEY = "sk-onboarding-test-not-real-0001";
let rejectKey = false;
const seen: Array<{path: string; authorization: string | null}> = [];
const endpoint = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
        const path = new URL(request.url).pathname;
        seen.push({path, authorization: request.headers.get("authorization")});
        // 列表里带上下文窗口：空白模板的模型没有目录，列表给不出窗口时会判“不完整”、不能用。
        if (path.endsWith("/models")) return Response.json({object: "list", data: [{id: "qwen3:8b", object: "model", context_length: 32_000}]});
        await request.text();
        if (!path.endsWith("/chat/completions")) return Response.json({error: {message: `no route ${path}`}}, {status: 404});
        if (rejectKey) return Response.json({error: {message: "invalid key"}}, {status: 401});
        const chunk = (body: object) => `data: ${JSON.stringify({id: "c", object: "chat.completion.chunk", created: 0, model: "m", ...body})}\n\n`;
        return new Response(chunk({choices: [{index: 0, delta: {role: "assistant", content: "好"}, finish_reason: null}]}) + chunk({choices: [{index: 0, delta: {}, finish_reason: "stop"}]}) + "data: [DONE]\n\n", {headers: {"content-type": "text/event-stream"}});
    },
});
const BASE = `http://127.0.0.1:${String(endpoint.port)}/v1`;

let root = "";
let counter = 0;
const worlds: ModelsWorld[] = [];
const flows: ConnectAi[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-onboarding", "connect-ai");
});
afterEach(async () => {
    rejectKey = false;
    seen.length = 0;
    for (const flow of flows.splice(0)) flow.dispose();
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    endpoint.stop(true);
    if (root !== "") await rm(root, {recursive: true, force: true});
});

async function open(): Promise<{client: ModelsClient; flow: ConnectAi}> {
    counter += 1;
    const world = await modelsWorld(join(root, `world-${String(counter)}`));
    worlds.push(world);
    const client = await world.window("w");
    const flow = createConnectAi({remote: client, clock: systemClock, listingTimeoutMs: 8_000, report: () => undefined});
    flows.push(flow);
    return {client, flow};
}

const settled = (flow: ConnectAi) => waitUntil("连接结束", () => flow.view.value.phase === "connected" || flow.view.value.phase === "failed");
async function snapshotOf(client: ModelsClient) {
    const result = await client.snapshot({});
    if (!result.ok) throw new Error(result.code);
    return result.value;
}

describe("六家服务商", () => {
    it("有六个选项，顺序是 DeepSeek、OpenAI、Claude、Gemini、本机 Ollama、自定义；本机 Ollama 不要密钥、缺省地址是本机的 11434，自定义要名称与地址", () => {
        expect(PROVIDER_OPTIONS.map((option) => option.id)).toEqual(["deepseek", "openai", "anthropic", "google", "ollama", "custom"]);
        const ollama = PROVIDER_OPTIONS.find((option) => option.id === "ollama")!;
        expect(ollama.keyless).toBe(true);
        expect(ollama.defaultAddress).toBe("http://localhost:11434/v1");
        expect(PROVIDER_OPTIONS.find((option) => option.id === "custom")!.address).toBe("required");
    });
});

describe("没按“测试连接”", () => {
    it("进出填写区、换服务商、改输入都不调模型服务的远程方法", () => {
        const calls: string[] = [];
        const remote = new Proxy({}, {get: (_target, method) => async () => {
            calls.push(String(method));
            return {ok: false, code: "unavailable"};
        }}) as unknown as Parameters<typeof createConnectAi>[0]["remote"];
        const flow = createConnectAi({remote, clock: systemClock, report: () => undefined});
        flow.enter();
        flow.choose("custom");
        flow.set("address", BASE);
        flow.set("secret", KEY);
        flow.leave();
        expect(calls).toEqual([]);
        // 同一个替身上按了测试连接就会调：上面的空列表不是因为替身记不到。
        flow.enter();
        flow.set("name", "本机端点");
        flow.set("secret", KEY);
        return flow.connect().then(() => expect(calls).not.toEqual([]));
    });
});

describe("连接", () => {
    it("自定义服务商：建一家、设密钥、真实测一次连通、没有主力时自动绑上；密钥不留在界面状态里", async () => {
        const {client, flow} = await open();
        flow.enter();
        flow.choose("custom");
        flow.set("name", "我的端点");
        flow.set("address", BASE);
        flow.set("secret", KEY);
        await flow.connect();
        await settled(flow);
        const view = flow.view.value;
        expect(view.phase).toBe("connected");
        expect(view.secret).toBe("");
        expect(view.connected).toMatchObject({providerName: "我的端点", bound: true, keptMain: false});
        expect(view.connected!.reference).toMatch(/\/qwen3:8b$/u);
        expect(flow.everConnected.value).toBe(true);
        const snapshot = await snapshotOf(client);
        expect(snapshot.roles.find((role) => role.id === "main")?.model).toBe(view.connected!.reference);
        expect(snapshot.providers.filter((provider) => provider.name === "我的端点")).toHaveLength(1);
        expect(seen.some((entry) => entry.path.endsWith("/chat/completions") && entry.authorization === `Bearer ${KEY}`)).toBe(true);
    });

    it("本机 Ollama：不要密钥，缺省地址可以改成别的端点；重测复用同一家，不重复建", async () => {
        const {client, flow} = await open();
        flow.enter();
        flow.choose("ollama");
        expect(flow.view.value.address).toBe("http://localhost:11434/v1");
        flow.set("address", BASE);
        await flow.connect();
        await settled(flow);
        expect(flow.view.value.phase).toBe("connected");
        await flow.connect();
        await settled(flow);
        const snapshot = await snapshotOf(client);
        expect(snapshot.providers.filter((provider) => provider.template === "blank-local")).toHaveLength(1);
    });

    it("密钥被拒绝：失败码是 auth，不算连过；改了输入失败提示收起", async () => {
        rejectKey = true;
        const {flow} = await open();
        flow.enter();
        flow.choose("custom");
        flow.set("name", "我的端点");
        flow.set("address", BASE);
        flow.set("secret", KEY);
        await flow.connect();
        await settled(flow);
        expect(flow.view.value).toMatchObject({phase: "failed", failure: "auth", connected: null});
        expect(flow.everConnected.value).toBe(false);
        flow.set("secret", "sk-another");
        expect(flow.view.value).toMatchObject({phase: "idle", failure: null});
    });

    it("自定义没填名称与地址：直接说要先填好，不建服务商也不发请求；商家服务商没填密钥、以前也没存过时说要先粘贴，同样不建、不发请求", async () => {
        const {client, flow} = await open();
        flow.enter();
        flow.choose("custom");
        flow.set("secret", KEY);
        await flow.connect();
        await settled(flow);
        expect(flow.view.value.failure).toBe("address-required");
        expect((await snapshotOf(client)).providers.some((provider) => provider.template === "blank-openai")).toBe(false);

        flow.choose("openai");
        await flow.connect();
        await settled(flow);
        expect(flow.view.value.failure).toBe("key-required");
        flow.choose("custom");
        flow.set("name", "本机端点");
        flow.set("address", BASE);
        flow.set("secret", "   ");
        await flow.connect();
        expect(flow.view.value.failure).toBe("key-required");
        const {providers} = await snapshotOf(client);
        expect(providers.some((provider) => provider.template === "openai" || provider.template === "blank-openai")).toBe(false);
        expect(seen).toEqual([]);
    });

    it("主力已经绑着别的模型：连通后不静默覆盖，给 keptMain，点“设为默认写作帮手”才绑；离开回到三张卡片并清掉密钥", async () => {
        const {client, flow} = await open();
        const {id: existing} = await (async () => {
            // 另一个地址：同一地址的那家会被沿用（connect.md 输出 4），这里要的是“主力绑着别家”。
            const added = await client.addProvider({template: "blank-openai", name: "原来的", baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions"});
            if (!added.ok) throw new Error(added.code);
            const upserted = await client.upsertModel({provider: added.value.id, model: {id: "old", enabled: true, contextWindow: 8_000}});
            if (!upserted.ok) throw new Error(upserted.code);
            const bound = await client.setRole({id: "main", model: `${added.value.id}/old`});
            if (!bound.ok) throw new Error(bound.code);
            return added.value;
        })();

        flow.enter();
        flow.choose("custom");
        flow.set("name", "新的");
        flow.set("address", BASE);
        flow.set("secret", KEY);
        await flow.connect();
        await settled(flow);
        const connected = flow.view.value.connected!;
        expect(connected).toMatchObject({bound: false, keptMain: true});
        expect((await snapshotOf(client)).roles.find((role) => role.id === "main")?.model).toBe(`${existing}/old`);

        await flow.bindMain();
        expect(flow.view.value.connected).toMatchObject({bound: true, keptMain: false});
        expect((await snapshotOf(client)).roles.find((role) => role.id === "main")?.model).toBe(connected.reference);

        flow.set("secret", "sk-left-over");
        flow.leave();
        expect(flow.view.value).toMatchObject({mode: "choose", secret: ""});
    });
});
