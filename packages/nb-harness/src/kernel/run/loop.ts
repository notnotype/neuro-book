/**
 * 运行循环（提案第 1 节的运行图）。循环在队列之外：每次写日志都把写入交给队列并等它完成；等模型、等工具的时候不占队列。
 *
 * 边界（每次模型请求之前）按这个顺序：外部事实 → 工具集比对（必需工具、`toolsAnnounced`）→ 解析模型 →
 * 估算与压缩（运行中受理的 `compact`、超过阈值）→ 待发的提醒与 steer 全部取走 → 交结果的提醒 → 视图、模型拦截链、`modelStarted`。
 * 取走放在压缩之后：边界上的压缩不会把这一次刚取的提醒与插话压进摘要（runtime.md 输出 28、113）。
 * 服务商报溢出时压缩后把同一请求再发一次，每次请求最多一次。压缩本身由 `session/` 注入（`RunHost.compaction`）。
 *
 * 收口：任何一步出错或被中止，都写 `turnEnded`、`runEnded`。决定收口之后，还在跑的模型链与工具链再写日志都得
 * `RunStoppedError`（`writes.ts`）；收口前先等队列里已经交出去的写入写完，再看有没有发出了没结果的模型请求。
 * 收口批由 `RunHost.settle` 在单写者队列的一项里组好写下（`settle.ts`）；回复没有工具调用时“还有没有可取的、要不要收口”
 * 也在那一项里判断（runtime.md 输出 7、104）。写日志本身失败（句柄损坏）时什么都写不了，由 `RunControl` 在内存里把运行标为结束。
 */

import {replyText} from "../api/index.js";
import type {ApproveHook, EventData, JsonValue, KernelEvents, ModelCaller, ModelInfoLookup, ModelInfo, ModelPort, ReplyEvent, Resources, RetryPolicy, RetryWait, ToolDeclaration, ToolInfo} from "../api/index.js";
import type {EventDraft, SessionCore} from "../dispatch/core.js";
import {LogBrokenError} from "../dispatch/core.js";
import {writeAndReact, type ReactHost} from "../dispatch/reactions.js";
import type {ViewEnvironment} from "../extension/ctx.js";
import {requestEffort, type RequestEffort} from "../api/reasoning.js";
import {computeRequest} from "../view/request.js";
import {failureDrafts} from "./chain.js";
import {byField} from "./input.js";
import {callModel, modelCaller, type ModelCallHost} from "./model-call.js";
import type {Interactions} from "./interaction.js";
import {backoffDelay, EMPTY_REPLY_RETRIES, isEmptyReply, NO_RETRY, nextTimeouts, retryDelay, retryProgress} from "./retry.js";
import {readyEntries, takeInputDrafts, type SettleRequest} from "./settle.js";
import {emptyTurnDraft, hasWake, opensEmptyTurn} from "./wake.js";
import {toolInfo} from "./tool-call.js";
import {ABORT_GRACE_MS, runTools, type ToolBox} from "./tools.js";
import {ctrl, interrupting, RunStoppedError} from "./writes.js";

export interface RunHost {
    readonly core: SessionCore;
    readonly react: ReactHost;
    readonly models: ModelPort;
    readonly box: ToolBox;
    readonly resources: Resources;
    readonly approve: ApproveHook;
    readonly interactions: Interactions;
    readonly compaction: RunCompaction;
    /** 运行中受理的 `compact` 的要求：到下一个边界做，取走即清空。 */
    takeCompactRequests(): readonly string[][];
    environment(model: ModelInfo, tools: readonly ToolInfo[]): ViewEnvironment;
    /** 必需工具缺失：会话进只读直到重开（runtime.md 输出 15）。 */
    markReadOnly(code: "tools-missing"): void;
    /** 运行阶段变了（推状态帧用）。 */
    phase(phase: "requesting" | "streaming" | "tools" | "compacting", request: number | null): void;
    readonly retry?: () => RetryPolicy;
    /** 在等重发（推状态帧用）。 */
    retrying(wait: RetryWait | null): void;
    /** 收口那一项（只在队列项里调用）：组收口批、写下、翻转空闲（`RunControl.settleIn`）。 */
    settle(input: SettleRequest): Promise<void>;
    /** 推迟的指令开运行之前要查的（runtime.md 输出 104）。 */
    readonly checks: {closed(): boolean; reassemblyPending(): boolean; startProblem(): string | null};
}

export interface ActiveRun {
    readonly runId: string;
    readonly controller: AbortController;
    /** 只压缩的运行（空闲时受理的 `compact`）：这次运行只做一次压缩。 */
    readonly compact?: {readonly require: readonly string[]};
}

/** 一次压缩的结果（`compaction/compact.ts` 的 `CompactOutcome`；循环不依赖 `compaction/`，只看这几样）。 */
export type CompactOutcome = {readonly ok: true} | {readonly ok: false; readonly code: "disabled" | "nothing-to-compact" | "compaction-failed" | "aborted"};

/** `session/` 接进来的压缩（runtime.md 输出 46–52）。 */
export interface RunCompaction {
    /** 当前上下文的 token 估算与这个模型的触发点。 */
    estimate(): number;
    trigger(model: ModelInfo): number;
    run(args: {reason: "threshold" | "overflow" | "manual"; require: readonly string[]; environment: ViewEnvironment; tools: readonly ToolDeclaration[]; model: string; reasoning: RequestEffort; signal: AbortSignal; write: (drafts: EventDraft[]) => Promise<unknown>; caller: ModelCaller; modelInfo: ModelInfoLookup; contextWindow: number}): Promise<CompactOutcome>;
}

/** 取走缓冲区里全部就绪的 steer：按入队顺序，每条 `inputConsumed` 加一条 `steer`（runtime.md 输出 28）。 */
function takeSteerDrafts(core: SessionCore, runId: string, boundary: string, taken: ReadonlySet<string>): EventDraft[] {
    return readyEntries(core.session.kernel.buffer).filter((item) => item.mode === "steer" && !taken.has(item.id)).flatMap((item): EventDraft[] => {
        const {text, payload, attachments} = item.input;
        return [
            {type: "inputConsumed", kind: "ctrl", scope: "session", data: {id: item.id, runId}},
            {type: "steer", kind: "conv", scope: "path", data: {text, ...(payload === undefined ? {} : {payload: payload as JsonValue}), ...(attachments === undefined ? {} : {attachments: attachments as unknown as JsonValue}), queued: item.id, ...byField(item.by), ...(item.commandId === undefined ? {} : {commandId: item.commandId}), boundary} as JsonValue},
        ];
    });
}

/** 取走全部待发的提醒：按发出的先后，一条 `noticeTaken` 加每条一个 `hostNotice`（runtime.md 输出 113）。 */
function takeNoticeDrafts(core: SessionCore, runId: string, boundary: string): EventDraft[] {
    const notices = core.session.kernel.notices;
    if (notices.length === 0) return [];
    return [
        {type: "noticeTaken", kind: "ctrl", scope: "session", data: {ids: notices.map((notice) => notice.id), runId}},
        ...notices.map((notice): EventDraft => ({type: "hostNotice", kind: "conv", scope: "path", data: {queued: notice.id, by: notice.by as unknown as JsonValue, text: notice.text, boundary}})),
    ];
}

/**
 * 一个边界取走的东西：待发的提醒与就绪的插话，同一个写入批、带同一个 `boundary`（runtime.md 输出 113）。
 * 写入的先后就是请求里的先后：位置章让一轮还没回复时它们排在新话前面，之后排在最后一步之后；已写下的块不再重排。
 * `taken`：同一批里已经取走、开了这一轮的话（预览两轮之间时的第一条），不再当插话取。
 */
export function takeBoundaryDrafts(core: SessionCore, runId: string, taken: ReadonlySet<string> = new Set()): EventDraft[] {
    const boundary = core.newId();
    const notices = takeNoticeDrafts(core, runId, boundary);
    const steers = takeSteerDrafts(core, runId, boundary, taken);
    // Profile 的 `queue.order` 定两者的先后（输出 113），缺省提醒在前；只定写入的先后，渲染按路径先后，不重排。
    const order = (core.assembly.profile as {queue?: {order?: readonly string[]}}).queue?.order;
    return order?.[0] === "steer" ? [...steers, ...notices] : [...notices, ...steers];
}

/** 这一轮里这个扩展已经写过几条 continued（按路径事实计数，压缩切掉早先的步也不变）。 */
const continuedSoFar = (core: SessionCore, extension: string): number => core.leafState.kernel.continued[extension] ?? 0;

const conv = (type: keyof KernelEvents, data: object): EventDraft => ({type, kind: "conv", scope: "path", data: data as JsonValue});

/** 工具集变了给模型的提醒文字：新增、去掉、改了版本的。 */
/** 模型看得到的工具：只走代码的（声明带 `global`）不进请求、不进 Profile 看到的工具列表（runtime.md 输出 93）。 */
function offeredTools(tools: readonly ToolDeclaration[]): ToolDeclaration[] {
    return tools.filter((tool) => tool.global === undefined);
}

function toolsChangedText(before: readonly {id: string; version: string}[], after: readonly {id: string; version: string}[]): string {
    const was = new Map(before.map((tool) => [tool.id, tool.version]));
    const now = new Map(after.map((tool) => [tool.id, tool.version]));
    const added = after.filter((tool) => !was.has(tool.id)).map((tool) => tool.id);
    const removed = before.filter((tool) => !now.has(tool.id)).map((tool) => tool.id);
    const changed = after.filter((tool) => was.has(tool.id) && was.get(tool.id) !== tool.version).map((tool) => tool.id);
    const parts = [
        added.length === 0 ? null : `added: ${added.join(", ")}`,
        removed.length === 0 ? null : `removed: ${removed.join(", ")}`,
        changed.length === 0 ? null : `updated: ${changed.join(", ")}`,
    ].filter((part) => part !== null);
    return `<system-reminder>\nThe available tools have changed (${parts.join("; ")}).\n</system-reminder>`;
}

const RESULT_REQUESTED = "<system-reminder>\nWhen the work is done, call the yield tool alone to hand back the result.\n</system-reminder>";
const RESULT_NUDGE = "You stopped without calling yield. Call yield now to hand back the result.";
const EMPTY_REPLY_NUDGE = "Your last reply was empty. Continue the task, or give your final answer.";

/** 跑一次运行，直到写下 `runEnded`。只有写日志失败会以 `LogBrokenError` 拒绝。 */
export async function runLoop(host: RunHost, run: ActiveRun): Promise<void> {
    const {core} = host;
    const signal = run.controller.signal;
    let stopped = false;
    const write = (drafts: EventDraft[]) => core.queue.run(() => writeAndReact(core, drafts, host.react, signal));
    /** 给模型链、工具链用：收口之后再写就拒绝。 */
    const guardedWrite = (drafts: EventDraft[]) => (stopped ? Promise.reject(new RunStoppedError(`writing ${drafts.map((draft) => draft.type).join(", ")}`)) : write(drafts));
    const end = async (reason: "completed" | "error" | "aborted", data: Omit<EventData<KernelEvents["runEnded"]>, "runId">, drafts: EventDraft[] = []) => {
        stopped = true;
        await core.queue.drain();
        // 进程收尾的中止按 interrupted 收口（与重开时的恢复一致）：轮、运行与发出没回复的模型请求都改记 interrupted。
        const interrupted = reason === "aborted" && interrupting(signal);
        const turnReason = interrupted ? "interrupted" : reason;
        const runData = interrupted ? {...data, reason: "interrupted" as const} : data;
        const before = interrupted ? drafts.map((draft) => (draft.type === "modelFailed" ? {...draft, data: {...(draft.data as object), kind: "interrupted"} as JsonValue} : draft)) : drafts;
        // 发出没回复的模型请求（各种用途）逐个结算；收口批里已经写了失败的不重复。
        const failedAlready = new Set(before.filter((draft) => draft.type === "modelFailed").map((draft) => (draft.data as {request: number}).request));
        const kind = interrupted ? "interrupted" : reason === "aborted" ? "aborted" : "local";
        const settleOpen = core.leafState.kernel.openRequests.filter((request) => !failedAlready.has(request)).map((request) => ctrl("modelFailed", {request, kind}));
        const turn = core.leafState.kernel.history.current;
        const {reason: endReason, ...rest} = runData;
        await core.queue.run(() => host.settle({reason: endReason, data: rest, before: [...settleOpen, ...before, ...(turn === null ? [] : [ctrl("turnEnded", {turnId: turn.id, reason: turnReason})])]}));
    };
    const abortedNow = new Promise<"aborted">((resolve) => {
        if (signal.aborted) resolve("aborted");
        else signal.addEventListener("abort", () => resolve("aborted"), {once: true});
    });
    /**
     * 中止之后再等模型端口交回，宽限期与工具相同（runtime.md 输出 9）：端口按 `aborted` 交回的半截回复与用量记进
     * `modelFailed`，界面已经推出去的文字刷新后还在、花掉的用量也有记录。宽限期过了仍没交回才直接收口。
     */
    const withAbortGrace = async <T>(work: Promise<T>): Promise<T | "aborted"> => {
        const first = await Promise.race([work, abortedNow]);
        if (first !== "aborted") return first;
        const timer = new AbortController();
        const graceOver = core.clock.wait(ABORT_GRACE_MS, timer.signal).then(() => "aborted" as const, () => "aborted" as const);
        try {
            return await Promise.race([work.catch(() => "aborted" as const), graceOver]);
        } finally {
            timer.abort();
        }
    };
    let nudged = false;
    /** 这次请求因为溢出压缩过一次：再溢出就收口（每次请求最多重发一次）。 */
    let overflowRetried = false;
    /** 这次请求连续重发了几次（输出 62），有一条回复写下后清零。 */
    let retries = 0;
    /** 这次请求因为空回复重发了几次（输出 69）。 */
    let emptyRetries = 0;
    /**
     * 连续首事件超时了几次（输出 62）。别的失败、空回复重发、溢出压缩后的重发与写下回复都清零：这三处的重发不经下面
     * 普通可重发失败的出口，漏掉一处清零就会把不连续的超时算成连续。
     */
    let firstEventTimeouts = 0;
    /** 写下失败、等够时间。等完回到循环顶部：中止检查、插话、设置都在下一次请求之前生效（输出 66）。 */
    const failAndWait = async (drafts: EventDraft[], wait: RetryWait): Promise<void> => {
        await write(drafts);
        host.retrying(wait);
        // 等待只会因中止而失败，循环顶部会收口。
        await core.clock.wait(wait.resumeAt - core.clock.now(), signal).catch(() => undefined);
    };
    const modelInfo: ModelInfoLookup = (options) => {
        const found = host.models.resolve({settings: core.session.kernel.core, purpose: options.sessionModel === true ? "turn" : "compaction", profile: core.assembly.profile.id, ...(options.role === undefined ? {} : {role: options.role})});
        return found.ok ? {contextWindow: found.info.contextWindow, ...(found.info.maxOutput === undefined ? {} : {maxOutput: found.info.maxOutput})} : null;
    };
    const modelHostFor = (environment: ViewEnvironment): ModelCallHost & {resolve: Parameters<typeof modelCaller>[0]["resolve"]} => ({
        core,
        resources: host.resources,
        environment: () => environment,
        write: guardedWrite,
        streaming: (request) => host.phase("streaming", request),
        ...(host.retry === undefined ? {} : {retry: host.retry}),
        retrying: (wait) => host.retrying(wait),
        resolve: (purpose, role) => host.models.resolve({settings: core.session.kernel.core, purpose, profile: core.assembly.profile.id, ...(role === undefined ? {} : {role})}),
    });
    try {
        if (run.compact !== undefined) {
            // 只压缩的运行：做一次压缩就收口（runtime.md 输出 52）。
            host.phase("compacting", null);
            // 压缩前的请求按会话的模型算，就地压缩的前缀才和对话请求相同。对话模型不可用时按压缩的模型算（受理时已查过它）：
            // 就地方法这时解析不到模型而失败，换下一个（runtime.md 输出 52）。
            const session = host.models.resolve({settings: core.session.kernel.core, purpose: "turn", profile: core.assembly.profile.id});
            const resolution = session.ok ? session : host.models.resolve({settings: core.session.kernel.core, purpose: "compaction", profile: core.assembly.profile.id});
            if (!resolution.ok) return await end("error", {reason: "error", error: {kind: "local", code: resolution.code}});
            const tools = offeredTools(host.box.current());
            const environment = host.environment(resolution.info, tools.map(toolInfo));
            const outcome = await Promise.race([host.compaction.run({reason: "manual", require: run.compact.require, environment, tools, model: resolution.info.id, reasoning: requestEffort(core.session.kernel.core.effort, resolution), signal, write: guardedWrite, caller: modelCaller(modelHostFor(environment), signal, session.ok ? {resolution: session, effort: requestEffort(core.session.kernel.core.effort, session)} : undefined), modelInfo, contextWindow: resolution.info.contextWindow}), abortedNow]);
            if (outcome === "aborted") return await end("aborted", {reason: "aborted"});
            if (outcome.ok) return await end("completed", {reason: "completed"});
            if (outcome.code === "aborted" || signal.aborted) return await end("aborted", {reason: "aborted"});
            return await end("error", {reason: "error", error: {kind: "local", code: outcome.code === "nothing-to-compact" ? "compaction-failed" : outcome.code === "disabled" ? "compaction-failed" : outcome.code}});
        }
        // 运行进来时没有进行中的一轮（唤起开的运行、在两轮之间接着跑的运行，runtime.md 输出 114）：在一个队列项里依次看——有就绪
        // 的话，取第一条开一轮（待发的提醒在第一个边界随它带上、排在它前面）；否则有带唤起的待发提醒，或这次运行是用户开的、又有
        // 待发的提醒，开一轮没有输入的；都没有就收口、不发请求。唤起的提醒在这之前被撤回或取消、只剩不带唤起的，这次唤起就不发
        // 请求。取与收口在同一个队列项里（输出 104），停止受理之后不再取（输出 30）。
        if (core.leafState.kernel.history.current === null) {
            const opened = await core.queue.run(async (): Promise<"taken" | "ended" | "aborted"> => {
                if (signal.aborted) return "aborted";
                const next = readyEntries(core.session.kernel.buffer)[0];
                if (next !== undefined) {
                    await writeAndReact(core, takeInputDrafts(next, core.newId(), run.runId), host.react, signal);
                    return "taken";
                }
                if (opensEmptyTurn(core.session.kernel.notices, core.leafState.kernel.runBy)) {
                    await writeAndReact(core, [emptyTurnDraft(core)], host.react, signal);
                    return "taken";
                }
                stopped = true;
                await host.settle({reason: "completed", data: {}, before: []});
                return "ended";
            });
            if (opened === "ended") return;
            if (opened === "aborted") return await end("aborted", {reason: "aborted"});
        }
        for (;;) {
            if (signal.aborted) return await end("aborted", {reason: "aborted"});
            // 边界第 1 步：运行中到达的外部事实，按到达顺序写入；写的途中又到的，同一个边界里接着写。
            for (let batches = core.takeInbox(); batches.length > 0; batches = core.takeInbox()) {
                for (const drafts of batches) await write(drafts);
            }

            // 边界第 2 步：工具集。必需工具缺失时收口；与路径上告诉过模型的不同就重新告诉它。
            const tools = host.box.current();
            const offered = offeredTools(tools);
            await host.box.retire(tools);
            const required = (core.assembly.profile as {tools?: {required?: readonly string[]}}).tools?.required ?? [];
            const missing = required.filter((id) => !tools.some((tool) => tool.id === id));
            if (missing.length > 0) {
                host.markReadOnly("tools-missing");
                core.diagnostics.add({code: "tools-missing", entry: "host", subject: "required", params: {missing: missing.join(", ")}, message: `required tools are missing: ${missing.join(", ")}; the session is read-only until it is reopened`, hint: "check the tool ids in the Profile's tools.required, or make the host declare them"}, core.head);
                return await end("error", {reason: "error", error: {kind: "local", code: "tools-missing"}});
            }
            const announced = tools.map((tool) => ({id: tool.id, version: tool.version, ...(tool.global === undefined ? {} : {code: true as const})})).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
            const last = core.leafState.kernel.announced;
            if (last === null) await write([ctrl("toolsAnnounced", {tools: announced})]);
            else if (JSON.stringify(last) !== JSON.stringify(announced)) {
                // 只走代码的工具照样记进 toolsAnnounced（回退时照样比对），但不写进给模型的提醒：模型调不到它们（runtime.md 输出 93）。
                const visible = (list: readonly {id: string; version: string; code?: true}[]) => list.filter((tool) => tool.code !== true).map(({id, version}) => ({id, version}));
                const before = visible(last);
                const after = visible(announced);
                await write(JSON.stringify(before) === JSON.stringify(after) ? [ctrl("toolsAnnounced", {tools: announced})] : [ctrl("toolsAnnounced", {tools: announced}), conv("notice", {code: "tools-changed", text: toolsChangedText(before, after)})]);
            }

            host.phase("requesting", null);
            const resolution = host.models.resolve({settings: core.session.kernel.core, purpose: "turn", profile: core.assembly.profile.id});
            if (!resolution.ok) return await end("error", {reason: "error", error: {kind: "local", code: resolution.code}});
            const environment = host.environment(resolution.info, offered.map(toolInfo));

            // 边界第 3 步：解析模型。第 4 步：运行中受理的 compact，或估算超过触发点，先压缩再算请求。失败只留诊断，请求照发。
            const requested = host.takeCompactRequests();
            const trigger = host.compaction.trigger(resolution.info);
            if (requested.length > 0 || (trigger !== Number.POSITIVE_INFINITY && host.compaction.estimate() > trigger)) {
                host.phase("compacting", null);
                // 和中止赛跑：不理会信号的压缩方法或放回内容的回调挡不住中止（runtime.md 输出 51）；收口之后它们的写入被拒绝。
                const outcome = await Promise.race([host.compaction.run({reason: requested.length > 0 ? "manual" : "threshold", require: requested.flat(), environment, tools: offered, model: resolution.info.id, reasoning: requestEffort(core.session.kernel.core.effort, resolution), signal, write: guardedWrite, caller: modelCaller(modelHostFor(environment), signal, {resolution, effort: requestEffort(core.session.kernel.core.effort, resolution)}), modelInfo, contextWindow: resolution.info.contextWindow}), abortedNow]);
                if (outcome === "aborted" || (!outcome.ok && (outcome.code === "aborted" || signal.aborted))) return await end("aborted", {reason: "aborted"});
                host.phase("requesting", null);
            }

            // 边界第 5 步：待发的提醒与运行中到达的 steer 全部取走，进当前这一轮。放在压缩之后：这一次刚取的不会被边界上的
            // 压缩压进摘要（runtime.md 输出 28、113）。在队列项里读、看中止：停止受理之后到这一项的不再取（输出 30）。
            await core.queue.run(async () => {
                if (signal.aborted) return;
                const taken = takeBoundaryDrafts(core, run.runId);
                if (taken.length > 0) await writeAndReact(core, taken, host.react, signal);
            });
            if (signal.aborted) return await end("aborted", {reason: "aborted"});

            // 边界第 6 步：会话要求交回结果时，第一轮开头告诉模型调用 yield。
            if (core.header.result !== undefined && !core.leafState.kernel.resultRequested) await write([conv("notice", {code: "result-requested", text: RESULT_REQUESTED})]);
            const computed = computeRequest({
                assembly: core.assembly,
                state: core.stateAt(),
                environment,
                purpose: "turn",
                model: resolution.info.id,
                reasoning: requestEffort(core.session.kernel.core.effort, resolution),
                tools: offered,
                cache: core.view,
                checks: core.dev,
                inactive: (extension) => core.excludedFromView(extension),
            });
            for (const {error, ...problem} of computed.problems) core.diagnostics.add({...problem, ...(error === undefined ? {} : {cause: error})}, core.head);
            if (!computed.ok) {
                if (computed.reason === "request-invalid") return await end("error", {reason: "error", error: {kind: "local", code: "request-invalid"}});
                const profile = core.assembly.profile.id;
                return await end("error", {reason: "error", error: {kind: "local", code: "profile-failed"}}, [ctrl("extensionFailed", {extension: profile, entry: computed.entry, code: computed.code})]);
            }

            const modelHost = modelHostFor(environment);
            const called = await withAbortGrace(callModel(modelHost, resolution, computed.request, signal));
            if (called === "aborted") return await end("aborted", {reason: "aborted"});
            const {response, request} = called;
            const modelFailures = failureDrafts(core, "intercept.model", called.failures);
            // 拦截层在发出请求之前就交回了（没写 modelStarted）：没有可结算的请求。
            if (signal.aborted && !core.leafState.kernel.openRequests.includes(request)) return await end("aborted", {reason: "aborted"}, modelFailures);
            if (response.stopReason === "error" || response.stopReason === "aborted") {
                const aborted = response.stopReason === "aborted" || signal.aborted;
                const failureData = {
                    request,
                    kind: aborted ? "aborted" : (response.error?.kind ?? "provider"),
                    ...(response.error?.code === undefined ? {} : {code: response.error.code}),
                    ...(response.error?.status === undefined ? {} : {status: response.error.status}),
                    ...(response.error?.message === undefined ? {} : {message: response.error.message}),
                    ...(response.content.length === 0 ? {} : {partial: response.content}),
                    usage: response.usage,
                };
                const failure = ctrl("modelFailed", failureData);
                if (aborted) return await end("aborted", {reason: "aborted"}, [...modelFailures, failure]);
                if (response.error?.kind === "context_overflow" && !overflowRetried && (core.assembly.profile as {compaction?: unknown}).compaction !== false) {
                    // 溢出：记下这次失败的请求，按溢出的顺序压缩，成功就把请求再发一次（runtime.md 输出 50）。
                    await write([...modelFailures, failure]);
                    host.phase("compacting", null);
                    const outcome = await Promise.race([host.compaction.run({reason: "overflow", require: [], environment, tools: offered, model: resolution.info.id, reasoning: requestEffort(core.session.kernel.core.effort, resolution), signal, write: guardedWrite, caller: modelCaller(modelHost, signal, {resolution, effort: requestEffort(core.session.kernel.core.effort, resolution)}), modelInfo, contextWindow: resolution.info.contextWindow}), abortedNow]);
                    if (outcome === "aborted") return await end("aborted", {reason: "aborted"});
                    if (outcome.ok) {
                        overflowRetried = true;
                        firstEventTimeouts = 0;
                        continue;
                    }
                    if (outcome.code === "aborted" || signal.aborted) return await end("aborted", {reason: "aborted"});
                    return await end("error", {reason: "error", error: {kind: "context_overflow", ...(response.error.code === undefined ? {} : {code: response.error.code})}});
                }
                const policy = host.retry?.() ?? NO_RETRY;
                const delayMs = retryDelay(response, retries, policy, firstEventTimeouts);
                if (delayMs !== null) {
                    retries += 1;
                    firstEventTimeouts = nextTimeouts(response, firstEventTimeouts);
                    const progress = retryProgress(response, retries, firstEventTimeouts, policy);
                    await failAndWait([...modelFailures, ctrl("modelFailed", {...failureData, retry: {...progress, delayMs}})], {...progress, resumeAt: core.clock.now() + delayMs});
                    continue;
                }
                return await end("error", {reason: "error", error: {kind: response.error?.kind ?? "provider", ...(response.error?.code === undefined ? {} : {code: response.error.code})}}, [...modelFailures, failure]);
            }
            const policy = host.retry?.() ?? NO_RETRY;
            if (policy.maxRetries > 0 && isEmptyReply(response)) {
                // 空回复不写成回复（输出 69）。原样重发多半还是空的，所以带一句提醒。
                const emptyData = {request, kind: "provider" as const, code: "empty-reply", ...(response.content.length === 0 ? {} : {partial: response.content}), usage: response.usage};
                const max = Math.min(EMPTY_REPLY_RETRIES, policy.maxRetries);
                if (emptyRetries >= max) return await end("error", {reason: "error", error: {kind: "provider", code: "empty-reply"}}, [...modelFailures, ctrl("modelFailed", emptyData)]);
                const delayMs = backoffDelay(emptyRetries);
                emptyRetries += 1;
                firstEventTimeouts = 0;
                await failAndWait([...modelFailures, ctrl("modelFailed", {...emptyData, retry: {attempt: emptyRetries, max, delayMs}}), conv("continued", {text: EMPTY_REPLY_NUDGE, by: "core", count: continuedSoFar(core, "core") + 1})], {attempt: emptyRetries, max, resumeAt: core.clock.now() + delayMs});
                continue;
            }
            overflowRetried = false;
            retries = 0;
            emptyRetries = 0;
            firstEventTimeouts = 0;
            const replied = await write([...modelFailures, {type: "assistant", kind: "conv", scope: "path", data: {
                request,
                content: response.content,
                toolCalls: response.toolCalls,
                stopReason: response.stopReason,
                usage: response.usage,
                model: response.model,
                ...(response.origin === undefined ? {} : {origin: response.origin}),
                ...(computed.request.effort === undefined ? {} : {effort: computed.request.effort}),
                ...(response.responseId === undefined ? {} : {responseId: response.responseId}),
            } as unknown as JsonValue}]);

            if (response.toolCalls.length > 0) {
                host.phase("tools", request);
                const reply = replied.events.find((event) => event.type === "assistant") as ReplyEvent;
                const outcome = await runTools({
                    core,
                    box: host.box,
                    resources: host.resources,
                    approve: host.approve,
                    interactions: host.interactions,
                    model: modelCaller(modelHost, signal),
                    environment: () => environment,
                    write: guardedWrite,
                }, reply, tools, signal);
                if (outcome.finished !== null) {
                    // 收尾：结果、turnEnded、runEnded 同一个写入批，写下即结束（runtime.md 输出 26）。
                    stopped = true;
                    const finished = outcome.finished;
                    await core.queue.run(() => {
                        const turn = core.leafState.kernel.history.current;
                        return host.settle({reason: "finished", data: {result: {via: "tool", tool: finished.tool, value: finished.value, valid: true}}, before: [...outcome.drafts, ...(turn === null ? [] : [ctrl("turnEnded", {turnId: turn.id, reason: "completed"})])]});
                    });
                    return;
                }
                if (signal.aborted) return await end("aborted", {reason: "aborted"}, outcome.drafts);
                await write(outcome.drafts);
                continue;
            }
            // 回复已经写下；反应期间被中止的，这一轮以 aborted 收口（不再请求，也不提交成 completed）。
            if (signal.aborted) return await end("aborted", {reason: "aborted"});
            if (replied.continues.length > 0) {
                // 扩展要求接着做（只在最终回复上）：每个请求写一条 continued，再请求一次。次数上限在 ctx.continue 里查过。
                // 同时有没取走的 steer 也先写 continued：下一个边界再取 steer，两者都进下一次请求。
                await write(replied.continues.map(({extension, text}) => conv("continued", {text, by: extension, count: continuedSoFar(core, extension) + 1})));
                continue;
            }
            // 看缓冲区与写下这一步在同一个队列项里（runtime.md 输出 7、104）：在它之前受理的话由这次运行处理。
            const next = await core.queue.run(async (): Promise<"continue" | "ended" | "aborted"> => {
                // 停止受理之后不再取话、不再开下一轮（输出 30）：交给中止的收口。
                if (signal.aborted) return "aborted";
                const ready = readyEntries(core.session.kernel.buffer);
                // 最终回复时还有就绪的 steer 或带唤起的待发提醒：这一轮接着请求，下一个边界取走它们（输出 28）。不带唤起的提醒
                // 不延长这一轮。
                if (ready.some((item) => item.mode === "steer") || hasWake(core.session.kernel.notices)) return "continue";
                const result = core.header.result;
                if (result !== undefined) {
                    // 会话要交回结果而模型没调用 yield（runtime.md 输出 27）：必需的先催一次。
                    if (result.mode === "required" && !nudged) {
                        nudged = true;
                        await writeAndReact(core, [conv("continued", {text: RESULT_NUDGE, by: "core", count: continuedSoFar(core, "core") + 1})], host.react, signal);
                        return "continue";
                    }
                    stopped = true;
                    const fallback = {via: "text" as const, value: replyText(response.content), valid: false};
                    const turn = core.leafState.kernel.history.current;
                    const turnEnded = turn === null ? [] : [ctrl("turnEnded", {turnId: turn.id, reason: "completed"})];
                    if (result.mode === "required") await host.settle({reason: "error", data: {error: {kind: "local", code: "result-missing"}, result: fallback}, before: turnEnded});
                    else await host.settle({reason: "completed", data: {result: fallback}, before: turnEnded});
                    return "ended";
                }
                const turn = core.leafState.kernel.history.current;
                const turnEnded = turn === null ? [] : [ctrl("turnEnded", {turnId: turn.id, reason: "completed"})];
                const followup = ready.find((item) => item.mode === "followup");
                if (followup === undefined) {
                    stopped = true;
                    await host.settle({reason: "completed", data: {}, before: turnEnded});
                    return "ended";
                }
                await writeAndReact(core, [...turnEnded, ...takeInputDrafts(followup, core.newId(), run.runId)], host.react, signal);
                return "continue";
            });
            if (next === "ended") return;
            if (next === "aborted") return await end("aborted", {reason: "aborted"});
        }
    } catch (error) {
        if (error instanceof LogBrokenError) throw error;
        // 内核自己的错：记诊断，按 internal 收口（写日志还能写的话）。
        core.diagnostics.add({code: "handler-threw", entry: "host", subject: "run-loop", message: "the run loop failed", cause: error}, core.head);
        // 收口批已经写下、是之后的反应出的错（例如插件停止时宿主的服务已经撤回）：一次运行只有一条 runEnded。
        if (core.leafState.kernel.run?.runId !== run.runId) return;
        stopped = true;
        await end("error", {reason: "error", error: {kind: "local", code: "internal"}});
    }
}
