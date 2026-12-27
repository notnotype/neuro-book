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

/**
 * 面向结构化轨道视图的纯数据阶段拓扑图元（零动态表达式求值、零领域专属字段）。
 * 当并行或批处理分支超过阈值（如 > 4）时，使用 `batch` 渲染为叠卡舱而非平铺百条轨道。
 */
export type WorkflowStageUnit =
    | {
        readonly type: "action";
        readonly id: string;
        readonly label: string;
        readonly kind: "deterministic" | "model" | "write";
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
        readonly body: readonly WorkflowStageUnit[];
    }
    | {
        readonly type: "batch";
        readonly id: string;
        readonly label: string;
        readonly totalCount?: number;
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
    readonly createdAt: string;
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

/** 领域无关的六类标准工作流流式帧（加上慢订阅者溢出时的显式 `reset` 同步帧）。 */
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
        readonly round: number;
        readonly state: WorkflowStepState;
        readonly resolvedModel?: string;
        readonly cachedReplay?: boolean;
        readonly durationMs?: number;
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
