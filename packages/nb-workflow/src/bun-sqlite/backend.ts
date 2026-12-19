import type { Database } from "bun:sqlite";

import {
    SystemClock,
    WorkflowBackendConflictError,
    WorkflowRunNotFoundError,
    assertImmutableRunFields,
    type WorkflowBackend,
} from "../backend";
import type { Clock } from "../ports";
import type {
    BackendCapabilities,
    PendingAsk,
    ProgressState,
    RunStatus,
    WorkflowDefinitionReference,
    WorkflowRunState,
} from "../types";
import { ensureWorkflowTables } from "./schema";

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

/** 列表用的一行：没有输入、账本、日志与提问的说明，宿主可以直接拿去显示。 */
export type WorkflowRunSummary = {
    runId: string;
    definition: WorkflowDefinitionReference;
    status: RunStatus;
    cancelRequestedAt: string | null;
    error?: string;
    errorCode?: string;
    pendingAsks: { key: string; title: string; ref?: string }[];
    progress: ProgressState | null;
    revision: number;
    createdAt: string;
    updatedAt: string;
};

/**
 * 大值存进来以后，要等引用它的状态保存成功才算有人用。清理时放过这段时间内存入的，
 * 否则会删掉另一次运行正要引用的同一份内容。两步之间只隔一次存盘，一分钟绰绰有余。
 */
const UNREFERENCED_VALUE_GRACE_MS = 60_000;

const SUMMARY_FIELDS = [
    "$.definition",
    "$.status",
    "$.cancelRequestedAt",
    "$.error",
    "$.errorCode",
    "$.pendingAsks",
    "$.progress",
].map((path) => `'${path}'`).join(", ");

/**
 * 每个运行一行，整份状态存成 JSON，保存时比较版本。
 *
 * 连接由宿主打开和关闭。几个进程共用一个库时，宿主要设 `PRAGMA busy_timeout`：
 * Bun 的缺省是撞锁立即抛错，而存盘抛错会让那次运行停下。
 */
export class SqliteWorkflowBackend implements WorkflowBackend {
    readonly capabilities = sqliteWorkflowCapabilities;
    private readonly clock: Clock;

    constructor(
        private readonly db: Database,
        options: { clock?: Clock } = {},
    ) {
        this.clock = options.clock ?? new SystemClock();
        ensureWorkflowTables(db);
    }

    async createRun(initial: WorkflowRunState): Promise<WorkflowRunState> {
        if (initial.revision !== 0) {
            throw new Error("A new workflow run must start at revision 0.");
        }
        const stored = structuredClone(initial);
        this.write(() => {
            const inserted = this.db.query(
                `INSERT INTO workflow_runs
                    (run_id, revision, created_at, updated_at, state_json)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (run_id) DO NOTHING`,
            ).run(
                stored.runId,
                stored.revision,
                stored.createdAt,
                stored.updatedAt,
                JSON.stringify(stored),
            );
            if (inserted.changes !== 1) {
                throw new WorkflowBackendConflictError(
                    stored.runId,
                    -1,
                    this.readRow(stored.runId)?.revision ?? 0,
                );
            }
            this.linkValues(stored);
        });
        return stored;
    }

    async loadRun(runId: string): Promise<WorkflowRunState | null> {
        const row = this.readRow(runId);
        return row ? parseState(row.state_json) : null;
    }

    async saveRun(
        next: WorkflowRunState,
        expectedRevision: number,
    ): Promise<WorkflowRunState> {
        return this.write(() => {
            const row = this.readRow(next.runId);
            if (!row) {
                throw new WorkflowRunNotFoundError(next.runId);
            }
            if (row.revision !== expectedRevision) {
                throw new WorkflowBackendConflictError(
                    next.runId,
                    expectedRevision,
                    row.revision,
                );
            }
            assertImmutableRunFields(parseState(row.state_json), next);
            const stored: WorkflowRunState = structuredClone({
                ...next,
                revision: expectedRevision + 1,
            });
            this.db.query(
                `UPDATE workflow_runs
                SET revision = ?, updated_at = ?, state_json = ?
                WHERE run_id = ?`,
            ).run(
                stored.revision,
                stored.updatedAt,
                JSON.stringify(stored),
                stored.runId,
            );
            this.linkValues(stored);
            return stored;
        });
    }

    async listRuns(): Promise<readonly WorkflowRunState[]> {
        return this.db.query<{ state_json: string }, []>(
            `SELECT state_json FROM workflow_runs
            ORDER BY created_at ASC, run_id ASC`,
        ).all().map((row) => parseState(row.state_json));
    }

    /** 同 `listRuns` 的先后，但只取出摘要要的几项，账本不读进来。 */
    async listRunSummaries(): Promise<WorkflowRunSummary[]> {
        return this.db.query<{
            run_id: string;
            revision: number;
            created_at: string;
            updated_at: string;
            fields: string;
        }, []>(
            `SELECT run_id, revision, created_at, updated_at,
                json_extract(state_json, ${SUMMARY_FIELDS}) AS fields
            FROM workflow_runs
            ORDER BY created_at ASC, run_id ASC`,
        ).all().map((row) => {
            const [
                definition,
                status,
                cancelRequestedAt,
                error,
                errorCode,
                pendingAsks,
                progress,
            ] = JSON.parse(row.fields) as [
                WorkflowDefinitionReference,
                RunStatus,
                string | null,
                string | null,
                string | null,
                PendingAsk[],
                ProgressState | null,
            ];
            return {
                runId: row.run_id,
                definition,
                status,
                cancelRequestedAt,
                ...(error === null ? {} : { error }),
                ...(errorCode === null ? {} : { errorCode }),
                pendingAsks: pendingAsks.map(({ key, spec }) => ({
                    key,
                    title: spec.title,
                    ...(spec.ref === undefined ? {} : { ref: spec.ref }),
                })),
                progress,
                revision: row.revision,
                createdAt: row.created_at,
                updatedAt: row.updated_at,
            };
        });
    }

    /**
     * 删掉一个运行，连同它的定时器、信号与没人再引用的大值；交回 false 表示本来就没有。
     *
     * 调用方要保证它不在执行：正在执行的运行下一次存盘会报找不到。先 `runner.release(runId)`，
     * 它会拒绝正在执行的。
     */
    async deleteRun(runId: string): Promise<boolean> {
        return this.write(() => {
            const deleted = this.db.query(
                "DELETE FROM workflow_runs WHERE run_id = ?",
            ).run(runId);
            for (const table of [
                "workflow_timers",
                "workflow_signals",
                "workflow_run_values",
            ]) {
                this.db.query(`DELETE FROM ${table} WHERE run_id = ?`)
                    .run(runId);
            }
            this.deleteUnreferencedValues();
            return deleted.changes === 1;
        });
    }

    /**
     * 清掉没有运行引用的大值。`deleteRun` 已经顺带清理，但会放过刚存入不到一分钟的；
     * 宿主可以在启动时调一次，把这些和异常退出留下的收走。
     */
    async sweepValues(): Promise<void> {
        this.write(() => this.deleteUnreferencedValues());
    }

    private deleteUnreferencedValues(): void {
        this.db.query(
            `DELETE FROM workflow_values
            WHERE touched_at < ?
                AND NOT EXISTS (
                    SELECT 1 FROM workflow_run_values
                    WHERE value_key = workflow_values.value_key
                )`,
        ).run(this.clock.now().getTime() - UNREFERENCED_VALUE_GRACE_MS);
    }

    /** 让引用表与刚写下的状态一致；多数运行没有大值，只多一次查询。 */
    private linkValues(state: WorkflowRunState): void {
        const unlinked = referencedValueKeys(state);
        for (const { value_key: key } of this.db.query<
            { value_key: string },
            [string]
        >(
            "SELECT value_key FROM workflow_run_values WHERE run_id = ?",
        ).all(state.runId)) {
            if (!unlinked.delete(key)) {
                this.db.query(
                    `DELETE FROM workflow_run_values
                    WHERE run_id = ? AND value_key = ?`,
                ).run(state.runId, key);
            }
        }
        for (const key of unlinked) {
            this.db.query(
                `INSERT INTO workflow_run_values (run_id, value_key)
                VALUES (?, ?)`,
            ).run(state.runId, key);
        }
    }

    private readRow(
        runId: string,
    ): { revision: number; state_json: string } | null {
        return this.db.query<
            { revision: number; state_json: string },
            [string]
        >(
            "SELECT revision, state_json FROM workflow_runs WHERE run_id = ?",
        ).get(runId);
    }

    /**
     * 一开始就拿写锁。先读后写的普通事务在两个进程同时写时，会在升级成写锁那一步直接报忙，
     * 等多久都没用，于是本该是版本冲突的变成了存盘失败。
     */
    private write<T>(operation: () => T): T {
        return this.db.transaction(operation).immediate();
    }
}

function parseState(json: string): WorkflowRunState {
    return JSON.parse(json) as WorkflowRunState;
}

/** 状态里能放大值的只有这四处，见 `WorkflowRunState` 里类型是 `WorkflowValue` 的字段。 */
function referencedValueKeys(state: WorkflowRunState): Set<string> {
    const keys = new Set<string>();
    for (const value of [
        state.input,
        state.checkpoint,
        state.result,
        ...state.journal.map((record) => record.result),
    ]) {
        if (value?.kind === "ref") {
            keys.add(value.ref.key);
        }
    }
    return keys;
}
