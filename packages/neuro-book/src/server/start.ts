/**
 * NeuroBook 服务端的装配：启动与停止的顺序、回环与来源、准入与排空、退出码都在 nb-host 的 `startHostServer`
 * （docs/specs/runtime/server-host.md）；这里给 NeuroBook 的名字、插件表、宿主能力、宿主接口与两个扩展。
 *
 * 两个扩展的先后就是停止开头的先后：开发任务先 abort（与排空并行等它结束），项目管理器再停止接纳（排空期间不会再有项目被
 * 打开）。项目管理器在运行实例建立后的同一个同步段里建（项目实例是它的子实例）；路由的回调、宿主能力与宿主接口都晚绑定它。
 */

import {randomUUID} from "node:crypto";
import {realpathSync} from "node:fs";
import {homedir} from "node:os";
import {basename, dirname, join, resolve} from "node:path";

import {RESTART_STOP_SOURCE, startHostServer} from "@notnotype/nb-host/server";
import type {DrainClock, ExitCode, HostServerExtension, ProcessEvents} from "@notnotype/nb-host/server";
import {NEUROBOOK_PLATFORM} from "@notnotype/nb-plugin-format/neurobook";
import type {Application, StopResult} from "@notnotype/nb-runtime/application";
import type {DiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {createPluginInventory, pluginInventoryKey} from "nbook/plugin-platform/backend/inventory";
import {readMarketBans} from "nbook/plugin-platform/backend/markets/bans";
import {createPluginUploads, pluginUploadsKey} from "nbook/plugin-platform/backend/uploads";
import type {PluginUploads} from "nbook/plugin-platform/backend/uploads";
import {createPluginPackages, pluginPackagesKey} from "nbook/plugin-platform/backend/packages";
import {installedPlugins, NO_PREPARED_PLUGINS} from "nbook/plugin-platform/backend/startup";
import {pluginProblems} from "nbook/plugin-platform/shared/problems";
import type {PluginsPreparation} from "nbook/plugin-platform/backend/startup";
import {productPlugins} from "nbook/manifest";
import {defaultStateRoot} from "nbook/cli/state-root";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";
import type {PluginDescriptor} from "nbook/manifest";
import {clockKey, runningWorkKey, serverAddressKey, serverInstanceKey, serverRestartKey, serverStoppingKey, startupEnvKey, stateRootKey, userDirectoriesKey} from "nbook/shared/host";
import type {ServerInstanceHost, ServerRestart} from "nbook/shared/host";
import {PRODUCT_VERSION} from "nbook/shared/product";
import {projectsKey} from "nbook/shared/projects";
import {instanceRunFormOf, RUN_FORM_ENV, SUPERVISOR_PID_ENV, supervisorPidOf} from "nbook/shared/run-form";
import {pluginVersionSatisfies} from "nbook/plugin-platform/shared/versions";

import {createBrowserBootstrapRoute} from "./browser-bootstrap";
import type {ServerConfig} from "./config";
import {bindRestartRequest, bindStopRequest} from "./instance";
import type {StateRootClaim} from "./instance";
import {INSTANCES_DIR_ENV, registerActiveInstance, resolveInstancesDirectory} from "./instance-registry";
import type {MigratedStateRoot} from "./state-migrations/token";
import {createPluginCatalogsRoute, createPluginFilesRoute} from "./plugin-files";
import {createRunningWork, createRunningWorkRoute, mergeRunningWork} from "./running-work";
import type {RunningWorkRegistry} from "./running-work";
import {createStoppingNotices} from "./stopping";
import type {StoppingNotices} from "./stopping";
import {takeRestartMarker, writeRestartMarker} from "./restart-marker";
import {startupEnv} from "./startup-env";
import {resolveUserDirectories} from "./user-directories";
import {HTTP_PLUGIN_ID, manifestServerPlugins} from "./plugins";
import type {ServerPluginContext} from "./plugins";
import {createProjectManager} from "./projects/manager";
import type {ProjectManager} from "./projects/manager";
import {createProjectRegistry} from "./projects/registry";
import type {ProjectRegistry} from "./projects/registry";

export interface StartServerOptions {
    readonly config: ServerConfig;
    /**
     * 已认领的状态根（`claimNeuroBook`，必须就是 `config.stateRoot`）。本函数接管它：就绪时发布地址，停止开始时标记，
     * 停止结算后或装配失败时放下。没有认领就起不了服务端，一个状态根只跑一个实例由此保证。
     */
    readonly claim: StateRootClaim;
    /**
     * 状态迁移放行的证明（`state-startup.ts` 的 `claimMigratePrepare` 交回；进程内测试用 `testing/` 的 `freshMigrated`），
     * 必须是 `config.stateRoot` 的。启动序列不能先于迁移（docs/specs/runtime/state-migrations.md 输出 1）。
     */
    readonly migrated: MigratedStateRoot;
    /** 本进程加载的清单；缺省是产品清单，开发入口另加开发清单。 */
    readonly manifest?: ReadonlyArray<PluginDescriptor>;
    /** 装配插件；缺省按清单。测试经这里加入自己的插件，产品代码不含测试分支。 */
    readonly plugins?: (context: ServerPluginContext) => ReadonlyArray<PluginDefinition>;
    /**
     * 本次启动的第三方插件，由进程入口在启动之前用 `prepareInstalledPlugins` 得出（它要取跨进程的锁，是异步的）。
     * 缺省没有第三方插件。
     */
    readonly prepared?: PluginsPreparation;
    readonly process?: ProcessEvents;
    readonly signals?: ReadonlyArray<NodeJS.Signals>;
    readonly stopInput?: NodeJS.ReadableStream | null;
    /** HTTP 与 RPC 排空的截止计时。 */
    readonly clock?: DrainClock;
    /** 宿主能力 `clockKey` 的时钟；缺省系统时钟，测试可注入手动时钟。 */
    readonly pluginClock?: RuntimeClock;
    /** 项目宽限期与子进程启动、停止截止的计时；缺省系统时钟。 */
    readonly projectClock?: RuntimeClock;
    /** 项目宿主入口脚本；缺省是产品入口（见 `productProjectEntry`），开发入口与测试另给。 */
    readonly projectEntry?: string;
    /** 项目子进程的基础环境变量；缺省继承本进程。 */
    readonly projectEnv?: Readonly<Record<string, string | undefined>>;
    /** 项目子进程输出的去处（每行已加前缀与换行）；缺省本进程的标准输出与标准错误。 */
    readonly projectOutput?: {readonly stdout: (text: string) => void; readonly stderr: (text: string) => void};
    readonly onListening?: (url: string) => void;
    /** RPC 端口开始监听后报告地址（`ws://…/`）。 */
    readonly onRpcListening?: (url: string) => void;
    /** 致命通道，必须同步写完；缺省写进程的标准错误描述符。 */
    readonly writeFatal?: (line: string) => void;
    /** 启动时的环境变量快照；缺省取进程入口记录的 `startupEnv`，测试可显式注入而不改全局 `process.env`。 */
    readonly startupEnv?: Readonly<Record<string, string | undefined>>;
    /**
     * 本机同用户活跃实例发现目录；缺省在 `product` / `development` 下取用户级发现目录，`fixture` 测试未设 `NBOOK_INSTANCES_DIR`
     * 时为 null（避免进程内单测写入本机真实用户目录）。
     */
    readonly instancesDir?: string | null;
    /** 发现表写入函数；缺省 `registerActiveInstance`，测试可注入以构造慢写或交错停止。 */
    readonly registerInstance?: typeof registerActiveInstance;
    /**
     * 运行实例可用之后在后台做的开发任务，只由开发入口给出（样例作品，见 `dev/sample.ts`）。它拿到的是项目管理器用的同一个
     * 登记表实例，登记表仍只有一个写者。启动失败、或在可用之前已开始停止时不启动；停止序列开头 abort 它，与排空并行等它结束。
     */
    readonly devTask?: (context: {readonly registry: ProjectRegistry; readonly stateRoot: string}) => DevTask;
}

/** 后台开发任务的停止：abort 并等它结束（截止由任务自己定），完成后不再写任何东西。 */
export interface DevTask {
    stop(): Promise<void>;
}

export interface ServerStopOutcome {
    readonly exitCode: ExitCode;
    /** 停止中失败的步骤（HTTP 或 RPC 排空、插件关闭、项目子进程的停止）；为空表示停止完整。 */
    readonly failures: ReadonlyArray<unknown>;
    readonly result: StopResult;
}

export interface RunningServer {
    readonly application: Application;
    readonly projects: ProjectManager;
    /** 运行实例可用时完成；启动失败时拒绝（`ServerStartupError`）。 */
    readonly ready: Promise<void>;
    readonly stopped: Promise<ServerStopOutcome>;
    /** 监听成功后的地址；未监听为 null。 */
    readonly url: string | null;
    /** 内核 RPC 端口的地址（`ws://…/`）；返回时已在监听。 */
    readonly rpcUrl: string;
    /** 此刻已被接纳或在等就绪的请求数（HTTP 请求与 RPC 升级）。 */
    readonly activeRequests: number;
    requestStop(source: string): void;
}

/** 产品的项目宿主入口：打包产物里是与本文件同目录的 `project.js`（同一次 `build:server` 产出），源码里是 `src/project/main.ts`。 */
function productProjectEntry(): string {
    return import.meta.path.endsWith(".js") ? join(import.meta.dir, "project.js") : join(import.meta.dir, "..", "project", "main.ts");
}

function canonicalizePath(target: string): string {
    const absolute = resolve(target);
    const tail: string[] = [];
    let cursor = absolute;
    for (;;) {
        try {
            const real = realpathSync(cursor);
            const joined = tail.length === 0 ? real : join(real, ...tail.reverse());
            return process.platform === "win32" ? joined.toLowerCase() : joined;
        } catch {
            const parent = dirname(cursor);
            if (parent === cursor) {
                return process.platform === "win32" ? absolute.toLowerCase() : absolute;
            }
            tail.push(basename(cursor));
            cursor = parent;
        }
    }
}

export function startServer(options: StartServerOptions): RunningServer {
    // 令牌是别的状态根的：调用方接线错了。本函数已接管认领，放下它再抛，免得状态根一直停在“启动中”。
    if (options.migrated.stateRoot !== options.config.stateRoot) {
        void options.claim.release();
        throw new Error(`状态迁移的令牌属于 ${options.migrated.stateRoot}，不是要启动的状态根 ${options.config.stateRoot}`);
    }
    const builtinManifest = options.manifest ?? productPlugins;
    // 第三方插件集合在启动前已确定，进程生命期内不变（docs/specs/runtime/plugin-install.md）。
    const prepared = options.prepared ?? NO_PREPARED_PLUGINS;
    const installed = installedPlugins(prepared.startup);
    const thirdPartyIds = new Set(installed.map((plugin) => plugin.id));
    const stateRoot = Object.freeze({path: options.config.stateRoot});
    // 文档目录要查文件系统，能力建立时才等它；主目录同步可得。
    const home = homedir();
    const userDirectories = resolveUserDirectories({platform: process.platform, env: process.env, home});
    const registry = createProjectRegistry({stateRoot: options.config.stateRoot, cwd: process.cwd(), home});

    // 运行实例与项目管理器在扩展的 attach 里才有：路由的回调与停止都只会在那之后用到它们。宿主能力不同：内核在建立运行实例的
    // 同步段里就开始启动激活，插件可能在那时解析它，所以它等管理器建好。
    let application: Application | null = null;
    let projects: ProjectManager | null = null;
    const projectsReady = Promise.withResolvers<ProjectManager>();
    const projectTitle = (reference: string): Promise<string | null> => (projects === null ? Promise.resolve(null) : projects.displayTitle(reference));
    // 在跑的工作的登记表要写诊断，诊断存储由 nb-host 建好后才经宿主接口与宿主能力的上下文交来（两处是同一个存储，先到的那处建）。
    let runningWork: RunningWorkRegistry | null = null;
    const runningWorkOf = (store: DiagnosticsStore): RunningWorkRegistry => (runningWork ??= createRunningWork((record) => void store.record(record)));
    let stoppingNotices: StoppingNotices | null = null;
    const stoppingNoticesOf = (store: DiagnosticsStore): StoppingNotices => (stoppingNotices ??= createStoppingNotices((record) => void store.record(record)));

    // 本次启动的身份与上一个进程交来的重启标记（docs/specs/runtime/server-host.md）。认领已经成功才读，读完即删；没有 `--restarted`
    // 时标记也读也删（上一次重启没接上留下的陈旧标记不能留给下一次），但不交出 `restartedFrom`。
    const effectiveEnv = options.startupEnv ?? startupEnv;
    const effectiveHome = effectiveEnv.HOME?.trim() || home;
    const runId = randomUUID();
    let startedAt = Date.now();
    const runForm = instanceRunFormOf(effectiveEnv[RUN_FORM_ENV], options.claim.kind);
    const supervisorPid = supervisorPidOf(effectiveEnv[SUPERVISOR_PID_ENV]);
    const isDefaultRoot =
        canonicalizePath(options.config.stateRoot) ===
        canonicalizePath(defaultStateRoot(process.platform, effectiveEnv, effectiveHome));
    const instancesDir =
        options.instancesDir !== undefined
            ? options.instancesDir
            : options.claim.kind === "fixture" && !effectiveEnv[INSTANCES_DIR_ENV]?.trim()
              ? null
              : resolveInstancesDirectory({platform: process.platform, env: effectiveEnv, home: effectiveHome, cwd: process.cwd()});
    const marker = takeRestartMarker(options.config.stateRoot);
    const restartedFrom = async (): Promise<string | null> => (options.config.restarted ? (await marker).runId : null);

    let listenedPort: number | null = null;
    let stopAccepted = false;
    let registrationTask: Promise<() => Promise<void>> | null = null;

    const extensions: HostServerExtension[] = [];
    if (instancesDir !== null) {
        const registerFn = options.registerInstance ?? registerActiveInstance;
        let registerWarning: ((event: string, error: unknown) => void) | null = null;
        extensions.push({
            attach: (context) => {
                registerWarning = (event, error) => void context.store.record({level: "warn", event, message: "更新本机实例发现表时出现次要错误", error});
            },
            ready: () => {
                // 同步记下写入 Promise，接入对外 ready 与最终 stopped（放下认领后才注销，避免刚就绪即停残留文件或慢排空期间过早消失）。
                registrationTask = registerFn(
                    instancesDir,
                    {
                        runId,
                        stateRoot: options.config.stateRoot,
                        pid: process.pid,
                        supervisorPid,
                        version: PRODUCT_VERSION,
                        kind: options.claim.kind,
                        runForm,
                        startedAt,
                        url: options.claim.kind === "development" ? null : server.url,
                        rpcUrl: server.rpcUrl,
                    },
                    registerWarning ?? undefined,
                );
            },
        });
    }
    const makeDevTask = options.devTask;
    if (makeDevTask !== undefined) {
        let devTask: DevTask | null = null;
        extensions.push({
            ready: () => {
                devTask = makeDevTask({registry, stateRoot: options.config.stateRoot});
            },
            stopping: () => devTask?.stop() ?? Promise.resolve(),
        });
    }
    // 上传暂存区：宿主能力里建（要诊断存储），停止开始时就先停（取消正在接收的上传，与 HTTP 排空并行），免得半帧上传把排空拖到截止。
    let pluginUploads: PluginUploads | null = null;
    extensions.push({stopping: () => pluginUploads?.stop() ?? Promise.resolve()});
    extensions.push({
        attach: (context) => {
            application = context.application;
            projects = createProjectManager({
                application: context.application,
                serverInstanceId: context.instanceId,
                router: context.router,
                registry,
                stateRoot: options.config.stateRoot,
                cwd: process.cwd(),
                entry: options.projectEntry ?? productProjectEntry(),
                ...options.config.projects,
                clock: options.projectClock,
                env: options.projectEnv,
                output: options.projectOutput,
                record: (record) => void context.store.record(record),
                installed,
            });
            projectsReady.resolve(projects);
            // 认领套接字上的 `restart` 请求（`nbook restart`，server-host.md“重启请求”第 5 条）：等同带 force 的重启请求。处理器同步核对、
            // 同步应答，重启本身不等（`request` 把停止推迟到下一轮事件循环）。认领在装配之前就登记了请求处理器，到这里才接上。
            const restart = serverRestartOf(context.store);
            bindRestartRequest(options.claim, () => {
                if (restart.unavailableReason !== null) return {ok: false, code: "restart-unavailable", reason: restart.unavailableReason};
                restart.request({force: true}).catch((error: unknown) => void context.store.record({level: "error", event: "server.restart.request-failed", message: "认领套接字上的重启请求没有处理成功", error}));
                return {ok: true};
            });
            bindStopRequest(options.claim, async ({force, runId: expectedRunId}) => {
                if (expectedRunId !== undefined && expectedRunId !== runId) {
                    return {ok: false, code: "instance-changed", currentRunId: runId};
                }
                return await requestOrderlyStop(context.store, force === true, "socket");
            });
        },
        stopping: () => {
            projects?.stopAdmission();
            stoppingNotices?.notify();
        },
        problems: () => projects?.shutdownProblems() ?? [],
    });

    /**
     * 立即重启（`serverRestartKey`）：核对能不能重启与有没有在跑的工作，写重启标记，应答之后才请求停止。`server` 在下面赋值，
     * 但 `request` 只会在服务端就绪之后被调用。
     */
    const createServerRestart = (store: DiagnosticsStore): ServerRestart => {
        const unavailableReason = !options.config.restartSupervised ? "not-supervised" as const : prepared.startup.safeMode ? "safe-mode" as const : null;
        let requested = false;
        return {
            available: unavailableReason === null,
            unavailableReason,
            request: async ({force}) => {
                if (unavailableReason !== null) return {ok: false, code: "restart-unavailable"};
                if (requested) return {ok: true};
                if (!force) {
                    const work = mergeRunningWork(runningWorkOf(store).collect(), projects === null ? {items: [], failed: []} : await projects.work());
                    if (work.items.length > 0 || work.failed.length > 0) return {ok: false, code: "work-running", work};
                }
                requested = true;
                const written = await writeRestartMarker(options.config.stateRoot, runId, new Date(), (event, error) => store.record({level: "warn", event: `server.restart.marker.${event}`, message: "写重启标记时的次要错误", error}));
                // 标记写失败照常重启，只是窗口认不出这是说好的重启、退回手动刷新。
                if (!written.ok) store.record({level: "warn", event: "server.restart.marker-failed", message: `重启标记没有写成：${written.detail}`});
                // 下一轮事件循环才停：停止的排空等的是请求结算，应答要先发出去；在处理函数里同步停会让排空等着自己。
                setTimeout(() => server.requestStop(RESTART_STOP_SOURCE), 0);
                return {ok: true};
            },
        };
    };

    let serverRestart: ServerRestart | null = null;
    const serverRestartOf = (store: DiagnosticsStore): ServerRestart => (serverRestart ??= createServerRestart(store));

    /**
     * 认领套接字与本地服务管理共用的有序停止请求：未加 `force` 时先汇总本进程与所有活跃项目子进程在跑的工作；
     * 认领套接字独立于 HTTP/RPC 排空，同步调 `requestStop` 可确保重启排空期间也能立刻记下 `laterStopSource` 取消重拉（退出码由 77 变 0）；
     * RPC 入口推迟到下一轮事件循环再触发排空，让本次 RPC 应答帧先发出去。
     */
    const requestOrderlyStop = async (store: DiagnosticsStore, force: boolean, channel: "socket" | "rpc") => {
        if (!stopAccepted && !force) {
            const work = mergeRunningWork(runningWorkOf(store).collect(), projects === null ? {items: [], failed: []} : await projects.work());
            if (work.items.length > 0 || work.failed.length > 0) return {ok: false as const, code: "work-running" as const, work};
        }
        stopAccepted = true;
        if (channel === "socket") {
            server.requestStop("socket:stop");
        } else {
            setTimeout(() => server.requestStop("rpc:stop"), 0);
        }
        return {ok: true as const, pid: process.pid, runId};
    };

    const createServerInstanceHost = (store: DiagnosticsStore): ServerInstanceHost => ({
        runId,
        pid: process.pid,
        supervisorPid,
        version: PRODUCT_VERSION,
        kind: options.claim.kind,
        runForm,
        get startedAt() {
            return startedAt;
        },
        stateRoot: options.config.stateRoot,
        defaultStateRoot: isDefaultRoot,
        instancesDir,
        portShifted: () => options.config.shiftPorts && listenedPort !== null && listenedPort !== options.config.port,
        url: () => (options.claim.kind === "development" ? null : server.url),
        rpcUrl: () => server.rpcUrl,
        requestStop: async ({force}) => {
            const outcome = await requestOrderlyStop(store, force, "rpc");
            return outcome.ok ? {ok: true} : outcome;
        },
    });

    const server = startHostServer({
        product: {name: NEUROBOOK_PROFILE.productName},
        platform: NEUROBOOK_PLATFORM,
        listen: {host: options.config.host, port: options.config.port, rpcPort: options.config.rpcPort, shiftPorts: options.config.shiftPorts, allowedOrigins: options.config.allowedOrigins},
        logDirectory: options.config.logDirectory,
        claim: options.claim,
        http: {
            id: HTTP_PLUGIN_ID,
            staticRoot: options.config.webRoot,
            hostRoutes: ({store, rpc}) => {
                void marker.then(({problem}) => {
                    if (problem !== null) store.record({level: "warn", event: "server.restart.marker-unreadable", message: problem});
                });
                return [
                    createBrowserBootstrapRoute(builtinManifest, installed, rpc, projectTitle, {runId, restartedFrom}),
                    createPluginFilesRoute(installed, (input) => store.record(input)),
                    createPluginCatalogsRoute(installed, (input) => store.record(input)),
                    createRunningWorkRoute(runningWorkOf(store), () => (projects === null ? Promise.resolve({items: [], failed: []}) : projects.work())),
                ];
            },
        },
        plugins: (context) => {
            listenedPort = context.listen.port;
            prepared.connectDiagnostics((record) => void context.store.record(record));
            const config = {...options.config, port: context.listen.port, rpcPort: context.listen.rpcPort};
            return (options.plugins ?? manifestServerPlugins)({config, manifest: builtinManifest, installed, store: context.store, rpc: context.rpc, hostPlugins: context.hostPlugins});
        },
        capabilities: (context) => [
            {id: "host.state-root", key: stateRootKey, create: () => stateRoot},
            {id: "host.startup-env", key: startupEnvKey, create: () => ({env: effectiveEnv})},
            {id: "host.user-directories", key: userDirectoriesKey, create: () => userDirectories},
            {id: "host.clock", key: clockKey, create: () => options.pluginClock ?? systemClock},
            {id: "host.running-work", key: runningWorkKey, create: () => runningWorkOf(context.store).provision},
            {id: "host.server-stopping", key: serverStoppingKey, create: () => stoppingNoticesOf(context.store).provision},
            {id: "host.server-address", key: serverAddressKey, create: () => ({origin: () => (server.url === null ? null : new URL(server.url).origin)})},
            {id: "host.server-restart", key: serverRestartKey, create: () => serverRestartOf(context.store)},
            {id: "host.server-instance", key: serverInstanceKey, create: () => createServerInstanceHost(context.store)},
            {
                id: "host.plugin-inventory",
                key: pluginInventoryKey,
                create: () => createPluginInventory({
                    root: join(options.config.stateRoot, "plugins"),
                    profile: NEUROBOOK_PROFILE,
                    builtin: builtinManifest.map(({id, version}) => ({id, version})),
                    startup: prepared.startup,
                    record: (record) => void context.store.record(record),
                    // 封禁列表每次用时现读：刷新随时会写新的；读不懂的文件当没有，诊断照记。
                    bans: () => readMarketBans(join(options.config.stateRoot, "plugin-sources"), NEUROBOOK_PROFILE, (event, error) => void context.store.record({level: "warn", event: `plugins.${event}`, message: "读市场的封禁列表出错，按没有封禁处理", error})),
                    // 插件页列表时才调用，那时运行实例已经建好：本实例（服务端）此刻的入口失败、受阻与被拒的贡献。
                    problems: () => (application === null ? [] : pluginProblems(application.plugins.catalog(), "server")),
                }),
            },
            // 插件文件夹的上传暂存区（plugin-install 输出 11）；与插件管理同一个状态根，清扫计时器随宿主停止撤销。
            {
                id: "host.plugin-uploads",
                key: pluginUploadsKey,
                create: () => (pluginUploads ??= createPluginUploads({root: join(options.config.stateRoot, "plugin-uploads"), clock: systemClock, packageExtension: NEUROBOOK_PROFILE.packageExtension, record: (record) => void context.store.record(record)})),
                // 兜底：停止开始时扩展已经停过它；`stop` 幂等。
                release: (uploads: PluginUploads) => uploads.stop(),
            },
            // 内置插件按插件 id 找第三方插件包里的目录（agent.skills 这类声明目录的贡献）；本次启动登记的插件，与文件端点同一份。
            {id: "host.plugin-packages", key: pluginPackagesKey, create: () => createPluginPackages(installed, NEUROBOOK_PROFILE.format)},
            {
                id: "host.projects",
                key: projectsKey,
                create: async () => (await projectsReady.promise).provision(),
            },
        ],
        // 第三方插件不是启动必需：它们失败只影响自己（docs/specs/runtime/plugin-manifest.md 的“失败与恢复”）；启动也不等
        // 它们的 onStartup 入口，插件代码挂住时服务端照常就绪（runtime/application.md）。
        requiredPlugins: (plugins) => plugins.filter((plugin) => !thirdPartyIds.has(plugin.id)).map((plugin) => plugin.id),
        backgroundStartupPlugins: [...thirdPartyIds],
        satisfies: pluginVersionSatisfies,
        router: {
            bindProject: (request, client) => (projects === null ? Promise.resolve({ok: false, reason: "project-unavailable", message: "服务端还没有就绪"}) : projects.bind(request, client)),
            projectAccess: (caller, id, generation) => projects?.access(caller, id, generation) ?? "denied",
        },
        extensions,
        readyInfo: () => {
            startedAt = Date.now();
            return {
                plugins: {safeMode: prepared.startup.safeMode, items: prepared.startup.plugins.map(({id, version, state, notLoaded}) => ({id, version, state, notLoaded}))},
                runId,
                runForm,
                startedAt,
                supervisorPid,
            };
        },
        process: options.process,
        signals: options.signals,
        stopInput: options.stopInput,
        clock: options.clock,
        onListening: options.onListening,
        onRpcListening: options.onRpcListening,
        writeFatal: options.writeFatal,
    });
    // attach 在 startHostServer 返回之前的同一个同步段里调用；走到这里项目管理器一定已经建好。
    const attached = (): ProjectManager => {
        if (projects === null) throw new Error("project manager was not attached");
        return projects;
    };
    const projectManager = attached();

    const ready = server.ready.then(async () => {
        if (registrationTask !== null) await registrationTask;
    });
    const stopped = server.stopped.then(async (outcome) => {
        if (registrationTask !== null) {
            const unregister = await registrationTask;
            await unregister();
        }
        return outcome;
    });

    return {
        application: server.application,
        projects: projectManager,
        ready,
        stopped,
        get url() {
            return server.url;
        },
        rpcUrl: server.rpcUrl,
        get activeRequests() {
            return server.activeRequests;
        },
        requestStop: (source) => server.requestStop(source),
    };
}
