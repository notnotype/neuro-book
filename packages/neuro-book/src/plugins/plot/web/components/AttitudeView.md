---
标签: [state:inject, io:read]
别名: ["目标与态度", "Goals and Attitudes"]
---

# AttitudeView

人物条目页的“目标与态度”分页（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 17）：视图标签 `<AttitudeBoard />`（`nbook.plot.AttitudeBoard`，canon 的 tags.md 视图标签）的界面，`nbook.plot.attitude` 的默认版式摆它，下面一节“字段”是版式里的 `<Fields module="att" />`。摆在别处（主文字、别的模块的分页）时收到只读的入口，链接照样能点。

## 布局与交互

- 他的目标（各状态都列），画法同目标表的一组（`GoalGroup`）。
- 态度一张表：对象（按钮）、态度（未归纳时写“还没归纳”）、起因（按钮，没有时空着）、称呼。
- 目标与态度都没有时写“还没有目标与态度”。

## 数据

```ts
type AttitudeViewProps = {
    context: ComponentViewContext;
    reads: CanonReads;
    client: PlotAuthorClient;
};
```

没有事件、插槽与 expose。

## 隐藏通道理由

同 `KnowingView`（与它读同一个 `person`，读取层里合并成一次）。
