/**
 * 起点中文网（`qidian`）三模数据源提供方（docs/specs/radar/data-layer.md 输出 9、12；
 * docs/specs/radar/content-comments-and-corpus.md 输出 1–6）。
 *
 * 核定口径与边界：
 * 1. Mode A（`m.qidian.com` SSR）登记 8 个核心排行子榜（月票榜 `yuepiao` 为 `periodic_monthly` `Asia/Shanghai`
 *    每月 1 日 00:00 清零；畅销榜 `hotsales` 移动端 SSR 为纯名次榜 `primaryMetricKey: null`；另含 `readindex`、
 *    `newfans`、`recom`、`sign`、`newbook`、`newauthor`）；第 9 项 `update` 更新流单独标 `includeInHeatAggregation: false`；
 * 2. Mode B（PC 端 + TTF 字数解码）登记完本榜 `fin`、收藏榜 `collect`、PC 新人签约新书榜 `newsign`（声明与移动 `sign` 的别名防重合双计）
 *    以及 `≤30 万字 · 3 日内更新` 人气书库；
 * 3. 免费章与已购 VIP 章严格前置付费墙校验，物理分离 `content` 与 `authorSay`，保留 `seg_<data-segid>` 原生段锚点。
 */

import type {
    ChapterParagraph,
    ChapterTocItem,
    FetchChapterOptions,
    FetchedBoardPayload,
    FetchedBookReviewsBundle,
    FetchedChapterCommentsBundle,
    FetchedChapterPayload,
    GenderChannel,
    MetricDescriptor,
    NormalizedRankEntry,
    NormalizedWork,
    PlatformCapabilities,
    ProviderContext,
    RadarBoardDescriptor,
    RadarFetchOutcome,
    RadarSourceProvider,
    RawCommentInput,
    RawParagraphCommentBundleInput,
    ReasonCode,
} from "../contracts";
import {detectNonfictionWork} from "../analytics/nonfiction";
import {buildFetchedChapterPayload, cleanChapterHtmlToText} from "../corpus/paragraphs";
import {isRadarError} from "../errors";
import {
    containsCipherCodepoints,
    decodeQidianWordCount,
    isAllowedQidianFontUrl,
    parseQidianAntiSpiderFont,
    QIDIAN_FONT_MAX_BYTES,
    stripCipherCodepoints,
} from "../fonts/qidian-ttf";
import {evaluateBoardQuality} from "../http/drift";
import {normalizeAuthorName, normalizeSerialStatus, parseChineseCountNumber} from "../manual/parser";

const QIDIAN_MOBILE_BASE = "https://m.qidian.com";
const QIDIAN_PC_BASE = "https://www.qidian.com";
const QIDIAN_ALLOWED_HOSTS = [
    "m.qidian.com",
    "www.qidian.com",
    "book.qidian.com",
    "vipreader.qidian.com",
    "qdfepccdn.qidian.com",
] as const;

const MOBILE_UA =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

const SHANGHAI_MONTHLY_RESET = {
    timezone: "Asia/Shanghai",
    dayOfMonth: 1,
    hour: 0,
} as const;

export const QIDIAN_METRICS: readonly MetricDescriptor[] = [
    {
        key: "monthly_tickets",
        label: "月票",
        unit: "票",
        valueKind: "number",
        format: "compact",
        temporalKind: "periodic_monthly",
        higherIsBetter: true,
        precisionKind: "exact",
        primary: true,
        metricGroup: "qidian_yuepiao",
        allowedOps: ["sort", "median", "quantile", "delta_abs", "delta_pct"],
        description: "起点月票榜当月公开月票数（每月 1 日 00:00 Asia/Shanghai 清零）",
    },
    {
        key: "total_recommend",
        label: "总推荐",
        unit: "票",
        valueKind: "number",
        format: "compact",
        temporalKind: "cumulative",
        higherIsBetter: true,
        precisionKind: "exact",
        primary: false,
        metricGroup: "qidian_recommend",
        allowedOps: ["sort", "median", "quantile", "delta_abs", "delta_pct"],
    },
    {
        key: "favorites",
        label: "收藏数",
        unit: "人",
        valueKind: "number",
        format: "compact",
        temporalKind: "rolling_gauge",
        higherIsBetter: true,
        precisionKind: "exact",
        primary: false,
        metricGroup: "qidian_favorites",
        allowedOps: ["sort", "median", "quantile", "delta_abs", "delta_pct"],
    },
    {
        key: "rank_value",
        label: "榜单指标值",
        valueKind: "number",
        format: "compact",
        temporalKind: "rolling_gauge",
        higherIsBetter: true,
        precisionKind: "exact",
        primary: false,
        metricGroup: "qidian_rank_value",
        allowedOps: ["sort", "median", "quantile", "delta_abs", "delta_pct"],
    },
];

export const QIDIAN_CAPABILITIES: PlatformCapabilities = {
    boards: "full",
    newBookLibrary: "cdp-only",
    bookDetail: "full",
    toc: "full",
    freeChapterContent: "full",
    vipChapterContent: "auth-cdp-only",
    bookReviews: "cdp-only",
    chapterComments: "auth-cdp-only",
    paragraphComments: "auth-cdp-only",
    separatesAuthorNote: true,
    hasNativeSegmentId: true,
};

interface QidianBoardSpec {
    readonly descriptor: RadarBoardDescriptor;
    readonly mobilePath: string | null;
    readonly pcUrl: string;
    readonly isLibrary?: boolean;
}

const QIDIAN_BOARD_SPECS: readonly QidianBoardSpec[] = [
    {
        descriptor: {
            boardId: "qidian:male:yuepiao",
            platform: "qidian",
            aliases: ["qidian:yuepiao"],
            displayName: "月票榜",
            endpointKind: "mobile",
            boardKind: "rank",
            genderChannel: "male",
            metricGroup: "qidian_yuepiao",
            primaryMetricKey: "monthly_tickets",
            requiredFields: ["title", "mainCategory"],
            optionalFields: ["monthly_tickets"],
            periodKind: "monthly_reset",
            resetRule: SHANGHAI_MONTHLY_RESET,
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            preferredMode: "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://m.qidian.com/rank/yuepiao/",
            descriptorVersion: 2,
        },
        mobilePath: "/rank/yuepiao/",
        pcUrl: "https://www.qidian.com/rank/yuepiao/",
    },
    {
        descriptor: {
            boardId: "qidian:male:hotsales",
            platform: "qidian",
            aliases: ["qidian:hotsales"],
            displayName: "畅销榜",
            endpointKind: "mobile",
            boardKind: "rank",
            genderChannel: "male",
            metricGroup: "qidian_hotsales_rank",
            primaryMetricKey: null,
            requiredFields: ["title", "mainCategory"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            preferredMode: "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://m.qidian.com/rank/hotsales/",
            descriptorVersion: 2,
        },
        mobilePath: "/rank/hotsales/",
        pcUrl: "https://www.qidian.com/rank/hotsales/",
    },
    {
        descriptor: {
            boardId: "qidian:male:sign",
            platform: "qidian",
            aliases: ["qidian:signnewbook"],
            displayName: "签约作者新书榜",
            endpointKind: "mobile",
            boardKind: "new_rank",
            referenceMainBoardId: "qidian:male:yuepiao",
            genderChannel: "male",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            requiredFields: ["title", "mainCategory"],
            optionalFields: ["rank_value"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            preferredMode: "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://m.qidian.com/rank/sign/",
            descriptorVersion: 2,
        },
        mobilePath: "/rank/sign/",
        pcUrl: "https://www.qidian.com/rank/signnewbook/",
    },
    {
        descriptor: {
            boardId: "qidian:male:newbook",
            platform: "qidian",
            aliases: ["qidian:pubnewbook"],
            displayName: "公众作者新书榜",
            endpointKind: "mobile",
            boardKind: "new_rank",
            referenceMainBoardId: "qidian:male:yuepiao",
            genderChannel: "male",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            requiredFields: ["title", "mainCategory"],
            optionalFields: ["rank_value"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            preferredMode: "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://m.qidian.com/rank/newbook/",
            descriptorVersion: 2,
        },
        mobilePath: "/rank/newbook/",
        pcUrl: "https://www.qidian.com/rank/pubnewbook/",
    },
    {
        descriptor: {
            boardId: "qidian:male:newauthor",
            platform: "qidian",
            aliases: ["qidian:newauthor"],
            displayName: "新人作者新书榜",
            endpointKind: "mobile",
            boardKind: "rookie_author_rank",
            referenceMainBoardId: "qidian:male:yuepiao",
            genderChannel: "male",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            requiredFields: ["title", "mainCategory"],
            optionalFields: ["rank_value"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            preferredMode: "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://m.qidian.com/rank/newauthor/",
            descriptorVersion: 2,
        },
        mobilePath: "/rank/newauthor/",
        pcUrl: "https://www.qidian.com/rank/newauthor/",
    },
    {
        descriptor: {
            boardId: "qidian:male:recom",
            platform: "qidian",
            aliases: ["qidian:recom"],
            displayName: "推荐榜",
            endpointKind: "mobile",
            boardKind: "rank",
            genderChannel: "male",
            metricGroup: "qidian_recommend",
            primaryMetricKey: "total_recommend",
            requiredFields: ["title", "mainCategory"],
            optionalFields: ["total_recommend"],
            periodKind: "weekly_reset",
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            preferredMode: "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://m.qidian.com/rank/rec/",
            descriptorVersion: 2,
        },
        mobilePath: "/rank/rec/",
        pcUrl: "https://www.qidian.com/rank/recom/",
    },
    {
        descriptor: {
            boardId: "qidian:male:readindex",
            platform: "qidian",
            aliases: ["qidian:readindex"],
            displayName: "阅读指数榜",
            endpointKind: "mobile",
            boardKind: "rank",
            genderChannel: "male",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            requiredFields: ["title", "mainCategory"],
            optionalFields: ["rank_value"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            preferredMode: "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://m.qidian.com/rank/readindex/",
            descriptorVersion: 2,
        },
        mobilePath: "/rank/readindex/",
        pcUrl: "https://www.qidian.com/rank/readindex/",
    },
    {
        descriptor: {
            boardId: "qidian:male:newfans",
            platform: "qidian",
            aliases: ["qidian:newfans"],
            displayName: "书友粉丝榜",
            endpointKind: "mobile",
            boardKind: "rank",
            genderChannel: "male",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            requiredFields: ["title", "mainCategory"],
            optionalFields: ["rank_value"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            preferredMode: "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://m.qidian.com/rank/newfans/",
            descriptorVersion: 2,
        },
        mobilePath: "/rank/newfans/",
        pcUrl: "https://www.qidian.com/rank/newfans/",
    },
    {
        descriptor: {
            boardId: "qidian:male:update",
            platform: "qidian",
            aliases: ["qidian:update"],
            displayName: "实时更新流",
            endpointKind: "mobile",
            boardKind: "rank",
            genderChannel: "male",
            metricGroup: "qidian_update_stream",
            primaryMetricKey: null,
            requiredFields: ["title", "mainCategory"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            preferredMode: "direct",
            fallbackMode: "cdp",
            includeInHeatAggregation: false,
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://m.qidian.com/rank/update/",
            descriptorVersion: 2,
        },
        mobilePath: "/rank/update/",
        pcUrl: "https://www.qidian.com/rank/yuepiao/",
    },
    {
        descriptor: {
            boardId: "qidian:male:fin",
            platform: "qidian",
            aliases: ["qidian:fin"],
            displayName: "完本榜",
            endpointKind: "pc",
            boardKind: "finished_rank",
            genderChannel: "male",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            requiredFields: ["title", "mainCategory"],
            optionalFields: ["rank_value"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            preferredMode: "cdp",
            fallbackMode: null,
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://www.qidian.com/rank/fin/",
            descriptorVersion: 2,
        },
        mobilePath: null,
        pcUrl: "https://www.qidian.com/rank/fin/",
    },
    {
        descriptor: {
            boardId: "qidian:male:collect",
            platform: "qidian",
            aliases: ["qidian:collect"],
            displayName: "收藏榜",
            endpointKind: "pc",
            boardKind: "rank",
            genderChannel: "male",
            metricGroup: "qidian_favorites",
            primaryMetricKey: "favorites",
            requiredFields: ["title", "mainCategory"],
            optionalFields: ["favorites"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            preferredMode: "cdp",
            fallbackMode: null,
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://www.qidian.com/rank/collect/",
            descriptorVersion: 2,
        },
        mobilePath: null,
        pcUrl: "https://www.qidian.com/rank/collect/",
    },
    {
        descriptor: {
            boardId: "qidian:male:newsign",
            platform: "qidian",
            aliases: ["qidian:newsign", "qidian:male:sign"],
            displayName: "PC新人签约新书榜",
            endpointKind: "pc",
            boardKind: "rookie_author_rank",
            referenceMainBoardId: "qidian:male:yuepiao",
            genderChannel: "male",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            requiredFields: ["title", "mainCategory"],
            optionalFields: ["rank_value"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            preferredMode: "cdp",
            fallbackMode: null,
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://www.qidian.com/rank/newsign/",
            descriptorVersion: 2,
        },
        mobilePath: null,
        pcUrl: "https://www.qidian.com/rank/newsign/",
    },
    {
        descriptor: {
            boardId: "qidian:male:library_300k",
            platform: "qidian",
            aliases: ["qidian:male_library_300k"],
            displayName: "男频连载·3日更新·≤30万字人气书库",
            endpointKind: "pc",
            boardKind: "library_new",
            referenceMainBoardId: "qidian:male:yuepiao",
            genderChannel: "male",
            metricGroup: "qidian_library",
            primaryMetricKey: null,
            requiredFields: ["title", "mainCategory"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 20,
            perGenreCap: null,
            eligibilityNote: "连载中·3日内更新·≤30万字·人气排序",
            preferredMode: "cdp",
            fallbackMode: null,
            authLoginUrl: "https://passport.yuewen.com/",
            sourceUrl: "https://www.qidian.com/all/action0-size1-update1/",
            descriptorVersion: 2,
        },
        mobilePath: null,
        pcUrl: "https://www.qidian.com/all/action0-size1-update1/",
        isLibrary: true,
    },
];

export const QIDIAN_BOARDS: readonly RadarBoardDescriptor[] = QIDIAN_BOARD_SPECS.map((s) => s.descriptor);

export interface QidianProviderOptions {
    readonly mobileBaseUrl?: string;
    readonly pcBaseUrl?: string;
}

export function extractQidianMobilePageData(html: string): Record<string, unknown> | null {
    const match = /<script[^>]+id=["']vite-plugin-ssr_pageContext["'][^>]*>([\s\S]*?)<\/script>/iu.exec(html);
    if (match === null) return null;
    try {
        const parsed = JSON.parse(match[1]!) as {
            readonly pageContext?: {
                readonly pageProps?: {
                    readonly pageData?: Record<string, unknown>;
                };
            };
        };
        return parsed.pageContext?.pageProps?.pageData ?? null;
    } catch {
        return null;
    }
}

function mapHttpKindToReason(kind: "challenge" | "rate-limited" | "proxy-unsupported" | "http-error" | "network-error" | "cancelled"): ReasonCode | null {
    switch (kind) {
        case "cancelled":
            return null;
        case "rate-limited":
            return "rate-limited";
        case "proxy-unsupported":
            return "proxy-unsupported";
        default:
            return "network-error";
    }
}

export function createQidianProvider(options: QidianProviderOptions = {}): RadarSourceProvider {
    const mobileBase = (options.mobileBaseUrl ?? QIDIAN_MOBILE_BASE).replace(/\/$/u, "");
    const pcBase = (options.pcBaseUrl ?? QIDIAN_PC_BASE).replace(/\/$/u, "");
    const allowedHosts = [...new Set([
        ...QIDIAN_ALLOWED_HOSTS,
        new URL(mobileBase).hostname,
        new URL(pcBase).hostname,
    ])];

    const ttfFontCache = new Map<string, Promise<Map<number, string> | null>>();

    const findSpec = (boardId: string): QidianBoardSpec | undefined =>
        QIDIAN_BOARD_SPECS.find(
            (s) => s.descriptor.boardId === boardId || s.descriptor.aliases?.includes(boardId) === true,
        );

    const loadQidianTtfDigitMap = (fontUrl: string, ctx: ProviderContext): Promise<Map<number, string> | null> => {
        if (!isAllowedQidianFontUrl(fontUrl)) {
            return Promise.resolve(null);
        }
        const existing = ttfFontCache.get(fontUrl);
        if (existing !== undefined) return existing;

        const task = (async () => {
            const res = await ctx.http.getBytes(fontUrl, {
                headers: {Referer: `${pcBase}/`},
                maxBytes: QIDIAN_FONT_MAX_BYTES,
                allowedHosts,
                signal: ctx.signal,
            });
            if (!res.ok) return null;
            try {
                return parseQidianAntiSpiderFont(res.data);
            } catch (err) {
                ctx.reportDiagnostic("radar.qidian-font-failed", {
                    fontUrl,
                    error: err instanceof Error ? err.message : String(err),
                });
                return null;
            }
        })();
        ttfFontCache.set(fontUrl, task);
        return task;
    };

    const provider: RadarSourceProvider = {
        platform: "qidian",
        displayName: "起点中文网",
        homepageUrl: QIDIAN_PC_BASE,
        primaryHeatMetric: "monthly_tickets",
        metrics: QIDIAN_METRICS,
        boards: QIDIAN_BOARDS,
        capabilities: QIDIAN_CAPABILITIES,

        async fetchBoard(boardId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
            const spec = findSpec(boardId);
            if (spec === undefined) {
                return {status: "failed", code: "schema-drift", message: `unknown Qidian boardId "${boardId}"`, retryableWithCdp: false};
            }

            if (spec.isLibrary === true) {
                return fetchQidianLibraryViaCdp(spec, pcBase, loadQidianTtfDigitMap, ctx);
            }
            if (spec.mobilePath === null || ctx.preferredMode === "cdp") {
                return fetchQidianPcRankViaCdp(spec, pcBase, ctx);
            }

            const url = `${mobileBase}${spec.mobilePath}`;
            const htmlRes = await ctx.http.getText(url, {
                headers: {"User-Agent": MOBILE_UA, Referer: `${mobileBase}/`},
                allowedHosts,
                signal: ctx.signal,
            });
            if (!htmlRes.ok) {
                if (htmlRes.kind === "cancelled") {
                    return {status: "cancelled", code: null, message: htmlRes.message, retryableWithCdp: false};
                }
                return {
                    status: "failed",
                    code: mapHttpKindToReason(htmlRes.kind),
                    message: htmlRes.message,
                    retryableWithCdp: htmlRes.kind === "challenge" || htmlRes.kind === "http-error",
                };
            }

            const pageData = extractQidianMobilePageData(htmlRes.data);
            const records = Array.isArray(pageData?.records) ? pageData!.records : [];
            const entries: NormalizedRankEntry[] = [];

            for (let idx = 0; idx < records.length; idx += 1) {
                const raw = records[idx];
                if (typeof raw !== "object" || raw === null) continue;
                const entry = normalizeQidianMobileRankRecord(
                    raw as Record<string, unknown>,
                    idx + 1,
                    spec.descriptor,
                    mobileBase,
                );
                if (entry !== null) entries.push(entry);
            }

            const quality = evaluateBoardQuality(entries, {board: spec.descriptor});
            if (!quality.ok) {
                return {
                    status: "failed",
                    code: quality.code,
                    message: `Qidian mobile SSR quality check failed: ${quality.reason}`,
                    retryableWithCdp: true,
                };
            }

            return {
                status: "ok",
                modeUsed: "direct",
                data: {
                    boardId: spec.descriptor.boardId,
                    platform: "qidian",
                    snapshotDate: ctx.snapshotDate,
                    plannedDepth: spec.descriptor.plannedDepth ?? entries.length,
                    coveredDepth: entries.length,
                    entries,
                    sourceUrl: url,
                },
                warnings: quality.warnings,
            };
        },

        async fetchBookDetail(platformWorkId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<NormalizedWork>> {
            const url = `${mobileBase}/book/${encodeURIComponent(platformWorkId)}/`;
            const htmlRes = await ctx.http.getText(url, {
                headers: {"User-Agent": MOBILE_UA, Referer: `${mobileBase}/`},
                allowedHosts,
                signal: ctx.signal,
            });
            if (!htmlRes.ok) {
                if (htmlRes.kind === "cancelled") {
                    return {status: "cancelled", code: null, message: htmlRes.message, retryableWithCdp: false};
                }
                return {
                    status: "failed",
                    code: mapHttpKindToReason(htmlRes.kind),
                    message: htmlRes.message,
                    retryableWithCdp: true,
                };
            }

            const pageData = extractQidianMobilePageData(htmlRes.data);
            const bookInfo = typeof pageData?.bookInfo === "object" && pageData.bookInfo !== null
                ? (pageData.bookInfo as Record<string, unknown>)
                : null;
            if (bookInfo === null) {
                return {status: "failed", code: "schema-drift", message: "Qidian mobile book detail missing bookInfo", retryableWithCdp: true};
            }

            const title = stripCipherCodepoints(String(bookInfo.bName ?? bookInfo.bookName ?? "").trim());
            if (title === "") {
                return {status: "failed", code: "schema-drift", message: "Qidian mobile book detail missing title", retryableWithCdp: true};
            }
            const authorRaw = stripCipherCodepoints(String(bookInfo.bAuth ?? bookInfo.author ?? "").trim());
            const authorInfo = typeof pageData?.authorInfo === "object" && pageData.authorInfo !== null
                ? (pageData.authorInfo as Record<string, unknown>)
                : null;
            const authorTier = typeof authorInfo?.authorLevel === "string" && authorInfo.authorLevel.trim() !== ""
                ? stripCipherCodepoints(authorInfo.authorLevel.trim())
                : null;
            const authorIdRaw = bookInfo.authorId ?? authorInfo?.authorId;
            const platformAuthorId = authorIdRaw !== undefined && authorIdRaw !== null && String(authorIdRaw).trim() !== ""
                ? String(authorIdRaw).trim()
                : null;
            const authorBookCnt = typeof authorInfo?.bookCnt === "number" && authorInfo.bookCnt > 0
                ? Math.trunc(authorInfo.bookCnt)
                : null;

            const mainCategory = stripCipherCodepoints(String(bookInfo.cat ?? bookInfo.chanName ?? "").trim());
            const subCategory = stripCipherCodepoints(String(bookInfo.subCat ?? bookInfo.subCateName ?? "").trim());
            const rawTags = Array.isArray(bookInfo.bookTag)
                ? bookInfo.bookTag
                : Array.isArray(bookInfo.tags)
                    ? bookInfo.tags
                    : [];
            const tags = rawTags
                .map((t) => (typeof t === "string" ? t : typeof t === "object" && t !== null ? String((t as Record<string, unknown>).tagName ?? "") : ""))
                .map(stripCipherCodepoints)
                .filter(Boolean);

            const honorBadges = Array.isArray(pageData?.honorList)
                ? pageData!.honorList
                      .map((h) => (typeof h === "string" ? h : typeof h === "object" && h !== null ? String((h as Record<string, unknown>).title ?? "") : ""))
                      .map(stripCipherCodepoints)
                      .filter(Boolean)
                      .slice(0, 16)
                : [];

            const wordCount = parseChineseCountNumber(bookInfo.cnt ?? bookInfo.wordsCnt);
            const totalRecommend = parseChineseCountNumber(bookInfo.recomAll ?? (pageData?.recTicketInfo as Record<string, unknown> | undefined)?.recCnt);
            const monthlyTickets = parseChineseCountNumber((pageData?.monthTicketInfo as Record<string, unknown> | undefined)?.monthTicketCnt);
            const favorites = parseChineseCountNumber(bookInfo.collectCnt ?? bookInfo.favCnt);
            const introText = stripCipherCodepoints(cleanChapterHtmlToText(String(bookInfo.desc ?? ""))).slice(0, 2000);
            const genderChannel: GenderChannel = pageData?.gender === "female" || pageData?.gender === "mm" ? "female" : "male";

            const extraMetrics: Record<string, number | string | boolean | null> = {};
            if (monthlyTickets !== null) extraMetrics.monthly_tickets = monthlyTickets;
            if (totalRecommend !== null) extraMetrics.total_recommend = totalRecommend;
            if (favorites !== null) extraMetrics.favorites = favorites;

            const nonfic = detectNonfictionWork({title, introText, authorRaw, mainCategory});

            const work: NormalizedWork = {
                workUid: `qidian:${platformWorkId}`,
                platform: "qidian",
                platformWorkId,
                canonicalWorkId: `qidian:${platformWorkId}`,
                title,
                authorRaw,
                authorNorm: normalizeAuthorName(authorRaw),
                platformAuthorId,
                authorTier,
                authorWorkCount: authorBookCnt,
                authorWorkCountBasis: authorBookCnt !== null ? "platform-reported" : null,
                genderChannel,
                mainCategory,
                subCategory,
                tags,
                honorBadges,
                stylelabDomain: null,
                serialStatus: normalizeSerialStatus(bookInfo.bookStatus ?? bookInfo.state),
                wordCount,
                chapterCount: typeof pageData?.cTCnt === "number" ? Math.trunc(pageData.cTCnt) : null,
                introText,
                coverUrl: null,
                sourceUrl: url,
                latestChapterTitle: typeof (pageData?.updInfo as Record<string, unknown> | undefined)?.updChapterName === "string"
                    ? stripCipherCodepoints(String((pageData!.updInfo as Record<string, unknown>).updChapterName))
                    : null,
                latestUpdatedAt: null,
                isNonfictionFlag: nonfic.isNonfiction,
                primaryMetricKey: monthlyTickets !== null ? "monthly_tickets" : (favorites !== null ? "favorites" : null),
                primaryMetricValue: monthlyTickets ?? favorites ?? null,
                extraMetrics,
            };

            return {status: "ok", modeUsed: "direct", data: work, warnings: []};
        },

        async fetchToc(platformWorkId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<readonly ChapterTocItem[]>> {
            const url = `${mobileBase}/book/${encodeURIComponent(platformWorkId)}/catalog/`;
            const htmlRes = await ctx.http.getText(url, {
                headers: {"User-Agent": MOBILE_UA, Referer: `${mobileBase}/book/${encodeURIComponent(platformWorkId)}/`},
                allowedHosts,
                signal: ctx.signal,
            });
            if (!htmlRes.ok) {
                if (htmlRes.kind === "cancelled") {
                    return {status: "cancelled", code: null, message: htmlRes.message, retryableWithCdp: false};
                }
                return {
                    status: "failed",
                    code: mapHttpKindToReason(htmlRes.kind),
                    message: htmlRes.message,
                    retryableWithCdp: true,
                };
            }

            const pageData = extractQidianMobilePageData(htmlRes.data);
            const volumes = Array.isArray(pageData?.vs) ? pageData!.vs : [];
            const items: ChapterTocItem[] = [];
            let seq = 1;

            for (const vol of volumes) {
                if (typeof vol !== "object" || vol === null) continue;
                const vObj = vol as Record<string, unknown>;
                const volumeName = typeof vObj.vN === "string" && vObj.vN.trim() !== "" ? stripCipherCodepoints(vObj.vN) : null;
                const chapters = Array.isArray(vObj.cs) ? vObj.cs : [];
                for (const ch of chapters) {
                    if (typeof ch !== "object" || ch === null) continue;
                    const cObj = ch as Record<string, unknown>;
                    const chapterId = String(cObj.id ?? cObj.cId ?? "").trim();
                    const chapterTitle = stripCipherCodepoints(String(cObj.cN ?? cObj.title ?? "").trim());
                    if (chapterId === "" || chapterTitle === "") continue;
                    const isVip = cObj.sS === 0 || cObj.vS === 1 || cObj.isVip === true;
                    items.push({
                        chapterId,
                        chapterIndex: seq,
                        volumeName,
                        chapterTitle,
                        isVip,
                        publishedAt: typeof cObj.uT === "string" ? cObj.uT.trim() : null,
                        wordCount: typeof cObj.cnt === "number" ? Math.trunc(cObj.cnt) : parseChineseCountNumber(cObj.cnt),
                        sourceUrl: `${mobileBase}/chapter/${encodeURIComponent(platformWorkId)}/${encodeURIComponent(chapterId)}/`,
                    });
                    seq += 1;
                }
            }

            if (items.length === 0) {
                return {status: "failed", code: "schema-drift", message: "Qidian catalog SSR returned 0 chapters", retryableWithCdp: true};
            }
            return {status: "ok", modeUsed: "direct", data: items, warnings: []};
        },

        async fetchChapterContent(
            platformWorkId: string,
            chapterId: string,
            chapterOpts: FetchChapterOptions,
            ctx: ProviderContext,
        ): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
            const mobileUrl = `${mobileBase}/chapter/${encodeURIComponent(platformWorkId)}/${encodeURIComponent(chapterId)}/`;

            if (ctx.preferredMode !== "cdp") {
                const htmlRes = await ctx.http.getText(mobileUrl, {
                    headers: {"User-Agent": MOBILE_UA, Referer: `${mobileBase}/book/${encodeURIComponent(platformWorkId)}/`},
                    allowedHosts,
                    signal: ctx.signal,
                });

                if (htmlRes.ok) {
                    const pageData = extractQidianMobilePageData(htmlRes.data);
                    const chapterInfo = typeof pageData?.chapterInfo === "object" && pageData.chapterInfo !== null
                        ? (pageData.chapterInfo as Record<string, unknown>)
                        : null;

                    if (chapterInfo !== null) {
                        const isVip = chapterInfo.vipStatus === 1 || chapterInfo.isVip === 1 || chapterInfo.isVip === true;
                        const isBought = chapterInfo.isBuy === 1 || chapterInfo.isBuy === true || !isVip;

                        if (isVip && !isBought) {
                            if (chapterOpts.includeVip === true && ctx.allowCdp && ctx.cdp !== undefined) {
                                return fetchQidianChapterViaCdp(platformWorkId, chapterId, chapterOpts, pcBase, ctx, "direct");
                            }
                            return {
                                status: "skipped",
                                code: "auth-required",
                                message: "VIP chapter is locked; requires logged-in & purchased Chrome CDP session",
                                retryableWithCdp: true,
                            };
                        }

                        const rawContentHtml = String(chapterInfo.content ?? "");
                        const rawAuthorSayHtml = String(chapterInfo.authorSay ?? "");
                        const bodyText = cleanChapterHtmlToText(rawContentHtml);
                        const authorPsText = cleanChapterHtmlToText(rawAuthorSayHtml);

                        if (bodyText !== "" || authorPsText !== "") {
                            try {
                                const capturedAt = new Date(ctx.clock.now()).toISOString();
                                const payload = buildFetchedChapterPayload({
                                    workUid: `qidian:${platformWorkId}`,
                                    chapterId,
                                    chapterIndex: chapterOpts.chapterIndex ?? 1,
                                    volumeName: chapterOpts.volumeName ?? null,
                                    chapterTitle: stripCipherCodepoints(
                                        chapterOpts.chapterTitle ??
                                        (typeof chapterInfo.chapterName === "string" ? chapterInfo.chapterName : `第${String(chapterOpts.chapterIndex ?? 1)}章`),
                                    ),
                                    isVip,
                                    rawHtml: `${htmlRes.data}\n${rawContentHtml}`,
                                    accessTier: isVip ? "vip_purchased_cdp" : "public_free",
                                    publishedAt: typeof chapterInfo.updateTime === "string" ? chapterInfo.updateTime : null,
                                    bodyText,
                                    authorPsText: authorPsText !== "" ? authorPsText : null,
                                    authorNoteSeparation: "native_dom",
                                    capturedAt,
                                });
                                return {status: "ok", modeUsed: "direct", data: payload, warnings: []};
                            } catch (err) {
                                if (isRadarError(err, "auth-required")) {
                                    if (chapterOpts.includeVip === true && ctx.allowCdp && ctx.cdp !== undefined) {
                                        return fetchQidianChapterViaCdp(platformWorkId, chapterId, chapterOpts, pcBase, ctx, "direct");
                                    }
                                    return {status: "skipped", code: "auth-required", message: err.message, retryableWithCdp: true};
                                }
                                throw err;
                            }
                        }
                    }
                }
            }

            if (ctx.allowCdp && ctx.cdp !== undefined) {
                return fetchQidianChapterViaCdp(
                    platformWorkId,
                    chapterId,
                    chapterOpts,
                    pcBase,
                    ctx,
                    ctx.preferredMode === "cdp" ? undefined : "direct",
                );
            }

            return {
                status: "skipped",
                code: "auth-required",
                message: "chapter content unavailable via direct SSR and CDP is disabled",
                retryableWithCdp: true,
            };
        },

        async fetchBookReviews(
            platformWorkId: string,
            reviewOpts: {readonly limit?: number},
            ctx: ProviderContext,
        ): Promise<RadarFetchOutcome<FetchedBookReviewsBundle>> {
            if (!ctx.allowCdp || ctx.cdp === undefined) {
                return {
                    status: "skipped",
                    code: "cdp-unavailable",
                    message: "Qidian book reviews require Chrome CDP (Mode B)",
                    retryableWithCdp: true,
                };
            }
            const limit = Math.min(30, Math.max(1, reviewOpts.limit ?? 15));
            const bookUrl = `${pcBase}/book/${encodeURIComponent(platformWorkId)}/`;

            try {
                const reviews = await ctx.cdp.withPage(
                    bookUrl,
                    async (page) => {
                        return page.evaluateJson<readonly RawCommentInput[]>(
                            `JSON.stringify((function(){
                                var rows = Array.from(document.querySelectorAll('.comment-item, .discuss-item, [data-review-id]')).slice(0, ${String(limit)});
                                return rows.map(function(el, idx){
                                    var id = el.getAttribute('data-review-id') || el.getAttribute('data-id') || ('rev_' + idx);
                                    var txtEl = el.querySelector('.comment-content, .discuss-content, p');
                                    var likeEl = el.querySelector('.like-count, .praise, [class*="like"]');
                                    var replyEl = el.querySelector('.reply-count, [class*="reply"]');
                                    var timeEl = el.querySelector('.time, [class*="time"], [class*="date"]');
                                    var progEl = el.querySelector('[class*="progress"], [class*="read-status"]');
                                    var progMatch = progEl ? String(progEl.textContent || '').match(/(\\d+)\\s*章/) : null;
                                    return {
                                        rawCommentId: String(id),
                                        level: "book_review",
                                        text: txtEl ? String(txtEl.textContent || '').trim() : '',
                                        likeCount: likeEl ? (parseInt(String(likeEl.textContent || '').replace(/\\D+/g, ''), 10) || 0) : 0,
                                        replyCount: replyEl ? (parseInt(String(replyEl.textContent || '').replace(/\\D+/g, ''), 10) || 0) : 0,
                                        readerProgressChapters: progMatch ? parseInt(progMatch[1], 10) : null,
                                        createdAt: timeEl ? String(timeEl.textContent || '').trim() : null
                                    };
                                }).filter(function(r){ return r.text.length > 0; });
                            })())`,
                            ctx.signal,
                        );
                    },
                    {
                        signal: ctx.signal,
                        unattended: ctx.unattended,
                    },
                );
                return {
                    status: "ok",
                    modeUsed: "cdp",
                    data: {
                        visibility: "partial",
                        ratingScale: null,
                        reviews,
                    },
                    warnings: [],
                };
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                const code: ReasonCode = /captcha/iu.test(msg) ? "captcha-timeout" : /cdp/iu.test(msg) ? "cdp-unavailable" : "network-error";
                return {
                    status: code === "network-error" ? "failed" : "skipped",
                    code,
                    message: msg,
                    retryableWithCdp: false,
                };
            }
        },

        async fetchChapterAndParagraphComments(
            platformWorkId: string,
            chapterId: string,
            paragraphs: readonly ChapterParagraph[],
            ctx: ProviderContext,
        ): Promise<RadarFetchOutcome<FetchedChapterCommentsBundle>> {
            if (!ctx.allowCdp || ctx.cdp === undefined) {
                return {
                    status: "skipped",
                    code: "cdp-unavailable",
                    message: "Qidian paragraph comments (本章说) require Chrome CDP (Mode B)",
                    retryableWithCdp: true,
                };
            }

            const chapterUrl = `${pcBase}/chapter/${encodeURIComponent(platformWorkId)}/${encodeURIComponent(chapterId)}/`;
            try {
                const extracted = await ctx.cdp.withPage(
                    chapterUrl,
                    async (page) => {
                        return page.evaluateJson<{
                            readonly enumeratedAllSegments?: boolean;
                            readonly countBadgeObserved?: boolean;
                            readonly chapterComments: readonly RawCommentInput[];
                            readonly paragraphBundles: readonly RawParagraphCommentBundleInput[];
                        }>(
                            `JSON.stringify((function(){
                                if (typeof window.__NBOOK_QD_REVIEW_DATA__ === 'object' && window.__NBOOK_QD_REVIEW_DATA__) {
                                    return window.__NBOOK_QD_REVIEW_DATA__;
                                }
                                var pEls = Array.from(document.querySelectorAll('[data-segid], main p, .read-content p'));
                                var bundles = [];
                                var badgeSeen = false;
                                pEls.forEach(function(el, idx){
                                    var segId = el.getAttribute('data-segid');
                                    var badge = el.querySelector('.review-count, .seg-count, [data-review-count]');
                                    var countText = badge ? (badge.getAttribute('data-review-count') || badge.textContent || '') : (el.getAttribute('data-count') || '');
                                    if (badge || el.getAttribute('data-count') !== null) badgeSeen = true;
                                    var cnt = parseInt(String(countText).replace(/\\D+/g, ''), 10) || 0;
                                    if (cnt > 0) {
                                        bundles.push({
                                            paraIndex: idx,
                                            paraId: segId ? ('seg_' + segId) : null,
                                            reportedCommentCount: cnt,
                                            comments: []
                                        });
                                    }
                                });
                                return { enumeratedAllSegments: pEls.length > 0, countBadgeObserved: badgeSeen, chapterComments: [], paragraphBundles: bundles };
                            })())`,
                            ctx.signal,
                        );
                    },
                    {
                        signal: ctx.signal,
                        unattended: ctx.unattended,
                        contentReadySelector: "[data-segid], main p, .read-content p",
                    },
                );

                const maxIdx = paragraphs.length;
                const validBundles = extracted.paragraphBundles.filter((b) => b.paraIndex >= 0 && b.paraIndex < maxIdx);
                const hasDetailComments = validBundles.some((b) => (b.comments?.length ?? 0) > 0);
                return {
                    status: "ok",
                    modeUsed: "cdp",
                    data: {
                        // 一个角标都没看到时分不清“零评论”和选择器失效：记为未采集，不落零。
                        paraCountsVisibility: extracted.countBadgeObserved === false || (extracted.countBadgeObserved === undefined && validBundles.length === 0)
                            ? "uncollected"
                            : extracted.enumeratedAllSegments !== false ? "complete" : "partial",
                        paraDetailsVisibility: hasDetailComments ? "partial" : "uncollected",
                        chapterCommentsVisibility: extracted.chapterComments.length > 0 ? "partial" : "uncollected",
                        countIncludesReplies: true,
                        chapterComments: extracted.chapterComments,
                        paragraphBundles: validBundles,
                    },
                    warnings: [],
                };
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                const code: ReasonCode = /captcha/iu.test(msg) ? "captcha-timeout" : /cdp/iu.test(msg) ? "cdp-unavailable" : "network-error";
                return {
                    status: code === "network-error" ? "failed" : "skipped",
                    code,
                    message: msg,
                    retryableWithCdp: false,
                };
            }
        },
    };

    return provider;
}

function normalizeQidianMobileRankRecord(
    record: Record<string, unknown>,
    fallbackRank: number,
    board: RadarBoardDescriptor,
    mobileBase: string,
): NormalizedRankEntry | null {
    const bid = String(record.bid ?? record.bookId ?? "").trim();
    const title = stripCipherCodepoints(String(record.bName ?? record.bookName ?? "").trim());
    if (bid === "" || title === "") return null;

    const authorRaw = stripCipherCodepoints(String(record.bAuth ?? record.author ?? "").trim());
    const mainCategory = stripCipherCodepoints(String(record.cat ?? "").trim()) || "未分类";
    const subCategory = stripCipherCodepoints(String(record.subCat ?? "").trim());
    const wordCount = parseChineseCountNumber(record.cnt ?? record.wordCount ?? record.words);
    const rankCntRaw = record.rankCnt ?? record.rankValue;
    const parsedRankMetric = parseChineseCountNumber(rankCntRaw);
    const primaryMetricValue = board.primaryMetricKey !== null ? parsedRankMetric : null;
    const totalRecommend = parseChineseCountNumber(record.totalRecommend ?? record.recommendCount);
    const rankPos = typeof record.rankNum === "number" && record.rankNum >= 1 ? Math.trunc(record.rankNum) : fallbackRank;
    const introText = stripCipherCodepoints(String(record.desc ?? "").replace(/\s+/gu, " ").trim()).slice(0, 2000);

    const extraMetrics: Record<string, number | string | boolean | null> = {};
    if (board.primaryMetricKey !== null && primaryMetricValue !== null) {
        extraMetrics[board.primaryMetricKey] = primaryMetricValue;
    }
    if (totalRecommend !== null) {
        extraMetrics.total_recommend = totalRecommend;
    }

    const nonfic = detectNonfictionWork({title, introText, authorRaw, mainCategory});

    const work: NormalizedWork = {
        workUid: `qidian:${bid}`,
        platform: "qidian",
        platformWorkId: bid,
        canonicalWorkId: `qidian:${bid}`,
        title: title.slice(0, 200),
        authorRaw: authorRaw.slice(0, 120),
        authorNorm: normalizeAuthorName(authorRaw).slice(0, 120),
        genderChannel: board.genderChannel,
        mainCategory: mainCategory.slice(0, 80),
        subCategory: subCategory.slice(0, 80),
        tags: subCategory !== "" ? [subCategory] : [],
        stylelabDomain: null,
        serialStatus: normalizeSerialStatus(record.status ?? record.bookStatus),
        wordCount,
        chapterCount: null,
        introText,
        coverUrl: null,
        sourceUrl: `${mobileBase}/book/${bid}/`,
        latestChapterTitle: null,
        latestUpdatedAt: null,
        isNonfictionFlag: nonfic.isNonfiction,
        primaryMetricKey: board.primaryMetricKey,
        primaryMetricValue,
        extraMetrics,
    };

    return {
        work,
        boardId: board.boardId,
        subGenreKey: mainCategory,
        rankPos,
        primaryMetricKey: board.primaryMetricKey,
        primaryMetricValue,
        metricRawText: board.primaryMetricKey !== null && rankCntRaw !== undefined && rankCntRaw !== null && String(rankCntRaw).trim() !== ""
            ? String(rankCntRaw).trim()
            : null,
        extraMetrics,
    };
}

interface QidianLibraryDomSnapshot {
    readonly fontUrls: Readonly<Record<string, string>>;
    readonly items: readonly {
        readonly bookId: string;
        readonly title: string;
        readonly author: string;
        readonly genre: string;
        readonly subGenre: string;
        readonly status: string;
        readonly intro: string;
        readonly wordsFont: string;
        readonly wordsCodes: readonly number[];
        readonly wordsUnit: string;
        readonly latestChapter: string;
    }[];
}

const QIDIAN_LIBRARY_DOM_EVAL = `JSON.stringify((function(){
    function txt(el){ return el ? String(el.textContent || '').replace(/\\s+/g, ' ').trim() : ''; }
    var fontUrls = {};
    Array.from(document.querySelectorAll('style')).forEach(function(st){
        var re = /https:\\/\\/qdfepccdn\\.qidian\\.com\\/gtimg\\/qd_anti_spider\\/([A-Za-z0-9]+)\\.ttf/g;
        var m;
        while ((m = re.exec(st.textContent || ''))) fontUrls[m[1]] = m[0];
    });
    var items = Array.from(document.querySelectorAll('li[data-rid], .book-img-text ul li')).map(function(li){
        var titleEl = li.querySelector('h2 a');
        var href = titleEl ? (titleEl.getAttribute('href') || '') : '';
        var idMatch = href.match(/\\/book\\/(\\d+)/);
        var genre = '';
        Array.from(li.querySelectorAll('p.author a')).forEach(function(a){
            if (a.classList.contains('name') || a.classList.contains('go-sub-type')) return;
            if (!genre) genre = txt(a);
        });
        var update = li.querySelector('p.update');
        var secret = null;
        if (update) {
            var spans = update.querySelectorAll('span[class]');
            for (var j = 0; j < spans.length; j++) {
                if (/^[A-Za-z0-9]+$/.test(spans[j].className)) { secret = spans[j]; break; }
            }
        }
        var unit = '';
        if (secret && secret.nextSibling) {
            var um = String(secret.nextSibling.textContent || '').match(/^\\s*(万字|字)/);
            unit = um ? um[1] : '';
        }
        var chapter = update ? (update.querySelector('a[title]') || update.querySelector('a')) : null;
        return {
            bookId: idMatch ? idMatch[1] : '',
            title: titleEl ? (titleEl.getAttribute('title') || txt(titleEl)) : '',
            author: txt(li.querySelector('p.author a.name')),
            genre: genre,
            subGenre: txt(li.querySelector('p.author a.go-sub-type')),
            status: txt(li.querySelector('p.author span')),
            intro: txt(li.querySelector('p.intro')),
            wordsFont: secret ? secret.className : '',
            wordsCodes: secret ? Array.from(secret.textContent || '').map(function(c){ return c.codePointAt(0); }) : [],
            wordsUnit: unit,
            latestChapter: chapter ? (chapter.getAttribute('title') || txt(chapter)) : ''
        };
    }).filter(function(x){ return x.bookId && x.title; });
    return { fontUrls: fontUrls, items: items };
})())`;

async function fetchQidianLibraryViaCdp(
    spec: QidianBoardSpec,
    pcBase: string,
    loadQidianTtfDigitMap: (fontUrl: string, ctx: ProviderContext) => Promise<Map<number, string> | null>,
    ctx: ProviderContext,
): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
    if (!ctx.allowCdp || ctx.cdp === undefined) {
        return {
            status: "skipped",
            code: "cdp-unavailable",
            message: "Qidian 300k-word library requires Chrome CDP (Mode B), which is disabled or unavailable",
            retryableWithCdp: true,
        };
    }

    const pages = Math.min(10, Math.max(1, ctx.budget.maxPages));
    const entries: NormalizedRankEntry[] = [];
    const warnings: string[] = [];
    const seenIds = new Set<string>();

    try {
        for (let pageNo = 1; pageNo <= pages; pageNo += 1) {
            const pageUrl = pageNo === 1
                ? spec.pcUrl
                : spec.pcUrl.replace(/\/$/u, `-page${String(pageNo)}/`);

            const snap = await ctx.cdp.withPage(
                pageUrl,
                (page) => page.evaluateJson<QidianLibraryDomSnapshot>(QIDIAN_LIBRARY_DOM_EVAL, ctx.signal),
                {
                    signal: ctx.signal,
                    unattended: ctx.unattended,
                    contentReadySelector: "li[data-rid], .book-img-text ul li",
                },
            );

            const fontMaps = new Map<string, Map<number, string> | null>();
            for (const [fontName, fontUrl] of Object.entries(snap.fontUrls)) {
                fontMaps.set(fontName, await loadQidianTtfDigitMap(fontUrl, ctx));
            }

            let addedOnPage = 0;
            for (const item of snap.items) {
                if (seenIds.has(item.bookId)) continue;
                const cleanTitle = stripCipherCodepoints(item.title);
                if (cleanTitle === "" || containsCipherCodepoints(cleanTitle)) continue;
                seenIds.add(item.bookId);
                addedOnPage += 1;

                const authorRaw = stripCipherCodepoints(item.author);
                const mainCategory = stripCipherCodepoints(item.genre) || "未分类";
                const subCategory = stripCipherCodepoints(item.subGenre);

                let wordCount: number | null = null;
                if (item.wordsCodes.length > 0 && item.wordsFont !== "") {
                    const digitMap = fontMaps.get(item.wordsFont) ?? null;
                    if (digitMap !== null) {
                        wordCount = decodeQidianWordCount(item.wordsCodes, item.wordsUnit, digitMap);
                    }
                    if (wordCount === null) {
                        warnings.push(`failed to decode TTF wordCount for bookId ${item.bookId}`);
                    }
                }

                const introText = stripCipherCodepoints(item.intro).slice(0, 2000);
                const nonfic = detectNonfictionWork({title: cleanTitle, introText, authorRaw, mainCategory});

                const work: NormalizedWork = {
                    workUid: `qidian:${item.bookId}`,
                    platform: "qidian",
                    platformWorkId: item.bookId,
                    canonicalWorkId: `qidian:${item.bookId}`,
                    title: cleanTitle.slice(0, 200),
                    authorRaw: authorRaw.slice(0, 120),
                    authorNorm: normalizeAuthorName(authorRaw).slice(0, 120),
                    genderChannel: spec.descriptor.genderChannel,
                    mainCategory: mainCategory.slice(0, 80),
                    subCategory: subCategory.slice(0, 80),
                    tags: subCategory !== "" ? [subCategory] : [],
                    stylelabDomain: null,
                    serialStatus: normalizeSerialStatus(item.status),
                    wordCount,
                    chapterCount: null,
                    introText,
                    coverUrl: null,
                    sourceUrl: `${pcBase}/book/${item.bookId}/`,
                    latestChapterTitle: item.latestChapter !== "" ? stripCipherCodepoints(item.latestChapter) : null,
                    latestUpdatedAt: null,
                    isNonfictionFlag: nonfic.isNonfiction,
                    primaryMetricKey: null,
                    primaryMetricValue: null,
                    extraMetrics: {},
                };

                entries.push({
                    work,
                    boardId: spec.descriptor.boardId,
                    subGenreKey: "all",
                    rankPos: entries.length + 1,
                    primaryMetricKey: null,
                    primaryMetricValue: null,
                    metricRawText: null,
                    extraMetrics: {},
                });
            }
            if (addedOnPage === 0) break;
        }

        const quality = evaluateBoardQuality(entries, {board: spec.descriptor});
        if (!quality.ok) {
            return {status: "failed", code: quality.code, message: quality.reason, retryableWithCdp: false};
        }

        return {
            status: warnings.length > 0 ? "partial" : "ok",
            modeUsed: "cdp",
            data: {
                boardId: spec.descriptor.boardId,
                platform: "qidian",
                snapshotDate: ctx.snapshotDate,
                plannedDepth: entries.length,
                coveredDepth: entries.length,
                entries,
                sourceUrl: spec.pcUrl,
            },
            warnings: [...warnings, ...quality.warnings],
        };
    } catch (err) {
        if (isRadarError(err, "captcha-timeout")) {
            return {status: "skipped", code: "captcha-timeout", message: err.message, retryableWithCdp: false};
        }
        if (isRadarError(err, "cdp-unavailable") || isRadarError(err, "cdp-unconfirmed-target")) {
            return {status: "skipped", code: "cdp-unavailable", message: err.message, retryableWithCdp: false};
        }
        const msg = err instanceof Error ? err.message : String(err);
        const code: ReasonCode = /captcha/iu.test(msg) ? "captcha-timeout" : /cdp/iu.test(msg) ? "cdp-unavailable" : "network-error";
        return {status: code === "network-error" ? "failed" : "skipped", code, message: msg, retryableWithCdp: false};
    }
}

async function fetchQidianPcRankViaCdp(
    spec: QidianBoardSpec,
    pcBase: string,
    ctx: ProviderContext,
): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
    return fetchQidianLibraryViaCdp(spec, pcBase, () => Promise.resolve(null), ctx);
}

async function fetchQidianChapterViaCdp(
    platformWorkId: string,
    chapterId: string,
    chapterOpts: FetchChapterOptions,
    pcBase: string,
    ctx: ProviderContext,
    degradedFrom?: "direct",
): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
    if (ctx.cdp === undefined) {
        return {status: "skipped", code: "cdp-unavailable", message: "Chrome CDP session unavailable", retryableWithCdp: true};
    }
    const chapterUrl = `${pcBase}/chapter/${encodeURIComponent(platformWorkId)}/${encodeURIComponent(chapterId)}/`;
    try {
        const dom = await ctx.cdp.withPage(
            chapterUrl,
            (page) => page.evaluateJson<{
                readonly locked: boolean;
                readonly title: string;
                readonly paragraphs: readonly {readonly text: string; readonly segId: string}[];
                readonly authorSay: string;
                readonly isVip: boolean;
                readonly rawHtmlSample: string;
            }>(
                `JSON.stringify((function(){
                    var payBox = document.querySelector('.subscribe-wrap, .vip-limit-wrap, [class*="subscribe-box"], [class*="vip-pay"]');
                    var locked = !!(payBox && payBox.offsetParent !== null);
                    var titleEl = document.querySelector('h1, .chapter-title, .j_chapterName');
                    var authorEl = document.querySelector('.author-say, [class*="author-say"], [class*="authorSay"]');
                    var pNodes = Array.from(document.querySelectorAll('main p[data-segid], .read-content p'));
                    var paras = pNodes.map(function(p){
                        var clone = p.cloneNode(true);
                        Array.from(clone.querySelectorAll('.review-count, .seg-count')).forEach(function(b){ b.remove(); });
                        return { text: String(clone.textContent || '').trim(), segId: p.getAttribute('data-segid') || '' };
                    }).filter(function(x){ return x.text.length > 0; });
                    return {
                        locked: locked,
                        title: titleEl ? String(titleEl.textContent || '').trim() : '',
                        paragraphs: paras,
                        authorSay: authorEl ? String(authorEl.textContent || '').trim() : '',
                        isVip: !!document.querySelector('[class*="vip"]'),
                        rawHtmlSample: document.body ? String(document.body.innerHTML || '').slice(0, 4096) : ''
                    };
                })())`,
                ctx.signal,
            ),
            {
                signal: ctx.signal,
                unattended: ctx.unattended,
                contentReadySelector: "main p, .read-content p, .subscribe-wrap",
            },
        );

        if (dom.locked || dom.paragraphs.length === 0) {
            return {
                status: "skipped",
                code: "auth-required",
                message: "chapter is behind Qidian VIP subscription wall in current Chrome profile",
                retryableWithCdp: false,
            };
        }

        const bodyText = dom.paragraphs.map((p) => p.text).join("\n");
        const nativeIds = dom.paragraphs.map((p) => (p.segId !== "" ? `seg_${p.segId}` : null));
        const capturedAt = new Date(ctx.clock.now()).toISOString();
        const payload = buildFetchedChapterPayload({
            workUid: `qidian:${platformWorkId}`,
            chapterId,
            chapterIndex: chapterOpts.chapterIndex ?? 1,
            volumeName: chapterOpts.volumeName ?? null,
            chapterTitle: stripCipherCodepoints(chapterOpts.chapterTitle ?? (dom.title || `第${String(chapterOpts.chapterIndex ?? 1)}章`)),
            isVip: dom.isVip,
            isLockedFlag: dom.locked,
            rawHtml: dom.rawHtmlSample,
            accessTier: dom.isVip ? "vip_purchased_cdp" : "login_free_cdp",
            bodyText,
            authorPsText: dom.authorSay !== "" ? dom.authorSay : null,
            authorNoteSeparation: "native_dom",
            capturedAt,
            nativeParaIds: nativeIds,
        });

        return {
            status: "ok",
            modeUsed: "cdp",
            ...(degradedFrom !== undefined ? {degradedFrom} : {}),
            data: payload,
            warnings: [],
        };
    } catch (err) {
        if (isRadarError(err, "auth-required")) {
            return {status: "skipped", code: "auth-required", message: err.message, retryableWithCdp: false};
        }
        if (isRadarError(err, "captcha-timeout")) {
            return {status: "skipped", code: "captcha-timeout", message: err.message, retryableWithCdp: false};
        }
        const msg = err instanceof Error ? err.message : String(err);
        const code: ReasonCode = /captcha/iu.test(msg) ? "captcha-timeout" : /cdp/iu.test(msg) ? "cdp-unavailable" : "network-error";
        return {
            status: code === "network-error" ? "failed" : "skipped",
            code,
            message: msg,
            retryableWithCdp: false,
        };
    }
}
