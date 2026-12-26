/**
 * 番茄小说（`fanqie`）三模数据源提供方（radar.data-layer 输出 8、12，radar.corpus 输出 1–3）。
 *
 * 采集路径：
 * - Mode A（直连）：
 *   1. 请求 `/rank/{gender}_{type}_{entryCat}` 解析 `window.__INITIAL_STATE__` 获取 `rankVersion`、分类列表与 `.woff` 字体地址；
 *   2. 下载同源 `.woff`（WOFF 1.0），经 `decodeFanqieWoff1Font` 计算 CFF Type 2 轮廓指纹解码 PUA，
 *      抽取 1 本上榜作品与 `/api/book/info` 明文接口交叉校验一致后落盘字体缓存；
 *   3. 请求 `/api/rank/category/list` 获取各分类作品，任何残留未映射 PUA 的条目自动回退 `/api/book/info` 明文补齐，
 *      仍含密文则拒绝以乱码入库并记 `radar.font-unmapped`；
 *   4. `/api/book/info` 取详情、`/api/reader/directory/detail` 取分卷目录、`/reader/{itemId}` 取免费章正文并解码 PUA。
 * - Mode B（CDP）：
 *   连接本机 Chrome CDP 提取 `/library/...`（连载中 · ≤30 万字 · 最热排序）潜力新书书库。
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
} from "../contracts";
import {detectNonfictionWork} from "../analytics/nonfiction";
import {buildFetchedChapterPayload, cleanChapterHtmlToText} from "../corpus/paragraphs";
import {containsCipherCodepoints, stripCipherCodepoints} from "../fonts/qidian-ttf";
import {
    decodeFanqiePuaText,
    decodeFanqieWoff1Font,
    extractFanqieFontUrlFromHtml,
    isPuaCodepoint,
    toFanqieWoff1Url,
    verifyFontMappingWithPlaintext,
} from "../fonts/woff1-cff";
import {evaluateBoardQuality} from "../http/drift";
import {normalizeAuthorName, normalizeSerialStatus, parseChineseCountNumber} from "../manual/parser";
import type {RadarProviderContext, RadarSourceProvider} from "./types";

const FANQIE_BASE_URL = "https://fanqienovel.com";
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
        format: "compact",
        primary: true,
        metricGroup: "fanqie_reads",
        higherIsBetter: true,
        description: "番茄小说公开展示的近期活跃在读人数",
    },
    {
        key: "rank_pos_diff",
        label: "名次升降",
        unit: "名",
        format: "integer",
        primary: false,
        metricGroup: "fanqie_rank_delta",
        higherIsBetter: true,
    },
];

export const FANQIE_CAPABILITIES: PlatformCapabilities = {
    boards: "full",
    library: "cdp_only",
    bookDetail: "full",
    toc: "full",
    freeChapterContent: "full",
    vipChapterContent: "auth_cdp_only",
    bookReviews: "cdp_only",
    chapterComments: "cdp_only",
    paragraphComments: "app_only_skipped",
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
            boardId: "fanqie:male_read",
            platform: "fanqie",
            kind: "read",
            genderChannel: "male",
            label: "男频阅读榜",
            metricGroup: "fanqie_reads",
            primaryMetricKey: "read_count",
            perGenreCap: 30,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: false,
        },
        genderParam: 1,
        rankMold: 2,
        entryCategoryId: "1141",
    },
    {
        descriptor: {
            boardId: "fanqie:male_new",
            platform: "fanqie",
            kind: "new_book",
            genderChannel: "male",
            label: "男频新书榜",
            metricGroup: "fanqie_reads",
            primaryMetricKey: "read_count",
            perGenreCap: 30,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: true,
        },
        genderParam: 1,
        rankMold: 1,
        entryCategoryId: "1141",
    },
    {
        descriptor: {
            boardId: "fanqie:female_read",
            platform: "fanqie",
            kind: "read",
            genderChannel: "female",
            label: "女频阅读榜",
            metricGroup: "fanqie_reads",
            primaryMetricKey: "read_count",
            perGenreCap: 30,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: false,
        },
        genderParam: 0,
        rankMold: 2,
        entryCategoryId: "1139",
    },
    {
        descriptor: {
            boardId: "fanqie:female_new",
            platform: "fanqie",
            kind: "new_book",
            genderChannel: "female",
            label: "女频新书榜",
            metricGroup: "fanqie_reads",
            primaryMetricKey: "read_count",
            perGenreCap: 30,
            defaultMode: "direct",
            fallbackMode: "cdp",
            isNewcomerBoard: true,
        },
        genderParam: 0,
        rankMold: 1,
        entryCategoryId: "1139",
    },
    {
        descriptor: {
            boardId: "fanqie:male_library_300k",
            platform: "fanqie",
            kind: "library",
            genderChannel: "male",
            label: "男频连载≤30万字最热书库",
            metricGroup: "fanqie_reads",
            primaryMetricKey: "read_count",
            perGenreCap: null,
            defaultMode: "cdp",
            fallbackMode: null,
            isNewcomerBoard: true,
        },
        genderParam: 1,
        rankMold: 1,
        entryCategoryId: "1141",
        isLibrary: true,
        libraryUrl: "https://fanqienovel.com/library/audience1-stat1-count0/page_1?sort=hottes",
    },
    {
        descriptor: {
            boardId: "fanqie:female_library_300k",
            platform: "fanqie",
            kind: "library",
            genderChannel: "female",
            label: "女频连载≤30万字最热书库",
            metricGroup: "fanqie_reads",
            primaryMetricKey: "read_count",
            perGenreCap: null,
            defaultMode: "cdp",
            fallbackMode: null,
            isNewcomerBoard: true,
        },
        genderParam: 0,
        rankMold: 1,
        entryCategoryId: "1139",
        isLibrary: true,
        libraryUrl: "https://fanqienovel.com/library/audience0-stat1-count0/page_1?sort=hottes",
    },
];

export interface FanqieProviderOptions {
    readonly baseUrl?: string;
    readonly extraContourDict?: Readonly<Record<string, string>>;
}

export function createFanqieProvider(options: FanqieProviderOptions = {}): RadarSourceProvider {
    const baseUrl = (options.baseUrl ?? FANQIE_BASE_URL).replace(/\/$/u, "");
    const allowedHosts = options.baseUrl !== undefined
        ? [...new Set([...FANQIE_ALLOWED_HOSTS, new URL(baseUrl).hostname])]
        : FANQIE_ALLOWED_HOSTS;

    const fetchPlaintextBookInfo = async (
        bookId: string,
        genderFallback: GenderChannel,
        ctx: RadarProviderContext,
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

    const resolveFontMappingFromHtml = async (
        html: string,
        sampleBookForVerification: {readonly bookId: string; readonly rawTitle: string} | null,
        genderChannel: GenderChannel,
        ctx: RadarProviderContext,
    ): Promise<ReadonlyMap<number, string> | null> => {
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
            ctx.onDiagnostic?.({
                level: "warn",
                event: "radar.font-decode-failed",
                message: "failed to parse Fanqie WOFF1 CFF font",
                data: {platform: "fanqie", fontUrl: woff1Url, error: err instanceof Error ? err.message : String(err)},
            });
            return null;
        }

        const cached = ctx.fontCache?.get(decodedFont.fontSha256);
        if (cached !== undefined && cached !== null) {
            return cached;
        }

        const workingMapping = new Map(decodedFont.mapping);

        // 双通道交叉自检（radar.data-layer 输出 8）：抽 1 本含 PUA 书名的上榜书请求明文详情核对一致才持久化缓存。
        if (sampleBookForVerification !== null && hasPuaInString(sampleBookForVerification.rawTitle)) {
            const plain = await fetchPlaintextBookInfo(sampleBookForVerification.bookId, genderChannel, ctx);
            if (plain !== null) {
                // 若存在少量未在种子字典的生僻字但明文长度相等，可按位补齐后再做严格验证。
                const rawChars = Array.from(sampleBookForVerification.rawTitle.trim());
                const plainChars = Array.from(plain.title.trim());
                if (rawChars.length === plainChars.length) {
                    for (let i = 0; i < rawChars.length; i += 1) {
                        const cp = rawChars[i]!.codePointAt(0)!;
                        if (isPuaCodepoint(cp) && !workingMapping.has(cp)) {
                            workingMapping.set(cp, plainChars[i]!);
                        }
                    }
                }

                if (verifyFontMappingWithPlaintext(sampleBookForVerification.rawTitle, plain.title, workingMapping)) {
                    ctx.fontCache?.saveVerified(decodedFont.fontSha256, workingMapping);
                } else {
                    ctx.onDiagnostic?.({
                        level: "warn",
                        event: "radar.font-crosscheck-mismatch",
                        message: "Fanqie WOFF1 contour mapping failed plaintext cross-check",
                        data: {platform: "fanqie", bookId: sampleBookForVerification.bookId, fontSha256: decodedFont.fontSha256},
                    });
                    return null;
                }
            }
        }

        return workingMapping;
    };

    const provider: RadarSourceProvider = {
        platform: "fanqie",
        displayName: "番茄小说",
        primaryHeatMetric: "read_count",
        metrics: FANQIE_METRICS,
        boards: FANQIE_BOARD_SPECS.map((s) => s.descriptor),
        capabilities: FANQIE_CAPABILITIES,

        async fetchBoard(boardId: string, ctx: RadarProviderContext): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
            const spec = FANQIE_BOARD_SPECS.find((s) => s.descriptor.boardId === boardId);
            if (spec === undefined) {
                return {
                    status: "failed",
                    code: "network_error",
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
                const retryable = htmlRes.kind === "challenge" || htmlRes.kind === "http_error";
                return {
                    status: "failed",
                    code: htmlRes.kind === "cancelled" ? "cancelled" : htmlRes.kind === "rate_limited" ? "rate_limited" : "network_error",
                    message: htmlRes.message,
                    retryableWithCdp: retryable,
                };
            }

            const state = parseFanqieInitialState(htmlRes.data);
            const rankState = (typeof state.rank === "object" && state.rank !== null ? state.rank : {}) as Record<string, unknown>;
            const rankVersion = extractRankVersion(htmlRes.data, rankState);
            const categories = extractFanqieCategories(state, spec.entryCategoryId);
            const initialBooks = extractFanqieRawBooks(state);

            const sampleForCrossCheck = findFirstPuaBookSample(initialBooks);
            const fontMapping = await resolveFontMappingFromHtml(
                htmlRes.data,
                sampleForCrossCheck,
                spec.descriptor.genderChannel,
                ctx,
            );

            const maxCategories = Math.max(1, ctx.maxCategoriesPerBoard ?? categories.length);
            const limitPerCat = Math.min(30, Math.max(1, ctx.limitPerCategory ?? 30));
            const selectedCategories = categories.slice(0, maxCategories);

            const allEntries: NormalizedRankEntry[] = [];
            const warnings: string[] = [];

            for (const cat of selectedCategories) {
                if (ctx.signal?.aborted) {
                    return {status: "failed", code: "cancelled", message: "cancelled during Fanqie category crawl", retryableWithCdp: false};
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
                    if (listRes.ok && listRes.data?.code === 0) {
                        const arr = listRes.data.data?.book_list ?? listRes.data.data?.bookList ?? [];
                        rawBooks = arr.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
                    }
                }

                if (rawBooks.length === 0 && cat.id === spec.entryCategoryId && initialBooks.length > 0) {
                    rawBooks = initialBooks.slice(0, limitPerCat);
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
                        fontMapping,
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

            const quality = evaluateBoardQuality(allEntries, {
                minEntries: 1,
                requireCategory: true,
                requirePrimaryMetric: true,
            });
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
                    entries: allEntries,
                    sourceUrl: entryUrl,
                },
                warnings: [...warnings, ...quality.warnings],
            };
        },

        async fetchBookDetail(platformWorkId: string, ctx: RadarProviderContext): Promise<RadarFetchOutcome<NormalizedWork>> {
            const plain = await fetchPlaintextBookInfo(platformWorkId, "mixed", ctx);
            if (plain === null) {
                return {
                    status: "failed",
                    code: "network_error",
                    message: `failed to fetch Fanqie /api/book/info for bookId ${platformWorkId}`,
                    retryableWithCdp: true,
                };
            }
            return {status: "ok", modeUsed: "direct", data: plain, warnings: []};
        },

        async fetchToc(platformWorkId: string, ctx: RadarProviderContext): Promise<RadarFetchOutcome<readonly ChapterTocItem[]>> {
            const url = `${baseUrl}/api/reader/directory/detail?bookId=${encodeURIComponent(platformWorkId)}`;
            const res = await ctx.http.getJson<{
                readonly code?: number;
                readonly data?: {
                    readonly chapterListWithVolume?: unknown[];
                    readonly allItemIds?: unknown[];
                };
            }>(url, {headers: {Referer: `${baseUrl}/page/${encodeURIComponent(platformWorkId)}`}, allowedHosts, signal: ctx.signal});

            if (!res.ok || res.data?.code !== 0) {
                return {
                    status: "failed",
                    code: !res.ok && res.kind === "cancelled" ? "cancelled" : "network_error",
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
                return {status: "failed", code: "schema_drift", message: "Fanqie directory detail returned 0 chapters", retryableWithCdp: true};
            }
            return {status: "ok", modeUsed: "direct", data: items, warnings: []};
        },

        async fetchChapterContent(
            platformWorkId: string,
            chapterId: string,
            chapterOpts: {readonly chapterIndex?: number; readonly chapterTitle?: string; readonly volumeName?: string | null; readonly includeVip?: boolean},
            ctx: RadarProviderContext,
        ): Promise<RadarFetchOutcome<FetchedChapterPayload>> {
            const readerUrl = `${baseUrl}/reader/${encodeURIComponent(chapterId)}`;
            const htmlRes = await ctx.http.getText(readerUrl, {
                headers: {Referer: `${baseUrl}/page/${encodeURIComponent(platformWorkId)}`},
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
                    code: "auth_required",
                    message: "chapter content is empty or locked behind login/app gate",
                    retryableWithCdp: true,
                };
            }

            let rawText = cleanChapterHtmlToText(rawHtmlContent);
            if (hasPuaInString(rawText)) {
                const mapping = await resolveFontMappingFromHtml(htmlRes.data, null, "mixed", ctx);
                if (mapping === null) {
                    return {
                        status: "failed",
                        code: "font_unmapped",
                        message: "Fanqie chapter contains PUA characters and WOFF1 font could not be decoded",
                        retryableWithCdp: true,
                    };
                }
                const decoded = decodeFanqiePuaText(rawText, mapping);
                if (decoded.unmappedCodepoints.length > 0) {
                    ctx.onDiagnostic?.({
                        level: "warn",
                        event: "radar.font-unmapped",
                        message: "Fanqie chapter contains unmapped PUA codepoints",
                        data: {chapterId, unmappedCount: decoded.unmappedCodepoints.length},
                    });
                    return {
                        status: "failed",
                        code: "font_unmapped",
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

            const payload = buildFetchedChapterPayload({
                workUid: `fanqie:${platformWorkId}`,
                chapterId,
                chapterIndex: chapterOpts.chapterIndex ?? 1,
                volumeName: chapterOpts.volumeName ?? null,
                chapterTitle: resolvedTitle,
                isVip: false,
                bodyText: rawText,
                authorPsText: null,
            });
            return {status: "ok", modeUsed: "direct", data: payload, warnings: []};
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

function extractFanqieCategories(state: Record<string, unknown>, fallbackId: string): readonly {readonly id: string; readonly name: string}[] {
    const out: {readonly id: string; readonly name: string}[] = [];
    const seen = new Set<string>();
    const rank = typeof state.rank === "object" && state.rank !== null ? (state.rank as Record<string, unknown>) : {};
    const rawList = (Array.isArray(rank.category_list) ? rank.category_list : Array.isArray(rank.categoryList) ? rank.categoryList : []) as unknown[];

    for (const item of rawList) {
        if (typeof item !== "object" || item === null) continue;
        const row = item as Record<string, unknown>;
        const id = String(row.category_id ?? row.categoryId ?? "").trim();
        const name = stripCipherCodepoints(String(row.category_name ?? row.categoryName ?? row.name ?? "").trim());
        if (id !== "" && name !== "" && !seen.has(id)) {
            seen.add(id);
            out.push({id, name});
        }
    }

    if (out.length === 0) {
        out.push({id: fallbackId, name: "默认分类"});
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

function findFirstPuaBookSample(books: readonly Record<string, unknown>[]): {readonly bookId: string; readonly rawTitle: string} | null {
    for (const b of books) {
        const bookId = String(b.bookId ?? b.book_id ?? "").trim();
        const rawTitle = String(b.bookName ?? b.book_name ?? "").trim();
        if (bookId !== "" && rawTitle !== "" && hasPuaInString(rawTitle)) {
            return {bookId, rawTitle};
        }
    }
    return null;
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

    const extraMetrics: Record<string, number | string | boolean | null> = {};
    if (readCount !== null) extraMetrics.read_count = readCount;

    const nonfic = detectNonfictionWork({title, introText, authorRaw, mainCategory});

    return {
        workUid: `fanqie:${bookId}`,
        platform: "fanqie",
        platformWorkId: bookId,
        canonicalWorkId: `fanqie:${bookId}`,
        title: title.slice(0, 200),
        authorRaw: authorRaw.slice(0, 120),
        authorNorm: authorNorm.slice(0, 120),
        genderChannel,
        mainCategory: mainCategory.slice(0, 80),
        subCategory: "",
        tags: [...tags],
        stylelabDomain: null,
        serialStatus,
        wordCount,
        chapterCount: null,
        introText,
        coverUrl: typeof data.thumbUri === "string" && data.thumbUri.startsWith("http") ? data.thumbUri : null,
        sourceUrl: `${baseUrl}/page/${bookId}`,
        latestChapterTitle: typeof data.lastChapterTitle === "string" ? stripCipherCodepoints(data.lastChapterTitle) : null,
        latestUpdatedAt: null,
        isNonfictionFlag: nonfic.isNonfiction,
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
    readonly fetchPlaintextBookInfo: (bookId: string, gender: GenderChannel, ctx: RadarProviderContext) => Promise<NormalizedWork | null>;
    readonly ctx: RadarProviderContext;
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
        ctx.onDiagnostic?.({
            level: "warn",
            event: "radar.font-unmapped",
            message: "refused to ingest Fanqie work with undecoded PUA codepoints",
            data: {platform: "fanqie", bookId, boardId: input.boardId},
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

    const extraMetrics: Record<string, number | string | boolean | null> = {};
    if (readCount !== null) extraMetrics.read_count = readCount;
    if (rankPosDiff !== null) extraMetrics.rank_pos_diff = rankPosDiff;

    const nonfic = detectNonfictionWork({title: finalTitle, introText, authorRaw: finalAuthor, mainCategory});

    const work: NormalizedWork = {
        workUid: `fanqie:${bookId}`,
        platform: "fanqie",
        platformWorkId: bookId,
        canonicalWorkId: `fanqie:${bookId}`,
        title: finalTitle.slice(0, 200),
        authorRaw: finalAuthor.slice(0, 120),
        authorNorm: normalizeAuthorName(finalAuthor).slice(0, 120),
        genderChannel: input.genderChannel,
        mainCategory: mainCategory.slice(0, 80),
        subCategory: "",
        tags: tags.length > 0 ? [...tags] : [...(fallbackWork?.tags ?? [])],
        stylelabDomain: null,
        serialStatus,
        wordCount,
        chapterCount: null,
        introText,
        coverUrl: fallbackWork?.coverUrl ?? null,
        sourceUrl: `${input.baseUrl}/page/${bookId}`,
        latestChapterTitle: fallbackWork?.latestChapterTitle ?? null,
        latestUpdatedAt: null,
        isNonfictionFlag: nonfic.isNonfiction,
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
    fetchPlaintextBookInfo: (bookId: string, gender: GenderChannel, ctx: RadarProviderContext) => Promise<NormalizedWork | null>,
    ctx: RadarProviderContext,
): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
    if (!ctx.allowCdp || ctx.cdp === undefined || ctx.cdp === null) {
        return {
            status: "skipped",
            code: "cdp_unavailable",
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
                contentReadySelector: 'a[href*="/page/"]',
                onCaptchaWaiting: ctx.onCaptchaWaiting,
                onCaptchaResolved: ctx.onCaptchaResolved,
            },
        );

        const uniqueIds = [...new Set(bookIds)].slice(0, 30);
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

        const quality = evaluateBoardQuality(entries, {minEntries: 1, requireCategory: true, requirePrimaryMetric: false});
        if (!quality.ok) {
            return {status: "failed", code: quality.code, message: quality.reason, retryableWithCdp: false};
        }

        return {
            status: "ok",
            modeUsed: "cdp",
            data: {
                boardId: spec.descriptor.boardId,
                platform: "fanqie",
                snapshotDate: ctx.snapshotDate,
                entries,
                sourceUrl: targetUrl,
            },
            warnings: quality.warnings,
        };
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const code = /captcha/iu.test(msg) ? "captcha_timeout" : /cdp/iu.test(msg) ? "cdp_unavailable" : "network_error";
        return {status: code === "cdp_unavailable" ? "skipped" : "failed", code, message: msg, retryableWithCdp: false};
    }
}

async function fetchFanqieRankViaCdp(
    spec: FanqieBoardInternalSpec,
    baseUrl: string,
    fetchPlaintextBookInfo: (bookId: string, gender: GenderChannel, ctx: RadarProviderContext) => Promise<NormalizedWork | null>,
    ctx: RadarProviderContext,
): Promise<RadarFetchOutcome<FetchedBoardPayload>> {
    const rankUrl = `${baseUrl}/rank/${String(spec.genderParam)}_${String(spec.rankMold)}_${spec.entryCategoryId}`;
    return fetchFanqieLibraryViaCdp({...spec, libraryUrl: rankUrl}, baseUrl, fetchPlaintextBookInfo, ctx);
}
