# 变更记录

`@notnotype/nb-agent-ui` 每个版本里使用方看得到的变化，写给直接用这个包的人。怎么写见[发布手册的“写变更记录”](../../docs/standards/releasing.md#写变更记录)。变更记录不进 npm 包。

## [Unreleased]

### 新增

- 导出 `AgentQueuedMessages` 与 `useAgentText`：对话以外的输入框也能用同一份待发消息列表与叫法。它加了 `compact`，放在宿主自己的框里时去掉底色与边框。
- `AgentRequestTrace` 能看不属于会话的请求：行上给 `task`（`RequestTraceTask`）就按那一次运行分组，筛选条多一项“后台任务”。`RequestTraceRow.session` 改为可选，`RequestTraceFacets` 要多给 `taskKinds`（没有就给空数组）。
- `AgentMessagesList`、`AgentSessionPanel` 加 `toolsTarget`：宿主把标题行里的一个位置给它们时，搜索收成那里的一枚放大镜，点开才有输入框，加号、过滤与新建也在那里，名单不再占一行。`AgentSessionPanel` 另 expose `focusSearch()`。
- 会话、联系人与聊天的条目加可选的 `host`（`AgentHostView`）：行上画一枚由谁托管的小标，不给就空着。
- 导出 `startsTurnGroup(message)`：这条消息是不是一轮的开头。宿主只把最近一段历史交给视图时按它选起点，不把一轮切成两半。
- 选模型的浮层（宿主给了模型角色时）：标星与最近用过的模型排在“全部模型”最前面。宿主给 `composer.handy`，处理新动作 `model.star`；不给就没有星。
- 思考档换成带星空动画的滑杆，三套样式用 `composer.thinkingStyle` 选（`armillary` 缺省、`star-river`、`eclipse`）。到“高”以上，星辰会从滑杆漫到整张浮层的底子上。颜色取自 nb-ui 新增的 `--sky-*` 变量。
- `ComposerRoleView` 加 `description` 与 `isDefault`，`ComposerGroupView` 加 `unavailable`（整家用不了的原因）。
- `AgentConversationView` 新增 `viewSwitch`：头的右列放“分轮 / 原始”两个图标，一按就换；不给时照旧只在“⋯”里换。
- 输入框上方独立悬停模型故障轻浮纸签与模型触发器状态联动：导出 `ComposerModelAlternativeView`、`ComposerModelFaultView`，`AvailabilityView` 增加 `tone` 与可选 `alternatives`，`ComposerView` 增加 `fault`（承接发话后的密钥被拒、额度用完等模型故障），`AgentRoleModelPicker` 与 `AgentModelPicker` 增加 `faultTone`，`KernelTranscript` 增加 `turnError()`。
- 选模型浮层能同时放接进来的服务商与本机的外部 Agent：`ComposerGroupView.origin` 为 `external` 的组单列一块，`notice` 让还不能用的一家留在原位、写原因并带一个动作（发出 `model.groupAct`）；`ComposerModelView.locked`、`ComposerRoleView.locked` 表示这场对话换不过去，`priceText` 代替单价。`interaction.canManageExternal` 为真时“管理”分两处，另一处发出 `model.manageExternal`。常用与最近的每一行写出来自哪一家。
- 聊到一半换模型接着聊：宿主给 `composer.handoff`，输入框上方就出一张与模型故障纸签同款的浮签（确认、正在回复、等批准、交接中、失败各一步），每个按钮发 `model.handoff`；`composer.handoffQueued` 在同一位置画一行“说完这一条后自动换用”。不给时选模型与以前一样。
- 消息流里的换模型轻痕：系统消息 `source: "model_switch"` 带 `modelSwitch`，画成“改用 某模型”与“换回”，点“换回”发 `model.set`。`createKernelTranscript` 加 `switchOf`，把内核日志里宿主的记号认成一次换模型。
- `KernelTranscript` 增加 `turnCompleted()`：最后一次对话运行说完了没有，停下、出错、中断都不算。没有用量记录的回复不再把上下文读数清零，也不计进单价未知的次数。
- `AssistantMessageView` 增加 `effort`（这条回复实际用的思考档），`ErrorMessageView` 增加 `detail`（状态码、错误码、原文、第几次请求），`KernelTranscript` 从日志里带出两者；导出 `modelFaceOf`。
- `AgentConversationView` 新增 `hostMenu` 与同名事件：宿主把浮出窗口、最大化这类不常用的动作放进“⋯”，排在内置项后面。没选会话时“⋯”里只有它们。

### 改动

- 消息流改成双气泡同列左齐：用户浅灰蓝、助手暖米，共用一条左缘；用户的消息不再靠右，消息头写“我”。整轮展开的过程重新挂在一条 1px 细竖线上。
- 消息头常驻模型铭牌（服务商图标、模型名、思考档）与操作钮，轮末常驻用时、tokens 与费用，都不再等悬停；轮末与状态栏的用量点开是同一张明细。
- 思考档在消息头、输入框触发器、角色列表与滑杆上统一成同一颗四芒星，颜色取 `--sky-*`。
- 出错改成暖红气泡，最新一轮的能直接重试（发 `run.continue`）或换模型，技术细节收在“详情”里；输入框上方有浮签时这两个动作让给浮签。
- 输入框外框改成微微抬起的纸卡，模式与审批平时没有底色，悬停才有；选模型的触发器是浅底细边的铭牌。输入框窄于 460px 时模式与审批只留图标；直接选了模型时，模型名不再被截到 8 个字宽。
- 会话面板、会话列表与 Bot 名单共用一种 28px 高的单行：展开箭头在行首，右边三列是由谁托管、时间与状态灯，等用户的亮起、不再写“等你处理”（读屏照读），说明与最后一句话移进悬停提示。Bot 那一行就是它的主聊天，展开后不再另列“主聊天”。名单里没有“Bots”“对话”分组标题，搜索框没有边框。依赖旧选择器的宿主要改：`data-messages-unread` 是 `data-row-count`，`data-messages-others-unread`、`data-panel-unread`、`data-messages-chat-unread` 是 `data-row-unread`，`data-messages-status`、`data-chat-main` 去掉了。
- `AgentMessagesList` 加 `highlightWork`：标出派出去的一件活，它展开后滚进可见处。
- 会话分支树（`AgentSessionTree`）的“列表 / 图”切换改为无底槽 `ViewSwitch`，节点筛选改为带图标单行浮纸 `FilterBar`；模式切换向导（`AgentModeSwitchWizard`）的审批模式改为独立浮纸选块 `ChoiceGroup`，本包内全部 `SegmentedControl` 清零。
- 选模型浮层在“按角色”与“全部模型”之间切换时，顶栏浮纸页签平滑滑移、主体内容带轻柔方向淡入，浮层外框保持 0px 零跳变，减弱动效偏好下零位移直接切换。
- 模型不可用（`profile-unavailable`）或发话后遇到模型故障（`composer.fault`）时，不再把输入框锁成只读，保留草稿与附件可编辑，仅停用普通发话并在输入框外框正上方悬停极简单层故障轻浮纸签（输入框外框保持完整、恢复时 `0px` 跳动），下方模型选择触发器点亮语义状态圆点引导就地切换模型；消息流内的错误块收敛为圆点加次要色文字的低噪提示，对话视图族统一收紧为 `12px / 10px / 8px / 6px` 克制器物圆角。
- 命令类工具的详情：参数带 `cwd` 时，在“命令”标签后写出从哪个目录执行。
- 选模型的浮层重排：先按用途选角色，默认的角色标“默认”，不再单列“跟随默认”，换走后有“用回默认”；宽固定 380、与输入框右缘对齐，切页、搜索、换档都不改变外框大小；模型一行一个，“管理”在顶栏“搜索”旁边。
- 思考的最高档中文由“最大”改成“Max”。
- 带角色的模型选择器的触发按钮有了浅底，放不下时先省略模型名、留住角色名。
- 选模型浮层的“全部模型”页：“常用与最近”“自己接的服务商”“外部 Agent”三大段的段头能点，收起或展开整段，并写出段里有几个模型；搜索时命中的照样显示。
- 思考到“高”以上时，星辉收在滑杆底座与浮层四缘，不再漫到列表的字底下。想要漫过整张浮层的那一版，给 `composer.thinkingLush: true`（缺省 `false`）。
- 原始视图的行距、种类标签与工具行对齐重新收拾过。

### 修复

- 选模型浮层里点“管理”弹出的小菜单不再透出、也不再被下面的列表盖住。
- 展开已结束一轮的过程时，过程行与正文对齐，不再偏到左边。
- 窄面板里名字短的助手不再被省略成一个字。

## [0.6.0] - 2026-12-23

### 新增

- 新增名单三层展开组件 `AgentChatTree`（一个联系人名下的全部聊天、派出去的活与人设/记忆入口）与类型 `MessagesChat`、`MessagesChatTree`、`MessagesTreeAction`；`MessagesContact` 新增可选字段 `othersUnread` 与 `tree`。
- 新增委托单组件 `AgentDelegates`（按「需要你 / 进行中 / 已关闭」分组展示全部聊天的派活与确认卡）与类型 `AgentDelegateView`、`AgentDelegatesView`、`AgentDelegatesAction`。

### 改动

- `AgentConversationView`、`AgentMessages`、`AgentMessagesList` 与 `AgentMessagesSegment` 适配名单三层展开、委托单盖层与三岛布局。
- 升级对 `@notnotype/nb-ui` 的依赖范围至 `^0.6.1`。

## [0.5.0] - 2026-12-23

### 不兼容的改动

- 删除旧适配器：包根不再导出 `createHarnessTranscript`、`logSeqOf`、类型 `HarnessTranscript`、`TranscriptProblem`。它们吃的是 nb-session 的线性日志条目与 OMP 事件，那一套随 nb-harness 的旧运行时一起删了；改用 `createKernelTranscript`（输入内核的 `LogEvent` 与不进日志的帧，`applyEvent`、`applyPath`、`applyFrame`，写坏的输入看 `problems()`）。切轮要把消息对到日志的宿主，自己记“事件 id 到 seq”表。
- `modelErrorText` 仍从包根导出，实现搬到 `cause.ts`，行为不变。
- `KernelTranscript.problems()` 的 `reason` 从中文改成英文：它只给诊断日志用。
- 消息视图段不再画最近会话与“新对话”：删掉类型 `MessagesRecentSession` 与视图段里对应的入参；名单底部的“Bot / 会话”两页也去掉了，会话列表改由宿主的独立视图放。

### 新增

- 派出去的活：`AgentWorkTray`（输入框上面的汇总、清单与“看一件”，停靠区经插槽 `dock` 放进来）与 `AgentWorkGroups`（按 Bot 分组的会话列表），类型 `AgentWorkView`、`AgentWorkTrayView`、`AgentWorkDetailView`、`AgentWorkStepView`、`AgentWorkGroup`，动作 `work.*`。`AgentConversationView` 多了 `tray` 与 `followUp`：给了 `followUp` 时输入框换成追问这一件。
- 名单顶行的加号：`AgentMessagesList` 收 `addBot`（类型 `MessagesAddBot`），浮层内容是 `AgentAddBot`；联系人的第二行可以由宿主给 `status`（等你点头、在做）。

- `AgentSessionPanel` 多了 `deletable`：给了时行菜单有“删除…”，发出新动作 `session.delete`；列表条目多了 `unread`，有没看过的回复时标题前画一个点。
- 第一屏只有最近对话、没有起手式时，说明改成“从最近对话继续写，或在下面输入”，不再提“下面的指令”。
- 工具调用多了 `code`（失败码）与 `failure`（宿主按码写给用户的一句）。`createKernelTranscript` 的选项 `toolFailureTextOf({tool, code, details})` 给出这一句；工具详情先写它，再写工具交回的原文。不给选项时界面与以前一样。

## [0.4.0] - 2026-12-15

### 不兼容的改动

- 要求 `@notnotype/nb-ui` `^0.5.0`，并新增依赖 `@notnotype/nb-layout`（消息视图的分栏用它）。nb-ui 0.5 把弹窗改了名、分成挡页面的 `ModalDialog` 与不挡页面的 `FloatingWindow`（升级见 nb-ui 的 `docs/migration-0.5.md`）；本包对外的组件名、属性与事件没有因此改名，但 `AgentModelCatalog`、上下文详情与分支树改画成 `FloatingWindow`，开着时页面仍可操作，点窗口外面不再关闭，见“改动”。
- `StatusItemEntry`（注册表 `statusItems` 的一项）多了必填的 `side`（`"left"`、`"right"`）与 `title`，另有可选的 `description`、`defaultVisible`、`source`。已登记状态栏项的宿主要补这两个字段，否则类型检查报错；`defaultVisible` 缺省为关，用户在设置或状态栏右键菜单里勾上才显示，不再一登记就显示。
- `createAgentViewRegistry` 现在拒绝目标是面板的顶栏动作（`headerActions` 里 `target.kind` 为 `"panel"`），抛 `TypeError`：视图还没有按面板 id 打开面板的实现，以前登记了也只是点了没反应。改成发出 `action` 的目标。
- 几个联合类型多了成员：`SystemMessageSource` 加了 `"reloaded"`、`"context_cleared"`，`AgentViewAction` 加了 `composer.fill`、`thinking.reset`、`statusLine.toggle`、`statusLine.openSettings` 与 `composer.stop` 的 `clearQueue`，`image.preview` 的图片请求（`ViewAction`）加了带 `url` 的一种。对这些类型做穷尽检查（`switch` 末尾断言 `never`）的宿主代码要补分支。
- `ComposerView.resume`（宿主给 `ctx.composer.resume`）由可选布尔改为必填的 `ResumeState | null`（`"interrupted"`、`"error"`、`"error-fix"`、`"error-wait"`）：宿主要写显式的 `null`，原来给 `true` 的改给 `"interrupted"`。
- `RunView.retry` 的 `resumeAt` 可以为 null（请求在途），多了可选的 `cause`；它从第一次重发起一直留到这一轮有结果，不再只在等待期间有。用 `resumeAt` 算倒计时的宿主要处理 null。
- `ChainSummary` 与 `TurnMetrics` 多了必填的 `phrases`（折叠的过程行与整轮摘要里的“一句话”，见“新增”）：自己构造这两个类型的宿主要补 `phrases: []`，否则类型检查报错。

### 新增

- 出错后继续：转录器的 `continuable()` 对以 `error` 收口、最后一轮没有正常结束的运行给出继续态（按原因分三档），重发中的助手气泡末尾画一行重发提示。包根导出 `Cause`、`ResumeState`、`retrySeconds`、`causeLine`、`causeName`、`causePhrase`，以及继续码表 `errorResumeState`、`FIX_CODES`、`NO_CONTINUE_CODES`（与 nb-harness 的 `noContinueCodes` 一致，由契约测试核对）。
- 模型请求查看器：`./vue` 导出 `AgentRequestTrace`。受控视图，看每次模型请求发了什么、回来什么、用时与用量、为什么失败，带筛选、排序、消息页收起相同前缀、与另一次请求比较和全文查找；列表、详情与全文由宿主给，操作经 `action`（`request.select`、`request.load-content` 等，类型 `RequestTraceAction`）交回。包根导出记录的形状（`RequestTraceRow`、`RequestTraceDetail` 等）与 `matchesQuery`，助手消息多了 `request`（第几次请求），宿主据此从对话打开查看器。
- “消息”视图：`./vue` 导出 `AgentMessages`、`AgentMessagesList`、`AgentMessagesSegment` 与类型 `MessagesSegmentPlacement`。聊天区加借给工作台侧轨的视图段（收着是头像列，展开是 bot、新对话与最近会话的完整列表，联系人可置顶）；数据形状 `MessagesContact`、`MessagesContactSection`、`MessagesRecentSession`。
- 状态栏按设置显示：`./vue` 导出 `AgentStatusBar`（设置页预览用同一个组件），`AgentConversationView` 新增 `statusBar`、`statusLine` 属性。内置上下文、用量、费用、模型与推理档四项，加上宿主登记的项，每项可放左或右、调次序、显隐；右边放不下时从前往后收进“…”悬停；有 `statusLine` 时右键出勾选菜单并发 `statusLine.toggle`、`statusLine.openSettings`。包根导出 `resolveStatusLine`、`statusLineCatalog`、`toggleStatusItem`、`moveStatusItem`、`BUILTIN_STATUS_ITEMS` 等纯函数供设置页用。
- 对话的头改为三列，由 `AgentConversationView` 新增的 `newSession`、`headTargets`（把三列送到工作台面板头里）、`headWindowDrag`、`sessionsOpen`（与事件 `update:sessionsOpen`）、`draftProfile`、`closable`（与事件 `close`）控制；输入框里按 Esc 发新事件 `escape`。新增 `sessions`、`head-trailing` 两个插槽，分别放会话列表（点标题展开）与头右列最前的宿主入口。
- 没有消息时的第一屏：`welcome` 属性（`AgentWelcomeView`：欢迎标题、最近对话、开场指令）。点开场指令发 `composer.fill`，宿主据此换掉输入框里的字；包里的 `applyComposerAction` 已处理它。
- 轮与轮之间的按天与未读分隔线：`ctx.dividers`（`DividersView`：`day`、`unreadFrom`）。
- “插进来的消息”：带 `display` 的扩展事件与宿主提醒（命令写的事件、后台任务回执、插件提醒）在分轮视图里自成一组，画成信息条目加可展开的卡片；`KernelIssuer` 多了宿主一种（`kind: "host"`，带来源插件与名称），`SystemMessageView.modelVisible` 为 `false` 时标“仅你可见”；另有“重取开场”“清空上下文”两种线（`reloaded`、`context_cleared`）。
- 输入框：排队区画留着的话与“继续”（`queued` 项可带 `author`、`editable`、`removable`、`held`，`interaction.continuing` 标宿主正在继续）、“停止并清空排队”（`interaction.stopClearing`）、乐观消息“前面还有 N 条”（`ahead`）、插件的斜杠命令（`interaction.slashCommands`）、模型用不了时的提示卡（`availability` 为 `profile-unavailable` 时可带 `title`、`icon`，卡里写明卡在哪、按钮直达设置）。
- 模型选择器重做：`ComposerView` 多了 `groups`（服务商分组）与 `effort`（思考档的完整状态，`ComposerEffortView`），动作 `thinking.reset` 回到“跟随”默认档；角色与模型可带图标（`ComposerIcon`）。宿主经 `AgentViewRenderers.icons`（`AgentIconPort`）解析服务商与角色图标，没有注入时画首字母块。
- 表情支持：`AgentViewRenderers.promptBareness`（只有表情的用户消息不画气泡）；点回复与用户消息里的表情打开大图（`StickerPreviewRequest`，`PromptTextViewPortProps.onStickerActivate`）；提示词菜单项可带 `imageUrl`、`appendSpace`，菜单可设 `hideWhenEmpty`；输入框工具栏登记项的 `placement` 多了 `after-add`，并可给 `popover`（在按钮旁开弹层，收 `ToolbarPopoverProps`）。`PromptEditorPortExpose.focus` 多收 `"keep"`。
- 固定会话（bot 的主对话）的用法档：`ctx.interaction.placement` 为 `dock` 时阻塞的待处理事项也进停靠区、输入框不隐藏；`canCreate` 为 `false` 时头上不画新建、不画最近对话；会话带 `SessionView.identity` 时仍画第一屏（头像、名字与起手式，没有最近对话）。头像由 `SessionView.avatar` 给，头上画它而不画 Profile 图标。
- 嵌套调用与工具卡片：`ToolCallView` 多了 `children`（工具在代码里调的子调用，卡片下画子行、副标题计数）、`startedAt`（运行中的卡片显示用时）、`toolId`、`argsPreview`、`approvedBy`（详情末行写放行来源）。注册表的工具卡片可按 `toolIds` 精确认工具 id（先于工具名），`resolveTool(toolName, toolId?)` 多收可选的工具 id，包根导出 `GENERIC_TOOL_RENDERER`。
- 审批向导：第一行写宿主给的“为什么问”，嵌套调用的向导标题写明外层工具（`within`），规则询问没有“以后都允许”（`always: false`）；工具详情末行写放行来源。
- 内核适配器：`createKernelTranscript` 的选项类型是 `KernelTranscriptOptions`，新增 `pinned`、`approvalTextOf`；新导出 `NOTICE_SUMMARY_CHARS` 与 `KernelNotice`、`KernelApproval` 等类型；`createHarnessTranscript` 产出的 `ToolCallView` 带 `toolId`；新导出 `modelErrorText`，宿主在消息流之外写模型出错原因时用。
- 消息流根上标 `data-nb-agent="skip"`，Agent 的页面快照不列消息内容。
- 工具渲染项（`ToolRendererEntry`）多了可选的 `labelOf(call)`（按这次调用给卡片标题，不给就用固定的 `label`）与 `phrase(calls)`（折叠的过程行里这一类调用的一句话，只用于非探索类，返回 null 就不写）；包根导出 `rendererLabel(renderer, call)`。`ChainSummary` 与 `TurnMetrics` 多了 `phrases`（整轮收起后的摘要行也写这一句；必填，见“不兼容的改动”）。几个渲染器给出同一句话时只写一次，这些调用仍算作有一句话，不进“其余操作”。
- 宿主提醒：`ctx.reminders`（`HostReminderView[]`，每项 `{id, text, action?: {label, disabled?, busy?}}`）画在状态栏的提醒块里，与断线、费用告警并列；有 `action` 的块是按钮，点击发 `reminder.act {id}`。放不下时文字用省略号截断、动作词与断线等原有提醒完整保留，左边第一项很宽时它先收起；读屏区在同一会话里提醒增减时播报，换会话不播。
- `SessionView.identity`（可选，`{name, avatar?}`）：有归属的会话（bot 的主对话）由宿主按归属方的联系人给名字与头像，读不到时不给。只有没有消息时的第一屏会用它；顶栏仍读 `title` 与 `avatar`。
- 第一屏在会话不能发言（`availability` 不是 `ready`，例如岗位不可用、已归档）时起手式不可点、悬停写原因，标题行右边是 `availability.actions` 的按钮，点了发 `availability.act`（会话档同样生效）。
- 审批向导的卡片按 `PendingApprovalView.toolId` 认工具，`title` 与 `summary` 由宿主给：显示名撞名的工具（例如写设定与内置的写文件都叫 `write`）不再互相带着选，缺 `toolId` 时仍按显示名回退。

### 改动

- `AgentModelCatalog` 改画成 nb-ui 的 `FloatingWindow`：不挡页面、可拖动；点窗口外面不关；勾了还没加入时按 Esc 或点“取消”先问“放弃没保存的修改？”。属性与事件不变。上下文详情与分支树同样改为浮动窗口，开着时再点入口只把它提到最上并重新取数。
- `AgentSessionPanel` 不再按今天、昨天、更早分组，按宿主给的顺序（最近活动在前）排；作品范围（当前作品、全部作品）并入过滤菜单，原来搜索行里的范围按钮没有了；搜索框带放大镜、过滤按钮在框内右端，每行打开会话的按钮带 `data-session`。`now` 现在只用来写时间列。
- 状态栏不再标 Agent 模式与审批模式（看输入框工具栏上的控件）；缺省布局是左边上下文、右边用量与费用，窄时放不下的项收进“…”。提醒类（运行阶段、等批准、费用告警、断线）总显示。
- 对话头去掉面包屑与两条横线：子会话只有返回上一级，没选会话写“新对话”；消息流离开顶部后顶端渐隐。
- 文字选择：消息流里的消息、工具输出与提示可选可复制，宿主在根上默认不可选时也成立；按钮、折叠标题、欢迎页与空态不可选。
- 错误块的文字按原因写并带状态码（“模型服务繁忙（503）。”“模型服务的网关出错（502）。”“和模型服务的连接断了。”等），不再统一写“网络连接出错，请稍后重试”；错误块只写原因，下一步写在输入框占位里。费用上限的错误不再写“调高上限后可继续”，首事件超时的错误改为指向设置里的时限。压缩失败的提示文字没有变。
- 待发消息的叫法统一：运行中 Ctrl/⌘+回车发的、等这一轮结束才发的叫“稍后发送”（英文 Send later，原来叫“排队”），补充说明不变，两种合起来叫“待发消息”（英文 pending messages）。输入框占位、发送键标题、列表标签与读屏名、停止菜单“停止并清空待发消息（N 条）”、暂停头行“已暂停 N 条待发消息”都按这套写；暂停头行的英文按单复数分写（`composer.queued.held_one`、`held_other`，中文同步改成 `held_other`），使用方自己覆盖目录的要跟着改键。
- 轮用时（`TurnMetrics.durationMs`）只算各次运行自己跑的时间：转录器给出各次运行在跑的区间（`KernelTranscript.runSpans()`），宿主放进上下文的可选字段 `ctx.runSpans`，一轮的用时是这些区间与这一轮起点到终点的交集之和，出错、被停止或进程被杀之后到点继续之间的空档不计；不给 `runSpans` 的宿主照旧整轮都算。被打断的运行在它最后一个事件之后到关闭之间的时间也不计入，所以崩溃重启后的用时偏小、不偏大。旧会话刷新后显示的用时可能变小。
- 被停止的一轮只写一次“已停止”：角色行不再画状态标签，保留内容末尾那一行；出错、等待回答的标签不变。
- 没有注入提示词编辑器时的后备输入框（`PlainPromptEditor`）：空态占位单行不折行，放不下时在框边缘切掉（Chromium 不给原生文本框的占位画省略号）。
- 角色行：Agent 一侧写会话的 Profile 显示名（`SessionView.profileName`，例如“写作助手”“星璃”），为空才写角色表里的“助手”，用户一侧写“我”；两种用法档相同。角色名不再全大写、不再加宽字距。原来写角色表里的泛称 Assistant 的宿主，界面上会看到岗位名。
- 计数用词统一：整轮摘要与带子调用的卡片里数工具调用的都写“N 次操作”（卡片运行中写“已做 N 次操作”，同类调用的分组同），英文 “N action(s)”；整轮摘要里数模型回复的一项由“N 次请求”改为“N 次模型调用”（英文 “N model call(s)”），状态栏与请求查看器里的“请求”不变。默认角色名改为“我”与“助手”（中文界面原来写 You、Assistant）。自己覆盖了这些文案键的宿主不受影响。

### 修复

- 工具卡片的路径取工具结果里记下的地址（主项目的文件是 `project://…`），不再显示参数里的 `session://` 之类；自动转后台的命令画成后台命令卡片。
