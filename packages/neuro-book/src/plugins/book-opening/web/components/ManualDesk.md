---
标签: [state:local, state:inject]
别名: ["直接手填", "Manual Desk"]
---

# ManualDesk

直接手填（[`writing/book-opening.md`](../../../../../../../docs/specs/writing/book-opening.md) 的“手填”）：书名加四空，写在一张纸上。

## 布局

最宽 860px 的一张纸居中，四空两行两列；窄于 640px 时一列。

## 数据

与四幕共用 `opening.draft`：规矩那一空就是第一条规矩，其余三空是题名那一幕的同名格子。

## 交互

点“成书落盘”发 `land`；被拒的原因写在按钮左边，缺书名时焦点落到书名。
