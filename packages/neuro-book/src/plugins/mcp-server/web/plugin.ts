/**
 * `nbook.mcp-server` 的浏览器入口（docs/specs/agent/mcp-server.md）：
 * - `LOCAL_SERVICE_SECTION`（`order: 0`）：设置窗口“外部 Agent”页首屏的本地服务与本机活跃实例总控台；
 * - `MCP_SERVER_SECTION`（`order: 20`）：排在同一页下半段的 Codex / Claude Code MCP 接入配置。
 * 窗口第一次打开“外部 Agent”设置页时按需激活。用渲染函数包页面：插件合同测试在 bun test 里导入插件，bun 不能直接加载 `.vue`。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {ref, shallowRef} from "vue";

import {agentSettings} from "nbook/plugins/agent/shared/contracts";
import {desktopSettings} from "nbook/plugins/desktop/shared/contracts";
import {projectsRemoteContract} from "nbook/plugins/projects/shared/contracts";
import {displayLocale, SETTINGS_PAGES_POINT, settingsKey, settingsPageEvent} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import {clockKey, windowConnectionKey, windowDesktopKey, windowNavigationKey} from "nbook/shared/host";
import {windowProjectKey} from "nbook/shared/projects";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {descriptor} from "../plugin";
import {LOCAL_SERVICE_SECTION, localServiceContract} from "../shared/contracts";
import type {LocalServiceOverview} from "../shared/contracts";
import {mcpServerText} from "../shared/text";

export {LOCAL_SERVICE_SECTION};
export const MCP_SERVER_SECTION = "nbook.mcp-server";

const LOCAL_SERVICE_PAGE: WrittenSettingsPageDeclaration = {
    title: mcpServerText("localService.pageTitle"),
    description: mcpServerText("localService.pageDescription"),
    icon: "i-lucide-server",
    category: "ai",
    place: "external",
    order: 0,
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
    keywords: [mcpServerText("keywords.codex"), mcpServerText("keywords.claudeCode"), mcpServerText("keywords.connect"), mcpServerText("keywords.mcp")],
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
        ],
        activationEvents: [settingsPageEvent(LOCAL_SERVICE_SECTION), settingsPageEvent(MCP_SERVER_SECTION)],
        contributions: [
            {capability: SETTINGS_PAGES_POINT, id: LOCAL_SERVICE_SECTION, declaration: LOCAL_SERVICE_PAGE},
            {capability: SETTINGS_PAGES_POINT, id: MCP_SERVER_SECTION, declaration: PAGE},
        ],
        activate: async (context) => {
            const settings = context.services.require(settingsKey);
            const navigation = context.services.require(windowNavigationKey);
            const clock = context.services.require(clockKey);
            const {project} = context.services.require(windowProjectKey);
            const [desktopResolved, connectionResolved, textPort] = await Promise.all([
                context.services.resolve(windowDesktopKey),
                context.services.resolve(windowConnectionKey),
                windowTextPort(context.services, () => displayLocale(settings)),
            ]);
            const desktop = desktopResolved.status === "resolved" && desktopResolved.instance.available ? desktopResolved.instance : null;
            const connection = connectionResolved.status === "resolved" ? connectionResolved.instance : null;

            const projects = context.remote.use(projectsRemoteContract);
            const serviceRemote = context.remote.use(localServiceContract);

            const overview = shallowRef<LocalServiceOverview | null>(null);
            const loadError = shallowRef<string | null>(null);
            const now = ref(clock.now());
            const serverOwned = ref<boolean | null>(desktop?.serverOwned?.() ?? null);

            let inflight: Promise<void> | null = null;
            const refreshOverview = (): Promise<void> => {
                if (inflight !== null) return inflight;
                const run = (async () => {
                    const result = await serviceRemote.overview({});
                    now.value = clock.now();
                    if (result.ok) {
                        overview.value = result.value;
                        loadError.value = null;
                    } else {
                        loadError.value = result.code;
                    }
                })().finally(() => {
                    inflight = null;
                });
                inflight = run;
                return run;
            };

            if (desktop?.onServerOwned !== undefined) {
                context.onStop(desktop.onServerOwned((owned) => {
                    serverOwned.value = owned;
                    void refreshOverview();
                }));
            }
            if (connection !== null) {
                context.onStop(connection.onChange((state) => {
                    if (state === "online") void refreshOverview();
                }));
            }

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

            void refreshOverview();

            const serviceLabel = (): string | null => {
                const srv = overview.value?.current ?? null;
                if (srv === null) return null;
                const formKey =
                    desktop !== null && serverOwned.value === true
                        ? "localService.forms.desktop"
                        : srv.runForm === "desktop" && !(desktop !== null && serverOwned.value === false)
                          ? "localService.forms.desktop"
                          : srv.runForm === "service"
                            ? "localService.forms.service"
                            : srv.runForm === "development"
                              ? "localService.forms.development"
                              : "localService.forms.cli";
                const formName = textPort.t(mcpServerText(formKey));
                const endpoint = srv.httpPort !== null ? `127.0.0.1:${String(srv.httpPort)}` : new URL(navigation.currentUrl()).host;
                return `${formName} · ${endpoint}`;
            };

            const preferCommand = (): boolean => {
                const terminalOn =
                    settings.declaration(desktopSettings.terminalCommand) !== null &&
                    settings.get(desktopSettings.terminalCommand) === true;
                const externalInDesktop = desktop !== null && serverOwned.value === false;
                return terminalOn || externalInDesktop;
            };

            return {
                contributions: {
                    [SETTINGS_PAGES_POINT]: {
                        [LOCAL_SERVICE_SECTION]: settingsPage(async () => (await import("./components/LocalServicePage.vue")).default, () => ({
                            overview: overview.value,
                            loadError: loadError.value,
                            now: now.value,
                            desktop: {
                                inDesktop: desktop !== null,
                                serverOwned: serverOwned.value,
                                adoptServer: desktop?.adoptServer === undefined ? undefined : (options: {readonly force: boolean}) => desktop.adoptServer!(options),
                            },
                            onRefresh: refreshOverview,
                            onRestartCurrent: async ({force}: {readonly force: boolean}) => {
                                const res = await serviceRemote.restartCurrent({force});
                                return res.ok ? res.value : {ok: false, code: "restart-unavailable", reason: null};
                            },
                            onStopCurrent: async ({force}: {readonly force: boolean}) => {
                                const res = await serviceRemote.stopCurrent({force});
                                return res.ok ? res.value : {ok: false, code: "unavailable"};
                            },
                            onStopInstance: async ({runId, force}: {readonly runId: string; readonly force: boolean}) => {
                                const res = await serviceRemote.stopInstance({runId, force});
                                return res.ok ? res.value : {ok: false, code: "failed", detail: res.code};
                            },
                            onOpenInstanceUrl: (url: string) => {
                                navigation.openExternal(url);
                            },
                        })),
                        [MCP_SERVER_SECTION]: settingsPage(async () => (await import("./components/McpServerPage.vue")).default, () => ({
                            enabled: settings.get(agentSettings.settings.externalCalls),
                            origin: new URL(navigation.currentUrl()).origin,
                            current: project === null ? null : {id: project.id, title: project.title},
                            preferCommand: preferCommand(),
                            portShifted: overview.value?.current.portShifted ?? false,
                            serviceLabel: serviceLabel(),
                            loadProjects: async () => {
                                const result = await projects.shelf({});
                                return result.ok ? result.value.map(({id, name, title}) => ({id, title: title ?? name})) : null;
                            },
                            copy: copyText,
                        })),
                    },
                },
            };
        },
    })],
};
