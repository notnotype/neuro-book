---
标签: []
别名: ["边缘翻页箭头", "Stage Edge Arrow"]
---

# StageEdgeArrow

阅读舞台的内部零件：桌面分页模式左右边缘的翻页箭头。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    side: "prev" | "next";
    disabled: boolean;
    label: string;     // 按钮的无障碍名称
    tooltip: string;   // 悬停提示
}
emits: {
    activate: [];      // 点击按钮；不会冒泡成“点正文”
}
```

没有插槽与暴露的方法。根带 `data-reader-interactive`，按钮带 `data-reader-edge="prev"` 或 `"next"`。

## 状态

平时透明、不挡视线，鼠标移入 68px 宽的边缘区或键盘聚焦到按钮时淡入（只动透明度）。禁用（没有上一页或没有可翻的章）时按钮禁用，悬停提示说明原因。
