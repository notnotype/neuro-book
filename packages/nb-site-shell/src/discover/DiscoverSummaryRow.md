---
标签: [state:local]
---

# DiscoverSummaryRow

列表上方定高的一行：左边是结果数（加载中写“正在加载…”），右边依次是已选条件的芯片与“清除筛选”。条件增减、换行都不推动下面的列表。小说站的书库与插件市场的列表共用，条件的种类与文字都由调用方给。

## 布局

- 高 36px，里面的芯片行只横向滚、不换行，所以怎么变都不改这一行的高度；“清除筛选”贴右端。
- 芯片：由调用方给（书库是标签、连载状态、创作标注与非默认排序，插件市场是分类、标签与非默认排序），各一枚，`xs` 的可移除 `Chip`（点哪里都移除）。
- 没有任何条件时芯片行与“清除筛选”都不出现，只剩结果数。

## 交互

- 点一枚芯片发出 `remove`（带它的 id），读屏名称写明移除的是哪一项；点“清除筛选”发出 `clear`。
- 结果数在 `role="status"` 里，变化会播报。

## 状态

结果数文字与芯片的增减直接换，不过渡：这一行定高，换内容不改变它占的位置，所以没有需要缓动的位移；芯片行放不下时只在行内横向滚动。

## 数据

```ts
type DiscoverSummaryRowProps = {
    /** 结果数或“正在加载…”。 */
    summary: string;
    /** 已选条件，顺序即显示顺序；搜索词不在其中，它写在页面标题里。 */
    chips: readonly DiscoverChip<Id>[];
    /** 有任何条件（含只有搜索词）时才显示“清除筛选”。 */
    clearable: boolean;
    /** 芯片组的读屏名称。 */
    chipsLabel: string;
    /** “清除筛选”按钮的文字。 */
    clearLabel: string;
};

/** 芯片的 id 由调用方定（组件泛型 `Id extends string`），移除时原样交回。 */
type DiscoverChip<Id extends string = string> = {id: Id; label: string; removeLabel: string};

type DiscoverSummaryRowEmits = {
    (event: "remove", id: Id): void;
    (event: "clear"): void;
};
```

无 slots、无 expose、不透传 attrs。钩子：结果数 `data-discover-total`，每枚芯片 `data-discover-chip="id"`，“清除筛选”`data-discover-clear`。

本组件没有隐藏通道：界面文字（读屏名称、“清除筛选”）全由属性传入，不依赖宿主的文案目录。
