/**
 * 作者对每一稿的决定（`<stateRoot>/writing/commits.sqlite`，docs/specs/writing/pipeline.md 输出 10）：收下的回执与退回的记录。
 * 稿子收没收下只认这里，刷新、另开窗口、重启都是同一个答案。各保留最近 `MAX_COMMIT_RECEIPTS` 条，不无限增长；从没决定过时不建库文件。
 *
 * 写文件之前先记下“正要写”（`intend`），写成、记下收下以后抹掉。中间断电、库被别的进程锁住，下次照它补上收下的记录，不靠猜。
 */

import type {DraftCommittedReceipt, SettledDraft} from "../shared/contracts";
import {LazyDatabase} from "./database";

export const MAX_COMMIT_RECEIPTS = 500;
const MAX_VERSION_META = 2000;
const TABLES = [
    `CREATE TABLE IF NOT EXISTS writing_commits (
        commit_id TEXT PRIMARY KEY,
        project TEXT NOT NULL,
        receipt_json TEXT NOT NULL,
        committed_at_ms INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS writing_dismissals (
        run_id TEXT PRIMARY KEY,
        project TEXT NOT NULL,
        settled_json TEXT NOT NULL,
        at_ms INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS writing_intents (
        run_id TEXT PRIMARY KEY,
        project TEXT NOT NULL,
        intent_json TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS writing_versions (
        run_id TEXT PRIMARY KEY,
        project TEXT NOT NULL,
        chapter_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        meta_json TEXT NOT NULL
    )`,
];

/** 本章某次可用版本的轻量元信息（不含正文）：保证旧版被清扫后版号仍单调递增且不漂移。 */
export interface StoredVersionMeta {
    readonly runId: string;
    readonly project: string;
    readonly chapterId: string;
    readonly version: number;
    readonly batchId: string | null;
    readonly instructionWithheld: boolean;
}

/** 存着的一条收下：回执之外，另记停在半截时的末尾、写前同句与原位换版锚点。 */
export interface StoredCommit {
    readonly receipt: DraftCommittedReceipt;
    readonly at: number;
    /** 停在半截的稿最后几个字；写完的、断在段末的为空。 */
    readonly tail: string;
    /** 写进去以前正文里就有的那几句，见 `draftKnown`。 */
    readonly known: string;
    /** 写进正文时的规范 Markdown；旧记录缺失时回退读快照。 */
    readonly landedText?: string;
    /** 所属候选批次；旧记录为 undefined。 */
    readonly batchId?: string;
    /** 落盘区间前后的局部上下文与同句衔接前缀，供原位换版定位与消歧。 */
    readonly beforeTail?: string;
    readonly afterHead?: string;
    readonly joinedPrefix?: string;
    readonly priorOccurrences?: number;
    /** 见过它不在正文里了：作者撤回、删掉，或换回了更早的一版。 */
    readonly withdrawn?: boolean;
    /** 换成别的版时它在正文里的样子，带着作者改过的字：撤回那次换版以后，照它认回来。 */
    readonly lastSeen?: string;
}

/** 看见一版时记下的几样。 */
export type Sighting = Partial<Pick<StoredCommit, "withdrawn" | "lastSeen" | "beforeTail" | "afterHead">>;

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

interface VersionRow {
    readonly run_id: string;
    readonly project: string;
    readonly chapter_id: string;
    readonly version: number;
    readonly meta_json: string;
}

/** 早先的记录少几项：按“换掉整章、写完了、没记节拍”读；缺少锚点字段时原样留空由调用方回退读快照。 */
function parse({receipt_json, committed_at_ms}: CommitRow): StoredCommit[] {
    let raw: Partial<DraftCommittedReceipt> & {
        readonly tail?: string;
        readonly known?: string;
        readonly landedText?: string;
        readonly batchId?: string;
        readonly beforeTail?: string;
        readonly afterHead?: string;
        readonly joinedPrefix?: string;
        readonly priorOccurrences?: number;
        readonly withdrawn?: boolean;
        readonly lastSeen?: string;
    };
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
        tail: raw.tail ?? "",
        known: raw.known ?? "",
        ...(typeof raw.landedText === "string" ? {landedText: raw.landedText} : {}),
        ...(typeof raw.batchId === "string" ? {batchId: raw.batchId} : {}),
        ...(typeof raw.beforeTail === "string" ? {beforeTail: raw.beforeTail} : {}),
        ...(typeof raw.afterHead === "string" ? {afterHead: raw.afterHead} : {}),
        ...(typeof raw.joinedPrefix === "string" ? {joinedPrefix: raw.joinedPrefix} : {}),
        ...(typeof raw.priorOccurrences === "number" ? {priorOccurrences: raw.priorOccurrences} : {}),
        ...(raw.withdrawn === true ? {withdrawn: true} : {}),
        ...(typeof raw.lastSeen === "string" ? {lastSeen: raw.lastSeen} : {}),
    }];
}

function parseVersionRow(row: VersionRow): StoredVersionMeta {
    let meta: {readonly batchId?: string | null; readonly instructionWithheld?: boolean} = {};
    try {
        meta = JSON.parse(row.meta_json) as typeof meta;
    } catch {
        meta = {};
    }
    return {
        runId: row.run_id,
        project: row.project,
        chapterId: row.chapter_id,
        version: row.version,
        batchId: typeof meta.batchId === "string" ? meta.batchId : null,
        instructionWithheld: meta.instructionWithheld === true,
    };
}

/** 回执与另记的几样摊平存成一份；没有的项不写。 */
const payloadOf = ({receipt, at: _at, ...rest}: StoredCommit): string => JSON.stringify({...receipt, ...rest});

const settledOf = ({receipt, at, tail}: StoredCommit): SettledDraft => ({
    run: receipt.runId,
    chapterId: receipt.chapterId,
    snapshotId: receipt.snapshotId,
    at,
    cut: receipt.cut,
    ...(receipt.cut ? {tail} : {}),
});

export class WritingCommitStore {
    /** 没有状态根时只存在内存里；有时一直为空，读都走库。 */
    readonly #commits: StoredCommit[] = [];
    readonly #dismissals: {readonly project: string; readonly settled: SettledDraft}[] = [];
    readonly #versions = new Map<string, StoredVersionMeta>();
    readonly #db: LazyDatabase;
    readonly #intents = new Map<string, WritingIntent>();
    /** 已经写进文件、库此刻记不下的几条：先留在这里算数，下次写库时补上；进程没了就照 `writing_intents` 补。 */
    readonly #unsaved: StoredCommit[] = [];
    /** 各部作品不能清掉的运行。每次运行结束都要对着几百条问，算一次记着，收下、撤回变了再算。 */
    readonly #pinned = new Map<string, ReadonlySet<string>>();

    constructor(dbPath: string | null) {
        this.#db = new LazyDatabase(dbPath, TABLES);
    }

    /** 正要写这一稿；记不下就抛，调用方不去写文件。 */
    intend(intent: WritingIntent): void {
        const {receipt} = intent.commit;
        const db = this.#db.toWrite();
        if (db === null) this.#intents.set(receipt.runId, intent);
        else db.run("INSERT OR REPLACE INTO writing_intents (run_id, project, intent_json) VALUES (?, ?, ?)", [receipt.runId, receipt.project, JSON.stringify(intent)]);
    }

    /** 说了要写、还不知道写成没有的。 */
    intents(project: string): readonly WritingIntent[] {
        const db = this.#db.toRead();
        if (db === null) return [...this.#intents.values()].filter((item) => item.commit.receipt.project === project);
        return db.query<{intent_json: string}, [string]>("SELECT intent_json FROM writing_intents WHERE project = ?").all(project).map((row) => JSON.parse(row.intent_json) as WritingIntent)
            .filter((item) => !this.#unsaved.some((commit) => commit.receipt.commitId === item.commit.receipt.commitId));
    }

    /** 没写成。抹不掉也不要紧：文件还是写之前的样子，下次一看就知道。 */
    forget(run: string): void {
        this.#intents.delete(run);
        try {
            this.#db.toRead()?.run("DELETE FROM writing_intents WHERE run_id = ?", [run]);
        } catch {
            // 库被别的进程锁着。
        }
    }

    /** 已经写进文件了：库此刻写不进也算收下。 */
    save(commit: StoredCommit): void {
        this.#pinned.delete(commit.receipt.project);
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
        const db = this.#db.toWrite();
        if (db === null) {
            this.#intents.delete(commit.receipt.runId);
            this.#commits.push(commit);
            this.#trimMemoryCommits();
            return;
        }
        const {receipt, at} = commit;
        db.transaction(() => {
            db.run("DELETE FROM writing_intents WHERE run_id = ?", [receipt.runId]);
            db.run("INSERT OR REPLACE INTO writing_commits (commit_id, project, receipt_json, committed_at_ms) VALUES (?, ?, ?, ?)", [receipt.commitId, receipt.project, payloadOf(commit), at]);
            // 保住每章每一批最近一条收下记录（前半段与接着写的后半段各是一批）不被全局 500 条裁剪清掉，防止长篇多章下丢失早期章节的在用锚点。
            const rows = db.query<{commit_id: string; project: string; receipt_json: string}, []>(
                "SELECT commit_id, project, receipt_json FROM writing_commits ORDER BY committed_at_ms DESC, rowid DESC",
            ).all();
            if (rows.length > MAX_COMMIT_RECEIPTS) {
                const keep = new Set<string>();
                const seenChapter = new Set<string>();
                for (let i = 0; i < rows.length; i++) {
                    const row = rows[i]!;
                    if (i < MAX_COMMIT_RECEIPTS) keep.add(row.commit_id);
                    try {
                        const {chapterId, batchId} = JSON.parse(row.receipt_json) as {chapterId?: unknown; batchId?: unknown};
                        if (typeof chapterId === "string") {
                            const key = `${row.project}\n${chapterId}\n${typeof batchId === "string" ? batchId : ""}`;
                            if (!seenChapter.has(key)) {
                                seenChapter.add(key);
                                keep.add(row.commit_id);
                            }
                        }
                    } catch {
                        // 忽略损坏行
                    }
                }
                for (const row of rows) {
                    if (!keep.has(row.commit_id)) db.run("DELETE FROM writing_commits WHERE commit_id = ?", [row.commit_id]);
                }
            }
        }).immediate();
    }

    #trimMemoryCommits(): void {
        if (this.#commits.length <= MAX_COMMIT_RECEIPTS) return;
        const keep = new Set<string>();
        const seenChapter = new Set<string>();
        for (let i = this.#commits.length - 1; i >= 0; i--) {
            const c = this.#commits[i]!;
            if (this.#commits.length - i <= MAX_COMMIT_RECEIPTS) keep.add(c.receipt.commitId);
            const key = `${c.receipt.project}\n${c.receipt.chapterId}`;
            if (!seenChapter.has(key)) {
                seenChapter.add(key);
                keep.add(c.receipt.commitId);
            }
        }
        for (let i = this.#commits.length - 1; i >= 0; i--) {
            if (!keep.has(this.#commits[i]!.receipt.commitId)) this.#commits.splice(i, 1);
        }
    }

    dismiss(project: string, settled: SettledDraft): void {
        const db = this.#db.toWrite();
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
        const db = this.#db.toRead();
        if (db === null) return this.#commits.find((item) => item.receipt.commitId === commitId) ?? null;
        const row = db.query<CommitRow, [string]>("SELECT receipt_json, committed_at_ms FROM writing_commits WHERE commit_id = ?").get(commitId);
        return row === null ? null : parse(row)[0] ?? null;
    }

    /** 一部作品里收下过的，早的在前。 */
    commits(project: string, chapterId?: string): readonly StoredCommit[] {
        const wanted = ({receipt}: StoredCommit): boolean => receipt.project === project && (chapterId === undefined || receipt.chapterId === chapterId);
        const db = this.#db.toRead();
        if (db === null) return this.#commits.filter(wanted);
        // 每条都带着写进去的全文：只要一章时在库里就筛掉别的章，不拿出来解析。
        const rows = chapterId === undefined
            ? db.query<CommitRow, [string]>("SELECT receipt_json, committed_at_ms FROM writing_commits WHERE project = ? ORDER BY committed_at_ms, rowid").all(project)
            : db.query<CommitRow, [string, string]>("SELECT receipt_json, committed_at_ms FROM writing_commits WHERE project = ? AND json_extract(receipt_json, '$.chapterId') = ? ORDER BY committed_at_ms, rowid").all(project, chapterId);
        return rows.flatMap(parse).concat(this.#unsaved.filter(wanted));
    }

    /** 又看见了这几次收下的稿：还在不在，此刻前后是什么。记不下也不要紧，下次看见再记。 */
    sighted(seen: ReadonlyMap<string, Sighting>): void {
        this.#pinned.clear();
        const merged = (commit: StoredCommit): StoredCommit => {
            const {withdrawn: _before, ...rest} = {...commit, ...seen.get(commit.receipt.commitId)!};
            return _before === true ? {...rest, withdrawn: true} : rest;
        };
        for (const list of [this.#commits, this.#unsaved]) for (const [at, commit] of list.entries()) if (seen.has(commit.receipt.commitId)) list[at] = merged(commit);
        try {
            const db = this.#db.toRead();
            db?.transaction(() => {
                for (const id of seen.keys()) {
                    const row = db.query<CommitRow, [string]>("SELECT receipt_json, committed_at_ms FROM writing_commits WHERE commit_id = ?").get(id);
                    const commit = row === null ? undefined : parse(row)[0];
                    if (commit !== undefined) db.run("UPDATE writing_commits SET receipt_json = ? WHERE commit_id = ?", [payloadOf(merged(commit)), id]);
                }
            }).immediate();
        } catch {
            // 库被别的进程锁着。
        }
    }

    /**
     * 这部作品里不能清掉的运行（docs/specs/writing/pipeline.md 输出 16）：正文里可能还有的都算。清理时读不了正文，拿不准就多留几版：每一批留最近
     * 收下、没见过撤回的三版，再加最近撤回的一版（作者可能重做回来）。
     */
    pinnedRuns(project: string): ReadonlySet<string> {
        const known = this.#pinned.get(project);
        if (known !== undefined) return known;
        const pinned = new Set<string>();
        const counts = new Map<string, {kept: number; withdrawn: number}>();
        for (const {receipt, batchId, withdrawn} of [...this.commits(project)].reverse()) {
            const key = `${receipt.chapterId}\n${batchId ?? ""}`;
            const count = counts.get(key) ?? {kept: 0, withdrawn: 0};
            counts.set(key, count);
            if (pinned.has(receipt.runId)) continue;
            if (withdrawn === true ? count.withdrawn++ < 1 : count.kept++ < 3) pinned.add(receipt.runId);
        }
        this.#pinned.set(project, pinned);
        return pinned;
    }

    /** 读取一次运行登记的版本元信息（不存在为 null）。 */
    versionOf(runId: string): StoredVersionMeta | null {
        const db = this.#db.toRead();
        if (db === null) return this.#versions.get(runId) ?? null;
        const row = db.query<VersionRow, [string]>("SELECT run_id, project, chapter_id, version, meta_json FROM writing_versions WHERE run_id = ?").get(runId);
        return row === null ? null : parseVersionRow(row);
    }

    /** 为一次产出可用稿的运行分配本章单调递增版号（已有则原样返回并可补齐元信息）。 */
    ensureVersion(
        project: string,
        chapterId: string,
        runId: string,
        patch: {readonly batchId?: string | null; readonly instructionWithheld?: boolean} = {},
    ): StoredVersionMeta {
        const existing = this.versionOf(runId);
        if (existing !== null) {
            const nextBatch = patch.batchId !== undefined ? patch.batchId : existing.batchId;
            const nextWithheld = patch.instructionWithheld !== undefined ? patch.instructionWithheld : existing.instructionWithheld;
            if (nextBatch !== existing.batchId || nextWithheld !== existing.instructionWithheld) {
                const updated: StoredVersionMeta = {...existing, batchId: nextBatch, instructionWithheld: nextWithheld};
                this.#writeVersion(updated);
                return updated;
            }
            return existing;
        }
        const maxVersion = this.#maxVersionOf(project, chapterId);
        const created: StoredVersionMeta = {
            runId,
            project,
            chapterId,
            version: maxVersion + 1,
            batchId: patch.batchId ?? null,
            instructionWithheld: patch.instructionWithheld ?? false,
        };
        this.#writeVersion(created);
        return created;
    }

    #maxVersionOf(project: string, chapterId: string): number {
        const db = this.#db.toRead();
        if (db === null) {
            let max = 0;
            for (const item of this.#versions.values()) {
                if (item.project === project && item.chapterId === chapterId && item.version > max) max = item.version;
            }
            return max;
        }
        const row = db.query<{readonly max_v: number | null}, [string, string]>(
            "SELECT MAX(version) AS max_v FROM writing_versions WHERE project = ? AND chapter_id = ?",
        ).get(project, chapterId);
        return row?.max_v ?? 0;
    }

    #writeVersion(meta: StoredVersionMeta): void {
        const db = this.#db.toWrite();
        if (db === null) {
            this.#versions.set(meta.runId, meta);
            while (this.#versions.size > MAX_VERSION_META) {
                const oldest = this.#versions.keys().next().value;
                if (oldest === undefined) break;
                this.#versions.delete(oldest);
            }
            return;
        }
        const json = JSON.stringify({batchId: meta.batchId, instructionWithheld: meta.instructionWithheld});
        db.transaction(() => {
            db.run(
                "INSERT OR REPLACE INTO writing_versions (run_id, project, chapter_id, version, meta_json) VALUES (?, ?, ?, ?, ?)",
                [meta.runId, meta.project, meta.chapterId, meta.version, json],
            );
            db.run(
                "DELETE FROM writing_versions WHERE rowid NOT IN (SELECT rowid FROM writing_versions ORDER BY rowid DESC LIMIT ?)",
                [MAX_VERSION_META],
            );
        }).immediate();
    }

    /** 一部作品里每次运行最近的一次决定，早的在前。 */
    settled(project: string): readonly SettledDraft[] {
        const db = this.#db.toRead();
        const dismissed = db === null
            ? this.#dismissals.filter((item) => item.project === project).map((item) => item.settled)
            : db.query<{settled_json: string}, [string]>("SELECT settled_json FROM writing_dismissals WHERE project = ? ORDER BY at_ms, rowid").all(project).map((row) => {
                // 早先的退回多记了几项。
                const {run, chapterId, snapshotId, at, cut} = JSON.parse(row.settled_json) as SettledDraft;
                return {run, chapterId, snapshotId, at, cut};
            });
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
        this.#db.close();
    }
}
