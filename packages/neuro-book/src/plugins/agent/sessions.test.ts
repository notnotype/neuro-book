/**
 * 远程合同 `nbook.agent/sessions`（docs/specs/agent/sessions.md）：窗口经真实的远程链路（JSON 编解码、可断线重连）调用服务端的
 * `nbook.agent`，模型是本机的 OpenAI 兼容端点。测试名里的编号是 sessions.md 的输出条目与验收场景。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {randomBytes} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import type {TSchema} from "typebox";
import {Value} from "typebox/value";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {createJsonlStore, defineExtension, defineProfile, ext} from "@notnotype/nb-harness/kernel";
import {IDLE_CLOSE_MS} from "@notnotype/nb-harness/kit/sessions";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {DELTA_WINDOW_MS, DIAGNOSTIC_TEXT_BYTES, EVENT_INLINE_BYTES, PAGE_BYTES} from "./backend/frames";
import {agentKey, MAIN_PROFILE} from "./shared/contracts";
import type {AgentService} from "./shared/contracts";
import {agentExtension, agentProfile, agentTool} from "./shared/points";
import {slashNotice} from "./shared/slash-effect";
import {agentSessionsContract, NOTICE_SUMMARY_CHARS} from "./shared/remote";
import type {LogItem, RemoteFrame} from "./shared/remote";
import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import type {FakeEndpoint} from "./testing/endpoint";
import {agentWorld} from "./testing/world";
import type {AgentWorld, SessionsClient} from "./testing/world";

let root = "";
let counter = 0;
let endpoint: FakeEndpoint;
const worlds: AgentWorld[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "sessions");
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

let commands = 0;
const cid = () => `s-${String((commands += 1))}`;
const WRITER = "test.profiles.writer";
const BIG = "test.profiles.big";

/** 一个 Profile 与一个结果很大的工具。 */
const contributor: PluginDefinition = (() => {
    const writer = agentProfile(WRITER, {name: "写手", description: "测试用", tools: {required: [], optional: [BIG]}});
    const big = agentTool(BIG, {description: "回一大段文字", parameters: {type: "object"}, version: "1", effect: "read"});
    return {id: "test.profiles", entries: [defineEntry({id: "server", location: "server", activationEvents: [writer.activationEvent, big.activationEvent], contributions: [writer.contribution, big.contribution], activate: () => ({contributions: {
        "agent.profiles": {[WRITER]: defineProfile({id: WRITER, version: "1", name: "写手", description: "测试用", system: "你是写手。"})},
        "agent.tools": {[BIG]: {create: () => ({execute: async () => "字".repeat(EVENT_INLINE_BYTES)})}},
    }})})]};
})();

async function world(extra: PluginDefinition[] = [], settings: Readonly<Record<string, unknown>> = {}): Promise<AgentWorld> {
    counter += 1;
    const created = await agentWorld(join(root, `w${String(counter)}`), {plugins: [contributor, ...extra], userSettings: {...localModelSettings(endpoint.baseUrl), ...settings}});
    worlds.push(created);
    return created;
}

function ok<T>(result: {readonly ok: boolean; readonly value?: T; readonly code?: string}): T {
    if (!result.ok) throw new Error(`remote call failed: ${JSON.stringify(result)}`);
    return result.value as T;
}

/** 订阅一个会话的帧，攒在数组里；交回取消函数与 `onResync` 的次数。 */
async function collect(client: SessionsClient, sessionId: string): Promise<{readonly frames: RemoteFrame[]; readonly resyncs: {count: number}; release(): void}> {
    const frames: RemoteFrame[] = [];
    const resyncs = {count: 0};
    const subscription = ok(await client.events.frames.subscribe({sessionId}, (frame) => frames.push(frame), {onResync: () => {
        resyncs.count += 1;
    }}));
    return {frames, resyncs, release: () => subscription.release()};
}

const seqOf = (item: LogItem): number => (item.kind === "event" ? item.event.seq : item.seq);

/** 用 `log` 从 `afterSeq` 补到最新，交回全部条目。 */
async function catchUp(client: SessionsClient, sessionId: string, afterSeq = 0): Promise<LogItem[]> {
    const items: LogItem[] = [];
    let after = afterSeq;
    for (;;) {
        const page = ok(await client.log({sessionId, afterSeq: after}));
        items.push(...page.items);
        after = page.through;
        if (!page.more) return items;
    }
}

async function runOnServer(w: AgentWorld, sessionId: string, text: string): Promise<void> {
    const view = w.service.session(sessionId);
    const sent = await view.send({commandId: cid(), input: {text}});
    if (!sent.ok || sent.value.runId === null) throw new Error(`send failed: ${JSON.stringify(sent)}`);
    await view.waitRun(sent.value.runId);
}

describe("远程合同", () => {
    test("同一个码内核与打开会话都会给（log-broken）：远程按打开会话的收，不带详情与带存储详情都合合同；内核自己的码照旧不收详情", () => {
        // 指令可能在打开那一步就失败（例如打开时恢复批写不下）：那时 log-broken 带存储给的 {message}。收窄成“不收详情”的话，
        // 远程会把它当成不合合同的详情、改报成提供方异常。
        for (const method of ["abort", "send", "resolve", "runSlashCommand"] as const) {
            const schema = (agentSessionsContract.methods[method].errors as Record<string, TSchema>)["log-broken"]!;
            expect(Value.Check(schema, undefined)).toBe(true);
            expect(Value.Check(schema, {message: "the session log is broken: a write failed earlier"})).toBe(true);
        }
        const notAllowed = (agentSessionsContract.methods.abort.errors as Record<string, TSchema>)["not-allowed"]!;
        expect(Value.Check(notAllowed, {message: "x"})).toBe(false);
    });

    test("场景 1、输出 7、8：窗口 A 发起运行后退订，窗口 B 订阅再用 log 补齐；增量按 100 毫秒合并、按订阅从 1 编号，日志帧之前先推出", async () => {
        const w = await world();
        const a = (await w.window("a")).client;
        const sessionId = ok(await a.create({profile: WRITER})).sessionId;
        const seen = await collect(a, sessionId);
        endpoint.script({chunks: ["你", "好", "呀"]});
        const sent = ok(await a.send({sessionId, commandId: cid(), input: {text: "问候"}}));
        await waitUntil("回复写进日志", () => seen.frames.some((frame) => frame.type === "log" && frame.item.kind === "event" && frame.item.event.type === "assistant"));
        // 合并窗口没到点前助手的回复事件已到：攒着的增量先推出、只一帧，编号从 1 起。
        const deltas = seen.frames.filter((frame) => frame.type === "delta");
        expect(deltas.map((frame) => [frame.text, frame.n])).toEqual([["你好呀", 1]]);
        const assistantAt = seen.frames.findIndex((frame) => frame.type === "log" && frame.item.kind === "event" && frame.item.event.type === "assistant");
        expect(seen.frames.findIndex((frame) => frame.type === "delta")).toBeLessThan(assistantAt);
        seen.release();
        await waitUntil("运行结束", async () => ok(await a.runResult({sessionId, runId: sent.value.runId!})) !== null);

        const b = (await w.window("b")).client;
        const later = await collect(b, sessionId);
        const items = await catchUp(b, sessionId);
        expect(items.some((item) => item.kind === "event" && item.event.type === "assistant")).toBe(true);
        expect(items.map(seqOf)).toEqual([...items.keys()].map((index) => index + 1));
        later.release();
    });

    test("输出 7：只有增量时 100 毫秒后推出一帧；两个订阅各自合并、互不影响", async () => {
        const w = await world();
        const a = (await w.window("a")).client;
        const b = (await w.window("b")).client;
        const sessionId = ok(await a.create({profile: WRITER})).sessionId;
        const one = await collect(a, sessionId);
        const two = await collect(b, sessionId);
        const hold = endpoint.hold();
        endpoint.script({chunks: ["慢", "慢", "来"]});
        const sent = ok(await a.send({sessionId, commandId: cid(), input: {text: "慢慢说"}}));
        await hold.arrived;
        hold.release();
        await waitUntil("回复写进日志", async () => ok(await a.runResult({sessionId, runId: sent.value.runId!})) !== null);
        for (const seen of [one, two]) expect(seen.frames.filter((frame) => frame.type === "delta").map((frame) => frame.n)).toEqual([1]);
        // 时钟推过合并窗口不会再多出帧。
        w.settings.clock.advance(DELTA_WINDOW_MS);
        for (const seen of [one, two]) expect(seen.frames.filter((frame) => frame.type === "delta")).toHaveLength(1);
        one.release();
        two.release();
    });

    test("场景 1、输出 8：断线期间写下的事件，重连后 onResync 再用 log 从最后收到的 seq 补齐，不漏不重", async () => {
        const w = await world();
        const {client, window} = await w.window("a");
        const sessionId = ok(await client.create({profile: WRITER})).sessionId;
        // 先订阅、再用 log 从 0 补；帧里 seq 不大于补到的就丢掉（输出 8 的接法）。
        const seen = await collect(client, sessionId);
        const base = (await catchUp(client, sessionId)).map(seqOf);
        endpoint.script("第一句");
        await runOnServer(w, sessionId, "一");
        await waitUntil("第一轮的帧到了", () => seen.frames.some((frame) => frame.type === "log" && frame.item.kind === "event" && frame.item.event.type === "runEnded"));
        const received = [...base, ...seen.frames.flatMap((frame) => (frame.type === "log" && seqOf(frame.item) > Math.max(0, ...base) ? [seqOf(frame.item)] : []))];
        const last = Math.max(...received);

        window.disconnect();
        endpoint.script("断线时说的");
        await runOnServer(w, sessionId, "二");
        expect(await window.reconnect()).toMatchObject({ok: true});
        await waitUntil("订阅重建", () => seen.resyncs.count === 1);
        const missed = await catchUp(client, sessionId, last);
        const all = [...received, ...missed.map(seqOf)];
        expect(all).toEqual([...all.keys()].map((index) => index + 1));
        expect(missed.some((item) => item.kind === "event" && item.event.type === "assistant")).toBe(true);
        seen.release();
    });

    test("场景 4、输出 9：超过 256 KiB 的事件在 log 与帧里是占位，经 eventChunk 分段读回完整的事件", async () => {
        const w = await world();
        const {client} = await w.window("a");
        const sessionId = ok(await client.create({profile: WRITER})).sessionId;
        const seen = await collect(client, sessionId);
        endpoint.script({tool: "test__profiles__big"}, "收到");
        await runOnServer(w, sessionId, "要一大段");
        const items = await catchUp(client, sessionId);
        const oversized = items.filter((item) => item.kind === "oversized");
        expect(oversized.map((item) => item.kind === "oversized" && item.type)).toEqual(["toolResult"]);
        await waitUntil("帧里也是占位", () => seen.frames.some((frame) => frame.type === "log" && frame.item.kind === "oversized"));
        const target = oversized[0] as Extract<LogItem, {kind: "oversized"}>;
        let text = "";
        for (let index = 0; ; index += 1) {
            const chunk = ok(await client.eventChunk({sessionId, seq: target.seq, index}));
            text += chunk.text;
            if (chunk.last) break;
        }
        const event = JSON.parse(text) as {seq: number; data: {text: string}};
        expect([event.seq, event.data.text.length]).toEqual([target.seq, EVENT_INLINE_BYTES]);
        expect(await client.eventChunk({sessionId, seq: target.seq, index: 99})).toMatchObject({ok: false, code: "out-of-range"});
        seen.release();
    });

    test("输出 3：业务失败码经真实链路到达调用方：打开不了的会话、指令自己的失败", async () => {
        const w = await world();
        const {client} = await w.window("a");
        expect(await client.send({sessionId: "nope", commandId: cid(), input: {text: "在吗"}})).toMatchObject({ok: false, code: "session-not-found"});
        expect(await client.snapshot({sessionId: "nope"})).toMatchObject({ok: false, code: "session-not-found"});
        const sessionId = ok(await client.create({profile: WRITER})).sessionId;
        expect(await client.setTitle({sessionId, commandId: cid(), title: ""})).toMatchObject({ok: false, code: "empty-title"});
        // 只给宿主的指令不进合同（harness/runtime.md 输出 72）：浏览器调不到它。
        expect(Object.keys(agentSessionsContract.methods)).not.toContain("setGeneratedMeta");
        expect(await client.create({profile: "test.profiles.missing"})).toMatchObject({ok: false, code: "unknown-profile"});
        expect(ok(await client.profiles({})).map((profile) => profile.key)).toContain(WRITER);
    });

    test("输出 29、32：快照的待发提醒只带开头与字节数、带着门；removeNotice 以用户的身份取消；notice 不在合同里；按版本 1、2 调用得 version-changed", async () => {
        const w = await world();
        const {client, remote} = await w.window("a");
        const sessionId = ok(await client.create({profile: WRITER})).sessionId;
        const host = w.service.session(sessionId, {asUser: false, source: {label: "日程", ref: "r-1"}});
        expect(NOTICE_SUMMARY_CHARS).toBe(200);
        // 超过摘要长度、含代理对：摘要按字符截，不切开它。
        const text = `${"提".repeat(NOTICE_SUMMARY_CHARS - 1)}😀${"醒".repeat(50)}`;
        const queued = await host.notice({commandId: cid(), text, key: "daily"});
        if (!queued.ok) throw new Error(`notice failed: ${JSON.stringify(queued)}`);
        const snapshot = ok(await client.snapshot({sessionId}));
        expect(snapshot.notices).toEqual([{
            id: queued.value.noticeId,
            by: expect.objectContaining({kind: "host", source: expect.objectContaining({label: "日程", ref: "r-1"})}),
            key: "daily",
            wake: false,
            queuedAt: expect.any(Number),
            summary: `${"提".repeat(NOTICE_SUMMARY_CHARS - 1)}😀`,
            bytes: Buffer.byteLength(text),
        }]);
        expect(snapshot.wakeGate).toEqual({open: true, cause: "created"});

        ok(await client.removeNotice({sessionId, commandId: cid(), noticeId: queued.value.noticeId}));
        expect(ok(await client.snapshot({sessionId})).notices).toEqual([]);
        const removed = (await w.service.session(sessionId).log({afterSeq: 0})).events.find((event) => event.type === "noticeRemoved");
        expect(removed?.data).toMatchObject({ids: [queued.value.noticeId], reason: "cancelled"});
        expect(await client.removeNotice({sessionId, commandId: cid(), noticeId: queued.value.noticeId})).toMatchObject({ok: false, code: "notice-not-found"});
        // 插件经 agentKey 拿到的视图能撤回自己发的。
        const own = await host.notice({commandId: cid(), text: "过时了"});
        if (!own.ok) throw new Error(`notice failed: ${JSON.stringify(own)}`);
        expect((await host.removeNotice({commandId: cid(), noticeId: own.value.noticeId})).ok).toBe(true);
        const withdrawn = (await w.service.session(sessionId).log({afterSeq: 0})).events.filter((event) => event.type === "noticeRemoved").at(-1);
        expect(withdrawn?.data).toMatchObject({ids: [own.value.noticeId], reason: "withdrawn"});

        expect(Object.keys(agentSessionsContract.methods)).not.toContain("notice");
        // 版本 3 加了打开码 session-incomplete（输出 32）：没刷新的旧窗口不认识它，会把它报成 provider-error，所以让旧窗口整个得 version-changed。
        for (const version of [1, 2]) {
            const old = defineRemoteService({...agentSessionsContract, version});
            expect([version, await remote.use(old).snapshot({sessionId})]).toMatchObject([version, {ok: false, code: "version-changed"}]);
        }
    });

    test("输出 32、验收 8：只有会话头的会话：远程的查询与指令得 session-incomplete、订阅以 provider-error 失败，文件字节不变", async () => {
        const w = await world();
        const {client} = await w.window("a");
        const sessionId = "header-only-remote";
        const directory = join(w.stateRoot, "agent", "sessions", sessionId);
        await mkdir(directory, {recursive: true});
        const log = join(directory, "session.jsonl");
        const headerLine = `${JSON.stringify({format: 1, id: sessionId, createdAt: 1, profile: WRITER, questions: "user"})}\n`;
        await writeFile(log, headerLine);
        expect(await client.snapshot({sessionId})).toMatchObject({ok: false, code: "session-incomplete"});
        expect(await client.log({sessionId, afterSeq: 0})).toMatchObject({ok: false, code: "session-incomplete"});
        expect(await client.send({sessionId, commandId: cid(), input: {text: "在吗"}})).toMatchObject({ok: false, code: "session-incomplete"});
        // 订阅没有业务失败码：与别的打不开的会话一样（输出 7），订阅失败或以 provider-error 结束，调用方看得到。
        let ended: string | null = null;
        const subscribed = await client.events.frames.subscribe({sessionId}, () => undefined, {onEnd: (reason) => {
            ended = reason;
        }});
        if (subscribed.ok) expect(await waitUntil("订阅结束", () => ended)).toBe("provider-error");
        else expect(subscribed.code).toBe("provider-error");
        expect(await readFile(log, "utf8")).toBe(headerLine);
    });

    test("输出 22、15：缓冲区条目经远程带发出者、状态、原因与输入；send 交回去向；resume、release 照内核暴露，失败码照原样；用户停止留下的话让活动列为 held", async () => {
        const w = await world();
        const {client} = await w.window("a");
        const sessionId = ok(await client.create({profile: WRITER})).sessionId;
        const changes: (readonly {readonly id: string; readonly state: string}[])[] = [];
        const watching = ok(await client.events.activityChanged.subscribe({}, (items) => void changes.push(items)));
        expect(await client.resume({sessionId, commandId: cid()})).toMatchObject({ok: false, code: "nothing-to-resume"});
        expect(await client.release({sessionId, commandId: cid(), inputIds: ["nope"]})).toMatchObject({ok: false, code: "nothing-to-release", detail: {ids: ["nope"]}});

        const hold = endpoint.hold();
        endpoint.script("第一条回复");
        const started = ok(await client.send({sessionId, commandId: cid(), input: {text: "开始"}}));
        expect(started.value).toMatchObject({placement: "taken"});
        await hold.arrived;
        ok(await client.enqueue({sessionId, commandId: cid(), input: {text: "插一句"}, mode: "steer"}));
        ok(await client.enqueue({sessionId, commandId: cid(), input: {text: "排一条"}, mode: "followup"}));
        const host = w.service.session(sessionId, {asUser: false, source: {label: "日程", ref: "r-1"}});
        expect((await host.enqueue({commandId: cid(), input: {text: "日程的"}, mode: "followup"})).ok).toBe(true);
        const ready = ok(await client.snapshot({sessionId})).buffer;
        expect(ready.map((item) => [item.input, item.mode, item.state, item.by ?? null])).toEqual([
            [{text: "插一句"}, "steer", "ready", null],
            [{text: "排一条"}, "followup", "ready", null],
            [{text: "日程的"}, "followup", "ready", expect.objectContaining({kind: "host", source: expect.objectContaining({label: "日程", ref: "r-1"})})],
        ]);

        ok(await client.abort({sessionId, commandId: cid(), keepQueue: true}));
        hold.release();
        await waitUntil("停下", async () => ok(await client.runResult({sessionId, runId: started.value.runId!})) !== null);
        const held = ok(await client.snapshot({sessionId})).buffer;
        expect(held.map((item) => [item.state, item.cause, item.heldBy])).toEqual(held.map(() => ["held", {end: "aborted"}, {kind: "user"}]));
        expect(ok(await client.activity({}))).toEqual([expect.objectContaining({id: sessionId, state: "held"})]);
        await waitUntil("推送了 held", () => changes.at(-1)?.some((item) => item.id === sessionId && item.state === "held") === true);

        // 按条放行宿主那条：开一次运行跑它，另两条还留着。
        endpoint.script("处理了日程的");
        const released = ok(await client.release({sessionId, commandId: cid(), inputIds: [held[2]!.id]}));
        expect(released.value).toMatchObject({released: [held[2]!.id]});
        await waitUntil("跑完", async () => ok(await client.runResult({sessionId, runId: (released.value as {runId: string}).runId})) !== null);
        expect(ok(await client.snapshot({sessionId})).buffer.map((item) => [item.input.text, item.state])).toEqual([["插一句", "held"], ["排一条", "held"]]);

        // 其余按排队顺序放行：插话也改成排队，各自一轮。
        endpoint.script("处理了插一句", "处理了排一条");
        const resumed = ok(await client.resume({sessionId, commandId: cid(), mode: "followups"}));
        expect(resumed.value).toMatchObject({released: [held[0]!.id, held[1]!.id]});
        await waitUntil("都跑完", async () => ok(await client.runResult({sessionId, runId: (resumed.value as {runId: string}).runId})) !== null);
        expect(ok(await client.snapshot({sessionId})).buffer).toEqual([]);
        const path = await w.service.session(sessionId).path();
        expect(path.filter((event) => event.type === "input" || event.type === "steer").map((event) => [event.type, (event.data as {text: string}).text]).slice(-2)).toEqual([["input", "插一句"], ["input", "排一条"]]);
        await waitUntil("活动里没有了", () => changes.at(-1)?.some((item) => item.id === sessionId) === false);
        // 宿主空闲时排的话留着，它自己能放行：不算等用户处理。
        expect((await host.enqueue({commandId: cid(), input: {text: "日程又排的"}, mode: "followup"})).ok).toBe(true);
        expect(ok(await client.snapshot({sessionId})).buffer.map((item) => item.state)).toEqual(["held"]);
        expect(ok(await client.activity({}))).toEqual([]);
        watching.release();
    });

    test("输出 3：从浏览器来的输入按结构校验：缺字段、类型不对、多出字段都是 invalid-input，不进日志", async () => {
        const w = await world();
        const {client} = await w.window("a");
        const sessionId = ok(await client.create({profile: WRITER})).sessionId;
        for (const input of [{}, {text: 42}, {text: "好", attachments: "wrong"}, {text: "好", extra: true}]) {
            expect(await client.enqueue({sessionId, commandId: cid(), mode: "followup", input: input as never})).toMatchObject({ok: false, code: "invalid-input"});
        }
        expect(ok(await client.snapshot({sessionId})).buffer).toEqual([]);
    });

    test("输出 9：path 按页读，每页不超过 512 KiB，拼起来是整条路径；单个结果放不下时明确失败", async () => {
        const w = await world();
        const {client} = await w.window("a");
        const sessionId = ok(await client.create({profile: WRITER})).sessionId;
        for (let round = 0; round < 8; round += 1) {
            endpoint.script("好");
            await runOnServer(w, sessionId, "长".repeat(40_000));
        }
        const pages: LogItem[][] = [];
        for (let from = 0; ;) {
            const page = ok(await client.path({sessionId, from}));
            expect(JSON.stringify(page).length).toBeLessThanOrEqual(PAGE_BYTES);
            pages.push(page.items);
            from = page.next;
            if (!page.more) break;
        }
        expect(pages.length).toBeGreaterThan(1);
        const all = pages.flat();
        const whole = await w.service.session(sessionId).path();
        expect(all.map(seqOf)).toEqual(whole.map((event) => event.seq));
        const backwards: LogItem[][] = [];
        let leaf: string | null = whole.at(-1)!.id;
        do {
            const page: {items: LogItem[]; next: string | null} = ok(await client.pathPage({sessionId, leaf}));
            expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(PAGE_BYTES);
            backwards.push(page.items);
            leaf = page.next;
        } while (leaf !== null);
        expect(backwards.length).toBeGreaterThan(1);
        expect(backwards.reverse().flat().map(seqOf)).toEqual(whole.map((event) => event.seq));
        expect(await client.pathPage({sessionId, leaf: "unknown"})).toMatchObject({ok: false, code: "unknown-node"});
        // 运行结果不分页：回复超过一页时明确失败，不让链路收到超过上限的消息。
        // 不重复的文字：重复的字符串会被模型适配器当成循环而判出错。
        endpoint.script(randomBytes(PAGE_BYTES / 2).toString("hex"));
        const sent = ok(await client.send({sessionId, commandId: cid(), input: {text: "说长一点"}}));
        await w.service.session(sessionId).waitRun(sent.value.runId!);
        expect(await client.runResult({sessionId, runId: sent.value.runId!})).toMatchObject({ok: false, code: "result-too-large"});
        const tail = ok(await client.pathPage({sessionId}));
        const large = tail.items.find((item) => item.kind === "oversized");
        expect(large).toMatchObject({kind: "oversized", type: "assistant"});
    });

    test("输出 9：诊断按页读、按条件筛，长文字截短，每页放得下", async () => {
        const failing = [0, 1, 2, 3].map((index) => agentExtension(`test.diag.e${String(index)}`));
        const plugin: PluginDefinition = {id: "test.diag", entries: [defineEntry({id: "server", location: "server", activationEvents: [failing[0]!.activationEvent], contributions: failing.map((item) => item.contribution), activate: () => ({contributions: {"agent.extensions": Object.fromEntries(failing.map((item) => [item.contribution.id, defineExtension({id: item.contribution.id, mount: () => {
            throw new Error("坏".repeat(160_000));
        }})]))}})})]};
        const w = await world([plugin]);
        const {client} = await w.window("a");
        const sessionId = ok(await client.create({profile: WRITER})).sessionId;
        const items = [];
        let after: string | undefined;
        for (;;) {
            const page = ok(await client.diagnostics({sessionId, ...(after === undefined ? {} : {after})}));
            expect(JSON.stringify(page).length).toBeLessThanOrEqual(PAGE_BYTES);
            items.push(...page.items);
            if (!page.more) break;
            after = page.next!;
        }
        const failed = items.filter((item) => item.extension?.startsWith("test.diag.") === true);
        expect(failed.map((item) => item.extension).sort()).toEqual(["test.diag.e0", "test.diag.e1", "test.diag.e2", "test.diag.e3"]);
        for (const item of failed) expect(Buffer.byteLength(item.cause?.message ?? item.message)).toBeLessThanOrEqual(DIAGNOSTIC_TEXT_BYTES + 3);
        expect(ok(await client.diagnostics({sessionId, extension: "test.diag.e2"})).items.map((item) => item.extension)).toEqual(["test.diag.e2"]);
    });

    test("输出 7：订阅打不开的会话时订阅失败、调用方看得到，不会“订阅成功却永远没有帧”", async () => {
        const w = await world();
        const {client} = await w.window("a");
        let ended: string | null = null;
        const subscribed = await client.events.frames.subscribe({sessionId: "missing"}, () => undefined, {onEnd: (reason) => {
            ended = reason;
        }});
        if (subscribed.ok) await waitUntil("订阅结束", () => ended);
        else expect(subscribed.code).toBe("provider-error");
    });
});

describe("有归属的会话（输出 23–27）", () => {
    const logOf = (w: AgentWorld, id: string): string => join(w.stateRoot, "agent", "sessions", id, "session.jsonl");
    async function locked(w: AgentWorld, id: string): Promise<boolean> {
        const store = createJsonlStore({root: join(w.stateRoot, "agent", "sessions")});
        const opened = await store.open(id);
        if (!opened.ok) return opened.code === "session-busy";
        await store.close(opened.value);
        return false;
    }
    const revoked = (error: unknown): boolean => error instanceof Error && error.name === "ServiceRevokedError";

    test("验收 6：插件建有归属的会话并持有：列表不列它，空闲 30 秒后仍开着；远程的 rewind、archive、changeProfile 与归属插件自己视图上的 switchBranch、changeProfile 得 owned-session、日志不变，按旧版本的合同调用得 version-changed；插件停止后会话照常空闲关闭；远程 create 带 owner 得 invalid-input", async () => {
        const w = await world();
        let captured: AgentService | null = null;
        const keeper = await w.register({id: "test.keeper", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: agentKey}], activate: (context) => {
            captured = context.services.require(agentKey);
            return {};
        }})]});
        await w.settings.hub.plugins.activate({plugin: "test.keeper", entry: "server"});
        if (captured === null) throw new Error("the keeper did not get the agent service");
        const facade: AgentService = captured;
        const created = await facade.create({profile: WRITER, owner: {id: "main"}});
        if (!created.ok) throw new Error(created.code);
        const view = created.value;
        const held = await facade.hold(view.id);
        expect(held).toMatchObject({ok: true, value: {opened: null}});
        w.settings.clock.advance(IDLE_CLOSE_MS * 2);
        expect(await locked(w, view.id)).toBe(true);

        const {client, remote} = await w.window("a");
        expect(ok(await client.list({})).map((entry) => entry.id)).not.toContain(view.id);
        expect(ok(await client.snapshot({sessionId: view.id})).header.owner).toEqual({plugin: "test.keeper", id: "main"});
        const before = await readFile(logOf(w, view.id));
        expect(await client.rewind({sessionId: view.id, commandId: cid(), to: null})).toMatchObject({ok: false, code: "owned-session"});
        expect(await client.archive({sessionId: view.id, commandId: cid(), archived: true})).toMatchObject({ok: false, code: "owned-session"});
        expect(await view.switchBranch({commandId: cid(), node: "n"})).toMatchObject({ok: false, code: "owned-session"});
        // 有归属的会话用归属插件建它时定的 Profile，远程与归属插件自己都换不了（输出 26）。
        expect(await client.changeProfile({sessionId: view.id, commandId: cid(), profile: MAIN_PROFILE})).toMatchObject({ok: false, code: "owned-session"});
        expect(await view.changeProfile({commandId: cid(), profile: MAIN_PROFILE})).toMatchObject({ok: false, code: "owned-session"});
        // 版本 4 多了 changeProfile 的这个码，版本 5 多了 session-retired：旧合同连上的窗口不认识它们，整个得 version-changed，不把它们报成 provider-error。
        expect(agentSessionsContract.version).toBe(5);
        for (const version of [3, 4]) expect(await remote.use(defineRemoteService({...agentSessionsContract, version})).changeProfile({sessionId: view.id, commandId: cid(), profile: MAIN_PROFILE})).toMatchObject({ok: false, code: "version-changed"});
        expect(await readFile(logOf(w, view.id))).toEqual(before);
        expect(await client.create({profile: WRITER, owner: {id: "x"}} as never)).toMatchObject({ok: false, code: "invalid-input"});

        await keeper.stop();
        expect(revoked((() => {
            try {
                view.snapshot();
            } catch (error) {
                return error;
            }
            return null;
        })())).toBe(true);
        w.settings.clock.advance(IDLE_CLOSE_MS);
        await waitUntil("插件停止后空闲关闭", async () => !(await locked(w, view.id)));
    });

    test("输出 26：没打开的有归属会话（日志里有没收口的运行）被拒时不打开：日志字节不变，之后照常能打开并收口", async () => {
        const path = join(root, `cold-${String((counter += 1))}`);
        const first = await agentWorld(path, {plugins: [contributor], userSettings: localModelSettings(endpoint.baseUrl)});
        const created = await first.service.create({profile: WRITER, owner: {id: "cold"}});
        if (!created.ok) throw new Error(created.code);
        const id = created.value.id;
        const hold = endpoint.hold();
        const sent = await created.value.send({commandId: cid(), input: {text: "长一点"}});
        if (!sent.ok) throw new Error(sent.code);
        await hold.arrived;
        // 运行还没收口时的日志：留到下一个世界里，就是进程中途退出的现场。
        const crashed = await readFile(logOf(first, id));
        hold.release();
        await first.close();
        await writeFile(logOf(first, id), crashed);

        const w = await agentWorld(path, {plugins: [contributor], userSettings: localModelSettings(endpoint.baseUrl)});
        worlds.push(w);
        const {client} = await w.window("a");
        expect(await client.rewind({sessionId: id, commandId: cid(), to: null})).toMatchObject({ok: false, code: "owned-session"});
        expect(await client.archive({sessionId: id, commandId: cid(), archived: false})).toMatchObject({ok: false, code: "owned-session"});
        expect(await w.service.session(id).switchBranch({commandId: cid(), node: "n"})).toMatchObject({ok: false, code: "owned-session"});
        expect(await locked(w, id)).toBe(false);
        expect(await readFile(logOf(w, id))).toEqual(crashed);
        // 对照：打开会写下收口，说明上面确实没有打开过。
        expect(ok(await client.snapshot({sessionId: id})).status.state).toBe("idle");
        expect((await readFile(logOf(w, id))).length).toBeGreaterThan(crashed.length);
    });

    test("输出 25：有归属的后台根与它派出的子会话都不进列表，按 id 仍读得到；fork 出来的会话没有归属，照常列出", async () => {
        const w = await world();
        const created = await w.service.create({profile: MAIN_PROFILE, background: true, owner: {id: "lyra"}});
        if (!created.ok) throw new Error(created.code);
        const owned = created.value;
        endpoint.scriptFor("先读一遍", "读完了");
        endpoint.script({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt: "先读一遍", initial: {role: "设定核对员"}}}, "好");
        const sent = await owned.send({commandId: cid(), input: {text: "派"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await owned.waitRun(sent.value.runId);
        const spawned = (await owned.path()).find((event) => event.type === "toolResult")?.data as {details?: {sessionId?: string}} | undefined;
        const child = spawned?.details?.sessionId;
        if (child === undefined) throw new Error("no child session");
        const forked = await owned.fork({commandId: cid()});
        if (!forked.ok) throw new Error(forked.code);

        const {client} = await w.window("a");
        for (const filter of [{}, {background: true}, {archived: false, background: false}]) {
            const ids = ok(await client.list(filter)).map((entry) => entry.id);
            expect(ids).not.toContain(owned.id);
            expect(ids).not.toContain(child);
        }
        const all = await w.service.list({background: undefined, archived: undefined});
        if (!all.ok) throw new Error(all.code);
        expect(all.value.map((entry) => entry.id)).toContain(forked.value.sessionId);
        expect(all.value.find((entry) => entry.id === forked.value.sessionId)?.owner).toBeUndefined();
        const childHeader = ok(await client.snapshot({sessionId: child})).header;
        expect(childHeader.caller).toMatchObject({kind: "session", id: owned.id});
        // 子会话没有归属（sessions.md 输出 23、26）：会话头不带 owner，改写历史不被拒。
        expect(childHeader.owner).toBeUndefined();
        // 子会话的祖先路径带出根的归属：浏览器据此知道它属于谁的树（conversation.md 输出 53）。
        expect(ok(await client.ancestors({sessionId: child}))).toEqual([expect.objectContaining({id: owned.id, owner: {plugin: expect.any(String), id: "lyra"}})]);
        expect(await client.archive({sessionId: child, commandId: cid(), archived: true})).toMatchObject({ok: true});
    });

    /** 登记一个拿着 `agentKey` 的插件，交回它的门面与停止它的句柄。 */
    async function keeperOf(w: AgentWorld, id: string): Promise<{readonly facade: AgentService; stop(): Promise<unknown>}> {
        let captured: AgentService | null = null;
        const registered = await w.register({id, entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: agentKey}], activate: (context) => {
            captured = context.services.require(agentKey);
            return {};
        }})]});
        await w.settings.hub.plugins.activate({plugin: id, entry: "server"});
        if (captured === null) throw new Error(`${id} did not get the agent service`);
        return {facade: captured, stop: () => registered.stop()};
    }
    const created = async (facade: AgentService, owner?: string) => {
        const result = await facade.create({profile: WRITER, ...(owner === undefined ? {} : {owner: {id: owner}})});
        if (!result.ok) throw new Error(result.code);
        return result.value;
    };

    test("输出 36：归属插件不打开会话就读到自己会话的索引（带每次运行最后回复的 seq）；没有归属的、别的插件的、子会话得 not-owner，不在的得 session-not-found；list 照旧不列", async () => {
        const w = await world();
        const {facade} = await keeperOf(w, "test.keeper");
        const mine = await created(facade, "lyra");
        await runOnServer(w, mine.id, "你好");
        const replySeq = (await mine.path()).findLast((event) => event.type === "assistant")!.seq;
        // 运行收口之后起标题还会用一下会话，空闲计时随之重来：每次看之前都推一次时钟。
        await waitUntil("空闲后关闭", async () => {
            w.settings.clock.advance(IDLE_CLOSE_MS);
            return !(await locked(w, mine.id));
        });
        const read = await facade.entry(mine.id);
        expect(read).toMatchObject({ok: true, value: {id: mine.id, owner: {plugin: "test.keeper", id: "lyra"}, runs: [{reason: "completed", seq: replySeq}]}});
        expect(await locked(w, mine.id)).toBe(false);
        const listed = await facade.list({background: undefined, archived: undefined});
        expect(listed.ok && listed.value.map((entry) => entry.id)).not.toContain(mine.id);

        const {facade: other} = await keeperOf(w, "test.other");
        // 同一个 `owner.id`，归属的是别的插件。
        const theirs = await created(other, "lyra");
        const plain = await created(facade);
        expect(await facade.entry(theirs.id)).toEqual({ok: false, code: "not-owner"});
        expect(await other.entry(mine.id)).toEqual({ok: false, code: "not-owner"});
        expect(await facade.entry(plain.id)).toEqual({ok: false, code: "not-owner"});
        expect(await facade.entry("nope")).toMatchObject({ok: false, code: "session-not-found"});
    });

    test("输出 37：索引变化只说自己的会话，隔 1 秒以上、中间的合并不丢，通知时 entry 已是新的；监听者抛错不影响别的；调用方停止后不再调", async () => {
        const w = await world();
        const {facade, stop} = await keeperOf(w, "test.keeper");
        const calls: string[][] = [];
        const titles: Promise<unknown>[] = [];
        facade.onSessionsChanged(() => {
            throw new Error("listener bug");
        });
        facade.onSessionsChanged((ids) => {
            calls.push([...ids]);
            titles.push(facade.entry(ids[0]!).then((entry) => (entry.ok ? entry.value.title : entry.code)));
        });
        const cancelled: string[][] = [];
        const cancel = facade.onSessionsChanged((ids) => cancelled.push([...ids]));
        cancel();
        const a = await created(facade, "lyra");
        await waitUntil("新建的会话通知到", () => {
            w.settings.clock.advance(0);
            return calls.length === 1;
        });
        expect(calls).toEqual([[a.id]]);

        const b = await created(facade, "lyra");
        const plain = await created(facade);
        for (const session of [a, b, plain]) expect((await session.setTitle({commandId: cid(), title: "改了"})).ok).toBe(true);
        w.settings.clock.advance(999);
        await Promise.all(titles);
        expect(calls).toHaveLength(1);
        w.settings.clock.advance(1);
        await waitUntil("攒着的一次通知到", () => calls.length === 2);
        expect(calls[1]!.toSorted()).toEqual([a.id, b.id].toSorted());
        expect(await titles[1]).toBe("改了");
        expect(cancelled).toEqual([]);

        expect((await w.service.session(a.id).setTitle({commandId: cid(), title: "又改了"})).ok).toBe(true);
        await stop();
        w.settings.clock.advance(5000);
        expect((await w.service.session(b.id).setTitle({commandId: cid(), title: "又改了"})).ok).toBe(true);
        w.settings.clock.advance(5000);
        await w.service.session(b.id).snapshot();
        expect(calls).toHaveLength(2);
    });

    test("输出 37：活动带上根与归属，后代与后台会话也算，别的插件与没有归属的不算；内容没变不调", async () => {
        const w = await world();
        const {facade} = await keeperOf(w, "test.keeper");
        const {facade: other} = await keeperOf(w, "test.other");
        const result = await facade.create({profile: MAIN_PROFILE, background: true, owner: {id: "lyra"}});
        if (!result.ok) throw new Error(result.code);
        const mine = result.value;
        const seen: string[] = [];
        const theirs: unknown[] = [];
        facade.onActivityChanged((items) => seen.push(JSON.stringify(items)));
        other.onActivityChanged((items) => theirs.push(items));
        expect(facade.activity()).toEqual([]);
        const childHold = endpoint.holdFor("先读一遍");
        endpoint.scriptFor("先读一遍", "读完了");
        endpoint.script({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt: "先读一遍", initial: {role: "设定核对员"}}}, "好");
        const sent = await mine.send({commandId: cid(), input: {text: "派"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await childHold.arrived;
        const owner = {plugin: "test.keeper", id: "lyra"};
        const running = facade.activity();
        expect(running).toHaveLength(2);
        for (const item of running) expect(item).toMatchObject({state: "running", root: mine.id, owner});
        expect(running.map((item) => item.id)).toContain(mine.id);
        expect(other.activity()).toEqual([]);
        // 子会话的索引不经归属给：只有根会话带归属。
        expect(await facade.entry(running.find((item) => item.id !== mine.id)!.id)).toEqual({ok: false, code: "not-owner"});
        childHold.release();
        await mine.waitRun(sent.value.runId);
        await waitUntil("都空闲了", () => facade.activity().length === 0);

        const before = seen.length;
        expect(seen.at(-1)).toBe("[]");
        for (let index = 1; index < seen.length; index += 1) expect(seen[index]).not.toBe(seen[index - 1]!);
        const plain = await created(w.service);
        await runOnServer(w, plain.id, "普通会话");
        expect(seen).toHaveLength(before);
        expect(theirs).toEqual([]);
    });

    test("输出 37：每次实际打开通知一次，带事件数；新建的、复用已打开的、别人的不算；重启之后照样认得归属", async () => {
        const path = join(root, `opened-${String((counter += 1))}`);
        const options = {plugins: [contributor], userSettings: localModelSettings(endpoint.baseUrl)};
        const first = await agentWorld(path, options);
        const before = await keeperOf(first, "test.keeper");
        const none: unknown[] = [];
        before.facade.onSessionOpened((opened) => none.push(opened));
        const mine = await created(before.facade, "lyra");
        const plain = await created(before.facade);
        await mine.snapshot();
        expect(none).toEqual([]);
        await first.close();

        const w = await agentWorld(path, options);
        worlds.push(w);
        const {facade} = await keeperOf(w, "test.keeper");
        const {facade: other} = await keeperOf(w, "test.other");
        const opened: {sessionId: string; openMs: number; events: number; notices: readonly {key?: string; text: string}[]; profile: string}[] = [];
        const theirs: unknown[] = [];
        facade.onSessionOpened((item) => opened.push(item));
        other.onSessionOpened((item) => theirs.push(item));
        await facade.session(plain.id).snapshot();
        expect(facade.isOpen(mine.id)).toBe(false);
        const {head} = await facade.session(mine.id).snapshot();
        await facade.session(mine.id).path();
        expect(opened).toEqual([{sessionId: mine.id, openMs: opened[0]!.openMs, events: head, notices: [], profile: WRITER}]);
        // 只说自己的会话：没有归属的、别的插件的都不算开着。
        expect([facade.isOpen(mine.id), facade.isOpen(plain.id), other.isOpen(mine.id)]).toEqual([true, false, false]);

        // 别的插件发的提醒不交出来。
        await facade.session(mine.id).notice({commandId: cid(), key: "k", text: "自己发的", wake: false});
        await other.session(mine.id).notice({commandId: cid(), key: "k", text: "别人发的", wake: false});
        w.settings.clock.advance(IDLE_CLOSE_MS);
        await waitUntil("空闲后关闭", async () => !(await locked(w, mine.id)));
        expect(facade.isOpen(mine.id)).toBe(false);

        // 回调里同步发的排在引起打开的那句话之前：那次运行的第一次请求就带上它。
        facade.onSessionOpened(({sessionId}) => void facade.session(sessionId).notice({commandId: cid(), text: "打开时发的", wake: false}));
        await runOnServer(w, mine.id, "你好");
        expect(opened[1]!.notices).toEqual([{key: "k", text: "自己发的"}]);
        const asked = JSON.stringify(endpoint.requests.findLast((request) => JSON.stringify(request.messages).includes("你好"))!.messages);
        for (const text of ["自己发的", "别人发的", "打开时发的"]) expect(asked).toContain(text);
        expect(theirs).toEqual([]);
    });

    /** 一个会话的日志里各种事件的个数；日志不经门面读，看得到写了几行。 */
    const logged = async (w: AgentWorld, sessionId: string): Promise<{readonly lines: number; count(type: string): number}> => {
        const lines = (await readFile(join(w.stateRoot, "agent", "sessions", sessionId, "session.jsonl"), "utf8")).split("\n").filter((line) => line !== "").map((line) => (JSON.parse(line) as {type?: string}).type);
        return {lines: lines.length, count: (type) => lines.filter((item) => item === type).length};
    };
    const undeliverable = (w: AgentWorld) => w.settings.diagnostics("hub").query({}).records.filter((record) => record.event.endsWith("job-receipt-undeliverable"));
    const spawn = (prompt: string) => ({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt, initial: {role: "查资料"}, async: true}});
    /** 中间一层：临时岗位没有派子代理的工具，用主岗位。 */
    const spawnMain = (prompt: string) => ({tool: "agent_spawn", args: {profile: MAIN_PROFILE, prompt, async: true}});

    test("输出 38：只让自己的会话退役；没打开的先打开；重复调用照样成功、日志不再多；之后发话得 session-retired，索引带 retired", async () => {
        const w = await world();
        const {facade} = await keeperOf(w, "test.keeper");
        const {facade: other} = await keeperOf(w, "test.other");
        const mine = await created(facade, "lyra");
        const plain = await created(facade);
        const before = await logged(w, mine.id);
        expect(await other.retire(mine.id)).toEqual({ok: false, code: "not-owner"});
        expect(await facade.retire(plain.id)).toEqual({ok: false, code: "not-owner"});
        expect(await facade.retire("nope")).toMatchObject({ok: false, code: "session-not-found"});
        expect(await other.stopDescendants(mine.id)).toEqual({ok: false, code: "not-owner"});
        expect(await facade.stopDescendants("nope")).toMatchObject({ok: false, code: "session-not-found"});
        expect((await logged(w, mine.id)).lines).toBe(before.lines);

        await waitUntil("空闲后关闭", async () => {
            w.settings.clock.advance(IDLE_CLOSE_MS);
            return !(await locked(w, mine.id));
        });
        expect(await facade.retire(mine.id)).toEqual({ok: true});
        const after = await logged(w, mine.id);
        expect(after.count("retired")).toBe(1);
        expect(await facade.retire(mine.id)).toEqual({ok: true});
        expect((await logged(w, mine.id)).lines).toBe(after.lines);
        expect(await mine.send({commandId: cid(), input: {text: "在吗"}})).toMatchObject({ok: false, code: "session-retired"});
        expect((await mine.snapshot()).readOnly).toEqual({code: "session-retired"});
        expect(await facade.entry(mine.id)).toMatchObject({ok: true, value: {retired: true}});
        expect(await facade.stopDescendants(mine.id)).toEqual({ok: true, stopped: [], left: []});
        await runOnServer(w, plain.id, "别的会话照常");
    });

    test("输出 40：归属插件换自己会话的 Profile：没打开的先打开，之后的请求用新 Profile；同一个再换一次什么都不动；别的会话不动；视图上的 changeProfile 仍得 owned-session", async () => {
        const w = await world();
        const {facade} = await keeperOf(w, "test.keeper");
        const {facade: other} = await keeperOf(w, "test.other");
        const mine = await created(facade, "lyra");
        const plain = await created(facade);
        const ADHOC = "nbook.agent.adhoc";
        expect((await mine.snapshot()).profile.id).toBe(WRITER);
        expect(await other.changeProfile(mine.id, ADHOC)).toEqual({ok: false, code: "not-owner"});
        expect(await facade.changeProfile(plain.id, ADHOC)).toEqual({ok: false, code: "not-owner"});
        expect(await facade.changeProfile("nope", ADHOC)).toMatchObject({ok: false, code: "session-not-found"});
        expect(await facade.changeProfile(mine.id, "user.nobody")).toMatchObject({ok: false, code: "unknown-profile"});
        expect(await mine.changeProfile({commandId: cid(), profile: ADHOC})).toMatchObject({ok: false, code: "owned-session"});
        expect((await logged(w, mine.id)).count("profileChanged")).toBe(1);

        await waitUntil("空闲后关闭", async () => {
            w.settings.clock.advance(IDLE_CLOSE_MS);
            return !(await locked(w, mine.id));
        });
        expect(await facade.changeProfile(mine.id, ADHOC)).toEqual({ok: true, changed: true});
        expect((await mine.snapshot()).profile.id).toBe(ADHOC);
        expect(await facade.changeProfile(mine.id, ADHOC)).toEqual({ok: true, changed: false});
        expect((await logged(w, mine.id)).count("profileChanged")).toBe(2);
        expect((await plain.snapshot()).profile.id).toBe(WRITER);
    });

    test("输出 38、jobs.md 输出 16：退役之后停下名下的工作：派出去的、孙会话、用户在子会话里自己开的运行都停；回执送不进去，只记一次诊断，会话不再运行；别的会话派的不停", async () => {
        const w = await world([], {"nbook.agent/profileSettings": {[MAIN_PROFILE]: {agents: {added: [MAIN_PROFILE], removed: []}}}});
        const {facade} = await keeperOf(w, "test.keeper");
        const open = async (owner: string) => {
            const result = await facade.create({profile: MAIN_PROFILE, owner: {id: owner}});
            if (!result.ok) throw new Error(result.code);
            return result.value;
        };
        const mine = await open("lyra");
        const others = await open("nova");
        const finished = endpoint.holdFor("先查完的");
        const slow = endpoint.holdFor("自己慢慢查");
        const middle = endpoint.holdFor("派一个孙会话", 2);
        const grandchild = endpoint.holdFor("孙会话慢慢查");
        const elsewhere = endpoint.holdFor("别处慢慢查");
        endpoint.scriptFor("先查完的", "查完了");
        endpoint.scriptFor("派一个孙会话", spawn("孙会话慢慢查"), "派了");
        const dispatch = async (session: typeof mine, ...calls: ReturnType<typeof spawn | typeof spawnMain>[]) => {
            // 假端点按会话的第一条用户消息认请求：几次都登记在同一句上。
            for (const call of calls) {
                endpoint.scriptFor(`我是 ${session.id}`, call, "派出去了");
                await runOnServer(w, session.id, `我是 ${session.id}`);
            }
        };
        await dispatch(mine, spawn("先查完的"), spawn("自己慢慢查"), spawnMain("派一个孙会话"));
        await dispatch(others, spawn("别处慢慢查"));
        await Promise.all([finished.arrived, slow.arrived, middle.arrived, grandchild.arrived, elsewhere.arrived]);
        const childOf = (root: string) => facade.activity().filter((item) => item.root === root).map((item) => item.id);
        const [elsewhereChild] = childOf(others.id);
        const runs = (await logged(w, mine.id)).count("runStarted");

        expect(await facade.retire(mine.id)).toEqual({ok: true});
        // 退役不停名下的：它们还在跑。
        const below = childOf(mine.id);
        expect(below).toHaveLength(4);
        finished.release();
        await waitUntil("先查完的那个的回执送不进去", () => undeliverable(w).length === 1);
        // 用户在查完的子会话里自己又开了一次：它不挂在任何后台任务上。
        const direct = below.find((id) => !childOf(mine.id).includes(id))!;
        const byUser = endpoint.holdFor("先查完的");
        const sent = await w.service.session(direct, {asUser: true}).send({commandId: cid(), input: {text: "接着查"}});
        expect(sent.ok).toBe(true);
        await byUser.arrived;

        const stopped = await facade.stopDescendants(mine.id);
        expect(stopped).toMatchObject({ok: true, left: []});
        expect(childOf(mine.id)).toEqual([]);
        expect(childOf(others.id)).toEqual([elsewhereChild!]);
        // 子会话没有退役：用户之后照样能发话。
        for (const hold of [slow, middle, grandchild, byUser]) hold.release();
        await runOnServer(w, direct, "再问一句");
        // 两件一起停下的回执可能并成一条。
        await waitUntil("停下的两个的回执也送不进去", () => undeliverable(w).length >= 2);
        expect(undeliverable(w).map((record) => record.data)).toEqual(undeliverable(w).map(() => ({session: mine.id, code: "session-retired"})));
        expect((await logged(w, mine.id)).count("runStarted")).toBe(runs);
        elsewhere.release();
        await waitUntil("别处的照常送回、叫醒", async () => (await logged(w, others.id)).count("runStarted") === 2);
    });

    test("输出 38：停名下的工作时子代理正在派：等它派出来再停，不漏", async () => {
        const w = await world();
        const {facade} = await keeperOf(w, "test.keeper");
        const result = await facade.create({profile: MAIN_PROFILE, owner: {id: "lyra"}});
        if (!result.ok) throw new Error(result.code);
        const mine = result.value;
        const child = endpoint.holdFor("慢慢查");
        endpoint.script(spawn("慢慢查"), "派出去了");
        const sent = await mine.send({commandId: cid(), input: {text: "派"}});
        if (!sent.ok) throw new Error(sent.code);
        // 派一个要读几次盘，一直停总有一次撞上正在派的；不能等到了派好才停。每一次都不许说停不下。
        for (;;) {
            const stopped = await facade.stopDescendants(mine.id);
            expect(stopped).toMatchObject({ok: true, left: []});
            if (stopped.ok && stopped.stopped.length > 0) break;
        }
        expect(facade.activity().filter((item) => item.id !== mine.id)).toEqual([]);
        expect(await facade.retire(mine.id)).toEqual({ok: true});
        child.release();
        expect(facade.activity()).toEqual([]);
        expect(w.service.running()).toEqual([]);
    });

    test("输出 25：有归属的前台会话在跑时 running() 照样算它；列表不列它", async () => {
        const w = await world();
        const created = await w.service.create({profile: WRITER, owner: {id: "front"}});
        if (!created.ok) throw new Error(created.code);
        const hold = endpoint.hold();
        const sent = await created.value.send({commandId: cid(), input: {text: "长一点"}});
        if (!sent.ok) throw new Error(sent.code);
        await hold.arrived;
        expect(w.service.running()).toContain(created.value.id);
        const listed = await w.service.list();
        expect(listed.ok && listed.value.map((entry) => entry.id)).not.toContain(created.value.id);
        hold.release();
        await created.value.waitRun(sent.value.runId!);
    });

    test("输出 27：远程 send 带 settlePending: \"deny\"：挂着的审批以 deny 结算（用户发了新消息），这句话照常受理", async () => {
        const w = await world();
        const {client} = await w.window("a");
        const sessionId = ok(await client.create({profile: MAIN_PROFILE})).sessionId;
        ok(await client.changeSettings({sessionId, commandId: cid(), patch: {core: {approvalMode: "ask"}}}));
        endpoint.script({tool: "shell", args: {command: "touch a.txt"}}, "好", "收到");
        const first = ok(await client.send({sessionId, commandId: cid(), input: {text: "建个文件"}}));
        const asked = async () => ok(await client.snapshot({sessionId})).status;
        await waitUntil("停在审批上", async () => (await asked()).state === "waiting");
        const settled = ok(await client.send({sessionId, commandId: cid(), input: {text: "算了，别建了"}, settlePending: "deny"}));
        // 结算放开了审批，这句话由同一次运行接着取走。
        expect(settled.value).toMatchObject({placement: "taken", currentRunId: first.value.runId});
        await w.service.session(sessionId).waitRun(first.value.runId!);
        const events = (await w.service.session(sessionId).path()).map((event) => [event.type, event.data] as const);
        expect(events.find(([type]) => type === "interactionResolved")?.[1]).toMatchObject({decision: "deny", note: "用户发了新消息", by: {kind: "user"}});
        expect(JSON.stringify(events.filter(([type]) => type === "input"))).toContain("算了，别建了");
    });
});

describe("斜杠命令（conversation.md 输出 68，harness/runtime.md 输出 135–140）", () => {
    /** 一条插件命令：说明是没写命名空间的文字引用，写一条事件，交回参数。 */
    const echo: PluginDefinition = (() => {
        const contribution = agentExtension("test.slash.echo");
        return {id: "test.slash", entries: [defineEntry({id: "server", location: "server", activationEvents: [contribution.activationEvent], contributions: [contribution.contribution], activate: () => ({contributions: {"agent.extensions": {"test.slash.echo": defineExtension({
            id: "test.slash.echo",
            events: {echoed: ext<{text: string}>()},
            slashCommands: [{name: "echo", description: {kind: "text", key: "slash.echo"}, argsHint: "文字", run: (args, ctx) => {
                ctx.emit("echoed", {text: args});
                return slashNotice(args);
            }}],
        })}}})})]};
    })();

    test("快照列出宿主命令与插件命令，插件命令的文字引用补上所属插件；没有模式的 Profile 没有 /plan、/mode，没有归属的会话没有 /clear", async () => {
        const w = await world([echo]);
        const {client} = await w.window("a");
        const main = ok(await client.create({profile: MAIN_PROFILE})).sessionId;
        const listed = ok(await client.snapshot({sessionId: main})).slashCommands;
        expect(listed.map((item) => item.name)).toEqual(["compact", "reload", "fork", "rename", "plan", "mode", "echo"]);
        expect(listed.at(-1)).toEqual({name: "echo", extension: "test.slash.echo", plugin: "test.slash", description: {kind: "text", key: "slash.echo", ns: "test.slash"}, argsHint: "文字"});
        const writer = ok(await client.create({profile: WRITER})).sessionId;
        expect(ok(await client.snapshot({sessionId: writer})).slashCommands.map((item) => item.name)).toEqual(["compact", "reload", "fork", "rename", "echo"]);
        expect(await client.runSlashCommand({sessionId: writer, commandId: cid(), name: "clear", argsText: ""})).toMatchObject({ok: false, code: "unknown-slash-command"});
    });

    test("经远程执行：插件命令写下事件交回值；/rename 改标题；/mode 按显示名切换，名字不对交回 unknown-mode 与可选项；/compact 的内核拒绝原样带回", async () => {
        const w = await world([echo]);
        const {client} = await w.window("a");
        const sessionId = ok(await client.create({profile: MAIN_PROFILE})).sessionId;
        expect(ok(await client.runSlashCommand({sessionId, commandId: cid(), name: "echo", argsText: " 你好 "}))).toMatchObject({value: {value: {kind: "notice", text: "你好"}, written: "now"}, replayed: false});
        expect((await w.service.session(sessionId).path()).filter((event) => event.type === "test.slash.echo/echoed").map((event) => event.data)).toEqual([{text: "你好"}]);
        ok(await client.runSlashCommand({sessionId, commandId: cid(), name: "rename", argsText: "新标题"}));
        expect(ok(await client.snapshot({sessionId})).title).toBe("新标题");
        expect(ok(await client.runSlashCommand({sessionId, commandId: cid(), name: "mode", argsText: "讨论"})).value.value).toEqual({mode: "discuss"});
        expect(ok(await client.snapshot({sessionId})).extensionSettings["nbook.agent.modes"]).toEqual({mode: "discuss"});
        // 不写名字切到下一种。
        expect(ok(await client.runSlashCommand({sessionId, commandId: cid(), name: "mode", argsText: ""})).value.value).toEqual({mode: "plan"});
        expect(await client.runSlashCommand({sessionId, commandId: cid(), name: "mode", argsText: "乱写"})).toEqual({ok: false, code: "slash-command-rejected", detail: {code: "unknown-mode", detail: {options: ["normal", "discuss", "plan"]}}});
        // 内核的拒绝原样带回：与直接发 `compact` 得到的码相同（这个测试世界没有压缩模型）。
        const direct = await client.compact({sessionId, commandId: cid()});
        if (direct.ok) throw new Error("compact was expected to be refused here");
        expect(await client.runSlashCommand({sessionId, commandId: cid(), name: "compact", argsText: ""})).toEqual({ok: false, code: "slash-command-rejected", detail: {code: direct.code}});
    });

    describe("命令交回的界面效果（conversation.md 输出 69）：读不懂的在服务端交回 slash-command-invalid-output 并写诊断", () => {
        /** 一条命令交回 `RETURNS` 里当前的值，事先按参数选一个；`write` 为真时先写一条事件，让诊断里的 `written` 是 `now`。 */
        const RETURNS: Readonly<Record<string, unknown>> = {
            explode: {kind: "explode"},
            number: {kind: "notice", text: 42},
            wrapped: {msg: "x"},
            emptySubmit: {kind: "submit", text: ""},
            blankSubmit: {kind: "submit", text: "  "},
            blankSession: {kind: "open-session", sessionId: "  "},
            emptyNotice: {kind: "notice", text: ""},
            emptyMap: {kind: "notice", text: {}},
            emptySession: {kind: "open-session", sessionId: ""},
            big: {kind: "explode", pad: "字".repeat(5000)},
            nothing: null,
            notice: {kind: "notice", text: {kind: "text", key: "slash.done"}},
            map: {kind: "notice", text: {"zh-CN": "好", "en-US": "ok"}},
            submit: {kind: "submit", text: "发"},
            open: {kind: "open-session", sessionId: "s-1"},
        };
        const gate = Promise.withResolvers<void>();
        const fx: PluginDefinition = (() => {
            const contribution = agentExtension("test.slash.fx");
            const extension = defineExtension({id: "test.slash.fx", events: {echoed: ext<{text: string}>()}, slashCommands: [
                {name: "fx", description: "效果", run: (args, ctx) => {
                    const [which, mode] = args.split(" ");
                    if (mode === "write") ctx.emit("echoed", {text: which!});
                    return {value: RETURNS[which!] as never};
                }},
                {name: "bare", description: "不交回值", run: () => undefined},
                // 写了事件后等外面放行：放行前会话开始了运行，写入进收件箱（written 为 later）。
                {name: "late", description: "运行中才写", run: async (_args, ctx) => {
                    ctx.emit("echoed", {text: "late"});
                    await gate.promise;
                    return {value: {kind: "explode"} as never};
                }},
            ]});
            return {id: "test.slash", entries: [defineEntry({id: "server", location: "server", activationEvents: [contribution.activationEvent], contributions: [contribution.contribution], activate: () => ({contributions: {"agent.extensions": {"test.slash.fx": extension}}})})]};
        })();
        const invalidRecords = (w: AgentWorld) => w.settings.diagnostics("hub").query({}).records.filter((record) => record.event === "agent.slash-effect-invalid");

        test("读不懂的值：交回内核自己的码、不带详情，诊断带会话、命令名、写入去向与值的摘要（先断言诊断真写了，再断言码）", async () => {
            const w = await world([fx]);
            const {client} = await w.window("a");
            const sessionId = ok(await client.create({profile: MAIN_PROFILE})).sessionId;
            const bad = ["explode", "number", "wrapped", "emptySubmit", "blankSubmit", "emptyNotice", "emptyMap", "emptySession", "blankSession"];
            for (const [index, which] of bad.entries()) {
                const result = await client.runSlashCommand({sessionId, commandId: cid(), name: "fx", argsText: which});
                expect([which, invalidRecords(w).length, result]).toEqual([which, index + 1, {ok: false, code: "slash-command-invalid-output"}]);
            }
            const first = invalidRecords(w)[0]!;
            expect(first.data).toEqual({session: sessionId, command: "fx", written: "none", value: '{"kind":"explode"}'});
            expect(first.message).toContain("/fx");
            expect(first.message).not.toContain("has taken effect");
        });

        test("值超过 200 个字符时摘要被截断；命令写了事件（written 为 now）时诊断注明写入已生效，命令的写入照常留在会话里", async () => {
            const w = await world([fx]);
            const {client} = await w.window("a");
            const sessionId = ok(await client.create({profile: MAIN_PROFILE})).sessionId;
            expect(await client.runSlashCommand({sessionId, commandId: cid(), name: "fx", argsText: "big"})).toEqual({ok: false, code: "slash-command-invalid-output"});
            const record = invalidRecords(w).at(-1)!;
            const summary = (record.data as {value: string}).value;
            expect([record.event, summary.length, summary.endsWith("...")]).toEqual(["agent.slash-effect-invalid", 203, true]);
            expect(await client.runSlashCommand({sessionId, commandId: cid(), name: "fx", argsText: "wrapped write"})).toEqual({ok: false, code: "slash-command-invalid-output"});
            const written = invalidRecords(w).at(-1)!;
            expect([(written.data as {written: string}).written, written.message.includes("has taken effect")]).toEqual(["now", true]);
            expect((await w.service.session(sessionId).path()).filter((event) => event.type === "test.slash.fx/echoed").map((event) => event.data)).toEqual([{text: "wrapped"}]);
        });

        test("命令的写入要等运行结束才写（written 为 later）又交回读不懂的效果：照样交回失败码，诊断注明写入会生效", async () => {
            const w = await world([fx]);
            const {client} = await w.window("a");
            const sessionId = ok(await client.create({profile: MAIN_PROFILE})).sessionId;
            const hold = endpoint.hold();
            const pending = client.runSlashCommand({sessionId, commandId: cid(), name: "late", argsText: ""});
            const sent = ok(await client.send({sessionId, commandId: cid(), input: {text: "开跑"}}));
            await hold.arrived;
            gate.resolve();
            expect(await pending).toEqual({ok: false, code: "slash-command-invalid-output"});
            const later = invalidRecords(w).at(-1)!;
            // later 的写入此刻还没有生效：诊断不能说“已生效”。
            expect([(later.data as {written: string}).written, later.message.includes("will take effect when the run ends"), later.message.includes("has taken effect")]).toEqual(["later", true, false]);
            hold.release();
            await w.service.session(sessionId).waitRun(sent.value.runId!);
        });

        test("合法的效果与没有效果的返回（null、不交回值）照常交回，不写诊断；重发同一个 commandId 交回同一个结果，也不再写第二条", async () => {
            const w = await world([fx]);
            const {client} = await w.window("a");
            const sessionId = ok(await client.create({profile: MAIN_PROFILE})).sessionId;
            for (const which of ["nothing", "notice", "map", "submit", "open"]) {
                const result = ok(await client.runSlashCommand({sessionId, commandId: cid(), name: "fx", argsText: which}));
                expect([which, JSON.stringify(result.value.value), result.replayed]).toEqual([which, JSON.stringify(RETURNS[which] ?? null), false]);
            }
            expect(ok(await client.runSlashCommand({sessionId, commandId: cid(), name: "bare", argsText: ""})).value.value).toBeNull();
            expect(invalidRecords(w)).toEqual([]);
            const again = cid();
            expect(await client.runSlashCommand({sessionId, commandId: again, name: "fx", argsText: "explode"})).toEqual({ok: false, code: "slash-command-invalid-output"});
            expect(await client.runSlashCommand({sessionId, commandId: again, name: "fx", argsText: "explode"})).toMatchObject({ok: false, code: "slash-command-invalid-output"});
            expect(invalidRecords(w)).toHaveLength(1);
        });

        test("宿主命令交回的不是界面效果（/mode 的 {mode}）：服务端不按效果核对，照常交回", async () => {
            const w = await world([fx]);
            const {client} = await w.window("a");
            const sessionId = ok(await client.create({profile: MAIN_PROFILE})).sessionId;
            expect(ok(await client.runSlashCommand({sessionId, commandId: cid(), name: "mode", argsText: "讨论"})).value.value).toEqual({mode: "discuss"});
            expect(invalidRecords(w)).toEqual([]);
        });
    });
});
