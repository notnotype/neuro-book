/**
 * 数据源提供方（`RadarSourceProvider`）运行时接口与规范化辅助函数（radar.data-layer 输入与前置条件 2、输出 1–4）。
 *
 * 内置五家平台与任意经 `radar.sources` 贡献点注册的第三方插件数据源均实现此统一契约，
 * 核心协调器、SQLite 持久层与统计引擎不依赖任何具体平台分支。
 */

import type {CdpBrowserManager, CdpCaptchaWaitEvent} from "../cdp/client";
import type {
    AcquisitionMode,
    ChapterTocItem,
    FetchedBoardPayload,
    FetchedChapterPayload,
    MetricDescriptor,
    NormalizedWork,
    PlatformCapabilities,
    PlatformId,
    RadarBoardDescriptor,
    RadarFetchOutcome,
    RadarSourceDeclaration,
    RawCommentInput,
} from "../contracts";
import type {RawParagraphCommentBundle} from "../corpus/redaction";
import type {RadarFontCache} from "../fonts/woff1-cff";
import type {DirectHttpClient} from "../http/client";

export interface RadarDiagnosticEntry {
    readonly level: "info" | "warn";
    readonly event: string;
    readonly message: string;
    readonly data: Readonly<Record<string, unknown>>;
}

export interface RadarProviderContext {
    readonly http: DirectHttpClient;
    readonly cdp?: CdpBrowserManager | null;
    readonly fontCache?: RadarFontCache | null;
    readonly snapshotDate: string;
    readonly allowCdp: boolean;
    readonly preferredMode?: AcquisitionMode;
    readonly maxCategoriesPerBoard?: number;
    readonly limitPerCategory?: number;
    readonly libraryPages?: number;
    readonly signal?: AbortSignal;
    readonly onCaptchaWaiting?: (event: CdpCaptchaWaitEvent) => void;
    readonly onCaptchaResolved?: (url: string) => void;
    readonly onDiagnostic?: (entry: RadarDiagnosticEntry) => void;
}

export interface FetchedChapterCommentsBundle {
    readonly chapterComments: readonly RawCommentInput[];
    readonly paragraphBundles: readonly RawParagraphCommentBundle[];
}

export interface RadarSourceProvider {
    readonly platform: PlatformId;
    readonly displayName: string;
    readonly primaryHeatMetric: string | null;
    readonly metrics: readonly MetricDescriptor[];
    readonly boards: readonly RadarBoardDescriptor[];
    readonly capabilities: PlatformCapabilities;

    fetchBoard(boardId: string, ctx: RadarProviderContext): Promise<RadarFetchOutcome<FetchedBoardPayload>>;

    fetchBookDetail?(platformWorkId: string, ctx: RadarProviderContext): Promise<RadarFetchOutcome<NormalizedWork>>;

    fetchToc?(platformWorkId: string, ctx: RadarProviderContext): Promise<RadarFetchOutcome<readonly ChapterTocItem[]>>;

    fetchChapterContent?(
        platformWorkId: string,
        chapterId: string,
        options: {readonly chapterIndex?: number; readonly chapterTitle?: string; readonly volumeName?: string | null; readonly includeVip?: boolean},
        ctx: RadarProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterPayload>>;

    fetchBookReviews?(
        platformWorkId: string,
        options: {readonly limit?: number},
        ctx: RadarProviderContext,
    ): Promise<RadarFetchOutcome<readonly RawCommentInput[]>>;

    fetchChapterAndParagraphComments?(
        platformWorkId: string,
        chapterId: string,
        paragraphs: FetchedChapterPayload["paragraphs"],
        ctx: RadarProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterCommentsBundle>>;
}

export function toSourceDeclaration(provider: RadarSourceProvider): RadarSourceDeclaration {
    return {
        platform: provider.platform,
        displayName: provider.displayName,
        primaryHeatMetric: provider.primaryHeatMetric,
        metrics: [...provider.metrics],
        boards: [...provider.boards],
        capabilities: provider.capabilities,
    };
}
