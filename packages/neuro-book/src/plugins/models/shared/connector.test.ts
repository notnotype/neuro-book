/**
 * 接上模型的流程（connector.ts，docs/specs/models/connect.md 输出 4、5、8、10 到 13）：真实的模型服务端与设置文件，窗口经真实的
 * 远程合同调用；模型请求发往本机起的 OpenAI 兼容端点，失败照各家真实的形状回。密钥都是假的、只发往本机端点。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {modelsWorld} from "nbook/plugins/models/testing/world";
import type {ModelsClient, ModelsWorld} from "nbook/plugins/models/testing/world";

import {createModelConnector} from "./connector";
import type {ConnectProgress, ConnectRequest} from "./connector";

const KEY = "sk-connect-test-not-real-0001";
/** 下一次对话请求怎么回；null 是正常回一句。列表照常。 */
let chat: "401" | "402" | "429" | "404-model" | null = null;
/** 列表与对话都回 404：这个地址上没有接口。 */
let nothingHere = false;
/** 名单里的模型不说一次能读多少（多数中转站）。 */
let silentWindows = false;
const endpoint = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
        const path = new URL(request.url).pathname;
        if (nothingHere) return new Response("Not Found", {status: 404});
        if (path.endsWith("/models") && silentWindows) return Response.json({object: "list", data: [{id: "relay-a", object: "model"}, {id: "relay-b", object: "model"}]});
        if (path.endsWith("/models")) return Response.json({object: "list", data: [{id: "qwen3:8b", object: "model", context_length: 32_000}, {id: "gemma3:12b", object: "model", context_length: 32_000}]});
        await request.text();
        const failure = chat;
        chat = null;
        if (failure === "401") return Response.json({error: {message: "Incorrect API key provided", type: "invalid_request_error", code: "invalid_api_key"}}, {status: 401});
        if (failure === "402") return Response.json({error: {message: "Insufficient Balance", type: "unknown_error"}}, {status: 402});
        if (failure === "429") return Response.json({error: {message: "Rate limit reached", type: "requests"}}, {status: 429});
        if (failure === "404-model") return Response.json({error: {message: "The model `mine` does not exist or you do not have access to it.", type: "invalid_request_error", code: "model_not_found"}}, {status: 404});
        const chunk = (body: object) => `data: ${JSON.stringify({id: "c", object: "chat.completion.chunk", created: 0, model: "m", ...body})}\n\n`;
        return new Response(chunk({choices: [{index: 0, delta: {role: "assistant", content: "好"}, finish_reason: null}]}) + chunk({choices: [{index: 0, delta: {}, finish_reason: "stop"}]}) + "data: [DONE]\n\n", {headers: {"content-type": "text/event-stream"}});
    },
});
const BASE = `http://127.0.0.1:${String(endpoint.port)}/v1`;
/** 一个没人监听的端口：先占住再放掉。 */
const closed = (() => {
    const server = Bun.serve({port: 0, hostname: "127.0.0.1", fetch: () => new Response("")});
    const port = server.port;
    void server.stop(true);
    return `http://127.0.0.1:${String(port)}/v1`;
})();

let root = "";
let counter = 0;
const worlds: ModelsWorld[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-models", "connector");
});
afterEach(async () => {
    chat = null;
    nothingHere = false;
    silentWindows = false;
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
    const connector = createModelConnector({remote: client, clock: systemClock, listingTimeoutMs: 8_000, catalogWaitMs: 2_000});
    return {client, connector};
}
async function snapshotOf(client: ModelsClient) {
    const result = await client.snapshot({});
    if (!result.ok) throw new Error(result.code);
    return result.value;
}
const relay = (patch: Partial<ConnectRequest> = {}): ConnectRequest => ({template: "blank-openai", name: "relay.example", key: KEY, patch: {baseUrl: BASE}, ...patch});
const run = (connector: Awaited<ReturnType<typeof open>>["connector"], request: ConnectRequest, progress?: (step: ConnectProgress) => void) => connector.connect(request, {signal: new AbortController().signal, ...(progress === undefined ? {} : {progress})});

describe("接上（输出 4、6、8）", () => {
    it("中转站：建出一家、写密钥、拉到列表、按偏好挑、真的连一次；进度依次是正在连、找到 N 个、试着说一句话；主力只在 bindMain 之后绑上", async () => {
        const {client, connector} = await open();
        const steps: ConnectProgress[] = [];
        const result = await run(connector, relay({prefer: ["gemma3:12b"]}), (step) => steps.push(step));
        if (!result?.ok) throw new Error(`not connected: ${JSON.stringify(result)}`);
        expect(result.reference.endsWith("/gemma3:12b")).toBe(true);
        expect(steps).toEqual([{phase: "connecting"}, {phase: "listed", count: 2}, {phase: "checking"}]);
        const before = await snapshotOf(client);
        expect(before.providers).toHaveLength(1);
        expect(before.providers[0]!.key.kind).toBe("stored");
        expect(before.roles.every((role) => role.model === null)).toBe(true);
        expect(await connector.bindMain(result.reference)).toEqual({ok: true});
        const after = await snapshotOf(client);
        expect(after.roles.filter((role) => role.model !== null).map((role) => [role.id, role.model])).toEqual([["main", result.reference]]);
    });

    it("同一模板、同一地址再走一遍用原来那一家，密钥留空沿用已存的；没有偏好时取列表里第一个能用的", async () => {
        const {client, connector} = await open();
        expect(await run(connector, relay())).toMatchObject({ok: true});
        expect(await run(connector, relay({key: "", name: "另一个名字"}))).toMatchObject({ok: true});
        expect((await snapshotOf(client)).providers).toHaveLength(1);
    });

    it("设置里只有用 ChatGPT 登录的那家时，接 OpenAI 另建一家，不沿用它（输出 4，service.md 输出 33）", async () => {
        const {client, connector} = await open();
        const login = await client.addProvider({template: "chatgpt"});
        if (!login.ok) throw new Error(login.code);
        // 只建出那一家，不拉列表、不检测：不会真的请求 OpenAI。
        const result = await connector.prepare({template: "openai", key: KEY}, {signal: new AbortController().signal});
        if (result?.ok !== true) throw new Error("expected a provider");
        const providers = (await snapshotOf(client)).providers;
        expect(providers.map((provider) => [provider.template, provider.key.kind])).toEqual([["openai", "login"], ["openai", "stored"]]);
        expect(result.provider).toBe(providers[1]!.id);
        await result.discard();
        expect((await snapshotOf(client)).providers.map((provider) => provider.id)).toEqual([login.value.id]);
    });

    it("要密钥却没填也没存过：不发请求，直接是 auth，设置里不留这一家（输出 13）", async () => {
        const {client, connector} = await open();
        expect(await run(connector, relay({key: ""}))).toMatchObject({ok: false, failure: "auth"});
        expect((await snapshotOf(client)).providers).toEqual([]);
    });

    it("只写用户改过、而且与现在不同的项：请求头写进去，没给的协议仍跟随缺省", async () => {
        const {client, connector} = await open();
        expect(await run(connector, relay({patch: {baseUrl: BASE, headers: {"x-team": "writers"}}}))).toMatchObject({ok: true});
        const provider = (await snapshotOf(client)).providers[0]!;
        expect(provider.headers).toEqual({"x-team": "writers"});
        expect(provider.api).toBe(provider.templateApi);
    });

    it("作废：signal 中止后交回 null，不再往下写", async () => {
        const {client, connector} = await open();
        const stop = new AbortController();
        const pending = connector.connect(relay(), {signal: stop.signal, progress: (step) => {
            if (step.phase === "listed") stop.abort();
        }});
        expect(await pending).toBeNull();
        expect((await snapshotOf(client)).roles.every((role) => role.model === null)).toBe(true);
    });
});

describe("接不上（输出 10 到 13）", () => {
    it.each([
        ["401", "auth"],
        ["402", "quota"],
        ["429", "busy"],
    ] as const)("服务商回 %s：%s，原话带回来", async (status, failure) => {
        const {client, connector} = await open();
        chat = status;
        const result = await run(connector, relay());
        expect(result).toMatchObject({ok: false, failure, provider: null, keySaved: false});
        expect((await snapshotOf(client)).providers).toEqual([]);
        expect(result?.ok === false && result.raw).toBeTruthy();
    });

    it("手填的模型名服务商说没有：model，这次加进去的那一行去掉；原来就有的不动（输出 12）", async () => {
        const {client, connector} = await open();
        const first = await run(connector, relay());
        if (first?.ok !== true) throw new Error("expected a provider");
        chat = "404-model";
        const result = await run(connector, relay({key: "", model: {id: "mine", contextWindow: 16_000}}));
        expect(result).toMatchObject({ok: false, failure: "model", model: "mine", provider: first.provider});
        if (result?.ok !== false || result.provider === null) throw new Error("expected a provider");
        const gone = await client.modelsByReference({references: [`${result.provider}/mine`]});
        expect(gone.ok && gone.value[0]!.row).toBeNull();
        // 原来就在列表里的模型被说没有：不删。
        chat = "404-model";
        expect(await run(connector, relay({key: "", model: {id: "qwen3:8b"}}))).toMatchObject({ok: false, failure: "model"});
        const kept = await client.modelsByReference({references: [`${result.provider}/qwen3:8b`]});
        expect(kept.ok && kept.value[0]!.row).not.toBeNull();
    });

    it("没接上的不留：同样的内容再接一次就成，设置里只有一家；原来就接好的那一家出了错还在", async () => {
        const {client, connector} = await open();
        chat = "429";
        expect(await run(connector, relay())).toMatchObject({ok: false, failure: "busy"});
        expect((await snapshotOf(client)).providers).toEqual([]);
        expect(await run(connector, relay())).toMatchObject({ok: true});
        chat = "429";
        expect(await run(connector, relay({key: ""}))).toMatchObject({ok: false, failure: "busy", provider: expect.any(String)});
        expect((await snapshotOf(client)).providers).toHaveLength(1);
    });

    it("接到一半作废：新建的那一家收回；马上又接同一家时，作废的那次不会把后一次正在用的删掉", async () => {
        const {client, connector} = await open();
        const first = new AbortController();
        const listed = Promise.withResolvers<void>();
        const abandoned = connector.connect(relay(), {signal: first.signal, progress: ({phase}) => {
            if (phase === "checking") listed.resolve();
        }});
        await listed.promise;
        first.abort();
        const [gone, second] = await Promise.all([abandoned, run(connector, relay())]);
        expect(gone).toBeNull();
        expect(second).toMatchObject({ok: true});
        expect((await snapshotOf(client)).providers).toHaveLength(1);

        const {client: other, connector: again} = await open();
        const only = new AbortController();
        const alone = again.connect(relay(), {signal: only.signal, progress: ({phase}) => {
            if (phase === "checking") only.abort();
        }});
        expect(await alone).toBeNull();
        expect((await snapshotOf(other)).providers).toEqual([]);
    });

    it("拒绝连接：network；本机服务连不上是 local", async () => {
        const {connector} = await open();
        expect(await run(connector, relay({patch: {baseUrl: closed}}))).toMatchObject({ok: false, failure: "network"});
        expect(await run(connector, {template: "blank-local", name: "Ollama", key: "", patch: {baseUrl: closed}})).toMatchObject({ok: false, failure: "local"});
    });

    it("地址上没有接口：address", async () => {
        const {connector} = await open();
        nothingHere = true;
        expect(await run(connector, relay())).toMatchObject({ok: false, failure: "address"});
    });

    it("手填模型没给窗口：window", async () => {
        const {connector} = await open();
        expect(await run(connector, relay({model: {id: "mine"}}))).toMatchObject({ok: false, failure: "window", model: "mine"});
    });

    it("名单里没有一个说了窗口：window，说出是哪个模型、还有哪几个；这一家先收回，补上那一个的窗口再连就通", async () => {
        silentWindows = true;
        const {client, connector} = await open();
        const first = await run(connector, relay());
        expect(first).toMatchObject({ok: false, failure: "window", raw: null, model: "relay-a", incomplete: ["relay-a", "relay-b"], provider: null, keySaved: false});
        expect((await snapshotOf(client)).providers).toEqual([]);
        expect(await run(connector, relay({model: {id: "relay-b", contextWindow: 128_000}}))).toMatchObject({ok: true, model: {id: "relay-b", contextWindow: 128_000}});
    });

    it("只给了窗口没说哪个模型：名单里没有能用的时拿它补第一个；有能用的时不碰", async () => {
        silentWindows = true;
        const quiet = await open();
        expect(await run(quiet.connector, relay({assumeWindow: 64_000}))).toMatchObject({ok: true, model: {id: "relay-a", contextWindow: 64_000}});
        silentWindows = false;
        const told = await open();
        expect(await run(told.connector, relay({assumeWindow: 64_000}))).toMatchObject({ok: true, model: {contextWindow: 32_000}});
    });
});
