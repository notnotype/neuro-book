/**
 * `nbook.workflow` 对其它插件公开的合同（docs/specs/workflow/host.md）：服务端的按调用方登记与运行服务 `workflowHostKey`，
 * 以及面向浏览器窗口的远程合同 `workflowRunsContract`。本模块跨端共享，不导入任何 `node:*`、`bun:*` 或 DOM。
 */

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import type {JsonValue, ModelInfo} from "@notnotype/nb-harness/kernel/contracts";
import type {Text} from "@notnotype/nb-ui/text";
import type {Ref} from "@vue/reactivity";
import type {Component} from "vue";
import type {
    ExecutionDurabilityMode,
    WorkflowCandidateSnapshotRef,
    WorkflowGraphBatchItem,
    WorkflowGraphBatchSummary,
    WorkflowGraphEdge,
    WorkflowGraphEdgeKind,
    WorkflowGraphLoopState,
    WorkflowGraphNode,
    WorkflowGraphNodeDetail,
    WorkflowGraphNodeFinding,
    WorkflowGraphNodeKind,
    WorkflowGraphNodeStatus,
    WorkflowGraphNodeUsage,
    WorkflowGraphSnapshot,
    WorkflowLoopKind,
    WorkflowSelectionReceipt,
    WorkflowStageUnit,
    WorkflowStepState,
    WorkflowStreamDelta,
    WorkflowStreamFrame,
} from "@notnotype/nb-workflow/protocol";
import {Type} from "typebox";
import type {Static, TSchema} from "typebox";

import {TextSchema} from "nbook/shared/text";

export type {
    ExecutionDurabilityMode,
    JsonValue,
    WorkflowCandidateSnapshotRef,
    WorkflowGraphBatchItem,
    WorkflowGraphBatchSummary,
    WorkflowGraphEdge,
    WorkflowGraphEdgeKind,
    WorkflowGraphLoopState,
    WorkflowGraphNode,
    WorkflowGraphNodeDetail,
    WorkflowGraphNodeFinding,
    WorkflowGraphNodeKind,
    WorkflowGraphNodeStatus,
    WorkflowGraphNodeUsage,
    WorkflowGraphSnapshot,
    WorkflowLoopKind,
    WorkflowSelectionReceipt,
    WorkflowStageUnit,
    WorkflowStepState,
    WorkflowStreamDelta,
    WorkflowStreamFrame,
};

/** `nbook.workflow` 贡献给 `nbook.agent` 的四个一等工具 ID。 */
export const WORKFLOW_TOOL_IDS = {
    list: "nbook.workflow.list",
    run: "nbook.workflow.run",
    status: "nbook.workflow.status",
    stop: "nbook.workflow.stop",
} as const;

/** 在运行视图里打开一次运行的命令，参数 `{run, node?}`；后台任务的行与别的插件用它。 */
export const OPEN_RUN_COMMAND = "nbook.workflow.open";

/** 宿主技术防死循环的默认请求次数上限；`cost` 缺省为 `null`（只记账显示，不设拦截）。 */
export const DEFAULT_FLOW_MAX_CALLS = 32;
/** 分页读取候选快照正文的默认单页最大转义后 UTF-8 字节预算（远低于 1 MiB RPC 单帧上限）。 */
export const DEFAULT_SNAPSHOT_SLICE_MAX_BYTES = 128 * 1024;
export const MAX_SNAPSHOT_SLICE_BYTES = 256 * 1024;

/**
 * 步骤与流程里带稳定码的失败。`code` 给程序与界面分支；`detail` 是已脱敏的诊断原文，只进“详情”，不进遥测。
 * 步骤抛出的其它未分类异常统一归为 `step-failed`。
 */
export class FlowError extends Error {
    constructor(readonly code: string, readonly detail: string = code) {
        super(detail);
        this.name = "FlowError";
    }
}

export interface CandidateSnapshotInput {
    readonly snapshotId: string;
    readonly parentSnapshotId: string | null;
    readonly round: number;
    readonly label: string;
    readonly content: string;
    readonly contentHash: string;
    readonly gatePassed: boolean;
    readonly status: "ready" | "rolled_back" | "needs_review";
    readonly branchId?: string;
    readonly artifactKind?: string;
    readonly metadata?: JsonValue;
}

export interface FlowFindingInput {
    readonly round: number;
    readonly findingId: string;
    readonly severity: "blocker" | "major" | "minor";
    readonly category: string;
    readonly verified: boolean;
    readonly summary: string;
    readonly metadata?: JsonValue;
}

/** 步骤执行上下文。 */
export interface StepContext {
    readonly run: string;
    /** 作品 id。 */
    readonly project: string;
    /** 停下、早停选稿、超时或宿主关停时 abort。 */
    readonly signal: AbortSignal;
    /** 确定性幂等键：重跑同一步且输入不变时保持一致。 */
    readonly key: string;
    /** 本次执行实例的唯一 id。 */
    readonly execution: string;
    /** 若上次进程崩溃或中止遗留了同一写入步骤的持久未决写标记，返回该幂等键供写入方先行对账。 */
    readonly reconcilingWriteKey: string | null;
    /** 临时借用作品租约并在回调结束后立即释放；切勿把长耗时模型请求包在租约内。 */
    withBook<T>(use: (project: string) => Promise<T>): Promise<T>;
    /** 登记一份不可变候选快照（同步递增运行 revision 并广播 `artifact` 流帧）。 */
    putSnapshot(snapshot: CandidateSnapshotInput): Promise<WorkflowCandidateSnapshotRef>;
    /** 向实时流广播一条已核验的结构化审校发现。 */
    emitFinding(finding: FlowFindingInput): void;
}

export interface FlowModelRequest {
    /** 单个角色（如 `"main"`）；或使用 `roles` 提供按序回退链（如 `["fast", "main"]`）。 */
    readonly role?: string;
    readonly roles?: readonly string[];
    /**
     * 作者给这一步选的模型：`<服务商>/<模型>` 或 `role:<角色>`。给了就不看 `role`、`roles`；它用不了时这一步失败，不悄悄换成别的。
     */
    readonly model?: string;
    /** 固定提示词缓存分片后缀（缺省取实际解析出的角色名）。 */
    readonly cacheScope?: string;
    readonly cacheRetention?: "none" | "short" | "long";
    readonly system: string;
    readonly user: string;
    readonly maxTokens: number;
    readonly temperature?: number;
    readonly disableReasoning?: boolean;
    readonly effort?: string;
    /** 为真时撞上输出长度上限不直接抛 `model-length`，而是原样交回 `stopReason: "length"` 由调用方硬门统一裁决。 */
    readonly returnOnLength?: boolean;
    /** 开启实时流式 `delta` 推送。 */
    readonly stream?: {
        readonly channel?: string;
        readonly round?: number;
        /** 默认开启跨 chunk `<think>...</think>` 状态机剥离。 */
        readonly stripThinkTags?: boolean;
    };
    readonly answer?: {readonly description: string; readonly schema: TSchema};
    /**
     * 请求没有正常写完、但已经写出文字时，把这半截交给流程，返回的快照照常登记（返回 `null` 就不留）。同步调用，只在两种时候：
     * 运行被停下或宿主关停的那一刻；请求最终失败时。早停选稿不调用。要先开 `stream`，交来的正是已经推给订阅者的那些字。
     * 声明了它，已经写出文字的失败就不再自动重发：重发会把看着写出来的字换掉。
     */
    readonly salvage?: (partial: FlowPartialText) => CandidateSnapshotInput | null;
}

/** 没写完就断了的一段输出。 */
export interface FlowPartialText {
    /** 已剥去思考标签的文字，一定非空。 */
    readonly text: string;
    /** 断在思考标签里，或有孤立的思考标签。 */
    readonly thinkLeak: boolean;
    /** `stopped` 是停下或宿主关停；`failed` 是请求失败。 */
    readonly reason: "stopped" | "failed";
    /** 失败码；停下时为 `null`。 */
    readonly code: string | null;
    readonly resolvedModel: string;
}

export interface FlowModelReply {
    readonly text: string;
    readonly answer: JsonValue;
    readonly stopReason: "stop" | "length" | "tool" | "error" | "aborted";
    /** 流中是否检测到未闭合或孤立的 `<think>` 思考标签泄漏。 */
    readonly thinkLeak: boolean;
    readonly resolvedRole: string;
    readonly resolvedModel: string;
}

export interface ModelStepContext extends StepContext {
    /** 不发起请求地探测角色链可用性与模型信息（供自适应推理预算与前置 `context-insufficient` 校验使用）。 */
    resolveRole(roles: readonly string[]): {readonly ok: true; readonly role: string; readonly info: ModelInfo} | {readonly ok: false; readonly code: string};
    /** 串行预占调用额度并发起单次模型请求（含 `retryable` 有界重发）。 */
    generate(request: FlowModelRequest): Promise<FlowModelReply>;
}

export interface FlowCapabilities {
    /** 是否允许该工作流调用受控 `subagent` 步骤（默认 `false`）。 */
    readonly subagent?: boolean;
    /** 是否允许该工作流调用受控 `tool` 步骤（默认 `false`）。 */
    readonly tool?: boolean;
}

export type FlowAgentAccess = "none" | "approval" | "allowed";

export interface FlowCatalogPreparedStart {
    readonly input: JsonValue;
    readonly concurrencyKey?: string;
    readonly durability?: ExecutionDurabilityMode;
    readonly limits?: {
        readonly calls?: number;
        readonly cost?: number | null;
    };
}

export interface FlowCatalogMetadata {
    readonly title?: Text | string;
    readonly summary: string;
    readonly whenToUse?: string;
    readonly inputSchema?: Readonly<Record<string, unknown>>;
    readonly agentAccess: FlowAgentAccess;
    /** 可选：统一目录经 Agent 启动前的输入归一化、模型/槽位预检及并发键/档位派生。 */
    readonly prepareStart?: (input: {
        readonly project: string;
        readonly requestId: string;
        readonly input: JsonValue;
        readonly origin?: string;
    }) => Promise<FlowOutcome<FlowCatalogPreparedStart>>;
}

export interface FlowCatalogEntry {
    readonly flow: string;
    readonly version: number;
    readonly title: string;
    readonly summary: string;
    readonly whenToUse?: string;
    readonly inputSchema?: Readonly<Record<string, unknown>>;
    readonly agentAccess: Exclude<FlowAgentAccess, "none">;
    readonly capabilities: {
        readonly subagent: boolean;
        readonly tool: boolean;
    };
}

export interface FlowSubagentRequest {
    readonly profile: string;
    readonly prompt: string;
    readonly label?: string;
    readonly actorTag?: string;
    readonly input?: JsonValue;
    readonly maxTurns?: number;
    readonly outputSchema?: TSchema;
}

export interface FlowSubagentReply {
    readonly text: string;
    readonly output: JsonValue;
    readonly sessionId?: string;
    readonly resolvedModel?: string;
    readonly usage?: {
        readonly input: number;
        readonly cached: number;
        readonly output: number;
        readonly cost: number | null;
        readonly complete: boolean;
    };
    /** 子代理执行失败时携带错误，确保宿主在抛错前先将已发生的真实 `usage` 结算入账。 */
    readonly error?: {
        readonly code: string;
        readonly message: string;
    };
}

export interface SubagentStepContext extends StepContext {
    /** 在共享预算、运行取消信号与活态图谱遥测下调用宿主注入的受控子代理执行器。 */
    invokeSubagent(request: FlowSubagentRequest): Promise<FlowSubagentReply>;
}

export interface FlowSubagentExecutor {
    invoke(input: {
        readonly runId: string;
        readonly project: string;
        readonly flowId: string;
        readonly stepKey: string;
        readonly origin: string | null;
        readonly request: FlowSubagentRequest;
        readonly signal: AbortSignal;
    }): Promise<FlowSubagentReply>;
}

interface FlowStepMeta {
    readonly label?: string;
    readonly actorTag?: string;
    readonly stageId?: string;
    /** 为真时不把输入/输出写入图谱预览（用于含敏感或超大上下文的备料步）。 */
    readonly redactPreview?: boolean;
}

export type FlowStep =
    | (FlowStepMeta & {readonly kind: "read" | "write" | "tool"; run(input: JsonValue, context: StepContext): Promise<JsonValue>})
    | (FlowStepMeta & {readonly kind: "model"; run(input: JsonValue, context: ModelStepContext): Promise<JsonValue>})
    | (FlowStepMeta & {readonly kind: "subagent"; run(input: JsonValue, context: SubagentStepContext): Promise<JsonValue>});

export interface FlowStepCallMeta {
    readonly label?: string;
    readonly actorTag?: string;
    readonly stageId?: string;
    readonly branchKey?: string;
    readonly round?: number;
}

export interface FlowAllOptions {
    readonly label?: string;
    readonly stageId?: string;
    readonly branchLabels?: readonly string[];
}

export interface FlowMapOptions<TItem = unknown, TResult = unknown> {
    readonly id?: string;
    readonly label?: string;
    readonly concurrency?: number;
    readonly actorTag?: string;
    readonly stageId?: string;
    readonly itemLabel?: (item: TItem, index: number) => string;
    readonly itemActorTag?: (item: TItem, index: number) => string | undefined;
    /** 判定单个批处理子项是否需要标记待人工复核（计入 `batchSummary.flagged`）。 */
    readonly isFlagged?: (result: TResult, item: TItem, index: number) => boolean;
    /** 缺省为 `true`（遇错即中断并记入失败计数）；为 `false` 时跑完全部子项记录每个失败项后再抛出首个错误。 */
    readonly failFast?: boolean;
}

export interface FlowLoopOptions<TSnapshot> {
    readonly id: string;
    readonly label: string;
    readonly maxRounds: number;
    readonly hardCap?: number;
    readonly loopKind?: WorkflowLoopKind;
    readonly initialSnapshot: TSnapshot;
}

export interface FlowLoopRoundOutcome<TSnapshot, TReport> {
    readonly snapshot: TSnapshot;
    readonly report: TReport;
    readonly converged: boolean;
    readonly regressed?: boolean;
    /** 进入下一轮时标注在 `loop_back` 回边上的简短原因。 */
    readonly loopBackLabel?: string;
}

export interface FlowLoopRoundRecord<TSnapshot, TReport> {
    readonly round: number;
    readonly snapshot: TSnapshot;
    readonly report: TReport;
    readonly converged: boolean;
    readonly regressed: boolean;
    readonly loopBackLabel?: string;
}

export type FlowLoopStopReason =
    | "zero_rounds"
    | "converged"
    | "regressed_rolled_back"
    | "max_rounds_reached";

export interface FlowLoopResult<TSnapshot, TReport> {
    readonly activeSnapshot: TSnapshot;
    readonly roundsExecuted: number;
    readonly stopReason: FlowLoopStopReason;
    readonly history: readonly FlowLoopRoundRecord<TSnapshot, TReport>[];
}

export interface FlowAsk {
    readonly answer: TSchema;
    readonly fromWindow?: TSchema;
    readonly title: Text;
}

export interface FlowContext {
    step<T = JsonValue>(name: string, input: JsonValue, meta?: FlowStepCallMeta): Promise<T>;
    /** 并行执行固定数量的子步骤分支（结果按输入元组顺序精确对齐，并在活态图中发射 `fork`/`join` 边）。 */
    all<const Branches extends readonly (() => Promise<unknown>)[]>(
        branches: Branches,
        options?: FlowAllOptions,
    ): Promise<{ -readonly [K in keyof Branches]: Awaited<ReturnType<Branches[K]>> }>;
    /** 受控并发扇出：`<= 4` 项自然展开并行分支 + `fork/join` 边，`> 4` 项自动折叠为单个 `batch` 叠卡节点。 */
    map<TItem, TResult>(
        items: readonly TItem[],
        fn: (item: TItem, index: number) => Promise<TResult>,
        options?: FlowMapOptions<TItem, TResult>,
    ): Promise<TResult[]>;
    /** 宿主托管的有界循环：自动注入真实 `round`（1-based）、发射 `loop_back` 回边与退出边，并记录 `exitReason`。 */
    loop<TSnapshot, TReport = JsonValue>(
        options: FlowLoopOptions<TSnapshot>,
        fn: (input: {readonly round: number; readonly currentSnapshot: TSnapshot}) => Promise<FlowLoopRoundOutcome<TSnapshot, TReport>>,
    ): Promise<FlowLoopResult<TSnapshot, TReport>>;
    /** 直接以受控子代理步骤执行（须在 `FlowDefinition.capabilities.subagent` 显式声明为 `true`）。 */
    subagent(request: FlowSubagentRequest, meta?: FlowStepCallMeta): Promise<FlowSubagentReply>;
    ask<T = JsonValue>(name: string, shown: JsonValue): Promise<T>;
    phase(key: string): void;
}

export interface FlowRetentionPolicy {
    /** 同组流程合并计算每个 `concurrencyKey` 的保底数与保底以外的总量上限；省略时按本流程单独算。 */
    readonly group?: string;
    /** 每个 `concurrencyKey`（如每章）至少保留最近多少条带可用快照的已结束运行。 */
    readonly perKey: number;
    /** 保底与受保护以外的，每部作品在该组内一共最多留多少条；保底的不受它限制。 */
    readonly maxPerProject: number;
    /** 判断一条已结束运行此刻受保护、不得被清理（例如当前正用在正文里的那一版）。 */
    readonly isPinned?: (run: FlowRunSummary) => boolean;
}

export interface FlowDefinition {
    /** 必须以登记方插件 id 加 `.` 开头。 */
    readonly id: string;
    /** 正整数；步骤拓扑、提问名或输入形状变化时递增。 */
    readonly version: number;
    readonly title: Text;
    readonly hideSucceeded?: boolean;
    readonly defaultDurability?: ExecutionDurabilityMode;
    readonly defaultMaxCalls?: number;
    /** 可选：自定义已结束运行的保留策略；省略时每部作品每条流程保留最近 10 条。 */
    readonly retention?: FlowRetentionPolicy;
    /** 能力策略声明（默认全部关闭，不向无需求的高频直出流开放子代理）。 */
    readonly capabilities?: FlowCapabilities;
    /** 可选目录元数据：仅声明 `agentAccess !== "none"` 时对统一 Agent 工作流工具可见。 */
    readonly catalog?: FlowCatalogMetadata;
    readonly stages?: readonly WorkflowStageUnit[];
    readonly phases: Readonly<Record<string, Text>>;
    readonly steps: Readonly<Record<string, FlowStep>>;
    readonly asks: Readonly<Record<string, FlowAsk>>;
    run(flow: FlowContext, input: JsonValue): Promise<JsonValue>;
}

/* ---------- 读取与协议 Schema ---------- */

const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);

export const FlowRunStateSchema = Type.Union([
    Type.Literal("running"),
    Type.Literal("waiting"),
    Type.Literal("paused"),
    Type.Literal("interrupted"),
    Type.Literal("failed"),
    Type.Literal("incompatible"),
    Type.Literal("completed"),
    Type.Literal("abandoned"),
]);
export type FlowRunState = Static<typeof FlowRunStateSchema>;

export const FlowDurabilitySchema = Type.Union([
    Type.Literal("ephemeral-stream"),
    Type.Literal("durable"),
]);

export const FlowSpendSchema = Type.Object({
    calls: Type.Integer({minimum: 0}),
    input: Type.Number({minimum: 0}),
    cached: Type.Number({minimum: 0}),
    output: Type.Number({minimum: 0}),
    cost: Type.Number({minimum: 0}),
    incomplete: Type.Boolean(),
}, {additionalProperties: false});
export type FlowSpend = Static<typeof FlowSpendSchema>;

export const FlowLimitsSchema = Type.Object({
    calls: Type.Integer({minimum: 1}),
    cost: Nullable(Type.Number({exclusiveMinimum: 0})),
}, {additionalProperties: false});
export type FlowLimits = Static<typeof FlowLimitsSchema>;

export const CandidateSnapshotRefSchema = Type.Object({
    snapshotId: Type.String({minLength: 1}),
    parentSnapshotId: Nullable(Type.String({minLength: 1})),
    round: Type.Integer({minimum: 0}),
    label: Type.String({minLength: 1}),
    contentHash: Type.String({minLength: 1}),
    byteSize: Type.Integer({minimum: 0}),
    gatePassed: Type.Boolean(),
    status: Type.Union([Type.Literal("ready"), Type.Literal("rolled_back"), Type.Literal("needs_review")]),
    branchId: Type.Optional(Type.String({minLength: 1})),
    artifactKind: Type.Optional(Type.String({minLength: 1})),
    createdAt: Type.String(),
}, {additionalProperties: false});

export const WorkflowGraphBatchSummarySchema = Type.Object({
    total: Type.Integer({minimum: 0}),
    completed: Type.Integer({minimum: 0}),
    running: Type.Integer({minimum: 0}),
    failed: Type.Integer({minimum: 0}),
    flagged: Type.Integer({minimum: 0}),
}, {additionalProperties: false});

export const WorkflowGraphNodeStatusSchema = Type.Union([
    Type.Literal("pending"),
    Type.Literal("running"),
    Type.Literal("completed"),
    Type.Literal("failed"),
    Type.Literal("cancelled"),
    Type.Literal("rolled_back"),
    Type.Literal("skipped"),
]);

export const WorkflowGraphNodeKindSchema = Type.Union([
    Type.Literal("stage"),
    Type.Literal("action"),
    Type.Literal("model"),
    Type.Literal("tool"),
    Type.Literal("subagent"),
    Type.Literal("human_gate"),
    Type.Literal("batch"),
    Type.Literal("terminal"),
]);

export const WorkflowGraphNodeSchema = Type.Object({
    nodeId: Type.String({minLength: 1}),
    stepKey: Type.Optional(Type.String()),
    stepName: Type.Optional(Type.String()),
    label: Type.String({minLength: 1}),
    kind: WorkflowGraphNodeKindSchema,
    status: WorkflowGraphNodeStatusSchema,
    round: Type.Integer({minimum: 0}),
    stageId: Type.Optional(Type.String()),
    branchKey: Type.Optional(Type.String()),
    actorTag: Type.Optional(Type.String()),
    startedAt: Type.Optional(Type.Number()),
    endedAt: Type.Optional(Type.Number()),
    durationMs: Type.Optional(Type.Number({minimum: 0})),
    resolvedModel: Type.Optional(Type.String()),
    cacheHit: Type.Optional(Type.Boolean()),
    batchSummary: Type.Optional(WorkflowGraphBatchSummarySchema),
    snapshotId: Type.Optional(Type.String()),
    ioPreview: Type.Optional(Type.String()),
}, {additionalProperties: false});

export const WorkflowGraphEdgeSchema = Type.Object({
    id: Type.String({minLength: 1}),
    from: Type.String({minLength: 1}),
    to: Type.String({minLength: 1}),
    kind: Type.Union([
        Type.Literal("normal"),
        Type.Literal("fork"),
        Type.Literal("join"),
        Type.Literal("loop_back"),
    ]),
    round: Type.Optional(Type.Integer({minimum: 0})),
    label: Type.Optional(Type.String()),
}, {additionalProperties: false});

export const WorkflowGraphLoopStateSchema = Type.Object({
    stageId: Type.String({minLength: 1}),
    label: Type.String({minLength: 1}),
    loopKind: Type.Union([Type.Literal("reflect"), Type.Literal("tick")]),
    currentRound: Type.Integer({minimum: 0}),
    maxRounds: Type.Integer({minimum: 0}),
    exitReason: Type.Optional(Type.String()),
}, {additionalProperties: false});

export const WorkflowGraphSnapshotSchema = Type.Object({
    runId: Type.String({minLength: 1}),
    flow: Type.String({minLength: 1}),
    status: Type.String({minLength: 1}),
    activeNodeIds: Type.Array(Type.String()),
    nodes: Type.Array(WorkflowGraphNodeSchema),
    edges: Type.Array(WorkflowGraphEdgeSchema),
    loopStates: Type.Optional(Type.Array(WorkflowGraphLoopStateSchema)),
    updatedAt: Type.Number(),
}, {additionalProperties: false});

export const WorkflowGraphNodeUsageSchema = Type.Object({
    inputTokens: Type.Number({minimum: 0}),
    cachedTokens: Type.Number({minimum: 0}),
    outputTokens: Type.Number({minimum: 0}),
    costUsd: Nullable(Type.Number({minimum: 0})),
    costComplete: Type.Boolean(),
}, {additionalProperties: false});

export const WorkflowGraphNodeFindingSchema = Type.Object({
    findingId: Type.String({minLength: 1}),
    round: Type.Integer({minimum: 0}),
    severity: Type.Union([Type.Literal("blocker"), Type.Literal("major"), Type.Literal("minor")]),
    category: Type.String({minLength: 1}),
    verified: Type.Boolean(),
    summary: Type.String(),
}, {additionalProperties: false});

export const WorkflowGraphBatchItemSchema = Type.Object({
    index: Type.Integer({minimum: 0}),
    key: Type.String({minLength: 1}),
    label: Type.String({minLength: 1}),
    status: WorkflowGraphNodeStatusSchema,
    actorTag: Type.Optional(Type.String()),
    durationMs: Type.Optional(Type.Number({minimum: 0})),
    error: Type.Optional(Type.String()),
    flagged: Type.Optional(Type.Boolean()),
    ioPreview: Type.Optional(Type.String()),
}, {additionalProperties: false});

export const WorkflowGraphNodeDetailSchema = Type.Object({
    runId: Type.String({minLength: 1}),
    node: WorkflowGraphNodeSchema,
    inputPreview: Type.Optional(Type.String()),
    outputPreview: Type.Optional(Type.String()),
    streamPreview: Type.Optional(Type.String()),
    error: Type.Optional(Type.String()),
    usage: Type.Optional(WorkflowGraphNodeUsageSchema),
    snapshotRef: Type.Optional(CandidateSnapshotRefSchema),
    findings: Type.Optional(Type.Array(WorkflowGraphNodeFindingSchema)),
    batchItems: Type.Optional(Type.Array(WorkflowGraphBatchItemSchema)),
}, {additionalProperties: false});

export const SelectionReceiptSchema = Type.Object({
    runId: Type.String({minLength: 1}),
    revision: Type.Integer({minimum: 1}),
    snapshotId: Type.String({minLength: 1}),
    contentHash: Type.String({minLength: 1}),
    commandId: Type.String({minLength: 1}),
    earlyStopped: Type.Boolean(),
    selectedAt: Type.String(),
}, {additionalProperties: false});

export const FlowRunSummarySchema = Type.Object({
    run: Type.String(),
    flow: Type.String(),
    /** 流程登记的标题；登记它的插件没装时为 null，界面写流程 id。 */
    title: Nullable(TextSchema),
    /** 启动时给的一句说明（例如章名）；没给就没有。 */
    note: Type.Optional(Type.String()),
    version: Type.Integer(),
    project: Type.String(),
    concurrencyKey: Type.String(),
    durability: FlowDurabilitySchema,
    revision: Type.Integer({minimum: 1}),
    origin: Nullable(Type.String()),
    state: FlowRunStateSchema,
    ask: Nullable(Type.Object({id: Type.String(), name: Type.String()}, {additionalProperties: false})),
    phase: Nullable(Type.String()),
    error: Nullable(Type.String()),
    spend: FlowSpendSchema,
    limits: FlowLimitsSchema,
    snapshots: Type.Array(CandidateSnapshotRefSchema),
    selectedSnapshotId: Nullable(Type.String()),
    earlyStopped: Type.Boolean(),
    unsettledWrite: Type.Boolean(),
    createdAt: Type.Number(),
    updatedAt: Type.Number(),
    endedAt: Nullable(Type.Number()),
}, {additionalProperties: false});
export type FlowRunSummary = Static<typeof FlowRunSummarySchema>;

export const FlowRunSchema = Type.Object({
    summary: FlowRunSummarySchema,
    input: Type.Unsafe<JsonValue>(Type.Unknown()),
    shown: Type.Unsafe<JsonValue>(Type.Unknown()),
    detail: Nullable(Type.String()),
    selection: Nullable(SelectionReceiptSchema),
}, {additionalProperties: false});
export type FlowRun = Static<typeof FlowRunSchema>;

export const SnapshotSliceSchema = Type.Object({
    snapshot: CandidateSnapshotRefSchema,
    slice: Type.String(),
    offsetChars: Type.Integer({minimum: 0}),
    nextOffsetChars: Nullable(Type.Integer({minimum: 0})),
    totalChars: Type.Integer({minimum: 0}),
    metadata: Type.Optional(Type.Unsafe<JsonValue>(Type.Unknown())),
}, {additionalProperties: false});
export type SnapshotSlice = Static<typeof SnapshotSliceSchema>;

export const StreamEnvelopeSchema = Type.Object({
    seq: Type.Integer({minimum: 1}),
    frame: Type.Unsafe<WorkflowStreamFrame>(Type.Unknown()),
}, {additionalProperties: false});
export type StreamEnvelope = Static<typeof StreamEnvelopeSchema>;

export type FlowRecord =
    | {readonly kind: "step"; readonly name: string; readonly input: JsonValue; readonly value: JsonValue}
    | {readonly kind: "answer"; readonly name: string; readonly shown: JsonValue; readonly value: JsonValue};

/* ---------- 服务与失败码 ---------- */

export type FlowFailureCode =
    | "already-active"
    | "request-conflict"
    | "invalid-input"
    | "invalid-limits"
    | "invalid-answer"
    | "not-waiting"
    | "stale-revision"
    | "unknown-snapshot"
    | "unknown-node"
    | "capability-denied"
    | "subagent-unavailable"
    | "busy"
    | "not-resumable"
    | "ended"
    | "limit-reached"
    | "unknown-run"
    | "unknown-flow"
    | "project-unavailable"
    | "store-unavailable";

export type FlowOutcome<T> =
    | {readonly ok: true; readonly value: T}
    | {
        readonly ok: false;
        readonly code: FlowFailureCode;
        readonly detail: string;
        /** `already-active` 时附带冲突的在途运行 id。 */
        readonly run?: string;
    };

export interface FlowStart {
    readonly flow: string;
    /** 作品 id 或短名。 */
    readonly project: string;
    /** 同一 `(project, flow, requestId)` 且输入摘要相同时幂等返回原运行；摘要不同拒绝为 `request-conflict`。 */
    readonly requestId: string;
    /** 并发互斥键（如 `writing:chapter:<chapterId>`），缺省等于 `flow`。 */
    readonly concurrencyKey?: string;
    readonly durability?: ExecutionDurabilityMode;
    readonly limits?: {
        readonly calls?: number;
        readonly cost?: number | null;
    };
    readonly input: JsonValue;
    readonly origin?: string;
    /** 这一次做的是什么，一句话（例如章名）：接在流程名后面，写在后台任务与工作流列表里。去掉两头空白，至多 120 个字符，长了截断。 */
    readonly note?: string;
}

export const FLOW_NOTE_MAX = 120;

export interface FlowSelectInput {
    readonly run: string;
    readonly expectedRevision: number;
    readonly snapshotId: string;
    readonly contentHash: string;
    readonly commandId: string;
}

export interface FlowReadSnapshotInput {
    readonly run: string;
    readonly snapshotId: string;
    readonly offsetChars?: number;
    readonly maxBytes?: number;
}

export interface FlowRaiseLimitsInput {
    readonly run: string;
    readonly calls?: number;
    readonly cost?: number | null;
}

/** 按调用方插件提供的门面：只能登记与操作以自身插件 id 加 `.` 开头的流程。 */
export interface WorkflowHost {
    register(flow: FlowDefinition): () => void;
    start(input: FlowStart): Promise<FlowOutcome<FlowRunSummary>>;
    answer(input: {readonly run: string; readonly ask: string; readonly answer: JsonValue}): Promise<FlowOutcome<FlowRunSummary>>;
    select(input: FlowSelectInput): Promise<FlowOutcome<WorkflowSelectionReceipt>>;
    stop(run: string): Promise<FlowOutcome<FlowRunSummary>>;
    resume(run: string): Promise<FlowOutcome<FlowRunSummary>>;
    abandon(run: string): Promise<FlowOutcome<FlowRunSummary>>;
    raiseLimits(input: FlowRaiseLimitsInput): Promise<FlowOutcome<FlowRunSummary>>;
    list(project: string): Promise<FlowOutcome<readonly FlowRunSummary[]>>;
    get(run: string): Promise<FlowOutcome<FlowRun>>;
    graph(run: string): Promise<FlowOutcome<WorkflowGraphSnapshot>>;
    nodeDetail(input: {readonly run: string; readonly nodeId: string}): Promise<FlowOutcome<WorkflowGraphNodeDetail>>;
    readSnapshot(input: FlowReadSnapshotInput): Promise<FlowOutcome<SnapshotSlice>>;
    records(run: string): Promise<FlowOutcome<readonly FlowRecord[]>>;
    settled(run: string, signal: AbortSignal): Promise<FlowOutcome<FlowRunSummary>>;
    onChanged(listener: (summary: FlowRunSummary) => void): () => void;
    onStream(run: string, listener: (envelope: StreamEnvelope) => void, afterSeq?: number): () => void;
}

export const workflowHostKey: ServiceKey<WorkflowHost> = defineServiceKey<WorkflowHost>("nbook.workflow/host");

/* ---------- 窗口远程合同 ---------- */

const Detail = Type.Object({detail: Type.String(), run: Type.Optional(Type.String())}, {additionalProperties: false});
const ByRun = {project: Type.String({minLength: 1}), run: Type.String({minLength: 1})};
const RunInput = Type.Object(ByRun, {additionalProperties: false});
const common = {"unknown-run": Detail, "store-unavailable": Detail};

const methods = {
    list: {
        input: Type.Object({project: Type.String({minLength: 1})}, {additionalProperties: false}),
        output: Type.Array(FlowRunSummarySchema),
        effect: "read",
        errors: {"store-unavailable": Detail},
    },
    get: {
        input: RunInput,
        output: FlowRunSchema,
        effect: "read",
        errors: common,
    },
    graph: {
        input: RunInput,
        output: WorkflowGraphSnapshotSchema,
        effect: "read",
        errors: common,
    },
    nodeDetail: {
        input: Type.Object({
            ...ByRun,
            nodeId: Type.String({minLength: 1}),
        }, {additionalProperties: false}),
        output: WorkflowGraphNodeDetailSchema,
        effect: "read",
        errors: {...common, "unknown-node": Detail},
    },
    readSnapshot: {
        input: Type.Object({
            ...ByRun,
            snapshotId: Type.String({minLength: 1}),
            offsetChars: Type.Optional(Type.Integer({minimum: 0})),
            maxBytes: Type.Optional(Type.Integer({minimum: 64, maximum: MAX_SNAPSHOT_SLICE_BYTES})),
        }, {additionalProperties: false}),
        output: SnapshotSliceSchema,
        effect: "read",
        errors: {...common, "unknown-snapshot": Detail},
    },
    answer: {
        input: Type.Object({
            ...ByRun,
            ask: Type.String({minLength: 1}),
            answer: Type.Unsafe<JsonValue>(Type.Unknown()),
        }, {additionalProperties: false}),
        output: FlowRunSummarySchema,
        effect: "write",
        errors: {...common, "invalid-answer": Detail, "not-waiting": Detail, busy: Detail},
    },
    select: {
        input: Type.Object({
            ...ByRun,
            expectedRevision: Type.Integer({minimum: 1}),
            snapshotId: Type.String({minLength: 1}),
            contentHash: Type.String({minLength: 1}),
            commandId: Type.String({minLength: 1}),
        }, {additionalProperties: false}),
        output: SelectionReceiptSchema,
        effect: "write",
        errors: {...common, "stale-revision": Detail, "unknown-snapshot": Detail, ended: Detail, busy: Detail},
    },
    stop: {
        input: RunInput,
        output: FlowRunSummarySchema,
        effect: "write",
        errors: common,
    },
    resume: {
        input: RunInput,
        output: FlowRunSummarySchema,
        effect: "write",
        errors: {...common, busy: Detail, "not-resumable": Detail, "project-unavailable": Detail},
    },
    abandon: {
        input: RunInput,
        output: FlowRunSummarySchema,
        effect: "write",
        errors: {...common, ended: Detail, busy: Detail},
    },
    raiseLimits: {
        input: Type.Object({
            ...ByRun,
            calls: Type.Optional(Type.Integer({minimum: 1})),
            cost: Type.Optional(Nullable(Type.Number({exclusiveMinimum: 0}))),
        }, {additionalProperties: false}),
        output: FlowRunSummarySchema,
        effect: "write",
        errors: {...common, "invalid-limits": Detail, ended: Detail},
    },
} as const;

const events = {
    changed: {
        filter: Type.Object({project: Type.String({minLength: 1})}, {additionalProperties: false}),
        payload: Type.Array(FlowRunSummarySchema),
    },
    stream: {
        filter: Type.Object({
            ...ByRun,
            afterSeq: Type.Optional(Type.Integer({minimum: 0})),
        }, {additionalProperties: false}),
        payload: StreamEnvelopeSchema,
    },
} as const;

export const workflowRunsContract = defineRemoteService({
    id: "nbook.workflow/runs",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods,
    events,
});

/* ---------- 浏览器服务 ---------- */

/** 模型边写边传来的文字：按步骤各一份。 */
export interface WorkflowLiveText {
    readonly text: string;
    /** 开头缺了一截（订阅晚了、环形缓冲冲掉了）：`text` 只是后半段。 */
    readonly headless: boolean;
}

export type WorkflowRead<T> = {readonly ok: true; readonly value: T} | {readonly ok: false; readonly code: string; readonly detail: string};

/** 本窗口里一次运行的活视图：图、摘要与正在写的文字跟着服务端变。用完要 `release()`，同一次运行的几份共用一条订阅。 */
export interface WorkflowRunHandle {
    readonly project: string;
    readonly run: string;
    /** `missing` 是当前作品里没有这次运行；`failed` 是没连上，`retry()` 重来。 */
    readonly state: Readonly<Ref<"loading" | "ready" | "missing" | "failed">>;
    readonly summary: Readonly<Ref<FlowRunSummary | null>>;
    readonly graph: Readonly<Ref<WorkflowGraphSnapshot | null>>;
    /** 步骤键 → 正在写的文字。 */
    readonly live: Readonly<Ref<ReadonlyMap<string, WorkflowLiveText>>>;
    /** 停止已经发出、还没有结果。 */
    readonly stopping: Readonly<Ref<boolean>>;
    detail(nodeId: string): Promise<WorkflowRead<WorkflowGraphNodeDetail>>;
    /** 启动时交给流程的输入。 */
    input(): Promise<WorkflowRead<JsonValue>>;
    /** 一份候选的全文与它的元数据，按片读完。 */
    text(snapshotId: string): Promise<WorkflowRead<{readonly text: string; readonly metadata: JsonValue}>>;
    /** 选定一份候选；还在跑的运行就此停下（提前采用）。 */
    select(snapshotId: string): Promise<WorkflowRead<WorkflowSelectionReceipt>>;
    stop(): Promise<void>;
    resume(): Promise<void>;
    retry(): void;
    release(): void;
}

/** 运行列表单行的可选展示摘要（所属范围、步骤/待裁提示与进行中迷你进度）。 */
export interface WorkflowRunRowMeta {
    /** 标题后的轻灰所属范围（如“第十二章 · 潮声里的旧怀表”）。 */
    readonly scope?: Text | null;
    /** 中列的当前步骤或待裁摘要（如“待裁定 · 确认 11:40 暗线留白”）。 */
    readonly step?: Text | null;
    /** 进行中（0 到 1）的迷你进度条比例；不给时按已调用步数自动推导。 */
    readonly progress?: number | null;
}

/** 流程的主人放进运行视图的几块，各是一个组件，属性是 `{handle: WorkflowRunHandle}`。 */
export interface WorkflowRunParts {
    /** 40px 单层工作流页头右侧或胶囊旁的轻量动作（如“对照正文”、档位）。 */
    readonly dock?: Component;
    /** 图下面的产物。 */
    readonly artifact?: Component;
    /** 底边的动作。 */
    readonly actions?: Component;
    /** 节点检视器底边的动作（如人工门裁定按钮），额外传入 `node` 与 `detail`。 */
    readonly inspectorActions?: Component;
    /** 时间线视图里的阶段标题映射。 */
    readonly stageLabels?: Readonly<Record<string, Text>>;
    /** 底部运行列表单行的所属范围与步骤摘要。 */
    readonly describeRun?: (run: FlowRunSummary) => WorkflowRunRowMeta | null;
}

/** 浏览器里看运行的服务（docs/specs/workflow/host.md 的“窗口里的运行视图”）：别的插件用它跟踪自己的运行、打开运行图、往里放自己的产物与动作。 */
export interface WorkflowRunsUi {
    /** 本窗口作品的全部运行，新的在前；没有绑定作品时一直为空。 */
    readonly runs: Readonly<Ref<readonly FlowRunSummary[]>>;
    track(run: string): WorkflowRunHandle;
    /** 在运行视图里打开；给了 `node` 就选中它。 */
    open(run: string, node?: string | null): Promise<void>;
    /** 给自己的几条流程放产物与动作；只收调用方插件 id 开头的流程，返回撤下它的函数。 */
    contribute(flows: readonly string[], parts: WorkflowRunParts): () => void;
}

export const workflowRunsUiKey: ServiceKey<WorkflowRunsUi> = defineServiceKey<WorkflowRunsUi>("nbook.workflow/runs-ui");
