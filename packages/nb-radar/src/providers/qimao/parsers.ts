import { createHash, createHmac } from "node:crypto";
import type {
    AcquisitionMode,
    CommentPiiRedactor,
    ExtraMetricsRecord,
    FetchedBoardEntry,
    FetchedChapterPayload,
    FetchedTocPayload,
    GenderChannel,
    NormalizedChapterParagraph,
    NormalizedChapterTocItem,
    NormalizedRedactedComment,
    NormalizedWorkDetail,
    RadarBoardDescriptor,
    SentimentBucket,
    SerialStatus,
} from "../shared-types";
import { QIMAO_KNOWN_MAIN_CATEGORIES, QIMAO_SHUKU_BASE_URL } from "./descriptors";

const DEFAULT_LOCAL_SALT = "nb-radar-qimao-local-default-salt";

const LIBRARY_REQUIRED_TITLE_MARKS = ["3天内更新", "30万以下", "连载中"] as const;
const LIBRARY_EXPECTED_SORT = "按点击量";
const LIBRARY_SORT_OPTIONS = new Set(["按点击量", "按总字数", "最近更新", "按收藏数"]);

const HTML_ENTITIES: Readonly<Record<string, string>> = {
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

export function decodeQimaoHtmlEntities(raw: string): string {
    return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, name: string) => {
        if (name.startsWith("#x") || name.startsWith("#X")) {
            const cp = Number.parseInt(name.slice(2), 16);
            return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : whole;
        }
        if (name.startsWith("#")) {
            const cp = Number.parseInt(name.slice(1), 10);
            return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : whole;
        }
        const hit = HTML_ENTITIES[name] ?? HTML_ENTITIES[name.toLowerCase()];
        return hit !== undefined ? hit : whole;
    });
}

/**
 * 安全剥离 HTML 注释与标签并解码实体（防止嵌套残缺注释拼出新标签）。
 */
export function stripQimaoHtmlText(html: string): string {
    let stripped = html;
    let prev: string | null = null;
    while (stripped !== prev) {
        prev = stripped;
        stripped = stripped.replace(/<!--[\s\S]*?(?:-->|$)/g, "").replace(/<[^>]*>/g, " ");
    }
    return decodeQimaoHtmlEntities(stripped.replace(/[<>]/g, "")).replace(/\s+/g, " ").trim();
}

function readAttrValue(attrs: string, attrName: string): string | null {
    const re = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
    const m = attrs.match(re);
    if (!m) return null;
    const val = m[1] ?? m[2] ?? m[3] ?? "";
    return decodeQimaoHtmlEntities(val);
}

function findElementsByClasses(
    html: string,
    requiredClasses: readonly string[],
    limit = Number.POSITIVE_INFINITY,
): Array<{ readonly attrs: string; readonly inner: string }> {
    const found: Array<{ readonly attrs: string; readonly inner: string }> = [];
    const openRe = /<([a-zA-Z][\w-]*)\b([^>]*)>/g;
    let m: RegExpExecArray | null;
    while ((m = openRe.exec(html)) !== null && found.length < limit) {
        const tag = (m[1] ?? "").toLowerCase();
        const attrs = m[2] ?? "";
        const cls = readAttrValue(attrs, "class");
        if (!cls) continue;
        const tokens = cls.split(/\s+/);
        if (!requiredClasses.every((reqCls) => tokens.includes(reqCls))) continue;

        const closeRe = new RegExp(`<\\/${tag}\\s*>`, "gi");
        closeRe.lastIndex = openRe.lastIndex;
        const closeMatch = closeRe.exec(html);
        const endIdx = closeMatch ? closeMatch.index : html.length;
        found.push({
            attrs,
            inner: html.slice(openRe.lastIndex, endIdx),
        });
    }
    return found;
}

function firstElementByClass(
    html: string,
    className: string,
): { readonly attrs: string; readonly inner: string } | null {
    return findElementsByClasses(html, [className], 1)[0] ?? null;
}

export function normalizeQimaoAuthor(authorRaw: string): string {
    return authorRaw
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[\s\p{P}\p{S}]+/gu, "");
}

/**
 * 解析七猫数值文案（如 `"109.0万"`、`"18.5万字"`、`"8500字"`、`"95.2万 热度"`）为整数。
 */
export function parseQimaoCount(raw: string | number | null | undefined): number | null {
    if (typeof raw === "number") {
        return Number.isFinite(raw) ? Math.round(raw) : null;
    }
    if (typeof raw !== "string") return null;
    const cleaned = raw
        .replace(/,/g, "")
        .replace(/[\uE000-\uF8FF]/g, "")
        .replace(/(?:热度|字数|字|人气|分|次|人)$/g, "")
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
    const numMatch = cleaned.match(/^(\d+(?:\.\d+)?)/);
    if (numMatch?.[1]) {
        const v = Number.parseFloat(numMatch[1]);
        return Number.isFinite(v) ? Math.round(v) : null;
    }
    return null;
}

export function mapQimaoSerialStatus(raw: string): SerialStatus {
    if (/完结/.test(raw)) return "completed";
    if (/连载/.test(raw)) return "ongoing";
    if (/断更|停更|暂停/.test(raw)) return "hiatus";
    return "unknown";
}

function inferQimaoChannelGender(channelId: string, fallback: GenderChannel): GenderChannel {
    if (channelId === "1") return "male";
    if (channelId === "2") return "female";
    return fallback;
}

/** 七猫出版频道硬过滤判据（`channelId === "3"` 为出版图书） */
export function isQimaoPublishedChannel(channelId: string): boolean {
    return channelId.trim() === "3";
}

function detectNonfictionText(title: string, intro: string, author: string): boolean {
    if (/(?:出版社|编委会|编写组)$/.test(author)) return true;
    return /(?:实战教程|从入门到精通|运营指南|一本通|考试真题|考研辅导)/.test(`${title} ${intro}`);
}

function cleanQimaoIntro(raw: string): string {
    return raw
        .replace(/\s*(?:飙升|上升|下降)\s*\d+\s*名\s*$/g, "")
        .replace(/\s*(?:上一页|下一页)\s*$/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

export function createQimaoDefaultRedactor(salt: string | Uint8Array = DEFAULT_LOCAL_SALT): CommentPiiRedactor {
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
                .replace(/(?:QQ|qq|群)\s*[号：:]?\s*[1-9]\d{4,11}/g, "[已脱敏号码]")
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

export interface RawQimaoLibraryBookItem {
    readonly bookId: string;
    readonly title: string;
    readonly author: string;
    readonly channelId: string;
    readonly mainCategoryId: string;
    readonly subCategory: string;
    readonly statusText: string;
    readonly wordCount: number | null;
    readonly latestUpdateText: string;
    readonly introText: string;
    readonly coverUrl: string;
}

export interface ParsedQimaoLibraryPage {
    readonly pageTitle: string;
    readonly activeSort: string;
    readonly activePage: number | null;
    readonly maxPage: number | null;
    readonly filterProblems: readonly string[];
    readonly rawItems: readonly RawQimaoLibraryBookItem[];
    readonly webnovelItems: readonly RawQimaoLibraryBookItem[];
    readonly excludedPublishedCount: number;
}

/**
 * 解析七猫书库筛选页（`3天内更新 · 30万以下 · 连载中 · 按点击量`），
 * 自动校验筛选标题生效并剔除出版物（`channelId === "3"`）。
 */
export function parseQimaoLibraryPageHtml(html: string, requestedPage = 1): ParsedQimaoLibraryPage {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = titleMatch?.[1] ? stripQimaoHtmlText(titleMatch[1]) : "";

    const sortTabs = findElementsByClasses(html, ["tab-inner", "active"])
        .map((el) => stripQimaoHtmlText(el.inner))
        .filter((label) => LIBRARY_SORT_OPTIONS.has(label));
    const activeSort = sortTabs.length === 1 ? sortTabs[0]! : "";

    const pagerButtons = findElementsByClasses(html, ["page-btn", "num"])
        .map((el) => {
            const label = stripQimaoHtmlText(el.inner);
            const pageNum = /^\d+$/.test(label) ? Number.parseInt(label, 10) : null;
            const cls = readAttrValue(el.attrs, "class") ?? "";
            return {
                pageNum,
                active: cls.split(/\s+/).includes("active"),
            };
        })
        .filter((p): p is { pageNum: number; active: boolean } => p.pageNum !== null);

    const activePage = pagerButtons.find((p) => p.active)?.pageNum ?? null;
    const maxPage = pagerButtons.length > 0 ? Math.max(...pagerButtons.map((p) => p.pageNum)) : null;

    const filterProblems: string[] = [];
    const missingMarks = LIBRARY_REQUIRED_TITLE_MARKS.filter((mark) => !pageTitle.includes(mark));
    if (missingMarks.length > 0) {
        filterProblems.push(
            `Library page title "${pageTitle || "<empty>"}" missing filter markers [${missingMarks.join(", ")}]`,
        );
    }
    if (activeSort && activeSort !== LIBRARY_EXPECTED_SORT) {
        filterProblems.push(`Expected sort "${LIBRARY_EXPECTED_SORT}", got "${activeSort}"`);
    }
    if (activePage !== null && activePage !== requestedPage) {
        filterProblems.push(`Requested page ${requestedPage}, but active pager remained on page ${activePage}`);
    }

    const itemStarts: number[] = [];
    const liRe = /<li\b([^>]*)>/gi;
    let lm: RegExpExecArray | null;
    while ((lm = liRe.exec(html)) !== null) {
        const cls = readAttrValue(lm[1] ?? "", "class") ?? "";
        if (cls.split(/\s+/).includes("qm-cover-text-item")) {
            itemStarts.push(lm.index);
        }
    }

    const rawItems: RawQimaoLibraryBookItem[] = [];
    for (let i = 0; i < itemStarts.length; i++) {
        const start = itemStarts[i]!;
        const nextStart = i + 1 < itemStarts.length ? itemStarts[i + 1]! : html.length;
        const closeLi = html.indexOf("</li>", start);
        const chunk = html.slice(start, closeLi > start && closeLi < nextStart ? closeLi : nextStart);

        const titleEl = firstElementByClass(chunk, "s-tit");
        const anchorMatch = titleEl?.inner.match(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/i);
        const href = anchorMatch?.[1] ? (readAttrValue(anchorMatch[1], "href") ?? "") : "";
        const bookId = href.match(/\/shuku\/(\d+)\/?(?:[?#]|$)/)?.[1] ?? "";
        const title = anchorMatch?.[2] ? stripQimaoHtmlText(anchorMatch[2]) : "";

        const categoryEl = firstElementByClass(chunk, "s-category");
        const categoryHref = categoryEl ? (readAttrValue(categoryEl.attrs, "href") ?? "") : "";
        const catMatch = categoryHref.match(/\/shuku\/([a-z0-9]+)-(\d+)-(\d+)-/i);
        const channelId = catMatch?.[1] ?? "";
        const mainCategoryId = catMatch?.[2] ?? "";
        const subCategory = categoryEl ? stripQimaoHtmlText(categoryEl.inner) : "";

        const fieldText = (cls: string): string => {
            const el = firstElementByClass(chunk, cls);
            return el ? stripQimaoHtmlText(el.inner) : "";
        };

        const author = fieldText("s-author").replace(/^作者[：:]?\s*/, "").trim();
        if (!bookId || !title || !author) {
            continue;
        }

        const coverImgMatch = chunk.match(/<img\b([^>]*)>/i);
        const coverUrl = coverImgMatch?.[1]
            ? (readAttrValue(coverImgMatch[1], "data-src") ?? readAttrValue(coverImgMatch[1], "src") ?? "")
            : "";

        rawItems.push({
            bookId,
            title,
            author,
            channelId,
            mainCategoryId,
            subCategory,
            statusText: fieldText("s-status"),
            wordCount: parseQimaoCount(fieldText("s-words-num")),
            latestUpdateText: fieldText("s-update-time"),
            introText: cleanQimaoIntro(fieldText("s-desc")),
            coverUrl,
        });
    }

    const webnovelItems = rawItems.filter((item) => !isQimaoPublishedChannel(item.channelId));
    const excludedPublishedCount = rawItems.length - webnovelItems.length;

    return {
        pageTitle,
        activeSort,
        activePage,
        maxPage,
        filterProblems,
        rawItems,
        webnovelItems,
        excludedPublishedCount,
    };
}

/** 从七猫主类页 `<title>都市小说-好看的都市小说-...</title>` 提取主类名称 `"都市"` */
export function parseQimaoCategoryTitleHtml(html: string): string {
    const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = m?.[1] ? stripQimaoHtmlText(m[1]) : "";
    const catMatch = title.match(/^([^\s\-—|]+?)小说[-—_]/);
    return catMatch?.[1] ?? "";
}

export function buildQimaoLibraryEntries(
    items: readonly RawQimaoLibraryBookItem[],
    board: RadarBoardDescriptor,
    mainCategoryNames: ReadonlyMap<string, string>,
    capturedAt: number,
): readonly FetchedBoardEntry[] {
    return items.map((item, idx) => {
        const rankPos = idx + 1;
        const workUid = `qimao:${item.bookId}`;
        const resolvedMain =
            mainCategoryNames.get(item.mainCategoryId) ||
            QIMAO_KNOWN_MAIN_CATEGORIES[item.mainCategoryId] ||
            item.subCategory;
        const genderChannel = inferQimaoChannelGender(item.channelId, board.genderChannel);
        const sourceUrl = `${QIMAO_SHUKU_BASE_URL}/${item.bookId}/`;
        const isNonfiction = detectNonfictionText(item.title, item.introText, item.author);

        const work: NormalizedWorkDetail = {
            workUid,
            platform: "qimao",
            platformWorkId: item.bookId,
            canonicalWorkId: workUid,
            title: item.title,
            authorRaw: item.author,
            authorNorm: normalizeQimaoAuthor(item.author),
            genderChannel,
            mainCategory: resolvedMain,
            subCategory: item.subCategory,
            tags: item.subCategory ? [item.subCategory] : [],
            stylelabDomain: null,
            serialStatus: mapQimaoSerialStatus(item.statusText),
            pricingMode: "free",
            isNonfictionFlag: isNonfiction,
            wordCount: item.wordCount,
            chapterCount: null,
            latestChapterTitle: item.latestUpdateText || null,
            latestPublishedAt: null,
            introText: item.introText,
            sourceUrl,
            coverUrl: item.coverUrl,
            readCount: null,
            popularityHeat: null,
            favorites: null,
            monthlyTickets: null,
            totalRecommend: null,
            nutritionCount: null,
            platformScorePts: null,
            ratingScore: null,
            ratingCount: null,
            extraMetrics: {
                channel_id: item.channelId || null,
                main_category_id: item.mainCategoryId || null,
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
            // 书库本身按点击量页序排列，无热度数字字段
            primaryMetric: null,
            wordCountSnap: item.wordCount,
            metricsSnap: {
                rank_pos: rankPos,
                word_count: item.wordCount,
                popularity_heat: null,
            },
            work,
        };
    });
}

export interface ParsedQimaoRankResult {
    readonly isChallengeOrGate: boolean;
    readonly pageTitle: string;
    readonly entries: readonly FetchedBoardEntry[];
    readonly missingHeatCount: number;
    readonly warnings: readonly string[];
}

/**
 * 解析七猫排行榜（`/paihang/{boy|girl}/...`）SSR 首屏 HTML：
 * - 提取 Top 20 名次、作品 ID、书名、作者、主/子分类、状态、字数、简介；
 * - 当 SSR 首屏缺失前端异步注水的「热度」数字时，显式保留 `primaryMetric: null`
 *   及 `degradeCode: "partial_missing_heat"`，绝不伪造 0。
 */
export function parseQimaoRankHtml(
    html: string,
    board: RadarBoardDescriptor,
    capturedAt: number,
): ParsedQimaoRankResult {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = titleMatch?.[1] ? stripQimaoHtmlText(titleMatch[1]) : "";

    if (/安全验证|滑动验证|人机验证|访问验证/.test(pageTitle) && !/\/shuku\/\d+/.test(html)) {
        return {
            isChallengeOrGate: true,
            pageTitle,
            entries: [],
            missingHeatCount: 0,
            warnings: ["Qimao rank page hit security verification challenge"],
        };
    }

    // 按含 `/shuku/{bookId}/` 的 `<li>` 卡片块提取 Top 20 条目
    const liRe = /<li\b([^>]*)>([\s\S]*?)<\/li>/gi;
    const entries: FetchedBoardEntry[] = [];
    const seenIds = new Set<string>();
    let missingHeatCount = 0;

    let lm: RegExpExecArray | null;
    while ((lm = liRe.exec(html)) !== null) {
        const chunk = lm[2] ?? "";
        const anchorMatches = [...chunk.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
        let bookId = "";
        let title = "";
        let latestChapterTitle: string | null = null;

        for (const am of anchorMatches) {
            const href = readAttrValue(am[1] ?? "", "href") ?? "";
            const chapLinkMatch = href.match(/\/shuku\/(\d+)-(\d+)\/?/);
            if (chapLinkMatch?.[1]) {
                if (!bookId) bookId = chapLinkMatch[1];
                const chapTxt = stripQimaoHtmlText(am[2] ?? "").replace(/^最近更新\s*/, "").trim();
                if (chapTxt) latestChapterTitle = chapTxt;
                continue;
            }
            const bookMatch = href.match(/\/shuku\/(\d+)\/?(?:[?#]|$)/);
            if (!bookMatch?.[1]) continue;
            const id = bookMatch[1];
            const txt = stripQimaoHtmlText(am[2] ?? "");
            if (!bookId) bookId = id;
            if (txt && !/^\d+$/.test(txt) && !/^(?:立即阅读|加入书架|最近更新)/.test(txt)) {
                if (txt.length > title.length) {
                    title = txt;
                }
            }
        }

        if (!bookId || !title || seenIds.has(bookId)) {
            continue;
        }

        // 过滤侧栏极简推荐（仅含一个书名链接、无作者与分类信息的窄链接行）
        const authorEl =
            firstElementByClass(chunk, "s-author") ??
            firstElementByClass(chunk, "author") ??
            (() => {
                const am = chunk.match(/<a\b[^>]*href=["'][^"']*author[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);
                return am?.[1] ? { attrs: "", inner: am[1] } : null;
            })();

        const plainChunkText = stripQimaoHtmlText(chunk);
        let author = authorEl ? stripQimaoHtmlText(authorEl.inner).replace(/^作者[：:]?\s*/, "").trim() : "";
        if (!author) {
            const authorInline = plainChunkText.match(/作者[：:]\s*([^\s·|]+)/);
            author = authorInline?.[1] ?? "";
        }

        const catAnchors = [...chunk.matchAll(/<a\b[^>]*href=["'][^"']*\/shuku\/[a-z0-9]+-\d+-[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)]
            .map((x) => stripQimaoHtmlText(x[1] ?? ""))
            .filter(Boolean);
        const tagSpans = [
            ...findElementsByClasses(chunk, ["s-category"]).map((e) => stripQimaoHtmlText(e.inner)),
            ...findElementsByClasses(chunk, ["tag"]).map((e) => stripQimaoHtmlText(e.inner)),
        ].filter(Boolean);

        const categoryTokens = catAnchors.length > 0 ? catAnchors : tagSpans;
        const mainCategory = categoryTokens[0] ?? "";
        const subCategory = categoryTokens[1] ?? "";

        const statusMatch = plainChunkText.match(/(连载中|已完结)/);
        const wordsMatch = plainChunkText.match(/([\d.]+\s*万?字)/);
        const heatMatch = plainChunkText.match(/([\d.]+(?:\s*万)?)\s*热度/);

        // 如果既没有作者、也没有字数/状态/分类，说明是导航或页脚推荐链接而非排行榜主列表项
        if (!author && !wordsMatch && !statusMatch && categoryTokens.length === 0) {
            continue;
        }

        seenIds.add(bookId);

        const rankEl =
            firstElementByClass(chunk, "num") ??
            firstElementByClass(chunk, "rank-num") ??
            firstElementByClass(chunk, "s-num");
        const parsedRank = rankEl ? Number.parseInt(stripQimaoHtmlText(rankEl.inner), 10) : Number.NaN;
        const rankPos = Number.isInteger(parsedRank) && parsedRank > 0 ? parsedRank : entries.length + 1;

        const descEl =
            firstElementByClass(chunk, "s-desc") ??
            firstElementByClass(chunk, "intro") ??
            firstElementByClass(chunk, "desc");
        const introText = descEl ? cleanQimaoIntro(stripQimaoHtmlText(descEl.inner)) : "";

        if (!latestChapterTitle) {
            const updEl = firstElementByClass(chunk, "s-update") ?? firstElementByClass(chunk, "update");
            if (updEl) {
                latestChapterTitle = stripQimaoHtmlText(updEl.inner).replace(/^最近更新[：:\s]*/, "") || null;
            }
        }

        const imgMatch = chunk.match(/<img\b([^>]*)>/i);
        const coverUrl = imgMatch?.[1]
            ? (readAttrValue(imgMatch[1], "data-src") ?? readAttrValue(imgMatch[1], "src") ?? "")
            : "";

        const wordCount = wordsMatch?.[1] ? parseQimaoCount(wordsMatch[1]) : null;
        const heatScore = heatMatch?.[1] ? parseQimaoCount(heatMatch[1]) : null;
        const isMissingHeat = heatScore === null;
        if (isMissingHeat) {
            missingHeatCount++;
        }

        const workUid = `qimao:${bookId}`;
        const work: NormalizedWorkDetail = {
            workUid,
            platform: "qimao",
            platformWorkId: bookId,
            canonicalWorkId: workUid,
            title,
            authorRaw: author,
            authorNorm: normalizeQimaoAuthor(author),
            genderChannel: board.genderChannel,
            mainCategory,
            subCategory,
            tags: [mainCategory, subCategory].filter(Boolean),
            stylelabDomain: null,
            serialStatus: statusMatch?.[1] ? mapQimaoSerialStatus(statusMatch[1]) : "unknown",
            pricingMode: "free",
            isNonfictionFlag: detectNonfictionText(title, introText, author),
            wordCount,
            chapterCount: null,
            latestChapterTitle,
            latestPublishedAt: null,
            introText,
            sourceUrl: `${QIMAO_SHUKU_BASE_URL}/${bookId}/`,
            coverUrl,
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

        entries.push({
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
            ...(isMissingHeat ? { degradeCode: "partial_missing_heat" as const } : {}),
            work,
        });
    }

    const warnings: string[] = [];
    if (entries.length > 0 && missingHeatCount > 0) {
        warnings.push(
            `Qimao SSR omitted dynamic heat values on ${missingHeatCount}/${entries.length} entries (marked partial_missing_heat; attach CDP to hydrate exact heat)`,
        );
    }

    return {
        isChallengeOrGate: false,
        pageTitle,
        entries,
        missingHeatCount,
        warnings,
    };
}

/**
 * 提取七猫书评中的阅读进度（如 `"已读至第128章"`、`"读了45章后点评"`、`"阅读不足30分钟"`）。
 */
export function extractQimaoReaderProgress(text: string): {
    readonly chapters: number | null;
    readonly rawProgressText: string | null;
} {
    const chapMatch = text.match(/(?:已读至|阅读至|读至|看到|读了)\s*第?\s*(\d+)\s*章(?:后点评)?/);
    if (chapMatch?.[1]) {
        return {
            chapters: Number.parseInt(chapMatch[1], 10),
            rawProgressText: chapMatch[0].trim(),
        };
    }
    const timeOrFinishMatch = text.match(/(?:已读完|读完点评|阅读(?:不足|超过)?\s*\d+\s*(?:分钟|小时)(?:后点评)?)/);
    if (timeOrFinishMatch?.[0]) {
        return {
            chapters: null,
            rawProgressText: timeOrFinishMatch[0].trim(),
        };
    }
    return { chapters: null, rawProgressText: null };
}

function parseQimaoReviewRating(blockHtml: string, flatText: string): number | null {
    const attrScore = blockHtml.match(/data-(?:score|rating|star)\s*=\s*["']([\d.]+)["']/i);
    if (attrScore?.[1]) {
        const val = Number.parseFloat(attrScore[1]);
        if (Number.isFinite(val) && val > 0) return val;
    }
    const textScore = flatText.match(/(?:评分[：:]?\s*)?(\d+(?:\.\d+)?)\s*分/);
    if (textScore?.[1]) {
        const val = Number.parseFloat(textScore[1]);
        if (Number.isFinite(val) && val > 0 && val <= 10) return val;
    }
    const textStar = flatText.match(/([1-5])\s*星/);
    if (textStar?.[1]) {
        return Number.parseInt(textStar[1], 10) * 2;
    }
    const widthPct = blockHtml.match(/class=["'][^"']*star[^"']*["'][^>]*style=["'][^"']*width\s*:\s*(\d+(?:\.\d+)?)%/i);
    if (widthPct?.[1]) {
        const pct = Number.parseFloat(widthPct[1]);
        if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
            return Number(((pct / 100) * 10).toFixed(1));
        }
    }
    const unicodeStars = (flatText.match(/★/g) ?? []).length;
    if (unicodeStars >= 1 && unicodeStars <= 5) {
        return unicodeStars * 2;
    }
    const activeStarCount = (
        blockHtml.match(/class\s*=\s*["'][^"']*\b(?:star-on|icon-star-on|star-active|active-star)\b/gi) ?? []
    ).length;
    if (activeStarCount >= 1 && activeStarCount <= 5) {
        return activeStarCount * 2;
    }
    return null;
}

function mapQimaoSentiment(ratingOn10Scale: number | null): SentimentBucket | null {
    if (ratingOn10Scale === null) return null;
    if (ratingOn10Scale >= 8) return "positive";
    if (ratingOn10Scale >= 5) return "mixed";
    return "negative";
}

export interface ParsedQimaoDetailAndReviews {
    readonly detail: NormalizedWorkDetail | null;
    readonly toc: FetchedTocPayload;
    readonly reviews: readonly NormalizedRedactedComment[];
    readonly totalReviewCount: number | null;
}

/**
 * 解析七猫作品详情页（`/shuku/{bookId}/`）：
 * - 提取作品详情（含公开评分、字数、状态、主子分类、热度、首章/目录入口）；
 * - 提取热门书评摘要（含评分星级、阅读进度「已读至第 N 章」及入库级零 PII 脱敏）。
 */
export function parseQimaoBookDetailHtml(
    html: string,
    workId: string,
    params: {
        readonly capturedAt: number;
        readonly redactor?: CommentPiiRedactor;
        readonly localSalt?: string | Uint8Array;
    },
): ParsedQimaoDetailAndReviews {
    const workUid = `qimao:${workId}`;
    const redactor = params.redactor ?? createQimaoDefaultRedactor(params.localSalt);

    const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const titleFromH1 = h1Match?.[1] ? stripQimaoHtmlText(h1Match[1]) : "";
    const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const titleFromHead = titleTagMatch?.[1]
        ? stripQimaoHtmlText(titleTagMatch[1]).replace(/免费阅读[\s\S]*$/, "").trim()
        : "";
    const title = titleFromH1 || titleFromHead;

    const authorEl =
        firstElementByClass(html, "author-name") ??
        firstElementByClass(html, "sub-title") ??
        firstElementByClass(html, "s-author");
    let authorRaw = authorEl
        ? stripQimaoHtmlText(authorEl.inner).replace(/^作者[：:]?\s*/, "").replace(/\s*著$/, "").trim()
        : "";
    if (!authorRaw && titleTagMatch?.[1]) {
        const am = stripQimaoHtmlText(titleTagMatch[1]).match(/作者[-—:：]\s*([^-—_]+?)作品/);
        authorRaw = am?.[1]?.trim() ?? "";
    }

    // 剥离书评区后再提取顶部作品级评分与指标，防止误中单条书评的分数
    const commentSectionIdx = html.search(/class\s*=\s*["'][^"']*(?:book-comment|qm-comment|comment-list|review-list)/i);
    const headerScopeHtml = commentSectionIdx > 0 ? html.slice(0, commentSectionIdx) : html;
    const headerScopeText = stripQimaoHtmlText(headerScopeHtml);

    const scoreEl =
        firstElementByClass(headerScopeHtml, "score") ??
        firstElementByClass(headerScopeHtml, "book-score") ??
        firstElementByClass(headerScopeHtml, "num-score");
    let ratingScore: number | null = null;
    if (scoreEl) {
        const v = Number.parseFloat(stripQimaoHtmlText(scoreEl.inner));
        if (Number.isFinite(v) && v > 0 && v <= 10) ratingScore = v;
    }
    if (ratingScore === null) {
        const sm = headerScopeText.match(/(\d\.\d)\s*分/);
        if (sm?.[1]) {
            const v = Number.parseFloat(sm[1]);
            if (Number.isFinite(v) && v > 0 && v <= 10) ratingScore = v;
        }
    }

    const ratingCountMatch = headerScopeText.match(/(\d+(?:\.\d+)?万?)\s*人评分/);
    const ratingCount = ratingCountMatch?.[1] ? parseQimaoCount(ratingCountMatch[1]) : null;

    const wordsMatch = headerScopeText.match(/([\d.]+\s*万?)\s*字/);
    const wordCount = wordsMatch?.[1] ? parseQimaoCount(wordsMatch[1]) : null;

    const heatMatch = headerScopeText.match(/([\d.]+(?:\s*万)?)\s*(?:热度|人气)/);
    const popularityHeat = heatMatch?.[1] ? parseQimaoCount(heatMatch[1]) : null;

    const statusMatch = headerScopeText.match(/(连载中|已完结)/);
    const serialStatus = statusMatch?.[1] ? mapQimaoSerialStatus(statusMatch[1]) : "unknown";

    const tagEls = findElementsByClasses(headerScopeHtml, ["tag"]).map((e) => stripQimaoHtmlText(e.inner));
    const catLinks = [
        ...headerScopeHtml.matchAll(/<a\b[^>]*href=["'][^"']*\/shuku\/([123])-(\d+)-[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi),
    ];
    let genderChannel: GenderChannel = "mixed";
    const categories: string[] = [];
    for (const cm of catLinks) {
        if (cm[1]) genderChannel = inferQimaoChannelGender(cm[1], genderChannel);
        const catName = stripQimaoHtmlText(cm[3] ?? "");
        if (catName && !categories.includes(catName)) categories.push(catName);
    }
    const allTags = [...new Set([...categories, ...tagEls].filter((t) => t && !/^(连载中|已完结|签约|VIP)$/i.test(t)))];
    const mainCategory = categories[0] ?? allTags[0] ?? "";
    const subCategory = categories[1] ?? allTags[1] ?? "";

    const introEl =
        firstElementByClass(headerScopeHtml, "intro") ??
        firstElementByClass(headerScopeHtml, "book-intro") ??
        firstElementByClass(headerScopeHtml, "s-desc");
    const introText = introEl ? cleanQimaoIntro(stripQimaoHtmlText(introEl.inner)) : "";

    const coverMatch = headerScopeHtml.match(/<img\b[^>]*class=["'][^"']*cover[^"']*["'][^>]*>/i);
    const coverUrl = coverMatch?.[0]
        ? (readAttrValue(coverMatch[0], "data-src") ?? readAttrValue(coverMatch[0], "src") ?? "")
        : "";

    // 提取可见章节入口列表（SSR 首章及目录预览链接 `/shuku/{workId}-{chapterId}/`）
    const chapters: NormalizedChapterTocItem[] = [];
    const seenChapIds = new Set<string>();
    const chapLinkRe = new RegExp(
        `<a\\b([^>]*)href=["'][^"']*\\/shuku\\/${workId}-(\\d+)\\/?["']([^>]*)>([\\s\\S]*?)<\\/a>`,
        "gi",
    );
    let clm: RegExpExecArray | null;
    while ((clm = chapLinkRe.exec(html)) !== null) {
        const chapId = clm[2] ?? "";
        if (!chapId || seenChapIds.has(chapId)) continue;
        const rawLabel = stripQimaoHtmlText(clm[4] ?? "");
        if (!rawLabel || /^(立即阅读|开始阅读|免费阅读)$/.test(rawLabel)) {
            continue;
        }
        seenChapIds.add(chapId);
        chapters.push({
            workUid,
            chapterId: chapId,
            volumeName: "",
            chapterIndex: chapters.length + 1,
            chapterTitle: rawLabel.replace(/^最近更新[：:\s]*/, "").trim(),
            isVip: false,
            isLocked: false,
            publishedAt: null,
            wordCountReported: null,
            chapterCommentCount: null,
        });
    }

    // 若只有“开始阅读”首章按钮而无显式章节名，仍登记首章入口 ID 供后续拉取正文
    if (chapters.length === 0) {
        const firstReadMatch = html.match(new RegExp(`\\/shuku\\/${workId}-(\\d+)\\/?`));
        if (firstReadMatch?.[1]) {
            chapters.push({
                workUid,
                chapterId: firstReadMatch[1],
                volumeName: "",
                chapterIndex: 1,
                chapterTitle: "第1章",
                isVip: false,
                isLocked: false,
                publishedAt: null,
                wordCountReported: null,
                chapterCommentCount: null,
            });
        }
    }

    const latestChap = chapters.length > 0 ? chapters[chapters.length - 1] : undefined;

    // 提取热门书评摘要
    const reviewBlocks: Array<{ rawId: string; chunk: string }> = [];
    const revItemRe =
        /<(?:li|div)\b[^>]*(?:data-comment-id\s*=\s*["']([^"']+)["']|class\s*=\s*["'][^"']*\b(?:comment-item|qm-comment-item|review-item|book-comment-item)\b[^"']*["'])[^>]*>/gi;
    const revStarts: Array<{ index: number; rawId: string }> = [];
    let rm: RegExpExecArray | null;
    while ((rm = revItemRe.exec(html)) !== null) {
        const attrId = rm[1] ?? readAttrValue(rm[0], "data-id") ?? "";
        revStarts.push({ index: rm.index, rawId: attrId });
    }
    for (let i = 0; i < revStarts.length; i++) {
        const cur = revStarts[i]!;
        const nextIdx = i + 1 < revStarts.length ? revStarts[i + 1]!.index : html.length;
        reviewBlocks.push({
            rawId: cur.rawId || `qm_rev_${i}`,
            chunk: html.slice(cur.index, nextIdx),
        });
    }

    const reviews: NormalizedRedactedComment[] = [];
    const seenHashes = new Set<string>();

    for (const { rawId, chunk } of reviewBlocks) {
        const contentEl =
            firstElementByClass(chunk, "comment-content") ??
            firstElementByClass(chunk, "comment-text") ??
            firstElementByClass(chunk, "review-content") ??
            firstElementByClass(chunk, "content");
        if (!contentEl) continue;

        const rawCommentText = stripQimaoHtmlText(contentEl.inner);
        if (!rawCommentText) continue;

        const flatMeta = stripQimaoHtmlText(chunk);
        const rating = parseQimaoReviewRating(chunk, flatMeta);
        const progress = extractQimaoReaderProgress(flatMeta);
        const dateMatch = flatMeta.match(/(20\d{2}-\d{2}-\d{2})/);
        const likeEl = firstElementByClass(chunk, "like-num") ?? firstElementByClass(chunk, "praise-num");
        const replyEl = firstElementByClass(chunk, "reply-num");
        const likeMatch = flatMeta.match(/(?:点赞|赞)\s*[(（]?\s*(\d+)/);
        const replyMatch = flatMeta.match(/回复\s*[(（]?\s*(\d+)/);

        const likeCount = likeEl
            ? (parseQimaoCount(stripQimaoHtmlText(likeEl.inner)) ?? 0)
            : likeMatch?.[1]
              ? Number.parseInt(likeMatch[1], 10)
              : 0;
        const replyCount = replyEl
            ? (parseQimaoCount(stripQimaoHtmlText(replyEl.inner)) ?? 0)
            : replyMatch?.[1]
              ? Number.parseInt(replyMatch[1], 10)
              : 0;

        const redacted = redactor.redact({
            platform: "qimao",
            rawCommentId: rawId,
            rawText: rawCommentText,
            rawCreatedAt: dateMatch?.[1] ?? null,
        });
        if (seenHashes.has(redacted.commentUidHash)) continue;
        seenHashes.add(redacted.commentUidHash);

        const extraMeta: ExtraMetricsRecord = {
            ...(progress.rawProgressText ? { readerProgressText: progress.rawProgressText } : {}),
        };

        reviews.push({
            commentUidHash: redacted.commentUidHash,
            workUid,
            targetKind: "book_review",
            chapterId: null,
            paraIndex: null,
            sampleBucket: likeCount > 0 ? "top_liked" : "recent",
            textRedacted: redacted.textRedacted,
            likeCount,
            replyCount,
            isAuthorReply: /作者回复/.test(flatMeta),
            rating,
            sentimentBucket: mapQimaoSentiment(rating),
            readerProgressChapters: progress.chapters,
            createdAtBucket: redacted.createdAtBucket,
            capturedAt: params.capturedAt,
            ...(Object.keys(extraMeta).length > 0 ? { extraMeta } : {}),
        });
    }

    const totalRevMatch = html.match(/(?:热门书评|书友评论|全部书评)\s*[(（]?\s*(\d+)\s*[)）条]?/);
    const totalReviewCount = totalRevMatch?.[1] ? Number.parseInt(totalRevMatch[1], 10) : (reviews.length || null);

    const detail: NormalizedWorkDetail | null = title
        ? {
              workUid,
              platform: "qimao",
              platformWorkId: workId,
              canonicalWorkId: workUid,
              title,
              authorRaw,
              authorNorm: normalizeQimaoAuthor(authorRaw),
              genderChannel,
              mainCategory,
              subCategory,
              tags: allTags,
              stylelabDomain: null,
              serialStatus,
              pricingMode: "free",
              isNonfictionFlag: detectNonfictionText(title, introText, authorRaw),
              wordCount,
              chapterCount: chapters.length > 0 ? chapters.length : null,
              latestChapterTitle: latestChap?.chapterTitle ?? null,
              latestPublishedAt: null,
              introText,
              sourceUrl: `${QIMAO_SHUKU_BASE_URL}/${workId}/`,
              coverUrl,
              readCount: null,
              popularityHeat,
              favorites: null,
              monthlyTickets: null,
              totalRecommend: null,
              nutritionCount: null,
              platformScorePts: null,
              ratingScore,
              ratingCount,
              extraMetrics: {
                  review_sample_count: reviews.length,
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
            platform: "qimao",
            platformWorkId: workId,
            capturedAt: params.capturedAt,
            chapters,
        },
        reviews,
        totalReviewCount,
    };
}

/**
 * 构建七猫 Web 免费章节正文 payload（保留原始引号与段落边界）。
 */
export function buildQimaoChapterPayload(params: {
    readonly workId: string;
    readonly chapterId: string;
    readonly chapterIndex: number;
    readonly volumeName: string;
    readonly chapterTitle: string;
    readonly rawParagraphs: readonly string[];
    readonly wordCountReported: number | null;
    readonly publishedAt: number | null;
    readonly acquisitionMode: AcquisitionMode;
    readonly capturedAt: number;
}): FetchedChapterPayload {
    const workUid = `qimao:${params.workId}`;
    const paragraphs: NormalizedChapterParagraph[] = [];
    let offset = 0;

    for (let idx = 0; idx < params.rawParagraphs.length; idx++) {
        const text = params.rawParagraphs[idx]!;
        if (idx > 0) offset += 1;
        const paraSha256 = createHash("sha256").update(text, "utf8").digest("hex");
        const charStart = offset;
        const charEnd = offset + text.length;
        offset = charEnd;

        paragraphs.push({
            workUid,
            chapterId: params.chapterId,
            paraIndex: idx,
            paraId: `p_${idx}_${paraSha256.slice(0, 8)}`,
            charStart,
            charEnd,
            paraCharLen: text.length,
            isDialogue: /“[^”]+”|「[^」]+」|『[^』]+』|"[^"\n]+"/.test(text),
            text,
            paraSha256,
        });
    }

    const bodyText = params.rawParagraphs.join("\n");
    const contentSha256 = createHash("sha256").update(bodyText, "utf8").digest("hex");
    const isAuthorNoteOnly =
        bodyText.length < 300 && /(?:请假|假条|感言|通知|推迟|停更|完结感言|上架)/.test(params.chapterTitle);

    return {
        workUid,
        platform: "qimao",
        platformWorkId: params.workId,
        chapterId: params.chapterId,
        volumeName: params.volumeName,
        chapterIndex: params.chapterIndex,
        chapterTitle: params.chapterTitle || `第${params.chapterIndex}章`,
        isVip: false,
        isLocked: false,
        publishedAt: params.publishedAt,
        wordCountReported: params.wordCountReported,
        bodyText,
        authorPsText: null,
        isAuthorNoteOnly,
        charCount: bodyText.length,
        paragraphCount: paragraphs.length,
        chapterCommentCount: null,
        contentSha256,
        paragraphs,
        acquisitionMode: params.acquisitionMode,
        capturedAt: params.capturedAt,
    };
}
