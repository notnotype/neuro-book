/**
 * `@notnotype/nb-radar/contracts` 核心领域模型、整榜版本切片（`BoardSlice`）、五部位观测可见性、
 * `nb-stylelab-corpus-v1` 四表导出 Schema、确定性统计 v2 与 Phase 2 看板 RPC 协议模型。
 *
 * 严格遵循：
 * - `radar.data-layer`：整榜版本切片原子发布、零平台专属硬编码列、曾用名追踪、分项存储计量与两阶段清理预演；
 * - `radar.corpus`：零冗余偏移段落索引、五部位独立可见性、三层内容权限、双桶热评与 `nb-stylelab-corpus-v1` 全量段落导出；
 * - `radar.analytics`：双轨 `newBookRatio`、换样增长分离、周期清零跨期保护、二元组合词溢价与同龄章节互动；
 * - `radar.dashboard-ui`：四大 `< 1 MiB` 有界只读查询、盯盘池、黄金三章对照与零竞品污染立项交接。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {
    BoardKindSchema,
    ExtraMetricsSchema,
    MetricDescriptorSchema,
    RadarBoardDescriptorSchema,
    StoredLiteralSnapshotSchema,
} from "./descriptors";
import type {ExtraMetricsMap} from "./descriptors";
import {GenesisMappingResultSchema} from "./genesis-mapping";
import {
    AcquisitionModeSchema,
    GenderChannelSchema,
    ItemStatusSchema,
    NullableInteger,
    NullableNumber,
    NullableString,
    PlatformCapabilitiesSchema,
    PlatformIdSchema,
    ReasonCodeSchema,
    SerialStatusSchema,
} from "./primitives";
import type {PlatformId, ReasonCode} from "./primitives";

export const AuthorWorkCountBasisSchema = Type.Union([
    Type.Literal("platform-reported"),
    Type.Literal("local-observed"),
]);
export type AuthorWorkCountBasis = Static<typeof AuthorWorkCountBasisSchema>;

export const CanonicalLinkBasisSchema = Type.Union([
    Type.Literal("self"),
    Type.Literal("manual-confirmed"),
    Type.Literal("rule-candidate"),
]);
export type CanonicalLinkBasis = Static<typeof CanonicalLinkBasisSchema>;

export const ManualClaimStatusSchema = Type.Union([
    Type.Literal("official"),
    Type.Literal("pending-claim"),
    Type.Literal("claimed"),
]);
export type ManualClaimStatus = Static<typeof ManualClaimStatusSchema>;

export const FormerTitleRecordSchema = Type.Object({
    title: Type.String({minLength: 1, maxLength: 200}),
    observedAt: Type.String(),
}, {additionalProperties: false});
export type FormerTitleRecord = Static<typeof FormerTitleRecordSchema>;

/** 标准化作品档案（radar.data-layer 输入与前置条件 3、输出 3）：零平台专属硬编码指标列。 */
export const NormalizedWorkSchema = Type.Object({
    workUid: Type.String({minLength: 3, maxLength: 164}),
    platform: PlatformIdSchema,
    platformWorkId: Type.String({minLength: 1, maxLength: 128}),
    canonicalWorkId: Type.String({minLength: 3, maxLength: 164}),
    canonicalLinkBasis: Type.Optional(CanonicalLinkBasisSchema),
    title: Type.String({minLength: 1, maxLength: 200}),
    formerTitles: Type.Optional(Type.Array(FormerTitleRecordSchema, {maxItems: 20})),
    authorRaw: Type.String({maxLength: 120}),
    authorNorm: Type.String({maxLength: 120}),
    platformAuthorId: Type.Optional(NullableString),
    authorTier: Type.Optional(NullableString),
    authorWorkCount: Type.Optional(NullableInteger),
    authorWorkCountBasis: Type.Optional(Type.Union([AuthorWorkCountBasisSchema, Type.Null()])),
    genderChannel: GenderChannelSchema,
    mainCategory: Type.String({maxLength: 80}),
    subCategory: Type.String({maxLength: 80}),
    tags: Type.Array(Type.String({minLength: 1, maxLength: 64})),
    honorBadges: Type.Optional(Type.Array(Type.String({minLength: 1, maxLength: 64}), {maxItems: 16})),
    stylelabDomain: NullableString,
    serialStatus: SerialStatusSchema,
    wordCount: NullableInteger,
    chapterCount: NullableInteger,
    vipStartChapter: Type.Optional(NullableInteger),
    firstPublishedAt: Type.Optional(NullableInteger),
    introText: Type.String({maxLength: 2000}),
    coverUrl: NullableString,
    sourceUrl: NullableString,
    latestChapterTitle: NullableString,
    latestUpdatedAt: NullableString,
    isNonfictionFlag: Type.Optional(Type.Boolean()),
    primaryMetricKey: Type.Optional(NullableString),
    primaryMetricValue: Type.Optional(NullableNumber),
    extraMetrics: ExtraMetricsSchema,
    isTemporaryManual: Type.Optional(Type.Boolean()),
    claimStatus: Type.Optional(ManualClaimStatusSchema),
    isStarred: Type.Optional(Type.Boolean()),
    watchNote: Type.Optional(NullableString),
    watchBaselineSliceId: Type.Optional(NullableString),
}, {additionalProperties: false});
export type NormalizedWork = Static<typeof NormalizedWorkSchema>;

/** 整榜版本切片状态与覆盖种类（radar.data-layer 术语与参与者、输出 7、14）。 */
export const BoardSliceStatusSchema = Type.Union([
    Type.Literal("active"),
    Type.Literal("superseded"),
    Type.Literal("excerpt_only"),
]);
export type BoardSliceStatus = Static<typeof BoardSliceStatusSchema>;

export const BoardCoverageKindSchema = Type.Union([
    Type.Literal("full_board"),
    Type.Literal("manual_excerpt"),
]);
export type BoardCoverageKind = Static<typeof BoardCoverageKindSchema>;

export const BoardSliceSchema = Type.Object({
    sliceId: Type.String({minLength: 4, maxLength: 128}),
    runId: Type.String({minLength: 1, maxLength: 128}),
    platform: PlatformIdSchema,
    ownerPluginId: Type.String({minLength: 1, maxLength: 128}),
    ownerGeneration: Type.Integer({minimum: 1}),
    boardId: Type.String({minLength: 3, maxLength: 96}),
    subGenreKey: Type.String({minLength: 1, maxLength: 80}),
    genderChannel: GenderChannelSchema,
    sourcePeriodKey: Type.String({minLength: 1, maxLength: 64}),
    snapshotDate: Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"}),
    timezone: Type.String({minLength: 1, maxLength: 64}),
    descriptorVersion: Type.Integer({minimum: 1}),
    plannedDepth: NullableInteger,
    coveredDepth: Type.Integer({minimum: 0}),
    itemCount: Type.Integer({minimum: 0}),
    fieldCompleteness: Type.Number({minimum: 0, maximum: 1}),
    modeUsed: AcquisitionModeSchema,
    degradedFrom: Type.Union([Type.Literal("direct"), Type.Null()]),
    qualityStatus: Type.Union([Type.Literal("ok"), Type.Literal("partial")]),
    coverageKind: BoardCoverageKindSchema,
    status: BoardSliceStatusSchema,
    warnings: Type.Array(Type.String()),
    observedAt: Type.String(),
    publishedAt: Type.String(),
}, {additionalProperties: false});
export type BoardSlice = Static<typeof BoardSliceSchema>;

export const NormalizedRankEntrySchema = Type.Object({
    sliceId: Type.Optional(Type.String()),
    work: NormalizedWorkSchema,
    boardId: Type.String({minLength: 3, maxLength: 96}),
    subGenreKey: Type.String({maxLength: 80}),
    rankPos: Type.Integer({minimum: 1}),
    primaryMetricKey: NullableString,
    primaryMetricValue: NullableNumber,
    metricRawText: NullableString,
    extraMetrics: ExtraMetricsSchema,
    observedAt: Type.Optional(Type.String()),
    sourcePeriodKey: Type.Optional(Type.String()),
    coveredDepth: Type.Optional(Type.Integer({minimum: 0})),
}, {additionalProperties: false});
export type NormalizedRankEntry = Static<typeof NormalizedRankEntrySchema>;

export interface FetchedBoardPayload {
    readonly boardId: string;
    readonly platform: PlatformId;
    readonly snapshotDate: string;
    readonly subGenreKey?: string;
    readonly observedAt?: string;
    readonly timezone?: string;
    readonly sourcePeriodKey?: string;
    readonly plannedDepth?: number | null;
    readonly coveredDepth?: number;
    readonly coverageKind?: BoardCoverageKind;
    /** 源站显式声明该分类当前合法为空榜（不触发 schema-drift）。 */
    readonly isExplicitEmptyCategory?: boolean;
    /** 分页采集发现源站跨越清零时刻换期时标记，拒绝发布混合跨期切片。 */
    readonly mixedSourcePeriods?: boolean;
    readonly entries: readonly NormalizedRankEntry[];
    readonly excludedNonfictionCount?: number;
    readonly sourceUrl?: string | null;
    readonly metadata?: ExtraMetricsMap;
}

/** 五部位独立观测可见性（radar.corpus 术语与参与者、输出 4）。 */
export const ObservationVisibilityLevelSchema = Type.Union([
    Type.Literal("complete"),
    Type.Literal("partial"),
    Type.Literal("uncollected"),
    Type.Literal("unavailable"),
]);
export type ObservationVisibilityLevel = Static<typeof ObservationVisibilityLevelSchema>;

export const PartVisibilitySchema = Type.Object({
    status: ObservationVisibilityLevelSchema,
    capturedAt: NullableString,
    reasonCode: Type.Optional(Type.Union([ReasonCodeSchema, Type.Null()])),
    observedParas: Type.Optional(NullableInteger),
    totalParas: Type.Optional(NullableInteger),
}, {additionalProperties: false});
export type PartVisibility = Static<typeof PartVisibilitySchema>;

export const ChapterObservationVisibilitySchema = Type.Object({
    body: PartVisibilitySchema,
    paraCounts: PartVisibilitySchema,
    paraDetails: PartVisibilitySchema,
    chapterComments: PartVisibilitySchema,
    bookReviews: PartVisibilitySchema,
}, {additionalProperties: false});
export type ChapterObservationVisibility = Static<typeof ChapterObservationVisibilitySchema>;

export function createDefaultObservationVisibility(overrides: Partial<ChapterObservationVisibility> = {}): ChapterObservationVisibility {
    const uncollected: PartVisibility = {status: "uncollected", capturedAt: null, reasonCode: null};
    return {
        body: overrides.body ?? uncollected,
        paraCounts: overrides.paraCounts ?? uncollected,
        paraDetails: overrides.paraDetails ?? uncollected,
        chapterComments: overrides.chapterComments ?? uncollected,
        bookReviews: overrides.bookReviews ?? uncollected,
    };
}

export const AuthorNoteSeparationSchema = Type.Union([
    Type.Literal("native_dom"),
    Type.Literal("none"),
    Type.Literal("uncertain"),
]);
export type AuthorNoteSeparation = Static<typeof AuthorNoteSeparationSchema>;

export const AccessTierSchema = Type.Union([
    Type.Literal("public_free"),
    Type.Literal("login_free_cdp"),
    Type.Literal("vip_purchased_cdp"),
]);
export type AccessTier = Static<typeof AccessTierSchema>;

export const ContentUsageScopeSchema = Type.Object({
    accessTier: AccessTierSchema,
    localRead: Type.Boolean(),
    localExport: Type.Boolean(),
    modelAllowed: Type.Boolean(),
}, {additionalProperties: false});
export type ContentUsageScope = Static<typeof ContentUsageScopeSchema>;

export function defaultUsageScopeForTier(accessTier: AccessTier): ContentUsageScope {
    if (accessTier === "vip_purchased_cdp") {
        return {
            accessTier,
            localRead: true,
            localExport: true,
            modelAllowed: false,
        };
    }
    return {
        accessTier,
        localRead: true,
        localExport: true,
        modelAllowed: true,
    };
}

export const TextEvidenceRefSchema = Type.Object({
    workUid: Type.String({minLength: 3, maxLength: 164}),
    chapterId: Type.String({minLength: 1, maxLength: 128}),
    contentSha256: Type.String({minLength: 64, maxLength: 64}),
    paraId: Type.String({minLength: 1, maxLength: 96}),
    paraSha256: Type.String({minLength: 64, maxLength: 64}),
    chapterIndex: Type.Integer({minimum: 1}),
    paraIndex: Type.Integer({minimum: 0}),
    capturedAt: Type.String(),
}, {additionalProperties: false});
export type TextEvidenceRef = Static<typeof TextEvidenceRefSchema>;

export const ChapterTocItemSchema = Type.Object({
    chapterId: Type.String({minLength: 1, maxLength: 128}),
    chapterIndex: Type.Integer({minimum: 1}),
    volumeName: NullableString,
    chapterTitle: Type.String({minLength: 1, maxLength: 240}),
    isVip: Type.Boolean(),
    isLocked: Type.Optional(Type.Boolean()),
    isAuthorNoteOnlyHint: Type.Optional(Type.Boolean()),
    publishedAt: NullableString,
    wordCount: NullableInteger,
    chapterCommentCount: Type.Optional(NullableInteger),
    sourceUrl: NullableString,
}, {additionalProperties: false});
export type ChapterTocItem = Static<typeof ChapterTocItemSchema>;

/** 持久层零冗余段落偏移记录（radar.corpus 输出 3：不含 `text` 物理列）。 */
export const ChapterParagraphOffsetSchema = Type.Object({
    paraIndex: Type.Integer({minimum: 0}),
    paraId: Type.String({minLength: 1, maxLength: 96}),
    charStart: Type.Integer({minimum: 0}),
    charEnd: Type.Integer({minimum: 0}),
    paraCharLen: Type.Integer({minimum: 0}),
    paraSha256: Type.String({minLength: 64, maxLength: 64}),
    dialogueCharRatio: Type.Number({minimum: 0, maximum: 1}),
    isDialogue: Type.Boolean(),
    isStatPanel: Type.Boolean(),
    isShortOrTailMeme: Type.Boolean(),
}, {additionalProperties: false});
export type ChapterParagraphOffset = Static<typeof ChapterParagraphOffsetSchema>;

/** 内存与导出投影态段落（`text` 由 `bodyText.slice(charStart, charEnd)` 实时还原）。 */
export const ChapterParagraphSchema = Type.Object({
    paraIndex: Type.Integer({minimum: 0}),
    paraId: Type.String({minLength: 1, maxLength: 96}),
    charStart: Type.Integer({minimum: 0}),
    charEnd: Type.Integer({minimum: 0}),
    paraCharLen: Type.Integer({minimum: 0}),
    text: Type.String(),
    paraSha256: Type.String({minLength: 64, maxLength: 64}),
    dialogueCharRatio: Type.Number({minimum: 0, maximum: 1}),
    isDialogue: Type.Boolean(),
    isStatPanel: Type.Boolean(),
    isShortOrTailMeme: Type.Boolean(),
}, {additionalProperties: false});
export type ChapterParagraph = Static<typeof ChapterParagraphSchema>;

export const FetchedChapterPayloadSchema = Type.Object({
    workUid: Type.String({minLength: 3, maxLength: 164}),
    chapterId: Type.String({minLength: 1, maxLength: 128}),
    chapterIndex: Type.Integer({minimum: 1}),
    volumeName: NullableString,
    chapterTitle: Type.String({minLength: 1, maxLength: 240}),
    isVip: Type.Boolean(),
    accessTier: Type.Optional(AccessTierSchema),
    usageScope: Type.Optional(ContentUsageScopeSchema),
    publishedAt: NullableString,
    bodyText: Type.String(),
    authorPsText: NullableString,
    authorNoteSeparation: Type.Optional(AuthorNoteSeparationSchema),
    isAuthorNoteOnly: Type.Boolean(),
    chapterKindReason: Type.Optional(NullableString),
    charCount: Type.Integer({minimum: 0}),
    contentSha256: Type.String({minLength: 64, maxLength: 64}),
    chapterCommentCount: NullableInteger,
    visibility: Type.Optional(ChapterObservationVisibilitySchema),
    paragraphs: Type.Array(ChapterParagraphSchema),
}, {additionalProperties: false});
export type FetchedChapterPayload = Static<typeof FetchedChapterPayloadSchema>;

export const CommentLevelSchema = Type.Union([
    Type.Literal("paragraph"),
    Type.Literal("chapter"),
    Type.Literal("book_review"),
]);
export type CommentLevel = Static<typeof CommentLevelSchema>;

export const CommentSampleBucketSchema = Type.Union([
    Type.Literal("top_liked"),
    Type.Literal("high_reply_controversial"),
    Type.Literal("recent"),
    Type.Literal("rating_stratified"),
]);
export type CommentSampleBucket = Static<typeof CommentSampleBucketSchema>;

export const SentimentBucketSchema = Type.Union([
    Type.Literal("positive"),
    Type.Literal("neutral"),
    Type.Literal("negative"),
    Type.Literal("mixed"),
]);
export type SentimentBucket = Static<typeof SentimentBucketSchema>;

export const SentimentSourceSchema = Type.Union([
    Type.Literal("platform_tag"),
    Type.Null(),
]);
export type SentimentSource = Static<typeof SentimentSourceSchema>;

/** 仅存在于解析器内存边界的原始评论输入，严禁直接落盘或写入日志。 */
export interface RawCommentInput {
    readonly rawCommentId: string;
    readonly level?: CommentLevel;
    readonly paraIndex?: number | null;
    readonly paraId?: string | null;
    readonly text: string;
    readonly likeCount?: number;
    readonly replyCount?: number;
    readonly isAuthorReply?: boolean;
    readonly ratingRaw?: number | null;
    readonly ratingScale?: 5 | 10 | number | null;
    /** 兼容旧调用别名：等价于 `ratingRaw`。 */
    readonly rating?: number | null;
    /** 仅当源站明确携带好/中/差评原生标签时传入。 */
    readonly platformSentimentTag?: SentimentBucket | null;
    readonly sentimentBucket?: SentimentBucket | null;
    readonly sentimentSource?: SentimentSource;
    /** 仅当平台明示“已读至第 N 章”时传入整数（阅读小时数不折算）。 */
    readonly readerProgressChapters?: number | null;
    readonly createdAt?: string | number | null;
    readonly sourceScope?: "full_list" | "platform_featured";
    readonly sortEntry?: string | null;
}

export const RedactedCommentSchema = Type.Object({
    commentIdHash: Type.String({minLength: 24, maxLength: 24}),
    level: CommentLevelSchema,
    chapterId: NullableString,
    paraIndex: NullableInteger,
    paraId: Type.Optional(NullableString),
    paraSha256: Type.Optional(NullableString),
    contentSha256: Type.Optional(NullableString),
    sampleBucket: CommentSampleBucketSchema,
    bucketRank: Type.Integer({minimum: 1}),
    sourceScope: Type.Union([Type.Literal("full_list"), Type.Literal("platform_featured")]),
    dedupCertainty: Type.Union([Type.Literal("exact"), Type.Literal("approx")]),
    redactionRuleVersion: Type.String(),
    saltGeneration: Type.Integer({minimum: 1}),
    textRedacted: Type.String({maxLength: 2000}),
    likeCount: Type.Integer({minimum: 0}),
    replyCount: Type.Integer({minimum: 0}),
    isAuthorReply: Type.Boolean(),
    ratingRaw: NullableNumber,
    ratingScale: NullableNumber,
    sentimentBucket: Type.Union([SentimentBucketSchema, Type.Null()]),
    sentimentSource: SentimentSourceSchema,
    readerProgressChapters: NullableInteger,
    sortEntry: Type.Optional(NullableString),
    createdAtBucket: NullableString,
    staleRevision: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type RedactedComment = Static<typeof RedactedCommentSchema>;

export const ParagraphCommentStatSchema = Type.Object({
    paraIndex: Type.Integer({minimum: 0}),
    paraId: Type.String({minLength: 1, maxLength: 96}),
    paraSha256: Type.String({minLength: 64, maxLength: 64}),
    paraCharLen: Type.Integer({minimum: 0}),
    visibility: ObservationVisibilityLevelSchema,
    countIncludesReplies: Type.Union([Type.Boolean(), Type.Null()]),
    commentCount: Type.Integer({minimum: 0}),
    totalLikes: NullableInteger,
    top1Likes: Type.Integer({minimum: 0}),
    top3LikesSum: Type.Integer({minimum: 0}),
    replyCountSum: Type.Integer({minimum: 0}),
    hasAuthorReply: Type.Boolean(),
    commentsPer100Chars: Type.Number({minimum: 0}),
    chapterParaPercentile: NullableNumber,
    chapterMedianRatio: NullableNumber,
    medianBaselineZero: Type.Boolean(),
    chapterMeanRatio: NullableNumber,
    isShortOrTailMeme: Type.Boolean(),
    topComments: Type.Array(RedactedCommentSchema),
}, {additionalProperties: false});
export type ParagraphCommentStat = Static<typeof ParagraphCommentStatSchema>;

/** 采集批次与子项运行状态（radar.data-layer 状态与转换 1）。 */
export const RadarRunStatusSchema = Type.Union([
    Type.Literal("running"),
    Type.Literal("succeeded"),
    Type.Literal("partial"),
    Type.Literal("failed"),
    Type.Literal("cancelled"),
    Type.Literal("interrupted"),
]);
export type RadarRunStatus = Static<typeof RadarRunStatusSchema>;

export const RadarRunItemRecordSchema = Type.Object({
    boardId: Type.String(),
    platform: PlatformIdSchema,
    sliceId: Type.Optional(NullableString),
    modeUsed: AcquisitionModeSchema,
    degradedFrom: Type.Union([Type.Literal("direct"), Type.Null()]),
    status: ItemStatusSchema,
    reasonCode: Type.Union([ReasonCodeSchema, Type.Null()]),
    /** 兼容字段别名，始终与 `reasonCode` 同值。 */
    skipCode: Type.Union([ReasonCodeSchema, Type.Null()]),
    itemCount: Type.Integer({minimum: 0}),
    coveredDepth: Type.Optional(Type.Integer({minimum: 0})),
    fieldCompleteness: Type.Number({minimum: 0, maximum: 1}),
    diagnosticDetail: NullableString,
}, {additionalProperties: false});
export type RadarRunItemRecord = Static<typeof RadarRunItemRecordSchema>;

export const RadarRunRecordSchema = Type.Object({
    runId: Type.String(),
    snapshotDate: Type.String(),
    plannedAt: Type.Optional(NullableString),
    startedAt: Type.String(),
    finishedAt: NullableString,
    triggerKind: Type.Union([Type.Literal("manual"), Type.Literal("schedule"), Type.Literal("agent"), Type.Literal("import")]),
    status: RadarRunStatusSchema,
    allSkipped: Type.Optional(Type.Boolean()),
    publishedSliceIds: Type.Optional(Type.Array(Type.String())),
    items: Type.Array(RadarRunItemRecordSchema),
}, {additionalProperties: false});
export type RadarRunRecord = Static<typeof RadarRunRecordSchema>;

/** 确定性统计聚合 v2 输出模型（radar.analytics 输出 1–6）。 */
export const NewBookRatioQualificationSchema = Type.Object({
    status: Type.Union([
        Type.Literal("computable"),
        Type.Literal("descriptive-only"),
        Type.Literal("incomparable"),
    ]),
    basis: Type.Union([
        Type.Literal("heat-ratio"),
        Type.Literal("seat-penetration"),
        Type.Null(),
    ]),
    reason: Type.Optional(NullableString),
    numeratorCount: Type.Integer({minimum: 0}),
    denominatorCount: Type.Integer({minimum: 0}),
    denominatorSource: Type.Optional(Type.Union([
        Type.Literal("main_board"),
        Type.Literal("union_dedup"),
        Type.Null(),
    ])),
    numeratorMedian: Type.Optional(NullableNumber),
    denominatorMedian: Type.Optional(NullableNumber),
    value: NullableNumber,
    rankPercentileScore: Type.Optional(NullableNumber),
}, {additionalProperties: false});
export type NewBookRatioQualification = Static<typeof NewBookRatioQualificationSchema>;

export const GenreDistributionItemSchema = Type.Object({
    genre: Type.String(),
    workCount: Type.Integer({minimum: 0}),
    mainBoardWorkCount: Type.Integer({minimum: 0}),
    newBookCount: Type.Integer({minimum: 0}),
    newSharePct: Type.Number({minimum: 0, maximum: 100}),
    coveredDepth: Type.Integer({minimum: 0}),
    isEqualCapped: Type.Boolean(),
    medianWordCount: NullableInteger,
    mainMedianWordCount: NullableInteger,
    heatKnownCount: Type.Integer({minimum: 0}),
    heatMissingReason: NullableString,
    heatP25: NullableNumber,
    heatMedian: NullableNumber,
    heatP75: NullableNumber,
    heatMax: NullableNumber,
    newBookRatio: NullableNumber,
    newBookRatioQualification: NewBookRatioQualificationSchema,
    veteranMonopoly: Type.Boolean(),
    veteranMonopolyNote: NullableString,
    rookieShare: NullableNumber,
    authorKnownCount: Type.Integer({minimum: 0}),
    boardMedianDelta: NullableNumber,
    matchedSampleMedianDelta: NullableNumber,
    matchedCount: Type.Integer({minimum: 0}),
    rotatedInCount: Type.Integer({minimum: 0}),
    sparse: Type.Boolean(),
    topTags: Type.Array(Type.String()),
}, {additionalProperties: false});
export type GenreDistributionItem = Static<typeof GenreDistributionItemSchema>;

export const TrendExitKindSchema = Type.Union([
    Type.Literal("left_top_depth"),
    Type.Literal("exceeded_word_cap"),
    Type.Literal("completed_exit"),
    Type.Literal("dropped"),
]);
export type TrendExitKind = Static<typeof TrendExitKindSchema>;

export const TrendEntryItemSchema = Type.Object({
    workUid: Type.String(),
    platformWorkId: Type.String(),
    title: Type.String(),
    author: Type.String(),
    mainCategory: Type.String(),
    boardId: Type.String(),
    currentRank: NullableInteger,
    previousRank: NullableInteger,
    rankDelta: NullableInteger,
    currentHeat: NullableNumber,
    previousHeat: NullableNumber,
    heatDeltaAbs: NullableNumber,
    heatDeltaPct: NullableNumber,
    periodResetCrossed: Type.Boolean(),
    rankDirection: Type.Union([Type.Literal("up"), Type.Literal("down"), Type.Literal("flat"), Type.Null()]),
    metricDirection: Type.Union([Type.Literal("up"), Type.Literal("down"), Type.Literal("flat"), Type.Null()]),
    entryKind: Type.Optional(Type.Union([Type.Literal("first_seen"), Type.Literal("re_entry"), Type.Null()])),
    exitKind: Type.Optional(Type.Union([TrendExitKindSchema, Type.Null()])),
    consecutiveDaysOnBoard: Type.Integer({minimum: 1}),
    observedPeriodsCount: Type.Integer({minimum: 1}),
    firstSeenOnBoardAt: NullableString,
    /** 兼容别名，指向无断日可证连续在榜天数 `consecutiveDaysOnBoard`。 */
    daysOnBoard: Type.Integer({minimum: 1}),
}, {additionalProperties: false});
export type TrendEntryItem = Static<typeof TrendEntryItemSchema>;

export const BoardTrendsSchema = Type.Object({
    trendAvailable: Type.Boolean(),
    baselineDate: NullableString,
    targetDate: Type.String(),
    requestedCompareDays: Type.Integer({minimum: 1}),
    actualIntervalDays: NullableInteger,
    elapsedHours: NullableNumber,
    irregularInterval: Type.Boolean(),
    normalized24hFactor: NullableNumber,
    commonCoveredDepth: NullableInteger,
    unobservedBeyondCommonDepthCount: Type.Integer({minimum: 0}),
    periodResetCrossed: Type.Boolean(),
    entered: Type.Array(TrendEntryItemSchema),
    dropped: Type.Array(TrendEntryItemSchema),
    surging: Type.Array(TrendEntryItemSchema),
    slumping: Type.Array(TrendEntryItemSchema),
    divergent: Type.Array(TrendEntryItemSchema),
    streaking: Type.Array(TrendEntryItemSchema),
}, {additionalProperties: false});
export type BoardTrends = Static<typeof BoardTrendsSchema>;

export const TagStatItemSchema = Type.Object({
    tag: Type.String(),
    count: Type.Integer({minimum: 1}),
}, {additionalProperties: false});
export type TagStatItem = Static<typeof TagStatItemSchema>;

export const TitleGramItemSchema = Type.Object({
    gram: Type.String(),
    length: Type.Union([Type.Literal(2), Type.Literal(3)]),
    count: Type.Integer({minimum: 2}),
}, {additionalProperties: false});
export type TitleGramItem = Static<typeof TitleGramItemSchema>;

export const TagComboExampleSchema = Type.Object({
    workUid: Type.String(),
    title: Type.String(),
    author: Type.String(),
    bestRank: Type.Integer({minimum: 1}),
    boardId: Type.String(),
    primaryMetricValue: NullableNumber,
}, {additionalProperties: false});
export type TagComboExample = Static<typeof TagComboExampleSchema>;

export const TagComboLiftItemSchema = Type.Object({
    comboKey: Type.String(),
    tags: Type.Tuple([Type.String(), Type.String()]),
    genreScope: Type.String(),
    workCount: Type.Integer({minimum: 3}),
    taggedComparableCount: Type.Integer({minimum: 1}),
    sharePct: Type.Number({minimum: 0, maximum: 100}),
    shareDeltaPct: NullableNumber,
    newEntryCount: Type.Integer({minimum: 0}),
    comboMedianHeat: NullableNumber,
    baselineMedianHeat: NullableNumber,
    liftRatio: NullableNumber,
    leaders: Type.Array(TagComboExampleSchema),
    counterExamples: Type.Array(TagComboExampleSchema),
}, {additionalProperties: false});
export type TagComboLiftItem = Static<typeof TagComboLiftItemSchema>;

export const BoardRankRefSchema = Type.Object({
    boardId: Type.String(),
    sliceId: Type.String(),
    rankPos: Type.Integer({minimum: 1}),
    coveredDepth: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type BoardRankRef = Static<typeof BoardRankRefSchema>;

export const CrossBoardBreakoutItemSchema = Type.Object({
    workUid: Type.String(),
    platformWorkId: Type.String(),
    title: Type.String(),
    author: Type.String(),
    mainCategory: Type.String(),
    wordCount: NullableInteger,
    primaryMetricValue: NullableNumber,
    heatPer10kWords: NullableNumber,
    boards: Type.Array(Type.String()),
    boardRanks: Type.Array(BoardRankRefSchema),
    bestRank: Type.Integer({minimum: 1}),
    bestRankBoardId: Type.String(),
    bestRankCoveredDepth: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type CrossBoardBreakoutItem = Static<typeof CrossBoardBreakoutItemSchema>;

export const FoldedBoardInfoSchema = Type.Object({
    boardId: Type.String(),
    duplicateOf: Type.String(),
    matchKind: Type.Union([Type.Literal("declared_alias"), Type.Literal("suspected_small_board")]),
}, {additionalProperties: false});
export type FoldedBoardInfo = Static<typeof FoldedBoardInfoSchema>;

export const SkippedBoardInfoSchema = Type.Object({
    boardId: Type.String(),
    label: Type.String(),
    skipCode: ReasonCodeSchema,
    detail: NullableString,
}, {additionalProperties: false});
export type SkippedBoardInfo = Static<typeof SkippedBoardInfoSchema>;

export const PlatformOverviewReportSchema = Type.Object({
    platform: PlatformIdSchema,
    displayName: Type.String(),
    snapshotDate: Type.String(),
    observedAt: NullableString,
    sliceIds: Type.Array(Type.String()),
    metricGroup: Type.String(),
    primaryMetric: Type.Union([MetricDescriptorSchema, Type.Null()]),
    metrics: Type.Array(MetricDescriptorSchema),
    boardIds: Type.Array(Type.String()),
    foldedDuplicateBoards: Type.Array(FoldedBoardInfoSchema),
    suspectedDuplicateBoards: Type.Array(FoldedBoardInfoSchema),
    skippedBoards: Type.Array(SkippedBoardInfoSchema),
    isEqualCapped: Type.Boolean(),
    perGenreCap: NullableInteger,
    totalUniqueWorks: Type.Integer({minimum: 0}),
    untaggedWorkCount: Type.Integer({minimum: 0}),
    tagSynonymTableVersion: Type.String(),
    excludedNonfictionCount: Type.Integer({minimum: 0}),
    genres: Type.Array(GenreDistributionItemSchema),
    crossBoardBreakouts: Type.Array(CrossBoardBreakoutItemSchema),
    trends: BoardTrendsSchema,
    tagCombos: Type.Array(TagComboLiftItemSchema),
    topTags: Type.Array(TagStatItemSchema),
    introKeywords: Type.Array(TagStatItemSchema),
    titleGrams: Type.Array(TitleGramItemSchema),
    commentKeywords: Type.Array(TagStatItemSchema),
    markdownSummary: Type.String(),
}, {additionalProperties: false});
export type PlatformOverviewReport = Static<typeof PlatformOverviewReportSchema>;

export const SampleStratumSchema = Type.Union([
    Type.Literal("leaders"),
    Type.Literal("median"),
    Type.Literal("new_entries"),
    Type.Literal("slumping_or_dropped"),
]);
export type SampleStratum = Static<typeof SampleStratumSchema>;

export const SampleSortBySchema = Type.Union([
    Type.Literal("heat"),
    Type.Literal("density"),
    Type.Literal("rank"),
    Type.Literal("rank_jump"),
]);
export type SampleSortBy = Static<typeof SampleSortBySchema>;

export const SampleWorksFilterSchema = Type.Object({
    platform: PlatformIdSchema,
    snapshotDate: Type.Optional(Type.String()),
    sliceIds: Type.Optional(Type.Array(Type.String())),
    boardId: Type.Optional(Type.String()),
    genderChannel: Type.Optional(GenderChannelSchema),
    genre: Type.Optional(Type.String()),
    tag: Type.Optional(Type.String()),
    keyword: Type.Optional(Type.String()),
    onlyNewBooks: Type.Optional(Type.Boolean()),
    strata: Type.Optional(Type.Array(SampleStratumSchema)),
    sortBy: Type.Optional(SampleSortBySchema),
    introMaxChars: Type.Optional(Type.Integer({minimum: 20, maximum: 120})),
    limit: Type.Optional(Type.Integer({minimum: 1, maximum: 15})),
}, {additionalProperties: false});
export type SampleWorksFilter = Static<typeof SampleWorksFilterSchema>;

export const SampledWorkItemSchema = Type.Object({
    workUid: Type.String(),
    platform: PlatformIdSchema,
    platformWorkId: Type.String(),
    title: Type.String(),
    formerTitles: Type.Array(FormerTitleRecordSchema),
    author: Type.String(),
    authorTier: NullableString,
    genderChannel: GenderChannelSchema,
    mainCategory: Type.String(),
    subCategory: Type.String(),
    tags: Type.Array(Type.String()),
    serialStatus: SerialStatusSchema,
    wordCount: NullableInteger,
    dailyWordsAvg: NullableNumber,
    stratum: SampleStratumSchema,
    selectionReason: Type.String(),
    bestRank: Type.Integer({minimum: 1}),
    bestRankBoardId: Type.String(),
    bestRankCoveredDepth: Type.Integer({minimum: 0}),
    boards: Type.Array(Type.String()),
    boardRanks: Type.Array(BoardRankRefSchema),
    primaryMetricKey: NullableString,
    primaryMetricValue: NullableNumber,
    heatPer10kWords: NullableNumber,
    extraMetrics: ExtraMetricsSchema,
    collectedChapterCount: Type.Integer({minimum: 0}),
    introSnippet: Type.String({maxLength: 120}),
    sourceUrl: NullableString,
}, {additionalProperties: false});
export type SampledWorkItem = Static<typeof SampledWorkItemSchema>;

export const WorkUpdateCadenceSchema = Type.Object({
    observedDays7d: Type.Integer({minimum: 0}),
    updatedDays7d: Type.Integer({minimum: 0}),
    medianDailyNetWords: NullableInteger,
    dailyWordsAvg: NullableNumber,
    maxHiatusDays: NullableInteger,
    hoursSinceLastChapter: NullableNumber,
    suspectedRevision: Type.Boolean(),
    cadenceBasis: Type.Union([
        Type.Literal("toc_timestamps"),
        Type.Literal("interval_endpoints_only"),
        Type.Literal("insufficient_observations"),
    ]),
}, {additionalProperties: false});
export type WorkUpdateCadence = Static<typeof WorkUpdateCadenceSchema>;

export const ReviewProgressBucketSchema = Type.Object({
    label: Type.String(),
    minChapter: Type.Integer({minimum: 0}),
    maxChapter: NullableInteger,
    negativeCount: Type.Integer({minimum: 0}),
    totalCount: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type ReviewProgressBucket = Static<typeof ReviewProgressBucketSchema>;

export const BookReviewSummarySchema = Type.Object({
    visibility: ObservationVisibilityLevelSchema,
    capturedAt: NullableString,
    ratingScale: NullableNumber,
    averageRatingRaw: NullableNumber,
    totalSampled: Type.Integer({minimum: 0}),
    sentimentSource: SentimentSourceSchema,
    positiveCount: NullableInteger,
    neutralCount: NullableInteger,
    negativeCount: NullableInteger,
    negativeReviewProgressBuckets: Type.Array(ReviewProgressBucketSchema),
    featuredReviews: Type.Array(RedactedCommentSchema),
    featuredChapterComments: Type.Array(RedactedCommentSchema),
}, {additionalProperties: false});
export type BookReviewSummary = Static<typeof BookReviewSummarySchema>;

export const WorkTimelinePointSchema = Type.Object({
    snapshotDate: Type.String(),
    observedAt: NullableString,
    sliceId: NullableString,
    boardId: Type.String(),
    subGenreKey: Type.String(),
    rankPos: NullableInteger,
    coveredDepth: NullableInteger,
    missingReason: NullableString,
    wordCount: NullableInteger,
    primaryMetricKey: NullableString,
    primaryMetricValue: NullableNumber,
    heatPer10kWords: NullableNumber,
    extraMetrics: ExtraMetricsSchema,
}, {additionalProperties: false});
export type WorkTimelinePoint = Static<typeof WorkTimelinePointSchema>;

export const WorkTimelineReportSchema = Type.Object({
    work: NormalizedWorkSchema,
    metrics: Type.Array(MetricDescriptorSchema),
    points: Type.Array(WorkTimelinePointSchema),
    cadence: WorkUpdateCadenceSchema,
    reviews: Type.Optional(BookReviewSummarySchema),
    compareWorks: Type.Optional(Type.Array(Type.Object({
        workUid: Type.String(),
        title: Type.String(),
        points: Type.Array(WorkTimelinePointSchema),
    }, {additionalProperties: false}))),
}, {additionalProperties: false});
export type WorkTimelineReport = Static<typeof WorkTimelineReportSchema>;

export const ControlParagraphSnippetSchema = Type.Object({
    paraIndex: Type.Integer({minimum: 0}),
    paraId: Type.String(),
    paraCharLen: Type.Integer({minimum: 0}),
    commentCount: Type.Integer({minimum: 0}),
    paragraphText: NullableString,
    evidenceRef: TextEvidenceRefSchema,
}, {additionalProperties: false});
export type ControlParagraphSnippet = Static<typeof ControlParagraphSnippetSchema>;

export const HotParagraphItemSchema = Type.Object({
    workUid: Type.String(),
    chapterId: Type.String(),
    chapterIndex: Type.Integer({minimum: 1}),
    chapterTitle: Type.String(),
    paraIndex: Type.Integer({minimum: 0}),
    paraId: Type.String(),
    evidenceRef: TextEvidenceRefSchema,
    textOmittedByBudgetOrScope: Type.Boolean(),
    previousParagraphText: NullableString,
    paragraphText: NullableString,
    nextParagraphText: NullableString,
    dialogueCharRatio: Type.Number({minimum: 0, maximum: 1}),
    isDialogue: Type.Boolean(),
    isStatPanel: Type.Boolean(),
    isShortOrTailMeme: Type.Boolean(),
    commentCount: Type.Integer({minimum: 0}),
    totalLikes: NullableInteger,
    top1Likes: Type.Integer({minimum: 0}),
    commentsPer100Chars: Type.Number({minimum: 0}),
    chapterParaPercentile: NullableNumber,
    chapterMedianRatio: NullableNumber,
    medianBaselineZero: Type.Boolean(),
    chapterMeanRatio: NullableNumber,
    topComments: Type.Array(RedactedCommentSchema),
    controlParagraph: Type.Union([ControlParagraphSnippetSchema, Type.Null()]),
}, {additionalProperties: false});
export type HotParagraphItem = Static<typeof HotParagraphItemSchema>;

/** CDP 四态分离诊断（radar.data-layer 输出 10、radar.dashboard-ui 输出 2）。 */
export const CdpFourStateStatusSchema = Type.Object({
    endpoint: Type.String(),
    mode: Type.Union([Type.Literal("managed_dynamic"), Type.Literal("external_attach")]),
    targetConfirmed: Type.Boolean(),
    reachable: Type.Boolean(),
    browserVersion: NullableString,
    autoLaunchEnabled: Type.Boolean(),
    siteLoggedIn: Type.Union([Type.Boolean(), Type.Null()]),
    contentAuthorized: Type.Union([Type.Boolean(), Type.Null()]),
    captchaActive: Type.Boolean(),
    captchaUrl: NullableString,
}, {additionalProperties: false});
export type CdpFourStateStatus = Static<typeof CdpFourStateStatusSchema>;

export const StorageBreakdownSchema = Type.Object({
    sqliteTotalBytes: Type.Integer({minimum: 0}),
    slicesEstimatedBytes: Type.Integer({minimum: 0}),
    chaptersEstimatedBytes: Type.Integer({minimum: 0}),
    commentsEstimatedBytes: Type.Integer({minimum: 0}),
    exportsBytes: Type.Integer({minimum: 0}),
    chromeProfileBytes: Type.Integer({minimum: 0}),
    fontsBytes: Type.Integer({minimum: 0}),
    availableDiskBytes: NullableInteger,
    belowSafeDiskFloor: Type.Boolean(),
}, {additionalProperties: false});
export type StorageBreakdown = Static<typeof StorageBreakdownSchema>;

export const CleanupPreviewResponseSchema = Type.Object({
    cutoffDate: Type.String(),
    deletableSliceCount: Type.Integer({minimum: 0}),
    deletableWorkCount: Type.Integer({minimum: 0}),
    deletableChapterCount: Type.Integer({minimum: 0}),
    protectedStarredWorkCount: Type.Integer({minimum: 0}),
    protectedLockedSliceIds: Type.Array(Type.String()),
    affectedSliceIds: Type.Array(Type.String()),
    estimatedReclaimBytes: Type.Integer({minimum: 0}),
    preservesExports: Type.Literal(true),
    preservesChromeProfile: Type.Literal(true),
    preservesSaltKey: Type.Literal(true),
}, {additionalProperties: false});
export type CleanupPreviewResponse = Static<typeof CleanupPreviewResponseSchema>;

export const DirectScheduleConfigSchema = Type.Object({
    scheduleId: Type.String(),
    enabled: Type.Boolean(),
    dailyHour: Type.Integer({minimum: 0, maximum: 23}),
    dailyMinute: Type.Integer({minimum: 0, maximum: 59}),
    timezone: Type.String(),
    platforms: Type.Array(PlatformIdSchema),
    boardIds: Type.Array(Type.String()),
    lastTriggeredAt: NullableString,
    lastRunId: NullableString,
}, {additionalProperties: false});
export type DirectScheduleConfig = Static<typeof DirectScheduleConfigSchema>;

export const RadarPlatformStatusItemSchema = Type.Object({
    platform: PlatformIdSchema,
    displayName: Type.String(),
    ownerPluginId: Type.String(),
    active: Type.Boolean(),
    primaryHeatMetric: NullableString,
    metrics: Type.Optional(Type.Array(MetricDescriptorSchema)),
    boards: Type.Optional(Type.Array(RadarBoardDescriptorSchema)),
    literalSnapshot: Type.Optional(StoredLiteralSnapshotSchema),
    capabilities: PlatformCapabilitiesSchema,
    latestSnapshotDate: NullableString,
    latestSliceIds: Type.Array(Type.String()),
    snapshotDayCount: Type.Integer({minimum: 0}),
    storedWorkCount: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type RadarPlatformStatusItem = Static<typeof RadarPlatformStatusItemSchema>;

export const OperationRecordSchema = Type.Object({
    operationKey: Type.String(),
    toolName: Type.String(),
    argsHash: Type.String(),
    status: Type.Union([Type.Literal("running"), Type.Literal("succeeded"), Type.Literal("partial"), Type.Literal("failed"), Type.Literal("cancelled")]),
    targetId: NullableString,
    resultJson: NullableString,
    createdAt: Type.String(),
    updatedAt: Type.String(),
}, {additionalProperties: false});
export type OperationRecord = Static<typeof OperationRecordSchema>;

export const RadarStatusReportSchema = Type.Object({
    databaseInitialized: Type.Boolean(),
    platforms: Type.Array(RadarPlatformStatusItemSchema),
    cdp: CdpFourStateStatusSchema,
    latestRun: Type.Union([RadarRunRecordSchema, Type.Null()]),
    operation: Type.Optional(Type.Union([OperationRecordSchema, Type.Null()])),
    schedule: Type.Optional(DirectScheduleConfigSchema),
    storage: Type.Optional(StorageBreakdownSchema),
}, {additionalProperties: false});
export type RadarStatusReport = Static<typeof RadarStatusReportSchema>;

/**
 * `nb-stylelab-corpus-v1` 四表分拆 JSONL + `manifest.json` 冻结契约（radar.corpus 输出 7）：
 * 四张 JSONL 表每一行均统一携带 `work_uid`、`platform`、`platform_work_id`、`canonical_work_id`、`captured_at`。
 */
export const STYLELAB_CORPUS_SCHEMA_VERSION = "nb-stylelab-corpus-v1" as const;
export const STYLELAB_PARA_SCOPE = "full_chapter_paragraphs" as const;

export const StyleLabRankSnapshotSummarySchema = Type.Object({
    slice_id: Type.String(),
    snapshot_date: Type.String(),
    board_id: Type.String(),
    sub_genre_key: Type.String(),
    rank_pos: Type.Integer({minimum: 1}),
    covered_depth: Type.Integer({minimum: 0}),
    primary_metric_key: NullableString,
    primary_metric_value: NullableNumber,
    metrics: ExtraMetricsSchema,
}, {additionalProperties: false});
export type StyleLabRankSnapshotSummary = Static<typeof StyleLabRankSnapshotSummarySchema>;

export const StyleLabWorkRowSchema = Type.Object({
    work_uid: Type.String(),
    platform: PlatformIdSchema,
    platform_work_id: Type.String(),
    canonical_work_id: Type.String(),
    canonical_link_basis: CanonicalLinkBasisSchema,
    title: Type.String(),
    former_titles: Type.Array(FormerTitleRecordSchema),
    author_raw: Type.String(),
    author_norm: Type.String(),
    platform_author_id: NullableString,
    main_category: Type.String(),
    sub_category: Type.String(),
    tags: Type.Array(Type.String()),
    stylelab_domain: NullableString,
    stylelab_domain_version: Type.String(),
    gender_channel: GenderChannelSchema,
    status: SerialStatusSchema,
    word_count: NullableInteger,
    primary_metric_key: NullableString,
    primary_metric_value: NullableNumber,
    metrics: ExtraMetricsSchema,
    rank_snapshots: Type.Array(StyleLabRankSnapshotSummarySchema),
    rights_scope: Type.Literal("private_local_research"),
    allow_open_release: Type.Literal(false),
    captured_at: Type.String(),
}, {additionalProperties: false});
export type StyleLabWorkRow = Static<typeof StyleLabWorkRowSchema>;

export const StyleLabSampledCommentSchema = Type.Object({
    comment_id_hash: Type.String({minLength: 24, maxLength: 24}),
    sample_bucket: CommentSampleBucketSchema,
    bucket_rank: Type.Integer({minimum: 1}),
    text_redacted: Type.String(),
    like_count: Type.Integer({minimum: 0}),
    reply_count: Type.Integer({minimum: 0}),
    is_author_reply: Type.Boolean(),
    created_at_bucket: NullableString,
}, {additionalProperties: false});
export type StyleLabSampledComment = Static<typeof StyleLabSampledCommentSchema>;

export const StyleLabParagraphSchema = Type.Object({
    para_index: Type.Integer({minimum: 0}),
    para_id: Type.String(),
    char_start: Type.Integer({minimum: 0}),
    char_end: Type.Integer({minimum: 0}),
    para_char_len: Type.Integer({minimum: 0}),
    text: Type.String(),
    para_sha256: Type.String({minLength: 64, maxLength: 64}),
    dialogue_char_ratio: Type.Number({minimum: 0, maximum: 1}),
    is_dialogue: Type.Boolean(),
    is_stat_panel: Type.Boolean(),
    is_short_or_tail_meme: Type.Boolean(),
}, {additionalProperties: false});
export type StyleLabParagraph = Static<typeof StyleLabParagraphSchema>;

export const StyleLabChapterRowSchema = Type.Object({
    work_uid: Type.String(),
    platform: PlatformIdSchema,
    platform_work_id: Type.String(),
    canonical_work_id: Type.String(),
    chapter_id: Type.String(),
    volume_name: NullableString,
    chapter_index: Type.Integer({minimum: 1}),
    chapter_title: Type.String(),
    is_vip: Type.Boolean(),
    access_tier: AccessTierSchema,
    published_at: NullableString,
    is_author_note_only: Type.Boolean(),
    chapter_kind_reason: NullableString,
    author_note_separation: AuthorNoteSeparationSchema,
    body_text: Type.String(),
    author_ps_text: NullableString,
    paragraphs: Type.Array(StyleLabParagraphSchema),
    char_count: Type.Integer({minimum: 0}),
    chapter_comments_visibility: ObservationVisibilityLevelSchema,
    chapter_comment_count: NullableInteger,
    sampled_chapter_comment_count: Type.Integer({minimum: 0}),
    top_chapter_comments: Type.Array(StyleLabSampledCommentSchema),
    content_sha256: Type.String({minLength: 64, maxLength: 64}),
    captured_at: Type.String(),
}, {additionalProperties: false});
export type StyleLabChapterRow = Static<typeof StyleLabChapterRowSchema>;

export const StyleLabParaCommentRowSchema = Type.Object({
    work_uid: Type.String(),
    platform: PlatformIdSchema,
    platform_work_id: Type.String(),
    canonical_work_id: Type.String(),
    chapter_id: Type.String(),
    content_sha256: Type.String({minLength: 64, maxLength: 64}),
    para_index: Type.Integer({minimum: 0}),
    para_id: Type.String(),
    para_sha256: Type.String({minLength: 64, maxLength: 64}),
    visibility: ObservationVisibilityLevelSchema,
    count_includes_replies: Type.Union([Type.Boolean(), Type.Null()]),
    comment_count: Type.Integer({minimum: 0}),
    total_likes: NullableInteger,
    top1_likes: Type.Integer({minimum: 0}),
    top3_likes_sum: Type.Integer({minimum: 0}),
    reply_count_sum: Type.Integer({minimum: 0}),
    has_author_reply: Type.Boolean(),
    para_char_len: Type.Integer({minimum: 0}),
    comments_per_100_chars: Type.Number({minimum: 0}),
    chapter_para_percentile: NullableNumber,
    chapter_median_ratio: NullableNumber,
    median_baseline_zero: Type.Boolean(),
    chapter_mean_ratio: NullableNumber,
    is_short_or_tail_meme: Type.Boolean(),
    top_comments: Type.Array(StyleLabSampledCommentSchema),
    captured_at: Type.String(),
}, {additionalProperties: false});
export type StyleLabParaCommentRow = Static<typeof StyleLabParaCommentRowSchema>;

export const StyleLabBookReviewRowSchema = Type.Object({
    work_uid: Type.String(),
    platform: PlatformIdSchema,
    platform_work_id: Type.String(),
    canonical_work_id: Type.String(),
    review_id_hash: Type.String({minLength: 24, maxLength: 24}),
    rating_raw: NullableNumber,
    rating_scale: NullableNumber,
    sentiment_bucket: Type.Union([SentimentBucketSchema, Type.Null()]),
    sentiment_source: SentimentSourceSchema,
    like_count: Type.Integer({minimum: 0}),
    reply_count: Type.Integer({minimum: 0}),
    reader_progress_chapters: NullableInteger,
    sample_bucket: CommentSampleBucketSchema,
    sort_entry: NullableString,
    text_redacted: Type.String(),
    created_at_bucket: NullableString,
    captured_at: Type.String(),
}, {additionalProperties: false});
export type StyleLabBookReviewRow = Static<typeof StyleLabBookReviewRowSchema>;

export const StyleLabFileDigestSchema = Type.Object({
    rows: Type.Integer({minimum: 0}),
    sha256: Type.String({minLength: 64, maxLength: 64}),
    bytes: Type.Integer({minimum: 0}),
}, {additionalProperties: false});

export const StyleLabExcludedCountsSchema = Type.Object({
    locked_or_uncollected_chapters: Type.Integer({minimum: 0}),
    partial_para_visibility_chapters: Type.Integer({minimum: 0}),
    permission_excluded_chapters: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type StyleLabExcludedCounts = Static<typeof StyleLabExcludedCountsSchema>;

export const StyleLabManifestSchema = Type.Object({
    schema_version: Type.Literal(STYLELAB_CORPUS_SCHEMA_VERSION),
    para_scope: Type.Literal(STYLELAB_PARA_SCOPE),
    export_id: Type.String(),
    exported_at: Type.String(),
    out_dir: Type.Optional(Type.String()),
    filter: Type.Object({
        platforms: Type.Optional(Type.Array(PlatformIdSchema)),
        workUids: Type.Optional(Type.Array(Type.String())),
        onlyWithChapters: Type.Optional(Type.Boolean()),
    }, {additionalProperties: false}),
    slice_ids: Type.Array(Type.String()),
    sampling_policy_version: Type.String(),
    redaction_rule_version: Type.String(),
    salt_generation: Type.Integer({minimum: 1}),
    excluded_counts: StyleLabExcludedCountsSchema,
    visibility_coverage: Type.Object({
        complete_body_chapters: Type.Integer({minimum: 0}),
        complete_para_count_chapters: Type.Integer({minimum: 0}),
        complete_chapter_comment_chapters: Type.Integer({minimum: 0}),
        works_with_book_reviews: Type.Integer({minimum: 0}),
    }, {additionalProperties: false}),
    rights_scope: Type.Literal("private_local_research"),
    allow_open_release: Type.Literal(false),
    redaction_applied: Type.Literal(true),
    row_counts: Type.Object({
        works: Type.Integer({minimum: 0}),
        chapters: Type.Integer({minimum: 0}),
        para_comments: Type.Integer({minimum: 0}),
        book_reviews: Type.Integer({minimum: 0}),
    }, {additionalProperties: false}),
    files: Type.Object({
        "works.jsonl": StyleLabFileDigestSchema,
        "chapters.jsonl": StyleLabFileDigestSchema,
        "para_comments.jsonl": StyleLabFileDigestSchema,
        "book_reviews.jsonl": StyleLabFileDigestSchema,
    }, {additionalProperties: false}),
}, {additionalProperties: false});
export type StyleLabManifest = Static<typeof StyleLabManifestSchema>;

export const StyleLabPreviewResponseSchema = Type.Object({
    schemaVersion: Type.Literal(STYLELAB_CORPUS_SCHEMA_VERSION),
    paraScope: Type.Literal(STYLELAB_PARA_SCOPE),
    eligibleWorks: Type.Integer({minimum: 0}),
    eligibleChapters: Type.Integer({minimum: 0}),
    eligibleParagraphRows: Type.Integer({minimum: 0}),
    eligibleBookReviews: Type.Integer({minimum: 0}),
    excludedCounts: StyleLabExcludedCountsSchema,
    redactionRuleVersion: Type.String(),
    saltGeneration: Type.Integer({minimum: 1}),
    rightsScope: Type.Literal("private_local_research"),
    sampleFirstRows: Type.Optional(Type.Object({
        work: Type.Union([StyleLabWorkRowSchema, Type.Null()]),
        chapterMetaOnly: Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()]),
        paraComment: Type.Union([StyleLabParaCommentRowSchema, Type.Null()]),
        bookReview: Type.Union([StyleLabBookReviewRowSchema, Type.Null()]),
    }, {additionalProperties: false})),
}, {additionalProperties: false});
export type StyleLabPreviewResponse = Static<typeof StyleLabPreviewResponseSchema>;

/** Mode C 两步导入预演与确认（radar.data-layer 输出 7、radar.dashboard-ui 输出 2）。 */
export const ManualPreviewRowSchema = Type.Object({
    lineNumber: Type.Integer({minimum: 1}),
    status: Type.Union([Type.Literal("valid"), Type.Literal("duplicate"), Type.Literal("rejected")]),
    reason: NullableString,
    rankPos: NullableInteger,
    title: NullableString,
    author: NullableString,
    mainCategory: NullableString,
    wordCount: NullableInteger,
    primaryMetricKey: NullableString,
    primaryMetricValue: NullableNumber,
    metricRawText: NullableString,
    matchedWorkUid: NullableString,
    claimStatus: ManualClaimStatusSchema,
}, {additionalProperties: false});
export type ManualPreviewRow = Static<typeof ManualPreviewRowSchema>;

export const ManualSnapshotPreviewInputSchema = Type.Object({
    rawContent: Type.String({minLength: 1}),
    platform: PlatformIdSchema,
    boardId: Type.String({minLength: 3}),
    genderChannel: GenderChannelSchema,
    snapshotDate: Type.Optional(Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"})),
    timezone: Type.Optional(Type.String()),
    coverageKind: Type.Optional(BoardCoverageKindSchema),
    primaryMetricKey: Type.Optional(NullableString),
}, {additionalProperties: false});
export type ManualSnapshotPreviewInput = Static<typeof ManualSnapshotPreviewInputSchema>;

export const ManualSnapshotPreviewResponseSchema = Type.Object({
    previewToken: Type.String(),
    contentSha256: Type.String({minLength: 64, maxLength: 64}),
    detectedFormat: Type.Union([Type.Literal("json"), Type.Literal("markdown_table"), Type.Literal("triplet_lines")]),
    platform: PlatformIdSchema,
    boardId: Type.String(),
    genderChannel: GenderChannelSchema,
    snapshotDate: Type.String(),
    timezone: Type.String(),
    coverageKind: BoardCoverageKindSchema,
    validCount: Type.Integer({minimum: 0}),
    duplicateCount: Type.Integer({minimum: 0}),
    rejectedCount: Type.Integer({minimum: 0}),
    pendingClaimCount: Type.Integer({minimum: 0}),
    rows: Type.Array(ManualPreviewRowSchema),
}, {additionalProperties: false});
export type ManualSnapshotPreviewResponse = Static<typeof ManualSnapshotPreviewResponseSchema>;

/** Phase 2 看板四大 `< 1 MiB` 只读远程合同与研究闭环模型（radar.dashboard-ui 输入与前置条件 2、输出 1–10）。 */
export const DashboardSliceContextSchema = Type.Object({
    platform: PlatformIdSchema,
    genderChannel: GenderChannelSchema,
    boardScope: Type.String(),
    isMergedOverview: Type.Boolean(),
    snapshotDate: NullableString,
    observedAt: NullableString,
    sliceIds: Type.Array(Type.String()),
    sliceModes: Type.Optional(Type.Array(AcquisitionModeSchema)),
    hasExcerptSlice: Type.Optional(Type.Boolean()),
    compareDays: Type.Union([Type.Literal(1), Type.Literal(7), Type.Literal(30)]),
    actualCompareDate: NullableString,
}, {additionalProperties: false});
export type DashboardSliceContext = Static<typeof DashboardSliceContextSchema>;

export const DashboardBoardSliceStatusItemSchema = Type.Object({
    boardId: Type.String(),
    latestSnapshotDate: NullableString,
    latestObservedAt: NullableString,
    latestModeUsed: Type.Union([AcquisitionModeSchema, Type.Null()]),
    inCurrentView: Type.Boolean(),
    currentSliceMode: Type.Union([AcquisitionModeSchema, Type.Null()]),
}, {additionalProperties: false});
export type DashboardBoardSliceStatusItem = Static<typeof DashboardBoardSliceStatusItemSchema>;

export const SavedFilterSchema = Type.Object({
    filterId: Type.String(),
    name: Type.String({minLength: 1, maxLength: 80}),
    platform: PlatformIdSchema,
    genderChannel: GenderChannelSchema,
    boardScope: Type.String(),
    filterRuleVersion: Type.Integer({minimum: 1}),
    criteriaJson: Type.Record(Type.String(), Type.Unknown()),
    lastSeenSliceId: NullableString,
    updatedAt: Type.String(),
}, {additionalProperties: false});
export type SavedFilter = Static<typeof SavedFilterSchema>;

export const StudyNoteTagSchema = Type.Union([
    Type.Literal("my_judgment"),
    Type.Literal("counter_example"),
    Type.Literal("to_verify"),
]);
export type StudyNoteTag = Static<typeof StudyNoteTagSchema>;

export const StudyNoteRecordSchema = Type.Object({
    noteId: Type.String(),
    studyKey: Type.String(),
    workUid: NullableString,
    tag: StudyNoteTagSchema,
    bodyText: Type.String({maxLength: 4000}),
    lockedSliceIds: Type.Array(Type.String()),
    updatedAt: Type.String(),
}, {additionalProperties: false});
export type StudyNoteRecord = Static<typeof StudyNoteRecordSchema>;

export const GenreDailyTrendSeriesSchema = Type.Object({
    genre: Type.String(),
    points: Type.Array(Type.Object({
        snapshotDate: Type.String(),
        boardMedian: NullableNumber,
        matchedSampleMedian: NullableNumber,
        matchedSampleMedianDelta: Type.Optional(NullableNumber),
        matchedCount: Type.Optional(Type.Integer({minimum: 0})),
        workCount: Type.Integer({minimum: 0}),
    }, {additionalProperties: false})),
}, {additionalProperties: false});
export type GenreDailyTrendSeries = Static<typeof GenreDailyTrendSeriesSchema>;

export const DashboardFactHeadlineSchema = Type.Object({
    observedAt: NullableString,
    coveredBoardCount: Type.Integer({minimum: 0}),
    uniqueWorkCount: Type.Integer({minimum: 0}),
    comparableWorkCount: Type.Integer({minimum: 0}),
    newEntryCount: Type.Integer({minimum: 0}),
    uncollectedBoardLabels: Type.Array(Type.String()),
}, {additionalProperties: false});
export type DashboardFactHeadline = Static<typeof DashboardFactHeadlineSchema>;

export const DashboardOverviewQuerySchema = Type.Object({
    platform: PlatformIdSchema,
    genderChannel: Type.Optional(GenderChannelSchema),
    boardScope: Type.Optional(Type.String()),
    snapshotDate: Type.Optional(Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"})),
    explicitSliceIds: Type.Optional(Type.Array(Type.String(), {minItems: 1})),
    compareDays: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(7), Type.Literal(30)])),
}, {additionalProperties: false});
export type DashboardOverviewQuery = Static<typeof DashboardOverviewQuerySchema>;

export const DashboardOverviewResponseSchema = Type.Object({
    databaseInitialized: Type.Boolean(),
    platforms: Type.Array(RadarPlatformStatusItemSchema),
    availableDates: Type.Array(Type.String()),
    sliceContext: DashboardSliceContextSchema,
    boardSliceStatus: Type.Optional(Type.Array(DashboardBoardSliceStatusItemSchema)),
    literalSnapshot: Type.Union([StoredLiteralSnapshotSchema, Type.Null()]),
    boards: Type.Array(RadarBoardDescriptorSchema),
    metrics: Type.Array(MetricDescriptorSchema),
    headline: DashboardFactHeadlineSchema,
    overview: Type.Union([PlatformOverviewReportSchema, Type.Null()]),
    genreDailySeries: Type.Array(GenreDailyTrendSeriesSchema),
    watchlistCount: Type.Integer({minimum: 0}),
    savedFilters: Type.Array(SavedFilterSchema),
    cdp: CdpFourStateStatusSchema,
}, {additionalProperties: false});
export type DashboardOverviewResponse = Static<typeof DashboardOverviewResponseSchema>;

export const BoardWorksPageQuerySchema = Type.Object({
    platform: PlatformIdSchema,
    sliceIds: Type.Array(Type.String()),
    watchlistOnly: Type.Optional(Type.Boolean()),
    mainCategory: Type.Optional(Type.String()),
    tagsAll: Type.Optional(Type.Array(Type.String())),
    tagsAny: Type.Optional(Type.Array(Type.String())),
    tagsExclude: Type.Optional(Type.Array(Type.String())),
    minWords: Type.Optional(Type.Integer({minimum: 0})),
    maxWords: Type.Optional(Type.Integer({minimum: 0})),
    serialStatus: Type.Optional(SerialStatusSchema),
    onlyWithSampledChapters: Type.Optional(Type.Boolean()),
    /** 只留最近这么多天里观测到字数增加的作品。 */
    updatedWithinDays: Type.Optional(Type.Union([Type.Literal(7), Type.Literal(14)])),
    onlyNewEntries: Type.Optional(Type.Boolean()),
    onlyComparable: Type.Optional(Type.Boolean()),
    keyword: Type.Optional(Type.String({maxLength: 120})),
    visibleMetricKeys: Type.Optional(Type.Array(Type.String(), {maxItems: 8})),
    sortField: Type.Optional(Type.String()),
    sortDir: Type.Optional(Type.Union([Type.Literal("asc"), Type.Literal("desc")])),
    compareDays: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(7), Type.Literal(30)])),
    checkMembershipWorkUid: Type.Optional(NullableString),
    pageSize: Type.Optional(Type.Integer({minimum: 1, maximum: 100})),
    cursor: Type.Optional(NullableString),
}, {additionalProperties: false});
export type BoardWorksPageQuery = Static<typeof BoardWorksPageQuerySchema>;

export const InlineSparklinePointSchema = Type.Object({
    date: Type.String(),
    rankPos: NullableInteger,
    metricValue: NullableNumber,
}, {additionalProperties: false});
export type InlineSparklinePoint = Static<typeof InlineSparklinePointSchema>;

export const BoardWorkRowViewSchema = Type.Object({
    workUid: Type.String(),
    platform: PlatformIdSchema,
    platformWorkId: Type.String(),
    title: Type.String(),
    formerTitles: Type.Array(FormerTitleRecordSchema),
    author: Type.String(),
    authorTier: NullableString,
    mainCategory: Type.String(),
    subCategory: Type.String(),
    tags: Type.Array(Type.String()),
    honorBadges: Type.Array(Type.String()),
    serialStatus: SerialStatusSchema,
    wordCount: NullableInteger,
    dailyWordsAvg: NullableNumber,
    firstPublishedAt: NullableInteger,
    isStarred: Type.Boolean(),
    watchNote: NullableString,
    watchlistStatusBadge: NullableString,
    rankPos: NullableInteger,
    boardId: NullableString,
    boardLabel: Type.Optional(NullableString),
    primaryMetricKey: NullableString,
    primaryMetricValue: NullableNumber,
    lastKnownMetricDate: NullableString,
    lastKnownMetricValue: NullableNumber,
    visibleMetrics: ExtraMetricsSchema,
    rankDelta: NullableInteger,
    metricDeltaPct: NullableNumber,
    periodResetCrossed: Type.Boolean(),
    periodResetKind: Type.Optional(Type.Union([Type.Literal("monthly"), Type.Literal("weekly"), Type.Null()])),
    sparklineAxis: Type.Union([Type.Literal("rank"), Type.Literal("metric")]),
    sparkline: Type.Array(InlineSparklinePointSchema),
    sampledChapterCount: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type BoardWorkRowView = Static<typeof BoardWorkRowViewSchema>;

export const BoardWorksPageResponseSchema = Type.Object({
    totalMatched: Type.Integer({minimum: 0}),
    nextCursor: NullableString,
    trendAvailable: Type.Boolean(),
    checkedWorkInMatchedSet: Type.Optional(Type.Boolean()),
    rows: Type.Array(BoardWorkRowViewSchema),
}, {additionalProperties: false});
export type BoardWorksPageResponse = Static<typeof BoardWorksPageResponseSchema>;

export const ParagraphPulsePointSchema = Type.Object({
    paraIndex: Type.Integer({minimum: 0}),
    paraId: Type.String(),
    paraCharLen: Type.Integer({minimum: 0}),
    observed: Type.Boolean(),
    commentCount: NullableInteger,
    chapterMedianRatio: NullableNumber,
    chapterMeanRatio: NullableNumber,
    isDialogue: Type.Boolean(),
    isStatPanel: Type.Boolean(),
    isShortOrTailMeme: Type.Boolean(),
}, {additionalProperties: false});
export type ParagraphPulsePoint = Static<typeof ParagraphPulsePointSchema>;

export const DossierChapterTocSummarySchema = Type.Object({
    chapterId: Type.String(),
    chapterIndex: Type.Integer({minimum: 1}),
    volumeName: NullableString,
    chapterTitle: Type.String(),
    isVip: Type.Boolean(),
    publishedAt: NullableString,
    charCount: NullableInteger,
    isAuthorNoteOnly: Type.Boolean(),
    visibility: ChapterObservationVisibilitySchema,
}, {additionalProperties: false});
export type DossierChapterTocSummary = Static<typeof DossierChapterTocSummarySchema>;

export const WorkDossierQuerySchema = Type.Object({
    workUid: Type.String({minLength: 3}),
    sliceIds: Type.Optional(Type.Array(Type.String())),
    boardScope: Type.Optional(NullableString),
    compareWorkUid: Type.Optional(NullableString),
    selectedChapterId: Type.Optional(NullableString),
}, {additionalProperties: false});
export type WorkDossierQuery = Static<typeof WorkDossierQuerySchema>;

export const WorkDossierResponseSchema = Type.Object({
    work: NormalizedWorkSchema,
    latestLiveTitle: Type.Optional(NullableString),
    inCurrentSliceSelection: Type.Boolean(),
    platformActive: Type.Boolean(),
    literalSnapshot: Type.Union([StoredLiteralSnapshotSchema, Type.Null()]),
    metrics: Type.Array(MetricDescriptorSchema),
    timeline: WorkTimelineReportSchema,
    toc: Type.Array(DossierChapterTocSummarySchema),
    selectedChapterId: NullableString,
    defaultSelectedParaIndex: NullableInteger,
    paragraphPulses: Type.Array(ParagraphPulsePointSchema),
    reviewSummary: BookReviewSummarySchema,
    studyNotes: Type.Array(StudyNoteRecordSchema),
    genesisMapping: GenesisMappingResultSchema,
}, {additionalProperties: false});
export type WorkDossierResponse = Static<typeof WorkDossierResponseSchema>;

export const ChapterParagraphContextQuerySchema = Type.Object({
    workUid: Type.String({minLength: 3}),
    chapterId: Type.String({minLength: 1}),
    paraIndex: Type.Optional(Type.Integer({minimum: 0})),
    chapterCommentCursor: Type.Optional(NullableString),
}, {additionalProperties: false});
export type ChapterParagraphContextQuery = Static<typeof ChapterParagraphContextQuerySchema>;

export const ChapterParagraphContextResponseSchema = Type.Object({
    workUid: Type.String(),
    chapterId: Type.String(),
    chapterIndex: Type.Integer({minimum: 1}),
    chapterTitle: Type.String(),
    contentSha256: Type.String(),
    visibility: ChapterObservationVisibilitySchema,
    selectedParaIndex: Type.Integer({minimum: 0}),
    previousParagraph: Type.Union([ChapterParagraphSchema, Type.Null()]),
    currentParagraph: ChapterParagraphSchema,
    nextParagraph: Type.Union([ChapterParagraphSchema, Type.Null()]),
    authorPsText: NullableString,
    topLikedComments: Type.Array(RedactedCommentSchema),
    controversialComments: Type.Array(RedactedCommentSchema),
    chapterCommentsPage: Type.Array(RedactedCommentSchema),
    nextChapterCommentCursor: NullableString,
}, {additionalProperties: false});
export type ChapterParagraphContextResponse = Static<typeof ChapterParagraphContextResponseSchema>;

export const ChapterSamplingPreviewSchema = Type.Object({
    workUid: Type.String(),
    requestedNarrativeCount: Type.Integer({minimum: 1}),
    hasLockedGap: Type.Boolean(),
    tocFetchError: Type.Optional(NullableString),
    alreadySampledChapterIds: Type.Optional(Type.Array(Type.String())),
    lockedGapChapters: Type.Array(Type.Object({
        chapterId: Type.String(),
        chapterIndex: Type.Integer({minimum: 1}),
        chapterTitle: Type.String(),
    }, {additionalProperties: false})),
    skippedAuthorNoteChapters: Type.Array(Type.Object({
        chapterId: Type.String(),
        chapterIndex: Type.Integer({minimum: 1}),
        chapterTitle: Type.String(),
    }, {additionalProperties: false})),
    plannedChapters: Type.Array(ChapterTocItemSchema),
}, {additionalProperties: false});
export type ChapterSamplingPreview = Static<typeof ChapterSamplingPreviewSchema>;

export const OpeningTriptychWorkColumnSchema = Type.Object({
    work: NormalizedWorkSchema,
    chapters: Type.Array(Type.Object({
        chapterId: Type.String(),
        chapterIndex: Type.Integer({minimum: 1}),
        chapterTitle: Type.String(),
        isVip: Type.Boolean(),
        isLockedGap: Type.Boolean(),
        charCount: NullableInteger,
        dialogueCharRatio: NullableNumber,
        openingParagraphText: NullableString,
        endingCliffhangerText: NullableString,
        peakParagraph: Type.Union([HotParagraphItemSchema, Type.Null()]),
        controlParagraph: Type.Union([ControlParagraphSnippetSchema, Type.Null()]),
        neutralExcerptParagraph: Type.Optional(Type.Union([ControlParagraphSnippetSchema, Type.Null()])),
        featuredChapterComments: Type.Array(RedactedCommentSchema),
    }, {additionalProperties: false})),
    reviewSummary: BookReviewSummarySchema,
    studyNotes: Type.Array(StudyNoteRecordSchema),
}, {additionalProperties: false});
export type OpeningTriptychWorkColumn = Static<typeof OpeningTriptychWorkColumnSchema>;

export const OpeningTriptychQuerySchema = Type.Object({
    workUids: Type.Array(Type.String({minLength: 3}), {minItems: 2, maxItems: 4}),
    sliceIds: Type.Optional(Type.Array(Type.String())),
}, {additionalProperties: false});
export type OpeningTriptychQuery = Static<typeof OpeningTriptychQuerySchema>;

export const OpeningTriptychResponseSchema = Type.Object({
    platform: PlatformIdSchema,
    studyKey: Type.String(),
    columns: Type.Array(OpeningTriptychWorkColumnSchema),
    sharedNotes: Type.Array(StudyNoteRecordSchema),
}, {additionalProperties: false});
export type OpeningTriptychResponse = Static<typeof OpeningTriptychResponseSchema>;

export const ExportOrBriefPreviewQuerySchema = Type.Object({
    kind: Type.Union([Type.Literal("stylelab"), Type.Literal("markdown_brief"), Type.Literal("csv_table"), Type.Literal("json_table")]),
    platform: PlatformIdSchema,
    sliceIds: Type.Optional(Type.Array(Type.String())),
    workUids: Type.Optional(Type.Array(Type.String())),
    studyKey: Type.Optional(Type.String()),
    exportScope: Type.Optional(Type.Union([Type.Literal("current_page"), Type.Literal("all_matched")])),
    includeSampleRows: Type.Optional(Type.Boolean()),
    boardQuery: Type.Optional(BoardWorksPageQuerySchema),
}, {additionalProperties: false});
export type ExportOrBriefPreviewQuery = Static<typeof ExportOrBriefPreviewQuerySchema>;

export const ExportOrBriefPreviewResponseSchema = Type.Object({
    kind: Type.Union([Type.Literal("stylelab"), Type.Literal("markdown_brief"), Type.Literal("csv_table"), Type.Literal("json_table")]),
    sliceIds: Type.Array(Type.String()),
    expiredSliceIds: Type.Array(Type.String()),
    stylelabPreview: Type.Optional(StyleLabPreviewResponseSchema),
    contentText: Type.Optional(Type.String()),
    rowCount: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type ExportOrBriefPreviewResponse = Static<typeof ExportOrBriefPreviewResponseSchema>;

/** 零竞品污染立项交接包（radar.dashboard-ui 输出 10）：物理拆分私密参考便签与脱作品名的 AI 原则便签。 */
export const BookOpeningHandoffInputSchema = Type.Object({
    platform: PlatformIdSchema,
    mainCategory: Type.String(),
    subCategory: Type.Optional(Type.String()),
    tags: Type.Optional(Type.Array(Type.String())),
    genderChannel: Type.Optional(GenderChannelSchema),
    sliceIds: Type.Array(Type.String()),
    authorDirectionNote: Type.Optional(Type.String({maxLength: 500})),
    referenceWorkUids: Type.Optional(Type.Array(Type.String(), {maxItems: 4})),
    approvedAiPrinciples: Type.Optional(Type.Array(Type.String({maxLength: 300}), {maxItems: 10})),
}, {additionalProperties: false});
export type BookOpeningHandoffInput = Static<typeof BookOpeningHandoffInputSchema>;

export const BookOpeningHandoffPackageSchema = Type.Object({
    genesisMapping: GenesisMappingResultSchema,
    prefillDraft: Type.Object({
        /** 严禁预填任何对标竞品书名，固定留空交作者本人命名。 */
        title: Type.Literal(""),
        /** 严禁拷贝任何竞品简介，仅放作者本人撰写的一句话方向手记。 */
        seedNote: Type.String(),
        recommendedGenre: NullableString,
        candidateGenres: Type.Array(Type.String()),
        subGenreCapsules: Type.Array(Type.String()),
        preserveHumanFields: Type.Literal(true),
    }, {additionalProperties: false}),
    notesSplit: Type.Object({
        /** 强制路由至 `.nbook/writing/notes-private.json`（0 Token 物理隔离，含对标书名与热度基线）。 */
        privateNotes: Type.Array(Type.Object({
            scope: Type.Literal("book"),
            title: Type.String(),
            content: Type.String(),
            sliceIds: Type.Array(Type.String()),
        }, {additionalProperties: false})),
        /** 仅路由经作者显式勾选且已剥离竞品书名的纯创作原则至 `.nbook/writing/notes-ai.json`。 */
        aiNotes: Type.Array(Type.Object({
            scope: Type.Literal("book"),
            principle: Type.String(),
        }, {additionalProperties: false})),
    }, {additionalProperties: false}),
}, {additionalProperties: false});
export type BookOpeningHandoffPackage = Static<typeof BookOpeningHandoffPackageSchema>;
