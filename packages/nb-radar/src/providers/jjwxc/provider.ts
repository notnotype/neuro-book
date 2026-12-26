import type {
    ExtraMetricsRecord,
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
    FetchQualityReport,
    NormalizedRedactedComment,
    NormalizedWorkDetail,
    ProviderContext,
    RadarBoardDescriptor,
    RadarFetchOutcome,
    RadarPlatformProvider,
    RadarSourceRegistration,
} from "../shared-types";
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
    JJWXC_APP_CDN_BASICINFO_URL,
    JJWXC_BOARDS,
    JJWXC_CAPABILITIES,
    JJWXC_HOMEPAGE_URL,
    JJWXC_METRICS,
    JJWXC_ONEBOOK_BASE_URL,
} from "./descriptors";
import {
    buildStructuredChapterParagraphs,
    createJjwxcDefaultRedactor,
    decodeJjwxcGb18030,
    detectIsAuthorNoteOnly,
    mergeJjwxcBoardEntryWithDetail,
    normalizeAuthorKey,
    parseJjwxcAppCdnBasicInfo,
    parseJjwxcChapterHtml,
    parseJjwxcCommentsHtml,
    parseJjwxcOnebookDetailAndTocHtml,
    parseJjwxcTimestamp,
    parseJjwxcToptenHtml,
} from "./parsers";

const DESKTOP_USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface JjwxcProviderOptions {
    readonly defaultFetch?: ProviderContext["fetch"];
    readonly defaultClock?: () => number;
    readonly defaultLocalSalt?: string | Uint8Array;
}

function computeBoardCompleteness(entries: readonly FetchedBoardEntry[]): Readonly<Record<string, number>> {
    const total = entries.length;
    if (total === 0) {
        return { title: 0, author: 0, category: 0, favorites: 0 };
    }
    const ratioOf = (count: number) => Number((count / total).toFixed(4));
    return {
        title: ratioOf(entries.filter((e) => e.work.title.length > 0).length),
        author: ratioOf(entries.filter((e) => e.work.authorRaw.length > 0).length),
        category: ratioOf(entries.filter((e) => e.work.mainCategory.length > 0).length),
        favorites: ratioOf(entries.filter((e) => e.work.favorites !== null).length),
    };
}

async function fetchGb18030Html(
    url: string,
    ctx: ProviderContext | undefined,
    fallbackFetch: ProviderContext["fetch"],
    referer?: string,
): Promise<
    | { readonly ok: true; readonly status: number; readonly html: string }
    | { readonly ok: false; readonly code: "rate_limited" | "network_error"; readonly message: string }
> {
    const fetchFn = ctx?.fetch ?? fallbackFetch ?? globalThis.fetch;
    try {
        const res = await fetchFn(url, {
            method: "GET",
            signal: ctx?.signal,
            headers: {
                "User-Agent": DESKTOP_USER_AGENT,
                Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                ...(referer ? { Referer: referer } : {}),
            },
        });
        if (res.status === 403 || res.status === 429 || res.status === 202) {
            return {
                ok: false,
                code: "rate_limited",
                message: `JJWXC HTTP ${res.status} on ${url}`,
            };
        }
        if (!res.ok) {
            return {
                ok: false,
                code: "network_error",
                message: `JJWXC HTTP ${res.status} on ${url}`,
            };
        }
        const buffer = await res.arrayBuffer();
        const html = decodeJjwxcGb18030(buffer);
        return { ok: true, status: res.status, html };
    } catch (err) {
        return {
            ok: false,
            code: "network_error",
            message: err instanceof Error ? err.message : String(err),
        };
    }
}

export function createJjwxcProvider(options?: JjwxcProviderOptions): RadarPlatformProvider {
    const resolveClock = (ctx?: ProviderContext): number =>
        (ctx?.clock ?? options?.defaultClock ?? Date.now)();

    const resolveRedactor = (ctx?: ProviderContext) =>
        ctx?.redactor ?? createJjwxcDefaultRedactor(ctx?.localSalt ?? options?.defaultLocalSalt);

    async function fetchBookDetail(
        workId: string,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<NormalizedWorkDetail>> {
        const capturedAt = resolveClock(ctx);
        const fetchFn = ctx?.fetch ?? options?.defaultFetch ?? globalThis.fetch;
        const warnings: string[] = [];

        // 1. 优先请求 app-cdn.jjwxc.net/androidapi/novelbasicinfo（6KB 纯净 UTF-8 JSON）
        const cdnUrl = `${JJWXC_APP_CDN_BASICINFO_URL}?novelId=${encodeURIComponent(workId)}`;
        try {
            const cdnRes = await fetchFn(cdnUrl, {
                method: "GET",
                signal: ctx?.signal,
                headers: {
                    "User-Agent": DESKTOP_USER_AGENT,
                    Accept: "application/json, text/plain, */*",
                },
            });
            if (cdnRes.ok) {
                const jsonText = await cdnRes.text();
                const parsed = parseJjwxcAppCdnBasicInfo(jsonText, workId, capturedAt);
                if (parsed) {
                    return {
                        status: "ok",
                        modeUsed: "direct",
                        quality: {
                            itemCount: 1,
                            fieldCompleteness: {
                                title: 1,
                                favorites: parsed.favorites !== null ? 1 : 0,
                                nutritionCount: parsed.nutritionCount !== null ? 1 : 0,
                                wordCount: parsed.wordCount !== null ? 1 : 0,
                            },
                            warnings,
                        },
                        data: parsed,
                    };
                }
                warnings.push("app-cdn JSON payload missing required fields; falling back to onebook.php");
            } else {
                warnings.push(`app-cdn returned HTTP ${cdnRes.status}; falling back to onebook.php`);
            }
        } catch (err) {
            warnings.push(
                `app-cdn request failed (${err instanceof Error ? err.message : String(err)}); falling back to onebook.php`,
            );
        }

        // 2. 回退 onebook.php（GB18030 解码）
        const onebookUrl = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(workId)}`;
        const htmlRes = await fetchGb18030Html(onebookUrl, ctx, options?.defaultFetch);
        if (!htmlRes.ok) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const { detail } = parseJjwxcOnebookDetailAndTocHtml(htmlRes.html, workId, capturedAt);
        if (!detail) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: "schema_drift",
                message: `Failed to parse JJWXC detail from both app-cdn and onebook.php for novelId=${workId}`,
            };
        }

        return {
            status: "ok",
            modeUsed: "direct",
            quality: {
                itemCount: 1,
                fieldCompleteness: {
                    title: 1,
                    favorites: detail.favorites !== null ? 1 : 0,
                    nutritionCount: detail.nutritionCount !== null ? 1 : 0,
                    wordCount: detail.wordCount !== null ? 1 : 0,
                },
                warnings,
            },
            data: detail,
        };
    }

    async function enrichBoardEntries(
        entries: readonly FetchedBoardEntry[],
        topPerChannel: number,
        totalLimit: number,
        ctx?: ProviderContext,
    ): Promise<{
        readonly enrichedEntries: readonly FetchedBoardEntry[];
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

        const detailMap = new Map<string, NormalizedWorkDetail>();
        const warnings: string[] = [];

        for (const id of pickedWorkIds) {
            if (ctx?.signal?.aborted) break;
            const detailOutcome = await fetchBookDetail(id, ctx);
            if ("data" in detailOutcome) {
                detailMap.set(id, detailOutcome.data);
            } else {
                warnings.push(`Detail enrichment skipped for novelId=${id}: ${detailOutcome.code}`);
            }
        }

        const enrichedEntries = entries.map((entry) => {
            const detail = detailMap.get(entry.work.platformWorkId);
            return detail ? mergeJjwxcBoardEntryWithDetail(entry, detail) : entry;
        });

        return {
            enrichedEntries,
            plannedCount: pickedWorkIds.length,
            succeededCount: detailMap.size,
            warnings,
        };
    }

    async function fetchBoardViaCdp(
        board: RadarBoardDescriptor,
        req: FetchBoardRequest,
        capturedAt: number,
        degradedFromDirect: boolean,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        if (!ctx?.cdp) {
            return {
                status: "skipped",
                modeAttempted: degradedFromDirect ? ["direct", "cdp"] : ["cdp"],
                code: "cdp_unavailable",
                message: `CDP session is unavailable for JJWXC board ${board.boardId}`,
            };
        }

        const evalRes = await ctx.cdp.evaluateJson<JjwxcCdpBoardRawResult>({
            url: board.sourceUrl,
            expression: buildJjwxcToptenCdpScript(),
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
                message: `JJWXC board ${board.boardId} hit captcha challenge in CDP`,
            };
        }

        if (evalRes.value.status !== "ok" || evalRes.value.channels.length === 0) {
            return {
                status: "failed",
                modeAttempted: degradedFromDirect ? ["direct", "cdp"] : ["cdp"],
                code: "schema_drift",
                message: `JJWXC CDP script parsed 0 channels on ${board.sourceUrl}`,
            };
        }

        let entries: FetchedBoardEntry[] = [];
        for (const ch of evalRes.value.channels) {
            const genderChannel = inferJjwxcGenderChannel(ch.channelName);
            for (let idx = 0; idx < ch.books.length; idx++) {
                const b = ch.books[idx]!;
                const workUid = `jjwxc:${b.novelId}`;
                entries.push({
                    boardId: board.boardId,
                    subGenreKey: ch.channelName,
                    workUid,
                    rankPos: idx + 1,
                    primaryMetric: null,
                    wordCountSnap: null,
                    metricsSnap: { rank_pos: idx + 1, channel_name: ch.channelName },
                    work: {
                        workUid,
                        platform: "jjwxc",
                        platformWorkId: b.novelId,
                        canonicalWorkId: workUid,
                        title: b.title,
                        authorRaw: b.author,
                        authorNorm: normalizeAuthorKey(b.author),
                        genderChannel,
                        mainCategory: ch.channelName,
                        subCategory: "",
                        tags: [],
                        stylelabDomain: null,
                        serialStatus: "unknown",
                        pricingMode: "unknown",
                        isNonfictionFlag: false,
                        wordCount: null,
                        chapterCount: null,
                        latestChapterTitle: null,
                        latestPublishedAt: null,
                        introText: "",
                        sourceUrl: `${JJWXC_ONEBOOK_BASE_URL}?novelid=${b.novelId}`,
                        coverUrl: "",
                        readCount: null,
                        popularityHeat: null,
                        favorites: null,
                        monthlyTickets: null,
                        totalRecommend: null,
                        nutritionCount: null,
                        platformScorePts: null,
                        ratingScore: null,
                        ratingCount: null,
                        extraMetrics: { channel_name: ch.channelName },
                        rightsScope: "private_local_research",
                        allowOpenRelease: false,
                        capturedAt,
                    },
                });
            }
        }

        const warnings: string[] = [];
        let isPartial = false;
        if (req.enrichDetailTopN && req.enrichDetailTopN > 0) {
            const enriched = await enrichBoardEntries(
                entries,
                req.enrichDetailTopN,
                req.detailTotalLimit ?? 100,
                ctx,
            );
            entries = [...enriched.enrichedEntries];
            warnings.push(...enriched.warnings);
            if (enriched.succeededCount < enriched.plannedCount) {
                isPartial = true;
            }
        }

        return {
            status: isPartial ? "partial" : "ok",
            modeUsed: "cdp",
            ...(degradedFromDirect ? { degradedFrom: "direct" as const } : {}),
            quality: {
                itemCount: entries.length,
                fieldCompleteness: computeBoardCompleteness(entries),
                warnings,
            },
            data: {
                board,
                capturedAt,
                entries,
                excludedNonfictionCount: entries.filter((e) => e.work.isNonfictionFlag).length,
                metadata: {
                    channel_count: evalRes.value.channels.length,
                },
            },
        };
    }

    async function fetchBoard(
        req: FetchBoardRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
        const board = JJWXC_BOARDS.find((b) => b.boardId === req.boardId || b.boardSlug === req.boardId);
        if (!board) {
            return {
                status: "failed",
                modeAttempted: [],
                code: "schema_drift",
                message: `Unknown JJWXC boardId: ${req.boardId}`,
            };
        }

        const capturedAt = resolveClock(ctx);
        if (ctx?.preferMode === "cdp") {
            return fetchBoardViaCdp(board, req, capturedAt, false, ctx);
        }

        const htmlRes = await fetchGb18030Html(board.sourceUrl, ctx, options?.defaultFetch, JJWXC_HOMEPAGE_URL);
        if (!htmlRes.ok) {
            if (ctx?.cdp) {
                return fetchBoardViaCdp(board, req, capturedAt, true, ctx);
            }
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const parsed = parseJjwxcToptenHtml(htmlRes.html, board, capturedAt);
        if (parsed.isChallengeOrGate || parsed.entries.length === 0) {
            if (ctx?.cdp) {
                return fetchBoardViaCdp(board, req, capturedAt, true, ctx);
            }
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: parsed.isChallengeOrGate ? "rate_limited" : "schema_drift",
                message: parsed.isChallengeOrGate
                    ? `JJWXC ${board.boardId} hit security gate in direct mode`
                    : `JJWXC ${board.boardId} parsed 0 entries (possible DOM schema drift)`,
            };
        }

        let entries: readonly FetchedBoardEntry[] = parsed.entries;
        const warnings = [...parsed.warnings];
        let isPartial = false;

        if (req.enrichDetailTopN && req.enrichDetailTopN > 0) {
            const enriched = await enrichBoardEntries(
                entries,
                req.enrichDetailTopN,
                req.detailTotalLimit ?? 100,
                ctx,
            );
            entries = enriched.enrichedEntries;
            warnings.push(...enriched.warnings);
            if (enriched.succeededCount < enriched.plannedCount) {
                isPartial = true;
            }
        }

        const quality: FetchQualityReport = {
            itemCount: entries.length,
            fieldCompleteness: computeBoardCompleteness(entries),
            warnings,
        };

        return {
            status: isPartial ? "partial" : "ok",
            modeUsed: "direct",
            quality,
            data: {
                board,
                capturedAt,
                entries,
                excludedNonfictionCount: entries.filter((e) => e.work.isNonfictionFlag).length,
                metadata: {
                    channel_count: parsed.channelCount,
                },
            },
        };
    }

    async function fetchToc(
        workId: string,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedTocPayload>> {
        const capturedAt = resolveClock(ctx);
        const url = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(workId)}`;
        const htmlRes = await fetchGb18030Html(url, ctx, options?.defaultFetch, JJWXC_HOMEPAGE_URL);
        if (!htmlRes.ok) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const { toc } = parseJjwxcOnebookDetailAndTocHtml(htmlRes.html, workId, capturedAt);
        if (toc.chapters.length === 0) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: "schema_drift",
                message: `Parsed 0 chapters from JJWXC onebook.php for novelId=${workId}`,
            };
        }

        return {
            status: "ok",
            modeUsed: "direct",
            quality: {
                itemCount: toc.chapters.length,
                fieldCompleteness: {
                    chapterId: 1,
                    chapterTitle: 1,
                },
                warnings: [],
            },
            data: toc,
        };
    }

    async function fetchChapterViaCdp(
        req: FetchChapterRequest,
        capturedAt: number,
        degradedFromDirect: boolean,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
        if (!ctx?.cdp) {
            return {
                status: "skipped",
                modeAttempted: degradedFromDirect ? ["direct", "cdp"] : ["cdp"],
                code: req.isVip || degradedFromDirect ? "auth_required" : "cdp_unavailable",
                message: `JJWXC VIP/authenticated chapter ${req.chapterId} requires an active logged-in CDP session`,
            };
        }

        const url = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(req.workId)}&chapterid=${encodeURIComponent(req.chapterId)}`;
        const evalRes = await ctx.cdp.evaluateJson<JjwxcCdpChapterRawResult>({
            url,
            expression: buildJjwxcVipChapterExtractScript(),
            signal: ctx.signal,
            timeoutMs: ctx.timeoutMs,
        });

        if (!evalRes.ok) {
            return {
                status: "skipped",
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
                message: raw.message ?? "JJWXC chapter hit captcha in CDP",
            };
        }
        if (raw.status === "auth_required") {
            return {
                status: "skipped",
                modeAttempted: degradedFromDirect ? ["direct", "cdp"] : ["cdp"],
                code: "auth_required",
                message: raw.message ?? "JJWXC VIP chapter requires user login and purchase",
            };
        }

        const workUid = `jjwxc:${req.workId}`;
        const isLocked = raw.status === "locked";
        const effectiveParas = isLocked ? [] : raw.paragraphs;
        const { bodyText, paragraphs, contentSha256 } = buildStructuredChapterParagraphs(
            workUid,
            req.chapterId,
            effectiveParas,
        );
        const chapterTitle = raw.chapterTitle || `第${req.chapterIndex ?? req.chapterId}章`;
        const charCount = bodyText.length;

        const payload: FetchedChapterPayload = {
            workUid,
            platform: "jjwxc",
            platformWorkId: req.workId,
            chapterId: req.chapterId,
            volumeName: req.volumeName ?? "",
            chapterIndex: req.chapterIndex ?? 1,
            chapterTitle,
            isVip: req.isVip ?? true,
            isLocked,
            publishedAt: raw.publishedAtText ? parseJjwxcTimestamp(raw.publishedAtText) : null,
            wordCountReported: raw.wordCountReported,
            bodyText,
            authorPsText: raw.authorPsText,
            isAuthorNoteOnly: detectIsAuthorNoteOnly(chapterTitle, charCount, raw.authorPsText, isLocked),
            charCount,
            paragraphCount: paragraphs.length,
            chapterCommentCount: null,
            contentSha256,
            paragraphs,
            acquisitionMode: "cdp",
            capturedAt,
        };

        return {
            status: "ok",
            modeUsed: "cdp",
            ...(degradedFromDirect ? { degradedFrom: "direct" as const } : {}),
            quality: {
                itemCount: paragraphs.length,
                fieldCompleteness: { bodyText: isLocked || charCount > 0 ? 1 : 0 },
                warnings: isLocked ? ["Chapter is locked on JJWXC"] : [],
            },
            data: payload,
        };
    }

    async function fetchChapterContent(
        req: FetchChapterRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
        const capturedAt = resolveClock(ctx);
        if (req.isVip || ctx?.preferMode === "cdp") {
            return fetchChapterViaCdp(req, capturedAt, false, ctx);
        }

        const url = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(req.workId)}&chapterid=${encodeURIComponent(req.chapterId)}`;
        const referer = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(req.workId)}`;
        const htmlRes = await fetchGb18030Html(url, ctx, options?.defaultFetch, referer);
        if (!htmlRes.ok) {
            if (ctx?.cdp) {
                return fetchChapterViaCdp(req, capturedAt, true, ctx);
            }
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const parsed = parseJjwxcChapterHtml(htmlRes.html, {
            workId: req.workId,
            chapterId: req.chapterId,
            chapterIndex: req.chapterIndex,
            volumeName: req.volumeName,
            isVip: req.isVip,
            acquisitionMode: "direct",
            capturedAt,
        });

        if (parsed.kind !== "ok") {
            if (parsed.kind === "auth_required") {
                if (ctx?.cdp) {
                    return fetchChapterViaCdp(req, capturedAt, true, ctx);
                }
                return {
                    status: "skipped",
                    modeAttempted: ["direct"],
                    code: "auth_required",
                    message: parsed.message,
                };
            }
            if (parsed.kind === "captcha") {
                return {
                    status: "skipped",
                    modeAttempted: ["direct"],
                    code: "captcha_timeout",
                    message: parsed.message,
                };
            }
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: "schema_drift",
                message: parsed.message,
            };
        }

        return {
            status: "ok",
            modeUsed: "direct",
            quality: {
                itemCount: parsed.chapter.paragraphCount,
                fieldCompleteness: {
                    bodyText: parsed.chapter.isLocked || parsed.chapter.charCount > 0 ? 1 : 0,
                },
                warnings: parsed.chapter.isLocked ? ["Chapter is locked on JJWXC"] : [],
            },
            data: parsed.chapter,
        };
    }

    async function fetchParagraphComments(
        _req: FetchParagraphCommentsRequest,
        _ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedParagraphCommentsPayload>> {
        return {
            status: "skipped",
            modeAttempted: [],
            code: "platform_chapter_centric",
            message: "JJWXC web interaction is chapter-thread centric; use fetchChapterComments and fetchBookReviews",
        };
    }

    function normalizeCdpRawComments(
        rawResult: JjwxcCdpCommentsRawResult,
        workId: string,
        defaultChapterId: string | null,
        targetKind: "chapter" | "book_review",
        capturedAt: number,
        ctx?: ProviderContext,
    ): readonly NormalizedRedactedComment[] {
        const redactor = resolveRedactor(ctx);
        const workUid = `jjwxc:${workId}`;
        return rawResult.comments.map((item) => {
            const redacted = redactor.redact({
                platform: "jjwxc",
                rawCommentId: item.rawCommentId,
                rawText: item.text,
                rawCreatedAt: item.createdAtText,
            });
            const chapterNum = item.chapterNumber ?? defaultChapterId;
            const extraMeta: ExtraMetricsRecord = {
                ...(chapterNum !== null ? { chapterNumber: chapterNum } : {}),
                ...(item.nutritionBottles !== null ? { nutritionBottles: item.nutritionBottles } : {}),
            };
            const sentiment =
                item.rating === null ? null : item.rating > 0 ? "positive" : item.rating === 0 ? "mixed" : "negative";
            return {
                commentUidHash: redacted.commentUidHash,
                workUid,
                targetKind,
                chapterId: chapterNum,
                paraIndex: null,
                sampleBucket: item.likeCount >= 5 ? "top_liked" : "recent",
                textRedacted: redacted.textRedacted,
                likeCount: item.likeCount,
                replyCount: item.replyCount,
                isAuthorReply: item.isAuthorReply,
                rating: item.rating,
                sentimentBucket: sentiment,
                readerProgressChapters:
                    targetKind === "book_review" && chapterNum !== null && /^\d+$/.test(chapterNum)
                        ? Number.parseInt(chapterNum, 10)
                        : null,
                createdAtBucket: redacted.createdAtBucket,
                capturedAt,
                ...(Object.keys(extraMeta).length > 0 ? { extraMeta } : {}),
            };
        });
    }

    async function fetchChapterComments(
        req: FetchChapterCommentsRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedChapterCommentsPayload>> {
        const capturedAt = resolveClock(ctx);
        const workUid = `jjwxc:${req.workId}`;
        const page = req.page ?? 1;
        const url =
            page > 1
                ? `https://www.jjwxc.net/comment.php?novelid=${encodeURIComponent(req.workId)}&chapterid=${encodeURIComponent(req.chapterId)}&page=${page}`
                : `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(req.workId)}&chapterid=${encodeURIComponent(req.chapterId)}`;

        if (ctx?.preferMode === "cdp" || (page > 1 && ctx?.cdp)) {
            if (!ctx.cdp) {
                return {
                    status: "skipped",
                    modeAttempted: ["cdp"],
                    code: "cdp_unavailable",
                    message: "CDP session unavailable for JJWXC paginated comments",
                };
            }
            const evalRes = await ctx.cdp.evaluateJson<JjwxcCdpCommentsRawResult>({
                url,
                expression: buildJjwxcCommentsPageExtractScript(),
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
            if (evalRes.value.status !== "ok") {
                return {
                    status: "skipped",
                    modeAttempted: ["cdp"],
                    code: evalRes.value.status === "captcha" ? "captcha_timeout" : "auth_required",
                    message: `JJWXC comments CDP returned ${evalRes.value.status}`,
                };
            }
            const normalized = normalizeCdpRawComments(
                evalRes.value,
                req.workId,
                req.chapterId,
                "chapter",
                capturedAt,
                ctx,
            );
            const limited = req.limit ? normalized.slice(0, req.limit) : normalized;
            return {
                status: "ok",
                modeUsed: "cdp",
                quality: {
                    itemCount: limited.length,
                    fieldCompleteness: { textRedacted: 1 },
                    warnings: [],
                },
                data: {
                    workUid,
                    platform: "jjwxc",
                    platformWorkId: req.workId,
                    chapterId: req.chapterId,
                    totalCount: evalRes.value.totalCount,
                    hasMore: evalRes.value.hasMore,
                    capturedAt,
                    comments: limited,
                },
            };
        }

        const htmlRes = await fetchGb18030Html(url, ctx, options?.defaultFetch, JJWXC_HOMEPAGE_URL);
        if (!htmlRes.ok) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const parsed = parseJjwxcCommentsHtml(htmlRes.html, {
            workId: req.workId,
            defaultChapterId: req.chapterId,
            targetKind: "chapter",
            capturedAt,
            redactor: resolveRedactor(ctx),
        });
        const limited = req.limit ? parsed.comments.slice(0, req.limit) : parsed.comments;

        return {
            status: "ok",
            modeUsed: "direct",
            quality: {
                itemCount: limited.length,
                fieldCompleteness: { textRedacted: 1 },
                warnings: [],
            },
            data: {
                workUid,
                platform: "jjwxc",
                platformWorkId: req.workId,
                chapterId: req.chapterId,
                totalCount: parsed.totalCount,
                hasMore: parsed.hasMore,
                capturedAt,
                comments: limited,
            },
        };
    }

    async function fetchBookReviews(
        req: FetchBookReviewsRequest,
        ctx?: ProviderContext,
    ): Promise<RadarFetchOutcome<FetchedBookReviewsPayload>> {
        const capturedAt = resolveClock(ctx);
        const workUid = `jjwxc:${req.workId}`;
        const page = req.page ?? 1;
        const url =
            page > 1
                ? `https://www.jjwxc.net/comment.php?novelid=${encodeURIComponent(req.workId)}&page=${page}`
                : `${JJWXC_ONEBOOK_BASE_URL}?novelid=${encodeURIComponent(req.workId)}`;

        if (ctx?.preferMode === "cdp" || (page > 1 && ctx?.cdp)) {
            if (!ctx.cdp) {
                return {
                    status: "skipped",
                    modeAttempted: ["cdp"],
                    code: "cdp_unavailable",
                    message: "CDP session unavailable for JJWXC book reviews",
                };
            }
            const evalRes = await ctx.cdp.evaluateJson<JjwxcCdpCommentsRawResult>({
                url,
                expression: buildJjwxcCommentsPageExtractScript(),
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
            const normalized = normalizeCdpRawComments(
                evalRes.value,
                req.workId,
                null,
                "book_review",
                capturedAt,
                ctx,
            );
            const limited = req.limit ? normalized.slice(0, req.limit) : normalized;
            return {
                status: "ok",
                modeUsed: "cdp",
                quality: {
                    itemCount: limited.length,
                    fieldCompleteness: { textRedacted: 1 },
                    warnings: [],
                },
                data: {
                    workUid,
                    platform: "jjwxc",
                    platformWorkId: req.workId,
                    totalCount: evalRes.value.totalCount,
                    hasMore: evalRes.value.hasMore,
                    capturedAt,
                    reviews: limited,
                },
            };
        }

        const htmlRes = await fetchGb18030Html(url, ctx, options?.defaultFetch, JJWXC_HOMEPAGE_URL);
        if (!htmlRes.ok) {
            return {
                status: "failed",
                modeAttempted: ["direct"],
                code: htmlRes.code,
                message: htmlRes.message,
            };
        }

        const parsed = parseJjwxcCommentsHtml(htmlRes.html, {
            workId: req.workId,
            defaultChapterId: null,
            targetKind: "book_review",
            capturedAt,
            redactor: resolveRedactor(ctx),
        });
        const limited = req.limit ? parsed.comments.slice(0, req.limit) : parsed.comments;

        return {
            status: "ok",
            modeUsed: "direct",
            quality: {
                itemCount: limited.length,
                fieldCompleteness: { textRedacted: 1 },
                warnings: [],
            },
            data: {
                workUid,
                platform: "jjwxc",
                platformWorkId: req.workId,
                totalCount: parsed.totalCount,
                hasMore: parsed.hasMore,
                capturedAt,
                reviews: limited,
            },
        };
    }

    return {
        platform: "jjwxc",
        displayName: "晋江文学城",
        primaryHeatMetric: "favorites",
        capabilities: JJWXC_CAPABILITIES,
        listBoards() {
            return JJWXC_BOARDS;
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

/** 晋江文学城统一声明式平台注册描述符 */
export const JJWXC_SOURCE_REGISTRATION: RadarSourceRegistration<JjwxcProviderOptions> = {
    platform: "jjwxc",
    displayName: "晋江文学城",
    homepageUrl: JJWXC_HOMEPAGE_URL,
    primaryHeatMetric: "favorites",
    boards: JJWXC_BOARDS,
    capabilities: JJWXC_CAPABILITIES,
    metrics: JJWXC_METRICS,
    createProvider: createJjwxcProvider,
};
