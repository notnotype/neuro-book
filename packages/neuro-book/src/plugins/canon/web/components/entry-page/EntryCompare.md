---
标签: [state:inject]
别名: ["双章对比", "Entry Compare"]
---

# EntryCompare

条目页原地的双章对比（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 的“双章对比”）：还是那张两栏的档案，每一项写成“旧值 → 新值”。受控、只读：行由 `entry-compare.ts` 写好，两个锚与“仅看变动”由宿主（`use-entry-compare.ts`）给。页头的仪带同时叠上基准那一侧（`TelemetryBand` 的 `changes`）。

## 布局

- **一条对照栏**（古铜浅底）：“基准”“对照”两个下拉（列“最初”与每一章），中间一个箭头；右边“从最初看起”“最近一次变动”“退出对比”。下一行左边一句结论：几项里变了几项，正文两侧不同时另写“主文字有变动”，不逐块比；右边“仅看变动”开关。放不下时折行。
- **两栏**：模块的分栏同“全部模块”（`overview-columns.ts`），每个模块是一张同款宣纸活页设定卡，节头是方印、模块名与变了几项。一项一行：标签（下面是差额，数的加减带单位）、值。没变的只写一次；变了的先写旧值（朱红、划掉），箭头，再写新值（苔绿）。列表竖着列：少了的划掉，多出的前面有加号。
- 容器窄于 50rem 时一栏；窄于 30rem 时标签在上、值在下。

## 交互

- 对照一侧的值能追来历时是按钮，点了发 `value`（值的地址），宿主打开右侧抽屉（`EditDrawer`）看来历、改值；名字、别名、简介与那时没有的值不是按钮。
- 换锚、开关“仅看变动”时内容淡入；首次显示不播。

## 状态

- `result` 为 null：基准还没读到，写“读取中…”（`aria-busy`）；`failed` 时一句话与“重试”。
- 仅看变动、又一项没变：写“这两章之间没有变动”，带“看全部项目”。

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
    (event: "exit"): void;
};
```

## 隐藏通道理由

`state:inject`：界面文字经 nb-ui 的文字端口取（`useCanonText`）。
