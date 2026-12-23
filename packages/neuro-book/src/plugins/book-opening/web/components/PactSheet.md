---
标签: [state:local, state:inject]
别名: ["题名立契", "Pact Sheet"]
---

# PactSheet

题名那一幕的内容（[`writing/book-opening.md`](../../../../../../../docs/specs/writing/book-opening.md) 的“题名”）：书名、基因与风格、一句话、主角与所求、谁在挡路、失败会失去什么、作品模板。

## 布局

单列，每格之间一条细线。标题、滚动与页脚按钮由外层画。

## 数据

直接改 `opening.draft`；`templates` 是书架当前的模板，示例书不在里面（它是整本成品，从星海装入）。选定的模板已停用时显示“不用模板”。

## 交互

落盘因为书名被拒时，原因写在书名下，焦点落进去；改书名即清掉。
