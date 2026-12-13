---
标签: [state:inject]
别名: ["写设定的结果行", "Canon write line"]
---

# CanonWriteLine

对话里 `nbook.canon.write`（写设定）调用展开后的内容（[`agent.contributions`](../../../../../../../docs/specs/agent/contributions.md) 输出 28、[`agent.conversation`](../../../../../../../docs/specs/agent/conversation.md) 输出 71）。行本身（图标、标题、状态、展开）由 `agent.toolCards` 的接收者画，标题来自贡献声明的 `title`（`../tool-cards.ts`）；失败的原因由对话视图的详情容器画，这里不画。

## 布局与交互

一行弱色小字：这一次写了什么的一句话，与审批卡上的同一句（`approval.ts` 的 `canonWriteApproval`）：只新建一个条目时写种类与名字，其余按动作计数，写了 `project` 的前面带书名。读不懂参数时（`edits` 不是列表、没有 `revert`）不画。不可点。

## 数据

```ts
defineProps<{
    /** 这次调用的视图；只读 `args`。 */
    call: ToolCallView;
    /** 包装组件传来的会话编号；这里不用，声明出来是免得它落成根节点上的 attribute。 */
    sessionId?: string | null;
}>();
```

## 隐藏通道理由

`state:inject`：文字经翻译端口（`useText`）取，同窗口里的其它组件。
