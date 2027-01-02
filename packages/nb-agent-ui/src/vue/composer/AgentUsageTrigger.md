---
标签: [state:local, state:inject, env:portal]
别名: ["状态栏用量", "Usage Trigger"]
---

# AgentUsageTrigger

状态栏“用量”“费用”两项的外壳：默认插槽是看得见的几个数字，点了在上方开一张浮层，里面是 [`AgentUsageCard`](../stream/AgentUsageCard.md)，写这场对话累计的输入、输出、缓存命中、缓存写入与精确费用。再点一下、按 Escape 或点外面关上，焦点回到按钮。

## 数据

```ts
type AgentUsageTriggerProps = {
    /** 取 `ctx.usage`，必填。 */
    ctx: AgentConversationContext;
    /** 按钮的读屏名，必填：看得见的只有数字。 */
    label: string;
    /** 可选悬停提示。 */
    title?: string;
};
```

默认插槽是按钮里的内容；没有事件与 expose；attrs 落在按钮上（根是按钮加浮层两个节点）。

## 隐藏通道理由

- `state:local`：浮层开着没有。
- `state:inject`：翻译端口。
- `env:portal`：浮层渲染到 `body`。
