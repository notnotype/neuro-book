import {Type, type Static} from "typebox";

import {ANCHOR_STATES, COMMENT_TARGET_TYPES, NOVELS_LIMITS, PLACEHOLDER_REASONS} from "./constants";
import {IsoDateTime, LiteralUnion, NonEmptyId, NonNegativeInt, Nullable, PositiveInt, StrictObject} from "./schema";
import {AuthorSummary} from "./works";

export const CommentTargetTypeSchema = LiteralUnion(COMMENT_TARGET_TYPES);
export const AnchorStateSchema = LiteralUnion(ANCHOR_STATES);
export const PlaceholderReasonSchema = LiteralUnion(PLACEHOLDER_REASONS);

export const CommentReplyItem = StrictObject({
    id: NonEmptyId,
    parentId: NonEmptyId,
    replyToCommentId: Nullable(NonEmptyId),
    replyToAuthor: Nullable(AuthorSummary),
    author: AuthorSummary,
    body: Type.String(),
    createdAt: IsoDateTime,
});
export type CommentReplyItem = Static<typeof CommentReplyItem>;

export const CommentThreadItem = StrictObject({
    id: NonEmptyId,
    workId: NonEmptyId,
    chapterId: Nullable(NonEmptyId),
    targetType: CommentTargetTypeSchema,
    isPlaceholder: Type.Boolean(),
    placeholderReason: Nullable(PlaceholderReasonSchema),
    author: Nullable(AuthorSummary),
    body: Nullable(Type.String()),
    pinned: Type.Boolean(),
    anchorState: Nullable(AnchorStateSchema),
    currentParagraphKey: Nullable(NonEmptyId),
    originRevisionId: Nullable(NonEmptyId),
    originParagraphKey: Nullable(NonEmptyId),
    anchorQuote: Nullable(Type.String()),
    replyCount: NonNegativeInt,
    repliesPreview: Type.Array(CommentReplyItem),
    createdAt: IsoDateTime,
});
export type CommentThreadItem = Static<typeof CommentThreadItem>;

export const CommentListResponse = StrictObject({
    items: Type.Array(CommentThreadItem),
    total: NonNegativeInt,
    nextCursor: Nullable(Type.String()),
});
export type CommentListResponse = Static<typeof CommentListResponse>;

export const CommentRepliesResponse = StrictObject({
    items: Type.Array(CommentReplyItem),
    nextCursor: Nullable(Type.String()),
});
export type CommentRepliesResponse = Static<typeof CommentRepliesResponse>;

export const ParagraphCountsResponse = StrictObject({
    revisionId: NonEmptyId,
    counts: Type.Record(Type.String(), NonNegativeInt),
    detachedCount: NonNegativeInt,
});
export type ParagraphCountsResponse = Static<typeof ParagraphCountsResponse>;

export const CreateWorkOrChapterCommentRequest = StrictObject({
    body: Type.String({minLength: NOVELS_LIMITS.commentBodyMin}),
    parentId: Type.Optional(Nullable(NonEmptyId)),
    replyToCommentId: Type.Optional(Nullable(NonEmptyId)),
});
export type CreateWorkOrChapterCommentRequest = Static<typeof CreateWorkOrChapterCommentRequest>;

export const CreateParagraphCommentRequest = StrictObject({
    body: Type.String({minLength: NOVELS_LIMITS.commentBodyMin}),
    revisionId: Type.Optional(NonEmptyId),
    parentId: Type.Optional(Nullable(NonEmptyId)),
    replyToCommentId: Type.Optional(Nullable(NonEmptyId)),
});
export type CreateParagraphCommentRequest = Static<typeof CreateParagraphCommentRequest>;

export const CreatedCommentResponse = StrictObject({
    comment: Type.Union([CommentThreadItem, CommentReplyItem]),
});
export type CreatedCommentResponse = Static<typeof CreatedCommentResponse>;

export const HiddenCommentItem = StrictObject({
    id: NonEmptyId,
    workId: NonEmptyId,
    chapterId: Nullable(NonEmptyId),
    chapterTitle: Nullable(Type.String()),
    targetType: CommentTargetTypeSchema,
    parentId: Nullable(NonEmptyId),
    author: AuthorSummary,
    body: Type.String(),
    hiddenAt: IsoDateTime,
    createdAt: IsoDateTime,
});
export type HiddenCommentItem = Static<typeof HiddenCommentItem>;

export const HiddenCommentListResponse = StrictObject({
    items: Type.Array(HiddenCommentItem),
    total: NonNegativeInt,
    nextCursor: Nullable(Type.String()),
});
export type HiddenCommentListResponse = Static<typeof HiddenCommentListResponse>;
