/**
 * 步骤执行器（docs/specs/workflow/host.md 输出 3、6、7、10）：
 * - 读写步骤时限、作品短租约（仅在 `withBook` 内持有）、持久化未决写围栏；
 * - 模型请求串行同步预占额度（防并行分支同拍越界）、有界重发（每次尝试均计入用量）、项目与角色隔离的固定 `promptCacheKey`；
 * - 实时流式增量经跨 chunk `<think>` 剥离器与 UTF-8 帧预算总线推送，重发时先发 `reset` 废弃半截旧流；
 * - 早停选稿（`sealSelection`）立即封闭新调度并中止全部在途分支，迟到回调只结算已发生用量、不覆盖选定快照。
 */

import {randomUUID} from "node:crypto";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {requestEffort} from "@notnotype/nb-harness/kernel/contracts";
import type {
    CoreSettings,
    ModelCallTask,
    ModelInfo,
    ModelPort,
    ModelRequest,
    ModelResponse,
    ToolDeclaration,
} from "@notnotype/nb-harness/kernel/contracts";
import {
    summarizeGraphPreview,
    WORKFLOW_GRAPH_DETAIL_PREVIEW_MAX_CHARS,
} from "@notnotype/nb-workflow/protocol";
import type {
    WorkflowCandidateSnapshotRef,
    WorkflowGraphNodeKind,
} from "@notnotype/nb-workflow/protocol";

import {isTextRef} from "@notnotype/nb-ui/text";
import {Value} from "typebox/value";

import {modelFailureLogFields} from "nbook/backend/model-failure-log";
import type {ProjectsService} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {FlowError} from "../shared/contracts";
import type {
    CandidateSnapshotInput,
    FlowDefinition,
    FlowFindingInput,
    FlowModelReply,
    FlowModelRequest,
    FlowPartialText,
    FlowSubagentExecutor,
    FlowSubagentReply,
    FlowSubagentRequest,
    JsonValue,
    ModelStepContext,
    StepContext,
    SubagentStepContext,
} from "../shared/contracts";
import {flowGraphStorage} from "./graph";
import type {RunGraphRecorder} from "./graph";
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
/** 直接通过 `flow.subagent(...)` 调起受控子代理时使用的内部保留步骤名。 */
export const INLINE_SUBAGENT_STEP = "__subagent__";
const DETAIL_LIMIT = 8 * 1024;

const ANSWER_TOOL = `${descriptor.id}.answer`;
const SETTINGS: CoreSettings = {model: null, effort: null, approvalMode: "ask", readOnly: true};
const ORIGIN = {kind: "fixed", by: "kernel"} as const;

export interface StepServices {
    readonly clock: RuntimeClock;
    readonly projects: ProjectsService;
    readonly models: ModelPort | null;
    readonly subagentExecutor?: FlowSubagentExecutor | null;
    readonly report?: (event: "model-failed", message: string, data?: Readonly<Record<string, string | number | boolean>>) => void;
}

export interface ExecutionHooks {
    /** 同步串行预占一次模型/子代理调用：越过 `calls` 或显式 `cost` 上限时立即抛 `FlowError("limit-reached")`。交回这是这次运行的第几次（接着做时往下数）。 */
    reserveCall(): number;
    closeCall(usage: CallUsage): void;
    writeStarted(key: string): void;
    writeSettled(key: string): void;
    currentUnsettledWriteKey(): string | null;
    putSnapshot(snapshot: CandidateSnapshotInput): WorkflowCandidateSnapshotRef | null;
    readonly graph: RunGraphRecorder;
    emitGraph(persist?: boolean): void;
    streamHub: WorkflowStreamHub;
}

export function nodeKindOfStep(kind: "read" | "write" | "model" | "tool" | "subagent"): WorkflowGraphNodeKind {
    switch (kind) {
        case "model":
            return "model";
        case "tool":
            return "tool";
        case "subagent":
            return "subagent";
        case "read":
        case "write":
            return "action";
    }
}

export class Execution {
    readonly #id = randomUUID();
    readonly #runController = new AbortController();
    #stopped: FlowError | null = null;
    #sealed = false;
    #unsettledWrite: Promise<unknown> | null = null;
    readonly #aborts = new Set<(reason: FlowError) => void>();

    constructor(
        readonly run: string,
        readonly project: string,
        readonly flow: FlowDefinition,
        readonly origin: string | null,
        /** 这一次做的是哪一份（章名）：模型请求的记录上写着它。 */
        readonly note: string | null,
        private readonly hooks: ExecutionHooks,
    ) {}

    get id(): string {
        return this.#id;
    }

    /** 随运行停下、中断或早停选稿触发的运行级取消信号（供 `flow.loop` 等编排原语感知取消）。 */
    get runSignal(): AbortSignal {
        return this.#runController.signal;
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
        this.#runController.abort(this.#stopped);
        for (const abort of [...this.#aborts]) abort(this.#stopped);
    }

    /** 原子早停选稿后封闭一切后续步骤与快照登记，并立即中止所有在途请求。 */
    sealSelection(): void {
        this.stop(SELECTED);
    }

    async step(services: StepServices, name: string, input: JsonValue, key: string): Promise<JsonValue> {
        if (this.#stopped !== null) throw this.#stopped;
        const inlineSubagent = name === INLINE_SUBAGENT_STEP;
        const step = inlineSubagent ? undefined : this.flow.steps[name];
        if (!inlineSubagent && step === undefined) throw new FlowError("step-failed", `the flow has no step "${name}"`);

        const stepKind = inlineSubagent ? "subagent" : step!.kind;
        if (stepKind === "subagent" && this.flow.capabilities?.subagent !== true) {
            throw new FlowError(
                "capability-denied",
                `flow "${this.flow.id}" does not declare capabilities.subagent: true`,
            );
        }
        if (stepKind === "tool" && this.flow.capabilities?.tool !== true) {
            throw new FlowError(
                "capability-denied",
                `flow "${this.flow.id}" does not declare capabilities.tool: true`,
            );
        }

        const previousUnsettled = this.hooks.currentUnsettledWriteKey();
        const reconcilingWriteKey =
            stepKind === "write" && previousUnsettled !== null && previousUnsettled === key
                ? previousUnsettled
                : null;
        if (
            (stepKind === "write" || stepKind === "subagent" || stepKind === "tool")
            && previousUnsettled !== null
            && previousUnsettled !== key
        ) {
            throw new FlowError("busy", "a previous unsettled write step must reconcile before starting another mutating step");
        }

        const scope = flowGraphStorage.getStore();
        const stepMeta = scope?.currentStepMeta;
        if (stepMeta !== undefined) {
            // 标记本次 `flow.step` 真实进入了执行器（而非命中 `nb-workflow` 账本缓存重放）。
            stepMeta.executed = true;
        }
        const round = stepMeta?.round ?? scope?.round ?? 0;
        const nodeId = stepMeta?.nodeId ?? key;
        const inlineReq = inlineSubagent ? (input as unknown as FlowSubagentRequest) : null;
        const label = stepMeta?.label ?? inlineReq?.label ?? step?.label ?? name;
        const actorTag = stepMeta?.actorTag ?? inlineReq?.actorTag ?? step?.actorTag ?? scope?.actorTag;
        const stageId = stepMeta?.stageId ?? step?.stageId ?? scope?.stageId;
        const branchKey = stepMeta?.branchKey ?? scope?.branchKey;
        const nodeKind = nodeKindOfStep(stepKind);
        const inBatch = scope?.batch !== undefined;
        const usageTargetNodeId = scope?.batch?.batchNodeId ?? nodeId;
        const redactPreview = step?.redactPreview === true;

        const controller = new AbortController();
        const abort = (reason: FlowError): void => controller.abort(reason);
        this.#aborts.add(abort);
        const cancelTimeout =
            stepKind === "model" || stepKind === "subagent"
                ? () => undefined
                : services.clock.schedule(
                    () => abort(new FlowError("step-timeout", `step "${name}" took longer than ${String(STEP_TIMEOUT_MS)} ms`)),
                    STEP_TIMEOUT_MS,
                );
        const {signal} = controller;
        const startedAt = services.clock.now();
        let lastResolvedModel: string | undefined;

        if (!inBatch) {
            this.hooks.graph.startNode({
                nodeId,
                stepKey: key,
                stepName: inlineSubagent ? `subagent:${inlineReq?.profile ?? "default"}` : name,
                label,
                kind: nodeKind,
                round,
                ...(stageId === undefined ? {} : {stageId}),
                ...(branchKey === undefined ? {} : {branchKey}),
                ...(actorTag === undefined ? {} : {actorTag}),
                startedAt,
                ...(redactPreview ? {} : {inputPreview: summarizeGraphPreview(input, WORKFLOW_GRAPH_DETAIL_PREVIEW_MAX_CHARS)}),
                ...(scope === undefined ? {} : {frontier: scope.frontier}),
            });
            this.hooks.emitGraph(false);
        }

        this.hooks.streamHub.emit(this.run, {
            kind: "step",
            runId: this.run,
            stepKey: key,
            nodeId,
            stepName: inlineSubagent ? `subagent:${inlineReq?.profile ?? "default"}` : name,
            label,
            nodeKind,
            round,
            ...(stageId === undefined ? {} : {stageId}),
            ...(branchKey === undefined ? {} : {branchKey}),
            ...(actorTag === undefined ? {} : {actorTag}),
            state: "preparing",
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
                if (!inBatch) {
                    this.hooks.graph.attachSnapshot(nodeId, saved, services.clock.now());
                    this.hooks.emitGraph(true);
                }
                return saved;
            },
            emitFinding: (finding: FlowFindingInput) => {
                if (this.#sealed) return;
                if (!inBatch) {
                    this.hooks.graph.attachFinding(
                        nodeId,
                        {
                            findingId: finding.findingId,
                            round: finding.round,
                            severity: finding.severity,
                            category: finding.category,
                            verified: finding.verified,
                            summary: finding.summary,
                        },
                        services.clock.now(),
                    );
                }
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
            if (inlineSubagent) {
                work = this.#invokeSubagent(services, key, nodeId, usageTargetNodeId, inBatch, inlineReq!, signal, (m) => {
                    lastResolvedModel = m;
                }) as unknown as Promise<JsonValue>;
            } else if (step!.kind === "model") {
                const modelContext: ModelStepContext = {
                    ...baseContext,
                    resolveRole: (roles) => resolveRoles(services.models, this.flow.id, roles),
                    generate: (request) =>
                        this.#generate(
                            services,
                            key,
                            nodeId,
                            usageTargetNodeId,
                            round,
                            inBatch,
                            {stepName: name, label, nodeKind, stageId, branchKey, actorTag},
                            request,
                            signal,
                            (m) => {
                                lastResolvedModel = m;
                            },
                        ),
                };
                work = step!.run(input, modelContext);
            } else if (step!.kind === "subagent") {
                const subagentContext: SubagentStepContext = {
                    ...baseContext,
                    invokeSubagent: (request) =>
                        this.#invokeSubagent(services, key, nodeId, usageTargetNodeId, inBatch, request, signal, (m) => {
                            lastResolvedModel = m;
                        }),
                };
                work = step!.run(input, subagentContext);
            } else {
                if (step!.kind === "write") {
                    this.hooks.writeStarted(key);
                }
                work = step!.run(input, baseContext);
            }

            const finalizeSuccess = (value: JsonValue): JsonValue => {
                const endedAt = services.clock.now();
                const durationMs = Math.max(0, endedAt - startedAt);
                if (!inBatch) {
                    const existing = this.hooks.graph.nodeDetail(nodeId);
                    const finalStatus = existing?.node.status === "rolled_back" ? "rolled_back" : "completed";
                    this.hooks.graph.finishNode({
                        nodeId,
                        status: finalStatus,
                        endedAt,
                        durationMs,
                        ...(lastResolvedModel === undefined ? {} : {resolvedModel: lastResolvedModel}),
                        ...(redactPreview ? {} : {outputPreview: summarizeGraphPreview(value, WORKFLOW_GRAPH_DETAIL_PREVIEW_MAX_CHARS)}),
                    });
                    this.hooks.emitGraph(true);
                }
                this.hooks.streamHub.emit(this.run, {
                    kind: "step",
                    runId: this.run,
                    stepKey: key,
                    nodeId,
                    stepName: inlineSubagent ? `subagent:${inlineReq?.profile ?? "default"}` : name,
                    label,
                    nodeKind,
                    round,
                    ...(stageId === undefined ? {} : {stageId}),
                    ...(branchKey === undefined ? {} : {branchKey}),
                    ...(actorTag === undefined ? {} : {actorTag}),
                    ...(lastResolvedModel === undefined ? {} : {resolvedModel: lastResolvedModel}),
                    state: "succeeded",
                    durationMs,
                });
                return value;
            };

            if (stepKind === "write") {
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
                return finalizeSuccess(value);
            }

            const value = await untilGivenUp(work, signal, services.clock);
            signal.throwIfAborted();
            return finalizeSuccess(value);
        } catch (error) {
            const endedAt = services.clock.now();
            const durationMs = Math.max(0, endedAt - startedAt);
            const failure = coded(error);
            if (!inBatch) {
                this.hooks.graph.finishNode({
                    nodeId,
                    status: signal.aborted ? "cancelled" : "failed",
                    endedAt,
                    durationMs,
                    ...(lastResolvedModel === undefined ? {} : {resolvedModel: lastResolvedModel}),
                    error: failure.detail,
                });
                this.hooks.emitGraph(true);
            }
            if (!this.#sealed) {
                this.hooks.streamHub.emit(this.run, {
                    kind: "step",
                    runId: this.run,
                    stepKey: key,
                    nodeId,
                    stepName: inlineSubagent ? `subagent:${inlineReq?.profile ?? "default"}` : name,
                    label,
                    nodeKind,
                    round,
                    ...(stageId === undefined ? {} : {stageId}),
                    ...(branchKey === undefined ? {} : {branchKey}),
                    ...(actorTag === undefined ? {} : {actorTag}),
                    ...(lastResolvedModel === undefined ? {} : {resolvedModel: lastResolvedModel}),
                    state: signal.aborted ? "skipped" : "failed",
                    durationMs,
                });
            }
            if (signal.aborted) throw signal.reason;
            throw failure;
        } finally {
            cancelTimeout();
            this.#aborts.delete(abort);
        }
    }

    async #invokeSubagent(
        services: StepServices,
        stepKey: string,
        nodeId: string,
        usageTargetNodeId: string,
        inBatch: boolean,
        request: FlowSubagentRequest,
        signal: AbortSignal,
        onModel: (resolvedModel: string) => void,
    ): Promise<FlowSubagentReply> {
        if (this.flow.capabilities?.subagent !== true) {
            throw new FlowError(
                "capability-denied",
                `flow "${this.flow.id}" does not declare capabilities.subagent: true`,
            );
        }
        const executor = services.subagentExecutor ?? null;
        if (executor === null) {
            throw new FlowError(
                "subagent-unavailable",
                "workflow host has no subagent executor configured",
            );
        }
        signal.throwIfAborted();
        if (this.#sealed) throw this.#stopped ?? new FlowError(SELECTED);
        // 与模型步共享同一同步串行调用额度与预算上限预占。
        this.hooks.reserveCall();
        let reply: FlowSubagentReply;
        try {
            reply = await executor.invoke({
                runId: this.run,
                project: this.project,
                flowId: this.flow.id,
                stepKey,
                origin: this.origin,
                request,
                signal,
            });
        } catch (error) {
            const fallbackUsage = extractUsageFromError(error) ?? {input: 0, cached: 0, output: 0, cost: null, complete: false};
            this.hooks.closeCall(fallbackUsage);
            this.hooks.graph.addNodeUsage(
                usageTargetNodeId,
                {
                    inputTokens: fallbackUsage.input,
                    cachedTokens: fallbackUsage.cached,
                    outputTokens: fallbackUsage.output,
                    costUsd: fallbackUsage.cost,
                    costComplete: fallbackUsage.complete,
                },
                services.clock.now(),
            );
            throw error;
        }
        const usage: CallUsage = reply.usage ?? {input: 0, cached: 0, output: 0, cost: null, complete: false};
        this.hooks.closeCall(usage);
        if (reply.resolvedModel !== undefined) {
            onModel(reply.resolvedModel);
            if (!inBatch) this.hooks.graph.updateNodeModel(nodeId, reply.resolvedModel, services.clock.now());
        }
        this.hooks.graph.addNodeUsage(
            usageTargetNodeId,
            {
                inputTokens: usage.input,
                cachedTokens: usage.cached,
                outputTokens: usage.output,
                costUsd: usage.cost,
                costComplete: usage.complete,
            },
            services.clock.now(),
        );
        signal.throwIfAborted();
        if (this.#sealed) throw this.#stopped ?? new FlowError(SELECTED);
        if (reply.error !== undefined) {
            throw new FlowError(reply.error.code, reply.error.message);
        }
        if (request.outputSchema !== undefined && !Value.Check(request.outputSchema, reply.output)) {
            throw new FlowError("invalid-input", "subagent output did not match requested outputSchema");
        }
        return reply;
    }

    async #generate(
        services: StepServices,
        stepKey: string,
        nodeId: string,
        usageTargetNodeId: string,
        stepRound: number,
        inBatch: boolean,
        meta: {
            readonly stepName: string;
            readonly label: string;
            readonly nodeKind: WorkflowGraphNodeKind;
            readonly stageId?: string;
            readonly branchKey?: string;
            readonly actorTag?: string;
        },
        request: FlowModelRequest,
        signal: AbortSignal,
        onModel: (resolvedModel: string) => void,
    ): Promise<FlowModelReply> {
        const candidateRoles = request.roles !== undefined && request.roles.length > 0
            ? request.roles
            : [request.role ?? "main"];
        const resolved = request.model === undefined ? resolveRolesWithPort(services.models, this.flow.id, candidateRoles) : resolveChosen(services.models, this.flow.id, request.model);
        if (!resolved.ok) throw new FlowError(resolved.code);

        const {role: resolvedRole, resolution} = resolved;
        const roleReasoning = request.effort === undefined && request.disableReasoning !== true && resolution.defaultEffort !== undefined
            ? requestEffort(null, resolution)
            : null;
        const built = modelRequest(
            roleReasoning === null
                ? request
                : {
                    ...request,
                    ...(roleReasoning.effort === undefined ? {} : {effort: roleReasoning.effort}),
                    ...(roleReasoning.disableReasoning === true ? {disableReasoning: true} : {}),
                },
            resolution.info.id,
            resolution.info.maxOutput,
        );
        const cacheKey = `nb:wf:${this.project}:${this.flow.id}:${request.cacheScope ?? resolvedRole}`;
        const task: ModelCallTask = {
            id: this.run,
            kind: this.flow.id,
            // 目录里的键要登记它的插件还在才解得开，记录要留十几天：退回流程 id。
            title: isTextRef(this.flow.title) ? this.flow.id : this.flow.title,
            ...(this.note === null ? {} : {note: this.note}),
            step: {name: meta.stepName, key: stepKey, label: meta.label},
        };
        const streamOpts = request.stream;
        const stripThink = streamOpts?.stripThinkTags !== false;
        const effectiveRound = streamOpts?.round ?? stepRound;

        onModel(resolution.info.id);
        if (!inBatch) {
            this.hooks.graph.updateNodeModel(nodeId, resolution.info.id, services.clock.now());
        }

        const activeStream =
            streamOpts === undefined
                ? null
                : this.hooks.streamHub.openDeltaStream({
                    runId: this.run,
                    stepKey,
                    round: effectiveRound,
                    channel: streamOpts.channel ?? "main",
                    attemptId: `${this.#id}:0`,
                    streamId: `${stepKey}:0`,
                });
        let stripper = new ThinkTagStreamStripper();
        /** 这次请求已经推给订阅者的文字。 */
        let shown = "";
        const show = (text: string): void => {
            if (activeStream === null || text === "") return;
            shown += text;
            activeStream.push(text);
            if (!inBatch) this.hooks.graph.appendNodeStream(nodeId, text, services.clock.now());
        };
        /** 把写到一半的文字交给流程留下来，只做一次。 */
        let salvaged = request.salvage === undefined || activeStream === null;
        const salvage = (reason: FlowPartialText["reason"], code: string | null): void => {
            if (salvaged || this.#sealed) return;
            salvaged = true;
            const end = stripThink ? stripper.finish() : {tail: "", thinkLeak: false};
            show(end.tail);
            activeStream?.flush();
            if (shown === "") return;
            const snapshot = request.salvage!({text: shown, thinkLeak: end.thinkLeak, reason, code, resolvedModel: resolution.info.id});
            if (snapshot === null) return;
            const saved = this.hooks.putSnapshot(snapshot);
            if (saved === null || inBatch) return;
            this.hooks.graph.attachSnapshot(nodeId, saved, services.clock.now());
            this.hooks.emitGraph(true);
        };
        // 停下的那一刻就留，不等请求收口：不理会中止信号的请求要拖到宽限期过后，那时步骤已经结束了。
        const onStop = (): void => {
            try {
                salvage("stopped", null);
            } catch {
                // 存不进库时宿主已经记了诊断；停下照常进行。
            }
        };
        signal.addEventListener("abort", onStop, {once: true});

        try {
            /** 上一次为什么没成：要重发时才有。 */
            let lastFailure: FlowError | null = null;
            for (let resends = 0; ; resends += 1) {
                signal.throwIfAborted();
                if (this.#sealed) throw this.#stopped ?? new FlowError(SELECTED);
                // 同步串行预占额度（无 await 间隙，彻底杜绝并行双尺争抢最后 1 次额度双发 HTTP）。
                let nth: number;
                try {
                    nth = this.hooks.reserveCall();
                } catch (error) {
                    // 重发时次数用完：没成的原因是上一次请求的，说“用完了次数”会让人去调上限。
                    throw lastFailure ?? error;
                }

                if (resends > 0 && activeStream !== null) {
                    shown = "";
                    activeStream.reset("attempt_replaced", `${this.#id}:${String(resends)}`, `${stepKey}:${String(resends)}`);
                }
                stripper = new ThinkTagStreamStripper();

                if (streamOpts !== undefined) {
                    this.hooks.streamHub.emit(this.run, {
                        kind: "step",
                        runId: this.run,
                        stepKey,
                        nodeId,
                        stepName: meta.stepName,
                        label: meta.label,
                        nodeKind: meta.nodeKind,
                        round: effectiveRound,
                        ...(meta.stageId === undefined ? {} : {stageId: meta.stageId}),
                        ...(meta.branchKey === undefined ? {} : {branchKey: meta.branchKey}),
                        ...(meta.actorTag === undefined ? {} : {actorTag: meta.actorTag}),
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
                            show(stripThink ? stripper.push(delta.text) : delta.text);
                        },
                        {session: cacheKey, task, request: nth},
                    );
                } catch (error) {
                    this.hooks.closeCall({input: 0, cached: 0, output: 0, cost: null, complete: false});
                    throw error;
                }

                const {usage} = response;
                const cachedTokens = usage.cacheRead;
                const totalInput = usage.input + usage.cacheRead + usage.cacheWrite;
                this.hooks.closeCall({
                    input: totalInput,
                    cached: cachedTokens,
                    output: usage.output,
                    cost: usage.cost,
                    complete: usage.complete,
                });
                this.hooks.graph.addNodeUsage(
                    usageTargetNodeId,
                    {
                        inputTokens: totalInput,
                        cachedTokens,
                        outputTokens: usage.output,
                        costUsd: usage.cost,
                        costComplete: usage.complete,
                    },
                    services.clock.now(),
                );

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
                            show(stripper.finish().tail);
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

                    const finalModel = response.model || resolution.info.id;
                    onModel(finalModel);
                    if (!inBatch) {
                        this.hooks.graph.updateNodeModel(nodeId, finalModel, services.clock.now());
                    }

                    return {
                        text: finalText,
                        answer: (response.toolCalls.find((call) => call.tool === ANSWER_TOOL)?.args as JsonValue | undefined) ?? null,
                        stopReason: response.stopReason,
                        thinkLeak,
                        resolvedRole,
                        resolvedModel: finalModel,
                    };
                }

                const failure = response.error;
                if (response.stopReason === "error") {
                    const fields = modelFailureLogFields(failure);
                    services.report?.("model-failed", "Background workflow model request failed", {
                        flow: this.flow.id,
                        run: this.run,
                        step: meta.stepName,
                        role: resolvedRole,
                        model: response.model || resolution.info.id,
                        ...fields,
                    });
                }
                const waitMs = Math.max(RESEND_WAIT_MS, failure?.retryAfterMs ?? 0);
                const keepShown = !salvaged && shown !== "";
                lastFailure = new FlowError(`model-${(failure?.kind ?? "provider").replaceAll("_", "-")}`, failure?.message);
                if (failure?.retryable !== true || keepShown || resends >= MAX_RESENDS || waitMs > RESEND_WAIT_CAP_MS) throw lastFailure;
                await sleep(services.clock, waitMs, signal);
            }
        } catch (error) {
            if (!signal.aborted) salvage("failed", coded(error).code);
            throw error;
        } finally {
            signal.removeEventListener("abort", onStop);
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

/** 作者选的模型：不点名角色，按会话里选模型那样解析。 */
function resolveChosen(port: ModelPort | null, profile: string, model: string): ReturnType<typeof resolveRolesWithPort> {
    if (port === null) return {ok: false, code: "no-model"};
    const resolution = port.resolve({settings: {...SETTINGS, model}, purpose: "background", profile});
    return resolution.ok ? {ok: true, role: model, resolution} : {ok: false, code: resolution.code};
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

function extractUsageFromError(error: unknown): CallUsage | null {
    if (error === null || typeof error !== "object") return null;
    const raw = (error as {usage?: unknown}).usage;
    if (raw === null || typeof raw !== "object") return null;
    const u = raw as Record<string, unknown>;
    if (typeof u.input !== "number" || typeof u.output !== "number") return null;
    return {
        input: u.input,
        cached: typeof u.cached === "number" ? u.cached : 0,
        output: u.output,
        cost: typeof u.cost === "number" ? u.cost : null,
        complete: u.complete === true,
    };
}

function coded(error: unknown): FlowError {
    const failure = error instanceof FlowError ? error : new FlowError("step-failed", error instanceof Error ? error.message : String(error));
    return failure.detail.length <= DETAIL_LIMIT ? failure : new FlowError(failure.code, `${failure.detail.slice(0, DETAIL_LIMIT)}…`);
}
