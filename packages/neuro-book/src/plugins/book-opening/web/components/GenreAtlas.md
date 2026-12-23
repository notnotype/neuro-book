---
标签: [state:local, state:inject, env:portal]
别名: ["题材星图", "Genre Atlas"]
---

# GenreAtlas

题材星图（[`writing/book-opening.md`](../../../../../../../docs/specs/writing/book-opening.md) 的“星海”）：全部起点排成一份能搜的单子，给不想在星海里找的人。

## 布局

860px 宽的对话框，上面搜索框，下面两列：从这里开始（空白手稿、示例书）、题材、插件带来的模板；窄于 560px 时一列。筛到很少几条时框的高度不缩。

## 数据

`stars` 与星海用同一份；按题材名、星名与开场句筛选。

## 交互

选一条发 `pick`，空白手稿发 `blank`；关闭由外层决定（`update:open`）。每次打开清空上次的搜索。
