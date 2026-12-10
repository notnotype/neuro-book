/**
 * 读者与作者个人数据的合同（w00062 t04）：书架、我的评论、计数、作者笔名与公开主页。
 * 阅读位置与偏好的同步合同在文件后半，语义见 t04 `plan.md` 的“同步语义”。
 */
import {Type, type Static} from "typebox";

import {AI_DISCLOSURES, COMMENT_TARGET_TYPES, NOVELS_LIMITS, SERIAL_STATUSES} from "./constants";
import {ReadingResumeItem} from "./works";
import {IsoDateTime, LiteralUnion, NonEmptyId, NonNegativeInt, Nullable, PositiveInt, StrictObject} from "./schema";

/**
 * 作者资料的修改：只带要改的字段。`penName` 为 null 或空串表示清掉笔名、回到账号显示名；
 * 两个字段都按码点计长（`NOVELS_LIMITS.penNameMax`、`NOVELS_LIMITS.authorBioMax`），去首尾空白，纯文本。
 */
export const UpdateAuthorProfileRequest = StrictObject({
    penName: Type.Optional(Nullable(Type.String())),
    bio: Type.Optional(Type.String()),
});
export type UpdateAuthorProfileRequest = Static<typeof UpdateAuthorProfileRequest>;

export const AuthorProfileResponse = StrictObject({penName: Nullable(Type.String()), bio: Type.String()});
export type AuthorProfileResponse = Static<typeof AuthorProfileResponse>;

/**
 * 作者公开主页。作者至少有一部公开作品时才存在；没有或用户名不存在统一回 `not_found`，不暴露用户名是否存在。
 * `name` 是对外作者名（笔名，没设取账号显示名）。
 */
export const AuthorPageResponse = StrictObject({
    username: Type.String({minLength: 1}),
    name: Type.String(),
    bio: Type.String(),
    workCount: PositiveInt,
    wordCount: NonNegativeInt,
    lastUpdatedAt: Nullable(IsoDateTime),
});
export type AuthorPageResponse = Static<typeof AuthorPageResponse>;

/**
 * 书架里的一项。`readChapterIndex` 是读者在这部书上读到的已发布章序号（从 1 起），没有阅读位置时为 null；
 * 客户端用它和 `publishedChapterCount` 比较得出“有更新”。
 */
export const BookshelfItem = StrictObject({
    workId: NonEmptyId,
    title: Type.String(),
    authorName: Type.String(),
    authorUsername: Type.String({minLength: 1}),
    themeColor: Nullable(Type.String()),
    hasCover: Type.Boolean(),
    coverUrl: Nullable(Type.String()),
    serialStatus: LiteralUnion(SERIAL_STATUSES),
    aiDisclosure: LiteralUnion(AI_DISCLOSURES),
    publishedChapterCount: NonNegativeInt,
    lastChapterPublishedAt: Nullable(IsoDateTime),
    addedAt: IsoDateTime,
    readChapterIndex: Nullable(PositiveInt),
});
export type BookshelfItem = Static<typeof BookshelfItem>;

/** 按加入时间倒序；不可见的作品（非公开、已下架、已删）不出现但条目保留，也不计入 `total`。 */
export const BookshelfListResponse = StrictObject({
    items: Type.Array(BookshelfItem),
    total: NonNegativeInt,
    nextCursor: Nullable(Type.String()),
});
export type BookshelfListResponse = Static<typeof BookshelfListResponse>;

export const BookshelfStateResponse = StrictObject({inBookshelf: Type.Boolean()});
export type BookshelfStateResponse = Static<typeof BookshelfStateResponse>;

/**
 * 我的评论：自己发的、现在仍可见的评论（未被自己删除、未被隐藏或下架）与回复，所属作品要是公开的。按发表时间倒序。
 * `parentId` 非空表示这是一条回复。`anchorQuote` 是段落评论发表时存下的原文快照，其余为 null。
 */
export const MyCommentItem = StrictObject({
    id: NonEmptyId,
    parentId: Nullable(NonEmptyId),
    workId: NonEmptyId,
    workTitle: Type.String(),
    chapterId: Nullable(NonEmptyId),
    chapterTitle: Nullable(Type.String()),
    targetType: LiteralUnion(COMMENT_TARGET_TYPES),
    anchorQuote: Nullable(Type.String()),
    body: Type.String(),
    createdAt: IsoDateTime,
});
export type MyCommentItem = Static<typeof MyCommentItem>;

export const MyCommentListResponse = StrictObject({
    items: Type.Array(MyCommentItem),
    total: NonNegativeInt,
    nextCursor: Nullable(Type.String()),
});
export type MyCommentListResponse = Static<typeof MyCommentListResponse>;

/** 用户中心资料页的计数。`readingWorkCount` 与阅读历史的 `total` 同口径。 */
export const MeSummaryResponse = StrictObject({
    bookshelfCount: NonNegativeInt,
    readingWorkCount: NonNegativeInt,
    commentCount: NonNegativeInt,
    publicWorkCount: NonNegativeInt,
});
export type MeSummaryResponse = Static<typeof MeSummaryResponse>;

/**
 * 一本书的同步阅读位置。`updatedAt` 是客户端写入这条位置的毫秒时间戳，两端按它取新者；
 * 晚于服务端当前时间 5 分钟以上的按服务端当前时间记。
 * 只同步章与段落锚点：`scrollTop`、`pageIndex` 依赖设备版面，不进合同。
 */
export const SyncedReadingPosition = StrictObject({
    workId: NonEmptyId,
    chapterId: NonEmptyId,
    paragraphKey: Nullable(NonEmptyId),
    blockIndex: Nullable(Type.Integer({minimum: 0, maximum: NOVELS_LIMITS.syncedBlockIndexMax})),
    updatedAt: PositiveInt,
});
export type SyncedReadingPosition = Static<typeof SyncedReadingPosition>;

export const PushReadingPositionsRequest = StrictObject({
    items: Type.Array(SyncedReadingPosition, {maxItems: NOVELS_LIMITS.readingPushItemsMax}),
});
export type PushReadingPositionsRequest = Static<typeof PushReadingPositionsRequest>;

/**
 * 逐条结果：`applied` 服务端已采用；`stale` 服务端已有更新的记录或更晚的删除标记，客户端下次同步时会拉到；
 * `skipped` 作品或章不存在、不是公开的已发布章，服务端不存，客户端不重试。
 */
export const PushReadingOutcomeSchema = LiteralUnion(["applied", "stale", "skipped"] as const);
export const PushReadingPositionsResponse = StrictObject({
    results: Type.Array(StrictObject({workId: NonEmptyId, outcome: PushReadingOutcomeSchema})),
});
export type PushReadingPositionsResponse = Static<typeof PushReadingPositionsResponse>;

/**
 * 阅读偏好整份文档。键与值的集合由 `nb-reader` 的 `ReaderPrefs` 定义并会随版本增加（例如字体多一档），
 * 服务端只校验形状与大小、不校验枚举，客户端读回时逐字段回退缺省值。
 * 键的模式是 `patternProperties`，Schema 本身拦不住不匹配的键；服务端在 Schema 校验之后另核一遍键名。
 */
export const ReaderPrefsDoc = Type.Record(
    Type.String({pattern: "^[A-Za-z][A-Za-z0-9]{0,31}$"}),
    Type.Union([Type.String({maxLength: 32}), Type.Number(), Type.Boolean()]),
    {maxProperties: NOVELS_LIMITS.readerPrefsMaxKeys},
);
export type ReaderPrefsDoc = Static<typeof ReaderPrefsDoc>;

export const SyncedReaderPrefs = StrictObject({prefs: ReaderPrefsDoc, updatedAt: PositiveInt});
export type SyncedReaderPrefs = Static<typeof SyncedReaderPrefs>;

export const PushReaderPrefsRequest = SyncedReaderPrefs;
export type PushReaderPrefsRequest = Static<typeof PushReaderPrefsRequest>;

/** `applied` 服务端已采用；`stale` 服务端那份更新，客户端下次同步时拉到。 */
export const PushReaderPrefsResponse = StrictObject({outcome: LiteralUnion(["applied", "stale"] as const)});
export type PushReaderPrefsResponse = Static<typeof PushReaderPrefsResponse>;

/** 软删标记：另一台设备据此删掉本机比它旧的记录。服务端只保留 `readingRemovalRetentionDays` 天。 */
export const ReadingRemoval = StrictObject({workId: NonEmptyId, removedAt: PositiveInt});
export type ReadingRemoval = Static<typeof ReadingRemoval>;

/**
 * 同步拉取：全部有效记录（至多 `readingPositionsMax` 条）、保留期内的删除标记、偏好（没存过为 null）。
 * 不过滤不可见的作品：这是同步用的原始数据，水合与可见性过滤在历史页接口里做。
 */
export const ReadingSyncResponse = StrictObject({
    serverTime: PositiveInt,
    positions: Type.Array(SyncedReadingPosition),
    removals: Type.Array(ReadingRemoval),
    prefs: Nullable(SyncedReaderPrefs),
});
export type ReadingSyncResponse = Static<typeof ReadingSyncResponse>;

/** 历史页的一项：同批量续读的项，加最近阅读时间与段落锚点。 */
export const ReadingHistoryItem = StrictObject({
    ...ReadingResumeItem.properties,
    paragraphKey: Nullable(NonEmptyId),
    updatedAt: PositiveInt,
});
export type ReadingHistoryItem = Static<typeof ReadingHistoryItem>;

/** 按最近阅读时间倒序；不可见的作品与章不出现也不计入 `total`，记录保留。 */
export const ReadingHistoryResponse = StrictObject({
    items: Type.Array(ReadingHistoryItem),
    total: NonNegativeInt,
    nextCursor: Nullable(Type.String()),
});
export type ReadingHistoryResponse = Static<typeof ReadingHistoryResponse>;
