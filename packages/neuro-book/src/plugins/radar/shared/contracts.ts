/**
 * `nbook.radar` 对外公开的跨位置合同（docs/specs/radar/data-layer.md、content-comments-and-corpus.md、analytics-and-tools.md）：
 * - 数据源扩展贡献点 `radar.sources`（允许任意服务端插件按统一契约注册新平台与自描述 `MetricDescriptor[]`）；
 * - 8 个开放给内置 Agent、常驻 Bot 与外部 MCP 的标准工具 ID `nbook.radar.*`；
 * - 服务端进程内服务键 `radarServiceKey` 与窗口只读/触发用远程合同 `nbook.radar/radar`（版本 1）。
 *
 * 本文件在服务端与浏览器两侧共享，只从 `@notnotype/nb-radar/contracts`（纯 TypeBox 中立子路径）导入。
 */

import type {ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import {
    BoardKindSchema,
    GenderChannelSchema,
    HotParagraphItemSchema,
    isValidRadarSourceDeclaration,
    PlatformIdSchema,
    PlatformOverviewReportSchema,
    RADAR_ERROR_CODES,
    RadarRunRecordSchema,
    RadarSourceDeclarationSchema,
    RadarStatusReportSchema,
    SampledWorkItemSchema,
    SampleWorksFilterSchema,
    StyleLabManifestSchema,
    WorkTimelineReportSchema,
} from "@notnotype/nb-radar/contracts";
import type {
    BoardKind,
    GenderChannel,
    HotParagraphItem,
    MetricDescriptor,
    PlatformCapabilities,
    PlatformId,
    PlatformOverviewReport,
    RadarBoardDescriptor,
    RadarErrorCode,
    RadarRunRecord,
    RadarSourceDeclaration,
    RadarStatusReport,
    SampledWorkItem,
    SampleSortBy,
    SampleWorksFilter,
    StyleLabManifest,
    WorkTimelineReport,
} from "@notnotype/nb-radar/contracts";
import {Type} from "typebox";
import type {Static} from "typebox";

import {RADAR_PLUGIN_ID, RADAR_SETTINGS_SECTION, RADAR_SETTINGS_SECTION_DECLARATION, radarSettings} from "./settings";

export {
    isValidRadarSourceDeclaration,
    RADAR_ERROR_CODES,
    RADAR_PLUGIN_ID,
    RADAR_SETTINGS_SECTION,
    RADAR_SETTINGS_SECTION_DECLARATION,
    radarSettings,
    RadarSourceDeclarationSchema,
};
export type {
    BoardKind,
    GenderChannel,
    HotParagraphItem,
    MetricDescriptor,
    PlatformCapabilities,
    PlatformId,
    PlatformOverviewReport,
    RadarBoardDescriptor,
    RadarErrorCode,
    RadarRunRecord,
    RadarSourceDeclaration,
    RadarStatusReport,
    SampledWorkItem,
    SampleSortBy,
    SampleWorksFilter,
    StyleLabManifest,
    WorkTimelineReport,
};

/** 平台数据源贡献点：仅接受服务端（`location: "server"`）入口提交实现。 */
export const RADAR_SOURCES_POINT = "radar.sources";

export const radarSourcesPoint: ContributionPointDefinition<RadarSourceDeclaration> = {
    id: RADAR_SOURCES_POINT,
    implementation: "required",
    idPrefix: "plugin",
    schema: RadarSourceDeclarationSchema,
    validate: (descriptor) => {
        if (descriptor.location !== "server") {
            return `${RADAR_SOURCES_POINT} only accepts contributions from server entries`;
        }
        if (!isValidRadarSourceDeclaration(descriptor.declaration)) {
            return `${RADAR_SOURCES_POINT} declaration failed platform/board consistency check`;
        }
        return null;
    },
};

/** 按需挂载的市场分析防脑补扩展（提供开场方法论指引与 `/radar` 斜杠命令）。 */
export const RADAR_MARKET_ANALYST_EXTENSION = "nbook.radar.market-analyst";

/** 8 个标准 Agent / Bot / MCP 工具 ID（radar.analytics 输出 6）。 */
export const RADAR_STATUS_TOOL = "nbook.radar.status";
export const RADAR_OVERVIEW_TOOL = "nbook.radar.overview";
export const RADAR_SAMPLE_WORKS_TOOL = "nbook.radar.sample_works";
export const RADAR_WORK_TIMELINE_TOOL = "nbook.radar.work_timeline";
export const RADAR_HOT_PARAGRAPHS_TOOL = "nbook.radar.hot_paragraphs";
export const RADAR_COLLECT_TOOL = "nbook.radar.collect";
export const RADAR_COLLECT_CHAPTERS_TOOL = "nbook.radar.collect_chapters";
export const RADAR_EXPORT_STYLELAB_TOOL = "nbook.radar.export_stylelab";

export const RADAR_TOOL_IDS = [
    RADAR_STATUS_TOOL,
    RADAR_OVERVIEW_TOOL,
    RADAR_SAMPLE_WORKS_TOOL,
    RADAR_WORK_TIMELINE_TOOL,
    RADAR_HOT_PARAGRAPHS_TOOL,
    RADAR_COLLECT_TOOL,
    RADAR_COLLECT_CHAPTERS_TOOL,
    RADAR_EXPORT_STYLELAB_TOOL,
] as const;

export const CollectBoardsInputSchema = Type.Object({
    platforms: Type.Optional(Type.Array(PlatformIdSchema, {minItems: 1})),
    boardIds: Type.Optional(Type.Array(Type.String({minLength: 3}), {minItems: 1})),
    boardKinds: Type.Optional(Type.Array(BoardKindSchema, {minItems: 1})),
    snapshotDate: Type.Optional(Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"})),
    allowCdp: Type.Optional(Type.Boolean()),
    maxCategoriesPerBoard: Type.Optional(Type.Integer({minimum: 1, maximum: 50})),
    limitPerCategory: Type.Optional(Type.Integer({minimum: 1, maximum: 30})),
    libraryPages: Type.Optional(Type.Integer({minimum: 1, maximum: 10})),
}, {additionalProperties: false});
export type CollectBoardsInput = Static<typeof CollectBoardsInputSchema>;

export const CollectChaptersInputSchema = Type.Object({
    workUid: Type.String({minLength: 3}),
    startChapter: Type.Optional(Type.Integer({minimum: 1})),
    endChapter: Type.Optional(Type.Integer({minimum: 1})),
    chapterIds: Type.Optional(Type.Array(Type.String({minLength: 1}), {minItems: 1, maxItems: 50})),
    includeVip: Type.Optional(Type.Boolean()),
    includeComments: Type.Optional(Type.Boolean()),
    includeBookReviews: Type.Optional(Type.Boolean()),
    allowCdp: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type CollectChaptersInput = Static<typeof CollectChaptersInputSchema>;

export const CollectChaptersOutputSchema = Type.Object({
    workUid: Type.String(),
    collectedChapters: Type.Integer({minimum: 0}),
    skippedChapters: Type.Array(Type.Object({
        chapterId: Type.String(),
        code: Type.String(),
        message: Type.String(),
    }, {additionalProperties: false})),
    collectedParagraphStats: Type.Integer({minimum: 0}),
    collectedBookReviews: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type CollectChaptersOutput = Static<typeof CollectChaptersOutputSchema>;

export const ManualImportInputSchema = Type.Object({
    rawContent: Type.String({minLength: 1}),
    platform: Type.Optional(PlatformIdSchema),
    boardId: Type.Optional(Type.String({minLength: 3})),
    snapshotDate: Type.Optional(Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"})),
    genderChannel: Type.Optional(GenderChannelSchema),
    primaryMetricKey: Type.Optional(Type.Union([Type.String(), Type.Null()])),
}, {additionalProperties: false});
export type ManualImportInput = Static<typeof ManualImportInputSchema>;

export const OverviewQueryInputSchema = Type.Object({
    platform: PlatformIdSchema,
    snapshotDate: Type.Optional(Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"})),
    genderChannel: Type.Optional(GenderChannelSchema),
    metricGroup: Type.Optional(Type.String({minLength: 1})),
    compareDays: Type.Optional(Type.Integer({minimum: 1, maximum: 365})),
    excludeNonfiction: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type OverviewQueryInput = Static<typeof OverviewQueryInputSchema>;

export const ExportStyleLabInputSchema = Type.Object({
    platforms: Type.Optional(Type.Array(PlatformIdSchema)),
    workUids: Type.Optional(Type.Array(Type.String({minLength: 3}))),
    onlyWithChapters: Type.Optional(Type.Boolean()),
    outDir: Type.Optional(Type.String({minLength: 1})),
}, {additionalProperties: false});
export type ExportStyleLabInput = Static<typeof ExportStyleLabInputSchema>;

const RadarRemoteErrorDetail = Type.Object({
    code: Type.Enum(RADAR_ERROR_CODES),
    detail: Type.String(),
}, {additionalProperties: false});

const remoteErrors = {"radar-failed": RadarRemoteErrorDetail} as const;

/**
 * 暴露给浏览器窗口（设置页与 Phase 2 纯数据驱动看板）的远程服务合同 `nbook.radar/radar`（版本 1）。
 * 所有平台特有指标经 `MetricDescriptor[]` 与 `extraMetrics` 自描述传输，看板无需硬编码平台列名。
 */
export const radarContract = defineRemoteService({
    id: "nbook.radar/radar",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        status: {
            input: Type.Object({platform: Type.Optional(PlatformIdSchema)}, {additionalProperties: false}),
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
        sampleWorks: {
            input: SampleWorksFilterSchema,
            output: Type.Array(SampledWorkItemSchema),
            effect: "read",
            errors: remoteErrors,
        },
        workTimeline: {
            input: Type.Object({
                workUid: Type.String({minLength: 3}),
                days: Type.Optional(Type.Integer({minimum: 1, maximum: 365})),
            }, {additionalProperties: false}),
            output: WorkTimelineReportSchema,
            effect: "read",
            errors: remoteErrors,
        },
        hotParagraphs: {
            input: Type.Object({
                workUid: Type.String({minLength: 3}),
                topK: Type.Optional(Type.Integer({minimum: 1, maximum: 10})),
            }, {additionalProperties: false}),
            output: Type.Array(HotParagraphItemSchema),
            effect: "read",
            errors: remoteErrors,
        },
        collect: {
            input: CollectBoardsInputSchema,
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
        importManual: {
            input: ManualImportInputSchema,
            output: RadarRunRecordSchema,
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
});

/** 服务端同进程插件消费的扫榜服务接口。 */
export interface RadarService {
    status(platform?: PlatformId, signal?: AbortSignal): Promise<RadarStatusReport>;
    overview(input: OverviewQueryInput): PlatformOverviewReport;
    sampleWorks(filter: SampleWorksFilter): readonly SampledWorkItem[];
    workTimeline(workUid: string, days?: number): WorkTimelineReport;
    hotParagraphs(workUid: string, topK?: number): readonly HotParagraphItem[];
    collect(input?: CollectBoardsInput, signal?: AbortSignal): Promise<RadarRunRecord>;
    collectChapters(input: CollectChaptersInput, signal?: AbortSignal): Promise<CollectChaptersOutput>;
    importManual(input: ManualImportInput): RadarRunRecord;
    exportStyleLab(input?: ExportStyleLabInput): StyleLabManifest;
}

export const radarServiceKey: ServiceKey<RadarService> = defineServiceKey<RadarService>("nbook.radar/service");

/** 浏览器窗口内供看板或联动插件消费的远程客户端服务键。 */
export type RadarBrowserClient = RemoteUse<typeof radarContract>;
export const radarBrowserClientKey: ServiceKey<RadarBrowserClient> = defineServiceKey<RadarBrowserClient>("nbook.radar/browser-client");
