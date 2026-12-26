/**
 * Mode C 手动快照导入解析器（radar.data-layer 输出 7）：
 * 支持三种免联网、零浏览器依赖的手动输入格式：
 * 1. 标准 JSON 快照（对象含 `entries`/`books` 或直接为条目数组）；
 * 2. `oh-story` 兼容的 `# {平台} · {榜单名}` Markdown 榜单文档；
 * 3. 用户从浏览器网页直接复制粘贴的纯文本榜单行（如 `1. 《玄鉴仙族》 季越人 仙侠 7.86万月票 671万字`）。
 */

import {createHash} from "node:crypto";

import {isValidPlatformId} from "../contracts";
import type {ExtraMetricsMap, FetchedBoardPayload, GenderChannel, NormalizedRankEntry, NormalizedWork, PlatformId, SerialStatus} from "../contracts";
import {RadarError} from "../errors";
import {containsCipherCodepoints, stripCipherCodepoints} from "../fonts/qidian-ttf";

export interface ManualSnapshotInput {
    readonly rawContent: string;
    readonly platform?: PlatformId;
    readonly boardId?: string;
    readonly snapshotDate?: string;
    readonly genderChannel?: GenderChannel;
    readonly primaryMetricKey?: string | null;
}

const PLATFORM_ALIAS_MAP: Readonly<Record<string, PlatformId>> = {
    番茄: "fanqie",
    番茄小说: "fanqie",
    fanqie: "fanqie",
    起点: "qidian",
    起点中文网: "qidian",
    qidian: "qidian",
    晋江: "jjwxc",
    晋江文学城: "jjwxc",
    jjwxc: "jjwxc",
    七猫: "qimao",
    七猫中文网: "qimao",
    qimao: "qimao",
    刺猬猫: "ciweimao",
    ciweimao: "ciweimao",
    菠萝包: "sfacg",
    sfacg: "sfacg",
};

export function normalizeAuthorName(rawAuthor: string): string {
    return stripCipherCodepoints(rawAuthor)
        .replace(/^(?:作者[:：]\s*)/u, "")
        .replace(/\s+(?:著|编著|撰)$/u, "")
        .trim()
        .toLowerCase();
}

export function deriveManualPlatformWorkId(title: string, authorNorm: string): string {
    const normTitle = title.trim().toLowerCase();
    const digest = createHash("sha256").update(`${normTitle}:${authorNorm}`).digest("hex").slice(0, 16);
    return `manual_${digest}`;
}

export function parseChineseCountNumber(raw: unknown): number | null {
    if (typeof raw === "number") {
        return Number.isFinite(raw) ? raw : null;
    }
    if (typeof raw !== "string") return null;
    const cleaned = raw.replace(/,/gu, "").trim();
    if (cleaned === "" || cleaned === "[待补]") return null;
    const match = /^([+-]?\d+(?:\.\d+)?)\s*(亿|万|千|w|k)?/iu.exec(cleaned);
    if (match === null) return null;
    const base = Number(match[1]);
    if (!Number.isFinite(base)) return null;
    const unit = (match[2] ?? "").toLowerCase();
    if (unit === "亿") return Math.round(base * 100_000_000);
    if (unit === "万" || unit === "w") return Math.round(base * 10_000);
    if (unit === "千" || unit === "k") return Math.round(base * 1_000);
    return base;
}

export function normalizeSerialStatus(raw: unknown): SerialStatus {
    if (typeof raw !== "string") return "unknown";
    const s = raw.trim().toLowerCase();
    if (s === "ongoing" || s.includes("连载")) return "ongoing";
    if (s === "completed" || s.includes("完结") || s.includes("完本")) return "completed";
    if (s === "hiatus" || s.includes("断更") || s.includes("暂停")) return "hiatus";
    return "unknown";
}

export function formatLocalDateStamp(date: Date = new Date(), timeZone?: string): string {
    const formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    });
    const parts = formatter.formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value ?? String(date.getFullYear());
    const m = parts.find((p) => p.type === "month")?.value ?? String(date.getMonth() + 1).padStart(2, "0");
    const d = parts.find((p) => p.type === "day")?.value ?? String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export function parseManualSnapshot(input: ManualSnapshotInput): FetchedBoardPayload {
    const trimmed = input.rawContent.trim();
    if (trimmed === "") {
        throw new RadarError("invalid-snapshot", "manual snapshot content is empty");
    }

    const fallbackDate = input.snapshotDate ?? formatLocalDateStamp();
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(fallbackDate)) {
        throw new RadarError("invalid-snapshot", `invalid snapshotDate format: ${fallbackDate}`);
    }

    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        return parseJsonManualSnapshot(trimmed, input, fallbackDate);
    }

    if (/^#\s+.+·.+/mu.test(trimmed) || /^##\s+#?\d+\s+/mu.test(trimmed)) {
        return parseMarkdownManualSnapshot(trimmed, input, fallbackDate);
    }

    return parsePlainTextManualSnapshot(trimmed, input, fallbackDate);
}

interface CandidateEntry {
    readonly platformWorkId?: string;
    readonly title: string;
    readonly author?: string;
    readonly mainCategory?: string;
    readonly subCategory?: string;
    readonly tags?: readonly string[];
    readonly serialStatus?: SerialStatus;
    readonly wordCount?: number | null;
    readonly rankPos?: number;
    readonly primaryMetricKey?: string | null;
    readonly primaryMetricValue?: number | null;
    readonly metricRawText?: string | null;
    readonly intro?: string;
    readonly sourceUrl?: string | null;
    readonly subGenreKey?: string;
    readonly extraMetrics?: ExtraMetricsMap;
}

function buildNormalizedPayload(
    platform: PlatformId,
    boardId: string,
    snapshotDate: string,
    genderChannel: GenderChannel,
    defaultMetricKey: string | null,
    candidates: readonly CandidateEntry[],
): FetchedBoardPayload {
    if (!isValidPlatformId(platform)) {
        throw new RadarError("invalid-snapshot", `invalid platform identifier "${platform}" in manual snapshot`);
    }
    const entries: NormalizedRankEntry[] = [];
    for (let index = 0; index < candidates.length; index += 1) {
        const c = candidates[index]!;
        const rawTitle = c.title.trim();
        if (rawTitle === "") continue;
        if (containsCipherCodepoints(rawTitle)) {
            throw new RadarError("invalid-snapshot", "manual snapshot contains undecoded PUA/cipher characters in title");
        }
        const authorRaw = stripCipherCodepoints(c.author ?? "");
        const authorNorm = normalizeAuthorName(authorRaw);
        const platformWorkId = (c.platformWorkId?.trim() || "") !== ""
            ? c.platformWorkId!.trim().slice(0, 128)
            : deriveManualPlatformWorkId(rawTitle, authorNorm);
        const workUid = `${platform}:${platformWorkId}`;
        const primaryMetricKey = c.primaryMetricKey !== undefined ? c.primaryMetricKey : defaultMetricKey;
        const primaryMetricValue = c.primaryMetricValue ?? null;

        const extraMetrics: Record<string, number | string | boolean | null> = {...c.extraMetrics};
        if (primaryMetricKey !== null && primaryMetricValue !== null && extraMetrics[primaryMetricKey] === undefined) {
            extraMetrics[primaryMetricKey] = primaryMetricValue;
        }

        const work: NormalizedWork = {
            workUid,
            platform,
            platformWorkId,
            canonicalWorkId: workUid,
            title: rawTitle.slice(0, 200),
            authorRaw: authorRaw.slice(0, 120),
            authorNorm: authorNorm.slice(0, 120),
            genderChannel,
            mainCategory: stripCipherCodepoints(c.mainCategory ?? "").slice(0, 80),
            subCategory: stripCipherCodepoints(c.subCategory ?? "").slice(0, 80),
            tags: (c.tags ?? []).map((t) => stripCipherCodepoints(t)).filter((t) => t.length > 0).slice(0, 24),
            stylelabDomain: null,
            serialStatus: c.serialStatus ?? "unknown",
            wordCount: c.wordCount ?? null,
            chapterCount: null,
            introText: stripCipherCodepoints(c.intro ?? "").slice(0, 2000),
            coverUrl: null,
            sourceUrl: c.sourceUrl ?? null,
            latestChapterTitle: null,
            latestUpdatedAt: null,
            extraMetrics,
        };

        entries.push({
            work,
            boardId,
            subGenreKey: (c.subGenreKey ?? work.mainCategory) || "all",
            rankPos: c.rankPos !== undefined && c.rankPos >= 1 ? Math.trunc(c.rankPos) : entries.length + 1,
            primaryMetricKey,
            primaryMetricValue,
            metricRawText: c.metricRawText ?? null,
            extraMetrics,
        });
    }

    if (entries.length === 0) {
        throw new RadarError("invalid-snapshot", "manual snapshot did not yield any valid book entries");
    }

    return {boardId, platform, snapshotDate, entries, sourceUrl: null};
}

function parseJsonManualSnapshot(rawJson: string, input: ManualSnapshotInput, fallbackDate: string): FetchedBoardPayload {
    let parsed: unknown;
    try {
        parsed = JSON.parse(rawJson);
    } catch (err) {
        throw new RadarError("invalid-snapshot", `invalid JSON in manual snapshot: ${err instanceof Error ? err.message : String(err)}`);
    }

    const rootObj = !Array.isArray(parsed) && typeof parsed === "object" && parsed !== null
        ? (parsed as Record<string, unknown>)
        : null;
    const rawList = Array.isArray(parsed)
        ? parsed
        : Array.isArray(rootObj?.entries)
            ? rootObj.entries
            : Array.isArray(rootObj?.books)
                ? rootObj.books
                : null;

    if (rawList === null) {
        throw new RadarError("invalid-snapshot", "JSON snapshot must be an array or an object with entries/books array");
    }

    const platformRaw = typeof rootObj?.platform === "string" ? rootObj.platform : input.platform;
    const platform = platformRaw !== undefined ? (PLATFORM_ALIAS_MAP[platformRaw] ?? platformRaw) : undefined;
    if (platform === undefined || !isValidPlatformId(platform)) {
        throw new RadarError("invalid-snapshot", "JSON snapshot requires a valid platform identifier");
    }
    const boardId = (typeof rootObj?.boardId === "string" && rootObj.boardId.trim() !== "")
        ? rootObj.boardId.trim()
        : (input.boardId ?? `${platform}:manual`);
    const snapshotDate = (typeof rootObj?.snapshotDate === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(rootObj.snapshotDate))
        ? rootObj.snapshotDate
        : fallbackDate;

    const candidates: CandidateEntry[] = [];
    for (const item of rawList) {
        if (typeof item !== "object" || item === null) continue;
        const row = item as Record<string, unknown>;
        const title = String(row.title ?? row.bookName ?? row.bName ?? "").trim();
        if (title === "") continue;
        const idVal = row.platformWorkId ?? row.bookid ?? row.bookId ?? row.bid ?? "";
        const rawHeat = row.primaryMetricValue ?? row.reads ?? row.readCount ?? row.read_count ?? row.rankValue ?? row.heat;
        const rawWords = row.wordCount ?? row.words ?? row.wordNumber ?? row.cnt;
        const rawExtra = typeof row.extraMetrics === "object" && row.extraMetrics !== null && !Array.isArray(row.extraMetrics)
            ? (row.extraMetrics as Record<string, unknown>)
            : {};
        const extraMetrics: Record<string, number | string | boolean | null> = {};
        for (const [k, v] of Object.entries(rawExtra)) {
            if (v === null || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.length <= 200)) {
                extraMetrics[k] = v;
            }
        }

        candidates.push({
            platformWorkId: String(idVal).trim() || undefined,
            title,
            author: String(row.author ?? row.authorRaw ?? row.bAuth ?? "").trim(),
            mainCategory: String(row.mainCategory ?? row.category ?? row.genre ?? row.cat ?? "").trim(),
            subCategory: String(row.subCategory ?? row.subGenre ?? row.subCat ?? "").trim(),
            tags: Array.isArray(row.tags) ? row.tags.filter((t): t is string => typeof t === "string") : [],
            serialStatus: normalizeSerialStatus(row.serialStatus ?? row.status),
            wordCount: parseChineseCountNumber(rawWords),
            rankPos: typeof row.rankPos === "number" ? row.rankPos : typeof row.rank === "number" ? row.rank : undefined,
            primaryMetricKey: typeof row.primaryMetricKey === "string" ? row.primaryMetricKey : input.primaryMetricKey,
            primaryMetricValue: parseChineseCountNumber(rawHeat),
            metricRawText: rawHeat !== undefined && rawHeat !== null ? String(rawHeat) : null,
            intro: String(row.introText ?? row.intro ?? row.abstract ?? row.desc ?? "").trim(),
            sourceUrl: typeof row.sourceUrl === "string" ? row.sourceUrl : typeof row.url === "string" ? row.url : null,
            subGenreKey: typeof row.subGenreKey === "string" ? row.subGenreKey : undefined,
            extraMetrics,
        });
    }

    return buildNormalizedPayload(
        platform,
        boardId,
        snapshotDate,
        input.genderChannel ?? "mixed",
        input.primaryMetricKey ?? defaultPrimaryMetricForPlatform(platform),
        candidates,
    );
}

function parseMarkdownManualSnapshot(markdown: string, input: ManualSnapshotInput, fallbackDate: string): FetchedBoardPayload {
    const headerMatch = /^#\s+([^·\n]+?)·([^\n]+)$/mu.exec(markdown);
    const rawPlatformLabel = headerMatch?.[1]?.trim() ?? "";
    const rawBoardLabel = headerMatch?.[2]?.trim() ?? "";
    const resolvedPlatform = input.platform ?? PLATFORM_ALIAS_MAP[rawPlatformLabel] ?? rawPlatformLabel.toLowerCase();
    if (!isValidPlatformId(resolvedPlatform)) {
        throw new RadarError("invalid-snapshot", `cannot determine valid platform from Markdown header "${rawPlatformLabel}"`);
    }
    const boardId = input.boardId ?? `${resolvedPlatform}:${slugifyBoardLabel(rawBoardLabel || "manual")}`;

    const sections = markdown.split(/^##\s+/mu).slice(1);
    const candidates: CandidateEntry[] = [];
    for (const sec of sections) {
        const lines = sec.split(/\r?\n/u);
        const heading = (lines[0] ?? "").trim();
        const headingMatch = /^#?(\d+)\s+(.+)$/u.exec(heading);
        const rankPos = headingMatch !== null ? Number(headingMatch[1]) : undefined;
        const title = (headingMatch !== null ? headingMatch[2]! : heading).trim();
        if (title === "") continue;

        let author = "";
        let mainCategory = "";
        let subCategory = "";
        let serialStatus: SerialStatus = "unknown";
        let wordCount: number | null = null;
        let primaryValue: number | null = null;
        let metricRawText: string | null = null;
        let sourceUrl: string | null = null;
        let platformWorkId: string | undefined;
        let tags: string[] = [];
        const introLines: string[] = [];
        const extraMetrics: Record<string, number | string | boolean | null> = {};

        for (const rawLine of lines.slice(1)) {
            const line = rawLine.trim();
            if (line === "" || line === "---") continue;
            if (line.startsWith("*") && line.endsWith("*") && !line.startsWith("**")) {
                const parts = line.slice(1, -1).split("·").map((p) => p.trim()).filter(Boolean);
                if (parts[0] !== undefined) author = parts[0];
                if (parts[1] !== undefined) mainCategory = parts[1];
                if (parts.length >= 3) {
                    const last = parts[parts.length - 1]!;
                    const st = normalizeSerialStatus(last);
                    if (st !== "unknown") {
                        serialStatus = st;
                        if (parts.length >= 4) subCategory = parts[2]!;
                    } else {
                        subCategory = parts[2]!;
                    }
                }
                continue;
            }
            const kvMatch = /^\*\*([^：:*]+)[：:]\s*([^*]*?)\*\*$/u.exec(line) ?? /^\*\*([^：:*]+)[：:]\*\*\s*(.+)$/u.exec(line);
            if (kvMatch !== null) {
                const key = kvMatch[1]!.trim();
                const val = kvMatch[2]!.trim();
                if (key === "字数") {
                    wordCount = parseChineseCountNumber(val);
                } else if (key === "在读" || key === "榜单值" || key === "热度" || key === "月票") {
                    const num = parseChineseCountNumber(val);
                    if (num !== null) {
                        primaryValue = num;
                        metricRawText = val;
                    }
                } else if (key === "总推荐" || key === "新书总推荐") {
                    const num = parseChineseCountNumber(val);
                    if (num !== null) {
                        extraMetrics.total_recommend = num;
                        if (primaryValue === null) {
                            primaryValue = num;
                            metricRawText = val;
                        }
                    }
                } else if (key === "收藏") {
                    const num = parseChineseCountNumber(val);
                    if (num !== null) {
                        extraMetrics.favorites = num;
                        if (primaryValue === null) primaryValue = num;
                    }
                } else if (key === "标签") {
                    tags = val.split(/[、,，/]/u).map((t) => t.trim()).filter(Boolean);
                }
                continue;
            }
            const linkMatch = /\[作品页\]\((https?:\/\/[^)\s]+)\)/u.exec(line);
            if (linkMatch !== null) {
                sourceUrl = linkMatch[1]!;
                platformWorkId = extractWorkIdFromUrl(sourceUrl);
                continue;
            }
            if (line.startsWith(">")) {
                introLines.push(line.replace(/^>\s*/u, ""));
            }
        }

        candidates.push({
            platformWorkId,
            title,
            author,
            mainCategory,
            subCategory,
            tags,
            serialStatus,
            wordCount,
            rankPos,
            primaryMetricValue: primaryValue,
            metricRawText,
            intro: introLines.join(" "),
            sourceUrl,
            extraMetrics,
        });
    }

    return buildNormalizedPayload(
        resolvedPlatform,
        boardId,
        fallbackDate,
        input.genderChannel ?? (rawBoardLabel.includes("女") ? "female" : rawBoardLabel.includes("男") ? "male" : "mixed"),
        input.primaryMetricKey ?? defaultPrimaryMetricForPlatform(resolvedPlatform),
        candidates,
    );
}

function parsePlainTextManualSnapshot(text: string, input: ManualSnapshotInput, fallbackDate: string): FetchedBoardPayload {
    const platform = input.platform;
    if (platform === undefined || !isValidPlatformId(platform)) {
        throw new RadarError("invalid-snapshot", "plain-text manual snapshot requires an explicit valid platform parameter");
    }
    const boardId = input.boardId ?? `${platform}:manual`;
    const candidates: CandidateEntry[] = [];

    for (const rawLine of text.split(/\r?\n/u)) {
        const line = rawLine.trim();
        if (line === "") continue;

        const bookQuoteMatch = /^(?:#?(\d+)[.、\s]+)?《([^》]{1,200})》(.*)$/u.exec(line);
        if (bookQuoteMatch !== null) {
            const rankPos = bookQuoteMatch[1] !== undefined ? Number(bookQuoteMatch[1]) : undefined;
            const title = bookQuoteMatch[2]!.trim();
            const rest = bookQuoteMatch[3]!.trim();
            const tokens = rest.split(/[\t|｜·\s]+/u).filter(Boolean);
            const {wordCount, heatValue, metricRaw, remaining} = extractNumericTokens(tokens);
            candidates.push({
                title,
                author: remaining[0] ?? "",
                mainCategory: remaining[1] ?? "",
                wordCount,
                primaryMetricValue: heatValue,
                metricRawText: metricRaw,
                rankPos,
            });
            continue;
        }

        const numberedMatch = /^#?(\d+)[.、\t]\s*(.+)$/u.exec(line);
        if (numberedMatch !== null) {
            const rankPos = Number(numberedMatch[1]);
            const tokens = numberedMatch[2]!.split(/\t+|\s{2,}|\s+[|｜·]\s+|\s+/u).map((t) => t.trim()).filter(Boolean);
            const title = (tokens[0] ?? "").replace(/^[《「]|[》」]$/gu, "");
            if (title === "") continue;
            const {wordCount, heatValue, metricRaw, remaining} = extractNumericTokens(tokens.slice(1));
            candidates.push({
                title,
                author: remaining[0] ?? "",
                mainCategory: remaining[1] ?? "",
                wordCount,
                primaryMetricValue: heatValue,
                metricRawText: metricRaw,
                rankPos,
            });
        }
    }

    return buildNormalizedPayload(
        platform,
        boardId,
        fallbackDate,
        input.genderChannel ?? "mixed",
        input.primaryMetricKey ?? defaultPrimaryMetricForPlatform(platform),
        candidates,
    );
}

function extractNumericTokens(tokens: readonly string[]): {
    readonly wordCount: number | null;
    readonly heatValue: number | null;
    readonly metricRaw: string | null;
    readonly remaining: readonly string[];
} {
    let wordCount: number | null = null;
    let heatValue: number | null = null;
    let metricRaw: string | null = null;
    const remaining: string[] = [];

    for (const tok of tokens) {
        if (/^[\d.,]+\s*(?:万|千|w|k)?字$/iu.test(tok)) {
            wordCount = parseChineseCountNumber(tok.replace(/字$/u, ""));
        } else if (/^[\d.,]+\s*(?:亿|万|千|w|k)?(?:在读|月票|热度|推荐|总推荐|收藏|积分|营养液|人)?$/iu.test(tok) && /\d/u.test(tok)) {
            const parsed = parseChineseCountNumber(tok);
            if (parsed !== null && heatValue === null) {
                heatValue = parsed;
                metricRaw = tok;
            }
        } else {
            remaining.push(tok);
        }
    }
    return {wordCount, heatValue, metricRaw, remaining};
}

function extractWorkIdFromUrl(url: string): string | undefined {
    const patterns = [
        /\/page\/(\d+)/u,
        /\/book\/(\d+)/u,
        /novelid=(\d+)/iu,
        /\/shuku\/(\d+)(?:\/|$)/u,
    ];
    for (const re of patterns) {
        const m = re.exec(url);
        if (m?.[1] !== undefined) return m[1];
    }
    return undefined;
}

function slugifyBoardLabel(label: string): string {
    const map: Readonly<Record<string, string>> = {
        男频阅读榜: "male_read",
        女频阅读榜: "female_read",
        男频新书榜: "male_new",
        女频新书榜: "female_new",
        月票榜: "yuepiao",
        畅销榜: "hotsales",
    };
    if (map[label] !== undefined) return map[label]!;
    const ascii = label.toLowerCase().replace(/[^a-z0-9_-]+/gu, "_").replace(/^_+|_+$/gu, "");
    if (ascii.length >= 2) return ascii.slice(0, 48);
    return `manual_${createHash("sha256").update(label).digest("hex").slice(0, 8)}`;
}

function defaultPrimaryMetricForPlatform(platform: PlatformId): string | null {
    switch (platform) {
        case "fanqie":
            return "read_count";
        case "qidian":
            return "monthly_tickets";
        case "jjwxc":
            return "favorites";
        case "qimao":
            return "heat_score";
        case "ciweimao":
            return "rank_value";
        default:
            return null;
    }
}
