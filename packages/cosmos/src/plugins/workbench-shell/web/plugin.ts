/**
 * `cosmos.workbench-shell` 浏览器侧插件入口：
 * - 声明并接收可插拔首页信息流贡献点 `cosmos.feed-layouts`；
 * - 注册内置默认布局 `cosmos.feed-layout.mosaic`；
 * - 经内核 RPC 调用 `cosmos.workbench-shell/shell` 获取 Watchdog 值守快照与信息流；
 * - 加载 `@notnotype/nb-ui/themes/nbook` 昼/夜纸墨主题并交出 `cosmosWorkbenchRootKey`。
 */

import {markRaw, ref} from "vue";

import {applyColorway} from "@notnotype/nb-ui/colorway";
import {installTheme, isThemeInstalled} from "@notnotype/nb-ui/theme";
import nbookTheme from "@notnotype/nb-ui/themes/nbook";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {ContributionHandle, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {orThrow} from "@notnotype/nb-runtime/remote";

import {windowConnectionKey} from "cosmos/shared/host";
import type {SafeHtmlAppearance} from "cosmos/shared/safe-html/sandbox";

import {descriptor} from "../plugin";
import {
    cosmosWorkbenchContract,
    cosmosWorkbenchRootKey,
    FEED_LAYOUTS_POINT,
    feedLayoutsPoint,
} from "../shared/contracts";
import type {
    FeedCardItem,
    FeedLayoutRegistration,
    WatchdogStatus,
} from "../shared/contracts";
import CosmosShellHost from "./components/CosmosShellHost.vue";
import type {CosmosShellController} from "./components/CosmosShellHost.vue";
import MosaicFeedLayout from "./components/MosaicFeedLayout.vue";

export const MOSAIC_LAYOUT_ID = "cosmos.feed-layout.mosaic";

export function applyCosmosPaperTheme(appearance: SafeHtmlAppearance): void {
    if (typeof document === "undefined") return;
    if (!isThemeInstalled(nbookTheme.manifest.id)) {
        installTheme(nbookTheme);
    }
    const colorwayId = appearance === "dark" ? "nbook-dark" : "nbook-light";
    const vars = nbookTheme.colorways?.[colorwayId];
    if (vars !== undefined) {
        applyColorway(document.documentElement, vars);
    }
    document.documentElement.setAttribute("data-nb-theme", nbookTheme.manifest.id);
    document.documentElement.setAttribute("data-nb-appearance", appearance);
}

const FALLBACK_WATCHDOG: WatchdogStatus = {
    state: "idle",
    summary: "等待宿主状态同步",
    activeSources: 0,
    lastBeatIso: new Date(0).toISOString(),
    nextCheckSeconds: 60,
    channels: [],
};

export const workbenchShellBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [feedLayoutsPoint],
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: windowConnectionKey}],
        provides: [cosmosWorkbenchRootKey],
        receives: [FEED_LAYOUTS_POINT],
        contributions: [{
            capability: FEED_LAYOUTS_POINT,
            id: MOSAIC_LAYOUT_ID,
            declaration: {
                label: "多态瀑布流",
                description: "Cosmos 原生多态情报瀑布流底座",
                order: 0,
            },
        }],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const connection = context.services.require(windowConnectionKey);
            const shellRemote = context.remote.use(cosmosWorkbenchContract);

            const layoutHandles = new Map<string, ContributionHandle>();
            const layouts = ref<ReadonlyArray<FeedLayoutRegistration>>([]);
            const watchdog = ref<WatchdogStatus>(FALLBACK_WATCHDOG);
            const items = ref<ReadonlyArray<FeedCardItem>>([]);
            const mode = ref<"sample" | "empty">("sample");
            const appearance = ref<SafeHtmlAppearance>("light");
            const connectionState = ref<"online" | "offline">(connection.state());

            applyCosmosPaperTheme(appearance.value);

            const unsubConn = connection.onChange((nextState) => {
                connectionState.value = nextState;
            });
            context.scope.register({
                kind: "connection-listener",
                label: `${descriptor.id} connection`,
                value: unsubConn,
                release: (dispose) => dispose(),
            });

            const refreshLayouts = (): void => {
                const resolved: FeedLayoutRegistration[] = [];
                for (const handle of layoutHandles.values()) {
                    try {
                        resolved.push(handle.implementation() as FeedLayoutRegistration);
                    } catch (error) {
                        diagnostics.record({
                            level: "warn",
                            event: "cosmos.workbench.layout-unavailable",
                            message: `首页布局 ${handle.id} 读取失败`,
                            error,
                            source: {plugin: descriptor.id},
                        });
                    }
                }
                resolved.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
                layouts.value = resolved;
            };

            const loadState = async (nextMode: "sample" | "empty"): Promise<void> => {
                const payload = orThrow(await shellRemote.getState({mode: nextMode}));
                watchdog.value = payload.watchdog;
                items.value = payload.items;
                mode.value = payload.mode;
            };

            await loadState("sample");

            const controller: CosmosShellController = {
                layouts,
                watchdog,
                items,
                mode,
                appearance,
                connectionState,
                toggleAppearance() {
                    appearance.value = appearance.value === "light" ? "dark" : "light";
                    applyCosmosPaperTheme(appearance.value);
                },
                changeMode: loadState,
            };

            const mosaicRegistration: FeedLayoutRegistration = {
                id: MOSAIC_LAYOUT_ID,
                label: "多态瀑布流",
                description: "Cosmos 原生多态情报瀑布流底座",
                order: 0,
                component: markRaw(MosaicFeedLayout),
            };

            return {
                services: [provideService(cosmosWorkbenchRootKey, {
                    component: markRaw(CosmosShellHost),
                    props: {controller},
                })],
                receivers: {
                    [FEED_LAYOUTS_POINT]: {
                        published(handle) {
                            layoutHandles.set(handle.id, handle);
                            refreshLayouts();
                        },
                        revoke(handle) {
                            if (layoutHandles.get(handle.id) === handle) {
                                layoutHandles.delete(handle.id);
                                refreshLayouts();
                            }
                        },
                    },
                },
                contributions: {
                    [FEED_LAYOUTS_POINT]: {
                        [MOSAIC_LAYOUT_ID]: mosaicRegistration,
                    },
                },
            };
        },
    })],
};
