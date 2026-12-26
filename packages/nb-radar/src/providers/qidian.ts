/**
 * 起点中文网（`qidian`）三模数据源提供方（radar.data-layer 输出 9、12，radar.corpus 输出 1–6）。
 *
 * 采集路径：
 * - Mode A（直连 `m.qidian.com` 移动端 SSR）：
 *   1. 提取 `<script id="vite-plugin-ssr_pageContext">` JSON，免浏览器采集月票榜、畅销榜、签约新书榜、
 *      公众新书榜、新人新书榜、推荐榜、阅读指数榜、书友粉丝榜与更新榜；
 *   2. `/book/{bid}/` 获取书籍详情与标签、`/book/{bid}/catalog/` 获取分卷目录；
 *   3. `/chapter/{bid}/{cid}/` 获取免费章正文，严格将 `chapterInfo.content`（`bodyText`）与
 *      `chapterInfo.authorSay`（`authorPsText`）物理分离；遇 VIP 未购拦截章返回 `auth_required`，绝不将残章当全文入库。
 * - Mode B（本机 Chrome CDP）：
 *   1. 采集 PC 端「连载 · 30 万字以下 · 3 日内更新 · 人气排序」潜力新书书库，下载白名单 CDN `qd_anti_spider/*.ttf`，
 *      用零依赖 `parseQidianAntiSpiderFont` 解码字数密文；
 *   2. 采集移动端未开放的 PC 完本榜（`fin`）、收藏榜（`collect`）与独立新人签约新书榜（`newsign`）；
 *   3. 采集起点阅读页「本章说」段落级评论（`data-segid`）、章评、整书书评及用户本机已登录已购 VIP 章节正文。
 */

import type {
    ChapterTocItem,
    FetchedBoardPayload,
    FetchedChapterPayload,
    GenderChannel,
    MetricDescriptor,
    NormalizedRankEntry,
    NormalizedWork,
    PlatformCapabilities,
    RadarBoardDescriptor,
    RadarFetchOutcome,
    RawCommentInput,
} from "../contracts";
import {detectNonfictionWork} from "../analytics/nonfiction";
import {buildFetchedChapterPayload, cleanChapterHtmlToText} from "../corpus/paragraphs";
import type {RawParagraphCommentBundle} from "../corpus/redaction";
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
import type {FetchedChapterCommentsBundle, RadarProviderContext, RadarSourceProvider} from "./types";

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

export const QIDIAN_METRICS: readonly MetricDescriptor[] = [
    {
        key: "monthly_tickets",
        label: "月票",
        unit: "票",
        format: "compact",
        primary: true,
        metricGroup: "qidian_yuepiao",
        higherIsBetter: true,
        description: "起点月票榜当月公开月票数",
    },
    {
        key: "total_recommend",
        label: "总推荐",
        unit: "票",
        format: "compact",
        primary: false,
        metricGroup: "qidian_recommend",
        higherIsBetter: true,
    },
    {
        key: "favorites",
        label: "收藏数",
        unit: "人",
        format: "compact",
        primary: false,
        metricGroup: "qidian_favorites",
        higherIsBetter: true,
    },
    {
        key: "rank_value",
        label: "榜单指标值",
        format: "compact",
        primary: false,
        metricGroup: "qidian_rank_value",
        higherIsBetter: true,
    },
];

export const QIDIAN_CAPABILITIES: PlatformCapabilities = {
    boards: "full",
    library: "cdp_only",
    bookDetail: "full",
    toc: "full",
    freeChapterContent: "full",
    vipChapterContent: "auth_cdp_only",
    bookReviews: "cdp_only",
    chapterComments: "cdp_only",
    paragraphComments: "cdp_only",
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
            boardId: "qidian:yuepiao",
            platform: "qidian",
            kind: "monthly_ticket",
            genderChannel: "male",
            label: "月票榜",
            metricGroup: "qidian_yuepiao",
            primaryMetricKey: "monthly_tickets",
            perGenreCap: null,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: false,
        },
        mobilePath: "/rank/yuepiao/",
        pcUrl: "https://www.qidian.com/rank/yuepiao/",
    },
    {
        descriptor: {
            boardId: "qidian:hotsales",
            platform: "qidian",
            kind: "sales",
            genderChannel: "male",
            label: "畅销榜",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            perGenreCap: null,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: false,
        },
        mobilePath: "/rank/hotsales/",
        pcUrl: "https://www.qidian.com/rank/hotsales/",
    },
    {
        descriptor: {
            boardId: "qidian:signnewbook",
            platform: "qidian",
            kind: "new_book",
            genderChannel: "male",
            label: "签约作者新书榜",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            perGenreCap: null,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: true,
        },
        mobilePath: "/rank/sign/",
        pcUrl: "https://www.qidian.com/rank/signnewbook/",
    },
    {
        descriptor: {
            boardId: "qidian:pubnewbook",
            platform: "qidian",
            kind: "new_book",
            genderChannel: "male",
            label: "公众作者新书榜",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            perGenreCap: null,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: true,
        },
        mobilePath: "/rank/newbook/",
        pcUrl: "https://www.qidian.com/rank/pubnewbook/",
    },
    {
        descriptor: {
            boardId: "qidian:newauthor",
            platform: "qidian",
            kind: "new_author",
            genderChannel: "male",
            label: "新人作者新书榜",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            perGenreCap: null,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: true,
        },
        mobilePath: "/rank/newauthor/",
        pcUrl: "https://www.qidian.com/rank/newauthor/",
    },
    {
        descriptor: {
            boardId: "qidian:recom",
            platform: "qidian",
            kind: "recommend",
            genderChannel: "male",
            label: "推荐榜",
            metricGroup: "qidian_recommend",
            primaryMetricKey: "total_recommend",
            perGenreCap: null,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: false,
        },
        mobilePath: "/rank/rec/",
        pcUrl: "https://www.qidian.com/rank/recom/",
    },
    {
        descriptor: {
            boardId: "qidian:readindex",
            platform: "qidian",
            kind: "read",
            genderChannel: "male",
            label: "阅读指数榜",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            perGenreCap: null,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: false,
        },
        mobilePath: "/rank/readindex/",
        pcUrl: "https://www.qidian.com/rank/readindex/",
    },
    {
        descriptor: {
            boardId: "qidian:newfans",
            platform: "qidian",
            kind: "favorite",
            genderChannel: "male",
            label: "书友粉丝榜",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            perGenreCap: null,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: false,
        },
        mobilePath: "/rank/newfans/",
        pcUrl: "https://www.qidian.com/rank/newfans/",
    },
    {
        descriptor: {
            boardId: "qidian:update",
            platform: "qidian",
            kind: "custom",
            genderChannel: "male",
            label: "更新榜",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            perGenreCap: null,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: false,
        },
        mobilePath: "/rank/update/",
        pcUrl: "https://www.qidian.com/rank/yuepiao/",
    },
    {
        descriptor: {
            boardId: "qidian:fin",
            platform: "qidian",
            kind: "finished",
            genderChannel: "male",
            label: "完本榜",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            perGenreCap: null,
            defaultMode: "cdp",
            fallbackMode: null,
            isNewcomerBoard: false,
        },
        mobilePath: null,
        pcUrl: "https://www.qidian.com/rank/fin/",
    },
    {
        descriptor: {
            boardId: "qidian:collect",
            platform: "qidian",
            kind: "favorite",
            genderChannel: "male",
            label: "收藏榜",
            metricGroup: "qidian_favorites",
            primaryMetricKey: "favorites",
            perGenreCap: null,
            defaultMode: "cdp",
            fallbackMode: null,
            isNewcomerBoard: false,
        },
        mobilePath: null,
        pcUrl: "https://www.qidian.com/rank/collect/",
    },
    {
        descriptor: {
            boardId: "qidian:newsign",
            platform: "qidian",
            kind: "new_author",
            genderChannel: "male",
            label: "新人签约新书榜",
            metricGroup: "qidian_rank_value",
            primaryMetricKey: "rank_value",
            perGenreCap: null,
            defaultMode: "cdp",
            fallbackMode: null,
            isNewcomerBoard: true,
        },
        mobilePath: null,
        pcUrl: "https://www.qidian.com/rank/newsign/",
    },
    {
        descriptor: {
            boardId: "qidian:male_library_300k",
            platform: "qidian",
            kind: "library",
            genderChannel: "male",
            label: "男频连载·3日更新·≤30万字人气书库",
            metricGroup: "qidian_library",
            primaryMetricKey: null,
            perGenreCap: null,
            defaultMode: "cdp",
            fallbackMode: null,
            isNewcomerBoard: true,
        },
        mobilePath: null,
        pcUrl: "https://www.qidian.com/all/action0-size1-update1/",
        isLibrary: true,
    },
];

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

export function createQidianProvider(options: QidianProviderOptions = {}): RadarSourceProvider {
    const mobileBase = (options.mobileBaseUrl ?? QIDIAN_MOBILE_BASE).replace(/\/$/u, "");
    const pcBase = (options.pcBaseUrl ?? QIDIAN_PC_BASE).replace(/\/$/u, "");
    const allowedHosts = [...new Set([
        ...QIDIAN_ALLOWED_HOSTS,
        new URL(mobileBase).hostname,
        new URL(pcBase).hostname,
    ])];

    const ttfFontCache = new Map<string, Promise<Map<number, string> | null>>();

    const loadQidianTtfDigitMap = (fontUrl: string, ctx: RadarProviderContext): Promise<Map<number, string> | null> => {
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
                ctx.onDiagnostic?.({
                    level: "warn",
                    event: "radar.qidian-font-failed",
                    message: "failed to parse Qidian anti-spider TTF font",
                    data: {fontUrl, error: err instanceof Error ? err.message : String(err)},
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
        primaryHeatMetric: "monthly_tickets",
        metrics: QIDIAN_METRICS,
        boards: QIDIAN_BOARD_SPECS.map((s) => s.descriptor),
        capabilities: QIDIAN_CAPABILITIES,

        async fetchBoard(boardId: string, ctx: RadarProviderContext): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
            const spec = QIDIAN_BOARD_SPECS.find((s) => s.descriptor.boardId === boardId);
            if (spec === undefined) {
                return {status: "failed", code: "network_error", message: `unknown Qidian boardId "${boardId}"`, retryableWithCdp: false};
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
                return {
                    status: "failed",
                    code: htmlRes.kind === "cancelled" ? "cancelled" : htmlRes.kind === "rate_limited" ? "rate_limited" : "network_error",
                    message: htmlRes.message,
                    retryableWithCdp: htmlRes.kind !== "cancelled",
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

            const quality = evaluateBoardQuality(entries, {
                minEntries: 1,
                requireCategory: true,
                requirePrimaryMetric: false,
            });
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
                    entries,
                    sourceUrl: url,
                },
                warnings: quality.warnings,
            };
        },

        async fetchBookDetail(platformWorkId: string, ctx: RadarProviderContext): Promise<RadarFetchOutcome<NormalizedWork>> {
            const url = `${mobileBase}/book/${encodeURIComponent(platformWorkId)}/`;
            const htmlRes = await ctx.http.getText(url, {
                headers: {"User-Agent": MOBILE_UA, Referer: `${mobileBase}/`},
                allowedHosts,
                signal: ctx.signal,
            });
            if (!htmlRes.ok) {
                return {
                    status: "failed",
                    code: htmlRes.kind === "cancelled" ? "cancelled" : "network_error",
                    message: htmlRes.message,
                    retryableWithCdp: true,
                };
            }

            const pageData = extractQidianMobilePageData(htmlRes.data);
            const bookInfo = typeof pageData?.bookInfo === "object" && pageData.bookInfo !== null
                ? (pageData.bookInfo as Record<string, unknown>)
                : null;
            if (bookInfo === null) {
                return {status: "failed", code: "schema_drift", message: "Qidian mobile book detail missing bookInfo", retryableWithCdp: true};
            }

            const title = stripCipherCodepoints(String(bookInfo.bName ?? bookInfo.bookName ?? "").trim());
            if (title === "") {
                return {status: "failed", code: "schema_drift", message: "Qidian mobile book detail missing title", retryableWithCdp: true};
            }
            const authorRaw = stripCipherCodepoints(String(bookInfo.bAuth ?? bookInfo.author ?? "").trim());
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
                genderChannel,
                mainCategory,
                subCategory,
                tags,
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
                extraMetrics,
            };

            return {status: "ok", modeUsed: "direct", data: work, warnings: []};
        },

        async fetchToc(platformWorkId: string, ctx: RadarProviderContext): Promise<RadarFetchOutcome<readonly ChapterTocItem[]>> {
            const url = `${mobileBase}/book/${encodeURIComponent(platformWorkId)}/catalog/`;
            const htmlRes = await ctx.http.getText(url, {
                headers: {"User-Agent": MOBILE_UA, Referer: `${mobileBase}/book/${encodeURIComponent(platformWorkId)}/`},
                allowedHosts,
                signal: ctx.signal,
            });
            if (!htmlRes.ok) {
                return {
                    status: "failed",
                    code: htmlRes.kind === "cancelled" ? "cancelled" : "network_error",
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
                return {status: "failed", code: "schema_drift", message: "Qidian catalog SSR returned 0 chapters", retryableWithCdp: true};
            }
            return {status: "ok", modeUsed: "direct", data: items, warnings: []};
        },

        async fetchChapterContent(
            platformWorkId: string,
            chapterId: string,
            chapterOpts: {readonly chapterIndex?: number; readonly chapterTitle?: string; readonly volumeName?: string | null; readonly includeVip?: boolean},
            ctx: RadarProviderContext,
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
                            if (chapterOpts.includeVip === true && ctx.allowCdp && ctx.cdp !== undefined && ctx.cdp !== null) {
                                return fetchQidianChapterViaCdp(platformWorkId, chapterId, chapterOpts, pcBase, ctx, "direct");
                            }
                            return {
                                status: "skipped",
                                code: "auth_required",
                                message: "VIP chapter is locked; requires logged-in & purchased Chrome CDP session",
                                retryableWithCdp: true,
                            };
                        }

                        const rawContentHtml = String(chapterInfo.content ?? "");
                        const rawAuthorSayHtml = String(chapterInfo.authorSay ?? "");
                        const bodyText = cleanChapterHtmlToText(rawContentHtml);
                        const authorPsText = cleanChapterHtmlToText(rawAuthorSayHtml);

                        if (bodyText !== "" || authorPsText !== "") {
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
                                publishedAt: typeof chapterInfo.updateTime === "string" ? chapterInfo.updateTime : null,
                                bodyText,
                                authorPsText: authorPsText !== "" ? authorPsText : null,
                            });
                            return {status: "ok", modeUsed: "direct", data: payload, warnings: []};
                        }
                    }
                }
            }

            if (ctx.allowCdp && ctx.cdp !== undefined && ctx.cdp !== null) {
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
                code: "auth_required",
                message: "chapter content unavailable via direct SSR and CDP is disabled",
                retryableWithCdp: true,
            };
        },

        async fetchBookReviews(
            platformWorkId: string,
            reviewOpts: {readonly limit?: number},
            ctx: RadarProviderContext,
        ): Promise<RadarFetchOutcome<readonly RawCommentInput[]>> {
            if (!ctx.allowCdp || ctx.cdp === undefined || ctx.cdp === null) {
                return {
                    status: "skipped",
                    code: "cdp_unavailable",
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
                        onCaptchaWaiting: ctx.onCaptchaWaiting,
                        onCaptchaResolved: ctx.onCaptchaResolved,
                    },
                );
                return {status: "ok", modeUsed: "cdp", data: reviews, warnings: []};
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                return {
                    status: /cdp/iu.test(msg) ? "skipped" : "failed",
                    code: /captcha/iu.test(msg) ? "captcha_timeout" : /cdp/iu.test(msg) ? "cdp_unavailable" : "network_error",
                    message: msg,
                    retryableWithCdp: false,
                };
            }
        },

        async fetchChapterAndParagraphComments(
            platformWorkId: string,
            chapterId: string,
            paragraphs: FetchedChapterPayload["paragraphs"],
            ctx: RadarProviderContext,
        ): Promise<RadarFetchOutcome<FetchedChapterCommentsBundle>> {
            if (!ctx.allowCdp || ctx.cdp === undefined || ctx.cdp === null) {
                return {
                    status: "skipped",
                    code: "cdp_unavailable",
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
                            readonly chapterComments: readonly RawCommentInput[];
                            readonly paragraphBundles: readonly RawParagraphCommentBundle[];
                        }>(
                            `JSON.stringify((function(){
                                if (typeof window.__NBOOK_QD_REVIEW_DATA__ === 'object' && window.__NBOOK_QD_REVIEW_DATA__) {
                                    return window.__NBOOK_QD_REVIEW_DATA__;
                                }
                                var pEls = Array.from(document.querySelectorAll('[data-segid], main p, .read-content p'));
                                var bundles = [];
                                pEls.forEach(function(el, idx){
                                    var badge = el.querySelector('.review-count, .seg-count, [data-review-count]');
                                    var countText = badge ? (badge.getAttribute('data-review-count') || badge.textContent || '') : (el.getAttribute('data-count') || '');
                                    var cnt = parseInt(String(countText).replace(/\\D+/g, ''), 10) || 0;
                                    if (cnt > 0) {
                                        bundles.push({ paraIndex: idx, reportedCommentCount: cnt, comments: [] });
                                    }
                                });
                                return { chapterComments: [], paragraphBundles: bundles };
                            })())`,
                            ctx.signal,
                        );
                    },
                    {
                        signal: ctx.signal,
                        contentReadySelector: "[data-segid], main p, .read-content p",
                        onCaptchaWaiting: ctx.onCaptchaWaiting,
                        onCaptchaResolved: ctx.onCaptchaResolved,
                    },
                );

                // 确保 paraIndex 落在当前已入库章节段落范围内
                const maxIdx = paragraphs.length;
                const validBundles = extracted.paragraphBundles.filter((b) => b.paraIndex >= 0 && b.paraIndex < maxIdx);
                return {
                    status: "ok",
                    modeUsed: "cdp",
                    data: {
                        chapterComments: extracted.chapterComments,
                        paragraphBundles: validBundles,
                    },
                    warnings: [],
                };
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                return {
                    status: /cdp/iu.test(msg) ? "skipped" : "failed",
                    code: /captcha/iu.test(msg) ? "captcha_timeout" : /cdp/iu.test(msg) ? "cdp_unavailable" : "network_error",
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
    const rankMetricNum = parseChineseCountNumber(rankCntRaw);
    const totalRecommend = parseChineseCountNumber(record.totalRecommend ?? record.recommendCount);
    const rankPos = typeof record.rankNum === "number" && record.rankNum >= 1 ? Math.trunc(record.rankNum) : fallbackRank;
    const introText = stripCipherCodepoints(String(record.desc ?? "").replace(/\s+/gu, " ").trim()).slice(0, 2000);

    const extraMetrics: Record<string, number | string | boolean | null> = {};
    if (board.primaryMetricKey !== null && rankMetricNum !== null) {
        extraMetrics[board.primaryMetricKey] = rankMetricNum;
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
        extraMetrics,
    };

    return {
        work,
        boardId: board.boardId,
        subGenreKey: mainCategory,
        rankPos,
        primaryMetricKey: board.primaryMetricKey,
        primaryMetricValue: rankMetricNum,
        metricRawText: rankCntRaw !== undefined && rankCntRaw !== null && String(rankCntRaw).trim() !== "" ? String(rankCntRaw).trim() : null,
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
    loadQidianTtfDigitMap: (fontUrl: string, ctx: RadarProviderContext) => Promise<Map<number, string> | null>,
    ctx: RadarProviderContext,
): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
    if (!ctx.allowCdp || ctx.cdp === undefined || ctx.cdp === null) {
        return {
            status: "skipped",
            code: "cdp_unavailable",
            message: "Qidian 300k-word library requires Chrome CDP (Mode B), which is disabled or unavailable",
            retryableWithCdp: true,
        };
    }

    const pages = Math.min(10, Math.max(1, ctx.libraryPages ?? 1));
    const entries: NormalizedRankEntry[] = [];
    const warnings: string[] = [];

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
                    contentReadySelector: "li[data-rid], .book-img-text ul li",
                    onCaptchaWaiting: ctx.onCaptchaWaiting,
                    onCaptchaResolved: ctx.onCaptchaResolved,
                },
            );

            const fontMaps = new Map<string, Map<number, string> | null>();
            for (const [fontName, fontUrl] of Object.entries(snap.fontUrls)) {
                fontMaps.set(fontName, await loadQidianTtfDigitMap(fontUrl, ctx));
            }

            for (const item of snap.items) {
                const cleanTitle = stripCipherCodepoints(item.title);
                if (cleanTitle === "" || containsCipherCodepoints(cleanTitle)) continue;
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
                    extraMetrics: {},
                };

                entries.push({
                    work,
                    boardId: spec.descriptor.boardId,
                    subGenreKey: mainCategory,
                    rankPos: entries.length + 1,
                    primaryMetricKey: null,
                    primaryMetricValue: null,
                    metricRawText: null,
                    extraMetrics: {},
                });
            }
        }

        const quality = evaluateBoardQuality(entries, {minEntries: 1, requireCategory: true, requirePrimaryMetric: false});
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
                entries,
                sourceUrl: spec.pcUrl,
            },
            warnings: [...warnings, ...quality.warnings],
        };
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const code = /captcha/iu.test(msg) ? "captcha_timeout" : /cdp/iu.test(msg) ? "cdp_unavailable" : "network_error";
        return {status: code === "cdp_unavailable" ? "skipped" : "failed", code, message: msg, retryableWithCdp: false};
    }
}

async function fetchQidianPcRankViaCdp(
    spec: QidianBoardSpec,
    pcBase: string,
    ctx: RadarProviderContext,
): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
    return fetchQidianLibraryViaCdp(spec, pcBase, () => Promise.resolve(null), ctx);
}

async function fetchQidianChapterViaCdp(
    platformWorkId: string,
    chapterId: string,
    chapterOpts: {readonly chapterIndex?: number; readonly chapterTitle?: string; readonly volumeName?: string | null; readonly includeVip?: boolean},
    pcBase: string,
    ctx: RadarProviderContext,
    degradedFrom?: "direct",
): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
    if (ctx.cdp === undefined || ctx.cdp === null) {
        return {status: "skipped", code: "cdp_unavailable", message: "Chrome CDP session unavailable", retryableWithCdp: true};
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
            }>(
                `JSON.stringify((function(){
                    var payBox = document.querySelector('.subscribe-wrap, .vip-limit-wrap, [class*="subscribe-box"]');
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
                        isVip: !!document.querySelector('[class*="vip"]')
                    };
                })())`,
                ctx.signal,
            ),
            {
                signal: ctx.signal,
                contentReadySelector: "main p, .read-content p, .subscribe-wrap",
                onCaptchaWaiting: ctx.onCaptchaWaiting,
                onCaptchaResolved: ctx.onCaptchaResolved,
            },
        );

        if (dom.locked || dom.paragraphs.length === 0) {
            return {
                status: "skipped",
                code: "auth_required",
                message: "chapter is behind Qidian VIP subscription wall in current Chrome profile",
                retryableWithCdp: false,
            };
        }

        const bodyText = dom.paragraphs.map((p) => p.text).join("\n");
        const nativeIds = dom.paragraphs.map((p) => (p.segId !== "" ? p.segId : null));
        const payload = buildFetchedChapterPayload({
            workUid: `qidian:${platformWorkId}`,
            chapterId,
            chapterIndex: chapterOpts.chapterIndex ?? 1,
            volumeName: chapterOpts.volumeName ?? null,
            chapterTitle: stripCipherCodepoints(chapterOpts.chapterTitle ?? (dom.title || `第${String(chapterOpts.chapterIndex ?? 1)}章`)),
            isVip: dom.isVip,
            bodyText,
            authorPsText: dom.authorSay !== "" ? dom.authorSay : null,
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
        const msg = err instanceof Error ? err.message : String(err);
        return {
            status: /cdp/iu.test(msg) ? "skipped" : "failed",
            code: /captcha/iu.test(msg) ? "captcha_timeout" : /cdp/iu.test(msg) ? "cdp_unavailable" : "network_error",
            message: msg,
            retryableWithCdp: false,
        };
    }
}
