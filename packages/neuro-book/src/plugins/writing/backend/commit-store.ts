/**
 * 定稿回执有界持久存储（`<stateRoot>/writing/commits.sqlite` + 内存 LRU 缓存）：
 * 确保服务进程重启后 `verifyCommitStatus` 与 `triggerPostVerify` 仍能核验定稿凭据与 `commit-stale`，
 * 同时严格限制内存与磁盘最多保留最近 `MAX_COMMIT_RECEIPTS` 条记录，杜绝无界增长。
 */

import {Database} from "bun:sqlite";
import {existsSync, mkdirSync} from "node:fs";
import {dirname} from "node:path";

import type {CommittedDraft, DraftCommittedReceipt} from "../shared/contracts";

export const MAX_COMMIT_RECEIPTS = 500;
const BUSY_TIMEOUT_MS = 5000;

export class WritingCommitStore {
    readonly #memory = new Map<string, DraftCommittedReceipt>();
    #db: Database | null = null;

    constructor(private readonly dbPath: string | null) {}

    save(receipt: DraftCommittedReceipt, nowMs: number): void {
        this.#rememberInMemory(receipt);
        const db = this.#openDb();
        if (db === null) return;
        db.transaction(() => {
            db.run(
                `INSERT OR REPLACE INTO writing_commits (commit_id, project, receipt_json, committed_at_ms)
                 VALUES (?, ?, ?, ?)`,
                [receipt.commitId, receipt.project, JSON.stringify(receipt), nowMs],
            );
            db.run(
                `DELETE FROM writing_commits
                 WHERE commit_id NOT IN (
                     SELECT commit_id FROM writing_commits
                     ORDER BY committed_at_ms DESC, rowid DESC
                     LIMIT ?
                 )`,
                [MAX_COMMIT_RECEIPTS],
            );
        }).immediate();
    }

    get(commitId: string): DraftCommittedReceipt | null {
        const cached = this.#memory.get(commitId);
        if (cached !== undefined) {
            this.#memory.delete(commitId);
            this.#memory.set(commitId, cached);
            return cached;
        }
        if (this.dbPath === null || !existsSync(this.dbPath)) return null;
        const db = this.#openDb();
        if (db === null) return null;
        const row = db
            .query<{receipt_json: string}, [string]>("SELECT receipt_json FROM writing_commits WHERE commit_id = ?")
            .get(commitId);
        if (row === null) return null;
        try {
            const parsed = JSON.parse(row.receipt_json) as DraftCommittedReceipt;
            this.#rememberInMemory(parsed);
            return parsed;
        } catch {
            return null;
        }
    }

    /** 一部作品里每次运行最近的一次提交；从没提交过时不建库文件。 */
    latestByRun(project: string): readonly CommittedDraft[] {
        let receipts: readonly DraftCommittedReceipt[];
        if (this.dbPath === null) receipts = [...this.#memory.values()].filter((receipt) => receipt.project === project);
        else {
            const db = existsSync(this.dbPath) ? this.#openDb() : null;
            if (db === null) return [];
            receipts = db
                .query<{receipt_json: string}, [string]>("SELECT receipt_json FROM writing_commits WHERE project = ? ORDER BY committed_at_ms, rowid")
                .all(project)
                .flatMap((row) => {
                    try {
                        return [JSON.parse(row.receipt_json) as DraftCommittedReceipt];
                    } catch {
                        return [];
                    }
                });
        }
        return [...new Map(receipts.map((receipt) => [receipt.runId, {run: receipt.runId, snapshotId: receipt.snapshotId}])).values()];
    }

    close(): void {
        this.#memory.clear();
        if (this.#db !== null) {
            this.#db.close();
            this.#db = null;
        }
    }

    #rememberInMemory(receipt: DraftCommittedReceipt): void {
        if (this.#memory.has(receipt.commitId)) {
            this.#memory.delete(receipt.commitId);
        }
        this.#memory.set(receipt.commitId, receipt);
        while (this.#memory.size > MAX_COMMIT_RECEIPTS) {
            const oldestKey = this.#memory.keys().next().value;
            if (oldestKey === undefined) break;
            this.#memory.delete(oldestKey);
        }
    }

    #openDb(): Database | null {
        if (this.dbPath === null) return null;
        if (this.#db !== null) return this.#db;
        mkdirSync(dirname(this.dbPath), {recursive: true});
        const db = new Database(this.dbPath, {create: true, strict: true});
        db.run(`PRAGMA busy_timeout = ${String(BUSY_TIMEOUT_MS)}`);
        db.run("PRAGMA journal_mode = WAL");
        db.run(
            `CREATE TABLE IF NOT EXISTS writing_commits (
                commit_id TEXT PRIMARY KEY,
                project TEXT NOT NULL,
                receipt_json TEXT NOT NULL,
                committed_at_ms INTEGER NOT NULL
            )`,
        );
        this.#db = db;
        return db;
    }
}
