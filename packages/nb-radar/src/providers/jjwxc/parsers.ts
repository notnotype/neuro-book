import { createHash, createHmac } from "node:crypto";
import type {
    AcquisitionMode,
    CommentPiiRedactor,
    CommentTargetKind,
    ExtraMetricsRecord,
    FetchedBoardEntry,
    FetchedChapterPayload,
    FetchedTocPayload,
    NormalizedChapterParagraph,
    NormalizedChapterTocItem,
    NormalizedRedactedComment,
    NormalizedWorkDetail,
    PricingMode,
    RadarBoardDescriptor,
    SentimentBucket,
    SerialStatus,
} from "../shared-types";
import {
    inferJjwxcGenderChannel,
    JJWXC_ONEBOOK_BASE_URL,
    JJWXC_STANDARD_CHANNELS,
} from "./descriptors";

const DEFAULT_LOCAL_SALT = "nb-radar-jjwxc-local-default-salt";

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

/**
 * 使用 GB18030 无损解码晋江传统网页字节流。
 * GB18030 向下兼容 GBK / GB2312 并完整覆盖四字节生僻汉字扩展区。
 */
export function decodeJjwxcGb18030(input: Uint8Array | ArrayBuffer): string {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const decoder = new TextDecoder("gb18030", { fatal: false });
    return decoder.decode(bytes);
}

export function decodeHtmlEntities(raw: string): string {
    return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, entity: string) => {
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
        cleaned = cleaned.replace(/<!--[\s\S]*?(?:-->|$)/g, "").replace(/<[^>]*>/g, " ");
    }
    return decodeHtmlEntities(cleaned.replace(/[<>]/g, "")).replace(/\s+/g, " ").trim();
}

export function normalizeAuthorKey(authorRaw: string): string {
    return authorRaw
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[\s\p{P}\p{S}]+/gu, "");
}

/**
 * 解析带千分位、中文单位「万」「亿」的数值文本为精确整数（如 `"224,155"` -> `224155`，`"8亿"` -> `800000000`）。
 */
export function parseJjwxcNumber(raw: unknown): number | null {
    if (typeof raw === "number") {
        return Number.isFinite(raw) ? Math.round(raw) : null;
    }
    if (typeof raw !== "string") {
        return null;
    }
    const cleaned = raw.replace(/,/g, "").replace(/\s+/g, "").trim();
    if (!cleaned) {
        return null;
    }
    const yiMatch = cleaned.match(/^(-?\d+(?:\.\d+)?)亿/);
    if (yiMatch?.[1] !== undefined) {
        const n = Number.parseFloat(yiMatch[1]);
        return Number.isFinite(n) ? Math.round(n * 100_000_000) : null;
    }
    const wanMatch = cleaned.match(/^(-?\d+(?:\.\d+)?)万/);
    if (wanMatch?.[1] !== undefined) {
        const n = Number.parseFloat(wanMatch[1]);
        return Number.isFinite(n) ? Math.round(n * 10_000) : null;
    }
    const plainMatch = cleaned.match(/^(-?\d+(?:\.\d+)?)/);
    if (plainMatch?.[1] !== undefined) {
        const n = Number.parseFloat(plainMatch[1]);
        return Number.isFinite(n) ? Math.round(n) : null;
    }
    return null;
}

export function parseJjwxcTimestamp(raw: string | null | undefined): number | null {
    if (!raw) return null;
    const trimmed = raw.trim();
    const m = trimmed.match(/^(20\d{2})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (!m?.[1] || !m[2] || !m[3]) return null;
    const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}+08:00`;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : null;
}

export function computeSha256Hex(text: string): string {
    return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * 晋江默认零 PII 评论脱敏实现（提案第 4.5、4.6 节）：
 * - HMAC-SHA256(localSalt, "jjwxc:<rawCommentId>") 截断前 24 位 hex；
 * - `@任意昵称` -> `@读者`；
 * - 擦除邮箱、手机号、QQ/微信号；
 * - 时间戳截断到自然日 `'YYYY-MM-DD'`。
 */
export function createJjwxcDefaultRedactor(salt: string | Uint8Array = DEFAULT_LOCAL_SALT): CommentPiiRedactor {
    return {
        redact(input) {
            const commentUidHash = createHmac("sha256", salt)
                .update(`${input.platform}:${input.rawCommentId}`, "utf8")
                .digest("hex")
                .slice(0, 24);

            const textRedacted = input.rawText
                // @昵称 统一替换为 @读者
                .replace(/@[\p{L}\p{N}_\-·]{1,24}/gu, "@读者")
                // 邮箱脱敏
                .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[已脱敏邮箱]")
                // 微信号引导脱敏
                .replace(/(?:微信|vx|VX|WeChat|wechat)\s*[号：:]?\s*[A-Za-z][-_A-Za-z0-9]{5,19}/g, "[已脱敏账号]")
                // QQ 号引导或中国大陆 11 位手机号与 7 位以上连续联系数字脱敏
                .replace(/(?:QQ|qq|群)\s*[号：:]?\s*[1-9]\d{4,11}/g, "[已脱敏号码]")
                .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, "[已脱敏手机]")
                .trim();

            let createdAtBucket: string | null = null;
            if (typeof input.rawCreatedAt === "string") {
                const dateMatch = input.rawCreatedAt.match(/(20\d{2}-\d{2}-\d{2})/);
                createdAtBucket = dateMatch?.[1] ?? null;
            } else if (typeof input.rawCreatedAt === "number" && Number.isFinite(input.rawCreatedAt)) {
                const d = new Date(input.rawCreatedAt);
                createdAtBucket = d.toISOString().slice(0, 10);
            }

            return {
                commentUidHash,
                textRedacted,
                createdAtBucket,
            };
        },
    };
}

function computeNutritionRatio(nutritionCount: number | null, favorites: number | null): number | null {
    if (nutritionCount === null || favorites === null || favorites <= 0) {
        return null;
    }
    return Number((nutritionCount / favorites).toFixed(4));
}

function detectNonfiction(title: string, intro: string, author: string): boolean {
    if (/(?:出版社|编委会|编写组)$/.test(author)) {
        return true;
    }
    return /(?:实战教程|从入门到精通|运营指南|一本通|考试真题|考研辅导)/.test(`${title} ${intro}`);
}

export interface ParsedJjwxcToptenResult {
    readonly isChallengeOrGate: boolean;
    readonly pageTitle: string;
    readonly entries: readonly FetchedBoardEntry[];
    readonly channelCount: number;
    readonly warnings: readonly string[];
}

const CHANNEL_LOOKUP: ReadonlyMap<string, string> = new Map(
    JJWXC_STANDARD_CHANNELS.map((c) => [c.toLowerCase(), c]),
);

const TOPTEN_NAV_HEADERS =
    /^(免费强推|vip强推|新晋作者|月榜|季榜|季度榜|半年榜|长生殿|总分榜|字数榜|收入金榜|霸王票|霸王总榜|勤奋指数|完结金榜|新手金榜|栽培月榜|驻站|完结高分|千字金榜|完结全订榜)$/i;

/**
 * 解析晋江 `topten.php`（已解码为 UTF-16 字符串）的 18 频道作品列表。
 * 同时兼容表格单元格 DOM 结构与纯文本行结构，过滤顶部筛选栏与霸王票投雷滚动条。
 */
export function parseJjwxcToptenHtml(
    html: string,
    board: RadarBoardDescriptor,
    capturedAt: number,
): ParsedJjwxcToptenResult {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = titleMatch?.[1] ? stripTagsToSingleLine(titleMatch[1]) : "";

    if (/安全验证|人机验证|滑动验证|访问过于频繁/.test(pageTitle) && !html.includes("onebook.php?novelid=")) {
        return {
            isChallengeOrGate: true,
            pageTitle,
            entries: [],
            channelCount: 0,
            warnings: ["Hit JJWXC security challenge page"],
        };
    }

    // 1. 提取所有合法的作品链接锚点（排除霸王票“某读者向《某书》投了深水鱼雷”及空链接）
    const titleToIds = new Map<string, string[]>();
    const anchorOrder: Array<{ novelId: string; title: string; index: number }> = [];
    const anchorRe = /<a\b[^>]*href\s*=\s*["']?[^"'>\s]*onebook\.php\?novelid=(\d+)[^"'>\s]*["']?[^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = anchorRe.exec(html)) !== null) {
        const novelId = m[1];
        const rawAnchorHtml = m[2];
        if (!novelId || rawAnchorHtml === undefined) continue;
        const anchorText = stripTagsToSingleLine(rawAnchorHtml);
        if (!anchorText || anchorText.includes("向《") || anchorText.length > 45) {
            continue;
        }
        anchorOrder.push({ novelId, title: anchorText, index: m.index });
        const list = titleToIds.get(anchorText);
        if (list) {
            if (!list.includes(novelId)) list.push(novelId);
        } else {
            titleToIds.set(anchorText, [novelId]);
        }
    }

    // 2. 将 HTML 块级与单元格标签换行化，保持频道标题 -> 书名 -> 作者的行序列
    const textWithLines = decodeHtmlEntities(
        html
            .replace(/<script[\s\S]*?<\/script>/gi, "\n")
            .replace(/<style[\s\S]*?<\/style>/gi, "\n")
            .replace(/<!--[\s\S]*?(?:-->|$)/g, "\n")
            .replace(/<(?:br|hr)\b[^>]*\/?>/gi, "\n")
            .replace(/<\/?(?:tr|td|th|div|p|li|ul|ol|table|tbody|thead|h[1-6]|dt|dd|dl)\b[^>]*>/gi, "\n")
            .replace(/<[^>]*>/g, ""),
    );

    const lines = textWithLines
        .split(/\r?\n/)
        .map((l) => l.replace(/[\s\u3000]+/g, " ").trim())
        .filter(Boolean);

    const channelEntries = new Map<string, Array<{ novelId: string; title: string; author: string }>>();
    const titleConsumeCount = new Map<string, number>();

    let curChannel = "";
    let pendingTitle = "";
    let pendingNovelId = "";

    for (const line of lines) {
        if (/上榜天数记录|榜单说明/.test(line)) {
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
        if (!curChannel) {
            continue;
        }

        if (!pendingTitle) {
            const candidateIds = titleToIds.get(line);
            if (!candidateIds || candidateIds.length === 0) {
                // 跳过顶部筛选栏“-范围- / 全站 / -视角-”及序号等非书名 UI 词
                continue;
            }
            const usedIdx = titleConsumeCount.get(line) ?? 0;
            const chosenId = candidateIds[Math.min(usedIdx, candidateIds.length - 1)]!;
            titleConsumeCount.set(line, usedIdx + 1);
            pendingTitle = line;
            pendingNovelId = chosenId;
        } else {
            // 如果紧接的下一行意外又是另一个无作者的频道名（已由上方分支拦截），此处必为作者行
            const list = channelEntries.get(curChannel)!;
            // 同频道内按 novelId 去重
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

    const entries: FetchedBoardEntry[] = [];
    const warnings: string[] = [];
    let nonEmptyChannels = 0;

    for (const [channelName, books] of channelEntries.entries()) {
        if (books.length === 0) continue;
        nonEmptyChannels++;

        const uniqueAuthors = new Set(books.map((b) => b.author));
        if (books.length >= 5 && uniqueAuthors.size / books.length < 0.2) {
            warnings.push(`频道「${channelName}」${books.length} 本仅解析到 ${uniqueAuthors.size} 个唯一作者，疑似行错位`);
        }

        const genderChannel = inferJjwxcGenderChannel(channelName);
        for (let idx = 0; idx < books.length; idx++) {
            const item = books[idx]!;
            const workUid = `jjwxc:${item.novelId}`;
            const sourceUrl = `${JJWXC_ONEBOOK_BASE_URL}?novelid=${item.novelId}`;
            const work: NormalizedWorkDetail = {
                workUid,
                platform: "jjwxc",
                platformWorkId: item.novelId,
                canonicalWorkId: workUid,
                title: item.title,
                authorRaw: item.author,
                authorNorm: normalizeAuthorKey(item.author),
                genderChannel,
                mainCategory: channelName,
                subCategory: "",
                tags: [],
                stylelabDomain: null,
                serialStatus: "unknown",
                pricingMode: "unknown",
                isNonfictionFlag: detectNonfiction(item.title, "", item.author),
                wordCount: null,
                chapterCount: null,
                latestChapterTitle: null,
                latestPublishedAt: null,
                introText: "",
                sourceUrl,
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
                extraMetrics: {
                    channel_name: channelName,
                    comment_count: null,
                    nutrition_to_favorites_ratio: null,
                },
                rightsScope: "private_local_research",
                allowOpenRelease: false,
                capturedAt,
            };

            entries.push({
                boardId: board.boardId,
                subGenreKey: channelName,
                workUid,
                rankPos: idx + 1,
                primaryMetric: null,
                wordCountSnap: null,
                metricsSnap: {
                    rank_pos: idx + 1,
                    channel_name: channelName,
                },
                work,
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

/**
 * 将详情采集到的精确指标回填合并至 topten 榜单条目。
 */
export function mergeJjwxcBoardEntryWithDetail(
    entry: FetchedBoardEntry,
    detail: NormalizedWorkDetail,
): FetchedBoardEntry {
    const mergedWork: NormalizedWorkDetail = {
        ...detail,
        // 保留榜单上的 18 频道分类作为主分类（若详情只有宽泛 novelClass），详情子类补充到 subCategory
        mainCategory: entry.subGenreKey !== "__all__" ? entry.subGenreKey : detail.mainCategory,
        subCategory: detail.subCategory || detail.mainCategory,
    };
    const ratio = detail.extraMetrics["nutrition_to_favorites_ratio"] ?? null;
    const commentCount = detail.extraMetrics["comment_count"] ?? detail.ratingCount;
    return {
        ...entry,
        primaryMetric: detail.favorites,
        wordCountSnap: detail.wordCount,
        metricsSnap: {
            ...entry.metricsSnap,
            favorites: detail.favorites,
            nutrition_count: detail.nutritionCount,
            platform_score_pts: detail.platformScorePts,
            comment_count: commentCount,
            word_count: detail.wordCount,
            nutrition_to_favorites_ratio: ratio,
        },
        work: mergedWork,
    };
}

function parseJjwxcNovelClass(novelClass: string): {
    genderChannel: "male" | "female" | "mixed";
    mainCategory: string;
    subCategory: string;
} {
    const parts = novelClass
        .split(/[-—/]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    // 典型格式："原创-言情-架空历史-爱情" 或 "衍生-纯爱-近代现代-轻小说"
    const mainCategory = parts[2] ?? parts[1] ?? parts[0] ?? "";
    const subCategory = parts[3] ?? parts[1] ?? "";
    const genderChannel = inferJjwxcGenderChannel(novelClass);
    return { genderChannel, mainCategory, subCategory };
}

function mapJjwxcNovelStep(step: unknown): SerialStatus {
    const s = String(step ?? "").trim();
    if (s === "1" || /连载/.test(s)) return "ongoing";
    if (s === "2" || /完结/.test(s)) return "completed";
    if (s === "0" || /暂停/.test(s)) return "hiatus";
    return "unknown";
}

function mapJjwxcPricingMode(isVip: unknown, isPackage?: unknown): PricingMode {
    const v = String(isVip ?? "").trim();
    const p = String(isPackage ?? "").trim();
    if (v === "1" || p === "1" || /vip/i.test(v)) return "vip";
    if (v === "0") return "free";
    return "unknown";
}

function cleanJjwxcIntroHtml(rawIntro: string): string {
    return decodeHtmlEntities(
        rawIntro
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/p>/gi, "\n")
            .replace(/<[^>]*>/g, ""),
    )
        .split(/\r?\n/)
        .map((line) => line.replace(/^[\s\u3000]+|[\s\u3000]+$/g, ""))
        .filter(Boolean)
        .join("\n");
}

/**
 * 解析晋江 `app-cdn.jjwxc.net/androidapi/novelbasicinfo?novelId=` 纯净 UTF-8 JSON 响应。
 */
export function parseJjwxcAppCdnBasicInfo(
    jsonText: string,
    fallbackWorkId: string,
    capturedAt: number,
): NormalizedWorkDetail | null {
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
    const rawId = String(obj["novelId"] ?? fallbackWorkId).trim();
    const title = typeof obj["novelName"] === "string" ? decodeHtmlEntities(obj["novelName"]).trim() : "";
    if (!rawId || !title) {
        return null;
    }

    const authorRaw = typeof obj["authorName"] === "string" ? decodeHtmlEntities(obj["authorName"]).trim() : "";
    const novelClass = typeof obj["novelClass"] === "string" ? obj["novelClass"].trim() : "";
    const { genderChannel, mainCategory, subCategory } = parseJjwxcNovelClass(novelClass);

    const rawTags = typeof obj["novelTags"] === "string" ? obj["novelTags"] : "";
    const tags = rawTags
        .split(/[,，\s]+/)
        .map((t) => decodeHtmlEntities(t).trim())
        .filter(Boolean);

    const wordCount = parseJjwxcNumber(obj["novelSize"]);
    const chapterCount = parseJjwxcNumber(obj["novelChapterCount"] ?? obj["maxChapterId"]);
    const favorites = parseJjwxcNumber(obj["novelbefavoritedcount"]);
    const nutritionCount = parseJjwxcNumber(obj["nutrition_novel"]);
    const platformScorePts = parseJjwxcNumber(obj["novelScore"]);
    const commentCount = parseJjwxcNumber(obj["comment_count"]);
    const ratio = computeNutritionRatio(nutritionCount, favorites);

    const rawIntro =
        typeof obj["novelIntro"] === "string" && obj["novelIntro"].trim()
            ? obj["novelIntro"]
            : typeof obj["novelIntroShort"] === "string"
              ? obj["novelIntroShort"]
              : "";
    const introText = cleanJjwxcIntroHtml(rawIntro);

    const latestChapterTitle =
        typeof obj["renewChapterName"] === "string" && obj["renewChapterName"].trim()
            ? decodeHtmlEntities(obj["renewChapterName"]).trim()
            : null;
    const latestPublishedAt =
        typeof obj["renewDate"] === "string" ? parseJjwxcTimestamp(obj["renewDate"]) : null;

    const coverUrl =
        typeof obj["novelCover"] === "string"
            ? obj["novelCover"].trim()
            : typeof obj["originalCover"] === "string"
              ? obj["originalCover"].trim()
              : "";

    const isLocked = String(obj["islock"] ?? "0") !== "0";
    const workUid = `jjwxc:${rawId}`;

    const extraMetrics: ExtraMetricsRecord = {
        novel_class: novelClass || null,
        comment_count: commentCount,
        nutrition_to_favorites_ratio: ratio,
        is_locked: isLocked,
        author_id: typeof obj["authorId"] === "string" ? obj["authorId"] : null,
        protagonist: typeof obj["protagonist"] === "string" ? obj["protagonist"] : null,
        mainview: typeof obj["mainview"] === "string" ? obj["mainview"] : null,
    };

    return {
        workUid,
        platform: "jjwxc",
        platformWorkId: rawId,
        canonicalWorkId: workUid,
        title,
        authorRaw,
        authorNorm: normalizeAuthorKey(authorRaw),
        genderChannel,
        mainCategory,
        subCategory,
        tags,
        stylelabDomain: null,
        serialStatus: mapJjwxcNovelStep(obj["novelStep"]),
        pricingMode: mapJjwxcPricingMode(obj["isVip"], obj["isPackage"]),
        isNonfictionFlag: detectNonfiction(title, introText, authorRaw),
        wordCount,
        chapterCount,
        latestChapterTitle,
        latestPublishedAt,
        introText,
        sourceUrl: `${JJWXC_ONEBOOK_BASE_URL}?novelid=${rawId}`,
        coverUrl,
        readCount: null,
        popularityHeat: null,
        favorites,
        monthlyTickets: null,
        totalRecommend: null,
        nutritionCount,
        platformScorePts,
        ratingScore: null,
        ratingCount: commentCount,
        extraMetrics,
        rightsScope: "private_local_research",
        allowOpenRelease: false,
        capturedAt,
    };
}

function extractItempropText(html: string, propName: string): string {
    const re = new RegExp(`itemprop=["']${propName}["'][^>]*>([\\s\\S]*?)<\\/(?:span|div|a|h1|td|b)>`, "i");
    const m = html.match(re);
    if (m?.[1] !== undefined) {
        return stripTagsToSingleLine(m[1]);
    }
    const simpleRe = new RegExp(`itemprop=["']${propName}["'][^>]*>([^<]*)<`, "i");
    const sm = html.match(simpleRe);
    return sm?.[1] !== undefined ? decodeHtmlEntities(sm[1]).trim() : "";
}

/**
 * 解析晋江 `onebook.php?novelid=` 详情与分卷章节目录（用作 app-cdn 回退通道及目录主通道）。
 */
export function parseJjwxcOnebookDetailAndTocHtml(
    html: string,
    workId: string,
    capturedAt: number,
): {
    readonly detail: NormalizedWorkDetail | null;
    readonly toc: FetchedTocPayload;
} {
    const workUid = `jjwxc:${workId}`;
    const title =
        extractItempropText(html, "articleSection") ||
        (() => {
            const m = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
            return m?.[1] ? stripTagsToSingleLine(m[1]) : "";
        })();

    const authorRaw =
        extractItempropText(html, "author") ||
        (() => {
            const m = html.match(/oneauthor\.php\?authorid=\d+[^>]*>([\s\S]*?)<\/a>/i);
            return m?.[1] ? stripTagsToSingleLine(m[1]) : "";
        })();

    const genreText = extractItempropText(html, "genre");
    const { genderChannel, mainCategory, subCategory } = parseJjwxcNovelClass(genreText);

    const statusRaw =
        extractItempropText(html, "updataStatus") ||
        (html.match(/文章进度[：:]\s*(连载|完结|暂停)/)?.[1] ?? "");

    const wordCount = parseJjwxcNumber(
        extractItempropText(html, "wordCount") || html.match(/全文字数[：:]\s*([\d,]+)\s*字/)?.[1],
    );
    const favorites = parseJjwxcNumber(
        extractItempropText(html, "collectedCount") || html.match(/当前被收藏数[：:]\s*([\d,]+)/)?.[1],
    );
    const nutritionCount = parseJjwxcNumber(
        extractItempropText(html, "nutritionCount") || html.match(/营养液数[：:]\s*([\d,]+)/)?.[1],
    );
    const platformScorePts = parseJjwxcNumber(
        extractItempropText(html, "scoreCount") || html.match(/作品积分[：:]\s*([\d,亿万.]+)/)?.[1],
    );
    const commentCount = parseJjwxcNumber(
        extractItempropText(html, "reviewCount") || html.match(/总书评数[：:]\s*([\d,]+)/)?.[1],
    );

    const introMatch = html.match(/<div[^>]+id=["']novelintro["'][^>]*>([\s\S]*?)<\/div>/i);
    const introText = introMatch?.[1]
        ? cleanJjwxcIntroHtml(introMatch[1])
        : extractItempropText(html, "description");

    const tagMatches = [...html.matchAll(/class=["'][^"']*smallreadbody[^"']*["'][\s\S]*?内容标签[：:]([\s\S]*?)(?:<br|<\/div)/gi)];
    const tags: string[] = [];
    if (tagMatches[0]?.[1]) {
        for (const aMatch of tagMatches[0][1].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)) {
            if (aMatch[1]) {
                const t = stripTagsToSingleLine(aMatch[1]);
                if (t && !tags.includes(t)) tags.push(t);
            }
        }
    }

    const coverMatch = html.match(/<img[^>]+class=["'][^"']*noveldefaultimage[^"']*["'][^>]+src=["']([^"']+)["']/i);
    const coverUrl = coverMatch?.[1]?.trim() ?? "";

    // 提取分卷章节目录表格行
    const chapters: NormalizedChapterTocItem[] = [];
    let currentVolume = "";
    let hasAnyVip = false;
    let hasAnyFree = false;

    const trRe = /<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi;
    let trMatch: RegExpExecArray | null;
    while ((trMatch = trRe.exec(html)) !== null) {
        const trAttrs = trMatch[1] ?? "";
        const trInner = trMatch[2] ?? "";

        const volMatch = trInner.match(/<b\b[^>]*class=["'][^"']*volumnfont[^"']*["'][^>]*>([\s\S]*?)<\/b>/i);
        if (volMatch?.[1]) {
            currentVolume = stripTagsToSingleLine(volMatch[1]);
            continue;
        }

        const isChapterRow =
            /itemprop=["']chapter["']/i.test(trAttrs) ||
            /itemprop=["']chapter["']/i.test(trInner) ||
            /chapterid=\d+/i.test(trInner) ||
            /clickchapterid=/i.test(trInner) ||
            /\[锁\]/.test(trInner);

        if (!isChapterRow) continue;

        const tdMatches = [...trInner.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => x[1] ?? "");
        if (tdMatches.length < 3) continue;

        const rawIndexNum = parseJjwxcNumber(stripTagsToSingleLine(tdMatches[0] ?? ""));
        const titleCell = tdMatches[1] ?? "";
        const summaryCell = tdMatches[2] ?? "";
        const wordsCell = tdMatches[3] ?? "";
        const dateCell = tdMatches[5] ?? tdMatches[4] ?? "";

        const chapIdMatch =
            titleCell.match(/chapterid=(\d+)/i) ??
            titleCell.match(/clickchapterid=["']?(\d+)/i) ??
            trInner.match(/data-chapterid=["']?(\d+)/i);

        const isLocked = /\[锁\]|章节已锁/.test(stripTagsToSingleLine(titleCell));
        const isVip = /\[VIP\]|onebook_vip\.php|vipchapter/i.test(titleCell);
        if (isVip) hasAnyVip = true;
        else hasAnyFree = true;

        const chapterId = chapIdMatch?.[1] ?? (rawIndexNum !== null ? String(rawIndexNum) : "");
        if (!chapterId) continue;

        const anchorMatch = titleCell.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
        const chapterTitle = anchorMatch?.[1]
            ? stripTagsToSingleLine(anchorMatch[1])
            : stripTagsToSingleLine(titleCell).replace(/\s*\[(?:VIP|锁)\]\s*/gi, "").trim();
        if (!chapterTitle) continue;

        const chapterIndex = rawIndexNum ?? chapters.length + 1;
        const wordCountReported = parseJjwxcNumber(stripTagsToSingleLine(wordsCell));
        const publishedAt = parseJjwxcTimestamp(stripTagsToSingleLine(dateCell));
        const summary = stripTagsToSingleLine(summaryCell);

        chapters.push({
            workUid,
            chapterId,
            volumeName: currentVolume,
            chapterIndex,
            chapterTitle,
            isVip,
            isLocked,
            publishedAt,
            wordCountReported,
            chapterCommentCount: null,
            ...(summary ? { summary } : {}),
        });
    }

    const pricingMode: PricingMode =
        hasAnyVip && hasAnyFree ? "mixed" : hasAnyVip ? "vip" : chapters.length > 0 ? "free" : "unknown";

    const latestChap = chapters.length > 0 ? chapters[chapters.length - 1] : undefined;
    const ratio = computeNutritionRatio(nutritionCount, favorites);

    const detail: NormalizedWorkDetail | null = title
        ? {
              workUid,
              platform: "jjwxc",
              platformWorkId: workId,
              canonicalWorkId: workUid,
              title,
              authorRaw,
              authorNorm: normalizeAuthorKey(authorRaw),
              genderChannel,
              mainCategory,
              subCategory,
              tags,
              stylelabDomain: null,
              serialStatus: mapJjwxcNovelStep(statusRaw),
              pricingMode,
              isNonfictionFlag: detectNonfiction(title, introText, authorRaw),
              wordCount,
              chapterCount: chapters.length > 0 ? chapters.length : null,
              latestChapterTitle: latestChap?.chapterTitle ?? null,
              latestPublishedAt: latestChap?.publishedAt ?? null,
              introText,
              sourceUrl: `${JJWXC_ONEBOOK_BASE_URL}?novelid=${workId}`,
              coverUrl,
              readCount: null,
              popularityHeat: null,
              favorites,
              monthlyTickets: null,
              totalRecommend: null,
              nutritionCount,
              platformScorePts,
              ratingScore: null,
              ratingCount: commentCount,
              extraMetrics: {
                  novel_class: genreText || null,
                  comment_count: commentCount,
                  nutrition_to_favorites_ratio: ratio,
              },
              rightsScope: "private_local_research",
              allowOpenRelease: false,
              capturedAt,
          }
        : null;

    return {
        detail,
        toc: {
            workUid,
            platform: "jjwxc",
            platformWorkId: workId,
            capturedAt,
            chapters,
        },
    };
}

/** 判断单段文本是否包含人物对话引号（直角引号「」『』或中文弯引号“”或英文双引号） */
export function hasDialogueQuotes(paragraphText: string): boolean {
    return /“[^”]+”|「[^」]+」|『[^』]+』|"[^"\n]+"/.test(paragraphText);
}

/**
 * 判断章节是否为请假条 / 纯感言 / 锁章说明单章（提案第 4.6 节）。
 */
export function detectIsAuthorNoteOnly(
    chapterTitle: string,
    bodyCharCount: number,
    authorPsText: string | null,
    isLocked: boolean,
): boolean {
    if (isLocked && bodyCharCount < 300) {
        return true;
    }
    const noteTitlePattern = /(?:请假|假条|感言|通知|推迟|延更|停更|更新说明|完结感言|上架感言|公告|致歉)/;
    if (bodyCharCount < 300 && noteTitlePattern.test(chapterTitle)) {
        return true;
    }
    if (bodyCharCount === 0 && authorPsText !== null && authorPsText.length > 0) {
        return true;
    }
    if (bodyCharCount < 120 && authorPsText !== null && authorPsText.length >= bodyCharCount * 2) {
        return true;
    }
    return false;
}

/**
 * 从清洗后的段落字符串列表构建与 `radar_chapter_paragraphs` 严格对齐的段落锚点结构。
 * 严格保留原始引号与段落边界，保证 `bodyText.slice(p.charStart, p.charEnd) === p.text`。
 */
export function buildStructuredChapterParagraphs(
    workUid: string,
    chapterId: string,
    rawParagraphs: readonly string[],
    nativeParaIds?: readonly (string | null | undefined)[],
): {
    readonly bodyText: string;
    readonly paragraphs: readonly NormalizedChapterParagraph[];
    readonly contentSha256: string;
} {
    const paragraphs: NormalizedChapterParagraph[] = [];
    let offset = 0;

    for (let idx = 0; idx < rawParagraphs.length; idx++) {
        const text = rawParagraphs[idx]!;
        if (idx > 0) {
            offset += 1; // 段落间单个 '\n' 分隔符
        }
        const paraSha256 = computeSha256Hex(text);
        const nativeId = nativeParaIds?.[idx];
        const paraId =
            typeof nativeId === "string" && nativeId.trim().length > 0
                ? nativeId.trim()
                : `p_${idx}_${paraSha256.slice(0, 8)}`;
        const charStart = offset;
        const charEnd = offset + text.length;
        offset = charEnd;

        paragraphs.push({
            workUid,
            chapterId,
            paraIndex: idx,
            paraId,
            charStart,
            charEnd,
            paraCharLen: text.length,
            isDialogue: hasDialogueQuotes(text),
            text,
            paraSha256,
        });
    }

    const bodyText = rawParagraphs.join("\n");
    const contentSha256 = computeSha256Hex(bodyText);
    return { bodyText, paragraphs, contentSha256 };
}

/**
 * 查找 HTML 中某个起始标签对应的匹配闭合标签位置（处理同标签嵌套，如 `#noveltext` 内嵌子 `<div>`）。
 */
function extractBalancedElementInnerHtml(
    html: string,
    openTagRegex: RegExp,
): { readonly fullMatch: string; readonly innerHtml: string; readonly tagName: string } | null {
    const openMatch = openTagRegex.exec(html);
    if (!openMatch || openMatch[1] === undefined) return null;
    const tagName = openMatch[1].toLowerCase();
    const contentStart = openMatch.index + openMatch[0].length;
    const tokenRe = new RegExp(`<(\\/?)${tagName}\\b[^>]*>`, "gi");
    tokenRe.lastIndex = contentStart;

    let depth = 1;
    let tok: RegExpExecArray | null;
    while ((tok = tokenRe.exec(html)) !== null) {
        const isClosing = tok[1] === "/";
        const fullTag = tok[0];
        const selfClosing = !isClosing && /\/>$/.test(fullTag);
        if (isClosing) {
            depth--;
            if (depth === 0) {
                return {
                    fullMatch: html.slice(openMatch.index, tok.index + fullTag.length),
                    innerHtml: html.slice(contentStart, tok.index),
                    tagName,
                };
            }
        } else if (!selfClosing) {
            depth++;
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
): { readonly strippedHtml: string; readonly extractedBlocks: readonly string[] } {
    let current = html;
    const extractedBlocks: string[] = [];
    const openRe = new RegExp(
        `<([a-zA-Z][\\w-]*)\\b[^>]*class\\s*=\\s*["'][^"']*\\b${className}\\b[^"']*["'][^>]*>`,
        "i",
    );

    for (let guard = 0; guard < 32; guard++) {
        openRe.lastIndex = 0;
        const found = extractBalancedElementInnerHtml(current, openRe);
        if (!found) break;
        extractedBlocks.push(found.innerHtml);
        current = current.replace(found.fullMatch, "\n");
    }
    return { strippedHtml: current, extractedBlocks };
}

export type ParsedJjwxcChapterOutcome =
    | {
          readonly kind: "ok";
          readonly chapter: FetchedChapterPayload;
      }
    | {
          readonly kind: "auth_required" | "captcha" | "schema_drift";
          readonly message: string;
      };

/**
 * 解析晋江 `onebook.php?novelid=X&chapterid=Y` 免费章节 HTML：
 * - 物理摘除 `.readsmall`（提取为独立的 `authorPsText`，绝不混入 `bodyText`）；
 * - 去除 `#noveltext` 内站方提示脚本、防盗水印与标题块；
 * - 100% 原样保留段落换行与「」/『』/“”/‘’原始引号字符；
 * - 识别锁章（`isLocked`）与请假/感言单章（`isAuthorNoteOnly`）。
 */
export function parseJjwxcChapterHtml(
    html: string,
    params: {
        readonly workId: string;
        readonly chapterId: string;
        readonly chapterIndex?: number;
        readonly volumeName?: string;
        readonly isVip?: boolean;
        readonly acquisitionMode: AcquisitionMode;
        readonly capturedAt: number;
    },
): ParsedJjwxcChapterOutcome {
    const workUid = `jjwxc:${params.workId}`;
    const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
    if (/安全验证|人机验证|滑动验证/.test(titleTag)) {
        return { kind: "captcha", message: "JJWXC chapter hit captcha challenge" };
    }

    // 1. 提取整页中的 .readsmall（作者有话说），无论它嵌在 #noveltext 内还是紧随其后
    const { strippedHtml: htmlWithoutReadsmall, extractedBlocks: readsmallBlocks } =
        removeAllBalancedByClass(html, "readsmall");

    const authorNotes: string[] = [];
    for (const rawBlock of readsmallBlocks) {
        const cleanedNote = decodeHtmlEntities(
            rawBlock
                .replace(/<script[\s\S]*?<\/script>/gi, "")
                .replace(/<style[\s\S]*?<\/style>/gi, "")
                .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
                .replace(/<hr\b[^>]*\/?>/gi, "\n")
                .replace(/<br\b[^>]*\/?>/gi, "\n")
                .replace(/<\/(?:p|div)>/gi, "\n")
                .replace(/<[^>]*>/g, ""),
        )
            .replace(/^\s*作者有话(?:要)?说\s*[：:]?\s*/u, "")
            .split(/\r?\n/)
            .map((line) => line.replace(/^[\s\u3000]+|[\s\u3000]+$/g, ""))
            .filter(Boolean)
            .join("\n");
        if (cleanedNote) {
            authorNotes.push(cleanedNote);
        }
    }
    const authorPsText = authorNotes.length > 0 ? authorNotes.join("\n") : null;

    // 2. 定位 #noveltext 或 class="noveltext" 容器
    const novelBox =
        extractBalancedElementInnerHtml(
            htmlWithoutReadsmall,
            /<([a-zA-Z][\w-]*)\b[^>]*id\s*=\s*["']noveltext["'][^>]*>/i,
        ) ??
        extractBalancedElementInnerHtml(
            htmlWithoutReadsmall,
            /<([a-zA-Z][\w-]*)\b[^>]*class\s*=\s*["'][^"']*\bnoveltext\b[^"']*["'][^>]*>/i,
        );

    const strippedPageText = stripTagsToSingleLine(htmlWithoutReadsmall);
    const isLockedHint = /章节已被锁定|作者锁定了本章节|本章节已被锁定|网审锁定|\[锁\]/.test(strippedPageText);
    const isVipAuthGate =
        /本章节为VIP章节|请登录晋江|购买VIP章节|onebook_vip\.php|请先登录后阅读/i.test(htmlWithoutReadsmall);

    if (!novelBox) {
        if (isVipAuthGate) {
            return {
                kind: "auth_required",
                message: `JJWXC chapter ${params.chapterId} is VIP-gated and requires authenticated CDP session`,
            };
        }
        if (isLockedHint) {
            const chapterTitle =
                html.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i)?.[1]
                    ? stripTagsToSingleLine(html.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i)![1]!)
                    : `第${params.chapterIndex ?? params.chapterId}章`;
            const emptyBuilt = buildStructuredChapterParagraphs(workUid, params.chapterId, []);
            return {
                kind: "ok",
                chapter: {
                    workUid,
                    platform: "jjwxc",
                    platformWorkId: params.workId,
                    chapterId: params.chapterId,
                    volumeName: params.volumeName ?? "",
                    chapterIndex: params.chapterIndex ?? 1,
                    chapterTitle,
                    isVip: Boolean(params.isVip),
                    isLocked: true,
                    publishedAt: null,
                    wordCountReported: 0,
                    bodyText: emptyBuilt.bodyText,
                    authorPsText,
                    isAuthorNoteOnly: true,
                    charCount: 0,
                    paragraphCount: 0,
                    chapterCommentCount: null,
                    contentSha256: emptyBuilt.contentSha256,
                    paragraphs: emptyBuilt.paragraphs,
                    acquisitionMode: params.acquisitionMode,
                    capturedAt: params.capturedAt,
                },
            };
        }
        return {
            kind: "schema_drift",
            message: `Missing #noveltext container in JJWXC chapter ${params.chapterId}`,
        };
    }

    // 3. 提取章节标题（h2）并从正文中移除标题、脚本、站方防盗水印、书签按钮区
    const h2Match =
        novelBox.innerHtml.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i) ??
        htmlWithoutReadsmall.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const chapterTitle = h2Match?.[1]
        ? stripTagsToSingleLine(h2Match[1])
        : `第${params.chapterIndex ?? params.chapterId}章`;

    const cleanedNovelHtml = novelBox.innerHtml
        .replace(/<script[\s\S]*?<\/script>/gi, "\n")
        .replace(/<style[\s\S]*?<\/style>/gi, "\n")
        .replace(/<!--[\s\S]*?(?:-->|$)/g, "\n")
        .replace(/<h2[^>]*>[\s\S]*?<\/h2>/gi, "\n")
        // 移除站方灰色随机水印 <font color='#cccccc'>...</font> 及书签浮层
        .replace(/<font\b[^>]*color\s*=\s*["']?#(?:ccc|cccccc|eee|eeeeee|fff|ffffff)["']?[^>]*>[\s\S]*?<\/font>/gi, "")
        .replace(/<div\b[^>]*id\s*=\s*["']?favoriteshow[^"'>\s]*["']?[^>]*>[\s\S]*?<\/div>/gi, "\n")
        .replace(/<div\b[^>]*align\s*=\s*["']?right["']?[^>]*>\s*<a[^>]*>插入书签<\/a>[\s\S]*?<\/div>/gi, "\n");

    // 转换换行标签后剥离剩余内联标签，解码实体但绝不改动任何原始引号字符（「」/“”）
    const rawBodyLines = decodeHtmlEntities(
        cleanedNovelHtml
            .replace(/<br\b[^>]*\/?>/gi, "\n")
            .replace(/<\/(?:p|div)>/gi, "\n")
            .replace(/<[^>]*>/g, ""),
    )
        .split(/\r?\n/)
        .map((line) => line.replace(/^[\s\u3000]+|[\s\u3000]+$/g, ""))
        .filter((line) => {
            if (!line) return false;
            if (/^晋江文学城独发[，,]?\s*请勿转载/.test(line)) return false;
            if (/^支持正版[，,]?\s*谢绝转载/.test(line)) return false;
            if (line === "插入书签" || line === "@无限好文，尽在晋江文学城") return false;
            return true;
        });

    if (rawBodyLines.length === 0 && isVipAuthGate) {
        return {
            kind: "auth_required",
            message: `JJWXC chapter ${params.chapterId} requires authenticated VIP purchase`,
        };
    }

    const isLocked =
        isLockedHint &&
        (rawBodyLines.length === 0 ||
            (rawBodyLines.length <= 2 && rawBodyLines.every((l) => /锁定/.test(l))));

    const effectiveLines = isLocked ? [] : rawBodyLines;
    const { bodyText, paragraphs, contentSha256 } = buildStructuredChapterParagraphs(
        workUid,
        params.chapterId,
        effectiveLines,
    );

    const wordCountMatch = htmlWithoutReadsmall.match(/本章字数[：:]?\s*(\d+)\s*字?/);
    const dateMatch = htmlWithoutReadsmall.match(/更新时间[：:]?\s*(20\d{2}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/);
    const commentTotalMatch = htmlWithoutReadsmall.match(/共\s*(\d+)\s*条评论/);

    const charCount = bodyText.length;
    const isAuthorNoteOnly = detectIsAuthorNoteOnly(chapterTitle, charCount, authorPsText, isLocked);

    return {
        kind: "ok",
        chapter: {
            workUid,
            platform: "jjwxc",
            platformWorkId: params.workId,
            chapterId: params.chapterId,
            volumeName: params.volumeName ?? "",
            chapterIndex: params.chapterIndex ?? 1,
            chapterTitle,
            isVip: Boolean(params.isVip),
            isLocked,
            publishedAt: dateMatch?.[1] ? parseJjwxcTimestamp(dateMatch[1]) : null,
            wordCountReported: wordCountMatch?.[1] ? parseJjwxcNumber(wordCountMatch[1]) : null,
            bodyText,
            authorPsText,
            isAuthorNoteOnly,
            charCount,
            paragraphCount: paragraphs.length,
            chapterCommentCount: commentTotalMatch?.[1] ? parseJjwxcNumber(commentTotalMatch[1]) : null,
            contentSha256,
            paragraphs,
            acquisitionMode: params.acquisitionMode,
            capturedAt: params.capturedAt,
        },
    };
}

function mapJjwxcRatingSentiment(rating: number | null): SentimentBucket | null {
    if (rating === null) return null;
    if (rating > 0) return "positive";
    if (rating === 0) return "mixed";
    return "negative";
}

export interface ParsedJjwxcCommentsResult {
    readonly totalCount: number | null;
    readonly hasMore: boolean;
    readonly comments: readonly NormalizedRedactedComment[];
}

/**
 * 解析晋江 `onebook.php` 书评区与单章章评楼 HTML，对接零 PII 脱敏器：
 * - 提取所评章节号（`chapterId` / `extraMeta.chapterNumber`）与营养液浇灌瓶数（`extraMeta.nutritionBottles`）；
 * - 提取晋江打分（2 / 0 / -2）并映射 `sentimentBucket`；
 * - 丢弃一切网友昵称与 UID，所有 `@昵称` 与联系方式在输出前已完成脱敏。
 */
export function parseJjwxcCommentsHtml(
    html: string,
    params: {
        readonly workId: string;
        readonly defaultChapterId: string | null;
        readonly targetKind: Extract<CommentTargetKind, "chapter" | "book_review">;
        readonly capturedAt: number;
        readonly redactor?: CommentPiiRedactor;
        readonly localSalt?: string | Uint8Array;
    },
): ParsedJjwxcCommentsResult {
    const workUid = `jjwxc:${params.workId}`;
    const redactor = params.redactor ?? createJjwxcDefaultRedactor(params.localSalt);

    const rawBlocks: Array<{ rawId: string; blockHtml: string }> = [];
    // 优先按晋江标准评论楼容器切分（id="comment_12345" 或 class="readtd"）
    const commentStartRe =
        /<(?:div|table)\b[^>]*(?:id\s*=\s*["']comment_(\d+)["']|data-commentid\s*=\s*["'](\d+)["']|class\s*=\s*["'][^"']*\breadtd\b[^"']*["'])[^>]*>/gi;
    const starts: Array<{ index: number; rawId: string }> = [];
    let sm: RegExpExecArray | null;
    while ((sm = commentStartRe.exec(html)) !== null) {
        const idFromAttr = sm[1] ?? sm[2] ?? "";
        starts.push({ index: sm.index, rawId: idFromAttr });
    }

    for (let i = 0; i < starts.length; i++) {
        const cur = starts[i]!;
        const nextIdx = i + 1 < starts.length ? starts[i + 1]!.index : html.length;
        const slice = html.slice(cur.index, nextIdx);
        const innerIdMatch =
            cur.rawId ||
            slice.match(/commentbody_(\d+)/i)?.[1] ||
            slice.match(/comment_(\d+)/i)?.[1] ||
            `auto_${i}`;
        rawBlocks.push({ rawId: innerIdMatch, blockHtml: slice });
    }

    const rawParsed: Array<{
        comment: NormalizedRedactedComment;
        likeCount: number;
        replyCount: number;
    }> = [];
    const seenHashes = new Set<string>();

    for (const { rawId, blockHtml } of rawBlocks) {
        const bodyMatch =
            extractBalancedElementInnerHtml(
                blockHtml,
                /<([a-zA-Z][\w-]*)\b[^>]*id\s*=\s*["']commentbody_\d+["'][^>]*>/i,
            ) ??
            extractBalancedElementInnerHtml(
                blockHtml,
                /<([a-zA-Z][\w-]*)\b[^>]*class\s*=\s*["'][^"']*\b(?:commentbody|comment-content)\b[^"']*["'][^>]*>/i,
            );
        if (!bodyMatch) continue;

        const bodyWithoutAuthorReply = removeAllBalancedByClass(bodyMatch.innerHtml, "authorreply").strippedHtml;
        const rawCommentText = cleanJjwxcIntroHtml(bodyWithoutAuthorReply);
        if (!rawCommentText) continue;

        const flatMeta = stripTagsToSingleLine(blockHtml);
        const scoreMatch = flatMeta.match(/打分[：:]\s*(-?\d+)/);
        const timeMatch = flatMeta.match(/发表时间[：:]\s*(20\d{2}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}:\d{2})?)/);
        const chapMatch = flatMeta.match(/所评章节[：:]\s*(\d+)/);
        const nutMatch = flatMeta.match(/(?:营养液\s*[+＋]?\s*|灌溉营养液\s*)(\d+)\s*瓶?/);
        const likeMatch = flatMeta.match(/(?:赞同?|点赞)\s*[(（[]?\s*(\d+)/);
        const replyMatch = flatMeta.match(/回复\s*[(（[]?\s*(\d+)/);
        const replyDomCount = (blockHtml.match(/class\s*=\s*["'][^"']*\b(?:replyitem|comment_reply)\b/gi) ?? []).length;

        const isAuthorReply =
            /class\s*=\s*["'][^"']*\b(?:authorreply|author-reply)\b/i.test(blockHtml) ||
            /作者(?:大人)?回复[：:]/.test(flatMeta);

        const rating = scoreMatch?.[1] !== undefined ? Number.parseInt(scoreMatch[1], 10) : null;
        const chapterNumber = chapMatch?.[1] ?? params.defaultChapterId;
        const nutritionBottles = nutMatch?.[1] !== undefined ? Number.parseInt(nutMatch[1], 10) : null;
        const likeCount = likeMatch?.[1] !== undefined ? Number.parseInt(likeMatch[1], 10) : 0;
        const replyCount = replyMatch?.[1] !== undefined ? Number.parseInt(replyMatch[1], 10) : replyDomCount;

        const redacted = redactor.redact({
            platform: "jjwxc",
            rawCommentId: rawId,
            rawText: rawCommentText,
            rawCreatedAt: timeMatch?.[1] ?? null,
        });

        if (seenHashes.has(redacted.commentUidHash)) {
            continue;
        }
        seenHashes.add(redacted.commentUidHash);

        const extraMeta: ExtraMetricsRecord = {
            ...(chapterNumber !== null ? { chapterNumber } : {}),
            ...(nutritionBottles !== null ? { nutritionBottles } : {}),
        };

        rawParsed.push({
            likeCount,
            replyCount,
            comment: {
                commentUidHash: redacted.commentUidHash,
                workUid,
                targetKind: params.targetKind,
                chapterId: params.targetKind === "chapter" ? chapterNumber : chapterNumber,
                paraIndex: null,
                sampleBucket: "recent",
                textRedacted: redacted.textRedacted,
                likeCount,
                replyCount,
                isAuthorReply,
                rating: params.targetKind === "book_review" || rating !== null ? rating : null,
                sentimentBucket: mapJjwxcRatingSentiment(rating),
                readerProgressChapters:
                    params.targetKind === "book_review" && chapterNumber !== null && /^\d+$/.test(chapterNumber)
                        ? Number.parseInt(chapterNumber, 10)
                        : null,
                createdAtBucket: redacted.createdAtBucket,
                capturedAt: params.capturedAt,
                ...(Object.keys(extraMeta).length > 0 ? { extraMeta } : {}),
            },
        });
    }

    // 标注 sampleBucket：优先识别“高回复而点赞比偏低/负分”的争议评，再取高赞 top_liked（提案第 4.6 节）
    const isControversialCandidate = (item: {
        readonly comment: NormalizedRedactedComment;
        readonly likeCount: number;
        readonly replyCount: number;
    }): boolean =>
        item.replyCount >= 3 &&
        (item.replyCount > item.likeCount * 2 ||
            (item.comment.rating !== null && item.comment.rating < 0));

    const controversialHashes = new Set(
        rawParsed
            .filter(isControversialCandidate)
            .sort((a, b) => b.replyCount - a.replyCount)
            .slice(0, 3)
            .map((x) => x.comment.commentUidHash),
    );
    const sortedByLikes = [...rawParsed].sort((a, b) => b.likeCount - a.likeCount);
    const topLikedHashes = new Set(
        sortedByLikes
            .filter((x) => !controversialHashes.has(x.comment.commentUidHash) && x.likeCount > 0)
            .slice(0, 10)
            .map((x) => x.comment.commentUidHash),
    );

    const comments: NormalizedRedactedComment[] = rawParsed.map(({ comment }) => ({
        ...comment,
        sampleBucket: topLikedHashes.has(comment.commentUidHash)
            ? "top_liked"
            : controversialHashes.has(comment.commentUidHash)
              ? "high_reply_controversial"
              : "recent",
    }));

    const totalCountMatch = html.match(/共\s*(\d+)\s*(?:条评论|篇长评)/);
    const totalCount = totalCountMatch?.[1] !== undefined ? Number.parseInt(totalCountMatch[1], 10) : null;
    const hasMore = /下一页/.test(html);

    return {
        totalCount,
        hasMore,
        comments,
    };
}
