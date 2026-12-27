/**
 * 扫榜融合采风看板响应式状态与动作控制器（docs/specs/radar/dashboard-ui.md）：
 *
 * - 统一锁定 `DashboardSliceContext`（顶栏题记、水位尺、异动/走势、榜单表与伴读岛共享同一批 `sliceIds`）；
 * - 后台 `slicesUpdated` 事件到达时冻结当前浏览视图，仅点亮非打扰切换提示条；
 * - 零静默联网、零默认深采：首开与全部筛选/排序/翻页/选书/切段均为本地只读 RPC；
 * - 外部宿主能力（建书、同步开书草稿、唤起 Agent 会话、打开设置、客户端界面偏好记录）全部经可选宿主适配器注入，
 *   确保在真实工作台、无作品书架叠层、Component Lab 与 Vitest DOM 测试中均 100% 确定性运行。
 */

import {computed, markRaw, reactive, ref, shallowRef, watch} from "vue";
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
    SamplingProgressEvent,
    SetWorkStarredInput,
    SlicesUpdatedEvent,
    StatusQueryInput,
} from "../shared/contracts";
import {filterCompatibleCapsulesForGenre, resolveBoardDisplayName, selectDefaultVisibleMetricKeys} from "./formatters";
import {radarMessages} from "./messages";
import type {RadarTextKey} from "../shared/text";

export type RadarRpcOutcome<T> =
    | {readonly ok: true; readonly value: T}
    | {readonly ok: false; readonly errorCode: string; readonly message: string};

export interface RadarRemoteAdapter {
    queryDashboardOverview(input: {
        readonly platform: PlatformId;
        readonly genderChannel?: GenderChannel;
        readonly boardScope?: string;
        readonly snapshotDate?: string;
        readonly explicitSliceIds?: readonly string[];
        readonly compareDays?: 1 | 7 | 30;
    }): Promise<RadarRpcOutcome<DashboardOverviewResponse>>;
    queryBoardWorksPage(input: BoardWorksPageQuery): Promise<RadarRpcOutcome<BoardWorksPageResponse>>;
    queryWorkDossier(input: {
        readonly workUid: string;
        readonly sliceIds?: readonly string[];
        readonly boardScope?: string | null;
        readonly compareWorkUid?: string | null;
        readonly selectedChapterId?: string | null;
    }): Promise<RadarRpcOutcome<WorkDossierResponse>>;
    queryChapterParagraphContext(input: {
        readonly workUid: string;
        readonly chapterId: string;
        readonly paraIndex?: number;
        readonly chapterCommentCursor?: string | null;
    }): Promise<RadarRpcOutcome<ChapterParagraphContextResponse>>;
    queryOpeningTriptych(input: {
        readonly workUids: readonly string[];
        readonly sliceIds?: readonly string[];
    }): Promise<RadarRpcOutcome<OpeningTriptychResponse>>;
    previewChapterSampling(input: PreviewChapterSamplingInput): Promise<RadarRpcOutcome<ChapterSamplingPreview>>;
    previewExportOrBrief(input: {
        readonly kind: "stylelab" | "markdown_brief" | "csv_table" | "json_table";
        readonly platform: PlatformId;
        readonly sliceIds?: readonly string[];
        readonly workUids?: readonly string[];
        readonly studyKey?: string;
        readonly exportScope?: "current_page" | "all_matched";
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
    collect(input: CollectBoardsInput, options?: {readonly signal?: AbortSignal}): Promise<RadarRpcOutcome<RadarRunRecord>>;
    retryFailedRunItems(input: RetryFailedRunItemsInput, options?: {readonly signal?: AbortSignal}): Promise<RadarRpcOutcome<RadarRunRecord>>;
    collectChapters(input: CollectChaptersInput, options?: {readonly signal?: AbortSignal}): Promise<RadarRpcOutcome<CollectChaptersOutput>>;
    openDedicatedLoginWindow(input: OpenDedicatedLoginInput): Promise<RadarRpcOutcome<OpenDedicatedLoginOutput>>;
    confirmExternalCdpTarget(): Promise<RadarRpcOutcome<{readonly confirmed: boolean; readonly browserVersion: string | null}>>;
    setWorkStarred(input: SetWorkStarredInput): Promise<RadarRpcOutcome<{readonly workUid: string; readonly isStarred?: boolean}>>;
    saveFilter(input: SaveFilterInput): Promise<RadarRpcOutcome<SavedFilter>>;
    deleteSavedFilter(filterId: string): Promise<RadarRpcOutcome<{readonly deleted: boolean}>>;
    saveStudyNote(input: SaveStudyNoteInput): Promise<RadarRpcOutcome<{readonly noteId: string}>>;
    exportStyleLab(input: ExportStyleLabInput): Promise<RadarRpcOutcome<StyleLabManifest>>;
    subscribeSlicesUpdated?(listener: (payload: SlicesUpdatedEvent) => void): () => void;
    subscribeSamplingProgress?(listener: (payload: SamplingProgressEvent) => void): () => void;
    subscribeCollectProgress?(listener: (payload: {readonly percent: number}) => void): () => void;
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
            ...(input.explicitSliceIds !== undefined ? {explicitSliceIds: [...input.explicitSliceIds]} : {}),
            ...(input.compareDays !== undefined ? {compareDays: input.compareDays} : {}),
        })),
        queryBoardWorksPage: async (input) => unwrapRemoteResult(await client.queryBoardWorksPage(input)),
        queryWorkDossier: async (input) => unwrapRemoteResult(await client.queryWorkDossier({
            workUid: input.workUid,
            ...(input.sliceIds !== undefined ? {sliceIds: [...input.sliceIds]} : {}),
            ...(input.boardScope !== undefined ? {boardScope: input.boardScope} : {}),
            ...(input.compareWorkUid !== undefined ? {compareWorkUid: input.compareWorkUid} : {}),
            ...(input.selectedChapterId !== undefined ? {selectedChapterId: input.selectedChapterId} : {}),
        })),
        queryChapterParagraphContext: async (input) => unwrapRemoteResult(await client.queryChapterParagraphContext(input)),
        queryOpeningTriptych: async (input) => unwrapRemoteResult(await client.queryOpeningTriptych({
            workUids: [...input.workUids],
            ...(input.sliceIds !== undefined ? {sliceIds: [...input.sliceIds]} : {}),
        })),
        previewChapterSampling: async (input) => unwrapRemoteResult(await client.previewChapterSampling(input)),
        previewExportOrBrief: async (input) => unwrapRemoteResult(await client.previewExportOrBrief({
            kind: input.kind,
            platform: input.platform,
            ...(input.sliceIds !== undefined ? {sliceIds: [...input.sliceIds]} : {}),
            ...(input.workUids !== undefined ? {workUids: [...input.workUids]} : {}),
            ...(input.studyKey !== undefined ? {studyKey: input.studyKey} : {}),
            ...(input.exportScope !== undefined ? {exportScope: input.exportScope} : {}),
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
        collect: async (input, options) => unwrapRemoteResult(
            await client.collect(input, options?.signal ? {signal: options.signal} : undefined),
        ),
        retryFailedRunItems: async (input, options) => unwrapRemoteResult(
            await client.retryFailedRunItems(input, options?.signal ? {signal: options.signal} : undefined),
        ),
        collectChapters: async (input, options) => unwrapRemoteResult(
            await client.collectChapters(input, options?.signal ? {signal: options.signal} : undefined),
        ),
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
        subscribeSamplingProgress: (listener) => {
            let disposed = false;
            let unsub: (() => void) | null = null;
            void client.events.samplingProgress.subscribe({}, (payload) => {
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
        subscribeCollectProgress: (listener) => {
            let disposed = false;
            let unsub: (() => void) | null = null;
            void client.events.collectProgress.subscribe({}, (payload) => {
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
    /** 打开应用的“模型”设置页：深析要用的模型还没配好时给作者的去处。 */
    readonly openModelSettings?: () => void;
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

/** 会话解析不出模型的失败码（agent 插件的 `web/model-notice.ts` 同一组）：都靠去模型设置页解决。 */
const MODEL_SETUP_CODES: ReadonlySet<string> = new Set(["no-model", "no-credentials", "unknown-model", "role-unbound"]);

export type WordSegmentKey = "all" | "seedling" | "growing" | "long";

export interface RadarTableFilterState {
    watchlistOnly: boolean;
    wordSegment: WordSegmentKey;
    serialStatus: "" | SerialStatus;
    mainCategory: string;
    tagsAll: string[];
    tagsExclude: string[];
    onlyWithSampledChapters: boolean;
    /** 0 为不按更新时间筛。 */
    updatedWithinDays: 0 | 7 | 14;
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
    const message = radarMessages(() => locale.value);

    /** 远程失败给作者看的一句话；后端的 `message` 是给诊断看的英文原文，不上界面。 */
    function describeError(code: string): string {
        const key = `errors.${code}` as RadarTextKey;
        const text = message(key);
        return text === key ? message("errors.generic", {code}) : text;
    }

    // 顶栏范围状态
    const selectedPlatform = ref<PlatformId>("fanqie");
    const genderChannel = ref<GenderChannel>("mixed");
    const boardScope = ref<string>("__merged__");
    const compareDays = ref<1 | 7 | 30>(7);
    const requestedSnapshotDate = ref<string | undefined>(undefined);
    const explicitSliceIds = ref<string[] | undefined>(undefined);
    const lastCollectFailureReason = ref<string | null>(null);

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
    /** 本次采集的进度百分比；还没收到进度时为 null。 */
    const collectPercent = ref<number | null>(null);
    const collectCancelling = ref(false);
    let collectAbort: AbortController | null = null;

    // 复合筛选与稳定游标栈
    const filter = reactive<RadarTableFilterState>({
        watchlistOnly: false,
        wordSegment: "all",
        serialStatus: "",
        mainCategory: "",
        tagsAll: [],
        tagsExclude: [],
        onlyWithSampledChapters: false,
        updatedWithinDays: 0,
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
    const dossierError = ref<string | null>(null);
    const paraLoading = ref(false);
    const paraError = ref<string | null>(null);
    const paraContext: ShallowRef<ChapterParagraphContextResponse | null> = shallowRef(null);
    const dossierActiveTab = ref<"pulse" | "chapter_comments" | "book_reviews">("pulse");

    // 单书原位开篇采样预演、真实取消与按书归属状态
    const samplingPreviewLoading = ref(false);
    const samplingPreview: ShallowRef<ChapterSamplingPreview | null> = shallowRef(null);
    const activeSamplingOp = ref<{
        readonly opKey: string;
        readonly workUid: string;
        readonly cancelling: boolean;
        readonly progressLabel: string;
        readonly progressPercent: number;
    } | null>(null);
    let activeSamplingAbort: AbortController | null = null;
    const samplingInProgress = computed(() => activeSamplingOp.value !== null);
    const samplingCancelling = computed(() => activeSamplingOp.value?.cancelling === true);
    const samplingProgressText = computed(() =>
        activeSamplingOp.value !== null && activeSamplingOp.value.workUid === selectedWorkUid.value
            ? activeSamplingOp.value.progressLabel
            : "",
    );
    const samplingResultNotice = ref<{
        readonly workUid: string;
        readonly collectedChapters: number;
        readonly skippedChapters: CollectChaptersOutput["skippedChapters"];
    } | null>(null);
    const samplingCustomRangeOpen = ref(false);
    const samplingCustomStart = ref(1);
    const samplingCustomEnd = ref(3);

    // 2–4 本黄金三章并排对照勾选
    const compareSelection = ref<BoardWorkRowView[]>([]);
    const compareCrossPlatformWarning = ref(false);
    const triptychLoading = ref(false);
    const triptychData: ShallowRef<OpeningTriptychResponse | null> = shallowRef(null);
    /** 打开对照时锁定的切片：之后主看板换了日期或平台，手记仍写在打开时看到的那一批上。 */
    let triptychSliceIds: readonly string[] = [];
    let triptychReqSeq = 0;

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

    let manualReqSeq = 0;
    // 确认写入的必须是作者看过的那一份：任何字段改动都让预演与在途的请求作废。
    watch(
        [
            () => manualDraft.platform,
            () => manualDraft.boardId,
            () => manualDraft.genderChannel,
            () => manualDraft.snapshotDate,
            () => manualDraft.coverageKind,
            () => manualDraft.rawContent,
        ],
        () => {
            ++manualReqSeq;
            manualPreviewLoading.value = false;
            manualPreview.value = null;
            manualNovelRejected.value = false;
            manualError.value = null;
        },
        {flush: "sync"},
    );

    // StyleLab 摘要与按需样例状态（冻结目标范围防跨平台误导出）
    const stylelabScopeWorkUids = ref<string[]>([]);
    const stylelabLoading = ref(false);
    const stylelabExporting = ref(false);
    const stylelabShowSample = ref(false);
    const stylelabError = ref<string | null>(null);
    const stylelabFrozenCtx = ref<{
        readonly platform: PlatformId;
        readonly sliceIds: readonly string[];
        readonly workUids: readonly string[];
    } | null>(null);
    const stylelabPreview: ShallowRef<StyleLabPreviewResponse | null> = shallowRef(null);
    const stylelabLastManifest: ShallowRef<StyleLabManifest | null> = shallowRef(null);

    // 简报与公开数表预览导出状态（冻结平台、快照、页游标与格式）
    const exportKind = ref<"markdown_brief" | "csv_table" | "json_table">("markdown_brief");
    const exportScope = ref<"current_page" | "all_matched">("current_page");
    const exportWorkUids = ref<string[]>([]);
    const exportStudyKey = ref<string | undefined>(undefined);
    const exportLoading = ref(false);
    const exportError = ref<string | null>(null);
    const exportPreviewFrozenCtx = ref<{
        readonly platform: PlatformId;
        readonly snapshotDate: string;
        readonly sliceIds: readonly string[];
        readonly kind: "markdown_brief" | "csv_table" | "json_table";
        readonly scope: "current_page" | "all_matched";
    } | null>(null);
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

    // 立项开书交接状态（零竞品书名/简介预填，私密方向手记与公开简介物理隔离）
    const genesisLoading = ref(false);
    const genesisSubmitting = ref(false);
    const genesisError = ref<string | null>(null);
    const genesisPackageSignature = ref<string | null>(null);
    const genesisUserPickedMainGenre = ref(false);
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
        publicDescription: "",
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
    const agentSendError = ref<{readonly needsModel: boolean; readonly text: string} | null>(null);

    /** 读回之前作者改过的平台列配置与伴读栏：读回时以这次的改动为准。 */
    let prefsTouched: {widthPx?: true; collapsed?: true; readonly platforms: Set<string>} = {platforms: new Set()};

    /** 存储读回偏好后由宿主交进来（`plugin.ts` 在此之前不写盘）。 */
    function applyPreferences(prefs: RadarUiPreferences): void {
        const local = Object.fromEntries(
            Object.entries(visibleMetricsMap.value).filter(([platform]) => prefsTouched.platforms.has(platform)),
        );
        visibleMetricsMap.value = {...prefs.visibleMetricsByPlatform, ...local};
        if (!prefsTouched.widthPx) dossierWidthPx.value = prefs.dossierWidthPx;
        if (!prefsTouched.collapsed) dossierCollapsed.value = prefs.dossierCollapsed;
        if (prefsTouched.platforms.size > 0 || prefsTouched.widthPx || prefsTouched.collapsed) persistPrefs();
        prefsTouched = {platforms: new Set()};
        if (overviewData.value !== null) void reloadWorksPage(true);
    }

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
        // 首次采集全部失败时虽然已建库文件记录失败批次，但零有效切片，仍留在冷启动引导页原位呈现原因与恢复动作
        return !anyPlatformHasSlices && ov.availableDates.length === 0 && ov.sliceContext.sliceIds.length === 0 && !filter.watchlistOnly;
    });

    const isExcerptView = computed(() => overviewData.value?.sliceContext.hasExcerptSlice === true);

    const isCurrentSourceInactiveEmpty = computed(() => {
        const ov = overviewData.value;
        const plat = currentPlatformInfo.value;
        if (ov === null || plat === null) return false;
        return !plat.active && ov.availableDates.length === 0 && !filter.watchlistOnly;
    });

    /** 这个平台一次都没采过：要给采集入口，不能画成“筛选没有结果”。别的平台有没有数据无关。 */
    const isPlatformUncollected = computed(() => {
        const ov = overviewData.value;
        const plat = currentPlatformInfo.value;
        if (ov === null || plat === null || !plat.active || filter.watchlistOnly) return false;
        return plat.snapshotDayCount === 0 && ov.availableDates.length === 0 && ov.sliceContext.sliceIds.length === 0;
    });

    const hasActiveTableFilters = computed(() => (
        filter.watchlistOnly
        || filter.wordSegment !== "all"
        || filter.serialStatus !== ""
        || filter.mainCategory !== ""
        || filter.tagsAll.length > 0
        || filter.tagsExclude.length > 0
        || filter.onlyWithSampledChapters
        || filter.updatedWithinDays !== 0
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
            ...(filter.updatedWithinDays !== 0 ? {updatedWithinDays: filter.updatedWithinDays} : {}),
            ...(filter.onlyNewEntries ? {onlyNewEntries: true} : {}),
            ...(filter.onlyComparable ? {onlyComparable: true} : {}),
            ...(filter.keyword.trim() !== "" ? {keyword: filter.keyword.trim()} : {}),
            visibleMetricKeys: [...visibleMetricKeys.value].slice(0, 8),
            sortField: filter.sortField,
            sortDir: filter.sortDir,
            compareDays: compareDays.value,
            ...(selectedWorkUid.value !== null ? {checkMembershipWorkUid: selectedWorkUid.value} : {}),
            pageSize: filter.pageSize,
            cursor: cursorOverride !== undefined ? cursorOverride : (cursorStack.value[pageIndex.value] ?? null),
        };
    }

    let viewEpoch = 0;
    let overviewReqSeq = 0;
    let pageReqSeq = 0;
    let dossierReqSeq = 0;
    let paraReqSeq = 0;
    let samplingPreviewReqSeq = 0;
    let samplingOpSeq = 0;
    let stylelabReqSeq = 0;
    let exportReqSeq = 0;
    let cleanupReqSeq = 0;
    let genesisReqSeq = 0;

    function invalidateSubRequestsForContextSwitch(preserveSelectedWork: boolean): number {
        const nextEpoch = ++viewEpoch;
        ++pageReqSeq;
        pageLoading.value = false;
        if (!preserveSelectedWork) {
            ++dossierReqSeq;
            ++paraReqSeq;
            ++samplingPreviewReqSeq;
            dossierLoading.value = false;
            paraLoading.value = false;
            paraError.value = null;
            samplingPreviewLoading.value = false;
        }
        return nextEpoch;
    }

    // 修改清理截止日期时立即作废旧预演结果，杜绝以旧截止日误删数据
    watch(
        () => cleanupCutoffDate.value,
        (nextDate) => {
            if (cleanupPreview.value !== null && cleanupPreview.value.cutoffDate !== nextDate) {
                ++cleanupReqSeq;
                cleanupPreviewLoading.value = false;
                cleanupPreview.value = null;
            }
        },
        {flush: "sync"},
    );

    async function reloadWorksPage(resetPage: boolean = true): Promise<void> {
        const epoch = viewEpoch;
        const seq = ++pageReqSeq;
        const ov = overviewData.value;
        if (ov === null) {
            pageLoading.value = false;
            return;
        }
        if (ov.sliceContext.sliceIds.length === 0 && !filter.watchlistOnly) {
            pageLoading.value = false;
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
        pageLoading.value = true;
        const res = await remote.queryBoardWorksPage(buildBoardWorksQuery());
        if (seq !== pageReqSeq || epoch !== viewEpoch) return;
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
            fatalError.value = describeError(res.errorCode);
            return;
        }

        sliceExpiredBanner.value = false;
        worksPage.value = res.value;

        // 若伴读岛已打开某书，优先使用服务端全量命中集判据（翻到第 2 页绝不误报不在筛选结果中）
        if (selectedWorkUid.value !== null && dossierData.value !== null) {
            const matchedInFullSet = res.value.checkedWorkInMatchedSet !== undefined
                ? res.value.checkedWorkInMatchedSet
                : res.value.rows.some((r) => r.workUid === selectedWorkUid.value);
            if (dossierData.value.inCurrentSliceSelection !== matchedInFullSet) {
                dossierData.value = {
                    ...dossierData.value,
                    inCurrentSliceSelection: matchedInFullSet,
                };
            }
        } else if (selectedWorkUid.value === null && res.value.rows.length > 0 && !dossierCollapsed.value) {
            // 桌面首次载入有作品时，默认定位首行作品以供同屏伴读（零网络请求、仅本地只读查询）
            void selectWork(res.value.rows[0]!.workUid, {openDrawerOnMedium: false, switchNarrowPage: false});
        }
    }

    async function loadOverview(options?: {readonly preserveSelectedWork?: boolean}): Promise<void> {
        const epoch = invalidateSubRequestsForContextSwitch(Boolean(options?.preserveSelectedWork));
        const seq = ++overviewReqSeq;
        initialLoading.value = overviewData.value === null;
        fatalError.value = null;

        const res = await remote.queryDashboardOverview({
            platform: selectedPlatform.value,
            genderChannel: genderChannel.value,
            boardScope: boardScope.value,
            ...(requestedSnapshotDate.value !== undefined ? {snapshotDate: requestedSnapshotDate.value} : {}),
            ...(explicitSliceIds.value !== undefined && explicitSliceIds.value.length > 0
                ? {explicitSliceIds: explicitSliceIds.value}
                : {}),
            compareDays: compareDays.value,
        });
        if (seq !== overviewReqSeq || epoch !== viewEpoch) return;
        initialLoading.value = false;

        if (!res.ok) {
            if (res.errorCode === "slice-expired") {
                sliceExpiredBanner.value = true;
                return;
            }
            fatalError.value = describeError(res.errorCode);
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
            paraError.value = null;
            samplingPreview.value = null;
            samplingResultNotice.value = null;
        }

        await reloadWorksPage(true);
        if (seq !== overviewReqSeq || epoch !== viewEpoch) return;

        if (options?.preserveSelectedWork && selectedWorkUid.value !== null) {
            await selectWork(selectedWorkUid.value, {openDrawerOnMedium: false, switchNarrowPage: false});
        }
    }

    async function bootstrap(initialPlatform?: string): Promise<void> {
        const hasExplicitPlatform = Boolean(initialPlatform && initialPlatform.trim() !== "");
        if (hasExplicitPlatform) {
            selectedPlatform.value = initialPlatform!.trim();
        }
        await loadOverview();
        // 首选平台不假设特定内置键必然存在：若当前平台不在可用目录中，自动切换至首个活跃可用源
        if (!hasExplicitPlatform && overviewData.value !== null) {
            const catalog = overviewData.value.platforms;
            if (catalog.length > 0 && !catalog.some((p) => p.platform === selectedPlatform.value)) {
                const firstAvailable = catalog.find((p) => p.active) ?? catalog[0]!;
                selectedPlatform.value = firstAvailable.platform;
                await loadOverview();
            }
        }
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

    const unsubscribeCollectProgress = remote.subscribeCollectProgress?.((payload) => {
        if (collectingBoards.value) collectPercent.value = payload.percent;
    }) ?? null;

    const unsubscribeSamplingProgress = remote.subscribeSamplingProgress?.((payload) => {
        const cur = activeSamplingOp.value;
        if (cur === null) return;
        const matchesOp = payload.operationKey !== null
            ? payload.operationKey === cur.opKey
            : payload.workUid === cur.workUid;
        if (matchesOp && !cur.cancelling) {
            activeSamplingOp.value = {
                ...cur,
                progressLabel: payload.label,
                progressPercent: payload.percent,
            };
        }
    }) ?? null;

    function dispose(): void {
        unsubscribeEvents?.();
        unsubscribeSamplingProgress?.();
        unsubscribeCollectProgress?.();
        collectAbort?.abort();
        activeSamplingAbort?.abort();
        activeSamplingAbort = null;
    }

    async function switchPlatform(platform: PlatformId): Promise<void> {
        if (selectedPlatform.value === platform && overviewData.value !== null) return;
        selectedPlatform.value = platform;
        boardScope.value = "__merged__";
        genderChannel.value = "mixed";
        requestedSnapshotDate.value = undefined;
        explicitSliceIds.value = undefined;
        lastCollectFailureReason.value = null;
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
        explicitSliceIds.value = undefined;
        await loadOverview({preserveSelectedWork: true});
    }

    async function setBoardScope(next: string): Promise<void> {
        if (boardScope.value === next && explicitSliceIds.value === undefined) return;
        boardScope.value = next;
        explicitSliceIds.value = undefined;
        await loadOverview({preserveSelectedWork: true});
    }

    async function setCompareDays(days: 1 | 7 | 30): Promise<void> {
        if (compareDays.value === days) return;
        compareDays.value = days;
        await loadOverview({preserveSelectedWork: true});
    }

    async function pickSnapshotDate(date: string | undefined): Promise<void> {
        requestedSnapshotDate.value = date;
        explicitSliceIds.value = undefined;
        await loadOverview({preserveSelectedWork: true});
    }

    async function exitExcerptSliceView(): Promise<void> {
        explicitSliceIds.value = undefined;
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
        explicitSliceIds.value = undefined;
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
        filter.updatedWithinDays = 0;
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
        prefsTouched.platforms.add(selectedPlatform.value);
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

    // 盯盘池星标与已保存筛选（传递候选切片集由服务端按作品真实成员关系锁定基线，编辑备注绝不覆盖原基线并允许显式清空）
    async function toggleWorkStar(workUid: string, nextStarred: boolean, watchNote?: string | null): Promise<void> {
        const candidateSliceIds = overviewData.value?.sliceContext.sliceIds ?? [];
        const normalizedNote = watchNote !== undefined
            ? (watchNote === null || watchNote.trim() === "" ? null : watchNote.trim())
            : undefined;
        const res = await remote.setWorkStarred({
            workUid,
            starred: nextStarred,
            ...(normalizedNote !== undefined ? {watchNote: normalizedNote} : {}),
            ...(nextStarred && candidateSliceIds.length > 0 ? {candidateSliceIds: [...candidateSliceIds]} : {}),
        });
        if (!res.ok) {
            host.notify?.(describeError(res.errorCode), "error");
            return;
        }
        const prevRow = worksPage.value?.rows.find((r) => r.workUid === workUid);
        const prevStar = prevRow !== undefined
            ? prevRow.isStarred
            : dossierData.value?.work.workUid === workUid
                ? Boolean(dossierData.value.work.isStarred)
                : !nextStarred;

        // 原地更新当前页行、overview watchlistCount 与当前打开的伴读岛，避免列表抖动
        if (worksPage.value !== null) {
            worksPage.value = {
                ...worksPage.value,
                rows: worksPage.value.rows.map((r) => (
                    r.workUid === workUid
                        ? {...r, isStarred: nextStarred, ...(normalizedNote !== undefined ? {watchNote: normalizedNote} : {})}
                        : r
                )),
            };
        }
        if (overviewData.value !== null) {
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
                    ...(normalizedNote !== undefined ? {watchNote: normalizedNote} : {}),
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
                updatedWithinDays: filter.updatedWithinDays,
                onlyNewEntries: filter.onlyNewEntries,
                onlyComparable: filter.onlyComparable,
                keyword: filter.keyword,
                sortField: filter.sortField,
                sortDir: filter.sortDir,
            },
            lastSeenSliceId: overviewData.value?.sliceContext.sliceIds[0] ?? null,
        });
        if (!res.ok) {
            host.notify?.(describeError(res.errorCode), "error");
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
        filter.updatedWithinDays = c.updatedWithinDays === 7 || c.updatedWithinDays === 14 ? c.updatedWithinDays : 0;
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

    // 单书伴读岛与两阶段按需加载（严格绑定视图代次、workUid 与 chapterId，绝不让旧书段落与新书标题混显）
    async function loadParagraphContext(workUid: string, chapterId: string, paraIndex?: number, epochOverride?: number): Promise<void> {
        const epoch = epochOverride ?? viewEpoch;
        const seq = ++paraReqSeq;
        paraLoading.value = true;
        paraError.value = null;
        const res = await remote.queryChapterParagraphContext({
            workUid,
            chapterId,
            ...(paraIndex !== undefined ? {paraIndex} : {}),
        });
        if (
            seq !== paraReqSeq ||
            epoch !== viewEpoch ||
            selectedWorkUid.value !== workUid ||
            dossierData.value?.selectedChapterId !== chapterId
        ) {
            return;
        }
        paraLoading.value = false;
        if (res.ok) {
            paraContext.value = res.value;
            paraError.value = null;
        } else {
            paraContext.value = null;
            paraError.value = describeError(res.errorCode);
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
        const isSwitchingWork = selectedWorkUid.value !== workUid;
        selectedWorkUid.value = workUid;
        lastFocusedWorkUid.value = workUid;
        // 换书或切章立即作废并清空旧段落与旧采样预演，杜绝慢响应跨书覆盖
        ++paraReqSeq;
        paraLoading.value = false;
        paraContext.value = null;
        paraError.value = null;
        dossierError.value = null;
        if (isSwitchingWork) {
            // 旧书的案卷不能留在新书的选中状态下：伴读岛里的采样等操作读的是选中项。
            dossierData.value = null;
            ++samplingPreviewReqSeq;
            samplingPreviewLoading.value = false;
            samplingPreview.value = null;
            samplingCustomRangeOpen.value = false;
            samplingResultNotice.value = null;
        }

        if (options?.openDrawerOnMedium !== false) {
            drawerDossierOpen.value = true;
        }
        if (options?.switchNarrowPage !== false) {
            narrowPage.value = "dossier";
        }
        if (dossierCollapsed.value && options?.openDrawerOnMedium !== false) {
            dossierCollapsed.value = false;
            prefsTouched.collapsed = true;
            persistPrefs();
        }

        const epoch = viewEpoch;
        const seq = ++dossierReqSeq;
        dossierLoading.value = true;
        const sliceIds = overviewData.value?.sliceContext.sliceIds ?? [];
        const res = await remote.queryWorkDossier({
            workUid,
            sliceIds,
            boardScope: boardScope.value,
            compareWorkUid: compareBenchmarkWorkUid.value,
            selectedChapterId: options?.selectedChapterId ?? null,
        });
        if (seq !== dossierReqSeq || epoch !== viewEpoch || selectedWorkUid.value !== workUid) return;
        dossierLoading.value = false;
        if (!res.ok) {
            if (res.errorCode === "slice-expired") {
                sliceExpiredBanner.value = true;
            }
            dossierData.value = null;
            dossierError.value = describeError(res.errorCode);
            return;
        }

        // 若主表存在复合筛选条件，同步按主表全集过滤判定此书是否仍在筛选结果内
        let inCurrentSelection = res.value.inCurrentSliceSelection;
        if (hasActiveTableFilters.value && worksPage.value !== null) {
            if (worksPage.value.checkedWorkInMatchedSet !== undefined && selectedWorkUid.value === workUid) {
                inCurrentSelection = worksPage.value.checkedWorkInMatchedSet;
            }
        }
        dossierData.value = inCurrentSelection === res.value.inCurrentSliceSelection
            ? res.value
            : {...res.value, inCurrentSliceSelection: inCurrentSelection};

        if (res.value.selectedChapterId !== null) {
            const selectedToc = res.value.toc.find((c) => c.chapterId === res.value.selectedChapterId);
            if (selectedToc?.visibility.body.status === "complete" || selectedToc?.visibility.body.status === "partial") {
                await loadParagraphContext(
                    workUid,
                    res.value.selectedChapterId,
                    res.value.defaultSelectedParaIndex ?? 0,
                    epoch,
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
        prefsTouched.collapsed = true;
        persistPrefs();
    }

    function setDossierWidthPx(widthPx: number): void {
        if (Number.isFinite(widthPx) && widthPx >= 320) {
            dossierWidthPx.value = Math.round(widthPx);
            prefsTouched.widthPx = true;
            persistPrefs();
        }
    }

    // 单书原位开篇采样预演与执行（绑定独立 opKey、workUid、真实 AbortSignal 与锁章重预演）
    async function requestSamplingPreview(
        requestedNarrativeCount: number = 3,
        previewOpts?: {readonly includeVip?: boolean; readonly allowCdp?: boolean},
    ): Promise<ChapterSamplingPreview | null> {
        const targetUid = selectedWorkUid.value;
        if (targetUid === null) return null;
        const seq = ++samplingPreviewReqSeq;
        samplingPreviewLoading.value = true;
        samplingResultNotice.value = null;
        const res = await remote.previewChapterSampling({
            workUid: targetUid,
            requestedNarrativeCount,
            ...(previewOpts?.includeVip !== undefined ? {includeVip: previewOpts.includeVip} : {}),
            ...(previewOpts?.allowCdp !== undefined ? {allowCdp: previewOpts.allowCdp} : {}),
            allowFetchToc: true,
        });
        if (seq !== samplingPreviewReqSeq || selectedWorkUid.value !== targetUid) {
            return null;
        }
        samplingPreviewLoading.value = false;
        if (!res.ok) {
            host.notify?.(describeError(res.errorCode), "error");
            return null;
        }
        samplingPreview.value = res.value;
        return res.value;
    }

    async function executeChapterSampling(options?: {
        readonly allowCdp?: boolean;
        readonly startChapter?: number;
        readonly endChapter?: number;
    }): Promise<void> {
        const uid = selectedWorkUid.value;
        // 尚有在途或正在收口中止的采样任务时，严禁并发重入
        if (uid === null || activeSamplingOp.value !== null) return;

        const isRangeMode = options?.startChapter !== undefined;
        const allowCdp = Boolean(options?.allowCdp);

        let effectivePreview = samplingPreview.value !== null && samplingPreview.value.workUid === uid
            ? samplingPreview.value
            : null;

        // 选择已登录 CDP 采样且此前预演仅按免费章生成（存在锁章缺口）时，先按 includeVip=true 重新预演确切可读章 ID
        if (!isRangeMode && allowCdp && (effectivePreview === null || effectivePreview.hasLockedGap)) {
            const refreshed = await requestSamplingPreview(effectivePreview?.requestedNarrativeCount ?? 3, {
                includeVip: true,
                allowCdp: true,
            });
            if (refreshed === null || selectedWorkUid.value !== uid || activeSamplingOp.value !== null) {
                return;
            }
            effectivePreview = refreshed;
        }

        let plannedIds: string[] | undefined;
        if (!isRangeMode) {
            if (effectivePreview === null || effectivePreview.workUid !== uid) {
                return;
            }
            if (effectivePreview.tocFetchError) {
                host.notify?.(effectivePreview.tocFetchError, "warning");
                return;
            }
            plannedIds = effectivePreview.plannedChapters
                .filter((c) => !c.isAuthorNoteOnlyHint && (allowCdp || !c.isLocked))
                .map((c) => c.chapterId);
            // 空计划严禁省略 chapterIds 回退默认 1..3 章偷采后续章节！
            if (plannedIds.length === 0) {
                host.notify?.(message("sampling.nothingPlanned"), "warning");
                return;
            }
        }

        const opKey = `sample_${String(++samplingOpSeq).padStart(4, "0")}_${Date.now().toString(36)}`;
        const abortCtrl = new AbortController();
        activeSamplingAbort = abortCtrl;
        activeSamplingOp.value = {
            opKey,
            workUid: uid,
            cancelling: false,
            progressLabel: "",
            progressPercent: 0,
        };
        samplingResultNotice.value = null;

        let res: RadarRpcOutcome<CollectChaptersOutput>;
        try {
            res = await remote.collectChapters(
                {
                    workUid: uid,
                    operationKey: opKey,
                    ...(plannedIds !== undefined ? {chapterIds: plannedIds} : {}),
                    ...(options?.startChapter !== undefined ? {startChapter: options.startChapter} : {}),
                    ...(options?.endChapter !== undefined ? {endChapter: options.endChapter} : {}),
                    includeVip: allowCdp,
                    includeComments: true,
                    includeBookReviews: true,
                    allowCdp,
                },
                {signal: abortCtrl.signal},
            );
        } finally {
            if (activeSamplingOp.value?.opKey === opKey) {
                activeSamplingOp.value = null;
                activeSamplingAbort = null;
            }
        }

        if (abortCtrl.signal.aborted) {
            return;
        }
        if (!res.ok) {
            host.notify?.(describeError(res.errorCode), "error");
            return;
        }

        if (res.value.collectedChapters === 0 || res.value.skippedChapters.length > 0) {
            samplingResultNotice.value = {
                workUid: uid,
                collectedChapters: res.value.collectedChapters,
                skippedChapters: res.value.skippedChapters,
            };
        }

        // 仅当用户仍停留在同一本书时刷新当前伴读案卷，绝不将已切换到 B 书的用户拉回 A 书
        if (selectedWorkUid.value === uid) {
            if (res.value.collectedChapters > 0) {
                samplingPreview.value = null;
                samplingCustomRangeOpen.value = false;
            }
            await selectWork(uid, {openDrawerOnMedium: false, switchNarrowPage: false});
            // 保留本次跳过明细提示供作者查看
            if (res.value.collectedChapters === 0 || res.value.skippedChapters.length > 0) {
                samplingResultNotice.value = {
                    workUid: uid,
                    collectedChapters: res.value.collectedChapters,
                    skippedChapters: res.value.skippedChapters,
                };
            }
        }
        await reloadWorksPage(false);
    }

    function cancelChapterSampling(): void {
        const cur = activeSamplingOp.value;
        if (cur === null) return;
        activeSamplingOp.value = {
            ...cur,
            cancelling: true,
        };
        activeSamplingAbort?.abort();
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
        const seq = ++triptychReqSeq;
        activeDialog.value = "triptych";
        triptychLoading.value = true;
        triptychData.value = null;
        triptychSliceIds = [...(overviewData.value?.sliceContext.sliceIds ?? [])];
        const res = await remote.queryOpeningTriptych({
            workUids: uids,
            ...(triptychSliceIds.length > 0 ? {sliceIds: triptychSliceIds} : {}),
        });
        if (seq !== triptychReqSeq) return;
        triptychLoading.value = false;
        if (!res.ok) {
            if (res.errorCode === "compare-incomparable") {
                compareCrossPlatformWarning.value = true;
            } else if (res.errorCode === "slice-expired") {
                sliceExpiredBanner.value = true;
            }
            host.notify?.(describeError(res.errorCode), "error");
            if (activeDialog.value === "triptych") activeDialog.value = null;
            return;
        }
        triptychData.value = res.value;
    }

    async function saveTriptychStudyNote(workUid: string | null, tag: StudyNoteTag, bodyText: string): Promise<boolean> {
        const data = triptychData.value;
        if (data === null || bodyText.trim() === "") return false;
        const seq = triptychReqSeq;
        const lockedSliceIds = [...triptychSliceIds];
        const res = await remote.saveStudyNote({
            studyKey: data.studyKey,
            workUid,
            tag,
            bodyText: bodyText.trim(),
            lockedSliceIds,
        });
        if (!res.ok) {
            host.notify?.(describeError(res.errorCode), "error");
            return false;
        }
        // 重新拉取案卷以同步最新已保存手记
        const refreshed = await remote.queryOpeningTriptych({
            workUids: data.columns.map((c) => c.work.workUid),
            ...(lockedSliceIds.length > 0 ? {sliceIds: lockedSliceIds} : {}),
        });
        if (refreshed.ok && seq === triptychReqSeq) {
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
            // 重抓只会得到同样的浅榜
            && item.reasonCode !== "kept-fuller-slice"
        ));
    });

    function summarizeRunFailure(run: RadarRunRecord): string | null {
        const published = run.publishedSliceIds?.length ?? run.items.filter((i) => i.sliceId !== null && i.sliceId !== undefined).length;
        // 没生效的榜单即使别的榜都成功也要说出来，否则看起来像已经更新了。
        const kept = run.items.filter((i) => i.reasonCode === "kept-fuller-slice");
        const succeeded = published > 0 && run.status !== "failed";
        if (succeeded && kept.length === 0) return null;
        const details = (succeeded ? kept : run.items.filter((i) => i.status !== "ok"))
            .map((i) => {
                const board = resolveBoardDisplayName(i.boardId, boards.value, overviewData.value?.literalSnapshot ?? null, locale.value);
                return message("collect.boardFailed", {board, reason: describeError(i.reasonCode ?? i.status)});
            })
            .slice(0, 3);
        return details.length > 0 ? details.join(message("collect.separator")) : describeError(run.status);
    }

    /** 三种采集入口共用：单飞、进度、取消与结束后的刷新。 */
    async function runCollect(
        request: (signal: AbortSignal) => Promise<RadarRpcOutcome<RadarRunRecord>>,
    ): Promise<void> {
        if (collectingBoards.value) return;
        const abort = new AbortController();
        collectAbort = abort;
        collectingBoards.value = true;
        collectCancelling.value = false;
        collectPercent.value = null;
        lastCollectFailureReason.value = null;
        const res = await request(abort.signal);
        collectAbort = null;
        collectingBoards.value = false;
        collectCancelling.value = false;
        if (abort.signal.aborted) {
            host.notify?.(message("collect.cancelled"), "info");
        } else if (!res.ok) {
            lastCollectFailureReason.value = describeError(res.errorCode);
            host.notify?.(lastCollectFailureReason.value, "error");
            return;
        } else {
            const failSummary = summarizeRunFailure(res.value);
            lastCollectFailureReason.value = failSummary;
            if (failSummary !== null) {
                host.notify?.(failSummary, "warning");
            }
        }
        // 取消时也刷新：取消前已经采完的榜单已经写入。
        const statusRes = await remote.status({platform: selectedPlatform.value, includeDescriptors: true});
        if (statusRes.ok) channelStatusReport.value = statusRes.value;
        requestedSnapshotDate.value = undefined;
        explicitSliceIds.value = undefined;
        await loadOverview({preserveSelectedWork: true});
    }

    function cancelCollect(): void {
        if (collectAbort === null) return;
        collectCancelling.value = true;
        collectAbort.abort();
    }

    async function collectCurrentPlatform(): Promise<void> {
        const targetBoardIds = boardScope.value !== "__merged__" ? [boardScope.value] : undefined;
        await runCollect((signal) => remote.collect({
            platforms: [selectedPlatform.value],
            ...(targetBoardIds !== undefined ? {boardIds: targetBoardIds} : {}),
        }, {signal}));
    }

    async function quickScanAllPlatforms(): Promise<void> {
        await runCollect((signal) => remote.collect({}, {signal}));
    }

    async function retryRecoverableRunItems(): Promise<void> {
        const runId = channelStatusReport.value?.latestRun?.runId;
        if (!runId) return;
        await runCollect((signal) => remote.retryFailedRunItems({runId, allowCdp: true}, {signal}));
    }

    async function openDedicatedChromeLogin(): Promise<void> {
        const boardWithLogin = boards.value.find((b) => Boolean(b.authLoginUrl));
        const res = await remote.openDedicatedLoginWindow({
            platform: selectedPlatform.value,
            ...(boardWithLogin?.authLoginUrl ? {loginUrl: boardWithLogin.authLoginUrl} : {}),
        });
        if (!res.ok) {
            host.notify?.(describeError(res.errorCode), "error");
            return;
        }
        const statusRes = await remote.status({platform: selectedPlatform.value, includeDescriptors: true});
        if (statusRes.ok) channelStatusReport.value = statusRes.value;
    }

    async function confirmExternalBrowserTarget(): Promise<void> {
        const res = await remote.confirmExternalCdpTarget();
        if (!res.ok) {
            host.notify?.(describeError(res.errorCode), "error");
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
        const seq = ++manualReqSeq;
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
        if (seq !== manualReqSeq) return;
        manualPreviewLoading.value = false;
        if (!res.ok) {
            if (res.errorCode === "not-a-board-snapshot") {
                manualNovelRejected.value = true;
            } else {
                manualError.value = describeError(res.errorCode);
            }
            manualPreview.value = null;
            return;
        }
        manualPreview.value = res.value;
    }

    async function commitManualImport(): Promise<void> {
        const preview = manualPreview.value;
        if (preview === null || preview.validCount === 0 || manualCommitLoading.value) return;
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
            manualError.value = describeError(res.errorCode);
            return;
        }
        activeDialog.value = null;
        lastCollectFailureReason.value = null;
        selectedPlatform.value = preview.platform;
        requestedSnapshotDate.value = preview.snapshotDate;
        // 局部手动节选（excerpt_only）不覆盖正式整榜，提交后按返回 sliceId 独立锁定呈现
        if (res.value.slice.status === "excerpt_only" || preview.coverageKind === "manual_excerpt") {
            explicitSliceIds.value = [res.value.slice.sliceId];
        } else {
            explicitSliceIds.value = undefined;
        }
        await loadOverview({preserveSelectedWork: true});
    }

    // StyleLab 摘要预演（重开清空旧结果、绑定请求代次与冻结目标范围）
    async function openStyleLabDialog(workUids?: readonly string[]): Promise<void> {
        const seq = ++stylelabReqSeq;
        const frozen = {
            platform: selectedPlatform.value,
            sliceIds: [...(overviewData.value?.sliceContext.sliceIds ?? [])],
            workUids: workUids ? [...workUids] : [],
        };
        stylelabScopeWorkUids.value = [...frozen.workUids];
        stylelabShowSample.value = false;
        stylelabPreview.value = null;
        stylelabError.value = null;
        stylelabFrozenCtx.value = null;
        stylelabLastManifest.value = null;
        activeDialog.value = "stylelab";
        stylelabLoading.value = true;

        const res = await remote.previewExportOrBrief({
            kind: "stylelab",
            platform: frozen.platform,
            sliceIds: frozen.sliceIds,
            ...(frozen.workUids.length > 0 ? {workUids: frozen.workUids} : {}),
            includeSampleRows: false,
        });
        if (seq !== stylelabReqSeq) return;
        stylelabLoading.value = false;
        if (res.ok && res.value.stylelabPreview) {
            stylelabPreview.value = res.value.stylelabPreview;
            stylelabFrozenCtx.value = frozen;
        } else if (!res.ok) {
            stylelabError.value = describeError(res.errorCode);
            host.notify?.(describeError(res.errorCode), "error");
        }
    }

    async function toggleStyleLabSampleRows(): Promise<void> {
        const frozen = stylelabFrozenCtx.value;
        if (frozen === null) return;
        const nextShow = !stylelabShowSample.value;
        stylelabShowSample.value = nextShow;
        if (nextShow && stylelabPreview.value?.sampleFirstRows === undefined) {
            const seq = ++stylelabReqSeq;
            stylelabLoading.value = true;
            const res = await remote.previewExportOrBrief({
                kind: "stylelab",
                platform: frozen.platform,
                sliceIds: frozen.sliceIds,
                ...(frozen.workUids.length > 0 ? {workUids: frozen.workUids} : {}),
                includeSampleRows: true,
            });
            if (seq !== stylelabReqSeq) return;
            stylelabLoading.value = false;
            if (res.ok && res.value.stylelabPreview) {
                stylelabPreview.value = res.value.stylelabPreview;
            } else if (!res.ok) {
                stylelabError.value = describeError(res.errorCode);
            }
        }
    }

    async function confirmStyleLabExport(): Promise<void> {
        const frozen = stylelabFrozenCtx.value;
        if (stylelabExporting.value || stylelabLoading.value || stylelabPreview.value === null || frozen === null) return;
        stylelabExporting.value = true;
        const res = await remote.exportStyleLab({
            platforms: [frozen.platform],
            ...(frozen.workUids.length > 0 ? {workUids: [...frozen.workUids]} : {}),
            onlyWithChapters: true,
        });
        stylelabExporting.value = false;
        if (!res.ok) {
            stylelabError.value = describeError(res.errorCode);
            host.notify?.(describeError(res.errorCode), "error");
            return;
        }
        stylelabLastManifest.value = res.value;
    }

    // Markdown 简报与公开数表（CSV / JSON）导出（区分当前所在页与全部命中行，冻结预览上下文防串台）
    async function openExportDialog(
        kind: "markdown_brief" | "csv_table" | "json_table",
        workUids?: readonly string[],
        studyKeyOverride?: string,
    ): Promise<void> {
        exportKind.value = kind;
        exportScope.value = "current_page";
        exportWorkUids.value = workUids ? [...workUids] : [];
        exportStudyKey.value = studyKeyOverride;
        exportPreview.value = null;
        exportError.value = null;
        exportPreviewFrozenCtx.value = null;
        activeDialog.value = "export";
        await refreshExportPreview();
    }

    async function setExportKind(next: "markdown_brief" | "csv_table" | "json_table"): Promise<void> {
        if (exportKind.value === next && exportPreview.value !== null) return;
        exportKind.value = next;
        await refreshExportPreview();
    }

    async function setExportScope(next: "current_page" | "all_matched"): Promise<void> {
        if (exportScope.value === next && exportPreview.value !== null) return;
        exportScope.value = next;
        await refreshExportPreview();
    }

    async function refreshExportPreview(): Promise<void> {
        const seq = ++exportReqSeq;
        exportPreview.value = null;
        exportError.value = null;
        exportPreviewFrozenCtx.value = null;
        exportLoading.value = true;

        const frozen = {
            platform: selectedPlatform.value,
            snapshotDate: currentSnapshotDate.value ?? "latest",
            sliceIds: [...(overviewData.value?.sliceContext.sliceIds ?? [])],
            kind: exportKind.value,
            scope: exportScope.value,
        };
        // current_page 保留当前页真实游标（不再硬编码 null 覆写回第 1 页）
        const activeBoardQuery = buildBoardWorksQuery(
            frozen.scope === "all_matched" ? null : undefined,
        );

        const res = await remote.previewExportOrBrief({
            kind: frozen.kind,
            platform: frozen.platform,
            sliceIds: frozen.sliceIds,
            ...(exportWorkUids.value.length > 0 ? {workUids: [...exportWorkUids.value]} : {}),
            ...(exportStudyKey.value !== undefined ? {studyKey: exportStudyKey.value} : {}),
            exportScope: frozen.scope,
            boardQuery: activeBoardQuery,
        });
        if (seq !== exportReqSeq) return;
        exportLoading.value = false;
        if (!res.ok) {
            exportError.value = describeError(res.errorCode);
            host.notify?.(describeError(res.errorCode), "error");
            return;
        }
        exportPreview.value = res.value;
        exportPreviewFrozenCtx.value = frozen;
    }

    async function copyExportContent(): Promise<boolean> {
        if (exportLoading.value || exportPreviewFrozenCtx.value === null) return false;
        const text = exportPreview.value?.contentText ?? "";
        if (text === "") return false;
        if (host.copyText) {
            return host.copyText(text);
        }
        return false;
    }

    function downloadExportContent(): void {
        const frozen = exportPreviewFrozenCtx.value;
        if (exportLoading.value || frozen === null) return;
        const text = exportPreview.value?.contentText ?? "";
        if (text === "") return;
        const ext = frozen.kind === "markdown_brief"
            ? "md"
            : frozen.kind === "csv_table"
                ? "csv"
                : "json";
        const mime = frozen.kind === "markdown_brief"
            ? "text/markdown;charset=utf-8"
            : frozen.kind === "csv_table"
                ? "text/csv;charset=utf-8"
                : "application/json;charset=utf-8";
        host.downloadTextFile?.(`radar-${frozen.platform}-${frozen.snapshotDate}.${ext}`, text, mime);
    }

    // 存储、定时直采与两阶段清理
    async function openStorageDialog(): Promise<void> {
        activeDialog.value = "storage";
        storageLoading.value = true;
        ++cleanupReqSeq;
        cleanupPreviewLoading.value = false;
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
            host.notify?.(describeError(res.errorCode), "error");
        }
    }

    function setCleanupCutoffDate(nextDate: string): void {
        if (cleanupCutoffDate.value === nextDate) return;
        ++cleanupReqSeq;
        cleanupPreviewLoading.value = false;
        cleanupPreview.value = null;
        cleanupCutoffDate.value = nextDate;
    }

    async function runCleanupPreview(): Promise<void> {
        const requestedDate = cleanupCutoffDate.value;
        if (!/^\d{4}-\d{2}-\d{2}$/u.test(requestedDate)) return;
        const seq = ++cleanupReqSeq;
        cleanupPreview.value = null;
        cleanupPreviewLoading.value = true;
        const res = await remote.previewCleanup(requestedDate);
        if (seq !== cleanupReqSeq) return;
        cleanupPreviewLoading.value = false;
        if (res.ok && cleanupCutoffDate.value === requestedDate && res.value.cutoffDate === requestedDate) {
            cleanupPreview.value = res.value;
        } else if (!res.ok) {
            cleanupPreview.value = null;
            host.notify?.(describeError(res.errorCode), "error");
        }
    }

    async function confirmExecuteCleanup(): Promise<void> {
        const preview = cleanupPreview.value;
        if (
            preview === null ||
            cleanupPreviewLoading.value ||
            cleanupExecuting.value ||
            preview.cutoffDate !== cleanupCutoffDate.value
        ) {
            return;
        }
        cleanupExecuting.value = true;
        const res = await remote.executeCleanup(preview.cutoffDate);
        cleanupExecuting.value = false;
        if (!res.ok) {
            host.notify?.(describeError(res.errorCode), "error");
            return;
        }
        cleanupPreview.value = null;
        const storageRes = await remote.getStorageStatus();
        if (storageRes.ok) storageBreakdown.value = storageRes.value;
        await loadOverview({preserveSelectedWork: true});
    }

    // 零竞品污染「＋ 以此赛道立项开书」交接（私密手记绝不进公开简介，防旧包串台，保留手选主类并联动胶囊）
    function computeGenesisInputSignature(): string {
        const sliceIds = overviewData.value?.sliceContext.sliceIds ?? [];
        return JSON.stringify({
            platform: genesisDraft.sourcePlatform,
            category: genesisDraft.sourceCategory,
            subCategory: genesisDraft.sourceSubCategory,
            tags: genesisDraft.sourceTags,
            genderChannel: genderChannel.value,
            sliceIds,
            note: genesisDraft.authorDirectionNote.trim(),
            refs: genesisDraft.referenceWorkUids,
            principles: genesisDraft.checkedAiPrinciples,
        });
    }

    function selectGenesisMainGenre(genre: ContractV1MainGenre | null): void {
        genesisUserPickedMainGenre.value = true;
        genesisDraft.selectedMainGenre = genre;
        const baseCapsules = genesisDraft.selectedCapsules.length > 0
            ? genesisDraft.selectedCapsules
            : (genesisPackage.value?.prefillDraft.subGenreCapsules ?? []);
        genesisDraft.selectedCapsules = filterCompatibleCapsulesForGenre(genre, baseCapsules);
    }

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
        const forbiddenTitles: string[] = [];
        for (const rw of refWorks) {
            if (rw.title.trim() !== "") forbiddenTitles.push(rw.title.trim());
        }
        if (dossierData.value?.latestLiveTitle) {
            forbiddenTitles.push(dossierData.value.latestLiveTitle);
        }
        for (const ft of dosWork?.formerTitles ?? []) {
            if (ft.title.trim() !== "") forbiddenTitles.push(ft.title.trim());
        }

        // 重开弹窗立即清空旧交接包与手选标志，严防后续请求失败时复用上一次的旧包
        ++genesisReqSeq;
        genesisPackage.value = null;
        genesisPackageSignature.value = null;
        genesisError.value = null;
        genesisUserPickedMainGenre.value = false;

        genesisDraft.sourcePlatform = selectedPlatform.value;
        genesisDraft.sourceCategory = mainCat || message("dialogs.genesisGeneralCategory");
        genesisDraft.sourceSubCategory = subCat;
        genesisDraft.sourceTags = tags;
        genesisDraft.referenceWorkUids = refWorks.map((w) => w.workUid).slice(0, 4);
        genesisDraft.forbiddenCompetitorTitles = [...new Set(forbiddenTitles)];
        genesisDraft.selectedMainGenre = null;
        genesisDraft.selectedCapsules = [];
        // 严禁预填任何对标竞品书名或拷贝竞品简介！私密方向手记与公开简介分别独立留空
        genesisDraft.newBookTitle = "";
        genesisDraft.authorDirectionNote = "";
        genesisDraft.publicDescription = "";
        genesisDraft.checkedAiPrinciples = [];

        activeDialog.value = "genesis";
        await refreshGenesisHandoffPackage();
    }

    async function refreshGenesisHandoffPackage(): Promise<boolean> {
        const seq = ++genesisReqSeq;
        const inputSig = computeGenesisInputSignature();
        genesisLoading.value = true;
        genesisError.value = null;
        genesisPackageSignature.value = null;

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
        if (seq !== genesisReqSeq) return false;
        genesisLoading.value = false;
        if (!res.ok) {
            genesisPackage.value = null;
            genesisPackageSignature.value = null;
            genesisError.value = describeError(res.errorCode);
            host.notify?.(describeError(res.errorCode), "error");
            return false;
        }
        genesisPackage.value = res.value;
        genesisPackageSignature.value = inputSig;

        // 仅在首次尚未选定主类时应用高置信度默认值；任何已选定主类（无论 UI 手选或外部赋值）绝不被后续刷新覆写或清空
        if (!genesisUserPickedMainGenre.value && genesisDraft.selectedMainGenre === null) {
            if (res.value.genesisMapping.confidence === "high" && res.value.genesisMapping.recommendedGenre !== null) {
                genesisDraft.selectedMainGenre = res.value.genesisMapping.recommendedGenre;
            } else {
                genesisDraft.selectedMainGenre = null;
            }
            genesisDraft.selectedCapsules = filterCompatibleCapsulesForGenre(
                genesisDraft.selectedMainGenre,
                res.value.prefillDraft.subGenreCapsules,
            );
        } else {
            genesisDraft.selectedCapsules = filterCompatibleCapsulesForGenre(
                genesisDraft.selectedMainGenre,
                res.value.prefillDraft.subGenreCapsules,
            );
        }
        return true;
    }

    function containsForbiddenCompetitorTitle(text: string): boolean {
        const trimmed = text.trim();
        if (trimmed === "") return false;
        return genesisDraft.forbiddenCompetitorTitles.some((t) => t.trim() !== "" && trimmed.includes(t.trim()));
    }

    async function submitGenesisCreateProject(): Promise<boolean> {
        const title = genesisDraft.newBookTitle.trim();
        if (title === "" || genesisSubmitting.value) return false;
        if (genesisDraft.selectedMainGenre === null) {
            host.notify?.(message("dialogs.genesisPickGenreToCreate"), "warning");
            return false;
        }
        // 阻断标题或公开作品简介中混入对标竞品书名
        if (containsForbiddenCompetitorTitle(title)) {
            host.notify?.(message("dialogs.genesisTitleHasCompetitor"), "warning");
            return false;
        }
        const publicDesc = genesisDraft.publicDescription.trim();
        if (containsForbiddenCompetitorTitle(publicDesc)) {
            host.notify?.(message("dialogs.genesisDescHasCompetitor"), "warning");
            return false;
        }

        genesisSubmitting.value = true;
        const refreshedOk = await refreshGenesisHandoffPackage();
        const pkg = genesisPackage.value;
        const currentSig = computeGenesisInputSignature();
        if (!refreshedOk || pkg === null || genesisPackageSignature.value !== currentSig) {
            genesisSubmitting.value = false;
            return false;
        }
        if (!host.createProjectWithGenesisNotes) {
            genesisSubmitting.value = false;
            if (host.copyText) {
                await host.copyText(genesisDraft.authorDirectionNote || genesisDraft.sourceCategory);
            }
            return false;
        }
        // 关键隐私边界：authorDirectionNote 仅随 pkg.notesSplit.privateNotes 进入 notes-private.json，绝不写入公开作品简介 description！
        const created = await host.createProjectWithGenesisNotes({
            title,
            description: publicDesc,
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
        if (genesisDraft.selectedMainGenre === null) {
            host.notify?.(message("dialogs.genesisPickGenreToSync"), "warning");
            return false;
        }
        genesisSubmitting.value = true;
        const refreshedOk = await refreshGenesisHandoffPackage();
        const pkg = genesisPackage.value;
        const currentSig = computeGenesisInputSignature();
        if (!refreshedOk || pkg === null || genesisPackageSignature.value !== currentSig) {
            genesisSubmitting.value = false;
            return false;
        }
        if (!host.syncOpeningDraft) {
            genesisSubmitting.value = false;
            if (host.copyText) {
                await host.copyText(pkg.prefillDraft.seedNote);
            }
            return false;
        }
        // 关键分流边界：向开书草稿仅传递服务端已剥离竞品书名与书名号后的 pkg.prefillDraft.seedNote，且兼容胶囊随最终选定主类过滤
        const compatibleCapsules = filterCompatibleCapsulesForGenre(
            genesisDraft.selectedMainGenre,
            genesisDraft.selectedCapsules,
        );
        const res = await host.syncOpeningDraft({
            recommendedGenre: genesisDraft.selectedMainGenre,
            subGenreCapsules: compatibleCapsules,
            seedNote: pkg.prefillDraft.seedNote,
        });
        genesisSubmitting.value = false;
        if (!res.ok) {
            if (res.unavailable && host.copyText) {
                await host.copyText(pkg.prefillDraft.seedNote);
            }
            genesisError.value = describeError(res.message);
            host.notify?.(genesisError.value, "warning");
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
            lines.push(message("dialogs.agentPromptWork", {title: work.title}));
        } else {
            if (filter.mainCategory !== "") lines.push(`focusCategory: ${filter.mainCategory}`);
            lines.push(message("dialogs.agentPromptTrack"));
        }

        agentPreviewMeta.value = {
            platform: selectedPlatform.value,
            sliceIds,
            workUid: work?.workUid ?? null,
            workTitle: work?.title ?? null,
        };
        agentPreviewPrompt.value = lines.join("\n");
        agentSendError.value = null;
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
        agentSendError.value = null;
        const res = await host.sendToAgentSession(agentPreviewPrompt.value);
        agentSending.value = false;
        if (!res.ok) {
            const needsModel = MODEL_SETUP_CODES.has(res.message);
            agentSendError.value = {
                needsModel,
                text: needsModel ? message("dialogs.agentNeedsModel") : message("dialogs.agentSendFailed", {reason: res.message}),
            };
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
        explicitSliceIds,
        lastCollectFailureReason,
        initialLoading,
        pageLoading,
        fatalError,
        statusMessage,
        overviewData,
        worksPage,
        hasNewerSlicesBanner,
        sliceExpiredBanner,
        isExcerptView,
        channelPopoverOpen,
        channelStatusReport,
        recoverableFailedItems,
        collectingBoards,
        collectPercent,
        collectCancelling,
        dossierError,
        agentSendError,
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
        isPlatformUncollected,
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
        paraError,
        paraContext,
        dossierActiveTab,
        samplingPreviewLoading,
        samplingPreview,
        samplingInProgress,
        samplingCancelling,
        samplingProgressText,
        samplingResultNotice,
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
        stylelabError,
        stylelabFrozenCtx,
        stylelabPreview,
        stylelabLastManifest,
        exportKind,
        exportScope,
        exportLoading,
        exportError,
        exportPreviewFrozenCtx,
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
        genesisError,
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
        exitExcerptSliceView,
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
        cancelCollect,
        describeError,
        copyText: async (text: string): Promise<boolean> => (await host.copyText?.(text)) ?? false,
        applyPreferences,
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
        setExportKind,
        setExportScope,
        refreshExportPreview,
        copyExportContent,
        downloadExportContent,
        openStorageDialog,
        saveDirectSchedule,
        setCleanupCutoffDate,
        runCleanupPreview,
        confirmExecuteCleanup,
        selectGenesisMainGenre,
        openGenesisDialog,
        refreshGenesisHandoffPackage,
        submitGenesisCreateProject,
        submitGenesisSyncOpeningDraft,
        openAgentDeepDiveDialog,
        confirmSendToAgent,
    });
}

export type RadarDashboardController = ReturnType<typeof createRadarDashboardController>;
