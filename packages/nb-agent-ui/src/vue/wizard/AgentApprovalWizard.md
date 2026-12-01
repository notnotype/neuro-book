---
标签: [state:inject]
别名: ["审批向导"]
---

# AgentApprovalWizard

一条回复里要批准的调用，一步一个。选批准、本会话都批准、以后都允许或拒绝（可带附言），能来回改，全部选完才能提交；“全部拒绝”随时可点。只有一个时选了就提交。没有“全部批准”。

## 布局与交互

内容区第一行是宿主写好的“为什么问”（`item.reason`，例如“你的规则要求询问”），淡色小字，长了折行；没有就不画。视图不解释它，按什么写见 docs/specs/agent/conversation.md 输出 63。

`edit`、`write` 显示预览（`DiffView`，多文件按文件分节），过大或读不了的写明原因并列出参数；`shell` 显示命令、工作目录与超时；别的工具列参数。附言框写了字就是拒绝：批准不可点，有提示。

代码里调的工具（事项带 `within`，例如 eval 里的 `tool.write`）：标题前写明是哪个工具里的调用（“eval 里的调用：修改文件”）；预览、按钮、批量与“第几个”照旧。

“本会话都批准”“以后都允许”同时选中这批里记的东西相同、还没选的调用；“以后都允许”跳过其中 `always` 为 `false` 的那些，它们留给自己那一页选。“本会话都批准”的按钮上写明要记什么（`item.remember.label`，例如 `git diff *`），“以后都允许”写进用户规则，悬停说明。两个按钮出不出现由宿主按询问的来源给（docs/specs/agent/permissions.md 输出 28），视图只照字段画：

| 字段 | 本会话都批准 | 以后都允许 |
|---|---|---|
| 都不给 | 有 | 有 |
| `always: false`（规则要求的询问） | 有 | 没有 |
| `remember: false`（门、改用户设置、规则读不了，或前缀太宽、看不懂的命令） | 没有 | 没有 |

没有的按钮不在 DOM 里，e2e 按 `data-approval-decision` 数得到几个。

## 数据

属性 `items`（`PendingApprovalView[]`，本组件读 `reason`、`remember`、`always`）、`state`（`WizardState`）；事件 `update:state`、`submit`、`denyAll`（带附言）、`collapse`。状态由 `AgentWizard` 管。

测试与 e2e 用的属性：`data-approval-reason`（第一行）、`data-approval-decision`（`allow`、`allow-session`、`allow-always`、`deny`）、`data-approval-command`。

## 隐藏通道理由

文字经翻译端口取，同视图里的其它零件。
