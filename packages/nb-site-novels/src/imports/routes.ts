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
    readonly shutdownSignal?: AbortSignal;
}

const IMPORT_TTL_MS = 2 * 3_600_000;
const IMPORT_PARSE_TIMEOUT_MS = 30_000;
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;
const MAX_CONCURRENT_IMPORTS_PER_AUTHOR = NOVELS_LIMITS.importMaxSessionsPerUser;
const MAX_CONCURRENT_IMPORT_PARSES = NOVELS_LIMITS.importMaxConcurrent;
const GLOBAL_STAGING_MAX_BYTES = NOVELS_LIMITS.importMaxGlobalBytes;
const SANITIZE_YIELD_BATCH = 8;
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
    return join(dataDir, "novels", "staging");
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
    // 进程级并发解析槽、作者在途上传数与全站暂存字节预占（读流前同步原子占槽，t04 审查 I14）
    let activeParseSlots = 0;
    let inFlightReservedBytes = 0;
    const inFlightAuthorUploads = new Map<number, number>();

    // 1. 上传文件并生成两步导入预览暂存（对齐 Spec POST /works/:workId/imports/preview）
    app.post("/works/:workId/imports/preview", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const work = queryWorkById(deps.db, c.req.param("workId"));
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can import chapters");
        if (work.visibility === "removed") throw new NovelsFailure("forbidden", "removed work cannot import chapters");

        assertDiskSpaceAvailable(deps.dataDir, deps.config.minFreeBytes, deps.log);

        const contentType = c.req.header("content-type") ?? "";
        if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
            throw new NovelsFailure("unsupported_media_type", "imports endpoint requires multipart/form-data");
        }
        if (deps.shutdownSignal?.aborted) {
            throw new NovelsFailure("unavailable", "server is shutting down");
        }

        const now = deps.clock.now();
        const declaredLen = Number(c.req.header("content-length"));
        let reservedBytes =
            Number.isFinite(declaredLen) && declaredLen > 0
                ? Math.min(declaredLen, NOVELS_LIMITS.importMaxBytes)
                : NOVELS_LIMITS.importMaxBytes;

        // 读流前同步原子检查并预占：并发解析槽（<=2）、单作者活跃暂存数（<=3）、全站活跃暂存字节（<=128 MB）
        if (activeParseSlots >= MAX_CONCURRENT_IMPORT_PARSES) {
            throw new NovelsFailure("unavailable", "too many concurrent import parse jobs; retry later", {retryAfterSec: 5});
        }
        const dbActiveAuthor =
            deps.db
                .query<{c: number}, [number, number]>(
                    `SELECT COUNT(*) AS c FROM import_sessions WHERE author_id = ? AND status = 'staged' AND expires_at > ?`,
                )
                .get(user.userId, now)?.c ?? 0;
        const authorInFlight = inFlightAuthorUploads.get(user.userId) ?? 0;
        if (dbActiveAuthor + authorInFlight >= MAX_CONCURRENT_IMPORTS_PER_AUTHOR) {
            throw new NovelsFailure("rate_limited", "too many active staged import sessions; commit or cancel an existing one first");
        }
        const dbGlobalBytes =
            deps.db
                .query<{s: number | null}, [number]>(
                    `SELECT COALESCE(SUM(total_bytes), 0) AS s FROM import_sessions WHERE status = 'staged' AND expires_at > ?`,
                )
                .get(now)?.s ?? 0;
        if (dbGlobalBytes + inFlightReservedBytes + reservedBytes > GLOBAL_STAGING_MAX_BYTES) {
            throw new NovelsFailure("storage_low", "global import staging quota exceeded; try again later");
        }

        activeParseSlots += 1;
        inFlightReservedBytes += reservedBytes;
        inFlightAuthorUploads.set(user.userId, authorInFlight + 1);

        const importId = generateId("imp");
        const dir = importSessionDir(deps.dataDir, importId);
        let dirCreated = false;
        try {
            const timeoutSignal = AbortSignal.timeout(IMPORT_PARSE_TIMEOUT_MS);
            const readSignal =
                deps.shutdownSignal !== undefined ? AbortSignal.any([deps.shutdownSignal, timeoutSignal]) : timeoutSignal;

            // 流式字节上限读取整个请求体（15 MB + 少量表单头开销），绑定 30s 超时与停机中断信号
            const rawBody = await readLimitedBytes(c.req.raw, NOVELS_LIMITS.importMaxBytes + MULTIPART_OVERHEAD_BYTES, readSignal);
            const synthetic = new Request("https://novels.invalid/imports", {
                method: "POST",
                headers: {"content-type": contentType},
                body: rawBody,
            });
            const form = await synthetic.formData().catch(() => {
                throw new NovelsFailure("bad_request", "malformed multipart/form-data body");
            });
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
            if (readSignal.aborted) {
                throw new NovelsFailure("unavailable", "import request timed out or server shutting down");
            }

            const parsed = parseUploadedFiles(uploaded);

            // 解析后、落盘前复查作品权限与冻结态，防止在途上传绕过下架/删除（gpt-6.2-sol #12）
            const postReadWork = queryWorkById(deps.db, work.id);
            if (postReadWork === null) throw new NovelsFailure("not_found", "work not found");
            if (postReadWork.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can import chapters");
            if (postReadWork.visibility === "removed") throw new NovelsFailure("forbidden", "removed work cannot import chapters");

            // 按实际 UTF-8 落盘字节补足全站暂存配额预占，防止 UTF-16→UTF-8 扩张突破 128 MB 上限（gpt-6.2-sol #6）
            const stagedBytes = parsed.items.reduce((sum, item) => sum + Buffer.byteLength(item.contentMd, "utf8"), 0);
            const quotaBytes = Math.max(totalFileBytes, stagedBytes);
            if (quotaBytes > reservedBytes) {
                const delta = quotaBytes - reservedBytes;
                const freshGlobalBytes =
                    deps.db
                        .query<{s: number | null}, [number]>(
                            `SELECT COALESCE(SUM(total_bytes), 0) AS s FROM import_sessions WHERE status = 'staged' AND expires_at > ?`,
                        )
                        .get(deps.clock.now())?.s ?? 0;
                if (freshGlobalBytes + inFlightReservedBytes + delta > GLOBAL_STAGING_MAX_BYTES) {
                    throw new NovelsFailure("storage_low", "global import staging quota exceeded; try again later");
                }
                inFlightReservedBytes += delta;
                reservedBytes = quotaBytes;
            }
            assertDiskSpaceAvailable(deps.dataDir, deps.config.minFreeBytes, deps.log);

            mkdirSync(dir, {recursive: true, mode: 0o700});
            dirCreated = true;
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
                // 写事务内再次确权（gpt-6.2-sol #12）
                const txWork = queryWorkById(deps.db, work.id);
                if (txWork === null) throw new NovelsFailure("not_found", "work not found");
                if (txWork.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can import chapters");
                if (txWork.visibility === "removed") throw new NovelsFailure("forbidden", "removed work cannot import chapters");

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
                        quotaBytes,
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
                    totalBytes: quotaBytes,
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
            if (dirCreated) rmSync(dir, {recursive: true, force: true});
            throw error;
        } finally {
            activeParseSlots = Math.max(0, activeParseSlots - 1);
            inFlightReservedBytes = Math.max(0, inFlightReservedBytes - reservedBytes);
            const nextInFlight = (inFlightAuthorUploads.get(user.userId) ?? 1) - 1;
            if (nextInFlight <= 0) inFlightAuthorUploads.delete(user.userId);
            else inFlightAuthorUploads.set(user.userId, nextInFlight);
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
            id: item.id,
            seq: item.seq,
            title: item.title,
            sourceName: item.source_name,
            sourceRange: item.source_range,
            isPreface: item.is_preface === 1,
            wordCount: item.word_count,
            warnings: parseWarnings(item.warnings_json),
            contentMd,
        });
    });

    // 4. 确认提交导入（支持 exclude、mergeWithPrevious、改名、草稿/直发、expectedTocVersion、幂等）
    app.post("/works/:workId/imports/:importId/commit", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const workId = c.req.param("workId");
        const preWork = queryWorkById(deps.db, workId);
        if (preWork === null) throw new NovelsFailure("not_found", "work not found");
        if (preWork.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can commit imports");
        if (preWork.visibility === "removed") throw new NovelsFailure("forbidden", "removed work cannot commit imports");

        const body = await readJsonBody(c, ImportCommitRequest, 2 * 1024 * 1024);
        const now = deps.clock.now();
        const session = deps.db
            .query<ImportSessionRow, [string, string]>(`SELECT * FROM import_sessions WHERE id = ? AND work_id = ?`)
            .get(c.req.param("importId"), preWork.id);
        if (session === null) throw new NovelsFailure("not_found", "import session not found");

        // 幂等重放或重复提交冲突（t04 审查 I13：已提交且无匹配幂等键回 409 import_already_committed）
        if (session.status === "committed") {
            if (
                body.idempotencyKey !== undefined &&
                session.idempotency_key === body.idempotencyKey &&
                session.result_json !== null
            ) {
                return c.json(JSON.parse(session.result_json) as ImportCommitResponse);
            }
            throw new NovelsFailure("import_already_committed", "import session has already been committed");
        }
        if (session.status !== "staged" || session.expires_at <= now) {
            throw new NovelsFailure("not_found", "import session not found or expired");
        }

        const storedItems = deps.db
            .query<ImportItemRow, [string]>(`SELECT * FROM import_items WHERE import_id = ? ORDER BY seq ASC`)
            .all(session.id);

        // 按提交调整清单支持调序（body.items 的先后顺序）、改名、剔除与向前合并（t04 审查 I14）
        const overrides = new Map<string, {title?: string; exclude?: boolean; mergeWithPrevious?: boolean}>();
        const orderedRows: ImportItemRow[] = [];
        if (body.items !== undefined && body.items.length > 0) {
            const rowById = new Map(storedItems.map((r) => [r.id, r]));
            const seen = new Set<string>();
            for (const ov of body.items) {
                if (seen.has(ov.itemId)) continue;
                const found = rowById.get(ov.itemId);
                if (found === undefined) {
                    throw new NovelsFailure("bad_request", `unknown import itemId: ${ov.itemId}`);
                }
                seen.add(ov.itemId);
                overrides.set(ov.itemId, ov);
                orderedRows.push(found);
            }
            for (const row of storedItems) {
                if (!seen.has(row.id)) orderedRows.push(row);
            }
        } else {
            orderedRows.push(...storedItems);
        }

        const dir = importSessionDir(deps.dataDir, session.id);
        const prepared: Array<{title: string; contentMd: string; kind: "chapter" | "prologue"}> = [];
        for (const row of orderedRows) {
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

        // 校验每章标题与字数上限；直发时在写事务外分批净化并周期让出事件循环（t04 审查 I14）
        const sanitizedList: Array<{
            readonly title: string;
            readonly kind: "chapter" | "prologue";
            readonly contentMd: string;
            readonly sanitized?: SanitizedChapter;
            readonly blocks?: readonly AssignedBlock[];
        }> = [];

        for (let i = 0; i < prepared.length; i += 1) {
            if (deps.shutdownSignal?.aborted) {
                throw new NovelsFailure("unavailable", "server is shutting down");
            }
            const ch = prepared[i]!;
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
                if ((i + 1) % SANITIZE_YIELD_BATCH === 0) {
                    await new Promise<void>((resolve) => setImmediate(resolve));
                }
            } else {
                sanitizedList.push({title: ch.title, kind: ch.kind, contentMd: ch.contentMd});
            }
        }

        const targetVolumeId = body.volumeId ?? null;
        const result: ImportCommitResponse = deps.db.transaction(() => {
            const work = queryWorkById(deps.db, workId);
            if (work === null) throw new NovelsFailure("not_found", "work not found");
            if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can commit imports");
            if (work.visibility === "removed") throw new NovelsFailure("forbidden", "removed work cannot commit imports");

            const freshSession = deps.db
                .query<ImportSessionRow, [string]>(`SELECT * FROM import_sessions WHERE id = ?`)
                .get(session.id);
            if (freshSession !== null && freshSession.status === "committed") {
                if (
                    body.idempotencyKey !== undefined &&
                    freshSession.idempotency_key === body.idempotencyKey &&
                    freshSession.result_json !== null
                ) {
                    return JSON.parse(freshSession.result_json) as ImportCommitResponse;
                }
                throw new NovelsFailure("import_already_committed", "import session has already been committed");
            }
            if (freshSession === null || freshSession.status !== "staged") {
                throw new NovelsFailure("not_found", "import session already closed");
            }

            // 校验单作品 5,000 章上限（t04 审查 I15）
            const existingCount =
                deps.db
                    .query<{c: number}, [string]>(`SELECT COUNT(*) AS c FROM chapters WHERE work_id = ? AND deleted_at IS NULL`)
                    .get(work.id)?.c ?? 0;
            if (existingCount + sanitizedList.length > NOVELS_LIMITS.workChaptersMax) {
                throw new NovelsFailure(
                    "payload_too_large",
                    `work exceeds maximum chapter limit (${String(NOVELS_LIMITS.workChaptersMax)})`,
                );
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
                 ) VALUES (?, ?, 1, 'import', NULL, ?, ?, ?, '', '批量导入直发', ?, ?, ?)`,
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
