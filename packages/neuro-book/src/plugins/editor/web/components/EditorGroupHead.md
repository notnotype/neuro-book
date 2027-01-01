---
标签: [state:inject]
别名: ["编辑组的头", "Editor Group Head"]
验证入口: EditorGroup
---

# EditorGroupHead

一个编辑组的头（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 34、53 到 58；[`ui/workbench-layout.md`](../../../../../../../docs/specs/ui/workbench-layout.md) 输出 21）：提示条、标签条、标题动作与标签的右键菜单。它和工具面板的头一样画在工作台的外框里，内容（[`EditorGroup`](EditorGroup.md)）从它下面开始，头高了内容立刻让开。它是宿主：按组 id 读编辑器区控制器，把用户动作交回控制器。

## 数据

```ts
type Props = {
    area: EditorArea;
    groupId: string;
    /** 页面标签的标题：页面此刻给的、标签上记着的、声明的，依次取（输出 33）；页面标签的未保存圆点也问它（输出 68），文件标签的圆点取文档的 dirty。缺省 null。 */
    pages?: EditorPageSource | null;
    /** 标签条右侧的标题动作（输出 34）：`group` 是这一组；预览里新拆出的组还没有，为 null；缺省 null。 */
    titleActions?: {group: string; model: (maxButtons: number) => TitleActionsModel; identity: string} | null;
    /** 标签的右键菜单（输出 57，`web/tab-menu.ts` 算好）；缺省 null，右键不出菜单。 */
    tabMenu?: {entries: (tabId: string) => ReadonlyArray<TabMenuEntry> | null; identity: (tabId: string) => string | null} | null;
    /** 多行标签（设置 `nbook.editor/wrapTabs`，输出 54），交给 `EditorTabBar`；缺省 false。 */
    wrapTabs?: boolean;
    /** 正被实时布局拖着、还在标签条里的标签（标签键）。 */
    draggingTab?: string | null;
    /** 场景模式左栏收起时，画在标签条最左端的轻盈展开按钮；无左栏或左栏展开着时为 null。 */
    leadingAction?: PanelFrameControl | null;
    /** 外壳的框架按钮（浮动窗的“回到停靠”），画在标题动作之后。 */
    frameActions?: ReadonlyArray<PanelFrameControl>;
    /** 是否处于场景模式（启用单栏 460/340px 逐级让位）；IDE 模式为 false，缺省 false。 */
    sceneMode?: boolean;
    /** 场景模式最右最上编辑组标签栏右端的场景动作（[`SceneActionStrip`](../../../../ui/menus/SceneActionStrip.md)）；缺省空数组。 */
    sceneActions?: ReadonlyArray<SceneActionItem>;
    /** Markdown 格式工具栏一键展开/收起按钮（`Aa`，复用 `TOGGLE_TOOLBAR_COMMAND`）；非 Markdown 或沉浸态为 null；编辑组很窄（不到约 214px）时隐藏，让位给标签条。 */
    toolbarToggle?: {readonly active: boolean; readonly label: string} | null;
    /** 活动控件自己的标题按钮（控件合同的 `titleTool`，输出 34），占 32px，画在标题动作前面，沉浸时也画；窄到放不下时收起。 */
    titleTool?: Component | null;
    /** 画不画标签条那一行；场景的主画布不画（ui/workbench-shell.md 输出 46），提示条照样有。缺省 true。 */
    strip?: boolean;
    /** 这个标签列不列进标签条：场景只列属于它的。不给时全都列。 */
    tabShown?: (tabId: string) => boolean;
};

type Emits = {
    /** 组里有焦点时按下 Ctrl+S、Ctrl+W、Ctrl+\：宿主执行保存、关闭、向右拆分的命令。 */
    (event: "intent", intent: "save" | "close" | "split-right"): void;
    /** 点了标题动作：交出它的 key，由宿主执行。 */
    (event: "title-action", key: string): void;
    /** 点了标签菜单的一项：交出被右击的标签 id 与项的 key，由宿主执行。 */
    (event: "tab-menu", tabId: string, key: string): void;
    /** 点了 Tab 栏右端的格式工具栏快捷开关（Aa）。 */
    (event: "toggle-toolbar"): void;
    /** 点了场景动作按钮：交出动作 id，由外壳执行。 */
    (event: "scene-action", id: string): void;
};
```

无 slots、expose；attrs 落在根上（`data-editor-group-head` 是组 id，活动组另有 `data-editor-group-head-active`）。标签条那一行写 `data-panel-strip`，是工作台的拖动量插入位的地方。

## 布局与状态

纵向：提示条（只有活动组，不收缩）、标签条固定一行 40px。标题动作在这一行的右侧，高 24px，与标签的文字同一条中线，不收缩；放几个按钮按这一行的宽度算，标签都按全名摆下之后余下的才给按钮（标签条的 `wants`），放不下的收进“⋯”。标题动作一直显示，不随鼠标与焦点出没；每个组都有自己的，按下时这一组先成为活动组。场景模式里最右且最上的编辑组在标题动作之后再接 `SceneActionStrip`（左侧一条 `1px × 13px` 细竖线，按钮高 `27px` 与标签文字中线对齐），并按单栏实测宽分三档让位（`W >= 460px` 完整、`340px <= W < 460px` 先收场景按钮文字只留图标、`W < 340px` 再把编辑器工具全部收进“⋯”而场景按钮仍留在外面作纯图标，确保至少 1 个活动标签看得全）；IDE 模式（`sceneMode: false`）零改动。多行时（`wrapTabs`）标签条一行到三行，组矮时先收它（至少一行，在自己里面纵向滚动）；标题动作、`Aa`、场景动作与外壳的按钮落在最后一行的右侧，不随标签滚动，不为所有标签的全名让位，只给标签条留一张最宽的标签与行首行尾。这一行没有自己的底，露出的是岛的底色（`--editor-tabs-surface`，表面画）。没有标签时标签条是空的一行。格式工具栏快捷开关（`Aa`）的悬停与激活态对 `background-color`、`color` 消费 `--motion-fast` 与 `--ease-layout` 过渡。

键位、焦点进出、主键按下换活动组和内容根一样接（`useEditorGroupRoot`）。

文字选择：标题动作不可选（见 nb-ui 开发规范的“文字能否选中”）。

## 不支持

不处理标签的拖动（工作台的手势，见 `EditorHost`）。不执行命令。不画正文。

## 实时布局

标签条读 `area.groups.shown`（画出来的组：拖动中可能是预览）；预览里新拆的组在已提交的组模型里没有，这时头只有标签条，没有标题动作；提示跟已提交的活动组。
