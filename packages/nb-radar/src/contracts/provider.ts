/**
 * 开放数据源提供方运行时契约（`ProviderContext`、`RadarHttpExecutor`、`RadarCdpPageExecutor`、`RadarSourceProvider`）
 * （docs/specs/radar/data-layer.md 输入与前置条件 2、边界与兼容）。
 *
 * 保持零 `node:*` / `bun:*` 类型引用（仅用标准 ES `Uint8Array` 与 `AbortSignal`），
 * 使 `@notnotype/nb-plugin-sdk/radar` 可直接把完整类型打包为独立 `.d.ts` 供第三方插件作者实现。
 */

import type {MetricDescriptor, RadarBoardDescriptor, RadarSourceDeclaration} from "./descriptors";
import type {
    AccessTier,
    ChapterObservationVisibility,
    ChapterParagraph,
    ChapterTocItem,
    FetchedBoardPayload,
    FetchedChapterPayload,
    NormalizedWork,
    RawCommentInput,
} from "./models";
import type {
    AcquisitionMode,
    PlatformCapabilities,
    PlatformId,
    RadarFetchOutcome,
    RadarText,
    ReasonCode,
} from "./primitives";

export interface RadarHttpRequestInit {
    readonly headers?: Readonly<Record<string, string>>;
    readonly encoding?: "utf-8" | "gb18030" | "gbk";
    readonly transport?: "fetch" | "tolerant-tls";
    readonly maxBytes?: number;
    readonly timeoutMs?: number;
    readonly maxRetries?: number;
    readonly signal?: AbortSignal;
    readonly allowedHosts?: readonly string[];
}

export type RadarHttpResult<T> =
    | {
          readonly ok: true;
          readonly status: number;
          readonly finalUrl: string;
          readonly headers: Readonly<Record<string, string>>;
          readonly data: T;
      }
    | {
          readonly ok: false;
          readonly kind: "challenge" | "rate-limited" | "proxy-unsupported" | "http-error" | "network-error" | "cancelled";
          readonly status: number | null;
          readonly message: string;
      };

export interface RadarHttpExecutor {
    getBytes(url: string, options?: RadarHttpRequestInit): Promise<RadarHttpResult<Uint8Array>>;
    getText(url: string, options?: RadarHttpRequestInit): Promise<RadarHttpResult<string>>;
    getJson<T = unknown>(url: string, options?: RadarHttpRequestInit): Promise<RadarHttpResult<T>>;
}

export interface RadarCdpPageSession {
    navigate(url: string, signal?: AbortSignal): Promise<void>;
    evaluateJson<T = unknown>(expression: string, signal?: AbortSignal): Promise<T>;
    activateTab(): Promise<void>;
}

export interface RadarCdpWithPageOptions {
    readonly signal?: AbortSignal;
    readonly unattended?: boolean;
    readonly captchaTimeoutMs?: number;
    readonly captchaPollIntervalMs?: number;
    readonly contentReadySelector?: string;
}

export interface RadarCdpPageExecutor {
    withPage<T>(
        url: string,
        run: (page: RadarCdpPageSession) => Promise<T>,
        options?: RadarCdpWithPageOptions,
    ): Promise<T>;
}

export interface ProviderBudget {
    readonly maxPages: number;
    readonly maxItems: number;
    readonly timeoutMs: number;
    readonly maxCategoriesPerBoard?: number;
    readonly limitPerCategory?: number;
    readonly enrichDetailTopN?: number;
}

export interface ProviderContext {
    /** 走 `nbook.network` 代理选路与每域名礼貌令牌桶的受控请求器。 */
    readonly http: RadarHttpExecutor;
    /** 受管后台标签页执行器（仅在 `allowCdp` 为真且该站本批未熔断时可用）。 */
    readonly cdp?: RadarCdpPageExecutor;
    readonly clock: {
        now(): number;
        timezone(): string;
    };
    readonly signal: AbortSignal;
    readonly budget: ProviderBudget;
    readonly snapshotDate: string;
    readonly allowCdp: boolean;
    readonly unattended?: boolean;
    readonly preferredMode?: AcquisitionMode;
    readonly requireFullMetrics?: boolean;
    reportDiagnostic(code: string, detail?: Readonly<Record<string, unknown>>): void;
}

export interface RawParagraphCommentBundleInput {
    readonly paraIndex: number;
    readonly paraId?: string | null;
    readonly reportedCommentCount?: number;
    /** 仅当源站接口显式返回整段全量总赞数时填入；仅见局部样本赞时保持 `null`（radar.corpus 输出 4）。 */
    readonly reportedTotalLikes?: number | null;
    readonly reportedReplyCountSum?: number;
    readonly hasAuthorReply?: boolean;
    readonly comments?: readonly RawCommentInput[];
}

export interface FetchedChapterCommentsBundle {
    readonly paraCountsVisibility: ChapterObservationVisibility["paraCounts"]["status"];
    readonly paraDetailsVisibility: ChapterObservationVisibility["paraDetails"]["status"];
    readonly chapterCommentsVisibility: ChapterObservationVisibility["chapterComments"]["status"];
    readonly paraSkipReason?: ReasonCode | null;
    readonly countIncludesReplies?: boolean | null;
    readonly totalChapterCommentCount?: number | null;
    readonly chapterComments: readonly RawCommentInput[];
    readonly paragraphBundles: readonly RawParagraphCommentBundleInput[];
}

export interface FetchedBookReviewsBundle {
    readonly visibility: ChapterObservationVisibility["bookReviews"]["status"];
    readonly totalReviewCount?: number | null;
    readonly ratingScale?: number | null;
    readonly reviews: readonly RawCommentInput[];
}

export interface FetchChapterOptions {
    readonly chapterIndex?: number;
    readonly chapterTitle?: string;
    readonly volumeName?: string | null;
    readonly includeVip?: boolean;
    readonly expectedAccessTier?: AccessTier;
}

export interface RadarSourceProvider {
    readonly platform: PlatformId;
    readonly displayName: RadarText;
    readonly homepageUrl?: string;
    readonly primaryHeatMetric: string | null;
    readonly metrics: readonly MetricDescriptor[];
    readonly boards: readonly RadarBoardDescriptor[];
    readonly capabilities: PlatformCapabilities;

    fetchBoard(boardId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<FetchedBoardPayload>>;

    fetchBookDetail?(platformWorkId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<NormalizedWork>>;

    fetchToc?(platformWorkId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<readonly ChapterTocItem[]>>;

    fetchChapterContent?(
        platformWorkId: string,
        chapterId: string,
        options: FetchChapterOptions,
        ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterPayload>>;

    fetchBookReviews?(
        platformWorkId: string,
        options: {readonly limit?: number},
        ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBookReviewsBundle | readonly RawCommentInput[]>>;

    fetchChapterAndParagraphComments?(
        platformWorkId: string,
        chapterId: string,
        paragraphs: readonly ChapterParagraph[],
        ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterCommentsBundle>>;
}

export function toSourceDeclaration(provider: RadarSourceProvider): RadarSourceDeclaration {
    return {
        platform: provider.platform,
        displayName: provider.displayName,
        ...(provider.homepageUrl !== undefined ? {homepageUrl: provider.homepageUrl} : {}),
        primaryHeatMetric: provider.primaryHeatMetric,
        metrics: [...provider.metrics],
        boards: [...provider.boards],
        capabilities: provider.capabilities,
    };
}
