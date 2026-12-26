/**
 * 七猫中文网（`qimao`）SSR 排行榜、≤30万字书库、书籍详情、热门书评与免费章正文解析器
 * （docs/specs/radar/data-layer.md 输出 13；docs/specs/radar/content-comments-and-corpus.md 输出 4–6）。
 */

import {materializeDerivedMetrics} from "../../contracts";
import type {
    ChapterTocItem,
    FetchedChapterPayload,
    GenderChannel,
    NormalizedRankEntry,
    NormalizedWork,
    RadarBoardDescriptor,
    RawCommentInput,
    RedactedComment,
    SerialStatus,
} from "../../contracts";
import {detectNonfictionWork} from "../../analytics/nonfiction";
import {buildFetchedChapterPayload} from "../../corpus/paragraphs";
import {redactAndSampleComments} from "../../corpus/redaction";
import {normalizeAuthorName} from "../../manual/parser";
import {QIMAO_KNOWN_MAIN_CATEGORIES, QIMAO_METRICS, QIMAO_SHUKU_BASE_URL} from "./descriptors";

const DEFAULT_LOCAL_SALT = Buffer.from("nb-radar-qimao-local-default-salt", "utf8");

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
    return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/gu, (whole, name: string) => {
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

export function stripQimaoHtmlText(html: string): string {
    let stripped = html;
    let prev: string | null = null;
    while (stripped !== prev) {
        prev = stripped;
        stripped = stripped.replace(/<!--[\s\S]*?(?:-->|$)/gu, "").replace(/<[^>]*>/gu, " ");
    }
    return decodeQimaoHtmlEntities(stripped.replace(/[<>]/gu, "")).replace(/\s+/gu, " ").trim();
}

function readAttrValue(attrs: string, attrName: string): string | null {
    const re = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "iu");
    const m = attrs.match(re);
    if (!m) return null;
    const val = m[1] ?? m[2] ?? m[3] ?? "";
    return decodeQimaoHtmlEntities(val);
}

function findElementsByClasses(
    html: string,
    requiredClasses: readonly string[],
    limit = Number.POSITIVE_INFINITY,
): Array<{readonly attrs: string; readonly inner: string}> {
    const found: Array<{readonly attrs: string; readonly inner: string}> = [];
    const openRe = /<([a-zA-Z][\w-]*)\b([^>]*)>/gu;
    let m: RegExpExecArray | null;
    while ((m = openRe.exec(html)) !== null && found.length < limit) {
        const tag = (m[1] ?? "").toLowerCase();
        const attrs = m[2] ?? "";
        const cls = readAttrValue(attrs, "class");
        if (!cls) continue;
        const tokens = cls.split(/\s+/u);
        if (!requiredClasses.every((reqCls) => tokens.includes(reqCls))) continue;

        const closeRe = new RegExp(`<\\/${tag}\\s*>`, "giu");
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
): {readonly attrs: string; readonly inner: string} | null {
    return findElementsByClasses(html, [className], 1)[0] ?? null;
}

export function parseQimaoCount(raw: string | number | null | undefined): number | null {
    if (typeof raw === "number") {
        return Number.isFinite(raw) ? Math.round(raw) : null;
    }
    if (typeof raw !== "string") return null;
    const cleaned = raw
        .replace(/,/gu, "")
        .replace(/[\uE000-\uF8FF]/gu, "")
        .replace(/(?:热度|字数|字|人气|分|次|人)$/gu, "")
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
    const numMatch = cleaned.match(/^(\d+(?:\.\d+)?)/u);
    if (numMatch?.[1]) {
        const v = Number.parseFloat(numMatch[1]);
        return Number.isFinite(v) ? Math.round(v) : null;
    }
    return null;
}

export function mapQimaoSerialStatus(raw: string): SerialStatus {
    if (/完结/u.test(raw)) return "completed";
    if (/连载/u.test(raw)) return "ongoing";
    if (/断更|停更|暂停/u.test(raw)) return "hiatus";
    return "unknown";
}

function inferQimaoChannelGender(channelId: string, fallback: GenderChannel): GenderChannel {
    if (channelId === "1") return "male";
    if (channelId === "2") return "female";
    return fallback;
}

/** 七猫出版频道硬过滤判据（`channelId === "3"` 为出版图书）。 */
export function isQimaoPublishedChannel(channelId: string): boolean {
    return channelId.trim() === "3";
}

function cleanQimaoIntro(raw: string): string {
    return raw
        .replace(/\s*(?:飙升|上升|下降)\s*\d+\s*名\s*$/gu, "")
        .replace(/\s*(?:上一页|下一页)\s*$/gu, "")
        .replace(/\s+/gu, " ")
        .trim()
        .slice(0, 2000);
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

export function parseQimaoLibraryPageHtml(html: string, requestedPage = 1): ParsedQimaoLibraryPage {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/iu);
    const pageTitle = titleMatch?.[1] ? stripQimaoHtmlText(titleMatch[1]) : "";

    const sortTabs = findElementsByClasses(html, ["tab-inner", "active"])
        .map((el) => stripQimaoHtmlText(el.inner))
        .filter((label) => LIBRARY_SORT_OPTIONS.has(label));
    const activeSort = sortTabs.length === 1 ? sortTabs[0]! : "";

    const pagerButtons = findElementsByClasses(html, ["page-btn", "num"])
        .map((el) => {
            const label = stripQimaoHtmlText(el.inner);
            const pageNum = /^\d+$/u.test(label) ? Number.parseInt(label, 10) : null;
            const cls = readAttrValue(el.attrs, "class") ?? "";
            return {
                pageNum,
                active: cls.split(/\s+/u).includes("active"),
            };
        })
        .filter((p): p is {pageNum: number; active: boolean} => p.pageNum !== null);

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
        filterProblems.push(`Requested page ${String(requestedPage)}, but active pager remained on page ${String(activePage)}`);
    }

    const itemStarts: number[] = [];
    const liRe = /<li\b([^>]*)>/giu;
    let lm: RegExpExecArray | null;
    while ((lm = liRe.exec(html)) !== null) {
        const cls = readAttrValue(lm[1] ?? "", "class") ?? "";
        if (cls.split(/\s+/u).includes("qm-cover-text-item")) {
            itemStarts.push(lm.index);
        }
    }

    const rawItems: RawQimaoLibraryBookItem[] = [];
    for (let i = 0; i < itemStarts.length; i += 1) {
        const start = itemStarts[i]!;
        const nextStart = i + 1 < itemStarts.length ? itemStarts[i + 1]! : html.length;
        const closeLi = html.indexOf("</li>", start);
        const chunk = html.slice(start, closeLi > start && closeLi < nextStart ? closeLi : nextStart);

        const titleEl = firstElementByClass(chunk, "s-tit");
        const anchorMatch = titleEl?.inner.match(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/iu);
        const href = anchorMatch?.[1] ? (readAttrValue(anchorMatch[1], "href") ?? "") : "";
        const bookId = href.match(/\/shuku\/(\d+)\/?(?:[?#]|$)/u)?.[1] ?? "";
        const title = anchorMatch?.[2] ? stripQimaoHtmlText(anchorMatch[2]) : "";

        const categoryEl = firstElementByClass(chunk, "s-category");
        const categoryHref = categoryEl ? (readAttrValue(categoryEl.attrs, "href") ?? "") : "";
        const catMatch = categoryHref.match(/\/shuku\/([a-z0-9]+)-(\d+)-(\d+)-/iu);
        const channelId = catMatch?.[1] ?? "";
        const mainCategoryId = catMatch?.[2] ?? "";
        const subCategory = categoryEl ? stripQimaoHtmlText(categoryEl.inner) : "";

        const fieldText = (cls: string): string => {
            const el = firstElementByClass(chunk, cls);
            return el ? stripQimaoHtmlText(el.inner) : "";
        };

        const author = fieldText("s-author").replace(/^作者[：:]?\s*/u, "").trim();
        if (!bookId || !title || !author) continue;

        const coverImgMatch = chunk.match(/<img\b([^>]*)>/iu);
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

export function parseQimaoCategoryTitleHtml(html: string): string {
    const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/iu);
    const title = m?.[1] ? stripQimaoHtmlText(m[1]) : "";
    const catMatch = title.match(/^([^\s\-—|]+?)小说[-—_]/u);
    return catMatch?.[1] ?? "";
}

export function buildQimaoLibraryEntries(
    items: readonly RawQimaoLibraryBookItem[],
    board: RadarBoardDescriptor,
    mainCategoryNames: ReadonlyMap<string, string>,
    observedAtIso: string,
): readonly NormalizedRankEntry[] {
    return items.map((item, idx): NormalizedRankEntry => {
        const rankPos = idx + 1;
        const workUid = `qimao:${item.bookId}`;
        const resolvedMain =
            mainCategoryNames.get(item.mainCategoryId) ||
            QIMAO_KNOWN_MAIN_CATEGORIES[item.mainCategoryId] ||
            item.subCategory ||
            "未分类";
        const genderChannel = inferQimaoChannelGender(item.channelId, board.genderChannel);
        const sourceUrl = `${QIMAO_SHUKU_BASE_URL}/${item.bookId}/`;
        const extraMetrics = materializeDerivedMetrics(
            QIMAO_METRICS,
            {
                popularity_heat: null,
                rating_score: null,
            },
            item.wordCount,
        );

        const work: NormalizedWork = {
            workUid,
            platform: "qimao",
            platformWorkId: item.bookId,
            canonicalWorkId: workUid,
            title: item.title,
            authorRaw: item.author,
            authorNorm: normalizeAuthorName(item.author),
            genderChannel,
            mainCategory: resolvedMain,
            subCategory: item.subCategory,
            tags: item.subCategory ? [item.subCategory] : [],
            stylelabDomain: null,
            serialStatus: mapQimaoSerialStatus(item.statusText),
            wordCount: item.wordCount,
            chapterCount: null,
            introText: item.introText,
            coverUrl: item.coverUrl || null,
            sourceUrl,
            latestChapterTitle: item.latestUpdateText || null,
            latestUpdatedAt: null,
            isNonfictionFlag: detectNonfictionWork({
                title: item.title,
                authorRaw: item.author,
                mainCategory: resolvedMain,
                introText: item.introText,
            }).isNonfiction,
            primaryMetricKey: null,
            primaryMetricValue: null,
            extraMetrics,
        };

        return {
            work,
            boardId: board.boardId,
            subGenreKey: "__all__",
            rankPos,
            primaryMetricKey: null,
            primaryMetricValue: null,
            metricRawText: null,
            extraMetrics,
            observedAt: observedAtIso,
            coveredDepth: items.length,
        };
    });
}

export interface ParsedQimaoRankResult {
    readonly isChallengeOrGate: boolean;
    readonly pageTitle: string;
    readonly entries: readonly NormalizedRankEntry[];
    readonly missingHeatCount: number;
    readonly warnings: readonly string[];
}

export function parseQimaoRankHtml(
    html: string,
    board: RadarBoardDescriptor,
    observedAtIso: string,
): ParsedQimaoRankResult {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/iu);
    const pageTitle = titleMatch?.[1] ? stripQimaoHtmlText(titleMatch[1]) : "";

    if (/安全验证|滑动验证|人机验证|访问验证/u.test(pageTitle) && !/\/shuku\/\d+/u.test(html)) {
        return {
            isChallengeOrGate: true,
            pageTitle,
            entries: [],
            missingHeatCount: 0,
            warnings: ["Qimao rank page hit security verification challenge"],
        };
    }

    const liRe = /<li\b([^>]*)>([\s\S]*?)<\/li>/giu;
    const entries: NormalizedRankEntry[] = [];
    const seenIds = new Set<string>();
    let missingHeatCount = 0;

    let lm: RegExpExecArray | null;
    while ((lm = liRe.exec(html)) !== null) {
        const chunk = lm[2] ?? "";
        const anchorMatches = [...chunk.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/giu)];
        let bookId = "";
        let title = "";
        let latestChapterTitle: string | null = null;

        for (const am of anchorMatches) {
            const href = readAttrValue(am[1] ?? "", "href") ?? "";
            const chapLinkMatch = href.match(/\/shuku\/(\d+)-(\d+)\/?/u);
            if (chapLinkMatch?.[1]) {
                if (!bookId) bookId = chapLinkMatch[1];
                const chapTxt = stripQimaoHtmlText(am[2] ?? "").replace(/^最近更新\s*/u, "").trim();
                if (chapTxt) latestChapterTitle = chapTxt;
                continue;
            }
            const bookMatch = href.match(/\/shuku\/(\d+)\/?(?:[?#]|$)/u);
            if (!bookMatch?.[1]) continue;
            const id = bookMatch[1];
            const txt = stripQimaoHtmlText(am[2] ?? "");
            if (!bookId) bookId = id;
            if (txt && !/^\d+$/u.test(txt) && !/^(?:立即阅读|加入书架|最近更新)/u.test(txt)) {
                if (txt.length > title.length) title = txt;
            }
        }

        if (!bookId || !title || seenIds.has(bookId)) continue;

        const authorEl =
            firstElementByClass(chunk, "s-author") ??
            firstElementByClass(chunk, "author") ??
            (() => {
                const am = chunk.match(/<a\b[^>]*href=["'][^"']*author[^"']*["'][^>]*>([\s\S]*?)<\/a>/iu);
                return am?.[1] ? {attrs: "", inner: am[1]} : null;
            })();

        const plainChunkText = stripQimaoHtmlText(chunk);
        let author = authorEl ? stripQimaoHtmlText(authorEl.inner).replace(/^作者[：:]?\s*/u, "").trim() : "";
        if (!author) {
            const authorInline = plainChunkText.match(/作者[：:]\s*([^\s·|]+)/u);
            author = authorInline?.[1] ?? "";
        }

        const catAnchors = [...chunk.matchAll(/<a\b[^>]*href=["'][^"']*\/shuku\/[a-z0-9]+-\d+-[^"']*["'][^>]*>([\s\S]*?)<\/a>/giu)]
            .map((x) => stripQimaoHtmlText(x[1] ?? ""))
            .filter(Boolean);
        const tagSpans = [
            ...findElementsByClasses(chunk, ["s-category"]).map((e) => stripQimaoHtmlText(e.inner)),
            ...findElementsByClasses(chunk, ["tag"]).map((e) => stripQimaoHtmlText(e.inner)),
        ].filter(Boolean);

        const categoryTokens = catAnchors.length > 0 ? catAnchors : tagSpans;
        const mainCategory = categoryTokens[0] ?? "";
        const subCategory = categoryTokens[1] ?? "";

        const statusMatch = plainChunkText.match(/(连载中|已完结)/u);
        const wordsMatch = plainChunkText.match(/([\d.]+\s*万?字)/u);
        const heatMatch = plainChunkText.match(/([\d.]+(?:\s*万)?)\s*热度/u);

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
                latestChapterTitle = stripQimaoHtmlText(updEl.inner).replace(/^最近更新[：:\s]*/u, "") || null;
            }
        }

        const imgMatch = chunk.match(/<img\b([^>]*)>/iu);
        const coverUrl = imgMatch?.[1]
            ? (readAttrValue(imgMatch[1], "data-src") ?? readAttrValue(imgMatch[1], "src") ?? "")
            : "";

        const wordCount = wordsMatch?.[1] ? parseQimaoCount(wordsMatch[1]) : null;
        const heatScore = heatMatch?.[1] ? parseQimaoCount(heatMatch[1]) : null;
        if (heatScore === null) {
            missingHeatCount += 1;
        }

        const extraMetrics = materializeDerivedMetrics(
            QIMAO_METRICS,
            {
                popularity_heat: heatScore,
                rating_score: null,
            },
            wordCount,
        );

        const workUid = `qimao:${bookId}`;
        const work: NormalizedWork = {
            workUid,
            platform: "qimao",
            platformWorkId: bookId,
            canonicalWorkId: workUid,
            title,
            authorRaw: author,
            authorNorm: normalizeAuthorName(author),
            genderChannel: board.genderChannel,
            mainCategory: mainCategory || "未分类",
            subCategory,
            tags: [mainCategory, subCategory].filter(Boolean),
            stylelabDomain: null,
            serialStatus: statusMatch?.[1] ? mapQimaoSerialStatus(statusMatch[1]) : "unknown",
            wordCount,
            chapterCount: null,
            introText,
            coverUrl: coverUrl || null,
            sourceUrl: `${QIMAO_SHUKU_BASE_URL}/${bookId}/`,
            latestChapterTitle,
            latestUpdatedAt: null,
            isNonfictionFlag: detectNonfictionWork({
                title,
                authorRaw: author,
                mainCategory,
                introText,
            }).isNonfiction,
            primaryMetricKey: board.primaryMetricKey,
            primaryMetricValue: heatScore,
            extraMetrics,
        };

        entries.push({
            work,
            boardId: board.boardId,
            subGenreKey: "__all__",
            rankPos,
            primaryMetricKey: board.primaryMetricKey,
            primaryMetricValue: heatScore,
            metricRawText: heatMatch?.[1]?.trim() ?? null,
            extraMetrics,
            observedAt: observedAtIso,
        });
    }

    const warnings: string[] = [];
    if (entries.length > 0 && missingHeatCount > 0) {
        warnings.push(
            `Qimao SSR omitted dynamic heat values on ${String(missingHeatCount)}/${String(entries.length)} entries (partial rank slice; attach CDP to hydrate exact heat)`,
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
 * 提取七猫书评中的阅读进度（radar.corpus 输出 5）：
 * 仅在平台明示“已读至第 N 章 / 读了 N 章”时填入整数，阅读分钟/小时数绝不折算为章节数。
 */
export function extractQimaoReaderProgress(text: string): {
    readonly chapters: number | null;
    readonly rawProgressText: string | null;
} {
    const chapMatch = text.match(/(?:已读至|阅读至|读至|看到|读了)\s*第?\s*(\d+)\s*章(?:后点评)?/u);
    if (chapMatch?.[1]) {
        return {
            chapters: Number.parseInt(chapMatch[1], 10),
            rawProgressText: chapMatch[0].trim(),
        };
    }
    const timeOrFinishMatch = text.match(/(?:已读完|读完点评|阅读(?:不足|超过)?\s*\d+\s*(?:分钟|小时)(?:后点评)?)/u);
    if (timeOrFinishMatch?.[0]) {
        return {
            chapters: null,
            rawProgressText: timeOrFinishMatch[0].trim(),
        };
    }
    return {chapters: null, rawProgressText: null};
}

function parseQimaoReviewRating(
    blockHtml: string,
    flatText: string,
): {readonly ratingRaw: number; readonly ratingScale: 5 | 10} | null {
    const attrStar = blockHtml.match(/data-star\s*=\s*["']([\d.]+)["']/iu);
    if (attrStar?.[1]) {
        const val = Number.parseFloat(attrStar[1]);
        if (Number.isFinite(val) && val > 0 && val <= 5) {
            return {ratingRaw: val, ratingScale: 5};
        }
    }
    const attrScore = blockHtml.match(/data-(?:score|rating)\s*=\s*["']([\d.]+)["']/iu);
    if (attrScore?.[1]) {
        const val = Number.parseFloat(attrScore[1]);
        if (Number.isFinite(val) && val > 0 && val <= 10) {
            return {ratingRaw: val, ratingScale: 10};
        }
    }
    const textScore = flatText.match(/(?:评分[：:]?\s*)?(\d+(?:\.\d+)?)\s*分/u);
    if (textScore?.[1]) {
        const val = Number.parseFloat(textScore[1]);
        if (Number.isFinite(val) && val > 0 && val <= 10) {
            return {ratingRaw: val, ratingScale: 10};
        }
    }
    const textStar = flatText.match(/([1-5])\s*星/u);
    if (textStar?.[1]) {
        return {ratingRaw: Number.parseInt(textStar[1], 10), ratingScale: 5};
    }
    const unicodeStars = (flatText.match(/★/gu) ?? []).length;
    if (unicodeStars >= 1 && unicodeStars <= 5) {
        return {ratingRaw: unicodeStars, ratingScale: 5};
    }
    const activeStarCount = (
        blockHtml.match(/class\s*=\s*["'][^"']*\b(?:star-on|icon-star-on|star-active|active-star)\b/giu) ?? []
    ).length;
    if (activeStarCount >= 1 && activeStarCount <= 5) {
        return {ratingRaw: activeStarCount, ratingScale: 5};
    }
    const widthPct = blockHtml.match(/class=["'][^"']*star[^"']*["'][^>]*style=["'][^"']*width\s*:\s*(\d+(?:\.\d+)?)%/iu);
    if (widthPct?.[1]) {
        const pct = Number.parseFloat(widthPct[1]);
        if (Number.isFinite(pct) && pct > 0 && pct <= 100) {
            return {ratingRaw: Number(((pct / 100) * 5).toFixed(1)), ratingScale: 5};
        }
    }
    return null;
}

export interface ParsedQimaoDetailAndReviews {
    readonly detail: NormalizedWork | null;
    readonly toc: readonly ChapterTocItem[];
    readonly rawReviews: readonly RawCommentInput[];
    readonly redactedReviews: readonly RedactedComment[];
    readonly totalReviewCount: number | null;
}

export function parseQimaoBookDetailHtml(
    html: string,
    workId: string,
    options?: {
        readonly salt?: Buffer;
        readonly saltGeneration?: number;
    },
): ParsedQimaoDetailAndReviews {
    const workUid = `qimao:${workId}`;

    const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/iu);
    const titleFromH1 = h1Match?.[1] ? stripQimaoHtmlText(h1Match[1]) : "";
    const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/iu);
    const titleFromHead = titleTagMatch?.[1]
        ? stripQimaoHtmlText(titleTagMatch[1]).replace(/免费阅读[\s\S]*$/u, "").trim()
        : "";
    const title = titleFromH1 || titleFromHead;

    const authorEl =
        firstElementByClass(html, "author-name") ??
        firstElementByClass(html, "sub-title") ??
        firstElementByClass(html, "s-author");
    let authorRaw = authorEl
        ? stripQimaoHtmlText(authorEl.inner).replace(/^作者[：:]?\s*/u, "").replace(/\s*著$/u, "").trim()
        : "";
    if (!authorRaw && titleTagMatch?.[1]) {
        const am = stripQimaoHtmlText(titleTagMatch[1]).match(/作者[-—:：]\s*([^-—_]+?)作品/u);
        authorRaw = am?.[1]?.trim() ?? "";
    }

    const commentSectionIdx = html.search(/class\s*=\s*["'][^"']*(?:book-comment|qm-comment|comment-list|review-list)/iu);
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
        const sm = headerScopeText.match(/(\d\.\d)\s*分/u);
        if (sm?.[1]) {
            const v = Number.parseFloat(sm[1]);
            if (Number.isFinite(v) && v > 0 && v <= 10) ratingScore = v;
        }
    }

    const wordsMatch = headerScopeText.match(/([\d.]+\s*万?)\s*字/u);
    const wordCount = wordsMatch?.[1] ? parseQimaoCount(wordsMatch[1]) : null;

    const heatMatch = headerScopeText.match(/([\d.]+(?:\s*万)?)\s*(?:热度|人气)/u);
    const popularityHeat = heatMatch?.[1] ? parseQimaoCount(heatMatch[1]) : null;

    const statusMatch = headerScopeText.match(/(连载中|已完结)/u);
    const serialStatus = statusMatch?.[1] ? mapQimaoSerialStatus(statusMatch[1]) : "unknown";

    const tagEls = findElementsByClasses(headerScopeHtml, ["tag"]).map((e) => stripQimaoHtmlText(e.inner));
    const catLinks = [
        ...headerScopeHtml.matchAll(/<a\b[^>]*href=["'][^"']*\/shuku\/([123])-(\d+)-[^"']*["'][^>]*>([\s\S]*?)<\/a>/giu),
    ];
    let genderChannel: GenderChannel = "mixed";
    const categories: string[] = [];
    for (const cm of catLinks) {
        if (cm[1]) genderChannel = inferQimaoChannelGender(cm[1], genderChannel);
        const catName = stripQimaoHtmlText(cm[3] ?? "");
        if (catName && !categories.includes(catName)) categories.push(catName);
    }
    const allTags = [...new Set([...categories, ...tagEls].filter((t) => t && !/^(?:连载中|已完结|签约|VIP)$/iu.test(t)))];
    const mainCategory = categories[0] ?? allTags[0] ?? "未分类";
    const subCategory = categories[1] ?? allTags[1] ?? "";

    const introEl =
        firstElementByClass(headerScopeHtml, "intro") ??
        firstElementByClass(headerScopeHtml, "book-intro") ??
        firstElementByClass(headerScopeHtml, "s-desc");
    const introText = introEl ? cleanQimaoIntro(stripQimaoHtmlText(introEl.inner)) : "";

    const coverMatch = headerScopeHtml.match(/<img\b[^>]*class=["'][^"']*cover[^"']*["'][^>]*>/iu);
    const coverUrl = coverMatch?.[0]
        ? (readAttrValue(coverMatch[0], "data-src") ?? readAttrValue(coverMatch[0], "src") ?? null)
        : null;

    const chapters: ChapterTocItem[] = [];
    const seenChapIds = new Set<string>();
    const chapLinkRe = new RegExp(
        `<a\\b([^>]*)href=["'][^"']*\\/shuku\\/${workId}-(\\d+)\\/?["']([^>]*)>([\\s\\S]*?)<\\/a>`,
        "giu",
    );
    let clm: RegExpExecArray | null;
    while ((clm = chapLinkRe.exec(html)) !== null) {
        const chapId = clm[2] ?? "";
        if (!chapId || seenChapIds.has(chapId)) continue;
        const rawLabel = stripQimaoHtmlText(clm[4] ?? "");
        if (!rawLabel || /^(?:立即阅读|开始阅读|免费阅读)$/u.test(rawLabel)) continue;
        seenChapIds.add(chapId);
        chapters.push({
            chapterId: chapId,
            chapterIndex: chapters.length + 1,
            volumeName: null,
            chapterTitle: rawLabel.replace(/^最近更新[：:\s]*/u, "").trim(),
            isVip: false,
            publishedAt: null,
            wordCount: null,
            sourceUrl: `${QIMAO_SHUKU_BASE_URL}/${workId}-${chapId}/`,
        });
    }

    if (chapters.length === 0) {
        const firstReadMatch = html.match(new RegExp(`\\/shuku\\/${workId}-(\\d+)\\/?`, "u"));
        if (firstReadMatch?.[1]) {
            chapters.push({
                chapterId: firstReadMatch[1],
                chapterIndex: 1,
                volumeName: null,
                chapterTitle: "第1章",
                isVip: false,
                publishedAt: null,
                wordCount: null,
                sourceUrl: `${QIMAO_SHUKU_BASE_URL}/${workId}-${firstReadMatch[1]}/`,
            });
        }
    }

    const latestChap = chapters.length > 0 ? chapters[chapters.length - 1] : undefined;

    const reviewBlocks: Array<{rawId: string; chunk: string}> = [];
    const revItemRe =
        /<(?:li|div)\b[^>]*(?:data-comment-id\s*=\s*["']([^"']+)["']|class\s*=\s*["'][^"']*\b(?:comment-item|qm-comment-item|review-item|book-comment-item)\b[^"']*["'])[^>]*>/giu;
    const revStarts: Array<{index: number; rawId: string}> = [];
    let rm: RegExpExecArray | null;
    while ((rm = revItemRe.exec(html)) !== null) {
        const attrId = rm[1] ?? readAttrValue(rm[0], "data-id") ?? "";
        revStarts.push({index: rm.index, rawId: attrId});
    }
    for (let i = 0; i < revStarts.length; i += 1) {
        const cur = revStarts[i]!;
        const nextIdx = i + 1 < revStarts.length ? revStarts[i + 1]!.index : html.length;
        reviewBlocks.push({
            rawId: cur.rawId || `qm_rev_${String(i)}`,
            chunk: html.slice(cur.index, nextIdx),
        });
    }

    const rawReviews: RawCommentInput[] = [];
    for (const {rawId, chunk} of reviewBlocks) {
        const contentEl =
            firstElementByClass(chunk, "comment-content") ??
            firstElementByClass(chunk, "comment-text") ??
            firstElementByClass(chunk, "review-content") ??
            firstElementByClass(chunk, "content");
        if (!contentEl) continue;
        const rawCommentText = stripQimaoHtmlText(contentEl.inner);
        if (!rawCommentText) continue;

        const flatMeta = stripQimaoHtmlText(chunk);
        const parsedRating = parseQimaoReviewRating(chunk, flatMeta);
        const progress = extractQimaoReaderProgress(flatMeta);
        const dateMatch = flatMeta.match(/(20\d{2}-\d{2}-\d{2})/u);
        const likeEl = firstElementByClass(chunk, "like-num") ?? firstElementByClass(chunk, "praise-num");
        const replyEl = firstElementByClass(chunk, "reply-num");
        const likeMatch = flatMeta.match(/(?:点赞|赞)\s*[(（]?\s*(\d+)/u);
        const replyMatch = flatMeta.match(/回复\s*[(（]?\s*(\d+)/u);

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

        rawReviews.push({
            rawCommentId: rawId,
            level: "book_review",
            text: rawCommentText,
            likeCount,
            replyCount,
            isAuthorReply: /作者回复/u.test(flatMeta),
            ratingRaw: parsedRating?.ratingRaw ?? null,
            ratingScale: parsedRating?.ratingScale ?? null,
            platformSentimentTag: null,
            sentimentSource: null,
            readerProgressChapters: progress.chapters,
            createdAt: dateMatch?.[1] ?? null,
            sourceScope: "platform_featured",
        });
    }

    const redactedReviews = redactAndSampleComments(rawReviews, {
        salt: options?.salt ?? DEFAULT_LOCAL_SALT,
        saltGeneration: options?.saltGeneration ?? 1,
        platform: "qimao",
        workUid,
        defaultLevel: "book_review",
        topLikedLimit: 20,
        controversialLimit: 3,
    });

    const totalRevMatch = html.match(/(?:热门书评|书友评论|全部书评)\s*[(（]?\s*(\d+)\s*[)）条]?/u);
    const totalReviewCount = totalRevMatch?.[1] ? Number.parseInt(totalRevMatch[1], 10) : (rawReviews.length || null);

    const extraMetrics = materializeDerivedMetrics(
        QIMAO_METRICS,
        {
            popularity_heat: popularityHeat,
            rating_score: ratingScore,
        },
        wordCount,
    );

    const detail: NormalizedWork | null = title
        ? {
              workUid,
              platform: "qimao",
              platformWorkId: workId,
              canonicalWorkId: workUid,
              title,
              authorRaw,
              authorNorm: normalizeAuthorName(authorRaw),
              genderChannel,
              mainCategory,
              subCategory,
              tags: allTags,
              stylelabDomain: null,
              serialStatus,
              wordCount,
              chapterCount: chapters.length > 0 ? chapters.length : null,
              introText,
              coverUrl,
              sourceUrl: `${QIMAO_SHUKU_BASE_URL}/${workId}/`,
              latestChapterTitle: latestChap?.chapterTitle ?? null,
              latestUpdatedAt: null,
              isNonfictionFlag: detectNonfictionWork({
                  title,
                  authorRaw,
                  mainCategory,
                  introText,
              }).isNonfiction,
              primaryMetricKey: "popularity_heat",
              primaryMetricValue: popularityHeat,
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

export function buildQimaoChapterPayload(params: {
    readonly workId: string;
    readonly chapterId: string;
    readonly chapterIndex: number;
    readonly volumeName?: string | null;
    readonly chapterTitle: string;
    readonly rawParagraphs: readonly string[];
    readonly publishedAtIso: string | null;
    readonly capturedAtIso: string;
}): FetchedChapterPayload {
    return buildFetchedChapterPayload({
        workUid: `qimao:${params.workId}`,
        chapterId: params.chapterId,
        chapterIndex: params.chapterIndex,
        volumeName: params.volumeName ?? null,
        chapterTitle: params.chapterTitle || `第${String(params.chapterIndex)}章`,
        isVip: false,
        accessTier: "public_free",
        publishedAt: params.publishedAtIso,
        bodyText: params.rawParagraphs.join("\n"),
        authorPsText: null,
        authorNoteSeparation: "none",
        capturedAt: params.capturedAtIso,
    });
}
