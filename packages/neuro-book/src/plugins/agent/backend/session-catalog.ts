/**
 * 会话索引的常驻快照与分页（docs/specs/agent/sessions.md 输出 34、35）。
 *
 * 日志存储的 `list` 每次读全部会话的索引文件；会话列表、资源管理器的分页与它的变化事件要反复取，所以后端留一份。写索引的路径只有
 * 日志存储的 `create`、`open`、`append`（`trackedStore` 包住它们），写过的会话记成过期，下一次取时只重读那一个。同一个状态根只有
 * 一个服务端进程写会话，没有别的来源。
 */

import type {LogStore, SessionIndexEntry, StorageResult} from "@notnotype/nb-harness/kernel/contracts";

/** 写过就通知；通知在写完之后，取到的是写完的索引。 */
export function trackedStore(store: LogStore, written: (sessionId: string) => void): LogStore {
    // 失败也通知：改名之后同步目录失败这类，日志与索引已经变了。
    const noting = async <T>(sessionId: string, work: Promise<T>): Promise<T> => {
        try {
            return await work;
        } finally {
            written(sessionId);
        }
    };
    return {
        ...store,
        create: (header, firstBatch, options) => noting(header.id, store.create(header, firstBatch, options)),
        open: (id) => noting(id, store.open(id)),
        append: (handle, batch) => noting(handle.header.id, store.append(handle, batch)),
    };
}

/** 列表上看得到的几项；它们都没变时不算变化（只有序号、花费在走的写入）。 */
const shown = (entry: SessionIndexEntry): string => JSON.stringify([entry.title, entry.description, entry.archived, entry.background, entry.lastActivityAt]);

export class SessionCatalog {
    readonly #entries = new Map<string, SessionIndexEntry>();
    readonly #stale = new Set<string>();
    readonly #listeners = new Set<(sessionId: string) => void>();
    #loaded = false;
    #revision = 0;
    /** 重读排成一队：两个同时来的取用，后一个要看到前一个正在读的那几个。 */
    #reading: Promise<unknown> = Promise.resolve();
    #sorted: readonly SessionIndexEntry[] | null = null;

    constructor(private readonly store: Pick<LogStore, "list" | "entry">) {}

    /** 启动扫描的结果；没给（扫描失败）时第一次取用再扫。 */
    load(entries: readonly SessionIndexEntry[]): void {
        for (const entry of entries) this.#entries.set(entry.id, entry);
        this.#loaded = true;
        this.#sorted = null;
    }

    written(sessionId: string): void {
        this.#stale.add(sessionId);
        for (const listener of [...this.#listeners]) listener(sessionId);
    }

    /** 有会话写过时调用；变没变用 `revision` 看。 */
    onWritten(listener: (sessionId: string) => void): () => void {
        this.#listeners.add(listener);
        return () => {
            this.#listeners.delete(listener);
        };
    }

    /** 全部会话，最近活动的在前、同一时刻按 id 倒序。 */
    async entries(): Promise<StorageResult<readonly SessionIndexEntry[]>> {
        const read = this.#reading.then(() => this.#refresh());
        this.#reading = read.catch(() => undefined);
        const refreshed = await read;
        if (!refreshed.ok) return refreshed;
        this.#sorted ??= [...this.#entries.values()].sort((a, b) => b.lastActivityAt - a.lastActivityAt || (a.id < b.id ? 1 : -1));
        return {ok: true, value: this.#sorted};
    }

    /** 列表上看得到的内容每变一次加一。 */
    async revision(): Promise<number> {
        await this.entries();
        return this.#revision;
    }

    async #refresh(): Promise<StorageResult<void>> {
        if (!this.#loaded) {
            const listed = await this.store.list();
            if (!listed.ok) return listed;
            this.load(listed.value);
            this.#revision += 1;
        }
        for (const id of [...this.#stale]) {
            // 先摘再读：读的途中又写了的会话回到过期集合里，下次再读。
            this.#stale.delete(id);
            const read = await this.store.entry(id);
            const before = this.#entries.get(id);
            if (read.ok) {
                this.#entries.set(id, read.value);
                this.#sorted = null;
                if (before === undefined || shown(before) !== shown(read.value)) this.#revision += 1;
            } else if (read.code === "session-not-found") {
                if (this.#entries.delete(id)) {
                    this.#sorted = null;
                    this.#revision += 1;
                }
            } else {
                // 这一次读不出来：留着旧的，下次再试。
                this.#stale.add(id);
            }
        }
        return {ok: true, value: undefined};
    }
}

/**
 * 有归属的会话与它们的后代（sessions.md 输出 25）：父链取自同一次读到的全部索引（`caller`），不看会话关系表，所以刚 fork 或刚派出、
 * 关系表还没登记的子会话也算得到。中间的祖先没有索引时，断开处以下的不算（已知限制）。
 */
export function ownedTrees(entries: readonly SessionIndexEntry[]): Set<string> {
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const known = new Map<string, boolean>();
    const owned = (id: string, seen: Set<string>): boolean => {
        const memo = known.get(id);
        if (memo !== undefined) return memo;
        const entry = byId.get(id);
        if (entry === undefined || seen.has(id)) return false;
        seen.add(id);
        const result = entry.owner !== undefined || (entry.caller?.kind === "session" && owned(entry.caller.id, seen));
        known.set(id, result);
        return result;
    };
    return new Set(entries.filter((entry) => owned(entry.id, new Set())).map((entry) => entry.id));
}

const parentOf = (entry: SessionIndexEntry): string | undefined => (entry.caller?.kind === "session" ? entry.caller.id : undefined);

/** 每个会话自己与它下面各级子会话里最近的活动时间：只在给的这批里找父会话。 */
function latestActivity(entries: readonly SessionIndexEntry[]): Map<string, number> {
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const latest = new Map(entries.map((entry) => [entry.id, entry.lastActivityAt]));
    for (const entry of entries) {
        const seen = new Set([entry.id]);
        for (let id = parentOf(entry); id !== undefined && byId.has(id) && !seen.has(id); id = parentOf(byId.get(id)!)) {
            seen.add(id);
            if (latest.get(id)! < entry.lastActivityAt) latest.set(id, entry.lastActivityAt);
        }
    }
    return latest;
}

/** 键集游标：上一批最后一条的排序键。对调用方不透明。 */
const encodeCursor = (at: number, id: string): string => Buffer.from(JSON.stringify([at, id])).toString("base64url");

function decodeCursor(cursor: string): {readonly at: number; readonly id: string} | null {
    try {
        const value: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
        if (!Array.isArray(value) || value.length !== 2) return null;
        const [at, id] = value as [unknown, unknown];
        return typeof at === "number" && Number.isFinite(at) && typeof id === "string" ? {at, id} : null;
    } catch {
        return null;
    }
}

export type PagedSession = {readonly entry: SessionIndexEntry; readonly updatedAt: number};

export type SessionPageQuery = {readonly project?: string; readonly query?: string; readonly cursor?: string; readonly limit: number};

/**
 * 一批顶层会话（输出 34）：范围与右栏的会话列表相同（不含归档、后台、有归属的树），子会话不单独列、它的活动算在祖先上；
 * 按这个时间倒序、同一时刻按 id 倒序。游标解不开时是 `invalid-cursor`。
 */
export function sessionPage(entries: readonly SessionIndexEntry[], query: SessionPageQuery): {readonly items: readonly PagedSession[]; readonly nextCursor: string | null; readonly total: number} | "invalid-cursor" {
    const after = query.cursor === undefined ? null : decodeCursor(query.cursor);
    if (query.cursor !== undefined && after === null) return "invalid-cursor";
    const owned = ownedTrees(entries);
    const visible = entries.filter((entry) => !entry.archived && !entry.background && !owned.has(entry.id) && (query.project === undefined || entry.project === query.project));
    const latest = latestActivity(visible);
    const needle = (query.query ?? "").trim().toLowerCase();
    const matched = visible
        .filter((entry) => parentOf(entry) === undefined && (needle === "" || `${entry.title ?? ""}\n${entry.description ?? ""}`.toLowerCase().includes(needle)))
        .map((entry): PagedSession => ({entry, updatedAt: latest.get(entry.id)!}))
        .sort((a, b) => b.updatedAt - a.updatedAt || (a.entry.id < b.entry.id ? 1 : -1));
    const rest = after === null ? matched : matched.filter((item) => item.updatedAt < after.at || (item.updatedAt === after.at && item.entry.id < after.id));
    const items = rest.slice(0, query.limit);
    const last = items.at(-1);
    return {items, nextCursor: rest.length > items.length && last !== undefined ? encodeCursor(last.updatedAt, last.entry.id) : null, total: matched.length};
}

/** 一棵会话树至多交回几个会话（输出 34）。 */
export const SESSION_TREE_MAX = 200;

/**
 * 一个会话所在的树（输出 34）：沿 `caller` 往上找到根，交回根与它各级可见的后代，根排第一，其余按 `updatedAt` 倒序。归档、后台、没有
 * 索引的父会话让链在那里断开，断开处以下的那一个当根。超过 `limit` 时先留根、请求的会话与两者之间的祖先，再按自己的最近活动补；
 * 补一个就连它缺的祖先一起补，放不下的跳过，所以交回的每一个都能从根走到。请求的会话没有索引时是空的。
 */
export function sessionTree(entries: readonly SessionIndexEntry[], id: string, limit: number = SESSION_TREE_MAX): readonly PagedSession[] {
    const asked = entries.find((entry) => entry.id === id);
    if (asked === undefined) return [];
    const visible = entries.filter((entry) => entry === asked || (!entry.archived && !entry.background));
    const byId = new Map(visible.map((entry) => [entry.id, entry]));
    /** 从 `entry` 往上到 `until` 认的会话为止（不含它），近的在前；断链或成环时走到头。 */
    const upTo = (entry: SessionIndexEntry, until: (id: string) => boolean): {readonly chain: readonly SessionIndexEntry[]; readonly reached: boolean} => {
        const chain = [entry];
        const seen = new Set([entry.id]);
        for (let parent = parentOf(entry); parent !== undefined && !seen.has(parent); parent = parentOf(chain.at(-1)!)) {
            if (until(parent)) return {chain, reached: true};
            const next = byId.get(parent);
            if (next === undefined) break;
            seen.add(parent);
            chain.push(next);
        }
        return {chain, reached: false};
    };
    const path = upTo(asked, () => false).chain;
    const root = path.at(-1)!;
    const kept = new Map(path.map((entry) => [entry.id, entry]));
    for (const entry of [...visible].sort((a, b) => b.lastActivityAt - a.lastActivityAt || (a.id < b.id ? 1 : -1))) {
        if (kept.size >= limit) break;
        if (kept.has(entry.id)) continue;
        const {chain, reached} = upTo(entry, (parent) => kept.has(parent));
        if (reached && kept.size + chain.length <= limit) for (const item of chain) kept.set(item.id, item);
    }
    const latest = latestActivity(visible);
    const rest = [...kept.values()].filter((entry) => entry !== root).map((entry): PagedSession => ({entry, updatedAt: latest.get(entry.id)!}));
    return [{entry: root, updatedAt: latest.get(root.id)!}, ...rest.sort((a, b) => b.updatedAt - a.updatedAt || (a.entry.id < b.entry.id ? 1 : -1))];
}

/** 按 id 取（输出 34）：不受分页范围限制，没有索引的略过。 */
export function sessionsById(entries: readonly SessionIndexEntry[], ids: readonly string[]): readonly PagedSession[] {
    const latest = latestActivity(entries.filter((entry) => !entry.archived && !entry.background));
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    return ids.flatMap((id) => {
        const entry = byId.get(id);
        return entry === undefined ? [] : [{entry, updatedAt: latest.get(id) ?? entry.lastActivityAt}];
    });
}
