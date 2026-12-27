/**
 * 步骤执行器（docs/specs/workflow/host.md 输出 3、6、7、10）：
 * - 读写步骤时限、作品短租约（仅在 `withBook` 内持有）、持久化未决写围栏；
 * - 模型请求串行同步预占额度（防并行分支同拍越界）、有界重发（每次尝试均计入用量）、项目与角色隔离的固定 `promptCacheKey`；
 * - 实时流式增量经跨 chunk `<think>` 剥离器与 UTF-8 帧预算总线推送，重发时先发 `reset` 废弃半截旧流；
 * - 早停选稿（`sealSelection`）立即封闭新调度并中止全部在途分支，迟到回调只结算已发生用量、不覆盖选定快照。
 */

import {randomUUID} from "node:crypto";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {
    CoreSettings,
    ModelInfo,
    ModelPort,
    ModelRequest,
    ModelResponse,
    ToolDeclaration,
} from "@notnotype/nb-harness/kernel/contracts";
import type {WorkflowCandidateSnapshotRef} from "@notnotype/nb-workflow/protocol";

import type {ProjectsService} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {FlowError} from "../shared/contracts";
import type {
    CandidateSnapshotInput,
    FlowDefinition,
    FlowFindingInput,
    FlowModelReply,
    FlowModelRequest,
    JsonValue,
    ModelStepContext,
    StepContext,
} from "../shared/contracts";
import type {CallUsage} from "./store";
import {ThinkTagStreamStripper} from "./think-stripper";
import type {WorkflowStreamHub} from "./stream-hub";

export const STEP_TIMEOUT_MS = 120_000;
export const ABORT_GRACE_MS = 10_000;
const MAX_RESENDS = 2;
const RESEND_WAIT_MS = 1000;
const RESEND_WAIT_CAP_MS = 60_000;

export const PAUSED = "host:paused";
export const INTERRUPTED = "host:interrupted";
export const SELECTED = "host:selected";
const DETAIL_LIMIT = 8 * 1024;

const ANSWER_TOOL = `${descriptor.id}.answer`;
const SETTINGS: CoreSettings = {model: null, effort: null, approvalMode: "ask", readOnly: true};
const ORIGIN = {kind: "fixed", by: "kernel"} as const;

export interface StepServices {
    readonly clock: RuntimeClock;
    readonly projects: ProjectsService;
    readonly models: ModelPort | null;
}

export interface ExecutionHooks {
    /** 同步串行预占一次模型调用：越过 `calls` 或显式 `cost` 上限时立即抛 `FlowError("limit-reached")`。 */
    reserveCall(): void;
    closeCall(usage: CallUsage): void;
    writeStarted(key: string): void;
    writeSettled(key: string): void;
    currentUnsettledWriteKey(): string | null;
    putSnapshot(snapshot: CandidateSnapshotInput): WorkflowCandidateSnapshotRef | null;
    streamHub: WorkflowStreamHub;
}

export class Execution {
    readonly #id = randomUUID();
    #stopped: FlowError | null = null;
    #sealed = false;
    #unsettledWrite: Promise<unknown> | null = null;
    readonly #aborts = new Set<(reason: FlowError) => void>();

    constructor(
        readonly run: string,
        readonly project: string,
        readonly flow: FlowDefinition,
        private readonly hooks: ExecutionHooks,
    ) {}

    get id(): string {
        return this.#id;
    }

    get stopping(): boolean {
        return this.#stopped !== null;
    }

    get sealed(): boolean {
        return this.#sealed;
    }

    get unsettledWrite(): Promise<unknown> | null {
        return this.#unsettledWrite;
    }

    stop(code: typeof PAUSED | typeof INTERRUPTED | typeof SELECTED): void {
        if (code === SELECTED) {
            this.#sealed = true;
        }
        if (this.#stopped !== null) return;
        this.#stopped = new FlowError(code);
        for (const abort of [...this.#aborts]) abort(this.#stopped);
    }

    /** 原子早停选稿后封闭一切后续步骤与快照登记，并立即中止所有在途请求。 */
    sealSelection(): void {
        this.stop(SELECTED);
    }

    async step(services: StepServices, name: string, input: JsonValue, key: string): Promise<JsonValue> {
        if (this.#stopped !== null) throw this.#stopped;
        const step = this.flow.steps[name];
        if (step === undefined) throw new FlowError("step-failed", `the flow has no step "${name}"`);

        const previousUnsettled = this.hooks.currentUnsettledWriteKey();
        const reconcilingWriteKey =
            step.kind === "write" && previousUnsettled !== null && previousUnsettled === key
                ? previousUnsettled
                : null;
        if (step.kind === "write" && previousUnsettled !== null && previousUnsettled !== key) {
            throw new FlowError("busy", "a previous unsettled write step must reconcile before starting another write");
        }

        const controller = new AbortController();
        const abort = (reason: FlowError): void => controller.abort(reason);
        this.#aborts.add(abort);
        const cancelTimeout =
            step.kind === "model"
                ? () => undefined
                : services.clock.schedule(
                    () => abort(new FlowError("step-timeout", `step "${name}" took longer than ${String(STEP_TIMEOUT_MS)} ms`)),
                    STEP_TIMEOUT_MS,
                );
        const {signal} = controller;
        const startedAt = services.clock.now();

        this.hooks.streamHub.emit(this.run, {
            kind: "step",
            runId: this.run,
            stepKey: key,
            round: 0,
            state: step.kind === "model" && !("stream" in step) ? "preparing" : "preparing",
        });

        const baseContext: StepContext = {
            run: this.run,
            project: this.project,
            signal,
            key,
            execution: this.#id,
            reconcilingWriteKey,
            withBook: (use) => withLease(services.projects, this.project, signal, use),
            putSnapshot: async (snapshot) => {
                if (this.#sealed || this.#stopped !== null) {
                    throw this.#stopped ?? new FlowError(SELECTED);
                }
                const saved = this.hooks.putSnapshot(snapshot);
                if (saved === null) throw this.#stopped ?? new FlowError(SELECTED);
                return saved;
            },
            emitFinding: (finding: FlowFindingInput) => {
                if (this.#sealed) return;
                this.hooks.streamHub.emit(this.run, {
                    kind: "finding",
                    runId: this.run,
                    round: finding.round,
                    findingId: finding.findingId,
                    severity: finding.severity,
                    category: finding.category,
                    verified: finding.verified,
                    summary: finding.summary,
                    ...(finding.metadata === undefined ? {} : {metadata: finding.metadata}),
                });
            },
        };

        try {
            let work: Promise<JsonValue>;
            if (step.kind === "model") {
                const modelContext: ModelStepContext = {
                    ...baseContext,
                    resolveRole: (roles) => resolveRoles(services.models, this.flow.id, roles),
                    generate: (request) => this.#generate(services, key, request, signal),
                };
                work = step.run(input, modelContext);
            } else {
                if (step.kind === "write") {
                    this.hooks.writeStarted(key);
                }
                work = step.run(input, baseContext);
            }

            if (step.kind === "write") {
                let completedWithoutAbort = false;
                const tracked = work.then(
                    (val) => {
                        if (!signal.aborted && !this.#sealed) completedWithoutAbort = true;
                        return val;
                    },
                    (err) => {
                        if (!signal.aborted && !this.#sealed) completedWithoutAbort = true;
                        throw err;
                    },
                );
                const settled = tracked
                    .catch(() => undefined)
                    .finally(() => {
                        this.#unsettledWrite = null;
                        if (completedWithoutAbort) {
                            this.hooks.writeSettled(key);
                        }
                    });
                this.#unsettledWrite = settled;
                const value = await untilGivenUp(tracked, signal, services.clock);
                signal.throwIfAborted();
                this.hooks.streamHub.emit(this.run, {
                    kind: "step",
                    runId: this.run,
                    stepKey: key,
                    round: 0,
                    state: "succeeded",
                    durationMs: Math.max(0, services.clock.now() - startedAt),
                });
                return value;
            }

            const value = await untilGivenUp(work, signal, services.clock);
            signal.throwIfAborted();
            this.hooks.streamHub.emit(this.run, {
                kind: "step",
                runId: this.run,
                stepKey: key,
                round: 0,
                state: "succeeded",
                durationMs: Math.max(0, services.clock.now() - startedAt),
            });
            return value;
        } catch (error) {
            if (!this.#sealed) {
                this.hooks.streamHub.emit(this.run, {
                    kind: "step",
                    runId: this.run,
                    stepKey: key,
                    round: 0,
                    state: signal.aborted ? "skipped" : "failed",
                    durationMs: Math.max(0, services.clock.now() - startedAt),
                });
            }
            if (signal.aborted) throw signal.reason;
            throw coded(error);
        } finally {
            cancelTimeout();
            this.#aborts.delete(abort);
        }
    }

    async #generate(
        services: StepServices,
        stepKey: string,
        request: FlowModelRequest,
        signal: AbortSignal,
    ): Promise<FlowModelReply> {
        const candidateRoles = request.roles !== undefined && request.roles.length > 0
            ? request.roles
            : [request.role ?? "main"];
        const resolved = resolveRolesWithPort(services.models, this.flow.id, candidateRoles);
        if (!resolved.ok) throw new FlowError(resolved.code);

        const {role: resolvedRole, resolution} = resolved;
        const built = modelRequest(request, resolution.info.id, resolution.info.maxOutput);
        const cacheKey = `nb:wf:${this.project}:${this.flow.id}:${request.cacheScope ?? resolvedRole}`;
        const streamOpts = request.stream;
        const stripThink = streamOpts?.stripThinkTags !== false;

        let activeStream =
            streamOpts === undefined
                ? null
                : this.hooks.streamHub.openDeltaStream({
                    runId: this.run,
                    stepKey,
                    round: streamOpts.round ?? 0,
                    channel: streamOpts.channel ?? "main",
                    attemptId: `${this.#id}:0`,
                    streamId: `${stepKey}:0`,
                });

        try {
            for (let resends = 0; ; resends += 1) {
                signal.throwIfAborted();
                if (this.#sealed) throw this.#stopped ?? new FlowError(SELECTED);
                // 同步串行预占额度（无 await 间隙，彻底杜绝并行双尺争抢最后 1 次额度双发 HTTP）。
                this.hooks.reserveCall();

                if (resends > 0 && activeStream !== null) {
                    activeStream.reset("attempt_replaced", `${this.#id}:${String(resends)}`, `${stepKey}:${String(resends)}`);
                }
                const stripper = new ThinkTagStreamStripper();

                if (streamOpts !== undefined) {
                    this.hooks.streamHub.emit(this.run, {
                        kind: "step",
                        runId: this.run,
                        stepKey,
                        round: streamOpts.round ?? 0,
                        state: "streaming",
                        resolvedModel: resolution.info.id,
                    });
                }

                let response: ModelResponse;
                try {
                    response = await resolution.call(
                        built,
                        signal,
                        (delta) => {
                            if (activeStream === null || this.#sealed || signal.aborted) return;
                            if (delta.part !== "text" || delta.text === "") return;
                            const clean = stripThink ? stripper.push(delta.text) : delta.text;
                            if (clean !== "") activeStream.push(clean);
                        },
                        {session: cacheKey},
                    );
                } catch (error) {
                    this.hooks.closeCall({input: 0, cached: 0, output: 0, cost: null, complete: false});
                    throw error;
                }

                const {usage} = response;
                const cachedTokens = usage.cacheRead;
                this.hooks.closeCall({
                    input: usage.input + usage.cacheRead + usage.cacheWrite,
                    cached: cachedTokens,
                    output: usage.output,
                    cost: usage.cost,
                    complete: usage.complete,
                });

                signal.throwIfAborted();
                if (this.#sealed) throw this.#stopped ?? new FlowError(SELECTED);

                if (response.stopReason === "length" && request.returnOnLength !== true) {
                    throw new FlowError("model-length", "the reply hit the output limit");
                }
                if (response.stopReason !== "error" && response.stopReason !== "aborted") {
                    const rawText = response.content.map((block) => (block.kind === "text" ? block.text : "")).join("");
                    let finalText = rawText;
                    let thinkLeak = false;
                    if (stripThink) {
                        if (activeStream !== null) {
                            const tailResult = stripper.finish();
                            if (tailResult.tail !== "") activeStream.push(tailResult.tail);
                            activeStream.flush();
                        }
                        // 对完整文本用同一状态机统一清洗并核验是否存在未闭合/孤立 `<think>` 泄漏。
                        const fullStripper = new ThinkTagStreamStripper();
                        const body = fullStripper.push(rawText);
                        const end = fullStripper.finish();
                        finalText = body + end.tail;
                        thinkLeak = end.thinkLeak || /<\/?think\b/iu.test(finalText);
                    } else if (activeStream !== null) {
                        activeStream.flush();
                    }

                    return {
                        text: finalText,
                        answer: (response.toolCalls.find((call) => call.tool === ANSWER_TOOL)?.args as JsonValue | undefined) ?? null,
                        stopReason: response.stopReason,
                        thinkLeak,
                        resolvedRole,
                        resolvedModel: response.model || resolution.info.id,
                    };
                }

                const failure = response.error;
                const waitMs = Math.max(RESEND_WAIT_MS, failure?.retryAfterMs ?? 0);
                if (failure?.retryable !== true || resends >= MAX_RESENDS || waitMs > RESEND_WAIT_CAP_MS) {
                    throw new FlowError(`model-${(failure?.kind ?? "provider").replaceAll("_", "-")}`, failure?.message);
                }
                await sleep(services.clock, waitMs, signal);
            }
        } finally {
            activeStream?.close();
        }
    }
}

function resolveRolesWithPort(
    port: ModelPort | null,
    profile: string,
    roles: readonly string[],
):
    | {readonly ok: true; readonly role: string; readonly resolution: Extract<ReturnType<ModelPort["resolve"]>, {readonly ok: true}>}
    | {readonly ok: false; readonly code: string} {
    if (port === null) return {ok: false, code: "no-model"};
    let lastCode = "role-unbound";
    for (const role of roles) {
        const resolution = port.resolve({settings: SETTINGS, purpose: "background", profile, role});
        if (resolution.ok) return {ok: true, role, resolution};
        lastCode = resolution.code;
    }
    return {ok: false, code: lastCode};
}

function resolveRoles(
    port: ModelPort | null,
    profile: string,
    roles: readonly string[],
): {readonly ok: true; readonly role: string; readonly info: ModelInfo} | {readonly ok: false; readonly code: string} {
    const found = resolveRolesWithPort(port, profile, roles);
    return found.ok ? {ok: true, role: found.role, info: found.resolution.info} : found;
}

function modelRequest(request: FlowModelRequest, model: string, maxOutput: number | undefined): ModelRequest {
    const tool: ToolDeclaration | null =
        request.answer === undefined
            ? null
            : {
                id: ANSWER_TOOL,
                description: request.answer.description,
                parameters: request.answer.schema as unknown as {readonly [key: string]: JsonValue},
                provider: descriptor.id,
                version: descriptor.version,
                finish: true,
                concurrency: "exclusive",
                strict: false,
                effect: "read",
            };
    return {
        purpose: "background",
        model,
        params: {
            maxTokens: Math.min(request.maxTokens, maxOutput ?? Number.POSITIVE_INFINITY),
            cacheRetention: request.cacheRetention ?? "short",
            ...(request.temperature === undefined ? {} : {temperature: request.temperature}),
            ...(request.disableReasoning === true ? {disableReasoning: true} : {}),
        },
        ...(request.effort === undefined ? {} : {effort: request.effort}),
        headers: {},
        system: [{kind: "text", text: request.system, origin: ORIGIN}],
        messages: [{role: "user", content: [{kind: "text", text: request.user, origin: ORIGIN}]}],
        tools: tool === null ? [] : [tool],
        ...(tool === null ? {} : {toolChoice: {tool: ANSWER_TOOL}}),
    };
}

async function withLease<T>(
    projects: ProjectsService,
    project: string,
    signal: AbortSignal,
    use: (project: string) => Promise<T>,
): Promise<T> {
    const acquired = await projects.acquire(project);
    if (acquired.status === "rejected") {
        throw new FlowError("project-unavailable", `${acquired.reason}: ${acquired.detail}`);
    }
    try {
        signal.throwIfAborted();
        return await use(acquired.lease.id);
    } finally {
        acquired.lease.release();
    }
}

async function untilGivenUp<T>(work: Promise<T>, signal: AbortSignal, clock: RuntimeClock): Promise<T> {
    const givenUp = Promise.withResolvers<never>();
    let cancel = (): void => undefined;
    const onAbort = (): void => {
        cancel = clock.schedule(() => givenUp.reject(signal.reason), ABORT_GRACE_MS);
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, {once: true});
    try {
        return await Promise.race([work, givenUp.promise]);
    } finally {
        signal.removeEventListener("abort", onAbort);
        cancel();
        work.catch(() => undefined);
    }
}

function sleep(clock: RuntimeClock, ms: number, signal: AbortSignal): Promise<void> {
    const {promise, resolve, reject} = Promise.withResolvers<void>();
    const cancel = clock.schedule(resolve, ms);
    const onAbort = (): void => {
        cancel();
        reject(signal.reason);
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, {once: true});
    return promise.finally(() => signal.removeEventListener("abort", onAbort));
}

function coded(error: unknown): FlowError {
    const failure = error instanceof FlowError ? error : new FlowError("step-failed", error instanceof Error ? error.message : String(error));
    return failure.detail.length <= DETAIL_LIMIT ? failure : new FlowError(failure.code, `${failure.detail.slice(0, DETAIL_LIMIT)}…`);
}
