import type {PluginDescriptor} from "nbook/manifest";
import {SETTINGS_SECTIONS_POINT} from "nbook/plugins/settings/shared/contracts";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {
    RADAR_PLUGIN_ID,
    RADAR_SETTINGS_SECTION,
    RADAR_SETTINGS_SECTION_DECLARATION,
    radarSettings,
} from "./shared/contracts";

/**
 * AI 扫榜情报底座 `nbook.radar`（docs/specs/radar/data-layer.md、content-comments-and-corpus.md、analytics-and-tools.md）：
 *
 * - 只声明 `server` 与 `browser` 两个运行位置，严禁声明 `project` 入口；
 * - 全部时序快照、字体缓存、独立 Chrome Profile 与 StyleLab 导出包均落于应用状态根 `<StateRoot>/radar/`，绝不触碰单部作品 `.nbook/`；
 * - 服务端提供开放式数据源贡献点 `radar.sources`、`nbook.radar.*` Agent/MCP 工具集与远程合同 `nbook.radar/radar`；
 * - 浏览器端提供远程客户端服务与设置窗口“扫榜情报”配置组。
 */
export const descriptor: PluginDescriptor = {
    id: RADAR_PLUGIN_ID,
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
    contributions: [
        {capability: SETTINGS_SECTIONS_POINT, id: RADAR_SETTINGS_SECTION, declaration: RADAR_SETTINGS_SECTION_DECLARATION},
        ...radarSettings.contributions,
    ],
};
