/**
 * 基于 `bun:sqlite` 的 `@notnotype/nb-workflow` 持久化端口实现：
 * - `SqliteWorkflowBackend`（CAS revision 乐观锁 + 不可变身份字段校验 + 快照隔离）；
 * - `SqliteTimerStore`（按 `idempotencyKey` 固定首次 `dueAt`，跨重启可恢复）；
 * - `SqliteSignalStore`（幂等 `publish` + 按消费者 `idempotencyKey` 持久化绑定 `consume`）。
 */

import type {Database} from "bun:sqlite";

import {
    fingerprint,
    SignalConflictError,
    TimerConflictError,
    validateSignalReference,
    validateTimerDuration,
    WorkflowBackendConflictError,
    WorkflowRunNotFoundError,
} from "@notnotype/nb-workflow";
import type {
    BackendCapabilities,
    JsonValue,
    SignalConsumeInput,
    SignalConsumeResult,
    SignalPublishInput,
    SignalStore,
    TimerStore,
    TimerWaitInput,
    TimerWaitResult,
    WorkflowBackend,
    WorkflowRunState,
} from "@notnotype/nb-workflow";

const WORKFLOW_DDL: readonly string[] = [
    `CREATE TABLE IF NOT EXISTS workflow_runs (
        run_id      TEXT PRIMARY KEY,
        revision    INTEGER NOT NULL,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL,
        state_json  TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workflow_runs_created ON workflow_runs(created_at ASC, run_id ASC)`,
    `CREATE TABLE IF NOT EXISTS workflow_timers (
        idempotency_key TEXT PRIMARY KEY,
        run_id          TEXT NOT NULL,
        duration_ms     INTEGER NOT NULL,
        due_at          TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workflow_timers_due ON workflow_timers(due_at ASC)`,
    `CREATE TABLE IF NOT EXISTS workflow_signals (
        seq             INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id          TEXT NOT NULL,
        reference       TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        value_json      TEXT NOT NULL,
        consumed_by     TEXT,
        UNIQUE (run_id, idempotency_key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workflow_signals_lookup ON workflow_signals(run_id, reference, consumed_by, seq ASC)`,
];

export function ensureWorkflowTables(db: Database): void {
    db.transaction(() => {
        for (const sql of WORKFLOW_DDL) {
            db.exec(sql);
        }
    })();
}

export const sqliteWorkflowCapabilities: BackendCapabilities = Object.freeze({
    durability: "durable",
    processRestart: true,
    concurrentExecution: false,
    multiWorker: false,
    leases: false,
    durableSignals: true,
    durableTimers: true,
    childWorkflows: false,
    externalReceipts: false,
    outbox: false,
    valueReferences: true,
});

function assertImmutableRunFields(current: WorkflowRunState, next: WorkflowRunState): void {
    const currentIdentity = JSON.stringify({
        runId: current.runId,
        definition: current.definition,
        input: current.input,
        extensionContext: current.extensionContext,
        createdAt: current.createdAt,
    });
    const nextIdentity = JSON.stringify({
        runId: next.runId,
        definition: next.definition,
        input: next.input,
        extensionContext: next.extensionContext,
        createdAt: next.createdAt,
    });
    if (currentIdentity !== nextIdentity) {
        throw new Error(`Workflow run immutable fields changed: ${current.runId}`);
    }
}

export class SqliteWorkflowBackend implements WorkflowBackend {
    readonly capabilities = sqliteWorkflowCapabilities;

    constructor(private readonly db: Database) {
        ensureWorkflowTables(db);
    }

    async createRun(initial: WorkflowRunState): Promise<WorkflowRunState> {
        if (initial.revision !== 0) {
            throw new Error("A new workflow run must start at revision 0.");
        }
        const stored = structuredClone(initial);
        const existing = this.db
            .query<{revision: number}, [string]>("SELECT revision FROM workflow_runs WHERE run_id = ?")
            .get(stored.runId);
        if (existing !== null) {
            throw new WorkflowBackendConflictError(stored.runId, -1, existing.revision);
        }
        try {
            this.db
                .query("INSERT INTO workflow_runs (run_id, revision, created_at, updated_at, state_json) VALUES (?, ?, ?, ?, ?)")
                .run(stored.runId, stored.revision, stored.createdAt, stored.updatedAt, JSON.stringify(stored));
        } catch {
            const raced = this.db
                .query<{revision: number}, [string]>("SELECT revision FROM workflow_runs WHERE run_id = ?")
                .get(stored.runId);
            throw new WorkflowBackendConflictError(stored.runId, -1, raced?.revision ?? 0);
        }
        return structuredClone(stored);
    }

    async loadRun(runId: string): Promise<WorkflowRunState | null> {
        const row = this.db
            .query<{state_json: string}, [string]>("SELECT state_json FROM workflow_runs WHERE run_id = ?")
            .get(runId);
        return row === null ? null : (JSON.parse(row.state_json) as WorkflowRunState);
    }

    async saveRun(next: WorkflowRunState, expectedRevision: number): Promise<WorkflowRunState> {
        return this.db.transaction(() => {
            const row = this.db
                .query<{revision: number; state_json: string}, [string]>(
                    "SELECT revision, state_json FROM workflow_runs WHERE run_id = ?",
                )
                .get(next.runId);
            if (row === null) {
                throw new WorkflowRunNotFoundError(next.runId);
            }
            if (row.revision !== expectedRevision) {
                throw new WorkflowBackendConflictError(next.runId, expectedRevision, row.revision);
            }
            const current = JSON.parse(row.state_json) as WorkflowRunState;
            assertImmutableRunFields(current, next);
            const stored: WorkflowRunState = structuredClone({
                ...next,
                revision: expectedRevision + 1,
            });
            const update = this.db
                .query(
                    "UPDATE workflow_runs SET revision = ?, updated_at = ?, state_json = ? WHERE run_id = ? AND revision = ?",
                )
                .run(stored.revision, stored.updatedAt, JSON.stringify(stored), stored.runId, expectedRevision);
            if (update.changes !== 1) {
                const latest = this.db
                    .query<{revision: number}, [string]>("SELECT revision FROM workflow_runs WHERE run_id = ?")
                    .get(stored.runId);
                throw new WorkflowBackendConflictError(stored.runId, expectedRevision, latest?.revision ?? row.revision);
            }
            return structuredClone(stored);
        })();
    }

    async listRuns(): Promise<readonly WorkflowRunState[]> {
        const rows = this.db
            .query<{state_json: string}, []>("SELECT state_json FROM workflow_runs ORDER BY created_at ASC, run_id ASC")
            .all();
        return rows.map((row) => JSON.parse(row.state_json) as WorkflowRunState);
    }
}

function parseIsoTime(value: string, label: string): number {
    const parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) {
        throw new Error(`${label} must be an ISO timestamp.`);
    }
    return parsed;
}

export interface DurableTimerRecord {
    readonly runId: string;
    readonly idempotencyKey: string;
    readonly durationMs: number;
    readonly dueAt: string;
}

export class SqliteTimerStore implements TimerStore {
    constructor(private readonly db: Database) {
        ensureWorkflowTables(db);
    }

    async wait(input: TimerWaitInput): Promise<TimerWaitResult> {
        validateTimerDuration(input.durationMs);
        const nowMs = parseIsoTime(input.now, "Timer now");
        const key = input.context.idempotencyKey;

        const record = this.db.transaction(() => {
            const existing = this.db
                .query<{run_id: string; duration_ms: number; due_at: string}, [string]>(
                    "SELECT run_id, duration_ms, due_at FROM workflow_timers WHERE idempotency_key = ?",
                )
                .get(key);
            if (existing !== null) {
                if (existing.run_id !== input.runId || existing.duration_ms !== input.durationMs) {
                    throw new TimerConflictError(key);
                }
                return existing;
            }
            const dueAt = new Date(nowMs + input.durationMs).toISOString();
            this.db
                .query(
                    "INSERT INTO workflow_timers (idempotency_key, run_id, duration_ms, due_at) VALUES (?, ?, ?, ?)",
                )
                .run(key, input.runId, input.durationMs, dueAt);
            return {run_id: input.runId, duration_ms: input.durationMs, due_at: dueAt};
        })();

        return nowMs >= parseIsoTime(record.due_at, "Timer dueAt")
            ? {status: "ready", dueAt: record.due_at}
            : {status: "waiting", dueAt: record.due_at};
    }

    listDueTimers(nowIso: string): DurableTimerRecord[] {
        // 库里的 due_at 恒为 toISOString() 的 UTC 定宽格式，字典序才等于时间序；
        // 带 +02:00 之类偏移的合法 ISO 输入必须先规整成同一格式再比较。
        const nowUtcIso = new Date(parseIsoTime(nowIso, "Timer now")).toISOString();
        const rows = this.db
            .query<{idempotency_key: string; run_id: string; duration_ms: number; due_at: string}, [string]>(
                "SELECT idempotency_key, run_id, duration_ms, due_at FROM workflow_timers WHERE due_at <= ? ORDER BY due_at ASC",
            )
            .all(nowUtcIso);
        return rows.map((row) => ({
            runId: row.run_id,
            idempotencyKey: row.idempotency_key,
            durationMs: row.duration_ms,
            dueAt: row.due_at,
        }));
    }
}

export class SqliteSignalStore implements SignalStore {
    constructor(private readonly db: Database) {
        ensureWorkflowTables(db);
    }

    async publish(input: SignalPublishInput): Promise<void> {
        validateSignalReference(input.reference);
        this.db.transaction(() => {
            const existing = this.db
                .query<{reference: string; value_json: string}, [string, string]>(
                    "SELECT reference, value_json FROM workflow_signals WHERE run_id = ? AND idempotency_key = ?",
                )
                .get(input.runId, input.idempotencyKey);
            if (existing !== null) {
                const existingValue = JSON.parse(existing.value_json) as JsonValue;
                if (
                    existing.reference !== input.reference
                    || fingerprint(existingValue) !== fingerprint(input.value)
                ) {
                    throw new SignalConflictError(input.runId, input.idempotencyKey);
                }
                return;
            }
            this.db
                .query(
                    "INSERT INTO workflow_signals (run_id, reference, idempotency_key, value_json, consumed_by) VALUES (?, ?, ?, ?, NULL)",
                )
                .run(input.runId, input.reference, input.idempotencyKey, JSON.stringify(input.value));
        })();
    }

    async consume(input: SignalConsumeInput): Promise<SignalConsumeResult> {
        validateSignalReference(input.reference);
        const consumer = input.context.idempotencyKey;
        return this.db.transaction((): SignalConsumeResult => {
            const assigned = this.db
                .query<{value_json: string}, [string, string, string]>(
                    "SELECT value_json FROM workflow_signals WHERE run_id = ? AND reference = ? AND consumed_by = ? ORDER BY seq ASC LIMIT 1",
                )
                .get(input.runId, input.reference, consumer);
            if (assigned !== null) {
                return {status: "available", value: JSON.parse(assigned.value_json) as JsonValue};
            }
            const available = this.db
                .query<{seq: number; value_json: string}, [string, string]>(
                    "SELECT seq, value_json FROM workflow_signals WHERE run_id = ? AND reference = ? AND consumed_by IS NULL ORDER BY seq ASC LIMIT 1",
                )
                .get(input.runId, input.reference);
            if (available === null) {
                return {status: "waiting"};
            }
            this.db
                .query("UPDATE workflow_signals SET consumed_by = ? WHERE seq = ?")
                .run(consumer, available.seq);
            return {status: "available", value: JSON.parse(available.value_json) as JsonValue};
        })();
    }
}
