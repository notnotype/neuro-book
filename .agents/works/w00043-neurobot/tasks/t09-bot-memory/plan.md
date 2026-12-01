# t09 计划：bot 的人设与记忆

起草基于 master `1672b0933`，2026-12-01 按开发者的决定修订（去掉 S0，搬迁交 [t27](../t27-state-migrations/README.md)），第一稿落在 `865d35c3f`；同日按设计审查第 1 轮出第二稿（`4bfcd1c71`）。本稿是第三稿：按开发者 2026-12-01 的两条决定（挂载方案按真实落点授权另建 [t28](../t28-mounted-real-path-auth/README.md)；人设与常驻记忆改为官方槽位，见 README 决定表最后一行）与第 2 轮审查（Opus 10 条、omp 22 条，[处理表](evidences/design-review-r2-disposition.txt)）修订，以 master `3751f4db8` 为底（与第二稿的底 `99e7d8365` 相比，`packages/nb-harness/src`、`agent/`、`bots/`、`files/`、`explorer/`、nb-markdown 没有代码改动，下文行号照旧有效）。t21 的分支 `w00043-t21/bot-settings` 仍未合入，下文标“t21 分支”的行号指那里。

与第二稿相比：去掉旧 S1（`mounted.ts` 写新文件按真实路径授权，整片归 t28）；人设与记忆从“经开场的一段”改成两个官方槽位 `persona`、`memory`，岗位 Profile 的模板摆好它们；去掉 `extensions-excluded` 与“扩展装没装、模板摆没摆”的判定与验收；交槽的扩展自己处理四个事件，不再经 `opening()`；不改 nb-markdown 的导出。切片重新编号：旧 S2–S7 依次是新 S1–S6。

## 1. Context

- **要解决的问题**：bot 目录里有 `persona.md`（t06，[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 5），但人设从没进过提示词（`bots/backend/profile.ts:1-3` 的注释），bot 也没有地方可写的记忆：`bots://` 没登记、`bot://` 不存在，主对话写记忆只能写 `session://`。另外 `memory/` 只在预设带种子时才建（`bots/backend/create.ts:50`），缺省星璃没有种子，现有的 bot 目录里没有 `memory/`，与 `bots.md`“副作用与数据”写的不一致。
- **依据**：[提案](../../../../../docs/proposals/neurobot.md)第四节第 9、10、13 小节与 2026-11-30 的决策记录；本 Task README 的决定；两轮设计审查的处理（[第 1 轮](evidences/design-review-disposition.txt)、[第 2 轮](evidences/design-review-r2-disposition.txt)）。Spec 改动见第 4 节。
- **开发者 2026-12-01 的决定**：
  1. bot 目录不在本 Task 搬，照旧在 `<状态根>/user/bots/`，搬迁是 t27 的第一个迁移；在那之前 `user://bots/<bot id>/…` 与 `bots://<bot id>/…` 是同一批文件的两个地址（后果见“不做与风险”）。
  2. 星璃的预设不带记忆种子，等 w00050 定稿；开发者本机已有的 `lyra` 手工把实验记忆拷进 `memory/`（`profile://` 改 `bot://`），写进交付说明。测试用自己的 fixture。
  3. 常驻部分上限 32 KiB（同规则文件 `user://AGENTS.md` 的开场上限）。
  4. 常驻记忆与人设同等、不受审批保护，写记忆照旧不问，Spec 写明信任边界。
  5. bot 必须绑定一个 Profile，Profile 不可用 bot 跟着不可用：主对话不换 Profile 兜底，bot 记录里的 Profile 解析不到或装配不了时 bot 不可用（主对话不打开、消息视图显示原因），Profile 回来后照常（改 t06 已实现的 `main-conversation.md` 输出 4）。
  6. 挂载方案写新文件、建父目录、整批移动不按真实落点重新授权的缺口另建 t28 修，t09 等它合入、去掉这一片。
  7. 人设与常驻记忆做成官方槽位 `persona`、`memory`，内容由 `nbook.bots` 只在归属 bot 的会话里提供；摆在哪交给 Profile 作者：内置岗位 Profile 明确摆好，缺省布局经稳定通配槽带上，自写模板不摆、`drop` 或经 `pluginExtensions` 排除是作者的选择，内容丢弃并照现有规则诊断；bot 能不能用只看 Profile 能否解析与装配。槽位与扩展的整套约定并进 [t25](../t25-profile-extensions-in-settings/README.md)，t09 只用“官方槽位加缺省布局”。
- **已合入的依赖**：w00058 t01（挂载方案进浏览器）；t13（自有目录 `layout.own`，`agent/backend/resources.ts:149-163`）；t06（bot 目录、主对话 id `bot-<bot id>`，`bots/shared/contracts.ts:24`）；t22（`reloaded`、`contextCleared` 两个事件，`nb-harness/src/kernel/helpers/opening.ts:20-23` 是它们的用法）。
- **未合入的依赖**：t28（新 S2 起依赖：`bots://` 的写授权要靠“按真实落点再判”才完整）；t21 改 `bots/backend` 的切片（`9227be913`..`cf1e9daa1` 与 t21 S4 对 `bots.ts` 的修正）。
- **并行工作**：t21（“Bot”页）S1–S5 在分支上做完未合入，S6（人设与记忆一组）等本 Task 的 S2、S4。t27 未开工。t25 只写提案、排在核心之后。
- **w00050 t04 的三项怎样覆盖**：记忆初始化 = 预设的 `memorySeed`（星璃这次不带，决定 2）；写记忆不问 = `bot://` 进自有目录（S1、S2）；frontmatter 常驻 = S3。“重置/恢复初始记忆”属提案路线第 2 条，不做。
- **约束**：碰资源登记与审批的切片（S1、S2）与改持有时序、跨插件服务接口的切片（S5）按高风险后端审查（Opus 先审、omp `@review` 后台）。

### 依赖的机制（读实现核实过）

| 方案依赖的事 | 依据 |
|---|---|
| 会话上下文里一直有会话头的 `owner`（含建会话那一刻） | `nb-harness/src/kernel/session/session.ts:143-149` |
| 内核资源接口 `resolve` 交回改写后的全局地址，改写走宿主的 `expand`；失败时原样交回 | `agent/backend/agent.ts:275`、`agent/backend/resources.ts:26-35`、`nb-harness/src/kit/files/index.ts:181-185` |
| 反应的上下文有 `resources`、`signal`、`set`（`opening()` 就是这样用的）；四个事件 `sessionCreated`、`compaction`、`reloaded`、`contextCleared` | `nb-harness/src/kernel/helpers/opening.ts:11-24` |
| `opening()` 写死共用槽 `opening`，不能换槽名 | `helpers/opening.ts:25`；类型 `api/helpers.ts:33-38` |
| 反应抛错或超时：这次的输出丢弃、片不变、写 `extensionFailed`；`/reload`、`/clear` 照样成功 | extensions 输出 13；runtime 输出 134 |
| `set` 的值与现值 JSON 相同时不写 `stateSet` | `nb-harness/src/kernel/dispatch/reactions.ts:146` |
| `timeoutMs` 按扩展算，反应、拦截都用它（缺省 30 秒） | `dispatch/reactions.ts:114`、`run/tools.ts:522` |
| 槽：`value` 交空串或 null 的不算一块；没摆的槽每个扩展每个槽一条 `slot-unplaced`；`drop` 不渲染不诊断；`*` 只收没按名字摆的 | `nb-harness/src/kernel/view/request.ts:111-117`；`view/render.ts:90-104`、`:178-181` |
| 缺省布局：`<System>` 里先 Profile 的 `system` 再 `<Slot name="*" stable>`，接着一条 user 消息放 `opening` | `nb-harness/src/kernel/view/standard-layout.ts:36-46`；harness/profile 输出 1 |
| 模板节点从 `@notnotype/nb-harness/prompt` 取 | `nb-harness/package.json:38`、`src/kernel/view/prompt/index.ts:3` |
| 插件贡献的自动扩展（声明不写 `install`）装进每个会话；`pluginExtensions: "none"` 一个都不装，`{exclude}` 只排带标签的；引用的一律装上 | `nb-harness/src/kernel/extension/assemble.ts:192-218` |
| 提供扩展的入口要声明 `onAgentSession:open`，建、开会话之前触发、同一时刻只触发一次；入口激活里不能建或开会话 | agent/contributions 输出 2、3；`agent/backend/agent.ts:306-315` |
| `nbook.bots` 服务端入口现在只有 `onStartup` 与 Profile 的事件；激活里只读存储，不碰会话 | `bots/backend/plugin.ts:46`、`:72-82`；`bots/backend/unread.ts:77-85` |
| 插件加自动扩展后已有会话下次打开写 `profileChanged{code-updated}`；插件撤回、重来时开着的会话重新装配 | `session/session.ts:699-705`、`:960-990`；runtime 输出 57 |
| 挂载点的目录不在时：列出挂载点根成功、为空；`readPath`（取真实路径的那种操作）得 `not-found`（`create: false` 的挂载点不建） | `files/backend/mounted.ts:185`、`:996-999`；`:62`、`:340-346`、`:664-671` |
| 列出时：经链接指到挂载点外的子项不出现，悬空链接照列，挂载点内的链接以 `kind: "link"` 列出；列一个本身是链接的目录时跟随它 | `files/backend/mounted.ts:192-213` |
| `readPath` 按方案的读授权交回本机路径 | `files/shared/workspace-files.ts:48` |
| 方案登记只收内置插件 | `files/backend/registry.ts:21` |
| `implementation: "none"` 的点不收入口贡献；同 id 的全部重复者都被拒 | `nb-runtime/src/plugins/host.ts:901-908` |
| 顶层声明并进两端的定义；`nbook.agent` 两端都有入口，点要各自写进入口定义 | `plugin-platform/shared/definitions.ts:26-35`、`agent/backend/plugin.ts:77`、`agent/web/plugin.ts:177` |
| 跨插件的运行时导入只能指向对方的 `shared/contracts.ts` | `packages/neuro-book/src/architecture.test.ts:3`、`:154` |
| 资源视图与布局的全部调用点（七处） | `agent/backend/agent.ts:192`、`:197`；`permissions/index.ts:39`；`plugin.ts:231`；`builtin/index.ts:48`；`eval/tool.ts:285`；`resources.ts:168`、`:174` |
| 审批：拒绝规则最先，放行与询问规则先于自有目录；目标不在时看父目录的真实位置；`auto` 的免问写只看地址 | `nb-harness/src/kit/approval/judge.ts:53-63`、`:82`；`hook.ts:113-124`、`:238-265`、`:276-280` |
| 段名比较的现成规则 | `agent/backend/host-written.ts:7-22` |
| 工具拦截能改结果，`ctx.resources`、`ctx.signal` 可用；`onFailure: {tool: "ignore"}` 时 `next` 之后失败用里层结果；代码里的嵌套调用同样经拦截链 | `nb-harness/src/kernel/api/ctx.ts:79-87`、`api/extension.ts:110`、`run/tools.ts:554-557`、`:640`、`run/chain.ts:165-170` |
| 快照带 `readOnly`（`unknown-profile`、`tools-missing`、`dependency-missing`、`reassembly-failed`）与 `pendingReassembly` | `nb-harness/src/kernel/api/host.ts:223`、`:226` |
| 打开时只读只有 `unknown-profile`、`dependency-missing`；`tools-missing` 只在运行的边界标；打开时就解析不到的重新装配补不回来 | `session/session.ts:128-135`、`:910`；`run/loop.ts:256-265` |
| 订阅帧里有不进日志的诊断帧 | `api/host.ts:329` |
| `createSession` 解析不到得 `unknown-profile`，装配问题得 `profile-invalid`；`changeProfile` 在内核里不看归属 | `session.ts:543-546`、`:362-367` |
| 有归属的会话按会话头拒绝指令（`HISTORY_COMMANDS`、`refuse`、远程合同的同一组） | `nb-harness/src/kit/sessions/table.ts:54-56`、`:189-191`、`:339-348`；`agent/backend/agent.ts:343`；`agent/shared/remote.ts:162-168`、`:183` |
| 远程合同的升版规则：给已有指令加新码要升 | `agent/shared/remote.ts:384-389`；现在版本 3（`:391`） |
| Profile 目录的状态；变化时先通知内核再通知目录监听者；目录监听只在 `nbook.agent` 内部 | `agent/backend/profiles.ts:49-66`、`:72-113`；`agent/backend/agent.ts:187-190`、`:446-462`、`:601-676` |
| `hold` 交回 `opened`；`ensure` 的流程 | `bots/backend/main.ts:85-106`、`:114-143` |
| 未读跟踪用会话视图的订阅；补数只在结尾比对表项身份 | `bots/backend/unread.ts:98-117`、`:157-186` |
| 浏览器的 bot 存储把 `ensureMain` 的失败裁成只剩 `code` | `bots/web/store.ts:99-102` |
| `SessionOwnerProvider.open` 的失败只有 `code`；联系人有 `sessionId` 与列表的 `state` | `agent/shared/contracts.ts:201-231` |
| 聊天区点联系人的流程与盖层在一处；按会话 id 打开的入口不经它 | `agent/web/contact-opener.ts:1-40`、`:101-126`；`agent/web/plugin.ts:483-499`、`:1050-1066`；`agent/web/session-host.ts:1111-1124`、`:1195-1224`、`:1305-1316` |
| t21 的“Bot”页取主对话、嵌审批模式控件 | t21 分支 `bots/web/settings-page.ts:215-232`、`agent/web/approval-mode-control.ts:186-215` |
| `nbook.files.reveal` 只收 `project://`、`user://`；排好待选就回成功 | `explorer/web/commands.ts:91-94`、`:152-160` |
| 浏览器的对话侧知道当前会话的归属 | `agent/web/session-host.ts:1151`、`:1166-1173`；`globalOf` 在 `:1781-1789` |

## 2. 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| 人设与记忆怎样进提示词（决定 7） | 两个官方槽位 `persona`、`memory`（稳定），由一个扩展交；Profile 的模板摆放 | 第二稿的“开场的一段”（摆不摆由 `opening` 决定，没法分开摆，也没法让作者只要其中一项） |
| 交槽的扩展怎样写 | `nbook.bots` 自己 `defineExtension`：一个 path 片、四个 `on` 处理函数（同 `opening()` 的四个事件）、两个 `contribute` | `opening()`（槽名写死 `opening`，`helpers/opening.ts:25`；加 `slot` 选项要改内核公开 API）；两个 `opening()` 式扩展（同一份磁盘读两遍） |
| 普通会话里不写日志 | 处理函数在 `bot://` 改写不了时 `set` 成 `null`：片的初值是 `null`，内核按值比较不写（`reactions.ts:146`）；fork 出的会话第一次重取时从旧快照变 `null`，只写这一次 | 直接 `return` 不 `set`（fork 会一直带着 bot 的人设）；`set([])`（第二稿：每个普通会话第一次写一条） |
| 两个扩展还是一个 | 两个：交槽的 `nbook.bots.memory`（缺省时限）与超限提示的 `nbook.bots.memory-limit`（`timeoutMs: 3000`、`onFailure: {tool: "ignore"}`） | 一个（`timeoutMs` 同时管反应，取快照不能只给 3 秒，`reactions.ts:114`） |
| 扩展装进哪些会话 | 自动扩展，不写 `install`、不带标签；只在 `bot://` 改写得了的会话里有内容 | 按需扩展加 Profile 引用（只有引用的 Profile 有，作者要多写一处）；带标签（多一个公开的排除名；按槽 `drop` 已能逐项不要，排除约定归 t25）；由 `nbook.agent` 提供“按归属装配”的点（改 `nbook.agent` 的装配入口，归 t25 讨论，Opus 8 的备选） |
| 官方槽位的清单放哪 | [`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md) 的“输入与前置条件”加一张表（`opening`、`stickers`、`persona`、`memory`，各链到归属的 Spec）；内容仍在各自的 Spec | `harness/profile.md`（内核不认 NeuroBook 的名字）；只写在各自的 Spec（作者找不到全集） |
| frontmatter 切分 | `memory.ts` 里按字节切（找第一行 `---`、下一个完整的 `---` 行；前缀没到文件末尾时只看最后一个换行之前的部分），frontmatter 严格解码后交 `yaml.parse` | nb-markdown 的 `splitFrontmatter`（把行末的 `---` 到字符串末尾当闭栏，前缀截断时误认，omp 10；也就不改 nb-markdown 的导出）；`gray-matter`（多一个依赖，同样按字符串） |
| YAML 解析 | 仓库已有的 `yaml`（`packages/neuro-book/package.json:67`） | 无 |
| 单数地址与自有根的登记 | `nbook.agent` 新的声明式贡献点 `agent.ownerRoots`（同 `agent.evalObjects`），两端都定义，声明写在 `nbook.bots` 描述顶层；点的常量与声明类型由 `agent/shared/contracts.ts` 重新导出 | 塞进 `files.schemes`；写死 `nbook.bots`；扩展 `agent.sessionOwners`（只收浏览器入口）；贡献 id 就是名字（同名时两条都被拒，冲突诊断出不来） |
| 单数名与方案同名的检查 | 内置插件集合的测试：比较描述里全部 `agent.ownerRoots` 声明与全部 `files.schemes` 声明（登记全集，不只看激活成功的） | 运行时查（浏览器没有方案声明） |
| 读 `memory/` | `nbook.bots` 经 `workspaceFilesKey` 以服务端插件身份 `readPath`、`list`；读文件内容经 `readPath` 的本机路径只读开头与剩余额度 | `read`（整份读并算哈希）；直接读磁盘（绕过链接检查）；给内核 `Resources` 加 `list` |
| 怎样认出“bot 目录读不到” | 先 `readPath(bots://<id>)`，必须是目录；再列它 | 只看列出成功（目录不在时挂载点根列出为空且成功，`mounted.ts:185`、`:996-999`，omp 6） |
| bot 怎样知道 Profile 能不能用、何时回来（决定 5） | 先看 Profile 目录，再看建的结果，再在每次持有成功后读快照；持有中订阅帧，诊断帧时重判；`agentKey.onProfilesChanged` 目录每变一次重判 | 只在实际打开时读快照（第二稿：复用跳过，Opus 1、omp 3）；定时轮询；持有着只读会话等内核恢复 |
| 持有中看帧用谁的订阅 | `MainConversations` 自己订阅（持有时订、放掉时退） | 借未读跟踪的订阅（不可用时未读要停，两件事的寿命不同） |
| 不可用时未读怎样停 | 照旧 `untrack`（删表项让在途补数作废），另存一份冻结的 `{seqs, last}` 只给 `list()`；`#catchUp` 每页前后核对表项 | 第二稿的 `pause`（留着表项，在途补数照样写，omp 12） |
| 主对话拒绝 `changeProfile` 的码与合同版本 | 沿用 `owned-session`；`nbook.agent/sessions` 升到 4 | 不升（旧合同的调用方把新码报成 `provider-error`，违反 `remote.ts:384-389` 的规则，omp 14）；新码 |
| 不可用原因的文字 | `nbook.bots` 自己的文案（按 `problem.code` 写缺的工具或扩展） | 借 `agent/web/profile-view.ts` 的 `problemNotice`（跨插件运行时导入 `web/`，`architecture.test.ts` 拦下，Opus 10） |
| “记忆”一行定位到哪 | `bots://<bot id>`（bot 目录，展开后 `persona.md`、`memory/` 都在） | `bots://<bot id>/memory`（老 bot 与删过的没有它，`reveal` 回成功却什么都没选中，omp 15） |

## 3. 关键设计

### S1：`packages/neuro-book/src/plugins/agent/shared/owner-roots.ts`（新）与接线

同第二稿的 S2，只多一处：

- `owner-roots.ts`（前后端共用，只依赖 TypeBox 与 files 的 `parseAddress`、`pathProblem`）：`OWNER_ROOTS_POINT = "agent.ownerRoots"`、`AgentOwnerRootDeclaration {name, scheme, own?: {except?}}` 与 schema、`ownerRootsPoint`（`implementation: "none"`、`idPrefix: "plugin"`）；`validOwnerRoots(declarations, report?)`（规则照 `eval/objects.ts:43-61`：非 `nbook.` 插件、保留名、`except` 不合法 → `agent.owner-root-invalid`；同名两条都丢 → `agent.owner-root-conflict`；`report` 不给时不写诊断）；`ownerRootAddress(name, path, owner, table)`；`ownLayoutOf(owner, table)`。
- **新**：`agent/shared/contracts.ts` 重新导出 `OWNER_ROOTS_POINT`、`ownerRootsPoint`、`AgentOwnerRootDeclaration`，别的插件只从 contracts 取（Opus 10）。
- 两端挂点：`agent/backend/plugin.ts:77` 与 `agent/web/plugin.ts:177` 的 `contributionPoints` 都加 `ownerRootsPoint`。
- 服务端：激活里 `validOwnerRoots(context.declarations, report)` 算一次，传给 `createAgentRuntime`、`builtinTools`、`evalTool` 与 `previewApproval` 那一处的 `filesFor`；`resources.ts` 的 `expand`（`:26-35`）在 `project` 之后先查 `ownerRootAddress`，`"no-owner-root"` 交回 `{ok: false, code: "no-owner-root"}`；`sessionLayout` 的 `own` 拼上 `ownLayoutOf`；四个参数写成必填，七个调用点靠类型检查兜住。
- 不变量：改写只给地址，权限由方案的 `authorize` 判；`AgentOnBehalf` 不加 `owner`。
- 浏览器：`agent/web/plugin.ts` 激活里 `validOwnerRoots(context.declarations)` 算一次，经 deps 交给 session host；`globalOf`（`session-host.ts:1781-1789`）先按 `current.owner` 走 `ownerRootAddress`，命中交改写结果，`"no-owner-root"` 与归属未知时原样。

### S2：`packages/neuro-book/src/plugins/bots/`（方案、登记、建 bot、插件接线）

同第二稿的 S3，改两处：

- `bots/plugin.ts`（描述）顶层 `contributions` 加 `{capability: OWNER_ROOTS_POINT, id: "nbook.bots.bot", declaration: {name: "bot", scheme: "bots", own: {except: ["persona.md"]}}}`，常量从 `agent/shared/contracts.ts` 取。
- 新文件 `backend/scheme.ts`：`botsScheme({container, bots, has, onRecordsChanged}): MountedSchemeSpec`，形状照 `agent/backend/schemes.ts` 的 `profiles`（`:168-187`）：`capabilities: ["read", "write", "list", "realPath"]`；`root()` 条目 `{name: id, title: name}` 与说明；`mount(name)`：`has(name)` 时 `{create: false}`；`presentation: {group: "agent", order: 4}`；`watchRoot(notify)` 接 `onRecordsChanged`；`authorize` 同第二稿（`.created.json` 与别名 `protected-path`；读放行；写只认 `persona.md`、`memory`、`memory/…` 的字面；Agent 调用方只认 `session === mainSessionId(mount)`；不代表会话的调用方也只写两项）。
- **改**：`backend/bots.ts` 的 `onRecordsChanged(listener)` 在三个时刻发：`#accept` 记下读到的记录之后（含读不到而清空），建出 bot 之后，`rename` 成功之后（Opus 5、omp 17）。`changed()` 照旧给未读、主对话状态、头像用，不发 `onRecordsChanged`。
- `backend/create.ts`：没有种子时在暂存目录里 `mkdir memory`（`:50`）；`bots.test.ts:114` 的断言加 `memory`。不补已有的 bot。
- `backend/plugin.ts`：依赖加 `workspaceFilesKey`；入口贡献加 `{capability: SCHEMES_POINT, id: "bots", declaration: {}}`；激活里先 `mkdir -p` 容器（同一个 `root` 传给 `BotService`、头像路由与 `botsScheme`；`mounted.ts:664-666` 要求容器是真实目录），返回值加 `[SCHEMES_POINT]: {bots: botsScheme(…)}`。
- 起点：含 t21 改 `bots/backend` 的切片与 **t28 的合入**（`bots://` 的写授权靠“选定落点时按真实位置再判”才完整：`memory/up` 这类链接）。开工用 `git merge-base --is-ancestor` 核对两者，不只看 Task 状态。
- 不变量：写授权只看会话 id 与记录；`.created.json` 与它的别名对所有调用方不露出；不代表会话的调用方也只写两项，头像只经 t21 的头像路由。

### S3：`packages/neuro-book/src/plugins/bots/backend/memory.ts`（新）、`backend/profile.ts`、`backend/plugin.ts`

- **交槽的扩展** `nbook.bots.memory`（`MEMORY_EXTENSION`，导出在 `bots/shared/contracts.ts`）：

  ```ts
  defineExtension({
      id: MEMORY_EXTENSION,
      state: {snapshot: slice.path<{persona: string | null; memory: string} | null>(null)},
      on: {sessionCreated: take, compaction: take, reloaded: take, contextCleared: take},
      contribute: {
          persona: {value: ({state}) => state.snapshot?.persona ?? null},
          memory: {value: ({state}) => state.snapshot?.memory ?? null},
      },
  });
  // take：root = ctx.resources.resolve("bot://")；不以 "bots://" 开头时 ctx.set("snapshot", null) 后返回；
  // 否则 ctx.set("snapshot", render(await collect(files, root, ctx.signal, report, "snapshot")))。collect 抛出时不 set。
  ```

  两个槽都是稳定的、不写 `shared`（官方槽位只由 `nbook.bots` 交；别人也交时内核报 `slot-collision`）。`contribute` 的键序就是缺省布局里两块的先后：`persona` 在前。
- **超限提示的扩展** `nbook.bots.memory-limit`（`MEMORY_LIMIT_EXTENSION`）：`timeoutMs: 3000`、`onFailure: {tool: "ignore"}`，只有 `intercept.tool`：`const result = await next(call)`；`bot://` 改写不了，或 `result.details.files` 里没有 `status: "written"` 且地址是 `<root>/persona.md` 或在 `<root>/memory/` 下的，原样交回；有就用 `ctx.signal` 跑 `collect(…, "sizes")`，超了交回 `{...result, text: result.text + 提示}`；`collect` 抛错时交回原结果。
- 两个扩展的声明都是 `{}`（不写 `install`、不写 `tags`），`plugin.ts` 入口贡献加两条、返回值加 `[EXTENSIONS_POINT]` 的实现。
- **激活事件**：服务端入口的 `activationEvents` 加 `onAgentSession:open`（agent/contributions 输出 2，omp 9）。激活里本来就不碰会话（文件头注释、`unread.load` 只读存储），不成环；后台任务由预设的接收触发，在激活之后异步跑，它的 `hold`、`create` 等的是同一次触发、那时入口已激活完。开工先核实：真实宿主里让另一个入口在启动时立刻建会话，`bots` 入口这时被拉起、会话装配里有两个扩展。
- `collect(files, root, signal, report, mode)`（`mode` 是 `"snapshot"` 或 `"sizes"`）：
  1. `files.readPath(root)`：不是成功的目录（含记录在、目录不在时的 `not-found`）→ 抛出（omp 6）。
  2. `files.list(root)` 失败 → 抛出。从条目里找 `persona.md` 与 `memory`。
  3. 人设：条目不在 → 没有人设；`readPath(<root>/persona.md)`：`not-found` → 没有；别的失败 → 抛出；读开头 8 KiB 并记下是否到文件末尾，`stat` 取大小。
  4. `memory`：条目是 `directory` → 扫描；`link` 或 `file` → `memory-unreadable`（`not-a-directory`）、没有常驻文件（omp 13）；不在 → 没有。
  5. 扫描同第二稿：码元序、跳过 `.` 开头、计目录项到 1,000 停并记 `memory-scan-truncated`；`.md`（不分大小写）是候选；子目录进去；`link` 经 `readPath`：文件且 `.md` 是候选，目录不进去，失败记 `memory-unreadable`。
  6. 候选：`readPath` 取本机路径与真实路径，按真实路径去重；打开，读开头 8 KiB 与是否到末尾；`splitFrontmatterBytes`（本文件里的小函数）：第一行（去 BOM）是 `---`；没到末尾时只看最后一个 `\n` 之前；找下一行恰为 `---`（可带 `\r`）；找不到、frontmatter 不是合法 UTF-8（`TextDecoder` 的 `fatal`）、`yaml.parse` 不是映射 → `memory-frontmatter-invalid`、不常驻；`alwaysLoad === true` → 常驻，正文偏移 = 闭栏行末的字节位置，正文大小 = 文件大小 − 偏移。
  7. 为空（omp 16）：正文全部在已读的 8 KiB 之内、去掉首尾空白为空 → 不放、不占额度；人设同理（偏移 0）。`"sizes"` 到这里为止。
  8. `"snapshot"`：按人设在前、常驻文件码元序累计额度（磁盘字节）；每份从偏移起读到剩余额度为止，截在完整字符上（`truncateUtf8`，照 `agent/backend/builtin/profiles/rules.ts:20-26` 复制一份或抽到共用小模块，看实现时哪边干净），严格解码，坏字节 → `memory-unreadable`（`not-text`）跳过这一份。
- `render(collected)` 交 `{persona, memory}`：`persona` 是 `<persona source="bot://persona.md">…</persona>` 或 null；`memory` 是说明、各 `<memory source="bot://memory/…">…</memory>`、超限时的末行（标签合计 8 KiB、末行 2 KiB 加“另有 N 份”，人设只放了开头时末行也列它）。
- 已知差异：正文里的坏字节只在取快照时读到，写入提示只看大小，会把这样的文件算进合计（提示偏多，不偏少）；不另读正文。
- `backend/profile.ts`：`companionProfile()` 加 `prompt`、`version` 从 `"2"` 升到 `"3"`：

  ```ts
  prompt: () => Fragment({children: [
      System({children: [System({}), Slot({name: "persona"}), Slot({name: "*", stable: true})]}),
      User({children: [Slot({name: "memory"}), Slot({name: "opening"})]}),
      History({}), Turn({}), Slot({name: "*", volatile: true}),
  ]}),
  ```

  节点从 `@notnotype/nb-harness/prompt` 取（`index.ts:3`）。文件头注释（`:1-3`）去掉“归 t09”，改写成：人设与记忆是官方槽位，由 `nbook.bots.memory` 交、这里摆放；系统提示词仍只写岗位。岗位 Profile 不引用两个扩展（它们是自动的）。
- 不变量：普通会话里两个扩展不读盘、不写日志；快照只在四个事件里取；`persona` 永远排在额度最前。

### S4：界面与命令

- `files/shared/contracts.ts` 的 `SCHEME_TITLES`（`:600-605`）加 `bots: {"zh-CN": "Bot", "en-US": "Bots"}`。
- `explorer/web/commands.ts:94`：`reveal` 的 `address` 改用 `ADDRESS_PATTERN`（`files/shared/resource.ts:58`）；开工先核实 `controller.reveal`（`controller.ts:849-857`）的 `parentAddress` 对挂载方案的根（`bots://`、`bots://lyra`）给出与树行 id 一致的祖先。“Bot”页揭示的是 `bots://<bot id>`（bots 输出 18），不再是 `memory`。
- e2e 见“测试分工”。

### S5：bot 必须能用它的 Profile（`nb-harness/src/kit/sessions/`、`agent/`、`bots/backend/`，决定 5）

- 主对话不换 Profile：
  - `nb-harness/src/kit/sessions/table.ts:54-56`：按会话头拒绝的那组加 `changeProfile`，改名 `REFUSABLE_COMMANDS`、`RefusableCommand`（导出处 `kit/sessions/index.ts:6-7` 一起改）；`:339-341` 的注释同改。
  - `agent/shared/remote.ts:162-168`：`OWNED_REFUSED` 与 `OwnedRefused` 加 `changeProfile`；**合同升到 4**，`:384-389` 的版本注释补“版本 4：`changeProfile` 会得 `owned-session`”（omp 14）。开工先查别的 Task 有没有同时升这个合同，撞号时顺延。
- 目录通知：`AgentService` 与 `AgentRuntimeService` 加 `onProfilesChanged(listener): () => void`；服务接 `catalogListeners`（`agent.ts:187-190`），逐个调、各包 `try`，抛错写 `agent.catalog-listener-failed` 后接着调下一个；门面（`:601-676`）照 `subscribe` 的写法登记，作废时一起取消。
- `bots/shared/contracts.ts`：`MainState` 加 `{state: "unavailable", code, profile, problem?}`，`code` 是 `unknown-profile`、`profile-unavailable`、`profile-invalid`；`problem` 的 schema 只要求 `{code: string}`、允许别的键；`ensureMain` 的错误表加 `bot-unavailable`（详情同上）；版本在 t21 的 4 上加一（5）。
- `bots/backend/main.ts`（`MainConversations`）：
  - 选项加 `profiles: () => readonly ProfileEntry[]` 与 `released?: (bot) => void`。
  - `#ensure` 第一步 `#availability(bot)`（目录）：没有这个 key → `unknown-profile`；`unavailable` → `profile-unavailable`（带 `problem`）；`ok`、`error` 算能用。不可用：已持有就放掉（从 `#holds` 摘掉、`release()`、退订帧、调 `released`），`#set(unavailable)`，交 `{ok: false, code: "bot-unavailable", detail}`。
  - 建：`create` 得 `unknown-profile`、`profile-invalid` 时按同名的 `code` 记不可用。
  - **`#hold` 的顺序**（实际打开、复用、刚建一律；第二轮 Opus 1、omp 3，第三轮 Opus 1、omp 3）：`agent.hold` 成功 → 先 `agent.session(mainSessionId(bot.id)).subscribe(...)` 订阅帧 → 再读一次快照判定（实际打开时 `#measured` 用这次读的结果，不另读）→ 判定：`readOnly.code` 是 `unknown-profile` → `unknown-profile`，`tools-missing` → `profile-unavailable`（`problem: {code: "tools-missing"}`），`dependency-missing` → `profile-invalid`；`reassembly-failed` 不算；快照读不到时这一次按能用算。不可用：`release()`、退订、`#set(unavailable)`，**不经过** `#holds.set`、`#set(held)`、`held()`（开始数未读）与 `main-opened`。能用：才 `#holds.set`、`#set(held)`、`held()`、`#measured`。先订阅再读快照：两者之间到达的诊断帧不漏。
  - **从 `unavailable` 重判不推 `opening`**（第三轮 omp 3）：上一个状态是 `unavailable` 时，`#ensure` 里两处 `#set(opening)` 都跳过，状态停在 `unavailable`，直到判出能用（推 `held`）、没有主对话（推 `none`）或换了原因（推新的 `unavailable`）。外面看到的离开 `unavailable` 都是已确认的结果，“Bot”页与联系人据此自动重开不会自己引起下一轮。
  - **持有中**：订阅上的 `diagnostic` 帧、`code` 是上面三种之一时，把“重读快照再判”排进这个 bot 的链（第二轮 Opus 2、omp 3）；放掉持有时退订。开工先核实：真实内核里 Profile 丢失、重新装配失败、运行缺工具三种情形，订阅者都收到对应 `code` 的诊断帧。
  - 已持有的 bot 在 `#holds` 命中时（`ensureMain` 或目录重判）只判目录，不再读快照（快照的变化由帧触发）。
  - `create: false` 得 `session-not-found` 时：之前是 `unavailable` 的改记 `none`。
  - `#set` 的“没变就不推”按整个状态比，`unavailable` 的 `code`、`problem` 变了也推。
- `bots/backend/bots.ts`：选项加 `onProfilesChanged`；`#run` 在 `#markLoaded()` 之前订阅，回调对每个 bot 调 `main.ensure(bot, {create: false})`，吞掉 `BotsStopping`、别的错误写诊断；`stop()` 先退订。
- `bots/backend/unread.ts`（omp 12）：`untrack(botId, {freeze: true})`：这份已数完（`seqs !== null`）时先把 `{seqs, last}` 存进 `#frozen`（没数完不覆盖上一次冻结的，第三轮 Opus 1），再照旧取消订阅、删表项；`summary()` 没有表项时用 `#frozen`（`unread` 是 `seqs.length`）。`#catchUp` 每取一页之前与之后都核对 `this.#tracked.get(botId) === tracked`，不是就停、不写。`track` 新开一份，数完（`seqs` 不再是 null）时丢掉 `#frozen` 里这个 bot 的。
- `bots/backend/plugin.ts`：把 `agent.profiles`、`unread.untrack(…, {freeze: true})`、`agent.onProfilesChanged` 接进去；远程 `ensureMain` 映射 `bot-unavailable` 带详情。
- 不变量：可用与否每次现判（目录、这次建或持有的结果、持有中的帧），不存；目录的状态由 `nbook.agent` 算；主对话的 Profile 只有建它时的那一个；不持有只读的主对话（`reassembly-failed` 除外）。
- 要改的现有用例：
  - `bots/bots.test.ts`“主对话输出 1、4……后台照样持有，会话以只读打开”（master `:153-175`，t21 分支 `:180-202`）：前半留下，后半改成验收 7 的断言，测试名改成新编号。
  - t21 分支 `bots.test.ts:393-404`“v4 对 v3”的合同用例迁到 v4 → v5（omp 20）。
  - `bots/backend/main.test.ts` 的假 `AgentService`（`:50-67`）补 `profiles()`、快照的 `readOnly`、`pendingReassembly` 与 `session().subscribe`；已有用例的断言不变。
  - nb-harness `kit/sessions/table.test.ts:353-361` 加 `changeProfile` 一条；`agent/sessions.test.ts:432-456`（验收 6）加远程与归属插件自己视图上的 `changeProfile`，另加旧合同（版本 3）得 `version-changed`。
  - 别处没有依赖“主对话能换 Profile”的代码或用例（第二稿已查：`changeProfile` 的现有测试都用没有归属的会话；浏览器里没有调用方）。

### S6：不可用的显示（`agent/web/`、`bots/web/`，决定 5）

- `agent/shared/contracts.ts`：`OwnerContact` 加 `readonly unavailable: string | null`（必填）；`SessionOwnerProvider.open` 的失败加可选的 `unavailable?: string`（归属插件标明“联系人不能用”与原因文字）。Lab 夹具 `agent/web/lab/DeskCompanionFixture.vue:21` 与用到联系人的测试补 `unavailable: null`，夹具加一个 `unavailable` 场景。
- `agent/web/contact-opener.ts`：`PendingStep` 加 `"unavailable"`。进入它：选中的联系人带 `unavailable`（宿主正开着它的会话就 `detach()`），或 `open` 的失败带 `unavailable`（omp 8）。离开它：联系人的 `unavailable` 变回 null 且盖层仍是它时自己调一次 `open`；“重试”调 `open`。`failed` 不因联系人变化自己重试。作废结果只看现有的序号 `asking`（点联系人、取消、别处换会话时变），**不看联系人有没有更新**：首次打开时，正是这次 `ensureMain` 把联系人推成 `opening`、`held` 并给出 `sessionId`，未读与名字也可能在途中变，这些都不作废（第三轮 omp 1）。`open` 成功回来时，若这个联系人此刻带 `unavailable`（比回执更新的不可用），进入 `unavailable` 步、不附着。
- `agent/web/session-host.ts`：加 `detach()`：退订当前会话、`sessionId` 变 null，不动“最近的会话”记录。`host.open(id)` 本身**不加分流**（第三轮 omp 2）：contact-opener 在归属插件 `open` 成功后正是调它附着，加在这里会再次命中分流、反复 `ensureMain`。
- **按会话 id 打开的入口**（第二轮 omp 5、第三轮 omp 2）：contact-opener 加 `openSession(id)`：`id` 等于某个归属插件联系人的 `sessionId` 时走 `openContact(那个联系人)`（带 `unavailable` 就盖原因），否则 `host.open(id)`；联系人列表 `state` 是 `loading` 时等它变成 `ready` 或 `failed`（`failed` 照常 `host.open`）。改走它的入口只有两个：`focus-session` 的有归属分支（`agent/web/plugin.ts:1060-1065` 的 `hostAt("view").open`，状态栏条目与编辑区页面的 `elsewhere` 都经这条命令），消息视图宿主的 `restore`（`session-host.ts:1305-1312`，经注入的 `deps.route?(id)`，没注入的宿主照旧）。子会话不受影响。`borrow()` 的重新订阅不改：联系人变不可用时 contact-opener 已 `detach()`，`sessionId` 是 null，重借不会订阅它；书房的看板娘本来就经 contact-opener（`DeskCompanion.vue` 的 `openContact`）。
- `bots/web/store.ts:99-102`：`ensureMain` 失败是 `bot-unavailable` 时保留详情。`bots/web/plugin.ts:42` 的联系人映射加 `unavailable`（`main.state === "unavailable"` 时按 view 输出 7 出文字），`open` 失败是 `bot-unavailable` 时交回带 `unavailable` 的失败。文字是 `nbook.bots` 自己的文案（加键前查同名分组；`profile-unavailable` 按 `problem.code` 写缺的工具或扩展），不借 `agent/web/profile-view.ts`（Opus 10）。
- “Bot”页（t21 的组件，omp 4）：`ensureMain` 失败的原因加 `bot-unavailable`；页面开着时 `botsChanged` 推来选中 bot 的 `main.state === "unavailable"`：卸下审批模式控件（它退订帧），这一行写原因与“重试”；变成 `held` 或 `none` 时自己重新 `ensureMain`（从 `unavailable` 重判不推 `opening`，见 S5，所以这里只会收到已确认的结果；第三轮 omp 3）。“重试”进行中的状态留在页面里。起点要含 t21。

### 低风险决定（按现有模式定，不问）

- frontmatter 键 `alwaysLoad: true`（w00050 的实验记忆已在用）。
- 岗位 Profile 的摆法：`persona` 在系统块的岗位说明之后（人设属于身份），`memory` 在历史之前那条 user 消息、排在 `opening` 前（记忆是上下文，改动只影响这条及之后）；两个都只在四个时刻变，缓存与第二稿相当。
- 两个槽不写 `shared`：官方槽位由一个插件交，别人也交时 `slot-collision` 提醒。
- `memory` 槽在 bot 会话里总有说明：只要了 `memory` 的 Profile 也能告诉模型记忆在哪、怎样写。
- `memory/` 不加 `ensure`：建 bot 时补建、删掉后的第一次写询问记已知限制；`ensure` 还会让资源管理器在 `memory/` 上显示一定失败的改名与删除。
- `bots://` 排在 Agent 组末尾（`order: 4`），不标当前对话：第一版只有一个 bot。
- 旧主对话不在打开时补取快照：开发者现有的 `bot-lyra` 打一次 `/reload` 即可。
- 服务端插件占用 `bot-<id>` 不另挡：同进程插件受信任；Spec 已知限制写实。
- 不可用的原因写 Profile 的 key，不另取名字。
- `memory` 是链接时写 `memory-unreadable` 而不是静默当作没有：用户自己放的链接不生效，要看得到原因。

## 4. Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/bots/memory.md` | 整篇替换（planned）：目标与“不承诺”（摆放交给 Profile，bot 照样可用）；已知限制（`auto` 经链接写人设不问、两个扩展的启停耦合与普通会话的代价按调用、写入、读盘分开写）；术语（正文、槽）；输入（常驻写法的闭栏、上限表的“先读的开头”）；输出 1（根在读到记录时也推 `changed`）、输出 5（两个槽、内容形状、为空、摆放、fork）、输出 6（先列 bot 目录、`memory` 是链接）、输出 7、8（`nbook.bots.memory-limit`、3 秒、只读开头与大小）、输出 9（bot 目录本身读不到、坏 UTF-8）；时序（`onAgentSession:open`）；失败表加 `slot-unplaced`；公开接口加官方槽位；验收 1–4 改写、验收 6 改成三种摆法 |
| `docs/specs/bots/bots.md` | 输出 3 的 planned 句（岗位 Profile 的模板摆两个槽、版本升一）；输出 17 的 planned 句（页面随 `unavailable` 卸下审批模式控件、恢复后自己 `ensureMain`）；输出 18（揭示 `bots://<bot id>`）；开头 `avatar-user.*` 目录的已知限制改出路；证据 |
| `docs/specs/bots/main-conversation.md` | 输出 10 改写（三种 `code`、每次持有后读快照、持有中看帧、未读这一轮作废、不看槽）；已知限制三条改写；验收 7 删 `user.bare` 一步、加入口激活失败与运行缺工具两例（缺工具的夹具是“岗位必需、声明为 `foreground`”）、“开场有人设”改为按岗位 Profile 的槽位摆放；证据 |
| `docs/specs/bots/view.md` | 输出 3 的 planned 句（`bot-unavailable` 按不能用处理）；输出 7 删 `extensions-excluded` 一行、`profile-unavailable` 的文字归 `nbook.bots`；验收 6 加“点重试后仍自己恢复”与普通失败对照 |
| `docs/specs/agent/conversation.md` | 输出 53：“联系人不能用”一条改写（`open` 的不能用失败同一盖层、旧结果不盖新状态）；新加“按会话 id 进主对话的入口”一条；输出 65、66 里人设与常驻记忆的位置改为“岗位 Profile 的槽位”（第三轮 Opus 2，已在 master 上改） |
| `docs/specs/agent/sessions.md` | 输出 26 的 planned 句补远程合同升一版；验收 6 补旧合同得 `version-changed` |
| `docs/specs/agent/contributions.md` | “输入与前置条件”加官方槽位的表（`persona`、`memory` 两行 planned）；公开接口与证据 |
| `docs/specs/workbench/files-explorer.md` | `reveal` 的例子改 `bots://lyra`、验收 38 末句改成揭示 bot 目录 |
| `docs/specs/agent/resources.md`、`agent/permissions.md` | 第二稿已改、本稿不再动 |
| `docs/specs/workspace/resources.md` | 本稿不动：挂载方案的真实落点句与验收 24 归 t28（t28 计划第 4 节） |
| `docs/proposals/neurobot.md` | 决策记录追加一行：2026-12-01 人设与常驻记忆改为官方槽位、摆放交给 Profile 作者、bot 能不能用只看 Profile 能否解析与装配 |
| Task README | “下一步”改成链接本计划的切片先后（omp 22）；t27 README 记一笔：搬出 `user://` 之后 `avatar-user.*` 目录的出路（Opus 7） |
| 代码注释 | `bots/backend/profile.ts` 文件头；`agent/backend/resources.ts` 文件头补“归属插件的单数地址”；`bots/backend/main.ts` 文件头补“可用与否每次现判、每次持有后读快照、持有中看帧”；nb-harness `kit/sessions/table.ts` 改名处；`agent/shared/remote.ts` 的版本注释 |

## 5. 切片

| 片 | 内容 | 风险与审查 | 提交边界与自跑验证 |
|---|---|---|---|
| S1 | `agent.ownerRoots`、改写、布局、七处接线、contracts 重新导出、浏览器 `globalOf` | 高：资源地址与审批的自有目录；Opus 先审，omp 与 S2 合成一个提交范围 | `bun test packages/neuro-book/src/plugins/agent/resources.test.ts packages/neuro-book/src/plugins/agent/permissions.test.ts packages/neuro-book/src/plugins/agent/session-host.test.ts`；typecheck |
| S2 | `bots://` 方案与授权、`bot` 的登记、`onRecordsChanged` 三个时刻、`createBot` 建 `memory/`、插件接线 | 高：写授权（安全边界） | `bun test packages/neuro-book/src/plugins/bots/ packages/neuro-book/src/plugins/files/schemes.test.ts`；`bun run test:affected --since master`（`server.test.ts` 的插件名单）；typecheck |
| S3 | 交槽与超限提示两个扩展、`collect`、岗位 Profile 的模板、`onAgentSession:open` | 中：Sonnet 后端审查 | `bun test packages/neuro-book/src/plugins/bots/ packages/neuro-book/src/plugins/agent/agent.test.ts`；typecheck |
| S4 | `SCHEME_TITLES`、`reveal` 的参数、界面验收与 e2e | 低到中：Sonnet 前端审查；e2e 交 Sonnet coder | `bun run test:affected --since master`；e2e 见“验证” |
| S5 | 主对话不换 Profile（句柄表、远程合同 4）、`agentKey.onProfilesChanged`、bot 不可用（`main.ts`、`bots.ts`、`unread.ts`、合同 5） | 高：改已实现的持有时序与跨插件的服务接口；Opus 先审，omp 与 S3 合成一个提交范围 | `bun test packages/nb-harness/src/kit/sessions/ packages/neuro-book/src/plugins/bots/ packages/neuro-book/src/plugins/agent/sessions.test.ts packages/neuro-book/src/plugins/agent/agent.test.ts`；`bun run --cwd packages/nb-harness typecheck`；typecheck |
| S6 | 联系人的 `unavailable`、`open` 的不能用失败、聊天区盖层与自己恢复、按 id 进主对话的入口、“Bot”页卸下控件、`nbook.bots` 的原因文字 | 中：Sonnet 前端审查 | `bun run test:affected --since master`；`messages-model.test.ts`、`owner-providers.test.ts`、`DeskCompanion.dom.test.ts`、`session-host.test.ts` |

- 顺序与先后：
  - S1 只改 `agent/`，随时可开。
  - S2 依赖 S1 的贡献点；起点必须已含 t21 改 `bots/backend` 的切片与 t28 的合入，开工用 `git merge-base --is-ancestor` 核对。t21 不带 S6 先合入。
  - S3 依赖 S1（`resolve("bot://")`）与 S2（方案）。
  - S4 的 `reveal` 改动可以随 S2 一起或之后做；t21 S6 等 t09 的 S2、S4 合入 master 后开。两边没有互等。
  - S5 在 S3 之后（用例要人设进提示词）；它改 `bots/shared/contracts.ts` 的版本，起点同 S2 要含 t21（版本 4）。S5 的 nb-harness 与 `agent/` 部分不碰 `bots/`，可以先写。
  - S6 在 S5 之后，起点要含 t21 的“Bot”页组件；可与 S4 并行。
- 每片提交后跑本片的验证，审查意见处理完再进下一片。S1、S2 的 omp 在后台审时可以开 S3：S3 在 `bots/backend/plugin.ts` 的两处（扩展的贡献声明与实现表、激活事件）放在 S1、S2 的审查修正提交之后再做。

## 6. 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| agent.resources 输出 22、验收 12；失败码 `no-owner-root` | S1 `agent/resources.test.ts` 新 describe（真实插件宿主；测试插件 `nbook.test-boxes` 在描述顶层登记 `name: "box"`；入口激活失败的一例；两个插件同名；保留名；第三方）；`owner-roots.test.ts` 纯函数；“内置单数名与方案名不相交”放在启动全部内置插件的宿主测试里，比较描述里的全部声明 |
| agent.resources 输出 21、agent.conversation 输出 58 的 planned 句 | S1 `agent/session-host.test.ts`（改写、归属未知原样、旧结果回退）；两端装配的证据是 bots.memory 验收 5 的 e2e（生产窗口、真实描述与浏览器 Agent 入口，omp 19） |
| agent.permissions 输出 26 的表末四行、验收 19 | S1+S2 `agent/permissions.test.ts`（真实内核、真实 `write` 与 `shell`；审批向导预览一例）；S1 先用测试方案，S2 补一条真实 `nbook.bots` 的 |
| bots.memory 输出 1、2、3 | S2 `bots/backend/scheme.test.ts`（授权表逐行；`.created.json` 与别名；头像的删除、改名、新建；经真实 Files 的链接）；`bots.test.ts`：先订阅根、再放行后台读记录，订阅者收到 `changed`；建 bot、改名各推一次；未读、头像、主对话状态不推 |
| bots.memory 输出 4 | `bots.test.ts` 验收 1 的审批部分 |
| bots.memory 输出 5、6、7、9 | S3 `bots/backend/memory.test.ts`（真实 Files 场景 `files/testing/scene.ts`：顺序、跳过 `.`、`.md` 大小写、1,000 项上限、三项预算、截断与末行、链接三种与去重、`memory` 本身是链接、读不到与 frontmatter 坏、8 KiB 截在 `---x` 中间、真 EOF 与额度内最后一个换行、坏 UTF-8、空白正文、bot 目录不在时抛出）；`bots.test.ts` 验收 1、3、4（请求里两个槽的位置用 `outline()`） |
| bots.memory 输出 8 | S3 `bots.test.ts` 验收 3（真实内置 `edit`、`eval` 里的 `write`；注入时钟超过 3 秒，结果仍是成功） |
| bots.memory 验收 2 | S3 `bots.test.ts`：手动 `compact`、重开、`fork`、`/reload`、`/clear`（旧轮标记不在、旧日志读得到）、保留记录挪走目录后压缩 |
| bots.memory 验收 1 的子代理部分 | `bots.test.ts`：先在设置里开子代理白名单，再派子代理 |
| bots.memory 验收 6；bots.bots 输出 3 的 planned 句 | S3 `bots.test.ts`（测试插件三个 Profile：缺省布局、只摆 `persona` 加 `drop`、两个都不摆；同进程主创会话的请求体、诊断、日志与写入结果对照）；岗位 Profile 的摆法在验收 1 |
| bots.memory“时序与寿命”的 `onAgentSession:open` | S3 `agent/agent.test.ts` 照 `:392-407` 的提早建会话用例：`bots` 入口停在交出贡献之前，那次建会话等它，开出的装配里有 `nbook.bots.memory` |
| bots.bots 输出 5 与验收 1 的 planned 句 | S2 `bots.test.ts:114` 那条断言改成含 `memory` |
| bots.memory 输出 10；files-explorer 验收 38 与 `reveal` 句 | S4 `explorer/mounted.test.ts` 加一例（真实服务端与 `bots://`）；`explorer` 的命令测试加挂载方案地址一例；`e2e/files-explorer.e2e.ts` |
| bots.memory 验收 5 | S4 `e2e/bots-chat.e2e.ts`（绑定作品的窗口；改动标签与回复正文里的 `bot://` 链接各一次） |
| bots.main-conversation 输出 1、2、3 的 planned 句，输出 10 的判定与放掉 | S5 `bots/backend/main.test.ts`（假 `AgentService`：目录三种状态、建时两种码、持有后三种只读（实际打开与复用都查）、`reassembly-failed` 不算、快照读不到按能用、持有中诊断帧重判、已持有变不可用时放掉并退订、`create: false` 回到 `none`、状态比较） |
| bots.main-conversation 输出 10 的重判、验收 7；bots.bots 输出 7 的版本 5 | S5 `bots.test.ts`（真实 `nbook.agent` 与用户级 Profile 的文件：写、删、放回；入口激活失败的测试 Profile 连调两次 `ensureMain`，断言 `list()` 里冻结的未读与 `last` 不变、`botsChanged` 没推过 `held` 与 `opening`；必需工具声明为 `foreground`（照 `agent/agent.test.ts` 输出 4 的写法，第三轮 omp 4）时先断言目录 `ok`、主对话 `held`，发一句后运行得 `tools-missing`、推 `unavailable` 并放掉持有；首次点联系人只附着一次（第三轮 omp 1，在 S6 的浏览器测试里）；v4 合同得 `version-changed`、v5 取到完整状态与带详情的 `bot-unavailable`）；`bots/backend/service.test.ts`（订阅在 `#markLoaded` 之前、停止时退订）；`unread` 的用例（跨页补数在途时变不可用，之后的页不写、对外计数不变；恢复后只认新一轮） |
| bots.main-conversation 输出 5 与 agent.sessions 输出 26 的 planned 句、验收 6 | S5 nb-harness `kit/sessions/table.test.ts`；`agent/sessions.test.ts` 验收 6（新合同 `owned-session`、版本 3 的合同 `version-changed`）；`bots.test.ts` 验收 7 里的两次 `changeProfile` |
| agent.sessions 输出 33 | S5 `agent/agent.test.ts`（真实目录：发布、撤回一个 Profile 时调监听、调用时 `profiles()` 已变；一个监听抛错时别的照调；门面作废后不再调） |
| bots.view 输出 2、3、7 的 planned 句，agent.conversation 输出 53 的 planned 句，bots.view 验收 6 的聊天区那半 | S6 `agent/messages-model.test.ts`（盖层、`detach`、变回可用时自己 `open`、`open` 的不能用失败仍是不能用盖层、普通失败不自己重试、旧结果不盖新状态）、`session-host.test.ts`（按 id 打开主对话时联系人不能用不订阅、`loading` 时等、子会话照常）、`owner-providers.test.ts`、`DeskCompanion.dom.test.ts`；`bots` 的浏览器入口测试（原因文字、`open` 失败带 `unavailable`） |
| bots.bots 输出 17 的 planned 句 | S6 “Bot”页组件的 dom 测试（t21 的测试文件）加 `bot-unavailable` 一例与“推来 `unavailable` 时卸下控件、恢复后自己 `ensureMain`”一例 |

## 7. 验证

- 每片：本片列出的单测与 typecheck。
- 合入前：`bun run test:affected --since master`；`bun run docs:check`；`cat /proc/loadavg` 之后跑 e2e。
- e2e，开工前在起点上各跑一遍记作基线：
  - 合入前跑一次：`e2e/files-explorer.e2e.ts`、`e2e/bots-chat.e2e.ts`、`e2e/agent-conversation.e2e.ts`（3 个文件，不需 `NB_E2E_WIDE`）。
  - 实施中只重跑改动覆盖的：S4 改了根或 `reveal` 就跑 `files-explorer.e2e.ts`；S1 改 `globalOf` 就跑 `agent-conversation.e2e.ts`；S5、S6 改了持有、`contact-opener` 或 session host 的打开就跑 `bots-chat.e2e.ts` 与 `agent-conversation.e2e.ts`。
  - 加根之前先搜 e2e 里写死根顺序、组首（`data-explorer-group-start`）与按文字定位“星璃”“Bot”的地方一起改（`files-explorer.e2e.ts` 的验收 30 按根的顺序断言）。
  - S3 改了岗位 Profile 的模板：`bots-chat.e2e.ts` 里断言请求体结构的地方先搜一遍。
- 变异检查（提交后做）：授权表去掉“只看会话 id”的一支、去掉“不代表会话的调用方也只写两项”、`.created.json` 改回 `toLowerCase`；`ownLayoutOf` 不判 `owner.plugin`；`onRecordsChanged` 去掉 `#accept` 那一刻；`take` 在普通会话里不 `set(null)`（fork 验收应失败）；`collect` 不先 `readPath` 根（挪走目录的验收应失败）；`memory` 是链接时照样扫描；frontmatter 切分不截到最后一个换行；为空判定改成看全文；`persona` 不排在额度最前；拦截去掉 `onFailure`、去掉 `timeoutMs`（3 秒的验收应失败）、不判 `status: "written"`；岗位 Profile 的模板去掉 `persona`（验收 1 的 `outline()` 应失败）；入口去掉 `onAgentSession:open`（提早建会话的用例应失败）；`#availability` 把 `error` 当不可用；复用时不读快照；持有中不订阅帧；建时的 `profile-invalid` 记成 `failed`；已持有变不可用时不放掉；`#catchUp` 不在每页核对表项；`bots.ts` 不订阅目录；`changeProfile` 从拒绝的那组拿掉；合同版本不升（旧合同用例应失败）；门面作废时不取消目录监听；`contact-opener` 在 `unavailable` 变回 null 时不自己 `open`；`open` 的不能用失败当普通失败；session host 的按 id 打开不判联系人。各应有用例失败。
- 真实页面：交付前在开发服务（`nbdev dev start`）上：资源管理器打开“Bot”→“星璃”→`persona.md` 改一句保存；在 bot 的对话里 `/reload` 再问一句，在请求追踪里确认系统块带上人设、记忆那条在历史之前；让 bot 写一条记忆，点改动标签在编辑器里打开；删一个头像文件，看到失败通知；“Bot”页点“在资源管理器中显示”，展开的是星璃的目录。
- 真实页面（S6）：开发服务上把一个用户级 Profile 的文件放进状态根、停服务把 bot 记录的 `profile` 改成它再起，在消息视图里看盖层文字；删掉、放回文件，看盖层与主对话的切换；点“重试”之后再放回，仍自己回到主对话；从状态栏的“N 条新消息”进入时同样是盖层。做完把记录改回 `nbook.bots.companion`。
- 未验证边界：Windows 上的 8.3 短名与大小写不敏感卷（从代码推断）；`shell` 写记忆后的快照（已知限制，不测）；Profile 回来时旧会话还在重新装配、读到的快照仍是只读（main-conversation 已知限制第 2 条；S5 开工先用真实内核跑探针：撤回再发布同一个 Profile，记下监听回调里与之后快照的 `readOnly`、`pendingReassembly`，看这个窗口实际多大）。

## 8. 测试分工

S4 的 e2e 交 Sonnet coder，在自己的 worktree（从 Work 分支开）只改 `e2e/` 与辅助函数。约定（都是现有属性，不新增）：

- 资源管理器：根行 `data-explorer-row="bots://"`、挂载点 `data-explorer-row="bots://lyra"`、`data-explorer-label` 写“Bot”“星璃”；组首 `data-explorer-group-start` 仍在会话根上；“Bot”根没有 `data-explorer-readonly`。
- 编辑器：标签与保存沿用 `files-explorer.e2e.ts` 现有的辅助函数。
- 对话：改动标签沿用 `agent-conversation.e2e.ts` 里打开改动标签的辅助函数；请求体经 e2e 的本机假端点读（`bots-chat.e2e.ts` 已有的取法）。

分一段派：S3 合入 Work 分支后派，写 files-explorer 验收 38 与 memory 验收 5，跑这两个文件并按“产品缺陷、用例写错、环境”归类交回。

## 9. 不做与风险

- 不做：日记、记忆评测、从预设重置记忆、新的检索工具、换 Profile 后重取（t26）、按会话标出当前 bot；给已有的 bot 补建 `memory/`；拦截接口加调用层级；`/reload` 读不到时界面另写“仍用上一次”；挂载方案按真实落点授权（t28）；槽位与扩展的整套约定、插件“只给特定 Profile 提供”的机制、设置里装扩展（t25）。
- **依赖 t28**：S2 起点要含它。t28 拖延时，S1 可以照常做完合入；S2 之后的片等它。`bots.memory` 验收 4 里“经 `memory/up` 写到 bot 目录根下被拒”随 t28 才成立。
- **`user://bots/…` 的别名**（到 t27 的迁移搬走 bot 目录为止一直在）：同第二稿：任何 Agent 会话都能经它写别的 bot 的文件，但 `user://` 的写一律按询问算、`yolo` 下不问；两个地址的保存锁不同（`files/backend/plugin.ts:209-210`），同时保存可能后写覆盖先写；资源管理器里出现两次。本 Task 守住：容器路径只在 `bots/backend/plugin.ts` 拼一次。搬出 `user://` 之后 `avatar-user.*` 目录在浏览器里删不掉（Opus 7），交 t27 另定出路。
- **两个扩展装进每个会话**：普通会话每次建立、压缩、`/reload`、`/clear` 多一次 `resolve`，每次工具调用多一次 `resolve` 与前缀比较；不读盘、不写日志。装上这一版后每个已有会话下次打开多一条 `profileChanged`。`nbook.bots` 是 `agent/` 以外第一个往每个会话装自动扩展的插件：它单独停止、重启或更新时每个开着的会话重新装配、日志多 `plugin-removed`/`plugin-added`，停止要等全部运行收口（Opus 8）。都写进 memory 的已知限制。若 t25 定出“按归属装配”或“只给特定 Profile”的点，再把两个扩展挪过去。
- **摆放交给作者的后果**：自写模板的 Profile 不摆、`drop` 或 `"none"` 时，那个 bot 没有人设与记忆，`bot` 仍显示能用；作者从 `slot-unplaced` 诊断或请求追踪看得到。这是开发者 2026-12-01 定的取舍，不在 bot 视图另提示。
- **bot 不可用的残余**（main-conversation 已知限制）：Profile 回来时旧会话还开着、内核重新装配没做完时读到只读，bot 仍记不可用，到下一次目录变化、`ensureMain`、“重试”才好；打开时就解析不到、缺工具的会话要等空闲关闭。偏向“不可用”而不是“持有只读会话”，不为它加定时重试。
- **已改过 Profile 的旧主对话**：这个版本之前经 `changeProfile` 换过的，打开后照日志用换后的 Profile；目录那一步按记录判、持有后那一步按会话实际的（已知限制）。开发者本机的 `bot-lyra` 没有换过（交付前用 `header` 与日志里最后一条 `profileChanged` 核对，写进交付说明）。
- **`auto` 经链接写人设不问**（Opus 6）：已知限制，不改 nb-harness 的 `isAutoWrite`。
- **远程合同两处升版**：`nbook.agent/sessions` 3 → 4、`nbook.bots/bots` 4 → 5；浏览器与服务端同版本发布，旧窗口刷新即可。
- **观察（范围外）**：Markdown 链接的编码地址（`a%23b.md`）在对话里按原文交给编辑器（omp 11），`session://`、`project://` 今天同样如此，不是本 Task 引入的；建议记进 w00043 的 followups：链接点击按 markdown-dialect 输出 29 解码一次，工具改动标签不解码。岗位 Profile 没有装规则文件的开场（`user://AGENTS.md`），要不要让 bot 也读另议。
- 回滚：`nbook.bots` 撤掉方案、登记与两个扩展、岗位 Profile 的模板回到版本 2 即回到现状；bot 目录里的文件不动。S5 回滚要连两份远程合同的版本一起回。
