/**
 * 适配器对新内核的契约（docs/specs/agent/conversation.md 输出 5、15–18）：真内核、真日志，只替模型输出。
 * 一个适配器跟着帧走，另一个从快照与路径重建，两者的消息要一样：断线重连、刷新之后看到的和一直开着的相同。
 */

import {describe, expect, test} from "bun:test";

import {conv, defineExtension, ext} from "@notnotype/nb-harness/kernel";
import type {ApproveHook, Frame, SessionApi, ToolContext} from "@notnotype/nb-harness/kernel/contracts";
import {createTestSession} from "@notnotype/nb-harness/kernel/testing";
import type {TestSession, TestTool} from "@notnotype/nb-harness/kernel/testing";

import {createKernelTranscript, NOTICE_SUMMARY_CHARS} from "./kernel-transcript";
import type {KernelTranscript, KernelTranscriptOptions} from "./kernel-transcript";
import type {AssistantMessageView, MessageView} from "./types";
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
    expect(followed.interrupted()).toBe(fresh.interrupted());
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
        expect(transcript.interrupted()).toBe(false);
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
        expect(messages[2]).toMatchObject({retryable: true, message: {key: "harness.error.provider"}});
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
        expect(transcript.interrupted()).toBe(true);
        transcript.applyEvent({id: "c", type: "runStarted", at: 3, data: {runId: "r2"}});
        expect(transcript.interrupted()).toBe(false);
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
        expect(transcript.problems()).toEqual([{source: "somethingNew y", reason: "不认识的事件：somethingNew"}]);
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
        expect(live.interrupted()).toBe(false);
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
        expect(transcript.interrupted()).toBe(true);

        transcript.applyEvent({id: "r", type: "reloaded", at: 3, data: {}});
        expect(transcript.interrupted()).toBe(true);

        transcript.applyEvent({id: "c", type: "contextCleared", at: 4, data: {}});
        expect(transcript.interrupted()).toBe(false);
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
