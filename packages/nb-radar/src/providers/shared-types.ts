/**
 * AI 扫榜数据层（Phase 1）平台适配器共享契约镜像。
 *
 * 严格对齐 docs/proposals/ai-rank-radar-data-layer.md 第 4.3、4.5、4.6 节定义：
 * - 纯 TypeScript 类型声明，零 node:* / bun:* / DOM 运行时依赖；
 * - 合入 Phase 1A 公共内核后，可直接将本文件替换为从 `../../contracts` 重导出。
 */

export type PlatformId = "fanqie" | "qidian" | "jjwxc" | "qimao" | "ciweimao" | "sfacg";

export type AcquisitionMode = "direct" | "cdp" | "manual";

export type GenderChannel = "male" | "female" | "mixed";

export type BoardKind = "rank" | "new_rank" | "library_new";

export type SerialStatus = "ongoing" | "completed" | "hiatus" | "unknown";

export type PricingMode = "free" | "vip" | "mixed" | "unknown";

export type PrimaryHeatMetricKey =
    | "read_count"
    | "monthly_tickets"
    | "total_recommend"
    | "favorites"
    | "heat_score"
    | "board_score";

/** 单项能力在各模式下的支持度声明（提案第 4.3 节） */
export type CapabilitySupport =
    | "full"              // 字段完整稳定
    | "partial"           // 部分字段或仅免费范围（如七猫直连缺热度值、仅免费章可读）
    | "cdp_only"          // 直连受 WAF/签名拦截，必须走 Mode B CDP
    | "auth_cdp_only"     // 必须走带用户自有登录态的 Mode B CDP（如已购 VIP 章、刺猬猫间帖）
    | "app_only_skipped"  // 平台仅在原生 App 强签名接口开放，合规跳过
    | "unsupported";      // 平台无此产品形态

export interface DualModeSupport {
    readonly direct: CapabilitySupport;
    readonly cdp: CapabilitySupport;
}

export interface PlatformCapabilities {
    readonly fetchBoards: DualModeSupport;
    readonly fetchNewBookLibrary: DualModeSupport;
    readonly fetchBookDetail: DualModeSupport;
    readonly fetchToc: DualModeSupport;
    readonly fetchChapterContent: DualModeSupport & {
        readonly freeChapter: CapabilitySupport;
        readonly vipPurchasedChapter: "auth_cdp_only" | "unsupported";
        readonly separatesAuthorNote: boolean;
    };
    readonly fetchParagraphComments: DualModeSupport & {
        readonly support: CapabilitySupport;
        readonly hasNativeSegmentId: boolean;
    };
    readonly fetchChapterComments: DualModeSupport & {
        readonly support: CapabilitySupport;
    };
    readonly fetchBookReviews: DualModeSupport & {
        readonly support: CapabilitySupport;
    };
}

export type SkipOrDegradeCode =
    | "cdp_unavailable"
    | "auth_required"
    | "captcha_timeout"
    | "app_only_skipped"
    | "platform_chapter_centric"
    | "partial_missing_heat"
    | "schema_drift"
    | "rate_limited"
    | "network_error";

export interface FetchQualityReport {
    readonly itemCount: number;
    readonly fieldCompleteness: Readonly<Record<string, number>>; // 0..1
    readonly warnings: readonly string[];
}

/** 统一结构化采集结果：允许携带 partial 数据与明确的降级/跳过诊断，绝不静默吞错 */
export type RadarFetchOutcome<T> =
    | {
          readonly status: "ok" | "partial";
          readonly modeUsed: AcquisitionMode;
          readonly degradedFrom?: "direct";
          readonly degradeReason?: SkipOrDegradeCode;
          readonly quality: FetchQualityReport;
          readonly data: T;
      }
    | {
          readonly status: "skipped" | "failed";
          readonly modeAttempted: readonly AcquisitionMode[];
          readonly code: SkipOrDegradeCode;
          readonly message: string;
      };

/** 声明式指标格式化类型，供下游纯展示看板自动格式化数值，无需硬编码平台分支 */
export type MetricFormat =
    | "integer"
    | "compact_wan"
    | "decimal"
    | "ratio"
    | "rank";

/** 声明式指标语义分组 */
export type MetricGroup =
    | "heat"
    | "engagement"
    | "scale"
    | "quality"
    | "position";

export interface MetricDescriptor {
    readonly key: string;
    readonly label: string;
    readonly unit: string;
    readonly format: MetricFormat;
    readonly primary: boolean;
    readonly metricGroup: MetricGroup;
    readonly description?: string;
    readonly nullableInDirectMode?: boolean;
}

/** 榜单与潜力新书书库描述符（对齐提案第 4.5 节 radar_boards 表） */
export interface RadarBoardDescriptor {
    readonly boardId: string;
    readonly platform: PlatformId;
    readonly genderChannel: GenderChannel;
    readonly boardKind: BoardKind;
    readonly boardSlug: string;
    readonly displayName: string;
    readonly primaryMetricKey: PrimaryHeatMetricKey | null;
    readonly perGenreCap: number | null;
    readonly preferredMode: "direct" | "cdp";
    readonly defaultEnabled: boolean;
    readonly sourceUrl: string;
    readonly notes?: string;
}

export type ExtraMetricValue = number | string | boolean | null;

export type ExtraMetricsRecord = Readonly<Record<string, ExtraMetricValue>>;

/** Mode B 浏览器页面求值抽象接口：由内核原生 WebSocket CDP 会话注入 */
export interface CdpEvaluateOptions {
    readonly url: string;
    readonly expression: string;
    readonly awaitPromise?: boolean;
    readonly scrollSteps?: number;
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
}

export type CdpEvaluateOutcome<T = unknown> =
    | {
          readonly ok: true;
          readonly finalUrl: string;
          readonly value: T;
      }
    | {
          readonly ok: false;
          readonly code: "cdp_unavailable" | "captcha_timeout" | "auth_required" | "network_error";
          readonly message: string;
      };

export interface CdpPageEvaluator {
    evaluateJson<T = unknown>(options: CdpEvaluateOptions): Promise<CdpEvaluateOutcome<T>>;
}

export type CommentTargetKind = "paragraph" | "chapter" | "book_review";

export type CommentSampleBucket = "top_liked" | "high_reply_controversial" | "recent";

export type SentimentBucket = "positive" | "mixed" | "negative";

export interface RawCommentToRedact {
    readonly platform: PlatformId;
    readonly rawCommentId: string;
    readonly rawText: string;
    readonly rawCreatedAt?: string | number | null;
}

export interface RedactedCommentFields {
    readonly commentUidHash: string;
    readonly textRedacted: string;
    readonly createdAtBucket: string | null;
}

/** 零 PII 规范化脱敏接口：在解析阶段立即抹除昵称/UID/联系方式并产出 HMAC 去重键 */
export interface CommentPiiRedactor {
    redact(input: RawCommentToRedact): RedactedCommentFields;
}

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface ProviderContext {
    readonly fetch?: FetchLike;
    readonly clock?: () => number;
    readonly signal?: AbortSignal;
    readonly cdp?: CdpPageEvaluator;
    readonly redactor?: CommentPiiRedactor;
    readonly localSalt?: string | Uint8Array;
    readonly proxyUrl?: string | null;
    readonly preferMode?: "auto" | "direct" | "cdp";
    readonly timeoutMs?: number;
}

export interface FetchBoardRequest {
    readonly boardId: string;
    readonly maxPages?: number;
    readonly enrichDetailTopN?: number;
    readonly detailTotalLimit?: number;
    readonly requireDynamicHeat?: boolean;
}

export interface FetchChapterRequest {
    readonly workId: string;
    readonly chapterId: string;
    readonly chapterIndex?: number;
    readonly volumeName?: string;
    readonly isVip?: boolean;
}

export interface FetchParagraphCommentsRequest {
    readonly workId: string;
    readonly chapterId: string;
    readonly topLikedLimit?: number;
    readonly controversialLimit?: number;
}

export interface FetchChapterCommentsRequest {
    readonly workId: string;
    readonly chapterId: string;
    readonly page?: number;
    readonly limit?: number;
}

export interface FetchBookReviewsRequest {
    readonly workId: string;
    readonly page?: number;
    readonly limit?: number;
}

/** 标准化作品详情模型（100% 对齐提案第 4.5 节 radar_works 表列） */
export interface NormalizedWorkDetail {
    readonly workUid: string;
    readonly platform: PlatformId;
    readonly platformWorkId: string;
    readonly canonicalWorkId: string;
    readonly title: string;
    readonly authorRaw: string;
    readonly authorNorm: string;
    readonly genderChannel: GenderChannel;
    readonly mainCategory: string;
    readonly subCategory: string;
    readonly tags: readonly string[];
    readonly stylelabDomain: string | null;
    readonly serialStatus: SerialStatus;
    readonly pricingMode: PricingMode;
    readonly isNonfictionFlag: boolean;
    readonly wordCount: number | null;
    readonly chapterCount: number | null;
    readonly latestChapterTitle: string | null;
    readonly latestPublishedAt: number | null;
    readonly introText: string;
    readonly sourceUrl: string;
    readonly coverUrl: string;
    // 平台专属公开指标（严格分键，无该口径保持 null）：
    readonly readCount: number | null;
    readonly popularityHeat: number | null;
    readonly favorites: number | null;
    readonly monthlyTickets: number | null;
    readonly totalRecommend: number | null;
    readonly nutritionCount: number | null;
    readonly platformScorePts: number | null;
    readonly ratingScore: number | null;
    readonly ratingCount: number | null;
    readonly extraMetrics: ExtraMetricsRecord;
    readonly rightsScope: "private_local_research";
    readonly allowOpenRelease: false;
    readonly capturedAt: number;
}

/** 单条榜单/书库快照项（对齐提案第 4.5 节 radar_rank_snapshots + radar_works 摘要） */
export interface FetchedBoardEntry {
    readonly boardId: string;
    readonly subGenreKey: string;
    readonly workUid: string;
    readonly rankPos: number;
    readonly primaryMetric: number | null;
    readonly wordCountSnap: number | null;
    readonly metricsSnap: ExtraMetricsRecord;
    readonly degradeCode?: SkipOrDegradeCode;
    readonly work: NormalizedWorkDetail;
}

export interface FetchedBoardPayload {
    readonly board: RadarBoardDescriptor;
    readonly capturedAt: number;
    readonly entries: readonly FetchedBoardEntry[];
    readonly excludedNonfictionCount: number;
    readonly metadata?: ExtraMetricsRecord;
}

/** 章节目录项（对齐提案第 4.5 节 radar_chapters 目录列） */
export interface NormalizedChapterTocItem {
    readonly workUid: string;
    readonly chapterId: string;
    readonly volumeName: string;
    readonly chapterIndex: number; // 1-based
    readonly chapterTitle: string;
    readonly isVip: boolean;
    readonly isLocked: boolean;
    readonly publishedAt: number | null;
    readonly wordCountReported: number | null;
    readonly chapterCommentCount: number | null;
    readonly summary?: string;
}

export interface FetchedTocPayload {
    readonly workUid: string;
    readonly platform: PlatformId;
    readonly platformWorkId: string;
    readonly capturedAt: number;
    readonly chapters: readonly NormalizedChapterTocItem[];
}

/** 章节段落锚点与明细（对齐提案第 4.5 节 radar_chapter_paragraphs 表与 nb-stylelab-corpus-v1） */
export interface NormalizedChapterParagraph {
    readonly workUid: string;
    readonly chapterId: string;
    readonly paraIndex: number; // 0-based
    readonly paraId: string;
    readonly charStart: number;
    readonly charEnd: number;
    readonly paraCharLen: number;
    readonly isDialogue: boolean;
    readonly text: string;
    readonly paraSha256: string;
}

/** 一等章节正文与作话物理分离模型（对齐提案第 4.5 节 radar_chapters 表与第 4.6 节 chapters.jsonl） */
export interface FetchedChapterPayload {
    readonly workUid: string;
    readonly platform: PlatformId;
    readonly platformWorkId: string;
    readonly chapterId: string;
    readonly volumeName: string;
    readonly chapterIndex: number; // 1-based
    readonly chapterTitle: string;
    readonly isVip: boolean;
    readonly isLocked: boolean;
    readonly publishedAt: number | null;
    readonly wordCountReported: number | null;
    /** 原样保留段落换行（\n）与原始引号（「」/“”），严禁互转或合并段落 */
    readonly bodyText: string;
    /** 平台 DOM 独立区分的「作者的话/作话/感言」，与 bodyText 物理分离 */
    readonly authorPsText: string | null;
    /** 1 = 请假条/纯感言/锁章说明单章 */
    readonly isAuthorNoteOnly: boolean;
    readonly charCount: number;
    readonly paragraphCount: number;
    readonly chapterCommentCount: number | null;
    readonly contentSha256: string;
    readonly paragraphs: readonly NormalizedChapterParagraph[];
    readonly acquisitionMode: AcquisitionMode;
    readonly capturedAt: number;
}

/** 段落级互动热度与章内归一化信号（对齐提案第 4.5 节 radar_paragraph_comment_stats 表） */
export interface NormalizedParagraphCommentStats {
    readonly workUid: string;
    readonly chapterId: string;
    readonly paraIndex: number;
    readonly paraId: string;
    readonly paraSha256: string;
    readonly commentCount: number;
    readonly totalLikes: number;
    readonly top1Likes: number;
    readonly top3LikesSum: number;
    readonly replyCountSum: number;
    readonly hasAuthorReply: boolean;
    readonly paraCharLen: number;
    readonly commentsPer100Chars: number;
    readonly chapterParaPercentile: number;
    readonly chapterMedianRatio: number;
    readonly capturedAt: number;
}

/** 统一零 PII 脱敏评论采样（对齐提案第 4.5 节 radar_comments 表与第 4.6 节导出规范） */
export interface NormalizedRedactedComment {
    readonly commentUidHash: string;
    readonly workUid: string;
    readonly targetKind: CommentTargetKind;
    readonly chapterId: string | null;
    readonly paraIndex: number | null;
    readonly sampleBucket: CommentSampleBucket;
    readonly textRedacted: string;
    readonly likeCount: number;
    readonly replyCount: number;
    readonly isAuthorReply: boolean;
    readonly rating: number | null;
    readonly sentimentBucket: SentimentBucket | null;
    readonly readerProgressChapters: number | null;
    readonly createdAtBucket: string | null;
    readonly capturedAt: number;
    readonly extraMeta?: ExtraMetricsRecord;
}

export interface FetchedParagraphCommentsPayload {
    readonly workUid: string;
    readonly platform: PlatformId;
    readonly platformWorkId: string;
    readonly chapterId: string;
    readonly capturedAt: number;
    readonly paragraphStats: readonly NormalizedParagraphCommentStats[];
    readonly sampledComments: readonly NormalizedRedactedComment[];
}

export interface FetchedChapterCommentsPayload {
    readonly workUid: string;
    readonly platform: PlatformId;
    readonly platformWorkId: string;
    readonly chapterId: string;
    readonly totalCount: number | null;
    readonly hasMore: boolean;
    readonly capturedAt: number;
    readonly comments: readonly NormalizedRedactedComment[];
}

export interface FetchedBookReviewsPayload {
    readonly workUid: string;
    readonly platform: PlatformId;
    readonly platformWorkId: string;
    readonly totalCount: number | null;
    readonly hasMore: boolean;
    readonly capturedAt: number;
    readonly reviews: readonly NormalizedRedactedComment[];
}

/** 平台统一数据提供者契约（提案第 4.3 节） */
export interface RadarPlatformProvider {
    readonly platform: PlatformId;
    readonly displayName: string;
    readonly primaryHeatMetric: PrimaryHeatMetricKey;
    readonly capabilities: PlatformCapabilities;

    listBoards(): readonly RadarBoardDescriptor[];

    /** 1. 榜单与潜力新书书库采集 */
    fetchBoard(req: FetchBoardRequest, ctx?: ProviderContext): Promise<RadarFetchOutcome<FetchedBoardPayload>>;
    fetchBookDetail(workId: string, ctx?: ProviderContext): Promise<RadarFetchOutcome<NormalizedWorkDetail>>;

    /** 2. 一等正文与三级互动采集（供阅读景、nb-story 拆书与 StyleLab 语料挖掘共用） */
    fetchToc?(workId: string, ctx?: ProviderContext): Promise<RadarFetchOutcome<FetchedTocPayload>>;
    fetchChapterContent?(req: FetchChapterRequest, ctx?: ProviderContext): Promise<RadarFetchOutcome<FetchedChapterPayload>>;
    fetchParagraphComments?(
        req: FetchParagraphCommentsRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedParagraphCommentsPayload>>;
    fetchChapterComments?(
        req: FetchChapterCommentsRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterCommentsPayload>>;
    fetchBookReviews?(
        req: FetchBookReviewsRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBookReviewsPayload>>;
}

/** 统一声明式平台注册描述符，供 RadarSourceRegistry 零耦合挂载 */
export interface RadarSourceRegistration<TOptions = Record<string, unknown>> {
    readonly platform: PlatformId;
    readonly displayName: string;
    readonly homepageUrl: string;
    readonly primaryHeatMetric: PrimaryHeatMetricKey;
    readonly boards: readonly RadarBoardDescriptor[];
    readonly capabilities: PlatformCapabilities;
    readonly metrics: readonly MetricDescriptor[];
    readonly createProvider: (options?: TOptions) => RadarPlatformProvider;
}
