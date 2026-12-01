---
标签: [state:local, state:inject]
别名: ["模块勾选静态稿"]
---

# ChecklistDraft

w00039 t51 静态稿：`ComponentChecklist`（canon）的副本，契约同它，另加：

- `removing?: readonly string[]`：已有的模块里这次取消勾选（要去掉）的；`update:removing` 给出新值。已有的行点了是切换去不去掉（原组件是切到那个分页）。
- 行尾一格定宽的标记：已有的写“已有”（淡），要去掉的写“将去掉”（危险色，悬停写“数据会保留，可以再加回来”），新勾的写“将添加”（强调色），去掉过的写原名、行尾“去掉过”（原组件写“恢复‘某某’”）。

定稿后改回产品组件（加 `removable`），这份删掉。
