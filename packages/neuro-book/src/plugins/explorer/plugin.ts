import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {SETTINGS_SECTIONS_POINT} from "nbook/plugins/settings/shared/contracts";

import {EXPLORER_SECTION, EXPLORER_SECTION_DECLARATION, followConversationSetting, hideMarkdownExtensionSetting, indentGuidesSetting} from "./shared/settings";

/**
 * 资源管理器：主页面侧栏的文件视图（docs/specs/workbench/files-explorer.md）。只有浏览器入口，是 `nbook.files` 的消费者：
 * 依赖方向是“界面 → 文件客户端”，Files 不知道界面。两个设置项在这里声明。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.explorer",
    version: PRODUCT_VERSION,
    locations: ["browser"],
    contributions: [
        indentGuidesSetting.contribution,
        hideMarkdownExtensionSetting.contribution,
        followConversationSetting.contribution,
        {capability: SETTINGS_SECTIONS_POINT, id: EXPLORER_SECTION, declaration: EXPLORER_SECTION_DECLARATION},
    ],
};
