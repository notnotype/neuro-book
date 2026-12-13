/**
 * 公开目录的内存快照（`site.market` 输出 22 到 27、29）。哪些插件公开可见要看封禁命中哪些版本（`versionInBanRange`，semver），
 * SQL 做不了，所以可见性、代表版本与分类计数都在这里用 JS 算一遍，存成一份快照，以库的变化令牌作键：令牌没变就用上一份。
 * 目录里的每个公开对象都由 `project.ts` 从这里的条目生成；这里只放条目，不拼公开字段。
 */

import type {Database} from "bun:sqlite";

import {compareVersions, readCategories, readKeywords, versionInBanRange} from "@notnotype/nb-plugin-format/package";
import {MARKET_CATEGORIES} from "@notnotype/nb-site-market-contract/constants";

import {changeToken, dataVersion} from "../db-token";
import {FIRST_INCLUDED_AT_SQL} from "../first-included";

export interface CatalogEntry {
    readonly id: string;
    readonly publisher: string;
    /** 钉住的 `owner/repo`；进快照的插件一定有。 */
    readonly repositoryPath: string;
    readonly firstIncludedAt: number;
    /** 公开可见：可装版本里最晚的收录时刻；否则取已收录与已撤下版本里最晚的。 */
    readonly updatedAt: number;
    /** 公开可见（至少有一个可装版本）。 */
    readonly installable: boolean;
    /** 代表版本（`site.market` 术语一节）。 */
    readonly version: string;
    /** 代表版本存下的包说明。 */
    readonly info: Readonly<Record<string, unknown>>;
    /** 按当时的分类表再筛过。 */
    readonly categories: ReadonlyArray<string>;
    readonly keywords: ReadonlyArray<string>;
    /** 显示名（没有用 id）转小写，`name` 排序的键。 */
    readonly sortName: string;
}

export interface CatalogSnapshot {
    /** 公开可见的全部插件。 */
    readonly entries: ReadonlyMap<string, CatalogEntry>;
    /** 详情可读而不公开可见的插件（整个插件被封禁、版本全被撤下），只给详情用。 */
    readonly detailOnly: ReadonlyMap<string, CatalogEntry>;
    readonly byUpdated: ReadonlyArray<CatalogEntry>;
    readonly byFirstIncluded: ReadonlyArray<CatalogEntry>;
    readonly byName: ReadonlyArray<CatalogEntry>;
    /** 键是分类表里的全部 id，0 个的也有。 */
    readonly categoryCounts: ReadonlyMap<string, number>;
    readonly visibleByPublisher: ReadonlyMap<string, number>;
}

interface CandidateRow {
    readonly plugin_id: string;
    readonly version: string;
    readonly state: "included" | "withdrawn";
    readonly included_at: number | null;
    readonly publisher: string;
    readonly repo_path: string;
    readonly first_included_at: number | null;
}

/** 按码位比较：JS 的 `<` 比 UTF-16 单元，四字节字符会排到 `U+E000` 到 `U+FFFF` 前面，与 Spec 说的码位升序不一致。 */
export function compareCodePoints(left: string, right: string): number {
    const a = Array.from(left);
    const b = Array.from(right);
    const length = Math.min(a.length, b.length);
    for (let index = 0; index < length; index += 1) {
        const difference = a[index]!.codePointAt(0)! - b[index]!.codePointAt(0)!;
        if (difference !== 0) return difference;
    }
    return a.length - b.length;
}

const byId = (left: CatalogEntry, right: CatalogEntry): number => compareCodePoints(left.id, right.id);

export class CatalogCache {
    private snapshot: CatalogSnapshot | null = null;
    private token: string | null = null;
    /** 代表版本的包说明按 `id@version` 缓存：检查通过后 `info_json` 不会再改。每次重建只留这次用到的。 */
    private infos = new Map<string, Record<string, unknown>>();

    constructor(private readonly db: Database) {}

    /**
     * 事务外：令牌没变就交回上一份，变了就重建并存下。事务内：现建一份交回，不读也不存缓存。`total_changes()` 回滚后不回退，
     * 事务里写过再存下的快照会在回滚之后一直被当成有效的；不存就没有这个问题。
     */
    current(): CatalogSnapshot {
        if (this.db.inTransaction) return this.build(new Map());
        const token = changeToken(this.db, dataVersion(this.db));
        if (this.snapshot !== null && this.token === token) return this.snapshot;
        const next = new Map<string, Record<string, unknown>>();
        const built = this.build(next, this.infos);
        this.snapshot = built;
        this.token = token;
        this.infos = next;
        return built;
    }

    private build(keep: Map<string, Record<string, unknown>>, known: ReadonlyMap<string, Record<string, unknown>> = new Map()): CatalogSnapshot {
        const {db} = this;
        const rows = db
            .query<CandidateRow, []>(
                `SELECT v.plugin_id, v.version, v.state, v.included_at, p.publisher, p.repo_path, ${FIRST_INCLUDED_AT_SQL} AS first_included_at
                 FROM versions v JOIN plugins p ON p.id = v.plugin_id
                 WHERE v.state IN ('included', 'withdrawn') AND p.delisted = 0 AND p.verified = 1 AND p.repo_path IS NOT NULL`,
            )
            .all();
        const bans = new Map<string, string[]>();
        for (const ban of db.query<{plugin_id: string; versions: string}, []>(`SELECT plugin_id, versions FROM bans WHERE revoked_at IS NULL`).all()) {
            const list = bans.get(ban.plugin_id);
            if (list === undefined) bans.set(ban.plugin_id, [ban.versions]);
            else list.push(ban.versions);
        }
        const groups = new Map<string, CandidateRow[]>();
        for (const row of rows) {
            const group = groups.get(row.plugin_id);
            if (group === undefined) groups.set(row.plugin_id, [row]);
            else group.push(row);
        }

        const infoQuery = db.query<{info_json: string | null}, [string, string]>(`SELECT info_json FROM versions WHERE plugin_id = ? AND version = ?`);
        const infoOf = (id: string, version: string): Record<string, unknown> => {
            const key = `${id}@${version}`;
            let info = known.get(key) ?? keep.get(key);
            if (info === undefined) {
                const json = infoQuery.get(id, version)?.info_json ?? null;
                const parsed: unknown = json === null ? null : JSON.parse(json);
                info = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
            }
            keep.set(key, info);
            return info;
        };
        const highest = (list: readonly CandidateRow[]): CandidateRow => list.reduce((best, row) => (compareVersions(row.version, best.version) > 0 ? row : best));
        const latest = (list: readonly CandidateRow[]): number => list.reduce((best, row) => Math.max(best, row.included_at ?? 0), 0);

        const entries = new Map<string, CatalogEntry>();
        const detailOnly = new Map<string, CatalogEntry>();
        for (const [id, group] of groups) {
            const ranges = bans.get(id) ?? [];
            const included = group.filter((row) => row.state === "included");
            const installable = included.filter((row) => !ranges.some((range) => versionInBanRange(row.version, range)));
            const first = group[0]!;
            const visible = installable.length > 0;
            const representative = visible ? highest(installable) : included.length > 0 ? highest(included) : highest(group);
            const info = infoOf(id, representative.version);
            const displayName = typeof info.displayName === "string" ? info.displayName : null;
            const entry: CatalogEntry = {
                id,
                publisher: first.publisher,
                repositoryPath: first.repo_path,
                firstIncludedAt: first.first_included_at ?? latest(group),
                updatedAt: latest(visible ? installable : group),
                installable: visible,
                version: representative.version,
                info,
                categories: readCategories(info.categories).values,
                keywords: readKeywords(info.keywords).values,
                sortName: (displayName ?? id).toLowerCase(),
            };
            (visible ? entries : detailOnly).set(id, entry);
        }

        const all = [...entries.values()];
        const categoryCounts = new Map<string, number>(MARKET_CATEGORIES.map((category) => [category.id, 0]));
        const visibleByPublisher = new Map<string, number>();
        for (const entry of all) {
            for (const category of entry.categories) categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
            visibleByPublisher.set(entry.publisher, (visibleByPublisher.get(entry.publisher) ?? 0) + 1);
        }
        return {
            entries,
            detailOnly,
            byUpdated: [...all].sort((left, right) => right.updatedAt - left.updatedAt || byId(left, right)),
            byFirstIncluded: [...all].sort((left, right) => right.firstIncludedAt - left.firstIncludedAt || byId(left, right)),
            byName: [...all].sort((left, right) => compareCodePoints(left.sortName, right.sortName) || byId(left, right)),
            categoryCounts,
            visibleByPublisher,
        };
    }
}
