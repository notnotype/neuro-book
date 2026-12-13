/**
 * 精选（`site.market` 输出 26、28）：管理员排的至多 4 个插件。精选表不引用 `plugins`：插件下架、撤下或被封禁后这一项留在表里、
 * 只是失效，恢复可见后自动重新出现。整张表一起替换，修订号放在 `market_meta`，用来挡住两个管理员同时编辑。
 */

import type {Database} from "bun:sqlite";

import {actorUserId, appendAudit} from "../audit";
import {MarketFailure} from "../errors";
import {readMeta, writeMeta} from "../meta";
import type {Operator} from "../moderation";
import type {CatalogFeaturedResponse, FeaturedAdminResponse, ReplaceFeaturedRequest} from "@notnotype/nb-site-market-contract";
import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";
import {catalogItem} from "./project";
import type {CatalogCache, CatalogSnapshot} from "./snapshot";

interface FeaturedRow {
    readonly plugin_id: string;
    readonly note: string | null;
    readonly created_at: number;
    readonly created_by: number;
}

const rows = (db: Database): FeaturedRow[] => db.query<FeaturedRow, []>(`SELECT plugin_id, note, created_at, created_by FROM featured ORDER BY position`).all();
const revisionOf = (db: Database): number => Number(readMeta(db, "featured_revision") ?? 0);

/** 不公开可见的项（含详情可读而不公开可见的）跳过，不补位。 */
export function publicFeatured(db: Database, snapshot: CatalogSnapshot): CatalogFeaturedResponse {
    const items = [];
    for (const row of rows(db)) {
        const entry = snapshot.entries.get(row.plugin_id);
        if (entry !== undefined) items.push({...catalogItem(entry), note: row.note});
    }
    return {items};
}

export function readFeatured(db: Database, snapshot: CatalogSnapshot): FeaturedAdminResponse {
    const names = db.query<{user_id: number; username: string}, []>(`SELECT user_id, username FROM accounts`).all();
    const username = new Map(names.map((account) => [account.user_id, account.username]));
    return {
        revision: revisionOf(db),
        items: rows(db).map((row) => {
            const entry = snapshot.entries.get(row.plugin_id);
            const displayName = entry === undefined ? null : entry.info.displayName;
            return {
                pluginId: row.plugin_id,
                note: row.note,
                createdAt: new Date(row.created_at).toISOString(),
                // 账号投影被清掉以后查不到用户名，给空串。
                createdBy: {userId: row.created_by, username: username.get(row.created_by) ?? ""},
                visible: entry !== undefined,
                displayName: typeof displayName === "string" ? displayName : null,
            };
        }),
    };
}

/** 编辑语：去首尾空白，空就是没有；至多 40 个码位，不含换行等控制字符（含 U+2028、U+2029 两个行分隔符，它们不属于 `Cc`）。 */
function normalizeNote(note: string | undefined): string | null {
    const value = note?.trim() ?? "";
    if (value === "") return null;
    if (Array.from(value).length > MARKET_LIMITS.featuredNoteMax || /[\p{Cc}\u2028\u2029]/u.test(value)) throw new MarketFailure("bad_request", "invalid note");
    return value;
}

/**
 * 整表替换，同一个 `.immediate()` 事务：库只有一条连接，“比对修订号再写”在进程内本身就是原子的；两个请求只可能在
 * 管理员复核的 `await` 那里交错，后到的那个进事务时看到修订号已加过一，回 `review_stale`。
 */
export function replaceFeatured(operator: Operator, cache: CatalogCache, input: ReplaceFeaturedRequest): FeaturedAdminResponse {
    const {db} = operator;
    return db.transaction((): FeaturedAdminResponse => {
        operator.confirm();
        if (revisionOf(db) !== input.revision) throw new MarketFailure("review_stale", "featured list changed, reload it");
        const ids = input.items.map((item) => item.pluginId);
        if (new Set(ids).size !== ids.length) throw new MarketFailure("bad_request", "duplicate plugin");
        const notes = input.items.map((item) => normalizeNote(item.note));
        const before = new Map(rows(db).map((row) => [row.plugin_id, row]));
        // 事务内的 `current()` 现建一份、不存缓存（回滚后缓存会对不上）。只检查新加的：留着已失效的项也能保存。
        const visible = ids.some((id) => !before.has(id)) ? cache.current().entries : null;
        for (const id of ids) {
            if (!before.has(id) && visible?.has(id) !== true) throw new MarketFailure("not_found", `plugin ${id} is not public`);
        }
        db.query(`DELETE FROM featured`).run();
        const insert = db.query(`INSERT INTO featured (position, plugin_id, note, created_at, created_by) VALUES (?, ?, ?, ?, ?)`);
        ids.forEach((id, position) => {
            const kept = before.get(id);
            // 留下的项沿用原来的创建时刻与创建者；新加的项记这次的时刻与管理员（审计账号在命令行没有，但精选只由管理员改）。
            insert.run(position, id, notes[position]!, kept?.created_at ?? operator.now, kept?.created_by ?? actorUserId(operator.actor) ?? 0);
        });
        writeMeta(db, "featured_revision", String(input.revision + 1));
        appendAudit(db, {actor: operator.actor, action: "replace_featured", object: ids.join(" ") || "-", reason: null, at: operator.now});
        return readFeatured(db, cache.current());
    }).immediate();
}
