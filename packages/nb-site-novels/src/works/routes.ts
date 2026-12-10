/**
 * 作品路由（`site.novels` 输出 2、输出 3、输出 4、输出 5）：
 * - 公开作品列表 `GET /works`（支持 `sort=updated|newest|words`、`tag`、`serialStatus`、`aiDisclosure`、`q`、游标分页）
 * - 继续阅读批量水合 `POST /works/resume`（游客可用）
 * - 我的作品列表 `GET /studio/works`、`GET /me`
 * - 作品 CRUD：`POST /works`、`GET /works/:workId`、`PATCH /works/:workId`、`DELETE /works/:workId`
 * - `unlisted` 令牌轮换：`POST /works/:workId/unlisted-token/rotate`
 * - 封面上传/读取/删除：`PUT /works/:workId/cover`、`GET /works/:workId/cover`、`DELETE /works/:workId/cover`
 */

import type {Context, Hono} from "hono";

import {
    AI_DISCLOSURES,
    CreateWorkRequest,
    NOVELS_API_PREFIX,
    NOVELS_LIMITS,
    novelsPagePath,
    novelsPath,
    ReadingResumeRequest,
    SERIAL_STATUSES,
    UpdateWorkRequest,
    type ReadingResumeItem,
} from "@notnotype/nb-site-novels-contract";

import {deriveUnlistedToken} from "../auth/cookies";
import {evaluateWorkAccess, requireUser, type FirstPartyAuthDeps} from "../auth/session";
import type {BlobStore} from "../blobs";
import {validateCoverBytes} from "../covers";
import {generateId, sha256Hex} from "../crypto";
import {NovelsFailure, readJsonBody, readLimitedBytes} from "../errors";
import type {DualRateLimiter} from "../rate-limit";
import {assertDiskSpaceAvailable} from "../storage";
import {
    authorSummaryFromRow,
    decodeCursor,
    encodeCursor,
    normalizeSubtitle,
    normalizeSynopsis,
    normalizeTags,
    normalizeThemeColor,
    normalizeWorkTitle,
    parseTagsJson,
    queryPublishedReadingOrders,
    queryWorkById,
    serializeWorkDetail,
    serializeWorkSummary,
    type WorkDbRow,
} from "./helpers";

export interface WorksRoutesDeps extends FirstPartyAuthDeps {
    readonly dataDir: string;
    readonly blobs: BlobStore;
    readonly writeLimiter: DualRateLimiter;
    readonly clientIp: (c: Context) => string | null;
    readonly shutdownSignal?: AbortSignal;
}

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

function parsePageSize(raw: string | undefined): number {
    if (raw === undefined || raw === "") return DEFAULT_PAGE_SIZE;
    if (!/^\d+$/u.test(raw)) throw new NovelsFailure("bad_request", "invalid limit");
    const n = Number(raw);
    if (n < 1 || n > MAX_PAGE_SIZE) throw new NovelsFailure("bad_request", `limit must be 1..${String(MAX_PAGE_SIZE)}`);
    return n;
}

export function mountWorksRoutes(app: Hono, deps: WorksRoutesDeps): void {
    // 当前用户资料
    app.get("/me", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        return c.json({
            user: {
                id: user.userId,
                username: user.username,
                displayName: user.displayName,
                role: user.role,
            },
        });
    });

    // 公开书库列表（仅 public 且至少 1 章已发布？Spec：公开书库收录 `visibility = 'public'` 且未删除的作品）
    app.get("/works", (c) => {
        const limit = parsePageSize(c.req.query("limit"));
        const sort = c.req.query("sort") ?? "updated";
        if (sort !== "updated" && sort !== "newest" && sort !== "words") {
            throw new NovelsFailure("bad_request", "invalid sort parameter");
        }
        const tag = c.req.query("tag")?.trim().toLowerCase() ?? "";
        const serialStatus = c.req.query("serialStatus")?.trim() ?? "";
        if (serialStatus !== "" && !(SERIAL_STATUSES as readonly string[]).includes(serialStatus)) {
            throw new NovelsFailure("bad_request", "invalid serialStatus filter");
        }
        const aiDisclosure = c.req.query("aiDisclosure")?.trim() ?? "";
        if (aiDisclosure !== "" && !(AI_DISCLOSURES as readonly string[]).includes(aiDisclosure)) {
            throw new NovelsFailure("bad_request", "invalid aiDisclosure filter");
        }
        const q = c.req.query("q")?.trim().toLowerCase() ?? "";
        const cursor = decodeCursor<{offset?: number}>(c.req.query("cursor"));
        const offset = typeof cursor?.offset === "number" && Number.isInteger(cursor.offset) && cursor.offset >= 0 ? cursor.offset : 0;

        const orderBy =
            sort === "newest"
                ? "w.created_at DESC, w.id DESC"
                : sort === "words"
                  ? "w.word_count DESC, w.created_at DESC, w.id DESC"
                  : "COALESCE(w.last_chapter_published_at, w.created_at) DESC, w.id DESC";

        const where: string[] = [`w.visibility = 'public'`, `w.deleted_at IS NULL`];
        const params: (string | number)[] = [];
        if (serialStatus !== "") {
            where.push(`w.serial_status = ?`);
            params.push(serialStatus);
        }
        if (aiDisclosure !== "") {
            where.push(`w.ai_disclosure = ?`);
            params.push(aiDisclosure);
        }

        const rows = deps.db
            .query<WorkDbRow, (string | number)[]>(
                `SELECT w.*, p.username AS author_username, p.display_name AS author_display_name
                   FROM works w
                   LEFT JOIN author_profiles p ON p.user_id = w.author_id
                  WHERE ${where.join(" AND ")}
                  ORDER BY ${orderBy}`,
            )
            .all(...params);

        const filtered = rows.filter((row) => {
            if (tag !== "") {
                const tags = parseTagsJson(row.tags_json).map((t) => t.toLowerCase());
                if (!tags.includes(tag)) return false;
            }
            if (q !== "") {
                // 只搜卡面看得到的字段（标题、简介、作者显示名）：副标题和作者用户名卡面不显示，搜到了读者也看不出为什么命中
                const haystack = `${row.title}\n${row.synopsis}\n${row.author_display_name ?? ""}`.toLowerCase();
                if (!haystack.includes(q)) return false;
            }
            return true;
        });

        const page = filtered.slice(offset, offset + limit);
        const nextCursor = offset + limit < filtered.length ? encodeCursor({offset: offset + limit}) : null;
        return c.json({
            items: page.map(serializeWorkSummary),
            total: filtered.length,
            nextCursor,
        });
    });

    // 首页“继续阅读”条的批量水合：游客也有本地阅读记录，所以不要求登录；只读，不占写入限流。
    // 路径比 `/works/:workId` 多一段，且只有 POST，不会被详情路由吞掉。
    app.post(novelsPath.worksResume(), async (c) => {
        c.header("Cache-Control", "private, no-store");
        const body = await readJsonBody(c, ReadingResumeRequest);

        // 同一部作品只取第一项：客户端按最近阅读排序，靠前的是最新位置
        const wanted = new Map<string, string>();
        for (const item of body.items) {
            if (!wanted.has(item.workId)) wanted.set(item.workId, item.chapterId);
        }
        if (wanted.size === 0) return c.json({items: []});

        // 三次查询取完，不逐项查：作品、章、各作品已发布章的阅读顺序
        const workIds = [...wanted.keys()];
        const workRows = deps.db
            .query<WorkDbRow, string[]>(
                `SELECT w.*, p.username AS author_username, p.display_name AS author_display_name
                   FROM works w
                   LEFT JOIN author_profiles p ON p.user_id = w.author_id
                  WHERE w.id IN (${workIds.map(() => "?").join(", ")}) AND w.visibility = 'public' AND w.deleted_at IS NULL`,
            )
            .all(...workIds);
        const works = new Map(workRows.map((row) => [row.id, row]));

        const chapterIds = [...new Set(wanted.values())];
        const chapterRows = deps.db
            .query<{id: string; work_id: string; title: string}, string[]>(
                `SELECT id, work_id, title FROM chapters
                  WHERE id IN (${chapterIds.map(() => "?").join(", ")}) AND deleted_at IS NULL AND status = 'published'`,
            )
            .all(...chapterIds);
        const chapters = new Map(chapterRows.map((row) => [row.id, row]));

        const visibleWorkIds = workIds.filter((workId) => {
            const chapter = chapters.get(wanted.get(workId)!);
            return works.has(workId) && chapter !== undefined && chapter.work_id === workId;
        });
        const orders = queryPublishedReadingOrders(deps.db, visibleWorkIds);

        const items: ReadingResumeItem[] = visibleWorkIds.map((workId) => {
            const work = works.get(workId)!;
            const chapter = chapters.get(wanted.get(workId)!)!;
            const summary = serializeWorkSummary(work);
            return {
                workId,
                title: work.title,
                authorName: authorSummaryFromRow(work.author_id, work.author_username, work.author_display_name).displayName,
                themeColor: summary.themeColor,
                hasCover: summary.hasCover,
                coverUrl: summary.coverUrl,
                chapterId: chapter.id,
                chapterTitle: chapter.title,
                chapterIndex: orders.get(workId)!.indexOf(chapter.id) + 1,
                publishedChapterCount: work.published_chapter_count,
            };
        });
        return c.json({items});
    });

    // 我的创作作品列表（对齐 site.novels GET /studio/works，包含 draft / unlisted / public / removed）
    app.get("/studio/works", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        const limit = parsePageSize(c.req.query("limit"));
        const cursor = decodeCursor<{offset?: number}>(c.req.query("cursor"));
        const offset = typeof cursor?.offset === "number" && Number.isInteger(cursor.offset) && cursor.offset >= 0 ? cursor.offset : 0;

        const rows = deps.db
            .query<WorkDbRow, [number]>(
                `SELECT w.*, p.username AS author_username, p.display_name AS author_display_name
                   FROM works w
                   LEFT JOIN author_profiles p ON p.user_id = w.author_id
                  WHERE w.author_id = ? AND w.deleted_at IS NULL
                  ORDER BY w.updated_at DESC, w.id DESC`,
            )
            .all(user.userId);
        const page = rows.slice(offset, offset + limit);
        const nextCursor = offset + limit < rows.length ? encodeCursor({offset: offset + limit}) : null;
        return c.json({
            items: page.map(serializeWorkSummary),
            total: rows.length,
            nextCursor,
        });
    });

    // 创建作品
    app.post("/works", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);

        const body = await readJsonBody(c, CreateWorkRequest);
        const title = normalizeWorkTitle(body.title);
        const subtitle = normalizeSubtitle(body.subtitle);
        const synopsis = normalizeSynopsis(body.synopsis);
        const themeColor = normalizeThemeColor(body.themeColor);
        const tags = normalizeTags(body.tags);
        const serialStatus = body.serialStatus ?? "ongoing";
        const visibility = body.visibility ?? "draft";
        const commentsEnabled = body.commentsEnabled ?? true;

        const id = generateId("w");
        const now = deps.clock.now();

        deps.db
            .query(
                `INSERT INTO works (
                    id, author_id, title, subtitle, synopsis, theme_color,
                    ai_disclosure, serial_status, visibility, comments_enabled, tags_json,
                    unlisted_token_version, toc_version, word_count, published_chapter_count,
                    created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, 0, ?, ?)`,
            )
            .run(
                id,
                user.userId,
                title,
                subtitle,
                synopsis,
                themeColor,
                body.aiDisclosure,
                serialStatus,
                visibility,
                commentsEnabled ? 1 : 0,
                JSON.stringify(tags),
                now,
                now,
            );

        const created = queryWorkById(deps.db, id)!;
        return c.json(serializeWorkDetail(created, {includeAuthorFields: true, sessionSecret: deps.config.sessionSecret}), 201);
    });

    // 作品详情
    app.get("/works/:workId", async (c) => {
        const work = queryWorkById(deps.db, c.req.param("workId"));
        const {via} = await evaluateWorkAccess(c, deps, work, {allowAdminRemoved: true});
        return c.json(
            serializeWorkDetail(work!, {
                includeAuthorFields: via === "author" || via === "admin",
                sessionSecret: deps.config.sessionSecret,
            }),
        );
    });

    // 更新作品元信息（t04 审查 B1/B3/I8：读完请求体后在写事务内重读作品，拒绝已下架作品编辑，unlisted 切出自动递增令牌版本）
    app.patch("/works/:workId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);

        const workId = c.req.param("workId");
        const body = await readJsonBody(c, UpdateWorkRequest);
        const parsedTitle = body.title !== undefined ? normalizeWorkTitle(body.title) : undefined;
        const parsedSubtitle = body.subtitle !== undefined ? normalizeSubtitle(body.subtitle) : undefined;
        const parsedSynopsis = body.synopsis !== undefined ? normalizeSynopsis(body.synopsis) : undefined;
        const parsedThemeColor = body.themeColor !== undefined ? normalizeThemeColor(body.themeColor) : undefined;
        const parsedTagsJson = body.tags !== undefined ? JSON.stringify(normalizeTags(body.tags)) : undefined;
        const now = deps.clock.now();

        const updated = deps.db.transaction(() => {
            const work = queryWorkById(deps.db, workId);
            if (work === null) throw new NovelsFailure("not_found", "work not found");
            if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can edit this work");
            if (work.visibility === "removed") {
                throw new NovelsFailure("forbidden", "removed work cannot be modified by author");
            }

            const title = parsedTitle ?? work.title;
            const subtitle = parsedSubtitle ?? work.subtitle;
            const synopsis = parsedSynopsis ?? work.synopsis;
            const themeColor = body.themeColor !== undefined ? (parsedThemeColor ?? null) : work.theme_color;
            const aiDisclosure = body.aiDisclosure ?? work.ai_disclosure;
            const serialStatus = body.serialStatus ?? work.serial_status;
            const visibility = body.visibility ?? work.visibility;
            const commentsEnabled = body.commentsEnabled !== undefined ? (body.commentsEnabled ? 1 : 0) : work.comments_enabled;
            const tagsJson = parsedTagsJson ?? work.tags_json;
            // 从 unlisted 切至 draft / public 时立即递增令牌版本，防止日后切回 unlisted 时旧 ?key= 复活（t04 审查 B3）
            const nextTokenVersion =
                work.visibility === "unlisted" && visibility !== "unlisted"
                    ? work.unlisted_token_version + 1
                    : work.unlisted_token_version;

            const res = deps.db
                .query(
                    `UPDATE works
                        SET title = ?, subtitle = ?, synopsis = ?, theme_color = ?,
                            ai_disclosure = ?, serial_status = ?, visibility = ?,
                            comments_enabled = ?, tags_json = ?, unlisted_token_version = ?, updated_at = ?
                      WHERE id = ? AND deleted_at IS NULL AND visibility <> 'removed'`,
                )
                .run(
                    title,
                    subtitle,
                    synopsis,
                    themeColor,
                    aiDisclosure,
                    serialStatus,
                    visibility,
                    commentsEnabled,
                    tagsJson,
                    nextTokenVersion,
                    now,
                    work.id,
                );
            if (res.changes === 0) {
                throw new NovelsFailure("forbidden", "removed work cannot be modified by author");
            }
            return queryWorkById(deps.db, work.id)!;
        })();

        return c.json(serializeWorkDetail(updated, {includeAuthorFields: true, sessionSecret: deps.config.sessionSecret}));
    });

    // 软删作品：同步解除封面引用并按全表零引用检查纳入延迟回收队列，与备份清单及隐私政策承诺一致（t04 B6 + gpt-6.2-sol #16）
    app.delete("/works/:workId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);

        const workId = c.req.param("workId");
        const now = deps.clock.now();
        deps.db.transaction(() => {
            const work = queryWorkById(deps.db, workId);
            if (work === null) throw new NovelsFailure("not_found", "work not found");
            if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can delete this work");
            const prevRel = work.cover_blob_rel;
            deps.db
                .query(
                    `UPDATE works
                        SET deleted_at = ?, cover_blob_rel = NULL, cover_mime = NULL, cover_width = NULL, cover_height = NULL, updated_at = ?
                      WHERE id = ?`,
                )
                .run(now, now, work.id);
            if (prevRel !== null) {
                const stillUsed = deps.db
                    .query<{c: number}, [string]>(`SELECT COUNT(*) AS c FROM works WHERE cover_blob_rel = ?`)
                    .get(prevRel);
                if ((stillUsed?.c ?? 0) === 0) {
                    deps.db.query(`INSERT OR IGNORE INTO deleted_blobs (rel_path, deleted_at) VALUES (?, ?)`).run(prevRel, now);
                }
            }
        })();
        return c.body(null, 204);
    });

    // 轮换 unlisted 分享令牌（立即失效旧 ?key= 与旧票据 Cookie）
    app.post("/works/:workId/unlisted-token/rotate", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);

        const workId = c.req.param("workId");
        const now = deps.clock.now();
        const nextVersion = deps.db.transaction(() => {
            const work = queryWorkById(deps.db, workId);
            if (work === null) throw new NovelsFailure("not_found", "work not found");
            if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can rotate share token");
            if (work.visibility === "removed") {
                throw new NovelsFailure("forbidden", "removed work cannot rotate share token");
            }
            const version = work.unlisted_token_version + 1;
            const res = deps.db
                .query(`UPDATE works SET unlisted_token_version = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL AND visibility <> 'removed'`)
                .run(version, now, work.id);
            if (res.changes === 0) throw new NovelsFailure("forbidden", "removed work cannot rotate share token");
            return version;
        })();

        const token = deriveUnlistedToken(deps.config.sessionSecret, workId, nextVersion);
        return c.json({
            unlistedTokenVersion: nextVersion,
            unlistedSharePath: `${novelsPagePath.work(workId)}?key=${encodeURIComponent(token)}`,
        });
    });

    // 上传或替换封面（支持 raw 二进制 image/png|jpeg|webp 或 multipart/form-data 中的 file 字段）
    app.put("/works/:workId/cover", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);

        const workId = c.req.param("workId");
        const precheck = queryWorkById(deps.db, workId);
        if (precheck === null) throw new NovelsFailure("not_found", "work not found");
        if (precheck.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can upload cover");
        if (precheck.visibility === "removed") throw new NovelsFailure("forbidden", "removed work cannot upload cover");

        assertDiskSpaceAvailable(deps.dataDir, deps.config.minFreeBytes, deps.log);
        if (deps.shutdownSignal?.aborted) {
            throw new NovelsFailure("unavailable", "server is shutting down");
        }
        const timeoutSignal = AbortSignal.timeout(30_000);
        const readSignal =
            deps.shutdownSignal !== undefined ? AbortSignal.any([deps.shutdownSignal, timeoutSignal]) : timeoutSignal;

        const contentType = c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
        let bytes: Uint8Array;
        if (contentType === "multipart/form-data") {
            const rawBody = await readLimitedBytes(c.req.raw, NOVELS_LIMITS.coverMaxBytes + 256 * 1024, readSignal);
            const synthetic = new Request("https://novels.invalid/cover", {
                method: "PUT",
                headers: {"content-type": c.req.header("content-type") ?? "multipart/form-data"},
                body: rawBody,
            });
            const form = await synthetic.formData().catch(() => {
                throw new NovelsFailure("bad_request", "malformed multipart/form-data body");
            });
            const entry = form.get("file") ?? form.get("cover");
            if (!(entry instanceof File)) {
                throw new NovelsFailure("bad_request", "multipart upload requires a 'file' field");
            }
            bytes = new Uint8Array(await entry.arrayBuffer());
        } else if (contentType === "image/png" || contentType === "image/jpeg" || contentType === "image/webp" || contentType === "application/octet-stream") {
            bytes = await readLimitedBytes(c.req.raw, NOVELS_LIMITS.coverMaxBytes, readSignal);
        } else {
            throw new NovelsFailure("unsupported_media_type", "cover upload expects PNG, JPEG, WebP, or multipart/form-data");
        }

        const validated = validateCoverBytes(bytes);
        const relPath = deps.blobs.put("covers", bytes, validated.ext);
        const now = deps.clock.now();

        try {
            deps.db.transaction(() => {
                const work = queryWorkById(deps.db, workId);
                if (work === null) throw new NovelsFailure("not_found", "work not found");
                if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can upload cover");
                if (work.visibility === "removed") throw new NovelsFailure("forbidden", "removed work cannot upload cover");

                const prevRel = work.cover_blob_rel;
                const res = deps.db
                    .query(
                        `UPDATE works
                            SET cover_blob_rel = ?, cover_mime = ?, cover_width = ?, cover_height = ?, updated_at = ?
                          WHERE id = ? AND deleted_at IS NULL AND visibility <> 'removed'`,
                    )
                    .run(relPath, validated.mime, validated.width, validated.height, now, work.id);
                if (res.changes === 0) throw new NovelsFailure("forbidden", "removed work cannot upload cover");
                // 若新封面恰好复用之前被标为待删的同一内容哈希，撤销其待删标记
                deps.db.query(`DELETE FROM deleted_blobs WHERE rel_path = ?`).run(relPath);
                if (prevRel !== null && prevRel !== relPath) {
                    const stillUsed = deps.db
                        .query<{c: number}, [string]>(`SELECT COUNT(*) AS c FROM works WHERE cover_blob_rel = ?`)
                        .get(prevRel);
                    if ((stillUsed?.c ?? 0) === 0) {
                        deps.db.query(`INSERT OR IGNORE INTO deleted_blobs (rel_path, deleted_at) VALUES (?, ?)`).run(prevRel, now);
                    }
                }
            })();
        } catch (error) {
            // 事务失败时若新落盘对象在全表零引用，纳入待删队列防孤儿对象残留（t04 审查 I18）
            const used = deps.db
                .query<{c: number}, [string]>(`SELECT COUNT(*) AS c FROM works WHERE cover_blob_rel = ?`)
                .get(relPath);
            if ((used?.c ?? 0) === 0) {
                deps.db.query(`INSERT OR IGNORE INTO deleted_blobs (rel_path, deleted_at) VALUES (?, ?)`).run(relPath, now);
            }
            throw error;
        }

        return c.json({
            hasCover: true as const,
            coverUrl: `${NOVELS_API_PREFIX}${novelsPath.workCover(workId)}`,
            mime: validated.mime,
            width: validated.width,
            height: validated.height,
        });
    });

    // 读取封面（与作品可见性完全一致，非 public 强设 private, no-store；带沙箱 CSP 与 CORP，t04 审查 I11）
    app.get("/works/:workId/cover", async (c) => {
        const work = queryWorkById(deps.db, c.req.param("workId"));
        await evaluateWorkAccess(c, deps, work, {allowAdminRemoved: true});
        if (work!.cover_blob_rel === null || work!.cover_mime === null) {
            throw new NovelsFailure("not_found", "cover not found");
        }
        const bytes = deps.blobs.get(work!.cover_blob_rel);
        if (bytes === null) {
            throw new NovelsFailure("not_found", "cover file missing");
        }
        const etag = `"${sha256Hex(work!.cover_blob_rel).slice(0, 24)}"`;
        const securityHeaders: Record<string, string> = {
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cross-Origin-Resource-Policy": "same-origin",
            ETag: etag,
            // 稳定封面 URL 下架/改私密后必须立刻不可从新鲜缓存读取：公开封面改用 no-cache（每次回源鉴权后再 304，gpt-6.2-sol #10）
            "Cache-Control": work!.visibility === "public" ? "public, no-cache" : "private, no-store",
        };
        if (c.req.header("If-None-Match") === etag) {
            return new Response(null, {status: 304, headers: securityHeaders});
        }
        return new Response(bytes, {
            status: 200,
            headers: {
                ...securityHeaders,
                "Content-Type": work!.cover_mime,
                "Content-Length": String(bytes.byteLength),
            },
        });
    });

    // 删除封面
    app.delete("/works/:workId/cover", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);

        const workId = c.req.param("workId");
        const now = deps.clock.now();
        deps.db.transaction(() => {
            const work = queryWorkById(deps.db, workId);
            if (work === null) throw new NovelsFailure("not_found", "work not found");
            if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can delete cover");
            if (work.visibility === "removed") throw new NovelsFailure("forbidden", "removed work cannot delete cover");
            const prevRel = work.cover_blob_rel;
            deps.db
                .query(
                    `UPDATE works
                        SET cover_blob_rel = NULL, cover_mime = NULL, cover_width = NULL, cover_height = NULL, updated_at = ?
                      WHERE id = ? AND deleted_at IS NULL AND visibility <> 'removed'`,
                )
                .run(now, work.id);
            if (prevRel !== null) {
                const stillUsed = deps.db
                    .query<{c: number}, [string]>(`SELECT COUNT(*) AS c FROM works WHERE cover_blob_rel = ?`)
                    .get(prevRel);
                if ((stillUsed?.c ?? 0) === 0) {
                    deps.db.query(`INSERT OR IGNORE INTO deleted_blobs (rel_path, deleted_at) VALUES (?, ?)`).run(prevRel, now);
                }
            }
        })();
        return c.body(null, 204);
    });
}
