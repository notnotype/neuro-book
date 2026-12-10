import {Type, type Static} from "typebox";

import {
    AI_DISCLOSURES,
    AUTHOR_VISIBILITIES,
    NOVELS_ERROR_CODES,
    NOVELS_LIMITS,
    SERIAL_STATUSES,
    WORK_VISIBILITIES,
} from "./constants";
import {IsoDateTime, LiteralUnion, NonEmptyId, NonNegativeInt, Nullable, PositiveInt, StrictObject} from "./schema";

export const AiDisclosureSchema = LiteralUnion(AI_DISCLOSURES);
export const SerialStatusSchema = LiteralUnion(SERIAL_STATUSES);
export const AuthorVisibilitySchema = LiteralUnion(AUTHOR_VISIBILITIES);
export const WorkVisibilitySchema = LiteralUnion(WORK_VISIBILITIES);
export const NovelsErrorCodeSchema = LiteralUnion(NOVELS_ERROR_CODES);

export const NovelsErrorBody = StrictObject({
    error: NovelsErrorCodeSchema,
    message: Type.String(),
    details: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});
export type NovelsErrorBody = Static<typeof NovelsErrorBody>;

/**
 * `displayName` 是对外显示的作者名：作者设了笔名取笔名，否则取账号显示名（w00062 t04）。
 * 评论署名不走这个取值，仍是账号显示名。
 */
export const AuthorSummary = StrictObject({
    id: PositiveInt,
    username: Type.String({minLength: 1}),
    displayName: Type.String(),
});
export type AuthorSummary = Static<typeof AuthorSummary>;

export const MeResponse = StrictObject({
    user: StrictObject({
        id: PositiveInt,
        username: Type.String({minLength: 1}),
        displayName: Type.String(),
        role: Type.Union([Type.Literal("user"), Type.Literal("admin")]),
    }),
    /** 作者笔名与简介，设置页据此预填；没设过时 `penName` 为 null、`bio` 为空串。 */
    author: StrictObject({penName: Nullable(Type.String()), bio: Type.String()}),
});
export type MeResponse = Static<typeof MeResponse>;

export const WorkSummary = StrictObject({
    id: NonEmptyId,
    title: Type.String(),
    subtitle: Type.String(),
    synopsis: Type.String(),
    themeColor: Nullable(Type.String()),
    aiDisclosure: AiDisclosureSchema,
    serialStatus: SerialStatusSchema,
    visibility: WorkVisibilitySchema,
    commentsEnabled: Type.Boolean(),
    tags: Type.Array(Type.String()),
    hasCover: Type.Boolean(),
    coverUrl: Nullable(Type.String()),
    wordCount: NonNegativeInt,
    publishedChapterCount: NonNegativeInt,
    lastChapterPublishedAt: Nullable(IsoDateTime),
    tocVersion: PositiveInt,
    author: AuthorSummary,
    createdAt: IsoDateTime,
    updatedAt: IsoDateTime,
});
export type WorkSummary = Static<typeof WorkSummary>;

export const WorkDetail = StrictObject({
    id: NonEmptyId,
    title: Type.String(),
    subtitle: Type.String(),
    synopsis: Type.String(),
    themeColor: Nullable(Type.String()),
    aiDisclosure: AiDisclosureSchema,
    serialStatus: SerialStatusSchema,
    visibility: WorkVisibilitySchema,
    removeReason: Type.Optional(Nullable(Type.String())),
    commentsEnabled: Type.Boolean(),
    tags: Type.Array(Type.String()),
    hasCover: Type.Boolean(),
    coverUrl: Nullable(Type.String()),
    wordCount: NonNegativeInt,
    publishedChapterCount: NonNegativeInt,
    lastChapterPublishedAt: Nullable(IsoDateTime),
    tocVersion: PositiveInt,
    author: AuthorSummary,
    unlistedSharePath: Type.Optional(Nullable(Type.String())),
    createdAt: IsoDateTime,
    updatedAt: IsoDateTime,
});
export type WorkDetail = Static<typeof WorkDetail>;

export const WorkListResponse = StrictObject({
    items: Type.Array(WorkSummary),
    total: NonNegativeInt,
    nextCursor: Nullable(Type.String()),
});
export type WorkListResponse = Static<typeof WorkListResponse>;

/**
 * 首页“继续阅读”条的批量水合：浏览器只在本地存了 `{workId, chapterId}`，书名、作者与章名由这个接口一次取回。
 * 请求里的项由客户端按最近阅读时间排好，服务端不重排；不可见的作品（非公开、已下架、已删）与找不到的章直接不出现在结果里，
 * 不报错；客户端不显示这些项，也不删本地记录（可能只是暂时下架）。
 */
export const ReadingResumeRequest = StrictObject({
    items: Type.Array(StrictObject({workId: NonEmptyId, chapterId: NonEmptyId}), {
        maxItems: NOVELS_LIMITS.resumeItemsMax,
    }),
});
export type ReadingResumeRequest = Static<typeof ReadingResumeRequest>;

export const ReadingResumeItem = StrictObject({
    workId: NonEmptyId,
    title: Type.String(),
    authorName: Type.String(),
    themeColor: Nullable(Type.String()),
    hasCover: Type.Boolean(),
    coverUrl: Nullable(Type.String()),
    chapterId: NonEmptyId,
    chapterTitle: Type.String(),
    /** 已发布章在阅读顺序里的序号，从 1 起；章标题自带“第N章”时客户端以标题为准（`parseChapterOrdinal`）。 */
    chapterIndex: PositiveInt,
    publishedChapterCount: NonNegativeInt,
});
export type ReadingResumeItem = Static<typeof ReadingResumeItem>;

export const ReadingResumeResponse = StrictObject({items: Type.Array(ReadingResumeItem)});
export type ReadingResumeResponse = Static<typeof ReadingResumeResponse>;

export const CreateWorkRequest = StrictObject({
    title: Type.String({minLength: NOVELS_LIMITS.workTitleMin}),
    subtitle: Type.Optional(Type.String()),
    synopsis: Type.Optional(Type.String()),
    themeColor: Type.Optional(Nullable(Type.String())),
    aiDisclosure: AiDisclosureSchema,
    serialStatus: Type.Optional(SerialStatusSchema),
    visibility: Type.Optional(AuthorVisibilitySchema),
    commentsEnabled: Type.Optional(Type.Boolean()),
    tags: Type.Optional(Type.Array(Type.String(), {maxItems: NOVELS_LIMITS.workTagsMax})),
});
export type CreateWorkRequest = Static<typeof CreateWorkRequest>;

export const UpdateWorkRequest = StrictObject({
    title: Type.Optional(Type.String({minLength: NOVELS_LIMITS.workTitleMin})),
    subtitle: Type.Optional(Type.String()),
    synopsis: Type.Optional(Type.String()),
    themeColor: Type.Optional(Nullable(Type.String())),
    aiDisclosure: Type.Optional(AiDisclosureSchema),
    serialStatus: Type.Optional(SerialStatusSchema),
    visibility: Type.Optional(AuthorVisibilitySchema),
    commentsEnabled: Type.Optional(Type.Boolean()),
    tags: Type.Optional(Type.Array(Type.String(), {maxItems: NOVELS_LIMITS.workTagsMax})),
});
export type UpdateWorkRequest = Static<typeof UpdateWorkRequest>;

export const UnlistedTokenRotateResponse = StrictObject({
    unlistedTokenVersion: PositiveInt,
    unlistedSharePath: Type.String(),
});
export type UnlistedTokenRotateResponse = Static<typeof UnlistedTokenRotateResponse>;

export const CoverUploadResponse = StrictObject({
    hasCover: Type.Literal(true),
    coverUrl: Type.String(),
    mime: Type.String(),
    width: PositiveInt,
    height: PositiveInt,
});
export type CoverUploadResponse = Static<typeof CoverUploadResponse>;
