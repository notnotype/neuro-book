/**
 * `nbook.radar` 服务端入口（docs/specs/radar/data-layer.md、content-comments-and-corpus.md、
 * analytics-and-tools.md、dashboard-ui.md）：
 *
 * 1. 只在 `location: "server"` 运行，不声明 `project` 入口，所有持久化文件严格落于 `<StateRoot>/radar/`，零触碰作品 `.nbook/`；
 * 2. 空库冷启动零写盘：使用 `openRadarStore({ radarDir, lazy: true })`，启动与一切只读查询不建目录、不建 `radar.sqlite`、不加锁、不起 Chrome；
 * 3. 默认自动注册五大内置网文数据源（`fanqie`、`qidian`、`jjwxc`、`qimao`、`ciweimao`），并经贡献点 `radar.sources` 接收扩展平台：
 *    支持声明期与运行期两层撞名冻结（`radar.source-conflict`）、异主接管拦截（`platform-owner-mismatch`）及停源在途中止（`source-revoked`）；
 * 4. 对接 `nbook.network`（统一出口代理，特殊传输层不支持时 fail-closed 报 `proxy-unsupported`）、`nbook.tasks`（`TaskProvider` 应用级任务行、
 *    部分完成计数、`waiting` 验证码挂起与 `open` 跳转命令）、无模型确定性定时直采执行器 `RadarDirectScheduler`，以及 `nbook.radar/radar` 远程服务。
 */

import {createHash, randomUUID} from "node:crypto";
import {join} from "node:path";

import {
    CdpBrowserManager,
    createBuiltinProviders,
    DirectHttpClient,
    isAbortError,
    isRadarError,
    RadarCoordinator,
    RadarDirectScheduler,
    RadarError,
    RadarSourceRegistry,
    recoveryActionForReason,
    validateLoopbackCdpEndpoint,
} from "@notnotype/nb-radar";
import type {RadarClock, RadarSourceProvider, RadarStoragePort} from "@notnotype/nb-radar";
import {openRadarStore} from "@notnotype/nb-radar/bun-sqlite";
import {redactCredentials} from "@notnotype/nb-plugin-format/marketplace";
import {diagnosticsKey, redactSensitiveText} from "@notnotype/nb-runtime/diagnostics";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {ContributionHandle, ContributionReceiver, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {eventSource, provideRemote} from "@notnotype/nb-runtime/remote";
import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";

import {EXTENSIONS_POINT, TOOLS_POINT} from "nbook/plugins/agent/shared/contracts";
import {networkKey} from "nbook/plugins/network/shared/contracts";
import {ON_PROJECT_TEMPLATE_SECTIONS, PROJECT_TEMPLATE_SECTIONS_POINT} from "nbook/plugins/projects/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {tasksKey} from "nbook/plugins/tasks/shared/contracts";
import type {BackgroundTasks, ProvidedRow, RowState} from "nbook/plugins/tasks/shared/contracts";
import {clockKey, stateRootKey} from "nbook/shared/host";

import {descriptor} from "../plugin";
import {
    RADAR_MARKET_ANALYST_EXTENSION,
    RADAR_OPEN_RUN_STATUS_COMMAND,
    RADAR_SOURCES_POINT,
    radarContract,
    radarServiceKey,
    radarSettings,
    radarSourcesPoint,
} from "../shared/contracts";
import type {
    CollectBoardsInput,
    CollectChaptersInput,
    CollectChaptersOutput,
    CommitManualSnapshotRpcInput,
    ConfigureDirectScheduleInput,
    ExportStyleLabInput,
    ManualImportInput,
    MultiOverviewQueryInput,
    OpenDedicatedLoginInput,
    OpenDedicatedLoginOutput,
    OverviewQueryInput,
    PlatformId,
    PreviewChapterSamplingInput,
    RadarErrorCode,
    RadarRunRecord,
    RadarService,
    RadarSourceDeclaration,
    RetryFailedRunItemsInput,
    SampleWorksFilter,
    SaveFilterInput,
    SaveStudyNoteInput,
    CollectProgressEvent,
    SamplingProgressEvent,
    SetWorkStarredInput,
    SlicesUpdatedEvent,
    StatusQueryInput,
} from "../shared/contracts";
import {radarText} from "../shared/text";
import {createRadarAnalystExtension, radarAnalystExtension} from "./guidance";
import {RADAR_TEMPLATE_SECTION_CONTRIBUTIONS, radarTemplateSections} from "./template-sections";
import {createRadarToolImplementations, RADAR_TOOL_DECLARATIONS} from "./tools";

export interface CreateRadarBackendPluginOptions {
    readonly builtinProviders?: readonly RadarSourceProvider[];
    readonly createCdpManager?: (radarDir: string, clock: RadarClock, fetchFn: typeof fetch) => CdpBrowserManager;
}

function adaptRuntimeClock(clock: RuntimeClock): RadarClock {
    const resolvedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
    return {
        now: () => clock.now(),
        timezone: () => resolvedTz,
        sleep: (ms: number, signal?: AbortSignal): Promise<void> => {
            if (signal?.aborted) {
                const err = new Error("The operation was aborted");
                err.name = "AbortError";
                return Promise.reject(err);
            }
            if (ms <= 0) return Promise.resolve();
            return new Promise<void>((resolve, reject) => {
                let settled = false;
                const onAbort = (): void => {
                    if (settled) return;
                    settled = true;
                    cancelTimer();
                    const err = new Error("The operation was aborted");
                    err.name = "AbortError";
                    reject(err);
                };
                const cancelTimer = clock.schedule(() => {
                    if (settled) return;
                    settled = true;
                    signal?.removeEventListener("abort", onAbort);
                    resolve();
                }, ms);
                signal?.addEventListener("abort", onAbort, {once: true});
            });
        },
    };
}

function stableJsonStringify(val: unknown): string {
    if (val === null || typeof val !== "object") return JSON.stringify(val);
    if (Array.isArray(val)) return `[${val.map(stableJsonStringify).join(",")}]`;
    const obj = val as Record<string, unknown>;
    const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJsonStringify(obj[k])}`).join(",")}}`;
}

interface TrackedTaskTracker {
    runJob<T>(
        kind: "collect" | "collect-chapters",
        parentSignal: AbortSignal | undefined,
        execute: (hooks: {
            readonly jobId: string;
            readonly signal: AbortSignal;
            readonly bindRunId: (runId: string) => void;
            readonly setSummaryMessage: (msg: ProvidedRow["message"]) => void;
            readonly onProgress: (msg: string, pct: number) => void;
            readonly onCaptchaWaiting: (url: string) => void;
            readonly onCaptchaResolved: () => void;
        }) => Promise<T>,
    ): Promise<T>;
    stopAll(): void;
}

/** 失败原因至多几个字：后台任务的一行编码后不能超过 2 KiB，超出时整行会被清单丢掉，全是汉字也要放得下。 */
const FAILURE_REASON_MAX = 300;

/**
 * 失败原因写成后台任务的一行进展。错误的文字会带上请求地址、代理与响应片段，先去掉凭据再截断：反过来做，截断点落在密钥中间时
 * 剩下的半截认不出来，会漏到界面上。
 */
function failureReason(error: unknown): string {
    const raw = error instanceof Error ? error.message.trim() || error.name : String(error);
    const line = redactCredentials(redactSensitiveText(raw)).replace(/\s+/gu, " ").trim();
    const characters = [...line];
    return characters.length <= FAILURE_REASON_MAX ? line : `${characters.slice(0, FAILURE_REASON_MAX - 1).join("")}…`;
}

/** 把采集运行投影成后台任务清单的行（docs/specs/radar/data-layer.md）。导出只为测试：失败前的进展要由测试排好先后。 */
export function createRadarTaskTracker(tasks: Pick<BackgroundTasks, "provide"> | null, clock: RuntimeClock): TrackedTaskTracker {
    interface JobState {
        readonly id: string;
        readonly kind: "collect" | "collect-chapters";
        readonly controller: AbortController;
        readonly startedAt: number;
        boundRunId: string;
        state: RowState;
        message: ProvidedRow["message"];
        progress: number | null;
        endedAt: number | null;
    }

    const jobs = new Map<string, JobState>();
    const subscribers = new Set<() => void>();
    const notify = (): void => {
        for (const fn of subscribers) fn();
    };

    let revokeProvider: (() => void) | null = null;
    if (tasks !== null) {
        revokeProvider = tasks.provide({
            rows: (): readonly ProvidedRow[] => {
                const list = [...jobs.values()].slice(-40);
                return list.map((j): ProvidedRow => ({
                    id: j.id,
                    title: j.kind === "collect" ? radarText("tasks.collectBoards") : radarText("tasks.collectChapters"),
                    message: j.message,
                    progress: j.state === "running" || j.state === "waiting" ? j.progress : null,
                    state: j.state,
                    kind: j.kind,
                    kindLabel: j.kind === "collect" ? radarText("tasks.collectBoards") : radarText("tasks.collectChapters"),
                    form: "once",
                    owner: {kind: "app"},
                    startedAt: j.startedAt,
                    endedAt: j.endedAt,
                    stoppable: j.state === "running" || j.state === "waiting",
                    open: {
                        command: RADAR_OPEN_RUN_STATUS_COMMAND,
                        args: {runId: j.boundRunId},
                    },
                }));
            },
            subscribe: (listener) => {
                subscribers.add(listener);
                return () => {
                    subscribers.delete(listener);
                };
            },
            stop: (rowId) => {
                const target = jobs.get(rowId);
                if (target === undefined || (target.state !== "running" && target.state !== "waiting")) {
                    return Promise.resolve({kind: "unknown"});
                }
                target.controller.abort();
                return Promise.resolve({kind: "accepted"});
            },
        });
    }

    return {
        async runJob<T>(
            kind: "collect" | "collect-chapters",
            parentSignal: AbortSignal | undefined,
            execute: (hooks: {
                readonly jobId: string;
                readonly signal: AbortSignal;
                readonly bindRunId: (runId: string) => void;
                readonly setSummaryMessage: (msg: ProvidedRow["message"]) => void;
                readonly onProgress: (msg: string, pct: number) => void;
                readonly onCaptchaWaiting: (url: string) => void;
                readonly onCaptchaResolved: () => void;
            }) => Promise<T>,
        ): Promise<T> {
            const id = `radar_${randomUUID().slice(0, 12)}`;
            const controller = new AbortController();
            const forwardAbort = (): void => controller.abort();
            if (parentSignal?.aborted) controller.abort();
            else parentSignal?.addEventListener("abort", forwardAbort, {once: true});

            const job: JobState = {
                id,
                kind,
                controller,
                startedAt: clock.now(),
                boundRunId: id,
                state: "running",
                message: null,
                progress: 0,
                endedAt: null,
            };
            jobs.set(id, job);
            if (jobs.size > 50) {
                const oldestKey = jobs.keys().next().value;
                if (oldestKey !== undefined && oldestKey !== id) jobs.delete(oldestKey);
            }
            notify();

            let finalSummaryMessage: ProvidedRow["message"] = null;

            try {
                const result = await execute({
                    jobId: id,
                    signal: controller.signal,
                    bindRunId: (runId) => {
                        job.boundRunId = runId.slice(0, 200);
                        notify();
                    },
                    setSummaryMessage: (msg) => {
                        finalSummaryMessage = msg;
                    },
                    onProgress: (msg, pct) => {
                        if (job.state === "running") {
                            job.message = msg.slice(0, 200);
                            job.progress = Math.max(0, Math.min(100, Math.round(pct)));
                            notify();
                        }
                    },
                    onCaptchaWaiting: (url) => {
                        job.state = "waiting";
                        job.message = radarText("tasks.waitingCaptcha", {url: url.slice(0, 120)});
                        notify();
                    },
                    onCaptchaResolved: () => {
                        if (job.state === "waiting") {
                            job.state = "running";
                            job.message = null;
                            notify();
                        }
                    },
                });
                job.state = controller.signal.aborted ? "cancelled" : "succeeded";
                if (finalSummaryMessage !== null) {
                    job.message = finalSummaryMessage;
                }
                job.endedAt = clock.now();
                notify();
                return result;
            } catch (err) {
                job.state = controller.signal.aborted || isAbortError(err) ? "cancelled" : "failed";
                // 失败行的进展一列只写原因（background-tasks.md 输出 10），不留失败前的最后一句进展。
                if (job.state === "failed") job.message = failureReason(err);
                job.endedAt = clock.now();
                notify();
                throw err;
            } finally {
                parentSignal?.removeEventListener("abort", forwardAbort);
            }
        },
        stopAll(): void {
            for (const job of jobs.values()) {
                if (job.state === "running" || job.state === "waiting") {
                    job.controller.abort();
                    job.state = "interrupted";
                    job.endedAt = clock.now();
                }
            }
            revokeProvider?.();
            revokeProvider = null;
        },
    };
}

export function createRadarBackendPlugin(options: CreateRadarBackendPluginOptions = {}): PluginDefinition {
    return {
        id: descriptor.id,
        contributionPoints: [radarSourcesPoint],
        entries: [defineEntry({
            id: "server",
            location: "server",
            dependencies: [
                {key: diagnosticsKey},
                {key: settingsKey},
                {key: stateRootKey},
                {key: clockKey},
                {key: networkKey},
                {key: tasksKey, required: false},
            ],
            provides: [radarServiceKey],
            remoteProvides: [radarContract],
            receives: [RADAR_SOURCES_POINT],
            activationEvents: [
                "onStartup",
                ON_PROJECT_TEMPLATE_SECTIONS,
                radarAnalystExtension.activationEvent,
                ...RADAR_TOOL_DECLARATIONS.map((t) => t.activationEvent),
            ],
            contributions: [
                radarAnalystExtension.contribution,
                ...RADAR_TEMPLATE_SECTION_CONTRIBUTIONS,
                ...RADAR_TOOL_DECLARATIONS.map((t) => t.contribution),
            ],
            activate: async (context) => {
                const diagnostics = context.services.require(diagnosticsKey);
                const settings = context.services.require(settingsKey);
                const stateRoot = context.services.require(stateRootKey);
                const runtimeClock = context.services.require(clockKey);
                const network = context.services.require(networkKey);
                const tasksResolved = await context.services.resolve(tasksKey);
                const tasks = tasksResolved.status === "resolved" ? tasksResolved.instance : null;

                const radarDir = join(stateRoot.path, "radar");
                const radarClock = adaptRuntimeClock(runtimeClock);
                const egressFetch = network.fetchFor();
                const egressRoute = network.routeFor();
                const slicesUpdated = eventSource<SlicesUpdatedEvent>();
                const samplingProgress = eventSource<SamplingProgressEvent>();
                const collectProgress = eventSource<CollectProgressEvent>();

                const recordDiagnostic = (
                    level: "info" | "warn",
                    event: string,
                    message: string,
                    data: Readonly<Record<string, unknown>>,
                ): void => {
                    diagnostics.record({level, event, message, data, source: {plugin: descriptor.id}});
                };

                const registry = new RadarSourceRegistry();
                const builtinProviders = options.builtinProviders ?? createBuiltinProviders({radarDir});
                const builtinPlatformIds = new Set<string>();
                const ownerGenerations = new Map<string, number>();

                const nextGenerationFor = (key: string): number => {
                    const next = (ownerGenerations.get(key) ?? 0) + 1;
                    ownerGenerations.set(key, next);
                    return next;
                };

                for (const provider of builtinProviders) {
                    registry.register(provider, {
                        ownerPluginId: descriptor.id,
                        ownerGeneration: nextGenerationFor(`${descriptor.id}:${provider.platform}`),
                    });
                    builtinPlatformIds.add(provider.platform);
                }

                const http = new DirectHttpClient({
                    fetch: egressFetch,
                    getProxyRoute: egressRoute,
                    clock: radarClock,
                    minIntervalMs: settings.get(radarSettings.settings.requestIntervalMs),
                });

                const cdp = options.createCdpManager !== undefined
                    ? options.createCdpManager(radarDir, radarClock, egressFetch)
                    : new CdpBrowserManager({
                          radarDir,
                          clock: radarClock,
                          fetch: egressFetch,
                      });

                const syncDynamicSettings = (): void => {
                    http.setMinIntervalMs(settings.get(radarSettings.settings.requestIntervalMs));
                    const rawEndpoint = settings.get(radarSettings.settings.cdpEndpoint).trim();
                    const autoLaunch = settings.get(radarSettings.settings.cdpAutoLaunch);
                    if (rawEndpoint === "" || rawEndpoint === "0" || rawEndpoint === "managed") {
                        cdp.configure({endpoint: null, autoLaunch, requireExternalConfirmation: false});
                        return;
                    }
                    try {
                        validateLoopbackCdpEndpoint(rawEndpoint);
                        cdp.configure({
                            endpoint: rawEndpoint,
                            autoLaunch,
                            requireExternalConfirmation: true,
                        });
                    } catch (err) {
                        recordDiagnostic("warn", "radar.invalid-cdp-setting", "ignored non-loopback CDP endpoint in settings", {
                            endpoint: rawEndpoint,
                            error: err instanceof Error ? err.message : String(err),
                        });
                        cdp.configure({endpoint: null, autoLaunch, requireExternalConfirmation: false});
                    }
                };
                syncDynamicSettings();
                const unwatchSettings = settings.onDidChange(() => syncDynamicSettings());

                // 懒初始化存储（lazy: true）：启动与一切只读查询在 `radar.sqlite` 不存在时绝不建目录或写文件（radar.data-layer 状态与转换 3）
                let storeInstance: RadarStoragePort | null = null;
                let coordinatorInstance: RadarCoordinator | null = null;
                let schedulerInstance: RadarDirectScheduler | null = null;
                let stopped = false;

                const ensureCoordinator = (): RadarCoordinator => {
                    if (stopped) {
                        throw new RadarError("platform-unavailable", "nbook.radar server entry has stopped");
                    }
                    if (coordinatorInstance === null) {
                        syncDynamicSettings();
                        storeInstance ??= openRadarStore({radarDir, lazy: true});
                        coordinatorInstance = new RadarCoordinator({
                            radarDir,
                            store: storeInstance,
                            registry,
                            http,
                            cdp,
                            clock: radarClock,
                            onDiagnostic: (entry) => recordDiagnostic(entry.level, entry.event, entry.message, entry.data),
                            onSlicesUpdated: (evt) => {
                                slicesUpdated.emit({
                                    runId: evt.runId,
                                    sliceIds: [...evt.sliceIds],
                                    platforms: [...evt.platforms],
                                });
                            },
                        });
                    }
                    return coordinatorInstance;
                };

                const taskTracker = createRadarTaskTracker(tasks, runtimeClock);

                const ensureScheduler = (): RadarDirectScheduler => {
                    const coordinator = ensureCoordinator();
                    if (schedulerInstance === null) {
                        schedulerInstance = new RadarDirectScheduler({
                            store: coordinator.store,
                            onError: (error, attempt) => recordDiagnostic("warn", "radar.schedule-failed", "scheduled collection failed", {
                                attempt,
                                error: error instanceof Error ? error.message : String(error),
                            }),
                            clock: {
                                now: () => runtimeClock.now(),
                                timezone: () => radarClock.timezone?.() ?? "Asia/Shanghai",
                            },
                            runner: {
                                collectBoards: async (schedOpts) =>
                                    taskTracker.runJob("collect", schedOpts.signal, async (hooks) => {
                                        const run = await coordinator.collectBoards({
                                            platforms: schedOpts.platforms,
                                            boardIds: schedOpts.boardIds,
                                            snapshotDate: schedOpts.snapshotDate,
                                            plannedAt: schedOpts.plannedAt,
                                            allowCdp: false,
                                            unattended: true,
                                            triggerKind: "schedule",
                                            signal: hooks.signal,
                                            onProgress: hooks.onProgress,
                                        });
                                        hooks.bindRunId(run.runId);
                                        if (run.status === "partial") {
                                            const okCount = run.items.filter((i) => i.status === "ok" || i.status === "partial").length;
                                            const restCount = run.items.length - okCount;
                                            hooks.setSummaryMessage(radarText("tasks.partialDone", {ok: okCount, rest: restCount}));
                                        }
                                        return run;
                                    }),
                            },
                        });
                        if (coordinator.store.isInitialized() && schedulerInstance.getConfig().enabled) {
                            schedulerInstance.startBackgroundLoop();
                        }
                    }
                    return schedulerInstance;
                };

                // `radar.sources` 贡献接收器：支持声明期与运行期两层撞名冻结（radar.source-conflict）、异主接管拦截（platform-owner-mismatch）与停源撤回
                const activeContributedByPlatform = new Map<PlatformId, {
                    readonly handle: ContributionHandle<RadarSourceDeclaration, unknown>;
                    readonly unregister: () => void;
                }>();
                const activeHandleToPlatform = new Map<ContributionHandle<RadarSourceDeclaration, unknown>, PlatformId>();
                const conflictHandlesByPlatform = new Map<PlatformId, Set<ContributionHandle<RadarSourceDeclaration, unknown>>>();

                const sourcesReceiver: ContributionReceiver<RadarSourceDeclaration, RadarSourceProvider> = {
                    published: (handle) => {
                        const targetPlatform = handle.declaration.platform;
                        const allDeclaredForPlatform = context.declarations
                            .list(RADAR_SOURCES_POINT)
                            .filter((d) => (d.declaration as RadarSourceDeclaration | undefined)?.platform === targetPlatform);

                        const activeExisting = activeContributedByPlatform.get(targetPlatform);
                        if (
                            builtinPlatformIds.has(targetPlatform) ||
                            allDeclaredForPlatform.length > 1 ||
                            (activeExisting !== undefined && activeExisting.handle !== handle) ||
                            conflictHandlesByPlatform.has(targetPlatform)
                        ) {
                            let conflictSet = conflictHandlesByPlatform.get(targetPlatform);
                            if (conflictSet === undefined) {
                                conflictSet = new Set();
                                conflictHandlesByPlatform.set(targetPlatform, conflictSet);
                            }
                            conflictSet.add(handle);
                            if (activeExisting !== undefined) {
                                conflictSet.add(activeExisting.handle);
                                activeContributedByPlatform.delete(targetPlatform);
                                activeHandleToPlatform.delete(activeExisting.handle);
                                activeExisting.unregister();
                            }
                            const conflictPlugins = [
                                ...(builtinPlatformIds.has(targetPlatform) ? [descriptor.id] : []),
                                ...[...conflictSet].map((h) => h.plugin),
                                ...allDeclaredForPlatform.map((d) => d.plugin),
                            ];
                            if (!builtinPlatformIds.has(targetPlatform)) {
                                registry.freezeConflict(targetPlatform, [...new Set(conflictPlugins)]);
                            }
                            recordDiagnostic(
                                "warn",
                                "radar.source-conflict",
                                "rejected conflicting radar.sources contribution with duplicate platform identifier",
                                {
                                    platform: targetPlatform,
                                    contributionId: handle.id,
                                    contributorPlugin: handle.plugin,
                                    conflictingPlugins: [...new Set(conflictPlugins)],
                                },
                            );
                            return;
                        }

                        // 若数据库已存在该平台的历史切片，核验所有者插件身份（radar.data-layer 输出 1）
                        const coordinator = ensureCoordinator();
                        if (coordinator.store.isInitialized()) {
                            const stored = coordinator.store.getPlatformRecord(targetPlatform);
                            if (
                                stored !== null &&
                                stored.ownerPluginId !== "" &&
                                stored.ownerPluginId !== "nbook.radar.manual" &&
                                stored.ownerPluginId !== handle.plugin
                            ) {
                                recordDiagnostic(
                                    "warn",
                                    "radar.platform-owner-mismatch",
                                    "rejected radar.sources contribution attempting to take over platform owned by another plugin",
                                    {
                                        platform: targetPlatform,
                                        existingOwner: stored.ownerPluginId,
                                        attemptedOwner: handle.plugin,
                                        contributionId: handle.id,
                                    },
                                );
                                return;
                            }
                        }

                        const provider = handle.implementation();
                        if (provider === null || typeof provider !== "object" || provider.platform !== targetPlatform) {
                            recordDiagnostic(
                                "warn",
                                "radar.source-invalid",
                                "rejected radar.sources implementation whose platform does not match its declaration",
                                {declaredPlatform: targetPlatform, contributionId: handle.id, contributorPlugin: handle.plugin},
                            );
                            return;
                        }

                        try {
                            const unregister = registry.register(provider, {
                                ownerPluginId: handle.plugin,
                                ownerGeneration: nextGenerationFor(`${handle.plugin}:${targetPlatform}`),
                            });
                            activeContributedByPlatform.set(targetPlatform, {handle, unregister});
                            activeHandleToPlatform.set(handle, targetPlatform);
                        } catch (err) {
                            recordDiagnostic(
                                "warn",
                                isRadarError(err) && err.code === "platform-owner-mismatch"
                                    ? "radar.platform-owner-mismatch"
                                    : "radar.source-conflict",
                                "failed to register radar.sources provider",
                                {
                                    platform: targetPlatform,
                                    contributionId: handle.id,
                                    contributorPlugin: handle.plugin,
                                    error: err instanceof Error ? err.message : String(err),
                                },
                            );
                        }
                    },
                    revoke: (handle) => {
                        const platform = activeHandleToPlatform.get(handle);
                        if (platform !== undefined) {
                            activeHandleToPlatform.delete(handle);
                            const entry = activeContributedByPlatform.get(platform);
                            if (entry?.handle === handle) {
                                activeContributedByPlatform.delete(platform);
                                entry.unregister();
                            }
                        }
                        for (const [plat, set] of conflictHandlesByPlatform.entries()) {
                            if (set.delete(handle) && set.size === 0) {
                                conflictHandlesByPlatform.delete(plat);
                                registry.clearConflict(plat);
                            }
                        }
                    },
                };

                // 进程内并发写操作合并映射（配合 SQLite radar_operations 表实现跨调用号同参幂等与在途共享）
                const inFlightOperations = new Map<string, {
                    readonly toolName: string;
                    readonly argsHash: string;
                    readonly promise: Promise<unknown>;
                }>();

                const service: RadarService = {
                    status: async (input?: PlatformId | StatusQueryInput, signal?: AbortSignal) => {
                        if (typeof input === "string" || input === undefined) {
                            return ensureCoordinator().status(
                                {platform: input, includeDescriptors: true, signal},
                            );
                        }
                        return ensureCoordinator().status({...input, signal});
                    },
                    overview: (input: OverviewQueryInput) => ensureCoordinator().overview(input),
                    multiOverview: (input: MultiOverviewQueryInput) => ensureCoordinator().multiOverview(input),
                    sampleWorks: (filter: SampleWorksFilter) => ensureCoordinator().sampleWorks(filter),
                    workTimeline: (workUid, opts) => ensureCoordinator().workTimeline(workUid, opts),
                    hotParagraphs: (workUid, opts) => ensureCoordinator().hotParagraphs(workUid, opts),
                    readWorkDossierForTools: (workUid) => ensureCoordinator().queryWorkDossier({workUid}),
                    queryDashboardOverview: (query) => ensureCoordinator().queryDashboardOverview(query),
                    queryBoardWorksPage: (query) => ensureCoordinator().queryBoardWorksPage(query),
                    queryWorkDossier: (query) => ensureCoordinator().queryWorkDossier(query),
                    queryChapterParagraphContext: (query) => ensureCoordinator().queryChapterParagraphContext(query),
                    queryOpeningTriptych: (query) => ensureCoordinator().queryOpeningTriptych(query),
                    previewChapterSampling: (input: PreviewChapterSamplingInput, signal?: AbortSignal) =>
                        ensureCoordinator().previewChapterSampling({...input, signal}),
                    previewExportOrBrief: (query) => ensureCoordinator().previewExportOrBrief(query),
                    prepareBookOpeningHandoff: (input) => ensureCoordinator().prepareBookOpeningHandoff(input),
                    previewManualSnapshot: (input) => ensureCoordinator().previewManualSnapshot(input),
                    commitManualSnapshot: (input: CommitManualSnapshotRpcInput) => {
                        const out = ensureCoordinator().commitManualSnapshot(input);
                        return {run: out.run, slice: out.slice};
                    },
                    importManual: (input: ManualImportInput) => ensureCoordinator().importManualSnapshot(input).run,
                    collect: async (input: CollectBoardsInput = {}, signal?: AbortSignal) => {
                        const coordinator = ensureCoordinator();
                        return taskTracker.runJob("collect", signal, async (hooks) => {
                            const run = await coordinator.collectBoards({
                                ...input,
                                signal: hooks.signal,
                                onProgress: (label, percent) => {
                                    hooks.onProgress(label, percent);
                                    collectProgress.emit({percent: Math.min(100, Math.max(0, percent ?? 0))});
                                },
                                onCaptchaWaiting: (ev) => {
                                    hooks.bindRunId(ev.runId);
                                    hooks.onCaptchaWaiting(ev.url);
                                },
                                onCaptchaResolved: () => hooks.onCaptchaResolved(),
                            });
                            hooks.bindRunId(run.runId);
                            if (run.status === "partial") {
                                const okCount = run.items.filter((i) => i.status === "ok" || i.status === "partial").length;
                                const restCount = run.items.length - okCount;
                                hooks.setSummaryMessage(radarText("tasks.partialDone", {ok: okCount, rest: restCount}));
                            }
                            return run;
                        });
                    },
                    retryFailedRunItems: async (input: RetryFailedRunItemsInput, signal?: AbortSignal): Promise<RadarRunRecord> => {
                        const coordinator = ensureCoordinator();
                        if (!coordinator.store.isInitialized()) {
                            throw new RadarError("invalid-filter", `run "${input.runId}" not found`);
                        }
                        const previous = coordinator.store.getRun(input.runId);
                        if (previous === null) {
                            throw new RadarError("invalid-filter", `run "${input.runId}" not found`);
                        }
                        // 过滤天然客观边界项（app-only-skipped / platform-chapter-centric），仅重试可恢复的失败/跳过榜单（radar.data-layer 失败与恢复）
                        const retryableBoards = previous.items
                            .filter((item) => item.status !== "ok" && recoveryActionForReason(item.reasonCode) !== "none")
                            .map((item) => item.boardId);
                        if (retryableBoards.length === 0) {
                            return previous;
                        }
                        // 重抓到的是今天的榜单，只能记在今天：不带原运行的日期。
                        return service.collect(
                            {
                                boardIds: retryableBoards,
                                allowCdp: input.allowCdp ?? true,
                            },
                            signal,
                        );
                    },
                    collectChapters: async (input: CollectChaptersInput, signal?: AbortSignal): Promise<CollectChaptersOutput> => {
                        const coordinator = ensureCoordinator();
                        return taskTracker.runJob("collect-chapters", signal, async (hooks) => {
                            const summary = await coordinator.collectChapters({
                                ...input,
                                signal: hooks.signal,
                                onProgress: (label, percent) => {
                                    hooks.onProgress(label, percent);
                                    samplingProgress.emit({
                                        workUid: input.workUid,
                                        operationKey: input.operationKey ?? null,
                                        label,
                                        percent: Math.min(100, Math.max(0, percent ?? 0)),
                                    });
                                },
                                onCaptchaWaiting: (ev) => hooks.onCaptchaWaiting(ev.url),
                                onCaptchaResolved: () => hooks.onCaptchaResolved(),
                            });
                            return {
                                workUid: summary.workUid,
                                collectedChapters: summary.collectedChapters,
                                skippedChapters: summary.skippedChapters.map((item) => ({
                                    chapterId: item.chapterId,
                                    code: item.code,
                                    message: item.message,
                                })),
                                collectedParagraphStats: summary.collectedParagraphStats,
                                collectedBookReviews: summary.collectedBookReviews,
                            };
                        });
                    },
                    openDedicatedLoginWindow: async (
                        input: OpenDedicatedLoginInput = {},
                        signal?: AbortSignal,
                    ): Promise<OpenDedicatedLoginOutput> => {
                        let targetUrl = input.loginUrl?.trim() ?? "";
                        if (targetUrl === "" && input.platform !== undefined) {
                            const entry = registry.getEntry(input.platform);
                            const boardWithLogin = entry?.provider.boards.find((b) => typeof b.authLoginUrl === "string" && b.authLoginUrl !== "");
                            targetUrl = boardWithLogin?.authLoginUrl ?? entry?.provider.homepageUrl ?? "";
                        }
                        if (targetUrl === "") {
                            targetUrl = "https://www.qidian.com/";
                        }
                        const opened = await cdp.openDedicatedLoginWindow(targetUrl, signal);
                        return {...opened, url: targetUrl};
                    },
                    confirmExternalCdpTarget: async (signal?: AbortSignal) => cdp.confirmExternalTarget(signal),
                    setWorkStarred: (input: SetWorkStarredInput) => ensureCoordinator().setWorkStarred(input),
                    saveFilter: (input: SaveFilterInput) =>
                        ensureCoordinator().saveFilter({
                            filterId: input.filterId ?? `flt_${randomUUID().slice(0, 10)}`,
                            name: input.name,
                            platform: input.platform,
                            genderChannel: input.genderChannel,
                            boardScope: input.boardScope,
                            filterRuleVersion: input.filterRuleVersion ?? 1,
                            criteriaJson: input.criteriaJson,
                            lastSeenSliceId: input.lastSeenSliceId ?? null,
                        }),
                    deleteSavedFilter: (filterId: string) => ({deleted: ensureCoordinator().deleteSavedFilter(filterId)}),
                    saveStudyNote: (input: SaveStudyNoteInput) =>
                        ensureCoordinator().saveStudyNote({
                            noteId: input.noteId ?? `note_${randomUUID().slice(0, 10)}`,
                            studyKey: input.studyKey,
                            workUid: input.workUid ?? null,
                            tag: input.tag,
                            bodyText: input.bodyText,
                            lockedSliceIds: input.lockedSliceIds ?? [],
                        }),
                    getStorageStatus: () => ensureCoordinator().measureStorageBreakdown(),
                    previewCleanup: (cutoffDate: string) => ensureCoordinator().previewCleanup(cutoffDate),
                    executeCleanup: (cutoffDate: string) => ensureCoordinator().executeCleanup(cutoffDate),
                    configureDirectSchedule: (patch: ConfigureDirectScheduleInput) => {
                        const sched = ensureScheduler();
                        const next = sched.configure(patch);
                        if (next.enabled) {
                            sched.startBackgroundLoop();
                        } else {
                            sched.stop();
                        }
                        return next;
                    },
                    exportStyleLab: (input: (ExportStyleLabInput & {readonly isExternalCaller?: boolean; readonly hideLocalPaths?: boolean}) = {}) =>
                        ensureCoordinator().exportStyleLab({
                            outDir: input.outDir,
                            isExternalCaller: input.isExternalCaller,
                            hideLocalPaths: input.hideLocalPaths,
                            filter: {
                                platforms: input.platforms,
                                workUids: input.workUids,
                                onlyWithChapters: input.onlyWithChapters,
                            },
                        }),
                    isExternalVipSamplingAuthorized: () => settings.get(radarSettings.settings.allowExternalVipSampling),
                    executeIdempotentWrite: async <T>(
                        toolName: string,
                        operationKey: string,
                        normalizedArgs: Readonly<Record<string, unknown>>,
                        run: () => Promise<{readonly status: "succeeded" | "partial" | "failed" | "cancelled"; readonly targetId: string | null; readonly value: T}>,
                    ): Promise<{readonly reused: boolean; readonly value: T}> => {
                        const argsHash = createHash("sha256")
                            .update(`${toolName}:${stableJsonStringify(normalizedArgs)}`, "utf8")
                            .digest("hex");

                        const running = inFlightOperations.get(operationKey);
                        if (running !== undefined) {
                            if (running.toolName !== toolName || running.argsHash !== argsHash) {
                                throw new RadarError(
                                    "operation-key-conflict",
                                    `operationKey "${operationKey}" is already in flight with different tool or parameters`,
                                );
                            }
                            const value = (await running.promise) as T;
                            return {reused: true, value};
                        }

                        const coordinator = ensureCoordinator();
                        const ledger = coordinator.store.beginOrReuseOperation({
                            operationKey,
                            toolName,
                            argsHash,
                        });
                        if (ledger.reused && ledger.record.resultJson !== null && ledger.record.status !== "running") {
                            return {
                                reused: true,
                                value: JSON.parse(ledger.record.resultJson) as T,
                            };
                        }

                        const taskPromise = (async (): Promise<T> => {
                            try {
                                const out = await run();
                                coordinator.store.completeOperation({
                                    operationKey,
                                    status: out.status,
                                    targetId: out.targetId,
                                    resultJson: JSON.stringify(out.value),
                                });
                                return out.value;
                            } catch (err) {
                                coordinator.store.completeOperation({
                                    operationKey,
                                    status: "failed",
                                    targetId: null,
                                    resultJson: null,
                                });
                                throw err;
                            } finally {
                                inFlightOperations.delete(operationKey);
                            }
                        })();

                        inFlightOperations.set(operationKey, {toolName, argsHash, promise: taskPromise});
                        const value = await taskPromise;
                        return {reused: false, value};
                    },
                };

                // 若本地已有初始化过的 radar.sqlite，先尝试无阻塞自愈前次崩溃遗留 running 批次（不长持写锁），再按需挂载已开启的定时直采（空库不建文件）
                try {
                    const coordinator = ensureCoordinator();
                    if (coordinator.store.isInitialized()) {
                        coordinator.store.recoverInterruptedRunsIfUnlocked?.();
                        ensureScheduler();
                    }
                } catch {
                    // 数据库版本不兼容或被锁时留待显式调用按失败码报告，不阻塞宿主启动
                }

                const mapErrorForRemote = (err: unknown): {readonly code: RadarErrorCode; readonly detail: string} => {
                    if (isRadarError(err)) {
                        return {code: err.code, detail: err.message};
                    }
                    return {code: "invalid-filter", detail: err instanceof Error ? err.message : String(err)};
                };

                const remoteImpl: RemoteImplementation<typeof radarContract> = {
                    methods: {
                        queryDashboardOverview: async (input, callCtx) => {
                            try {
                                return callCtx.ok(await service.queryDashboardOverview(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        queryBoardWorksPage: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.queryBoardWorksPage(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        queryWorkDossier: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.queryWorkDossier(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        queryChapterParagraphContext: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.queryChapterParagraphContext(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        queryOpeningTriptych: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.queryOpeningTriptych(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        previewChapterSampling: async (input, callCtx) => {
                            try {
                                return callCtx.ok(await service.previewChapterSampling(input, callCtx.signal));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        previewExportOrBrief: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.previewExportOrBrief(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        prepareBookOpeningHandoff: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.prepareBookOpeningHandoff(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        status: async (input, callCtx) => {
                            try {
                                return callCtx.ok(await service.status(input, callCtx.signal));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        overview: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.overview(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        multiOverview: async (input, callCtx) => {
                            try {
                                return callCtx.ok([...service.multiOverview(input)]);
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        sampleWorks: async (input, callCtx) => {
                            try {
                                return callCtx.ok([...service.sampleWorks(input)]);
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        workTimeline: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.workTimeline(input.workUid, {
                                    days: input.days,
                                    includeReviews: input.includeReviews,
                                    compareWorkUids: input.compareWorkUids,
                                }));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        hotParagraphs: async (input, callCtx) => {
                            try {
                                return callCtx.ok([...service.hotParagraphs(input.workUid, {
                                    topK: input.topK,
                                    startChapter: input.startChapter,
                                    endChapter: input.endChapter,
                                    enforceModelBudget: false,
                                })]);
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        getStorageStatus: async (_input, callCtx) => {
                            try {
                                return callCtx.ok(service.getStorageStatus());
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        previewCleanup: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.previewCleanup(input.cutoffDate));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        previewManualSnapshot: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.previewManualSnapshot(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        commitManualSnapshot: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.commitManualSnapshot(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        importManual: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.importManual(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        collect: async (input, callCtx) => {
                            try {
                                return callCtx.ok(await service.collect(input, callCtx.signal));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        retryFailedRunItems: async (input, callCtx) => {
                            try {
                                return callCtx.ok(await service.retryFailedRunItems(input, callCtx.signal));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        collectChapters: async (input, callCtx) => {
                            try {
                                return callCtx.ok(await service.collectChapters(input, callCtx.signal));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        openDedicatedLoginWindow: async (input, callCtx) => {
                            try {
                                return callCtx.ok(await service.openDedicatedLoginWindow(input, callCtx.signal));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        confirmExternalCdpTarget: async (_input, callCtx) => {
                            try {
                                return callCtx.ok(await service.confirmExternalCdpTarget(callCtx.signal));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        setWorkStarred: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.setWorkStarred(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        saveFilter: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.saveFilter(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        deleteSavedFilter: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.deleteSavedFilter(input.filterId));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        saveStudyNote: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.saveStudyNote(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        executeCleanup: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.executeCleanup(input.cutoffDate));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        configureDirectSchedule: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.configureDirectSchedule(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        exportStyleLab: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.exportStyleLab(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                    },
                    events: {
                        slicesUpdated,
                        samplingProgress,
                        collectProgress,
                    },
                };

                context.onStop(() => {
                    stopped = true;
                    unwatchSettings();
                    schedulerInstance?.stop();
                    schedulerInstance = null;
                    taskTracker.stopAll();
                    for (const entry of activeContributedByPlatform.values()) {
                        entry.unregister();
                    }
                    activeContributedByPlatform.clear();
                    activeHandleToPlatform.clear();
                    conflictHandlesByPlatform.clear();
                    if (coordinatorInstance !== null) {
                        coordinatorInstance.close();
                        coordinatorInstance = null;
                        storeInstance = null;
                    } else if (storeInstance !== null) {
                        storeInstance.close();
                        storeInstance = null;
                    }
                    cdp.close();
                });

                return {
                    services: [provideService(radarServiceKey, service)],
                    remote: [provideRemote(radarContract, () => remoteImpl)],
                    receivers: {[RADAR_SOURCES_POINT]: sourcesReceiver},
                    contributions: {
                        [EXTENSIONS_POINT]: {
                            [RADAR_MARKET_ANALYST_EXTENSION]: createRadarAnalystExtension(() => service),
                        },
                        [PROJECT_TEMPLATE_SECTIONS_POINT]: radarTemplateSections,
                        [TOOLS_POINT]: createRadarToolImplementations(() => service),
                    },
                };
            },
        })],
    };
}

export const radarBackendPlugin: PluginDefinition = createRadarBackendPlugin();
