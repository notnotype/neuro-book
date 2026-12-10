/**
 * 读者与作者个人数据的合同（w00062 t04）：书架、我的评论、计数、作者笔名与公开主页。
 * 阅读位置与偏好的同步合同在后一片加入，见 t04 `plan.md`。
 */
import {Type, type Static} from "typebox";

import {AI_DISCLOSURES, COMMENT_TARGET_TYPES, SERIAL_STATUSES} from "./constants";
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

/** 用户中心资料页的计数。`readingWorkCount` 在阅读位置同步上线前恒为 0。 */
export const MeSummaryResponse = StrictObject({
    bookshelfCount: NonNegativeInt,
    readingWorkCount: NonNegativeInt,
    commentCount: NonNegativeInt,
    publicWorkCount: NonNegativeInt,
});
export type MeSummaryResponse = Static<typeof MeSummaryResponse>;
