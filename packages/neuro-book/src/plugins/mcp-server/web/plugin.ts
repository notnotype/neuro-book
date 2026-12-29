/**
 * `nbook.mcp-server` 的浏览器入口（docs/specs/agent/mcp-server.md）：
 * - `LOCAL_SERVICE_SECTION`（`order: 0`）：设置窗口“外部 Agent”页首屏的本地服务与本机活跃实例总控台；
 * - `MCP_SERVER_SECTION`（`order: 20`）：排在同一页下半段的 Codex / Claude Code MCP 接入配置。
 * 窗口第一次打开“外部 Agent”设置页时按需激活。用渲染函数包页面：插件合同测试在 bun test 里导入插件，bun 不能直接加载 `.vue`。
 */

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {defineComponent, h, onMounted, ref, shallowRef} from "vue";
import type {Component} from "vue";

import {agentSettings, ENABLE_EXTERNAL_CALLS_COMMAND} from "nbook/plugins/agent/shared/contracts";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {desktopSettings} from "nbook/plugins/desktop/shared/contracts";
import {projectsRemoteContract} from "nbook/plugins/projects/shared/contracts";
import {displayLocale, SETTINGS_PAGES_POINT, settingsKey, settingsPageEvent} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import type {InstallFacts} from "nbook/shared/desktop-bridge";
import {clockKey, windowConnectionKey, windowDesktopKey, windowNavigationKey} from "nbook/shared/host";
import {windowProjectKey} from "nbook/shared/projects";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {descriptor} from "../plugin";
import {LOCAL_SERVICE_SECTION, localServiceStateKey} from "../shared/contracts";
import type {LocalServiceBrowserSnapshot} from "../shared/contracts";
import {mcpServerText} from "../shared/text";
import {createLocalServiceBrowserState} from "./browser-state";

export {LOCAL_SERVICE_SECTION};
export const MCP_SERVER_SECTION = "nbook.mcp-server";

const LOCAL_SERVICE_PAGE: WrittenSettingsPageDeclaration = {
    title: mcpServerText("localService.pageTitle"),
    description: mcpServerText("localService.pageDescription"),
    icon: "i-lucide-server",
    category: "ai",
    place: "external",
    order: 2,
    layout: "column",
    layers: ["user"],
    ownHeadings: true,
    keywords: [mcpServerText("keywords.service")],
};

const PAGE: WrittenSettingsPageDeclaration = {
    title: mcpServerText("settingsPages.nbook.mcp-server.title"),
    description: mcpServerText("settingsPages.nbook.mcp-server.description"),
    icon: "i-lucide-plug",
    category: "ai",
    place: "external",
    order: 20,
    layout: "column",
    layers: ["user"],
    ownHeadings: true,
    keywords: [mcpServerText("keywords.codex"), mcpServerText("keywords.antigravity"), mcpServerText("keywords.claudeCode"), mcpServerText("keywords.connect"), mcpServerText("keywords.mcp")],
};

/** 这个文件也在后端的类型检查范围里，没有 DOM 类型：剪贴板从 `globalThis` 取。 */
async function copyText(text: string): Promise<boolean> {
    const {navigator} = globalThis as {readonly navigator?: {readonly clipboard?: {writeText(text: string): Promise<void>}}};
    if (navigator?.clipboard === undefined) return false;
    return navigator.clipboard.writeText(text).then(() => true, () => false);
}

const UPTIME_TICK_MS = 30_000;

export const mcpServerBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        dependencies: [
            {key: settingsKey},
            {key: windowProjectKey},
            {key: windowNavigationKey},
            {key: clockKey},
            {key: windowDesktopKey, required: false},
            {key: windowConnectionKey, required: false},
            {key: windowTextKey, required: false},
            {key: commandServiceKey, required: false},
        ],
        activationEvents: [settingsPageEvent(LOCAL_SERVICE_SECTION), settingsPageEvent(MCP_SERVER_SECTION)],
        provides: [localServiceStateKey],
        contributions: [
            {capability: SETTINGS_PAGES_POINT, id: LOCAL_SERVICE_SECTION, declaration: LOCAL_SERVICE_PAGE},
            {capability: SETTINGS_PAGES_POINT, id: MCP_SERVER_SECTION, declaration: PAGE},
        ],
        activate: async (context) => {
            const settings = context.services.require(settingsKey);
            const navigation = context.services.require(windowNavigationKey);
            const clock = context.services.require(clockKey);
            const {project} = context.services.require(windowProjectKey);
            const [desktopResolved, connectionResolved, commandsResolved, textPort] = await Promise.all([
                context.services.resolve(windowDesktopKey),
                context.services.resolve(windowConnectionKey),
                context.services.resolve(commandServiceKey),
                windowTextPort(context.services, () => displayLocale(settings)),
            ]);
            const desktop = desktopResolved.status === "resolved" && desktopResolved.instance.available ? desktopResolved.instance : null;
            const connection = connectionResolved.status === "resolved" ? connectionResolved.instance : null;
            const commands = commandsResolved.status === "resolved" ? commandsResolved.instance : null;

            const projects = context.remote.use(projectsRemoteContract);
            const now = ref(clock.now());
            const installFacts = shallowRef<InstallFacts | null>(desktop?.facts() ?? null);
            if (desktop !== null) {
                context.onStop(desktop.onFacts((facts) => {
                    installFacts.value = facts;
                }));
            }

            const serviceState = createLocalServiceBrowserState({
                remote: context.remote,
                desktop,
                connection,
                signal: context.signal,
                onUpdated: () => {
                    now.value = clock.now();
                },
            });
            const snap = shallowRef<LocalServiceBrowserSnapshot>(serviceState.snapshot());
            context.onStop(serviceState.subscribe(() => {
                snap.value = serviceState.snapshot();
            }));

            let cancelTick: (() => void) | null = null;
            const scheduleTick = (): void => {
                cancelTick = clock.schedule(() => {
                    if (context.signal.aborted) return;
                    now.value = clock.now();
                    scheduleTick();
                }, UPTIME_TICK_MS);
            };
            scheduleTick();
            context.onStop(() => cancelTick?.());

            const serviceLabel = (): string | null => {
                const srv = snap.value.overview?.current ?? null;
                if (srv === null) return null;
                const mode = snap.value.ownership?.mode ?? null;
                const formKey =
                    desktop !== null && mode === "owned"
                        ? "localService.forms.desktop"
                        : srv.runForm === "desktop" && !(desktop !== null && mode === "external")
                          ? "localService.forms.desktop"
                          : srv.runForm === "service"
                            ? "localService.forms.service"
                            : srv.runForm === "development"
                              ? "localService.forms.development"
                              : "localService.forms.cli";
                const formName = textPort.t(mcpServerText(formKey));
                let endpoint: string | null = null;
                if (srv.url !== null) {
                    try {
                        endpoint = new URL(srv.url).host;
                    } catch {
                        endpoint = null;
                    }
                }
                if (endpoint === null || endpoint === "") {
                    endpoint = srv.httpPort !== null ? `127.0.0.1:${String(srv.httpPort)}` : new URL(navigation.currentUrl()).host;
                }
                return `${formName} · ${endpoint}`;
            };

            const preferCommand = (): boolean => {
                if (desktop === null) return false;
                const srv = snap.value.overview?.current ?? null;
                if (srv === null || !srv.defaultStateRoot) return false;
                const terminalAvailable =
                    installFacts.value?.terminalCommand === true &&
                    installFacts.value.defaultStateRoot &&
                    settings.declaration(desktopSettings.terminalCommand) !== null &&
                    settings.get(desktopSettings.terminalCommand) === true;
                const externalAttached = snap.value.ownership?.mode === "external";
                return terminalAvailable || externalAttached;
            };

            const pageRefreshingOnEnter = <T extends Component>(
                load: () => Promise<{readonly default: T}>,
                props: () => Readonly<Record<string, unknown>>,
            ) =>
                settingsPage(async () => {
                    const inner = (await load()).default;
                    return defineComponent({
                        name: "RefreshingLocalServiceSection",
                        inheritAttrs: false,
                        setup(_, {attrs}) {
                            onMounted(() => {
                                void serviceState.refresh();
                            });
                            return () => h(inner as Component, attrs);
                        },
                    });
                }, props);

            return {
                services: [provideService(localServiceStateKey, serviceState)],
                contributions: {
                    [SETTINGS_PAGES_POINT]: {
                        [LOCAL_SERVICE_SECTION]: pageRefreshingOnEnter(() => import("./components/LocalServicePage.vue"), () => ({
                            overview: snap.value.overview,
                            loadError: snap.value.loadError,
                            now: now.value,
                            desktop: {
                                inDesktop: desktop !== null,
                                serverOwned: snap.value.ownership?.owned ?? null,
                                ownershipMode: snap.value.ownership?.mode ?? null,
                                targetRunId: snap.value.ownership?.targetRunId ?? null,
                                adoptServer: desktop?.adoptServer === undefined
                                    ? undefined
                                    : (options: {readonly force: boolean; readonly expectedRunId?: string}) => serviceState.adoptServer(options),
                            },
                            onRefresh: () => serviceState.refresh(),
                            onRestartCurrent: (options: {readonly force: boolean}) => serviceState.restartCurrent(options),
                            onStopCurrent: (options: {readonly force: boolean}) => serviceState.stopCurrent(options),
                            onStopInstance: (options: {readonly runId: string; readonly force: boolean}) => serviceState.stopInstance(options),
                            onOpenInstanceUrl: (url: string) => {
                                navigation.openExternal(url);
                            },
                        })),
                        [MCP_SERVER_SECTION]: pageRefreshingOnEnter(() => import("./components/McpServerPage.vue"), () => ({
                            enabled: settings.get(agentSettings.settings.externalCalls),
                            origin: new URL(navigation.currentUrl()).origin,
                            current: project === null ? null : {id: project.id, title: project.title},
                            preferCommand: preferCommand(),
                            defaultStateRoot: snap.value.overview?.current.defaultStateRoot ?? false,
                            loadCommandTarget: async () => {
                                const target = await serviceState.loadCommandTarget();
                                if (target === null) return null;
                                return target.defaultStateRoot ? "" : target.stateRoot;
                            },
                            portShifted: snap.value.overview?.current.portShifted ?? false,
                            serviceLabel: serviceLabel(),
                            loadProjects: async () => {
                                const result = await projects.shelf({});
                                return result.ok ? result.value.map(({id, name, title}) => ({id, title: title ?? name})) : null;
                            },
                            copy: copyText,
                            ...(commands === null ? {} : {
                                onEnable: async () => {
                                    await commands.execute(ENABLE_EXTERNAL_CALLS_COMMAND, {}, {source: "user"});
                                },
                            }),
                        })),
                    },
                },
            };
        },
    })],
};
