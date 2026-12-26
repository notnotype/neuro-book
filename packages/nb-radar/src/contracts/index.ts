/**
 * `@notnotype/nb-radar/contracts`：跨进程与前后端共享的纯数据合同。
 *
 * 本模块只依赖 `typebox`，禁止引用 `node:*`、`bun:*`、DOM 或任何数据库驱动，
 * 确保服务端、浏览器设置页与后续纯数据驱动扫榜看板都能直接导入同一套定义。
 * 行为合同见 docs/specs/radar/data-layer.md、content-comments-and-corpus.md、analytics-and-tools.md。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

/**
 * 开放可扩展的平台标识格式（radar.data-layer 输入与前置条件 3）：
 * 小写字母开头，允许小写字母、数字、下划线与连字符，总长 2..32。
 * 不写成封闭字面量联合，以允许第三方或后续插件注册新平台而无需改动核心存储与看板代码。
 */
export const PLATFORM_ID_PATTERN = "^[a-z][a-z0-9_-]{1,31}$";
const PLATFORM_ID_RE = /^[a-z][a-z0-9_-]{1,31}$/u;

export type PlatformId = string;

/** 内置五家平台与其他常见协同平台的约定标识常量，仅供调用方防拼写错误，不限制注册表接受新平台。 */
export const KNOWN_PLATFORM_IDS = {
    fanqie: "fanqie",
    qidian: "qidian",
    jjwxc: "jjwxc",
    qimao: "qimao",
    ciweimao: "ciweimao",
    sfacg: "sfacg",
} as const;

export function isValidPlatformId(value: unknown): value is PlatformId {
    return typeof value === "string" && PLATFORM_ID_RE.test(value);
}

export const PlatformIdSchema = Type.String({pattern: PLATFORM_ID_PATTERN, minLength: 2, maxLength: 32});

/** 声明式差异指标格式化类型（radar.data-layer 术语与参与者）。 */
export const MetricFormatSchema = Type.Union([
    Type.Literal("integer"),
    Type.Literal("compact"),
    Type.Literal("percent"),
    Type.Literal("ratio"),
    Type.Literal("decimal"),
]);
export type MetricFormatKind = Static<typeof MetricFormatSchema>;

export const MetricValueSchema = Type.Union([
    Type.Number(),
    Type.String({maxLength: 200}),
    Type.Boolean(),
    Type.Null(),
]);
export type MetricValue = Static<typeof MetricValueSchema>;
export type ExtraMetricsMap = Readonly<Record<string, MetricValue>>;

export const ExtraMetricsSchema = Type.Record(Type.String({minLength: 1, maxLength: 64}), MetricValueSchema);

/**
 * 平台差异指标自描述元数据（radar.data-layer 输出 1–3）：
 * 各平台独有字段（如番茄在读、起点月票/总推荐、晋江收藏/营养液、七猫热度、刺猬猫刀片）
 * 通过它声明显示标签、单位、格式化方式与同平台可比口径组 `metricGroup`，使看板完全数据驱动渲染。
 */
export const MetricDescriptorSchema = Type.Object({
    key: Type.String({pattern: "^[a-z][a-z0-9_]{0,63}$"}),
    label: Type.String({minLength: 1, maxLength: 64}),
    unit: Type.Optional(Type.String({maxLength: 16})),
    format: MetricFormatSchema,
    primary: Type.Optional(Type.Boolean()),
    metricGroup: Type.String({minLength: 1, maxLength: 64}),
    higherIsBetter: Type.Optional(Type.Boolean()),
    description: Type.Optional(Type.String({maxLength: 240})),
}, {additionalProperties: false});
export type MetricDescriptor = Static<typeof MetricDescriptorSchema>;

export const CapabilitySupportSchema = Type.Union([
    Type.Literal("full"),
    Type.Literal("partial"),
    Type.Literal("cdp_only"),
    Type.Literal("auth_cdp_only"),
    Type.Literal("app_only_skipped"),
    Type.Literal("not_applicable"),
]);
export type CapabilitySupport = Static<typeof CapabilitySupportSchema>;

export const PlatformCapabilitiesSchema = Type.Object({
    boards: CapabilitySupportSchema,
    library: CapabilitySupportSchema,
    bookDetail: CapabilitySupportSchema,
    toc: CapabilitySupportSchema,
    freeChapterContent: CapabilitySupportSchema,
    vipChapterContent: CapabilitySupportSchema,
    bookReviews: CapabilitySupportSchema,
    chapterComments: CapabilitySupportSchema,
    paragraphComments: CapabilitySupportSchema,
}, {additionalProperties: false});
export type PlatformCapabilities = Static<typeof PlatformCapabilitiesSchema>;

export const BoardKindSchema = Type.Union([
    Type.Literal("read"),
    Type.Literal("sales"),
    Type.Literal("monthly_ticket"),
    Type.Literal("new_book"),
    Type.Literal("new_author"),
    Type.Literal("finished"),
    Type.Literal("recommend"),
    Type.Literal("favorite"),
    Type.Literal("income"),
    Type.Literal("library"),
    Type.Literal("custom"),
]);
export type BoardKind = Static<typeof BoardKindSchema>;

export const GenderChannelSchema = Type.Union([
    Type.Literal("male"),
    Type.Literal("female"),
    Type.Literal("mixed"),
]);
export type GenderChannel = Static<typeof GenderChannelSchema>;

export const AcquisitionModeSchema = Type.Union([
    Type.Literal("direct"),
    Type.Literal("cdp"),
    Type.Literal("manual"),
]);
export type AcquisitionMode = Static<typeof AcquisitionModeSchema>;

export const NullableString = Type.Union([Type.String(), Type.Null()]);
export const NullableNumber = Type.Union([Type.Number(), Type.Null()]);
export const NullableInteger = Type.Union([Type.Integer(), Type.Null()]);

export const RadarBoardDescriptorSchema = Type.Object({
    boardId: Type.String({minLength: 3, maxLength: 96}),
    platform: PlatformIdSchema,
    kind: BoardKindSchema,
    genderChannel: GenderChannelSchema,
    label: Type.String({minLength: 1, maxLength: 80}),
    metricGroup: Type.String({minLength: 1, maxLength: 64}),
    primaryMetricKey: NullableString,
    perGenreCap: NullableInteger,
    defaultMode: AcquisitionModeSchema,
    fallbackMode: Type.Union([Type.Literal("cdp"), Type.Null()]),
    sparseThreshold: Type.Optional(Type.Integer({minimum: 1, maximum: 100})),
    isNewcomerBoard: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type RadarBoardDescriptor = Static<typeof RadarBoardDescriptorSchema>;

/** 数据源静态自描述信息（用于插件贡献声明与持久化 `radar_platforms`）。 */
export const RadarSourceDeclarationSchema = Type.Object({
    platform: PlatformIdSchema,
    displayName: Type.String({minLength: 1, maxLength: 64}),
    primaryHeatMetric: NullableString,
    metrics: Type.Array(MetricDescriptorSchema),
    boards: Type.Array(RadarBoardDescriptorSchema),
    capabilities: PlatformCapabilitiesSchema,
}, {additionalProperties: false});
export type RadarSourceDeclaration = Static<typeof RadarSourceDeclarationSchema>;

export function isValidRadarSourceDeclaration(value: unknown): value is RadarSourceDeclaration {
    if (!Value.Check(RadarSourceDeclarationSchema, value)) return false;
    return value.boards.every((board) => board.platform === value.platform);
}

export const SerialStatusSchema = Type.Union([
    Type.Literal("ongoing"),
    Type.Literal("completed"),
    Type.Literal("hiatus"),
    Type.Literal("unknown"),
]);
export type SerialStatus = Static<typeof SerialStatusSchema>;

/** 单项采集跳过或失败的细粒度原因码（radar.data-layer 输出 4、6、8–11）。 */
export const RadarSkipCodeSchema = Type.Union([
    Type.Literal("cdp_unavailable"),
    Type.Literal("auth_required"),
    Type.Literal("captcha_timeout"),
    Type.Literal("schema_drift"),
    Type.Literal("rate_limited"),
    Type.Literal("app_only_skipped"),
    Type.Literal("network_error"),
    Type.Literal("font_unmapped"),
    Type.Literal("cancelled"),
]);
export type RadarSkipCode = Static<typeof RadarSkipCodeSchema>;

/** 模块级操作失败码（覆盖三份 Spec 的“失败与恢复”表）。 */
export const RADAR_ERROR_CODES = [
    "duplicate-platform",
    "platform-unavailable",
    "invalid-endpoint",
    "cdp-unavailable",
    "captcha-timeout",
    "schema-drift",
    "invalid-snapshot",
    "database-locked",
    "unsupported-db-version",
    "work-not-found",
    "chapter-range-too-large",
    "auth-required",
    "unsafe-export-path",
    "content-too-large",
    "no-snapshots",
    "no-chapter-corpus",
    "invalid-filter",
] as const;
export type RadarErrorCode = (typeof RADAR_ERROR_CODES)[number];

export type RadarFetchSuccess<T> = {
    readonly status: "ok" | "partial";
    readonly modeUsed: AcquisitionMode;
    readonly degradedFrom?: "direct";
    readonly data: T;
    readonly warnings: readonly string[];
};

export type RadarFetchFailure = {
    readonly status: "skipped" | "failed";
    readonly code: RadarSkipCode;
    readonly message: string;
    readonly retryableWithCdp: boolean;
};

export type RadarFetchOutcome<T> = RadarFetchSuccess<T> | RadarFetchFailure;

export function isRadarFetchSuccess<T>(outcome: RadarFetchOutcome<T>): outcome is RadarFetchSuccess<T> {
    return outcome.status === "ok" || outcome.status === "partial";
}

/** 标准化作品核心元数据（radar.data-layer 输出 3）。 */
export const NormalizedWorkSchema = Type.Object({
    workUid: Type.String({minLength: 3, maxLength: 164}),
    platform: PlatformIdSchema,
    platformWorkId: Type.String({minLength: 1, maxLength: 128}),
    canonicalWorkId: Type.String({minLength: 3, maxLength: 164}),
    title: Type.String({minLength: 1, maxLength: 200}),
    authorRaw: Type.String({maxLength: 120}),
    authorNorm: Type.String({maxLength: 120}),
    genderChannel: GenderChannelSchema,
    mainCategory: Type.String({maxLength: 80}),
    subCategory: Type.String({maxLength: 80}),
    tags: Type.Array(Type.String({minLength: 1, maxLength: 64})),
    stylelabDomain: NullableString,
    serialStatus: SerialStatusSchema,
    wordCount: NullableInteger,
    chapterCount: NullableInteger,
    introText: Type.String({maxLength: 2000}),
    coverUrl: NullableString,
    sourceUrl: NullableString,
    latestChapterTitle: NullableString,
    latestUpdatedAt: NullableString,
    isNonfictionFlag: Type.Optional(Type.Boolean()),
    extraMetrics: ExtraMetricsSchema,
}, {additionalProperties: false});
export type NormalizedWork = Static<typeof NormalizedWorkSchema>;

/** 单条榜单排名快照条目（radar.data-layer 输出 3、14）。 */
export const NormalizedRankEntrySchema = Type.Object({
    work: NormalizedWorkSchema,
    boardId: Type.String({minLength: 3, maxLength: 96}),
    subGenreKey: Type.String({maxLength: 80}),
    rankPos: Type.Integer({minimum: 1}),
    primaryMetricKey: NullableString,
    primaryMetricValue: NullableNumber,
    metricRawText: NullableString,
    extraMetrics: ExtraMetricsSchema,
}, {additionalProperties: false});
export type NormalizedRankEntry = Static<typeof NormalizedRankEntrySchema>;

export interface FetchedBoardPayload {
    readonly boardId: string;
    readonly platform: PlatformId;
    readonly snapshotDate: string;
    readonly entries: readonly NormalizedRankEntry[];
    readonly sourceUrl?: string | null;
}

/** 目录与章节正文段落契约（radar.corpus 输出 1–3）。 */
export const ChapterTocItemSchema = Type.Object({
    chapterId: Type.String({minLength: 1, maxLength: 128}),
    chapterIndex: Type.Integer({minimum: 1}),
    volumeName: NullableString,
    chapterTitle: Type.String({minLength: 1, maxLength: 240}),
    isVip: Type.Boolean(),
    publishedAt: NullableString,
    wordCount: NullableInteger,
    sourceUrl: NullableString,
}, {additionalProperties: false});
export type ChapterTocItem = Static<typeof ChapterTocItemSchema>;

export const ChapterParagraphSchema = Type.Object({
    paraIndex: Type.Integer({minimum: 0}),
    paraId: Type.String({minLength: 1, maxLength: 96}),
    charStart: Type.Integer({minimum: 0}),
    charEnd: Type.Integer({minimum: 0}),
    paraCharLen: Type.Integer({minimum: 0}),
    text: Type.String(),
    paraSha256: Type.String({minLength: 64, maxLength: 64}),
    isDialogue: Type.Boolean(),
}, {additionalProperties: false});
export type ChapterParagraph = Static<typeof ChapterParagraphSchema>;

export const FetchedChapterPayloadSchema = Type.Object({
    workUid: Type.String({minLength: 3, maxLength: 164}),
    chapterId: Type.String({minLength: 1, maxLength: 128}),
    chapterIndex: Type.Integer({minimum: 1}),
    volumeName: NullableString,
    chapterTitle: Type.String({minLength: 1, maxLength: 240}),
    isVip: Type.Boolean(),
    publishedAt: NullableString,
    bodyText: Type.String(),
    authorPsText: NullableString,
    isAuthorNoteOnly: Type.Boolean(),
    charCount: Type.Integer({minimum: 0}),
    contentSha256: Type.String({minLength: 64, maxLength: 64}),
    chapterCommentCount: NullableInteger,
    paragraphs: Type.Array(ChapterParagraphSchema),
}, {additionalProperties: false});
export type FetchedChapterPayload = Static<typeof FetchedChapterPayloadSchema>;

/** 评论等级、采样分桶与情感分桶（radar.corpus 输出 4–6）。 */
export const CommentLevelSchema = Type.Union([
    Type.Literal("paragraph"),
    Type.Literal("chapter"),
    Type.Literal("book_review"),
]);
export type CommentLevel = Static<typeof CommentLevelSchema>;

export const CommentSampleBucketSchema = Type.Union([
    Type.Literal("top_liked"),
    Type.Literal("high_reply_controversial"),
]);
export type CommentSampleBucket = Static<typeof CommentSampleBucketSchema>;

export const SentimentBucketSchema = Type.Union([
    Type.Literal("positive"),
    Type.Literal("neutral"),
    Type.Literal("negative"),
    Type.Literal("mixed"),
    Type.Literal("unknown"),
]);
export type SentimentBucket = Static<typeof SentimentBucketSchema>;

/**
 * 采集器内存态原始评论输入：仅存在于脱敏函数输入侧，不得直接写入任何持久化表或日志。
 * 入库前由 `redactAndSampleComments` 丢弃昵称/UID/精确时间戳并转换为 `RedactedComment`。
 */
export interface RawCommentInput {
    readonly rawCommentId: string;
    readonly level: CommentLevel;
    readonly paraIndex?: number | null;
    readonly paraId?: string | null;
    readonly text: string;
    readonly likeCount?: number;
    readonly replyCount?: number;
    readonly isAuthorReply?: boolean;
    readonly rating?: number | null;
    readonly sentimentBucket?: SentimentBucket | null;
    readonly readerProgressChapters?: number | null;
    readonly createdAt?: string | number | null;
}

export const RedactedCommentSchema = Type.Object({
    commentIdHash: Type.String({minLength: 24, maxLength: 24}),
    level: CommentLevelSchema,
    chapterId: NullableString,
    paraIndex: NullableInteger,
    sampleBucket: CommentSampleBucketSchema,
    textRedacted: Type.String({maxLength: 2000}),
    likeCount: Type.Integer({minimum: 0}),
    replyCount: Type.Integer({minimum: 0}),
    isAuthorReply: Type.Boolean(),
    rating: NullableNumber,
    sentimentBucket: Type.Union([SentimentBucketSchema, Type.Null()]),
    readerProgressChapters: NullableInteger,
    createdAtBucket: NullableString,
}, {additionalProperties: false});
export type RedactedComment = Static<typeof RedactedCommentSchema>;

export const ParagraphCommentStatSchema = Type.Object({
    paraIndex: Type.Integer({minimum: 0}),
    paraId: Type.String({minLength: 1, maxLength: 96}),
    paraSha256: Type.String({minLength: 64, maxLength: 64}),
    paraCharLen: Type.Integer({minimum: 0}),
    commentCount: Type.Integer({minimum: 0}),
    totalLikes: Type.Integer({minimum: 0}),
    top1Likes: Type.Integer({minimum: 0}),
    top3LikesSum: Type.Integer({minimum: 0}),
    replyCountSum: Type.Integer({minimum: 0}),
    hasAuthorReply: Type.Boolean(),
    commentsPer100Chars: Type.Number({minimum: 0}),
    chapterParaPercentile: Type.Number({minimum: 0, maximum: 1}),
    chapterMedianRatio: Type.Number({minimum: 0}),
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
]);
export type RadarRunStatus = Static<typeof RadarRunStatusSchema>;

export const RadarRunItemRecordSchema = Type.Object({
    boardId: Type.String(),
    platform: PlatformIdSchema,
    modeUsed: AcquisitionModeSchema,
    degradedFrom: Type.Union([Type.Literal("direct"), Type.Null()]),
    status: Type.Union([Type.Literal("ok"), Type.Literal("partial"), Type.Literal("skipped"), Type.Literal("failed")]),
    skipCode: Type.Union([RadarSkipCodeSchema, Type.Null()]),
    itemCount: Type.Integer({minimum: 0}),
    fieldCompleteness: Type.Number({minimum: 0, maximum: 1}),
    diagnosticDetail: NullableString,
}, {additionalProperties: false});
export type RadarRunItemRecord = Static<typeof RadarRunItemRecordSchema>;

export const RadarRunRecordSchema = Type.Object({
    runId: Type.String(),
    snapshotDate: Type.String(),
    startedAt: Type.String(),
    finishedAt: NullableString,
    triggerKind: Type.Union([Type.Literal("manual"), Type.Literal("schedule"), Type.Literal("agent"), Type.Literal("import")]),
    status: RadarRunStatusSchema,
    items: Type.Array(RadarRunItemRecordSchema),
}, {additionalProperties: false});
export type RadarRunRecord = Static<typeof RadarRunRecordSchema>;

/** 确定性统计聚合输出契约（radar.analytics 输出 1–6）。 */
export const GenreDistributionItemSchema = Type.Object({
    genre: Type.String(),
    workCount: Type.Integer({minimum: 0}),
    newBookCount: Type.Integer({minimum: 0}),
    newSharePct: Type.Number({minimum: 0, maximum: 100}),
    medianWordCount: NullableInteger,
    heatKnownCount: Type.Integer({minimum: 0}),
    heatP25: NullableNumber,
    heatMedian: NullableNumber,
    heatP75: NullableNumber,
    heatMax: NullableNumber,
    newBookRatio: NullableNumber,
    veteranMonopoly: Type.Boolean(),
    sparse: Type.Boolean(),
    topTags: Type.Array(Type.String()),
}, {additionalProperties: false});
export type GenreDistributionItem = Static<typeof GenreDistributionItemSchema>;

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
    heatDeltaPct: NullableNumber,
    daysOnBoard: Type.Integer({minimum: 1}),
}, {additionalProperties: false});
export type TrendEntryItem = Static<typeof TrendEntryItemSchema>;

export const BoardTrendsSchema = Type.Object({
    trendAvailable: Type.Boolean(),
    baselineDate: NullableString,
    targetDate: Type.String(),
    actualIntervalDays: NullableInteger,
    entered: Type.Array(TrendEntryItemSchema),
    dropped: Type.Array(TrendEntryItemSchema),
    surging: Type.Array(TrendEntryItemSchema),
    slumping: Type.Array(TrendEntryItemSchema),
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
    bestRank: Type.Integer({minimum: 1}),
}, {additionalProperties: false});
export type CrossBoardBreakoutItem = Static<typeof CrossBoardBreakoutItemSchema>;

export const FoldedBoardInfoSchema = Type.Object({
    boardId: Type.String(),
    duplicateOf: Type.String(),
}, {additionalProperties: false});
export type FoldedBoardInfo = Static<typeof FoldedBoardInfoSchema>;

export const SkippedBoardInfoSchema = Type.Object({
    boardId: Type.String(),
    label: Type.String(),
    skipCode: RadarSkipCodeSchema,
    detail: NullableString,
}, {additionalProperties: false});
export type SkippedBoardInfo = Static<typeof SkippedBoardInfoSchema>;

export const PlatformOverviewReportSchema = Type.Object({
    platform: PlatformIdSchema,
    displayName: Type.String(),
    snapshotDate: Type.String(),
    metricGroup: Type.String(),
    primaryMetric: Type.Union([MetricDescriptorSchema, Type.Null()]),
    metrics: Type.Array(MetricDescriptorSchema),
    boardIds: Type.Array(Type.String()),
    foldedDuplicateBoards: Type.Array(FoldedBoardInfoSchema),
    skippedBoards: Type.Array(SkippedBoardInfoSchema),
    isEqualCapped: Type.Boolean(),
    perGenreCap: NullableInteger,
    totalUniqueWorks: Type.Integer({minimum: 0}),
    excludedNonfictionCount: Type.Integer({minimum: 0}),
    genres: Type.Array(GenreDistributionItemSchema),
    crossBoardBreakouts: Type.Array(CrossBoardBreakoutItemSchema),
    trends: BoardTrendsSchema,
    topTags: Type.Array(TagStatItemSchema),
    titleGrams: Type.Array(TitleGramItemSchema),
    markdownSummary: Type.String(),
}, {additionalProperties: false});
export type PlatformOverviewReport = Static<typeof PlatformOverviewReportSchema>;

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
    genderChannel: Type.Optional(GenderChannelSchema),
    genre: Type.Optional(Type.String()),
    tag: Type.Optional(Type.String()),
    keyword: Type.Optional(Type.String()),
    onlyNewBooks: Type.Optional(Type.Boolean()),
    sortBy: Type.Optional(SampleSortBySchema),
    limit: Type.Optional(Type.Integer({minimum: 1, maximum: 15})),
}, {additionalProperties: false});
export type SampleWorksFilter = Static<typeof SampleWorksFilterSchema>;

export const SampledWorkItemSchema = Type.Object({
    workUid: Type.String(),
    platform: PlatformIdSchema,
    platformWorkId: Type.String(),
    title: Type.String(),
    author: Type.String(),
    genderChannel: GenderChannelSchema,
    mainCategory: Type.String(),
    subCategory: Type.String(),
    tags: Type.Array(Type.String()),
    serialStatus: SerialStatusSchema,
    wordCount: NullableInteger,
    bestRank: Type.Integer({minimum: 1}),
    boards: Type.Array(Type.String()),
    primaryMetricKey: NullableString,
    primaryMetricValue: NullableNumber,
    heatPer10kWords: NullableNumber,
    extraMetrics: ExtraMetricsSchema,
    introSnippet: Type.String({maxLength: 120}),
    sourceUrl: NullableString,
}, {additionalProperties: false});
export type SampledWorkItem = Static<typeof SampledWorkItemSchema>;

export const WorkTimelinePointSchema = Type.Object({
    snapshotDate: Type.String(),
    boardId: Type.String(),
    subGenreKey: Type.String(),
    rankPos: Type.Integer({minimum: 1}),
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
}, {additionalProperties: false});
export type WorkTimelineReport = Static<typeof WorkTimelineReportSchema>;

export const HotParagraphItemSchema = Type.Object({
    workUid: Type.String(),
    chapterId: Type.String(),
    chapterIndex: Type.Integer({minimum: 1}),
    chapterTitle: Type.String(),
    paraIndex: Type.Integer({minimum: 0}),
    paraId: Type.String(),
    previousParagraphText: NullableString,
    paragraphText: Type.String(),
    nextParagraphText: NullableString,
    isDialogue: Type.Boolean(),
    commentCount: Type.Integer({minimum: 0}),
    totalLikes: Type.Integer({minimum: 0}),
    commentsPer100Chars: Type.Number({minimum: 0}),
    chapterParaPercentile: Type.Number({minimum: 0, maximum: 1}),
    chapterMedianRatio: Type.Number({minimum: 0}),
    topComments: Type.Array(RedactedCommentSchema),
}, {additionalProperties: false});
export type HotParagraphItem = Static<typeof HotParagraphItemSchema>;

export const RadarPlatformStatusItemSchema = Type.Object({
    platform: PlatformIdSchema,
    displayName: Type.String(),
    active: Type.Boolean(),
    primaryHeatMetric: NullableString,
    metrics: Type.Array(MetricDescriptorSchema),
    boards: Type.Array(RadarBoardDescriptorSchema),
    capabilities: PlatformCapabilitiesSchema,
    latestSnapshotDate: NullableString,
    snapshotDayCount: Type.Integer({minimum: 0}),
    storedWorkCount: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type RadarPlatformStatusItem = Static<typeof RadarPlatformStatusItemSchema>;

export const RadarStatusReportSchema = Type.Object({
    platforms: Type.Array(RadarPlatformStatusItemSchema),
    cdp: Type.Object({
        endpoint: Type.String(),
        reachable: Type.Boolean(),
        browserVersion: NullableString,
        autoLaunchEnabled: Type.Boolean(),
    }, {additionalProperties: false}),
    latestRun: Type.Union([RadarRunRecordSchema, Type.Null()]),
}, {additionalProperties: false});
export type RadarStatusReport = Static<typeof RadarStatusReportSchema>;

/**
 * `nb-stylelab-corpus-v1` 四表分拆 JSONL + `manifest.json` 导出契约（radar.corpus 输出 7）。
 * 字段命名严格对齐 StyleLab 下游摄取协议（snake_case）。
 */
export const STYLELAB_CORPUS_SCHEMA_VERSION = "nb-stylelab-corpus-v1" as const;

export const StyleLabRankSnapshotSummarySchema = Type.Object({
    snapshot_date: Type.String(),
    board_id: Type.String(),
    sub_genre_key: Type.String(),
    rank_pos: Type.Integer({minimum: 1}),
    primary_metric_key: NullableString,
    primary_metric_value: NullableNumber,
    extra_metrics: ExtraMetricsSchema,
}, {additionalProperties: false});
export type StyleLabRankSnapshotSummary = Static<typeof StyleLabRankSnapshotSummarySchema>;

export const StyleLabWorkRowSchema = Type.Object({
    platform: PlatformIdSchema,
    platform_work_id: Type.String(),
    canonical_work_id: Type.String(),
    title: Type.String(),
    author_raw: Type.String(),
    author_norm: Type.String(),
    main_category: Type.String(),
    sub_category: Type.String(),
    tags: Type.Array(Type.String()),
    stylelab_domain: NullableString,
    gender_channel: GenderChannelSchema,
    status: SerialStatusSchema,
    word_count: NullableInteger,
    favorites: NullableNumber,
    monthly_tickets: NullableNumber,
    rating_score: NullableNumber,
    rating_count: NullableInteger,
    extra_metrics: ExtraMetricsSchema,
    rank_snapshots: Type.Array(StyleLabRankSnapshotSummarySchema),
    rights_scope: Type.Literal("private_local_research"),
    allow_open_release: Type.Literal(false),
    captured_at: Type.String(),
}, {additionalProperties: false});
export type StyleLabWorkRow = Static<typeof StyleLabWorkRowSchema>;

export const StyleLabSampledCommentSchema = Type.Object({
    comment_id_hash: Type.String({minLength: 24, maxLength: 24}),
    sample_bucket: CommentSampleBucketSchema,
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
    text: Type.String(),
    is_dialogue: Type.Boolean(),
}, {additionalProperties: false});
export type StyleLabParagraph = Static<typeof StyleLabParagraphSchema>;

export const StyleLabChapterRowSchema = Type.Object({
    platform: PlatformIdSchema,
    platform_work_id: Type.String(),
    chapter_id: Type.String(),
    volume_name: NullableString,
    chapter_index: Type.Integer({minimum: 1}),
    chapter_title: Type.String(),
    is_vip: Type.Boolean(),
    published_at: NullableString,
    body_text: Type.String(),
    author_ps_text: NullableString,
    is_author_note_only: Type.Boolean(),
    paragraphs: Type.Array(StyleLabParagraphSchema),
    char_count: Type.Integer({minimum: 0}),
    chapter_comment_count: NullableInteger,
    top_chapter_comments: Type.Array(StyleLabSampledCommentSchema),
    content_sha256: Type.String({minLength: 64, maxLength: 64}),
}, {additionalProperties: false});
export type StyleLabChapterRow = Static<typeof StyleLabChapterRowSchema>;

export const StyleLabParaCommentRowSchema = Type.Object({
    platform: PlatformIdSchema,
    platform_work_id: Type.String(),
    chapter_id: Type.String(),
    para_index: Type.Integer({minimum: 0}),
    para_id: Type.String(),
    para_sha256: Type.String({minLength: 64, maxLength: 64}),
    comment_count: Type.Integer({minimum: 0}),
    total_likes: Type.Integer({minimum: 0}),
    top1_likes: Type.Integer({minimum: 0}),
    top3_likes_sum: Type.Integer({minimum: 0}),
    reply_count_sum: Type.Integer({minimum: 0}),
    has_author_reply: Type.Boolean(),
    para_char_len: Type.Integer({minimum: 0}),
    comments_per_100_chars: Type.Number({minimum: 0}),
    chapter_para_percentile: Type.Number({minimum: 0, maximum: 1}),
    chapter_median_ratio: Type.Number({minimum: 0}),
    top_comments: Type.Array(StyleLabSampledCommentSchema),
}, {additionalProperties: false});
export type StyleLabParaCommentRow = Static<typeof StyleLabParaCommentRowSchema>;

export const StyleLabBookReviewRowSchema = Type.Object({
    platform: PlatformIdSchema,
    platform_work_id: Type.String(),
    review_id_hash: Type.String({minLength: 24, maxLength: 24}),
    rating: NullableNumber,
    sentiment_bucket: Type.Union([SentimentBucketSchema, Type.Null()]),
    like_count: Type.Integer({minimum: 0}),
    reply_count: Type.Integer({minimum: 0}),
    reader_progress_chapters: NullableInteger,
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

export const StyleLabManifestSchema = Type.Object({
    schema_version: Type.Literal(STYLELAB_CORPUS_SCHEMA_VERSION),
    exported_at: Type.String(),
    out_dir: Type.String(),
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
