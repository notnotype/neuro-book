/**
 * 资源管理器的设置项与它们所在的设置分区（docs/specs/workbench/files-explorer.md 的“行的样子”）。声明是纯数据：插件
 * 描述里登记设置项，浏览器入口贡献分区。必填的标题省略，登记时补成约定键；可选的说明写文字引用（`shared/text.ts`）。
 */

import {Type} from "typebox";

import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import {defineSetting} from "nbook/shared/settings";

import {explorerText} from "./text";

export const EXPLORER_SECTION = "nbook.explorer";

/** “作品”页里的“目录”，由 `web/components/ExplorerSettingsPage.vue` 画。 */
export const EXPLORER_SECTION_DECLARATION: WrittenSettingsPageDeclaration = {
    description: explorerText("settingsPages.nbook.explorer.description"),
    icon: "i-lucide-files",
    category: "app",
    place: "works",
    order: 30,
    settingRows: true,
    // 画面上的名字换过一轮，照旧名字也找得到。
    keywords: (["explorer", "guides", "extension", "follow"] as const).map((key) => explorerText(`settingsPages.nbook.explorer.keywords.${key}`)),
};

/** 缩进参考线：不画、鼠标在树上或树有焦点时画、一直画。 */
export const indentGuidesSetting = defineSetting({
    plugin: "nbook.explorer",
    name: "indentGuides",
    schema: Type.Union([Type.Literal("none"), Type.Literal("hover"), Type.Literal("always")]),
    default: "hover",
    section: EXPLORER_SECTION,
    order: 10,
    choices: [
        {value: "none"},
        {value: "hover"},
        {value: "always"},
    ],
});

/** 隐藏 `.md`：只改显示，改名框与悬停提示仍是完整名字。 */
export const hideMarkdownExtensionSetting = defineSetting({
    plugin: "nbook.explorer",
    name: "hideMarkdownExtension",
    schema: Type.Boolean(),
    default: false,
    section: EXPLORER_SECTION,
    order: 20,
});

/**
 * 跟随当前对话：当前对话换了会话时展开会话根、它的目录与重点子目录（`home/`），并把它滚进视野；不收起别的目录，拖动、改名、
 * 内联输入中不跳（docs/specs/workbench/files-explorer.md 的当前会话）。
 */
export const followConversationSetting = defineSetting({
    plugin: "nbook.explorer",
    name: "followConversation",
    schema: Type.Boolean(),
    default: true,
    section: EXPLORER_SECTION,
    order: 30,
});
