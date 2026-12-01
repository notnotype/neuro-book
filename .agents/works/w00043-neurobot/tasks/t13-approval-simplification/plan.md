# t13 实施计划：自有目录、去掉地址表、询问写明来源

状态：草稿，设计审查已处理（2026-11-30，[处理表](evidences/design-review-disposition.md)），等开发者确认。确认前不改产品代码。

## Context

- 为什么做：现行审批有四关，同一次写在不同模式与审批模式下结论乱变（计划模式不问、普通模式“每次询问”要问、自动模式不问）；宿主写的子目录被当成草稿；Agent 另有一张没人用的地址分类表；向导靠 `reason` 里的固定串认来源，规则的 `reason` 能冒充，放行没有来源。详见提案 [Agent 审批简化](../../../../../docs/proposals/agent-approval-simplification.md)（`accepted`）与两轮审查的处理（[t01 证据](../t01-direction/evidences/)）。
- 期望结果：只写自有目录在任何模式下都不问；宿主写的子目录、`cd` 之后的相对重定向、`~` 与通配符的重定向、指向别处的符号链接收紧；询问与放行都带来源，界面写明为什么问、为什么没问；地址分类表删掉。
- 依据的 Spec（本 Task 已改成 `planned`，提交 `f1ab80ae7`，设计审查后再改一次）：
  - [`agent/permissions.md`](../../../../../docs/specs/agent/permissions.md) 输出 1、7、8、9、18、19、21、22、23 的 planned 句，新增输出 26（只写自有目录）、27（来源 `cause`）、28（记住按钮按来源），验收 10–14、16–18；
  - [`agent/modes.md`](../../../../../docs/specs/agent/modes.md) 术语“自有目录”、输出 1、验收 1、实现合同；
  - [`agent/resources.md`](../../../../../docs/specs/agent/resources.md) 输出 2（删）、4、10，验收 11，公开入口与不变量；
  - [`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md) 输出 5；
  - [`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md) 输出 17、39、94、96、97；
  - [`harness/host-kit.md`](../../../../../docs/specs/harness/host-kit.md) 接口、输出 2、3（删）、10，验收 1，不变量；
  - [`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 8、11、12，新增 63、64，验收 15（审批来源两条原先写成 60、61，与 w00058 t02 的两条重号，已改成末尾追加的 63、64）；
  - [`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) `ToolCallView.approvedBy`、向导与详情的 planned 句、适配器选项 `approvalTextOf`，验收 45、46；
  - [`workspace/resources.md`](../../../../../docs/specs/workspace/resources.md) 写 `user://` 一句改指向 permissions 输出 7。
- 开发者已定：见提案决策记录与 [w00043 README](../../README.md) 的决定表；本计划另有待定项，见文末“要开发者定的”。
- 工作方式：在 worktree `.worktree/w00043-t13`（分支 `w00043-t13/approval-simplification`）实现；主会话写业务代码与纯逻辑单测；e2e 迁移与新增可交 Sonnet 子代理（见“测试分工”）。

## 技术选型

无通用问题。命令拆分、只读判断、路径展开都沿用 nb-harness `kit/approval/rules.ts` 与 `kit/commands`（`bash-dialect.ts`，钩子里是 `Views.commands`）已有的实现，真实位置用宿主 `SessionFiles.readPath` 已有的解析，不引新库。

## 关键设计

### `packages/nb-harness/src/kernel`（内核：`cause` 透传）

- `kernel/api/tool.ts` 的 `ApprovalVerdict`：`{verdict: "allow"; by; cause?: JsonValue}`、`{verdict: "ask"; reason?; remember?; cause?: JsonValue}`；`deny` 不变。
- `kernel/run/tools.ts`（约 435、653、711 行三处）：写 `interactionRequested.request` 时带上 `cause`；写 `toolStarted.approval` 与 `nestedToolStarted.approval` 时，钩子放行的带 `cause`，用户应答放行的只有 `by: "user"`。嵌套调用的询问走同一段（runtime 输出 94）。
- 钩子交回之后、`judge` 交出结论之前，对存在的 `cause` 与 `remember` 跑 `jsonProblem`（`api/json-value.ts`）：不合法按钩子失败处理，走与钩子抛错同一个出口（诊断 `intercept-threw`、`denied`、码 `intercept-failed`，runtime 输出 17）。`null` 与省略照旧区分。`remember` 原来也没查，一起补上。
- 出站过滤（`kernel/helpers/content.ts` 的 `CONTENT_FIELDS`）：`toolStarted`、`nestedToolStarted` 有 `approval.cause` 时交给 `map.data`（runtime 输出 97），`approval.by` 不动；存储时不过滤。
- 日志事件类型（`kernel/contracts` 里 `toolStarted`、`nestedToolStarted`、审批请求的形状）加可选 `cause?: JsonValue`；读旧日志不补。
- 不变量：内核不解释 `cause`，同 `remember`；`by` 取值不变。不给它另起字数上限，上限由宿主保证（permissions 输出 27 的 `label` 至多 200 字符）。名字与输出 103 的 `cause`（话为什么留着）、待处理事项的 `source` 不同对象，注释写明。

### `packages/nb-harness/src/kit/shapes.ts`（来源的类型与 schema）

- `ApprovalCause` 类型与 TypeBox schema `ApprovalCauseSchema` 放这里（permissions 输出 27）：这个入口只依赖 TypeBox，浏览器能加载；`kit/approval` 入口的类型闭包里有 `Bun.Glob`，web 范围 `import type` 它会让 `vue-tsc` 失败（审查时用 web 的 tsconfig 复现过）。`kit/approval` 再转出一次类型。

### `packages/nb-harness/src/kit/files`（布局与去掉 `classify`）

- `index.ts`：`SessionFiles` 去掉 `classify`；`SessionLayout` 去掉 `scratch`、`localWrites`，加 `own: {roots, except}`、`autoWrites`、`confirmWrites`。`except` 写成不带结尾 `/` 的地址（带 `/` 的过不了宿主的地址解析，host-kit 输出 10）。
- 加纯函数 `sameSegmentName(a, b)`：`a.toLowerCase() === b.toLowerCase() || a.toUpperCase() === b.toUpperCase()`（`attachmentſ` 小写不变、大写是 `ATTACHMENTS`）。宿主的 `isHostWritten` 与套件的例外比较都用它，名字比较只有这一份。
- `local.ts`（本机参考实现）：写授权保留为构造选项，值去掉 `"ask"`，只剩 `allowed`、`denied`；`readPath` 已按真实路径并限在根内，不改。
- `kit/testing/files-contract.ts`：删掉断言 `classify` 的用例（三个），改成只核对 `write` 的结果；夹具不再要求 `classify`。

### `packages/nb-harness/src/kit/commands`（重定向目标）

- `bash-dialect.ts` 的 `redirectOf`：目标带 `Glob`、`ExtendedGlob` 部分，或没加引号、以 `~` 开头（unbash 对 `~/f` 不给 parts，要看原文与有没有引号部分）时 `literal: false`。命令名里的通配符照旧不算展开（那条注释只管命令名）。用例在 `bash-dialect.test.ts`：`> ~/f`、`> ~root/f`、`> "~/f"`（加了引号，字面）、`> a*`、`> 'a*'`（字面）、`> [a]b`。

### `packages/nb-harness/src/kit/approval`（钩子：自有目录、`cd`、来源）

- `judge.ts` 的 `decide`：第 5 步“只写草稿”改成“只写自有目录”，不再只在 `gated` 时算；`localWrite` 参数改名 `autoWrite`（第 6 步 `auto` 免问）。`decide` 交回的结论带 `cause`（形状同 permissions 输出 27）。`yolo` 放过第 4 步询问时 `overrode` 是被放过的来源。闸门询问的 `cause` 是 `{kind: "gate", mode}`：`ApprovalHookOptions.gated` 从交回布尔改为交回闸门名或 null（NeuroBook 交 Agent 模式 id），`decide` 只把它原样放进来源。
- `rules.ts`：`mergeLayers` 交回 `{hit, layer}`。不记规则下标：作品层会先滤掉不生效的放行、会话层的记忆前面会插入整个工具的项，下标在两层里都对不上用户看到的那一条，而且没有读者（两张文案表都不用它）。会话层按规则记的命中带 `label`（命中规则的命令模式，按命令先后第一条得出这个结果的），截到 200 字符；整个工具的记住没有 `label`。
- `hook.ts` 的 `createApprovalHook`：
  - 自有目录先在每次调用开头展开一次：`own.roots`、`own.except` 都经 `files.expand`；有一项展开不了时这次调用没有自有目录，`report("permission-layout-invalid", …)`（permissions 输出 26）。比较用内部函数 `inOwn(own: {roots, except}（已展开）, address)`：按路径段比较，落在某个根下（等于或在其下），且不等于、不在任何例外下（例外只比根之后的段，用 `sameSegmentName`）；路径里有段名以点或空格结尾，或形如 `XXXX~N`（Windows 短名）的不算。它不从 `kit/approval` 入口导出，不承诺浏览器可用。
  - 只写自有目录的判断（permissions 输出 26）：判定对象里有写路径、全部 `inOwn`、没有路径与命令以外的判定对象（`others` 为空）、命令都只读（不看写重定向）；看整次调用；没有写路径的写入或执行工具、非命令的 `exec` 工具、看不懂的命令、有“算不出来”的写路径都不算。字面判断通过之后再核真实位置：每个写路径 `files.readPath(地址)`，`not-found` 时取父目录的 `readPath` 再接上名字；对它所在的根也取 `readPath`；真实路径不在根的真实路径下就不算，在的话把相对部分（换成 `/` 分隔）接回根的地址，再跑一遍 `inOwn`（链接落进 `attachments` 这类例外同样不算）。`readPath` 失败（父目录也不存在、根外、读授权拒绝）一律不算。只在字面判断通过时才碰磁盘。
  - `redirectTarget`：开头的 `./` 去掉再拼（`.` 段过不了地址解析，原来会算不出来）。
  - `cd` 规则：`redirectTarget` 之前看这次调用拆出的命令（`Views.commands`，看不懂时为 null、本来就不算自有目录）里有没有 `cd`、`pushd`、`popd`（含 `$(...)` 与子 shell 里的）；有就把相对路径的写重定向记为“算不出来”，带方案与磁盘路径照常。
  - `confirmWrites` 取代 `files.classify` 的 `ask`：写路径落在 `layout.confirmWrites` 下时第 4 步强制询问（来源 `confirm-writes`），判法与位置不变。
  - 取判定对象的条件（permissions 输出 9）：`effect !== "read" || needsSubjects(规则)`。原先的条件在放行写入下不激活提供方，冷启动的第三方工具写 `user://` 第一次不问、`yolo` 下也记不到 `overrode`（审查时在真实宿主上复现：同一调用冷 0 次询问、热 1 次）。放行写入与 `yolo` 下的调用本来就会在执行时激活，提前不多花什么。
  - 第 6 步 `auto` 的免问写（输出 19）：写入工具（不是命令）、交出了写路径、`others` 为空、没有算不出来的路径，每个写路径各自 `inOwn` 或落在 `autoWrites` 的某个根下（两组的并集，一次 `edit` 可以一个在 `session://`、一个在 `project://`）。这里只做字面判断：写入工具的写经文件服务，执行时按真实路径再授权。
  - `remember`：来源是 `gate`、`confirm-writes`、`rules-invalid` 的询问写 `remember: false`；其余沿用 `rememberFor`。
  - `forcedBy`、`EscalationSource` 换成交 `cause`；`Escalate` 回调收到的 `Escalation` 带 `cause`，缺省转问把它放进 `ask` 结论。
- `review.ts` 的 `modelReviewer`：放行交 `{by: "mode:auto", cause: {kind: "reviewer", outcome: "allowed"}}`；转人工交 `{verdict: "ask", reason: 模型的理由, cause: {kind: "reviewer", outcome: "escalated"}}`；没有判定交 `reason` 为空、`cause.outcome: "failed"`。去掉 `reasons.failed`、`escalatedPrefix` 这类固定串选项。
- 不变量：判定顺序与 `decide` 是纯函数（permissions 不变量，`rules.test.ts`“判定顺序”）；真实位置的核对在钩子里、`decide` 之前，`decide` 只收结果；来源只由钩子写，界面不从 `reason` 反推。

### `packages/neuro-book/src/plugins/agent/backend`（宿主：布局、单份名单、去掉分类）

- `resources.ts`：
  - 删掉 `classify` 与 `ResourceClass` 的实现；`sessionLayout` 给 `own: {roots: ["session://", "tmp://"], except: HOST_WRITTEN.map((name) => \`session://${name}\`)}`、`autoWrites: project ? ["project://"] : []`、`confirmWrites: ["user://"]`。
  - `HOST_WRITTEN` 只留一份（挪到 `backend/schemes.ts` 或一个两边都导入的小模块），配一个 `isHostWritten(segment)`，用 `sameSegmentName` 比较；`schemes.ts` 的 `sessionRule` 用它，布局的 `except` 由同一份名单生成。浏览器调用方照常能写（w00058 定的，`sessionRule` 里 Agent 与浏览器两条分支保持）。
- `shared/resources.ts`：删 `ResourceClass` 与 `SessionResources.classify`；插件 SDK 的类型产物随之变（开发者 11-30 选 A）。
- `backend/permissions/index.ts`：不再传 `MODE_ASK_REASON`、`AUTO_FAILED_REASON`、`AUTO_ESCALATED_PREFIX`；`gated` 交回当前 Agent 模式 id（普通模式交 null）；闸门的文字（给模型的 `mode-blocked`）不变。`shared/permissions.ts` 里这三个常量留到 S5 才删（`web/session-host.ts` 还在用它们）。
- 后端测试里断言固定串的三处改成断言 `request.cause`：`modes.test.ts:120`（`{kind: "gate", mode: "plan"}`）、`auto-review.test.ts:96`（`reviewer`、`failed`）、`permissions.llm.test.ts:82`（`reviewer`、`escalated`）。
- `CHANGELOG.md` 的 `[Unreleased]`：`### 改动` 写行为变化（普通模式下写会话自己的目录不再问；向导写明为什么问；工具详情写放行来源；记住按钮按来源显示）；`### 不兼容的改动` 写 `services.resources.classify` 与 `ResourceClass` 去掉。

### `packages/nb-agent-ui`（视图：第一行、按钮、放行来源）

- `src/types.ts`：`PendingApprovalView` 加 `always?: false`（只少“以后都允许”）；`reason` 的注释改成“宿主写好的为什么问”，类型仍是 `string`（宿主经文字端口翻好）。`ToolCallView` 加 `approvedBy?: Text`（同这个类型里 `note` 的写法）。
- `vue/wizard/AgentApprovalWizard.vue`：`item.reason` 已经是内容区第一行（79 行，在标题行之下、命令与预览之前），也没有截断：位置不动，只核对长文字换行（Spec 已改成这个位置）。`allow-always` 按钮条件改成 `item.remember !== false && item.always !== false`。停靠区（`AgentDock.vue`）用同一个组件，跟着变。
- `src/wizard.ts` 的 `choose`：选“以后都允许”时，跳过记住范围相同、`always === false` 的事项（留着未选）；“本会话都批准”照旧跟着选。`wizard.test.ts` 加这一例。
- 焦点：批量向导翻页后，焦点不在向导里（原来所在的按钮这一项没有）时用已有的 `focusRoot` 放回容器；`AgentWizard.dom.test.ts` 断言。“拒绝”在 DOM 里一直是最后一个，不动。
- 工具详情（`vue/tools/AgentToolDetail.vue`）：`approvedBy` 画在 `.agent-tool-detail` 末尾、各分支之外（出错、待结果、详情组件、通用参数与结果都一样），小字、次要色、`overflow-wrap: anywhere`，出现时淡入（减弱动效下直接出现）；详情根加 `data-tool-call-id`（调用 id），这一行带 `data-tool-approved-by`。子调用的详情同样。
- `src/kernel-transcript.ts`：选项 `approvalTextOf?: (approval: {by: string; cause?: JsonValue}) => Text | undefined`，在读 `toolStarted`、`nestedToolStarted` 时填 `approvedBy`。
- 视图不认识 `ApprovalCause` 的种类：文案由宿主写（开发者 11-30 选 A）。
- 输入框的 `approvalModeWhileGated` 改成 conversation 输出 11 的句子（两份 locales 与 `locales.test.ts:295` 的对照串）。这句在视图包里，所以归 S4、由 S4 的命令验证。
- 组件文档（`AgentApprovalWizard.md`、`AgentDock.md`、`AgentToolDetail.md` 的状态与过渡）随改。Lab：审批向导的场景加在 `packages/neuro-book/src/plugins/lab/web/fixtures/nb-agent-ui/wizard.scenes.ts`（规则询问只有本会话、闸门两个都没有、审批模式两个都有）；`view.scenes.ts` 加一条带 `approvedBy` 的工具调用，另一条英文、长 `label`，在 390 宽看换行；两处写死的 `ask` 说明（`wizard.scenes.ts:50`、`view.scenes.ts:46`）改成 conversation 输出 8 的新句。`drafts/w00056-t06` 是别的 Work 的草稿，不改。

### `packages/neuro-book/src/plugins/agent/web`（宿主界面：来源到文案）

- `session-host.ts`（约 2012 行的 `approvalReason` 与 `pendingView`）：删掉按固定串认来源的分支，`shared/permissions.ts` 的三个常量随之删掉；按 `request.cause` 写 `reason`（文案表即 conversation 输出 63），`cause.kind === "rule"` 时给 `always: false`；没有或读不懂 `cause` 时照旧显示 `request.reason`。闸门一行的模式名取 `cause.mode` 经 `modeLabel` 翻，不读会话此刻的模式（后代会话的事项也对）。
- 给 harness 适配器的 `approvalTextOf`：按 conversation 输出 64 的表写；没有或读不懂 `cause`、又不是 `by: "user"` 的交 `undefined`。
- 来源到文案的映射写成一个纯函数（`web/approval-cause.ts`）：入参是 `unknown`，先用 `ApprovalCauseSchema`（`import {ApprovalCauseSchema} from "@notnotype/nb-harness/kit/shapes"`，`Value.Check`）校验，不合的、表里没有的组合都按没有 `cause` 处理；规则说明接在“：”之后。单测逐行对 conversation 输出 63、64 的两张表，另有一组表外输入（`{kind: "future"}`、缺 `layer` 的 `rule`、`mode: 1` 的 `approval-mode`、按 27 的表不会问的 `own` 询问）。
- 文案进 `nbook.agent` 的 locales（中英各一份）；审批模式 `ask` 的说明改成 conversation 输出 8 的句子。开工前把两张表、输出 8 与输出 11 的中英文交 omp `@designer` 看一遍（全局规则：改界面文案前先请它从用户体验看），取舍后再写。
- 权限规则页（`components/PermissionRulesPage.vue`、`permission-page.ts`）：页头加固定说明一段（permissions 输出 22 的 planned 句），四档审批模式的说明与菜单共用 locales 键。

## Spec 与文档改动

- 已完成：上面 Context 列的九份 Spec（提交 `f1ab80ae7`，设计审查后的修订见处理表）。
- 实施时：`kit/approval`、`kit/files`、`kit/commands` 的模块头注释改成自有目录与来源；`PermissionRulesPage.md`、`AgentApprovalWizard.md`、`AgentDock.md`、`AgentToolDetail.md` 随改；应用 `CHANGELOG.md` 两条。
- nb-harness 是独立发布的源码包，`kit/files`、`kit/approval` 的公开名字有删有改（`SessionFiles.classify`、`SessionLayout.scratch`/`localWrites`、`EscalationSource` 与 `Escalation.source`、`ModelReviewerOptions.reasons`、`decide` 的 `localWrite`、`ApprovalHookOptions.gated` 的返回值）。它还没有 CHANGELOG（发布手册：下一次提版时建）：S2 提交时在 w00043 README 的“决定”之后登记一行，交给下次提 nb-harness 版本的人按不兼容处理（0.x 提次版本号），并在建好的 CHANGELOG 的 `### 不兼容的改动` 列出这些名字。nb-agent-ui 只加可选字段，按 `### 新增` 记。
- 晋升时：去掉 planned 标记、删掉“（planned：删除）”的句子改成“（已删除）”留号；`docs/specs/README.md` 注册表里 `agent/resources.md` 的“改写与分类”、`harness/host-kit.md` 的“地址改写与写入分类”两处措辞改掉；把 `ui/agent-conversation-view.md` 里补上的“以后都允许”按钮核对已有测试（`AgentWizard.dom.test.ts`、`wizard.test.ts`）。移除公开成员的证明看打包出来的 `agent.d.ts` 里的服务形状，不只看导出名单。

## 切片

| 片 | 内容 | 关键设计 | 提交边界 |
|---|---|---|---|
| S1 | 内核 `cause` 透传、`cause` 与 `remember` 的值校验、出站过滤 | kernel | 单独提交 |
| S2 | 套件：`ApprovalCause` 与 schema、布局、去 `classify`、方言的 `~` 与通配符、钩子自有目录（字面与真实位置）、`cd`、来源、取对象的条件、审批模型 | kit/shapes、kit/files、kit/commands、kit/approval | S2、S3 同一个提交范围（S2 单独提交后 neuro-book 类型检查不过，两片连着提交，中间不合入） |
| S3 | 宿主后端：布局、单份名单、去分类、停止传固定串（常量留着）、迁移后端测试（含 `permissions.llm.test.ts`）、CHANGELOG | backend | 同上 |
| S4 | nb-agent-ui：`always`、`choose`、翻页焦点、`approvedBy` 与详情、适配器选项、`approvalModeWhileGated`、Lab 场景、dom 测试 | nb-agent-ui | 单独提交 |
| S5 | 宿主界面：来源到文案、删固定串常量与旧分支、设置页说明、文案；迁移与新增 e2e | web、e2e | 单独提交（e2e 可由子代理分两段提交） |

S3 之后、S5 之前，后端不再传固定串，界面上闸门与审批模型的询问第一行是空的或只有模型的理由：这一段分支不合入 master，也不拿来做界面验收。

各片自跑验证：

- S1：`bun run --cwd packages/nb-harness test -- src/kernel/run/interaction.test.ts src/kernel/run/invoke.test.ts src/kernel/run/tools.test.ts src/kernel/helpers/content.test.ts`；`bun run --cwd packages/nb-harness typecheck`。新增用例：钩子 `ask` 带 `cause` 时请求里有它、`allow` 带 `cause` 时 `toolStarted.approval` 有它、用户应答放行时只有 `by: "user"`、嵌套调用两种事件同样（在 `invoke.test.ts` 已有的嵌套用例旁）；钩子交回带 `NaN` 或 `$blob` 键的 `cause`（与 `remember`）时调用得 `intercept-failed`、写 `intercept-threw`；合法的 `cause` 经文件日志关闭、重开、`fork` 后相等；出站过滤把 `approval.cause` 里的字符串交给 `data`、`by` 原样。并行的 t17 若先合入，`fork` 的用例在新的建日志端口上重验。
- S2：`bun run --cwd packages/nb-harness test -- src/kit`；`bun run --cwd packages/nb-harness typecheck`。用例写在 `kit/approval/hook.test.ts`：自有目录表（输出 26 的表全部行，加 `echo x > jobs` 等于例外、`attachmentſ`、`attachments./b`、`ATTACH~1/b`、`> ./f` 自有、布局展开失败时没有自有目录并报诊断、交了 `prompt` 对象的写入工具不算）；真实位置（用 `local.ts` 的参考实现建临时根：指向根外的链接、指向 `attachments` 的链接、父目录不存在都不算，普通文件与新文件算）；`cd` 三条；`confirmWrites`；`remember: false` 三种；取对象的条件（`allow-writes`、`yolo` 下也激活）；`auto` 的并集（混写放行、换成宿主子目录交审批者）。`rules.test.ts`（命中带层、作品层先滤放行之后来源仍是作品层的询问、“判定顺序”第 5 步改法、`overrode`）、`review.test.ts`（三种 `outcome`）、`bash-dialect.test.ts`（重定向的 `~` 与通配符）、`kit/files/local.test.ts` 与合同测试。构造 `SessionFiles` 的其余测试（`restore`、`edit`、`preview`、`read`、`search`、`shell`、`kernel-resources`）只换布局形状。
- S3：`bun run --cwd packages/neuro-book test:bun -- src/plugins/agent/permissions.test.ts src/plugins/agent/modes.test.ts src/plugins/agent/resources.test.ts src/plugins/agent/builtin-tools.test.ts src/plugins/agent/builtin-tools-project.test.ts src/plugins/agent/subagents.test.ts src/plugins/agent/auto-review.test.ts src/plugins/agent/eval.test.ts src/plugins/agent/session-host.test.ts`；`bun run --cwd packages/neuro-book typecheck`。`builtin-tools.test.ts` 的五个“审批预览”用例改成写作品（有主项目的世界）；靠 `ask` 下写 `session://` 停下的用例逐个改目标（写作品、`user://` 或不只读的命令）。`session-host.test.ts` 在 S3 不改（它断言的是宿主界面的文案，S5 再改），这时仍要过：S3 只停止传固定串，`approvalReason` 认不到固定串就原样显示，那几条用例要么不受影响、要么在 S3 一起改成读 `cause` 之前的期望，实施时跑一遍确认。
- S4：`bun run --cwd packages/nb-agent-ui test`；`bun run --cwd packages/nb-agent-ui typecheck`；dom 测试在 `AgentWizard.dom.test.ts`、`AgentDock.dom.test.ts`（view 验收 45 含批量与焦点）、新的 `AgentToolDetail.dom.test.ts`（有 `approvedBy` 的成功、出错、待结果、子调用、没有 `approvedBy` 五种）、`wizard.test.ts`（`choose`）、`kernel-transcript.test.ts`（验收 46）、`locales.test.ts`。
- S5：`bun run --cwd packages/neuro-book test:vitest -- src/plugins/agent/web`（含 `permission-page.dom.test.ts` 与新的 `approval-cause.test.ts`）；`bun run --cwd packages/neuro-book test:bun -- src/plugins/agent/session-host.test.ts`；`bun run --cwd packages/neuro-book typecheck`（web 范围导入 `kit/shapes`，这一步核对浏览器侧的类型）；e2e 见“验证”。

收口：`bun run test:affected --since master`；`bun run docs:check`；`bun run governance:check`。

## 第四段：`shell` 不判只读（2026-12-01 开发者定）

第 3 轮实现审查后开发者选“`shell` 一律不算只读”（README 当天的记录）。Spec 已改：[`agent/permissions.md`](../../../../../docs/specs/agent/permissions.md) 输出 7、12、16、17、22、26 与验收 10、12、16，`agent/modes.md` 输出 1 与验收 1，`agent/builtin-tools.md`，`agent/resources.md` 输出 4，`harness/runtime.md` 输出 97。

### nb-harness `kit/commands`、`kit/approval`

- 删掉只读判定：方言的 `readOnly`、命令与选项白名单、`sed` 脚本解析、长短选项表、环境变量与改变量写法的判定、`bash-expansion.ts`、`approval/disk.ts` 与 `DirectoryReader`。做法建议先 `git revert` `e89d0e2ee`、`64ed8deef`（保留 `a4aa46e38` 的短名规则），再删白名单；`argv` 回到原文（花括号与通配符不展开）。
- 保留：拆成单条命令、写重定向与路径对象、`cd`/`pushd`/`popd` 的判断、看不懂的命令。新增：参数里有 `${…@P}`、`${!…}` 的命令算看不懂（输出 12）。
- 规则合并（输出 12）：去掉“只读的条没命中不算数”，每条都要命中。
- `shell` 的 `effect` 总是 `exec`（输出 17）；只写自有目录（输出 26）排除 `shell` 调用，`cd` 规则与重定向的“算不出来”随之只剩通用的那句。
- `ambiguousSegmentName` 加一种：段里含 `:`（NTFS 流名，第 3 轮建议 11）。
- 公开名字的删改补进 w00043 README 那条不兼容登记（主会话写）。

### NeuroBook `plugins/agent`

- 删掉设置 `nbook.agent/readOnlyCommands`：schema、后端读取、权限规则页的那一项与同名 `.md`；存着的值忽略（按设置的现有做法处理未知键，核对不报错）。
- `shell` 工具声明的等级改成执行；内置 Profile、计划模式与子代理的提示词里说“可以用只读 shell 命令”的话改掉，改成用 `read`、`grep`、`glob`。
- CHANGELOG `[Unreleased]`：`readOnlyCommands` 删除；`shell` 总按执行审批，计划模式与只读子代理不能用 `shell`。

### 测试

- 删掉白名单与展开的用例；规则合并补 `cd a && touch b` 只放行 `touch` 时询问。
- 隔离 HOME 的真实 shell：`ask` 下 `ls`、`echo x > ./f`、第 2、3 轮的复现命令（`sort --compress=sh`、`find -[d]elete`、`printf {-v,…}`、`echo ${_@P}`、`uniq - <路径>`、`jq -i`、`file -0C -m`）都询问，HOME 不变；`plan` 下 `mode-blocked`；保留 `yolo` 对照证明夹具不空过。
- 变异：`shell` 的 `effect` 改回按命令判；只写自有目录不排除 `shell`；不认 `${x@P}`；规则合并恢复“只读的条不算数”；段名不认 `:`。各至少一条用例失败。

### 验证与审查

`bun run --cwd packages/nb-harness test`、两包 typecheck、neuro-book 受影响文件、`bun run test:affected --since master`。审查派一个 Opus（删除为主，风险比前三轮小）。

## 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| agent.permissions 输出 1、26，验收 10 | `kit/approval/hook.test.ts`、`rules.test.ts`“判定顺序”；`neuro-book` 的 `permissions.test.ts`（真实内核、真实工具） |
| agent.permissions 输出 26，验收 16 | `hook.test.ts`（字面与真实位置的表）；`bash-dialect.test.ts`；`permissions.test.ts`（真实 `shell`：`~`、通配符、`jobs`、链接，隔离的 `HOME` 下没有写出文件；`plan` 下 `mode-blocked`） |
| agent.permissions 输出 26、19，验收 11 | `modes.test.ts`（`plan` 两种大小写 `mode-blocked`）；`permissions.test.ts`（`ask` 两种大小写都询问）；`auto-review.test.ts`（本机端点让审批模型放行 `write session://artifacts/x`，结果 `permission-denied`） |
| agent.permissions 输出 19，验收 18 | `hook.test.ts`（并集）；`auto-review.test.ts`（真实多文件 `edit`：混写不发模型请求、来源 `auto-writes`；只写会话是 `own`；换成宿主子目录发一次请求） |
| agent.permissions 输出 7，host-kit 输出 10 的 `confirmWrites` | `hook.test.ts`；`permissions.test.ts` 写 `user://` |
| agent.permissions 输出 8，验收 12 | `hook.test.ts` 的 `cd` 用例；`modes.test.ts`（`plan` 下 `cd sub && ls > out.txt`） |
| agent.permissions 输出 9，验收 17，agent.contributions 输出 5 | `permissions.test.ts`（真实插件宿主装一个延迟激活的测试插件：询问前入口激活、`subjects` 取到；`allow-writes` 下第一次写 `user://` 就询问；`yolo` 下 `overrode`；拒绝后工厂 0 次） |
| agent.permissions 输出 18、28，验收 13 | `hook.test.ts`（`remember: false`）；`permissions.test.ts`（真实宿主做出闸门询问、写 `user://`、规则文件坏了三种原本可记的调用：请求带 `remember: false`，`resolve(allow-session)` 得 `invalid-answer`、没有 `approvalRemembered`，之后仍能 `allow` 或 `deny`；普通规则询问仍可本会话记）；view 验收 45 的 dom 测试；e2e `agent-conversation.e2e.ts` 新用例 |
| agent.permissions 输出 19、21 | `auto-review.test.ts`、`review.test.ts` |
| agent.permissions 输出 27，验收 14 | `rules.test.ts`、`hook.test.ts` 逐行；`permissions.test.ts` 读日志里的 `toolStarted.approval`，作品规则文件 `[allow, ask]`；`eval.test.ts` 嵌套 |
| agent.permissions 输出 22 | `permission-page.dom.test.ts` |
| agent.modes 输出 1，验收 1 | `modes.test.ts` |
| agent.conversation 输出 11 | nb-agent-ui 输入框的 dom 测试与 `locales.test.ts`（`approvalModeWhileGated`） |
| agent.resources 输出 4，验收 11 | `resources.test.ts`（Agent 被拒、浏览器可写） |
| agent.resources 输出 2、10 删除，host-kit 输出 3 删除，host-kit 输出 2 的方法名单去掉 `classify` | 类型检查（`classify` 不再存在）；合同测试（其余方法先改写的断言保留） |
| harness.runtime 输出 17、39、94、96、97 | `kernel/run/interaction.test.ts`、`invoke.test.ts`、`tools.test.ts`、`helpers/content.test.ts` |
| agent.conversation 输出 8、63、64 | `approval-cause.test.ts`（两张表逐行，加表外输入）；`session-host.test.ts`（`pendingView` 的 `reason`、`always`，后代会话的闸门询问写它自己的模式） |
| agent.conversation 验收 15 | e2e `agent-conversation.e2e.ts` 新用例 |
| ui.agent-conversation-view 验收 45、46 | `AgentWizard.dom.test.ts`、`AgentDock.dom.test.ts`、`wizard.test.ts`、`AgentToolDetail.dom.test.ts`、`kernel-transcript.test.ts`；Lab 场景由 `lab-agent-ui.e2e.ts` 截图比对 |

## 验证

- 起点基线（开工前在 worktree 起点各跑一遍记下）：`agent-conversation.e2e.ts`、`agent-messages-rail.e2e.ts`、`bots-chat.e2e.ts`、`files-explorer.e2e.ts`、`agent-subagents.e2e.ts`、`lab-agent-ui.e2e.ts`、`canon-write.e2e.ts`、`page-agent.e2e.ts`。
- 合入前跑一次的 e2e 清单（8 个文件，不超 8 个）：
  - 要改的：`agent-conversation.e2e.ts`（359、407、569 行写 `session://` 等批准的三处改目标；921–934 行三次写 `session://` 再点三次批准的改成不弹向导、看详情的放行来源；994、999 行写 `session://` 之后的 `approveWrites` 去掉；新增验收 15 一条）、`agent-messages-rail.e2e.ts`（203、559 行）、`bots-chat.e2e.ts`（92、109 行）、`files-explorer.e2e.ts`（`startSessionWith` 里 1229 行的 `approveWrites` 去掉，1315、1326、1458 行写 `session://` 之后的同样去掉）、`lab-agent-ui.e2e.ts`（新场景的截图）。共用的 `approveWrites` 保留给真要批准的用例（写作品、`user://`）；写会话文件不需要辅助函数，直接等回复。
  - 只核对不改的：`agent-subagents.e2e.ts`（写 `user://`，停靠区只点“批准”；来源变成 `confirm-writes` 后没有记住类按钮，用例不点它们，应照过）、`canon-write.e2e.ts`、`page-agent.e2e.ts`（写作品与页面工具仍要问，第一行新出现，不该影响定位）。
- 实施中改动后只重跑改到的文件与失败项。
- 真实模型：`permissions.llm.test.ts`（`test:llm`）跑一次，看 `plan` 走完、普通模式写 `session://` 不问、转人工的请求带 `cause`。
- 开发服务上点一遍（交付界面前）：普通模式 `ask` 下让 Agent 写 `session://`、写作品、写 `user://`，看向导第一行、按钮与详情里的放行来源；设置的权限规则页看固定说明。
- 留下的未验证边界：大小写不敏感的卷（Windows、macOS 默认）上 `session://Attachments/` 的实际落盘、Windows 的结尾点与短名、`ſ` 的折叠，只在 Linux 上测名字比较；第三方工具提供方在询问前激活，只用测试插件验证；判定之后、执行之前链接被换掉不在保证内（Spec 写成已知限制）。

## 测试分工

- 主会话：S1–S4 全部，S5 的宿主代码与 `approval-cause.test.ts`、`session-host.test.ts`、`permission-page.dom.test.ts`。
- Sonnet 子代理（S4 合入 worktree 分支后派，一段）：迁移上面列的五个 e2e 文件、写验收 15 的新用例、跑清单里的 8 个文件、把失败按产品缺陷、用例写错、环境归类；只改 `packages/neuro-book/e2e/` 与 Lab 场景。
- 约定的 `data-*` 与可观察状态：
  - 向导与停靠区的第一行：`.acv-approval__reason`（已有），加 `data-approval-reason`；
  - 记住类按钮：已有的 `data-approval-decision="allow-session"`、`"allow-always"`，不显示时不在 DOM 里；
  - 工具详情：根上 `data-tool-call-id`（调用的唯一身份：`invocation`，没有时才是模型给的 id），放行来源一行 `data-tool-approved-by`，文字即 conversation 输出 64 的文案；e2e 按调用 id 找详情，不数第几行；
  - 权限规则页的固定说明：`data-permission-explainer`。

## 不做与风险

- 不做：`bot://` 进自有目录（随 bot 的提案）；“此刻生效的全部规则”整页视图；把模式闸门写成规则（提案第 4 小节）；审批与执行之间提供方换代的重判（见“要开发者定的”第 3 项）。
- 风险与审查：S1、S2 改日志格式（审批请求与 `toolStarted.approval` 多 `cause`）与审批时序（取判定对象的条件、真实位置的核对、`cd` 规则），属高风险后端：按全局规则做快速审查，Opus `reviewer` 先审 S1–S3 的提交范围，同时开 omp `@review` 后台审同一范围；S4、S5 派 Sonnet 前端审查。
- 风险：取判定对象改成非读调用总取，第三方工具提供方在询问前激活。由 `permissions.test.ts` 用真实插件宿主装一个测试插件兜底，核对激活发生在 `interactionRequested` 之前、拒绝后仍是激活状态、工厂没有调用。
- 风险：真实位置的核对让带写路径的调用多一到三次 `readPath`（只在字面判断通过时）；`readPath` 对会话目录与临时目录的授权是读，不建文件。
- 风险：去掉固定串后，没有 `cause` 的询问显示原样的 `reason`。旧版本写下的固定串（`nbook.agent/mode-gate` 这类）只会出现在升级前就挂着的事项里，而进程重启时内核把等待中的事项结算成 `interrupted-before-approval`（`kernel/run/recover.ts`），升级之后不会再显示；所以不为旧码另留兜底文案。
- 风险：`by` 的分布变化（普通模式下一部分放行改记 `mode:scratch`），按 `by` 断言的现有测试要改；实施时 `grep -rn "mode:allow-writes\|mode:auto\|mode:yolo"` 列全再改，不截断。

## 要开发者定的

第 3 项 2026-11-30 定为 A（见 Task README 的“下一步”）。

2026-11-30 开发者第 1、2 项都选 A（见 Task README 的“来源与决定”）。第 3 项来自设计审查，待定。

1. **去掉 `classify` 与 `ResourceClass` 算不算插件 API 的不兼容改动，怎么发**
   - 背景：提案说“内置插件里没有别的使用方”，但两者在插件 SDK 的公开面上（`dist/plugin-sdk/agent.d.ts` 里有 `ResourceClass` 与 `SessionResources.classify`，第三方工具经 `AgentToolImplementation.create(context, services)` 拿得到）。发布手册第 2 步：插件接口有不兼容改动时，发版时把 `PLUGIN_API_SINCE` 改成那一版，并在 `### 不兼容的改动` 写一条，已经构建的插件在新版本上就装不上。
   - 候选：A 删掉，按规则记“不兼容的改动”、下次发版提 `PLUGIN_API_SINCE`；B 删掉但不提 `PLUGIN_API_SINCE`（违反发布手册）；C 留一个标为弃用的 `classify`，按 `confirmWrites` 与写授权算出旧结果，下个大改再删。
   - 推荐 A：照规则走；产品在 canary、preview 阶段，没有已知的第三方使用方；C 等于留着第二份判断，正是提案要去掉的东西。代价：下次发版后，用 0.18.0 SDK 构建的第三方插件要重新构建才能装。
2. **审批来源在视图层的形状**
   - 背景：提案“影响”一节写“nb-agent-ui：待审批数据与工具调用的数据各加 `cause`”。`cause` 的种类（这本书的规则、自有目录等）是 NeuroBook 的说法，nb-agent-ui 是不认宿主的视图包。
   - 候选：A 视图只收宿主写好的文字：向导第一行沿用已有的 `reason`，按钮多一个 `always?: false`，工具调用多 `approvedBy?: Text`，适配器选项 `approvalTextOf` 由宿主给（Spec 已按这个写）；B 视图收原始 `cause`，自己按种类出文案与按钮。
   - 推荐 A：同已有的 `authorOf`、`held.reason` 由宿主写好文字的做法；文案（“这本书的规则”）属于宿主；视图包不跟着来源种类改版本。代价：与提案原文的一句不一致，在提案的决策记录追加一行。
3. **审批之后、执行之前工具提供方换了一代，要不要重判**
   - 背景：omp 审查在真实宿主上复现（本次在 master 上重跑同样复现）：A 代交出写 `session://` 的对象、判成只写自有目录；同一批里另一个调用等用户时提供方停了又激活成 B 代（交出写 `user://` 的对象），这个调用执行的是 B，B 的 `subjects` 没有被调过，日志仍记“会话自己的目录”。现在用户批准的调用同样如此，不是 t13 新造；t13 让只写自有目录在普通模式也免问，暴露面变大。要触发得在等待期间停掉并重新激活同一个插件（更新或重载插件）；插件本身的代码在进程里本来就能做任何事，所以这不是挡恶意插件的边界。
   - 候选：A 接受，写成已知限制（contributions 输出 5 已按此写）；B 批准与执行绑定同一代：审批时记下贡献的一代，执行时一代变了就以 `tool-unavailable` 结束（要让 `subjectsOf` 交回一代的标记并经内核带到执行，或宿主按调用 id 记下，碰内核审批与工具包装两处）；C 换代时按新一代重新判定、必要时重新询问（要在执行前插一次审批，改内核时序）。
   - 推荐 A：触发要求在等待中重载插件，频率低；B、C 都要改内核审批与执行之间的合同，代价与收益不对等。开发者要堵上时选 B。
