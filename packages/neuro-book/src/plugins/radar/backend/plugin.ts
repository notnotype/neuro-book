/**
 * `nbook.radar` 服务端入口（docs/specs/radar/data-layer.md、content-comments-and-corpus.md、analytics-and-tools.md）：
 *
 * 1. 只在 `location: "server"` 运行，不声明 `project` 入口，所有持久化文件严格落于 `<StateRoot>/radar/`，零触碰作品 `.nbook/`；
 * 2. 启动零阻塞：入口激活时只完成内存注册表与贡献点装配，不打开 SQLite、不联网、不启动 Chrome；首次调用时才懒打开 `radar.sqlite`；
 * 3. 拥有开放式数据源贡献点 `radar.sources`：默认注册内置 `fanqie` 与 `qidian` 提供方，同时接收任意第三方或后续插件注册新平台，
 *    检测到重复 `platform` 声明冲突时拒绝冲突项并记 `radar.source-conflict` 诊断；
 * 4. 对接 `nbook.network`（统一出口代理）、`nbook.tasks`（应用级后台任务与验证码 `waiting` 状态）、`nbook.settings` 与 `nbook.agent`。
 */

import {randomUUID} from "node:crypto";
import {join} from "node:path";

import {
    CdpBrowserManager,
    createFanqieProvider,
    createQidianProvider,
    DirectHttpClient,
    isAbortError,
    isRadarError,
    RadarCoordinator,
    RadarError,
    RadarSourceRegistry,
    validateLoopbackCdpEndpoint,
} from "@notnotype/nb-radar";
import type {RadarClock, RadarSourceProvider} from "@notnotype/nb-radar";
import {openRadarStore} from "@notnotype/nb-radar/bun-sqlite";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {ContributionHandle, ContributionReceiver, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";
import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";

import {EXTENSIONS_POINT, TOOLS_POINT} from "nbook/plugins/agent/shared/contracts";
import {networkKey} from "nbook/plugins/network/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {tasksKey} from "nbook/plugins/tasks/shared/contracts";
import type {BackgroundTasks, ProvidedRow, RowState} from "nbook/plugins/tasks/shared/contracts";
import {clockKey, stateRootKey} from "nbook/shared/host";

import {descriptor} from "../plugin";
import {
    RADAR_MARKET_ANALYST_EXTENSION,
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
    ExportStyleLabInput,
    ManualImportInput,
    OverviewQueryInput,
    PlatformId,
    RadarErrorCode,
    RadarService,
    RadarSourceDeclaration,
    SampleWorksFilter,
} from "../shared/contracts";
import {radarText} from "../shared/text";
import {createRadarAnalystExtension, radarAnalystExtension} from "./guidance";
import {createRadarToolImplementations, RADAR_TOOL_DECLARATIONS} from "./tools";

export interface CreateRadarBackendPluginOptions {
    readonly builtinProviders?: readonly RadarSourceProvider[];
    readonly createCdpManager?: (radarDir: string, clock: RadarClock, fetchFn: typeof fetch) => CdpBrowserManager;
}

function adaptRuntimeClock(clock: RuntimeClock): RadarClock {
    return {
        now: () => clock.now(),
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

interface TrackedTaskTracker {
    runJob<T>(
        kind: "collect-boards" | "collect-chapters",
        parentSignal: AbortSignal | undefined,
        execute: (hooks: {
            readonly signal: AbortSignal;
            readonly onProgress: (msg: string, pct: number) => void;
            readonly onCaptchaWaiting: (url: string) => void;
            readonly onCaptchaResolved: () => void;
        }) => Promise<T>,
    ): Promise<T>;
    stopAll(): void;
}

function createRadarTaskTracker(tasks: BackgroundTasks | null, clock: RuntimeClock): TrackedTaskTracker {
    interface JobState {
        readonly id: string;
        readonly kind: "collect-boards" | "collect-chapters";
        readonly controller: AbortController;
        readonly startedAt: number;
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
                    title: j.kind === "collect-boards" ? radarText("tasks.collectBoards") : radarText("tasks.collectChapters"),
                    message: j.message,
                    progress: j.state === "running" || j.state === "waiting" ? j.progress : null,
                    state: j.state,
                    kind: j.kind,
                    kindLabel: j.kind === "collect-boards" ? radarText("tasks.collectBoards") : radarText("tasks.collectChapters"),
                    form: "once",
                    owner: {kind: "app"},
                    startedAt: j.startedAt,
                    endedAt: j.endedAt,
                    stoppable: j.state === "running" || j.state === "waiting",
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
            kind: "collect-boards" | "collect-chapters",
            parentSignal: AbortSignal | undefined,
            execute: (hooks: {
                readonly signal: AbortSignal;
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

            try {
                const result = await execute({
                    signal: controller.signal,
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
                job.endedAt = clock.now();
                notify();
                return result;
            } catch (err) {
                job.state = controller.signal.aborted || isAbortError(err) ? "cancelled" : "failed";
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
                radarAnalystExtension.activationEvent,
                ...RADAR_TOOL_DECLARATIONS.map((t) => t.activationEvent),
            ],
            contributions: [
                radarAnalystExtension.contribution,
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

                const recordDiagnostic = (
                    level: "info" | "warn",
                    event: string,
                    message: string,
                    data: Readonly<Record<string, unknown>>,
                ): void => {
                    diagnostics.record({level, event, message, data, source: {plugin: descriptor.id}});
                };

                const registry = new RadarSourceRegistry();
                const builtinProviders = options.builtinProviders ?? [
                    createFanqieProvider(),
                    createQidianProvider(),
                ];
                const builtinPlatformIds = new Set<string>();
                for (const provider of builtinProviders) {
                    registry.register(provider);
                    builtinPlatformIds.add(provider.platform);
                }

                const http = new DirectHttpClient({
                    fetch: egressFetch,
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
                    const rawEndpoint = settings.get(radarSettings.settings.cdpEndpoint);
                    const autoLaunch = settings.get(radarSettings.settings.cdpAutoLaunch);
                    try {
                        validateLoopbackCdpEndpoint(rawEndpoint);
                        cdp.configure({endpoint: rawEndpoint, autoLaunch});
                    } catch (err) {
                        recordDiagnostic("warn", "radar.invalid-cdp-setting", "ignored non-loopback CDP endpoint in settings", {
                            endpoint: rawEndpoint,
                            error: err instanceof Error ? err.message : String(err),
                        });
                    }
                };
                syncDynamicSettings();
                const unwatchSettings = settings.onDidChange(() => syncDynamicSettings());

                // 懒打开 SQLite 协调器：启动阶段零磁盘 I/O，首次服务或工具调用才初始化 `<StateRoot>/radar/radar.sqlite`
                let coordinatorInstance: RadarCoordinator | null = null;
                let stopped = false;

                const ensureCoordinator = (): RadarCoordinator => {
                    if (stopped) {
                        throw new RadarError("platform-unavailable", "nbook.radar server entry has stopped");
                    }
                    if (coordinatorInstance === null) {
                        syncDynamicSettings();
                        const store = openRadarStore({radarDir});
                        coordinatorInstance = new RadarCoordinator({
                            radarDir,
                            store,
                            registry,
                            http,
                            cdp,
                            onDiagnostic: (entry) => recordDiagnostic(entry.level, entry.event, entry.message, entry.data),
                        });
                    }
                    return coordinatorInstance;
                };

                const taskTracker = createRadarTaskTracker(tasks, runtimeClock);

                // `radar.sources` 贡献接收器：识别声明层与活动层的重复 `platform` 撞名，冲突双方均不生效并记 `radar.source-conflict`
                const activeContributedUnregisters = new Map<ContributionHandle<RadarSourceDeclaration, unknown>, () => void>();
                const sourcesReceiver: ContributionReceiver<RadarSourceDeclaration, RadarSourceProvider> = {
                    published: (handle) => {
                        const targetPlatform = handle.declaration.platform;
                        const allDeclaredForPlatform = context.declarations
                            .list(RADAR_SOURCES_POINT)
                            .filter((d) => (d.declaration as RadarSourceDeclaration | undefined)?.platform === targetPlatform);

                        if (builtinPlatformIds.has(targetPlatform) || allDeclaredForPlatform.length > 1) {
                            recordDiagnostic(
                                "warn",
                                "radar.source-conflict",
                                "rejected conflicting radar.sources contribution with duplicate platform identifier",
                                {
                                    platform: targetPlatform,
                                    contributionId: handle.id,
                                    contributorPlugin: handle.plugin,
                                    conflictingContributions: allDeclaredForPlatform.map((d) => d.id),
                                },
                            );
                            return;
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
                            const unregister = registry.register(provider);
                            activeContributedUnregisters.set(handle, unregister);
                        } catch (err) {
                            recordDiagnostic(
                                "warn",
                                "radar.source-conflict",
                                "failed to register radar.sources provider due to duplicate platform",
                                {
                                    platform: targetPlatform,
                                    contributionId: handle.id,
                                    error: err instanceof Error ? err.message : String(err),
                                },
                            );
                        }
                    },
                    revoke: (handle) => {
                        const unregister = activeContributedUnregisters.get(handle);
                        if (unregister !== undefined) {
                            activeContributedUnregisters.delete(handle);
                            unregister();
                        }
                    },
                };

                const service: RadarService = {
                    status: async (platform?: PlatformId, signal?: AbortSignal) => {
                        return ensureCoordinator().status(platform, signal);
                    },
                    overview: (input: OverviewQueryInput) => {
                        return ensureCoordinator().overview(input);
                    },
                    sampleWorks: (filter: SampleWorksFilter) => {
                        return ensureCoordinator().sampleWorks(filter);
                    },
                    workTimeline: (workUid: string, days?: number) => {
                        return ensureCoordinator().workTimeline(workUid, days);
                    },
                    hotParagraphs: (workUid: string, topK?: number) => {
                        return ensureCoordinator().hotParagraphs(workUid, topK);
                    },
                    collect: async (input: CollectBoardsInput = {}, signal?: AbortSignal) => {
                        const coordinator = ensureCoordinator();
                        return taskTracker.runJob("collect-boards", signal, async (hooks) => {
                            const run = await coordinator.collectBoards({
                                ...input,
                                signal: hooks.signal,
                                onProgress: hooks.onProgress,
                                onCaptchaWaiting: (ev) => hooks.onCaptchaWaiting(ev.url),
                                onCaptchaResolved: () => hooks.onCaptchaResolved(),
                            });
                            const retentionDays = settings.get(radarSettings.settings.snapshotRetentionDays);
                            const cutoffMs = runtimeClock.now() - retentionDays * 86_400_000;
                            const cutoffDate = new Date(cutoffMs).toISOString().slice(0, 10);
                            coordinator.store.pruneSnapshotsBefore(cutoffDate);
                            return run;
                        });
                    },
                    collectChapters: async (input: CollectChaptersInput, signal?: AbortSignal): Promise<CollectChaptersOutput> => {
                        const coordinator = ensureCoordinator();
                        return taskTracker.runJob("collect-chapters", signal, async (hooks) => {
                            const summary = await coordinator.collectChapters({
                                ...input,
                                signal: hooks.signal,
                                onProgress: hooks.onProgress,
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
                    importManual: (input: ManualImportInput) => {
                        return ensureCoordinator().importManualSnapshot(input).run;
                    },
                    exportStyleLab: (input: ExportStyleLabInput = {}) => {
                        return ensureCoordinator().exportStyleLab({
                            outDir: input.outDir,
                            filter: {
                                platforms: input.platforms,
                                workUids: input.workUids,
                                onlyWithChapters: input.onlyWithChapters,
                            },
                        });
                    },
                };

                const mapErrorForRemote = (err: unknown): {readonly code: RadarErrorCode; readonly detail: string} => {
                    if (isRadarError(err)) {
                        return {code: err.code, detail: err.message};
                    }
                    return {code: "invalid-filter", detail: err instanceof Error ? err.message : String(err)};
                };

                const remoteImpl: RemoteImplementation<typeof radarContract> = {
                    methods: {
                        status: async (input, callCtx) => {
                            try {
                                return callCtx.ok(await service.status(input.platform, callCtx.signal));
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
                        sampleWorks: async (input, callCtx) => {
                            try {
                                return callCtx.ok([...service.sampleWorks(input)]);
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        workTimeline: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.workTimeline(input.workUid, input.days));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                        hotParagraphs: async (input, callCtx) => {
                            try {
                                return callCtx.ok([...service.hotParagraphs(input.workUid, input.topK)]);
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
                        collectChapters: async (input, callCtx) => {
                            try {
                                return callCtx.ok(await service.collectChapters(input, callCtx.signal));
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
                        exportStyleLab: async (input, callCtx) => {
                            try {
                                return callCtx.ok(service.exportStyleLab(input));
                            } catch (err) {
                                return callCtx.fail("radar-failed", mapErrorForRemote(err));
                            }
                        },
                    },
                };

                context.onStop(() => {
                    stopped = true;
                    unwatchSettings();
                    taskTracker.stopAll();
                    for (const unregister of activeContributedUnregisters.values()) {
                        unregister();
                    }
                    activeContributedUnregisters.clear();
                    if (coordinatorInstance !== null) {
                        coordinatorInstance.close();
                        coordinatorInstance = null;
                    } else {
                        cdp.close();
                    }
                });

                return {
                    services: [provideService(radarServiceKey, service)],
                    remote: [provideRemote(radarContract, () => remoteImpl)],
                    receivers: {[RADAR_SOURCES_POINT]: sourcesReceiver},
                    contributions: {
                        [EXTENSIONS_POINT]: {
                            [RADAR_MARKET_ANALYST_EXTENSION]: createRadarAnalystExtension(() => service),
                        },
                        [TOOLS_POINT]: createRadarToolImplementations(() => service),
                    },
                };
            },
        })],
    };
}

export const radarBackendPlugin: PluginDefinition = createRadarBackendPlugin();
