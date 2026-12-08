/**
 * 三类评论路由（严格对齐 `site.novels-comments` 输出 1–8）：
 * - 书评：`GET/POST /works/:workId/comments`
 * - 章评与历史脱钩段评：`GET/POST /chapters/:chapterId/comments`（`?scope=detached` 或 `?detached=true` 筛选脱钩段评）
 * - 段评：`GET /chapters/:chapterId/paragraph-counts`、`GET/POST /chapters/:chapterId/paragraphs/:paragraphKey/comments`
 * - 回复与管理：`GET /comments/:commentId/replies`、`DELETE /comments/:commentId`、
 *               `POST/DELETE /comments/:commentId/hide`、`POST/DELETE /comments/:commentId/pin`
 *
 * 三态软删优先级（I13）：`deleted`（作者自删）> `removed`（管理员下架）> `hidden`（作品作者隐藏），
 * 仅在存在可见子回复时保留结构占位且绝不泄露正文与作者；无可见子回复时整条主楼不返回。
 */
import type {Database} from "bun:sqlite";
import type {Context, Hono} from "hono";

import {
    codePointLength,
    CreateParagraphCommentRequest,
    CreateWorkOrChapterCommentRequest,
    NOVELS_LIMITS,
    novelsPath,
    type AnchorState,
    type CommentReplyItem,
    type CommentTargetType,
    type CommentThreadItem,
    type PlaceholderReason,
} from "@notnotype/nb-site-novels-contract";

import {hasValidUnlistedTicket} from "../auth/cookies";
import {evaluateWorkAccess, requireUser, type FirstPartyAuthDeps} from "../auth/session";
import {buildAnchorQuote} from "../content/sanitizer";
import {generateId, isoTime} from "../crypto";
import {NovelsFailure, readJsonBody} from "../errors";
import type {DualRateLimiter} from "../rate-limit";
import {authorSummaryFromRow, decodeCursor, encodeCursor, queryWorkById} from "../works/helpers";

export interface CommentsRoutesDeps extends FirstPartyAuthDeps {
    readonly commentLimiter: DualRateLimiter;
    readonly writeLimiter: DualRateLimiter;
    readonly clientIp: (c: Context) => string | null;
}

const DEFAULT_THREAD_LIMIT = 20;
const MAX_THREAD_LIMIT = 50;
const REPLIES_PREVIEW_LIMIT = 3;

interface CommentJoinRow {
    readonly id: string;
    readonly work_id: string;
    readonly chapter_id: string | null;
    readonly target_type: string;
    readonly parent_id: string | null;
    readonly reply_to_comment_id: string | null;
    readonly visible_reply_to_id: string | null;
    readonly author_id: number;
    readonly body: string;
    readonly origin_revision_id: string | null;
    readonly origin_paragraph_key: string | null;
    readonly origin_text_hash: string | null;
    readonly anchor_quote: string | null;
    readonly anchor_state: string | null;
    readonly current_paragraph_key: string | null;
    readonly pinned_at: number | null;
    readonly author_deleted_at: number | null;
    readonly work_author_hidden_at: number | null;
    readonly admin_removed_at: number | null;
    readonly created_at: number;
    readonly author_username: string | null;
    readonly author_display_name: string | null;
    readonly reply_to_author_id: number | null;
    readonly reply_to_username: string | null;
    readonly reply_to_display_name: string | null;
}
function parseLimit(raw: string | undefined): number {
    if (raw === undefined || raw === "") return DEFAULT_THREAD_LIMIT;
    if (!/^\d+$/u.test(raw)) throw new NovelsFailure("bad_request", "invalid limit");
    const n = Number(raw);
    if (n < 1 || n > MAX_THREAD_LIMIT) throw new NovelsFailure("bad_request", `limit must be 1..${String(MAX_THREAD_LIMIT)}`);
    return n;
}

function normalizeCommentBody(raw: string): string {
    const trimmed = raw.trim();
    const len = codePointLength(trimmed);
    if (len < NOVELS_LIMITS.commentBodyMin || len > NOVELS_LIMITS.commentBodyMax) {
        throw new NovelsFailure("bad_request", `comment body length must be ${String(NOVELS_LIMITS.commentBodyMin)}..${String(NOVELS_LIMITS.commentBodyMax)}`);
    }
    return trimmed;
}

/** 三态软删优先级：`deleted > removed > hidden`；全部为空返回 `null` 表示正常可见。 */
export function commentSoftDeleteState(row: {
    readonly author_deleted_at: number | null;
    readonly admin_removed_at: number | null;
    readonly work_author_hidden_at: number | null;
}): PlaceholderReason | null {
    if (row.author_deleted_at !== null) return "deleted";
    if (row.admin_removed_at !== null) return "removed";
    if (row.work_author_hidden_at !== null) return "hidden";
    return null;
}

function serializeReply(row: CommentJoinRow): CommentReplyItem {
    // 被回复的目标若已不可见（自删/隐藏/移除），则置 null 避免泄露目标编号与作者资料（t04 审查 I4）
    const hasVisibleReplyTo = row.visible_reply_to_id !== null && row.reply_to_author_id !== null;
    return {
        id: row.id,
        parentId: row.parent_id!,
        replyToCommentId: hasVisibleReplyTo ? row.visible_reply_to_id : null,
        replyToAuthor: hasVisibleReplyTo
            ? authorSummaryFromRow(row.reply_to_author_id!, row.reply_to_username, row.reply_to_display_name)
            : null,
        author: authorSummaryFromRow(row.author_id, row.author_username, row.author_display_name),
        body: row.body,
        createdAt: isoTime(row.created_at),
    };
}

function loadVisibleRepliesForParents(db: Database, parentIds: readonly string[]): Map<string, CommentJoinRow[]> {
    const map = new Map<string, CommentJoinRow[]>();
    if (parentIds.length === 0) return map;
    const placeholders = parentIds.map(() => "?").join(", ");
    const rows = db
        .query<CommentJoinRow, string[]>(
            `SELECT c.*,
                    p.username AS author_username, p.display_name AS author_display_name,
                    rt.id AS visible_reply_to_id,
                    rt.author_id AS reply_to_author_id,
                    rtp.username AS reply_to_username, rtp.display_name AS reply_to_display_name
               FROM comments c
               LEFT JOIN author_profiles p ON p.user_id = c.author_id
               LEFT JOIN comments rt
                 ON rt.id = c.reply_to_comment_id
                AND rt.author_deleted_at IS NULL
                AND rt.work_author_hidden_at IS NULL
                AND rt.admin_removed_at IS NULL
               LEFT JOIN author_profiles rtp ON rtp.user_id = rt.author_id
              WHERE c.parent_id IN (${placeholders})
                AND c.author_deleted_at IS NULL
                AND c.work_author_hidden_at IS NULL
                AND c.admin_removed_at IS NULL
              ORDER BY c.created_at ASC, c.id ASC`,
        )
        .all(...parentIds);
    for (const row of rows) {
        const list = map.get(row.parent_id!);
        if (list === undefined) map.set(row.parent_id!, [row]);
        else list.push(row);
    }
    return map;
}

function buildThreadList(
    db: Database,
    rows: readonly CommentJoinRow[],
    offset: number,
    limit: number,
): {readonly items: CommentThreadItem[]; readonly total: number; readonly nextCursor: string | null} {
    const repliesMap = loadVisibleRepliesForParents(
        db,
        rows.map((r) => r.id),
    );
    const visibleThreads: CommentThreadItem[] = [];
    let totalVisibleComments = 0;

    for (const row of rows) {
        const softState = commentSoftDeleteState(row);
        const visibleReplies = repliesMap.get(row.id) ?? [];
        if (softState !== null && visibleReplies.length === 0) {
            // 无可见回复的软删主楼不返回
            continue;
        }
        const isPlaceholder = softState !== null;
        totalVisibleComments += (isPlaceholder ? 0 : 1) + visibleReplies.length;
        visibleThreads.push({
            id: row.id,
            workId: row.work_id,
            chapterId: row.chapter_id,
            targetType: row.target_type as CommentTargetType,
            isPlaceholder,
            placeholderReason: softState,
            author: isPlaceholder ? null : authorSummaryFromRow(row.author_id, row.author_username, row.author_display_name),
            body: isPlaceholder ? null : row.body,
            pinned: !isPlaceholder && row.pinned_at !== null,
            anchorState: (row.anchor_state as AnchorState | null) ?? null,
            currentParagraphKey: row.current_paragraph_key,
            originRevisionId: row.origin_revision_id,
            originParagraphKey: row.origin_paragraph_key,
            anchorQuote: row.anchor_quote,
            replyCount: visibleReplies.length,
            repliesPreview: visibleReplies.slice(0, REPLIES_PREVIEW_LIMIT).map(serializeReply),
            createdAt: isoTime(row.created_at),
        });
    }

    const page = visibleThreads.slice(offset, offset + limit);
    const nextCursor = offset + limit < visibleThreads.length ? encodeCursor({offset: offset + limit}) : null;
    return {items: page, total: totalVisibleComments, nextCursor};
}

function queryChapterAndWorkIds(db: Database, chapterId: string): {readonly id: string; readonly work_id: string; readonly status: string; readonly published_revision_id: string | null} {
    const row = db
        .query<{id: string; work_id: string; status: string; published_revision_id: string | null}, [string]>(
            `SELECT id, work_id, status, published_revision_id FROM chapters WHERE id = ? AND deleted_at IS NULL`,
        )
        .get(chapterId);
    if (row === null) {
        throw new NovelsFailure("not_found", "chapter not found");
    }
    return row;
}

function queryPublishedChapter(db: Database, workId: string, chapterId: string): {readonly id: string; readonly published_revision_id: string} {
    const row = db
        .query<{id: string; status: string; published_revision_id: string | null}, [string, string]>(
            `SELECT id, status, published_revision_id FROM chapters WHERE id = ? AND work_id = ? AND deleted_at IS NULL`,
        )
        .get(chapterId, workId);
    if (row === null || row.status !== "published" || row.published_revision_id === null) {
        throw new NovelsFailure("not_found", "chapter not found");
    }
    return {id: row.id, published_revision_id: row.published_revision_id};
}

/** 事务内复查作品仍可被发评（未删、非 draft/removed、unlisted 票据仍有效且未关评，t04 I18 + gpt-6.2-sol #7）。 */
function assertWorkCommentableInTx(
    db: Database,
    workId: string,
    viewerUserId: number,
    cookieHeader: string | undefined,
    sessionSecret: string,
    now: number,
): void {
    const work = queryWorkById(db, workId);
    if (work === null) throw new NovelsFailure("not_found", "work not found");
    if (work.visibility === "draft" || work.visibility === "removed") {
        throw new NovelsFailure("forbidden", "cannot comment on draft or removed work");
    }
    if (work.visibility === "unlisted" && work.author_id !== viewerUserId) {
        if (!hasValidUnlistedTicket(cookieHeader, sessionSecret, work.id, work.unlisted_token_version, now)) {
            throw new NovelsFailure("not_found", "work not found");
        }
    }
    if (work.comments_enabled !== 1) {
        throw new NovelsFailure("comments_disabled", "comments are disabled for this work");
    }
}

/**
 * 校验两层楼结构（t04 审查 I7/I13）：
 * - `parentId` 必须是同一目标下未软删的顶层主评；
 * - 支持通过章评路由或段落路由向同章的 `detached` 历史段评主楼回复；
 * - `replyToCommentId` 必须是同主楼下当前可见回复；
 * - 返回被回复主楼的 `target_type`（用于落库保持一致）。
 */
function validateReplyTarget(
    db: Database,
    expected: {
        readonly workId: string;
        readonly chapterId: string | null;
        readonly targetType: CommentTargetType;
        readonly currentParagraphKey?: string;
        readonly allowDetachedParagraph?: boolean;
    },
    parentId: string,
    replyToCommentId: string | null,
): CommentTargetType {
    const parent = db
        .query<
            {
                id: string;
                work_id: string;
                chapter_id: string | null;
                target_type: string;
                parent_id: string | null;
                anchor_state: string | null;
                current_paragraph_key: string | null;
                author_deleted_at: number | null;
                work_author_hidden_at: number | null;
                admin_removed_at: number | null;
            },
            [string]
        >(`SELECT * FROM comments WHERE id = ?`)
        .get(parentId);

    if (parent === null || parent.work_id !== expected.workId || parent.chapter_id !== expected.chapterId) {
        throw new NovelsFailure("comment_target_invalid", "parent comment does not match target");
    }
    if (parent.parent_id !== null) {
        throw new NovelsFailure("comment_target_invalid", "cannot reply directly to a nested reply; pass top-level parentId and optional replyToCommentId");
    }
    if (commentSoftDeleteState(parent) !== null) {
        throw new NovelsFailure("comment_target_invalid", "parent comment is no longer available for replies");
    }

    const isDetachedParagraph = parent.target_type === "paragraph" && parent.anchor_state === "detached";
    if (expected.targetType === "chapter") {
        const allowed = parent.target_type === "chapter" || (expected.allowDetachedParagraph === true && isDetachedParagraph);
        if (!allowed) {
            throw new NovelsFailure("comment_target_invalid", "parent comment target type mismatch");
        }
    } else if (parent.target_type !== expected.targetType) {
        throw new NovelsFailure("comment_target_invalid", "parent comment target type mismatch");
    } else if (
        expected.targetType === "paragraph" &&
        expected.currentParagraphKey !== undefined &&
        !isDetachedParagraph &&
        parent.current_paragraph_key !== expected.currentParagraphKey
    ) {
        throw new NovelsFailure("comment_target_invalid", "parent comment does not belong to this paragraph");
    }

    if (replyToCommentId !== null && replyToCommentId !== parentId) {
        const replyTarget = db
            .query<
                {
                    id: string;
                    parent_id: string | null;
                    author_deleted_at: number | null;
                    work_author_hidden_at: number | null;
                    admin_removed_at: number | null;
                },
                [string]
            >(`SELECT id, parent_id, author_deleted_at, work_author_hidden_at, admin_removed_at FROM comments WHERE id = ?`)
            .get(replyToCommentId);
        if (replyTarget === null || replyTarget.parent_id !== parentId || commentSoftDeleteState(replyTarget) !== null) {
            throw new NovelsFailure("comment_target_invalid", "reply target comment not found or unavailable");
        }
    }
    return parent.target_type as CommentTargetType;
}

function queryCommentJoinById(db: Database, commentId: string): CommentJoinRow | null {
    return db
        .query<CommentJoinRow, [string]>(
            `SELECT c.*,
                    p.username AS author_username, p.display_name AS author_display_name,
                    rt.id AS visible_reply_to_id,
                    rt.author_id AS reply_to_author_id,
                    rtp.username AS reply_to_username, rtp.display_name AS reply_to_display_name
               FROM comments c
               LEFT JOIN author_profiles p ON p.user_id = c.author_id
               LEFT JOIN comments rt
                 ON rt.id = c.reply_to_comment_id
                AND rt.author_deleted_at IS NULL
                AND rt.work_author_hidden_at IS NULL
                AND rt.admin_removed_at IS NULL
               LEFT JOIN author_profiles rtp ON rtp.user_id = rt.author_id
              WHERE c.id = ?`,
        )
        .get(commentId);
}
export function mountCommentsRoutes(app: Hono, deps: CommentsRoutesDeps): void {
    // 1. 书评列表
    app.get("/works/:workId/comments", async (c) => {
        const work = queryWorkById(deps.db, c.req.param("workId"));
        await evaluateWorkAccess(c, deps, work, {allowAdminRemoved: true});
        const limit = parseLimit(c.req.query("limit"));
        const cursor = decodeCursor<{offset?: number}>(c.req.query("cursor"));
        const offset = typeof cursor?.offset === "number" && Number.isInteger(cursor.offset) && cursor.offset >= 0 ? cursor.offset : 0;

        const rows = deps.db
            .query<CommentJoinRow, [string]>(
                `SELECT c.*,
                        p.username AS author_username, p.display_name AS author_display_name,
                        NULL AS visible_reply_to_id, NULL AS reply_to_author_id, NULL AS reply_to_username, NULL AS reply_to_display_name
                   FROM comments c
                   LEFT JOIN author_profiles p ON p.user_id = c.author_id
                  WHERE c.work_id = ? AND c.target_type = 'work' AND c.parent_id IS NULL
                  ORDER BY (CASE WHEN c.pinned_at IS NOT NULL AND c.author_deleted_at IS NULL AND c.work_author_hidden_at IS NULL AND c.admin_removed_at IS NULL THEN 0 ELSE 1 END) ASC,
                           c.pinned_at DESC,
                           c.created_at DESC,
                           c.id DESC`,
            )
            .all(work!.id);

        return c.json(buildThreadList(deps.db, rows, offset, limit));
    });

    // 2. 发表书评 / 书评回复（事务内重查作品状态与开关防竞态，t04 审查 I18）
    app.post("/works/:workId/comments", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const workId = c.req.param("workId");
        const preWork = queryWorkById(deps.db, workId);
        await evaluateWorkAccess(c, deps, preWork);
        const user = await requireUser(c, deps);
        deps.commentLimiter.checkBoth(deps.clientIp(c), user.userId);

        const body = await readJsonBody(c, CreateWorkOrChapterCommentRequest);
        const text = normalizeCommentBody(body.body);
        const parentId = body.parentId ?? null;
        const replyToId = parentId !== null ? (body.replyToCommentId ?? null) : null;

        const id = generateId("cmt");
        const now = deps.clock.now();
        deps.db.transaction(() => {
            assertWorkCommentableInTx(deps.db, workId, user.userId, c.req.header("Cookie"), deps.config.sessionSecret, now);
            if (parentId !== null) {
                validateReplyTarget(deps.db, {workId, chapterId: null, targetType: "work"}, parentId, replyToId);
            }
            deps.db
                .query(
                    `INSERT INTO comments (id, work_id, chapter_id, target_type, parent_id, reply_to_comment_id, author_id, body, created_at)
                     VALUES (?, ?, NULL, 'work', ?, ?, ?, ?, ?)`,
                )
                .run(id, workId, parentId, replyToId, user.userId, text, now);
        })();

        const created = queryCommentJoinById(deps.db, id)!;
        if (parentId !== null) {
            return c.json({comment: serializeReply(created)}, 201);
        }
        const {items} = buildThreadList(deps.db, [created], 0, 1);
        return c.json({comment: items[0]!}, 201);
    });

    // 3. 章评列表（对齐 Spec GET /chapters/:chapterId/comments；支持 ?scope=detached 或 ?detached=true 筛选历史脱钩段评）
    app.get("/chapters/:chapterId/comments", async (c) => {
        const chRow = queryChapterAndWorkIds(deps.db, c.req.param("chapterId"));
        const work = queryWorkById(deps.db, chRow.work_id);
        await evaluateWorkAccess(c, deps, work, {allowAdminRemoved: true});
        const chapter = queryPublishedChapter(deps.db, work!.id, chRow.id);

        const limit = parseLimit(c.req.query("limit"));
        const cursor = decodeCursor<{offset?: number}>(c.req.query("cursor"));
        const offset = typeof cursor?.offset === "number" && Number.isInteger(cursor.offset) && cursor.offset >= 0 ? cursor.offset : 0;
        const scope = c.req.query("scope");
        const detachedParam = c.req.query("detached");
        const wantDetached = scope === "detached" || detachedParam === "1" || detachedParam === "true";

        const rows = wantDetached
            ? deps.db
                  .query<CommentJoinRow, [string, string]>(
                      `SELECT c.*,
                              p.username AS author_username, p.display_name AS author_display_name,
                              NULL AS visible_reply_to_id, NULL AS reply_to_author_id, NULL AS reply_to_username, NULL AS reply_to_display_name
                         FROM comments c
                         LEFT JOIN author_profiles p ON p.user_id = c.author_id
                        WHERE c.work_id = ? AND c.chapter_id = ? AND c.target_type = 'paragraph'
                          AND c.parent_id IS NULL AND c.anchor_state = 'detached'
                        ORDER BY c.created_at DESC, c.id DESC`,
                  )
                  .all(work!.id, chapter.id)
            : deps.db
                  .query<CommentJoinRow, [string, string]>(
                      `SELECT c.*,
                              p.username AS author_username, p.display_name AS author_display_name,
                              NULL AS visible_reply_to_id, NULL AS reply_to_author_id, NULL AS reply_to_username, NULL AS reply_to_display_name
                         FROM comments c
                         LEFT JOIN author_profiles p ON p.user_id = c.author_id
                        WHERE c.work_id = ? AND c.chapter_id = ? AND c.target_type = 'chapter' AND c.parent_id IS NULL
                        ORDER BY (CASE WHEN c.pinned_at IS NOT NULL AND c.author_deleted_at IS NULL AND c.work_author_hidden_at IS NULL AND c.admin_removed_at IS NULL THEN 0 ELSE 1 END) ASC,
                                 c.pinned_at DESC,
                                 c.created_at DESC,
                                 c.id DESC`,
                  )
                  .all(work!.id, chapter.id);

        return c.json(buildThreadList(deps.db, rows, offset, limit));
    });

    // 4. 发表章评 / 章评与历史脱钩段评回复（对齐 Spec POST /chapters/:chapterId/comments，t04 审查 I7/I18）
    app.post("/chapters/:chapterId/comments", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const chRow = queryChapterAndWorkIds(deps.db, c.req.param("chapterId"));
        const preWork = queryWorkById(deps.db, chRow.work_id);
        await evaluateWorkAccess(c, deps, preWork);
        queryPublishedChapter(deps.db, preWork!.id, chRow.id);
        const user = await requireUser(c, deps);
        deps.commentLimiter.checkBoth(deps.clientIp(c), user.userId);

        const body = await readJsonBody(c, CreateWorkOrChapterCommentRequest);
        const text = normalizeCommentBody(body.body);
        const parentId = body.parentId ?? null;
        const replyToId = parentId !== null ? (body.replyToCommentId ?? null) : null;

        const id = generateId("cmt");
        const now = deps.clock.now();
        deps.db.transaction(() => {
            assertWorkCommentableInTx(deps.db, chRow.work_id, user.userId, c.req.header("Cookie"), deps.config.sessionSecret, now);
            queryPublishedChapter(deps.db, chRow.work_id, chRow.id);
            const storedTargetType: CommentTargetType =
                parentId !== null
                    ? validateReplyTarget(
                          deps.db,
                          {workId: chRow.work_id, chapterId: chRow.id, targetType: "chapter", allowDetachedParagraph: true},
                          parentId,
                          replyToId,
                      )
                    : "chapter";
            deps.db
                .query(
                    `INSERT INTO comments (id, work_id, chapter_id, target_type, parent_id, reply_to_comment_id, author_id, body, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(id, chRow.work_id, chRow.id, storedTargetType, parentId, replyToId, user.userId, text, now);
        })();

        const created = queryCommentJoinById(deps.db, id)!;
        if (parentId !== null) {
            return c.json({comment: serializeReply(created)}, 201);
        }
        const {items} = buildThreadList(deps.db, [created], 0, 1);
        return c.json({comment: items[0]!}, 201);
    });

    // 5. 段评计数映射（对齐 Spec GET /chapters/:chapterId/paragraph-counts）
    app.get("/chapters/:chapterId/paragraph-counts", async (c) => {
        const chRow = queryChapterAndWorkIds(deps.db, c.req.param("chapterId"));
        const work = queryWorkById(deps.db, chRow.work_id);
        await evaluateWorkAccess(c, deps, work, {allowAdminRemoved: true});
        const chapter = queryPublishedChapter(deps.db, work!.id, chRow.id);

        const threads = deps.db
            .query<
                {
                    id: string;
                    anchor_state: string | null;
                    current_paragraph_key: string | null;
                    author_deleted_at: number | null;
                    work_author_hidden_at: number | null;
                    admin_removed_at: number | null;
                },
                [string, string]
            >(
                `SELECT id, anchor_state, current_paragraph_key, author_deleted_at, work_author_hidden_at, admin_removed_at
                   FROM comments
                  WHERE work_id = ? AND chapter_id = ? AND target_type = 'paragraph' AND parent_id IS NULL`,
            )
            .all(work!.id, chapter.id);

        const replyCounts = new Map<string, number>();
        if (threads.length > 0) {
            const rRows = deps.db
                .query<{parent_id: string; cnt: number}, [string, string]>(
                    `SELECT parent_id, COUNT(*) AS cnt
                       FROM comments
                      WHERE work_id = ? AND chapter_id = ? AND target_type = 'paragraph' AND parent_id IS NOT NULL
                        AND author_deleted_at IS NULL AND work_author_hidden_at IS NULL AND admin_removed_at IS NULL
                      GROUP BY parent_id`,
                )
                .all(work!.id, chapter.id);
            for (const r of rRows) replyCounts.set(r.parent_id, r.cnt);
        }

        const counts: Record<string, number> = {};
        let detachedCount = 0;

        for (const t of threads) {
            const threadVisible = commentSoftDeleteState(t) === null ? 1 : 0;
            const visibleReplies = replyCounts.get(t.id) ?? 0;
            const contribution = threadVisible + visibleReplies;
            if (contribution === 0) continue;
            if (t.anchor_state === "attached" && t.current_paragraph_key !== null) {
                counts[t.current_paragraph_key] = (counts[t.current_paragraph_key] ?? 0) + contribution;
            } else if (t.anchor_state === "detached") {
                detachedCount += contribution;
            }
        }

        return c.json({
            revisionId: chapter.published_revision_id,
            counts,
            detachedCount,
        });
    });

    // 6. 单段段评列表（对齐 Spec GET /chapters/:chapterId/paragraphs/:paragraphKey/comments）
    app.get("/chapters/:chapterId/paragraphs/:paragraphKey/comments", async (c) => {
        const chRow = queryChapterAndWorkIds(deps.db, c.req.param("chapterId"));
        const work = queryWorkById(deps.db, chRow.work_id);
        await evaluateWorkAccess(c, deps, work, {allowAdminRemoved: true});
        const chapter = queryPublishedChapter(deps.db, work!.id, chRow.id);
        const paragraphKey = c.req.param("paragraphKey");

        const limit = parseLimit(c.req.query("limit"));
        const cursor = decodeCursor<{offset?: number}>(c.req.query("cursor"));
        const offset = typeof cursor?.offset === "number" && Number.isInteger(cursor.offset) && cursor.offset >= 0 ? cursor.offset : 0;

        const rows = deps.db
            .query<CommentJoinRow, [string, string, string]>(
                `SELECT c.*,
                        p.username AS author_username, p.display_name AS author_display_name,
                        NULL AS visible_reply_to_id, NULL AS reply_to_author_id, NULL AS reply_to_username, NULL AS reply_to_display_name
                   FROM comments c
                   LEFT JOIN author_profiles p ON p.user_id = c.author_id
                  WHERE c.work_id = ? AND c.chapter_id = ? AND c.target_type = 'paragraph'
                    AND c.parent_id IS NULL AND c.anchor_state = 'attached' AND c.current_paragraph_key = ?
                  ORDER BY (CASE WHEN c.pinned_at IS NOT NULL AND c.author_deleted_at IS NULL AND c.work_author_hidden_at IS NULL AND c.admin_removed_at IS NULL THEN 0 ELSE 1 END) ASC,
                           c.pinned_at DESC,
                           c.created_at DESC,
                           c.id DESC`,
            )
            .all(work!.id, chapter.id, paragraphKey);

        return c.json(buildThreadList(deps.db, rows, offset, limit));
    });

    // 7. 发表段评 / 段评回复（对齐 Spec POST /chapters/:chapterId/paragraphs/:paragraphKey/comments；t04 审查 B2/I7/I13）
    // 事务内重读当前 published_revision_id 与可评论块，主评强制要求 revisionId，彻底消灭并发 reset 重发写出悬空 attached 的竞态
    app.post("/chapters/:chapterId/paragraphs/:paragraphKey/comments", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const chRow = queryChapterAndWorkIds(deps.db, c.req.param("chapterId"));
        const preWork = queryWorkById(deps.db, chRow.work_id);
        await evaluateWorkAccess(c, deps, preWork);
        queryPublishedChapter(deps.db, preWork!.id, chRow.id);
        const user = await requireUser(c, deps);
        deps.commentLimiter.checkBoth(deps.clientIp(c), user.userId);

        const paragraphKey = c.req.param("paragraphKey");
        const body = await readJsonBody(c, CreateParagraphCommentRequest);
        const text = normalizeCommentBody(body.body);
        const parentId = body.parentId ?? null;
        const replyToId = parentId !== null ? (body.replyToCommentId ?? null) : null;

        // 新建段落顶层主评必须携带 revisionId（site.novels-comments 输出 3、t04 审查 B2）
        if (parentId === null && body.revisionId === undefined) {
            throw new NovelsFailure("comment_target_invalid", "revisionId is required for top-level paragraph comments");
        }

        const id = generateId("cmt");
        const now = deps.clock.now();

        deps.db.transaction(() => {
            assertWorkCommentableInTx(deps.db, chRow.work_id, user.userId, c.req.header("Cookie"), deps.config.sessionSecret, now);
            const freshChapter = queryPublishedChapter(deps.db, chRow.work_id, chRow.id);

            if (parentId !== null) {
                validateReplyTarget(
                    deps.db,
                    {
                        workId: chRow.work_id,
                        chapterId: freshChapter.id,
                        targetType: "paragraph",
                        currentParagraphKey: paragraphKey,
                        allowDetachedParagraph: true,
                    },
                    parentId,
                    replyToId,
                );
                deps.db
                    .query(
                        `INSERT INTO comments (
                            id, work_id, chapter_id, target_type, parent_id, reply_to_comment_id, author_id, body,
                            origin_revision_id, origin_paragraph_key, origin_text_hash, anchor_quote,
                            anchor_state, current_paragraph_key, created_at
                         ) VALUES (?, ?, ?, 'paragraph', ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, ?)`,
                    )
                    .run(id, chRow.work_id, freshChapter.id, parentId, replyToId, user.userId, text, now);
                return;
            }

            if (body.revisionId !== freshChapter.published_revision_id) {
                throw new NovelsFailure("revision_outdated", "chapter has been updated to a newer revision", {
                    details: {currentRevisionId: freshChapter.published_revision_id},
                });
            }
            const block = deps.db
                .query<{paragraph_key: string; commentable: number; plain_text: string; text_hash: string}, [string, string]>(
                    `SELECT paragraph_key, commentable, plain_text, text_hash
                       FROM chapter_revision_blocks
                      WHERE revision_id = ? AND paragraph_key = ?`,
                )
                .get(freshChapter.published_revision_id, paragraphKey);
            if (block === null || block.commentable !== 1) {
                throw new NovelsFailure("comment_target_invalid", "paragraph not found or not commentable");
            }
            const anchorQuote = buildAnchorQuote(block.plain_text);
            deps.db
                .query(
                    `INSERT INTO comments (
                        id, work_id, chapter_id, target_type, parent_id, reply_to_comment_id, author_id, body,
                        origin_revision_id, origin_paragraph_key, origin_text_hash, anchor_quote,
                        anchor_state, current_paragraph_key, created_at
                     ) VALUES (?, ?, ?, 'paragraph', NULL, NULL, ?, ?, ?, ?, ?, ?, 'attached', ?, ?)`,
                )
                .run(
                    id,
                    chRow.work_id,
                    freshChapter.id,
                    user.userId,
                    text,
                    freshChapter.published_revision_id,
                    paragraphKey,
                    block.text_hash,
                    anchorQuote,
                    paragraphKey,
                    now,
                );
        })();

        const created = queryCommentJoinById(deps.db, id)!;
        if (parentId !== null) {
            return c.json({comment: serializeReply(created)}, 201);
        }
        const {items} = buildThreadList(deps.db, [created], 0, 1);
        return c.json({comment: items[0]!}, 201);
    });

    // 8. 展开单条主楼的全部可见回复（同步校验所属章节仍已发布未删，t04 审查 I6）
    app.get("/comments/:commentId/replies", async (c) => {
        const parent = queryCommentJoinById(deps.db, c.req.param("commentId"));
        if (parent === null || parent.parent_id !== null) {
            throw new NovelsFailure("not_found", "comment thread not found");
        }
        const work = queryWorkById(deps.db, parent.work_id);
        await evaluateWorkAccess(c, deps, work, {allowAdminRemoved: true});
        if (parent.chapter_id !== null) {
            queryPublishedChapter(deps.db, work!.id, parent.chapter_id);
        }

        const limit = parseLimit(c.req.query("limit"));
        const cursor = decodeCursor<{offset?: number}>(c.req.query("cursor"));
        const offset = typeof cursor?.offset === "number" && Number.isInteger(cursor.offset) && cursor.offset >= 0 ? cursor.offset : 0;

        const replies = loadVisibleRepliesForParents(deps.db, [parent.id]).get(parent.id) ?? [];
        if (commentSoftDeleteState(parent) !== null && replies.length === 0) {
            throw new NovelsFailure("not_found", "comment thread not found");
        }
        const page = replies.slice(offset, offset + limit);
        const nextCursor = offset + limit < replies.length ? encodeCursor({offset: offset + limit}) : null;
        return c.json({
            items: page.map(serializeReply),
            nextCursor,
        });
    });

    // 9. 评论作者自删（`author_deleted_at`，不可逆，优先级高于 hidden/removed）
    app.delete("/comments/:commentId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);

        const comment = queryCommentJoinById(deps.db, c.req.param("commentId"));
        if (comment === null) throw new NovelsFailure("not_found", "comment not found");
        if (comment.author_id !== user.userId) {
            throw new NovelsFailure("forbidden", "only the comment author can delete this comment");
        }
        const now = deps.clock.now();
        deps.db
            .query(`UPDATE comments SET author_deleted_at = COALESCE(author_deleted_at, ?), pinned_at = NULL WHERE id = ?`)
            .run(now, comment.id);
        return c.body(null, 204);
    });

    // 10. 作品作者隐藏评论（对齐 Spec POST /comments/:commentId/hide）
    app.post("/comments/:commentId/hide", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);

        const comment = queryCommentJoinById(deps.db, c.req.param("commentId"));
        if (comment === null) throw new NovelsFailure("not_found", "comment not found");
        const work = queryWorkById(deps.db, comment.work_id);
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) {
            throw new NovelsFailure("forbidden", "only the work author can hide comments");
        }
        const now = deps.clock.now();
        deps.db
            .query(`UPDATE comments SET work_author_hidden_at = COALESCE(work_author_hidden_at, ?), pinned_at = NULL WHERE id = ?`)
            .run(now, comment.id);
        return c.body(null, 204);
    });

    // 11. 作品作者取消隐藏（对齐 Spec DELETE /comments/:commentId/hide）
    app.delete("/comments/:commentId/hide", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);

        const comment = queryCommentJoinById(deps.db, c.req.param("commentId"));
        if (comment === null) throw new NovelsFailure("not_found", "comment not found");
        const work = queryWorkById(deps.db, comment.work_id);
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) {
            throw new NovelsFailure("forbidden", "only the work author can unhide comments");
        }
        deps.db.query(`UPDATE comments SET work_author_hidden_at = NULL WHERE id = ?`).run(comment.id);
        return c.body(null, 204);
    });

    // 12. 作品作者置顶主楼评论（事务内强制单目标上限 NOVELS_LIMITS.pinnedCommentsPerTarget = 3，t04 审查 I5）
    app.post("/comments/:commentId/pin", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const commentId = c.req.param("commentId");
        const now = deps.clock.now();

        deps.db.transaction(() => {
            const comment = queryCommentJoinById(deps.db, commentId);
            if (comment === null || comment.parent_id !== null) throw new NovelsFailure("not_found", "comment thread not found");
            const work = queryWorkById(deps.db, comment.work_id);
            if (work === null) throw new NovelsFailure("not_found", "work not found");
            if (work.author_id !== user.userId) {
                throw new NovelsFailure("forbidden", "only the work author can pin comments");
            }
            if (commentSoftDeleteState(comment) !== null) {
                throw new NovelsFailure("bad_request", "cannot pin a deleted, removed, or hidden comment");
            }
            if (comment.pinned_at !== null) return;

            const pinnedCountRow =
                comment.target_type === "work"
                    ? deps.db
                          .query<{c: number}, [string]>(
                              `SELECT COUNT(*) AS c FROM comments
                                WHERE work_id = ? AND target_type = 'work' AND parent_id IS NULL
                                  AND pinned_at IS NOT NULL
                                  AND author_deleted_at IS NULL AND work_author_hidden_at IS NULL AND admin_removed_at IS NULL`,
                          )
                          .get(comment.work_id)
                    : comment.target_type === "chapter"
                      ? deps.db
                            .query<{c: number}, [string]>(
                                `SELECT COUNT(*) AS c FROM comments
                                  WHERE chapter_id = ? AND target_type = 'chapter' AND parent_id IS NULL
                                    AND pinned_at IS NOT NULL
                                    AND author_deleted_at IS NULL AND work_author_hidden_at IS NULL AND admin_removed_at IS NULL`,
                            )
                            .get(comment.chapter_id!)
                      : deps.db
                            .query<{c: number}, [string, string]>(
                                `SELECT COUNT(*) AS c FROM comments
                                  WHERE chapter_id = ? AND target_type = 'paragraph' AND current_paragraph_key = ? AND parent_id IS NULL
                                    AND pinned_at IS NOT NULL
                                    AND author_deleted_at IS NULL AND work_author_hidden_at IS NULL AND admin_removed_at IS NULL`,
                            )
                            .get(comment.chapter_id!, comment.current_paragraph_key ?? "");

            if ((pinnedCountRow?.c ?? 0) >= NOVELS_LIMITS.maxPinnedPerTarget) {
                throw new NovelsFailure(
                    "bad_request",
                    `pinned comment limit reached (max ${String(NOVELS_LIMITS.maxPinnedPerTarget)} per target)`,
                );
            }
            deps.db.query(`UPDATE comments SET pinned_at = ? WHERE id = ?`).run(now, comment.id);
        })();
        return c.body(null, 204);
    });

    // 13. 作品作者取消置顶（对齐 Spec DELETE /comments/:commentId/pin）
    app.delete("/comments/:commentId/pin", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);

        const comment = queryCommentJoinById(deps.db, c.req.param("commentId"));
        if (comment === null || comment.parent_id !== null) throw new NovelsFailure("not_found", "comment thread not found");
        const work = queryWorkById(deps.db, comment.work_id);
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) {
            throw new NovelsFailure("forbidden", "only the work author can unpin comments");
        }
        deps.db.query(`UPDATE comments SET pinned_at = NULL WHERE id = ?`).run(comment.id);
        return c.body(null, 204);
    });

    // 14. 作品作者查看本作已被自己隐藏的评论列表，供刷新后执行取消隐藏（t06 设计审查 B1）
    app.get("/studio/works/:workId/hidden-comments", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        const workId = c.req.param("workId");
        const work = queryWorkById(deps.db, workId);
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) {
            throw new NovelsFailure("forbidden", "only the work author can inspect hidden comments");
        }
        const limit = parseLimit(c.req.query("limit"));
        const cursor = decodeCursor<{offset?: number}>(c.req.query("cursor"));
        const offset = typeof cursor?.offset === "number" && Number.isInteger(cursor.offset) && cursor.offset >= 0 ? cursor.offset : 0;

        const rows = deps.db
            .query<
                {
                    id: string;
                    work_id: string;
                    chapter_id: string | null;
                    chapter_title: string | null;
                    target_type: string;
                    parent_id: string | null;
                    author_id: number;
                    author_username: string | null;
                    author_display_name: string | null;
                    body: string;
                    work_author_hidden_at: number;
                    created_at: number;
                },
                [string]
            >(
                `SELECT c.id, c.work_id, c.chapter_id, ch.title AS chapter_title, c.target_type, c.parent_id,
                        c.author_id, p.username AS author_username, p.display_name AS author_display_name,
                        c.body, c.work_author_hidden_at, c.created_at
                   FROM comments c
                   LEFT JOIN author_profiles p ON p.user_id = c.author_id
                   LEFT JOIN chapters ch ON ch.id = c.chapter_id
                  WHERE c.work_id = ?
                    AND c.work_author_hidden_at IS NOT NULL
                    AND c.author_deleted_at IS NULL
                    AND c.admin_removed_at IS NULL
                  ORDER BY c.work_author_hidden_at DESC, c.id DESC`,
            )
            .all(workId);

        const page = rows.slice(offset, offset + limit);
        const nextCursor = offset + limit < rows.length ? encodeCursor({offset: offset + limit}) : null;
        return c.json({
            items: page.map((r) => ({
                id: r.id,
                workId: r.work_id,
                chapterId: r.chapter_id,
                chapterTitle: r.chapter_title,
                targetType: r.target_type as CommentTargetType,
                parentId: r.parent_id,
                author: authorSummaryFromRow(r.author_id, r.author_username, r.author_display_name),
                body: r.body,
                hiddenAt: isoTime(r.work_author_hidden_at),
                createdAt: isoTime(r.created_at),
            })),
            total: rows.length,
            nextCursor,
        });
    });
}
