import fs from "node:fs/promises";
import nodePath from "node:path";
import type {Client, Transaction} from "./db";
import {diffLines} from "diff";
import {openDatabase, openReader} from "./db";
import {looksBinary, sha256Hex, toBytes} from "./hash";
import type {Row} from "./db";
import {entriesByPath, planFileRevert, type RevertStep} from "./revert-plan";
import {validatePath} from "./paths";
import {runPrune} from "./prune";
import {runPathPurge} from "./path-purge";
import {entryToColumns, mapRow, type NewEntry} from "./rows";
import {
    afterStateHash,
    beforeStateHash,
    DEFAULT_HISTORY_CONFIG,
    HistoryError,
    HistoryInboxMutationError,
    type DeletedFileInfo,
    type FileOperation,
    type HistoryConfig,
    type InboxGroup,
    type OpenOptions,
    type OperationActor,
    type OperationGroup,
    type OperationLogEntry,
    type PathPurgeReport,
    type PruneReport,
    type TextDiffResult,
    type TimelineEntry,
    type UnseenGroup,
} from "./types";
import {
    acceptancePositionFor,
    availableBodies,
    classifyEndState,
    collectTimeline,
    groupByCurrentName,
    lastEntryIdPerName,
    loadEntriesAfter,
    loadEntriesByIds,
    loadEntryById,
    loadGroupEntries,
    loadRenames,
    nameEndState,
    type NameEndState,
    type Sql,
} from "./views";

/** 记账时宿主给的一侧内容:哈希必有,内容在宿主的上限内才有。 */
export type RecordContent = {hash: string; bytes: Uint8Array | null};

export type RecordInput = {
    actor: OperationActor;
    path: string;
    /** null = 改前不存在(新建)。 */
    before: RecordContent | null;
    /** null = 改后不存在(删除)。 */
    after: RecordContent | null;
    group?: OperationGroup;
};

/** 按分组 id,或按会话(可再按工具调用的 entryId)选条目。 */
export type ChangeSelector = {groupIds: ReadonlyArray<string>} | {sessionId: string; entryIds?: ReadonlyArray<string>};

export type ChangeEntry = OperationLogEntry & {reverted: boolean};

/** 分块 IN 查询(SQLite 参数上限),`prefix` 以 `IN` 结尾,`leading` 是 IN 之前的参数。 */
async function selectIn(db: Sql, prefix: string, values: ReadonlyArray<string>, leading: ReadonlyArray<string>): Promise<Row[]> {
    const rows: Row[] = [];
    for (let i = 0; i < values.length; i += 200) {
        const chunk = values.slice(i, i + 200);
        const result = await db.execute({sql: `${prefix} (${chunk.map(() => "?").join(",")})`, args: [...leading, ...chunk]});
        rows.push(...result.rows);
    }
    return rows;
}

/**
 * 读出全部撤回登记,交回“某条目是否已撤回”的判断:有一组撤回覆盖了它,而那组撤回在这个条目的文件上没有被撤回。
 * 按文件判断,是因为撤回一组撤回(重做)可能只做成一部分:做成了的文件上原条目不再算已撤回,没做成的仍算。
 * 撤回组之间可以层层撤回(撤回、重做、再撤回),链很短,按需递归并记住结果。登记只指向更早的条目,递归一定结束。
 */
async function revertedState(db: Sql): Promise<(entryId: number) => boolean> {
    const links = await db.execute("SELECT l.revert_group_id AS g, l.reverted_entry_id AS e, o.path AS p FROM revert_link l JOIN operation_log o ON o.id = l.reverted_entry_id");
    const revertersOf = new Map<number, string[]>();
    const pathOf = new Map<number, string>();
    for (const row of links.rows) {
        const entry = Number(row["e"]);
        revertersOf.set(entry, [...(revertersOf.get(entry) ?? []), String(row["g"])]);
        pathOf.set(entry, String(row["p"]));
    }
    const groups = [...new Set(links.rows.map((row) => String(row["g"])))];
    /** 撤回组 → 文件 → 它在这个文件上的条目。 */
    const members = new Map<string, Map<string, number[]>>();
    for (const row of await selectIn(db, "SELECT id, group_id, path FROM operation_log WHERE group_id IN", groups, [])) {
        const id = Number(row["id"]);
        const path = String(row["path"]);
        pathOf.set(id, path);
        const byPath = members.get(String(row["group_id"])) ?? new Map<string, number[]>();
        byPath.set(path, [...(byPath.get(path) ?? []), id]);
        members.set(String(row["group_id"]), byPath);
    }
    const memo = new Map<number, boolean>();
    /** 撤回组 `group` 在文件 `path` 上的改动都被撤回了。组在这个文件上没有条目(撤回时它已是撤回后的样子)时算没撤回。 */
    const undone = (group: string, path: string): boolean => {
        const ids = members.get(group)?.get(path) ?? [];
        return ids.length > 0 && ids.every((id) => reverted(id));
    };
    const reverted = (entryId: number): boolean => {
        const known = memo.get(entryId);
        if (known !== undefined) return known;
        const path = pathOf.get(entryId);
        const result = path !== undefined && (revertersOf.get(entryId) ?? []).some((group) => !undone(group, path));
        memo.set(entryId, result);
        return result;
    };
    return reverted;
}

type RevertPlan = {
    span: OperationLogEntry[];
    baselineHash: string | null;
    baselineBytes: Uint8Array | null;
};

/**
 * Workspace 操作日志与文件历史。
 *
 * 并发模型(R11,单进程内):WAL 一写多读的双连接形态——
 * - 写连接:写入面 / 还原面 / 对账 / 维护经写互斥串行;
 * - 读连接:查询面独立连接 + 读互斥;多条 SELECT 拼装的视图包在读事务里,
 *   获得快照一致性(写连接中途提交不会撕裂一次查询的归组)。
 * 多进程同时打开同一库不受支持。
 *
 * 崩溃一致性(R10):perform* 先写盘、紧接记账;两步之间崩溃 → 账面落后于磁盘,
 * 下次 reconcile 补 external 条目(归因丢失但历史不断链)。此外所有写入口在记账前
 * 都会比对磁盘与账面末态,不一致时自动先补一条 external 条目(R9 的写路径内建形态),
 * 保证 beforeHash 链始终精确。
 */
export class WorkspaceHistory {
    private queue: Promise<unknown> = Promise.resolve();
    private readQueue: Promise<unknown> = Promise.resolve();
    private closed = false;

    private constructor(
        private readonly client: Client,
        private readonly reader: Client,
        private readonly resolvePath: (path: string) => string,
        private readonly config: HistoryConfig,
        private readonly clock: () => Date,
    ) {}

    /** 打开(库文件不存在则建库建表)。path 语义由宿主决定:日志记录调用方传入的字符串,
     *  落盘 / 读盘经 resolvePath 解析(缺省原样返回,即 path 直接是磁盘路径)。 */
    static async open(options: OpenOptions): Promise<WorkspaceHistory> {
        const databasePath = nodePath.resolve(options.databasePath);
        const client = await openDatabase(databasePath);
        return new WorkspaceHistory(
            client,
            openReader(databasePath),
            options.resolvePath ?? ((path: string) => path),
            {...DEFAULT_HISTORY_CONFIG, ...options.config},
            options.clock ?? (() => new Date()),
        );
    }

    // ── 写入面 ────────────────────────────────────────────────

    /** 模块代落盘 + 记账(写文件 → 算 hash → 存快照 → 追加日志)。按当前是否存在自动判定 create / edit。 */
    async performWrite(actor: OperationActor, path: string, content: Uint8Array | string): Promise<OperationLogEntry> {
        return this.locked(async () => {
            validatePath(path);
            const bytes = toBytes(content);
            const old = await this.readDisk(path);
            const oldHash = old === null ? null : sha256Hex(old);
            const implicit = await this.implicitReconcile(path, oldHash);

            await this.writeDisk(path, bytes); // 先写盘(R10)
            const newHash = sha256Hex(bytes);
            const operation: FileOperation = oldHash === null
                ? {type: "file.create", path, afterHash: newHash}
                : {type: "file.edit", path, beforeHash: oldHash, afterHash: newHash};

            const snapshots = old === null ? [bytes] : [old, bytes];
            const inserted = await this.appendEntries([...implicit, this.newEntry(actor, operation)], snapshots);
            return inserted[inserted.length - 1]!;
        });
    }

    /** 模块代删盘 + 记账。文件不存在时抛错(宿主传参错误或已被外部删除,后者应走 reconcile)。 */
    async performDelete(actor: OperationActor, path: string): Promise<OperationLogEntry> {
        return this.locked(async () => {
            validatePath(path);
            const old = await this.readDisk(path);
            if (old === null) {
                throw new HistoryError(`文件不存在,无法删除: ${path}`);
            }
            const oldHash = sha256Hex(old);
            const implicit = await this.implicitReconcile(path, oldHash);

            await fs.rm(this.absolute(path));
            const operation: FileOperation = {type: "file.delete", path, beforeHash: oldHash};
            const inserted = await this.appendEntries([...implicit, this.newEntry(actor, operation)], [old]);
            return inserted[inserted.length - 1]!;
        });
    }

    /** 模块代改名 + 记账。rename 只表示改名(内容不变);目标已存在时抛错。 */
    async performRename(actor: OperationActor, fromPath: string, toPath: string): Promise<OperationLogEntry> {
        return this.locked(async () => {
            validatePath(fromPath);
            validatePath(toPath);
            const bytes = await this.readDisk(fromPath);
            if (bytes === null) {
                throw new HistoryError(`文件不存在,无法改名: ${fromPath}`);
            }
            if ((await this.readDisk(toPath)) !== null) {
                throw new HistoryError(`改名目标已存在: ${toPath}`);
            }
            const contentHash = sha256Hex(bytes);
            const implicit = await this.implicitReconcile(fromPath, contentHash);

            const absTo = this.absolute(toPath);
            await fs.mkdir(nodePath.dirname(absTo), {recursive: true});
            await fs.rename(this.absolute(fromPath), absTo);

            const operation: FileOperation = {type: "file.rename", fromPath, toPath, contentHash};
            const inserted = await this.appendEntries([...implicit, this.newEntry(actor, operation)], [bytes]);
            return inserted[inserted.length - 1]!;
        });
    }

    /** 宿主已自行落盘,只补记账。before 为 null 表示此前文件不存在(= create)。 */
    async registerWrite(actor: OperationActor, path: string, before: Uint8Array | null, after: Uint8Array): Promise<OperationLogEntry> {
        return this.locked(async () => {
            validatePath(path);
            const beforeHash = before === null ? null : sha256Hex(before);
            const implicit = await this.implicitReconcile(path, beforeHash);
            const afterHash = sha256Hex(after);
            const operation: FileOperation = beforeHash === null
                ? {type: "file.create", path, afterHash}
                : {type: "file.edit", path, beforeHash, afterHash};
            const snapshots = before === null ? [after] : [before, after];
            const inserted = await this.appendEntries([...implicit, this.newEntry(actor, operation)], snapshots);
            return inserted[inserted.length - 1]!;
        });
    }

    /**
     * 观察型记账:宿主观察到一次写入但**没有写前内容**(watcher / 事件门等
     * 「事后观察」宿主)。before 由模块从账面末态自动推断——末态 hash 取
     * `nameEndState`,快照字节必然存在(prune 保护每文件末条不删),因此
     * before 无需宿主提供也不会产生对账噪声;链精确是构造性的。
     *
     * - 账面末态 == 传入内容 → 返回 null(吸收宿主观察回声,不重复记账);
     * - 账面无记录 / 已删除 / 改名走 → 记 create;
     * - 账面存在且内容不同 → 记 edit(beforeHash = 账面末态 hash)。
     */
    async registerObservedWrite(actor: OperationActor, path: string, after: Uint8Array): Promise<OperationLogEntry | null> {
        return this.locked(async () => {
            validatePath(path);
            const afterHash = sha256Hex(after);
            const end = await nameEndState(this.client, path);
            if (end.kind === "exists" && end.hash === afterHash) {
                return null;
            }
            const operation: FileOperation = end.kind === "exists"
                ? {type: "file.edit", path, beforeHash: end.hash, afterHash}
                : {type: "file.create", path, afterHash};
            const inserted = await this.appendEntries([this.newEntry(actor, operation)], [after]);
            return inserted[inserted.length - 1]!;
        });
    }

    /** 宿主已自行删盘,只补记账。before = 删除前内容(快照它,删除才可找回)。 */
    async registerDelete(actor: OperationActor, path: string, before: Uint8Array): Promise<OperationLogEntry> {
        return this.locked(async () => {
            validatePath(path);
            const beforeHash = sha256Hex(before);
            const implicit = await this.implicitReconcile(path, beforeHash);
            const operation: FileOperation = {type: "file.delete", path, beforeHash};
            const inserted = await this.appendEntries([...implicit, this.newEntry(actor, operation)], [before]);
            return inserted[inserted.length - 1]!;
        });
    }

    /** 宿主已自行改名,只补记账(从磁盘 toPath 读内容算 contentHash)。 */
    async registerRename(actor: OperationActor, fromPath: string, toPath: string): Promise<OperationLogEntry> {
        return this.locked(async () => {
            validatePath(fromPath);
            validatePath(toPath);
            const bytes = await this.readDisk(toPath);
            if (bytes === null) {
                throw new HistoryError(`目标文件不存在,无法登记改名: ${toPath}`);
            }
            const contentHash = sha256Hex(bytes);
            const implicit = await this.implicitReconcile(fromPath, contentHash);
            const operation: FileOperation = {type: "file.rename", fromPath, toPath, contentHash};
            const inserted = await this.appendEntries([...implicit, this.newEntry(actor, operation)], [bytes]);
            return inserted[inserted.length - 1]!;
        });
    }

    // ── 宿主提交时记账 ────────────────────────────────────────

    /**
     * 宿主在自己的提交里已经拿到改前与改后(哈希,以及上限内的内容),交来记一条。模块不读盘。
     *
     * 账上从没出现过这个路径时只记这一条:改前内容作这个文件的基准,不补一条假的“外部新建”(否则以后的收件箱会把基准
     * 算成“不存在”,还原就成了删除)。账上有末态、与这次的改前不一致时(中间有不经宿主的改动),先补一条外部条目。
     */
    async record(input: RecordInput): Promise<OperationLogEntry> {
        return this.locked(async () => {
            const {actor, path, before, after} = input;
            validatePath(path);
            const end = await nameEndState(this.client, path);
            const implicit = end.kind === "never" ? [] : await this.implicitReconcile(path, before?.hash ?? null);
            let operation: FileOperation;
            if (after === null) {
                if (before === null) throw new HistoryError(`删除要有改前内容: ${path}`);
                operation = {type: "file.delete", path, beforeHash: before.hash};
            } else {
                operation = before === null ? {type: "file.create", path, afterHash: after.hash} : {type: "file.edit", path, beforeHash: before.hash, afterHash: after.hash};
            }
            const entry: NewEntry = input.group === undefined ? this.newEntry(actor, operation) : {...this.newEntry(actor, operation), group: input.group};
            const snapshots = [before, after].filter((side): side is RecordContent => side !== null);
            const inserted = await this.appendEntries([...implicit, entry], snapshots);
            return inserted[inserted.length - 1]!;
        });
    }

    /**
     * 登记一组撤回撤掉了哪些条目。宿主在这组撤回的提交都结束之后调用,只登记真的撤掉了的(写成、删成或本来就是撤回后
     * 样子的文件上的条目):没写成的文件上的条目仍算没撤回。
     */
    async linkRevert(revertGroupId: string, entryIds: ReadonlyArray<number>): Promise<void> {
        if (entryIds.length === 0) return;
        await this.locked(async () => {
            const tx = await this.client.transaction("write");
            try {
                for (const id of entryIds) {
                    await tx.execute({sql: "INSERT OR IGNORE INTO revert_link (revert_group_id, reverted_entry_id) VALUES (?, ?)", args: [revertGroupId, id]});
                }
                await tx.commit();
            } finally {
                tx.close();
            }
        });
    }

    /**
     * 按分组或按会话(可再按工具调用)取条目,每条带“已撤回”。已撤回:有一组撤回撤掉了它,而那组撤回本身没有被撤回
     * (它的条目不是全都已撤回);撤回组没有条目(撤的文件本来就是撤回后的样子)时不会被撤回。
     */
    async changes(selector: ChangeSelector): Promise<ChangeEntry[]> {
        return this.readTx(async (db) => {
            const rows = "groupIds" in selector
                ? await selectIn(db, "SELECT * FROM operation_log WHERE group_id IN", selector.groupIds, [])
                : selector.entryIds === undefined
                    ? (await db.execute({sql: "SELECT * FROM operation_log WHERE actor_session_id = ? ORDER BY id ASC", args: [selector.sessionId]})).rows
                    : await selectIn(db, "SELECT * FROM operation_log WHERE actor_session_id = ? AND actor_entry_id IN", selector.entryIds, [selector.sessionId]);
            const entries = rows.map(mapRow).sort((a, b) => a.id - b.id);
            const reverted = await revertedState(db);
            return entries.map((entry) => ({...entry, reverted: reverted(entry.id)}));
        });
    }

    /** 按 id 取条目(带“已撤回”),不存在的 id 不出现在结果里。 */
    async entriesById(ids: ReadonlyArray<number>): Promise<ChangeEntry[]> {
        return this.readTx(async (db) => {
            const entries = await loadEntriesByIds(db, [...ids]);
            const reverted = await revertedState(db);
            return entries.map((entry) => ({...entry, reverted: reverted(entry.id)}));
        });
    }

    /**
     * 算撤回(纯计算,不写盘不写账):`entries` 是要撤回的条目(宿主先滤掉已撤回的),`current` 给每个涉及的路径现在的
     * 内容(null = 不存在)。逐文件的规则见 revert-plan.ts。
     */
    async planRevert(entries: ReadonlyArray<OperationLogEntry>, current: ReadonlyMap<string, Uint8Array | null>): Promise<RevertStep[]> {
        const steps: RevertStep[] = [];
        for (const [path, onPath] of entriesByPath(entries)) {
            if (!current.has(path)) throw new HistoryError(`没有给出现在的内容: ${path}`);
            const contiguous = await this.readLocked(async () => {
                const ids = onPath.map((entry) => entry.id);
                const between = await this.reader.execute({sql: "SELECT id FROM operation_log WHERE path = ? AND id > ? AND id < ?", args: [path, ids[0]!, ids[ids.length - 1]!]});
                const selected = new Set(ids);
                return between.rows.every((row) => selected.has(Number(row["id"])));
            });
            steps.push(await planFileRevert(path, onPath, current.get(path)!, contiguous, (hash) => this.snapshotBody(hash)));
        }
        return steps;
    }

    // ── 还原面 ────────────────────────────────────────────────

    /**
     * 收件箱还原(R7):把 path 还原到该用户的「已接受基线」,落盘 + 记 file.revert +
     * 接受位点推进到 revert 条目。基线 = 位点后第一条条目的 before 态(链连续性保证
     * 它恒等于「位点条目的 after 态」,且不受位点条目本身被稀疏化影响)。
     */
    async revert(userId: string, path: string): Promise<OperationLogEntry> {
        return this.locked(async () => {
            validatePath(path);
            const plan = await this.loadRevertPlan(userId, path);
            return this.applyRevertPlan(userId, path, plan);
        });
    }

    /** 仅当该文件仍是客户端看到的 revision 时还原；校验与落盘位于同一个 History 写锁。 */
    async revertAtRevision(userId: string, path: string, expectedRevision: number): Promise<OperationLogEntry> {
        return this.locked(async () => {
            validatePath(path);
            const plan = await this.loadRevertPlan(userId, path, true);
            const currentRevision = plan.span[plan.span.length - 1]!.id;
            if (currentRevision !== expectedRevision) {
                throw new HistoryInboxMutationError("stale", `收件箱 revision 已变化: expected=${expectedRevision}, current=${currentRevision}`);
            }
            const current = await this.readDisk(path);
            const currentHash = current === null ? null : sha256Hex(current);
            const expectedHash = afterStateHash(plan.span[plan.span.length - 1]!.operation);
            if (currentHash !== expectedHash) {
                throw new HistoryInboxMutationError("stale", `文件内容已在收件箱 revision ${expectedRevision} 后变化: ${path}`);
            }
            return this.applyRevertPlan(userId, path, plan, {bytes: current, hash: currentHash});
        });
    }

    /** 恢复任意历史版本(R8,含删除找回):内容源 = source 条目的 after 态(delete 条目取 before 态)。 */
    async restore(actor: OperationActor, path: string, sourceEntryId: number): Promise<OperationLogEntry> {
        return this.locked(async () => {
            validatePath(path);
            const source = await loadEntryById(this.client, sourceEntryId);
            if (source === null) {
                throw new HistoryError(`来源条目不存在: ${sourceEntryId}`);
            }
            const contentHash = afterStateHash(source.operation) ?? beforeStateHash(source.operation);
            if (contentHash === null) {
                throw new HistoryError(`来源条目没有可恢复的内容: ${sourceEntryId}`);
            }
            const body = await this.snapshotBody(contentHash);
            if (body === null) {
                throw new HistoryError(`快照 body 不可用(超限 / 二进制 / 已被保留策略清理),无法恢复: ${sourceEntryId}`);
            }

            const current = await this.readDisk(path);
            const currentHash = current === null ? null : sha256Hex(current);
            const implicit = await this.implicitReconcile(path, currentHash);

            await this.writeDisk(path, body);
            const operation: FileOperation = {type: "file.restore", path, beforeHash: currentHash, afterHash: contentHash, sourceEntryId};
            const snapshots = current === null ? [] : [current];
            const inserted = await this.appendEntries([...implicit, this.newEntry(actor, operation)], snapshots);
            return inserted[inserted.length - 1]!;
        });
    }

    // ── 对账面 ────────────────────────────────────────────────

    /**
     * 对账(R9):current 为 null 表示文件当前不存在。与账面末态一致 → no-op 返回 null
     * (宿主 watcher 对模块自身落盘的回声在此被吸收);不一致 → 补一条 external 条目并返回。
     */
    async reconcile(path: string, current: Uint8Array | null): Promise<OperationLogEntry | null> {
        return this.locked(async () => {
            validatePath(path);
            const currentHash = current === null ? null : sha256Hex(current);
            const implicit = await this.implicitReconcile(path, currentHash);
            if (implicit.length === 0) {
                return null;
            }
            const snapshots = current === null ? [] : [current];
            const inserted = await this.appendEntries(implicit, snapshots);
            return inserted[inserted.length - 1]!;
        });
    }

    // ── 查询面 ────────────────────────────────────────────────

    /** 按 id 读单条日志。 */
    async entry(id: number): Promise<OperationLogEntry | null> {
        return this.readLocked(() => loadEntryById(this.reader, id));
    }

    /**
     * 单文件时间线(升序)。followRenames = true 时追踪「当前叫 path 的这个文件」跨改名的历史;
     * false(默认)只列该名字下的条目。limit 取最近的 N 条。
     * 稀疏化后相邻条目间 diff 跨度会变大,渲染方不得假设「上一条 after == 下一条 before」。
     */
    async timeline(path: string, options?: {followRenames?: boolean; limit?: number}): Promise<TimelineEntry[]> {
        validatePath(path);
        return this.readTx(async (db) => {
            let raw = await collectTimeline(db, path, options?.followRenames ?? false);
            if (options?.limit !== undefined && raw.length > options.limit) {
                raw = raw.slice(raw.length - options.limit);
            }
            const hashes: string[] = [];
            for (const item of raw) {
                const before = beforeStateHash(item.entry.operation);
                const after = afterStateHash(item.entry.operation);
                if (before !== null) hashes.push(before);
                if (after !== null) hashes.push(after);
            }
            const available = await availableBodies(db, hashes);
            return raw.map((item) => {
                const before = beforeStateHash(item.entry.operation);
                const after = afterStateHash(item.entry.operation);
                return {
                    entry: item.entry,
                    pathAtThatTime: item.pathAtThatTime,
                    bodyAvailable: {
                        before: before !== null && available.has(before),
                        after: after !== null && available.has(after),
                    },
                };
            });
        });
    }

    /** 快照内容;null = body 未保留(超限 / 二进制 / 已 GC)或 hash 不存在。 */
    async snapshotBody(hash: string): Promise<Uint8Array | null> {
        return this.readLocked(async () => {
            const result = await this.reader.execute({sql: "SELECT body, encoding FROM file_snapshot WHERE hash = ?", args: [hash]});
            const row = result.rows[0];
            if (row === undefined) {
                return null;
            }
            return this.decodedBody(row);
        });
    }

    /** 文本 diff 便利方法(R13):hash 为 null 的一侧按空文本处理;body 缺失 / 二进制返回不可用标记。 */
    async textDiff(beforeHash: string | null, afterHash: string | null): Promise<TextDiffResult> {
        return this.readTx(async (db) => {
            const before = await this.diffSide(db, beforeHash, "before-missing");
            if ("reason" in before) {
                return {available: false, reason: before.reason};
            }
            const after = await this.diffSide(db, afterHash, "after-missing");
            if ("reason" in after) {
                return {available: false, reason: after.reason};
            }
            const decoder = new TextDecoder();
            const beforeText = decoder.decode(before.bytes);
            const afterText = decoder.decode(after.bytes);
            return {available: true, changes: diffLines(beforeText, afterText), beforeText, afterText};
        });
    }

    /**
     * diff 单侧取内容。hash 为 null = 该侧无内容(按空文本)。body 缺失(超限 / 已 GC)按该侧 missing 报告;
     * 存了但像二进制(前 8000 字节含 NUL)报 binary。
     */
    private async diffSide(
        db: Sql,
        hash: string | null,
        missing: "before-missing" | "after-missing",
    ): Promise<{bytes: Uint8Array} | {reason: "before-missing" | "after-missing" | "binary"}> {
        if (hash === null) {
            return {bytes: new Uint8Array()};
        }
        const result = await db.execute({sql: "SELECT body, encoding FROM file_snapshot WHERE hash = ?", args: [hash]});
        const row = result.rows[0];
        if (row === undefined) {
            return {reason: missing};
        }
        const bytes = this.decodedBody(row);
        if (bytes === null) {
            return {reason: missing};
        }
        if (looksBinary(bytes)) {
            return {reason: "binary"};
        }
        return {bytes};
    }

    /** 在指定数据库快照中构建一个用户的完整收件箱。 */
    private async loadInbox(db: Sql, userId: string): Promise<InboxGroup[]> {
        const renames = await loadRenames(db);
        const acceptance = await this.loadAcceptance(db, userId);
        // SQL 预过滤:按条目路径名下的位点裁掉已接受部分,扫描量随审查进度收敛。
        // 位点随 rename 迁移的精确语义在下方 JS 重算——预过滤只会多包含,不会漏。
        const entryResult = await db.execute({
            sql: `SELECT ol.* FROM operation_log ol
                  LEFT JOIN file_acceptance fa ON fa.user_id = ? AND fa.path = ol.path
                  WHERE ol.id > COALESCE(fa.accepted_entry_id, 0)
                  ORDER BY ol.id ASC`,
            args: [userId],
        });
        const groups = groupByCurrentName(entryResult.rows.map(mapRow), renames);
        const result: InboxGroup[] = [];
        for (const [name, groupEntries] of groups) {
            const position = acceptancePositionFor(name, renames, acceptance);
            const span = groupEntries.filter((entry) => entry.id > position);
            if (span.length === 0 || !span.some((entry) => entry.actor.kind === "agent" || entry.actor.kind === "system")) {
                continue;
            }
            result.push({
                path: name,
                baseHash: beforeStateHash(span[0]!.operation),
                endHash: afterStateHash(span[span.length - 1]!.operation),
                entries: span,
            });
        }
        return result.sort((left, right) => left.path.localeCompare(right.path));
    }

    /** 读取还原所需的待审段和基线快照；条件式调用把目标消失映射为稳定错误码。 */
    private async loadRevertPlan(userId: string, path: string, conditional = false): Promise<RevertPlan> {
        const renames = await loadRenames(this.client);
        const group = await loadGroupEntries(this.client, path, renames);
        if (group.length === 0) {
            if (conditional) {
                throw new HistoryInboxMutationError("missing", `待审文件不存在或已被接受: ${path}`);
            }
            throw new HistoryError(`没有该文件的日志记录: ${path}`);
        }
        const acceptance = await this.loadAcceptance(this.client, userId);
        const position = acceptancePositionFor(path, renames, acceptance);
        const span = group.filter((entry) => entry.id > position);
        if (span.length === 0 || !span.some((entry) => entry.actor.kind === "agent" || entry.actor.kind === "system")) {
            if (conditional) {
                throw new HistoryInboxMutationError("missing", `待审文件不存在或已被接受: ${path}`);
            }
            throw new HistoryError(`该文件没有待还原的收件箱变更: ${path}`);
        }

        const baselineHash = beforeStateHash(span[0]!.operation);
        let baselineBytes: Uint8Array | null = null;
        if (baselineHash !== null) {
            baselineBytes = await this.snapshotBody(baselineHash);
            if (baselineBytes === null) {
                throw new HistoryError(`基线快照不可用(超限 / 二进制 / 已被保留策略清理),无法还原: ${path}`);
            }
        }
        return {span, baselineHash, baselineBytes};
    }

    /** 按已在写锁内确认的计划落盘、记 revert 条目并原子推进接受位点。 */
    private async applyRevertPlan(
        userId: string,
        path: string,
        plan: RevertPlan,
        knownCurrent?: {bytes: Uint8Array | null; hash: string | null},
    ): Promise<OperationLogEntry> {
        const current = knownCurrent === undefined ? await this.readDisk(path) : knownCurrent.bytes;
        const currentHash = knownCurrent === undefined
            ? (current === null ? null : sha256Hex(current))
            : knownCurrent.hash;
        if (currentHash === null && plan.baselineHash === null) {
            throw new HistoryError(`文件当前不存在且基线也是「不存在」,无事可还原: ${path}`);
        }
        const implicit = await this.implicitReconcile(path, currentHash);

        if (plan.baselineBytes === null) {
            if (current !== null) {
                await fs.rm(this.absolute(path));
            }
        } else {
            await this.writeDisk(path, plan.baselineBytes);
        }

        const operation: FileOperation = {
            type: "file.revert",
            path,
            beforeHash: currentHash,
            afterHash: plan.baselineHash,
            revertedEntryIds: plan.span.map((entry) => entry.id),
        };
        const snapshots = current === null ? [] : [current];
        const inserted = await this.appendEntries([...implicit, this.newEntry({kind: "user", userId}, operation)], snapshots, async (tx, entries) => {
            const revertEntry = entries[entries.length - 1]!;
            await this.upsertAcceptance(tx, userId, path, revertEntry.id);
        });
        return inserted[inserted.length - 1]!;
    }

    /** 在一个 SQLite write transaction 中推进一组收件箱接受位点。 */
    private async writeAcceptances(userId: string, groups: InboxGroup[]): Promise<void> {
        const tx = await this.client.transaction("write");
        try {
            for (const group of groups) {
                const revision = group.entries[group.entries.length - 1]!.id;
                await this.upsertAcceptance(tx, userId, group.path, revision);
            }
            await tx.commit();
        } finally {
            tx.close();
        }
    }

    /** 当前处于已删除状态的文件列表(renamed-away 不算删除——文件活在新名下)。 */
    async deletedFiles(): Promise<DeletedFileInfo[]> {
        return this.readTx(async (db) => {
            const lastIds = await lastEntryIdPerName(db);
            const lastEntries = new Map(
                (await loadEntriesByIds(db, [...lastIds.values()])).map((entry) => [entry.id, entry]),
            );
            const deleted: Array<{path: string; deletedAt: string; lastEntryId: number; recoveryHash: string}> = [];
            for (const [name, lastId] of lastIds) {
                const entry = lastEntries.get(lastId);
                if (entry === undefined) {
                    continue;
                }
                const state = classifyEndState(entry, name);
                if (state.kind === "deleted") {
                    deleted.push({path: name, deletedAt: entry.occurredAt, lastEntryId: entry.id, recoveryHash: state.recoveryHash});
                }
            }
            const available = await availableBodies(db, deleted.map((d) => d.recoveryHash));
            return deleted
                .map((d) => ({path: d.path, deletedAt: d.deletedAt, lastEntryId: d.lastEntryId, recoverable: available.has(d.recoveryHash)}))
                .sort((a, b) => a.path.localeCompare(b.path));
        });
    }

    /** 账面视角当前存在的文件列表(名字末态 = exists,hash 为账面末态内容)。宿主 open 后批量对账扫描等场景用。 */
    async liveFiles(): Promise<Array<{path: string; hash: string; lastEntryId: number}>> {
        return this.readTx(async (db) => {
            const lastIds = await lastEntryIdPerName(db);
            const lastEntries = new Map(
                (await loadEntriesByIds(db, [...lastIds.values()])).map((entry) => [entry.id, entry]),
            );
            const live: Array<{path: string; hash: string; lastEntryId: number}> = [];
            for (const [name, lastId] of lastIds) {
                const entry = lastEntries.get(lastId);
                if (entry === undefined) {
                    continue;
                }
                const state = classifyEndState(entry, name);
                if (state.kind === "exists") {
                    live.push({path: name, hash: state.hash, lastEntryId: entry.id});
                }
            }
            return live.sort((a, b) => a.path.localeCompare(b.path));
        });
    }

    /** 用户收件箱(R5):有未接受 agent/system 条目的文件分组。 */
    async inbox(userId: string): Promise<InboxGroup[]> {
        return this.readTx((db) => this.loadInbox(db, userId));
    }

    /** 接受(R5):把该用户在此文件上的位点推进到当前最新条目。path 必须是现名(收件箱展示名)。 */
    async accept(userId: string, path: string): Promise<void> {
        return this.locked(async () => {
            validatePath(path);
            const renames = await loadRenames(this.client);
            const group = await loadGroupEntries(this.client, path, renames);
            if (group.length === 0) {
                throw new HistoryError(`没有该文件的日志记录: ${path}`);
            }
            const maxId = group[group.length - 1]!.id;
            const tx = await this.client.transaction("write");
            try {
                await this.upsertAcceptance(tx, userId, path, maxId);
                await tx.commit();
            } finally {
                tx.close();
            }
        });
    }

    /** 仅当该文件仍是客户端看到的 revision 时推进接受位点。 */
    async acceptAtRevision(userId: string, path: string, expectedRevision: number): Promise<void> {
        return this.locked(async () => {
            validatePath(path);
            const group = (await this.loadInbox(this.client, userId)).find((item) => item.path === path);
            if (!group) {
                throw new HistoryInboxMutationError("missing", `待审文件不存在或已被接受: ${path}`);
            }
            const currentRevision = group.entries[group.entries.length - 1]!.id;
            if (currentRevision !== expectedRevision) {
                throw new HistoryInboxMutationError("stale", `收件箱 revision 已变化: expected=${expectedRevision}, current=${currentRevision}`);
            }
            await this.writeAcceptances(userId, [group]);
        });
    }

    /** 仅当整个收件箱仍是客户端看到的 revision 时，在一个事务中接受全部分组。 */
    async acceptAllAtRevision(userId: string, expectedRevision: number): Promise<number> {
        return this.locked(async () => {
            const groups = await this.loadInbox(this.client, userId);
            const currentRevision = groups.reduce((revision, group) => (
                Math.max(revision, group.entries[group.entries.length - 1]?.id ?? 0)
            ), 0);
            if (currentRevision !== expectedRevision) {
                throw new HistoryInboxMutationError("stale", `收件箱 revision 已变化: expected=${expectedRevision}, current=${currentRevision}`);
            }
            await this.writeAcceptances(userId, groups);
            return groups.length;
        });
    }

    /** 会话未见变更(R6):id > 游标、且非本会话自己产生的条目,按现名分组。游标未初始化时抛错。 */
    async unseenChanges(sessionId: string): Promise<UnseenGroup[]> {
        return this.readTx(async (db) => {
            const cursorResult = await db.execute({
                sql: "SELECT last_seen_entry_id FROM session_cursor WHERE session_id = ?",
                args: [sessionId],
            });
            const cursorRow = cursorResult.rows[0];
            if (cursorRow === undefined) {
                throw new HistoryError(`会话游标未初始化,先调用 initCursor: ${sessionId}`);
            }
            const cursor = Number(cursorRow["last_seen_entry_id"]);
            const renames = await loadRenames(db); // 全量 rename(含本会话的)才能正确解析现名
            const entries = (await loadEntriesAfter(db, cursor))
                .filter((entry) => !(entry.actor.kind === "agent" && entry.actor.sessionId === sessionId));
            const groups = groupByCurrentName(entries, renames);
            const result: UnseenGroup[] = [];
            for (const [name, groupEntries] of groups) {
                const first = groupEntries[0]!;
                const last = groupEntries[groupEntries.length - 1]!;
                result.push({
                    path: name,
                    baseHash: beforeStateHash(first.operation),
                    endHash: afterStateHash(last.operation),
                    entries: groupEntries,
                    maxEntryId: last.id,
                });
            }
            return result.sort((a, b) => a.path.localeCompare(b.path));
        });
    }

    /** 推进游标(单调:只前进不后退)。宿主在提醒成功送达后调用。 */
    async advanceCursor(sessionId: string, entryId: number): Promise<void> {
        return this.locked(() => this.upsertCursor(sessionId, entryId));
    }

    /** 新会话游标初始化:置于当前最大 entry id(新会话不该被全部历史淹没)。 */
    async initCursor(sessionId: string): Promise<void> {
        return this.locked(async () => {
            const result = await this.client.execute("SELECT COALESCE(MAX(id), 0) AS max_id FROM operation_log");
            await this.upsertCursor(sessionId, Number(result.rows[0]!["max_id"]));
        });
    }

    // ── 维护面 ────────────────────────────────────────────────

    /** 执行保留策略(R12):窗口外稀疏化 + 保护规则 + 快照引用计数 GC。 */
    async prune(): Promise<PruneReport> {
        return this.locked(() => runPrune(this.client, this.config, this.clock()));
    }

    /**
     * 删除宿主明确判定为不再受管的路径历史，并在同一事务内清理 acceptance 与孤儿快照。
     * session cursor 保持原位；未来自增 entry id 仍会严格大于既有游标。
     */
    async purgePaths(shouldPurge: (path: string) => boolean): Promise<PathPurgeReport> {
        return this.locked(() => runPathPurge(this.client, shouldPurge));
    }

    /**
     * 释放全部句柄。close 之后必须能在 Windows 上直接删除库文件(T12 验收);先把预写日志并回主文件,关着的账本只剩
     * 一个文件,可以直接备份。
     */
    async close(): Promise<void> {
        if (this.closed) {
            return; // 幂等:宿主关停路径可能多处调用
        }
        this.closed = true;
        // 等在途操作排空(队列错误已被吞,await 不会抛)
        await this.queue;
        await this.readQueue;
        try {
            await this.client.execute("PRAGMA wal_checkpoint(TRUNCATE);");
        } catch {
            // checkpoint 失败不阻塞关闭
        }
        // bun:sqlite 的 close 立即释放文件句柄(Windows 上关闭后库文件即可删除)。
        this.reader.close();
        this.client.close();
    }

    // ── 内部 ──────────────────────────────────────────────────

    /** 写互斥(R11):写连接上的所有操作串行。 */
    private locked<T>(fn: () => Promise<T>): Promise<T> {
        const run = this.queue.then(fn, fn);
        this.queue = run.catch(() => undefined);
        return run;
    }

    /** 读互斥:读连接单连接,同连接不能并发开事务,查询之间串行(查询本身都很快)。 */
    private readLocked<T>(fn: () => Promise<T>): Promise<T> {
        const run = this.readQueue.then(fn, fn);
        this.readQueue = run.catch(() => undefined);
        return run;
    }

    /** 只读事务(读连接):多条 SELECT 拼装的视图在同一快照上执行,写连接中途提交不会撕裂归组。 */
    private readTx<T>(fn: (db: Sql) => Promise<T>): Promise<T> {
        return this.readLocked(async () => {
            const tx = await this.reader.transaction("read");
            try {
                return await fn(tx);
            } finally {
                tx.close();
            }
        });
    }

    /** 该用户的接受位点全量映射(path → accepted_entry_id)。 */
    private async loadAcceptance(db: Sql, userId: string): Promise<Map<string, number>> {
        const result = await db.execute({
            sql: "SELECT path, accepted_entry_id FROM file_acceptance WHERE user_id = ?",
            args: [userId],
        });
        const acceptance = new Map<string, number>();
        for (const row of result.rows) {
            acceptance.set(String(row["path"]), Number(row["accepted_entry_id"]));
        }
        return acceptance;
    }

    /** blob 值 → Uint8Array;NULL → null;其他类型 = 库被外部改坏,抛错。 */
    private bytesFromBlob(value: unknown, context: string): Uint8Array | null {
        if (value === null || value === undefined) {
            return null;
        }
        if (value instanceof ArrayBuffer) {
            return new Uint8Array(value);
        }
        if (value instanceof Uint8Array) {
            return value;
        }
        throw new HistoryError(`${context} 的 blob 类型异常: ${typeof value}`);
    }

    /** 游标 upsert(单调钳制:只前进不后退)。 */
    private async upsertCursor(sessionId: string, entryId: number): Promise<void> {
        await this.client.execute({
            sql: `INSERT INTO session_cursor (session_id, last_seen_entry_id, updated_at) VALUES (?, ?, ?)
                  ON CONFLICT(session_id) DO UPDATE SET
                      last_seen_entry_id = MAX(last_seen_entry_id, excluded.last_seen_entry_id),
                      updated_at = excluded.updated_at`,
            args: [sessionId, entryId, this.now()],
        });
    }

    private now(): string {
        return this.clock().toISOString();
    }

    private newEntry(actor: OperationActor, operation: FileOperation): NewEntry {
        return {occurredAt: this.now(), actor, operation};
    }

    private absolute(relPath: string): string {
        return this.resolvePath(relPath);
    }

    private async readDisk(relPath: string): Promise<Uint8Array | null> {
        try {
            const buffer = await fs.readFile(this.absolute(relPath));
            return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                return null;
            }
            throw error;
        }
    }

    private async writeDisk(relPath: string, bytes: Uint8Array): Promise<void> {
        const abs = this.absolute(relPath);
        await fs.mkdir(nodePath.dirname(abs), {recursive: true});
        await fs.writeFile(abs, bytes);
    }

    /**
     * 写路径内建对账:磁盘实际内容 hash(diskHash)与账面末态不一致时,生成一条
     * external 条目补账(返回单元素数组,一致返回空数组)。使 beforeHash 链恒精确。
     */
    private async implicitReconcile(path: string, diskHash: string | null): Promise<NewEntry[]> {
        const end: NameEndState = await nameEndState(this.client, path);
        const ledgerHash = end.kind === "exists" ? end.hash : null;
        if (ledgerHash === diskHash) {
            return [];
        }
        const actor: OperationActor = {kind: "external"};
        if (diskHash === null) {
            // ledgerHash 必非 null(两者不等)
            return [this.newEntry(actor, {type: "file.delete", path, beforeHash: ledgerHash!})];
        }
        if (ledgerHash === null) {
            return [this.newEntry(actor, {type: "file.create", path, afterHash: diskHash})];
        }
        return [this.newEntry(actor, {type: "file.edit", path, beforeHash: ledgerHash, afterHash: diskHash})];
    }

    private async upsertAcceptance(tx: Transaction, userId: string, path: string, entryId: number): Promise<void> {
        await tx.execute({
            sql: `INSERT INTO file_acceptance (user_id, path, accepted_entry_id, updated_at) VALUES (?, ?, ?, ?)
                  ON CONFLICT(user_id, path) DO UPDATE SET
                      accepted_entry_id = MAX(accepted_entry_id, excluded.accepted_entry_id),
                      updated_at = excluded.updated_at`,
            args: [userId, path, entryId, this.now()],
        });
    }

    /**
     * 快照 upsert:同 hash 幂等。上限内的内容(文本与二进制)zstd 压缩后存;超限只记 hash 行(body NULL)。`bytes` 为 null
     * 表示宿主只给了哈希(超过它自己的上限):只记 hash 行,大小未知记 -1。先记过只有 hash 的行、后来又拿到内容时补上 body。
     */
    private async putSnapshot(tx: Transaction, hash: string, bytes: Uint8Array | null): Promise<void> {
        const storable = bytes !== null && bytes.byteLength <= this.config.maxSnapshotBytes;
        const body = storable ? Bun.zstdCompressSync(bytes) : null;
        await tx.execute({
            sql: `INSERT INTO file_snapshot (hash, body, byte_size, created_at, encoding) VALUES (?, ?, ?, ?, ?)
                  ON CONFLICT(hash) DO UPDATE SET body = excluded.body, byte_size = excluded.byte_size, encoding = excluded.encoding
                  WHERE file_snapshot.body IS NULL AND excluded.body IS NOT NULL`,
            args: [hash, body, bytes === null ? -1 : bytes.byteLength, this.now(), body === null ? null : "zstd"],
        });
    }

    /** 快照行 → 内容:按 encoding 解压;body NULL 交回 null。 */
    private decodedBody(row: Row): Uint8Array | null {
        const body = this.bytesFromBlob(row["body"], "file_snapshot.body");
        if (body === null) return null;
        const encoding = row["encoding"];
        if (encoding === null || encoding === undefined) return body;
        if (encoding === "zstd") return new Uint8Array(Bun.zstdDecompressSync(body));
        throw new HistoryError(`file_snapshot.encoding 未知: ${String(encoding)}`);
    }

    /**
     * 快照 + 条目在同一事务内落库(R4:append-only,唯一写入口)。
     * also 回调在同事务内执行(如 revert 推进接受位点),保证账面原子。
     */
    private async appendEntries(
        newEntries: NewEntry[],
        snapshots: Array<Uint8Array | {hash: string; bytes: Uint8Array | null}>,
        also?: (tx: Transaction, inserted: OperationLogEntry[]) => Promise<void>,
    ): Promise<OperationLogEntry[]> {
        const tx = await this.client.transaction("write");
        try {
            for (const snapshot of snapshots) {
                if (snapshot instanceof Uint8Array) {
                    await this.putSnapshot(tx, sha256Hex(snapshot), snapshot);
                } else {
                    await this.putSnapshot(tx, snapshot.hash, snapshot.bytes);
                }
            }
            const inserted: OperationLogEntry[] = [];
            for (const entry of newEntries) {
                const cols = entryToColumns(entry);
                const result = await tx.execute({
                    sql: `INSERT INTO operation_log
                          (occurred_at, actor_kind, actor_user_id, actor_session_id, actor_source, op_type, path, from_path, before_hash, after_hash, reverted_entry_ids, source_entry_id,
                           actor_entry_id, actor_restore, group_id, group_title, group_note)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    args: [
                        cols.occurred_at, cols.actor_kind, cols.actor_user_id, cols.actor_session_id, cols.actor_source,
                        cols.op_type, cols.path, cols.from_path, cols.before_hash, cols.after_hash,
                        cols.reverted_entry_ids, cols.source_entry_id,
                        cols.actor_entry_id, cols.actor_restore, cols.group_id, cols.group_title, cols.group_note,
                    ],
                });
                if (result.lastInsertRowid === undefined) {
                    throw new HistoryError("INSERT 未返回 lastInsertRowid");
                }
                const base = {id: Number(result.lastInsertRowid), occurredAt: entry.occurredAt, actor: entry.actor, operation: entry.operation};
                inserted.push(entry.group === undefined ? base : {...base, group: entry.group});
            }
            if (also !== undefined) {
                await also(tx, inserted);
            }
            await tx.commit();
            return inserted;
        } finally {
            tx.close(); // 未 commit 时回滚;已 commit 后无害
        }
    }
}
