/**
 * 外部调用的执行与审批（docs/specs/agent/external.md）：`nbook.agent/external` 与 `externalAgentKey` 的 `call` 都到这里。
 *
 * 不改内核运行循环，也不另写工具执行：同一个工具的外部调用与模型调用走同一个包装与提供方（`AgentTools.create`），参数校验、读写等级与
 * 结果归一用 nb-harness 公开的 `kernel/tool-call`，与内核同一份实现。服务端不存调用结果、不按调用号去重：重发由写入层按请求
 * id `agent:<会话>:<invocation>` 去重，`invocation` 是 `<外部会话>:<callId>`，所以两个会话用同一个调用号也不撞。
 */

import type {ApproveHook, JsonValue, ModelCaller, ToolContext, ToolDeclaration, ToolEffect, ToolImage, ToolSessionContext} from "@notnotype/nb-harness/kernel/contracts";
import {normalizeToolResult, toolArgumentProblems, toolEffect, toolInfo} from "@notnotype/nb-harness/kernel/tool-call";

import type {SettingsService} from "nbook/shared/settings";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

import type {ExternalCallChat} from "../../shared/contracts";
import {CALL_ID_PATTERN, externalProblem, RESULT_HEAD_BYTES, RESULT_LIMIT_BYTES} from "../../shared/external";
import {agentSettings} from "../../shared/settings";
import {sessionArtifacts} from "../resources";
import type {AgentTools, ExternalTool} from "../tools";
import type {ApprovalEnd, ApprovalRequest, ExternalApprovals} from "./approvals";
import {ExternalCallCancelled, SessionLock} from "./lock";
import type {ExternalSessions, SessionLease} from "./sessions";
import {isExternalSessionId} from "./sessions";
import {headOf, notApprovedText, resentText} from "./text";

export interface ExternalCallOptions {
    readonly sessions: ExternalSessions;
    readonly tools: AgentTools;
    readonly settings: SettingsService;
    readonly files: WorkspaceFiles;
    /** 与会话里的工具调用同一个审批钩子（permissions.md 输出 31）。 */
    readonly approve: ApproveHook;
    readonly approvals: ExternalApprovals;
    /** 拍下内置文件写入工具的目标文件指纹，供审批等待结束、真正执行前检测并发外部改动。 */
    readonly fileBaseline?: (context: ToolSessionContext, toolId: string, args: Readonly<Record<string, unknown>>, signal: AbortSignal) => Promise<string | null>;
    /** 排障诊断（info 级）：只在放行写调用并执行完时记一条，不含参数与结果。 */
    readonly record: (event: string, message: string, data: Readonly<Record<string, unknown>>) => void;
    /** warn 级：声明了 `external` 却不满足开放判据。 */
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

export interface CallInput {
    readonly session: string;
    readonly callId: string;
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
    /** 用同一个调用号再发一次：上一次可能已经执行过。 */
    readonly resend?: true;
    readonly chat?: ExternalCallChat;
}

export interface CallOutput {
    readonly status: "ok" | "error";
    readonly code?: string;
    readonly text: string;
    readonly details?: unknown;
    readonly effect: ToolEffect;
    readonly truncated?: true;
    readonly artifact?: string;
    /** 工具交回的图片；远程合同不带它。 */
    readonly images?: readonly ToolImage[];
}

export type CallOutcome =
    | {readonly ok: true; readonly value: CallOutput}
    | {readonly ok: false; readonly code: "not-external-session" | "external-disabled" | "invalid-call-id" | "not-external-tool" | "call-cancelled" | "agent-stopping"};

export interface CallOptions {
    readonly signal: AbortSignal;
    /** 开始等用户批准时调一次。 */
    readonly onWaiting?: () => void;
    /** 等到了结局时调一次，在执行（或交回失败）之前。`tool` 是工具 id。 */
    readonly onApprovalEnded?: (tool: string, end: ApprovalEnd) => void;
}

/** 一轮（取锁到放锁）的结局：有了结果，或要先问用户。 */
type Round = {readonly kind: "done"; readonly outcome: CallOutcome} | {readonly kind: "ask"; readonly request: ApprovalRequest};

/** 外部会话的审批模式没有 `auto`，判定走不到审批模型（permissions.md 输出 31）。 */
const NO_MODEL = new Proxy({}, {get: () => {
    throw new Error("external calls are never reviewed by a model");
}}) as ModelCaller;

export class ExternalCalls {
    /** 每个外部会话一把读写锁；空闲后从表里摘掉。 */
    readonly #locks = new Map<string, SessionLock>();

    constructor(private readonly options: ExternalCallOptions) {}

    /** 外部能调的工具：声明了 `external` 且满足开放判据。 */
    openTools(): readonly ExternalTool[] {
        return this.options.tools.externalTools().filter((tool) => externalProblem(tool.declaration) === null);
    }

    /** 按名字找一个开放的工具：完整 id、交给服务商的名字或 `对象.方法`；不开放或名字对应不止一个都找不到。 */
    find(name: string): ExternalTool | undefined {
        const matches = this.options.tools.externalTools().filter((tool) => tool.names.includes(name));
        if (matches.length !== 1) return undefined;
        const tool = matches[0]!;
        const problem = externalProblem(tool.declaration);
        if (problem !== null) {
            this.options.report("external-unsupported", `${tool.id} is marked external but cannot be called externally: ${problem}`, {tool: tool.id, problem});
            return undefined;
        }
        return tool;
    }

    /**
     * 外部调用的入口。要问用户的调用走两轮：第一轮在锁里判出要问，放掉锁等应答，免得一张没人理的卡挡住这个会话后面的调用；批准后
     * 重新排队，轮到时把开关与工具再核对一遍才执行。
     *
     * 会话锁按调用到达的先后排队：到达时只做不用等的判断（开关、调用号、会话 id 的形状、工具名），
     * 之后立刻入队，读会话头、激活提供方这些要等的前奏都放在拿到锁之后。否则先到的写调用会因为它的插件还没激活，
     * 被后到、已激活插件的调用抢在前面。
     *
     * 代价：会话不存在或不归外部会话时，调用也要先过这把锁才得到 `not-external-session`。锁按会话 id 分，不存在的会话上
     * 没有别的持有者，不会白等；存在的外部会话上，这样的调用只会是持有它的句柄的客户端自己发的。
     */
    async call(input: CallInput, options: CallOptions): Promise<CallOutcome> {
        let round = await this.#round(input, options.signal, false, null);
        let staleAttempts = 0;
        while (round.kind === "ask") {
            options.onWaiting?.();
            const end = await this.options.approvals.request(round.request, options.signal);
            options.onApprovalEnded?.(round.request.tool, end);
            if (end.kind !== "allowed") return this.#notApproved(round.request, input, end);
            const expectedBaseline = end.baseline ?? round.request.baseline ?? null;
            staleAttempts += 1;
            if (staleAttempts > 3) {
                return {
                    ok: true,
                    value: {
                        status: "error",
                        code: "edit-stale",
                        text: `The target file of ${input.tool} kept changing on disk while waiting for approval; the write was aborted to avoid overwriting concurrent edits.`,
                        effect: round.request.effect,
                    },
                };
            }
            round = await this.#round(input, options.signal, true, expectedBaseline);
        }
        return round.outcome;
    }

    /** 取锁、校验、判定，能执行的当场执行。`approved`：用户已经批准，但若等待期间目标文件已被改写则重新出卡确认最新差异。 */
    async #round(input: CallInput, signal: AbortSignal, approved: boolean, expectedBaseline: string | null): Promise<Round> {
        const done = (outcome: CallOutcome): Round => ({kind: "done", outcome});
        const checked = await this.#check(input);
        if (!checked.ok) return done(checked);
        const {tool} = checked;
        const release = await this.#enter(input.session, tool.declaration.concurrency ?? "exclusive", signal);
        if (release === null) return done({ok: false, code: "call-cancelled"});
        try {
            const held = await this.options.sessions.lease(input.session);
            if (!held.ok) return done(held);
            try {
                return await this.#run(held.lease, tool, input, signal, approved, expectedBaseline);
            } finally {
                held.lease.release();
            }
        } finally {
            release();
            this.#forget(input.session);
        }
    }

    /** 不用排队的检查。 */
    async #check(input: CallInput): Promise<{readonly ok: true; readonly tool: ExternalTool} | Extract<CallOutcome, {ok: false}>> {
        if (!this.options.settings.get(agentSettings.settings.externalCalls)) return {ok: false, code: "external-disabled"};
        if (!CALL_ID_PATTERN.test(input.callId)) return {ok: false, code: "invalid-call-id"};
        if (!isExternalSessionId(input.session)) return {ok: false, code: "not-external-session"};
        const tool = this.find(input.tool);
        if (tool === undefined) {
            // 没有这个工具不用排队，但会话不合格要先说（校验顺序：会话归属在工具之前）。
            const held = await this.options.sessions.lease(input.session);
            if (!held.ok) return held;
            held.lease.release();
            return {ok: false, code: "not-external-tool"};
        }
        return {ok: true, tool};
    }

    /** 入队取锁；排队时（含到达时已取消）被取消得 null，空锁当场摘掉。 */
    async #enter(session: string, mode: "shared" | "exclusive", signal: AbortSignal): Promise<(() => void) | null> {
        try {
            return await this.#lock(session).acquire(mode, signal);
        } catch (error) {
            this.#forget(session);
            if (error instanceof ExternalCallCancelled) return null;
            throw error;
        }
    }

    async #run(lease: SessionLease, tool: ExternalTool, input: CallInput, signal: AbortSignal, approved: boolean, expectedBaseline: string | null): Promise<Round> {
        const failed = (code: string, text: string): Round => ({kind: "done", outcome: {ok: true, value: {status: "error", code, text, effect}}});
        // 先激活提供方：读写等级可能由实现按参数求（`varies`），没激活时算出来的是声明里最保守的那个。激活失败交给包装，执行时得 `tool-unavailable`。
        await this.options.tools.current(tool.id).catch(() => null);
        const declaration = this.options.tools.declarationFor(tool.id, lease.context);
        // 工具在 find 与这里之间被撤回（插件停用）：与没有这个工具一样。
        if (declaration === undefined) return {kind: "done", outcome: {ok: false, code: "not-external-tool"}};
        const problems = toolArgumentProblems(declaration.parameters, input.args);
        const effect = toolEffect(declaration, input.args);
        if (problems !== null) return failed("invalid-arguments", `Invalid arguments for ${input.tool}: ${problems}`);
        if (input.resend === true && tool.declaration.external === "once") {
            return failed("resend-refused", `${input.tool} was not run: this call repeats an earlier call id, and running ${input.tool} twice could change the content twice. Read the content back first. If the earlier call did not take effect, call ${input.tool} again as a new call, without the old call id.`);
        }
        if (!approved) {
            const verdict = await this.#judge(lease, declaration, input, effect, signal);
            if (verdict.kind === "denied") {
                if (signal.aborted) return {kind: "done", outcome: {ok: false, code: "call-cancelled"}};
                return input.resend === true && effect !== "read" ? failed("unknown-outcome", resentText(input.tool, verdict.text)) : failed(verdict.code, verdict.text);
            }
            if (verdict.kind === "ask") return verdict;
        } else if (expectedBaseline !== null && this.options.fileBaseline !== undefined) {
            const currentBaseline = await this.options.fileBaseline(lease.context, declaration.id, input.args, signal).catch(() => null);
            if (currentBaseline !== null && currentBaseline !== expectedBaseline) {
                return {
                    kind: "ask",
                    request: {
                        session: lease.session,
                        client: this.options.sessions.clientOf(lease.session) ?? "",
                        ...(input.chat === undefined ? {} : {chat: input.chat}),
                        project: lease.context.project === undefined ? null : await this.options.sessions.project(lease.context.project),
                        callId: input.callId,
                        tool: declaration.id,
                        args: input.args,
                        effect,
                        reason: "等待批准期间目标文件已被修改，请核对最新差异后再批准",
                        remember: false,
                        baseline: currentBaseline,
                    },
                };
            }
        }
        const output = await this.#execute(lease, tool, declaration, input, signal, effect);
        if (effect !== "read") {
            this.options.record("agent.external-call", `external call ${tool.id} finished with ${output.status}`, {session: lease.session, tool: tool.id, callId: input.callId, status: output.status, ...(output.code === undefined ? {} : {code: output.code})});
        }
        return {kind: "done", outcome: {ok: true, value: output}};
    }

    /** 与内核的 `judge` 同一个钩子、同样的失败处理：钩子抛错只拒绝这一次调用（`intercept-failed`）。 */
    async #judge(lease: SessionLease, declaration: ToolDeclaration, input: CallInput, effect: ToolEffect, signal: AbortSignal): Promise<{readonly kind: "allowed"} | {readonly kind: "denied"; readonly code: string; readonly text: string} | Extract<Round, {kind: "ask"}>> {
        const {session, context} = lease;
        const remembered = this.options.approvals.remembered(session);
        try {
            // 外部会话没有扩展状态：`read` 什么都读不到，所以也没有 Agent 模式的闸门。
            const verdict = await this.options.approve({id: input.callId, tool: declaration.id, args: input.args}, {
                tool: toolInfo(declaration),
                effect,
                mode: this.options.settings.get(agentSettings.settings.externalApprovalMode),
                readOnly: false,
                remembered: remembered.tools,
                rememberedRules: remembered.rules,
            }, {signal, sessionId: session, context, model: NO_MODEL, read: () => undefined});
            if (verdict.verdict === "allow") return {kind: "allowed"};
            if (verdict.verdict === "deny") {
                const reason = verdict.rejection.params?.reason;
                return {kind: "denied", code: verdict.rejection.code, text: `The call to ${input.tool} was denied (${verdict.rejection.code}).${typeof reason === "string" ? ` ${reason}` : ""}`};
            }
            const baseline = this.options.fileBaseline === undefined
                ? null
                : await this.options.fileBaseline(context, declaration.id, input.args, signal).catch(() => null);
            return {kind: "ask", request: {
                session,
                client: this.options.sessions.clientOf(session) ?? "",
                ...(input.chat === undefined ? {} : {chat: input.chat}),
                project: context.project === undefined ? null : await this.options.sessions.project(context.project),
                callId: input.callId,
                tool: declaration.id,
                args: input.args,
                effect,
                ...(verdict.reason === undefined ? {} : {reason: verdict.reason}),
                ...(verdict.cause === undefined ? {} : {cause: verdict.cause as JsonValue}),
                ...(verdict.remember === undefined ? {} : {remember: verdict.remember as JsonValue}),
                ...(baseline === null ? {} : {baseline}),
            }};
        } catch (error) {
            if (!signal.aborted) this.options.report("external-approval-failed", `the approval hook threw for ${declaration.id}; the external call is denied: ${error instanceof Error ? error.message : String(error)}`, {session, tool: declaration.id});
            return {kind: "denied", code: "intercept-failed", text: `The call to ${input.tool} was denied because approval failed.`};
        }
    }

    /** 等用户但没有得到批准。重发的写入不能说“没有执行”：上一次可能已经写了，换成不确定的结果。 */
    #notApproved(request: ApprovalRequest, input: CallInput, end: Exclude<ApprovalEnd, {kind: "allowed"}>): CallOutcome {
        const {code, text} = notApprovedText(input.tool, end);
        const error = (code: string, text: string): CallOutcome => ({ok: true, value: {status: "error", code, text, effect: request.effect}});
        if (input.resend === true && request.effect !== "read") return error("unknown-outcome", resentText(input.tool, text));
        if (code === "call-cancelled" || code === "agent-stopping" || code === "external-disabled") return {ok: false, code};
        return error(code, text);
    }

    async #execute(lease: SessionLease, tool: ExternalTool, declaration: ToolDeclaration, input: CallInput, signal: AbortSignal, effect: ToolEffect): Promise<CallOutput> {
        const context: ToolContext = {
            signal,
            callId: input.callId,
            invocation: `${lease.session}:${input.callId}`,
            sessionId: lease.session,
            initial: undefined,
            // 外部会话没有日志上的扩展状态；没有 ask、invoke、within（开放判据已排除需要它们的工具）。
            read: () => undefined,
            leafMoves: 0,
        };
        let output: CallOutput;
        let encoded: number;
        let images: readonly ToolImage[] | undefined;
        try {
            const result = normalizeToolResult(await lease.wrapper(tool.id).execute(input.args, context), `tool ${declaration.id}`);
            const code = result.code ?? (result.status === "denied" ? "denied" : undefined);
            output = {status: result.status === undefined || result.status === "ok" ? "ok" : "error", ...(code === undefined ? {} : {code}), text: result.text, ...(result.details === undefined ? {} : {details: result.details}), effect};
            images = result.images;
            // 编码也在 try 里：`details` 里放了循环引用或 BigInt 的工具，写入多半已经发生，不能让它变成链路错误而不是一次工具失败。
            encoded = Buffer.byteLength(JSON.stringify(output), "utf8");
        } catch (error) {
            // 与内核同码（`tool-threw`），外部 Agent 看到的失败码与应用内一致。
            output = {status: "error", code: "tool-threw", text: `Tool ${declaration.id} failed: ${error instanceof Error ? error.message : String(error)}`, effect};
            encoded = Buffer.byteLength(JSON.stringify(output), "utf8");
        }
        const limited = await this.#limit(lease, output, encoded);
        return images === undefined || images.length === 0 ? limited : {...limited, images};
    }

    /** 编码后超过上限：全文存成产物，`text` 只留开头，`details` 去掉。 */
    async #limit(lease: SessionLease, output: CallOutput, encoded: number): Promise<CallOutput> {
        if (encoded <= RESULT_LIMIT_BYTES) return output;
        const full = output.details === undefined ? output.text : `${output.text}\n\n--- details ---\n${JSON.stringify(output.details)}`;
        const saved = await sessionArtifacts(this.options.files, lease.context).save("external-result", (sink) => sink.write(new TextEncoder().encode(full)));
        if (!saved.ok) this.options.report("external-artifact-failed", `could not save an oversized external result: ${saved.code}`, {session: lease.session, code: saved.code});
        const {details: _dropped, ...rest} = output;
        return {...rest, text: headOf(output.text, RESULT_HEAD_BYTES), truncated: true, ...(saved.ok ? {artifact: saved.value.address} : {})};
    }

    #lock(session: string): SessionLock {
        let lock = this.#locks.get(session);
        if (lock === undefined) this.#locks.set(session, (lock = new SessionLock()));
        return lock;
    }

    /** 此刻留在表里的会话锁数（测试用：空闲与取消之后应当为 0）。 */
    get lockCount(): number {
        return this.#locks.size;
    }

    #forget(session: string): void {
        const state = this.#locks.get(session)?.state;
        if (state !== undefined && state.shared === 0 && !state.exclusive && state.waiting === 0) this.#locks.delete(session);
    }
}
