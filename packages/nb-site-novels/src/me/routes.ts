/**
 * 读者与作者的个人数据路由（w00062 t04）：
 * - 作者资料 `PATCH /me/author-profile`（`GET /me` 里的 `author` 在 `works/routes.ts`）
 * - 书架 `GET /me/bookshelf`、`GET|PUT|DELETE /me/bookshelf/:workId`
 * - 我的评论 `GET /me/comments`、计数 `GET /me/summary`
 * - 阅读位置与偏好的账号同步、阅读历史在 `./reading.ts`；书架条目的 `readChapterIndex` 与计数里的 `readingWorkCount` 从那里取数
 */

import type {Hono} from "hono";

import {
    codePointLength,
    NOVELS_LIMITS,
    UpdateAuthorProfileRequest,
    type AuthorProfileResponse,
    type BookshelfItem,
    type CommentTargetType,
    type MeSummaryResponse,
    type MyCommentItem,
} from "@notnotype/nb-site-novels-contract";

import {requireUser, type FirstPartyAuthDeps} from "../auth/session";
import {commentSoftDeleteState} from "../comments/routes";
import {isoTime} from "../crypto";
import {NovelsFailure, readJsonBody} from "../errors";
import type {DualRateLimiter} from "../rate-limit";
import {
    cursorOffset,
    encodeCursor,
    parsePageSize,
    queryAuthorProfile,
    serializeWorkSummary,
    VISIBLE_WORK_SQL,
    WORK_AUTHOR_COLUMNS,
    type WorkDbRow,
} from "../works/helpers";
import {countVisibleReadingPositions, mountReadingRoutes, queryReadChapterIndexes, type ReadingRoutesDeps} from "./reading";

export interface MeRoutesDeps extends ReadingRoutesDeps {
    readonly writeLimiter: DualRateLimiter;
}

/**
 * 名字里不许出现的字符：控制字符（含换行、制表）、行与段分隔符，以及能让后面的文字倒着排的双向控制符。
 * 后者在作者名与简介里没有正当用途，却能把别处的文字顺序改乱，用来冒充别人。
 */
const FORBIDDEN_NAME_CHARS = /[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;

/** 笔名：去首尾空白后空串视为清掉（返回 null）；不许换行与其它控制字符，至多 24 码点。 */
export function normalizePenName(raw: string | null): string | null {
    if (raw === null) return null;
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    if (FORBIDDEN_NAME_CHARS.test(trimmed)) {
        throw new NovelsFailure("bad_request", "penName must not contain line breaks or control characters");
    }
    if (codePointLength(trimmed) > NOVELS_LIMITS.penNameMax) {
        throw new NovelsFailure("bad_request", `penName exceeds ${String(NOVELS_LIMITS.penNameMax)} chars`);
    }
    return trimmed;
}

/** 简介：换行统一成 LF 后去首尾空白；允许换行，不许其它控制字符，至多 160 码点（换行也算一个码点）。 */
export function normalizeAuthorBio(raw: string): string {
    const trimmed = raw.replace(/\r\n?/gu, "\n").trim();
    if (FORBIDDEN_NAME_CHARS.test(trimmed.replaceAll("\n", ""))) {
        throw new NovelsFailure("bad_request", "bio must not contain control characters other than line breaks");
    }
    if (codePointLength(trimmed) > NOVELS_LIMITS.authorBioMax) {
        throw new NovelsFailure("bad_request", `bio exceeds ${String(NOVELS_LIMITS.authorBioMax)} chars`);
    }
    return trimmed;
}

interface MyCommentRow {
    readonly id: string;
    readonly parent_id: string | null;
    readonly work_id: string;
    readonly work_title: string;
    readonly chapter_id: string | null;
    readonly chapter_title: string | null;
    readonly target_type: string;
    readonly anchor_quote: string | null;
    readonly body: string;
    readonly created_at: number;
    readonly author_deleted_at: number | null;
    readonly admin_removed_at: number | null;
    readonly work_author_hidden_at: number | null;
}

/**
 * 自己发的、现在仍然可见的评论与回复，按发表时间倒序。
 * “可见”里的三态软删判断复用评论路由的 {@link commentSoftDeleteState}，不在 SQL 里再抄一份规则，
 * 所以软删状态在这里逐行过滤；SQL 只管作品公开与章节仍已发布（章节被删或撤回后评论也读不到，列出来点不开）。
 * 列表与计数共用这一个函数，两边口径因此一定一致。
 */
function queryMyVisibleComments(db: FirstPartyAuthDeps["db"], userId: number): MyCommentRow[] {
    const rows = db
        .query<MyCommentRow, [number]>(
            `SELECT c.id, c.parent_id, c.work_id, w.title AS work_title, c.chapter_id, ch.title AS chapter_title,
                    c.target_type, c.anchor_quote, c.body, c.created_at,
                    c.author_deleted_at, c.admin_removed_at, c.work_author_hidden_at
               FROM comments c
               JOIN works w ON w.id = c.work_id AND ${VISIBLE_WORK_SQL}
               LEFT JOIN chapters ch ON ch.id = c.chapter_id
              WHERE c.author_id = ?
                AND (c.chapter_id IS NULL OR (ch.status = 'published' AND ch.deleted_at IS NULL))
              ORDER BY c.created_at DESC, c.id DESC`,
        )
        .all(userId);
    return rows.filter((row) => commentSoftDeleteState(row) === null);
}

interface BookshelfRow extends WorkDbRow {
    readonly shelf_added_at: number;
}

export function mountMeRoutes(app: Hono, deps: MeRoutesDeps): void {
    mountReadingRoutes(app, deps);

    // 改作者笔名与简介：只带要改的字段，另一个不变；笔名 null 或空白串表示清掉。
    app.patch("/me/author-profile", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);

        const body = await readJsonBody(c, UpdateAuthorProfileRequest);
        const penName = body.penName === undefined ? undefined : normalizePenName(body.penName);
        const bio = body.bio === undefined ? undefined : normalizeAuthorBio(body.bio);

        const next = deps.db.transaction((): AuthorProfileResponse => {
            const current = queryAuthorProfile(deps.db, user.userId);
            const merged = {penName: penName === undefined ? current.penName : penName, bio: bio ?? current.bio};
            deps.db.query(`UPDATE author_profiles SET pen_name = ?, bio = ? WHERE user_id = ?`).run(merged.penName, merged.bio, user.userId);
            return merged;
        })();
        return c.json(next);
    });

    // 书架列表：不可见作品的条目留在表里，只是这里不出现，也不计入 total。
    app.get("/me/bookshelf", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        const limit = parsePageSize(c.req.query("limit"));
        const offset = cursorOffset(c.req.query("cursor"));

        const total =
            deps.db
                .query<{n: number}, [number]>(
                    `SELECT COUNT(*) AS n FROM bookshelf_items b JOIN works w ON w.id = b.work_id AND ${VISIBLE_WORK_SQL} WHERE b.user_id = ?`,
                )
                .get(user.userId)?.n ?? 0;
        const rows = deps.db
            .query<BookshelfRow, [number, number, number]>(
                `SELECT w.*, ${WORK_AUTHOR_COLUMNS}, b.added_at AS shelf_added_at
                   FROM bookshelf_items b
                   JOIN works w ON w.id = b.work_id AND ${VISIBLE_WORK_SQL}
                   LEFT JOIN author_profiles p ON p.user_id = w.author_id
                  WHERE b.user_id = ?
                  ORDER BY b.added_at DESC, b.work_id DESC
                  LIMIT ? OFFSET ?`,
            )
            .all(user.userId, limit, offset);

        const readChapterIndexes = queryReadChapterIndexes(
            deps.db,
            user.userId,
            rows.map((row) => row.id),
        );
        const items = rows.map((row): BookshelfItem => {
            const summary = serializeWorkSummary(row);
            return {
                workId: row.id,
                title: row.title,
                authorName: summary.author.displayName,
                authorUsername: summary.author.username,
                themeColor: summary.themeColor,
                hasCover: summary.hasCover,
                coverUrl: summary.coverUrl,
                serialStatus: summary.serialStatus,
                aiDisclosure: summary.aiDisclosure,
                publishedChapterCount: summary.publishedChapterCount,
                lastChapterPublishedAt: summary.lastChapterPublishedAt,
                addedAt: isoTime(row.shelf_added_at),
                // 没有阅读位置，或位置的章已不在已发布章里时为 null
                readChapterIndex: readChapterIndexes.get(row.id) ?? null,
            };
        });
        const nextCursor = offset + limit < total ? encodeCursor({offset: offset + limit}) : null;
        return c.json({items, total, nextCursor});
    });

    // 详情页的“加入书架”按钮状态：作品不存在或不可见时也回 false，不让这个接口成为探测作品的口子。
    app.get("/me/bookshelf/:workId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        const hit = deps.db
            .query<{ok: number}, [number, string]>(
                `SELECT 1 AS ok FROM bookshelf_items b JOIN works w ON w.id = b.work_id AND ${VISIBLE_WORK_SQL} WHERE b.user_id = ? AND b.work_id = ?`,
            )
            .get(user.userId, c.req.param("workId"));
        return c.json({inBookshelf: hit !== null});
    });

    // 加入书架：幂等，已在书架时保持原加入时间。
    app.put("/me/bookshelf/:workId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const workId = c.req.param("workId");
        const now = deps.clock.now();

        // 数条目数与插入在同一个写事务里（立即取写锁），两个请求在 499 条时不会都看到“还差一条”
        deps.db
            .transaction(() => {
                const visible = deps.db
                    .query<{ok: number}, [string]>(`SELECT 1 AS ok FROM works w WHERE w.id = ? AND ${VISIBLE_WORK_SQL}`)
                    .get(workId);
                if (visible === null) throw new NovelsFailure("not_found", "work not found");

                const existing = deps.db
                    .query<{ok: number}, [number, string]>(`SELECT 1 AS ok FROM bookshelf_items WHERE user_id = ? AND work_id = ?`)
                    .get(user.userId, workId);
                if (existing !== null) return;

                // 按条目数算，含已不可见作品的条目：它们仍占着表里的位置
                const count = deps.db
                    .query<{n: number}, [number]>(`SELECT COUNT(*) AS n FROM bookshelf_items WHERE user_id = ?`)
                    .get(user.userId)?.n ?? 0;
                if (count >= NOVELS_LIMITS.bookshelfMax) {
                    throw new NovelsFailure("shelf_full", "bookshelf is full", {details: {limit: NOVELS_LIMITS.bookshelfMax}});
                }
                deps.db.query(`INSERT INTO bookshelf_items (user_id, work_id, added_at) VALUES (?, ?, ?)`).run(user.userId, workId, now);
            })
            .immediate();
        return c.body(null, 204);
    });

    // 移出书架：幂等，作品已不可见时也能移出，用户靠它清掉列表里看不见的条目。
    app.delete("/me/bookshelf/:workId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        deps.db.query(`DELETE FROM bookshelf_items WHERE user_id = ? AND work_id = ?`).run(user.userId, c.req.param("workId"));
        return c.body(null, 204);
    });

    app.get("/me/comments", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        const limit = parsePageSize(c.req.query("limit"));
        const offset = cursorOffset(c.req.query("cursor"));

        const visible = queryMyVisibleComments(deps.db, user.userId);
        const items = visible.slice(offset, offset + limit).map(
            (row): MyCommentItem => ({
                id: row.id,
                parentId: row.parent_id,
                workId: row.work_id,
                workTitle: row.work_title,
                chapterId: row.chapter_id,
                chapterTitle: row.chapter_title,
                targetType: row.target_type as CommentTargetType,
                anchorQuote: row.anchor_quote,
                body: row.body,
                createdAt: isoTime(row.created_at),
            }),
        );
        const nextCursor = offset + limit < visible.length ? encodeCursor({offset: offset + limit}) : null;
        return c.json({items, total: visible.length, nextCursor});
    });

    app.get("/me/summary", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        const bookshelfCount =
            deps.db
                .query<{n: number}, [number]>(
                    `SELECT COUNT(*) AS n FROM bookshelf_items b JOIN works w ON w.id = b.work_id AND ${VISIBLE_WORK_SQL} WHERE b.user_id = ?`,
                )
                .get(user.userId)?.n ?? 0;
        const publicWorkCount =
            deps.db
                .query<{n: number}, [number]>(`SELECT COUNT(*) AS n FROM works w WHERE w.author_id = ? AND ${VISIBLE_WORK_SQL}`)
                .get(user.userId)?.n ?? 0;
        const summary: MeSummaryResponse = {
            bookshelfCount,
            // 与阅读历史的 total 同口径：作品与位置指向的章都对读者可见
            readingWorkCount: countVisibleReadingPositions(deps.db, user.userId),
            commentCount: queryMyVisibleComments(deps.db, user.userId).length,
            publicWorkCount,
        };
        return c.json(summary);
    });
}
