---
标签: [state:local, state:inject, env:timer]
别名: ["运行面板"]
---

# WorkflowRunPanel

一次运行的完整视图（[`workflow/host.md`](../../../../../../../docs/specs/workflow/host.md) 的“窗口里的运行视图”）：把运行句柄的活数据接到 nb-workflow-ui 的 `WorkflowRunShell`（40px 单层工作流页头 + 活态拓扑图/耗时时间线 + 右侧节点检视器），插槽放流程主人给的顶栏动作、产物、底边或检视器动作。本组件不认识任何一条流程。

## 数据

```ts
type Props = {
    /** 谁拿到的句柄谁放掉：本组件不调用 `release`。 */
    handle: WorkflowRunHandle;
    /** 流程主人放进来的几块；没有为 null。 */
    parts: WorkflowRunParts | null;
    selected: string | null;
    /** 打开时先看哪种视图，缺省是图；之后由用户切换 */
    initialView?: WorkflowRunView;
    /** 去看这次运行发出的模型请求；不给就不画入口 */
    onRequests?: () => void;
};

type Emits = {
    "update:selected": [nodeId: string | null];
};
```

插槽 `lead` 接在顶栏最前面，放“回到列表”一类的按钮；没有 expose。

## 行为

- 选中一个节点就读它的详情；这个节点开始、结束或批处理又做完几项时重读，慢到的旧结果丢掉。正在输出的文字以流为准，只看末尾 4000 字。
- 摘要或图还没到时写“正在读取”，不在当前作品里、没连上各写一句，后者给“重试”。
- 停下、中断或出错的持久运行给“接着做”；直出的流程没有中间步骤，不给。
- 出错的运行在底边写一句为什么（没选模型、模型没给出能用的回答、用完上限、有一步没做完）；细节在出错节点的检视器里。
- 问过模型的运行在顶栏右侧有一枚“查看模型请求”，点了调 `onRequests`。
- 等人处理而流程主人没有给动作时，底边写一句去哪里处理。

## 隐藏通道理由

- `state:inject`：读窗口的翻译端口。
- `env:timer`：还在走的运行每秒更新一次已用时，停下就不走。
