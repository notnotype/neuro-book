/**
 * `cosmos.workbench-shell` 浏览器侧插件入口：
 * - 声明并接收首页布局贡献点 `cosmos.feed-layouts`，自己注册默认的期刊版面；
 * - 建工作台状态（数据来源、记忆仓库、后端服务、通知）并交出根界面 `cosmosWorkbenchRootKey`；
 * - 装 nbook 主题并套上 Cosmos 的纸墨与暗房配色。
 *
 * 本文件也在后端的类型检查与 Bun 的窗口测试里加载，页面对象一律先判断存在再用。
 */

import {markRaw, shallowRef} from "vue";

import {applyColorway} from "@notnotype/nb-ui/colorway";
import {createNotificationQueue} from "@notnotype/nb-ui/notifications";
import {installTheme, isThemeInstalled} from "@notnotype/nb-ui/theme";
import nbookTheme from "@notnotype/nb-ui/themes/nbook";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {ContributionHandle, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {orThrow} from "@notnotype/nb-runtime/remote";

import {cosmosAgentContract} from "cosmos/plugins/agent/shared/contracts";
import {clockKey, windowConnectionKey} from "cosmos/shared/host";
import {COSMOS_PALETTE, COSMOS_SHAPE} from "cosmos/shared/palette";
import type {CosmosAppearance} from "cosmos/shared/palette";

import {descriptor} from "../plugin";
import {cosmosWorkbenchContract, cosmosWorkbenchRootKey, FEED_LAYOUTS_POINT, feedLayoutsPoint} from "../shared/contracts";
import type {FeedLayoutRegistration} from "../shared/contracts";
import type {SampleMode} from "../shared/dto";
import {createApiRequest} from "./api/http";
import {createCosmosServices} from "./api/services";
import CosmosShellHost from "./components/CosmosShellHost.vue";
import MagazineFeedLayout from "./components/feed/MagazineFeedLayout.vue";
import type {MemoryPort} from "./data/memory";
import {createDataSource} from "./data/source";
import {createWorkbench} from "./state/workbench";
import type {CosmosLocale} from "./text";

export const MAGAZINE_LAYOUT_ID = "cosmos.feed-layout.magazine";
const MAGAZINE_LABEL = "期刊版面";
const MAGAZINE_DESCRIPTION = "头版焦点双拼加非对称双栏期刊流";

function applyAppearance(appearance: CosmosAppearance): void {
    if (typeof document === "undefined") return;
    if (!isThemeInstalled(nbookTheme.manifest.id)) {
        installTheme(nbookTheme);
    }
    const colorway = nbookTheme.colorways?.[appearance === "dark" ? "nbook-dark" : "nbook-light"];
    applyColorway(document.documentElement, {...colorway, ...COSMOS_PALETTE[appearance], ...COSMOS_SHAPE});
    document.documentElement.setAttribute("data-nb-theme", nbookTheme.manifest.id);
    document.documentElement.setAttribute("data-nb-appearance", appearance);
}

/** 页面地址里的开关：`?lang=en-US` 换语言；`?sample=empty|degraded` 看示例数据的空态与通道异常。 */
function pageParams(): {locale: CosmosLocale; sample: SampleMode | undefined} {
    const params = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
    const sample = params.get("sample");
    return {
        locale: params.get("lang") === "en-US" ? "en-US" : "zh-CN",
        sample: sample === "empty" || sample === "degraded" ? sample : undefined,
    };
}

export const workbenchShellBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [feedLayoutsPoint],
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: windowConnectionKey}, {key: clockKey}],
        provides: [cosmosWorkbenchRootKey],
        receives: [FEED_LAYOUTS_POINT],
        contributions: [{
            capability: FEED_LAYOUTS_POINT,
            id: MAGAZINE_LAYOUT_ID,
            declaration: {label: MAGAZINE_LABEL, description: MAGAZINE_DESCRIPTION, order: 0},
        }],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const connection = context.services.require(windowConnectionKey);
            const clock = context.services.require(clockKey);
            const shellRemote = context.remote.use(cosmosWorkbenchContract);
            const agentRemote = context.remote.use(cosmosAgentContract);
            const {locale, sample} = pageParams();

            const memory: MemoryPort = {
                async read(path) {
                    const result = await agentRemote.readMemory({path});
                    if (!result.ok && result.code === "not-found") return null;
                    const file = orThrow(result);
                    return {content: file.content, hash: file.hash};
                },
                async write(path, content, expectedHash) {
                    const result = await agentRemote.writeMemory({path, content, ...(expectedHash === undefined ? {} : {expectedHash})});
                    if (!result.ok && result.code === "conflict") return {status: "conflict"};
                    return {status: "ok", hash: orThrow(result).hash};
                },
            };

            const layoutHandles = new Map<string, ContributionHandle>();
            // 第三方贡献的布局带组件对象，不能让 Vue 深层包成代理。
            const layouts = shallowRef<ReadonlyArray<FeedLayoutRegistration>>([]);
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
                layouts.value = resolved.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
            };

            const request = createApiRequest((input, init) => fetch(input, init));
            const workbench = createWorkbench({
                loadSource: () => createDataSource({
                    request,
                    loadSample: async () => orThrow(await shellRemote.getSample(sample === undefined ? {} : {mode: sample})),
                    memory,
                    now: () => clock.now(),
                    ...(typeof EventSource === "undefined" ? {} : {eventStream: (url: string) => new EventSource(url)}),
                }),
                services: createCosmosServices(request),
                memory,
                clock,
                notifications: createNotificationQueue(),
                applyAppearance,
                copyText: (value) => navigator.clipboard.writeText(value),
                connection,
            });
            context.scope.register({
                kind: "workbench",
                label: `${descriptor.id} workbench`,
                value: workbench,
                release: (current) => current.dispose(),
            });

            applyAppearance(workbench.appearance.value);

            return {
                services: [provideService(cosmosWorkbenchRootKey, {
                    component: markRaw(CosmosShellHost),
                    props: {workbench, layouts, locale},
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
                        [MAGAZINE_LAYOUT_ID]: {
                            id: MAGAZINE_LAYOUT_ID,
                            label: MAGAZINE_LABEL,
                            description: MAGAZINE_DESCRIPTION,
                            order: 0,
                            component: markRaw(MagazineFeedLayout),
                        } satisfies FeedLayoutRegistration,
                    },
                },
            };
        },
    })],
};
