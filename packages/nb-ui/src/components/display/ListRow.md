---
标签: []
别名: ["列表行", "两行条目", "List Item"]
---

# ListRow

列表里的一行：标题、可选的副行、右侧的时间或状态、行末的操作。窗口里的“草稿”“已发送”“问题记录”这类列表，每个条目都是“一行主文字加一行次要信息，右边挂状态，最右边有个菜单”，这个零件把它们统一起来，各处不再各写一套行样式。它只画一行；成组、分组标题用 [`ListGroup`](ListGroup.md)。

## 布局与交互

一行里从左到右：主区（标题，下面是副行）、右列（时间、状态徽标这类 `meta`）、行末操作（`actions`，例如“…”菜单按钮）。主区占满剩下的宽并可折行，高度随内容，不写死；右列与操作靠右、垂直居中。放不下时右列与操作整体落到第二行、靠右，主区独占第一行，不靠调用方各写容器查询。

行间可以有 1px 分隔线（`divider`，最后一行不画）。`bleed` 时悬停与聚焦的底色向左右各外扩 `--space-4`（行内的字仍对齐周围内容）：容器要给这 8px 不裁切。

`interactive` 时整行可点：主区是一个按钮，点击发 `activate`；悬停铺 `--overlay-item-active` 的半透明底，键盘聚焦画行内的内嵌焦点线。操作区的按钮浮在整行之上，点它们不触发 `activate`。不 `interactive` 时只是展示，悬停没有反应。

`busy` 或失效的行由调用方用 `meta` 里的状态表达，行本身没有禁用态。

## 数据

```ts
type ListRowProps = {
    /** 整行可点：主区是按钮、悬停有底色；默认 false。 */
    interactive?: boolean;
    /** 悬停底色向左右各外扩一档（行内的字位置不变）；默认 false。 */
    bleed?: boolean;
    /** 行下的 1px 分隔线（最后一行不画）；默认 false。 */
    divider?: boolean;
};

type ListRowEmits = {
    /** `interactive` 的整行被点（含键盘 Enter、Space）。 */
    (e: "activate"): void;
};

type ListRowSlots = {
    /** 标题，单行或折行，主色。 */
    default?: () => unknown;
    /** 副行：弱色小字，可以放徽标与分隔的几段信息。 */
    subtitle?: () => unknown;
    /** 右列：时间、状态，等宽数字；不是操作。 */
    meta?: () => unknown;
    /** 行末操作：按钮、菜单触发器；点击不触发 `activate`。 */
    actions?: () => unknown;
};
```

根节点 `role="listitem"`，成组时放进 `ListGroup`（`role="list"`）；单独使用时调用方给外层 `role="list"`。没有 expose；未声明的 attribute、`class` 与 `style` 落到根节点。

## 注意事项

- 可点时副行与标题在一个按钮里，里面不要放链接、按钮这类可点元素（要放，放进 `actions`）。
- 右列（`meta`）在点击区里：点时间、状态也触发 `activate`；只有 `actions` 浮在点击区之上。

## 不支持

- 行内展开、选择框、拖动排序：要这些用 `CollapsibleRow`、`SortableList`。
- 右列与操作各自的宽度对齐成列：它们靠右贴着行末，不同行的宽度可以不同。
