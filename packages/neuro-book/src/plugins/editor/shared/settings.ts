/**
 * 编辑器区的设置项与它们所在的设置分区（docs/specs/workbench/editor.md 输出 52）。声明是纯数据：设置项与 list 分区写在插件描述的
 * 顶层，两个 page 分区由浏览器入口贡献。必填的标题省略，登记时补成约定键；可选的说明写文字引用（`shared/text.ts`）。
 */

import {Type} from "typebox";

import type {WrittenSettingsPageDeclaration, WrittenSettingsSectionDeclaration} from "nbook/plugins/settings/shared/sections";
import {defineSetting, defineSettings} from "nbook/shared/settings";

import {IMAGE_FOLDER_DEFAULT} from "./image-location";
import {editorText} from "./text";

export const EDITOR_SECTION = "nbook.editor";

/** “写作与编辑”页：标签与工具栏、自动保存、代码编辑器、插图，由 `web/components/settings/WritingPage.vue` 画。 */
export const EDITOR_SECTION_DECLARATION: WrittenSettingsPageDeclaration = {
    description: editorText("settingsPages.nbook.editor.description"),
    icon: "i-lucide-square-pen",
    category: "app",
    place: "writing",
    order: 10,
    ownHeadings: true,
    settingRows: true,
    // 画面上的名字换过一轮，照旧名字也找得到。
    keywords: (["preview", "wrap", "breadcrumbs", "toolbar", "focus", "attachments"] as const).map((key) => editorText(`settingsPages.nbook.editor.keywords.${key}`)),
};

/** 正文的字体、字号、行距与首行缩进：和主题一起放在“外观”页，由 `web/components/settings/TypographyPage.vue` 画。 */
export const TYPOGRAPHY_SECTION = "nbook.editor.typography";
export const TYPOGRAPHY_SECTION_DECLARATION: WrittenSettingsPageDeclaration = {
    description: editorText("settingsPages.typography.description"),
    icon: "i-lucide-type",
    category: "app",
    place: "appearance",
    order: 15,
    layers: ["user"],
    settingRows: true,
};

/** 代码编辑器里不常动的几项，放在“高级”页。 */
export const CODE_DETAILS_SECTION = "nbook.editor.code";
export const CODE_DETAILS_SECTION_DECLARATION: WrittenSettingsSectionDeclaration = {
    description: editorText("settingsSections.code.description"),
    icon: "i-lucide-code-xml",
    category: "app",
    place: "advanced",
    order: 20,
    keywords: [editorText("settingsSections.code.keywords")],
};

/** 预览标签页：关掉时单击打开也是常驻标签，已有的 preview 标签立即转正。 */
export const enablePreviewSetting = defineSetting({
    plugin: "nbook.editor",
    name: "enablePreview",
    schema: Type.Boolean(),
    default: true,
    section: EDITOR_SECTION,
    order: 10,
});

/** 多行标签：放不下时换行，固定标签单独一行；关掉时固定一行，放不下就横向滚动。 */
export const wrapTabsSetting = defineSetting({
    plugin: "nbook.editor",
    name: "wrapTabs",
    schema: Type.Boolean(),
    default: false,
    section: EDITOR_SECTION,
    order: 20,
});

/** 面包屑：标签栏下面的路径与 Markdown 的标题。 */
export const breadcrumbsSetting = defineSetting({
    plugin: "nbook.editor",
    name: "breadcrumbs",
    schema: Type.Boolean(),
    default: true,
    section: EDITOR_SECTION,
    order: 30,
});

/** Markdown 编辑器的固定工具栏（docs/specs/workbench/markdown-editing.md 输出 4）：默认收起，经 Tab 栏右端 Aa 快捷按钮或命令按需展开。 */
export const markdownToolbarSetting = defineSetting({
    plugin: "nbook.editor",
    name: "markdownToolbar",
    schema: Type.Boolean(),
    default: false,
    section: EDITOR_SECTION,
    order: 40,
});

/** 固定工具栏的位置（docs/specs/workbench/markdown-editing.md 输出 2）：默认单行融合在面包屑同层。 */
export const markdownToolbarPlacementSetting = defineSetting({
    plugin: "nbook.editor",
    name: "markdownToolbarPlacement",
    schema: Type.Union([Type.Literal("full"), Type.Literal("merged"), Type.Literal("bottom")]),
    default: "merged",
    section: EDITOR_SECTION,
    order: 45,
    choices: [
        {value: "full"},
        {value: "merged"},
        {value: "bottom"},
    ],
});

/** Markdown 正文行宽的档位（docs/specs/workbench/editor.md 输出 52）。`standard` 是主题与写作景原来的版心，`full` 铺满编辑区。 */
export const markdownLineWidthSetting = defineSetting({
    plugin: "nbook.editor",
    name: "markdown.lineWidth",
    schema: Type.Union([Type.Literal("compact"), Type.Literal("standard"), Type.Literal("wide"), Type.Literal("full")]),
    default: "standard",
    section: EDITOR_SECTION,
    order: 50,
    choices: [
        {value: "compact"},
        {value: "standard"},
        {value: "wide"},
        {value: "full"},
    ],
});

/** 正文上方的 frontmatter 属性面板画不画。关掉只是不画，文件里的 frontmatter 原样保存。 */
export const showPropertiesSetting = defineSetting({
    plugin: "nbook.editor",
    name: "markdown.showProperties",
    schema: Type.Boolean(),
    default: true,
    section: EDITOR_SECTION,
    order: 60,
});

/** 自动保存的模式（docs/specs/workbench/editor.md 输出 63）；取值与 VS Code 的 `files.autoSave` 相同。 */
export const autoSaveSetting = defineSetting({
    plugin: "nbook.editor",
    name: "autoSave",
    schema: Type.Union([Type.Literal("off"), Type.Literal("afterDelay"), Type.Literal("onFocusChange"), Type.Literal("onWindowChange")]),
    default: "onFocusChange",
    description: editorText("settings.autoSave.description"),
    section: EDITOR_SECTION,
    order: 110,
    choices: [
        {value: "off"},
        {value: "afterDelay"},
        {value: "onFocusChange"},
        {value: "onWindowChange"},
    ],
});

/** “停手后”的延迟。下限 100 毫秒：再短就是每次交出输入都写盘。 */
export const autoSaveDelaySetting = defineSetting({
    plugin: "nbook.editor",
    name: "autoSaveDelay",
    schema: Type.Integer({minimum: 100, maximum: 600000}),
    default: 1000,
    description: editorText("settings.autoSaveDelay.description"),
    section: EDITOR_SECTION,
    order: 120,
    ui: {unit: editorText("settings.autoSaveDelay.unit")},
});

/** 粘贴与上传的图片存进哪个目录（docs/specs/workbench/markdown-editing.md 输出 56）：合成规则在 `image-location.ts`。 */
export const imageLocationSetting = defineSetting({
    plugin: "nbook.editor",
    name: "imageLocation",
    schema: Type.Union([Type.Literal("folder"), Type.Literal("root"), Type.Literal("same"), Type.Literal("sibling")]),
    default: "folder",
    section: EDITOR_SECTION,
    order: 310,
    choices: [
        {value: "folder"},
        {value: "root"},
        {value: "same"},
        {value: "sibling"},
    ],
});

/**
 * 存放目录的名字：`folder` 时是作品根下的目录，`sibling` 时是当前文件所在目录下的子目录。设置窗口里不检查它合不合规
 * （schema 只限长度与控制字符），用到时由 `normalizeImageFolder` 判断，不合规按缺省。
 */
export const imageFolderSetting = defineSetting({
    plugin: "nbook.editor",
    name: "imageFolder",
    schema: Type.String({maxLength: 200, pattern: "^[^\\u0000-\\u001f\\u007f]*$"}),
    default: IMAGE_FOLDER_DEFAULT,
    description: editorText("settings.imageFolder.description"),
    section: EDITOR_SECTION,
    order: 320,
});

export const CODE_FONT_SIZE_MIN = 8;
export const CODE_FONT_SIZE_MAX = 40;
export const CODE_FONT_SIZE_DEFAULT = 14;
export const MARKDOWN_FONT_SIZE_MIN = 8;
export const MARKDOWN_FONT_SIZE_MAX = 40;
export const MARKDOWN_FONT_SIZE_DEFAULT = 17;
/** 行距存整数百分比（195 是 1.95 倍）：设置窗口的数字框按 1 步进，小数没有步进；取值下限 120 避免注音与行内小块叠在上一行。 */
export const MARKDOWN_LINE_HEIGHT_MIN = 120;
export const MARKDOWN_LINE_HEIGHT_MAX = 300;
export const MARKDOWN_LINE_HEIGHT_DEFAULT = 195;

/**
 * Markdown 编辑器纸面的排版（docs/specs/workbench/editor.md 输出 52）：字体、字号、行距、段首空两格。
 * 字体、字号、行距只允许用户层；段首空两格另允许单本书覆盖（稿纸页仍只改全局那一份）。对话里的 Markdown 不归它。
 */
export const {settings: markdownSettings, contributions: markdownSettingContributions} = defineSettings("nbook.editor", {
    "markdown.fontFamily": {
        schema: Type.String({maxLength: 200}),
        default: "",
        description: editorText("settings.markdown.fontFamily.description"),
        layers: ["user"],
        section: TYPOGRAPHY_SECTION, order: 10,
    },
    "markdown.fontSize": {
        schema: Type.Integer({minimum: MARKDOWN_FONT_SIZE_MIN, maximum: MARKDOWN_FONT_SIZE_MAX}),
        default: MARKDOWN_FONT_SIZE_DEFAULT,
        layers: ["user"],
        section: TYPOGRAPHY_SECTION, order: 20,
        ui: {unit: editorText("settings.markdown.fontSize.unit")},
    },
    "markdown.lineHeight": {
        schema: Type.Integer({minimum: MARKDOWN_LINE_HEIGHT_MIN, maximum: MARKDOWN_LINE_HEIGHT_MAX}),
        default: MARKDOWN_LINE_HEIGHT_DEFAULT,
        description: editorText("settings.markdown.lineHeight.description"),
        layers: ["user"],
        section: TYPOGRAPHY_SECTION, order: 30,
        ui: {unit: editorText("settings.markdown.lineHeight.unit")},
    },
    /** 只改显示，不往文件里写空格（输出 32）。 */
    "markdown.firstLineIndent": {
        schema: Type.Boolean(),
        default: true,
        layers: ["user", "project"],
        section: TYPOGRAPHY_SECTION, order: 40,
    },
});

/**
 * 源码编辑器（Monaco）的排版：常用的四项在“写作与编辑”页，其余在“高级”页。Markdown 正文的排版不在这里。改动立即生效：
 * 编辑器不重建，缩进两项同时用到已打开的文件。
 */
export const {settings: codeSettings, contributions: codeSettingContributions} = defineSettings("nbook.editor", {
    "code.fontFamily": {
        schema: Type.String({maxLength: 200}),
        default: "",
        description: editorText("settings.code.fontFamily.description"),
        section: CODE_DETAILS_SECTION, order: 10,
    },
    "code.fontSize": {
        schema: Type.Integer({minimum: CODE_FONT_SIZE_MIN, maximum: CODE_FONT_SIZE_MAX}),
        default: CODE_FONT_SIZE_DEFAULT,
        // 桌面里 Ctrl+滚轮改它并写用户层：项目层有值时有效值不变，字号会先变后弹回，所以只允许用户层（字号是个人偏好）。
        layers: ["user"],
        section: EDITOR_SECTION, order: 220,
        ui: {unit: editorText("settings.code.fontSize.unit")},
    },
    "code.lineHeight": {
        schema: Type.Number({minimum: 0, maximum: 100}),
        default: 0,
        description: editorText("settings.code.lineHeight.description"),
        section: CODE_DETAILS_SECTION, order: 30,
    },
    "code.tabSize": {
        schema: Type.Integer({minimum: 1, maximum: 8}),
        default: 4,
        description: editorText("settings.code.tabSize.description"),
        section: EDITOR_SECTION, order: 240,
    },
    "code.detectIndentation": {
        schema: Type.Boolean(),
        default: true,
        description: editorText("settings.code.detectIndentation.description"),
        section: CODE_DETAILS_SECTION, order: 50,
    },
    "code.lineNumbers": {
        schema: Type.Union([Type.Literal("on"), Type.Literal("off"), Type.Literal("relative")]),
        default: "on",
        choices: [
            {value: "on"},
            {value: "off"},
            {value: "relative"},
        ],
        section: EDITOR_SECTION, order: 260,
    },
    "code.minimap": {
        schema: Type.Boolean(),
        default: false,
        section: CODE_DETAILS_SECTION, order: 70,
    },
    "code.wordWrap": {
        schema: Type.Boolean(),
        default: true,
        section: EDITOR_SECTION, order: 280,
    },
});
