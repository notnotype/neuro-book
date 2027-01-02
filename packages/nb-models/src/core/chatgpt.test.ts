/**
 * 用 ChatGPT 登录（docs/specs/models/service.md 输出 33）：真实的凭据库、真实的回环回调与 OMP 的 Responses 适配器，对着本机的假
 * ChatGPT（`testing/fake-chatgpt.ts`，授权服务加订阅通道）走完登录、发请求、刷新、失效、额度用完、退出与删除。
 * 时钟是注入的，令牌到期靠推进它。令牌都是假服务现生成的随机串，用例断言它们不出现在诊断与快照里。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import type {CoreSettings, ModelQuery, ModelRequest} from "@notnotype/nb-harness/kernel/contracts";
import {createTestSession} from "@notnotype/nb-harness/kernel/testing";
import {costGuard} from "@notnotype/nb-harness/kit/guards";
import {openCredentials} from "@notnotype/nb-harness/models";
import type {CredentialStore} from "@notnotype/nb-harness/models";
import {fail, ok} from "@notnotype/nb-runtime/remote";
import type {RemoteMethodContext} from "@notnotype/nb-runtime/remote";
import type {ConsumerIdentity} from "@notnotype/nb-runtime/services";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import type {Static} from "typebox";

import type {ModelsSettingsContract} from "../contract/settings-spec";
import type {KeyStatus} from "../contract/shapes";
import {startFakeChatgpt} from "../testing/fake-chatgpt";
import type {FakeChatgpt} from "../testing/fake-chatgpt";
import {memoryIconStore, memoryModelsConfig} from "../testing/memory-store";
import type {MemoryModelsConfig} from "../testing/memory-store";
import {createChatgptAuth} from "./chatgpt-login";
import {createModelsCore} from "./core";
import type {ModelsCore} from "./core";

type Methods = ModelsSettingsContract["methods"];

const CONSUMER: ConsumerIdentity = {instanceId: "browser-1", location: "browser", client: null, plugin: "acme.settings", entry: "browser", generation: null, via: null};
const CORE: CoreSettings = {model: null, effort: null, approvalMode: "ask", readOnly: false};
const HOST_ID = "urn:uuid:3f0b7c3e-5d0a-4c55-9a51-0c4d8b1a2e77";
const query = (model: string): ModelQuery => ({settings: {...CORE, model}, purpose: "turn", profile: "acme.writer"});
const text = {kind: "text" as const, text: "你好", origin: {kind: "fixed" as const, by: "kernel" as const}};
/** 带上订阅通道不收的参数：适配器会把它们写进请求体，通道规则要去掉。 */
const REQUEST: ModelRequest = {purpose: "turn", model: "chat/gpt-5.2", params: {maxTokens: 64, temperature: 0.3}, headers: {}, system: [], messages: [{role: "user", content: [text]}], tools: []};

let tmp = "";
let sequence = 0;
let fake: FakeChatgpt;
const opened: Array<{readonly core: ModelsCore; readonly credentials: CredentialStore | null}> = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("nb-models", "chatgpt");
    fake = await startFakeChatgpt();
});
afterEach(async () => {
    for (const {core, credentials} of opened.splice(0)) {
        await core.close();
        credentials?.close();
    }
    // 假服务在用例之间复位到“一切正常”：上一个用例改的模式不串到下一个。
    fake.set({authorize: "approve", refresh: "ok", revoke: "ok", usageLimit: false, expiresIn: 3600, jwks: "ok"});
});
afterAll(async () => {
    await fake.stop();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** `share`：接着用另一个世界的设置与凭据库（同一个状态根换一个宿主再开），凭据库由原来的世界关。 */
async function start(options: {readonly chatgpt?: boolean; readonly autoUpdate?: boolean; readonly share?: {readonly credentials: CredentialStore; readonly config: MemoryModelsConfig}} = {}) {
    sequence += 1;
    const credentials = options.share?.credentials ?? await openCredentials(join(tmp, `credentials-${String(sequence)}.db`));
    const config = options.share?.config ?? memoryModelsConfig({autoUpdate: options.autoUpdate ?? false});
    const records: Array<{readonly event: string; readonly message: string; readonly data: unknown}> = [];
    const clock = {now: Date.now()};
    const core = createModelsCore({
        config, credentials, env: {}, secret: "nb-models-test-secret", icons: memoryIconStore(), catalogUrl: null, now: () => clock.now,
        record: (_level, event, message, data) => void records.push({event, message, data}),
        ...(options.chatgpt === false ? {} : {chatgpt: {appName: "NeuroBook", hostId: async () => HOST_ID, endpoints: fake.endpoints, apiBase: fake.apiBase, preferredPort: 0, revokeBackoffMs: []}}),
    });
    opened.push({core, credentials: options.share === undefined ? credentials : null});
    await core.start();
    const remote = core.remote(CONSUMER);
    const call = <Name extends keyof Methods>(name: Name, input: Static<Methods[Name]["input"]>) =>
        remote.methods[name](input as never, {signal: new AbortController().signal, ok, fail} as unknown as RemoteMethodContext<Methods[Name]>);
    const key = (id = "chat"): KeyStatus | undefined => core.service.snapshot().providers.find((item) => item.id === id)?.key;
    const send = async (model = "chat/gpt-5.2") => {
        const resolved = core.service.port().resolve(query(model));
        if (!resolved.ok) throw new Error(`resolve: ${resolved.code}`);
        return resolved.call(REQUEST, new AbortController().signal, () => undefined);
    };
    return {core, credentials, config, records, clock, call, key, send};
}

type Started = Awaited<ReturnType<typeof start>>;

/** 添加一家 ChatGPT、登录并等到已登录。 */
async function signIn(world: Started): Promise<void> {
    if (world.key() === undefined) expect(await world.call("addProvider", {template: "chatgpt", name: "chat"})).toEqual({ok: true, value: {id: "chat"}});
    const started = await world.call("login", {provider: "chat"});
    if (!started.ok) throw new Error(`login: ${started.code}`);
    expect(await fake.browse(started.value.url)).toBe(200);
    await waitUntil("已登录", () => world.key()?.kind === "login" && (world.key() as {state: string}).state === "signed-in");
}

/** 诊断与快照里不能出现任何令牌（发出过的全部，含已轮换掉的）。 */
function expectNoTokens(world: Started): void {
    const exposed = JSON.stringify([world.records, world.core.service.snapshot()]);
    for (const value of fake.issued()) expect(exposed.includes(value)).toBe(false);
}

describe("用 ChatGPT 登录（输出 33）", () => {
    it("添加、登录、按账号拉模型列表、发请求：令牌只在请求头里，请求体去掉通道不收的字段", async () => {
        const world = await start();
        const template = await world.call("templates", {});
        expect(template.ok && template.value.find((item) => item.id === "chatgpt")).toMatchObject({addable: true, access: "login"});
        expect(await world.call("addProvider", {template: "chatgpt", name: "chat"})).toEqual({ok: true, value: {id: "chat"}});
        expect(world.key()).toEqual({kind: "login", state: "signed-out", account: null, error: null, limited: false});
        expect(world.core.service.port().resolve(query("chat/gpt-5.2"))).toEqual({ok: false, code: "no-credentials", provider: "chat"});

        const started = await world.call("login", {provider: "chat"});
        if (!started.ok) throw new Error("login");
        expect(world.key()).toMatchObject({state: "pending"});
        // 首次登录是动态注册：带应用名与主机 id，回调地址在 127.0.0.1。
        const authorize = Object.fromEntries(new URL(started.value.url).searchParams);
        expect(authorize).toMatchObject({client_id: "dynamic_agent_client", agent_name_hint: "NeuroBook", ext_agent_host_id: HOST_ID, response_type: "code", code_challenge_method: "S256", resource: "https://api.openai.com/v1"});
        expect(authorize.scope!.split(" ")).toContain("chatgpt.tokens.use.direct");
        expect(new URL(authorize.redirect_uri!).hostname).toBe("127.0.0.1");

        expect(await fake.browse(started.value.url)).toBe(200);
        await waitUntil("已登录", () => (world.key() as {state?: string}).state === "signed-in");
        expect(world.key()).toEqual({kind: "login", state: "signed-in", account: "writer@example.com", error: null, limited: false});
        expect(world.credentials.login("chat")).toMatchObject({clientId: "oaiapp_fake_issued_client_0001", subject: "user-fake-0001", hostId: HOST_ID});

        // 列表按这个账号拉：只列 visibility 为 list 的。
        expect(await world.call("refreshSource", {provider: "chat"})).toEqual({ok: true, value: null});
        await waitUntil("列表拉到", () => world.core.service.snapshot().providers[0]?.source.state === "ok");
        const rows = await world.call("providerModels", {provider: "chat", offset: 0, limit: 200});
        expect(rows.ok && rows.value.rows.map((row) => row.id)).toEqual(["gpt-5.2"]);
        expect(fake.modelListAuthorizations.at(-1)).toBe(`Bearer ${fake.tokens().access}`);

        const response = await world.send();
        expect(response.stopReason).toBe("stop");
        const sent = fake.responses.at(-1)!;
        expect(sent.authorization).toBe(`Bearer ${fake.tokens().access}`);
        expect(sent.body).toMatchObject({model: "gpt-5.2", store: false, stream: true});
        for (const field of ["temperature", "max_output_tokens", "previous_response_id", "prompt_cache_retention", "metadata"]) expect(sent.body[field]).toBeUndefined();
        expectNoTokens(world);
    });

    it("快到期时自动刷新：并发的请求只刷新一次，刷新令牌轮换后旧的作废", async () => {
        const world = await start();
        await signIn(world);
        const first = fake.tokens();
        world.clock.now += 3550 * 1000;
        const before = fake.refreshCount();
        const [a, b] = await Promise.all([world.send(), world.send()]);
        expect([a.stopReason, b.stopReason]).toEqual(["stop", "stop"]);
        expect(fake.refreshCount() - before).toBe(1);
        expect(fake.tokens().refresh).not.toBe(first.refresh);
        expect(world.credentials.login("chat")?.refresh).toBe(fake.tokens().refresh);
        expect(fake.responses.slice(-2).every((item) => item.authorization === `Bearer ${fake.tokens().access}`)).toBe(true);
        expectNoTokens(world);
    });

    it("刷新令牌失效：请求以 login-required 失败、状态转成要重新登录；重新登录沿用发回的 client、不再带应用名", async () => {
        const world = await start();
        await signIn(world);
        fake.set({refresh: "dead"});
        world.clock.now += 3550 * 1000;
        const response = await world.send();
        expect(response).toMatchObject({stopReason: "error", error: {kind: "auth", code: "login-required"}});
        expect(world.key()).toMatchObject({state: "expired", account: "writer@example.com"});
        expect(world.core.service.port().resolve(query("chat/gpt-5.2"))).toEqual({ok: false, code: "no-credentials", provider: "chat"});
        expect(world.records.map((item) => item.event)).toContain("models.login.expired");

        fake.set({refresh: "ok"});
        await signIn(world);
        const again = fake.authorizeRequests.at(-1)!;
        expect(again.client_id).toBe("oaiapp_fake_issued_client_0001");
        expect(again.agent_name_hint).toBeUndefined();
        expect(again.id_token_hint).toBeDefined();
        expect((await world.send()).stopReason).toBe("stop");
        expectNoTokens(world);
    });

    it("刷新暂时失败：请求以 network 失败、可重试，登录与令牌都留着", async () => {
        const world = await start();
        await signIn(world);
        const stored = world.credentials.login("chat");
        fake.set({refresh: "down"});
        world.clock.now += 3550 * 1000;
        expect(await world.send()).toMatchObject({stopReason: "error", error: {kind: "network", code: "login-refresh-failed", retryable: true}});
        expect(world.key()).toMatchObject({state: "signed-in"});
        expect(world.credentials.login("chat")?.refresh).toBe(stored?.refresh);
        fake.set({refresh: "ok"});
        expect((await world.send()).stopReason).toBe("stop");
    });

    it("额度用完：请求只发一次、以 quota 失败，快照标出 limited，下一次成功后清掉", async () => {
        const world = await start();
        await signIn(world);
        fake.set({usageLimit: true});
        const before = fake.responses.length;
        // 额度用完不重发：只发了一次，以 quota、chatgpt-usage-limit 结束（重发也不会好）。
        expect(await world.send()).toMatchObject({stopReason: "error", error: {kind: "quota", code: "chatgpt-usage-limit", status: 429}});
        expect(fake.responses.length - before).toBe(1);
        expect(world.key()).toMatchObject({state: "signed-in", limited: true});
        fake.set({usageLimit: false});
        expect((await world.send()).stopReason).toBe("stop");
        expect(world.key()).toMatchObject({limited: false});
    });

    it("登录没成功：拒绝、没授予订阅额度、新注册没发回 client 各自留下原因；state 不符的回调不算这次登录", async () => {
        const world = await start();
        expect(await world.call("addProvider", {template: "chatgpt", name: "chat"})).toMatchObject({ok: true});
        for (const [mode, reason] of [["deny", "denied"], ["no-plan", "missing-scope"], ["no-client", "failed"]] as const) {
            fake.set({authorize: mode});
            const started = await world.call("login", {provider: "chat"});
            if (!started.ok) throw new Error("login");
            await fake.browse(started.value.url);
            await waitUntil(`登录失败：${reason}`, () => (world.key() as {error?: string}).error === reason);
            expect(world.key()).toMatchObject({state: "signed-out", error: reason});
            expect(world.credentials.login("chat")).toBeNull();
        }
        fake.set({authorize: "approve"});
        const started = await world.call("login", {provider: "chat"});
        if (!started.ok) throw new Error("login");
        expect(world.key()).toMatchObject({state: "pending", error: null});
        expect(await fake.browse(started.value.url, {state: "forged"})).toBe(404);
        expect(world.key()).toMatchObject({state: "pending"});
        expect(await world.call("cancelLogin", {provider: "chat"})).toEqual({ok: true, value: null});
        expect(world.key()).toMatchObject({state: "signed-out", error: null});
    });

    it("退出登录：先注销刷新令牌再删登录行；注销失败照样删、交回 revoked: false", async () => {
        const world = await start();
        await signIn(world);
        const refresh = fake.tokens().refresh;
        expect(await world.call("logout", {provider: "chat"})).toEqual({ok: true, value: {revoked: true}});
        expect(fake.revoked.at(-1)).toEqual({token: refresh, token_type_hint: "refresh_token", client_id: "oaiapp_fake_issued_client_0001"});
        expect(world.credentials.login("chat")).toBeNull();
        expect(world.key()).toMatchObject({state: "signed-out", account: null});

        await signIn(world);
        fake.set({revoke: "down"});
        expect(await world.call("logout", {provider: "chat"})).toEqual({ok: true, value: {revoked: false}});
        expect(world.credentials.login("chat")).toBeNull();
        expect(world.records.map((item) => item.event)).toContain("models.login.revoke-failed");
    });

    it("删服务商先注销；登录型服务商不收密钥、协议、地址与认证方式的改动", async () => {
        const world = await start();
        await signIn(world);
        for (const result of [
            await world.call("setKey", {provider: "chat", value: "sk-not-used"}),
            await world.call("clearKey", {provider: "chat"}),
            await world.call("updateProvider", {id: "chat", patch: {baseUrl: "https://evil.example/v1"}}),
            await world.call("updateProvider", {id: "chat", patch: {api: "openai-completions"}}),
            await world.call("updateProvider", {id: "chat", patch: {auth: "bearer"}}),
        ]) expect(result).toMatchObject({ok: false, code: "invalid-value"});
        expect(await world.call("updateProvider", {id: "chat", patch: {name: "我的 ChatGPT"}})).toEqual({ok: true, value: null});
        const revokedBefore = fake.revoked.length;
        expect(await world.call("removeProvider", {id: "chat"})).toEqual({ok: true, value: null});
        expect(fake.revoked.length).toBe(revokedBefore + 1);
        expect(world.credentials.login("chat")).toBeNull();
    });

    it("系统提示并进 instructions：请求里没有 system、developer 角色的消息", async () => {
        const world = await start();
        await signIn(world);
        const resolved = world.core.service.port().resolve(query("chat/gpt-5.2"));
        if (!resolved.ok) throw new Error(resolved.code);
        const response = await resolved.call({...REQUEST, system: [{...text, text: "你是写作助手"}]}, new AbortController().signal, () => undefined);
        expect(response.stopReason).toBe("stop");
        const body = fake.responses.at(-1)!.body;
        expect(String(body.instructions)).toContain("你是写作助手");
        const roles = (body.input as Array<{role?: string}>).map((item) => item.role);
        expect(roles).not.toContain("system");
        expect(roles).not.toContain("developer");
    });

    it("自动更新开着：登录成功后按这个账号拉一次模型列表", async () => {
        const world = await start({autoUpdate: true});
        await signIn(world);
        await waitUntil("列表拉到", () => world.core.service.snapshot().providers[0]?.source.state === "ok");
        expect(fake.modelListAuthorizations.at(-1)).toBe(`Bearer ${fake.tokens().access}`);
    });

    it("ID 令牌验不过：登录以 failed 结束、不写登录行；刷新时验不过照收新令牌，账户沿用上一次", async () => {
        const world = await start();
        expect(await world.call("addProvider", {template: "chatgpt", name: "chat"})).toMatchObject({ok: true});
        fake.set({jwks: "down"});
        const started = await world.call("login", {provider: "chat"});
        if (!started.ok) throw new Error("login");
        expect(await fake.browse(started.value.url)).toBe(400);
        await waitUntil("登录失败", () => (world.key() as {error?: string}).error === "failed");
        expect(world.credentials.login("chat")).toBeNull();

        fake.set({jwks: "ok"});
        await signIn(world);
        fake.set({jwks: "down"});
        world.clock.now += 3550 * 1000;
        expect((await world.send()).stopReason).toBe("stop");
        // 服务端已经轮换：库里必须是新的刷新令牌，否则下一次刷新用的是作废的那枚。
        expect(world.credentials.login("chat")).toMatchObject({refresh: fake.tokens().refresh, subject: "user-fake-0001", email: "writer@example.com"});
        expect(world.key()).toMatchObject({state: "signed-in", account: "writer@example.com"});
    });

    it("重新登录发回另一个 client：failed，原来的登录行不动", async () => {
        const world = await start();
        await signIn(world);
        const before = world.credentials.login("chat");
        fake.set({authorize: "other-client"});
        const started = await world.call("login", {provider: "chat"});
        if (!started.ok) throw new Error("login");
        expect(await fake.browse(started.value.url)).toBe(400);
        await waitUntil("登录失败", () => (world.key() as {error?: string}).error === "failed");
        expect(world.credentials.login("chat")).toEqual(before);
        expect(world.key()).toMatchObject({state: "signed-in"});
    });

    it("请求得 401：访问令牌记成已到期，下一次请求先刷新再发", async () => {
        const world = await start();
        await signIn(world);
        fake.dropAccess();
        expect(await world.send()).toMatchObject({stopReason: "error", error: {kind: "auth", status: 401}});
        await waitUntil("记成已到期", () => world.credentials.login("chat")?.expires === 0);
        const before = fake.refreshCount();
        expect((await world.send()).stopReason).toBe("stop");
        expect(fake.refreshCount() - before).toBe(1);
    });

    it("换令牌期间取消了登录：回调页说没登上，换到的令牌作废、不写库", async () => {
        const world = await start();
        expect(await world.call("addProvider", {template: "chatgpt", name: "chat"})).toMatchObject({ok: true});
        const started = await world.call("login", {provider: "chat"});
        if (!started.ok) throw new Error("login");
        const held = fake.holdToken();
        const browsed = fake.browse(started.value.url);
        await held.reached;
        expect(await world.call("cancelLogin", {provider: "chat"})).toEqual({ok: true, value: null});
        held.release();
        expect(await browsed).toBe(400);
        await waitUntil("作废换到的令牌", () => fake.revoked.some((item) => item.token === fake.tokens().refresh));
        expect(world.credentials.login("chat")).toBeNull();
        expect(world.key()).toMatchObject({state: "signed-out"});
    });

    it("刷新期间退出了登录：刷新换来的令牌作废，不写回", async () => {
        const world = await start();
        await signIn(world);
        world.clock.now += 3550 * 1000;
        const held = fake.holdToken();
        const sending = world.send();
        await held.reached;
        expect(await world.call("logout", {provider: "chat"})).toEqual({ok: true, value: {revoked: true}});
        held.release();
        expect(await sending).toMatchObject({stopReason: "error", error: {kind: "auth", code: "login-required"}});
        await waitUntil("作废刷新换来的令牌", () => fake.revoked.some((item) => item.token === fake.tokens().refresh));
        expect(world.credentials.login("chat")).toBeNull();
    });

    it("宿主没开登录时库里留着的登录行不认：显示没登录，解析为 no-credentials", async () => {
        const first = await start();
        await signIn(first);
        const second = await start({chatgpt: false, share: first});
        expect(second.key()).toMatchObject({kind: "login", state: "signed-out", account: null});
        expect(second.core.service.port().resolve(query("chat/gpt-5.2"))).toEqual({ok: false, code: "no-credentials", provider: "chat"});
    });

    it("宿主没开登录：模板表里没有 ChatGPT，也不能添加", async () => {
        const world = await start({chatgpt: false});
        const templates = await world.call("templates", {});
        expect(templates.ok && templates.value.some((item) => item.id === "chatgpt")).toBe(false);
        expect(await world.call("addProvider", {template: "chatgpt"})).toMatchObject({ok: false, code: "unknown-template"});
    });

    it("订阅登录不按美元计入费用上限：usage.cost 为 0、令牌数照常统计，在极低 warnCost/maxCost 护栏下不告警、不报单价未知、不拒发", async () => {
        const world = await start();
        await signIn(world);
        // 单独直连一次：OpenAI 目录里 gpt-5.2 有美元单价，但订阅登录回复的 usage.cost 必须为 0、token 正常。
        const direct = await world.send("chat/gpt-5.2");
        expect(direct.stopReason).toBe("stop");
        expect(direct.usage.input).toBeGreaterThan(0);
        expect(direct.usage.output).toBeGreaterThan(0);
        expect(direct.usage.cost).toBe(0);

        // 接入真实内核与 costGuard（极低阈值）：连续两轮均正常完成，既不发 costWarned / costUnpriced，也不以 cost-limit 拒发。
        const COST = "kit.cost-guard";
        await using session = await createTestSession({
            models: world.core.service.port(),
            extensions: [{extension: costGuard({id: COST, limits: () => ({warnCost: 0.00001, maxCost: 0.00001})}), plugin: "kit"}],
        });
        const changed = await session.raw.changeSettings({commandId: "set-chatgpt", patch: {core: {model: "chat/gpt-5.2"}}});
        expect(changed.ok).toBe(true);

        const beforeTurns = fake.responses.length;
        const first = await session.say("第一句");
        expect(first.result.reason).toBe("completed");
        expect(first.result.usage.input).toBeGreaterThan(0);
        expect(first.result.usage.output).toBeGreaterThan(0);
        expect(first.result.usage.cost).toBe(0);

        const second = await session.say("第二句");
        expect(second.result.reason).toBe("completed");
        expect(second.result.usage.cost).toBe(0);

        // 同会话连续两轮（本测试指向本地假地址，按 generic-endpoint 补发 session_id / conversation_id；官方地址的 x-client-request-id
        // 与 officialEndpoint 护栏由 nb-harness 的 omp-cache-affinity.test.ts 覆盖）：固定同一 session_id / conversation_id /
        // prompt_cache_key，且绝不发出 previous_response_id。
        const turnWires = fake.responses.slice(beforeTurns);
        expect(turnWires).toHaveLength(2);
        const [firstWire, secondWire] = turnWires as [(typeof turnWires)[number], (typeof turnWires)[number]];
        expect(firstWire.headers.get("session_id")).toBeTruthy();
        expect(secondWire.headers.get("session_id")).toBe(firstWire.headers.get("session_id"));
        expect(firstWire.headers.get("conversation_id")).toBeTruthy();
        expect(secondWire.headers.get("conversation_id")).toBe(firstWire.headers.get("conversation_id"));
        expect(firstWire.body.prompt_cache_key).toBeTruthy();
        expect(secondWire.body.prompt_cache_key).toBe(firstWire.body.prompt_cache_key);
        expect(firstWire.body.previous_response_id).toBeUndefined();
        expect(secondWire.body.previous_response_id).toBeUndefined();

        const events = (await session.raw.log({afterSeq: 0, limit: 100_000})).events;
        expect(events.filter((event) => event.type === `${COST}/costWarned`)).toHaveLength(0);
        expect(events.filter((event) => event.type === `${COST}/costUnpriced`)).toHaveLength(0);
        const snap = await session.raw.snapshot();
        expect(snap.usage.input).toBeGreaterThan(0);
        expect(snap.usage.output).toBeGreaterThan(0);
        expect(snap.usage.cost).toBe(0);
        expect(snap.usage.unpriced).toBe(0);
    });
});

describe("登录的回调服务器", () => {
    it("时限内没回调：以 timeout 结束，回调地址随之关掉", async () => {
        // 产品的时限是 10 分钟；这里只验到点结束与关掉回调，把时限调短。
        const auth = createChatgptAuth({endpoints: fake.endpoints, appName: "NeuroBook", preferredPort: 0, timeoutMs: 20});
        const attempt = await auth.start({hostId: HOST_ID, previous: null});
        expect(await attempt.result).toMatchObject({ok: false, reason: "timeout"});
        const redirect = new URL(new URL(attempt.url).searchParams.get("redirect_uri")!);
        expect(await fetch(redirect).then((response) => response.status, () => "closed")).toBe("closed");
    });
});

describe("凭据库按行存（输出 2）", () => {
    it("写 API Key 不碰同一家的登录行，写登录行同一账号更新原行", async () => {
        sequence += 1;
        const credentials = await openCredentials(join(tmp, `credentials-${String(sequence)}.db`));
        try {
            const login = {access: "a1", refresh: "r1", expires: 1, clientId: "oaiapp_x", hostId: HOST_ID, subject: "sub-1", scopes: ["chatgpt.tokens.use.direct"]};
            await credentials.setLogin("p", login);
            await credentials.set("p", "sk-one");
            await credentials.set("p", "sk-two");
            expect(credentials.get("p")).toBe("sk-two");
            expect(credentials.login("p")).toMatchObject({access: "a1", subject: "sub-1"});
            await credentials.setLogin("p", {...login, access: "a2", refresh: "r2"});
            expect(credentials.login("p")).toMatchObject({access: "a2", refresh: "r2"});
            // 写登录行删掉这家的 API Key 行；换了账号时旧账号的行删掉，一家只留一个账号。
            await credentials.set("p", "sk-three");
            await credentials.setLogin("p", {...login, access: "a3", refresh: "r3"});
            expect(credentials.get("p")).toBeNull();
            await credentials.setLogin("p", {...login, subject: "sub-2", access: "b1", refresh: "rb1"});
            expect(credentials.login("p")).toMatchObject({subject: "sub-2", access: "b1"});
            await credentials.clearLogin("p");
            expect(credentials.login("p")).toBeNull();
        } finally {
            credentials.close();
        }
    });
});
