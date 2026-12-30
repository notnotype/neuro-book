---
标签: [state:inject]
别名: ["草稿的一格", "Draft Field"]
---

# DraftField

草稿里可改的一格（[`writing/book-opening.md`](../../../../../../../docs/specs/writing/book-opening.md) 的“草稿与手定”）：平时是一段字，点进去就能改，高度跟着内容长。

## 布局

上面一行名字，右端是浅底的“手定”；下面是正文；有另一种写法时再往下一块浅底，带“划掉”和“采用”。`display` 用展示字体的大字，写书名用，不收换行。

## 交互

`write` 带整段新内容；点“手定”发 `release`；采用与划掉分别发 `take`、`drop`。`problem` 非空时画成出错并读出来。暴露 `focus()`。
