# t10 实施计划：日程与周期任务、宿主消息的含义、等用户的期限

状态：草稿，等开发者确认（2026-11-30）。确认前不改产品代码。

## Context

- 为什么做：bot 要能按时自己干活（每天的简报、周期的检查、一次性的提醒），排程的人可以是用户、bot 自己或别的插件；到点的话以宿主身份进目标会话的缓冲区。宿主发的话要让模型、审批模型与守卫分得清是谁说的；用户不在时，宿主消息开的一轮不能停在审批上一直等。详见 [bot 提案](../../../../../docs/proposals/neurobot.md)第四节第 6 小节、第六节与决策记录，缓冲区规则见 [输入缓冲区提案](../../../../../docs/proposals/agent-input-buffer-states.md)。
- 期望结果：
  - 用户在消息视图里给 bot 或会话排日程，到点时目标收到一条带来源的话，模型看得到来源行；
  - 用户不在时，审批与同步提问等到期限后由内核按过期结算，这一次运行不再询问；
  - 审批模型按发出者分清哪些话算用户的授权；循环守卫只在用户本人的新话时解除；
  - 宿主重启、休眠、改时钟之后不重发、不漏发（错过的按规则补一次）。
- 依据的 Spec（本 Task 已写成 planned，提交 `106b805c8`；`bots/schedule.md` 输出 16 的取值补在 `1060b3023`）：
  - 新建 [`bots/schedule.md`](../../../../../docs/specs/bots/schedule.md)（输出 1–21，验收 1–9）；
  - [`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)：不承诺一条删、术语两条、输出 31、40、45、85 的 planned 句，新增输出 121–127，时序一条，验收 18–20；
  - [`harness/session.md`](../../../../../docs/specs/harness/session.md) 输出 28；[`harness/profile.md`](../../../../../docs/specs/harness/profile.md) 输出 7；[`harness/host-kit.md`](../../../../../docs/specs/harness/host-kit.md) 不承诺一条、输出 13，验收 4；
  - [`agent/permissions.md`](../../../../../docs/specs/agent/permissions.md) 输出 20，验收 15；[`agent/run-guards.md`](../../../../../docs/specs/agent/run-guards.md) 输出 10，验收 4；
  - [`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 21、31，验收 7；[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 3，验收 10；[`agent/builtin-tools.md`](../../../../../docs/specs/agent/builtin-tools.md) 输出 25，验收 5；
  - [`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 14、44、62，失败表一行，验收 16；[`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md) `agent.headActions`、输出 27，验收 5；
  - [`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) 过期占位、`interaction.dismissExpired`，验收 47；
  - [`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md) 不承诺一条、输出 8，验收 5；[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 3；[`workbench/commands.md`](../../../../../docs/specs/workbench/commands.md) 域词 `schedule`。
- 开发者已定：见 [w00043 README](../../README.md) 决定表 2026-11-18、2026-11-30 两行与提案决策记录；本计划另有待定项，见文末“要开发者定的”。
- 前置：t14（缓冲区，已完成）；t06（主对话，active）与 t15（消息视图，active）合入之后开工，S5、S7 依赖 t15 的聊天头。t17（内核审查的后续，planned）也改 `kernel/run`，两边谁后开工谁先变基。
- 工作方式：在 worktree `.worktree/w00043-t10`（分支 `w00043-t10/schedule`）实现；主会话写业务代码与纯逻辑单测，e2e 交 Sonnet 子代理（见“测试分工”）。

## 技术选型

要选的只有一件：怎样把 5 段 cron 与 IANA 时区算成计划时刻。计时器自己写（挂最早的一个计划时刻、至多 60 秒醒一次，用注入时钟），不用库自带的进程内调度，否则测试拨不了钟、也和单写者队列对不上。

| 候选 | 许可证 | 依赖 | 体积 | 时区与夏令时 | 维护 | 结论 |
|---|---|---|---|---|---|---|
| croner 11.0.1 | MIT | 无 | 解包 198 KB，`croner.js` 33 KB（gzip 约 10 KB） | 自带 IANA 时区；`fixedTimeRule` 可选；5 段模式拒收 6 段 | 2026-11-14 发版，自带类型 | 选它 |
| cron-parser 5.10.7 | MIT | luxon | 加 luxon 约 4 倍 | 经 luxon | 活跃 | 多一个依赖，只省掉不用的调度部分 |
| node-cron 4.6.0 | ISC | 无 | 小 | 有时区，但只给进程内调度，不给“下一个时刻” | 2026-07 发版 | 不给计算接口，排除 |
| cron（kelektiv）4.4.2 | MIT | luxon | 同 cron-parser | 经 luxon | 活跃 | 同上 |

选 croner 的理由：零依赖、能只算不调度（`new Cron(expr, {timezone, mode: "5-part", paused: true}).nextRuns(n, from)`）、夏令时的处理可配置。用本机 bun 跑过的结果（探针脚本不入库，结论写进了 Spec 输出 2）：

- `Europe/London`、`30 1 * * *`：2027-03-28（01:00–02:00 被跳过）算出 UTC 01:00，即顺延到缺口之后；2027-10-31（01:00–02:00 重复）只到一次 UTC 00:30。
- `*/30 1 * * *` 在 2027-10-31 到三次（按间隔的，重复的两遍都到）。
- `30 1,13 * * *` 在缺省规则下重复时段到两次，`fixedTimeRule: "no-wildcard"` 下只到一次：Spec 选后者，定时的时刻只到一次。
- 分钟写 61 抛 `RangeError`；5 段模式拒收 6 段。非法时区要到 `nextRun` 才抛：校验时区先用 `Intl.DateTimeFormat(undefined, {timeZone})`，再交给 croner。

仓库里 `bun.lock` 已有 croner 10.0.1（经 nitropack，旧应用用）；新应用在 `packages/neuro-book/package.json` 加 `croner: ^11.0.1`，只在服务端用（远程 `preview` 由服务端算，浏览器不打包它）。

## 关键设计

### `packages/nb-harness/src/kernel`（S1：期限与过期）

- 设置：`kernel/run/settings.ts` 的 `CORE_SETTINGS` 加 `pendingTimeoutMs: {anyOf: [{type: "integer", minimum: 60000, maximum: 604800000}, {type: "null"}]}`；会话状态的核心设置缺省 null，读旧日志补 null。
- 指令：`api/host.ts` 里 `send`、`enqueue` 的参数加 `pendingTimeoutMs?: number`，在入口校验（不是 60000 到 604800000 的整数抛 `TypeError`，同 `as` 的校验风格）；写进 `inputQueued`，取走时抄到 `input` 或 `steer`（`kernel/run/input.ts`）。
- 事件：`api/events.ts` 的 `InteractionDecision` 加 `"expired"`；`interactionRequested` 加 `expiresAt?: number`；`InteractionSummary`（`api/host.ts` 127 行）加 `expiresAt?`。`already-answered` 的 `detail.by` 已有 `"kernel"`。工具结果码表 `api/codes.ts` 加 `expired`、`expired-run`。
- 期限在写下事项时定（runtime 输出 123）：在写 `interactionRequested` 的地方（`run/tools.ts` 的审批三处、`ctx.ask` 的同步提问、嵌套调用与 `questions: "caller"` 两条路径）调一个纯函数 `pendingTimeoutOf(state, turn)`：会话设置不是 null 用它，否则用这一轮 `turnStarted` 的输入事件带的 `pendingTimeoutMs`，都没有交 undefined。放在 `run/interaction.ts`，四处共用。
- 计时：`Interactions`（`run/interaction.ts`）登记事项时，如有 `expiresAt` 就用 `core.clock.wait(expiresAt - now, signal)` 挂计时器（同 `dispatch/reactions.ts` 的超时写法）；事项被结算（应答、`settlePending`、中止、关闭）时 abort。计时器到点不直接写，而是排进会话的单写者队列；那一项先查事项还在等、没有被认领（`Claim`），才写 `interactionResolved{decision: "expired", by: {kind: "kernel"}, code: "expired"}`，同一个写入批把这次运行里其余还在等的同步事项写成 `code: "expired-run"`，再唤醒各自的等待者（审批得 `denied` 加 `by: "core"`，同步提问得 `{kind: "unavailable", code}`）。
- 过期的运行（输出 126）：在会话状态的归约里给当前运行加一个派生位 `expired`：这次运行里出现 `decision: "expired"` 置位；有用户的 `input`（新一轮）或 `steer` 被取走时清掉；`runStarted` 时清掉。只由日志归约，重放得到同样的值。`run/tools.ts` 与 `ctx.ask` 在要写 `interactionRequested` 之前查它：置位时审批不写事项、直接 `denied{expired-run}`，同步提问直接交 `unavailable{expired-run}`；判定与写入在同一个队列项里，不会一边置位一边写出新事项。
- 先后（输出 127）：`resolveCommand`（`run/interaction.ts` 146 行）遇到已经 `expired` 的事项交 `already-answered{by: "kernel", decision: "expired"}`，沿用 159 行的分支。重开会话时 `run/recover.ts` 照旧把没结算的事项写成 `interrupted`，不恢复计时器。
- 运行状态：`waiting.pending` 的每项带 `expiresAt`（`kernel/state` 的派生，不写额外事件）。
- 不变量（写进 `run/interaction.ts` 的模块头注释）：到期只是单写者队列里的一项，和应答比先后；结算者是内核，不是用户；计时器丢了（进程退出）不补写，重开按 `interrupted` 结算。

### `packages/nb-harness/src/kernel` 与 `kernel/view`（S2：宿主来源与来源行）

- `api/basics.ts` 的 `HostSource` 加 `zone?: string`、`userAuthored?: true`；`as(issuer)`（`session/session.ts`）按输出 121 校验：`label` 去掉首尾空白后 1 到 200 个字符、不含换行与控制字符，`ref` 至多 200 字符，`at` 是非负整数，`zone` 至多 64 字符且 `Intl` 认得，不合抛 `TypeError`。
- 来源行（输出 122）：`kernel/view/source-line.ts` 的 `sourceLine` 现在只给提醒用（输出 115，`[系统 · <label>]`）；加一个 `inputSourceLine(by)`，格式固定为 `[会话 <id>]` 与 `[系统 · <plugin> · <label>]`，有 `at` 时在 `]` 前加 ` · YYYY-MM-DD HH:mm <时区>`（按 `zone` 换算，没有 `zone` 时按 UTC 并写 `UTC`），`userAuthored` 为真时最后加 ` · 用户写下`。`label` 与 `id` 复用同一个 `cleanLabel`（40 个字符）。时刻的换算用 `Intl.DateTimeFormat`，不引库。`kernel/view/format.ts` 的缺省文字（profile 输出 7）在 `input`、`steer` 带 `by` 时把它放在正文前一行；带附件的接在第一段文字前，没有文字时单独成一段放最前。Profile 的 `render` 换掉文字时来源行由它负责。
- 提醒的来源行格式不变（输出 115），两种行的差别见“要开发者定的”第 4 项。
- 读旧日志：没有 `zone`、`userAuthored` 的宿主来源照读，来源行按缺省规则写。这会改变旧会话之后请求的前缀（旧的宿主话多出来源行），只影响缓存命中一次，不改写日志。

### `packages/nb-harness/src/kit`（S3：审批材料与循环守卫）

- `kit/approval/review.ts` 的 `conversation()`：现在把路径上所有 `input`、`steer` 都当成用户的话。改成按 `by` 分四类（host-kit 输出 13），每段带类别标签；说明文字写明只有前两类是用户的授权；只有后两类时写“没有用户授权”。分类函数 `speakerClass(event)` 是纯函数，导出给测试。
- 材料的长度上限照旧算在整份材料上；类别标签算进长度。
- `kit/guards/loop-guard.ts` 69、70 行：`turnStarted` 只在它的输入事件不带 `by` 时解除，`steer` 只在不带 `by` 时解除。要读到 `turnStarted` 对应输入的 `by`：守卫的状态在 `input` 事件上记下“这一轮的开头是用户的话”，`turnStarted` 再看它（实施时先看守卫能收到哪些事件，按现有 `reducers` 的写法挑最直接的一种；改不了时在 `turnStarted` 的 `data` 上读 `inputId` 再查同批的 `input`）。
- `cost-guard.ts` 不改（run-guards 的 planned 句只说循环守卫）。

### `packages/neuro-book/src/plugins/agent` 与 `bots` 后端（S4：宿主的期限与字段）

- `agent/backend` 的 `agentKey` 门面（`shared/contracts.ts` 190 行的服务、`backend/agent.ts` 里的实现）：`send`、`enqueue` 透传 `pendingTimeoutMs`；`as` 的来源透传 `zone`、`userAuthored`（sessions 输出 21、31）。远程合同（`backend/remote.ts`）的 `changeSettings` 收 `core.pendingTimeoutMs`，不合得 `invalid-input`；远程的 `send` 不收它。快照里带核心设置的 `pendingTimeoutMs`。
- 子会话（`backend/subagents/children.ts`）：建子会话时取父会话此刻生效的期限一并写进设置（subagents 输出 3）。“父会话没设时取派它这一轮开头那条话的消息期限”要读父会话当前一轮的输入：先找工具上下文或会话视图里现成的读法；没有时在内核给工具的 `ctx` 加只读的 `pendingTimeoutMs`（这一轮生效的期限，同 S1 的 `pendingTimeoutOf`），并在 runtime 输出 123 补一句 planned。这一点没把握，S1 开工时一并定。
- `ask` 工具（`backend/builtin`）：结果码 `unavailable{expired | expired-run}` 映射成 `ask-expired`（builtin-tools 输出 25）。
- 主对话（`bots/backend/main.ts`）：每次持有成功后以 `commandId` `bot-pending-timeout-<bot id>` 写 `{core: {pendingTimeoutMs: 1800000}}`；失败写诊断 `bots.pending-timeout-failed`，持有照样成功（main-conversation 输出 8）。
- 岗位 Profile（`bots/backend/profile.ts`）：工具清单加 `nbook.schedule.list`、`add`、`update`、`remove`，标可选（日程插件没装时 Profile 照样能用，bots 输出 3）。这一项在 S6 落下工具之后提交。
- `CHANGELOG.md` 的 `[Unreleased]`：`### 新增` 写日程与等用户的期限；`### 改动` 写宿主消息有来源行、审批模型的材料分类、循环守卫只认用户的话。

### `packages/nb-agent-ui` 与 `agent/web`（S5：过期的显示与聊天头按钮）

- `nb-agent-ui/src/kernel-transcript.ts` 的 `callOutcome`：现在没认出的 `denied` 码都归到 `deniedByRule`；加 `expired`、`expired-run` 两种，交给适配器选项写好的说明文字（view 的 planned 句）。
- `PendingInputView` 加占位 `{id, expired: {title}}`，向导与停靠区画一行“已过期 · <title>”加“知道了”，发 `interaction.dismissExpired {id}`。组件文档（`AgentApprovalWizard.md`、`AgentDock.md`）随改；Lab 场景在 `packages/neuro-book/src/plugins/lab/web/fixtures/nb-agent-ui/view.scenes.ts` 加“审批过期”“提问过期”两个。
- 宿主（`agent/web/session-host.ts`）：
  - 过期占位的寿命按 conversation 输出 62：有效可见时显示过之后，下一次发话、点“知道了”或切走会话时消失；状态只在这个窗口里，不进日志。
  - 约 1636 行遇到 `already-answered` 时现在不提示；按输出 14 提示“已过期”或“已在别处处理”。
  - 文案进 `nbook.agent` 的 locales，中英各一份。
- `agent.headActions` 贡献点（contributions 输出 27）：在 `agent/shared` 声明贡献点与类型，聊天头（`ConversationHost.vue` 的头部、消息视图的面板头）在 `SubagentsEntry` 前画至多 2 个按钮，按贡献 id 排，多出的与 `show` 不成立的进“更多”菜单；贡献的入口抛错时写诊断 `agent.head-action-failed`，按钮不画。`show: "when"` 由贡献交一个可观察的谓词（实施时按现有浏览器贡献点的形状定，例如交 `visible(sessionId): Ref<boolean>`），黄点同样由贡献交。
- 测试插件：在 `agent` 的测试夹具里贡献三个 `agent.headActions`，dom 测试核对 contributions 验收 5。

### `packages/neuro-book/src/plugins/schedule`（S6：服务端；S7：界面）

新的内置插件 `nbook.schedule`，目录照 `tasks` 与 `stickers`：`plugin.ts`、`backend/`、`shared/`、`web/`、`locales/`。登记处：`src/manifest.ts`、`src/server/plugins.ts`、`src/web/plugins.ts`、`src/server/server.test.ts` 的插件清单、内置插件显示名表（schedule 输出 20）、命令域词 `schedule`。

服务端（S6）：

- `backend/entries.ts`：条目的校验（输出 1）是纯函数，交码与 `detail`；cron 的计算包一层 `backend/cron.ts`（croner 只在这里出现）：`nextRuns(trigger, zone, from, n)`、`minimumGap(trigger, zone, from)`（看接下来 100 个计划时刻，相邻至少 5 分钟）。
- `backend/store.ts`：插件存储两个记录 `entries`、`deliveries`（`defineRecord`，`scope: "user"`，`version: 1`，`maxBytes: 1 MiB`），按 revision 条件保存；读不懂时整个服务停发、写诊断，不当成空（Spec 的“副作用与数据”）。
- `backend/queue.ts`：服务自己的单写者队列（一个 promise 链），条目的改动、到点判定、发出与结果都进这条队列（Spec 的“状态与转换”）。条目的 `revision` 冲突在队列里判。
- `backend/timer.ts`：只挂最早的下一个计划时刻，另外至多 60 秒醒一次；醒来时数错过的（输出 14）。用注入时钟（服务构造时传 `Clock`，插件激活时取运行时的时钟服务，测试换成手动时钟）。
- `backend/deliver.ts`：到点的判定顺序（输出 7）、先写快照再发（输出 8）、`commandId` 的算法、发送失败的退避（输出 9）、发出之后的跟踪（输出 10，读目标的快照与日志，至多放行 3 次）、目标忙时跳过（输出 11）、守卫停着时不发（输出 12：目标空闲且最近一次收口的运行出错、码是 `tool-call-loop` 或 `cost-limit`，经 `runResult` 读）、目标的状态（输出 13）、撤回（输出 15）。判定写成输入是“条目、这一次的快照、目标的状态”的纯函数，单测逐行对表；副作用（`send`、`release`、`remove`、写存储）由一层薄的执行器做。
- 目标解析：`{kind: "bot"}` 经 `nbook.bots` 的 `ensureMain` 取主对话 id；`{kind: "session"}` 经 `agentKey` 读会话头，归档、不在时按输出 13 暂停。
- `backend/tools.ts`：四个 Agent 工具（输出 4），经 `agent.tools` 贡献；目标只能是调用它的会话（bot 主对话记成 bot），别人建的条目只能改 `paused`，改动带 `revision`。
- `backend/service.ts`：按调用方门面的 `scheduleKey`（输出 5）。`backend/remote.ts`：远程服务 `nbook.schedule/schedule` v1（输出 6），事件 `scheduleChanged`。
- 诊断（输出 21）：同一条目同一个码 10 分钟内只写一次，节流状态在内存里。
- 激活不等后台任务：后台任务在 `nbook.agent`、`nbook.bots` 可用之后开始，先补发“该发”“重试中”的，再跟“在缓冲区”“在跑”的，最后数错过的。

界面（S7）：

- `web/plugin.ts` 贡献 `agent.headActions`（`show: "when"`）与命令 `nbook.schedule.open`；`web/store.ts` 订阅 `scheduleChanged`（先订阅后取 `list()`，`onResync` 重取）。
- 组件放 `web/components/`：`ScheduleDrawer.vue`（抽屉，从聊天区右边滑出，不压暗别处，`Esc` 收起、焦点回按钮）、`ScheduleList.vue`（两页、固定两行、开关、确认小按钮）、`ScheduleForm.vue`（一次与重复、每天、每周、自定义，`preview` 的淡字、目标选择器、冲突的两个按钮）。每个组件配同名 `.md`，在 Lab 登记场景（列表的各状态、空态、表单的三种重复、校验出错、冲突）。用 nb-ui 的组件与 Token，先读 UI Skill 与 nb-ui 开发规范；外观照 t03 的定稿（开工前在 t03 的评审板找日程视图那一轮的决定，没有定稿时先出静态稿给开发者看，见“要开发者定的”第 1 项）。
- 状态与动效：抽屉开合与列表行的状态变化都有过渡；界面不写解释内部处理的话。

## Spec 与文档改动

- 已完成：Context 列的十七份 Spec（提交 `106b805c8`）；`bots/schedule.md` 输出 16 补了 `status` 与 `last.outcome` 的取值（提交 `1060b3023`）。
- 实施时：
  - ADR：提案说接受时写一份 ADR，内核加第三种发出者、会话头 `owner`、等用户的期限改了 [ADR 0035](../../../../../docs/adr/0035-harness-log-driven-kernel.md) 的事件模型。目前没有（ADR 0055 只管缓冲区）。S1 开工前写成 `proposed`，S1 合入时改 `accepted`；也可以由 t06 写，开工前先查 t06 是否已写。
  - 组件文档、Lab 场景、`CHANGELOG.md`、`docs/modules` 的模块登记（`nbook.schedule`；`nbook.bots` 也没登记，一并补）。
  - `kit/approval/review.ts`、`kit/guards/loop-guard.ts`、`kernel/run/interaction.ts` 的模块头注释。
- 晋升时：去掉 planned 标记；“（planned：删除，由…取代）”的句子改成“（已删除）”留号；`docs/specs/README.md` 把 `bots/schedule.md` 从待实现表挪到已实现表。

## 切片

| 片 | 内容 | 关键设计 | 提交边界 |
|---|---|---|---|
| S1 | 内核的期限、到期、过期的运行、先后 | kernel（期限与过期） | 单独提交 |
| S2 | 宿主来源的字段与校验、给模型的来源行 | kernel 与 kernel/view（来源） | 单独提交；S1、S2 合成一个审查范围 |
| S3 | 审批模型的材料分四类、循环守卫只认用户的话 | kit | 单独提交 |
| S4 | 宿主后端：`agentKey` 的字段与期限、远程设置、子会话继承、`ask-expired`、主对话 30 分钟、CHANGELOG | agent 与 bots 后端 | 单独提交（岗位 Profile 加日程工具那一行跟 S6） |
| S5 | nb-agent-ui 的过期显示与适配器；宿主的过期占位与提示；`agent.headActions` 贡献点 | nb-agent-ui、agent/web | 单独提交 |
| S6 | `nbook.schedule` 服务端：校验、cron、存储、队列、计时、到点、发出、跟踪、补发、工具、服务、远程、诊断；岗位 Profile 的日程工具 | schedule 服务端 | 单独提交（可按“校验与存储”“到点与发出”“工具、服务与远程”拆三个提交） |
| S7 | 日程抽屉、列表、表单、聊天头按钮、命令、Lab 场景 | schedule 界面 | 单独提交 |
| S8 | e2e：日程的新文件、过期的显示、受影响的旧用例 | 测试分工 | 子代理分两段提交 |

顺序：S1 → S2 → S3 → S4 → S6 → S5 → S7 → S8。S5 只依赖 S1 的事件形状，可以和 S6 交换；S8 的第一段（用例先写、先失败）在 S5 开工时派。

各片自跑验证：

- S1：`bun run --cwd packages/nb-harness test -- src/kernel/run/interaction.test.ts src/kernel/run/invoke.test.ts src/kernel/run/tools.test.ts src/kernel/run/control.test.ts src/kernel/run/buffer.test.ts`；`bun run --cwd packages/nb-harness typecheck`。新用例在 `interaction.test.ts`：同一回复两个审批到期（一个 `expired`、一个 `expired-run`，同一个写入批）；过期的运行里再审批直接 `denied`、再同步提问直接 `unavailable`、异步提问照常；用户插话取走后照常询问；到期前应答不再到期；到期后应答得 `already-answered{kernel, expired}`；会话设置与消息期限的优先级、等着时改设置不改已有的 `expiresAt`；重开不计时。嵌套调用与 `questions: "caller"` 在 `invoke.test.ts` 已有的用例旁各一条。全部用手动时钟，不按真实时间等。
- S2：`bun run --cwd packages/nb-harness test -- src/kernel/view/view.test.tsx src/kernel/session`（含 `as` 的校验）；`typecheck`。新用例：`label` 带换行时 `as` 抛 `TypeError`；宿主带 `zone`、`userAuthored` 的话在请求里第一行的格式；会话身份的来源行；用户的话不加；Profile 的 `render` 盖过缺省时不加。
- S3：`bun run --cwd packages/nb-harness test -- src/kit/approval src/kit/guards`；`typecheck`。`review.test.ts` 四类各一段、只有后两类时的说明、提醒不在材料里；`guards.test.ts` 宿主或会话的话开的一轮仍以 `tool-call-loop` 收口、用户的话解除。
- S4：`bun run --cwd packages/neuro-book test:bun -- src/plugins/agent/sessions.test.ts src/plugins/agent/subagents.test.ts src/plugins/agent/builtin-tools.test.ts src/plugins/agent/auto-review.test.ts src/plugins/agent/permissions.test.ts src/plugins/bots/backend/main.test.ts src/plugins/bots/bots.test.ts`；`bun run --cwd packages/neuro-book typecheck`。
- S5：`bun run --cwd packages/nb-agent-ui test`；`bun run --cwd packages/nb-agent-ui typecheck`；`bun run --cwd packages/neuro-book test:vitest -- src/plugins/agent/web`；`bun run --cwd packages/neuro-book typecheck`。
- S6：`bun run --cwd packages/neuro-book test:bun -- src/plugins/schedule`；`typecheck`。纯函数的单测（校验、cron 与夏令时、`commandId`、到点判定、发出之后的跟踪、补发的数法）逐行对 Spec 的表；插件测试 `schedule.test.ts` 用真实内核、真实 `nbook.agent` 与 `nbook.bots`、本机假端点、手动时钟（Spec 的 Smoke）。崩溃点（快照之后、`send` 之前；`send` 受理之后、记下结果之前）用存储与时钟注入的故障点模拟，再用同一状态根重启服务。
- S7：`bun run --cwd packages/neuro-book test:vitest -- src/plugins/schedule/web`；`typecheck`；Lab 场景截图（`nbdev shot`，亮色）。
- 收口：`bun run test:affected --since master`；`bun run docs:check`；`bun run governance:check`。

## 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| harness.runtime 输出 123–127，验收 19、20 | `kernel/run/interaction.test.ts`、`invoke.test.ts`（S1） |
| harness.runtime 输出 121、122，验收 18；harness.profile 输出 7 | `kernel/view/view.test.tsx`、`kernel/session` 的 `as` 用例（S2） |
| harness.session 输出 28 | S1、S2 的用例读日志里的新字段；旧日志的读取用 `kernel/log` 已有的旧日志夹具 |
| harness.host-kit 输出 13，验收 4；agent.permissions 输出 20，验收 15 | `kit/approval/review.test.ts`（S3）；`neuro-book` 的 `auto-review.test.ts`（真实内核，S4） |
| agent.run-guards 输出 10，验收 4 | `kit/guards/guards.test.ts`（S3）；`neuro-book` 的真实内核用例放 `permissions.test.ts` 旁的守卫用例里（S4） |
| agent.sessions 输出 21、31，验收 7 | `sessions.test.ts`（S4） |
| agent.subagents 输出 3，验收 10 | `subagents.test.ts`（S4） |
| agent.builtin-tools 输出 25，验收 5 | `builtin-tools.test.ts`（S4） |
| bots.main-conversation 输出 8，验收 5 | `bots/backend/main.test.ts`（S4） |
| bots.bots 输出 3 | `bots/bots.test.ts` 的 Profile 用例（S6） |
| agent.conversation 输出 14、62，验收 16；ui.agent-conversation-view 验收 47 | `kernel-transcript.test.ts`、向导与停靠区的 dom 测试（S5）；e2e `agent-conversation.e2e.ts` 新用例（S8） |
| agent.contributions 输出 27，验收 5 | `agent/web` 的 dom 测试与测试插件（S5） |
| bots.schedule 输出 1–3，验收 3（校验与确认部分） | `schedule/backend/entries.test.ts`（S6） |
| bots.schedule 输出 2，验收 7 | `schedule/backend/cron.test.ts`（S6） |
| bots.schedule 输出 4–6，验收 3 | `schedule.test.ts` 的工具、服务、远程用例（S6） |
| bots.schedule 输出 7–13、15、16，验收 1、2、4、5、8 | `deliver.test.ts`（纯函数逐行）与 `schedule.test.ts`（真实内核）（S6） |
| bots.schedule 输出 14，验收 6 | `deliver.test.ts` 与 `schedule.test.ts`（拨时钟）（S6） |
| bots.schedule 输出 17–20，验收 9 | dom 测试（S7）；e2e `schedule.e2e.ts`（S8） |
| bots.schedule 输出 21 | `schedule.test.ts` 读诊断（S6） |
| workbench.commands 域词 | `src/convention-keys.test.ts` 或命令 id 的现有检查（S7） |

## 验证

- 起点基线（开工前在 worktree 起点各跑一遍记下）：`agent-conversation.e2e.ts`、`agent-messages-rail.e2e.ts`、`agent-subagents.e2e.ts`、`bots-chat.e2e.ts`、`lab-agent-ui.e2e.ts`。
- 合入前跑一次的 e2e 清单（6 个文件）：新的 `schedule.e2e.ts`；要改的 `agent-conversation.e2e.ts`（验收 16 一条）、`lab-agent-ui.e2e.ts`（过期占位的新场景）、`bots-chat.e2e.ts`（聊天头多了日程按钮，看定位是否撞名）；只核对的 `agent-messages-rail.e2e.ts`、`agent-subagents.e2e.ts`（聊天头右列多一个按钮，子代理入口的定位不应受影响）。
- 实施中改动后只重跑改到的文件与失败项。
- 真实模型（`test:llm`，各跑一次）：`run-guards.llm.test.ts`（宿主的话开的一轮仍被守卫停住）、`permissions.llm.test.ts`（`auto` 下子会话任务说明里的“可以删掉”不被当成授权）。
- 开发服务上点一遍（交付界面前，`nbdev dev start`）：给星璃建一条一次性日程（两分钟后）看到点后的消息与来源标签；建一条每周的，看下一次的淡字与开关；会话设 1 分钟期限后让 Agent 写作品、不批准，看过期占位与“知道了”。
- 留下的未验证边界：系统休眠后的计时器晚醒只用手动时钟模拟；夏令时只核 `Europe/London` 与 croner 自己的测试，不覆盖南半球与半小时偏移的时区；Windows 上的进程退出点只在 Linux 上模拟。

## 测试分工

- 主会话：S1–S7 的业务代码与纯逻辑单测、插件测试（`schedule.test.ts`）、dom 测试；审子代理的 diff；合入前的 e2e 清单与变异检查。
- Sonnet 子代理（worktree 从 Work 分支开，只改 `packages/neuro-book/e2e/` 与 Lab 场景）：
  - 第一段（S5 开工时派）：按 conversation 验收 16、view 验收 47 与 schedule 验收 9 写用例与辅助函数，先跑一遍确认失败；
  - 第二段（S7 合入 Work 分支后派新的）：跑清单、修用例、按产品缺陷、用例写错、环境归类交回摘要。
- e2e 里的时钟：conversation 验收 16 要拨钟 1 分钟。开工时先查 e2e 的 probe 服务端能否换手动时钟（测试场地 `settings/agent/webWorld` 的 `clockKey` 是手动时钟）；不能时这一条在 e2e 里只验到期之后的显示，到期本身由 S1 的单测与 S5 的 dom 测试兜底，并在 Task 记录里写明。
- 约定的 `data-*` 与可观察状态：
  - 聊天头的插件按钮：`data-head-action="<贡献 id>"`，日程的贡献 id 是 `nbook.schedule.drawer`；黄点 `data-head-action-dot`；
  - 抽屉：`data-schedule-drawer`，开着时 `data-open="true"`；两页 `data-schedule-tab="this" | "all"`，当前页带 `aria-selected="true"`；
  - 列表行：`data-schedule-entry="<条目 id>"`，`data-schedule-status="<status>"`（取值即 schedule 输出 16 的 `status`），待你确认时另有 `data-schedule-unconfirmed`；开关 `data-schedule-toggle`；确认小按钮 `data-schedule-confirm`；
  - 表单：`data-schedule-form`；重复方式 `data-schedule-repeat="once" | "daily" | "weekly" | "cron"`；下一次的淡字 `data-schedule-next`；冲突提示 `data-schedule-conflict`，两个按钮 `data-schedule-conflict-action="latest" | "mine"`；删除 `data-schedule-delete`；
  - 过期占位：`data-pending-expired="<事项 id>"`，“知道了”是 `data-pending-expired-dismiss`；`already-answered` 的提示 `data-pending-notice="expired" | "elsewhere"`；
  - 排队区与消息流里日程发的话：沿用宿主消息的来源标签（t15 的定位），文字是条目名。

## 不做与风险

- 不做：bot 设置页里改期限（t21）；按条目改期限（固定 30 分钟）；日程的历史页（只留最近 20 次在存储里、界面只显示上一次）；多 bot 的日程汇总；提醒（`hostNotice`）的来源行格式统一（见“要开发者定的”第 4 项）。
- 风险与审查：
  - S1（内核时序与单写者队列、日志格式）、S2（日志格式与给模型的请求）是高风险后端：按全局规则做快速审查，Opus `reviewer` 先审 S1–S2 的提交范围，同时开 omp `@review` 后台审同一范围。
  - S3 是安全边界（审批模型据此判断有没有用户授权）：快速审查，和 S1–S2 合成一个 omp 范围也可以，但 Opus 审查单独派。
  - S6 有自己的单写者队列、存储格式与崩溃恢复：快速审查（Opus 先审，omp 后台）。
  - S4 派 Sonnet 后端审查；S5、S7 派 Sonnet 前端审查；计划本身前后端分开派审查。
- 风险：过期的运行由日志归约推出，归约写错时重开会话会把一次已解除的运行判成仍过期。S1 的用例要在每个场景末尾用同一份日志重放一次，比较派生位。
- 风险：来源行改变给模型的请求前缀，按请求快照断言的现有测试会失败；实施时 `grep -rn "kind: \"host\"" packages/*/src` 列全受影响的测试，不截断，逐个确认是预期的变化。
- 风险：日程的跟踪靠读目标的快照与日志，目标会话很多、日志很长时每次醒来都读会慢。至多 100 条、只跟在途的那一次，醒来只读在途条目的目标；S6 的插件测试量一次 100 条都在途时一次醒来的耗时，超过 1 秒再议。
- 风险：`agent.headActions` 是 t15 的聊天头上新开的贡献点，t15 还在做。S5 开工前先变基到 t15 合入之后的 master，聊天头的结构以那时为准。

## 要开发者定的

1. **日程入口放在哪**
   - 背景：Spec 写的是推荐的做法（schedule 输出 17）。消息视图的聊天头右列现在只有子代理入口与“更多”（conversation 输出 44），t03 的设计稿里日程视图的位置要开工前再核一次。
   - 候选：A 聊天头的图标按钮，经新贡献点 `agent.headActions`，普通会话只在是某个条目的目标时显示，否则进“更多”；B 只放进聊天头的“更多”菜单，不加贡献点（插件往“更多”里加项仍要一个贡献点）；C 消息视图侧轨加第三页“日程”，列全部条目。
   - 推荐 A：bot 的日程是常用入口，放在看得见的位置；贡献点以后别的插件（例如记忆）也能用；C 把日程和会话列表混在一处，看不出是哪个对话的。代价：多一个贡献点要维护，聊天头右列至多再多两个按钮。
2. **来源行的时区从哪来**
   - 背景：来源行要写计划时刻（“YYYY-MM-DD HH:mm 时区”），现在没有“会话时区”的设置。
   - 候选：A 宿主来源带 `zone`，由发出者给（日程给条目的时区，Spec 已按这个写）；B 加会话级的时区设置，来源行都按会话的时区写；C 一律写 UTC。
   - 推荐 A：时刻的意义属于发出者（“每天伦敦时间 9 点”）；B 要新加一项设置与界面，而现在只有日程用到；C 让模型多做一次换算，容易把日子算错。代价：同一会话里不同来源的话可能写着不同的时区。
3. **父会话没设期限时，子会话要不要继承消息期限**
   - 背景：开发者定了“子会话继承父会话”。父会话（普通会话）没设期限、但这一轮是日程开的（消息期限 30 分钟）时，字面的“继承父会话”得到“不设”，子会话里的审批会一直等，父会话那边 30 分钟后已经过期。
   - 候选：A 继承这一轮生效的期限，含消息期限（Spec 已按这个写，subagents 输出 3）；B 只继承父会话的设置，没设就不设。
   - 推荐 A：用户不在时整棵树都应该能收口；B 会让日程开的一轮被子会话卡住。代价：实现要从父会话读到这一轮开头那条话的期限，可能要在内核给工具的上下文加一个只读值（见 S4 的说明）。
4. **来源行的格式与提醒的来源行要不要统一**
   - 背景：新的来源行是 `[系统 · <plugin> · <label> · 时间 时区 · 用户写下]`；提醒（`hostNotice`）现有的来源行（runtime 输出 115）是 `[系统 · <label>]`，`label` 空时才写插件 id，不带时刻。
   - 候选：A 两种都改成同一格式（提醒的格式变了，旧会话之后的请求前缀变一次）；B 新行按 Spec，提醒的不动；C 新行也不带插件 id，向提醒看齐。
   - 推荐 B：本 Task 不扩大到提醒；插件 id 让模型分得清是哪个插件发的（日程与别的插件的宿主话），值得留。代价：模型看到两种格式的系统行，统一留到以后改提醒时做。
