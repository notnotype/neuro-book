---
标签: [state:local, state:inject]
别名: ["停靠区"]
---

# AgentDock

停在消息流与输入框之间的一块，放不阻塞的等用户事项：异步提问（`async`）与后代会话的审批、提问、模式切换请求（带 `source`）。宿主也可以不经对话视图单独挂它，画外部 Agent 的审批（`source.kind` 为 `external`，[`agent/external.md`](../../../../../docs/specs/agent/external.md) 输出 20）。内容与同步向导相同（审批、提问、模式切换三种向导，外框是 `AgentWizardFrame` 的停靠变体），不替换输入框。行为合同见 [`agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) 的“输入框与待处理区”。

## 布局与交互

- 一次一个事项。标题行：带 `source` 的写“子代理「名字」：……”、图标换成子代理的；“第 n / m 个”、上一个、下一个；打开子会话（`session.select`）；收起。标题放不下时省略号截断，计数与按钮固定在右边。外部 Agent 的事项写“「客户端名」在《作品》：……”（没有作品时不写作品），没有“打开子会话”，“本会话都批准”写成“本次运行期间都批准”。
- 每个事项单独提交（`input.submit` 带 `sessionId`），没有“全部拒绝”“终止本轮”。
- 审批事项的第一行“为什么问”与两个记住按钮的有无同 `AgentApprovalWizard`（按 `reason`、`always`、`remember`）。
- 审批事项的标题、收起的一条与读屏播报写 `title`（宿主给了的话），否则按工具动作与对象名写成自然人话（如“修改《残炉》”“运行命令”，未知工具写“执行操作”），不裸露英文内部名；“本会话都批准”顺带提交同类时按 `toolId` 认同一个工具（`rememberKey`），同显示名的不同工具不互相带过去。
- 能收起成安静的一行（暖纸浅底细边、警示色圆点与件数、“·”分隔与第一个的前半句，整行可点展开，宽度与正文和输入框同宽）。`defaultCollapsed` 为真且没有历史 `state` 时初始收成一行（bot 聊天用）。`held`（同步向导在）时收成一条且不能展开；同步向导消失后回到用户原来的展开或收起。
- 最高为对话视图高度的 60%（`60cqh`，尺寸容器是视图根节点），随内容自然长高、超过再在内容区滚动并露出底部渐隐提示。单独挂的宿主默认 `640px`，并可用 `--acv-dock-max-height`、`--acv-dock-margin`、`--acv-dock-max-width`、`--acv-dock-px` 覆写（同步透传给内部 `AgentWizardFrame` 的 `--acv-wizard-max-height`）。
- 出现与事项变化时不移动焦点；读屏播报由视图层常驻的状态区负责，不在这里。例外是停靠档（`ctx.interaction.placement` 为 `dock`，停靠区是唯一的应答处）：焦点在停靠区里时答完一个，视图调暴露的 `focusRoot()` 把焦点放到容器上（容器 `tabindex=-1`，同向导），不落到某个按钮上。焦点已在停靠区里时，上一个、下一个、收起、展开之后放回对应的按钮（到头了换到另一个方向，收起后是展开按钮），不掉到页面上。
- 面：停靠的轻阴影、圆角同输入框，收起与展开相同（`design-language.md`“停靠的面不用浮层的阴影档”）。元素钩子 `data-agent-dock`。

## 数据

属性 `items`（`ctx.pendingInputs` 里进停靠区的）、`state`（`ctx.dockState`，挂载时读一次）、`held`、`defaultCollapsed`（默认 false）。事件 `action`：`input.submit`（带 `sessionId`）、`dock.state`、`session.select`。

答过的事项由宿主从 `items` 去掉；这里按 id 记住看到的那个（恢复的状态先按位置找到它，之后按 id 跟），它消失后停在原来的位置。提问的题号只有一份：换了一个事项（翻页或前一个消失）就从第一题开始。视图按会话给它 `key`，换会话时重建，不带着上一个会话的“收起”与“第几个”。

## 隐藏通道理由

`state:inject`：翻译端口与注入的表单组件，同视图里的其它零件；向导外框经注入读停靠区的标题行（`dock-frame.ts`）。
