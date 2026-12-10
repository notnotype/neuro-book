/**
 * 管理员治理与只增审计日志路由（`site.novels` 输出 11、I3）：
 * - 全部经 `requireAdmin` 实时无缓存复核账号侧 `session-check`；
 * - 全部写操作事务内经 `assertAdminTxFresh` 复核 2 秒单调时钟窗口与本地会话仍在；
 * - 下架/恢复作品及下架/恢复评论原子写入 `admin_audit_logs`（数据库触发器强制不可 UPDATE/DELETE）。
 */

import type {Database} from "bun:sqlite";
import type {Context, Hono} from "hono";

import {
    AdminRemoveCommentRequest,
    AdminRemoveWorkRequest,
    AdminRestoreWorkRequest,
    codePointLength,
    NOVELS_LIMITS,
    novelsPath,
    type AdminAuditAction,
    type AuthorVisibility,
    type CommentTargetType,
} from "@notnotype/nb-site-novels-contract";

import {assertAdminTxFresh, requireAdmin, type FirstPartyAuthDeps} from "../auth/session";
import {isoTime} from "../crypto";
import {NovelsFailure, readOptionalJsonBody} from "../errors";
import type {DualRateLimiter} from "../rate-limit";
import {decodeCursor, encodeCursor, queryWorkById, serializeWorkSummary, WORK_AUTHOR_COLUMNS, workRowAuthorName, type WorkDbRow} from "../works/helpers";

export interface AdminRoutesDeps extends FirstPartyAuthDeps {
    readonly writeLimiter: DualRateLimiter;
    readonly clientIp: (c: Context) => string | null;
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

function parseLimit(raw: string | undefined): number {
    if (raw === undefined || raw === "") return DEFAULT_LIMIT;
    if (!/^\d+$/u.test(raw)) throw new NovelsFailure("bad_request", "invalid limit");
    const n = Number(raw);
    if (n < 1 || n > MAX_LIMIT) throw new NovelsFailure("bad_request", `limit must be 1..${String(MAX_LIMIT)}`);
    return n;
}

function normalizeReason(raw: string | undefined): string {
    if (raw === undefined) return "";
    const trimmed = raw.trim();
    if (codePointLength(trimmed) > NOVELS_LIMITS.reasonMax) {
        throw new NovelsFailure("bad_request", `reason exceeds ${String(NOVELS_LIMITS.reasonMax)} chars`);
    }
    return trimmed;
}

function appendAudit(
    db: Database,
    actorUserId: number,
    action: AdminAuditAction,
    targetType: "work" | "comment",
    targetId: string,
    params: Readonly<Record<string, unknown>>,
    now: number,
): void {
    db.query(
        `INSERT INTO admin_audit_logs (actor_user_id, action, target_type, target_id, params_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(actorUserId, action, targetType, targetId, JSON.stringify(params), now);
}

export function mountAdminRoutes(app: Hono, deps: AdminRoutesDeps): void {
    // 1. 管理员作品列表（支持 ?visibility=removed|public|unlisted|draft 与 ?q=）
    app.get("/admin/works", async (c) => {
        c.header("Cache-Control", "private, no-store");
        await requireAdmin(c, deps);

        const limit = parseLimit(c.req.query("limit"));
        const visibility = c.req.query("visibility")?.trim() ?? "";
        const q = c.req.query("q")?.trim().toLowerCase() ?? "";
        const cursor = decodeCursor<{offset?: number}>(c.req.query("cursor"));
        const offset = typeof cursor?.offset === "number" && Number.isInteger(cursor.offset) && cursor.offset >= 0 ? cursor.offset : 0;

        const where: string[] = [`w.deleted_at IS NULL`];
        const params: string[] = [];
        if (visibility !== "") {
            where.push(`w.visibility = ?`);
            params.push(visibility);
        }
        const rows = deps.db
            .query<WorkDbRow, string[]>(
                `SELECT w.*, ${WORK_AUTHOR_COLUMNS}
                   FROM works w
                   LEFT JOIN author_profiles p ON p.user_id = w.author_id
                  WHERE ${where.join(" AND ")}
                  ORDER BY w.updated_at DESC, w.id DESC`,
            )
            .all(...params);

        const filtered =
            q === ""
                ? rows
                : rows.filter((r) =>
                      // 管理员既能按对外作者名（笔名优先）也能按账号显示名找到作品：处置时手里常只有账号上的名字
                      `${r.id}\n${r.title}\n${r.author_username ?? ""}\n${workRowAuthorName(r)}\n${r.author_display_name ?? ""}`.toLowerCase().includes(q),
                  );
        const page = filtered.slice(offset, offset + limit);
        const nextCursor = offset + limit < filtered.length ? encodeCursor({offset: offset + limit}) : null;

        return c.json({
            items: page.map((r) => ({
                work: serializeWorkSummary(r),
                preRemoveVisibility: (r.pre_remove_visibility as AuthorVisibility | null) ?? null,
                removeReason: r.remove_reason,
                removedAt: r.removed_at === null ? null : isoTime(r.removed_at),
                removedBy: r.removed_by,
            })),
            nextCursor,
        });
    });

    // 2. 下架作品（记录 pre_remove_visibility，之后作者无法自助改回公开）
    app.post("/admin/works/:workId/remove", async (c) => {
        c.header("Cache-Control", "private, no-store");
        // 先解析校验请求体，再执行无缓存实时复核进入写事务（site.novels 输出 2、t04 审查 M9）
        const body = await readOptionalJsonBody(c, AdminRemoveWorkRequest);
        const reason = normalizeReason(body.reason);
        const admin = await requireAdmin(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), admin.userId);
        const workId = c.req.param("workId");
        const now = deps.clock.now();

        deps.db.transaction(() => {
            assertAdminTxFresh(deps.db, admin);
            const work = queryWorkById(deps.db, workId);
            if (work === null) throw new NovelsFailure("not_found", "work not found");
            const prevVis = work.visibility === "removed" ? (work.pre_remove_visibility ?? "draft") : work.visibility;
            // 下架时递增 unlisted_token_version，使所有旧分享链接与票据彻底失效且恢复后不复活（t04 审查 B3）
            deps.db
                .query(
                    `UPDATE works
                        SET visibility = 'removed',
                            pre_remove_visibility = ?,
                            remove_reason = ?,
                            removed_at = ?,
                            removed_by = ?,
                            unlisted_token_version = unlisted_token_version + 1,
                            updated_at = ?
                      WHERE id = ?`,
                )
                .run(prevVis, reason, now, admin.userId, now, work.id);
            appendAudit(deps.db, admin.userId, "work.remove", "work", work.id, {previousVisibility: prevVis, reason}, now);
        })();

        const updated = queryWorkById(deps.db, workId)!;
        return c.json({
            work: serializeWorkSummary(updated),
            preRemoveVisibility: (updated.pre_remove_visibility as AuthorVisibility | null) ?? null,
            removeReason: updated.remove_reason,
            removedAt: updated.removed_at === null ? null : isoTime(updated.removed_at),
            removedBy: updated.removed_by,
        });
    });

    // 3. 恢复作品（仅允许对当前处于 removed 态的作品执行，t04 审查 I9）
    app.post("/admin/works/:workId/restore", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const body = await readOptionalJsonBody(c, AdminRestoreWorkRequest);
        const admin = await requireAdmin(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), admin.userId);
        const workId = c.req.param("workId");
        const now = deps.clock.now();

        deps.db.transaction(() => {
            assertAdminTxFresh(deps.db, admin);
            const work = queryWorkById(deps.db, workId);
            if (work === null) throw new NovelsFailure("not_found", "work not found");
            if (work.visibility !== "removed") {
                throw new NovelsFailure("bad_request", "work is not in removed state");
            }
            const targetVis: AuthorVisibility =
                body.visibility ??
                (work.pre_remove_visibility === "public" || work.pre_remove_visibility === "unlisted" || work.pre_remove_visibility === "draft"
                    ? work.pre_remove_visibility
                    : "draft");
            deps.db
                .query(
                    `UPDATE works
                        SET visibility = ?,
                            pre_remove_visibility = NULL,
                            remove_reason = NULL,
                            removed_at = NULL,
                            removed_by = NULL,
                            updated_at = ?
                      WHERE id = ?`,
                )
                .run(targetVis, now, work.id);
            appendAudit(deps.db, admin.userId, "work.restore", "work", work.id, {restoredVisibility: targetVis}, now);
        })();

        const updated = queryWorkById(deps.db, workId)!;
        return c.json({
            work: serializeWorkSummary(updated),
            preRemoveVisibility: null,
            removeReason: null,
            removedAt: null,
            removedBy: null,
        });
    });

    // 3b. 管理员评论列表（支持 ?status=removed|active|all、?workId=、?q=，t06 设计审查 B1）
    app.get("/admin/comments", async (c) => {
        c.header("Cache-Control", "private, no-store");
        await requireAdmin(c, deps);

        const limit = parseLimit(c.req.query("limit"));
        const status = c.req.query("status")?.trim() ?? "all";
        if (status !== "all" && status !== "removed" && status !== "active") {
            throw new NovelsFailure("bad_request", "invalid status filter");
        }
        const workIdFilter = c.req.query("workId")?.trim() ?? "";
        const q = c.req.query("q")?.trim().toLowerCase() ?? "";
        const cursor = decodeCursor<{offset?: number}>(c.req.query("cursor"));
        const offset = typeof cursor?.offset === "number" && Number.isInteger(cursor.offset) && cursor.offset >= 0 ? cursor.offset : 0;

        const where: string[] = [];
        const params: string[] = [];
        if (status === "removed") {
            where.push(`c.admin_removed_at IS NOT NULL`);
        } else if (status === "active") {
            where.push(`c.admin_removed_at IS NULL AND c.author_deleted_at IS NULL`);
        }
        if (workIdFilter !== "") {
            where.push(`c.work_id = ?`);
            params.push(workIdFilter);
        }
        const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
        const rows = deps.db
            .query<
                {
                    id: string;
                    work_id: string;
                    work_title: string | null;
                    chapter_id: string | null;
                    target_type: string;
                    parent_id: string | null;
                    author_id: number;
                    author_username: string | null;
                    author_display_name: string | null;
                    body: string;
                    author_deleted_at: number | null;
                    work_author_hidden_at: number | null;
                    admin_removed_at: number | null;
                    admin_removed_by: number | null;
                    admin_remove_reason: string | null;
                    created_at: number;
                },
                string[]
            >(
                `SELECT c.id, c.work_id, w.title AS work_title, c.chapter_id, c.target_type, c.parent_id,
                        c.author_id, p.username AS author_username, p.display_name AS author_display_name,
                        c.body, c.author_deleted_at, c.work_author_hidden_at,
                        c.admin_removed_at, c.admin_removed_by, c.admin_remove_reason, c.created_at
                   FROM comments c
                   LEFT JOIN works w ON w.id = c.work_id
                   LEFT JOIN author_profiles p ON p.user_id = c.author_id
                  ${whereSql}
                  ORDER BY c.created_at DESC, c.id DESC`,
            )
            .all(...params);

        const filtered =
            q === ""
                ? rows
                : rows.filter((r) => {
                      const text = r.author_deleted_at !== null ? "" : r.body;
                      return `${r.id}\n${r.work_id}\n${r.work_title ?? ""}\n${r.author_username ?? ""}\n${r.author_display_name ?? ""}\n${text}`
                          .toLowerCase()
                          .includes(q);
                  });
        const page = filtered.slice(offset, offset + limit);
        const nextCursor = offset + limit < filtered.length ? encodeCursor({offset: offset + limit}) : null;

        return c.json({
            items: page.map((r) => {
                const authorDeleted = r.author_deleted_at !== null;
                return {
                    id: r.id,
                    workId: r.work_id,
                    workTitle: r.work_title,
                    chapterId: r.chapter_id,
                    targetType: r.target_type as CommentTargetType,
                    parentId: r.parent_id,
                    author: authorDeleted
                        ? null
                        : {
                              id: r.author_id,
                              username: r.author_username ?? `user_${String(r.author_id)}`,
                              displayName: r.author_display_name ?? r.author_username ?? `user_${String(r.author_id)}`,
                          },
                    body: authorDeleted ? null : r.body,
                    authorDeleted,
                    workAuthorHidden: r.work_author_hidden_at !== null,
                    adminRemoved: r.admin_removed_at !== null,
                    adminRemoveReason: r.admin_remove_reason,
                    adminRemovedAt: r.admin_removed_at === null ? null : isoTime(r.admin_removed_at),
                    adminRemovedBy: r.admin_removed_by,
                    createdAt: isoTime(r.created_at),
                };
            }),
            total: filtered.length,
            nextCursor,
        });
    });

    // 4. 管理员下架评论（仅修改 admin_removed_* 字段，不覆盖 author_deleted_at / work_author_hidden_at）
    app.post("/admin/comments/:commentId/remove", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const body = await readOptionalJsonBody(c, AdminRemoveCommentRequest);
        const reason = normalizeReason(body.reason);
        const admin = await requireAdmin(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), admin.userId);
        const commentId = c.req.param("commentId");
        const now = deps.clock.now();

        deps.db.transaction(() => {
            assertAdminTxFresh(deps.db, admin);
            const exists = deps.db.query<{id: string; work_id: string}, [string]>(`SELECT id, work_id FROM comments WHERE id = ?`).get(commentId);
            if (exists === null) throw new NovelsFailure("not_found", "comment not found");
            deps.db
                .query(
                    `UPDATE comments
                        SET admin_removed_at = COALESCE(admin_removed_at, ?),
                            admin_removed_by = ?,
                            admin_remove_reason = ?,
                            pinned_at = NULL
                      WHERE id = ?`,
                )
                .run(now, admin.userId, reason, commentId);
            appendAudit(deps.db, admin.userId, "comment.remove", "comment", commentId, {workId: exists.work_id, reason}, now);
        })();

        return c.body(null, 204);
    });

    // 5. 管理员恢复评论（仅清除 admin_removed_*，若作者已自删或作品作者已隐藏，保持原状态绝不复活）
    app.post("/admin/comments/:commentId/restore", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const admin = await requireAdmin(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), admin.userId);
        const commentId = c.req.param("commentId");
        const now = deps.clock.now();

        deps.db.transaction(() => {
            assertAdminTxFresh(deps.db, admin);
            const exists = deps.db.query<{id: string; work_id: string}, [string]>(`SELECT id, work_id FROM comments WHERE id = ?`).get(commentId);
            if (exists === null) throw new NovelsFailure("not_found", "comment not found");
            deps.db
                .query(
                    `UPDATE comments
                        SET admin_removed_at = NULL,
                            admin_removed_by = NULL,
                            admin_remove_reason = NULL
                      WHERE id = ?`,
                )
                .run(commentId);
            appendAudit(deps.db, admin.userId, "comment.restore", "comment", commentId, {workId: exists.work_id}, now);
        })();

        return c.body(null, 204);
    });

    // 6. 审计日志分页查询（只增不可改）
    app.get("/admin/audit-logs", async (c) => {
        c.header("Cache-Control", "private, no-store");
        await requireAdmin(c, deps);

        const limit = parseLimit(c.req.query("limit"));
        const cursor = decodeCursor<{beforeId?: number}>(c.req.query("cursor"));
        const beforeId = typeof cursor?.beforeId === "number" && Number.isInteger(cursor.beforeId) ? cursor.beforeId : null;

        const rows =
            beforeId === null
                ? deps.db
                      .query<
                          {
                              id: number;
                              actor_user_id: number;
                              action: string;
                              target_type: string;
                              target_id: string;
                              params_json: string;
                              created_at: number;
                          },
                          [number]
                      >(`SELECT * FROM admin_audit_logs ORDER BY id DESC LIMIT ?`)
                      .all(limit + 1)
                : deps.db
                      .query<
                          {
                              id: number;
                              actor_user_id: number;
                              action: string;
                              target_type: string;
                              target_id: string;
                              params_json: string;
                              created_at: number;
                          },
                          [number, number]
                      >(`SELECT * FROM admin_audit_logs WHERE id < ? ORDER BY id DESC LIMIT ?`)
                      .all(beforeId, limit + 1);

        const hasMore = rows.length > limit;
        const page = hasMore ? rows.slice(0, limit) : rows;
        const nextCursor = hasMore ? encodeCursor({beforeId: page[page.length - 1]!.id}) : null;

        return c.json({
            items: page.map((r) => ({
                id: r.id,
                actorUserId: r.actor_user_id,
                action: r.action as AdminAuditAction,
                targetType: r.target_type as "work" | "comment",
                targetId: r.target_id,
                params: JSON.parse(r.params_json) as Record<string, unknown>,
                createdAt: isoTime(r.created_at),
            })),
            nextCursor,
        });
    });
}
