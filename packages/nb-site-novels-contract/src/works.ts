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
