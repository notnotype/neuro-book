/**
 * 管理区的三个列表（`site.market` 输出 34 到 37）：发布者、已下架的插件、副本有问题的版本。只读，不写审计。
 * 翻页基准是 `t<毫秒>`：第一页取现在，之后的页带着它回来，只算时刻不晚于基准的条目，翻页期间新进来的不挤进来；
 * 时刻为 NULL 的（这一版之前留下的记录）总算在内。与基准同一毫秒进来的也算在内。
 */

import type {Database} from "bun:sqlite";

import {compareVersions} from "@notnotype/nb-plugin-format/package";
import type {
    AdminListQuery,
    AdminPublisherListQuery,
    AdminPublisherListResponse,
    DelistedPluginItem,
    DelistedPluginListResponse,
    HostedProblemItem,
    HostedProblemListResponse,
} from "@notnotype/nb-site-market-contract";
import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";

import type {CatalogSnapshot} from "./catalog/snapshot";
import {MarketFailure} from "./errors";

const iso = (ms: number): string => new Date(ms).toISOString();
const isoOrNull = (ms: number | null): string | null => (ms === null ? null : iso(ms));

interface Paging {
    readonly page: number;
    readonly pageSize: number;
    readonly anchor: number;
    readonly offset: number;
}

/** 基准大于现在或写法不对回 `bad_request`：同审计列表“基准不大于当前最大 id”的规则，换成时刻。 */
function paging(query: AdminListQuery, now: number): Paging {
    let anchor = now;
    if (query.anchor !== undefined) {
        const parts = /^t(\d+)$/u.exec(query.anchor);
        anchor = parts === null ? Number.NaN : Number(parts[1]);
        if (!(anchor <= now)) throw new MarketFailure("bad_request", "invalid anchor");
    }
    const page = Number(query.page ?? 1);
    const pageSize = Number(query.pageSize ?? MARKET_LIMITS.adminPageSizeDefault);
    return {page, pageSize, anchor, offset: (page - 1) * pageSize};
}

const pageOf = <Item>(items: Item[], total: number, paged: Paging) => ({items, total, page: paged.page, pageSize: paged.pageSize, anchor: `t${String(paged.anchor)}`});

interface PublisherRow {
    readonly name: string;
    readonly state: "active" | "frozen";
    readonly frozen_reason: string | null;
    readonly created_at: number;
    readonly owner_user_id: number;
    readonly username: string | null;
    readonly plugins: number;
}

export function listPublishers(db: Database, snapshot: CatalogSnapshot, query: AdminPublisherListQuery, now: number): AdminPublisherListResponse {
    const paged = paging(query, now);
    // 发布者名都是小写 ASCII，所以 `q` 先转小写再子串匹配，不分大小写。
    const q = query.q?.trim().toLowerCase() ?? "";
    if (Array.from(q).length > MARKET_LIMITS.searchMax) throw new MarketFailure("bad_request", "q is too long");
    const where = `q.created_at <= ?${q === "" ? "" : " AND instr(q.name, ?) > 0"}`;
    const base: (string | number)[] = q === "" ? [paged.anchor] : [paged.anchor, q];
    const stateFilter = query.state === undefined ? "" : " AND q.state = ?";
    const stateArgs = query.state === undefined ? [] : [query.state];
    const total = db.query<{total: number}, (string | number)[]>(`SELECT COUNT(*) AS total FROM publishers q WHERE ${where}${stateFilter}`).get(...base, ...stateArgs)!.total;
    // 两个状态各有多少不看 `state` 筛选，让界面上的切换标签总有数。
    const counts = {active: 0, frozen: 0};
    for (const row of db.query<{state: "active" | "frozen"; count: number}, (string | number)[]>(`SELECT q.state, COUNT(*) AS count FROM publishers q WHERE ${where} GROUP BY q.state`).all(...base)) counts[row.state] = row.count;
    const rows = db
        .query<PublisherRow, (string | number)[]>(
            `SELECT q.name, q.state, q.frozen_reason, q.created_at, q.owner_user_id, a.username,
                    (SELECT COUNT(*) FROM plugins p WHERE p.publisher = q.name) AS plugins
             FROM publishers q LEFT JOIN accounts a ON a.user_id = q.owner_user_id
             WHERE ${where}${stateFilter} ORDER BY q.created_at DESC, q.name LIMIT ? OFFSET ?`,
        )
        .all(...base, ...stateArgs, paged.pageSize, paged.offset);
    const items = rows.map((row) => ({
        name: row.name,
        state: row.state,
        frozenReason: row.frozen_reason,
        // 占名必须先登录过，账号投影正常查得到；查不到时用户名给空串。
        owner: {userId: row.owner_user_id, username: row.username ?? ""},
        createdAt: iso(row.created_at),
        plugins: row.plugins,
        visiblePlugins: snapshot.visibleByPublisher.get(row.name) ?? 0,
    }));
    return {...pageOf(items, total, paged), counts};
}

interface DelistedRow {
    readonly id: string;
    readonly publisher: string;
    readonly repo_input: string;
    readonly repo_path: string | null;
    readonly delisted_at: number | null;
    readonly delisted_by_kind: "author" | "admin" | "cli" | "system" | null;
    readonly delisted_by_user: number | null;
    readonly delisted_reason: string | null;
    readonly included: number;
}

/**
 * 按 `delisted = 1` 筛，不按下架信息是否为 NULL 筛：回滚到旧程序期间恢复的插件不清那几列，残留的旧值不能让它留在列表里。
 */
export function listDelistedPlugins(db: Database, query: AdminListQuery, now: number): DelistedPluginListResponse {
    const paged = paging(query, now);
    const where = `p.delisted = 1 AND (p.delisted_at IS NULL OR p.delisted_at <= ?)`;
    const total = db.query<{total: number}, [number]>(`SELECT COUNT(*) AS total FROM plugins p WHERE ${where}`).get(paged.anchor)!.total;
    const rows = db
        .query<DelistedRow, [number, number, number]>(
            `SELECT p.id, p.publisher, p.repo_input, p.repo_path, p.delisted_at, p.delisted_by_kind, p.delisted_by_user, p.delisted_reason,
                    (SELECT COUNT(*) FROM versions v WHERE v.plugin_id = p.id AND v.state = 'included') AS included
             FROM plugins p WHERE ${where} ORDER BY p.delisted_at IS NULL, p.delisted_at DESC, p.id LIMIT ? OFFSET ?`,
        )
        .all(paged.anchor, paged.pageSize, paged.offset);
    const items: DelistedPluginItem[] = rows.map((row) => ({
        pluginId: row.id,
        publisher: row.publisher,
        repository: row.repo_path ?? row.repo_input,
        delistedAt: isoOrNull(row.delisted_at),
        delistedBy: row.delisted_by_kind === null ? null : {kind: row.delisted_by_kind, userId: row.delisted_by_user},
        reason: row.delisted_reason,
        includedVersions: row.included,
    }));
    return pageOf(items, total, paged);
}

interface ProblemRow {
    readonly plugin_id: string;
    readonly version: string;
    readonly state: HostedProblemItem["state"];
    readonly hosted_problem: HostedProblemItem["problem"];
    readonly hosted_problem_at: number | null;
    readonly sha256: string | null;
    readonly included_at: number | null;
}

/**
 * semver 交不给 SQL 的 `ORDER BY`，所以不在 SQL 里切页：取回全部满足条件的行、在 JS 里排好再切。只有带问题码的版本进来，
 * 量在百行以内。同一个插件的几个版本常在同一毫秒记下问题（补副本一次循环用同一个 `now`），先后只能靠 semver 这一级。
 * 切回 `external` 后问题码仍在，这类版本照样列出。
 */
export function listHostedProblems(db: Database, query: AdminListQuery, now: number): HostedProblemListResponse {
    const paged = paging(query, now);
    const rows = db
        .query<ProblemRow, [number]>(
            `SELECT v.plugin_id, v.version, v.state, v.hosted_problem, v.hosted_problem_at, v.sha256, v.included_at
             FROM versions v WHERE v.hosted_problem IS NOT NULL AND (v.hosted_problem_at IS NULL OR v.hosted_problem_at <= ?)`,
        )
        .all(paged.anchor)
        .sort((left, right) => {
            const leftAt = left.hosted_problem_at ?? Number.NEGATIVE_INFINITY;
            const rightAt = right.hosted_problem_at ?? Number.NEGATIVE_INFINITY;
            if (leftAt !== rightAt) return rightAt - leftAt;
            if (left.plugin_id !== right.plugin_id) return left.plugin_id < right.plugin_id ? -1 : 1;
            return compareVersions(right.version, left.version);
        });
    const items: HostedProblemItem[] = rows.slice(paged.offset, paged.offset + paged.pageSize).map((row) => ({
        pluginId: row.plugin_id,
        version: row.version,
        problem: row.hosted_problem,
        recordedAt: isoOrNull(row.hosted_problem_at),
        sha256: row.sha256 ?? "",
        includedAt: isoOrNull(row.included_at),
        state: row.state,
    }));
    return pageOf(items, rows.length, paged);
}
