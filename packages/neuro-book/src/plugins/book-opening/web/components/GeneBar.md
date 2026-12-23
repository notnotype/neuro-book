---
标签: [state:inject]
别名: ["基因与风格", "Gene Bar"]
---

# GeneBar

基因与风格的开关（[`writing/book-opening.md`](../../../../../../../docs/specs/writing/book-opening.md) 的“基因与风格”）：关系线与口吻各选一个，机制可以叠加，再点一次取消。

## 布局

`strip` 一行排开，放不下时横向滚动，用在星海上方；`rows` 一类一行，用在题名那一幕。

## 数据

只读 `draft` 的 `relation`、`devices`、`tone`，改动经 `change` 整份交回，自己不留状态。选中写在 `aria-pressed` 上。
