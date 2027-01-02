---
标签: [state:local]
别名: ["工作流运行页", "工作流拓扑页"]
---

# WorkflowRunPage

中间主画布里的单次工作流运行页面（[`workflow/host.md`](../../../../../../../docs/specs/workflow/host.md) 的“窗口里的运行视图”）：作为 `editor.pages` 多实例标签页打开（参数 `arg` 为运行 id），按标签页寿命持有 `WorkflowRunHandle` 并把宽屏空间交给 [`WorkflowRunPanel`](WorkflowRunPanel.md) 展示活态拓扑 DAG、节点检视器与流程主人的候选产物。

## 数据

```ts
type WorkflowRunPageState = {
    /** 当前选中的拓扑节点 id；无选中时为 null。 */
    selected: string | null;
};

type Props = {
    context: EditorPageContext<WorkflowRunPageState>;
    /** 窗口级运行会话：取运行句柄、同步外部节点跳转并读取流程主人的扩展块。 */
    session: RunsUiSession;
    /** 去看这次运行发出的模型请求；没有那一页时不给，入口不画 */
    onRequests?: (run: string) => void;
};
```

没有 emits、slots 与 expose；attrs 落在根 `div`。

## 交互与状态

- 挂载或运行参数变化时通过 `session.track(run)` 建立订阅，页面卸载时调用 `handle.release()` 释放。
- 从对话流紧凑卡片、底部面板运行列表或 `nbook.workflow.open` 命令带节点 id 打开时，自动定位并选中对应节点；用户在拓扑图上点选节点时同步写入页面 `context.state.selected`，切换标签页再回来仍保持原节点选中。
- 场景模式右下角收着写作搭子时，底边的动作往里让（`--workbench-corner-reserve`），不被胶囊盖住。
- 加载中、运行不存在、断连重试、暂停继续与出错说明均由内层 `WorkflowRunPanel` 统一呈现。
