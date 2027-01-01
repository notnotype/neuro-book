/**
 * 工作流宿主核心（docs/specs/workflow/host.md）：
 * - 首包前持久受理与瘦回执去重（`requestId + inputDigest`，跨 10 条历史淘汰仍识别幂等与 `request-conflict`）；
 * - 按 `(project, concurrencyKey)` 唯一活跃互斥（同书不同章互不阻塞，同章重开返回 `already-active`）；
 * - 支持 `durable`（分步可重放账本）与 `ephemeral-stream`（零多步账本直出快路径，仍享有持久受理、预算守卫与候选快照）；
 * - 串行同步预占 `calls` 与可选 `cost`、持久化未决写围栏 `unsettled_write_key`；
 * - 按明确 `snapshotId + contentHash + expectedRevision + commandId` 的 CAS 抢占早停选稿（所见即所认）。
 */

import {randomUUID} from "node:crypto";

import {
    SuspendSignal,
    WorkflowCancelledError,
    WorkflowRunner,
    assertJsonValue,
    canonicalJson,
    fingerprintFromCanonicalJson,
    runBoundedLoop,
} from "@notnotype/nb-workflow";
import type {
    AnyWorkflowDefinition,
    JsonValue as EngineJson,
    RunStatus,
    RunView,
    WorkflowEvent,
    WorkflowRunState,
    WorkflowValue,
} from "@notnotype/nb-workflow";
import type {WorkflowRunSummary as SqliteEngineSummary} from "@notnotype/nb-workflow/bun-sqlite";
import {chunkTextByEscapedUtf8Budget, summarizeGraphPreview} from "@notnotype/nb-workflow/protocol";
import type {
    WorkflowCandidateSnapshotRef,
    WorkflowGraphBatchItem,
    WorkflowGraphEdgeKind,
    WorkflowGraphNodeDetail,
    WorkflowGraphSnapshot,
    WorkflowSelectionReceipt,
} from "@notnotype/nb-workflow/protocol";
import {Value} from "typebox/value";

import {
    DEFAULT_FLOW_MAX_CALLS,
    FLOW_NOTE_MAX,
    DEFAULT_SNAPSHOT_SLICE_MAX_BYTES,
    FlowError,
    MAX_SNAPSHOT_SLICE_BYTES,
} from "../shared/contracts";
import type {
    CandidateSnapshotInput,
    FlowAllOptions,
    FlowCatalogEntry,
    FlowContext,
    FlowDefinition,
    FlowFailureCode,
    FlowLimits,
    FlowLoopOptions,
    FlowLoopResult,
    FlowLoopRoundOutcome,
    FlowMapOptions,
    FlowOutcome,
    FlowRaiseLimitsInput,
    FlowReadSnapshotInput,
    FlowRecord,
    FlowRun,
    FlowRunState,
    FlowRunSummary,
    FlowSelectInput,
    FlowStart,
    FlowStepCallMeta,
    FlowSubagentReply,
    FlowSubagentRequest,
    JsonValue,
    SnapshotSlice,
    StreamEnvelope,
} from "../shared/contracts";
import {
    createRootGraphScope,
    defaultLoopBackLabel,
    flowGraphStorage,
    loopExitLabel,
    MAP_BATCH_FOLD_THRESHOLD,
    nextScopedNodeId,
    RunGraphRecorder,
} from "./graph";
import type {FlowGraphScope, GraphFrontier} from "./graph";
import {Execution, INLINE_SUBAGENT_STEP, INTERRUPTED, nodeKindOfStep, PAUSED, SELECTED} from "./steps";
import type {StepServices} from "./steps";
import {KEPT_ENDED_RUNS, RunStore} from "./store";
import type {RunRow} from "./store";
import {WorkflowStreamHub} from "./stream-hub";

const INLINE_VALUE_BYTES = 4 * 1024;
/** 与远程 `PUSH_INTERVAL_MS` 对齐的高频批处理图谱合帧节流间隔。 */
const GRAPH_EMIT_THROTTLE_MS = 250;
/** `flow.map` 最大并发上限（与 `nb-workflow` `WorkflowRunner` 默认 `maxConcurrency = 16` 对齐）。 */
const MAX_MAP_CONCURRENCY = 16;

export type HostDiagnostic = (
    event: "store-failed" | "run-failed" | "listener-failed",
    message: string,
    data?: Readonly<Record<string, string | number>>,
) => void;

export interface HostOptions extends StepServices {
    readonly path: string;
    readonly report: HostDiagnostic;
}

interface EngineState {
    readonly status: RunStatus;
    readonly version: string;
    readonly ask: {readonly id: string; readonly name: string} | null;
    readonly phase: string | null;
    readonly error: string | null;
    readonly updatedAt: number;
}

interface Entry {
    row: RunRow;
    engine: EngineState;
    snapshots: WorkflowCandidateSnapshotRef[];
    graph: RunGraphRecorder;
    rootFrontier?: GraphFrontier;
}

interface Active {
    readonly execution: Execution;
    readonly accepted: Promise<boolean>;
    accept(value: boolean): void;
    done: Promise<void>;
}

type Failure = Extract<FlowOutcome<never>, {readonly ok: false}>;

const isCompleted = ({row, engine}: Entry): boolean =>
    row.outcome === "completed"
    || (row.durability === "durable" ? engine.status === "completed" : row.ephemeralStatus === "completed");

const refuse = (code: FlowFailureCode, detail: string, run?: string): Failure => ({
    ok: false,
    code,
    detail,
    ...(run === undefined ? {} : {run}),
});

const isJson = (value: unknown): boolean => {
    try {
        assertJsonValue(value as EngineJson);
        return true;
    } catch {
        return false;
    }
};

const success = <T>(value: T): FlowOutcome<T> => ({ok: true, value});
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class WorkflowHostCore {
    readonly #flows = new Map<string, FlowDefinition>();
    readonly #entries = new Map<string, Entry>();
    readonly #active = new Map<string, Active>();
    readonly #unsettledInMemory = new Set<string>();
    readonly #listeners = new Set<(summary: FlowRunSummary) => void>();
    readonly #graphThrottle = new Map<string, {lastEmitAt: number; cancel: (() => void) | null}>();
    readonly #streamHub: WorkflowStreamHub;
    #runner: WorkflowRunner | null = null;
    #opening: Promise<RunStore | null> | null = null;
    #store: RunStore | null = null;
    #closed = false;
    #nextRun = "";

    constructor(private readonly options: HostOptions) {
        this.#streamHub = new WorkflowStreamHub(options.clock);
    }

    async load(): Promise<void> {
        await this.#open(false).catch(() => undefined);
    }

    async close(): Promise<void> {
        this.#closed = true;
        for (const {execution} of this.#active.values()) execution.stop(INTERRUPTED);
        await Promise.all([...this.#active.values()].map(({done}) => done));
        await this.#opening?.catch(() => undefined);
        for (const state of this.#graphThrottle.values()) state.cancel?.();
        this.#graphThrottle.clear();
        this.#listeners.clear();
        this.#streamHub.clear();
        this.#store?.close();
        this.#store = null;
    }

    /* ---------- 登记 ---------- */

    register(flow: FlowDefinition): () => Promise<void> {
        if (this.#closed) throw new TypeError("the workflow host is closed");
        if (!Number.isSafeInteger(flow.version) || flow.version < 1) {
            throw new TypeError(`flow ${flow.id}: the version must be a positive integer`);
        }
        if (this.#flows.has(flow.id)) {
            throw new TypeError(`flow ${flow.id} is already registered`);
        }
        this.#flows.set(flow.id, flow);
        this.#changedFlow(flow.id);
        return async () => {
            if (this.#flows.get(flow.id) !== flow) return;
            this.#flows.delete(flow.id);
            const running = [...this.#active.values()].filter(({execution}) => execution.flow === flow);
            for (const {execution} of running) execution.stop(INTERRUPTED);
            this.#changedFlow(flow.id);
            await Promise.all(running.map(({done}) => done));
        };
    }

    /* ---------- 操作 ---------- */

    async start(input: FlowStart): Promise<FlowOutcome<FlowRunSummary>> {
        if (!this.#flows.has(input.flow)) return refuse("unknown-flow", `no flow ${input.flow}`);
        if (!isJson(input.input)) return refuse("invalid-input", "the input is not a JSON value");
        if (input.requestId.trim() === "") return refuse("invalid-input", "requestId must be non-empty");
        if (input.limits?.calls !== undefined && (!Number.isSafeInteger(input.limits.calls) || input.limits.calls < 1)) {
            return refuse("invalid-input", "limits.calls must be a positive integer");
        }
        if (input.limits?.cost !== undefined && input.limits.cost !== null && (!(typeof input.limits.cost === "number") || !Number.isFinite(input.limits.cost) || input.limits.cost <= 0)) {
            return refuse("invalid-input", "limits.cost must be null or a positive number");
        }

        const canonicalInput = canonicalJson(input.input as EngineJson);
        const inputDigest = fingerprintFromCanonicalJson(canonicalInput);

        const project = await this.#resolveProject(input.project);
        if (!project.ok) return project;
        const metadata = await this.options.projects.readMetadata(project.value.id);
        const title = (metadata.ok ? metadata.metadata.title : null) ?? project.value.name;
        const store = await this.#use(true);
        if (store === null || this.#closed) return this.#unavailable();

        // 以下同步临界区内不 await，确保重发去重与并发互斥键由先到者原子决定。
        const flow = this.#flows.get(input.flow);
        if (flow === undefined) return refuse("unknown-flow", `no flow ${input.flow}`);
        const concurrencyKey = (input.concurrencyKey ?? flow.id).trim();
        if (concurrencyKey === "") return refuse("invalid-input", "concurrencyKey must be non-empty");

        const sameFlowEntries = [...this.#entries.values()].filter(
            ({row}) => row.project === project.value.id && row.flow === flow.id,
        );
        const repeated = sameFlowEntries.find(({row}) => row.requestId === input.requestId);
        if (repeated !== undefined) {
            if (repeated.row.inputDigest !== inputDigest) {
                return refuse("request-conflict", `requestId "${input.requestId}" was already used with a different input`);
            }
            const active = this.#active.get(repeated.row.run);
            if (active !== undefined && !(await active.accepted)) return this.#unavailable();
            return success(this.#summary(repeated));
        }

        // 检查跨 10 条淘汰后仍存活的瘦请求回执表。
        const archivedReceipt = store.findReceipt(project.value.id, flow.id, input.requestId);
        if (archivedReceipt !== null) {
            if (archivedReceipt.inputDigest !== inputDigest) {
                return refuse("request-conflict", `requestId "${input.requestId}" was already used with a different input`);
            }
            return success(archivedReceipt.summary);
        }

        const unfinished = [...this.#entries.values()].find(
            ({row}) => row.project === project.value.id && row.concurrencyKey === concurrencyKey && row.outcome === null,
        );
        if (unfinished !== undefined && !isCompleted(unfinished)) {
            return refuse(
                "already-active",
                `concurrency key "${concurrencyKey}" already has an unfinished run in this project`,
                unfinished.row.run,
            );
        }

        const durability = input.durability ?? flow.defaultDurability ?? "durable";
        const limits: FlowLimits = {
            calls: input.limits?.calls ?? flow.defaultMaxCalls ?? DEFAULT_FLOW_MAX_CALLS,
            cost: input.limits?.cost ?? null,
        };
        const run = randomUUID();
        const now = this.options.clock.now();
        let row: RunRow;
        try {
            if (unfinished !== undefined) {
                unfinished.row = store.end(unfinished.row.run, "completed", unfinished.engine.updatedAt);
            }
            row = store.insert({
                run,
                flow: flow.id,
                flowVersion: flow.version,
                project: project.value.id,
                projectTitle: title,
                concurrencyKey,
                durability,
                requestId: input.requestId,
                inputDigest,
                origin: input.origin ?? null,
                note: noteOf(input.note),
                limits,
                ephemeralInputJson: durability === "ephemeral-stream" ? canonicalInput : null,
                createdAt: now,
            });
        } catch (error) {
            return this.#storeFailed(error);
        }

        const entry: Entry = {
            row,
            engine: {status: "running", version: String(flow.version), ask: null, phase: null, error: null, updatedAt: now},
            snapshots: [],
            graph: new RunGraphRecorder(run, flow.id, "running", now),
        };
        this.#entries.set(run, entry);
        store.saveReceipt(this.#summary(entry), inputDigest, now);

        if (durability === "ephemeral-stream") {
            return this.#driveEphemeral(entry, flow, input.input);
        }
        return this.#driveDurable(entry, flow, (runner) => {
            this.#nextRun = run;
            return runner.begin(this.#definitionOf(flow), input.input as EngineJson).done;
        });
    }

    async answer(
        input: {readonly run: string; readonly ask: string; readonly answer: JsonValue},
        from: "owner" | "window",
    ): Promise<FlowOutcome<FlowRunSummary>> {
        const found = await this.#find(input.run);
        if (!found.ok) return found;
        const entry = found.value;
        if (this.#active.get(input.run)?.execution.stopping === true) return refuse("busy", "the run is stopping");
        if (entry.row.durability === "ephemeral-stream") return refuse("not-waiting", "ephemeral-stream runs do not wait on asks");
        const {ask} = entry.engine;
        const flow = this.#flows.get(entry.row.flow);
        if (this.#state(entry) !== "waiting" || ask === null || ask.id !== input.ask || flow === undefined) {
            return refuse("not-waiting", "the run is not waiting for this question");
        }
        const asked = flow.asks[ask.name];
        const schema = from === "window" ? asked?.fromWindow ?? asked?.answer : asked?.answer;
        if (schema === undefined || !isJson(input.answer) || !Value.Check(schema, input.answer)) {
            return refuse("invalid-answer", `the answer to "${ask.name}" does not match its schema`);
        }
        return this.#driveDurable(entry, flow, (runner) => runner.resume(input.run, {[ask.id]: input.answer as EngineJson}));
    }

    async select(input: FlowSelectInput): Promise<FlowOutcome<WorkflowSelectionReceipt>> {
        const found = await this.#find(input.run);
        if (!found.ok) return found;
        const entry = found.value;
        if (this.#store === null) return this.#unavailable();

        // 同一 commandId 重发幂等返回原回执。
        if (entry.row.selection !== null && entry.row.selection.commandId === input.commandId) {
            return success(entry.row.selection);
        }
        if (this.#hasInFlightWrite(input.run) || entry.row.unsettledWriteKey !== null) {
            return refuse("busy", "an unsettled write step is still pending or draining");
        }
        if (entry.row.outcome === "abandoned") {
            return refuse("ended", "the run was already abandoned");
        }
        if (entry.row.selection !== null) {
            return entry.row.revision !== input.expectedRevision
                ? refuse("stale-revision", `expected revision ${String(input.expectedRevision)}, current is ${String(entry.row.revision)}`)
                : refuse("ended", "a snapshot was already selected for this run");
        }

        const snapshot = entry.snapshots.find((item) => item.snapshotId === input.snapshotId);
        if (snapshot === undefined || !snapshot.gatePassed) {
            return refuse("unknown-snapshot", `snapshot "${input.snapshotId}" does not exist or did not pass hard gate`);
        }
        if (entry.row.revision !== input.expectedRevision || snapshot.contentHash !== input.contentHash) {
            return refuse(
                "stale-revision",
                `expected revision ${String(input.expectedRevision)} and hash ${input.contentHash}, got revision ${String(entry.row.revision)} and hash ${snapshot.contentHash}`,
            );
        }

        const active = this.#active.get(input.run);
        const earlyStopped = active !== undefined;
        const now = this.options.clock.now();
        try {
            entry.row = this.#store.selectSnapshot({
                run: input.run,
                snapshotId: snapshot.snapshotId,
                contentHash: snapshot.contentHash,
                commandId: input.commandId,
                earlyStopped,
                at: now,
            });
            this.#store.saveReceipt(this.#summary(entry), entry.row.inputDigest, now);
        } catch (error) {
            return this.#storeFailed(error);
        }

        if (active !== undefined) {
            // 立即封闭后续调度并中止后台分支信号；迟到回调不会改写 selectedSnapshotId。
            active.execution.sealSelection();
            await active.done;
        } else {
            await this.#sweepEndedRuns(this.#store, entry);
        }

        entry.graph.settleRunningNodes("cancelled", now, false);
        entry.graph.finalizeTerminal({
            status: "completed",
            label: earlyStopped ? `早停采用 ${snapshot.label}` : `已采用 ${snapshot.label}`,
            round: snapshot.round,
            at: now,
            ...(entry.rootFrontier === undefined ? {} : {frontier: entry.rootFrontier}),
            edgeLabel: earlyStopped ? "早停选稿" : "已采纳",
            snapshotId: snapshot.snapshotId,
        });
        entry.graph.setStatus(this.#state(entry), now);
        this.#emitGraph(entry, true);
        this.#emitRunFrame(entry);
        this.#changed(entry);
        return success(entry.row.selection!);
    }

    async raiseLimits(input: FlowRaiseLimitsInput): Promise<FlowOutcome<FlowRunSummary>> {
        const found = await this.#find(input.run);
        if (!found.ok) return found;
        const entry = found.value;
        if (this.#store === null) return this.#unavailable();
        if (entry.row.outcome !== null || isCompleted(entry)) {
            return refuse("ended", "the run has already ended");
        }
        const nextCalls = input.calls ?? entry.row.limits.calls;
        const nextCost = input.cost === undefined ? entry.row.limits.cost : input.cost;
        if (!Number.isSafeInteger(nextCalls) || nextCalls < entry.row.limits.calls) {
            return refuse("invalid-limits", "calls limit can only be kept or raised");
        }
        if (nextCost !== null && (!Number.isFinite(nextCost) || nextCost <= 0)) {
            return refuse("invalid-limits", "cost limit must be null or a positive number");
        }
        try {
            entry.row = this.#store.raiseLimits(input.run, {calls: nextCalls, cost: nextCost}, this.options.clock.now());
        } catch (error) {
            return this.#storeFailed(error);
        }
        this.#changed(entry);
        return success(this.#summary(entry));
    }

    async resume(run: string): Promise<FlowOutcome<FlowRunSummary>> {
        const found = await this.#find(run);
        if (!found.ok) return found;
        const entry = found.value;
        const refused = (): Failure | null => {
            if (this.#active.has(run)) return refuse("busy", "the run is already running or stopping");
            if (this.#hasInFlightWrite(run)) return refuse("busy", "the last write of this run has not settled yet");
            const state = this.#state(entry);
            return state === "paused" || state === "interrupted" || state === "failed"
                ? null
                : refuse("not-resumable", `a run that is ${state} cannot be resumed`);
        };
        const before = refused();
        if (before !== null) return before;
        const project = await this.#resolveProject(entry.row.project);
        if (!project.ok) return project;
        const after = refused();
        if (after !== null) return after;
        const flow = this.#flows.get(entry.row.flow);
        if (flow === undefined) return refuse("not-resumable", "the flow is not registered");

        if (entry.row.durability === "ephemeral-stream") {
            const parsedInput = entry.row.ephemeralInputJson === null ? null : (JSON.parse(entry.row.ephemeralInputJson) as JsonValue);
            return this.#driveEphemeral(entry, flow, parsedInput);
        }
        return this.#driveDurable(entry, flow, (runner) => runner.rerun(run));
    }

    async stop(run: string): Promise<FlowOutcome<FlowRunSummary>> {
        // 运行已在内存活跃时先同步触发中止信号，避免异步查库间隙让循环步入下一轮。
        this.#active.get(run)?.execution.stop(PAUSED);
        const found = await this.#find(run);
        if (!found.ok) return found;
        await this.#halt(run);
        return success(this.#summary(found.value));
    }

    async abandon(run: string): Promise<FlowOutcome<FlowRunSummary>> {
        const found = await this.#find(run);
        if (!found.ok) return found;
        const entry = found.value;
        while (this.#active.has(run)) await this.#halt(run);
        // 在途写步超时后若底层 Promise 仍在内存中未收口，严禁提前标 abandoned 释放 concurrencyKey 活跃互斥槽位。
        if (this.#hasInFlightWrite(run)) {
            return refuse("busy", "an unsettled write step is still draining");
        }
        if (entry.row.outcome !== null || isCompleted(entry)) return refuse("ended", "the run has already ended");
        if (this.#store === null) return this.#unavailable();
        try {
            await this.#end(this.#store, entry, "abandoned");
        } catch (error) {
            return this.#storeFailed(error);
        }
        this.#settleGraphForState(entry, "abandoned", this.options.clock.now());
        this.#emitGraph(entry, true);
        this.#emitRunFrame(entry);
        this.#changed(entry);
        return success(this.#summary(entry));
    }

    /* ---------- 读取 ---------- */

    /** 将作品短名或 id 归一化为入库规范作品 id；作品已移出书架时保留原入参以支持按历史作品 id 只读查询。 */
    async normalizeProjectRef(project: string): Promise<string> {
        const resolved = await this.options.projects.resolve(project);
        if (resolved.ok && resolved.value !== null) {
            return resolved.value.id;
        }
        return project;
    }

    async list(project: string): Promise<FlowOutcome<readonly FlowRunSummary[]>> {
        try {
            await this.#open(false);
        } catch {
            return this.#unavailable();
        }
        const projectId = await this.normalizeProjectRef(project);
        return success(this.summaries().filter((summary) => summary.project === projectId));
    }

    summaries(): FlowRunSummary[] {
        return [...this.#entries.values()]
            .reverse()
            .map((entry) => this.#summary(entry))
            .sort((left, right) => right.createdAt - left.createdAt);
    }

    projectTitle(run: string): string | null {
        return this.#entries.get(run)?.row.projectTitle ?? null;
    }

    summarySync(run: string): FlowRunSummary | null {
        const entry = this.#entries.get(run);
        return entry === undefined ? null : this.#summary(entry);
    }

    flow(id: string): FlowDefinition | null {
        return this.#flows.get(id) ?? null;
    }

    /** 列出对 Agent 可见的统一工作流目录（仅 `catalog.agentAccess !== "none"`）。 */
    catalog(): FlowCatalogEntry[] {
        const items: FlowCatalogEntry[] = [];
        for (const flow of this.#flows.values()) {
            const entry = catalogEntryOf(flow);
            if (entry !== null) items.push(entry);
        }
        return items.sort((left, right) => left.flow.localeCompare(right.flow));
    }

    catalogFlow(flowId: string): {readonly flow: FlowDefinition; readonly entry: FlowCatalogEntry} | null {
        const flow = this.#flows.get(flowId);
        if (flow === undefined) return null;
        const entry = catalogEntryOf(flow);
        return entry === null ? null : {flow, entry};
    }

    /** 供统一 Agent 工具启动目录工作流：禁止越权改写预算，强制走 `catalog.prepareStart` 与宿主互斥/预算守卫。 */
    async startFromCatalog(input: {
        readonly flow: string;
        readonly project: string;
        readonly requestId: string;
        readonly input: JsonValue;
        readonly origin?: string;
    }): Promise<FlowOutcome<FlowRunSummary>> {
        const found = this.catalogFlow(input.flow);
        if (found === null) {
            return refuse("unknown-flow", `flow "${input.flow}" is not exposed in the agent workflow catalog`);
        }
        let preparedInput = input.input;
        let concurrencyKey: string | undefined;
        let durability = found.flow.defaultDurability;
        let limits: FlowStart["limits"] | undefined;

        if (found.flow.catalog?.prepareStart !== undefined) {
            const prepared = await found.flow.catalog.prepareStart({
                project: input.project,
                requestId: input.requestId,
                input: input.input,
                ...(input.origin === undefined ? {} : {origin: input.origin}),
            });
            if (!prepared.ok) return prepared;
            preparedInput = prepared.value.input;
            concurrencyKey = prepared.value.concurrencyKey;
            if (prepared.value.durability !== undefined) durability = prepared.value.durability;
            if (prepared.value.limits !== undefined) limits = prepared.value.limits;
        }

        return this.start({
            flow: found.flow.id,
            project: input.project,
            requestId: input.requestId,
            ...(concurrencyKey === undefined ? {} : {concurrencyKey}),
            ...(durability === undefined ? {} : {durability}),
            ...(limits === undefined ? {} : {limits}),
            input: preparedInput,
            ...(input.origin === undefined ? {} : {origin: input.origin}),
        });
    }

    async graph(run: string): Promise<FlowOutcome<WorkflowGraphSnapshot>> {
        const found = await this.#find(run);
        if (!found.ok) return found;
        const entry = found.value;
        return success(entry.graph.snapshot(this.#state(entry)));
    }

    async nodeDetail(input: {readonly run: string; readonly nodeId: string}): Promise<FlowOutcome<WorkflowGraphNodeDetail>> {
        const found = await this.#find(input.run);
        if (!found.ok) return found;
        const detail = found.value.graph.nodeDetail(input.nodeId);
        return detail === null
            ? refuse("unknown-node", `no node "${input.nodeId}" in run ${input.run}`)
            : success(detail);
    }

    async find(run: string): Promise<FlowOutcome<FlowRunSummary>> {
        const found = await this.#find(run);
        return found.ok ? success(this.#summary(found.value)) : found;
    }

    async get(run: string): Promise<FlowOutcome<FlowRun>> {
        const found = await this.#find(run);
        if (!found.ok) return found;
        const entry = found.value;
        if (this.#store === null) return this.#unavailable();

        if (entry.row.durability === "ephemeral-stream") {
            const input = entry.row.ephemeralInputJson === null ? null : (JSON.parse(entry.row.ephemeralInputJson) as JsonValue);
            return success({
                summary: this.#summary(entry),
                input,
                shown: null,
                detail: this.#state(entry) === "failed" ? entry.row.ephemeralDetail : null,
                selection: entry.row.selection,
            });
        }

        return this.#readDurable(run, async (store, durableEntry, state) => {
            const shown =
                state.status === "waiting" && state.checkpoint !== null
                    ? shownOf(await decode(store, state.checkpoint)).shown
                    : null;
            return {
                summary: this.#summary(durableEntry),
                input: await decode(store, state.input),
                shown,
                detail: this.#state(durableEntry) === "failed" ? state.error ?? null : null,
                selection: durableEntry.row.selection,
            };
        });
    }

    async readSnapshot(input: FlowReadSnapshotInput): Promise<FlowOutcome<SnapshotSlice>> {
        const found = await this.#find(input.run);
        if (!found.ok) return found;
        if (this.#store === null) return this.#unavailable();
        try {
            const loaded = this.#store.loadSnapshot(input.run, input.snapshotId);
            if (loaded === null) return refuse("unknown-snapshot", `no snapshot "${input.snapshotId}" in run ${input.run}`);
            const totalChars = loaded.content.length;
            const offsetChars = Math.min(Math.max(0, input.offsetChars ?? 0), totalChars);
            const maxBytes = Math.min(
                MAX_SNAPSHOT_SLICE_BYTES,
                Math.max(64, input.maxBytes ?? DEFAULT_SNAPSHOT_SLICE_MAX_BYTES),
            );
            const remaining = loaded.content.slice(offsetChars);
            if (remaining === "") {
                return success({
                    snapshot: loaded.ref,
                    slice: "",
                    offsetChars,
                    nextOffsetChars: null,
                    totalChars,
                    ...(loaded.metadata === undefined ? {} : {metadata: loaded.metadata}),
                });
            }
            const firstPage = chunkTextByEscapedUtf8Budget(remaining, maxBytes, 0)[0]!;
            const nextOffsetChars = offsetChars + firstPage.text.length;
            return success({
                snapshot: loaded.ref,
                slice: firstPage.text,
                offsetChars,
                nextOffsetChars: nextOffsetChars < totalChars ? nextOffsetChars : null,
                totalChars,
                ...(loaded.metadata === undefined ? {} : {metadata: loaded.metadata}),
            });
        } catch (error) {
            return this.#storeFailed(error);
        }
    }

    async records(run: string): Promise<FlowOutcome<readonly FlowRecord[]>> {
        const found = await this.#find(run);
        if (!found.ok) return found;
        if (found.value.row.durability === "ephemeral-stream") {
            return success([]);
        }
        return this.#readDurable(run, async (store, _entry, state) => {
            const records: FlowRecord[] = [];
            let asked = {ask: "", shown: null as JsonValue};
            for (const record of state.journal) {
                const value = await decode(store, record.result);
                if (record.kind === "checkpoint") asked = shownOf(value);
                else if (record.kind === "ask") records.push({kind: "answer", name: asked.ask, shown: asked.shown, value});
                else if (record.kind === "action") {
                    const {reference, input} = JSON.parse(record.params ?? "{}") as {readonly reference: string; readonly input: JsonValue};
                    records.push({kind: "step", name: stepName(reference), input, value});
                }
            }
            return records;
        });
    }

    async settled(run: string, signal: AbortSignal): Promise<FlowOutcome<FlowRunSummary>> {
        const found = await this.#find(run);
        if (!found.ok) return found;
        const active = this.#active.get(run);
        if (active !== undefined && !signal.aborted) {
            const aborted = Promise.withResolvers<void>();
            const onAbort = (): void => aborted.resolve();
            signal.addEventListener("abort", onAbort, {once: true});
            await Promise.race([active.done, aborted.promise]).finally(() => signal.removeEventListener("abort", onAbort));
        }
        return success(this.#summary(found.value));
    }

    onChanged(listener: (summary: FlowRunSummary) => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    onStream(run: string, listener: (envelope: StreamEnvelope) => void, afterSeq = 0): () => void {
        return this.#streamHub.subscribe(run, listener, afterSeq);
    }

    /* ---------- 执行引擎（Durable 与 Ephemeral-Stream 快路径） ---------- */

    #buildExecution(store: RunStore, entry: Entry, flow: FlowDefinition): Execution {
        const {run} = entry.row;
        const mutateStore = (update: () => RunRow): RunRow => {
            try {
                entry.row = update();
            } catch (error) {
                this.#storeFailed(error);
                throw new FlowError("store-unavailable", messageOf(error));
            }
            this.#emitRunFrame(entry);
            this.#changed(entry);
            return entry.row;
        };

        return new Execution(run, entry.row.project, flow, entry.row.origin, entry.row.note, {
            reserveCall: () => {
                // 同步串行预占检查：calls 已包含所有在途 openCalls 与已结束请求。
                if (entry.row.spend.calls >= entry.row.limits.calls) {
                    throw new FlowError("limit-reached", `call limit (${String(entry.row.limits.calls)}) reached`);
                }
                if (entry.row.limits.cost !== null && entry.row.spend.cost >= entry.row.limits.cost) {
                    throw new FlowError("limit-reached", `cost limit ($${String(entry.row.limits.cost)}) reached`);
                }
                return mutateStore(() => store.callOpened(run, this.options.clock.now())).spend.calls;
            },
            closeCall: (usage) => {
                mutateStore(() => store.callClosed(run, usage, this.options.clock.now()));
            },
            writeStarted: (key) => {
                mutateStore(() => store.setUnsettledWriteKey(run, key, this.options.clock.now()));
            },
            writeSettled: (key) => {
                if (entry.row.unsettledWriteKey === key) {
                    mutateStore(() => store.setUnsettledWriteKey(run, null, this.options.clock.now()));
                }
            },
            currentUnsettledWriteKey: () => entry.row.unsettledWriteKey,
            putSnapshot: (snapshot: CandidateSnapshotInput): WorkflowCandidateSnapshotRef | null => {
                if (entry.row.selection !== null || entry.row.outcome !== null) return null;
                try {
                    const saved = store.putSnapshot(run, snapshot, this.options.clock.now());
                    entry.row = saved.row;
                    const existingIdx = entry.snapshots.findIndex((item) => item.snapshotId === saved.ref.snapshotId);
                    if (existingIdx >= 0) entry.snapshots[existingIdx] = saved.ref;
                    else entry.snapshots.push(saved.ref);
                    this.#streamHub.emit(run, {kind: "artifact", runId: run, snapshot: saved.ref});
                    this.#emitRunFrame(entry);
                    this.#changed(entry);
                    return saved.ref;
                } catch (error) {
                    this.#storeFailed(error);
                    throw new FlowError("store-unavailable", messageOf(error));
                }
            },
            graph: entry.graph,
            emitGraph: (persist = false) => this.#emitGraph(entry, persist),
            streamHub: this.#streamHub,
        });
    }

    async #driveDurable(
        entry: Entry,
        flow: FlowDefinition,
        launch: (runner: WorkflowRunner) => Promise<RunView>,
    ): Promise<FlowOutcome<FlowRunSummary>> {
        const store = this.#store;
        const runner = this.#runner;
        if (this.#closed || store === null || runner === null) return this.#unavailable();
        const {run} = entry.row;
        const accepted = Promise.withResolvers<boolean>();
        const execution = this.#buildExecution(store, entry, flow);
        const active: Active = {execution, accepted: accepted.promise, accept: accepted.resolve, done: Promise.resolve()};
        this.#active.set(run, active);
        active.done = this.#executeDurable(store, runner, entry, active, launch);
        if (!(await accepted.promise)) return this.#unavailable();
        return success(this.#summary(entry));
    }

    async #executeDurable(
        store: RunStore,
        runner: WorkflowRunner,
        entry: Entry,
        active: Active,
        launch: (runner: WorkflowRunner) => Promise<RunView>,
    ): Promise<void> {
        const {run} = entry.row;
        const rootScope = createRootGraphScope(run);
        entry.rootFrontier = rootScope.frontier;
        try {
            const view = await flowGraphStorage.run(rootScope, () => launch(runner));
            if (!active.execution.sealed) {
                entry.engine = engineOfView(view);
            }
        } catch (error) {
            if (!active.execution.sealed) {
                this.#storeFailed(error);
                await this.#reloadDurable(store, entry);
            }
        }
        runner.release(run);
        this.#trackUnsettledWrite(run, active.execution);
        try {
            if (this.#entries.has(run) && !active.execution.sealed && entry.engine.status === "completed") {
                await this.#end(store, entry, "completed");
            } else if (this.#entries.has(run) && active.execution.sealed) {
                await this.#sweepEndedRuns(store, entry);
            }
        } catch (error) {
            this.#storeFailed(error);
        }
        this.#active.delete(run);
        const settledState = this.#state(entry);
        const settledAt = this.options.clock.now();
        if (!active.execution.sealed) {
            this.#settleGraphForState(entry, settledState, settledAt);
        }
        if (settledState === "failed") {
            this.options.report(
                "run-failed",
                `a run of ${entry.row.flow} failed: ${entry.engine.error ?? "step-failed"}`,
                {flow: entry.row.flow, code: entry.engine.error ?? "step-failed"},
            );
        }
        if (settledState === "waiting" && entry.engine.ask !== null) {
            this.#streamHub.emit(run, {
                kind: "gate",
                runId: run,
                revision: entry.row.revision,
                askKey: entry.engine.ask.id,
                ref: entry.engine.ask.name,
                availableSnapshotIds: entry.snapshots.filter((s) => s.gatePassed).map((s) => s.snapshotId),
            });
        }
        active.accept(false);
        this.#emitGraph(entry, true);
        this.#emitRunFrame(entry);
        if (this.#entries.has(run)) {
            try {
                store.saveReceipt(this.#summary(entry), entry.row.inputDigest, this.options.clock.now());
            } catch {
                // 瘦回执更新失败不覆盖运行自身结果。
            }
        }
        this.#changed(entry);
    }

    async #driveEphemeral(entry: Entry, flow: FlowDefinition, input: JsonValue): Promise<FlowOutcome<FlowRunSummary>> {
        const store = this.#store;
        if (this.#closed || store === null) return this.#unavailable();
        const {run} = entry.row;
        const accepted = Promise.withResolvers<boolean>();
        const execution = this.#buildExecution(store, entry, flow);
        const active: Active = {execution, accepted: accepted.promise, accept: accepted.resolve, done: Promise.resolve()};
        this.#active.set(run, active);
        active.done = this.#executeEphemeral(store, entry, flow, input, active);
        if (!(await accepted.promise)) return this.#unavailable();
        return success(this.#summary(entry));
    }

    async #executeEphemeral(
        store: RunStore,
        entry: Entry,
        flow: FlowDefinition,
        input: JsonValue,
        active: Active,
    ): Promise<void> {
        const {run} = entry.row;
        try {
            const now = this.options.clock.now();
            entry.row = store.updateEphemeralState(run, {status: "running", error: null, detail: null, at: now});
            entry.engine = {...entry.engine, status: "running", error: null, updatedAt: now};
            active.accept(true);
            this.#emitRunFrame(entry);
            this.#changed(entry);

            let stepCounter = 0;
            const rootScope = createRootGraphScope(run);
            entry.rootFrontier = rootScope.frontier;
            const context = this.#buildFlowContext(entry, flow, rootScope, {
                durable: false,
                signal: active.execution.runSignal,
                runStep: async (name, stepInput) => {
                    const key = `${run}:ephemeral:${String(stepCounter++)}:${name}`;
                    return await active.execution.step(this.options, name, stepInput, key);
                },
                runAll: async (branches) => Promise.all(branches.map((branch) => branch())),
                runMap: async (items, fn, concurrency) => runBoundedConcurrency(items, fn, concurrency),
                runAsk: async () => {
                    throw new FlowError("step-failed", "ephemeral-stream flows cannot suspend on ask; use durable mode");
                },
                phase: (phaseKey) => {
                    entry.engine = {...entry.engine, phase: phaseKey, updatedAt: this.options.clock.now()};
                    this.#changed(entry);
                },
            });

            await flowGraphStorage.run(rootScope, () => flow.run(context, input));
            if (!active.execution.sealed && entry.row.outcome === null) {
                await this.#end(store, entry, "completed");
                entry.engine = {...entry.engine, status: "completed", updatedAt: this.options.clock.now()};
            } else if (active.execution.sealed) {
                await this.#sweepEndedRuns(store, entry);
            }
        } catch (error) {
            if (!active.execution.sealed) {
                const failure = error instanceof FlowError ? error : new FlowError("step-failed", messageOf(error));
                const now = this.options.clock.now();
                const nextStatus =
                    failure.code === PAUSED
                        ? "paused"
                        : failure.code === INTERRUPTED
                            ? "interrupted"
                            : "failed";
                try {
                    entry.row = store.updateEphemeralState(run, {
                        status: nextStatus,
                        phase: entry.engine.phase,
                        error: failure.code,
                        detail: failure.detail,
                        at: now,
                    });
                    entry.engine = {
                        ...entry.engine,
                        status: "failed",
                        error: failure.code,
                        updatedAt: now,
                    };
                } catch (storeErr) {
                    this.#storeFailed(storeErr);
                }
            }
        }

        this.#trackUnsettledWrite(run, active.execution);
        this.#active.delete(run);
        const settledState = this.#state(entry);
        const settledAt = this.options.clock.now();
        if (!active.execution.sealed) {
            this.#settleGraphForState(entry, settledState, settledAt);
        }
        if (settledState === "failed") {
            const code = entry.row.ephemeralError ?? entry.engine.error ?? "step-failed";
            this.options.report("run-failed", `a run of ${entry.row.flow} failed: ${code}`, {flow: entry.row.flow, code});
        }
        active.accept(false);
        this.#emitGraph(entry, true);
        this.#emitRunFrame(entry);
        if (this.#entries.has(run)) {
            try {
                store.saveReceipt(this.#summary(entry), entry.row.inputDigest, this.options.clock.now());
            } catch {
                // 忽略回执写入异常
            }
        }
        this.#changed(entry);
    }

    #hasInFlightWrite(run: string): boolean {
        return this.#unsettledInMemory.has(run) || (this.#active.get(run)?.execution.unsettledWrite ?? null) !== null;
    }

    #trackUnsettledWrite(run: string, execution: Execution): void {
        const write = execution.unsettledWrite;
        if (write !== null) {
            this.#unsettledInMemory.add(run);
            void write.then(() => {
                this.#unsettledInMemory.delete(run);
                const entry = this.#entries.get(run);
                if (entry !== undefined) this.#changed(entry);
            });
        }
    }

    async #reloadDurable(store: RunStore, entry: Entry): Promise<void> {
        const {run} = entry.row;
        try {
            const state = await store.backend.loadRun(run);
            if (state !== null) {
                entry.engine = engineOfState(state);
                return;
            }
            if (entry.row.spend.calls === 0) {
                this.#entries.delete(run);
                store.forget(run);
            }
        } catch (error) {
            this.#storeFailed(error);
        }
    }

    async #halt(run: string): Promise<void> {
        const active = this.#active.get(run);
        if (active === undefined) return;
        active.execution.stop(PAUSED);
        await active.done;
    }

    async #end(store: RunStore, entry: Entry, outcome: "completed" | "abandoned"): Promise<void> {
        const now = this.options.clock.now();
        entry.row = store.end(entry.row.run, outcome, now);
        store.saveReceipt(this.#summary(entry), entry.row.inputDigest, now);
        await this.#sweepEndedRuns(store, entry);
    }

    async #sweepEndedRuns(store: RunStore, entry: Entry): Promise<void> {
        const flow = this.#flows.get(entry.row.flow);
        const policy = flow?.retention;
        const victims = policy === undefined ? this.#defaultSweepVictims(entry) : this.#policySweepVictims(entry, policy);
        for (const {row} of victims) {
            if (this.#active.has(row.run)) continue;
            try {
                await store.remove(row.run);
                this.#entries.delete(row.run);
                this.#clearGraphThrottle(row.run);
                this.#streamHub.removeRun(row.run);
            } catch (error) {
                this.#storeFailed(error);
            }
        }
    }

    #defaultSweepVictims(entry: Entry): readonly Entry[] {
        const ended = [...this.#entries.values()]
            .reverse()
            .filter(({row}) => row.project === entry.row.project && row.flow === entry.row.flow && row.endedAt !== null)
            .sort((left, right) => (right.row.endedAt ?? 0) - (left.row.endedAt ?? 0));
        return ended.slice(KEPT_ENDED_RUNS);
    }

    /**
     * 按流程声明的保留策略淘汰已结束运行（输出 13）：
     * 1. `isPinned` 返回真的运行永不淘汰；
     * 2. 无可用快照的失败/空运行每个 `concurrencyKey` 最多留最近 1 条，多余的立即淘汰；
     * 3. 带可用快照的非受保护运行按 `concurrencyKey` 优先保底最近 `perKey` 条；
     *    若非受保护总量仍超过 `maxPerProject`，先按旧到新淘汰超出 `perKey` 的，再淘汰空运行，最后才淘汰最旧的保底运行。
     */
    #policySweepVictims(entry: Entry, policy: NonNullable<FlowDefinition["retention"]>): readonly Entry[] {
        const groupFlows = new Set<string>([entry.row.flow]);
        if (policy.group !== undefined) {
            for (const candidateFlow of this.#flows.values()) {
                if (candidateFlow.retention?.group === policy.group) groupFlows.add(candidateFlow.id);
            }
        }
        const newestFirst = (left: Entry, right: Entry): number =>
            (right.row.endedAt ?? 0) - (left.row.endedAt ?? 0) || right.row.createdAt - left.row.createdAt;
        const oldestFirst = (left: Entry, right: Entry): number => -newestFirst(left, right);
        const perKey = Math.max(0, Math.floor(policy.perKey));
        const maxPerProject = Math.max(0, Math.floor(policy.maxPerProject));

        const ended = [...this.#entries.values()].filter(
            (candidate) => candidate.row.project === entry.row.project
                && groupFlows.has(candidate.row.flow)
                && candidate.row.endedAt !== null,
        );

        const isPinned = (candidate: Entry): boolean => {
            const check = this.#flows.get(candidate.row.flow)?.retention?.isPinned ?? policy.isPinned;
            if (check === undefined) return false;
            try {
                return check(this.#summary(candidate));
            } catch (error) {
                this.options.report("listener-failed", `retention isPinned threw: ${messageOf(error)}`);
                return true;
            }
        };

        const unpinnedUsable = new Map<string, Entry[]>();
        const unpinnedEmpty = new Map<string, Entry[]>();
        for (const candidate of ended) {
            if (isPinned(candidate)) continue;
            const hasUsable = candidate.snapshots.some((s) => s.gatePassed && s.status !== "rolled_back");
            const bucket = hasUsable ? unpinnedUsable : unpinnedEmpty;
            const list = bucket.get(candidate.row.concurrencyKey) ?? [];
            list.push(candidate);
            bucket.set(candidate.row.concurrencyKey, list);
        }

        const victims: Entry[] = [];
        const keptEmpty: Entry[] = [];
        for (const list of unpinnedEmpty.values()) {
            list.sort(newestFirst);
            if (list[0] !== undefined) keptEmpty.push(list[0]);
            victims.push(...list.slice(1));
        }

        const protectedPerKey: Entry[] = [];
        const overflowPerKey: Entry[] = [];
        for (const list of unpinnedUsable.values()) {
            list.sort(newestFirst);
            protectedPerKey.push(...list.slice(0, perKey));
            overflowPerKey.push(...list.slice(perKey));
        }

        const remainingUnpinned = keptEmpty.length + protectedPerKey.length + overflowPerKey.length;
        const excess = remainingUnpinned - maxPerProject;
        if (excess > 0) {
            overflowPerKey.sort(oldestFirst);
            keptEmpty.sort(oldestFirst);
            protectedPerKey.sort(oldestFirst);
            const candidates = [...overflowPerKey, ...keptEmpty, ...protectedPerKey];
            victims.push(...candidates.slice(0, excess));
        }

        return victims;
    }

    readonly #onEvent = (event: WorkflowEvent): void => {
        const entry = this.#entries.get(event.runId);
        const active = this.#active.get(event.runId);
        if (entry === undefined || active === undefined || active.execution.sealed) return;
        const updatedAt = this.options.clock.now();
        if (event.type === "status" && event.status === "running") {
            entry.engine = {...entry.engine, status: "running", ask: null, error: null, updatedAt};
            active.accept(true);
        } else if (event.type === "progress") {
            entry.engine = {...entry.engine, phase: event.state.phase ?? null, updatedAt};
        } else if (event.type === "ask_pending") {
            entry.engine = {
                ...entry.engine,
                status: "waiting",
                ask: {id: event.ask.key, name: event.ask.spec.ref ?? event.ask.spec.title},
                updatedAt,
            };
            if (this.#store !== null) {
                try {
                    entry.row = this.#store.bumpRevision(event.runId, updatedAt);
                } catch {
                    // revision 推进失败由后续存盘统一上报
                }
            }
        } else if (event.type === "activity" && !event.cached) {
            // 普通内部步骤完成只刷新时间戳，不推进选稿 CAS revision，避免后台审稿步骤无谓打断作者对当前可见快照的早停采用。
            entry.engine = {...entry.engine, updatedAt};
        } else {
            return;
        }
        this.#emitRunFrame(entry);
        this.#changed(entry);
    };

    /* ---------- 状态与摘要 ---------- */

    #state(entry: Entry): FlowRunState {
        const {row, engine} = entry;
        if (row.outcome !== null) return row.outcome;
        if (this.#active.has(row.run)) return "running";
        if (isCompleted(entry)) return "completed";
        const flow = this.#flows.get(row.flow);
        if (flow === undefined || flow.version !== row.flowVersion) return "incompatible";

        if (row.durability === "ephemeral-stream") {
            if (row.ephemeralStatus === "paused") return "paused";
            if (row.ephemeralStatus === "failed") return "failed";
            return "interrupted";
        }

        if (engine.status === "waiting") return "waiting";
        if (engine.status === "failed" && engine.error === PAUSED) return "paused";
        if (engine.status === "failed" && engine.error !== INTERRUPTED && engine.error !== SELECTED) return "failed";
        return "interrupted";
    }

    #summary(entry: Entry): FlowRunSummary {
        const {row, engine, snapshots} = entry;
        const state = this.#state(entry);
        const errorCode =
            state !== "failed"
                ? null
                : (row.durability === "ephemeral-stream" ? row.ephemeralError : engine.error) ?? "step-failed";
        return {
            run: row.run,
            flow: row.flow,
            title: this.#flows.get(row.flow)?.title ?? null,
            ...(row.note === null ? {} : {note: row.note}),
            version: row.flowVersion,
            project: row.project,
            concurrencyKey: row.concurrencyKey,
            durability: row.durability,
            revision: row.revision,
            origin: row.origin,
            state,
            ask: state === "waiting" || state === "incompatible" ? engine.ask : null,
            phase: row.durability === "ephemeral-stream" ? (engine.phase ?? row.ephemeralPhase) : engine.phase,
            error: errorCode,
            spend: row.openCalls > 0 && state !== "running" ? {...row.spend, incomplete: true} : row.spend,
            limits: row.limits,
            snapshots: [...snapshots],
            selectedSnapshotId: row.selection?.snapshotId ?? null,
            earlyStopped: row.earlyStopped,
            unsettledWrite: this.#hasInFlightWrite(row.run) || row.unsettledWriteKey !== null,
            createdAt: row.createdAt,
            updatedAt: Math.max(row.updatedAt, engine.updatedAt, row.endedAt ?? 0),
            endedAt: row.endedAt,
        };
    }

    #clearGraphThrottle(runId: string): void {
        const state = this.#graphThrottle.get(runId);
        if (state === undefined) return;
        state.cancel?.();
        this.#graphThrottle.delete(runId);
    }

    #emitGraph(entry: Entry, persist: boolean, options: {readonly throttled?: boolean} = {}): void {
        const runId = entry.row.run;
        const now = this.options.clock.now();
        let throttle = this.#graphThrottle.get(runId);
        if (throttle === undefined) {
            throttle = {lastEmitAt: Number.NEGATIVE_INFINITY, cancel: null};
            this.#graphThrottle.set(runId, throttle);
        }

        const emitNow = (): void => {
            throttle.cancel?.();
            throttle.cancel = null;
            throttle.lastEmitAt = this.options.clock.now();
            const status = this.#state(entry);
            entry.graph.setStatus(status, throttle.lastEmitAt);
            this.#streamHub.emit(runId, {
                kind: "graph",
                runId,
                graph: entry.graph.compactSnapshot(status),
            });
            if (persist && this.#store !== null && this.#entries.has(runId)) {
                try {
                    this.#store.saveGraph(runId, entry.graph.serialize(), throttle.lastEmitAt);
                } catch {
                    // 图谱快照持久化失败不覆盖主运行结局
                }
            }
        };

        if (!persist && options.throttled === true) {
            const elapsed = now - throttle.lastEmitAt;
            if (elapsed < GRAPH_EMIT_THROTTLE_MS) {
                if (throttle.cancel === null) {
                    const remaining = Math.max(1, GRAPH_EMIT_THROTTLE_MS - elapsed);
                    throttle.cancel = this.options.clock.schedule(() => {
                        throttle.cancel = null;
                        if (this.#entries.has(runId)) emitNow();
                    }, remaining);
                }
                return;
            }
        }

        emitNow();
    }

    #settleGraphForState(entry: Entry, state: FlowRunState, at: number): void {
        if (state === "waiting") {
            entry.graph.settleRunningNodes("cancelled", at, true);
            entry.graph.setStatus(state, at);
            return;
        }
        if (state === "completed") {
            entry.graph.settleRunningNodes("cancelled", at, false);
            const lastLoop = entry.graph.snapshot(state).loopStates?.at(-1);
            const rolledBack = lastLoop?.exitReason === "regressed_rolled_back";
            const lastReadySnapshot = [...entry.snapshots].reverse().find((s) => s.gatePassed && s.status !== "rolled_back");
            entry.graph.finalizeTerminal({
                status: rolledBack ? "rolled_back" : "completed",
                label: rolledBack ? "退化回退完成" : "完成",
                round: lastLoop?.currentRound ?? 0,
                at,
                ...(entry.rootFrontier === undefined ? {} : {frontier: entry.rootFrontier}),
                ...(lastReadySnapshot === undefined ? {} : {snapshotId: lastReadySnapshot.snapshotId}),
            });
            entry.graph.setStatus(state, at);
            return;
        }
        if (state === "failed" || state === "paused" || state === "interrupted" || state === "abandoned") {
            entry.graph.settleRunningNodes(state === "failed" ? "failed" : "cancelled", at, false);
            entry.graph.setStatus(state, at);
        }
    }

    #emitRunFrame(entry: Entry): void {
        const summary = this.#summary(entry);
        this.#streamHub.emit(summary.run, {
            kind: "run",
            runId: summary.run,
            revision: summary.revision,
            status: summary.state,
            ...(summary.error === null ? {} : {errorCode: summary.error}),
            calls: summary.spend.calls,
            openCalls: entry.row.openCalls,
            inputTokens: summary.spend.input,
            cachedTokens: summary.spend.cached,
            outputTokens: summary.spend.output,
            costUsd: summary.spend.incomplete && summary.spend.cost === 0 ? null : summary.spend.cost,
            costComplete: !summary.spend.incomplete,
        });
    }

    #changed(entry: Entry): void {
        const summary = this.#summary(entry);
        for (const listener of [...this.#listeners]) {
            try {
                listener(summary);
            } catch (error) {
                this.options.report("listener-failed", `a workflow listener threw: ${messageOf(error)}`);
            }
        }
    }

    #changedFlow(flow: string): void {
        for (const entry of this.#entries.values()) {
            if (entry.row.flow === flow && entry.row.outcome === null) this.#changed(entry);
        }
    }

    /* ---------- 库打开与载入 ---------- */

    async #open(create: boolean): Promise<RunStore | null> {
        if (this.#closed) throw new Error("the workflow host is closed");
        if (this.#store !== null) return this.#store;
        if (this.#opening !== null) {
            const opened = await this.#opening;
            return opened ?? (create ? this.#open(true) : null);
        }
        if (!create && !RunStore.exists(this.options.path)) return null;
        this.#opening = this.#openNow().finally(() => {
            this.#opening = null;
        });
        return this.#opening;
    }

    async #openNow(): Promise<RunStore> {
        let store: RunStore | null = null;
        try {
            store = await RunStore.open(this.options.path, this.options.clock);
            const engines = new Map((await store.backend.listRunSummaries()).map((summary) => [summary.runId, engineOfSummary(summary)]));
            const snapshotsByRun = store.allSnapshotRefs();
            const graphsByRun = store.allGraphs();
            const entries = store.rows().flatMap((row): Entry[] => {
                const storedGraph = graphsByRun.get(row.run);
                if (row.durability === "ephemeral-stream") {
                    const engine: EngineState = {
                        status: row.ephemeralStatus === "completed" ? "completed" : "failed",
                        version: String(row.flowVersion),
                        ask: null,
                        phase: row.ephemeralPhase,
                        error: row.ephemeralError,
                        updatedAt: row.updatedAt,
                    };
                    const initialStatus = row.outcome ?? row.ephemeralStatus ?? "interrupted";
                    return [{
                        row,
                        engine,
                        snapshots: snapshotsByRun.get(row.run) ?? [],
                        graph: new RunGraphRecorder(row.run, row.flow, initialStatus, row.updatedAt, storedGraph),
                    }];
                }
                const engine = engines.get(row.run);
                if (engine === undefined) {
                    // 已预占过请求但在引擎状态写盘前崩溃：保留为 interrupted 以防重发重复计费。
                    return [{
                        row,
                        engine: {
                            status: "failed",
                            version: String(row.flowVersion),
                            ask: null,
                            phase: null,
                            error: INTERRUPTED,
                            updatedAt: row.updatedAt,
                        },
                        snapshots: snapshotsByRun.get(row.run) ?? [],
                        graph: new RunGraphRecorder(row.run, row.flow, row.outcome ?? "interrupted", row.updatedAt, storedGraph),
                    }];
                }
                return [{
                    row,
                    engine,
                    snapshots: snapshotsByRun.get(row.run) ?? [],
                    graph: new RunGraphRecorder(row.run, row.flow, row.outcome ?? engine.status, row.updatedAt, storedGraph),
                }];
            });
            for (const entry of entries) {
                if (entry.row.outcome === null && isCompleted(entry)) {
                    entry.row = store.end(entry.row.run, "completed", entry.engine.updatedAt);
                }
                // SF-01：重启恢复后收敛持久化图谱中残留的历史 running 节点；
                // 启动期流尚未登记，需以底层引擎状态判定是否正等待人工门（保留 human_gate，其余 running 节点收敛）。
                const isEngineWaiting =
                    entry.row.outcome === null
                    && entry.row.durability === "durable"
                    && entry.engine.status === "waiting";
                const isEngineFailed =
                    entry.row.outcome === null
                    && ((entry.row.durability === "ephemeral-stream" && entry.row.ephemeralStatus === "failed")
                        || (entry.row.durability === "durable"
                            && entry.engine.status === "failed"
                            && entry.engine.error !== PAUSED
                            && entry.engine.error !== INTERRUPTED
                            && entry.engine.error !== SELECTED));
                entry.graph.settleRunningNodes(
                    isEngineFailed ? "failed" : "cancelled",
                    entry.row.updatedAt,
                    isEngineWaiting,
                );
                entry.graph.setStatus(this.#state(entry), entry.row.updatedAt);
                this.#entries.set(entry.row.run, entry);
            }
        } catch (error) {
            store?.close();
            this.#storeFailed(error);
            throw error;
        }
        this.#runner = new WorkflowRunner({}, {onEvent: this.#onEvent}, {
            backend: store.backend,
            values: store.values,
            inlineValueLimitBytes: INLINE_VALUE_BYTES,
            clock: {now: () => new Date(this.options.clock.now())},
            ids: {nextId: (scope) => (scope === "run" ? this.#nextRun : randomUUID())},
            definitions: {
                register: () => undefined,
                resolve: (reference) => {
                    const flow = this.#flows.get(reference.key);
                    if (flow === undefined || String(flow.version) !== reference.version) {
                        throw new Error(`no flow ${reference.key}@${reference.version}`);
                    }
                    return this.#definitionOf(flow);
                },
            },
            activities: {
                callAction: async ({reference, input, context}) => {
                    const active = this.#active.get(context.runId);
                    if (active === undefined) throw new Error(`run ${context.runId} is not being executed`);
                    return await active.execution.step(this.options, stepName(reference), input as JsonValue, context.idempotencyKey) as EngineJson;
                },
                query: () => Promise.reject(new Error("flows have no queries")),
            },
        });
        this.#store = store;
        return store;
    }

    async #use(create: boolean): Promise<RunStore | null> {
        try {
            return await this.#open(create);
        } catch {
            return null;
        }
    }

    async #find(run: string): Promise<FlowOutcome<Entry>> {
        try {
            await this.#open(false);
        } catch {
            return this.#unavailable();
        }
        const entry = this.#entries.get(run);
        return entry === undefined ? refuse("unknown-run", `no run ${run}`) : success(entry);
    }

    async #readDurable<T>(run: string, read: (store: RunStore, entry: Entry, state: WorkflowRunState) => Promise<T>): Promise<FlowOutcome<T>> {
        const found = await this.#find(run);
        if (!found.ok) return found;
        if (this.#store === null) return this.#unavailable();
        try {
            const state = await this.#store.backend.loadRun(run);
            if (state === null) return refuse("unknown-run", `no run ${run}`);
            return success(await read(this.#store, found.value, state));
        } catch (error) {
            return this.#storeFailed(error);
        }
    }

    async #resolveProject(reference: string): Promise<FlowOutcome<{readonly id: string; readonly name: string}>> {
        const resolved = await this.options.projects.resolve(reference);
        if (!resolved.ok) return refuse("project-unavailable", resolved.detail);
        return resolved.value === null ? refuse("project-unavailable", `no project ${reference}`) : success(resolved.value);
    }

    #storeFailed(error: unknown): Failure {
        this.options.report("store-failed", `the workflow run store failed: ${messageOf(error)}`);
        return refuse("store-unavailable", messageOf(error));
    }

    #unavailable(): Failure {
        return refuse("store-unavailable", "the workflow run store is not available");
    }

    #definitionOf(flow: FlowDefinition): AnyWorkflowDefinition {
        const version = String(flow.version);
        return {
            key: flow.id,
            version,
            manifestHash: `${flow.id}@${version}`,
            run: async (wf: Parameters<AnyWorkflowDefinition["run"]>[0], args: EngineJson) => {
                const rootScope = flowGraphStorage.getStore();
                if (rootScope === undefined) {
                    throw new Error(`missing root graph scope for durable flow ${flow.id}`);
                }
                const entry = this.#entries.get(rootScope.runId);
                if (entry === undefined) {
                    throw new Error(`no host entry for durable run ${rootScope.runId}`);
                }
                const active = this.#active.get(rootScope.runId);
                const context = this.#buildFlowContext(entry, flow, rootScope, {
                    durable: true,
                    ...(active === undefined ? {} : {signal: active.execution.runSignal}),
                    runStep: async (name, stepInput) =>
                        await wf.callAction(stepReference(flow, name), stepInput as EngineJson) as JsonValue,
                    runAll: async (branches) =>
                        (await wf.all(branches.map((branch) => async () => await branch() as unknown as EngineJson))) as unknown[],
                    runMap: async <TItem, TResult>(
                        items: readonly TItem[],
                        fn: (item: TItem, index: number) => Promise<TResult>,
                        concurrency: number,
                    ): Promise<TResult[]> =>
                        (await wf.map(
                            [...items],
                            async (item, index) => await fn(item, index) as unknown as EngineJson,
                            {concurrency},
                        )) as unknown as TResult[],
                    runAsk: async (name, shown) => {
                        if (flow.asks[name] === undefined) throw new FlowError("step-failed", `the flow has no ask "${name}"`);
                        await wf.checkpoint({ask: name, shown: shown as EngineJson});
                        return await wf.ask({kind: "approve", title: name, ref: name}) as JsonValue;
                    },
                    phase: (key) => wf.progress({phase: key}),
                });
                return await flowGraphStorage.run(rootScope, () => flow.run(context, args as JsonValue)) as EngineJson;
            },
        };
    }

    #buildFlowContext(
        entry: Entry,
        flow: FlowDefinition,
        rootScope: FlowGraphScope,
        adapter: {
            readonly durable: boolean;
            readonly signal?: AbortSignal;
            runStep(name: string, input: JsonValue): Promise<JsonValue>;
            runAll(branches: readonly (() => Promise<unknown>)[]): Promise<unknown[]>;
            runMap<TItem, TResult>(
                items: readonly TItem[],
                fn: (item: TItem, index: number) => Promise<TResult>,
                concurrency: number,
            ): Promise<TResult[]>;
            runAsk(name: string, shown: JsonValue): Promise<JsonValue>;
            phase(key: string): void;
        },
    ): FlowContext {
        const recorder = entry.graph;
        const clock = this.options.clock;
        const emitGraph = (persist = false, throttled = false): void =>
            this.#emitGraph(entry, persist, {throttled});

        const stepImpl = async <T = JsonValue>(name: string, input: JsonValue, meta?: FlowStepCallMeta): Promise<T> => {
            const scope = flowGraphStorage.getStore() ?? rootScope;
            const nodeId = nextScopedNodeId(scope, name);
            const stepMeta: NonNullable<FlowGraphScope["currentStepMeta"]> = {
                nodeId,
                ...(meta?.label === undefined ? {} : {label: meta.label}),
                ...(meta?.actorTag === undefined ? {} : {actorTag: meta.actorTag}),
                ...(meta?.stageId === undefined ? {} : {stageId: meta.stageId}),
                ...(meta?.branchKey === undefined ? {} : {branchKey: meta.branchKey}),
                round: meta?.round ?? scope.round,
                executed: false,
            };
            const stepScope: FlowGraphScope = {
                ...scope,
                currentStepNodeId: nodeId,
                currentStepMeta: stepMeta,
            };
            // MF-02：始终在 `stepScope` 内执行 `adapter.runStep`；仅当 `Execution.step` 未实际执行（即确认命中 `nb-workflow` 账本缓存重放）时标记 `cacheHit`。
            const value = await flowGraphStorage.run(stepScope, () => adapter.runStep(name, input));
            if (adapter.durable && scope.batch === undefined && !stepMeta.executed) {
                const defStep = name === INLINE_SUBAGENT_STEP ? undefined : flow.steps[name];
                const kind = name === INLINE_SUBAGENT_STEP ? "subagent" : defStep === undefined ? "action" : nodeKindOfStep(defStep.kind);
                recorder.markReplayedOrEnsure(
                    {
                        nodeId,
                        stepName: name,
                        label: stepMeta.label ?? defStep?.label ?? name,
                        kind,
                        round: stepMeta.round,
                        ...(stepMeta.stageId ?? defStep?.stageId ? {stageId: stepMeta.stageId ?? defStep?.stageId} : {}),
                        ...(stepMeta.branchKey === undefined ? {} : {branchKey: stepMeta.branchKey}),
                        ...(stepMeta.actorTag ?? defStep?.actorTag ? {actorTag: stepMeta.actorTag ?? defStep?.actorTag} : {}),
                    },
                    scope.frontier,
                    clock.now(),
                );
            }
            return value as T;
        };

        return {
            step: stepImpl,
            subagent: async (request: FlowSubagentRequest, meta?: FlowStepCallMeta): Promise<FlowSubagentReply> => {
                if (flow.capabilities?.subagent !== true) {
                    throw new FlowError(
                        "capability-denied",
                        `flow "${flow.id}" does not declare capabilities.subagent: true`,
                    );
                }
                const mergedMeta: FlowStepCallMeta = {
                    ...meta,
                    label: meta?.label ?? request.label ?? `子代理 (${request.profile})`,
                    ...(meta?.actorTag ?? request.actorTag ? {actorTag: meta?.actorTag ?? request.actorTag} : {}),
                };
                return await stepImpl<FlowSubagentReply>(
                    INLINE_SUBAGENT_STEP,
                    request as unknown as JsonValue,
                    mergedMeta,
                );
            },
            all: async <const Branches extends readonly (() => Promise<unknown>)[]>(
                branches: Branches,
                options?: FlowAllOptions,
            ) => {
                const parentScope = flowGraphStorage.getStore() ?? rootScope;
                const allId = nextScopedNodeId(parentScope, "all");
                if (parentScope.batch !== undefined || branches.length === 0) {
                    return (await adapter.runAll(branches)) as {
                        -readonly [K in keyof Branches]: Awaited<ReturnType<Branches[K]>>;
                    };
                }
                const forkSources = [...parentScope.frontier.prevNodeIds];
                const entryEdgeKind: WorkflowGraphEdgeKind =
                    parentScope.frontier.nextEdgeKind === "loop_back" ? "loop_back" : "fork";
                const entryEdgeLabel = parentScope.frontier.nextEdgeLabel;
                const entryEdgeRound = parentScope.frontier.nextEdgeRound;

                const childScopes: FlowGraphScope[] = branches.map((_, index) => ({
                    runId: parentScope.runId,
                    path: `${allId}:b${String(index)}`,
                    round: parentScope.round,
                    ...(options?.stageId ?? parentScope.stageId ? {stageId: options?.stageId ?? parentScope.stageId} : {}),
                    branchKey: options?.branchLabels?.[index] ?? `branch-${String(index)}`,
                    ...(parentScope.actorTag === undefined ? {} : {actorTag: parentScope.actorTag}),
                    frontier: {
                        prevNodeIds: [...forkSources],
                        nextEdgeKind: entryEdgeKind,
                        ...(entryEdgeLabel === undefined ? {} : {nextEdgeLabel: entryEdgeLabel}),
                        ...(entryEdgeRound === undefined ? {} : {nextEdgeRound: entryEdgeRound}),
                    },
                    seq: 0,
                }));

                const results = await adapter.runAll(
                    branches.map((branch, index) => () => flowGraphStorage.run(childScopes[index]!, branch)),
                );
                const tailIds = uniqueStrings(childScopes.flatMap((child) => child.frontier.prevNodeIds));
                if (tailIds.length > 0) {
                    parentScope.frontier.prevNodeIds = tailIds;
                    parentScope.frontier.nextEdgeKind = tailIds.length > 1 ? "join" : "normal";
                    delete parentScope.frontier.nextEdgeLabel;
                    delete parentScope.frontier.nextEdgeRound;
                }
                return results as {
                    -readonly [K in keyof Branches]: Awaited<ReturnType<Branches[K]>>;
                };
            },
            map: async <TItem, TResult>(
                items: readonly TItem[],
                fn: (item: TItem, index: number) => Promise<TResult>,
                options?: FlowMapOptions<TItem, TResult>,
            ): Promise<TResult[]> => {
                if (items.length === 0) return [];
                const parentScope = flowGraphStorage.getStore() ?? rootScope;
                const mapId = options?.id ? `${parentScope.path}/${options.id}` : nextScopedNodeId(parentScope, "map");
                const concurrency = normalizeMapConcurrency(options?.concurrency, items.length);
                const failFast = options?.failFast !== false;

                // 扇出项数 <= 4：自然展开并行支线与 fork/join 边，同样尊重 `failFast: false` 与控制流中断分类。
                if (items.length <= MAP_BATCH_FOLD_THRESHOLD && parentScope.batch === undefined) {
                    const forkSources = [...parentScope.frontier.prevNodeIds];
                    const entryEdgeKind: WorkflowGraphEdgeKind =
                        parentScope.frontier.nextEdgeKind === "loop_back" ? "loop_back" : "fork";
                    const entryEdgeLabel = parentScope.frontier.nextEdgeLabel;
                    const entryEdgeRound = parentScope.frontier.nextEdgeRound;

                    const childScopes: FlowGraphScope[] = items.map((item, index) => {
                        const itemActor = options?.itemActorTag?.(item, index) ?? options?.actorTag ?? parentScope.actorTag;
                        return {
                            runId: parentScope.runId,
                            path: `${mapId}:item${String(index)}`,
                            round: parentScope.round,
                            ...(options?.stageId ?? parentScope.stageId ? {stageId: options?.stageId ?? parentScope.stageId} : {}),
                            branchKey: options?.itemLabel?.(item, index) ?? `item-${String(index)}`,
                            ...(itemActor === undefined ? {} : {actorTag: itemActor}),
                            frontier: {
                                prevNodeIds: [...forkSources],
                                nextEdgeKind: entryEdgeKind,
                                ...(entryEdgeLabel === undefined ? {} : {nextEdgeLabel: entryEdgeLabel}),
                                ...(entryEdgeRound === undefined ? {} : {nextEdgeRound: entryEdgeRound}),
                            },
                            seq: 0,
                        };
                    });

                    const smallFailures: Array<{readonly index: number; readonly error: unknown}> = [];
                    const results = await adapter.runMap(
                        items,
                        async (item, index) => {
                            adapter.signal?.throwIfAborted();
                            const child = childScopes[index]!;
                            const beforeSeq = child.seq;
                            const itemStartedAt = clock.now();
                            try {
                                const value = await flowGraphStorage.run(child, () => fn(item, index));
                                // 若回调内部未调用任何 `flow.step`，为该并行支线补建轻量动作节点以保证 fork/join 边可见。
                                if (child.seq === beforeSeq) {
                                    const syntheticId = `${child.path}/item`;
                                    if (adapter.durable && recorder.hasCompletedNode(syntheticId)) {
                                        recorder.markReplayedOrEnsure(
                                            {
                                                nodeId: syntheticId,
                                                label: options?.itemLabel?.(item, index) ?? `${options?.label ?? "分支"} #${String(index + 1)}`,
                                                kind: "action",
                                                round: child.round,
                                                ...(child.stageId === undefined ? {} : {stageId: child.stageId}),
                                                ...(child.branchKey === undefined ? {} : {branchKey: child.branchKey}),
                                                ...(child.actorTag === undefined ? {} : {actorTag: child.actorTag}),
                                            },
                                            child.frontier,
                                            clock.now(),
                                        );
                                    } else {
                                        recorder.startNode({
                                            nodeId: syntheticId,
                                            label: options?.itemLabel?.(item, index) ?? `${options?.label ?? "分支"} #${String(index + 1)}`,
                                            kind: "action",
                                            round: child.round,
                                            ...(child.stageId === undefined ? {} : {stageId: child.stageId}),
                                            ...(child.branchKey === undefined ? {} : {branchKey: child.branchKey}),
                                            ...(child.actorTag === undefined ? {} : {actorTag: child.actorTag}),
                                            startedAt: itemStartedAt,
                                            inputPreview: summarizeGraphPreview(item, 160),
                                            frontier: child.frontier,
                                        });
                                        recorder.finishNode({
                                            nodeId: syntheticId,
                                            status: "completed",
                                            endedAt: clock.now(),
                                            outputPreview: summarizeGraphPreview(value, 160),
                                        });
                                        emitGraph(false, true);
                                    }
                                }
                                return value;
                            } catch (error) {
                                const interruption = classifyControlInterruption(error);
                                if (interruption !== null) throw error;
                                if (failFast) throw error;
                                smallFailures.push({index, error});
                                return undefined as unknown as TResult;
                            }
                        },
                        concurrency,
                    );
                    const tailIds = uniqueStrings(childScopes.flatMap((child) => child.frontier.prevNodeIds));
                    if (tailIds.length > 0) {
                        parentScope.frontier.prevNodeIds = tailIds;
                        parentScope.frontier.nextEdgeKind = tailIds.length > 1 ? "join" : "normal";
                        delete parentScope.frontier.nextEdgeLabel;
                        delete parentScope.frontier.nextEdgeRound;
                    }
                    emitGraph(true);
                    if (smallFailures.length > 0) {
                        smallFailures.sort((left, right) => left.index - right.index);
                        throw smallFailures[0]!.error;
                    }
                    return results;
                }

                // 扇出项数 > 4：自动折叠为单张 `batch` 叠卡节点，逐项统计进度、失败数与待核标记。
                if (adapter.durable && parentScope.batch === undefined && recorder.hasCompletedNode(mapId)) {
                    let anyItemExecuted = false;
                    const replayed = await adapter.runMap(
                        items,
                        async (item, index) => {
                            const child: FlowGraphScope = {
                                runId: parentScope.runId,
                                path: `${mapId}:item${String(index)}`,
                                round: parentScope.round,
                                ...(options?.stageId ?? parentScope.stageId ? {stageId: options?.stageId ?? parentScope.stageId} : {}),
                                branchKey: `item-${String(index)}`,
                                batch: {batchNodeId: mapId, itemIndex: index},
                                frontier: {prevNodeIds: [], nextEdgeKind: "normal"},
                                seq: 0,
                            };
                            const beforeUpdated = recorder.snapshot().updatedAt;
                            const val = await flowGraphStorage.run(child, () => fn(item, index));
                            if (recorder.snapshot().updatedAt !== beforeUpdated) anyItemExecuted = true;
                            return val;
                        },
                        concurrency,
                    );
                    if (!anyItemExecuted) {
                        recorder.markReplayedOrEnsure(
                            {
                                nodeId: mapId,
                                label: options?.label ?? `批量处理 ×${String(items.length)}`,
                                kind: "batch",
                                round: parentScope.round,
                                ...(options?.stageId ?? parentScope.stageId ? {stageId: options?.stageId ?? parentScope.stageId} : {}),
                                ...(options?.actorTag ?? parentScope.actorTag ? {actorTag: options?.actorTag ?? parentScope.actorTag} : {}),
                            },
                            parentScope.frontier,
                            clock.now(),
                        );
                    }
                    return replayed;
                }

                const batchStartedAt = clock.now();
                const batchItems: WorkflowGraphBatchItem[] = items.map((item, index) => {
                    const itemActor = options?.itemActorTag?.(item, index) ?? options?.actorTag;
                    return {
                        index,
                        key: `${mapId}:${String(index)}`,
                        label: options?.itemLabel?.(item, index) ?? `#${String(index + 1)}`,
                        status: "pending",
                        ...(itemActor === undefined ? {} : {actorTag: itemActor}),
                    };
                });

                if (parentScope.batch === undefined) {
                    recorder.startNode({
                        nodeId: mapId,
                        label: options?.label ?? `批量处理 ×${String(items.length)}`,
                        kind: "batch",
                        round: parentScope.round,
                        ...(options?.stageId ?? parentScope.stageId ? {stageId: options?.stageId ?? parentScope.stageId} : {}),
                        ...(options?.actorTag ?? parentScope.actorTag ? {actorTag: options?.actorTag ?? parentScope.actorTag} : {}),
                        startedAt: batchStartedAt,
                        batchSummary: {total: items.length, completed: 0, running: 0, failed: 0, flagged: 0},
                        batchItems,
                        frontier: parentScope.frontier,
                    });
                    emitGraph(true);
                }

                const failures: Array<{readonly index: number; readonly error: unknown}> = [];
                const runItem = async (item: TItem, index: number): Promise<TResult> => {
                    adapter.signal?.throwIfAborted();
                    const itemStart = clock.now();
                    if (parentScope.batch === undefined) {
                        recorder.updateBatchItem(mapId, index, {status: "running"}, itemStart);
                        emitGraph(false, true);
                    }
                    const child: FlowGraphScope = {
                        runId: parentScope.runId,
                        path: `${mapId}:item${String(index)}`,
                        round: parentScope.round,
                        ...(options?.stageId ?? parentScope.stageId ? {stageId: options?.stageId ?? parentScope.stageId} : {}),
                        branchKey: `item-${String(index)}`,
                        ...(options?.itemActorTag?.(item, index) ?? options?.actorTag ?? parentScope.actorTag
                            ? {actorTag: options?.itemActorTag?.(item, index) ?? options?.actorTag ?? parentScope.actorTag}
                            : {}),
                        batch: parentScope.batch ?? {batchNodeId: mapId, itemIndex: index},
                        frontier: {prevNodeIds: [], nextEdgeKind: "normal"},
                        seq: 0,
                    };
                    try {
                        const result = await flowGraphStorage.run(child, () => fn(item, index));
                        const itemEnd = clock.now();
                        if (parentScope.batch === undefined) {
                            const flagged = options?.isFlagged?.(result, item, index) === true;
                            recorder.updateBatchItem(
                                mapId,
                                index,
                                {
                                    status: "completed",
                                    durationMs: Math.max(0, itemEnd - itemStart),
                                    flagged,
                                    ioPreview: summarizeGraphPreview(result, 120),
                                },
                                itemEnd,
                            );
                            emitGraph(false, true);
                        }
                        return result;
                    } catch (error) {
                        const itemEnd = clock.now();
                        const interruption = classifyControlInterruption(error);
                        if (interruption === "suspend") {
                            // 挂起等待人工门不是失败，原样抛出让内核挂起。
                            throw error;
                        }
                        if (interruption === "cancel") {
                            if (parentScope.batch === undefined) {
                                recorder.updateBatchItem(
                                    mapId,
                                    index,
                                    {
                                        status: "cancelled",
                                        durationMs: Math.max(0, itemEnd - itemStart),
                                    },
                                    itemEnd,
                                );
                                emitGraph(false, true);
                            }
                            // 取消/暂停/早停必须无视 `failFast` 立即中止剩余派发。
                            throw error;
                        }
                        if (parentScope.batch === undefined) {
                            recorder.updateBatchItem(
                                mapId,
                                index,
                                {
                                    status: "failed",
                                    durationMs: Math.max(0, itemEnd - itemStart),
                                    error: messageOf(error),
                                },
                                itemEnd,
                            );
                            emitGraph(false, true);
                        }
                        if (failFast) throw error;
                        failures.push({index, error});
                        return undefined as unknown as TResult;
                    }
                };

                try {
                    const results = await adapter.runMap(items, runItem, concurrency);
                    if (failures.length > 0) {
                        failures.sort((left, right) => left.index - right.index);
                        throw failures[0]!.error;
                    }
                    if (parentScope.batch === undefined) {
                        recorder.finishNode({
                            nodeId: mapId,
                            status: "completed",
                            endedAt: clock.now(),
                            durationMs: Math.max(0, clock.now() - batchStartedAt),
                        });
                        emitGraph(true);
                    }
                    return results;
                } catch (error) {
                    const interruption = classifyControlInterruption(error);
                    if (interruption === "suspend") {
                        if (parentScope.batch === undefined) emitGraph(true);
                        throw error;
                    }
                    if (parentScope.batch === undefined) {
                        recorder.finishNode({
                            nodeId: mapId,
                            status: interruption === "cancel" ? "cancelled" : "failed",
                            endedAt: clock.now(),
                            durationMs: Math.max(0, clock.now() - batchStartedAt),
                            ...(interruption === "cancel" ? {} : {error: messageOf(error)}),
                        });
                        emitGraph(true);
                    }
                    throw error;
                }
            },
            loop: async <TSnapshot, TReport = JsonValue>(
                options: FlowLoopOptions<TSnapshot>,
                fn: (input: {readonly round: number; readonly currentSnapshot: TSnapshot}) => Promise<FlowLoopRoundOutcome<TSnapshot, TReport>>,
            ): Promise<FlowLoopResult<TSnapshot, TReport>> => {
                const parentScope = flowGraphStorage.getStore() ?? rootScope;
                const loopKind = options.loopKind ?? "reflect";
                const hardCap = options.hardCap ?? Math.max(options.maxRounds, 1);

                recorder.upsertLoopState(
                    {
                        stageId: options.id,
                        label: options.label,
                        loopKind,
                        currentRound: 0,
                        maxRounds: options.maxRounds,
                    },
                    clock.now(),
                );

                return await runBoundedLoop<TSnapshot, TReport>({
                    initialSnapshot: options.initialSnapshot,
                    maxRounds: options.maxRounds,
                    hardCap,
                    ...(adapter.signal === undefined ? {} : {signal: adapter.signal}),
                    onRoundStart: ({round}) => {
                        recorder.upsertLoopState(
                            {
                                stageId: options.id,
                                label: options.label,
                                loopKind,
                                currentRound: round,
                                maxRounds: options.maxRounds,
                            },
                            clock.now(),
                        );
                        emitGraph(false);
                    },
                    executeRound: async ({round, currentSnapshot}) => {
                        const roundScope: FlowGraphScope = {
                            runId: parentScope.runId,
                            path: `${parentScope.path}/loop[${options.id}]:r${String(round)}`,
                            round,
                            stageId: options.id,
                            ...(parentScope.branchKey === undefined ? {} : {branchKey: parentScope.branchKey}),
                            ...(parentScope.actorTag === undefined ? {} : {actorTag: parentScope.actorTag}),
                            ...(parentScope.batch === undefined ? {} : {batch: parentScope.batch}),
                            frontier: parentScope.frontier,
                            seq: 0,
                        };
                        return await flowGraphStorage.run(roundScope, () => fn({round, currentSnapshot}));
                    },
                    onRoundEnd: ({round, maxRounds, willLoopBack, loopBackLabel}) => {
                        if (willLoopBack) {
                            parentScope.frontier.nextEdgeKind = "loop_back";
                            parentScope.frontier.nextEdgeRound = round;
                            parentScope.frontier.nextEdgeLabel =
                                loopBackLabel ?? defaultLoopBackLabel(round, maxRounds, loopKind);
                        }
                        emitGraph(true);
                    },
                    onLoopExit: ({stopReason, roundsExecuted}) => {
                        recorder.upsertLoopState(
                            {
                                stageId: options.id,
                                label: options.label,
                                loopKind,
                                currentRound: roundsExecuted,
                                maxRounds: options.maxRounds,
                                exitReason: stopReason,
                            },
                            clock.now(),
                        );
                        parentScope.frontier.nextEdgeKind =
                            parentScope.frontier.prevNodeIds.length > 1 ? "join" : "normal";
                        parentScope.frontier.nextEdgeLabel = loopExitLabel(stopReason, loopKind);
                        delete parentScope.frontier.nextEdgeRound;
                        emitGraph(true);
                    },
                });
            },
            ask: async <T = JsonValue>(name: string, shown: JsonValue): Promise<T> => {
                const scope = flowGraphStorage.getStore() ?? rootScope;
                const nodeId = nextScopedNodeId(scope, `ask:${name}`);
                if (adapter.durable && scope.batch === undefined && recorder.hasCompletedNode(nodeId)) {
                    const replayed = await adapter.runAsk(name, shown);
                    recorder.markReplayedOrEnsure(
                        {
                            nodeId,
                            stepName: name,
                            label: textTitleOf(flow.asks[name]?.title, name),
                            kind: "human_gate",
                            round: scope.round,
                            ...(scope.stageId === undefined ? {} : {stageId: scope.stageId}),
                            ...(scope.branchKey === undefined ? {} : {branchKey: scope.branchKey}),
                        },
                        scope.frontier,
                        clock.now(),
                    );
                    return replayed as T;
                }
                const askStartedAt = clock.now();
                const askTitle = textTitleOf(flow.asks[name]?.title, name);
                if (scope.batch === undefined) {
                    recorder.startNode({
                        nodeId,
                        stepName: name,
                        label: askTitle,
                        kind: "human_gate",
                        round: scope.round,
                        ...(scope.stageId === undefined ? {} : {stageId: scope.stageId}),
                        ...(scope.branchKey === undefined ? {} : {branchKey: scope.branchKey}),
                        startedAt: askStartedAt,
                        inputPreview: summarizeGraphPreview(shown, 200),
                        frontier: scope.frontier,
                    });
                    emitGraph(true);
                }
                const answer = await adapter.runAsk(name, shown);
                if (scope.batch === undefined) {
                    recorder.finishNode({
                        nodeId,
                        status: "completed",
                        endedAt: clock.now(),
                        durationMs: Math.max(0, clock.now() - askStartedAt),
                        outputPreview: summarizeGraphPreview(answer, 200),
                    });
                    emitGraph(true);
                }
                return answer as T;
            },
            phase: (key) => adapter.phase(key),
        };
    }
}

/* ---------- 引擎适配 ---------- */

function classifyControlInterruption(error: unknown): "suspend" | "cancel" | null {
    if (error instanceof SuspendSignal) return "suspend";
    if (error instanceof WorkflowCancelledError) return "cancel";
    if (error instanceof FlowError && (error.code === PAUSED || error.code === INTERRUPTED || error.code === SELECTED)) {
        return "cancel";
    }
    return null;
}

function normalizeMapConcurrency(requested: number | undefined, itemCount: number): number {
    if (requested === undefined) {
        return Math.max(1, Math.min(4, MAX_MAP_CONCURRENCY, itemCount));
    }
    if (!Number.isSafeInteger(requested) || requested < 1) {
        throw new FlowError("invalid-input", `flow.map concurrency must be a positive integer, got ${String(requested)}`);
    }
    return Math.max(1, Math.min(requested, MAX_MAP_CONCURRENCY, itemCount));
}

const stepReference = (flow: FlowDefinition, name: string): string => `${flow.id}/${name}@${String(flow.version)}`;
const stepName = (reference: string): string => reference.slice(reference.indexOf("/") + 1, reference.lastIndexOf("@"));

function noteOf(note: string | undefined): string | null {
    const line = (note ?? "").replace(/\s+/gu, " ").trim();
    return line === "" ? null : [...line].slice(0, FLOW_NOTE_MAX).join("");
}

function textTitleOf(text: FlowDefinition["title"] | string | undefined, fallback: string): string {
    if (text === undefined) return fallback;
    if (typeof text === "string") return text;
    if ("key" in text) return fallback;
    const localized = text as Readonly<Record<string, string>>;
    return localized["zh-CN"] ?? localized["en-US"] ?? fallback;
}

function catalogEntryOf(flow: FlowDefinition): FlowCatalogEntry | null {
    const catalog = flow.catalog;
    if (catalog === undefined || catalog.agentAccess === "none") return null;
    return {
        flow: flow.id,
        version: flow.version,
        title: textTitleOf(catalog.title ?? flow.title, flow.id),
        summary: catalog.summary,
        ...(catalog.whenToUse === undefined ? {} : {whenToUse: catalog.whenToUse}),
        ...(catalog.inputSchema === undefined ? {} : {inputSchema: catalog.inputSchema}),
        agentAccess: catalog.agentAccess,
        capabilities: {
            subagent: flow.capabilities?.subagent === true,
            tool: flow.capabilities?.tool === true,
        },
    };
}

function uniqueStrings(values: readonly string[]): string[] {
    return [...new Set(values)];
}

async function runBoundedConcurrency<TItem, TResult>(
    items: readonly TItem[],
    fn: (item: TItem, index: number) => Promise<TResult>,
    concurrency: number,
): Promise<TResult[]> {
    const results = new Array<TResult>(items.length);
    const errors: Array<{readonly index: number; readonly error: unknown}> = [];
    let nextIndex = 0;
    const worker = async (): Promise<void> => {
        while (errors.length === 0) {
            const current = nextIndex++;
            if (current >= items.length) return;
            try {
                results[current] = await fn(items[current]!, current);
            } catch (error) {
                errors.push({index: current, error});
            }
        }
    };
    const count = Math.max(1, Math.min(concurrency, items.length));
    await Promise.all(Array.from({length: count}, () => worker()));
    if (errors.length > 0) {
        errors.sort((left, right) => left.index - right.index);
        throw errors[0]!.error;
    }
    return results;
}

const shownOf = (value: JsonValue): {readonly ask: string; readonly shown: JsonValue} =>
    value as unknown as {readonly ask: string; readonly shown: JsonValue};

async function decode(store: RunStore, value: WorkflowValue): Promise<JsonValue> {
    return (value.kind === "inline" ? value.value : await store.values.get(value.ref)) as JsonValue;
}

function engineOfSummary(summary: SqliteEngineSummary): EngineState {
    const ask = summary.pendingAsks[0];
    return {
        status: summary.status,
        version: summary.definition.version,
        ask: ask === undefined ? null : {id: ask.key, name: ask.ref ?? ask.title},
        phase: summary.progress?.phase ?? null,
        error: summary.errorCode ?? null,
        updatedAt: Date.parse(summary.updatedAt),
    };
}

function engineOfState(state: WorkflowRunState): EngineState {
    return engineOfSummary({
        ...state,
        pendingAsks: state.pendingAsks.map(({key, spec}) => ({
            key,
            title: spec.title,
            ...(spec.ref === undefined ? {} : {ref: spec.ref}),
        })),
    });
}

function engineOfView(view: RunView): EngineState {
    const ask = view.pendingAsks[0];
    return {
        status: view.status,
        version: view.workflowVersion,
        ask: ask === undefined ? null : {id: ask.key, name: ask.spec.ref ?? ask.spec.title},
        phase: view.progress?.phase ?? null,
        error: view.errorCode ?? null,
        updatedAt: Date.parse(view.updatedAt),
    };
}
