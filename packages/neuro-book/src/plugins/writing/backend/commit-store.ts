/**
 * 作者对每一稿的决定（`<stateRoot>/writing/commits.sqlite`，docs/specs/writing/pipeline.md 输出 10）：收下的回执与退回的记录。
 * 稿子收没收下只认这里，刷新、另开窗口、重启都是同一个答案。各保留最近 `MAX_COMMIT_RECEIPTS` 条，不无限增长；从没决定过时不建库文件。
 *
 * 写文件之前先记下“正要写”（`intend`），写成、记下收下以后抹掉。中间断电、库被别的进程锁住，下次照它补上收下的记录，不靠猜。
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
    /** 写进去以前正文里就有的那几句，见 `draftKnown`。 */
    readonly known: string;
}

/** 正要写进文件的一稿。`commit.receipt.savedBytesHash` 是写成以后文件的哈希。 */
export interface WritingIntent {
    readonly commit: StoredCommit;
    /** 写之前文件的哈希；还没有文件时为 null。 */
    readonly beforeHash: string | null;
    /** 写之前的正文，用来分清哪几句是这一稿带来的。 */
    readonly beforeBody: string;
}

interface CommitRow {
    readonly receipt_json: string;
    readonly committed_at_ms: number;
}

/** 早先的记录少几项：按“换掉整章、写完了、没记节拍”读。 */
function parse({receipt_json, committed_at_ms}: CommitRow): StoredCommit[] {
    let raw: Partial<DraftCommittedReceipt> & {readonly probes?: readonly string[]; readonly tail?: string; readonly known?: string};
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
        known: raw.known ?? "",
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
    readonly #intents = new Map<string, WritingIntent>();
    /** 已经写进文件、库此刻记不下的几条：先留在这里算数，下次写库时补上；进程没了就照 `writing_intents` 补。 */
    readonly #unsaved: StoredCommit[] = [];
    #db: Database | null = null;

    constructor(private readonly dbPath: string | null) {}

    /** 正要写这一稿；记不下就抛，调用方不去写文件。 */
    intend(intent: WritingIntent): void {
        const {receipt} = intent.commit;
        const db = this.#openDb();
        if (db === null) this.#intents.set(receipt.runId, intent);
        else db.run("INSERT OR REPLACE INTO writing_intents (run_id, project, intent_json) VALUES (?, ?, ?)", [receipt.runId, receipt.project, JSON.stringify(intent)]);
    }

    /** 说了要写、还不知道写成没有的。 */
    intents(project: string): readonly WritingIntent[] {
        const db = this.#readDb();
        if (db === null) return [...this.#intents.values()].filter((item) => item.commit.receipt.project === project);
        return db.query<{intent_json: string}, [string]>("SELECT intent_json FROM writing_intents WHERE project = ?").all(project).map((row) => JSON.parse(row.intent_json) as WritingIntent)
            .filter((item) => !this.#unsaved.some((commit) => commit.receipt.commitId === item.commit.receipt.commitId));
    }

    /** 没写成。抹不掉也不要紧：文件还是写之前的样子，下次一看就知道。 */
    forget(run: string): void {
        this.#intents.delete(run);
        try {
            this.#readDb()?.run("DELETE FROM writing_intents WHERE run_id = ?", [run]);
        } catch {
            // 库被别的进程锁着。
        }
    }

    /** 已经写进文件了：库此刻写不进也算收下。 */
    save(commit: StoredCommit): void {
        const waiting = [...this.#unsaved.splice(0), commit];
        while (waiting.length > 0) {
            try {
                this.#save(waiting[0]!);
            } catch {
                this.#unsaved.push(...waiting);
                return;
            }
            waiting.shift();
        }
    }

    #save(commit: StoredCommit): void {
        const db = this.#openDb();
        if (db === null) {
            this.#intents.delete(commit.receipt.runId);
            this.#commits.push(commit);
            this.#commits.splice(0, this.#commits.length - MAX_COMMIT_RECEIPTS);
            return;
        }
        const {receipt, at, probes, tail, known} = commit;
        db.transaction(() => {
            db.run("DELETE FROM writing_intents WHERE run_id = ?", [receipt.runId]);
            db.run("INSERT OR REPLACE INTO writing_commits (commit_id, project, receipt_json, committed_at_ms) VALUES (?, ?, ?, ?)", [receipt.commitId, receipt.project, JSON.stringify({...receipt, probes, tail, known}), at]);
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
        const unsaved = this.#unsaved.find((item) => item.receipt.commitId === commitId);
        if (unsaved !== undefined) return unsaved;
        const db = this.#readDb();
        if (db === null) return this.#commits.find((item) => item.receipt.commitId === commitId) ?? null;
        const row = db.query<CommitRow, [string]>("SELECT receipt_json, committed_at_ms FROM writing_commits WHERE commit_id = ?").get(commitId);
        return row === null ? null : parse(row)[0] ?? null;
    }

    /** 一部作品里收下过的，早的在前。 */
    commits(project: string): readonly StoredCommit[] {
        const db = this.#readDb();
        if (db === null) return this.#commits.filter((item) => item.receipt.project === project);
        return db.query<CommitRow, [string]>("SELECT receipt_json, committed_at_ms FROM writing_commits WHERE project = ? ORDER BY committed_at_ms, rowid").all(project).flatMap(parse)
            .concat(this.#unsaved.filter((item) => item.receipt.project === project));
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
        db.run(
            `CREATE TABLE IF NOT EXISTS writing_intents (
                run_id TEXT PRIMARY KEY,
                project TEXT NOT NULL,
                intent_json TEXT NOT NULL
            )`,
        );
        this.#db = db;
        return db;
    }
}
