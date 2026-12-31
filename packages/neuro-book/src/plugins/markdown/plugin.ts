import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {SETTINGS_SECTIONS_POINT} from "nbook/plugins/settings/shared/contracts";

import {ANNOTATIONS_SECTION} from "./shared/annotations";
import {BUILTIN_DIALECTS, MARKDOWN_DIALECTS_POINT} from "./shared/dialects";
import {annotationSettings, ANNOTATIONS_SECTION_DECLARATION, dialogueKind, lookSettings} from "./shared/settings";

/**
 * Markdown（docs/specs/workspace/markdown-dialect.md、markdown-syntaxes.md）：作品 Markdown 的语言与编解码器、字数，以及
 * 用它们的组件。编辑器与以后的 Agent 界面经它的服务使用。内置方言的声明是顶层贡献：浏览器与项目两个位置都登记，字数按它们算。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.markdown",
    version: PRODUCT_VERSION,
    locations: ["browser", "project"],
    contributions: [
        ...Object.entries(BUILTIN_DIALECTS).map(([id, declaration]) => ({capability: MARKDOWN_DIALECTS_POINT, id, declaration})),
        // 正文标记（docs/specs/workbench/prose-marks.md）：分区、编辑器自己的几项与对话着色的开关。
        {capability: SETTINGS_SECTIONS_POINT, id: ANNOTATIONS_SECTION, declaration: ANNOTATIONS_SECTION_DECLARATION},
        ...annotationSettings.contributions,
        ...lookSettings.contributions,
        dialogueKind.settingContribution,
    ],
};
