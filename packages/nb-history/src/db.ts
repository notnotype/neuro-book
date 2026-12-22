import {Database} from "bun:sqlite";
import type {SQLQueryBindings} from "bun:sqlite";

import {HistoryFormatError} from "./types";

/**
 * 账本的 SQLite 连接(bun:sqlite)与建表。
 *
 * 查询层(views / prune / path-purge / workspace-history)用的是一套很小的异步接口:`execute({sql, args})` 交回按列名
 * 取值的行,写连接另有事务。这套形状来自早先的 libsql 驱动;换成 bun:sqlite 后保留它,查询代码不必改。bun:sqlite
 * 是同步的,异步只是外形:写入的串行由 WorkspaceHistory 的写队列保证,读走另一个连接(WAL 一写多读)。
 *
 * 表结构与语义:
 * - operation_log:正常操作 append-only;只允许 retention prune 与显式 path purge 删除
 * - file_snapshot:内容寻址快照,body NULL = 超限只记账;encoding NULL = 原文,'zstd' = 压缩
 * - session_cursor:每会话「已见位点」,updated_at 供保留策略判断活跃
 * - file_acceptance:每(用户,路径)「已接受位点」
 * - revert_link:一组撤回撤掉了哪些条目(撤回组 id → 条目 id)
 */

export type SqlValue = string | number | bigint | Uint8Array | null;
export type Row = Record<string, unknown>;
export type InStatement = string | {readonly sql: string; readonly args?: ReadonlyArray<SqlValue>};
export type ResultSet = {readonly rows: Row[]; readonly lastInsertRowid?: number};

/** 查询的最小接口:连接与事务都满足。 */
export interface Sql {
    execute(statement: InStatement): Promise<ResultSet>;
}

export interface Transaction extends Sql {
    commit(): Promise<void>;
    /** 没有提交时回滚;提交之后调用无害。 */
    close(): void;
}

export interface Client extends Sql {
    transaction(mode: "read" | "write"): Promise<Transaction>;
    close(): void;
}

/** 本程序读写的账本格式。旧应用留下的库没有版本号(0),打开时只加列升到这一版。 */
export const FORMAT_VERSION = 1;

const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS operation_log (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    occurred_at        TEXT    NOT NULL,
    actor_kind         TEXT    NOT NULL,
    actor_user_id      TEXT,
    actor_session_id   TEXT,
    actor_source       TEXT,
    op_type            TEXT    NOT NULL,
    path               TEXT    NOT NULL,
    from_path          TEXT,
    before_hash        TEXT,
    after_hash         TEXT,
    reverted_entry_ids TEXT,
    source_entry_id    INTEGER,
    actor_entry_id     TEXT,
    actor_restore      INTEGER,
    group_id           TEXT,
    group_title        TEXT,
    group_note         TEXT
);
CREATE INDEX IF NOT EXISTS idx_oplog_path    ON operation_log(path, id);
CREATE INDEX IF NOT EXISTS idx_oplog_session ON operation_log(actor_session_id, id);
CREATE INDEX IF NOT EXISTS idx_oplog_renames ON operation_log(id) WHERE op_type = 'file.rename';
CREATE INDEX IF NOT EXISTS idx_oplog_from_path ON operation_log(from_path, id) WHERE from_path IS NOT NULL;

CREATE TABLE IF NOT EXISTS file_snapshot (
    hash       TEXT    PRIMARY KEY,
    body       BLOB,
    byte_size  INTEGER NOT NULL,
    created_at TEXT    NOT NULL,
    encoding   TEXT
);

CREATE TABLE IF NOT EXISTS session_cursor (
    session_id         TEXT    PRIMARY KEY,
    last_seen_entry_id INTEGER NOT NULL,
    updated_at         TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS file_acceptance (
    user_id            TEXT    NOT NULL,
    path               TEXT    NOT NULL,
    accepted_entry_id  INTEGER NOT NULL,
    updated_at         TEXT    NOT NULL,
    PRIMARY KEY (user_id, path)
);
`;

/** 版本 1 比旧库多的列:旧库按这张表补齐(都可为 NULL,旧行原样有效)。 */
const ADDED_COLUMNS: ReadonlyArray<readonly [table: string, column: string, type: string]> = [
    ["operation_log", "actor_entry_id", "TEXT"],
    ["operation_log", "actor_restore", "INTEGER"],
    ["operation_log", "group_id", "TEXT"],
    ["operation_log", "group_title", "TEXT"],
    ["operation_log", "group_note", "TEXT"],
    ["file_snapshot", "encoding", "TEXT"],
];

/** 两种库都要有的版本 1 新增部分(索引与表)。 */
const VERSION_1_DDL = `
CREATE INDEX IF NOT EXISTS idx_oplog_group   ON operation_log(group_id) WHERE group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_oplog_entry   ON operation_log(actor_session_id, actor_entry_id) WHERE actor_entry_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS revert_link (
    revert_group_id   TEXT    NOT NULL,
    reverted_entry_id INTEGER NOT NULL,
    PRIMARY KEY (revert_group_id, reverted_entry_id)
);
CREATE INDEX IF NOT EXISTS idx_revert_link_entry ON revert_link(reverted_entry_id);
`;

class Connection implements Client {
    readonly #db: Database;

    constructor(db: Database) {
        this.#db = db;
    }

    async execute(statement: InStatement): Promise<ResultSet> {
        return run(this.#db, statement);
    }

    async transaction(mode: "read" | "write"): Promise<Transaction> {
        // 写事务一开始就拿写锁(IMMEDIATE),读事务在第一条 SELECT 时取得快照。
        this.#db.run(mode === "write" ? "BEGIN IMMEDIATE" : "BEGIN");
        const db = this.#db;
        let open = true;
        return {
            execute: async (statement) => run(db, statement),
            commit: async () => {
                db.run("COMMIT");
                open = false;
            },
            close: () => {
                if (!open) return;
                open = false;
                db.run("ROLLBACK");
            },
        };
    }

    close(): void {
        this.#db.close();
    }
}

function run(db: Database, statement: InStatement): ResultSet {
    const {sql, args} = typeof statement === "string" ? {sql: statement, args: []} : {sql: statement.sql, args: statement.args ?? []};
    const query = db.query<Row, SQLQueryBindings[]>(sql);
    const bindings = args as SQLQueryBindings[];
    // 有结果列的语句(SELECT、PRAGMA 查询)交回行;别的交回自增 id。
    if (query.columnNames.length > 0) return {rows: query.all(...bindings)};
    const changes = query.run(...bindings);
    return {rows: [], lastInsertRowid: Number(changes.lastInsertRowid)};
}

function userVersion(db: Database): number {
    const row = db.query<{user_version: number}, []>("PRAGMA user_version").get();
    return row?.user_version ?? 0;
}

function hasTable(db: Database, name: string): boolean {
    return db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== null;
}

function columnsOf(db: Database, table: string): Set<string> {
    return new Set(db.query<{name: string}, []>(`PRAGMA table_info(${table})`).all().map((row) => row.name));
}

/**
 * 打开写连接:WAL + 建表或升级。版本比本程序新时抛 HistoryFormatError,不碰这个库。建表(或给旧库补列)与写版本号在
 * 同一个事务里:中途崩溃不会留下“有表、没版本号”的半成品。
 */
export function openDatabase(databasePath: string): Client {
    const db = new Database(databasePath, {create: true});
    try {
        // 两个连接各自的写入要等对方的锁放开,不立即报 busy。
        db.run("PRAGMA busy_timeout = 5000;");
        // 先查版本再切 WAL:切换日志模式会改写库文件头,版本比本程序新的库一个字节都不碰。
        const version = userVersion(db);
        if (version > FORMAT_VERSION) throw new HistoryFormatError(`账本格式版本 ${String(version)} 比本程序支持的 ${String(FORMAT_VERSION)} 新`);
        db.run("PRAGMA journal_mode = WAL;");
        if (version < FORMAT_VERSION) {
            db.transaction(() => {
                if (hasTable(db, "operation_log")) {
                    for (const [table, column, type] of ADDED_COLUMNS) {
                        if (!hasTable(db, table)) continue;
                        if (!columnsOf(db, table).has(column)) db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
                    }
                }
                db.exec(SCHEMA_DDL);
                db.exec(VERSION_1_DDL);
                db.run(`PRAGMA user_version = ${String(FORMAT_VERSION)}`);
            }).immediate();
        }
        return new Connection(db);
    } catch (error) {
        db.close();
        throw error;
    }
}

/**
 * 打开独立读连接(WAL 一写多读):查询走它,读事务不会与写连接上的写事务在同一连接里互撞(单连接嵌套 BEGIN 会报错)。
 * 必须在 openDatabase 之后打开(那时表与 WAL 已就位)。
 */
export function openReader(databasePath: string): Client {
    const db = new Database(databasePath, {readonly: true});
    db.run("PRAGMA busy_timeout = 5000;");
    return new Connection(db);
}
