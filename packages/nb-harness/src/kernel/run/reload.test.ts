/**
 * 重取开场（`reload`）与清空上下文（`clear`）：docs/specs/harness/runtime.md 输出 131–134、验收 23 与“时序与寿命”里它们的条目。
 * 都经 `createTestSession` 走真内核；假的只有模型、时钟与压缩方法。开场用 `opening()`，`load` 的返回由测试改，并记调用次数。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import type {AnyProfile, Issuer, LogEvent, ModelRequest} from "../api/index.js";
import {HANDLER_TIMEOUT_MS} from "../dispatch/reactions.js";
import {conv, defineExtension} from "../extension/define.js";
import {defineProfile} from "../extension/profile.js";
import {opening} from "../helpers/opening.js";
import {reminder} from "../helpers/reminder.js";
import {createTestClock} from "../testing/clock.js";
import {heldCompaction, summarizingCompaction} from "../testing/compaction.js";
import {blockingTool, gate} from "../testing/gate.js";
import {createTestSession, type TestSession, type TestSessionOptions} from "../testing/test-session.js";

let root = "";
beforeAll(async () => {
    root = await createTestTmpRoot("nb-harness", "kernel-reload");
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

let commands = 0;
const id = () => `r-${(commands += 1)}`;
const types = (events: readonly LogEvent[]) => events.map((event) => event.type);

/** 这个用量让估算超过测试模型（窗口 10 万）的触发点 83,616。 */
const HEAVY = {cacheRead: 90_000};

/**
 * 一个开场扩展：`load` 返回 `text`，记调用次数。`fail` 为真时抛错；`hold` 给了时等它完成再返回（看 `entered` 知道已进入）；
 * `stuck` 为真时一直等到处理函数的信号中止（测超时）。
 */
function openingFixture(text = "开场一") {
    const control = {text, loads: 0, fail: false, stuck: false, hold: null as Promise<void> | null, entered: gate()};
    const extension = opening({
        id: "lab.opening",
        load: async ({signal}): Promise<string[]> => {
            control.loads += 1;
            control.entered.open();
            if (control.fail) throw new Error("读不到开场");
            if (control.hold !== null) await control.hold;
            if (control.stuck) await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), {once: true}));
            return [control.text];
        },
    });
    return Object.assign(control, {extension});
}

const profileWith = (extensions: readonly unknown[], compaction?: {onThreshold?: string[]}): AnyProfile =>
    defineProfile({id: "lab.reload", version: "1", name: "重取", description: "重取与清空", system: "系统", extensions: extensions as never, ...(compaction === undefined ? {} : {compaction})}) as AnyProfile;

/** 请求里开场槽的文字；没有开场时为 null。 */
const openingOf = (request: ModelRequest): string | null => {
    for (const message of request.messages) for (const block of message.content) if (block.origin.kind === "slot" && block.origin.name === "opening") return block.kind === "text" ? block.text : null;
    return null;
};

/** 下一次请求（预览），按叶子；与真正发出的请求同一条计算。 */
const nextRequest = async (session: TestSession, leaf?: string | null): Promise<ModelRequest> => (await session.raw.preview(leaf === undefined ? {} : {leaf})).request;

/** 这一刻之后写下的全部事件（含 session 事件）。 */
async function since(session: TestSession, afterSeq: number): Promise<readonly LogEvent[]> {
    return (await session.raw.log({afterSeq, limit: 2000})).events;
}
const head = async (session: TestSession) => (await session.raw.snapshot()).head;

async function withOpening(options: TestSessionOptions & {fixture?: ReturnType<typeof openingFixture>; extra?: readonly unknown[]; compactionOrder?: string[]} = {}) {
    const fixture = options.fixture ?? openingFixture();
    const session = await createTestSession({...options, profile: profileWith([fixture.extension, ...(options.extra ?? [])], options.compactionOrder === undefined ? undefined : {onThreshold: options.compactionOrder})});
    return {session, fixture};
}

describe("重取开场（输出 131）", () => {
    test("输出 131：改了 load 的返回后 reload，下一次请求的开场是新值、已有的两轮还在；成功值是 {}，受理批是 reloaded 加 commandAccepted，反应批写下新的片后才交回", async () => {
        const {session, fixture} = await withOpening();
        await using _session = session;
        session.model.script("答一", "答二", "答三");
        await session.say("第一问");
        await session.say("第二问");
        fixture.text = "开场二";
        const before = await head(session);
        const reloaded = await session.raw.reload({commandId: id()});
        expect(reloaded).toMatchObject({ok: true, value: {}, replayed: false});
        const written = await since(session, before);
        // 交回时反应批已经写下：日志里已有新的片。
        expect(types(written)).toEqual(["reloaded", "commandAccepted", "lab.opening/stateSet"]);
        expect(written[0]!.data).toEqual({});
        expect(written[2]!.data).toEqual({slice: "parts", value: ["开场二"]});
        if (!reloaded.ok) throw new Error(reloaded.code);
        expect(reloaded.seq).toBe(written[1]!.seq);
        const report = await session.say("第三问");
        expect(openingOf(report.requests[0]!.raw)).toBe("开场二");
        expect(report.requests[0]!.outline()).toEqual([
            "system: fixed:profile",
            "user: slot:opening@lab.opening",
            "user: event:input",
            "assistant: event:assistant",
            "user: event:input",
            "assistant: event:assistant",
            "user: event:input",
        ]);
    });

    test("输出 131：load 的返回没变时不写新的片，下一次请求与 reload 之前逐块相同", async () => {
        const {session, fixture} = await withOpening();
        await using _session = session;
        session.model.script("答一");
        await session.say("第一问");
        const request = await nextRequest(session);
        const before = await head(session);
        const loads = fixture.loads;
        expect(await session.raw.reload({commandId: id()})).toMatchObject({ok: true});
        expect(fixture.loads).toBe(loads + 1);
        expect(types(await since(session, before))).toEqual(["reloaded", "commandAccepted"]);
        expect(await nextRequest(session)).toEqual(request);
    });

    test("输出 131：不是用户发的 reload，reloaded 带发出者；用户发的不带", async () => {
        const {session} = await withOpening();
        await using _session = session;
        const host: Issuer = {kind: "host", source: {plugin: "lab", label: "实验"}};
        const before = await head(session);
        expect(await session.raw.as(host).reload({commandId: id()})).toMatchObject({ok: true});
        expect(await session.raw.clear({commandId: id()})).toMatchObject({ok: true});
        const written = (await since(session, before)).filter((event) => event.type === "reloaded" || event.type === "contextCleared");
        expect(written.map((event) => [event.type, event.data])).toEqual([["reloaded", {by: host}], ["contextCleared", {}]]);
    });
});

describe("清空上下文（输出 132）", () => {
    test("输出 132：clear 之后请求只有系统提示词、新取的开场与新的话；摘要、空闲时写下等下一轮的对话事件不在；reminder 再提醒一次；不写 compaction、不调压缩方法", async () => {
        let compactions = 0;
        const counting = async (job: Parameters<typeof summarizingCompaction>[0]) => {
            compactions += 1;
            return summarizingCompaction(job);
        };
        // 改标题时写一条对话事件：空闲时写下，排到下一轮。
        const idle = defineExtension({id: "lab.idle", events: {note: conv<{text: string}>()}, on: {titleChanged: (_event, ctx) => ctx.emit("note", {text: "空闲时记下的"})}});
        const told = reminder({id: "lab.told", every: 1_000, text: ({first}) => (first ? "第一次提醒" : "又提醒")});
        const {session, fixture} = await withOpening({extra: [idle, told], compactionOrder: ["summarize"], compaction: {methods: {summarize: counting}}});
        await using _session = session;
        session.model.script("答一", "答二", "摘要", "答三", "答新");
        await session.say("第一问");
        await session.say("第二问");
        const compacted = await session.raw.compact({commandId: id()});
        if (!compacted.ok || compacted.value.runId === undefined) throw new Error("compact did not start");
        await session.raw.waitRun(compacted.value.runId);
        await session.say("第三问");
        await session.raw.setTitle({commandId: id(), title: "标题"});
        // 清空之前：摘要在下一次请求里；空闲时的对话事件写下了、排到下一轮（不清空的话会进下一轮的附带内容）。
        const labels = (await session.raw.preview()).request.messages.flatMap((message) => message.content.map((block) => block.origin.kind));
        expect(labels).toContain("summary");
        expect((await session.eventsOf("lab.idle/note")).map((event) => event.position)).toEqual([{kind: "next-turn"}]);
        const compactionsBefore = compactions;
        const loads = fixture.loads;
        fixture.text = "开场二";
        const before = await head(session);
        expect(await session.raw.clear({commandId: id()})).toMatchObject({ok: true, value: {}});
        expect(fixture.loads).toBe(loads + 1);
        expect(types(await since(session, before))).toEqual(["contextCleared", "commandAccepted", "lab.opening/stateSet"]);
        const report = await session.say("新的话");
        expect(report.requests[0]!.outline()).toEqual(["system: fixed:profile", "user: slot:opening@lab.opening", "user: event:lab.told/reminder | event:input"]);
        expect(openingOf(report.requests[0]!.raw)).toBe("开场二");
        expect(report.events.filter((event) => event.type === "lab.told/reminder").map((event) => event.data)).toEqual([{text: "第一次提醒"}]);
        expect(compactions).toBe(compactionsBefore);
        expect(types(await since(session, before))).not.toContain("compaction");
    });

    test("输出 132：会话级的东西不变：缓冲区与待发的提醒、设置、标题、归档、费用累计", async () => {
        const {session} = await withOpening();
        await using _session = session;
        session.model.script({text: "答一", usage: {input: 120, output: 30}});
        await session.say("第一问");
        const parent = session.raw.as({kind: "session", id: "parent"});
        await parent.enqueue({commandId: id(), input: {text: "排着的"}, mode: "followup"});
        await parent.notice({commandId: id(), text: "待发的提醒"});
        await session.raw.setTitle({commandId: id(), title: "标题"});
        await session.raw.changeSettings({commandId: id(), patch: {core: {approvalMode: "auto"}}});
        const pick = (snapshot: Awaited<ReturnType<typeof session.raw.snapshot>>) => ({buffer: snapshot.buffer, notices: snapshot.notices, settings: snapshot.settings, title: snapshot.title, archived: snapshot.archived, usage: snapshot.usage, wakeGate: snapshot.wakeGate});
        const before = pick(await session.raw.snapshot());
        expect(before.buffer).toHaveLength(1);
        expect(before.notices).toHaveLength(1);
        expect(await session.raw.clear({commandId: id()})).toMatchObject({ok: true});
        expect(pick(await session.raw.snapshot())).toEqual(before);
    });

    test("输出 132：清空之后还没有新的一轮时 compact 得 nothing-to-compact；上下文估算从清空起算，之前回复的大用量不再触发压缩", async () => {
        const {session} = await withOpening({compactionOrder: ["summarize"], compaction: {methods: {summarize: summarizingCompaction}}});
        await using _session = session;
        session.model.script({text: "答一", usage: HEAVY}, "答新");
        await session.say("第一问");
        expect(await session.raw.clear({commandId: id()})).toMatchObject({ok: true});
        expect(await session.raw.compact({commandId: id()})).toEqual({ok: false, code: "nothing-to-compact"});
        const report = await session.say("新的话");
        expect(report.requests.map((request) => request.raw.purpose)).toEqual(["turn"]);
        expect(types(report.events)).not.toContain("compaction");
        expect(report.result.text).toBe("答新");
    });

    test("输出 132：带结果要求的会话，清空之后的下一个运行边界重新提示一次要交结果", async () => {
        const schema = {type: "object", properties: {ok: {type: "boolean"}}};
        const {session} = await withOpening({result: {mode: "optional", schema}});
        await using _session = session;
        session.model.script("答一", "答二", "答三");
        const resultNotices = (events: readonly LogEvent[]) => events.filter((event) => event.type === "notice" && (event.data as {code: string}).code === "result-requested");
        expect(resultNotices((await session.say("第一问")).events)).toHaveLength(1);
        expect(resultNotices((await session.say("第二问")).events)).toHaveLength(0);
        expect(await session.raw.clear({commandId: id()})).toMatchObject({ok: true});
        const after = await session.say("新的话");
        expect(resultNotices(after.events)).toHaveLength(1);
        expect(after.requests[0]!.outline().join("\n")).toContain("event:notice");
    });

    test("输出 132：清空之前停在一轮当中的运行，清空之后不再接着跑：start 得 nothing-to-continue，resume 得 nothing-to-resume", async () => {
        const blocking = blockingTool();
        const {session} = await withOpening({tools: [blocking.tool]});
        await using _session = session;
        session.model.script({tools: [{tool: blocking.tool.id}]});
        const sent = await session.raw.send({commandId: id(), input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await blocking.started;
        // 中止要等工具在宽限期里交回才收口：先发中止，再放开工具。
        const aborting = session.raw.abort({commandId: id()});
        blocking.release();
        expect(await aborting).toMatchObject({ok: true});
        await session.raw.waitRun(sent.value.runId);
        expect(await session.raw.clear({commandId: id()})).toMatchObject({ok: true});
        const before = await head(session);
        expect(await session.raw.start({commandId: id()})).toEqual({ok: false, code: "nothing-to-continue"});
        expect(await session.raw.resume({commandId: id()})).toEqual({ok: false, code: "nothing-to-resume"});
        expect(await head(session)).toBe(before);
    });
});

describe("两者的前提（输出 133）", () => {
    test("输出 133：有运行在跑时 reload、clear 得 running 带这次运行的 runId，日志不变", async () => {
        const blocking = blockingTool();
        const {session} = await withOpening({tools: [blocking.tool]});
        await using _session = session;
        session.model.script({tools: [{tool: blocking.tool.id}]}, "完成");
        const sent = await session.raw.send({commandId: id(), input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await blocking.started;
        const before = await head(session);
        expect(await session.raw.reload({commandId: id()})).toEqual({ok: false, code: "running", detail: {runId: sent.value.runId}});
        expect(await session.raw.clear({commandId: id()})).toEqual({ok: false, code: "running", detail: {runId: sent.value.runId}});
        expect(await head(session)).toBe(before);
        blocking.release();
        await session.raw.waitRun(sent.value.runId);
    });

    test("输出 133：只压缩的运行（运行不再取输入）在跑时同样得 running，日志不变", async () => {
        const held = heldCompaction();
        const {session} = await withOpening({compactionOrder: ["held"], compaction: {methods: {held: held.method}}});
        await using _session = session;
        session.model.script("答一");
        await session.say("第一问");
        const compacting = await session.raw.compact({commandId: id()});
        if (!compacting.ok || compacting.value.runId === undefined) throw new Error("compact did not start");
        await held.entered;
        const before = await head(session);
        expect(await session.raw.reload({commandId: id()})).toEqual({ok: false, code: "running", detail: {runId: compacting.value.runId}});
        expect(await session.raw.clear({commandId: id()})).toEqual({ok: false, code: "running", detail: {runId: compacting.value.runId}});
        expect(await head(session)).toBe(before);
        held.release();
        await session.raw.waitRun(compacting.value.runId);
    });

    test("输出 133：叶子上有暂停的运行时得 running 带暂停的那次运行的 runId，日志不变，之后照样能接着跑", async () => {
        const {session} = await withOpening({tools: [{id: "lab.read", execute: () => "读到了"}]});
        await using _session = session;
        session.model.script("答一", {tools: [{tool: "lab.read"}]}, "答二");
        await session.say("第一问");
        await session.say("第二问");
        const pausedRunId = ((await session.eventsOf("runStarted")).at(-1)!.data as {runId: string}).runId;
        const step = (await session.raw.rewindTargets()).filter((target) => target.kind === "after-step").at(-1)!;
        expect(await session.raw.rewind({commandId: id(), to: step.id})).toMatchObject({ok: true});
        const before = await head(session);
        expect(await session.raw.reload({commandId: id()})).toEqual({ok: false, code: "running", detail: {runId: pausedRunId}});
        expect(await session.raw.clear({commandId: id()})).toEqual({ok: false, code: "running", detail: {runId: pausedRunId}});
        expect(await head(session)).toBe(before);
        session.model.script("重答二");
        const started = await session.raw.start({commandId: id()});
        if (!started.ok) throw new Error(started.code);
        expect(started.value.runId).toBe(pausedRunId);
        await session.raw.waitRun(pausedRunId);
    });

    test("输出 133：只读的会话得 read-only；同一个 commandId 重发交回第一次的结果、不再写日志，换成另一条指令得 command-id-conflict", async () => {
        const fixture = openingFixture();
        const created = await createTestSession({profile: profileWith([fixture.extension]), store: {root}});
        await created.close();
        // 会话头里的 Profile 解析不到：以只读打开。
        await using readOnly = await createTestSession({profile: defineProfile({id: "lab.other", version: "1", name: "o", description: "o"}) as AnyProfile, store: {root}, open: created.id});
        expect((await readOnly.raw.snapshot()).readOnly).toEqual({code: "unknown-profile"});
        expect(await readOnly.raw.reload({commandId: id()})).toEqual({ok: false, code: "read-only"});
        expect(await readOnly.raw.clear({commandId: id()})).toEqual({ok: false, code: "read-only"});

        const {session, fixture: replayed} = await withOpening();
        await using _session = session;
        const command = {commandId: id()};
        const first = await session.raw.clear(command);
        if (!first.ok) throw new Error(first.code);
        const before = await head(session);
        const loads = replayed.loads;
        expect(await session.raw.clear(command)).toEqual({...first, replayed: true});
        expect(await session.raw.reload(command)).toEqual({ok: false, code: "command-id-conflict"});
        expect(await head(session)).toBe(before);
        expect(replayed.loads).toBe(loads);
    });
});

describe("日志与重放（输出 134）", () => {
    test("输出 134：重开与 fork 之后算出的请求与写下时相同，load 没有再被调用", async () => {
        const {session, fixture} = await withOpening({store: {root}});
        await using _session = session;
        session.model.script("答一");
        await session.say("第一问");
        fixture.text = "开场二";
        await session.raw.reload({commandId: id()});
        const request = await nextRequest(session);
        expect(openingOf(request)).toBe("开场二");
        fixture.text = "开场三";
        const loads = fixture.loads;
        await session.reopen();
        expect(await nextRequest(session)).toEqual(request);
        const forked = await session.raw.fork({commandId: id()});
        if (!forked.ok) throw new Error(forked.code);
        await using fork = await createTestSession({profile: profileWith([fixture.extension]), store: {root}, open: forked.value.sessionId});
        expect(await nextRequest(fork)).toEqual(request);
        expect(fixture.loads).toBe(loads);
    });

    test("输出 134、132：回退到清空之前再发，请求回到清空前的样子", async () => {
        const {session, fixture} = await withOpening();
        await using _session = session;
        session.model.script("答一", "答二", "答新", "重问的答");
        await session.say("第一问");
        await session.say("第二问");
        const request = await nextRequest(session);
        fixture.text = "开场二";
        await session.raw.clear({commandId: id()});
        expect((await session.say("新的话")).requests[0]!.outline()).toEqual(["system: fixed:profile", "user: slot:opening@lab.opening", "user: event:input"]);
        const target = (await session.raw.rewindTargets()).find((item) => item.kind === "after-turn" && item.inputText === "第二问")!;
        expect(await session.raw.rewind({commandId: id(), to: target.id})).toMatchObject({ok: true});
        expect(await nextRequest(session)).toEqual(request);
        const report = await session.say("重问");
        expect(openingOf(report.requests[0]!.raw)).toBe("开场一");
        expect(report.requests[0]!.outline().filter((line) => line === "user: event:input")).toHaveLength(3);
    });

    test("输出 134：load 抛错时 clear、reload 照样成功，写 extensionFailed，开场仍是上一份", async () => {
        const {session, fixture} = await withOpening();
        await using _session = session;
        session.model.script("答一", "答二");
        await session.say("第一问");
        fixture.fail = true;
        const before = await head(session);
        expect(await session.raw.reload({commandId: id()})).toMatchObject({ok: true, value: {}});
        expect(await session.raw.clear({commandId: id()})).toMatchObject({ok: true, value: {}});
        const written = await since(session, before);
        expect(types(written)).toEqual(["reloaded", "commandAccepted", "extensionFailed", "contextCleared", "commandAccepted", "extensionFailed"]);
        expect(written[2]!.data).toEqual({extension: "lab.opening", entry: "on", code: "threw", dropped: {events: 0, sets: 0}});
        const report = await session.say("新的话");
        expect(openingOf(report.requests[0]!.raw)).toBe("开场一");
    });

    test("输出 134：load 超时时 clear 照样成功，写 extensionFailed{timeout}，开场仍是上一份", async () => {
        const clock = createTestClock();
        const {session, fixture} = await withOpening({clock});
        await using _session = session;
        session.model.script("答一", "答二");
        await session.say("第一问");
        fixture.text = "开场二";
        fixture.stuck = true;
        fixture.entered = gate();
        const pending = session.raw.clear({commandId: id()});
        await fixture.entered.promise;
        await clock.advance(HANDLER_TIMEOUT_MS);
        expect(await pending).toMatchObject({ok: true, value: {}});
        expect((await session.eventsOf("extensionFailed")).map((event) => event.data)).toEqual([{extension: "lab.opening", entry: "on", code: "timeout", dropped: {events: 0, sets: 0}}]);
        fixture.stuck = false;
        const report = await session.say("新的话");
        expect(openingOf(report.requests[0]!.raw)).toBe("开场一");
    });
});

describe("时序", () => {
    test("时序：reload 与它引出的重取在单写者队列的同一项里写完；重取期间到达的 send 等这一项做完，它开的运行第一次请求用新开场", async () => {
        const {session, fixture} = await withOpening();
        await using _session = session;
        session.model.script("答一", "答二");
        await session.say("第一问");
        const release = gate();
        fixture.text = "开场二";
        fixture.hold = release.promise;
        fixture.entered = gate();
        const before = await head(session);
        const reloading = session.raw.reload({commandId: id()});
        await fixture.entered.promise;
        const sending = session.raw.send({commandId: id(), input: {text: "第二问"}});
        // 让 send 先排进队列，再放行 load。
        await new Promise<void>((resolve) => setImmediate(resolve));
        release.open();
        expect(await reloading).toMatchObject({ok: true});
        const sent = await sending;
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await session.raw.waitRun(sent.value.runId);
        const written = types(await since(session, before));
        expect(written.slice(0, 3)).toEqual(["reloaded", "commandAccepted", "lab.opening/stateSet"]);
        expect(written.indexOf("inputQueued")).toBeGreaterThan(2);
        expect(openingOf(session.model.requests.at(-1)!)).toBe("开场二");
    });
});

describe("验收 23", () => {
    test("验收 23：两轮后改 load 再 reload、不变时请求相同、重开与 fork 不调 load、clear 只留系统提示词开场与新话并再提醒、回退回到清空前、运行中与暂停时得 running、load 抛错时 clear 照样成功", async () => {
        const told = reminder({id: "lab.told", every: 1_000, text: ({first}) => (first ? "第一次提醒" : "又提醒")});
        const blocking = blockingTool();
        const held = heldCompaction();
        const {session, fixture} = await withOpening({store: {root}, extra: [told], tools: [blocking.tool, {id: "lab.read", execute: () => "读到了"}], compactionOrder: ["held"], compaction: {methods: {held: held.method}}});
        await using _session = session;
        session.model.script("答一", "答二");
        await session.say("第一问");
        await session.say("第二问");

        // 改 load 的返回后 reload：开场是新值、两轮历史还在。
        fixture.text = "开场二";
        await session.raw.reload({commandId: id()});
        const reloaded = await nextRequest(session);
        expect(openingOf(reloaded)).toBe("开场二");
        expect(reloaded.messages.flatMap((message) => message.content).filter((block) => block.origin.kind === "event" && block.origin.type === "input")).toHaveLength(2);
        // 返回不变时请求逐块相同。
        await session.raw.reload({commandId: id()});
        expect(await nextRequest(session)).toEqual(reloaded);
        // 重开、fork 之后算出的请求相同，load 没有再被调用。
        const loads = fixture.loads;
        await session.reopen();
        expect(await nextRequest(session)).toEqual(reloaded);
        const forked = await session.raw.fork({commandId: id()});
        if (!forked.ok) throw new Error(forked.code);
        {
            await using fork = await createTestSession({profile: profileWith([fixture.extension, told]), store: {root}, open: forked.value.sessionId, tools: [blocking.tool, {id: "lab.read", execute: () => "读到了"}]});
            expect(await nextRequest(fork)).toEqual(reloaded);
        }
        expect(fixture.loads).toBe(loads);

        // clear：只有系统提示词、重取的开场与新的话，reminder 又提醒一次。
        fixture.text = "开场三";
        await session.raw.clear({commandId: id()});
        session.model.script("答新");
        const cleared = await session.say("新的话");
        expect(cleared.requests[0]!.outline()).toEqual(["system: fixed:profile", "user: slot:opening@lab.opening", "user: event:lab.told/reminder | event:input"]);
        expect(openingOf(cleared.requests[0]!.raw)).toBe("开场三");
        // 回退到清空之前再发：请求回到清空前的样子。
        const target = (await session.raw.rewindTargets()).find((item) => item.kind === "after-turn" && item.inputText === "第二问")!;
        await session.raw.rewind({commandId: id(), to: target.id});
        expect(openingOf(await nextRequest(session))).toBe("开场一");
        session.model.script("重问的答");
        const back = await session.say("重问");
        expect(back.requests[0]!.outline().filter((line) => line.endsWith("event:input"))).toHaveLength(3);

        // 运行中、只压缩的运行中、叶子上有暂停的运行：两者都得 running、日志不变。
        const expectRunning = async (runId: string) => {
            const before = await head(session);
            expect(await session.raw.reload({commandId: id()})).toEqual({ok: false, code: "running", detail: {runId}});
            expect(await session.raw.clear({commandId: id()})).toEqual({ok: false, code: "running", detail: {runId}});
            expect(await head(session)).toBe(before);
        };
        session.model.script({tools: [{tool: blocking.tool.id}]}, "完成");
        const sent = await session.raw.send({commandId: id(), input: {text: "跑一会"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await blocking.started;
        await expectRunning(sent.value.runId);
        blocking.release();
        await session.raw.waitRun(sent.value.runId);
        const compacting = await session.raw.compact({commandId: id()});
        if (!compacting.ok || compacting.value.runId === undefined) throw new Error("compact did not start");
        await held.entered;
        await expectRunning(compacting.value.runId);
        held.release();
        await session.raw.waitRun(compacting.value.runId);
        session.model.script({tools: [{tool: "lab.read"}]}, "读完");
        await session.say("读一下");
        const pausedRunId = ((await session.eventsOf("runStarted")).at(-1)!.data as {runId: string}).runId;
        const step = (await session.raw.rewindTargets()).filter((item) => item.kind === "after-step").at(-1)!;
        await session.raw.rewind({commandId: id(), to: step.id});
        await expectRunning(pausedRunId);
        session.model.script("重读完");
        const resumed = await session.raw.start({commandId: id()});
        if (!resumed.ok) throw new Error(resumed.code);
        await session.raw.waitRun(resumed.value.runId);

        // load 抛错时 clear 照样成功，开场是上一份。
        const previous = openingOf(await nextRequest(session));
        fixture.fail = true;
        expect(await session.raw.clear({commandId: id()})).toMatchObject({ok: true});
        expect(openingOf(await nextRequest(session))).toBe(previous);
    });
});
