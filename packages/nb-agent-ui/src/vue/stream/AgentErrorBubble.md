---
标签: [state:local, state:inject]
别名: ["出错气泡", "Error Bubble"]
---

# AgentErrorBubble

消息流里的出错：与回复气泡同一个形状、换成暖红的纸色，说清这一条发生了什么，并把能接着做的放在手边。

## 与输入框上方浮签的分工

- 气泡属于这一条消息，说“刚才这次出了什么错”，之后一直留在历史里。
- 浮签（[`AgentNoticeCard`](../composer/AgentNoticeCard.md)、[`AgentModelHandoff`](../composer/AgentModelHandoff.md)）属于此刻，说“现在用不了、要先处理什么”。
- 浮签在时气泡不出重试与换模型，只留文字与详情：同一件事只有一组按钮。

## 交互

- **重试**：最新一轮的出错、空闲、宿主给了出错的继续态（`composer.resume` 以 `error` 开头）且允许发送时出现，发 `run.continue`，与输入框空着按回车是同一个动作；宿主正在继续时不可用。
- **换模型**：最新一轮的出错、空闲、允许改运行设置且有模型可选时出现，由对话视图打开输入框的选模型浮层。
- **详情**：有技术细节（状态码、错误码、服务商原文、第几次请求）时出现，就地展开；历史里的出错也能看。

## 数据

```ts
type AgentErrorBubbleProps = {
    message: Text;
    detail?: ErrorDetailView | null;
    ctx: AgentConversationContext;
    /** 是最新一轮的出错；默认 false，只当记录显示。 */
    latest?: boolean;
};
type AgentErrorBubbleEmits = {(e: "action", action: ViewAction): void};
```

没有插槽与 expose。可观察属性：根 `data-error`，按钮 `data-error-retry`、`data-error-switch`、`data-error-detail`。

## 隐藏通道理由

- `state:local`：详情开着没有。
- `state:inject`：翻译端口。
