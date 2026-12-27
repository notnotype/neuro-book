/**
 * 番茄小说（`fanqie`）三模数据源提供方（docs/specs/radar/data-layer.md 输出 8、12；
 * docs/specs/radar/content-comments-and-corpus.md 输出 1–4）。
 *
 * 关键不变量：
 * 1. Mode A 直连分类榜（`perGenreCap: 30`），下载同源 `.woff`（WOFF 1.0）经 CFF Type 2 轮廓指纹解码 PUA；
 * 2. **双书含署名交叉自检**：必须抽取至少 2 本独立上榜作品请求 `/api/book/info` 明文详情，同时核对解码后的
 *    **书名与作者署名** 100% 一致后才写入 `fonts/<sha256>.json` 持久缓存；仅 1 本锚点可核对时只作单次内存映射，不落盘；
 * 3. Web 端段评固定返回 `skipped`（`app-only-skipped`），绝不写伪零段评统计行。
 */

import {materializeDerivedMetrics} from "../contracts";
import type {
    ChapterParagraph,
    ChapterTocItem,
    FetchChapterOptions,
    FetchedBoardPayload,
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
    ReasonCode,
} from "../contracts";
import {detectNonfictionWork} from "../analytics/nonfiction";
import {buildFetchedChapterPayload, cleanChapterHtmlToText} from "../corpus/paragraphs";
import {isRadarError} from "../errors";
import {containsCipherCodepoints, stripCipherCodepoints} from "../fonts/qidian-ttf";
import {
    decodeFanqiePuaText,
    decodeFanqieWoff1Font,
    extractFanqieFontUrlFromHtml,
    isPuaCodepoint,
    RadarFontCache,
    toFanqieWoff1Url,
    verifyFontMappingWithPlaintext,
} from "../fonts/woff1-cff";
import {evaluateBoardQuality} from "../http/drift";
import {normalizeAuthorName, normalizeSerialStatus, parseChineseCountNumber} from "../manual/parser";

const FANQIE_BASE_URL = "https://fanqienovel.com";
/** 分类接口连续这么多次请求失败就整榜中止。 */
const MAX_CONSECUTIVE_CATEGORY_FAILURES = 3;
const FANQIE_ALLOWED_HOSTS = [
    "fanqienovel.com",
    "www.fanqienovel.com",
    "lf3-awef.bytetos.com",
    "lf6-awef.bytetos.com",
    "lf9-awef.bytetos.com",
    "p3-novel.byteimg.com",
    "p6-novel.byteimg.com",
] as const;

export const FANQIE_METRICS: readonly MetricDescriptor[] = [
    {
        key: "read_count",
        label: "在读人数",
        unit: "人",
        valueKind: "number",
        format: "compact",
        temporalKind: "rolling_gauge",
        higherIsBetter: true,
        precisionKind: "exact",
        primary: true,
        metricGroup: "fanqie_reads",
        allowedOps: ["sort", "median", "quantile", "delta_abs", "delta_pct"],
        description: "番茄小说公开展示的近期活跃在读人数",
    },
    {
        key: "rank_pos_diff",
        label: "名次升降",
        unit: "名",
        valueKind: "number",
        format: "integer",
        temporalKind: "rolling_gauge",
        higherIsBetter: true,
        precisionKind: "exact",
        primary: false,
        metricGroup: "fanqie_rank_delta",
        allowedOps: ["sort", "delta_abs"],
    },
    {
        key: "read_density_10k",
        label: "万字在读密度",
        unit: "人/万字",
        valueKind: "number",
        format: "ratio",
        temporalKind: "rolling_gauge",
        higherIsBetter: true,
        precisionKind: "exact",
        primary: false,
        metricGroup: "fanqie_density",
        allowedOps: ["sort", "median", "quantile"],
        derivedRatio: {
            numerator: "read_count",
            denominator: "word_count_10k",
        },
    },
];

export const FANQIE_CAPABILITIES: PlatformCapabilities = {
    boards: "full",
    newBookLibrary: "cdp-only",
    bookDetail: "full",
    toc: "full",
    freeChapterContent: "full",
    vipChapterContent: "auth-cdp-only",
    bookReviews: "cdp-only",
    chapterComments: "cdp-only",
    paragraphComments: "app-only-skipped",
    separatesAuthorNote: false,
    hasNativeSegmentId: false,
};

interface FanqieBoardInternalSpec {
    readonly descriptor: RadarBoardDescriptor;
    readonly genderParam: 0 | 1;
    readonly rankMold: 1 | 2;
    readonly entryCategoryId: string;
    readonly isLibrary?: boolean;
    readonly libraryUrl?: string;
}

const FANQIE_BOARD_SPECS: readonly FanqieBoardInternalSpec[] = [
    {
        descriptor: {
            boardId: "fanqie:male:read",
            platform: "fanqie",
            aliases: ["fanqie:male_read"],
            displayName: "男频阅读榜",
            endpointKind: "api",
            boardKind: "rank",
            genderChannel: "male",
            metricGroup: "fanqie_reads",
            primaryMetricKey: "read_count",
            requiredFields: ["title", "mainCategory", "primaryMetric"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 30,
            perGenreCap: 30,
            preferredMode: "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://fanqienovel.com/",
            sourceUrl: "https://fanqienovel.com/rank/1_2_1141",
            descriptorVersion: 2,
        },
        genderParam: 1,
        rankMold: 2,
        entryCategoryId: "1141",
    },
    {
        descriptor: {
            boardId: "fanqie:male:new",
            platform: "fanqie",
            aliases: ["fanqie:male_new"],
            displayName: "男频新书榜",
            endpointKind: "api",
            boardKind: "new_rank",
            referenceMainBoardId: "fanqie:male:read",
            genderChannel: "male",
            metricGroup: "fanqie_reads",
            primaryMetricKey: "read_count",
            requiredFields: ["title", "mainCategory", "primaryMetric"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 30,
            perGenreCap: 30,
            preferredMode: "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://fanqienovel.com/",
            sourceUrl: "https://fanqienovel.com/rank/1_1_1141",
            descriptorVersion: 2,
        },
        genderParam: 1,
        rankMold: 1,
        entryCategoryId: "1141",
    },
    {
        descriptor: {
            boardId: "fanqie:female:read",
            platform: "fanqie",
            aliases: ["fanqie:female_read"],
            displayName: "女频阅读榜",
            endpointKind: "api",
            boardKind: "rank",
            genderChannel: "female",
            metricGroup: "fanqie_reads",
            primaryMetricKey: "read_count",
            requiredFields: ["title", "mainCategory", "primaryMetric"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 30,
            perGenreCap: 30,
            preferredMode: "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://fanqienovel.com/",
            sourceUrl: "https://fanqienovel.com/rank/0_2_1139",
            descriptorVersion: 2,
        },
        genderParam: 0,
        rankMold: 2,
        entryCategoryId: "1139",
    },
    {
        descriptor: {
            boardId: "fanqie:female:new",
            platform: "fanqie",
            aliases: ["fanqie:female_new"],
            displayName: "女频新书榜",
            endpointKind: "api",
            boardKind: "new_rank",
            referenceMainBoardId: "fanqie:female:read",
            genderChannel: "female",
            metricGroup: "fanqie_reads",
            primaryMetricKey: "read_count",
            requiredFields: ["title", "mainCategory", "primaryMetric"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 30,
            perGenreCap: 30,
            preferredMode: "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://fanqienovel.com/",
            sourceUrl: "https://fanqienovel.com/rank/0_1_1139",
            descriptorVersion: 2,
        },
        genderParam: 0,
        rankMold: 1,
        entryCategoryId: "1139",
    },
    {
        descriptor: {
            boardId: "fanqie:male:library_300k",
            platform: "fanqie",
            aliases: ["fanqie:male_library_300k"],
            displayName: "男频连载≤30万字最热书库",
            endpointKind: "pc",
            boardKind: "library_new",
            referenceMainBoardId: "fanqie:male:read",
            genderChannel: "male",
            metricGroup: "fanqie_reads",
            primaryMetricKey: "read_count",
            requiredFields: ["title", "mainCategory"],
            optionalFields: ["read_count"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 30,
            perGenreCap: null,
            eligibilityNote: "连载中·≤30万字·最热排序",
            preferredMode: "cdp",
            fallbackMode: null,
            authLoginUrl: "https://fanqienovel.com/",
            sourceUrl: "https://fanqienovel.com/library/audience1-stat1-count0/page_1?sort=hottes",
            descriptorVersion: 2,
        },
        genderParam: 1,
        rankMold: 1,
        entryCategoryId: "1141",
        isLibrary: true,
        libraryUrl: "https://fanqienovel.com/library/audience1-stat1-count0/page_1?sort=hottes",
    },
    {
        descriptor: {
            boardId: "fanqie:female:library_300k",
            platform: "fanqie",
            aliases: ["fanqie:female_library_300k"],
            displayName: "女频连载≤30万字最热书库",
            endpointKind: "pc",
            boardKind: "library_new",
            referenceMainBoardId: "fanqie:female:read",
            genderChannel: "female",
            metricGroup: "fanqie_reads",
            primaryMetricKey: "read_count",
            requiredFields: ["title", "mainCategory"],
            optionalFields: ["read_count"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            plannedDepth: 30,
            perGenreCap: null,
            eligibilityNote: "连载中·≤30万字·最热排序",
            preferredMode: "cdp",
            fallbackMode: null,
            authLoginUrl: "https://fanqienovel.com/",
            sourceUrl: "https://fanqienovel.com/library/audience0-stat1-count0/page_1?sort=hottes",
            descriptorVersion: 2,
        },
        genderParam: 0,
        rankMold: 1,
        entryCategoryId: "1139",
        isLibrary: true,
        libraryUrl: "https://fanqienovel.com/library/audience0-stat1-count0/page_1?sort=hottes",
    },
];

export const FANQIE_BOARDS: readonly RadarBoardDescriptor[] = FANQIE_BOARD_SPECS.map((s) => s.descriptor);

export interface FanqieProviderOptions {
    readonly baseUrl?: string;
    readonly fontCache?: RadarFontCache;
    readonly extraContourDict?: Readonly<Record<string, string>>;
}

interface PuaBookAnchorSample {
    readonly bookId: string;
    readonly rawTitle: string;
    readonly rawAuthor: string;
}

function mapHttpFailureReason(kind: "challenge" | "rate-limited" | "proxy-unsupported" | "http-error" | "network-error" | "cancelled"): ReasonCode | null {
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

export function createFanqieProvider(options: FanqieProviderOptions = {}): RadarSourceProvider {
    const baseUrl = (options.baseUrl ?? FANQIE_BASE_URL).replace(/\/$/u, "");
    const fontCache = options.fontCache;
    const allowedHosts = options.baseUrl !== undefined
        ? [...new Set([...FANQIE_ALLOWED_HOSTS, new URL(baseUrl).hostname])]
        : FANQIE_ALLOWED_HOSTS;

    const findSpec = (boardId: string): FanqieBoardInternalSpec | undefined =>
        FANQIE_BOARD_SPECS.find(
            (s) => s.descriptor.boardId === boardId || s.descriptor.aliases?.includes(boardId) === true,
        );

    const fetchPlaintextBookInfo = async (
        bookId: string,
        genderFallback: GenderChannel,
        ctx: ProviderContext,
    ): Promise<NormalizedWork | null> => {
        const res = await ctx.http.getJson<{readonly code?: number; readonly data?: Record<string, unknown>}>(
            `${baseUrl}/api/book/info?bookId=${encodeURIComponent(bookId)}`,
            {
                headers: {Referer: `${baseUrl}/`},
                allowedHosts,
                signal: ctx.signal,
            },
        );
        if (!res.ok || res.data?.code !== 0 || typeof res.data.data !== "object" || res.data.data === null) {
            return null;
        }
        return normalizeFanqiePlaintextBook(res.data.data, bookId, genderFallback, baseUrl);
    };

    /**
     * 解码番茄 WOFF1 字体并执行双书含署名交叉自检（radar.data-layer 输出 8、验收 3）：
     * - 至少 2 本独立上榜作品同时核对书名与作者署名 100% 一致时，持久化至 `fonts/<sha256>.json`；
     * - 仅 1 本锚点通过时仅作单次待验证内存映射，不写持久缓存；
     * - 任一锚点不一致时拒绝该映射并记录 `radar.font-crosscheck-mismatch`。
     */
    const resolveFontMappingFromHtml = async (
        html: string,
        anchorSamples: readonly PuaBookAnchorSample[],
        genderChannel: GenderChannel,
        ctx: ProviderContext,
    ): Promise<{readonly fontSha256: string; readonly mapping: Map<number, string>; readonly persisted: boolean} | null> => {
        const rawFontUrl = extractFanqieFontUrlFromHtml(html);
        if (rawFontUrl === null) return null;
        const woff1Url = toFanqieWoff1Url(rawFontUrl);

        const fontRes = await ctx.http.getBytes(woff1Url, {
            headers: {Referer: `${baseUrl}/`},
            maxBytes: 4 * 1024 * 1024,
            allowedHosts,
            signal: ctx.signal,
        });
        if (!fontRes.ok) return null;

        let decodedFont;
        try {
            decodedFont = decodeFanqieWoff1Font(fontRes.data, options.extraContourDict);
        } catch (err) {
            ctx.reportDiagnostic("radar.font-decode-failed", {
                platform: "fanqie",
                fontUrl: woff1Url,
                error: err instanceof Error ? err.message : String(err),
            });
            return null;
        }

        const cached = fontCache?.get(decodedFont.fontSha256);
        if (cached !== undefined && cached !== null) {
            return {fontSha256: decodedFont.fontSha256, mapping: new Map(cached), persisted: true};
        }

        const workingMapping = new Map(decodedFont.mapping);
        const verifyAndMaybePersist = async (samples: readonly PuaBookAnchorSample[]): Promise<number | "mismatch"> => {
            let verifiedCount = 0;
            const checkedIds = new Set<string>();
            for (const sample of samples) {
                if (checkedIds.has(sample.bookId)) continue;
                checkedIds.add(sample.bookId);
                if (!hasPuaInString(sample.rawTitle) && !hasPuaInString(sample.rawAuthor)) continue;

                const plain = await fetchPlaintextBookInfo(sample.bookId, genderChannel, ctx);
                if (plain === null) continue;

                // 榜面存在作者署名但明文详情作者为空时，不能当作有效双书交叉锚点放行
                if (sample.rawAuthor.trim() !== "" && plain.authorRaw.trim() === "") {
                    continue;
                }

                const decTitle = decodeFanqiePuaText(sample.rawTitle, workingMapping);
                const decAuthor = decodeFanqiePuaText(sample.rawAuthor, workingMapping);

                const titleMatches =
                    decTitle.unmappedCodepoints.length === 0 &&
                    decTitle.text.trim() === plain.title.trim() &&
                    (!hasPuaInString(sample.rawTitle) || verifyFontMappingWithPlaintext(sample.rawTitle, plain.title, workingMapping));
                const authorMatches =
                    decAuthor.unmappedCodepoints.length === 0 &&
                    (sample.rawAuthor.trim() === "" || decAuthor.text.trim() === plain.authorRaw.trim());

                if (!titleMatches || !authorMatches) {
                    ctx.reportDiagnostic("radar.font-crosscheck-mismatch", {
                        platform: "fanqie",
                        bookId: sample.bookId,
                        fontSha256: decodedFont.fontSha256,
                    });
                    return "mismatch";
                }
                verifiedCount += 1;
                if (verifiedCount >= 2) break;
            }
            return verifiedCount;
        };

        const checkResult = await verifyAndMaybePersist(anchorSamples);
        if (checkResult === "mismatch") {
            return null;
        }
        let persisted = false;
        if (checkResult >= 2) {
            fontCache?.saveVerified(decodedFont.fontSha256, workingMapping);
            persisted = true;
        }
        return {fontSha256: decodedFont.fontSha256, mapping: workingMapping, persisted};
    };

    const provider: RadarSourceProvider = {
        platform: "fanqie",
        displayName: "番茄小说",
        homepageUrl: FANQIE_BASE_URL,
        primaryHeatMetric: "read_count",
        metrics: FANQIE_METRICS,
        boards: FANQIE_BOARDS,
        capabilities: FANQIE_CAPABILITIES,

        async fetchBoard(boardId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
            const spec = findSpec(boardId);
            if (spec === undefined) {
                return {
                    status: "failed",
                    code: "schema-drift",
                    message: `unknown Fanqie boardId "${boardId}"`,
                    retryableWithCdp: false,
                };
            }

            if (spec.isLibrary === true) {
                return fetchFanqieLibraryViaCdp(spec, baseUrl, fetchPlaintextBookInfo, ctx);
            }

            if (ctx.preferredMode === "cdp") {
                return fetchFanqieRankViaCdp(spec, baseUrl, fetchPlaintextBookInfo, ctx);
            }

            const entryUrl = `${baseUrl}/rank/${String(spec.genderParam)}_${String(spec.rankMold)}_${spec.entryCategoryId}`;
            const htmlRes = await ctx.http.getText(entryUrl, {
                headers: {Referer: `${baseUrl}/`},
                allowedHosts,
                signal: ctx.signal,
            });

            if (!htmlRes.ok) {
                if (htmlRes.kind === "cancelled") {
                    return {status: "cancelled", code: null, message: htmlRes.message, retryableWithCdp: false};
                }
                const retryable = htmlRes.kind === "challenge" || htmlRes.kind === "http-error";
                return {
                    status: "failed",
                    code: mapHttpFailureReason(htmlRes.kind),
                    message: htmlRes.message,
                    retryableWithCdp: retryable,
                };
            }

            const state = parseFanqieInitialState(htmlRes.data);
            const rankState = (typeof state.rank === "object" && state.rank !== null ? state.rank : {}) as Record<string, unknown>;
            const rankVersion = extractRankVersion(htmlRes.data, rankState);
            const listedCategories = extractFanqieCategories(state, spec.genderParam);
            // 读不到分类表时只剩入口分类这一页：名字不编，整榜记 partial。
            const categories = listedCategories.length > 0 ? listedCategories : [{id: spec.entryCategoryId, name: "未分类"}];
            const initialBooks = extractFanqieRawBooks(state);

            const initialSamples = collectPuaBookAnchorSamples(initialBooks, 3);
            let fontSession = await resolveFontMappingFromHtml(
                htmlRes.data,
                initialSamples,
                spec.descriptor.genderChannel,
                ctx,
            );

            const maxCategories = Math.max(1, ctx.budget.maxCategoriesPerBoard ?? categories.length);
            const limitPerCat = Math.min(30, Math.max(1, ctx.budget.limitPerCategory ?? 30));
            const selectedCategories = categories.slice(0, maxCategories);

            const allEntries: NormalizedRankEntry[] = [];
            const warnings: string[] = [];
            let consecutiveNetworkFailures = 0;
            if (listedCategories.length === 0) {
                warnings.push("Fanqie category list is missing from the rank page; only the entry category was read");
            }

            for (const cat of selectedCategories) {
                if (ctx.signal.aborted) {
                    return {status: "cancelled", code: null, message: "cancelled during Fanqie category crawl", retryableWithCdp: false};
                }

                let rawBooks: Record<string, unknown>[] = [];
                if (rankVersion !== "") {
                    const apiUrl =
                        `${baseUrl}/api/rank/category/list?app_id=2503&rank_list_type=3&offset=0&limit=${String(limitPerCat)}` +
                        `&category_id=${encodeURIComponent(cat.id)}&rank_version=${encodeURIComponent(rankVersion)}` +
                        `&gender=${String(spec.genderParam)}&rankMold=${String(spec.rankMold)}`;
                    const listRes = await ctx.http.getJson<{readonly code?: number; readonly data?: {readonly book_list?: unknown[]; readonly bookList?: unknown[]}}>(
                        apiUrl,
                        {headers: {Referer: entryUrl}, allowedHosts, signal: ctx.signal},
                    );
                    // 限流、验证码、取消：立即停手并原样上报，不再请求后面的分类。
                    if (!listRes.ok && listRes.kind === "cancelled") {
                        return {status: "cancelled", code: null, message: listRes.message, retryableWithCdp: false};
                    }
                    if (!listRes.ok && (listRes.kind === "rate-limited" || listRes.kind === "challenge")) {
                        return {
                            status: "failed",
                            code: mapHttpFailureReason(listRes.kind),
                            message: listRes.message,
                            retryableWithCdp: listRes.kind === "challenge",
                        };
                    }
                    // 接口整个不通时，逐个分类吃满超时会长时间占着写队列。
                    consecutiveNetworkFailures = listRes.ok ? 0 : consecutiveNetworkFailures + 1;
                    if (!listRes.ok && consecutiveNetworkFailures >= MAX_CONSECUTIVE_CATEGORY_FAILURES) {
                        return {status: "failed", code: mapHttpFailureReason(listRes.kind), message: listRes.message, retryableWithCdp: true};
                    }
                    if (!listRes.ok || listRes.data?.code !== 0) {
                        warnings.push(`Fanqie category ${cat.name} failed: ${listRes.ok ? `code ${String(listRes.data?.code)}` : listRes.message}`);
                    } else {
                        const arr = listRes.data.data?.book_list ?? listRes.data.data?.bookList ?? [];
                        rawBooks = arr.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
                    }
                } else {
                    warnings.push(`Fanqie rank version is missing; category ${cat.name} was not requested`);
                }

                if (rawBooks.length === 0 && cat.id === spec.entryCategoryId && initialBooks.length > 0) {
                    rawBooks = initialBooks.slice(0, limitPerCat);
                }

                // 若首屏 SSR 内联作品不足 2 本但分类接口返回了更多含 PUA 的作品，补做双书含署名验证后再落盘缓存
                if (fontSession !== null && !fontSession.persisted && rawBooks.length >= 2) {
                    const extraAnchors = collectPuaBookAnchorSamples([...initialBooks, ...rawBooks], 3);
                    if (extraAnchors.length >= 2) {
                        const upgraded = await resolveFontMappingFromHtml(
                            htmlRes.data,
                            extraAnchors,
                            spec.descriptor.genderChannel,
                            ctx,
                        );
                        if (upgraded !== null) {
                            fontSession = upgraded;
                        }
                    }
                }

                for (let idx = 0; idx < rawBooks.length; idx += 1) {
                    const rawBook = rawBooks[idx]!;
                    const normalized = await normalizeFanqieRankBook({
                        rawBook,
                        rankPos: idx + 1,
                        categoryName: cat.name,
                        boardId: spec.descriptor.boardId,
                        genderChannel: spec.descriptor.genderChannel,
                        baseUrl,
                        fontMapping: fontSession?.mapping ?? null,
                        fetchPlaintextBookInfo,
                        ctx,
                    });
                    if (normalized !== null) {
                        allEntries.push(normalized);
                    } else {
                        warnings.push(`dropped undecodable PUA book in category ${cat.name}`);
                    }
                }
            }

            if (ctx.signal.aborted) {
                return {status: "cancelled", code: null, message: "cancelled during Fanqie category crawl", retryableWithCdp: false};
            }
            const quality = evaluateBoardQuality(allEntries, {board: spec.descriptor});
            if (!quality.ok) {
                return {
                    status: "failed",
                    code: quality.code,
                    message: `Fanqie board quality check failed: ${quality.reason}`,
                    retryableWithCdp: true,
                };
            }

            return {
                status: warnings.length > 0 ? "partial" : "ok",
                modeUsed: "direct",
                data: {
                    boardId: spec.descriptor.boardId,
                    platform: "fanqie",
                    snapshotDate: ctx.snapshotDate,
                    plannedDepth: limitPerCat * selectedCategories.length,
                    coveredDepth: allEntries.reduce((m, e) => Math.max(m, e.rankPos), 0),
                    entries: allEntries,
                    sourceUrl: entryUrl,
                    metadata: rankVersion !== "" ? {rank_version: rankVersion} : undefined,
                },
                warnings: [...warnings, ...quality.warnings],
            };
        },

        async fetchBookDetail(platformWorkId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<NormalizedWork>> {
            const plain = await fetchPlaintextBookInfo(platformWorkId, "mixed", ctx);
            if (plain === null) {
                return {
                    status: "failed",
                    code: "network-error",
                    message: `failed to fetch Fanqie /api/book/info for bookId ${platformWorkId}`,
                    retryableWithCdp: true,
                };
            }
            return {status: "ok", modeUsed: "direct", data: plain, warnings: []};
        },

        async fetchToc(platformWorkId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<readonly ChapterTocItem[]>> {
            const url = `${baseUrl}/api/reader/directory/detail?bookId=${encodeURIComponent(platformWorkId)}`;
            const res = await ctx.http.getJson<{
                readonly code?: number;
                readonly data?: {
                    readonly chapterListWithVolume?: unknown[];
                    readonly allItemIds?: unknown[];
                };
            }>(url, {headers: {Referer: `${baseUrl}/page/${encodeURIComponent(platformWorkId)}`}, allowedHosts, signal: ctx.signal});

            if (!res.ok || res.data?.code !== 0) {
                if (!res.ok && res.kind === "cancelled") {
                    return {status: "cancelled", code: null, message: res.message, retryableWithCdp: false};
                }
                return {
                    status: "failed",
                    code: !res.ok ? mapHttpFailureReason(res.kind) : "network-error",
                    message: !res.ok ? res.message : "Fanqie directory API returned non-zero code",
                    retryableWithCdp: true,
                };
            }

            const volumeGroups = Array.isArray(res.data.data?.chapterListWithVolume) ? res.data.data!.chapterListWithVolume! : [];
            const items: ChapterTocItem[] = [];
            let seq = 1;
            for (const vol of volumeGroups) {
                const chapterArray = Array.isArray(vol) ? vol : [];
                for (const ch of chapterArray) {
                    if (typeof ch !== "object" || ch === null) continue;
                    const row = ch as Record<string, unknown>;
                    const itemId = String(row.itemId ?? row.item_id ?? "").trim();
                    const title = String(row.title ?? row.chapterTitle ?? "").trim();
                    if (itemId === "" || title === "") continue;
                    const volumeName = typeof row.volumeName === "string" && row.volumeName.trim() !== ""
                        ? row.volumeName.trim()
                        : typeof row.volume_name === "string" && row.volume_name.trim() !== ""
                            ? row.volume_name.trim()
                            : null;
                    const needPay = row.needPay === true || row.need_pay === 1 || row.isVip === true;
                    const firstPassTime = row.firstPassTime ?? row.first_pass_time;
                    const publishedAt = typeof firstPassTime === "number" || (typeof firstPassTime === "string" && /^\d+$/u.test(firstPassTime))
                        ? new Date(Number(firstPassTime) * 1000).toISOString()
                        : null;
                    items.push({
                        chapterId: itemId,
                        chapterIndex: seq,
                        volumeName,
                        chapterTitle: stripCipherCodepoints(title),
                        isVip: needPay,
                        publishedAt,
                        wordCount: parseChineseCountNumber(row.chapterWordNumber ?? row.wordCount),
                        sourceUrl: `${baseUrl}/reader/${itemId}`,
                    });
                    seq += 1;
                }
            }

            if (items.length === 0) {
                return {status: "failed", code: "schema-drift", message: "Fanqie directory detail returned 0 chapters", retryableWithCdp: true};
            }
            return {status: "ok", modeUsed: "direct", data: items, warnings: []};
        },

        async fetchChapterContent(
            platformWorkId: string,
            chapterId: string,
            chapterOpts: FetchChapterOptions,
            ctx: ProviderContext,
        ): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
            const readerUrl = `${baseUrl}/reader/${encodeURIComponent(chapterId)}`;
            const htmlRes = await ctx.http.getText(readerUrl, {
                headers: {Referer: `${baseUrl}/page/${encodeURIComponent(platformWorkId)}`},
                allowedHosts,
                signal: ctx.signal,
            });
            if (!htmlRes.ok) {
                if (htmlRes.kind === "cancelled") {
                    return {status: "cancelled", code: null, message: htmlRes.message, retryableWithCdp: false};
                }
                return {
                    status: "failed",
                    code: mapHttpFailureReason(htmlRes.kind),
                    message: htmlRes.message,
                    retryableWithCdp: true,
                };
            }

            const state = parseFanqieInitialState(htmlRes.data);
            const readerData = ((typeof state.reader === "object" && state.reader !== null ? state.reader : {}) as Record<string, unknown>);
            const chapterData = ((typeof readerData.chapterData === "object" && readerData.chapterData !== null
                ? readerData.chapterData
                : readerData) as Record<string, unknown>);

            const rawHtmlContent = typeof chapterData.content === "string" && chapterData.content.trim() !== ""
                ? chapterData.content
                : extractHtmlArticleBlock(htmlRes.data);
            if (rawHtmlContent === "") {
                return {
                    status: "skipped",
                    code: "auth-required",
                    message: "chapter content is empty or locked behind login/app gate",
                    retryableWithCdp: true,
                };
            }

            let rawText = cleanChapterHtmlToText(rawHtmlContent);
            if (hasPuaInString(rawText)) {
                const fontSession = await resolveFontMappingFromHtml(htmlRes.data, [], "mixed", ctx);
                if (fontSession === null) {
                    ctx.reportDiagnostic("radar.font-unmapped", {platform: "fanqie", chapterId});
                    return {
                        status: "failed",
                        code: "schema-drift",
                        message: "Fanqie chapter contains PUA characters and WOFF1 font could not be decoded",
                        retryableWithCdp: true,
                    };
                }
                const decoded = decodeFanqiePuaText(rawText, fontSession.mapping);
                if (decoded.unmappedCodepoints.length > 0) {
                    ctx.reportDiagnostic("radar.font-unmapped", {
                        platform: "fanqie",
                        chapterId,
                        unmappedCount: decoded.unmappedCodepoints.length,
                    });
                    return {
                        status: "failed",
                        code: "schema-drift",
                        message: `Fanqie chapter contains ${String(decoded.unmappedCodepoints.length)} unmapped PUA codepoints`,
                        retryableWithCdp: true,
                    };
                }
                rawText = decoded.text;
            }

            const resolvedTitle = stripCipherCodepoints(
                chapterOpts.chapterTitle ??
                (typeof chapterData.title === "string" ? chapterData.title : "") ??
                `第${String(chapterOpts.chapterIndex ?? 1)}章`,
            );

            try {
                const capturedAt = new Date(ctx.clock.now()).toISOString();
                const payload = buildFetchedChapterPayload({
                    workUid: `fanqie:${platformWorkId}`,
                    chapterId,
                    chapterIndex: chapterOpts.chapterIndex ?? 1,
                    volumeName: chapterOpts.volumeName ?? null,
                    chapterTitle: resolvedTitle,
                    isVip: false,
                    rawHtml: rawHtmlContent,
                    accessTier: "public_free",
                    bodyText: rawText,
                    authorPsText: null,
                    authorNoteSeparation: "none",
                    capturedAt,
                    visibility: {
                        body: {status: "complete", capturedAt, reasonCode: null},
                        paraCounts: {status: "unavailable", capturedAt, reasonCode: "app-only-skipped"},
                        paraDetails: {status: "unavailable", capturedAt, reasonCode: "app-only-skipped"},
                    },
                });
                return {status: "ok", modeUsed: "direct", data: payload, warnings: []};
            } catch (err) {
                if (isRadarError(err, "auth-required")) {
                    return {status: "skipped", code: "auth-required", message: err.message, retryableWithCdp: true};
                }
                if (isRadarError(err, "incomplete-chapter-excluded")) {
                    ctx.reportDiagnostic("radar.font-unmapped", {platform: "fanqie", chapterId});
                    return {status: "failed", code: "schema-drift", message: err.message, retryableWithCdp: false};
                }
                throw err;
            }
        },

        async fetchChapterAndParagraphComments(
            _platformWorkId: string,
            _chapterId: string,
            _paragraphs: readonly ChapterParagraph[],
            _ctx: ProviderContext,
        ): Promise<RadarFetchOutcome<FetchedChapterCommentsBundle>> {
            return {
                status: "skipped",
                code: "app-only-skipped",
                message: "Fanqie deep paragraph comments are restricted to signed native App APIs",
                retryableWithCdp: false,
            };
        },
    };

    return provider;
}

function hasPuaInString(text: string): boolean {
    for (const ch of text) {
        if (isPuaCodepoint(ch.codePointAt(0)!)) return true;
    }
    return false;
}

function parseFanqieInitialState(html: string): Record<string, unknown> {
    const marker = "window.__INITIAL_STATE__";
    const idx = html.indexOf(marker);
    if (idx < 0) return {};
    const braceStart = html.indexOf("{", idx);
    if (braceStart < 0) return {};

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = braceStart; i < html.length; i += 1) {
        const ch = html[i]!;
        if (inString) {
            if (escaped) escaped = false;
            else if (ch === "\\") escaped = true;
            else if (ch === "\"") inString = false;
            continue;
        }
        if (ch === "\"") inString = true;
        else if (ch === "{") depth += 1;
        else if (ch === "}") {
            depth -= 1;
            if (depth === 0) {
                try {
                    const parsed = JSON.parse(html.slice(braceStart, i + 1));
                    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
                } catch {
                    return {};
                }
            }
        }
    }
    return {};
}

function extractRankVersion(html: string, rankState: Record<string, unknown>): string {
    const fromState = rankState.rankVersion ?? rankState.rank_version;
    if (typeof fromState === "string" || typeof fromState === "number") {
        return String(fromState).trim();
    }
    const m = /"rank[_V]ersion"\s*:\s*"?(\d{6,14})"?/u.exec(html);
    return m?.[1] ?? "";
}

/**
 * 公开榜页面的分类表在 `rank.rankCategoryTypeList.{male,female}`（`{id, name}`），单书的 `category` 字段是空的，
 * 书的分类只能取自它所在的分类榜。`category_list` 是旧页面结构。
 */
function extractFanqieCategories(state: Record<string, unknown>, genderParam: 0 | 1): readonly {readonly id: string; readonly name: string}[] {
    const rank = typeof state.rank === "object" && state.rank !== null ? (state.rank as Record<string, unknown>) : {};
    const byGender = typeof rank.rankCategoryTypeList === "object" && rank.rankCategoryTypeList !== null
        ? (rank.rankCategoryTypeList as Record<string, unknown>)[genderParam === 1 ? "male" : "female"]
        : undefined;
    const rawList = [byGender, rank.category_list, rank.categoryList].find(Array.isArray) as unknown[] | undefined;

    const out: {readonly id: string; readonly name: string}[] = [];
    const seen = new Set<string>();
    for (const item of rawList ?? []) {
        if (typeof item !== "object" || item === null) continue;
        const row = item as Record<string, unknown>;
        const id = String(row.id ?? row.category_id ?? row.categoryId ?? "").trim();
        const name = stripCipherCodepoints(String(row.name ?? row.category_name ?? row.categoryName ?? "").trim());
        if (id !== "" && name !== "" && !seen.has(id)) {
            seen.add(id);
            out.push({id, name});
        }
    }
    return out;
}

function extractFanqieRawBooks(state: Record<string, unknown>): Record<string, unknown>[] {
    const rank = typeof state.rank === "object" && state.rank !== null ? (state.rank as Record<string, unknown>) : {};
    const candidates = [rank.book_list, rank.bookList, rank.rankList];
    for (const cand of candidates) {
        if (Array.isArray(cand) && cand.length > 0) {
            return cand.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
        }
    }
    return [];
}

function collectPuaBookAnchorSamples(books: readonly Record<string, unknown>[], maxSamples: number): readonly PuaBookAnchorSample[] {
    const samples: PuaBookAnchorSample[] = [];
    const seenIds = new Set<string>();
    for (const b of books) {
        const bookId = String(b.bookId ?? b.book_id ?? "").trim();
        const rawTitle = String(b.bookName ?? b.book_name ?? "").trim();
        const rawAuthor = String(b.author ?? b.authorName ?? "").trim();
        if (bookId === "" || rawTitle === "" || seenIds.has(bookId)) continue;
        if (hasPuaInString(rawTitle) || hasPuaInString(rawAuthor)) {
            seenIds.add(bookId);
            samples.push({bookId, rawTitle, rawAuthor});
            if (samples.length >= maxSamples) break;
        }
    }
    return samples;
}

function parseCategoryV2Tags(rawCategoryV2: unknown): {readonly mainCategory: string; readonly tags: readonly string[]} {
    let parsedList: unknown[] = [];
    if (typeof rawCategoryV2 === "string" && rawCategoryV2.trim().startsWith("[")) {
        try {
            const p = JSON.parse(rawCategoryV2);
            if (Array.isArray(p)) parsedList = p;
        } catch {
            parsedList = [];
        }
    } else if (Array.isArray(rawCategoryV2)) {
        parsedList = rawCategoryV2;
    }

    const names: string[] = [];
    for (const item of parsedList) {
        if (typeof item === "object" && item !== null) {
            const name = stripCipherCodepoints(String((item as Record<string, unknown>).Name ?? (item as Record<string, unknown>).name ?? "").trim());
            if (name !== "" && !names.includes(name)) names.push(name);
        }
    }
    return {
        mainCategory: names[0] ?? "",
        tags: names.slice(0, 16),
    };
}

function normalizeFanqiePlaintextBook(
    data: Record<string, unknown>,
    fallbackBookId: string,
    genderFallback: GenderChannel,
    baseUrl: string,
): NormalizedWork | null {
    const bookId = String(data.bookId ?? data.book_id ?? fallbackBookId).trim();
    const title = stripCipherCodepoints(String(data.bookName ?? data.book_name ?? "").trim());
    if (bookId === "" || title === "") return null;

    const authorRaw = stripCipherCodepoints(String(data.author ?? data.authorName ?? "").trim());
    const authorNorm = normalizeAuthorName(authorRaw);
    const {mainCategory: catV2Main, tags} = parseCategoryV2Tags(data.categoryV2);
    const mainCategory = stripCipherCodepoints(String(data.category ?? catV2Main ?? "").trim()) || catV2Main;
    const readCount = parseChineseCountNumber(data.readCount ?? data.read_count);
    const wordCount = parseChineseCountNumber(data.wordNumber ?? data.word_number);
    const creationStatus = String(data.creationStatus ?? data.creation_status ?? "");
    const serialStatus = creationStatus === "0" ? "completed" : creationStatus === "1" ? "ongoing" : normalizeSerialStatus(creationStatus);
    const introText = stripCipherCodepoints(String(data.abstract ?? data.description ?? "").replace(/\s+/gu, " ").trim()).slice(0, 2000);
    const genderRaw = String(data.gender ?? "");
    const genderChannel: GenderChannel = genderRaw === "1" ? "male" : genderRaw === "0" ? "female" : genderFallback;

    const baseMetrics: Record<string, number | string | boolean | null> = {};
    if (readCount !== null) baseMetrics.read_count = readCount;
    const extraMetrics = materializeDerivedMetrics(FANQIE_METRICS, baseMetrics, wordCount);

    const nonfic = detectNonfictionWork({title, introText, authorRaw, mainCategory});
    const authorIdRaw = data.authorId ?? data.author_id;
    const platformAuthorId = authorIdRaw !== undefined && authorIdRaw !== null && String(authorIdRaw).trim() !== ""
        ? String(authorIdRaw).trim()
        : null;

    return {
        workUid: `fanqie:${bookId}`,
        platform: "fanqie",
        platformWorkId: bookId,
        canonicalWorkId: `fanqie:${bookId}`,
        title: title.slice(0, 200),
        authorRaw: authorRaw.slice(0, 120),
        authorNorm: authorNorm.slice(0, 120),
        platformAuthorId,
        genderChannel,
        mainCategory: mainCategory.slice(0, 80),
        subCategory: "",
        tags: [...tags],
        stylelabDomain: null,
        serialStatus,
        wordCount,
        chapterCount: typeof data.chapterTotal === "number" ? Math.trunc(data.chapterTotal) : null,
        introText,
        coverUrl: typeof data.thumbUri === "string" && data.thumbUri.startsWith("http") ? data.thumbUri : null,
        sourceUrl: `${baseUrl}/page/${bookId}`,
        latestChapterTitle: typeof data.lastChapterTitle === "string" ? stripCipherCodepoints(data.lastChapterTitle) : null,
        latestUpdatedAt: null,
        isNonfictionFlag: nonfic.isNonfiction,
        primaryMetricKey: "read_count",
        primaryMetricValue: readCount,
        extraMetrics,
    };
}

async function normalizeFanqieRankBook(input: {
    readonly rawBook: Record<string, unknown>;
    readonly rankPos: number;
    readonly categoryName: string;
    readonly boardId: string;
    readonly genderChannel: GenderChannel;
    readonly baseUrl: string;
    readonly fontMapping: ReadonlyMap<number, string> | null;
    readonly fetchPlaintextBookInfo: (bookId: string, gender: GenderChannel, ctx: ProviderContext) => Promise<NormalizedWork | null>;
    readonly ctx: ProviderContext;
}): Promise<NormalizedRankEntry | null> {
    const {rawBook, fontMapping, ctx} = input;
    const bookId = String(rawBook.bookId ?? rawBook.book_id ?? "").trim();
    if (bookId === "") return null;

    const decodeField = (val: unknown): {readonly text: string; readonly hasUnmapped: boolean} => {
        const str = String(val ?? "").trim();
        if (str === "" || !hasPuaInString(str)) {
            return {text: str, hasUnmapped: false};
        }
        if (fontMapping === null) {
            return {text: str, hasUnmapped: true};
        }
        const res = decodeFanqiePuaText(str, fontMapping);
        return {text: res.text, hasUnmapped: res.unmappedCodepoints.length > 0};
    };

    const titleDec = decodeField(rawBook.bookName ?? rawBook.book_name);
    const authorDec = decodeField(rawBook.author ?? rawBook.authorName);
    const introDec = decodeField(rawBook.abstract ?? rawBook.description);
    const readsDec = decodeField(rawBook.read_count ?? rawBook.readCount);
    const wordsDec = decodeField(rawBook.wordNumber ?? rawBook.word_number);

    let fallbackWork: NormalizedWork | null = null;
    if (titleDec.hasUnmapped || authorDec.hasUnmapped || readsDec.hasUnmapped || titleDec.text === "") {
        fallbackWork = await input.fetchPlaintextBookInfo(bookId, input.genderChannel, ctx);
    }

    const finalTitle = fallbackWork?.title ?? titleDec.text;
    const finalAuthor = fallbackWork?.authorRaw ?? authorDec.text;
    if (finalTitle === "" || containsCipherCodepoints(finalTitle) || containsCipherCodepoints(finalAuthor)) {
        ctx.reportDiagnostic("radar.font-unmapped", {
            platform: "fanqie",
            bookId,
            boardId: input.boardId,
        });
        return null;
    }

    const {mainCategory: catV2Main, tags} = parseCategoryV2Tags(rawBook.categoryV2);
    const mainCategory = stripCipherCodepoints(input.categoryName || fallbackWork?.mainCategory || catV2Main || "未分类");
    const readCount = !readsDec.hasUnmapped
        ? parseChineseCountNumber(readsDec.text) ?? (fallbackWork?.extraMetrics.read_count as number | null ?? null)
        : (fallbackWork?.extraMetrics.read_count as number | null ?? null);
    const wordCount = !wordsDec.hasUnmapped
        ? parseChineseCountNumber(wordsDec.text) ?? fallbackWork?.wordCount ?? null
        : fallbackWork?.wordCount ?? null;
    const rankPosDiff = typeof rawBook.rankPosDiff === "number"
        ? rawBook.rankPosDiff
        : typeof rawBook.rank_pos_diff === "number"
            ? rawBook.rank_pos_diff
            : null;

    const creationStatus = String(rawBook.creationStatus ?? rawBook.creation_status ?? "");
    const serialStatus = creationStatus === "0"
        ? "completed"
        : creationStatus === "1"
            ? "ongoing"
            : (fallbackWork?.serialStatus ?? "unknown");

    const introText = (!introDec.hasUnmapped && introDec.text !== "" ? stripCipherCodepoints(introDec.text) : (fallbackWork?.introText ?? ""))
        .replace(/\s+/gu, " ")
        .slice(0, 2000);

    const baseMetrics: Record<string, number | string | boolean | null> = {};
    if (readCount !== null) baseMetrics.read_count = readCount;
    if (rankPosDiff !== null) baseMetrics.rank_pos_diff = rankPosDiff;
    const extraMetrics = materializeDerivedMetrics(FANQIE_METRICS, baseMetrics, wordCount);

    const nonfic = detectNonfictionWork({title: finalTitle, introText, authorRaw: finalAuthor, mainCategory});

    const work: NormalizedWork = {
        workUid: `fanqie:${bookId}`,
        platform: "fanqie",
        platformWorkId: bookId,
        canonicalWorkId: `fanqie:${bookId}`,
        title: finalTitle.slice(0, 200),
        authorRaw: finalAuthor.slice(0, 120),
        authorNorm: normalizeAuthorName(finalAuthor).slice(0, 120),
        platformAuthorId: fallbackWork?.platformAuthorId ?? null,
        genderChannel: input.genderChannel,
        mainCategory: mainCategory.slice(0, 80),
        subCategory: "",
        tags: tags.length > 0 ? [...tags] : [...(fallbackWork?.tags ?? [])],
        stylelabDomain: null,
        serialStatus,
        wordCount,
        chapterCount: fallbackWork?.chapterCount ?? null,
        introText,
        coverUrl: fallbackWork?.coverUrl ?? null,
        sourceUrl: `${input.baseUrl}/page/${bookId}`,
        latestChapterTitle: fallbackWork?.latestChapterTitle ?? null,
        latestUpdatedAt: null,
        isNonfictionFlag: nonfic.isNonfiction,
        primaryMetricKey: "read_count",
        primaryMetricValue: readCount,
        extraMetrics,
    };

    return {
        work,
        boardId: input.boardId,
        subGenreKey: mainCategory,
        rankPos: typeof rawBook.currentPos === "number" && rawBook.currentPos >= 1 ? Math.trunc(rawBook.currentPos) : input.rankPos,
        primaryMetricKey: "read_count",
        primaryMetricValue: readCount,
        metricRawText: readCount !== null ? String(readCount) : null,
        extraMetrics,
    };
}

function extractHtmlArticleBlock(html: string): string {
    const match = /<div[^>]+class="[^"]*muye-reader-content[^"]*"[^>]*>([\s\S]*?)<\/div>/iu.exec(html)
        ?? /<article\b[^>]*>([\s\S]*?)<\/article>/iu.exec(html);
    return match?.[1] ?? "";
}

async function fetchFanqieLibraryViaCdp(
    spec: FanqieBoardInternalSpec,
    baseUrl: string,
    fetchPlaintextBookInfo: (bookId: string, gender: GenderChannel, ctx: ProviderContext) => Promise<NormalizedWork | null>,
    ctx: ProviderContext,
): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
    if (!ctx.allowCdp || ctx.cdp === undefined) {
        return {
            status: "skipped",
            code: "cdp-unavailable",
            message: "Fanqie library requires Chrome CDP (Mode B), which is disabled or unavailable",
            retryableWithCdp: true,
        };
    }

    const targetUrl = spec.libraryUrl ?? `${baseUrl}/library/`;
    try {
        const bookIds = await ctx.cdp.withPage(
            targetUrl,
            async (page) => {
                return page.evaluateJson<readonly string[]>(
                    `JSON.stringify(Array.from(document.querySelectorAll('a[href*="/page/"]')).map(function(a){var m=(a.getAttribute('href')||'').match(/\\/page\\/(\\d+)/);return m?m[1]:'';}).filter(Boolean))`,
                    ctx.signal,
                );
            },
            {
                signal: ctx.signal,
                unattended: ctx.unattended,
                contentReadySelector: 'a[href*="/page/"]',
            },
        );

        const uniqueIds = [...new Set(bookIds)].slice(0, Math.min(30, ctx.budget.maxItems));
        const entries: NormalizedRankEntry[] = [];
        for (let idx = 0; idx < uniqueIds.length; idx += 1) {
            const work = await fetchPlaintextBookInfo(uniqueIds[idx]!, spec.descriptor.genderChannel, ctx);
            if (work === null) continue;
            const readCount = typeof work.extraMetrics.read_count === "number" ? work.extraMetrics.read_count : null;
            entries.push({
                work,
                boardId: spec.descriptor.boardId,
                subGenreKey: work.mainCategory || "all",
                rankPos: entries.length + 1,
                primaryMetricKey: "read_count",
                primaryMetricValue: readCount,
                metricRawText: readCount !== null ? String(readCount) : null,
                extraMetrics: work.extraMetrics,
            });
        }

        const quality = evaluateBoardQuality(entries, {board: spec.descriptor});
        if (!quality.ok) {
            return {status: "failed", code: quality.code, message: quality.reason, retryableWithCdp: false};
        }

        return {
            status: quality.partialMissingFields.length > 0 ? "partial" : "ok",
            modeUsed: "cdp",
            data: {
                boardId: spec.descriptor.boardId,
                platform: "fanqie",
                snapshotDate: ctx.snapshotDate,
                plannedDepth: 30,
                coveredDepth: entries.length,
                entries,
                sourceUrl: targetUrl,
            },
            warnings: quality.warnings,
            ...(quality.partialMissingFields.length > 0 ? {partialMissingFields: quality.partialMissingFields} : {}),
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

async function fetchFanqieRankViaCdp(
    spec: FanqieBoardInternalSpec,
    baseUrl: string,
    fetchPlaintextBookInfo: (bookId: string, gender: GenderChannel, ctx: ProviderContext) => Promise<NormalizedWork | null>,
    ctx: ProviderContext,
): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
    const rankUrl = `${baseUrl}/rank/${String(spec.genderParam)}_${String(spec.rankMold)}_${spec.entryCategoryId}`;
    return fetchFanqieLibraryViaCdp({...spec, libraryUrl: rankUrl}, baseUrl, fetchPlaintextBookInfo, ctx);
}
