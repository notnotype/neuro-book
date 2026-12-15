/**
 * 外部调用的执行（`nbook.agent/external` 的 `call` 与 `tools`）。设计见 w00035 t01 的 plan/external.md“外部调用”。
 *
 * 不改内核运行循环，也不另写工具执行：同一个工具的外部调用与模型调用走同一个包装与提供方（`AgentTools.create`），参数校验、读写等级与
 * 结果归一用 nb-harness 公开的 `kernel/tool-call`，与内核同一份实现。服务端不存调用结果、不按调用号去重：重发由写入层按请求
 * id `agent:<会话>:<invocation>` 去重，`invocation` 是 `<外部会话>:<callId>`，所以两个会话用同一个调用号也不撞。
 */

import type {ToolContext, ToolDeclaration, ToolEffect} from "@notnotype/nb-harness/kernel/contracts";
import {normalizeToolResult, toolArgumentProblems, toolEffect} from "@notnotype/nb-harness/kernel/tool-call";

import type {SettingsService} from "nbook/shared/settings";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

import {CALL_ID_PATTERN, externalProblem, RESULT_HEAD_BYTES, RESULT_LIMIT_BYTES} from "../../shared/external";
import {agentSettings} from "../../shared/settings";
import {sessionArtifacts} from "../resources";
import type {AgentTools, ExternalTool} from "../tools";
import {ExternalCallCancelled, SessionLock} from "./lock";
import type {ExternalSessions, SessionLease} from "./sessions";

export interface ExternalCallOptions {
    readonly sessions: ExternalSessions;
    readonly tools: AgentTools;
    readonly settings: SettingsService;
    readonly files: WorkspaceFiles;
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
}

export interface CallOutput {
    readonly status: "ok" | "error";
    readonly code?: string;
    readonly text: string;
    readonly details?: unknown;
    readonly effect: ToolEffect;
    readonly truncated?: true;
    readonly artifact?: string;
}

export type CallOutcome =
    | {readonly ok: true; readonly value: CallOutput}
    | {readonly ok: false; readonly code: "not-external-session" | "external-disabled" | "invalid-call-id" | "not-external-tool" | "call-cancelled"};

/** 一次放行判定的输入（`admitExternal`）。 */
export interface ExternalAdmission {
    readonly session: string;
    readonly tool: string;
    readonly callId: string;
    readonly effect: ToolEffect;
    readonly args: Readonly<Record<string, unknown>>;
}

/**
 * 外部调用的放行出口：第一版恒放行。以后接审批（ADE）时只改这里，合同不变；放行之后才取会话锁、执行工具。
 */
export function admitExternal(_call: ExternalAdmission): {readonly ok: true} {
    return {ok: true};
}

/** 前 `limit` 个字节，退到完整字符的边界（UTF-8 的后续字节是 `10xxxxxx`）。 */
function headOf(text: string, limit: number): string {
    const bytes = new TextEncoder().encode(text);
    if (bytes.length <= limit) return text;
    let end = limit;
    while (end > 0 && (bytes[end]! & 0xc0) === 0x80) end -= 1;
    return new TextDecoder().decode(bytes.subarray(0, end));
}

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

    async call(input: CallInput, signal: AbortSignal): Promise<CallOutcome> {
        if (!this.options.settings.get(agentSettings.settings.externalCalls)) return {ok: false, code: "external-disabled"};
        if (!CALL_ID_PATTERN.test(input.callId)) return {ok: false, code: "invalid-call-id"};
        const held = await this.options.sessions.lease(input.session);
        if (!held.ok) return held;
        const {lease} = held;
        try {
            return await this.#run(lease, input, signal);
        } finally {
            lease.release();
        }
    }

    async #run(lease: SessionLease, input: CallInput, signal: AbortSignal): Promise<CallOutcome> {
        const tool = this.find(input.tool);
        if (tool === undefined) return {ok: false, code: "not-external-tool"};
        // 先激活提供方：读写等级可能由实现按参数求（`varies`），没激活时算出来的是声明里最保守的那个。激活失败交给包装，执行时得 `tool-unavailable`。
        await this.options.tools.current(tool.id).catch(() => null);
        const declaration = this.options.tools.declarationFor(tool.id, lease.context);
        // 工具在 find 与这里之间被撤回（插件停用）：与没有这个工具一样。
        if (declaration === undefined) return {ok: false, code: "not-external-tool"};
        const problems = toolArgumentProblems(declaration.parameters, input.args);
        const effect = toolEffect(declaration, input.args);
        if (problems !== null) return {ok: true, value: {status: "error", code: "invalid-arguments", text: `Invalid arguments for ${input.tool}: ${problems}`, effect}};
        admitExternal({session: lease.session, tool: tool.id, callId: input.callId, effect, args: input.args});
        const release = await this.#lock(lease.session).acquire(declaration.concurrency, signal).catch((error: unknown) => {
            if (error instanceof ExternalCallCancelled) return null;
            throw error;
        });
        if (release === null) return {ok: false, code: "call-cancelled"};
        try {
            const output = await this.#execute(lease, tool, declaration, input, signal, effect);
            if (effect !== "read") {
                this.options.record("agent.external-call", `external call ${tool.id} finished with ${output.status}`, {session: lease.session, tool: tool.id, callId: input.callId, status: output.status, ...(output.code === undefined ? {} : {code: output.code})});
            }
            return {ok: true, value: output};
        } finally {
            release();
            this.#forget(lease.session);
        }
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
        let status: "ok" | "error";
        let code: string | undefined;
        let text: string;
        let details: unknown;
        try {
            const result = normalizeToolResult(await lease.wrapper(tool.id).execute(input.args, context), `tool ${declaration.id}`);
            status = result.status === undefined || result.status === "ok" ? "ok" : "error";
            code = result.code ?? (result.status === "denied" ? "denied" : undefined);
            text = result.text;
            details = result.details;
        } catch (error) {
            status = "error";
            code = "tool-failed";
            text = `Tool ${declaration.id} failed: ${error instanceof Error ? error.message : String(error)}`;
        }
        const output: CallOutput = {status, ...(code === undefined ? {} : {code}), text, ...(details === undefined ? {} : {details}), effect};
        return this.#limit(lease, output, details);
    }

    /** 编码后超过上限：全文存成产物，`text` 只留开头，`details` 去掉。 */
    async #limit(lease: SessionLease, output: CallOutput, details: unknown): Promise<CallOutput> {
        if (Buffer.byteLength(JSON.stringify(output), "utf8") <= RESULT_LIMIT_BYTES) return output;
        const full = details === undefined ? output.text : `${output.text}\n\n--- details ---\n${JSON.stringify(details)}`;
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

    #forget(session: string): void {
        const state = this.#locks.get(session)?.state;
        if (state !== undefined && state.shared === 0 && !state.exclusive && state.waiting === 0) this.#locks.delete(session);
    }
}
