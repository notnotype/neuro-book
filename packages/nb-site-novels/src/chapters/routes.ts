/**
 * 卷、目录、章节草稿、修订发布、撤回与一键回滚路由（严格对齐 `site.novels` 输出 6–9 与 `site.novels-comments` 输出 7–8）：
 * - 卷与目录：`GET /works/:workId/toc`、`POST /works/:workId/volumes`、`PATCH /volumes/:volumeId`、
 *   `DELETE /volumes/:volumeId`、`PUT /works/:workId/volumes/order`、
 *   `PUT /works/:workId/chapters/order`、`POST /chapters/:chapterId/move`
 * - 章节草稿与公开阅读：`POST /works/:workId/chapters`、`GET /chapters/:chapterId`、
 *   `GET /chapters/:chapterId/draft`、`PUT /chapters/:chapterId/draft`、`DELETE /chapters/:chapterId`
 * - 修订发布、撤回、历史只读与一键回滚：`POST /chapters/:chapterId/publish`、`POST /chapters/:chapterId/unpublish`、
 *   `GET /chapters/:chapterId/revisions`、`GET /chapters/:chapterId/revisions/:revisionId`、
 *   `POST /chapters/:chapterId/revisions/:revisionId/rollback`
 */
import type {Database} from "bun:sqlite";
import type {Context, Hono} from "hono";

import {
    codePointLength,
    CreateChapterRequest,
    CreateVolumeRequest,
    DeleteVolumeRequest,
    MoveChapterRequest,
    NOVELS_LIMITS,
    novelsPath,
    PublishChapterRequest,
    ReorderChaptersRequest,
    ReorderVolumesRequest,
    RollbackRevisionRequest,
    SaveChapterDraftRequest,
    UpdateVolumeRequest,
    type ChapterKind,
    type ChapterStatus,
    type PublishChapterResponse,
    type RenderedBlock,
    type RevisionSourceKind,
} from "@notnotype/nb-site-novels-contract";

import {evaluateWorkAccess, requireUser, type FirstPartyAuthDeps} from "../auth/session";
import {assignParagraphKeys, assignRollbackParagraphKeys, type AssignedBlock, type ExistingRevisionBlock} from "../comments/migration";
import {sanitizeChapterMarkdown, sanitizePlainMetadata} from "../content/sanitizer";
import {generateId, isoTime} from "../crypto";
import {NovelsFailure, readJsonBody} from "../errors";
import type {DualRateLimiter} from "../rate-limit";
import {queryWorkById, recomputeWorkStats, type WorkDbRow} from "../works/helpers";
export interface ChaptersRoutesDeps extends FirstPartyAuthDeps {
    readonly writeLimiter: DualRateLimiter;
    readonly clientIp: (c: Context) => string | null;
}

const IDEMPOTENCY_TTL_MS = 24 * 3_600_000;

interface VolumeRow {
    readonly id: string;
    readonly work_id: string;
    readonly title: string;
    readonly sort_order: number;
    readonly created_at: number;
    readonly updated_at: number;
}

interface ChapterRow {
    readonly id: string;
    readonly work_id: string;
    readonly volume_id: string | null;
    readonly title: string;
    readonly kind: string;
    readonly sort_order: number;
    readonly status: string;
    readonly published_revision_id: string | null;
    readonly latest_revision_id: string | null;
    readonly first_published_at: number | null;
    readonly created_at: number;
    readonly updated_at: number;
    readonly deleted_at: number | null;
}

interface DraftRow {
    readonly chapter_id: string;
    readonly title: string;
    readonly kind: string;
    readonly content_md: string;
    readonly author_note: string;
    readonly draft_version: number;
    readonly updated_at: number;
}

interface RevisionRow {
    readonly id: string;
    readonly chapter_id: string;
    readonly version_no: number;
    readonly source_kind: string;
    readonly rollback_from_revision_id: string | null;
    readonly title: string;
    readonly kind: string;
    readonly content_md: string;
    readonly author_note: string;
    readonly change_note: string;
    readonly sanitizer_version: number;
    readonly word_count: number;
    readonly created_at: number;
}

interface BlockRow {
    readonly block_index: number;
    readonly paragraph_key: string | null;
    readonly commentable: number;
    readonly block_type: string;
    readonly rendered_html: string;
    readonly plain_text: string;
    readonly text_hash: string;
}

function normalizeVolumeTitle(raw: string): string {
    const trimmed = raw.trim();
    const len = codePointLength(trimmed);
    if (len < NOVELS_LIMITS.volumeTitleMin || len > NOVELS_LIMITS.volumeTitleMax) {
        throw new NovelsFailure("bad_request", `volume title length must be ${String(NOVELS_LIMITS.volumeTitleMin)}..${String(NOVELS_LIMITS.volumeTitleMax)}`);
    }
    return trimmed;
}

function normalizeChapterTitle(raw: string): string {
    const trimmed = raw.trim();
    const len = codePointLength(trimmed);
    if (len < NOVELS_LIMITS.chapterTitleMin || len > NOVELS_LIMITS.chapterTitleMax) {
        throw new NovelsFailure("bad_request", `chapter title length must be ${String(NOVELS_LIMITS.chapterTitleMin)}..${String(NOVELS_LIMITS.chapterTitleMax)}`);
    }
    return trimmed;
}

function normalizeAuthorNote(raw: string | undefined): string {
    if (raw === undefined) return "";
    const trimmed = raw.trim();
    if (codePointLength(trimmed) > NOVELS_LIMITS.chapterAuthorNoteMax) {
        throw new NovelsFailure("bad_request", `authorNote exceeds ${String(NOVELS_LIMITS.chapterAuthorNoteMax)} chars`);
    }
    return trimmed;
}

function normalizeChangeNote(raw: string | undefined): string {
    if (raw === undefined) return "";
    const trimmed = raw.trim();
    if (codePointLength(trimmed) > NOVELS_LIMITS.chapterChangeNoteMax) {
        throw new NovelsFailure("bad_request", `changeNote exceeds ${String(NOVELS_LIMITS.chapterChangeNoteMax)} chars`);
    }
    return trimmed;
}

function assertChapterContentLength(contentMd: string): void {
    if (codePointLength(contentMd) > NOVELS_LIMITS.chapterContentMax) {
        throw new NovelsFailure("payload_too_large", `chapter content exceeds ${String(NOVELS_LIMITS.chapterContentMax)} code points`);
    }
}

function loadRevisionBlocks(db: Database, revisionId: string): BlockRow[] {
    return db
        .query<BlockRow, [string]>(
            `SELECT block_index, paragraph_key, commentable, block_type, rendered_html, plain_text, text_hash
               FROM chapter_revision_blocks
              WHERE revision_id = ?
              ORDER BY block_index ASC`,
        )
        .all(revisionId);
}

function toRenderedBlocks(rows: readonly BlockRow[]): RenderedBlock[] {
    return rows.map((row) => ({
        blockIndex: row.block_index,
        paragraphKey: row.paragraph_key,
        commentable: row.commentable === 1,
        blockType: row.block_type,
        renderedHtml: row.rendered_html,
    }));
}

function toExistingBlocks(rows: readonly BlockRow[]): ExistingRevisionBlock[] {
    return rows.map((row) => ({
        blockIndex: row.block_index,
        paragraphKey: row.paragraph_key,
        commentable: row.commentable === 1,
        plainText: row.plain_text,
        textHash: row.text_hash,
    }));
}

/** 原子推进 `works.toc_version`，若不匹配 `expectedTocVersion` 则抛 409 `toc_conflict`。 */
function bumpTocVersion(db: Database, workId: string, expectedTocVersion: number, now: number): number {
    const res = db
        .query(`UPDATE works SET toc_version = toc_version + 1, updated_at = ? WHERE id = ? AND deleted_at IS NULL AND toc_version = ?`)
        .run(now, workId, expectedTocVersion);
    if (res.changes === 0) {
        throw new NovelsFailure("toc_conflict", "table of contents version conflict");
    }
    return expectedTocVersion + 1;
}

/**
 * 事务内将段落评论锚点与新修订的可评论块同步，保持“零悬空 `attached`”不变量（`site.novels-comments` 输出 7–8）：
 * - 对当前章所有 `target_type = 'paragraph'` 且 `parent_id IS NULL` 的顶层评论：
 *   1. 若原状态为 `attached`：检查其 `current_paragraph_key` 是否在新块键集合中；不在则转 `detached` 且 `current_paragraph_key = NULL`；
 *   2. 若为回滚（`isRollback === true`）且原状态为 `detached`：仅当新修订存在 `paragraph_key = origin_paragraph_key` 且
 *      `text_hash = origin_text_hash` 时，才自动复挂为 `attached`、`current_paragraph_key = origin_paragraph_key`；
 * - 返回本轮 `detachedCount` 与 `reattachedCount`。
 */
function reconcileParagraphCommentsInTx(
    db: Database,
    chapterId: string,
    newBlocks: readonly AssignedBlock[],
    isRollback: boolean,
): {readonly detachedCount: number; readonly reattachedCount: number} {
    const keyToHash = new Map<string, string>();
    for (const block of newBlocks) {
        if (block.commentable && block.paragraphKey !== null) {
            keyToHash.set(block.paragraphKey, block.textHash);
        }
    }

    const rows = db
        .query<
            {
                id: string;
                anchor_state: string | null;
                current_paragraph_key: string | null;
                origin_paragraph_key: string | null;
                origin_text_hash: string | null;
            },
            [string]
        >(
            `SELECT id, anchor_state, current_paragraph_key, origin_paragraph_key, origin_text_hash
               FROM comments
              WHERE chapter_id = ? AND target_type = 'paragraph' AND parent_id IS NULL`,
        )
        .all(chapterId);

    let detachedCount = 0;
    let reattachedCount = 0;
    const updateStmt = db.query(`UPDATE comments SET anchor_state = ?, current_paragraph_key = ? WHERE id = ?`);

    for (const row of rows) {
        if (row.anchor_state === "attached") {
            if (row.current_paragraph_key === null || !keyToHash.has(row.current_paragraph_key)) {
                updateStmt.run("detached", null, row.id);
                detachedCount += 1;
            }
        } else if (isRollback && row.anchor_state === "detached") {
            if (
                row.origin_paragraph_key !== null &&
                row.origin_text_hash !== null &&
                keyToHash.get(row.origin_paragraph_key) === row.origin_text_hash
            ) {
                updateStmt.run("attached", row.origin_paragraph_key, row.id);
                reattachedCount += 1;
            }
        }
    }
    return {detachedCount, reattachedCount};
}

/** 按卷排序顺序 + 卷内章排序顺序返回某作品全部（或仅已发布）章节线性列表，用于计算上一章/下一章。 */
function orderedChapters(db: Database, workId: string, publishedOnly: boolean): ChapterRow[] {
    const volumes = db
        .query<{id: string; sort_order: number}, [string]>(
            `SELECT id, sort_order FROM volumes WHERE work_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, id ASC`,
        )
        .all(workId);
    const volOrder = new Map<string, number>();
    for (let i = 0; i < volumes.length; i += 1) volOrder.set(volumes[i]!.id, i + 1);

    const chapters = db
        .query<ChapterRow, [string]>(
            `SELECT * FROM chapters
              WHERE work_id = ? AND deleted_at IS NULL${publishedOnly ? " AND status = 'published'" : ""}
              ORDER BY sort_order ASC, id ASC`,
        )
        .all(workId);

    chapters.sort((a, b) => {
        const va = a.volume_id === null ? 0 : (volOrder.get(a.volume_id) ?? Number.MAX_SAFE_INTEGER);
        const vb = b.volume_id === null ? 0 : (volOrder.get(b.volume_id) ?? Number.MAX_SAFE_INTEGER);
        if (va !== vb) return va - vb;
        if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return chapters;
}

function queryChapterById(db: Database, chapterId: string): ChapterRow | null {
    return db.query<ChapterRow, [string]>(`SELECT * FROM chapters WHERE id = ? AND deleted_at IS NULL`).get(chapterId);
}

function queryVolumeById(db: Database, volumeId: string): VolumeRow | null {
    return db.query<VolumeRow, [string]>(`SELECT * FROM volumes WHERE id = ? AND deleted_at IS NULL`).get(volumeId);
}

function assertAuthorEditableWorkInTx(db: Database, workId: string, userId: number, actionDesc: string): WorkDbRow {
    const work = queryWorkById(db, workId);
    if (work === null) throw new NovelsFailure("not_found", "work not found");
    if (work.author_id !== userId) throw new NovelsFailure("forbidden", `only the work author can ${actionDesc}`);
    if (work.visibility === "removed") throw new NovelsFailure("forbidden", `removed work cannot ${actionDesc}`);
    return work;
}

function throwDraftConflict(db: Database, chapterId: string, message = "chapter draft version conflict"): never {
    const current = db.query<DraftRow, [string]>(`SELECT * FROM chapter_drafts WHERE chapter_id = ?`).get(chapterId);
    throw new NovelsFailure("draft_conflict", message, {
        details:
            current !== null
                ? {draftVersion: current.draft_version, updatedAt: isoTime(current.updated_at)}
                : undefined,
    });
}
export function mountChaptersRoutes(app: Hono, deps: ChaptersRoutesDeps): void {
    // 1. 获取目录（读者仅见已发布章；作者传 ?includeDrafts=1 可见草稿章与 draftVersion）
    app.get("/works/:workId/toc", async (c) => {
        const work = queryWorkById(deps.db, c.req.param("workId"));
        await evaluateWorkAccess(c, deps, work, {allowAdminRemoved: true});
        const wantDrafts = c.req.query("includeDrafts") === "1" || c.req.query("includeDrafts") === "true";
        let includeDrafts = false;
        if (wantDrafts) {
            // 作者看草稿必须走复核，避免 public 作品下被封禁作者借本地未复核会话看草稿
            const checked = await requireUser(c, deps);
            if (checked.userId !== work!.author_id) {
                throw new NovelsFailure("forbidden", "only the work author can view draft chapters in TOC");
            }
            c.header("Cache-Control", "private, no-store");
            includeDrafts = true;
        }

        const volumes = deps.db
            .query<VolumeRow, [string]>(
                `SELECT id, work_id, title, sort_order, created_at, updated_at
                   FROM volumes
                  WHERE work_id = ? AND deleted_at IS NULL
                  ORDER BY sort_order ASC, id ASC`,
            )
            .all(work!.id);

        const chapters = orderedChapters(deps.db, work!.id, !includeDrafts);
        const revWords = new Map<string, number>();
        const wordRows = deps.db
            .query<{id: string; word_count: number}, [string]>(
                `SELECT r.id, r.word_count
                   FROM chapter_revisions r
                   JOIN chapters c ON c.published_revision_id = r.id
                  WHERE c.work_id = ? AND c.deleted_at IS NULL`,
            )
            .all(work!.id);
        for (const r of wordRows) revWords.set(r.id, r.word_count);

        const draftVersions = new Map<string, number>();
        if (includeDrafts) {
            const dRows = deps.db
                .query<{chapter_id: string; draft_version: number}, [string]>(
                    `SELECT d.chapter_id, d.draft_version
                       FROM chapter_drafts d
                       JOIN chapters c ON c.id = d.chapter_id
                      WHERE c.work_id = ? AND c.deleted_at IS NULL`,
                )
                .all(work!.id);
            for (const d of dRows) draftVersions.set(d.chapter_id, d.draft_version);
        }

        return c.json({
            workId: work!.id,
            tocVersion: work!.toc_version,
            volumes: volumes.map((v) => ({
                id: v.id,
                workId: v.work_id,
                title: v.title,
                sortOrder: v.sort_order,
                createdAt: isoTime(v.created_at),
                updatedAt: isoTime(v.updated_at),
            })),
            chapters: chapters.map((ch) => ({
                id: ch.id,
                volumeId: ch.volume_id,
                title: ch.title,
                kind: ch.kind as ChapterKind,
                sortOrder: ch.sort_order,
                status: ch.status as ChapterStatus,
                wordCount: ch.published_revision_id !== null ? (revWords.get(ch.published_revision_id) ?? 0) : 0,
                publishedAt: ch.first_published_at === null ? null : isoTime(ch.first_published_at),
                publishedRevisionId: ch.published_revision_id,
                latestRevisionId: ch.latest_revision_id,
                ...(includeDrafts ? {draftVersion: draftVersions.get(ch.id) ?? 1} : {}),
            })),
        });
    });

    // 2. 新建卷
    app.post("/works/:workId/volumes", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const workId = c.req.param("workId");
        const body = await readJsonBody(c, CreateVolumeRequest);
        const title = normalizeVolumeTitle(body.title);
        const now = deps.clock.now();
        const id = generateId("vol");

        const result = deps.db.transaction(() => {
            const work = assertAuthorEditableWorkInTx(deps.db, workId, user.userId, "manage volumes");
            const tocVersion = bumpTocVersion(deps.db, work.id, body.expectedTocVersion, now);
            const maxRow = deps.db
                .query<{m: number | null}, [string]>(`SELECT MAX(sort_order) AS m FROM volumes WHERE work_id = ? AND deleted_at IS NULL`)
                .get(work.id);
            const sortOrder = (maxRow?.m ?? -1) + 1;
            deps.db
                .query(`INSERT INTO volumes (id, work_id, title, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
                .run(id, work.id, title, sortOrder, now, now);
            return {sortOrder, tocVersion, workId: work.id};
        })();

        return c.json(
            {
                volume: {
                    id,
                    workId: result.workId,
                    title,
                    sortOrder: result.sortOrder,
                    createdAt: isoTime(now),
                    updatedAt: isoTime(now),
                },
                tocVersion: result.tocVersion,
            },
            201,
        );
    });

    // 3. 重命名卷（对齐 Spec PATCH /volumes/:volumeId）
    app.patch("/volumes/:volumeId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const volumeId = c.req.param("volumeId");
        const body = await readJsonBody(c, UpdateVolumeRequest);
        const title = normalizeVolumeTitle(body.title);
        const now = deps.clock.now();

        const updated = deps.db.transaction(() => {
            const existing = queryVolumeById(deps.db, volumeId);
            if (existing === null) throw new NovelsFailure("not_found", "volume not found");
            assertAuthorEditableWorkInTx(deps.db, existing.work_id, user.userId, "manage volumes");
            deps.db.query(`UPDATE volumes SET title = ?, updated_at = ? WHERE id = ?`).run(title, now, volumeId);
            return {...existing, title, updated_at: now};
        })();

        return c.json({
            id: updated.id,
            workId: updated.work_id,
            title: updated.title,
            sortOrder: updated.sort_order,
            createdAt: isoTime(updated.created_at),
            updatedAt: isoTime(updated.updated_at),
        });
    });

    // 4. 删除卷（对齐 Spec DELETE /volumes/:volumeId；卷下章节全部移出至无卷区并紧凑排号，绝不级联删章）
    app.delete("/volumes/:volumeId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const volumeId = c.req.param("volumeId");
        const body = await readJsonBody(c, DeleteVolumeRequest);
        const now = deps.clock.now();

        const tocVersion = deps.db.transaction(() => {
            const existing = queryVolumeById(deps.db, volumeId);
            if (existing === null) throw new NovelsFailure("not_found", "volume not found");
            const work = assertAuthorEditableWorkInTx(deps.db, existing.work_id, user.userId, "manage volumes");
            const nextToc = bumpTocVersion(deps.db, work.id, body.expectedTocVersion, now);
            const maxUnassigned = deps.db
                .query<{m: number | null}, [string]>(
                    `SELECT MAX(sort_order) AS m FROM chapters WHERE work_id = ? AND volume_id IS NULL AND deleted_at IS NULL`,
                )
                .get(work.id);
            let nextSort = (maxUnassigned?.m ?? -1) + 1;
            const movedChapters = deps.db
                .query<{id: string}, [string, string]>(
                    `SELECT id FROM chapters WHERE work_id = ? AND volume_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, id ASC`,
                )
                .all(work.id, volumeId);
            const moveStmt = deps.db.query(`UPDATE chapters SET volume_id = NULL, sort_order = ?, updated_at = ? WHERE id = ?`);
            for (const ch of movedChapters) {
                moveStmt.run(nextSort, now, ch.id);
                nextSort += 1;
            }
            deps.db.query(`UPDATE volumes SET deleted_at = ?, updated_at = ? WHERE id = ?`).run(now, now, volumeId);
            return nextToc;
        })();

        return c.json({tocVersion});
    });

    // 5. 卷重排（对齐 Spec PUT /works/:workId/volumes/order）
    app.put("/works/:workId/volumes/order", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const workId = c.req.param("workId");
        const body = await readJsonBody(c, ReorderVolumesRequest);
        const now = deps.clock.now();

        const tocVersion = deps.db.transaction(() => {
            const work = assertAuthorEditableWorkInTx(deps.db, workId, user.userId, "reorder volumes");
            const nextToc = bumpTocVersion(deps.db, work.id, body.expectedTocVersion, now);
            const existing = deps.db
                .query<{id: string}, [string]>(`SELECT id FROM volumes WHERE work_id = ? AND deleted_at IS NULL`)
                .all(work.id);
            const existingSet = new Set(existing.map((v) => v.id));
            if (body.volumeIds.length !== existingSet.size || new Set(body.volumeIds).size !== existingSet.size) {
                throw new NovelsFailure("bad_request", "volumeIds must match all active volumes exactly");
            }
            for (const id of body.volumeIds) {
                if (!existingSet.has(id)) throw new NovelsFailure("bad_request", "unknown volumeId in reorder list");
            }
            const stmt = deps.db.query(`UPDATE volumes SET sort_order = ?, updated_at = ? WHERE id = ? AND work_id = ?`);
            for (let i = 0; i < body.volumeIds.length; i += 1) {
                stmt.run(i, now, body.volumeIds[i]!, work.id);
            }
            return nextToc;
        })();

        return c.json({tocVersion});
    });

    // 6. 章节分组重排（对齐 Spec PUT /works/:workId/chapters/order）
    app.put("/works/:workId/chapters/order", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const workId = c.req.param("workId");
        const body = await readJsonBody(c, ReorderChaptersRequest);
        const now = deps.clock.now();

        const tocVersion = deps.db.transaction(() => {
            const work = assertAuthorEditableWorkInTx(deps.db, workId, user.userId, "reorder chapters");
            const nextToc = bumpTocVersion(deps.db, work.id, body.expectedTocVersion, now);
            const volumes = new Set(
                deps.db
                    .query<{id: string}, [string]>(`SELECT id FROM volumes WHERE work_id = ? AND deleted_at IS NULL`)
                    .all(work.id)
                    .map((v) => v.id),
            );
            const existingChapters = new Set(
                deps.db
                    .query<{id: string}, [string]>(`SELECT id FROM chapters WHERE work_id = ? AND deleted_at IS NULL`)
                    .all(work.id)
                    .map((ch) => ch.id),
            );
            const seenChapters = new Set<string>();
            const seenGroups = new Set<string>();
            for (const group of body.groups) {
                const gk = group.volumeId === null ? "__null__" : group.volumeId;
                if (seenGroups.has(gk)) throw new NovelsFailure("bad_request", "duplicate volume group in reorder");
                seenGroups.add(gk);
                if (group.volumeId !== null && !volumes.has(group.volumeId)) {
                    throw new NovelsFailure("bad_request", "unknown volumeId in reorder groups");
                }
                for (const cid of group.chapterIds) {
                    if (!existingChapters.has(cid) || seenChapters.has(cid)) {
                        throw new NovelsFailure("bad_request", "chapterIds must match all active chapters without duplicates");
                    }
                    seenChapters.add(cid);
                }
            }
            if (seenChapters.size !== existingChapters.size) {
                throw new NovelsFailure("bad_request", "reorder groups must include every active chapter");
            }
            const stmt = deps.db.query(`UPDATE chapters SET volume_id = ?, sort_order = ?, updated_at = ? WHERE id = ? AND work_id = ?`);
            for (const group of body.groups) {
                for (let i = 0; i < group.chapterIds.length; i += 1) {
                    stmt.run(group.volumeId, i, now, group.chapterIds[i]!, work.id);
                }
            }
            return nextToc;
        })();

        return c.json({tocVersion});
    });

    // 7. 移动单个章节到指定卷与位置（对齐 Spec POST /chapters/:chapterId/move）
    app.post("/chapters/:chapterId/move", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const chapterId = c.req.param("chapterId");
        const body = await readJsonBody(c, MoveChapterRequest);
        const now = deps.clock.now();

        const tocVersion = deps.db.transaction(() => {
            const chapter = queryChapterById(deps.db, chapterId);
            if (chapter === null) throw new NovelsFailure("not_found", "chapter not found");
            const work = assertAuthorEditableWorkInTx(deps.db, chapter.work_id, user.userId, "move chapters");
            if (body.volumeId !== null) {
                const vol = deps.db
                    .query<{id: string}, [string, string]>(`SELECT id FROM volumes WHERE id = ? AND work_id = ? AND deleted_at IS NULL`)
                    .get(body.volumeId, work.id);
                if (vol === null) throw new NovelsFailure("bad_request", "target volume not found");
            }
            const nextToc = bumpTocVersion(deps.db, work.id, body.expectedTocVersion, now);
            const targetSiblings = (
                body.volumeId === null
                    ? deps.db
                          .query<{id: string}, [string]>(
                              `SELECT id FROM chapters WHERE work_id = ? AND volume_id IS NULL AND deleted_at IS NULL ORDER BY sort_order ASC, id ASC`,
                          )
                          .all(work.id)
                    : deps.db
                          .query<{id: string}, [string, string]>(
                              `SELECT id FROM chapters WHERE work_id = ? AND volume_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, id ASC`,
                          )
                          .all(work.id, body.volumeId)
            )
                .map((r) => r.id)
                .filter((id) => id !== chapterId);
            const clampedIdx = Math.min(body.index, targetSiblings.length);
            targetSiblings.splice(clampedIdx, 0, chapterId);

            const updateStmt = deps.db.query(`UPDATE chapters SET volume_id = ?, sort_order = ?, updated_at = ? WHERE id = ?`);
            for (let i = 0; i < targetSiblings.length; i += 1) {
                updateStmt.run(body.volumeId, i, now, targetSiblings[i]!);
            }
            return nextToc;
        })();

        return c.json({tocVersion});
    });

    // 8. 新建章节（初始草稿态；事务内核对作品非 removed 且未超过单作品 5,000 章上限，t04 审查 I8/I15）
    app.post("/works/:workId/chapters", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const workId = c.req.param("workId");
        const body = await readJsonBody(c, CreateChapterRequest, 1024 * 1024);
        const title = normalizeChapterTitle(body.title);
        const kind: ChapterKind = body.kind ?? "chapter";
        const contentMd = body.contentMd ?? "";
        assertChapterContentLength(contentMd);
        const authorNote = normalizeAuthorNote(body.authorNote);
        const volumeId = body.volumeId ?? null;
        const now = deps.clock.now();
        const chapterId = generateId("ch");

        deps.db.transaction(() => {
            const work = assertAuthorEditableWorkInTx(deps.db, workId, user.userId, "create chapters");
            const totalRow = deps.db
                .query<{c: number}, [string]>(`SELECT COUNT(*) AS c FROM chapters WHERE work_id = ? AND deleted_at IS NULL`)
                .get(work.id);
            if ((totalRow?.c ?? 0) >= NOVELS_LIMITS.workChaptersMax) {
                throw new NovelsFailure(
                    "payload_too_large",
                    `work exceeds maximum chapter limit (${String(NOVELS_LIMITS.workChaptersMax)})`,
                );
            }
            if (volumeId !== null) {
                const vol = deps.db
                    .query<{id: string}, [string, string]>(`SELECT id FROM volumes WHERE id = ? AND work_id = ? AND deleted_at IS NULL`)
                    .get(volumeId, work.id);
                if (vol === null) throw new NovelsFailure("bad_request", "volume not found");
            }
            const maxRow =
                volumeId === null
                    ? deps.db
                          .query<{m: number | null}, [string]>(
                              `SELECT MAX(sort_order) AS m FROM chapters WHERE work_id = ? AND volume_id IS NULL AND deleted_at IS NULL`,
                          )
                          .get(work.id)
                    : deps.db
                          .query<{m: number | null}, [string, string]>(
                              `SELECT MAX(sort_order) AS m FROM chapters WHERE work_id = ? AND volume_id = ? AND deleted_at IS NULL`,
                          )
                          .get(work.id, volumeId);
            const sortOrder = (maxRow?.m ?? -1) + 1;
            deps.db
                .query(
                    `INSERT INTO chapters (id, work_id, volume_id, title, kind, sort_order, status, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?)`,
                )
                .run(chapterId, work.id, volumeId, title, kind, sortOrder, now, now);
            deps.db
                .query(
                    `INSERT INTO chapter_drafts (chapter_id, title, kind, content_md, author_note, draft_version, updated_at)
                     VALUES (?, ?, ?, ?, ?, 1, ?)`,
                )
                .run(chapterId, title, kind, contentMd, authorNote, now);
            deps.db.query(`UPDATE works SET toc_version = toc_version + 1, updated_at = ? WHERE id = ?`).run(now, work.id);
        })();

        return c.json(
            {
                chapterId,
                workId,
                volumeId,
                status: "draft" as const,
                title,
                kind,
                contentMd,
                authorNote,
                draftVersion: 1,
                publishedRevisionId: null,
                latestRevisionId: null,
                updatedAt: isoTime(now),
            },
            201,
        );
    });

    // 9. 读取已发布章节（对齐 Spec GET /chapters/:chapterId）
    app.get("/chapters/:chapterId", async (c) => {
        const chapter = queryChapterById(deps.db, c.req.param("chapterId"));
        if (chapter === null) throw new NovelsFailure("not_found", "chapter not found");
        const work = queryWorkById(deps.db, chapter.work_id);
        await evaluateWorkAccess(c, deps, work, {allowAdminRemoved: true});

        if (chapter.status !== "published" || chapter.published_revision_id === null) {
            throw new NovelsFailure("not_found", "chapter not found");
        }
        const revision = deps.db
            .query<RevisionRow, [string]>(`SELECT * FROM chapter_revisions WHERE id = ?`)
            .get(chapter.published_revision_id);
        if (revision === null) throw new NovelsFailure("not_found", "chapter revision not found");

        const blocks = loadRevisionBlocks(deps.db, revision.id);
        const pubOrder = orderedChapters(deps.db, work!.id, true);
        const idx = pubOrder.findIndex((item) => item.id === chapter.id);
        const prevChapterId = idx > 0 ? pubOrder[idx - 1]!.id : null;
        const nextChapterId = idx >= 0 && idx + 1 < pubOrder.length ? pubOrder[idx + 1]!.id : null;

        return c.json({
            id: chapter.id,
            workId: work!.id,
            volumeId: chapter.volume_id,
            title: revision.title,
            kind: revision.kind as ChapterKind,
            revisionId: revision.id,
            versionNo: revision.version_no,
            wordCount: revision.word_count,
            authorNote: revision.author_note,
            publishedAt: isoTime(chapter.first_published_at ?? revision.created_at),
            updatedAt: isoTime(revision.created_at),
            prevChapterId,
            nextChapterId,
            blocks: toRenderedBlocks(blocks),
        });
    });

    // 10. 读取章节草稿（对齐 Spec GET /chapters/:chapterId/draft，仅作者本人）
    app.get("/chapters/:chapterId/draft", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        const chapter = queryChapterById(deps.db, c.req.param("chapterId"));
        if (chapter === null) throw new NovelsFailure("not_found", "chapter not found");
        const work = queryWorkById(deps.db, chapter.work_id);
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can view drafts");

        const draft = deps.db.query<DraftRow, [string]>(`SELECT * FROM chapter_drafts WHERE chapter_id = ?`).get(chapter.id);
        if (draft === null) throw new NovelsFailure("not_found", "chapter draft not found");

        return c.json({
            chapterId: chapter.id,
            workId: work.id,
            volumeId: chapter.volume_id,
            status: chapter.status as ChapterStatus,
            title: draft.title,
            kind: draft.kind as ChapterKind,
            contentMd: draft.content_md,
            authorNote: draft.author_note,
            draftVersion: draft.draft_version,
            publishedRevisionId: chapter.published_revision_id,
            latestRevisionId: chapter.latest_revision_id,
            updatedAt: isoTime(draft.updated_at),
        });
    });

    // 11. 保存章节草稿（对齐 Spec PUT /chapters/:chapterId/draft；事务内重读 chapter.status 防并发发布覆盖公开标题，t04 审查 I8/I13/I18）
    app.put("/chapters/:chapterId/draft", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const chapterId = c.req.param("chapterId");
        const body = await readJsonBody(c, SaveChapterDraftRequest, 1024 * 1024);
        const title = normalizeChapterTitle(body.title);
        assertChapterContentLength(body.contentMd);
        const authorNote = normalizeAuthorNote(body.authorNote);
        const now = deps.clock.now();

        const updated = deps.db.transaction(() => {
            const chapter = queryChapterById(deps.db, chapterId);
            if (chapter === null) throw new NovelsFailure("not_found", "chapter not found");
            assertAuthorEditableWorkInTx(deps.db, chapter.work_id, user.userId, "edit drafts");
            const current = deps.db.query<DraftRow, [string]>(`SELECT * FROM chapter_drafts WHERE chapter_id = ?`).get(chapter.id);
            if (current === null) throw new NovelsFailure("not_found", "chapter draft not found");
            const nextKind = body.kind ?? (current.kind as ChapterKind);
            const res = deps.db
                .query(
                    `UPDATE chapter_drafts
                        SET title = ?, kind = ?, content_md = ?, author_note = ?, draft_version = draft_version + 1, updated_at = ?
                      WHERE chapter_id = ? AND draft_version = ?`,
                )
                .run(title, nextKind, body.contentMd, authorNote, now, chapter.id, body.expectedDraftVersion);
            if (res.changes === 0) {
                throwDraftConflict(deps.db, chapter.id);
            }
            // 仅当事务内重读仍处于草稿态时同步更新目录显示标题；已发布章节保持原公开标题直到重新发布
            if (chapter.status === "draft") {
                deps.db.query(`UPDATE chapters SET title = ?, kind = ?, updated_at = ? WHERE id = ?`).run(title, nextKind, now, chapter.id);
            }
            return {chapter, draftVersion: current.draft_version + 1, kind: nextKind};
        })();

        return c.json({
            chapterId: updated.chapter.id,
            workId: updated.chapter.work_id,
            volumeId: updated.chapter.volume_id,
            status: updated.chapter.status as ChapterStatus,
            title,
            kind: updated.kind,
            contentMd: body.contentMd,
            authorNote,
            draftVersion: updated.draftVersion,
            publishedRevisionId: updated.chapter.published_revision_id,
            latestRevisionId: updated.chapter.latest_revision_id,
            updatedAt: isoTime(now),
        });
    });

    // 12. 软删章节并重算作品统计（对齐 Spec DELETE /chapters/:chapterId）
    app.delete("/chapters/:chapterId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const chapterId = c.req.param("chapterId");
        const now = deps.clock.now();

        deps.db.transaction(() => {
            const chapter = queryChapterById(deps.db, chapterId);
            if (chapter === null) throw new NovelsFailure("not_found", "chapter not found");
            const work = assertAuthorEditableWorkInTx(deps.db, chapter.work_id, user.userId, "delete chapters");
            deps.db.query(`UPDATE chapters SET deleted_at = ?, updated_at = ? WHERE id = ?`).run(now, now, chapter.id);
            deps.db.query(`UPDATE works SET toc_version = toc_version + 1, updated_at = ? WHERE id = ?`).run(now, work.id);
            recomputeWorkStats(deps.db, work.id, now);
        })();

        return c.body(null, 204);
    });

    // 12b. 撤回章节（对齐 Spec POST /chapters/:chapterId/unpublish，t04 审查 B7）
    // 将 status 置回 'draft'、published_revision_id 置为 NULL（对外 404），但保留 latest_revision_id 与草稿以便恢复发布时锚点重连
    app.post("/chapters/:chapterId/unpublish", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const chapterId = c.req.param("chapterId");
        const now = deps.clock.now();

        const result = deps.db.transaction(() => {
            const chapter = queryChapterById(deps.db, chapterId);
            if (chapter === null) throw new NovelsFailure("not_found", "chapter not found");
            const work = assertAuthorEditableWorkInTx(deps.db, chapter.work_id, user.userId, "unpublish chapters");
            if (chapter.status === "published" || chapter.published_revision_id !== null) {
                deps.db
                    .query(
                        `UPDATE chapters
                            SET status = 'draft',
                                published_revision_id = NULL,
                                updated_at = ?
                          WHERE id = ?`,
                    )
                    .run(now, chapter.id);
                deps.db.query(`UPDATE works SET toc_version = toc_version + 1, updated_at = ? WHERE id = ?`).run(now, work.id);
                recomputeWorkStats(deps.db, work.id, now);
            }
            const fresh = queryChapterById(deps.db, chapter.id)!;
            const draft = deps.db.query<DraftRow, [string]>(`SELECT * FROM chapter_drafts WHERE chapter_id = ?`).get(chapter.id);
            return {fresh, draftVersion: draft?.draft_version ?? 1};
        })();

        return c.json({
            chapterId: result.fresh.id,
            workId: result.fresh.work_id,
            status: result.fresh.status as ChapterStatus,
            publishedRevisionId: result.fresh.published_revision_id,
            latestRevisionId: result.fresh.latest_revision_id,
            draftVersion: result.draftVersion,
            updatedAt: isoTime(result.fresh.updated_at),
        });
    });

    // 13. 发布章节（对齐 Spec POST /chapters/:chapterId/publish；以 latest_revision_id 为迁移基准支持撤回后重发衔接，t04 审查 B7/I8/I13）
    app.post("/chapters/:chapterId/publish", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const chapterId = c.req.param("chapterId");
        const body = await readJsonBody(c, PublishChapterRequest);
        const changeNote = normalizeChangeNote(body.changeNote);
        const migrationMode = body.migrationMode ?? "auto";
        const idempotencyKey = body.idempotencyKey;
        const now = deps.clock.now();

        const chapter = queryChapterById(deps.db, chapterId);
        if (chapter === null) throw new NovelsFailure("not_found", "chapter not found");
        const preWork = queryWorkById(deps.db, chapter.work_id);
        if (preWork === null) throw new NovelsFailure("not_found", "work not found");
        if (preWork.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can publish chapters");
        if (preWork.visibility === "removed") throw new NovelsFailure("forbidden", "removed work cannot publish chapters");

        // 幂等重放先查（未过期）
        if (idempotencyKey !== undefined) {
            const cached = deps.db
                .query<{response_json: string; expires_at: number}, [string, string]>(
                    `SELECT response_json, expires_at FROM publish_idempotency WHERE chapter_id = ? AND idempotency_key = ?`,
                )
                .get(chapter.id, idempotencyKey);
            if (cached !== null && cached.expires_at > now) {
                return c.json(JSON.parse(cached.response_json) as PublishChapterResponse);
            }
        }

        const draft = deps.db.query<DraftRow, [string]>(`SELECT * FROM chapter_drafts WHERE chapter_id = ?`).get(chapter.id);
        if (draft === null) throw new NovelsFailure("not_found", "chapter draft not found");
        if (draft.draft_version !== body.expectedDraftVersion) {
            throwDraftConflict(deps.db, chapter.id);
        }

        // 在写事务之外完成方言净化（含失败关闭批注对账）与段落键对齐计算；基准取 latest_revision_id 兼容撤回后恢复发布（B7）
        const safeTitle = sanitizePlainMetadata(draft.title, "title");
        const safeAuthorNote = sanitizePlainMetadata(draft.author_note, "authorNote");
        const sanitized = sanitizeChapterMarkdown(draft.content_md, {title: safeTitle, authorNote: safeAuthorNote});
        const baseRevisionId = chapter.latest_revision_id ?? chapter.published_revision_id;
        const oldBlocks =
            baseRevisionId !== null
                ? toExistingBlocks(loadRevisionBlocks(deps.db, baseRevisionId))
                : null;
        const assignedBlocks = assignParagraphKeys(oldBlocks, sanitized.blocks, migrationMode);

        const revisionId = generateId("rev");
        const response: PublishChapterResponse = deps.db.transaction(() => {
            const work = assertAuthorEditableWorkInTx(deps.db, chapter.work_id, user.userId, "publish chapters");
            if (idempotencyKey !== undefined) {
                const again = deps.db
                    .query<{response_json: string; expires_at: number}, [string, string]>(
                        `SELECT response_json, expires_at FROM publish_idempotency WHERE chapter_id = ? AND idempotency_key = ?`,
                    )
                    .get(chapter.id, idempotencyKey);
                if (again !== null && again.expires_at > now) {
                    return JSON.parse(again.response_json) as PublishChapterResponse;
                }
            }

            // 事务内重新确认 draft_version 与 latest_revision_id 未并发变动
            const latestChapter = queryChapterById(deps.db, chapter.id);
            if (latestChapter === null) throw new NovelsFailure("not_found", "chapter not found");
            if (
                latestChapter.latest_revision_id !== chapter.latest_revision_id ||
                latestChapter.published_revision_id !== chapter.published_revision_id
            ) {
                throwDraftConflict(deps.db, chapter.id, "chapter published concurrently");
            }
            const bumpDraft = deps.db
                .query(`UPDATE chapter_drafts SET draft_version = draft_version + 1, updated_at = ? WHERE chapter_id = ? AND draft_version = ?`)
                .run(now, chapter.id, body.expectedDraftVersion);
            if (bumpDraft.changes === 0) {
                throwDraftConflict(deps.db, chapter.id);
            }

            const maxVer = deps.db
                .query<{m: number | null}, [string]>(`SELECT MAX(version_no) AS m FROM chapter_revisions WHERE chapter_id = ?`)
                .get(chapter.id);
            const versionNo = (maxVer?.m ?? 0) + 1;
            const firstPublishedAt = latestChapter.first_published_at ?? now;

            deps.db
                .query(
                    `INSERT INTO chapter_revisions (
                        id, chapter_id, version_no, source_kind, rollback_from_revision_id,
                        title, kind, content_md, author_note, change_note, sanitizer_version, word_count, created_at
                     ) VALUES (?, ?, ?, 'publish', NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                    revisionId,
                    chapter.id,
                    versionNo,
                    safeTitle,
                    draft.kind,
                    draft.content_md,
                    safeAuthorNote,
                    changeNote,
                    sanitized.sanitizerVersion,
                    sanitized.wordCount,
                    now,
                );

            const insertBlock = deps.db.query(
                `INSERT INTO chapter_revision_blocks (
                    revision_id, block_index, paragraph_key, commentable, block_type, rendered_html, plain_text, text_hash
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            );
            for (const block of assignedBlocks) {
                insertBlock.run(
                    revisionId,
                    block.blockIndex,
                    block.paragraphKey,
                    block.commentable ? 1 : 0,
                    block.blockType,
                    block.renderedHtml,
                    block.plainText,
                    block.textHash,
                );
            }

            deps.db
                .query(
                    `UPDATE chapters
                        SET title = ?, kind = ?, status = 'published',
                            published_revision_id = ?, latest_revision_id = ?,
                            first_published_at = ?, updated_at = ?
                      WHERE id = ?`,
                )
                .run(safeTitle, draft.kind, revisionId, revisionId, firstPublishedAt, now, chapter.id);

            const {detachedCount, reattachedCount} = reconcileParagraphCommentsInTx(deps.db, chapter.id, assignedBlocks, false);
            recomputeWorkStats(deps.db, work.id, now);

            const payload: PublishChapterResponse = {
                chapterId: chapter.id,
                revisionId,
                versionNo,
                wordCount: sanitized.wordCount,
                draftVersion: body.expectedDraftVersion + 1,
                publishedAt: isoTime(firstPublishedAt),
                detachedCount,
                reattachedCount,
            };

            if (idempotencyKey !== undefined) {
                deps.db
                    .query(
                        `INSERT OR REPLACE INTO publish_idempotency (chapter_id, idempotency_key, revision_id, response_json, created_at, expires_at)
                         VALUES (?, ?, ?, ?, ?, ?)`,
                    )
                    .run(chapter.id, idempotencyKey, revisionId, JSON.stringify(payload), now, now + IDEMPOTENCY_TTL_MS);
            }
            return payload;
        })();

        return c.json(response, 201);
    });

    // 14. 修订历史列表（对齐 Spec GET /chapters/:chapterId/revisions，仅作者本人）
    app.get("/chapters/:chapterId/revisions", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        const chapter = queryChapterById(deps.db, c.req.param("chapterId"));
        if (chapter === null) throw new NovelsFailure("not_found", "chapter not found");
        const work = queryWorkById(deps.db, chapter.work_id);
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can view revisions");

        const rows = deps.db
            .query<RevisionRow, [string]>(`SELECT * FROM chapter_revisions WHERE chapter_id = ? ORDER BY version_no DESC`)
            .all(chapter.id);

        return c.json({
            items: rows.map((r) => ({
                id: r.id,
                chapterId: r.chapter_id,
                versionNo: r.version_no,
                sourceKind: r.source_kind as RevisionSourceKind,
                rollbackFromRevisionId: r.rollback_from_revision_id,
                title: r.title,
                kind: r.kind as ChapterKind,
                changeNote: r.change_note,
                wordCount: r.word_count,
                sanitizerVersion: r.sanitizer_version,
                createdAt: isoTime(r.created_at),
            })),
        });
    });

    // 15. 单条历史修订只读详情（对齐 Spec GET /chapters/:chapterId/revisions/:revisionId，仅作者本人）
    app.get("/chapters/:chapterId/revisions/:revisionId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        const chapter = queryChapterById(deps.db, c.req.param("chapterId"));
        if (chapter === null) throw new NovelsFailure("not_found", "chapter not found");
        const work = queryWorkById(deps.db, chapter.work_id);
        if (work === null) throw new NovelsFailure("not_found", "work not found");
        if (work.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can view revisions");

        const revision = deps.db
            .query<RevisionRow, [string, string]>(`SELECT * FROM chapter_revisions WHERE id = ? AND chapter_id = ?`)
            .get(c.req.param("revisionId"), chapter.id);
        if (revision === null) throw new NovelsFailure("not_found", "revision not found");

        const blocks = loadRevisionBlocks(deps.db, revision.id);
        return c.json({
            id: revision.id,
            chapterId: revision.chapter_id,
            versionNo: revision.version_no,
            sourceKind: revision.source_kind as RevisionSourceKind,
            rollbackFromRevisionId: revision.rollback_from_revision_id,
            title: revision.title,
            kind: revision.kind as ChapterKind,
            contentMd: revision.content_md,
            authorNote: revision.author_note,
            changeNote: revision.change_note,
            wordCount: revision.word_count,
            sanitizerVersion: revision.sanitizer_version,
            createdAt: isoTime(revision.created_at),
            blocks: toRenderedBlocks(blocks),
        });
    });

    // 16. 一键回滚到指定历史修订（对齐 Spec POST /chapters/:chapterId/revisions/:revisionId/rollback）
    app.post("/chapters/:chapterId/revisions/:revisionId/rollback", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.writeLimiter.checkBoth(deps.clientIp(c), user.userId);
        const chapterId = c.req.param("chapterId");
        const targetRevisionId = c.req.param("revisionId");
        const body = await readJsonBody(c, RollbackRevisionRequest);

        const chapter = queryChapterById(deps.db, chapterId);
        if (chapter === null) throw new NovelsFailure("not_found", "chapter not found");
        const preWork = queryWorkById(deps.db, chapter.work_id);
        if (preWork === null) throw new NovelsFailure("not_found", "work not found");
        if (preWork.author_id !== user.userId) throw new NovelsFailure("forbidden", "only the work author can rollback revisions");
        if (preWork.visibility === "removed") throw new NovelsFailure("forbidden", "removed work cannot rollback revisions");

        const targetRevision = deps.db
            .query<RevisionRow, [string, string]>(`SELECT * FROM chapter_revisions WHERE id = ? AND chapter_id = ?`)
            .get(targetRevisionId, chapter.id);
        if (targetRevision === null) throw new NovelsFailure("not_found", "target revision not found");

        const changeNote = normalizeChangeNote(body.changeNote) || `回滚至 v${String(targetRevision.version_no)}`;

        // 事务外使用当前净化器重净化历史源文（I12 防止带回旧净化器漏洞）
        const safeTitle = sanitizePlainMetadata(targetRevision.title, "title");
        const safeAuthorNote = sanitizePlainMetadata(targetRevision.author_note, "authorNote");
        const sanitized = sanitizeChapterMarkdown(targetRevision.content_md, {title: safeTitle, authorNote: safeAuthorNote});
        const targetBlocks = toExistingBlocks(loadRevisionBlocks(deps.db, targetRevision.id));
        const assignedBlocks = assignRollbackParagraphKeys(targetBlocks, sanitized.blocks);

        const now = deps.clock.now();
        const newRevisionId = generateId("rev");

        const payload: PublishChapterResponse = deps.db.transaction(() => {
            const work = assertAuthorEditableWorkInTx(deps.db, chapter.work_id, user.userId, "rollback revisions");
            const freshChapter = queryChapterById(deps.db, chapter.id);
            if (freshChapter === null) throw new NovelsFailure("not_found", "chapter not found");
            const bumpDraft = deps.db
                .query(
                    `UPDATE chapter_drafts
                        SET title = ?, kind = ?, content_md = ?, author_note = ?, draft_version = draft_version + 1, updated_at = ?
                      WHERE chapter_id = ? AND draft_version = ?`,
                )
                .run(safeTitle, targetRevision.kind, targetRevision.content_md, safeAuthorNote, now, chapter.id, body.expectedDraftVersion);
            if (bumpDraft.changes === 0) {
                throwDraftConflict(deps.db, chapter.id);
            }

            const maxVer = deps.db
                .query<{m: number | null}, [string]>(`SELECT MAX(version_no) AS m FROM chapter_revisions WHERE chapter_id = ?`)
                .get(chapter.id);
            const versionNo = (maxVer?.m ?? 0) + 1;
            const firstPublishedAt = freshChapter.first_published_at ?? now;

            deps.db
                .query(
                    `INSERT INTO chapter_revisions (
                        id, chapter_id, version_no, source_kind, rollback_from_revision_id,
                        title, kind, content_md, author_note, change_note, sanitizer_version, word_count, created_at
                     ) VALUES (?, ?, ?, 'rollback', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                )
                .run(
                    newRevisionId,
                    chapter.id,
                    versionNo,
                    targetRevision.id,
                    safeTitle,
                    targetRevision.kind,
                    targetRevision.content_md,
                    safeAuthorNote,
                    changeNote,
                    sanitized.sanitizerVersion,
                    sanitized.wordCount,
                    now,
                );

            const insertBlock = deps.db.query(
                `INSERT INTO chapter_revision_blocks (
                    revision_id, block_index, paragraph_key, commentable, block_type, rendered_html, plain_text, text_hash
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            );
            for (const block of assignedBlocks) {
                insertBlock.run(
                    newRevisionId,
                    block.blockIndex,
                    block.paragraphKey,
                    block.commentable ? 1 : 0,
                    block.blockType,
                    block.renderedHtml,
                    block.plainText,
                    block.textHash,
                );
            }

            deps.db
                .query(
                    `UPDATE chapters
                        SET title = ?, kind = ?, status = 'published',
                            published_revision_id = ?, latest_revision_id = ?,
                            first_published_at = ?, updated_at = ?
                      WHERE id = ?`,
                )
                .run(safeTitle, targetRevision.kind, newRevisionId, newRevisionId, firstPublishedAt, now, chapter.id);

            const {detachedCount, reattachedCount} = reconcileParagraphCommentsInTx(deps.db, chapter.id, assignedBlocks, true);
            recomputeWorkStats(deps.db, work.id, now);

            return {
                chapterId: chapter.id,
                revisionId: newRevisionId,
                versionNo,
                wordCount: sanitized.wordCount,
                draftVersion: body.expectedDraftVersion + 1,
                publishedAt: isoTime(firstPublishedAt),
                detachedCount,
                reattachedCount,
            };
        })();

        return c.json(payload, 201);
    });
}
