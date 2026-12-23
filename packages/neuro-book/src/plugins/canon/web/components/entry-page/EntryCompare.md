---
标签: [state:inject]
别名: ["双章对比", "Entry Compare"]
---

# EntryCompare

条目页的双章对比（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 的“双章对比”）：同一个条目在两章的样子并排成一张表。受控、只读：行由 `entry-compare.ts` 写好，两个锚与“只看有变动的”由宿主（`use-entry-compare.ts`）给。

## 布局

- **一行条件**：左边“基准”“对照”两个下拉（列“最初”与每一章），中间一个箭头；右边两个快捷“从最初看起”“最近一次变动”，再是“只看有变动的”开关。放不下时折行。
- **一句结论**：几项里变了几项；正文两侧不同时另写“正文也改过”，不逐块比。
- **表**：四列是项目、基准、对照、差别，列头写章名；一个模块一段，段头是模块名与变了几项。基准一侧是淡色，对照一侧是正文色；变了的行差别列有字（数的加减带单位，变大用强调色、变小用警示色；列表写多了少了几项）。列表按项竖着列：基准里少了的划掉，对照里多出的前面有加号，改过的前面有一个点。没有竖线、没有卡片框，行与行之间一条发丝线。
- 表的宽度小于 620 像素时一行排成上下两段：项目与差别一行，“基准 → 对照”在下面各占一行。

## 交互

- 对照一侧的值能追来历时是按钮，点了发 `value`（值的地址），宿主打开右侧抽屉（`EditDrawer`）看来历、改值；名字、别名、简介与那时没有的值不是按钮。
- 换锚、开关“只看有变动的”时表淡入；首次显示不播。

## 状态

- `rows` 为 null：基准还没读到，写“读取中…”（`aria-busy`）；`failed` 时一句话与“重试”。
- 只看有变动的、又一项没变：写“这两章之间没有变动”，带“看全部项目”。

## 数据

```ts
type EntryCompareProps = {
    entry: string;
    anchors: CompareAnchors;
    /** 可选的位置：“最初”与每一章的末尾；现在的锚停在某章开头时也列着它。 */
    places: readonly {readonly value: string; readonly label: string}[];
    /** 快捷：null 的不出。 */
    latestBase: string | null;
    result: {readonly groups: readonly CompareGroup[]; readonly changed: number; readonly total: number; readonly textChanged: boolean} | null;
    onlyChanged: boolean;
    failed: boolean;
};
type EntryCompareEmits = {
    (event: "choose", next: Partial<CompareAnchors>): void;
    (event: "update:onlyChanged", value: boolean): void;
    (event: "value", address: string): void;
    (event: "retry"): void;
};
```

## 隐藏通道理由

`state:inject`：界面文字经 nb-ui 的文字端口取（`useCanonText`）。
