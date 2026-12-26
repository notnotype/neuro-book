---
标签: [state:local]
别名: ["标签条", "Tab Strip"]
---

# TabStrip

工具面板与编辑组共用的标签条（[`ui/workbench-layout.md`](../../../../docs/specs/ui/workbench-layout.md) 输出 19、20）：`tablist` 语义、方向键、Home、End、Alt 加方向键换序、菜单键、多行的纵向导航、分区、放不下时的逐级让位都只写在这里。拖动不在这里：拖动手势由宿主的会话做，标签条只写 `data-panel-tab` 这些标记，插入位由 [`resolveTabStripInsertion`](tab-strip-geometry.ts) 量。宿主在条里排序、被拖的标签自己跟手时，拿起时用 `measureTabStrip(strip, 被拖的标签)` 量一份（摘掉它，后面的标签补上它的空位，量到的矩形在 `excludedRect`），每次判定用 `tabStripInsertionIn(那一份, 指针, {width, grab})`：判定点是那个标签的左沿（抓住的点在指针下、夹在行里），盖过邻居一半邻居就让开，和抓在哪一点无关。

它只有结构必需的样式，外观归宿主，用 `:deep` 写。下面“外观钩子”是公开合同，改它们算改接口。

## 布局

根是一行：标签区占满，`adapt` 时后面可能跟“更多”。标签区里每个分区一行（`[data-tab-row]`），每个标签一个 `.nb-tab-frame`，里面是 `role="tab"` 的按钮（`.nb-tab`）和 `action` 插槽。

- `overflow="scroll"`：一行，放不下时这一行横向滚动。竖着的滚轮在这里横着滚，滚到头就放给外面。
- 横滚的那一行，左边或右边还有没露出来的标签时带 `data-scroll-start`、`data-scroll-end`，宿主据此画渐隐；滚到活动标签时按 `scroll-padding-inline` 让开渐隐。
- 几个 `scroll` 分区可以由宿主用样式并排（`.nb-tab-strip__list` 改成横排），例如固定标签停在左边、普通标签自己滚；标签区让横滚时整排一起滚，两个标记写在标签区上。
- `widthOf`：宿主自己算每个标签的宽度。`trailing` 插槽在标签区后面，不跟着滚。
- `overflow="wrap"`：一行放不下时折行。标签区的高度上限由宿主写（`.nb-tab-strip__list`），超了宿主让它纵向滚动。
- `partitions`：每个分区一行，各自按 `layout`。`overflow` 不再起作用。
- `partitions` 加 `flow`：几个分区接着排、一起折行，不各占一行（例如固定标签排在最前，普通标签跟在后面）。根写 `data-tab-flow`；分区的元素还在，盒子不占位（`display: contents`），行首行尾的留白由宿主写在标签区上。两个分区同在一行时，插入位的分界是后一个分区第一个标签的左缘。
- `overflow="adapt"`：放不下时逐级让位，不滚动：完整标题，每个标签最宽 `maxItemWidth`，选中的保留标题其余只留图标，放不下的收进末尾的“更多 N”。选中的始终带标题。`adapt` 只用缺省内容（图标加标题），不和 `tab` 插槽、`partitions` 一起用：测量层要量同款的盒子，渲染插槽会多一份实例。

活动标签换了、标签区的大小变了（分屏、拖窄、变矮）就滚到完整可见（只动标签条自己的滚动）；别的时候不动用户滚到的位置。

## 交互

- 点标签发 `activate`，双击发 `keep`。
- ←、→ 在全部标签里循环并激活，Home、End 到首尾，焦点跟到新标签；多行时 ↑、↓ 到上一行或下一行里水平位置最近的标签。收在“更多”里的标签也走得到，它会换出来。
- Alt+←、→ 发 `reorder`，Delete 与中键发 `close`，右键、Shift+F10、菜单键发 `context-menu`。宿主不要这些事件时不接就是。
- 选中的标签是 Tab 停靠点，没有选中时是第一个。`action` 插槽里的按钮宿主写 `tabindex="-1"`。

文字选择：标签条整条不可选（见 nb-ui 开发规范的“文字能否选中”）。

## 数据

```ts
type TabStripItem = {
    /** 写到 `data-panel-tab`，事件原样带回。 */
    id: string;
    /** 缺省内容、“更多”菜单与只留图标时的可访问名称。 */
    title: string;
    /** 属于哪个分区，写到 `data-tab-partition`；缺省第一个。 */
    partition?: string;
    /** 缺省内容的图标；`adapt` 的“只留图标”看它。 */
    iconClass?: string;
    /** 悬停提示；缺省截断时是 `title`。 */
    tooltip?: string;
    /** 写到按钮上的属性（标记、`aria-*`）。 */
    attrs?: Readonly<Record<string, string>>;
};

type Props = {
    /** 受控，必填。 */
    items: ReadonlyArray<TabStripItem>;
    /** 活动标签，受控，必填。 */
    active: string | null;
    /** `tablist` 的名称，必填。 */
    label: string;
    /** 分区，按给定顺序一行一个；缺省一个分区。 */
    partitions?: ReadonlyArray<{id: string; layout: "scroll" | "wrap"}>;
    /** 几个分区接着排、一起折行，各自的 `layout` 不起作用；缺省 false。 */
    flow?: boolean;
    /** 缺省 "scroll"。 */
    overflow?: "scroll" | "wrap" | "adapt";
    /** 这个标签留着盒子、看不见（`aria-hidden`）：它正被拖着，跟手的是拖影。宿主在条里排序时会把它显示出来、写 `translate` 让它自己跟手，所以它不参与换位过渡。 */
    placeholder?: string | null;
    /** 标签增减、换序的动效，见“状态”；缺省关。 */
    animateMoves?: boolean;
    /** `adapt` 的截断宽度；缺省 96。 */
    maxItemWidth?: number;
    /** `adapt` 的“更多”文字；缺省空。 */
    moreLabel?: string;
    /** “更多”按钮的图标类：要在宿主的样式引擎里，所以由宿主给；缺省没有。 */
    moreIconClass?: string;
    /** 标签的可访问描述：怎么拿起拖动；缺省不写。 */
    dragHint?: string;
    /** 标签元素的 DOM id：内容用它写 `aria-labelledby`。 */
    tabIdOf?: (id: string) => string;
    /** 标签控制的内容的 DOM id，写到 `aria-controls`。 */
    panelIdOf?: (id: string) => string;
    /** 宿主自己算每个标签多宽（像素，含 `action`）；不给的按内容。 */
    widthOf?: (id: string) => number | undefined;
};

type Emits = {
    (event: "activate", id: string): void;
    (event: "reorder", id: string, delta: -1 | 1): void;
    (event: "close", id: string): void;
    (event: "keep", id: string): void;
    /** 坐标是视口坐标；键盘打开时是标签左下角。 */
    (event: "context-menu", id: string, at: {x: number; y: number}): void;
    /** 指针进了、离开了整条标签条（含 `trailing`）。 */
    (event: "hover", inside: boolean): void;
};

type Slots = {
    /** 按钮里的内容；缺省图标加标题。 */
    tab?(props: {item: TabStripItem; active: boolean}): unknown;
    /** 按钮之后的东西（关闭、图钉）：按钮不能嵌按钮。 */
    action?(props: {item: TabStripItem; active: boolean}): unknown;
    /** 标签区后面、不跟着滚的东西。 */
    trailing?(): unknown;
};

/** `reveal`：把这个标签滚到完整可见。 */
type Exposed = {focusTab(id: string): void; reveal(id: string): void};
```

attrs 落在根上。

## 外观钩子

| 钩子 | 是什么 |
|---|---|
| `[data-tab-strip]` | 根 |
| `.nb-tab-strip__list` | 标签区（`role="tablist"`），上限高度与纵向滚动写在这里 |
| `data-scroll-start`、`data-scroll-end` | 横滚的那一段（一行，或整个标签区）左边、右边还有没露出来的标签 |
| `[data-tab-row]`、`[data-layout]` | 一行；`data-tab-row-partition` 是它的分区 |
| `.nb-tab-frame`、`.is-active` | 一个标签的外框 |
| `.nb-tab-frame--placeholder` | `placeholder` 那个标签：看不见、留着位置。宿主在条里排序时让它显示出来跟着指针（写 `visibility` 与 `translate`），它会盖在邻居上，宿主给它不透明的底 |
| `.nb-tab-marker` | 选中块：只在活动标签的外框里，铺满外框，画在这一行所有标签的文字下面。底色或下划线写在它上面，换标签时才会滑过去；写在外框上的底不滑 |
| `.nb-tab` | 按钮；测量层也用它，所以字号、内边距、间距写在它上面才量得准 |
| `.nb-tab__icon`、`.nb-tab__title`、`.nb-tab--more`、`.nb-tab__chevron` | 缺省内容与“更多” |
| `[data-tabs-level]`、`[data-tabs-more]` | 当前让位档、“更多”按钮 |

## 状态

没有标签时是空的一行。没有加载、错误状态。

状态之间的过渡（[设计语言](../../../nb-ui/docs/design-language.md#状态切换总表)）：

- **换活动标签**：选中块从旧标签滑到新标签，`transform` 与 `width`，`--motion-move`、`--ease-layout`；滑到一半又换了一个时从半路接着滑。两个标签不在同一行、原来没有活动标签、有标签正被拖着时直接到位。
- **标签增减、换序**（`animateMoves`）：别的标签滑到新位置（`transform`，`--motion-move`、`--ease-layout`），折到别的行的直接到位；新标签淡入（`--motion-base`），条里原来没有标签时不淡入（那是恢复上次的标签）。关掉的标签在这一次渲染里就离开，不留退场：它是下一步量标签条、读标签个数的依据。
- **减弱动效**：位移都直接到位，新标签仍淡入。

## 不支持

不处理拖动，不开菜单，不关标签，不读写任何状态。没有 `canInsert` 与 `trailing` 插槽（和提案第 5 节的差别）：分区限制在宿主放下时判；标题动作在头里、标签条外面，标签条不用知道。

## 注意事项

- `.nb-tab__icon` 的尺寸由宿主写：测量层和真实标签都用它。
- 被拖动时焦点、活动标签不归标签条管：拖动中方向键归拖动会话（它在捕获阶段接）。
