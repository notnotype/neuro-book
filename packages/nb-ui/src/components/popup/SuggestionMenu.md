---
标签: [state:local, state:inject, env:portal, env:timer]
---

# SuggestionMenu

`SuggestionMenu` 是输入时弹出的候选菜单：Composer 的 `@`、`/`、`$`，编辑器的斜杠菜单。它不抢焦点：光标留在输入处，上下键、回车、Tab、Escape 由宿主处理，宿主告诉它哪一项是当前项（`activeId`），它报告指针的选择与悬停。与 `QuickPick`（自带输入框的命令面板）和 `DropdownMenu`（点按钮打开、焦点进菜单）不同，它只是贴在输入处旁边的一张列表。

## 布局

外框是弹出列表共用的外框（`.nb-ui-popover-surface .nb-ui-menu-surface`），项是共用的一行（`.nb-ui-menu-item`，行高 `--menu-item-h`、字号 `--menu-item-font`，缺省取 `--text-sm`）：左侧图标、名称、右侧次要文字（`hint`，放不下时先截它）。整个菜单（跨组）有一项带图标时，没有图标的项也留出图标列，名称左边对齐。项可以带一张小图（`imageUrl`，例如表情补全），画在图标的位置：有一项带图时这一列放宽到 24px（行高不变），图按比例缩进去。行尾可以有一列状态图标（`status`：未初始化、正在初始化这类）：整个菜单有一项带状态时每行都留出这一列（一个图标宽），名称与次要文字的右缘对齐；进行中的画转圈。指针停在图标上显示状态的意思，读屏在名称与次要文字之后读出它。分组按输入顺序排列，有标题的组画一行分组标题；顶部可以放 `header` 插槽（标题或搜索框），底部在加载时有一行加载提示，都不随列表滚动。没有按键提示的页脚。

### 行的内容

项可以带第二行说明（`description`，名称下面一行次要色小字，选项用 `aria-describedby` 指向它，禁用项也有），带说明的行高度由两行撑开，没有说明的行仍是一档行高。行尾从左到右依次是：`hint`（次要文字，放不下时先截它）、键帽列（`activeHint`）、状态列（`status`）、勾（`checked`）；键帽列与状态列都是整个菜单有一项带才留位，每行的位置相同，名称与次要文字的右缘对齐。`activeHint`（例如 `↵`）只在当前行画成键帽，其它行留着空位；键帽不进读屏。需要整行自己画（时间栏候选的“记号块、引用、结果”）时用 `item-label` 插槽替换名称格，它拿到项与是否当前行；上下键连按时每行都要重算，插槽里的内容要轻。

列表在滚动视口里：项超过 8 个时截在第 9 项的中间，不超过时取自然高度；可滚动时显示悬浮滑块。

定位经 reka 的 Popover 原语（底下是 floating-ui），浮层传送到 `body`（`teleportTarget` 写明了就传送到那里）。外框不是对话框：Popover 写死的 `role="dialog"`、`aria-labelledby` 与 `tabindex` 在挂上后去掉，可访问的结构只有里面的 `listbox`。

- `anchor` 是元素（例如输入框外框）或虚拟锚点（例如光标的矩形）。打开期间每帧重新读一次锚点矩形，光标在同一个输入框里移动、输入框内滚动、窗口缩放时都跟得上；关闭或卸载后不再读。
- `side: "auto"`（缺省）时优先放在锚点下方；下方放不下 96px、上方更宽时翻到上方。`"top"`、`"bottom"` 固定方向、不翻转。
- 外框最高为这一侧的可用高度，最宽为可用宽度，左右夹进窗口（留 12px）；可用高度不足 96px 时照可用高度收矮，不越出窗口。
- 给了 `collisionBoundary` 时，上面几条里的“窗口”换成那块元素（多个时取交集）：翻转按它的上下沿判断，收矮、收窄与左右夹进也以它为界。锚点本身跑到边界外时菜单不替宿主把锚点拉回来。
- 没有声明为属性的 attrs（`class`、`data-*`、事件监听）落在外框上；外框的 `role`、`aria-labelledby`、`tabindex` 会被去掉（见上），写了也不保留。
- `matchAnchorWidth` 时宽度取锚点宽度与可用宽度的较小者，名称与次要文字截断；否则宽度随内容，介于 220px 与 420px 之间。

层级在 `ModalDialog` 或浮动窗口里跟随它们注入的层级，不在里面时取普通页面的浮层层级。

出现时用浮层共用的入场动效（`.nb-ui-popover-motion`）；关闭时立即消失、没有退场动画（`--enter-only`）：开关由 `anchor` 决定，关上时锚点与内容已经被宿主收走，没有可以淡出的东西。

## 交互

- 打开与关闭都不移动焦点；点外面不关闭，是否关闭由宿主决定。
- 内容在打开之后才挂上；页面上第一次打开还要先加载上游的内容分块，晚的不止一拍。要在打开后聚焦或量里面的元素时，盯着自己的模板 ref 出现（`watch`），不要数 `nextTick`。
- 在浮层里任何地方按下指针都不夺走输入处的焦点（项、行内插槽、内边距、标题、加载与空状态；`mousedown` 默认动作被阻止），只有 `header` 里能接收焦点的元素（例如搜索框）照常接收焦点与指针，可以点进搜索框移动光标。会抢焦点的控件（按钮、输入框）因此不能放进行内插槽，放 `header`。点击可用项发出 `select`；禁用项不发。
- 指针在可用项上真的移动时发出 `highlight`；键盘滚动让静止的指针底下换了一项时不发，高亮不会被鼠标抢走。
- `activeId` 那一项挂高亮（`data-highlighted`）、`aria-selected="true"`；`activeId` 变化时把它滚进视口（只滚这个列表）。`activeId` 不在当前可选项里时不挂高亮，宿主应清掉 `aria-activedescendant`。
- 每个可选项的 DOM id 是 `suggestionOptionId(id, index)`，`index` 是跨组累计、只数可选项的位置，与 `suggestionMenuOptions(groups)` 的下标相同；宿主的 `aria-activedescendant` 用同一个函数。列表本身的 id 是 `id`，宿主的 `aria-controls` 指向它。

## 数据

```ts
import type {SuggestionMenuAnchor, SuggestionMenuGroup, SuggestionMenuItem, SuggestionSide} from "./suggestion-menu";

type SuggestionMenuProps = {
    /** 分组与项；组按顺序渲染，不合并不重排；项的 id 在整个菜单里唯一 */
    groups: readonly SuggestionMenuGroup[];
    /** 当前项；null 时不挂高亮 */
    activeId: string | null;
    /** 锚点元素或虚拟锚点；缺省 null，为 null 时不显示 */
    anchor?: SuggestionMenuAnchor | null;
    /** 列表的 DOM id；缺省自动生成 */
    id?: string;
    /** 无障碍名称 */
    label?: string;
    /** 名字来源的元素 id，写成列表的 aria-labelledby；给了 label 时不用它 */
    labelledby?: string;
    /** 加载中：已有项照常显示，底部加一行加载提示；默认 false */
    loading?: boolean;
    loadingText?: string;
    /** 没有任何项、也不在加载时显示 */
    emptyText?: string;
    /** 默认 "auto" */
    side?: SuggestionSide;
    /** 宽度跟锚点；默认 false */
    matchAnchorWidth?: boolean;
    /** 与锚点的间距（px）；默认 6 */
    sideOffset?: number;
    /** 传送目标（CSS 选择器）；缺省 body */
    teleportTarget?: string;
    /** 避让与收矮的边界；缺省 null（视口） */
    collisionBoundary?: Element | readonly Element[] | null;
};

type SuggestionMenuItem = {
    id: string;
    label: string;
    iconClass?: string;
    /** 一张小图（例如表情），画在图标的位置 */
    imageUrl?: string;
    /** 右侧次要文字：快捷键、路径或一句说明 */
    hint?: string;
    /** 名称下面的第二行说明（次要色）；选项用 aria-describedby 指向它 */
    description?: string;
    /** 只在当前（高亮）行的行尾画成键帽的提示，如 "↵"；有一项带它，每行都留出这一列；键帽读屏不读 */
    activeHint?: string;
    disabled?: boolean;
    /** 当前值：行尾画一个勾（SearchSelect 用它标出已选项）；与高亮无关 */
    checked?: boolean;
    /** 行尾的状态图标；同一个菜单有一项带它时每行都留出这一列 */
    status?: SuggestionMenuStatus;
};

type SuggestionMenuStatus = {
    /** 意思：悬停提示与读屏都用它 */
    label: string;
    /** Iconify 类名；busy 时不用 */
    iconClass?: string;
    /** 进行中：画转圈代替图标 */
    busy?: boolean;
    /** 缺省 neutral（次要色） */
    tone?: "neutral" | "warning" | "danger";
};

type SuggestionMenuGroup = {
    id: string;
    /** 分组标题；缺省不画标题行 */
    label?: string;
    items: readonly SuggestionMenuItem[];
};

type SuggestionMenuEmits = {
    /** 点击了一个可用项 */
    (event: "select", id: string): void;
    /** 指针在一个可用项上真的移动了 */
    (event: "highlight", id: string): void;
};

type SuggestionMenuSlots = {
    /** 列表上方的固定区：标题或搜索框，可以接收焦点 */
    header?: () => unknown;
    /** 替换名称格；active 是这一项当前是不是高亮项；里面不放会抢焦点的控件 */
    "item-label"?: (props: {item: SuggestionMenuItem; active: boolean}) => unknown;
};

type SuggestionMenuExpose = {
    /** 节点是否在浮层里；浮层传送出去了，不在宿主的 DOM 里，宿主判断失焦时要把它算进去 */
    contains(node: Node | null): boolean;
};

/** 第 index 个可选项的 DOM id */
function suggestionOptionId(menuId: string, index: number): string;
/** 按显示顺序排开的可选项（不含禁用项） */
function suggestionMenuOptions(groups: readonly SuggestionMenuGroup[]): SuggestionMenuItem[];
```

## 状态

- 有项：按分组显示，`activeId` 那一项高亮。
- 加载中：已有项照常显示，底部一行 `loadingText` 与转圈；没有项时只显示这一行。
- 没有结果：没有任何项、也不在加载时显示 `emptyText`。
- 禁用项：降透明度，不发 `select` 与 `highlight`，没有选项 id。

## 状态与环境

- `state:local`：滚动视口的截断高度、滑块几何与拖动状态，以及 `side: "auto"` 时这一刻放在哪一侧。
- `state:inject`：读取 `ModalDialog` 注入的浮层层级。
- `env:portal`：浮层经 reka 的 `PopoverPortal` 传送到 `body` 或 `teleportTarget`，并登记为浮层层（模态 `ModalDialog` 里也能接收指针；Escape 与外部点击不由它关闭）。
- `env:timer`：打开期间每帧读一次锚点矩形（floating-ui 的逐帧更新，以及 `"auto"` 时选择上下哪一侧）；关闭或卸载时停止。

## 不支持

- 不处理键盘：上下键、回车、Tab、Escape 由宿主在输入处处理。
- 不过滤、不排序候选，也不决定什么时候打开。
