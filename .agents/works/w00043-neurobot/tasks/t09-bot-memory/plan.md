# t09 计划：bot 的人设与记忆

起草基于 master `1672b0933`，2026-12-01 按开发者的三条决定修订两次（第二次去掉 S0，搬迁交 [t27](../t27-state-migrations/README.md)），Spec 与第一稿计划落在 master `865d35c3f`。同日按设计审查第 1 轮（Opus 14 条、omp `@review` 24 条，[处理表](evidences/design-review-disposition.txt)）出第二稿，以 master `99e7d8365` 为底（t22 已在 master，t21 的后端切片仍在分支 `w00043-t21/bot-settings`）。第二稿的 Spec 草稿在 `/tmp/w00043-t09/r2/spec/`（相对路径同仓库），落到 master 前先 diff。同日开发者答了第二稿的问题 1（“bot 应该必须绑定一个 Profile”，见决定 5），第二稿再改一处：两个扩展改成自动装进每个会话（S4），加 S6、S7（bot 不可用与主对话不换 Profile），多改 `bots/main-conversation.md`、`bots/view.md`、`agent/sessions.md`、`agent/conversation.md`；底仍是 `99e7d8365`（之后 master 只多了 t09 README 的一行决定）。

## 1. Context

- **要解决的问题**：bot 目录里有 `persona.md`（t06，[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 5），但人设从没进过提示词（`bots/backend/profile.ts:1-3` 的注释、[`bots/view.md`](../../../../../docs/specs/bots/view.md)），bot 也没有地方可写的记忆：`bots://` 没登记、`bot://` 不存在，主对话写记忆只能写 `session://`。另外 `memory/` 只在预设带种子时才建（`bots/backend/create.ts:50`），缺省星璃没有种子，所以现有的 bot 目录里没有 `memory/`，与 `bots.md`“副作用与数据”写的不一致。
- **依据**：[提案](../../../../../docs/proposals/neurobot.md)第四节第 9、10、13 小节与 2026-11-30 的决策记录；本 Task README 的决定；设计审查的[处理方向](evidences/design-review-guidance.txt)（含开发者 2026-12-01 定的“常驻记忆照旧不问，Spec 写明”）。新建 [`bots/memory.md`](../../../../../docs/specs/bots/memory.md)（planned），并改 `agent/resources.md`（输出 22、验收 12）、`agent/permissions.md`（输出 26 的表与说明段、验收 19）、`workspace/resources.md`（挂载方案的授权、验收 24）、`workbench/files-explorer.md`（`reveal` 的参数、验收 38）、`bots/bots.md`（输出 3、5、6、7、17、18、验收 1）；按决定 5 另改 `bots/main-conversation.md`（输出 4 标删除、新输出 10、验收 7）、`bots/view.md`（输出 2、3、新输出 7、验收 6）、`agent/sessions.md`（输出 26 的 planned 句、新输出 33、验收 6）、`agent/conversation.md`（输出 53 的联系人不能用）。`agent/conversation.md` 输出 58 第一稿已改、不再动。
- **开发者 2026-12-01 的决定**：
  1. bot 目录不在本 Task 搬，照旧在 `<状态根>/user/bots/`，搬迁是 t27 的第一个迁移；在那之前 `user://bots/<bot id>/…` 与 `bots://<bot id>/…` 是同一批文件的两个地址（后果见“不做与风险”）。
  2. 星璃的预设不带记忆种子，等 w00050 定稿；开发者本机已有的 `lyra` 手工把实验记忆拷进 `memory/`（`profile://` 改 `bot://`），写进交付说明。测试用自己的 fixture。
  3. 常驻部分上限 32 KiB（同规则文件 `user://AGENTS.md` 的开场上限）。
  4. 常驻记忆与人设同等、不受审批保护，写记忆照旧不问，Spec 写明信任边界（审查 Opus 12 之后定）。
  5. （答第二稿问题 1，omp 22）“bot 应该必须绑定一个 Profile，Profile 不可用 bot 跟着不可用，所以都有人设和记忆”：(a) 每个 bot 不论绑哪个 Profile，主对话里都有人设与记忆，不靠 Profile 引用两个扩展；(b) 主对话不换 Profile 兜底：bot 记录里的 Profile 解析不到或装配不了时 bot 不可用（主对话不打开、消息视图显示不可用与原因），Profile 回来后照常。改的是 t06 已实现的 `main-conversation.md` 输出 4。
- **已合入的依赖**：w00058 t01（挂载方案进浏览器）；t13（自有目录 `layout.own`，`agent/backend/resources.ts:149-163`）；t06（bot 目录、主对话 id `bot-<bot id>`，`bots/shared/contracts.ts:24`）；t22（`opening()` 的 `reloaded`、`contextCleared` 处理函数，`nb-harness/src/kernel/helpers/opening.ts:20-23`；`0062106ca` 是 master 的祖先）。
- **并行工作**：t21（“Bot”页）在分支 `w00043-t21/bot-settings`：S1、S2 的后端（`9227be913`..`cf1e9daa1`：改名、头像写入路由与版本、`bots.ts` 的 `rename`）已做完未合入，S4、S5 在做（S4 顺带改 `bots/backend/bots.ts`），S6（人设与记忆一组）等本 Task。t27 未开工。
- **w00050 t04 的三项怎样覆盖**：记忆初始化 = 预设的 `memorySeed`（星璃这次不带，决定 2）；写记忆不问 = `bot://` 进自有目录（S2、S3）；frontmatter 常驻 = S4。“重置/恢复初始记忆”属提案路线第 2 条，不做。
- **约束**：开场只经 `opening()`，`/reload`、`/clear` 不另接；碰挂载授权、资源登记与审批的切片按高风险后端审查（快速审查：Opus 先审、omp `@review` 后台）。

### 依赖的机制（读实现核实过，行号按 `99e7d8365`）

| 方案依赖的事 | 依据 |
|---|---|
| 会话上下文里一直有会话头的 `owner`（含建会话那一刻） | `nb-harness/src/kernel/session/session.ts:143-149` |
| 内核资源接口 `resolve` 交回改写后的全局地址，改写走宿主的 `expand`；失败时原样交回 | `agent/backend/agent.ts:275`、`agent/backend/resources.ts:26-35`、`nb-harness/src/kit/files/index.ts:181-185` |
| `opening()` 在四个事件里调 `load`，存 path 片；`load` 抛错或超时时片不变、写 `extensionFailed`，`/reload`、`/clear` 照样成功 | `nb-harness/src/kernel/helpers/opening.ts:10-26`；runtime 输出 134 |
| 建会话、压缩之后的反应在下一次请求之前写完 | extensions 输出 14 |
| 工具拦截能改结果，`ctx.resources`、`ctx.signal` 可用；声明 `onFailure: {tool: "ignore"}` 时拦截层在 `next` 之后失败用里层结果，否则一律 `denied/intercept-failed` | `nb-harness/src/kernel/api/ctx.ts:79-87`、`api/extension.ts:110`、`run/tools.ts:554-557`、`run/chain.ts:165-170` |
| 代码里调用的工具（`eval` 的嵌套调用）同样经工具拦截链，拦截层分不出层级 | `nb-harness/src/kernel/run/tools.ts:640` 起的 `attempt`；`InterceptCtx` 没有 `within` |
| 挂载方案对地址与真实路径各授权一次；**写一个还不存在的文件时真实路径取不到、直接放行**（S1 修） | `files/backend/mounted.ts:462-486`、`:565-577`、`:982-994`（注释 `:978-980` 写的是“看父目录”，代码只对 `create` 这样做） |
| 提交按段建缺的上级目录，每段按根的规则解析（会经挂载点内的目录链接落到别处） | `files/backend/staging.ts:155-182` |
| 列出时：经链接指到挂载点外的子项不出现，悬空链接照列，挂载点内的链接以 `kind: "link"` 列出 | `files/backend/mounted.ts:192-213` |
| `readPath` 按方案的读授权交回本机路径（挂载点内的链接解析到真实位置，出界的取不到） | `files/shared/workspace-files.ts:48`；workspace/resources 第 120 行 |
| 方案登记只收内置插件 | `files/backend/registry.ts:21` |
| `implementation: "none"` 的点不收入口贡献；同 id 的全部重复者都被拒、不进 `declarations.list` | `nb-runtime/src/plugins/host.ts:901-908` |
| 顶层声明并进两端的定义，描述里的贡献点只给“本位置没有入口”时用；`nbook.agent` 两端都有入口，点要各自写进入口定义 | `plugin-platform/shared/definitions.ts:26-35`、`agent/backend/plugin.ts:77`、`agent/web/plugin.ts:177` |
| 声明在进程生命期内不变、激活时挑一次的先例 | `agent/backend/eval/objects.ts:1-6`、`agent/backend/agent.ts:195-196` |
| 资源视图与布局的全部调用点（七处） | `agent/backend/agent.ts:192`、`:197`；`permissions/index.ts:39`；`plugin.ts:231`（`previewApproval`）；`builtin/index.ts:48`；`eval/tool.ts:285`；`resources.ts:168`、`:174` |
| 审批：拒绝规则最先，放行与询问规则先于自有目录；目标不在时看父目录的真实位置，父目录也不在不算自有 | `nb-harness/src/kit/approval/judge.ts:53-63`、`hook.ts:113-124`、`:238-265` |
| 段名比较的现成规则（大小写两个方向、Windows 别名） | `agent/backend/host-written.ts:7-22`（`sameSegmentName`、`ambiguousSegmentName`） |
| 插件贡献的自动扩展（声明不写 `install`）装进每个会话；只有 Profile 写 `pluginExtensions: "none"` 时一个都不装，`{exclude: [标签]}` 只排掉带这些标签的，不带标签的排不掉 | `nb-harness/src/kernel/extension/assemble.ts:192-205`；harness/extensions 输出 32；带标签排除的先例 `agent/backend/builtin/profiles/session-title.ts:40` |
| 插件加了自动扩展后，已有会话下次打开时装配哈希变了，写一条 `profileChanged`（`code-updated`）；开着的会话随插件变化重新装配 | `nb-harness/src/kernel/session/session.ts:699-705`、`:960-990` |
| `opening()` 的 `load` 每次都 `set` 片（空数组也写）；`load` 的上下文没有会话头，只有 `resources` | `nb-harness/src/kernel/helpers/opening.ts:11-14` |
| 打开时 Profile 解析不到或装配不了：以占位只读打开（`unknown-profile` / `dependency-missing`）；打开时就解析不到的，重新装配补不回来，要重开 | `nb-harness/src/kernel/session/session.ts:127-135`、`:706-708`、`:908-910` |
| 开着时 Profile 丢了：进只读 `unknown-profile`，回来后内核自己重新解析、解除；缺工具（`tools-missing`）在运行时标只读，到重开为止 | `session.ts:924-948`；`nb-harness/src/kernel/run/loop.ts:260-265` |
| 快照带 `readOnly` 与装上的扩展 `extensions[].id` | `nb-harness/src/kernel/api/host.ts:186-206`、`:223` |
| `createSession` 解析不到得 `unknown-profile`，装配问题得 `profile-invalid` | `session.ts:543-546` |
| `changeProfile` 在内核里只查运行中、解析与装配，不看归属 | `session.ts:362-367` |
| 有归属的会话按会话头拒绝指令：句柄表只对 `HISTORY_COMMANDS` 调 `refuse`；`nbook.agent` 的 `refuse` 对任何有归属的会话交 `owned-session`；远程合同对同一组补上这个码 | `nb-harness/src/kit/sessions/table.ts:54-56`、`:189-191`、`:339-348`；`agent/backend/agent.ts:343`；`agent/shared/remote.ts:162-168`、`:183` |
| 远程合同的升版规则：给已有指令加新码要升（旧窗口会报成 `provider-error`），旧窗口不调的指令不必 | `agent/shared/remote.ts:386-392` |
| 浏览器里没有调用 `changeProfile` 的地方 | 在 `packages/neuro-book/src`、`packages/nb-agent-ui/src` 里搜 `changeProfile`，非测试文件只有合同两处（`remote.ts:120`、`:402`） |
| Profile 目录：插件的按声明算状态（缺工具、缺引用的扩展为 `unavailable`），用户级第一次打包好之前不列出；变化时先更新、先通知内核（`changed`），再通知目录监听者 | `agent/backend/profiles.ts:49-66`、`:72-113`；`agent/backend/profile-bundles.ts:130-133`、`:214-247` |
| 目录监听只在 `nbook.agent` 内部（`profileAdmin.onCatalogChanged`），`agentKey` 上没有；门面按调用方登记订阅、作废时收掉 | `agent/backend/agent.ts:187-190`、`:446-462`；`:601-676`（`agentFacade`）；`agent/shared/contracts.ts:157-176` |
| `hold` 交回 `opened`（这次实际打开的耗时，复用为 null）；`ensure` 建完之后复用刚建的会话 | `bots/backend/main.ts:102-106`、`:114-143`；agent/sessions 输出 24 |
| 未读跟踪用会话视图的订阅（订阅期间会话不空闲关闭），已在跟的不重来 | `bots/backend/unread.ts:98-117`；agent/sessions“时序与寿命” |
| 聊天区点联系人的流程与盖层（`no-model`、`opening`、`failed`）在一处，消息视图与书房各用一份；宿主没有“关掉当前会话” | `agent/web/contact-opener.ts:1-40`；`agent/web/session-host.ts:300-345` |
| Profile 页对目录原因的写法是私有函数 | `agent/web/profile-view.ts:232-250`（`problemNotice`） |
| `BotService.changed()` 也由未读与主对话状态触发 | `bots/backend/bots.ts:82-84`、`unread.ts:138`、`:186`、`:192`、`main.ts:163` |
| t21 的头像暂存文件在容器 `<user/bots>/.upload-*`，不在 bot 目录里 | 分支 `w00043-t21/bot-settings` 的 `bots/backend/avatar.ts:347` |
| `nbook.files.reveal` 只收 `project://`、`user://` | `explorer/web/commands.ts:91-94` |
| 浏览器的对话侧知道当前会话的归属 | `agent/web/session-host.ts:1151`、`:1166-1173`；`globalOf` 在 `:1781-1789` |

## 2. 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| frontmatter 切分 | `@notnotype/nb-markdown/language` 导出现成的 `splitFrontmatter`（`nb-markdown/src/language/codec/source.ts:22`；现在只导出 `isWholeFrontmatter`，`language/index.ts:19`） | 再手写一份（`agent/backend/skills/package.ts:39` 已有一份私有的）；`gray-matter`（多一个依赖） |
| YAML 解析 | 仓库已有的 `yaml`（`packages/neuro-book/package.json:67`） | 无 |
| 单数地址与自有根的登记 | `nbook.agent` 新的声明式贡献点 `agent.ownerRoots`（同 `agent.evalObjects`：`implementation: "none"`、`idPrefix: "plugin"`、名字在声明里），两端都定义，声明写在 `nbook.bots` 描述顶层 | 塞进 `files.schemes` 的声明（让 `nbook.files` 带上 Agent 的概念）；写死 `nbook.bots`（提案第 1 小节要求不写死）；扩展 `agent.sessionOwners`（只收浏览器入口、要实现，`agent/shared/contracts.ts:233-238`；服务端也要这张表）；贡献 id 就是名字（同名时平台把两条都以 `duplicate-contribution` 拒掉，冲突诊断出不来） |
| 单数名与方案同名的检查 | 内置插件集合的测试（启动全部内置插件，比 `agent.ownerRoots` 的名字与 `files.schemes` 的 id） | 运行时查：浏览器没有 `files.schemes` 的点与方案声明，两端会得出不同的表 |
| 读 `memory/` | `nbook.bots` 经 `workspaceFilesKey` 以服务端插件身份 `list`；判断常驻与读正文经 `readPath` 拿本机路径后只读开头与剩余额度（授权与链接规则仍在文件服务里） | `read`（整份读并算哈希，每份可到 32 MB，扫描成本没有上界）；直接读磁盘（绕过挂载点的链接检查）；给内核 `Resources` 加 `list`（改内核与 SDK） |
| 拿到“这个会话的 bot 目录” | 在 `load` 与拦截里 `resources.resolve("bot://")` | 给 `opening()` 的 `load` 加 `session`（改内核公开 API）；自己写处理四个事件的扩展（重复 `opening()`） |
| 两个扩展装进哪些会话（决定 5a） | `nbook.bots` 贡献的自动扩展，不写 `install`、不带标签，只在 `bot://` 改写得了的会话里起作用；写 `pluginExtensions: "none"` 的 Profile 装不进来，按 bot 不可用处理（S6 的 `extensions-excluded`） | 按需扩展加 Profile 引用（第二稿的推荐：没引用的 Profile 就没有人设，违背决定 5a）；Profile 自带（同样只有岗位 Profile 有）；改内核让某些扩展不受 `"none"` 管（改内核公开的装配语义，只为一个窄情形） |
| bot 怎样知道 Profile 能不能用、何时回来（决定 5b） | 先看 Profile 目录（`agentKey.profiles()`），再看建或实际打开之后的结果；`agentKey` 新加 `onProfilesChanged`，目录每变一次重判 | 只在 `ensureMain` 时判（Profile 回来后不会自己恢复）；定时轮询（无谓的开销，还有延迟）；持有着只读会话、靠内核自己恢复（缺工具与打开时就解析不到的恢复不了，且主对话一直开着） |
| 主对话拒绝 `changeProfile` 的码 | 沿用 `owned-session`：把 `changeProfile` 加进句柄表按会话头拒绝的那组 | 新码（同一个判断、同一个出口，多一个码只多一处要处理）；只在 `nbook.bots` 里挡（远程与别的插件的视图照样能换） |

## 3. 关键设计

### S1：`packages/neuro-book/src/plugins/files/backend/mounted.ts`（w00058 的代码，影响所有挂载方案）

- `realPathFor`（`:982-994`）对 `write`：先 `root.resolve(inner)`；得 `not-found` 时从父路径起逐级向上 `resolve`，第一个解析成功的上级目录（必须是目录，否则交回 null 让操作报 `not-a-directory`）用它的 `realPath` 接上其余各段作为真实路径；向上途中得 `not-found` 以外的失败（`outside-root` 等）时交回 null，由操作本身报出确切失败（与现在一致）。`create` 照旧用 `resolveSlot`；删除、改名、移动照旧不跟随最后一段。
- 文件头注释（`:978-980`）改成与实现一致：“写与新建一个还不存在的文件，按最近一个已在的上级目录的真实位置加其余各段”。
- 不改提交路径：授权与提交之间链接被换掉不在保证之内（本机进程可信，同 permissions 输出 26 的已知限制）；不让 `commit` 改用授权时的目标（要改 rooted 原语的接口，影响所有根）。
- 受影响的现有方案：`sessions://`（Agent 只能写自己的 `home/` 且不含宿主写的子目录：`home/up/x` 经指回会话目录的链接现在能写到 `home/` 之外，修后为 `protected-path`）、`profiles://`、`temps://`（挂载点内不按路径区分，结果不变）。

### S2：`packages/neuro-book/src/plugins/agent/shared/owner-roots.ts`（新）与接线

- `owner-roots.ts`（前后端共用，只依赖 TypeBox 与 files 的 `parseAddress`、`pathProblem`）：
  - `OWNER_ROOTS_POINT = "agent.ownerRoots"`、`AgentOwnerRootDeclaration {name, scheme, own?: {except?}}` 与 schema（`name`、`scheme` 用方案名的写法，`except` 至多 32 项）、`ownerRootsPoint = {id, implementation: "none", idPrefix: "plugin", schema}`。
  - `validOwnerRoots(declarations, report?): OwnerRootTable`：照 `validEvalObjects`（`eval/objects.ts:43-61`）：插件 id 不以 `nbook.` 开头、名字是保留名（`project`、`session`、`profile`、`tmp`、`user`、`projects`）、`except` 不是合法相对路径 → `agent.owner-root-invalid`；按 `name` 聚合，同名两条都丢 → `agent.owner-root-conflict`。`report` 不给时不写诊断（浏览器）。
  - `ownerRootAddress(name, path, owner, table): string | "no-owner-root" | null`：`null` 表示名字不在表里（交给别的规则）；路径照输出 1 先 `parseAddress` 校验再拼。
  - `ownLayoutOf(owner, table): {roots, except}`：归属对、声明带 `own` 时给 `[<名>://]` 与 `[<名>://<项>]`，否则空。
- 两端挂点：`agent/backend/plugin.ts:77` 与 `agent/web/plugin.ts:177` 的 `contributionPoints` 都加 `ownerRootsPoint`。
- 服务端：`agent/backend/plugin.ts` 激活里 `const ownerRoots = validOwnerRoots(context.declarations, report)` 算一次，传给 `createAgentRuntime`（新选项）、`builtinTools`、`evalTool` 与 `previewApproval` 那一处的 `filesFor`。
- `resources.ts`：`sessionResources(files, context, toolId, ownerRoots)` 的 `expand`（`:26-35`）在 `project` 之后先查 `ownerRootAddress`，`"no-owner-root"` 交回 `{ok: false, code: "no-owner-root", detail}`；`sessionLayout(context, ownerRoots)` 的 `own` 拼上 `ownLayoutOf(context.owner, ownerRoots)`；`sessionFiles(resources, context, ownerRoots)`、`filesFor(files, ownerRoots)`。四个参数都写成必填，七个调用点（`agent.ts:192`、`:197`，`permissions/index.ts:39` 经 `PermissionHookOptions` 新字段，`plugin.ts:231`，`builtin/index.ts:48` 经 `builtinTools` 新参数，`eval/tool.ts:285` 经 `EvalToolDeps` 新字段，`resources.ts:168`、`:174`）靠类型检查兜住。
- 不变量：改写只给地址，权限由方案的 `authorize` 判（`resources.ts:3` 的文件头）；`AgentOnBehalf` 不加 `owner`（Files 认会话 id，提案第 13 小节）。
- 浏览器：`agent/web/plugin.ts` 激活里 `validOwnerRoots(context.declarations)` 算一次，经 deps 交给 session host；`globalOf`（`session-host.ts:1781-1789`）先按 `current.owner` 走 `ownerRootAddress`，命中就交改写结果，`"no-owner-root"` 与归属未知（`undefined`）时原样交给编辑器（conversation 输出 58）。

### S3：`packages/neuro-book/src/plugins/bots/`（方案、登记、建 bot、插件接线）

- `bots/plugin.ts`（描述）顶层 `contributions` 加 `{capability: OWNER_ROOTS_POINT, id: "nbook.bots.bot", declaration: {name: "bot", scheme: "bots", own: {except: ["persona.md"]}}}`。
- 新文件 `backend/scheme.ts`：`botsScheme({container, bots, has, onRecordsChanged}): MountedSchemeSpec`，形状照 `agent/backend/schemes.ts` 的 `profiles`（`:168-187`）：
  - `capabilities: ["read", "write", "list", "realPath"]`；`root()` 条目 `{name: id, title: name}` 与说明；`mount(name)`：`has(name)` 时 `{create: false}`，否则 null；`presentation: {group: "agent", order: 4}`；`watchRoot(notify)` 接 `onRecordsChanged`。
  - `authorize(caller, mount, operation, path)`（字面与真实路径两次都走它，同步、不读会话头）：第一段 `ambiguousSegmentName(first) || sameSegmentName(RECEIPT_FILE, first)` → `protected-path`（`RECEIPT_FILE` 在 `create.ts:25`）；不是写（`writes(operation)`）→ `true`；`path === ""` → `permission-denied`；`writable = path === "persona.md" || path === "memory" || path.startsWith("memory/")`（字面比）；`caller.agent !== null`：`session === mainSessionId(mount) && writable`；`caller.agent === null`（浏览器与服务端插件）：`writable`；否则 `permission-denied`。
- `backend/bots.ts`：`onRecordsChanged(listener)`，建出 bot 与 `rename`（t21 加的）成功之后各发一次；`changed()` 照旧给未读与主对话状态用。
- `backend/create.ts`：`createBot` 没有种子时在暂存目录里 `mkdir memory`（`:50`）；`bots.test.ts:114` 的断言加 `memory`。不补已有的 bot（不在业务代码里写迁移，已知限制）。
- `backend/plugin.ts`：依赖加 `workspaceFilesKey`；入口贡献加 `{capability: SCHEMES_POINT, id: "bots", declaration: {}}`；激活里先 `mkdir -p` 容器（同一个 `root` 传给 `BotService`、头像路由与 `botsScheme`；方案每次打开都要求容器是真实目录，`mounted.ts:664-666`），返回值加 `[SCHEMES_POINT]: {bots: botsScheme(…)}`；激活里拿到的 `workspaceFiles` 与 `report` 留给 S4 的两个扩展（`companionProfile()` 不变：扩展不在 Profile 里，决定 5a）。S3 是本 Task 最后一片改这个文件的“结构”部分；S4 只在末尾加两个扩展的贡献声明与实现表，S6 加目录订阅与远程方法的新码。
- 不变量：写授权只看会话 id 与记录；`.created.json` 与它的别名对所有调用方不露出；不代表会话的调用方也只写两项，头像只经 t21 的头像路由。

### S4：`packages/neuro-book/src/plugins/bots/backend/memory.ts`（新）、`backend/profile.ts`、nb-markdown

- 两个扩展装在每个会话里（决定 5a），普通会话是大多数：`resolve("bot://")` 的结果不以 `bots://` 开头时，`load` 直接交 `[]`（不读盘、不带说明），拦截直接交回 `next` 的结果（不看 `details`）。普通会话的代价因此只有每次建立、压缩时一次 `resolve` 与一次空片的写入，每次工具调用一次 `resolve` 与前缀比较。
- `collect(files, root, signal, report): Promise<Collected>`：只在 `root` 以 `bots://` 开头时调。
  - `files.list(root)` 失败（挂载点 `not-found`、`unknown-scheme`、`root-gone`、`io-failed`、`cancelled`）→ 抛出（开场保持上一份）。
  - 人设：`readPath(<root>/persona.md)`：`not-found` → 没有人设；别的失败 → 抛出；成功后 `stat` 取大小、按额度读开头。
  - `memory/`：`list` 得 `not-found` → 没有常驻文件；按码元序一层层列，跳过 `.` 开头，计目录项到 1,000 停并记 `memory-scan-truncated`；`file` 且 `.md`（不分大小写）→ 候选；`directory` → 进去；`link` → `readPath`：文件且名字是 `.md` → 候选，目录 → 不进去，失败 → `memory-unreadable`。子目录列不出来 → `memory-unreadable`、跳过。
  - 候选：`readPath` 拿本机路径与真实路径，按真实路径去重；打开读开头 8 KiB，`splitFrontmatter` + `yaml.parse`；frontmatter 不在 8 KiB 内结束或不是映射 → `memory-frontmatter-invalid`、不常驻；`alwaysLoad === true` → 常驻，正文大小 = 文件大小 − frontmatter 字节。读失败 → `memory-unreadable`。
- `render(collected, budgets)`：说明、`<persona source="bot://persona.md">`、每个 `<memory source="bot://memory/…">`；正文按 UTF-8 累计到 32 KiB（截在完整字符上，截断函数照 `agent/backend/builtin/profiles/rules.ts:20-26` 的 `truncateUtf8`，复制一份或抽到共用小模块，看实现时哪边干净），标签合计到 8 KiB，末行地址到 2 KiB 加“另有 N 份”。正文只读到剩余额度为止。
- `memoryOpening(deps) = opening({id: MEMORY_EXTENSION, load: async ({resources, signal}) => { const root = resources.resolve("bot://"); return root.startsWith("bots://") ? render(await collect(deps.files, root, signal, deps.report)) : []; }})`。
- `memoryLimit(deps)`：扩展 `nbook.bots.memory-limit`，`onFailure: {tool: "ignore"}`，只有 `intercept.tool`：`const result = await next(call)`；先看 `result.details.files` 有没有 `status: "written"`、地址是 `<root>/persona.md` 或在 `<root>/memory/` 下的，没有就原样交回（不读盘）；有就用 `ctx.signal` 跑 `collect`（只要大小，不读正文），超了就交回 `{...result, text: result.text + 提示}`；`collect` 抛错时交回原结果。嵌套调用同样加（Spec 输出 8）。
- 扩展的装配（决定 5a）：两者经 `agent.extensions` 贡献，声明是 `{}`（不写 `install`、不写 `tags`：带了标签，Profile 的 `{exclude: [...]}` 就能排掉它们），`plugin.ts` 入口贡献加两条声明、返回值加 `[EXTENSIONS_POINT]` 的实现；两个 id 导出成常量（`MEMORY_EXTENSION`、`MEMORY_LIMIT_EXTENSION`，放 `bots/shared/contracts.ts`，S6 判 `extensions-excluded` 要用）。岗位 Profile 不动：不加 `referencedExtensions`，`version` 不升（它的装配哈希会因为多了两个自动扩展而变，那是插件变化，不是 Profile 变化）。`nbook.bots` 的服务端入口是 `onStartup` 激活（`plugin.ts:46`），每个会话打开前扩展已经交到内核。
- 已有会话的装配变化：装上这一版后，每个已有会话第一次打开时多一条 `profileChanged`（`code-updated`），开着的随插件发布重新装配一次（`session.ts:699-705`、`:960-990`）。这是任何插件加自动扩展都会有的事，不另处理；Spec 的已知限制写明。
- `profile.ts` 文件头注释（`:1-3`）去掉“归 t09”，改写成人设与记忆由 `nbook.bots` 的两个自动扩展放进来、不在岗位 Profile 里。
- `nb-markdown/src/language/index.ts:19` 加导出 `splitFrontmatter` 与 `SourceSplit`。

### S5：界面与命令

- `files/shared/contracts.ts` 的 `SCHEME_TITLES`（`:600-605`）加 `bots: {"zh-CN": "Bot", "en-US": "Bots"}`。
- `explorer/web/commands.ts:94`：`reveal` 的 `address` 改用 `ADDRESS_PATTERN`（`files/shared/resource.ts:58`）；开工先核实 `controller.reveal`（`controller.ts:849-857`）的 `parentAddress` 对挂载方案的根（`bots://`、`bots://lyra`）给出与树行 id 一致的祖先。
- e2e 见“测试分工”。

### S6：bot 必须能用它的 Profile（`nb-harness/src/kit/sessions/`、`agent/`、`bots/backend/`，决定 5b）

- 主对话不换 Profile：
  - `nb-harness/src/kit/sessions/table.ts:54-56`：按会话头拒绝的那组加 `changeProfile`，名字跟着改成 `REFUSABLE_COMMANDS`、`RefusableCommand`（不再只是“改写历史”；导出处 `kit/sessions/index.ts:6-7` 一起改，仓库里别的使用方只有 `remote.ts:164` 的注释）；`:339-341` 的注释同改。
  - `agent/shared/remote.ts:162-168`：`OWNED_REFUSED` 与 `OwnedRefused` 加 `changeProfile`。远程合同不升版本：浏览器里没有调 `changeProfile` 的地方（见“依赖的机制”），旧窗口收不到这个码，与 `:386-392` 写的“旧窗口不调的指令不升”同一个理由；那段注释补一句。`agent.ts:343` 的 `refuse` 不用改（对任何有归属的会话都交 `owned-session`）。
- 目录通知：`agent/shared/contracts.ts` 的 `AgentService` 与 `AgentRuntimeService` 加 `onProfilesChanged(listener: () => void): () => void`；`agent/backend/agent.ts` 的服务接 `catalogListeners`（`:187-190`），逐个调、每个包 `try`，抛错写诊断 `agent.catalog-listener-failed`（不吞：写诊断后接着调下一个）；门面（`:601-676`）照 `subscribe` 的写法登记进 `subscriptions`，作废时一起取消。
- `bots/shared/contracts.ts`：
  - `MainState` 与 schema 加 `{state: "unavailable", code, profile, problem?}`，`code` 是 `unknown-profile`、`profile-unavailable`、`profile-invalid`、`extensions-excluded` 四个字面量；`problem` 的 schema 只要求 `{code: string}`、允许别的键（形状归 `nbook.agent` 的 `ProfileProblem`）。
  - `ensureMain` 的错误表加 `bot-unavailable`（详情就是上面的 `{code, profile, problem?}`）；版本在 t21 的 4 上加一（5），版本注释补一句。
  - 导出 `MEMORY_EXTENSION`（S4 已加）。
- `bots/backend/main.ts`（`MainConversations`）：
  - 选项加 `profiles: () => readonly ProfileEntry[]`（`agent.profiles()`）与 `released?: (bot) => void`（放掉持有时停数未读）。
  - `#ensure` 第一步 `#availability(bot)`：目录里没有这个 key → `unknown-profile`；`status === "unavailable"` → `profile-unavailable`（带 `problem`）；`ok`、`error` 算能用。不可用：已持有就放掉（从 `#holds` 摘掉、`release()`、调 `released`），`#set` 成 `unavailable`，交 `{ok: false, code: "bot-unavailable", detail}`；不读会话头。
  - 建：`create` 得 `unknown-profile`、`profile-invalid` 时按同名的 `code` 记不可用（不是 `failed`）。
  - 持有之后：这次实际打开（`opened !== null`）或刚建出来的，读一次快照（与 `#measured` 合成一次读）：`readOnly.code` 是 `unknown-profile` → `unknown-profile`，`tools-missing` → `profile-unavailable`，`dependency-missing` → `profile-invalid`；`extensions` 里没有 `MEMORY_EXTENSION` → `extensions-excluded`；命中就放掉这次的持有、记不可用。快照读不到时照现在的样子算持有成功（只少这次检查，下一次重判再看）。复用已开的会话不查（Spec 的已知限制：此刻的只读可能是内核正在重新装配的中间状态，见“不做与风险”）。
  - `create: false` 得 `session-not-found` 时：之前是 `unavailable` 的改记 `none`（现在是直接交回、不改状态，`:100`）。
  - `#set` 的“没变就不推”按整个状态比（现在只比 `state` 与 `failed` 的 `code`，`:159-164`），`unavailable` 的 `code`、`problem` 变了也要推。
- `bots/backend/bots.ts`：选项加 `onProfilesChanged`；`#run` 在 `#markLoaded()` 之前订阅（订阅之后的变化都排在各 bot 的链上，初次那一轮与它们不冲突），回调对每个 bot 调 `main.ensure(bot, {create: false})`，吞掉 `BotsStopping`、别的错误写诊断；`stop()` 先退订。
- `bots/backend/unread.ts`：加 `pause(botId)`：取消订阅、留着已数的 `seqs` 与 `last`；`track` 遇到停着的，重新订阅并从“看到”之后补数（补完之前 `unread` 为 null，同输出 7）。
- `bots/backend/plugin.ts`：把 `agent.profiles`、`unread.pause`、`agent.onProfilesChanged` 接进去；远程 `ensureMain` 映射 `bot-unavailable`。
- 不变量：可用与否每次现判（目录、这次建或打开的结果），不存；目录的状态由 `nbook.agent` 算，`nbook.bots` 不另判工具与扩展；主对话的 Profile 只有建它时的那一个。
- 要改的现有用例：
  - `bots/bots.test.ts`“主对话输出 1、4：主对话的 Profile 取自 bot 记录；之后那个 Profile 解析不到时，后台照样持有，会话以只读打开”（master `:153-175`，t21 分支 `:180-202`）：前半（Profile 取自记录）留下，后半改成主对话验收 7 的断言（`unavailable{code: "unknown-profile"}`、没有 `bots.main-opened`、`ensureMain` 得 `bot-unavailable`），测试名改成新编号。
  - `bots/backend/main.test.ts` 的假 `AgentService`（`:50-67`）补 `profiles()` 与快照的 `readOnly`、`extensions`；已有用例的断言不变（`calls` 不记 `profiles`）。
  - nb-harness `kit/sessions/table.test.ts:353-361` 加 `changeProfile` 一条（改名跟着改导入）；`agent/sessions.test.ts:432-456`（验收 6）加远程与归属插件自己视图上的 `changeProfile`。
  - 别处没有依赖“主对话能换 Profile”的代码或用例：`changeProfile` 的现有测试（`agent/builtin-profiles.test.ts:639`、`eval.test.ts:585`、`resources.test.ts:215`、nb-harness 的 `tree.test.ts`、`host.test.ts`、`interaction.test.ts`）用的都是没有归属的会话；t21 分支在 `bots/` 与 `e2e/` 里没有用到 `changeProfile`。

### S7：不可用的显示（`agent/web/`、`bots/web/`，决定 5b）

- `agent/shared/contracts.ts` 的 `OwnerContact` 加 `readonly unavailable: string | null`（必填：漏写的联系人在类型检查里报出来）；Lab 夹具 `agent/web/lab/DeskCompanionFixture.vue:21` 与用到联系人的测试补 `unavailable: null`，夹具加一个 `unavailable` 场景。
- `agent/web/contact-opener.ts`：`PendingStep` 加 `"unavailable"`。选中的联系人带 `unavailable` 时：宿主正开着它的会话就 `detach()`，盖层是这段原因与“重试”（调 `open`，失败照 `failed`）；`unavailable` 变回 null、盖层仍是它的 `unavailable` 时自己调一次 `open`。`failed` 的盖层不因联系人变化自己重试。
- `agent/web/session-host.ts`：加 `detach()`：退订当前会话、`sessionId` 变 null；不动恢复用的“最近的会话”记录（`SessionHost` 现在只有 `restore`、`open`、`create`，`:300-345`）。消息视图（`messages-model.ts`）与书房（`DeskCompanion.vue`）的盖层复用 `failed` 的那一个，只换文字。
- `bots/web/plugin.ts:42` 的联系人映射加 `unavailable`：`item.main.state === "unavailable"` 时按 view 输出 7 的表出文字，`profile-unavailable` 的原因用 `agent/web/profile-view.ts` 新导出的 `profileProblemText(problem, text)`（从 `problemNotice` 拆出只算 `text` 的那段，Profile 页照用它）；文案键进 `nbook.bots` 的浏览器文案（加键前查同名分组）。
- “Bot”页（t21 的组件）`ensureMain` 失败的原因加 `bot-unavailable` 一种，用同一个文字函数；t21 合入之后才有这个组件，所以 S7 的起点要含 t21。

### 低风险决定（按现有模式定，不问）

- frontmatter 键 `alwaysLoad: true`（w00050 的实验记忆已在用）；提案决策记录第一稿已追加。
- `memory/` 不加 `ensure`：处理方向定的是建 bot 时补建、删掉后的第一次写询问记已知限制；`ensure` 还会让资源管理器在 `memory/` 上显示一定失败的改名与删除（`explorer/web/tree/rows.ts` 的菜单只看 `focus`）。
- `bots://` 排在 Agent 组末尾（`order: 4`），不标当前对话：第一版只有一个 bot。
- 旧主对话不在打开时补取快照：开发者现有的 `bot-lyra` 打一次 `/reload` 即可（交付说明与 memory 的已知限制）。
- 服务端插件占用 `bot-<id>` 不另挡：同进程插件受信任，第三方入口代码还不能装载（omp 6）；Spec 已知限制写实。
- 声明 `pluginExtensions: "none"` 的 Profile 装不进两个扩展：按 bot 不可用处理（`extensions-excluded`），不改内核去强装。依据决定 5 的字面“所以都有人设和记忆”：能用的 bot 都有人设；这种 Profile 在仓库里还没有（只有 `session-title.ts:40` 按标签排除）。
- 不可用的原因写 Profile 的 key，不另取名字：bot 服务的状态里只有 key，名字要再读一次目录；只在出错时出现。
- 主对话拒绝 `changeProfile` 不升远程合同的版本（理由见 S6）；`nbook.bots/bots` 因为 `list()` 的形状变了要升。

## 4. Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/bots/memory.md` | 第二稿整篇替换（planned）：输出 2 的表（浏览器也只写两项、段名规则）、输出 4（规则优先、目录已在）、输出 5（自动扩展、不带标签、只在 `bot://` 可用的会话起作用、fork）、输出 6（链接、预算）、输出 7（标签与末行上限）、输出 8（含代码里调用的、失败不改结果）、输出 9（目录读不到时抛出）、输出 10（书房）、时序与寿命、信任边界、不承诺（不靠 Profile、`"none"` 的 Profile 不能给 bot 用）、已知限制（普通会话的代价、已有会话多一条 `profileChanged`）、验收 1–6 |
| `docs/specs/bots/main-conversation.md` | 输出 4 标“planned：删除，由输出 10 取代”；新输出 10（判定表、放掉持有、重判、不换 Profile）；输出 1、2、3、5 的 planned 句；术语、依赖、不承诺与三条已知限制；状态转换、时序与寿命两条；失败码 `bot-unavailable`；边界；验收 7；证据 |
| `docs/specs/bots/view.md` | 输出 2 的 `unavailable`、输出 3 的 planned 句、新输出 7（原因文字表）、失败表一行、验收 6、Smoke 行、证据 |
| `docs/specs/agent/sessions.md` | 输出 26 的 planned 句（`changeProfile` 得 `owned-session`）、`agentKey` 一行与新输出 33（`onProfilesChanged`）、失败表 `owned-session` 一行、验收 6 的 planned 句、证据 |
| `docs/specs/agent/conversation.md` | 输出 53：联系人的 `unavailable` 与聊天区的盖层、自己恢复（planned）；证据加一行 |
| `docs/specs/agent/resources.md` | 声明形状加 `name`、输出 22 改写（两端、激活时算一次、`no-owner-root` 的范围、方案不在时 `unknown-scheme`、同名由测试守住）、失败表、验收 12、实现合同一句与一条不变量 |
| `docs/specs/agent/permissions.md` | 输出 26 的表加“新子目录”一行、说明段补“父目录不在不算、规则先判”；验收 19 |
| `docs/specs/workspace/resources.md` | 挂载方案一节：写还不存在的文件按最近已在的上级目录（planned）、列出时链接的三种情形（补写现状）；验收 24（planned） |
| `docs/specs/workbench/files-explorer.md` | `reveal` 收挂载方案的地址（planned）；验收 38 加头像删不掉、`reveal` 定位记忆目录 |
| `docs/specs/bots/bots.md` | 输出 3 的 planned 句（人设与记忆不靠岗位 Profile 带）、输出 5 与验收 1（没有种子时建空的 `memory/`，planned）、输出 6 的 planned 句（bot 必须能用它的 Profile）、输出 7 的版本 5、输出 17 的 `bot-unavailable`、输出 18 的地址去掉末尾 `/`、边界的版本、证据 |
| `docs/proposals/neurobot.md` | 决策记录追加两行：常驻记忆照旧不问的信任边界（开发者 2026-12-01），浏览器经 `bots://` 也只写人设与记忆、头像只经“Bot”页；bot 必须绑定一个 Profile（开发者 2026-12-01：不论哪个 Profile 都有人设与记忆，Profile 不能用时 bot 不可用、主对话不换 Profile） |
| 代码注释 | `files/backend/mounted.ts` 的 `realPathFor` 注释；`bots/backend/profile.ts` 文件头；`agent/backend/resources.ts` 文件头补“归属插件的单数地址”；`bots/backend/main.ts` 文件头补“可用与否每次现判、只在实际打开时看快照”；nb-harness `kit/sessions/table.ts` 改名处的注释；`agent/shared/remote.ts` 的版本注释 |

## 5. 切片

| 片 | 内容 | 风险与审查 | 提交边界与自跑验证 |
|---|---|---|---|
| S1 | 挂载方案写新文件按最近已在的上级目录授权（`mounted.ts`） | 高：所有挂载方案的写授权；完成即派 Opus 审，omp 与 S2、S3 合成一个提交范围 | `bun test packages/neuro-book/src/plugins/files/schemes.test.ts packages/neuro-book/src/plugins/agent/resources.test.ts`；typecheck |
| S2 | `agent.ownerRoots`、改写、布局、七处接线、浏览器 `globalOf` | 高：资源地址与审批的自有目录 | `bun test packages/neuro-book/src/plugins/agent/resources.test.ts packages/neuro-book/src/plugins/agent/permissions.test.ts packages/neuro-book/src/plugins/agent/session-host.test.ts`；typecheck |
| S3 | `bots://` 方案与授权、`bot` 的登记、`createBot` 建 `memory/`、`onRecordsChanged`、插件接线 | 高：写授权（安全边界）；S1–S3 合成一个提交范围交一次 omp | `bun test packages/neuro-book/src/plugins/bots/ packages/neuro-book/src/plugins/files/schemes.test.ts`；`bun run test:affected --since master`（`server.test.ts` 的插件名单）；typecheck |
| S4 | 常驻注入与超出提示、扩展装配、`splitFrontmatter` 导出 | 中：Sonnet 后端审查 | `bun test packages/neuro-book/src/plugins/bots/`；`bun run --cwd packages/nb-markdown typecheck`；typecheck |
| S5 | `SCHEME_TITLES`、`reveal` 的参数、界面验收与 e2e | 低到中：Sonnet 前端审查；e2e 交 Sonnet coder | `bun run test:affected --since master`；e2e 见“验证” |
| S6 | 主对话不换 Profile（句柄表、远程合同）、`agentKey.onProfilesChanged`、bot 不可用（`main.ts`、`bots.ts`、`unread.ts`、合同版本 5） | 高：改已实现的持有时序与跨插件的服务接口；Opus 先审，omp 与 S4 合成一个提交范围 | `bun test packages/nb-harness/src/kit/sessions/ packages/neuro-book/src/plugins/bots/ packages/neuro-book/src/plugins/agent/sessions.test.ts packages/neuro-book/src/plugins/agent/agent.test.ts`；`bun run --cwd packages/nb-harness typecheck`；typecheck |
| S7 | 联系人的 `unavailable`、聊天区的盖层与自己恢复、“Bot”页的原因、`profileProblemText` | 中：Sonnet 前端审查 | `bun run test:affected --since master`；`messages-model.test.ts`、`owner-providers.test.ts`、`DeskCompanion.dom.test.ts` |

- 顺序与先后：
  - S1 只改 `files/backend/mounted.ts`，S2 只改 `agent/`，两片不碰 `bots/`，随时可开、可并行写。
  - S3 依赖 S2 的贡献点；起点必须已含 t21 改 `bots/backend` 的切片（`9227be913`..`cf1e9daa1` 与 t21 S4 对 `bots.ts` 的修正），以 t21 合入 master 为准，开工时用 `git merge-base --is-ancestor` 核对，不只看 Task 状态。t21 不带 S6 先合入（它的 S4 已定不渲染这一组）。
  - S4 依赖 S2（`resolve("bot://")`）与 S3（方案）；t22 已在 master，`/reload`、`/clear` 的用例直接写。
  - S5 的 `reveal` 改动可以随 S3 一起或之后做；t21 S6 等 t09 的 S3、S5 合入 master 后开。两边都不等对方的未完成部分，没有互等。
  - S6 在 S4 之后（`extensions-excluded` 要 S4 的扩展；用例要人设进开场）；它改 `bots/shared/contracts.ts` 的版本，起点同 S3 要含 t21（版本 4）。S6 的 nb-harness 与 `agent/` 部分不碰 `bots/`，可以先写。
  - S7 在 S6 之后，起点要含 t21 的“Bot”页组件；可与 S5 并行（S5 只碰 `files/`、`explorer/` 与 e2e）。
- 每片提交后跑本片的验证，审查意见处理完再进下一片。S1–S3 的 omp 在后台审时可以开 S4：S4 只改 `memory.ts`、`profile.ts`（注释）、`bots/shared/contracts.ts`（两个扩展 id）、nb-markdown；它在 `bots/backend/plugin.ts` 的两处（扩展的贡献声明与实现表）放在 S1–S3 的审查修正提交之后再做。

## 6. 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| workspace.resources 挂载方案的新句、验收 24 | S1 `files/schemes.test.ts`（真实链接：`sessions://` 经指回挂载点根的目录链接写新文件、带建上级目录的写、经链接指回 `home/attachments/`；`profiles://`、`temps://` 同两例；原有根外链接用例保留） |
| agent.resources 输出 22、验收 12；失败码 `no-owner-root` | S2 `agent/resources.test.ts` 新 describe（真实插件宿主；测试插件 `nbook.test-boxes` 在描述顶层登记 `name: "box"`；入口激活失败的一例；两个插件同名；保留名；第三方）；`owner-roots.test.ts` 纯函数；“内置插件的单数名与方案名不相交”放在启动全部内置插件的宿主测试里（`server.test.ts` 或同类） |
| agent.resources 输出 21、agent.conversation 输出 58 的 planned 句 | S2 `agent/session-host.test.ts`（真实内核与本机端点，声明来自真实的描述，不替换 `openAddress` 之外的东西）：归属会话里点 `box://a.md` 打开全局地址，归属未知时原样 |
| agent.permissions 输出 26 的表末四行、验收 19 | S2+S3 `agent/permissions.test.ts`（真实内核、真实 `write` 与 `shell`，断言 `toolStarted.approval` 与 `plan` 下的闸门；审批向导预览一例）；S2 先用测试方案，S3 补一条真实 `nbook.bots` 的 |
| bots.memory 输出 1、2、3 | S3 `bots/backend/scheme.test.ts`（授权表逐行：主对话、子代理、浏览器、服务端插件；`.created.json`、`.CREATED.JSON`、`.CREATE~1.JSO`；头像的删除、改名、新建；经真实 Files 的链接）；`bots.test.ts`：根只在建 bot、改名时推 `changed`，未读变化不推 |
| bots.memory 输出 4 | `bots.test.ts` 验收 1 的审批部分（真实 bot、`ask` 与 `plan`、无规则与有规则、新子目录） |
| bots.memory 输出 5、6、7、9 | S4 `bots/backend/memory.test.ts`（真实 Files 场景 `files/testing/scene.ts`：顺序、跳过 `.`、`.md` 大小写、1,000 项上限、三项预算、截断与末行、链接三种与去重、读不到与 frontmatter 坏、8 KiB 内没结束、挂载点读不到时抛出）；`bots.test.ts` 验收 1、3、4（请求里的开场） |
| bots.memory 输出 8 | S4 `bots.test.ts` 验收 3（真实内置 `edit`、`eval` 里的 `write`；注入时钟让重算超时，结果仍是成功） |
| bots.memory 验收 2 | S4 `bots.test.ts`：手动 `compact`、重开、`fork`、`/reload`、`/clear`、挂载点暂时读不到时压缩 |
| bots.memory 验收 1 的子代理部分 | `bots.test.ts`：先照 `bots/backend/profile.ts:17-21` 的说明在设置里开子代理白名单，再派子代理 |
| bots.bots 输出 5 与验收 1 的 planned 句 | S3 `bots.test.ts:114` 那条断言改成含 `memory` |
| bots.bots 输出 3 的 planned 句 | `bots.test.ts` 验收 1（岗位 Profile 的开场） |
| bots.memory 输出 10；files-explorer 验收 38 | S5 `explorer/mounted.test.ts` 加一例（真实服务端与 `bots://`）；`e2e/files-explorer.e2e.ts` |
| files-explorer 的 `reveal` 句 | S5 `explorer` 的命令测试加挂载方案地址一例；验收 38 的 e2e |
| bots.memory 验收 5 | S5 `e2e/bots-chat.e2e.ts`（绑定作品的窗口；改动标签与回复正文里的 `bot://` 链接各一次） |
| bots.memory 输出 5 的“自动装上、不带标签”与验收 6 | S4 `bots.test.ts`（测试插件交一个没有 `referencedExtensions`、带排除标签的 Profile，改 bot 记录指向它；同进程主创会话的请求体与写入结果对照） |
| bots.main-conversation 输出 1、2、3 的 planned 句，输出 10 的判定与放掉 | S6 `bots/backend/main.test.ts`（假 `AgentService`：目录四种状态、建时两种码、实际打开后三种只读与缺扩展、复用时不查、已持有变不可用时放掉并调 `released`、`create: false` 回到 `none`、状态比较） |
| bots.main-conversation 输出 10 的重判、验收 7；bots.bots 输出 7 的版本 5 | S6 `bots.test.ts`（真实 `nbook.agent` 与用户级 Profile 的文件：写、删、放回，`list()` 与 `botsChanged`；`pluginExtensions: "none"` 的 `user.bare`）；`bots/backend/service.test.ts`（订阅在 `#markLoaded` 之前、停止时退订） |
| bots.main-conversation 输出 5 与 agent.sessions 输出 26 的 planned 句、验收 6 | S6 nb-harness `kit/sessions/table.test.ts`；`agent/sessions.test.ts` 验收 6；`bots.test.ts` 验收 7 里的两次 `changeProfile` |
| agent.sessions 输出 33 | S6 `agent/agent.test.ts`（真实目录：发布、撤回一个 Profile 时调监听、调用时 `profiles()` 已变；一个监听抛错时别的照调；门面作废后不再调） |
| bots.view 输出 2、3、7 的 planned 句，agent.conversation 输出 53 的 planned 句，bots.view 验收 6 的聊天区那半 | S7 `agent/messages-model.test.ts`（盖层、`detach`、变回可用时自己 `open`、`failed` 不自己重试）、`owner-providers.test.ts`（联系人映射）、`DeskCompanion.dom.test.ts`（书房同一盖层）；`bots` 的浏览器入口测试（四种原因文字） |
| bots.bots 输出 17 的 planned 句 | S7 “Bot”页组件的 dom 测试（t21 的测试文件）加 `bot-unavailable` 一例 |

## 7. 验证

- 每片：本片列出的单测与 typecheck；S4 起加 `bun run --cwd packages/nb-markdown typecheck`。
- 合入前：`bun run test:affected --since master`；`bun run docs:check`；`cat /proc/loadavg` 之后跑 e2e。
- e2e，开工前在起点上各跑一遍记作基线：
  - 合入前跑一次：`e2e/files-explorer.e2e.ts`、`e2e/bots-chat.e2e.ts`、`e2e/agent-conversation.e2e.ts`（3 个文件，不需 `NB_E2E_WIDE`）。
  - 实施中只重跑改动覆盖的：S5 改了根或 `reveal` 就跑 `files-explorer.e2e.ts`；S2 改 `globalOf` 就跑 `agent-conversation.e2e.ts`；S6、S7 改了持有或 `contact-opener` 就跑 `bots-chat.e2e.ts`（能用的 bot 行为不变的回归）。
  - 加根之前先搜 e2e 里写死根顺序、组首（`data-explorer-group-start`）与按文字定位“星璃”“Bot”的地方一起改（`files-explorer.e2e.ts` 的验收 30 按根的顺序断言）。
- 变异检查（提交后做）：S1 去掉“向上找已在的上级目录”；授权表去掉“只看会话 id”的一支、去掉“不代表会话的调用方也只写两项”、`.created.json` 改回 `toLowerCase`；`ownLayoutOf` 不判 `owner.plugin`；七处接线任意一处传空表（类型上做不到时跳过）；截断去掉“人设在最前”；拦截去掉 `onFailure`、不判 `status: "written"`；`collect` 把挂载点读不到当“没有”；`watchRoot` 接回 `changed`；两个扩展的声明加一个标签（验收 6 的排除标签那例应失败）；`load` 在普通会话里不提前交 `[]`（普通会话的请求体对照应失败）；`#availability` 把 `error` 当不可用；持有之后不查快照；建时的 `profile-invalid` 记成 `failed`；已持有变不可用时不放掉；`bots.ts` 不订阅目录；`changeProfile` 从拒绝的那组拿掉；门面作废时不取消目录监听；`contact-opener` 在 `unavailable` 变回 null 时不自己 `open`。各应有用例失败。
- 真实页面：交付前在开发服务（`nbdev dev start`）上：资源管理器打开“Bot”→“星璃”→`persona.md` 改一句保存；在 bot 的对话里 `/reload` 再问一句，确认开场带上；让 bot 写一条记忆，点改动标签在编辑器里打开；删一个头像文件，看到失败通知。
- 真实页面（S7）：开发服务上把一个用户级 Profile 的文件放进状态根、手工把开发服务状态根里 bot 记录的 `profile` 改成它（停服务改、改完再起），在消息视图里看盖层文字；删掉、放回文件，看盖层与主对话的切换。做完把记录改回 `nbook.bots.companion`。
- 未验证边界：Windows 上的 8.3 短名与大小写不敏感卷（`.created.json` 的别名按 `ambiguousSegmentName` 拒绝，从代码推断）；`shell` 写记忆后的快照（已知限制，不测）；目录通知与内核重新装配的先后：`profiles.ts:52-53` 先通知内核再通知目录监听者，但内核的重新装配是异步的，复用已开的主对话时快照可能还是只读的中间状态（从代码推断，S6 开工先用真实内核跑一个探针：撤回再发布同一个 Profile，记下监听回调里与之后快照的 `readOnly`），所以 S6 只在实际打开时看快照。

## 8. 测试分工

S5 的 e2e 交 Sonnet coder，在自己的 worktree（从 Work 分支开）只改 `e2e/` 与辅助函数。约定（都是现有属性，不新增）：

- 资源管理器：根行 `data-explorer-row="bots://"`、挂载点 `data-explorer-row="bots://lyra"`、`data-explorer-label` 写“Bot”“星璃”；组首 `data-explorer-group-start` 仍在会话根上；“Bot”根没有 `data-explorer-readonly`。
- 编辑器：标签与保存沿用 `files-explorer.e2e.ts` 现有的辅助函数。
- 对话：改动标签沿用 `agent-conversation.e2e.ts` 里打开改动标签的辅助函数；开场内容经 e2e 的本机假端点读请求体（`bots-chat.e2e.ts` 已有的取法）。

分一段派：S4 合入 Work 分支后派，写 files-explorer 验收 38 与 memory 验收 5，跑这两个文件并按“产品缺陷、用例写错、环境”归类交回。

## 9. 不做与风险

- 不做：日记、记忆评测、从预设重置记忆、新的检索工具、换 Profile 后重取开场（t26）、按会话标出当前 bot；给已有的 bot 补建 `memory/`（不在业务代码里写迁移）；拦截接口加调用层级（改内核公开 API）；`/reload` 读不到时界面另写“仍用上一次”（t22 的合同）。
- **挂载授权的残余**：授权与提交之间链接被换掉不在保证之内（本机进程可信）；S1 只修“目标还不存在”这一条，提交仍自己解析路径。
- **`user://bots/…` 的别名**（到 t27 的迁移搬走 bot 目录为止一直在）：同一批文件经 `user://` 也能读写，不经 `bots://` 的写授权（memory.md 的已知限制）。后果与兜底：
  - 任何 Agent 会话都能经 `user://bots/<bot id>/` 写别的 bot 的人设、记忆、头像与 `.created.json`，但 `user://` 的写一律按询问算，只有 `yolo` 下不问（agent/permissions 输出 7）；别名不是本 Task 引入的。
  - 两个地址的保存锁不同（`<状态根>/locks/user-files` 与 `locks/schemes/…`，`files/backend/plugin.ts:209-210`），同时从两处按同一基线保存可能后写覆盖先写；不为过渡期改 rooted 原语的锁键。
  - 模型只看到 `bot://`、`bots://`；主对话自己写成 `user://bots/<id>/memory/…` 时照 `user://` 问，用户看得到。
  - 资源管理器里出现两次。不在 `user://` 里藏 `bots`。
  - 搬走的时机与代价归 t27（v0.15.0 到 v0.18.0 都带着旧位置发出）。本 Task 守住：容器路径只在 `bots/backend/plugin.ts` 拼一次，`BotService`、头像路由与 `botsScheme` 都用这个 `root`。
- **t21 并行**：见“切片”的先后；t21 先不带 S6 合入，S6 等 t09 的 S3、S5。
- **两个扩展装进每个会话**（决定 5a）：普通会话每次建立与压缩多一次 `resolve` 与一次空片写入，每次工具调用多一次 `resolve` 与前缀比较；装上这一版后每个已有会话下次打开多一条 `profileChanged`。都写进 memory 的已知限制；S4 的用例对照普通会话的请求体与写入结果，确认没有别的可见差别。
- **bot 不可用的残余**（决定 5b，main-conversation 的已知限制）：不可用之后会话还没空闲关闭（30 秒）Profile 就回来时复用的是旧句柄：内核能自己恢复的照常，打开时就解析不到、缺工具的会持有成只读，到会话关闭后下一次 `ensureMain` 才好；目录不变而解析从失败变成功时等下一次目录变化或 `ensureMain`。不为这两种窄情形加定时重试。
- **已改过 Profile 的旧主对话**：这个版本之前经 `changeProfile` 换过的，打开后照日志用换后的 Profile，能不能用按记录里的判（已知限制）。开发者本机的 `bot-lyra` 没有换过（交付前用 `header` 与日志里最后一条 `profileChanged` 核对，写进交付说明）。
- **t21 并行（S6、S7）**：S6 把 `nbook.bots/bots` 从 t21 的版本 4 升到 5；S7 改 t21 的“Bot”页组件。两片的起点都要含 t21，开工时用 `git merge-base --is-ancestor` 核对。
- **审批模型看到的路径**：`auto` 下写 `bot://persona.md` 交审批模型，模型看到的是展开前的 `bot://`，与 `session://` 一样，不另处理。
- **外部内容进常驻记忆**：提案第 13 小节的已知风险，开发者 2026-12-01 定照旧不问，Spec 的信任边界写明。
- **观察（范围外）**：岗位 Profile 没有装规则文件的开场（`user://AGENTS.md`，主创有，`agent/backend/builtin/profiles/index.ts:27`）。要不要让 bot 也读另议。
- 回滚：`nbook.bots` 撤掉方案、登记与两个扩展即回到现状；S1 单独回滚不影响别的片（回到“新文件只按字面授权”）；bot 目录里的文件不动。S6 回滚要连远程合同版本一起回（浏览器与服务端同版本发布，不留跨版本的窗口）。
