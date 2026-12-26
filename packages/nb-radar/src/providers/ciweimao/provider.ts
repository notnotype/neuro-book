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
    buildCiweimaoChapterAndTsukkomiCdpScript,
    buildCiweimaoRankIndexCdpScript,
    type CiweimaoCdpChapterAndTsukkomiRawResult,
    type CiweimaoCdpRankIndexRawResult,
} from "./cdp-scripts";
import {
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
    createCiweimaoDefaultRedactor,
    isCiweimaoEncryptedOrLoginShellHtml,
    normalizeCiweimaoChapterAndTsukkomiBundle,
    parseCiweimaoBookDetailHtml,
    parseCiweimaoNumber,
    parseCiweimaoRankIndexHtml,
    type ParsedCiweimaoRankIndex,
    type RawCiweimaoRankItem,
} from "./parsers";

const DESKTOP_UA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** 同批次连续扫刺猬猫多个子榜时复用单页 `rank-index` 解析结果的默认有效期（60 秒） */
const DEFAULT_RANK_INDEX_CACHE_TTL_MS = 60_000;

export interface CiweimaoProviderOptions {
    readonly defaultFetch?: ProviderContext["fetch"];
    readonly defaultClock?: () => number;
    readonly defaultLocalSalt?: string | Uint8Array;
    readonly rankIndexCacheTtlMs?: number;
}

function computeBoardCompleteness(entries: readonly FetchedBoardEntry[]): Readonly<Record<string, number>> {
    const total = entries.length;
    if (total === 0) {
        return { title: 0, sourceUrl: 0, primaryMetric: 0 };
    }
    const ratio = (n: number) => Number((n / total).toFixed(4));
    return {
        title: ratio(entries.filter((e) => e.work.title.length > 0).length),
        sourceUrl: ratio(entries.filter((e) => e.work.sourceUrl.length > 0).length),
        primaryMetric: ratio(entries.filter((e) => e.primaryMetric !== null).length),
    };
}

export function createCiweimaoProvider(options?: CiweimaoProviderOptions): RadarPlatformProvider {
    const cacheTtlMs = options?.rankIndexCacheTtlMs ?? DEFAULT_RANK_INDEX_CACHE_TTL_MS;
    let cachedRankIndex: {
        readonly parsed: ParsedCiweimaoRankIndex;
        readonly fetchedAt: number;
    } | null = null;

    // 同一章连续调用 fetchChapterContent + fetchParagraphComments 时共享同一次 CDP 阅读页快照
    let cachedChapterBundle: {
        readonly key: string;
        readonly fetchedAt: number;
        readonly raw: CiweimaoCdpChapterAndTsukkomiRawResult;
    } | null = null;

    const resolveClock = (ctx?: ProviderContext): number =>
        (ctx?.clock ?? options?.defaultClock ?? Date.now)();

    const resolveRedactor = (ctx?: ProviderContext) =>
        ctx?.redactor ?? createCiweimaoDefaultRedactor(ctx?.localSalt ?? options?.defaultLocalSalt);

    async function fetchUtf8Html(
        url: string,
        ctx?: ProviderContext,
        referer?: string,
    ): Promise<
        | { readonly ok: true; readonly html: string }
        | { readonly ok: false; readonly code: "rate_limited" | "network_error"; readonly message: string }
    > {
        const fetchFn = ctx?.fetch ?? options?.defaultFetch ?? globalThis.fetch;
        try {
            const res = await fetchFn(url, {
                method: "GET",
                signal: ctx?.signal,
                headers: {
                    "User-Agent": DESKTOP_UA,
                    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "Accept-Language": "zh-CN,zh;q=0.9",
                    ...(referer ? { Referer: referer } : {}),
                },
            });
            if (res.status === 403 || res.status === 429 || res.status === 202) {
                return {
                    ok: false,
                    code: "rate_limited",
                    message: `Ciweimao HTTP ${res.status} on ${url}`,
                };
            }
            if (!res.ok) {
                return {
                    ok: false,
                    code: "network_error",
                    message: `Ciweimao HTTP ${res.status} on ${url}`,
                };
            }
            const html = await res.text();
            return { ok: true, html };
        } catch (err) {
            return {
                ok: false,
                code: "network_error",
                message: err instanceof Error ? err.message : String(err),
            };
        }
    }

    async function fetchBoardViaCdp(
        board: RadarBoardDescriptor,
        sectionHeader: string,
        capturedAt: number,
        degradedFromDirect: boolean,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        if (!ctx?.cdp) {
            return {
                status: "skipped",
                modeAttempted: degradedFromDirect ? ["direct", "cdp"] : ["cdp"],
                code: "cdp_unavailable",
                message: `CDP session unavailable for Ciweimao board ${board.boardId}`,
            };
        }

        const evalRes = await ctx.cdp.evaluateJson<CiweimaoCdpRankIndexRawResult>({
            url: CIWEIMAO_RANK_INDEX_URL,
            expression: buildCiweimaoRankIndexCdpScript(),
            scrollSteps: 2,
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
        if (evalRes.value.status === "captcha") {
            return {
                status: "skipped",
                modeAttempted: degradedFromDirect ? ["direct", "cdp"] : ["cdp"],
                code: "captcha_timeout",
                message: "Ciweimao rank-index hit captcha in CDP",
            };
        }

        const matchedSection = evalRes.value.sections.find((s) => s.header === sectionHeader);
        if (!matchedSection || matchedSection.entries.length === 0) {
            return {
                status: "failed",
                modeAttempted: degradedFromDirect ? ["direct", "cdp"] : ["cdp"],
                code: "schema_drift",
                message: `Ciweimao section "${sectionHeader}" missing in CDP extraction`,
            };
        }

        const rawItems: RawCiweimaoRankItem[] = matchedSection.entries.map((e) => ({
            rank: e.rank,
            bookId: e.bookId || `rank_${e.rank}_${e.title}`,
            title: e.title,
            author: e.author,
            genre: e.genre,
            metricVal: parseCiweimaoNumber(e.metricText),
            coverUrl: "",
        }));
        const entries = buildCiweimaoBoardEntries(rawItems, board, capturedAt);

        return {
            status: "ok",
            modeUsed: "cdp",
            ...(degradedFromDirect ? { degradedFrom: "direct" as const } : {}),
            quality: {
                itemCount: entries.length,
                fieldCompleteness: computeBoardCompleteness(entries),
                warnings: [],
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
        const board = CIWEIMAO_BOARDS.find((b) => b.boardId === req.boardId || b.boardSlug === req.boardId);
        if (!board) {
            return {
                status: "failed",
                modeAttempted: [],
                code: "schema_drift",
                message: `Unknown Ciweimao boardId: ${req.boardId}`,
            };
        }

        const sectionMeta = CIWEIMAO_RANK_SECTIONS.find((s) => s.slug === board.boardSlug);
        const sectionHeader = sectionMeta?.sectionHeader ?? board.displayName.replace(/^刺猬猫/, "");
        const capturedAt = resolveClock(ctx);

        if (ctx?.preferMode === "cdp") {
            return fetchBoardViaCdp(board, sectionHeader, capturedAt, false, ctx);
        }

        // 若未传入单次自定义 fetch 且短窗缓存仍新鲜，直接复用同页 9 榜解析结果
        let parsedIndex: ParsedCiweimaoRankIndex | null = null;
        if (!ctx?.fetch && cachedRankIndex && capturedAt - cachedRankIndex.fetchedAt <= cacheTtlMs) {
            parsedIndex = cachedRankIndex.parsed;
        }

        if (!parsedIndex) {
            const htmlRes = await fetchUtf8Html(CIWEIMAO_RANK_INDEX_URL, ctx, CIWEIMAO_HOMEPAGE_URL);
            if (!htmlRes.ok) {
                if (ctx?.cdp) {
                    return fetchBoardViaCdp(board, sectionHeader, capturedAt, true, ctx);
                }
                return {
                    status: "failed",
                    modeAttempted: ["direct"],
                    code: htmlRes.code,
                    message: htmlRes.message,
                };
            }
            parsedIndex = parseCiweimaoRankIndexHtml(htmlRes.html);
            if (!ctx?.fetch && !parsedIndex.isChallengeOrGate && parsedIndex.sections.size > 0) {
                cachedRankIndex = { parsed: parsedIndex, fetchedAt: capturedAt };
            }
        }

        if (parsedIndex.isChallengeOrGate) {
            if (ctx?.cdp) {
                return fetchBoardViaCdp(board, sectionHeader, capturedAt, true, ctx);
            }
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: "rate_limited",
                message: `Ciweimao rank-index hit verification challenge`,
            };
        }

        const sectionItems = parsedIndex.sections.get(sectionHeader);
        if (!sectionItems || sectionItems.length === 0) {
            if (ctx?.cdp) {
                return fetchBoardViaCdp(board, sectionHeader, capturedAt, true, ctx);
            }
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: "schema_drift",
                message: `Ciweimao rank-index missing section "${sectionHeader}"`,
            };
        }

        const entries = buildCiweimaoBoardEntries(sectionItems, board, capturedAt);
        const warnings: string[] = [];
        if (entries.length < 10) {
            warnings.push(`Ciweimao ${sectionHeader} returned ${entries.length} items (expected 10)`);
        }

        return {
            status: "ok",
            modeUsed: "direct",
            quality: {
                itemCount: entries.length,
                fieldCompleteness: computeBoardCompleteness(entries),
                warnings,
            },
            data: {
                board,
                capturedAt,
                entries,
                excludedNonfictionCount: 0,
                metadata: {
                    total_sections_on_page: parsedIndex.sections.size,
                },
            },
        };
    }

    async function fetchBookDetail(
        workId: string,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<NormalizedWorkDetail>> {
        const capturedAt = resolveClock(ctx);
        const url = `${CIWEIMAO_BOOK_BASE_URL}/${encodeURIComponent(workId)}`;
        const htmlRes = await fetchUtf8Html(url, ctx, CIWEIMAO_RANK_INDEX_URL);
        if (!htmlRes.ok) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const parsed = parseCiweimaoBookDetailHtml(htmlRes.html, workId, {
            capturedAt,
            redactor: resolveRedactor(ctx),
        });
        if (!parsed.detail) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: "schema_drift",
                message: `Failed to parse Ciweimao book detail on ${url}`,
            };
        }

        return {
            status: "ok",
            modeUsed: "direct",
            quality: {
                itemCount: 1,
                fieldCompleteness: {
                    title: 1,
                    wordCount: parsed.detail.wordCount !== null ? 1 : 0,
                    tags: parsed.detail.tags.length > 0 ? 1 : 0,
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
        const url = `${CIWEIMAO_BOOK_BASE_URL}/${encodeURIComponent(workId)}`;
        const htmlRes = await fetchUtf8Html(url, ctx, CIWEIMAO_RANK_INDEX_URL);
        if (!htmlRes.ok) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const parsed = parseCiweimaoBookDetailHtml(htmlRes.html, workId, {
            capturedAt,
            redactor: resolveRedactor(ctx),
        });
        if (parsed.toc.chapters.length === 0) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: "schema_drift",
                message: `Parsed 0 chapters from Ciweimao book page ${url}`,
            };
        }

        return {
            status: "ok",
            modeUsed: "direct",
            quality: {
                itemCount: parsed.toc.chapters.length,
                fieldCompleteness: { chapterId: 1, chapterTitle: 1 },
                warnings: [],
            },
            data: parsed.toc,
        };
    }

    async function evaluateChapterAndTsukkomiViaCdp(
        workId: string,
        chapterId: string,
        capturedAt: number,
        ctx?: ProviderContext,
    ): Promise<
        | {
              readonly ok: true;
              readonly raw: CiweimaoCdpChapterAndTsukkomiRawResult;
          }
        | {
              readonly ok: false;
              readonly outcome: Extract<RadarFetchOutcome<never>, { readonly status: "skipped" | "failed" }>;
          }
    > {
        const cacheKey = `${workId}:${chapterId}`;
        if (cachedChapterBundle && cachedChapterBundle.key === cacheKey && capturedAt - cachedChapterBundle.fetchedAt <= 15_000) {
            return { ok: true, raw: cachedChapterBundle.raw };
        }

        if (!ctx?.cdp) {
            // 若调用方传了自定义直连 fetch，可顺带确认页面确实是 5.8KB 登录加密壳并返回精确 auth_required
            if (ctx?.fetch) {
                const probe = await fetchUtf8Html(`${CIWEIMAO_CHAPTER_BASE_URL}/${encodeURIComponent(chapterId)}`, ctx);
                if (probe.ok && isCiweimaoEncryptedOrLoginShellHtml(probe.html)) {
                    return {
                        ok: false,
                        outcome: {
                            status: "skipped",
                            modeAttempted: ["direct"],
                            code: "auth_required",
                            message: `Ciweimao chapter ${chapterId} returned encrypted login shell; authenticated Chrome CDP required`,
                        },
                    };
                }
            }
            return {
                ok: false,
                outcome: {
                    status: "skipped",
                    modeAttempted: ["cdp"],
                    code: "auth_required",
                    message: `Ciweimao chapter & tsukkomi require authenticated Chrome CDP session`,
                },
            };
        }

        const url = `${CIWEIMAO_CHAPTER_BASE_URL}/${encodeURIComponent(chapterId)}`;
        const evalRes = await ctx.cdp.evaluateJson<CiweimaoCdpChapterAndTsukkomiRawResult>({
            url,
            expression: buildCiweimaoChapterAndTsukkomiCdpScript(),
            signal: ctx.signal,
            timeoutMs: ctx.timeoutMs,
        });

        if (!evalRes.ok) {
            return {
                ok: false,
                outcome: {
                    status: "skipped",
                    modeAttempted: ["cdp"],
                    code: evalRes.code,
                    message: evalRes.message,
                },
            };
        }

        const raw = evalRes.value;
        if (raw.status === "captcha") {
            return {
                ok: false,
                outcome: {
                    status: "skipped",
                    modeAttempted: ["cdp"],
                    code: "captcha_timeout",
                    message: raw.message ?? "Ciweimao chapter hit captcha",
                },
            };
        }
        if (raw.status === "auth_required") {
            return {
                ok: false,
                outcome: {
                    status: "skipped",
                    modeAttempted: ["cdp"],
                    code: "auth_required",
                    message: raw.message ?? "Ciweimao chapter requires login/subscription",
                },
            };
        }
        if (raw.status !== "ok") {
            return {
                ok: false,
                outcome: {
                    status: "failed",
                    modeAttempted: ["cdp"],
                    code: "schema_drift",
                    message: `Ciweimao CDP returned empty chapter structure on ${url}`,
                },
            };
        }

        cachedChapterBundle = {
            key: cacheKey,
            fetchedAt: capturedAt,
            raw,
        };
        return { ok: true, raw };
    }

    async function fetchChapterContent(
        req: FetchChapterRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
        const capturedAt = resolveClock(ctx);
        const evaluated = await evaluateChapterAndTsukkomiViaCdp(req.workId, req.chapterId, capturedAt, ctx);
        if (!evaluated.ok) {
            return evaluated.outcome;
        }

        const { chapterPayload } = normalizeCiweimaoChapterAndTsukkomiBundle(evaluated.raw, {
            workId: req.workId,
            chapterId: req.chapterId,
            chapterIndex: req.chapterIndex ?? 1,
            volumeName: req.volumeName ?? "",
            isVip: Boolean(req.isVip),
            acquisitionMode: "cdp",
            capturedAt,
            redactor: resolveRedactor(ctx),
        });

        return {
            status: "ok",
            modeUsed: "cdp",
            quality: {
                itemCount: chapterPayload.paragraphCount,
                fieldCompleteness: {
                    bodyText: chapterPayload.charCount > 0 || chapterPayload.isAuthorNoteOnly ? 1 : 0,
                },
                warnings: [],
            },
            data: chapterPayload,
        };
    }

    async function fetchParagraphComments(
        req: FetchParagraphCommentsRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedParagraphCommentsPayload>> {
        const capturedAt = resolveClock(ctx);
        const evaluated = await evaluateChapterAndTsukkomiViaCdp(req.workId, req.chapterId, capturedAt, ctx);
        if (!evaluated.ok) {
            return evaluated.outcome;
        }

        const { paragraphCommentsPayload } = normalizeCiweimaoChapterAndTsukkomiBundle(evaluated.raw, {
            workId: req.workId,
            chapterId: req.chapterId,
            chapterIndex: 1,
            volumeName: "",
            isVip: false,
            topLikedLimit: req.topLikedLimit,
            controversialLimit: req.controversialLimit,
            acquisitionMode: "cdp",
            capturedAt,
            redactor: resolveRedactor(ctx),
        });

        const parasWithNativeId = paragraphCommentsPayload.paragraphStats.filter(
            (s) => !s.paraId.startsWith("p_"),
        ).length;

        return {
            status: "ok",
            modeUsed: "cdp",
            quality: {
                itemCount: paragraphCommentsPayload.paragraphStats.length,
                fieldCompleteness: {
                    nativeSegmentId:
                        paragraphCommentsPayload.paragraphStats.length > 0
                            ? Number((parasWithNativeId / paragraphCommentsPayload.paragraphStats.length).toFixed(4))
                            : 1,
                },
                warnings: [],
            },
            data: paragraphCommentsPayload,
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
            message: "Ciweimao uses paragraph-anchored tsukkomi (fetchParagraphComments) and book reviews (fetchBookReviews)",
        };
    }

    async function fetchBookReviews(
        req: FetchBookReviewsRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBookReviewsPayload>> {
        const capturedAt = resolveClock(ctx);
        const url = `${CIWEIMAO_BOOK_BASE_URL}/${encodeURIComponent(req.workId)}`;
        const htmlRes = await fetchUtf8Html(url, ctx, CIWEIMAO_HOMEPAGE_URL);
        if (!htmlRes.ok) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const parsed = parseCiweimaoBookDetailHtml(htmlRes.html, req.workId, {
            capturedAt,
            redactor: resolveRedactor(ctx),
        });
        const limited = req.limit ? parsed.reviews.slice(0, req.limit) : parsed.reviews;

        return {
            status: "ok",
            modeUsed: "direct",
            quality: {
                itemCount: limited.length,
                fieldCompleteness: { textRedacted: 1 },
                warnings: [],
            },
            data: {
                workUid: `ciweimao:${req.workId}`,
                platform: "ciweimao",
                platformWorkId: req.workId,
                totalCount: parsed.totalReviewCount,
                hasMore: (parsed.totalReviewCount ?? 0) > limited.length,
                capturedAt,
                reviews: limited,
            },
        };
    }

    return {
        platform: "ciweimao",
        displayName: "刺猬猫",
        primaryHeatMetric: "board_score",
        capabilities: CIWEIMAO_CAPABILITIES,
        listBoards() {
            return CIWEIMAO_BOARDS;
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

/** 刺猬猫统一声明式平台注册描述符 */
export const CIWEIMAO_SOURCE_REGISTRATION: RadarSourceRegistration<CiweimaoProviderOptions> = {
    platform: "ciweimao",
    displayName: "刺猬猫",
    homepageUrl: CIWEIMAO_HOMEPAGE_URL,
    primaryHeatMetric: "board_score",
    boards: CIWEIMAO_BOARDS,
    capabilities: CIWEIMAO_CAPABILITIES,
    metrics: CIWEIMAO_METRICS,
    createProvider: createCiweimaoProvider,
};
