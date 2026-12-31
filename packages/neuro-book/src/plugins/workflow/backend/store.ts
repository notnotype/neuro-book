/**
 * 运行记录库 `<状态根>/workflow/runs.sqlite`（docs/specs/workflow/host.md 的“副作用与数据”）。
 *
 * 同库存放两套表：
 * - 引擎表（`@notnotype/nb-workflow/bun-sqlite`）：供 `durable` 流程保存分步重放账本与大值；
 * - 宿主表：`flow_runs`（持久受理、并发互斥键、预算上限、花费记账、持久未决写围栏、原子选稿与快路径状态）、
 *   `flow_snapshots` + `flow_snapshot_blobs`（内容寻址的候选快照，独立于引擎 `workflow_values` 清扫周期）、
 *   `flow_request_receipts`（跨 10 条历史保留淘汰存活的瘦去重回执，防旧 `requestId` 重发重复扣费）。
 */

import {Database} from "bun:sqlite";
import {existsSync, mkdirSync} from "node:fs";
import {dirname} from "node:path";

import {SqliteValueStore, SqliteWorkflowBackend} from "@notnotype/nb-workflow/bun-sqlite";
import {utf8ByteLength} from "@notnotype/nb-workflow/protocol";
import type {
    ExecutionDurabilityMode,
    WorkflowCandidateSnapshotRef,
    WorkflowSelectionReceipt,
} from "@notnotype/nb-workflow/protocol";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {CandidateSnapshotInput, FlowLimits, FlowRunSummary, FlowSpend, JsonValue} from "../shared/contracts";

import type {StoredRunGraph} from "./graph";

const STORE_VERSION = 3;
const BUSY_TIMEOUT_MS = 5000;
/** 每部作品每条流程保留的已结束运行条数（输出 13）。 */
export const KEPT_ENDED_RUNS = 10;
/** 每部作品每条流程保留的瘦请求去重回执上限（覆盖长保留窗口内的晚到重发）。 */
export const KEPT_REQUEST_RECEIPTS = 200;

const CREATE = [
    `CREATE TABLE flow_runs (
        run_id TEXT PRIMARY KEY,
        flow TEXT NOT NULL,
        flow_version INTEGER NOT NULL,
        project TEXT NOT NULL,
        project_title TEXT NOT NULL,
        concurrency_key TEXT NOT NULL,
        durability TEXT NOT NULL,
        request_id TEXT NOT NULL,
        input_digest TEXT NOT NULL,
        origin TEXT,
        note TEXT,
        outcome TEXT,
        revision INTEGER NOT NULL DEFAULT 1,
        max_calls INTEGER NOT NULL,
        max_cost REAL,
        calls INTEGER NOT NULL DEFAULT 0,
        open_calls INTEGER NOT NULL DEFAULT 0,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        cached_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        cost REAL NOT NULL DEFAULT 0,
        incomplete INTEGER NOT NULL DEFAULT 0,
        unsettled_write_key TEXT,
        selected_snapshot_id TEXT,
        selected_content_hash TEXT,
        selected_command_id TEXT,
        early_stopped INTEGER NOT NULL DEFAULT 0,
        selected_at INTEGER,
        ephemeral_status TEXT,
        ephemeral_phase TEXT,
        ephemeral_error TEXT,
        ephemeral_detail TEXT,
        ephemeral_input_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        ended_at INTEGER,
        UNIQUE (project, flow, request_id)
    )`,
    // 同一部作品同一 concurrency_key 同时至多一个未结束运行（输出 1）：不同章节互不阻塞。
    "CREATE UNIQUE INDEX flow_runs_active ON flow_runs (project, concurrency_key) WHERE outcome IS NULL",
    `CREATE TABLE flow_snapshot_blobs (
        content_hash TEXT PRIMARY KEY,
        content TEXT NOT NULL
    )`,
    `CREATE TABLE flow_snapshots (
        run_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        snapshot_id TEXT NOT NULL,
        parent_snapshot_id TEXT,
        round INTEGER NOT NULL,
        label TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        byte_size INTEGER NOT NULL,
        gate_passed INTEGER NOT NULL,
        status TEXT NOT NULL,
        branch_id TEXT,
        artifact_kind TEXT,
        metadata_json TEXT,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (run_id, snapshot_id)
    )`,
    "CREATE INDEX flow_snapshots_by_run ON flow_snapshots (run_id, seq)",
    `CREATE TABLE flow_run_graphs (
        run_id TEXT PRIMARY KEY,
        graph_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    )`,
    `CREATE TABLE flow_request_receipts (
        project TEXT NOT NULL,
        flow TEXT NOT NULL,
        request_id TEXT NOT NULL,
        run_id TEXT NOT NULL,
        input_digest TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (project, flow, request_id)
    )`,
];

export type RunOutcome = "completed" | "abandoned";
export type EphemeralRunStatus = "running" | "paused" | "interrupted" | "failed" | "completed";

export interface RunRow {
    readonly run: string;
    readonly flow: string;
    readonly flowVersion: number;
    readonly project: string;
    readonly projectTitle: string;
    readonly concurrencyKey: string;
    readonly durability: ExecutionDurabilityMode;
    readonly requestId: string;
    readonly inputDigest: string;
    readonly origin: string | null;
    readonly note: string | null;
    readonly outcome: RunOutcome | null;
    readonly revision: number;
    readonly limits: FlowLimits;
    readonly spend: FlowSpend;
    readonly openCalls: number;
    readonly unsettledWriteKey: string | null;
    readonly selection: WorkflowSelectionReceipt | null;
    readonly earlyStopped: boolean;
    readonly ephemeralStatus: EphemeralRunStatus | null;
    readonly ephemeralPhase: string | null;
    readonly ephemeralError: string | null;
    readonly ephemeralDetail: string | null;
    readonly ephemeralInputJson: string | null;
    readonly createdAt: number;
    readonly updatedAt: number;
    readonly endedAt: number | null;
}

export interface CallUsage {
    readonly input: number;
    readonly cached: number;
    readonly output: number;
    readonly cost: number | null;
    readonly complete: boolean;
}

export interface StoredRequestReceipt {
    readonly runId: string;
    readonly inputDigest: string;
    readonly summary: FlowRunSummary;
}

export interface StoredSnapshotRecord {
    readonly ref: WorkflowCandidateSnapshotRef;
    readonly content: string;
    readonly metadata?: JsonValue;
}

interface StoredRun {
    readonly run_id: string;
    readonly flow: string;
    readonly flow_version: number;
    readonly project: string;
    readonly project_title: string;
    readonly concurrency_key: string;
    readonly durability: ExecutionDurabilityMode;
    readonly request_id: string;
    readonly input_digest: string;
    readonly origin: string | null;
    readonly note: string | null;
    readonly outcome: RunOutcome | null;
    readonly revision: number;
    readonly max_calls: number;
    readonly max_cost: number | null;
    readonly calls: number;
    readonly open_calls: number;
    readonly input_tokens: number;
    readonly cached_tokens: number;
    readonly output_tokens: number;
    readonly cost: number;
    readonly incomplete: number;
    readonly unsettled_write_key: string | null;
    readonly selected_snapshot_id: string | null;
    readonly selected_content_hash: string | null;
    readonly selected_command_id: string | null;
    readonly early_stopped: number;
    readonly selected_at: number | null;
    readonly ephemeral_status: EphemeralRunStatus | null;
    readonly ephemeral_phase: string | null;
    readonly ephemeral_error: string | null;
    readonly ephemeral_detail: string | null;
    readonly ephemeral_input_json: string | null;
    readonly created_at: number;
    readonly updated_at: number;
    readonly ended_at: number | null;
}

interface StoredSnapshotRow {
    readonly run_id: string;
    readonly seq: number;
    readonly snapshot_id: string;
    readonly parent_snapshot_id: string | null;
    readonly round: number;
    readonly label: string;
    readonly content_hash: string;
    readonly byte_size: number;
    readonly gate_passed: number;
    readonly status: "ready" | "rolled_back" | "needs_review";
    readonly branch_id: string | null;
    readonly artifact_kind: string | null;
    readonly metadata_json: string | null;
    readonly created_at: number;
}

export class RunStoreFormatError extends Error {
    override readonly name = "RunStoreFormatError";
}

export class RunStore {
    readonly backend: SqliteWorkflowBackend;
    readonly values: SqliteValueStore;

    private constructor(private readonly db: Database, clock: RuntimeClock) {
        const options = {clock: {now: () => new Date(clock.now())}};
        this.backend = new SqliteWorkflowBackend(db, options);
        this.values = new SqliteValueStore(db, options);
    }

    static exists(path: string): boolean {
        return existsSync(path);
    }

    static async open(path: string, clock: RuntimeClock): Promise<RunStore> {
        mkdirSync(dirname(path), {recursive: true});
        const db = new Database(path, {create: true, strict: true});
        try {
            db.run(`PRAGMA busy_timeout = ${String(BUSY_TIMEOUT_MS)}`);
            const mode = recognize(db);
            db.run("PRAGMA journal_mode = WAL");
            if (mode === "fresh") {
                db.transaction(() => {
                    for (const statement of CREATE) db.run(statement);
                    db.run(`PRAGMA user_version = ${String(STORE_VERSION)}`);
                }).immediate();
            } else if (mode !== "ready") {
                db.transaction(() => {
                    db.run("ALTER TABLE flow_runs ADD COLUMN note TEXT");
                    if (mode === "upgrade-v1") {
                        db.run("ALTER TABLE flow_snapshots ADD COLUMN branch_id TEXT");
                        db.run("ALTER TABLE flow_snapshots ADD COLUMN artifact_kind TEXT");
                    }
                    db.run(`CREATE TABLE IF NOT EXISTS flow_run_graphs (
                        run_id TEXT PRIMARY KEY,
                        graph_json TEXT NOT NULL,
                        updated_at INTEGER NOT NULL
                    )`);
                    db.run(`PRAGMA user_version = ${String(STORE_VERSION)}`);
                }).immediate();
            }
            const store = new RunStore(db, clock);
            await store.#reconcile(clock.now());
            return store;
        } catch (error) {
            db.close();
            throw error;
        }
    }

    close(): void {
        this.db.close();
    }

    rows(): RunRow[] {
        return this.db.query<StoredRun, []>("SELECT * FROM flow_runs ORDER BY created_at ASC, run_id ASC").all().map(toRow);
    }

    insert(input: {
        readonly run: string;
        readonly flow: string;
        readonly flowVersion: number;
        readonly project: string;
        readonly projectTitle: string;
        readonly concurrencyKey: string;
        readonly durability: ExecutionDurabilityMode;
        readonly requestId: string;
        readonly inputDigest: string;
        readonly origin: string | null;
        readonly note: string | null;
        readonly limits: FlowLimits;
        readonly ephemeralInputJson: string | null;
        readonly createdAt: number;
    }): RunRow {
        this.db.query(
            `INSERT INTO flow_runs (
                run_id, flow, flow_version, project, project_title, concurrency_key, durability,
                request_id, input_digest, origin, note, max_calls, max_cost,
                ephemeral_status, ephemeral_input_json, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)`,
        ).run(
            input.run,
            input.flow,
            input.flowVersion,
            input.project,
            input.projectTitle,
            input.concurrencyKey,
            input.durability,
            input.requestId,
            input.inputDigest,
            input.origin,
            input.note,
            input.limits.calls,
            input.limits.cost,
            input.durability === "ephemeral-stream" ? "running" : null,
            input.ephemeralInputJson,
            input.createdAt,
        );
        return this.#row(input.run);
    }

    updateEphemeralState(
        run: string,
        patch: {
            readonly status: EphemeralRunStatus;
            readonly phase?: string | null;
            readonly error?: string | null;
            readonly detail?: string | null;
            readonly at: number;
        },
    ): RunRow {
        this.db.query(
            `UPDATE flow_runs
            SET ephemeral_status = ?2,
                ephemeral_phase = COALESCE(?3, ephemeral_phase),
                ephemeral_error = ?4,
                ephemeral_detail = ?5,
                revision = revision + 1,
                updated_at = ?6
            WHERE run_id = ?1`,
        ).run(run, patch.status, patch.phase ?? null, patch.error ?? null, patch.detail ?? null, patch.at);
        return this.#row(run);
    }

    end(run: string, outcome: RunOutcome, at: number): RunRow {
        this.db.query(
            `UPDATE flow_runs
            SET outcome = ?2,
                ended_at = ?3,
                updated_at = max(updated_at, ?3),
                revision = revision + 1,
                ephemeral_status = CASE WHEN durability = 'ephemeral-stream' AND ?2 = 'completed' THEN 'completed' ELSE ephemeral_status END
            WHERE run_id = ?1`,
        ).run(run, outcome, at);
        return this.#row(run);
    }

    /** 串行同步预占一次模型调用：请求发出前立即落盘，即使进程在请求途中被强杀也不会漏计。 */
    callOpened(run: string, at: number): RunRow {
        this.db.query(
            "UPDATE flow_runs SET calls = calls + 1, open_calls = open_calls + 1, updated_at = max(updated_at, ?2) WHERE run_id = ?1",
        ).run(run, at);
        return this.#row(run);
    }

    callClosed(run: string, usage: CallUsage, at: number): RunRow {
        const incomplete = usage.cost === null || !usage.complete ? 1 : 0;
        this.db.query(
            `UPDATE flow_runs
            SET open_calls = max(0, open_calls - 1),
                input_tokens = input_tokens + ?2,
                cached_tokens = cached_tokens + ?3,
                output_tokens = output_tokens + ?4,
                cost = cost + ?5,
                incomplete = max(incomplete, ?6),
                updated_at = max(updated_at, ?7)
            WHERE run_id = ?1`,
        ).run(run, usage.input, usage.cached, usage.output, usage.cost ?? 0, incomplete, at);
        return this.#row(run);
    }

    raiseLimits(run: string, limits: FlowLimits, at: number): RunRow {
        this.db.query(
            "UPDATE flow_runs SET max_calls = ?2, max_cost = ?3, revision = revision + 1, updated_at = max(updated_at, ?4) WHERE run_id = ?1",
        ).run(run, limits.calls, limits.cost, at);
        return this.#row(run);
    }

    setUnsettledWriteKey(run: string, key: string | null, at: number): RunRow {
        this.db.query(
            "UPDATE flow_runs SET unsettled_write_key = ?2, updated_at = max(updated_at, ?3) WHERE run_id = ?1",
        ).run(run, key, at);
        return this.#row(run);
    }

    putSnapshot(
        run: string,
        snapshot: CandidateSnapshotInput,
        at: number,
    ): {readonly row: RunRow; readonly ref: WorkflowCandidateSnapshotRef} {
        return this.db.transaction(() => {
            const byteSize = utf8ByteLength(snapshot.content);
            this.db.query(
                "INSERT OR IGNORE INTO flow_snapshot_blobs (content_hash, content) VALUES (?1, ?2)",
            ).run(snapshot.contentHash, snapshot.content);
            const nextSeq = (this.db.query<{readonly next_seq: number}, [string]>(
                "SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM flow_snapshots WHERE run_id = ?1",
            ).get(run)?.next_seq) ?? 1;
            this.db.query(
                `INSERT OR REPLACE INTO flow_snapshots (
                    run_id, seq, snapshot_id, parent_snapshot_id, round, label,
                    content_hash, byte_size, gate_passed, status, branch_id, artifact_kind, metadata_json, created_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`,
            ).run(
                run,
                nextSeq,
                snapshot.snapshotId,
                snapshot.parentSnapshotId,
                snapshot.round,
                snapshot.label,
                snapshot.contentHash,
                byteSize,
                snapshot.gatePassed ? 1 : 0,
                snapshot.status,
                snapshot.branchId ?? null,
                snapshot.artifactKind ?? null,
                snapshot.metadata === undefined ? null : JSON.stringify(snapshot.metadata),
                at,
            );
            this.db.query(
                "UPDATE flow_runs SET revision = revision + 1, updated_at = max(updated_at, ?2) WHERE run_id = ?1",
            ).run(run, at);
            const row = this.#row(run);
            return {
                row,
                ref: {
                    snapshotId: snapshot.snapshotId,
                    parentSnapshotId: snapshot.parentSnapshotId,
                    round: snapshot.round,
                    label: snapshot.label,
                    contentHash: snapshot.contentHash,
                    byteSize,
                    gatePassed: snapshot.gatePassed,
                    status: snapshot.status,
                    ...(snapshot.branchId === undefined ? {} : {branchId: snapshot.branchId}),
                    ...(snapshot.artifactKind === undefined ? {} : {artifactKind: snapshot.artifactKind}),
                    createdAt: new Date(at).toISOString(),
                },
            };
        }).immediate();
    }

    listSnapshotRefs(run: string): WorkflowCandidateSnapshotRef[] {
        return this.db.query<StoredSnapshotRow, [string]>(
            "SELECT * FROM flow_snapshots WHERE run_id = ?1 ORDER BY seq ASC",
        ).all(run).map(toSnapshotRef);
    }

    allSnapshotRefs(): Map<string, WorkflowCandidateSnapshotRef[]> {
        const grouped = new Map<string, WorkflowCandidateSnapshotRef[]>();
        for (const item of this.db.query<StoredSnapshotRow, []>("SELECT * FROM flow_snapshots ORDER BY run_id ASC, seq ASC").all()) {
            const list = grouped.get(item.run_id) ?? [];
            list.push(toSnapshotRef(item));
            grouped.set(item.run_id, list);
        }
        return grouped;
    }

    loadSnapshot(run: string, snapshotId: string): StoredSnapshotRecord | null {
        const found = this.db.query<StoredSnapshotRow & {readonly content: string}, [string, string]>(
            `SELECT s.*, b.content
            FROM flow_snapshots s
            JOIN flow_snapshot_blobs b ON b.content_hash = s.content_hash
            WHERE s.run_id = ?1 AND s.snapshot_id = ?2`,
        ).get(run, snapshotId);
        if (found === null) return null;
        return {
            ref: toSnapshotRef(found),
            content: found.content,
            ...(found.metadata_json === null ? {} : {metadata: JSON.parse(found.metadata_json) as JsonValue}),
        };
    }

    selectSnapshot(input: {
        readonly run: string;
        readonly snapshotId: string;
        readonly contentHash: string;
        readonly commandId: string;
        readonly earlyStopped: boolean;
        readonly at: number;
    }): RunRow {
        return this.db.transaction(() => {
            this.db.query(
                `UPDATE flow_runs
                SET selected_snapshot_id = ?2,
                    selected_content_hash = ?3,
                    selected_command_id = ?4,
                    early_stopped = ?5,
                    selected_at = ?6,
                    outcome = 'completed',
                    ended_at = COALESCE(ended_at, ?6),
                    ephemeral_status = CASE WHEN durability = 'ephemeral-stream' THEN 'completed' ELSE ephemeral_status END,
                    revision = revision + 1,
                    updated_at = max(updated_at, ?6)
                WHERE run_id = ?1`,
            ).run(
                input.run,
                input.snapshotId,
                input.contentHash,
                input.commandId,
                input.earlyStopped ? 1 : 0,
                input.at,
            );
            return this.#row(input.run);
        }).immediate();
    }

    saveReceipt(summary: FlowRunSummary, inputDigest: string, at: number): void {
        this.db.transaction(() => {
            this.db.query(
                `INSERT INTO flow_request_receipts (project, flow, request_id, run_id, input_digest, summary_json, updated_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT (project, flow, request_id) DO UPDATE SET
                    run_id = excluded.run_id,
                    input_digest = excluded.input_digest,
                    summary_json = excluded.summary_json,
                    updated_at = excluded.updated_at`,
            ).run(
                summary.project,
                summary.flow,
                this.#row(summary.run).requestId,
                summary.run,
                inputDigest,
                JSON.stringify(summary),
                at,
            );
            const excess = this.db.query<{readonly request_id: string}, [string, string, number]>(
                `SELECT request_id FROM flow_request_receipts
                WHERE project = ?1 AND flow = ?2
                ORDER BY updated_at DESC, request_id DESC
                LIMIT -1 OFFSET ?3`,
            ).all(summary.project, summary.flow, KEPT_REQUEST_RECEIPTS);
            for (const item of excess) {
                this.db.query(
                    "DELETE FROM flow_request_receipts WHERE project = ?1 AND flow = ?2 AND request_id = ?3",
                ).run(summary.project, summary.flow, item.request_id);
            }
        }).immediate();
    }

    findReceipt(project: string, flow: string, requestId: string): StoredRequestReceipt | null {
        const row = this.db.query<{readonly run_id: string; readonly input_digest: string; readonly summary_json: string}, [string, string, string]>(
            "SELECT run_id, input_digest, summary_json FROM flow_request_receipts WHERE project = ?1 AND flow = ?2 AND request_id = ?3",
        ).get(project, flow, requestId);
        if (row === null) return null;
        return {
            runId: row.run_id,
            inputDigest: row.input_digest,
            summary: JSON.parse(row.summary_json) as FlowRunSummary,
        };
    }

    bumpRevision(run: string, at: number): RunRow {
        this.db.query(
            "UPDATE flow_runs SET revision = revision + 1, updated_at = max(updated_at, ?2) WHERE run_id = ?1",
        ).run(run, at);
        return this.#row(run);
    }

    saveGraph(run: string, graph: StoredRunGraph, at: number): void {
        this.db.query(
            `INSERT INTO flow_run_graphs (run_id, graph_json, updated_at)
            VALUES (?1, ?2, ?3)
            ON CONFLICT (run_id) DO UPDATE SET
                graph_json = excluded.graph_json,
                updated_at = excluded.updated_at`,
        ).run(run, JSON.stringify(graph), at);
    }

    loadGraph(run: string): StoredRunGraph | null {
        const row = this.db.query<{readonly graph_json: string}, [string]>(
            "SELECT graph_json FROM flow_run_graphs WHERE run_id = ?1",
        ).get(run);
        if (row === null) return null;
        return JSON.parse(row.graph_json) as StoredRunGraph;
    }

    allGraphs(): Map<string, StoredRunGraph> {
        const result = new Map<string, StoredRunGraph>();
        for (const row of this.db.query<{readonly run_id: string; readonly graph_json: string}, []>(
            "SELECT run_id, graph_json FROM flow_run_graphs",
        ).all()) {
            try {
                result.set(row.run_id, JSON.parse(row.graph_json) as StoredRunGraph);
            } catch {
                // 跳过损坏图谱条目，不阻断运行恢复
            }
        }
        return result;
    }

    forget(run: string): void {
        this.db.transaction(() => {
            this.db.query("DELETE FROM flow_run_graphs WHERE run_id = ?1").run(run);
            this.db.query("DELETE FROM flow_snapshots WHERE run_id = ?1").run(run);
            this.db.query("DELETE FROM flow_runs WHERE run_id = ?1").run(run);
            this.#sweepSnapshotBlobs();
        }).immediate();
    }

    async remove(run: string): Promise<void> {
        await this.backend.deleteRun(run);
        this.forget(run);
    }

    #sweepSnapshotBlobs(): void {
        this.db.run("DELETE FROM flow_snapshot_blobs WHERE content_hash NOT IN (SELECT content_hash FROM flow_snapshots)");
    }

    #row(run: string): RunRow {
        const stored = this.db.query<StoredRun, [string]>("SELECT * FROM flow_runs WHERE run_id = ?1").get(run);
        if (stored === null) throw new Error(`no flow run ${run}`);
        return toRow(stored);
    }

    /**
     * 启动时恢复上一次异常退出的残留态（绝不自动后台续跑扣费）：
     * - `durable` 模式若仅插入了 `flow_runs` 而引擎首行还没建出且 `calls = 0`（尚未发出任何请求），撤回半截插入；
     * - `ephemeral-stream` 在途运行统一标记为 `interrupted`；
     * - 有 `open_calls > 0` 的运行归零 `open_calls` 并将花费标为 `incomplete = 1`；
     * - `unsettled_write_key` 原样保留在库中，供下次显式 `resume` 先按幂等键对账。
     */
    async #reconcile(now: number): Promise<void> {
        this.db.run(
            "DELETE FROM flow_runs WHERE durability = 'durable' AND calls = 0 AND open_calls = 0 AND run_id NOT IN (SELECT run_id FROM workflow_runs)",
        );
        this.db.query(
            "UPDATE flow_runs SET ephemeral_status = 'interrupted', updated_at = max(updated_at, ?1) WHERE durability = 'ephemeral-stream' AND outcome IS NULL AND ephemeral_status = 'running'",
        ).run(now);
        this.db.run("UPDATE flow_runs SET open_calls = 0, incomplete = 1 WHERE open_calls > 0");
        this.#sweepSnapshotBlobs();
        await this.backend.sweepValues();
    }
}

function recognize(db: Database): "fresh" | "ready" | "upgrade-v1" | "upgrade-v2" {
    const version = db.query<{readonly user_version: number}, []>("PRAGMA user_version").get()?.user_version ?? 0;
    if (version === STORE_VERSION) return "ready";
    if (version === 1) return "upgrade-v1";
    if (version === 2) return "upgrade-v2";
    const tables = db.query<{readonly count: number}, []>("SELECT count(*) AS count FROM sqlite_master").get()?.count ?? 0;
    if (version !== 0 || tables > 0) {
        throw new RunStoreFormatError(`the file is not a run store this build can read (version ${String(version)}, ${String(tables)} tables)`);
    }
    return "fresh";
}

function toSnapshotRef(row: StoredSnapshotRow): WorkflowCandidateSnapshotRef {
    return {
        snapshotId: row.snapshot_id,
        parentSnapshotId: row.parent_snapshot_id,
        round: row.round,
        label: row.label,
        contentHash: row.content_hash,
        byteSize: row.byte_size,
        gatePassed: row.gate_passed === 1,
        status: row.status,
        ...(row.branch_id === null ? {} : {branchId: row.branch_id}),
        ...(row.artifact_kind === null ? {} : {artifactKind: row.artifact_kind}),
        createdAt: new Date(row.created_at).toISOString(),
    };
}

function toRow(stored: StoredRun): RunRow {
    const selection: WorkflowSelectionReceipt | null =
        stored.selected_snapshot_id !== null
        && stored.selected_content_hash !== null
        && stored.selected_command_id !== null
        && stored.selected_at !== null
            ? {
                runId: stored.run_id,
                revision: stored.revision,
                snapshotId: stored.selected_snapshot_id,
                contentHash: stored.selected_content_hash,
                commandId: stored.selected_command_id,
                earlyStopped: stored.early_stopped === 1,
                selectedAt: new Date(stored.selected_at).toISOString(),
            }
            : null;

    return {
        run: stored.run_id,
        flow: stored.flow,
        flowVersion: stored.flow_version,
        project: stored.project,
        projectTitle: stored.project_title,
        concurrencyKey: stored.concurrency_key,
        durability: stored.durability,
        requestId: stored.request_id,
        inputDigest: stored.input_digest,
        origin: stored.origin,
        note: stored.note,
        outcome: stored.outcome,
        revision: stored.revision,
        limits: {calls: stored.max_calls, cost: stored.max_cost},
        spend: {
            calls: stored.calls,
            input: stored.input_tokens,
            cached: stored.cached_tokens,
            output: stored.output_tokens,
            cost: stored.cost,
            incomplete: stored.incomplete === 1,
        },
        openCalls: stored.open_calls,
        unsettledWriteKey: stored.unsettled_write_key,
        selection,
        earlyStopped: stored.early_stopped === 1,
        ephemeralStatus: stored.ephemeral_status,
        ephemeralPhase: stored.ephemeral_phase,
        ephemeralError: stored.ephemeral_error,
        ephemeralDetail: stored.ephemeral_detail,
        ephemeralInputJson: stored.ephemeral_input_json,
        createdAt: stored.created_at,
        updatedAt: stored.updated_at,
        endedAt: stored.ended_at,
    };
}
