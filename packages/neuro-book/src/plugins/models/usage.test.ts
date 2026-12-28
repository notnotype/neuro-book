/**
 * 模型用量的计数（docs/specs/stats/local.md 输出 9、验收 2）：Agent 的场地（真实服务端内核、真实设置与模型服务、手动时钟）上另装真实的
 * `nbook.storage` 与 `nbook.stats`；模型是本机的 OpenAI 兼容端点。数经统计的只读服务读，读之前把手动时钟推过一次 5 秒的写入。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {fail, ok} from "@notnotype/nb-runtime/remote";
import type {ConsumerIdentity} from "@notnotype/nb-runtime/services";
import {defineProfile} from "@notnotype/nb-harness/kernel";
import type {CoreSettings, ModelRequest, ModelResponse, SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import {openCredentials} from "@notnotype/nb-harness/models";
import {createModelsCore} from "@notnotype/nb-models/core";
import {memoryIconStore, memoryModelsConfig, startFakeChatgpt} from "@notnotype/nb-models/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {agentProfile} from "nbook/plugins/agent/shared/points";
import {fakeEndpoint, localModelSettings} from "nbook/plugins/agent/testing/endpoint";
import type {FakeEndpoint} from "nbook/plugins/agent/testing/endpoint";
import {agentWorld} from "nbook/plugins/agent/testing/world";
import type {AgentWorld} from "nbook/plugins/agent/testing/world";
import {plotServerPlugin} from "nbook/plugins/plot/backend/server";
import {descriptor as plotDescriptor} from "nbook/plugins/plot/plugin";
import {plotModelContract} from "nbook/plugins/plot/shared/model";
import {FLUSH_DELAY_MS} from "nbook/plugins/stats/backend/engine";
import {statsBackendPlugin} from "nbook/plugins/stats/backend/plugin";
import {descriptor as statsDescriptor} from "nbook/plugins/stats/plugin";
import {faultyStorage, noFaults} from "nbook/plugins/stats/testing/world";
import {statsReadKey} from "nbook/plugins/stats/shared/contracts";
import type {StatsReadService, StatsService} from "nbook/plugins/stats/shared/contracts";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {localDate} from "nbook/shared/local-date";

import {countingModelsService} from "./backend/usage";
import {modelsKey, modelsSettingsContract} from "./shared/contracts";
import type {ModelsService} from "./shared/contracts";
import {USAGE_METRICS} from "./shared/usage";

let root = "";
let counter = 0;
let endpoint: FakeEndpoint;
const worlds: AgentWorld[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-models", "usage");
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

/** 本机端点的模型在回复里叫 `m`，服务商实例是 `local`。 */
const MODEL = "local/m";
const WRITER = "test.usage.writer";

const writerProfile: PluginDefinition = (() => {
    const writer = agentProfile(WRITER, {name: "写手", description: "测试用", tools: {required: [], optional: []}});
    return {id: "test.usage", entries: [defineEntry({id: "server", location: "server", activationEvents: [writer.activationEvent], contributions: [writer.contribution], activate: () => ({
        contributions: {"agent.profiles": {[WRITER]: defineProfile({id: WRITER, version: "1", name: "写手", description: "测试用", system: "你是写手。"})}},
    })})]};
})();

interface Scene {
    readonly w: AgentWorld;
    /** 统计插件不在时为 null。 */
    readonly reader: StatsReadService | null;
    readonly models: ModelsService;
}

/** `stats: false` 不装统计插件；`storage` 换掉真实的存储（统计的存储故障注入）。请求记录一律关着：计数不靠它。 */
async function scene(options: {readonly stats?: boolean; readonly storage?: PluginDefinition; readonly settings?: Readonly<Record<string, unknown>>; readonly extra?: ReadonlyArray<PluginDefinition>} = {}): Promise<Scene> {
    counter += 1;
    let reader: StatsReadService | null = null;
    let models: ModelsService | null = null;
    const probe: PluginDefinition = {id: "test.usage-probe", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: modelsKey}, {key: statsReadKey, required: false}], activate: async (context) => {
        models = context.services.require(modelsKey);
        const read = await context.services.resolve(statsReadKey);
        if (read.status === "resolved") reader = read.instance;
        return {};
    }})]};
    const stats = options.stats === false ? [] : [options.storage ?? storageBackendPlugin, definitionAt("server", statsDescriptor, statsBackendPlugin)];
    const w = await agentWorld(join(root, `w${String(counter)}`), {
        plugins: [...stats, definitionAt("server", plotDescriptor, plotServerPlugin), writerProfile, probe, ...(options.extra ?? [])],
        userSettings: {...localModelSettings(endpoint.baseUrl), "nbook.agent/requestTrace": false, ...options.settings},
    });
    worlds.push(w);
    if (models === null) throw new Error("the probe did not activate");
    return {w, reader, models};
}

/** 推过一次 5 秒的写入，读今天的模型用量（只留 `nbook.models.*`）。 */
async function usage(s: Scene): Promise<Record<string, Record<string, number>>> {
    if (s.reader === null) throw new Error("stats is not installed");
    s.w.settings.clock.advance(FLUSH_DELAY_MS);
    const read = await s.reader.day(localDate(s.w.settings.clock.now()));
    if (!read.ok) throw new Error(`stats read failed: ${JSON.stringify(read)}`);
    return Object.fromEntries(Object.entries(read.value.metrics).filter(([metric]) => metric.startsWith("nbook.models.")));
}

let commands = 0;
const cid = () => `c-${String((commands += 1))}`;

async function createSession(s: Scene): Promise<SessionApi> {
    const created = await s.w.service.create({profile: WRITER});
    if (!created.ok) throw new Error(`create failed: ${created.code}`);
    return created.value;
}

/** 发一轮并推进手动时钟直到它结束（内核重试的等待按这个时钟走）。 */
async function turn(s: Scene, session: SessionApi, text: string) {
    const sent = await session.send({commandId: cid(), input: {text}});
    if (!sent.ok || sent.value.runId === null) throw new Error(`send failed: ${JSON.stringify(sent)}`);
    let result: Awaited<ReturnType<SessionApi["waitRun"]>> | null = null;
    void session.waitRun(sent.value.runId).then((value) => {
        result = value;
    });
    await waitUntil("运行结束", () => {
        s.w.settings.clock.advance(1000);
        return result !== null;
    });
    return result!;
}

const CORE: CoreSettings = {model: null, effort: null, approvalMode: "ask", readOnly: false};
const request: ModelRequest = {purpose: "background", model: MODEL, params: {maxTokens: 8}, headers: {}, system: [], messages: [{role: "user", content: [{kind: "text", text: "你好", origin: {kind: "fixed", by: "kernel"}}]}], tools: []};

/** 直接经 `modelsKey` 的端口解析 main 角色（与 plot 一样，不经 Agent）。 */
function resolveMain(s: Scene) {
    const resolution = s.models.port().resolve({settings: CORE, purpose: "background", profile: "test.usage", role: "main"});
    if (!resolution.ok) throw new Error(`resolve failed: ${resolution.code}`);
    return resolution;
}

/** 本机端点每次回 12 个输入、3 个输出 token；模型没设单价。 */
const answered = (requests: number) => ({
    [USAGE_METRICS.requests]: {[MODEL]: requests},
    [USAGE_METRICS.input]: {[MODEL]: 12 * requests},
    [USAGE_METRICS.output]: {[MODEL]: 3 * requests},
    [USAGE_METRICS.unpriced]: {[MODEL]: requests},
});

describe("模型用量（stats/local.md 输出 9）", () => {
    test("验收 2：请求记录关着，经 Agent 的一轮照样计入请求、token 与单价未知；会话分叉不重复计入", async () => {
        const s = await scene();
        const session = await createSession(s);
        expect(await turn(s, session, "写一句")).toMatchObject({reason: "completed"});
        expect(await usage(s)).toEqual(answered(1));

        const forked = await session.fork({commandId: cid()});
        if (!forked.ok) throw new Error(forked.code);
        const copy = s.w.service.session(forked.value.sessionId);
        // 分叉带着原会话的那一轮回复，模型没有再被调用。
        const copied = (await copy.log({afterSeq: 0, limit: 100_000})).events.filter((event) => event.type === "assistant");
        expect(copied).toHaveLength(1);
        expect(await usage(s)).toEqual(answered(1));
    });

    test("plot 直接从 modelsKey 取端口发的请求也计入", async () => {
        const s = await scene();
        let captured: ActivationContext | null = null;
        // 以 nbook.plot 的项目入口的身份调它的服务端模型网关（它只认这个调用方）。
        const caller: PluginDefinition = {id: plotDescriptor.id, entries: [defineEntry({id: "project", location: "project", activationEvents: ["onStartup"], activate: (context) => {
            captured = context;
            return {};
        }})]};
        await s.w.settings.project(1, [caller]);
        if (captured === null) throw new Error("the plot caller did not activate");
        const asked = await (captured as ActivationContext).remote.use(plotModelContract).ask({project: "1", role: "ledger", system: "只回答是或否。", user: "下雨了吗？", answer: "yesNo", maxTokens: 16});
        expect(asked).toMatchObject({ok: true, value: {usage: {input: 12, output: 3}}});
        expect(await usage(s)).toEqual(answered(1));
    });

    test("内核重试两次后成功：记 3 次请求、2 次失败", async () => {
        const s = await scene({settings: {"nbook.agent/modelRetries": 2}});
        const session = await createSession(s);
        endpoint.script({status: 503}, {status: 503}, "好了");
        expect(await turn(s, session, "问")).toMatchObject({reason: "completed", text: "好了"});
        const counted = await usage(s);
        expect(counted[USAGE_METRICS.requests]).toEqual({[MODEL]: 3});
        expect(counted[USAGE_METRICS.failures]).toEqual({[MODEL]: 2});
    });

    test("中途中止的请求：计一次失败，用量不全另计", async () => {
        const s = await scene();
        const resolution = resolveMain(s);
        const hold = endpoint.hold();
        const controller = new AbortController();
        const pending = resolution.call(request, controller.signal, () => undefined);
        await hold.arrived;
        controller.abort();
        const response = await pending;
        hold.release();
        expect(response.stopReason).toBe("aborted");
        expect(response.usage.complete).toBe(false);
        const counted = await usage(s);
        expect(counted[USAGE_METRICS.requests]).toEqual({[MODEL]: 1});
        expect(counted[USAGE_METRICS.failures]).toEqual({[MODEL]: 1});
        expect(counted[USAGE_METRICS.incomplete]).toEqual({[MODEL]: 1});
    });

    test("有单价时记费用（百万分之一美元），不记单价未知；流式增量原样交给调用方", async () => {
        // 每百万 token 输入 1 美元、输出 2 美元：12 × 1 + 3 × 2 = 18 个百万分之一美元。
        const priced = {...localModelSettings(endpoint.baseUrl)};
        const [provider] = priced["nbook.models/providers"] as [Record<string, unknown>];
        priced["nbook.models/providers"] = [{...provider, models: [{id: "m", enabled: true, contextWindow: 32_000, price: [1, 2, 0, 0]}]}];
        const s = await scene({settings: priced});
        const deltas: string[] = [];
        const response: ModelResponse = await resolveMain(s).call(request, new AbortController().signal, (delta) => deltas.push(delta.text));
        expect(deltas.join("")).toBe("好");
        expect(response.usage.cost).not.toBeNull();
        expect(await usage(s)).toEqual({
            [USAGE_METRICS.requests]: {[MODEL]: 1},
            [USAGE_METRICS.input]: {[MODEL]: 12},
            [USAGE_METRICS.output]: {[MODEL]: 3},
            [USAGE_METRICS.cost]: {[MODEL]: 18},
        });
    });

    test("缓存命中与写入的 token 各记一笔，输入只算没走缓存的部分", async () => {
        const s = await scene();
        // 端点按 OpenAI 兼容的写法回 30 个提示 token：10 个命中缓存、8 个写入缓存（OpenRouter 的字段），剩下 12 个是普通输入。
        endpoint.script({chunks: ["好"], usage: {prompt_tokens: 30, completion_tokens: 3, total_tokens: 33, prompt_tokens_details: {cached_tokens: 10, cache_write_tokens: 8}}});
        const response = await resolveMain(s).call(request, new AbortController().signal, () => undefined);
        expect(response.usage).toMatchObject({input: 12, output: 3, cacheRead: 10, cacheWrite: 8});
        expect(await usage(s)).toEqual({
            ...answered(1),
            [USAGE_METRICS.cacheRead]: {[MODEL]: 10},
            [USAGE_METRICS.cacheWrite]: {[MODEL]: 8},
        });
    });

    test("计数自身出错（模型服务收口后、它手里的统计门面已撤回）：在途的调用照常交回回复，只留一条 models.usage-count-failed", async () => {
        // 关运行实例时模型服务先于诊断收口，内核撤回它拿到的统计门面；挂住的那次调用在这之后才拿到回复、去记数。拦门插件依赖诊断，
        // 收口时等测试放行，诊断因此晚于它收口：记数失败的那条诊断写得进去。
        const gate = Promise.withResolvers<void>();
        const blocker: PluginDefinition = {id: "test.usage-gate", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: diagnosticsKey}], activate: (context) => {
            context.scope.register({kind: "test-gate", label: "等测试放行再收口", value: null, release: () => gate.promise});
            return {};
        }})]};
        const s = await scene({extra: [blocker]});
        const resolution = resolveMain(s);
        // 撤回之前同一个端口照常记数、不留诊断。
        await resolution.call(request, new AbortController().signal, () => undefined);
        expect(await usage(s)).toEqual(answered(1));
        const diagnostics = s.w.settings.diagnostics("hub");
        expect(diagnostics.query({event: "models.usage-count-failed"}).records).toEqual([]);

        const hold = endpoint.hold();
        const pending = resolution.call(request, new AbortController().signal, () => undefined);
        await hold.arrived;
        worlds.splice(worlds.indexOf(s.w), 1);
        const closing = s.w.close();
        let failures: ReadonlyArray<unknown> = [];
        try {
            await waitUntil("模型服务收口", () => s.w.settings.hub.plugins.entryState({plugin: "nbook.models", entry: "server"})?.closeout === "closed");
            hold.release();
            expect(await pending).toMatchObject({stopReason: "stop", usage: {input: 12, output: 3}});
            failures = diagnostics.query({event: "models.usage-count-failed"}).records;
        } finally {
            hold.release();
            gate.resolve();
            await closing;
        }
        expect(failures).toHaveLength(1);
        expect(failures[0]).toMatchObject({level: "warn", origin: {plugin: "nbook.models"}, data: {error: "ServiceRevokedError"}});
    });

    test("输出 9：设置页的“检测连接”真的往端点发了请求，不计入模型用量（它不经模型端口）", async () => {
        const s = await scene();
        // 先有一次计入的调用做基线：之后用量表读到的仍是它，说明读得到数，只是检测没有加进去。
        await resolveMain(s).call(request, new AbortController().signal, () => undefined);
        expect(await usage(s)).toEqual(answered(1));
        const {remote} = await s.w.window("settings-page");
        const sent = endpoint.requests.length;
        expect(await remote.use(modelsSettingsContract).check({provider: "local", model: "m"})).toEqual({ok: true, value: {ok: true}});
        expect(endpoint.requests.length).toBe(sent + 1);
        expect(await usage(s)).toEqual(answered(1));
    });

    test("call 抛错：异常原样抛出，按请求里的模型计一次请求、一次失败", async () => {
        const s = await scene();
        // 请求不合形状（调用方的毛病）：适配器不把它交成失败的回复，而是抛出来。
        const broken = {...request, tools: null} as unknown as ModelRequest;
        const thrown = await resolveMain(s).call(broken, new AbortController().signal, () => undefined).then(() => null, (error: unknown) => error);
        expect(thrown).toBeInstanceOf(TypeError);
        expect(await usage(s)).toEqual({[USAGE_METRICS.requests]: {[MODEL]: 1}, [USAGE_METRICS.failures]: {[MODEL]: 1}});
    });

    test("验收 4：统计的存储不可写时，经 Agent 的一轮与直接发的模型请求照常完成，统计的状态为降级、有少计", async () => {
        const faults = noFaults();
        const s = await scene({storage: faultyStorage(faults)});
        expect(s.reader!.status()).toMatchObject({state: "available", undercounted: 0});
        faults.writes = "all";
        const session = await createSession(s);
        expect(await turn(s, session, "写一句")).toMatchObject({reason: "completed", text: "好"});
        expect((await resolveMain(s).call(request, new AbortController().signal, () => undefined)).stopReason).toBe("stop");
        // 推过一次写入、等它排完：写不进去，这一批丢弃。
        expect(await usage(s)).toEqual({});
        const status = s.reader!.status();
        expect(status.state).toBe("degraded");
        expect(status.undercounted).toBeGreaterThan(0);
    });

    test("输出 11：统计插件不在时模型服务照常交出端口，经 Agent 的一轮照常完成", async () => {
        const s = await scene({stats: false});
        expect(s.reader).toBeNull();
        const session = await createSession(s);
        expect(await turn(s, session, "写一句")).toMatchObject({reason: "completed", text: "好"});
        expect((await resolveMain(s).call(request, new AbortController().signal, () => undefined)).stopReason).toBe("stop");
    });

    test("登录型订阅服务商（ChatGPT）记请求与 token，本机统计里不记美元费用也不记单价未知；API 密钥服务商照常记美元费用", async () => {
        const priced = {...localModelSettings(endpoint.baseUrl)};
        const [localProvider] = priced["nbook.models/providers"] as [Record<string, unknown>];
        priced["nbook.models/providers"] = [{...localProvider, models: [{id: "m", enabled: true, contextWindow: 32_000, price: [1, 2, 0, 0]}]}];
        const s = await scene({settings: priced});

        const fakeChatgpt = await startFakeChatgpt();
        const credentials = await openCredentials(join(root, `chatgpt-usage-${String(counter)}.db`));
        const config = memoryModelsConfig({autoUpdate: false});
        const core = createModelsCore({
            config,
            credentials,
            env: {},
            secret: "usage-test-secret",
            icons: memoryIconStore(),
            catalogUrl: null,
            record: () => undefined,
            chatgpt: {appName: "NeuroBook", hostId: async () => "urn:uuid:usage-test-host", endpoints: fakeChatgpt.endpoints, apiBase: fakeChatgpt.apiBase, preferredPort: 0, revokeBackoffMs: []},
        });
        const recorded: Record<string, Record<string, number>> = {};
        const statsRecorder: StatsService = {
            count: () => undefined,
            countLabeled: (metric, label, by = 1) => {
                recorded[metric] ??= {};
                recorded[metric]![label] = (recorded[metric]![label] ?? 0) + by;
            },
            daily: () => undefined,
        };
        try {
            await core.start();
            const consumer: ConsumerIdentity = {instanceId: "browser-1", location: "browser", client: null, plugin: "nbook.models", entry: "browser", generation: null, via: null};
            const remote = core.remote(consumer);
            type RemoteMethods = typeof remote.methods;
            const call = <Name extends keyof RemoteMethods>(name: Name, input: Parameters<RemoteMethods[Name]>[0]) =>
                (remote.methods[name] as (arg: unknown, context: unknown) => ReturnType<RemoteMethods[Name]>)(input, {signal: new AbortController().signal, ok, fail});
            expect(await call("addProvider", {template: "chatgpt", name: "chat"})).toEqual({ok: true, value: {id: "chat"}});
            const started = await call("login", {provider: "chat"});
            if (!started.ok) throw new Error("login failed");
            expect(await fakeChatgpt.browse(started.value.url)).toBe(200);
            await waitUntil("ChatGPT 已登录", () => core.service.snapshot().providers.find((item) => item.id === "chat")?.key.kind === "login" && (core.service.snapshot().providers.find((item) => item.id === "chat")?.key as {state: string}).state === "signed-in");

            // 经真实的 countingModelsService 包一层并走完整 ChatGPT 订阅调用：token 照常统计，不记美元费用、不记单价未知。
            const countedChatgpt = countingModelsService(core.service, statsRecorder, () => undefined);
            const resolved = countedChatgpt.port().resolve({settings: {...CORE, model: "chat/gpt-5.2"}, purpose: "turn", profile: "test.usage"});
            if (!resolved.ok) throw new Error(`resolve failed: ${resolved.code}`);
            const subResponse = await resolved.call({...request, model: "chat/gpt-5.2"}, new AbortController().signal, () => undefined);
            expect(subResponse.stopReason).toBe("stop");
            expect(subResponse.usage.cost).toBe(0);
            expect(recorded[USAGE_METRICS.requests]).toEqual({"chat/gpt-5.2": 1});
            expect(recorded[USAGE_METRICS.input]?.["chat/gpt-5.2"]).toBeGreaterThan(0);
            expect(recorded[USAGE_METRICS.output]?.["chat/gpt-5.2"]).toBeGreaterThan(0);
            expect(recorded[USAGE_METRICS.cost]).toBeUndefined();
            expect(recorded[USAGE_METRICS.unpriced]).toBeUndefined();

            // 再经真实 nbook.stats 发一次普通 API 密钥（带美元单价）调用做对照：美元费用照常计入，一分不变。
            const apiResponse = await resolveMain(s).call(request, new AbortController().signal, () => undefined);
            expect(apiResponse.stopReason).toBe("stop");
            expect(await usage(s)).toEqual({
                [USAGE_METRICS.requests]: {[MODEL]: 1},
                [USAGE_METRICS.input]: {[MODEL]: 12},
                [USAGE_METRICS.output]: {[MODEL]: 3},
                [USAGE_METRICS.cost]: {[MODEL]: 18},
            });
        } finally {
            await core.close();
            credentials.close();
            await fakeChatgpt.stop();
        }
    });
});
