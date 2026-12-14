/**
 * 运行控制：缓冲区、设置、标题与归档、恢复（t20 第 6 片）。测试名里的编号是 docs/specs/harness/runtime.md 的
 * 输出条目与验收场景，“session 场景”指 docs/specs/harness/session.md。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {Type} from "typebox";
import type {AnyProfile, LogEvent, LogStore} from "../api/index.js";
import {defineExtension, ext} from "../extension/define.js";
import {defineProfile} from "../extension/profile.js";
import {createJsonlStore} from "../log/jsonl-store.js";
import {nodeFiles} from "../log/files.js";
import {createTestClock} from "../testing/clock.js";
import {createTestModel} from "../testing/model.js";
import {createTestSession, type TestSession, type TestTool} from "../testing/test-session.js";

let root = "";
beforeAll(async () => {
    root = await createTestTmpRoot("nb-harness", "kernel-control");
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

function gate<T = void>() {
    let open!: (value: T) => void;
    const promise = new Promise<T>((resolve) => {
        open = resolve;
    });
    return {promise, open};
}

const types = (events: readonly LogEvent[]) => events.map((event) => event.type);
const dataOf = <T = Record<string, unknown>>(events: readonly LogEvent[], type: string) => events.filter((event) => event.type === type).map((event) => event.data as T);
let commands = 0;
const id = () => `c-${(commands += 1)}`;

/** 一个停住的工具：测试在它执行期间发指令。 */
function blockingTool(toolId = "lab.block") {
    const started = gate();
    const release = gate();
    const tool: TestTool = {id: toolId, execute: async () => {
        started.open();
        await release.promise;
        return "放行了";
    }};
    return {tool, started: started.promise, release: () => release.open()};
}

async function sendRaw(session: TestSession, text: string): Promise<string> {
    const sent = await session.raw.send({commandId: id(), input: {text}});
    if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
    return sent.value.runId;
}

describe("steer 与 followup", () => {
    test("输出 28：运行中入队的 steer 在下一个边界全部取走、进当前这一轮", async () => {
        const block = blockingTool();
        await using session = await createTestSession({tools: [block.tool]});
        session.model.script({tools: [{tool: "lab.block"}]}, "收到插话");
        const runId = await sendRaw(session, "问");
        await block.started;
        await session.raw.enqueue({commandId: id(), input: {text: "插话一"}, mode: "steer"});
        await session.raw.enqueue({commandId: id(), input: {text: "插话二"}, mode: "steer"});
        block.release();
        await session.raw.waitRun(runId);
        const events = await session.events();
        const steers = events.filter((event) => event.type === "steer");
        expect(steers.map((event) => (event.data as {text: string}).text)).toEqual(["插话一", "插话二"]);
        expect(new Set(steers.map((event) => event.seq - steers[0]!.seq))).toEqual(new Set([0, 2]));
        expect(session.requests[1]!.outline().at(-1)).toBe("user: event:steer | event:steer");
        expect((await session.raw.snapshot()).buffer).toEqual([]);
        expect(dataOf(events, "turnStarted")).toHaveLength(1);
    });

    test("输出 28：最终回复时还有没取走的 steer，这一轮接着请求", async () => {
        const holding = gate();
        const replying = gate();
        let calls = 0;
        const hold = defineExtension({id: "lab.hold", intercept: {model: async (request, next) => {
            calls += 1;
            if (calls === 1) {
                replying.open();
                await holding.promise;
            }
            return next(request);
        }}});
        await using session = await createTestSession({extensions: [hold]});
        session.model.script("第一版", "按插话改过");
        const runId = await sendRaw(session, "问");
        await replying.promise;
        await session.raw.enqueue({commandId: id(), input: {text: "等一下"}, mode: "steer"});
        holding.open();
        const result = await session.raw.waitRun(runId);
        expect(result.text).toBe("按插话改过");
        const events = await session.events();
        expect(types(events).filter((type) => ["assistant", "steer", "turnEnded"].includes(type))).toEqual(["assistant", "steer", "assistant", "turnEnded"]);
    });

    test("输出 28：最终回复时扩展要 continue、缓冲区又有 steer，两者都进下一次请求", async () => {
        const holding = gate();
        const replying = gate();
        let calls = 0;
        const hold = defineExtension({id: "lab.hold", intercept: {model: async (request, next) => {
            calls += 1;
            if (calls === 1) {
                replying.open();
                await holding.promise;
            }
            return next(request);
        }}});
        let asked = false;
        const nudger = defineExtension({id: "lab.nudge", on: {assistant: (_event, ctx) => {
            if (!asked) asked = ctx.continue("再补一句");
        }}});
        await using session = await createTestSession({extensions: [hold, nudger]});
        session.model.script("第一版", "补过的");
        const runId = await sendRaw(session, "问");
        await replying.promise;
        await session.raw.enqueue({commandId: id(), input: {text: "插话"}, mode: "steer"});
        holding.open();
        await session.raw.waitRun(runId);
        expect(session.requests[1]!.outline().at(-1)).toBe("user: event:continued | event:steer");
    });

    test("输出 30、104：轮以 error 结束时不取 followup，排着的话转成留着（原因是出错）", async () => {
        const block = blockingTool();
        await using session = await createTestSession({tools: [block.tool]});
        session.model.script({tools: [{tool: "lab.block"}]}, {fail: "network"});
        const runId = await sendRaw(session, "问");
        await block.started;
        await session.raw.enqueue({commandId: id(), input: {text: "排着的"}, mode: "followup"});
        block.release();
        expect((await session.raw.waitRun(runId)).reason).toBe("error");
        expect((await session.raw.snapshot()).buffer.map((item) => [item.input.text, item.state, item.cause])).toEqual([["排着的", "held", {end: "error"}]]);
    });
});

describe("改与删", () => {
    test("输出 29、33：改与删只对缓冲区里的；已取走的得 input-consumed，没有的得 input-not-found；按 commandId 幂等", async () => {
        const reject = defineExtension({id: "lab.reject", intercept: {input: async (input, next) => (input.text.includes("禁词") ? {reject: {code: "banned"}} : next(input))}});
        await using session = await createTestSession({extensions: [reject]});
        // 会话身份在空闲时排的话留着（输出 3），改与删按它自己的身份做；用户改不了别人排的（输出 108）。
        const parent = session.raw.as({kind: "session", id: "parent"});
        const first = await parent.enqueue({commandId: id(), input: {text: "第一条"}, mode: "followup"});
        const second = await parent.enqueue({commandId: id(), input: {text: "第二条"}, mode: "followup"});
        if (!first.ok || !second.ok) throw new Error("enqueue failed");
        const edit = {commandId: id(), inputId: first.value.inputId, input: {text: "第一条（改）"}};
        expect(await session.raw.edit({...edit, commandId: id()})).toEqual({ok: false, code: "not-allowed"});
        expect(await parent.edit(edit)).toMatchObject({ok: true, replayed: false});
        expect(await parent.edit(edit)).toMatchObject({ok: true, replayed: true});
        expect(await parent.edit({commandId: id(), inputId: first.value.inputId, input: {text: "有禁词"}})).toMatchObject({ok: false, code: "input-rejected", detail: {code: "banned", by: "lab.reject"}});
        expect(await parent.remove({commandId: id(), inputId: second.value.inputId})).toMatchObject({ok: true});
        expect(await parent.remove({commandId: id(), inputId: second.value.inputId})).toEqual({ok: false, code: "input-consumed"});
        expect(await parent.edit({commandId: id(), inputId: "nope", input: {text: "x"}})).toEqual({ok: false, code: "input-not-found"});
        const snapshot = await session.raw.snapshot();
        expect(snapshot.buffer.map((item) => [item.input.text, item.edits])).toEqual([["第一条（改）", 1]]);
        expect(dataOf(await session.raw.log({afterSeq: 0}).then((page) => page.events), "inputRemoved")).toEqual([{id: second.value.inputId, reason: "cancelled", by: {kind: "session", id: "parent"}}]);
    });
});

describe("中止", () => {
    test("输出 30：中止了运行时缺省清空缓冲区，keepQueue 保留；没有运行时不动", async () => {
        for (const keepQueue of [false, true]) {
            const block = blockingTool();
            await using session = await createTestSession({tools: [block.tool]});
            session.model.script({tools: [{tool: "lab.block"}]});
            const runId = await sendRaw(session, "问");
            await block.started;
            await session.raw.enqueue({commandId: id(), input: {text: "排着的"}, mode: "followup"});
            const aborting = session.raw.abort({commandId: id(), keepQueue});
            block.release();
            expect(await aborting).toMatchObject({ok: true, value: {aborted: true}});
            expect((await session.raw.waitRun(runId)).reason).toBe("aborted");
            const snapshot = await session.raw.snapshot();
            expect(snapshot.buffer.map((item) => item.input.text)).toEqual(keepQueue ? ["排着的"] : []);
            if (!keepQueue) expect(dataOf(await session.events().then(() => session.raw.log({afterSeq: 0})).then((page) => page.events), "inputRemoved")).toEqual([{id: expect.any(String), reason: "aborted"}]);
            expect(await session.raw.abort({commandId: id()})).toMatchObject({ok: true, value: {aborted: false}});
            expect((await session.raw.snapshot()).buffer).toHaveLength(keepQueue ? 1 : 0);
        }
    });

    test("输出 30、session 输出 17：同一个 commandId 重发中止（中止进行中、运行收口后、重开之后）交回第一次的结果", async () => {
        const block = blockingTool();
        await using session = await createTestSession({tools: [block.tool]});
        session.model.script({tools: [{tool: "lab.block"}]});
        const runId = await sendRaw(session, "问");
        await block.started;
        const command = {commandId: id()};
        const first = session.raw.abort(command);
        const during = session.raw.abort(command);
        block.release();
        expect(await first).toMatchObject({ok: true, value: {aborted: true}, replayed: false});
        expect(await during).toMatchObject({ok: true, value: {aborted: true}, replayed: true});
        await session.raw.waitRun(runId);
        expect(await session.raw.abort(command)).toMatchObject({ok: true, value: {aborted: true}, replayed: true});
        await session.reopen();
        expect(await session.raw.abort(command)).toMatchObject({ok: true, value: {aborted: true}, replayed: true});
        expect(await session.raw.abort({commandId: id()})).toMatchObject({ok: true, value: {aborted: false}});
    });

    test("输出 30、33：中止受理后收口批写失败，这次 abort 交回 log-broken，不说已中止", async () => {
        const block = blockingTool();
        let failed = false;
        // 只让带这次中止受理记录的那一批（收口批）写失败。
        const wrapStore = (store: LogStore): LogStore => ({...store, append: async (handle, events) => {
            if (!failed && events.some((event) => event.type === "commandAccepted" && (event.data as {name: string}).name === "abort")) {
                failed = true;
                return {ok: false, code: "storage-failed", detail: {message: "injected settle-batch failure"}};
            }
            return store.append(handle, events);
        }});
        await using session = await createTestSession({tools: [block.tool], wrapStore});
        session.model.script({tools: [{tool: "lab.block"}]});
        const runId = await sendRaw(session, "问");
        await block.started;
        const commandId = id();
        const aborting = session.raw.abort({commandId});
        block.release();
        const result = await aborting;
        expect(failed).toBe(true);
        expect((await session.raw.waitRun(runId)).error).toMatchObject({code: "log-broken"});
        expect(result).toEqual({ok: false, code: "log-broken"});
        // 这次停止已经结束、日志里没有它的受理记录：同键再发（参数同不同都一样）按句柄现在的状态得 log-broken，不算同键冲突。
        expect(await session.raw.abort({commandId, keepQueue: true})).toEqual({ok: false, code: "log-broken"});
        expect(await session.raw.abort({commandId})).toEqual({ok: false, code: "log-broken"});
    });

    test("输出 30、33：收口批写下、扩展对 runEnded 的反应批写失败：abort 交回 {aborted: true}，同键重发交回同一个 seq；会话已坏", async () => {
        const block = blockingTool();
        const reactor = defineExtension({id: "lab.react", events: {seen: ext()}, on: {runEnded: (_event, ctx) => ctx.emit("seen")}});
        let failed = false;
        const wrapStore = (store: LogStore): LogStore => ({...store, append: async (handle, events) => {
            if (!failed && events.some((event) => event.type === "lab.react/seen")) {
                failed = true;
                return {ok: false, code: "storage-failed", detail: {message: "injected reaction failure"}};
            }
            return store.append(handle, events);
        }});
        await using session = await createTestSession({tools: [block.tool], extensions: [reactor], wrapStore});
        session.model.script({tools: [{tool: "lab.block"}]});
        const runId = await sendRaw(session, "问");
        await block.started;
        const command = {commandId: id()};
        const aborting = session.raw.abort(command);
        block.release();
        const result = await aborting;
        expect(failed).toBe(true);
        await session.raw.waitRun(runId);
        // 中止的受理记录在收口批里、已经写下：回执与重发、重开时读到的一致，不因之后的反应批写失败改成 log-broken。
        const accepted = (await session.raw.log({afterSeq: 0})).events.filter((event) => event.type === "commandAccepted" && (event.data as {commandId: string}).commandId === command.commandId);
        expect(accepted).toHaveLength(1);
        expect(result).toEqual({ok: true, value: {aborted: true}, seq: accepted[0]!.seq, replayed: false});
        expect(await session.raw.abort(command)).toEqual({ok: true, value: {aborted: true}, seq: accepted[0]!.seq, replayed: true});
        expect((await session.raw.snapshot()).status.state).toBe("broken");
    });

    test("输出 30、session 输出 17：在中止触发的 aborting 状态帧里用同一个 commandId 重发，只受理一次、交回同一个结果", async () => {
        const block = blockingTool();
        await using session = await createTestSession({tools: [block.tool]});
        session.model.script({tools: [{tool: "lab.block"}]});
        const runId = await sendRaw(session, "问");
        await block.started;
        const command = {commandId: id()};
        let reentered: ReturnType<typeof session.raw.abort> | null = null;
        let tried = false;
        session.raw.subscribe((frame) => {
            if (frame.type !== "status" || frame.status.state !== "aborting" || tried) return;
            // 先记下已重发：重发本身可能再触发一次 aborting 帧，不能在它返回之后才记。
            tried = true;
            reentered = session.raw.abort(command);
        });
        const first = session.raw.abort(command);
        block.release();
        const firstResult = await first;
        expect(reentered).not.toBeNull();
        const reenteredResult = await reentered!;
        await session.raw.waitRun(runId);
        const accepted = dataOf<{commandId: string}>((await session.raw.log({afterSeq: 0})).events, "commandAccepted").filter((data) => data.commandId === command.commandId);
        expect(accepted).toHaveLength(1);
        expect(firstResult).toMatchObject({ok: true, value: {aborted: true}, replayed: false});
        expect(reenteredResult).toMatchObject({ok: true, value: {aborted: true}, replayed: true});
    });

    test("输出 30：在 aborting 状态帧里用新的 commandId 再停，不再推第二条 aborting 帧；两次都受理、都写进收口批", async () => {
        const block = blockingTool();
        await using session = await createTestSession({tools: [block.tool]});
        session.model.script({tools: [{tool: "lab.block"}]});
        const runId = await sendRaw(session, "问");
        await block.started;
        // 订阅者不设防：每条 aborting 帧都再停一次。上限只为让回归时用例失败而不是栈溢出。
        let frames = 0;
        const again: ReturnType<typeof session.raw.abort>[] = [];
        session.raw.subscribe((frame) => {
            if (frame.type !== "status" || frame.status.state !== "aborting") return;
            frames += 1;
            if (frames < 5) again.push(session.raw.abort({commandId: id()}));
        });
        const first = session.raw.abort({commandId: id()});
        block.release();
        expect(await first).toMatchObject({ok: true, value: {aborted: true}});
        expect(await Promise.all(again)).toMatchObject([{ok: true, value: {aborted: true}}]);
        await session.raw.waitRun(runId);
        expect(frames).toBe(1);
        const accepted = dataOf<{name: string}>((await session.raw.log({afterSeq: 0})).events, "commandAccepted").filter((data) => data.name === "abort");
        expect(accepted).toHaveLength(2);
    });

    test("输出 30、session 输出 17：中止进行中用同一个 commandId、不同参数再发，得 command-id-conflict，不当成重发", async () => {
        const block = blockingTool();
        await using session = await createTestSession({tools: [block.tool]});
        session.model.script({tools: [{tool: "lab.block"}]});
        const runId = await sendRaw(session, "问");
        await block.started;
        const commandId = id();
        const first = session.raw.abort({commandId});
        const conflicting = session.raw.abort({commandId, keepQueue: true});
        block.release();
        expect(await conflicting).toEqual({ok: false, code: "command-id-conflict"});
        expect(await first).toMatchObject({ok: true, value: {aborted: true}, replayed: false});
        await session.raw.waitRun(runId);
        const accepted = dataOf<{commandId: string}>((await session.raw.log({afterSeq: 0})).events, "commandAccepted").filter((data) => data.commandId === commandId);
        expect(accepted).toHaveLength(1);
    });

    test("状态与转换：中止时循环正在边界等旧工具释放，释放完晚到的阶段不把 aborting 改回 running，状态帧只有 aborting 与 idle", async () => {
        let withTool = true;
        const disposing = gate();
        const disposeHeld = gate();
        const extra: TestTool = {id: "lab.extra", execute: () => "工具结果", dispose: async () => {
            disposing.open();
            await disposeHeld.promise;
        }};
        await using session = await createTestSession({tools: () => (withTool ? [extra] : [])});
        session.model.script({tools: [{tool: "lab.extra"}]}, "答");
        await session.say("第一问");
        // 第二次运行的边界上工具集变了：先释放旧工具实现，停在 dispose 里。
        withTool = false;
        const runId = await sendRaw(session, "第二问");
        await disposing.promise;
        const frames: string[] = [];
        session.raw.subscribe((frame) => {
            if (frame.type === "status") frames.push(frame.status.state === "running" ? `running:${frame.status.phase}` : frame.status.state);
        });
        const stopping = session.raw.abort({commandId: id()});
        disposeHeld.open();
        expect(await stopping).toMatchObject({ok: true, value: {aborted: true}});
        expect((await session.raw.waitRun(runId)).reason).toBe("aborted");
        expect(frames).toEqual(["aborting", "idle"]);
    });

    test("session 输出 17：中止与别的指令用同一个 commandId：谁后到谁得 command-id-conflict，日志里这个键只有一条受理记录", async () => {
        const acceptedFor = async (session: TestSession, commandId: string) => dataOf<{commandId: string; name: string}>((await session.raw.log({afterSeq: 0})).events, "commandAccepted").filter((data) => data.commandId === commandId).map((data) => data.name);

        // 中止在途（受理记录要到收口批才写），别的指令用同一个键。
        {
            const block = blockingTool();
            await using session = await createTestSession({tools: [block.tool]});
            session.model.script({tools: [{tool: "lab.block"}]});
            const runId = await sendRaw(session, "问");
            await block.started;
            const commandId = id();
            const stopping = session.raw.abort({commandId});
            const titled = await session.raw.setTitle({commandId, title: "标题"});
            block.release();
            expect(titled).toEqual({ok: false, code: "command-id-conflict"});
            expect(await stopping).toMatchObject({ok: true, value: {aborted: true}, replayed: false});
            await session.raw.waitRun(runId);
            expect(await acceptedFor(session, commandId)).toEqual(["abort"]);
        }

        // 别的指令正在写受理批（存储还没交回），中止用同一个键；随后收口批写失败也不能把那条指令的受理记录当成自己的。
        {
            const block = blockingTool();
            const appending = gate();
            const releaseAppend = gate();
            let commandId = "";
            const wrapStore = (store: LogStore): LogStore => ({...store, append: async (handle, events) => {
                if (events.some((event) => event.type === "commandAccepted" && (event.data as {commandId: string; name: string}).commandId === commandId && (event.data as {name: string}).name === "setTitle")) {
                    appending.open();
                    await releaseAppend.promise;
                }
                if (events.some((event) => event.type === "runEnded")) return {ok: false, code: "storage-failed", detail: {message: "injected settle-batch failure"}};
                return store.append(handle, events);
            }});
            await using session = await createTestSession({tools: [block.tool], wrapStore});
            session.model.script({tools: [{tool: "lab.block"}]});
            const runId = await sendRaw(session, "问");
            await block.started;
            commandId = id();
            const titling = session.raw.setTitle({commandId, title: "标题"});
            await appending.promise;
            const stopping = session.raw.abort({commandId});
            releaseAppend.open();
            block.release();
            expect(await titling).toMatchObject({ok: true, replayed: false});
            expect(await stopping).toEqual({ok: false, code: "command-id-conflict"});
            await session.raw.waitRun(runId);
            expect(await acceptedFor(session, commandId)).toEqual(["setTitle"]);
            expect(await session.raw.setTitle({commandId, title: "标题"})).toMatchObject({ok: true, replayed: true});
        }
    });

    test("输出 9：流式中被中止，端口交回的半截回复与用量记进 modelFailed", async () => {
        await using session = await createTestSession();
        session.model.script({text: "半句话", usage: {output: 3}, hold: true});
        const deltas: string[] = [];
        const streamed = gate();
        session.raw.subscribe((frame) => {
            if (frame.type !== "delta") return;
            deltas.push(frame.text);
            if (deltas.join("") === "半句话") streamed.open();
        });
        const runId = await sendRaw(session, "问");
        await streamed.promise;
        await session.raw.abort({commandId: id()});
        expect((await session.raw.waitRun(runId)).reason).toBe("aborted");
        const failed = dataOf(await session.events(), "modelFailed");
        expect(failed).toEqual([{request: 1, kind: "aborted", partial: [{kind: "text", text: "半句话"}], usage: expect.objectContaining({output: 3, complete: false})}]);
    });
});

describe("设置、标题与归档", () => {
    test("输出 31：整体校验，有一项不合法就都不改", async () => {
        const configured = defineExtension({id: "lab.configured", settings: Type.Object({label: Type.String({default: "缺省"})})});
        await using session = await createTestSession({extensions: [configured]});
        expect(await session.raw.changeSettings({commandId: id(), patch: {"lab.nope": {x: 1}}})).toEqual({ok: false, code: "unknown-extension"});
        expect(await session.raw.changeSettings({commandId: id(), patch: {core: {readOnly: true}, "lab.configured": {colour: "红"}}})).toEqual({ok: false, code: "unknown-key", detail: {extension: "lab.configured", key: "colour"}});
        expect(await session.raw.changeSettings({commandId: id(), patch: {core: {approvalMode: "sometimes"}}})).toMatchObject({ok: false, code: "invalid-value", detail: {extension: "core", key: "approvalMode"}});
        expect((await session.raw.snapshot()).settings.readOnly).toBe(false);
        expect(await session.raw.changeSettings({commandId: id(), patch: {"lab.configured": {label: "缺省"}}})).toMatchObject({ok: true, value: {changed: []}});
        expect(await session.raw.changeSettings({commandId: id(), patch: {core: {readOnly: false}, "lab.configured": {label: "新标签"}}})).toMatchObject({ok: true, value: {changed: ["lab.configured"], scheduled: "now"}});
    });

    test("输出 31、18：只读模式下写与执行类工具被拒绝，等级函数出错按 exec 算；settingsChanged 只派发给设置所属的扩展", async () => {
        const seen: string[] = [];
        const listener = (name: string) => defineExtension({id: name, settings: Type.Object({level: Type.Number({default: 0})}), on: {settingsChanged: () => {
            seen.push(name);
        }}});
        const tools: TestTool[] = [
            {id: "lab.read", effect: "read", execute: () => "读到了"},
            {id: "lab.write", effect: "write", execute: () => "写了"},
            {id: "lab.shell", effect: () => {
                throw new Error("算不出等级");
            }, execute: () => "执行了"},
        ];
        await using session = await createTestSession({tools, extensions: [listener("lab.one"), listener("lab.two")]});
        await session.raw.changeSettings({commandId: id(), patch: {core: {readOnly: true}, "lab.one": {level: 2}}});
        expect(seen).toEqual(["lab.one"]);
        session.model.script({tools: [{tool: "lab.read"}, {tool: "lab.write"}, {tool: "lab.shell"}]}, "完成");
        const {events} = await session.say("问");
        expect(dataOf(events, "toolResult").map((data) => [data.tool, data.status, data.code ?? null, data.by ?? null])).toEqual([
            ["lab.read", "ok", null, null],
            ["lab.write", "denied", "read-only", "core"],
            ["lab.shell", "denied", "read-only", "core"],
        ]);
    });

    test("输出 31：运行中受理的设置立刻写下，下一次请求前生效", async () => {
        const block = blockingTool();
        const labelled = defineExtension({id: "lab.label", settings: Type.Object({label: Type.String({default: "旧"})}), contribute: {label: {volatile: true, value: ({settings}) => settings.label}}});
        await using session = await createTestSession({tools: [block.tool], extensions: [labelled]});
        session.model.script({tools: [{tool: "lab.block"}]}, "完成");
        const runId = await sendRaw(session, "问");
        await block.started;
        expect(await session.raw.changeSettings({commandId: id(), patch: {"lab.label": {label: "新"}}})).toMatchObject({ok: true, value: {scheduled: "next-boundary"}});
        block.release();
        await session.raw.waitRun(runId);
        const labels = session.requests.map((request) => request.raw.messages.at(-1)!.content.map((block) => (block as {text?: string}).text).join(""));
        expect(labels).toEqual(["旧", "新"]);
    });

    test("输出 32、33：标题与归档进快照；空标题被拒；重发只生效一次", async () => {
        await using session = await createTestSession();
        expect(await session.raw.setTitle({commandId: id(), title: "   "})).toEqual({ok: false, code: "empty-title"});
        const titled = {commandId: id(), title: " 雨夜 "};
        expect(await session.raw.setTitle(titled)).toMatchObject({ok: true, replayed: false});
        expect(await session.raw.setTitle(titled)).toMatchObject({ok: true, replayed: true});
        await session.raw.archive({commandId: id(), archived: true});
        const snapshot = await session.raw.snapshot();
        expect([snapshot.title, snapshot.archived]).toEqual(["雨夜", true]);
        const {events} = await session.raw.log({afterSeq: 0});
        expect(dataOf(events, "titleChanged")).toEqual([{title: "雨夜", by: "user"}]);
    });

    test("输出 72、73：自动的标题与说明进快照；空的被拒；重发只生效一次", async () => {
        await using session = await createTestSession();
        expect((await session.raw.snapshot()).description).toBeNull();
        expect(await session.raw.setGeneratedMeta({commandId: id(), title: "  ", description: " "})).toEqual({ok: false, code: "empty-meta"});
        const generated = {commandId: id(), title: " 雨夜 ", description: " 主角回到药铺 "};
        expect(await session.raw.setGeneratedMeta(generated)).toMatchObject({ok: true, value: {titleApplied: true}, replayed: false});
        expect(await session.raw.setGeneratedMeta(generated)).toMatchObject({ok: true, value: {titleApplied: true}, replayed: true});
        const snapshot = await session.raw.snapshot();
        expect([snapshot.title, snapshot.description]).toEqual(["雨夜", "主角回到药铺"]);
        const {events} = await session.raw.log({afterSeq: 0});
        expect(dataOf(events, "titleChanged")).toEqual([{title: "雨夜", by: "auto"}]);
        expect(dataOf(events, "descriptionChanged")).toEqual([{description: "主角回到药铺"}]);
    });

    test("输出 72：自动标题可以替换自动标题；用户改过之后不改标题，说明照写，重开之后也是", async () => {
        await using session = await createTestSession();
        await session.raw.setGeneratedMeta({commandId: id(), title: "兜底"});
        expect(await session.raw.setGeneratedMeta({commandId: id(), title: "生成的"})).toMatchObject({value: {titleApplied: true}});
        expect((await session.raw.snapshot()).title).toBe("生成的");
        await session.raw.setTitle({commandId: id(), title: "我的书"});
        await session.reopen();
        expect(await session.raw.setGeneratedMeta({commandId: id(), title: "又生成的", description: "新的说明"})).toMatchObject({ok: true, value: {titleApplied: false}});
        const snapshot = await session.raw.snapshot();
        expect([snapshot.title, snapshot.description]).toEqual(["我的书", "新的说明"]);
        expect(dataOf((await session.raw.log({afterSeq: 0})).events, "titleChanged").at(-1)).toEqual({title: "我的书", by: "user"});
    });
});

describe("收口", () => {
    test("输出 7：收口批写下之后反应才出错（宿主的服务已撤回）：只有一条 runEnded", async () => {
        let revoked = false;
        const model = createTestModel();
        const watcher = defineExtension({id: "lab.watcher", on: {
            assistant: () => {
                revoked = true;
            },
            turnEnded: () => undefined,
        }});
        await using session = await createTestSession({extensions: [watcher], models: {resolve: (query) => {
            if (revoked) throw new Error("the models service was revoked");
            return model.port.resolve(query);
        }}});
        model.script("答");
        const sent = await session.raw.send({commandId: id(), input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
        const result = await session.raw.waitRun(sent.value.runId);
        expect(result.reason).toBe("completed");
        revoked = false;
        expect(dataOf(await session.events(), "runEnded")).toEqual([{runId: sent.value.runId, reason: "completed"}]);
    });

    test("输出 75：响应收尾事件时宿主的模型端口已撤回：运行照常收口，写诊断，关闭放掉日志与锁", async () => {
        let revoked = false;
        const model = createTestModel();
        const seen: string[] = [];
        const watcher = defineExtension({id: "lab.closing", on: {
            assistant: () => {
                revoked = true;
            },
            turnEnded: () => {
                seen.push("turnEnded");
            },
        }});
        await using session = await createTestSession({store: {root}, extensions: [watcher], models: {resolve: (query) => {
            if (revoked) throw new Error("the service was revoked");
            return model.port.resolve(query);
        }}});
        model.script("答");
        const sent = await session.raw.send({commandId: id(), input: {text: "问"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
        expect((await session.raw.waitRun(sent.value.runId)).reason).toBe("completed");
        await session.raw.setTitle({commandId: id(), title: "排在收尾的反应后面"});
        expect(seen).toEqual(["turnEnded"]);
        expect((await session.raw.diagnostics()).map((item) => item.code)).toContain("model-resolve-threw");
        revoked = false;
        await session.reopen();
        expect((await session.raw.snapshot()).title).toBe("排在收尾的反应后面");
    });
});

describe("崩溃与恢复", () => {
    const fixture = join(import.meta.dir, "../../../tests/kernel/fixtures/crash-session.ts");

    /** 每种崩溃一个子目录：子进程里的会话 id 都从 test-1 起。 */
    async function crash(mode: "in-tool" | "after-accept" | "compacting" | "retry-wait" | "waiting-approval", dirName: string = mode): Promise<{store: {root: string}; open: string}> {
        const dir = join(root, dirName);
        const child = Bun.spawn(["bun", fixture, dir, mode], {stdout: "pipe", stderr: "inherit"});
        try {
            const reader = child.stdout.getReader();
            let text = "";
            while (!text.includes("\n")) {
                const {value, done} = await reader.read();
                if (done) throw new Error(`the child exited before announcing: ${text}`);
                text += new TextDecoder().decode(value);
            }
            const [what, sessionId] = text.trim().split(" ");
            expect(what).toBe(mode === "in-tool" ? "started" : mode === "compacting" ? "compacting" : mode === "retry-wait" ? "retrying" : mode === "waiting-approval" ? "waiting" : "accepted");
            return {store: {root: dir}, open: sessionId!};
        } finally {
            child.kill(9);
            await child.exited;
        }
    }

    test("场景 5、输出 34、session 场景 4：工具执行中被 kill -9，重开后结算调用与运行，缓冲区还在", async () => {
        await using session = await createTestSession(await crash("in-tool"));
        const events = await session.events();
        expect(dataOf(events, "toolResult").map((data) => [data.tool, data.status, data.code, data.by ?? null])).toEqual([
            ["lab.block", "unknown", "interrupted", null],
            ["lab.never", "denied", "interrupted-before-approval", "core"],
        ]);
        expect(types(events).slice(-4)).toEqual(["toolResult", "toolResult", "turnEnded", "runEnded"]);
        expect(dataOf(events, "runEnded").at(-1)).toMatchObject({reason: "interrupted"});
        // 恢复批把就绪的话转成留着（输出 34、104）。
        expect((await session.raw.snapshot()).buffer.map((item) => [item.input.text, item.state, item.cause])).toEqual([["排着的", "held", {end: "interrupted"}]]);
        session.model.script("接着来");
        const resumed = await session.raw.start({commandId: id()});
        if (!resumed.ok) throw new Error(resumed.code);
        expect((await session.raw.waitRun(resumed.value.runId)).text).toBe("接着来");
    });

    // 前提：nb-agent-ui 的转录器算续跑的运行间空档时，取“时间戳严格早于 `runEnded` 的最后一个路径事件”当被打断那次运行的结束时刻
    // （agent/conversation.md 验收 26）。这条依赖恢复批整批用重开那一刻的时间戳；内核改了这个行为时这里先红。
    test("恢复批的事件时间戳都是重开那一刻，崩溃前的事件更早（转录器算运行间空档的前提）", async () => {
        const crashed = await crash("in-tool", "recovery-timestamps");
        const clock = createTestClock();
        const crashedAt = clock.now();
        await clock.advance(600_000);
        await using session = await createTestSession({...crashed, clock});
        const events = (await session.raw.path()).map((event) => ({type: event.type as string, at: event.at}));
        const ended = events.findIndex((event) => event.type === "runEnded");
        expect(ended).toBeGreaterThan(0);
        const recovery = events.slice(events.findLastIndex((event) => event.type === "toolStarted") + 1);
        expect(recovery.map((event) => event.type)).toEqual(["toolResult", "toolResult", "turnEnded", "runEnded"]);
        expect(recovery.map((event) => event.at - crashedAt)).toEqual([600_000, 600_000, 600_000, 600_000]);
        expect(events.slice(0, events.findLastIndex((event) => event.type === "toolStarted") + 1).every((event) => event.at === crashedAt)).toBe(true);
    });

    test("场景 5：受理批写下、循环开始前被杀，重开后运行 interrupted，重发同一个 commandId 得第一次的值", async () => {
        await using session = await createTestSession(await crash("after-accept"));
        const events = await session.events();
        expect(types(events).slice(-1)).toEqual(["runEnded"]);
        expect(dataOf(events, "runEnded").at(-1)).toMatchObject({reason: "interrupted"});
        const accepted = dataOf<{commandId: string; value: {runId: string}}>(await session.raw.log({afterSeq: 0}).then((page) => page.events), "commandAccepted").find((data) => data.commandId === "first")!;
        const again = await session.raw.send({commandId: "first", input: {text: "问"}});
        expect(again).toMatchObject({ok: true, replayed: true, value: accepted.value});
    });

    test("输出 62：等重发时被 kill -9，重开后运行 interrupted，那次失败只有一条，也不接着重发", async () => {
        await using session = await createTestSession(await crash("retry-wait"));
        const events = await session.events();
        expect(dataOf(events, "modelFailed")).toHaveLength(1);
        expect(dataOf(events, "modelFailed")[0]).toMatchObject({kind: "network", retry: {attempt: 1}});
        expect(dataOf(events, "runEnded").at(-1)).toMatchObject({reason: "interrupted"});
        expect(session.model.requests).toHaveLength(0);
    });

    test("输出 34：压缩方法的模型请求发出后被 kill -9，重开后这次请求结算为 interrupted，只压缩的运行收口", async () => {
        await using session = await createTestSession(await crash("compacting"));
        const events = await session.events();
        const compactionRequest = dataOf<{request: number; purpose: string}>(events, "modelStarted").find((data) => data.purpose === "compaction")!;
        expect(dataOf(events, "modelFailed")).toContainEqual({request: compactionRequest.request, kind: "interrupted"});
        expect(dataOf(events, "runEnded").at(-1)).toMatchObject({reason: "interrupted"});
        expect(types(events)).not.toContain("compaction");
    });

    /** 重开时只认得这个 Profile：子进程建会话用的缺省 Profile 解析不到，会话以只读打开（session.md 输出 15 的只读分支）。 */
    const elsewhere = defineProfile({id: "lab.elsewhere", version: "1", name: "别处", description: "重开时唯一认得的 Profile"}) as AnyProfile;
    const headOf = async (dir: string, sessionId: string): Promise<LogEvent[]> => {
        const store = createJsonlStore({root: dir});
        const opened = await store.open(sessionId);
        if (!opened.ok) throw new Error(opened.code);
        await store.close(opened.value);
        return [...opened.value.events];
    };

    test("session.md 输出 15：等审批时被 kill -9、Profile 不在了，只读打开也收口：审批 interrupted、工具 denied、运行 interrupted，就绪的话转成留着，门关上，异步提问还在；再开不重复写；换回 Profile 后发话开新运行", async () => {
        const crashed = await crash("waiting-approval", "readonly-waiting");
        const runId = (dataOf<{runId: string}>(await headOf(crashed.store.root, crashed.open), "runStarted")[0]!).runId;
        {
            await using session = await createTestSession({...crashed, profile: elsewhere});
            const snapshot = await session.raw.snapshot();
            expect(snapshot.readOnly).toEqual({code: "unknown-profile"});
            const events = await session.events();
            expect(dataOf(events, "interactionResolved")).toEqual([expect.objectContaining({decision: "interrupted", code: "interrupted-before-approval"})]);
            expect(dataOf(events, "toolResult").map((data) => [data.tool, data.status, data.code ?? null])).toEqual([["lab.asker", "ok", null], ["lab.gated", "denied", "interrupted-before-approval"]]);
            expect(dataOf(events, "runEnded").at(-1)).toMatchObject({runId, reason: "interrupted"});
            expect(snapshot.buffer.map((item) => [item.input.text, item.state])).toEqual([["排着的", "held"]]);
            expect(snapshot.wakeGate).toMatchObject({open: false});
            const asked = dataOf<{id: string; async?: boolean}>(events, "interactionRequested").find((data) => data.async === true)!;
            expect(dataOf<{id: string}>(events, "interactionResolved").map((data) => data.id)).not.toContain(asked.id);
        }
        const afterFirst = (await headOf(crashed.store.root, crashed.open)).length;
        {
            await using again = await createTestSession({...crashed, profile: elsewhere});
            expect((await again.raw.log({afterSeq: 0})).events.length).toBe(afterFirst);
        }
        await using restored = await createTestSession(crashed);
        restored.model.script("好");
        const sent = await restored.raw.send({commandId: id(), input: {text: "回来了"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        expect(sent.value.runId).not.toBe(runId);
        await restored.raw.waitRun(sent.value.runId);
        expect(types(await restored.events())).not.toContain("runResumed");
    });

    test("session.md 输出 15：只读打开时，工具执行中与压缩请求在途被杀的也收口（已开始的 unknown、没开始的 denied、在途的模型请求 interrupted）", async () => {
        {
            await using session = await createTestSession({...(await crash("in-tool", "readonly-in-tool")), profile: elsewhere});
            const events = await session.events();
            expect(dataOf(events, "toolResult").map((data) => [data.tool, data.status, data.code])).toEqual([["lab.block", "unknown", "interrupted"], ["lab.never", "denied", "interrupted-before-approval"]]);
            expect(dataOf(events, "runEnded").at(-1)).toMatchObject({reason: "interrupted"});
        }
        await using compacted = await createTestSession({...(await crash("compacting", "readonly-compacting")), profile: elsewhere});
        const events = await compacted.events();
        const request = dataOf<{request: number; purpose: string}>(events, "modelStarted").find((data) => data.purpose === "compaction")!;
        expect(dataOf(events, "modelFailed")).toContainEqual({request: request.request, kind: "interrupted"});
        expect(dataOf(events, "runEnded").at(-1)).toMatchObject({reason: "interrupted"});
    });

    test("反例：回退到运行中途造的真暂停，只读打开时不写恢复批", async () => {
        const dir = join(root, "readonly-paused");
        let sessionId = "";
        {
            await using session = await createTestSession({store: {root: dir}, tools: [{id: "lab.read", execute: () => "读到了"}]});
            sessionId = session.id;
            session.model.script("答一", {tools: [{tool: "lab.read"}]}, "答二");
            await session.say("第一问");
            await session.say("第二问");
            const lastStep = (await session.raw.rewindTargets()).filter((target) => target.kind === "after-step").at(-1)!;
            await session.raw.rewind({commandId: id(), to: lastStep.id});
        }
        const before = (await headOf(dir, sessionId)).length;
        {
            await using session = await createTestSession({store: {root: dir}, open: sessionId, profile: elsewhere});
            expect((await session.raw.snapshot()).readOnly).toEqual({code: "unknown-profile"});
        }
        expect((await headOf(dir, sessionId)).length).toBe(before);
    });

    test("只读打开时恢复批写失败：log-broken、放锁；写之前失败的下次补写，写完整后同步报错的下次以文件为准、不再写", async () => {
        for (const point of ["write", "sync"] as const) {
            const crashed = await crash("in-tool", `readonly-fault-${point}`);
            const dir = crashed.store.root;
            const before = (await headOf(dir, crashed.open)).length;
            let armed = true;
            const files = {...nodeFiles, async openAppend(path: string) {
                const file = await nodeFiles.openAppend(path);
                return {...file, async write(bytes: Uint8Array, position: number) {
                    if (armed && point === "write" && new TextDecoder().decode(bytes).includes('"type":"runEnded"')) {
                        armed = false;
                        throw Object.assign(new Error("injected write fault"), {code: "ENOSPC"});
                    }
                    await file.write(bytes, position);
                }, async sync() {
                    await file.sync();
                    if (armed && point === "sync") {
                        armed = false;
                        throw Object.assign(new Error("injected sync fault"), {code: "EIO"});
                    }
                }};
            }};
            await expect(createTestSession({...crashed, profile: elsewhere, wrapStore: () => createJsonlStore({root: dir, files})})).rejects.toThrow("log-broken");
            // 两次打开之间看文件：写之前失败的没有新批；写完整的已经有整个恢复批。
            const between = await headOf(dir, crashed.open);
            const recovered = between.filter((event) => event.type === "runEnded");
            if (point === "write") expect(between.length).toBe(before);
            else expect(recovered.at(-1)?.data).toMatchObject({reason: "interrupted"});
            // 放了锁：同一进程能再开；第二次打开时写之前失败的补写，同步报错的不再写、保留原批。
            await using reopened = await createTestSession({...crashed, profile: elsewhere});
            const after = (await reopened.raw.log({afterSeq: 0})).events;
            expect(after.filter((event) => event.type === "runEnded" && (event.data as {reason: string}).reason === "interrupted")).toHaveLength(1);
            if (point === "sync") expect(after.map((event) => [event.id, event.seq])).toEqual(between.map((event) => [event.id, event.seq]));
            else expect(after.length).toBeGreaterThan(before);
        }
    });
});
