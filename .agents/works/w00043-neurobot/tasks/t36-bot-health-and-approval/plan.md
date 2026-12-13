# w00043 t36 实施计划（草稿 2）：bot 的状态与审批说清楚

状态：草稿 2，2026-12-13 Sonnet 写，依据是草稿 1 的两份设计审查（前端 12 条、后端 13 条）与开发者同日的四项决定（见 [README](README.md)）。未实施，没有改产品代码，没有跑真实模型。代码读的是 master 当日的版本。

细节拆在 `plan/`：[design.md](plan/design.md)（设计与读代码得到的事实，含决定 3 的前提核实）、[spec-draft.md](plan/spec-draft.md)（Spec 改动草稿全文，标 planned）、[tests.md](plan/tests.md)（用例映射、变异、Lab、e2e）。派实施子代理时给本文件与它那一片。

## 1. Context

来源：[user.txt](../../research/2026-12-12-bot-experience/user.txt) 条目 12、19、20、21；[daily.txt](../../research/2026-12-12-bot-experience/daily.txt) 发现 7（审批）与发现 8（人设、记忆）。条目 22 不做：开发者偏好界面不写解释内部处理的文字。

名词：快照是会话在建会话、压缩、/reload、清空四个时刻读下的人设与常驻记忆，平时不跟着磁盘走（[bots/memory.md](../../../../../docs/specs/bots/memory.md) 输出 5）。宿主提醒是对话状态栏里画成警示色的一块提示，现有断线与费用告警，本 Task 加第三种。

| 编号 | 问题（读代码核实） | 处理 |
|---|---|---|
| P1 | 改了人设后没有任何线索要 /reload；快照只在四个时刻取，没人比较磁盘与快照 | S4：人设已变时出宿主提醒，点“应用”等价 /reload |
| P2 | 记忆读不了、frontmatter 坏、放不全时界面仍说“已重新读取”，原因只在诊断里 | S4：同一处出提醒，状态由服务端现读算出；这类没有动作 |
| P3 | 会话没有所属书时 canon 写入缺 `project`，批准后才失败 | S2：这种会话把 `project` 声明为必填，内核的参数校验在批准前拒绝 |
| P4 | 文件被拒的结果只有码，模型不知道改哪里 | S1：拒绝带原因，覆盖字面授权的全部出口 |
| P5 | 写设定的审批卡标题“修改文件”，参数一行 JSON；“以后都允许”范围没写 | S5：按工具 id 选标题与一句话；范围记 Spec 已知限制 |
| P6 | 写设定后聊天里只有“1 次操作” | S6：结果行按结果写标题，折叠行写“改了设定”，新建条目可点 |

已由别的 Task 解决，这里不做：t13（bot 自己目录里的写入不问、审批卡第一行写原因）、t34（canon 的 `project` 参数）、t35（出错后继续）；t37、t38、t39 的条目不在这里。

## 2. 技术选型

不引新库，不新增贡献点。复用：

- 宿主提醒：数据放进对话上下文 `ctx.reminders`，画在状态栏现有的提醒块里；提供方扩已有的 `SessionOwnerProvider`（可选 `reminders()`）。状态栏数据项（`agent.statusItems`）窄时先收起、能被关掉，不合开发者决定 1。
- 必填声明：在工具声明上加可选 `book` 标记，沿用内核现成的 `invalid-arguments`；版本加后缀的做法有 eval 的先例。决定 3 的前提已核实成立，见下一节。
- 审批卡与结果行：`agent.toolCards` 的实现加可选 `approval`，渲染器登记加可选 `phrase`。
- 拒绝原因：放进授权结果，`AuthorizeResult` 的联合类型保持不变。

## 3. 关键设计

正文在 [design.md](plan/design.md)，这里只列要点。

- **决定 3 前提（design.md 第 0 节）：成立。** 日志只记工具的 id 与 version（`nb-harness/src/kernel/api/events.ts:252`），比较只看这两项、每个请求边界一次（`kernel/run/loop.ts:274-282`），参数 schema 不进日志；声明本来就按会话重算（`kernel/run/tools.ts:64-70`、`plugins/agent/backend/tools.ts:174-188`），eval 已有“同 id 同 version 加后缀、按会话变”的先例（`plugins/agent/backend/eval/tool.ts:76-80`）；会话的 `project` 创建后不变（`kernel/session/session.ts:580、766`）。嵌套调用走同一份声明与参数校验。做法：只给无书那一种声明加 `+book` 后缀；已有的无书会话升级后写一条 `tools-changed`，记已知限制。
- **宿主提醒（S3）。** 形状：`ctx.reminders` 加 `HostReminderView {id, text, action?}`，内置动作 `reminder.act`。画法并入断线、费用告警所在的提醒块（`AgentStatusBar.vue` 69-71、210-218 行）：警示色、不收起、计入 `reserved`；有动作时是真按钮；出现与消失只做透明度过渡，减弱动效下无；读屏用常驻的 `role="status"` 区。提供方是 `SessionOwnerProvider.reminders()`；宿主执行走新的 `reloadSession`，不经 `contextCommand`，不改输入框。运行中动作禁用，与 /reload 运行中被拒一致。
- **状态（S4）。** 人设已变：现读渲染的指纹与 `mount` 登记的会话指纹比；记忆只报读不了、frontmatter 坏、放不全（`shortfall(collected) !== null`），不报内容变化。检查传只收集的 `report`，不写诊断；服务端按 bot 单飞合并、短缓存；`reloaded`、`contextCleared`、`compaction`、一轮结束与目录变动时刷新。
- **审批卡（S5）与结果行（S6）。** `PendingApprovalView` 加 `toolId`、`title`、`summary`，四处按显示名判断改按 `toolId`；结果行标题按状态写；折叠行靠渲染器的 `phrase`；条目只在窗口绑定的是被写的那本书时可点，所以写入结果的 `details` 加 `project`。
- **文件拒绝原因（S1）。** 字面授权的四处拼接收成一个方法，原因含调用方与读写之分。

## 4. Spec 与文档改动

全文在 [spec-draft.md](plan/spec-draft.md)，都标 planned，合入后晋升。涉及：`agent/permissions.md`（必填声明、拒绝原因、已知限制含“以后都允许”的范围）、`agent/conversation.md`（审批卡、输出 65、71）、`agent/contributions.md`（输出 28、会话属主给提醒）、`ui/agent-conversation-view.md`（宿主提醒）、`bots/memory.md`（输出 9、第 30 行、新增提醒）、`canon/agent-tools.md`（输出 29、结果行）。同名文档：`AgentStatusBar.md`、`AgentApprovalWizard.md`、`AgentWizard.md`、`AgentDock.md`。用户可见改动在 `CHANGELOG` 的 `[Unreleased]` 补条目。

## 5. 切片

每片一个提交、可单独验证。依赖：S4 依赖 S3；其余互不依赖。

| 片 | 内容 | 大小 |
|---|---|---|
| S1 | 核实与文件拒绝原因：先做验证步骤（见下），再做 P4 的四处出口与 `authorizeBots` 的原因 | 小 |
| S2 | 必填声明：`book` 标记、`forSession` 的补充与 `+book` 后缀、七处标记点；含 eval 嵌套调用与日志回放用例 | 中 |
| S3 | 宿主提醒口子：`ctx.reminders`、`reminder.act`、状态栏画法与过渡、`SessionOwnerProvider.reminders`、`reloadSession`；Lab 场景 | 大 |
| S4 | 人设与记忆的状态：`memoryHealth`、指纹表、单飞与缓存、推送、bots 提供方 | 大 |
| S5 | 审批卡：`toolId`、`title`、`summary`、`approval`，四处判断与 `rememberKey` | 中 |
| S6 | 结果行与折叠行：按结果写标题、`phrase`、`details.project`、条目可点 | 中 |

S1 的验证步骤（探针，不改产品）：
1. 每个要跑的 e2e 文件先在改动前跑一遍基线（清单见第 7 节），对 `e2e-known-preexisting-failures`。
2. 用真实内核跑探针确认 design.md 第 0 节：同 id 同 version、不同会话声明不同，回放与分叉不产生多余的 `tools-changed`。不成立则停下报告，回到“批准前检查”的原方案并按后端审查 B3、B4、B9、B12 修。
3. F5 核实：`withWorld` 的 `book` 能否给 `details.project`、它的 id 形式与窗口项目是否一致、条目页打开别的书的条目时的实际行为、`details` 在 `ToolCallView` 里是否保留。
4. S4 的三项待核（`reloaded`、`compaction` 事件的可观察性，目录变动的订阅入口，`mount` 对重启后已开会话的行为），见 design.md 第 3 节。

顺序 S1、S2、S3、S4、S5、S6：S3 与 S4 是同一个界面口子，放在一起走查；S5、S6 是 canon 工具卡的两面。

## 6. 验收映射

编号以 spec-draft.md 为准（写法“新增 n”）。用例映射、变异与现有用例的改写见 [tests.md](plan/tests.md)。摘要：

| 验收 | 用例 |
|---|---|
| 文件拒绝带原因，四处出口各自成立（S1，新增 2） | `bots/backend/scheme.test.ts`、`files/backend` 的 mounted 用例，经真实 `files.write` 入口 |
| 无书会话缺 `project` 不被问，含 eval 嵌套调用；有书会话声明不变（S2，新增 1） | `agent/backend` 声明用例、`canon` 与 plot 的 agent-tools 用例、nb-harness 日志用例 |
| 提醒出现、不收起、可点、运行中禁用、读屏播报、过渡（S3，新增 6） | `AgentStatusBar.dom.test.ts`、`session-host` 用例、Lab 场景 |
| 人设已变与记忆问题各自出现与消失，不写诊断，单飞，重启后仍报（S4，新增 5、7） | `bots/backend/memory.test.ts`、`owner-providers.test.ts`、bots web 用例、`bots-health.e2e.ts` |
| 审批卡标题与一句话，撞名的插件工具不被画错，“本会话都批准”不串（S5，新增 3） | `wizard.test.ts`、向导与停靠区 dom 用例、`session-host` 映射用例 |
| 结果行标题按状态、折叠行写“改了设定”、条目只在同书可点（S6，输出 71、新增 8） | `tool-cards.canon.dom.test.ts`、`process-summary.test.ts`、`canon` agent-tools 用例、`agent-approval-canon.e2e.ts` |

## 7. 验证

- 受影响包：`bun run test:affected`，不跑全量。涉及 `nb-harness`、`nb-agent-ui`、`neuro-book` 的 `agent`、`bots`、`canon`、`plot`、`files`。
- 类型：后端 tsc 也查 `src/shared` 与测试；vue-tsc 三段分开跑，加 `NODE_OPTIONS=--max-old-space-size=6144`；成片的无关错误先清增量缓存再判。
- `governance:check`；跨插件导入要跑 `architecture.test.ts`；新增 canon 的 tool-cards 要跑 `server.test.ts` 的插件名单。
- e2e 共 7 个文件，在 8 个以内，不需要 `NB_E2E_WIDE`：`bots-chat`、`bot-settings`、`canon-write`、`agent-conversation`、`lab-agent-ui`（改前先各跑基线），新增 `bots-health`、`agent-approval-canon`。1440 视口；跑前看负载（低于 14 且稳定）、停掉多余服务；之后只重跑覆盖改动的文件与失败项。
- Lab：提醒、审批卡、结果行的场景各有中文与英文，另有 390 宽，清单在 tests.md。UI 改动在开发服务上点一遍；提醒的过渡与禁用态交开发者手测。
- 没有真实模型调用：审批与工具结果走假模型端点；提醒不依赖模型。

## 8. 测试分工

本 Task 分六片，S3 与 S4 偏重，预计一到两次上下文做完，主会话自己写，不并行派 e2e 子代理。约定的 `data-*` 挂在组件上，不写死元素：`data-status-reminder="<id>"` 挂在每块宿主提醒的外层、`data-status-reminder-action` 挂在带动作的那一块（禁用时带 `aria-disabled`）；`data-nb-approval-title` 挂在审批卡标题上。已有的 `data-status-reminders`、`data-status-cost-warned`、`data-status-connection` 不改。

## 9. 不做与风险

不做：

- 不为“人设为空”提示（回落岗位默认是设计）；不提示记忆内容的变化（bot 自己写记忆，重载会让提示词缓存失效）。
- 不收窄“以后都允许”，卡上不加说明（开发者决定 4）。
- 不做“批准前检查”与新拒绝码；文件级的受保护路径、不存在的挂载点、地址无效仍是批准之后才失败，但结果带原因。
- 不为状态栏数据项做提醒；不做保存人设时的编辑器提示。
- 不做旧会话的迁移（含已有无书会话的一条 `tools-changed`）。

风险与已知限制：

- 书名写错仍是批准后才失败，第一次失败的文字是通用的参数错误，没有已登记的书。
- 回退与分叉的会话，人设指纹跟最近一次取快照。
- 记忆有问题的提醒没有动作，/reload 之后结果线仍写“已重新读取”，状态以提醒为准。
- 提醒并存时窄宽放不下，后来的块省略号截断；文案暂定“人设改过了”“应用”，Lab 与评审里最后定。
- 现读磁盘约 0.3 秒（900 个文件），靠单飞与缓存控制，不在每个请求上算。

## 草稿 2 相对草稿 1 的变化

按 [设计审查处理表](evidences/design-review-disposition.txt) 的编号。F1–F12 是前端审查的第 1 到 12 条，B1–B13 是后端审查的第 1 到 13 条。

- **F1**：审批卡的标题与一句话由宿主填进 `PendingApprovalView`，来源是工具卡片实现的可选 `approval(args, ctx)`；写进 contributions 输出 28（S5）。
- **F2**：显示名的四处（向导标题、收起小条、停靠区摘要、读屏播报）与 `rememberKey` 都改按 `toolId`，无 `toolId` 回落显示名，补撞名用例（S5）。
- **F3**：折叠行的“改了设定”靠渲染器的 `phrase` 并进 `describeChain`，不靠静态 `title`（S6）。
- **F4**：行标题按状态与结果写（S6）。
- **F5**：新建条目只在窗口绑定的是被写的那本书时可点，名字与种类取自 args；`details` 加 `project`；运行时核实项排进 S1。
- **F6、F7、F8、F9**：由决定 1 取代：改成对话状态栏提醒块里的宿主提醒，警示色、不收起、可点、有过渡；点击走专门的 `reloadSession`，不经 `contextCommand`、不写输入框；运行中动作禁用，写进 Spec 并测；与 /reload 结果线的关系见第 9 节（S3、S4）。
- **F10**：随 `will-fail` 一起取消（决定 3）；必败调用由内核的参数校验处理。
- **F11**：Lab 英文与 390 宽场景、同名 .md、动效清单排进切片与 tests.md。
- **F12**：由决定 4 取代：“以后都允许”不收窄，卡上不加字，范围记 Spec 已知限制。
- **B1**：拒绝原因覆盖字面授权的全部出口，收成一个方法；验收经真实 `files.write` 入口，四处各自做变异（S1）。
- **B2**：原因含调用方与读写之分，放进授权结果；`authorizeBots` 的两类 `permission-denied` 分别写（S1）。
- **B3**：随 `precheck` 一起取消（决定 3）：没有批准前检查，也就没有取会话上下文的问题。
- **B4**：随 `precheck` 一起取消：不再有自造的 deny 形状与“没有执行”文字；plot 里同样的无书工具按决定 3 一并标 `book`。
- **B5**：指纹不放脱离日志的表：在 `mount` 按当前片登记，随会话信号清理；重启后打开已有会话改人设仍报，补 e2e。表只存指纹，是否算“违反日志归约”按审查原意留给审查确认。
- **B6**：`memoryHealth` 传只收集的 `report`，不重复写诊断；补读不了、非 UTF-8、截断、`shortfall` 的状态。
- **B7**：刷新触发补 `reloaded`、`contextCleared`、`compaction`；服务端单飞合并、短缓存；“已变”只看人设，bot 自己写记忆不催用户（决定 2）。
- **B8**：采用候选 C：声明按会话把 `project` 设为必填，沿用 `invalid-arguments`；前提在 design.md 第 0 节核实成立。
- **B9**：随 `precheck` 一起取消；剩下的“通用参数错误没有已登记的书”记已知限制。
- **B10**：原因区分读与写；资源管理器不显示原因，Spec 写明只给模型与工具结果。
- **B11**：状态统一成现读磁盘，回答“现在重新读取会发生什么”；状态不互斥，表里只留人设指纹。
- **B12**：随 `precheck` 一起取消。
- **B13**：由决定 4 取代：事实写进 Spec 已知限制（整个工具、所有书、所有会话、永久），不收窄。

## 待确认

文案与一个界面取舍，开发者在 Lab 走查或评审时定，不阻塞开工：

1. 提醒的文案（暂定“人设改过了”、动作“应用”）与记忆问题的几句短句。
2. 记忆有问题的提醒没有动作，/reload 之后结果线仍写“已重新读取”（决定 1 写的是“点了重新载入”，这里只有“人设已变”带动作，因为其余几种重载修不好）。
3. 已有的无书会话升级后会得到一条 `tools-changed` 提示，开发者若不接受，要改成按会话版本固定或做迁移。
