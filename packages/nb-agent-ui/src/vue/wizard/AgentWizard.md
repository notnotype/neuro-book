---
标签: [state:local, state:inject]
别名: ["向导"]
---

# AgentWizard

等用户时替换输入框的位置：审批一批走 `AgentApprovalWizard`，提问走 `AgentQuestionWizard`，申请切换模式走 `AgentModeSwitchWizard`。可以收起成一条小条，写等什么、第几个，没有批准按钮。行为合同见 [`conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 10–14。

## 布局与交互

放在消息流内容的末尾，`position: sticky`：贴底时不盖最后一条，往上滚时浮在内容上。出现时焦点到容器，不到批准按钮，有读屏播报，没有焦点陷阱；收起后焦点到展开按钮；焦点在向导里时翻到下一个事项，按着的按钮在新一页里没有（例如规则来的询问没有“以后都允许”）就放回容器，不掉到页面上；焦点不在向导里时翻页不动它。Esc 只收起。

## 数据

属性 `pending`（`ctx.pendingInputs` 里阻塞的：不带 `source`、不是异步提问的；其余在 [`AgentDock`](AgentDock.md)）、`state`（`ctx.wizardState`，挂载时读一次）。事件 `action`：`input.submit`（一个事项一条，审批批量提交时先发明确拒绝的事项再发批准类事项）、`input.cancelRun`、`wizard.state`。

收起的小条里审批事项写宿主给的 `title`，没有就写显示名（`approvalLabel`）。

这一批的 id 出现新的就从头来；别的窗口先答了的事项从 `pending` 消失，这里跟着走。

## 隐藏通道理由

`state:inject`：翻译端口与注入的表单组件，同视图里的其它零件。
