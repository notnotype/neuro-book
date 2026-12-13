---
标签: [state:inject]
别名: ["重发行", "重发提示", "Retry Notice"]
---

# AgentRetryNotice

模型请求失败、等着重发时，画在最新一轮助手一侧块末尾的一行：提醒色小字加转圈图标，写原因、几秒后重发、第几次。例如“模型服务繁忙（503），3 秒后重发（第 2/5 次）”；请求已经发出去时写“模型服务繁忙（503），正在重发（第 2/5 次）”。行为合同见 [`ui/agent-conversation-view.md`](../../../../../../docs/specs/ui/agent-conversation-view.md) 的“分轮视图”（等重发），数据来自 `ctx.run.retry`。

## 为什么是单独的组件

宿主每秒换一次 `ctx` 来打节拍。`AgentConversationTurn` 有意把 `ctx.now` 隔成只在运行中最新一轮才变的计算量，整轮不随秒重算；倒计时必须自己读 `ctx.now`，所以单独成组件：每秒重算的只有这一行的文字。时间只走 `ctx.now`，不起定时器；秒数与状态栏共用 `retrySeconds`，两处数字一致。

## 数据

```ts
type AgentRetryNoticeProps = {
    ctx: AgentConversationContext;
};
```

没有 emits、插槽和 expose。未声明的 attribute、`class` 与 `style` 落到根节点（常驻的播报区，不是那一行）。

## 状态

组件由 `AgentConversationTurn` 在最新一轮运行中时挂上，是否可见由它自己按 `ctx.run.retry` 定：

| 状态 | 条件 | 画法 |
|---|---|---|
| 隐藏 | `retry` 为 null，或 `retry.cause` 为 null（压缩、审批的请求在重发，或原因还没到） | 不画那一行；常驻的播报区仍在，是空的，不占位 |
| 等待 | `retry.resumeAt` 不为 null | “原因，N 秒后重发（第 a/m 次）”，N 每秒随 `ctx.now` 减 |
| 在途 | `retry.resumeAt` 为 null | “原因，正在重发（第 a/m 次）” |

等待与在途是同一行内换文字，不卸载、不重新播放淡入：这一行从第一次重发起一直留到这一轮有结果（第一个流式增量、收口或停止，由适配器清掉 `retry`），所以请求在途时不闪、气泡高度不跳。刷新重连后按快照恢复。

过渡：这一行出现与消失只淡入淡出，`opacity` 用 `--motion-base` 与 `--ease-layout`，没有位移，首次挂载时（`retry` 已经有值）不播入场。减弱动效下直接出现与消失（`transition: none`）。转圈图标用 nb-ui 的 `animate-spin`，与别处的进行中图标一致。

淡出只在组件仍挂着、`retry` 变 null 时有（例如下一条回复开始）。运行收口或停止时，`AgentConversationTurn` 随这一轮不再运行把整个组件卸载，这一行没有淡出，直接让位给随后出现的错误块或结果；不另加机制。

## 可达性

根节点是常驻的播报区（`role="status"`），这一轮在运行期间一直挂着，那一行在里面出现与消失。播报区若随内容一起插入，多数读屏不会播第一次出现的文字，所以区先挂着、内容后到。那一行里可见文字整体 `aria-hidden`，读屏只读原因一句（隐藏的文字节点），所以只在这一行出现和原因变化时播报，每秒的秒数与次数不播。秒数与次数用 `tabular-nums`，数字变宽时文字不抖。提醒色是 `--status-warning`，状态同时由转圈图标与文字表达，不只靠颜色。

## 数据属性

那一行带 `data-retry-notice`（隐藏时页面上没有这个节点），以及 `data-attempt`、`data-max`（数字）与 `data-phase`（`waiting` 或 `sending`），供 e2e 与 Lab 读取。

## 隐藏通道理由

`state:inject`：翻译端口，同视图里的其它零件。
