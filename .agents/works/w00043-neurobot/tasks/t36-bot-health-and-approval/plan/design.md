# t36 设计细节

对应 [plan.md](../plan.md) 第 3 节。每节标题是改动的路径；“已核实”是读过实现、“待核”是开工时第一步要确认的。

## packages/neuro-book/src/plugins/files（S1，P4）

已核实：

- `shared/schemes.ts:98` `AuthorizeResult = true | "permission-denied" | "protected-path" | "not-found"`；`:112` `authorize(caller, mount, operation, path)` 同步、在热路径上，注释要求不抛错。
- `backend/mounted.ts#denial`（约 634 行）拼出 `<地址>[（实际位置…）]：<码>`，约 12 处调用点比较 `!== true`；662 行已有先例：结构性操作被拒时在后面加“（什么，原因）”（`STRUCTURAL_REASONS`）。所以“拒绝文字后面带一句原因”与现有写法一致。
- `bots/backend/scheme.ts:46` `authorizeBots` 三种拒绝：回执文件为 `protected-path`；不是这个 bot 主对话的写入为 `permission-denied`；写 `persona.md` 与 `memory/` 以外为 `permission-denied`。

设计：

- `MountedSchemeSpec` 加可选 `explain?(mount, operation, path, code): string | undefined`；不改 `AuthorizeResult`，12 处调用点不动。`#denial` 在 `code` 之后追加 `explain` 的返回（有则加“（原因）”）。
- `botsScheme` 提供 `explain`，三条文字（措辞实施时与 bots/memory.md 输出 2 的表对齐）：回执文件“系统维护，不能改”；非主对话“只有这个 bot 自己的主对话能写它的目录”；根下其它文件“bot 目录里只能写 persona.md 与 memory/；头像在 Bot 页更换”。
- 工具结果里这句话给模型看；文案是写给模型的短句，不进界面。

不做：别的方案（sessions、projects 等）的原因。它们的拒绝少见，需要时各自加 `explain`，接口已留好。

## packages/nb-harness/src/kit/approval 与 packages/neuro-book/src/plugins/agent/backend（S2，P3）

已核实：

- 内核判定顺序（`kernel/run/tools.ts` 的 `judge`）：参数问题（`argumentProblems`，状态 error，不问）、只读、`host.approve`。`deny` 判定一律成 `denied`，文字 `The call to X was denied (code). <reason>`；批准阶段先判完所有调用再逐条写项。
- `createApprovalHook`（`hook.ts:71-155`）：先取主体（`subjectsOf`，非读调用会先激活提供者），再合并规则、算自己目录、`decide`。没有“批准前检查”。
- `AgentToolImplementation`（`agent/shared/points.ts:143-148`）只有 `create`、`effect?`、`subjects?`；`agent/backend/tools.ts:208` 的 `subjectsOf` 是把实现的 `subjects` 接给钩子的地方。

设计：

- `AgentToolImplementation` 加可选 `precheck?(args): {readonly reason: string} | null`，同步、纯函数、不读盘、不抛错（抛错当“无结论”，写诊断）。
- `ApprovalHookOptions` 加 `precheckOf(tool, args)`，在钩子最前面（取主体之前）调：返回 `{reason}` 时直接 `{verdict: "deny", code: "will-fail", reason}`（`code` 实施时按 `permissions.md` 现有码表对齐，现有码表里没有合适的再新增一个）。规则里的 deny 与这个都是 deny，先后无所谓。
- 只对 `effect !== "read"` 的调用做（只读调用本来不被问）。
- canon：`nbook.canon.write` 与 `revert` 的 `precheck` 用 `shared/book-ref.ts` 的同一个判断函数：`args.project` 没给且这次调用没有“当前书”（bot 主对话没有）时返回“没指明是哪本书：用 project 参数写书名或书的 id”。这是纯参数判断，所以能同步。
  - 待核：`withBook` 现在的失败判断在“没有书”的条件里依赖会话上下文（`no-project` 与 `unknown-project` 两种）。`unknown-project`（给了名字但没有这本书）要查书库，不能在同步检查里判；只做 `no-project`，`unknown-project` 仍是批准后失败，记已知限制（极少）。实施第一步核对 `no-project` 能否只靠参数与上下文里的“当前书”判。
- 界面（已核实 `nb-agent-ui/src/kernel-transcript.ts:287-303` 与 `tool-status.ts`）：`denied` 状态不算出错（`toolCallPhase` 为 done），码不认识时副文字落到“已被规则拒绝”，对用户是误导（他没设过规则）。所以加一个码（暂名 `will-fail`），`callOutcome` 里给它自己的副文字，例如“没有执行：缺少必要的信息”（文案进 `locales/zh-CN.ts` 的 `kernel.tool` 一组）。用户看到一行“没有执行”、没被问；模型收到原因后重试。这符合 research 条目 20 的期望“缺 project 的调用在审批之前就拒绝并让模型重试”。

文件级必败（protected-path、not-found、invalid-address）：不做批准前检查，要它需要文件服务提供“只判定不执行”的干跑接口（预览 `previewApproval` 在批准之后才算，也不查授权，`kit/tools/preview.ts`）。极少发生，记已知限制，写进 permissions.md 的已知限制；S1 保证批准后失败也带原因。

## packages/neuro-book/src/plugins/agent/web 与 packages/nb-agent-ui（S3 的审批卡，P5）

已核实：

- `session-host.ts:233-240` `displayToolName`：先查 `AGENT_TOOL_KEYS`，没有就截最后一个点之后（`nbook.canon.write` → `write`）。`AgentApprovalWizard.vue:46` 的标题把 `tool === "edit" || "write"` 当“修改文件”。所以 canon 的写入与内置 `write` 撞名。
- `showArgs` 把 `argEntries` 一个一个画成一行 JSON（`CodeBlock`）。
- 审批卡第一行是 `cause`（t13，`approval-cause.ts`）。

设计：

- 先改根因：`PendingApprovalView.tool`（`nb-agent-ui/src/types.ts:354`）是显示名，`session-host.ts` 的 `pendingView` 用 `displayToolName` 填它，所以 canon 的写入到了向导里就叫 `write`。给 `PendingApprovalView` 加可选 `toolId`（完整工具 id），`pendingView` 填上；向导按 `toolId` 选标题与参数画法，`tool` 仍给文字用；标题与参数画法由 nb-agent-ui 的工具注册表按完整 id 查（注册表里已有工具渲染器 `ToolRendererEntry` 的结构，实施时核对它能否给审批卡出“标题与一句话”；不能就给它加一个可选的 `approval`，给出 `{title, summary}`）。
- canon 在 `canon/web` 登记 `nbook.canon.write` 的审批概述：标题“修改设定”，一句话由 args 算（`project`、`title`、`edits`：新建几个什么种类的什么、改哪几个字段、删几个），例如“在《雾港》里新建 人物“老陈””；多条编辑合并成“新建 2 个、修改 1 个”；`edits` 太杂时退到“N 项修改”。原始 JSON 折叠到“详情”里，不删。
  - 书名：args 里的 `project` 可能是 id 或书名；卡片展示用服务端已有的书名查询（待核：`canon/web/client.ts` 有没有现成的书名读取）；查不到就原样显示。
- “以后都允许”的范围：待确认 3，默认不改。
- 动效：卡片内容变化沿用审批卡现有的翻页过渡，不另加。

## packages/neuro-book/src/plugins/canon/web（S3 的结果行，P6）

已核实：

- `canon/agent-tools.ts:282` 写入结果 `details: {revision, version, ids}`，文字已有“新建：…”；没有 `details.files`，所以“改了 N 个文件”标签不出现。
- `agent.toolCards`（`agent/shared/tool-card-point.ts`）：声明 `{tool, presentation, title?}`，组件属性 `{call, sessionId}`，只接受内置插件，`feedback` 插件是现成用例。canon 现在没有浏览器端的 `tool-cards` 登记。
- 打开条目的命令 `nbook.canon.open-entry`，参数 `{id}`（`canon/web/commands.ts`，`entry-page.dom.test.ts:196` 里的面包屑用到）；打开回执 `nbook.canon.open-receipt`。

设计：

- `canon/web/tool-cards.ts` 仿 `feedback/web/tool-cards.ts`：为 `nbook.canon.write` 登记 `presentation: "line"`，`title` 为“改了设定”。工具名 `nbook.canon.lookup`、`tree`、`read` 同样各登记一条 `line`，标题“查了设定”（折叠行把“N 次操作”换成人话，条目 21 的第二半）。
- 组件 `CanonWriteLine.vue`：展开内容读 `call.result.details.ids`（临时名 → 条目 id）与文字；每个新建条目一个可点的名字（`nbook.canon.open-entry`）；没有 `ids`（只改字段）时给回执入口（`open-receipt`，参数 `{id: revision}`；待核参数名）。组件失败不能影响会话（接收者已有出错兜底，contributions.md 输出 28）。
- 种类与名字：`ids` 只有 id；名字与种类由组件向 canon 查（`canon/web/client.ts`）；查不到显示 id。
- 待核：`call.result.details` 在前端 `ToolCallView` 里是否保留（feedback 的 ReportIssueLine 用它，已有先例）。

## packages/neuro-book/src/plugins/bots 与 agent（S4，P1、P2）

已核实：

- 快照取在 `sessionCreated`、`compaction`、`reloaded`、`contextCleared`（`memory.ts:465-478`），读不到时抛 `MemoryUnavailable`，内核写 `extensionFailed`、片不变。人设空或缺是“无人设块”（设计）。
- `collect(files, root, signal, report, mode)`（`memory.ts:309`）已有 `"sizes"` 模式，超限提示扩展用它；`render(collected)` 把收集结果画成 `{persona, memory}` 文字。
- `bots/backend/plugin.ts:152` 装两个自动扩展；`memoryContract` 导出 `persona`、`memory` 两个布尔值给岗位 Profile。
- `bots/backend/scheme.ts:67` 的 `watchRoot` 把 bot 记录变动推给文件服务；文件变动事件的订阅方式待核（资源管理器是怎么知道目录变了的）。
- 主对话的会话 id 由 bot id 定（`mainSessionId(botId)`），其它会话是否带 bot 待核。

状态四种（互斥，按严重性取一）：

| 状态 | 判据 | 小条 |
|---|---|---|
| 读不了 | `collect` 抛 `MemoryUnavailable`，或人设读失败 | “人设与记忆没读到”，点击重新读取 |
| frontmatter 坏 | 收集过程中有 `memory-frontmatter-invalid` 的文件 | “有记忆文件没加载”，点击重新读取（点开后列文件） |
| 超上限 | 常驻合计超过 32 KiB（`Collected.total`） | “记忆超出上限，部分没放进去” |
| 已变 | 现读磁盘算出的快照与会话那份不同 | “人设或记忆改过了”，点击重新读取（等于 /reload） |

后三种是用户改了文件后“以为生效”的情形；第一种在取快照时就失败，片不变，所以对话仍在用上一份。点击“重新读取”后若仍是坏的，小条仍在，但文字不变（用户修好文件才会消失）；这是状态驱动，不是一次性的提示。人设为空不算状态（设计上回落到岗位默认）。

设计：

- 后端：`memoryExtension` 在 `take` 里把“这份快照读出时的状态”（四种之一的前三种，加渲染结果的哈希）写进片（`state.health`）；片是进日志的状态，已有会话的片没有这个字段，读成“未知”，小条不出现，不写迁移（开发者偏好）。
  - 取舍：加字段要不要升扩展的 `version`？注释（`memory.ts` exports 一段）说升 `version` 会让所有会话下次打开时各写一条 `code-updated`。导出是纯投影不进日志；片里加字段要进日志，需要核对是否算状态形状变化。备选：不放片，放扩展工厂里的内存表（会话 id → 状态），重启后“未知”，下一次取快照才填上。推荐内存表：不动日志、不升版本；代价是进程重启后在下一次取快照前没有小条。待核：扩展回调的 `ctx` 是否带会话 id。
- 后端接口：bots 插件加远程方法 `memoryHealth({sessionId})`，返回 `{state: "ok" | "stale" | "unreadable" | "frontmatter" | "over-limit", files?: string[]}`；`stale` 由“现读（`collect(..., "snapshot")` 加 `render`）的哈希与记下的哈希不同”得出。只读，不写诊断。
- 浏览器：`bots/web` 贡献 `agent.statusItems`：`nbook.bots.memory-health`，`side: "left"`，`defaultVisible: true`，标题“人设与记忆状态”（设置页的说明）。组件读 ctx 的会话 id，在“打开、一轮结束、bot 目录文件变动（去抖 500 毫秒）”时调 `memoryHealth`；状态为 ok 或未知时不渲染任何东西。
- 动效：出现与消失用状态栏现有的项过渡；状态变化时项的文字交叉淡入，不跳。不写解释性文字，只写状态本身。
- 点击：执行宿主的 `reload`（`session-host.ts:1711` `contextCommand("reload")`）；组件通过 ctx 上的命令入口触发（待核 `AgentConversationContext` 有没有执行命令的入口；没有则走 `agent` 插件已有的命令 id）。
- 非 bot 会话：组件按会话没有 bot 对应时不渲染。

不做：保存人设时的编辑器提示（条目 12 提的另一路）。小条已经覆盖，再加编辑器一路是两处各一份。
