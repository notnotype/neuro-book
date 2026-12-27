/**
 * 七猫中文网（`qimao`）v2 `RadarSourceProvider` 实现（docs/specs/radar/data-layer.md 输出 13；
 * docs/specs/radar/content-comments-and-corpus.md 输出 4–6）。
 *
 * Mode A 通过 `ctx.http.getText(..., { transport: "tolerant-tls" })` 统一遵循 `nbook.network` 代理选路与每域名限速，
 * 并展开七猫旧版网关 `obs-fold` 折行响应头；单测可注入离线 `tlsFetcher`。
 */

import {computeSourcePeriodKey, isRadarFetchSuccess, materializeDerivedMetrics} from "../../contracts";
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
    ReasonCode,
} from "../../contracts";
import {detectNonfictionWork} from "../../analytics/nonfiction";
import {isRadarError} from "../../errors";
import {evaluateBoardQuality} from "../../http/drift";
import {normalizeAuthorName} from "../../manual/parser";
import {
    buildQimaoChapterCdpExtractScript,
    buildQimaoRankCdpExtractScript,
    type QimaoCdpChapterRawResult,
    type QimaoCdpRankRawResult,
} from "./cdp-scripts";
import {
    buildQimaoCategoryProbeUrl,
    buildQimaoLibraryPageUrl,
    QIMAO_ALLOWED_HOSTS,
    QIMAO_BOARDS,
    QIMAO_CAPABILITIES,
    QIMAO_HOMEPAGE_URL,
    QIMAO_KNOWN_MAIN_CATEGORIES,
    QIMAO_METRICS,
    QIMAO_SHUKU_BASE_URL,
} from "./descriptors";
import {
    buildQimaoChapterPayload,
    buildQimaoLibraryEntries,
    mapQimaoSerialStatus,
    parseQimaoBookDetailHtml,
    parseQimaoCategoryTitleHtml,
    parseQimaoCount,
    parseQimaoLibraryPageHtml,
    parseQimaoRankHtml,
    type RawQimaoLibraryBookItem,
} from "./parsers";
import {TolerantHttpError, type TolerantHttpFetcher} from "./tolerant-tls-client";

export interface QimaoProviderOptions {
    /** 离线单测可注入自定义 `baseUrl` 或 `TolerantHttpFetcher`；生产环境缺省走 `ctx.http`（含代理一致性守卫）。 */
    readonly baseUrl?: string;
    readonly tlsFetcher?: TolerantHttpFetcher;
    readonly defaultLibraryMaxPages?: number;
}

const RANK_TYPE_LABELS: Readonly<Record<string, string>> = {
    hot: "大热榜",
    new: "新书榜",
    over: "完结榜",
    collect: "收藏榜",
    update: "更新榜",
};

function expectedTabsForBoard(board: RadarBoardDescriptor): {
    readonly channelTab?: string;
    readonly rankTypeTab?: string;
    readonly periodTab?: string;
} {
    const slug = board.aliases?.[0] ?? "";
    const parts = slug.split("/");
    const channelTab = parts[0] === "boy" ? "男生榜" : parts[0] === "girl" ? "女生榜" : undefined;
    const rankTypeTab = parts[1] ? RANK_TYPE_LABELS[parts[1]] : undefined;
    const periodTab = parts[1] === "hot" ? (parts[2] === "month" ? "月榜" : "日榜") : undefined;
    return {
        ...(channelTab ? {channelTab} : {}),
        ...(rankTypeTab ? {rankTypeTab} : {}),
        ...(periodTab ? {periodTab} : {}),
    };
}

/**
 * 严格校验七猫 HTTP 重定向目标：
 * - 生产默认仅允许 `https:` 且域名精确为 `qimao.com` 或 `*.qimao.com`（带前导点，拦截 `evilqimao.com` 后缀绕过）；
 * - 严禁从公网站点重定向至 `127.0.0.1`、`localhost`、`[::1]` 等本机回环或私有主机（防止 SSRF）。
 */
export function validateQimaoRedirect(
    nextUrl: URL,
    allowedHosts: readonly string[] = QIMAO_ALLOWED_HOSTS,
    allowHttpForCustomBase: boolean = false,
): string | null {
    const allowedProtocols = allowHttpForCustomBase ? ["https:", "http:"] : ["https:"];
    if (!allowedProtocols.includes(nextUrl.protocol)) {
        return `Disallowed Qimao redirect protocol "${nextUrl.protocol}" to "${nextUrl.href}"`;
    }
    const host = nextUrl.hostname.toLowerCase();
    const isOfficialSubdomain = host === "qimao.com" || host.endsWith(".qimao.com");
    const isExplicitlyAllowed = allowedHosts.some((h) => h.toLowerCase() === host);
    if (!isOfficialSubdomain && !isExplicitlyAllowed) {
        return `Unexpected redirect outside qimao.com to "${nextUrl.href}"`;
    }
    return null;
}

function mapHttpFailureOutcome(
    kind: "challenge" | "rate-limited" | "proxy-unsupported" | "http-error" | "network-error" | "cancelled",
    message: string,
): {readonly status: "skipped" | "failed" | "cancelled"; readonly code: ReasonCode | null; readonly message: string; readonly retryableWithCdp: boolean} {
    switch (kind) {
        case "cancelled":
            return {status: "cancelled", code: null, message, retryableWithCdp: false};
        case "challenge":
            return {status: "skipped", code: "cdp-unavailable", message, retryableWithCdp: true};
        case "rate-limited":
            return {status: "failed", code: "rate-limited", message, retryableWithCdp: false};
        case "proxy-unsupported":
            return {status: "failed", code: "proxy-unsupported", message, retryableWithCdp: false};
        default:
            return {status: "failed", code: "network-error", message, retryableWithCdp: false};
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

export class QimaoProvider implements RadarSourceProvider {
    readonly platform = "qimao" as const;
    readonly displayName = "七猫中文网";
    readonly homepageUrl = QIMAO_HOMEPAGE_URL;
    readonly primaryHeatMetric = "popularity_heat";
    readonly metrics: readonly MetricDescriptor[] = QIMAO_METRICS;
    readonly boards: readonly RadarBoardDescriptor[] = QIMAO_BOARDS;
    readonly capabilities: PlatformCapabilities = QIMAO_CAPABILITIES;

    private readonly baseUrl: string;
    private readonly shukuBaseUrl: string;
    private readonly allowedHosts: readonly string[];
    private readonly allowHttpCustomBase: boolean;
    private readonly tlsFetcher: TolerantHttpFetcher | undefined;
    private readonly defaultLibraryMaxPages: number;
    private readonly categoryCache = new Map<string, string>(Object.entries(QIMAO_KNOWN_MAIN_CATEGORIES));

    constructor(options: QimaoProviderOptions = {}) {
        this.baseUrl = (options.baseUrl ?? QIMAO_HOMEPAGE_URL).replace(/\/$/u, "");
        this.shukuBaseUrl = options.baseUrl !== undefined ? `${this.baseUrl}/shuku` : QIMAO_SHUKU_BASE_URL;
        this.allowHttpCustomBase = options.baseUrl !== undefined && new URL(this.baseUrl).protocol === "http:";
        this.allowedHosts = options.baseUrl !== undefined
            ? [...new Set([...QIMAO_ALLOWED_HOSTS, new URL(this.baseUrl).hostname])]
            : QIMAO_ALLOWED_HOSTS;
        this.tlsFetcher = options.tlsFetcher;
        this.defaultLibraryMaxPages = options.defaultLibraryMaxPages ?? 3;
    }

    private findBoard(boardId: string): RadarBoardDescriptor | undefined {
        return this.boards.find((b) => b.boardId === boardId || b.aliases?.includes(boardId));
    }

    private async fetchQimaoHtml(
        url: string,
        ctx: ProviderContext,
    ): Promise<
        | {readonly ok: true; readonly html: string}
        | {readonly ok: false; readonly kind: "challenge" | "rate-limited" | "proxy-unsupported" | "http-error" | "network-error" | "cancelled"; readonly message: string}
    > {
        if (this.tlsFetcher !== undefined) {
            try {
                const res = await this.tlsFetcher(url, {
                    method: "GET",
                    signal: ctx.signal,
                    timeoutMs: ctx.budget.timeoutMs,
                    validateRedirect: (next) => validateQimaoRedirect(next, this.allowedHosts, this.allowHttpCustomBase),
                });
                if (res.status === 429) {
                    return {ok: false, kind: "rate-limited", message: `Qimao HTTP ${String(res.status)} on ${url}`};
                }
                if (res.status === 403 || res.status === 202 || res.status === 412) {
                    return {ok: false, kind: "challenge", message: `Qimao HTTP ${String(res.status)} on ${url}`};
                }
                if (res.status < 200 || res.status >= 300) {
                    return {ok: false, kind: "http-error", message: `Qimao HTTP ${String(res.status)} on ${url}`};
                }
                return {ok: true, html: res.text};
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                if (ctx.signal.aborted || /abort|cancel/iu.test(msg)) {
                    return {ok: false, kind: "cancelled", message: msg};
                }
                return {ok: false, kind: "network-error", message: msg};
            }
        }

        const res = await ctx.http.getText(url, {
            transport: "tolerant-tls",
            signal: ctx.signal,
            timeoutMs: ctx.budget.timeoutMs,
            allowedHosts: this.allowedHosts,
        });
        if (!res.ok) {
            return {ok: false, kind: res.kind, message: res.message};
        }
        return {ok: true, html: res.data};
    }

    private async fetchLibraryBoard(
        board: RadarBoardDescriptor,
        ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        const requestedPages = Math.min(Math.max(ctx.budget.maxPages || this.defaultLibraryMaxPages, 1), 10);
        const collected: RawQimaoLibraryBookItem[] = [];
        const seenBookIds = new Set<string>();
        const warnings: string[] = [];
        let excludedPublishedTotal = 0;
        let maxPageSeen: number | null = null;
        let pagesRead = 0;
        let stoppedEarlyOnPageError = false;

        for (let page = 1; page <= requestedPages; page += 1) {
            if (maxPageSeen !== null && page > maxPageSeen) break;
            if (ctx.signal.aborted) {
                return {status: "cancelled", code: null, message: "Qimao library fetch cancelled", retryableWithCdp: false};
            }

            const pageRes = await this.fetchQimaoHtml(`${this.shukuBaseUrl}/a-a-a-1-1-a-0-click-${String(page)}/`, ctx);
            if (!pageRes.ok) {
                if (pageRes.kind === "cancelled") {
                    return {status: "cancelled", code: null, message: pageRes.message, retryableWithCdp: false};
                }
                // 限流与验证码不降级成残榜：立即停手并原样上报。
                if (pagesRead === 0 || pageRes.kind === "rate-limited" || pageRes.kind === "challenge") {
                    return mapHttpFailureOutcome(pageRes.kind, pageRes.message);
                }
                stoppedEarlyOnPageError = true;
                warnings.push(`Stopped at library page ${String(page)}: ${pageRes.message}`);
                break;
            }

            const parsed = parseQimaoLibraryPageHtml(pageRes.html, page);
            if (parsed.filterProblems.length > 0) {
                if (pagesRead === 0) {
                    return {
                        status: "failed",
                        code: "schema-drift",
                        message: parsed.filterProblems.join("; "),
                        retryableWithCdp: true,
                    };
                }
                stoppedEarlyOnPageError = true;
                warnings.push(...parsed.filterProblems);
                break;
            }

            pagesRead += 1;
            if (page === 1) {
                maxPageSeen = parsed.maxPage;
            }
            excludedPublishedTotal += parsed.excludedPublishedCount;

            let addedOnPage = 0;
            for (const item of parsed.webnovelItems) {
                if (seenBookIds.has(item.bookId)) continue;
                seenBookIds.add(item.bookId);
                collected.push(item);
                addedOnPage += 1;
                if (collected.length >= ctx.budget.maxItems) break;
            }
            if (
                collected.length >= ctx.budget.maxItems ||
                parsed.rawItems.length === 0 ||
                (addedOnPage === 0 && parsed.excludedPublishedCount === 0)
            ) {
                break;
            }
        }

        if (collected.length === 0 && excludedPublishedTotal === 0) {
            return {
                status: "failed",
                code: "schema-drift",
                message: "Qimao library page 1 returned 0 valid book items",
                retryableWithCdp: true,
            };
        }

        const unknownMainIds = [
            ...new Set(
                collected
                    .map((item) => item.mainCategoryId)
                    .filter((id) => id.length > 0 && !this.categoryCache.has(id)),
            ),
        ];
        for (const mainId of unknownMainIds) {
            if (ctx.signal.aborted) break;
            const probeRes = await this.fetchQimaoHtml(buildQimaoCategoryProbeUrl(mainId), ctx);
            if (probeRes.ok) {
                const catName = parseQimaoCategoryTitleHtml(probeRes.html);
                if (catName) this.categoryCache.set(mainId, catName);
            }
        }

        const observedMs = ctx.clock.now();
        const observedAtIso = new Date(observedMs).toISOString();
        const entries = buildQimaoLibraryEntries(collected, board, this.categoryCache, observedAtIso);
        const nonFictionInRemaining = entries.filter((e) => e.work.isNonfictionFlag).length;
        if (excludedPublishedTotal > 0) {
            warnings.push(`Excluded ${String(excludedPublishedTotal)} published books (channelId === "3")`);
        }

        const payload: FetchedBoardPayload = {
            boardId: board.boardId,
            platform: "qimao",
            snapshotDate: ctx.snapshotDate,
            observedAt: observedAtIso,
            timezone: ctx.clock.timezone(),
            sourcePeriodKey: computeSourcePeriodKey(observedMs, board.periodKind, board.resetRule),
            plannedDepth: board.plannedDepth ?? null,
            coveredDepth: entries.length,
            entries,
            excludedNonfictionCount: excludedPublishedTotal + nonFictionInRemaining,
            sourceUrl: board.sourceUrl ?? buildQimaoLibraryPageUrl(1),
            metadata: {
                pages_read: pagesRead,
                excluded_published_channel_count: excludedPublishedTotal,
            },
        };

        const quality = evaluateBoardQuality(payload, {board});
        if (!quality.ok) {
            return {
                status: "failed",
                code: "schema-drift",
                message: quality.reason || "Qimao library board failed quality gate",
                retryableWithCdp: true,
            };
        }

        return {
            status: stoppedEarlyOnPageError ? "partial" : "ok",
            modeUsed: "direct",
            data: payload,
            warnings: [...warnings, ...quality.warnings],
        };
    }

    private async fetchRankViaCdp(
        board: RadarBoardDescriptor,
        ctx: ProviderContext,
        degradedFromDirect: boolean,
    ): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        if (ctx.cdp === undefined || !ctx.allowCdp) {
            return {
                status: "skipped",
                code: "cdp-unavailable",
                message: `CDP session is unavailable for hydrating Qimao dynamic heat on ${board.boardId}`,
                retryableWithCdp: true,
            };
        }

        const url = board.sourceUrl ?? QIMAO_HOMEPAGE_URL;
        let raw: QimaoCdpRankRawResult;
        try {
            raw = await ctx.cdp.withPage(
                url,
                async (page) => await page.evaluateJson<QimaoCdpRankRawResult>(buildQimaoRankCdpExtractScript(expectedTabsForBoard(board)), ctx.signal),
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
                message: raw.message ?? "Qimao rank hit captcha in CDP",
                retryableWithCdp: false,
            };
        }
        if (raw.status !== "ok" || raw.books.length === 0) {
            return {
                status: "failed",
                code: "schema-drift",
                message: raw.message ?? `Qimao CDP extracted 0 books (${raw.status})`,
                retryableWithCdp: false,
            };
        }

        const observedMs = ctx.clock.now();
        const observedAtIso = new Date(observedMs).toISOString();
        let missingHeat = 0;
        const entries: NormalizedRankEntry[] = raw.books.map((b, idx): NormalizedRankEntry => {
            const rankPos = b.rank > 0 ? b.rank : idx + 1;
            const workId = b.bookId || `rank_${String(rankPos)}_${normalizeAuthorName(b.title)}`;
            const workUid = `qimao:${workId}`;
            const heatScore = parseQimaoCount(b.heatText);
            const wordCount = parseQimaoCount(b.wordsText);
            if (heatScore === null) missingHeat += 1;

            const extraMetrics = materializeDerivedMetrics(
                QIMAO_METRICS,
                {
                    popularity_heat: heatScore,
                    rating_score: null,
                },
                wordCount,
            );

            const work: NormalizedWork = {
                workUid,
                platform: "qimao",
                platformWorkId: workId,
                canonicalWorkId: workUid,
                title: b.title,
                authorRaw: b.author,
                authorNorm: normalizeAuthorName(b.author),
                genderChannel: board.genderChannel,
                mainCategory: b.genre || "未分类",
                subCategory: b.subGenre,
                tags: [b.genre, b.subGenre].filter(Boolean),
                stylelabDomain: null,
                serialStatus: mapQimaoSerialStatus(b.status),
                wordCount,
                chapterCount: null,
                introText: b.desc.slice(0, 2000),
                coverUrl: null,
                sourceUrl: b.url || (b.bookId ? `${QIMAO_SHUKU_BASE_URL}/${b.bookId}/` : null),
                latestChapterTitle: b.latestUpdate || null,
                latestUpdatedAt: null,
                isNonfictionFlag: detectNonfictionWork({
                    title: b.title,
                    authorRaw: b.author,
                    mainCategory: b.genre,
                    introText: b.desc,
                }).isNonfiction,
                primaryMetricKey: board.primaryMetricKey,
                primaryMetricValue: heatScore,
                extraMetrics,
            };

            return {
                work,
                boardId: board.boardId,
                subGenreKey: "__all__",
                rankPos,
                primaryMetricKey: board.primaryMetricKey,
                primaryMetricValue: heatScore,
                metricRawText: b.heatText || null,
                extraMetrics,
                observedAt: observedAtIso,
                coveredDepth: raw.books.length,
            };
        });

        const payload: FetchedBoardPayload = {
            boardId: board.boardId,
            platform: "qimao",
            snapshotDate: ctx.snapshotDate,
            observedAt: observedAtIso,
            timezone: ctx.clock.timezone(),
            sourcePeriodKey: computeSourcePeriodKey(observedMs, board.periodKind, board.resetRule),
            plannedDepth: board.plannedDepth ?? null,
            coveredDepth: entries.length,
            entries,
            excludedNonfictionCount: entries.filter((e) => e.work.isNonfictionFlag).length,
            sourceUrl: url,
        };

        const quality = evaluateBoardQuality(payload, {board});
        if (!quality.ok) {
            return {
                status: "failed",
                code: "schema-drift",
                message: quality.reason || `Qimao CDP ${board.boardId} failed quality gate`,
                retryableWithCdp: false,
            };
        }

        const isPartial = missingHeat > 0 || quality.partialMissingFields.length > 0;
        return {
            status: isPartial ? "partial" : "ok",
            modeUsed: "cdp",
            ...(degradedFromDirect ? {degradedFrom: "direct" as const} : {}),
            data: payload,
            warnings: [
                ...(isPartial ? [`${String(missingHeat)}/${String(entries.length)} items missing heat in CDP`] : []),
                ...quality.warnings,
            ],
            ...(quality.partialMissingFields.length > 0 ? {partialMissingFields: quality.partialMissingFields} : {}),
        };
    }

    async fetchBoard(boardId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        const board = this.findBoard(boardId);
        if (board === undefined) {
            return {
                status: "failed",
                code: "schema-drift",
                message: `Unknown Qimao boardId: ${boardId}`,
                retryableWithCdp: false,
            };
        }

        if (board.boardKind === "library_new") {
            return await this.fetchLibraryBoard(board, ctx);
        }

        if (ctx.preferredMode === "cdp") {
            return await this.fetchRankViaCdp(board, ctx, false);
        }

        const url = board.sourceUrl ?? this.baseUrl;
        const htmlRes = await this.fetchQimaoHtml(url, ctx);
        if (!htmlRes.ok) {
            if (htmlRes.kind === "cancelled" || htmlRes.kind === "proxy-unsupported" || htmlRes.kind === "rate-limited") {
                return mapHttpFailureOutcome(htmlRes.kind, htmlRes.message);
            }
            if (ctx.cdp !== undefined && ctx.allowCdp) {
                return await this.fetchRankViaCdp(board, ctx, true);
            }
            return mapHttpFailureOutcome(htmlRes.kind, htmlRes.message);
        }

        const observedMs = ctx.clock.now();
        const observedAtIso = new Date(observedMs).toISOString();
        const parsed = parseQimaoRankHtml(htmlRes.html, board, observedAtIso);
        if (parsed.isChallengeOrGate || parsed.entries.length === 0) {
            if (ctx.cdp !== undefined && ctx.allowCdp) {
                return await this.fetchRankViaCdp(board, ctx, true);
            }
            return {
                status: parsed.isChallengeOrGate ? "skipped" : "failed",
                code: parsed.isChallengeOrGate ? "cdp-unavailable" : "schema-drift",
                message: parsed.isChallengeOrGate
                    ? `Qimao ${board.boardId} hit verification challenge`
                    : `Qimao ${board.boardId} parsed 0 rank entries`,
                retryableWithCdp: true,
            };
        }

        const entries = parsed.entries.map((e) => ({...e, coveredDepth: parsed.entries.length}));
        const payload: FetchedBoardPayload = {
            boardId: board.boardId,
            platform: "qimao",
            snapshotDate: ctx.snapshotDate,
            observedAt: observedAtIso,
            timezone: ctx.clock.timezone(),
            sourcePeriodKey: computeSourcePeriodKey(observedMs, board.periodKind, board.resetRule),
            plannedDepth: board.plannedDepth ?? null,
            coveredDepth: entries.length,
            entries,
            excludedNonfictionCount: entries.filter((e) => e.work.isNonfictionFlag).length,
            sourceUrl: url,
            metadata: {missing_heat_count: parsed.missingHeatCount},
        };

        const quality = evaluateBoardQuality(payload, {board});
        if (!quality.ok) {
            if (ctx.cdp !== undefined && ctx.allowCdp) {
                return await this.fetchRankViaCdp(board, ctx, true);
            }
            return {
                status: "failed",
                code: "schema-drift",
                message: quality.reason || `Qimao ${board.boardId} failed quality gate`,
                retryableWithCdp: true,
            };
        }

        const hasMissingHeat = parsed.missingHeatCount > 0 || quality.partialMissingFields.length > 0;
        // 协调器 collectBoards 初次直连阶段传 `preferredMode: "direct"`，由协调器统一接管二次 CDP 补采与单站熔断器（radar.data-layer 输出 11）；
        // 仅在调用方未指定 `preferredMode` 而直接单调 `fetchBoard(..., { requireFullMetrics: true })` 时于此处补采，且绝不吞掉 `captcha-timeout` / `auth-expired`。
        if (
            ctx.preferredMode !== "direct" &&
            hasMissingHeat &&
            ctx.requireFullMetrics === true &&
            ctx.cdp !== undefined &&
            ctx.allowCdp
        ) {
            const cdpHydrated = await this.fetchRankViaCdp(board, ctx, false);
            if (isRadarFetchSuccess(cdpHydrated)) {
                return cdpHydrated;
            }
            if (cdpHydrated.code === "captcha-timeout" || cdpHydrated.code === "auth-expired") {
                return cdpHydrated;
            }
            return {
                status: "partial",
                modeUsed: "direct",
                data: payload,
                warnings: [
                    ...parsed.warnings,
                    ...quality.warnings,
                    `Mode B dynamic heat hydration skipped/failed (${cdpHydrated.code ?? "cancelled"}); preserved Mode A rank slice`,
                ],
                partialMissingFields: quality.partialMissingFields.length > 0 ? quality.partialMissingFields : ["popularity_heat"],
            };
        }

        return {
            status: hasMissingHeat ? "partial" : "ok",
            modeUsed: "direct",
            data: payload,
            warnings: [...parsed.warnings, ...quality.warnings],
            ...(hasMissingHeat
                ? {partialMissingFields: quality.partialMissingFields.length > 0 ? quality.partialMissingFields : ["popularity_heat"]}
                : {}),
        };
    }

    async fetchBookDetail(platformWorkId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<NormalizedWork>> {
        const url = `${this.shukuBaseUrl}/${encodeURIComponent(platformWorkId)}/`;
        const htmlRes = await this.fetchQimaoHtml(url, ctx);
        if (!htmlRes.ok) {
            return mapHttpFailureOutcome(htmlRes.kind, htmlRes.message);
        }

        const parsed = parseQimaoBookDetailHtml(htmlRes.html, platformWorkId);
        if (parsed.detail === null) {
            return {
                status: "failed",
                code: "schema-drift",
                message: `Failed to parse Qimao book detail for workId=${platformWorkId}`,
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
        const url = `${this.shukuBaseUrl}/${encodeURIComponent(platformWorkId)}/`;
        const htmlRes = await this.fetchQimaoHtml(url, ctx);
        if (!htmlRes.ok) {
            return mapHttpFailureOutcome(htmlRes.kind, htmlRes.message);
        }

        const parsed = parseQimaoBookDetailHtml(htmlRes.html, platformWorkId);
        if (parsed.toc.length === 0) {
            return {
                status: "failed",
                code: "schema-drift",
                message: `No chapter entry links found on Qimao detail page for workId=${platformWorkId}`,
                retryableWithCdp: true,
            };
        }

        return {
            status: "partial",
            modeUsed: "direct",
            data: parsed.toc,
            warnings: ["Qimao SSR detail page exposes entry/preview chapters; full directory loads dynamically"],
        };
    }

    async fetchChapterContent(
        platformWorkId: string,
        chapterId: string,
        options: FetchChapterOptions,
        ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
        if (ctx.cdp === undefined || !ctx.allowCdp) {
            return {
                status: "skipped",
                code: "cdp-unavailable",
                message: `Qimao chapter content requires Chrome CDP hydration (workId=${platformWorkId}, chapterId=${chapterId})`,
                retryableWithCdp: true,
            };
        }

        const url = `${QIMAO_SHUKU_BASE_URL}/${encodeURIComponent(platformWorkId)}-${encodeURIComponent(chapterId)}/`;
        let raw: QimaoCdpChapterRawResult;
        try {
            raw = await ctx.cdp.withPage(
                url,
                async (page) => await page.evaluateJson<QimaoCdpChapterRawResult>(buildQimaoChapterCdpExtractScript(), ctx.signal),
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
                message: raw.message ?? "Qimao chapter hit captcha",
                retryableWithCdp: false,
            };
        }
        if (raw.status === "app_only") {
            return {
                status: "skipped",
                code: "app-only-skipped",
                message: raw.message ?? "Qimao chapter requires mobile App",
                retryableWithCdp: false,
            };
        }
        if (raw.status !== "ok" || raw.paragraphs.length === 0) {
            return {
                status: "failed",
                code: "schema-drift",
                message: `Qimao CDP extracted 0 paragraphs on ${url}`,
                retryableWithCdp: false,
            };
        }

        const publishedAtIso = raw.publishedAtText && !Number.isNaN(Date.parse(raw.publishedAtText))
            ? new Date(Date.parse(raw.publishedAtText)).toISOString()
            : null;
        const capturedAtIso = new Date(ctx.clock.now()).toISOString();

        try {
            const payload = buildQimaoChapterPayload({
                workId: platformWorkId,
                chapterId,
                chapterIndex: options.chapterIndex ?? 1,
                volumeName: options.volumeName ?? null,
                chapterTitle: raw.chapterTitle || options.chapterTitle || `第${String(options.chapterIndex ?? 1)}章`,
                rawParagraphs: raw.paragraphs,
                publishedAtIso,
                capturedAtIso,
            });
            return {
                status: "ok",
                modeUsed: "cdp",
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

    async fetchChapterAndParagraphComments(
        _platformWorkId: string,
        _chapterId: string,
        _paragraphs: readonly ChapterParagraph[],
        _ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterCommentsBundle>> {
        return {
            status: "skipped",
            code: "app-only-skipped",
            message: "Qimao Web does not expose paragraph or chapter comments (restricted to private signed mobile App APIs)",
            retryableWithCdp: false,
        };
    }

    async fetchBookReviews(
        platformWorkId: string,
        options: {readonly limit?: number},
        ctx: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBookReviewsBundle>> {
        const limit = options.limit ?? 20;
        const url = `${this.shukuBaseUrl}/${encodeURIComponent(platformWorkId)}/`;
        const htmlRes = await this.fetchQimaoHtml(url, ctx);
        if (!htmlRes.ok) {
            return mapHttpFailureOutcome(htmlRes.kind, htmlRes.message);
        }

        const parsed = parseQimaoBookDetailHtml(htmlRes.html, platformWorkId);
        const reviews = parsed.rawReviews.slice(0, limit);
        const uniqueScales = [...new Set(reviews.map((r) => r.ratingScale).filter((s): s is number => s !== null && s !== undefined))];
        const summaryScale = uniqueScales.length === 1 ? uniqueScales[0]! : 10;

        return {
            status: "ok",
            modeUsed: "direct",
            data: {
                visibility: (parsed.totalReviewCount ?? 0) > reviews.length ? "partial" : "complete",
                totalReviewCount: parsed.totalReviewCount ?? reviews.length,
                ratingScale: summaryScale,
                reviews,
            },
            warnings: [],
        };
    }
}

export function createQimaoProvider(options?: QimaoProviderOptions): QimaoProvider {
    return new QimaoProvider(options);
}
