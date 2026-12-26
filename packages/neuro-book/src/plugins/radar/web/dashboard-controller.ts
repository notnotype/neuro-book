/**
 * 扫榜融合采风看板响应式状态与动作控制器（docs/specs/radar/dashboard-ui.md）：
 *
 * - 统一锁定 `DashboardSliceContext`（顶栏题记、水位尺、异动/走势、榜单表与伴读岛共享同一批 `sliceIds`）；
 * - 后台 `slicesUpdated` 事件到达时冻结当前浏览视图，仅点亮非打扰切换提示条；
 * - 零静默联网、零默认深采：首开与全部筛选/排序/翻页/选书/切段均为本地只读 RPC；
 * - 外部宿主能力（建书、同步开书草稿、唤起 Agent 会话、打开设置、客户端界面偏好记录）全部经可选宿主适配器注入，
 *   确保在真实工作台、无作品书架叠层、Component Lab 与 Vitest DOM 测试中均 100% 确定性运行。
 */

import {computed, markRaw, reactive, ref, shallowRef} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import type {
    BoardCoverageKind,
    BoardWorkRowView,
    BoardWorksPageQuery,
    BoardWorksPageResponse,
    BookOpeningHandoffInput,
    BookOpeningHandoffPackage,
    ChapterParagraphContextResponse,
    ChapterSamplingPreview,
    CleanupPreviewResponse,
    ContractV1MainGenre,
    DashboardOverviewResponse,
    DirectScheduleConfig,
    ExportOrBriefPreviewResponse,
    GenderChannel,
    ManualSnapshotPreviewResponse,
    MetricDescriptor,
    OpeningTriptychResponse,
    PlatformId,
    RadarBoardDescriptor,
    RadarPlatformStatusItem,
    RadarRunItemRecord,
    RadarRunRecord,
    RadarStatusReport,
    SavedFilter,
    SerialStatus,
    StorageBreakdown,
    StudyNoteTag,
    StyleLabManifest,
    StyleLabPreviewResponse,
    WorkDossierResponse,
} from "@notnotype/nb-radar/contracts";

import type {
    CleanupExecutionOutput,
    CollectBoardsInput,
    CollectChaptersInput,
    CollectChaptersOutput,
    CommitManualSnapshotRpcInput,
    CommitManualSnapshotRpcOutput,
    ConfigureDirectScheduleInput,
    ExportStyleLabInput,
    OpenDedicatedLoginInput,
    OpenDedicatedLoginOutput,
    PreviewChapterSamplingInput,
    RadarBrowserClient,
    RetryFailedRunItemsInput,
    SaveFilterInput,
    SaveStudyNoteInput,
    SetWorkStarredInput,
    SlicesUpdatedEvent,
    StatusQueryInput,
} from "../shared/contracts";
import {selectDefaultVisibleMetricKeys} from "./formatters";

export type RadarRpcOutcome<T> =
    | {readonly ok: true; readonly value: T}
    | {readonly ok: false; readonly errorCode: string; readonly message: string};

export interface RadarRemoteAdapter {
    queryDashboardOverview(input: {
        readonly platform: PlatformId;
        readonly genderChannel?: GenderChannel;
        readonly boardScope?: string;
        readonly snapshotDate?: string;
        readonly compareDays?: 1 | 7 | 30;
    }): Promise<RadarRpcOutcome<DashboardOverviewResponse>>;
    queryBoardWorksPage(input: BoardWorksPageQuery): Promise<RadarRpcOutcome<BoardWorksPageResponse>>;
    queryWorkDossier(input: {
        readonly workUid: string;
        readonly sliceIds?: readonly string[];
        readonly compareWorkUid?: string | null;
        readonly selectedChapterId?: string | null;
    }): Promise<RadarRpcOutcome<WorkDossierResponse>>;
    queryChapterParagraphContext(input: {
        readonly workUid: string;
        readonly chapterId: string;
        readonly paraIndex?: number;
        readonly chapterCommentCursor?: string | null;
    }): Promise<RadarRpcOutcome<ChapterParagraphContextResponse>>;
    queryOpeningTriptych(input: {readonly workUids: readonly string[]}): Promise<RadarRpcOutcome<OpeningTriptychResponse>>;
    previewChapterSampling(input: PreviewChapterSamplingInput): Promise<RadarRpcOutcome<ChapterSamplingPreview>>;
    previewExportOrBrief(input: {
        readonly kind: "stylelab" | "markdown_brief" | "csv_table" | "json_table";
        readonly platform: PlatformId;
        readonly sliceIds?: readonly string[];
        readonly workUids?: readonly string[];
        readonly includeSampleRows?: boolean;
        readonly boardQuery?: BoardWorksPageQuery;
    }): Promise<RadarRpcOutcome<ExportOrBriefPreviewResponse>>;
    prepareBookOpeningHandoff(input: BookOpeningHandoffInput): Promise<RadarRpcOutcome<BookOpeningHandoffPackage>>;
    status(input: StatusQueryInput): Promise<RadarRpcOutcome<RadarStatusReport>>;
    getStorageStatus(): Promise<RadarRpcOutcome<StorageBreakdown>>;
    previewCleanup(cutoffDate: string): Promise<RadarRpcOutcome<CleanupPreviewResponse>>;
    executeCleanup(cutoffDate: string): Promise<RadarRpcOutcome<CleanupExecutionOutput>>;
    configureDirectSchedule(input: ConfigureDirectScheduleInput): Promise<RadarRpcOutcome<DirectScheduleConfig>>;
    previewManualSnapshot(input: {
        readonly rawContent: string;
        readonly platform: PlatformId;
        readonly boardId: string;
        readonly genderChannel: GenderChannel;
        readonly snapshotDate?: string;
        readonly timezone?: string;
        readonly coverageKind?: BoardCoverageKind;
        readonly primaryMetricKey?: string | null;
    }): Promise<RadarRpcOutcome<ManualSnapshotPreviewResponse>>;
    commitManualSnapshot(input: CommitManualSnapshotRpcInput): Promise<RadarRpcOutcome<CommitManualSnapshotRpcOutput>>;
    collect(input: CollectBoardsInput): Promise<RadarRpcOutcome<RadarRunRecord>>;
    retryFailedRunItems(input: RetryFailedRunItemsInput): Promise<RadarRpcOutcome<RadarRunRecord>>;
    collectChapters(input: CollectChaptersInput): Promise<RadarRpcOutcome<CollectChaptersOutput>>;
    openDedicatedLoginWindow(input: OpenDedicatedLoginInput): Promise<RadarRpcOutcome<OpenDedicatedLoginOutput>>;
    confirmExternalCdpTarget(): Promise<RadarRpcOutcome<{readonly confirmed: boolean; readonly browserVersion: string | null}>>;
    setWorkStarred(input: SetWorkStarredInput): Promise<RadarRpcOutcome<{readonly workUid: string; readonly isStarred?: boolean}>>;
    saveFilter(input: SaveFilterInput): Promise<RadarRpcOutcome<SavedFilter>>;
    deleteSavedFilter(filterId: string): Promise<RadarRpcOutcome<{readonly deleted: boolean}>>;
    saveStudyNote(input: SaveStudyNoteInput): Promise<RadarRpcOutcome<{readonly noteId: string}>>;
    exportStyleLab(input: ExportStyleLabInput): Promise<RadarRpcOutcome<StyleLabManifest>>;
    subscribeSlicesUpdated?(listener: (payload: SlicesUpdatedEvent) => void): () => void;
}

function unwrapRemoteResult<T>(res: {readonly ok: true; readonly value: T} | {readonly ok: false; readonly code: string; readonly detail?: unknown}): RadarRpcOutcome<T> {
    if (res.ok) {
        return {ok: true, value: res.value};
    }
    const detail = res.detail as {readonly code?: unknown; readonly detail?: unknown} | undefined;
    if (res.code === "radar-failed" && detail !== undefined && typeof detail.code === "string") {
        return {
            ok: false,
            errorCode: detail.code,
            message: typeof detail.detail === "string" ? detail.detail : detail.code,
        };
    }
    return {
        ok: false,
        errorCode: res.code,
        message: typeof detail?.detail === "string" ? detail.detail : res.code,
    };
}

export function createBrowserClientAdapter(client: RadarBrowserClient): RadarRemoteAdapter {
    return {
        queryDashboardOverview: async (input) => unwrapRemoteResult(await client.queryDashboardOverview({
            platform: input.platform,
            ...(input.genderChannel !== undefined ? {genderChannel: input.genderChannel} : {}),
            ...(input.boardScope !== undefined ? {boardScope: input.boardScope} : {}),
            ...(input.snapshotDate !== undefined ? {snapshotDate: input.snapshotDate} : {}),
            ...(input.compareDays !== undefined ? {compareDays: input.compareDays} : {}),
        })),
        queryBoardWorksPage: async (input) => unwrapRemoteResult(await client.queryBoardWorksPage(input)),
        queryWorkDossier: async (input) => unwrapRemoteResult(await client.queryWorkDossier({
            workUid: input.workUid,
            ...(input.sliceIds !== undefined ? {sliceIds: [...input.sliceIds]} : {}),
            ...(input.compareWorkUid !== undefined ? {compareWorkUid: input.compareWorkUid} : {}),
            ...(input.selectedChapterId !== undefined ? {selectedChapterId: input.selectedChapterId} : {}),
        })),
        queryChapterParagraphContext: async (input) => unwrapRemoteResult(await client.queryChapterParagraphContext(input)),
        queryOpeningTriptych: async (input) => unwrapRemoteResult(await client.queryOpeningTriptych({workUids: [...input.workUids]})),
        previewChapterSampling: async (input) => unwrapRemoteResult(await client.previewChapterSampling(input)),
        previewExportOrBrief: async (input) => unwrapRemoteResult(await client.previewExportOrBrief({
            kind: input.kind,
            platform: input.platform,
            ...(input.sliceIds !== undefined ? {sliceIds: [...input.sliceIds]} : {}),
            ...(input.workUids !== undefined ? {workUids: [...input.workUids]} : {}),
            ...(input.includeSampleRows !== undefined ? {includeSampleRows: input.includeSampleRows} : {}),
            ...(input.boardQuery !== undefined ? {boardQuery: input.boardQuery} : {}),
        })),
        prepareBookOpeningHandoff: async (input) => unwrapRemoteResult(await client.prepareBookOpeningHandoff(input)),
        status: async (input) => unwrapRemoteResult(await client.status(input)),
        getStorageStatus: async () => unwrapRemoteResult(await client.getStorageStatus({})),
        previewCleanup: async (cutoffDate) => unwrapRemoteResult(await client.previewCleanup({cutoffDate})),
        executeCleanup: async (cutoffDate) => unwrapRemoteResult(await client.executeCleanup({cutoffDate})),
        configureDirectSchedule: async (input) => unwrapRemoteResult(await client.configureDirectSchedule(input)),
        previewManualSnapshot: async (input) => unwrapRemoteResult(await client.previewManualSnapshot(input)),
        commitManualSnapshot: async (input) => unwrapRemoteResult(await client.commitManualSnapshot(input)),
        collect: async (input) => unwrapRemoteResult(await client.collect(input)),
        retryFailedRunItems: async (input) => unwrapRemoteResult(await client.retryFailedRunItems(input)),
        collectChapters: async (input) => unwrapRemoteResult(await client.collectChapters(input)),
        openDedicatedLoginWindow: async (input) => unwrapRemoteResult(await client.openDedicatedLoginWindow(input)),
        confirmExternalCdpTarget: async () => unwrapRemoteResult(await client.confirmExternalCdpTarget({})),
        setWorkStarred: async (input) => unwrapRemoteResult(await client.setWorkStarred(input)),
        saveFilter: async (input) => unwrapRemoteResult(await client.saveFilter(input)),
        deleteSavedFilter: async (filterId) => unwrapRemoteResult(await client.deleteSavedFilter({filterId})),
        saveStudyNote: async (input) => unwrapRemoteResult(await client.saveStudyNote(input)),
        exportStyleLab: async (input) => unwrapRemoteResult(await client.exportStyleLab(input)),
        subscribeSlicesUpdated: (listener) => {
            let disposed = false;
            let unsub: (() => void) | null = null;
            void client.events.slicesUpdated.subscribe({}, (payload) => {
                if (!disposed) listener(payload);
            }).then((sub) => {
                if (!sub.ok) return;
                if (disposed) {
                    sub.value.release();
                } else {
                    unsub = () => sub.value.release();
                }
            }).catch(() => {});
            return () => {
                disposed = true;
                unsub?.();
            };
        },
    };
}

export interface RadarUiPreferences {
    readonly visibleMetricsByPlatform: Readonly<Record<string, readonly string[]>>;
    readonly dossierWidthPx: number;
    readonly dossierCollapsed: boolean;
}

export interface RadarHostActions {
    readonly getLocale?: () => string;
    readonly openSettingsSection?: () => void;
    readonly backToShelf?: () => void;
    readonly copyText?: (text: string) => Promise<boolean>;
    readonly downloadTextFile?: (filename: string, content: string, mime: string) => void;
    readonly createProjectWithGenesisNotes?: (input: {
        readonly title: string;
        readonly description: string;
        readonly mainGenre: ContractV1MainGenre | null;
        readonly privateNotes: BookOpeningHandoffPackage["notesSplit"]["privateNotes"];
        readonly aiNotes: BookOpeningHandoffPackage["notesSplit"]["aiNotes"];
        readonly forbiddenCompetitorTitles: readonly string[];
    }) => Promise<{readonly ok: true; readonly projectId: string} | {readonly ok: false; readonly message: string}>;
    readonly syncOpeningDraft?: (input: {
        readonly recommendedGenre: string | null;
        readonly subGenreCapsules: readonly string[];
        readonly seedNote: string;
    }) => Promise<{readonly ok: true} | {readonly ok: false; readonly unavailable?: boolean; readonly message: string}>;
    readonly sendToAgentSession?: (promptText: string) => Promise<{readonly ok: true} | {readonly ok: false; readonly message: string}>;
    readonly notify?: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
    readonly readPreferences?: () => RadarUiPreferences | null;
    readonly writePreferences?: (prefs: RadarUiPreferences) => void;
}

export type WordSegmentKey = "all" | "seedling" | "growing" | "long";

export interface RadarTableFilterState {
    watchlistOnly: boolean;
    wordSegment: WordSegmentKey;
    serialStatus: "" | SerialStatus;
    mainCategory: string;
    tagsAll: string[];
    tagsExclude: string[];
    onlyWithSampledChapters: boolean;
    onlyNewEntries: boolean;
    onlyComparable: boolean;
    keyword: string;
    sortField: string;
    sortDir: "asc" | "desc";
    pageSize: number;
}

export type ActiveRadarDialog =
    | null
    | "manual-import"
    | "stylelab"
    | "export"
    | "storage"
    | "genesis"
    | "agent-preview"
    | "triptych";

export function wordSegmentBounds(seg: WordSegmentKey): {readonly minWords?: number; readonly maxWords?: number} {
    switch (seg) {
        case "seedling":
            return {maxWords: 300_000};
        case "growing":
            return {minWords: 300_001, maxWords: 1_000_000};
        case "long":
            return {minWords: 1_000_001};
        case "all":
        default:
            return {};
    }
}

export function createRadarDashboardController(
    remote: RadarRemoteAdapter,
    host: RadarHostActions = {},
) {
    const initialPrefs = host.readPreferences?.() ?? {
        visibleMetricsByPlatform: {},
        dossierWidthPx: 432,
        dossierCollapsed: false,
    };

    const locale = computed(() => host.getLocale?.() ?? "zh-CN");

    // 顶栏范围状态
    const selectedPlatform = ref<PlatformId>("fanqie");
    const genderChannel = ref<GenderChannel>("mixed");
    const boardScope = ref<string>("__merged__");
    const compareDays = ref<1 | 7 | 30>(7);
    const requestedSnapshotDate = ref<string | undefined>(undefined);

    // 核心查询响应
    const initialLoading = ref(false);
    const pageLoading = ref(false);
    const fatalError = ref<string | null>(null);
    const statusMessage = ref<string>("");

    const overviewData: ShallowRef<DashboardOverviewResponse | null> = shallowRef(null);
    const worksPage: ShallowRef<BoardWorksPageResponse | null> = shallowRef(null);

    // 冻结切片与过期状态
    const hasNewerSlicesBanner = ref(false);
    const sliceExpiredBanner = ref(false);

    // 通道浮层与后台采集状态
    const channelPopoverOpen = ref(false);
    const channelStatusReport: ShallowRef<RadarStatusReport | null> = shallowRef(null);
    const collectingBoards = ref(false);

    // 复合筛选与稳定游标栈
    const filter = reactive<RadarTableFilterState>({
        watchlistOnly: false,
        wordSegment: "all",
        serialStatus: "",
        mainCategory: "",
        tagsAll: [],
        tagsExclude: [],
        onlyWithSampledChapters: false,
        onlyNewEntries: false,
        onlyComparable: false,
        keyword: "",
        sortField: "rankPos",
        sortDir: "asc",
        pageSize: 50,
    });
    const cursorStack = ref<Array<string | null>>([null]);
    const pageIndex = ref(0);

    // 平台级动态可见列配置
    const visibleMetricsMap = ref<Record<string, readonly string[]>>({
        ...initialPrefs.visibleMetricsByPlatform,
    });

    // 主岛上半区右侧双页签
    const macroRightTab = ref<"movers" | "trends">("movers");

    // 单书伴读岛与窄屏双页状态
    const dossierWidthPx = ref(initialPrefs.dossierWidthPx);
    const dossierCollapsed = ref(initialPrefs.dossierCollapsed);
    const drawerDossierOpen = ref(false);
    const narrowPage = ref<"list" | "dossier">("list");
    const lastFocusedWorkUid = ref<string | null>(null);

    const selectedWorkUid = ref<string | null>(null);
    const compareBenchmarkWorkUid = ref<string | null>(null);
    const dossierLoading = ref(false);
    const dossierData: ShallowRef<WorkDossierResponse | null> = shallowRef(null);
    const paraLoading = ref(false);
    const paraContext: ShallowRef<ChapterParagraphContextResponse | null> = shallowRef(null);
    const dossierActiveTab = ref<"pulse" | "chapter_comments" | "book_reviews">("pulse");

    // 单书原位开篇采样预演与进度
    const samplingPreviewLoading = ref(false);
    const samplingPreview: ShallowRef<ChapterSamplingPreview | null> = shallowRef(null);
    const samplingInProgress = ref(false);
    const samplingCancelled = ref(false);
    const samplingCustomRangeOpen = ref(false);
    const samplingCustomStart = ref(1);
    const samplingCustomEnd = ref(3);

    // 2–4 本黄金三章并排对照勾选
    const compareSelection = ref<BoardWorkRowView[]>([]);
    const compareCrossPlatformWarning = ref(false);
    const triptychLoading = ref(false);
    const triptychData: ShallowRef<OpeningTriptychResponse | null> = shallowRef(null);

    // 工具浮窗状态
    const activeDialog = ref<ActiveRadarDialog>(null);

    // Mode C 两步预览状态
    const manualDraft = reactive({
        platform: "fanqie" as PlatformId,
        boardId: "",
        genderChannel: "male" as GenderChannel,
        snapshotDate: "",
        coverageKind: "full_board" as BoardCoverageKind,
        rawContent: "",
    });
    const manualPreviewLoading = ref(false);
    const manualCommitLoading = ref(false);
    const manualNovelRejected = ref(false);
    const manualError = ref<string | null>(null);
    const manualPreview: ShallowRef<ManualSnapshotPreviewResponse | null> = shallowRef(null);

    // StyleLab 摘要与按需样例状态
    const stylelabScopeWorkUids = ref<string[]>([]);
    const stylelabLoading = ref(false);
    const stylelabExporting = ref(false);
    const stylelabShowSample = ref(false);
    const stylelabPreview: ShallowRef<StyleLabPreviewResponse | null> = shallowRef(null);
    const stylelabLastManifest: ShallowRef<StyleLabManifest | null> = shallowRef(null);

    // 简报与公开数表预览导出状态
    const exportKind = ref<"markdown_brief" | "csv_table" | "json_table">("markdown_brief");
    const exportWorkUids = ref<string[]>([]);
    const exportLoading = ref(false);
    const exportPreview: ShallowRef<ExportOrBriefPreviewResponse | null> = shallowRef(null);

    // 存储、定时直采与两阶段清理状态
    const storageLoading = ref(false);
    const storageBreakdown: ShallowRef<StorageBreakdown | null> = shallowRef(null);
    const scheduleDraft = reactive({
        enabled: false,
        dailyHour: 8,
        dailyMinute: 30,
    });
    const cleanupCutoffDate = ref("");
    const cleanupPreviewLoading = ref(false);
    const cleanupExecuting = ref(false);
    const cleanupPreview: ShallowRef<CleanupPreviewResponse | null> = shallowRef(null);

    // 立项开书交接状态（零竞品书名/简介预填）
    const genesisLoading = ref(false);
    const genesisSubmitting = ref(false);
    const genesisPackage: ShallowRef<BookOpeningHandoffPackage | null> = shallowRef(null);
    const genesisDraft = reactive({
        sourcePlatform: "fanqie" as PlatformId,
        sourceCategory: "",
        sourceSubCategory: "",
        sourceTags: [] as string[],
        referenceWorkUids: [] as string[],
        forbiddenCompetitorTitles: [] as string[],
        selectedMainGenre: null as ContractV1MainGenre | null,
        selectedCapsules: [] as string[],
        newBookTitle: "",
        authorDirectionNote: "",
        checkedAiPrinciples: [] as string[],
    });

    // Agent 深析结构化预览状态
    const agentPreviewPrompt = ref("");
    const agentPreviewMeta = ref<{
        readonly platform: string;
        readonly sliceIds: readonly string[];
        readonly workUid: string | null;
        readonly workTitle: string | null;
    } | null>(null);
    const agentSending = ref(false);

    function persistPrefs(): void {
        host.writePreferences?.({
            visibleMetricsByPlatform: visibleMetricsMap.value,
            dossierWidthPx: dossierWidthPx.value,
            dossierCollapsed: dossierCollapsed.value,
        });
    }

    // 计算派生属性
    const platforms: ComputedRef<readonly RadarPlatformStatusItem[]> = computed(
        () => overviewData.value?.platforms ?? [],
    );
    const activePlatforms = computed(() => platforms.value.filter((p) => p.active));
    const inactivePlatformsWithHistory = computed(
        () => platforms.value.filter((p) => !p.active && (p.snapshotDayCount > 0 || p.storedWorkCount > 0)),
    );
    const currentPlatformInfo = computed(
        () => platforms.value.find((p) => p.platform === selectedPlatform.value) ?? null,
    );
    const boards: ComputedRef<readonly RadarBoardDescriptor[]> = computed(
        () => overviewData.value?.boards ?? [],
    );
    const metrics: ComputedRef<readonly MetricDescriptor[]> = computed(
        () => overviewData.value?.metrics ?? [],
    );
    const primaryMetric: ComputedRef<MetricDescriptor | null> = computed(() => {
        if (overviewData.value?.overview?.primaryMetric) {
            return overviewData.value.overview.primaryMetric;
        }
        const key = currentPlatformInfo.value?.primaryHeatMetric ?? null;
        if (key !== null) {
            return metrics.value.find((m) => m.key === key) ?? null;
        }
        return metrics.value.find((m) => m.primary) ?? null;
    });

    const visibleMetricKeys: ComputedRef<readonly string[]> = computed(() => {
        const plat = selectedPlatform.value;
        const custom = visibleMetricsMap.value[plat];
        const availableSet = new Set(metrics.value.map((m) => m.key));
        if (custom !== undefined) {
            const valid = custom.filter((k) => availableSet.has(k));
            if (valid.length > 0 || metrics.value.length === 0) return valid;
        }
        return selectDefaultVisibleMetricKeys(metrics.value, primaryMetric.value?.key ?? null);
    });

    const visibleMetricDescriptors: ComputedRef<readonly MetricDescriptor[]> = computed(() => {
        const byKey = new Map(metrics.value.map((m) => [m.key, m]));
        return visibleMetricKeys.value
            .map((k) => byKey.get(k))
            .filter((m): m is MetricDescriptor => m !== undefined);
    });

    const hiddenMetricCount = computed(() => Math.max(0, metrics.value.length - visibleMetricDescriptors.value.length));

    const isColdStart = computed(() => {
        const ov = overviewData.value;
        if (ov === null) return false;
        const anyPlatformHasSlices = ov.platforms.some((p) => p.snapshotDayCount > 0 || p.storedWorkCount > 0);
        return !ov.databaseInitialized && !anyPlatformHasSlices && ov.availableDates.length === 0;
    });

    const isCurrentSourceInactiveEmpty = computed(() => {
        const ov = overviewData.value;
        const plat = currentPlatformInfo.value;
        if (ov === null || plat === null) return false;
        return !plat.active && ov.availableDates.length === 0 && !filter.watchlistOnly;
    });

    const hasActiveTableFilters = computed(() => (
        filter.watchlistOnly
        || filter.wordSegment !== "all"
        || filter.serialStatus !== ""
        || filter.mainCategory !== ""
        || filter.tagsAll.length > 0
        || filter.tagsExclude.length > 0
        || filter.onlyWithSampledChapters
        || filter.onlyNewEntries
        || filter.onlyComparable
        || filter.keyword.trim() !== ""
    ));

    const availableDates = computed(() => overviewData.value?.availableDates ?? []);
    const currentSnapshotDate = computed(() => overviewData.value?.sliceContext.snapshotDate ?? null);
    const canStepPrevDate = computed(() => {
        const cur = currentSnapshotDate.value;
        const dates = availableDates.value;
        if (cur === null || dates.length <= 1) return false;
        // availableDates 按降序排列（最新在 index 0，更早日期在 index + 1）
        const idx = dates.indexOf(cur);
        return idx >= 0 && idx < dates.length - 1;
    });
    const canStepNextDate = computed(() => {
        const cur = currentSnapshotDate.value;
        const dates = availableDates.value;
        if (cur === null || dates.length <= 1) return false;
        const idx = dates.indexOf(cur);
        return idx > 0;
    });

    function buildBoardWorksQuery(cursorOverride?: string | null): BoardWorksPageQuery {
        const ctx = overviewData.value?.sliceContext;
        const bounds = wordSegmentBounds(filter.wordSegment);
        return {
            platform: selectedPlatform.value,
            sliceIds: ctx ? [...ctx.sliceIds] : [],
            ...(filter.watchlistOnly ? {watchlistOnly: true} : {}),
            ...(filter.mainCategory !== "" ? {mainCategory: filter.mainCategory} : {}),
            ...(filter.tagsAll.length > 0 ? {tagsAll: [...filter.tagsAll]} : {}),
            ...(filter.tagsExclude.length > 0 ? {tagsExclude: [...filter.tagsExclude]} : {}),
            ...(bounds.minWords !== undefined ? {minWords: bounds.minWords} : {}),
            ...(bounds.maxWords !== undefined ? {maxWords: bounds.maxWords} : {}),
            ...(filter.serialStatus !== "" ? {serialStatus: filter.serialStatus} : {}),
            ...(filter.onlyWithSampledChapters ? {onlyWithSampledChapters: true} : {}),
            ...(filter.onlyNewEntries ? {onlyNewEntries: true} : {}),
            ...(filter.onlyComparable ? {onlyComparable: true} : {}),
            ...(filter.keyword.trim() !== "" ? {keyword: filter.keyword.trim()} : {}),
            visibleMetricKeys: [...visibleMetricKeys.value].slice(0, 8),
            sortField: filter.sortField,
            sortDir: filter.sortDir,
            compareDays: compareDays.value,
            pageSize: filter.pageSize,
            cursor: cursorOverride !== undefined ? cursorOverride : (cursorStack.value[pageIndex.value] ?? null),
        };
    }

    let overviewReqSeq = 0;
    let pageReqSeq = 0;
    let dossierReqSeq = 0;
    let paraReqSeq = 0;

    async function reloadWorksPage(resetPage: boolean = true): Promise<void> {
        const ov = overviewData.value;
        if (ov === null) return;
        if (ov.sliceContext.sliceIds.length === 0 && !filter.watchlistOnly) {
            worksPage.value = {
                totalMatched: 0,
                nextCursor: null,
                trendAvailable: false,
                rows: [],
            };
            return;
        }
        if (resetPage) {
            cursorStack.value = [null];
            pageIndex.value = 0;
        }
        const seq = ++pageReqSeq;
        pageLoading.value = true;
        const res = await remote.queryBoardWorksPage(buildBoardWorksQuery());
        if (seq !== pageReqSeq) return;
        pageLoading.value = false;

        if (!res.ok) {
            if (res.errorCode === "slice-expired") {
                sliceExpiredBanner.value = true;
                return;
            }
            if (res.errorCode === "cursor-invalid" && pageIndex.value > 0) {
                cursorStack.value = [null];
                pageIndex.value = 0;
                await reloadWorksPage(true);
                return;
            }
            fatalError.value = res.message;
            return;
        }

        sliceExpiredBanner.value = false;
        worksPage.value = res.value;

        // 若伴读岛已打开某书，复核此书是否仍在当前筛选集中（不静默替换成另一本书！）
        if (selectedWorkUid.value !== null && dossierData.value !== null) {
            const matchedInPage = res.value.rows.some((r) => r.workUid === selectedWorkUid.value);
            const expectedInSlice = !hasActiveTableFilters.value
                ? dossierData.value.inCurrentSliceSelection
                : matchedInPage;
            if (dossierData.value.inCurrentSliceSelection !== expectedInSlice) {
                dossierData.value = {
                    ...dossierData.value,
                    inCurrentSliceSelection: expectedInSlice,
                };
            }
        } else if (selectedWorkUid.value === null && res.value.rows.length > 0 && !dossierCollapsed.value) {
            // 桌面首次载入有作品时，默认定位首行作品以供同屏伴读（零网络请求、仅本地只读查询）
            void selectWork(res.value.rows[0]!.workUid, {openDrawerOnMedium: false, switchNarrowPage: false});
        }
    }

    async function loadOverview(options?: {readonly preserveSelectedWork?: boolean}): Promise<void> {
        const seq = ++overviewReqSeq;
        initialLoading.value = overviewData.value === null;
        fatalError.value = null;

        const res = await remote.queryDashboardOverview({
            platform: selectedPlatform.value,
            genderChannel: genderChannel.value,
            boardScope: boardScope.value,
            ...(requestedSnapshotDate.value !== undefined ? {snapshotDate: requestedSnapshotDate.value} : {}),
            compareDays: compareDays.value,
        });
        if (seq !== overviewReqSeq) return;
        initialLoading.value = false;

        if (!res.ok) {
            if (res.errorCode === "slice-expired") {
                sliceExpiredBanner.value = true;
                return;
            }
            fatalError.value = res.message;
            return;
        }

        hasNewerSlicesBanner.value = false;
        sliceExpiredBanner.value = false;
        overviewData.value = res.value;

        if (!options?.preserveSelectedWork) {
            selectedWorkUid.value = null;
            compareBenchmarkWorkUid.value = null;
            dossierData.value = null;
            paraContext.value = null;
            samplingPreview.value = null;
        }

        await reloadWorksPage(true);

        if (options?.preserveSelectedWork && selectedWorkUid.value !== null) {
            await selectWork(selectedWorkUid.value, {openDrawerOnMedium: false, switchNarrowPage: false});
        }
    }

    async function bootstrap(initialPlatform?: string): Promise<void> {
        if (initialPlatform && initialPlatform.trim() !== "") {
            selectedPlatform.value = initialPlatform.trim();
        }
        await loadOverview();
    }

    const unsubscribeEvents = remote.subscribeSlicesUpdated?.((payload) => {
        // 首开冷启动尚无任何锁定切片时可直接展示首次采集结果；已有锁定切片时严格冻结视图仅展示非打扰提示条
        const lockedIds = overviewData.value?.sliceContext.sliceIds ?? [];
        if (lockedIds.length === 0) {
            void loadOverview();
            return;
        }
        if (payload.platforms.length === 0 || payload.platforms.includes(selectedPlatform.value)) {
            hasNewerSlicesBanner.value = true;
        }
    }) ?? null;

    function dispose(): void {
        unsubscribeEvents?.();
    }

    async function switchPlatform(platform: PlatformId): Promise<void> {
        if (selectedPlatform.value === platform && overviewData.value !== null) return;
        selectedPlatform.value = platform;
        boardScope.value = "__merged__";
        genderChannel.value = "mixed";
        requestedSnapshotDate.value = undefined;
        filter.mainCategory = "";
        filter.tagsAll = [];
        filter.tagsExclude = [];
        filter.onlyNewEntries = false;
        filter.onlyComparable = false;
        filter.sortField = "rankPos";
        filter.sortDir = "asc";
        compareSelection.value = [];
        compareCrossPlatformWarning.value = false;
        narrowPage.value = "list";
        await loadOverview();
    }

    async function setGenderChannel(next: GenderChannel): Promise<void> {
        if (genderChannel.value === next) return;
        genderChannel.value = next;
        boardScope.value = "__merged__";
        await loadOverview({preserveSelectedWork: true});
    }

    async function setBoardScope(next: string): Promise<void> {
        if (boardScope.value === next) return;
        boardScope.value = next;
        await loadOverview({preserveSelectedWork: true});
    }

    async function setCompareDays(days: 1 | 7 | 30): Promise<void> {
        if (compareDays.value === days) return;
        compareDays.value = days;
        await loadOverview({preserveSelectedWork: true});
    }

    async function pickSnapshotDate(date: string | undefined): Promise<void> {
        requestedSnapshotDate.value = date;
        await loadOverview({preserveSelectedWork: true});
    }

    async function stepSnapshotDate(delta: -1 | 1): Promise<void> {
        const cur = currentSnapshotDate.value;
        const dates = availableDates.value;
        if (cur === null || dates.length <= 1) return;
        const idx = dates.indexOf(cur);
        if (idx < 0) return;
        // dates 为降序（0 最新，length-1 最早）：delta = -1 往过去回拨（idx + 1），delta = +1 往更新日期前进（idx - 1）
        const targetIdx = delta < 0 ? idx + 1 : idx - 1;
        if (targetIdx < 0 || targetIdx >= dates.length) return;
        await pickSnapshotDate(dates[targetIdx]);
    }

    async function switchToLatestSlices(): Promise<void> {
        requestedSnapshotDate.value = undefined;
        hasNewerSlicesBanner.value = false;
        sliceExpiredBanner.value = false;
        await loadOverview({preserveSelectedWork: true});
    }

    // 复合筛选与列显示动作
    async function updateFilter(patch: Partial<RadarTableFilterState>): Promise<void> {
        Object.assign(filter, patch);
        await reloadWorksPage(true);
    }

    async function toggleCategoryFilter(genre: string): Promise<void> {
        filter.mainCategory = filter.mainCategory === genre ? "" : genre;
        await reloadWorksPage(true);
    }

    async function applyTagComboFilter(tags: readonly [string, string]): Promise<void> {
        const same = filter.tagsAll.length === 2 && filter.tagsAll[0] === tags[0] && filter.tagsAll[1] === tags[1];
        filter.tagsAll = same ? [] : [tags[0], tags[1]];
        await reloadWorksPage(true);
    }

    async function toggleHeadlineFilter(kind: "all" | "comparable" | "newEntries"): Promise<void> {
        if (kind === "all") {
            filter.onlyComparable = false;
            filter.onlyNewEntries = false;
        } else if (kind === "comparable") {
            filter.onlyComparable = !filter.onlyComparable;
            if (filter.onlyComparable) filter.onlyNewEntries = false;
        } else {
            filter.onlyNewEntries = !filter.onlyNewEntries;
            if (filter.onlyNewEntries) filter.onlyComparable = false;
        }
        await reloadWorksPage(true);
    }

    async function clearAllFilters(): Promise<void> {
        filter.watchlistOnly = false;
        filter.wordSegment = "all";
        filter.serialStatus = "";
        filter.mainCategory = "";
        filter.tagsAll = [];
        filter.tagsExclude = [];
        filter.onlyWithSampledChapters = false;
        filter.onlyNewEntries = false;
        filter.onlyComparable = false;
        filter.keyword = "";
        await reloadWorksPage(true);
    }

    async function toggleSort(field: string): Promise<void> {
        if (filter.sortField === field) {
            filter.sortDir = filter.sortDir === "asc" ? "desc" : "asc";
        } else {
            filter.sortField = field;
            const descByDefault = field !== "rankPos";
            filter.sortDir = descByDefault ? "desc" : "asc";
        }
        await reloadWorksPage(true);
    }

    async function toggleVisibleMetricColumn(metricKey: string): Promise<void> {
        const current = [...visibleMetricKeys.value];
        const next = current.includes(metricKey)
            ? current.filter((k) => k !== metricKey)
            : [...current, metricKey].slice(0, 8);
        visibleMetricsMap.value = {
            ...visibleMetricsMap.value,
            [selectedPlatform.value]: next,
        };
        persistPrefs();
        await reloadWorksPage(false);
    }

    async function nextPage(): Promise<void> {
        const nextCur = worksPage.value?.nextCursor ?? null;
        if (nextCur === null) return;
        const nextIdx = pageIndex.value + 1;
        const stack = [...cursorStack.value.slice(0, nextIdx), nextCur];
        cursorStack.value = stack;
        pageIndex.value = nextIdx;
        await reloadWorksPage(false);
    }

    async function prevPage(): Promise<void> {
        if (pageIndex.value <= 0) return;
        pageIndex.value -= 1;
        await reloadWorksPage(false);
    }

    // 盯盘池星标与已保存筛选
    async function toggleWorkStar(workUid: string, nextStarred: boolean, watchNote?: string | null): Promise<void> {
        const baselineSliceId = overviewData.value?.sliceContext.sliceIds[0] ?? null;
        const res = await remote.setWorkStarred({
            workUid,
            starred: nextStarred,
            ...(watchNote !== undefined ? {watchNote} : {}),
            baselineSliceId,
        });
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        // 原地更新当前页行、overview watchlistCount 与当前打开的伴读岛，避免列表抖动
        if (worksPage.value !== null) {
            worksPage.value = {
                ...worksPage.value,
                rows: worksPage.value.rows.map((r) => (
                    r.workUid === workUid
                        ? {...r, isStarred: nextStarred, ...(watchNote !== undefined ? {watchNote} : {})}
                        : r
                )),
            };
        }
        if (overviewData.value !== null) {
            const prevStar = dossierData.value?.work.workUid === workUid
                ? Boolean(dossierData.value.work.isStarred)
                : !nextStarred;
            const delta = nextStarred === prevStar ? 0 : (nextStarred ? 1 : -1);
            overviewData.value = {
                ...overviewData.value,
                watchlistCount: Math.max(0, overviewData.value.watchlistCount + delta),
            };
        }
        if (dossierData.value?.work.workUid === workUid) {
            dossierData.value = {
                ...dossierData.value,
                work: {
                    ...dossierData.value.work,
                    isStarred: nextStarred,
                    ...(watchNote !== undefined ? {watchNote} : {}),
                },
            };
        }
        if (filter.watchlistOnly && !nextStarred) {
            await reloadWorksPage(false);
        }
    }

    async function saveCurrentFilterPreset(name: string): Promise<boolean> {
        const trimmed = name.trim();
        if (trimmed === "") return false;
        const res = await remote.saveFilter({
            name: trimmed,
            platform: selectedPlatform.value,
            genderChannel: genderChannel.value,
            boardScope: boardScope.value,
            filterRuleVersion: 1,
            criteriaJson: {
                watchlistOnly: filter.watchlistOnly,
                wordSegment: filter.wordSegment,
                serialStatus: filter.serialStatus,
                mainCategory: filter.mainCategory,
                tagsAll: [...filter.tagsAll],
                tagsExclude: [...filter.tagsExclude],
                onlyWithSampledChapters: filter.onlyWithSampledChapters,
                onlyNewEntries: filter.onlyNewEntries,
                onlyComparable: filter.onlyComparable,
                keyword: filter.keyword,
                sortField: filter.sortField,
                sortDir: filter.sortDir,
            },
            lastSeenSliceId: overviewData.value?.sliceContext.sliceIds[0] ?? null,
        });
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return false;
        }
        if (overviewData.value !== null) {
            const others = overviewData.value.savedFilters.filter((f) => f.filterId !== res.value.filterId);
            overviewData.value = {
                ...overviewData.value,
                savedFilters: [res.value, ...others],
            };
        }
        return true;
    }

    async function applySavedFilter(preset: SavedFilter): Promise<void> {
        const platChanged = selectedPlatform.value !== preset.platform
            || genderChannel.value !== preset.genderChannel
            || boardScope.value !== preset.boardScope;

        selectedPlatform.value = preset.platform;
        genderChannel.value = preset.genderChannel;
        boardScope.value = preset.boardScope;

        const c = preset.criteriaJson;
        filter.watchlistOnly = Boolean(c.watchlistOnly);
        filter.wordSegment = (c.wordSegment === "seedling" || c.wordSegment === "growing" || c.wordSegment === "long") ? c.wordSegment : "all";
        filter.serialStatus = (c.serialStatus === "ongoing" || c.serialStatus === "completed" || c.serialStatus === "hiatus") ? c.serialStatus : "";
        filter.mainCategory = typeof c.mainCategory === "string" ? c.mainCategory : "";
        filter.tagsAll = Array.isArray(c.tagsAll) ? c.tagsAll.filter((x): x is string => typeof x === "string") : [];
        filter.tagsExclude = Array.isArray(c.tagsExclude) ? c.tagsExclude.filter((x): x is string => typeof x === "string") : [];
        filter.onlyWithSampledChapters = Boolean(c.onlyWithSampledChapters);
        filter.onlyNewEntries = Boolean(c.onlyNewEntries);
        filter.onlyComparable = Boolean(c.onlyComparable);
        filter.keyword = typeof c.keyword === "string" ? c.keyword : "";
        if (typeof c.sortField === "string") filter.sortField = c.sortField;
        if (c.sortDir === "asc" || c.sortDir === "desc") filter.sortDir = c.sortDir;

        if (platChanged) {
            await loadOverview({preserveSelectedWork: true});
        } else {
            await reloadWorksPage(true);
        }
    }

    async function removeSavedFilter(filterId: string): Promise<void> {
        const res = await remote.deleteSavedFilter(filterId);
        if (res.ok && overviewData.value !== null) {
            overviewData.value = {
                ...overviewData.value,
                savedFilters: overviewData.value.savedFilters.filter((f) => f.filterId !== filterId),
            };
        }
    }

    // 单书伴读岛与两阶段按需加载
    async function loadParagraphContext(workUid: string, chapterId: string, paraIndex?: number): Promise<void> {
        const seq = ++paraReqSeq;
        paraLoading.value = true;
        const res = await remote.queryChapterParagraphContext({
            workUid,
            chapterId,
            ...(paraIndex !== undefined ? {paraIndex} : {}),
        });
        if (seq !== paraReqSeq) return;
        paraLoading.value = false;
        if (res.ok) {
            paraContext.value = res.value;
        }
    }

    async function selectWork(
        workUid: string,
        options?: {
            readonly openDrawerOnMedium?: boolean;
            readonly switchNarrowPage?: boolean;
            readonly selectedChapterId?: string | null;
        },
    ): Promise<void> {
        selectedWorkUid.value = workUid;
        lastFocusedWorkUid.value = workUid;
        samplingPreview.value = null;
        samplingCustomRangeOpen.value = false;
        if (options?.openDrawerOnMedium !== false) {
            drawerDossierOpen.value = true;
        }
        if (options?.switchNarrowPage !== false) {
            narrowPage.value = "dossier";
        }
        if (dossierCollapsed.value && options?.openDrawerOnMedium !== false) {
            dossierCollapsed.value = false;
            persistPrefs();
        }

        const seq = ++dossierReqSeq;
        dossierLoading.value = true;
        const sliceIds = overviewData.value?.sliceContext.sliceIds ?? [];
        const res = await remote.queryWorkDossier({
            workUid,
            sliceIds,
            compareWorkUid: compareBenchmarkWorkUid.value,
            selectedChapterId: options?.selectedChapterId ?? null,
        });
        if (seq !== dossierReqSeq) return;
        dossierLoading.value = false;
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        dossierData.value = res.value;

        // 晋江等按章盖楼章评平台默认聚焦可读正文或章评，不留伪零脉冲困扰
        if (res.value.selectedChapterId !== null) {
            const selectedToc = res.value.toc.find((c) => c.chapterId === res.value.selectedChapterId);
            if (selectedToc?.visibility.body.status === "complete" || selectedToc?.visibility.body.status === "partial") {
                await loadParagraphContext(
                    workUid,
                    res.value.selectedChapterId,
                    res.value.defaultSelectedParaIndex ?? 0,
                );
            } else {
                paraContext.value = null;
            }
        } else {
            paraContext.value = null;
        }
    }

    async function selectDossierChapter(chapterId: string): Promise<void> {
        if (selectedWorkUid.value === null) return;
        await selectWork(selectedWorkUid.value, {
            openDrawerOnMedium: false,
            switchNarrowPage: false,
            selectedChapterId: chapterId,
        });
    }

    async function selectParagraph(paraIndex: number): Promise<void> {
        const dos = dossierData.value;
        if (dos === null || dos.selectedChapterId === null) return;
        await loadParagraphContext(dos.work.workUid, dos.selectedChapterId, paraIndex);
    }

    async function stepParagraph(delta: -1 | 1): Promise<void> {
        const dos = dossierData.value;
        if (dos === null || dos.paragraphPulses.length === 0) return;
        const cur = paraContext.value?.selectedParaIndex ?? dos.defaultSelectedParaIndex ?? 0;
        const idx = dos.paragraphPulses.findIndex((p) => p.paraIndex === cur);
        const nextIdx = Math.min(dos.paragraphPulses.length - 1, Math.max(0, (idx < 0 ? 0 : idx) + delta));
        const target = dos.paragraphPulses[nextIdx];
        if (target !== undefined && target.paraIndex !== cur) {
            await selectParagraph(target.paraIndex);
        }
    }

    async function setCompareBenchmarkWork(benchmarkUid: string | null): Promise<void> {
        if (benchmarkUid !== null && dossierData.value !== null) {
            const candidate = worksPage.value?.rows.find((r) => r.workUid === benchmarkUid);
            if (candidate && candidate.platform !== dossierData.value.work.platform) {
                compareCrossPlatformWarning.value = true;
                return;
            }
        }
        compareBenchmarkWorkUid.value = benchmarkUid === selectedWorkUid.value ? null : benchmarkUid;
        if (selectedWorkUid.value !== null) {
            await selectWork(selectedWorkUid.value, {
                openDrawerOnMedium: false,
                switchNarrowPage: false,
                selectedChapterId: dossierData.value?.selectedChapterId ?? null,
            });
        }
    }

    function setDossierCollapsed(collapsed: boolean): void {
        dossierCollapsed.value = collapsed;
        persistPrefs();
    }

    function setDossierWidthPx(widthPx: number): void {
        if (Number.isFinite(widthPx) && widthPx >= 320) {
            dossierWidthPx.value = Math.round(widthPx);
            persistPrefs();
        }
    }

    // 单书原位开篇采样预演与执行
    async function requestSamplingPreview(requestedNarrativeCount: number = 3): Promise<void> {
        if (selectedWorkUid.value === null) return;
        samplingPreviewLoading.value = true;
        const res = await remote.previewChapterSampling({
            workUid: selectedWorkUid.value,
            requestedNarrativeCount,
            allowFetchToc: true,
        });
        samplingPreviewLoading.value = false;
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        samplingPreview.value = res.value;
    }

    async function executeChapterSampling(options?: {readonly allowCdp?: boolean; readonly startChapter?: number; readonly endChapter?: number}): Promise<void> {
        const uid = selectedWorkUid.value;
        if (uid === null || samplingInProgress.value) return;
        samplingInProgress.value = true;
        samplingCancelled.value = false;

        const plannedIds = options?.startChapter === undefined && samplingPreview.value !== null
            ? samplingPreview.value.plannedChapters
                .filter((c) => !c.isLocked && !c.isAuthorNoteOnlyHint)
                .map((c) => c.chapterId)
            : undefined;

        const res = await remote.collectChapters({
            workUid: uid,
            ...(plannedIds && plannedIds.length > 0 ? {chapterIds: plannedIds} : {}),
            ...(options?.startChapter !== undefined ? {startChapter: options.startChapter} : {}),
            ...(options?.endChapter !== undefined ? {endChapter: options.endChapter} : {}),
            includeVip: Boolean(options?.allowCdp),
            includeComments: true,
            includeBookReviews: true,
            allowCdp: Boolean(options?.allowCdp),
        });
        samplingInProgress.value = false;
        if (samplingCancelled.value) return;
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        samplingPreview.value = null;
        samplingCustomRangeOpen.value = false;
        await selectWork(uid, {openDrawerOnMedium: false, switchNarrowPage: false});
        await reloadWorksPage(false);
    }

    function cancelChapterSampling(): void {
        samplingCancelled.value = true;
        samplingInProgress.value = false;
    }

    // 2–4 本黄金三章并排对照与作者手记
    function toggleCompareWork(row: BoardWorkRowView): void {
        compareCrossPlatformWarning.value = false;
        const existingIdx = compareSelection.value.findIndex((item) => item.workUid === row.workUid);
        if (existingIdx >= 0) {
            compareSelection.value = compareSelection.value.filter((item) => item.workUid !== row.workUid);
            return;
        }
        if (compareSelection.value.length > 0 && compareSelection.value[0]!.platform !== row.platform) {
            compareCrossPlatformWarning.value = true;
            return;
        }
        if (compareSelection.value.length >= 4) {
            compareSelection.value = [...compareSelection.value.slice(1), row];
        } else {
            compareSelection.value = [...compareSelection.value, row];
        }
    }

    function clearCompareSelection(): void {
        compareSelection.value = [];
        compareCrossPlatformWarning.value = false;
    }

    async function openTriptychDialog(workUidsOverride?: readonly string[]): Promise<void> {
        const uids = workUidsOverride ?? compareSelection.value.map((r) => r.workUid);
        if (uids.length < 2 || uids.length > 4) return;
        activeDialog.value = "triptych";
        triptychLoading.value = true;
        const res = await remote.queryOpeningTriptych({workUids: uids});
        triptychLoading.value = false;
        if (!res.ok) {
            if (res.errorCode === "compare-incomparable") {
                compareCrossPlatformWarning.value = true;
            }
            host.notify?.(res.message, "error");
            activeDialog.value = null;
            return;
        }
        triptychData.value = res.value;
    }

    async function saveTriptychStudyNote(workUid: string | null, tag: StudyNoteTag, bodyText: string): Promise<boolean> {
        if (triptychData.value === null || bodyText.trim() === "") return false;
        const res = await remote.saveStudyNote({
            studyKey: triptychData.value.studyKey,
            workUid,
            tag,
            bodyText: bodyText.trim(),
            lockedSliceIds: [...(overviewData.value?.sliceContext.sliceIds ?? [])],
        });
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return false;
        }
        // 重新拉取案卷以同步最新手记
        const refreshed = await remote.queryOpeningTriptych({
            workUids: triptychData.value.columns.map((c) => c.work.workUid),
        });
        if (refreshed.ok) {
            triptychData.value = refreshed.value;
        }
        return true;
    }

    // 通道诊断浮层与采集/单点重试/Mode C 两步导入
    async function openChannelPopover(): Promise<void> {
        channelPopoverOpen.value = true;
        const res = await remote.status({
            platform: selectedPlatform.value,
            includeDescriptors: true,
        });
        if (res.ok) {
            channelStatusReport.value = res.value;
        }
    }

    const recoverableFailedItems: ComputedRef<readonly RadarRunItemRecord[]> = computed(() => {
        const latest = channelStatusReport.value?.latestRun;
        if (!latest) return [];
        return latest.items.filter((item) => (
            (item.status === "failed" || item.status === "partial" || item.status === "skipped")
            && item.reasonCode !== "app-only-skipped"
            && item.reasonCode !== "platform-chapter-centric"
        ));
    });

    async function collectCurrentPlatform(): Promise<void> {
        if (collectingBoards.value) return;
        collectingBoards.value = true;
        const targetBoardIds = boardScope.value !== "__merged__" ? [boardScope.value] : undefined;
        const res = await remote.collect({
            platforms: [selectedPlatform.value],
            ...(targetBoardIds !== undefined ? {boardIds: targetBoardIds} : {}),
        });
        collectingBoards.value = false;
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        const statusRes = await remote.status({platform: selectedPlatform.value, includeDescriptors: true});
        if (statusRes.ok) channelStatusReport.value = statusRes.value;
        requestedSnapshotDate.value = undefined;
        await loadOverview({preserveSelectedWork: true});
    }

    async function quickScanAllPlatforms(): Promise<void> {
        if (collectingBoards.value) return;
        collectingBoards.value = true;
        const res = await remote.collect({});
        collectingBoards.value = false;
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        const statusRes = await remote.status({platform: selectedPlatform.value, includeDescriptors: true});
        if (statusRes.ok) channelStatusReport.value = statusRes.value;
        requestedSnapshotDate.value = undefined;
        await loadOverview({preserveSelectedWork: true});
    }

    async function retryRecoverableRunItems(): Promise<void> {
        const runId = channelStatusReport.value?.latestRun?.runId;
        if (!runId || collectingBoards.value) return;
        collectingBoards.value = true;
        const res = await remote.retryFailedRunItems({runId, allowCdp: true});
        collectingBoards.value = false;
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        const statusRes = await remote.status({platform: selectedPlatform.value, includeDescriptors: true});
        if (statusRes.ok) channelStatusReport.value = statusRes.value;
        await loadOverview({preserveSelectedWork: true});
    }

    async function openDedicatedChromeLogin(): Promise<void> {
        const boardWithLogin = boards.value.find((b) => Boolean(b.authLoginUrl));
        const res = await remote.openDedicatedLoginWindow({
            platform: selectedPlatform.value,
            ...(boardWithLogin?.authLoginUrl ? {loginUrl: boardWithLogin.authLoginUrl} : {}),
        });
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        const statusRes = await remote.status({platform: selectedPlatform.value, includeDescriptors: true});
        if (statusRes.ok) channelStatusReport.value = statusRes.value;
    }

    async function confirmExternalBrowserTarget(): Promise<void> {
        const res = await remote.confirmExternalCdpTarget();
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        const statusRes = await remote.status({platform: selectedPlatform.value, includeDescriptors: true});
        if (statusRes.ok) channelStatusReport.value = statusRes.value;
        if (overviewData.value !== null) {
            overviewData.value = {
                ...overviewData.value,
                cdp: {
                    ...overviewData.value.cdp,
                    targetConfirmed: res.value.confirmed,
                    browserVersion: res.value.browserVersion ?? overviewData.value.cdp.browserVersion,
                },
            };
        }
    }

    function openManualImportDialog(): void {
        channelPopoverOpen.value = false;
        manualDraft.platform = selectedPlatform.value;
        const firstBoard = boards.value[0];
        manualDraft.boardId = boardScope.value !== "__merged__"
            ? boardScope.value
            : (firstBoard?.boardId ?? `${selectedPlatform.value}:hot`);
        manualDraft.genderChannel = genderChannel.value === "mixed" ? (firstBoard?.genderChannel ?? "male") : genderChannel.value;
        manualDraft.snapshotDate = currentSnapshotDate.value ?? new Date().toISOString().slice(0, 10);
        manualDraft.coverageKind = "full_board";
        manualDraft.rawContent = "";
        manualPreview.value = null;
        manualNovelRejected.value = false;
        manualError.value = null;
        activeDialog.value = "manual-import";
    }

    async function previewManualImport(): Promise<void> {
        if (manualDraft.rawContent.trim() === "" || manualDraft.boardId.trim() === "") return;
        manualPreviewLoading.value = true;
        manualNovelRejected.value = false;
        manualError.value = null;
        const res = await remote.previewManualSnapshot({
            rawContent: manualDraft.rawContent,
            platform: manualDraft.platform,
            boardId: manualDraft.boardId,
            genderChannel: manualDraft.genderChannel,
            ...(manualDraft.snapshotDate !== "" ? {snapshotDate: manualDraft.snapshotDate} : {}),
            coverageKind: manualDraft.coverageKind,
            primaryMetricKey: primaryMetric.value?.key ?? null,
        });
        manualPreviewLoading.value = false;
        if (!res.ok) {
            if (res.errorCode === "not-a-board-snapshot") {
                manualNovelRejected.value = true;
            } else {
                manualError.value = res.message;
            }
            manualPreview.value = null;
            return;
        }
        manualPreview.value = res.value;
    }

    async function commitManualImport(): Promise<void> {
        const preview = manualPreview.value;
        if (preview === null || preview.validCount === 0) return;
        manualCommitLoading.value = true;
        const res = await remote.commitManualSnapshot({
            rawContent: manualDraft.rawContent,
            platform: preview.platform,
            boardId: preview.boardId,
            genderChannel: preview.genderChannel,
            snapshotDate: preview.snapshotDate,
            timezone: preview.timezone,
            coverageKind: preview.coverageKind,
            primaryMetricKey: primaryMetric.value?.key ?? null,
            previewToken: preview.previewToken,
        });
        manualCommitLoading.value = false;
        if (!res.ok) {
            manualError.value = res.message;
            return;
        }
        activeDialog.value = null;
        selectedPlatform.value = preview.platform;
        requestedSnapshotDate.value = preview.snapshotDate;
        await loadOverview({preserveSelectedWork: true});
    }

    // StyleLab 摘要预演（先看摘要，按需展开样例）
    async function openStyleLabDialog(workUids?: readonly string[]): Promise<void> {
        stylelabScopeWorkUids.value = workUids ? [...workUids] : [];
        stylelabShowSample.value = false;
        stylelabLastManifest.value = null;
        activeDialog.value = "stylelab";
        stylelabLoading.value = true;
        const res = await remote.previewExportOrBrief({
            kind: "stylelab",
            platform: selectedPlatform.value,
            sliceIds: overviewData.value?.sliceContext.sliceIds ?? [],
            ...(workUids && workUids.length > 0 ? {workUids} : {}),
            includeSampleRows: false,
        });
        stylelabLoading.value = false;
        if (res.ok && res.value.stylelabPreview) {
            stylelabPreview.value = res.value.stylelabPreview;
        }
    }

    async function toggleStyleLabSampleRows(): Promise<void> {
        const nextShow = !stylelabShowSample.value;
        stylelabShowSample.value = nextShow;
        if (nextShow && stylelabPreview.value?.sampleFirstRows === undefined) {
            stylelabLoading.value = true;
            const res = await remote.previewExportOrBrief({
                kind: "stylelab",
                platform: selectedPlatform.value,
                sliceIds: overviewData.value?.sliceContext.sliceIds ?? [],
                ...(stylelabScopeWorkUids.value.length > 0 ? {workUids: stylelabScopeWorkUids.value} : {}),
                includeSampleRows: true,
            });
            stylelabLoading.value = false;
            if (res.ok && res.value.stylelabPreview) {
                stylelabPreview.value = res.value.stylelabPreview;
            }
        }
    }

    async function confirmStyleLabExport(): Promise<void> {
        if (stylelabExporting.value) return;
        stylelabExporting.value = true;
        const res = await remote.exportStyleLab({
            platforms: [selectedPlatform.value],
            ...(stylelabScopeWorkUids.value.length > 0 ? {workUids: stylelabScopeWorkUids.value} : {}),
            onlyWithChapters: true,
        });
        stylelabExporting.value = false;
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        stylelabLastManifest.value = res.value;
    }

    // Markdown 简报与公开数表（CSV / JSON）导出
    async function openExportDialog(
        kind: "markdown_brief" | "csv_table" | "json_table",
        workUids?: readonly string[],
    ): Promise<void> {
        exportKind.value = kind;
        exportWorkUids.value = workUids ? [...workUids] : [];
        activeDialog.value = "export";
        await refreshExportPreview();
    }

    async function refreshExportPreview(): Promise<void> {
        exportLoading.value = true;
        const res = await remote.previewExportOrBrief({
            kind: exportKind.value,
            platform: selectedPlatform.value,
            sliceIds: overviewData.value?.sliceContext.sliceIds ?? [],
            ...(exportWorkUids.value.length > 0 ? {workUids: exportWorkUids.value} : {}),
            boardQuery: buildBoardWorksQuery(null),
        });
        exportLoading.value = false;
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        exportPreview.value = res.value;
    }

    async function copyExportContent(): Promise<boolean> {
        const text = exportPreview.value?.contentText ?? "";
        if (text === "") return false;
        if (host.copyText) {
            return host.copyText(text);
        }
        return false;
    }

    function downloadExportContent(): void {
        const text = exportPreview.value?.contentText ?? "";
        if (text === "") return;
        const datePart = currentSnapshotDate.value ?? "latest";
        const ext = exportKind.value === "markdown_brief"
            ? "md"
            : exportKind.value === "csv_table"
                ? "csv"
                : "json";
        const mime = exportKind.value === "markdown_brief"
            ? "text/markdown;charset=utf-8"
            : exportKind.value === "csv_table"
                ? "text/csv;charset=utf-8"
                : "application/json;charset=utf-8";
        host.downloadTextFile?.(`radar-${selectedPlatform.value}-${datePart}.${ext}`, text, mime);
    }

    // 存储、定时直采与两阶段清理
    async function openStorageDialog(): Promise<void> {
        activeDialog.value = "storage";
        storageLoading.value = true;
        cleanupPreview.value = null;
        const defaultCutoff = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
        if (cleanupCutoffDate.value === "") cleanupCutoffDate.value = defaultCutoff;

        const [statusRes, storageRes] = await Promise.all([
            remote.status({includeStorage: true}),
            remote.getStorageStatus(),
        ]);
        storageLoading.value = false;
        if (statusRes.ok && statusRes.value.schedule) {
            scheduleDraft.enabled = statusRes.value.schedule.enabled;
            scheduleDraft.dailyHour = statusRes.value.schedule.dailyHour;
            scheduleDraft.dailyMinute = statusRes.value.schedule.dailyMinute;
        }
        if (storageRes.ok) {
            storageBreakdown.value = storageRes.value;
        }
    }

    async function saveDirectSchedule(): Promise<void> {
        const res = await remote.configureDirectSchedule({
            enabled: scheduleDraft.enabled,
            dailyHour: scheduleDraft.dailyHour,
            dailyMinute: scheduleDraft.dailyMinute,
        });
        if (!res.ok) {
            host.notify?.(res.message, "error");
        }
    }

    async function runCleanupPreview(): Promise<void> {
        if (!/^\d{4}-\d{2}-\d{2}$/u.test(cleanupCutoffDate.value)) return;
        cleanupPreviewLoading.value = true;
        const res = await remote.previewCleanup(cleanupCutoffDate.value);
        cleanupPreviewLoading.value = false;
        if (res.ok) {
            cleanupPreview.value = res.value;
        } else {
            host.notify?.(res.message, "error");
        }
    }

    async function confirmExecuteCleanup(): Promise<void> {
        if (cleanupPreview.value === null || cleanupExecuting.value) return;
        cleanupExecuting.value = true;
        const res = await remote.executeCleanup(cleanupPreview.value.cutoffDate);
        cleanupExecuting.value = false;
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        cleanupPreview.value = null;
        const storageRes = await remote.getStorageStatus();
        if (storageRes.ok) storageBreakdown.value = storageRes.value;
        await loadOverview({preserveSelectedWork: true});
    }

    // 零竞品污染「＋ 以此赛道立项开书」交接
    async function openGenesisDialog(source?: {
        readonly mainCategory?: string;
        readonly subCategory?: string;
        readonly tags?: readonly string[];
        readonly referenceWorks?: ReadonlyArray<{readonly workUid: string; readonly title: string}>;
    }): Promise<void> {
        const dosWork = dossierData.value?.work;
        const mainCat = source?.mainCategory ?? dosWork?.mainCategory ?? filter.mainCategory;
        const subCat = source?.subCategory ?? dosWork?.subCategory ?? "";
        const tags = source?.tags ? [...source.tags] : (dosWork ? [...dosWork.tags.slice(0, 5)] : [...filter.tagsAll]);
        const refWorks = source?.referenceWorks
            ?? (dosWork ? [{workUid: dosWork.workUid, title: dosWork.title}] : []);

        genesisDraft.sourcePlatform = selectedPlatform.value;
        genesisDraft.sourceCategory = mainCat || "综合";
        genesisDraft.sourceSubCategory = subCat;
        genesisDraft.sourceTags = tags;
        genesisDraft.referenceWorkUids = refWorks.map((w) => w.workUid).slice(0, 4);
        genesisDraft.forbiddenCompetitorTitles = refWorks.map((w) => w.title);
        // 严禁预填任何对标竞品书名或拷贝竞品简介！
        genesisDraft.newBookTitle = "";
        genesisDraft.authorDirectionNote = "";
        genesisDraft.checkedAiPrinciples = [];

        activeDialog.value = "genesis";
        await refreshGenesisHandoffPackage();
    }

    async function refreshGenesisHandoffPackage(): Promise<void> {
        genesisLoading.value = true;
        const res = await remote.prepareBookOpeningHandoff({
            platform: genesisDraft.sourcePlatform,
            mainCategory: genesisDraft.sourceCategory,
            ...(genesisDraft.sourceSubCategory !== "" ? {subCategory: genesisDraft.sourceSubCategory} : {}),
            ...(genesisDraft.sourceTags.length > 0 ? {tags: genesisDraft.sourceTags} : {}),
            genderChannel: genderChannel.value,
            sliceIds: [...(overviewData.value?.sliceContext.sliceIds ?? [])],
            ...(genesisDraft.authorDirectionNote.trim() !== "" ? {authorDirectionNote: genesisDraft.authorDirectionNote.trim()} : {}),
            ...(genesisDraft.referenceWorkUids.length > 0 ? {referenceWorkUids: genesisDraft.referenceWorkUids} : {}),
            ...(genesisDraft.checkedAiPrinciples.length > 0 ? {approvedAiPrinciples: genesisDraft.checkedAiPrinciples} : {}),
        });
        genesisLoading.value = false;
        if (!res.ok) {
            host.notify?.(res.message, "error");
            return;
        }
        genesisPackage.value = res.value;
        // 仅在 high 置信度时预选推荐主类；ambiguous / unmapped 留空交作者本人点选确认，绝不强填猜测值
        if (res.value.genesisMapping.confidence === "high" && res.value.genesisMapping.recommendedGenre !== null) {
            genesisDraft.selectedMainGenre = res.value.genesisMapping.recommendedGenre;
        } else {
            genesisDraft.selectedMainGenre = null;
        }
        genesisDraft.selectedCapsules = [...res.value.prefillDraft.subGenreCapsules];
    }

    async function submitGenesisCreateProject(): Promise<boolean> {
        const title = genesisDraft.newBookTitle.trim();
        if (title === "" || genesisSubmitting.value) return false;
        // 阻断意外填入与对标竞品完全同名的标题
        if (genesisDraft.forbiddenCompetitorTitles.some((t) => t.trim() !== "" && t.trim() === title)) {
            host.notify?.("新书书名不得直接复用对标竞品原名", "warning");
            return false;
        }
        genesisSubmitting.value = true;
        await refreshGenesisHandoffPackage();
        const pkg = genesisPackage.value;
        if (pkg === null || !host.createProjectWithGenesisNotes) {
            genesisSubmitting.value = false;
            if (pkg !== null && host.copyText) {
                await host.copyText(genesisDraft.authorDirectionNote || genesisDraft.sourceCategory);
            }
            return false;
        }
        const created = await host.createProjectWithGenesisNotes({
            title,
            description: genesisDraft.authorDirectionNote.trim(),
            mainGenre: genesisDraft.selectedMainGenre,
            privateNotes: pkg.notesSplit.privateNotes,
            aiNotes: pkg.notesSplit.aiNotes,
            forbiddenCompetitorTitles: genesisDraft.forbiddenCompetitorTitles,
        });
        genesisSubmitting.value = false;
        if (!created.ok) {
            host.notify?.(created.message, "error");
            return false;
        }
        activeDialog.value = null;
        return true;
    }

    async function submitGenesisSyncOpeningDraft(): Promise<boolean> {
        if (genesisSubmitting.value) return false;
        genesisSubmitting.value = true;
        if (!host.syncOpeningDraft) {
            genesisSubmitting.value = false;
            if (host.copyText) {
                await host.copyText(genesisDraft.authorDirectionNote.trim());
            }
            return false;
        }
        const res = await host.syncOpeningDraft({
            recommendedGenre: genesisDraft.selectedMainGenre,
            subGenreCapsules: genesisDraft.selectedCapsules,
            seedNote: genesisDraft.authorDirectionNote.trim(),
        });
        genesisSubmitting.value = false;
        if (!res.ok) {
            if (res.unavailable && host.copyText) {
                await host.copyText(genesisDraft.authorDirectionNote.trim());
            }
            host.notify?.(res.message, "warning");
            return false;
        }
        statusMessage.value = "genesis-draft-saved";
        activeDialog.value = null;
        return true;
    }

    // 带结构化引用预览卡「交由 Agent 深析此书/赛道」
    function openAgentDeepDiveDialog(targetWork?: {readonly workUid: string; readonly title: string; readonly mainCategory: string}): void {
        const ctx = overviewData.value?.sliceContext;
        const sliceIds = ctx ? [...ctx.sliceIds] : [];
        const work = targetWork ?? (dossierData.value ? {
            workUid: dossierData.value.work.workUid,
            title: dossierData.value.work.title,
            mainCategory: dossierData.value.work.mainCategory,
        } : null);

        const lines: string[] = [
            "/radar",
            `platform: ${selectedPlatform.value}`,
            `snapshotDate: ${ctx?.snapshotDate ?? "latest"}`,
            `sliceIds: [${sliceIds.join(", ")}]`,
        ];
        if (work !== null) {
            lines.push(`workUid: ${work.workUid}`);
            lines.push(`focusCategory: ${work.mainCategory}`);
            lines.push(`请基于上述锁定切片（sliceIds）调用只读扫榜工具，核查《${work.title}》所在赛道的头部水位、持续在榜时序与公开章节互动特征（附工具证据引用，不含未授权受限正文）。`);
        } else {
            if (filter.mainCategory !== "") lines.push(`focusCategory: ${filter.mainCategory}`);
            lines.push("请基于上述锁定切片（sliceIds）调用只读扫榜工具，分析当前赛道的箱线水位、双轨新锐指标与二元标签组合溢价（附正反例作品证据引用）。");
        }

        agentPreviewMeta.value = {
            platform: selectedPlatform.value,
            sliceIds,
            workUid: work?.workUid ?? null,
            workTitle: work?.title ?? null,
        };
        agentPreviewPrompt.value = lines.join("\n");
        activeDialog.value = "agent-preview";
    }

    async function confirmSendToAgent(): Promise<boolean> {
        if (agentSending.value || agentPreviewPrompt.value.trim() === "") return false;
        agentSending.value = true;
        if (!host.sendToAgentSession) {
            agentSending.value = false;
            if (host.copyText) await host.copyText(agentPreviewPrompt.value);
            activeDialog.value = null;
            return true;
        }
        const res = await host.sendToAgentSession(agentPreviewPrompt.value);
        agentSending.value = false;
        if (!res.ok) {
            host.notify?.(res.message, "warning");
            return false;
        }
        activeDialog.value = null;
        return true;
    }

    return markRaw({
        locale,
        selectedPlatform,
        genderChannel,
        boardScope,
        compareDays,
        requestedSnapshotDate,
        initialLoading,
        pageLoading,
        fatalError,
        statusMessage,
        overviewData,
        worksPage,
        hasNewerSlicesBanner,
        sliceExpiredBanner,
        channelPopoverOpen,
        channelStatusReport,
        recoverableFailedItems,
        collectingBoards,
        filter,
        pageIndex,
        platforms,
        activePlatforms,
        inactivePlatformsWithHistory,
        currentPlatformInfo,
        boards,
        metrics,
        primaryMetric,
        visibleMetricKeys,
        visibleMetricDescriptors,
        hiddenMetricCount,
        isColdStart,
        isCurrentSourceInactiveEmpty,
        hasActiveTableFilters,
        availableDates,
        currentSnapshotDate,
        canStepPrevDate,
        canStepNextDate,
        macroRightTab,
        dossierWidthPx,
        dossierCollapsed,
        drawerDossierOpen,
        narrowPage,
        lastFocusedWorkUid,
        selectedWorkUid,
        compareBenchmarkWorkUid,
        dossierLoading,
        dossierData,
        paraLoading,
        paraContext,
        dossierActiveTab,
        samplingPreviewLoading,
        samplingPreview,
        samplingInProgress,
        samplingCustomRangeOpen,
        samplingCustomStart,
        samplingCustomEnd,
        compareSelection,
        compareCrossPlatformWarning,
        triptychLoading,
        triptychData,
        activeDialog,
        manualDraft,
        manualPreviewLoading,
        manualCommitLoading,
        manualNovelRejected,
        manualError,
        manualPreview,
        stylelabScopeWorkUids,
        stylelabLoading,
        stylelabExporting,
        stylelabShowSample,
        stylelabPreview,
        stylelabLastManifest,
        exportKind,
        exportLoading,
        exportPreview,
        storageLoading,
        storageBreakdown,
        scheduleDraft,
        cleanupCutoffDate,
        cleanupPreviewLoading,
        cleanupExecuting,
        cleanupPreview,
        genesisLoading,
        genesisSubmitting,
        genesisPackage,
        genesisDraft,
        agentPreviewPrompt,
        agentPreviewMeta,
        agentSending,
        host,
        bootstrap,
        dispose,
        loadOverview,
        reloadWorksPage,
        switchPlatform,
        setGenderChannel,
        setBoardScope,
        setCompareDays,
        pickSnapshotDate,
        stepSnapshotDate,
        switchToLatestSlices,
        updateFilter,
        toggleCategoryFilter,
        applyTagComboFilter,
        toggleHeadlineFilter,
        clearAllFilters,
        toggleSort,
        toggleVisibleMetricColumn,
        nextPage,
        prevPage,
        toggleWorkStar,
        saveCurrentFilterPreset,
        applySavedFilter,
        removeSavedFilter,
        selectWork,
        selectDossierChapter,
        selectParagraph,
        stepParagraph,
        setCompareBenchmarkWork,
        setDossierCollapsed,
        setDossierWidthPx,
        requestSamplingPreview,
        executeChapterSampling,
        cancelChapterSampling,
        toggleCompareWork,
        clearCompareSelection,
        openTriptychDialog,
        saveTriptychStudyNote,
        openChannelPopover,
        collectCurrentPlatform,
        quickScanAllPlatforms,
        retryRecoverableRunItems,
        openDedicatedChromeLogin,
        confirmExternalBrowserTarget,
        openManualImportDialog,
        previewManualImport,
        commitManualImport,
        openStyleLabDialog,
        toggleStyleLabSampleRows,
        confirmStyleLabExport,
        openExportDialog,
        refreshExportPreview,
        copyExportContent,
        downloadExportContent,
        openStorageDialog,
        saveDirectSchedule,
        runCleanupPreview,
        confirmExecuteCleanup,
        openGenesisDialog,
        refreshGenesisHandoffPackage,
        submitGenesisCreateProject,
        submitGenesisSyncOpeningDraft,
        openAgentDeepDiveDialog,
        confirmSendToAgent,
    });
}

export type RadarDashboardController = ReturnType<typeof createRadarDashboardController>;
