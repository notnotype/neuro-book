---
标签: []
别名: ["名单的一段", "List section"]
---

# AgentListSection

会话枢纽里的一段：小标题、个数与这一段自己的操作，点标题收起。[`AgentSessionPanel`](AgentSessionPanel.md) 与 [`AgentMessagesList`](messages/AgentMessagesList.md) 嵌进枢纽时用。

## 布局与交互

标题行吸在滚动区顶上，衬线小标题前一个箭头，后面淡写个数（0 或没给时不写）。整个标题是按钮（`data-section-toggle`，`aria-expanded`、`aria-controls`），点了发 `update:open`；右端的 `tools` 插槽与它并列，不触发收起。

## 数据

```ts
type AgentListSectionProps = {title: string; count?: number | null; open: boolean};
type AgentListSectionEmits = {(e: "update:open", open: boolean): void};
```

插槽：`default`（内容）、`tools`。

## 状态

展开收起是 nb-ui `Collapsible` 的高度过渡，箭头同时转向；减少动效时直接到位。纯受控。
