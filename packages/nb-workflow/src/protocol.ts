/**
 * `@notnotype/nb-workflow/protocol`：跨端共享、领域无关的纯 TypeScript 协议与 UTF-8 帧切分纯函数。
 *
 * 约束：本模块是单向叶子模块，严禁导入任何 `node:*`、`bun:*`、DOM、Vue 或微内核运行时模块，也不得混入特定业务（如小说审稿）字段。
 */

export type JsonPrimitive = null | boolean | number | string;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type ReadonlyJsonValue = JsonPrimitive | readonly ReadonlyJsonValue[] | { readonly [key: string]: ReadonlyJsonValue };

export type ValueRef = {
    key: string;
    hash: string;
    byteSize: number;
    mediaType: "application/json";
};

/** 运行持久档位：`ephemeral-stream` 仅落盘首包前受理凭据与终态快照，跳过多步重放状态重序列化；`durable` 逐步记账可重放。 */
export type ExecutionDurabilityMode = "ephemeral-stream" | "durable";

/** 工序节点对界面的标准投影 8 态。 */
export type WorkflowStepState =
    | "pending"
    | "preparing"
    | "streaming"
    | "verifying"
    | "awaiting_human"
    | "succeeded"
    | "skipped"
    | "failed";

/** 循环语义类型：`reflect` 为反思审修回环，`tick` 为世界推演/时间步推进循环。 */
export type WorkflowLoopKind = "reflect" | "tick";

/**
 * 面向结构化轨道与活态拓扑图视图的纯数据阶段拓扑图元（零动态表达式求值、零领域专属字段）。
 * 当并行或批处理分支超过阈值（如 > 4）时，使用 `batch` 渲染为叠卡舱而非平铺百条轨道。
 */
export type WorkflowStageUnit =
    | {
        readonly type: "action";
        readonly id: string;
        readonly label: string;
        readonly kind: "deterministic" | "model" | "write" | "tool" | "subagent";
        /** 可选视角/角色/审尺标签（例如写作审尺名、世界推演角色视角名）。 */
        readonly actorTag?: string;
    }
    | {
        readonly type: "human_gate";
        readonly id: string;
        readonly askKey: string;
        readonly label: string;
    }
    | {
        readonly type: "sequence";
        readonly id: string;
        readonly steps: readonly WorkflowStageUnit[];
    }
    | {
        readonly type: "parallel";
        readonly id: string;
        readonly label?: string;
        readonly branches: readonly WorkflowStageUnit[];
    }
    | {
        readonly type: "bounded_loop";
        readonly id: string;
        readonly label: string;
        readonly maxRounds: number;
        readonly loopKind?: WorkflowLoopKind;
        readonly body: readonly WorkflowStageUnit[];
    }
    | {
        readonly type: "batch";
        readonly id: string;
        readonly label: string;
        readonly totalCount?: number;
        readonly actorTag?: string;
    };

/** 不可变候选产物快照引用（版本身份为 `snapshotId + contentHash`，显示标签如 `v0` 仅用于展示）。 */
export interface WorkflowCandidateSnapshotRef {
    readonly snapshotId: string;
    readonly parentSnapshotId: string | null;
    readonly round: number;
    readonly label: string;
    readonly contentHash: string;
    readonly byteSize: number;
    readonly valueRef?: ValueRef;
    readonly gatePassed: boolean;
    readonly status: "ready" | "rolled_back" | "needs_review";
    /** 可选分支标识（如世界推演 IF 世界线 ID，线性版本链省略即可）。 */
    readonly branchId?: string;
    /** 可选产物种类标识（如 `chapter_draft`、`world_tick_plan`、`json`）。 */
    readonly artifactKind?: string;
    readonly createdAt: string;
}

/* ---------- 通用活态拓扑图 IR（零猜测后端数据面） ---------- */

export type WorkflowGraphNodeKind =
    | "stage"
    | "action"
    | "model"
    | "tool"
    | "subagent"
    | "human_gate"
    | "batch"
    | "terminal";

export type WorkflowGraphNodeStatus =
    | "pending"
    | "running"
    | "completed"
    | "failed"
    | "cancelled"
    | "rolled_back"
    | "skipped";

/** `wf.map` 大扇出（> 4 项）自动折叠为单张批处理叠卡节点的聚合进度。 */
export interface WorkflowGraphBatchSummary {
    readonly total: number;
    readonly completed: number;
    readonly running: number;
    readonly failed: number;
    readonly flagged: number;
}

/** 批处理叠卡节点展开检视时的单个子项摘要（供右侧检视器筛选异常/标记项）。 */
export interface WorkflowGraphBatchItem {
    readonly index: number;
    readonly key: string;
    readonly label: string;
    readonly status: WorkflowGraphNodeStatus;
    readonly actorTag?: string;
    readonly durationMs?: number;
    readonly error?: string;
    readonly flagged?: boolean;
    readonly ioPreview?: string;
}

/** 活态拓扑图中的单个执行节点（无领域专属字段）。 */
export interface WorkflowGraphNode {
    readonly nodeId: string;
    readonly stepKey?: string;
    readonly stepName?: string;
    readonly label: string;
    readonly kind: WorkflowGraphNodeKind;
    readonly status: WorkflowGraphNodeStatus;
    readonly round: number;
    readonly stageId?: string;
    readonly branchKey?: string;
    /** 可选视角/角色/审尺标签（用于世界推演角色视角、双尺审校或头脑风暴角色）。 */
    readonly actorTag?: string;
    readonly startedAt?: number;
    readonly endedAt?: number;
    readonly durationMs?: number;
    readonly resolvedModel?: string;
    readonly cacheHit?: boolean;
    readonly batchSummary?: WorkflowGraphBatchSummary;
    readonly snapshotId?: string;
    /** 有界脱敏短摘要，严禁塞入超长全文或私密便签。 */
    readonly ioPreview?: string;
}

export type WorkflowGraphEdgeKind = "normal" | "fork" | "join" | "loop_back";

export interface WorkflowGraphEdge {
    readonly id: string;
    readonly from: string;
    readonly to: string;
    readonly kind: WorkflowGraphEdgeKind;
    readonly round?: number;
    readonly label?: string;
}

export interface WorkflowGraphLoopState {
    readonly stageId: string;
    readonly label: string;
    readonly loopKind: WorkflowLoopKind;
    readonly currentRound: number;
    readonly maxRounds: number;
    readonly exitReason?: string;
}

/** 单次运行的实时拓扑图快照（支持重启/重放后稳定重建与流式推送）。 */
export interface WorkflowGraphSnapshot {
    readonly runId: string;
    readonly flow: string;
    readonly status: string;
    readonly activeNodeIds: readonly string[];
    readonly nodes: readonly WorkflowGraphNode[];
    readonly edges: readonly WorkflowGraphEdge[];
    readonly loopStates?: readonly WorkflowGraphLoopState[];
    readonly updatedAt: number;
}

export interface WorkflowGraphNodeUsage {
    readonly inputTokens: number;
    readonly cachedTokens: number;
    readonly outputTokens: number;
    readonly costUsd: number | null;
    readonly costComplete: boolean;
}

export interface WorkflowGraphNodeFinding {
    readonly findingId: string;
    readonly round: number;
    readonly severity: "blocker" | "major" | "minor";
    readonly category: string;
    readonly verified: boolean;
    readonly summary: string;
}

/** 点击任意节点打开检视器所需的完整细节。 */
export interface WorkflowGraphNodeDetail {
    readonly runId: string;
    readonly node: WorkflowGraphNode;
    readonly inputPreview?: string;
    readonly outputPreview?: string;
    readonly streamPreview?: string;
    readonly error?: string;
    readonly usage?: WorkflowGraphNodeUsage;
    readonly snapshotRef?: WorkflowCandidateSnapshotRef;
    readonly findings?: readonly WorkflowGraphNodeFinding[];
    readonly batchItems?: readonly WorkflowGraphBatchItem[];
}

/** “所见即所认”原子选稿（含抢占早停）回执。 */
export interface WorkflowSelectionReceipt {
    readonly runId: string;
    readonly revision: number;
    readonly snapshotId: string;
    readonly contentHash: string;
    readonly commandId: string;
    readonly earlyStopped: boolean;
    readonly selectedAt: string;
}

/** 瞬态流式增量：以 `(runId, attemptId, stepKey, round, channel, streamId, offsetBytes)` 唯一定位，不写入 SQLite 账本。 */
export interface WorkflowStreamDelta {
    readonly runId: string;
    readonly attemptId: string;
    readonly stepKey: string;
    readonly round: number;
    readonly channel: string;
    readonly streamId: string;
    /** 当前块起点在完整流中的 UTF-8 字节偏移。 */
    readonly offsetBytes: number;
    readonly text: string;
}

/** 领域无关的标准工作流流式帧（含活态拓扑图 `graph` 帧与慢订阅者溢出 `reset` 同步帧）。 */
export type WorkflowStreamFrame =
    | {
        readonly kind: "run";
        readonly runId: string;
        readonly revision: number;
        readonly status: string;
        readonly errorCode?: string;
        readonly calls: number;
        readonly openCalls: number;
        readonly inputTokens: number;
        readonly cachedTokens: number;
        readonly outputTokens: number;
        readonly costUsd: number | null;
        readonly costComplete: boolean;
    }
    | {
        readonly kind: "step";
        readonly runId: string;
        readonly stepKey: string;
        readonly nodeId?: string;
        readonly stepName?: string;
        readonly label?: string;
        readonly nodeKind?: WorkflowGraphNodeKind;
        readonly round: number;
        readonly stageId?: string;
        readonly branchKey?: string;
        readonly actorTag?: string;
        readonly state: WorkflowStepState;
        readonly resolvedModel?: string;
        readonly cachedReplay?: boolean;
        readonly durationMs?: number;
    }
    | {
        readonly kind: "graph";
        readonly runId: string;
        readonly graph: WorkflowGraphSnapshot;
    }
    | {
        readonly kind: "delta";
        readonly delta: WorkflowStreamDelta;
    }
    | {
        readonly kind: "reset";
        readonly runId: string;
        readonly streamId: string;
        readonly nextOffsetBytes: number;
        readonly reason: "ring_overflow" | "attempt_replaced";
    }
    | {
        readonly kind: "artifact";
        readonly runId: string;
        readonly snapshot: WorkflowCandidateSnapshotRef;
    }
    | {
        readonly kind: "finding";
        readonly runId: string;
        readonly round: number;
        readonly findingId: string;
        readonly severity: "blocker" | "major" | "minor";
        readonly category: string;
        readonly verified: boolean;
        readonly summary: string;
        readonly metadata?: ReadonlyJsonValue;
    }
    | {
        readonly kind: "gate";
        readonly runId: string;
        readonly revision: number;
        readonly askKey: string;
        readonly ref: string;
        readonly availableSnapshotIds: readonly string[];
    };

/** 单节点主图 `ioPreview` 默认最大码点长度（保证主拓扑图快照轻量不携带超长正文）。 */
export const WORKFLOW_GRAPH_IO_PREVIEW_MAX_CHARS = 200;
/** 单节点详情检视器 `inputPreview`/`outputPreview`/`streamPreview` 默认最大码点长度。 */
export const WORKFLOW_GRAPH_DETAIL_PREVIEW_MAX_CHARS = 4_000;
/** 单条 `kind: "graph"` 流式帧 JSON 编码后的最大 UTF-8 字节预算（远低于 1 MiB RPC 断连上限）。 */
export const WORKFLOW_GRAPH_FRAME_MAX_BYTES = 48 * 1024;

const GRAPH_NODE_KINDS = new Set<string>([
    "stage",
    "action",
    "model",
    "tool",
    "subagent",
    "human_gate",
    "batch",
    "terminal",
]);

const GRAPH_NODE_STATUSES = new Set<string>([
    "pending",
    "running",
    "completed",
    "failed",
    "cancelled",
    "rolled_back",
    "skipped",
]);

const GRAPH_EDGE_KINDS = new Set<string>(["normal", "fork", "join", "loop_back"]);

/** 将任意 JSON 输入或输出压成有界单行预览摘要，自动剔除敏感键名字段并按码点截断。 */
export function summarizeGraphPreview(
    value: unknown,
    maxChars: number = WORKFLOW_GRAPH_IO_PREVIEW_MAX_CHARS,
): string {
    if (value === undefined || value === null) return "";
    let raw: string;
    if (typeof value === "string") {
        raw = value;
    } else {
        try {
            raw = JSON.stringify(sanitizeForPreview(value, 0));
        } catch {
            raw = String(value);
        }
    }
    const compact = raw.replace(/\s+/gu, " ").trim();
    const chars = [...compact];
    if (chars.length <= maxChars) return compact;
    return `${chars.slice(0, Math.max(1, maxChars - 1)).join("")}…`;
}

function sanitizeForPreview(value: unknown, depth: number): unknown {
    if (value === null || typeof value !== "object") {
        if (typeof value === "string") {
            const chars = [...value];
            return chars.length <= 160 ? value : `${chars.slice(0, 159).join("")}…`;
        }
        return value;
    }
    if (depth >= 2) {
        return Array.isArray(value) ? `[${String(value.length)} items]` : "{…}";
    }
    if (Array.isArray(value)) {
        const sliced = value.slice(0, 4).map((item) => sanitizeForPreview(item, depth + 1));
        if (value.length > 4) sliced.push(`+${String(value.length - 4)} more`);
        return sliced;
    }
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>);
    let kept = 0;
    for (const [key, entryValue] of entries) {
        if (/(?:private|secret|token|password|credential|apiKey)/iu.test(key)) {
            continue;
        }
        if (kept >= 8) {
            out["…"] = `+${String(entries.length - kept)} keys`;
            break;
        }
        out[key] = sanitizeForPreview(entryValue, depth + 1);
        kept += 1;
    }
    return out;
}

/**
 * 校验一个未知值是否满足 `WorkflowGraphSnapshot` 的核心边界结构（纯零依赖运行时守卫）。
 */
export function isWorkflowGraphSnapshot(value: unknown): value is WorkflowGraphSnapshot {
    if (value === null || typeof value !== "object") return false;
    const obj = value as Record<string, unknown>;
    if (
        typeof obj.runId !== "string"
        || typeof obj.flow !== "string"
        || typeof obj.status !== "string"
        || typeof obj.updatedAt !== "number"
        || !Array.isArray(obj.activeNodeIds)
        || !Array.isArray(obj.nodes)
        || !Array.isArray(obj.edges)
    ) {
        return false;
    }
    for (const node of obj.nodes) {
        if (node === null || typeof node !== "object") return false;
        const n = node as Record<string, unknown>;
        if (
            typeof n.nodeId !== "string"
            || typeof n.label !== "string"
            || typeof n.kind !== "string"
            || !GRAPH_NODE_KINDS.has(n.kind)
            || typeof n.status !== "string"
            || !GRAPH_NODE_STATUSES.has(n.status)
            || typeof n.round !== "number"
        ) {
            return false;
        }
    }
    for (const edge of obj.edges) {
        if (edge === null || typeof edge !== "object") return false;
        const e = edge as Record<string, unknown>;
        if (
            typeof e.id !== "string"
            || typeof e.from !== "string"
            || typeof e.to !== "string"
            || typeof e.kind !== "string"
            || !GRAPH_EDGE_KINDS.has(e.kind)
        ) {
            return false;
        }
    }
    return true;
}

/**
 * 在保证拓扑结构（节点、边、循环状态）完整的前提下，按 UTF-8 字节预算裁剪 `WorkflowGraphSnapshot` 以适配 `kind: "graph"` 流帧。
 * 先尝试原样返回；超预算时依次缩短或剥离 `ioPreview`，确保连同外层帧包络仍远低于 RPC 单帧红线。
 */
export function compactGraphSnapshotForFrame(
    snapshot: WorkflowGraphSnapshot,
    maxBytes: number = WORKFLOW_GRAPH_FRAME_MAX_BYTES,
): WorkflowGraphSnapshot {
    const fits = (candidate: WorkflowGraphSnapshot): boolean =>
        utf8ByteLength(JSON.stringify({kind: "graph", runId: candidate.runId, graph: candidate})) <= maxBytes;

    if (fits(snapshot)) return snapshot;

    const trimmedPreview: WorkflowGraphSnapshot = {
        ...snapshot,
        nodes: snapshot.nodes.map((node) => (
            node.ioPreview === undefined
                ? node
                : {...node, ioPreview: summarizeGraphPreview(node.ioPreview, 48)}
        )),
    };
    if (fits(trimmedPreview)) return trimmedPreview;

    return {
        ...snapshot,
        nodes: snapshot.nodes.map((node) => {
            if (node.ioPreview === undefined) return node;
            const {ioPreview: _dropped, ...rest} = node;
            return rest;
        }),
    };
}

const sharedEncoder = new TextEncoder();

/** 计算字符串的精确 UTF-8 字节长度（非 UTF-16 `.length`）。 */
export function utf8ByteLength(text: string): number {
    return sharedEncoder.encode(text).byteLength;
}

/**
 * 计算字符串经 `JSON.stringify` 转义后（不含首尾引号）在电线上的精确 UTF-8 字节数。
 * 控制字符（如 `\u0000`）经 JSON 转义会从 1 字节膨胀为 6 字节，必须在帧预算切分时按转义后体积计量。
 */
export function jsonEscapedUtf8ByteLength(text: string): number {
    let total = 0;
    for (let index = 0; index < text.length; index++) {
        const code = text.charCodeAt(index);
        if (code === 0x22 || code === 0x5c || code === 0x08 || code === 0x0c || code === 0x0a || code === 0x0d || code === 0x09) {
            total += 2;
        } else if (code < 0x20) {
            total += 6;
        } else if (code < 0x80) {
            total += 1;
        } else if (code < 0x800) {
            total += 2;
        } else if (code >= 0xd800 && code <= 0xdbff) {
            const next = index + 1 < text.length ? text.charCodeAt(index + 1) : 0;
            if (next >= 0xdc00 && next <= 0xdfff) {
                total += 4;
                index += 1;
            } else {
                // 孤立代理项会被 JSON.stringify 转成 `\udxxx`（6 字节）。
                total += 6;
            }
        } else if (code >= 0xdc00 && code <= 0xdfff) {
            total += 6;
        } else {
            total += 3;
        }
    }
    return total;
}

export interface EscapedUtf8Chunk {
    readonly text: string;
    /** 该块原始文本对应的 UTF-8 字节起点。 */
    readonly offsetBytes: number;
    /** 该块原始文本的 UTF-8 字节数。 */
    readonly rawUtf8Bytes: number;
    /** 该块在 JSON 字符串字面量内转义后的 UTF-8 字节数。 */
    readonly escapedUtf8Bytes: number;
}

/**
 * 按 JSON 转义后的最大 UTF-8 字节预算安全切分文本：
 * - 绝不在 Unicode 代理对（非 BMP 字符）中间劈开；
 * - 单块转义后字节数严格不超过 `maxEscapedBytes`（`maxEscapedBytes` 至少为 6 以容纳单个 `\u00xx` 转义或 4 字节 UTF-8 码点）。
 */
export function chunkTextByEscapedUtf8Budget(
    text: string,
    maxEscapedBytes: number,
    baseOffsetBytes = 0,
): EscapedUtf8Chunk[] {
    if (!Number.isSafeInteger(maxEscapedBytes) || maxEscapedBytes < 6) {
        throw new RangeError("maxEscapedBytes must be an integer >= 6.");
    }
    if (text.length === 0) return [];
    const chunks: EscapedUtf8Chunk[] = [];
    let chunkStart = 0;
    let chunkOffsetBytes = baseOffsetBytes;
    let currentRawBytes = 0;
    let currentEscapedBytes = 0;

    for (const symbol of text) {
        const rawBytes = utf8ByteLength(symbol);
        const escapedBytes = jsonEscapedUtf8ByteLength(symbol);
        if (currentEscapedBytes > 0 && currentEscapedBytes + escapedBytes > maxEscapedBytes) {
            chunks.push({
                text: text.slice(chunkStart, chunkStart + currentCodeUnits(text, chunkStart, currentRawBytes)),
                offsetBytes: chunkOffsetBytes,
                rawUtf8Bytes: currentRawBytes,
                escapedUtf8Bytes: currentEscapedBytes,
            });
            chunkStart += chunks[chunks.length - 1]!.text.length;
            chunkOffsetBytes += currentRawBytes;
            currentRawBytes = 0;
            currentEscapedBytes = 0;
        }
        currentRawBytes += rawBytes;
        currentEscapedBytes += escapedBytes;
    }

    if (chunkStart < text.length) {
        chunks.push({
            text: text.slice(chunkStart),
            offsetBytes: chunkOffsetBytes,
            rawUtf8Bytes: currentRawBytes,
            escapedUtf8Bytes: currentEscapedBytes,
        });
    }
    return chunks;
}

function currentCodeUnits(text: string, start: number, targetRawUtf8Bytes: number): number {
    let bytes = 0;
    let units = 0;
    while (bytes < targetRawUtf8Bytes && start + units < text.length) {
        const code = text.codePointAt(start + units)!;
        const step = code > 0xffff ? 2 : 1;
        bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code > 0xffff ? 4 : 3;
        units += step;
    }
    return units;
}
