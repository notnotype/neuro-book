---
标签: [state:inject]
别名: ["审批向导"]
---

# AgentApprovalWizard

一条回复里要批准的调用，一步一个。选批准、本会话都批准、以后都允许或拒绝（可带附言），能来回改，全部选完才能提交；“全部拒绝”随时可点。只有一个时选了就提交。没有“全部批准”。

## 布局与交互

宿主给了一句话（`item.summary`，例如“在《雾港》里新建 人物“老陈””）时，它是内容区第一行（`data-approval-summary`），标题也取宿主给的 `item.title`；确认内置工具的原始参数经 L2 `Collapsible` 折叠在紧凑的“详情”开关下（带旋转箭头与参数计数，`data-approval-details`，换事项时收回去），展开后以统一浅纸参数表逐项排版（对象与数组自动缩进换行，不套内层滚动框或卡片墙），不删。未知或第三方工具（不在确认内置白名单内）绝不折叠参数，并在卡片顶部常显紧凑的工具身份条（`data-approval-tool-identity`），写明来源插件名（`data-approval-tool-plugin`）与完整工具 ID（`data-approval-tool-id`）；没有参数时明确写“没有参数”（`data-approval-no-args`）；“以后都允许”按钮与悬停提示一并写明永久放行的是哪一个完整工具 ID。

“为什么问”是宿主写好的一行（有一句话时在它下面，没有时是内容区第一行）（`item.reason`，例如“你的规则要求询问”），淡色小字，长了折行；没有就不画。视图不解释它，按什么写见 docs/specs/agent/conversation.md 输出 63。

怎么画按 `item.toolId` 判：内置的 `nbook.agent.edit`、`nbook.agent.write`、`nbook.agent.edit-replace` 显示预览，`nbook.agent.shell` 显示命令；显示名只是工具 id 的末一段，插件的工具可以叫 `shell`、`write`，它们按“别的工具”画（带第三方命名空间或未确认身份的绝不按短名冒充内置工具，并常显完整工具名、插件来源与全部参数）。没有 `toolId` 的宿主才按显示名判（`approvalDrawing`）。

`edit`、`write`（内置）显示正文字体改动对比（`AgentDiffView` 嵌入态无重复外描边，多文件按文件分节，隐藏内部 URI 前缀并在悬停提示里保留原值，头路径同时读 `args.path` 与 `args.file_path`）；过大或读不了的按真实 `code` 直说原因并列出参数；`shell` 显示命令、工作目录与超时，若带除 `command`/`cwd`/`timeout` 外的额外字段（如 `env`）或缺少 `command` 时把全部内容摆出来（`data-approval-shell-args`）；别的工具列参数。拒绝附言框默认收起在“附说明”（`data-approval-note-toggle`）下以腾出正文阅读空间，点开或已填字时展开；附言框写了字就是拒绝：批准不可点，有提示。

预览不可用保护（加载中、查询失败、存在过大/读失败文件、或文件改写工具没有任何 diff）：提示条说明原因，“批准”退为次要按钮（`secondary`，不再用深色主按钮，标 `data-preview-degraded`），且在批准类按钮上按回车不会触发批准，需核对后显式点击。

代码里调的工具（事项带 `within`，例如 eval 里的 `tool.write`）：标题前写明是哪个工具里的调用（“运行脚本里的调用：修改文件”）；预览、按钮、批量与“第几个”照旧。

“本会话都批准”“以后都允许”同时选中这批里记的东西相同、还没选的调用；“以后都允许”跳过其中 `always` 为 `false` 的那些，它们留给自己那一页选。“本会话都批准”的按钮上写明要记什么（`item.remember.label`，例如 `git diff *`），“以后都允许”写进用户规则，悬停说明。事项来自外部 Agent（`source.kind` 为 `external`）时，“本会话都批准”写成“本次运行期间都批准”。两个按钮出不出现由宿主按询问的来源给（docs/specs/agent/permissions.md 输出 28），视图只照字段画：

| 字段 | 本会话都批准 | 以后都允许 |
|---|---|---|
| 都不给 | 有 | 有 |
| `always: false`（规则要求的询问） | 有 | 没有 |
| `remember: false`（门、规则读不了，或看不懂、改了变量、有写重定向的命令） | 没有 | 没有 |

没有的按钮不在 DOM 里，e2e 按 `data-approval-decision` 数得到几个。

## 数据

属性 `items`（`PendingApprovalView[]`，本组件读 `toolId`、`title`、`summary`、`reason`、`remember`、`always`）、`state`（`WizardState`）；事件 `update:state`、`submit`、`denyAll`（带附言）、`collapse`。状态由 `AgentWizard` 管。

测试与 e2e 用的属性：`data-approval-tool-identity`、`data-approval-tool-plugin`、`data-approval-tool-id`、`data-approval-no-args`、`data-approval-shell-args`、`data-approval-summary`（宿主给的一句话）、`data-approval-details`（原始参数的折叠行）、`data-approval-reason`、`data-approval-note-toggle`（展开/收起拒绝说明输入框）、`data-approval-note`、`data-approval-decision`（`allow`、`allow-session`、`allow-always`、`deny`）、`data-approval-command`。

## 隐藏通道理由

文字经翻译端口取，同视图里的其它零件。
