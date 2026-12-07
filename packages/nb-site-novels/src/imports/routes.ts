/**
 * 两步 `.txt`/`.md` 批量导入路由（`site.novels` 输出 10、I15/I16）：
 * - `POST /works/:workId/imports`：流式限长读取 multipart（上限 15 MB + 少量表单开销，单作者最多 3 个活跃暂存会话），
 *   解析并把各预览项落盘至 `<dataDir>/tmp/novels-imports/<importId>/`；
 * - `GET /works/:workId/imports/:importId`：读取暂存预览清单；
 * - `GET /works/:workId/imports/:importId/items/:itemId`：按需读取单项正文供前端预览；
 * - `POST /works/:workId/imports/:importId/commit`：校验 `expectedTocVersion`、幂等键、直发上限 200 章，
 *   直发前在事务外全量跑净化（任一章 `malformed_comment_tag` 整批原子拒绝 422），事务内写入章节与草稿/修订并清理暂存目录；
 * - `DELETE /works/:workId/imports/:importId`：取消导入并立即删除暂存目录。
 */

import {mkdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import type {Context, Hono} from "hono";

import {
    codePointLength,
    ImportCommitRequest,
    NOVELS_LIMITS,
    novelsPath,
    type ImportCommitResponse,
    type ImportPreviewItem,
    type ImportWarning,
} from "@notnotype/nb-site-novels-contract";

import {requireUser, type FirstPartyAuthDeps} from "../auth/session";
import {assignParagraphKeys, type AssignedBlock} from "../comments/migration";
import {sanitizeChapterMarkdown, sanitizePlainMetadata, type SanitizedChapter} from "../content/sanitizer";
import {generateId, isoTime} from "../crypto";
import {NovelsFailure, readJsonBody, readLimitedBytes} from "../errors";
import type {DualRateLimiter} from "../rate-limit";
import {assertDiskSpaceAvailable} from "../storage";
import {queryWorkById, recomputeWorkStats} from "../works/helpers";
import {parseUploadedFiles} from "./parser";

export interface ImportsRoutesDeps extends FirstPartyAuthDeps {
    readonly dataDir: string;
    readonly writeLimiter: DualRateLimiter;
    readonly clientIp: (c: Context) => string | null;
}

const IMPORT_TTL_MS = 2 * 3_600_000;
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;
const MAX_CONCURRENT_IMPORTS_PER_AUTHOR = 3;

interface ImportSessionRow {
    readonly id: string;
    readonly work_id: string;
    readonly author_id: number;
    readonly status: string;
    readonly mode: string;
    readonly total_bytes: number;
    readonly encoding_detected: string;
    readonly encoding_warning: number;
    readonly idempotency_key: string | null;
    readonly result_json: string | null;
    readonly created_at: number;
    readonly updated_at: number;
    readonly expires_at: number;
}

interface ImportItemRow {
    readonly id: string;
    readonly import_id: string;
    readonly seq: number;
    readonly title: string;
    readonly source_name: string;
    readonly source_range: string;
    readonly is_preface: number;
    readonly word_count: number;
    readonly excerpt: string;
    readonly warnings_json: string;
    readonly content_file: string;
}

export function importsTmpRoot(dataDir: string): string {
    return join(dataDir, "tmp", "novels-imports");
}

export function importSessionDir(dataDir: string, importId: string): string {
    return join(importsTmpRoot(dataDir), importId);
}

function parseWarnings(raw: string): ImportWarning[] {
    try {
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed) ? (parsed.filter((x): x is ImportWarning => typeof x === "string")) : [];
    } catch {
        return [];
    }
}

function serializePreviewItem(row: ImportItemRow): ImportPreviewItem {
    return {
        id: row.id,
        seq: row.seq,
        title: row.title,
        sourceName: row.source_name,
        sourceRange: row.source_range,
        isPreface: row.is_preface === 1,
        wordCount: row.word_count,
        excerpt: row.excerpt,
        warnings: parseWarnings(row.warnings_json),
    };
}

export function mountImportsRoutes(app: Hono, deps: ImportsRoutesDeps): void {
    // 1. 上传文件并生成两步导入预览暂存
    app.post("/works/:workId/imports", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const work = queryWorkById(deps.db, c.req.param("workId"));
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can import chapters");

        assertDiskSpaceAvailable(deps.dataDir, deps.config.minFreeBytes, deps.log);

        const now = deps.clock.now();
        // 先清理该作者已过期的暂存会话，再检查活跃会话数上限（3 个）
        const activeCount = deps.db
            .query<{c: number}, [number, number]>(
                `SELECT COUNT(*) AS c FROM import_sessions WHERE author_id = ? AND status = 'staged' AND expires_at > ?`,
            )
            .get(user.userId, now);
        if ((activeCount?.c ?? 0) >= MAX_CONCURRENT_IMPORTS_PER_AUTHOR) {
            throw new NovelsFailure("rate_limited", "too many active staged import sessions; commit or cancel an existing one first");
        }

        const contentType = c.req.header("content-type") ?? "";
        if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
            throw new NovelsFailure("unsupported_media_type", "imports endpoint requires multipart/form-data");
        }

        // 流式字节上限读取整个请求体（15 MB + 少量表单头开销），防止恶意超大上传打爆内存
        const rawBody = await readLimitedBytes(c.req.raw, NOVELS_LIMITS.importMaxBytes + MULTIPART_OVERHEAD_BYTES);
        const synthetic = new Request("https://novels.invalid/imports", {
            method: "POST",
            headers: {"content-type": contentType},
            body: rawBody,
        });
        const form = await synthetic.formData();

        const uploaded: Array<{readonly name: string; readonly bytes: Uint8Array}> = [];
        let totalFileBytes = 0;
        for (const [field, value] of form.entries()) {
            if (field !== "files" && field !== "file") continue;
            if (!(value instanceof File)) continue;
            const bytes = new Uint8Array(await value.arrayBuffer());
            totalFileBytes += bytes.byteLength;
            if (totalFileBytes > NOVELS_LIMITS.importMaxBytes) {
                throw new NovelsFailure("payload_too_large", "uploaded files exceed 15 MB total limit");
            }
            uploaded.push({name: value.name || "chapter.txt", bytes});
            if (uploaded.length > NOVELS_LIMITS.importMaxFiles) {
                throw new NovelsFailure("payload_too_large", `too many files (max ${String(NOVELS_LIMITS.importMaxFiles)})`);
            }
        }

        const parsed = parseUploadedFiles(uploaded);
        const importId = generateId("imp");
        const dir = importSessionDir(deps.dataDir, importId);
        mkdirSync(dir, {recursive: true, mode: 0o700});

        try {
            const itemsToInsert: Array<{
                readonly id: string;
                readonly seq: number;
                readonly title: string;
                readonly sourceName: string;
                readonly sourceRange: string;
                readonly isPreface: boolean;
                readonly wordCount: number;
                readonly excerpt: string;
                readonly warnings: readonly ImportWarning[];
                readonly contentFile: string;
            }> = [];

            for (const item of parsed.items) {
                const itemId = generateId("item");
                const fileName = `${String(item.seq).padStart(5, "0")}_${itemId}.md`;
                writeFileSync(join(dir, fileName), item.contentMd, {encoding: "utf8", mode: 0o600});
                itemsToInsert.push({
                    id: itemId,
                    seq: item.seq,
                    title: item.title,
                    sourceName: item.sourceName,
                    sourceRange: item.sourceRange,
                    isPreface: item.isPreface,
                    wordCount: item.wordCount,
                    excerpt: item.excerpt,
                    warnings: item.warnings,
                    contentFile: fileName,
                });
            }

            const expiresAt = now + IMPORT_TTL_MS;
            deps.db.transaction(() => {
                deps.db
                    .query(
                        `INSERT INTO import_sessions (
                            id, work_id, author_id, status, mode, total_bytes, encoding_detected, encoding_warning,
                            created_at, updated_at, expires_at
                         ) VALUES (?, ?, ?, 'staged', ?, ?, ?, ?, ?, ?, ?)`,
                    )
                    .run(
                        importId,
                        work.id,
                        user.userId,
                        parsed.mode,
                        totalFileBytes,
                        parsed.encoding,
                        parsed.encodingWarning ? 1 : 0,
                        now,
                        now,
                        expiresAt,
                    );
                const stmt = deps.db.query(
                    `INSERT INTO import_items (
                        id, import_id, seq, title, source_name, source_range, is_preface,
                        word_count, excerpt, warnings_json, content_file
                     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                );
                for (const item of itemsToInsert) {
                    stmt.run(
                        item.id,
                        importId,
                        item.seq,
                        item.title,
                        item.sourceName,
                        item.sourceRange,
                        item.isPreface ? 1 : 0,
                        item.wordCount,
                        item.excerpt,
                        JSON.stringify(item.warnings),
                        item.contentFile,
                    );
                }
            })();

            return c.json(
                {
                    importId,
                    workId: work.id,
                    mode: parsed.mode,
                    encodingDetected: parsed.encoding,
                    encodingWarning: parsed.encodingWarning,
                    totalBytes: totalFileBytes,
                    expiresAt: isoTime(expiresAt),
                    items: itemsToInsert.map((item) => ({
                        id: item.id,
                        seq: item.seq,
                        title: item.title,
                        sourceName: item.sourceName,
                        sourceRange: item.sourceRange,
                        isPreface: item.isPreface,
                        wordCount: item.wordCount,
                        excerpt: item.excerpt,
                        warnings: [...item.warnings],
                    })),
                },
                201,
            );
        } catch (error) {
            rmSync(dir, {recursive: true, force: true});
            throw error;
        }
    });

    // 2. 读取暂存导入预览
    app.get("/works/:workId/imports/:importId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        const work = queryWorkById(deps.db, c.req.param("workId"));
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can view imports");

        const session = deps.db
            .query<ImportSessionRow, [string, string]>(`SELECT * FROM import_sessions WHERE id = ? AND work_id = ?`)
            .get(c.req.param("importId"), work.id);
        if (session === null || session.status !== "staged" || session.expires_at <= deps.clock.now()) {
            throw new NovelsFailure("not_found", "import session not found or expired");
        }
        const items = deps.db
            .query<ImportItemRow, [string]>(`SELECT * FROM import_items WHERE import_id = ? ORDER BY seq ASC`)
            .all(session.id);

        return c.json({
            importId: session.id,
            workId: session.work_id,
            mode: session.mode as "single" | "multi",
            encodingDetected: session.encoding_detected,
            encodingWarning: session.encoding_warning === 1,
            totalBytes: session.total_bytes,
            expiresAt: isoTime(session.expires_at),
            items: items.map(serializePreviewItem),
        });
    });

    // 3. 按需读取单条预览项正文
    app.get("/works/:workId/imports/:importId/items/:itemId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        const work = queryWorkById(deps.db, c.req.param("workId"));
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can view import items");

        const session = deps.db
            .query<ImportSessionRow, [string, string]>(`SELECT * FROM import_sessions WHERE id = ? AND work_id = ?`)
            .get(c.req.param("importId"), work.id);
        if (session === null || session.status !== "staged" || session.expires_at <= deps.clock.now()) {
            throw new NovelsFailure("not_found", "import session not found or expired");
        }
        const item = deps.db
            .query<ImportItemRow, [string, string]>(`SELECT * FROM import_items WHERE id = ? AND import_id = ?`)
            .get(c.req.param("itemId"), session.id);
        if (item === null) throw new NovelsFailure("not_found", "import item not found");

        let contentMd: string;
        try {
            contentMd = readFileSync(join(importSessionDir(deps.dataDir, session.id), item.content_file), "utf8");
        } catch {
            throw new NovelsFailure("not_found", "import item content missing");
        }
        return c.json({
            ...serializePreviewItem(item),
            contentMd,
        });
    });

    // 4. 确认提交导入（支持 exclude、mergeWithPrevious、改名、草稿/直发、expectedTocVersion、幂等）
    app.post("/works/:workId/imports/:importId/commit", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const work = queryWorkById(deps.db, c.req.param("workId"));
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can commit imports");

        const body = await readJsonBody(c, ImportCommitRequest, 2 * 1024 * 1024);
        const now = deps.clock.now();
        const session = deps.db
            .query<ImportSessionRow, [string, string]>(`SELECT * FROM import_sessions WHERE id = ? AND work_id = ?`)
            .get(c.req.param("importId"), work.id);
        if (session === null) throw new NovelsFailure("not_found", "import session not found");

        // 幂等重放
        if (
            session.status === "committed" &&
            body.idempotencyKey !== undefined &&
            session.idempotency_key === body.idempotencyKey &&
            session.result_json !== null
        ) {
            return c.json(JSON.parse(session.result_json) as ImportCommitResponse);
        }
        if (session.status !== "staged" || session.expires_at <= now) {
            throw new NovelsFailure("not_found", "import session not found or expired");
        }

        const storedItems = deps.db
            .query<ImportItemRow, [string]>(`SELECT * FROM import_items WHERE import_id = ? ORDER BY seq ASC`)
            .all(session.id);

        // 按提交调整清单合并、过滤、改名
        const overrides = new Map<string, {title?: string; exclude?: boolean; mergeWithPrevious?: boolean}>();
        if (body.items !== undefined) {
            for (const ov of body.items) overrides.set(ov.itemId, ov);
        }

        const dir = importSessionDir(deps.dataDir, session.id);
        const prepared: Array<{title: string; contentMd: string; kind: "chapter" | "prologue"}> = [];
        for (const row of storedItems) {
            const ov = overrides.get(row.id);
            if (ov?.exclude === true) continue;
            let contentMd: string;
            try {
                contentMd = readFileSync(join(dir, row.content_file), "utf8");
            } catch {
                throw new NovelsFailure("not_found", "staged import content missing");
            }
            const title = (ov?.title ?? row.title).trim();
            if (ov?.mergeWithPrevious === true && prepared.length > 0) {
                const prev = prepared[prepared.length - 1]!;
                prev.contentMd = `${prev.contentMd}\n\n${contentMd}`;
                continue;
            }
            prepared.push({
                title: title === "" ? row.title : title,
                contentMd,
                kind: row.is_preface === 1 ? "prologue" : "chapter",
            });
        }

        if (prepared.length === 0) {
            throw new NovelsFailure("bad_request", "at least one chapter must remain after import adjustments");
        }
        if (prepared.length > NOVELS_LIMITS.importMaxChapters) {
            throw new NovelsFailure("payload_too_large", `import exceeds max chapter limit (${String(NOVELS_LIMITS.importMaxChapters)})`);
        }
        if (body.initialStatus === "published" && prepared.length > NOVELS_LIMITS.importMaxDirectPublishChapters) {
            throw new NovelsFailure(
                "payload_too_large",
                `direct publish import allows at most ${String(NOVELS_LIMITS.importMaxDirectPublishChapters)} chapters; import as draft instead`,
            );
        }

        // 校验每章标题与字数上限；若 initialStatus === "published"，在写事务外先完成全部章节净化（任一失败整体 422）
        const sanitizedList: Array<{
            readonly title: string;
            readonly kind: "chapter" | "prologue";
            readonly contentMd: string;
            readonly sanitized?: SanitizedChapter;
            readonly blocks?: readonly AssignedBlock[];
        }> = [];

        for (const ch of prepared) {
            if (codePointLength(ch.title) < NOVELS_LIMITS.chapterTitleMin || codePointLength(ch.title) > NOVELS_LIMITS.chapterTitleMax) {
                throw new NovelsFailure("bad_request", "chapter title length out of range");
            }
            if (codePointLength(ch.contentMd) > NOVELS_LIMITS.chapterContentMax) {
                throw new NovelsFailure("payload_too_large", `chapter '${ch.title}' exceeds ${String(NOVELS_LIMITS.chapterContentMax)} code points`);
            }
            if (body.initialStatus === "published") {
                const safeTitle = sanitizePlainMetadata(ch.title, "title");
                const sanitized = sanitizeChapterMarkdown(ch.contentMd, {title: safeTitle});
                const blocks = assignParagraphKeys(null, sanitized.blocks, "reset");
                sanitizedList.push({title: safeTitle, kind: ch.kind, contentMd: ch.contentMd, sanitized, blocks});
            } else {
                sanitizedList.push({title: ch.title, kind: ch.kind, contentMd: ch.contentMd});
            }
        }

        const targetVolumeId = body.volumeId ?? null;
        const result: ImportCommitResponse = deps.db.transaction(() => {
            const freshSession = deps.db
                .query<ImportSessionRow, [string]>(`SELECT * FROM import_sessions WHERE id = ?`)
                .get(session.id);
            if (
                freshSession !== null &&
                freshSession.status === "committed" &&
                body.idempotencyKey !== undefined &&
                freshSession.idempotency_key === body.idempotencyKey &&
                freshSession.result_json !== null
            ) {
                return JSON.parse(freshSession.result_json) as ImportCommitResponse;
            }
            if (freshSession === null || freshSession.status !== "staged") {
                throw new NovelsFailure("not_found", "import session already closed");
            }

            if (targetVolumeId !== null) {
                const vol = deps.db
                    .query<{id: string}, [string, string]>(`SELECT id FROM volumes WHERE id = ? AND work_id = ? AND deleted_at IS NULL`)
                    .get(targetVolumeId, work.id);
                if (vol === null) throw new NovelsFailure("bad_request", "target volume not found");
            }

            const tocRes = deps.db
                .query(`UPDATE works SET toc_version = toc_version + 1, updated_at = ? WHERE id = ? AND deleted_at IS NULL AND toc_version = ?`)
                .run(now, work.id, body.expectedTocVersion);
            if (tocRes.changes === 0) {
                throw new NovelsFailure("toc_conflict", "table of contents version conflict");
            }
            const nextTocVersion = body.expectedTocVersion + 1;

            const maxRow =
                targetVolumeId === null
                    ? deps.db
                          .query<{m: number | null}, [string]>(
                              `SELECT MAX(sort_order) AS m FROM chapters WHERE work_id = ? AND volume_id IS NULL AND deleted_at IS NULL`,
                          )
                          .get(work.id)
                    : deps.db
                          .query<{m: number | null}, [string, string]>(
                              `SELECT MAX(sort_order) AS m FROM chapters WHERE work_id = ? AND volume_id = ? AND deleted_at IS NULL`,
                          )
                          .get(work.id, targetVolumeId);
            let nextSort = (maxRow?.m ?? -1) + 1;

            const insertChapter = deps.db.query(
                `INSERT INTO chapters (
                    id, work_id, volume_id, title, kind, sort_order, status,
                    published_revision_id, latest_revision_id, first_published_at, created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            );
            const insertDraft = deps.db.query(
                `INSERT INTO chapter_drafts (chapter_id, title, kind, content_md, author_note, draft_version, updated_at)
                 VALUES (?, ?, ?, ?, '', 1, ?)`,
            );
            const insertRevision = deps.db.query(
                `INSERT INTO chapter_revisions (
                    id, chapter_id, version_no, source_kind, rollback_from_revision_id,
                    title, kind, content_md, author_note, change_note, sanitizer_version, word_count, created_at
                 ) VALUES (?, ?, 1, 'publish', NULL, ?, ?, ?, '', '批量导入直发', ?, ?, ?)`,
            );
            const insertBlock = deps.db.query(
                `INSERT INTO chapter_revision_blocks (
                    revision_id, block_index, paragraph_key, commentable, block_type, rendered_html, plain_text, text_hash
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            );

            const createdChapterIds: string[] = [];
            for (const item of sanitizedList) {
                const chapterId = generateId("ch");
                createdChapterIds.push(chapterId);
                if (body.initialStatus === "published") {
                    const revId = generateId("rev");
                    insertChapter.run(chapterId, work.id, targetVolumeId, item.title, item.kind, nextSort, "published", revId, revId, now, now, now);
                    insertDraft.run(chapterId, item.title, item.kind, item.contentMd, now);
                    insertRevision.run(
                        revId,
                        chapterId,
                        item.title,
                        item.kind,
                        item.contentMd,
                        item.sanitized!.sanitizerVersion,
                        item.sanitized!.wordCount,
                        now,
                    );
                    for (const block of item.blocks!) {
                        insertBlock.run(
                            revId,
                            block.blockIndex,
                            block.paragraphKey,
                            block.commentable ? 1 : 0,
                            block.blockType,
                            block.renderedHtml,
                            block.plainText,
                            block.textHash,
                        );
                    }
                } else {
                    insertChapter.run(chapterId, work.id, targetVolumeId, item.title, item.kind, nextSort, "draft", null, null, null, now, now);
                    insertDraft.run(chapterId, item.title, item.kind, item.contentMd, now);
                }
                nextSort += 1;
            }

            if (body.initialStatus === "published") {
                recomputeWorkStats(deps.db, work.id, now);
            }

            const payload: ImportCommitResponse = {
                importId: session.id,
                workId: work.id,
                tocVersion: nextTocVersion,
                initialStatus: body.initialStatus,
                createdChapterIds,
            };
            deps.db
                .query(
                    `UPDATE import_sessions
                        SET status = 'committed', idempotency_key = ?, result_json = ?, updated_at = ?
                      WHERE id = ?`,
                )
                .run(body.idempotencyKey ?? null, JSON.stringify(payload), now, session.id);
            return payload;
        })();

        rmSync(dir, {recursive: true, force: true});
        return c.json(result, 201);
    });

    // 5. 取消导入并立即删除暂存目录
    app.delete("/works/:workId/imports/:importId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const work = queryWorkById(deps.db, c.req.param("workId"));
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can cancel imports");

        const sessionId = c.req.param("importId");
        const session = deps.db
            .query<ImportSessionRow, [string, string]>(`SELECT * FROM import_sessions WHERE id = ? AND work_id = ?`)
            .get(sessionId, work.id);
        if (session === null) throw new NovelsFailure("not_found", "import session not found");

        deps.db.transaction(() => {
            deps.db.query(`DELETE FROM import_items WHERE import_id = ?`).run(session.id);
            deps.db.query(`DELETE FROM import_sessions WHERE id = ?`).run(session.id);
        })();
        rmSync(importSessionDir(deps.dataDir, session.id), {recursive: true, force: true});
        return c.body(null, 204);
    });
}
