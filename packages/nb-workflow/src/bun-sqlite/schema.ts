import type { Database } from "bun:sqlite";

export const WORKFLOW_SCHEMA_VERSION = 1;

/** 库里的表由更新的版本建立；这个版本不打开它，也不改它。 */
export class WorkflowSchemaVersionError extends Error {
    constructor(
        readonly found: number,
        readonly supported: number,
    ) {
        super(
            `Workflow tables have schema version ${found}, but this build `
            + `only supports up to ${supported}.`,
        );
        this.name = "WorkflowSchemaVersionError";
    }
}

/**
 * 版本 1 的表。前三张与没有版本表的旧库完全一样，所以旧库只要补上缺的表并记下版本。
 *
 * - `workflow_values`：内容寻址的大值。`touched_at` 是最近一次存入的毫秒时刻，清理时用来避开
 *   “已经存了大值、还没把引用写进账本”的运行。
 * - `workflow_run_values`：哪个运行的最新状态引用了哪些大值，随每次保存一起更新。
 */
const DDL: readonly string[] = [
    `CREATE TABLE IF NOT EXISTS workflow_runs (
        run_id      TEXT PRIMARY KEY,
        revision    INTEGER NOT NULL,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL,
        state_json  TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workflow_runs_created
        ON workflow_runs(created_at ASC, run_id ASC)`,
    `CREATE TABLE IF NOT EXISTS workflow_timers (
        idempotency_key TEXT PRIMARY KEY,
        run_id          TEXT NOT NULL,
        duration_ms     INTEGER NOT NULL,
        due_at          TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workflow_timers_due
        ON workflow_timers(due_at ASC)`,
    `CREATE TABLE IF NOT EXISTS workflow_signals (
        seq             INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id          TEXT NOT NULL,
        reference       TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        value_json      TEXT NOT NULL,
        consumed_by     TEXT,
        UNIQUE (run_id, idempotency_key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_workflow_signals_lookup
        ON workflow_signals(run_id, reference, consumed_by, seq ASC)`,
    `CREATE TABLE IF NOT EXISTS workflow_values (
        value_key   TEXT PRIMARY KEY,
        value_json  TEXT NOT NULL,
        touched_at  INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS workflow_run_values (
        run_id      TEXT NOT NULL,
        value_key   TEXT NOT NULL,
        PRIMARY KEY (run_id, value_key)
    ) WITHOUT ROWID`,
    `CREATE INDEX IF NOT EXISTS idx_workflow_run_values_key
        ON workflow_run_values(value_key)`,
    `CREATE TABLE IF NOT EXISTS workflow_schema (
        id      INTEGER PRIMARY KEY CHECK (id = 1),
        version INTEGER NOT NULL
    )`,
];

/**
 * 建好或认出工作流的表。各个 store 在构造时调用，宿主一般不用自己调。
 *
 * 版本记在自己的表里而不用 `PRAGMA user_version`：库由宿主打开，可以和宿主别的表共用（cosmos 就是），
 * 而那个版本号整个文件只有一个。
 */
export function ensureWorkflowTables(db: Database): void {
    if (readSupportedVersion(db) === WORKFLOW_SCHEMA_VERSION) {
        return;
    }
    db.transaction(() => {
        // 等写锁的时候别的进程可能已经建好，甚至已经升到更新的版本。
        if (readSupportedVersion(db) === WORKFLOW_SCHEMA_VERSION) {
            return;
        }
        for (const statement of DDL) {
            db.exec(statement);
        }
        db.query("INSERT INTO workflow_schema (id, version) VALUES (1, ?)")
            .run(WORKFLOW_SCHEMA_VERSION);
    }).immediate();
}

/** 交回 null 表示还没有版本表：要么是新库，要么是旧库。 */
function readSupportedVersion(db: Database): number | null {
    const table = db.query(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'workflow_schema'",
    ).get();
    if (table === null) {
        return null;
    }
    const row = db.query<{ version: number }, []>(
        "SELECT version FROM workflow_schema WHERE id = 1",
    ).get();
    if (row === null) {
        return null;
    }
    if (row.version > WORKFLOW_SCHEMA_VERSION) {
        throw new WorkflowSchemaVersionError(
            row.version,
            WORKFLOW_SCHEMA_VERSION,
        );
    }
    return row.version;
}
