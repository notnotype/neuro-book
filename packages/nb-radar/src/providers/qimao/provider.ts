import type {
    FetchBoardRequest,
    FetchBookReviewsRequest,
    FetchChapterCommentsRequest,
    FetchChapterRequest,
    FetchedBoardEntry,
    FetchedBoardPayload,
    FetchedBookReviewsPayload,
    FetchedChapterCommentsPayload,
    FetchedChapterPayload,
    FetchedParagraphCommentsPayload,
    FetchedTocPayload,
    FetchParagraphCommentsRequest,
    NormalizedWorkDetail,
    ProviderContext,
    RadarBoardDescriptor,
    RadarFetchOutcome,
    RadarPlatformProvider,
    RadarSourceRegistration,
} from "../shared-types";
import {
    buildQimaoChapterCdpExtractScript,
    buildQimaoRankCdpExtractScript,
    type QimaoCdpChapterRawResult,
    type QimaoCdpRankRawResult,
} from "./cdp-scripts";
import {
    buildQimaoCategoryProbeUrl,
    buildQimaoLibraryPageUrl,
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
    createQimaoDefaultRedactor,
    mapQimaoSerialStatus,
    normalizeQimaoAuthor,
    parseQimaoBookDetailHtml,
    parseQimaoCategoryTitleHtml,
    parseQimaoCount,
    parseQimaoLibraryPageHtml,
    parseQimaoRankHtml,
    type RawQimaoLibraryBookItem,
} from "./parsers";
import {
    TolerantHttpError,
    tolerantTlsRequest,
    type TolerantHttpFetcher,
} from "./tolerant-tls-client";

export interface QimaoProviderOptions {
    /** 默认使用基于 `node:tls` 的宽容折行头传输器；单测可注入离线替身或本地 loopback fetcher */
    readonly tlsFetcher?: TolerantHttpFetcher;
    readonly defaultClock?: () => number;
    readonly defaultLocalSalt?: string | Uint8Array;
    readonly defaultProxyUrl?: string | null;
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
    const parts = board.boardSlug.split("/");
    const channelTab = parts[0] === "boy" ? "男生榜" : parts[0] === "girl" ? "女生榜" : undefined;
    const rankTypeTab = parts[1] ? RANK_TYPE_LABELS[parts[1]] : undefined;
    const periodTab = parts[1] === "hot" ? (parts[2] === "month" ? "月榜" : "日榜") : undefined;
    return {
        ...(channelTab ? { channelTab } : {}),
        ...(rankTypeTab ? { rankTypeTab } : {}),
        ...(periodTab ? { periodTab } : {}),
    };
}

function validateQimaoRedirect(nextUrl: URL): string | null {
    if (!nextUrl.hostname.endsWith("qimao.com") && nextUrl.hostname !== "127.0.0.1" && nextUrl.hostname !== "localhost") {
        return `Unexpected redirect outside qimao.com to "${nextUrl.href}"`;
    }
    return null;
}

function computeEntriesCompleteness(entries: readonly FetchedBoardEntry[]): Readonly<Record<string, number>> {
    const total = entries.length;
    if (total === 0) {
        return { title: 0, author: 0, category: 0, wordCount: 0, popularityHeat: 0 };
    }
    const ratio = (n: number) => Number((n / total).toFixed(4));
    return {
        title: ratio(entries.filter((e) => e.work.title.length > 0).length),
        author: ratio(entries.filter((e) => e.work.authorRaw.length > 0).length),
        category: ratio(entries.filter((e) => e.work.mainCategory.length > 0).length),
        wordCount: ratio(entries.filter((e) => e.work.wordCount !== null).length),
        popularityHeat: ratio(entries.filter((e) => e.work.popularityHeat !== null).length),
    };
}

export function createQimaoProvider(options?: QimaoProviderOptions): RadarPlatformProvider {
    const fetcher: TolerantHttpFetcher = options?.tlsFetcher ?? tolerantTlsRequest;
    const categoryCache = new Map<string, string>(Object.entries(QIMAO_KNOWN_MAIN_CATEGORIES));

    const resolveClock = (ctx?: ProviderContext): number =>
        (ctx?.clock ?? options?.defaultClock ?? Date.now)();

    const resolveRedactor = (ctx?: ProviderContext) =>
        ctx?.redactor ?? createQimaoDefaultRedactor(ctx?.localSalt ?? options?.defaultLocalSalt);

    async function fetchQimaoHtml(
        url: string,
        ctx?: ProviderContext,
    ): Promise<
        | { readonly ok: true; readonly html: string; readonly finalUrl: string }
        | { readonly ok: false; readonly code: "rate_limited" | "network_error"; readonly message: string }
    > {
        try {
            const res = await fetcher(url, {
                method: "GET",
                signal: ctx?.signal,
                timeoutMs: ctx?.timeoutMs,
                proxyUrl: ctx?.proxyUrl ?? options?.defaultProxyUrl,
                validateRedirect: validateQimaoRedirect,
            });
            if (res.status === 403 || res.status === 429 || res.status === 202) {
                return {
                    ok: false,
                    code: "rate_limited",
                    message: `Qimao HTTP ${res.status} on ${url}`,
                };
            }
            if (res.status < 200 || res.status >= 300) {
                return {
                    ok: false,
                    code: "network_error",
                    message: `Qimao HTTP ${res.status} on ${url}`,
                };
            }
            return { ok: true, html: res.text, finalUrl: res.finalUrl };
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const code =
                err instanceof TolerantHttpError && err.code === "REDIRECT_ERROR"
                    ? "rate_limited"
                    : "network_error";
            return { ok: false, code, message: msg };
        }
    }

    async function fetchLibraryBoard(
        board: RadarBoardDescriptor,
        req: FetchBoardRequest,
        capturedAt: number,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        const requestedPages = Math.min(Math.max(req.maxPages ?? 3, 1), 10);
        const collected: RawQimaoLibraryBookItem[] = [];
        const seenBookIds = new Set<string>();
        const warnings: string[] = [];
        let excludedPublishedTotal = 0;
        let maxPageSeen: number | null = null;
        let pagesRead = 0;

        for (let page = 1; page <= requestedPages; page++) {
            if (maxPageSeen !== null && page > maxPageSeen) break;
            if (ctx?.signal?.aborted) break;

            const pageRes = await fetchQimaoHtml(buildQimaoLibraryPageUrl(page), ctx);
            if (!pageRes.ok) {
                if (pagesRead === 0) {
                    return {
                        status: "failed",
                        modeAttempted: ["direct"],
                        code: pageRes.code,
                        message: pageRes.message,
                    };
                }
                warnings.push(`Stopped at library page ${page}: ${pageRes.message}`);
                break;
            }

            const parsed = parseQimaoLibraryPageHtml(pageRes.html, page);
            if (parsed.filterProblems.length > 0) {
                if (pagesRead === 0) {
                    return {
                        status: "failed",
                        modeAttempted: ["direct"],
                        code: "schema_drift",
                        message: parsed.filterProblems.join("; "),
                    };
                }
                warnings.push(...parsed.filterProblems);
                break;
            }

            pagesRead++;
            if (page === 1) {
                maxPageSeen = parsed.maxPage;
            }
            excludedPublishedTotal += parsed.excludedPublishedCount;

            let addedOnPage = 0;
            for (const item of parsed.webnovelItems) {
                if (seenBookIds.has(item.bookId)) continue;
                seenBookIds.add(item.bookId);
                collected.push(item);
                addedOnPage++;
            }
            if (parsed.rawItems.length === 0 || (addedOnPage === 0 && parsed.excludedPublishedCount === 0)) {
                break;
            }
        }

        if (collected.length === 0 && excludedPublishedTotal === 0) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: "schema_drift",
                message: "Qimao library page 1 returned 0 valid book items",
            };
        }

        // 动态回查未知 mainCategoryId 的主类名称（每个未知 ID 仅查一次）
        const unknownMainIds = [
            ...new Set(
                collected
                    .map((item) => item.mainCategoryId)
                    .filter((id) => id.length > 0 && !categoryCache.has(id)),
            ),
        ];
        for (const mainId of unknownMainIds) {
            if (ctx?.signal?.aborted) break;
            const probeRes = await fetchQimaoHtml(buildQimaoCategoryProbeUrl(mainId), ctx);
            if (probeRes.ok) {
                const catName = parseQimaoCategoryTitleHtml(probeRes.html);
                if (catName) {
                    categoryCache.set(mainId, catName);
                }
            }
        }

        const entries = buildQimaoLibraryEntries(collected, board, categoryCache, capturedAt);
        const nonFictionInRemaining = entries.filter((e) => e.work.isNonfictionFlag).length;

        if (excludedPublishedTotal > 0) {
            warnings.push(`Excluded ${excludedPublishedTotal} published books (channelId === "3")`);
        }

        return {
            status: warnings.some((w) => w.startsWith("Stopped at library page")) ? "partial" : "ok",
            modeUsed: "direct",
            quality: {
                itemCount: entries.length,
                fieldCompleteness: computeEntriesCompleteness(entries),
                warnings,
            },
            data: {
                board,
                capturedAt,
                entries,
                excludedNonfictionCount: excludedPublishedTotal + nonFictionInRemaining,
                metadata: {
                    pages_read: pagesRead,
                    excluded_published_channel_count: excludedPublishedTotal,
                },
            },
        };
    }

    async function fetchRankViaCdp(
        board: RadarBoardDescriptor,
        capturedAt: number,
        degradedFromDirect: boolean,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        if (!ctx?.cdp) {
            return {
                status: "skipped",
                modeAttempted: degradedFromDirect ? ["direct", "cdp"] : ["cdp"],
                code: "cdp_unavailable",
                message: `CDP session is unavailable for hydrating Qimao dynamic heat on ${board.boardId}`,
            };
        }

        const evalRes = await ctx.cdp.evaluateJson<QimaoCdpRankRawResult>({
            url: board.sourceUrl,
            expression: buildQimaoRankCdpExtractScript(expectedTabsForBoard(board)),
            scrollSteps: 4,
            signal: ctx.signal,
            timeoutMs: ctx.timeoutMs,
        });

        if (!evalRes.ok) {
            return {
                status: evalRes.code === "captcha_timeout" ? "skipped" : "failed",
                modeAttempted: degradedFromDirect ? ["direct", "cdp"] : ["cdp"],
                code: evalRes.code,
                message: evalRes.message,
            };
        }

        const raw = evalRes.value;
        if (raw.status === "captcha") {
            return {
                status: "skipped",
                modeAttempted: degradedFromDirect ? ["direct", "cdp"] : ["cdp"],
                code: "captcha_timeout",
                message: raw.message ?? "Qimao rank hit captcha in CDP",
            };
        }
        if (raw.status !== "ok" || raw.books.length === 0) {
            return {
                status: "failed",
                modeAttempted: degradedFromDirect ? ["direct", "cdp"] : ["cdp"],
                code: "schema_drift",
                message: raw.message ?? `Qimao CDP extracted 0 books (${raw.status})`,
            };
        }

        let missingHeat = 0;
        const entries: FetchedBoardEntry[] = raw.books.map((b, idx) => {
            const rankPos = b.rank > 0 ? b.rank : idx + 1;
            const workId = b.bookId || `rank_${rankPos}_${normalizeQimaoAuthor(b.title)}`;
            const workUid = `qimao:${workId}`;
            const heatScore = parseQimaoCount(b.heatText);
            const wordCount = parseQimaoCount(b.wordsText);
            if (heatScore === null) missingHeat++;

            const work: NormalizedWorkDetail = {
                workUid,
                platform: "qimao",
                platformWorkId: workId,
                canonicalWorkId: workUid,
                title: b.title,
                authorRaw: b.author,
                authorNorm: normalizeQimaoAuthor(b.author),
                genderChannel: board.genderChannel,
                mainCategory: b.genre,
                subCategory: b.subGenre,
                tags: [b.genre, b.subGenre].filter(Boolean),
                stylelabDomain: null,
                serialStatus: mapQimaoSerialStatus(b.status),
                pricingMode: "free",
                isNonfictionFlag: false,
                wordCount,
                chapterCount: null,
                latestChapterTitle: b.latestUpdate || null,
                latestPublishedAt: null,
                introText: b.desc,
                sourceUrl: b.url || (b.bookId ? `${QIMAO_SHUKU_BASE_URL}/${b.bookId}/` : ""),
                coverUrl: "",
                readCount: null,
                popularityHeat: heatScore,
                favorites: null,
                monthlyTickets: null,
                totalRecommend: null,
                nutritionCount: null,
                platformScorePts: null,
                ratingScore: null,
                ratingCount: null,
                extraMetrics: {
                    rank_pos: rankPos,
                },
                rightsScope: "private_local_research",
                allowOpenRelease: false,
                capturedAt,
            };

            return {
                boardId: board.boardId,
                subGenreKey: "__all__",
                workUid,
                rankPos,
                primaryMetric: heatScore,
                wordCountSnap: wordCount,
                metricsSnap: {
                    rank_pos: rankPos,
                    popularity_heat: heatScore,
                    word_count: wordCount,
                },
                ...(heatScore === null ? { degradeCode: "partial_missing_heat" as const } : {}),
                work,
            };
        });

        const isPartial = missingHeat > 0;
        return {
            status: isPartial ? "partial" : "ok",
            modeUsed: "cdp",
            ...(degradedFromDirect ? { degradedFrom: "direct" as const } : {}),
            ...(isPartial ? { degradeReason: "partial_missing_heat" as const } : {}),
            quality: {
                itemCount: entries.length,
                fieldCompleteness: computeEntriesCompleteness(entries),
                warnings: isPartial ? [`${missingHeat}/${entries.length} items missing heat in CDP`] : [],
            },
            data: {
                board,
                capturedAt,
                entries,
                excludedNonfictionCount: 0,
            },
        };
    }

    async function fetchBoard(
        req: FetchBoardRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        const board = QIMAO_BOARDS.find((b) => b.boardId === req.boardId || b.boardSlug === req.boardId);
        if (!board) {
            return {
                status: "failed",
                modeAttempted: [],
                code: "schema_drift",
                message: `Unknown Qimao boardId: ${req.boardId}`,
            };
        }

        const capturedAt = resolveClock(ctx);
        if (board.boardKind === "library_new") {
            return fetchLibraryBoard(board, req, capturedAt, ctx);
        }

        // 若调用方显式要求动态热度值或指定 CDP 模式，优先走 CDP
        if (ctx?.preferMode === "cdp" || (req.requireDynamicHeat && ctx?.cdp)) {
            return fetchRankViaCdp(board, capturedAt, false, ctx);
        }

        const htmlRes = await fetchQimaoHtml(board.sourceUrl, ctx);
        if (!htmlRes.ok) {
            if (ctx?.cdp) {
                return fetchRankViaCdp(board, capturedAt, true, ctx);
            }
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const parsed = parseQimaoRankHtml(htmlRes.html, board, capturedAt);
        if (parsed.isChallengeOrGate || parsed.entries.length === 0) {
            if (ctx?.cdp) {
                return fetchRankViaCdp(board, capturedAt, true, ctx);
            }
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: parsed.isChallengeOrGate ? "rate_limited" : "schema_drift",
                message: parsed.isChallengeOrGate
                    ? `Qimao ${board.boardId} hit verification challenge`
                    : `Qimao ${board.boardId} parsed 0 rank entries`,
            };
        }

        // 若调用方显式要求必须拿齐动态热度且当前无 CDP，返回 partial 并标注 partial_missing_heat
        const hasMissingHeat = parsed.missingHeatCount > 0;

        return {
            status: hasMissingHeat ? "partial" : "ok",
            modeUsed: "direct",
            ...(hasMissingHeat ? { degradeReason: "partial_missing_heat" as const } : {}),
            quality: {
                itemCount: parsed.entries.length,
                fieldCompleteness: computeEntriesCompleteness(parsed.entries),
                warnings: parsed.warnings,
            },
            data: {
                board,
                capturedAt,
                entries: parsed.entries,
                excludedNonfictionCount: parsed.entries.filter((e) => e.work.isNonfictionFlag).length,
                metadata: {
                    missing_heat_count: parsed.missingHeatCount,
                },
            },
        };
    }

    async function fetchBookDetail(
        workId: string,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<NormalizedWorkDetail>> {
        const capturedAt = resolveClock(ctx);
        const url = `${QIMAO_SHUKU_BASE_URL}/${encodeURIComponent(workId)}/`;
        const htmlRes = await fetchQimaoHtml(url, ctx);
        if (!htmlRes.ok) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const parsed = parseQimaoBookDetailHtml(htmlRes.html, workId, {
            capturedAt,
            redactor: resolveRedactor(ctx),
        });
        if (!parsed.detail) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: "schema_drift",
                message: `Failed to parse Qimao book detail for workId=${workId}`,
            };
        }

        return {
            status: "ok",
            modeUsed: "direct",
            quality: {
                itemCount: 1,
                fieldCompleteness: {
                    title: 1,
                    ratingScore: parsed.detail.ratingScore !== null ? 1 : 0,
                    wordCount: parsed.detail.wordCount !== null ? 1 : 0,
                },
                warnings: [],
            },
            data: parsed.detail,
        };
    }

    async function fetchToc(
        workId: string,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedTocPayload>> {
        const capturedAt = resolveClock(ctx);
        const url = `${QIMAO_SHUKU_BASE_URL}/${encodeURIComponent(workId)}/`;
        const htmlRes = await fetchQimaoHtml(url, ctx);
        if (!htmlRes.ok) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const parsed = parseQimaoBookDetailHtml(htmlRes.html, workId, {
            capturedAt,
            redactor: resolveRedactor(ctx),
        });
        if (parsed.toc.chapters.length === 0) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: "schema_drift",
                message: `No chapter entry links found on Qimao detail page for workId=${workId}`,
            };
        }

        return {
            status: "partial",
            modeUsed: "direct",
            quality: {
                itemCount: parsed.toc.chapters.length,
                fieldCompleteness: { chapterId: 1, chapterTitle: 1 },
                warnings: ["Qimao SSR detail page exposes entry/preview chapters; full directory loads dynamically"],
            },
            data: parsed.toc,
        };
    }

    async function fetchChapterContent(
        req: FetchChapterRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
        if (!ctx?.cdp) {
            return {
                status: "skipped",
                modeAttempted: ["cdp"],
                code: "cdp_unavailable",
                message: `Qimao chapter content requires Chrome CDP hydration (workId=${req.workId}, chapterId=${req.chapterId})`,
            };
        }

        const capturedAt = resolveClock(ctx);
        const url = `${QIMAO_SHUKU_BASE_URL}/${encodeURIComponent(req.workId)}-${encodeURIComponent(req.chapterId)}/`;
        const evalRes = await ctx.cdp.evaluateJson<QimaoCdpChapterRawResult>({
            url,
            expression: buildQimaoChapterCdpExtractScript(),
            signal: ctx.signal,
            timeoutMs: ctx.timeoutMs,
        });

        if (!evalRes.ok) {
            return {
                status: "skipped",
                modeAttempted: ["cdp"],
                code: evalRes.code,
                message: evalRes.message,
            };
        }

        const raw = evalRes.value;
        if (raw.status === "captcha") {
            return {
                status: "skipped",
                modeAttempted: ["cdp"],
                code: "captcha_timeout",
                message: raw.message ?? "Qimao chapter hit captcha",
            };
        }
        if (raw.status === "app_only") {
            return {
                status: "skipped",
                modeAttempted: ["cdp"],
                code: "app_only_skipped",
                message: raw.message ?? "Qimao chapter requires mobile App",
            };
        }
        if (raw.status !== "ok" || raw.paragraphs.length === 0) {
            return {
                status: "failed",
                modeAttempted: ["cdp"],
                code: "schema_drift",
                message: `Qimao CDP extracted 0 paragraphs on ${url}`,
            };
        }

        const publishedAt =
            raw.publishedAtText && !Number.isNaN(Date.parse(raw.publishedAtText))
                ? Date.parse(raw.publishedAtText)
                : null;

        const payload = buildQimaoChapterPayload({
            workId: req.workId,
            chapterId: req.chapterId,
            chapterIndex: req.chapterIndex ?? 1,
            volumeName: req.volumeName ?? "",
            chapterTitle: raw.chapterTitle,
            rawParagraphs: raw.paragraphs,
            wordCountReported: raw.wordCountReported,
            publishedAt,
            acquisitionMode: "cdp",
            capturedAt,
        });

        return {
            status: "ok",
            modeUsed: "cdp",
            quality: {
                itemCount: payload.paragraphCount,
                fieldCompleteness: { bodyText: 1 },
                warnings: [],
            },
            data: payload,
        };
    }

    async function fetchParagraphComments(
        _req: FetchParagraphCommentsRequest,
        _ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedParagraphCommentsPayload>> {
        return {
            status: "skipped",
            modeAttempted: [],
            code: "app_only_skipped",
            message: "Qimao deep paragraph comments are restricted to private mobile App signed APIs",
        };
    }

    async function fetchChapterComments(
        _req: FetchChapterCommentsRequest,
        _ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterCommentsPayload>> {
        return {
            status: "skipped",
            modeAttempted: [],
            code: "app_only_skipped",
            message: "Qimao chapter comments are restricted to private mobile App signed APIs; use fetchBookReviews",
        };
    }

    async function fetchBookReviews(
        req: FetchBookReviewsRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBookReviewsPayload>> {
        const capturedAt = resolveClock(ctx);
        const url = `${QIMAO_SHUKU_BASE_URL}/${encodeURIComponent(req.workId)}/`;
        const htmlRes = await fetchQimaoHtml(url, ctx);
        if (!htmlRes.ok) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const parsed = parseQimaoBookDetailHtml(htmlRes.html, req.workId, {
            capturedAt,
            redactor: resolveRedactor(ctx),
        });
        const limited = req.limit ? parsed.reviews.slice(0, req.limit) : parsed.reviews;

        return {
            status: "ok",
            modeUsed: "direct",
            quality: {
                itemCount: limited.length,
                fieldCompleteness: {
                    textRedacted: 1,
                    rating:
                        limited.length > 0
                            ? Number((limited.filter((r) => r.rating !== null).length / limited.length).toFixed(4))
                            : 1,
                },
                warnings: [],
            },
            data: {
                workUid: `qimao:${req.workId}`,
                platform: "qimao",
                platformWorkId: req.workId,
                totalCount: parsed.totalReviewCount,
                hasMore: (parsed.totalReviewCount ?? 0) > limited.length,
                capturedAt,
                reviews: limited,
            },
        };
    }

    return {
        platform: "qimao",
        displayName: "七猫中文网",
        primaryHeatMetric: "heat_score",
        capabilities: QIMAO_CAPABILITIES,
        listBoards() {
            return QIMAO_BOARDS;
        },
        fetchBoard,
        fetchBookDetail,
        fetchToc,
        fetchChapterContent,
        fetchParagraphComments,
        fetchChapterComments,
        fetchBookReviews,
    };
}

/** 七猫中文网统一声明式平台注册描述符 */
export const QIMAO_SOURCE_REGISTRATION: RadarSourceRegistration<QimaoProviderOptions> = {
    platform: "qimao",
    displayName: "七猫中文网",
    homepageUrl: QIMAO_HOMEPAGE_URL,
    primaryHeatMetric: "heat_score",
    boards: QIMAO_BOARDS,
    capabilities: QIMAO_CAPABILITIES,
    metrics: QIMAO_METRICS,
    createProvider: createQimaoProvider,
};
