/**
 * 作品相关共用的数据库读取、校验、DTO 序列化与统计重算。
 */

import type {Database} from "bun:sqlite";

import {
    codePointLength,
    NOVELS_API_PREFIX,
    NOVELS_LIMITS,
    novelsPagePath,
    novelsPath,
    type AiDisclosure,
    type AuthorSummary,
    type ReadingResumeItem,
    type SerialStatus,
    type WorkDetail,
    type WorkSummary,
    type WorkVisibility,
} from "@notnotype/nb-site-novels-contract";

import {deriveUnlistedToken} from "../auth/cookies";
import {isoTime} from "../crypto";
import {NovelsFailure} from "../errors";

export interface WorkDbRow {
    readonly id: string;
    readonly author_id: number;
    readonly title: string;
    readonly subtitle: string;
    readonly synopsis: string;
    readonly theme_color: string | null;
    readonly ai_disclosure: string;
    readonly serial_status: string;
    readonly visibility: string;
    readonly pre_remove_visibility: string | null;
    readonly remove_reason: string | null;
    readonly removed_at: number | null;
    readonly removed_by: number | null;
    readonly comments_enabled: number;
    readonly tags_json: string;
    readonly cover_blob_rel: string | null;
    readonly cover_mime: string | null;
    readonly cover_width: number | null;
    readonly cover_height: number | null;
    readonly unlisted_token_version: number;
    readonly toc_version: number;
    readonly word_count: number;
    readonly published_chapter_count: number;
    readonly last_chapter_published_at: number | null;
    readonly created_at: number;
    readonly updated_at: number;
    readonly deleted_at: number | null;
    readonly author_username: string | null;
    readonly author_display_name: string | null;
    readonly author_pen_name: string | null;
}

/**
 * 读作品时联查作者投影要带的列：用户名、账号显示名与笔名。
 * 作者名的取值只在 {@link publicAuthorName} 一处，所以凡是构造 {@link WorkDbRow} 的查询都用这一段，免得漏列后回落到显示名。
 */
export const WORK_AUTHOR_COLUMNS = `p.username AS author_username, p.display_name AS author_display_name, p.pen_name AS author_pen_name`;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/u;

export function normalizeWorkTitle(raw: string): string {
    const trimmed = raw.trim();
    const len = codePointLength(trimmed);
    if (len < NOVELS_LIMITS.workTitleMin || len > NOVELS_LIMITS.workTitleMax) {
        throw new NovelsFailure("bad_request", `work title length must be ${String(NOVELS_LIMITS.workTitleMin)}..${String(NOVELS_LIMITS.workTitleMax)}`);
    }
    return trimmed;
}

export function normalizeSubtitle(raw: string | undefined): string {
    if (raw === undefined) return "";
    const trimmed = raw.trim();
    if (codePointLength(trimmed) > NOVELS_LIMITS.workSubtitleMax) {
        throw new NovelsFailure("bad_request", `work subtitle exceeds ${String(NOVELS_LIMITS.workSubtitleMax)} chars`);
    }
    return trimmed;
}

export function normalizeSynopsis(raw: string | undefined): string {
    if (raw === undefined) return "";
    const trimmed = raw.trim();
    if (codePointLength(trimmed) > NOVELS_LIMITS.workSynopsisMax) {
        throw new NovelsFailure("bad_request", `work synopsis exceeds ${String(NOVELS_LIMITS.workSynopsisMax)} chars`);
    }
    return trimmed;
}

export function normalizeThemeColor(raw: string | null | undefined): string | null {
    if (raw === undefined || raw === null || raw.trim() === "") return null;
    const trimmed = raw.trim();
    if (!HEX_COLOR.test(trimmed)) {
        throw new NovelsFailure("bad_request", "themeColor must be a #RRGGBB hex color");
    }
    return trimmed.toLowerCase();
}

export function normalizeTags(raw: readonly string[] | undefined): string[] {
    if (raw === undefined) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of raw) {
        const cleaned = item.trim();
        if (codePointLength(cleaned) > NOVELS_LIMITS.workTagMax) {
            throw new NovelsFailure("bad_request", `tag length exceeds ${String(NOVELS_LIMITS.workTagMax)} chars`);
        }
        const key = cleaned.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(cleaned);
        if (out.length > NOVELS_LIMITS.workTagsMax) {
            throw new NovelsFailure("bad_request", `too many tags (max ${String(NOVELS_LIMITS.workTagsMax)})`);
        }
    }
    return out;
}

export function parseTagsJson(raw: string): string[] {
    try {
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
    } catch {
        return [];
    }
}

export function queryWorkById(db: Database, workId: string): WorkDbRow | null {
    return db
        .query<WorkDbRow, [string]>(
            `SELECT w.*, ${WORK_AUTHOR_COLUMNS}
               FROM works w
               LEFT JOIN author_profiles p ON p.user_id = w.author_id
              WHERE w.id = ? AND w.deleted_at IS NULL`,
        )
        .get(workId);
}

/** 没有作者投影时（账号还没登录过小说站）用 `user_<id>` 顶替用户名，保证响应里的用户名非空。 */
function fallbackUsername(userId: number, username: string | null): string {
    return username ?? `user_${String(userId)}`;
}

/**
 * 对外的作者名：笔名非空取笔名，否则取账号显示名，都没有时取用户名。
 * 作品卡片、搜索、批量续读、书架与作者主页都走这里；评论署名不走（决定见 w00062 t04 README），用 {@link accountAuthorSummary}。
 */
export function publicAuthorName(
    penName: string | null,
    displayName: string | null,
    username: string,
): string {
    if (penName !== null && penName !== "") return penName;
    return displayName ?? username;
}

/** 作品上的作者摘要：`displayName` 是对外作者名（笔名优先）。 */
export function authorSummaryFromRow(
    userId: number,
    username: string | null,
    displayName: string | null,
    penName: string | null,
): AuthorSummary {
    const u = fallbackUsername(userId, username);
    return {id: userId, username: u, displayName: publicAuthorName(penName, displayName, u)};
}

/** 评论署名用的作者摘要：只用账号显示名，设了笔名也不换（w00062 t04 决定 5）。 */
export function accountAuthorSummary(userId: number, username: string | null, displayName: string | null): AuthorSummary {
    const u = fallbackUsername(userId, username);
    return {id: userId, username: u, displayName: displayName ?? u};
}

/** 作品行上的对外作者名，给搜索与列表这类只要名字的地方用。 */
export function workRowAuthorName(row: WorkDbRow): string {
    return authorSummaryFromRow(row.author_id, row.author_username, row.author_display_name, row.author_pen_name).displayName;
}

export function serializeWorkSummary(row: WorkDbRow): WorkSummary {
    const hasCover = row.cover_blob_rel !== null;
    return {
        id: row.id,
        title: row.title,
        subtitle: row.subtitle,
        synopsis: row.synopsis,
        themeColor: row.theme_color,
        aiDisclosure: row.ai_disclosure as AiDisclosure,
        serialStatus: row.serial_status as SerialStatus,
        visibility: row.visibility as WorkVisibility,
        commentsEnabled: row.comments_enabled === 1,
        tags: parseTagsJson(row.tags_json),
        hasCover,
        coverUrl: hasCover ? `${NOVELS_API_PREFIX}${novelsPath.workCover(row.id)}` : null,
        wordCount: row.word_count,
        publishedChapterCount: row.published_chapter_count,
        lastChapterPublishedAt: row.last_chapter_published_at === null ? null : isoTime(row.last_chapter_published_at),
        tocVersion: row.toc_version,
        author: authorSummaryFromRow(row.author_id, row.author_username, row.author_display_name, row.author_pen_name),
        createdAt: isoTime(row.created_at),
        updatedAt: isoTime(row.updated_at),
    };
}

export function serializeWorkDetail(
    row: WorkDbRow,
    options: {readonly includeAuthorFields: boolean; readonly sessionSecret: string},
): WorkDetail {
    const summary = serializeWorkSummary(row);
    const detail: WorkDetail = {
        ...summary,
        ...(options.includeAuthorFields
            ? {
                  removeReason: row.remove_reason,
                  unlistedSharePath:
                      row.visibility === "unlisted"
                          ? `${novelsPagePath.work(row.id)}?key=${encodeURIComponent(deriveUnlistedToken(options.sessionSecret, row.id, row.unlisted_token_version))}`
                          : null,
              }
            : {}),
    };
    return detail;
}

/**
 * 阅读顺序的比较规则：先按分卷顺序（无卷区排最前，已删分卷的章排最后），再按章内排序号，最后按 id 定序。
 * 目录接口、阅读页上一章下一章与继续阅读的章序号都用它，三处必须是同一个顺序，所以只在这里写一份。
 */
export function compareReadingOrder(
    a: {readonly volume_id: string | null; readonly sort_order: number; readonly id: string},
    b: {readonly volume_id: string | null; readonly sort_order: number; readonly id: string},
    volumeRank: ReadonlyMap<string, number>,
): number {
    const va = a.volume_id === null ? 0 : (volumeRank.get(a.volume_id) ?? Number.MAX_SAFE_INTEGER);
    const vb = b.volume_id === null ? 0 : (volumeRank.get(b.volume_id) ?? Number.MAX_SAFE_INTEGER);
    if (va !== vb) return va - vb;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 把已按 `sort_order, id` 排好的分卷列表转成“分卷 id 到名次（从 1 起）”的表，供 {@link compareReadingOrder} 用。 */
export function volumeRankMap(orderedVolumes: readonly {readonly id: string}[]): Map<string, number> {
    const rank = new Map<string, number>();
    for (let i = 0; i < orderedVolumes.length; i += 1) rank.set(orderedVolumes[i]!.id, i + 1);
    return rank;
}

/**
 * 一次取回多部作品的“已发布章按阅读顺序排列的 id 列表”：分卷一次查询、已发布章一次查询，不随作品数增加查询次数。
 * 章序号是这份列表里的位置，所以要把整部作品的已发布章都取出来；每次最多 {@link NOVELS_LIMITS.resumeItemsMax} 部，
 * 只取四个窄列，量级可以接受。
 */
export function queryPublishedReadingOrders(db: Database, workIds: readonly string[]): Map<string, string[]> {
    const result = new Map<string, string[]>();
    if (workIds.length === 0) return result;
    const marks = workIds.map(() => "?").join(", ");
    const volumes = db
        .query<{id: string; work_id: string}, string[]>(
            `SELECT id, work_id FROM volumes WHERE work_id IN (${marks}) AND deleted_at IS NULL ORDER BY sort_order ASC, id ASC`,
        )
        .all(...workIds);
    const volumesByWork = new Map<string, {id: string}[]>();
    for (const v of volumes) {
        const list = volumesByWork.get(v.work_id);
        if (list === undefined) volumesByWork.set(v.work_id, [v]);
        else list.push(v);
    }
    const chapters = db
        .query<{id: string; work_id: string; volume_id: string | null; sort_order: number}, string[]>(
            `SELECT id, work_id, volume_id, sort_order FROM chapters
              WHERE work_id IN (${marks}) AND deleted_at IS NULL AND status = 'published'`,
        )
        .all(...workIds);
    const chaptersByWork = new Map<string, typeof chapters>();
    for (const ch of chapters) {
        const list = chaptersByWork.get(ch.work_id);
        if (list === undefined) chaptersByWork.set(ch.work_id, [ch]);
        else list.push(ch);
    }
    for (const workId of workIds) {
        const rank = volumeRankMap(volumesByWork.get(workId) ?? []);
        const sorted = [...(chaptersByWork.get(workId) ?? [])].sort((a, b) => compareReadingOrder(a, b, rank));
        result.set(
            workId,
            sorted.map((ch) => ch.id),
        );
    }
    return result;
}

/** 作品“对读者可见”的条件（别名 `w`）：公开且未删。非公开、已下架、已删的作品，书架与阅读历史的条目保留但不出现。 */
export const VISIBLE_WORK_SQL = `w.visibility = 'public' AND w.deleted_at IS NULL`;

/**
 * 把“作品加章”的清单水合成续读项：只留下作品公开、章属于该作品且已发布的项，顺序跟清单一致。
 * `POST /works/resume`（游客的本机记录）与阅读历史（账号的同步记录）共用这一个函数，
 * 两处的可见性判断、章序号与作者名因此不会各写各的。
 * 三次查询取完，不逐项查：作品、章、各作品已发布章的阅读顺序；调用方负责把清单限制在一页的量级。
 */
export function hydrateResumeItems(db: Database, wanted: ReadonlyMap<string, string>): ReadingResumeItem[] {
    if (wanted.size === 0) return [];
    const workIds = [...wanted.keys()];
    const workRows = db
        .query<WorkDbRow, string[]>(
            `SELECT w.*, ${WORK_AUTHOR_COLUMNS}
               FROM works w
               LEFT JOIN author_profiles p ON p.user_id = w.author_id
              WHERE w.id IN (${workIds.map(() => "?").join(", ")}) AND ${VISIBLE_WORK_SQL}`,
        )
        .all(...workIds);
    const works = new Map(workRows.map((row) => [row.id, row]));

    const chapterIds = [...new Set(wanted.values())];
    const chapterRows = db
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
    const orders = queryPublishedReadingOrders(db, visibleWorkIds);

    return visibleWorkIds.map((workId): ReadingResumeItem => {
        const work = works.get(workId)!;
        const chapter = chapters.get(wanted.get(workId)!)!;
        const summary = serializeWorkSummary(work);
        return {
            workId,
            title: work.title,
            authorName: workRowAuthorName(work),
            themeColor: summary.themeColor,
            hasCover: summary.hasCover,
            coverUrl: summary.coverUrl,
            chapterId: chapter.id,
            chapterTitle: chapter.title,
            chapterIndex: orders.get(workId)!.indexOf(chapter.id) + 1,
            publishedChapterCount: work.published_chapter_count,
        };
    });
}

/** 事务内重算某作品的公开字数、已发布章数与最近发布时间。 */
export function recomputeWorkStats(db: Database, workId: string, nowMs: number): void {
    const stats = db
        .query<{total_words: number | null; chapter_count: number; last_pub: number | null}, [string]>(
            `SELECT COALESCE(SUM(r.word_count), 0) AS total_words,
                    COUNT(c.id) AS chapter_count,
                    MAX(c.first_published_at) AS last_pub
               FROM chapters c
               JOIN chapter_revisions r ON r.id = c.published_revision_id
              WHERE c.work_id = ? AND c.deleted_at IS NULL AND c.status = 'published'`,
        )
        .get(workId);
    db.query(
        `UPDATE works
            SET word_count = ?,
                published_chapter_count = ?,
                last_chapter_published_at = ?,
                updated_at = ?
          WHERE id = ?`,
    ).run(stats?.total_words ?? 0, stats?.chapter_count ?? 0, stats?.last_pub ?? null, nowMs, workId);
}

/** 游标编解码（base64url JSON）。 */
export function encodeCursor(payload: Readonly<Record<string, unknown>>): string {
    return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor<T extends Record<string, unknown>>(raw: string | undefined): T | null {
    if (raw === undefined || raw === "") return null;
    try {
        const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as unknown;
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
        return parsed as T;
    } catch {
        throw new NovelsFailure("bad_request", "invalid pagination cursor");
    }
}

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

/** 列表接口的 `limit` 参数：缺省 20，范围 1 到 50。 */
export function parsePageSize(raw: string | undefined): number {
    if (raw === undefined || raw === "") return DEFAULT_PAGE_SIZE;
    if (!/^\d+$/u.test(raw)) throw new NovelsFailure("bad_request", "invalid limit");
    const n = Number(raw);
    if (n < 1 || n > MAX_PAGE_SIZE) throw new NovelsFailure("bad_request", `limit must be 1..${String(MAX_PAGE_SIZE)}`);
    return n;
}

/** 偏移式游标里的偏移量；没有游标或游标里的值不合法时从头开始。 */
export function cursorOffset(raw: string | undefined): number {
    const cursor = decodeCursor<{offset?: number}>(raw);
    return typeof cursor?.offset === "number" && Number.isInteger(cursor.offset) && cursor.offset >= 0 ? cursor.offset : 0;
}

/**
 * 查询参数里的用户名按“账号用户名”的口径规整：只把 ASCII 大写转小写。
 * 不用 `toLowerCase()`：它会把开尔文符号（U+212A）转成 ASCII 的 k，让一个不合规的输入撞上真用户名。
 */
export function normalizeUsernameQuery(raw: string): string {
    return raw.trim().replace(/[A-Z]/gu, (ch) => ch.toLowerCase());
}

/** 作者资料（笔名与简介）；投影行不存在时按没设过处理。 */
export function queryAuthorProfile(db: Database, userId: number): {readonly penName: string | null; readonly bio: string} {
    const row = db
        .query<{pen_name: string | null; bio: string}, [number]>(`SELECT pen_name, bio FROM author_profiles WHERE user_id = ?`)
        .get(userId);
    return {penName: row?.pen_name ?? null, bio: row?.bio ?? ""};
}
