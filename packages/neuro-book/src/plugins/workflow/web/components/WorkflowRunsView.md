---
标签: [state:local, state:inject, env:timer]
别名: ["工作流视图", "运行列表"]
---

# WorkflowRunsView

“工作流”视图（[`workflow/host.md`](../../../../../../../docs/specs/workflow/host.md) 的“窗口里的运行视图”）：没有打开的运行时列出这部作品的运行，新的在前；打开一次就换成 [`WorkflowRunPanel`](WorkflowRunPanel.md)，左上角的箭头回到列表。

## 数据

```ts
type Props = {
    context: ViewContext;
    /** 窗口里的运行会话：清单、此刻打开的是哪一次、各流程放进来的几块。 */
    session: RunsUiSession;
};
```

没有事件、插槽与 expose。

## 行为

- 每行写标题、状态与时间：在跑的写已用时，停下的写停下的时刻。标题缺了（登记流程的插件没装）写流程 id。
- 视图看不见时放掉订阅，再看见时重新跟踪；打开的是哪一次、选中哪个节点记在会话里，不丢。
- 没有运行、没有绑定作品各写一句。

## 隐藏通道理由

- `state:inject`：读窗口的翻译端口。
- `env:timer`：有在跑的运行、视图又看得见时，每秒更新一次已用时。
