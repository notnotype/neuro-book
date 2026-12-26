/**
 * 接上模型面板的状态（panel-state.ts，docs/specs/models/connect.md 输出 2、4、6、7、13 与“状态与转换”）：真实的模型服务端，窗口经真实的
 * 远程合同调用，模型请求发往本机的 OpenAI 兼容端点。密钥都是假的。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {modelsWorld} from "nbook/plugins/models/testing/world";
import type {ModelsWorld} from "nbook/plugins/models/testing/world";

import {createConnectPanel, RELAY_TARGET} from "./panel-state";
import type {ConnectPanelState} from "./panel-state";

const KEY = "sk-panel-test-not-real-0001";
let rejectNext = false;
/** 所有请求都回 401。 */
let rejectAll = false;
const endpoint = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
        const path = new URL(request.url).pathname;
        if (rejectAll) return Response.json({error: {message: "Incorrect API key provided", code: "invalid_api_key"}}, {status: 401});
        if (path.endsWith("/models")) return Response.json({object: "list", data: [{id: "qwen3:8b", object: "model", context_length: 32_000}, {id: "gemma3:12b", object: "model", context_length: 32_000}]});
        await request.text();
        // 只会说 Chat Completions：别的格式的路径一律 404（“测一下”的那三种）。
        if (!path.endsWith("/chat/completions")) return Response.json({error: {message: `no route ${path}`}}, {status: 404});
        if (rejectNext) {
            rejectNext = false;
            return Response.json({error: {message: "Rate limit reached"}}, {status: 429});
        }
        const chunk = (body: object) => `data: ${JSON.stringify({id: "c", object: "chat.completion.chunk", created: 0, model: "m", ...body})}\n\n`;
        return new Response(chunk({choices: [{index: 0, delta: {role: "assistant", content: "好"}, finish_reason: null}]}) + chunk({choices: [{index: 0, delta: {}, finish_reason: "stop"}]}) + "data: [DONE]\n\n", {headers: {"content-type": "text/event-stream"}});
    },
});
const BASE = `http://127.0.0.1:${String(endpoint.port)}/v1`;

let root = "";
let counter = 0;
const worlds: ModelsWorld[] = [];
const panels: ConnectPanelState[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-models", "connect-panel");
});
afterEach(async () => {
    rejectNext = false;
    rejectAll = false;
    for (const panel of panels.splice(0)) panel.dispose();
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    endpoint.stop(true);
    if (root !== "") await rm(root, {recursive: true, force: true});
});

async function open() {
    counter += 1;
    const world = await modelsWorld(join(root, `world-${String(counter)}`));
    worlds.push(world);
    const client = await world.window("w");
    const panel = createConnectPanel({remote: client, clock: systemClock, listingTimeoutMs: 8_000});
    panels.push(panel);
    await panel.load();
    return {client, panel};
}
const idle = (panel: ConnectPanelState) => waitUntil("连接结束", () => panel.view.value.phase === "idle");

describe("沿用设置里已有的一家（输出 4）", () => {
    it("OpenAI 不沿用用 ChatGPT 登录的那家：填密钥页显示模板的缺省，不是那一家的设置", async () => {
        const {client, panel} = await open();
        const login = await client.addProvider({template: "chatgpt"});
        if (!login.ok) throw new Error(login.code);
        expect(await client.updateProvider({id: login.value.id, patch: {followSource: false}})).toMatchObject({ok: true});
        await panel.choose("openai");
        expect(panel.view.value).toMatchObject({page: "key", target: "openai", keySaved: false, current: {autoAdd: true}});
    });
});

describe("换页与返回（输出 2）", () => {
    it("问答与别的接法回到选一家，填密钥回到来的那一页，选一家再返回交给宿主", async () => {
        const {panel} = await open();
        expect(panel.view.value.templates.some((template) => template.id === "deepseek")).toBe(true);
        panel.go("ask");
        expect(panel.back()).toBe(false);
        expect(panel.view.value).toMatchObject({page: "pick", direction: "back"});
        panel.go("all");
        await panel.choose(RELAY_TARGET);
        expect(panel.view.value).toMatchObject({page: "key", from: "all"});
        panel.back();
        expect(panel.view.value.page).toBe("all");
        panel.back();
        expect(panel.back()).toBe(true);
    });

    it("有地区的模板缺省中国大陆，换地区地址跟着换", async () => {
        const {panel} = await open();
        await panel.choose("moonshot");
        expect(panel.view.value.draft).toMatchObject({region: "cn", url: "https://api.moonshot.cn/v1"});
        panel.set("region", "global");
        expect(panel.view.value.draft.url).toBe("https://api.moonshot.ai/v1");
    });
});

describe("接上与开始用（输出 6、7）", () => {
    it("中转站接上后到选模型，密钥清掉；开始用之后只有主力绑上", async () => {
        const {client, panel} = await open();
        await panel.choose(RELAY_TARGET);
        panel.set("url", BASE);
        panel.set("key", KEY);
        await panel.connect();
        expect(panel.view.value).toMatchObject({page: "pick-model", phase: "idle", failure: null, draft: {key: ""}});
        expect(panel.view.value.chosen?.id).toBe("gemma3:12b");
        expect((await panel.allModels()).map((row) => row.id)).toEqual(["gemma3:12b", "qwen3:8b"]);
        panel.pickModel((await panel.allModels())[1]!);
        await panel.use();
        const snapshot = await client.snapshot({});
        if (!snapshot.ok) throw new Error(snapshot.code);
        expect(snapshot.value.roles.filter((role) => role.model !== null).map((role) => role.id)).toEqual(["main"]);
        expect(snapshot.value.roles.find((role) => role.id === "main")!.model).toMatch(/\/qwen3:8b$/u);
    });

    it("接不上留在填密钥：说明在、密钥还在框里；设置里不留没接上的那一家；改输入收掉说明，再接就成（输出 6、13）", async () => {
        const {client, panel} = await open();
        await panel.choose(RELAY_TARGET);
        panel.set("url", BASE);
        panel.set("key", KEY);
        rejectNext = true;
        await panel.connect();
        expect(panel.view.value).toMatchObject({page: "key", failure: "busy", keySaved: false, draft: {key: KEY}});
        const failed = await client.snapshot({});
        expect(failed.ok && failed.value.providers).toEqual([]);
        panel.set("modelName", "");
        expect(panel.view.value.failure).toBeNull();
        await panel.connect();
        await idle(panel);
        expect(panel.view.value.page).toBe("pick-model");
        const snapshot = await client.snapshot({});
        expect(snapshot.ok && snapshot.value.providers.length).toBe(1);
    });

    it("测一下：先按现在填的存下，选错了格式就换成通的那一种；之后改地址收掉结果（输出 5）", async () => {
        const {client, panel} = await open();
        await panel.choose(RELAY_TARGET);
        panel.set("url", BASE);
        panel.set("key", KEY);
        panel.set("modelName", "qwen3:8b");
        panel.set("api", "anthropic-messages");
        await panel.detect();
        expect(panel.view.value.detect).toEqual({state: "switched", api: "openai-completions"});
        expect(panel.view.value.current.api).toBe("openai-completions");
        const snapshot = await client.snapshot({});
        expect(snapshot.ok && snapshot.value.providers[0]!.api).toBe("openai-completions");
        panel.set("url", `${BASE}/`);
        expect(panel.view.value.detect).toBeNull();
    });

    it("测一下四种都不通：写原因，新建的那一家不留", async () => {
        const {client, panel} = await open();
        await panel.choose(RELAY_TARGET);
        panel.set("url", `${BASE}/nowhere`);
        panel.set("key", KEY);
        rejectAll = true;
        await panel.detect();
        expect(panel.view.value).toMatchObject({detect: {state: "none"}, keySaved: false, draft: {key: KEY}});
        const snapshot = await client.snapshot({});
        expect(snapshot.ok && snapshot.value.providers).toEqual([]);
    });

    it("原来就有的那一家：贴了把错的密钥，那一家还在，框里留着刚贴的、不写“已经填过”", async () => {
        const {client, panel} = await open();
        const added = await client.addProvider({template: "blank-openai", name: "我的中转", baseUrl: BASE});
        if (!added.ok) throw new Error(added.code);
        await panel.choose(RELAY_TARGET);
        panel.set("url", BASE);
        panel.set("key", KEY);
        rejectAll = true;
        await panel.connect();
        expect(panel.view.value).toMatchObject({failure: "auth", keySaved: false, draft: {key: KEY}});
        const snapshot = await client.snapshot({});
        expect(snapshot.ok && snapshot.value.providers.map((provider) => provider.id)).toEqual([added.value.id]);
    });

    it("返回让在途的连接作废，迟到的结果不改界面", async () => {
        const {client, panel} = await open();
        await panel.choose(RELAY_TARGET);
        panel.set("url", BASE);
        panel.set("key", KEY);
        const pending = panel.connect();
        panel.back();
        await pending;
        expect(panel.view.value).toMatchObject({page: "pick", connected: null});
        const snapshot = await client.snapshot({});
        expect(snapshot.ok && snapshot.value.providers).toEqual([]);
    });
});
