/**
 * `RadarStoragePort`：主引擎层与 Bun SQLite WAL 持久层的解耦端口（radar.data-layer、radar.corpus、radar.analytics、radar.dashboard-ui）。
 *
 * 主入口 `.` 只依赖本抽象端口，不直接导入 `bun:sqlite` 或 `@notnotype/nb-flock`。
 */

import type {
    AcquisitionMode,
    BoardSlice,
    BookReviewSummary,
    ChapterObservationVisibility,
    ChapterParagraph,
    ChapterParagraphContextQuery,
    ChapterParagraphContextResponse,
    ChapterTocItem,
    CleanupPreviewResponse,
    DirectScheduleConfig,
    DossierChapterTocSummary,
    FetchedBoardPayload,
    FetchedChapterPayload,
    GenderChannel,
    HotParagraphItem,
    NormalizedRankEntry,
    NormalizedWork,
    ObservationVisibilityLevel,
    OperationRecord,
    ParagraphCommentStat,
    ParagraphPulsePoint,
    PlatformId,
    RadarBoardDescriptor,
    RadarRunRecord,
    RadarSourceDeclaration,
    RedactedComment,
    SavedFilter,
    SkippedBoardInfo,
    StorageBreakdown,
    StoredLiteralSnapshot,
    StudyNoteRecord,
    StyleLabBookReviewRow,
    StyleLabChapterRow,
    StyleLabExcludedCounts,
    StyleLabParaCommentRow,
    StyleLabWorkRow,
    TextEvidenceRef,
    WorkTimelineReport,
} from "./contracts";

export interface StyleLabExportFilter {
    readonly platforms?: readonly PlatformId[];
    readonly workUids?: readonly string[];
    readonly onlyWithChapters?: boolean;
}

export interface StyleLabCorpusDataset {
    readonly works: readonly StyleLabWorkRow[];
    readonly chapters: readonly StyleLabChapterRow[];
    readonly paraComments: readonly StyleLabParaCommentRow[];
    readonly bookReviews: readonly StyleLabBookReviewRow[];
    readonly sliceIds: readonly string[];
    readonly saltGeneration: number;
    readonly excludedCounts: StyleLabExcludedCounts;
    readonly visibilityCoverage: {
        readonly complete_body_chapters: number;
        readonly complete_para_count_chapters: number;
        readonly complete_chapter_comment_chapters: number;
        readonly works_with_book_reviews: number;
    };
}

export interface StyleLabCorpusSource {
    readStyleLabDataset(filter?: StyleLabExportFilter): StyleLabCorpusDataset;
}

export interface StoredPlatformSummary {
    readonly declaration: RadarSourceDeclaration;
    readonly ownerPluginId: string;
    readonly ownerGeneration: number;
    readonly literalSnapshot: StoredLiteralSnapshot;
    readonly active: boolean;
    readonly latestSnapshotDate: string | null;
    readonly latestSliceIds: readonly string[];
    readonly snapshotDayCount: number;
    readonly storedWorkCount: number;
}

export interface WorkHistorySummary {
    readonly dates: Set<string>;
    readonly firstSeenAt: string;
    readonly wordCountSeries: readonly {readonly date: string; readonly observedAt: string; readonly wordCount: number}[];
}

export interface RadarStoragePort extends StyleLabCorpusSource {
    isInitialized(): boolean;
    acquireWriteSession?(): {release(): void};
    recoverInterruptedRunsIfUnlocked?(): boolean;
    getSaltGeneration(): number;
    incrementSaltGeneration(): number;

    assertSufficientDiskSpace(): void;
    measureStorageBreakdown(): StorageBreakdown;
    previewCleanup(cutoffDate: string): CleanupPreviewResponse;
    executeCleanup(cutoffDate: string): {
        readonly deletedSlices: number;
        readonly deletedWorks: number;
        readonly deletedChapters: number;
        readonly vacuumedPages: number;
    };

    upsertPlatformDeclaration(
        declaration: RadarSourceDeclaration,
        options?: {
            readonly active?: boolean;
            readonly ownerPluginId?: string;
            readonly ownerGeneration?: number;
            readonly locale?: string;
        },
    ): void;
    setPlatformActive(platform: PlatformId, active: boolean): void;
    getPlatformRecord(platform: PlatformId): {
        readonly declaration: RadarSourceDeclaration;
        readonly ownerPluginId: string;
        readonly ownerGeneration: number;
        readonly literalSnapshot: StoredLiteralSnapshot;
        readonly active: boolean;
    } | null;
    getPlatformDeclaration(platform: PlatformId): RadarSourceDeclaration | null;
    listStoredPlatforms(): readonly StoredPlatformSummary[];

    publishBoardSlice(input: {
        readonly payload: FetchedBoardPayload;
        readonly board: RadarBoardDescriptor;
        readonly runId: string;
        readonly ownerPluginId?: string;
        readonly ownerGeneration?: number;
        readonly modeUsed: AcquisitionMode;
        readonly degradedFrom?: "direct" | null;
        readonly qualityStatus?: "ok" | "partial";
        readonly fieldCompleteness?: number;
        readonly warnings?: readonly string[];
        readonly observedAt?: string;
        readonly publishedAt?: string;
        readonly timezone?: string;
        readonly contentHash?: string | null;
    }): BoardSlice;

    /** 兼容便捷入口：内部按 `full_board` 原子切片发布。 */
    saveBoardSnapshot(input: {
        readonly payload: FetchedBoardPayload;
        readonly runId: string;
        readonly modeUsed: AcquisitionMode;
        readonly capturedAt: string;
    }): BoardSlice;

    recordRun(run: RadarRunRecord): void;
    getRun(runId: string): RadarRunRecord | null;
    getLatestRun(): RadarRunRecord | null;

    getWork(workUid: string): NormalizedWork | null;
    upsertWork(work: NormalizedWork, capturedAt?: string): void;
    findManualClaimCandidates(platform: PlatformId, title: string, authorNorm: string): {
        readonly matchedWorkUid: string | null;
        readonly ambiguous: boolean;
    };
    setWorkStarred(input: {
        readonly workUid: string;
        readonly starred: boolean;
        readonly watchNote?: string | null;
        readonly baselineSliceId?: string | null;
        readonly candidateSliceIds?: readonly string[];
    }): NormalizedWork;
    listStarredWorks(platform?: PlatformId): readonly NormalizedWork[];

    listSavedFilters(platform?: PlatformId): readonly SavedFilter[];
    saveFilter(filter: Omit<SavedFilter, "updatedAt"> & {readonly updatedAt?: string}): SavedFilter;
    deleteSavedFilter(filterId: string): boolean;

    listStudyNotes(studyKey: string, workUid?: string): readonly StudyNoteRecord[];
    saveStudyNote(note: Omit<StudyNoteRecord, "updatedAt"> & {readonly updatedAt?: string}): StudyNoteRecord;

    listAvailableSnapshotDates(platform: PlatformId): readonly string[];
    getLatestSnapshotDate(platform: PlatformId): string | null;
    getBaselineSnapshotDate(platform: PlatformId, targetDate: string, compareDays: number): string | null;
    listActiveSlices(options: {
        readonly platform: PlatformId;
        readonly snapshotDate?: string;
        readonly boardId?: string;
        readonly genderChannel?: GenderChannel;
        readonly includeExcerpts?: boolean;
    }): readonly BoardSlice[];
    getSlicesByIds(sliceIds: readonly string[]): {
        readonly slices: readonly BoardSlice[];
        readonly missingSliceIds: readonly string[];
    };
    readEntriesForSlices(sliceIds: readonly string[]): readonly NormalizedRankEntry[];
    readPlatformSnapshots(platform: PlatformId, snapshotDate: string): readonly NormalizedRankEntry[];
    readSkippedBoardsForDate(platform: PlatformId, snapshotDate: string): readonly SkippedBoardInfo[];
    readHistoryDatesByWork(platform: PlatformId, upToDate: string, windowDays?: number): Map<string, Set<string>>;
    readWorkObservationHistory(platform: PlatformId, upToDate: string, windowDays?: number): Map<string, WorkHistorySummary>;
    readLastKnownMetricsBefore(
        platform: PlatformId,
        beforeOrOnDate: string,
        workUids: readonly string[],
        scopeByWork?: ReadonlyMap<string, {readonly boardId: string | null; readonly primaryMetricKey: string | null}>,
    ): Map<string, {readonly date: string; readonly value: number}>;
    readLastAppearancesOnOrBefore?(
        platform: PlatformId,
        onOrBeforeDate: string,
        workUids: readonly string[],
        boardId?: string | null,
    ): Map<string, {
        readonly snapshotDate: string;
        readonly boardId: string;
        readonly rankPos: number;
        readonly primaryMetricKey: string | null;
        readonly primaryMetricValue: number | null;
    }>;
    listBoardLatestSliceSummaries?(
        platform: PlatformId,
    ): readonly {
        readonly boardId: string;
        readonly latestSnapshotDate: string | null;
        readonly latestObservedAt: string | null;
        readonly latestModeUsed: AcquisitionMode | null;
    }[];
    readWorkSparklines(
        workUids: readonly string[],
        boardId: string | null,
        upToDate: string,
        windowDays: number,
        options?: {
            readonly primaryMetricByWork?: ReadonlyMap<string, {readonly boardId: string | null; readonly primaryMetricKey: string | null}>;
        },
    ): Map<string, readonly {readonly date: string; readonly rankPos: number | null; readonly metricValue: number | null}[]>;
    readWorkTimeline(
        workUid: string,
        options?: number | {
            readonly days?: number;
            readonly upToDate?: string;
            readonly boardId?: string | null;
            readonly lockedSliceIds?: readonly string[];
            readonly includeReviews?: boolean;
            readonly compareWorkUids?: readonly string[];
        },
    ): WorkTimelineReport;

    saveTocItems(workUid: string, items: readonly ChapterTocItem[], capturedAt?: string): void;
    listWorkToc(workUid: string): readonly DossierChapterTocSummary[];
    countSampledChaptersByWork(workUids: readonly string[]): Map<string, number>;
    saveChapterAndComments(input: {
        readonly chapter: FetchedChapterPayload;
        readonly paragraphStats: readonly ParagraphCommentStat[];
        readonly chapterComments: readonly RedactedComment[];
        readonly capturedAt?: string;
    }): {readonly reanchoredComments: number; readonly staleComments: number};
    updateChapterVisibility(
        workUid: string,
        chapterId: string,
        patch: Partial<ChapterObservationVisibility>,
        capturedAt?: string,
    ): void;
    saveBookReviews(
        workUid: string,
        reviews: readonly RedactedComment[],
        options?: {readonly visibility?: ObservationVisibilityLevel; readonly ratingScale?: number | null; readonly capturedAt?: string},
    ): void;
    readBookReviewSummary(workUid: string): BookReviewSummary;
    readChapterWithParagraphs(workUid: string, chapterId: string): FetchedChapterPayload | null;
    readChapterParagraphPulses(workUid: string, chapterId: string): readonly ParagraphPulsePoint[];
    readChapterParagraphContext(query: ChapterParagraphContextQuery): ChapterParagraphContextResponse;
    verifyTextEvidenceRef(ref: TextEvidenceRef): ChapterParagraph;
    readHotParagraphs(
        workUid: string,
        options?: number | {
            readonly topK?: number;
            readonly startChapter?: number;
            readonly endChapter?: number;
            readonly enforceModelBudget?: boolean;
            readonly requirePositiveComments?: boolean;
        },
    ): readonly HotParagraphItem[];

    getOperation(operationKey: string): OperationRecord | null;
    beginOrReuseOperation(input: {
        readonly operationKey: string;
        readonly toolName: string;
        readonly argsHash: string;
    }): {readonly reused: boolean; readonly record: OperationRecord};
    completeOperation(input: {
        readonly operationKey: string;
        readonly status: OperationRecord["status"];
        readonly targetId?: string | null;
        readonly resultJson?: string | null;
    }): void;

    recordScheduleTrigger(input: {
        readonly scheduleId: string;
        readonly plannedAt: string;
        readonly targetBoardsHash: string;
        readonly startedAt: string;
    }): boolean;
    /** 撤销还没有运行结果的当日认领，让之后的 tick 可以重试。 */
    releaseScheduleTrigger(input: {
        readonly scheduleId: string;
        readonly plannedAt: string;
        readonly targetBoardsHash: string;
    }): void;
    completeScheduleTrigger(input: {
        readonly scheduleId: string;
        readonly plannedAt: string;
        readonly targetBoardsHash: string;
        readonly observedAt: string;
        readonly publishedAt: string;
        readonly runId: string;
    }): void;
    getDirectScheduleConfig(scheduleId?: string): DirectScheduleConfig | null;
    saveDirectScheduleConfig(config: DirectScheduleConfig): DirectScheduleConfig;

    pruneSnapshotsBefore(cutoffDate: string): {readonly deletedSnapshots: number};
    close(): void;
}
