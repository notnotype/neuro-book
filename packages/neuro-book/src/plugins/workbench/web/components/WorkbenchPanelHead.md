---
标签: []
别名: ["面板头", "Panel Head"]
---

# WorkbenchPanelHead

一棵树的布局里工具面板的头（[`ui/workbench-layout.md`](../../../../../../../docs/specs/ui/workbench-layout.md) 输出 20）：一行，顺序是标签带（只写标题时只有当前视图的标题）、当前视图的动作、框架按钮。右栏与面板有多个视图时靠它切视图，侧栏靠活动栏。标签的接参按统一标签条的形状（提案第 5 节 `TabStripProps`），换成统一标签条时不改调用方（w00026 t16）。

## 布局

侧栏里独占一栏的一节与右栏最上面一节高 46px（岛的顶行，文字中线与标签、活动栏第一个图标对齐），侧栏里上下叠着的几节都是 36px、收起后也是，右栏顶上出现 36px 第一层区域切换栏时右栏最上面一节退为 34px 第二层内头，下面的节高 32px；高度由表面写在 `--workbench-panel-head-height` 上，组件只读它。普通工具头没有底纹也没有底线，靠岛的底色与留白分开；侧栏里叠着的几节之间画一条左右内缩的 1px 细线（`--workbench-head-divider`，由表面给）。标题与标签使用 `--text-sm` 与 `--weight-strong`（600）加粗；有展开标记的分节头用标题字体（`--font-display`）、`--text-sm` 加粗，几节的标题同一个写法；视图自己送进来的标题在侧栏里从 `--workbench-head-title-font` 取同一个字体，视图接管、标题靠左的头缺省不画底边线，白纸面板（对话、外部 Agent）由表面写 `--workbench-head-divider` 要这条线。标签带占框架按钮和动作之外的全部宽度，放不下时逐级让位、不横向滚动：完整标题，每个标签最宽 96px，选中的保留标题其余只留图标，放不下的收进末尾的“更多 N”；这一段来自 nb-workbench-layout `TabStrip` 的 `adapt`，外观在这里写。动作与框架按钮不让位。`390×844` 由 w00026 t11 的手机呈现决定，不在这里变。

能收成标题行时（`fold`，[`ui/workbench-layout.md`](../../../../../../../docs/specs/ui/workbench-layout.md) 输出 20）标题前有展开标记：向右的 chevron，展开时转 90 度，和资源管理器树的展开箭头同一种画法与时长，小一号（12px，在 14px 的格子里居中）；标记与树第一层的箭头、标题与树第一层的文字左缘对齐（标记再往里 9px、和标题隔 5px）。收着时头带 `data-collapsed`。没有 `fold` 的头不画标记：岛顶行的标题从标记的那条竖线起（表面给 `--workbench-title-inset`），别处从左内边距起。

活动视图接管标题区时（`viewHead`，[`workbench/views.md`](../../../../../../../docs/specs/workbench/views.md) 输出 19）整行改成三列：左列是视图的位置；中列是标题按钮，里面一格是视图的位置；右列是视图的位置、当前视图的动作、框架按钮。两侧至少放得下自己的内容并平分剩下的宽度，所以标题按整行居中；两侧放不下时标题截断，两侧不让。

`viewHead.align` 为 `"start"` 时标题靠左：头自身声明为 `inline-size` 容器，左列空着就不占位、有内容时允许按头宽收缩（`min-width: 0`）避免把右端视图按钮顶出裁切，标题与紧随其后的位置（`afterTitle`，`data-panel-head-after`，不在标题按钮里，可放“聊天 | 委托单”等切换控件）连成一组，右列推到行尾。标题显式标为读屏专用（`data-panel-title-sr`）且 `afterTitle` 非空时，标题槽平时不占左端视觉空宽与间距，键盘可见聚焦时浮出实色带阴影标题胶囊并解除内部 `.sr-only` 裁切，让后续切换控件左缘对齐下方内容并在最窄宽度下留出完整空间。没有向 `afterTitle` 送内容时标题照旧占满中间，保留空白处可拖。点标题在未声明弹出层时按普通标题的规则走，没有悬停底色。在支持悬停的设备上，非按下态的随鼠标框架按钮脱离常规流、浮在右端视图按钮（如“⋯”）紧左侧淡入：静止态下“⋯”贴着面板最右缘不留空洞，悬停或键盘聚焦时框架按钮出现也不推动标题、切换控件或“⋯”。标题那一组与右端之间放不下框架按钮时不画它们（`frameFits`，按画出来的宽度量），仍在标题的右键菜单里；有按下的（最大化着的还原）时一直画。

右端按钮一组的宽度写在头的 `--view-head-end-width` 上，视图送进来的查找框据此只盖住标题、不压按钮。视图收着时送进右端的入口带 `data-head-strip`：这时头是一条内缩的纸边（36px 的行里 32px 高），展开箭头、标题与入口都在上面。

`viewHead.align` 为 `"end"` 时标题照普通头画（声明标题、计数、展开标记，整行是开关，没有底线），只在右列给视图一格（`data-panel-head-end`），交出的 `start`、`title` 是 null；头是 `inline-size` 容器，这一格是定位元素，视图送进来的搜索框能按头宽盖住整行。收着时这一格不画。`titleInEntry` 时照样给，`handle` 是 null。框架按钮同 `"start"`，浮在这一格左侧。

## 交互

- 点标签、方向键、Home、End 发 `activate`，Alt 加方向键发 `reorder`。选中的标签是 Tab 停靠点，其余靠方向键。
- 标签的右键或菜单键发 `context-menu`（“移动到”由宿主开）。不是标签的地方右键不处理，留给浏览器。
- 框架按钮点了发 `action`；不可用时禁用，悬停提示是原因。框架按钮里没有“收起”，收起是标题行的事。
- 动作区带 `data-hover-actions`，框架按钮的容器带 `data-hover-actions="frame"`，两者随鼠标显示的范围由宿主给（`hover-actions.css`）；框架按钮里有按下的（最大化着的还原）时这一组一直显示；动作区里按下的切换按钮（`aria-pressed="true"`）也一直显示，同组没按下的照旧随鼠标。收着时悬停范围就是这一行（头带 `data-hover-actions-scope`），展开着时是整张卡片（宿主写）。动作区带 `data-nb-agent-reveal` 时不论悬停都显示（Agent 高亮里面的按钮时由引导写上，[`workbench/views.md`](../../../../../../../docs/specs/workbench/views.md) 输出 25）。视图的标题按钮与叠成标签时视图的标签带稳定名 `workbench.view` 加视图 id（`data-nb-target`、`data-nb-key`，[`agent/page-agent.md`](../../../../../../../docs/specs/agent/page-agent.md) 输出 6），编辑器页这类标签没有。
- 有 `fold` 时整行是开关：标题按钮铺满标题这一格，标记在按钮里，按钮带 `aria-expanded` 与 `aria-controls`（内容 region 的 id）；点它先把焦点放到按钮上再发 `activate`，切换由宿主做（展开着收起，收着展开）。Enter 是按钮的点击；空格先交给键盘拖动。
- `titleOnly`（侧栏这一列，别的工具面板只有一个标签时；由外壳按已提交的文档算）时只有活动标签的标题：一个可聚焦的按钮，点了发 `activate`（面板收着时宿主展开），是这个视图的拖动源，名称是标题，`dragHint` 写在描述里。内容区的名称不指向这个按钮，指向一个带 `hidden` 的元素，写活动标签的标题（id 由 `panelTitleDomId` 算）。
- `titleInEntry`（底部面板并成一行时，入口条的入口写着标题，Spec 输出 47）：不画标题按钮，头里只有视图动作与框架按钮；隐藏的标题元素照旧在。拖动、右键与“焦点落到标题”由宿主交给那个入口。
- 接管标题区时有 `fold`：展开标记是左列最前面一个单独的按钮（`data-panel-fold`，名称是 `foldLabel`，带 `aria-expanded`），点了发 `toggle-fold`；它算进两侧等宽，标题照旧居中。标题按钮照旧是视图的弹层开关。
- **自绘头**（`ownHead`，[`workbench/views.md`](../../../../../../../docs/specs/workbench/views.md) 输出 19 的“自绘头”，只写标题时才起作用，优先于 `viewHead`）：头不占一行，画成盖在内容顶上、高 `ownHead.band` 的一条（`position: absolute`，宿主把它放在这块窗的内容里、视图之前，层级压在视图之上），本身不接指针，指针穿过它落到视图画的头上；只有右端的视图动作与框架按钮接指针，竖直居中在这一条里。没有标签带、展开标记，不交标题区的位置。标题按钮（id、`data-panel-tab`、拖动描述、点击与右键都不变，名称是视图标题）在左上角，平时透明、不接指针，键盘聚焦（`:focus-visible`）时淡入：程序把焦点还给它（点了“浮动”、关了“移动到”）时不冒出来压住视图的头；用透明度不用 `display:none`，F6 与“焦点落到标题”要落得上。这一条自己是悬停范围（`data-hover-actions-scope`），指针或焦点在这块窗的内容上时宿主给 `actionsShown`，写 `data-hover-actions-active`。右端按钮一组的宽度加上到右缘的内边距与一个间距经 `own-head-inset` 交给宿主（量 `useLayoutExtent`；动作透明时也占位，只在动作增减时变）。头上写 `data-own-head`。
- 接管标题区时，标题按钮仍是这个组件画的：id、`data-panel-tab`、拖动描述、点击与右键都不变，名称是视图送进来的文字。`viewHead.popup` 不为 null 时按钮带 `aria-haspopup="dialog"` 与 `aria-expanded`。左列与右列视图的那一格带 `data-no-drag`，视图把可交互的东西放这里，不放进按钮。三个位置连同按钮经 `head-slots` 交出去；`viewHead.key` 变了（实例换代）就换一组新元素再交一次，不再接管或组件卸载时交 null。
- 面板头的空白处不起拖：整块面板不能拖（输出 24）。

## 数据

```ts
type PanelHeadTab = {
    /** 标签键，事件原样带回。 */
    id: string;
    /** 已按当前语言取好。 */
    label: string;
    /** nb-ui 图标 class。 */
    icon: string;
};

type PanelFrameAction = {
    /** 宿主的动作 id（产品里是命令 id），`action` 事件原样带回。 */
    id: string;
    /** 可访问名称与悬停提示。 */
    label: string;
    icon: string;
    /** 不可用时禁用按钮。 */
    disabled: boolean;
    /** 不可用的原因，作为悬停提示；可用时不给。 */
    reason?: string;
    /** 切换类按钮是否开着（最大化），写到 `aria-pressed`；不是切换类时不给。按下的框架按钮一直显示（不随悬停隐藏）。 */
    pressed?: boolean;
};

type Props = {
    /** 正被实时布局拖着、还在标签条里的标签：留着盒子、看不见。 */
    draggingTab?: string | null;
    /** 面板 id，写到 `data-panel-head`、`data-panel-band`、`data-panel-strip`。必填。 */
    panelId: string;
    /** 标签带的可访问名称；没有标签时显示它。必填。 */
    label: string;
    /** 必填，受控。 */
    tabs: ReadonlyArray<PanelHeadTab>;
    /** 活动标签键，受控。必填。 */
    active: string | null;
    /** “更多”的文字。必填。 */
    moreLabel: string;
    /** 标签与内容互相引用的 DOM id 前缀；默认 "workbench-panel"。 */
    idPrefix?: string;
    /** 标签的可访问描述；默认不写。 */
    dragHint?: string;
    /** 不画标签带，只写活动标签的标题；默认 false。没有活动标签时同没有标签。 */
    titleOnly?: boolean;
    /** 标题写在入口条的入口上：不画标题按钮，隐藏的标题照旧；默认 false。 */
    titleInEntry?: boolean;
    /** 框架按钮，按给定顺序排；默认无。 */
    frameActions?: ReadonlyArray<PanelFrameAction>;
    /** 框架按钮一直显示，不随鼠标（场景里按需打开的右岛）；默认 false。 */
    frameShown?: boolean;
    /** 只写标题时活动视图接管了标题区；默认 null。不是 `titleOnly` 或没有活动标签时不起作用。 */
    viewHead?: PanelViewHead | null;
    /** 这块面板在这里能收成标题行（宿主按已提交的文档、没有最大化时给）；默认 null，不画标记。 */
    fold?: {collapsed: boolean} | null;
    /** 接管标题区时单独的展开标记的名称（“展开 X”“收起 X”）；默认空。 */
    foldLabel?: string;
    /** 视图自绘头：盖在内容顶上那一条的高度（CSS px）。默认 null。 */
    ownHead?: {band: number} | null;
    /** 自绘头时右端的按钮该不该显示（指针或焦点在这块窗的内容上，宿主算）。默认 false。 */
    actionsShown?: boolean;
};

type PanelViewHead = {
    /** 视图实例的身份（视图 id 加代际）：变了就换一组新的位置。 */
    key: string;
    /** 标题按钮弹出的东西开着没有；null 是不弹出东西。 */
    popup: {expanded: boolean} | null;
    /** `"start"`：标题靠左；`"end"`：标题照普通头，只交出右端；不给是三列、标题按整行居中。 */
    align?: "start" | "end";
};

/** 交给视图的位置，都是这个组件渲染的元素。 */
type PanelHeadSlots = {start: HTMLElement | null; title: HTMLElement | null; afterTitle?: HTMLElement; end: HTMLElement; handle: HTMLElement | null};

type Emits = {
    (event: "activate", id: string): void;
    (event: "reorder", id: string, delta: -1 | 1): void;
    (event: "action", id: string): void;
    /** 坐标是视口坐标；菜单键时是标签左下角。 */
    (event: "context-menu", id: string, at: {x: number; y: number}): void;
    /** 接管标题区时几个位置画出来了（或换了一组），不再接管、卸载时是 null；在渲染完成之后发。 */
    (event: "head-slots", slots: PanelHeadSlots | null): void;
    /** 接管标题区时点了单独的展开标记。 */
    (event: "toggle-fold"): void;
    /** 自绘头时右端按钮一组连同到右缘的留白占多宽（CSS px）。 */
    (event: "own-head-inset", width: number): void;
};

type Slots = {
    /** 当前视图的动作。不给时没有这一段。 */
    actions?(): unknown;
    /** 场景模式主舞台（如 Agent 景）头栏最右端流式承接的场景动作，常显且不随鼠标淡出。不给时没有这一段。 */
    "scene-actions"?(): unknown;
};
```

没有 expose；attrs 落在根 `<header>` 上。

## 状态

没有标签时显示 `label`（打开前的短暂状态；具名面板拖空后隐藏，无名面板拖空后移除）。展开与收起态的背景色、文字色与图标色切换使用 `--motion-fast` 与 `--ease-layout` 过渡，展开箭头旋转使用 `--motion-move` 与 `--ease-layout`。换标签时下划线从旧标签滑到新标签（`TabStrip` 的选中块）。框架按钮不可用见“交互”。没有加载、错误状态。

## 不支持

不处理拖动（只写 `data-panel-head`、`data-panel-tab` 标记），不开菜单，不执行命令，不读写任何状态。不往交出去的位置里写内容，也不知道视图送进来的是什么；面板收着时按标题只展开、不开视图的列表，由宿主判断。
