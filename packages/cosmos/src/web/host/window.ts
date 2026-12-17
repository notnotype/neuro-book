/**
 * Cosmos 浏览器宿主窗口启动状态机：
 * 1. 请求 `GET /api/runtime/bootstrap` 校验协议版本与浏览器插件清单；
 * 2. 建立 `createRemoteNode` + `createRemoteSession` WebSocket RPC 链路（含自动重连）；
 * 3. 通过 `BrowserRuntimeHost` 激活 `runtime.diagnostics` 与 `cosmos.workbench-shell`；
 * 4. 解析 `cosmosWorkbenchRootKey` 后进入 `ready`。
 */

import {BrowserRuntimeHost, createBrowserDiagnosticsPlugin, createRemoteSession, openRpcSocket} from "@notnotype/nb-host/web";
import type {BrowserHost, DiagnosticsConsole, PageLifecycleTarget, RemoteSession, RpcEndpoint} from "@notnotype/nb-host/web";
import {createDiagnosticsStore, mechanismObservers, recordingEmergency} from "@notnotype/nb-runtime/diagnostics";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {PluginDefinition, PluginDescriptor} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import {Value} from "typebox/value";

import {cosmosWorkbenchRootKey} from "cosmos/plugins/workbench-shell/shared/contracts";
import type {WorkbenchRoot} from "cosmos/plugins/workbench-shell/shared/contracts";
import {BROWSER_BOOTSTRAP_PATH, BROWSER_PROTOCOL_VERSION, BrowserBootstrapSchema, declaredProtocolVersion} from "cosmos/shared/browser-bootstrap";
import type {BrowserBootstrap} from "cosmos/shared/browser-bootstrap";
import {definitionAt} from "cosmos/shared/definitions";
import {clockKey, windowConnectionKey, windowNavigationKey} from "cosmos/shared/host";
import type {WindowConnection, WindowConnectionState, WindowNavigation} from "cosmos/shared/host";
import {COSMOS_PLATFORM} from "cosmos/shared/product";

export type CosmosWindowState =
    | {readonly status: "starting"}
    | {readonly status: "ready"; readonly root: WorkbenchRoot; readonly connection: WindowConnectionState}
    | {readonly status: "failed"; readonly reason: string};

export interface CosmosBrowserWindowOptions {
    readonly baseUrl: string;
    readonly clientIdentity: string;
    readonly page: PageLifecycleTarget;
    readonly console: DiagnosticsConsole;
    readonly navigation: WindowNavigation;
    /** 页面内置的插件描述；由 `boot.ts` 传入真实装配表，测试可传空表。窗口本身不导入浏览器插件（它们依赖 .vue）。 */
    readonly builtin: ReadonlyArray<PluginDescriptor>;
    readonly definitions: Readonly<Record<string, PluginDefinition>>;
}

export interface CosmosBrowserWindow {
    readonly state: CosmosWindowState;
    start(): Promise<CosmosWindowState>;
    stop(): Promise<void>;
}

async function fetchBootstrap(baseUrl: string, signal?: AbortSignal): Promise<BrowserBootstrap> {
    const response = await fetch(new URL(BROWSER_BOOTSTRAP_PATH, baseUrl), {
        cache: "no-store",
        headers: {accept: "application/json"},
        signal,
    });
    if (!response.ok) {
        throw new Error(`服务端引导接口返回 HTTP ${String(response.status)}`);
    }
    const raw = (await response.json()) as unknown;
    const protocol = declaredProtocolVersion(raw);
    if (protocol !== null && protocol !== BROWSER_PROTOCOL_VERSION) {
        throw new Error(`引导协议版本不兼容：服务端 ${String(protocol)}，页面 ${String(BROWSER_PROTOCOL_VERSION)}`);
    }
    if (!Value.Check(BrowserBootstrapSchema, raw)) {
        throw new Error("引导响应结构不符合协议");
    }
    return raw;
}

export function createCosmosBrowserWindow(options: CosmosBrowserWindowOptions): CosmosBrowserWindow {
    const {builtin, definitions} = options;
    const adapter = new BrowserRuntimeHost();

    let state: CosmosWindowState = {status: "starting"};
    let host: BrowserHost | null = null;
    let session: RemoteSession | null = null;

    return {
        get state() {
            return state;
        },
        async start() {
            state = {status: "starting"};
            try {
                const bootstrap = await fetchBootstrap(options.baseUrl);
                const instanceId = crypto.randomUUID();
                const store = createDiagnosticsStore({identity: {location: "browser", instanceId}});

                let connStatus: WindowConnectionState = "offline";
                const connListeners = new Set<(next: WindowConnectionState) => void>();
                const connectionCap: WindowConnection = Object.freeze({
                    state: () => connStatus,
                    onChange(listener: (state: WindowConnectionState) => void) {
                        connListeners.add(listener);
                        return () => connListeners.delete(listener);
                    },
                });
                const setConn = (next: WindowConnectionState): void => {
                    if (connStatus === next) return;
                    connStatus = next;
                    for (const listener of [...connListeners]) listener(next);
                };

                const node = createRemoteNode({
                    instance: {id: instanceId, kind: "browser", role: "client", project: null, client: options.clientIdentity},
                    bind: null,
                    clock: systemClock,
                    observer: {
                        diagnosticRecorded: (diag) => store.record({
                            level: "warn",
                            event: `remote.${diag.reason}`,
                            message: "远程服务诊断",
                            data: diag,
                        }),
                    },
                });

                const currentSession = createRemoteSession({
                    openRemote: (endpoint: RpcEndpoint) => openRpcSocket(options.baseUrl, endpoint),
                    refreshEndpoint: async (signal) => {
                        const latest = await fetchBootstrap(options.baseUrl, signal);
                        return latest.rpc;
                    },
                    node,
                    clock: systemClock,
                    onState: (next) => {
                        if (next === "online" || next === "offline") {
                            setConn(next);
                        }
                    },
                    onRetryFailed: (reason) => store.record({
                        level: "info",
                        event: "cosmos.browser.reconnect-failed",
                        message: "RPC 重连暂未成功，稍后重试",
                        data: {reason},
                    }),
                });
                session = currentSession;

                const first = await currentSession.start(bootstrap.rpc);
                if (!first.ok) {
                    currentSession.close();
                    state = {status: "failed", reason: first.reason};
                    return state;
                }
                setConn("online");

                const plugins: PluginDefinition[] = bootstrap.plugins.map((entry) => {
                    const local = builtin.find((item) => item.id === entry.id);
                    if (local === undefined) {
                        throw new Error(`页面未内置服务端要求的浏览器插件 ${entry.id}@${entry.version}`);
                    }
                    if (local.version !== entry.version) {
                        throw new Error(`插件版本不匹配：${entry.id}（页面 ${local.version}，服务端 ${entry.version}）`);
                    }
                    if (entry.id === "runtime.diagnostics") {
                        return createBrowserDiagnosticsPlugin({store, console: options.console});
                    }
                    return definitionAt("browser", local, definitions[entry.id]);
                });

                let resolvedRoot: WorkbenchRoot | null = null;
                host = adapter.start({
                    instanceId,
                    client: options.clientIdentity,
                    platform: COSMOS_PLATFORM,
                    page: options.page,
                    emergency: recordingEmergency(store, (report) => {
                        Reflect.apply(options.console.error, options.console, [JSON.stringify({emergency: report})]);
                    }),
                    manifest: {
                        capabilities: [
                            {id: "window.navigation", key: windowNavigationKey, create: () => options.navigation},
                            {id: "window.connection", key: windowConnectionKey, create: () => connectionCap},
                            {id: "clock", key: clockKey, create: () => systemClock},
                        ],
                        plugins,
                        requiredPlugins: ["runtime.diagnostics", "cosmos.workbench-shell"],
                        gates: [{
                            id: "cosmos-workbench-root",
                            kind: "check",
                            dependencies: [{key: cosmosWorkbenchRootKey}],
                            async check({services}) {
                                const resolved = await services.resolve(cosmosWorkbenchRootKey);
                                if (resolved.status !== "resolved") throw new Error(resolved.reason);
                                resolvedRoot = resolved.instance;
                            },
                        }],
                        observers: mechanismObservers(store),
                        remote: node,
                    },
                });

                void host.application.stopped.then(() => {
                    currentSession.close();
                });

                const startup = await host.application.startup;
                if (startup.status !== "available" || resolvedRoot === null) {
                    const detail = startup.failures.map((item) => `${item.source}: ${item.error?.message ?? item.reason}`).join("; ");
                    throw new Error(detail || `浏览器运行实例状态异常：${startup.status}`);
                }

                state = {status: "ready", root: resolvedRoot, connection: connStatus};
                return state;
            } catch (error) {
                const reason = error instanceof Error ? error.message : String(error);
                // 启动失败要把已建立的连接一并收掉：RPC 会话带自动重连，不关的话错误页显示后它还在后台不停重连。
                await host?.destroy().catch(() => undefined);
                session?.close();
                state = {status: "failed", reason};
                return state;
            }
        },
        async stop() {
            await host?.destroy();
            session?.close();
        },
    };
}
