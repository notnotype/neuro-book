/**
 * 扫榜采集、自动降级路由、确定性统计查询与语料导出协调器 `RadarCoordinator`
 * （radar.data-layer 输出 1–14、radar.corpus 输出 1–8、radar.analytics 输出 1–6）。
 *
 * 本模块位于主入口 `.`，只通过 `RadarStoragePort` 抽象端口与数据库交互，
 * 不直接导入 `bun:sqlite` 或 `@notnotype/nb-flock`。
 */

import {randomUUID} from "node:crypto";

import {aggregatePlatformOverview, samplePlatformWorks} from "./analytics/overview";
import type {CdpBrowserManager, CdpCaptchaWaitEvent} from "./cdp/client";
import {isRadarFetchSuccess, isValidPlatformId} from "./contracts";
import type {
    AcquisitionMode,
    BoardKind,
    ChapterTocItem,
    FetchedBoardPayload,
    FetchedChapterPayload,
    GenderChannel,
    HotParagraphItem,
    NormalizedRankEntry,
    NormalizedWork,
    ParagraphCommentStat,
    PlatformId,
    PlatformOverviewReport,
    RadarRunItemRecord,
    RadarRunRecord,
    RadarRunStatus,
    RadarSkipCode,
    RadarSourceDeclaration,
    RadarStatusReport,
    RedactedComment,
    SampledWorkItem,
    SampleWorksFilter,
    SkippedBoardInfo,
    StyleLabManifest,
    WorkTimelineReport,
} from "./contracts";
import {computeParagraphCommentStats, ensureLocalSalt, redactAndSampleComments} from "./corpus/redaction";
import {exportStyleLabCorpus} from "./corpus/stylelab-export";
import type {StyleLabCorpusSource, StyleLabExportFilter} from "./corpus/stylelab-export";
import {RadarError} from "./errors";
import {RadarFontCache} from "./fonts/woff1-cff";
import {DirectHttpClient} from "./http/client";
import {evaluateBoardQuality} from "./http/drift";
import {formatLocalDateStamp, parseManualSnapshot} from "./manual/parser";
import type {ManualSnapshotInput} from "./manual/parser";
import {toSourceDeclaration} from "./providers/types";
import type {RadarDiagnosticEntry, RadarProviderContext} from "./providers/types";
import {RadarSourceRegistry} from "./registry";

export interface StoredPlatformSummary {
    readonly declaration: RadarSourceDeclaration;
    readonly active: boolean;
    readonly latestSnapshotDate: string | null;
    readonly snapshotDayCount: number;
    readonly storedWorkCount: number;
}

export interface RadarStoragePort extends StyleLabCorpusSource {
    upsertPlatformDeclaration(declaration: RadarSourceDeclaration, active: boolean): void;
    setPlatformActive(platform: PlatformId, active: boolean): void;
    getPlatformDeclaration(platform: PlatformId): RadarSourceDeclaration | null;
    listStoredPlatforms(): readonly StoredPlatformSummary[];

    saveBoardSnapshot(input: {
        readonly payload: FetchedBoardPayload;
        readonly runId: string;
        readonly modeUsed: AcquisitionMode;
        readonly capturedAt: string;
    }): void;

    recordRun(run: RadarRunRecord): void;
    getLatestRun(): RadarRunRecord | null;

    getWork(workUid: string): NormalizedWork | null;
    upsertWork(work: NormalizedWork, capturedAt?: string): void;

    getLatestSnapshotDate(platform: PlatformId): string | null;
    getBaselineSnapshotDate(platform: PlatformId, targetDate: string, compareDays: number): string | null;
    readPlatformSnapshots(platform: PlatformId, snapshotDate: string): readonly NormalizedRankEntry[];
    readSkippedBoardsForDate(platform: PlatformId, snapshotDate: string): readonly SkippedBoardInfo[];
    readHistoryDatesByWork(platform: PlatformId, upToDate: string, windowDays?: number): Map<string, Set<string>>;
    readWorkTimeline(workUid: string, days?: number): WorkTimelineReport;

    saveTocItems(workUid: string, items: readonly ChapterTocItem[], capturedAt?: string): void;
    saveChapterAndComments(input: {
        readonly chapter: FetchedChapterPayload;
        readonly paragraphStats: readonly ParagraphCommentStat[];
        readonly chapterComments: readonly RedactedComment[];
        readonly capturedAt?: string;
    }): void;
    saveBookReviews(workUid: string, reviews: readonly RedactedComment[], capturedAt?: string): void;
    readHotParagraphs(workUid: string, topK?: number): readonly HotParagraphItem[];

    pruneSnapshotsBefore(cutoffDate: string): {readonly deletedSnapshots: number};
    close(): void;
}

export interface CollectBoardsOptions {
    readonly platforms?: readonly PlatformId[];
    readonly boardIds?: readonly string[];
    readonly boardKinds?: readonly BoardKind[];
    readonly snapshotDate?: string;
    readonly allowCdp?: boolean;
    readonly triggerKind?: RadarRunRecord["triggerKind"];
    readonly maxCategoriesPerBoard?: number;
    readonly limitPerCategory?: number;
    readonly libraryPages?: number;
    readonly signal?: AbortSignal;
    readonly onProgress?: (message: string, progressPct: number) => void;
    readonly onCaptchaWaiting?: (event: CdpCaptchaWaitEvent) => void;
    readonly onCaptchaResolved?: (url: string) => void;
}

export interface CollectChaptersOptions {
    readonly workUid: string;
    /** 1-based 闭区间 `[start, end]` 或显式 `chapterIds`；单次最多 50 章。 */
    readonly startChapter?: number;
    readonly endChapter?: number;
    readonly chapterIds?: readonly string[];
    readonly includeVip?: boolean;
    readonly includeComments?: boolean;
    readonly includeBookReviews?: boolean;
    readonly allowCdp?: boolean;
    readonly signal?: AbortSignal;
    readonly onProgress?: (message: string, progressPct: number) => void;
    readonly onCaptchaWaiting?: (event: CdpCaptchaWaitEvent) => void;
    readonly onCaptchaResolved?: (url: string) => void;
}

export interface CollectChaptersSummary {
    readonly workUid: string;
    readonly collectedChapters: number;
    readonly skippedChapters: readonly {readonly chapterId: string; readonly code: RadarSkipCode; readonly message: string}[];
    readonly collectedParagraphStats: number;
    readonly collectedBookReviews: number;
}

export interface RadarCoordinatorOptions {
    readonly radarDir: string;
    readonly store: RadarStoragePort;
    readonly registry: RadarSourceRegistry;
    readonly http?: DirectHttpClient;
    readonly cdp?: CdpBrowserManager | null;
    readonly timeZone?: string;
    readonly onDiagnostic?: (entry: RadarDiagnosticEntry) => void;
}

export const MAX_CHAPTER_RANGE_PER_CALL = 50;

export class RadarCoordinator {
    readonly radarDir: string;
    readonly store: RadarStoragePort;
    readonly registry: RadarSourceRegistry;
    readonly http: DirectHttpClient;
    readonly cdp: CdpBrowserManager | null;
    readonly fontCache: RadarFontCache;
    private readonly timeZone?: string;
    private readonly onDiagnostic?: (entry: RadarDiagnosticEntry) => void;
    private readonly stopRegistryWatch: () => void;

    constructor(options: RadarCoordinatorOptions) {
        this.radarDir = options.radarDir;
        this.store = options.store;
        this.registry = options.registry;
        this.http = options.http ?? new DirectHttpClient();
        this.cdp = options.cdp ?? null;
        this.fontCache = new RadarFontCache(options.radarDir);
        this.timeZone = options.timeZone;
        this.onDiagnostic = options.onDiagnostic;

        // 初次同步当前活动数据源声明至持久库
        for (const provider of this.registry.list()) {
            this.store.upsertPlatformDeclaration(toSourceDeclaration(provider), true);
        }
        this.stopRegistryWatch = this.registry.onChange((provider, action) => {
            if (action === "registered") {
                this.store.upsertPlatformDeclaration(toSourceDeclaration(provider), true);
            } else {
                this.store.setPlatformActive(provider.platform, false);
            }
        });
    }

    todayStamp(): string {
        return formatLocalDateStamp(new Date(), this.timeZone);
    }

    async status(platformFilter?: PlatformId, signal?: AbortSignal): Promise<RadarStatusReport> {
        if (platformFilter !== undefined && !isValidPlatformId(platformFilter)) {
            throw new RadarError("invalid-filter", `invalid platform identifier "${platformFilter}"`);
        }
        const stored = this.store.listStoredPlatforms();
        const filtered = platformFilter !== undefined
            ? stored.filter((p) => p.declaration.platform === platformFilter)
            : stored;

        const cdpStatus = this.cdp !== null
            ? await this.cdp.probeStatus(signal)
            : {endpoint: "http://127.0.0.1:9222", reachable: false, browserVersion: null, autoLaunchEnabled: false};

        return {
            platforms: filtered.map((p) => ({
                platform: p.declaration.platform,
                displayName: p.declaration.displayName,
                active: p.active,
                primaryHeatMetric: p.declaration.primaryHeatMetric,
                metrics: [...p.declaration.metrics],
                boards: [...p.declaration.boards],
                capabilities: p.declaration.capabilities,
                latestSnapshotDate: p.latestSnapshotDate,
                snapshotDayCount: p.snapshotDayCount,
                storedWorkCount: p.storedWorkCount,
            })),
            cdp: cdpStatus,
            latestRun: this.store.getLatestRun(),
        };
    }

    async collectBoards(options: CollectBoardsOptions = {}): Promise<RadarRunRecord> {
        const snapshotDate = options.snapshotDate ?? this.todayStamp();
        if (!/^\d{4}-\d{2}-\d{2}$/u.test(snapshotDate)) {
            throw new RadarError("invalid-filter", `invalid snapshotDate "${snapshotDate}"`);
        }

        const allowCdp = options.allowCdp === true;
        const targetPlatforms = options.platforms !== undefined && options.platforms.length > 0
            ? options.platforms.map((id) => this.registry.require(id))
            : this.registry.list();

        const plan = targetPlatforms.flatMap((provider) =>
            provider.boards
                .filter((b) => (options.boardIds === undefined || options.boardIds.length === 0 || options.boardIds.includes(b.boardId)))
                .filter((b) => (options.boardKinds === undefined || options.boardKinds.length === 0 || options.boardKinds.includes(b.kind)))
                .map((board) => ({provider, board})),
        );

        const runId = `run_${snapshotDate.replace(/-/gu, "")}_${randomUUID().slice(0, 8)}`;
        const startedAt = new Date().toISOString();
        const runItems: RadarRunItemRecord[] = [];
        let okOrPartialCount = 0;
        let nonOkCount = 0;
        let wasCancelled = false;

        for (let index = 0; index < plan.length; index += 1) {
            if (options.signal?.aborted) {
                wasCancelled = true;
                break;
            }
            const {provider, board} = plan[index]!;
            options.onProgress?.(
                `${provider.displayName} · ${board.label}`,
                Math.round((index / Math.max(1, plan.length)) * 100),
            );

            if (board.defaultMode === "cdp" && (!allowCdp || this.cdp === null)) {
                nonOkCount += 1;
                runItems.push({
                    boardId: board.boardId,
                    platform: provider.platform,
                    modeUsed: "cdp",
                    degradedFrom: null,
                    status: "skipped",
                    skipCode: "cdp_unavailable",
                    itemCount: 0,
                    fieldCompleteness: 0,
                    diagnosticDetail: "board requires Chrome CDP and allowCdp is false or CDP manager is absent",
                });
                continue;
            }

            const baseCtx: RadarProviderContext = {
                http: this.http,
                cdp: this.cdp,
                fontCache: this.fontCache,
                snapshotDate,
                allowCdp,
                maxCategoriesPerBoard: options.maxCategoriesPerBoard,
                limitPerCategory: options.limitPerCategory,
                libraryPages: options.libraryPages,
                signal: options.signal,
                onCaptchaWaiting: options.onCaptchaWaiting,
                onCaptchaResolved: options.onCaptchaResolved,
                onDiagnostic: this.onDiagnostic,
            };

            let outcome = await provider.fetchBoard(board.boardId, baseCtx);
            let degradedFrom: "direct" | null = null;

            // Mode A 遇挑战或结构漂移时，若允许 CDP 且榜单支持 CDP 降级，则自动切 Mode B 重试一次（radar.data-layer 输出 4）
            if (
                !isRadarFetchSuccess(outcome) &&
                outcome.code !== "cancelled" &&
                outcome.retryableWithCdp &&
                board.defaultMode === "direct" &&
                board.fallbackMode === "cdp"
            ) {
                if (allowCdp && this.cdp !== null) {
                    this.onDiagnostic?.({
                        level: "info",
                        event: "radar.degrade-to-cdp",
                        message: "direct acquisition failed or hit challenge; falling back to Chrome CDP",
                        data: {platform: provider.platform, boardId: board.boardId, directCode: outcome.code, directReason: outcome.message},
                    });
                    const fallbackOutcome = await provider.fetchBoard(board.boardId, {
                        ...baseCtx,
                        preferredMode: "cdp",
                    });
                    if (isRadarFetchSuccess(fallbackOutcome)) {
                        degradedFrom = "direct";
                        outcome = {
                            ...fallbackOutcome,
                            modeUsed: "cdp",
                            degradedFrom: "direct",
                        };
                    } else {
                        outcome = fallbackOutcome;
                    }
                } else {
                    // 无人值守静默模式下将可经 CDP 恢复的挑战优雅记为 skipped (cdp_unavailable)
                    if (outcome.code !== "schema_drift" && outcome.code !== "font_unmapped") {
                        outcome = {
                            status: "skipped",
                            code: "cdp_unavailable",
                            message: `direct mode blocked (${outcome.message}); skipped because allowCdp is false`,
                            retryableWithCdp: true,
                        };
                    }
                }
            }

            if (isRadarFetchSuccess(outcome)) {
                const quality = evaluateBoardQuality(outcome.data.entries, {
                    minEntries: 1,
                    requireCategory: false,
                    requirePrimaryMetric: false,
                });
                if (!quality.ok) {
                    nonOkCount += 1;
                    this.onDiagnostic?.({
                        level: "warn",
                        event: "radar.schema-drift",
                        message: "refused to overwrite board snapshot due to schema drift or unmapped cipher",
                        data: {platform: provider.platform, boardId: board.boardId, code: quality.code, reason: quality.reason},
                    });
                    runItems.push({
                        boardId: board.boardId,
                        platform: provider.platform,
                        modeUsed: outcome.modeUsed,
                        degradedFrom,
                        status: "failed",
                        skipCode: quality.code,
                        itemCount: quality.itemCount,
                        fieldCompleteness: quality.fieldCompleteness,
                        diagnosticDetail: quality.reason,
                    });
                    continue;
                }

                this.store.saveBoardSnapshot({
                    payload: outcome.data,
                    runId,
                    modeUsed: outcome.modeUsed,
                    capturedAt: new Date().toISOString(),
                });

                okOrPartialCount += 1;
                if (outcome.status === "partial" || degradedFrom !== null) nonOkCount += 1;
                runItems.push({
                    boardId: board.boardId,
                    platform: provider.platform,
                    modeUsed: outcome.modeUsed,
                    degradedFrom,
                    status: outcome.status,
                    skipCode: null,
                    itemCount: quality.itemCount,
                    fieldCompleteness: quality.fieldCompleteness,
                    diagnosticDetail: outcome.warnings.length > 0 ? outcome.warnings.join("; ") : null,
                });
            } else {
                if (outcome.code === "cancelled") {
                    wasCancelled = true;
                    break;
                }
                nonOkCount += 1;
                this.onDiagnostic?.({
                    level: "warn",
                    event: "radar.board-incomplete",
                    message: "radar board collection skipped or failed",
                    data: {platform: provider.platform, boardId: board.boardId, status: outcome.status, code: outcome.code, detail: outcome.message},
                });
                runItems.push({
                    boardId: board.boardId,
                    platform: provider.platform,
                    modeUsed: board.defaultMode,
                    degradedFrom,
                    status: outcome.status,
                    skipCode: outcome.code,
                    itemCount: 0,
                    fieldCompleteness: 0,
                    diagnosticDetail: outcome.message,
                });
            }
        }

        let status: RadarRunStatus;
        if (wasCancelled || options.signal?.aborted) {
            status = "cancelled";
        } else if (okOrPartialCount === 0) {
            status = "failed";
        } else if (nonOkCount > 0 || runItems.some((item) => item.status !== "ok" || item.degradedFrom !== null)) {
            status = "partial";
        } else {
            status = "succeeded";
        }

        const runRecord: RadarRunRecord = {
            runId,
            snapshotDate,
            startedAt,
            finishedAt: new Date().toISOString(),
            triggerKind: options.triggerKind ?? "manual",
            status,
            items: runItems,
        };
        this.store.recordRun(runRecord);
        options.onProgress?.("扫榜批次已完成", 100);
        return runRecord;
    }

    importManualSnapshot(input: ManualSnapshotInput): {readonly run: RadarRunRecord; readonly payload: FetchedBoardPayload} {
        const payload = parseManualSnapshot({
            ...input,
            snapshotDate: input.snapshotDate ?? this.todayStamp(),
        });
        const quality = evaluateBoardQuality(payload.entries, {minEntries: 1, requireCategory: false});
        if (!quality.ok) {
            throw new RadarError("invalid-snapshot", `manual snapshot failed quality validation: ${quality.reason}`);
        }

        // 若手动导入的目标平台尚未在持久库登记声明，自动补一条基础声明，保证后续概览查询立即可读
        const existingDecl = this.store.getPlatformDeclaration(payload.platform);
        const metricKey = payload.entries[0]?.primaryMetricKey ?? null;
        if (existingDecl === null) {
            this.store.upsertPlatformDeclaration({
                platform: payload.platform,
                displayName: payload.platform,
                primaryHeatMetric: metricKey,
                metrics: metricKey !== null
                    ? [{
                          key: metricKey,
                          label: metricKey,
                          format: "compact",
                          primary: true,
                          metricGroup: `${payload.platform}_manual`,
                          higherIsBetter: true,
                      }]
                    : [],
                boards: [{
                    boardId: payload.boardId,
                    platform: payload.platform,
                    kind: "custom",
                    genderChannel: input.genderChannel ?? "mixed",
                    label: payload.boardId,
                    metricGroup: `${payload.platform}_manual`,
                    primaryMetricKey: metricKey,
                    perGenreCap: null,
                    defaultMode: "manual",
                    fallbackMode: null,
                }],
                capabilities: {
                    boards: "full",
                    library: "not_applicable",
                    bookDetail: "not_applicable",
                    toc: "not_applicable",
                    freeChapterContent: "not_applicable",
                    vipChapterContent: "not_applicable",
                    bookReviews: "not_applicable",
                    chapterComments: "not_applicable",
                    paragraphComments: "not_applicable",
                },
            }, false);
        }

        const runId = `import_${payload.snapshotDate.replace(/-/gu, "")}_${randomUUID().slice(0, 8)}`;
        const nowIso = new Date().toISOString();
        this.store.saveBoardSnapshot({
            payload,
            runId,
            modeUsed: "manual",
            capturedAt: nowIso,
        });

        const run: RadarRunRecord = {
            runId,
            snapshotDate: payload.snapshotDate,
            startedAt: nowIso,
            finishedAt: nowIso,
            triggerKind: "import",
            status: "succeeded",
            items: [{
                boardId: payload.boardId,
                platform: payload.platform,
                modeUsed: "manual",
                degradedFrom: null,
                status: "ok",
                skipCode: null,
                itemCount: quality.itemCount,
                fieldCompleteness: quality.fieldCompleteness,
                diagnosticDetail: null,
            }],
        };
        this.store.recordRun(run);
        return {run, payload};
    }

    async collectChapters(options: CollectChaptersOptions): Promise<CollectChaptersSummary> {
        const work = this.store.getWork(options.workUid);
        if (work === null) {
            throw new RadarError("work-not-found", `work "${options.workUid}" is not registered in radar_works`);
        }
        const provider = this.registry.require(work.platform);
        if (provider.fetchChapterContent === undefined) {
            throw new RadarError("platform-unavailable", `platform "${work.platform}" does not implement fetchChapterContent`);
        }

        const startCh = options.startChapter ?? 1;
        const endCh = options.endChapter ?? (options.chapterIds !== undefined ? startCh + options.chapterIds.length - 1 : startCh + 4);
        const requestedCount = options.chapterIds !== undefined
            ? options.chapterIds.length
            : (endCh - startCh + 1);
        if (requestedCount < 1 || startCh < 1 || endCh < startCh) {
            throw new RadarError("invalid-filter", "invalid chapter selection range");
        }
        if (requestedCount > MAX_CHAPTER_RANGE_PER_CALL) {
            throw new RadarError(
                "chapter-range-too-large",
                `requested ${String(requestedCount)} chapters, exceeding single-call maximum (${String(MAX_CHAPTER_RANGE_PER_CALL)})`,
            );
        }

        const allowCdp = options.allowCdp ?? (options.includeVip === true || options.includeComments === true);
        const ctx: RadarProviderContext = {
            http: this.http,
            cdp: this.cdp,
            fontCache: this.fontCache,
            snapshotDate: this.todayStamp(),
            allowCdp,
            signal: options.signal,
            onCaptchaWaiting: options.onCaptchaWaiting,
            onCaptchaResolved: options.onCaptchaResolved,
            onDiagnostic: this.onDiagnostic,
        };

        let targetTocItems: ChapterTocItem[] = [];
        if (options.chapterIds !== undefined && options.chapterIds.length > 0) {
            targetTocItems = options.chapterIds.map((id, i) => ({
                chapterId: id,
                chapterIndex: startCh + i,
                volumeName: null,
                chapterTitle: `第${String(startCh + i)}章`,
                isVip: options.includeVip === true,
                publishedAt: null,
                wordCount: null,
                sourceUrl: null,
            }));
        } else if (provider.fetchToc !== undefined) {
            const tocOut = await provider.fetchToc(work.platformWorkId, ctx);
            if (isRadarFetchSuccess(tocOut)) {
                this.store.saveTocItems(work.workUid, tocOut.data);
                targetTocItems = tocOut.data.filter((item) => item.chapterIndex >= startCh && item.chapterIndex <= endCh);
            } else {
                const errCode = tocOut.code === "auth_required"
                    ? "auth-required"
                    : tocOut.code === "cdp_unavailable"
                        ? "cdp-unavailable"
                        : tocOut.code === "captcha_timeout"
                            ? "captcha-timeout"
                            : "schema-drift";
                throw new RadarError(errCode, tocOut.message);
            }
        }

        const salt = ensureLocalSalt(this.radarDir);
        let collectedChapters = 0;
        let collectedParagraphStats = 0;
        let collectedBookReviews = 0;
        const skippedChapters: {readonly chapterId: string; readonly code: RadarSkipCode; readonly message: string}[] = [];

        for (let idx = 0; idx < targetTocItems.length; idx += 1) {
            if (options.signal?.aborted) break;
            const item = targetTocItems[idx]!;
            options.onProgress?.(
                `《${work.title}》 · ${item.chapterTitle}`,
                Math.round((idx / Math.max(1, targetTocItems.length)) * 100),
            );

            if (item.isVip && options.includeVip !== true) {
                skippedChapters.push({
                    chapterId: item.chapterId,
                    code: "auth_required",
                    message: "VIP chapter skipped because includeVip is false",
                });
                continue;
            }

            const chOutcome = await provider.fetchChapterContent(
                work.platformWorkId,
                item.chapterId,
                {
                    chapterIndex: item.chapterIndex,
                    chapterTitle: item.chapterTitle,
                    volumeName: item.volumeName,
                    includeVip: options.includeVip,
                },
                ctx,
            );

            if (!isRadarFetchSuccess(chOutcome)) {
                skippedChapters.push({
                    chapterId: item.chapterId,
                    code: chOutcome.code,
                    message: chOutcome.message,
                });
                continue;
            }

            const chapter = chOutcome.data;
            let paragraphStats: readonly ParagraphCommentStat[] = [];
            let chapterComments: readonly RedactedComment[] = [];

            if (options.includeComments === true && provider.fetchChapterAndParagraphComments !== undefined) {
                const commentsOut = await provider.fetchChapterAndParagraphComments(
                    work.platformWorkId,
                    chapter.chapterId,
                    chapter.paragraphs,
                    ctx,
                );
                if (commentsOut.status === "ok" || commentsOut.status === "partial") {
                    paragraphStats = computeParagraphCommentStats(
                        chapter.paragraphs,
                        commentsOut.data.paragraphBundles,
                        {
                            salt,
                            platform: work.platform,
                            chapterId: chapter.chapterId,
                            timeZone: this.timeZone,
                        },
                    );
                    chapterComments = redactAndSampleComments(commentsOut.data.chapterComments, {
                        salt,
                        platform: work.platform,
                        chapterId: chapter.chapterId,
                        defaultLevel: "chapter",
                        timeZone: this.timeZone,
                    });
                }
            }

            this.store.saveChapterAndComments({
                chapter,
                paragraphStats,
                chapterComments,
            });
            collectedChapters += 1;
            collectedParagraphStats += paragraphStats.length;
        }

        if (options.includeBookReviews === true && provider.fetchBookReviews !== undefined && !options.signal?.aborted) {
            const reviewsOut = await provider.fetchBookReviews(work.platformWorkId, {limit: 20}, ctx);
            if (reviewsOut.status === "ok" || reviewsOut.status === "partial") {
                const redactedReviews = redactAndSampleComments(reviewsOut.data, {
                    salt,
                    platform: work.platform,
                    defaultLevel: "book_review",
                    topLikedLimit: 15,
                    controversialLimit: 5,
                    timeZone: this.timeZone,
                });
                this.store.saveBookReviews(work.workUid, redactedReviews);
                collectedBookReviews = redactedReviews.length;
            }
        }

        options.onProgress?.("章节与互动语料采集完成", 100);
        return {
            workUid: work.workUid,
            collectedChapters,
            skippedChapters,
            collectedParagraphStats,
            collectedBookReviews,
        };
    }

    overview(options: {
        readonly platform: PlatformId;
        readonly snapshotDate?: string;
        readonly genderChannel?: GenderChannel;
        readonly metricGroup?: string;
        readonly compareDays?: number;
        readonly excludeNonfiction?: boolean;
    }): PlatformOverviewReport {
        if (!isValidPlatformId(options.platform)) {
            throw new RadarError("invalid-filter", `invalid platform identifier "${options.platform}"`);
        }
        const decl = this.store.getPlatformDeclaration(options.platform);
        if (decl === null) {
            throw new RadarError("platform-unavailable", `platform "${options.platform}" has no registered declaration or historical data`);
        }
        const targetDate = options.snapshotDate ?? this.store.getLatestSnapshotDate(options.platform);
        if (targetDate === null) {
            throw new RadarError("no-snapshots", `no snapshots stored yet for platform "${options.platform}"`);
        }
        const entries = this.store.readPlatformSnapshots(options.platform, targetDate);
        if (entries.length === 0) {
            throw new RadarError("no-snapshots", `no snapshots found for platform "${options.platform}" on ${targetDate}`);
        }

        const compareDays = options.compareDays ?? 1;
        const baselineDate = this.store.getBaselineSnapshotDate(options.platform, targetDate, compareDays);
        const baselineEntries = baselineDate !== null
            ? this.store.readPlatformSnapshots(options.platform, baselineDate)
            : [];
        const historyDatesByWork = this.store.readHistoryDatesByWork(options.platform, targetDate, 30);
        const skippedBoards = this.store.readSkippedBoardsForDate(options.platform, targetDate);

        return aggregatePlatformOverview({
            platform: options.platform,
            displayName: decl.displayName,
            snapshotDate: targetDate,
            boards: decl.boards,
            metrics: decl.metrics,
            entries,
            baselineDate,
            baselineEntries,
            historyDatesByWork,
            skippedBoards,
            genderChannel: options.genderChannel,
            metricGroup: options.metricGroup,
            excludeNonfiction: options.excludeNonfiction,
        });
    }

    sampleWorks(filter: SampleWorksFilter): readonly SampledWorkItem[] {
        if (!isValidPlatformId(filter.platform)) {
            throw new RadarError("invalid-filter", `invalid platform identifier "${filter.platform}"`);
        }
        if (filter.limit !== undefined && (!Number.isInteger(filter.limit) || filter.limit < 1 || filter.limit > 15)) {
            throw new RadarError("invalid-filter", "sample limit must be an integer between 1 and 15");
        }
        const decl = this.store.getPlatformDeclaration(filter.platform);
        if (decl === null) {
            throw new RadarError("platform-unavailable", `platform "${filter.platform}" is unknown`);
        }
        const targetDate = filter.snapshotDate ?? this.store.getLatestSnapshotDate(filter.platform);
        if (targetDate === null) {
            throw new RadarError("no-snapshots", `no snapshots stored yet for platform "${filter.platform}"`);
        }
        const entries = this.store.readPlatformSnapshots(filter.platform, targetDate);
        if (entries.length === 0) {
            throw new RadarError("no-snapshots", `no snapshots stored on ${targetDate} for platform "${filter.platform}"`);
        }
        const baselineDate = this.store.getBaselineSnapshotDate(filter.platform, targetDate, 1);
        const baselineEntries = baselineDate !== null
            ? this.store.readPlatformSnapshots(filter.platform, baselineDate)
            : [];

        return samplePlatformWorks({
            entries,
            boards: decl.boards,
            filter,
            baselineEntries,
        });
    }

    workTimeline(workUid: string, days: number = 30): WorkTimelineReport {
        if (!Number.isInteger(days) || days < 1 || days > 365) {
            throw new RadarError("invalid-filter", "days must be an integer between 1 and 365");
        }
        return this.store.readWorkTimeline(workUid, days);
    }

    hotParagraphs(workUid: string, topK: number = 10): readonly HotParagraphItem[] {
        if (!Number.isInteger(topK) || topK < 1 || topK > 10) {
            throw new RadarError("invalid-filter", "topK must be an integer between 1 and 10");
        }
        const work = this.store.getWork(workUid);
        if (work === null) {
            throw new RadarError("work-not-found", `work "${workUid}" does not exist`);
        }
        const items = this.store.readHotParagraphs(workUid, topK);
        if (items.length === 0) {
            throw new RadarError("no-chapter-corpus", `work "${workUid}" has no collected chapters or paragraph comment corpus yet`);
        }
        return items;
    }

    exportStyleLab(options: {readonly outDir?: string; readonly filter?: StyleLabExportFilter} = {}): StyleLabManifest {
        return exportStyleLabCorpus(this.store, {
            radarDir: this.radarDir,
            outDir: options.outDir,
            filter: options.filter,
        });
    }

    close(): void {
        this.stopRegistryWatch();
        this.cdp?.close();
        this.store.close();
    }
}
