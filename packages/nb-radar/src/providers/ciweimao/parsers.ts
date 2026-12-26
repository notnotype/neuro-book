import { createHash, createHmac } from "node:crypto";
import type {
    AcquisitionMode,
    CommentPiiRedactor,
    ExtraMetricsRecord,
    FetchedBoardEntry,
    FetchedChapterPayload,
    FetchedParagraphCommentsPayload,
    FetchedTocPayload,
    NormalizedChapterParagraph,
    NormalizedChapterTocItem,
    NormalizedParagraphCommentStats,
    NormalizedRedactedComment,
    NormalizedWorkDetail,
    RadarBoardDescriptor,
    SerialStatus,
} from "../shared-types";
import type { CiweimaoCdpChapterAndTsukkomiRawResult } from "./cdp-scripts";
import {
    CIWEIMAO_BOOK_BASE_URL,
    CIWEIMAO_RANK_SECTIONS,
} from "./descriptors";

const DEFAULT_LOCAL_SALT = "nb-radar-ciweimao-local-default-salt";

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
    return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, name: string) => {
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
        cleaned = cleaned.replace(/<!--[\s\S]*?(?:-->|$)/g, "").replace(/<[^>]*>/g, " ");
    }
    return decodeCiweimaoEntities(cleaned.replace(/[<>]/g, "")).replace(/\s+/g, " ").trim();
}

export function normalizeCiweimaoAuthor(authorRaw: string): string {
    return authorRaw
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[\s\p{P}\p{S}]+/gu, "");
}

/**
 * 解析刺猬猫数值字符串（如 `"12.8万"`、`"1,245,000"`、`"89420"`、`"152.3万字"`）。
 */
export function parseCiweimaoNumber(raw: string | number | null | undefined): number | null {
    if (typeof raw === "number") {
        return Number.isFinite(raw) ? Math.round(raw) : null;
    }
    if (typeof raw !== "string") return null;
    const cleaned = raw
        .replace(/,/g, "")
        .replace(/(?:字|点击|推荐|收藏|吐槽|月票|刀片|条|票|次)$/g, "")
        .replace(/\s+/g, "")
        .trim();
    if (!cleaned) return null;

    const yiMatch = cleaned.match(/^(\d+(?:\.\d+)?)亿/);
    if (yiMatch?.[1]) {
        const v = Number.parseFloat(yiMatch[1]);
        return Number.isFinite(v) ? Math.round(v * 100_000_000) : null;
    }
    const wanMatch = cleaned.match(/^(\d+(?:\.\d+)?)万/);
    if (wanMatch?.[1]) {
        const v = Number.parseFloat(wanMatch[1]);
        return Number.isFinite(v) ? Math.round(v * 10_000) : null;
    }
    const plainMatch = cleaned.match(/^(\d+(?:\.\d+)?)/);
    if (plainMatch?.[1]) {
        const v = Number.parseFloat(plainMatch[1]);
        return Number.isFinite(v) ? Math.round(v) : null;
    }
    return null;
}

export function createCiweimaoDefaultRedactor(
    salt: string | Uint8Array = DEFAULT_LOCAL_SALT,
): CommentPiiRedactor {
    return {
        redact(input) {
            const commentUidHash = createHmac("sha256", salt)
                .update(`${input.platform}:${input.rawCommentId}`, "utf8")
                .digest("hex")
                .slice(0, 24);

            const textRedacted = input.rawText
                .replace(/@[\p{L}\p{N}_\-·]{1,24}/gu, "@读者")
                .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[已脱敏邮箱]")
                .replace(/(?:微信|vx|VX|WeChat|wechat)\s*[号：:]?\s*[A-Za-z][-_A-Za-z0-9]{5,19}/g, "[已脱敏账号]")
                .replace(/(?:QQ|qq|书友群|群)\s*[号：:]?\s*[1-9]\d{4,11}/g, "[已脱敏号码]")
                .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, "[已脱敏手机]")
                .trim();

            let createdAtBucket: string | null = null;
            if (typeof input.rawCreatedAt === "string") {
                const dm = input.rawCreatedAt.match(/(20\d{2}-\d{2}-\d{2})/);
                createdAtBucket = dm?.[1] ?? null;
            } else if (typeof input.rawCreatedAt === "number" && Number.isFinite(input.rawCreatedAt)) {
                createdAtBucket = new Date(input.rawCreatedAt).toISOString().slice(0, 10);
            }

            return {
                commentUidHash,
                textRedacted,
                createdAtBucket,
            };
        },
    };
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
    /** key 为 sectionHeader（如 `"月票榜"`、`"吐槽榜"`） */
    readonly sections: ReadonlyMap<string, readonly RawCiweimaoRankItem[]>;
}

const SECTION_HEADER_SET = new Set(CIWEIMAO_RANK_SECTIONS.map((s) => s.sectionHeader));

function cleanAnchorTitle(raw: string): string {
    return raw
        .replace(/^\d+\[[^\]]*\]/, "")
        .replace(/\s+[\d.]+(?:万|亿)?$/, "")
        .trim();
}

/**
 * 解析刺猬猫 `https://www.ciweimao.com/rank-index` 单页 9 大榜单 SSR HTML。
 *
 * 同时兼容：
 * 1. 结构化榜单 DOM 区块（按每个榜标题切分 HTML，直接从每个 `<li>` 内部的 `/book/{id}` 提取精确 `bookId`，
 *    彻底杜绝空封面 `<a href="/book/{id}"><img/></a>` 覆盖书名或重名错配）；
 * 2. 文本行序列状态机（`NO.1` 四行块 + `N[题材]书名` 两行块）回退解析。
 */
export function parseCiweimaoRankIndexHtml(html: string): ParsedCiweimaoRankIndex {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = titleMatch?.[1] ? stripCiweimaoTags(titleMatch[1]) : "";

    if (/安全验证|滑动验证|人机验证/.test(pageTitle) && !/\/book\/\d+/.test(html)) {
        return {
            isChallengeOrGate: true,
            pageTitle,
            sections: new Map(),
        };
    }

    // 建立全局 书名 -> bookId 与 bookId -> coverUrl 映射（按最长非空书名聚合，防空封面 anchor 覆盖）
    const longestTitleById = new Map<string, string>();
    const coverById = new Map<string, string>();
    const anchorRe = /<a\b[^>]*href\s*=\s*["'][^"']*\/book\/(\d+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
    let am: RegExpExecArray | null;
    while ((am = anchorRe.exec(html)) !== null) {
        const bid = am[1] ?? "";
        const inner = am[2] ?? "";
        if (!bid) continue;
        const imgSrc = inner.match(/<img\b[^>]*(?:data-original|data-src|src)\s*=\s*["']([^"']+)["']/i)?.[1];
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
        const norm = bTitle.replace(/\s+/g, "");
        if (norm && !titleToId.has(norm)) {
            titleToId.set(norm, bid);
        }
    }

    // 查找页面内 9 个榜单标题标签出现的位置并切片解析各榜内部 `<li>`
    const headerPositions: Array<{ header: string; index: number }> = [];
    const headerTagRe =
        /<(?:h[1-6]|div|span|p|strong)\b[^>]*>\s*(点击榜|收藏榜|推荐榜|订阅榜|月票榜|吐槽榜|新书榜|刀片榜|更新榜)\s*<\/(?:h[1-6]|div|span|p|strong)>/gi;
    let hm: RegExpExecArray | null;
    while ((hm = headerTagRe.exec(html)) !== null) {
        const headerName = hm[1] ?? "";
        if (headerName && !headerPositions.some((p) => p.header === headerName)) {
            headerPositions.push({ header: headerName, index: hm.index });
        }
    }
    headerPositions.sort((a, b) => a.index - b.index);

    const sections = new Map<string, RawCiweimaoRankItem[]>();

    for (let sIdx = 0; sIdx < headerPositions.length; sIdx++) {
        const curSec = headerPositions[sIdx]!;
        const nextIdx = sIdx + 1 < headerPositions.length ? headerPositions[sIdx + 1]!.index : html.length;
        const sectionHtml = html.slice(curSec.index, nextIdx);

        const items: RawCiweimaoRankItem[] = [];
        const seenBookIds = new Set<string>();

        const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
        let lm: RegExpExecArray | null;
        while ((lm = liRe.exec(sectionHtml)) !== null && items.length < 20) {
            const liHtml = lm[1] ?? "";
            const bookIdMatch = liHtml.match(/\/book\/(\d+)/);
            if (!bookIdMatch?.[1]) continue;
            const bookId = bookIdMatch[1];
            if (seenBookIds.has(bookId)) continue;

            // 从该 li 内所有指向该书的 anchor 中取最长非空文本为书名
            let title = "";
            for (const subA of liHtml.matchAll(/<a\b[^>]*href\s*=\s*["'][^"']*\/book\/\d+[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)) {
                const candidate = cleanAnchorTitle(stripCiweimaoTags(subA[1] ?? ""));
                if (candidate.length > title.length) {
                    title = candidate;
                }
            }
            if (!title) {
                title = longestTitleById.get(bookId) ?? "";
            }
            if (!title) continue;

            const flatLi = stripCiweimaoTags(liHtml);
            const genreBracket = flatLi.match(/\[([^\]]{1,12})\]/)?.[1]?.trim() ?? "";

            // 提取作者（NO.1 卡片常含显式作者元素或第三行作者名）
            let author = "";
            const authorMatch =
                liHtml.match(/class\s*=\s*["'][^"']*\b(?:author|writer|name-author)\b[^"']*["'][^>]*>([\s\S]*?)<\//i) ??
                liHtml.match(/href\s*=\s*["'][^"']*reader[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);
            if (authorMatch?.[1]) {
                author = stripCiweimaoTags(authorMatch[1]).replace(/^作者[：:]?\s*/, "").trim();
            }

            // 提取榜单数值（如 class="num" / "cnt" / 行尾数字或万级数值）
            let metricVal: number | null = null;
            const metricTagMatches = [
                ...liHtml.matchAll(
                    /<(?:span|p|em|i|div)\b[^>]*class\s*=\s*["'][^"']*\b(?:num|count|score|total|cnt|ticket)\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|p|em|i|div)>/gi,
                ),
            ];
            for (let k = metricTagMatches.length - 1; k >= 0; k--) {
                const txt = stripCiweimaoTags(metricTagMatches[k]?.[1] ?? "");
                if (!txt || txt === "NO.1" || /^\d{1,2}$/.test(txt) && Number(txt) === items.length + 1 && metricTagMatches.length > 1) {
                    continue;
                }
                const parsed = parseCiweimaoNumber(txt);
                if (parsed !== null) {
                    metricVal = parsed;
                    break;
                }
            }
            if (metricVal === null) {
                const tailNum = flatLi.match(/([\d.]+(?:万|亿)|\d{3,})\s*$/);
                if (tailNum?.[1]) {
                    metricVal = parseCiweimaoNumber(tailNum[1]);
                }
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

    // 回退通道：若未命中标准 `<li>` 结构，按页面换行文本流解析 NO.1 与 N[题材]书名
    if (sections.size === 0) {
        const lineText = decodeCiweimaoEntities(
            html
                .replace(/<script[\s\S]*?<\/script>/gi, "\n")
                .replace(/<style[\s\S]*?<\/style>/gi, "\n")
                .replace(/<(?:br|hr)\b[^>]*\/?>/gi, "\n")
                .replace(/<\/?(?:div|p|li|ul|ol|h[1-6]|span|a|em|i|tr|td)\b[^>]*>/gi, "\n")
                .replace(/<[^>]*>/g, ""),
        );
        const lines = lineText
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);

        let curHeader = "";
        let curItems: RawCiweimaoRankItem[] = [];

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i]!;
            if (SECTION_HEADER_SET.has(line)) {
                if (curHeader && curItems.length > 0) {
                    sections.set(curHeader, curItems);
                }
                curHeader = line;
                curItems = [];
                continue;
            }
            if (!curHeader) continue;
            if (/^(?:周榜|月榜|总榜|更多)$/.test(line)) continue;

            if (line === "NO.1" && i + 3 < lines.length) {
                const t1 = lines[i + 1] ?? "";
                const a1 = lines[i + 2] ?? "";
                const v1 = lines[i + 3] ?? "";
                if (SECTION_HEADER_SET.has(v1)) continue;
                const bid = titleToId.get(t1.replace(/\s+/g, "")) ?? `no1_${curItems.length + 1}`;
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

            const rm = line.match(/^(\d{1,2})\[(.+?)\](.+)$/);
            if (rm?.[1] && rm[2] && rm[3]) {
                const nextLine = lines[i + 1] ?? "";
                let metricVal: number | null = null;
                if (/^[\d.]+(?:万|亿)?$/.test(nextLine)) {
                    metricVal = parseCiweimaoNumber(nextLine);
                    i++;
                }
                const bTitle = rm[3].trim();
                const bid = titleToId.get(bTitle.replace(/\s+/g, "")) ?? `r${rm[1]}_${bTitle}`;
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

/**
 * 将刺猬猫单榜条目映射为标准 `FetchedBoardEntry`（按榜单别精确分流指标键，禁止跨口径混填）。
 */
export function buildCiweimaoBoardEntries(
    rawItems: readonly RawCiweimaoRankItem[],
    board: RadarBoardDescriptor,
    capturedAt: number,
): readonly FetchedBoardEntry[] {
    return rawItems.map((item, idx) => {
        const rankPos = item.rank > 0 ? item.rank : idx + 1;
        const workUid = `ciweimao:${item.bookId}`;
        const val = item.metricVal;

        const monthlyTickets = board.boardSlug === "monthly" ? val : null;
        const favorites = board.boardSlug === "favor" ? val : null;
        const totalRecommend = board.boardSlug === "recommend" ? val : null;

        const extraMetrics: ExtraMetricsRecord = {
            board_metric_kind: board.boardSlug,
            board_score: val,
            total_clicks: board.boardSlug === "click" ? val : null,
            total_tsukkomi: board.boardSlug === "tsukkomi" ? val : null,
            blade_count: board.boardSlug === "blade" ? val : null,
            subscribe_score: board.boardSlug === "subscribe" ? val : null,
        };

        const work: NormalizedWorkDetail = {
            workUid,
            platform: "ciweimao",
            platformWorkId: item.bookId,
            canonicalWorkId: workUid,
            title: item.title,
            authorRaw: item.author,
            authorNorm: normalizeCiweimaoAuthor(item.author),
            genderChannel: "mixed",
            mainCategory: item.genre,
            subCategory: "",
            tags: item.genre ? [item.genre] : [],
            stylelabDomain: null,
            serialStatus: "unknown",
            pricingMode: "unknown",
            isNonfictionFlag: false,
            wordCount: null,
            chapterCount: null,
            latestChapterTitle: null,
            latestPublishedAt: null,
            introText: "",
            sourceUrl: /^\d+$/.test(item.bookId) ? `${CIWEIMAO_BOOK_BASE_URL}/${item.bookId}` : "",
            coverUrl: item.coverUrl,
            readCount: null,
            popularityHeat: null,
            favorites,
            monthlyTickets,
            totalRecommend,
            nutritionCount: null,
            platformScorePts: null,
            ratingScore: null,
            ratingCount: null,
            extraMetrics,
            rightsScope: "private_local_research",
            allowOpenRelease: false,
            capturedAt,
        };

        return {
            boardId: board.boardId,
            subGenreKey: "__all__",
            workUid,
            rankPos,
            primaryMetric: val,
            wordCountSnap: null,
            metricsSnap: {
                rank_pos: rankPos,
                board_score: val,
                board_metric_kind: board.boardSlug,
            },
            work,
        };
    });
}

function mapCiweimaoStatus(text: string): SerialStatus {
    if (/完结|完本/.test(text)) return "completed";
    if (/连载/.test(text)) return "ongoing";
    if (/暂停|断更|太监/.test(text)) return "hiatus";
    return "unknown";
}

export interface ParsedCiweimaoBookDetailBundle {
    readonly detail: NormalizedWorkDetail | null;
    readonly toc: FetchedTocPayload;
    readonly reviews: readonly NormalizedRedactedComment[];
    readonly totalReviewCount: number | null;
}

/**
 * 解析刺猬猫 `/book/{id}` 详情页 SSR HTML：
 * - 提取作品名、作者、主分类、二次元标签、总字数、总点击、总推荐、总收藏、总吐槽、月票与刀片、清洗简介；
 * - 提取分卷章节目录（`/chapter/{chapterId}` 及 VIP 锁图标识别）；
 * - 提取书评区长短评并完成入库级零 PII 脱敏。
 */
export function parseCiweimaoBookDetailHtml(
    html: string,
    workId: string,
    params: {
        readonly capturedAt: number;
        readonly redactor?: CommentPiiRedactor;
        readonly localSalt?: string | Uint8Array;
    },
): ParsedCiweimaoBookDetailBundle {
    const workUid = `ciweimao:${workId}`;
    const redactor = params.redactor ?? createCiweimaoDefaultRedactor(params.localSalt);

    // 1. 书名与作者
    const h1Match =
        html.match(/<(?:h1|h3)\b[^>]*class\s*=\s*["'][^"']*\btitle\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:h1|h3)>/i) ??
        html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    let title = "";
    let inlineAuthor = "";
    if (h1Match?.[1]) {
        const h1Inner = h1Match[1];
        const subSpan = h1Inner.match(/<span\b[^>]*>([\s\S]*?)<\/span>/i);
        if (subSpan?.[1]) {
            inlineAuthor = stripCiweimaoTags(subSpan[1]).replace(/^作者[：:]?\s*/, "").replace(/\s*著$/, "").trim();
        }
        title = stripCiweimaoTags(h1Inner.replace(/<span\b[^>]*>[\s\S]*?<\/span>/gi, ""));
    }
    if (!title) {
        const headTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
        title = stripCiweimaoTags(headTitle).replace(/最新章节[\s\S]*$/, "").trim();
    }

    const authorLinkMatch =
        html.match(/class\s*=\s*["'][^"']*\b(?:author-name|writer-name)\b[^"']*["'][^>]*>([\s\S]*?)<\//i) ??
        html.match(/作者[：:]\s*<a[^>]*>([\s\S]*?)<\/a>/i);
    const authorRaw =
        (authorLinkMatch?.[1] ? stripCiweimaoTags(authorLinkMatch[1]) : "") ||
        inlineAuthor ||
        (() => {
            const headTitle = stripCiweimaoTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
            return headTitle.match(/最新章节\(([^)]+)\)/)?.[1]?.trim() ?? "";
        })();

    // 2. 面包屑分类与标签
    const breadcrumbCats = [
        ...html.matchAll(/class\s*=\s*["'][^"']*breadcrumb[^"']*["'][\s\S]*?<\/div>/gi),
    ]
        .flatMap((m) => [...m[0].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)])
        .map((a) => stripCiweimaoTags(a[1] ?? ""))
        .filter((t) => t && !/^(首页|刺猬猫|欢乐书客)$/.test(t));

    const labelBoxMatch = html.match(
        /<(?:p|div|ul)\b[^>]*class\s*=\s*["'][^"']*\b(?:label-box|tag-box|book-tags|tags)\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|div|ul)>/i,
    );
    const tags: string[] = [];
    if (labelBoxMatch?.[1]) {
        for (const tagItem of labelBoxMatch[1].matchAll(/<(?:span|a|li|i)\b[^>]*>([\s\S]*?)<\/(?:span|a|li|i)>/gi)) {
            const t = stripCiweimaoTags(tagItem[1] ?? "").replace(/^#/, "").trim();
            if (t && !tags.includes(t)) tags.push(t);
        }
    }

    const mainCategory = breadcrumbCats[0] ?? tags[0] ?? "";
    const subCategory = breadcrumbCats[1] ?? "";

    // 3. 数值指标提取（字数、总点击、总推荐、总收藏、总吐槽、月票、刀片）
    const reviewSplitIdx = html.search(/class\s*=\s*["'][^"']*(?:book-comment|comment-box|review-list)/i);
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
        /总字数[：:\s]*([\d.,]+\s*(?:万|亿)?)\s*字?/,
        /([\d.,]+\s*(?:万|亿)?)\s*字/,
    ]);
    const totalClicks = pickMetric([
        /总点击[：:\s]*([\d.,]+\s*(?:万|亿)?)/,
        /点击[：:\s]*([\d.,]+\s*(?:万|亿)?)/,
    ]);
    const totalRecommend = pickMetric([
        /总推荐[：:\s]*([\d.,]+\s*(?:万|亿)?)/,
        /推荐票?[：:\s]*([\d.,]+\s*(?:万|亿)?)/,
    ]);
    const favorites = pickMetric([
        /总收藏[：:\s]*([\d.,]+\s*(?:万|亿)?)/,
        /收藏[：:\s]*([\d.,]+\s*(?:万|亿)?)/,
    ]);
    const totalTsukkomi = pickMetric([
        /总吐槽[：:\s]*([\d.,]+\s*(?:万|亿)?)/,
        /(?:间帖|吐槽)[：:\s]*([\d.,]+\s*(?:万|亿)?)/,
    ]);
    const monthlyTickets = pickMetric([/月票[：:\s]*([\d.,]+\s*(?:万|亿)?)/]);
    const bladeCount = pickMetric([/刀片[：:\s]*([\d.,]+\s*(?:万|亿)?)/]);

    const statusMatch = infoText.match(/(连载中|已完结|完本|暂停更新)/);
    const serialStatus = statusMatch?.[1] ? mapCiweimaoStatus(statusMatch[1]) : "unknown";

    // 4. 简介与封面
    const descMatch = infoScopeHtml.match(
        /<(?:div|p)\b[^>]*class\s*=\s*["'][^"']*\b(?:book-desc|desc|synopsis|intro)\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|p)>/i,
    );
    const introText = descMatch?.[1]
        ? decodeCiweimaoEntities(
              descMatch[1]
                  .replace(/<br\s*\/?>/gi, "\n")
                  .replace(/<[^>]*>/g, ""),
          )
              .split(/\r?\n/)
              .map((l) => l.replace(/^[\s\u3000]+|[\s\u3000]+$/g, ""))
              .filter(Boolean)
              .join("\n")
        : "";

    const coverMatch = infoScopeHtml.match(
        /<div\b[^>]*class\s*=\s*["'][^"']*cover[^"']*["'][^>]*>[\s\S]*?<img\b[^>]*(?:data-original|src)\s*=\s*["']([^"']+)["']/i,
    );
    const coverUrl = coverMatch?.[1]?.trim() ?? "";

    // 5. 分卷目录提取
    const chapters: NormalizedChapterTocItem[] = [];
    const seenChapterIds = new Set<string>();
    let currentVolume = "";
    let hasVip = false;
    let hasFree = false;

    const tocAreaIdx = html.search(/class\s*=\s*["'][^"']*(?:book-chapter|chapter-list|catalog)/i);
    const tocScopeHtml = tocAreaIdx >= 0 ? html.slice(tocAreaIdx) : html;

    const tokenRe =
        /<(?:h[345]|div)\b[^>]*class\s*=\s*["'][^"']*\b(?:sub-tit|volume-title|vol-title)\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:h[345]|div)>|<li\b[^>]*>([\s\S]*?\/chapter\/\d+[\s\S]*?)<\/li>|<a\b[^>]*href\s*=\s*["'][^"']*\/chapter\/(\d+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tokenRe.exec(tocScopeHtml)) !== null) {
        if (tm[1] !== undefined) {
            currentVolume = stripCiweimaoTags(tm[1]);
            continue;
        }
        if (tm[2] !== undefined) {
            const liInner = tm[2];
            const linkM = liInner.match(/<a\b[^>]*href\s*=\s*["'][^"']*\/chapter\/(\d+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);
            const chapId = linkM?.[1] ?? "";
            if (!chapId || seenChapterIds.has(chapId)) continue;
            const chapTitle = stripCiweimaoTags(linkM?.[2] ?? "");
            if (!chapTitle || /^(立即阅读|开始阅读|继续阅读)$/.test(chapTitle)) continue;

            const isVip = /icon-lock|icon-vip|vip-tag|\[VIP\]/i.test(liInner);
            if (isVip) hasVip = true;
            else hasFree = true;

            seenChapterIds.add(chapId);
            chapters.push({
                workUid,
                chapterId: chapId,
                volumeName: currentVolume,
                chapterIndex: chapters.length + 1,
                chapterTitle: chapTitle,
                isVip,
                isLocked: false,
                publishedAt: null,
                wordCountReported: null,
                chapterCommentCount: null,
            });
            continue;
        }
        if (tm[3] !== undefined && tm[4] !== undefined) {
            const chapId = tm[3];
            if (seenChapterIds.has(chapId)) continue;
            const chapTitle = stripCiweimaoTags(tm[4]);
            if (!chapTitle || /^(立即阅读|开始阅读|继续阅读)$/.test(chapTitle)) continue;
            seenChapterIds.add(chapId);
            hasFree = true;
            chapters.push({
                workUid,
                chapterId: chapId,
                volumeName: currentVolume,
                chapterIndex: chapters.length + 1,
                chapterTitle: chapTitle,
                isVip: false,
                isLocked: false,
                publishedAt: null,
                wordCountReported: null,
                chapterCommentCount: null,
            });
        }
    }

    const latestChap = chapters.length > 0 ? chapters[chapters.length - 1] : undefined;
    const pricingMode = hasVip && hasFree ? "mixed" : hasVip ? "vip" : chapters.length > 0 ? "free" : "unknown";

    // 6. 书评区长短评提取 + 零 PII 脱敏
    const revStarts: Array<{ index: number; rawId: string }> = [];
    const revItemRe =
        /<(?:li|div)\b[^>]*(?:data-comment-id\s*=\s*["']([^"']+)["']|class\s*=\s*["'][^"']*\b(?:comment-item|review-item|J_CommentItem)\b[^"']*["'])[^>]*>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = revItemRe.exec(html)) !== null) {
        const idAttr =
            rm[1] ??
            rm[0].match(/data-id\s*=\s*["']([^"']+)["']/i)?.[1] ??
            "";
        revStarts.push({ index: rm.index, rawId: idAttr });
    }

    const reviews: NormalizedRedactedComment[] = [];
    const seenHashes = new Set<string>();

    for (let i = 0; i < revStarts.length; i++) {
        const cur = revStarts[i]!;
        const nextIdx = i + 1 < revStarts.length ? revStarts[i + 1]!.index : html.length;
        const block = html.slice(cur.index, nextIdx);

        const bodyMatch = block.match(
            /<(?:div|p)\b[^>]*class\s*=\s*["'][^"']*\b(?:comment-content|review-content|desc|cnt)\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|p)>/i,
        );
        if (!bodyMatch?.[1]) continue;
        const rawText = stripCiweimaoTags(bodyMatch[1]);
        if (!rawText) continue;

        const flatBlock = stripCiweimaoTags(block);
        const dateMatch = flatBlock.match(/(20\d{2}-\d{2}-\d{2})/);
        const likeMatch =
            block.match(/class\s*=\s*["'][^"']*\b(?:like-num|praise-num)\b[^"']*["'][^>]*>\s*(\d+)/i) ??
            flatBlock.match(/(?:点赞|赞)\s*[(（]?\s*(\d+)/);
        const replyMatch =
            block.match(/class\s*=\s*["'][^"']*\b(?:reply-num)\b[^"']*["'][^>]*>\s*(\d+)/i) ??
            flatBlock.match(/回复\s*[(（]?\s*(\d+)/);

        const likeCount = likeMatch?.[1] ? Number.parseInt(likeMatch[1], 10) : 0;
        const replyCount = replyMatch?.[1] ? Number.parseInt(replyMatch[1], 10) : 0;
        const isAuthorReply = /作者回复|作者置顶/.test(flatBlock) || /author-reply/i.test(block);

        const redacted = redactor.redact({
            platform: "ciweimao",
            rawCommentId: cur.rawId || `cwm_rev_${i}`,
            rawText,
            rawCreatedAt: dateMatch?.[1] ?? null,
        });
        if (seenHashes.has(redacted.commentUidHash)) continue;
        seenHashes.add(redacted.commentUidHash);

        const isControversial = replyCount >= 5 && replyCount > likeCount * 2;
        reviews.push({
            commentUidHash: redacted.commentUidHash,
            workUid,
            targetKind: "book_review",
            chapterId: null,
            paraIndex: null,
            sampleBucket: isControversial ? "high_reply_controversial" : likeCount > 0 ? "top_liked" : "recent",
            textRedacted: redacted.textRedacted,
            likeCount,
            replyCount,
            isAuthorReply,
            rating: null,
            sentimentBucket: null,
            readerProgressChapters: null,
            createdAtBucket: redacted.createdAtBucket,
            capturedAt: params.capturedAt,
        });
    }

    const totalRevMatch = html.match(/(?:书评区|全部书评|评论)\s*[(（]?\s*(\d+)\s*[)）条]/);
    const totalReviewCount = totalRevMatch?.[1] ? Number.parseInt(totalRevMatch[1], 10) : (reviews.length || null);

    const detail: NormalizedWorkDetail | null = title
        ? {
              workUid,
              platform: "ciweimao",
              platformWorkId: workId,
              canonicalWorkId: workUid,
              title,
              authorRaw,
              authorNorm: normalizeCiweimaoAuthor(authorRaw),
              genderChannel: "mixed",
              mainCategory,
              subCategory,
              tags,
              stylelabDomain: null,
              serialStatus,
              pricingMode,
              isNonfictionFlag: false,
              wordCount,
              chapterCount: chapters.length > 0 ? chapters.length : null,
              latestChapterTitle: latestChap?.chapterTitle ?? null,
              latestPublishedAt: null,
              introText,
              sourceUrl: `${CIWEIMAO_BOOK_BASE_URL}/${workId}`,
              coverUrl,
              readCount: null,
              popularityHeat: null,
              favorites,
              monthlyTickets,
              totalRecommend,
              nutritionCount: null,
              platformScorePts: null,
              ratingScore: null,
              ratingCount: totalReviewCount,
              extraMetrics: {
                  total_clicks: totalClicks,
                  total_tsukkomi: totalTsukkomi,
                  blade_count: bladeCount,
              },
              rightsScope: "private_local_research",
              allowOpenRelease: false,
              capturedAt: params.capturedAt,
          }
        : null;

    return {
        detail,
        toc: {
            workUid,
            platform: "ciweimao",
            platformWorkId: workId,
            capturedAt: params.capturedAt,
            chapters,
        },
        reviews,
        totalReviewCount,
    };
}

/**
 * 判断刺猬猫直连 `/chapter/{id}` HTML 是否为未登录/会话加密拦截壳（`my_encrypt` / 5.8KB 登录壳）。
 */
export function isCiweimaoEncryptedOrLoginShellHtml(html: string): boolean {
    if (/my_encrypt|get_session_key|请先登录|登录后继续阅读/i.test(html)) {
        return true;
    }
    const hasReadableParagraph = /<p\b[^>]*class\s*=\s*["'][^"']*\bchapter\b[^"']*["'][^>]*>[^<]{4,}/i.test(html);
    return !hasReadableParagraph;
}

function computeMedian(values: readonly number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 1) {
        return sorted[mid]!;
    }
    return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * 将刺猬猫 Mode B CDP 提取出的阅读页正文与间帖（`tsukkomi`）原始数据，
 * 归一化为与 `radar_chapters` / `radar_chapter_paragraphs` / `radar_paragraph_comment_stats` / `radar_comments`
 * 100% 对齐的结构化结果。
 */
export function normalizeCiweimaoChapterAndTsukkomiBundle(
    raw: CiweimaoCdpChapterAndTsukkomiRawResult,
    params: {
        readonly workId: string;
        readonly chapterId: string;
        readonly chapterIndex: number;
        readonly volumeName: string;
        readonly isVip: boolean;
        readonly topLikedLimit?: number;
        readonly controversialLimit?: number;
        readonly acquisitionMode?: AcquisitionMode;
        readonly capturedAt: number;
        readonly redactor?: CommentPiiRedactor;
        readonly localSalt?: string | Uint8Array;
    },
): {
    readonly chapterPayload: FetchedChapterPayload;
    readonly paragraphCommentsPayload: FetchedParagraphCommentsPayload;
} {
    const workUid = `ciweimao:${params.workId}`;
    const redactor = params.redactor ?? createCiweimaoDefaultRedactor(params.localSalt);
    const topLikedLimit = params.topLikedLimit ?? 8;
    const controversialLimit = params.controversialLimit ?? 3;

    const paragraphs: NormalizedChapterParagraph[] = [];
    let offset = 0;

    for (let idx = 0; idx < raw.paragraphs.length; idx++) {
        const pRaw = raw.paragraphs[idx]!;
        const text = pRaw.text;
        if (idx > 0) offset += 1;
        const paraSha256 = createHash("sha256").update(text, "utf8").digest("hex");
        const paraId =
            pRaw.nativeParagraphId && pRaw.nativeParagraphId.trim().length > 0
                ? pRaw.nativeParagraphId.trim()
                : `p_${idx}_${paraSha256.slice(0, 8)}`;
        const charStart = offset;
        const charEnd = offset + text.length;
        offset = charEnd;

        paragraphs.push({
            workUid,
            chapterId: params.chapterId,
            paraIndex: idx,
            paraId,
            charStart,
            charEnd,
            paraCharLen: text.length,
            isDialogue: /“[^”]+”|「[^」]+」|『[^』]+』|"[^"\n]+"/.test(text),
            text,
            paraSha256,
        });
    }

    const bodyText = raw.paragraphs.map((p) => p.text).join("\n");
    const contentSha256 = createHash("sha256").update(bodyText, "utf8").digest("hex");
    const chapterTitle = raw.chapterTitle || `第${params.chapterIndex}章`;
    const charCount = bodyText.length;

    const isAuthorNoteOnly =
        (charCount < 300 && /(?:请假|假条|感言|通知|推迟|停更|单章|上架感言|完结感言)/.test(chapterTitle)) ||
        (charCount === 0 && raw.authorPsText !== null && raw.authorPsText.length > 0);

    const publishedAt =
        raw.publishedAtText && !Number.isNaN(Date.parse(raw.publishedAtText))
            ? Date.parse(raw.publishedAtText)
            : null;

    const totalTsukkomiInChapter = raw.paragraphs.reduce((acc, p) => acc + p.commentCount, 0);

    const chapterPayload: FetchedChapterPayload = {
        workUid,
        platform: "ciweimao",
        platformWorkId: params.workId,
        chapterId: params.chapterId,
        volumeName: params.volumeName,
        chapterIndex: params.chapterIndex,
        chapterTitle,
        isVip: params.isVip,
        isLocked: false,
        publishedAt,
        wordCountReported: raw.wordCountReported,
        bodyText,
        authorPsText: raw.authorPsText,
        isAuthorNoteOnly,
        charCount,
        paragraphCount: paragraphs.length,
        chapterCommentCount: totalTsukkomiInChapter,
        contentSha256,
        paragraphs,
        acquisitionMode: params.acquisitionMode ?? "cdp",
        capturedAt: params.capturedAt,
    };

    // 计算章内归一化段评热度（消除老书与新书、首章与三百章的流量基线差）
    const counts = raw.paragraphs.map((p) => p.commentCount);
    const chapterMedian = computeMedian(counts);
    const medianDenom = Math.max(1, chapterMedian);
    const totalParas = raw.paragraphs.length;

    const paragraphStats: NormalizedParagraphCommentStats[] = [];
    const sampledComments: NormalizedRedactedComment[] = [];
    const seenCommentHashes = new Set<string>();

    for (let idx = 0; idx < raw.paragraphs.length; idx++) {
        const pRaw = raw.paragraphs[idx]!;
        const pStruct = paragraphs[idx]!;
        const commentCount = pRaw.commentCount;

        // 分位值：全章中评论数 <= 当前段的段落占比（严格小于 + 一半等于，范围 0.0..1.0，单段章有评为 1.0 无评为 0）
        let lessCount = 0;
        let equalCount = 0;
        for (const c of counts) {
            if (c < commentCount) lessCount++;
            else if (c === commentCount) equalCount++;
        }
        const percentile =
            totalParas <= 1
                ? commentCount > 0
                    ? 1
                    : 0
                : commentCount === 0 && counts.every((c) => c === 0)
                  ? 0
                  : Number(((lessCount + (equalCount - 1) / 2) / Math.max(1, totalParas - 1)).toFixed(4));

        const likesSorted = [...pRaw.comments].map((c) => c.likeCount).sort((a, b) => b - a);
        const totalLikes = likesSorted.reduce((acc, v) => acc + v, 0);
        const top1Likes = likesSorted[0] ?? 0;
        const top3LikesSum = (likesSorted[0] ?? 0) + (likesSorted[1] ?? 0) + (likesSorted[2] ?? 0);
        const replyCountSum = pRaw.comments.reduce((acc, c) => acc + c.replyCount, 0);
        const hasAuthorReply = pRaw.comments.some((c) => c.isAuthorReply);

        const commentsPer100Chars = Number(
            ((commentCount / Math.max(1, pStruct.paraCharLen)) * 100).toFixed(4),
        );
        const chapterMedianRatio = Number((commentCount / medianDenom).toFixed(4));

        paragraphStats.push({
            workUid,
            chapterId: params.chapterId,
            paraIndex: idx,
            paraId: pStruct.paraId,
            paraSha256: pStruct.paraSha256,
            commentCount,
            totalLikes,
            top1Likes,
            top3LikesSum,
            replyCountSum,
            hasAuthorReply,
            paraCharLen: pStruct.paraCharLen,
            commentsPer100Chars,
            chapterParaPercentile: Math.min(1, Math.max(0, percentile)),
            chapterMedianRatio,
            capturedAt: params.capturedAt,
        });

        if (pRaw.comments.length > 0) {
            // 采样热评：按赞 Top K + 高回复低赞比争议评 Top M
            const byLikes = [...pRaw.comments].sort((a, b) => b.likeCount - a.likeCount);
            const pickedTopLiked = byLikes.slice(0, topLikedLimit);
            const pickedRawIds = new Set(pickedTopLiked.map((c) => c.rawCommentId));

            const pickedControversial = pRaw.comments
                .filter(
                    (c) =>
                        !pickedRawIds.has(c.rawCommentId) &&
                        c.replyCount >= 3 &&
                        c.replyCount > c.likeCount * 2,
                )
                .sort((a, b) => b.replyCount - a.replyCount)
                .slice(0, controversialLimit);

            const emitComment = (
                item: (typeof pRaw.comments)[number],
                bucket: "top_liked" | "high_reply_controversial",
            ) => {
                const redacted = redactor.redact({
                    platform: "ciweimao",
                    rawCommentId: item.rawCommentId,
                    rawText: item.text,
                    rawCreatedAt: item.createdAtText,
                });
                if (seenCommentHashes.has(redacted.commentUidHash)) return;
                seenCommentHashes.add(redacted.commentUidHash);

                sampledComments.push({
                    commentUidHash: redacted.commentUidHash,
                    workUid,
                    targetKind: "paragraph",
                    chapterId: params.chapterId,
                    paraIndex: idx,
                    sampleBucket: bucket,
                    textRedacted: redacted.textRedacted,
                    likeCount: item.likeCount,
                    replyCount: item.replyCount,
                    isAuthorReply: item.isAuthorReply,
                    rating: null,
                    sentimentBucket: null,
                    readerProgressChapters: null,
                    createdAtBucket: redacted.createdAtBucket,
                    capturedAt: params.capturedAt,
                    extraMeta: {
                        paraId: pStruct.paraId,
                    },
                });
            };

            for (const c of pickedTopLiked) {
                emitComment(c, "top_liked");
            }
            for (const c of pickedControversial) {
                emitComment(c, "high_reply_controversial");
            }
        }
    }

    return {
        chapterPayload,
        paragraphCommentsPayload: {
            workUid,
            platform: "ciweimao",
            platformWorkId: params.workId,
            chapterId: params.chapterId,
            capturedAt: params.capturedAt,
            paragraphStats,
            sampledComments,
        },
    };
}
