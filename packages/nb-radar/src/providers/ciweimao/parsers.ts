/**
 * 刺猬猫（`ciweimao`）`rank-index` 8 个独立原生单项榜解析、`/book/{id}` 详情与书评解析、
 * 以及阅读页 `.J_BookRead` 正文 + `.author_say` 作话 + 间帖 `tsukkomi` 归一化解析
 * （docs/specs/radar/data-layer.md 输出 13；docs/specs/radar/content-comments-and-corpus.md 输出 1–6）。
 */

import {materializeDerivedMetrics} from "../../contracts";
import type {
    AccessTier,
    ChapterTocItem,
    FetchedChapterCommentsBundle,
    FetchedChapterPayload,
    NormalizedRankEntry,
    NormalizedWork,
    ParagraphCommentStat,
    RadarBoardDescriptor,
    RawCommentInput,
    RawParagraphCommentBundleInput,
    RedactedComment,
    SerialStatus,
} from "../../contracts";
import {detectNonfictionWork} from "../../analytics/nonfiction";
import {buildFetchedChapterPayload} from "../../corpus/paragraphs";
import {computeParagraphCommentStats, redactAndSampleComments} from "../../corpus/redaction";
import {normalizeAuthorName} from "../../manual/parser";
import type {CiweimaoCdpChapterAndTsukkomiRawResult} from "./cdp-scripts";
import {
    CIWEIMAO_BOOK_BASE_URL,
    CIWEIMAO_CHAPTER_BASE_URL,
    CIWEIMAO_METRICS,
    CIWEIMAO_RANK_SECTIONS,
} from "./descriptors";

const DEFAULT_LOCAL_SALT = Buffer.from("nb-radar-ciweimao-local-default-salt", "utf8");

const HTML_ENTITY_TABLE: Readonly<Record<string, string>> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: "\"",
    apos: "'",
    nbsp: " ",
    ldquo: "“",
    rdquo: "”",
    lsquo: "‘",
    rsquo: "’",
    hellip: "…",
    mdash: "—",
    middot: "·",
};

export function decodeCiweimaoEntities(raw: string): string {
    return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/gu, (whole, name: string) => {
        if (name.startsWith("#x") || name.startsWith("#X")) {
            const cp = Number.parseInt(name.slice(2), 16);
            return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : whole;
        }
        if (name.startsWith("#")) {
            const cp = Number.parseInt(name.slice(1), 10);
            return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : whole;
        }
        const hit = HTML_ENTITY_TABLE[name] ?? HTML_ENTITY_TABLE[name.toLowerCase()];
        return hit !== undefined ? hit : whole;
    });
}

function stripCiweimaoTags(html: string): string {
    let cleaned = html;
    let prev: string | null = null;
    while (cleaned !== prev) {
        prev = cleaned;
        cleaned = cleaned.replace(/<!--[\s\S]*?(?:-->|$)/gu, "").replace(/<[^>]*>/gu, " ");
    }
    return decodeCiweimaoEntities(cleaned.replace(/[<>]/gu, "")).replace(/\s+/gu, " ").trim();
}

export function parseCiweimaoNumber(raw: string | number | null | undefined): number | null {
    if (typeof raw === "number") {
        return Number.isFinite(raw) ? Math.round(raw) : null;
    }
    if (typeof raw !== "string") return null;
    const cleaned = raw
        .replace(/,/gu, "")
        .replace(/(?:字|点击|推荐|收藏|吐槽|月票|刀片|条|票|次)$/gu, "")
        .replace(/\s+/gu, "")
        .trim();
    if (!cleaned) return null;

    const yiMatch = cleaned.match(/^(\d+(?:\.\d+)?)亿/u);
    if (yiMatch?.[1]) {
        const v = Number.parseFloat(yiMatch[1]);
        return Number.isFinite(v) ? Math.round(v * 100_000_000) : null;
    }
    const wanMatch = cleaned.match(/^(\d+(?:\.\d+)?)万/u);
    if (wanMatch?.[1]) {
        const v = Number.parseFloat(wanMatch[1]);
        return Number.isFinite(v) ? Math.round(v * 10_000) : null;
    }
    const plainMatch = cleaned.match(/^(\d+(?:\.\d+)?)/u);
    if (plainMatch?.[1]) {
        const v = Number.parseFloat(plainMatch[1]);
        return Number.isFinite(v) ? Math.round(v) : null;
    }
    return null;
}

export interface RawCiweimaoRankItem {
    readonly rank: number;
    readonly bookId: string;
    readonly title: string;
    readonly author: string;
    readonly genre: string;
    readonly metricVal: number | null;
    readonly coverUrl: string;
}

export interface ParsedCiweimaoRankIndex {
    readonly isChallengeOrGate: boolean;
    readonly pageTitle: string;
    readonly sections: ReadonlyMap<string, readonly RawCiweimaoRankItem[]>;
}

const ALL_KNOWN_HEADERS = new Set([
    ...CIWEIMAO_RANK_SECTIONS.map((s) => s.sectionHeader),
    "更新榜",
]);

function cleanAnchorTitle(raw: string): string {
    return raw
        .replace(/^\d+\[[^\]]*\]/u, "")
        .replace(/\s+[\d.]+(?:万|亿)?$/u, "")
        .trim();
}

export function parseCiweimaoRankIndexHtml(html: string): ParsedCiweimaoRankIndex {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/iu);
    const pageTitle = titleMatch?.[1] ? stripCiweimaoTags(titleMatch[1]) : "";

    if (/安全验证|滑动验证|人机验证/u.test(pageTitle) && !/\/book\/\d+/u.test(html)) {
        return {
            isChallengeOrGate: true,
            pageTitle,
            sections: new Map(),
        };
    }

    const longestTitleById = new Map<string, string>();
    const coverById = new Map<string, string>();
    const anchorRe = /<a\b[^>]*href\s*=\s*["'][^"']*\/book\/(\d+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/giu;
    let am: RegExpExecArray | null;
    while ((am = anchorRe.exec(html)) !== null) {
        const bid = am[1] ?? "";
        const inner = am[2] ?? "";
        if (!bid) continue;
        const imgSrc = inner.match(/<img\b[^>]*(?:data-original|data-src|src)\s*=\s*["']([^"']+)["']/iu)?.[1];
        if (imgSrc && !coverById.has(bid)) {
            coverById.set(bid, imgSrc.trim());
        }
        const cleaned = cleanAnchorTitle(stripCiweimaoTags(inner));
        const prev = longestTitleById.get(bid) ?? "";
        if (cleaned.length > prev.length) {
            longestTitleById.set(bid, cleaned);
        }
    }

    const titleToId = new Map<string, string>();
    for (const [bid, bTitle] of longestTitleById.entries()) {
        const norm = bTitle.replace(/\s+/gu, "");
        if (norm && !titleToId.has(norm)) {
            titleToId.set(norm, bid);
        }
    }

    const headerPositions: Array<{header: string; index: number}> = [];
    const headerTagRe =
        /<(?:h[1-6]|div|span|p|strong)\b[^>]*>\s*(点击榜|收藏榜|推荐榜|订阅榜|月票榜|吐槽榜|新书榜|刀片榜|更新榜)\s*<\/(?:h[1-6]|div|span|p|strong)>/giu;
    let hm: RegExpExecArray | null;
    while ((hm = headerTagRe.exec(html)) !== null) {
        const headerName = hm[1] ?? "";
        if (headerName && !headerPositions.some((p) => p.header === headerName)) {
            headerPositions.push({header: headerName, index: hm.index});
        }
    }
    headerPositions.sort((a, b) => a.index - b.index);

    const sections = new Map<string, RawCiweimaoRankItem[]>();

    for (let sIdx = 0; sIdx < headerPositions.length; sIdx += 1) {
        const curSec = headerPositions[sIdx]!;
        const nextIdx = sIdx + 1 < headerPositions.length ? headerPositions[sIdx + 1]!.index : html.length;
        const sectionHtml = html.slice(curSec.index, nextIdx);

        const items: RawCiweimaoRankItem[] = [];
        const seenBookIds = new Set<string>();

        const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/giu;
        let lm: RegExpExecArray | null;
        while ((lm = liRe.exec(sectionHtml)) !== null && items.length < 20) {
            const liHtml = lm[1] ?? "";
            const bookIdMatch = liHtml.match(/\/book\/(\d+)/u);
            if (!bookIdMatch?.[1]) continue;
            const bookId = bookIdMatch[1];
            if (seenBookIds.has(bookId)) continue;

            let title = "";
            for (const subA of liHtml.matchAll(/<a\b[^>]*href\s*=\s*["'][^"']*\/book\/\d+[^"']*["'][^>]*>([\s\S]*?)<\/a>/giu)) {
                const candidate = cleanAnchorTitle(stripCiweimaoTags(subA[1] ?? ""));
                if (candidate.length > title.length) title = candidate;
            }
            if (!title) title = longestTitleById.get(bookId) ?? "";
            if (!title) continue;

            const flatLi = stripCiweimaoTags(liHtml);
            const genreBracket = flatLi.match(/\[([^\]]{1,12})\]/u)?.[1]?.trim() ?? "";

            let author = "";
            const authorMatch =
                liHtml.match(/class\s*=\s*["'][^"']*\b(?:author|writer|name-author)\b[^"']*["'][^>]*>([\s\S]*?)<\//iu) ??
                liHtml.match(/href\s*=\s*["'][^"']*reader[^"']*["'][^>]*>([\s\S]*?)<\/a>/iu);
            if (authorMatch?.[1]) {
                author = stripCiweimaoTags(authorMatch[1]).replace(/^作者[：:]?\s*/u, "").trim();
            }

            let metricVal: number | null = null;
            const metricTagMatches = [
                ...liHtml.matchAll(
                    /<(?:span|p|em|i|div)\b[^>]*class\s*=\s*["'][^"']*\b(?:num|count|score|total|cnt|ticket)\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|p|em|i|div)>/giu,
                ),
            ];
            for (let k = metricTagMatches.length - 1; k >= 0; k -= 1) {
                const txt = stripCiweimaoTags(metricTagMatches[k]?.[1] ?? "");
                if (!txt || txt === "NO.1" || (/^\d{1,2}$/u.test(txt) && Number(txt) === items.length + 1 && metricTagMatches.length > 1)) {
                    continue;
                }
                const parsed = parseCiweimaoNumber(txt);
                if (parsed !== null) {
                    metricVal = parsed;
                    break;
                }
            }
            if (metricVal === null) {
                const tailNum = flatLi.match(/([\d.]+(?:万|亿)|\d{3,})\s*$/u);
                if (tailNum?.[1]) metricVal = parseCiweimaoNumber(tailNum[1]);
            }

            seenBookIds.add(bookId);
            items.push({
                rank: items.length + 1,
                bookId,
                title,
                author,
                genre: genreBracket,
                metricVal,
                coverUrl: coverById.get(bookId) ?? "",
            });
        }

        if (items.length > 0) {
            sections.set(curSec.header, items);
        }
    }

    if (sections.size === 0) {
        const lineText = decodeCiweimaoEntities(
            html
                .replace(/<script[\s\S]*?<\/script>/giu, "\n")
                .replace(/<style[\s\S]*?<\/style>/giu, "\n")
                .replace(/<(?:br|hr)\b[^>]*\/?>/giu, "\n")
                .replace(/<\/?(?:div|p|li|ul|ol|h[1-6]|span|a|em|i|tr|td)\b[^>]*>/giu, "\n")
                .replace(/<[^>]*>/gu, ""),
        );
        const lines = lineText
            .split(/\r?\n/u)
            .map((l) => l.trim())
            .filter(Boolean);

        let curHeader = "";
        let curItems: RawCiweimaoRankItem[] = [];

        for (let i = 0; i < lines.length; i += 1) {
            const line = lines[i]!;
            if (ALL_KNOWN_HEADERS.has(line)) {
                if (curHeader && curItems.length > 0) {
                    sections.set(curHeader, curItems);
                }
                curHeader = line;
                curItems = [];
                continue;
            }
            if (!curHeader) continue;
            if (/^(?:周榜|月榜|总榜|更多)$/u.test(line)) continue;

            if (line === "NO.1" && i + 3 < lines.length) {
                const t1 = lines[i + 1] ?? "";
                const a1 = lines[i + 2] ?? "";
                const v1 = lines[i + 3] ?? "";
                if (ALL_KNOWN_HEADERS.has(v1)) continue;
                const bid = titleToId.get(t1.replace(/\s+/gu, "")) ?? `no1_${String(curItems.length + 1)}`;
                curItems.push({
                    rank: 1,
                    bookId: bid,
                    title: t1,
                    author: a1,
                    genre: "",
                    metricVal: parseCiweimaoNumber(v1),
                    coverUrl: coverById.get(bid) ?? "",
                });
                i += 3;
                continue;
            }

            const rm = line.match(/^(\d{1,2})\[(.+?)\](.+)$/u);
            if (rm?.[1] && rm[2] && rm[3]) {
                const nextLine = lines[i + 1] ?? "";
                let metricVal: number | null = null;
                if (/^[\d.]+(?:万|亿)?$/u.test(nextLine)) {
                    metricVal = parseCiweimaoNumber(nextLine);
                    i += 1;
                }
                const bTitle = rm[3].trim();
                const bid = titleToId.get(bTitle.replace(/\s+/gu, "")) ?? `r${rm[1]}_${bTitle}`;
                curItems.push({
                    rank: Number.parseInt(rm[1], 10),
                    bookId: bid,
                    title: bTitle,
                    author: "",
                    genre: rm[2].trim(),
                    metricVal,
                    coverUrl: coverById.get(bid) ?? "",
                });
            }
        }
        if (curHeader && curItems.length > 0) {
            sections.set(curHeader, curItems);
        }
    }

    return {
        isChallengeOrGate: false,
        pageTitle,
        sections,
    };
}

/** 将刺猬猫单榜条目映射为标准 `NormalizedRankEntry[]`（按该榜绑定的独立 `primaryMetricKey` 严格分键，零混填）。 */
export function buildCiweimaoBoardEntries(
    rawItems: readonly RawCiweimaoRankItem[],
    board: RadarBoardDescriptor,
    observedAtIso: string,
): readonly NormalizedRankEntry[] {
    const metricKey = board.primaryMetricKey;
    return rawItems.map((item, idx): NormalizedRankEntry => {
        const rankPos = item.rank > 0 ? item.rank : idx + 1;
        const workUid = `ciweimao:${item.bookId}`;
        const val = item.metricVal;
        const extraMetrics = materializeDerivedMetrics(
            CIWEIMAO_METRICS,
            {
                ...(metricKey !== null ? {[metricKey]: val} : {}),
            },
            null,
        );

        const work: NormalizedWork = {
            workUid,
            platform: "ciweimao",
            platformWorkId: item.bookId,
            canonicalWorkId: workUid,
            title: item.title,
            authorRaw: item.author,
            authorNorm: normalizeAuthorName(item.author),
            genderChannel: "mixed",
            mainCategory: item.genre || "二次元",
            subCategory: "",
            tags: item.genre ? [item.genre] : [],
            stylelabDomain: null,
            serialStatus: "unknown",
            wordCount: null,
            chapterCount: null,
            introText: "",
            coverUrl: item.coverUrl || null,
            sourceUrl: /^\d+$/u.test(item.bookId) ? `${CIWEIMAO_BOOK_BASE_URL}/${item.bookId}` : null,
            latestChapterTitle: null,
            latestUpdatedAt: null,
            isNonfictionFlag: detectNonfictionWork({
                title: item.title,
                authorRaw: item.author,
                mainCategory: item.genre,
            }).isNonfiction,
            primaryMetricKey: metricKey,
            primaryMetricValue: val,
            extraMetrics,
        };

        return {
            work,
            boardId: board.boardId,
            subGenreKey: "__all__",
            rankPos,
            primaryMetricKey: metricKey,
            primaryMetricValue: val,
            metricRawText: val !== null ? String(val) : null,
            extraMetrics,
            observedAt: observedAtIso,
            coveredDepth: rawItems.length,
        };
    });
}

function mapCiweimaoStatus(text: string): SerialStatus {
    if (/完结|完本/u.test(text)) return "completed";
    if (/连载/u.test(text)) return "ongoing";
    if (/暂停|断更|太监/u.test(text)) return "hiatus";
    return "unknown";
}

export interface ParsedCiweimaoBookDetailBundle {
    readonly detail: NormalizedWork | null;
    readonly toc: readonly ChapterTocItem[];
    readonly rawReviews: readonly RawCommentInput[];
    readonly redactedReviews: readonly RedactedComment[];
    readonly totalReviewCount: number | null;
}

export function parseCiweimaoBookDetailHtml(
    html: string,
    workId: string,
    options?: {
        readonly salt?: Buffer;
        readonly saltGeneration?: number;
    },
): ParsedCiweimaoBookDetailBundle {
    const workUid = `ciweimao:${workId}`;

    const h1Match =
        html.match(/<(?:h1|h3)\b[^>]*class\s*=\s*["'][^"']*\btitle\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:h1|h3)>/iu) ??
        html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/iu);
    let title = "";
    let inlineAuthor = "";
    if (h1Match?.[1]) {
        const h1Inner = h1Match[1];
        const subSpan = h1Inner.match(/<span\b[^>]*>([\s\S]*?)<\/span>/iu);
        if (subSpan?.[1]) {
            inlineAuthor = stripCiweimaoTags(subSpan[1]).replace(/^作者[：:]?\s*/u, "").replace(/\s*著$/u, "").trim();
        }
        title = stripCiweimaoTags(h1Inner.replace(/<span\b[^>]*>[\s\S]*?<\/span>/giu, ""));
    }
    if (!title) {
        const headTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/iu)?.[1] ?? "";
        title = stripCiweimaoTags(headTitle).replace(/最新章节[\s\S]*$/u, "").trim();
    }

    const authorLinkMatch =
        html.match(/class\s*=\s*["'][^"']*\b(?:author-name|writer-name)\b[^"']*["'][^>]*>([\s\S]*?)<\//iu) ??
        html.match(/作者[：:]\s*<a[^>]*>([\s\S]*?)<\/a>/iu);
    const authorRaw =
        (authorLinkMatch?.[1] ? stripCiweimaoTags(authorLinkMatch[1]) : "") ||
        inlineAuthor ||
        (() => {
            const headTitle = stripCiweimaoTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/iu)?.[1] ?? "");
            return headTitle.match(/最新章节\(([^)]+)\)/u)?.[1]?.trim() ?? "";
        })();

    const breadcrumbCats = [
        ...html.matchAll(/class\s*=\s*["'][^"']*breadcrumb[^"']*["'][\s\S]*?<\/div>/giu),
    ]
        .flatMap((m) => [...m[0].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/giu)])
        .map((a) => stripCiweimaoTags(a[1] ?? ""))
        .filter((t) => t && !/^(?:首页|刺猬猫|欢乐书客)$/u.test(t));

    const labelBoxMatch = html.match(
        /<(?:p|div|ul)\b[^>]*class\s*=\s*["'][^"']*\b(?:label-box|tag-box|book-tags|tags)\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|div|ul)>/iu,
    );
    const tags: string[] = [];
    if (labelBoxMatch?.[1]) {
        for (const tagItem of labelBoxMatch[1].matchAll(/<(?:span|a|li|i)\b[^>]*>([\s\S]*?)<\/(?:span|a|li|i)>/giu)) {
            const t = stripCiweimaoTags(tagItem[1] ?? "").replace(/^#/u, "").trim();
            if (t && !tags.includes(t)) tags.push(t);
        }
    }

    const mainCategory = breadcrumbCats[0] ?? tags[0] ?? "二次元";
    const subCategory = breadcrumbCats[1] ?? "";

    const reviewSplitIdx = html.search(/class\s*=\s*["'][^"']*(?:book-comment|comment-box|review-list)/iu);
    const infoScopeHtml = reviewSplitIdx > 0 ? html.slice(0, reviewSplitIdx) : html;
    const infoText = stripCiweimaoTags(infoScopeHtml);

    const pickMetric = (patterns: readonly RegExp[]): number | null => {
        for (const re of patterns) {
            const m = infoText.match(re);
            if (m?.[1]) {
                const parsed = parseCiweimaoNumber(m[1]);
                if (parsed !== null) return parsed;
            }
        }
        return null;
    };

    const wordCount = pickMetric([
        /总字数[：:\s]*([\d.,]+\s*(?:万|亿)?)\s*字?/u,
        /([\d.,]+\s*(?:万|亿)?)\s*字/u,
    ]);
    const totalClicks = pickMetric([
        /总点击[：:\s]*([\d.,]+\s*(?:万|亿)?)/u,
        /点击[：:\s]*([\d.,]+\s*(?:万|亿)?)/u,
    ]);
    const totalRecommend = pickMetric([
        /总推荐[：:\s]*([\d.,]+\s*(?:万|亿)?)/u,
        /推荐票?[：:\s]*([\d.,]+\s*(?:万|亿)?)/u,
    ]);
    const favorites = pickMetric([
        /总收藏[：:\s]*([\d.,]+\s*(?:万|亿)?)/u,
        /收藏[：:\s]*([\d.,]+\s*(?:万|亿)?)/u,
    ]);
    const totalTsukkomi = pickMetric([
        /总吐槽[：:\s]*([\d.,]+\s*(?:万|亿)?)/u,
        /(?:间帖|吐槽)[：:\s]*([\d.,]+\s*(?:万|亿)?)/u,
    ]);
    const monthlyTickets = pickMetric([/月票[：:\s]*([\d.,]+\s*(?:万|亿)?)/u]);
    const bladeCount = pickMetric([/刀片[：:\s]*([\d.,]+\s*(?:万|亿)?)/u]);

    const statusMatch = infoText.match(/(连载中|已完结|完本|暂停更新)/u);
    const serialStatus = statusMatch?.[1] ? mapCiweimaoStatus(statusMatch[1]) : "unknown";

    const descMatch = infoScopeHtml.match(
        /<(?:div|p)\b[^>]*class\s*=\s*["'][^"']*\b(?:book-desc|desc|synopsis|intro)\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|p)>/iu,
    );
    const introText = descMatch?.[1]
        ? decodeCiweimaoEntities(
              descMatch[1]
                  .replace(/<br\s*\/?>/giu, "\n")
                  .replace(/<[^>]*>/gu, ""),
          )
              .split(/\r?\n/u)
              .map((l) => l.replace(/^[\s\u3000]+|[\s\u3000]+$/gu, ""))
              .filter(Boolean)
              .join("\n")
              .slice(0, 2000)
        : "";

    const coverMatch = infoScopeHtml.match(
        /<div\b[^>]*class\s*=\s*["'][^"']*cover[^"']*["'][^>]*>[\s\S]*?<img\b[^>]*(?:data-original|src)\s*=\s*["']([^"']+)["']/iu,
    );
    const coverUrl = coverMatch?.[1]?.trim() || null;

    const chapters: ChapterTocItem[] = [];
    const seenChapterIds = new Set<string>();
    let currentVolume: string | null = null;
    let vipStartChapter: number | null = null;

    const tocAreaIdx = html.search(/class\s*=\s*["'][^"']*(?:book-chapter|chapter-list|catalog)/iu);
    const tocScopeHtml = tocAreaIdx >= 0 ? html.slice(tocAreaIdx) : html;

    const tokenRe =
        /<(?:h[345]|div)\b[^>]*class\s*=\s*["'][^"']*\b(?:sub-tit|volume-title|vol-title)\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:h[345]|div)>|<li\b[^>]*>([\s\S]*?\/chapter\/\d+[\s\S]*?)<\/li>|<a\b[^>]*href\s*=\s*["'][^"']*\/chapter\/(\d+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/giu;
    let tm: RegExpExecArray | null;
    while ((tm = tokenRe.exec(tocScopeHtml)) !== null) {
        if (tm[1] !== undefined) {
            currentVolume = stripCiweimaoTags(tm[1]) || null;
            continue;
        }
        if (tm[2] !== undefined) {
            const liInner = tm[2];
            const linkM = liInner.match(/<a\b[^>]*href\s*=\s*["'][^"']*\/chapter\/(\d+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/iu);
            const chapId = linkM?.[1] ?? "";
            if (!chapId || seenChapterIds.has(chapId)) continue;
            const chapTitle = stripCiweimaoTags(linkM?.[2] ?? "");
            if (!chapTitle || /^(?:立即阅读|开始阅读|继续阅读)$/u.test(chapTitle)) continue;

            const isVip = /icon-lock|icon-vip|vip-tag|\[VIP\]/iu.test(liInner);
            const chapterIndex = chapters.length + 1;
            if (isVip && vipStartChapter === null) vipStartChapter = chapterIndex;

            seenChapterIds.add(chapId);
            chapters.push({
                chapterId: chapId,
                chapterIndex,
                volumeName: currentVolume,
                chapterTitle: chapTitle,
                isVip,
                publishedAt: null,
                wordCount: null,
                sourceUrl: `${CIWEIMAO_CHAPTER_BASE_URL}/${chapId}`,
            });
            continue;
        }
        if (tm[3] !== undefined && tm[4] !== undefined) {
            const chapId = tm[3];
            if (seenChapterIds.has(chapId)) continue;
            const chapTitle = stripCiweimaoTags(tm[4]);
            if (!chapTitle || /^(?:立即阅读|开始阅读|继续阅读)$/u.test(chapTitle)) continue;
            seenChapterIds.add(chapId);
            chapters.push({
                chapterId: chapId,
                chapterIndex: chapters.length + 1,
                volumeName: currentVolume,
                chapterTitle: chapTitle,
                isVip: false,
                publishedAt: null,
                wordCount: null,
                sourceUrl: `${CIWEIMAO_CHAPTER_BASE_URL}/${chapId}`,
            });
        }
    }

    const latestChap = chapters.length > 0 ? chapters[chapters.length - 1] : undefined;

    const revStarts: Array<{index: number; rawId: string}> = [];
    const revItemRe =
        /<(?:li|div)\b[^>]*(?:data-comment-id\s*=\s*["']([^"']+)["']|class\s*=\s*["'][^"']*\b(?:comment-item|review-item|J_CommentItem)\b[^"']*["'])[^>]*>/giu;
    let rm: RegExpExecArray | null;
    while ((rm = revItemRe.exec(html)) !== null) {
        const idAttr = rm[1] ?? rm[0].match(/data-id\s*=\s*["']([^"']+)["']/iu)?.[1] ?? "";
        revStarts.push({index: rm.index, rawId: idAttr});
    }

    const rawReviews: RawCommentInput[] = [];
    for (let i = 0; i < revStarts.length; i += 1) {
        const cur = revStarts[i]!;
        const nextIdx = i + 1 < revStarts.length ? revStarts[i + 1]!.index : html.length;
        const block = html.slice(cur.index, nextIdx);

        const bodyMatch = block.match(
            /<(?:div|p)\b[^>]*class\s*=\s*["'][^"']*\b(?:comment-content|review-content|desc|cnt)\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|p)>/iu,
        );
        if (!bodyMatch?.[1]) continue;
        const rawText = stripCiweimaoTags(bodyMatch[1]);
        if (!rawText) continue;

        const flatBlock = stripCiweimaoTags(block);
        const dateMatch = flatBlock.match(/(20\d{2}-\d{2}-\d{2})/u);
        const likeMatch =
            block.match(/class\s*=\s*["'][^"']*\b(?:like-num|praise-num)\b[^"']*["'][^>]*>\s*(\d+)/iu) ??
            flatBlock.match(/(?:点赞|赞)\s*[(（]?\s*(\d+)/u);
        const replyMatch =
            block.match(/class\s*=\s*["'][^"']*\b(?:reply-num)\b[^"']*["'][^>]*>\s*(\d+)/iu) ??
            flatBlock.match(/回复\s*[(（]?\s*(\d+)/u);

        const likeCount = likeMatch?.[1] ? Number.parseInt(likeMatch[1], 10) : 0;
        const replyCount = replyMatch?.[1] ? Number.parseInt(replyMatch[1], 10) : 0;
        const isAuthorReply = /作者回复|作者置顶/u.test(flatBlock) || /author-reply/iu.test(block);

        rawReviews.push({
            rawCommentId: cur.rawId || `cwm_rev_${String(i)}`,
            level: "book_review",
            text: rawText,
            likeCount,
            replyCount,
            isAuthorReply,
            ratingRaw: null,
            ratingScale: null,
            platformSentimentTag: null,
            sentimentSource: null,
            readerProgressChapters: null,
            createdAt: dateMatch?.[1] ?? null,
            sourceScope: "full_list",
        });
    }

    const redactedReviews = redactAndSampleComments(rawReviews, {
        salt: options?.salt ?? DEFAULT_LOCAL_SALT,
        saltGeneration: options?.saltGeneration ?? 1,
        platform: "ciweimao",
        workUid,
        defaultLevel: "book_review",
        topLikedLimit: 20,
        controversialLimit: 3,
    });

    const totalRevMatch = html.match(/(?:书评区|全部书评|评论)\s*[(（]?\s*(\d+)\s*[)）条]/u);
    const totalReviewCount = totalRevMatch?.[1] ? Number.parseInt(totalRevMatch[1], 10) : (rawReviews.length || null);

    const extraMetrics = materializeDerivedMetrics(
        CIWEIMAO_METRICS,
        {
            monthly_tickets: monthlyTickets,
            total_clicks: totalClicks,
            favorites,
            total_recommend: totalRecommend,
            total_tsukkomi: totalTsukkomi,
            blade_count: bladeCount,
        },
        wordCount,
    );

    const detail: NormalizedWork | null = title
        ? {
              workUid,
              platform: "ciweimao",
              platformWorkId: workId,
              canonicalWorkId: workUid,
              title,
              authorRaw,
              authorNorm: normalizeAuthorName(authorRaw),
              genderChannel: "mixed",
              mainCategory,
              subCategory,
              tags,
              stylelabDomain: null,
              serialStatus,
              wordCount,
              chapterCount: chapters.length > 0 ? chapters.length : null,
              vipStartChapter,
              introText,
              coverUrl,
              sourceUrl: `${CIWEIMAO_BOOK_BASE_URL}/${workId}`,
              latestChapterTitle: latestChap?.chapterTitle ?? null,
              latestUpdatedAt: null,
              isNonfictionFlag: detectNonfictionWork({
                  title,
                  authorRaw,
                  mainCategory,
                  introText,
              }).isNonfiction,
              primaryMetricKey: "monthly_tickets",
              primaryMetricValue: monthlyTickets,
              extraMetrics,
          }
        : null;

    return {
        detail,
        toc: chapters,
        rawReviews,
        redactedReviews,
        totalReviewCount,
    };
}

export function isCiweimaoEncryptedOrLoginShellHtml(html: string): boolean {
    if (/my_encrypt|get_session_key|请先登录|登录后继续阅读/iu.test(html)) {
        return true;
    }
    const hasReadableParagraph = /<p\b[^>]*class\s*=\s*["'][^"']*\bchapter\b[^"']*["'][^>]*>[^<]{4,}/iu.test(html);
    return !hasReadableParagraph;
}

/**
 * 将刺猬猫 Mode B CDP 提取出的阅读页正文与间帖（`tsukkomi`）原始数据归一化为 v2 `FetchedChapterPayload`、
 * `FetchedChapterCommentsBundle` 与已计算好的 `ParagraphCommentStat[]`。
 */
export function normalizeCiweimaoChapterAndTsukkomiBundle(
    raw: CiweimaoCdpChapterAndTsukkomiRawResult,
    params: {
        readonly workId: string;
        readonly chapterId: string;
        readonly chapterIndex: number;
        readonly volumeName?: string | null;
        readonly isVip: boolean;
        readonly accessTier?: AccessTier;
        readonly topLikedLimit?: number;
        readonly controversialLimit?: number;
        readonly capturedAtIso: string;
        readonly salt?: Buffer;
        readonly saltGeneration?: number;
    },
): {
    readonly chapterPayload: FetchedChapterPayload;
    readonly commentsBundle: FetchedChapterCommentsBundle;
    readonly paragraphStats: readonly ParagraphCommentStat[];
} {
    const workUid = `ciweimao:${params.workId}`;
    const publishedAtIso =
        raw.publishedAtText && !Number.isNaN(Date.parse(raw.publishedAtText))
            ? new Date(Date.parse(raw.publishedAtText)).toISOString()
            : null;
    // 页面上一个间帖气泡都没看到时分不清“零间帖”和选择器失效：记为未采集，不落零。
    const countsObserved = raw.countBadgeObserved ?? raw.paragraphs.some((p) => p.commentCount > 0);
    const totalTsukkomiInChapter = countsObserved ? raw.paragraphs.reduce((acc, p) => acc + p.commentCount, 0) : null;

    const nativeParaIds = raw.paragraphs.map((p) => p.nativeParagraphId);
    const chapterPayload = buildFetchedChapterPayload({
        workUid,
        chapterId: params.chapterId,
        chapterIndex: params.chapterIndex,
        volumeName: params.volumeName ?? null,
        chapterTitle: raw.chapterTitle || `第${String(params.chapterIndex)}章`,
        isVip: params.isVip,
        accessTier: params.accessTier ?? (params.isVip ? "vip_purchased_cdp" : "login_free_cdp"),
        publishedAt: publishedAtIso,
        bodyText: raw.paragraphs.map((p) => p.text).join("\n"),
        authorPsText: raw.authorPsText,
        authorNoteSeparation: "native_dom",
        chapterCommentCount: totalTsukkomiInChapter,
        capturedAt: params.capturedAtIso,
        nativeParaIds,
    });

    let hasAnyLoadedDetails = false;
    const paragraphBundles: RawParagraphCommentBundleInput[] = raw.paragraphs.map((pRaw, idx): RawParagraphCommentBundleInput => {
        if (pRaw.comments.length > 0) hasAnyLoadedDetails = true;
        const sumLoadedLikes = pRaw.comments.reduce((acc, c) => acc + c.likeCount, 0);
        // 仅当该段加载的评论数 >= 气泡总评数时，样本点赞和才等于整段真实总赞（radar.corpus 输出 4）
        const reportedTotalLikes =
            pRaw.commentCount === 0
                ? 0
                : pRaw.comments.length >= pRaw.commentCount
                    ? sumLoadedLikes
                    : null;

        return {
            paraIndex: idx,
            paraId: chapterPayload.paragraphs[idx]?.paraId ?? null,
            reportedCommentCount: pRaw.commentCount,
            reportedTotalLikes,
            reportedReplyCountSum: pRaw.comments.reduce((acc, c) => acc + c.replyCount, 0),
            hasAuthorReply: pRaw.comments.some((c) => c.isAuthorReply),
            comments: pRaw.comments.map((c): RawCommentInput => ({
                rawCommentId: c.rawCommentId,
                level: "paragraph",
                paraIndex: idx,
                paraId: chapterPayload.paragraphs[idx]?.paraId ?? null,
                text: c.text,
                likeCount: c.likeCount,
                replyCount: c.replyCount,
                isAuthorReply: c.isAuthorReply,
                createdAt: c.createdAtText,
                sourceScope: "full_list",
            })),
        };
    });

    const commentsBundle: FetchedChapterCommentsBundle = {
        paraCountsVisibility: countsObserved ? "complete" : "uncollected",
        paraDetailsVisibility: hasAnyLoadedDetails ? "partial" : "uncollected",
        chapterCommentsVisibility: "unavailable",
        countIncludesReplies: false,
        totalChapterCommentCount: totalTsukkomiInChapter,
        chapterComments: [],
        paragraphBundles,
    };

    const paragraphStats = computeParagraphCommentStats(chapterPayload.paragraphs, paragraphBundles, {
        salt: params.salt ?? DEFAULT_LOCAL_SALT,
        saltGeneration: params.saltGeneration ?? 1,
        platform: "ciweimao",
        workUid,
        chapterId: params.chapterId,
        contentSha256: chapterPayload.contentSha256,
        visibility: "complete",
        countIncludesReplies: false,
        topLikedLimit: params.topLikedLimit ?? 10,
        controversialLimit: params.controversialLimit ?? 3,
    });

    return {
        chapterPayload,
        commentsBundle,
        paragraphStats,
    };
}
