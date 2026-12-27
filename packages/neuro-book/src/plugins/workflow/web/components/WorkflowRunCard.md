---
标签: [state:local, state:inject, state:global, env:timer]
别名: ["工作流卡片"]
---

# WorkflowRunCard

对话里 `workflow_run`、`workflow_status` 的卡片（[`workflow/host.md`](../../../../../../../docs/specs/workflow/host.md) 的“窗口里的运行视图”、[`agent/contributions.md`](../../../../../../../docs/specs/agent/contributions.md) 输出 28）：用 nb-workflow-ui 的 `WorkflowCompactCard`，至多两行，图不进气泡；运行还在走时跟着变。

## 数据

```ts
type Props = {
    /** nb-agent-ui 的 `ToolCallView` 里用到的几项；参数与结果逐项核对，不认得的当作没有。 */
    call: {status: string; args: unknown; result?: {details?: unknown}; error?: string};
    sessionId: string | null;
};
```

没有事件、插槽与 expose。

## 状态

- 工具还没交回运行时写“正在启动”；被拒或出错写原因，不能打开。
- 运行属于当前作品时跟踪它，写实时的状态、迷你链与已用时，点“查看运行图”在工作流视图里打开，点链上的一格同时选中那个节点。
- 运行属于别的作品、或已经清掉（`missing`）时只写一句，不能打开；没连上（`failed`）时写“暂时连不上”，仍能打开，运行视图里有重试。

## 隐藏通道理由

- `state:inject`：读窗口的翻译端口。
- `state:global`：卡片由对话的工具卡接收者挂载，拿不到入口的服务，跟踪与打开从 `card-env.ts` 读；入口激活时登记，停止时撤下。
- `env:timer`：还在走的运行每秒更新一次已用时。
