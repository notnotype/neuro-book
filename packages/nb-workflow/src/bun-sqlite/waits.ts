import type { Database } from "bun:sqlite";

import { fingerprint } from "../fingerprint";
import type {
    SignalConsumeInput,
    SignalConsumeResult,
    SignalPublishInput,
    SignalStore,
    TimerStore,
    TimerWaitInput,
    TimerWaitResult,
} from "../ports";
import { SignalConflictError, validateSignalReference } from "../signals";
import { TimerConflictError, validateTimerDuration } from "../timers";
import type { JsonValue } from "../types";
import { ensureWorkflowTables } from "./schema";

export type DurableTimerRecord = {
    readonly runId: string;
    readonly idempotencyKey: string;
    readonly durationMs: number;
    readonly dueAt: string;
};

/** 到期时刻在第一次等待时固定，重启后不重新计时。到点后由宿主 `rerun`。 */
export class SqliteTimerStore implements TimerStore {
    constructor(private readonly db: Database) {
        ensureWorkflowTables(db);
    }

    async wait(input: TimerWaitInput): Promise<TimerWaitResult> {
        validateTimerDuration(input.durationMs);
        const now = parseTime(input.now, "Timer now");
        const key = input.context.idempotencyKey;
        this.db.query(
            `INSERT INTO workflow_timers
                (idempotency_key, run_id, duration_ms, due_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT (idempotency_key) DO NOTHING`,
        ).run(
            key,
            input.runId,
            input.durationMs,
            new Date(now + input.durationMs).toISOString(),
        );
        const timer = this.db.query<
            { run_id: string; duration_ms: number; due_at: string },
            [string]
        >(
            `SELECT run_id, duration_ms, due_at FROM workflow_timers
            WHERE idempotency_key = ?`,
        ).get(key);
        if (
            timer?.run_id !== input.runId
            || timer.duration_ms !== input.durationMs
        ) {
            throw new TimerConflictError(key);
        }
        return {
            status: now >= parseTime(timer.due_at, "Timer dueAt")
                ? "ready"
                : "waiting",
            dueAt: timer.due_at,
        };
    }

    listDueTimers(now: string): DurableTimerRecord[] {
        // 库里的时刻都是 toISOString() 的定宽 UTC 写法，文字先后才等于时间先后；
        // 传进来的可能带别的时区，先换成同一种写法。
        const due = new Date(parseTime(now, "Timer now")).toISOString();
        return this.db.query<DurableTimerRecord, [string]>(
            `SELECT run_id AS runId, idempotency_key AS idempotencyKey,
                duration_ms AS durationMs, due_at AS dueAt
            FROM workflow_timers
            WHERE due_at <= ?
            ORDER BY due_at ASC`,
        ).all(due);
    }
}

/** 一条信号只交给一个步骤；同一个步骤重跑时拿到同一条。 */
export class SqliteSignalStore implements SignalStore {
    constructor(private readonly db: Database) {
        ensureWorkflowTables(db);
    }

    async publish(input: SignalPublishInput): Promise<void> {
        validateSignalReference(input.reference);
        this.db.transaction(() => {
            const existing = this.db.query<
                { reference: string; value_json: string },
                [string, string]
            >(
                `SELECT reference, value_json FROM workflow_signals
                WHERE run_id = ? AND idempotency_key = ?`,
            ).get(input.runId, input.idempotencyKey);
            if (existing) {
                if (
                    existing.reference !== input.reference
                    || fingerprint(parseValue(existing.value_json))
                        !== fingerprint(input.value)
                ) {
                    throw new SignalConflictError(
                        input.runId,
                        input.idempotencyKey,
                    );
                }
                return;
            }
            this.db.query(
                `INSERT INTO workflow_signals
                    (run_id, reference, idempotency_key, value_json)
                VALUES (?, ?, ?, ?)`,
            ).run(
                input.runId,
                input.reference,
                input.idempotencyKey,
                JSON.stringify(input.value),
            );
        }).immediate();
    }

    async consume(input: SignalConsumeInput): Promise<SignalConsumeResult> {
        validateSignalReference(input.reference);
        const consumer = input.context.idempotencyKey;
        return this.db.transaction((): SignalConsumeResult => {
            // 已经交给这个步骤的排在前面，其次是最早到的那条还没人要的。
            const signal = this.db.query<
                { seq: number; value_json: string; consumed_by: string | null },
                [string, string, string]
            >(
                `SELECT seq, value_json, consumed_by FROM workflow_signals
                WHERE run_id = ? AND reference = ?
                    AND (consumed_by = ? OR consumed_by IS NULL)
                ORDER BY consumed_by IS NULL ASC, seq ASC
                LIMIT 1`,
            ).get(input.runId, input.reference, consumer);
            if (!signal) {
                return { status: "waiting" };
            }
            if (signal.consumed_by === null) {
                this.db.query(
                    "UPDATE workflow_signals SET consumed_by = ? WHERE seq = ?",
                ).run(consumer, signal.seq);
            }
            return {
                status: "available",
                value: parseValue(signal.value_json),
            };
        }).immediate();
    }
}

function parseValue(json: string): JsonValue {
    return JSON.parse(json) as JsonValue;
}

function parseTime(value: string, label: string): number {
    const parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) {
        throw new Error(`${label} must be an ISO timestamp.`);
    }
    return parsed;
}
