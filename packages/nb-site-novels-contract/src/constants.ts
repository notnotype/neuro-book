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
    meta: "/meta",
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
    resumeItemsMax: 20,
    penNameMax: 24,
    authorBioMax: 160,
    bookshelfMax: 500,
    readingPositionsMax: 300,
    readingPushItemsMax: 20,
    /** 同步的块序号上界：一章不会有这么多块，只防 `1e300` 这类能通过整数检查的值被存下并回给别的设备。 */
    syncedBlockIndexMax: 1_000_000,
    readingRemovalRetentionDays: 90,
    readerPrefsMaxBytes: 2_048,
    readerPrefsMaxKeys: 16,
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
    shelf_full: 409,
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

/** 构造作品/章节/评论等常用相对 API 路径（均不含 `NOVELS_API_PREFIX`，严格对齐 `site.novels` 与 `site.novels-comments`）。 */
export const novelsPath = {
    meta: () => "/meta",
    me: () => "/me",
    meAuthorProfile: () => "/me/author-profile",
    meSummary: () => "/me/summary",
    meComments: () => "/me/comments",
    meBookshelf: () => "/me/bookshelf",
    meBookshelfItem: (workId: string) => `/me/bookshelf/${encodeURIComponent(workId)}`,
    meReadingSync: () => "/me/reading-sync",
    meReadingPositions: () => "/me/reading-positions",
    meReadingPosition: (workId: string) => `/me/reading-positions/${encodeURIComponent(workId)}`,
    meReadingHistory: () => "/me/reading-history",
    meReaderPrefs: () => "/me/reader-prefs",
    author: (username: string) => `/authors/${encodeURIComponent(username)}`,
    studioWorks: () => "/studio/works",
    studioWorkHiddenComments: (workId: string) => `/studio/works/${encodeURIComponent(workId)}/hidden-comments`,
    works: () => "/works",
    worksResume: () => "/works/resume",
    work: (workId: string) => `/works/${encodeURIComponent(workId)}`,
    workToc: (workId: string) => `/works/${encodeURIComponent(workId)}/toc`,
    workCover: (workId: string) => `/works/${encodeURIComponent(workId)}/cover`,
    workUnlistedRotate: (workId: string) => `/works/${encodeURIComponent(workId)}/unlisted-token/rotate`,
    workVolumes: (workId: string) => `/works/${encodeURIComponent(workId)}/volumes`,
    volume: (volumeId: string) => `/volumes/${encodeURIComponent(volumeId)}`,
    workVolumesOrder: (workId: string) => `/works/${encodeURIComponent(workId)}/volumes/order`,
    workChapters: (workId: string) => `/works/${encodeURIComponent(workId)}/chapters`,
    workChaptersOrder: (workId: string) => `/works/${encodeURIComponent(workId)}/chapters/order`,
    chapter: (chapterId: string) => `/chapters/${encodeURIComponent(chapterId)}`,
    chapterMove: (chapterId: string) => `/chapters/${encodeURIComponent(chapterId)}/move`,
    chapterDraft: (chapterId: string) => `/chapters/${encodeURIComponent(chapterId)}/draft`,
    chapterPublish: (chapterId: string) => `/chapters/${encodeURIComponent(chapterId)}/publish`,
    chapterUnpublish: (chapterId: string) => `/chapters/${encodeURIComponent(chapterId)}/unpublish`,
    chapterRevisions: (chapterId: string) => `/chapters/${encodeURIComponent(chapterId)}/revisions`,
    chapterRevision: (chapterId: string, revisionId: string) =>
        `/chapters/${encodeURIComponent(chapterId)}/revisions/${encodeURIComponent(revisionId)}`,
    chapterRollback: (chapterId: string, revisionId: string) =>
        `/chapters/${encodeURIComponent(chapterId)}/revisions/${encodeURIComponent(revisionId)}/rollback`,
    workImportsPreview: (workId: string) => `/works/${encodeURIComponent(workId)}/imports/preview`,
    workImport: (workId: string, importId: string) => `/works/${encodeURIComponent(workId)}/imports/${encodeURIComponent(importId)}`,
    workImportItem: (workId: string, importId: string, itemId: string) =>
        `/works/${encodeURIComponent(workId)}/imports/${encodeURIComponent(importId)}/items/${encodeURIComponent(itemId)}`,
    workImportCommit: (workId: string, importId: string) => `/works/${encodeURIComponent(workId)}/imports/${encodeURIComponent(importId)}/commit`,
    workComments: (workId: string) => `/works/${encodeURIComponent(workId)}/comments`,
    chapterComments: (chapterId: string) => `/chapters/${encodeURIComponent(chapterId)}/comments`,
    chapterParagraphCounts: (chapterId: string) => `/chapters/${encodeURIComponent(chapterId)}/paragraph-counts`,
    paragraphComments: (chapterId: string, paragraphKey: string) =>
        `/chapters/${encodeURIComponent(chapterId)}/paragraphs/${encodeURIComponent(paragraphKey)}/comments`,
    comment: (commentId: string) => `/comments/${encodeURIComponent(commentId)}`,
    commentReplies: (commentId: string) => `/comments/${encodeURIComponent(commentId)}/replies`,
    commentPin: (commentId: string) => `/comments/${encodeURIComponent(commentId)}/pin`,
    commentHide: (commentId: string) => `/comments/${encodeURIComponent(commentId)}/hide`,
    adminWorks: () => "/admin/works",
    adminWorkRemove: (workId: string) => `/admin/works/${encodeURIComponent(workId)}/remove`,
    adminWorkRestore: (workId: string) => `/admin/works/${encodeURIComponent(workId)}/restore`,
    adminComments: () => "/admin/comments",
    adminCommentRemove: (commentId: string) => `/admin/comments/${encodeURIComponent(commentId)}/remove`,
    adminCommentRestore: (commentId: string) => `/admin/comments/${encodeURIComponent(commentId)}/restore`,
    adminAuditLogs: () => "/admin/audit-logs",
} as const;

/** 构造浏览器导航与 SEO 页面路径（挂在 `NOVELS_PAGE_PREFIX` = `/novels` 下）。 */
export const novelsPagePath = {
    work: (workId: string) => `${NOVELS_PAGE_PREFIX}/${encodeURIComponent(workId)}`,
    chapter: (workId: string, chapterId: string) =>
        `${NOVELS_PAGE_PREFIX}/${encodeURIComponent(workId)}/chapters/${encodeURIComponent(chapterId)}`,
} as const;

export type * from "./works";
export type * from "./chapters";
export type * from "./imports";
export type * from "./comments";
export type * from "./admin";
export type * from "./meta";
export type * from "./me";
