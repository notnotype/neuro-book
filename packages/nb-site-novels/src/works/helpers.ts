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
}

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
            `SELECT w.*, p.username AS author_username, p.display_name AS author_display_name
               FROM works w
               LEFT JOIN author_profiles p ON p.user_id = w.author_id
              WHERE w.id = ? AND w.deleted_at IS NULL`,
        )
        .get(workId);
}

export function authorSummaryFromRow(userId: number, username: string | null, displayName: string | null): AuthorSummary {
    const u = username ?? `user_${String(userId)}`;
    return {id: userId, username: u, displayName: displayName ?? u};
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
        author: authorSummaryFromRow(row.author_id, row.author_username, row.author_display_name),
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
