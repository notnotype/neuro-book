---
标签: [state:local]
别名: ["叠页标签", "Tab Stack"]
---

# TabStack

编辑组的标签栏（[`workbench/editor.md`](../../../../docs/specs/workbench/editor.md) 输出 75 到 77）：标签是一叠纸，固定一行，从不横向滚动也不折行，放不下的收进左右两摞。怎么摆是纯计算（[`tab-stack.ts`](../tab-stack.ts)），组件量字宽与行宽、画出来、接动效。工具面板的标签用 [`TabStrip`](TabStrip.md)；两者的 DOM 标记、键盘与事件相同，宿主的拖动（`tab-strip-geometry.ts`）两种都认。

## 布局

根高 40px，标签从 7px 处开始、高 33px，正好到底边，下面由宿主放正文那张纸（`--panel-surface`），同色、没有缝。标签绝对定位，位置写 `transform`，宽度写 `width`。

- **占多宽**：名字的字宽加图标与关闭的一格，至多 320px。字宽按加粗后的量，选中变粗时别的标签不挪。换主题、换界面字体后重量。
- **放不下**：先让没选中的收窄；还放不下，离选中最远的收进两侧的摞（`[data-tab-pile]`，写着张数，点开是名单，一行写名字与同名提示，悬停提示同标签）。收进去的外框还在 DOM 里，带 `data-tab-tucked`，`visibility: hidden`，Tab 键与读屏走不到。
- **收窄的名字**：指针停 240ms 后展开成全宽，盖在邻居上面；指针离开收回。指着关闭按钮不展开，免得按钮从指针下面跑开。

## 数据

```ts
type TabStackTab = {
    /** 写到 `data-panel-tab`，事件原样带回。 */
    id: string;
    /** 名字：按它的字宽占位，也是摞里名单的文字。 */
    title: string;
    /** 名字后面的小字，一起算进宽度。 */
    hint?: string;
    /** `tab` 插槽里有没有图标；缺省有。 */
    icon?: boolean;
    /** 摞的名单里的图标类。 */
    iconClass?: string;
    /** 写到 `data-tab-partition`：拖动时分区之间不能互插。 */
    partition?: string;
    tooltip?: string;
    /** 收窄之后仍给 `action` 留位置；缺省让给名字。 */
    keepsAction?: boolean;
    /** 写到 `role="tab"` 的按钮上。 */
    attrs?: Readonly<Record<string, string>>;
};

type Props = {
    /** 受控，必填。 */
    items: ReadonlyArray<TabStackTab>;
    /** 受控，必填。 */
    active: string | null;
    /** `tablist` 的名称，必填。 */
    label: string;
    /** 一摞的名称与提示，必填；`rest` 是只露面一张时的那一摞。 */
    pileLabel: (side: "before" | "after" | "rest", count: number) => string;
    /** 当前组：选中的标签加粗；缺省 true。 */
    current?: boolean;
    /** 标签的可访问描述：怎么拿起拖动；缺省不写。 */
    dragHint?: string;
    /** 正被拖着的标签：留着位置、看不见，宿主让它跟手；缺省 null。 */
    placeholder?: string | null;
};

type Emits = {
    (event: "activate", id: string): void;
    (event: "reorder", id: string, delta: -1 | 1): void;
    (event: "close", id: string): void;
    (event: "keep", id: string): void;
    /** 坐标是视口坐标；键盘打开时是标签左下角。 */
    (event: "context-menu", id: string, at: {x: number; y: number}): void;
    /** 全部标签按全名摆要多宽（像素，含行首行尾）：挂上时与变化时给，宿主据此决定同一行里别的东西让不让。宽度冻着与拖动途中只增不减。 */
    (event: "wants", width: number): void;
};

type Slots = {
    /** 按钮里的内容：16px 图标、名字、提示。 */
    tab(props: {item: TabStackTab; active: boolean}): unknown;
    /** 按钮之后的 24px 一格。用指针关闭时叫 `close`，不要自己发事件：它同时记下指针下面是哪一张。 */
    action?(props: {item: TabStackTab; active: boolean; close: () => void}): unknown;
};

type Exposed = {focusTab(id: string): void};
```

attrs 落在根上。颜色取 `--editor-tab-sheet`、`--editor-tab-sheet-hover`、`--editor-tab-sheet-press`、`--editor-tab-rim`（后面的纸）与 `--panel-surface`（选中的那张）。

## 交互

- 点标签发 `activate`，双击发 `keep`，Delete 与中键发 `close`，Alt+←、→ 发 `reorder`，右键、Shift+F10、菜单键发 `context-menu`。
- ←、→ 在全部标签里循环并激活，Home、End 到首尾；收在摞里的等它露面后拿焦点。
- 从摞的名单里选一项等于激活它，它换到露面的位置上。
- **连续关闭**：用指针关掉一张后宽度冻住（根上 `data-tab-stack-held`），补上来的那张右边对齐刚关掉的那张，关闭按钮留在指针下面。指针离开标签栏或按任意键才重新摆匀。宿主可能先问要不要保存，所以等标签真的离开 `items` 才冻。

文字选择：整条不可选（见 nb-ui 开发规范的“文字能否选中”）。

## 状态

没有标签时是空的一行。没有加载、错误状态。过渡（[设计语言](../../../nb-ui/docs/design-language.md#状态切换总表)）：

- **换活动标签**：新的那张从下面抽上来，旧的变回后面的纸，位置与宽度同时让开，`--motion-move`、`--ease-layout`。都是 CSS 过渡，中途换主意从此刻的样子折返。
- **新标签**升上来；**关掉的**在这一次渲染里就离开，另留一个没有标记的影子沉下去（180ms），读标签条的人不会多数到一张；别的滑过来补位。
- **直接到位**：第一次摆出来、跟着窗口与栏宽变化时（根上 `data-tab-stack-still`）。
- **减弱动效**：位移都直接到位，新标签淡入。

## 不支持

不处理拖动，不开右键菜单，不关标签。摞上写着 `data-no-drag-start`：从它起不了拖动，但它算标签条的一部分，宿主要让标签能放在它上面（窄的一行里，标签并进来时摞会出现在静止的指针下面）。不支持触摸展开收窄的名字：触摸时点它就是激活。
