/**
 * 适配器对新内核的契约（docs/specs/agent/conversation.md 输出 5、15–18）：真内核、真日志，只替模型输出。
 * 一个适配器跟着帧走，另一个从快照与路径重建，两者的消息要一样：断线重连、刷新之后看到的和一直开着的相同。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";

import {closeSession, conv, defineExtension, defineProfile, ext} from "@notnotype/nb-harness/kernel";
import type {AnyProfile, ApproveHook, CompactionMethodImpl, Frame, SessionApi, ToolContext} from "@notnotype/nb-harness/kernel/contracts";
import {noContinueCodes} from "@notnotype/nb-harness/kernel/codes";
import {loopGuard} from "@notnotype/nb-harness/kit/guards";
import {blockingTool, createTestClock, createTestSession} from "@notnotype/nb-harness/kernel/testing";
import type {TestClock, TestSession, TestTool} from "@notnotype/nb-harness/kernel/testing";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {builtinToolRenderers} from "./builtin-tools";
import {buildTurns, splitIntoTurnGroups} from "./conversation-turns";
import {createAgentViewRegistry} from "./registry";
import {CAUSE_NAMES, causeName} from "./cause";
import {NO_CONTINUE_CODES} from "./continue-codes";
import {createKernelTranscript, NOTICE_SUMMARY_CHARS} from "./kernel-transcript";
import type {KernelTranscript, KernelTranscriptOptions} from "./kernel-transcript";
import type {AssistantMessageView, MessageView, ResumeState} from "./types";
import {agentRef} from "./text";

let commands = 0;
const id = () => `kt-${String((commands += 1))}`;

/** 宿主打开会话的算法（输出 5）：先订阅并缓存，取快照，取路径，再处理缓存。 */
async function follow(session: SessionApi, options: Omit<KernelTranscriptOptions, "toolName"> = {}): Promise<{transcript: KernelTranscript; frames: Frame[]; stop(): void}> {
    const transcript = createKernelTranscript({toolName: (tool) => tool.slice(tool.lastIndexOf(".") + 1), ...options});
    const frames: Frame[] = [];
    let buffered: Frame[] | null = [];
    const take = (frame: Frame) => {
        frames.push(frame);
        if (frame.type === "log") {
            if (transcript.applyEvent(frame.event) === "leaf-changed") void rebuild();
        } else transcript.applyFrame(frame);
    };
    const rebuild = async () => {
        transcript.applyPath(await session.path());
    };
    const stop = session.subscribe((frame) => {
        if (buffered !== null) buffered.push(frame);
        else take(frame);
    });
    const snapshot = await session.snapshot();
    transcript.applySnapshot(snapshot);
    transcript.applyPath(await session.path());
    const early = buffered;
    buffered = null;
    for (const frame of early) if (frame.type !== "status") take(frame);
    return {transcript, frames, stop};
}

async function rebuilt(session: SessionApi, options: Omit<KernelTranscriptOptions, "toolName"> = {}): Promise<KernelTranscript> {
    const transcript = createKernelTranscript({toolName: (tool) => tool.slice(tool.lastIndexOf(".") + 1), ...options});
    transcript.applySnapshot(await session.snapshot());
    transcript.applyPath(await session.path());
    return transcript;
}

const assistants = (messages: readonly MessageView[]) => messages.filter((message): message is AssistantMessageView => message.kind === "assistant");

/** 一直跟着的和重建的一样；用量和快照一样；日志里每种事件都认得。重建用跟着时的同一份选项。 */
async function expectConsistent(session: TestSession, followed: KernelTranscript, options: Omit<KernelTranscriptOptions, "toolName"> = {}): Promise<void> {
    const fresh = await rebuilt(session.raw, options);
    expect(followed.messages()).toEqual(fresh.messages());
    expect(followed.usage()).toEqual(fresh.usage());
    expect(followed.pending()).toEqual(fresh.pending());
    expect(followed.queue()).toEqual(fresh.queue());
    expect(followed.continuable()).toBe(fresh.continuable());
    expect(followed.runSpans()).toEqual(fresh.runSpans());
    expect(followed.problems()).toEqual([]);
    expect(fresh.problems()).toEqual([]);
}

async function send(session: TestSession, text: string): Promise<string> {
    const sent = await session.raw.send({commandId: id(), input: {text}});
    if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
    return sent.value.runId;
}

function waitingFor(session: TestSession, count: number): Promise<readonly {id: string}[]> {
    return new Promise((resolve) => {
        const check = (status: {state: string; pending?: {id: string}[]}) => {
            if (status.state === "waiting" && status.pending!.length === count) {
                stop();
                resolve(status.pending!);
            }
        };
        const stop = session.raw.subscribe((frame) => {
            if (frame.type === "status") check(frame.status);
        });
        void session.raw.snapshot().then((snapshot) => check(snapshot.status));
    });
}

const askForWrites: ApproveHook = async (_call, info) => (info.effect === "read" ? {verdict: "allow", by: "rule"} : {verdict: "ask"});

describe("一轮对话", () => {
    test("用户的话、回复、用量；增量画正在生成的那条，事件到了换掉", async () => {
        await using session = await createTestSession();
        const {transcript, stop} = await follow(session.raw);
        session.model.script({text: "回复全文", thinking: "想了想", usage: {input: 100, output: 20, cacheRead: 30, cacheWrite: 5, cost: 2}});
        await session.say("你好");
        stop();
        const messages = transcript.messages();
        expect(messages.map((message) => message.kind)).toEqual(["user", "assistant"]);
        expect(messages[0]).toMatchObject({intent: "normal", blocks: [{kind: "text", text: "你好"}]});
        expect(messages[1]).toMatchObject({status: "done", text: "回复全文", thinking: "想了想", usage: {input: 100, output: 20, cacheRead: 30, cacheWrite: 5, cost: 2}});
        expect(transcript.usage()).toMatchObject({cost: 2, input: 100, output: 20, cacheRead: 30, cacheWrite: 5, context: 135});
        await expectConsistent(session, transcript);
    });

    test("setModel 只换解析到的模型：正在生成的那条与运行状态不动", () => {
        const transcript = createKernelTranscript();
        transcript.applyFrame({type: "status", status: {state: "running", runId: "r", turnId: "t", phase: "streaming", request: 1}, afterSeq: 1});
        transcript.applyFrame({type: "delta", request: 1, purpose: "turn", n: 1, part: "text", text: "你"});
        transcript.setModel({ok: false, code: "role-unbound"});
        expect(transcript.meta().model).toEqual({ok: false, code: "role-unbound"});
        expect(transcript.run()).toMatchObject({status: "running", phase: "streaming"});
        expect(transcript.messages()).toMatchObject([{kind: "assistant", status: "streaming", text: "你"}]);
    });

    test("运行中只有增量时，消息里有一条 streaming 的；状态是运行中", () => {
        const transcript = createKernelTranscript();
        transcript.applyFrame({type: "status", status: {state: "running", runId: "r", turnId: "t", phase: "streaming", request: 1}, afterSeq: 1});
        transcript.applyFrame({type: "delta", request: 1, purpose: "turn", n: 1, part: "text", text: "你"});
        transcript.applyFrame({type: "delta", request: 1, purpose: "turn", n: 2, part: "text", text: "好"});
        expect(transcript.run()).toMatchObject({status: "running", phase: "streaming"});
        expect(transcript.messages()).toMatchObject([{kind: "assistant", status: "streaming", text: "你好"}]);
        // 重连：合并器重新编号，手里的半截接不上，清空重来。
        transcript.applyFrame({type: "delta", request: 1, purpose: "turn", n: 1, part: "text", text: "接着"});
        expect(transcript.messages()).toMatchObject([{text: "接着"}]);
        // 丢了帧：不再画，等 assistant 事件。
        transcript.applyFrame({type: "delta", request: 1, purpose: "turn", n: 5, part: "text", text: "后面"});
        expect(transcript.messages()).toEqual([]);
    });

    test("路径重建不碰乐观消息：结果未知的消息重连之后还能重发", () => {
        const transcript = createKernelTranscript();
        const history = [{id: "a", type: "input", at: 1, data: {text: "早先的", queued: "q"}}];
        transcript.applyPath(history);
        transcript.addOptimistic({id: "o", commandId: "x", text: "没确认的", timestamp: 2});
        transcript.markOptimisticUnknown("o");
        transcript.applyPath(history);
        expect(transcript.messages().map((message) => [message.id, (message as {delivery?: string}).delivery])).toEqual([["a", undefined], ["o", "unknown"]]);
    });

    test("路径重建时路径上已经有这条话：按受理它的 commandId 清掉对应的乐观消息，不多出一份；别的乐观消息不动", () => {
        const transcript = createKernelTranscript();
        transcript.addOptimistic({id: "o-x", commandId: "x", text: "合并的", timestamp: 2});
        transcript.addOptimistic({id: "o-z", commandId: "z", text: "还没到的", timestamp: 4});
        transcript.applyPath([
            {id: "a", type: "input", at: 1, data: {text: "别的", queued: "q1", commandId: "y"}},
            {id: "b", type: "input", at: 3, data: {text: "合并的", queued: "q2", commandId: "x"}},
        ]);
        expect(transcript.messages().map((message) => message.id)).toEqual(["a", "b", "o-z"]);
    });

    test("回复已经写下了，晚到的增量不再画一条“正在生成”", () => {
        const transcript = createKernelTranscript();
        transcript.applyPath([{id: "a", type: "assistant", at: 1, data: {request: 7, content: [{kind: "text", text: "回复"}], toolCalls: []}}]);
        transcript.applyFrame({type: "delta", request: 7, purpose: "turn", n: 1, part: "text", text: "回复"});
        expect(transcript.messages().map((message) => (message as {status?: string}).status)).toEqual(["done"]);
        transcript.applyFrame({type: "delta", request: 8, purpose: "turn", n: 1, part: "text", text: "下一条"});
        expect(transcript.messages().map((message) => (message as {status?: string}).status)).toEqual(["done", "streaming"]);
    });

    test("别的用途的增量不是回复", () => {
        const transcript = createKernelTranscript();
        transcript.applyFrame({type: "delta", request: 1, purpose: "compaction", n: 1, part: "text", text: "摘要"});
        expect(transcript.messages()).toEqual([]);
    });

    test("工具参数流式：第一块带工具名，抽路径与字数", () => {
        const transcript = createKernelTranscript({toolName: (tool) => tool.slice(tool.lastIndexOf(".") + 1)});
        transcript.applyFrame({type: "delta", request: 1, purpose: "turn", n: 1, part: "toolArgs", callId: "c1", tool: "nbook.agent.write", text: '{"path":"project://正文/一.md","con'});
        transcript.applyFrame({type: "delta", request: 1, purpose: "turn", n: 2, part: "toolArgs", callId: "c1", text: 'tent":"很长的正文'});
        const [message] = assistants(transcript.messages());
        expect(message!.toolCalls).toEqual([{id: "c1", name: "write", toolId: "nbook.agent.write", status: "streaming", args: {path: "project://正文/一.md", partialChars: 44}}]);
    });

    test("工具参数流式：写完的 title 也抽出来（eval 的卡片在代码还在生成时就有标题），转义按 JSON 还原；还没写完的不抽", () => {
        const transcript = createKernelTranscript({toolName: (tool) => tool.slice(tool.lastIndexOf(".") + 1)});
        transcript.applyFrame({type: "delta", request: 1, purpose: "turn", n: 1, part: "toolArgs", callId: "c1", tool: "nbook.agent.eval", text: '{"title":"统计\\"雨夜\\"出现几次","code":"const n = 1'});
        expect(assistants(transcript.messages())[0]!.toolCalls[0]!.args).toMatchObject({title: '统计"雨夜"出现几次'});
        const other = createKernelTranscript();
        other.applyFrame({type: "delta", request: 1, purpose: "turn", n: 1, part: "toolArgs", callId: "c1", tool: "nbook.agent.eval", text: '{"title":"统计'});
        expect(assistants(other.messages())[0]!.toolCalls[0]!.args).toEqual({partialChars: 12});
    });

    test("乐观消息：显示在最后；内核按受理它的 commandId 确认；被拒撤掉；结果未知标出来", async () => {
        await using session = await createTestSession();
        const {transcript, stop} = await follow(session.raw);
        transcript.addOptimistic({id: "o1", commandId: "x1", text: "我发的", timestamp: 1});
        expect(transcript.messages()).toMatchObject([{id: "o1", delivery: "pending"}]);
        transcript.markOptimisticUnknown("o1");
        expect(transcript.messages()).toMatchObject([{id: "o1", delivery: "unknown"}]);
        transcript.removeOptimistic("o1");
        expect(transcript.messages()).toEqual([]);
        transcript.addOptimistic({id: "o2", commandId: "x2", text: "我发的", timestamp: 1});
        transcript.addOptimistic({id: "o3", commandId: "x3", text: "另一条", timestamp: 2});
        session.model.script("好");
        const sent = await session.raw.send({commandId: "x2", input: {text: "拦截改写过的文字"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send failed");
        await session.raw.waitRun(sent.value.runId);
        // 确认的是 x2 那条，不是最早的那条以外的：x3 还在。
        expect(transcript.messages().filter((message) => message.kind === "user").map((message) => message.id).at(-1)).toBe("o3");
        transcript.removeOptimistic("o3");
        stop();
        expect(transcript.messages().map((message) => message.kind)).toEqual(["user", "assistant"]);
        expect(transcript.messages()[0]).not.toHaveProperty("delivery");
    });
});

describe("工具", () => {
    test("调用状态、实际执行的参数与结果；tool 帧在结果写下之前就标完成", async () => {
        const rewrite = defineExtension({id: "lab.rewrite", intercept: {tool: async (call, next) => next({...call, args: {path: "改过的"}})}});
        let midway: ReturnType<KernelTranscript["messages"]> = [];
        let transcriptRef: KernelTranscript | null = null;
        await using session = await createTestSession({extensions: [rewrite], tools: [
            {id: "lab.first", execute: () => "第一个好了"},
            {id: "lab.second", execute: () => {
                midway = transcriptRef!.messages();
                return "第二个好了";
            }},
        ]});
        const {transcript, stop} = await follow(session.raw);
        transcriptRef = transcript;
        session.model.script({tools: [{tool: "lab.first", args: {path: "原来的"}}, {tool: "lab.second"}]}, "完");
        await session.say("跑");
        stop();
        expect(assistants(midway)[0]!.toolCalls.map((call) => call.status)).toEqual(["success", "running"]);
        const [call] = assistants(transcript.messages())[0]!.toolCalls;
        expect(call).toMatchObject({name: "first", toolId: "lab.first", status: "success", args: {path: "改过的"}, result: {text: "第一个好了"}});
        // 宿主跨回复认调用用的身份：就是 toolStarted 记的那个（harness/runtime.md 输出 87）。
        const started = (await session.eventsOf("toolStarted")).map((event) => (event.data as {invocation: string}).invocation);
        expect(assistants(transcript.messages())[0]!.toolCalls.map((item) => item.invocation)).toEqual(started);
        await expectConsistent(session, transcript);
    });

    test("并发的工具：各记各的", async () => {
        const shared = {concurrency: "shared" as const};
        await using session = await createTestSession({tools: [{id: "lab.a", ...shared, execute: () => "甲"}, {id: "lab.b", ...shared, execute: () => ({text: "炸了", status: "error" as const, code: "lab-boom"})}]});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({tools: [{tool: "lab.a"}, {tool: "lab.b"}]}, "完");
        await session.say("跑");
        stop();
        expect(assistants(transcript.messages())[0]!.toolCalls.map((call) => [call.name, call.status, call.error ?? null])).toEqual([["a", "success", null], ["b", "error", "炸了"]]);
        await expectConsistent(session, transcript);
    });

    test("失败的调用带失败码与宿主按码写的一句；宿主不认识的码只有码；不给选项时没有那一句", async () => {
        await using session = await createTestSession({tools: [
            {id: "lab.a", execute: () => ({text: "炸了", status: "error" as const, code: "lab-boom"})},
            {id: "lab.b", execute: () => ({text: "别的", status: "error" as const, code: "lab-other"})},
            {id: "lab.c", execute: () => "好了"},
        ]});
        const {transcript, stop} = await follow(session.raw, {toolFailureTextOf: ({tool, code}) => (code === "lab-boom" ? `${tool} 没做成` : undefined)});
        session.model.script({tools: [{tool: "lab.a"}, {tool: "lab.b"}, {tool: "lab.c"}]}, "完");
        await session.say("跑");
        stop();
        const calls = assistants(transcript.messages())[0]!.toolCalls;
        expect(calls.map((call) => [call.code, call.failure, call.error])).toEqual([["lab-boom", "lab.a 没做成", "炸了"], ["lab-other", undefined, "别的"], [undefined, undefined, undefined]]);
        const plain = assistants((await rebuilt(session.raw)).messages())[0]!.toolCalls;
        expect(plain.map((call) => [call.code, call.failure])).toEqual([["lab-boom", undefined], ["lab-other", undefined], [undefined, undefined]]);
    });

    test("结果上没有码时取 details.code，details 一并交给宿主；旧日志两处都没有就不带", () => {
        const at = (seq: number, type: string, data: unknown) => ({id: `e${String(seq)}`, seq, at: seq, scope: "path", kind: "ctrl", type, data});
        const asked: unknown[] = [];
        const transcript = createKernelTranscript({toolFailureTextOf: (failure) => {
            asked.push(failure);
            return "没做成";
        }});
        transcript.applyPath([
            at(1, "assistant", {content: [], toolCalls: [{id: "a", tool: "lab.a", args: {}}, {id: "old", tool: "lab.a", args: {}}]}),
            at(2, "toolStarted", {callId: "a", tool: "lab.a", args: {}, invocation: "i-a", approval: {by: "user"}}),
            at(3, "toolStarted", {callId: "old", tool: "lab.a", args: {}, invocation: "i-old", approval: {by: "user"}}),
            at(4, "toolResult", {callId: "a", tool: "lab.a", text: "原文", status: "error", details: {code: "gone", path: "a.md"}}),
            at(5, "toolResult", {callId: "old", tool: "lab.a", text: "旧的", status: "error"}),
        ]);
        const [call, old] = assistants(transcript.messages())[0]!.toolCalls;
        expect(call).toMatchObject({code: "gone", failure: "没做成", error: "原文"});
        expect(old).not.toHaveProperty("code");
        expect(old).not.toHaveProperty("failure");
        // 视图每次合成消息都可能再问一遍，问的内容始终是这一次。
        expect(new Set(asked.map((item) => JSON.stringify(item)))).toEqual(new Set([JSON.stringify({tool: "lab.a", code: "gone", status: "error", details: {code: "gone", path: "a.md"}})]));
    });

    test("宿主拿得到调用的状态：同一个码，没有执行与不知道有没有执行完分得开；嵌套调用同样带码与那一句", () => {
        const at = (seq: number, type: string, data: unknown) => ({id: `e${String(seq)}`, seq, at: seq, scope: "path", kind: "ctrl", type, data});
        const transcript = createKernelTranscript({toolFailureTextOf: ({code, status}) => `${status}:${code}`});
        const within = {tool: "lab.code", invocation: "i-code"};
        transcript.applyPath([
            at(1, "assistant", {content: [], toolCalls: ["stopped", "never", "code"].map((id) => ({id, tool: `lab.${id}`, args: {}}))}),
            at(2, "toolStarted", {callId: "stopped", tool: "lab.stopped", args: {}, invocation: "i-stopped", approval: {by: "user"}}),
            at(3, "toolStarted", {callId: "code", tool: "lab.code", args: {}, invocation: "i-code", approval: {by: "user"}}),
            at(4, "nestedToolStarted", {id: "n1", within, tool: "lab.write", args: {}, approval: {by: "rule"}}),
            at(5, "nestedToolResult", {id: "n1", within, tool: "lab.write", args: {}, status: "error", code: "conflict", preview: "改过了", size: 3}),
            at(6, "toolResult", {callId: "stopped", tool: "lab.stopped", text: "没收尾", status: "unknown", code: "aborted"}),
            at(7, "toolResult", {callId: "never", tool: "lab.never", text: "没开始", status: "denied", code: "aborted", by: "core"}),
            at(8, "toolResult", {callId: "code", tool: "lab.code", text: "好了", status: "ok"}),
        ]);
        const [stopped, never, code] = assistants(transcript.messages())[0]!.toolCalls;
        expect([stopped!.failure, never!.failure]).toEqual(["unknown:aborted", "denied:aborted"]);
        expect(code).not.toHaveProperty("failure");
        expect(code!.children![0]).toMatchObject({status: "error", code: "conflict", failure: "error:conflict", error: "改过了"});
    });

    test("参数不合规是 invalid；未知工具是 error", async () => {
        const strict = {id: "lab.strict", execute: () => "好"};
        await using session = await createTestSession({tools: [strict], approve: async () => ({verdict: "allow", by: "test"})});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({tools: [{tool: "lab.nothing"}]}, "完");
        await session.say("跑");
        stop();
        expect(assistants(transcript.messages())[0]!.toolCalls[0]).toMatchObject({status: "error"});
        await expectConsistent(session, transcript);
    });

    test("一批审批：都进 pending；拒绝的是 denied 且说明是你拒绝的；运行状态 waiting", async () => {
        const writer = (tool: string) => ({id: tool, effect: "write" as const, execute: () => `${tool} 写好了`});
        await using session = await createTestSession({approve: askForWrites, tools: [writer("lab.a"), writer("lab.b")]});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({tools: [{tool: "lab.a", args: {path: "一.md"}}, {tool: "lab.b"}]}, "完");
        const runId = await send(session, "写");
        const pending = await waitingFor(session, 2);
        expect(transcript.pending().map((item) => [item.kind, (item.request as {tool: string}).tool])).toEqual([["approval", "lab.a"], ["approval", "lab.b"]]);
        expect(transcript.run().status).toBe("waiting");
        expect((await rebuilt(session.raw)).pending()).toEqual(transcript.pending());
        await session.raw.resolve({commandId: id(), id: pending[0]!.id, decision: "allow"});
        await session.raw.resolve({commandId: id(), id: pending[1]!.id, decision: "deny", note: "不要"});
        await session.raw.waitRun(runId);
        stop();
        expect(transcript.pending()).toEqual([]);
        const calls = assistants(transcript.messages())[0]!.toolCalls;
        expect(calls.map((call) => call.status)).toEqual(["success", "denied"]);
        expect(calls[1]!.note).toMatchObject({key: "kernel.tool.deniedByUser"});
        await expectConsistent(session, transcript);
    });
});

describe("嵌套调用（docs/specs/ui/agent-conversation-view.md“有子调用的调用”，harness/runtime.md 输出 90–101）", () => {
    /** 外层工具：执行 `program`，经 `ctx.invoke` 调别的工具（同 eval 的代码）。 */
    let program: (ctx: ToolContext) => Promise<string> = async () => "";
    const code: TestTool = {id: "lab.code", invokes: true, execute: (_args, ctx) => program(ctx)};
    const reader = {id: "lab.read", concurrency: "shared" as const, effect: "read" as const, execute: (args: Readonly<Record<string, unknown>>) => (args.path === "长.md" ? "字".repeat(3000) : `读到 ${String(args.path)}`)};
    const writer = {id: "lab.write", effect: "write" as const, execute: (args: Readonly<Record<string, unknown>>) => `写好 ${String(args.path)}`};
    const childrenOf = (transcript: KernelTranscript) => assistants(transcript.messages())[0]!.toolCalls[0]!.children ?? [];

    test("子调用挂在外层调用下、按受理先后；等审批时先占位，事项带来源；批准后开始，结果只给预览；跟着的与重建的相同", async () => {
        program = async (ctx) => {
            await ctx.invoke!("lab.read", {path: "长.md"});
            await ctx.invoke!("lab.write", {path: "一.md", content: "字".repeat(1_000)});
            await ctx.invoke!("lab.write", {path: "二.md"});
            return "代码跑完了";
        };
        await using session = await createTestSession({approve: askForWrites, tools: [code, reader, writer]});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({tools: [{tool: "lab.code", args: {title: "批量写"}}]}, "完");
        const runId = await send(session, "写");

        const [first] = await waitingFor(session, 1);
        const parent = assistants(transcript.messages())[0]!.toolCalls[0]!;
        // 开始时刻取外层调用的 toolStarted 事件的时间，不是消息或回复的时间。
        const started = (await session.raw.path()).find((event) => event.type === "toolStarted") as {at: number} | undefined;
        expect(parent.startedAt).toBe(started!.at);
        // 读已经做完；写在等审批，占位用的是嵌套调用的 id，事项也指着它。
        expect(childrenOf(transcript).map((child) => [child.name, child.status, (child.args as {path: string}).path])).toEqual([["read", "success", "长.md"], ["write", "running", "一.md"]]);
        expect(transcript.pending()[0]).toMatchObject({kind: "approval", callId: childrenOf(transcript)[1]!.id, within: {tool: "lab.code", invocation: parent.invocation}});
        expect((await rebuilt(session.raw)).messages()).toEqual(transcript.messages());

        // 等审批的这段时间推进时钟：子调用的开始时刻是批准之后它真正开始执行的那一刻。
        session.clock.advance(5_000);
        await session.raw.resolve({commandId: id(), id: first!.id, decision: "allow"});
        const [second] = await waitingFor(session, 1);
        await session.raw.resolve({commandId: id(), id: second!.id, decision: "deny"});
        await session.raw.waitRun(runId);
        stop();

        const children = childrenOf(transcript);
        expect(children.map((child) => [child.name, child.status])).toEqual([["read", "success"], ["write", "success"], ["write", "denied"]]);
        // 3000 个汉字约 9 KB，日志里只有前 2 KB。
        expect(children[0]!.result!.truncated).toBe(true);
        expect(children[1]).toMatchObject({result: {text: "写好 一.md", truncated: false}});
        expect(children[1]!.startedAt).toBe(started!.at + 5_000);
        // 写的内容约 3 KB，内核写日志时截短了：标成只有预览，界面不按它算增删行数；短参数的不标。
        expect(children[1]!.argsPreview).toBe(true);
        expect(children[2]!.argsPreview).toBeUndefined();
        expect(children[2]!.note).toMatchObject({key: "kernel.tool.deniedByUser"});
        expect(new Set(children.map((child) => child.id)).size).toBe(3);
        await expectConsistent(session, transcript);
    });

    test("放行来源：宿主的 approvalTextOf 把 toolStarted 与 nestedToolStarted 的 approval 换成调用的 approvedBy；用户批准的只有 by；不给选项时没有（ui/agent-conversation-view.md 验收 46）", async () => {
        const deleter = {id: "lab.delete", effect: "write" as const, execute: () => "删了"};
        const own = {kind: "own"};
        // 删除要问；别的（含代码工具本身）都按“会话自己的目录”放行，带来源。
        const approve: ApproveHook = async (call) => (call.tool === "lab.delete" ? {verdict: "ask"} : {verdict: "allow", by: "mode:scratch", cause: own});
        const isOwn = (cause: unknown): boolean => typeof cause === "object" && cause !== null && (cause as {kind?: unknown}).kind === "own";
        const seen: unknown[] = [];
        const approvalTextOf: NonNullable<KernelTranscriptOptions["approvalTextOf"]> = (approval) => {
            seen.push(approval);
            if (approval.by === "user") return "放行：你批准的";
            return isOwn(approval.cause) ? "放行：会话自己的目录" : undefined;
        };
        program = async (ctx) => {
            await ctx.invoke!("lab.write", {path: "一.md"});
            return "代码跑完了";
        };
        await using session = await createTestSession({approve, tools: [code, writer, deleter]});
        const {transcript, stop} = await follow(session.raw, {approvalTextOf});
        session.model.script({tools: [{tool: "lab.write", args: {path: "a.md"}}, {tool: "lab.delete", args: {path: "b.md"}}, {tool: "lab.code"}]}, "完");
        const runId = await send(session, "写");
        const [asked] = await waitingFor(session, 1);
        await session.raw.resolve({commandId: id(), id: asked!.id, decision: "allow"});
        await session.raw.waitRun(runId);
        stop();

        const calls = assistants(transcript.messages())[0]!.toolCalls;
        const byName = (name: string) => calls.find((call) => call.name === name)!;
        expect(byName("write").approvedBy).toBe("放行：会话自己的目录");
        expect(byName("delete").approvedBy).toBe("放行：你批准的");
        expect(byName("code").approvedBy).toBe("放行：会话自己的目录");
        expect(byName("code").children?.map((child) => [child.name, child.approvedBy])).toEqual([["write", "放行：会话自己的目录"]]);
        // 适配器把日志里的样子原样交给宿主：用户批准的没有 cause。
        expect(seen).toContainEqual({by: "user"});
        expect(seen).toContainEqual({by: "mode:scratch", cause: own});
        // 不给 approvalTextOf：都没有这一行。
        const bare = await rebuilt(session.raw);
        expect(assistants(bare.messages())[0]!.toolCalls.map((call) => call.approvedBy)).toEqual([undefined, undefined, undefined]);
        await expectConsistent(session, transcript, {approvalTextOf});
    });

    test("旧日志的调用只有 by（没有 cause）：approvalTextOf 交回 undefined 时没有这一行；出错与结果没到的调用照样带", () => {
        const at = (seq: number, type: string, data: unknown) => ({id: `e${String(seq)}`, seq, at: seq, scope: "path", kind: "ctrl", type, data});
        const approvalTextOf = (approval: {by: string; cause?: unknown}) => (approval.cause === undefined ? undefined : "放行：只读");
        const transcript = createKernelTranscript({approvalTextOf});
        transcript.applyPath([
            at(1, "assistant", {content: [], toolCalls: [{id: "old", tool: "write", args: {}}, {id: "bad", tool: "read", args: {}}, {id: "slow", tool: "read", args: {}}]}),
            at(2, "toolStarted", {callId: "old", tool: "write", args: {}, invocation: "i-old", approval: {by: "mode:allow-writes"}}),
            at(3, "toolStarted", {callId: "bad", tool: "read", args: {}, invocation: "i-bad", approval: {by: "mode:read", cause: {kind: "read"}}}),
            at(4, "toolStarted", {callId: "slow", tool: "read", args: {}, invocation: "i-slow", approval: {by: "mode:read", cause: {kind: "read"}}}),
            at(5, "toolResult", {callId: "old", tool: "write", text: "好了", status: "ok"}),
            at(6, "toolResult", {callId: "bad", tool: "read", text: "读不了", status: "error"}),
        ]);
        const calls = assistants(transcript.messages())[0]!.toolCalls;
        expect(calls.map((call) => [call.id, call.status, call.approvedBy])).toEqual([["old", "success", undefined], ["bad", "error", "放行：只读"], ["slow", "running", "放行：只读"]]);
        expect(calls[0]).not.toHaveProperty("approvedBy");
        expect(transcript.problems()).toEqual([]);
    });

    test("外层调用失败：之前已经写成的子调用照样是成功", async () => {
        program = async (ctx) => {
            await ctx.invoke!("lab.write", {path: "一.md"});
            throw new Error("代码出错了");
        };
        await using session = await createTestSession({approve: async () => ({verdict: "allow", by: "test"}), tools: [code, writer]});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({tools: [{tool: "lab.code"}]}, "完");
        await session.say("写");
        stop();
        expect(assistants(transcript.messages())[0]!.toolCalls[0]!.status).toBe("error");
        expect(childrenOf(transcript).map((child) => child.status)).toEqual(["success"]);
        await expectConsistent(session, transcript);
    });

    test("外层调用有了结果、子调用还没有的（中途读起的日志）按不知道有没有执行完收口；之后到的结果照样换上", () => {
        const transcript = createKernelTranscript();
        const at = (seq: number, type: string, data: unknown) => ({id: `e${String(seq)}`, seq, at: seq, scope: "path", kind: "ctrl", type, data});
        const within = {tool: "lab.code", invocation: "inv-1"};
        transcript.applyPath([
            at(1, "assistant", {content: [], toolCalls: [{id: "c1", tool: "lab.code", args: {}}]}),
            at(2, "toolStarted", {callId: "c1", tool: "lab.code", args: {}, invocation: "inv-1"}),
            at(3, "nestedToolStarted", {id: "n1", within, tool: "lab.write", args: {path: "一.md"}, approval: {by: "rule"}}),
            at(4, "toolResult", {callId: "c1", tool: "lab.code", text: "停了", status: "error"}),
        ]);
        expect(childrenOf(transcript)[0]).toMatchObject({id: "n1", status: "unknown", note: {key: "kernel.tool.unknown"}, startedAt: 3});
        transcript.applyEvent(at(5, "nestedToolResult", {id: "n1", within, tool: "lab.write", args: {path: "一.md"}, status: "ok", preview: "写好 一.md", size: 13}));
        expect(childrenOf(transcript)[0]).toMatchObject({status: "success", result: {text: "写好 一.md", truncated: false}});
        expect(transcript.problems()).toEqual([]);
    });
});

describe("运行结束", () => {
    test("停止：不算中断；调用记 denied；回复标已停止", async () => {
        const writer = {id: "lab.a", effect: "write" as const, execute: () => "好"};
        await using session = await createTestSession({approve: askForWrites, tools: [writer]});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({text: "我要写了", tools: [{tool: "lab.a"}]});
        const runId = await send(session, "写");
        await waitingFor(session, 1);
        await session.raw.abort({commandId: id()});
        await session.raw.waitRun(runId);
        stop();
        expect(transcript.continuable()).toBeNull();
        const [message] = assistants(transcript.messages());
        expect(message).toMatchObject({status: "stopped"});
        expect(message!.toolCalls[0]).toMatchObject({status: "denied", note: {key: "kernel.tool.notStarted"}});
        await expectConsistent(session, transcript);
    });

    test("模型错误显示成人话；能重试的标出来", async () => {
        await using session = await createTestSession();
        const {transcript, stop} = await follow(session.raw);
        session.model.script({fail: "provider", partial: "半截", usage: {input: 7, output: 1, cost: 1}});
        await session.say("问");
        stop();
        const messages = transcript.messages();
        expect(messages.map((message) => message.kind)).toEqual(["user", "assistant", "error"]);
        expect(messages[1]).toMatchObject({status: "error", text: "半截"});
        // 失败的半截也能重新生成：对上那次请求，不是死入口。
        expect(transcript.anchorOf(messages[1]!.id)?.modelParent).not.toBeNull();
        expect(messages[2]).toMatchObject({retryable: true, message: {key: "harness.causeLine.provider"}});
        expect(transcript.usage()).toMatchObject({cost: 1, input: 7});
        await expectConsistent(session, transcript);
    });

    test("等重发：半截文字丢掉，只留重发成功的那条；用量都算", async () => {
        await using session = await createTestSession({retry: () => ({maxRetries: 2})});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({fail: "network", retryable: true, partial: "第一次的半截", usage: {input: 5, output: 1, cost: 1}}, {text: "重发成功", usage: {input: 6, output: 1, cost: 1}});
        const runId = await send(session, "问");
        await new Promise<void>((resolve) => {
            const check = (status: {state: string; retry?: unknown}) => {
                if (status.state !== "running" || status.retry === undefined) return;
                unsubscribe();
                resolve();
            };
            const unsubscribe = session.raw.subscribe((frame) => {
                if (frame.type === "status") check(frame.status);
            });
            void session.raw.snapshot().then((snapshot) => check(snapshot.status));
        });
        expect(transcript.run().retry).toMatchObject({attempt: 1});
        expect(assistants(transcript.messages())).toEqual([]);
        await session.clock.advance(60_000);
        await session.raw.waitRun(runId);
        stop();
        expect(assistants(transcript.messages()).map((message) => message.text)).toEqual(["重发成功"]);
        expect(transcript.usage()).toMatchObject({cost: 2, input: 11});
        await expectConsistent(session, transcript);
    });

    test("运行结束的码比类别优先", () => {
        const transcript = createKernelTranscript();
        for (const [code, key] of [["cost-limit", "kernel.error.costLimit"], ["tool-call-loop", "kernel.error.toolCallLoop"], ["empty-reply", "kernel.error.emptyReply"], ["thinking-loop", "kernel.error.thinkingLoop"], ["first-event-timeout", "kernel.error.firstEventTimeout"]] as const) {
            transcript.applyEvent({id: code, type: "runEnded", at: 1, data: {reason: "error", error: {kind: "local", code}}});
            expect(transcript.messages().at(-1)).toMatchObject({kind: "error", message: {key}});
        }
    });

    test("中断：路径上最后一次运行 interrupted 才算；新运行一开始就不算了", () => {
        const transcript = createKernelTranscript();
        transcript.applyPath([{id: "a", type: "runStarted", at: 1, data: {runId: "r"}}, {id: "b", type: "runEnded", at: 2, data: {runId: "r", reason: "interrupted"}}]);
        expect(transcript.continuable()).toBe("interrupted");
        transcript.applyEvent({id: "c", type: "runStarted", at: 3, data: {runId: "r2"}});
        expect(transcript.continuable()).toBeNull();
    });
});

describe("回退、队列、会话级", () => {
    test("回退：通知重建；重建之后只有当前路径；累计用量不减", async () => {
        await using session = await createTestSession();
        const {transcript, stop} = await follow(session.raw);
        session.model.script({text: "一", usage: {input: 10, output: 1, cost: 1}}, {text: "二", usage: {input: 20, output: 1, cost: 1}});
        await session.say("第一问");
        await session.say("第二问");
        const target = (await session.raw.rewindTargets()).find((item) => item.kind === "before-turn" && item.inputText === "第二问")!;
        const rewound = await session.raw.rewind({commandId: id(), to: target.id});
        expect(rewound.ok).toBe(true);
        transcript.applyPath(await session.raw.path());
        stop();
        expect(assistants(transcript.messages()).map((message) => message.text)).toEqual(["一"]);
        expect(transcript.usage()).toMatchObject({cost: 2, input: 30, context: 10});
        await expectConsistent(session, transcript);
    });

    test("排队：进队、改、移除、消费；标题、说明、归档、核心设置", async () => {
        await using session = await createTestSession();
        const {transcript, stop} = await follow(session.raw);
        // 会话身份在空闲时排的话留着（harness/runtime.md 输出 3）；条目带发出者、状态、原因与改过的次数（输出 103）。
        const parent = session.raw.as({kind: "session", id: "parent"});
        const commandId = id();
        const queued = await parent.enqueue({commandId, input: {text: "排着的"}, mode: "followup"});
        if (!queued.ok) throw new Error(queued.code);
        const inputId = queued.value.inputId;
        const entry = {id: inputId, mode: "followup", by: {kind: "session", id: "parent"}, state: "held", cause: {queued: "idle"}, commandId} as const;
        expect(transcript.queue()).toEqual([{...entry, text: "排着的", edits: 0}]);
        await parent.edit({commandId: id(), inputId, input: {text: "改过的"}});
        expect(transcript.queue()).toEqual([{...entry, text: "改过的", edits: 1}]);
        await parent.remove({commandId: id(), inputId});
        expect(transcript.queue()).toEqual([]);
        await session.raw.setTitle({commandId: id(), title: "第三章"});
        await session.raw.archive({commandId: id(), archived: true});
        await session.raw.changeSettings({commandId: id(), patch: {core: {approvalMode: "yolo"}}});
        stop();
        expect(transcript.meta()).toMatchObject({title: "第三章", archived: true, settings: {approvalMode: "yolo"}});
        expect((await rebuilt(session.raw)).meta()).toEqual(transcript.meta());
        await expectConsistent(session, transcript);
    });

    test("快照的 model 与 Profile 进 meta", async () => {
        await using session = await createTestSession();
        const fresh = await rebuilt(session.raw);
        expect(fresh.meta().model).toMatchObject({ok: true});
        expect(typeof fresh.meta().profile).toBe("string");
    });

    test("不认识的事件记问题，不打断回放；扩展的事件忽略；seq 不大于快照的丢掉", () => {
        const transcript = createKernelTranscript();
        transcript.applySnapshot({head: 5, usage: {cost: 1}});
        transcript.applyEvent({id: "old", seq: 5, type: "assistant", at: 1, data: {request: 1, content: [{kind: "text", text: "旧"}], toolCalls: [], usage: {input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 9}}});
        expect(transcript.messages()).toEqual([]);
        expect(transcript.usage().cost).toBe(1);
        transcript.applyEvent({id: "x", seq: 6, type: "lab.ext/thing", kind: "ext", at: 1, data: {}});
        expect(transcript.problems()).toEqual([]);
        transcript.applyEvent({id: "y", seq: 7, type: "somethingNew", at: 1, data: {}});
        expect(transcript.problems()).toEqual([{source: "somethingNew y", reason: "Unknown event: somethingNew"}]);
        transcript.applyEvent("不是对象");
        expect(transcript.problems()).toHaveLength(2);
    });

    test("别的会话发来的话（by）按宿主的 authorOf 画成它的作者；不给 authorOf 时都是用户", () => {
        const author = {label: "写作助手", icon: "i-lucide-feather"};
        const events = [
            {id: "a", type: "input", at: 1, data: {text: "查一下设定", queued: "q1", by: {kind: "session", id: "parent"}}},
            {id: "b", type: "steer", at: 2, data: {text: "顺便看第二章", queued: "q2", by: {kind: "session", id: "parent"}}},
            {id: "c", type: "input", at: 3, data: {text: "我自己说的", queued: "q3"}},
        ];
        const seen: string[] = [];
        const transcript = createKernelTranscript({authorOf: (by) => {
            seen.push(by.kind === "session" ? by.id : by.source.plugin);
            return author;
        }});
        transcript.applyPath(events);
        expect(transcript.messages().map((message) => (message.kind === "user" ? message.author : null))).toEqual([author, author, undefined]);
        expect(seen).toEqual(["parent", "parent"]);
        const plain = createKernelTranscript();
        plain.applyPath(events);
        expect(plain.messages().every((message) => message.kind !== "user" || message.author === undefined)).toBe(true);
    });

    test("没有变化时 messages() 给同一个数组", async () => {
        const transcript = createKernelTranscript();
        transcript.applyPath([{id: "a", type: "input", at: 1, data: {text: "你好", queued: "q"}}]);
        expect(transcript.messages()).toBe(transcript.messages());
    });
});

describe("压缩（runtime.md 输出 46–52，t11）", () => {
    const system = (transcript: KernelTranscript) => transcript.messages().filter((message) => message.kind === "system");
    const turn = (n: number, at: number) => [
        {id: `t${String(n)}`, type: "turnStarted", at, data: {turnId: `tt${String(n)}`}},
        {id: `i${String(n)}`, type: "input", at, data: {text: `问${String(n)}`}},
        {id: `a${String(n)}`, type: "assistant", at, data: {request: n, content: [{kind: "text", text: `答${String(n)}`}], toolCalls: [], stopReason: "stop", usage: {input: 900, output: 5, cacheRead: 0, cacheWrite: 0, cost: 0.01, complete: true}, model: "p/m"}},
    ];

    test("摘要方法：详情取自事件的 details 与 restored，保留的轮数按切点数；上下文读数是压缩后的估算加放回的量", () => {
        const transcript = createKernelTranscript();
        transcript.applyPath([
            ...turn(1, 1), ...turn(2, 2), ...turn(3, 3),
            {id: "c", type: "compaction", at: 4, data: {
                method: "nbook.agent.summary", firstKeptEntryId: "t3", replacement: "摘要正文", omitted: [], tokensBefore: 3_000, tokensAfter: 700,
                details: {model: "p/small", usage: {input: 2_000, output: 300, cacheRead: 40_000, cacheWrite: 10, cost: 0.02, complete: true}, require: ["保留人名"]},
                restored: [{kind: "file", target: "project://a.md", tokens: 120, truncated: true}, {kind: "log", target: "sessions://s/session.jsonl", tokens: 0, truncated: false}, {kind: "bogus", target: "x"}],
            }},
        ]);
        const [divider] = system(transcript);
        expect(divider).toMatchObject({source: "compaction", text: "摘要正文", compaction: {
            method: "nbook.agent.summary", tokensBefore: 3_000, tokensAfter: 700, keptTurns: 1, omitted: 0, require: ["保留人名"],
            model: {name: "p/small", input: 2_000, output: 300, cacheRead: 40_000, cacheWrite: 10, cost: 0.02},
        }});
        expect((divider as {compaction: {restored: readonly unknown[]}}).compaction.restored).toEqual([{kind: "file", target: "project://a.md", tokens: 120, truncated: true}, {kind: "log", target: "sessions://s/session.jsonl", tokens: 0, truncated: false}]);
        expect(transcript.usage().context).toBe(820);
    });

    test("迁入的回复没有用量：上下文读数不清零，不计进单价未知的次数，消息上也没有用量", () => {
        const none = {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: null, complete: false};
        const imported = turn(2, 2).map((event) => (event.type === "assistant" ? {...event, data: {...event.data, usage: none}} : event));
        const transcript = createKernelTranscript();
        transcript.applyPath([...turn(1, 1), ...imported]);
        expect(transcript.usage()).toMatchObject({context: 900, unpriced: 0});
        expect(transcript.messages().filter((message) => message.kind === "assistant").map((message) => message.usage !== undefined)).toEqual([true, false]);
    });

    test("shake：没有调模型、没有摘要、没有放回；省略的条数写在详情里，原来的消息都还在", () => {
        const transcript = createKernelTranscript();
        transcript.applyPath([...turn(1, 1), ...turn(2, 10), {id: "c", type: "compaction", at: 20, data: {method: "nbook.agent.shake", firstKeptEntryId: "t1", replacement: null, omitted: [{entryId: "r1", placeholder: "…"}, {entryId: "r2", placeholder: "…"}], tokensBefore: 3_000, tokensAfter: 1_000, details: {require: []}}}]);
        const [divider] = system(transcript);
        expect(divider).toMatchObject({text: "", compaction: {model: null, omitted: 2, restored: [], keptTurns: null}});
        expect(transcript.messages().filter((message) => message.kind === "user")).toHaveLength(2);
    });

    test("只压缩的运行：run 带 kind，收口后恢复；停止与失败不碰上一轮的回复，各给一行自己的说明", () => {
        const transcript = createKernelTranscript();
        transcript.applyPath([...turn(1, 1), {id: "r1", type: "runStarted", at: 2, data: {runId: "x", kind: "compact"}}]);
        transcript.applyFrame({type: "status", status: {state: "running", phase: "compacting"}});
        expect(transcript.run()).toMatchObject({status: "running", kind: "compact", phase: "compacting"});

        transcript.applyEvent({id: "r2", type: "runEnded", at: 3, data: {runId: "x", reason: "aborted"}});
        transcript.applyFrame({type: "status", status: {state: "idle"}});
        expect(transcript.run().kind).toBeNull();
        const stopped = transcript.messages();
        expect(stopped.filter((message) => message.kind === "assistant").map((message) => (message as AssistantMessageView).status)).toEqual(["done"]);
        expect(stopped.at(-1)).toMatchObject({kind: "system", source: "reminder"});

        transcript.applyEvent({id: "r3", type: "runStarted", at: 4, data: {runId: "y", kind: "compact"}});
        transcript.applyEvent({id: "r4", type: "runEnded", at: 5, data: {runId: "y", reason: "error", error: {kind: "local", code: "compaction-failed"}}});
        const failed = transcript.messages();
        expect(failed.filter((message) => message.kind === "assistant").map((message) => (message as AssistantMessageView).status)).toEqual(["done"]);
        expect(failed.at(-1)).toMatchObject({kind: "system", source: "reminder", label: {key: "kernel.error.compactionFailed"}});
        // 同样的事件重放得到同样的结果（刷新、重开）。
        const replayed = createKernelTranscript();
        replayed.applyPath([...turn(1, 1), {id: "r1", type: "runStarted", at: 2, data: {runId: "x", kind: "compact"}}, {id: "r2", type: "runEnded", at: 3, data: {runId: "x", reason: "aborted"}}, {id: "r3", type: "runStarted", at: 4, data: {runId: "y", kind: "compact"}}, {id: "r4", type: "runEnded", at: 5, data: {runId: "y", reason: "error", error: {kind: "local", code: "compaction-failed"}}}]);
        expect(replayed.messages()).toEqual(failed);
    });

    test("run.kind 不依赖 status 帧与 runStarted 事件的到达先后：先快照后路径、先帧后事件都带 kind；被打断的只压缩运行不给“继续”", () => {
        const opened = createKernelTranscript();
        opened.applySnapshot({head: 5, status: {state: "running", phase: "compacting"}} as never);
        opened.applyPath([...turn(1, 1), {id: "r1", type: "runStarted", at: 2, data: {runId: "x", kind: "compact"}}]);
        expect(opened.run()).toMatchObject({status: "running", kind: "compact", startedAt: 2});

        const live = createKernelTranscript();
        live.applyPath(turn(1, 1));
        live.applyFrame({type: "status", status: {state: "running", phase: "compacting"}});
        live.applyEvent({id: "r1", type: "runStarted", at: 2, data: {runId: "x", kind: "compact"}});
        expect(live.run()).toMatchObject({status: "running", kind: "compact"});

        live.applyEvent({id: "r2", type: "runEnded", at: 3, data: {runId: "x", reason: "interrupted"}});
        live.applyFrame({type: "status", status: {state: "idle"}});
        expect(live.continuable()).toBeNull();
        expect(live.run().kind).toBeNull();
    });
});

describe("重取开场与清空上下文（ui/agent-conversation-view.md 的 harness 适配器，验收 48；harness/runtime.md 输出 131、132）", () => {
    test("路径上的 reloaded、contextCleared 各合成一条系统消息：来源是 reloaded、context_cleared，text 为空，不是计数消息；跟着的与重建的相同", async () => {
        await using session = await createTestSession();
        const {transcript, stop} = await follow(session.raw);
        session.model.script("答一", "答二", "答三");
        await session.say("一");
        expect((await session.raw.reload({commandId: id()})).ok).toBe(true);
        await session.say("二");
        expect((await session.raw.clear({commandId: id()})).ok).toBe(true);
        await session.say("三");
        stop();
        const messages = transcript.messages();
        expect(messages.map((message) => (message.kind === "system" ? message.source : message.kind))).toEqual(["user", "assistant", "reloaded", "user", "assistant", "context_cleared", "user", "assistant"]);
        const lines = messages.filter((message) => message.kind === "system");
        expect(lines).toMatchObject([
            {source: "reloaded", label: agentRef("harness.reloaded"), text: ""},
            {source: "context_cleared", label: agentRef("harness.contextCleared"), text: ""},
        ]);
        for (const line of lines) {
            expect(line).not.toHaveProperty("compaction");
            expect(transcript.countedSeq(line.id)).toBeNull();
        }
        // 清空前的回复照样是计数消息：旧消息还在，未读照旧按它们算。
        expect(assistants(messages).map((message) => transcript.countedSeq(message.id) !== null)).toEqual([true, true, true]);
        await expectConsistent(session, transcript);
    });

    test("contextCleared 把上下文读数（context、lastCacheHitRate）置空，下一次回复再算；reloaded 不动它", () => {
        const reply = (n: number) => [
            {id: `t${String(n)}`, type: "turnStarted", at: n, data: {turnId: `tt${String(n)}`}},
            {id: `i${String(n)}`, type: "input", at: n, data: {text: `问${String(n)}`}},
            {id: `a${String(n)}`, type: "assistant", at: n, data: {request: n, content: [{kind: "text", text: `答${String(n)}`}], toolCalls: [], stopReason: "stop", usage: {input: 900, output: 5, cacheRead: 100, cacheWrite: 0, cost: 0.01, complete: true}, model: "p/m"}},
        ];
        const transcript = createKernelTranscript();
        transcript.applyPath([]);
        for (const event of [...reply(1), {id: "r", type: "reloaded", at: 2, data: {}}]) transcript.applyEvent(event);
        expect(transcript.usage()).toMatchObject({context: 1_000, lastCacheHitRate: 0.1, input: 900});

        transcript.applyEvent({id: "c", type: "contextCleared", at: 3, data: {}});
        // 累计的用量不随清空归零。
        expect(transcript.usage()).toMatchObject({context: null, lastCacheHitRate: null, input: 900});

        for (const event of reply(4)) transcript.applyEvent(event);
        expect(transcript.usage()).toMatchObject({context: 1_000, lastCacheHitRate: 0.1, input: 1_800});
        expect(transcript.problems()).toEqual([]);
    });

    test("最后一次运行以 interrupted 收口：reloaded 之后仍能接着跑，contextCleared 之后不能（清空前停在当中的运行不再接着跑，runtime.md 输出 132），界面不再给“继续”", () => {
        const transcript = createKernelTranscript();
        transcript.applyPath([]);
        for (const event of [
            {id: "rs", type: "runStarted", at: 1, data: {runId: "r1"}},
            {id: "t1", type: "turnStarted", at: 1, data: {turnId: "tt1"}},
            {id: "i1", type: "input", at: 1, data: {text: "问"}},
            {id: "re", type: "runEnded", at: 2, data: {runId: "r1", reason: "interrupted"}},
        ]) transcript.applyEvent(event);
        expect(transcript.continuable()).toBe("interrupted");

        transcript.applyEvent({id: "r", type: "reloaded", at: 3, data: {}});
        expect(transcript.continuable()).toBe("interrupted");

        transcript.applyEvent({id: "c", type: "contextCleared", at: 4, data: {}});
        expect(transcript.continuable()).toBeNull();
        expect(transcript.problems()).toEqual([]);
    });

    test("重取开场的线按档写（ui/agent-conversation-view.md 的“消息”）：给了 pinned 的 bot 档读人设与记忆，否则只读规则文件", () => {
        const line = (pinned: boolean | undefined) => {
            const transcript = createKernelTranscript(pinned === undefined ? {} : {pinned: () => pinned});
            transcript.applyPath([]);
            transcript.applyEvent({id: "r", type: "reloaded", at: 1, data: {}});
            return transcript.messages()[0];
        };
        expect(line(undefined)).toMatchObject({source: "reloaded", label: agentRef("harness.reloaded")});
        expect(line(false)).toMatchObject({source: "reloaded", label: agentRef("harness.reloaded")});
        expect(line(true)).toMatchObject({source: "reloaded", label: agentRef("harness.reloadedPinned")});
    });
});

describe("计数消息（agent/conversation.md 输出 55）与固定会话的说法（ui/agent-conversation-view.md 验收 44）", () => {
    /** bots 的未读口径（bots/main-conversation.md 输出 7）：不带工具调用的 `assistant` 事件。按日志算，与适配器无关。 */
    const countedInLog = async (session: TestSession) => (await session.eventsOf("assistant")).filter((event) => ((event.data as {toolCalls: unknown[]}).toolCalls.length === 0)).map((event) => event.seq);
    const countedIn = (transcript: KernelTranscript) => transcript.messages().map((message) => transcript.countedSeq(message.id)).filter((seq) => seq !== null);

    test("最终回复给日志 seq；带工具调用的、模型失败的半截不算；跟着的与重建的相同，都与日志的计数一致", async () => {
        await using session = await createTestSession({tools: [{id: "lab.first", execute: () => "好了"}]});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({tools: [{tool: "lab.first"}]}, "完", {fail: "provider", partial: "半截"});
        await session.say("跑");
        await session.say("再问");
        stop();
        const [withTools, final, partial] = assistants(transcript.messages());
        expect(partial).toMatchObject({status: "error", text: "半截"});
        expect(transcript.countedSeq(withTools!.id)).toBeNull();
        expect(transcript.countedSeq(partial!.id)).toBeNull();
        expect(transcript.countedSeq(final!.id)).not.toBeNull();
        const expected = await countedInLog(session);
        expect(expected).toHaveLength(1);
        expect(countedIn(transcript)).toEqual(expected);
        expect(countedIn(await rebuilt(session.raw))).toEqual(expected);
    });

    test("正在生成的那条（增量画出来的）不算", () => {
        const transcript = createKernelTranscript();
        transcript.applyFrame({type: "status", status: {state: "running", runId: "r", turnId: "t", phase: "streaming", request: 1}, afterSeq: 1});
        transcript.applyFrame({type: "delta", request: 1, purpose: "turn", n: 1, part: "text", text: "写到一半"});
        const [live] = transcript.messages();
        expect(live).toMatchObject({kind: "assistant", status: "streaming"});
        expect(transcript.countedSeq(live!.id)).toBeNull();
    });

    test("停止时补的空回复不算；被标成停止的最终回复仍算；重建路径时清掉旧的", () => {
        const transcript = createKernelTranscript();
        transcript.applyPath([
            {id: "i1", seq: 1, type: "input", at: 1, data: {text: "问"}},
            {id: "a1", seq: 2, type: "assistant", at: 2, data: {content: [{kind: "text", text: "答"}], toolCalls: []}},
            {id: "r1", seq: 3, type: "runEnded", at: 3, data: {runId: "x", reason: "aborted"}},
            {id: "i2", seq: 4, type: "input", at: 4, data: {text: "再问"}},
            {id: "r2", seq: 5, type: "runEnded", at: 5, data: {runId: "y", reason: "aborted"}},
        ]);
        const [answered, filler] = assistants(transcript.messages());
        expect(answered).toMatchObject({id: "a1", status: "stopped"});
        expect(transcript.countedSeq("a1")).toBe(2);
        expect(filler).toMatchObject({status: "stopped", text: ""});
        expect(transcript.countedSeq(filler!.id)).toBeNull();
        transcript.applyPath([{id: "i1", seq: 1, type: "input", at: 1, data: {text: "问"}}]);
        expect(transcript.countedSeq("a1")).toBeNull();
    });

    test("pinned 为真时压缩失败的系统条目与运行出错都不提开新会话；为假或不给时照旧；在合成时读", () => {
        const compactFailed = [{id: "c1", type: "runStarted", at: 1, data: {runId: "x", kind: "compact"}}, {id: "c2", type: "runEnded", at: 2, data: {runId: "x", reason: "error", error: {kind: "local", code: "compaction-failed"}}}];
        const runFailed = {id: "e1", type: "runEnded", at: 3, data: {runId: "y", reason: "error", error: {kind: "local", code: "compaction-failed"}}};
        let pinned = true;
        const transcript = createKernelTranscript({pinned: () => pinned});
        transcript.applyPath([...compactFailed, runFailed]);
        const [system, error] = transcript.messages().slice(-2);
        expect(system).toMatchObject({kind: "system", label: {key: "kernel.error.compactionFailedPinned"}});
        expect(error).toMatchObject({kind: "error", message: {key: "kernel.error.compactionFailedPinned"}});
        pinned = false;
        transcript.applyEvent({...runFailed, id: "e2", at: 4});
        expect(transcript.messages().at(-1)).toMatchObject({kind: "error", message: {key: "kernel.error.compactionFailed"}});
        expect(transcript.messages().at(-2)).toBe(error);
        const plain = createKernelTranscript();
        plain.applyPath([...compactFailed, runFailed]);
        expect(plain.messages().slice(-2).map((message) => (message.kind === "system" ? message.label : message.kind === "error" ? message.message : null))).toEqual([expect.objectContaining({key: "kernel.error.compactionFailed"}), expect.objectContaining({key: "kernel.error.compactionFailed"})]);
    });
});

describe("回复出自哪次请求", () => {
    test("真发给模型的回复带上请求序号；拦截层不调 next、直接交回的回复没有", async () => {
        const direct = defineExtension({id: "lab.direct", intercept: {model: async (request, next) => {
            const last = request.messages.at(-1)?.content[0];
            if (last?.kind === "text" && last.text.includes("直接")) return {content: [{kind: "text", text: "拦截层的回答"}], toolCalls: [], stopReason: "stop", usage: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: null, complete: true}, model: "lab/direct"};
            return next(request);
        }}});
        await using session = await createTestSession({extensions: [direct]});
        session.model.script("模型的回答");
        await session.say("问模型");
        await session.say("直接回答");
        const replies = assistants((await rebuilt(session.raw)).messages());
        expect(replies.map((reply) => [reply.text, reply.request])).toEqual([["模型的回答", 1], ["拦截层的回答", undefined]]);
    });
});

describe("缓冲区的发出者与乐观消息（harness/runtime.md 输出 103、110）", () => {
    test("宿主放行出来先跑的话还排着时，乐观消息标前面还有几条；宿主的话按 authorOf 画", async () => {
        let toolStarted!: () => void;
        const running = new Promise<void>((resolve) => (toolStarted = resolve));
        let open!: () => void;
        const released = new Promise<void>((resolve) => (open = resolve));
        await using session = await createTestSession({tools: [{id: "lab.block", execute: async () => {
            toolStarted();
            await released;
            return "好了";
        }}]});
        const host = {kind: "host", source: {plugin: "nbook.schedule", label: "每周简报"}} as const;
        await session.raw.as(host).enqueue({commandId: id(), input: {text: "日程一"}, mode: "followup"});
        await session.raw.as(host).enqueue({commandId: id(), input: {text: "日程二"}, mode: "followup"});
        const authors: string[] = [];
        const {transcript, stop} = await follow(session.raw, {authorOf: (by) => {
            authors.push(by.kind === "host" ? by.source.label : by.id);
            return {label: "日程", icon: "i-calendar"};
        }});
        session.model.script({tools: [{tool: "lab.block"}]}, "答日程一", "答日程二", "答我的");
        transcript.addOptimistic({id: "mine", commandId: "merged", text: "我的话", timestamp: 1});
        const sent = await session.raw.send({commandId: "merged", input: {text: "我的话"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send failed");
        await running;
        expect(transcript.messages().find((message) => message.id === "mine")).toMatchObject({ahead: 1});
        open();
        await session.raw.waitRun(sent.value.runId);
        stop();
        expect(transcript.messages().some((message) => message.id === "mine")).toBe(false);
        expect(authors).toContain("每周简报");
    });

    test("等着被取走的乐观消息，在那之前转成留着或被清掉时撤掉：留着的回到排队区，清掉的就没了；重建也一样", async () => {
        for (const keepQueue of [true, false]) {
            let started!: () => void;
            const running = new Promise<void>((resolve) => (started = resolve));
            let open!: () => void;
            const released = new Promise<void>((resolve) => (open = resolve));
            await using session = await createTestSession({tools: [{id: "lab.block", execute: async () => {
                started();
                await released;
                return "好了";
            }}]});
            const host = {kind: "host", source: {plugin: "nbook.schedule", label: "每周简报"}} as const;
            await session.raw.as(host).enqueue({commandId: id(), input: {text: "日程一"}, mode: "followup"});
            await session.raw.as(host).enqueue({commandId: id(), input: {text: "日程二"}, mode: "followup"});
            const {transcript, stop} = await follow(session.raw);
            session.model.script({tools: [{tool: "lab.block"}]}, "收尾");
            transcript.addOptimistic({id: "mine", commandId: "merged", text: "我的话", timestamp: 1});
            const sent = await session.raw.send({commandId: "merged", input: {text: "我的话"}});
            if (!sent.ok || sent.value.runId === null) throw new Error("send failed");
            await running;
            expect(transcript.queue().some((item) => item.commandId === "merged")).toBe(false);
            // 停止要等工具收口：先发停止、放开工具，再看停止的结果。
            const aborting = session.raw.abort({commandId: id(), keepQueue});
            open();
            expect((await aborting).ok).toBe(true);
            await session.raw.waitRun(sent.value.runId);
            stop();
            expect(transcript.messages().some((message) => message.id === "mine")).toBe(false);
            expect(transcript.queue().filter((item) => item.commandId === "merged").map((item) => item.state)).toEqual(keepQueue ? ["held"] : []);

            // 重连：先挂上乐观消息，再按快照重建，已是留着的照样撤。
            if (keepQueue) {
                const again = createKernelTranscript();
                again.addOptimistic({id: "mine", commandId: "merged", text: "我的话", timestamp: 1});
                again.applySnapshot(await session.raw.snapshot());
                expect(again.messages().some((message) => message.id === "mine")).toBe(false);
            }
        }
    });
});

describe("提醒与门（harness/runtime.md 输出 112–117，agent/conversation.md 输出 51）", () => {
    const HOST = {kind: "host" as const, source: {plugin: "lab.jobs", label: "后台任务"}};

    test("跟着日志帧：待发的提醒只留开头、取走后成为一条全文的系统消息、门的开关；待发时与取走后都与重建的一致", async () => {
        await using session = await createTestSession();
        const {transcript, stop} = await follow(session.raw);
        try {
            expect(transcript.wakeGateOpen()).toBe(true);
            const long = `后台任务结束了\n${"长".repeat(NOTICE_SUMMARY_CHARS)}`;
            const sent = await session.raw.as(HOST).notice({commandId: id(), text: long});
            if (!sent.ok) throw new Error(sent.code);
            await session.raw.as(HOST).notice({commandId: id(), text: "会被撤回的"});
            const withdrawn = transcript.notices().find((item) => item.summary === "会被撤回的")!;
            expect((await session.raw.as(HOST).removeNotice({commandId: id(), noticeId: withdrawn.id})).ok).toBe(true);
            expect(transcript.notices()).toEqual([{id: sent.value.noticeId, by: HOST, summary: [...long].slice(0, NOTICE_SUMMARY_CHARS).join(""), wake: false, senderOnly: false}]);
            // 快照（内核的给全文）重建的与跟着帧的一样。
            expect((await rebuilt(session.raw)).notices()).toEqual(transcript.notices());

            session.model.script({fail: "provider"});
            await session.say("问");
            expect(transcript.notices()).toEqual([]);
            expect(transcript.wakeGateOpen()).toBe(false);
            const reminder = transcript.messages().find((message) => message.kind === "system" && typeof message.label !== "string" && message.label.key === "kernel.hostNotice");
            // 取走的提醒是插进来的消息（输出 70）：模型看得到，所以不挂“仅你可见”。
            expect(reminder).toMatchObject({kind: "system", source: "custom", label: {key: "kernel.hostNotice", params: {name: "后台任务"}}, text: long, modelVisible: true});
            const fresh = await rebuilt(session.raw);
            expect(fresh.notices()).toEqual(transcript.notices());
            expect(fresh.wakeGateOpen()).toBe(false);
            expect(fresh.messages()).toEqual(transcript.messages());
            expect(transcript.problems()).toEqual([]);
            expect(fresh.problems()).toEqual([]);
        } finally {
            stop();
        }
    });

    test("快照里的提醒是摘要：按 summary 建待发列表", () => {
        const transcript = createKernelTranscript({toolName: (tool) => tool});
        transcript.applySnapshot({head: 3, notices: [{id: "n1", by: HOST, wake: true, queuedAt: 2, summary: "开头", bytes: 9000}], wakeGate: {open: false, cause: "stopped"}});
        expect(transcript.notices()).toEqual([{id: "n1", by: HOST, summary: "开头", wake: true, senderOnly: false}]);
        expect(transcript.wakeGateOpen()).toBe(false);
    });

    test("取走的提醒的来源名与这个发出者发的话的作者相同（宿主给的 authorOf）", () => {
        const transcript = createKernelTranscript({toolName: (tool) => tool, authorOf: (by) => ({label: by.kind === "session" ? "父代理" : "插件", icon: "i-lucide-bot"})});
        const by = {kind: "session", id: "s-parent"};
        transcript.applyPath([
            {id: "e1", seq: 1, at: 0, parent: null, scope: "path", kind: "conv", type: "steer", version: 1, source: "kernel", data: {text: "父代理说的", queued: "q1", by}},
            {id: "e2", seq: 2, at: 0, parent: "e1", scope: "path", kind: "conv", type: "hostNotice", version: 1, source: "kernel", data: {queued: "n1", by, text: "父代理的提醒", boundary: "b1"}},
        ]);
        const messages = transcript.messages();
        expect(messages.find((message) => message.kind === "user")).toMatchObject({author: {label: "父代理"}});
        expect(messages.find((message) => message.kind === "system")).toMatchObject({source: "custom", modelVisible: true, label: {key: "kernel.hostNotice", params: {name: "父代理"}}, text: "父代理的提醒"});
    });
});

describe("插进来的消息（harness/session.md 输出 32，agent/conversation.md 输出 51、70）", () => {
    /** 每轮开头把 `emits` 逐条写成扩展事件的扩展；声明由用例给，`emit` 的类型随声明推出，这里动态声明所以放宽。 */
    function emitting(events: Record<string, unknown>, emits: readonly (readonly [string, unknown])[], render?: Record<string, (event: {data: {n: number}}) => string | null>) {
        return defineExtension({
            id: "lab.shown",
            events,
            ...(render === undefined ? {} : {render}),
            on: {turnStarted: (_event: unknown, ctx: {emit: (name: string, data: unknown) => void}) => {
                for (const [name, data] of emits) ctx.emit(name, data);
            }},
        } as never);
    }

    const customs = (transcript: KernelTranscript) => transcript.messages().flatMap((message) => (message.kind === "system" && message.source === "custom" ? [message] : []));

    test("真内核写出的带 display 的事件：conv 与 ext 各一，text 缺省取 data.text 与 render 改写过的各一，modelVisible 真假各一；跟着帧的与重建的一致", async () => {
        const extension = emitting(
            {
                plain: conv({display: {label: "提示"}}),
                rendered: conv({display: {label: {"zh-CN": "改写", "en-US": "Rewritten"}}}),
                note: ext({display: {}}),
                quiet: ext(),
                hidden: conv({display: false}),
            },
            [["plain", {text: "插进来的话"}], ["rendered", {text: "原文", n: 7}], ["note", {text: "只给你看"}], ["quiet", {text: "不显示"}], ["hidden", {text: "不显示"}]],
            {rendered: (event) => `渲染后：${String(event.data.n)}`},
        );
        await using session = await createTestSession({extensions: [extension]});
        const {transcript, stop} = await follow(session.raw);
        try {
            session.model.script("好");
            await session.say("你好");
            expect(customs(transcript).map(({label, text, modelVisible}) => ({label, text, modelVisible}))).toEqual([
                {label: "提示", text: "插进来的话", modelVisible: true},
                {label: {"zh-CN": "改写", "en-US": "Rewritten"}, text: "渲染后：7", modelVisible: true},
                {label: "shown · note", text: "只给你看", modelVisible: false},
            ]);
            await expectConsistent(session, transcript);
        } finally {
            stop();
        }
    });

    test("读回的日志里不是字符串的 data.text 给空串，display 写坏了记问题不出消息，会话作用域的事件不出消息", () => {
        const transcript = createKernelTranscript({toolName: (tool) => tool});
        const at = (n: number, extra: Record<string, unknown>, scope = "path") => ({id: `e${String(n)}`, seq: n, at: 0, parent: n === 1 ? null : `e${String(n - 1)}`, scope, kind: "ext", type: "lab.shown/x", version: 1, source: "lab.shown", ...extra});
        transcript.applyPath([
            at(1, {display: {label: "没有文字", modelVisible: false}, data: {text: 42}}),
            at(2, {display: {label: {kind: "text", key: "不收消息目录的引用"}, modelVisible: true}, data: {text: "坏标题"}}),
            at(3, {display: {label: "会话作用域", modelVisible: true}, data: {text: "不在对话里"}}, "session"),
            at(4, {data: {text: "旧事件没有 display"}}),
        ]);
        expect(customs(transcript)).toMatchObject([{label: "没有文字", text: "", modelVisible: false}]);
        expect(transcript.problems()).toHaveLength(1);
    });

    test("斜杠命令在两轮之间写的事件出消息，换一个适配器从日志重建也在", async () => {
        const extension = defineExtension({
            id: "lab.shown",
            events: {answered: conv({display: {label: "命令结果"}})},
            slashCommands: [{name: "ask", description: "ask", run: (args: string, ctx: {emit: (name: string, data: unknown) => void}) => ctx.emit("answered", {text: `答：${args}`})}],
        } as never);
        await using session = await createTestSession({extensions: [{extension, plugin: "lab"}]});
        session.model.script("好");
        await session.say("先问一句");
        const {transcript, stop} = await follow(session.raw);
        try {
            expect((await session.raw.runSlashCommand({commandId: id(), name: "ask", argsText: "天气"})).ok).toBe(true);
            expect(customs(transcript)).toMatchObject([{label: "命令结果", text: "答：天气", modelVisible: true}]);
            expect(transcript.messages().map((message) => message.kind)).toEqual(["user", "assistant", "system"]);
            await expectConsistent(session, transcript);
        } finally {
            stop();
        }
    });
});


// ─── t35：出错后继续、原因文案、重发进度（docs/specs/agent/conversation.md 输出 9、15、18） ───────────────

type Ev = {id: string; type: string; at: number; data: Record<string, unknown>};
let serial = 0;
const ev = (type: string, data: Record<string, unknown> = {}): Ev => ({id: `e${String((serial += 1))}`, type, at: serial, data});
const runStarted = (runId = "r", kind?: string) => ev("runStarted", {runId, ...(kind === undefined ? {} : {kind})});
const turnStarted = () => ev("turnStarted", {turnId: `tt${String(serial)}`, inputId: null});
const turnEnded = (reason: string) => ev("turnEnded", {turnId: "tt", reason});
const runEnded = (reason: string, runId = "r", error?: {kind: string; code?: string}) => ev("runEnded", {runId, reason, ...(error === undefined ? {} : {error})});
const failed = (request: number, kind: string, extra: Record<string, unknown> = {}) => ev("modelFailed", {request, kind, ...extra});
const modelStarted = (request: number, purpose = "turn") => ev("modelStarted", {request, purpose});
const answered = (request: number) => ev("assistant", {request, content: [{kind: "text", text: "好"}], toolCalls: [], stopReason: "stop", usage: {input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0, complete: true}, model: "p/m"});
const idle = {type: "status" as const, status: {state: "idle"}};

/** 一次出错收口的运行：请求 `request` 以 `kind`（带状态码）失败，运行以同一类别收口。 */
const erroredRun = (kind: string, options: {status?: number; code?: string; request?: number; runId?: string} = {}): Ev[] => {
    const request = options.request ?? 1;
    const runId = options.runId ?? "r";
    return [
        runStarted(runId), turnStarted(), modelStarted(request),
        failed(request, kind, {...(options.status === undefined ? {} : {status: options.status}), ...(options.code === undefined ? {} : {code: options.code})}),
        turnEnded("error"), runEnded("error", runId, {kind, ...(options.code === undefined ? {} : {code: options.code})}),
    ];
};
const pathOf = (events: readonly Ev[]): KernelTranscript => {
    const transcript = createKernelTranscript();
    transcript.applyPath(events);
    return transcript;
};
const lastError = (transcript: KernelTranscript) => transcript.messages().filter((message) => message.kind === "error").at(-1);

describe("宿主迁入历史时留的记号（harness/runtime.md 输出 147）", () => {
    test("宿主认得的画成换模型的轻痕，不认得的不画，都不算认不出的事件", () => {
        const events = [ev("hostMarked", {data: {kind: "switch", to: "GPT-6"}}), ev("hostMarked", {data: {kind: "later"}})];
        const reduce = (options: Parameters<typeof createKernelTranscript>[0]) => {
            const transcript = createKernelTranscript(options);
            transcript.applyPath(events);
            return transcript;
        };
        const known = reduce({switchOf: (data) => (data as {kind: string; to?: string}).kind === "switch" ? {model: (data as {to: string}).to, back: {modelKey: "ds/v4", label: "DeepSeek"}} : null});
        expect(known.messages()).toMatchObject([{kind: "system", id: events[0]!.id, timestamp: events[0]!.at, source: "model_switch", label: {key: "stream.switchedTo", params: {model: "GPT-6"}}, text: "", modelSwitch: {model: "GPT-6", back: {modelKey: "ds/v4", label: "DeepSeek"}}}] as never);
        expect(known.problems()).toEqual([]);
        const plain = reduce({});
        expect([plain.messages(), plain.problems()]).toEqual([[], []]);
    });
});

describe("继续：叶子上最后一次对话运行停在当中（conversation.md 输出 9）", () => {
    test("出错收口、会话空闲：给“继续”；出错只在会话空闲时给，状态帧还说在跑时先不给", () => {
        const transcript = pathOf(erroredRun("network", {status: 503}));
        expect(transcript.continuable()).toBe("error");
        transcript.applyFrame({type: "status", status: {state: "running", runId: "r2", turnId: null, phase: "requesting", request: null}});
        expect(transcript.continuable()).toBeNull();
        transcript.applyFrame(idle);
        expect(transcript.continuable()).toBe("error");
    });

    test("分档：额度与密钥与费用上限等要用户先处理的给 error-fix，请求太频繁给 error-wait，其余 error", () => {
        const cases: [string, string | undefined, ResumeState][] = [
            ["network", undefined, "error"], ["provider", undefined, "error"], ["context_overflow", undefined, "error"],
            ["local", "first-event-timeout", "error"], ["local", "empty-reply", "error"], ["local", "internal", "error"],
            ["quota", undefined, "error-fix"], ["auth", undefined, "error-fix"],
            ["local", "cost-limit", "error-fix"], ["local", "profile-failed", "error-fix"], ["local", "no-model", "error-fix"], ["local", "no-credentials", "error-fix"],
            ["local", "unknown-model", "error-fix"], ["local", "role-unbound", "error-fix"], ["local", "unsupported-content", "error-fix"], ["local", "endpoint-mismatch", "error-fix"],
            ["rate_limit", undefined, "error-wait"],
        ];
        for (const [kind, code, expected] of cases) {
            expect(pathOf(erroredRun(kind, code === undefined ? {} : {code})).continuable()).toBe(expected);
        }
    });

    test("接着跑必然再失败、或按 Spec 要换说法的码不给继续：码表里的每个码", () => {
        // 内核那份是真相源（nb-agent-ui 核心不依赖 nb-harness，自己按结构写了一份）：两份相等。
        expect([...NO_CONTINUE_CODES].sort()).toEqual([...noContinueCodes].sort());
        for (const code of NO_CONTINUE_CODES) expect(pathOf(erroredRun("local", {code})).continuable()).toBeNull();
    });

    test("之后又有一次正常结束的运行、被停止的、最后一轮已 completed 的（result-missing）都不给", () => {
        const ok = [runStarted("r2"), turnStarted(), modelStarted(2), answered(2), turnEnded("completed"), runEnded("completed", "r2")];
        expect(pathOf([...erroredRun("network"), ...ok]).continuable()).toBeNull();
        expect(pathOf([runStarted(), turnStarted(), turnEnded("aborted"), runEnded("aborted")]).continuable()).toBeNull();
        expect(pathOf([runStarted(), turnStarted(), turnEnded("completed"), runEnded("error", "r", {kind: "local", code: "result-missing"})]).continuable()).toBeNull();
    });

    test("/clear 之后不给；只压缩的运行不改它：出错、压缩、继续仍可继续，压缩被打断也不碰", () => {
        const base = erroredRun("network", {status: 503});
        expect(pathOf([...base, ev("contextCleared")]).continuable()).toBeNull();
        const compacted = [runStarted("c", "compact"), turnStarted(), turnEnded("completed"), runEnded("completed", "c")];
        expect(pathOf([...base, ...compacted]).continuable()).toBe("error");
        const interruptedCompact = [runStarted("c2", "compact"), runEnded("interrupted", "c2")];
        expect(pathOf([...base, ...interruptedCompact]).continuable()).toBe("error");
        expect(pathOf([...base, ...compacted, ...interruptedCompact]).continuable()).toBe("error");
    });

    test("新运行一开始就不给；用户停止的不给；快照与状态帧先到、路径后到，两种先后一样", () => {
        const events = erroredRun("network", {status: 503});
        const live = pathOf(events);
        live.applyEvent(runStarted("r2"));
        expect(live.continuable()).toBeNull();

        const framesFirst = createKernelTranscript();
        framesFirst.applySnapshot({head: 9, status: {state: "idle"}} as never);
        framesFirst.applyPath(events);
        const pathFirst = createKernelTranscript();
        pathFirst.applyPath(events);
        pathFirst.applySnapshot({head: 9, status: {state: "idle"}} as never);
        expect(framesFirst.continuable()).toBe("error");
        expect(pathFirst.continuable()).toBe("error");
    });
});

describe("原因按请求号对应，错误块写原因（输出 18）", () => {
    test("503 用完：错误块是“模型服务繁忙（503）”，状态码取失败那次请求的", () => {
        expect(lastError(pathOf(erroredRun("network", {status: 503})))).toMatchObject({message: {key: "harness.causeLine.overloaded", params: {status: 503}}, retryable: true});
    });

    test("错误块带失败请求的技术细节（状态码、第几次请求、服务商原文）；回复带它实际用的思考档，没记的不带", () => {
        const events = [runStarted("r"), turnStarted(), modelStarted(4), failed(4, "provider", {status: 400, message: "invalid argument"}), turnEnded("error"), runEnded("error", "r", {kind: "provider"})];
        expect(lastError(pathOf(events))).toMatchObject({detail: {status: 400, request: 4, message: "invalid argument"}});
        const withEffort = answered(2);
        const transcript = pathOf([answered(1), {...withEffort, data: {...withEffort.data, effort: "high"}}]);
        expect(assistants(transcript.messages()).map((message) => message.effort)).toEqual([undefined, "high"]);
    });

    test("运行 A 以 503 收口、运行 B 以不经过对话请求的 network 码出错：B 读不到 A 的 503", () => {
        const second = [runStarted("r2"), turnStarted(), turnEnded("error"), runEnded("error", "r2", {kind: "network"})];
        const transcript = pathOf([...erroredRun("network", {status: 503}), ...second]);
        const errors = transcript.messages().filter((message) => message.kind === "error");
        expect(errors.map((message) => message.kind === "error" ? message.message : null)).toMatchObject([{key: "harness.causeLine.overloaded"}, {key: "harness.causeLine.disconnected"}]);
    });

    test("类别对不上不借状态码；上下文溢出先写的失败（压缩续跑）不是收口原因；压缩请求的失败不进原因", () => {
        const mismatch = pathOf([runStarted(), turnStarted(), modelStarted(1), failed(1, "network", {status: 503}), turnEnded("error"), runEnded("error", "r", {kind: "provider"})]);
        expect(lastError(mismatch)).toMatchObject({message: {key: "harness.causeLine.provider"}});

        const overflow = pathOf([runStarted(), turnStarted(), modelStarted(1), failed(1, "context_overflow", {status: 413}), modelStarted(2, "compaction"), ev("modelEnded", {request: 2, purpose: "compaction"}), modelStarted(3), turnEnded("error"), runEnded("error", "r", {kind: "network"})]);
        expect(lastError(overflow)).toMatchObject({message: {key: "harness.causeLine.disconnected"}});

        const compaction = pathOf([runStarted(), turnStarted(), modelStarted(1, "compaction"), failed(1, "network", {status: 503}), turnEnded("error"), runEnded("error", "r", {kind: "network"})]);
        expect(lastError(compaction)).toMatchObject({message: {key: "harness.causeLine.disconnected"}});
    });

    test("拦截层不调 next、没有 modelStarted 的失败按对话请求处理，状态码照用；turnError 在空闲收口时给出 runId 与含状态码的原因", () => {
        const transcript = pathOf([runStarted(), turnStarted(), failed(1, "provider", {status: 500}), turnEnded("error"), runEnded("error", "r", {kind: "provider"})]);
        expect(lastError(transcript)).toMatchObject({message: {key: "harness.causeLine.providerStatus", params: {status: 500}}});
        expect(transcript.turnError()).toEqual({runId: "r", cause: {kind: "provider", status: 500}});

        const authFailed = pathOf([runStarted("r-auth"), turnStarted(), modelStarted(1), failed(1, "auth", {status: 401}), turnEnded("error"), runEnded("error", "r-auth", {kind: "auth"})]);
        expect(authFailed.turnError()).toEqual({runId: "r-auth", cause: {kind: "auth", status: 401}});
        authFailed.applyEvent(ev("contextCleared"));
        expect(authFailed.turnError()).toBeNull();
    });

    test("内核与守卫写的码用自己的说法，比原因优先；首事件超时的错误块指向设置", () => {
        const guard = pathOf(erroredRun("local", {code: "tool-call-loop"}));
        expect(lastError(guard)).toMatchObject({message: {key: "kernel.error.toolCallLoop"}});
        const timeout = pathOf(erroredRun("network", {code: "first-event-timeout"}));
        expect(lastError(timeout)).toMatchObject({message: {key: "kernel.error.firstEventTimeout"}});
    });

    test("表里每个键恰好被某组输入选中：503、529、502、408、无状态码的 network、provider 带码与不带码、rate_limit、quota、auth、溢出、空回复、首事件超时、其余", () => {
        const inputs: [Parameters<typeof causeName>[0], (typeof CAUSE_NAMES)[number]][] = [
            [{kind: "network", status: 503}, "overloaded"], [{kind: "provider", status: 529}, "overloaded"],
            [{kind: "network", status: 502}, "gateway"], [{kind: "network", status: 504}, "gateway"], [{kind: "network", status: 522}, "gateway"],
            [{kind: "network", status: 408}, "requestTimeout"], [{kind: "network"}, "disconnected"],
            [{kind: "provider", status: 500}, "providerStatus"], [{kind: "provider", status: 400}, "providerStatus"], [{kind: "provider"}, "provider"],
            [{kind: "rate_limit", status: 429}, "rateLimit"], [{kind: "rate_limit"}, "rateLimitPlain"],
            [{kind: "quota"}, "quota"], [{kind: "auth"}, "auth"], [{kind: "context_overflow"}, "contextOverflow"],
            [{kind: "local", code: "empty-reply"}, "emptyReply"], [{kind: "local", code: "first-event-timeout"}, "firstEventTimeout"],
            [{kind: "network", code: "first-event-timeout"}, "firstEventTimeout"], [{kind: "local"}, "local"], [{kind: "unheard-of"}, "local"],
        ];
        for (const [cause, name] of inputs) expect(causeName(cause)).toBe(name);
        expect(new Set(inputs.map(([, name]) => name))).toEqual(new Set(CAUSE_NAMES));
    });
});

describe("重发进度：从第一次重发留到这一轮有结果（输出 15）", () => {
    const statusFrame = (retry?: Record<string, unknown>) => ({type: "status" as const, status: {state: "running", runId: "r", turnId: "t", phase: "requesting", request: 2, ...(retry === undefined ? {} : {retry})}});
    const retryFailed = (request: number, attempt: number, extra: Record<string, unknown> = {}) => failed(request, "network", {status: 503, retry: {attempt, max: 5, delayMs: 500}, ...extra});

    test("等待中带等待时刻；请求在途时状态帧里没有重发，行留着、写“正在重发”（resumeAt 为 null）", () => {
        const transcript = pathOf([runStarted(), turnStarted(), modelStarted(1), retryFailed(1, 1)]);
        transcript.applyFrame(statusFrame({attempt: 1, max: 5, resumeAt: 5_000}));
        expect(transcript.run().retry).toEqual({attempt: 1, max: 5, resumeAt: 5_000, cause: {kind: "network", status: 503}});
        transcript.applyEvent(modelStarted(2));
        transcript.applyFrame(statusFrame());
        expect(transcript.run().retry).toEqual({attempt: 1, max: 5, resumeAt: null, cause: {kind: "network", status: 503}});
        // 又失败一次：次数跟着最近一条带 retry 的失败。
        transcript.applyEvent(retryFailed(2, 2));
        transcript.applyFrame(statusFrame({attempt: 2, max: 5, resumeAt: 9_000}));
        expect(transcript.run().retry).toEqual({attempt: 2, max: 5, resumeAt: 9_000, cause: {kind: "network", status: 503}});
    });

    test("状态帧先到、事件后到：原因先是 null，事件到了就有；刷新重连先快照后路径同理", () => {
        const framed = createKernelTranscript();
        framed.applyPath([runStarted(), turnStarted(), modelStarted(1)]);
        framed.applyFrame(statusFrame({attempt: 1, max: 5, resumeAt: 5_000}));
        expect(framed.run().retry).toEqual({attempt: 1, max: 5, resumeAt: 5_000, cause: null});
        framed.applyEvent(retryFailed(1, 1));
        expect(framed.run().retry?.cause).toEqual({kind: "network", status: 503});

        const reconnect = createKernelTranscript();
        reconnect.applySnapshot({head: 4, status: {state: "running", runId: "r", turnId: "t", phase: "requesting", request: 2, retry: {attempt: 1, max: 5, resumeAt: 5_000}}} as never);
        expect(reconnect.run().retry).toMatchObject({cause: null});
        reconnect.applyPath([runStarted(), turnStarted(), modelStarted(1), retryFailed(1, 1)]);
        expect(reconnect.run().retry).toEqual({attempt: 1, max: 5, resumeAt: 5_000, cause: {kind: "network", status: 503}});
    });

    test("四条消失的路：下一条回复、第一个流式增量、收口（出错或停止）、新运行", () => {
        const start = (): KernelTranscript => {
            const transcript = pathOf([runStarted(), turnStarted(), modelStarted(1), retryFailed(1, 1)]);
            transcript.applyFrame(statusFrame());
            expect(transcript.run().retry).not.toBeNull();
            return transcript;
        };
        const replied = start();
        replied.applyEvent(modelStarted(2));
        replied.applyEvent(answered(2));
        expect(replied.run().retry).toBeNull();

        const streaming = start();
        streaming.applyEvent(modelStarted(2));
        streaming.applyFrame({type: "delta", request: 2, purpose: "turn", n: 1, part: "text", text: "你"});
        expect(streaming.run().retry).toBeNull();

        for (const reason of ["error", "aborted"]) {
            const ended = start();
            ended.applyEvent(runEnded(reason, "r", reason === "error" ? {kind: "network"} : undefined));
            ended.applyFrame(statusFrame());
            expect(ended.run().retry).toBeNull();
        }

        const next = start();
        next.applyEvent(runEnded("error", "r", {kind: "network"}));
        next.applyEvent(runStarted("r2"));
        next.applyFrame({type: "status", status: {state: "running", runId: "r2", turnId: null, phase: "requesting", request: null}});
        expect(next.run().retry).toBeNull();
    });

    test("重发的请求以不带 retry 的失败落定（上下文溢出转去压缩）：重发行消失，压缩期间不写“正在重发”", () => {
        const transcript = pathOf([runStarted(), turnStarted(), modelStarted(1), retryFailed(1, 1), modelStarted(2), failed(2, "context_overflow", {status: 413}), modelStarted(3, "compaction")]);
        transcript.applyFrame({type: "status", status: {state: "running", runId: "r", turnId: "t", phase: "compacting", request: 3}});
        expect(transcript.run().retry).toBeNull();
    });

    test("上一次失败的请求晚到的增量不清掉它；压缩请求的重发没有原因；状态帧里的重发字段不是数字时当没有", () => {
        const transcript = pathOf([runStarted(), turnStarted(), modelStarted(1), retryFailed(1, 1)]);
        transcript.applyFrame(statusFrame());
        transcript.applyFrame({type: "delta", request: 1, purpose: "turn", n: 1, part: "text", text: "旧的"});
        expect(transcript.run().retry).not.toBeNull();

        const compaction = pathOf([runStarted(), turnStarted(), modelStarted(1, "compaction"), failed(1, "network", {status: 503, retry: {attempt: 1, max: 5, delayMs: 500}})]);
        compaction.applyFrame(statusFrame({attempt: 1, max: 5, resumeAt: 5_000}));
        expect(compaction.run().retry).toEqual({attempt: 1, max: 5, resumeAt: 5_000, cause: null});

        const broken = pathOf([runStarted(), turnStarted(), modelStarted(1)]);
        broken.applyFrame(statusFrame({attempt: "一", max: null, resumeAt: "soon"}));
        expect(broken.run().retry).toBeNull();
    });

    test("真内核：重发中读到原因，重发成功后行消失，用量都算（跟着的与重建的一致）", async () => {
        await using session = await createTestSession({retry: () => ({maxRetries: 2})});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({fail: "network", retryable: true, partial: "半截"}, {text: "重发成功"});
        const runId = await send(session, "问");
        await new Promise<void>((resolve) => {
            const check = (status: {state: string; retry?: unknown}) => {
                if (status.state !== "running" || status.retry === undefined) return;
                unsubscribe();
                resolve();
            };
            const unsubscribe = session.raw.subscribe((frame) => {
                if (frame.type === "status") check(frame.status);
            });
            void session.raw.snapshot().then((snapshot) => check(snapshot.status));
        });
        expect(transcript.run().retry).toMatchObject({attempt: 1, cause: {kind: "network"}});
        await session.clock.advance(60_000);
        await session.raw.waitRun(runId);
        stop();
        expect(transcript.run().retry).toBeNull();
        await expectConsistent(session, transcript);
    });
});

describe("对照：界面给继续 ⇔ 内核 start 能接着跑（t35）", () => {
    let root = "";
    beforeAll(async () => {
        root = await createTestTmpRoot("nb-agent-ui", "continue-contrast");
    });
    afterAll(async () => {
        if (root !== "") await rm(root, {recursive: true, force: true});
    });

    const wholeSummary: CompactionMethodImpl = async (job) => ({method: job.method, firstKeptEntryId: null, replacement: "摘要", omitted: [], tokensBefore: job.tokens, tokensAfter: 1, details: {require: []}});
    const compactingProfile = defineProfile({id: "lab.contrast", version: "1", name: "压缩", description: "压缩测试", system: "系统", compaction: {onThreshold: ["summarize"], onOverflow: ["summarize"]}}) as AnyProfile;

    /** 叶子的做法：交回做好叶子的会话。 */
    type Leaf = {readonly name: string; readonly ui: ResumeState | null; readonly build: () => Promise<TestSession>; readonly intentionalDifference?: string};
    const failing = (reply: Parameters<TestSession["model"]["script"]>[0], options: Parameters<typeof createTestSession>[0] = {}) => async () => {
        const session = await createTestSession(options);
        session.model.script(reply);
        await session.say("问");
        return session;
    };

    const leaves: Leaf[] = [
        {name: "正常结束", ui: null, build: async () => {
            const session = await createTestSession();
            session.model.script("好");
            await session.say("问");
            return session;
        }},
        {name: "出错（network）", ui: "error", build: failing({fail: "network", message: "503"})},
        {name: "出错（provider）", ui: "error", build: failing({fail: "provider"})},
        {name: "出错（quota）", ui: "error-fix", build: failing({fail: "quota"})},
        {name: "出错（auth）", ui: "error-fix", build: failing({fail: "auth"})},
        {name: "出错（rate_limit）", ui: "error-wait", build: failing({fail: "rate_limit"})},
        {name: "出错（context_overflow）", ui: "error", build: failing({fail: "context_overflow"})},
        {name: "出错（首事件超时）", ui: "error", build: failing({fail: "network", code: "first-event-timeout"})},
        {name: "出错（费用上限类的码）", ui: "error-fix", build: failing({fail: "local", code: "cost-limit"})},
        {name: "出错后又一次正常结束", ui: null, build: async () => {
            const session = await createTestSession();
            session.model.script({fail: "network"}, "好了");
            await session.say("问");
            await session.say("再问");
            return session;
        }},
        {name: "出错后 /clear", ui: null, build: async () => {
            const session = await failing({fail: "network"})();
            expect(await session.raw.clear({commandId: id()})).toMatchObject({ok: true});
            return session;
        }},
        {name: "出错后只压缩", ui: "error", build: async () => {
            const session = await createTestSession({profile: compactingProfile, compaction: {methods: {summarize: wholeSummary}}});
            session.model.script({fail: "network"});
            await session.say("问");
            const compacted = await session.raw.compact({commandId: id()});
            if (!compacted.ok) throw new Error(compacted.code);
            if (compacted.value.runId !== undefined) await session.raw.waitRun(compacted.value.runId);
            return session;
        }},
        {name: "result-missing（最后一轮已 completed）", ui: null, build: async () => {
            const session = await createTestSession({result: {mode: "required", schema: {type: "object", properties: {ok: {type: "boolean"}}}}});
            session.model.script("没有交结果", "还是没有", "仍然没有", "依旧没有");
            await session.say("问");
            return session;
        }},
        {name: "中断（进程收尾）", ui: "interrupted", build: async () => {
            // 收到中止就交回的工具：进程内中断按宽限期等工具，测试时钟不会自己走。
            let entered: () => void = () => undefined;
            const inTool = new Promise<void>((resolve) => (entered = resolve));
            const tool: TestTool = {id: "lab.block", execute: (_args: unknown, context: ToolContext) => new Promise<string>((resolve) => {
                entered();
                context.signal.addEventListener("abort", () => resolve("停了"));
            })};
            const first = await createTestSession({store: {root}, tools: [tool]});
            first.model.script({tools: [{tool: "lab.block"}]});
            const sent = await first.raw.send({commandId: id(), input: {text: "任务"}});
            if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
            await inTool;
            await closeSession(first.raw, {reason: "interrupted"});
            return createTestSession({store: {root}, open: first.id, tools: [tool]});
        }},
        {name: "被用户停止", ui: null, intentionalDifference: "内核接着跑被停止的运行（start），界面不给（决定 2(5)）", build: async () => {
            const writer = {id: "lab.a", effect: "write" as const, execute: () => "好"};
            const session = await createTestSession({approve: askForWrites, tools: [writer]});
            session.model.script({text: "我要写了", tools: [{tool: "lab.a"}]});
            const runId = await send(session, "写");
            await waitingFor(session, 1);
            await session.raw.abort({commandId: id()});
            await session.raw.waitRun(runId);
            return session;
        }},
        // 这四个码的叶子是伪造的：模型脚本以 `fail: "local"` 加上码收口，不经过真正产生它们的路径（守卫、请求校验、工具缺失）；
        // 只用来核对内核与界面对“收口码”的判断一致。tool-call-loop 另有一例真实守卫（见下）。
        ...[...NO_CONTINUE_CODES].map((code): Leaf => ({name: `出错：${code}`, ui: null, intentionalDifference: `内核接着跑，但 ${code} 再跑必然再失败或按 Spec 要换说法（continue-codes.ts）`, build: failing({fail: "local", code})})),
    ];

    /**
     * 增量一路：从空路径起把整份日志一条条交给 `applyEvent`，与宿主跟着帧走同一条路（`follow` 里订阅之后的那一段）。
     * 遇到 `leaf-changed`（/clear 等）与宿主一样重取路径。
     */
    async function replayed(session: SessionApi): Promise<KernelTranscript> {
        const transcript = createKernelTranscript({toolName: (tool) => tool.slice(tool.lastIndexOf(".") + 1)});
        // `head` 归零：快照之前的日志帧会被丢掉，这里要的正是从头再走一遍。
        transcript.applySnapshot({...(await session.snapshot()), head: 0});
        transcript.applyPath([]);
        for (let after = 0;;) {
            const page = await session.log({afterSeq: after});
            for (const event of page.events) {
                if (transcript.applyEvent(event) === "leaf-changed") transcript.applyPath(await session.path());
            }
            if (!page.more) return transcript;
            after = page.through;
        }
    }

    for (const leaf of leaves) {
        test(`${leaf.name}：界面${leaf.ui === null ? "不给" : `给 ${leaf.ui}`}${leaf.intentionalDifference === undefined ? "，内核" + (leaf.ui === null ? "不能" : "能") + "接着跑" : "（有意的差异）"}`, async () => {
            await using session = await leaf.build();
            // 快照加路径重建，与逐条日志增量，两条路都要给同一个答案。
            expect((await rebuilt(session.raw)).continuable()).toBe(leaf.ui);
            expect((await replayed(session.raw)).continuable()).toBe(leaf.ui);
            session.model.script("接着做完");
            const started = await session.raw.start({commandId: id()});
            if (started.ok) await session.raw.waitRun(started.value.runId);
            if (leaf.intentionalDifference !== undefined) {
                // 内核认得出这是可接着跑的叶子（得到的失败不是 nothing-to-continue；tools-missing 得 read-only 之类），只是界面按产品判断不给。
                expect(started.ok || started.code !== "nothing-to-continue").toBe(true);
            } else if (leaf.ui !== null) {
                // 界面给继续的叶子，内核必须真的接着跑起来；别的失败（只读、模型解析失败）会让界面给出去的按钮点了没用。
                expect(started).toMatchObject({ok: true});
            } else {
                expect(started).toMatchObject({ok: false, code: "nothing-to-continue"});
            }
        });
    }

    test("tool-call-loop 用真实守卫：start 之后仍以该码收口，没有新的 modelStarted（run-guards 输出 10）", async () => {
        const read = {tools: [{tool: "lab.read", args: {path: "a"}}]};
        await using session = await createTestSession({tools: [{id: "lab.read", execute: () => "同样的结果"}], extensions: [{extension: loopGuard({id: "kit.loop-guard", threshold: () => 3}), plugin: "kit"}]});
        session.model.script(read, read, read, read, read, read);
        await session.say("开始");
        expect((await rebuilt(session.raw)).continuable()).toBeNull();
        const requests = session.model.requests.length;
        const started = await session.raw.start({commandId: id()});
        if (!started.ok) throw new Error(started.code);
        expect((await session.raw.waitRun(started.value.runId)).error).toMatchObject({code: "tool-call-loop"});
        expect(session.model.requests).toHaveLength(requests);
    });
});

// docs/specs/agent/conversation.md 验收 26、ui/agent-conversation-view.md 验收 56：轮用时只算各次运行“在跑”的区间（`runSpans()`）与这一轮的
// 交集，出错、被停止、被打断之后到继续之间的空档不在任何区间里。路径都用真内核；跟着帧的与按路径重建的结果一样（`expectConsistent`）。
describe("续跑的运行间空档（runSpans 与轮用时）", () => {
    let root = "";
    beforeAll(async () => {
        root = await createTestTmpRoot("nb-agent-ui", "idle-gap");
    });
    afterAll(async () => {
        if (root !== "") await rm(root, {recursive: true, force: true});
    });

    const registry = createAgentViewRegistry([{source: "builtin:tools", tools: builtinToolRenderers}]);
    /** 工具跑的时间：测试时钟不自己走，运行自己跑的时间都由它推出来，断言才有非 0 的值可比。 */
    const WORK_MS = 5_000;
    const worker = (clock: TestClock): TestTool => ({id: "lab.work", execute: async () => {
        await clock.advance(WORK_MS);
        return "做完";
    }});
    const working = {tools: [{tool: "lab.work"}]};
    const HOST = {kind: "host" as const, source: {plugin: "lab.jobs", label: "后台任务"}};

    /** 宿主的接法：消息与区间都取自转录器，每一组各一轮；`running` 时按运行中算（now 取测试时钟）。 */
    const durations = (transcript: KernelTranscript, now: number, running = false): (number | null)[] => buildTurns({
        messages: transcript.messages(),
        runSpans: transcript.runSpans(),
        registry,
        run: {status: running ? "running" : "idle", phase: ""},
        history: {hasMore: false, loading: false, error: null},
        now,
    }).map((turn) => turn.metrics.durationMs);

    async function resume(session: TestSession): Promise<void> {
        const started = await session.raw.start({commandId: id()});
        if (!started.ok) throw new Error(started.code);
        await session.raw.waitRun(started.value.runId);
    }

    test("出错后继续：用时是接着跑的那次自己的时间，不含出错到继续之间的空档", async () => {
        const clock = createTestClock();
        await using session = await createTestSession({clock, tools: [worker(clock)]});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({fail: "network", message: "503"});
        await session.raw.waitRun(await send(session, "问"));
        await clock.advance(600_000);
        session.model.script(working, "接着答");
        await resume(session);
        stop();
        expect(durations(transcript, clock.now())).toEqual([WORK_MS]);
        expect(transcript.runSpans()).toHaveLength(2);
        await expectConsistent(session, transcript);
    });

    test("出错、手动压缩、继续：压缩不是这一轮在跑，用时只算两次对话运行各自的时间", async () => {
        // 压缩分隔线不切轮，三段仍是同一组；压缩的摘要请求可以很久，不能被求交集时算进这一轮。
        const clock = createTestClock();
        const SLOW_MS = 30_000;
        const slow: TestTool = {id: "lab.slow", execute: async () => {
            await clock.advance(SLOW_MS);
            return "做完";
        }};
        const slowSummary: CompactionMethodImpl = async (job) => {
            await clock.advance(SLOW_MS);
            return {method: job.method, firstKeptEntryId: null, replacement: "摘要", omitted: [], tokensBefore: job.tokens, tokensAfter: 1, details: {require: []}};
        };
        const profile = defineProfile({id: "lab.contrast", version: "1", name: "压缩", description: "压缩测试", system: "系统", compaction: {onThreshold: ["summarize"], onOverflow: ["summarize"]}}) as AnyProfile;
        await using session = await createTestSession({clock, tools: [slow], profile, compaction: {methods: {summarize: slowSummary}}});
        const {transcript, stop} = await follow(session.raw);
        const slowStep = {tools: [{tool: "lab.slow"}]};
        session.model.script(slowStep, {fail: "network", message: "503"});
        await session.raw.waitRun(await send(session, "问"));
        await clock.advance(600_000);
        const compacted = await session.raw.compact({commandId: id()});
        if (!compacted.ok) throw new Error(compacted.code);
        if (compacted.value.runId !== undefined) await session.raw.waitRun(compacted.value.runId);
        await clock.advance(300_000);
        session.model.script(slowStep, "接着答");
        await resume(session);
        stop();
        expect(splitIntoTurnGroups(transcript.messages() as MessageView[])).toHaveLength(1);
        // 三次运行：对话、压缩、对话；压缩那次不记区间。
        expect(transcript.runSpans()).toHaveLength(2);
        expect(durations(transcript, clock.now())).toEqual([2 * SLOW_MS]);
        await expectConsistent(session, transcript);
    });

    test("停止后继续：两次运行各自跑的时间之和", async () => {
        const clock = createTestClock();
        await using session = await createTestSession({clock, tools: [worker(clock)]});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({text: "半截", hold: true});
        const first = await send(session, "写");
        await waitUntil("第一次运行出了半截回复", () => transcript.messages().some((message) => message.kind === "assistant" && message.status === "streaming"));
        await clock.advance(2_000);
        await session.raw.abort({commandId: id()});
        await session.raw.waitRun(first);
        await clock.advance(300_000);
        session.model.script(working, "接着答");
        await resume(session);
        stop();
        expect(durations(transcript, clock.now())).toEqual([2_000 + WORK_MS]);
        await expectConsistent(session, transcript);
    });

    test("出错之后用户打了新话（新的一轮）：两轮各按自己的运行算", async () => {
        const clock = createTestClock();
        await using session = await createTestSession({clock, tools: [worker(clock)]});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({fail: "network", message: "503"});
        await session.raw.waitRun(await send(session, "问"));
        await clock.advance(600_000);
        session.model.script(working, "新话的回复");
        await session.raw.waitRun(await send(session, "换个问题"));
        stop();
        expect(durations(transcript, clock.now())).toEqual([0, WORK_MS]);
        await expectConsistent(session, transcript);
    });

    test("出错、提醒到达、再继续：提醒把一轮切成两组，接着跑的那一组的用时不被压成 0", async () => {
        const clock = createTestClock();
        await using session = await createTestSession({clock, tools: [worker(clock)]});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({fail: "network", message: "503"});
        await session.raw.waitRun(await send(session, "问"));
        await clock.advance(600_000);
        const sent = await session.raw.as(HOST).notice({commandId: id(), text: "提醒一下"});
        expect(sent.ok).toBe(true);
        await clock.advance(1_000);
        session.model.script(working, "接着答");
        await resume(session);
        stop();
        expect(splitIntoTurnGroups(transcript.messages() as MessageView[]).map((group) => group.map((message) => message.kind))).toEqual([["user", "error"], ["system"], ["assistant", "assistant"]]);
        expect(durations(transcript, clock.now())).toEqual([0, 0, WORK_MS]);
        await expectConsistent(session, transcript);
    });

    test("接着跑的那次运行在开出任何消息之前又被停止：更早的空档也不计", async () => {
        const clock = createTestClock();
        await using session = await createTestSession({clock, tools: [worker(clock)]});
        const {transcript, stop} = await follow(session.raw);
        session.model.script({text: "半截", hold: true});
        const first = await send(session, "问");
        await waitUntil("第一次运行出了半截回复", () => transcript.messages().some((message) => message.kind === "assistant" && message.status === "streaming"));
        await clock.advance(2_000);
        await session.raw.abort({commandId: id()});
        await session.raw.waitRun(first);
        await clock.advance(300_000);
        session.model.script({hold: true});
        const second = await session.raw.start({commandId: id()});
        if (!second.ok) throw new Error(second.code);
        // 模型已经收到请求、还没出任何字：停在这里，转录器里这次运行没有开出任何消息。
        await waitUntil("第二次运行的请求发出去了", () => session.model.requests.length === 2);
        await session.raw.abort({commandId: id()});
        await session.raw.waitRun(second.value.runId);
        await clock.advance(100_000);
        session.model.script(working, "好了");
        await resume(session);
        stop();
        expect(durations(transcript, clock.now())).toEqual([2_000 + WORK_MS]);
        await expectConsistent(session, transcript);
    });

    test("运行中：接着跑的那次自己的第一条回复落盘之前（还没有消息、或只有正在生成的那条），用时也不含空档", async () => {
        for (const reply of [{hold: true}, {text: "正在写的半截", hold: true}]) {
            const clock = createTestClock();
            await using session = await createTestSession({clock});
            const {transcript, stop} = await follow(session.raw);
            session.model.script({fail: "network", message: "503"});
            await session.raw.waitRun(await send(session, "问"));
            await clock.advance(600_000);
            session.model.script(reply);
            const started = await session.raw.start({commandId: id()});
            if (!started.ok) throw new Error(started.code);
            await waitUntil("接着跑的运行在跑", () => transcript.run().status === "running");
            if ("text" in reply) await waitUntil("出了半截回复", () => transcript.messages().at(-1)?.kind === "assistant");
            await clock.advance(WORK_MS);
            const spans = transcript.runSpans();
            expect(durations(transcript, clock.now(), true)).toEqual([WORK_MS]);
            // 区间没变时引用不变：消息流每个增量帧都重取。
            transcript.applyFrame({type: "tool", callId: "none", status: "success"});
            expect(transcript.runSpans()).toBe(spans);
            await session.raw.abort({commandId: id()});
            await session.raw.waitRun(started.value.runId);
            stop();
        }
    });

    test("回退到运行中途后接着跑：暂停的那段不计；重建（同一个转录器重读路径）结果不变，全新打开的读不到 runResumed、暂停算在内", async () => {
        const clock = createTestClock();
        await using session = await createTestSession({clock, tools: [worker(clock)]});
        const {transcript, stop} = await follow(session.raw);
        session.model.script("答一", working, "答二");
        await session.say("第一问");
        await session.say("第二问");
        const step = (await session.raw.rewindTargets()).filter((target) => target.kind === "after-step").at(-1)!;
        expect((await session.raw.rewind({commandId: id(), to: step.id})).ok).toBe(true);
        const length = (await session.raw.path()).length;
        await waitUntil("回退后的路径读回来了", () => transcript.pathIds().length === length);
        await clock.advance(600_000);
        // 接着跑的那次自己有两步、每步 WORK_MS：每个路径事件都在断开点之后，重复断开会让区间叠起来。
        session.model.script(working, working, "重答二");
        await resume(session);
        stop();
        // 回退前这次运行跑了一步，接着跑又两步。
        const WHOLE = 3 * WORK_MS;
        expect(durations(transcript, clock.now())).toEqual([0, WHOLE]);
        transcript.applyPath(await session.raw.path());
        expect(durations(transcript, clock.now())).toEqual([0, WHOLE]);
        // 已知限制（ui/agent-conversation-view.md 验收 56）：接着跑之后才打开的窗口读不到 `runResumed`（会话级事件，路径上没有），分不出暂停。
        // 限制修掉之后这一行应改成 WHOLE。
        const fresh = await rebuilt(session.raw);
        expect(durations(fresh, clock.now())).toEqual([0, WHOLE + 600_000]);
    });

    test("runResumed 按运行对：别的运行的 runResumed 不把这次运行断开，这次运行自己的才断", () => {
        // 真内核里运行一个接一个，别的运行的 runResumed 不会落进这次运行两个路径事件之间；这里手写事件把它放进去，钉住按 runId 对的合同。
        const path = [
            {id: "p1", seq: 1, at: 0, parent: null, scope: "path", kind: "ctrl", type: "runStarted", data: {runId: "a"}},
            {id: "p2", seq: 2, at: 100, parent: "p1", scope: "path", kind: "ctrl", type: "turnStarted", data: {turnId: "t"}},
            {id: "p3", seq: 3, at: 400, parent: "p2", scope: "path", kind: "ctrl", type: "turnEnded", data: {turnId: "t", reason: "completed"}},
            {id: "p4", seq: 4, at: 400, parent: "p3", scope: "path", kind: "ctrl", type: "runEnded", data: {runId: "a", reason: "completed"}},
        ];
        const resumed = (runId: string, at: number) => ({id: `r-${runId}-${String(at)}`, seq: 10 + at, at, scope: "session", kind: "ctrl", type: "runResumed", data: {runId}});

        const foreign = createKernelTranscript();
        foreign.applyEvent(resumed("b", 300));
        foreign.applyPath(path);
        expect(foreign.runSpans()).toEqual([{from: 0, to: 400}]);

        const own = createKernelTranscript();
        own.applyEvent(resumed("a", 300));
        own.applyPath(path);
        expect(own.runSpans()).toEqual([{from: 0, to: 100}, {from: 300, to: 400}]);

        // 两个运行的 runResumed 都在这个空档里，本运行自己的比别的运行的早：按运行对，不取最晚的那一条。
        const both = createKernelTranscript();
        both.applyEvent(resumed("a", 200));
        both.applyEvent(resumed("b", 300));
        both.applyPath(path);
        expect(both.runSpans()).toEqual([{from: 0, to: 100}, {from: 200, to: 400}]);
    });

    /** nb-harness 的崩溃夹具（子进程停在工具执行中，父进程 `kill -9`）；与 `control.test.ts` 的“崩溃与恢复”同一个夹具。 */
    const fixture = join(dirname(fileURLToPath(import.meta.resolve("@notnotype/nb-harness/package.json"))), "tests/kernel/fixtures/crash-session.ts");
    async function crash(dirName: string): Promise<{store: {root: string}; open: string}> {
        const dir = join(root, dirName);
        const child = Bun.spawn(["bun", fixture, dir, "in-tool"], {stdout: "pipe", stderr: "inherit"});
        try {
            const reader = child.stdout.getReader();
            let text = "";
            while (!text.includes("\n")) {
                const {value, done} = await reader.read();
                if (done) throw new Error(`the child exited before announcing: ${text}`);
                text += new TextDecoder().decode(value);
            }
            const [what, sessionId] = text.trim().split(" ");
            expect(what).toBe("started");
            return {store: {root: dir}, open: sessionId!};
        } finally {
            child.kill(9);
            await child.exited;
        }
    }

    test("进程被 kill -9 之后重开再继续：空档从崩溃前最后一个事件起算，不从重开补写的收口批起算", async () => {
        // 子进程的时钟没走，崩溃前所有事件的时间都是起点；父进程先推进再重开，补写的整批事件都是重开那一刻。
        const clock = createTestClock();
        const crashedAt = clock.now();
        const crashed = await crash("kill-9");
        await clock.advance(600_000);
        await using session = await createTestSession({...crashed, clock, tools: [{id: "lab.block", execute: () => "x"}, {id: "lab.never", execute: () => "y"}]});
        const {transcript, stop} = await follow(session.raw);
        expect(transcript.continuable()).toBe("interrupted");
        await clock.advance(100_000);
        session.model.script("接着答");
        const started = await session.raw.start({commandId: id()});
        if (!started.ok) throw new Error(started.code);
        await session.raw.waitRun(started.value.runId);
        stop();
        // 子进程的时钟没走：崩溃前的运行从起点到起点。补写的收口批是重开那一刻，取它的话第一段会是 600_000。
        expect(transcript.runSpans()).toEqual([{from: crashedAt, to: crashedAt}, {from: crashedAt + 700_000, to: crashedAt + 700_000}]);
        expect(durations(transcript, clock.now())).toEqual([0]);
        await expectConsistent(session, transcript);
    });

    test("优雅关闭（closeSession）后重开再继续：关闭时在跑的运行以 aborted 收口（不是 interrupted），收口时间就是关闭那一刻，工具等待的那段算运行自己的时间，空档只算关闭之后", async () => {
        // 关闭会话时要中止正在执行的工具：这个工具听中止信号，不像 blockingTool 那样等放行。
        let toolStarted!: () => void;
        const running = new Promise<void>((resolve) => (toolStarted = resolve));
        const waiting: TestTool = {id: "lab.block", execute: (_args, context) => new Promise<string>((_resolve, reject) => {
            toolStarted();
            context.signal.addEventListener("abort", () => reject(new Error("aborted")), {once: true});
        })};
        await using session = await createTestSession({tools: [waiting]});
        session.model.script({tools: [{tool: "lab.block"}]});
        void send(session, "写");
        await running;
        await session.clock.advance(120_000);
        await session.reopen();
        const {transcript, stop} = await follow(session.raw);
        await session.clock.advance(10_000);
        session.model.script("接着答");
        const started = await session.raw.start({commandId: id()});
        if (!started.ok) throw new Error(started.code);
        await session.raw.waitRun(started.value.runId);
        stop();
        // 关闭那一刻是第一次运行的结束：工具等的那 120 秒算它自己的时间，关闭之后的 10 秒是空档。
        expect(durations(transcript, session.clock.now())).toEqual([120_000]);
        await expectConsistent(session, transcript);
    });
});

describe("F1 乐观消息与快照队列收敛", () => {
    test("queued: true 的在途乐观消息在快照已含同 commandId 时自动撤掉并由排队区展示；markOptimisticPending 可把 unknown 复位为 pending", () => {
        const transcript = createKernelTranscript();
        transcript.addOptimistic({id: "opt-q", commandId: "cmd-q", text: "排队话", timestamp: 1, queued: true});
        transcript.addOptimistic({id: "opt-m", commandId: "cmd-m", text: "合并话", timestamp: 2});
        expect(transcript.hasOptimistic("opt-q")).toBe(true);
        transcript.markOptimisticUnknown("opt-q");
        expect((transcript.messages()[0] as {delivery?: string}).delivery).toBe("unknown");
        transcript.markOptimisticPending("opt-q");
        expect((transcript.messages()[0] as {delivery?: string}).delivery).toBe("pending");

        transcript.applySnapshot({
            head: 1,
            buffer: [
                {id: "b-host", commandId: "cmd-host", mode: "followup", state: "ready", input: {text: "宿主话"}, by: {kind: "host", source: {plugin: "p", label: "系统"}}},
                {id: "b-q", commandId: "cmd-q", mode: "followup", state: "ready", input: {text: "排队话"}},
                {id: "b-m", commandId: "cmd-m", mode: "followup", state: "ready", input: {text: "合并话"}},
            ],
        });
        expect(transcript.hasOptimistic("opt-q")).toBe(false);
        expect(transcript.hasOptimistic("opt-m")).toBe(true);
        expect(transcript.queue().map((item) => item.text)).toEqual(["宿主话", "排队话"]);
    });
});
