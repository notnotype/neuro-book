/**
 * 扫榜采集协调器、单站熔断器、整榜版本切片发布、确定性统计查询与四大看板只读查询引擎 `RadarCoordinator`
 * （docs/specs/radar/data-layer.md；docs/specs/radar/content-comments-and-corpus.md；
 * docs/specs/radar/analytics-and-tools.md；docs/specs/radar/dashboard-ui.md）。
 *
 * 本模块位于主入口 `.`，只通过 `RadarStoragePort` 抽象端口与数据库交互，
 * 不直接导入 `bun:sqlite` 或 `@notnotype/nb-flock`。
 *
 * 关键不变量：
 * 1. **空库只读零写盘**：`!store.isInitialized()` 时，所有只读方法仅合成内存注册表与零值视图，绝不创建 `radar.sqlite`、不加锁、不起 Chrome；
 * 2. **跨平台并发 + 同批单站熔断**：同一批次内不同平台并发执行、独立入库；任一平台首次命中 `captcha-timeout` 或 `auth-expired` 即开启该站本批熔断，后续 CDP 项立即短路为 `skipped`（`circuit-open`）；
 * 3. **源停用在途撤回**：提供方卸载时立即中止该平台在途请求并以 `skipped` + `source-revoked` 收口，不发布半截切片；
 * 4. **单帧 `< 1 MiB` 看板预算**：四大看板只读查询严守单次响应 JSON 编码 `< 1 MiB`，全集过滤、`NULLS LAST` 稳定游标分页与窄列投影。
 */

import {createHash, randomUUID} from "node:crypto";

import {
    aggregatePlatformOverview,
    computeBoardTrends,
    computeHeatPer10kWords,
    computeLinearQuantile,
    samplePlatformWorks,
} from "./analytics/overview";
import type {CdpBrowserManager, CdpCaptchaWaitEvent} from "./cdp/client";
import {
    buildDeclarationLiteralSnapshot,
    computeSourcePeriodKey,
    isRadarFetchSuccess,
    isValidPlatformId,
    mapPlatformCategoryToGenesis,
    materializeDerivedMetrics,
    normalizeDualChannelCapability,
    resolveRadarTextLiteral,
    toSourceDeclaration,
} from "./contracts";
import type {
    AcquisitionMode,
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
    ChapterTocItem,
    CleanupPreviewResponse,
    ControlParagraphSnippet,
    DashboardBoardSliceStatusItem,
    DashboardFactHeadline,
    DashboardOverviewQuery,
    DashboardOverviewResponse,
    DashboardSliceContext,
    DirectScheduleConfig,
    ExportOrBriefPreviewQuery,
    ExportOrBriefPreviewResponse,
    ExtraMetricsMap,
    FetchedBoardPayload,
    FetchedBookReviewsBundle,
    GenderChannel,
    GenreDailyTrendSeries,
    HotParagraphItem,
    InlineSparklinePoint,
    ManualSnapshotPreviewInput,
    ManualSnapshotPreviewResponse,
    MetricDescriptor,
    NormalizedRankEntry,
    NormalizedWork,
    OpeningTriptychQuery,
    OpeningTriptychResponse,
    OpeningTriptychWorkColumn,
    ParagraphCommentStat,
    PlatformId,
    PlatformOverviewReport,
    ProviderBudget,
    ProviderContext,
    RadarBoardDescriptor,
    RadarCdpPageExecutor,
    RadarCdpPageSession,
    RadarCdpWithPageOptions,
    RadarPlatformStatusItem,
    RadarRunItemRecord,
    RadarRunRecord,
    RadarRunStatus,
    RadarSourceDeclaration,
    RadarSourceProvider,
    RadarStatusReport,
    RawCommentInput,
    ReasonCode,
    RedactedComment,
    SampledWorkItem,
    SampleWorksFilter,
    SavedFilter,
    SkippedBoardInfo,
    StorageBreakdown,
    StoredLiteralSnapshot,
    StudyNoteRecord,
    StudyNoteTag,
    SampleStratum,
    StyleLabManifest,
    TextEvidenceRef,
    WorkDossierQuery,
    WorkDossierResponse,
    WorkTimelineReport,
} from "./contracts";
import {
    computeParagraphCommentStats,
    ensureLocalSalt,
    redactAndSampleComments,
    REDACTION_RULE_VERSION,
    rotateLocalSalt,
} from "./corpus/redaction";
import {exportStyleLabCorpus, previewStyleLabCorpus} from "./corpus/stylelab-export";
import {isRadarError, RadarError} from "./errors";
import {RadarFontCache} from "./fonts/woff1-cff";
import {createSystemRadarClock, DirectHttpClient} from "./http/client";
import type {RadarClock} from "./http/client";
import {evaluateBoardQuality} from "./http/drift";
import {formatLocalDateStamp, parseManualSnapshot, previewManualSnapshot as runManualPreview} from "./manual/parser";
import type {ManualSnapshotInput} from "./manual/parser";
import {createCiweimaoProvider} from "./providers/ciweimao";
import type {CiweimaoProviderOptions} from "./providers/ciweimao";
import {createFanqieProvider} from "./providers/fanqie";
import type {FanqieProviderOptions} from "./providers/fanqie";
import {createJjwxcProvider} from "./providers/jjwxc";
import type {JjwxcProviderOptions} from "./providers/jjwxc";
import {createQidianProvider} from "./providers/qidian";
import type {QidianProviderOptions} from "./providers/qidian";
import {createQimaoProvider} from "./providers/qimao";
import type {QimaoProviderOptions} from "./providers/qimao";
import type {RadarDiagnosticEntry} from "./providers/types";
import {RadarSourceRegistry} from "./registry";
import type {RegisteredRadarSource} from "./registry";
import type {RadarStoragePort, StoredPlatformSummary, StyleLabExportFilter} from "./storage-port";
import type {WorkHistorySummary} from "./storage-port";

export type {RadarStoragePort, StoredPlatformSummary} from "./storage-port";

export const MAX_CHAPTER_RANGE_PER_CALL = 50;
export const MAX_DASHBOARD_RPC_FRAME_BYTES = 980 * 1024;
const PREVIEW_CACHE_MAX_ENTRIES = 64;
const AUTHOR_NOTE_TITLE_HINT_RE = /(?:请假|假条|感言|上架|通知|公告|致谢|完结感言|单章|推迟更新|停更|延更)/u;

export interface BuiltinProvidersOptions {
    readonly radarDir?: string;
    readonly fanqie?: FanqieProviderOptions;
    readonly qidian?: QidianProviderOptions;
    readonly jjwxc?: JjwxcProviderOptions;
    readonly qimao?: QimaoProviderOptions;
    readonly ciweimao?: CiweimaoProviderOptions;
}

/** 创建内置五大网文平台数据源提供方实例（番茄、起点、晋江、七猫、刺猬猫）。 */
export function createBuiltinProviders(options: BuiltinProvidersOptions = {}): readonly RadarSourceProvider[] {
    const fontCache = options.radarDir !== undefined ? new RadarFontCache(options.radarDir) : undefined;
    return [
        createFanqieProvider({
            ...(fontCache !== undefined ? {fontCache} : {}),
            ...options.fanqie,
        }),
        createQidianProvider(options.qidian),
        createJjwxcProvider(options.jjwxc),
        createQimaoProvider(options.qimao),
        createCiweimaoProvider(options.ciweimao),
    ];
}

export interface CollectBoardsOptions {
    readonly platforms?: readonly PlatformId[];
    readonly boardIds?: readonly string[];
    readonly boardKinds?: readonly BoardKind[];
    readonly categories?: readonly string[];
    readonly maxBoards?: number;
    readonly snapshotDate?: string;
    readonly plannedAt?: string | null;
    readonly allowCdp?: boolean;
    readonly unattended?: boolean;
    readonly requireFullMetrics?: boolean;
    readonly triggerKind?: RadarRunRecord["triggerKind"];
    readonly maxCategoriesPerBoard?: number;
    readonly limitPerCategory?: number;
    readonly libraryPages?: number;
    readonly enrichDetailTopN?: number;
    readonly maxItemsPerBoard?: number;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
    readonly onProgress?: (message: string, progressPct: number) => void;
    readonly onCaptchaWaiting?: (event: CdpCaptchaWaitEvent & {readonly platform: PlatformId; readonly runId: string}) => void;
    readonly onCaptchaResolved?: (url: string) => void;
}

export interface CollectChaptersOptions {
    readonly workUid: string;
    readonly startChapter?: number;
    readonly endChapter?: number;
    readonly chapterIds?: readonly string[];
    readonly includeVip?: boolean;
    readonly includeComments?: boolean;
    readonly includeBookReviews?: boolean;
    readonly allowCdp?: boolean;
    readonly unattended?: boolean;
    readonly signal?: AbortSignal;
    readonly onProgress?: (message: string, progressPct: number) => void;
    readonly onCaptchaWaiting?: (event: CdpCaptchaWaitEvent) => void;
    readonly onCaptchaResolved?: (url: string) => void;
}

export interface CollectChaptersSummary {
    readonly workUid: string;
    readonly collectedChapters: number;
    readonly skippedChapters: readonly {readonly chapterId: string; readonly code: ReasonCode | null; readonly message: string}[];
    readonly collectedParagraphStats: number;
    readonly collectedBookReviews: number;
}

export interface CommitManualSnapshotInput extends ManualSnapshotPreviewInput {
    readonly previewToken?: string;
}

export interface RadarCoordinatorOptions {
    readonly radarDir: string;
    readonly store: RadarStoragePort;
    readonly registry: RadarSourceRegistry;
    readonly http?: DirectHttpClient;
    readonly cdp?: CdpBrowserManager | null;
    readonly clock?: RadarClock;
    readonly timeZone?: string;
    readonly onDiagnostic?: (entry: RadarDiagnosticEntry) => void;
    readonly onSlicesUpdated?: (event: {readonly runId: string; readonly sliceIds: readonly string[]; readonly platforms: readonly PlatformId[]}) => void;
}

interface InFlightPlatformTask {
    readonly controller: AbortController;
    revoked: boolean;
}

function createScopedAbortController(parent?: AbortSignal): {readonly controller: AbortController; readonly dispose: () => void} {
    const controller = new AbortController();
    if (parent === undefined) {
        return {controller, dispose: () => {}};
    }
    if (parent.aborted) {
        controller.abort(parent.reason);
        return {controller, dispose: () => {}};
    }
    const onParentAbort = () => {
        controller.abort(parent.reason);
    };
    parent.addEventListener("abort", onParentAbort, {once: true});
    return {
        controller,
        dispose: () => {
            parent.removeEventListener("abort", onParentAbort);
        },
    };
}

function escapeCsvCell(raw: unknown): string {
    if (raw === null || raw === undefined) return "";
    const str = String(raw);
    if (str === "") return "";
    // 防止电子表格公式注入（radar.dashboard-ui 输出 8、边界与兼容）：对首字符或去空白首字符为 = + - − @ \t \r 的文本前置单引号
    const needsFormulaGuard = typeof raw === "string" && /^[\s]*[=+\-−@\t\r]/u.test(str);
    const safe = needsFormulaGuard ? `'${str}` : str;
    if (/[",\n\r]/u.test(safe)) {
        return `"${safe.replace(/"/gu, "\"\"")}"`;
    }
    return safe;
}

function assertUnderRpcFrameLimit<T>(payload: T, label: string): T {
    const bytes = Buffer.byteLength(JSON.stringify(payload), "utf8");
    if (bytes >= MAX_DASHBOARD_RPC_FRAME_BYTES) {
        throw new RadarError(
            "invalid-filter",
            `${label} response size (${String(bytes)} bytes) exceeds 1 MiB single-frame budget; narrow pageSize or filter`,
        );
    }
    return payload;
}

/** 手工快照里决定“写到哪、写什么”的那些参数；缺省值按预演实际采用的取。 */
function manualBindingKey(input: ManualSnapshotPreviewInput, preview: ManualSnapshotPreviewResponse): string {
    return JSON.stringify([
        input.rawContent, preview.platform, preview.boardId, preview.snapshotDate,
        preview.genderChannel, preview.coverageKind, input.primaryMetricKey ?? null,
    ]);
}

/** 截到 `upToDate` 的最近 `days` 天里，字数是否比之前观测到的值增加过。 */
function wordCountGrew(
    series: WorkHistorySummary["wordCountSeries"] | undefined,
    upToDate: string,
    days: number,
): boolean {
    if (series === undefined) return false;
    const from = new Date(Date.parse(`${upToDate}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
    return series.some((point, index) => index > 0 && point.date > from && point.wordCount > series[index - 1]!.wordCount);
}

/** 简报是给作者读的：分层与手记标签写中文，不写内部代号。 */
const BRIEF_STRATUM_LABELS: Readonly<Record<SampleStratum, string>> = {
    leaders: "头部",
    median: "中位",
    new_entries: "新上榜",
    slumping_or_dropped: "回落或掉榜",
};
const BRIEF_NOTE_TAG_LABELS: Readonly<Record<StudyNoteTag, string>> = {
    my_judgment: "我的判断",
    counter_example: "反例",
    to_verify: "待验证",
};

export class RadarCoordinator {
    readonly radarDir: string;
    readonly store: RadarStoragePort;
    readonly registry: RadarSourceRegistry;
    readonly http: DirectHttpClient;
    readonly cdp: CdpBrowserManager | null;
    readonly fontCache: RadarFontCache;
    private readonly clock: RadarClock;
    private readonly timeZone?: string;
    private readonly onDiagnostic?: (entry: RadarDiagnosticEntry) => void;
    private readonly onSlicesUpdated?: (event: {readonly runId: string; readonly sliceIds: readonly string[]; readonly platforms: readonly PlatformId[]}) => void;
    private readonly stopRegistryWatch: () => void;
    private writeChain: Promise<void> = Promise.resolve();
    private activeWrites = 0;
    private readonly inFlightByPlatform = new Map<PlatformId, Set<InFlightPlatformTask>>();
    private readonly manualPreviewCache = new Map<string, string>();

    constructor(options: RadarCoordinatorOptions) {
        this.radarDir = options.radarDir;
        this.store = options.store;
        this.registry = options.registry;
        this.clock = options.clock ?? createSystemRadarClock();
        this.http = options.http ?? new DirectHttpClient({clock: this.clock});
        this.cdp = options.cdp ?? null;
        this.fontCache = new RadarFontCache(options.radarDir);
        this.timeZone = options.timeZone;
        this.onDiagnostic = options.onDiagnostic;
        this.onSlicesUpdated = options.onSlicesUpdated;

        // 构造与注册监听全程零磁盘写入、零写锁获取（radar.data-layer 状态与转换 3），支持已初始化库的跨进程/只读 WAL 并发访问。
        this.stopRegistryWatch = this.registry.onChange((entry, action) => {
            if (action === "unregistered") {
                this.abortInFlightForPlatform(entry.provider.platform);
            }
        });
    }

    dispose(): void {
        this.stopRegistryWatch();
        for (const platform of this.inFlightByPlatform.keys()) {
            this.abortInFlightForPlatform(platform);
        }
    }

    close(): void {
        this.dispose();
        this.store.close();
    }

    private syncSingleRegistrationToStore(entry: RegisteredRadarSource): void {
        this.store.upsertPlatformDeclaration(toSourceDeclaration(entry.provider), {
            active: true,
            ownerPluginId: entry.ownerPluginId,
            ownerGeneration: entry.ownerGeneration,
        });
    }

    /** 单个来源落库失败只影响它自己；返回失败的平台与原因。 */
    private syncAllRegistrationsToStore(): ReadonlyMap<PlatformId, string> {
        const activeIds = new Set<PlatformId>();
        const failed = new Map<PlatformId, string>();
        for (const entry of this.registry.listEntries()) {
            activeIds.add(entry.provider.platform);
            try {
                this.syncSingleRegistrationToStore(entry);
            } catch (err) {
                // 数据库本身不可用时逐个重试没有意义，照常上抛。
                if (!isRadarError(err) || err.code !== "platform-owner-mismatch") throw err;
                failed.set(entry.provider.platform, err.message);
                this.emitDiagnostic("warn", "radar.platform-owner-mismatch", "skipped a source that cannot own its stored platform", {
                    platform: entry.provider.platform,
                    error: err.message,
                });
            }
        }
        if (this.store.isInitialized()) {
            for (const stored of this.store.listStoredPlatforms()) {
                if (stored.active && !activeIds.has(stored.declaration.platform)) {
                    this.store.setPlatformActive(stored.declaration.platform, false);
                }
            }
        }
        return failed;
    }

    /** 写操作排队逐个执行：进程内写租约可重入，不排队的话定时、手动采集会互相穿插。 */
    private async runExclusiveWrite<T>(signal: AbortSignal | undefined, operation: () => Promise<T>): Promise<T> {
        const previous = this.writeChain;
        let release!: () => void;
        const current = new Promise<void>((resolve) => {
            release = resolve;
        });
        this.writeChain = previous.then(() => current);
        this.activeWrites += 1;
        try {
            // 排队中被取消时不再等前一个：operation 自己按已取消收尾。
            await new Promise<void>((resolve) => {
                if (signal?.aborted) resolve();
                signal?.addEventListener("abort", () => resolve(), {once: true});
                void previous.then(resolve);
            });
            return await operation();
        } finally {
            this.activeWrites -= 1;
            release();
        }
    }

    private trackPlatformTask(platform: PlatformId, parentSignal?: AbortSignal): {
        readonly task: InFlightPlatformTask;
        readonly release: () => void;
    } {
        const scoped = createScopedAbortController(parentSignal);
        const task: InFlightPlatformTask = {
            controller: scoped.controller,
            revoked: false,
        };
        let bucket = this.inFlightByPlatform.get(platform);
        if (bucket === undefined) {
            bucket = new Set();
            this.inFlightByPlatform.set(platform, bucket);
        }
        bucket.add(task);
        return {
            task,
            release: () => {
                scoped.dispose();
                const set = this.inFlightByPlatform.get(platform);
                if (set !== undefined) {
                    set.delete(task);
                    if (set.size === 0) this.inFlightByPlatform.delete(platform);
                }
            },
        };
    }

    private abortInFlightForPlatform(platform: PlatformId): void {
        const bucket = this.inFlightByPlatform.get(platform);
        if (bucket === undefined) return;
        for (const task of bucket) {
            task.revoked = true;
            task.controller.abort(new Error(`radar source "${platform}" revoked`));
        }
    }

    todayStamp(): string {
        return formatLocalDateStamp(new Date(this.clock.now()), this.timeZone);
    }

    effectiveTimezone(): string {
        return this.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
    }

    private defaultDisconnectedCdpStatus(): CdpFourStateStatus {
        return {
            endpoint: "managed://dynamic-port-0",
            mode: "managed_dynamic",
            targetConfirmed: true,
            reachable: false,
            browserVersion: null,
            autoLaunchEnabled: false,
            siteLoggedIn: null,
            contentAuthorized: null,
            captchaActive: false,
            captchaUrl: null,
        };
    }

    private resolvePlatformCatalog(includeDescriptors: boolean): readonly RadarPlatformStatusItem[] {
        const storedByPlatform = new Map<PlatformId, StoredPlatformSummary>();
        if (this.store.isInitialized()) {
            for (const item of this.store.listStoredPlatforms()) {
                storedByPlatform.set(item.declaration.platform, item);
            }
        }

        const activeEntries = new Map<PlatformId, RegisteredRadarSource>();
        for (const entry of this.registry.listEntries()) {
            activeEntries.set(entry.provider.platform, entry);
        }

        const allPlatformIds = new Set<PlatformId>([
            ...activeEntries.keys(),
            ...storedByPlatform.keys(),
        ]);

        const items: RadarPlatformStatusItem[] = [];
        for (const platform of allPlatformIds) {
            const activeEntry = activeEntries.get(platform);
            const stored = storedByPlatform.get(platform);
            const decl = activeEntry !== undefined
                ? toSourceDeclaration(activeEntry.provider)
                : stored?.declaration;
            if (decl === undefined) continue;

            const literal = stored?.literalSnapshot ?? buildDeclarationLiteralSnapshot(decl);
            items.push({
                platform,
                displayName: literal.platformDisplayName || resolveRadarTextLiteral(decl.displayName) || platform,
                ownerPluginId: activeEntry?.ownerPluginId ?? stored?.ownerPluginId ?? "nbook.radar",
                active: activeEntry !== undefined && this.registry.getConflict(platform) === null,
                primaryHeatMetric: decl.primaryHeatMetric,
                ...(includeDescriptors
                    ? {
                          metrics: [...decl.metrics],
                          boards: [...decl.boards],
                          literalSnapshot: literal,
                      }
                    : {}),
                capabilities: decl.capabilities,
                latestSnapshotDate: stored?.latestSnapshotDate ?? null,
                latestSliceIds: stored ? [...stored.latestSliceIds] : [],
                snapshotDayCount: stored?.snapshotDayCount ?? 0,
                storedWorkCount: stored?.storedWorkCount ?? 0,
            });
        }
        return items;
    }

    private resolveDeclarationAndLiteral(platform: PlatformId): {
        readonly declaration: RadarSourceDeclaration;
        readonly literalSnapshot: StoredLiteralSnapshot;
        readonly active: boolean;
        readonly ownerPluginId: string;
    } {
        const activeEntry = this.registry.getEntry(platform);
        const stored = this.store.isInitialized() ? this.store.getPlatformRecord(platform) : null;
        if (activeEntry !== null) {
            const decl = toSourceDeclaration(activeEntry.provider);
            return {
                declaration: decl,
                literalSnapshot: stored?.literalSnapshot ?? buildDeclarationLiteralSnapshot(decl),
                active: this.registry.getConflict(platform) === null,
                ownerPluginId: activeEntry.ownerPluginId,
            };
        }
        if (stored !== null) {
            return {
                declaration: stored.declaration,
                literalSnapshot: stored.literalSnapshot,
                active: false,
                ownerPluginId: stored.ownerPluginId,
            };
        }
        throw new RadarError("platform-unavailable", `platform "${platform}" has no registered provider or historical data`);
    }

    async status(
        options?: PlatformId | {
            readonly platform?: PlatformId;
            readonly operationKey?: string;
            readonly includeDescriptors?: boolean;
            readonly includeStorage?: boolean;
            readonly signal?: AbortSignal;
        },
        legacySignal?: AbortSignal,
    ): Promise<RadarStatusReport> {
        const normalized = typeof options === "string" || options === undefined
            ? {platform: options, includeDescriptors: true, signal: legacySignal}
            : options;

        if (normalized.platform !== undefined && !isValidPlatformId(normalized.platform)) {
            throw new RadarError("invalid-filter", `invalid platform identifier "${normalized.platform}"`);
        }

        const includeDescriptors = normalized.includeDescriptors ?? false;
        const allPlatforms = this.resolvePlatformCatalog(includeDescriptors);
        const platforms = normalized.platform !== undefined
            ? allPlatforms.filter((p) => p.platform === normalized.platform)
            : [...allPlatforms];

        const cdpStatus = this.cdp !== null
            ? await this.cdp.probeStatus(normalized.signal)
            : this.defaultDisconnectedCdpStatus();

        const dbInitialized = this.store.isInitialized();
        const latestRun = dbInitialized ? this.store.getLatestRun() : null;
        const operation = normalized.operationKey !== undefined
            ? (dbInitialized ? this.store.getOperation(normalized.operationKey) : null)
            : undefined;
        const schedule = dbInitialized ? (this.store.getDirectScheduleConfig() ?? undefined) : undefined;
        const storage = normalized.includeStorage === true ? this.store.measureStorageBreakdown() : undefined;

        return {
            databaseInitialized: dbInitialized,
            platforms,
            cdp: cdpStatus,
            latestRun,
            ...(operation !== undefined ? {operation} : {}),
            ...(schedule !== undefined ? {schedule} : {}),
            ...(storage !== undefined ? {storage} : {}),
        };
    }

    private createCdpExecutorForRun(
        platform: PlatformId,
        runId: string,
        unattended: boolean,
        onCaptchaWaiting?: CollectBoardsOptions["onCaptchaWaiting"],
        onCaptchaResolved?: CollectBoardsOptions["onCaptchaResolved"],
    ): RadarCdpPageExecutor | undefined {
        if (this.cdp === null) return undefined;
        const cdpMgr = this.cdp;
        return {
            async withPage<T>(
                url: string,
                run: (page: RadarCdpPageSession) => Promise<T>,
                pageOpts?: RadarCdpWithPageOptions,
            ): Promise<T> {
                return await cdpMgr.withPage(url, run, {
                    ...pageOpts,
                    unattended: pageOpts?.unattended ?? unattended,
                    onCaptchaWaiting: (evt) => {
                        onCaptchaWaiting?.({...evt, platform, runId});
                    },
                    onCaptchaResolved,
                });
            },
        };
    }

    private emitDiagnostic(level: "info" | "warn", event: string, message: string, data: Readonly<Record<string, unknown>>): void {
        this.onDiagnostic?.({level, event, message, data});
    }

    async collectBoards(options: CollectBoardsOptions = {}): Promise<RadarRunRecord> {
        return this.runExclusiveWrite(options.signal, () => this.collectBoardsExclusive(options));
    }

    private async collectBoardsExclusive(options: CollectBoardsOptions): Promise<RadarRunRecord> {
        const snapshotDate = options.snapshotDate ?? this.todayStamp();
        if (!/^\d{4}-\d{2}-\d{2}$/u.test(snapshotDate)) {
            throw new RadarError("invalid-filter", `invalid snapshotDate "${snapshotDate}"`);
        }
        // 实时抓到的是此刻的榜单，记到别的日期就是伪造时序（radar.data-layer 禁止补采）。
        // 定时直采的日期由调度器按它自己配置的时区从当前时刻算出。
        if (options.triggerKind !== "schedule" && snapshotDate !== this.todayStamp()) {
            throw new RadarError(
                "invalid-filter",
                `live collection can only be recorded on today (${this.todayStamp()}), not "${snapshotDate}"`,
            );
        }

        const unattended = options.unattended === true;
        const allowCdp = unattended ? (options.allowCdp === true) : (options.allowCdp === true);

        const targetEntries: RegisteredRadarSource[] = options.platforms !== undefined && options.platforms.length > 0
            ? options.platforms.map((id) => this.registry.requireEntry(id))
            : [...this.registry.listEntries()];

        const writeLease = this.store.acquireWriteSession?.();
        try {
        // 首次进入写路径：持有本批次写租约并将活动数据源声明与所有者代次落库（同时核验 platform-owner-mismatch）
        const unsyncable = this.syncAllRegistrationsToStore();

        const perPlatformPlans = new Map<PlatformId, {readonly entry: RegisteredRadarSource; readonly boards: RadarBoardDescriptor[]}>();
        let totalPlannedBoards = 0;

        for (const entry of targetEntries) {
            const canonicalIds = new Set(entry.provider.boards.map((x) => x.boardId));
            const selectedBoards: RadarBoardDescriptor[] = [];
            for (const b of entry.provider.boards) {
                if (options.maxBoards !== undefined && totalPlannedBoards >= options.maxBoards) break;
                const explicitBoardSelected = options.boardIds !== undefined && options.boardIds.length > 0;
                if (explicitBoardSelected) {
                    const matchedDirect = options.boardIds!.includes(b.boardId);
                    const matchedAlias = b.aliases?.some((a) => !canonicalIds.has(a) && options.boardIds!.includes(a)) === true;
                    if (!matchedDirect && !matchedAlias) {
                        continue;
                    }
                } else if (b.includeInHeatAggregation === false) {
                    // 可选实时更新流（如起点 update）未显式点名时默认不混入热度排行榜批次
                    continue;
                }
                if (options.boardKinds !== undefined && options.boardKinds.length > 0 && !options.boardKinds.includes(b.boardKind)) {
                    continue;
                }
                selectedBoards.push(b);
                totalPlannedBoards += 1;
            }
            if (selectedBoards.length > 0) {
                perPlatformPlans.set(entry.provider.platform, {entry, boards: selectedBoards});
            }
        }

        const runId = `run_${snapshotDate.replace(/-/gu, "")}_${randomUUID().slice(0, 8)}`;
        const startedAt = new Date(this.clock.now()).toISOString();
        const timezone = this.effectiveTimezone();

        // 先写入 running 记录，以便异常崩溃重启时可被结算为 interrupted（radar.data-layer 状态与转换 1）
        this.store.recordRun({
            runId,
            snapshotDate,
            plannedAt: options.plannedAt ?? null,
            startedAt,
            finishedAt: null,
            triggerKind: options.triggerKind ?? "manual",
            status: "running",
            allSkipped: false,
            publishedSliceIds: [],
            items: [],
        });

        const circuitOpenPlatforms = new Set<PlatformId>();
        const publishedSliceIds: string[] = [];
        const touchedPlatforms = new Set<PlatformId>();
        let completedBoards = 0;

        const budget: ProviderBudget = {
            maxPages: options.libraryPages ?? 3,
            maxItems: options.maxItemsPerBoard ?? 200,
            timeoutMs: options.timeoutMs ?? 20_000,
            maxCategoriesPerBoard: options.maxCategoriesPerBoard,
            limitPerCategory: options.limitPerCategory,
            enrichDetailTopN: options.enrichDetailTopN,
        };

        const runPlatformPipeline = async (planGroup: {
            readonly entry: RegisteredRadarSource;
            readonly boards: readonly RadarBoardDescriptor[];
        }, items: RadarRunItemRecord[]): Promise<void> => {
            const {entry, boards} = planGroup;
            const {provider, ownerPluginId, ownerGeneration} = entry;
            const platform = provider.platform;
            const unsyncableReason = unsyncable.get(platform);
            if (unsyncableReason !== undefined) {
                for (const board of boards) {
                    completedBoards += 1;
                    items.push({
                        boardId: board.boardId,
                        platform,
                        sliceId: null,
                        modeUsed: board.preferredMode,
                        degradedFrom: null,
                        status: "failed",
                        reasonCode: "schema-drift",
                        skipCode: "schema-drift",
                        itemCount: 0,
                        coveredDepth: 0,
                        fieldCompleteness: 0,
                        diagnosticDetail: unsyncableReason,
                    });
                }
                return;
            }
            const {task, release} = this.trackPlatformTask(platform, options.signal);

            try {
                for (const board of boards) {
                    if (options.signal?.aborted) {
                        items.push({
                            boardId: board.boardId,
                            platform,
                            sliceId: null,
                            modeUsed: board.preferredMode,
                            degradedFrom: null,
                            status: "cancelled",
                            reasonCode: null,
                            skipCode: null,
                            itemCount: 0,
                            coveredDepth: 0,
                            fieldCompleteness: 0,
                            diagnosticDetail: "collection cancelled by caller",
                        });
                        continue;
                    }

                    if (task.revoked || this.registry.getEntry(platform)?.provider !== provider) {
                        items.push({
                            boardId: board.boardId,
                            platform,
                            sliceId: null,
                            modeUsed: board.preferredMode,
                            degradedFrom: null,
                            status: "skipped",
                            reasonCode: "source-revoked",
                            skipCode: "source-revoked",
                            itemCount: 0,
                            coveredDepth: 0,
                            fieldCompleteness: 0,
                            diagnosticDetail: "source provider was deactivated while run was in flight",
                        });
                        continue;
                    }

                    const boardLabel = resolveRadarTextLiteral(board.displayName) || board.boardId;
                    const platformLabel = resolveRadarTextLiteral(provider.displayName) || platform;
                    options.onProgress?.(
                        `${platformLabel} · ${boardLabel}`,
                        Math.round((completedBoards / Math.max(1, totalPlannedBoards)) * 100),
                    );

                    const cap = board.boardKind === "library_new"
                        ? normalizeDualChannelCapability(provider.capabilities.newBookLibrary)
                        : normalizeDualChannelCapability(provider.capabilities.boards);
                    const requiresCdp = board.preferredMode === "cdp" || cap.direct === "cdp-only" || cap.direct === "auth-cdp-only";

                    if (requiresCdp) {
                        if (circuitOpenPlatforms.has(platform)) {
                            completedBoards += 1;
                            items.push({
                                boardId: board.boardId,
                                platform,
                                sliceId: null,
                                modeUsed: "cdp",
                                degradedFrom: null,
                                status: "skipped",
                                reasonCode: "circuit-open",
                                skipCode: "circuit-open",
                                itemCount: 0,
                                coveredDepth: 0,
                                fieldCompleteness: 0,
                                diagnosticDetail: `circuit breaker open for "${platform}" after earlier captcha-timeout or auth-expired in this run`,
                            });
                            continue;
                        }
                        if (!allowCdp || this.cdp === null) {
                            completedBoards += 1;
                            const reason: ReasonCode = cap.direct === "auth-cdp-only" ? "auth-required" : "cdp-unavailable";
                            items.push({
                                boardId: board.boardId,
                                platform,
                                sliceId: null,
                                modeUsed: "cdp",
                                degradedFrom: null,
                                status: "skipped",
                                reasonCode: reason,
                                skipCode: reason,
                                itemCount: 0,
                                coveredDepth: 0,
                                fieldCompleteness: 0,
                                diagnosticDetail: "board requires Chrome CDP and allowCdp is false or CDP manager is absent",
                            });
                            continue;
                        }
                    }

                    const canUseCdpNow = allowCdp && this.cdp !== null && !circuitOpenPlatforms.has(platform);
                    const cdpExecutor = canUseCdpNow
                        ? this.createCdpExecutorForRun(platform, runId, unattended, options.onCaptchaWaiting, options.onCaptchaResolved)
                        : undefined;

                    const makeCtx = (preferredMode?: "direct" | "cdp"): ProviderContext => ({
                        http: this.http,
                        cdp: !circuitOpenPlatforms.has(platform) ? cdpExecutor : undefined,
                        clock: {
                            now: () => this.clock.now(),
                            timezone: () => timezone,
                        },
                        signal: task.controller.signal,
                        budget,
                        snapshotDate,
                        allowCdp: canUseCdpNow && !circuitOpenPlatforms.has(platform),
                        unattended,
                        preferredMode,
                        requireFullMetrics: options.requireFullMetrics,
                        reportDiagnostic: (code, detail) => {
                            this.emitDiagnostic("warn", code, `provider diagnostic (${platform})`, {
                                platform,
                                boardId: board.boardId,
                                ...detail,
                            });
                        },
                    });

                    const invokeFetchBoard = async (preferredMode?: "direct" | "cdp") => {
                        const ctx = makeCtx(preferredMode);
                        try {
                            return await provider.fetchBoard(board.boardId, ctx);
                        } catch (err) {
                            if (ctx.signal.aborted && !task.revoked) {
                                return {
                                    status: "cancelled" as const,
                                    code: null,
                                    message: err instanceof Error ? err.message : String(err),
                                    retryableWithCdp: false,
                                };
                            }
                            if (isRadarError(err)) {
                                if (
                                    err.code === "cdp-unconfirmed-target" ||
                                    err.code === "invalid-endpoint" ||
                                    err.code === "database-locked" ||
                                    err.code === "unsupported-db-version" ||
                                    err.code === "insufficient-disk"
                                ) {
                                    throw err;
                                }
                                if (
                                    err.code === "captcha-timeout" ||
                                    err.code === "cdp-unavailable" ||
                                    err.code === "auth-required" ||
                                    err.code === "proxy-unsupported" ||
                                    err.code === "schema-drift"
                                ) {
                                    return {
                                        status: (err.code === "schema-drift" || err.code === "proxy-unsupported" ? "failed" : "skipped") as "failed" | "skipped",
                                        code: err.code,
                                        message: err.message,
                                        retryableWithCdp: false,
                                    };
                                }
                            }
                            return {
                                status: "failed" as const,
                                code: "network-error" as const,
                                message: err instanceof Error ? err.message : String(err),
                                retryableWithCdp: false,
                            };
                        }
                    };

                    let outcome = await invokeFetchBoard(board.preferredMode);

                    // 检查是否在异步等待中途被卸载撤回
                    if (task.revoked) {
                        completedBoards += 1;
                        items.push({
                            boardId: board.boardId,
                            platform,
                            sliceId: null,
                            modeUsed: board.preferredMode,
                            degradedFrom: null,
                            status: "skipped",
                            reasonCode: "source-revoked",
                            skipCode: "source-revoked",
                            itemCount: 0,
                            coveredDepth: 0,
                            fieldCompleteness: 0,
                            diagnosticDetail: "source provider deactivated during in-flight board fetch",
                        });
                        continue;
                    }

                    // 首次命中 captcha-timeout 或 auth-expired 立即触发本批单站熔断（radar.data-layer 输出 11）
                    if (!isRadarFetchSuccess(outcome) && (outcome.code === "captcha-timeout" || outcome.code === "auth-expired")) {
                        circuitOpenPlatforms.add(platform);
                        this.emitDiagnostic("warn", "radar.circuit-open", "opened per-run CDP circuit breaker for platform", {
                            platform,
                            boardId: board.boardId,
                            triggerCode: outcome.code,
                        });
                    }

                    // Mode A 遇挑战或结构漂移时，若非 429 限流、未熔断且允许 CDP，则自动切 Mode B 降级重试一次（radar.data-layer 输出 4）
                    if (
                        !isRadarFetchSuccess(outcome) &&
                        outcome.status !== "cancelled" &&
                        outcome.code !== "rate-limited" &&
                        outcome.code !== "proxy-unsupported" &&
                        outcome.retryableWithCdp &&
                        board.preferredMode === "direct" &&
                        (board.fallbackMode === "cdp" || cap.cdp === "full")
                    ) {
                        if (circuitOpenPlatforms.has(platform)) {
                            outcome = {
                                status: "skipped",
                                code: "circuit-open",
                                message: `direct mode blocked (${outcome.message}); CDP fallback short-circuited by platform circuit breaker`,
                                retryableWithCdp: false,
                            };
                        } else if (allowCdp && this.cdp !== null) {
                            this.emitDiagnostic("info", "radar.degrade-to-cdp", "direct mode failed or hit challenge; falling back to Chrome CDP", {
                                platform,
                                boardId: board.boardId,
                                directCode: outcome.code,
                            });
                            const fallbackOutcome = await invokeFetchBoard("cdp");
                            if (!isRadarFetchSuccess(fallbackOutcome) && (fallbackOutcome.code === "captcha-timeout" || fallbackOutcome.code === "auth-expired")) {
                                circuitOpenPlatforms.add(platform);
                                this.emitDiagnostic("warn", "radar.circuit-open", "opened per-run CDP circuit breaker after fallback failure", {
                                    platform,
                                    boardId: board.boardId,
                                    triggerCode: fallbackOutcome.code,
                                });
                            }
                            if (isRadarFetchSuccess(fallbackOutcome)) {
                                outcome = {
                                    ...fallbackOutcome,
                                    modeUsed: "cdp",
                                    degradedFrom: "direct",
                                };
                            } else {
                                outcome = fallbackOutcome;
                            }
                        } else if (outcome.code !== "schema-drift") {
                            outcome = {
                                status: "skipped",
                                code: "cdp-unavailable",
                                message: `direct mode blocked (${outcome.message}); skipped because allowCdp is false`,
                                retryableWithCdp: true,
                            };
                        }
                    }

                    // Mode A 返回 partial（缺可选动态指标）且请求 requireFullMetrics 时尝试 Mode B 补全；失败仍保住 Mode A 名次切片（radar.data-layer 输出 4）
                    if (
                        isRadarFetchSuccess(outcome) &&
                        outcome.status === "partial" &&
                        outcome.modeUsed === "direct" &&
                        options.requireFullMetrics === true &&
                        allowCdp &&
                        this.cdp !== null &&
                        !circuitOpenPlatforms.has(platform) &&
                        cap.cdp === "full"
                    ) {
                        const hydrated = await invokeFetchBoard("cdp");
                        if (isRadarFetchSuccess(hydrated) && hydrated.status === "ok") {
                            outcome = hydrated;
                        } else {
                            if (!isRadarFetchSuccess(hydrated) && (hydrated.code === "captcha-timeout" || hydrated.code === "auth-expired")) {
                                circuitOpenPlatforms.add(platform);
                                this.emitDiagnostic("warn", "radar.circuit-open", "opened per-run CDP circuit breaker after hydration failure", {
                                    platform,
                                    boardId: board.boardId,
                                    triggerCode: hydrated.code,
                                });
                            }
                            outcome = {
                                ...outcome,
                                warnings: [
                                    ...outcome.warnings,
                                    "Mode B full-metrics hydration unavailable; preserved Mode A partial rank slice",
                                ],
                            };
                        }
                    }

                    if (task.revoked) {
                        completedBoards += 1;
                        items.push({
                            boardId: board.boardId,
                            platform,
                            sliceId: null,
                            modeUsed: board.preferredMode,
                            degradedFrom: null,
                            status: "skipped",
                            reasonCode: "source-revoked",
                            skipCode: "source-revoked",
                            itemCount: 0,
                            coveredDepth: 0,
                            fieldCompleteness: 0,
                            diagnosticDetail: "source provider deactivated before slice publication",
                        });
                        continue;
                    }

                    if (isRadarFetchSuccess(outcome)) {
                        const quality = evaluateBoardQuality(outcome.data, {board});
                        if (!quality.ok) {
                            completedBoards += 1;
                            this.emitDiagnostic("warn", "radar.schema-drift", "refused to publish board slice due to schema drift", {
                                platform,
                                boardId: board.boardId,
                                reason: quality.reason,
                            });
                            items.push({
                                boardId: board.boardId,
                                platform,
                                sliceId: null,
                                modeUsed: outcome.modeUsed,
                                degradedFrom: outcome.degradedFrom ?? null,
                                status: "failed",
                                reasonCode: "schema-drift",
                                skipCode: "schema-drift",
                                itemCount: quality.itemCount,
                                coveredDepth: outcome.data.coveredDepth ?? quality.itemCount,
                                fieldCompleteness: quality.fieldCompleteness,
                                diagnosticDetail: quality.reason || "schema drift detected",
                            });
                            continue;
                        }

                        const nowIso = new Date(this.clock.now()).toISOString();
                        const effectiveStatus: "ok" | "partial" =
                            outcome.status === "partial" || quality.partialMissingFields.length > 0 ? "partial" : "ok";

                        try {
                            const slice = this.store.publishBoardSlice({
                                payload: outcome.data,
                                board,
                                runId,
                                ownerPluginId,
                                ownerGeneration,
                                modeUsed: outcome.modeUsed,
                                degradedFrom: outcome.degradedFrom ?? null,
                                qualityStatus: effectiveStatus,
                                fieldCompleteness: quality.fieldCompleteness,
                                warnings: [...outcome.warnings, ...quality.warnings],
                                observedAt: outcome.data.observedAt ?? nowIso,
                                publishedAt: nowIso,
                                timezone: outcome.data.timezone ?? timezone,
                            });

                            const keptEarlier = slice.status === "superseded";
                            if (!keptEarlier) {
                                publishedSliceIds.push(slice.sliceId);
                                touchedPlatforms.add(platform);
                            }
                            completedBoards += 1;
                            items.push({
                                boardId: board.boardId,
                                platform,
                                sliceId: slice.sliceId,
                                modeUsed: outcome.modeUsed,
                                degradedFrom: outcome.degradedFrom ?? null,
                                status: keptEarlier ? "partial" : effectiveStatus,
                                reasonCode: keptEarlier ? "kept-fuller-slice" : null,
                                skipCode: keptEarlier ? "kept-fuller-slice" : null,
                                itemCount: slice.itemCount,
                                coveredDepth: slice.coveredDepth,
                                fieldCompleteness: slice.fieldCompleteness,
                                diagnosticDetail: slice.warnings.length > 0 ? slice.warnings.join("; ") : null,
                            });
                        } catch (publishErr) {
                            completedBoards += 1;
                            const reason: ReasonCode = isRadarError(publishErr) && publishErr.code === "schema-drift"
                                ? "schema-drift"
                                : "network-error";
                            items.push({
                                boardId: board.boardId,
                                platform,
                                sliceId: null,
                                modeUsed: outcome.modeUsed,
                                degradedFrom: outcome.degradedFrom ?? null,
                                status: "failed",
                                reasonCode: reason,
                                skipCode: reason,
                                itemCount: 0,
                                coveredDepth: 0,
                                fieldCompleteness: 0,
                                diagnosticDetail: publishErr instanceof Error ? publishErr.message : String(publishErr),
                            });
                        }
                    } else {
                        completedBoards += 1;
                        this.emitDiagnostic("warn", "radar.board-incomplete", "radar board collection skipped or failed", {
                            platform,
                            boardId: board.boardId,
                            status: outcome.status,
                            code: outcome.code,
                            detail: outcome.message,
                        });
                        items.push({
                            boardId: board.boardId,
                            platform,
                            sliceId: null,
                            modeUsed: requiresCdp ? "cdp" : board.preferredMode,
                            degradedFrom: null,
                            status: outcome.status,
                            reasonCode: outcome.code,
                            skipCode: outcome.code,
                            itemCount: 0,
                            coveredDepth: 0,
                            fieldCompleteness: 0,
                            diagnosticDetail: outcome.message,
                        });
                    }
                }
            } finally {
                release();
            }
        };

        // 某个平台抛错时其余平台还在写：全部落定、写下终态运行记录之后才能释放写租约。
        const plans = [...perPlatformPlans.values()].map((plan) => ({plan, items: [] as RadarRunItemRecord[]}));
        const settled = await Promise.allSettled(plans.map(({plan, items}) => runPlatformPipeline(plan, items)));
        const pipelineFailure = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
        const runItems = plans.flatMap((p) => p.items);

        const okOrPartialCount = runItems.filter((i) => i.status === "ok" || i.status === "partial").length;
        const allSkipped = runItems.length > 0 && runItems.every((i) => i.status === "skipped");

        let status: RadarRunStatus;
        if (options.signal?.aborted) {
            status = "cancelled";
        } else if (pipelineFailure !== undefined) {
            status = publishedSliceIds.length > 0 ? "partial" : "failed";
        } else if (okOrPartialCount === 0) {
            status = "failed";
        } else if (runItems.every((item) => item.status === "ok" && item.degradedFrom === null)) {
            status = "succeeded";
        } else {
            status = "partial";
        }

        const runRecord: RadarRunRecord = {
            runId,
            snapshotDate,
            plannedAt: options.plannedAt ?? null,
            startedAt,
            finishedAt: new Date(this.clock.now()).toISOString(),
            triggerKind: options.triggerKind ?? "manual",
            status,
            allSkipped,
            publishedSliceIds,
            items: runItems,
        };
        this.store.recordRun(runRecord);
        options.onProgress?.("扫榜批次已完成", 100);

        if (publishedSliceIds.length > 0) {
            this.onSlicesUpdated?.({
                runId,
                sliceIds: publishedSliceIds,
                platforms: [...touchedPlatforms],
            });
        }
        if (pipelineFailure !== undefined) throw pipelineFailure.reason;
        return runRecord;
        } finally {
            writeLease?.release();
        }
    }

    /** Mode C 第一步只读预演（零写库，radar.data-layer 输出 7）。 */
    previewManualSnapshot(input: ManualSnapshotPreviewInput): ManualSnapshotPreviewResponse {
        const snapshotDate = input.snapshotDate ?? this.todayStamp();
        const timezone = input.timezone ?? this.effectiveTimezone();
        const normalizedInput: ManualSnapshotPreviewInput = {
            ...input,
            snapshotDate,
            timezone,
        };
        const preview = runManualPreview(normalizedInput, {
            lookupClaim: this.store.isInitialized()
                ? (platform, title, authorNorm) => this.store.findManualClaimCandidates(platform, title, authorNorm)
                : undefined,
        });

        this.manualPreviewCache.set(preview.previewToken, manualBindingKey(normalizedInput, preview));
        while (this.manualPreviewCache.size > PREVIEW_CACHE_MAX_ENTRIES) {
            const oldestKey = this.manualPreviewCache.keys().next().value;
            if (oldestKey === undefined) break;
            this.manualPreviewCache.delete(oldestKey);
        }
        return preview;
    }

    /** Mode C 第二步确认落库（支持 `full_board` 整榜切片与 `manual_excerpt` 独立局部节选，radar.data-layer 输出 7）。 */
    commitManualSnapshot(input: CommitManualSnapshotInput): {
        readonly run: RadarRunRecord;
        readonly slice: BoardSlice;
        readonly payload: FetchedBoardPayload;
    } {
        // previewToken 绑定用户看过的那一版内容与榜单、日期等参数：对不上就要求重新预演。
        // 缓存里的参数要在下面这次预演之前取，它会按同一内容摘要覆盖缓存。
        const previewed = input.previewToken === undefined ? undefined : this.manualPreviewCache.get(input.previewToken);
        if (input.previewToken !== undefined && previewed === undefined) {
            throw new RadarError("invalid-snapshot", "previewToken is unknown or expired; preview the content again");
        }

        const preview = this.previewManualSnapshot(input);
        if (previewed !== undefined && (
            preview.previewToken !== input.previewToken
            || previewed !== this.manualPreviewCache.get(preview.previewToken)
        )) {
            throw new RadarError("invalid-snapshot", "content or board settings changed since the preview; preview again");
        }
        if (preview.validCount === 0) {
            throw new RadarError("invalid-snapshot", "manual snapshot contains 0 valid non-duplicate entries");
        }

        this.syncAllRegistrationsToStore();

        const payload = parseManualSnapshot(
            {
                rawContent: input.rawContent,
                platform: preview.platform,
                boardId: preview.boardId,
                snapshotDate: preview.snapshotDate,
                timezone: preview.timezone,
                genderChannel: preview.genderChannel,
                coverageKind: preview.coverageKind,
                primaryMetricKey: input.primaryMetricKey,
            },
            {
                lookupClaim: (platform, title, authorNorm) => this.store.findManualClaimCandidates(platform, title, authorNorm),
            },
        );

        this.syncAllRegistrationsToStore();
        let decl = this.store.getPlatformDeclaration(payload.platform);
        const metricKey = payload.entries[0]?.primaryMetricKey ?? null;
        if (decl === null) {
            decl = {
                platform: payload.platform,
                displayName: payload.platform,
                primaryHeatMetric: metricKey,
                metrics: metricKey !== null
                    ? [{
                          key: metricKey,
                          label: metricKey,
                          valueKind: "number",
                          format: "compact",
                          temporalKind: "rolling_gauge",
                          higherIsBetter: true,
                          precisionKind: "exact",
                          primary: true,
                          metricGroup: `${payload.platform}_manual`,
                      }]
                    : [],
                boards: [{
                    boardId: payload.boardId,
                    platform: payload.platform,
                    displayName: payload.boardId,
                    endpointKind: "hybrid",
                    boardKind: "rank",
                    genderChannel: preview.genderChannel,
                    metricGroup: `${payload.platform}_manual`,
                    primaryMetricKey: metricKey,
                    requiredFields: ["title"],
                    periodKind: "daily_rolling",
                    minExpectedItems: 1,
                    perGenreCap: null,
                    preferredMode: "direct",
                    fallbackMode: null,
                    descriptorVersion: 1,
                }],
                capabilities: {
                    boards: "full",
                    newBookLibrary: "unsupported",
                    bookDetail: "unsupported",
                    toc: "unsupported",
                    freeChapterContent: "unsupported",
                    vipChapterContent: "unsupported",
                    bookReviews: "unsupported",
                    chapterComments: "unsupported",
                    paragraphComments: "unsupported",
                },
            };
            this.store.upsertPlatformDeclaration(decl, {
                active: false,
                ownerPluginId: "nbook.radar.manual",
                ownerGeneration: 1,
            });
        }

        const canonicalIds = new Set(decl.boards.map((x) => x.boardId));
        const matchedBoard: RadarBoardDescriptor =
            decl.boards.find((b) => b.boardId === payload.boardId) ??
            decl.boards.find((b) => b.aliases?.some((a) => !canonicalIds.has(a) && a === payload.boardId) === true) ?? {
                boardId: payload.boardId,
                platform: payload.platform,
                displayName: payload.boardId,
                endpointKind: "hybrid",
                boardKind: "rank",
                genderChannel: preview.genderChannel,
                metricGroup: `${payload.platform}_manual`,
                primaryMetricKey: metricKey,
                requiredFields: ["title"],
                periodKind: "daily_rolling",
                minExpectedItems: 1,
                perGenreCap: null,
                preferredMode: "direct",
                fallbackMode: null,
                descriptorVersion: 1,
            };

        const canonicalPayload: FetchedBoardPayload = matchedBoard.boardId === payload.boardId
            ? payload
            : {
                  ...payload,
                  boardId: matchedBoard.boardId,
                  entries: payload.entries.map((e) => ({...e, boardId: matchedBoard.boardId})),
              };

        const runId = `import_${canonicalPayload.snapshotDate.replace(/-/gu, "")}_${randomUUID().slice(0, 8)}`;
        const nowIso = new Date(this.clock.now()).toISOString();
        const slice = this.store.publishBoardSlice({
            payload: canonicalPayload,
            board: matchedBoard,
            runId,
            ownerPluginId: "nbook.radar.manual",
            ownerGeneration: 1,
            modeUsed: "manual",
            qualityStatus: "ok",
            fieldCompleteness: 1,
            observedAt: nowIso,
            publishedAt: nowIso,
            timezone: preview.timezone,
            contentHash: preview.contentSha256,
        });

        const run: RadarRunRecord = {
            runId,
            snapshotDate: canonicalPayload.snapshotDate,
            startedAt: nowIso,
            finishedAt: nowIso,
            triggerKind: "import",
            status: "succeeded",
            allSkipped: false,
            publishedSliceIds: [slice.sliceId],
            items: [{
                boardId: canonicalPayload.boardId,
                platform: canonicalPayload.platform,
                sliceId: slice.sliceId,
                modeUsed: "manual",
                degradedFrom: null,
                status: "ok",
                reasonCode: null,
                skipCode: null,
                itemCount: slice.itemCount,
                coveredDepth: slice.coveredDepth,
                fieldCompleteness: slice.fieldCompleteness,
                diagnosticDetail: preview.coverageKind === "manual_excerpt" ? "manual_excerpt" : null,
            }],
        };
        this.store.recordRun(run);
        this.onSlicesUpdated?.({
            runId,
            sliceIds: [slice.sliceId],
            platforms: [canonicalPayload.platform],
        });
        return {run, slice, payload: canonicalPayload};
    }

    /** 兼容单步导入便捷封装（内部同样走预演校验 + 版本切片发布）。 */
    importManualSnapshot(input: ManualSnapshotInput): {readonly run: RadarRunRecord; readonly slice: BoardSlice; readonly payload: FetchedBoardPayload} {
        const parsedPreview = parseManualSnapshot({
            ...input,
            snapshotDate: input.snapshotDate ?? this.todayStamp(),
            timezone: input.timezone ?? this.effectiveTimezone(),
        });
        return this.commitManualSnapshot({
            rawContent: input.rawContent,
            platform: parsedPreview.platform,
            boardId: parsedPreview.boardId,
            genderChannel: input.genderChannel ?? "mixed",
            snapshotDate: parsedPreview.snapshotDate,
            timezone: parsedPreview.timezone,
            coverageKind: input.coverageKind ?? "full_board",
            primaryMetricKey: input.primaryMetricKey,
        });
    }

    /**
     * 开篇叙事章采样目录预演（radar.dashboard-ui 输出 6、失败码 4）：
     * 如实标出 `isAuthorNoteOnly` 请假/感言说明章与未授权 VIP 锁章缺口，绝不把锁章后的第 4 章改称“第 3 章”。
     */
    async previewChapterSampling(options: {
        readonly workUid: string;
        readonly requestedNarrativeCount?: number;
        readonly includeVip?: boolean;
        readonly allowFetchToc?: boolean;
        readonly allowCdp?: boolean;
        readonly signal?: AbortSignal;
    }): Promise<ChapterSamplingPreview> {
        if (!this.store.isInitialized()) {
            throw new RadarError("work-not-found", `work "${options.workUid}" is not registered`);
        }
        const work = this.store.getWork(options.workUid);
        if (work === null) {
            throw new RadarError("work-not-found", `work "${options.workUid}" is not registered in radar_works`);
        }

        const requestedNarrativeCount = Math.min(MAX_CHAPTER_RANGE_PER_CALL, Math.max(1, options.requestedNarrativeCount ?? 3));
        let storedToc = this.store.listWorkToc(work.workUid);
        let tocFetchError: string | null = null;

        if (storedToc.length === 0 && options.allowFetchToc === true) {
            const provider = this.registry.require(work.platform);
            if (provider.fetchToc !== undefined) {
                const ctx = this.buildSingleTaskProviderContext(work.platform, options.allowCdp === true, false, options.signal);
                const tocOut = await provider.fetchToc(work.platformWorkId, ctx);
                if (isRadarFetchSuccess(tocOut)) {
                    this.store.saveTocItems(work.workUid, tocOut.data, new Date(this.clock.now()).toISOString());
                    storedToc = this.store.listWorkToc(work.workUid);
                } else {
                    tocFetchError = tocOut.message || (tocOut.code ?? "fetch-toc-failed");
                }
            } else {
                tocFetchError = "platform-toc-unsupported";
            }
        }

        const alreadySampledChapterIds = storedToc
            .filter((ch) => ch.visibility.body.status === "complete")
            .map((ch) => ch.chapterId);

        const lockedGapChapters: Array<{chapterId: string; chapterIndex: number; chapterTitle: string}> = [];
        const skippedAuthorNoteChapters: Array<{chapterId: string; chapterIndex: number; chapterTitle: string}> = [];
        const plannedChapters: ChapterTocItem[] = [];

        for (const ch of storedToc) {
            if (plannedChapters.length >= requestedNarrativeCount) break;

            const isNote = ch.isAuthorNoteOnly || (
                (ch.charCount === null || ch.charCount < 300) &&
                AUTHOR_NOTE_TITLE_HINT_RE.test(ch.chapterTitle)
            );
            if (isNote) {
                skippedAuthorNoteChapters.push({
                    chapterId: ch.chapterId,
                    chapterIndex: ch.chapterIndex,
                    chapterTitle: ch.chapterTitle,
                });
                continue;
            }

            const isAlreadyComplete = ch.visibility.body.status === "complete";
            const isLockedOrUnauthorizedVip =
                !isAlreadyComplete && (
                    (ch.isVip && options.includeVip !== true) ||
                    (ch.visibility.body.reasonCode === "auth-required" && options.includeVip !== true)
                );
            if (isLockedOrUnauthorizedVip) {
                lockedGapChapters.push({
                    chapterId: ch.chapterId,
                    chapterIndex: ch.chapterIndex,
                    chapterTitle: ch.chapterTitle,
                });
                // 遇到锁章缺口时停止向后凑数冒充前 N 章（radar.dashboard-ui 输出 6）
                break;
            }

            plannedChapters.push({
                chapterId: ch.chapterId,
                chapterIndex: ch.chapterIndex,
                volumeName: ch.volumeName,
                chapterTitle: ch.chapterTitle,
                isVip: ch.isVip,
                publishedAt: ch.publishedAt,
                wordCount: ch.charCount,
                sourceUrl: null,
            });
        }

        return {
            workUid: work.workUid,
            requestedNarrativeCount,
            hasLockedGap: lockedGapChapters.length > 0,
            tocFetchError,
            alreadySampledChapterIds,
            lockedGapChapters,
            skippedAuthorNoteChapters,
            plannedChapters,
        };
    }

    private buildSingleTaskProviderContext(
        platform: PlatformId,
        allowCdp: boolean,
        unattended: boolean,
        signal?: AbortSignal,
        onCaptchaWaiting?: (event: CdpCaptchaWaitEvent) => void,
        onCaptchaResolved?: (url: string) => void,
    ): ProviderContext {
        const timezone = this.effectiveTimezone();
        const cdpMgr = allowCdp && this.cdp !== null ? this.cdp : null;
        const cdpExecutor: RadarCdpPageExecutor | undefined = cdpMgr !== null
            ? {
                  async withPage<T>(
                      url: string,
                      run: (page: RadarCdpPageSession) => Promise<T>,
                      pageOpts?: RadarCdpWithPageOptions,
                  ): Promise<T> {
                      return await cdpMgr.withPage(url, run, {
                          ...pageOpts,
                          unattended: pageOpts?.unattended ?? unattended,
                          onCaptchaWaiting,
                          onCaptchaResolved,
                      });
                  },
              }
            : undefined;

        return {
            http: this.http,
            cdp: cdpExecutor,
            clock: {
                now: () => this.clock.now(),
                timezone: () => timezone,
            },
            signal: signal ?? new AbortController().signal,
            budget: {
                maxPages: 3,
                maxItems: 200,
                timeoutMs: 20_000,
            },
            snapshotDate: this.todayStamp(),
            allowCdp: cdpExecutor !== undefined,
            unattended,
            reportDiagnostic: (code, detail) => {
                this.emitDiagnostic("warn", code, `provider diagnostic (${platform})`, {platform, ...detail});
            },
        };
    }

    async collectChapters(options: CollectChaptersOptions): Promise<CollectChaptersSummary> {
        return this.runExclusiveWrite(options.signal, () => this.collectChaptersExclusive(options));
    }

    private async collectChaptersExclusive(options: CollectChaptersOptions): Promise<CollectChaptersSummary> {
        if (!this.store.isInitialized()) {
            throw new RadarError("work-not-found", `work "${options.workUid}" is not registered in radar_works`);
        }
        this.store.assertSufficientDiskSpace();

        const work = this.store.getWork(options.workUid);
        if (work === null) {
            throw new RadarError("work-not-found", `work "${options.workUid}" is not registered in radar_works`);
        }
        const provider = this.registry.require(work.platform);
        if (provider.fetchChapterContent === undefined) {
            throw new RadarError("platform-unavailable", `platform "${work.platform}" does not implement fetchChapterContent`);
        }

        const startCh = options.startChapter ?? 1;
        const endCh = options.endChapter ?? (options.chapterIds !== undefined ? startCh + options.chapterIds.length - 1 : startCh + 2);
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

        const unattended = options.unattended === true;
        const allowCdp = unattended
            ? (options.allowCdp === true)
            : (options.allowCdp ?? (options.includeVip === true || options.includeComments === true));
        const writeLease = this.store.acquireWriteSession?.();
        const {task, release} = this.trackPlatformTask(work.platform, options.signal);

        try {
            const activeEntry = this.registry.getEntry(work.platform);
            if (activeEntry !== null) {
                this.syncSingleRegistrationToStore(activeEntry);
            }
            const ctx = this.buildSingleTaskProviderContext(
                work.platform,
                allowCdp,
                unattended,
                task.controller.signal,
                options.onCaptchaWaiting,
                options.onCaptchaResolved,
            );

            let targetTocItems: ChapterTocItem[] = [];
            const nowIso = new Date(this.clock.now()).toISOString();

            if (options.chapterIds !== undefined && options.chapterIds.length > 0) {
                const existingTocById = new Map(this.store.listWorkToc(work.workUid).map((c) => [c.chapterId, c]));
                targetTocItems = options.chapterIds.map((id, i) => {
                    const known = existingTocById.get(id);
                    return {
                        chapterId: id,
                        chapterIndex: known?.chapterIndex ?? (startCh + i),
                        volumeName: known?.volumeName ?? null,
                        chapterTitle: known?.chapterTitle ?? `第${String(startCh + i)}章`,
                        isVip: known?.isVip ?? (options.includeVip === true),
                        publishedAt: known?.publishedAt ?? null,
                        wordCount: known?.charCount ?? null,
                        sourceUrl: null,
                    };
                });
            } else if (provider.fetchToc !== undefined) {
                const tocOut = await provider.fetchToc(work.platformWorkId, ctx);
                if (isRadarFetchSuccess(tocOut)) {
                    this.store.saveTocItems(work.workUid, tocOut.data, nowIso);
                    targetTocItems = tocOut.data.filter((item) => item.chapterIndex >= startCh && item.chapterIndex <= endCh);
                } else {
                    const errCode = tocOut.code === "auth-required"
                        ? "auth-required"
                        : tocOut.code === "cdp-unavailable"
                            ? "cdp-unavailable"
                            : tocOut.code === "captcha-timeout"
                                ? "captcha-timeout"
                                : "schema-drift";
                    throw new RadarError(errCode, tocOut.message);
                }
            }

            const salt = ensureLocalSalt(this.radarDir);
            const saltGeneration = this.store.getSaltGeneration();

            let collectedChapters = 0;
            let collectedParagraphStats = 0;
            let collectedBookReviews = 0;
            const skippedChapters: Array<{readonly chapterId: string; readonly code: ReasonCode | null; readonly message: string}> = [];

            for (let idx = 0; idx < targetTocItems.length; idx += 1) {
                if (task.controller.signal.aborted) break;
                const item = targetTocItems[idx]!;
                options.onProgress?.(
                    `《${work.title}》 · ${item.chapterTitle}`,
                    Math.round((idx / Math.max(1, targetTocItems.length)) * 100),
                );

                if ((item.isVip || item.isLocked === true) && options.includeVip !== true) {
                    this.store.updateChapterVisibility(work.workUid, item.chapterId, {
                        body: {status: "unavailable", capturedAt: nowIso, reasonCode: "auth-required"},
                    }, nowIso);
                    skippedChapters.push({
                        chapterId: item.chapterId,
                        code: "auth-required",
                        message: "VIP or locked chapter skipped because includeVip is false",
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
                        expectedAccessTier: item.isVip ? "vip_purchased_cdp" : undefined,
                    },
                    ctx,
                );

                if (!isRadarFetchSuccess(chOutcome)) {
                    const failTime = new Date(this.clock.now()).toISOString();
                    this.store.updateChapterVisibility(work.workUid, item.chapterId, {
                        body: {status: "unavailable", capturedAt: failTime, reasonCode: chOutcome.code},
                    }, failTime);
                    skippedChapters.push({
                        chapterId: item.chapterId,
                        code: chOutcome.code,
                        message: chOutcome.message,
                    });
                    continue;
                }

                let chapter = chOutcome.data;
                let paragraphStats: readonly ParagraphCommentStat[] = [];
                let chapterComments: readonly RedactedComment[] = [];
                const capturedAt = new Date(this.clock.now()).toISOString();

                if (options.includeComments === true && provider.fetchChapterAndParagraphComments !== undefined) {
                    const commentsOut = await provider.fetchChapterAndParagraphComments(
                        work.platformWorkId,
                        chapter.chapterId,
                        chapter.paragraphs,
                        ctx,
                    );
                    if (isRadarFetchSuccess(commentsOut)) {
                        const bundle = commentsOut.data;
                        const paraVis = bundle.paraCountsVisibility === "complete" || bundle.paraCountsVisibility === "partial"
                            ? bundle.paraCountsVisibility
                            : undefined;
                        paragraphStats = paraVis !== undefined
                            ? computeParagraphCommentStats(chapter.paragraphs, bundle.paragraphBundles, {
                                  salt,
                                  saltGeneration,
                                  platform: work.platform,
                                  workUid: work.workUid,
                                  chapterId: chapter.chapterId,
                                  contentSha256: chapter.contentSha256,
                                  visibility: paraVis,
                                  countIncludesReplies: bundle.countIncludesReplies,
                                  timeZone: this.timeZone,
                              })
                            : [];
                        chapterComments = redactAndSampleComments(bundle.chapterComments, {
                            salt,
                            saltGeneration,
                            platform: work.platform,
                            workUid: work.workUid,
                            defaultLevel: "chapter",
                            chapterId: chapter.chapterId,
                            contentSha256: chapter.contentSha256,
                            timeZone: this.timeZone,
                        });
                        chapter = {
                            ...chapter,
                            chapterCommentCount: bundle.totalChapterCommentCount ?? chapter.chapterCommentCount
                                ?? (bundle.chapterCommentsVisibility === "complete" ? chapterComments.length : null),
                            visibility: {
                                body: chapter.visibility?.body ?? {status: "complete", capturedAt, reasonCode: null},
                                paraCounts: {
                                    status: bundle.paraCountsVisibility,
                                    capturedAt,
                                    reasonCode: bundle.paraSkipReason ?? null,
                                    observedParas: bundle.paraCountsVisibility === "partial" ? bundle.paragraphBundles.length : chapter.paragraphs.length,
                                    totalParas: chapter.paragraphs.length,
                                },
                                paraDetails: {
                                    status: bundle.paraDetailsVisibility,
                                    capturedAt,
                                    reasonCode: bundle.paraSkipReason ?? null,
                                },
                                chapterComments: {
                                    status: bundle.chapterCommentsVisibility,
                                    capturedAt,
                                    reasonCode: null,
                                },
                                bookReviews: chapter.visibility?.bookReviews ?? {status: "uncollected", capturedAt: null, reasonCode: null},
                            },
                        };
                    } else {
                        chapter = {
                            ...chapter,
                            visibility: {
                                body: chapter.visibility?.body ?? {status: "complete", capturedAt, reasonCode: null},
                                paraCounts: {status: "unavailable", capturedAt, reasonCode: commentsOut.code},
                                paraDetails: {status: "unavailable", capturedAt, reasonCode: commentsOut.code},
                                chapterComments: {status: "unavailable", capturedAt, reasonCode: commentsOut.code},
                                bookReviews: chapter.visibility?.bookReviews ?? {status: "uncollected", capturedAt: null, reasonCode: null},
                            },
                        };
                    }
                }

                this.store.saveChapterAndComments({
                    chapter,
                    paragraphStats,
                    chapterComments,
                    capturedAt,
                });
                collectedChapters += 1;
                collectedParagraphStats += paragraphStats.length;
            }

            if (options.includeBookReviews === true && provider.fetchBookReviews !== undefined && !task.controller.signal.aborted) {
                const reviewsOut = await provider.fetchBookReviews(work.platformWorkId, {limit: 20}, ctx);
                if (isRadarFetchSuccess(reviewsOut)) {
                    const isBundle = !Array.isArray(reviewsOut.data) && "reviews" in reviewsOut.data;
                    const rawList: readonly RawCommentInput[] = isBundle
                        ? (reviewsOut.data as FetchedBookReviewsBundle).reviews
                        : (reviewsOut.data as readonly RawCommentInput[]);
                    const visibility = isBundle ? (reviewsOut.data as FetchedBookReviewsBundle).visibility : "partial";
                    const ratingScale = isBundle ? ((reviewsOut.data as FetchedBookReviewsBundle).ratingScale ?? null) : null;

                    const redactedReviews = redactAndSampleComments(rawList, {
                        salt,
                        saltGeneration,
                        platform: work.platform,
                        workUid: work.workUid,
                        defaultLevel: "book_review",
                        topLikedLimit: 15,
                        controversialLimit: 3,
                        timeZone: this.timeZone,
                    });
                    this.store.saveBookReviews(work.workUid, redactedReviews, {
                        visibility,
                        ratingScale,
                        capturedAt: new Date(this.clock.now()).toISOString(),
                    });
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
        } finally {
            release();
            writeLease?.release();
        }
    }

    /** 单平台/指定切片确定性概览聚合（空库不写盘，radar.analytics 输出 1–6）。 */
    overview(options: {
        readonly platform: PlatformId;
        readonly snapshotDate?: string;
        readonly sliceIds?: readonly string[];
        readonly boardId?: string;
        readonly newBookBoardId?: string;
        readonly genderChannel?: GenderChannel;
        readonly categoryKeyword?: string;
        readonly metricGroup?: string;
        readonly compareDays?: number;
        readonly excludeNonfiction?: boolean;
    }): PlatformOverviewReport {
        if (!isValidPlatformId(options.platform)) {
            throw new RadarError("invalid-filter", `invalid platform identifier "${options.platform}"`);
        }
        const {declaration, literalSnapshot} = this.resolveDeclarationAndLiteral(options.platform);
        if (!this.store.isInitialized()) {
            throw new RadarError("no-snapshots", `no snapshots stored yet for platform "${options.platform}"`);
        }

        let slices: readonly BoardSlice[];
        let targetDate: string;

        if (options.sliceIds !== undefined && options.sliceIds.length > 0) {
            const found = this.store.getSlicesByIds(options.sliceIds);
            if (found.missingSliceIds.length > 0) {
                throw new RadarError("slice-not-found", `requested sliceIds not found: ${found.missingSliceIds.join(", ")}`);
            }
            slices = found.slices.filter((s) => s.platform === options.platform);
            if (slices.length === 0) {
                throw new RadarError("slice-not-found", `none of the requested sliceIds belong to platform "${options.platform}"`);
            }
            targetDate = slices[0]!.snapshotDate;
        } else {
            const latest = this.store.getLatestSnapshotDate(options.platform);
            if (latest === null) {
                throw new RadarError("no-snapshots", `no snapshots stored yet for platform "${options.platform}"`);
            }
            if (options.snapshotDate !== undefined && options.snapshotDate !== latest) {
                const dates = this.store.listAvailableSnapshotDates(options.platform);
                if (!dates.includes(options.snapshotDate)) {
                    throw new RadarError("slice-not-found", `no snapshot slices found on ${options.snapshotDate} for "${options.platform}"`);
                }
            }
            targetDate = options.snapshotDate ?? latest;
            slices = this.store.listActiveSlices({
                platform: options.platform,
                snapshotDate: targetDate,
                genderChannel: options.genderChannel,
            });
        }

        const sliceIds = slices.map((s) => s.sliceId);
        const entries = sliceIds.length > 0
            ? this.store.readEntriesForSlices(sliceIds)
            : this.store.readPlatformSnapshots(options.platform, targetDate);
        if (entries.length === 0) {
            throw new RadarError("no-snapshots", `no snapshot entries found for platform "${options.platform}" on ${targetDate}`);
        }

        const compareDays = options.compareDays ?? 1;
        const baselineDate = this.store.getBaselineSnapshotDate(options.platform, targetDate, compareDays);
        const baselineSlices = baselineDate !== null
            ? this.store.listActiveSlices({
                  platform: options.platform,
                  snapshotDate: baselineDate,
                  genderChannel: options.genderChannel,
              })
            : [];
        const baselineEntries = baselineSlices.length > 0
            ? this.store.readEntriesForSlices(baselineSlices.map((s) => s.sliceId))
            : (baselineDate !== null ? this.store.readPlatformSnapshots(options.platform, baselineDate) : []);

        const historyDatesByWork = this.store.readHistoryDatesByWork(options.platform, targetDate, 30);
        const skippedBoards = this.store.readSkippedBoardsForDate(options.platform, targetDate);
        const observedAt = slices.reduce<string | null>(
            (latest, s) => (latest === null || s.observedAt > latest ? s.observedAt : latest),
            null,
        );

        return aggregatePlatformOverview({
            platform: options.platform,
            displayName: literalSnapshot.platformDisplayName || resolveRadarTextLiteral(declaration.displayName) || options.platform,
            snapshotDate: targetDate,
            observedAt,
            sliceIds,
            boards: declaration.boards,
            metrics: declaration.metrics,
            entries,
            mainBoardId: options.boardId,
            newBookBoardId: options.newBookBoardId,
            compareDays,
            categoryKeyword: options.categoryKeyword,
            baselineDate,
            baselineEntries,
            historyDatesByWork,
            skippedBoards,
            genderChannel: options.genderChannel,
            metricGroup: options.metricGroup,
            excludeNonfiction: options.excludeNonfiction,
        });
    }

    /** 多平台并列分块概览（严禁跨站求和/混排，radar.analytics 输出 7）。 */
    multiOverview(options: {
        readonly platforms: readonly PlatformId[];
        readonly snapshotDate?: string;
        readonly genderChannel?: GenderChannel;
        readonly categoryKeyword?: string;
        readonly compareDays?: number;
        readonly excludeNonfiction?: boolean;
    }): readonly PlatformOverviewReport[] {
        if (options.platforms.length < 1 || options.platforms.length > 8) {
            throw new RadarError("invalid-filter", "platforms list must contain 1..8 platform identifiers");
        }
        return options.platforms.map((platform) =>
            this.overview({
                platform,
                snapshotDate: options.snapshotDate,
                genderChannel: options.genderChannel,
                categoryKeyword: options.categoryKeyword,
                compareDays: options.compareDays,
                excludeNonfiction: options.excludeNonfiction,
            }),
        );
    }

    sampleWorks(filter: SampleWorksFilter): readonly SampledWorkItem[] {
        if (!isValidPlatformId(filter.platform)) {
            throw new RadarError("invalid-filter", `invalid platform identifier "${filter.platform}"`);
        }
        if (filter.limit !== undefined && (!Number.isInteger(filter.limit) || filter.limit < 1 || filter.limit > 15)) {
            throw new RadarError("invalid-filter", "sample limit must be an integer between 1 and 15");
        }
        const {declaration} = this.resolveDeclarationAndLiteral(filter.platform);
        if (!this.store.isInitialized()) {
            throw new RadarError("no-snapshots", `no snapshots stored yet for platform "${filter.platform}"`);
        }

        let entries: readonly NormalizedRankEntry[];
        let targetDate: string;

        if (filter.sliceIds !== undefined && filter.sliceIds.length > 0) {
            const found = this.store.getSlicesByIds(filter.sliceIds);
            if (found.missingSliceIds.length > 0) {
                throw new RadarError("slice-not-found", `sliceIds not found: ${found.missingSliceIds.join(", ")}`);
            }
            targetDate = found.slices[0]?.snapshotDate ?? this.todayStamp();
            entries = this.store.readEntriesForSlices(filter.sliceIds);
        } else {
            const latest = this.store.getLatestSnapshotDate(filter.platform);
            if (latest === null) {
                throw new RadarError("no-snapshots", `no snapshots stored yet for platform "${filter.platform}"`);
            }
            targetDate = filter.snapshotDate ?? latest;
            entries = this.store.readPlatformSnapshots(filter.platform, targetDate);
        }

        if (entries.length === 0) {
            throw new RadarError("no-snapshots", `no snapshots stored on ${targetDate} for platform "${filter.platform}"`);
        }
        const baselineDate = this.store.getBaselineSnapshotDate(filter.platform, targetDate, 1);
        const baselineEntries = baselineDate !== null
            ? this.store.readPlatformSnapshots(filter.platform, baselineDate)
            : [];
        const historyByWork = this.store.readWorkObservationHistory(filter.platform, targetDate, 14);
        const dailyWordsByWork = new Map<string, number | null>();
        for (const [uid, h] of historyByWork.entries()) {
            if (h.wordCountSeries.length >= 2) {
                const first = h.wordCountSeries[0]!;
                const last = h.wordCountSeries[h.wordCountSeries.length - 1]!;
                const spanDays = Math.max(1, (Date.parse(last.observedAt) - Date.parse(first.observedAt)) / 86_400_000);
                dailyWordsByWork.set(uid, last.wordCount >= first.wordCount ? Math.round((last.wordCount - first.wordCount) / spanDays) : null);
            }
        }
        const workUids = [...new Set([...entries.map((e) => e.work.workUid), ...baselineEntries.map((e) => e.work.workUid)])];
        const sampledChapters = this.store.countSampledChaptersByWork(workUids);

        return samplePlatformWorks({
            entries,
            boards: declaration.boards,
            filter,
            baselineEntries,
            dailyWordsByWork,
            collectedChaptersByWork: sampledChapters,
        });
    }

    workTimeline(
        workUid: string,
        options?: number | {readonly days?: number; readonly includeReviews?: boolean; readonly compareWorkUids?: readonly string[]},
    ): WorkTimelineReport {
        const opts = typeof options === "number" ? {days: options} : (options ?? {});
        const days = opts.days ?? 30;
        if (!Number.isInteger(days) || days < 1 || days > 365) {
            throw new RadarError("invalid-filter", "days must be an integer between 1 and 365");
        }
        if (!this.store.isInitialized()) {
            throw new RadarError("work-not-found", `work "${workUid}" does not exist`);
        }
        if (opts.compareWorkUids !== undefined && opts.compareWorkUids.length > 0) {
            const baseWork = this.store.getWork(workUid);
            if (baseWork === null) {
                throw new RadarError("work-not-found", `work "${workUid}" does not exist`);
            }
            for (const cmpUid of opts.compareWorkUids) {
                const cmpWork = this.store.getWork(cmpUid);
                if (cmpWork === null) {
                    throw new RadarError("work-not-found", `compare work "${cmpUid}" does not exist`);
                }
                if (cmpWork.platform !== baseWork.platform) {
                    throw new RadarError(
                        "compare-incomparable",
                        `cannot overlay cross-platform metrics between "${baseWork.platform}" and "${cmpWork.platform}"`,
                    );
                }
            }
        }
        return this.store.readWorkTimeline(workUid, opts);
    }

    hotParagraphs(
        workUid: string,
        options?: number | {readonly topK?: number; readonly startChapter?: number; readonly endChapter?: number; readonly enforceModelBudget?: boolean},
    ): readonly HotParagraphItem[] {
        const opts = typeof options === "number" ? {topK: options} : (options ?? {});
        const topK = opts.topK ?? 10;
        if (!Number.isInteger(topK) || topK < 1 || topK > 10) {
            throw new RadarError("invalid-filter", "topK must be an integer between 1 and 10");
        }
        if (!this.store.isInitialized()) {
            throw new RadarError("work-not-found", `work "${workUid}" does not exist`);
        }
        const work = this.store.getWork(workUid);
        if (work === null) {
            throw new RadarError("work-not-found", `work "${workUid}" does not exist`);
        }
        const items = this.store.readHotParagraphs(workUid, {
            topK,
            startChapter: opts.startChapter,
            endChapter: opts.endChapter,
            enforceModelBudget: opts.enforceModelBudget,
        });
        if (items.length === 0) {
            // 若该作品连完整章节语料都未采集，抛 no-chapter-corpus（若有章评但无段评，调用方工具可优雅回退读取精选章评）
            const toc = this.store.listWorkToc(workUid);
            const hasAnyCompleteChapter = toc.some((c) => c.visibility.body.status === "complete");
            if (!hasAnyCompleteChapter) {
                throw new RadarError("no-chapter-corpus", `work "${workUid}" has no collected chapters or paragraph comment corpus yet`);
            }
        }
        return items;
    }

    verifyTextEvidenceRef(ref: TextEvidenceRef) {
        if (!this.store.isInitialized()) {
            throw new RadarError("work-not-found", `work "${ref.workUid}" does not exist`);
        }
        return this.store.verifyTextEvidenceRef(ref);
    }

    previewStyleLab(options: {readonly filter?: StyleLabExportFilter; readonly includeSampleRows?: boolean} = {}) {
        if (!this.store.isInitialized()) {
            return {
                schemaVersion: "nb-stylelab-corpus-v1" as const,
                paraScope: "full_chapter_paragraphs" as const,
                eligibleWorks: 0,
                eligibleChapters: 0,
                eligibleParagraphRows: 0,
                eligibleBookReviews: 0,
                excludedCounts: {
                    locked_or_uncollected_chapters: 0,
                    partial_para_visibility_chapters: 0,
                    permission_excluded_chapters: 0,
                },
                redactionRuleVersion: REDACTION_RULE_VERSION,
                saltGeneration: 1,
                rightsScope: "private_local_research" as const,
            };
        }
        return previewStyleLabCorpus(this.store, options);
    }

    exportStyleLab(options: {
        readonly outDir?: string;
        readonly isExternalCaller?: boolean;
        readonly hideLocalPaths?: boolean;
        readonly filter?: StyleLabExportFilter;
    } = {}): StyleLabManifest {
        if (!this.store.isInitialized()) {
            if (options.isExternalCaller === true && options.outDir !== undefined && options.outDir.trim() !== "") {
                throw new RadarError(
                    "export-path-disallowed-for-external",
                    "external Agent/MCP callers are not allowed to specify a custom disk export path outDir",
                );
            }
            throw new RadarError("no-snapshots", "radar database has not been initialized yet");
        }
        this.store.assertSufficientDiskSpace();
        return exportStyleLabCorpus(this.store, {
            radarDir: this.radarDir,
            outDir: options.outDir,
            isExternalCaller: options.isExternalCaller,
            hideLocalPaths: options.hideLocalPaths,
            filter: options.filter,
        });
    }

    rotateSalt(): {readonly saltGeneration: number} {
        const nextGen = this.store.incrementSaltGeneration();
        rotateLocalSalt(this.radarDir);
        return {saltGeneration: nextGen};
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Phase 2 看板四大 `< 1 MiB` 有界只读远程查询与研究闭环动作（radar.dashboard-ui）
    // ─────────────────────────────────────────────────────────────────────────

    async queryDashboardOverview(query: DashboardOverviewQuery): Promise<DashboardOverviewResponse> {
        if (!isValidPlatformId(query.platform)) {
            throw new RadarError("invalid-filter", `invalid platform identifier "${query.platform}"`);
        }
        const compareDays = query.compareDays ?? 1;
        const genderChannel = query.genderChannel ?? "mixed";
        const boardScope = query.boardScope ?? "__merged__";
        const isMergedOverview = boardScope === "__merged__";

        const platforms = [...this.resolvePlatformCatalog(false)];
        const cdpStatus = this.cdp !== null ? await this.cdp.probeStatus() : this.defaultDisconnectedCdpStatus();

        let declInfo: ReturnType<RadarCoordinator["resolveDeclarationAndLiteral"]> | null = null;
        try {
            declInfo = this.resolveDeclarationAndLiteral(query.platform);
        } catch {
            declInfo = null;
        }

        const dbInitialized = this.store.isInitialized();
        if (!dbInitialized || declInfo === null) {
            const emptyResp: DashboardOverviewResponse = {
                databaseInitialized: dbInitialized,
                platforms,
                availableDates: [],
                sliceContext: {
                    platform: query.platform,
                    genderChannel,
                    boardScope,
                    isMergedOverview,
                    snapshotDate: null,
                    observedAt: null,
                    sliceIds: [],
                    compareDays,
                    actualCompareDate: null,
                },
                literalSnapshot: declInfo?.literalSnapshot ?? null,
                boards: declInfo ? [...declInfo.declaration.boards] : [],
                metrics: declInfo ? [...declInfo.declaration.metrics] : [],
                headline: {
                    observedAt: null,
                    coveredBoardCount: 0,
                    uniqueWorkCount: 0,
                    comparableWorkCount: 0,
                    newEntryCount: 0,
                    uncollectedBoardLabels: declInfo
                        ? declInfo.declaration.boards
                              .filter((b) => b.includeInHeatAggregation !== false)
                              .map((b) => declInfo!.literalSnapshot.boardLabels[b.boardId] ?? resolveRadarTextLiteral(b.displayName))
                        : [],
                },
                overview: null,
                genreDailySeries: [],
                watchlistCount: 0,
                savedFilters: [],
                cdp: cdpStatus,
            };
            return assertUnderRpcFrameLimit(emptyResp, "queryDashboardOverview");
        }

        const availableDates = [...this.store.listAvailableSnapshotDates(query.platform)];
        const watchlistCount = this.store.listStarredWorks(query.platform).length;
        const savedFilters = [...this.store.listSavedFilters(query.platform)];
        const latestBoardSummaries = this.store.listBoardLatestSliceSummaries?.(query.platform) ?? [];
        const latestSummaryByBoard = new Map(latestBoardSummaries.map((s) => [s.boardId, s]));

        let activeSlices: readonly BoardSlice[] = [];
        let targetDate: string | null = null;

        if (query.explicitSliceIds !== undefined && query.explicitSliceIds.length > 0) {
            const found = this.store.getSlicesByIds(query.explicitSliceIds);
            if (found.missingSliceIds.length > 0) {
                throw new RadarError(
                    "slice-expired",
                    `requested sliceIds have expired or been cleaned up: ${found.missingSliceIds.join(", ")}`,
                );
            }
            activeSlices = found.slices.filter((s) => s.platform === query.platform);
            targetDate = activeSlices[0]?.snapshotDate ?? query.snapshotDate ?? (availableDates[0] ?? null);
        } else {
            targetDate = query.snapshotDate ?? (availableDates[0] ?? null);
            if (targetDate !== null) {
                activeSlices = this.store.listActiveSlices({
                    platform: query.platform,
                    snapshotDate: targetDate,
                    ...(isMergedOverview ? {} : {boardId: boardScope}),
                    ...(genderChannel !== "mixed" ? {genderChannel} : {}),
                });
            }
        }

        const buildBoardSliceStatus = (currentSlices: readonly BoardSlice[]): DashboardBoardSliceStatusItem[] => {
            const currByBoard = new Map<string, BoardSlice>();
            for (const cs of currentSlices) {
                if (!currByBoard.has(cs.boardId)) currByBoard.set(cs.boardId, cs);
            }
            return declInfo!.declaration.boards.map((b) => {
                const latest = latestSummaryByBoard.get(b.boardId);
                const curr = currByBoard.get(b.boardId);
                return {
                    boardId: b.boardId,
                    latestSnapshotDate: latest?.latestSnapshotDate ?? null,
                    latestObservedAt: latest?.latestObservedAt ?? null,
                    latestModeUsed: latest?.latestModeUsed ?? null,
                    inCurrentView: curr !== undefined,
                    currentSliceMode: curr?.modeUsed ?? null,
                };
            });
        };

        if (targetDate === null) {
            const noSliceResp: DashboardOverviewResponse = {
                databaseInitialized: true,
                platforms,
                availableDates: [],
                sliceContext: {
                    platform: query.platform,
                    genderChannel,
                    boardScope,
                    isMergedOverview,
                    snapshotDate: null,
                    observedAt: null,
                    sliceIds: [],
                    sliceModes: [],
                    hasExcerptSlice: false,
                    compareDays,
                    actualCompareDate: null,
                },
                boardSliceStatus: buildBoardSliceStatus([]),
                literalSnapshot: declInfo.literalSnapshot,
                boards: [...declInfo.declaration.boards],
                metrics: [...declInfo.declaration.metrics],
                headline: {
                    observedAt: null,
                    coveredBoardCount: 0,
                    uniqueWorkCount: 0,
                    comparableWorkCount: 0,
                    newEntryCount: 0,
                    uncollectedBoardLabels: declInfo.declaration.boards
                        .filter((b) => b.includeInHeatAggregation !== false)
                        .map((b) => declInfo!.literalSnapshot.boardLabels[b.boardId] ?? resolveRadarTextLiteral(b.displayName)),
                },
                overview: null,
                genreDailySeries: [],
                watchlistCount,
                savedFilters,
                cdp: cdpStatus,
            };
            return assertUnderRpcFrameLimit(noSliceResp, "queryDashboardOverview");
        }

        const sliceIds = activeSlices.map((s) => s.sliceId);
        const sliceModes = [...new Set(activeSlices.map((s) => s.modeUsed))];
        const hasExcerptSlice = activeSlices.some((s) => s.status === "excerpt_only");
        const actualCompareDate = this.store.getBaselineSnapshotDate(query.platform, targetDate, compareDays);

        let overviewReport: PlatformOverviewReport | null = null;
        if (sliceIds.length > 0) {
            overviewReport = this.overview({
                platform: query.platform,
                sliceIds,
                boardId: isMergedOverview ? undefined : boardScope,
                genderChannel: genderChannel !== "mixed" ? genderChannel : undefined,
                compareDays,
            });
        }

        const coveredBoardIds = new Set(activeSlices.map((s) => s.boardId));
        const uncollectedBoardLabels = declInfo.declaration.boards
            .filter((b) => b.includeInHeatAggregation !== false)
            .filter((b) => (genderChannel === "mixed" || b.genderChannel === genderChannel || b.genderChannel === "mixed"))
            .filter((b) => !coveredBoardIds.has(b.boardId))
            .map((b) => declInfo!.literalSnapshot.boardLabels[b.boardId] ?? resolveRadarTextLiteral(b.displayName));

        const sliceEntries = sliceIds.length > 0 ? this.store.readEntriesForSlices(sliceIds) : [];
        const baselineSlices = actualCompareDate !== null
            ? this.store.listActiveSlices({
                  platform: query.platform,
                  snapshotDate: actualCompareDate,
                  ...(isMergedOverview ? {} : {boardId: boardScope}),
                  ...(genderChannel !== "mixed" ? {genderChannel} : {}),
              })
            : [];
        const baselineEntries = baselineSlices.length > 0
            ? this.store.readEntriesForSlices(baselineSlices.map((s) => s.sliceId))
            : [];

        const boardById = new Map(declInfo.declaration.boards.map((b) => [b.boardId, b]));
        const metricByKey = new Map(declInfo.declaration.metrics.map((m) => [m.key, m]));
        const comparisonEval = this.evaluateSameBoardComparisons({
            targetDate,
            baselineDate: actualCompareDate,
            sliceEntries,
            baselineEntries,
            boardById,
            metricByKey,
        });

        const uniqueSliceWorkUids = new Set(sliceEntries.map((e) => e.work.workUid));
        const observedAt = activeSlices.reduce<string | null>(
            (latest, s) => (latest === null || s.observedAt > latest ? s.observedAt : latest),
            null,
        );

        const headline: DashboardFactHeadline = {
            observedAt,
            coveredBoardCount: coveredBoardIds.size,
            uniqueWorkCount: uniqueSliceWorkUids.size,
            comparableWorkCount: comparisonEval.comparableWorkUids.size,
            newEntryCount: overviewReport?.trends.entered.length ?? 0,
            uncollectedBoardLabels,
        };

        const sliceContext: DashboardSliceContext = {
            platform: query.platform,
            genderChannel,
            boardScope,
            isMergedOverview,
            snapshotDate: targetDate,
            observedAt,
            sliceIds,
            sliceModes,
            hasExcerptSlice,
            compareDays,
            actualCompareDate,
        };

        const genreDailySeries = this.computeGenreDailyTrendSeries({
            platform: query.platform,
            availableDatesDesc: availableDates,
            upToDate: targetDate,
            maxDays: Math.max(7, compareDays),
            boardId: isMergedOverview ? undefined : boardScope,
            genderChannel,
            lockedEntriesForUpToDate: sliceIds.length > 0 ? sliceEntries : undefined,
            targetMetricKey: overviewReport?.primaryMetric?.key ?? declInfo.declaration.primaryHeatMetric,
            boardById,
        });

        return assertUnderRpcFrameLimit(
            {
                databaseInitialized: true,
                platforms,
                availableDates,
                sliceContext,
                boardSliceStatus: buildBoardSliceStatus(activeSlices),
                literalSnapshot: declInfo.literalSnapshot,
                boards: [...declInfo.declaration.boards],
                metrics: [...declInfo.declaration.metrics],
                headline,
                overview: overviewReport,
                genreDailySeries: [...genreDailySeries],
                watchlistCount,
                savedFilters,
                cdp: cdpStatus,
            },
            "queryDashboardOverview",
        );
    }

    private selectDeclarativeDefaultMetricKeys(metricDescriptors: readonly MetricDescriptor[]): readonly string[] {
        const nonDerived = metricDescriptors.filter((m) => m.derivedRatio === undefined);
        const derived = metricDescriptors.filter((m) => m.derivedRatio !== undefined);

        const chosenCore: string[] = [];
        for (const m of nonDerived) {
            if (m.primary === true && !chosenCore.includes(m.key)) {
                chosenCore.push(m.key);
                if (chosenCore.length >= 2) break;
            }
        }
        if (chosenCore.length < 2) {
            for (const m of nonDerived) {
                if (chosenCore.includes(m.key)) continue;
                // 优先选取支持分位数/中位数聚合的量度或非数值分级指标，避免把纯差值辅助字段挤占核心两列
                if (m.allowedOps?.includes("median") === true || m.valueKind !== "number") {
                    chosenCore.push(m.key);
                    if (chosenCore.length >= 2) break;
                }
            }
        }
        if (chosenCore.length === 0 && nonDerived[0] !== undefined) {
            chosenCore.push(nonDerived[0].key);
        }

        return [
            ...chosenCore.slice(0, 2),
            ...derived.slice(0, 1).map((m) => m.key),
        ];
    }

    private evaluateSameBoardComparisons(input: {
        readonly targetDate: string;
        readonly baselineDate: string | null;
        readonly sliceEntries: readonly NormalizedRankEntry[];
        readonly baselineEntries: readonly NormalizedRankEntry[];
        readonly boardById: ReadonlyMap<string, RadarBoardDescriptor>;
        readonly metricByKey: ReadonlyMap<string, MetricDescriptor>;
    }): {
        readonly comparableWorkUids: Set<string>;
        readonly baselineByBoardKeyAndWork: Map<string, NormalizedRankEntry>;
        readonly resetKindByBoardKey: Map<string, "monthly" | "weekly" | null>;
    } {
        const comparableWorkUids = new Set<string>();
        const baselineByBoardKeyAndWork = new Map<string, NormalizedRankEntry>();
        const resetKindByBoardKey = new Map<string, "monthly" | "weekly" | null>();

        if (input.baselineDate === null || input.baselineDate === input.targetDate || input.baselineEntries.length === 0) {
            return {comparableWorkUids, baselineByBoardKeyAndWork, resetKindByBoardKey};
        }

        interface SubBoardBucket {
            readonly boardId: string;
            maxDepth: number;
            observedAt: string | null;
            sourcePeriodKey: string | null;
            hasAnyFiniteMetric: boolean;
            readonly byWork: Map<string, NormalizedRankEntry>;
        }

        const buildBuckets = (entries: readonly NormalizedRankEntry[]): Map<string, SubBoardBucket> => {
            const map = new Map<string, SubBoardBucket>();
            for (const e of entries) {
                const key = `${e.boardId}::${e.subGenreKey}`;
                const bDesc = input.boardById.get(e.boardId);
                const depth = Math.max(e.rankPos, e.coveredDepth ?? 0, bDesc?.plannedDepth ?? 0);
                let bucket = map.get(key);
                if (bucket === undefined) {
                    bucket = {
                        boardId: e.boardId,
                        maxDepth: depth,
                        observedAt: e.observedAt ?? null,
                        sourcePeriodKey: e.sourcePeriodKey ?? null,
                        hasAnyFiniteMetric: typeof e.primaryMetricValue === "number" && Number.isFinite(e.primaryMetricValue),
                        byWork: new Map(),
                    };
                    map.set(key, bucket);
                } else {
                    if (depth > bucket.maxDepth) bucket.maxDepth = depth;
                    if (e.observedAt && (bucket.observedAt === null || e.observedAt > bucket.observedAt)) {
                        bucket.observedAt = e.observedAt;
                    }
                    if (bucket.sourcePeriodKey === null && e.sourcePeriodKey) {
                        bucket.sourcePeriodKey = e.sourcePeriodKey;
                    }
                    if (typeof e.primaryMetricValue === "number" && Number.isFinite(e.primaryMetricValue)) {
                        bucket.hasAnyFiniteMetric = true;
                    }
                }
                const prev = bucket.byWork.get(e.work.workUid);
                if (prev === undefined || e.rankPos < prev.rankPos) {
                    bucket.byWork.set(e.work.workUid, e);
                }
            }
            return map;
        };

        const currBuckets = buildBuckets(input.sliceEntries);
        const baseBuckets = buildBuckets(input.baselineEntries);

        for (const [bKey, baseB] of baseBuckets.entries()) {
            for (const [uid, be] of baseB.byWork.entries()) {
                baselineByBoardKeyAndWork.set(`${bKey}::${uid}`, be);
            }
        }

        for (const [bKey, currB] of currBuckets.entries()) {
            const baseB = baseBuckets.get(bKey);
            const boardDesc = input.boardById.get(currB.boardId);
            const metricKey = boardDesc?.primaryMetricKey ?? null;
            const mDesc = metricKey !== null ? input.metricByKey.get(metricKey) : undefined;

            const isWeekly = boardDesc?.periodKind === "weekly_reset" || mDesc?.temporalKind === "periodic_weekly";
            const isMonthly = boardDesc?.periodKind === "monthly_reset" || mDesc?.temporalKind === "periodic_monthly";

            let resetKind: "monthly" | "weekly" | null = null;
            if ((isWeekly || isMonthly) && baseB !== undefined) {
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
                const pKind = boardDesc?.periodKind ?? (isWeekly ? "weekly_reset" : "monthly_reset");
                const currPeriod = currB.sourcePeriodKey ??
                    computeSourcePeriodKey(resolvePeriodTs(currB.observedAt, input.targetDate), pKind, boardDesc?.resetRule);
                const basePeriod = baseB.sourcePeriodKey ??
                    computeSourcePeriodKey(resolvePeriodTs(baseB.observedAt, input.baselineDate), pKind, boardDesc?.resetRule);
                if (currPeriod !== basePeriod) {
                    resetKind = isWeekly ? "weekly" : "monthly";
                }
            }
            resetKindByBoardKey.set(bKey, resetKind);

            if (baseB === undefined) continue;
            const commonDepth = Math.min(currB.maxDepth, baseB.maxDepth);
            const requiresSameValidMetric =
                metricKey !== null && currB.hasAnyFiniteMetric && baseB.hasAnyFiniteMetric;

            for (const [uid, ce] of currB.byWork.entries()) {
                if (ce.rankPos > commonDepth) continue;
                const be = baseB.byWork.get(uid);
                if (be === undefined || be.rankPos > commonDepth) continue;

                if (requiresSameValidMetric) {
                    const currValid = typeof ce.primaryMetricValue === "number" && Number.isFinite(ce.primaryMetricValue);
                    const baseValid = typeof be.primaryMetricValue === "number" && Number.isFinite(be.primaryMetricValue);
                    if (!currValid || !baseValid || ce.primaryMetricKey !== be.primaryMetricKey) {
                        continue;
                    }
                }
                comparableWorkUids.add(uid);
            }
        }

        return {comparableWorkUids, baselineByBoardKeyAndWork, resetKindByBoardKey};
    }

    private resolveFrozenWorksForSlices(
        workUids: readonly string[],
        sliceIds?: readonly string[],
    ): {
        readonly targetDate: string | null;
        readonly worksByUid: Map<string, {
            readonly work: NormalizedWork;
            readonly latestLiveTitle: string | null;
            readonly inCurrentSlices: boolean;
        }>;
    } {
        let targetDate: string | null = null;
        let maxObservedAt: string | null = null;
        const frozenEntryByUid = new Map<string, NormalizedRankEntry>();

        if (sliceIds !== undefined && sliceIds.length > 0) {
            const found = this.store.getSlicesByIds(sliceIds);
            if (found.missingSliceIds.length > 0) {
                throw new RadarError(
                    "slice-expired",
                    `historical sliceIds have expired or been cleaned up: ${found.missingSliceIds.join(", ")}`,
                );
            }
            for (const s of found.slices) {
                if (targetDate === null || s.snapshotDate > targetDate) targetDate = s.snapshotDate;
                if (maxObservedAt === null || s.observedAt > maxObservedAt) maxObservedAt = s.observedAt;
            }
            const entries = this.store.readEntriesForSlices(sliceIds);
            for (const e of entries) {
                const prev = frozenEntryByUid.get(e.work.workUid);
                if (prev === undefined || e.rankPos < prev.rankPos) {
                    frozenEntryByUid.set(e.work.workUid, e);
                }
            }
        }

        const worksByUid = new Map<string, {
            readonly work: NormalizedWork;
            readonly latestLiveTitle: string | null;
            readonly inCurrentSlices: boolean;
        }>();

        for (const uid of workUids) {
            const liveWork = this.store.getWork(uid);
            if (liveWork === null) {
                throw new RadarError("work-not-found", `work "${uid}" does not exist`);
            }

            let matchedFrozen = frozenEntryByUid.get(uid) ?? null;
            const inCurrentSlices = sliceIds === undefined || sliceIds.length === 0 ? true : matchedFrozen !== null;

            // 若当前查看的是历史日期而该书未在当前锁定切片中（例如回看历史日期下的盯盘掉榜书），回退查找截至 targetDate 的最近冻结快照
            if (matchedFrozen === null && targetDate !== null) {
                const lastApps = this.store.readLastAppearancesOnOrBefore?.(liveWork.platform, targetDate, [uid]);
                const lastApp = lastApps?.get(uid);
                if (lastApp !== undefined) {
                    const fallbackSlices = this.store.listActiveSlices({
                        platform: liveWork.platform,
                        snapshotDate: lastApp.snapshotDate,
                        boardId: lastApp.boardId,
                    });
                    if (fallbackSlices.length > 0) {
                        const fallbackEntries = this.store.readEntriesForSlices(fallbackSlices.map((s) => s.sliceId));
                        matchedFrozen = fallbackEntries.find((e) => e.work.workUid === uid) ?? null;
                    }
                }
            }

            if (matchedFrozen !== null) {
                const cutoffIso = maxObservedAt ?? (targetDate !== null ? `${targetDate}T23:59:59.999Z` : null);
                const historicalFormerTitles = (liveWork.formerTitles ?? []).filter((ft) => {
                    if (ft.title === matchedFrozen!.work.title) return false;
                    if (cutoffIso === null || !ft.observedAt) return true;
                    return ft.observedAt <= cutoffIso;
                });
                const mergedFrozen: NormalizedWork = {
                    ...matchedFrozen.work,
                    formerTitles: historicalFormerTitles,
                    isStarred: liveWork.isStarred,
                    watchNote: liveWork.watchNote,
                    watchBaselineSliceId: liveWork.watchBaselineSliceId,
                };
                worksByUid.set(uid, {
                    work: mergedFrozen,
                    latestLiveTitle: liveWork.title !== mergedFrozen.title ? liveWork.title : null,
                    inCurrentSlices,
                });
            } else {
                worksByUid.set(uid, {
                    work: liveWork,
                    latestLiveTitle: null,
                    inCurrentSlices,
                });
            }
        }

        return {targetDate, worksByUid};
    }

    private computeGenreDailyTrendSeries(options: {
        readonly platform: PlatformId;
        readonly availableDatesDesc: readonly string[];
        readonly upToDate: string;
        readonly maxDays: number;
        readonly boardId?: string;
        readonly genderChannel: GenderChannel;
        readonly lockedEntriesForUpToDate?: readonly NormalizedRankEntry[];
        readonly targetMetricKey: string | null;
        readonly boardById: ReadonlyMap<string, RadarBoardDescriptor>;
    }): readonly GenreDailyTrendSeries[] {
        const selectedDates = options.availableDatesDesc
            .filter((d) => d <= options.upToDate)
            .slice(0, Math.min(30, options.maxDays))
            .reverse();
        if (selectedDates.length === 0 && (options.lockedEntriesForUpToDate?.length ?? 0) > 0) {
            selectedDates.push(options.upToDate);
        }
        if (selectedDates.length === 0) return [];

        const perDateByGenre = new Map<string, Map<string, Map<string, number>>>();
        const allGenres = new Set<string>();

        for (const date of selectedDates) {
            let entries: readonly NormalizedRankEntry[];
            if (date === options.upToDate && options.lockedEntriesForUpToDate !== undefined) {
                entries = options.lockedEntriesForUpToDate;
            } else {
                const slices = this.store.listActiveSlices({
                    platform: options.platform,
                    snapshotDate: date,
                    boardId: options.boardId,
                    ...(options.genderChannel !== "mixed" ? {genderChannel: options.genderChannel} : {}),
                });
                if (slices.length === 0) continue;
                entries = this.store.readEntriesForSlices(slices.map((s) => s.sliceId));
            }

            const byGenre = new Map<string, Map<string, number>>();
            for (const e of entries) {
                if (e.work.isNonfictionFlag) continue;
                const bDesc = options.boardById.get(e.boardId);
                if (bDesc?.includeInHeatAggregation === false) continue;
                if (
                    options.genderChannel !== "mixed" &&
                    bDesc !== undefined &&
                    bDesc.genderChannel !== "mixed" &&
                    bDesc.genderChannel !== options.genderChannel
                ) {
                    continue;
                }
                if (
                    options.genderChannel !== "mixed" &&
                    e.work.genderChannel !== "mixed" &&
                    e.work.genderChannel !== options.genderChannel
                ) {
                    continue;
                }
                // 仅聚合同一主指标口径的数值，杜绝混合多榜时异量纲数值混画在同一条趋势线上
                const matchesMetric =
                    options.targetMetricKey === null || e.primaryMetricKey === options.targetMetricKey;
                const genre = e.work.mainCategory.trim() || "未分类";
                allGenres.add(genre);
                let workMap = byGenre.get(genre);
                if (workMap === undefined) {
                    workMap = new Map();
                    byGenre.set(genre, workMap);
                }
                if (matchesMetric && typeof e.primaryMetricValue === "number" && Number.isFinite(e.primaryMetricValue)) {
                    const prev = workMap.get(e.work.workUid);
                    if (prev === undefined || Number.isNaN(prev) || e.primaryMetricValue > prev) {
                        workMap.set(e.work.workUid, e.primaryMetricValue);
                    }
                } else if (!workMap.has(e.work.workUid)) {
                    workMap.set(e.work.workUid, Number.NaN);
                }
            }
            if (byGenre.size > 0) {
                perDateByGenre.set(date, byGenre);
            }
        }

        const seriesList: GenreDailyTrendSeries[] = [];
        for (const genre of [...allGenres].slice(0, 12)) {
            const points: GenreDailyTrendSeries["points"][number][] = [];
            let prevWorkMap: Map<string, number> | null = null;

            for (const date of selectedDates) {
                const workMap = perDateByGenre.get(date)?.get(genre);
                if (workMap === undefined) continue;
                const validValues = [...workMap.values()].filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
                const boardMedian = validValues.length >= 3 ? computeLinearQuantile(validValues, 0.5) : null;

                let matchedSampleMedian: number | null = null;
                let matchedSampleMedianDelta: number | null = null;
                let matchedCount = 0;
                if (prevWorkMap !== null) {
                    const matchedCurr: number[] = [];
                    const matchedDeltas: number[] = [];
                    for (const [uid, val] of workMap.entries()) {
                        const prevVal = prevWorkMap.get(uid);
                        if (Number.isFinite(val) && prevVal !== undefined && Number.isFinite(prevVal)) {
                            matchedCurr.push(val);
                            matchedDeltas.push(val - prevVal);
                        }
                    }
                    matchedCount = matchedDeltas.length;
                    if (matchedCurr.length >= 3) {
                        matchedCurr.sort((a, b) => a - b);
                        matchedSampleMedian = computeLinearQuantile(matchedCurr, 0.5);
                    }
                    if (matchedDeltas.length > 0) {
                        matchedDeltas.sort((a, b) => a - b);
                        matchedSampleMedianDelta = computeLinearQuantile(matchedDeltas, 0.5);
                    }
                }
                points.push({
                    snapshotDate: date,
                    boardMedian,
                    matchedSampleMedian,
                    matchedSampleMedianDelta,
                    matchedCount,
                    workCount: workMap.size,
                });
                prevWorkMap = workMap;
            }
            if (points.length > 0) {
                seriesList.push({genre, points});
            }
        }
        return seriesList;
    }

    queryBoardWorksPage(query: BoardWorksPageQuery): BoardWorksPageResponse {
        if (!isValidPlatformId(query.platform)) {
            throw new RadarError("invalid-filter", `invalid platform identifier "${query.platform}"`);
        }
        const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 50));
        const compareDays = query.compareDays ?? 1;

        if (!this.store.isInitialized()) {
            if (query.cursor !== undefined && query.cursor !== null && query.cursor !== "") {
                throw new RadarError("cursor-invalid", "pagination cursor is invalid for empty database");
            }
            return {
                totalMatched: 0,
                nextCursor: null,
                trendAvailable: false,
                ...(query.checkMembershipWorkUid ? {checkedWorkInMatchedSet: false} : {}),
                rows: [],
            };
        }

        const declInfo = this.resolveDeclarationAndLiteral(query.platform);
        const metricDescriptors = declInfo.declaration.metrics;
        const metricByKey = new Map<string, MetricDescriptor>(metricDescriptors.map((m) => [m.key, m]));
        const boardById = new Map(declInfo.declaration.boards.map((b) => [b.boardId, b]));

        let slices: readonly BoardSlice[] = [];
        if (query.sliceIds.length > 0) {
            const found = this.store.getSlicesByIds(query.sliceIds);
            if (found.missingSliceIds.length > 0) {
                throw new RadarError(
                    "slice-expired",
                    `historical sliceIds have expired or been cleaned up: ${found.missingSliceIds.join(", ")}`,
                );
            }
            slices = found.slices;
        }

        const distinctBoardIds = [...new Set(slices.map((s) => s.boardId))];
        const singleBoardId = distinctBoardIds.length === 1 ? distinctBoardIds[0]! : null;
        const targetDate = slices[0]?.snapshotDate ?? this.store.getLatestSnapshotDate(query.platform) ?? this.todayStamp();
        const baselineDate = this.store.getBaselineSnapshotDate(query.platform, targetDate, compareDays);
        const trendAvailable = baselineDate !== null;

        const sliceEntries = slices.length > 0 ? this.store.readEntriesForSlices(slices.map((s) => s.sliceId)) : [];
        const baselineSlices = baselineDate !== null
            ? this.store.listActiveSlices({
                  platform: query.platform,
                  snapshotDate: baselineDate,
                  ...(singleBoardId !== null ? {boardId: singleBoardId} : {}),
              })
            : [];
        const baselineEntries = baselineSlices.length > 0
            ? this.store.readEntriesForSlices(baselineSlices.map((s) => s.sliceId))
            : [];

        const trends = slices.length > 0
            ? computeBoardTrends({
                  targetDate,
                  baselineDate,
                  requestedCompareDays: compareDays,
                  currentEntries: sliceEntries,
                  baselineEntries,
                  boardById,
                  metricByKey,
              })
            : null;

        const newEntrySet = new Set(trends?.entered.map((e) => e.workUid) ?? []);
        const comparisonEval = this.evaluateSameBoardComparisons({
            targetDate,
            baselineDate,
            sliceEntries,
            baselineEntries,
            boardById,
            metricByKey,
        });

        const resolveBoardLabel = (bId: string | null): string | null => {
            if (bId === null) return null;
            const snapLabel = declInfo.literalSnapshot.boardLabels[bId];
            if (snapLabel !== undefined && snapLabel !== "") return snapLabel;
            const bDesc = boardById.get(bId);
            return bDesc !== undefined ? resolveRadarTextLiteral(bDesc.displayName) : bId;
        };

        interface AggregatedCandidate {
            readonly work: NormalizedWork;
            readonly rankPos: number | null;
            readonly boardId: string | null;
            readonly subGenreKey: string | null;
            readonly lastObservedBoardId: string | null;
            readonly primaryMetricKey: string | null;
            readonly primaryMetricValue: number | null;
            readonly fullMetrics: Record<string, number | string | boolean | null>;
            readonly watchlistStatusBadge: string | null;
            readonly isDroppedWatchlistRow: boolean;
        }

        const candidatesByUid = new Map<string, AggregatedCandidate>();
        for (const entry of sliceEntries) {
            const existing = candidatesByUid.get(entry.work.workUid);
            const fullMetrics = materializeDerivedMetrics(
                metricDescriptors,
                {
                    ...entry.extraMetrics,
                    ...(entry.primaryMetricKey !== null && entry.primaryMetricValue !== null
                        ? {[entry.primaryMetricKey]: entry.primaryMetricValue}
                        : {}),
                },
                entry.work.wordCount,
            );
            if (existing === undefined || (existing.rankPos !== null && entry.rankPos < existing.rankPos)) {
                candidatesByUid.set(entry.work.workUid, {
                    work: entry.work,
                    rankPos: entry.rankPos,
                    boardId: entry.boardId,
                    subGenreKey: entry.subGenreKey,
                    lastObservedBoardId: entry.boardId,
                    primaryMetricKey: entry.primaryMetricKey,
                    primaryMetricValue: entry.primaryMetricValue,
                    fullMetrics,
                    // 曾用名由行上的 `formerTitles` 呈现，这里只写盯盘状态
                    watchlistStatusBadge: !declInfo.active ? "数据源已停用（历史只读）" : null,
                    isDroppedWatchlistRow: false,
                });
            }
        }

        // `★ 盯盘池` 跨日防丢保障：即使作品已掉出本榜、当日未采、改书名或源已停用，仍完整列出并严格隔离历史指标与当前指标列（radar.dashboard-ui 输出 7）
        if (query.watchlistOnly === true) {
            const starredWorks = this.store.listStarredWorks(query.platform);
            const missingStarred = starredWorks.filter((sw) => !candidatesByUid.has(sw.workUid));
            if (missingStarred.length > 0) {
                const lastApps = this.store.readLastAppearancesOnOrBefore?.(
                    query.platform,
                    targetDate,
                    missingStarred.map((sw) => sw.workUid),
                    singleBoardId,
                ) ?? new Map();
                const collectedBoardsOnTargetDate = new Set(
                    this.store.listActiveSlices({platform: query.platform, snapshotDate: targetDate}).map((s) => s.boardId),
                );

                for (const sw of missingStarred) {
                    const lastApp = lastApps.get(sw.workUid);
                    const relevantBoardId = singleBoardId ?? lastApp?.boardId ?? null;
                    const boardWasCollectedToday = slices.length > 0 && (
                        relevantBoardId === null || collectedBoardsOnTargetDate.has(relevantBoardId)
                    );

                    let badge: string;
                    if (!declInfo.active) {
                        badge = "数据源已停用（历史只读）";
                    } else if (!boardWasCollectedToday) {
                        badge = lastApp !== undefined
                            ? `该榜当期未采（最后见于 ${lastApp.snapshotDate.slice(5)} #${String(lastApp.rankPos)}）`
                            : "今日未采";
                    } else {
                        badge = lastApp !== undefined
                            ? `已掉出本榜（最后见于 ${lastApp.snapshotDate.slice(5)} #${String(lastApp.rankPos)}）`
                            : "已掉出本榜";
                    }

                    // 掉榜/未采补行当前期指标全部留空（{}），绝不将历史 extraMetrics 渲染进当前值列
                    candidatesByUid.set(sw.workUid, {
                        work: sw,
                        rankPos: null,
                        boardId: null,
                        subGenreKey: null,
                        lastObservedBoardId: relevantBoardId,
                        primaryMetricKey: lastApp?.primaryMetricKey ?? sw.primaryMetricKey ?? declInfo.declaration.primaryHeatMetric,
                        primaryMetricValue: null,
                        fullMetrics: {},
                        watchlistStatusBadge: badge,
                        isDroppedWatchlistRow: true,
                    });
                }
            }
        }

        const allUids = [...candidatesByUid.keys()];
        const sampledCounts = this.store.countSampledChaptersByWork(allUids);
        const historyByWork = this.store.readWorkObservationHistory(query.platform, targetDate, 14);

        const kw = query.keyword?.trim().toLowerCase() ?? "";
        const filtered: AggregatedCandidate[] = [];

        for (const cand of candidatesByUid.values()) {
            const w = cand.work;
            if (query.watchlistOnly === true && !w.isStarred) continue;
            if (query.mainCategory !== undefined && query.mainCategory !== "" && w.mainCategory !== query.mainCategory) {
                continue;
            }
            if (query.serialStatus !== undefined && w.serialStatus !== query.serialStatus) continue;
            if (query.minWords !== undefined && (w.wordCount === null || w.wordCount < query.minWords)) continue;
            if (query.maxWords !== undefined && (w.wordCount === null || w.wordCount > query.maxWords)) continue;
            if (query.onlyWithSampledChapters === true && (sampledCounts.get(w.workUid) ?? 0) === 0) continue;
            if (query.onlyNewEntries === true && !newEntrySet.has(w.workUid)) continue;
            if (query.updatedWithinDays !== undefined && !wordCountGrew(historyByWork.get(w.workUid)?.wordCountSeries, targetDate, query.updatedWithinDays)) continue;
            if (query.onlyComparable === true && !comparisonEval.comparableWorkUids.has(w.workUid)) continue;

            if (query.tagsAll !== undefined && query.tagsAll.length > 0) {
                const tagSet = new Set(w.tags);
                if (!query.tagsAll.every((t) => tagSet.has(t))) continue;
            }
            if (query.tagsAny !== undefined && query.tagsAny.length > 0) {
                const tagSet = new Set(w.tags);
                if (!query.tagsAny.some((t) => tagSet.has(t))) continue;
            }
            if (query.tagsExclude !== undefined && query.tagsExclude.length > 0) {
                const tagSet = new Set(w.tags);
                if (query.tagsExclude.some((t) => tagSet.has(t))) continue;
            }

            if (kw !== "") {
                const matchesTitle = w.title.toLowerCase().includes(kw);
                const matchesAuthor = w.authorRaw.toLowerCase().includes(kw);
                const matchesFormer = (w.formerTitles ?? []).some((ft) => ft.title.toLowerCase().includes(kw));
                if (!matchesTitle && !matchesAuthor && !matchesFormer) continue;
            }

            filtered.push(cand);
        }

        const checkedWorkInMatchedSet = query.checkMembershipWorkUid !== undefined && query.checkMembershipWorkUid !== null && query.checkMembershipWorkUid !== ""
            ? filtered.some((c) => c.work.workUid === query.checkMembershipWorkUid)
            : undefined;

        const sortField = query.sortField ?? "rankPos";
        const sortDir = query.sortDir ?? (sortField === "rankPos" ? "asc" : "desc");

        const extractSortNumber = (c: AggregatedCandidate): number | null => {
            if (sortField === "rankPos") return c.rankPos;
            if (sortField === "wordCount") return c.work.wordCount;
            if (sortField === "primaryMetricValue") return c.primaryMetricValue;
            if (sortField === "heatPer10kWords") return computeHeatPer10kWords(c.primaryMetricValue, c.work.wordCount);
            const mv = c.fullMetrics[sortField];
            return typeof mv === "number" && Number.isFinite(mv) ? mv : null;
        };

        // 空指标值在升序和降序下均固定排在末尾（NULLS LAST），同值按原榜名次与 workUid 稳定排序（radar.dashboard-ui 输出 9）
        filtered.sort((a, b) => {
            const va = extractSortNumber(a);
            const vb = extractSortNumber(b);
            if (va === null && vb !== null) return 1;
            if (va !== null && vb === null) return -1;
            if (va !== null && vb !== null && va !== vb) {
                return sortDir === "asc" ? va - vb : vb - va;
            }
            const ra = a.rankPos ?? Number.MAX_SAFE_INTEGER;
            const rb = b.rankPos ?? Number.MAX_SAFE_INTEGER;
            if (ra !== rb) return ra - rb;
            return a.work.workUid.localeCompare(b.work.workUid);
        });

        const filterSignature = createHash("sha256")
            .update(JSON.stringify({
                platform: query.platform,
                sliceIds: [...query.sliceIds].sort(),
                watchlistOnly: query.watchlistOnly ?? false,
                mainCategory: query.mainCategory ?? null,
                tagsAll: query.tagsAll ?? null,
                tagsAny: query.tagsAny ?? null,
                tagsExclude: query.tagsExclude ?? null,
                minWords: query.minWords ?? null,
                maxWords: query.maxWords ?? null,
                serialStatus: query.serialStatus ?? null,
                onlyWithSampledChapters: query.onlyWithSampledChapters ?? false,
                onlyNewEntries: query.onlyNewEntries ?? false,
                onlyComparable: query.onlyComparable ?? false,
                updatedWithinDays: query.updatedWithinDays ?? null,
                keyword: kw,
                sortField,
                sortDir,
            }), "utf8")
            .digest("hex")
            .slice(0, 16);

        let offset = 0;
        if (query.cursor !== undefined && query.cursor !== null && query.cursor !== "") {
            try {
                const decoded = JSON.parse(Buffer.from(query.cursor, "base64url").toString("utf8")) as {
                    readonly sig?: string;
                    readonly offset?: number;
                };
                if (
                    decoded.sig !== filterSignature ||
                    typeof decoded.offset !== "number" ||
                    !Number.isInteger(decoded.offset) ||
                    decoded.offset < 0
                ) {
                    throw new Error("mismatch");
                }
                offset = decoded.offset;
            } catch {
                throw new RadarError("cursor-invalid", "pagination cursor does not match active filter or sort state");
            }
        }

        const pageSlice = filtered.slice(offset, offset + pageSize);
        const nextOffset = offset + pageSlice.length;
        const nextCursor = nextOffset < filtered.length
            ? Buffer.from(JSON.stringify({sig: filterSignature, offset: nextOffset}), "utf8").toString("base64url")
            : null;

        // 默认窄投影：纯声明式选取至多 2 个核心指标 + 1 个派生比率列（radar.dashboard-ui 输出 4）
        const visibleKeys: readonly string[] = query.visibleMetricKeys !== undefined && query.visibleMetricKeys.length > 0
            ? query.visibleMetricKeys.slice(0, 8)
            : this.selectDeclarativeDefaultMetricKeys(metricDescriptors);

        const pageUids = pageSlice.map((c) => c.work.workUid);
        const scopeByWork = new Map<string, {readonly boardId: string | null; readonly primaryMetricKey: string | null}>();
        for (const c of pageSlice) {
            scopeByWork.set(c.work.workUid, {
                boardId: c.boardId ?? c.lastObservedBoardId,
                primaryMetricKey: c.primaryMetricKey,
            });
        }

        const missingMetricUids = pageSlice
            .filter((c) => c.primaryMetricValue === null)
            .map((c) => c.work.workUid);
        const lastKnownBeforeDate = pageSlice.some((c) => c.isDroppedWatchlistRow)
            ? `${targetDate}Z` // 盯盘掉榜行查询 <= targetDate 的最后有效热度
            : targetDate;
        const lastKnownMetrics = missingMetricUids.length > 0
            ? this.store.readLastKnownMetricsBefore(query.platform, lastKnownBeforeDate, missingMetricUids, scopeByWork)
            : new Map<string, {readonly date: string; readonly value: number}>();

        // 迷你走势时间窗严格同步顶栏比较窗（当 compareDays=1 且上一期跨了漏采日时覆盖至 actualIntervalDays）
        const actualCompareSpanDays = trends?.actualIntervalDays !== null && trends?.actualIntervalDays !== undefined
            ? Math.max(compareDays, trends.actualIntervalDays)
            : compareDays;
        const sparklinesByUid = trendAvailable && pageUids.length > 0
            ? this.store.readWorkSparklines(pageUids, singleBoardId, targetDate, actualCompareSpanDays, {
                  primaryMetricByWork: scopeByWork,
              })
            : new Map<string, readonly InlineSparklinePoint[]>();

        const rows: BoardWorkRowView[] = pageSlice.map((cand): BoardWorkRowView => {
            const w = cand.work;
            const boardKey = cand.boardId !== null && cand.subGenreKey !== null
                ? `${cand.boardId}::${cand.subGenreKey}`
                : null;
            const prev = boardKey !== null
                ? comparisonEval.baselineByBoardKeyAndWork.get(`${boardKey}::${w.workUid}`)
                : undefined;

            const rankDelta = trendAvailable && cand.rankPos !== null && prev !== undefined
                ? prev.rankPos - cand.rankPos
                : null;

            const resetKind = boardKey !== null
                ? (comparisonEval.resetKindByBoardKey.get(boardKey) ?? null)
                : null;
            const isPeriodicReset = resetKind !== null;

            let metricDeltaPct: number | null = null;
            if (
                trendAvailable &&
                !isPeriodicReset &&
                cand.primaryMetricKey !== null &&
                typeof cand.primaryMetricValue === "number" &&
                prev !== undefined &&
                prev.primaryMetricKey === cand.primaryMetricKey &&
                typeof prev.primaryMetricValue === "number" &&
                prev.primaryMetricValue > 0
            ) {
                metricDeltaPct = Math.round(((cand.primaryMetricValue - prev.primaryMetricValue) / prev.primaryMetricValue) * 10_000) / 100;
            }

            const visibleMetrics: Record<string, number | string | boolean | null> = {};
            for (const k of visibleKeys) {
                visibleMetrics[k] = cand.fullMetrics[k] ?? null;
            }

            // 连载区间日均净增字数
            let dailyWordsAvg: number | null = null;
            const wordSeries = historyByWork.get(w.workUid)?.wordCountSeries;
            if (wordSeries !== undefined && wordSeries.length >= 2) {
                const first = wordSeries[0]!;
                const last = wordSeries[wordSeries.length - 1]!;
                const spanDays = Math.max(1, (Date.parse(last.observedAt) - Date.parse(first.observedAt)) / 86_400_000);
                if (last.wordCount >= first.wordCount) {
                    dailyWordsAvg = Math.round((last.wordCount - first.wordCount) / spanDays);
                }
            }

            const lastKnown = cand.primaryMetricValue === null ? lastKnownMetrics.get(w.workUid) : undefined;
            const dbSpark = trendAvailable ? (sparklinesByUid.get(w.workUid) ?? []) : [];
            // 将末端 targetDate 点与当前锁定切片冻结值严格对齐（同日重采或查看旧切片时不出现曲线末端与表行不符）
            const alignedSpark: InlineSparklinePoint[] = trendAvailable
                ? [
                      ...dbSpark.filter((p) => p.date !== targetDate),
                      ...(cand.rankPos !== null
                          ? [{
                                date: targetDate,
                                rankPos: cand.rankPos,
                                metricValue: cand.primaryMetricValue,
                            }]
                          : []),
                  ].sort((a, b) => a.date.localeCompare(b.date))
                : [];
            const hasMetricSpark = alignedSpark.filter((p) => typeof p.metricValue === "number").length >= 2;

            return {
                workUid: w.workUid,
                platform: w.platform,
                platformWorkId: w.platformWorkId,
                title: w.title,
                formerTitles: w.formerTitles ? [...w.formerTitles] : [],
                author: w.authorRaw,
                authorTier: w.authorTier ?? null,
                mainCategory: w.mainCategory,
                subCategory: w.subCategory,
                tags: w.tags.slice(0, 6),
                honorBadges: w.honorBadges ? [...w.honorBadges] : [],
                serialStatus: w.serialStatus,
                wordCount: w.wordCount,
                dailyWordsAvg,
                firstPublishedAt: w.firstPublishedAt ?? null,
                isStarred: Boolean(w.isStarred),
                watchNote: w.watchNote ?? null,
                watchlistStatusBadge: cand.watchlistStatusBadge,
                rankPos: cand.rankPos,
                boardId: cand.boardId,
                boardLabel: resolveBoardLabel(cand.boardId),
                primaryMetricKey: cand.primaryMetricKey,
                // 严禁把昨日热度回填冒充今日热度（radar.dashboard-ui 输出 9）
                primaryMetricValue: cand.primaryMetricValue,
                lastKnownMetricDate: lastKnown?.date ?? null,
                lastKnownMetricValue: lastKnown?.value ?? null,
                visibleMetrics,
                rankDelta,
                metricDeltaPct,
                periodResetCrossed: isPeriodicReset,
                periodResetKind: resetKind,
                sparklineAxis: hasMetricSpark && !isPeriodicReset ? "metric" : "rank",
                sparkline: alignedSpark,
                sampledChapterCount: sampledCounts.get(w.workUid) ?? 0,
            };
        });

        return assertUnderRpcFrameLimit(
            {
                totalMatched: filtered.length,
                nextCursor,
                trendAvailable,
                ...(checkedWorkInMatchedSet !== undefined ? {checkedWorkInMatchedSet} : {}),
                rows,
            },
            "queryBoardWorksPage",
        );
    }

    queryWorkDossier(query: WorkDossierQuery): WorkDossierResponse {
        if (!this.store.isInitialized()) {
            throw new RadarError("work-not-found", `work "${query.workUid}" does not exist`);
        }

        const requestedUids = query.compareWorkUid !== undefined && query.compareWorkUid !== null && query.compareWorkUid !== ""
            ? [query.workUid, query.compareWorkUid]
            : [query.workUid];
        const frozenResolution = this.resolveFrozenWorksForSlices(requestedUids, query.sliceIds);
        const primaryResolved = frozenResolution.worksByUid.get(query.workUid)!;
        const work = primaryResolved.work;

        if (query.compareWorkUid !== undefined && query.compareWorkUid !== null && query.compareWorkUid !== "") {
            const cmp = frozenResolution.worksByUid.get(query.compareWorkUid)!.work;
            if (cmp.platform !== work.platform) {
                throw new RadarError(
                    "compare-incomparable",
                    `cannot compare works across platforms ("${work.platform}" vs "${cmp.platform}")`,
                );
            }
        }

        const declInfo = this.resolveDeclarationAndLiteral(work.platform);
        const inCurrentSliceSelection = primaryResolved.inCurrentSlices;

        const timeline = this.store.readWorkTimeline(work.workUid, {
            days: 30,
            ...(frozenResolution.targetDate !== null ? {upToDate: frozenResolution.targetDate} : {}),
            ...(query.boardScope !== undefined ? {boardId: query.boardScope} : {}),
            ...(query.sliceIds !== undefined && query.sliceIds.length > 0 ? {lockedSliceIds: query.sliceIds} : {}),
            includeReviews: false,
            ...(query.compareWorkUid ? {compareWorkUids: [query.compareWorkUid]} : {}),
        });

        const toc = [...this.store.listWorkToc(work.workUid)];
        const selectedChapterId = query.selectedChapterId ??
            toc.find((c) => c.visibility.body.status === "complete" && !c.isAuthorNoteOnly)?.chapterId ??
            toc.find((c) => c.visibility.body.status === "complete")?.chapterId ??
            null;

        const paragraphPulses = selectedChapterId !== null
            ? [...this.store.readChapterParagraphPulses(work.workUid, selectedChapterId)]
            : [];

        // 缺省定位本章首个非玩梗峰值段，否则回退第 0 段（radar.dashboard-ui 输入与前置条件 2）
        let defaultSelectedParaIndex: number | null = null;
        if (paragraphPulses.length > 0) {
            let best: {paraIndex: number; count: number} | null = null;
            for (const p of paragraphPulses) {
                if (!p.observed || p.isShortOrTailMeme || p.commentCount === null || p.commentCount <= 0) continue;
                if (best === null || p.commentCount > best.count) {
                    best = {paraIndex: p.paraIndex, count: p.commentCount};
                }
            }
            defaultSelectedParaIndex = best?.paraIndex ?? 0;
        }

        const reviewSummary = this.store.readBookReviewSummary(work.workUid);
        const studyNotes = [...this.store.listStudyNotes(`dossier:${work.workUid}`, work.workUid)];
        const genesisMapping = mapPlatformCategoryToGenesis({
            platform: work.platform,
            mainCategory: work.mainCategory,
            subCategory: work.subCategory,
            tags: work.tags,
            genderChannel: work.genderChannel,
        });

        return assertUnderRpcFrameLimit(
            {
                work,
                latestLiveTitle: primaryResolved.latestLiveTitle,
                inCurrentSliceSelection,
                platformActive: declInfo.active,
                literalSnapshot: declInfo.literalSnapshot,
                metrics: [...declInfo.declaration.metrics],
                timeline,
                toc,
                selectedChapterId,
                defaultSelectedParaIndex,
                paragraphPulses,
                reviewSummary,
                studyNotes,
                genesisMapping,
            },
            "queryWorkDossier",
        );
    }

    queryChapterParagraphContext(query: ChapterParagraphContextQuery): ChapterParagraphContextResponse {
        if (!this.store.isInitialized()) {
            throw new RadarError("work-not-found", `work "${query.workUid}" does not exist`);
        }
        return assertUnderRpcFrameLimit(
            this.store.readChapterParagraphContext(query),
            "queryChapterParagraphContext",
        );
    }

    queryOpeningTriptych(query: OpeningTriptychQuery): OpeningTriptychResponse {
        if (query.workUids.length < 2 || query.workUids.length > 4) {
            throw new RadarError("invalid-filter", "opening triptych comparison requires 2..4 works");
        }
        if (!this.store.isInitialized()) {
            throw new RadarError("work-not-found", `work "${query.workUids[0] ?? ""}" does not exist`);
        }

        const frozenResolution = this.resolveFrozenWorksForSlices(query.workUids, query.sliceIds);
        const works = query.workUids.map((uid) => frozenResolution.worksByUid.get(uid)!.work);

        const platform = works[0]!.platform;
        for (const w of works) {
            if (w.platform !== platform) {
                throw new RadarError(
                    "compare-incomparable",
                    `opening triptych requires works from the same platform (got "${platform}" and "${w.platform}")`,
                );
            }
        }

        const studyKey = `triptych:${[...query.workUids].sort().join("|")}`;
        const columns: OpeningTriptychWorkColumn[] = works.map((work) => {
            const toc = this.store.listWorkToc(work.workUid);
            const narrativeToc = toc.filter((c) => !c.isAuthorNoteOnly).slice(0, 3);
            const chapterViews: OpeningTriptychWorkColumn["chapters"][number][] = [];

            for (const chMeta of narrativeToc) {
                const isLockedGap = chMeta.visibility.body.status !== "complete";
                if (isLockedGap) {
                    chapterViews.push({
                        chapterId: chMeta.chapterId,
                        chapterIndex: chMeta.chapterIndex,
                        chapterTitle: chMeta.chapterTitle,
                        isVip: chMeta.isVip,
                        isLockedGap: true,
                        charCount: chMeta.charCount,
                        dialogueCharRatio: null,
                        openingParagraphText: null,
                        endingCliffhangerText: null,
                        peakParagraph: null,
                        controlParagraph: null,
                        neutralExcerptParagraph: null,
                        featuredChapterComments: [],
                    });
                    continue;
                }

                const fullCh = this.store.readChapterWithParagraphs(work.workUid, chMeta.chapterId);
                const paras = fullCh?.paragraphs ?? [];
                const totalChars = paras.reduce((s, p) => s + p.paraCharLen, 0);
                const weightedDialogueChars = paras.reduce((s, p) => s + p.dialogueCharRatio * p.paraCharLen, 0);
                const dialogueCharRatio = totalChars > 0
                    ? Math.round((weightedDialogueChars / totalChars) * 10_000) / 10_000
                    : 0;

                // 本地作者看板 UI 视图仅在存在真实正向段评统计（commentCount > 0）时返回互动峰值段，绝不将未观测或全 0 评伪造成“0 评峰值段”
                const hotInChapter = this.store.readHotParagraphs(work.workUid, {
                    topK: 1,
                    startChapter: chMeta.chapterIndex,
                    endChapter: chMeta.chapterIndex,
                    enforceModelBudget: false,
                    requirePositiveComments: true,
                });
                const peak = hotInChapter[0] ?? null;

                // 有峰值时仅采用严格非峰值、同长度档的合格普通对照段（无合格候选即为 null）；无峰值时另放到独立叙事摘段槽位
                const pairedControl: ControlParagraphSnippet | null = peak !== null ? peak.controlParagraph : null;
                let neutralExcerptParagraph: ControlParagraphSnippet | null = null;
                if (peak === null && paras.length >= 3 && fullCh !== null) {
                    const midCandidates = paras.slice(1, -1).filter((p) => !p.isShortOrTailMeme);
                    const mid = midCandidates.length > 0
                        ? midCandidates[Math.floor(midCandidates.length / 2)]!
                        : paras[Math.floor(paras.length / 2)]!;
                    neutralExcerptParagraph = {
                        paraIndex: mid.paraIndex,
                        paraId: mid.paraId,
                        paraCharLen: mid.paraCharLen,
                        commentCount: 0,
                        paragraphText: mid.text.slice(0, 220),
                        evidenceRef: {
                            workUid: work.workUid,
                            chapterId: fullCh.chapterId,
                            contentSha256: fullCh.contentSha256,
                            paraId: mid.paraId,
                            paraSha256: mid.paraSha256,
                            chapterIndex: fullCh.chapterIndex,
                            paraIndex: mid.paraIndex,
                            capturedAt: fullCh.visibility?.body.capturedAt ?? new Date(this.clock.now()).toISOString(),
                        },
                    };
                }

                const chapCtx = paras.length > 0
                    ? this.store.readChapterParagraphContext({
                          workUid: work.workUid,
                          chapterId: chMeta.chapterId,
                          paraIndex: 0,
                      })
                    : null;

                chapterViews.push({
                    chapterId: chMeta.chapterId,
                    chapterIndex: chMeta.chapterIndex,
                    chapterTitle: chMeta.chapterTitle,
                    isVip: chMeta.isVip,
                    isLockedGap: false,
                    charCount: fullCh?.charCount ?? chMeta.charCount,
                    dialogueCharRatio,
                    openingParagraphText: paras[0]?.text.slice(0, 280) ?? null,
                    endingCliffhangerText: paras.length > 1 ? paras[paras.length - 1]!.text.slice(0, 280) : null,
                    peakParagraph: peak,
                    controlParagraph: pairedControl,
                    neutralExcerptParagraph,
                    featuredChapterComments: chapCtx ? chapCtx.chapterCommentsPage.slice(0, 3) : [],
                });
            }

            return {
                work,
                chapters: chapterViews,
                reviewSummary: this.store.readBookReviewSummary(work.workUid),
                studyNotes: [...this.store.listStudyNotes(studyKey, work.workUid)],
            };
        });

        const sharedNotes = this.store.listStudyNotes(studyKey).filter((n) => n.workUid === null);

        return assertUnderRpcFrameLimit(
            {
                platform,
                studyKey,
                columns,
                sharedNotes,
            },
            "queryOpeningTriptych",
        );
    }

    /**
     * 同源导出预演与零原文/零路径泄漏的 Markdown 选题简报 & 防公式注入 CSV 数表生成
     * （radar.dashboard-ui 输入与前置条件 2、输出 8）。
     */
    previewExportOrBrief(query: ExportOrBriefPreviewQuery): ExportOrBriefPreviewResponse {
        if (!isValidPlatformId(query.platform)) {
            throw new RadarError("invalid-filter", `invalid platform identifier "${query.platform}"`);
        }

        const requestedSliceIds = query.sliceIds ?? [];
        let expiredSliceIds: string[] = [];
        let validSliceIds: string[] = [];

        if (this.store.isInitialized() && requestedSliceIds.length > 0) {
            const check = this.store.getSlicesByIds(requestedSliceIds);
            expiredSliceIds = [...check.missingSliceIds];
            validSliceIds = check.slices.map((s) => s.sliceId);
        } else if (this.store.isInitialized()) {
            validSliceIds = this.store.listActiveSlices({platform: query.platform}).map((s) => s.sliceId);
        }

        if (query.kind === "stylelab") {
            const preview = this.previewStyleLab({
                filter: {
                    platforms: [query.platform],
                    ...(query.workUids !== undefined && query.workUids.length > 0 ? {workUids: query.workUids} : {}),
                },
                includeSampleRows: query.includeSampleRows === true,
            });
            return assertUnderRpcFrameLimit(
                {
                    kind: "stylelab",
                    sliceIds: validSliceIds,
                    expiredSliceIds,
                    stylelabPreview: preview,
                    rowCount: preview.eligibleChapters,
                },
                "previewExportOrBrief",
            );
        }

        if (query.kind === "markdown_brief") {
            if (!this.store.isInitialized() || validSliceIds.length === 0) {
                const expiredNote = expiredSliceIds.length > 0
                    ? `\n- 原来引用的 ${String(expiredSliceIds.length)} 份榜单快照已被清理`
                    : "";
                return {
                    kind: "markdown_brief",
                    sliceIds: validSliceIds,
                    expiredSliceIds,
                    contentText: `# 扫榜选题研究简报（${query.platform}）\n\n当前无可用有效榜单切片。${expiredNote}\n`,
                    rowCount: 0,
                };
            }

            const bq = query.boardQuery;
            const filterParts: string[] = [];
            if (bq !== undefined) {
                if (bq.watchlistOnly) filterParts.push("仅盯盘池");
                if (bq.mainCategory) filterParts.push(`题材=${bq.mainCategory}`);
                if (bq.serialStatus) filterParts.push(`状态=${bq.serialStatus}`);
                if (bq.minWords !== undefined || bq.maxWords !== undefined) {
                    filterParts.push(`字数=${String(bq.minWords ?? 0)}..${bq.maxWords !== undefined ? String(bq.maxWords) : "∞"}`);
                }
                if (bq.tagsAll && bq.tagsAll.length > 0) filterParts.push(`标签含=${bq.tagsAll.join("+")}`);
                if (bq.tagsExclude && bq.tagsExclude.length > 0) filterParts.push(`排除标签=${bq.tagsExclude.join(",")}`);
                if (bq.onlyNewEntries) filterParts.push("仅新入榜");
                if (bq.onlyComparable) filterParts.push("仅持续可比");
                if (bq.onlyWithSampledChapters) filterParts.push("仅已采样章");
                if (bq.updatedWithinDays !== undefined) filterParts.push(`近 ${String(bq.updatedWithinDays)} 天有更新`);
                if (bq.keyword) filterParts.push(`关键词="${bq.keyword}"`);
            }

            const report = this.overview({
                platform: query.platform,
                sliceIds: validSliceIds,
                ...(bq?.mainCategory ? {categoryKeyword: bq.mainCategory} : {}),
            });

            const hasTableFilter = filterParts.length > 0;
            const filteredPageForBrief = hasTableFilter && bq !== undefined
                ? this.queryBoardWorksPage({
                      ...bq,
                      platform: query.platform,
                      sliceIds: validSliceIds,
                      cursor: null,
                      pageSize: 20,
                  })
                : null;
            const samples = !hasTableFilter
                ? this.sampleWorks({
                      platform: query.platform,
                      sliceIds: validSliceIds,
                      strata: ["leaders", "median", "new_entries", "slumping_or_dropped"],
                      limit: 8,
                  })
                : [];

            const unit = report.primaryMetric?.unit ?? "";
            const metricLabel = report.primaryMetric ? resolveRadarTextLiteral(report.primaryMetric.label) : "纯名次";
            const lines: string[] = [
                `# ${report.displayName} · 扫榜选题研究简报（${report.snapshotDate}）`,
                "",
                `- 依据：${report.snapshotDate} 的 ${String(report.sliceIds.length)} 份榜单快照`,
                ...(expiredSliceIds.length > 0 ? [`- 另有 ${String(expiredSliceIds.length)} 份引用过的快照已被清理`] : []),
                `- 筛选条件：${hasTableFilter ? `${filterParts.join(" · ")}（命中 ${String(filteredPageForBrief?.totalMatched ?? 0)} 本）` : "未筛选"}`,
                `- 主指标口径：${metricLabel}${unit ? `（单位：${unit}）` : ""}`,
                `- 去重在榜样本：${String(report.totalUniqueWorks)} 本（已剔除非虚构 ${String(report.excludedNonfictionCount)} 本）`,
                `- 未采或缺口榜单：${report.skippedBoards.length > 0 ? report.skippedBoards.map((s) => s.label).join("、") : "无"}`,
                "",
                "## 各题材热度与新书机会",
                "",
            ];

            for (const g of report.genres.slice(0, 10)) {
                const medText = g.heatMedian !== null ? `${String(g.heatMedian)}${unit}` : "无公开热度";
                const nbQual = g.newBookRatioQualification;
                const nbText = g.veteranMonopoly
                    ? (g.veteranMonopolyNote ?? "本次新榜未见，主榜长篇集中")
                    : nbQual.value !== null
                        ? `${String(nbQual.value)}（${nbQual.basis === "heat-ratio" ? "新书与主榜热度中位比" : "新书占比"}，样本 ${String(nbQual.numeratorCount)}/${String(nbQual.denominatorCount)}）`
                        : "样本不足，不作比较";
                lines.push(`- **${g.genre}**：主榜 ${String(g.mainBoardWorkCount)} 本 / 新书 ${String(g.newBookCount)} 本 · 热度中位数 ${medText} · 新书机会：${nbText}`);
            }

            lines.push("", "## 分层代表作与反例样本（不含正文与读者评论）", "");
            if (filteredPageForBrief !== null) {
                for (const r of filteredPageForBrief.rows.slice(0, 10)) {
                    const mVal = r.primaryMetricValue !== null ? `${String(r.primaryMetricValue)}${unit}` : "名次项";
                    const rankTag = r.boardId !== null && r.rankPos !== null
                        ? `${r.boardLabel ?? r.boardId} #${String(r.rankPos)}`
                        : (r.watchlistStatusBadge ?? "未在当期榜");
                    lines.push(`- 《${r.title}》（${r.author || "佚名"} · ${r.mainCategory}）— ${rankTag} · ${mVal}`);
                }
            } else {
                const boardTitles = this.resolveDeclarationAndLiteral(query.platform).literalSnapshot.boardLabels;
                for (const s of samples) {
                    const mVal = s.primaryMetricValue !== null ? `${String(s.primaryMetricValue)}${unit}` : "名次项";
                    const board = boardTitles[s.bestRankBoardId] ?? "榜单";
                    lines.push(`- ${BRIEF_STRATUM_LABELS[s.stratum]}：《${s.title}》（${s.author || "佚名"} · ${s.mainCategory}）— ${board}第 ${String(s.bestRank)} 名（共 ${String(s.bestRankCoveredDepth)} 名） · ${mVal}`);
                }
            }

            // 附加作者本人撰写的研究笔记（同时收集显式 studyKey、triptych:<sorted> 对照案卷与单书 dossier:<uid> 手记，按 noteId 去重）
            const notesById = new Map<string, StudyNoteRecord>();
            const addNotes = (items: readonly StudyNoteRecord[]) => {
                for (const n of items) {
                    if (!notesById.has(n.noteId)) notesById.set(n.noteId, n);
                }
            };
            if (query.studyKey !== undefined && query.studyKey.trim() !== "") {
                addNotes(this.store.listStudyNotes(query.studyKey.trim()));
            }
            if (query.workUids !== undefined && query.workUids.length >= 2) {
                const autoTriptychKey = `triptych:${[...query.workUids].sort().join("|")}`;
                addNotes(this.store.listStudyNotes(autoTriptychKey));
            }
            if (query.workUids !== undefined) {
                for (const uid of query.workUids) {
                    addNotes(this.store.listStudyNotes(`dossier:${uid}`, uid));
                }
            }
            const notes = [...notesById.values()];
            if (notes.length > 0) {
                lines.push("", "## 作者研究手记", "");
                for (const n of notes.slice(0, 16)) {
                    const about = n.workUid ? this.store.getWork(n.workUid)?.title : undefined;
                    lines.push(`- ${BRIEF_NOTE_TAG_LABELS[n.tag]}${about ? `（《${about}》）` : ""}：${n.bodyText.replace(/\r?\n/gu, " ")}`);
                }
            }

            // 快照编号放在注释里：渲染后读者看不到代号，保存的简报仍能按它定位原切片（radar.dashboard-ui 输出 8）。
            lines.push("", `<!-- 引用快照：${report.sliceIds.join(", ")}${expiredSliceIds.length > 0 ? `；已清理：${expiredSliceIds.join(", ")}` : ""} -->`);

            const totalExportedRows = filteredPageForBrief !== null ? filteredPageForBrief.rows.length : samples.length;
            return assertUnderRpcFrameLimit(
                {
                    kind: "markdown_brief",
                    sliceIds: validSliceIds,
                    expiredSliceIds,
                    contentText: `${lines.join("\n")}\n`,
                    rowCount: totalExportedRows,
                },
                "previewExportOrBrief",
            );
        }

        // CSV 或 JSON 公开榜单元数据数表导出（支持导出当前所在页 current_page 或当前筛选全集 all_matched）
        if (expiredSliceIds.length > 0 && validSliceIds.length === 0) {
            throw new RadarError("slice-expired", `requested slices expired: ${expiredSliceIds.join(", ")}`);
        }

        const declInfo = this.resolveDeclarationAndLiteral(query.platform);
        const metricByKey = new Map(declInfo.declaration.metrics.map((m) => [m.key, m]));
        const exportScope = query.exportScope ?? "current_page";
        const basePageQuery: BoardWorksPageQuery = query.boardQuery ?? {
            platform: query.platform,
            sliceIds: validSliceIds,
            pageSize: 50,
        };

        const collectedRows: BoardWorkRowView[] = [];
        if (exportScope === "all_matched") {
            let nextCur: string | null = null;
            let guardPages = 0;
            do {
                const batch = this.queryBoardWorksPage({
                    ...basePageQuery,
                    sliceIds: validSliceIds,
                    pageSize: 100,
                    cursor: nextCur,
                });
                collectedRows.push(...batch.rows);
                nextCur = batch.nextCursor;
                guardPages += 1;
            } while (nextCur !== null && guardPages < 50);
        } else {
            const singlePage = this.queryBoardWorksPage({
                ...basePageQuery,
                sliceIds: validSliceIds,
                pageSize: Math.min(100, basePageQuery.pageSize ?? 50),
                cursor: basePageQuery.cursor ?? null,
            });
            collectedRows.push(...singlePage.rows);
        }

        const metricUnits: Record<string, string> = {};
        for (const [k, m] of metricByKey.entries()) {
            if (m.unit) metricUnits[k] = m.unit;
        }

        if (query.kind === "json_table") {
            const exportedRows = collectedRows.map((r) => ({
                sliceIds: validSliceIds,
                workUid: r.workUid,
                platform: r.platform,
                rankPos: r.rankPos,
                boardId: r.boardId,
                boardLabel: r.boardLabel ?? null,
                title: r.title,
                author: r.author,
                mainCategory: r.mainCategory,
                subCategory: r.subCategory,
                tags: r.tags,
                serialStatus: r.serialStatus,
                wordCount: r.wordCount,
                primaryMetricKey: r.primaryMetricKey,
                primaryMetricUnit: r.primaryMetricKey ? (metricUnits[r.primaryMetricKey] ?? null) : null,
                primaryMetricValue: r.primaryMetricValue,
                visibleMetrics: r.visibleMetrics,
                metricUnits,
            }));
            return assertUnderRpcFrameLimit(
                {
                    kind: "json_table",
                    sliceIds: validSliceIds,
                    expiredSliceIds,
                    contentText: JSON.stringify(exportedRows, null, 2),
                    rowCount: exportedRows.length,
                },
                "previewExportOrBrief",
            );
        }

        // csv_table（带 slice_ids、指标单位列头与首字符防公式注入转义）
        const metricCols = collectedRows[0]
            ? Object.keys(collectedRows[0].visibleMetrics)
            : (basePageQuery.visibleMetricKeys ?? this.selectDeclarativeDefaultMetricKeys(declInfo.declaration.metrics));
        const metricColHeaders = metricCols.map((k) => {
            const u = metricUnits[k];
            return u ? `${k} (${u})` : k;
        });
        const sliceIdsJoined = validSliceIds.join("|");
        const header = [
            "slice_ids",
            "work_uid",
            "platform",
            "board_id",
            "rank_pos",
            "title",
            "author",
            "main_category",
            "serial_status",
            "word_count",
            "primary_metric_key",
            "primary_metric_unit",
            "primary_metric_value",
            ...metricColHeaders,
        ];
        const csvLines = [header.map(escapeCsvCell).join(",")];
        for (const r of collectedRows) {
            const pUnit = r.primaryMetricKey ? (metricUnits[r.primaryMetricKey] ?? "") : "";
            const cells = [
                sliceIdsJoined,
                r.workUid,
                r.platform,
                r.boardId ?? "",
                r.rankPos ?? "",
                r.title,
                r.author,
                r.mainCategory,
                r.serialStatus,
                r.wordCount ?? "",
                r.primaryMetricKey ?? "",
                pUnit,
                r.primaryMetricValue ?? "",
                ...metricCols.map((k) => r.visibleMetrics[k] ?? ""),
            ];
            csvLines.push(cells.map(escapeCsvCell).join(","));
        }

        return assertUnderRpcFrameLimit(
            {
                kind: "csv_table",
                sliceIds: validSliceIds,
                expiredSliceIds,
                contentText: `${csvLines.join("\n")}\n`,
                rowCount: collectedRows.length,
            },
            "previewExportOrBrief",
        );
    }

    /**
     * 生成零竞品污染的立项开书交接草稿包（radar.dashboard-ui 输出 10）：
     * - `prefillDraft.title` 固定为空字符串 `""`；
     * - `prefillDraft.seedNote` 仅填入作者本人手写且已剥离对标竞品书名的方向手记；
     * - 对标母本书名、链接与所看切片当时的冻结热度基线物理隔离至 `notesSplit.privateNotes`（目标 `.nbook/writing/notes-private.json`）；
     * - `notesSplit.aiNotes` 仅保留作者显式勾选且剥离全部对标竞品书名（含冻结名、现名与曾用名）及书名号后的纯创作原则。
     */
    prepareBookOpeningHandoff(input: BookOpeningHandoffInput): BookOpeningHandoffPackage {
        if (this.store.isInitialized() && input.sliceIds.length > 0) {
            const check = this.store.getSlicesByIds(input.sliceIds);
            if (check.missingSliceIds.length > 0) {
                throw new RadarError(
                    "slice-expired",
                    `historical sliceIds have expired or been cleaned up: ${check.missingSliceIds.join(", ")}`,
                );
            }
        }

        const genesisMapping = mapPlatformCategoryToGenesis({
            platform: input.platform,
            mainCategory: input.mainCategory,
            subCategory: input.subCategory,
            tags: input.tags,
            genderChannel: input.genderChannel,
        });

        // 备忘是给作者看的正文：平台与指标写显示名，不写内部 id。
        const source = this.registry.get(input.platform) ?? this.store.getPlatformDeclaration(input.platform);
        const platformLabel = (source ? resolveRadarTextLiteral(source.displayName) : "") || input.platform;
        const competitorTitles: string[] = [];
        const privateLines: string[] = [];

        if (this.store.isInitialized() && input.referenceWorkUids !== undefined && input.referenceWorkUids.length > 0) {
            const existingUids = input.referenceWorkUids.filter((uid) => this.store.getWork(uid) !== null);
            const frozenResolution = existingUids.length > 0
                ? this.resolveFrozenWorksForSlices(existingUids, input.sliceIds)
                : null;

            for (const uid of existingUids) {
                const resolved = frozenResolution?.worksByUid.get(uid);
                const w = resolved?.work ?? this.store.getWork(uid);
                if (w === null) continue;
                competitorTitles.push(w.title);
                if (resolved?.latestLiveTitle) {
                    competitorTitles.push(resolved.latestLiveTitle);
                }
                for (const ft of w.formerTitles ?? []) {
                    competitorTitles.push(ft.title);
                }
                const live = this.store.getWork(uid);
                for (const ft of live?.formerTitles ?? []) {
                    competitorTitles.push(ft.title);
                }
                const heatInfo = w.primaryMetricValue !== null
                    ? [
                        resolveRadarTextLiteral(source?.metrics.find((m) => m.key === w.primaryMetricKey)?.label ?? "热度"),
                        String(w.primaryMetricValue),
                    ].join(" ")
                    : "纯名次观测";
                const snapTag = frozenResolution?.targetDate ? ` · 快照 ${frozenResolution.targetDate}` : "";
                privateLines.push(`- 参考作品：《${w.title}》（${platformLabel} · ${w.mainCategory} · ${heatInfo}${snapTag}${w.sourceUrl ? ` · ${w.sourceUrl}` : ""}）`);
            }
        }

        const scrubCompetitorNames = (raw: string): string => {
            let cleaned = raw.replace(/《[^》]+》/gu, "该类作品");
            for (const title of competitorTitles) {
                if (title.trim() !== "") {
                    cleaned = cleaned.split(title).join("对标作品");
                }
            }
            return cleaned.trim();
        };

        const authorNote = (input.authorDirectionNote ?? "").trim();
        const privateNotes: BookOpeningHandoffPackage["notesSplit"]["privateNotes"] = [];
        if (privateLines.length > 0 || authorNote !== "") {
            const bodyParts = [
                ...(authorNote !== "" ? [`作者立项定位：${authorNote}`] : []),
                ...privateLines,
            ];
            privateNotes.push({
                scope: "book",
                title: `扫榜参考备忘（${platformLabel} · ${input.mainCategory}）`,
                content: bodyParts.join("\n"),
                sliceIds: [...input.sliceIds],
            });
        }

        const aiNotes: BookOpeningHandoffPackage["notesSplit"]["aiNotes"] = (input.approvedAiPrinciples ?? [])
            .map((p) => scrubCompetitorNames(p))
            .filter((p) => p.length > 0)
            .map((principle) => ({
                scope: "book" as const,
                principle,
            }));

        return {
            genesisMapping,
            prefillDraft: {
                title: "",
                seedNote: scrubCompetitorNames(authorNote),
                recommendedGenre: genesisMapping.recommendedGenre,
                candidateGenres: [...genesisMapping.candidateGenres],
                subGenreCapsules: [...genesisMapping.subGenreCapsules],
                preserveHumanFields: true,
            },
            notesSplit: {
                privateNotes,
                aiNotes,
            },
        };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 用户研究状态（星标盯盘、保存筛选、研究笔记）与存储空间管理
    // ─────────────────────────────────────────────────────────────────────────

    setWorkStarred(input: {
        readonly workUid: string;
        readonly starred: boolean;
        readonly watchNote?: string | null;
        readonly baselineSliceId?: string | null;
        readonly candidateSliceIds?: readonly string[];
    }): NormalizedWork {
        return this.store.setWorkStarred(input);
    }

    listStarredWorks(platform?: PlatformId): readonly NormalizedWork[] {
        if (!this.store.isInitialized()) return [];
        return this.store.listStarredWorks(platform);
    }

    listSavedFilters(platform?: PlatformId): readonly SavedFilter[] {
        if (!this.store.isInitialized()) return [];
        return this.store.listSavedFilters(platform);
    }

    saveFilter(filter: Omit<SavedFilter, "updatedAt"> & {readonly updatedAt?: string}): SavedFilter {
        return this.store.saveFilter(filter);
    }

    deleteSavedFilter(filterId: string): boolean {
        if (!this.store.isInitialized()) return false;
        return this.store.deleteSavedFilter(filterId);
    }

    listStudyNotes(studyKey: string, workUid?: string): readonly StudyNoteRecord[] {
        if (!this.store.isInitialized()) return [];
        return this.store.listStudyNotes(studyKey, workUid);
    }

    saveStudyNote(note: Omit<StudyNoteRecord, "updatedAt"> & {readonly updatedAt?: string}): StudyNoteRecord {
        return this.store.saveStudyNote(note);
    }

    measureStorageBreakdown(): StorageBreakdown {
        return this.store.measureStorageBreakdown();
    }

    previewCleanup(cutoffDate: string): CleanupPreviewResponse {
        return this.store.previewCleanup(cutoffDate);
    }

    executeCleanup(cutoffDate: string) {
        if (this.activeWrites > 0) {
            throw new RadarError("database-locked", "a collection is still writing; run cleanup after it finishes");
        }
        return this.store.executeCleanup(cutoffDate);
    }

    getDirectScheduleConfig(scheduleId?: string): DirectScheduleConfig | null {
        if (!this.store.isInitialized()) return null;
        return this.store.getDirectScheduleConfig(scheduleId);
    }

    saveDirectScheduleConfig(config: DirectScheduleConfig): DirectScheduleConfig {
        return this.store.saveDirectScheduleConfig(config);
    }
}
