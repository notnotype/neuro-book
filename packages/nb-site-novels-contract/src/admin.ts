import {Type, type Static} from "typebox";

import {ADMIN_AUDIT_ACTIONS, NOVELS_LIMITS} from "./constants";
import {IsoDateTime, LiteralUnion, NonEmptyId, NonNegativeInt, Nullable, PositiveInt, StrictObject} from "./schema";
import {CommentTargetTypeSchema} from "./comments";
import {AuthorSummary, AuthorVisibilitySchema, WorkSummary} from "./works";
export const AdminAuditActionSchema = LiteralUnion(ADMIN_AUDIT_ACTIONS);

export const AdminRemoveWorkRequest = StrictObject({
    reason: Type.Optional(Type.String({maxLength: NOVELS_LIMITS.reasonMax})),
});
export type AdminRemoveWorkRequest = Static<typeof AdminRemoveWorkRequest>;

export const AdminRestoreWorkRequest = StrictObject({
    visibility: Type.Optional(AuthorVisibilitySchema),
});
export type AdminRestoreWorkRequest = Static<typeof AdminRestoreWorkRequest>;

export const AdminRemoveCommentRequest = StrictObject({
    reason: Type.Optional(Type.String({maxLength: NOVELS_LIMITS.reasonMax})),
});
export type AdminRemoveCommentRequest = Static<typeof AdminRemoveCommentRequest>;

export const AdminWorkItem = StrictObject({
    work: WorkSummary,
    preRemoveVisibility: Nullable(AuthorVisibilitySchema),
    removeReason: Nullable(Type.String()),
    removedAt: Nullable(IsoDateTime),
    removedBy: Nullable(PositiveInt),
});
export type AdminWorkItem = Static<typeof AdminWorkItem>;

export const AdminWorkListResponse = StrictObject({
    items: Type.Array(AdminWorkItem),
    nextCursor: Nullable(Type.String()),
});
export type AdminWorkListResponse = Static<typeof AdminWorkListResponse>;

export const AdminCommentItem = StrictObject({
    id: NonEmptyId,
    workId: NonEmptyId,
    workTitle: Nullable(Type.String()),
    chapterId: Nullable(NonEmptyId),
    targetType: CommentTargetTypeSchema,
    parentId: Nullable(NonEmptyId),
    author: Nullable(AuthorSummary),
    body: Nullable(Type.String()),
    authorDeleted: Type.Boolean(),
    workAuthorHidden: Type.Boolean(),
    adminRemoved: Type.Boolean(),
    adminRemoveReason: Nullable(Type.String()),
    adminRemovedAt: Nullable(IsoDateTime),
    adminRemovedBy: Nullable(PositiveInt),
    createdAt: IsoDateTime,
});
export type AdminCommentItem = Static<typeof AdminCommentItem>;

export const AdminCommentListResponse = StrictObject({
    items: Type.Array(AdminCommentItem),
    total: NonNegativeInt,
    nextCursor: Nullable(Type.String()),
});
export type AdminCommentListResponse = Static<typeof AdminCommentListResponse>;

export const AdminAuditLogItem = StrictObject({
    id: PositiveInt,
    actorUserId: PositiveInt,
    action: AdminAuditActionSchema,
    targetType: Type.Union([Type.Literal("work"), Type.Literal("comment")]),
    targetId: NonEmptyId,
    params: Type.Record(Type.String(), Type.Unknown()),
    createdAt: IsoDateTime,
});
export type AdminAuditLogItem = Static<typeof AdminAuditLogItem>;

export const AdminAuditLogListResponse = StrictObject({
    items: Type.Array(AdminAuditLogItem),
    nextCursor: Nullable(Type.String()),
});
export type AdminAuditLogListResponse = Static<typeof AdminAuditLogListResponse>;
