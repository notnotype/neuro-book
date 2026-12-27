/**
 * `@notnotype/nb-radar` 主入口（后端纯 TypeScript 引擎，不直接导入 `bun:sqlite` 或 `@notnotype/nb-flock`）。
 *
 * 纯合同与 TypeBox Schema 见 `@notnotype/nb-radar/contracts`；
 * Bun SQLite WAL 时序与语料仓储见 `@notnotype/nb-radar/bun-sqlite`。
 */

export * from "./contracts";
export {isRadarError, RadarError} from "./errors";
export {RadarSourceRegistry} from "./registry";
export type {RadarRegistryChangeListener, RegisteredRadarSource} from "./registry";
export type {RadarStoragePort, StoredPlatformSummary, StyleLabCorpusDataset, StyleLabCorpusSource, StyleLabExportFilter, WorkHistorySummary} from "./storage-port";

export {
    createBuiltinProviders,
    MAX_CHAPTER_RANGE_PER_CALL,
    MAX_DASHBOARD_RPC_FRAME_BYTES,
    RadarCoordinator,
} from "./coordinator";
export type {
    BuiltinProvidersOptions,
    CollectBoardsOptions,
    CollectChaptersOptions,
    CollectChaptersSummary,
    CommitManualSnapshotInput,
    RadarCoordinatorOptions,
} from "./coordinator";

export {computeTargetBoardsHash, RadarDirectScheduler} from "./scheduler";
export type {RadarDirectSchedulerOptions, ScheduledCollectRunner, ScheduleTickResult} from "./scheduler";

export {
    createSystemRadarClock,
    DirectHttpClient,
    isAbortError,
    parseRawHttp1Response,
    rawTlsHttpsGet,
} from "./http/client";
export type {
    DirectHttpClientOptions,
    DirectHttpRequestOptions,
    DirectHttpResult,
    ProxyRouteDecision,
    RadarClock,
    RawHttpResponse,
} from "./http/client";
export {evaluateBoardQuality} from "./http/drift";
export type {BoardQualityCheckOptions, BoardQualityResult} from "./http/drift";

export {discoverLocalBrowserExecutable, validateLoopbackCdpEndpoint} from "./cdp/endpoint";
export type {ParsedLoopbackCdpEndpoint} from "./cdp/endpoint";
export {CdpBrowserManager, parseDevToolsActivePortFile} from "./cdp/client";
export type {
    CdpBrowserManagerOptions,
    CdpCaptchaWaitEvent,
    CdpPageSession,
    CdpSocketLike,
    CdpVersionPayload,
    CdpWithPageOptions,
    SpawnedBrowserHandle,
} from "./cdp/client";

export {FANQIE_CFF_CONTOUR_DICT} from "./fonts/fanqie-seed-dict";
export {
    decodeFanqiePuaText,
    decodeFanqieWoff1Font,
    extractFanqieFontUrlFromHtml,
    extractWoff1GlyphContours,
    FONT_CACHE_MAX_ENTRIES,
    FONT_CACHE_MAX_FILE_BYTES,
    hashContourPath,
    isPuaCodepoint,
    normalizeCffType2CharString,
    RadarFontCache,
    toFanqieWoff1Url,
    verifyFontMappingWithPlaintext,
} from "./fonts/woff1-cff";
export type {DecodedWoff1Font, PuaTextDecodeResult, Woff1GlyphContour} from "./fonts/woff1-cff";
export {
    CMAP_MAX_ENTRIES,
    containsCipherCodepoints,
    decodeQidianWordCount,
    isAllowedQidianFontUrl,
    parseQidianAntiSpiderFont,
    parseSfntCmapTable,
    QIDIAN_FONT_MAX_BYTES,
    stripCipherCodepoints,
} from "./fonts/qidian-ttf";

export {
    deriveManualPlatformWorkId,
    formatLocalDateStamp,
    normalizeAuthorName,
    normalizeSerialStatus,
    parseChineseCountNumber,
    parseManualSnapshot,
    previewManualSnapshot,
} from "./manual/parser";
export type {ManualClaimLookup, ManualSnapshotInput} from "./manual/parser";

export {
    assertChapterBodySizeWithinLimit,
    buildFetchedChapterPayload,
    cleanChapterHtmlToText,
    decodeHtmlEntitiesPreservingQuotes,
    detectAuthorNoteOnly,
    detectAuthorNoteOnlyWithReason,
    detectPaywallOrTruncatedPreview,
    hasUnmappedPuaCodepoints,
    MAX_CHAPTER_BODY_BYTES,
    splitChapterParagraphs,
} from "./corpus/paragraphs";
export type {PaywallDetectionResult} from "./corpus/paragraphs";
export {
    computeParagraphCommentStats,
    CONTROVERSIAL_MIN_REPLIES,
    ensureLocalSalt,
    hashCommentIdentity,
    MAX_COMMENT_CODEPOINTS,
    redactAndSampleComments,
    redactCommentText,
    REDACTION_RULE_VERSION,
    rotateLocalSalt,
    SAMPLING_POLICY_VERSION,
    toCreatedAtDateBucket,
} from "./corpus/redaction";
export type {
    CommentIdentityScope,
    RawParagraphCommentBundle,
} from "./corpus/redaction";
export {
    assertSafeStyleLabExportDir,
    exportStyleLabCorpus,
    previewStyleLabCorpus,
} from "./corpus/stylelab-export";
export type {ExportStyleLabOptions, PreviewStyleLabOptions} from "./corpus/stylelab-export";
export {
    deriveStoryBookId,
    escapeHtmlEntities,
    isStandardStoryHeading,
    normalizeStoryChapterHeading,
    prepareStoryIngestBridge,
    projectChapterToReaderBlocks,
    STORY_BLOCK_PARAGRAPH_OFFSET,
} from "./corpus/bridges";
export type {
    RadarReaderBlock,
    StoryIngestBridgeResult,
    StoryParagraphAlignmentItem,
} from "./corpus/bridges";

export {detectNonfictionWork} from "./analytics/nonfiction";
export type {NonfictionDetectionResult} from "./analytics/nonfiction";
export {
    aggregatePlatformOverview,
    computeBoardTrends,
    computeHeatPer10kWords,
    computeLinearQuantile,
    computeSameAgeChapterEngagement,
    computeTagComboLifts,
    extractTitleGrams,
    INTRO_SNIPPET_DEFAULT_CODEPOINTS,
    INTRO_SNIPPET_MAX_CODEPOINTS,
    OVERVIEW_MARKDOWN_MAX_CHARS,
    samplePlatformWorks,
    TAG_SYNONYM_TABLE_VERSION,
    truncateIntroSnippet,
    VETERAN_CONCENTRATION_NOTE,
} from "./analytics/overview";
export type {
    AggregateOverviewInput,
    ChapterAgeObservationInput,
    SameAgeEngagementReport,
} from "./analytics/overview";

export {toSourceDeclaration} from "./providers/types";
export type {
    FetchChapterOptions,
    FetchedBookReviewsBundle,
    FetchedChapterCommentsBundle,
    ProviderBudget,
    ProviderContext,
    RadarCdpPageExecutor,
    RadarCdpPageSession,
    RadarCdpWithPageOptions,
    RadarDiagnosticEntry,
    RadarHttpExecutor,
    RadarHttpRequestInit,
    RadarHttpResult,
    RadarProviderContext,
    RadarSourceProvider,
    RawParagraphCommentBundleInput,
} from "./providers/types";

export {createFanqieProvider, FANQIE_CAPABILITIES, FANQIE_METRICS} from "./providers/fanqie";
export type {FanqieProviderOptions} from "./providers/fanqie";
export {createQidianProvider, extractQidianMobilePageData, QIDIAN_CAPABILITIES, QIDIAN_METRICS} from "./providers/qidian";
export type {QidianProviderOptions} from "./providers/qidian";
export {
    createJjwxcProvider,
    decodeJjwxcGb18030,
    JJWXC_BOARDS,
    JJWXC_CAPABILITIES,
    JJWXC_METRICS,
    JJWXC_STANDARD_CHANNELS,
    JjwxcProvider,
} from "./providers/jjwxc";
export type {JjwxcProviderOptions} from "./providers/jjwxc";
export {
    createQimaoProvider,
    QIMAO_BOARDS,
    QIMAO_CAPABILITIES,
    QIMAO_METRICS,
    QimaoProvider,
    TolerantHttpError,
    tolerantTlsRequest,
} from "./providers/qimao";
export type {QimaoProviderOptions, TolerantHttpFetcher, TolerantHttpOptions, TolerantHttpResponse} from "./providers/qimao";
export {
    CIWEIMAO_BOARDS,
    CIWEIMAO_CAPABILITIES,
    CIWEIMAO_METRICS,
    CIWEIMAO_RANK_SECTIONS,
    CiweimaoProvider,
    createCiweimaoProvider,
} from "./providers/ciweimao";
export type {CiweimaoProviderOptions} from "./providers/ciweimao";
