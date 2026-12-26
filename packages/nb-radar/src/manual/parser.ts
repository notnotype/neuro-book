/**
 * Mode C 收窄确定性快照导入与两步预览解析器（docs/specs/radar/data-layer.md 输出 7、失败码 11；
 * docs/specs/radar/dashboard-ui.md 输出 2）。
 *
 * 仅支持三种确定性输入格式（废除五站网页全选自由文本猜测状态机）：
 * 1. 标准 JSON 快照（对象含 `entries`/`books` 或直接为条目数组）；
 * 2. `# {平台} · {榜单名}` 结构化 Markdown / Markdown 表格 / TSV 表格；
 * 3. 通用单行/多行标准三元组（名次 + 《书名》 + 作者/指标）行提取。
 *
 * 若误贴了普通小说正文文本，立即以 `not-a-board-snapshot` 拒绝并提示分流。
 */

import {createHash} from "node:crypto";

import {isValidPlatformId} from "../contracts";
import type {
    BoardCoverageKind,
    ExtraMetricsMap,
    FetchedBoardPayload,
    GenderChannel,
    ManualClaimStatus,
    ManualPreviewRow,
    ManualSnapshotPreviewInput,
    ManualSnapshotPreviewResponse,
    NormalizedRankEntry,
    NormalizedWork,
    PlatformId,
    SerialStatus,
} from "../contracts";
import {RadarError} from "../errors";
import {containsCipherCodepoints, stripCipherCodepoints} from "../fonts/qidian-ttf";

export interface ManualSnapshotInput {
    readonly rawContent: string;
    readonly platform?: PlatformId;
    readonly boardId?: string;
    readonly snapshotDate?: string;
    readonly timezone?: string;
    readonly genderChannel?: GenderChannel;
    readonly coverageKind?: BoardCoverageKind;
    readonly primaryMetricKey?: string | null;
}

export type ManualClaimLookup = (
    platform: PlatformId,
    title: string,
    authorNorm: string,
) => {readonly matchedWorkUid: string | null; readonly ambiguous: boolean};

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

const PROSE_CHAPTER_HEADING_RE = /^\s*(?:第[0-9０-９零〇一二三四五六七八九十百千万两]+[章回节]|楔子|序章)\b/mu;
const PROSE_SENTENCE_RE = /[。！？][”」』]?\s*$/u;
const PROSE_DIALOGUE_RE = /[“「『][^”」』\n]{4,}[”」』]/u;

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
    try {
        const formatter = new Intl.DateTimeFormat("en-CA", {
            timeZone: timeZone || undefined,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        });
        const parts = formatter.formatToParts(date);
        const y = parts.find((p) => p.type === "year")?.value ?? String(date.getFullYear());
        const m = parts.find((p) => p.type === "month")?.value ?? String(date.getMonth() + 1).padStart(2, "0");
        const d = parts.find((p) => p.type === "day")?.value ?? String(date.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    } catch {
        const y = String(date.getFullYear());
        const m = String(date.getMonth() + 1).padStart(2, "0");
        const d = String(date.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }
}

function looksLikeNovelProse(text: string): boolean {
    if (PROSE_CHAPTER_HEADING_RE.test(text) && !/《[^》]+》/u.test(text)) {
        return true;
    }
    const lines = text.split(/\r?\n/u).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return false;
    let proseLineCount = 0;
    for (const line of lines) {
        if (/^#?\d+[.、\t\s]+《/u.test(line)) continue;
        const len = Array.from(line).length;
        if ((len >= 28 && PROSE_SENTENCE_RE.test(line)) || PROSE_DIALOGUE_RE.test(line)) {
            proseLineCount += 1;
        }
    }
    return proseLineCount >= 2 || (lines.length === 1 && proseLineCount === 1 && !/^\d+[.、]/u.test(lines[0]!));
}

interface CandidateEntry {
    readonly lineNumber: number;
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

interface ParsedManualInspection {
    readonly detectedFormat: "json" | "markdown_table" | "triplet_lines";
    readonly platform: PlatformId;
    readonly boardId: string;
    readonly snapshotDate: string;
    readonly timezone: string;
    readonly genderChannel: GenderChannel;
    readonly defaultMetricKey: string | null;
    readonly candidates: readonly CandidateEntry[];
    readonly rejectedRows: readonly ManualPreviewRow[];
}

function inspectRawManualSnapshot(input: ManualSnapshotInput): ParsedManualInspection {
    const trimmed = input.rawContent.trim();
    if (trimmed === "") {
        throw new RadarError("invalid-snapshot", "manual snapshot content is empty");
    }

    const timezone = input.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
    const fallbackDate = input.snapshotDate ?? formatLocalDateStamp(new Date(), timezone);
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(fallbackDate)) {
        throw new RadarError("invalid-snapshot", `invalid snapshotDate format: ${fallbackDate}`);
    }

    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        return inspectJsonManualSnapshot(trimmed, input, fallbackDate, timezone);
    }

    if (/^#\s+.+·.+/mu.test(trimmed) || /^##\s+#?\d+\s+/mu.test(trimmed)) {
        return inspectOhStoryMarkdownSnapshot(trimmed, input, fallbackDate, timezone);
    }

    if (isMarkdownOrTsvTable(trimmed)) {
        return inspectTableManualSnapshot(trimmed, input, fallbackDate, timezone);
    }

    return inspectTripletLinesSnapshot(trimmed, input, fallbackDate, timezone);
}

/**
 * Mode C 第一步只读预演（radar.data-layer 输出 7、radar.dashboard-ui 输出 2）：
 * 零写库，逐行标注有效行、重复行、格式拒绝行、数值单位换算与同名待认领状态。
 */
export function previewManualSnapshot(
    input: ManualSnapshotPreviewInput,
    options?: {
        readonly minExpectedItems?: number;
        readonly lookupClaim?: ManualClaimLookup;
    },
): ManualSnapshotPreviewResponse {
    const inspected = inspectRawManualSnapshot(input);
    const contentSha256 = createHash("sha256")
        .update(`${inspected.platform}:${inspected.boardId}:${inspected.snapshotDate}:${input.rawContent.trim()}`, "utf8")
        .digest("hex");
    const previewToken = `mprev_${contentSha256.slice(0, 24)}`;

    const rows: ManualPreviewRow[] = [];
    const seenWorkKeys = new Set<string>();
    const seenRanks = new Set<number>();
    let validCount = 0;
    let duplicateCount = 0;
    let rejectedCount = 0;
    let pendingClaimCount = 0;

    for (const c of inspected.candidates) {
        const rawTitle = c.title.trim();
        if (rawTitle === "" || containsCipherCodepoints(rawTitle)) {
            rejectedCount += 1;
            rows.push({
                lineNumber: c.lineNumber,
                status: "rejected",
                reason: rawTitle === "" ? "empty_title" : "undecoded_pua_cipher",
                rankPos: c.rankPos ?? null,
                title: rawTitle || null,
                author: c.author?.trim() || null,
                mainCategory: c.mainCategory?.trim() || null,
                wordCount: c.wordCount ?? null,
                primaryMetricKey: c.primaryMetricKey ?? inspected.defaultMetricKey,
                primaryMetricValue: c.primaryMetricValue ?? null,
                metricRawText: c.metricRawText ?? null,
                matchedWorkUid: null,
                claimStatus: "pending-claim",
            });
            continue;
        }

        const authorRaw = stripCipherCodepoints(c.author ?? "");
        const authorNorm = normalizeAuthorName(authorRaw);
        const explicitId = c.platformWorkId?.trim() || "";
        const rankPos = c.rankPos !== undefined && c.rankPos >= 1 ? Math.trunc(c.rankPos) : validCount + 1;

        let matchedWorkUid: string | null = null;
        let claimStatus: ManualClaimStatus = "official";
        if (explicitId !== "") {
            matchedWorkUid = `${inspected.platform}:${explicitId}`;
            claimStatus = "official";
        } else if (authorNorm === "") {
            claimStatus = "pending-claim";
        } else if (options?.lookupClaim !== undefined) {
            const looked = options.lookupClaim(inspected.platform, rawTitle, authorNorm);
            if (looked.ambiguous || looked.matchedWorkUid === null) {
                matchedWorkUid = looked.matchedWorkUid;
                claimStatus = "pending-claim";
            } else {
                matchedWorkUid = looked.matchedWorkUid;
                claimStatus = "claimed";
            }
        } else {
            claimStatus = "pending-claim";
        }

        const dedupKey = explicitId !== ""
            ? `id:${explicitId}`
            : `ta:${rawTitle.toLowerCase()}:${authorNorm}`;
        if (seenWorkKeys.has(dedupKey) || seenRanks.has(rankPos)) {
            duplicateCount += 1;
            rows.push({
                lineNumber: c.lineNumber,
                status: "duplicate",
                reason: seenWorkKeys.has(dedupKey) ? "duplicate_work_in_snapshot" : "duplicate_rank_position",
                rankPos,
                title: rawTitle,
                author: authorRaw || null,
                mainCategory: stripCipherCodepoints(c.mainCategory ?? "") || null,
                wordCount: c.wordCount ?? null,
                primaryMetricKey: c.primaryMetricKey ?? inspected.defaultMetricKey,
                primaryMetricValue: c.primaryMetricValue ?? null,
                metricRawText: c.metricRawText ?? null,
                matchedWorkUid,
                claimStatus,
            });
            continue;
        }

        seenWorkKeys.add(dedupKey);
        seenRanks.add(rankPos);
        validCount += 1;
        if (claimStatus === "pending-claim") pendingClaimCount += 1;

        rows.push({
            lineNumber: c.lineNumber,
            status: "valid",
            reason: null,
            rankPos,
            title: rawTitle,
            author: authorRaw || null,
            mainCategory: stripCipherCodepoints(c.mainCategory ?? "") || null,
            wordCount: c.wordCount ?? null,
            primaryMetricKey: c.primaryMetricKey ?? inspected.defaultMetricKey,
            primaryMetricValue: c.primaryMetricValue ?? null,
            metricRawText: c.metricRawText ?? null,
            matchedWorkUid,
            claimStatus,
        });
    }

    for (const rej of inspected.rejectedRows) {
        rejectedCount += 1;
        rows.push(rej);
    }

    rows.sort((a, b) => a.lineNumber - b.lineNumber);

    if (validCount === 0) {
        throw new RadarError("invalid-snapshot", "manual snapshot preview found 0 valid book rows");
    }

    const minFull = options?.minExpectedItems ?? 15;
    const coverageKind: BoardCoverageKind = input.coverageKind !== undefined
        ? input.coverageKind
        : (validCount >= minFull ? "full_board" : "manual_excerpt");

    return {
        previewToken,
        contentSha256,
        detectedFormat: inspected.detectedFormat,
        platform: inspected.platform,
        boardId: inspected.boardId,
        genderChannel: inspected.genderChannel,
        snapshotDate: inspected.snapshotDate,
        timezone: inspected.timezone,
        coverageKind,
        validCount,
        duplicateCount,
        rejectedCount,
        pendingClaimCount,
        rows,
    };
}

export function parseManualSnapshot(
    input: ManualSnapshotInput,
    options?: {readonly lookupClaim?: ManualClaimLookup; readonly minExpectedItems?: number},
): FetchedBoardPayload {
    const inspected = inspectRawManualSnapshot(input);
    return buildNormalizedPayload(inspected, input.coverageKind, options);
}

function buildNormalizedPayload(
    inspected: ParsedManualInspection,
    explicitCoverageKind?: BoardCoverageKind,
    options?: {readonly lookupClaim?: ManualClaimLookup; readonly minExpectedItems?: number},
): FetchedBoardPayload {
    const {platform, boardId, snapshotDate, timezone, genderChannel, defaultMetricKey, candidates} = inspected;
    if (!isValidPlatformId(platform)) {
        throw new RadarError("invalid-snapshot", `invalid platform identifier "${platform}" in manual snapshot`);
    }

    const entries: NormalizedRankEntry[] = [];
    const seenWorkUids = new Set<string>();
    const seenRanks = new Set<number>();

    for (let index = 0; index < candidates.length; index += 1) {
        const c = candidates[index]!;
        const rawTitle = c.title.trim();
        if (rawTitle === "") continue;
        if (containsCipherCodepoints(rawTitle)) {
            throw new RadarError("invalid-snapshot", "manual snapshot contains undecoded PUA/cipher characters in title");
        }
        const authorRaw = stripCipherCodepoints(c.author ?? "");
        const authorNorm = normalizeAuthorName(authorRaw);
        const explicitId = c.platformWorkId?.trim() || "";

        let platformWorkId: string;
        let isTemporaryManual = false;
        let claimStatus: ManualClaimStatus = "official";

        if (explicitId !== "") {
            platformWorkId = explicitId.slice(0, 128);
        } else {
            const looked = authorNorm !== "" && options?.lookupClaim !== undefined
                ? options.lookupClaim(platform, rawTitle, authorNorm)
                : {matchedWorkUid: null, ambiguous: false};
            if (!looked.ambiguous && looked.matchedWorkUid !== null && looked.matchedWorkUid.startsWith(`${platform}:`)) {
                platformWorkId = looked.matchedWorkUid.slice(platform.length + 1);
                claimStatus = "claimed";
            } else {
                platformWorkId = deriveManualPlatformWorkId(rawTitle, authorNorm);
                isTemporaryManual = true;
                claimStatus = "pending-claim";
            }
        }

        const workUid = `${platform}:${platformWorkId}`;
        const rankPos = c.rankPos !== undefined && c.rankPos >= 1 ? Math.trunc(c.rankPos) : entries.length + 1;
        if (seenWorkUids.has(workUid) || seenRanks.has(rankPos)) continue;
        seenWorkUids.add(workUid);
        seenRanks.add(rankPos);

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
            primaryMetricKey,
            primaryMetricValue,
            extraMetrics,
            isTemporaryManual,
            claimStatus,
        };

        entries.push({
            work,
            boardId,
            subGenreKey: (c.subGenreKey ?? work.mainCategory) || "all",
            rankPos,
            primaryMetricKey,
            primaryMetricValue,
            metricRawText: c.metricRawText ?? null,
            extraMetrics,
        });
    }

    if (entries.length === 0) {
        throw new RadarError("invalid-snapshot", "manual snapshot did not yield any valid book entries");
    }

    const maxRank = entries.reduce((m, e) => Math.max(m, e.rankPos), entries.length);
    const minFull = options?.minExpectedItems ?? 15;
    const coverageKind: BoardCoverageKind = explicitCoverageKind !== undefined
        ? explicitCoverageKind
        : (entries.length >= minFull ? "full_board" : "manual_excerpt");

    return {
        boardId,
        platform,
        snapshotDate,
        timezone,
        coveredDepth: maxRank,
        coverageKind,
        entries,
        sourceUrl: null,
    };
}

function inspectJsonManualSnapshot(
    rawJson: string,
    input: ManualSnapshotInput,
    fallbackDate: string,
    timezone: string,
): ParsedManualInspection {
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
    const rejectedRows: ManualPreviewRow[] = [];

    for (let idx = 0; idx < rawList.length; idx += 1) {
        const item = rawList[idx];
        const lineNumber = idx + 1;
        if (typeof item !== "object" || item === null) {
            rejectedRows.push({
                lineNumber,
                status: "rejected",
                reason: "non_object_json_row",
                rankPos: null,
                title: null,
                author: null,
                mainCategory: null,
                wordCount: null,
                primaryMetricKey: null,
                primaryMetricValue: null,
                metricRawText: null,
                matchedWorkUid: null,
                claimStatus: "pending-claim",
            });
            continue;
        }
        const row = item as Record<string, unknown>;
        const title = String(row.title ?? row.bookName ?? row.bName ?? "").trim();
        if (title === "") {
            rejectedRows.push({
                lineNumber,
                status: "rejected",
                reason: "missing_title",
                rankPos: typeof row.rankPos === "number" ? row.rankPos : null,
                title: null,
                author: null,
                mainCategory: null,
                wordCount: null,
                primaryMetricKey: null,
                primaryMetricValue: null,
                metricRawText: null,
                matchedWorkUid: null,
                claimStatus: "pending-claim",
            });
            continue;
        }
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
            lineNumber,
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

    return {
        detectedFormat: "json",
        platform,
        boardId,
        snapshotDate,
        timezone,
        genderChannel: input.genderChannel ?? "mixed",
        defaultMetricKey: input.primaryMetricKey !== undefined ? input.primaryMetricKey : defaultPrimaryMetricForPlatform(platform),
        candidates,
        rejectedRows,
    };
}

function isMarkdownOrTsvTable(text: string): boolean {
    const lines = text.split(/\r?\n/u).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return false;
    const pipeLines = lines.filter((l) => l.includes("|") && l.split("|").length >= 3);
    if (pipeLines.length >= 2) return true;
    const tabLines = lines.filter((l) => l.includes("\t") && l.split("\t").length >= 3);
    return tabLines.length >= 2;
}

function inspectTableManualSnapshot(
    text: string,
    input: ManualSnapshotInput,
    fallbackDate: string,
    timezone: string,
): ParsedManualInspection {
    const platform = input.platform;
    if (platform === undefined || !isValidPlatformId(platform)) {
        throw new RadarError("invalid-snapshot", "Markdown/TSV table snapshot requires an explicit valid platform parameter");
    }
    const boardId = input.boardId ?? `${platform}:manual`;
    const defaultMetricKey = input.primaryMetricKey !== undefined ? input.primaryMetricKey : defaultPrimaryMetricForPlatform(platform);

    const rawLines = text.split(/\r?\n/u);
    const candidates: CandidateEntry[] = [];
    const rejectedRows: ManualPreviewRow[] = [];

    for (let i = 0; i < rawLines.length; i += 1) {
        const line = rawLines[i]!.trim();
        if (line === "") continue;
        // 跳过 Markdown 表头分隔线与标题说明行
        if (/^\|?[\s:-]+\|[\s|:-]+$/u.test(line)) continue;
        const cells = line.includes("|")
            ? line.replace(/^\|+|\|+$/gu, "").split("|").map((c) => c.trim())
            : line.split("\t").map((c) => c.trim());
        if (cells.length < 2) {
            rejectedRows.push({
                lineNumber: i + 1,
                status: "rejected",
                reason: "insufficient_table_columns",
                rankPos: null,
                title: line.slice(0, 60),
                author: null,
                mainCategory: null,
                wordCount: null,
                primaryMetricKey: defaultMetricKey,
                primaryMetricValue: null,
                metricRawText: null,
                matchedWorkUid: null,
                claimStatus: "pending-claim",
            });
            continue;
        }
        if (/^(?:排名|名次|rank|#)$/iu.test(cells[0] ?? "") || /^(?:书名|作品|title)$/iu.test(cells[1] ?? "")) {
            continue;
        }
        const rankMatch = /^#?(\d+)$/u.exec(cells[0] ?? "");
        const rankPos = rankMatch !== null ? Number(rankMatch[1]) : undefined;
        const titleCell = (rankMatch !== null ? (cells[1] ?? "") : (cells[0] ?? "")).replace(/^[《「]|[》」]$/gu, "").trim();
        const restCells = rankMatch !== null ? cells.slice(2) : cells.slice(1);
        if (titleCell === "") {
            rejectedRows.push({
                lineNumber: i + 1,
                status: "rejected",
                reason: "missing_title_cell",
                rankPos: rankPos ?? null,
                title: null,
                author: null,
                mainCategory: null,
                wordCount: null,
                primaryMetricKey: defaultMetricKey,
                primaryMetricValue: null,
                metricRawText: null,
                matchedWorkUid: null,
                claimStatus: "pending-claim",
            });
            continue;
        }
        const {wordCount, heatValue, metricRaw, remaining} = extractNumericTokens(restCells);
        candidates.push({
            lineNumber: i + 1,
            title: titleCell,
            author: remaining[0] ?? "",
            mainCategory: remaining[1] ?? "",
            wordCount,
            primaryMetricValue: heatValue,
            metricRawText: metricRaw,
            rankPos,
        });
    }

    return {
        detectedFormat: "markdown_table",
        platform,
        boardId,
        snapshotDate: fallbackDate,
        timezone,
        genderChannel: input.genderChannel ?? "mixed",
        defaultMetricKey,
        candidates,
        rejectedRows,
    };
}

function inspectOhStoryMarkdownSnapshot(
    markdown: string,
    input: ManualSnapshotInput,
    fallbackDate: string,
    timezone: string,
): ParsedManualInspection {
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
    for (let sIdx = 0; sIdx < sections.length; sIdx += 1) {
        const sec = sections[sIdx]!;
        const lines = sec.split(/\r?\n/u);
        const heading = (lines[0] ?? "").trim();
        const headingMatch = /^#?(\d+)\s+(.+)$/u.exec(heading);
        const rankPos = headingMatch !== null ? Number(headingMatch[1]) : undefined;
        const title = (headingMatch !== null ? headingMatch[2]! : heading).replace(/^[《「]|[》」]$/gu, "").trim();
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
            lineNumber: sIdx + 1,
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

    return {
        detectedFormat: "markdown_table",
        platform: resolvedPlatform,
        boardId,
        snapshotDate: fallbackDate,
        timezone,
        genderChannel: input.genderChannel ?? (rawBoardLabel.includes("女") ? "female" : rawBoardLabel.includes("男") ? "male" : "mixed"),
        defaultMetricKey: input.primaryMetricKey !== undefined ? input.primaryMetricKey : defaultPrimaryMetricForPlatform(resolvedPlatform),
        candidates,
        rejectedRows: [],
    };
}

function inspectTripletLinesSnapshot(
    text: string,
    input: ManualSnapshotInput,
    fallbackDate: string,
    timezone: string,
): ParsedManualInspection {
    const platform = input.platform;
    if (platform === undefined || !isValidPlatformId(platform)) {
        if (looksLikeNovelProse(text)) {
            throw new RadarError("not-a-board-snapshot", "pasted text is novel prose rather than a board snapshot; use writing or style sample tools instead");
        }
        throw new RadarError("invalid-snapshot", "triplet-line manual snapshot requires an explicit valid platform parameter");
    }

    const boardId = input.boardId ?? `${platform}:manual`;
    const defaultMetricKey = input.primaryMetricKey !== undefined ? input.primaryMetricKey : defaultPrimaryMetricForPlatform(platform);
    const candidates: CandidateEntry[] = [];
    const rejectedRows: ManualPreviewRow[] = [];

    const rawLines = text.split(/\r?\n/u);
    for (let idx = 0; idx < rawLines.length; idx += 1) {
        const line = rawLines[idx]!.trim();
        if (line === "") continue;

        // 标准三元组：带《书名》或 明确序号 + 至少两列字段（拒绝把单句散文当成书名猜测）
        const bookQuoteMatch = /^(?:#?(\d+)[.、\s]+)?《([^》]{1,200})》(.*)$/u.exec(line);
        if (bookQuoteMatch !== null) {
            const rankPos = bookQuoteMatch[1] !== undefined ? Number(bookQuoteMatch[1]) : undefined;
            const title = bookQuoteMatch[2]!.trim();
            const rest = bookQuoteMatch[3]!.trim();
            const tokens = rest.split(/[\t|｜·\s]+/u).filter(Boolean);
            const {wordCount, heatValue, metricRaw, remaining} = extractNumericTokens(tokens);
            candidates.push({
                lineNumber: idx + 1,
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
            if (title !== "" && tokens.length >= 2 && !PROSE_SENTENCE_RE.test(title)) {
                const {wordCount, heatValue, metricRaw, remaining} = extractNumericTokens(tokens.slice(1));
                candidates.push({
                    lineNumber: idx + 1,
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
        }

        rejectedRows.push({
            lineNumber: idx + 1,
            status: "rejected",
            reason: PROSE_SENTENCE_RE.test(line) ? "prose_sentence_line" : "unrecognized_triplet_format",
            rankPos: null,
            title: line.slice(0, 60),
            author: null,
            mainCategory: null,
            wordCount: null,
            primaryMetricKey: defaultMetricKey,
            primaryMetricValue: null,
            metricRawText: null,
            matchedWorkUid: null,
            claimStatus: "pending-claim",
        });
    }

    if (candidates.length === 0 && looksLikeNovelProse(text)) {
        throw new RadarError(
            "not-a-board-snapshot",
            "pasted text appears to be novel chapter prose rather than a board snapshot",
        );
    }

    return {
        detectedFormat: "triplet_lines",
        platform,
        boardId,
        snapshotDate: fallbackDate,
        timezone,
        genderChannel: input.genderChannel ?? "mixed",
        defaultMetricKey,
        candidates,
        rejectedRows,
    };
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
        } else if (/^[\d.,]+\s*(?:亿|万|千|w|k)?(?:在读|月票|热度|推荐|总推荐|收藏|积分|营养液|吐槽|刀片|点击|人|票)?$/iu.test(tok) && /\d/u.test(tok)) {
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
        男频阅读榜: "male:read",
        女频阅读榜: "female:read",
        男频新书榜: "male:new",
        女频新书榜: "female:new",
        月票榜: "male:yuepiao",
        畅销榜: "male:hotsales",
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
            return "popularity_heat";
        case "ciweimao":
            return "monthly_tickets";
        default:
            return null;
    }
}
