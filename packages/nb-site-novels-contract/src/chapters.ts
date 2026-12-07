import {Type, type Static} from "typebox";

import {CHAPTER_KINDS, CHAPTER_STATUSES, MIGRATION_MODES, NOVELS_LIMITS, REVISION_SOURCE_KINDS} from "./constants";
import {IsoDateTime, LiteralUnion, NonEmptyId, NonNegativeInt, Nullable, PositiveInt, StrictObject} from "./schema";

export const ChapterKindSchema = LiteralUnion(CHAPTER_KINDS);
export const ChapterStatusSchema = LiteralUnion(CHAPTER_STATUSES);
export const RevisionSourceKindSchema = LiteralUnion(REVISION_SOURCE_KINDS);
export const MigrationModeSchema = LiteralUnion(MIGRATION_MODES);

export const VolumeItem = StrictObject({
    id: NonEmptyId,
    workId: NonEmptyId,
    title: Type.String(),
    sortOrder: NonNegativeInt,
    createdAt: IsoDateTime,
    updatedAt: IsoDateTime,
});
export type VolumeItem = Static<typeof VolumeItem>;

export const CreateVolumeRequest = StrictObject({
    title: Type.String({minLength: NOVELS_LIMITS.volumeTitleMin}),
    expectedTocVersion: PositiveInt,
});
export type CreateVolumeRequest = Static<typeof CreateVolumeRequest>;

export const UpdateVolumeRequest = StrictObject({
    title: Type.String({minLength: NOVELS_LIMITS.volumeTitleMin}),
});
export type UpdateVolumeRequest = Static<typeof UpdateVolumeRequest>;

export const DeleteVolumeRequest = StrictObject({
    expectedTocVersion: PositiveInt,
});
export type DeleteVolumeRequest = Static<typeof DeleteVolumeRequest>;

export const ReorderVolumesRequest = StrictObject({
    expectedTocVersion: PositiveInt,
    volumeIds: Type.Array(NonEmptyId),
});
export type ReorderVolumesRequest = Static<typeof ReorderVolumesRequest>;

export const ReorderChaptersGroup = StrictObject({
    volumeId: Nullable(NonEmptyId),
    chapterIds: Type.Array(NonEmptyId),
});
export type ReorderChaptersGroup = Static<typeof ReorderChaptersGroup>;

export const ReorderChaptersRequest = StrictObject({
    expectedTocVersion: PositiveInt,
    groups: Type.Array(ReorderChaptersGroup),
});
export type ReorderChaptersRequest = Static<typeof ReorderChaptersRequest>;

export const MoveChapterRequest = StrictObject({
    expectedTocVersion: PositiveInt,
    volumeId: Nullable(NonEmptyId),
    index: NonNegativeInt,
});
export type MoveChapterRequest = Static<typeof MoveChapterRequest>;

export const TocChapterItem = StrictObject({
    id: NonEmptyId,
    volumeId: Nullable(NonEmptyId),
    title: Type.String(),
    kind: ChapterKindSchema,
    sortOrder: NonNegativeInt,
    status: ChapterStatusSchema,
    wordCount: NonNegativeInt,
    publishedAt: Nullable(IsoDateTime),
    publishedRevisionId: Nullable(NonEmptyId),
    latestRevisionId: Nullable(NonEmptyId),
    draftVersion: Type.Optional(PositiveInt),
});
export type TocChapterItem = Static<typeof TocChapterItem>;

export const TocResponse = StrictObject({
    workId: NonEmptyId,
    tocVersion: PositiveInt,
    volumes: Type.Array(VolumeItem),
    chapters: Type.Array(TocChapterItem),
});
export type TocResponse = Static<typeof TocResponse>;

export const TocMutationResponse = StrictObject({
    tocVersion: PositiveInt,
});
export type TocMutationResponse = Static<typeof TocMutationResponse>;

export const VolumeMutationResponse = StrictObject({
    volume: VolumeItem,
    tocVersion: PositiveInt,
});
export type VolumeMutationResponse = Static<typeof VolumeMutationResponse>;

export const CreateChapterRequest = StrictObject({
    volumeId: Type.Optional(Nullable(NonEmptyId)),
    title: Type.String({minLength: NOVELS_LIMITS.chapterTitleMin}),
    kind: Type.Optional(ChapterKindSchema),
    contentMd: Type.Optional(Type.String()),
    authorNote: Type.Optional(Type.String()),
});
export type CreateChapterRequest = Static<typeof CreateChapterRequest>;

export const ChapterDraftResponse = StrictObject({
    chapterId: NonEmptyId,
    workId: NonEmptyId,
    volumeId: Nullable(NonEmptyId),
    status: ChapterStatusSchema,
    title: Type.String(),
    kind: ChapterKindSchema,
    contentMd: Type.String(),
    authorNote: Type.String(),
    draftVersion: PositiveInt,
    publishedRevisionId: Nullable(NonEmptyId),
    latestRevisionId: Nullable(NonEmptyId),
    updatedAt: IsoDateTime,
});
export type ChapterDraftResponse = Static<typeof ChapterDraftResponse>;

export const SaveChapterDraftRequest = StrictObject({
    expectedDraftVersion: PositiveInt,
    title: Type.String({minLength: NOVELS_LIMITS.chapterTitleMin}),
    kind: Type.Optional(ChapterKindSchema),
    contentMd: Type.String(),
    authorNote: Type.Optional(Type.String()),
});
export type SaveChapterDraftRequest = Static<typeof SaveChapterDraftRequest>;

export const PublishChapterRequest = StrictObject({
    expectedDraftVersion: PositiveInt,
    changeNote: Type.Optional(Type.String()),
    migrationMode: Type.Optional(MigrationModeSchema),
    idempotencyKey: Type.Optional(Type.String({minLength: 1, maxLength: NOVELS_LIMITS.idempotencyKeyMax})),
});
export type PublishChapterRequest = Static<typeof PublishChapterRequest>;

export const RenderedBlock = StrictObject({
    blockIndex: NonNegativeInt,
    paragraphKey: Nullable(NonEmptyId),
    commentable: Type.Boolean(),
    blockType: Type.String(),
    renderedHtml: Type.String(),
});
export type RenderedBlock = Static<typeof RenderedBlock>;

export const PublicChapterResponse = StrictObject({
    id: NonEmptyId,
    workId: NonEmptyId,
    volumeId: Nullable(NonEmptyId),
    title: Type.String(),
    kind: ChapterKindSchema,
    revisionId: NonEmptyId,
    versionNo: PositiveInt,
    wordCount: NonNegativeInt,
    authorNote: Type.String(),
    publishedAt: IsoDateTime,
    updatedAt: IsoDateTime,
    prevChapterId: Nullable(NonEmptyId),
    nextChapterId: Nullable(NonEmptyId),
    blocks: Type.Array(RenderedBlock),
});
export type PublicChapterResponse = Static<typeof PublicChapterResponse>;

export const PublishChapterResponse = StrictObject({
    chapterId: NonEmptyId,
    revisionId: NonEmptyId,
    versionNo: PositiveInt,
    wordCount: NonNegativeInt,
    draftVersion: PositiveInt,
    publishedAt: IsoDateTime,
    detachedCount: NonNegativeInt,
    reattachedCount: NonNegativeInt,
});
export type PublishChapterResponse = Static<typeof PublishChapterResponse>;

export const UnpublishChapterResponse = StrictObject({
    chapterId: NonEmptyId,
    workId: NonEmptyId,
    status: ChapterStatusSchema,
    publishedRevisionId: Nullable(NonEmptyId),
    latestRevisionId: Nullable(NonEmptyId),
    draftVersion: PositiveInt,
    updatedAt: IsoDateTime,
});
export type UnpublishChapterResponse = Static<typeof UnpublishChapterResponse>;

export const RevisionSummary = StrictObject({
    id: NonEmptyId,
    chapterId: NonEmptyId,
    versionNo: PositiveInt,
    sourceKind: RevisionSourceKindSchema,
    rollbackFromRevisionId: Nullable(NonEmptyId),
    title: Type.String(),
    kind: ChapterKindSchema,
    changeNote: Type.String(),
    wordCount: NonNegativeInt,
    sanitizerVersion: PositiveInt,
    createdAt: IsoDateTime,
});
export type RevisionSummary = Static<typeof RevisionSummary>;

export const RevisionDetail = StrictObject({
    id: NonEmptyId,
    chapterId: NonEmptyId,
    versionNo: PositiveInt,
    sourceKind: RevisionSourceKindSchema,
    rollbackFromRevisionId: Nullable(NonEmptyId),
    title: Type.String(),
    kind: ChapterKindSchema,
    contentMd: Type.String(),
    authorNote: Type.String(),
    changeNote: Type.String(),
    wordCount: NonNegativeInt,
    sanitizerVersion: PositiveInt,
    createdAt: IsoDateTime,
    blocks: Type.Array(RenderedBlock),
});
export type RevisionDetail = Static<typeof RevisionDetail>;

export const RevisionListResponse = StrictObject({
    items: Type.Array(RevisionSummary),
});
export type RevisionListResponse = Static<typeof RevisionListResponse>;

export const RollbackRevisionRequest = StrictObject({
    expectedDraftVersion: PositiveInt,
    changeNote: Type.Optional(Type.String()),
});
export type RollbackRevisionRequest = Static<typeof RollbackRevisionRequest>;
