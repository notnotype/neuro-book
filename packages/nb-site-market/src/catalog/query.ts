/**
 * 公开目录的查询（`site.market` 输出 22 到 27）：在快照上筛选、排序、切页，详情页另查一次库取版本与封禁。
 * 参数由 `parseListQuery` 一处读懂：空白去掉、空串当作没给、写法不对回 `bad_request`。
 */

import type {Database} from "bun:sqlite";
import {Value} from "typebox/value";

import {compareVersions, normalizeKeyword, PLUGIN_CATEGORY_IDS, versionInBanRange} from "@notnotype/nb-plugin-format/package";
import {SEARCH_TIER, searchTier} from "@notnotype/nb-plugin-format/marketplace";
import {
    CatalogListQuery,
    type CatalogCategoriesResponse,
    type CatalogListResponse,
    type CatalogPluginDetail,
} from "@notnotype/nb-site-market-contract";
import {MARKET_CATEGORIES, MARKET_LIMITS, type CatalogSort} from "@notnotype/nb-site-market-contract/constants";

import {MarketFailure} from "../errors";
import {catalogItem, catalogVersion, type PublicBanRow, type PublicVersionRow} from "./project";
import type {CatalogEntry, CatalogSnapshot} from "./snapshot";

export interface ListParams {
    /** 已转小写；空串是没给。 */
    readonly q: string;
    readonly category: string | null;
    /** 已规范化。 */
    readonly tag: string | null;
    readonly sort: CatalogSort;
    readonly page: number;
    readonly pageSize: number;
}

const codePoints = (value: string): number => Array.from(value).length;
const trimmed = (value: string | undefined): string => value?.trim() ?? "";

export function parseListQuery(raw: Record<string, string>): ListParams {
    if (!Value.Check(CatalogListQuery, raw)) throw new MarketFailure("bad_request", "invalid query");
    const q = trimmed(raw.q);
    if (codePoints(q) > MARKET_LIMITS.searchMax) throw new MarketFailure("bad_request", "q is too long");
    const category = trimmed(raw.category);
    if (category !== "" && !(PLUGIN_CATEGORY_IDS as readonly string[]).includes(category)) throw new MarketFailure("bad_request", "unknown category");
    const rawTag = trimmed(raw.tag);
    const tag = rawTag === "" ? null : normalizeKeyword(rawTag);
    if (rawTag !== "" && tag === null) throw new MarketFailure("bad_request", "invalid tag");
    return {
        q: q.toLowerCase(),
        category: category === "" ? null : category,
        tag,
        sort: raw.sort === undefined ? (q === "" ? "updated" : "relevance") : (raw.sort as CatalogSort),
        page: raw.page === undefined ? 1 : Number(raw.page),
        pageSize: raw.pageSize === undefined ? MARKET_LIMITS.catalogPageSizeDefault : Number(raw.pageSize),
    };
}

/** `scope` 只列这个发布者名下的（按发布者列）。 */
export function listCatalog(snapshot: CatalogSnapshot, params: ListParams, scope?: {readonly publisher: string}): CatalogListResponse {
    const ordered = params.sort === "first-included" ? snapshot.byFirstIncluded : params.sort === "name" ? snapshot.byName : snapshot.byUpdated;
    const tiers = new Map<string, number>();
    const matches = (entry: CatalogEntry): boolean => {
        if (scope !== undefined && entry.publisher !== scope.publisher) return false;
        if (params.category !== null && !entry.categories.includes(params.category)) return false;
        if (params.tag !== null && !entry.keywords.includes(params.tag)) return false;
        if (params.q === "") return true;
        const info = entry.info;
        const tier = searchTier(
            {
                id: entry.id,
                displayName: typeof info.displayName === "string" ? info.displayName : null,
                keywords: entry.keywords,
                description: typeof info.description === "string" ? info.description : null,
            },
            params.q,
        );
        if (tier === null) return false;
        tiers.set(entry.id, tier);
        return true;
    };
    const found = ordered.filter(matches);
    // 有 `q` 时按档排，同档再按 id 升序（Spec 输出 23：各种排序里并列的再按 id）；没有 `q` 时 `relevance` 等同 `updated`，不进这一步。
    if (params.sort === "relevance" && params.q !== "") found.sort((left, right) => (tiers.get(left.id) ?? SEARCH_TIER.all) - (tiers.get(right.id) ?? SEARCH_TIER.all) || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
    const start = (params.page - 1) * params.pageSize;
    return {items: found.slice(start, start + params.pageSize).map(catalogItem), total: found.length, page: params.page, pageSize: params.pageSize};
}

export function categoryCounts(snapshot: CatalogSnapshot): CatalogCategoriesResponse {
    return {items: MARKET_CATEGORIES.map((category) => ({id: category.id, count: snapshot.categoryCounts.get(category.id) ?? 0}))};
}

/** 详情可读（`entries` 或 `detailOnly`）才给；否则 `not_found`。 */
export function catalogDetail(db: Database, snapshot: CatalogSnapshot, id: string): CatalogPluginDetail {
    const entry = snapshot.entries.get(id) ?? snapshot.detailOnly.get(id);
    if (entry === undefined) throw new MarketFailure("not_found", "plugin not found");
    // semver 在 SQL 里排不了：整批取回在 JS 里排，只对最高的 200 个解析 `info_json`。
    const rows = db
        .query<PublicVersionRow, [string]>(
            `SELECT version, state, info_json, sha256, size, included_at, checked_repo_path FROM versions WHERE plugin_id = ? AND state IN ('included', 'withdrawn')`,
        )
        .all(id)
        .sort((left, right) => compareVersions(right.version, left.version));
    // 显式列出公开的三列：表里有内部备注与创建者。
    const bans = db.query<PublicBanRow, [string]>(`SELECT versions, reason, at FROM bans WHERE plugin_id = ? AND revoked_at IS NULL`).all(id);
    const versions = rows.slice(0, MARKET_LIMITS.catalogDetailVersionsMax).map((row) => catalogVersion(row, bans.filter((ban) => versionInBanRange(row.version, ban.versions))));
    return {...catalogItem(entry), install: `official:${id}`, installable: entry.installable, versionsTotal: rows.length, versions};
}
