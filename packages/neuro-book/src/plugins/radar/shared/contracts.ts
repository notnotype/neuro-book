/**
 * `nbook.radar` 对外公开的跨运行位置合同（docs/specs/radar/data-layer.md、content-comments-and-corpus.md、
 * analytics-and-tools.md、dashboard-ui.md）：
 * - 数据源扩展贡献点 `radar.sources`（由叶子模块 `./point` 定义并随 `@notnotype/nb-plugin-sdk/radar` 公开）；
 * - 8 个「五读三写」Agent / Bot / MCP 标准工具 ID `nbook.radar.*` 与 `/radar` 扩展 ID；
 * - 看板与状态浮层命令 ID（`nbook.radar.open`、`nbook.radar.open-run-status`）；
 * - 服务端进程内服务键 `radarServiceKey` 与窗口 `< 1 MiB` 有界远程服务合同 `nbook.radar/radar`（版本 1，含 `slicesUpdated` 事件）。
 *
 * 本文件在服务端与浏览器两侧共享，仅从 `@notnotype/nb-radar/contracts`（纯 TypeBox 中立子路径）导入。
 */

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import {
    BoardCoverageKindSchema,
    BoardKindSchema,
    BoardSliceSchema,
    BoardWorksPageQuerySchema,
    BoardWorksPageResponseSchema,
    BookOpeningHandoffInputSchema,
    BookOpeningHandoffPackageSchema,
    ChapterParagraphContextQuerySchema,
    ChapterParagraphContextResponseSchema,
    ChapterSamplingPreviewSchema,
    CleanupPreviewResponseSchema,
    DashboardOverviewQuerySchema,
    DashboardOverviewResponseSchema,
    DirectScheduleConfigSchema,
    ExportOrBriefPreviewQuerySchema,
    ExportOrBriefPreviewResponseSchema,
    GenderChannelSchema,
    HotParagraphItemSchema,
    ManualSnapshotPreviewInputSchema,
    ManualSnapshotPreviewResponseSchema,
    NormalizedWorkSchema,
    NullableString,
    OpeningTriptychQuerySchema,
    OpeningTriptychResponseSchema,
    PlatformIdSchema,
    PlatformOverviewReportSchema,
    RADAR_ERROR_CODES,
    RadarRunRecordSchema,
    RadarStatusReportSchema,
    SampledWorkItemSchema,
    SampleWorksFilterSchema,
    SavedFilterSchema,
    StorageBreakdownSchema,
    StudyNoteRecordSchema,
    StudyNoteTagSchema,
    StyleLabManifestSchema,
    WorkDossierQuerySchema,
    WorkDossierResponseSchema,
    WorkTimelineReportSchema,
} from "@notnotype/nb-radar/contracts";
import type {
    BoardCoverageKind,
    BoardKind,
    BoardSlice,
    BoardWorkRowView,
    BoardWorksPageQuery,
    BoardWorksPageResponse,
    BookOpeningHandoffInput,
    BookOpeningHandoffPackage,
    CdpFourStateStatus,
    ChapterParagraphContextQuery,
    ChapterParagraphContextResponse,
    ChapterSamplingPreview,
    CleanupPreviewResponse,
    DashboardOverviewQuery,
    DashboardOverviewResponse,
    DashboardSliceContext,
    DirectScheduleConfig,
    ExportOrBriefPreviewQuery,
    ExportOrBriefPreviewResponse,
    GenderChannel,
    HotParagraphItem,
    ManualSnapshotPreviewInput,
    ManualSnapshotPreviewResponse,
    MetricDescriptor,
    NormalizedWork,
    OpeningTriptychQuery,
    OpeningTriptychResponse,
    PlatformCapabilities,
    PlatformId,
    PlatformOverviewReport,
    ProviderContext,
    RadarBoardDescriptor,
    RadarErrorCode,
    RadarRunRecord,
    RadarSourceDeclaration,
    RadarSourceProvider,
    RadarStatusReport,
    ReasonCode,
    SampledWorkItem,
    SampleSortBy,
    SampleStratum,
    SampleWorksFilter,
    SavedFilter,
    StorageBreakdown,
    StudyNoteRecord,
    StudyNoteTag,
    StyleLabManifest,
    StyleLabPreviewResponse,
    TextEvidenceRef,
    WorkDossierQuery,
    WorkDossierResponse,
    WorkTimelineReport,
} from "@notnotype/nb-radar/contracts";
import {Type} from "typebox";
import type {Static} from "typebox";

import {
    isValidRadarSourceDeclaration,
    RADAR_SOURCES_POINT,
    RadarSourceDeclarationSchema,
    radarSourcesPoint,
} from "./point";
import {RADAR_PLUGIN_ID, RADAR_SETTINGS_SECTION, RADAR_SETTINGS_SECTION_DECLARATION, radarSettings} from "./settings";

export {
    isValidRadarSourceDeclaration,
    RADAR_ERROR_CODES,
    RADAR_PLUGIN_ID,
    RADAR_SETTINGS_SECTION,
    RADAR_SETTINGS_SECTION_DECLARATION,
    RADAR_SOURCES_POINT,
    radarSettings,
    RadarSourceDeclarationSchema,
    radarSourcesPoint,
};
export type {
    BoardCoverageKind,
    BoardKind,
    BoardSlice,
    BoardWorkRowView,
    BoardWorksPageQuery,
    BoardWorksPageResponse,
    BookOpeningHandoffInput,
    BookOpeningHandoffPackage,
    CdpFourStateStatus,
    ChapterParagraphContextQuery,
    ChapterParagraphContextResponse,
    ChapterSamplingPreview,
    CleanupPreviewResponse,
    DashboardOverviewQuery,
    DashboardOverviewResponse,
    DashboardSliceContext,
    DirectScheduleConfig,
    ExportOrBriefPreviewQuery,
    ExportOrBriefPreviewResponse,
    GenderChannel,
    HotParagraphItem,
    ManualSnapshotPreviewInput,
    ManualSnapshotPreviewResponse,
    MetricDescriptor,
    NormalizedWork,
    OpeningTriptychQuery,
    OpeningTriptychResponse,
    PlatformCapabilities,
    PlatformId,
    PlatformOverviewReport,
    ProviderContext,
    RadarBoardDescriptor,
    RadarErrorCode,
    RadarRunRecord,
    RadarSourceDeclaration,
    RadarSourceProvider,
    RadarStatusReport,
    ReasonCode,
    SampledWorkItem,
    SampleSortBy,
    SampleStratum,
    SampleWorksFilter,
    SavedFilter,
    StorageBreakdown,
    StudyNoteRecord,
    StudyNoteTag,
    StyleLabManifest,
    StyleLabPreviewResponse,
    TextEvidenceRef,
    WorkDossierQuery,
    WorkDossierResponse,
    WorkTimelineReport,
};

/** 看板视图、侧栏容器、独立页、叠层、立项便签初始化段与状态浮层命令 ID（遵守 `workbench.commands` 全小写 kebab-case 三段式规范）。 */
export const RADAR_DASHBOARD_VIEW_ID = "nbook.radar.dashboard";
export const RADAR_VIEW_CONTAINER = "nbook.radar.container";
export const RADAR_SIDEBAR_VIEW_ID = "nbook.radar.navigator";
export const RADAR_OVERLAY_ID = "nbook.radar.overlay";
export const RADAR_STANDALONE_PATH = "/radar";
export const RADAR_GENESIS_NOTES_SECTION_ID = "nbook.radar.genesis-notes";
export const RADAR_OPEN_COMMAND = "nbook.radar.open";
export const RADAR_OPEN_RUN_STATUS_COMMAND = "nbook.radar.open-run-status";

/** 提供 `/radar` 快捷斜杠命令的 `agent.extensions` 扩展 ID（市场分析方法论由 `builtin.radar-market-analyst` Skill 承载）。 */
export const RADAR_MARKET_ANALYST_EXTENSION = "nbook.radar.market-analyst";
export const RADAR_BUILTIN_SKILL_ID = "builtin.radar-market-analyst";

/** 8 个「五读三写」标准 Agent / Bot / MCP 工具 ID（radar.analytics 输出 7）。 */
export const RADAR_STATUS_TOOL = "nbook.radar.status";
export const RADAR_OVERVIEW_TOOL = "nbook.radar.overview";
export const RADAR_SAMPLE_WORKS_TOOL = "nbook.radar.sample_works";
export const RADAR_WORK_TIMELINE_TOOL = "nbook.radar.work_timeline";
export const RADAR_HOT_PARAGRAPHS_TOOL = "nbook.radar.hot_paragraphs";
export const RADAR_COLLECT_TOOL = "nbook.radar.collect";
export const RADAR_COLLECT_CHAPTERS_TOOL = "nbook.radar.collect_chapters";
export const RADAR_EXPORT_STYLELAB_TOOL = "nbook.radar.export_stylelab";

export const RADAR_READ_TOOL_IDS = [
    RADAR_STATUS_TOOL,
    RADAR_OVERVIEW_TOOL,
    RADAR_SAMPLE_WORKS_TOOL,
    RADAR_WORK_TIMELINE_TOOL,
    RADAR_HOT_PARAGRAPHS_TOOL,
] as const;

export const RADAR_WRITE_TOOL_IDS = [
    RADAR_COLLECT_TOOL,
    RADAR_COLLECT_CHAPTERS_TOOL,
    RADAR_EXPORT_STYLELAB_TOOL,
] as const;

export const RADAR_TOOL_IDS = [
    ...RADAR_READ_TOOL_IDS,
    ...RADAR_WRITE_TOOL_IDS,
] as const;

export const StatusQueryInputSchema = Type.Object({
    platform: Type.Optional(PlatformIdSchema),
    operationKey: Type.Optional(Type.String({minLength: 8, maxLength: 64})),
    includeDescriptors: Type.Optional(Type.Boolean()),
    includeStorage: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type StatusQueryInput = Static<typeof StatusQueryInputSchema>;

export const CollectBoardsInputSchema = Type.Object({
    platforms: Type.Optional(Type.Array(PlatformIdSchema, {minItems: 1})),
    boardIds: Type.Optional(Type.Array(Type.String({minLength: 3}), {minItems: 1})),
    boardKinds: Type.Optional(Type.Array(BoardKindSchema, {minItems: 1})),
    categories: Type.Optional(Type.Array(Type.String({minLength: 1}))),
    maxBoards: Type.Optional(Type.Integer({minimum: 1, maximum: 100})),
    snapshotDate: Type.Optional(Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"})),
    allowCdp: Type.Optional(Type.Boolean()),
    unattended: Type.Optional(Type.Boolean()),
    requireFullMetrics: Type.Optional(Type.Boolean()),
    maxCategoriesPerBoard: Type.Optional(Type.Integer({minimum: 1, maximum: 50})),
    limitPerCategory: Type.Optional(Type.Integer({minimum: 1, maximum: 100})),
    libraryPages: Type.Optional(Type.Integer({minimum: 1, maximum: 10})),
    operationKey: Type.Optional(Type.String({pattern: "^[A-Za-z0-9_-]{8,64}$"})),
}, {additionalProperties: false});
export type CollectBoardsInput = Static<typeof CollectBoardsInputSchema>;

export const RetryFailedRunItemsInputSchema = Type.Object({
    runId: Type.String({minLength: 3, maxLength: 128}),
    allowCdp: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type RetryFailedRunItemsInput = Static<typeof RetryFailedRunItemsInputSchema>;

export const PreviewChapterSamplingInputSchema = Type.Object({
    workUid: Type.String({minLength: 3}),
    requestedNarrativeCount: Type.Optional(Type.Integer({minimum: 1, maximum: 50})),
    includeVip: Type.Optional(Type.Boolean()),
    allowFetchToc: Type.Optional(Type.Boolean()),
    allowCdp: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type PreviewChapterSamplingInput = Static<typeof PreviewChapterSamplingInputSchema>;

export const CollectChaptersInputSchema = Type.Object({
    workUid: Type.String({minLength: 3}),
    startChapter: Type.Optional(Type.Integer({minimum: 1})),
    endChapter: Type.Optional(Type.Integer({minimum: 1})),
    chapterIds: Type.Optional(Type.Array(Type.String({minLength: 1}), {minItems: 1, maxItems: 50})),
    includeVip: Type.Optional(Type.Boolean()),
    includeComments: Type.Optional(Type.Boolean()),
    includeBookReviews: Type.Optional(Type.Boolean()),
    allowCdp: Type.Optional(Type.Boolean()),
    unattended: Type.Optional(Type.Boolean()),
    operationKey: Type.Optional(Type.String({pattern: "^[A-Za-z0-9_-]{8,64}$"})),
}, {additionalProperties: false});
export type CollectChaptersInput = Static<typeof CollectChaptersInputSchema>;

export const CollectChaptersOutputSchema = Type.Object({
    workUid: Type.String(),
    collectedChapters: Type.Integer({minimum: 0}),
    skippedChapters: Type.Array(Type.Object({
        chapterId: Type.String(),
        code: Type.Union([Type.String(), Type.Null()]),
        message: Type.String(),
    }, {additionalProperties: false})),
    collectedParagraphStats: Type.Integer({minimum: 0}),
    collectedBookReviews: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type CollectChaptersOutput = Static<typeof CollectChaptersOutputSchema>;

export const CommitManualSnapshotInputSchema = Type.Object({
    rawContent: Type.String({minLength: 1}),
    platform: PlatformIdSchema,
    boardId: Type.String({minLength: 3}),
    genderChannel: GenderChannelSchema,
    snapshotDate: Type.Optional(Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"})),
    timezone: Type.Optional(Type.String()),
    coverageKind: Type.Optional(BoardCoverageKindSchema),
    primaryMetricKey: Type.Optional(NullableString),
    previewToken: Type.Optional(Type.String()),
}, {additionalProperties: false});
export type CommitManualSnapshotRpcInput = Static<typeof CommitManualSnapshotInputSchema>;

export const CommitManualSnapshotOutputSchema = Type.Object({
    run: RadarRunRecordSchema,
    slice: BoardSliceSchema,
}, {additionalProperties: false});
export type CommitManualSnapshotRpcOutput = Static<typeof CommitManualSnapshotOutputSchema>;

export const ManualImportInputSchema = Type.Object({
    rawContent: Type.String({minLength: 1}),
    platform: Type.Optional(PlatformIdSchema),
    boardId: Type.Optional(Type.String({minLength: 3})),
    snapshotDate: Type.Optional(Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"})),
    timezone: Type.Optional(Type.String()),
    genderChannel: Type.Optional(GenderChannelSchema),
    coverageKind: Type.Optional(BoardCoverageKindSchema),
    primaryMetricKey: Type.Optional(NullableString),
}, {additionalProperties: false});
export type ManualImportInput = Static<typeof ManualImportInputSchema>;

export const OverviewQueryInputSchema = Type.Object({
    platform: PlatformIdSchema,
    snapshotDate: Type.Optional(Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"})),
    sliceIds: Type.Optional(Type.Array(Type.String())),
    boardId: Type.Optional(Type.String()),
    newBookBoardId: Type.Optional(Type.String()),
    genderChannel: Type.Optional(GenderChannelSchema),
    categoryKeyword: Type.Optional(Type.String()),
    metricGroup: Type.Optional(Type.String({minLength: 1})),
    compareDays: Type.Optional(Type.Integer({minimum: 1, maximum: 365})),
    excludeNonfiction: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type OverviewQueryInput = Static<typeof OverviewQueryInputSchema>;

export const MultiOverviewQueryInputSchema = Type.Object({
    platforms: Type.Array(PlatformIdSchema, {minItems: 1, maxItems: 8}),
    snapshotDate: Type.Optional(Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"})),
    genderChannel: Type.Optional(GenderChannelSchema),
    categoryKeyword: Type.Optional(Type.String()),
    compareDays: Type.Optional(Type.Integer({minimum: 1, maximum: 365})),
    excludeNonfiction: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type MultiOverviewQueryInput = Static<typeof MultiOverviewQueryInputSchema>;

export const WorkTimelineQueryInputSchema = Type.Object({
    workUid: Type.String({minLength: 3}),
    days: Type.Optional(Type.Integer({minimum: 1, maximum: 365})),
    includeReviews: Type.Optional(Type.Boolean()),
    compareWorkUids: Type.Optional(Type.Array(Type.String({minLength: 3}), {maxItems: 3})),
}, {additionalProperties: false});
export type WorkTimelineQueryInput = Static<typeof WorkTimelineQueryInputSchema>;

export const HotParagraphsQueryInputSchema = Type.Object({
    workUid: Type.String({minLength: 3}),
    topK: Type.Optional(Type.Integer({minimum: 1, maximum: 10})),
    startChapter: Type.Optional(Type.Integer({minimum: 1})),
    endChapter: Type.Optional(Type.Integer({minimum: 1})),
}, {additionalProperties: false});
export type HotParagraphsQueryInput = Static<typeof HotParagraphsQueryInputSchema>;

export const ExportStyleLabInputSchema = Type.Object({
    platforms: Type.Optional(Type.Array(PlatformIdSchema)),
    workUids: Type.Optional(Type.Array(Type.String({minLength: 3}))),
    onlyWithChapters: Type.Optional(Type.Boolean()),
    outDir: Type.Optional(Type.String({minLength: 1})),
    operationKey: Type.Optional(Type.String({pattern: "^[A-Za-z0-9_-]{8,64}$"})),
}, {additionalProperties: false});
export type ExportStyleLabInput = Static<typeof ExportStyleLabInputSchema>;

export const OpenDedicatedLoginInputSchema = Type.Object({
    platform: Type.Optional(PlatformIdSchema),
    loginUrl: Type.Optional(Type.String({minLength: 8, maxLength: 500})),
}, {additionalProperties: false});
export type OpenDedicatedLoginInput = Static<typeof OpenDedicatedLoginInputSchema>;

export const OpenDedicatedLoginOutputSchema = Type.Object({
    endpoint: Type.String(),
    targetId: Type.String(),
    url: Type.String(),
}, {additionalProperties: false});
export type OpenDedicatedLoginOutput = Static<typeof OpenDedicatedLoginOutputSchema>;

export const SetWorkStarredInputSchema = Type.Object({
    workUid: Type.String({minLength: 3}),
    starred: Type.Boolean(),
    watchNote: Type.Optional(NullableString),
    baselineSliceId: Type.Optional(NullableString),
    candidateSliceIds: Type.Optional(Type.Array(Type.String())),
}, {additionalProperties: false});
export type SetWorkStarredInput = Static<typeof SetWorkStarredInputSchema>;

export const SaveFilterInputSchema = Type.Object({
    filterId: Type.Optional(Type.String({minLength: 1, maxLength: 80})),
    name: Type.String({minLength: 1, maxLength: 80}),
    platform: PlatformIdSchema,
    genderChannel: GenderChannelSchema,
    boardScope: Type.String(),
    filterRuleVersion: Type.Optional(Type.Integer({minimum: 1})),
    criteriaJson: Type.Record(Type.String(), Type.Unknown()),
    lastSeenSliceId: Type.Optional(NullableString),
}, {additionalProperties: false});
export type SaveFilterInput = Static<typeof SaveFilterInputSchema>;

export const SaveStudyNoteInputSchema = Type.Object({
    noteId: Type.Optional(Type.String({minLength: 1, maxLength: 80})),
    studyKey: Type.String({minLength: 1, maxLength: 200}),
    workUid: Type.Optional(NullableString),
    tag: StudyNoteTagSchema,
    bodyText: Type.String({maxLength: 4000}),
    lockedSliceIds: Type.Optional(Type.Array(Type.String())),
}, {additionalProperties: false});
export type SaveStudyNoteInput = Static<typeof SaveStudyNoteInputSchema>;

export const CleanupExecutionOutputSchema = Type.Object({
    deletedSlices: Type.Integer({minimum: 0}),
    deletedWorks: Type.Integer({minimum: 0}),
    deletedChapters: Type.Integer({minimum: 0}),
    vacuumedPages: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type CleanupExecutionOutput = Static<typeof CleanupExecutionOutputSchema>;

export const ConfigureDirectScheduleInputSchema = Type.Object({
    scheduleId: Type.Optional(Type.String({minLength: 1, maxLength: 64})),
    enabled: Type.Optional(Type.Boolean()),
    dailyHour: Type.Optional(Type.Integer({minimum: 0, maximum: 23})),
    dailyMinute: Type.Optional(Type.Integer({minimum: 0, maximum: 59})),
    timezone: Type.Optional(Type.String({minLength: 1, maxLength: 64})),
    platforms: Type.Optional(Type.Array(PlatformIdSchema)),
    boardIds: Type.Optional(Type.Array(Type.String())),
}, {additionalProperties: false});
export type ConfigureDirectScheduleInput = Static<typeof ConfigureDirectScheduleInputSchema>;

export const SlicesUpdatedEventSchema = Type.Object({
    runId: Type.String(),
    sliceIds: Type.Array(Type.String()),
    platforms: Type.Array(PlatformIdSchema),
}, {additionalProperties: false});
export type SlicesUpdatedEvent = Static<typeof SlicesUpdatedEventSchema>;

export const SamplingProgressEventSchema = Type.Object({
    workUid: Type.String(),
    operationKey: NullableString,
    label: Type.String(),
    percent: Type.Number({minimum: 0, maximum: 100}),
}, {additionalProperties: false});
export type SamplingProgressEvent = Static<typeof SamplingProgressEventSchema>;

/** 榜单采集批次的进度；同一时间只有一个批次在写。 */
export const CollectProgressEventSchema = Type.Object({
    percent: Type.Number({minimum: 0, maximum: 100}),
}, {additionalProperties: false});
export type CollectProgressEvent = Static<typeof CollectProgressEventSchema>;

const EmptyObjectSchema = Type.Object({}, {additionalProperties: false});
const CutoffDateInputSchema = Type.Object({
    cutoffDate: Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"}),
}, {additionalProperties: false});

const RadarRemoteErrorDetail = Type.Object({
    code: Type.String(),
    detail: Type.String(),
}, {additionalProperties: false});

const remoteErrors = {"radar-failed": RadarRemoteErrorDetail} as const;

/**
 * 暴露给浏览器窗口（设置分区与 Phase 2 融合采风看板）的远程服务合同 `nbook.radar/radar`（版本 1）。
 * 四大看板只读查询均在服务端执行单帧 `< 1 MiB` 硬门禁，后台新切片完成经 `slicesUpdated` 事件非打扰通知窗口。
 */
export const radarContract = defineRemoteService({
    id: "nbook.radar/radar",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        // 四大专用看板 `< 1 MiB` 只读查询（radar.dashboard-ui 输入与前置条件 2）
        queryDashboardOverview: {
            input: DashboardOverviewQuerySchema,
            output: DashboardOverviewResponseSchema,
            effect: "read",
            errors: remoteErrors,
        },
        queryBoardWorksPage: {
            input: BoardWorksPageQuerySchema,
            output: BoardWorksPageResponseSchema,
            effect: "read",
            errors: remoteErrors,
        },
        queryWorkDossier: {
            input: WorkDossierQuerySchema,
            output: WorkDossierResponseSchema,
            effect: "read",
            errors: remoteErrors,
        },
        queryChapterParagraphContext: {
            input: ChapterParagraphContextQuerySchema,
            output: ChapterParagraphContextResponseSchema,
            effect: "read",
            errors: remoteErrors,
        },
        queryOpeningTriptych: {
            input: OpeningTriptychQuerySchema,
            output: OpeningTriptychResponseSchema,
            effect: "read",
            errors: remoteErrors,
        },
        previewChapterSampling: {
            input: PreviewChapterSamplingInputSchema,
            output: ChapterSamplingPreviewSchema,
            effect: "read",
            errors: remoteErrors,
        },
        previewExportOrBrief: {
            input: ExportOrBriefPreviewQuerySchema,
            output: ExportOrBriefPreviewResponseSchema,
            effect: "read",
            errors: remoteErrors,
        },
        prepareBookOpeningHandoff: {
            input: BookOpeningHandoffInputSchema,
            output: BookOpeningHandoffPackageSchema,
            effect: "read",
            errors: remoteErrors,
        },
        // 统计与状态只读方法
        status: {
            input: StatusQueryInputSchema,
            output: RadarStatusReportSchema,
            effect: "read",
            errors: remoteErrors,
        },
        overview: {
            input: OverviewQueryInputSchema,
            output: PlatformOverviewReportSchema,
            effect: "read",
            errors: remoteErrors,
        },
        multiOverview: {
            input: MultiOverviewQueryInputSchema,
            output: Type.Array(PlatformOverviewReportSchema),
            effect: "read",
            errors: remoteErrors,
        },
        sampleWorks: {
            input: SampleWorksFilterSchema,
            output: Type.Array(SampledWorkItemSchema),
            effect: "read",
            errors: remoteErrors,
        },
        workTimeline: {
            input: WorkTimelineQueryInputSchema,
            output: WorkTimelineReportSchema,
            effect: "read",
            errors: remoteErrors,
        },
        hotParagraphs: {
            input: HotParagraphsQueryInputSchema,
            output: Type.Array(HotParagraphItemSchema),
            effect: "read",
            errors: remoteErrors,
        },
        getStorageStatus: {
            input: EmptyObjectSchema,
            output: StorageBreakdownSchema,
            effect: "read",
            errors: remoteErrors,
        },
        previewCleanup: {
            input: CutoffDateInputSchema,
            output: CleanupPreviewResponseSchema,
            effect: "read",
            errors: remoteErrors,
        },
        // Mode C 第一步零写库预演
        previewManualSnapshot: {
            input: ManualSnapshotPreviewInputSchema,
            output: ManualSnapshotPreviewResponseSchema,
            effect: "read",
            errors: remoteErrors,
        },
        // 显式写入与采集动作
        commitManualSnapshot: {
            input: CommitManualSnapshotInputSchema,
            output: CommitManualSnapshotOutputSchema,
            effect: "write",
            errors: remoteErrors,
        },
        importManual: {
            input: ManualImportInputSchema,
            output: RadarRunRecordSchema,
            effect: "write",
            errors: remoteErrors,
        },
        collect: {
            input: CollectBoardsInputSchema,
            output: RadarRunRecordSchema,
            effect: "write",
            errors: remoteErrors,
        },
        retryFailedRunItems: {
            input: RetryFailedRunItemsInputSchema,
            output: RadarRunRecordSchema,
            effect: "write",
            errors: remoteErrors,
        },
        collectChapters: {
            input: CollectChaptersInputSchema,
            output: CollectChaptersOutputSchema,
            effect: "write",
            errors: remoteErrors,
        },
        openDedicatedLoginWindow: {
            input: OpenDedicatedLoginInputSchema,
            output: OpenDedicatedLoginOutputSchema,
            effect: "write",
            errors: remoteErrors,
        },
        confirmExternalCdpTarget: {
            input: EmptyObjectSchema,
            output: Type.Object({confirmed: Type.Boolean(), browserVersion: NullableString}, {additionalProperties: false}),
            effect: "write",
            errors: remoteErrors,
        },
        setWorkStarred: {
            input: SetWorkStarredInputSchema,
            output: NormalizedWorkSchema,
            effect: "write",
            errors: remoteErrors,
        },
        saveFilter: {
            input: SaveFilterInputSchema,
            output: SavedFilterSchema,
            effect: "write",
            errors: remoteErrors,
        },
        deleteSavedFilter: {
            input: Type.Object({filterId: Type.String({minLength: 1})}, {additionalProperties: false}),
            output: Type.Object({deleted: Type.Boolean()}, {additionalProperties: false}),
            effect: "write",
            errors: remoteErrors,
        },
        saveStudyNote: {
            input: SaveStudyNoteInputSchema,
            output: StudyNoteRecordSchema,
            effect: "write",
            errors: remoteErrors,
        },
        executeCleanup: {
            input: CutoffDateInputSchema,
            output: CleanupExecutionOutputSchema,
            effect: "write",
            errors: remoteErrors,
        },
        configureDirectSchedule: {
            input: ConfigureDirectScheduleInputSchema,
            output: DirectScheduleConfigSchema,
            effect: "write",
            errors: remoteErrors,
        },
        exportStyleLab: {
            input: ExportStyleLabInputSchema,
            output: StyleLabManifestSchema,
            effect: "write",
            errors: remoteErrors,
        },
    },
    events: {
        slicesUpdated: {
            filter: EmptyObjectSchema,
            payload: SlicesUpdatedEventSchema,
        },
        samplingProgress: {
            filter: EmptyObjectSchema,
            payload: SamplingProgressEventSchema,
        },
        collectProgress: {
            filter: EmptyObjectSchema,
            payload: CollectProgressEventSchema,
        },
    },
});

/** 服务端同进程插件与 Agent 工具集消费的扫榜服务接口。 */
export interface RadarService {
    status(input?: PlatformId | StatusQueryInput, signal?: AbortSignal): Promise<RadarStatusReport>;
    overview(input: OverviewQueryInput): PlatformOverviewReport;
    multiOverview(input: MultiOverviewQueryInput): readonly PlatformOverviewReport[];
    sampleWorks(filter: SampleWorksFilter): readonly SampledWorkItem[];
    workTimeline(workUid: string, options?: number | Omit<WorkTimelineQueryInput, "workUid">): WorkTimelineReport;
    hotParagraphs(workUid: string, options?: number | (Omit<HotParagraphsQueryInput, "workUid"> & {readonly enforceModelBudget?: boolean})): readonly HotParagraphItem[];
    readWorkDossierForTools(workUid: string): WorkDossierResponse;
    queryDashboardOverview(query: DashboardOverviewQuery): Promise<DashboardOverviewResponse>;
    queryBoardWorksPage(query: BoardWorksPageQuery): BoardWorksPageResponse;
    queryWorkDossier(query: WorkDossierQuery): WorkDossierResponse;
    queryChapterParagraphContext(query: ChapterParagraphContextQuery): ChapterParagraphContextResponse;
    queryOpeningTriptych(query: OpeningTriptychQuery): OpeningTriptychResponse;
    previewChapterSampling(input: PreviewChapterSamplingInput, signal?: AbortSignal): Promise<ChapterSamplingPreview>;
    previewExportOrBrief(query: ExportOrBriefPreviewQuery): ExportOrBriefPreviewResponse;
    prepareBookOpeningHandoff(input: BookOpeningHandoffInput): BookOpeningHandoffPackage;
    previewManualSnapshot(input: ManualSnapshotPreviewInput): ManualSnapshotPreviewResponse;
    commitManualSnapshot(input: CommitManualSnapshotRpcInput): CommitManualSnapshotRpcOutput;
    importManual(input: ManualImportInput): RadarRunRecord;
    collect(input?: CollectBoardsInput, signal?: AbortSignal): Promise<RadarRunRecord>;
    retryFailedRunItems(input: RetryFailedRunItemsInput, signal?: AbortSignal): Promise<RadarRunRecord>;
    collectChapters(input: CollectChaptersInput, signal?: AbortSignal): Promise<CollectChaptersOutput>;
    openDedicatedLoginWindow(input?: OpenDedicatedLoginInput, signal?: AbortSignal): Promise<OpenDedicatedLoginOutput>;
    confirmExternalCdpTarget(signal?: AbortSignal): Promise<{readonly confirmed: boolean; readonly browserVersion: string | null}>;
    setWorkStarred(input: SetWorkStarredInput): NormalizedWork;
    saveFilter(input: SaveFilterInput): SavedFilter;
    deleteSavedFilter(filterId: string): {readonly deleted: boolean};
    saveStudyNote(input: SaveStudyNoteInput): StudyNoteRecord;
    getStorageStatus(): StorageBreakdown;
    previewCleanup(cutoffDate: string): CleanupPreviewResponse;
    executeCleanup(cutoffDate: string): CleanupExecutionOutput;
    configureDirectSchedule(patch: ConfigureDirectScheduleInput): DirectScheduleConfig;
    exportStyleLab(input?: ExportStyleLabInput & {readonly isExternalCaller?: boolean; readonly hideLocalPaths?: boolean}): StyleLabManifest;
    isExternalVipSamplingAuthorized(): boolean;
    executeIdempotentWrite<T>(
        toolName: string,
        operationKey: string,
        normalizedArgs: Readonly<Record<string, unknown>>,
        run: () => Promise<{readonly status: "succeeded" | "partial" | "failed" | "cancelled"; readonly targetId: string | null; readonly value: T}>,
    ): Promise<{readonly reused: boolean; readonly value: T}>;
}

export const radarServiceKey: ServiceKey<RadarService> = defineServiceKey<RadarService>("nbook.radar/service");

/** 浏览器窗口内供看板或联动插件消费的远程客户端服务键。 */
export type RadarBrowserClient = RemoteUse<typeof radarContract>;
export const radarBrowserClientKey: ServiceKey<RadarBrowserClient> = defineServiceKey<RadarBrowserClient>("nbook.radar/browser-client");
