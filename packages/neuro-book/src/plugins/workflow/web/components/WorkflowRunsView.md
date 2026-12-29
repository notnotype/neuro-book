---
标签: [state:inject, env:timer]
别名: ["工作流视图", "运行列表"]
---

# WorkflowRunsView

底部面板里的“工作流”运行列表视图（[`workflow/host.md`](../../../../../../../docs/specs/workflow/host.md) 的“窗口里的运行视图”）：与后台任务、通知并列组成运行中心，按时间倒序列出当前作品的工作流运行；点击任意一行在中间主画布新开或聚焦对应的 [`WorkflowRunPage`](WorkflowRunPage.md) 展示完整宽屏活态拓扑 DAG 与检视器。

## 数据

```ts
type Props = {
    context: ViewContext;
    /** 窗口里的运行会话：运行清单与当前主画布打开的运行标识。 */
    session: RunsUiSession;
    /** 点击某次运行时触发（宿主据此在主画布打开该运行的标签页）。 */
    onOpenRun?: (run: string) => void;
};
```

通过 `onOpenRun` 回调属性响应 `@open-run`；无插槽与 expose。

## 行为

- 每行固定单行等高，显示状态圆点、流程标题、状态文本与时间：运行中或待裁定的显示实时已用时，已结束或暂停的显示时刻；标题缺失时回退显示流程 id。
- 当前主画布打开的那次运行行带 `aria-current="true"` 与柔和强调底色。
- 无运行记录或窗口未绑定作品时居中显示直白空态说明。

## 隐藏通道理由

- `state:inject`：读窗口的翻译端口。
- `env:timer`：有运行中的工作流且视图可见时，每秒更新一次已用时。
