/**
 * 条目检索（只检索未删除来源的条目；删除来源只给来源立墓碑，条目还在库里）：FTS5（`unicode61`）把一整串连续汉字当成一个词，“良率”搜不到“液冷快接头良率爬坡”，
 * 所以在全文检索之外补一路按词的子串匹配，两路合并去重，全文命中排前。
 * 研究机器人的检索工具与个性化信息流共用这一份。
 */

import type {CosmosStorageService} from "cosmos/plugins/storage/shared/contracts";

export interface ItemSearchHit {
    readonly itemId: string;
    readonly title: string;
    readonly summary: string | null;
    readonly sourceName: string;
    readonly sourceKind: string;
    readonly publishedAt: number | null;
}

interface Row {
    id: string;
    title: string;
    summary: string | null;
    source_name: string;
    source_kind: string;
    published_at: number | null;
}

function escapeLike(term: string): string {
    return term.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

export function splitTerms(query: string): string[] {
    return [...new Set(query.replaceAll("\u0000", " ").split(/\s+/u).map((term) => term.trim()).filter((term) => term.length > 0).slice(0, 8))];
}

export function searchItems(storage: CosmosStorageService, query: string, limit: number): ItemSearchHit[] {
    const terms = splitTerms(query);
    if (terms.length === 0) return [];
    const byId = storage.db.query<Row, [string]>(
        `SELECT i.id, i.title, i.summary, s.name AS source_name, i.source_kind, i.published_at
         FROM items i JOIN sources s ON s.id = i.source_id WHERE i.id = ? AND s.deleted_at IS NULL`,
    );
    const ordered: ItemSearchHit[] = [];
    const seen = new Set<string>();
    const push = (row: Row | null): void => {
        if (row === null || seen.has(row.id)) return;
        seen.add(row.id);
        ordered.push({itemId: row.id, title: row.title, summary: row.summary, sourceName: row.source_name, sourceKind: row.source_kind, publishedAt: row.published_at});
    };

    for (const hit of storage.searchItemsFts(query, limit)) push(byId.get(hit.itemId));

    if (ordered.length < limit) {
        const score = terms.map(() => "(CASE WHEN (i.title LIKE ? ESCAPE '\\' OR i.summary LIKE ? ESCAPE '\\' OR i.content_text LIKE ? ESCAPE '\\') THEN 1 ELSE 0 END)").join(" + ");
        const params = terms.flatMap((term) => {
            const pattern = `%${escapeLike(term)}%`;
            return [pattern, pattern, pattern];
        });
        const rows = storage.db.query<Row, string[]>(
            `SELECT i.id, i.title, i.summary, s.name AS source_name, i.source_kind, i.published_at, (${score}) AS matched
             FROM items i JOIN sources s ON s.id = i.source_id
             WHERE matched > 0 AND s.deleted_at IS NULL
             ORDER BY matched DESC, COALESCE(i.published_at, i.captured_at) DESC LIMIT ${String(limit * 2)}`,
        ).all(...params);
        for (const row of rows) {
            if (ordered.length >= limit) break;
            push(row);
        }
    }
    return ordered.slice(0, limit);
}
