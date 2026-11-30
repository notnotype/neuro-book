# t13 实施计划：自有目录、去掉地址表、询问写明来源

状态：草稿，等开发者确认（2026-11-30）。确认前不改产品代码。

## Context

- 为什么做：现行审批有四关，同一次写在不同模式与审批模式下结论乱变（计划模式不问、普通模式“每次询问”要问、自动模式不问）；宿主写的子目录被当成草稿；Agent 另有一张没人用的地址分类表；向导靠 `reason` 里的固定串认来源，规则的 `reason` 能冒充，放行没有来源。详见提案 [Agent 审批简化](../../../../../docs/proposals/agent-approval-simplification.md)（`accepted`）与两轮审查的处理（[t01 证据](../t01-direction/evidences/)）。
- 期望结果：只写自有目录在任何模式下都不问；宿主写的子目录与 `cd` 之后的相对重定向收紧；询问与放行都带来源，界面写明为什么问、为什么没问；地址分类表删掉。
- 依据的 Spec（本 Task 已改成 `planned`，提交 `f1ab80ae7`）：
  - [`agent/permissions.md`](../../../../../docs/specs/agent/permissions.md) 输出 1、7、8、9、18、19、21、22、23 的 planned 句，新增输出 26（只写自有目录）、27（来源 `cause`）、28（记住按钮按来源），验收 10–14；
  - [`agent/modes.md`](../../../../../docs/specs/agent/modes.md) 术语“自有目录”、输出 1、11、验收 1、实现合同；
  - [`agent/resources.md`](../../../../../docs/specs/agent/resources.md) 输出 2（删）、4、10，验收 11，公开入口与不变量；
  - [`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md) 输出 5；
  - [`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md) 输出 17、39、94、96；
  - [`harness/host-kit.md`](../../../../../docs/specs/harness/host-kit.md) 接口、输出 2、3（删）、10，验收 1，不变量；
  - [`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 8、12，新增 60、61，验收 15；
  - [`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) `ToolCallView.approvedBy`、向导与详情的 planned 句、适配器选项 `approvalTextOf`，验收 45、46；
  - [`workspace/resources.md`](../../../../../docs/specs/workspace/resources.md) 写 `user://` 一句改指向 permissions 输出 7。
- 开发者已定：见提案决策记录与 [w00043 README](../../README.md) 的决定表；本计划另有待定项，见文末“要开发者定的”。
- 工作方式：在 worktree `.worktree/w00043-t13`（分支 `w00043-t13/approval-simplification`）实现；主会话写业务代码与纯逻辑单测；e2e 迁移与新增可交 Sonnet 子代理（见“测试分工”）。

## 技术选型

无通用问题。命令拆分、只读判断、路径展开都沿用 nb-harness `kit/approval/rules.ts` 与 `kit/shell` 已有的实现，不引新库。

## 关键设计

### `packages/nb-harness/src/kernel`（内核：`cause` 透传）

- `kernel/api/tool.ts` 的 `ApprovalVerdict`：`{verdict: "allow"; by; cause?: JsonValue}`、`{verdict: "ask"; reason?; remember?; cause?: JsonValue}`；`deny` 不变。
- `kernel/run/tools.ts`（约 435、653、711 行三处）：写 `interactionRequested.request` 时带上 `cause`；写 `toolStarted.approval` 与 `nestedToolStarted.approval` 时，钩子放行的带 `cause`，用户应答放行的只有 `by: "user"`。嵌套调用的询问走同一段（runtime 输出 94）。
- 日志事件类型（`kernel/contracts` 里 `toolStarted`、`nestedToolStarted`、审批请求的形状）加可选 `cause?: JsonValue`；读旧日志不补。
- 不变量：内核不解释 `cause`，同 `remember`；`by` 取值不变。不给它另起上限（`remember` 同样没有），上限由宿主保证（permissions 输出 27 的 `label` 至多 200 字符）。名字与输出 103 的 `cause`（话为什么留着）、待处理事项的 `source` 不同对象，注释写明。

### `packages/nb-harness/src/kit/files`（布局与去掉 `classify`）

- `index.ts`：`SessionFiles` 去掉 `classify`；`SessionLayout` 去掉 `scratch`、`localWrites`，加 `own: {roots, except}`、`autoWrites`、`confirmWrites`。
- 加一个纯函数 `inOwn(layout, address): boolean`（放在 `kit/files/index.ts`，浏览器可用）：地址展开后落在某个 `own.roots` 下，且不在任何 `own.except` 下；`except` 按路径段名字比较不分大小写（`toLowerCase` 比较段名，同作品控制目录 `.nbook` 的判法，见 `packages/neuro-book/src/plugins/files` 里现有判法，实施时找到并复用）。
- `local.ts`（本机参考实现）：写授权保留为构造选项，值去掉 `"ask"`，只剩 `allowed`、`denied`。
- `kit/testing/files-contract.ts`：删掉断言 `classify` 的用例（三个），改成只核对 `write` 的结果；夹具不再要求 `classify`。

### `packages/nb-harness/src/kit/approval`（钩子：自有目录、`cd`、来源）

- `judge.ts` 的 `decide`：第 5 步“只写草稿”改成“只写自有目录”，不再只在 `gated` 时算；`localWrite` 参数改名 `autoWrite`（第 6 步 `auto` 免问）。`decide` 交回的结论带 `cause`（形状同 permissions 输出 27，类型 `ApprovalCause` 定义在 `types.ts` 并从 `kit/approval` 入口导出）。`yolo` 放过第 4 步询问时 `overrode` 是被放过的来源。
- `rules.ts`：`RuleHit` 加 `index`（层内第几条，从 0 起）；`layerResult` 记下命中规则的下标（按命令先后第一条得出这个结果的规则）；`mergeLayers` 交回 `{hit, layer}`。会话层的 `label` 取命中规则的命令模式（整个工具的记住没有 `label`），截到 200 字符。会话层的规则顺序沿用 `hook.ts` 77 行起的拼法（先整个工具、再按规则记的），下标即在这份数组里的位置。
- `hook.ts` 的 `createApprovalHook`：
  - 只写自有目录的判断：判定对象里有写路径、全部 `inOwn`、命令都只读（不看写重定向）；看整次调用；没有写路径的写入或执行工具、非命令的 `exec` 工具、看不懂的命令、有“算不出来”的写路径都不算。
  - `cd` 规则：`redirectTarget` 之前看这次调用拆出的命令里有没有 `cd`、`pushd`、`popd`（含 `$(...)` 与子 shell 里的，用 `kit/shell` 已有的拆分结果）；有就把相对路径的写重定向记为“算不出来”，带方案与磁盘路径照常。
  - `confirmWrites` 取代 `files.classify` 的 `ask`：写路径落在 `layout.confirmWrites` 下时第 4 步强制询问（来源 `confirm-writes`），判法与位置不变。
  - 取判定对象的条件（permissions 输出 9）：`needsSubjects(规则) || effect !== "read" && (gated || !(approvalMode === "yolo" || approvalMode === "allow-writes" && effect === "write"))`。
  - `remember`：来源是 `gate`、`confirm-writes`、`rules-invalid` 的询问写 `remember: false`；其余沿用 `rememberFor`。
  - `forcedBy`、`EscalationSource` 换成交 `cause`；`Escalate` 回调收到的 `Escalation` 带 `cause`，缺省转问把它放进 `ask` 结论。
- `review.ts` 的 `modelReviewer`：放行交 `{by: "mode:auto", cause: {kind: "reviewer", outcome: "allowed"}}`；转人工交 `{verdict: "ask", reason: 模型的理由, cause: {kind: "reviewer", outcome: "escalated"}}`；没有判定交 `reason` 为空、`cause.outcome: "failed"`。去掉 `reasons.failed`、`escalatedPrefix` 这类固定串选项。
- 不变量：判定顺序与 `decide` 是纯函数（permissions 不变量，`rules.test.ts`“判定顺序”）；来源只由钩子写，界面不从 `reason` 反推。

### `packages/neuro-book/src/plugins/agent/backend`（宿主：布局、单份名单、去掉分类）

- `resources.ts`：
  - 删掉 `classify` 与 `ResourceClass` 的实现；`sessionLayout` 给 `own: {roots: ["session://", "tmp://"], except: HOST_WRITTEN.map((name) => \`session://${name}/\`)}`、`autoWrites: project ? ["project://"] : []`、`confirmWrites: ["user://"]`。
  - `HOST_WRITTEN` 只留一份（挪到 `backend/schemes.ts` 或一个两边都导入的小模块），配一个 `isHostWritten(segment)`，按名字不分大小写比较；`schemes.ts` 的 `sessionRule` 与布局的 `except` 都用它。浏览器调用方照常能写（w00058 定的，`sessionRule` 里 Agent 与浏览器两条分支保持）。
- `shared/resources.ts`：删 `ResourceClass` 与 `SessionResources.classify`；插件 SDK 的类型产物随之变（见“要开发者定的”第 1 项）。
- `backend/permissions/index.ts`：不再传 `MODE_ASK_REASON`、`AUTO_FAILED_REASON`、`AUTO_ESCALATED_PREFIX`，`shared/permissions.ts` 里这三个常量删掉；闸门的文字（给模型的 `mode-blocked`）不变；`gated: modeOf !== "normal"` 不变。
- `CHANGELOG.md` 的 `[Unreleased]`：`### 改动` 写行为变化（普通模式下写会话自己的目录不再问；向导写明为什么问；工具详情写放行来源；记住按钮按来源显示）；`### 不兼容的改动` 写 `services.resources.classify` 与 `ResourceClass` 去掉（按第 1 项决定）。

### `packages/nb-agent-ui`（视图：第一行、按钮、放行来源）

- `src/types.ts`：`PendingApprovalView` 加 `always?: false`（只少“以后都允许”）；`reason` 的注释改成“宿主写好的为什么问”。`ToolCallView` 加 `approvedBy?: Text`。
- `vue/wizard/AgentApprovalWizard.vue`：第一行已经是 `item.reason`（79 行），挪到工具与目标之前、去掉截断；`allow-always` 按钮条件改成 `item.remember !== false && item.always !== false`。停靠区（`AgentDock.vue`）用同一个组件，跟着变。
- 工具详情：详情容器的最后一行画 `approvedBy`（小字、次要色），`data-tool-approved-by` 标记；子调用同样。
- `src/kernel-transcript.ts`：选项 `approvalTextOf?: (approval: {by: string; cause?: JsonValue}) => Text | undefined`，在读 `toolStarted`、`nestedToolStarted` 时填 `approvedBy`。
- 视图不认识 `ApprovalCause` 的种类：文案由宿主写（见“要开发者定的”第 2 项）。
- 组件文档（`AgentApprovalWizard.md`、`AgentDock.md`）随改；Lab 场景在 `packages/neuro-book/src/plugins/lab/web/fixtures/nb-agent-ui/view.scenes.ts` 加“为什么问”的三种（规则询问只有本会话、闸门两个都没有、审批模式两个都有）与一条带 `approvedBy` 的工具调用。

### `packages/neuro-book/src/plugins/agent/web`（宿主界面：来源到文案）

- `session-host.ts`（约 2012 行的 `approvalReason` 与 `pendingView`）：删掉按固定串认来源的分支；按 `request.cause` 写 `reason`（文案表即 conversation 输出 60），`cause.kind === "rule"` 时给 `always: false`；没有 `cause` 时照旧显示 `request.reason`。
- 给 harness 适配器的 `approvalTextOf`：按 conversation 输出 61 的表写；没有 `cause` 又不是 `by: "user"` 的交 `undefined`。
- 来源到文案的映射写成一个纯函数（`web/approval-cause.ts`），单测逐行对 conversation 输出 60、61 的两张表；`import type {ApprovalCause} from "@notnotype/nb-harness/kit/approval"`（只引类型，不把 `kit/approval` 的运行时代码带进浏览器包）。
- 文案进 `nbook.agent` 的 locales（中英各一份）；审批模式 `ask` 的说明改成 conversation 输出 8 的句子；nb-agent-ui 的 `approvalModeWhileGated` 改成 modes 输出 11 的句子。
- 权限规则页（`components/PermissionRulesPage.vue`、`permission-page.ts`）：页头加固定说明一段（permissions 输出 22 的 planned 句），四档审批模式的说明与菜单共用 locales 键。

## Spec 与文档改动

- 已完成：上面 Context 列的九份 Spec（提交 `f1ab80ae7`）。
- 实施时：`kit/approval`、`kit/files` 的模块头注释改成自有目录与来源；`PermissionRulesPage.md`、`AgentApprovalWizard.md`、`AgentDock.md` 随改；`CHANGELOG.md` 两条。
- 晋升时：去掉 planned 标记、删掉“（planned：删除）”的句子改成“（已删除）”留号；`docs/specs/README.md` 注册表里 `agent/resources.md` 的“改写与分类”、`harness/host-kit.md` 的“地址改写与写入分类”两处措辞改掉；把 `ui/agent-conversation-view.md` 里补上的“以后都允许”按钮核对已有测试（`AgentWizard.dom.test.ts`、`wizard.test.ts`）。

## 切片

| 片 | 内容 | 关键设计 | 提交边界 |
|---|---|---|---|
| S1 | 内核 `cause` 透传 | kernel | 单独提交 |
| S2 | 套件：布局、去 `classify`、钩子自有目录、`cd`、来源、审批模型 | kit/files、kit/approval | S2、S3 同一个提交范围（S2 单独提交后 neuro-book 类型检查不过，两片连着提交，中间不合入） |
| S3 | 宿主后端：布局、单份名单、去分类、去固定串、迁移后端测试、CHANGELOG | backend | 同上 |
| S4 | nb-agent-ui：第一行位置、`always`、`approvedBy`、适配器选项、Lab 场景、dom 测试 | nb-agent-ui | 单独提交 |
| S5 | 宿主界面：来源到文案、设置页说明、文案；迁移与新增 e2e | web、e2e | 单独提交（e2e 可由子代理分两段提交） |

各片自跑验证：

- S1：`bun run --cwd packages/nb-harness test -- src/kernel/run/interaction.test.ts src/kernel/run/invoke.test.ts src/kernel/run/tools.test.ts`；`bun run --cwd packages/nb-harness typecheck`。新增用例：钩子 `ask` 带 `cause` 时请求里有它、`allow` 带 `cause` 时 `toolStarted.approval` 有它、用户应答放行时只有 `by: "user"`、嵌套调用两种事件同样（在 `invoke.test.ts` 已有的嵌套用例旁）。
- S2：`bun run --cwd packages/nb-harness test -- src/kit`；`bun run --cwd packages/nb-harness typecheck`。用例写在 `kit/approval/hook.test.ts`（自有目录四行表、`except` 大小写、`cd` 三条、`confirmWrites`、`remember: false` 三种、取对象的条件）、`rules.test.ts`（命中带层与下标、“判定顺序”第 5 步改法、`overrode`）、`review.test.ts`（三种 `outcome`）、`kit/files/local.test.ts` 与合同测试。构造 `SessionFiles` 的其余测试（`restore`、`edit`、`preview`、`read`、`search`、`shell`、`kernel-resources`）只换布局形状。
- S3：`bun run --cwd packages/neuro-book test:bun -- src/plugins/agent/permissions.test.ts src/plugins/agent/modes.test.ts src/plugins/agent/resources.test.ts src/plugins/agent/builtin-tools.test.ts src/plugins/agent/builtin-tools-project.test.ts src/plugins/agent/subagents.test.ts src/plugins/agent/auto-review.test.ts src/plugins/agent/eval.test.ts src/plugins/agent/session-host.test.ts`；`bun run --cwd packages/neuro-book typecheck`。`builtin-tools.test.ts` 的五个“审批预览”用例改成写作品（有主项目的世界）；靠 `ask` 下写 `session://` 停下的用例逐个改目标（写作品、`user://` 或不只读的命令）。
- S4：`bun run --cwd packages/nb-agent-ui test`；`bun run --cwd packages/nb-agent-ui typecheck`；dom 测试在 `AgentWizard.dom.test.ts`、`AgentDock.dom.test.ts`（view 验收 45）与 `kernel-transcript.test.ts`（验收 46）。
- S5：`bun run --cwd packages/neuro-book test:vitest -- src/plugins/agent/web`（含 `permission-page.dom.test.ts` 与新的 `approval-cause.test.ts`）；`bun run --cwd packages/neuro-book typecheck`；e2e 见“验证”。

收口：`bun run test:affected --since master`；`bun run docs:check`；`bun run governance:check`。

## 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| agent.permissions 输出 1、26，验收 10 | `kit/approval/hook.test.ts`、`rules.test.ts`“判定顺序”；`neuro-book` 的 `permissions.test.ts`（真实内核、真实工具） |
| agent.permissions 输出 7，host-kit 输出 10 的 `confirmWrites` | `hook.test.ts`；`permissions.test.ts` 写 `user://` |
| agent.permissions 输出 8，验收 12 | `hook.test.ts` 的 `cd` 用例；`modes.test.ts`（`plan` 下 `cd sub && ls > out.txt`） |
| agent.permissions 输出 9，agent.contributions 输出 5 | `permissions.test.ts`（第三方工具提供方在询问前激活） |
| agent.permissions 输出 18、28，验收 13 | `hook.test.ts`（`remember: false`）；内核 `interaction.test.ts`（`invalid-answer`）；view 验收 45 的 dom 测试；e2e `agent-conversation.e2e.ts` 新用例 |
| agent.permissions 输出 19、21 | `auto-review.test.ts`、`review.test.ts` |
| agent.permissions 输出 27，验收 14 | `rules.test.ts`、`hook.test.ts` 逐行；`permissions.test.ts` 读日志里的 `toolStarted.approval`；`eval.test.ts` 嵌套 |
| agent.permissions 输出 22 | `permission-page.dom.test.ts` |
| agent.modes 输出 1，验收 1 | `modes.test.ts` |
| agent.modes 输出 11 | nb-agent-ui 输入框的 dom 测试（`approvalModeWhileGated`） |
| agent.resources 输出 4，验收 11 | `resources.test.ts`（Agent 被拒、浏览器可写） |
| agent.resources 输出 2、10 删除，host-kit 输出 2、3 删除 | 类型检查（`classify` 不再存在）；合同测试 |
| harness.runtime 输出 17、39、94、96 | `kernel/run/interaction.test.ts`、`invoke.test.ts`、`tools.test.ts` |
| agent.conversation 输出 8、60、61 | `approval-cause.test.ts`（两张表逐行）；`session-host.test.ts`（`pendingView` 的 `reason`、`always`） |
| agent.conversation 验收 15 | e2e `agent-conversation.e2e.ts` 新用例 |
| ui.agent-conversation-view 验收 45、46 | `AgentWizard.dom.test.ts`、`AgentDock.dom.test.ts`、`kernel-transcript.test.ts`；Lab 场景由 `lab-agent-ui.e2e.ts` 截图比对 |

## 验证

- 起点基线（开工前在 worktree 起点各跑一遍记下）：`agent-conversation.e2e.ts`、`agent-messages-rail.e2e.ts`、`bots-chat.e2e.ts`、`agent-subagents.e2e.ts`、`lab-agent-ui.e2e.ts`、`canon-write.e2e.ts`、`page-agent.e2e.ts`。
- 合入前跑一次的 e2e 清单（7 个文件，不超 8 个）：
  - 要改的：`agent-conversation.e2e.ts`（359、407、569 行写 `session://` 等批准的三处改目标；921–934 行三次写 `session://` 再点三次批准的改成不弹向导、看详情的放行来源；992、997 行核对；新增验收 15 一条）、`agent-messages-rail.e2e.ts`（203、559 行）、`bots-chat.e2e.ts`（92、109 行）、`lab-agent-ui.e2e.ts`（新场景的截图）。
  - 只核对不改的：`agent-subagents.e2e.ts`（写 `user://`，停靠区只点“批准”；来源变成 `confirm-writes` 后没有记住类按钮，用例不点它们，应照过）、`canon-write.e2e.ts`、`page-agent.e2e.ts`（写作品与页面工具仍要问，第一行新出现，不该影响定位）。
- 实施中改动后只重跑改到的文件与失败项。
- 真实模型：`permissions.llm.test.ts`（`test:llm`）跑一次，看 `plan` 走完与普通模式写 `session://` 不问。
- 开发服务上点一遍（交付界面前）：普通模式 `ask` 下让 Agent 写 `session://`、写作品、写 `user://`，看向导第一行、按钮与详情里的放行来源；设置的权限规则页看固定说明。
- 留下的未验证边界：大小写不敏感的卷（Windows、macOS 默认）上 `session://Attachments/` 的实际落盘，只在 Linux 上测名字比较；第三方工具提供方在询问前激活，只用测试插件验证。

## 测试分工

- 主会话：S1–S4 全部，S5 的宿主代码与 `approval-cause.test.ts`、`session-host.test.ts`、`permission-page.dom.test.ts`。
- Sonnet 子代理（S4 合入 worktree 分支后派，一段）：迁移上面列的四个 e2e 文件、写验收 15 的新用例、跑清单里的 7 个文件、把失败按产品缺陷、用例写错、环境归类；只改 `packages/neuro-book/e2e/` 与 Lab 场景。
- 约定的 `data-*` 与可观察状态：
  - 向导与停靠区的第一行：`.acv-approval__reason`（已有），加 `data-approval-reason`；
  - 记住类按钮：已有的 `data-approval-decision="allow-session"`、`"allow-always"`，不显示时不在 DOM 里；
  - 工具详情的放行来源：`data-tool-approved-by`，文字即 conversation 输出 61 的文案；
  - 权限规则页的固定说明：`data-permission-explainer`。

## 不做与风险

- 不做：`bot://` 进自有目录（随 bot 的提案）；“此刻生效的全部规则”整页视图；把模式闸门写成规则（提案第 4 小节）。
- 风险与审查：S1、S2 改日志格式（审批请求与 `toolStarted.approval` 多 `cause`）与审批时序（取判定对象的条件、`cd` 规则），属高风险后端：按全局规则做快速审查，Opus `reviewer` 先审 S1–S3 的提交范围，同时开 omp `@review` 后台审同一范围；S4、S5 派 Sonnet 前端审查。计划本身前后端分开派审查（Task README 已定）。
- 风险：激活条件放宽后，`ask` 下每次非读调用都会取判定对象，第三方工具提供方在询问前激活。由 `permissions.test.ts` 用真实插件宿主装一个测试插件兜底，核对激活发生在 `interactionRequested` 之前、拒绝后仍是激活状态。
- 风险：去掉固定串后，旧日志里审批模型的转问与“没有判定”只剩 `reason`，界面照旧显示 `reason`（审批模型的 `reason` 原本就带前缀），不补算来源。
- 风险：`by` 的分布变化（普通模式下一部分放行改记 `mode:scratch`），按 `by` 断言的现有测试要改；实施时 `grep -rn "mode:allow-writes\|mode:auto\|mode:yolo"` 列全再改，不截断。

## 要开发者定的

2026-11-30 开发者两项都选 A（见 Task README 的“来源与决定”）。

1. **去掉 `classify` 与 `ResourceClass` 算不算插件 API 的不兼容改动，怎么发**
   - 背景：提案说“内置插件里没有别的使用方”，但两者在插件 SDK 的公开面上（`dist/plugin-sdk/agent.d.ts` 里有 `ResourceClass` 与 `SessionResources.classify`，第三方工具经 `AgentToolImplementation.create(context, services)` 拿得到）。发布手册第 2 步：插件接口有不兼容改动时，发版时把 `PLUGIN_API_SINCE` 改成那一版，并在 `### 不兼容的改动` 写一条，已经构建的插件在新版本上就装不上。
   - 候选：A 删掉，按规则记“不兼容的改动”、下次发版提 `PLUGIN_API_SINCE`；B 删掉但不提 `PLUGIN_API_SINCE`（违反发布手册）；C 留一个标为弃用的 `classify`，按 `confirmWrites` 与写授权算出旧结果，下个大改再删。
   - 推荐 A：照规则走；产品在 canary、preview 阶段，没有已知的第三方使用方；C 等于留着第二份判断，正是提案要去掉的东西。代价：下次发版后，用 0.18.0 SDK 构建的第三方插件要重新构建才能装。
2. **审批来源在视图层的形状**
   - 背景：提案“影响”一节写“nb-agent-ui：待审批数据与工具调用的数据各加 `cause`”。`cause` 的种类（这本书的规则、自有目录等）是 NeuroBook 的说法，nb-agent-ui 是不认宿主的视图包。
   - 候选：A 视图只收宿主写好的文字：向导第一行沿用已有的 `reason`，按钮多一个 `always?: false`，工具调用多 `approvedBy?: Text`，适配器选项 `approvalTextOf` 由宿主给（Spec 已按这个写）；B 视图收原始 `cause`，自己按种类出文案与按钮。
   - 推荐 A：同已有的 `authorOf`、`held.reason` 由宿主写好文字的做法；文案（“这本书的规则”）属于宿主；视图包不跟着来源种类改版本。代价：与提案原文的一句不一致，在提案的决策记录追加一行。
