---
标签: [state:inject]
别名: ["块列表", "Stage Block List"]
---

# StageBlockList

阅读舞台的内部零件：把一组块排成列，每块右侧有固定宽度的段评气泡轨道。滚动模式整章、分页模式每页（对开每叶）各用一份。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    blocks: readonly ReaderBlock[];
    view: StageBlockView;   // 字号与段距（算块间距）、是否显示段评、高亮段、各段评论数
}
emits: {
    "open-paragraph-comments": [paragraphKey: string];
}
```

没有插槽与暴露的方法。每个块行带 `data-block-index`、`data-block-type`、`data-paragraph-key`、`data-commentable`；气泡按钮带 `data-reader-comment-bubble`（点击判定用，点它不翻页、不收栏）与 `data-para-bubble="<段落键>"`（站点现有的定位约定）。

## 气泡

- 只有 `commentable` 且有段落键的块才有气泡；分隔线等不可评论的块没有。
- `view.commentCounts` 为 `null`（宿主没有评论能力）时一个气泡也不画；为对象时，条数大于 0 的块常驻显示条数，其余块在鼠标移入或键盘聚焦时淡入“发表段评”图标。
- `view.showBubbles` 为假时轨道仍占宽但隐藏，按钮不可聚焦、读屏忽略。
- 气泡点击只发出 `open-paragraph-comments`，打开抽屉由宿主决定。

## 布局

块与块之间的间距由核心的 `getBlockSpacingPx` 按相邻两块的类型算，分页量高时用的是同一个函数，所以滚动与分页间距一致。块容器最宽 41em。当前打开段评的块有淡底色。
