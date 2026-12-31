/**
 * 每个运行的有界实时流式总线（docs/specs/workflow/host.md 输出 3）：
 * - 首块可见增量立即推送（0ms 额外等待），后续增量在 `100ms` 合并窗内聚合；
 * - 单帧文本严格按 `chunkTextByEscapedUtf8Budget` 切分（预算 `48 KiB`，连同 JSON 包络整帧严格 `< 64 KiB`，远低于 `1 MiB` RPC 上限）；
 * - 维护固定容量环形缓冲供慢订阅者追赶，超出环容量时发送显式 `reset` 同步帧，随后把还在写的每条流从头补发一遍；已经写完的改读快照分页切片。
 */

import {chunkTextByEscapedUtf8Budget, type WorkflowStreamDelta, type WorkflowStreamFrame} from "@notnotype/nb-workflow/protocol";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {StreamEnvelope} from "../shared/contracts";

/** 单条 `delta` 文本经 JSON 转义后的最大 UTF-8 字节预算（48 KiB，确保加外层 JSON 包络后严格 < 64 KiB）。 */
export const MAX_DELTA_ESCAPED_BYTES = 48 * 1024;
/** 首包发出后的合并时间窗（毫秒）。 */
export const DELTA_COALESCE_WINDOW_MS = 100;
/** 每个运行内存中保留的最大环形帧数。 */
export const MAX_RUN_RING_FRAMES = 128;

/** 一条还没关闭的流到此刻为止发出的全文：环里只留得下最近的帧，中途接上来的订阅者靠它补齐开头。 */
interface OpenText {
    readonly delta: Omit<WorkflowStreamDelta, "offsetBytes" | "text">;
    text: string;
}

interface RunChannel {
    nextSeq: number;
    readonly ring: StreamEnvelope[];
    readonly listeners: Set<(envelope: StreamEnvelope) => void>;
    latestStreamId: string;
    latestOffsetBytes: number;
    readonly open: Set<OpenText>;
}

export interface ActiveDeltaStream {
    push(text: string): void;
    flush(): void;
    reset(reason: "attempt_replaced", nextAttemptId: string, nextStreamId: string): void;
    close(): void;
}

export class WorkflowStreamHub {
    readonly #channels = new Map<string, RunChannel>();
    readonly #activeFlushes = new Map<string, Set<() => void>>();

    constructor(
        private readonly clock: RuntimeClock,
        private readonly maxEscapedBytes: number = MAX_DELTA_ESCAPED_BYTES,
        private readonly ringCapacity: number = MAX_RUN_RING_FRAMES,
    ) {}

    emit(runId: string, frame: WorkflowStreamFrame): StreamEnvelope {
        if (frame.kind !== "delta") {
            this.flushRun(runId);
        }
        const channel = this.#channel(runId);
        if (frame.kind === "delta") {
            channel.latestStreamId = frame.delta.streamId;
        }
        const envelope: StreamEnvelope = {seq: channel.nextSeq++, frame};
        channel.ring.push(envelope);
        if (channel.ring.length > this.ringCapacity) {
            channel.ring.shift();
        }
        for (const listener of [...channel.listeners]) {
            listener(envelope);
        }
        return envelope;
    }

    openDeltaStream(input: {
        readonly runId: string;
        readonly stepKey: string;
        readonly round: number;
        readonly channel: string;
        readonly attemptId: string;
        readonly streamId: string;
    }): ActiveDeltaStream {
        const runChannel = this.#channel(input.runId);
        let attemptId = input.attemptId;
        let streamId = input.streamId;
        runChannel.latestStreamId = streamId;
        runChannel.latestOffsetBytes = 0;

        const identity = (): OpenText => ({
            delta: {runId: input.runId, attemptId, stepKey: input.stepKey, round: input.round, channel: input.channel, streamId},
            text: "",
        });
        let open = identity();
        runChannel.open.add(open);

        let offsetBytes = 0;
        let firstSent = false;
        let pendingText = "";
        let cancelTimer: (() => void) | null = null;

        const clearTimer = (): void => {
            if (cancelTimer !== null) {
                cancelTimer();
                cancelTimer = null;
            }
        };

        const flushNow = (): void => {
            clearTimer();
            if (pendingText === "") return;
            const textToFlush = pendingText;
            pendingText = "";
            const chunks = chunkTextByEscapedUtf8Budget(textToFlush, this.maxEscapedBytes, offsetBytes);
            for (const chunk of chunks) {
                offsetBytes = chunk.offsetBytes + chunk.rawUtf8Bytes;
                runChannel.latestOffsetBytes = offsetBytes;
                // 先记进全文再发：监听者在回调里订阅时，补发的全文已经含这一截，也收不到第二遍。
                open.text += chunk.text;
                this.emit(input.runId, {kind: "delta", delta: {...open.delta, offsetBytes: chunk.offsetBytes, text: chunk.text}});
            }
        };

        let flushes = this.#activeFlushes.get(input.runId);
        if (flushes === undefined) {
            flushes = new Set();
            this.#activeFlushes.set(input.runId, flushes);
        }
        flushes.add(flushNow);

        return {
            push: (text: string) => {
                if (text === "") return;
                pendingText += text;
                if (!firstSent) {
                    firstSent = true;
                    flushNow();
                    return;
                }
                if (cancelTimer === null) {
                    cancelTimer = this.clock.schedule(flushNow, DELTA_COALESCE_WINDOW_MS);
                }
            },
            flush: flushNow,
            reset: (reason, nextAttemptId, nextStreamId) => {
                clearTimer();
                pendingText = "";
                const previousStreamId = streamId;
                attemptId = nextAttemptId;
                streamId = nextStreamId;
                offsetBytes = 0;
                firstSent = false;
                runChannel.latestStreamId = streamId;
                runChannel.latestOffsetBytes = 0;
                runChannel.open.delete(open);
                open = identity();
                runChannel.open.add(open);
                this.emit(input.runId, {
                    kind: "reset",
                    runId: input.runId,
                    streamId: previousStreamId,
                    nextOffsetBytes: 0,
                    reason,
                });
            },
            close: () => {
                flushNow();
                runChannel.open.delete(open);
                flushes?.delete(flushNow);
                if (flushes !== undefined && flushes.size === 0) {
                    this.#activeFlushes.delete(input.runId);
                }
            },
        };
    }

    flushRun(runId: string): void {
        const flushes = this.#activeFlushes.get(runId);
        if (flushes === undefined) return;
        for (const flush of [...flushes]) flush();
    }

    subscribe(
        runId: string,
        listener: (envelope: StreamEnvelope) => void,
        afterSeq = 0,
    ): () => void {
        const channel = this.#channel(runId);
        const oldestSeq = channel.ring[0]?.seq;
        if (oldestSeq !== undefined && afterSeq < oldestSeq - 1) {
            // 先把攒着没发的发掉：补发的全文与之后的新帧从同一个字节接上，不重不漏。
            this.flushRun(runId);
            const writing = [...channel.open].filter((item) => item.text !== "");
            const caughtUp = channel.nextSeq - 1;
            listener({
                seq: oldestSeq - 1,
                frame: {
                    kind: "reset",
                    runId,
                    streamId: channel.latestStreamId || "stream-0",
                    nextOffsetBytes: writing.length > 0 ? 0 : channel.latestOffsetBytes,
                    reason: "ring_overflow",
                },
            });
            // 补发环内仍存活的控制帧：全量快照类帧（graph / run）仅补发最新一条，避免重连时一次性倾泻上百份历史整图。
            let latestGraphSeq = -1;
            let latestRunSeq = -1;
            for (const item of channel.ring) {
                if (item.seq <= afterSeq) continue;
                if (item.frame.kind === "graph") latestGraphSeq = item.seq;
                else if (item.frame.kind === "run") latestRunSeq = item.seq;
            }
            for (const item of channel.ring) {
                if (item.seq <= afterSeq || item.frame.kind === "delta" || item.frame.kind === "reset") continue;
                if (item.frame.kind === "graph" && item.seq !== latestGraphSeq) continue;
                if (item.frame.kind === "run" && item.seq !== latestRunSeq) continue;
                listener(item);
            }
            for (const {delta, text} of writing) {
                for (const chunk of chunkTextByEscapedUtf8Budget(text, this.maxEscapedBytes, 0)) {
                    listener({seq: caughtUp, frame: {kind: "delta", delta: {...delta, offsetBytes: chunk.offsetBytes, text: chunk.text}}});
                }
            }
        } else {
            for (const item of channel.ring) {
                if (item.seq > afterSeq) listener(item);
            }
        }
        channel.listeners.add(listener);
        return () => {
            channel.listeners.delete(listener);
        };
    }

    removeRun(runId: string): void {
        this.flushRun(runId);
        this.#channels.delete(runId);
        this.#activeFlushes.delete(runId);
    }

    clear(): void {
        for (const runId of [...this.#activeFlushes.keys()]) {
            this.flushRun(runId);
        }
        this.#channels.clear();
        this.#activeFlushes.clear();
    }

    #channel(runId: string): RunChannel {
        let found = this.#channels.get(runId);
        if (found === undefined) {
            found = {
                nextSeq: 1,
                ring: [],
                listeners: new Set(),
                latestStreamId: "",
                latestOffsetBytes: 0,
                open: new Set(),
            };
            this.#channels.set(runId, found);
        }
        return found;
    }
}
