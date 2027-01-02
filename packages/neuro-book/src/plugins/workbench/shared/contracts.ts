import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import type {InjectionKey} from "vue";
import type {Ref} from "@vue/reactivity";
import {defineDropKind} from "@notnotype/nb-layout";
import type {GridDropPoint} from "@notnotype/nb-layout";
import type {LayoutDropAction, LayoutEdge, LayoutEdgeTarget, LayoutFloatRect} from "@notnotype/nb-workbench-layout";

import {Type} from "typebox";

import {LINE_CHARS_MAX, LINE_CHARS_MIN} from "nbook/shared/line-chars";
import type {WrittenSettingsSectionDeclaration} from "nbook/plugins/settings/shared/sections";
import type {DisplayText} from "nbook/shared/localized-text";
import {defineSetting} from "nbook/shared/settings";

import {workbenchText} from "./text";

/**
 * `nbook.workbench` 对其它插件公开的合同：页面贡献点 `workbench.pages` 与它的声明、视图贡献点 `workbench.views` 与它的
 * 声明（定义在 `views.ts`）、编辑器槽贡献点 `workbench.editor-area` 与它的声明、命令面板的选择服务、通知服务。
 * 其它插件在运行时只引用本文件（docs/adr/0025-service-keys-by-id.md）；页面实现与窗口根这类依赖 Vue 的
 * 浏览器合同在 `web/contracts.ts`。
 */

export {HIDE_VIEW_COMMAND, OPEN_VIEW_COMMAND, PROJECT_VIEW_CONTAINER, WORKBENCH_VIEW_CONTAINERS_POINT, WORKBENCH_VIEWS_POINT} from "./views";
export type {ViewContainerDeclaration, ViewDeclaration, ViewLocation} from "./views";
export {AGENT_SCENE_ID, ARRANGE_SCENE_VIEW_COMMAND, CANON_SCENE_ID, DEFAULT_SCENE_ID, LAUNCH_SCENE_PARAM, SCENE_AUX_VIEW_STATE, SCENE_FORMS_STATE, SCENE_RETURNING_STATE, sceneFormOf, SELECT_SCENE_COMMAND, STACK_SCENE_VIEWS_COMMAND, SCENE_SIDEBAR_VIEW_STATE, TOGGLE_SCENE_VIEW_COMMAND, TOGGLE_STAGE_EDITOR_COMMAND, WORKBENCH_ACTIVE_SCENE_STATE, WORKBENCH_MODE_STATE, WORKBENCH_SCENES_POINT, WRITING_SCENE_ID, ZEN_STATE} from "./scenes";
export type {SceneActionDecl, SceneAgentMode, SceneDeclaration, SceneTabScope, ScenePanelMode, ScenePrimaryRegion, SceneViewForm, WorkbenchMode, WrittenSceneDeclaration} from "./scenes";
// 条目贡献点（状态栏、标题栏、活动栏底部）、页面浮层与无项目首页贡献点：定义与校验在各自的模块，其它插件只从这里引用（跨插件运行时导入只能指向 shared/contracts）。
export {WORKBENCH_ACTIVITYBAR_ITEMS_POINT, WORKBENCH_STATUSBAR_ITEMS_POINT, WORKBENCH_TITLEBAR_ITEMS_POINT} from "./items";
export type {ActivityBarItemDeclaration, ItemDeclaration} from "./items";
export {WORKBENCH_ACCOUNT_POINT} from "./account";
export {WORKBENCH_OVERLAYS_POINT} from "./overlays";
export {TITLEBAR_BOOK_SELECTOR, WORKBENCH_TITLEBAR_BOOK_POINT} from "./titlebar-book";
export type {TitlebarBookDeclaration} from "./titlebar-book";
export {COMPANION_DEFAULT_WIDTH, COMPANION_MIN_SIZE, WORKBENCH_COMPANIONS_POINT} from "./companions";
export type {CompanionAnchor, CompanionMode, CompanionPosition, CompanionSize} from "./companions";
export type {OverlayDeclaration} from "./overlays";
export {WORKBENCH_HOME_POINT, WORKBENCH_PATH} from "./home";
export type {HomeDeclaration} from "./home";
export {WORKBENCH_TITLEBAR_MENU_POINT, WORKBENCH_VIEW_TITLE_POINT} from "./menus";
export type {TitlebarMenuGroup, TitlebarMenuItemDeclaration, ViewTitleItemDeclaration} from "./menus";

/** 工作台正在切景/切模式（`WorkbenchShell` 提供）：编辑组在切景期间跳过自带 140ms 淡入，把入场动效交由统一的场景切换动画控制器。 */
export const sceneSwitchingKey: InjectionKey<() => boolean> = Symbol("nbook.workbench/scene-switching");

/** 贡献点 id。 */
export const WORKBENCH_PAGES_POINT = "workbench.pages";

/**
 * 编辑器槽的贡献点（docs/specs/ui/workbench-shell.md 非目标第一条）：外壳的编辑器槽挂 `order` 最小的一个贡献；
 * 工作台不认识编辑器插件，依赖方向是“编辑器插件 → 工作台”。
 */
export const WORKBENCH_EDITOR_AREA_POINT = "workbench.editor-area";

export interface EditorAreaDeclaration {
    /** 几个提供者同时在时取最小的；相同时按贡献 id。 */
    readonly order: number;
}

/** 页面贡献的声明：登记时校验，路径在页面表里唯一。 */
export interface WorkbenchPageDeclaration {
    /** 静态路径，小写字母、数字与连字符的段，例如 `/lab`；`/` 是工作台自己的页面，`/api`、`/assets` 留给宿主。 */
    readonly path: string;
    /** 文档标题。 */
    readonly title: string;
    /**
     * 离开本页去别的路径时整页加载，而不是在同一个文档里切换。用于会改写文档级状态（`<html>` 上的主题、全局监听）
     * 且不保证离开时全部复原的页面，例如 Lab。
     */
    readonly reloadOnLeave?: boolean;
}

/** 选择模式的一项候选。文字显示时才按当前语言取（`DisplayText`），面板开着时切换语言随之换文字。 */
export interface QuickPickItem {
    readonly id: string;
    readonly label: DisplayText;
    /** 第二行的说明（例如项目目录路径）。 */
    readonly detail?: DisplayText;
}

/**
 * 命令发起的一次候选选择（workbench.quick-open 的选择模式）：在命令面板的同一浮层里列出候选，用户选一项、
 * 提交输入的文字或取消。只有一步，不是向导。
 */
export interface QuickPickRequest {
    readonly title: DisplayText;
    readonly placeholder: DisplayText;
    readonly items: ReadonlyArray<QuickPickItem>;
    /** 给了它时，输入的文字本身也可以提交：候选末尾多一项，文案由它给出。 */
    readonly text?: {readonly label: (text: string) => DisplayText};
    /** 没有候选时的空态文案。 */
    readonly empty?: DisplayText;
}

/**
 * 选择的结果在浮层关闭完成（焦点已归还）后才给出；当前页面没有命令面板时为 `unavailable`，`reason` 是文字值，命令把它原样
 * 交进自己的失败结果，显示的一方再翻。
 */
export type QuickPickResult =
    | {readonly kind: "item"; readonly id: string}
    | {readonly kind: "text"; readonly text: string}
    | {readonly kind: "cancelled"}
    | {readonly kind: "unavailable"; readonly reason: DisplayText};

export interface QuickPick {
    pick(request: QuickPickRequest): Promise<QuickPickResult>;
}

/** 工作台提供的选择服务；需要它的插件在入口依赖里声明。 */
export const quickPickKey: ServiceKey<QuickPick> = defineServiceKey<QuickPick>("nbook.workbench/quick-pick");

/** 工作台目录里的一个视图（`WorkbenchCatalogView`）。 */
export interface WorkbenchCatalogEntryView {
    readonly id: string;
    readonly title: string;
    /** 此刻所在的容器；浮动或不在布局里时是 null。 */
    readonly container: string | null;
    /** 在布局里（停靠或浮动）：不在时页面上没有它的标签，点不到它（views.md 输出 23 的“是否在布局里”）。 */
    readonly placed: boolean;
    /** 标题栏上画成按钮的命令：视图自己声明的与别的插件贡献的，按声明的先后；收进“⋯”的不算。 */
    readonly actions: ReadonlyArray<string>;
}

/** 工作台目录里一个有入口的视图容器（`WorkbenchCatalogView`）。 */
export interface WorkbenchCatalogContainer {
    readonly id: string;
    readonly title: string;
    /** 入口在哪个区域：侧栏的在活动栏上，右栏、底部面板的在各自的入口条上。 */
    readonly region: string;
    /** 成员视图，按分节的先后。 */
    readonly views: ReadonlyArray<string>;
}

/** 工作台目录里的一个活动栏项（`WorkbenchCatalogView`）。 */
export interface WorkbenchCatalogActivityItem {
    readonly id: string;
    readonly title: string;
    /** 点它执行的命令；占位项是 null。 */
    readonly command: string | null;
}

/**
 * 工作台的界面目录（docs/specs/workbench/views.md 输出 23）：视图在哪、入口在哪、标题栏与活动栏上有哪些命令。按读的那一刻的
 * 布局；布局还没建出来（外壳没挂载过）时视图没有容器、没有容器。文字按读的那一刻的界面语言。只读。
 */
export interface WorkbenchCatalogView {
    readonly views: ReadonlyArray<WorkbenchCatalogEntryView>;
    readonly containers: ReadonlyArray<WorkbenchCatalogContainer>;
    readonly activityItems: ReadonlyArray<WorkbenchCatalogActivityItem>;
}

export interface WorkbenchCatalog {
    read(): WorkbenchCatalogView;
}

export const workbenchCatalogKey: ServiceKey<WorkbenchCatalog> = defineServiceKey<WorkbenchCatalog>("nbook.workbench/catalog");

/** 命令面板的匹配与打分（views.md 输出 23）：别的插件给自己的候选排序时用同一份，结果与用户在命令面板里搜到的一致。 */
export {matchCommandText} from "./command-query";
export type {TextMatch as CommandTextMatch} from "./command-query";

/** `neutral`：不报告结果、只请用户做一件事（workbench.notifications 输出 19）。 */
export type NotificationTone = "info" | "success" | "warning" | "error" | "neutral";

/**
 * 一条通知（docs/specs/workbench/notifications.md）。标题说发生了什么，正文说原因与现在显示的是什么，动作说能做什么。
 * 文字是文字值（`DisplayText`）：交文字引用或语言映射，视口显示时才按当前语言翻，切换语言后已显示的通知随之换文字；
 * 字符串原样显示。不要先折成字符串再交进来。
 */
export interface NotificationInput {
    readonly tone?: NotificationTone;
    readonly title?: DisplayText;
    readonly message: DisplayText;
    /** 动作按钮；点了之后通知移除。 */
    readonly action?: {readonly label: DisplayText; readonly run: () => void};
    /** 进度（0 到 100）；null 为不确定进度；不给就没有进度条。 */
    readonly progress?: number | null;
    /** 常驻：不自动消失。缺省 error 色调、带动作与带详情的通知常驻，其余按色调自动消失；明确给的值优先。 */
    readonly sticky?: boolean;
    /**
     * 开发诊断原文，放进“详情”对话框（ADR 0034：诊断原文只进详情，不当主文案）。是字符串、不是 `DisplayText`：原文不翻译。
     * 必须已脱敏、有界（载体最多留 8000 字，超出截断并注明）；空串与全空白等于没有。`update` 里给空串清除详情。
     */
    readonly detail?: string;
    /** 发出方已经截过原文时给 true：对话框照样注明“已截断”（载体只能从长度看出自己截没截）。只随 `detail` 一起生效。 */
    readonly detailTruncated?: boolean;
    /**
     * 用户关掉了这条（输出 18）：弹出的关闭、中心的“移除”或“全部清除”，先到的那次调用一次。点动作、`dismiss`、按时消失本身、
     * 中心挤出都不调用。发出时定下，`update` 不能换。
     */
    readonly onClose?: () => void;
    /**
     * 这条通知离开通知中心时调用一次（输出 20），`reason` 说怎么离开的：`removed` 用户在中心“移除”或“全部清除”，`action` 点了动作，
     * `dismissed` 发出方 `dismiss`，`evicted` 中心超过 100 条被挤出。弹出的那份关闭或按时消失不算离开（中心里还有）；页面卸载不调用。
     * 与 `onClose` 互不替代：`onClose` 只说用户关了，这个说中心里不再有它了。发出时定下，`update` 不能换。
     */
    readonly onRemoved?: (reason: NotificationRemoval) => void;
    /**
     * 不是用户刚才的操作引起的（首次启动的说明、问卷邀请、定时提醒）：对话框、窗口或全屏页开着时发出也不盖在它们上面。
     * 不给时，它们开着时发出的通知画在最上面（多半是在说里面那次操作的结果）。发出时定下，`update` 不能换。
     */
    readonly background?: boolean;
}

/** 通知离开通知中心的原因，见 `NotificationInput.onRemoved`。 */
export type NotificationRemoval = "removed" | "action" | "dismissed" | "evicted";

/** 已发出的通知：改进度、文字、色调与常驻，或移除。 */
export interface NotificationHandle {
    readonly id: string;
    update(patch: Partial<Omit<NotificationInput, "onClose" | "onRemoved" | "background">>): void;
    dismiss(): void;
}

export interface Notifications {
    notify(input: NotificationInput): NotificationHandle;
}

/** 工作台提供的通知服务（本窗口一份队列，视口挂在页面根上）；需要它的插件在入口依赖里声明。 */
export const notificationsKey: ServiceKey<Notifications> = defineServiceKey<Notifications>("nbook.workbench/notifications");

export {WORKBENCH_THEMES_POINT} from "./themes";

/** 入口计数的写法（活动栏、区域入口条的角标）；别的插件画同一种角标时用它。 */
export {entryCountText} from "./entry-count";
export type {ThemeDeclaration} from "./themes";

/** 选项提供者（`settings.choices`），工作台的浏览器入口贡献。 */
export const THEME_CHOICES_PROVIDER = "nbook.workbench.themes";

/** 设置窗口“外观”页里的“主题”分区；标题取约定键 `settingsPages.themes.title`（本地 id 是去掉插件 id 的 `themes`）。 */
export const THEME_SETTINGS_PAGE = "nbook.workbench.themes";

/** 产品主题（docs/specs/theme/skins.md）；值是 `workbench.themes` 的贡献 id，可以是插件给的，所以不列枚举。两层都允许，项目可以给自己定一套。 */
export const themeSetting = defineSetting({
    plugin: "nbook.workbench",
    name: "theme",
    schema: Type.String({minLength: 1}),
    default: "nbook",
    description: workbenchText("settings.theme.description"),
    section: THEME_SETTINGS_PAGE,
    order: 10,
    choices: {from: THEME_CHOICES_PROVIDER},
});

/** 拖动的细项，放在设置窗口的“高级”页；拖动手感（`dragFeel`）是常用的那一项，留在“外观”。 */
export const DRAG_SECTION = "nbook.workbench.drag";
export const DRAG_SECTION_DECLARATION: WrittenSettingsSectionDeclaration = {
    icon: "i-lucide-move",
    category: "app",
    place: "advanced",
    order: 30,
    keywords: [workbenchText("settingsSections.drag.keywords.details"), workbenchText("settingsSections.drag.keywords.sectors")],
};

/**
 * 拖动时把落点分区画出来（docs/specs/ui/workbench-layout.md“落点分区”）。只有用户层：这是个人的操作习惯，项目文件不该替人改。
 */
export const dropSectorsSetting = defineSetting({
    plugin: "nbook.workbench",
    name: "dropSectors",
    schema: Type.Boolean(),
    default: true,
    description: workbenchText("settings.dropSectors.description"),
    layers: ["user"],
    section: DRAG_SECTION,
    order: 30,
});

/** 场景切换动画档位（设置 `nbook.workbench/sceneTransition`）。 */
export type SceneTransitionMode = "crossfade" | "slide" | "drawer" | "focus" | "none";

/**
 * 场景与模式切换的过渡动画风格（`nbook.appearance` 的“界面”分组）。只有用户层：属于个人视觉手感偏好；
 * 默认 `crossfade`（纯净交叉淡化），系统开启 `prefers-reduced-motion: reduce` 时运行时自动回退为 `none`。
 */
export const sceneTransitionSetting = defineSetting({
    plugin: "nbook.workbench",
    name: "sceneTransition",
    schema: Type.Union([
        Type.Literal("crossfade"),
        Type.Literal("slide"),
        Type.Literal("drawer"),
        Type.Literal("focus"),
        Type.Literal("none"),
    ]),
    default: "crossfade",
    layers: ["user"],
    section: "nbook.appearance",
    group: "ui",
    order: 35,
    choices: [
        {value: "crossfade", title: workbenchText("settings.sceneTransition.choices.crossfade.title")},
        {value: "slide", title: workbenchText("settings.sceneTransition.choices.slide.title")},
        {value: "drawer", title: workbenchText("settings.sceneTransition.choices.drawer.title")},
        {value: "focus", title: workbenchText("settings.sceneTransition.choices.focus.title")},
        {value: "none", title: workbenchText("settings.sceneTransition.choices.none.title")},
    ],
});

/** 禅模式的缺省，在设置窗口“写作与编辑”那一页里自成一节。 */
export const ZEN_SECTION = "nbook.workbench.zen";
export const ZEN_SECTION_DECLARATION: WrittenSettingsSectionDeclaration = {
    icon: "i-lucide-maximize-2",
    category: "app",
    place: "writing",
    order: 12,
};

/**
 * 禅模式的纸宽与两个小开关（docs/specs/ui/workbench-shell.md“禅模式”）：设置里定缺省，顶上那条的“版面”改的也是它们。
 * 只有用户层：这是个人写字时的习惯，项目文件不该替人改。
 */
export type ZenPaper = "narrow" | "standard" | "wide";
export const zenPaperSetting = defineSetting({
    plugin: "nbook.workbench",
    name: "zenPaper",
    schema: Type.Union([Type.Literal("narrow"), Type.Literal("standard"), Type.Literal("wide")]),
    default: "standard",
    layers: ["user"],
    section: ZEN_SECTION,
    order: 10,
    choices: [
        {value: "narrow", title: workbenchText("settings.zenPaper.choices.narrow.title")},
        {value: "standard", title: workbenchText("settings.zenPaper.choices.standard.title")},
        {value: "wide", title: workbenchText("settings.zenPaper.choices.wide.title")},
    ],
});
/** 禅模式里在稿纸上拖出来的每行字数，与平时的“正文行宽”分开记；`preset` 是跟 `zenPaper` 那一档。归入禅模式分区，不落入“其它”。 */
export const zenLineCharsSetting = defineSetting({
    plugin: "nbook.workbench",
    name: "zenLineChars",
    schema: Type.Union([Type.Integer({minimum: LINE_CHARS_MIN, maximum: LINE_CHARS_MAX}), Type.Literal("full"), Type.Literal("preset")]),
    default: "preset",
    layers: ["user"],
    section: ZEN_SECTION,
    order: 15,
});
export const zenFocusParagraphSetting = defineSetting({
    plugin: "nbook.workbench",
    name: "zenFocusParagraph",
    schema: Type.Boolean(),
    default: false,
    description: workbenchText("settings.zenFocusParagraph.description"),
    layers: ["user"],
    section: ZEN_SECTION,
    order: 20,
});
export const zenCenterLineSetting = defineSetting({
    plugin: "nbook.workbench",
    name: "zenCenterLine",
    schema: Type.Boolean(),
    default: false,
    description: workbenchText("settings.zenCenterLine.description"),
    layers: ["user"],
    section: ZEN_SECTION,
    order: 30,
});

/**
 * 拖动的手感（docs/specs/ui/workbench-layout.md“实时布局”）：实时布局是卡片跟手、邻居真实让位；落点指示是布局不动、只画结果。只有用户层，理由同上。
 */
export const dragFeelSetting = defineSetting({
    plugin: "nbook.workbench",
    name: "dragFeel",
    schema: Type.Union([Type.Literal("live"), Type.Literal("indicator")]),
    default: "live",
    layers: ["user"],
    section: "nbook.appearance",
    group: "ui",
    order: 40,
    choices: [
        {value: "live", title: workbenchText("settings.dragFeel.choices.live.title")},
        {value: "indicator", title: workbenchText("settings.dragFeel.choices.indicator.title")},
    ],
});

/**
 * 实时布局下卡片什么时候缩小（docs/specs/ui/workbench-layout.md“实时布局”）：一离开标签条就缩，或离开来源面板才缩。只有用户层，理由同上。
 */
export const dragCardShrinkSetting = defineSetting({
    plugin: "nbook.workbench",
    name: "dragCardShrink",
    schema: Type.Union([Type.Literal("strip"), Type.Literal("panel")]),
    default: "strip",
    layers: ["user"],
    section: DRAG_SECTION,
    order: 42,
    choices: [
        {value: "strip", title: workbenchText("settings.dragCardShrink.choices.strip.title")},
        {value: "panel", title: workbenchText("settings.dragCardShrink.choices.panel.title")},
    ],
});

/**
 * 实时布局下拖动的卡片多久写一次尺寸（docs/specs/ui/workbench-layout.md“实时布局”）：卡片里的内容按卡片大小排版，尺寸每写一次就重排一次；位置照旧每帧跟手。
 * 只管拖动的卡片，不管开关面板的布局过渡。只有用户层，理由同上。
 */
export const dragCardRefreshSetting = defineSetting({
    plugin: "nbook.workbench",
    name: "dragCardRefresh",
    schema: Type.Union([Type.Literal("display"), Type.Literal("60"), Type.Literal("30")]),
    default: "display",
    layers: ["user"],
    section: DRAG_SECTION,
    order: 43,
    choices: [
        {value: "display", title: workbenchText("settings.dragCardRefresh.choices.display.title")},
        {value: "60", title: workbenchText("settings.dragCardRefresh.choices.60.title")},
        {value: "30", title: workbenchText("settings.dragCardRefresh.choices.30.title")},
    ],
});

/**
 * 拖到四周时怎么分（docs/specs/ui/workbench-layout.md 输出 27）：只分本窗口，或同方向的窗口一起分。只有用户层，理由同上。
 */
export const dropSplitSetting = defineSetting({
    plugin: "nbook.workbench",
    name: "dropSplit",
    schema: Type.Union([Type.Literal("half"), Type.Literal("shared")]),
    default: "half",
    layers: ["user"],
    section: DRAG_SECTION,
    order: 45,
    choices: [
        {value: "half", title: workbenchText("settings.dropSplit.choices.half.title")},
        {value: "shared", title: workbenchText("settings.dropSplit.choices.shared.title")},
    ],
});

/** 明暗；`system` 跟随系统，配色取主题包的 `defaultColorway[明暗]`。 */
export const appearanceSetting = defineSetting({
    plugin: "nbook.workbench",
    name: "appearance",
    schema: Type.Union([Type.Literal("light"), Type.Literal("dark"), Type.Literal("system")]),
    default: "light",
    section: THEME_SETTINGS_PAGE,
    order: 20,
    choices: [
        {value: "light"},
        {value: "dark"},
        {value: "system"},
    ],
});

// ── 编辑组的结构（docs/specs/ui/workbench-layout.md 输出 33），实现在 `editor-panels.ts` ──

export interface PanelEntry {
    readonly id: string;
    readonly tabs: ReadonlyArray<string>;
    /** 活动标签的 id；空面板为 null。 */
    readonly active: string | null;
    readonly floating: boolean;
}

export interface PanelTabs {
    /** 编辑组，按树序，浮动的排在后面。 */
    readonly panels: Readonly<Ref<ReadonlyArray<PanelEntry>>>;
    /** 画出来的编辑组：拖动中可能是实时布局的预览。只有头读它，结构操作都按 `panels`。 */
    readonly shownPanels: Readonly<Ref<ReadonlyArray<PanelEntry>>>;
    /**
     * 这个标签此刻画不画：场景只画属于它的标签，别的仍开着。活动标签没画出来时，编辑器当作没有活动标签（保存、关闭不作用在看不见的那一个上）。响应式。
     */
    visible(tabId: string): boolean;
    /**
     * 场景的首页标签（`defaultPage`，docs/specs/ui/workbench-shell.md 输出 46）：此刻排在标签条最前、关不掉也拖不走。IDE 模式里它是
     * 普通的页面标签。响应式。
     */
    fixed(tabId: string): boolean;
    /** 插到 `index`，成为活动标签，面板成为活动面板。 */
    insert(panel: string, tabId: string, index: number): boolean;
    /** 就地换成另一个标签；原来的是活动标签时新的也是。 */
    replace(tabId: string, next: string): boolean;
    /** 拿掉：活动标签被拿掉时换到右边的（没有时左边）；面板空了且还有别的编辑组时面板随之移除，活动面板换到相邻的。 */
    remove(tabId: string): boolean;
    /** 成为活动标签，面板成为活动面板。 */
    activate(tabId: string): boolean;
    /**
     * 移到 `panel` 的 `index`（摘掉来源之前的插入位，和拖动时看到的位置一致）。缺省成为活动标签、面板成为活动面板；`activate: false` 只换位置。来源面板空了同 `remove`。
     */
    move(tabId: string, panel: string, index: number, options?: {readonly activate?: boolean}): boolean;
    /**
     * 移到外缘（输出 27）：只有这一个标签的面板是同一块面板移动，返回它自己的 id，内容不重建；否则拆出新面板。放下去和现在一样时返回 null。不改活动面板，调用方决定。
     */
    moveToEdge(tabId: string, target: LayoutEdgeTarget): string | null;
    /** 浮出来（docs/specs/ui/workbench-layout.md 输出 39）：新的浮动编辑组，成为活动面板，返回它的 id。放不下（窗数到上限）时是 null。 */
    float(tabId: string, rect: LayoutFloatRect): string | null;
}

export interface PanelTree {
    /** 活动面板：最近获得焦点或执行过打开的那块。 */
    readonly current: Readonly<Ref<string>>;
    setCurrent(panel: string): boolean;
    /** 拆这一块，在它的一边开一块空面板（新块取它的一半），返回新面板的 id。不改活动面板：打开时才切过去。 */
    openAtEdge(panel: string, edge: LayoutEdge): string | null;
    /** 在外缘目标开一块空面板（两块之间、拆一块），同样不改活动面板。 */
    openAt(target: LayoutEdgeTarget): string | null;
    /** 开一个空的浮动窗，同样不改活动面板。窗数到上限时是 null。 */
    openFloat(rect: LayoutFloatRect): string | null;
    /** 右侧相邻的编辑组：只在编辑组里找，工具面板跳过；右边是一列时取最上面的。没有为 null；只查不建。 */
    rightOf(panel: string): string | null;
}

export interface EditorPanels {
    readonly tabs: PanelTabs;
    readonly tree: PanelTree;
}

/**
 * 布局存盘前的关卡。`pass` 每次保存都走，写不下去就返回假，不自己重试：失败要等用户在状态栏点“重试”（`recover`），否则一次断线就是无间隔的重试循环。
 */
export interface EditorSaveGate {
    pass(): Promise<boolean>;
    recover(): Promise<boolean>;
}

/** 布局文档里编辑器标签的键：和 nb-workbench-layout 的 `tabKey` 同一写法（`editor-panels.test.ts` 核对）。标签的 DOM 上写它（`data-panel-tab`），工作台的拖动才认得。 */
export const editorTabKey = (tabId: string): string => `tab:${tabId}`;

/** 编辑器要的工作台服务：结构操作，加上“文档读到了没有”与存盘前的关卡。 */
/**
 * 编辑器交给工作台的标签信息：布局文档里只有标签 id，场景要按标签开着什么决定画不画、停在哪（docs/specs/ui/workbench-shell.md 输出 46）。
 * 三个读取都是响应式的。
 */
export interface EditorTabInfo {
    /** 标签的地址：文件地址，或 `page://<页面 id>`；没有这个标签时是 null。 */
    address(tabId: string): string | null;
    /** 激活标签，走编辑器自己的结算（未裁决的输入先交给文档）；被拒绝时是 false。 */
    activate(tabId: string): boolean;
    /** 页面此刻能不能打开：贡献它的插件交付了实现。 */
    pageAvailable(pageId: string): boolean;
    /** 打开单例页面，已开着的就激活；被拒绝时是 false。 */
    openPage(pageId: string): boolean;
}

export interface EditorPanelsService extends EditorPanels {
    /** 布局文档读完了；在此之前结构操作没有文档可改。 */
    readonly ready: Readonly<Ref<boolean>>;
    /** 存盘前的关卡（“副作用与数据”）：先写 `editor.tabs`，它失败时布局不写。 */
    acceptSaveGate(gate: EditorSaveGate | null): void;
    /**
     * 此刻的场景有没有自己的首页或主画布（设定景的图鉴墙、因果景的画布）；场景记录还没读完时是 null。首次打开作品时编辑器据此决定要不要
     * 自动打开欢迎页：场景自己有东西看时不拿它盖住。
     */
    readonly sceneHasHome: Readonly<Ref<boolean | null>>;
    /** 编辑器区建好时交出标签信息，拆掉时交 null。没交之前场景不筛标签。 */
    acceptTabInfo(info: EditorTabInfo | null): void;
    /** 让布局现在走一次保存（连同关卡）。 */
    flush(): void;
}

export const editorPanelsKey: ServiceKey<EditorPanelsService> = defineServiceKey<EditorPanelsService>("nbook.workbench/editor-panels");

/**
 * 文件能落到的地方（docs/specs/ui/workbench-layout.md 输出 39、docs/specs/workbench/files-explorer.md“拖到编辑区”）：资源树的拖动会话在树外问工作台。`shared/` 要过服务端类型检查，这里不写 DOM 类型。
 */
export interface WorkbenchFileDrop {
    readonly action: LayoutDropAction;
    /** 编辑组标签条的分区。 */
    readonly part?: string;
    /** 比较键：`float` 的矩形每帧变，不算。 */
    readonly key: string;
    /** 拖影上的字（放在这里、拆到这一边、浮动打开……）。 */
    readonly label: string;
}

export interface WorkbenchFileDropHost {
    /** 指针下文件能落到哪；`top` 是指针处最上层的元素，窗口外是 null。 */
    resolve(point: GridDropPoint, top: unknown): WorkbenchFileDrop | null;
    /** 反馈归外壳画（矩形、插入线、分区与读屏）：拖动方只报这一刻的落点，它要的是 `resolve` 给的那个对象。 */
    show(drop: WorkbenchFileDrop | null): void;
    /** 在落点打开这些地址。 */
    commit(drop: WorkbenchFileDrop, addresses: ReadonlyArray<string>): void;
}

/** 外壳根登记的落点：被传送出去的菜单、对话框不在外壳根里，往上找不到它。 */
export const WORKBENCH_FILE_DROP = defineDropKind<WorkbenchFileDropHost>("nbook.workbench.file");

/**
 * 文件能作为引用落到的地方（Agent 对话的输入框，docs/specs/agent/conversation.md）：资源树的拖动会话在树外先问它，再问
 * `WORKBENCH_FILE_DROP`，所以指针在输入框上时插引用、不在编辑区打开文件。登记它的元素可以比收引用的地方大（整个对话），
 * 由 `label` 按指针下的元素再判断。
 */
export interface WorkbenchReferenceDropHost {
    /**
     * 指针下是 `top`（指针处最上层的元素，同 `WorkbenchFileDropHost.resolve`，不写 DOM 类型）时拖影上的字；不在收引用的地方
     * （输入框以外、输入框只读）时为 null，资源树接着问外壳。
     */
    label(top: unknown): string | null;
    /** 指针在上面（true）或离开、放下、取消（false）：落点自己画反馈。 */
    show(active: boolean): void;
    /** 把这些地址作为引用插进去，按树里的顺序。 */
    commit(addresses: ReadonlyArray<string>): void;
}

export const WORKBENCH_REFERENCE_DROP = defineDropKind<WorkbenchReferenceDropHost>("nbook.workbench.reference");

// ─── 视图的标题区（docs/specs/workbench/views.md 输出 19）─────────────────────────────────────────

/**
 * 内置视图申请接管面板头标题区的标记：`const view: ViewImplementation & ViewHeadOptIn = {load, [VIEW_HEAD]: true}`，再经
 * `viewHeadOf(context)` 取这一代实例的标题区。放在共用合同里，是因为别的插件在运行时只能引对方的 `shared/contracts.ts`
 * （ADR 0025）。符号与取法都不经插件 SDK 导出（`src/sdk/workbench.ts`），第三方拿不到，标题区只给内置视图；有第二个用户时再考虑公开。
 */
export const VIEW_HEAD: unique symbol = Symbol("nbook.workbench/view-head");

/**
 * `true` 是三列、标题按整行居中（对话视图）；`"start"` 是标题靠左、右端放视图自己的几枚按钮，和普通标题在同一条竖线上：
 * 点标题照普通头的规则走（能收起就收起），不通知视图；场景模式里这种头不画“浮动”“最大化”，右端留给视图，它们仍在标题的右键菜单与命令面板里。
 * `"end"` 是标题一点不动（工作台写声明标题、画展开标记、整行是开关），只把右端交给视图放几枚按钮：和别的分节叠在一列里的名单用它。框架按钮同 `"start"`。
 */
export type ViewHeadAlign = true | "start" | "end";

export interface ViewHeadOptIn {
    readonly [VIEW_HEAD]: ViewHeadAlign;
}

/**
 * 收成标题行时视图照样往面板头里送内容的标记（docs/specs/workbench/views.md 输出 19）：`const view: ViewImplementation & ViewHeadOptIn &
 * ViewCollapsedHeadOptIn = {load, [VIEW_HEAD]: "start", [VIEW_HEAD_COLLAPSED]: true}`。收着的分节平时到展开那一刻才加载视图，头上就只有标题；
 * 声明了它，这一节收着也加载、停放着。只给收起后的那一行自己有入口的视图用（“剧情”收成一条纸边，几个画布仍能直接点）。
 */
export const VIEW_HEAD_COLLAPSED: unique symbol = Symbol("nbook.workbench/view-head-collapsed");

export interface ViewCollapsedHeadOptIn {
    readonly [VIEW_HEAD_COLLAPSED]: true;
}

/**
 * 内置视图声明在浮动窗里自绘整个头（docs/specs/workbench/views.md 输出 19 的“自绘头”）：`band` 是视图画在内容顶上的那一条头有多高（CSS px），
 * 工作台把视图动作与框架按钮竖直居中盖在这一条的右端，别的视图拖到这一条上是添加到最后。只和 `VIEW_HEAD` 一起读：自绘时视图从 `ViewHead.ownHead` 得知。
 */
export const VIEW_OWN_HEAD: unique symbol = Symbol("nbook.workbench/view-own-head");

export interface ViewOwnHeadOptIn {
    readonly [VIEW_OWN_HEAD]: {readonly band: number};
}

/**
 * 面板头给视图的几个位置，都是工作台渲染的元素，视图只往里送内容，不改它们的属性。共用合同不带 DOM 类型，这里写成 `object`：
 * 视图在自己的组件里用 `instanceof HTMLElement` 取（类型守卫，不是断言）。
 */
export interface ViewHeadSlots {
    /** `ViewHeadAlign` 为 `"end"` 时是 null。 */
    readonly start: object | null;
    /** 在标题按钮里面：只放文字与图标，不放可交互的元素。`ViewHeadAlign` 为 `"end"` 时是 null。 */
    readonly title: object | null;
    /** 紧挨在靠左标题后面的位置（`ViewHeadAlign` 为 `"start"` 时给出，不在按钮里面，可放切换器等交互控件）。 */
    readonly afterTitle?: object;
    readonly end: object;
    /** 标题按钮本身：浮层锚在它上面，关掉后焦点回到它。只交出右端、标题又写在区域的入口上时是 null。 */
    readonly handle: object | null;
}

/**
 * 内置视图声明卡片底色的标记：`const view: ViewImplementation & ViewSurfaceOptIn = {load, [VIEW_SURFACE]: "paper"}`。
 * 缺省按工具面板面（`--shell-tool-surface`）；声明 `"paper"` 时卡片整体（含面板头）使用白纸底色（`--panel-surface`），与左栏分开。
 * 不经插件 SDK 导出，只给内置视图。
 */
export const VIEW_SURFACE: unique symbol = Symbol("nbook.workbench/view-surface");

export type ViewSurface = "tool" | "paper";

export interface ViewSurfaceOptIn {
    readonly [VIEW_SURFACE]: ViewSurface;
}

/**
 * 内置视图写自己在右栏顶头里的样子（docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）：
 * `const view: ViewImplementation & ViewEntryOptIn = {load, [VIEW_ENTRY]: () => ({...})}`。外壳响应式读它，不加载视图，所以从贡献方自己的状态算。
 * 不经插件 SDK 导出；没声明的视图按声明的标题与图标画。
 */
export const VIEW_ENTRY: unique symbol = Symbol("nbook.workbench/view-entry");

/** 都可以不给：不给的按视图的声明画。 */
export interface ViewEntryFace {
    /** 预留给后续批次的视图摘要标题（如当前对话对象）；当前 IDE 右栏第一层区域切换栏严格只用容器/工具声明名，不消费此项。 */
    readonly title?: DisplayText;
    /** 预留给后续批次（Batch 2 高频 Bot 快切槽等）的头像地址；当前 IDE 右栏第一层区域切换栏不消费此项。 */
    readonly avatar?: string | null;
    /** “更多”菜单里的第二行：此刻的状况。 */
    readonly detail?: DisplayText | null;
    /** 几件事等用户处理。只有新消息不算。 */
    readonly waiting?: number;
    /** 底部面板入口条页签上的柔和语义状态角标（如“1 待裁”“1 运行中”）；不给时退回数字计数 `badge()`。 */
    readonly stripBadge?: {readonly text: DisplayText; readonly tone: "warn" | "info" | "neutral"} | null;
}

export interface ViewEntryOptIn {
    readonly [VIEW_ENTRY]: () => ViewEntryFace;
}

/**
 * 视图这一代实例的标题区。视图在自己的组件树里画头，用 `Teleport` 送进这些位置：头与视图共用状态、注入与错误边界，
 * 头渲染出错时实例变成 `render-failed`，面板头退回只写声明标题；标题按钮始终由工作台渲染，拖动、键盘拿起与右键菜单都不经过视图。
 * 实例换代时工作台给新的一份，旧的那份不再收到位置与按下。
 */
export interface ViewHead {
    /** 面板头此刻给视图的位置；为 null 时视图在自己的内容里画头。 */
    readonly slots: Readonly<Ref<ViewHeadSlots | null>>;
    /** 面板展开时按标题按钮（点击、回车）调它；面板收起时工作台只展开、不调。返回取消订阅。 */
    onTitlePress(listener: () => void): () => void;
    /** 标题按钮弹出的东西开着没有；null 是不弹出东西。视图写，工作台写到按钮的 `aria-haspopup`、`aria-expanded`。 */
    readonly titlePopup: Ref<{readonly expanded: boolean} | null>;
    /**
     * 视图此刻要不要接管标题区，缺省 true。视图写 false 时面板头按普通画法（标题、计数、点标题照常折叠），`slots` 交回 null，视图在自己的内容里
     * 画头；写回 true 又接管。给按自己的宽窄换版式的视图用（消息视图宽版时头画在聊天区上方）。要在 `setup` 里同步写初值，免得首帧接管、再翻回去。
     */
    readonly claim: Ref<boolean>;
    /**
     * 此刻在自绘整个头没有（工作台写，视图只读）：实现声明了 `VIEW_OWN_HEAD`、在只有它一个标签的浮动窗里时为 true，这时没有面板头，`slots` 是 null，
     * 视图把头画在内容顶上、给可拖的元素写 `data-window-drag`，右端按 CSS 变量 `--workbench-own-head-inset-end` 留出工作台盖上来的按钮。
     */
    readonly ownHead: Readonly<Ref<boolean>>;
    /**
     * 此刻面板头上有没有展开标记（工作台写，视图只读）：视图和同一容器里别的分节上下叠着、能收成标题行时为 true。不看 `claim`，所以视图可以据它
     * 决定接不接管：叠着时那一行宜留给标记与标题。没给（工作台之外的替身）按 false。
     */
    readonly foldable?: Readonly<Ref<boolean>>;
    /**
     * 此刻收成了标题行（工作台写，视图只读）：头还在、内容不显示。不要拿 `context.visible` 代替：切到别的容器、被最大化盖住时视图同样不可见，头却在滑走。
     * 没给按 false。
     */
    readonly collapsed?: Readonly<Ref<boolean>>;
    /**
     * 内容自己多高（CSS px，自绘的头算在内），视图写；null 是没有这个说法。场景里分出来浮着的一面（docs/specs/ui/workbench-shell.md 输出 46）没被拉过
     * 大小时，窗跟着它长；别的地方不看它。
     */
    readonly fit?: Ref<number | null>;
}

/** 以上下文为键：视图手里只有 `context`，不另开一条注入通道。 */
const viewHeads = new WeakMap<object, ViewHead>();

/** 视图取自己这一代的标题区；没申请（或不是工作台建的上下文）时是 null。 */
export function viewHeadOf(context: object): ViewHead | null {
    return viewHeads.get(context) ?? null;
}

/** 只给工作台：为申请了的实例的这一代上下文挂上标题区（`web/views/view-head.ts`）。 */
export function attachViewHead(context: object, head: ViewHead): void {
    viewHeads.set(context, head);
}

// ─── 视图段（docs/specs/workbench/views.md 输出 21，docs/specs/ui/workbench-layout.md 输出 50）──────────────────────

/**
 * 内置视图把自己的一段借给所在区域侧轨的标记：`const view: ViewImplementation & ViewRailOptIn = {load, [VIEW_RAIL]: {...}}`，再经 `viewRailOf(context)`
 * 取这一代实例的视图段。同 `VIEW_HEAD`：放在共用合同里、不经插件 SDK 导出，只给内置视图。工作台不加载视图就从 `implementation()` 同步读它
 * （`ViewRegistry.railOf`），预算、夹取、骨架按它算。
 */
export const VIEW_RAIL: unique symbol = Symbol("nbook.workbench/view-rail");

/** 视图段声明的宽度（都是卡片宽，CSS px）：展开的缺省、下限、上限与展开时聊天区（视图自己那一侧）的下限。 */
export interface ViewRailBounds {
    readonly width: number;
    readonly minimum: number;
    readonly maximum: number;
    readonly chatMinimum: number;
    /**
     * 常驻（ui/workbench-layout.md 输出 50 的“常驻的视图段”）：视图停在区域里、不在当前容器，而当前容器借不出视图段时，侧轨照样借给它（收着）。
     * 消息视图用它让 bot 头像一直在侧轨上。
     */
    readonly persistent?: boolean;
    /**
     * 浮成单标签窗时是否继续由工作台挂右缘视图段与轨宽手柄（ui/workbench-layout.md 输出 51）；缺省 true。
     * 为 false 时视图在浮窗内自持响应式双栏布局（例如对话视图的 QQ 式双栏独立浮窗）。
     */
    readonly floatingEdge?: boolean;
}

export interface ViewRailOptIn {
    readonly [VIEW_RAIL]: ViewRailBounds;
}

/**
 * 视图段此刻借到的地方。`main`、`foot` 是工作台渲染的元素（同 `ViewHeadSlots` 写成 `object`，视图用 `instanceof HTMLElement` 取）：`main` 在中间独立滚动，
 * `foot` 是底段视图的固定项。`window` 是只有它一个标签的浮动窗，视图把视图段画在窗的右边缘。两处都给 `width`（此刻生效的轨宽，收着是 48）与
 * `tooNarrow`（刚才请求展开被拒、窗口仍放不下）：展开收起按钮是视图画的，在它上面给“窗口太窄”（ui/workbench-layout 输出 50 的“三段”、51 的“矩形”）。
 */
export type ViewRailPlacement =
    | {
        readonly kind: "rail";
        readonly main: object;
        readonly foot: object;
        /** 展开时侧轨顶行右端给视图段的元素（视图把顶行的按钮送进去），收着时为 null（输出 50 的“展开时的版式”）。 */
        readonly head: object | null;
        /** 借着侧轨、但当前容器不是它（常驻）：视图只画收着的画法，展开请求由工作台先切到它的容器再展开。 */
        readonly guest: boolean;
        /** 侧轨在视图的哪一边：`end` 在右边；右栏升格成主舞台时排到左边，是 `start`（输出 50 的“在前侧”）。悬停提示与贴边的方向按它。 */
        readonly side: "start" | "end";
        readonly width: number;
        readonly tooNarrow: boolean;
        /** 画在顶头的浮层里（IDE 布局的右栏）：盖着内容，视图里打开了一场就请求收起。 */
        readonly overlay?: boolean;
    }
    | {readonly kind: "window"; readonly width: number; readonly tooNarrow: boolean}
    | {readonly kind: "none"};

/** `request` 的结果：`done` 已提交；`too-narrow` 窗口太窄、意图不改；`revoked` 这一份视图段已经不是当前的（换代、换位置、撤回）。 */
export type ViewRailRequestResult = "done" | "too-narrow" | "revoked";

/**
 * 视图这一代实例的视图段。视图用 `Teleport` 把视图段送进 `placement` 给的元素，收着与展开是同一个组件，按 `expanded` 换画法，不看过渡中的宽度。
 * 实例换代、视图换了位置或被撤回时，工作台把旧的那份的 `placement` 改成 `none`，之后它的 `request` 一律 `revoked`。
 */
export interface ViewRail {
    readonly placement: Readonly<Ref<ViewRailPlacement>>;
    /** 此刻生效的展开状态（被预算拒绝时是 false）。`placement` 是 `none` 时不改，留着上一处的值：视图段这时藏着，换位置的中途翻成 false 会让展开的内容卸掉又重建。 */
    readonly expanded: Readonly<Ref<boolean>>;
    /** 请求展开或收起：先提交记录再完成；连续调用按调用顺序各自完成。 */
    request(expanded: boolean): Promise<ViewRailRequestResult>;
}

const viewRails = new WeakMap<object, ViewRail>();

/** 视图取自己这一代的视图段；没声明（或不是工作台建的上下文）时是 null。 */
export function viewRailOf(context: object): ViewRail | null {
    return viewRails.get(context) ?? null;
}

/** 只给工作台：为声明了的实例的这一代上下文挂上视图段（`web/views/view-rail.ts`）。 */
export function attachViewRail(context: object, rail: ViewRail): void {
    viewRails.set(context, rail);
}

// ─── 底部状态栏右侧“外部 Agent 额度”胶囊与双家总览弹层槽位（docs/specs/ui/workbench-shell.md） ──────────

export interface ExternalQuotaWindowSummary {
    readonly label: string;
    readonly usedPercent: number;
    readonly resetText: string | null;
}

export interface ExternalQuotaGroupSummary {
    /** 模型组名（例如 Antigravity 的 Gemini 组、第三方模型组，或 Codex 子限额桶名）；单主限额时为 null。 */
    readonly name: string | null;
    readonly windows: readonly ExternalQuotaWindowSummary[];
}

export interface ExternalQuotaProviderSummary {
    readonly runtime: "codex" | "antigravity";
    readonly iconId: "openai-codex" | "google-antigravity";
    readonly name: string;
    readonly enabled: boolean;
    readonly loggedIn: boolean;
    readonly plan: string | null;
    readonly state: "ready" | "none" | "failed" | "unavailable" | "loading";
    readonly stateNote: string | null;
    readonly groups: readonly ExternalQuotaGroupSummary[];
}

export interface StatusBarExternalQuota {
    readonly primary: {
        readonly runtime: "codex" | "antigravity";
        readonly iconId: "openai-codex" | "google-antigravity";
        readonly name: string;
        readonly usedPercent: number | null;
        readonly tone: "normal" | "warning" | "danger";
        readonly valueLabel: string;
        readonly title: string;
    };
    readonly providers: readonly ExternalQuotaProviderSummary[];
    readonly loading: boolean;
    readonly updatedLabel: string | null;
}

/**
 * 工作台底部状态栏右侧“外部 Agent 额度”胶囊与双家总览弹层的数据源：
 * - 启动时只读本机缓存、零冷启外部进程；
 * - 没有任何一家外部 Agent 同时处于“已启用且已登录”时 `snapshot()` 返回 `null`，纯自接 API 用户零打扰；
 * - 点开弹层或点弹层内刷新时才调 `refresh()` 按需查最新额度。
 */
export interface ExternalQuotaBrowserState {
    snapshot(): StatusBarExternalQuota | null;
    subscribe(listener: () => void): () => void;
    refresh(): Promise<void>;
    openSettings(): void;
}

/** `nbook.workbench` 提供给 `nbook.agent` 接入底部状态栏外部额度数据源的槽位（保持 `agent → workbench` 单向依赖无环）。 */
export interface ExternalQuotaSlot {
    attach(source: ExternalQuotaBrowserState): () => void;
}

export const externalQuotaSlotKey: ServiceKey<ExternalQuotaSlot> = defineServiceKey<ExternalQuotaSlot>("nbook.workbench/external-quota-slot");
