/**
 * 晋江文学城（`jjwxc`）v2 `RadarSourceProvider` 实现（docs/specs/radar/data-layer.md 输出 13；
 * docs/specs/radar/content-comments-and-corpus.md 输出 1–6）。
 */

import {computeSourcePeriodKey, isRadarFetchSuccess} from "../../contracts";
import type {
    ChapterParagraph,
    ChapterTocItem,
    FetchChapterOptions,
    FetchedBoardPayload,
    FetchedBookReviewsBundle,
    FetchedChapterCommentsBundle,
    FetchedChapterPayload,
    MetricDescriptor,
    NormalizedRankEntry,
    NormalizedWork,
    PlatformCapabilities,
    ProviderContext,
    RadarBoardDescriptor,
    RadarFetchOutcome,
    RadarSourceProvider,
    RawCommentInput,
    ReasonCode,
} from "../../contracts";
import {detectNonfictionWork} from "../../analytics/nonfiction";
import {buildFetchedChapterPayload} from "../../corpus/paragraphs";
import {isRadarError} from "../../errors";
import {evaluateBoardQuality} from "../../http/drift";
import {normalizeAuthorName} from "../../manual/parser";
import {
    buildJjwxcCommentsPageExtractScript,
    buildJjwxcToptenCdpScript,
    buildJjwxcVipChapterExtractScript,
    type JjwxcCdpBoardRawResult,
    type JjwxcCdpChapterRawResult,
    type JjwxcCdpCommentsRawResult,
} from "./cdp-scripts";
import {
    inferJjwxcGenderChannel,
    JJWXC_ALLOWED_HOSTS,
    JJWXC_APP_CDN_BASICINFO_URL,
    JJWXC_BOARDS,
    JJWXC_CAPABILITIES,
    JJWXC_HOMEPAGE_URL,
    JJWXC_METRICS,
    JJWXC_ONEBOOK_BASE_URL,
} from "./descriptors";
import {
    decodeJjwxcGb18030,
    mapJjwxcPlatformSentimentTag,
    mergeJjwxcBoardEntryWithDetail,
    parseJjwxcAppCdnBasicInfo,
    parseJjwxcChapterHtml,
    parseJjwxcCommentsHtml,
    parseJjwxcIsoTimestamp,
    parseJjwxcOnebookDetailAndTocHtml,
    parseJjwxcToptenHtml,
} from "./parsers";

export interface JjwxcProviderOptions {
    readonly defaultEnrichDetailTopN?: number;
    readonly defaultDetailTotalLimit?: number;
}

function mapHttpFailureReason(kind: "challenge" | "rate-limited" | "proxy-unsupported" | "http-error" | "network-error" | "cancelled"): ReasonCode {
    switch (kind) {
        case "rate-limited":
        case "challenge":
            return "rate-limited";
        case "proxy-unsupported":
            return "proxy-unsupported";
        default:
            return "network-error";
    }
}

function classifyCdpError(error: unknown): {readonly status: "skipped" | "failed" | "cancelled"; readonly code: ReasonCode | null; readonly message: string} {
    if (isRadarError(error)) {
        if (error.code === "captcha-timeout") return {status: "skipped", code: "captcha-timeout", message: error.message};
        if (error.code === "auth-required") return {status: "skipped", code: "auth-required", message: error.message};
        if (error.code === "cdp-unavailable" || error.code === "cdp-unconfirmed-target") {
            return {status: "skipped", code: "cdp-unavailable", message: error.message};
        }
    }
    const msg = error instanceof Error ? error.message : String(error);
    if (/abort|cancel/iu.test(msg)) return {status: "cancelled", code: null, message: msg};
    return {status: "failed", code: "network-error", message: msg};
}

export class JjwxcProvider implements RadarSourceProvider {
    readonly platform = "jjwxc" as const;
    readonly displayName = "晋江文学城";
    readonly homepageUrl = JJWXC_HOMEPAGE_URL;
    readonly primaryHeatMetric = "favorites";
    readonly metrics: readonly MetricDescriptor[] = JJWXC_METRICS;
    readonly boards: readonly RadarBoardDescriptor[] = JJWXC_BOARDS;
    readonly capabilities: PlatformCapabilities = JJWXC_CAPABILITIES;

    private readonly defaultEnrichDetailTopN: number;
    private readonly defaultDetailTotalLimit: number;

    constructor(options: JjwxcProviderOptions = {}) {
        this.defaultEnrichDetailTopN = options.defaultEnrichDetailTopN ?? 0;
        this.defaultDetailTotalLimit = options.defaultDetailTotalLimit ?? 60;
    }

    private findBoard(boardId: string): RadarBoardDescriptor | undefined {
        return this.boards.find((b) => b.boardId === boardId || b.aliases?.includes(boardId));
    }

    private async fetchGb18030Page(
        url: string,
        ctx: ProviderContext,
        referer?: string,
    ): Promise<{readonly ok: true; readonly html: string} | {readonly ok: false; readonly kind: "challenge" | "rate-limited" | "proxy-unsupported" | "http-error" | "network-error" | "cancelled"; readonly message: string}> {
        const res = await ctx.http.getBytes(url, {
            signal: ctx.signal,
            allowedHosts: JJWXC_ALLOWED_HOSTS,
            headers: {
                Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                ...(referer ? {Referer: referer} : {}),
            },
        });
        if (!res.ok) {
            return {ok: false, kind: res.kind, message: res.message};
        }
        return {ok: true, html: decodeJjwxcGb18030(res.data)};
    }

    async fetchBookDetail(platformWorkId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<NormalizedWork>> {
        const warnings: string[] = [];
        const cdnUrl = `${JJWXC_APP_CDN_BASICINFO_URL}?novelId=${encodeURIComponent(platformWorkId)}`;
        const cdnRes = await ctx.http.getText(cdnUrl, {
            signal: ctx.signal,
            allowedHosts: JJWXC_ALLOWED_HOSTS,
            headers: {Accept: "application/json, text/plain, */*"},
        });
        if (cdnRes.ok) {
            const parsed = parseJjwxcAppCdnBasicInfo(cdnRes.data, platformWorkId);
            if (parsed !== null) {
                return {
                    status: "ok",
                    modeUsed: "direct",
                    data: parsed,
                    warnings,
                };
            }
            warnings.push("app-cdn JSON payload missing required fields; falling back to onebook.php");
        } else if (cdnRes.kind === "cancelled") {
            return {status: "cancelled", code: null, message: cdnRes.message, retryableWithCdp: false};
        } else if (cdnRes.kind === "proxy-unsupported") {
            return {status: "failed", code: "proxy-unsupported", message: cdnRes.message, retryableWithCdp: false};
        } else {
            warnings.push(`app-cdn request failed (${cdnRes.message}); falling back to onebook.php`);
        }

        const onebookUrl = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(platformWorkId)}`;
        const htmlRes = await this.fetchGb18030Page(onebookUrl, ctx, JJWXC_HOMEPAGE_URL);
        if (!htmlRes.ok) {
            if (htmlRes.kind === "cancelled") {
                return {status: "cancelled", code: null, message: htmlRes.message, retryableWithCdp: false};
            }
            return {
                status: "failed",
                code: mapHttpFailureReason(htmlRes.kind),
                message: htmlRes.message,
                retryableWithCdp: htmlRes.kind === "challenge",
            };
        }

        const {detail} = parseJjwxcOnebookDetailAndTocHtml(htmlRes.html, platformWorkId);
        if (detail === null) {
            return {
                status: "failed",
                code: "schema-drift",
                message: `Failed to parse JJWXC book detail for novelId=${platformWorkId}`,
                retryableWithCdp: true,
            };
        }

        return {
            status: "ok",
            modeUsed: "direct",
            data: detail,
            warnings,
        };
    }

    private async enrichEntries(
        entries: readonly NormalizedRankEntry[],
        topPerChannel: number,
        totalLimit: number,
        ctx: ProviderContext,
    ): Promise<{
        readonly entries: readonly NormalizedRankEntry[];
        readonly plannedCount: number;
        readonly succeededCount: number;
        readonly warnings: readonly string[];
    }> {
        const pickedWorkIds: string[] = [];
        const perChannelCounter = new Map<string, number>();
        for (const entry of entries) {
            if (pickedWorkIds.length >= totalLimit) break;
            const currentInChannel = perChannelCounter.get(entry.subGenreKey) ?? 0;
            if (currentInChannel >= topPerChannel) continue;
            if (!pickedWorkIds.includes(entry.work.platformWorkId)) {
                pickedWorkIds.push(entry.work.platformWorkId);
                perChannelCounter.set(entry.subGenreKey, currentInChannel + 1);
            }
        }

        const detailMap = new Map<string, NormalizedWork>();
        const warnings: string[] = [];
        for (const id of pickedWorkIds) {
            if (ctx.signal.aborted) break;
            const detailOutcome = await this.fetchBookDetail(id, ctx);
            if (isRadarFetchSuccess(detailOutcome)) {
                detailMap.set(id, detailOutcome.data);
            } else {
                warnings.push(`Detail enrichment skipped for novelId=${id}: ${detailOutcome.code ?? "cancelled"}`);
            }
        }

        return {
            entries: entries.map((entry) => {
                const detail = detailMap.get(entry.work.platformWorkId);
                return detail !== undefined ? mergeJjwxcBoardEntryWithDetail(entry, detail) : entry;
            }),
            plannedCount: pickedWorkIds.length,
            succeededCount: detailMap.size,
            warnings,
        };
    }

    private async fetchBoardViaCdp(
        board: RadarBoardDescriptor,
        ctx: ProviderContext,
        degradedFromDirect: boolean,
    ): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        if (ctx.cdp === undefined || !ctx.allowCdp) {
            return {
                status: "skipped",
                code: "cdp-unavailable",
                message: `CDP session unavailable for JJWXC board ${board.boardId}`,
                retryableWithCdp: true,
            };
        }

        const url = board.sourceUrl ?? `${JJWXC_HOMEPAGE_URL}/topten.php?orderstr=12&t=0`;
        let raw: JjwxcCdpBoardRawResult;
        try {
            raw = await ctx.cdp.withPage(
                url,
                async (page) => await page.evaluateJson<JjwxcCdpBoardRawResult>(buildJjwxcToptenCdpScript(), ctx.signal),
                {signal: ctx.signal, unattended: ctx.unattended},
            );
        } catch (error) {
            const c = classifyCdpError(error);
            return {...c, retryableWithCdp: false};
        }

        if (raw.status === "captcha") {
            return {
                status: "skipped",
                code: "captcha-timeout",
                message: `JJWXC board ${board.boardId} hit captcha challenge in CDP`,
                retryableWithCdp: false,
            };
        }
        if (raw.status !== "ok" || raw.channels.length === 0) {
            return {
                status: "failed",
                code: "schema-drift",
                message: `JJWXC CDP extracted 0 channels on ${url}`,
                retryableWithCdp: false,
            };
        }

        const observedMs = ctx.clock.now();
        const observedAtIso = new Date(observedMs).toISOString();
        let entries: NormalizedRankEntry[] = [];
        for (const ch of raw.channels) {
            const genderChannel = inferJjwxcGenderChannel(ch.channelName);
            for (let idx = 0; idx < ch.books.length; idx += 1) {
                const b = ch.books[idx]!;
                const workUid = `jjwxc:${b.novelId}`;
                const extraMetrics = {
                    favorites: null,
                    nutrition_count: null,
                    platform_score_pts: null,
                    comment_count: null,
                    nutrition_per_fav: null,
                };
                entries.push({
                    work: {
                        workUid,
                        platform: "jjwxc",
                        platformWorkId: b.novelId,
                        canonicalWorkId: workUid,
                        title: b.title,
                        authorRaw: b.author,
                        authorNorm: normalizeAuthorName(b.author),
                        genderChannel,
                        mainCategory: ch.channelName,
                        subCategory: "",
                        tags: [],
                        stylelabDomain: null,
                        serialStatus: "unknown",
                        wordCount: null,
                        chapterCount: null,
                        introText: "",
                        coverUrl: null,
                        sourceUrl: `${JJWXC_ONEBOOK_BASE_URL}?novelid=${b.novelId}`,
                        latestChapterTitle: null,
                        latestUpdatedAt: null,
                        isNonfictionFlag: detectNonfictionWork({
                            title: b.title,
                            authorRaw: b.author,
                            mainCategory: ch.channelName,
                        }).isNonfiction,
                        primaryMetricKey: board.primaryMetricKey,
                        primaryMetricValue: null,
                        extraMetrics,
                    },
                    boardId: board.boardId,
                    subGenreKey: ch.channelName,
                    rankPos: idx + 1,
                    primaryMetricKey: board.primaryMetricKey,
                    primaryMetricValue: null,
                    metricRawText: null,
                    extraMetrics,
                    observedAt: observedAtIso,
                    coveredDepth: ch.books.length,
                });
            }
        }

        const warnings: string[] = [];
        const enrichTopN = ctx.budget.enrichDetailTopN ?? this.defaultEnrichDetailTopN;
        let enrichIncomplete = false;
        if (enrichTopN > 0) {
            const enriched = await this.enrichEntries(entries, enrichTopN, Math.min(ctx.budget.maxItems, this.defaultDetailTotalLimit), ctx);
            entries = [...enriched.entries];
            warnings.push(...enriched.warnings);
            enrichIncomplete = enriched.succeededCount < enriched.plannedCount;
        }

        const payload: FetchedBoardPayload = {
            boardId: board.boardId,
            platform: "jjwxc",
            snapshotDate: ctx.snapshotDate,
            observedAt: observedAtIso,
            timezone: ctx.clock.timezone(),
            sourcePeriodKey: computeSourcePeriodKey(observedMs, board.periodKind, board.resetRule),
            plannedDepth: board.plannedDepth ?? null,
            coveredDepth: entries.length,
            entries,
            excludedNonfictionCount: entries.filter((e) => e.work.isNonfictionFlag).length,
            sourceUrl: url,
            metadata: {channel_count: raw.channels.length},
        };

        const quality = evaluateBoardQuality(payload, {board});
        if (!quality.ok) {
            return {
                status: "failed",
                code: "schema-drift",
                message: quality.reason || "JJWXC CDP board failed quality gate",
                retryableWithCdp: false,
            };
        }

        const isPartial = enrichIncomplete || quality.partialMissingFields.length > 0;
        return {
            status: isPartial ? "partial" : "ok",
            modeUsed: "cdp",
            ...(degradedFromDirect ? {degradedFrom: "direct" as const} : {}),
            data: payload,
            warnings: [...warnings, ...quality.warnings],
            ...(quality.partialMissingFields.length > 0 ? {partialMissingFields: quality.partialMissingFields} : {}),
        };
    }

    async fetchBoard(boardId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        const board = this.findBoard(boardId);
        if (board === undefined) {
            return {
                status: "failed",
                code: "schema-drift",
                message: `Unknown JJWXC boardId: ${boardId}`,
                retryableWithCdp: false,
            };
        }

        if (ctx.preferredMode === "cdp") {
            return await this.fetchBoardViaCdp(board, ctx, false);
        }

        const url = board.sourceUrl ?? `${JJWXC_HOMEPAGE_URL}/topten.php?orderstr=12&t=0`;
        const htmlRes = await this.fetchGb18030Page(url, ctx, JJWXC_HOMEPAGE_URL);
        if (!htmlRes.ok) {
            if (htmlRes.kind === "cancelled") {
                return {status: "cancelled", code: null, message: htmlRes.message, retryableWithCdp: false};
            }
            if (htmlRes.kind === "proxy-unsupported") {
                return {status: "failed", code: "proxy-unsupported", message: htmlRes.message, retryableWithCdp: false};
            }
            // 429 显式限流严禁改换另一通道继续加压（radar.data-layer 输出 4）
            if (htmlRes.kind !== "rate-limited" && ctx.cdp !== undefined && ctx.allowCdp) {
                return await this.fetchBoardViaCdp(board, ctx, true);
            }
            return {
                status: "failed",
                code: mapHttpFailureReason(htmlRes.kind),
                message: htmlRes.message,
                retryableWithCdp: htmlRes.kind === "challenge",
            };
        }

        const observedMs = ctx.clock.now();
        const observedAtIso = new Date(observedMs).toISOString();
        const parsed = parseJjwxcToptenHtml(htmlRes.html, board, observedAtIso);
        if (parsed.isChallengeOrGate || parsed.entries.length === 0) {
            if (ctx.cdp !== undefined && ctx.allowCdp) {
                return await this.fetchBoardViaCdp(board, ctx, true);
            }
            return {
                status: "failed",
                code: parsed.isChallengeOrGate ? "rate-limited" : "schema-drift",
                message: parsed.isChallengeOrGate
                    ? `JJWXC ${board.boardId} hit security gate in direct mode`
                    : `JJWXC ${board.boardId} parsed 0 entries`,
                retryableWithCdp: true,
            };
        }

        let entries = [...parsed.entries];
        const warnings = [...parsed.warnings];
        const enrichTopN = ctx.budget.enrichDetailTopN ?? this.defaultEnrichDetailTopN;
        let enrichIncomplete = false;
        if (enrichTopN > 0) {
            const enriched = await this.enrichEntries(entries, enrichTopN, Math.min(ctx.budget.maxItems, this.defaultDetailTotalLimit), ctx);
            entries = [...enriched.entries];
            warnings.push(...enriched.warnings);
            enrichIncomplete = enriched.succeededCount < enriched.plannedCount;
        }

        const payload: FetchedBoardPayload = {
            boardId: board.boardId,
            platform: "jjwxc",
            snapshotDate: ctx.snapshotDate,
            observedAt: observedAtIso,
            timezone: ctx.clock.timezone(),
            sourcePeriodKey: computeSourcePeriodKey(observedMs, board.periodKind, board.resetRule),
            plannedDepth: board.plannedDepth ?? null,
            coveredDepth: entries.length,
            entries,
            excludedNonfictionCount: entries.filter((e) => e.work.isNonfictionFlag).length,
            sourceUrl: url,
            metadata: {channel_count: parsed.channelCount},
        };

        const quality = evaluateBoardQuality(payload, {board});
        if (!quality.ok) {
            if (ctx.cdp !== undefined && ctx.allowCdp) {
                return await this.fetchBoardViaCdp(board, ctx, true);
            }
            return {
                status: "failed",
                code: "schema-drift",
                message: quality.reason || `JJWXC ${board.boardId} failed board quality gate`,
                retryableWithCdp: true,
            };
        }

        const isPartial = enrichIncomplete || (enrichTopN > 0 && quality.partialMissingFields.length > 0) || (ctx.requireFullMetrics === true && quality.partialMissingFields.length > 0);
        return {
            status: isPartial ? "partial" : "ok",
            modeUsed: "direct",
            data: payload,
            warnings: [...warnings, ...quality.warnings],
            ...(quality.partialMissingFields.length > 0 ? {partialMissingFields: quality.partialMissingFields} : {}),
        };
    }

    async fetchToc(platformWorkId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<readonly ChapterTocItem[]>> {
        const url = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(platformWorkId)}`;
        const htmlRes = await this.fetchGb18030Page(url, ctx, JJWXC_HOMEPAGE_URL);
        if (!htmlRes.ok) {
            if (htmlRes.kind === "cancelled") {
                return {status: "cancelled", code: null, message: htmlRes.message, retryableWithCdp: false};
            }
            return {
                status: "failed",
                code: mapHttpFailureReason(htmlRes.kind),
                message: htmlRes.message,
                retryableWithCdp: htmlRes.kind === "challenge",
            };
        }

        const {toc} = parseJjwxcOnebookDetailAndTocHtml(htmlRes.html, platformWorkId);
        if (toc.length === 0) {
            return {
                status: "failed",
                code: "schema-drift",
                message: `Parsed 0 chapters from JJWXC onebook.php for novelId=${platformWorkId}`,
                retryableWithCdp: true,
            };
        }

        return {
            status: "ok",
            modeUsed: "direct",
            data: toc,
            warnings: [],
        };
    }

    private async fetchChapterViaCdp(
        platformWorkId: string,
        chapterId: string,
        options: FetchChapterOptions,
        ctx: ProviderContext,
        degradedFromDirect: boolean,
    ): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
        if (ctx.cdp === undefined || !ctx.allowCdp) {
            return {
                status: "skipped",
                code: options.includeVip || degradedFromDirect ? "auth-required" : "cdp-unavailable",
                message: `JJWXC VIP/authenticated chapter ${chapterId} requires an active logged-in CDP session`,
                retryableWithCdp: true,
            };
        }

        const url = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(platformWorkId)}&chapterid=${encodeURIComponent(chapterId)}`;
        let raw: JjwxcCdpChapterRawResult;
        try {
            raw = await ctx.cdp.withPage(
                url,
                async (page) => await page.evaluateJson<JjwxcCdpChapterRawResult>(buildJjwxcVipChapterExtractScript(), ctx.signal),
                {signal: ctx.signal, unattended: ctx.unattended},
            );
        } catch (error) {
            const c = classifyCdpError(error);
            return {...c, retryableWithCdp: false};
        }

        if (raw.status === "captcha") {
            return {
                status: "skipped",
                code: "captcha-timeout",
                message: raw.message ?? "JJWXC chapter hit captcha in CDP",
                retryableWithCdp: false,
            };
        }
        if (raw.status === "auth_required" || raw.status === "locked") {
            return {
                status: "skipped",
                code: "auth-required",
                message: raw.message ?? `JJWXC chapter ${chapterId} is locked or requires VIP purchase`,
                retryableWithCdp: false,
            };
        }

        const capturedAtIso = new Date(ctx.clock.now()).toISOString();
        const isVip = options.includeVip ?? options.expectedAccessTier === "vip_purchased_cdp";
        try {
            const payload = buildFetchedChapterPayload({
                workUid: `jjwxc:${platformWorkId}`,
                chapterId,
                chapterIndex: options.chapterIndex ?? 1,
                volumeName: options.volumeName ?? null,
                chapterTitle: raw.chapterTitle || options.chapterTitle || `第${String(options.chapterIndex ?? chapterId)}章`,
                isVip,
                accessTier: options.expectedAccessTier ?? (isVip ? "vip_purchased_cdp" : "login_free_cdp"),
                publishedAt: raw.publishedAtText ? parseJjwxcIsoTimestamp(raw.publishedAtText) : null,
                bodyText: raw.paragraphs.join("\n"),
                authorPsText: raw.authorPsText,
                authorNoteSeparation: "native_dom",
                capturedAt: capturedAtIso,
            });
            return {
                status: "ok",
                modeUsed: "cdp",
                ...(degradedFromDirect ? {degradedFrom: "direct" as const} : {}),
                data: payload,
                warnings: [],
            };
        } catch (error) {
            if (isRadarError(error) && error.code === "auth-required") {
                return {status: "skipped", code: "auth-required", message: error.message, retryableWithCdp: false};
            }
            return {
                status: "failed",
                code: "schema-drift",
                message: error instanceof Error ? error.message : String(error),
                retryableWithCdp: false,
            };
        }
    }

    async fetchChapterContent(
        platformWorkId: string,
        chapterId: string,
        options: FetchChapterOptions,
        ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
        if (options.expectedAccessTier === "vip_purchased_cdp" || ctx.preferredMode === "cdp") {
            return await this.fetchChapterViaCdp(platformWorkId, chapterId, options, ctx, false);
        }

        const url = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(platformWorkId)}&chapterid=${encodeURIComponent(chapterId)}`;
        const referer = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(platformWorkId)}`;
        const htmlRes = await this.fetchGb18030Page(url, ctx, referer);
        if (!htmlRes.ok) {
            if (htmlRes.kind === "cancelled") {
                return {status: "cancelled", code: null, message: htmlRes.message, retryableWithCdp: false};
            }
            if (htmlRes.kind !== "rate-limited" && htmlRes.kind !== "proxy-unsupported" && ctx.cdp !== undefined && ctx.allowCdp) {
                return await this.fetchChapterViaCdp(platformWorkId, chapterId, options, ctx, true);
            }
            return {
                status: "failed",
                code: mapHttpFailureReason(htmlRes.kind),
                message: htmlRes.message,
                retryableWithCdp: htmlRes.kind === "challenge",
            };
        }

        const capturedAtIso = new Date(ctx.clock.now()).toISOString();
        const parsed = parseJjwxcChapterHtml(htmlRes.html, {
            workId: platformWorkId,
            chapterId,
            chapterIndex: options.chapterIndex,
            volumeName: options.volumeName,
            isVip: false,
            accessTier: "public_free",
            capturedAtIso,
        });

        if (parsed.kind !== "ok") {
            if (parsed.kind === "auth-required") {
                if (options.includeVip && ctx.cdp !== undefined && ctx.allowCdp) {
                    return await this.fetchChapterViaCdp(platformWorkId, chapterId, options, ctx, true);
                }
                return {
                    status: "skipped",
                    code: "auth-required",
                    message: parsed.message,
                    retryableWithCdp: true,
                };
            }
            if (parsed.kind === "captcha-timeout") {
                return {
                    status: "skipped",
                    code: "captcha-timeout",
                    message: parsed.message,
                    retryableWithCdp: true,
                };
            }
            return {
                status: "failed",
                code: "schema-drift",
                message: parsed.message,
                retryableWithCdp: true,
            };
        }

        return {
            status: "ok",
            modeUsed: "direct",
            data: parsed.chapter,
            warnings: [],
        };
    }

    private mapCdpCommentsToRawInputs(
        rawResult: JjwxcCdpCommentsRawResult,
        targetKind: "chapter" | "book_review",
        defaultChapterId: string | null,
    ): readonly RawCommentInput[] {
        return rawResult.comments.map((item): RawCommentInput => {
            const chapterNum = item.chapterNumber ?? defaultChapterId;
            const sentiment = mapJjwxcPlatformSentimentTag(item.rating);
            return {
                rawCommentId: item.rawCommentId,
                level: targetKind,
                text: item.text,
                likeCount: item.likeCount,
                replyCount: item.replyCount,
                isAuthorReply: item.isAuthorReply,
                ratingRaw: item.rating,
                ratingScale: item.rating !== null ? 2 : null,
                platformSentimentTag: sentiment,
                sentimentSource: sentiment !== null ? "platform_tag" : null,
                readerProgressChapters:
                    targetKind === "book_review" && chapterNum !== null && /^\d+$/u.test(chapterNum)
                        ? Number.parseInt(chapterNum, 10)
                        : null,
                createdAt: item.createdAtText,
                sourceScope: "full_list",
            };
        });
    }

    async fetchChapterAndParagraphComments(
        platformWorkId: string,
        chapterId: string,
        _paragraphs: readonly ChapterParagraph[],
        ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterCommentsBundle>> {
        const url = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(platformWorkId)}&chapterid=${encodeURIComponent(chapterId)}`;

        if (ctx.preferredMode === "cdp") {
            if (ctx.cdp === undefined || !ctx.allowCdp) {
                return {
                    status: "skipped",
                    code: "cdp-unavailable",
                    message: "CDP session unavailable for JJWXC chapter comments",
                    retryableWithCdp: true,
                };
            }
            try {
                const raw = await ctx.cdp.withPage(
                    url,
                    async (page) => await page.evaluateJson<JjwxcCdpCommentsRawResult>(buildJjwxcCommentsPageExtractScript(), ctx.signal),
                    {signal: ctx.signal, unattended: ctx.unattended},
                );
                if (raw.status !== "ok") {
                    return {
                        status: "skipped",
                        code: raw.status === "captcha" ? "captcha-timeout" : "auth-required",
                        message: `JJWXC comments CDP returned ${raw.status}`,
                        retryableWithCdp: false,
                    };
                }
                const chapterComments = this.mapCdpCommentsToRawInputs(raw, "chapter", chapterId);
                return {
                    status: "ok",
                    modeUsed: "cdp",
                    data: {
                        paraCountsVisibility: "unavailable",
                        paraDetailsVisibility: "unavailable",
                        chapterCommentsVisibility: raw.hasMore ? "partial" : "complete",
                        paraSkipReason: "platform-chapter-centric",
                        totalChapterCommentCount: raw.totalCount ?? chapterComments.length,
                        chapterComments,
                        paragraphBundles: [],
                    },
                    warnings: [],
                };
            } catch (error) {
                const c = classifyCdpError(error);
                return {...c, retryableWithCdp: false};
            }
        }

        const htmlRes = await this.fetchGb18030Page(url, ctx, JJWXC_HOMEPAGE_URL);
        if (!htmlRes.ok) {
            if (htmlRes.kind === "cancelled") {
                return {status: "cancelled", code: null, message: htmlRes.message, retryableWithCdp: false};
            }
            return {
                status: "failed",
                code: mapHttpFailureReason(htmlRes.kind),
                message: htmlRes.message,
                retryableWithCdp: htmlRes.kind === "challenge",
            };
        }

        const parsed = parseJjwxcCommentsHtml(htmlRes.html, {
            workId: platformWorkId,
            defaultChapterId: chapterId,
            targetKind: "chapter",
        });

        return {
            status: "ok",
            modeUsed: "direct",
            data: {
                paraCountsVisibility: "unavailable",
                paraDetailsVisibility: "unavailable",
                chapterCommentsVisibility: parsed.hasMore ? "partial" : "complete",
                paraSkipReason: "platform-chapter-centric",
                totalChapterCommentCount: parsed.totalCount ?? parsed.rawComments.length,
                chapterComments: parsed.rawComments,
                paragraphBundles: [],
            },
            warnings: [],
        };
    }

    async fetchBookReviews(
        platformWorkId: string,
        options: {readonly limit?: number},
        ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBookReviewsBundle>> {
        const limit = options.limit ?? 20;
        const url = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(platformWorkId)}`;

        if (ctx.preferredMode === "cdp") {
            if (ctx.cdp === undefined || !ctx.allowCdp) {
                return {
                    status: "skipped",
                    code: "cdp-unavailable",
                    message: "CDP session unavailable for JJWXC book reviews",
                    retryableWithCdp: true,
                };
            }
            try {
                const raw = await ctx.cdp.withPage(
                    url,
                    async (page) => await page.evaluateJson<JjwxcCdpCommentsRawResult>(buildJjwxcCommentsPageExtractScript(), ctx.signal),
                    {signal: ctx.signal, unattended: ctx.unattended},
                );
                if (raw.status !== "ok") {
                    return {
                        status: "skipped",
                        code: raw.status === "captcha" ? "captcha-timeout" : "auth-required",
                        message: `JJWXC book reviews CDP returned ${raw.status}`,
                        retryableWithCdp: false,
                    };
                }
                const reviews = this.mapCdpCommentsToRawInputs(raw, "book_review", null).slice(0, limit);
                return {
                    status: "ok",
                    modeUsed: "cdp",
                    data: {
                        visibility: raw.hasMore ? "partial" : "complete",
                        totalReviewCount: raw.totalCount ?? reviews.length,
                        ratingScale: 2,
                        reviews,
                    },
                    warnings: [],
                };
            } catch (error) {
                const c = classifyCdpError(error);
                return {...c, retryableWithCdp: false};
            }
        }

        const htmlRes = await this.fetchGb18030Page(url, ctx, JJWXC_HOMEPAGE_URL);
        if (!htmlRes.ok) {
            if (htmlRes.kind === "cancelled") {
                return {status: "cancelled", code: null, message: htmlRes.message, retryableWithCdp: false};
            }
            return {
                status: "failed",
                code: mapHttpFailureReason(htmlRes.kind),
                message: htmlRes.message,
                retryableWithCdp: htmlRes.kind === "challenge",
            };
        }

        const parsed = parseJjwxcCommentsHtml(htmlRes.html, {
            workId: platformWorkId,
            defaultChapterId: null,
            targetKind: "book_review",
        });
        const reviews = parsed.rawComments.slice(0, limit);

        return {
            status: "ok",
            modeUsed: "direct",
            data: {
                visibility: parsed.hasMore ? "partial" : "complete",
                totalReviewCount: parsed.totalCount ?? reviews.length,
                ratingScale: 2,
                reviews,
            },
            warnings: [],
        };
    }
}

export function createJjwxcProvider(options?: JjwxcProviderOptions): JjwxcProvider {
    return new JjwxcProvider(options);
}
