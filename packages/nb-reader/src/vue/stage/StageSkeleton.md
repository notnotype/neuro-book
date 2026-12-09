---
标签: [state:inject]
别名: ["加载骨架", "Stage Skeleton"]
---

# StageSkeleton

阅读舞台的内部零件：章节加载中的骨架占位，几行与正文列同宽的文字条与一块图片位。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

没有 props、事件、插槽与暴露的方法。里面有一段只给读屏的“正在加载章节”，视觉上隐藏；加载态的 `role="status"` 与 `aria-busy` 由外层滚动体给。
