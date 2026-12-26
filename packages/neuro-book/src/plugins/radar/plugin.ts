import type {PluginDescriptor} from "nbook/manifest";
import {SETTINGS_SECTIONS_POINT} from "nbook/plugins/settings/shared/contracts";
import {WORKBENCH_VIEW_CONTAINERS_POINT} from "nbook/plugins/workbench/shared/contracts";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {
    RADAR_PLUGIN_ID,
    RADAR_SETTINGS_SECTION,
    RADAR_SETTINGS_SECTION_DECLARATION,
    RADAR_VIEW_CONTAINER,
    radarSettings,
} from "./shared/contracts";
import {radarText} from "./shared/text";

/**
 * AI 扫榜情报底座 `nbook.radar`（docs/specs/radar/data-layer.md、content-comments-and-corpus.md、analytics-and-tools.md、dashboard-ui.md）：
 *
 * - 只声明 `server` 与 `browser` 两个运行位置，严禁声明 `project` 入口；
 * - 全部时序快照、字体缓存、独立 Chrome Profile 与 StyleLab 导出包均落于应用状态根 `<StateRoot>/radar/`，绝不触碰单部作品 `.nbook/`；
 * - 服务端提供开放式数据源贡献点 `radar.sources`、`nbook.radar.*` Agent/MCP 工具集、新建作品便签初始化段与远程合同 `nbook.radar/radar`；
 * - 浏览器端提供融合采风看板视图、侧栏导航容器、远程客户端服务与设置窗口“扫榜数据源”配置组。
 */
export const descriptor: PluginDescriptor = {
    id: RADAR_PLUGIN_ID,
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
    contributions: [
        {
            capability: WORKBENCH_VIEW_CONTAINERS_POINT,
            id: RADAR_VIEW_CONTAINER,
            declaration: {
                title: radarText("viewContainers.radar.title"),
                icon: "i-lucide-radar",
                location: "sidebar",
                order: 70,
            },
        },
        {capability: SETTINGS_SECTIONS_POINT, id: RADAR_SETTINGS_SECTION, declaration: RADAR_SETTINGS_SECTION_DECLARATION},
        ...radarSettings.contributions,
    ],
};
