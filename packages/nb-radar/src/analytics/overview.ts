/**
 * 零大模型确定性统计聚合引擎 v2（docs/specs/radar/analytics-and-tools.md 输出 1–6）。
 *
 * 核心不变量：
 * 1. 严格在同一 `(platform, metricGroup)` 内聚合数值指标，绝不跨平台或异口径求均值；
 * 2. 仅折叠 `RadarBoardDescriptor.aliases` 声明（或同源路由）且满足 `minExpectedItems` 的 100% 重合镜像榜，
 *    小榜/残榜巧合只记 `suspectedDuplicateBoards`；
 * 3. 双轨 `newBookRatio`（同口径 `heat-ratio` vs 异口径/纯名次 `seat-penetration` vs `new-board-uncollected`）
 *    与 `>= 2,000,000` 字 `veteranMonopoly` 诚实提示，全面禁绝无曝光分母的主观夸大判词；
 * 4. 跨期同时输出 `boardMedianDelta` 与 `matchedSampleMedianDelta`；
 * 5. 多日差分严格执行 `Top min(D1, D2)` 共同深度守卫、周期清零榜跨期 `periodResetCrossed`（`deltaPct = null`）
 *    以及 `consecutiveDaysOnBoard` / `observedPeriodsCount` / `firstSeenOnBoardAt` 三口径分离；
 * 6. 标签与组合词每部作品至多计 1 票，`tagCombos[]` 要求 `>= 3` 本共现并附 `liftRatio` 与榜尾反例 `counterExamples`。
 */

import {
    computeSourcePeriodKey,
    resolveRadarTextLiteral,
} from "../contracts";
import type {
    BoardRankRef,
    BoardTrends,
    CrossBoardBreakoutItem,
    FoldedBoardInfo,
    GenderChannel,
    GenreDistributionItem,
    MetricDescriptor,
    NewBookRatioQualification,
    NormalizedRankEntry,
    NormalizedWork,
    PlatformId,
    PlatformOverviewReport,
    RadarBoardDescriptor,
    SampledWorkItem,
    SampleStratum,
    SampleWorksFilter,
    SkippedBoardInfo,
    TagComboExample,
    TagComboLiftItem,
    TagStatItem,
    TitleGramItem,
    TrendEntryItem,
    TrendExitKind,
} from "../contracts";
import {detectNonfictionWork} from "./nonfiction";

export const INTRO_SNIPPET_DEFAULT_CODEPOINTS = 100;
export const INTRO_SNIPPET_MAX_CODEPOINTS = 120;
export const OVERVIEW_MARKDOWN_MAX_CHARS = 12_000;
export const TAG_SYNONYM_TABLE_VERSION = "radar-tag-synonym-v1" as const;
export const VETERAN_CONCENTRATION_NOTE = "本次新榜未见，主榜长篇集中" as const;

const TAG_SYNONYM_MAP: Readonly<Record<string, string>> = {
    系统流: "系统",
    金手指系统: "系统",
    无限: "无限流",
    克系: "克苏鲁",
    诡异: "民俗诡异",
    种田文: "种田",
    年代: "年代文",
};

const INTRO_TROPE_KEYWORDS = [
    "重生", "穿越", "穿书", "快穿", "系统", "面板", "空间", "直播",
    "退婚", "家族", "群像", "克苏鲁", "规则怪谈", "民俗", "扎纸", "诡异",
    "苟道", "长生", "词条", "模拟器", "领主", "基建", "机甲", "星际",
    "末世", "囤货", "天灾", "马甲", "团宠", "读心", "追妻", "迪化",
] as const;

export function normalizeTagTerm(raw: string): string {
    const trimmed = raw.trim();
    return TAG_SYNONYM_MAP[trimmed] ?? trimmed;
}

export function truncateIntroSnippet(
    intro: string,
    maxCodepoints: number = INTRO_SNIPPET_DEFAULT_CODEPOINTS,
): string {
    const cappedLimit = Math.min(INTRO_SNIPPET_MAX_CODEPOINTS, Math.max(20, maxCodepoints));
    const clean = intro.replace(/\s+/gu, " ").trim();
    const cps = Array.from(clean);
    if (cps.length <= cappedLimit) return clean;
    return `${cps.slice(0, Math.max(1, cappedLimit - 1)).join("")}…`;
}

export function computeHeatPer10kWords(primaryHeat: number | null, wordCount: number | null): number | null {
    if (primaryHeat === null || !Number.isFinite(primaryHeat) || primaryHeat <= 0) return null;
    if (wordCount === null || !Number.isFinite(wordCount) || wordCount <= 0) return null;
    const wanWords = Math.max(1, wordCount / 10_000);
    return Math.round((primaryHeat / wanWords) * 100) / 100;
}

/**
 * `(n - 1)p` 线性插值分位数（radar.analytics 术语与参与者）：
 * 中间插值保留完整浮点精度，输出时按两位小数舍入（如 `[10, 20, 30, 40]` 的 P25/P50/P75 精确为 `17.5 / 25 / 32.5`）。
 */
export function computeLinearQuantile(sorted: readonly number[], p: number): number | null {
    if (sorted.length === 0) return null;
    if (sorted.length === 1) return Math.round(sorted[0]! * 100) / 100;
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.min(sorted.length - 1, lo + 1);
    const frac = idx - lo;
    const interpolated = sorted[lo]! + frac * (sorted[hi]! - sorted[lo]!);
    return Math.round(interpolated * 100) / 100;
}

function round2(val: number): number {
    return Math.round(val * 100) / 100;
}

function round4(val: number): number {
    return Math.round(val * 10_000) / 10_000;
}

function isNewBookSourceBoard(board: RadarBoardDescriptor): boolean {
    return (
        board.boardKind === "new_rank" ||
        board.boardKind === "library_new" ||
        board.boardKind === "rookie_author_rank"
    );
}

function isMainRankBoard(board: RadarBoardDescriptor): boolean {
    return board.boardKind === "rank" || board.boardKind === "finished_rank";
}

function areDeclaredBoardAliases(a: RadarBoardDescriptor | undefined, b: RadarBoardDescriptor | undefined): boolean {
    if (a === undefined || b === undefined) return false;
    if (a.aliases?.includes(b.boardId) === true || b.aliases?.includes(a.boardId) === true) {
        return true;
    }
    if (a.sourceUrl && b.sourceUrl && a.sourceUrl === b.sourceUrl) {
        return true;
    }
    return false;
}

function daysBetweenDateStamps(earlier: string, later: string): number {
    const t1 = Date.parse(`${earlier}T00:00:00Z`);
    const t2 = Date.parse(`${later}T00:00:00Z`);
    if (Number.isNaN(t1) || Number.isNaN(t2)) return 0;
    return Math.max(0, Math.round((t2 - t1) / 86_400_000));
}

function shiftDateStampByDays(dateStamp: string, deltaDays: number): string {
    const ms = Date.parse(`${dateStamp}T00:00:00Z`);
    if (Number.isNaN(ms)) return dateStamp;
    return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function computeStreakMetrics(
    targetDate: string,
    dates: ReadonlySet<string> | undefined,
): {
    readonly consecutiveDaysOnBoard: number;
    readonly observedPeriodsCount: number;
    readonly firstSeenOnBoardAt: string | null;
} {
    if (dates === undefined || dates.size === 0) {
        return {
            consecutiveDaysOnBoard: 1,
            observedPeriodsCount: 1,
            firstSeenOnBoardAt: targetDate,
        };
    }
    const sorted = [...dates].sort();
    const observedPeriodsCount = Math.max(1, sorted.length);
    const firstSeenOnBoardAt = sorted[0] ?? targetDate;

    let consecutive = 0;
    let cursor = targetDate;
    // 若当前日期本身在集合或仅统计截至 targetDate 的无断日连续段
    if (!dates.has(cursor)) {
        consecutive = 1;
    } else {
        while (dates.has(cursor)) {
            consecutive += 1;
            cursor = shiftDateStampByDays(cursor, -1);
        }
    }
    return {
        consecutiveDaysOnBoard: Math.max(1, consecutive),
        observedPeriodsCount,
        firstSeenOnBoardAt,
    };
}

function isRookieAuthorEvidence(work: NormalizedWork, inRookieBoard: boolean): {readonly known: boolean; readonly isRookie: boolean} {
    const hasCount = typeof work.authorWorkCount === "number" && work.authorWorkCount > 0;
    const tier = work.authorTier?.trim() ?? "";
    const hasTier = tier !== "";
    if (!inRookieBoard && !hasCount && !hasTier) {
        return {known: false, isRookie: false};
    }
    const tierRookie = hasTier && /(?:新晋|新人|首书|见习|Lv\.?\s*1\b)/iu.test(tier);
    const countRookie = hasCount && work.authorWorkCount === 1 && work.authorWorkCountBasis === "platform-reported";
    return {
        known: true,
        isRookie: inRookieBoard || tierRookie || countRookie,
    };
}

export interface AggregateOverviewInput {
    readonly platform: PlatformId;
    readonly displayName: string;
    readonly snapshotDate: string;
    readonly observedAt?: string | null;
    readonly sliceIds?: readonly string[];
    readonly boards: readonly RadarBoardDescriptor[];
    readonly metrics: readonly MetricDescriptor[];
    readonly entries: readonly NormalizedRankEntry[];
    readonly mainBoardId?: string;
    readonly newBookBoardId?: string;
    readonly compareDays?: number;
    readonly categoryKeyword?: string;
    readonly baselineDate?: string | null;
    readonly baselineEntries?: readonly NormalizedRankEntry[];
    readonly historyDatesByWork?: ReadonlyMap<string, ReadonlySet<string>>;
    readonly dailyWordsByWork?: ReadonlyMap<string, number | null>;
    readonly collectedChaptersByWork?: ReadonlyMap<string, number>;
    readonly commentTextsByWork?: ReadonlyMap<string, readonly string[]>;
    readonly skippedBoards?: readonly SkippedBoardInfo[];
    readonly genderChannel?: GenderChannel;
    readonly metricGroup?: string;
    readonly excludeNonfiction?: boolean;
}

export function aggregatePlatformOverview(input: AggregateOverviewInput): PlatformOverviewReport {
    const excludeNonfiction = input.excludeNonfiction !== false;
    const boardById = new Map<string, RadarBoardDescriptor>();
    for (const b of input.boards) {
        boardById.set(b.boardId, b);
        for (const alias of b.aliases ?? []) {
            if (!boardById.has(alias)) boardById.set(alias, b);
        }
    }
    const metricByKey = new Map<string, MetricDescriptor>();
    for (const m of input.metrics) metricByKey.set(m.key, m);

    // 1. 过滤实时更新流（如起点 `update` 默认不混入热度排行榜聚合）与所选频道/指定主新榜
    const channelMatches = (b: RadarBoardDescriptor | undefined, fallbackChannel: GenderChannel): boolean => {
        if (input.genderChannel === undefined || input.genderChannel === "mixed") return true;
        const g = b?.genderChannel ?? fallbackChannel;
        return g === input.genderChannel || g === "mixed";
    };

    const allowedExplicitBoards =
        input.mainBoardId !== undefined || input.newBookBoardId !== undefined
            ? new Set([input.mainBoardId, input.newBookBoardId].filter((x): x is string => typeof x === "string" && x !== ""))
            : null;

    const channelEntries = input.entries.filter((e) => {
        const b = boardById.get(e.boardId);
        if (b?.includeInHeatAggregation === false && allowedExplicitBoards?.has(e.boardId) !== true) {
            return false;
        }
        if (allowedExplicitBoards !== null && !allowedExplicitBoards.has(e.boardId)) {
            // 若仅指定了 mainBoardId 而未指定 newBookBoardId，仍保留同频新书源以算双轨 newBookRatio
            if (input.mainBoardId !== undefined && input.newBookBoardId === undefined && b !== undefined && isNewBookSourceBoard(b)) {
                return channelMatches(b, e.work.genderChannel);
            }
            if (input.newBookBoardId !== undefined && input.mainBoardId === undefined && b !== undefined && isMainRankBoard(b)) {
                return channelMatches(b, e.work.genderChannel);
            }
            return false;
        }
        return channelMatches(b, e.work.genderChannel);
    });

    const catKw = input.categoryKeyword?.trim().toLowerCase();
    const keywordFilteredEntries = catKw && catKw !== ""
        ? channelEntries.filter((e) => {
              const hay = `${e.work.mainCategory} ${e.work.subCategory} ${e.work.tags.join(" ")}`.toLowerCase();
              return hay.includes(catKw);
          })
        : channelEntries;

    // 2. 严谨镜像榜折叠（radar.analytics 输出 1）：仅折叠显式别名/同源路由且满足 minExpectedItems 的 100% 同序列切片
    const entriesByBoard = new Map<string, NormalizedRankEntry[]>();
    for (const entry of keywordFilteredEntries) {
        let arr = entriesByBoard.get(entry.boardId);
        if (arr === undefined) {
            arr = [];
            entriesByBoard.set(entry.boardId, arr);
        }
        arr.push(entry);
    }

    const signatureOwner = new Map<string, string>();
    const foldedDuplicateBoards: FoldedBoardInfo[] = [];
    const suspectedDuplicateBoards: FoldedBoardInfo[] = [];
    const activeBoardIds = new Set<string>();

    for (const [boardId, list] of [...entriesByBoard.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        if (list.length === 0) continue;
        const sortedList = [...list].sort((a, b) => a.rankPos - b.rankPos || a.work.workUid.localeCompare(b.work.workUid));
        const signature = sortedList.map((e) => `${String(e.rankPos)}:${e.work.workUid}`).join("|");
        const existingOwner = signatureOwner.get(signature);
        if (existingOwner !== undefined && existingOwner !== boardId) {
            const ownerDesc = boardById.get(existingOwner);
            const currDesc = boardById.get(boardId);
            const minReq = currDesc?.minExpectedItems ?? 5;
            if (areDeclaredBoardAliases(ownerDesc, currDesc) && sortedList.length >= minReq) {
                foldedDuplicateBoards.push({boardId, duplicateOf: existingOwner, matchKind: "declared_alias"});
                continue;
            }
            suspectedDuplicateBoards.push({boardId, duplicateOf: existingOwner, matchKind: "suspected_small_board"});
            activeBoardIds.add(boardId);
        } else {
            signatureOwner.set(signature, boardId);
            activeBoardIds.add(boardId);
        }
    }

    const dedupedBoardEntries = keywordFilteredEntries.filter((e) => activeBoardIds.has(e.boardId));

    // 选定本次主热度指标与口径组：优先取指定主榜或活动主榜绑定的 primaryMetricKey
    const mainBoardDesc =
        (input.mainBoardId !== undefined ? boardById.get(input.mainBoardId) : undefined) ??
        [...activeBoardIds].map((id) => boardById.get(id)).find((b) => b !== undefined && b.boardKind === "rank");

    const primaryMetricDesc: MetricDescriptor | null = (() => {
        if (input.metricGroup !== undefined) {
            return (
                input.metrics.find((m) => m.metricGroup === input.metricGroup && m.primary) ??
                input.metrics.find((m) => m.metricGroup === input.metricGroup && (m.valueKind ?? "number") === "number") ??
                null
            );
        }
        if (mainBoardDesc !== undefined) {
            if (mainBoardDesc.primaryMetricKey === null) return null;
            return metricByKey.get(mainBoardDesc.primaryMetricKey) ?? null;
        }
        return (
            input.metrics.find((m) => m.primary && (m.valueKind ?? "number") === "number" && m.temporalKind !== "rank_only") ??
            input.metrics.find((m) => (m.valueKind ?? "number") === "number" && m.temporalKind !== "rank_only") ??
            null
        );
    })();

    const targetMetricGroup =
        input.metricGroup ??
        primaryMetricDesc?.metricGroup ??
        mainBoardDesc?.metricGroup ??
        `${input.platform}_rank_only`;

    // 3. 非虚构识别剔除（radar.analytics 输出 2）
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

    let perGenreCap: number | null = null;
    for (const bId of activeBoardIds) {
        const b = boardById.get(bId);
        if (b?.perGenreCap !== undefined && b.perGenreCap !== null && b.perGenreCap > 0) {
            perGenreCap = perGenreCap === null ? b.perGenreCap : Math.max(perGenreCap, b.perGenreCap);
        }
    }
    const isEqualCapped = perGenreCap !== null;

    const sparseThresholds = [...activeBoardIds]
        .map((id) => {
            const b = boardById.get(id);
            if (b?.sparseThreshold !== undefined && b.sparseThreshold > 0) return b.sparseThreshold;
            if (b?.plannedDepth !== undefined && b.plannedDepth <= 10) return 10;
            return 15;
        });
    const sparseThreshold = sparseThresholds.length > 0 ? Math.min(...sparseThresholds) : 15;

    const skippedBoards = [...(input.skippedBoards ?? [])];
    const skippedBoardIdSet = new Set(skippedBoards.map((s) => s.boardId));

    // 判断新书对照源采集状态与口径同构性
    const collectedNewBoardIds = [...activeBoardIds].filter((bId) => {
        if (input.newBookBoardId !== undefined) return bId === input.newBookBoardId;
        const b = boardById.get(bId);
        return b !== undefined ? isNewBookSourceBoard(b) : /new|library/iu.test(bId);
    });
    const skippedNewBoards = skippedBoards.filter((s) => {
        if (input.newBookBoardId !== undefined) return s.boardId === input.newBookBoardId;
        const b = boardById.get(s.boardId);
        return b !== undefined ? isNewBookSourceBoard(b) : /new|library/iu.test(s.boardId);
    });
    const declaredNewBoardsForChannel = input.boards.filter((b) => {
        if (input.newBookBoardId !== undefined) return b.boardId === input.newBookBoardId;
        return isNewBookSourceBoard(b) && channelMatches(b, "mixed");
    });

    const collectedMainBoardIds = [...activeBoardIds].filter((bId) => {
        if (input.mainBoardId !== undefined) return bId === input.mainBoardId;
        const b = boardById.get(bId);
        return b !== undefined ? isMainRankBoard(b) : !/new|library/iu.test(bId);
    });

    const resolveBoardMetricGroup = (b: RadarBoardDescriptor | undefined): string | null => {
        if (b === undefined) return targetMetricGroup;
        if (b.primaryMetricKey === null) return null;
        const m = metricByKey.get(b.primaryMetricKey);
        return m?.metricGroup ?? b.metricGroup ?? null;
    };

    const mainMetricGroups = new Set(
        collectedMainBoardIds.map((id) => resolveBoardMetricGroup(boardById.get(id))).filter((g): g is string => g !== null),
    );
    const newMetricGroups = new Set(
        collectedNewBoardIds.map((id) => resolveBoardMetricGroup(boardById.get(id))).filter((g): g is string => g !== null),
    );
    const sharesSameMetricGroup =
        primaryMetricDesc !== null &&
        mainMetricGroups.has(targetMetricGroup) &&
        newMetricGroups.has(targetMetricGroup);

    // 汇总基期同口径组作品热度供换样分离对比
    const baselineHeatByGenreAndWork = new Map<string, Map<string, number | null>>();
    for (const baseEntry of input.baselineEntries ?? []) {
        if (excludeNonfiction && excludedWorkUids.has(baseEntry.work.workUid)) continue;
        const b = boardById.get(baseEntry.boardId);
        if (!channelMatches(b, baseEntry.work.genderChannel)) continue;
        const bGroup = resolveBoardMetricGroup(b);
        const val =
            bGroup === targetMetricGroup &&
            baseEntry.primaryMetricValue !== null &&
            Number.isFinite(baseEntry.primaryMetricValue)
                ? baseEntry.primaryMetricValue
                : null;
        const genre = baseEntry.work.mainCategory.trim() || "未分类";
        let gMap = baselineHeatByGenreAndWork.get(genre);
        if (gMap === undefined) {
            gMap = new Map();
            baselineHeatByGenreAndWork.set(genre, gMap);
        }
        const prev = gMap.get(baseEntry.work.workUid);
        if (prev === undefined || (val !== null && (prev === null || val > prev))) {
            gMap.set(baseEntry.work.workUid, val);
        }
    }

    interface AggregatedWork {
        readonly work: NormalizedWork;
        readonly boards: Set<string>;
        readonly boardRanks: Map<string, BoardRankRef>;
        bestRank: number;
        bestRankBoardId: string;
        bestRankCoveredDepth: number;
        metricValueInGroup: number | null;
        inNewBoard: boolean;
        inMainBoard: boolean;
        inRookieAuthorBoard: boolean;
        maxCoveredDepth: number;
    }

    const sliceIdSet = new Set<string>(input.sliceIds ?? []);
    let latestObservedAt: string | null = input.observedAt ?? null;
    const workMap = new Map<string, AggregatedWork>();

    for (const entry of validEntries) {
        if (entry.sliceId) sliceIdSet.add(entry.sliceId);
        if (entry.observedAt && (latestObservedAt === null || entry.observedAt > latestObservedAt)) {
            latestObservedAt = entry.observedAt;
        }
        const board = boardById.get(entry.boardId);
        const entryGroup = resolveBoardMetricGroup(board);
        const matchesGroup = primaryMetricDesc !== null && entryGroup === targetMetricGroup;
        const heatVal = matchesGroup && entry.primaryMetricValue !== null && Number.isFinite(entry.primaryMetricValue)
            ? entry.primaryMetricValue
            : null;
        const isNew = input.newBookBoardId !== undefined
            ? entry.boardId === input.newBookBoardId
            : (board !== undefined ? isNewBookSourceBoard(board) : /new|library/iu.test(entry.boardId));
        const isMain = input.mainBoardId !== undefined
            ? entry.boardId === input.mainBoardId
            : (board !== undefined ? isMainRankBoard(board) : !isNew);
        const isRookie = board?.boardKind === "rookie_author_rank";
        const coveredDepth = entry.coveredDepth ?? board?.plannedDepth ?? entriesByBoard.get(entry.boardId)?.length ?? entry.rankPos;

        const rankRef: BoardRankRef = {
            boardId: entry.boardId,
            sliceId: entry.sliceId ?? `${entry.boardId}@${input.snapshotDate}`,
            rankPos: entry.rankPos,
            coveredDepth,
        };

        let agg = workMap.get(entry.work.workUid);
        if (agg === undefined) {
            const brMap = new Map<string, BoardRankRef>([[entry.boardId, rankRef]]);
            agg = {
                work: entry.work,
                boards: new Set([entry.boardId]),
                boardRanks: brMap,
                bestRank: entry.rankPos,
                bestRankBoardId: entry.boardId,
                bestRankCoveredDepth: coveredDepth,
                metricValueInGroup: heatVal,
                inNewBoard: isNew,
                inMainBoard: isMain,
                inRookieAuthorBoard: isRookie,
                maxCoveredDepth: coveredDepth,
            };
            workMap.set(entry.work.workUid, agg);
        } else {
            agg.boards.add(entry.boardId);
            const existingRef = agg.boardRanks.get(entry.boardId);
            if (existingRef === undefined || entry.rankPos < existingRef.rankPos) {
                agg.boardRanks.set(entry.boardId, rankRef);
            }
            if (entry.rankPos < agg.bestRank) {
                agg.bestRank = entry.rankPos;
                agg.bestRankBoardId = entry.boardId;
                agg.bestRankCoveredDepth = coveredDepth;
            }
            if (heatVal !== null && (agg.metricValueInGroup === null || heatVal > agg.metricValueInGroup)) {
                agg.metricValueInGroup = heatVal;
            }
            if (isNew) agg.inNewBoard = true;
            if (isMain) agg.inMainBoard = true;
            if (isRookie) agg.inRookieAuthorBoard = true;
            if (coveredDepth > agg.maxCoveredDepth) agg.maxCoveredDepth = coveredDepth;
        }
    }

    // 检查各跳过榜是否带有特定题材标签说明（如某子题材新书库单独因 cdp-unavailable 跳过）
    const isGenreNewBoardUncollected = (genre: string, genreChannelSet: ReadonlySet<GenderChannel>): boolean => {
        if (input.newBookBoardId !== undefined) {
            return skippedBoardIdSet.has(input.newBookBoardId) || !activeBoardIds.has(input.newBookBoardId);
        }
        // 若某跳过的书库/新榜显式对应该题材或对应该作品频道且该频道无任何已采新书源
        for (const sk of skippedNewBoards) {
            if (sk.label.includes(genre) || (sk.detail !== null && sk.detail.includes(genre))) {
                return true;
            }
        }
        if (collectedNewBoardIds.length === 0) {
            return skippedNewBoards.length > 0 || declaredNewBoardsForChannel.length > 0;
        }
        // 若该题材仅属某一性别频道（如女频），但已采新榜全部是另一频道，且该频道的新榜在跳过列表中
        const hasChannelCollectedNew = collectedNewBoardIds.some((id) => {
            const b = boardById.get(id);
            return b === undefined || b.genderChannel === "mixed" || genreChannelSet.has(b.genderChannel);
        });
        if (!hasChannelCollectedNew) {
            return true;
        }
        return false;
    };

    // 4. 分题材分布、双轨 newBookRatio、真新人占比与换样分离（radar.analytics 输出 3）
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
        const mainBoardWorkCount = mainBooks.length;
        const newBookCount = newBooks.length;
        const newSharePct = workCount > 0 ? Math.round((newBookCount / workCount) * 1000) / 10 : 0;
        const coveredDepth = items.reduce((m, i) => Math.max(m, i.maxCoveredDepth), 0);

        const wordCounts = items
            .map((i) => i.work.wordCount)
            .filter((w): w is number => w !== null && Number.isFinite(w) && w > 0)
            .sort((a, b) => a - b);
        const medianWordRaw = computeLinearQuantile(wordCounts, 0.5);
        const medianWordCount = medianWordRaw !== null ? Math.round(medianWordRaw) : null;

        const mainWords = mainBooks
            .map((i) => i.work.wordCount)
            .filter((w): w is number => w !== null && Number.isFinite(w) && w > 0)
            .sort((a, b) => a - b);
        const mainMedianWordRaw = computeLinearQuantile(mainWords, 0.5);
        const mainMedianWordCount = mainMedianWordRaw !== null ? Math.round(mainMedianWordRaw) : null;

        const heats = items
            .map((i) => i.metricValueInGroup)
            .filter((h): h is number => h !== null && Number.isFinite(h))
            .sort((a, b) => a - b);
        const heatKnownCount = heats.length;
        const heatMissingReason = primaryMetricDesc === null
            ? "rank-only-board"
            : heatKnownCount === 0
                ? "partial-missing-heat"
                : heatKnownCount < 3
                    ? "insufficient-heat-samples"
                    : null;

        const enoughHeat = heatKnownCount >= 3;
        const heatP25 = enoughHeat ? computeLinearQuantile(heats, 0.25) : null;
        const heatMedian = enoughHeat ? computeLinearQuantile(heats, 0.5) : null;
        const heatP75 = enoughHeat ? computeLinearQuantile(heats, 0.75) : null;
        const heatMax = heats.length > 0 ? heats[heats.length - 1]! : null;

        const genreChannels = new Set<GenderChannel>(items.map((i) => i.work.genderChannel));
        const uncollectedNew = isGenreNewBoardUncollected(genre, genreChannels);

        let veteranMonopoly = false;
        let veteranMonopolyNote: string | null = null;
        let newBookRatio: number | null = null;
        let qualification: NewBookRatioQualification;

        if (uncollectedNew) {
            qualification = {
                status: "incomparable",
                basis: null,
                reason: "new-board-uncollected",
                numeratorCount: 0,
                denominatorCount: mainBoardWorkCount,
                value: null,
                rankPercentileScore: null,
            };
        } else if (newBookCount === 0) {
            if (mainBoardWorkCount >= 3 && mainMedianWordCount !== null && mainMedianWordCount >= 2_000_000) {
                veteranMonopoly = true;
                veteranMonopolyNote = VETERAN_CONCENTRATION_NOTE;
            }
            qualification = {
                status: "descriptive-only",
                basis: null,
                reason: veteranMonopoly ? "new-board-zero-veteran-concentrated" : "new-board-zero-in-genre",
                numeratorCount: 0,
                denominatorCount: mainBoardWorkCount,
                value: null,
                rankPercentileScore: 0,
            };
        } else if (sharesSameMetricGroup) {
            const newHeats = newBooks
                .map((i) => i.metricValueInGroup)
                .filter((h): h is number => h !== null && Number.isFinite(h))
                .sort((a, b) => a - b);
            const mainHeats = mainBooks
                .map((i) => i.metricValueInGroup)
                .filter((h): h is number => h !== null && Number.isFinite(h))
                .sort((a, b) => a - b);

            if (newHeats.length >= 3 && mainHeats.length >= 3) {
                const newMed = computeLinearQuantile(newHeats, 0.5)!;
                const mainMed = computeLinearQuantile(mainHeats, 0.5)!;
                if (mainMed > 0) {
                    newBookRatio = round4(newMed / mainMed);
                    qualification = {
                        status: "computable",
                        basis: "heat-ratio",
                        reason: null,
                        numeratorCount: newHeats.length,
                        denominatorCount: mainHeats.length,
                        denominatorSource: "main_board",
                        numeratorMedian: round2(newMed),
                        denominatorMedian: round2(mainMed),
                        value: newBookRatio,
                        rankPercentileScore: null,
                    };
                } else {
                    qualification = {
                        status: "incomparable",
                        basis: "heat-ratio",
                        reason: "main-median-zero",
                        numeratorCount: newHeats.length,
                        denominatorCount: mainHeats.length,
                        denominatorSource: "main_board",
                        numeratorMedian: round2(newMed),
                        denominatorMedian: round2(mainMed),
                        value: null,
                        rankPercentileScore: null,
                    };
                }
            } else {
                qualification = {
                    status: "incomparable",
                    basis: "heat-ratio",
                    reason: "insufficient-heat-samples",
                    numeratorCount: newHeats.length,
                    denominatorCount: mainHeats.length,
                    denominatorSource: "main_board",
                    value: null,
                    rankPercentileScore: null,
                };
            }
        } else {
            // 异口径或纯名次榜：走大盘新锐席位渗透率（basis: "seat-penetration"，范围 [0, 1]）
            if (mainBoardWorkCount >= 3) {
                const isEmergent = (agg: AggregatedWork) =>
                    agg.inNewBoard || (agg.work.wordCount !== null && agg.work.wordCount > 0 && agg.work.wordCount <= 500_000);
                const mainEmergent = mainBooks.filter(isEmergent);
                const unionEmergent = items.filter(isEmergent);
                const usesMainDenominator = mainEmergent.length > 0;
                const numerator = usesMainDenominator ? mainEmergent.length : unionEmergent.length;
                const denominator = usesMainDenominator ? mainBoardWorkCount : items.length;
                newBookRatio = round4(numerator / Math.max(1, denominator));
                const scoredSource = usesMainDenominator ? mainEmergent : unionEmergent;
                const meanPercentile = scoredSource.length > 0
                    ? round4(
                          scoredSource.reduce((acc, agg) => {
                              const depth = Math.max(agg.bestRank, agg.bestRankCoveredDepth, 1);
                              return acc + (depth - agg.bestRank + 1) / depth;
                          }, 0) / scoredSource.length,
                      )
                    : 0;
                qualification = {
                    status: "computable",
                    basis: "seat-penetration",
                    reason: null,
                    numeratorCount: numerator,
                    denominatorCount: denominator,
                    denominatorSource: usesMainDenominator ? "main_board" : "union_dedup",
                    value: newBookRatio,
                    rankPercentileScore: meanPercentile,
                };
            } else {
                qualification = {
                    status: "incomparable",
                    basis: "seat-penetration",
                    reason: "insufficient-main-samples",
                    numeratorCount: newBookCount,
                    denominatorCount: mainBoardWorkCount,
                    denominatorSource: "main_board",
                    value: null,
                    rankPercentileScore: null,
                };
            }
        }

        // 真新人占比 rookieShare
        let authorKnownCount = 0;
        let rookieCount = 0;
        const rookiePool = newBooks.length > 0 ? newBooks : items;
        for (const item of rookiePool) {
            const ev = isRookieAuthorEvidence(item.work, item.inRookieAuthorBoard);
            if (ev.known) {
                authorKnownCount += 1;
                if (ev.isRookie) rookieCount += 1;
            }
        }
        const rookieShare = authorKnownCount > 0 ? round4(rookieCount / authorKnownCount) : null;

        // 换样效应与同书真实增长分离（boardMedianDelta vs matchedSampleMedianDelta）
        const baseGenreMap = baselineHeatByGenreAndWork.get(genre);
        let boardMedianDelta: number | null = null;
        let matchedSampleMedianDelta: number | null = null;
        let matchedCount = 0;
        let rotatedInCount = 0;

        if (baseGenreMap !== undefined && baseGenreMap.size > 0) {
            const baseHeats = [...baseGenreMap.values()]
                .filter((v): v is number => v !== null && Number.isFinite(v))
                .sort((a, b) => a - b);
            const baseMed = baseHeats.length >= 3 ? computeLinearQuantile(baseHeats, 0.5) : null;
            if (heatMedian !== null && baseMed !== null) {
                boardMedianDelta = round2(heatMedian - baseMed);
            }

            const matchedDeltas: number[] = [];
            for (const item of items) {
                if (!baseGenreMap.has(item.work.workUid)) {
                    rotatedInCount += 1;
                    continue;
                }
                const prevVal = baseGenreMap.get(item.work.workUid) ?? null;
                if (item.metricValueInGroup !== null && prevVal !== null) {
                    matchedDeltas.push(item.metricValueInGroup - prevVal);
                }
            }
            matchedCount = matchedDeltas.length;
            if (matchedDeltas.length > 0) {
                matchedDeltas.sort((a, b) => a - b);
                matchedSampleMedianDelta = computeLinearQuantile(matchedDeltas, 0.5);
            }
        }

        const genreTagCounts = new Map<string, number>();
        for (const item of items) {
            const distinctTags = new Set(item.work.tags.map(normalizeTagTerm).filter(Boolean));
            for (const tag of distinctTags) {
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
            mainBoardWorkCount,
            newBookCount,
            newSharePct,
            coveredDepth,
            isEqualCapped,
            medianWordCount,
            mainMedianWordCount,
            heatKnownCount,
            heatMissingReason,
            heatP25,
            heatMedian,
            heatP75,
            heatMax,
            newBookRatio,
            newBookRatioQualification: qualification,
            veteranMonopoly,
            veteranMonopolyNote,
            rookieShare,
            authorKnownCount,
            boardMedianDelta,
            matchedSampleMedianDelta,
            matchedCount,
            rotatedInCount,
            sparse: workCount < sparseThreshold,
            topTags,
        });
    }

    genres.sort((a, b) => (b.heatMedian ?? -1) - (a.heatMedian ?? -1) || b.workCount - a.workCount || a.genre.localeCompare(b.genre));

    // 5. 当期双榜同时在榜作品（radar.analytics 输出 5）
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
            boardRanks: [...agg.boardRanks.values()].sort((a, b) => a.rankPos - b.rankPos || a.boardId.localeCompare(b.boardId)),
            bestRank: agg.bestRank,
            bestRankBoardId: agg.bestRankBoardId,
            bestRankCoveredDepth: agg.bestRankCoveredDepth,
        }))
        .sort((a, b) => (b.primaryMetricValue ?? -1) - (a.primaryMetricValue ?? -1) || a.bestRank - b.bestRank)
        .slice(0, 15);

    // 6. 多日趋势差分、周期重置保护与可比深度守卫（radar.analytics 输出 4）
    const trends = computeBoardTrends({
        targetDate: input.snapshotDate,
        requestedCompareDays: input.compareDays ?? 1,
        currentEntries: validEntries,
        baselineDate: input.baselineDate ?? null,
        baselineEntries: (input.baselineEntries ?? []).filter((e) => !excludedWorkUids.has(e.work.workUid)),
        historyDatesByWork: input.historyDatesByWork,
        boardById,
        metricByKey,
        targetMetricGroup,
    });

    // 7. 四个独立命名空间按书计票统计 + 二元组合词热度溢价 tagCombos（radar.analytics 输出 5）
    let untaggedWorkCount = 0;
    const allTagCounts = new Map<string, number>();
    const introKeywordCounts = new Map<string, number>();
    const commentKeywordCounts = new Map<string, number>();

    for (const agg of workMap.values()) {
        const distinctTags = new Set(agg.work.tags.map(normalizeTagTerm).filter(Boolean));
        if (distinctTags.size === 0) {
            untaggedWorkCount += 1;
        }
        for (const t of distinctTags) {
            allTagCounts.set(t, (allTagCounts.get(t) ?? 0) + 1);
        }

        const introHits = new Set<string>();
        for (const kw of INTRO_TROPE_KEYWORDS) {
            if (agg.work.introText.includes(kw)) introHits.add(kw);
        }
        for (const kw of introHits) {
            introKeywordCounts.set(kw, (introKeywordCounts.get(kw) ?? 0) + 1);
        }

        const workComments = input.commentTextsByWork?.get(agg.work.workUid) ?? [];
        if (workComments.length > 0) {
            const commentHits = new Set<string>();
            const joined = workComments.join("\n");
            for (const kw of INTRO_TROPE_KEYWORDS) {
                if (joined.includes(kw)) commentHits.add(kw);
            }
            for (const kw of commentHits) {
                commentKeywordCounts.set(kw, (commentKeywordCounts.get(kw) ?? 0) + 1);
            }
        }
    }

    const topTags: TagStatItem[] = [...allTagCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 20)
        .map(([tag, count]) => ({tag, count}));

    const introKeywords: TagStatItem[] = [...introKeywordCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 20)
        .map(([tag, count]) => ({tag, count}));

    const commentKeywords: TagStatItem[] = [...commentKeywordCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 20)
        .map(([tag, count]) => ({tag, count}));

    const titleGrams = extractTitleGrams([...workMap.values()].map((a) => a.work.title), 20);

    const newEntryWorkSet = new Set(trends.entered.map((e) => e.workUid));
    const tagCombos = computeTagComboLifts({
        works: [...workMap.values()].map((agg) => ({
            work: agg.work,
            bestRank: agg.bestRank,
            bestRankBoardId: agg.bestRankBoardId,
            primaryMetricValue: agg.metricValueInGroup,
        })),
        genreMedianMap: new Map(genres.map((g) => [g.genre, g.heatMedian])),
        baselineEntries: input.baselineEntries ?? [],
        newEntryWorkSet,
    });

    const reportWithoutSummary: Omit<PlatformOverviewReport, "markdownSummary"> = {
        platform: input.platform,
        displayName: input.displayName,
        snapshotDate: input.snapshotDate,
        observedAt: latestObservedAt,
        sliceIds: [...sliceIdSet].sort(),
        metricGroup: targetMetricGroup,
        primaryMetric: primaryMetricDesc,
        metrics: [...input.metrics],
        boardIds: [...activeBoardIds].sort(),
        foldedDuplicateBoards,
        suspectedDuplicateBoards,
        skippedBoards,
        isEqualCapped,
        perGenreCap,
        totalUniqueWorks: workMap.size,
        untaggedWorkCount,
        tagSynonymTableVersion: TAG_SYNONYM_TABLE_VERSION,
        excludedNonfictionCount: excludedWorkUids.size,
        genres,
        crossBoardBreakouts,
        trends,
        tagCombos,
        topTags,
        introKeywords,
        titleGrams,
        commentKeywords,
    };

    return {
        ...reportWithoutSummary,
        markdownSummary: renderOverviewMarkdown(reportWithoutSummary),
    };
}

export function computeTagComboLifts(input: {
    readonly works: readonly {
        readonly work: NormalizedWork;
        readonly bestRank: number;
        readonly bestRankBoardId: string;
        readonly primaryMetricValue: number | null;
    }[];
    readonly genreMedianMap?: ReadonlyMap<string, number | null>;
    readonly baselineEntries?: readonly NormalizedRankEntry[];
    readonly newEntryWorkSet?: ReadonlySet<string>;
    readonly limit?: number;
}): TagComboLiftItem[] {
    const extractWorkDistinctTags = (w: NormalizedWork): readonly string[] => {
        const set = new Set<string>();
        for (const raw of w.tags) {
            const norm = normalizeTagTerm(raw);
            if (norm !== "") set.add(norm);
        }
        // 当源站原生标签少于 2 项时，允许按每书至多 1 票补充确定性设定词（同一本书重复出现 20 次仍只计 1 票）
        if (set.size < 2 && w.introText) {
            for (const kw of INTRO_TROPE_KEYWORDS) {
                if (w.introText.includes(kw)) set.add(kw);
                if (set.size >= 8) break;
            }
        }
        return [...set].sort().slice(0, 12);
    };

    // 基期按书去重的标签组合占比
    const baselineWorksMap = new Map<string, NormalizedWork>();
    for (const e of input.baselineEntries ?? []) {
        if (!baselineWorksMap.has(e.work.workUid)) baselineWorksMap.set(e.work.workUid, e.work);
    }
    const baseTaggedCountByGenre = new Map<string, number>();
    const baseComboCount = new Map<string, number>();
    for (const bw of baselineWorksMap.values()) {
        const tags = extractWorkDistinctTags(bw);
        if (tags.length === 0) continue;
        const g = bw.mainCategory.trim() || "未分类";
        baseTaggedCountByGenre.set(g, (baseTaggedCountByGenre.get(g) ?? 0) + 1);
        baseTaggedCountByGenre.set("__all__", (baseTaggedCountByGenre.get("__all__") ?? 0) + 1);
        for (let i = 0; i < tags.length; i += 1) {
            for (let j = i + 1; j < tags.length; j += 1) {
                const key = `${tags[i]!}+${tags[j]!}`;
                baseComboCount.set(`${g}::${key}`, (baseComboCount.get(`${g}::${key}`) ?? 0) + 1);
                baseComboCount.set(`__all__::${key}`, (baseComboCount.get(`__all__::${key}`) ?? 0) + 1);
            }
        }
    }

    type WorkItem = (typeof input.works)[number];
    const taggedCountByGenre = new Map<string, number>();
    const genreComboBuckets = new Map<string, {readonly genre: string; readonly tags: [string, string]; readonly items: WorkItem[]}>();
    const globalComboBuckets = new Map<string, {readonly tags: [string, string]; readonly items: WorkItem[]}>();
    let globalTaggedComparable = 0;

    const allGlobalHeats: number[] = [];
    for (const item of input.works) {
        if (item.primaryMetricValue !== null && Number.isFinite(item.primaryMetricValue)) {
            allGlobalHeats.push(item.primaryMetricValue);
        }
        const tags = extractWorkDistinctTags(item.work);
        if (tags.length === 0) continue;
        globalTaggedComparable += 1;
        const g = item.work.mainCategory.trim() || "未分类";
        taggedCountByGenre.set(g, (taggedCountByGenre.get(g) ?? 0) + 1);

        // 每部作品对任意二元组合严格至多计 1 票
        for (let i = 0; i < tags.length; i += 1) {
            for (let j = i + 1; j < tags.length; j += 1) {
                const pair: [string, string] = [tags[i]!, tags[j]!];
                const comboKey = `${pair[0]}+${pair[1]}`;
                const gKey = `${g}::${comboKey}`;
                let gBucket = genreComboBuckets.get(gKey);
                if (gBucket === undefined) {
                    gBucket = {genre: g, tags: pair, items: []};
                    genreComboBuckets.set(gKey, gBucket);
                }
                gBucket.items.push(item);

                let allBucket = globalComboBuckets.get(comboKey);
                if (allBucket === undefined) {
                    allBucket = {tags: pair, items: []};
                    globalComboBuckets.set(comboKey, allBucket);
                }
                allBucket.items.push(item);
            }
        }
    }

    allGlobalHeats.sort((a, b) => a - b);
    const globalMedianHeat = allGlobalHeats.length >= 3 ? computeLinearQuantile(allGlobalHeats, 0.5) : null;

    const emittedComboKeys = new Set<string>();
    const results: TagComboLiftItem[] = [];

    const buildLiftItem = (
        comboKey: string,
        tags: [string, string],
        genreScope: string,
        scopeLookupKey: string,
        items: readonly WorkItem[],
        taggedComparable: number,
        baselineMedianHeat: number | null,
    ): TagComboLiftItem => {
        const workCount = items.length;
        const sharePct = round2((workCount / Math.max(1, taggedComparable)) * 100);
        const baseComparable = baseTaggedCountByGenre.get(scopeLookupKey) ?? 0;
        const baseHits = baseComboCount.get(`${scopeLookupKey}::${comboKey}`) ?? 0;
        const shareDeltaPct = baseComparable > 0
            ? round2(sharePct - (baseHits / baseComparable) * 100)
            : null;
        const newEntryCount = input.newEntryWorkSet !== undefined
            ? items.filter((i) => input.newEntryWorkSet!.has(i.work.workUid)).length
            : 0;

        const comboHeats = items
            .map((i) => i.primaryMetricValue)
            .filter((v): v is number => v !== null && Number.isFinite(v))
            .sort((a, b) => a - b);
        const comboMedianHeat = comboHeats.length >= 3 ? computeLinearQuantile(comboHeats, 0.5) : null;
        const liftRatio = comboMedianHeat !== null && baselineMedianHeat !== null && baselineMedianHeat > 0
            ? round4(comboMedianHeat / baselineMedianHeat)
            : null;

        const ranked = [...items].sort(
            (a, b) => (b.primaryMetricValue ?? -1) - (a.primaryMetricValue ?? -1) || a.bestRank - b.bestRank || a.work.workUid.localeCompare(b.work.workUid),
        );
        const toExample = (it: WorkItem): TagComboExample => ({
            workUid: it.work.workUid,
            title: it.work.title,
            author: it.work.authorRaw,
            bestRank: it.bestRank,
            boardId: it.bestRankBoardId,
            primaryMetricValue: it.primaryMetricValue,
        });
        const leaders = ranked.slice(0, 2).map(toExample);
        const leaderUids = new Set(leaders.map((l) => l.workUid));
        const counterExamples = [...ranked]
            .reverse()
            .filter((it) => !leaderUids.has(it.work.workUid))
            .slice(0, 2)
            .map(toExample);

        return {
            comboKey,
            tags,
            genreScope,
            workCount,
            taggedComparableCount: Math.max(1, taggedComparable),
            sharePct,
            shareDeltaPct,
            newEntryCount,
            comboMedianHeat,
            baselineMedianHeat,
            liftRatio,
            leaders,
            counterExamples,
        };
    };

    for (const bucket of genreComboBuckets.values()) {
        if (bucket.items.length < 3) continue;
        const comboKey = `${bucket.tags[0]}+${bucket.tags[1]}`;
        emittedComboKeys.add(comboKey);
        const taggedComparable = taggedCountByGenre.get(bucket.genre) ?? bucket.items.length;
        const baseMed = input.genreMedianMap?.get(bucket.genre) ?? globalMedianHeat;
        results.push(buildLiftItem(comboKey, bucket.tags, bucket.genre, bucket.genre, bucket.items, taggedComparable, baseMed));
    }

    for (const [comboKey, bucket] of globalComboBuckets.entries()) {
        if (bucket.items.length < 3 || emittedComboKeys.has(comboKey)) continue;
        results.push(buildLiftItem(comboKey, bucket.tags, "全频", "__all__", bucket.items, globalTaggedComparable, globalMedianHeat));
    }

    results.sort(
        (a, b) =>
            (b.liftRatio ?? 0) - (a.liftRatio ?? 0) ||
            b.workCount - a.workCount ||
            a.comboKey.localeCompare(b.comboKey),
    );
    return results.slice(0, input.limit ?? 15);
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
            for (const len of [2, 3] as const) {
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
    readonly requestedCompareDays?: number;
    readonly currentEntries: readonly NormalizedRankEntry[];
    readonly baselineDate: string | null;
    readonly baselineEntries: readonly NormalizedRankEntry[];
    readonly historyDatesByWork?: ReadonlyMap<string, ReadonlySet<string>>;
    readonly boardById?: ReadonlyMap<string, RadarBoardDescriptor>;
    readonly metricByKey?: ReadonlyMap<string, MetricDescriptor>;
    readonly targetMetricGroup?: string;
}): BoardTrends {
    const requestedCompareDays = Math.max(1, input.requestedCompareDays ?? 1);

    const groupByBoard = (entries: readonly NormalizedRankEntry[]) => {
        const byBoard = new Map<string, {
            maxDepth: number;
            observedAt: string | null;
            sourcePeriodKey: string | null;
            byWork: Map<string, NormalizedRankEntry>;
        }>();
        for (const e of entries) {
            const b = input.boardById?.get(e.boardId);
            const depth = Math.max(e.rankPos, e.coveredDepth ?? 0);
            const periodKey = e.sourcePeriodKey ?? (b !== undefined
                ? computeSourcePeriodKey(e.observedAt ?? `${input.targetDate}T12:00:00Z`, b.periodKind, b.resetRule)
                : null);
            let bucket = byBoard.get(e.boardId);
            if (bucket === undefined) {
                bucket = {
                    maxDepth: depth,
                    observedAt: e.observedAt ?? null,
                    sourcePeriodKey: periodKey,
                    byWork: new Map([[e.work.workUid, e]]),
                };
                byBoard.set(e.boardId, bucket);
            } else {
                if (depth > bucket.maxDepth) bucket.maxDepth = depth;
                if (e.observedAt && (bucket.observedAt === null || e.observedAt > bucket.observedAt)) {
                    bucket.observedAt = e.observedAt;
                }
                if (bucket.sourcePeriodKey === null && periodKey !== null) {
                    bucket.sourcePeriodKey = periodKey;
                }
                const prev = bucket.byWork.get(e.work.workUid);
                if (prev === undefined || e.rankPos < prev.rankPos) {
                    bucket.byWork.set(e.work.workUid, e);
                }
            }
        }
        return byBoard;
    };

    const currentByBoard = groupByBoard(input.currentEntries);

    // 构建连榜列表（三口径分离）
    const currentPrimaryByWork = new Map<string, NormalizedRankEntry>();
    for (const e of input.currentEntries) {
        const prev = currentPrimaryByWork.get(e.work.workUid);
        if (prev === undefined || e.rankPos < prev.rankPos) {
            currentPrimaryByWork.set(e.work.workUid, e);
        }
    }

    const streaking: TrendEntryItem[] = [...currentPrimaryByWork.values()]
        .map((e): TrendEntryItem => {
            const streak = computeStreakMetrics(input.targetDate, input.historyDatesByWork?.get(e.work.workUid));
            return {
                workUid: e.work.workUid,
                platformWorkId: e.work.platformWorkId,
                title: e.work.title,
                author: e.work.authorRaw,
                mainCategory: e.work.mainCategory,
                boardId: e.boardId,
                currentRank: e.rankPos,
                previousRank: null,
                rankDelta: null,
                currentHeat: e.primaryMetricValue,
                previousHeat: null,
                heatDeltaAbs: null,
                heatDeltaPct: null,
                periodResetCrossed: false,
                rankDirection: null,
                metricDirection: null,
                entryKind: null,
                exitKind: null,
                consecutiveDaysOnBoard: streak.consecutiveDaysOnBoard,
                observedPeriodsCount: streak.observedPeriodsCount,
                firstSeenOnBoardAt: streak.firstSeenOnBoardAt,
                daysOnBoard: streak.consecutiveDaysOnBoard,
            };
        })
        .filter((item) => item.observedPeriodsCount >= 2)
        .sort((a, b) => b.consecutiveDaysOnBoard - a.consecutiveDaysOnBoard || b.observedPeriodsCount - a.observedPeriodsCount || (a.currentRank ?? 9999) - (b.currentRank ?? 9999))
        .slice(0, 15);

    if (input.baselineDate === null || input.baselineDate === input.targetDate || input.baselineEntries.length === 0) {
        return {
            trendAvailable: false,
            baselineDate: null,
            targetDate: input.targetDate,
            requestedCompareDays,
            actualIntervalDays: null,
            elapsedHours: null,
            irregularInterval: false,
            normalized24hFactor: null,
            commonCoveredDepth: null,
            unobservedBeyondCommonDepthCount: 0,
            periodResetCrossed: false,
            entered: [],
            dropped: [],
            surging: [],
            slumping: [],
            divergent: [],
            streaking,
        };
    }

    const baselineByBoard = groupByBoard(
        input.baselineEntries.map((e) => {
            if (e.sourcePeriodKey !== undefined) return e;
            const b = input.boardById?.get(e.boardId);
            if (b === undefined) return e;
            return {
                ...e,
                sourcePeriodKey: computeSourcePeriodKey(e.observedAt ?? `${input.baselineDate!}T12:00:00Z`, b.periodKind, b.resetRule),
            };
        }),
    );

    const actualIntervalDays = daysBetweenDateStamps(input.baselineDate, input.targetDate);

    // 实测观测间隔小时数
    let currLatestTs: number | null = null;
    let baseLatestTs: number | null = null;
    for (const b of currentByBoard.values()) {
        if (b.observedAt) {
            const ms = Date.parse(b.observedAt);
            if (!Number.isNaN(ms) && (currLatestTs === null || ms > currLatestTs)) currLatestTs = ms;
        }
    }
    for (const b of baselineByBoard.values()) {
        if (b.observedAt) {
            const ms = Date.parse(b.observedAt);
            if (!Number.isNaN(ms) && (baseLatestTs === null || ms > baseLatestTs)) baseLatestTs = ms;
        }
    }
    const elapsedHours = currLatestTs !== null && baseLatestTs !== null && currLatestTs >= baseLatestTs
        ? round2((currLatestTs - baseLatestTs) / 3_600_000)
        : actualIntervalDays * 24;
    const irregularInterval = requestedCompareDays === 1 && (elapsedHours < 12 || elapsedHours > 36);
    const normalized24hFactor = irregularInterval && elapsedHours > 0 ? round4(24 / elapsedHours) : null;

    const enteredByWork = new Map<string, TrendEntryItem>();
    const droppedByWork = new Map<string, TrendEntryItem>();
    const surgingByWork = new Map<string, TrendEntryItem>();
    const slumpingByWork = new Map<string, TrendEntryItem>();
    const divergentByWork = new Map<string, TrendEntryItem>();

    let minCommonDepth: number | null = null;
    let unobservedBeyondCommonDepthCount = 0;
    let anyPeriodResetCrossed = false;

    const allComparedBoardIds = new Set<string>([...currentByBoard.keys(), ...baselineByBoard.keys()]);

    for (const boardId of allComparedBoardIds) {
        const currBucket = currentByBoard.get(boardId);
        const baseBucket = baselineByBoard.get(boardId);
        if (currBucket === undefined || baseBucket === undefined) continue;

        const boardDesc = input.boardById?.get(boardId);
        const metricKey = boardDesc?.primaryMetricKey ?? null;
        const metricDesc = metricKey !== null ? input.metricByKey?.get(metricKey) : undefined;
        const higherIsBetter = metricDesc?.higherIsBetter !== false;
        const isPeriodicResetMetric =
            metricDesc?.temporalKind === "periodic_monthly" ||
            metricDesc?.temporalKind === "periodic_weekly" ||
            boardDesc?.periodKind === "monthly_reset" ||
            boardDesc?.periodKind === "weekly_reset";

        const resolvePeriodTs = (observedAt: string | null, snapDate: string): string => {
            if (observedAt !== null) {
                const obsMs = Date.parse(observedAt);
                const snapMs = Date.parse(`${snapDate}T12:00:00Z`);
                if (Number.isFinite(obsMs) && Number.isFinite(snapMs) && Math.abs(obsMs - snapMs) <= 36 * 3_600_000) {
                    return observedAt;
                }
            }
            return `${snapDate}T12:00:00Z`;
        };
        const currPeriod = currBucket.sourcePeriodKey ?? (boardDesc !== undefined
            ? computeSourcePeriodKey(resolvePeriodTs(currBucket.observedAt, input.targetDate), boardDesc.periodKind, boardDesc.resetRule)
            : input.targetDate.slice(0, 7));
        const basePeriod = baseBucket.sourcePeriodKey ?? (boardDesc !== undefined
            ? computeSourcePeriodKey(resolvePeriodTs(baseBucket.observedAt, input.baselineDate), boardDesc.periodKind, boardDesc.resetRule)
            : input.baselineDate.slice(0, 7));
        const boardResetCrossed = isPeriodicResetMetric && currPeriod !== basePeriod;
        if (boardResetCrossed) anyPeriodResetCrossed = true;

        const commonDepth = Math.min(currBucket.maxDepth, baseBucket.maxDepth);
        if (minCommonDepth === null || commonDepth < minCommonDepth) {
            minCommonDepth = commonDepth;
        }

        // 当前在共同深度 Top min(D1, D2) 内的作品
        for (const [workUid, currEntry] of currBucket.byWork.entries()) {
            if (currEntry.rankPos > commonDepth) continue;
            const streak = computeStreakMetrics(input.targetDate, input.historyDatesByWork?.get(workUid));
            const baseEntry = baseBucket.byWork.get(workUid);

            if (baseEntry === undefined || baseEntry.rankPos > commonDepth) {
                const priorDates = input.historyDatesByWork?.get(workUid);
                const seenBeforeTarget = priorDates !== undefined && [...priorDates].some((d) => d < input.targetDate);
                if (!enteredByWork.has(workUid)) {
                    enteredByWork.set(workUid, {
                        workUid,
                        platformWorkId: currEntry.work.platformWorkId,
                        title: currEntry.work.title,
                        author: currEntry.work.authorRaw,
                        mainCategory: currEntry.work.mainCategory,
                        boardId,
                        currentRank: currEntry.rankPos,
                        previousRank: null,
                        rankDelta: null,
                        currentHeat: currEntry.primaryMetricValue,
                        previousHeat: null,
                        heatDeltaAbs: null,
                        heatDeltaPct: null,
                        periodResetCrossed: boardResetCrossed,
                        rankDirection: "up",
                        metricDirection: null,
                        entryKind: seenBeforeTarget ? "re_entry" : "first_seen",
                        exitKind: null,
                        consecutiveDaysOnBoard: streak.consecutiveDaysOnBoard,
                        observedPeriodsCount: streak.observedPeriodsCount,
                        firstSeenOnBoardAt: streak.firstSeenOnBoardAt,
                        daysOnBoard: streak.consecutiveDaysOnBoard,
                    });
                }
                continue;
            }

            const rankDelta = baseEntry.rankPos - currEntry.rankPos;
            const rankDirection: "up" | "down" | "flat" = rankDelta > 0 ? "up" : rankDelta < 0 ? "down" : "flat";

            const currHeat = currEntry.primaryMetricValue !== null && Number.isFinite(currEntry.primaryMetricValue)
                ? currEntry.primaryMetricValue
                : null;
            const baseHeat = baseEntry.primaryMetricValue !== null && Number.isFinite(baseEntry.primaryMetricValue)
                ? baseEntry.primaryMetricValue
                : null;

            const heatDeltaAbs = !boardResetCrossed && currHeat !== null && baseHeat !== null
                ? round2(currHeat - baseHeat)
                : null;
            // 周期清零榜跨期或基线值为 0 时严禁计算百分比涨跌
            const heatDeltaPct = !boardResetCrossed && currHeat !== null && baseHeat !== null && baseHeat > 0
                ? Math.round(((currHeat - baseHeat) / baseHeat) * 1000) / 10
                : null;

            let metricDirection: "up" | "down" | "flat" | null = null;
            if (heatDeltaAbs !== null) {
                const signedGain = higherIsBetter ? heatDeltaAbs : -heatDeltaAbs;
                metricDirection = signedGain > 0 ? "up" : signedGain < 0 ? "down" : "flat";
            }

            const item: TrendEntryItem = {
                workUid,
                platformWorkId: currEntry.work.platformWorkId,
                title: currEntry.work.title,
                author: currEntry.work.authorRaw,
                mainCategory: currEntry.work.mainCategory,
                boardId,
                currentRank: currEntry.rankPos,
                previousRank: baseEntry.rankPos,
                rankDelta,
                currentHeat: currHeat,
                previousHeat: baseHeat,
                heatDeltaAbs,
                heatDeltaPct,
                periodResetCrossed: boardResetCrossed,
                rankDirection,
                metricDirection,
                entryKind: null,
                exitKind: null,
                consecutiveDaysOnBoard: streak.consecutiveDaysOnBoard,
                observedPeriodsCount: streak.observedPeriodsCount,
                firstSeenOnBoardAt: streak.firstSeenOnBoardAt,
                daysOnBoard: streak.consecutiveDaysOnBoard,
            };

            const isOppositeDirections =
                metricDirection !== null &&
                ((rankDirection === "up" && metricDirection === "down") ||
                    (rankDirection === "down" && metricDirection === "up"));

            if (isOppositeDirections) {
                divergentByWork.set(workUid, item);
                continue;
            }

            const effectivePct = heatDeltaPct !== null ? (higherIsBetter ? heatDeltaPct : -heatDeltaPct) : null;
            if (rankDelta >= 5 || (effectivePct !== null && effectivePct >= 15)) {
                surgingByWork.set(workUid, item);
            } else if (rankDelta <= -10 || (effectivePct !== null && effectivePct <= -15)) {
                slumpingByWork.set(workUid, item);
            }
        }

        // 基期在榜但当期未在共同深度内的作品：区分共同深度内真实离开 vs 超过今日覆盖深度的未知项
        for (const [workUid, baseEntry] of baseBucket.byWork.entries()) {
            const currEntry = currBucket.byWork.get(workUid);
            if (currEntry !== undefined && currEntry.rankPos <= commonDepth) continue;

            if (baseEntry.rankPos > commonDepth) {
                unobservedBeyondCommonDepthCount += 1;
                continue;
            }

            let exitKind: TrendExitKind = currBucket.maxDepth < baseBucket.maxDepth ? "left_top_depth" : "dropped";
            const latestWork = currentPrimaryByWork.get(workUid)?.work ?? baseEntry.work;
            if (latestWork.serialStatus === "completed" && boardDesc?.boardKind !== "finished_rank") {
                exitKind = "completed_exit";
            } else if (boardDesc?.boardKind === "library_new" && latestWork.wordCount !== null && latestWork.wordCount > 300_000) {
                exitKind = "exceeded_word_cap";
            }

            const streak = computeStreakMetrics(input.baselineDate, input.historyDatesByWork?.get(workUid));
            if (!droppedByWork.has(workUid)) {
                droppedByWork.set(workUid, {
                    workUid,
                    platformWorkId: baseEntry.work.platformWorkId,
                    title: baseEntry.work.title,
                    author: baseEntry.work.authorRaw,
                    mainCategory: baseEntry.work.mainCategory,
                    boardId,
                    currentRank: null,
                    previousRank: baseEntry.rankPos,
                    rankDelta: null,
                    currentHeat: null,
                    previousHeat: baseEntry.primaryMetricValue,
                    heatDeltaAbs: null,
                    heatDeltaPct: null,
                    periodResetCrossed: boardResetCrossed,
                    rankDirection: "down",
                    metricDirection: null,
                    entryKind: null,
                    exitKind,
                    consecutiveDaysOnBoard: streak.consecutiveDaysOnBoard,
                    observedPeriodsCount: streak.observedPeriodsCount,
                    firstSeenOnBoardAt: streak.firstSeenOnBoardAt,
                    daysOnBoard: streak.consecutiveDaysOnBoard,
                });
            }
        }
    }

    // 作品在同一平台上多榜时，不把仍留在另一榜的作品保留在全局 dropped（单榜查询仅含单榜时无影响）
    const entered = [...enteredByWork.values()]
        .sort((a, b) => (b.currentHeat ?? -1) - (a.currentHeat ?? -1) || (a.currentRank ?? 9999) - (b.currentRank ?? 9999))
        .slice(0, 15);
    const dropped = [...droppedByWork.values()]
        .sort((a, b) => (b.previousHeat ?? -1) - (a.previousHeat ?? -1) || (a.previousRank ?? 9999) - (b.previousRank ?? 9999))
        .slice(0, 15);
    const surging = [...surgingByWork.values()]
        .sort((a, b) => (b.heatDeltaPct ?? -999) - (a.heatDeltaPct ?? -999) || (b.rankDelta ?? 0) - (a.rankDelta ?? 0))
        .slice(0, 15);
    const slumping = [...slumpingByWork.values()]
        .sort((a, b) => (a.heatDeltaPct ?? 999) - (b.heatDeltaPct ?? 999) || (a.rankDelta ?? 0) - (b.rankDelta ?? 0))
        .slice(0, 15);
    const divergent = [...divergentByWork.values()]
        .sort((a, b) => Math.abs(b.rankDelta ?? 0) - Math.abs(a.rankDelta ?? 0))
        .slice(0, 15);

    return {
        trendAvailable: true,
        baselineDate: input.baselineDate,
        targetDate: input.targetDate,
        requestedCompareDays,
        actualIntervalDays,
        elapsedHours,
        irregularInterval,
        normalized24hFactor,
        commonCoveredDepth: minCommonDepth,
        unobservedBeyondCommonDepthCount,
        periodResetCrossed: anyPeriodResetCrossed,
        entered,
        dropped,
        surging,
        slumping,
        divergent,
        streaking,
    };
}

export function samplePlatformWorks(input: {
    readonly entries: readonly NormalizedRankEntry[];
    readonly boards: readonly RadarBoardDescriptor[];
    readonly filter: SampleWorksFilter;
    readonly baselineEntries?: readonly NormalizedRankEntry[];
    readonly dailyWordsByWork?: ReadonlyMap<string, number | null>;
    readonly collectedChaptersByWork?: ReadonlyMap<string, number>;
    readonly excludeNonfiction?: boolean;
}): readonly SampledWorkItem[] {
    const limit = Math.min(15, Math.max(1, input.filter.limit ?? 10));
    const introMax = Math.min(
        INTRO_SNIPPET_MAX_CODEPOINTS,
        Math.max(20, input.filter.introMaxChars ?? INTRO_SNIPPET_DEFAULT_CODEPOINTS),
    );
    const boardById = new Map(input.boards.map((b) => [b.boardId, b]));

    const baselineByWork = new Map<string, {readonly entry: NormalizedRankEntry; bestRank: number; heat: number | null}>();
    for (const base of input.baselineEntries ?? []) {
        if (input.filter.boardId !== undefined && base.boardId !== input.filter.boardId) continue;
        const prev = baselineByWork.get(base.work.workUid);
        if (prev === undefined) {
            baselineByWork.set(base.work.workUid, {entry: base, bestRank: base.rankPos, heat: base.primaryMetricValue});
        } else {
            if (base.rankPos < prev.bestRank) prev.bestRank = base.rankPos;
            if (base.primaryMetricValue !== null && (prev.heat === null || base.primaryMetricValue > prev.heat)) {
                prev.heat = base.primaryMetricValue;
            }
        }
    }

    interface WorkCandidate {
        readonly work: NormalizedWork;
        readonly boards: Set<string>;
        readonly boardRanks: Map<string, BoardRankRef>;
        bestRank: number;
        bestRankBoardId: string;
        bestRankCoveredDepth: number;
        primaryMetricKey: string | null;
        primaryMetricValue: number | null;
        inNewcomerBoard: boolean;
        extraMetrics: Record<string, number | string | boolean | null>;
    }

    const candidates = new Map<string, WorkCandidate>();
    for (const entry of input.entries) {
        if (input.filter.boardId !== undefined && entry.boardId !== input.filter.boardId) continue;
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

        const newcomer = board !== undefined ? isNewBookSourceBoard(board) : /new|library/iu.test(entry.boardId);
        const coveredDepth = entry.coveredDepth ?? board?.plannedDepth ?? entry.rankPos;
        const rankRef: BoardRankRef = {
            boardId: entry.boardId,
            sliceId: entry.sliceId ?? entry.boardId,
            rankPos: entry.rankPos,
            coveredDepth,
        };

        const existing = candidates.get(entry.work.workUid);
        if (existing === undefined) {
            candidates.set(entry.work.workUid, {
                work: entry.work,
                boards: new Set([entry.boardId]),
                boardRanks: new Map([[entry.boardId, rankRef]]),
                bestRank: entry.rankPos,
                bestRankBoardId: entry.boardId,
                bestRankCoveredDepth: coveredDepth,
                primaryMetricKey: entry.primaryMetricKey,
                primaryMetricValue: entry.primaryMetricValue,
                inNewcomerBoard: newcomer,
                extraMetrics: {...entry.work.extraMetrics, ...entry.extraMetrics},
            });
        } else {
            existing.boards.add(entry.boardId);
            const prevRef = existing.boardRanks.get(entry.boardId);
            if (prevRef === undefined || entry.rankPos < prevRef.rankPos) {
                existing.boardRanks.set(entry.boardId, rankRef);
            }
            if (entry.rankPos < existing.bestRank) {
                existing.bestRank = entry.rankPos;
                existing.bestRankBoardId = entry.boardId;
                existing.bestRankCoveredDepth = coveredDepth;
            }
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

    const matchesTextFilter = (w: NormalizedWork, inNewcomer: boolean): boolean => {
        if (input.filter.onlyNewBooks === true) {
            const under300k = w.wordCount !== null && w.wordCount <= 300_000;
            if (!inNewcomer && !under300k) return false;
        }
        if (genreKw !== undefined && genreKw !== "") {
            const cat = `${w.mainCategory} ${w.subCategory}`.toLowerCase();
            if (!cat.includes(genreKw)) return false;
        }
        if (tagKw !== undefined && tagKw !== "") {
            if (!w.tags.some((t) => t.toLowerCase().includes(tagKw))) return false;
        }
        if (keyword !== undefined && keyword !== "") {
            const formerStr = (w.formerTitles ?? []).map((f) => f.title).join(" ");
            const hay = `${w.title} ${formerStr} ${w.authorRaw} ${w.introText} ${w.tags.join(" ")}`.toLowerCase();
            if (!hay.includes(keyword)) return false;
        }
        return true;
    };

    const filtered = [...candidates.values()].filter((c) => matchesTextFilter(c.work, c.inNewcomerBoard));
    const sortBy = input.filter.sortBy ?? "heat";
    const items = filtered.map((c) => {
        const density = computeHeatPer10kWords(c.primaryMetricValue, c.work.wordCount);
        const prev = baselineByWork.get(c.work.workUid);
        const rankJump = prev !== undefined ? prev.bestRank - c.bestRank : 0;
        const isNewEntry = baselineByWork.size > 0 ? prev === undefined : c.inNewcomerBoard;
        return {candidate: c, density, rankJump, isNewEntry};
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

    const toSampledItem = (
        item: {readonly candidate: WorkCandidate; readonly density: number | null},
        stratum: SampleStratum,
        selectionReason: string,
    ): SampledWorkItem => {
        const c = item.candidate;
        return {
            workUid: c.work.workUid,
            platform: c.work.platform,
            platformWorkId: c.work.platformWorkId,
            title: c.work.title,
            formerTitles: [...(c.work.formerTitles ?? [])],
            author: c.work.authorRaw,
            authorTier: c.work.authorTier ?? null,
            genderChannel: c.work.genderChannel,
            mainCategory: c.work.mainCategory,
            subCategory: c.work.subCategory,
            tags: [...c.work.tags],
            serialStatus: c.work.serialStatus,
            wordCount: c.work.wordCount,
            dailyWordsAvg: input.dailyWordsByWork?.get(c.work.workUid) ?? null,
            stratum,
            selectionReason,
            bestRank: c.bestRank,
            bestRankBoardId: c.bestRankBoardId,
            bestRankCoveredDepth: c.bestRankCoveredDepth,
            boards: [...c.boards].sort(),
            boardRanks: [...c.boardRanks.values()].sort((a, b) => a.rankPos - b.rankPos || a.boardId.localeCompare(b.boardId)),
            primaryMetricKey: c.primaryMetricKey,
            primaryMetricValue: c.primaryMetricValue,
            heatPer10kWords: item.density,
            extraMetrics: c.extraMetrics,
            collectedChapterCount: input.collectedChaptersByWork?.get(c.work.workUid) ?? 0,
            introSnippet: truncateIntroSnippet(c.work.introText, introMax),
            sourceUrl: c.work.sourceUrl,
        };
    };

    const requestedStrata = input.filter.strata;
    if (requestedStrata === undefined || requestedStrata.length === 0) {
        return items.slice(0, limit).map((it) => toSampledItem(it, "leaders", `sorted_by_${sortBy}`));
    }

    // 分层对比抽样（leaders / median / new_entries / slumping_or_dropped）
    const picked = new Set<string>();
    const results: SampledWorkItem[] = [];
    const perStratumQuota = Math.max(1, Math.floor(limit / requestedStrata.length));

    for (const stratum of requestedStrata) {
        if (results.length >= limit) break;
        const quota = Math.min(perStratumQuota, limit - results.length);

        if (stratum === "leaders") {
            let added = 0;
            for (const it of items) {
                if (picked.has(it.candidate.work.workUid)) continue;
                picked.add(it.candidate.work.workUid);
                results.push(toSampledItem(it, "leaders", `头部领跑 #${String(it.candidate.bestRank)}`));
                added += 1;
                if (added >= quota) break;
            }
        } else if (stratum === "median") {
            const mid = Math.floor(items.length / 2);
            const orderedAroundMid = items
                .map((it, idx) => ({it, dist: Math.abs(idx - mid)}))
                .sort((a, b) => a.dist - b.dist);
            let added = 0;
            for (const {it} of orderedAroundMid) {
                if (picked.has(it.candidate.work.workUid)) continue;
                picked.add(it.candidate.work.workUid);
                results.push(toSampledItem(it, "median", `中位水位样本 #${String(it.candidate.bestRank)}`));
                added += 1;
                if (added >= quota) break;
            }
        } else if (stratum === "new_entries") {
            const newPool = items.filter((it) => it.isNewEntry);
            let added = 0;
            for (const it of newPool) {
                if (picked.has(it.candidate.work.workUid)) continue;
                picked.add(it.candidate.work.workUid);
                results.push(toSampledItem(it, "new_entries", "新入榜或新书源样本"));
                added += 1;
                if (added >= quota) break;
            }
        } else if (stratum === "slumping_or_dropped") {
            // 先找基期在榜但当期掉榜的反例，再补在榜名次下滑或榜尾反例
            let added = 0;
            for (const [bWorkUid, baseRec] of baselineByWork.entries()) {
                if (added >= quota) break;
                if (candidates.has(bWorkUid) || picked.has(bWorkUid)) continue;
                if (!matchesTextFilter(baseRec.entry.work, false)) continue;
                picked.add(bWorkUid);
                const e = baseRec.entry;
                const b = boardById.get(e.boardId);
                const depth = e.coveredDepth ?? b?.plannedDepth ?? e.rankPos;
                results.push({
                    workUid: bWorkUid,
                    platform: e.work.platform,
                    platformWorkId: e.work.platformWorkId,
                    title: e.work.title,
                    formerTitles: [...(e.work.formerTitles ?? [])],
                    author: e.work.authorRaw,
                    authorTier: e.work.authorTier ?? null,
                    genderChannel: e.work.genderChannel,
                    mainCategory: e.work.mainCategory,
                    subCategory: e.work.subCategory,
                    tags: [...e.work.tags],
                    serialStatus: e.work.serialStatus,
                    wordCount: e.work.wordCount,
                    dailyWordsAvg: input.dailyWordsByWork?.get(bWorkUid) ?? null,
                    stratum: "slumping_or_dropped",
                    selectionReason: `掉榜反例（基期 #${String(baseRec.bestRank)}）`,
                    bestRank: baseRec.bestRank,
                    bestRankBoardId: e.boardId,
                    bestRankCoveredDepth: depth,
                    boards: [e.boardId],
                    boardRanks: [{boardId: e.boardId, sliceId: e.sliceId ?? e.boardId, rankPos: baseRec.bestRank, coveredDepth: depth}],
                    primaryMetricKey: e.primaryMetricKey,
                    primaryMetricValue: baseRec.heat,
                    heatPer10kWords: computeHeatPer10kWords(baseRec.heat, e.work.wordCount),
                    extraMetrics: {...e.work.extraMetrics, ...e.extraMetrics},
                    collectedChapterCount: input.collectedChaptersByWork?.get(bWorkUid) ?? 0,
                    introSnippet: truncateIntroSnippet(e.work.introText, introMax),
                    sourceUrl: e.work.sourceUrl,
                });
                added += 1;
            }
            if (added < quota) {
                const slumpPool = [...items].sort((a, b) => a.rankJump - b.rankJump || b.candidate.bestRank - a.candidate.bestRank);
                for (const it of slumpPool) {
                    if (picked.has(it.candidate.work.workUid)) continue;
                    picked.add(it.candidate.work.workUid);
                    const reason = it.rankJump < 0
                        ? `名次下滑 ${String(Math.abs(it.rankJump))} 位反例`
                        : `榜尾对照反例 #${String(it.candidate.bestRank)}`;
                    results.push(toSampledItem(it, "slumping_or_dropped", reason));
                    added += 1;
                    if (added >= quota) break;
                }
            }
        }
    }

    return results.slice(0, limit);
}

/**
 * 同龄发布窗口章节可见互动对比（radar.analytics 输出 6）：
 * 仅在各章均具备发布后同龄时间窗（如发布后满 `targetAgeDays ± toleranceHours`）的观测记录时执行对比；
 * 严禁把上线 30 天的老章与刚发布 1 天的新章直接相除声称“读者流失”，同龄下降统一表述为“同龄章节可见互动回落，不能判断真实留存”。
 */
export interface ChapterAgeObservationInput {
    readonly chapterId: string;
    readonly chapterIndex: number;
    readonly isVip: boolean;
    readonly isAuthorNoteOnly?: boolean;
    readonly charCount: number;
    readonly publishedAtMs: number | null;
    readonly capturedAtMs: number;
    readonly chapterCommentCount: number | null;
    readonly totalParaComments: number | null;
    readonly unavailableReason?: string | null;
}

export interface SameAgeEngagementReport {
    readonly comparable: boolean;
    readonly windowAgeDays: number;
    readonly reason: string | null;
    readonly preVipMedianPer1kChars: number | null;
    readonly postVipMedianPer1kChars: number | null;
    readonly gapChapterIndices: readonly number[];
    readonly chapters: readonly {
        readonly chapterIndex: number;
        readonly isVip: boolean;
        readonly ageHoursAtCapture: number | null;
        readonly inSameAgeWindow: boolean;
        readonly chapterCommentCount: number | null;
        readonly paraCommentsPer1kChars: number | null;
    }[];
    readonly factualNote: string;
}

export function computeSameAgeChapterEngagement(
    observations: readonly ChapterAgeObservationInput[],
    options?: {readonly windowAgeDays?: number; readonly toleranceHours?: number},
): SameAgeEngagementReport {
    const windowAgeDays = options?.windowAgeDays ?? 7;
    const toleranceHours = options?.toleranceHours ?? 24;
    const targetHours = windowAgeDays * 24;

    const narrative = [...observations]
        .filter((o) => o.isAuthorNoteOnly !== true)
        .sort((a, b) => a.chapterIndex - b.chapterIndex);

    const gapChapterIndices: number[] = [];
    const projected = narrative.map((o) => {
        const ageHours = o.publishedAtMs !== null && o.capturedAtMs >= o.publishedAtMs
            ? round2((o.capturedAtMs - o.publishedAtMs) / 3_600_000)
            : null;
        const inWindow = ageHours !== null && Math.abs(ageHours - targetHours) <= toleranceHours;
        if (o.unavailableReason || !inWindow) {
            gapChapterIndices.push(o.chapterIndex);
        }
        const per1k = o.totalParaComments !== null && o.charCount > 0
            ? round2((o.totalParaComments / o.charCount) * 1000)
            : null;
        return {
            chapterIndex: o.chapterIndex,
            isVip: o.isVip,
            ageHoursAtCapture: ageHours,
            inSameAgeWindow: inWindow && !o.unavailableReason,
            chapterCommentCount: o.chapterCommentCount,
            paraCommentsPer1kChars: per1k,
        };
    });

    const inWindowItems = projected.filter((p) => p.inSameAgeWindow && p.paraCommentsPer1kChars !== null);
    if (inWindowItems.length < 2) {
        return {
            comparable: false,
            windowAgeDays,
            reason: "insufficient-same-age-window-observations",
            preVipMedianPer1kChars: null,
            postVipMedianPer1kChars: null,
            gapChapterIndices,
            chapters: projected,
            factualNote: "当前仅具不同发布曝光时长的累计可见互动，缺乏同龄观测序列，不做跨章衰减对比。",
        };
    }

    const firstVipIdx = projected.findIndex((p) => p.isVip);
    let preMed: number | null = null;
    let postMed: number | null = null;
    if (firstVipIdx > 0) {
        const preVals = projected
            .slice(Math.max(0, firstVipIdx - 3), firstVipIdx)
            .filter((p) => p.inSameAgeWindow && p.paraCommentsPer1kChars !== null)
            .map((p) => p.paraCommentsPer1kChars!)
            .sort((a, b) => a - b);
        const postVals = projected
            .slice(firstVipIdx, firstVipIdx + 3)
            .filter((p) => p.inSameAgeWindow && p.paraCommentsPer1kChars !== null)
            .map((p) => p.paraCommentsPer1kChars!)
            .sort((a, b) => a - b);
        preMed = computeLinearQuantile(preVals, 0.5);
        postMed = computeLinearQuantile(postVals, 0.5);
    }

    const dropped = preMed !== null && postMed !== null && postMed < preMed;
    return {
        comparable: true,
        windowAgeDays,
        reason: null,
        preVipMedianPer1kChars: preMed,
        postVipMedianPer1kChars: postMed,
        gapChapterIndices,
        chapters: projected,
        factualNote: dropped
            ? "同龄章节可见互动回落，不能判断真实留存。"
            : "同龄发布窗口下可见互动持平或增长。",
    };
}

function renderOverviewMarkdown(report: Omit<PlatformOverviewReport, "markdownSummary">): string {
    const metricLabel = report.primaryMetric !== null
        ? `${resolveRadarTextLiteral(report.primaryMetric.label)}${report.primaryMetric.unit ? `（${report.primaryMetric.unit}）` : ""}`
        : "纯名次";
    const lines: string[] = [
        `# ${report.displayName}（${report.platform}）扫榜确定性概览 · ${report.snapshotDate}`,
        `- 切片标识：${report.sliceIds.length > 0 ? report.sliceIds.join(", ") : "—"}｜主指标口径：${metricLabel}（口径组 \`${report.metricGroup}\`）｜去重在榜作品：${String(report.totalUniqueWorks)} 本｜无标签作品：${String(report.untaggedWorkCount)} 本｜剔除非虚构：${String(report.excludedNonfictionCount)} 本`,
    ];

    if (report.isEqualCapped) {
        lines.push(`- 采样提示：含分类等额截断上限（每类 Top ${String(report.perGenreCap)}），中位数反映各分类头部前 ${String(report.perGenreCap)} 名水位，不代表全站投稿分母。`);
    }
    if (report.skippedBoards.length > 0) {
        const skippedDesc = report.skippedBoards.map((s) => `${s.label}（${s.skipCode}）`).join("、");
        lines.push(`- 未采集子榜披露：本次结论不含 ${skippedDesc}。`);
    }
    if (report.foldedDuplicateBoards.length > 0) {
        lines.push(`- 别名镜像榜折叠：已折叠 ${String(report.foldedDuplicateBoards.length)} 个显式别名同源子榜。`);
    }

    lines.push("", "## 分题材水位与双轨新书友好度");
    lines.push("| 题材 | 在榜本数 | 新书源本数 | 字数中位 | 热度 P50 | 热度 P75 | 新书友好度（口径） | 榜面/同书Δ | 事实标记 |");
    lines.push("|---|---:|---:|---:|---:|---:|---|---|---|");
    for (const g of report.genres.slice(0, 18)) {
        const flags: string[] = [];
        if (g.veteranMonopoly && g.veteranMonopolyNote) flags.push(g.veteranMonopolyNote);
        if (g.sparse) flags.push("样本稀疏");
        if (g.newBookRatioQualification.reason === "new-board-uncollected") flags.push("新书源未采");
        const wordsText = g.medianWordCount !== null ? `${(g.medianWordCount / 10_000).toFixed(1)}万` : "—";
        const p50Text = g.heatMedian !== null ? String(g.heatMedian) : `样本<3(${String(g.heatKnownCount)})`;
        const p75Text = g.heatP75 !== null ? String(g.heatP75) : "—";
        const ratioText = g.newBookRatio !== null
            ? `${g.newBookRatio.toFixed(2)} (${g.newBookRatioQualification.basis ?? ""})`
            : `— (${g.newBookRatioQualification.reason ?? "n/a"})`;
        const deltaText = g.boardMedianDelta !== null || g.matchedSampleMedianDelta !== null
            ? `${g.boardMedianDelta !== null ? String(g.boardMedianDelta) : "—"} / 同书 ${g.matchedSampleMedianDelta !== null ? String(g.matchedSampleMedianDelta) : "—"}(n=${String(g.matchedCount)})`
            : "—";
        lines.push(`| ${g.genre} | ${String(g.workCount)} | ${String(g.newBookCount)} | ${wordsText} | ${p50Text} | ${p75Text} | ${ratioText} | ${deltaText} | ${flags.join("；") || "正常"} |`);
    }

    if (report.tagCombos.length > 0) {
        lines.push("", "## 二元组合词热度溢价（按书计票，共现 ≥ 3 本）");
        for (const c of report.tagCombos.slice(0, 6)) {
            const liftText = c.liftRatio !== null ? `溢价 ${c.liftRatio.toFixed(2)}x` : "纯名次共现";
            const counterText = c.counterExamples[0] !== undefined ? `｜反例：《${c.counterExamples[0].title}》(#${String(c.counterExamples[0].bestRank)})` : "";
            lines.push(`- 【${c.genreScope}】${c.comboKey}：${String(c.workCount)}/${String(c.taggedComparableCount)} 本（${liftText}）${counterText}`);
        }
    }

    if (report.crossBoardBreakouts.length > 0) {
        lines.push("", "## 当期双榜同时在榜作品（新书源 ∩ 主大盘榜）");
        for (const b of report.crossBoardBreakouts.slice(0, 8)) {
            const dens = b.heatPer10kWords !== null ? `，密度 ${String(b.heatPer10kWords)}/万字` : "";
            lines.push(`- 《${b.title}》（${b.author} · ${b.mainCategory}）：#${String(b.bestRank)} @ \`${b.bestRankBoardId}\`${dens}`);
        }
    }

    if (report.trends.trendAvailable) {
        const resetNote = report.trends.periodResetCrossed ? "｜月初/周初换榜·仅比名次" : "";
        const depthNote = report.trends.commonCoveredDepth !== null ? `｜共同可比深度 Top ${String(report.trends.commonCoveredDepth)}` : "";
        lines.push("", `## 时序对比（基期 ${report.trends.baselineDate ?? ""}，实测间隔 ${String(report.trends.actualIntervalDays ?? 0)} 天 / ${String(report.trends.elapsedHours ?? 0)}h${depthNote}${resetNote}）`);
        lines.push(`- 新入可比范围：${String(report.trends.entered.length)} 本｜跃升：${String(report.trends.surging.length)} 本｜回落：${String(report.trends.slumping.length)} 本｜离开可比范围：${String(report.trends.dropped.length)} 本`);
    }

    const joined = lines.join("\n");
    return joined.length <= OVERVIEW_MARKDOWN_MAX_CHARS
        ? joined
        : `${joined.slice(0, OVERVIEW_MARKDOWN_MAX_CHARS - 20)}\n…（已按预算截断）`;
}
