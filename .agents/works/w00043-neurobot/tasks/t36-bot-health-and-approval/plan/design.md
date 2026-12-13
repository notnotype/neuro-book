# t36 设计细节（草稿 2）

对应 [plan.md](../plan.md) 第 3 节。每节标题是改动的路径；“已核实”是读过实现（行号指 master 当日代码，草稿 2 于 2026-12-13 读），“待核”是开工时按所在切片的验证步骤确认的。路径省略 `packages/neuro-book/src/` 前缀的，写作 `plugins/...`。

名词：宿主提醒是对话状态栏里画成警示色小块的一类提示，现有断线与费用告警，本 Task 新增第三种（人设已变、记忆有问题）。快照是会话在建会话、压缩、/reload、清空四个时刻读下的人设与常驻记忆（[bots/memory.md](../../../../../../docs/specs/bots/memory.md) 输出 5）。

## 0. 决定 3 的前提核实（工具声明按会话变化是否影响日志）

结论：成立。依据：

- 日志里只有 `{id, version, code?}`：`toolsAnnounced` 事件在 `packages/nb-harness/src/kernel/api/events.ts:252`，状态里的对应记录在 `kernel/state/kernel-state.ts:17、108`。参数 schema 与说明文字从不进日志，也不参与比较。
- 比较只看 id 与 version，每次请求边界做一次：`kernel/run/loop.ts:274-282`（Spec `harness/runtime.md` 输出 16）。不同时写一条新的 `toolsAnnounced` 与一条 `notice{tools-changed}`，两者都是路径状态，回退与分叉照常跟着走。
- `modelStarted.hash`（`kernel/run/model-call.ts:65-69`）覆盖含工具在内的整个请求，只用于追踪，同一会话内它不会变（见下一条）。
- 声明每个请求边界重算：`ToolBox.current()` 调 `env.tools.declarations(context())`（`kernel/run/tools.ts:64-70`）；agent 侧是 `plugins/agent/backend/agent.ts:315`，`forSession`（`plugins/agent/backend/tools.ts:174-188`）本来就按会话变：`unattended` 会话丢掉 `foreground` 工具。
- 同 id 同 version、内容按会话变的先例：`evalDeclarationFor`（`plugins/agent/backend/eval/tool.ts:76-80`）在说明里追加“对象”一节，并给 version 加 `+hash` 后缀；Spec `agent/eval.md` 输出 16 写明“会话中途不悄悄换说明”。
- 会话的 `project` 不会在会话中途变：`header.project` 只在创建时写（`kernel/session/session.ts:580`），分叉时复制（`:766`），由 `context()` 读（`:149`）。所以按它决定的声明，一个会话里不会前后不一致，回放与分叉看到的与当时一致。
- eval 里的嵌套调用：`judge()`（`kernel/run/tools.ts` 约 423 行）用会话同一份 `byId` 声明，`argumentProblems`（`:171`）先判，`invokeNested`（约 600-680 行）走同一路径，所以必填缺失的嵌套调用同样得到 `invalid-arguments`，不进批准。要测（S2 用例）。
- 旧的 `harness.ts` 层（`restoreEffectiveTools`、`sameDeclaration`，`src/tools/effective.ts:93-135`）比较完整声明，但只被 nb-harness 自己的测试用，neuro-book 的 agent 不走它，与本 Task 无关。

决定：照 eval 的先例，只给“没有所属书”的那一种声明加 version 后缀（暂名 `+book`），有所属书的会话与现在一字不差。已有的无书会话（bot 主对话）升级后下一次请求会写一条 `tools-changed` 提示；这是一次性的，记入 Spec 已知限制，不写迁移。

## 1. 没有所属书时 project 必填（S2，plugins/agent、canon、plot）

做法：

- `ToolDeclarationSchema`（`plugins/agent/shared/points.ts` 约 45-90 行，`foreground`、`global` 旁边）加可选 `book: true`，意思是“这个工具有 `project` 参数，会话没有所属书时必须写”。
- `forSession` 或 `#declaration` 里：`context.project === undefined` 且声明带 `book` 时，把 `"project"` 加进 `parameters.required`，version 加 `+book`。判断放进 `shared/book-ref.ts` 的一个函数，让“有没有书”的判据只在一处。`architecture.test.ts`（约 584-601 行）只扫 canon 与 plot 后端，agent 后端读 `context.project` 不违规。
- 标记点七处：canon 的 lookup、tree、read、write（`plugins/canon/backend/agent-tools.ts:42、54、72、103`），eval 对象方法（`agent-object.ts` 的 `objectTool` helper，约 184 行），编排（`agent-orchestration.ts` helper，约 286 行），plot（`agent-plot.ts` helper，约 357 行）。写入类与查询类一并标，这样模型看到的规则一致，也避免“只有写才必填”的分裂。
- 效果：模型漏写 `project` 时，内核在批准之前就返回 `invalid-arguments`，文字形如“Invalid arguments … /project”，用户一次都不被问，模型据此补上重试。

已知限制（写进 Spec）：

- 书名写错（`unknown-project`）要查书库，仍是批准之后才失败。
- 第一次失败的文字是通用的参数错误，没有“已登记的书”清单；工具说明里的 `BOOK_DESCRIPTION` 已写“会话没有所属的书时必须写”，模型多半第一次就写对。
- `docs://eval` 与会话无关，它的文字里 `project` 仍显示为可选。

## 2. 宿主提醒口子（S3，plugins/agent 与 packages/nb-agent-ui）

现有两种提醒的实现（已核实）：断线与费用告警硬写在 `packages/nb-agent-ui/src/vue/composer/AgentStatusBar.vue`：`disconnected`、`costWarned` 在 69-71 行，提醒块在 210-218 行；文字加 `is-warn`（色 `--status-warning`），从不收起（宽度被量成 `remindersWidth`，作为 `reserved` 用在 155 行），不可点，条里没有任何过渡。`ConnectionView`（`types.ts:575`）里有 `reconnect`、`actionRequired` 但只在类型里，`session-host.ts` 从不填 `connection`（缺省“已连接”，`context.ts:56`）。宿主给的 `statusItems` 是只收到 `{ctx}` 的组件：窄时最先收起，用户可关，收起后只剩固定标题（`textOf`，约 100 行），所以不能承载这类提醒（开发者决定 1）。

形状（数据驱动，不新增贡献点）：

- `ctx.reminders?: readonly HostReminderView[]`，`HostReminderView = {id: string; text: string; action?: {label: string; disabled?: boolean; busy?: boolean}}`。`ctx` 在 `plugins/agent/web/session-host.ts:2410-2532` 组装，`createAgentContext` 收下。
- 内置动作加一种 `{type: "reminder.act"; id: string}`（与 `availability.act` 同款，`AgentViewAction` 的 Builtin 一支）。
- 画法：进现有提醒块，与断线、费用告警并列；警示色，不收起；有 `action` 时整块是一个真按钮（`button`，`aria-disabled` 表示禁用，`busy` 时 `aria-busy`），没有时仍是文字。悬停与键盘焦点有与状态栏其它按钮一致的样式。
- 动效：出现与消失只做透明度淡入淡出（`--duration` 一档，用已有 token），不做宽度动画：提醒块的宽被量出来给 `reserved`，动画宽度会让 ResizeObserver 反复触发。`prefers-reduced-motion` 下去掉过渡。进入与退出用 `TransitionGroup`，消失的那一块在退出期间保留位置，不让其它项跳。
- 读屏：状态栏里常挂一个视觉隐藏的 `role="status"` 区，提醒出现与消失时在其中写一句文字（出现读 `text`，消失读“已处理”类短句，进 `locales`）；区本身常驻，不随提醒挂载，否则不播报。提醒按钮有焦点时它消失，焦点交给输入框。
- 共用的部分：宽度计入 `reserved`、警示色、`data-status-reminders`（外层，已有）。新增的 `data-*`：每块 `data-status-reminder="<id>"`，按钮 `data-status-reminder-action`，禁用时同属性加 `aria-disabled`。已有的 `data-status-cost-warned`、`data-status-connection` 不改。
- 窄宽：同时有多块时每块文字要短，不换行；`text` 是短句（暂定“人设改过了”，动作“应用”，`aria-label` 与悬停写“应用新人设”）。390 宽场景要放得下两块（人设已变加一条记忆问题）；放不下时后来的块省略号截断，不挤掉右侧的上下文用量。文案在 Lab 与评审里最后定。
- 同名文档：`AgentStatusBar.md` 的“提醒”一节与动效清单、`AgentStatusBar.dom.test.ts` 同改。

提供方（不新增贡献点）：扩 `SessionOwnerProvider`（`plugins/agent/shared/contracts.ts` 约 250-280 行；点 `SESSION_OWNERS_POINT` 在 231 行，点定义在 284 行），加可选响应式 `reminders(ownerId): {readonly value: readonly OwnerReminder[]}`，`OwnerReminder = {id, text, action?: {kind: "reload", label}}`。接收者 `ownersReceiver`（`plugins/agent/web/plugin.ts` 约 460-480 行）与 `gatedProvider`（`plugins/agent/web/owner-providers.ts:44-72`，提供方没发布时返回空）一并透传。bots 提供方是 `createOwnerProvider(store, …)`（`plugins/bots/web/plugin.ts:63`），读 `store` 里服务端推来的健康状态。

宿主执行：`session-host` 把会话的 owner 对到提供方（取 `agent.header(sessionId).owner`，插件 `nbook.bots`，id 即 bot id；非 bot 会话没有提醒），把 `OwnerReminder` 映射成 `HostReminderView`；`reminder.act` 由新的 `reloadSession(sessionId)` 执行。它不走 `contextCommand`（`session-host.ts:1711`），不 `setDraft("/reload")`；服务端调的仍是同一条宿主命令 `reload`，所以日志里留下的与 /reload 一样（`reloaded` 事件、分隔线）。

运行中的行为（写进 Spec，要测）：运行中（`run.status` 不是 `idle`）时提醒仍显示，动作禁用（`aria-disabled`，点击无效，不排队）；这与 /reload 在运行中被拒（`running`，Spec 输出 65）一致。动作执行中 `busy`，完成前不可重复点。被拒或结果未知时，用现有 `RELOAD_REJECT_KEYS` 的文字写进通知，不改输入框。

与 /reload 结果线不矛盾：提醒由服务端状态驱动，/reload 受理后 `reloaded` 事件触发重新检查；检查结果回来之前，动作显示 `busy`；回来后“人设已变”提醒消失，仍有记忆问题的提醒保留（它们没有动作，因为再 reload 也不会修好）。结果线仍写“已重新读取人设与记忆”，这是 `bots/memory.md` 已知限制，计划改成“状态以提醒为准”。

## 3. 人设与记忆的状态（S4，plugins/bots）

已核实：`memoryExtension`（`plugins/bots/backend/memory.ts:465-478`）在 `sessionCreated`、`compaction`、`reloaded`、`contextCleared` 取快照（`take`），状态是 `{persona, memory}` 两段渲染后的文字；读不了抛 `MemoryUnavailable`，内核写 `extensionFailed`，片不变。`collect(files, root, signal, report, mode)`（约 309 行）有 `"snapshot"` 与 `"sizes"` 两种；`report` 在 190、198、208、255、264、271、327、368、373 行写诊断（`bots.memory-frontmatter-invalid`、`bots.memory-unreadable`）。

状态定义（回答“现在重新读取会发生什么”，B11；不互斥，可同时有几种）：

| 状态 | 判据 | 有动作 |
|---|---|---|
| 人设已变 | 现读渲染出的人设文字的指纹与会话登记的指纹不同 | 有（应用） |
| 读不了 | 人设读失败、`collect` 抛 `MemoryUnavailable`、非 UTF-8 的文件 | 无 |
| frontmatter 坏 | 现读时捕获到 `memory-frontmatter-invalid` | 无 |
| 放不全 | `shortfall(collected) !== null`（含总量超 32 KiB 与标签超 `LABELS_LIMIT`），或扫描被截断（`SCAN_LIMIT` 1000、`HEAD_BYTES` 8 KiB） | 无 |

人设为空、缺、垃圾是设计（回落岗位默认），不报。记忆内容本身变了不报（决定 2：bot 自己写记忆不催用户重新载入，重载会让提示词缓存失效）。

算法：

- 指纹表：扩展工厂闭包里的 `Map<sessionId, personaFingerprint>`，不进日志、不升扩展 version。在 `mount`（会话打开时）按当前片登记，所以重启进程后打开已有会话也是对的；`take` 时更新；会话的 mount 信号结束时清理（B5）。回退与分叉后指纹跟最近一次 `take`，这是已知限制。
- `memoryHealth(sessionId)`：现读 `collect(..., "snapshot")` 加 `render`，传一个只收集、不写诊断的 `report`（B6，否则每次检查都重复写一遍诊断），与表里指纹比。非 bot 会话返回“不适用”。
- 会话对 bot：`agent.header(sessionId).owner`；扩展回调的 `ReactCtx.session` 与 `MountCtx.session` 带会话 id。
- 服务端对同一 bot 的检查单飞合并，结果短缓存；刷新时机：`reloaded`、`contextCleared`、`compaction`、一轮结束、bot 目录文件变动。现读 900 个文件约 0.3 秒（B7），所以不在每次请求上算。
- 推送：沿用 `UnreadTracker`（`plugins/bots/backend/unread.ts`）的形式：订阅主对话日志帧，经 `service.changed()`（`plugins/bots/backend/plugin.ts:109-111`）走 `botsContract` 推到浏览器，随 bot 数据一起进 `store`，提供方的 `reminders()` 读它。
- 待核（S4 第一步，探针）：bots 后端能否可靠观察到 `reloaded`、`compaction` 事件（`UnreadTracker` 订阅的是主对话日志帧，要确认包含这些事件）；bot 目录文件变动的订阅入口（`plugins/bots/backend/scheme.ts:67` 的 `watchRoot` 推给文件服务，后端自己订阅的方式要看）；扩展 `mount` 对重启后已打开的主对话是否照常被调。

## 4. 审批卡（S5，plugins/agent/web 与 packages/nb-agent-ui）

根因（已核实）：`PendingApprovalView`（`packages/nb-agent-ui/src/types.ts` 约 349-370 行）的 `tool` 是显示名，宿主 `displayToolName`（`session-host.ts:233`）把 `nbook.canon.write` 截成 `write`，向导于是按撞名当成内置写文件（`AgentApprovalWizard.vue:46`）。

改动：

- `PendingApprovalView` 加可选 `toolId`（完整工具 id）、`title?`、`summary?`；宿主在 `pendingView`（`session-host.ts:2358-2363`）填。
- 来源：`agent.toolCards` 的实现（`plugins/agent/shared/tool-card-point.ts`，接收者 `plugins/agent/web/tool-cards.ts`，现在的实现是 `{load()}`）加可选同步 `approval(args, ctx) => {title, summary} | undefined`；canon 的 `tool-cards.ts` 给 `nbook.canon.write` 登记它：标题“修改设定”，一句话由 args 算（书名取 `args.project` 里的短名，不向服务查；`edits` 合并成“新建 2 个、修改 1 个”，太杂时“N 项修改”），例如“在《雾港》里新建 人物“老陈””。原始参数折叠进“详情”，不删。没有 `approval` 的工具一切照旧。
- 按显示名判断的四处加 `rememberKey`，都改按 `toolId` 判，没有 `toolId` 的宿主回落显示名：向导标题（`AgentApprovalWizard.vue:46`，`isShell` 在 38 行）、收起的小条 `collapsedWhat`（`AgentWizard.vue` 约 109-111 行）、停靠区摘要（`AgentDock.vue` 约 132 行）、读屏播报 `dockAnnouncement`（`AgentConversationView.vue:366`）；`rememberKey`（`wizard.ts:41`，用在 `AgentConversationView.vue:399-402`）也按 `toolId`，这样同批里 canon 写入与内置 `write` 的“本会话都批准”互不带过去。要补用例：名为 `shell`、`edit` 的插件工具不被画成命令或改文件。
- 同名文档同改：`AgentApprovalWizard.md`、`AgentWizard.md`、`AgentDock.md`。
- “以后都允许”（开发者决定 4）：不收窄，卡上不加字，写进 Spec 已知限制：范围是整个写设定工具、所有书、所有会话、永久有效。源头：`plugins/agent/backend/permission-rules.ts:101-106`、`plugins/agent/web/session-host.ts:1745-1750`；`packages/nb-harness/src/kit/approval/hook.ts:148-153` 只对命令类视图给 `remember` 的细分。

## 5. 结果行与折叠行（S6，plugins/canon/web、plugins/agent/web、packages/nb-agent-ui）

已核实：

- 写入结果的 `details` 是 `{revision, version, ids}`（`plugins/canon/backend/agent-tools.ts:282`），没有 project；`marked()`（`agent-core.ts:69-72`）与 Spec `canon/agent-tools.md` 输出 29 写明 `details` 原样不变。
- `agent.toolCards` 的 `title` 是静态的，会成为展开行的标签；`AgentToolStepRow` 画“标签、一句话、备注”。
- 折叠行来自 `describeChain`（`packages/nb-agent-ui/src/process-summary.ts:32-50`）：思考、读了几个文件、改了几个文件、`others`。`ChainSummary` 在 `conversation-turns.ts:74`，`others` 在 555 行算。`ToolRendererEntry`（`registry.ts:60-112`）有 `category`、`effects`、`groupPhrase`（只有 explore 类用）。目前 canon 工具不登记渲染器，`nbook.canon.read` 因显示名落到内置 `read` 的渲染器上，被折进“读了 N 个文件”。
- 打开条目：`OPEN_ENTRY_COMMAND` 转 `OPEN_PAGE_COMMAND {id: ENTRY_PAGE, arg}`（`plugins/canon/web/commands.ts:62-64`）；窗口没绑书时 `createCanonClient(access)` 返回 `no-project`（`canon/web/client.ts:22-27`）。`open-receipt` 只收 `{revision}`。

设计：

- 行标题按结果写（F4）：组件不用静态 `title`，按调用状态与结果给：运行中“正在改设定”，成功“改了设定”，被拒“没改设定”，出错“改设定没成功”，还原成功“还原了设定”。静态 `title` 只作缺省。
- 折叠行（F3）：`ToolRendererEntry` 加可选 `phrase(calls)`，供 mutate、other 类的工具给折叠行一句话；`describeChain` 把它并进摘要。canon 登记后写“改了设定”“查了设定”，不再被算进“读了 N 个文件”。`process-summary` 要有单测；被拒的调用不计入摘要。
- 条目可点（F5）：`details` 加 `project`（项目 id，写进 Spec 输出 29 的改动），前端拿它与窗口绑定的书比：同一本书才给可点的名字（名字与种类取自 args，不向 canon 查），否则只显示文字、不可点。无 `ids`（只改字段）的给修订回执入口。组件失败不影响会话（接收者已有出错兜底，contributions.md 输出 28）。
- 待核（S1 的验证步骤，探针）：`withWorld` 的 `book` 能否给 `details.project`；`details.project` 的 id 形式与窗口项目的 id 形式是否一致；条目页打开别的书的条目时实际怎样（决定“否则不可点”是否够）；`details` 在前端 `ToolCallView` 里是否保留（`ReportIssueLine` 已有先例）。

## 6. 文件方案的拒绝原因（S1，plugins/files 与 plugins/bots）

已核实：`authorize(` 的调用点在 `plugins/files/backend/mounted.ts` 的 220、230、425、501、529、628、642、911 行；220、230、911 是静默过滤，不出文字。字面授权的拒绝（501、529、641-644）直接拼 `${address}：${lexical}`，不走 `#denial`（634 行）；`STRUCTURAL_REASONS`（66、662 行）已有“码后带原因”的先例。`authorizeBots`（`plugins/bots/backend/scheme.ts:46-53`）有两类 `permission-denied`：不是主对话、路径不可写；`isReceipt` 在读写判断之前，所以读与写的原因不同。资源管理器对已知码不显示 `detail`（`plugins/explorer/web/feedback-text.ts:41-44`）。

设计：

- 四处拼接收成一个方法（`#reject(…)`），原因进授权结果或 `explain(caller, mount, operation, path, code)`，与 `authorizeBots` 共用一个原因函数；`AuthorizeResult` 的联合类型保持不变，静默过滤的调用点不动。
- 原因要能写出“只有这个 bot 的主对话能写它的目录”，所以 `explain` 带 `caller`、`operation`；读与写分别给。
- 验收经真实入口：`files.write("bots://lyra/avatar.webp")` 这类，断言结果文字；变异检查对四处拼接逐处改回，各自要挂。
- Spec 写明：原因只给模型与对话里的工具结果，资源管理器不显示（B10）。
