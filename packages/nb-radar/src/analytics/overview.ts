/**
 * 零 LLM 确定性统计聚合引擎（radar.analytics 输出 1–6）。
 *
 * 核心原则：
 * 1. 严格在同一 `(platform, metricGroup)` 内聚合热度，绝不跨平台或跨口径组求均值；
 * 2. 自动识别并折叠同日条目 100% 重合的同源镜像子榜（`foldedDuplicateBoards`）；
 * 3. 默认剔除非虚构出版实操书并在 `excludedNonfictionCount` 披露；
 * 4. 输出分题材四分位热度、新书友好度 `newBookRatio`、老书垄断预警 `veteranMonopoly`、
 *    多日涨跌差分（新晋/掉榜/飙升/下滑/连榜）、跨榜新锐爆款交集与高频标签/书名构词。
 */

import type {
    BoardTrends,
    CrossBoardBreakoutItem,
    FoldedBoardInfo,
    GenderChannel,
    GenreDistributionItem,
    MetricDescriptor,
    NormalizedRankEntry,
    NormalizedWork,
    PlatformId,
    PlatformOverviewReport,
    RadarBoardDescriptor,
    SampledWorkItem,
    SampleWorksFilter,
    SkippedBoardInfo,
    TagStatItem,
    TitleGramItem,
    TrendEntryItem,
} from "../contracts";
import {detectNonfictionWork} from "./nonfiction";

export const INTRO_SNIPPET_MAX_CODEPOINTS = 120;
export const OVERVIEW_MARKDOWN_MAX_CHARS = 12_000;

export function truncateIntroSnippet(intro: string, maxCodepoints: number = INTRO_SNIPPET_MAX_CODEPOINTS): string {
    const clean = intro.replace(/\s+/gu, " ").trim();
    const cps = Array.from(clean);
    if (cps.length <= maxCodepoints) return clean;
    return `${cps.slice(0, Math.max(1, maxCodepoints - 1)).join("")}…`;
}

export function computeHeatPer10kWords(primaryHeat: number | null, wordCount: number | null): number | null {
    if (primaryHeat === null || !Number.isFinite(primaryHeat) || primaryHeat < 0) return null;
    if (wordCount === null || !Number.isFinite(wordCount) || wordCount <= 0) return null;
    const wanWords = Math.max(1, wordCount / 10_000);
    return Math.round((primaryHeat / wanWords) * 100) / 100;
}

function quantileSorted(sorted: readonly number[], q: number): number | null {
    if (sorted.length === 0) return null;
    if (sorted.length === 1) return sorted[0]!;
    const pos = (sorted.length - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    const lower = sorted[base]!;
    const upper = sorted[Math.min(sorted.length - 1, base + 1)]!;
    return Math.round((lower + rest * (upper - lower)) * 100) / 100;
}

function isNewcomerBoard(board: RadarBoardDescriptor): boolean {
    return board.isNewcomerBoard === true || board.kind === "new_book" || board.kind === "new_author" || board.kind === "library";
}

function daysBetweenDateStamps(earlier: string, later: string): number {
    const t1 = Date.parse(`${earlier}T00:00:00Z`);
    const t2 = Date.parse(`${later}T00:00:00Z`);
    if (Number.isNaN(t1) || Number.isNaN(t2)) return 0;
    return Math.max(0, Math.round((t2 - t1) / 86_400_000));
}

export interface AggregateOverviewInput {
    readonly platform: PlatformId;
    readonly displayName: string;
    readonly snapshotDate: string;
    readonly boards: readonly RadarBoardDescriptor[];
    readonly metrics: readonly MetricDescriptor[];
    readonly entries: readonly NormalizedRankEntry[];
    readonly baselineDate?: string | null;
    readonly baselineEntries?: readonly NormalizedRankEntry[];
    /** `workUid -> 已上榜快照日期集合`，用于计算 `daysOnBoard` 连榜天数。 */
    readonly historyDatesByWork?: ReadonlyMap<string, ReadonlySet<string>>;
    readonly skippedBoards?: readonly SkippedBoardInfo[];
    readonly genderChannel?: GenderChannel;
    readonly metricGroup?: string;
    readonly excludeNonfiction?: boolean;
}

export function aggregatePlatformOverview(input: AggregateOverviewInput): PlatformOverviewReport {
    const excludeNonfiction = input.excludeNonfiction !== false;
    const boardById = new Map<string, RadarBoardDescriptor>();
    for (const b of input.boards) boardById.set(b.boardId, b);

    // 过滤频道
    const channelEntries = input.genderChannel !== undefined && input.genderChannel !== "mixed"
        ? input.entries.filter((e) => {
              const b = boardById.get(e.boardId);
              const g = b?.genderChannel ?? e.work.genderChannel;
              return g === input.genderChannel || g === "mixed";
          })
        : input.entries;

    // 1. 识别同源镜像子榜（条目序列 100% 相同）并折叠（radar.analytics 输出 1）
    const entriesByBoard = new Map<string, NormalizedRankEntry[]>();
    for (const entry of channelEntries) {
        let arr = entriesByBoard.get(entry.boardId);
        if (arr === undefined) {
            arr = [];
            entriesByBoard.set(entry.boardId, arr);
        }
        arr.push(entry);
    }

    const signatureOwner = new Map<string, string>();
    const foldedDuplicateBoards: FoldedBoardInfo[] = [];
    const activeBoardIds = new Set<string>();

    for (const [boardId, list] of [...entriesByBoard.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        if (list.length === 0) continue;
        const sortedList = [...list].sort((a, b) => a.rankPos - b.rankPos || a.work.workUid.localeCompare(b.work.workUid));
        const signature = sortedList.map((e) => `${String(e.rankPos)}:${e.work.workUid}`).join("|");
        const existingOwner = signatureOwner.get(signature);
        if (existingOwner !== undefined && existingOwner !== boardId) {
            foldedDuplicateBoards.push({boardId, duplicateOf: existingOwner});
        } else {
            signatureOwner.set(signature, boardId);
            activeBoardIds.add(boardId);
        }
    }

    const dedupedBoardEntries = channelEntries.filter((e) => activeBoardIds.has(e.boardId));

    // 选定本次主热度口径组（严格隔离不同口径，绝不混算均值）
    const primaryMetricDesc =
        (input.metricGroup !== undefined
            ? input.metrics.find((m) => m.metricGroup === input.metricGroup && m.primary) ??
              input.metrics.find((m) => m.metricGroup === input.metricGroup)
            : input.metrics.find((m) => m.primary) ?? input.metrics[0]) ?? null;
    const targetMetricGroup = input.metricGroup ?? primaryMetricDesc?.metricGroup ?? `${input.platform}_default`;

    // 2. 非虚构识别剔除（radar.analytics 输出 2）
    const excludedWorkUids = new Set<string>();
    const validEntries: NormalizedRankEntry[] = [];
    for (const entry of dedupedBoardEntries) {
        const isNonfic = entry.work.isNonfictionFlag === true || detectNonfictionWork({
            title: entry.work.title,
            introText: entry.work.introText,
            authorRaw: entry.work.authorRaw,
            mainCategory: entry.work.mainCategory,
        }).isNonfiction;
        if (excludeNonfiction && isNonfic) {
            excludedWorkUids.add(entry.work.workUid);
            continue;
        }
        validEntries.push(entry);
    }

    // 检查是否包含等额采样榜单（如番茄分类榜每类固定取前 30 本）
    let perGenreCap: number | null = null;
    for (const bId of activeBoardIds) {
        const b = boardById.get(bId);
        if (b?.perGenreCap !== undefined && b.perGenreCap !== null && b.perGenreCap > 0) {
            perGenreCap = perGenreCap === null ? b.perGenreCap : Math.max(perGenreCap, b.perGenreCap);
        }
    }
    const isEqualCapped = perGenreCap !== null;

    // 稀疏阈值：平台声明优先，缺省 15（单榜小容量平台可设 10）
    const sparseThresholds = [...activeBoardIds]
        .map((id) => boardById.get(id)?.sparseThreshold)
        .filter((v): v is number => typeof v === "number" && v > 0);
    const sparseThreshold = sparseThresholds.length > 0 ? Math.min(...sparseThresholds) : 15;

    // 按 workUid 聚合作品信息、所在榜单、最佳名次以及在 targetMetricGroup 下的主热度与新书/大盘归属
    interface AggregatedWork {
        readonly work: NormalizedWork;
        readonly boards: Set<string>;
        bestRank: number;
        metricValueInGroup: number | null;
        inNewBoard: boolean;
        inMainBoard: boolean;
    }

    const workMap = new Map<string, AggregatedWork>();
    for (const entry of validEntries) {
        const board = boardById.get(entry.boardId);
        const entryMetricGroup = board?.metricGroup ?? targetMetricGroup;
        const matchesGroup = entryMetricGroup === targetMetricGroup;
        const heatVal = matchesGroup && entry.primaryMetricValue !== null && Number.isFinite(entry.primaryMetricValue)
            ? entry.primaryMetricValue
            : null;
        const newcomer = board !== undefined ? isNewcomerBoard(board) : /new|library/iu.test(entry.boardId);

        let agg = workMap.get(entry.work.workUid);
        if (agg === undefined) {
            agg = {
                work: entry.work,
                boards: new Set([entry.boardId]),
                bestRank: entry.rankPos,
                metricValueInGroup: heatVal,
                inNewBoard: newcomer,
                inMainBoard: !newcomer,
            };
            workMap.set(entry.work.workUid, agg);
        } else {
            agg.boards.add(entry.boardId);
            if (entry.rankPos < agg.bestRank) agg.bestRank = entry.rankPos;
            if (heatVal !== null && (agg.metricValueInGroup === null || heatVal > agg.metricValueInGroup)) {
                agg.metricValueInGroup = heatVal;
            }
            if (newcomer) agg.inNewBoard = true;
            else agg.inMainBoard = true;
        }
    }

    // 3. 分题材分布与新书友好度 / 老书垄断预警（radar.analytics 输出 3）
    const byGenre = new Map<string, AggregatedWork[]>();
    for (const agg of workMap.values()) {
        const genre = agg.work.mainCategory.trim() || "未分类";
        let list = byGenre.get(genre);
        if (list === undefined) {
            list = [];
            byGenre.set(genre, list);
        }
        list.push(agg);
    }

    const genres: GenreDistributionItem[] = [];
    for (const [genre, items] of byGenre.entries()) {
        const workCount = items.length;
        const newBooks = items.filter((i) => i.inNewBoard);
        const mainBooks = items.filter((i) => i.inMainBoard);
        const newBookCount = newBooks.length;
        const newSharePct = workCount > 0 ? Math.round((newBookCount / workCount) * 1000) / 10 : 0;

        const wordCounts = items
            .map((i) => i.work.wordCount)
            .filter((w): w is number => w !== null && Number.isFinite(w) && w > 0)
            .sort((a, b) => a - b);
        const medianWordRaw = quantileSorted(wordCounts, 0.5);
        const medianWordCount = medianWordRaw !== null ? Math.round(medianWordRaw) : null;

        const heats = items
            .map((i) => i.metricValueInGroup)
            .filter((h): h is number => h !== null && Number.isFinite(h))
            .sort((a, b) => a - b);
        const heatKnownCount = heats.length;
        const enoughHeat = heatKnownCount >= 3;
        const heatP25 = enoughHeat ? quantileSorted(heats, 0.25) : null;
        const heatMedian = enoughHeat ? quantileSorted(heats, 0.5) : null;
        const heatP75 = enoughHeat ? quantileSorted(heats, 0.75) : null;
        const heatMax = heats.length > 0 ? heats[heats.length - 1]! : null;

        const newHeats = newBooks
            .map((i) => i.metricValueInGroup)
            .filter((h): h is number => h !== null && Number.isFinite(h))
            .sort((a, b) => a - b);
        const mainHeats = mainBooks
            .map((i) => i.metricValueInGroup)
            .filter((h): h is number => h !== null && Number.isFinite(h))
            .sort((a, b) => a - b);

        let newBookRatio: number | null = null;
        if (newHeats.length >= 2 && mainHeats.length >= 2) {
            const newMed = quantileSorted(newHeats, 0.5)!;
            const mainMed = quantileSorted(mainHeats, 0.5)!;
            if (mainMed > 0) {
                newBookRatio = Math.round((newMed / mainMed) * 10_000) / 10_000;
            }
        }

        const veteranMonopoly = mainBooks.length > 0 && newBookCount === 0 && medianWordCount !== null && medianWordCount >= 2_000_000;

        const genreTagCounts = new Map<string, number>();
        for (const item of items) {
            for (const tag of item.work.tags) {
                genreTagCounts.set(tag, (genreTagCounts.get(tag) ?? 0) + 1);
            }
        }
        const topTags = [...genreTagCounts.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .slice(0, 3)
            .map(([t]) => t);

        genres.push({
            genre,
            workCount,
            newBookCount,
            newSharePct,
            medianWordCount,
            heatKnownCount,
            heatP25,
            heatMedian,
            heatP75,
            heatMax,
            newBookRatio,
            veteranMonopoly,
            sparse: workCount < sparseThreshold,
            topTags,
        });
    }

    genres.sort((a, b) => (b.heatMedian ?? -1) - (a.heatMedian ?? -1) || b.workCount - a.workCount || a.genre.localeCompare(b.genre));

    // 4. 跨榜爆款交集（同时出现在新书榜/书库与主大盘榜，radar.analytics 输出 5）
    const crossBoardBreakouts: CrossBoardBreakoutItem[] = [...workMap.values()]
        .filter((agg) => agg.inNewBoard && agg.inMainBoard)
        .map((agg) => ({
            workUid: agg.work.workUid,
            platformWorkId: agg.work.platformWorkId,
            title: agg.work.title,
            author: agg.work.authorRaw,
            mainCategory: agg.work.mainCategory,
            wordCount: agg.work.wordCount,
            primaryMetricValue: agg.metricValueInGroup,
            heatPer10kWords: computeHeatPer10kWords(agg.metricValueInGroup, agg.work.wordCount),
            boards: [...agg.boards].sort(),
            bestRank: agg.bestRank,
        }))
        .sort((a, b) => (b.primaryMetricValue ?? -1) - (a.primaryMetricValue ?? -1) || a.bestRank - b.bestRank)
        .slice(0, 15);

    // 5. 多日趋势差分（radar.analytics 输出 4）
    const trends = computeBoardTrends({
        targetDate: input.snapshotDate,
        currentEntries: validEntries,
        baselineDate: input.baselineDate ?? null,
        baselineEntries: (input.baselineEntries ?? []).filter((e) => !excludedWorkUids.has(e.work.workUid)),
        historyDatesByWork: input.historyDatesByWork,
        boardById,
        targetMetricGroup,
    });

    // 6. 全平台真实标签词频与书名 2-gram / 3-gram 构词（radar.analytics 输出 5）
    const allTagCounts = new Map<string, number>();
    for (const agg of workMap.values()) {
        for (const t of agg.work.tags) {
            allTagCounts.set(t, (allTagCounts.get(t) ?? 0) + 1);
        }
    }
    const topTags: TagStatItem[] = [...allTagCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 20)
        .map(([tag, count]) => ({tag, count}));

    const titleGrams = extractTitleGrams([...workMap.values()].map((a) => a.work.title), 20);
    const skippedBoards = [...(input.skippedBoards ?? [])];

    const reportWithoutSummary: Omit<PlatformOverviewReport, "markdownSummary"> = {
        platform: input.platform,
        displayName: input.displayName,
        snapshotDate: input.snapshotDate,
        metricGroup: targetMetricGroup,
        primaryMetric: primaryMetricDesc,
        metrics: [...input.metrics],
        boardIds: [...activeBoardIds].sort(),
        foldedDuplicateBoards,
        skippedBoards,
        isEqualCapped,
        perGenreCap,
        totalUniqueWorks: workMap.size,
        excludedNonfictionCount: excludedWorkUids.size,
        genres,
        crossBoardBreakouts,
        trends,
        topTags,
        titleGrams,
    };

    return {
        ...reportWithoutSummary,
        markdownSummary: renderOverviewMarkdown(reportWithoutSummary),
    };
}

const TITLE_GRAM_STOP_RE = /[\s\p{P}\p{S}0-9A-Za-z]/u;
const BORING_GRAMS = new Set(["我的", "我是", "我在", "的书", "小说", "一个", "这个", "什么", "之后", "开始"]);

export function extractTitleGrams(titles: readonly string[], limit: number = 20): TitleGramItem[] {
    const counts2 = new Map<string, number>();
    const counts3 = new Map<string, number>();

    for (const title of titles) {
        const seenInTitle = new Set<string>();
        const segments = title.split(/[\s，。！？、：；,.!?:;()（）【】[\]《》「」『』“”"'-]+/u).filter(Boolean);
        for (const seg of segments) {
            const chars = Array.from(seg);
            for (let len of [2, 3] as const) {
                for (let i = 0; i + len <= chars.length; i += 1) {
                    const slice = chars.slice(i, i + len);
                    if (slice.some((c) => TITLE_GRAM_STOP_RE.test(c))) continue;
                    const gram = slice.join("");
                    if (BORING_GRAMS.has(gram) || seenInTitle.has(gram)) continue;
                    seenInTitle.add(gram);
                    const map = len === 2 ? counts2 : counts3;
                    map.set(gram, (map.get(gram) ?? 0) + 1);
                }
            }
        }
    }

    const combined: TitleGramItem[] = [];
    for (const [gram, count] of counts3.entries()) {
        if (count >= 2) combined.push({gram, length: 3, count});
    }
    for (const [gram, count] of counts2.entries()) {
        if (count >= 2) combined.push({gram, length: 2, count});
    }

    combined.sort((a, b) => b.count - a.count || b.length - a.length || a.gram.localeCompare(b.gram));
    return combined.slice(0, limit);
}

export function computeBoardTrends(input: {
    readonly targetDate: string;
    readonly currentEntries: readonly NormalizedRankEntry[];
    readonly baselineDate: string | null;
    readonly baselineEntries: readonly NormalizedRankEntry[];
    readonly historyDatesByWork?: ReadonlyMap<string, ReadonlySet<string>>;
    readonly boardById?: ReadonlyMap<string, RadarBoardDescriptor>;
    readonly targetMetricGroup?: string;
}): BoardTrends {
    const daysOnBoardOf = (workUid: string): number => {
        const dates = input.historyDatesByWork?.get(workUid);
        if (dates === undefined || dates.size === 0) return 1;
        return Math.max(1, dates.size);
    };

    // 按作品归纳当前与基期的最优名次和同口径组最高主热度
    const summarizeEntries = (entries: readonly NormalizedRankEntry[]) => {
        const map = new Map<string, {readonly entry: NormalizedRankEntry; bestRank: number; heat: number | null}>();
        for (const e of entries) {
            const b = input.boardById?.get(e.boardId);
            const inGroup = input.targetMetricGroup === undefined || b === undefined || b.metricGroup === input.targetMetricGroup;
            const heat = inGroup && e.primaryMetricValue !== null && Number.isFinite(e.primaryMetricValue) ? e.primaryMetricValue : null;
            const prev = map.get(e.work.workUid);
            if (prev === undefined) {
                map.set(e.work.workUid, {entry: e, bestRank: e.rankPos, heat});
            } else {
                if (e.rankPos < prev.bestRank) prev.bestRank = e.rankPos;
                if (heat !== null && (prev.heat === null || heat > prev.heat)) prev.heat = heat;
            }
        }
        return map;
    };

    const currentMap = summarizeEntries(input.currentEntries);

    const streaking: TrendEntryItem[] = [...currentMap.values()]
        .map((curr) => ({
            workUid: curr.entry.work.workUid,
            platformWorkId: curr.entry.work.platformWorkId,
            title: curr.entry.work.title,
            author: curr.entry.work.authorRaw,
            mainCategory: curr.entry.work.mainCategory,
            boardId: curr.entry.boardId,
            currentRank: curr.bestRank,
            previousRank: null,
            rankDelta: null,
            currentHeat: curr.heat,
            previousHeat: null,
            heatDeltaPct: null,
            daysOnBoard: daysOnBoardOf(curr.entry.work.workUid),
        }))
        .filter((item) => item.daysOnBoard >= 2)
        .sort((a, b) => b.daysOnBoard - a.daysOnBoard || (a.currentRank ?? 9999) - (b.currentRank ?? 9999))
        .slice(0, 15);

    if (input.baselineDate === null || input.baselineDate === input.targetDate || input.baselineEntries.length === 0) {
        return {
            trendAvailable: false,
            baselineDate: null,
            targetDate: input.targetDate,
            actualIntervalDays: null,
            entered: [],
            dropped: [],
            surging: [],
            slumping: [],
            streaking,
        };
    }

    const baselineMap = summarizeEntries(input.baselineEntries);
    const actualIntervalDays = daysBetweenDateStamps(input.baselineDate, input.targetDate);

    const entered: TrendEntryItem[] = [];
    const dropped: TrendEntryItem[] = [];
    const surging: TrendEntryItem[] = [];
    const slumping: TrendEntryItem[] = [];

    for (const [workUid, curr] of currentMap.entries()) {
        const base = baselineMap.get(workUid);
        const daysOnBoard = daysOnBoardOf(workUid);
        if (base === undefined) {
            entered.push({
                workUid,
                platformWorkId: curr.entry.work.platformWorkId,
                title: curr.entry.work.title,
                author: curr.entry.work.authorRaw,
                mainCategory: curr.entry.work.mainCategory,
                boardId: curr.entry.boardId,
                currentRank: curr.bestRank,
                previousRank: null,
                rankDelta: null,
                currentHeat: curr.heat,
                previousHeat: null,
                heatDeltaPct: null,
                daysOnBoard,
            });
            continue;
        }

        const rankDelta = base.bestRank - curr.bestRank;
        const heatDeltaPct = curr.heat !== null && base.heat !== null && base.heat > 0
            ? Math.round(((curr.heat - base.heat) / base.heat) * 1000) / 10
            : null;

        const item: TrendEntryItem = {
            workUid,
            platformWorkId: curr.entry.work.platformWorkId,
            title: curr.entry.work.title,
            author: curr.entry.work.authorRaw,
            mainCategory: curr.entry.work.mainCategory,
            boardId: curr.entry.boardId,
            currentRank: curr.bestRank,
            previousRank: base.bestRank,
            rankDelta,
            currentHeat: curr.heat,
            previousHeat: base.heat,
            heatDeltaPct,
            daysOnBoard,
        };

        if (rankDelta >= 5 || (heatDeltaPct !== null && heatDeltaPct >= 15)) {
            surging.push(item);
        } else if (rankDelta <= -10 || (heatDeltaPct !== null && heatDeltaPct <= -15)) {
            slumping.push(item);
        }
    }

    for (const [workUid, base] of baselineMap.entries()) {
        if (currentMap.has(workUid)) continue;
        dropped.push({
            workUid,
            platformWorkId: base.entry.work.platformWorkId,
            title: base.entry.work.title,
            author: base.entry.work.authorRaw,
            mainCategory: base.entry.work.mainCategory,
            boardId: base.entry.boardId,
            currentRank: null,
            previousRank: base.bestRank,
            rankDelta: null,
            currentHeat: null,
            previousHeat: base.heat,
            heatDeltaPct: null,
            daysOnBoard: daysOnBoardOf(workUid),
        });
    }

    entered.sort((a, b) => (b.currentHeat ?? -1) - (a.currentHeat ?? -1) || (a.currentRank ?? 9999) - (b.currentRank ?? 9999));
    dropped.sort((a, b) => (b.previousHeat ?? -1) - (a.previousHeat ?? -1) || (a.previousRank ?? 9999) - (b.previousRank ?? 9999));
    surging.sort((a, b) => (b.heatDeltaPct ?? -999) - (a.heatDeltaPct ?? -999) || (b.rankDelta ?? 0) - (a.rankDelta ?? 0));
    slumping.sort((a, b) => (a.heatDeltaPct ?? 999) - (b.heatDeltaPct ?? 999) || (a.rankDelta ?? 0) - (b.rankDelta ?? 0));

    return {
        trendAvailable: true,
        baselineDate: input.baselineDate,
        targetDate: input.targetDate,
        actualIntervalDays,
        entered: entered.slice(0, 15),
        dropped: dropped.slice(0, 15),
        surging: surging.slice(0, 15),
        slumping: slumping.slice(0, 15),
        streaking,
    };
}

export function samplePlatformWorks(input: {
    readonly entries: readonly NormalizedRankEntry[];
    readonly boards: readonly RadarBoardDescriptor[];
    readonly filter: SampleWorksFilter;
    readonly baselineEntries?: readonly NormalizedRankEntry[];
    readonly excludeNonfiction?: boolean;
}): readonly SampledWorkItem[] {
    const limit = Math.min(15, Math.max(1, input.filter.limit ?? 10));
    const boardById = new Map(input.boards.map((b) => [b.boardId, b]));
    const baselineRankByWork = new Map<string, number>();
    for (const base of input.baselineEntries ?? []) {
        const prev = baselineRankByWork.get(base.work.workUid);
        if (prev === undefined || base.rankPos < prev) baselineRankByWork.set(base.work.workUid, base.rankPos);
    }

    interface WorkCandidate {
        readonly work: NormalizedWork;
        readonly boards: Set<string>;
        bestRank: number;
        primaryMetricKey: string | null;
        primaryMetricValue: number | null;
        inNewcomerBoard: boolean;
        extraMetrics: Record<string, number | string | boolean | null>;
    }

    const candidates = new Map<string, WorkCandidate>();
    for (const entry of input.entries) {
        if (input.excludeNonfiction !== false) {
            const nonfic = entry.work.isNonfictionFlag === true || detectNonfictionWork({
                title: entry.work.title,
                introText: entry.work.introText,
                authorRaw: entry.work.authorRaw,
                mainCategory: entry.work.mainCategory,
            }).isNonfiction;
            if (nonfic) continue;
        }
        const board = boardById.get(entry.boardId);
        if (input.filter.genderChannel !== undefined && input.filter.genderChannel !== "mixed") {
            const g = board?.genderChannel ?? entry.work.genderChannel;
            if (g !== input.filter.genderChannel && g !== "mixed") continue;
        }

        const newcomer = board !== undefined ? isNewcomerBoard(board) : /new|library/iu.test(entry.boardId);
        const existing = candidates.get(entry.work.workUid);
        if (existing === undefined) {
            candidates.set(entry.work.workUid, {
                work: entry.work,
                boards: new Set([entry.boardId]),
                bestRank: entry.rankPos,
                primaryMetricKey: entry.primaryMetricKey,
                primaryMetricValue: entry.primaryMetricValue,
                inNewcomerBoard: newcomer,
                extraMetrics: {...entry.work.extraMetrics, ...entry.extraMetrics},
            });
        } else {
            existing.boards.add(entry.boardId);
            if (entry.rankPos < existing.bestRank) existing.bestRank = entry.rankPos;
            if (entry.primaryMetricValue !== null && (existing.primaryMetricValue === null || entry.primaryMetricValue > existing.primaryMetricValue)) {
                existing.primaryMetricValue = entry.primaryMetricValue;
                existing.primaryMetricKey = entry.primaryMetricKey;
            }
            if (newcomer) existing.inNewcomerBoard = true;
            Object.assign(existing.extraMetrics, entry.extraMetrics);
        }
    }

    const genreKw = input.filter.genre?.trim().toLowerCase();
    const tagKw = input.filter.tag?.trim().toLowerCase();
    const keyword = input.filter.keyword?.trim().toLowerCase();

    const filtered = [...candidates.values()].filter((c) => {
        if (input.filter.onlyNewBooks === true) {
            const under300k = c.work.wordCount !== null && c.work.wordCount <= 300_000;
            if (!c.inNewcomerBoard && !under300k) return false;
        }
        if (genreKw !== undefined && genreKw !== "") {
            const cat = `${c.work.mainCategory} ${c.work.subCategory}`.toLowerCase();
            if (!cat.includes(genreKw)) return false;
        }
        if (tagKw !== undefined && tagKw !== "") {
            if (!c.work.tags.some((t) => t.toLowerCase().includes(tagKw))) return false;
        }
        if (keyword !== undefined && keyword !== "") {
            const hay = `${c.work.title} ${c.work.authorRaw} ${c.work.introText} ${c.work.tags.join(" ")}`.toLowerCase();
            if (!hay.includes(keyword)) return false;
        }
        return true;
    });

    const sortBy = input.filter.sortBy ?? "heat";
    const items = filtered.map((c) => {
        const density = computeHeatPer10kWords(c.primaryMetricValue, c.work.wordCount);
        const prevRank = baselineRankByWork.get(c.work.workUid);
        const rankJump = prevRank !== undefined ? prevRank - c.bestRank : 0;
        return {candidate: c, density, rankJump};
    });

    items.sort((a, b) => {
        if (sortBy === "density") {
            return (b.density ?? -1) - (a.density ?? -1) || (b.candidate.primaryMetricValue ?? -1) - (a.candidate.primaryMetricValue ?? -1);
        }
        if (sortBy === "rank_jump") {
            return b.rankJump - a.rankJump || a.candidate.bestRank - b.candidate.bestRank;
        }
        if (sortBy === "rank") {
            return a.candidate.bestRank - b.candidate.bestRank || (b.candidate.primaryMetricValue ?? -1) - (a.candidate.primaryMetricValue ?? -1);
        }
        return (b.candidate.primaryMetricValue ?? -1) - (a.candidate.primaryMetricValue ?? -1) || a.candidate.bestRank - b.candidate.bestRank;
    });

    return items.slice(0, limit).map(({candidate, density}) => ({
        workUid: candidate.work.workUid,
        platform: candidate.work.platform,
        platformWorkId: candidate.work.platformWorkId,
        title: candidate.work.title,
        author: candidate.work.authorRaw,
        genderChannel: candidate.work.genderChannel,
        mainCategory: candidate.work.mainCategory,
        subCategory: candidate.work.subCategory,
        tags: [...candidate.work.tags],
        serialStatus: candidate.work.serialStatus,
        wordCount: candidate.work.wordCount,
        bestRank: candidate.bestRank,
        boards: [...candidate.boards].sort(),
        primaryMetricKey: candidate.primaryMetricKey,
        primaryMetricValue: candidate.primaryMetricValue,
        heatPer10kWords: density,
        extraMetrics: candidate.extraMetrics,
        introSnippet: truncateIntroSnippet(candidate.work.introText, INTRO_SNIPPET_MAX_CODEPOINTS),
        sourceUrl: candidate.work.sourceUrl,
    }));
}

function renderOverviewMarkdown(report: Omit<PlatformOverviewReport, "markdownSummary">): string {
    const metricLabel = report.primaryMetric !== null
        ? `${report.primaryMetric.label}${report.primaryMetric.unit ? `（${report.primaryMetric.unit}）` : ""}`
        : "纯名次";
    const lines: string[] = [
        `# ${report.displayName}（${report.platform}）扫榜确定性概览 · ${report.snapshotDate}`,
        `- 主热度口径：${metricLabel}（口径组 \`${report.metricGroup}\`）｜去重在榜作品：${String(report.totalUniqueWorks)} 本｜剔除非虚构：${String(report.excludedNonfictionCount)} 本`,
    ];

    if (report.isEqualCapped) {
        lines.push(`- 采样提示：含分类等额采样上限（每类 Top ${String(report.perGenreCap)}），请以各题材热度中位数与 P75 判断赛道冷热，勿将本数占比当作全站题材占比。`);
    }
    if (report.skippedBoards.length > 0) {
        const skippedDesc = report.skippedBoards.map((s) => `${s.label}（${s.skipCode}）`).join("、");
        lines.push(`- 未包含子榜披露：本次结论不含 ${skippedDesc}。`);
    }
    if (report.foldedDuplicateBoards.length > 0) {
        lines.push(`- 镜像榜去重：已自动折叠 ${String(report.foldedDuplicateBoards.length)} 个条目完全重合的同源子榜。`);
    }

    lines.push("", "## 分题材热度与新书友好度");
    lines.push("| 题材 | 在榜本数 | 新书本数 | 字数中位 | 热度 P50 | 热度 P75 | 新书友好度 | 标记 |");
    lines.push("|---|---:|---:|---:|---:|---:|---:|---|");
    for (const g of report.genres.slice(0, 18)) {
        const flags: string[] = [];
        if (g.veteranMonopoly) flags.push("老书垄断预警");
        if (g.sparse) flags.push("样本稀疏");
        const wordsText = g.medianWordCount !== null ? `${(g.medianWordCount / 10_000).toFixed(1)}万` : "—";
        const p50Text = g.heatMedian !== null ? String(Math.round(g.heatMedian)) : `样本<3(${String(g.heatKnownCount)})`;
        const p75Text = g.heatP75 !== null ? String(Math.round(g.heatP75)) : "—";
        const ratioText = g.newBookRatio !== null ? g.newBookRatio.toFixed(2) : "—";
        lines.push(`| ${g.genre} | ${String(g.workCount)} | ${String(g.newBookCount)} | ${wordsText} | ${p50Text} | ${p75Text} | ${ratioText} | ${flags.join("、") || "正常"} |`);
    }

    if (report.crossBoardBreakouts.length > 0) {
        lines.push("", "## 新书榜 ∩ 大盘榜 双榜突围新锐");
        for (const b of report.crossBoardBreakouts.slice(0, 8)) {
            const dens = b.heatPer10kWords !== null ? `，密度 ${String(b.heatPer10kWords)}/万字` : "";
            lines.push(`- 《${b.title}》（${b.author} · ${b.mainCategory}）：最佳 #${String(b.bestRank)}${dens}`);
        }
    }

    if (report.trends.trendAvailable) {
        lines.push("", `## 时序异动（对比 ${report.trends.baselineDate ?? ""}，间隔 ${String(report.trends.actualIntervalDays ?? 0)} 天）`);
        lines.push(`- 新晋上榜：${String(report.trends.entered.length)} 本｜飙升（≥5名或+15%）：${String(report.trends.surging.length)} 本｜掉出榜单：${String(report.trends.dropped.length)} 本`);
        for (const s of report.trends.surging.slice(0, 5)) {
            const deltaText = s.heatDeltaPct !== null ? `（热度 ${s.heatDeltaPct >= 0 ? "+" : ""}${String(s.heatDeltaPct)}%）` : "";
            lines.push(`  - 飙升：《${s.title}》 #${String(s.previousRank ?? "?")} → #${String(s.currentRank ?? "?")}${deltaText}`);
        }
    }

    if (report.topTags.length > 0) {
        lines.push("", `## 高频标签：${report.topTags.slice(0, 12).map((t) => `${t.tag}(${String(t.count)})`).join("、")}`);
    }
    if (report.titleGrams.length > 0) {
        lines.push(`## 书名高频构词：${report.titleGrams.slice(0, 12).map((g) => `${g.gram}(${String(g.count)})`).join("、")}`);
    }

    const joined = lines.join("\n");
    return joined.length <= OVERVIEW_MARKDOWN_MAX_CHARS
        ? joined
        : `${joined.slice(0, OVERVIEW_MARKDOWN_MAX_CHARS - 20)}\n…（已按预算截断）`;
}
