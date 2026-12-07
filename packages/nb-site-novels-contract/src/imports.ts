import {Type, type Static} from "typebox";

import {IMPORT_INITIAL_STATUSES, IMPORT_WARNINGS, NOVELS_LIMITS} from "./constants";
import {IsoDateTime, LiteralUnion, NonEmptyId, NonNegativeInt, Nullable, PositiveInt, StrictObject} from "./schema";

export const ImportInitialStatusSchema = LiteralUnion(IMPORT_INITIAL_STATUSES);
export const ImportWarningSchema = LiteralUnion(IMPORT_WARNINGS);

export const ImportPreviewItem = StrictObject({
    id: NonEmptyId,
    seq: PositiveInt,
    title: Type.String(),
    sourceName: Type.String(),
    sourceRange: Type.String(),
    isPreface: Type.Boolean(),
    wordCount: NonNegativeInt,
    excerpt: Type.String(),
    warnings: Type.Array(ImportWarningSchema),
});
export type ImportPreviewItem = Static<typeof ImportPreviewItem>;

export const ImportPreviewResponse = StrictObject({
    importId: NonEmptyId,
    workId: NonEmptyId,
    mode: Type.Union([Type.Literal("single"), Type.Literal("multi")]),
    encodingDetected: Type.String(),
    encodingWarning: Type.Boolean(),
    totalBytes: NonNegativeInt,
    expiresAt: IsoDateTime,
    items: Type.Array(ImportPreviewItem),
});
export type ImportPreviewResponse = Static<typeof ImportPreviewResponse>;

export const ImportItemContentResponse = StrictObject({
    id: NonEmptyId,
    seq: PositiveInt,
    title: Type.String(),
    sourceName: Type.String(),
    sourceRange: Type.String(),
    isPreface: Type.Boolean(),
    wordCount: NonNegativeInt,
    warnings: Type.Array(ImportWarningSchema),
    contentMd: Type.String(),
});
export type ImportItemContentResponse = Static<typeof ImportItemContentResponse>;

export const ImportCommitItemInput = StrictObject({
    itemId: NonEmptyId,
    title: Type.Optional(Type.String({minLength: NOVELS_LIMITS.chapterTitleMin})),
    exclude: Type.Optional(Type.Boolean()),
    mergeWithPrevious: Type.Optional(Type.Boolean()),
});
export type ImportCommitItemInput = Static<typeof ImportCommitItemInput>;

export const ImportCommitRequest = StrictObject({
    expectedTocVersion: PositiveInt,
    volumeId: Type.Optional(Nullable(NonEmptyId)),
    initialStatus: ImportInitialStatusSchema,
    idempotencyKey: Type.Optional(Type.String({minLength: 1, maxLength: NOVELS_LIMITS.idempotencyKeyMax})),
    items: Type.Optional(Type.Array(ImportCommitItemInput, {maxItems: NOVELS_LIMITS.importMaxChapters})),
});
export type ImportCommitRequest = Static<typeof ImportCommitRequest>;

export const ImportCommitResponse = StrictObject({
    importId: NonEmptyId,
    workId: NonEmptyId,
    tocVersion: PositiveInt,
    initialStatus: ImportInitialStatusSchema,
    createdChapterIds: Type.Array(NonEmptyId),
});
export type ImportCommitResponse = Static<typeof ImportCommitResponse>;
