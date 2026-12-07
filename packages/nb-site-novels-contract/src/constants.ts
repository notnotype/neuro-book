/**
 * 官方小说站零 TypeBox 运行时常量（`site.novels`、`site.novels-comments`）：
 * 供前端打包与服务端共用；不得经运行时导入 `typebox`（由 `constants.test.ts` 守卫）。
 */

/** 小说站 API 前缀（挂在 `novels` surface）。 */
export const NOVELS_API_PREFIX = "/api/novels/v1";
/** 小说站 OIDC BFF 前缀（挂在 `novels` surface）。 */
export const NOVELS_AUTH_PREFIX = "/auth";
/** 小说站浏览器导航 / SEO / unlisted 兑换前缀（挂在 `novels` surface）。 */
export const NOVELS_PAGE_PREFIX = "/novels";

export const NOVELS_PATHS = {
    me: "/me",
    works: "/works",
    studioWorks: "/studio/works",
    volumes: "/volumes",
    chapters: "/chapters",
    comments: "/comments",
    adminWorks: "/admin/works",
    adminComments: "/admin/comments",
    adminAuditLogs: "/admin/audit-logs",
} as const;

export const NOVELS_AUTH_PATHS = {
    login: "/login",
    callback: "/callback",
    logout: "/logout",
} as const;

export const AI_DISCLOSURES = ["human", "ai_assisted", "ai_generated"] as const;
export type AiDisclosure = (typeof AI_DISCLOSURES)[number];

export const SERIAL_STATUSES = ["ongoing", "completed", "hiatus", "dropped"] as const;
export type SerialStatus = (typeof SERIAL_STATUSES)[number];

export const AUTHOR_VISIBILITIES = ["draft", "unlisted", "public"] as const;
export type AuthorVisibility = (typeof AUTHOR_VISIBILITIES)[number];

export const WORK_VISIBILITIES = ["draft", "unlisted", "public", "removed"] as const;
export type WorkVisibility = (typeof WORK_VISIBILITIES)[number];

export const CHAPTER_KINDS = ["chapter", "prologue", "epilogue", "interlude", "notice"] as const;
export type ChapterKind = (typeof CHAPTER_KINDS)[number];

export const CHAPTER_STATUSES = ["draft", "published", "hidden"] as const;
export type ChapterStatus = (typeof CHAPTER_STATUSES)[number];

export const REVISION_SOURCE_KINDS = ["publish", "import", "rollback"] as const;
export type RevisionSourceKind = (typeof REVISION_SOURCE_KINDS)[number];

export const MIGRATION_MODES = ["auto", "reset"] as const;
export type MigrationMode = (typeof MIGRATION_MODES)[number];

export const COMMENT_TARGET_TYPES = ["work", "chapter", "paragraph"] as const;
export type CommentTargetType = (typeof COMMENT_TARGET_TYPES)[number];

export const ANCHOR_STATES = ["attached", "detached"] as const;
export type AnchorState = (typeof ANCHOR_STATES)[number];

export const PLACEHOLDER_REASONS = ["deleted", "hidden", "removed"] as const;
export type PlaceholderReason = (typeof PLACEHOLDER_REASONS)[number];

export const IMPORT_INITIAL_STATUSES = ["draft", "published"] as const;
export type ImportInitialStatus = (typeof IMPORT_INITIAL_STATUSES)[number];

export const IMPORT_WARNINGS = ["empty_chapter", "has_comments", "encoding_warning"] as const;
export type ImportWarning = (typeof IMPORT_WARNINGS)[number];

export const ADMIN_AUDIT_ACTIONS = ["work.remove", "work.restore", "comment.remove", "comment.restore"] as const;
export type AdminAuditAction = (typeof ADMIN_AUDIT_ACTIONS)[number];

/** 字段与数量上限（`site.novels` 与 `site.novels-comments` 输入与前置条件）。 */
export const NOVELS_LIMITS = {
    workTitleMin: 1,
    workTitleMax: 80,
    workSubtitleMax: 120,
    workSynopsisMax: 2_000,
    workTagsMax: 10,
    workTagMin: 1,
    workTagMax: 24,
    workChaptersMax: 5_000,
    volumeTitleMin: 1,
    volumeTitleMax: 80,
    chapterTitleMin: 1,
    chapterTitleMax: 80,
    chapterContentMax: 100_000,
    chapterAuthorNoteMax: 2_000,
    chapterChangeNoteMax: 200,
    coverMaxBytes: 5 * 1024 * 1024,
    coverMaxDimension: 4_096,
    importMaxBytes: 15 * 1024 * 1024,
    importMaxFiles: 500,
    importMaxChapters: 2_000,
    importMaxDirectPublishChapters: 200,
    importMaxSessionsPerUser: 3,
    importMaxGlobalBytes: 128 * 1024 * 1024,
    importMaxConcurrent: 2,
    importExcerptMax: 120,
    commentBodyMin: 1,
    commentBodyMax: 2_000,
    anchorQuoteMax: 80,
    maxPinnedPerTarget: 3,
    reasonMax: 500,
    idempotencyKeyMax: 128,
    pageLimitDefault: 20,
    pageLimitMax: 100,
} as const;

export const NOVELS_ERROR_STATUS = {
    unauthenticated: 401,
    account_banned: 403,
    consent_required: 403,
    forbidden: 403,
    comments_disabled: 403,
    not_found: 404,
    bad_request: 400,
    comment_target_invalid: 400,
    draft_conflict: 409,
    toc_conflict: 409,
    import_already_committed: 409,
    revision_outdated: 409,
    payload_too_large: 413,
    unsupported_media_type: 415,
    malformed_comment_tag: 422,
    rate_limited: 429,
    storage_low: 507,
    unavailable: 503,
} as const;

export type NovelsErrorCode = keyof typeof NOVELS_ERROR_STATUS;
export const NOVELS_ERROR_CODES = Object.keys(NOVELS_ERROR_STATUS) as readonly NovelsErrorCode[];

export const THEME_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/u;

/** 统计字符串 Unicode 码点数（与 Spec “码点”口径一致，避免 UTF-16 代理对算成 2）。 */
export function codePointLength(value: string): number {
    let count = 0;
    for (const _ of value) count += 1;
    return count;
}

/** 按 Unicode 码点截断字符串至最多 `max` 个码点。 */
export function sliceCodePoints(value: string, max: number): string {
    if (max <= 0) return "";
    let count = 0;
    let index = 0;
    for (const ch of value) {
        if (count >= max) break;
        count += 1;
        index += ch.length;
    }
    return value.slice(0, index);
}

/** 构造作品/章节/评论等常用相对 API 路径（均不含 `NOVELS_API_PREFIX`）。 */
export const novelsPath = {
    work: (workId: string) => `/works/${encodeURIComponent(workId)}`,
    workToc: (workId: string) => `/works/${encodeURIComponent(workId)}/toc`,
    workCover: (workId: string) => `/works/${encodeURIComponent(workId)}/cover`,
    workUnlistedRotate: (workId: string) => `/works/${encodeURIComponent(workId)}/unlisted-token/rotate`,
    workVolumes: (workId: string) => `/works/${encodeURIComponent(workId)}/volumes`,
    workVolume: (workId: string, volumeId: string) => `/works/${encodeURIComponent(workId)}/volumes/${encodeURIComponent(volumeId)}`,
    workVolumesReorder: (workId: string) => `/works/${encodeURIComponent(workId)}/volumes/reorder`,
    workChapters: (workId: string) => `/works/${encodeURIComponent(workId)}/chapters`,
    workChaptersReorder: (workId: string) => `/works/${encodeURIComponent(workId)}/chapters/reorder`,
    workChapter: (workId: string, chapterId: string) => `/works/${encodeURIComponent(workId)}/chapters/${encodeURIComponent(chapterId)}`,
    workChapterMove: (workId: string, chapterId: string) => `/works/${encodeURIComponent(workId)}/chapters/${encodeURIComponent(chapterId)}/move`,
    workChapterDraft: (workId: string, chapterId: string) => `/works/${encodeURIComponent(workId)}/chapters/${encodeURIComponent(chapterId)}/draft`,
    workChapterPublish: (workId: string, chapterId: string) => `/works/${encodeURIComponent(workId)}/chapters/${encodeURIComponent(chapterId)}/publish`,
    workChapterRevisions: (workId: string, chapterId: string) => `/works/${encodeURIComponent(workId)}/chapters/${encodeURIComponent(chapterId)}/revisions`,
    workChapterRevision: (workId: string, chapterId: string, revisionId: string) =>
        `/works/${encodeURIComponent(workId)}/chapters/${encodeURIComponent(chapterId)}/revisions/${encodeURIComponent(revisionId)}`,
    workChapterRollback: (workId: string, chapterId: string, revisionId: string) =>
        `/works/${encodeURIComponent(workId)}/chapters/${encodeURIComponent(chapterId)}/revisions/${encodeURIComponent(revisionId)}/rollback`,
    workImports: (workId: string) => `/works/${encodeURIComponent(workId)}/imports`,
    workImport: (workId: string, importId: string) => `/works/${encodeURIComponent(workId)}/imports/${encodeURIComponent(importId)}`,
    workImportItem: (workId: string, importId: string, itemId: string) =>
        `/works/${encodeURIComponent(workId)}/imports/${encodeURIComponent(importId)}/items/${encodeURIComponent(itemId)}`,
    workImportCommit: (workId: string, importId: string) => `/works/${encodeURIComponent(workId)}/imports/${encodeURIComponent(importId)}/commit`,
    workComments: (workId: string) => `/works/${encodeURIComponent(workId)}/comments`,
    chapterComments: (workId: string, chapterId: string) => `/works/${encodeURIComponent(workId)}/chapters/${encodeURIComponent(chapterId)}/comments`,
    chapterParagraphCounts: (workId: string, chapterId: string) =>
        `/works/${encodeURIComponent(workId)}/chapters/${encodeURIComponent(chapterId)}/paragraph-counts`,
    paragraphComments: (workId: string, chapterId: string, paragraphKey: string) =>
        `/works/${encodeURIComponent(workId)}/chapters/${encodeURIComponent(chapterId)}/paragraphs/${encodeURIComponent(paragraphKey)}/comments`,
    chapterDetachedComments: (workId: string, chapterId: string) =>
        `/works/${encodeURIComponent(workId)}/chapters/${encodeURIComponent(chapterId)}/detached-comments`,
    comment: (commentId: string) => `/comments/${encodeURIComponent(commentId)}`,
    commentReplies: (commentId: string) => `/comments/${encodeURIComponent(commentId)}/replies`,
    commentPin: (commentId: string) => `/comments/${encodeURIComponent(commentId)}/pin`,
    commentUnpin: (commentId: string) => `/comments/${encodeURIComponent(commentId)}/unpin`,
    commentHide: (commentId: string) => `/comments/${encodeURIComponent(commentId)}/hide`,
    commentUnhide: (commentId: string) => `/comments/${encodeURIComponent(commentId)}/unhide`,
    adminWorkRemove: (workId: string) => `/admin/works/${encodeURIComponent(workId)}/remove`,
    adminWorkRestore: (workId: string) => `/admin/works/${encodeURIComponent(workId)}/restore`,
    adminCommentRemove: (commentId: string) => `/admin/comments/${encodeURIComponent(commentId)}/remove`,
    adminCommentRestore: (commentId: string) => `/admin/comments/${encodeURIComponent(commentId)}/restore`,
} as const;
