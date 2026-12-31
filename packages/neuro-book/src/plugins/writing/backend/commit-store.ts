/**
 * 作者对每一稿的决定（`<stateRoot>/writing/commits.sqlite`，docs/specs/writing/pipeline.md 输出 10）：收下的回执与退回的记录。
 * 稿子收没收下只认这里，刷新、另开窗口、重启都是同一个答案。各保留最近 `MAX_COMMIT_RECEIPTS` 条，不无限增长；从没决定过时不建库文件。
 */

import {Database} from "bun:sqlite";
import {existsSync, mkdirSync} from "node:fs";
import {dirname} from "node:path";

import type {DraftCommittedReceipt, SettledDraft} from "../shared/contracts";

export const MAX_COMMIT_RECEIPTS = 500;
const BUSY_TIMEOUT_MS = 5000;

/** 存着的一条收下：回执之外，另记认这一稿用的几句，与停在半截时的末尾。 */
export interface StoredCommit {
    readonly receipt: DraftCommittedReceipt;
    readonly at: number;
    readonly probes: readonly string[];
    /** 停在半截的稿最后几个字；写完的、断在段末的为空。 */
    readonly tail: string;
}

interface CommitRow {
    readonly receipt_json: string;
    readonly committed_at_ms: number;
}

/** 早先的记录少几项：按“换掉整章、写完了、没记节拍”读。 */
function parse({receipt_json, committed_at_ms}: CommitRow): StoredCommit[] {
    let raw: Partial<DraftCommittedReceipt> & {readonly probes?: readonly string[]; readonly tail?: string};
    try {
        raw = JSON.parse(receipt_json) as typeof raw;
    } catch {
        return [];
    }
    const {commitId, project, runId, chapterId, chapterPath, snapshotId, savedBytesHash, historyGroupId, committedAt} = raw as DraftCommittedReceipt;
    return [{
        receipt: {
            commitId, project, runId, chapterId, chapterPath, snapshotId, savedBytesHash, historyGroupId, committedAt,
            placement: raw.placement ?? "replace",
            cut: raw.cut ?? false,
            beats: raw.beats ?? [],
        },
        at: committed_at_ms,
        probes: raw.probes ?? [],
        tail: raw.tail ?? "",
    }];
}

const settledOf = ({receipt, at, probes}: StoredCommit): SettledDraft => ({
    run: receipt.runId,
    chapterId: receipt.chapterId,
    snapshotId: receipt.snapshotId,
    at,
    cut: receipt.cut,
    beats: receipt.beats.map((beat) => beat.id),
    probes: [...probes],
});

export class WritingCommitStore {
    /** 没有状态根时只存在内存里；有时一直为空，读都走库。 */
    readonly #commits: StoredCommit[] = [];
    readonly #dismissals: {readonly project: string; readonly settled: SettledDraft}[] = [];
    #db: Database | null = null;

    constructor(private readonly dbPath: string | null) {}

    save(commit: StoredCommit): void {
        const db = this.#openDb();
        if (db === null) {
            this.#commits.push(commit);
            this.#commits.splice(0, this.#commits.length - MAX_COMMIT_RECEIPTS);
            return;
        }
        const {receipt, at, probes, tail} = commit;
        db.transaction(() => {
            db.run("INSERT INTO writing_commits (commit_id, project, receipt_json, committed_at_ms) VALUES (?, ?, ?, ?)", [receipt.commitId, receipt.project, JSON.stringify({...receipt, probes, tail}), at]);
            db.run("DELETE FROM writing_commits WHERE commit_id NOT IN (SELECT commit_id FROM writing_commits ORDER BY committed_at_ms DESC, rowid DESC LIMIT ?)", [MAX_COMMIT_RECEIPTS]);
        }).immediate();
    }

    dismiss(project: string, settled: SettledDraft): void {
        const db = this.#openDb();
        if (db === null) {
            this.#dismissals.push({project, settled});
            this.#dismissals.splice(0, this.#dismissals.length - MAX_COMMIT_RECEIPTS);
            return;
        }
        db.transaction(() => {
            db.run("INSERT OR REPLACE INTO writing_dismissals (run_id, project, settled_json, at_ms) VALUES (?, ?, ?, ?)", [settled.run, project, JSON.stringify(settled), settled.at]);
            db.run("DELETE FROM writing_dismissals WHERE run_id NOT IN (SELECT run_id FROM writing_dismissals ORDER BY at_ms DESC, rowid DESC LIMIT ?)", [MAX_COMMIT_RECEIPTS]);
        }).immediate();
    }

    get(commitId: string): StoredCommit | null {
        const db = this.#readDb();
        if (db === null) return this.#commits.find((item) => item.receipt.commitId === commitId) ?? null;
        const row = db.query<CommitRow, [string]>("SELECT receipt_json, committed_at_ms FROM writing_commits WHERE commit_id = ?").get(commitId);
        return row === null ? null : parse(row)[0] ?? null;
    }

    /** 一部作品里收下过的，早的在前。 */
    commits(project: string): readonly StoredCommit[] {
        const db = this.#readDb();
        if (db === null) return this.#commits.filter((item) => item.receipt.project === project);
        return db.query<CommitRow, [string]>("SELECT receipt_json, committed_at_ms FROM writing_commits WHERE project = ? ORDER BY committed_at_ms, rowid").all(project).flatMap(parse);
    }

    /** 一部作品里每次运行最近的一次决定，早的在前。 */
    settled(project: string): readonly SettledDraft[] {
        const db = this.#readDb();
        const dismissed = db === null
            ? this.#dismissals.filter((item) => item.project === project).map((item) => item.settled)
            : db.query<{settled_json: string}, [string]>("SELECT settled_json FROM writing_dismissals WHERE project = ? ORDER BY at_ms, rowid").all(project).map((row) => JSON.parse(row.settled_json) as SettledDraft);
        // 同一刻时收下的算数：退回以后又从运行图里收下。
        const all = [...dismissed, ...this.commits(project).map(settledOf)].sort((left, right) => left.at - right.at);
        const latest = new Map<string, SettledDraft>();
        for (const item of all) {
            latest.delete(item.run);
            latest.set(item.run, item);
        }
        return [...latest.values()];
    }

    close(): void {
        this.#db?.close();
        this.#db = null;
    }

    /** 只读：库文件还没有时不为了读去建它。 */
    #readDb(): Database | null {
        return this.#db ?? (this.dbPath !== null && existsSync(this.dbPath) ? this.#openDb() : null);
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
        db.run(
            `CREATE TABLE IF NOT EXISTS writing_dismissals (
                run_id TEXT PRIMARY KEY,
                project TEXT NOT NULL,
                settled_json TEXT NOT NULL,
                at_ms INTEGER NOT NULL
            )`,
        );
        this.#db = db;
        return db;
    }
}
