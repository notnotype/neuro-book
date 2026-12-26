/**
 * 刺猬猫（`ciweimao`）v2 `RadarSourceProvider` 实现（docs/specs/radar/data-layer.md 输出 13；
 * docs/specs/radar/content-comments-and-corpus.md 输出 1–6）。
 */

import {computeSourcePeriodKey} from "../../contracts";
import type {
    ChapterParagraph,
    ChapterTocItem,
    FetchChapterOptions,
    FetchedBoardPayload,
    FetchedBookReviewsBundle,
    FetchedChapterCommentsBundle,
    FetchedChapterPayload,
    MetricDescriptor,
    NormalizedWork,
    PlatformCapabilities,
    ProviderContext,
    RadarBoardDescriptor,
    RadarFetchOutcome,
    RadarSourceProvider,
    ReasonCode,
} from "../../contracts";
import {isRadarError} from "../../errors";
import {evaluateBoardQuality} from "../../http/drift";
import {
    buildCiweimaoChapterAndTsukkomiCdpScript,
    buildCiweimaoRankIndexCdpScript,
    type CiweimaoCdpChapterAndTsukkomiRawResult,
    type CiweimaoCdpRankIndexRawResult,
} from "./cdp-scripts";
import {
    CIWEIMAO_ALLOWED_HOSTS,
    CIWEIMAO_BOARDS,
    CIWEIMAO_BOOK_BASE_URL,
    CIWEIMAO_CAPABILITIES,
    CIWEIMAO_CHAPTER_BASE_URL,
    CIWEIMAO_HOMEPAGE_URL,
    CIWEIMAO_METRICS,
    CIWEIMAO_RANK_INDEX_URL,
    CIWEIMAO_RANK_SECTIONS,
} from "./descriptors";
import {
    buildCiweimaoBoardEntries,
    isCiweimaoEncryptedOrLoginShellHtml,
    normalizeCiweimaoChapterAndTsukkomiBundle,
    parseCiweimaoBookDetailHtml,
    parseCiweimaoNumber,
    parseCiweimaoRankIndexHtml,
    type ParsedCiweimaoRankIndex,
    type RawCiweimaoRankItem,
} from "./parsers";

const DEFAULT_RANK_INDEX_CACHE_TTL_MS = 60_000;

export interface CiweimaoProviderOptions {
    readonly rankIndexCacheTtlMs?: number;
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

export class CiweimaoProvider implements RadarSourceProvider {
    readonly platform = "ciweimao" as const;
    readonly displayName = "刺猬猫";
    readonly homepageUrl = CIWEIMAO_HOMEPAGE_URL;
    readonly primaryHeatMetric = "monthly_tickets";
    readonly metrics: readonly MetricDescriptor[] = CIWEIMAO_METRICS;
    readonly boards: readonly RadarBoardDescriptor[] = CIWEIMAO_BOARDS;
    readonly capabilities: PlatformCapabilities = CIWEIMAO_CAPABILITIES;

    private readonly cacheTtlMs: number;
    private cachedRankIndex: {
        readonly httpRef: ProviderContext["http"];
        readonly parsed: ParsedCiweimaoRankIndex;
        readonly fetchedAt: number;
    } | null = null;
    private cachedChapterBundle: {
        readonly key: string;
        readonly fetchedAt: number;
        readonly raw: CiweimaoCdpChapterAndTsukkomiRawResult;
    } | null = null;

    constructor(options: CiweimaoProviderOptions = {}) {
        this.cacheTtlMs = options.rankIndexCacheTtlMs ?? DEFAULT_RANK_INDEX_CACHE_TTL_MS;
    }

    private findBoard(boardId: string): RadarBoardDescriptor | undefined {
        return this.boards.find((b) => b.boardId === boardId || b.aliases?.includes(boardId));
    }

    private async fetchBoardViaCdp(
        board: RadarBoardDescriptor,
        sectionHeader: string,
        ctx: ProviderContext,
        degradedFromDirect: boolean,
    ): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        if (ctx.cdp === undefined || !ctx.allowCdp) {
            return {
                status: "skipped",
                code: "cdp-unavailable",
                message: `CDP session unavailable for Ciweimao board ${board.boardId}`,
                retryableWithCdp: true,
            };
        }

        let raw: CiweimaoCdpRankIndexRawResult;
        try {
            raw = await ctx.cdp.withPage(
                CIWEIMAO_RANK_INDEX_URL,
                async (page) => await page.evaluateJson<CiweimaoCdpRankIndexRawResult>(buildCiweimaoRankIndexCdpScript(), ctx.signal),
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
                message: "Ciweimao rank-index hit captcha in CDP",
                retryableWithCdp: false,
            };
        }

        const matchedSection = raw.sections.find((s) => s.header === sectionHeader);
        if (!matchedSection || matchedSection.entries.length === 0) {
            return {
                status: "failed",
                code: "schema-drift",
                message: `Ciweimao section "${sectionHeader}" missing in CDP extraction`,
                retryableWithCdp: false,
            };
        }

        const observedMs = ctx.clock.now();
        const observedAtIso = new Date(observedMs).toISOString();
        const rawItems: RawCiweimaoRankItem[] = matchedSection.entries.map((e) => ({
            rank: e.rank,
            bookId: e.bookId || `rank_${String(e.rank)}_${e.title}`,
            title: e.title,
            author: e.author,
            genre: e.genre,
            metricVal: parseCiweimaoNumber(e.metricText),
            coverUrl: "",
        }));
        const entries = buildCiweimaoBoardEntries(rawItems, board, observedAtIso);

        const payload: FetchedBoardPayload = {
            boardId: board.boardId,
            platform: "ciweimao",
            snapshotDate: ctx.snapshotDate,
            observedAt: observedAtIso,
            timezone: ctx.clock.timezone(),
            sourcePeriodKey: computeSourcePeriodKey(observedMs, board.periodKind, board.resetRule),
            plannedDepth: board.plannedDepth ?? 10,
            coveredDepth: entries.length,
            entries,
            excludedNonfictionCount: entries.filter((e) => e.work.isNonfictionFlag).length,
            sourceUrl: CIWEIMAO_RANK_INDEX_URL,
        };

        const quality = evaluateBoardQuality(payload, {board});
        if (!quality.ok) {
            return {
                status: "failed",
                code: "schema-drift",
                message: quality.reason || `Ciweimao CDP ${board.boardId} failed quality gate`,
                retryableWithCdp: false,
            };
        }

        return {
            status: quality.partialMissingFields.length > 0 ? "partial" : "ok",
            modeUsed: "cdp",
            ...(degradedFromDirect ? {degradedFrom: "direct" as const} : {}),
            data: payload,
            warnings: quality.warnings,
            ...(quality.partialMissingFields.length > 0 ? {partialMissingFields: quality.partialMissingFields} : {}),
        };
    }

    async fetchBoard(boardId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        const board = this.findBoard(boardId);
        if (board === undefined) {
            return {
                status: "failed",
                code: "schema-drift",
                message: `Unknown Ciweimao boardId: ${boardId}`,
                retryableWithCdp: false,
            };
        }

        const slug = board.aliases?.[0] ?? "";
        const sectionMeta = CIWEIMAO_RANK_SECTIONS.find((s) => s.slug === slug);
        const sectionHeader = sectionMeta?.sectionHeader ?? "月票榜";

        if (ctx.preferredMode === "cdp") {
            return await this.fetchBoardViaCdp(board, sectionHeader, ctx, false);
        }

        const nowMs = ctx.clock.now();
        let parsedIndex: ParsedCiweimaoRankIndex | null = null;
        if (
            this.cachedRankIndex !== null &&
            this.cachedRankIndex.httpRef === ctx.http &&
            nowMs - this.cachedRankIndex.fetchedAt <= this.cacheTtlMs
        ) {
            parsedIndex = this.cachedRankIndex.parsed;
        }

        if (parsedIndex === null) {
            const htmlRes = await ctx.http.getText(CIWEIMAO_RANK_INDEX_URL, {
                signal: ctx.signal,
                allowedHosts: CIWEIMAO_ALLOWED_HOSTS,
                headers: {Referer: CIWEIMAO_HOMEPAGE_URL},
            });
            if (!htmlRes.ok) {
                if (htmlRes.kind === "cancelled") {
                    return {status: "cancelled", code: null, message: htmlRes.message, retryableWithCdp: false};
                }
                if (htmlRes.kind === "proxy-unsupported") {
                    return {status: "failed", code: "proxy-unsupported", message: htmlRes.message, retryableWithCdp: false};
                }
                if (htmlRes.kind !== "rate-limited" && ctx.cdp !== undefined && ctx.allowCdp) {
                    return await this.fetchBoardViaCdp(board, sectionHeader, ctx, true);
                }
                return {
                    status: "failed",
                    code: mapHttpFailureReason(htmlRes.kind),
                    message: htmlRes.message,
                    retryableWithCdp: htmlRes.kind === "challenge",
                };
            }
            parsedIndex = parseCiweimaoRankIndexHtml(htmlRes.data);
            if (!parsedIndex.isChallengeOrGate && parsedIndex.sections.size > 0) {
                this.cachedRankIndex = {
                    httpRef: ctx.http,
                    parsed: parsedIndex,
                    fetchedAt: nowMs,
                };
            }
        }

        if (parsedIndex.isChallengeOrGate) {
            if (ctx.cdp !== undefined && ctx.allowCdp) {
                return await this.fetchBoardViaCdp(board, sectionHeader, ctx, true);
            }
            return {
                status: "failed",
                code: "rate-limited",
                message: "Ciweimao rank-index hit verification challenge",
                retryableWithCdp: true,
            };
        }

        const sectionItems = parsedIndex.sections.get(sectionHeader);
        if (!sectionItems || sectionItems.length === 0) {
            if (ctx.cdp !== undefined && ctx.allowCdp) {
                return await this.fetchBoardViaCdp(board, sectionHeader, ctx, true);
            }
            return {
                status: "failed",
                code: "schema-drift",
                message: `Ciweimao rank-index missing section "${sectionHeader}"`,
                retryableWithCdp: true,
            };
        }

        const observedAtIso = new Date(nowMs).toISOString();
        const entries = buildCiweimaoBoardEntries(sectionItems, board, observedAtIso);
        const warnings: string[] = [];
        if (entries.length < 10) {
            warnings.push(`Ciweimao ${sectionHeader} returned ${String(entries.length)} items (planned Top 10)`);
        }

        const payload: FetchedBoardPayload = {
            boardId: board.boardId,
            platform: "ciweimao",
            snapshotDate: ctx.snapshotDate,
            observedAt: observedAtIso,
            timezone: ctx.clock.timezone(),
            sourcePeriodKey: computeSourcePeriodKey(nowMs, board.periodKind, board.resetRule),
            plannedDepth: board.plannedDepth ?? 10,
            coveredDepth: entries.length,
            entries,
            excludedNonfictionCount: entries.filter((e) => e.work.isNonfictionFlag).length,
            sourceUrl: CIWEIMAO_RANK_INDEX_URL,
            metadata: {total_sections_on_page: parsedIndex.sections.size},
        };

        const quality = evaluateBoardQuality(payload, {board});
        if (!quality.ok) {
            if (ctx.cdp !== undefined && ctx.allowCdp) {
                return await this.fetchBoardViaCdp(board, sectionHeader, ctx, true);
            }
            return {
                status: "failed",
                code: "schema-drift",
                message: quality.reason || `Ciweimao ${board.boardId} failed quality gate`,
                retryableWithCdp: true,
            };
        }

        return {
            status: quality.partialMissingFields.length > 0 ? "partial" : "ok",
            modeUsed: "direct",
            data: payload,
            warnings: [...warnings, ...quality.warnings],
            ...(quality.partialMissingFields.length > 0 ? {partialMissingFields: quality.partialMissingFields} : {}),
        };
    }

    async fetchBookDetail(platformWorkId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<NormalizedWork>> {
        const url = `${CIWEIMAO_BOOK_BASE_URL}/${encodeURIComponent(platformWorkId)}`;
        const htmlRes = await ctx.http.getText(url, {
            signal: ctx.signal,
            allowedHosts: CIWEIMAO_ALLOWED_HOSTS,
            headers: {Referer: CIWEIMAO_RANK_INDEX_URL},
        });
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

        const parsed = parseCiweimaoBookDetailHtml(htmlRes.data, platformWorkId);
        if (parsed.detail === null) {
            return {
                status: "failed",
                code: "schema-drift",
                message: `Failed to parse Ciweimao book detail on ${url}`,
                retryableWithCdp: true,
            };
        }

        return {
            status: "ok",
            modeUsed: "direct",
            data: parsed.detail,
            warnings: [],
        };
    }

    async fetchToc(platformWorkId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<readonly ChapterTocItem[]>> {
        const url = `${CIWEIMAO_BOOK_BASE_URL}/${encodeURIComponent(platformWorkId)}`;
        const htmlRes = await ctx.http.getText(url, {
            signal: ctx.signal,
            allowedHosts: CIWEIMAO_ALLOWED_HOSTS,
            headers: {Referer: CIWEIMAO_RANK_INDEX_URL},
        });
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

        const parsed = parseCiweimaoBookDetailHtml(htmlRes.data, platformWorkId);
        if (parsed.toc.length === 0) {
            return {
                status: "failed",
                code: "schema-drift",
                message: `Parsed 0 chapters from Ciweimao book page ${url}`,
                retryableWithCdp: true,
            };
        }

        return {
            status: "ok",
            modeUsed: "direct",
            data: parsed.toc,
            warnings: [],
        };
    }

    private async evaluateChapterAndTsukkomiViaCdp(
        platformWorkId: string,
        chapterId: string,
        ctx: ProviderContext,
    ): Promise<
        | {readonly ok: true; readonly raw: CiweimaoCdpChapterAndTsukkomiRawResult}
        | {readonly ok: false; readonly outcome: RadarFetchOutcome<never>}
    > {
        const nowMs = ctx.clock.now();
        const cacheKey = `${platformWorkId}:${chapterId}`;
        if (this.cachedChapterBundle !== null && this.cachedChapterBundle.key === cacheKey && nowMs - this.cachedChapterBundle.fetchedAt <= 15_000) {
            return {ok: true, raw: this.cachedChapterBundle.raw};
        }

        if (ctx.cdp === undefined || !ctx.allowCdp) {
            const probeUrl = `${CIWEIMAO_CHAPTER_BASE_URL}/${encodeURIComponent(chapterId)}`;
            const probe = await ctx.http.getText(probeUrl, {
                signal: ctx.signal,
                allowedHosts: CIWEIMAO_ALLOWED_HOSTS,
            });
            if (probe.ok && isCiweimaoEncryptedOrLoginShellHtml(probe.data)) {
                return {
                    ok: false,
                    outcome: {
                        status: "skipped",
                        code: "auth-required",
                        message: `Ciweimao chapter ${chapterId} returned encrypted login shell; authenticated Chrome CDP required`,
                        retryableWithCdp: true,
                    },
                };
            }
            return {
                ok: false,
                outcome: {
                    status: "skipped",
                    code: "auth-required",
                    message: "Ciweimao chapter & tsukkomi require authenticated Chrome CDP session",
                    retryableWithCdp: true,
                },
            };
        }

        const url = `${CIWEIMAO_CHAPTER_BASE_URL}/${encodeURIComponent(chapterId)}`;
        let raw: CiweimaoCdpChapterAndTsukkomiRawResult;
        try {
            raw = await ctx.cdp.withPage(
                url,
                async (page) => await page.evaluateJson<CiweimaoCdpChapterAndTsukkomiRawResult>(buildCiweimaoChapterAndTsukkomiCdpScript(), ctx.signal),
                {signal: ctx.signal, unattended: ctx.unattended},
            );
        } catch (error) {
            const c = classifyCdpError(error);
            return {ok: false, outcome: {...c, retryableWithCdp: false}};
        }

        if (raw.status === "captcha") {
            return {
                ok: false,
                outcome: {
                    status: "skipped",
                    code: "captcha-timeout",
                    message: raw.message ?? "Ciweimao chapter hit captcha",
                    retryableWithCdp: false,
                },
            };
        }
        if (raw.status === "auth_required") {
            return {
                ok: false,
                outcome: {
                    status: "skipped",
                    code: "auth-required",
                    message: raw.message ?? "Ciweimao chapter requires login/subscription",
                    retryableWithCdp: false,
                },
            };
        }
        if (raw.status !== "ok") {
            return {
                ok: false,
                outcome: {
                    status: "failed",
                    code: "schema-drift",
                    message: `Ciweimao CDP returned empty chapter structure on ${url}`,
                    retryableWithCdp: false,
                },
            };
        }

        this.cachedChapterBundle = {
            key: cacheKey,
            fetchedAt: nowMs,
            raw,
        };
        return {ok: true, raw};
    }

    async fetchChapterContent(
        platformWorkId: string,
        chapterId: string,
        options: FetchChapterOptions,
        ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
        const evaluated = await this.evaluateChapterAndTsukkomiViaCdp(platformWorkId, chapterId, ctx);
        if (!evaluated.ok) {
            return evaluated.outcome;
        }

        const capturedAtIso = new Date(ctx.clock.now()).toISOString();
        const isVip = options.includeVip ?? options.expectedAccessTier === "vip_purchased_cdp";
        try {
            const {chapterPayload} = normalizeCiweimaoChapterAndTsukkomiBundle(evaluated.raw, {
                workId: platformWorkId,
                chapterId,
                chapterIndex: options.chapterIndex ?? 1,
                volumeName: options.volumeName ?? null,
                isVip,
                accessTier: options.expectedAccessTier ?? (isVip ? "vip_purchased_cdp" : "login_free_cdp"),
                capturedAtIso,
            });
            return {
                status: "ok",
                modeUsed: "cdp",
                data: chapterPayload,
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

    async fetchChapterAndParagraphComments(
        platformWorkId: string,
        chapterId: string,
        _paragraphs: readonly ChapterParagraph[],
        ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterCommentsBundle>> {
        const evaluated = await this.evaluateChapterAndTsukkomiViaCdp(platformWorkId, chapterId, ctx);
        if (!evaluated.ok) {
            return evaluated.outcome;
        }

        const capturedAtIso = new Date(ctx.clock.now()).toISOString();
        const {commentsBundle} = normalizeCiweimaoChapterAndTsukkomiBundle(evaluated.raw, {
            workId: platformWorkId,
            chapterId,
            chapterIndex: 1,
            isVip: false,
            capturedAtIso,
        });

        return {
            status: "ok",
            modeUsed: "cdp",
            data: commentsBundle,
            warnings: [],
        };
    }

    async fetchBookReviews(
        platformWorkId: string,
        options: {readonly limit?: number},
        ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBookReviewsBundle>> {
        const limit = options.limit ?? 20;
        const url = `${CIWEIMAO_BOOK_BASE_URL}/${encodeURIComponent(platformWorkId)}`;
        const htmlRes = await ctx.http.getText(url, {
            signal: ctx.signal,
            allowedHosts: CIWEIMAO_ALLOWED_HOSTS,
            headers: {Referer: CIWEIMAO_HOMEPAGE_URL},
        });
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

        const parsed = parseCiweimaoBookDetailHtml(htmlRes.data, platformWorkId);
        const reviews = parsed.rawReviews.slice(0, limit);

        return {
            status: "ok",
            modeUsed: "direct",
            data: {
                visibility: (parsed.totalReviewCount ?? 0) > reviews.length ? "partial" : "complete",
                totalReviewCount: parsed.totalReviewCount ?? reviews.length,
                ratingScale: null,
                reviews,
            },
            warnings: [],
        };
    }
}

export function createCiweimaoProvider(options?: CiweimaoProviderOptions): CiweimaoProvider {
    return new CiweimaoProvider(options);
}
