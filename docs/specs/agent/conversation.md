---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: agent.conversation
owners:
  - nbook.agent
---

# Agent 的对话界面

## 目标与非目标

把纯受控的对话视图（[`ui/agent-conversation-view.md`](../ui/agent-conversation-view.md)）接到新内核，在工作台里用起来：作者在右栏和 Agent 对话、切换会话、批准写入、回答提问、看上下文和费用。

不承诺：

- 横屏方案、一键切换布局、布局预设：等布局包，开发者体验后再定。这里只保证对话能放到编辑区；
- Agent 模式另做；就地编辑时加新图；
- 按块采纳改动、收件箱：随历史接入；
- 搜对话内容：只搜标题和说明；
- 刷新页面时正在生成的那条从头补发：刷新后从下一个增量接着显示，这条写完时换成日志里的全文；

## 术语与参与者

- **宿主**：`nbook.agent` 的浏览器入口。持有当前窗口的当前会话，把日志与帧合成视图要的 `ctx`，把视图的 action 换成远程指令。
- **当前会话**：一个对话位置（右栏的视图或编辑区的页面）正在显示的会话。运行期间每个窗口各选各的，两个窗口开同一会话看到同一份；刷新后回到这个位置最近切到的会话（两个窗口共用这份记录）。
- **向导**：审批向导与提问向导，等用户时替换输入框的位置。
- **中断的会话**：当前路径的最后一次运行以 `interrupted` 结束，之后还没有新一轮。

## 输入与前置条件

贡献：

| 贡献点 | id | 默认位置与说明 |
|---|---|---|
| `workbench.views` | `nbook.agent.conversation` | 右栏，“消息”视图（输出 2；planned：标题“消息”、声明 `replaces: ["nbook.agent.sessions"]`，以前的会话面板并进来） |
| `editor.pages` | `nbook.agent.conversation` | 编辑区的“Agent 对话”，和视图同一个宿主组件；命令 `nbook.agent.open-in-editor` 打开它 |
| `workbench.statusbar-items` | `nbook.agent.activity` | 右侧；`when` 是公开状态 `nbook.agent/attention`（planned：在跑、等你处理或有新消息；之前是 `nbook.agent/active`） |
| `projects.desk` | `nbook.agent.desk` | 书房案头看板娘那一格上的入口与滑出聊天（planned，输出 54）；只在书房画，书架画出来时才加载 |

视图与页面用同一个宿主组件，没有打开项目时也能用（产物放 `session://`）。浏览器入口 `onStartup` 激活，只放声明与活动条目，视图与宿主用到时才加载；Lab 窗口不启动活动条目。

## 输出与可观察行为

### 会话

1. 新建会话用 `nbook.agent.main`，目录里不隐藏、可用的 Profile 多于一个时先选。会话归属当前打开的作品。没有当前会话时第一次发送自动新建。
2. 会话面板是同一个组件，放在消息视图的“会话”一页与编辑区页面头里的下拉里。每行是 Profile 图标（`agent.profiles` 声明的 `icon`，没写用缺省，名字在悬停提示）、标题、时间、说明、状态（运行中、等你处理、已中断），按最近活动排，不按日分组（planned）。列表不含有归属的会话及其后代（[`sessions.md`](sessions.md) 输出 25）。

   **消息视图**（开发者 2026-11-18 定，版式见输出 57）：右栏的视图里是聊天区，列表在借给侧轨的视图段里，分 Bot 与会话两页：bot 一页列各归属插件（输出 53）的联系人（[`bots/view.md`](../bots/view.md)），会话一页是会话面板。没有打开会话、停在 bot 一页时写“选一个 bot 开始聊天”，盖住聊天区（第一屏在盖层下面，看不到也点不到）。（planned）视图的计数是各归属插件联系人的未读合计（[`workbench/views.md`](../workbench/views.md) 输出 17）。
3. 面板顶部一行只有搜索框（只查标题和说明）与新建按钮，过滤按钮在搜索框里的右端。过滤菜单最上面一组单选是作品范围（当前作品、全部作品），下面选 Profile、显示已归档；选了的条件是过滤按钮上的条数（选了“全部作品”也算一个），菜单里能一次清除，清除时回到当前作品；有没有选，面板高度都不变。改名、归档、恢复在每行悬停的菜单里。
4. 切换会话只换这个对话位置的当前会话，不影响别的窗口。当前会话被归档时位置还显示它，输入框只读，可以恢复。

### 对话

5. 打开会话：先订阅 `frames` 并缓存；取 `snapshot`，得 `head`、`leaf` 与会话级基线；固定这个 `leaf` 分页取 `path`；处理缓存，seq 不大于 `head` 的日志帧丢掉，`snapshot` 返回之前的状态帧丢掉。内联放不下的事件经 `eventChunk` 拼回，按 seq 保序。收到 `leafChanged` 按新叶子重取路径，不把各分支的日志接在一起。重连后（`onResync`）按现在的快照与路径整份重建：比按 seq 用 `log` 补（[`sessions.md`](sessions.md) 输出 8）多读一次路径，但回退、切分支不用另外处理。
6. 发送走 `send`，运行中走 `enqueue`（回车插话，Ctrl/⌘ 加回车排队）；排队中的消息显示在待处理区，能删，能取出到输入框改了再发。用户消息先乐观显示；明确被拒时撤掉，文字放回输入框并说明原因；连接断开、结果未知时标出来，可以重发或移除。停止走 `abort{keepQueue: true}`，排队的消息留着；状态栏显示“正在停止”和用时，超过 10 秒提示工具没有响应，以快照的状态收口。停止的第二个选项与乐观消息见输出 49。
7. 模型与推理档选的是这个会话的设置（`changeSettings` 的 `core.model`、`core.effort`）。选择器（[`ui/agent-conversation-view.md`](../ui/agent-conversation-view.md) 的“带角色的选择器”）列“跟随默认”（`core.model: null`）、模型角色（`core.model: "role:<id>"`，[`models/service.md`](../models/service.md) 输出 8）与启用、可用、有凭据的模型；当前选中的不合格也列出并标“不可用”。实际模型、窗口、推理档来自快照的 `model`（会话没选档时，角色的默认档就是实际档，来源标“角色”，规则见 [`models/service.md`](../models/service.md) 输出 18）。模型服务不在时选择器隐藏。
8. 审批模式菜单：每次询问（默认）、放行写入、自动判断、全部放行，写 `core.approvalMode`。“每次询问”的说明是“读取与只写会话自己目录的调用不问，其余每次都要批准”；设置里权限规则页的固定说明（[`agent/permissions.md`](permissions.md) 输出 22）用同一组说明。
9. 中断的会话不单独提醒：输入框占位文字变成“上次运行已中断。按回车继续，或输入内容后继续”，发送按钮换成继续。空着按回车走 `start`，写了字走 `send`。发出之后恢复原样。有留着的话时的继续见输出 50。

### 审批与提问

10. 运行等用户时向导替换输入框的位置：贴在消息流底部，往上滚时浮在内容上；贴底时不盖最后一条。最高占视图的 60%，内容内部滚动，内容区最少 8 行高，放不下时整体滚动。表面和其它浮层相同（磨砂）。输入框隐藏但不卸载，草稿还在。
11. 模型一条回复发起多个要审批的调用时，向导一步一个，标“第 1 / 3 个”，和提问一样作答：每步选批准、本会话都批准或拒绝（可带附言），能来回改，全部选完才能提交。“全部拒绝”随时可点，可带一段附言。可以收起成一条小条，写等什么、第几个，没有批准按钮；这时不能发新消息，要先处理它。出现时焦点到向导容器（不落到批准按钮），有读屏播报，没有焦点陷阱；收起后焦点到展开按钮，答完回输入框；Esc 只收起。
12. 审批显示工具与目标。`edit`、`write` 用只读查询 `approvalPreview` 取改前改后，用 `DiffView` 显示，一次改多个文件时按文件分节，过大或读不了的写明原因；命令显示等宽代码块，工作目录与超时一行小字；别的工具列出参数的键与值（这里只有参数，没有 schema，nb-form 的展示态也只能画成 JSON 框）。“本会话都批准”的按钮写明要记住什么（`git diff *`），不能记的没有这个按钮（[`agent/permissions.md`](permissions.md) 输出 18）。向导第一行写这次为什么问（输出 63）；“本会话都批准”“以后都允许”按询问的来源显示或不显示（[`agent/permissions.md`](permissions.md) 输出 28），停靠区的事项同样。按钮：批准（`allow`）、本会话都批准（`allow-session`）、拒绝（`deny`）。附言框写了字就是拒绝，这段话交给模型，这时批准不可点。“本会话都批准”同时选中这批里同一个工具的其余调用。一批审批是一起问的，还没执行：同一个文件前面有别的调用、预览算不出来时写明，并显示参数。
13. 提问一次 1 到 4 题，单选或多选，总带“其它”；带表单的题用 nb-form 的编辑态。提交走 `resolve{answer}`（`text` 是拼好的人话，`data` 是逐题的回答），“停止这一轮”走 `abort`。已答的答案在提交前可以来回改，切走标签再回来还在，未提交的只在这一批里保留。
14. 别的窗口先答了，这个窗口的向导跟着消失；答复撞上 `already-answered` 时不报错。（planned）撞上时在向导或停靠区的位置提示一句：`decision` 是 `expired` 写“已过期”，其余写“已在别处处理”。

### 状态栏

15. 输入框下面一行小字。左边先是数据项（缺省只有上下文圆环与百分比：90% 起变红，分母是快照 `model` 的窗口，不知道时只显示绝对数），后面是提醒：运行阶段与用时（请求中、生成中、执行工具、正在压缩、正在停止）；等重发（第几次、还等多久）；等你批准或回答；费用告警；断线时的连接状态。右边是数据项，缺省是累计 tokens、输入、输出、缓存命中、费用，图标与轮末用量相同，明细在悬停。数据项可以由用户开关、排序、换边（输出 45）。窄时先收右边、从前往后，右边收完再收左边的数据项、从后往前，都收进右边最前面的“…”，悬停写它们的文字；提醒不收，都收完还放不下才截断。Agent 模式与审批模式不在状态栏标出，看输入框工具栏的控件（[modes.md](modes.md) 输出 11）。单价未知时不显示费用，为 0 显示“免费”。
16. 上下文占用是最近一次模型回复的输入、缓存读取与缓存写入之和，即下一次请求至少要带的量。压缩后到下一次回复之前，取压缩后的估算加放回的量（估算不含系统提示与工具，所以比真实值低，下一次回复后会跳回）。
17. 累计费用到告警线（快照的费用与设置 `warnCost` 算）时费用那一项变色，左边写“超过告警线”；有没有单价的请求时费用项的悬停写“这个模型没有单价，费用上限对它不起作用”。累计跨回退，含失败与后台用途。
18. 运行结束的码显示成人话：`cost-limit`、`tool-call-loop`、`empty-reply`、`thinking-loop`、`first-event-timeout`。等重发时收到带 `retry` 的 `modelFailed`，丢掉那次的半截文字。

### 工作台状态栏条目

19. 空闲时不显示。有运行中或等用户的前台会话时显示“Agent：1 运行中 · 1 等你处理”，等用户时用警告色；点击打开对话位置并切到那个会话，优先切到等用户的。“运行中”数有会话在跑的根会话——根自己或它的任一后代在跑都算一个；“等你处理”数在等用户的会话，含子会话；按 `activity` 条目的 `root` 算。点击时等用户的是子会话就切到它。

### 压缩

20. `/compact [要求]` 走 `compact`。没有会话时不新建，说明还没有对话。被拒时文字放回输入框并说明原因：`nothing-to-compact`、`no-compaction-model`（文字提示到设置里给“压缩”角色绑定模型）、`read-only`。运行中受理（`next-boundary`）时说明“将在这一步结束后压缩”，运行结束时清掉。结果未知只说明，不重发。对话模型不可用时输入框只读，这时不能手动压缩。
21. 只压缩的运行不算上一轮的一部分：上一轮不展开、不转圈；停止显示“压缩已停止”，失败显示压缩没成功、对话没动、可以换压缩模型或开新会话，都不改上一轮回复的状态。
22. 解析到的模型跟着变：模型库变了（绑定角色、设密钥、改模型）或会话的 `core.model`、`core.effort` 变了，不用重开会话，状态、窗口与推理档就跟上：未绑定的说明消失、能发送。运行中也一样，运行状态、队列与正在生成的那条都不动。
23. 缓存命中率是累计的缓存读取除以输入、缓存读取、缓存写入之和；读写都是 0 时不显示，不写 0%：有的服务商不报缓存。
24. 上下文详情：点状态栏的圆环或缓存命中、或顶栏菜单打开，内容见 [`ui/agent-conversation-view.md`](../ui/agent-conversation-view.md) 的“上下文检查器”。数据来自 `preview`，打开与刷新时才取，不调模型；算不出（`preview-unavailable` 等）时写原因。开着时不跟着运行自动刷新。
25. 改写历史（可写、没归档、空闲时才有入口，运行中不可点）：按消息在树上的位置精确选回退目标，不按文字猜。重试助手的回复：退到那次模型请求之前（`after-step`）再 `start`；重试用户的话：退到这一轮第一次请求之前。编辑：用户消息就地变成编辑器（补充说明不能编辑），发送走这一轮 `before-turn` 的 `rewind{resend}`。从此处分支：只退不发；用户的话退到它之后，回复退到它之后（下一步之前或这一轮结束处）。原来的路径都还在。选不到目标或被拒时说明原因，对话不动。
26. 分支切换：`branchPoints` 查到的分叉里，当前路径走的那个孩子之后第一条消息上有“‹ 2/3 ›”，几处分叉落在同一条消息上时取最近的那处；切换走 `switchBranch`，运行中不可点。打开、切分支、运行结束时重新取。
27. 分支树：顶栏菜单打开，内容见 [`ui/agent-conversation-view.md`](../ui/agent-conversation-view.md) 的“分支树”。数据经 `treeNodes` 分页读，读的时候不挡对话；选中后切换走 `switchBranch`（落到那条分支最近写入的末端）。
28. `@` 引用：按名字与标题（内容文件夹里的条目显示标题）在几处一起找文件：作品（至多 20 条）、当前会话的 `home/`、当前 Profile 的笔记、当前会话的临时目录（各至多 8 条），按这个先后排，几处都查到了才出列表。条目说明是来源名与相对那一处的路径，作品的只写路径。选中后插入 `[名字](全局地址)`（`project://路径`、`sessions://<会话 id>/home/路径`、`profiles://<Profile>/路径`、`temps://<会话 id>/路径`），fork、换 Profile 后仍指同一个文件，模型按地址读。别的会话的文件不在这里，从资源管理器拖进来或右键引用（输出 60、61）。一处的目录还没建出来算这一处没有文件；一处查失败只少那一组，几处都失败时菜单上说明；一处可找的都没有（没有作品，也还没有会话）时说明。同一处同一个查询 10 秒内再用不重查，过了先照样显示、同时重查，到了换成新的。就地编辑里也能用。`$` 列这个会话的 Profile 能用的 Skill，选未初始化的先问要不要初始化，点标签打开它的 `SKILL.md`（[`skills.md`](skills.md) 输出 26–28）。
29. 草稿按会话存在浏览器本地，至多 10 条、30 天过期，打字时攒 0.5 秒写一次，切会话前先写；切到别的会话不带过去，切回来还在，发送后清。读回来之前用户已经打了字时不盖掉。另一个窗口看不到（接受）。还没有会话时打的字留在输入框，第一次发送才建会话。上方向键翻的是当前路径上用户说的话，最新在前，去重，至多 50 条；补充说明与命令不算，回退掉的分支不在路径上也不算。
30. 斜杠命令：`/new` 新会话，没发的字不带过去；`/fork` 复制当前路径成新会话并打开，运行中被拒时说明、字放回输入框，结果未知时说明，再执行一次用同一个指令 id，不多建；`/rename 标题` 改标题，没写标题时说明；`/model [文字]` 打开选择器，有文字时打开模型库并填进搜索；`/compact` 见输出 20。`/plan`、`/mode` 另做。`/reload` 见输出 65；`/clear` 只在 bot 档，见输出 66。
31. 附件：选择、粘贴、拖入图片与文件，没有会话时第一次加附件就建会话（几个一起加只建一个；正在新建（新建命令、第一次发送）时等它、传到它建出的会话里，不另建；建好之前用户去了别的会话时不抢界面，空会话留着；建不成时这个附件标失败，不重试）。不限张数，单个 25 MB，超了在附件条上写原因，失败的能重试。切会话时草稿的附件清掉（包括从没有会话的草稿打开已有会话），迟到的上传结果不算。发送时只带文字里还有标签的附件，一个标签一项，并算好范围（[`harness/runtime.md`](../harness/runtime.md) 输出 82）；代码片段、转义与围栏里的地址不是标签。明确被拒时附件随文字放回输入框；结果未知时重发带上原来的附件。模型不支持图片时也能加，发送时换一行字。编辑重发带上原来的附件。兜底标题去掉附件的标签。
22. 输入框 `/` 菜单只列宿主支持的命令。
32. 模型能力提示：会话的 Profile 声明了 `modelNeeds`（[`contributions.md`](contributions.md) 输出 14），解析到的模型缺看图、缺思考或窗口小于 `minContext` 时，输入框上方写缺什么，发送照常可用。模型找不到时走“没有模型”的处理；窗口未知不算小于。

60. 从资源管理器把行拖到输入框上：输入框画成落点（根上带 `data-agent-reference-drop`，边框与底色换成落点的颜色），离开、放下、取消时撤掉；放下后把每个被拖的源写成 `[名字](全局地址)` 插进去（一起选中的文件夹与它里面的项只算文件夹；名字是地址的最后一段，文件夹也一样；几个之间与末尾各一个空格），焦点在输入框里时插在光标处，不在时插在末尾，之后焦点在输入框。图片也是引用，不复制成附件。只有指针在能写的输入框上才算：输入框以外（消息列表、头）与只读的输入框不收，照旧按资源管理器的规则（[`workbench.files-explorer`](../workbench/files-explorer.md) 的“拖动”）。
61. 命令 `nbook.agent.reference-files {addresses}`（1 到 100 个地址）把这些地址照输出 60 的写法插进当前对话（输出 59）的输入框并给它焦点；当前对话在收起的右栏或后面的标签里时先带到前面。会话还在加载时等它能写再插；输入框只读、被盖住（选 bot、主对话还在取）或藏着（等用户回答）时不插，交回失败并发一条提示。没有画着的对话时先展开右栏的消息视图、交回成功，它的对话画出来后再插，那时插不进只发提示；展开不了消息视图时交回失败并发提示。资源管理器的右键菜单经 `explorer.context` 加“引用到对话”，作用于这次右键的整个选择（根行没有）。

### 子代理与后台任务

33. 子代理卡片：`agent_spawn`、`agent_send`、`agent_answer` 的调用各画一张卡，是常显的节点（`node`，与提问、任务清单一样切开思维链）：卡头是 Profile 图标、子代理名、工具次数与用时（等宽数字，进行中每秒走）、状态、打开子会话；放不下时先截子代理名，数字与按钮不动；下面一行是状态的说明。`agent_spawn` 的卡片按调用的 `invocation` 认子会话（不认 fork 出来的）；`agent_send`、`agent_answer` 的卡片按参数里的子会话 id 认，运行按结果的 `runId` 认，还没有结果时认 `tree` 项里 `runInvocation` 是这次调用的那次运行。找不到子会话时（例如 fork 出来的父会话里复制过来的卡片）按调用自己的结果画，没有终态的写“状态未知，打开子会话核对”。状态与那一行按调用与子代理两方面定：参数还在生成写“正在准备”；派发失败（图标与名字取参数里的 Profile）写失败原因，打开按钮不可用；调用被拒写“没有派出”；参数不合 schema 写“参数不对，没有派出”；调用 `unknown` 且按运行找不到时，找不到子会话写“不知道派没派出”，找得到写“状态未知，打开子会话核对”；子代理运行中写正在做什么（最近一次工具调用的动作名与对象，例如“读取 第二章.md”；还没有工具调用时写“正在思考”）；等用户写“等你批准：动作名”“等你回答：…”或“等你切换模式”。动作名是对话视图里这个工具的名称（与思维链那一行相同），视图没有登记这个工具时写工具名；对象是地址时只写最后一段。等父 Agent 写“在问：问题”（`tree` 项的 `question.text`）；完成写结果第一句，没有结果句时写“已完成”；出错写“出错：原因”；中止、中断写“已停止”“已中断”；数据还没到写“正在启动”。终态依次取：调用自己的结果是终态时用它；父会话里后来的工具结果（`wait`、`agent_send` 等，形状见 [`jobs.md`](jobs.md) 的“边界与兼容”）中同一次运行的终态，宿主按 `runId` 建索引；`tree` 项 `runs` 里同一次运行的收口原因；`runs` 里那次运行带着回复首句（`line`）时，完成写这句首句（同调用自己的结果），没有时写“已完成”；都没有时取 `tree` 的现况（[`subagents.md`](subagents.md) 输出 21）。卡片高度不随文字与状态变：那一行放不下截断；不自动展开；点这一行看结果全文，全文区限高、区内滚动。还有进行中的卡片（子代理运行中、等用户、等父 Agent）的那一轮不自动收起，用户手动收起照常。
34. 后代的待处理事项：后代会话等用户的审批、提问与模式切换请求停在输入框上方的停靠区（输出 37），不进本会话的向导、不替换输入框、不抢焦点；出现时经视图常驻的读屏播报区报出，文字带来源。每个事项用与审批、提问、模式切换向导相同的内容，标题写“子代理「名字」要……”，图标换成子代理 Profile 的，标题行有打开子会话的按钮；标题放不下时省略号截断，计数与按钮固定在右边。每个事项单独提交，发给它所在的会话；预览、“本会话都批准”“以后都允许”的规则都按它所在的会话。另一处先答了，这里跟着消失；没答成功时在会话的提示里写原因，所选保留。已选、已写的只在确认已答时清掉（应答成功、收到它已结算、或一份完整的 `tree` 里这个后代在而事项不在），数据重取中、订阅重建时保留。
35. 子会话的顶栏与作者：子会话的顶栏左边是返回，只有图标，切到父会话；中间是子代理的图标与子会话标题，仍是会话下拉的触发（[ui.agent-conversation-view](../ui/agent-conversation-view.md) 的“顶栏”）。路径上的 `input`、`steer` 带 `by` 是会话的，那条话标成那个会话的 Profile 名与图标，用户在子会话里说的仍是“你”；重载后照样。
36. 后台命令卡片：`shell` 带 `async` 的调用画一张卡（参数生成完才定成这种卡）：卡头是命令、任务 id 与用时、状态，在跑时有“停止”（远程 `killJob`）；下面一行，运行中是输出的最后一行，结束后是退出码与行数，右边是输出文件的地址（点了打开）。点这一行展开看输出的最后若干行（`jobTail`），运行中跟着更新；限高、区内滚动。还没有任务 id 时按调用的状态写：等审批或正在登记写“等待开始”，被拒写“没有执行”，参数不对写“参数不对，没有执行”，没登记成就出错写错误。卡片按结果的 `details.jobId` 认任务；数据来自 `jobs`，任务已不在任务中心时（取过、重启后）来自 `jobStatuses` 读的 `status.json`，一个会话打开时一次读齐（[`jobs.md`](jobs.md) 输出 9、10）；展开时才取 `jobTail`，运行中至多每秒一次；运行中的卡片同输出 33 不随整轮收起。跑过门槛自动转到后台的 `shell`（结果带 `details.autoBackground`，[`builtin-tools.md`](builtin-tools.md) 输出 31）也画这张卡，转之前是普通的命令卡；（planned）卡头注明“自动转到后台”。`wait`、`kill`、`jobs` 是过程里的一行；`ask` 带 `async` 的调用也是过程里的一行（“提问”加题干），在停靠区回答。
37. 停靠区：消息流与输入框之间的一块，放异步提问与后代的待处理事项（输出 34）：用与同步向导同一套内容（多题、单选多选、“其它”、表单、审批的预览），不替换输入框，输入框照常能发；一次显示一个事项，标题行有“第 n / m 个”与上一个、下一个；没有“全部拒绝”“终止本轮”。能收起成一条，写有几个、第一个的前半句。最高为整个对话视图高度的 40%，内容区内滚动。在排队消息与可用性提示的上面。本会话的同步向导出现时（它在消息流里贴底、替换输入框），停靠区收成一条，排在向导下面；向导消失后停靠区回到用户原来的展开或收起。阴影与圆角按停靠的面（nb-ui 设计语言“停靠的面不用浮层的阴影档”），收起与展开、亮色与暗色都一样处理。停靠区与同步向导的界面状态各存一份、按会话存，切走再回来还在。
38. 会话面板里的子会话：子会话嵌在父会话下：父会话第二行右边“N 个子代理”是折叠开关（与打开会话的按钮并列，不嵌套）；收起时有子会话等用户，父会话行写“子代理等你处理”；个数与提醒按全部子会话算，不受过滤影响。子会话每个一行（图标、名字、说明、状态），挂在父会话标题下面，跟父会话在同一个日期组；父会话按自己与后代中最近的活动排序。展开记录由宿主持有，面板关掉再打开还在。展开有三种来源：用户手动展开或收起；当前会话的祖先、有子会话等用户的、搜索或过滤命中子会话的祖先会自动展开，自动只在这些条件变化时生效一次，之后用户手动的优先。命中子会话时它的祖先照样列出（弱化，读屏说明它只是上级）。父会话被归档或不在当前范围时，它的子会话不在顶层列出。
39. 切到子会话：卡片、停靠区、会话面板里的“打开子会话”在当前对话位置切过去，与切换会话相同（输出 4）。
40. （已删除）
41. 第一屏：没选会话、或会话还没有消息时，对话视图显示第一屏（[ui.agent-conversation-view](../ui/agent-conversation-view.md) 的“消息”）。
    - 标题写“NeuroBook 创作工作区”。
    - 最近对话取顶层、未归档、本作品范围的会话，不受会话面板的搜索、Profile 过滤与“显示归档”影响；有会话没消息时不含当前会话。按最近的活动排，子会话的活动算到它的顶层会话上。“查看全部（N）”的 N 是这些会话的条数。第一屏出现时（切到没有消息的会话、新建）重新取一次；取不到时保留上一次的，不另报。
    - 试试这些取会话的 Profile 声明的开场指令（[contributions.md](contributions.md) 输出 21）；没选会话时取新会话会用的 Profile。
    - 点一条指令，文字换掉输入框里原有的；有会话时与打的字一样存成草稿。
42. 模型不可用的提示卡：模型解析失败时，输入框上方画提示卡（[ui.agent-conversation-view](../ui/agent-conversation-view.md) 的“输入框与待处理区”），写明卡在哪里，按钮直达对应的设置；输入框只读，模型选择器仍可用。按顺序取第一个符合的：
    - 模型服务的快照已读到，一家服务商都没有：标题“还没有可用的模型”，按钮“添加服务商”，打开服务商页并打开添加对话框（[models/settings-pages.md](../models/settings-pages.md) 输出 18）。没选会话时只判这一条；别的几种要有会话才知道选中了什么，建会话后才出。
    - 角色没绑定（`role-unbound`，带角色）：标题“‘写作’角色还没绑定模型”，说明“主创用‘写作’角色的模型对话。”，按钮“去绑定”，打开模型角色页并定位到这个角色。
    - 没有密钥（`no-credentials`，带服务商）：标题“DeepSeek 还没有设置密钥”，说明里有角色时写“‘写作’角色绑定的模型要用 DeepSeek 的密钥。”，没有时写模型；按钮“设置密钥”，打开服务商页、选中这家并聚焦密钥框。
    - 其余（`unknown-model`、`no-model`，或没带角色、服务商）：标题写原因，按钮“打开设置”，打开模型服务分区。
    - 角色名取模型服务的角色表（内置角色按界面语言），服务商名取模型服务的快照，查不到时写 id；角色与服务商来自解析失败的结果（会话快照的 `model`，[harness/runtime.md](../harness/runtime.md) 输出 77）。模型服务的快照变了、会话的模型重新解析了，卡跟着换。
43. 子代理管理：顶栏右列（[ui.agent-conversation-view](../ui/agent-conversation-view.md) 的 `head-trailing`）有子代理入口：机器人图标加个数；当前会话没有后代时不画。
    - 个数是全部后代的行数，含 fork 出来的，与浮层里的行数一致。有等你处理的后代、或有没看过的出错时，入口右上角一个红点。
    - 点开是浮层：标题行写“子代理”与汇总“N 个 · M 个在跑 · K 个等你处理”（为 0 的两项不写）；每个后代一行，按派生关系缩进：图标、名字（Profile 名，查不到写“子代理”）、任务（子会话的标题）、第二行与右边的状态。底部一行“点一行进入子会话；运行中的悬停可停止。”
    - 状态与子代理卡片（输出 33）同一套文字：运行中、等你处理、在问父 Agent、已完成、出错、已停止、已中断；还没运行过的写状态未知。第二行：等你处理写审批的动作或提问；运行中写“N 次 · 用时”与当前一步，子树太大、动态字段被截掉的只写状态；已收口的取这次运行的结果（[sessions.md](sessions.md) 的 `runResult`），完成写回复的第一行，出错写按错误类别的那句话。结果在浮层打开时才取，同一次运行只取一次；取到之前、取不到时只写状态。
    - 点一行切到那个子会话（同输出 39），浮层关掉。运行中的行悬停或聚焦时出停止按钮：只停这次运行，与在那个子会话里按停止相同（子会话与排队的消息都保留），孙代理同样能停；停不成时在会话的提示里写原因。
    - 出错未看：最近一次运行以错误收口的是出错。插件激活之前收口的算看过；打开浮层时列出的出错算看过；切到某个子会话时，它在这之前的出错算看过。右栏与编辑区页面的对话共用一份。
44. 对话写在面板头上：消息视图停靠在右栏时，聊天的头接管面板头的标题区（[workbench/views.md](../workbench/views.md) 输出 19）：左列只留返回（planned），中间写会话的图标与标题，右列是子代理入口（输出 43）与更多（planned：子代理入口前面是插件经 `agent.headActions` 加的按钮，例如日程，[`contributions.md`](contributions.md) 输出 27），内容顶上不再另画一条顶栏。“新对话”在视图段里，按标题不开列表，列表由侧轨展开（输出 57）；拖动、键盘拿起与右键菜单仍是面板头的。面板成了标签条等不给标题区时，头回到内容顶上，开着的菜单不丢；标题区回来时头再回到面板头。编辑区页面的对话头照旧画在内容里。
45. 状态栏的可选项与设置：状态栏的数据项（[ui.agent-conversation-view](../ui/agent-conversation-view.md) 的“状态栏”）由用户设置 `nbook.agent/statusLine`（用户层，`{order?: string[]; visible?: Record<string, boolean>; side?: Record<string, "left" | "right">}`，`additionalProperties: false`，`order` 至多 64 项、每项非空串）决定显隐、次序与在哪一边，全局一份，跟着人走，不分会话。缺省（没有这个设置）时与此前完全一样。目录是内置四项（上下文、用量、费用、模型）加插件经贡献点 `agent.statusItems`（[contributions.md](contributions.md) 输出 22）加的项。宿主把设置交给视图的 `statusLine`，处理 `statusLine.toggle`：只改被点的那一项的 `visible`，次序与边不动，整份写回用户层，改回缺省的值时去掉这个键，设置变成空对象时写回空对象；写失败走现有的设置写入通知。写入都走同一个写入队列，连点几下不会互相盖掉，别处抢先写了就按新值再求一次。每一项都能放到另一边：`side` 只记与目录不同的边，插件声明的一边是缺省，用户没换过的项随声明走；换回原处时去掉这个键。缓存倒计时不内置：要的人自己写成插件的项，项的组件拿到完整的 `ctx`（最近回复的时间、模型与缓存读写量都在里面）。
46. 状态栏的设置页与右键菜单：设置里有分区“状态栏”（AI 一组，只在用户标签下可用）：顶上是一条预览（用样本数据画的状态栏，随设置变）；下面“左边”“右边”两组，每行一个拖动柄、勾选、说明与“上移”“下移”按钮，插件的项标“插件”。拖动是实时布局（[ui.sortable-list](../ui/sortable-list.md)）：被拖的行跟手，邻居让开，不画落点线，可以拖到另一组；空的一组显示“拖到这里”作落点；拖动中不写设置，松手写一次，Esc 回原样；放下后的次序留到写完，写失败回到原样并走设置写入通知。上移、下移在“左边接右边”这一串里挪一位：右边第一项上移到左边最后，左边最后一项下移到右边第一；只有左边第一项没有“上移”、右边最后一项没有“下移”（停用）。每次改动写一次设置（同输出 45）。状态栏上右键的勾选菜单与这一页读写同一份设置，菜单最后的“状态栏设置…”打开这个分区（`nbook.settings.open` 的 `section`）。
47. 恢复方式：用户设置 `nbook.agent/resumeMode`（用户层，`"merge" | "keep" | "followups"`，缺省 `"merge"`），在设置的“运行可靠性”分区，点继续时现读，三项写作“合并一起发”“保留原插话与排队”“按排队顺序”。合并时各条按入队顺序、之间空一行，附件随各自的文字保留；合并出的一条是普通的新消息，显示在消息流末尾，前面有宿主的话先跑时标“前面还有 N 条”。
48. 排队区（[ui.agent-conversation-view](../ui/agent-conversation-view.md) 的“输入框与待处理区”）的数据来自快照与日志的缓冲区条目（[`agent/sessions.md`](sessions.md) 输出 22）：每条带发出者，会话、宿主排的只能取消（`remove`），用户自己的能编辑（取出到输入框，`remove` 之后放进草稿，重发是新话）；留着的显示“已暂停”与原因，原因按 `cause` 与 `heldBy` 取文案：`end` 是 `completed` 写“上一轮已结束”，`finished` 写“交出结果之后”，`error` 写“上一轮出错”，`aborted` 按停的人写“你停止了这一轮”“派它的 Agent 停止了”“<来源名>停止了”，`interrupted` 写“上次运行被中断”；`queued` 写“空闲时排的”，带码时写“运行没开起来：<码的说明>”；认不出的写“上一轮没有正常结束”。状态栏的活动只把只有用户能放行的留着的话算作等你处理（`heldBy` 是用户，或用户自己的话留着），会话列表的行在这时也标出来；只看打开着的会话，服务端重启后没打开过的会话里留着的话要打开它才看到（已知限制）。
49. 停止的第二个选项：缓冲区里有用户自己的话（就绪或留着）时，停止键右边接一段下拉箭头，菜单里“停止并清空排队（N 条）”走不带 `keepQueue` 的 `abort`，N 是缓冲区里的全部条数（用户的停止清空全部）；停止进行中这一项不可用。空闲时 Ctrl/⌘ 加回车排的话等于发送。乐观消息按受理它的 `commandId` 确认，不按先后。
50. 有留着的话时的继续。占位文字与发送键见 [ui.agent-conversation-view](../ui/agent-conversation-view.md) 的“输入框与待处理区”；排队区头上的“继续”与空着按回车是同一个动作。宿主按恢复方式（输出 47）调用内核：

    | 情形 | 合并 | 保留原插话与排队、按排队顺序 |
    |---|---|---|
    | 空闲，只有留着的话，空着继续 | 用户留着的话不少于两条时，合成一条走 `send{replaces}`；少于两条走 `resume{mode: "keep"}` | `resume{mode}` |
    | 空闲，留着的话加中断的运行（`interrupted`，被停止与出错的不算），空着继续 | 先 `start` 接着跑，再在这次运行里照上一行合并发出 | `resume{mode}`（内核先接着跑） |
    | 空闲，写了字 | 用户留着的话与这句合成一条走 `send{replaces}`（没有用户留着的话时走 `send`）；有中断的运行时同上一行，先 `start` 接着跑 | `send{release: mode}` |
    | 运行中，点头行的“继续” | 同第一行（`send` 进在跑的运行） | `resume{mode}` |
    | 运行中，写了字回车（插话）或 Ctrl/⌘ 加回车（排队） | 不合并：`enqueue` 照常发，内核放行用户留着的话、保持原模式 | 同左 |

    继续是一个操作：进行中（含两步之间）头行的“继续”与发送键不可用；`start` 失败（含结果未知）时停下、说明原因，不再发；第二步之前这次运行已被停止或已收口时不再发 `send{replaces}`，说明原因；`send{replaces}` 得 `input-stale` 时只重读快照、重新合成、再发一次 `send`，不重做 `start`；再失败时说明原因；合成的那一条结果未知时，“重新发送”沿用它的 `commandId` 与参数（含 `replaces`）。被拒或失败时只把用户这次写的字放回输入框，空着继续时不放回合成的文字。停止进行中“继续”不可用。合成：用户留着的条目按入队顺序，之间空一行，附件与粘贴块的 `#N` 按文字写法整体重新编号；宿主、会话的话不合并，由内核在合成的那一条前面放行，乐观消息的“前面还有 N 条”就是它们的条数。

51. 提醒。排队区（输出 48）在缓冲区的话之后列出待发的提醒：标签“提醒”加来源名（宿主写它的 `label`），正文是摘要；只能取消（走 `removeNotice`），只有发送方能撤回的（快照里带 `senderOnly`，例如后台任务的回执，[`jobs.md`](jobs.md) 输出 13）连取消也没有。门开着、或有运行（下一次请求就带上它们）时这几行是普通的就绪行；门关着又没有运行时它们按留着画，原因写“你继续时一起送出”，计进头行的“已暂停 N 条”，“继续”与空着回车走 `resume`（只有提醒时也开一次运行，[`harness/runtime.md`](../harness/runtime.md) 输出 114）。提醒取走之后在消息流里是一条系统消息（`source: "reminder"`），标签“提醒 · <来源名>”，正文折叠、点开看全文。会话发的提醒，来源名写那个会话的 Profile 名，同输出 35 里会话发的话（planned）。
52. **档位按会话的归属。** 有归属的会话（会话头带 `owner`）按 bot 档（编辑区页面不开它们，见输出 53；[ui.agent-conversation-view](../ui/agent-conversation-view.md) 的用法档）：顶栏写归属插件给的身份（名字与头像；（planned）找不到时回落到会话标题与 Profile 图标）；没有新建与第一屏；不能改写历史（编辑、重试、从此处分支、分支树、归档），命令只有 `compact`、`plan`、`mode`、`reload` 与 `clear`（输出 65、66）；等你处理的事都在停靠区，输入框照常可用；发送一律走 `send`（不走输出 50 表里最后一行的 `enqueue`）：运行中带投递方式（回车插话；（planned）Ctrl/⌘+回车排队），有挂着的同步事项（（planned）这个会话自己的，不含异步提问与后代会话的）时带 `settlePending: "deny"`，输入框上方提示“发出会拒绝 N 项”；结果未知后的重发带上同样的两项。归属在打开会话时读（插件级一张表，几个位置共用），（planned）读到之前按这一档、显示加载中；读不到会话头记打开失败（`header-unreadable`，可重试），不当成没有归属，恢复“最近的会话”时也不清记录。同一个宿主在两档之间切换时，停靠区与向导的状态按会话记，不串。
53. **归属插件。** 浏览器入口的贡献点 `agent.sessionOwners`（（planned）只收浏览器入口的贡献，贡献 id 以贡献方插件 id 开头，每个插件至多一条，第二条不接、记诊断；声明不用），实现是 `SessionOwnerProvider`：`contacts`（`{id, name, avatar?, unread, seenSeq, last, sessionId}`，响应式；`seenSeq` 是“看到”的位置，（planned）未读还没数完时为 null；另有 `unavailable`：联系人现在不能用时是原因文字，能用时为 null）、`state`（联系人读到没有）、`reload()`、`open(id)`（取主对话，交回会话 id）、`seen(id, seq)`。会话头 `owner.plugin` 按贡献句柄对上，联系人不自带插件 id。入口：
    - 消息视图 bot 一页点联系人：没有模型时不调 `open`，聊天区盖“没有模型”引导；`open` 期间盖“正在打开”，失败盖原因与“重试”；点了别的之后，较早的结果不再打开；
    - `nbook.agent.focus-session`（状态栏活动条目、请求页、子代理卡片）：会话有归属（（planned）或远程 `ancestors` 的根带 `owner`，[`subagents.md`](subagents.md) 输出 25）时揭示消息视图并在那里打开，否则照旧按上次用的位置；视图或页面揭示不了、会话头读不到（`session-not-found`、`log-corrupt`、`needs-migration`）时命令交回失败（带原因），不交回成功（后台任务清单的“打开”据此提示，[`workbench/background-tasks.md`](../workbench/background-tasks.md) 输出 25）；（planned）打开之后读快照的失败仍画在视图里；编辑区页面把有归属的会话转给它时等它的结果；
    - 编辑区页面的宿主不开有归属的会话，交给 `focus-session`；
    - 在 bot 的聊天里打开子会话：就地打开（会话档），头上祖先路径的根写身份名，点它回主对话；
    - 联系人不能用：聊天区（消息视图与书房的滑出聊天）选中的联系人带 `unavailable` 时，不画它的会话（已经开着的退订、消息与输入框都不在），盖这段原因与“重试”（调 `open`）。`open` 的失败是归属插件标明的“联系人不能用”（bot 的 `bot-unavailable`，[`bots/view.md`](../bots/view.md) 输出 3）时仍是这个盖层，换成这次带回的原因；别的失败照上面的盖层。`unavailable` 变回 null、盖层还是“不能用”的时候，自己调一次 `open`，照常打开，不用点；普通失败的盖层不因此自己重试。较早发出的 `open` 结果晚于联系人更新到达时不盖过更新后的状态；
    - 按会话 id 进主对话的入口（上面的 `focus-session`、状态栏的条目、恢复上次停在的会话）：会话 id 是某个联系人的主对话（联系人的 `sessionId`）时，同点那个联系人：联系人带 `unavailable` 就盖原因，不订阅这个会话；联系人列表还在读（`state` 是 `loading`）时等它读完再定（不设上限：一直读不完就一直等，已知限制），读失败时照常打开；等待期间（联系人列表、取主对话、等模型）用户换了会话或新建了会话，这一次作废，不顶掉用户的；同点联系人，所以没有模型时同样是“没有模型”的盖层（没配模型的用户启动时恢复上次停在的 bot 主对话，看到的是这个盖层而不是对话，已知限制）。子会话不受影响（只认主对话的 id）；
    - 状态栏的 Agent 活动条目：没有在跑与等你处理时写“N 条新消息”（联系人未读合计），（planned）点了打开第一个有未读的联系人的主对话（开发者 2026-11-20 定：右栏收起时入口角标看不到）。
    看到：消息视图的聊天区开着有归属的会话、视图可见、窗口有焦点、没有盖层时，把已应用的日志 seq 交给它的归属插件的 `seen`。

54. **书房的看板娘入口与滑出聊天。** 书房（没有绑定作品的窗口）没有视图区，`nbook.agent` 向书架的 `projects.desk`（[workbench.bookshelf](../workbench/bookshelf.md) 输出 22）贡献一个叠在案头看板娘上的入口（开发者 2026-11-20 定）：
    - 代表谁：（planned）按提供者表的次序，第一个有联系人的归属插件的第一个联系人。没有联系人（归属插件停用、联系人读不到或还没读到）时是不能点的看板娘，读不到时悬停提示原因。
    - 角标：看板娘右上角，有未读时是计数（与入口角标同一种，超过 99 写 99+）；有等你处理的事（按会话树的根算，同输出 53 的 bot 一页）时换成警示色的“!”；都没有时不画。
    - 气泡：（planned）看板娘下方、右对齐、尖角对准猫，单行截断、最宽 260px。等你处理时写警示色“等你处理”；否则有未读时写联系人的最后一句话；都没有时不画。案头窄于 720px 时不画气泡，只留角标。读屏名同头像列（“星璃，3 条未读”“星璃，等你处理”），最后一句话只在气泡里。
    - 表情：有等你处理的事时看板娘换成提问的表情，其余时候空闲；（planned）在跑不换。
    - 点看板娘：从右边滑出面板（nb-ui `SidePanel`，（planned）420px，书房不压暗、点外面不关），里面是这个联系人的主对话，取法与盖层同输出 53（没有模型、正在打开、打不开）；面板里没有会话时盖“找不到这个 bot”（会新建会话的第一屏在盖层下面，看不到也点不到）。对话的头画在面板里，右列最后是“关闭”，没有会话列表；（planned）子代理入口照常，进了子会话后头上的路径回主对话。
    - 面板有自己的宿主（第三个对话位置），（planned）不恢复、也不记“最近的会话”，命令不会落到它。面板开着期间借用这个宿主。
    - 关闭：头上的“关闭”、Esc（焦点在面板里或看板娘上时；输入框里按 Esc 也关，补全菜单开着、输入法组字时除外）；面板开着时看板娘多半被盖住，宽窗口里露在外面时再点它也关。关闭后焦点回到看板娘；打开后对话可用时焦点放进输入框（（planned）用户已把焦点挪走时不抢）。（planned）键盘 Tab 在面板里循环，出口是 Esc 与“关闭”。
    - 联系人消失时关面板；（planned）关面板时作废在途的打开。
    - 看到：面板开着、窗口有焦点、没有盖层时，同输出 53 交给归属插件。
    - 桌面窗口自己画标题行时，面板让出那一行，不压住窗口按钮。
55. **未读线与按天的线。** 有归属的会话交给视图 `ctx.dividers`（[ui.agent-conversation-view](../ui/agent-conversation-view.md) 的“分轮视图”）：按天的线都画；未读线只标“这次打开时就已经未读”的回复，定下来就不再挪（开发者 2026-11-22 定）。普通会话不给，画面不变。
    - 这次打开：宿主打开另一个会话（点联系人、启动时恢复、从活动条转来），或书房面板打开（输出 54；已经开着同一个主对话时也重算）。可用性条上的重试、借用放开后重新订阅（视图收起再展开、面板关了再开都可能是这种）沿用这次的线。进子会话再经头上的路径回主对话也是又一次打开，回来时看过的线已经收掉（已知限制）。
    - 读联系人的“看到”出错时记诊断 `agent.conversation-owner-failed`，这次不画未读线，聊天照常打开。
    - 基线：这次打开之后，联系人的 `seenSeq`（`OwnerContact`，未读还没数完时为 null）第一次读到时拍下，之后不再读：自己交的“看到”要等服务端往返才改 `seenSeq`，拍到的是交之前的位置。未读一直没数完（补数失败）时拍不到，不画线，这时角标也是空的。
    - 线在哪：基线拍到、路径读完之后算一次，已加载的消息里第一条日志 seq 大于基线的计数消息（[bots.main-conversation](../bots/main-conversation.md) 输出 7 的口径：不带工具调用的最终回复）；之后到的回复（看着时到的、失焦时到的）都不画线。没有这样的消息时这次没有线。
    - （planned）消息视图与书房面板各算各的：一处看过，另一处已经定下的线不收。
    - （planned）打开时照旧停在最新的内容，不滚到未读线。
56. **首屏指标。** 有归属的会话，从宿主开始打开（含重试与重新订阅）到快照与路径都应用完、视图画出下一帧（对话组件挂上时已经读完的，从挂上起等下一帧；同一次打开只记一条），（planned）写诊断 `agent.conversation-painted`（info），带 `sessionId`、`owner`（插件 id）、`position`（`view`、`page`、`desk`）、`reattach`、`events`（快照的 `head`，与 `bots.main-opened` 的事件数同一口径）、`messages`（画出的消息条数）与 `ms`；超过 2,000 毫秒另写 `agent.conversation-paint-slow`（warning）。（planned）不含点联系人之后取主对话的时间（那段由 `bots.main-opened` 记）。开始与画出时页面都可见、期间没有隐藏过才记；画出之前换了会话、宿主关掉或对话组件卸载不记。
57. **消息视图的侧轨版式**（[侧栏的侧轨](../../proposals/workbench-side-rails.md)）：消息视图只停右栏或单独浮动（[workbench/views.md](../workbench/views.md) 输出 22），视图里只有聊天（头、消息、输入框），外加借给侧轨的视图段（[workbench/views.md](../workbench/views.md) 输出 21）。停靠时聊天的头照旧接管面板头的标题区（输出 44），内容里不另画一行头。
    - **收着**：bot 一组（圆头像（planned）；当前 bot 是头像侧边一条竖条；未读是数字徽标；等你处理形状与未读不同，是 warning 色（planned）；太多时并成“+N”）；一条短线；新对话与最近会话一组（方块写标题首字，悬停与键盘聚焦给全名（planned）；当前会话描边；当前会话永远占位，其余按最近活动、随高度只在末尾增减；普通会话不画未读（planned））。区域隐藏或拖到零时“当前”退成弱描边。展开按钮在最上面（浮动窗里在“回到停靠”下面）。底段：“全部 bot”（汇总徽标：未读合计，有等你处理时 warning 色）、“会话历史”。
    - **展开**（缺省 300，上限 420；下限 200、展开时聊天区下限 320（planned））：就是现有的 bot 列表与会话面板（输出 2），排序与搜索范围照旧，行的样子：bot 是 IM 行（第二行是最后一句话，在跑时写“正在……”，等你时另标，有未读数；在跑蓝字、等你黄字、未读在右（planned）），会话照会话面板（种类图标、标题、说明、状态、子代理个数），按最近活动排、不按日分组。没有窄列；顶上不再有页签，第一行是搜索（会话页照会话面板，输出 3），行末是收起按钮；底部是横的导航：“Bot”（未读合计，有等你处理时另标；未读用中性色的数字、等你处理 warning 色（planned））与“会话”，当前页强调色（planned）。展开的过渡里收着时底段的两个按钮移成这条导航（[ui/workbench-layout.md](../ui/workbench-layout.md) 输出 50 的“展开时的版式”；planned）。“全部 bot”“会话历史”展开并切到对应页、聚焦搜索；已展开时点导航只切页。搜索词两页各自保留；搜索框里 `Esc` 先清空，已空时把焦点交回聊天输入框，不收起。
    - **最近会话**由独立的查询供给（顶层、未归档、本作品范围，按最近活动），不靠完整列表刷新、不受历史筛选影响。
    - **打开**：侧轨与列表里打开或新建对话走一个定位到消息视图的揭示通道：区域隐藏或拖到零时显示区域，别的面板最大化时先退出最大化，在消息视图里打开，不经上次的对话位置，在途的打开不在新选择之后覆盖它（planned）；“看到”仍按聊天的有效可见、窗口焦点与没有盖层算；打开之后焦点交给聊天输入框。命令“搜索会话”等同“会话历史”。
    - **浮动**：视图段画在窗的右边缘，顶格让给“回到停靠”（[ui/workbench-layout.md](../ui/workbench-layout.md) 输出 51）；头只写标题与动作（planned）。展开后的版式同停靠。
    - 没有打开会话时 Bot 页的首屏盖层照旧，给一个按钮（等同“全部 bot”）。
58. **打开消息里的文件。** 文件改动标签与消息里的引用、链接在编辑器里打开（[workbench.editor](../workbench/editor.md) 输出 70）：
    - 改动标签用工具结果里记下的全局地址（[`agent.resources`](resources.md) 输出 21），写失败的那一项不列；还没有结果时按参数里的地址。
    - 单数地址（`session://`、`tmp://`、`profile://`）按消息所属的会话与它此刻的 Profile 改写成全局地址再打开；全局地址与别的方案原样。会话头的快照还没到、不知道 Profile 时，`profile://` 原样交给编辑器，编辑器说明打不开。归属插件登记的单数地址（bot 主对话里的 `bot://`）按消息所属会话的归属改写（[`agent.resources`](resources.md) 输出 22），例如 `bot://memory/a.md` 打开 `bots://<bot id>/memory/a.md`；会话没有这样的归属或还不知道归属时原样交给编辑器。
    - `project://` 指消息所属会话的作品：窗口绑定了作品、而这个会话属于另一部作品时不打开，提示“这个文件属于另一部作品，到那部作品的窗口里打开。”；窗口绑定了作品、而会话没有作品时也不打开，提示“这个会话不属于任何作品，打不开作品里的文件。”；同一部作品或读不到会话头时照常打开；窗口没有绑定作品时不读会话头，交给编辑器（编辑器说明没有打开作品）。
59. **当前对话。** 工作台上最近获得焦点（或在里面按下指针）的那个对话位置（右栏的消息视图、编辑区的对话页面、书房的滑出聊天）是当前对话；还没有当前对话时，第一个画出来的位置就是，之后画出来的不抢。当前的位置卸掉（同一位置画着几份时最后一份卸掉）时，退回最近获得过焦点、还画着的那个，没有获得过焦点的就退回还画着的任一个，都没有时没有当前对话。当前对话开着的会话 id 与它的 Profile 经公开状态交出（见“边界与兼容”），资源管理器据此标出与跟随（[workbench.files-explorer](../workbench/files-explorer.md) 的“挂载方案的根”）。

62. **等用户的期限到了**（planned）：内核按过期结算的事项（[`harness/runtime.md`](../harness/runtime.md) 输出 125、126）：
    - 工具调用的详情：码 `expired` 写“你不在，到期未批准”，`expired-run` 写“你不在，这次没有再问”，不写成“被规则拒绝”；
    - 向导与停靠区：到期的事项消失，原处留一条“已过期”的占位（写工具与目标，提问写第一题），聊天有效可见（同输出 55 的“看到”）时显示过之后，用户下一次发话、点占位上的“知道了”或切走会话时消失；
    - 提问工具的结果按 [`builtin-tools.md`](builtin-tools.md) 输出 25 的 `ask-expired` 显示。

### 审批的来源

63. **为什么问**：审批向导与停靠区事项的第一行按询问的来源（[`agent/permissions.md`](permissions.md) 输出 27 的 `cause`）写，不认 `reason` 里的固定串：

    | 来源 | 第一行 |
    |---|---|
    | 你的规则（`rule`，`layer: "user"`） | “你的规则要求询问”；规则写了说明（`reason`）时接“：{说明}” |
    | 这本书的规则（`layer: "project"`） | “这本书的规则要求询问”，同上 |
    | `gate` | “{模式名}模式下只改会话自己的目录，这次调用要你批准”（模式名按 `cause.mode` 取，是问的那一刻、那个会话的模式） |
    | `confirm-writes` | “改用户设置总要问” |
    | `rules-invalid` | “这本书的规则文件读不了，写入与执行都要问” |
    | `approval-mode`，`ask` | “审批模式是“每次询问”” |
    | `approval-mode`，`allow-writes` | “审批模式是“放行写入”，运行命令要问” |
    | `reviewer`，`escalated` | “审批模型转给你：{它的理由}”；没有理由时“审批模型转给你” |
    | `reviewer`，`failed` | “审批模型这次没有给出判断” |

    没有 `cause` 的询问（旧日志、别的宿主）照现在显示 `reason`。`cause` 读不懂的（种类不认识、字段缺或类型不对，或是表里没有的组合）按没有 `cause` 算，不报错。第一行是内容区的第一行：在标题行（工具与目标）之下、命令与预览之前，一行放不下时换行，不截断，随内容区滚动。

64. **放行来源**：工具调用的详情里加一行小字，写这次是怎么放行的，取自 `toolStarted.approval`（嵌套调用取 `nestedToolStarted.approval`）：

    | 来源 | 文字 |
    |---|---|
    | `by: "user"` | “放行：你批准的” |
    | `rule`，`layer: "user"`、`"project"` | “放行：你的规则”“放行：这本书的规则” |
    | `rule`，`layer: "session"` | “放行：本会话批准过”，带 `label` 时接 “ · {label}” |
    | `own` | “放行：会话自己的目录” |
    | `read` | “放行：只读” |
    | `approval-mode`，`allow-writes` | “放行：审批模式“放行写入”” |
    | `approval-mode`，`yolo` | “放行：审批模式“全部放行””；有 `overrode` 时接“，略过了一次询问（{被略过的来源在输出 63 里的第一行}）” |
    | `auto-writes` | “放行：审批模式“自动判断”下写作品不问审批模型” |
    | `reviewer`，`allowed` | “放行：审批模型批准” |

    没有 `cause` 又不是 `by: "user"` 的（旧日志）不显示这一行；`cause` 读不懂的同输出 63，按没有 `cause` 算。被拒绝、没开始的调用没有这一行。

### 重取开场与清空上下文

65. **`/reload`**：会话档与 bot 档都有，走内核的 `reload`（[`harness/runtime.md`](../harness/runtime.md) 输出 131），重新读一次开场快照：内置 Profile 是规则文件（[`builtin-profiles.md`](builtin-profiles.md) 输出 4），bot 的人设与常驻记忆（岗位 Profile 摆在哪个槽位都一样，[`bots/memory.md`](../bots/memory.md) 输出 5）同样重读。没有会话时不新建，说明还没有对话。受理后消息流里多一条“已重新读取规则文件”（bot 档“已重新读取人设与记忆”）的分隔线（来自日志，[ui.agent-conversation-view](../ui/agent-conversation-view.md) 的“消息”）。被拒时文字放回输入框并说明原因：`running` 说明“运行中不能重新读取，先停止”（停在没跑完的运行上时同样），`read-only` 同输出 20；结果未知只说明，再执行一次用同一个指令 id。
66. **bot 的 `/clear`**：只在 bot 档，走内核的 `clear`（[`harness/runtime.md`](../harness/runtime.md) 输出 132）。还是同一条主对话：不新建会话，主对话 id 照旧由 bot id 定（[`bots/main-conversation.md`](../bots/main-conversation.md)）；旧消息留在消息流里，后面是一条“已清空上下文”的分隔线，模型之后只看到重新取的 Profile 内容（含人设与常驻记忆）与新的话。不弹确认。被拒与结果未知同输出 65，`running` 说明“运行中不能清空，先停止”。未读线与按天的线照旧；bot 的 `/compact` 不变。会话档不列 `/clear`，输入它按普通文字发出（[ui.agent-conversation-view](../ui/agent-conversation-view.md) 的“输入框与待处理区”）。
67. **别处嵌的审批模式控件。** `nbook.agent` 的浏览器入口提供服务 `nbook.agent/approvalModeControl`，带按需加载的组件，props `{sessionId, report(subject, failure)}`：四档与名字、说明同输出 8 的审批模式菜单（同一份列表）；值是这个会话的 `core.approvalMode`，订阅会话的帧，对话里或别的窗口改了随即跟着变；选了经 `changeSettings` 写（每次一个新的 `commandId`），回执之前显示这次选的值，失败时回到会话里的实际值并调 `report`（`failure` 的形状同设置窗口的写入失败 `{reason, uncertain?}`，结果未知时 `uncertain` 为真）；会话只读、第一次快照取不到（例如日志读不懂）或运行状态是 `broken`（日志写不进去）时停用，停用的原因写会话交来的原因；已读到值之后再取快照失败不停用，保留上一份值、写诊断 `approval-control-refresh-failed`。订阅被结束时重订一次，重订之后一帧都没收到又被结束才停用；订阅订不上时以会话快照交来的码为停用原因。只读原因不进日志，控件在诊断帧、`reset` 帧、重连之后（`onResync`）与已落日志的 `settingsChanged`、`profileChanged` 项到时重取快照；没有这几种帧的解除只读（例如插件装回后重新装配成功）到下次打开控件才看得到（已知限制）。“Bot”页的“审批模式”一行用它（[`bots/bots.md`](../bots/bots.md) 输出 17）。

## 状态与转换

| 向导状态 | 进入 | 离开 |
|---|---|---|
| 无 | 没有等用户的事项 | 收到 `interactionRequested` |
| 展开 | 有等用户的事项 | 全部提交，或运行结束 |
| 收起 | 用户收起 | 用户展开，或全部答完 |

时序与寿命：

- 宿主按位置放在插件级，组件借用并计数，归零后 30 秒取消订阅：编辑区页面切标签就卸载，也没有关闭信号。未提交的答案、收起状态放在宿主里。
- 切换会话时，正在生成的内容丢弃，进来时按输出 5 重新取。
- 插件停止时对话位置显示停止原因，刷新后回到原来的会话。
- 服务端换进程后浏览器节点是终态（[`runtime/plugin-channel.md`](../runtime/plugin-channel.md)），走现有的重新加载页面，加载后从存储恢复当前会话，会话显示中断的样子。
- 最近用过的会话按位置存在 `nbook.storage` 的本地记录，作品范围按作品分区；会话不在了就显示未选择会话。

## 副作用与数据

只经 `agent.sessions` 的远程指令改会话。界面状态（当前会话、向导收起、面板的过滤）在浏览器本地，不进会话日志。

## 失败与恢复

| 情况 | 显示 | 恢复 |
|---|---|---|
| 会话打不开 | 位置里显示原因 | 重试、选别的会话 |
| 没有模型、没有凭据、角色未绑定 | 输入框上方显示原因，发送不可用；提示卡写明哪个角色或服务商（输出 42） | 卡上的按钮去对应的设置：添加服务商、绑定角色、设置密钥，其余“打开设置”跳到模型服务 |
| 服务端换进程 | 重新加载页面，不丢已写下的内容 | 点重新加载 |
| `already-answered` | 向导跟着服务端的状态；（planned）提示“已过期”或“已在别处处理”（输出 14） | 自动 |
| 发送被拒 | 撤掉乐观消息，文字放回输入框，上方说明原因 | 改了再发 |
| 发送结果未知 | 消息标“未确认” | 重发（同一个指令 id）或移除 |
| 预览查询失败 | 向导写“预览不可用”，显示参数 | 审批照常 |
| 活动订阅失败 | 条目不显示，写诊断 | 刷新 |

## 边界与兼容

- `nb-agent-ui` 仍是纯受控视图，不依赖内核；新内核的适配器在它的核心里，输入是 JSON。nb-story 迁移之前旧适配器留着。
- 公开状态键 `nbook.agent/active`（有会话在跑或等你处理，主题据此换场景，不含新消息）、`nbook.agent/attention`（planned，状态栏条目的显隐：再加上有新消息）、命令 `nbook.agent.open`、`nbook.agent.open-in-editor`、`nbook.agent.new-session`、`nbook.agent.focus-session`、`nbook.agent.reference-files`（输出 61）是公开合同。
- 公开状态键 `nbook.agent/focusedSession` 与 `nbook.agent/focusedProfile`（字符串，输出 59）：当前对话开着的会话 id 与它的 Profile；没有画着的对话、没开会话时为空串，Profile 在会话头的快照到之前也为空串。公开状态只有布尔、字符串与数字，所以分成两个键。

## 验收与 Smoke

1. 真实浏览器、真实服务端、本机端点：右栏打开视图、发一条、看到流式与最终回复、状态栏变化；刷新后回到同一会话。
2. Agent 改文件：向导浮动显示 diff，收起再展开，批准后文件变了；拒绝并附言，模型收到这段话。
3. Agent 用 `ask`：单选加其它、多选、表单各答一次，结果回到模型。
4. 两个窗口开同一会话，一个批准，另一个的向导消失。
5. 服务端在运行中重启：重新加载后回到这个会话，显示中断的样子，回车继续（排着的话显示已暂停，回车先接着跑中断的那一轮，再发出排着的话）。
6. 把对话打开到编辑区页面，文件视图拖到右栏：都能用。
7. Smoke：真实模型跑主创改一个文件，经批准。
8. 运行中排两条话，点停止：两条显示已暂停；写一句回车（恢复方式为合并）：消息流末尾出现合成的一条，先跑它；用停止键旁的箭头选“停止并清空排队”时排着的话都消失。
9. 后台的宿主消息开的运行里，用户停止时留下的两条话一直显示已暂停；点头行的“继续”后它们进在跑的这次运行。
10. 书房：点看板娘，右边滑出星璃的主对话、书房不压暗；看着时到的回复不算未读，失焦时到的算，关上后看板娘带计数与那句话，拿回焦点再打开清零；面板里发附件、@ 菜单压在面板上、文字能拖选；桌面窗口外框下面板头的“关闭”在标题行之下（[bots.view](../bots/view.md) 验收 4）。
11. 消息视图里开着星璃、窗口失焦时她回了一句：计数为 1，这次不画线。拿回焦点、切到别的会话再点回她：那句所在的一轮之前是“以下是新消息”，第一轮之前有“今天”，计数清零；看着时她再回一句，不多出线，线还在原处。
12. 对话里 Agent 写了 `session://plan.md`：改动标签的标题是 `sessions://<会话 id>/home/` 开头的全局地址，点开是写进去的内容；外部改了它，打开着的标签重读；刷新后标签恢复。Agent 写 `profile://` 的文件时，改动标签是 `profiles://<当前 Profile>/` 开头的全局地址。点一个方案认得、挂载点不存在的引用，编辑区开一个标签写“不存在”，编辑区还能用。
13. 引用与改动文件里的 `session://`、`tmp://`、`profile://` 按会话与它的 Profile 改写，全局地址与别的方案原样；`project://` 在同一部作品的窗口里照常打开，在别的作品的窗口里不打开、提示属于另一部作品；没有作品的会话里的 `project://` 在绑定了作品的窗口里不打开。
14. 右栏开着会话 A、编辑区的对话页面开着会话 B：页面刚打开时仍是 A；焦点进了页面时 `nbook.agent/focusedSession` 是 B、`focusedProfile` 是 B 的 Profile；焦点回到右栏时是 A；关掉页面后是 A；都没有时两个键是空串。
15. 真实浏览器、真实服务端：`ask` 下 Agent 写 `session://plan.md` 不弹向导，工具详情写“放行：会话自己的目录”；写作品弹向导，第一行是“审批模式是“每次询问””，两个记住类按钮都在，批准后详情写“放行：你批准的”；用户层有 `touch *` 的询问规则时向导第一行是“你的规则要求询问”，没有“以后都允许”；写 `user://` 时第一行是“改用户设置总要问”，两个记住类按钮都没有；写作品时点“本会话都批准”，再写一次作品，详情写“放行：本会话批准过”（写入工具记整个工具，没有 `label`）；`plan` 模式下运行 `touch a` 且闸门动作是询问时，第一行是“计划模式下只改会话自己的目录，这次调用要你批准”。
16. （planned）会话设了 1 分钟期限，Agent 要写作品、向导弹出；拨钟 1 分钟：向导换成“已过期”的占位，调用详情写“你不在，到期未批准”；点“知道了”占位消失。另一个窗口在到期之后才点“批准”：提示“已过期”。

## 实现合同

- **公开入口**：贡献（视图、编辑区页面、活动条目）的 id，公开状态键与命令（见“边界与兼容”）；宿主与组件不对外导出。
- **owner 与依赖方向**：`nbook.agent` 的浏览器入口。依赖 `nb-agent-ui`（纯受控视图，新内核的适配器在它的核心里）与 `agent.sessions` 的远程指令；`nbook.models` 不在时选择器隐藏。
- **关键不变量**：
  - 打开会话先订阅再取快照，日志帧按 `head` 去重；`leafChanged` 与重连都按新路径整份重建，不把分支接在一起（输出 5，`session-host.test.ts`“打开过程中”“回退”）。
  - 乐观消息只由实时帧确认；结果未知时重发用同一个指令 id，服务端其实受理了也只有一条（输出 6，`session-host.test.ts`“结果未知”）。
  - 宿主按位置放在插件级，组件借用并计数，归零后 30 秒才取消订阅；向导的界面状态在宿主里，这一批答完就清（`session-host.test.ts`“组件都还回去之后”“向导的界面状态”）。
  - 活动条目先订阅后取快照，只数前台会话（输出 19，`session-host.test.ts`“活动条目”）。
  - 消息里的地址只在打开时改写，改写规则与服务端的资源视图共用一份；工具结果记下的全局地址优先（输出 58，`session-host.test.ts`“打开消息里的文件”，nb-agent-ui 的 `builtin-tools.test.ts`）。

## 证据

- 批准依据：w00032 t17 决定与静态稿定稿（[Task README](../../../.agents/works/w00032-agent-integration/tasks/t17-conversation-ui/README.md)），开发者 2026-11-05 批准晋升为 `implemented`；子代理卡片写动作名（输出 33）依据 [t29 的计划](../../../.agents/works/w00032-agent-integration/tasks/t29-ui-polish-after-t15/plan.md)，开发者 2026-11-16 确认计划并批准晋升。子会话顶栏的返回（输出 35）、第一屏（输出 41）、模型不可用的提示卡（输出 42）、子代理管理（输出 43）与写在面板头上（输出 44）：[w00032 t36 计划](../../../.agents/works/w00032-agent-integration/tasks/t36-conversation-panel-redesign/plan.md)，开发者 2026-11-16 确认（t36 决定 1、9）。；输出 45、46（状态栏的可选项、设置页与右键菜单）依据 [w00032 t37 计划](../../../.agents/works/w00032-agent-integration/tasks/t37-status-line-customization/plan.md) 与评审板的决定（t37 决定 1–3），开发者 2026-11-17 确认；输出 15、45、46 的 t38 改动（状态栏不标模式、项可换边、窄时先右后左、设置页用实时布局排序）依据 [w00032 t38](../../../.agents/works/w00032-agent-integration/tasks/t38-status-line-sorting/README.md) 决定 1–6，开发者 2026-11-18 确认；缓冲区条目的就绪与留着、放行、继续与停止的两个选项（本 Task 加的条目）依据 [提案：输入缓冲区](../../proposals/agent-input-buffer-states.md)（2026-11-18 接受）与 [w00043 t14](../../../.agents/works/w00043-neurobot/tasks/t14-input-buffer-states/README.md)，逐句核对后晋升（[核对处理](../../../.agents/works/w00043-neurobot/tasks/t14-input-buffer-states/evidences/promotion-check-disposition.md)）；消息视图、归属插件、书房入口、未读线与首屏指标（输出 2 的消息视图段、52–56）：[w00043 t15](../../../.agents/works/w00043-neurobot/tasks/t15-messages-view/README.md) 的决定 1–9，开发者 2026-11-22 批准晋升；输出 14、44、62 的期限与头上按钮（planned）见 [提案：NeuroBook 的 bot](../../proposals/neurobot.md) 第四节第 7 小节与 [w00043 t10](../../../.agents/works/w00043-neurobot/tasks/t10-schedule/README.md)。
- 批准依据：输出 58、59 与验收 12–14 依据开发者 2026-11-27 在 [w00058 t01](../../../.agents/works/w00058-agent-resources-in-workbench/tasks/t01-resources-design/README.md) 的“决定”（全局地址、当前会话排第一并标出、切换时自动展开）与 [t01 计划](../../../.agents/works/w00058-agent-resources-in-workbench/tasks/t01-resources-design/plan.md)的“关键设计”。
- 批准依据：输出 28 的改写与输出 60、61 依据开发者 2026-11-29 在 [w00058 t02](../../../.agents/works/w00058-agent-resources-in-workbench/tasks/t02-composer-references/README.md) 的“决定”（`@` 只加当前对话自己的几处、引用写全局地址、拖进来的图片也是引用、资源管理器右键加“引用到对话”）与 [t02 计划](../../../.agents/works/w00058-agent-resources-in-workbench/tasks/t02-composer-references/plan.md)。
- 批准依据：输出 30 的 `/reload`、`/clear` 一句、输出 52 的 bot 档命令与输出 65、66 依据开发者 2026-11-30 对 [w00043 t22](../../../.agents/works/w00043-neurobot/tasks/t22-reload-and-clear/README.md) 的决定（`/reload` 所有会话可用；bot 的 `/clear` 留在同一条主对话、画分隔线）；开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。
- 批准依据：输出 53 里的 `unavailable` 字段、联系人不能用的盖层与按会话 id 进主对话的入口依据开发者 2026-12-01 的决定“bot 必须绑定一个 Profile，Profile 不可用 bot 跟着不可用”（[w00043 t09](../../../.agents/works/w00043-neurobot/tasks/t09-bot-memory/README.md) 的“决定”），开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。
- 批准依据：输出 58 里 `bot://` 的改写依据 [提案：NeuroBook 的 bot](../../proposals/neurobot.md) 第四节第 9 小节与 2026-11-30 的决策记录（对话里 `bot://` 的改动标签在编辑器里打开），实现见 w00043 t09，开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。
- 批准依据：输出 8 里“每次询问”的说明、输出 12 里向导第一行与记住类按钮、输出 63、64 与验收 15 依据 [提案：Agent 审批简化](../../proposals/agent-approval-simplification.md) 与 [w00043 t13](../../../.agents/works/w00043-neurobot/tasks/t13-approval-simplification/README.md)（开发者 2026-11-30 选“审批来源在视图层只收宿主写好的文字”），开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。
- 批准依据：输出 67 依据 [w00043 t21](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/README.md) 的“决定”，开发者 2026-12-02 批准晋升，逐句核对见 [`promotion-check-front.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-check-front.txt)。
- 实现入口：[`web/plugin.ts`](../../../packages/neuro-book/src/plugins/agent/web/plugin.ts)、[`session-host.ts`](../../../packages/neuro-book/src/plugins/agent/web/session-host.ts)、[`session-list.ts`](../../../packages/neuro-book/src/plugins/agent/web/session-list.ts)、[`activity.ts`](../../../packages/neuro-book/src/plugins/agent/web/activity.ts)、[`ConversationHost.vue`](../../../packages/neuro-book/src/plugins/agent/web/ConversationHost.vue)、[`SessionPanelHost.vue`](../../../packages/neuro-book/src/plugins/agent/web/SessionPanelHost.vue)；输出 41 到 44：[`web/model-notice.ts`](../../../packages/neuro-book/src/plugins/agent/web/model-notice.ts)（提示卡的选法）、[`web/subagents-panel.ts`](../../../packages/neuro-book/src/plugins/agent/web/subagents-panel.ts)、[`web/components/SubagentsEntry.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/SubagentsEntry.vue)、[`web/ConversationHost.vue`](../../../packages/neuro-book/src/plugins/agent/web/ConversationHost.vue)（头送进面板头）、[`web/session-list.ts`](../../../packages/neuro-book/src/plugins/agent/web/session-list.ts) 的 `createRecentSessions`；状态栏设置：[`status-line-writes.ts`](../../../packages/neuro-book/src/plugins/agent/web/status-line-writes.ts)、[`status-line-page.ts`](../../../packages/neuro-book/src/plugins/agent/web/status-line-page.ts)、[`StatusLinePage.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/StatusLinePage.vue)、设置 `statusLine` 在 [`shared/settings.ts`](../../../packages/neuro-book/src/plugins/agent/shared/settings.ts)；解算与次序：[`status-line.ts`](../../../packages/nb-agent-ui/src/status-line.ts)；输出 2 的消息视图段与 52–56：[`messages-model.ts`](../../../packages/neuro-book/src/plugins/agent/web/messages-model.ts)、[`contact-opener.ts`](../../../packages/neuro-book/src/plugins/agent/web/contact-opener.ts)、[`MessagesHost.vue`](../../../packages/neuro-book/src/plugins/agent/web/MessagesHost.vue)、[`owner-providers.ts`](../../../packages/neuro-book/src/plugins/agent/web/owner-providers.ts)、[`components/DeskCompanion.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/DeskCompanion.vue)、[`paint-metric.ts`](../../../packages/neuro-book/src/plugins/agent/web/paint-metric.ts)、[`conversation-focus.ts`](../../../packages/neuro-book/src/plugins/agent/web/conversation-focus.ts)（当前对话的位置）；输出 28、60、61：[`web/mentions.ts`](../../../packages/neuro-book/src/plugins/agent/web/mentions.ts)（`@` 的几处与引用的写法）、`web/plugin.ts`（命令与 `explorer.context` 贡献）、`ConversationHost.vue`（拖入的落点）、`workbench/shared/contracts.ts` 的落点种类 `WORKBENCH_REFERENCE_DROP`、资源管理器的 `web/tree-drag.ts` 与 `web/controller.ts`（先问引用落点、移动不了的也能拖）、nb-agent-ui 的 [`AgentConversationComposer.vue`](../../../packages/nb-agent-ui/src/vue/composer/AgentConversationComposer.vue)（`insert`）；输出 30、52、65、66：`session-host.ts`（两档的命令表、`/reload` 与 `/clear` 的派发与被拒说明）、nb-agent-ui 的 [`builtin-composer.ts`](../../../packages/nb-agent-ui/src/vue/builtin-composer.ts)（`/` 菜单的说明）；输出 8、63、64：[`web/approval-cause.ts`](../../../packages/neuro-book/src/plugins/agent/web/approval-cause.ts)（按 `cause` 写第一行与放行来源）、[`locales/zh-CN.json`](../../../packages/neuro-book/src/plugins/agent/locales/zh-CN.json)（审批模式的说明，菜单与权限规则页共用）、nb-agent-ui 的 [`kernel-transcript.ts`](../../../packages/nb-agent-ui/src/kernel-transcript.ts)（`approvalTextOf`）；输出 53 的联系人不能用与按会话 id 进主对话：[`web/contact-opener.ts`](../../../packages/neuro-book/src/plugins/agent/web/contact-opener.ts)、[`components/ContactCover.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/ContactCover.vue)；输出 67：[`web/approval-mode-control.ts`](../../../packages/neuro-book/src/plugins/agent/web/approval-mode-control.ts)、[`web/components/ApprovalModeControl.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/ApprovalModeControl.vue)
- 合同测试：[`session-host.test.ts`](../../../packages/neuro-book/src/plugins/agent/session-host.test.ts)（真实内核与本机端点）、[`agent-conversation.e2e.ts`](../../../packages/neuro-book/e2e/agent-conversation.e2e.ts)（真实浏览器、真实服务端，验收 1–6）；输出 41 到 44：[`session-host.test.ts`](../../../packages/neuro-book/src/plugins/agent/session-host.test.ts)（四种提示卡与按钮去处、profileKey 响应式、`composer.fill`）、[`subagents-panel.test.ts`](../../../packages/neuro-book/src/plugins/agent/subagents-panel.test.ts)、[`SubagentsEntry.dom.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/components/SubagentsEntry.dom.test.ts)；输出 45、46：[`status-line.dom.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/status-line.dom.test.ts)、`agent-conversation.e2e.ts`（右键勾选、打开设置页、上移后刷新还在）、`lab-agent-ui.e2e.ts`（状态栏设置页三个场景）；t38：nb-agent-ui 的 [`status-line.test.ts`](../../../packages/nb-agent-ui/src/status-line.test.ts)、`AgentStatusBar.dom.test.ts`，`status-line.dom.test.ts`（换边写进 `side`、键盘拖动跨组），`lab-agent-ui.e2e.ts`（设置页跨组拖动、上移跨组、写入失败回原样、唯一的一项拖过分区头不来回跳；状态栏用量在左边与窄时先右后左），`agent-conversation.e2e.ts`（Agent 模式不在状态栏标出）；输出 47–50：[`session-host.test.ts`](../../../packages/neuro-book/src/plugins/agent/session-host.test.ts)（“留着的话与继续”）、[`web/resume-merge.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/resume-merge.test.ts)、[`web/held-reason.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/held-reason.test.ts)、[`shared/settings.test.ts`](../../../packages/neuro-book/src/plugins/agent/shared/settings.test.ts)，`agent-conversation.e2e.ts`（验收 5、8）；输出 2 的消息视图段与 52–56：[`messages-model.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/messages-model.test.ts)、[`paint-metric.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/paint-metric.test.ts)、[`components/DeskCompanion.dom.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/components/DeskCompanion.dom.test.ts)、`session-host.test.ts` 的“有归属的会话”一组、[`bots-chat.e2e.ts`](../../../packages/neuro-book/e2e/bots-chat.e2e.ts)（验收 10、11）；输出 58：`session-host.test.ts` 的“打开消息里的文件”一组（验收 13）、nb-agent-ui 的 [`builtin-tools.test.ts`](../../../packages/nb-agent-ui/src/builtin-tools.test.ts)（改动标签按结果里的全局地址）、`agent-conversation.e2e.ts` 的 resources 切片 3 三例（验收 12）、[`conversation-focus.test.ts`](../../../packages/neuro-book/src/plugins/agent/conversation-focus.test.ts)（输出 59）；输出 28：[`drafts-mentions.test.ts`](../../../packages/neuro-book/src/plugins/agent/drafts-mentions.test.ts)（几处并行、失败只少一组、10 秒后重查、引用的写法）、`agent-conversation.e2e.ts`（`@` 选会话里的文件、发送、点开）；输出 60、61：nb-agent-ui 的 [`AgentConversationView.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/AgentConversationView.dom.test.ts)（`insertIntoComposer`：末尾、只读、加载中先记下）、[`files-explorer.e2e.ts`](../../../packages/neuro-book/e2e/files-explorer.e2e.ts)（拖到输入框、右键“引用到对话”）、[`explorer/transfer.test.ts`](../../../packages/neuro-book/src/plugins/explorer/transfer.test.ts)（拖到输入框不写盘、移动不了的选择只能打开或引用）；输出 30、52、65、66：`session-host.test.ts`（两档的命令表、`/reload` 与 bot 的 `/clear` 经真实服务端、被拒与结果未知）、`agent-conversation.e2e.ts`（改规则文件后 `/reload`、会话档没有 `/clear`）、`bots-chat.e2e.ts`（bot 的 `/reload` 与 `/clear`）、[`bots/bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)（重读人设与常驻记忆）；输出 8、12、63、64、验收 15：[`approval-cause.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/approval-cause.test.ts)（来源逐行的文字、读不懂的按没有来源）、[`permission-page.dom.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/permission-page.dom.test.ts)（同一组说明）、nb-agent-ui 的 [`AgentWizard.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/wizard/AgentWizard.dom.test.ts) 与 [`AgentDock.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/wizard/AgentDock.dom.test.ts)（第一行与记住类按钮）、[`kernel-transcript.test.ts`](../../../packages/nb-agent-ui/src/kernel-transcript.test.ts)（放行来源，顶层与嵌套）、`agent-conversation.e2e.ts`（验收 15）、[`lab-agent-ui.e2e.ts`](../../../packages/neuro-book/e2e/lab-agent-ui.e2e.ts)（长理由换行、不截断）；输出 53 的 `unavailable`：`messages-model.test.ts`（盖层、`open` 的不能用失败、变回能用自己重开、晚到的回执不盖过）、[`components/ContactCover.dom.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/components/ContactCover.dom.test.ts)、`DeskCompanion.dom.test.ts`（书房的盖层与重试）、`session-host.test.ts`（按会话 id 进主对话：盖原因、等列表、读失败照常打开、等待期间新建会话作废）；输出 58 的 `bot://` 改写：`session-host.test.ts`（真实浏览器入口的登记表，有归属、无归属、归属未知三种）、`bots-chat.e2e.ts`（改动标签与正文链接打开 `bots://lyra/memory/a.md`）；输出 67：[`session-host.test.ts`](../../../packages/neuro-book/src/plugins/agent/session-host.test.ts)（“别处嵌的审批模式控件”）、[`web/approval-mode-control.dom.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/approval-mode-control.dom.test.ts)、[`bot-settings.e2e.ts`](../../../packages/neuro-book/e2e/bot-settings.e2e.ts)（真实浏览器里“Bot”页与对话互相跟着变）；没有用例：`approvalModeControl` 服务的 `load()` 两次交回同一个组件（见 w00043 t21 的 [`promotion-tests-front.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-tests-front.txt)）
- Smoke：[`conversation.llm.test.ts`](../../../packages/neuro-book/src/plugins/agent/conversation.llm.test.ts)（`test:llm`，真实模型）；输出 41 到 44：`agent-conversation.e2e.ts`（第一屏点指令、角色没绑定点“去绑定”、对话写在面板头上）、`agent-subagents.e2e.ts`（子代理管理）
