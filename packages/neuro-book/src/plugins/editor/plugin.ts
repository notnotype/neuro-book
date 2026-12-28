import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {SETTINGS_SECTIONS_POINT} from "nbook/plugins/settings/shared/contracts";

import {autoSaveDelaySetting, autoSaveSetting, breadcrumbsSetting, markdownLineWidthSetting, showPropertiesSetting, markdownToolbarPlacementSetting, markdownToolbarSetting, CODE_DETAILS_SECTION, CODE_DETAILS_SECTION_DECLARATION, codeSettingContributions, markdownSettingContributions, enablePreviewSetting, imageFolderSetting, imageLocationSetting, wrapTabsSetting} from "./shared/settings";

/**
 * 编辑器区（docs/specs/workbench/editor.md）：编辑组与标签、文档模型与两种编辑器。只有浏览器入口，是 `nbook.files` 的
 * 消费者，贡献给工作台的编辑器槽；资源管理器经它的文档协调服务结算未保存的修改。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.editor",
    version: PRODUCT_VERSION,
    locations: ["browser"],
    contributions: [
        enablePreviewSetting.contribution,
        wrapTabsSetting.contribution,
        breadcrumbsSetting.contribution,
        markdownToolbarSetting.contribution,
        markdownToolbarPlacementSetting.contribution,
        markdownLineWidthSetting.contribution,
        showPropertiesSetting.contribution,
        autoSaveSetting.contribution,
        autoSaveDelaySetting.contribution,
        imageLocationSetting.contribution,
        imageFolderSetting.contribution,
        ...codeSettingContributions,
        ...markdownSettingContributions,
        {capability: SETTINGS_SECTIONS_POINT, id: CODE_DETAILS_SECTION, declaration: CODE_DETAILS_SECTION_DECLARATION},
    ],
};
