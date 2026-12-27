/**
 * 晋江文学城（`jjwxc`）GB18030 解码、18 分频榜单解析、`app-cdn` / `onebook.php` 双路详情目录解析、
 * `#noveltext` 与 `.readsmall` 作话物理分离、锁章/VIP 前置拦截及零 PII 评论提取
 * （docs/specs/radar/data-layer.md 输出 13；docs/specs/radar/content-comments-and-corpus.md 输入 2、输出 1–6）。
 */

import {createHash} from "node:crypto";
import {TextDecoder as NodeTextDecoder} from "node:util";

import {materializeDerivedMetrics} from "../../contracts";
import type {
    AccessTier,
    ChapterTocItem,
    CommentLevel,
    ExtraMetricsMap,
    FetchedChapterPayload,
    NormalizedRankEntry,
    NormalizedWork,
    RadarBoardDescriptor,
    RawCommentInput,
    RedactedComment,
    SentimentBucket,
    SerialStatus,
} from "../../contracts";
import {detectNonfictionWork} from "../../analytics/nonfiction";
import {buildFetchedChapterPayload} from "../../corpus/paragraphs";
import {redactAndSampleComments} from "../../corpus/redaction";
import {isRadarError} from "../../errors";
import {normalizeAuthorName} from "../../manual/parser";
import {
    inferJjwxcGenderChannel,
    JJWXC_METRICS,
    JJWXC_ONEBOOK_BASE_URL,
    JJWXC_STANDARD_CHANNELS,
} from "./descriptors";

const DEFAULT_LOCAL_SALT = Buffer.from("nb-radar-jjwxc-local-default-salt", "utf8");
const GB18030_DECODER = new NodeTextDecoder("gb18030", {fatal: false});

const HTML_ENTITY_MAP: Readonly<Record<string, string>> = {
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
    ndash: "–",
    middot: "·",
};

/** 使用 GB18030 无损解码晋江传统网页字节流（完整覆盖双字节 GBK 与四字节生僻字扩展区）。 */
export function decodeJjwxcGb18030(input: Uint8Array | ArrayBuffer): string {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    return GB18030_DECODER.decode(bytes);
}

export function decodeHtmlEntities(raw: string): string {
    return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/gu, (whole, entity: string) => {
        if (entity.startsWith("#x") || entity.startsWith("#X")) {
            const code = Number.parseInt(entity.slice(2), 16);
            return Number.isInteger(code) && code > 0 && code <= 0x10ffff
                ? String.fromCodePoint(code)
                : whole;
        }
        if (entity.startsWith("#")) {
            const code = Number.parseInt(entity.slice(1), 10);
            return Number.isInteger(code) && code > 0 && code <= 0x10ffff
                ? String.fromCodePoint(code)
                : whole;
        }
        const mapped = HTML_ENTITY_MAP[entity] ?? HTML_ENTITY_MAP[entity.toLowerCase()];
        return mapped !== undefined ? mapped : whole;
    });
}

function stripTagsToSingleLine(html: string): string {
    let cleaned = html;
    let prev: string | null = null;
    while (cleaned !== prev) {
        prev = cleaned;
        cleaned = cleaned.replace(/<!--[\s\S]*?(?:-->|$)/gu, "").replace(/<[^>]*>/gu, " ");
    }
    return decodeHtmlEntities(cleaned.replace(/[<>]/gu, "")).replace(/\s+/gu, " ").trim();
}

export function parseJjwxcNumber(raw: unknown): number | null {
    if (typeof raw === "number") {
        return Number.isFinite(raw) ? Math.round(raw) : null;
    }
    if (typeof raw !== "string") return null;
    const cleaned = raw.replace(/,/gu, "").replace(/\s+/gu, "").trim();
    if (!cleaned) return null;

    const yiMatch = cleaned.match(/^(-?\d+(?:\.\d+)?)亿/u);
    if (yiMatch?.[1] !== undefined) {
        const n = Number.parseFloat(yiMatch[1]);
        return Number.isFinite(n) ? Math.round(n * 100_000_000) : null;
    }
    const wanMatch = cleaned.match(/^(-?\d+(?:\.\d+)?)万/u);
    if (wanMatch?.[1] !== undefined) {
        const n = Number.parseFloat(wanMatch[1]);
        return Number.isFinite(n) ? Math.round(n * 10_000) : null;
    }
    const plainMatch = cleaned.match(/^(-?\d+(?:\.\d+)?)/u);
    if (plainMatch?.[1] !== undefined) {
        const n = Number.parseFloat(plainMatch[1]);
        return Number.isFinite(n) ? Math.round(n) : null;
    }
    return null;
}

export function parseJjwxcTimestamp(raw: string | null | undefined): number | null {
    if (!raw) return null;
    const trimmed = raw.trim();
    const m = trimmed.match(/^(20\d{2})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/u);
    if (!m?.[1] || !m[2] || !m[3]) return null;
    const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}+08:00`;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : null;
}

export function parseJjwxcIsoTimestamp(raw: string | null | undefined): string | null {
    const ms = parseJjwxcTimestamp(raw);
    return ms !== null ? new Date(ms).toISOString() : null;
}

export function computeSha256Hex(text: string): string {
    return createHash("sha256").update(text, "utf8").digest("hex");
}

export interface ParsedJjwxcToptenResult {
    readonly isChallengeOrGate: boolean;
    readonly pageTitle: string;
    readonly entries: readonly NormalizedRankEntry[];
    readonly channelCount: number;
    readonly warnings: readonly string[];
}

const CHANNEL_LOOKUP: ReadonlyMap<string, string> = new Map(
    JJWXC_STANDARD_CHANNELS.map((c) => [c.toLowerCase(), c]),
);

const TOPTEN_NAV_HEADERS =
    /^(?:免费强推|vip强推|新晋作者|月榜|季榜|季度榜|半年榜|长生殿|总分榜|字数榜|收入金榜|霸王票|霸王总榜|勤奋指数|完结金榜|新手金榜|栽培月榜|驻站|完结高分|千字金榜|完结全订榜)$/iu;

/** 解析晋江 `topten.php` 18 分频榜单 HTML（过滤顶部筛选栏、霸王票滚动条与尾部上榜天数历史记录）。 */
export function parseJjwxcToptenHtml(
    html: string,
    board: RadarBoardDescriptor,
    observedAtIso: string,
): ParsedJjwxcToptenResult {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/iu);
    const pageTitle = titleMatch?.[1] ? stripTagsToSingleLine(titleMatch[1]) : "";

    if (/安全验证|人机验证|滑动验证|访问过于频繁/u.test(pageTitle) && !html.includes("onebook.php?novelid=")) {
        return {
            isChallengeOrGate: true,
            pageTitle,
            entries: [],
            channelCount: 0,
            warnings: ["Hit JJWXC security challenge page"],
        };
    }

    const titleToIds = new Map<string, string[]>();
    const anchorRe = /<a\b[^>]*href\s*=\s*["']?[^"'>\s]*onebook\.php\?novelid=(\d+)[^"'>\s]*["']?[^>]*>([\s\S]*?)<\/a>/giu;
    let m: RegExpExecArray | null;
    while ((m = anchorRe.exec(html)) !== null) {
        const novelId = m[1];
        const rawAnchorHtml = m[2];
        if (!novelId || rawAnchorHtml === undefined) continue;
        const anchorText = stripTagsToSingleLine(rawAnchorHtml);
        if (!anchorText || anchorText.includes("向《") || anchorText.length > 45) {
            continue;
        }
        const list = titleToIds.get(anchorText);
        if (list) {
            if (!list.includes(novelId)) list.push(novelId);
        } else {
            titleToIds.set(anchorText, [novelId]);
        }
    }

    const textWithLines = decodeHtmlEntities(
        html
            .replace(/<script[\s\S]*?<\/script>/giu, "\n")
            .replace(/<style[\s\S]*?<\/style>/giu, "\n")
            .replace(/<!--[\s\S]*?(?:-->|$)/gu, "\n")
            .replace(/<(?:br|hr)\b[^>]*\/?>/giu, "\n")
            .replace(/<\/?(?:tr|td|th|div|p|li|ul|ol|table|tbody|thead|h[1-6]|dt|dd|dl)\b[^>]*>/giu, "\n")
            .replace(/<[^>]*>/gu, ""),
    );

    const lines = textWithLines
        .split(/\r?\n/u)
        .map((l) => l.replace(/[\s\u3000]+/gu, " ").trim())
        .filter(Boolean);

    const channelEntries = new Map<string, Array<{novelId: string; title: string; author: string}>>();
    const titleConsumeCount = new Map<string, number>();

    let curChannel = "";
    let pendingTitle = "";
    let pendingNovelId = "";

    for (const line of lines) {
        if (/上榜天数记录|榜单说明/u.test(line)) {
            break;
        }
        if (TOPTEN_NAV_HEADERS.test(line)) {
            curChannel = "";
            pendingTitle = "";
            pendingNovelId = "";
            continue;
        }
        if (line.length > 30 && line.includes("·")) {
            continue;
        }
        const matchedChannel = CHANNEL_LOOKUP.get(line.toLowerCase());
        if (matchedChannel) {
            curChannel = matchedChannel;
            if (!channelEntries.has(curChannel)) {
                channelEntries.set(curChannel, []);
            }
            pendingTitle = "";
            pendingNovelId = "";
            continue;
        }
        if (!curChannel) continue;

        if (!pendingTitle) {
            const candidateIds = titleToIds.get(line);
            if (!candidateIds || candidateIds.length === 0) continue;
            const usedIdx = titleConsumeCount.get(line) ?? 0;
            const chosenId = candidateIds[Math.min(usedIdx, candidateIds.length - 1)]!;
            titleConsumeCount.set(line, usedIdx + 1);
            pendingTitle = line;
            pendingNovelId = chosenId;
        } else {
            const list = channelEntries.get(curChannel)!;
            if (!list.some((item) => item.novelId === pendingNovelId)) {
                list.push({
                    novelId: pendingNovelId,
                    title: pendingTitle,
                    author: line,
                });
            }
            pendingTitle = "";
            pendingNovelId = "";
        }
    }

    const entries: NormalizedRankEntry[] = [];
    const warnings: string[] = [];
    let nonEmptyChannels = 0;

    for (const [channelName, books] of channelEntries.entries()) {
        if (books.length === 0) continue;
        nonEmptyChannels += 1;

        const uniqueAuthors = new Set(books.map((b) => b.author));
        if (books.length >= 5 && uniqueAuthors.size / books.length < 0.2) {
            warnings.push(`频道「${channelName}」${String(books.length)} 本仅解析到 ${String(uniqueAuthors.size)} 个唯一作者，疑似行错位`);
        }

        const genderChannel = inferJjwxcGenderChannel(channelName);
        for (let idx = 0; idx < books.length; idx += 1) {
            const item = books[idx]!;
            const workUid = `jjwxc:${item.novelId}`;
            const sourceUrl = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${item.novelId}`;
            const extraMetrics: ExtraMetricsMap = {
                favorites: null,
                nutrition_count: null,
                platform_score_pts: null,
                comment_count: null,
                nutrition_per_fav: null,
            };
            const work: NormalizedWork = {
                workUid,
                platform: "jjwxc",
                platformWorkId: item.novelId,
                canonicalWorkId: workUid,
                title: item.title,
                authorRaw: item.author,
                authorNorm: normalizeAuthorName(item.author),
                genderChannel,
                mainCategory: channelName,
                subCategory: "",
                tags: [],
                stylelabDomain: null,
                serialStatus: "unknown",
                wordCount: null,
                chapterCount: null,
                introText: "",
                coverUrl: null,
                sourceUrl,
                latestChapterTitle: null,
                latestUpdatedAt: null,
                isNonfictionFlag: detectNonfictionWork({
                    title: item.title,
                    authorRaw: item.author,
                    mainCategory: channelName,
                }).isNonfiction,
                primaryMetricKey: board.primaryMetricKey,
                primaryMetricValue: null,
                extraMetrics,
            };

            entries.push({
                work,
                boardId: board.boardId,
                subGenreKey: channelName,
                rankPos: idx + 1,
                primaryMetricKey: board.primaryMetricKey,
                primaryMetricValue: null,
                metricRawText: null,
                extraMetrics,
                observedAt: observedAtIso,
                coveredDepth: books.length,
            });
        }
    }

    return {
        isChallengeOrGate: false,
        pageTitle,
        entries,
        channelCount: nonEmptyChannels,
        warnings,
    };
}

export function mergeJjwxcBoardEntryWithDetail(
    entry: NormalizedRankEntry,
    detail: NormalizedWork,
): NormalizedRankEntry {
    const mergedWork: NormalizedWork = {
        ...detail,
        mainCategory: entry.subGenreKey !== "__all__" && entry.subGenreKey !== "" ? entry.subGenreKey : detail.mainCategory,
        subCategory: detail.subCategory || detail.mainCategory,
    };
    const primaryVal = typeof detail.extraMetrics.favorites === "number" ? detail.extraMetrics.favorites : detail.primaryMetricValue ?? null;
    return {
        ...entry,
        work: mergedWork,
        primaryMetricValue: primaryVal,
        extraMetrics: {...detail.extraMetrics},
    };
}

function parseJjwxcNovelClass(novelClass: string): {
    readonly genderChannel: "male" | "female" | "mixed";
    readonly mainCategory: string;
    readonly subCategory: string;
} {
    const parts = novelClass
        .split(/[-—/]+/u)
        .map((s) => s.trim())
        .filter(Boolean);
    const mainCategory = parts[2] ?? parts[1] ?? parts[0] ?? "";
    const subCategory = parts[3] ?? parts[1] ?? "";
    const genderChannel = inferJjwxcGenderChannel(novelClass);
    return {genderChannel, mainCategory, subCategory};
}

function mapJjwxcNovelStep(step: unknown): SerialStatus {
    const s = String(step ?? "").trim();
    if (s === "1" || /连载/u.test(s)) return "ongoing";
    if (s === "2" || /完结/u.test(s)) return "completed";
    if (s === "0" || /暂停/u.test(s)) return "hiatus";
    return "unknown";
}

function cleanJjwxcIntroHtml(rawIntro: string): string {
    return decodeHtmlEntities(
        rawIntro
            .replace(/<br\s*\/?>/giu, "\n")
            .replace(/<\/p>/giu, "\n")
            .replace(/<[^>]*>/gu, ""),
    )
        .split(/\r?\n/u)
        .map((line) => line.replace(/^[\s\u3000]+|[\s\u3000]+$/gu, ""))
        .filter(Boolean)
        .join("\n")
        .slice(0, 2000);
}

/** 解析晋江 `app-cdn.jjwxc.net/androidapi/novelbasicinfo?novelId=` UTF-8 JSON 详情。 */
export function parseJjwxcAppCdnBasicInfo(
    jsonText: string,
    fallbackWorkId: string,
): NormalizedWork | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(jsonText);
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return null;
    }
    const obj = parsed as Record<string, unknown>;
    const rawId = String(obj.novelId ?? fallbackWorkId).trim();
    const title = typeof obj.novelName === "string" ? decodeHtmlEntities(obj.novelName).trim() : "";
    if (!rawId || !title) return null;

    const authorRaw = typeof obj.authorName === "string" ? decodeHtmlEntities(obj.authorName).trim() : "";
    const platformAuthorId = typeof obj.authorId === "string" && obj.authorId.trim() !== "" ? obj.authorId.trim() : null;
    const novelClass = typeof obj.novelClass === "string" ? obj.novelClass.trim() : "";
    const {genderChannel, mainCategory, subCategory} = parseJjwxcNovelClass(novelClass);

    const rawTags = typeof obj.novelTags === "string" ? obj.novelTags : "";
    const tags = rawTags
        .split(/[,，\s]+/u)
        .map((t) => decodeHtmlEntities(t).trim())
        .filter(Boolean);

    const wordCount = parseJjwxcNumber(obj.novelSize);
    const chapterCount = parseJjwxcNumber(obj.novelChapterCount ?? obj.maxChapterId);
    const favorites = parseJjwxcNumber(obj.novelbefavoritedcount);
    const nutritionCount = parseJjwxcNumber(obj.nutrition_novel);
    const platformScorePts = parseJjwxcNumber(obj.novelScore);
    const commentCount = parseJjwxcNumber(obj.comment_count);
    const vipStartChapter = parseJjwxcNumber(obj.vipChapterid);

    const rawIntro = typeof obj.novelIntro === "string" && obj.novelIntro.trim() !== ""
        ? obj.novelIntro
        : typeof obj.novelIntroShort === "string"
            ? obj.novelIntroShort
            : "";
    const introText = cleanJjwxcIntroHtml(rawIntro);

    const latestChapterTitle = typeof obj.renewChapterName === "string" && obj.renewChapterName.trim() !== ""
        ? decodeHtmlEntities(obj.renewChapterName).trim()
        : null;
    const latestUpdatedAt = typeof obj.renewDate === "string" ? parseJjwxcIsoTimestamp(obj.renewDate) : null;
    const coverUrl = typeof obj.novelCover === "string" && obj.novelCover.trim() !== ""
        ? obj.novelCover.trim()
        : typeof obj.originalCover === "string" && obj.originalCover.trim() !== ""
            ? obj.originalCover.trim()
            : null;

    const workUid = `jjwxc:${rawId}`;
    const extraMetrics = materializeDerivedMetrics(
        JJWXC_METRICS,
        {
            favorites,
            nutrition_count: nutritionCount,
            platform_score_pts: platformScorePts,
            comment_count: commentCount,
        },
        wordCount,
    );

    return {
        workUid,
        platform: "jjwxc",
        platformWorkId: rawId,
        canonicalWorkId: workUid,
        title,
        authorRaw,
        authorNorm: normalizeAuthorName(authorRaw),
        platformAuthorId,
        genderChannel,
        mainCategory: mainCategory || "未分类",
        subCategory,
        tags,
        stylelabDomain: null,
        serialStatus: mapJjwxcNovelStep(obj.novelStep),
        wordCount,
        chapterCount,
        vipStartChapter,
        introText,
        coverUrl,
        sourceUrl: `${JJWXC_ONEBOOK_BASE_URL}?novelid=${rawId}`,
        latestChapterTitle,
        latestUpdatedAt,
        isNonfictionFlag: detectNonfictionWork({
            title,
            authorRaw,
            mainCategory,
            introText,
        }).isNonfiction,
        primaryMetricKey: "favorites",
        primaryMetricValue: favorites,
        extraMetrics,
    };
}

function extractItempropText(html: string, propName: string): string {
    const re = new RegExp(`itemprop=["']${propName}["'][^>]*>([\\s\\S]*?)<\\/(?:span|div|a|h1|td|b)>`, "iu");
    const m = html.match(re);
    if (m?.[1] !== undefined) {
        return stripTagsToSingleLine(m[1]);
    }
    const simpleRe = new RegExp(`itemprop=["']${propName}["'][^>]*>([^<]*)<`, "iu");
    const sm = html.match(simpleRe);
    return sm?.[1] !== undefined ? decodeHtmlEntities(sm[1]).trim() : "";
}

/** 解析晋江 `onebook.php?novelid=` 详情与分卷章节目录（含首发时间与入 V 起始章推导）。 */
export function parseJjwxcOnebookDetailAndTocHtml(
    html: string,
    workId: string,
): {
    readonly detail: NormalizedWork | null;
    readonly toc: readonly ChapterTocItem[];
} {
    const workUid = `jjwxc:${workId}`;
    const title = extractItempropText(html, "articleSection") || (() => {
        const m = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/iu);
        return m?.[1] ? stripTagsToSingleLine(m[1]) : "";
    })();

    const authorLinkMatch = html.match(/oneauthor\.php\?authorid=(\d+)[^>]*>([\s\S]*?)<\/a>/iu);
    const platformAuthorId = authorLinkMatch?.[1] ?? null;
    const authorRaw = extractItempropText(html, "author") || (authorLinkMatch?.[2] ? stripTagsToSingleLine(authorLinkMatch[2]) : "");

    const genreText = extractItempropText(html, "genre");
    const {genderChannel, mainCategory, subCategory} = parseJjwxcNovelClass(genreText);

    const statusRaw = extractItempropText(html, "updataStatus") || (html.match(/文章进度[：:]\s*(连载|完结|暂停)/u)?.[1] ?? "");
    const wordCount = parseJjwxcNumber(
        extractItempropText(html, "wordCount") || html.match(/全文字数[：:]\s*([\d,]+)\s*字/u)?.[1],
    );
    const favorites = parseJjwxcNumber(
        extractItempropText(html, "collectedCount") || html.match(/当前被收藏数[：:]\s*([\d,]+)/u)?.[1],
    );
    const nutritionCount = parseJjwxcNumber(
        extractItempropText(html, "nutritionCount") || html.match(/营养液数[：:]\s*([\d,]+)/u)?.[1],
    );
    const platformScorePts = parseJjwxcNumber(
        extractItempropText(html, "scoreCount") || html.match(/作品积分[：:]\s*([\d,亿万.]+)/u)?.[1],
    );
    const commentCount = parseJjwxcNumber(
        extractItempropText(html, "reviewCount") || html.match(/总书评数[：:]\s*([\d,]+)/u)?.[1],
    );

    const introMatch = html.match(/<div[^>]+id=["']novelintro["'][^>]*>([\s\S]*?)<\/div>/iu);
    const introText = introMatch?.[1]
        ? cleanJjwxcIntroHtml(introMatch[1])
        : extractItempropText(html, "description").slice(0, 2000);

    const tagMatches = [...html.matchAll(/class=["'][^"']*smallreadbody[^"']*["'][\s\S]*?内容标签[：:]([\s\S]*?)(?:<br|<\/div)/giu)];
    const tags: string[] = [];
    if (tagMatches[0]?.[1]) {
        for (const aMatch of tagMatches[0][1].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/giu)) {
            if (aMatch[1]) {
                const t = stripTagsToSingleLine(aMatch[1]);
                if (t && !tags.includes(t)) tags.push(t);
            }
        }
    }

    const coverMatch = html.match(/<img[^>]+class=["'][^"']*noveldefaultimage[^"']*["'][^>]+src=["']([^"']+)["']/iu);
    const coverUrl = coverMatch?.[1]?.trim() || null;

    const chapters: ChapterTocItem[] = [];
    let currentVolume: string | null = null;
    let firstPublishedAt: number | null = null;
    let vipStartChapter: number | null = null;

    const trRe = /<tr\b([^>]*)>([\s\S]*?)<\/tr>/giu;
    let trMatch: RegExpExecArray | null;
    while ((trMatch = trRe.exec(html)) !== null) {
        const trAttrs = trMatch[1] ?? "";
        const trInner = trMatch[2] ?? "";

        const volMatch = trInner.match(/<b\b[^>]*class=["'][^"']*volumnfont[^"']*["'][^>]*>([\s\S]*?)<\/b>/iu);
        if (volMatch?.[1]) {
            currentVolume = stripTagsToSingleLine(volMatch[1]) || null;
            continue;
        }

        const isChapterRow =
            /itemprop=["']chapter["']/iu.test(trAttrs) ||
            /itemprop=["']chapter["']/iu.test(trInner) ||
            /chapterid=\d+/iu.test(trInner) ||
            /clickchapterid=/iu.test(trInner) ||
            /\[锁\]/u.test(trInner);

        if (!isChapterRow) continue;

        const tdMatches = [...trInner.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/giu)].map((x) => x[1] ?? "");
        if (tdMatches.length < 3) continue;

        const rawIndexNum = parseJjwxcNumber(stripTagsToSingleLine(tdMatches[0] ?? ""));
        const titleCell = tdMatches[1] ?? "";
        const wordsCell = tdMatches[3] ?? "";
        const dateCell = tdMatches[5] ?? tdMatches[4] ?? "";

        const chapIdMatch =
            titleCell.match(/chapterid=(\d+)/iu) ??
            titleCell.match(/clickchapterid=["']?(\d+)/iu) ??
            trInner.match(/data-chapterid=["']?(\d+)/iu);

        const isLocked = /\[锁\]|章节已锁/u.test(stripTagsToSingleLine(titleCell));
        const isVip = /\[VIP\]|onebook_vip\.php|vipchapter/iu.test(titleCell);

        const chapterId = chapIdMatch?.[1] ?? (rawIndexNum !== null ? String(rawIndexNum) : "");
        if (!chapterId) continue;

        const anchorMatch = titleCell.match(/<a\b[^>]*>([\s\S]*?)<\/a>/iu);
        const chapterTitle = anchorMatch?.[1]
            ? stripTagsToSingleLine(anchorMatch[1])
            : stripTagsToSingleLine(titleCell).replace(/\s*\[(?:VIP|锁)\]\s*/giu, "").trim();
        if (!chapterTitle) continue;

        const chapterIndex = rawIndexNum ?? chapters.length + 1;
        const wordCountChap = parseJjwxcNumber(stripTagsToSingleLine(wordsCell));
        const publishedMs = parseJjwxcTimestamp(stripTagsToSingleLine(dateCell));
        const publishedAt = publishedMs !== null ? new Date(publishedMs).toISOString() : null;

        if (publishedMs !== null && (firstPublishedAt === null || publishedMs < firstPublishedAt)) {
            firstPublishedAt = publishedMs;
        }
        if (isVip && (vipStartChapter === null || chapterIndex < vipStartChapter)) {
            vipStartChapter = chapterIndex;
        }

        chapters.push({
            chapterId,
            chapterIndex,
            volumeName: currentVolume,
            chapterTitle,
            isVip,
            isLocked,
            publishedAt,
            wordCount: wordCountChap,
            chapterCommentCount: null,
            sourceUrl: `${JJWXC_ONEBOOK_BASE_URL}?novelid=${workId}&chapterid=${chapterId}`,
        });
    }

    const latestChap = chapters.length > 0 ? chapters[chapters.length - 1] : undefined;
    const extraMetrics = materializeDerivedMetrics(
        JJWXC_METRICS,
        {
            favorites,
            nutrition_count: nutritionCount,
            platform_score_pts: platformScorePts,
            comment_count: commentCount,
        },
        wordCount,
    );

    const detail: NormalizedWork | null = title
        ? {
              workUid,
              platform: "jjwxc",
              platformWorkId: workId,
              canonicalWorkId: workUid,
              title,
              authorRaw,
              authorNorm: normalizeAuthorName(authorRaw),
              platformAuthorId,
              genderChannel,
              mainCategory: mainCategory || "未分类",
              subCategory,
              tags,
              stylelabDomain: null,
              serialStatus: mapJjwxcNovelStep(statusRaw),
              wordCount,
              chapterCount: chapters.length > 0 ? chapters.length : null,
              vipStartChapter,
              firstPublishedAt,
              introText,
              coverUrl,
              sourceUrl: `${JJWXC_ONEBOOK_BASE_URL}?novelid=${workId}`,
              latestChapterTitle: latestChap?.chapterTitle ?? null,
              latestUpdatedAt: latestChap?.publishedAt ?? null,
              isNonfictionFlag: detectNonfictionWork({
                  title,
                  authorRaw,
                  mainCategory,
                  introText,
              }).isNonfiction,
              primaryMetricKey: "favorites",
              primaryMetricValue: favorites,
              extraMetrics,
          }
        : null;

    return {detail, toc: chapters};
}

function extractBalancedElementInnerHtml(
    html: string,
    openTagRegex: RegExp,
): {readonly fullMatch: string; readonly innerHtml: string; readonly tagName: string} | null {
    const openMatch = openTagRegex.exec(html);
    if (!openMatch || openMatch[1] === undefined) return null;
    const tagName = openMatch[1].toLowerCase();
    const contentStart = openMatch.index + openMatch[0].length;
    const tokenRe = new RegExp(`<(\\/?)${tagName}\\b[^>]*>`, "giu");
    tokenRe.lastIndex = contentStart;

    let depth = 1;
    let tok: RegExpExecArray | null;
    while ((tok = tokenRe.exec(html)) !== null) {
        const isClosing = tok[1] === "/";
        const fullTag = tok[0];
        const selfClosing = !isClosing && /\/>$/u.test(fullTag);
        if (isClosing) {
            depth -= 1;
            if (depth === 0) {
                return {
                    fullMatch: html.slice(openMatch.index, tok.index + fullTag.length),
                    innerHtml: html.slice(contentStart, tok.index),
                    tagName,
                };
            }
        } else if (!selfClosing) {
            depth += 1;
        }
    }
    return {
        fullMatch: html.slice(openMatch.index),
        innerHtml: html.slice(contentStart),
        tagName,
    };
}

function removeAllBalancedByClass(
    html: string,
    className: string,
): {readonly strippedHtml: string; readonly extractedBlocks: readonly string[]} {
    let current = html;
    const extractedBlocks: string[] = [];
    const openRe = new RegExp(
        `<([a-zA-Z][\\w-]*)\\b[^>]*class\\s*=\\s*["'][^"']*\\b${className}\\b[^"']*["'][^>]*>`,
        "iu",
    );

    for (let guard = 0; guard < 32; guard += 1) {
        openRe.lastIndex = 0;
        const found = extractBalancedElementInnerHtml(current, openRe);
        if (!found) break;
        extractedBlocks.push(found.innerHtml);
        current = current.replace(found.fullMatch, "\n");
    }
    return {strippedHtml: current, extractedBlocks};
}

export type ParsedJjwxcChapterOutcome =
    | {
          readonly kind: "ok";
          readonly chapter: FetchedChapterPayload;
      }
    | {
          readonly kind: "auth-required" | "captcha-timeout" | "schema-drift";
          readonly message: string;
      };

/**
 * 解析晋江 `onebook.php?novelid=X&chapterid=Y` 免费章节 HTML：
 * - 严格先执行锁章与 VIP 付费墙拦截（锁章/付费残页一律返回 `auth-required`，绝不误入库为 `isAuthorNoteOnly`）；
 * - 物理摘除 `.readsmall`（独立存入 `authorPsText`，绝不混入 `bodyText`）；
 * - 100% 原样保留段落换行与「」/『』/“”/‘’原始引号字符。
 */
export function parseJjwxcChapterHtml(
    html: string,
    params: {
        readonly workId: string;
        readonly chapterId: string;
        readonly chapterIndex?: number;
        readonly volumeName?: string | null;
        readonly isVip?: boolean;
        readonly accessTier?: AccessTier;
        readonly capturedAtIso: string;
    },
): ParsedJjwxcChapterOutcome {
    const workUid = `jjwxc:${params.workId}`;
    const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/iu)?.[1] ?? "";
    if (/安全验证|人机验证|滑动验证/u.test(titleTag)) {
        return {kind: "captcha-timeout", message: "JJWXC chapter hit captcha challenge"};
    }

    const {strippedHtml: htmlWithoutReadsmall, extractedBlocks: readsmallBlocks} =
        removeAllBalancedByClass(html, "readsmall");

    const authorNotes: string[] = [];
    for (const rawBlock of readsmallBlocks) {
        const cleanedNote = decodeHtmlEntities(
            rawBlock
                .replace(/<script[\s\S]*?<\/script>/giu, "")
                .replace(/<style[\s\S]*?<\/style>/giu, "")
                .replace(/<!--[\s\S]*?(?:-->|$)/gu, "")
                .replace(/<hr\b[^>]*\/?>/giu, "\n")
                .replace(/<br\b[^>]*\/?>/giu, "\n")
                .replace(/<\/(?:p|div)>/giu, "\n")
                .replace(/<[^>]*>/gu, ""),
        )
            .replace(/^\s*作者有话(?:要)?说\s*[：:]?\s*/u, "")
            .split(/\r?\n/u)
            .map((line) => line.replace(/^[\s\u3000]+|[\s\u3000]+$/gu, ""))
            .filter(Boolean)
            .join("\n");
        if (cleanedNote) {
            authorNotes.push(cleanedNote);
        }
    }
    const authorPsText = authorNotes.length > 0 ? authorNotes.join("\n") : null;

    const novelBox =
        extractBalancedElementInnerHtml(
            htmlWithoutReadsmall,
            /<([a-zA-Z][\w-]*)\b[^>]*id\s*=\s*["']noveltext["'][^>]*>/iu,
        ) ??
        extractBalancedElementInnerHtml(
            htmlWithoutReadsmall,
            /<([a-zA-Z][\w-]*)\b[^>]*class\s*=\s*["'][^"']*\bnoveltext\b[^"']*["'][^>]*>/iu,
        );

    const strippedPageText = stripTagsToSingleLine(htmlWithoutReadsmall);
    const isLockedHint = /章节已被锁定|作者锁定了本章节|本章节已被锁定|网审锁定|\[锁\]/u.test(strippedPageText);
    const isVipAuthGate =
        /本章节为VIP章节|请登录晋江|购买VIP章节|onebook_vip\.php|请先登录后阅读/iu.test(htmlWithoutReadsmall);

    if (!novelBox) {
        if (isVipAuthGate || isLockedHint) {
            return {
                kind: "auth-required",
                message: isLockedHint
                    ? `JJWXC chapter ${params.chapterId} is locked and unavailable for reading`
                    : `JJWXC chapter ${params.chapterId} is VIP-gated and requires authenticated CDP session`,
            };
        }
        return {
            kind: "schema-drift",
            message: `Missing #noveltext container in JJWXC chapter ${params.chapterId}`,
        };
    }

    const h2Match =
        novelBox.innerHtml.match(/<h2[^>]*>([\s\S]*?)<\/h2>/iu) ??
        htmlWithoutReadsmall.match(/<h2[^>]*>([\s\S]*?)<\/h2>/iu);
    const chapterTitle = h2Match?.[1]
        ? stripTagsToSingleLine(h2Match[1])
        : `第${String(params.chapterIndex ?? params.chapterId)}章`;

    const cleanedNovelHtml = novelBox.innerHtml
        .replace(/<script[\s\S]*?<\/script>/giu, "\n")
        .replace(/<style[\s\S]*?<\/style>/giu, "\n")
        .replace(/<!--[\s\S]*?(?:-->|$)/gu, "\n")
        .replace(/<h2[^>]*>[\s\S]*?<\/h2>/giu, "\n")
        .replace(/<font\b[^>]*color\s*=\s*["']?#(?:ccc|cccccc|eee|eeeeee|fff|ffffff)["']?[^>]*>[\s\S]*?<\/font>/giu, "")
        .replace(/<div\b[^>]*id\s*=\s*["']?favoriteshow[^"'>\s]*["']?[^>]*>[\s\S]*?<\/div>/giu, "\n")
        .replace(/<div\b[^>]*align\s*=\s*["']?right["']?[^>]*>\s*<a[^>]*>插入书签<\/a>[\s\S]*?<\/div>/giu, "\n");

    const rawBodyLines = decodeHtmlEntities(
        cleanedNovelHtml
            .replace(/<br\b[^>]*\/?>/giu, "\n")
            .replace(/<\/(?:p|div)>/giu, "\n")
            .replace(/<[^>]*>/gu, ""),
    )
        .split(/\r?\n/u)
        .map((line) => line.replace(/^[\s\u3000]+|[\s\u3000]+$/gu, ""))
        .filter((line) => {
            if (!line) return false;
            if (/^晋江文学城独发[，,]?\s*请勿转载/u.test(line)) return false;
            if (/^支持正版[，,]?\s*谢绝转载/u.test(line)) return false;
            if (line === "插入书签" || line === "@无限好文，尽在晋江文学城") return false;
            return true;
        });

    if (rawBodyLines.length === 0 && isVipAuthGate) {
        return {
            kind: "auth-required",
            message: `JJWXC chapter ${params.chapterId} requires authenticated VIP purchase`,
        };
    }

    const isLocked =
        isLockedHint &&
        (rawBodyLines.length === 0 ||
            (rawBodyLines.length <= 2 && rawBodyLines.every((l) => /锁定/u.test(l))));

    if (isLocked) {
        return {
            kind: "auth-required",
            message: `JJWXC chapter ${params.chapterId} is locked`,
        };
    }

    const dateMatch = htmlWithoutReadsmall.match(/更新时间[：:]?\s*(20\d{2}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/u);
    const commentTotalMatch = htmlWithoutReadsmall.match(/共\s*(\d+)\s*条评论/u);

    try {
        const chapter = buildFetchedChapterPayload({
            workUid,
            chapterId: params.chapterId,
            chapterIndex: params.chapterIndex ?? 1,
            volumeName: params.volumeName ?? null,
            chapterTitle,
            isVip: Boolean(params.isVip),
            rawHtml: htmlWithoutReadsmall,
            accessTier: params.accessTier ?? (params.isVip ? "vip_purchased_cdp" : "public_free"),
            publishedAt: dateMatch?.[1] ? parseJjwxcIsoTimestamp(dateMatch[1]) : null,
            bodyText: rawBodyLines.join("\n"),
            authorPsText,
            authorNoteSeparation: "native_dom",
            chapterCommentCount: commentTotalMatch?.[1] ? parseJjwxcNumber(commentTotalMatch[1]) : null,
            capturedAt: params.capturedAtIso,
        });
        return {kind: "ok", chapter};
    } catch (error) {
        if (isRadarError(error) && error.code === "auth-required") {
            return {kind: "auth-required", message: error.message};
        }
        return {kind: "schema-drift", message: error instanceof Error ? error.message : String(error)};
    }
}

export function mapJjwxcPlatformSentimentTag(rating: number | null): SentimentBucket | null {
    if (rating === null) return null;
    if (rating > 0) return "positive";
    if (rating === 0) return "neutral";
    return "negative";
}

export interface ParsedJjwxcRawCommentsResult {
    readonly totalCount: number | null;
    readonly hasMore: boolean;
    readonly rawComments: readonly RawCommentInput[];
    readonly redactedComments: readonly RedactedComment[];
}

/**
 * 解析晋江 `onebook.php` 书评区与单章章评楼 HTML，输出原始内存输入（供协调器统一入库脱敏）
 * 及已完成加固零 PII 清洗的 `RedactedComment[]`（供离线单测直接断言）。
 */
export function parseJjwxcCommentsHtml(
    html: string,
    params: {
        readonly workId: string;
        readonly defaultChapterId: string | null;
        readonly targetKind: Extract<CommentLevel, "chapter" | "book_review">;
        readonly salt?: Buffer;
        readonly saltGeneration?: number;
    },
): ParsedJjwxcRawCommentsResult {
    const workUid = `jjwxc:${params.workId}`;
    const rawBlocks: Array<{rawId: string; blockHtml: string}> = [];
    const commentStartRe =
        /<(?:div|table)\b[^>]*(?:id\s*=\s*["']comment_(\d+)["']|data-commentid\s*=\s*["'](\d+)["']|class\s*=\s*["'][^"']*\breadtd\b[^"']*["'])[^>]*>/giu;
    const starts: Array<{index: number; rawId: string}> = [];
    let sm: RegExpExecArray | null;
    while ((sm = commentStartRe.exec(html)) !== null) {
        const idFromAttr = sm[1] ?? sm[2] ?? "";
        starts.push({index: sm.index, rawId: idFromAttr});
    }

    for (let i = 0; i < starts.length; i += 1) {
        const cur = starts[i]!;
        const nextIdx = i + 1 < starts.length ? starts[i + 1]!.index : html.length;
        const slice = html.slice(cur.index, nextIdx);
        const innerIdMatch =
            cur.rawId ||
            slice.match(/commentbody_(\d+)/iu)?.[1] ||
            slice.match(/comment_(\d+)/iu)?.[1] ||
            `auto_${String(i)}`;
        rawBlocks.push({rawId: innerIdMatch, blockHtml: slice});
    }

    const rawComments: RawCommentInput[] = [];
    for (const {rawId, blockHtml} of rawBlocks) {
        const bodyMatch =
            extractBalancedElementInnerHtml(
                blockHtml,
                /<([a-zA-Z][\w-]*)\b[^>]*id\s*=\s*["']commentbody_\d+["'][^>]*>/iu,
            ) ??
            extractBalancedElementInnerHtml(
                blockHtml,
                /<([a-zA-Z][\w-]*)\b[^>]*class\s*=\s*["'][^"']*\b(?:commentbody|comment-content)\b[^"']*["'][^>]*>/iu,
            );
        if (!bodyMatch) continue;

        const bodyWithoutAuthorReply = removeAllBalancedByClass(bodyMatch.innerHtml, "authorreply").strippedHtml;
        const rawCommentText = cleanJjwxcIntroHtml(bodyWithoutAuthorReply);
        if (!rawCommentText) continue;

        const flatMeta = stripTagsToSingleLine(blockHtml);
        const scoreMatch = flatMeta.match(/打分[：:]\s*(-?\d+)/u);
        const timeMatch = flatMeta.match(/发表时间[：:]\s*(20\d{2}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}:\d{2})?)/u);
        const chapMatch = flatMeta.match(/所评章节[：:]\s*(\d+)/u);
        const likeMatch = flatMeta.match(/(?:赞同?|点赞)\s*[(（[]?\s*(\d+)/u);
        const replyMatch = flatMeta.match(/回复\s*[(（[]?\s*(\d+)/u);
        const replyDomCount = (blockHtml.match(/class\s*=\s*["'][^"']*\b(?:replyitem|comment_reply)\b/giu) ?? []).length;

        const isAuthorReply =
            /class\s*=\s*["'][^"']*\b(?:authorreply|author-reply)\b/iu.test(blockHtml) ||
            /作者(?:大人)?回复[：:]/u.test(flatMeta);

        const ratingRaw = scoreMatch?.[1] !== undefined ? Number.parseInt(scoreMatch[1], 10) : null;
        const chapterNumber = chapMatch?.[1] ?? params.defaultChapterId;
        const likeCount = likeMatch?.[1] !== undefined ? Number.parseInt(likeMatch[1], 10) : 0;
        const replyCount = replyMatch?.[1] !== undefined ? Number.parseInt(replyMatch[1], 10) : replyDomCount;
        const sentiment = mapJjwxcPlatformSentimentTag(ratingRaw);

        rawComments.push({
            rawCommentId: rawId,
            level: params.targetKind,
            text: rawCommentText,
            likeCount,
            replyCount,
            isAuthorReply,
            ratingRaw,
            ratingScale: ratingRaw !== null ? 2 : null,
            platformSentimentTag: sentiment,
            sentimentSource: sentiment !== null ? "platform_tag" : null,
            readerProgressChapters:
                params.targetKind === "book_review" && chapterNumber !== null && /^\d+$/u.test(chapterNumber)
                    ? Number.parseInt(chapterNumber, 10)
                    : null,
            createdAt: timeMatch?.[1] ?? null,
            sourceScope: "full_list",
        });
    }

    const redactedComments = redactAndSampleComments(rawComments, {
        salt: params.salt ?? DEFAULT_LOCAL_SALT,
        saltGeneration: params.saltGeneration ?? 1,
        platform: "jjwxc",
        workUid,
        defaultLevel: params.targetKind,
        chapterId: params.defaultChapterId,
        topLikedLimit: 20,
        controversialLimit: 3,
    });

    const totalCountMatch = html.match(/共\s*(\d+)\s*(?:条评论|篇长评)/u);
    const totalCount = totalCountMatch?.[1] !== undefined ? Number.parseInt(totalCountMatch[1], 10) : null;
    const hasMore = /下一页/u.test(html);

    return {
        totalCount,
        hasMore,
        rawComments,
        redactedComments,
    };
}
