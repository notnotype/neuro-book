/**
 * `@notnotype/nb-radar` 主入口（后端纯 TypeScript 引擎，不直接导入 `bun:sqlite` 或 `@notnotype/nb-flock`）。
 *
 * 纯合同与 TypeBox Schema 见 `@notnotype/nb-radar/contracts`；
 * Bun SQLite WAL 时序与语料仓储见 `@notnotype/nb-radar/bun-sqlite`。
 */

export * from "./contracts";
export {isRadarError, RadarError} from "./errors";
export {RadarSourceRegistry} from "./registry";
export {
    MAX_CHAPTER_RANGE_PER_CALL,
    RadarCoordinator,
} from "./coordinator";
export type {
    CollectBoardsOptions,
    CollectChaptersOptions,
    CollectChaptersSummary,
    RadarCoordinatorOptions,
    RadarStoragePort,
    StoredPlatformSummary,
} from "./coordinator";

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
    RadarClock,
    RawHttpResponse,
} from "./http/client";
export {evaluateBoardQuality} from "./http/drift";
export type {BoardQualityCheckOptions, BoardQualityResult} from "./http/drift";

export {discoverLocalBrowserExecutable, validateLoopbackCdpEndpoint} from "./cdp/endpoint";
export type {ParsedLoopbackCdpEndpoint} from "./cdp/endpoint";
export {CdpBrowserManager} from "./cdp/client";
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
} from "./manual/parser";
export type {ManualSnapshotInput} from "./manual/parser";

export {
    assertChapterBodySizeWithinLimit,
    buildFetchedChapterPayload,
    cleanChapterHtmlToText,
    decodeHtmlEntitiesPreservingQuotes,
    detectAuthorNoteOnly,
    MAX_CHAPTER_BODY_BYTES,
    splitChapterParagraphs,
} from "./corpus/paragraphs";
export {
    computeParagraphCommentStats,
    ensureLocalSalt,
    hashCommentIdentity,
    inferSentimentBucket,
    MAX_COMMENT_CODEPOINTS,
    redactAndSampleComments,
    redactCommentText,
    toCreatedAtDateBucket,
} from "./corpus/redaction";
export type {RawParagraphCommentBundle, RedactCommentsOptions} from "./corpus/redaction";
export {assertSafeStyleLabExportDir, exportStyleLabCorpus} from "./corpus/stylelab-export";
export type {ExportStyleLabOptions, StyleLabCorpusDataset, StyleLabCorpusSource, StyleLabExportFilter} from "./corpus/stylelab-export";

export {detectNonfictionWork} from "./analytics/nonfiction";
export type {NonfictionDetectionResult} from "./analytics/nonfiction";
export {
    aggregatePlatformOverview,
    computeBoardTrends,
    computeHeatPer10kWords,
    extractTitleGrams,
    INTRO_SNIPPET_MAX_CODEPOINTS,
    OVERVIEW_MARKDOWN_MAX_CHARS,
    samplePlatformWorks,
    truncateIntroSnippet,
} from "./analytics/overview";
export type {AggregateOverviewInput} from "./analytics/overview";

export {toSourceDeclaration} from "./providers/types";
export type {
    FetchedChapterCommentsBundle,
    RadarDiagnosticEntry,
    RadarProviderContext,
    RadarSourceProvider,
} from "./providers/types";
export {createFanqieProvider, FANQIE_CAPABILITIES, FANQIE_METRICS} from "./providers/fanqie";
export type {FanqieProviderOptions} from "./providers/fanqie";
export {createQidianProvider, extractQidianMobilePageData, QIDIAN_CAPABILITIES, QIDIAN_METRICS} from "./providers/qidian";
export type {QidianProviderOptions} from "./providers/qidian";
