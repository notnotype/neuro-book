/**
 * 多实例的配置测试场地：服务端（带路由、状态根）、项目 `book` 的实例（经进程内链路登记）与浏览器窗口（可断线重连），
 * 每个实例都装真实的诊断与 `nbook.settings`，配置文件落在 `root` 下的真实目录。帧经 JSON 编解码，与产品里的 Bun IPC、
 * WebSocket 一样。全部实例共用一个手动时钟（首个快照的截止、文件变化的合并）；窗口的连接状态随断线与重连变化，
 * 与浏览器宿主一样。调用方把要测的插件交给各实例；`close()` 逆序停实例、再关路由。只由测试使用。
 */

import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import type {Application, StopResult} from "@notnotype/nb-runtime/application";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import type {DiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import type {PluginDefinition, PluginEntryDefinition} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode, createRemoteRouter} from "@notnotype/nb-runtime/remote";
import type {InstanceDescriptor, RemoteLink, RemoteRouter} from "@notnotype/nb-runtime/remote";
import {createLinkPair} from "@notnotype/nb-runtime/remote/testing";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {quickPickKey} from "nbook/plugins/workbench/shared/contracts";
import type {QuickPick} from "nbook/plugins/workbench/shared/contracts";
import {clockKey, stateRootKey, windowConnectionKey, windowDesktopKey, windowNavigationKey} from "nbook/shared/host";
import type {WindowConnection, WindowConnectionState, WindowDesktop, WindowNavigation} from "nbook/shared/host";
import {currentProjectKey, windowProjectKey} from "nbook/shared/projects";
import {windowTextKey} from "nbook/shared/window-text-key";
import type {WindowText} from "nbook/shared/window-text-key";

import {settingsBackendPlugin} from "../backend/plugin";
import {descriptor} from "../plugin";
import {settingsBrowserCore, settingsBrowserPlugin, settingsWindowEntry} from "../web/plugin";

export interface WorldWindow {
    readonly app: Application;
    /** 关掉当前链路（断线），连接状态转为离线。 */
    disconnect(): void;
    /** 像窗口的重连那样换一条链路再握手；成功后连接状态转为在线。 */
    reconnect(): Promise<unknown>;
}

export interface SettingsWorld {
    readonly clock: ManualClock;
    readonly hub: Application;
    readonly userFile: string;
    readonly projectFile: string;
    diagnostics(instanceId: string): DiagnosticsStore;
    project(generation: number, plugins: ReadonlyArray<PluginDefinition>): Promise<Application>;
    /**
     * `kind: "tui"`：命令行那样的客户端（不绑定作品，没有窗口能力，不装 `nbook.settings` 的浏览器入口），测试页的入口放在 `tui` 位置；缺省是浏览器窗口。
     * `connected: false`：链路建好后、实例激活前就断开（首次订阅失败）。`quickPick`：给窗口一个选择服务，并装上带
     * “切换界面语言”入口的完整 `nbook.settings`（产品里选择服务由工作台提供）。`text`：给窗口一个翻译引擎（产品里是宿主在每个窗口建的），命令失败原因等要经它解析目录文字；不给时窗口没有引擎，
     * `TextRef` 显示键名。`wrapLink`：包住窗口这一端的链路（每次
     * 连接与重连都包），测试据此观察发出的请求或推迟结果的交付。`settingsEntries`：给窗口里的 `nbook.settings` 另加入口
     * （产品里设置窗口是本插件的另一个入口），测试据此以 `nbook.settings` 自己的身份调用。`project`：绑定的作品短名，缺省
     * `book`（id `P`）；别的短名绑到 id 为 `project-<短名>` 的另一部作品。`desktop`：给窗口一份桌面壳的宿主能力（`windowDesktopKey`，
     * 产品里由窗口宿主按桥给出）；不给时窗口里没有这项能力。
     */
    window(id: string, plugins: ReadonlyArray<PluginDefinition>, options?: {readonly bound?: boolean; readonly project?: string; readonly connected?: boolean; readonly quickPick?: QuickPick; readonly text?: WindowText; readonly wrapLink?: (link: RemoteLink) => RemoteLink; readonly kind?: "browser" | "tui"; readonly settingsEntries?: ReadonlyArray<PluginEntryDefinition>; readonly desktop?: WindowDesktop}): Promise<WorldWindow>;
    close(): Promise<ReadonlyArray<StopResult>>;
}

export interface SettingsWorldOptions {
    /** 服务端给出状态根之前等它：服务端的配置入口激活因此挂起，用来验证首个快照的截止。 */
    readonly hubGate?: Promise<void>;
    /** 服务端另加的宿主能力（宿主拥有的服务键，插件不能提供，例如启动环境）。 */
    readonly hubCapabilities?: ReadonlyArray<HostCapability>;
    /**
     * 全部实例共用的手动时钟，缺省新建一只（从 0 起）。按日期做事的插件（例如遥测记安装日、跨日上报）的测试给一只拨到真实日子的；
     * 同一个根重启时把上一次的那只再交进来，时间接着走。
     */
    readonly clock?: ManualClock;
    /** 服务端经 `{project}` 目标调项目实例时的访问控制（`createRemoteRouter` 同名项）。 */
    readonly projectAccess?: NonNullable<Parameters<typeof createRemoteRouter>[1]>["projectAccess"];
}

export type HostCapability = NonNullable<Parameters<typeof createApplication>[1]["capabilities"]>[number];

export async function settingsWorld(root: string, hubPlugins: ReadonlyArray<PluginDefinition>, options: SettingsWorldOptions = {}): Promise<SettingsWorld> {
    const apps: Application[] = [];
    const stores = new Map<string, DiagnosticsStore>();
    const clock = options.clock ?? new ManualClock();
    const diagnosticsFor = (location: string, instanceId: string): PluginDefinition => {
        const silent = {error: () => undefined};
        const store = createDiagnosticsStore({identity: {location, instanceId}});
        stores.set(instanceId, store);
        return createDiagnosticsPlugin({location, store, exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)});
    };
    const started = async (app: Application): Promise<Application> => {
        apps.push(app);
        const startup = await app.startup;
        if (startup.status !== "available" || startup.failures.length > 0) throw new Error(`实例没有正常启动：${JSON.stringify(startup)}`);
        return app;
    };

    const hubNode = createRemoteNode({instance: {id: "hub", kind: "server", role: "hub", project: null, client: null}, clock});
    const hub = createApplication(
        {identity: {location: "server", instanceId: "hub"}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {
            capabilities: [
                {id: "host.state-root", key: stateRootKey, create: async () => {
                    await options.hubGate;
                    return {path: join(root, "state")};
                }},
                {id: "host.clock", key: clockKey, create: () => clock},
                ...(options.hubCapabilities ?? []),
            ],
            plugins: [diagnosticsFor("server", "hub"), definitionAt("server", descriptor, settingsBackendPlugin), ...hubPlugins],
            gates: [],
            remote: hubNode,
        },
    );
    apps.push(hub);
    // 有闸门时不等服务端启动完：测试要在它挂起期间起窗口。
    if (options.hubGate === undefined) {
        const startup = await hub.startup;
        if (startup.status !== "available" || startup.failures.length > 0) {
            for (const app of apps.splice(0)) await app.stop();
            throw new Error(`服务端没有正常启动：${JSON.stringify(startup)}`);
        }
    }

    let generation = 1;
    const router = createRemoteRouter(hubNode, {
        ...(options.projectAccess === undefined ? {} : {projectAccess: options.projectAccess}),
        bindProject: async (request) => {
            // 重连时带的是 id：`P` 或 `project-<短名>`。
            const name = request.project === "P" ? "book" : request.project.startsWith("project-") ? request.project.slice("project-".length) : request.project;
            if (name !== "book") return {ok: true, binding: {id: `project-${name}`, name, generation: 1}, revoked: new AbortController().signal, release: () => undefined};
            if ("generation" in request && request.generation !== generation) return {ok: false, reason: "project-gone", message: "项目代次已结束"};
            return {ok: true, binding: {id: "P", name: "book", generation}, revoked: new AbortController().signal, release: () => undefined};
        },
    });

    return {
        clock,
        hub,
        userFile: join(root, "state", "settings.json"),
        projectFile: join(root, "Book", ".nbook", "settings.json"),
        diagnostics: (instanceId) => {
            const store = stores.get(instanceId);
            if (store === undefined) throw new Error(`没有实例 ${instanceId}`);
            return store;
        },
        project: async (next, plugins) => {
            generation = next;
            const instance: InstanceDescriptor = {id: `project:P#${String(next)}`, kind: "project", role: "project", project: {id: "P", generation: next}, client: null};
            const node = createRemoteNode({instance, clock});
            const current = {id: "P", name: "book", generation: next, root: join(root, "Book")};
            const app = createApplication(
                {identity: {location: "project", instanceId: instance.id}, stopSignal: new AbortController().signal, emergency: () => undefined},
                {
                    capabilities: [
                        {id: "project.current", key: currentProjectKey, create: () => current},
                        {id: "host.clock", key: clockKey, create: () => clock},
                    ],
                    plugins: [diagnosticsFor("project", instance.id), definitionAt("project", descriptor, settingsBackendPlugin), ...plugins],
                    gates: [],
                    remote: node,
                },
            );
            const pair = createLinkPair();
            router.accept(pair.right, {expect: instance});
            const connected = await node.connect(pair.left);
            if (!connected.ok) throw new Error(`项目实例连不上路由：${JSON.stringify(connected)}`);
            return started(app);
        },
        window: async (id, plugins, windowOptions = {}) => {
            const kind = windowOptions.kind ?? "browser";
            const bound = kind === "tui" ? false : (windowOptions.bound ?? true);
            const node = createRemoteNode({instance: {id, kind, role: "client", project: null, client: `client-${id}`}, bind: bound ? {project: windowOptions.project ?? "book"} : null, clock});
            const wrap = windowOptions.wrapLink ?? ((link: RemoteLink) => link);
            let pair = createLinkPair();
            router.accept(pair.right);
            const connected = await node.connect(wrap(pair.left));
            if (!connected.ok) throw new Error(`窗口 ${id} 连不上路由：${JSON.stringify(connected)}`);
            const link = linkState();
            link.set("online");
            if (windowOptions.connected === false) {
                pair.left.close();
                link.set("offline");
            }
            if (kind === "tui") {
                const tuiApp = await started(createApplication(
                    {identity: {location: "tui", instanceId: id, client: `client-${id}`}, stopSignal: new AbortController().signal, emergency: () => undefined},
                    {capabilities: [{id: "clock", key: clockKey, create: () => clock}], plugins: [diagnosticsFor("tui", id), ...plugins], gates: [], remote: node},
                ));
                return {app: tuiApp, disconnect: () => pair.left.close(), reconnect: async () => {
                    pair = createLinkPair();
                    router.accept(pair.right);
                    return node.connect(wrap(pair.left));
                }};
            }
            const project = node.binding === null ? null : {id: node.binding.id, name: node.binding.name, generation: node.binding.generation};
            // 设置窗口的入口要工作台的通知与 Storage，这里的窗口没有它们；要它的测试经 `settingsEntries` 显式加上。
            const settings = windowOptions.quickPick === undefined ? settingsBrowserCore : {...settingsBrowserPlugin, entries: settingsBrowserPlugin.entries.filter((entry) => entry !== settingsWindowEntry)};
            const app = await started(createApplication(
                {identity: {location: "browser", instanceId: id, client: `client-${id}`}, stopSignal: new AbortController().signal, emergency: () => undefined},
                {
                    capabilities: [
                        {id: "window.project", key: windowProjectKey, create: () => ({project})},
                        {id: "window.connection", key: windowConnectionKey, create: () => link.connection},
                        {id: "window.navigation", key: windowNavigationKey, create: () => NO_NAVIGATION},
                        {id: "clock", key: clockKey, create: () => clock},
                        ...(windowOptions.quickPick === undefined ? [] : [{id: "test.quick-pick", key: quickPickKey, create: () => windowOptions.quickPick!}]),
                        ...(windowOptions.text === undefined ? [] : [{id: "test.window-text", key: windowTextKey, create: () => windowOptions.text!}]),
                        // 桌面壳（窗口宿主的 `windowDesktopKey`）：要它的测试给一份；不给时窗口里没有这项能力。
                        ...(windowOptions.desktop === undefined ? [] : [{id: "window.desktop", key: windowDesktopKey, create: () => windowOptions.desktop!}]),
                    ],
                    plugins: [diagnosticsFor("browser", id), definitionAt("browser", descriptor, {...settings, entries: [...settings.entries, ...(windowOptions.settingsEntries ?? [])]}), ...plugins],
                    gates: [],
                    remote: node,
                },
            ));
            return {
                app,
                disconnect: () => {
                    pair.left.close();
                    link.set("offline");
                },
                reconnect: async () => {
                    pair = createLinkPair();
                    router.accept(pair.right);
                    const result = await node.connect(wrap(pair.left));
                    if (result.ok) link.set("online");
                    return result;
                },
            };
        },
        close: async () => {
            const results: StopResult[] = [];
            for (const app of apps.splice(0).reverse()) results.push(await app.stop());
            router.close();
            return results;
        },
    };
}

/**
 * 场地里的窗口没有文档可导航，整页导航什么都不做；工作台的入口依赖这项宿主能力（应用命令），装工作台的测试才起得来。
 */
const NO_NAVIGATION: WindowNavigation = {
    navigateDocument: () => undefined,
    reloadDocument: () => undefined,
    openExternal: () => "blocked",
    currentUrl: () => "http://127.0.0.1/",
    replaceUrl: () => undefined,
};

function linkState(): {readonly connection: WindowConnection; set(state: WindowConnectionState): void} {
    let current: WindowConnectionState = "offline";
    const listeners = new Set<(state: WindowConnectionState) => void>();
    return {
        connection: {
            state: () => current,
            onChange: (listener) => {
                listeners.add(listener);
                return () => {
                    listeners.delete(listener);
                };
            },
        },
        set: (state) => {
            if (state === current) return;
            current = state;
            for (const listener of [...listeners]) listener(state);
        },
    };
}
