import type {Component, InjectionKey, Ref} from "vue";

import type {LayoutDropAction} from "@notnotype/nb-workbench-layout";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import type {Text} from "@notnotype/nb-ui/text";

import type {LineChars} from "nbook/shared/line-chars";
import type {CatppuccinIcon} from "nbook/ui/file-icons/catppuccin";

import type {WorkbenchPageDeclaration, ZenPaper} from "../shared/contracts";

/** 按平台写出快捷键（标题栏的命令搜索与菜单用的同一写法）：贡献界面的插件显示命令的快捷键时用它。 */
import type {ViewLocation} from "../shared/views";

/**
 * `nbook.workbench` 的浏览器合同里依赖 Vue 的部分：页面与视图贡献的实现、`ViewContext`，以及交给窗口宿主的页面表。
 * 贡献点 id、页面与视图的声明、选择服务在 `shared/`，别的插件引用那里。
 */

/** 页面贡献的实现：导航到该页时才加载组件，页面代码不进首屏。 */
export interface WorkbenchPageImplementation {
    load(): Promise<Component>;
}

export interface WorkbenchPage extends WorkbenchPageDeclaration, WorkbenchPageImplementation {}

/** 工作台交给窗口的根：窗口在 `nbook.workbench` 激活、解析到它之后才挂载界面。 */
export interface WorkbenchRoot {
    /** 当前的页面表：工作台自己的 `/` 加上已发布的页面贡献。 */
    pages(): ReadonlyArray<WorkbenchPage>;
}

export const workbenchRootKey: ServiceKey<WorkbenchRoot> = defineServiceKey<WorkbenchRoot>("nbook.workbench/root");

/** 工作台正在切景/切模式（`WorkbenchShell` 提供）：编辑组在切景期间跳过自带 140ms 淡入，把入场动效交由统一的场景切换动画控制器。 */
export const sceneSwitchingKey: InjectionKey<() => boolean> = Symbol("nbook.workbench/scene-switching");

/** 视图贡献的实现（docs/specs/workbench/views.md）：只取得组件定义，实例由工作台创建；首次有效可见时才调用。 */
export interface ViewImplementation {
    load(): Promise<Component>;
    /**
     * 标题后的计数（docs/specs/workbench/views.md 输出 17）：外壳响应式读它，视图没加载时照样读，所以从贡献方自己的状态算，
     * 不依赖视图实例。正整数才显示；`null`、0 只写标题。
     */
    badge?(): number | null;
    /**
     * 接在标题后的文字（同在 views.md 输出 17），读法与 `badge()` 相同：用来写出视图此刻在看哪一部分，例如“（全部）”。
     * 括号与间隔由文字自带；`null` 只写标题。
     */
    titleSuffix?(): Text | null;
}

/**
 * 状态栏与标题栏条目的实现（docs/specs/ui/workbench-shell.md 外壳四输出 33）：都在外壳渲染时响应式读取，数据由贡献方
 * 从自己的状态算出。显示与否只由声明的 `when` 决定，`text()` 不承担隐藏。`text()`、`tooltip()` 返回文字值，外壳在渲染时
 * 按当前语言翻译：返回固定的文字引用，切换语言后条目照样换文字。引用要带命名空间（`pluginText` 绑定插件 id）。
 */
export interface ItemImplementation {
    text(): Text;
    /**
     * `text()` 说的那个数，给要自己组句子的地方用（禅模式的顶条）。`of` 是数的是谁（哪一份文档、哪一天）：它变了，两个数就不能相减。
     * 还没读到时为 null。
     */
    measure?(): ItemMeasure | null;
    tooltip?(): Text;
    state?(): "normal" | "warning" | "error";
    /** 文字前的图标（外壳四输出 42）；`text()` 为空字符串时只画图标，名字（声明的 `title`）是可访问名称。 */
    icon?(): ItemIcon | null;
    /** 悬停或聚焦时显示的组件（外壳四输出 43），有它时取代 `tooltip()`；组件不收属性，数据由贡献方在 `load()` 里绑好。 */
    readonly hover?: ItemHover;
}

export interface ItemMeasure {
    readonly of: string;
    readonly count: number;
}

export interface ItemIcon {
    /** 图标类名，例如 `i-lucide-bell`。 */
    readonly name: string;
    /** 匀速旋转；系统设了减少动画时不转。 */
    readonly spin?: boolean;
    /** 淡色；`state()` 为 warning、error 时以状态色为准。 */
    readonly muted?: boolean;
}

export interface ItemHover {
    load(): Promise<Component>;
}

/**
 * 活动栏底部条目的实现（docs/specs/ui/workbench-shell.md 输出 40）：条目是纯声明，没有要实现的东西；内核要求入口贡献都
 * 给出实现，交空对象，外壳不读它。
 */
export type ActivityBarItemImplementation = Readonly<Record<string, never>>;

/**
 * 页面浮层的实现（输出 41）：只取得组件定义，工作台在页面根上挂一份；组件不收属性，要的数据由贡献方在 `load()` 里绑好。
 * 加载失败或渲染出错只影响这一个浮层。
 */
export interface WorkbenchOverlayImplementation {
    load(): Promise<Component>;
}

/**
 * 写作搭子的实现（`workbench.companions`，`shared/companions.ts`）：只取得组件定义。组件收 `CompanionHostProps` 的属性
 * （`mode`、`position`、`topInset`、`active`），发 `update:mode`、`update:position`、`update:dockedWidth`，其余数据由贡献方在 `load()` 里绑好。
 * 加载失败或渲染出错只影响搭子自己。
 */
export interface WorkbenchCompanionImplementation {
    load(): Promise<Component>;
}

/**
 * 页边薄纸的实现（`workbench.margin-sheets`，`shared/margin-sheets.ts`）：只取得组件定义。组件不收属性，要收起时发 `close`，数据由贡献方在
 * `load()` 里绑好；底色、位置与进出由编辑器控件管，组件只画纸上的内容，自己滚动。加载失败或渲染出错只影响这张纸。
 */
export interface WorkbenchMarginSheetImplementation {
    load(): Promise<Component>;
}

/** 标题栏那本书此刻的样子（`workbench.titlebar-book`，`shared/titlebar-book.ts`）。 */
export interface TitlebarBook {
    /** 书名；没有书名时是目录原名。 */
    readonly title: string;
    /** 书的颜色，`#rrggbb`。 */
    readonly color: string;
    /** 它的窗口开着：按钮画成按下。 */
    readonly open: boolean;
    /** 书已经从按钮里取出去了（窗口开着，或正收回来）：那本小书的位置空着。 */
    readonly out: boolean;
}

/** 响应式读取；此刻没有书可说（作品数据还没读到）时返回 null，标题栏用窗口的作品名。 */
export interface TitlebarBookImplementation {
    book(): TitlebarBook | null;
}

/** 编辑器标签放下会怎样，见 `EditorTabDrag.dropOutcome`。 */
export type EditorTabDropOutcome = "move" | "merge" | "refuse";

/**
 * 编辑器标签的拖动（docs/specs/ui/workbench-layout.md 输出 24 到 32）：手势和落点规则是工作台的，编辑器标签和工具视图一样靠 DOM 标记起拖（`data-panel-tab` 写标签键），插入位按 `TabStrip` 的标记量。
 * 放下不直接改布局：要先结算视图的输入、合并同一标签，再经 `editorPanelsKey` 改结构。
 */
export interface EditorTabDrag {
    /** 结构键里编辑器的部分（固定状态、多行设置）：起拖后它变了，整场取消。 */
    structure(): string;
    /**
     * 放下会怎样（docs/specs/workbench/editor.md 输出 49、55）：`move` 照布局层算的移动；`merge` 并到目标组已开着的同一标签，工作台把落点画成那一组的中央；
     * `refuse` 要结算的组有未裁决输入或写不出，工作台按被拒绝画；在它上面松手时工作台仍调 `drop`，编辑器在同一处拒绝并写提示。只读、不结算，拖动中每次判定都问，所以要便宜。
     */
    dropOutcome(tabId: string, action: LayoutDropAction): EditorTabDropOutcome;
    /** 拖影。 */
    ghost(tabId: string): {readonly label: string; readonly fileIcon: CatppuccinIcon | null; readonly icon?: string} | null;
    /** 标签写的名字与它的小字（“用钱说话”与“第 2 章”）；没有小字时 `detail` 为 null。 */
    title?(tabId: string): {readonly label: string; readonly detail: string | null} | null;
    /** `part` 是标签条的分区（固定、普通）：同一个位置可能分属两边。`keyboard`：键盘放下，手势会把焦点还给标签。结果说做成了没有；拒绝的提示由编辑器给。 */
    drop(tabId: string, action: LayoutDropAction, part: string | undefined, keyboard: boolean): Promise<boolean>;
    /** 整个浮动的编辑组停靠：逐个标签走同样的结算、合并与分区，中途被拒绝就停，剩下的留在窗里。 */
    dropPanel(panelId: string, action: LayoutDropAction, part: string | undefined, keyboard: boolean): Promise<boolean>;
    /** 在落点打开这些文件（资源树拖来的）：外缘、浮动是新组里的新标签，别的组已有同一文件不抢；遇到拒绝就停。 */
    openFiles(addresses: ReadonlyArray<string>, action: LayoutDropAction, part: string | undefined): Promise<boolean>;
}

/** 外壳交给编辑组的头的框架按钮。 */
export interface PanelFrameControl {
    readonly id: string;
    readonly icon: string;
    readonly label: string;
    run(): void;
}

/** 编辑器槽的内容（docs/specs/ui/workbench-layout.md“边界与兼容”）。 */
export interface EditorAreaParts {
    /** 区级的东西（关闭询问、标签的拖动）：无布局，外壳挂一次，属性见 `EditorAreaHostProps`。 */
    readonly host: Component;
    /** 一个标签的内容：编辑组每个标签一个，空的编辑组一个，属性 `panelId`、`tabId`（空的编辑组是 null）与 `context`。标签移到别的组时不重建，`panelId` 跟着变。 */
    readonly group: Component;
    /** 一个编辑组的头（标签条、标题动作、提示条）：画在外框里，属性 `panelId`、`draggingTab`（正被实时布局拖着、还在标签条里的标签键）、`leadingAction`（场景左栏收起时贴在标签条左端的展开钮）、`frameActions`（外壳的框架按钮，浮动窗的“回到停靠”）、`strip`（画不画标签条那一行；场景的主画布不画，提示条照样有）、`tabShown`（这个标签 id 列不列进标签条）。不给时没有头，内容占满这块面板。 */
    readonly head?: Component;
    /**
     * 一个编辑组里活动控件自己的标题按钮，画在没有头的地方（禅模式的顶条）：属性 `panelId`、`hidden`，插槽 `trigger`，事件
     * `update:hidden`、`update:open`，含义见编辑器控件合同的 `titleTool`。控件没有这个按钮时只画插槽，`menu` 为假。
     */
    readonly titleTool?: Component;
}

export interface EditorAreaHostProps {
    /** 挂上时交出标签的拖动，卸载时交 null。不交的话编辑器标签不起拖。 */
    readonly attachTabDrag: (drag: EditorTabDrag | null) => void;
}

/** 编辑器槽贡献的实现：外壳挂编辑器槽时才加载组件。 */
export interface EditorAreaImplementation {
    load(): Promise<EditorAreaParts>;
}

/** 无项目首页贡献的实现（`shared/home.ts`）：没有绑定项目的窗口渲染 `/` 时才加载组件；每次渲染经当前句柄取。 */
export interface WorkbenchHomeImplementation {
    load(): Promise<Component>;
}

/** 编辑组的组件经只读的 `context` 属性收到它。 */
export interface EditorAreaContext {
    /** 这个编辑组有效可见；别的面板最大化时为假（内容停放、不卸载）。 */
    readonly visible: Readonly<Ref<boolean>>;
    /** 沉浸写作：场景声明了 `focusEditor`（写作景）时为真，编辑组收起面包屑与格式工具条，只留标签与稿面。缺省按假。 */
    readonly focus?: Readonly<Ref<boolean>>;
    /** 场景的页边薄纸：这个场景没有时为 null，掀开着时 `open` 为假。由能让出页边的控件（Markdown）盖在稿面右缘。 */
    readonly marginSheet?: Readonly<Ref<MarginSheetSlot | null>>;
    /** 稿面右缘的归属：写作景里同时只开一样。缺省按没被占。 */
    readonly rightEdge?: RightEdge;
    /** 禅模式的稿纸怎么画；不在禅模式里是 null。控件要在它变的那一刻量位置：原样交下去，不要另包一层。 */
    readonly zen?: Readonly<Ref<ZenPageSettings | null>>;
}

/** 外壳交给稿纸的禅模式设定；与编辑器的 `EditorZen` 同形（编辑器依赖工作台，类型在这里再写一份）。 */
export interface ZenPageSettings {
    readonly paper: ZenPaper;
    readonly chars: LineChars | null;
    setWidth(patch: {readonly paper?: ZenPaper; readonly chars: LineChars | null}): void;
    readonly focusParagraph: boolean;
    readonly centerLine: boolean;
    readonly marksHidden: boolean;
    readonly lead: number;
}

/** 稿面右缘与场景里别的东西（右岛、薄纸、展开的搭子）共用：编辑器自己的批注页边从这里知道能不能画、要用时请它们让开。 */
export interface RightEdge {
    /** 此刻被占着：页边先不画，开关不动，占着的收起后照原样回来。 */
    readonly taken: Readonly<Ref<boolean>>;
    /** 收起占着右缘的东西。 */
    yield(): void;
}

/** 交给编辑器控件的一张页边薄纸；`component` 发 `close` 时调 `close()`。 */
export interface MarginSheetSlot {
    readonly component: Component;
    readonly open: boolean;
    close(): void;
}

/** 视图组件经只读的 `context` 属性收到它。 */
export interface ViewContext {
    readonly id: string;
    /** 视图代际：工作台每为这个视图创建一个新实例加一，工作台存活期内不复用。 */
    readonly generation: number;
    /** 有效可见；停放、收起与加载中都不算。 */
    readonly visible: Readonly<Ref<boolean>>;
    /** 视图在哪个具名面板；无名面板是 null（docs/specs/ui/workbench-layout.md“边界与兼容”）。 */
    readonly location: Readonly<Ref<ViewLocation | null>>;
    /**
     * 场景模式把这个视图升格成主舞台（Agent 景右栏里的视图，场景声明 `agentMode: "stage"`）时为真，回到 IDE 模式或换场景后为假。
     * 视图据此换成面向主舞台的缺省（消息视图停在 Bot 页）；没有场景的宿主（Lab）不给，按假。
     */
    readonly stage?: Readonly<Ref<boolean>>;
}
