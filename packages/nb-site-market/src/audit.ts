/**
 * 审计（`site.market` 输出 21）：管理员、应急命令行与市场自己做的处置。写入与它记录的改动在同一个事务里。
 */

import type {Database} from "bun:sqlite";

import type {AuditAction, AuditListQuery, AuditListResponse} from "@notnotype/nb-site-market-contract";

import {MarketFailure} from "./errors";

export type Actor = {readonly kind: "admin"; readonly userId: number} | {readonly kind: "cli"} | {readonly kind: "system"};

export const actorUserId = (actor: Actor): number | null => (actor.kind === "admin" ? actor.userId : null);

export function appendAudit(
    db: Database,
    entry: {readonly actor: Actor; readonly action: AuditAction; readonly object: string; readonly reason?: string | null; readonly at: number},
): void {
    db.query(`INSERT INTO audit (actor_kind, actor_user_id, action, object, reason, at) VALUES (?, ?, ?, ?, ?, ?)`).run(
        entry.actor.kind,
        actorUserId(entry.actor),
        entry.action,
        entry.object,
        entry.reason ?? null,
        entry.at,
    );
}

const DEFAULT_PAGE_SIZE = 20;

interface AuditRow {
    readonly id: number;
    readonly actor_kind: "admin" | "cli" | "system";
    readonly actor_user_id: number | null;
    readonly action: AuditAction;
    readonly object: string;
    readonly reason: string | null;
    readonly at: number;
}

/** 翻页同账号站的管理列表（`site.admin` 输出 9、10）：`anchor` 是第一页那一刻的最大 id，之后新增的不进这次翻页。 */
export function listAudit(db: Database, query: AuditListQuery): AuditListResponse {
    const maxId = db.query<{max: number}, []>(`SELECT COALESCE(MAX(id), 0) AS max FROM audit`).get()!.max;
    let anchorId = maxId;
    if (query.anchor !== undefined) {
        const parts = /^a(\d+)$/u.exec(query.anchor);
        anchorId = parts === null ? Number.NaN : Number(parts[1]);
        if (!(anchorId <= maxId)) throw new MarketFailure("bad_request", "invalid anchor");
    }
    const page = Number(query.page ?? 1);
    const pageSize = Number(query.pageSize ?? DEFAULT_PAGE_SIZE);
    const total = db.query<{total: number}, [number]>(`SELECT COUNT(*) AS total FROM audit WHERE id <= ?`).get(anchorId)!.total;
    const rows = db
        .query<AuditRow, [number, number, number]>(`SELECT * FROM audit WHERE id <= ? ORDER BY at DESC, id DESC LIMIT ? OFFSET ?`)
        .all(anchorId, pageSize, (page - 1) * pageSize);
    return {
        items: rows.map((row) => ({
            id: row.id,
            actor: {kind: row.actor_kind, userId: row.actor_user_id},
            action: row.action,
            object: row.object,
            reason: row.reason,
            at: new Date(row.at).toISOString(),
        })),
        total,
        page,
        pageSize,
        anchor: `a${String(anchorId)}`,
    };
}
