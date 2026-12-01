# t22 计划：`/reload` 重取开场与 bot 的 `/clear`

## Context

开发者 2026-11-30 定（见 [README](README.md) 的“目标与范围”）：`/reload` 所有会话都能用，重新取开场快照（规则文件一类，bot 另加人设与常驻记忆），之后的提示词缓存从开场起重算；bot 的 `/clear` 还是同一条主对话，模型看到的上下文清空、只留新取的开场，界面上旧消息还在、画一条“已清空上下文”的线；不新建会话，不改主对话 id 由 bot id 定、一条不轮换的规则；bot 的 `/compact` 不变。两件一起做，内核改动按高风险后端审查。

依据（planned，已写进 master `4f7d34547`）：[`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md) 术语“开场快照”“清空上下文”、输出 131–134、时序与寿命的 planned 条目、验收 23；[`harness/extensions.md`](../../../../../docs/specs/harness/extensions.md) 输出 9、30 的 planned 句；[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 30、52 的 planned 句与输出 65、66；[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) 的 `source` 联合、分隔线、内置命令、适配器、bot 档表格与验收 48。[`agent/compaction.md`](../../../../../docs/specs/agent/compaction.md) 不改：清空不是压缩（下面“探针结论”第 6 条）。

### 探针结论（真实内核，`/tmp/w00043-t22/probe.ts`，输出 `probe-out.txt`）

用 `createTestSession` 加一个 `opening()` 扩展（`load` 返回带版本号的文字、记调用次数），逐项看日志与第一次请求的 outline：

1. **创建时取一次**：`load` 在建会话那一项里作为 `sessionCreated` 的反应调用（慢 50ms 也赶在第一次请求之前），写成 `<扩展 id>/stateSet {slice:"parts", value:[…]}`（path、ext），请求的 outline 是“系统提示词 → 开场槽 → 对话”。
2. **普通的轮不取**：第二轮 `load` 次数不变，开场照旧。
3. **每次压缩之后取一次**：`compaction` 事件之后的反应批写新的 `stateSet`；运行中的压缩同样，`stateSet` 排在下一次 `modelStarted` 之前，同一个运行的下一次请求就用新开场。压缩后的 outline 是“系统提示词 → 开场 → 摘要 → 保留的轮”。
4. **重开、fork、回退都不取**：重开 `load` 不调用、开场是日志里的值；fork 用复制过去的值；回退到压缩之前，开场回到旧值（片在 path 上，跟叶子走）。
5. **换 Profile 不取**：换到一个带 `opening()` 的 Profile 后 `load` 不调用，请求里没有开场，要等下一次压缩（原有的缺口，见待定 4）。
6. **现有的压缩做不出清空**：`firstKeptEntryId: null, replacement: null` 的压缩会丢掉已提交的轮，但保留上一份摘要（`history.ts` 的 `compacted()`：`replacement === null` 时沿用 `state.summary`）；改成 `replacement: ""` 会被 session-meta 当作新摘要去重新生成标题（`kit/sessions/meta.ts` 的 `compaction` 处理函数），界面也画成压缩。所以 `clear` 另立事件，不复用压缩。
7. **Profile 的系统提示词不是快照**：每次请求现算，用户级 Profile 包有文件监听、改了发 `profilesChanged`；产品里唯一用 `opening()` 的是内置规则文件（`backend/builtin/profiles/rules.ts`，`user://AGENTS.md`、`project://AGENTS.md`）。所以 `/reload` 的作用面只有 `opening()` 的片。
8. **提示词缓存键按会话固定**（`model/omp.ts`）：重取之后请求从开场槽起不同，服务商按前缀命中，自然从那里重算，不用另换缓存键。

### 与 t17 的先后

t17 第 6、7 条（存储一次写下会话头与第一批、坏会话上的闸门与撤回）正在另一个 worktree 实现。本计划不碰 `createSession` 的写入：`reload`、`clear` 只在已打开的会话上受理，受理批与反应批走 `accept()` 的同一队列项，跟“建会话的第一批”无交集。但两边都改 `session/session.ts`、`api/host.ts`、`api/codes.ts`、`run/commands.ts`，**等 t17 合入 master 再开 S1**（README 原定）。S1 开工前读 t17 合入后的 `accept()` 与闸门：`reloaded`、`contextCleared` 的反应要经 t17 新加的“坏了就让所有扩展失效”的闸门（`core.inactive`），不另开路径。

## 技术选型

无（全部是内核与已有界面机制的扩展，不引入依赖）。

## 关键设计

### 1. 内核事件与指令（`packages/nb-harness/src/kernel/`）——高风险

- `api/events.ts` / `api/kernel-events.ts`：加两个 path 的控制事件 `reloaded{by?: Issuer}`、`contextCleared{by?: Issuer}`，版本 1，登记进内核事件表（`log/validate.ts` 按表校验，表外的内核事件判坏）。`helpers/content.ts` 的 `CONTENT_FIELDS` 两项都写 `null`（没有正文字段）。
- `api/host.ts` 的 `CommandMap`：`reload: {args: {}; value: {}}`、`clear: {args: {}; value: {}}`。`api/codes.ts` 的 `commandErrors`：两者都是 `["running", "read-only", "command-id-conflict", "session-closed", "log-broken"]`；`running` 带 `detail.runId`（已有的详情形状）。
- `run/commands.ts` 加 `reloadCommand`、`clearCommand`，照 `setTitleCommand` 走 `accept()`。`decide` 里：`host.readOnly() !== null` 得 `read-only`；`!host.control.idle`（含不再取输入的收尾、只压缩的运行）得 `running`、`detail.runId` 取 `control.active.runId`；`pausedRun(host) !== null` 得 `running`、`detail.runId` 取暂停的那次（runtime 输出 133：暂停的运行上写 path 事件会被旧日志的恢复规则当成“接着跑过”，所以拒，不推迟）。通过时 drafts 是一条 `ctrl("reloaded"|"contextCleared", {by})`，`by` 的写法同 `archive` 一类指令的发出者。`accept()` 已保证受理批（事件加 `commandAccepted`）与 `reactToWritten` 在同一队列项里写完、反应批写下后才交回，不需要新时序。
- `session/session.ts`：`raw.reload`、`raw.clear` 经 `closedGuard` 接上；公开的会话句柄类型跟着加。
- 不变量：两条指令都不开运行、不动缓冲区与 session 片；同一 `commandId` 重发按受理记录重放（`accept()` 现成）。

### 2. 归约（`state/history.ts`、`state/snapshot.ts`、`state/kernel-state.ts`）——高风险

- `history.ts`：`contextCleared` → `{...state, committed: null, summary: null, waiting: [], imagesBefore: event.seq}`；`current` 受理时必为 null（有运行就拒），不处理；`starts`、`omitted`、计数不动（`starts` 只用来找还在的轮，`committed` 空了就找不到旧轮）。提交缓存按轮对象记，`committed` 清空后不残留。
- `snapshot.ts`：`resetOnCompaction` 的分支从 `event.type === "compaction"` 改成“`compaction` 或 `contextCleared`”（extensions 输出 9 的 planned 句），`reminder()` 因此再提醒一次（验收 23）。
- `kernel-state.ts`：`contextCleared` 把 `resultRequested` 置回 false。理由：带 `result` 会话头的会话（子任务）在运行边界只写一次 `notice{result-requested}`（`run/loop.ts:304`），清空后这条提示已不在请求里，不重置就再也不写。Spec 输出 132 还没写这一句，见待定 6。`announced` 不重置：工具集每次请求都整份发，`tools-changed` 提示丢了不影响模型能调什么。

### 3. 估算与切点（`compaction/compact.ts`）

- `estimateContext` 从叶子往回走，碰到 `contextCleared` 停，返回 `added`（它之前的回复用量不算，runtime 输出 132）。
- `compactionCuts` 读的是归约后的历史，清空后没有轮，`compact` 自然得 `nothing-to-compact`，不改代码，只加测试。

### 4. 开场扩展（`helpers/opening.ts`）

- `on` 加 `reloaded`、`contextCleared` 两个处理函数，都调同一个 `load`；模块头注释改成“创建、压缩之后与重取时”。`ctx.set` 对相同的值不写（extensions 输出 13 现成），所以 `load` 返回不变时没有 `stateSet`，请求逐块相同。
- `load` 抛错或超时走现成的反应失败路径（写 `extensionFailed`，片不变），指令照样成功（runtime 输出 134）；只加测试。
- 给 t09 的约束：bot 的人设与常驻记忆要进开场，必须经 `opening()`，或在自己的扩展里同样处理这两个事件；写进 t09 README 的依赖说明（实施 S1 时顺手追加一句）。

### 5. 宿主后端（`packages/neuro-book/src/plugins/agent/shared/remote.ts`）

- `commandArgs` 加 `reload: {}`、`clear: {}`；`argsMatchKernel` 两项填 `true`（不填编译不过，现成的对照）。失败码由内核的 `commandErrors` 派生，跟着走。
- 远程合同只加方法，不升版本：旧窗口不调新方法。实施时核对旧窗口收到带新事件类型的日志帧会怎样（`LogItem` 的校验是否按类型放行）；会挡就按“版本 2 拒绝旧窗口”的先例升版本并在交付说明里写明。
- 后端的远程服务按 `commandArgs` 的键统一转给内核句柄（`commandMethods`），确认不需要逐条接线。

### 6. 对话视图（`packages/nb-agent-ui/src/`）

- `types.ts` 的 `SystemMessageSource` 加 `"reloaded" | "context_cleared"`。
- `kernel-transcript.ts`：路径上的 `reloaded`、`contextCleared` 各合成一条系统消息（`text` 为空），放在压缩事件的映射旁边；`countedSeq` 对它们给 null。`contextCleared` 还把上下文用量（`context`、`lastCacheHitRate`）置空，下一次回复再算（S1 审查第 5 条）。
- `conversation-turns.ts:308` 的分隔线判断加这两种来源；`vue/stream/AgentStreamDivider.vue` 按来源给标签、没有展开；整轮收起时同压缩线一样显示（沿用 `AgentTurnBlock.vue` 里压缩线的处理）。
- `vue/builtin-composer.ts`：加 `reload`，`clear` 的说明换新文案；`CommandName` 联合跟着改。文案进 `locales/zh-CN.ts`、`en-US.ts`（`command.reload`、`command.clear` 与两条线的标签），`locales.test.ts` 管键齐。
- Lab：在已有对话视图场景里加一份带两种线的路径（`view.scenes.ts`），供截图与 e2e。

### 7. 宿主界面（`packages/neuro-book/src/plugins/agent/web/session-host.ts`）

- `HOST_COMMANDS` 加 `reload`；`OWNED_COMMANDS` 加 `reload`、`clear`（会话档不列 `clear`，输入 `/clear` 按普通文字发出，conversation 输出 66）。
- `command.run` 分派加 `reloadCommand`、`clearCommand`，照 `compactCommand`：没有会话时说明、不新建；先清输入框；`UNKNOWN_OUTCOME` 说明结果未知；被拒时文字放回输入框，`running` 与 `read-only` 各一条文案键（`RELOAD_REJECT_KEYS`、`CLEAR_REJECT_KEYS`，形状同 `COMPACT_REJECT_KEYS`），其它码走 `conversation.reject.other`。成功不挂说明：分隔线来自日志。
- 文案进 agent 插件的 locales（zh-CN、en-US）：“运行中不能重新读取，先停止”“运行中不能清空，先停止”“还没有对话”与结果未知两句。

## Spec 与文档改动

Spec 的 planned 条目已在 `4f7d34547`。实现后：各条去掉“（planned）”；runtime 证据补实现入口与合同测试；`helpers/opening.ts` 模块头注释改（见关键设计 4）；待定 6 若按推荐，先在 runtime 输出 132 补一句再实现。

## 切片

每片单独提交，测试先写、先看它失败。

| 片 | 内容 | 风险 | 自跑验证 |
|---|---|---|---|
| S1 | 关键设计 1–4：事件、指令、错误码、归约、估算、`opening()` | 高：日志格式、单写者队列里的反应批 | `bun run --cwd packages/nb-harness test`、`bun run --cwd packages/nb-harness typecheck` |
| S2 | 关键设计 5：远程合同 | 中：跨进程合同 | `bun run --cwd packages/neuro-book typecheck`、`bun test packages/neuro-book/src/plugins/agent/sessions.test.ts` |
| S3 | 关键设计 6：nb-agent-ui 的来源、映射、分隔线、内置命令、文案、Lab 场景 | 低 | `bun run --cwd packages/nb-agent-ui test`、`bun run --cwd packages/nb-agent-ui typecheck` |
| S4 | 关键设计 7：宿主命令与文案 | 低 | `bun test packages/neuro-book/src/plugins/agent/session-host.test.ts`、`bun run --cwd packages/neuro-book typecheck` |
| S5 | e2e（见“验证”） | 低 | 只跑列出的三个文件 |

S1 交高风险后端审查（Opus `reviewer` 先审、omp `@review` 后台），审完再开 S2；S2–S4 合起来一次普通审查（前端部分派 Sonnet）。

## 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| runtime 输出 131 | S1 新测试 `kernel/run/reload.test.ts`：改 `load` 返回后 `reload`，下一次请求开场是新值、两轮历史还在；`load` 不变时请求逐块相同、日志里没有新 `stateSet` |
| runtime 输出 132 | 同文件：`clear` 后请求只有系统提示词、新开场与新的话；摘要、空闲时等下一轮的事件不在；`reminder()` 再提醒；缓冲区、标题、费用累计不变；`compact` 得 `nothing-to-compact`；估算从清空起算 |
| runtime 输出 133 | 同文件：运行中、只压缩的运行中、叶子上有暂停的运行，两者得 `running` 带 `runId`、日志不变；只读重开得 `read-only`；同键重发重放 |
| runtime 输出 134 | 同文件：重开、fork 后请求相同、`load` 次数不变；回退到清空之前再发，请求回到清空前；`load` 抛错时 `clear` 成功、写 `extensionFailed`、开场是上一份 |
| runtime 验收 23 | 同文件的组合场景（照验收原文一条走完） |
| runtime 时序条目 | 同文件：`reload` 期间排进来的 `send`，它开的运行第一次请求用新开场（慢 `load` 加门） |
| extensions 输出 9、30 的 planned 句 | `kernel/extension/extension.test.ts`：`contextCleared` 上 `resetOnCompaction` 的片回到初值；`opening()` 在两个事件上调 `load` |
| conversation 输出 30、52 | S4 `session-host.test.ts`：两档的 `interaction.commands` |
| conversation 输出 65 | S4 单测（拒绝时放回、各码文案、没有会话时说明）；S5 `agent-conversation.e2e.ts`：改项目 `AGENTS.md` 后 `/reload`，线出现、下一次请求带新内容 |
| conversation 输出 66 | S5 `bots-chat.e2e.ts`：聊两句后 `/clear`，旧消息还在、线出现、控制端 `/requests` 里下一次请求不含旧话；运行中 `/clear` 文字放回并说明 |
| ui 的 source 联合、分隔线、适配器、内置命令 | S3 `kernel-transcript.test.ts`、`conversation-turns.test.ts`、`AgentConversationView.dom.test.ts`、`locales.test.ts` |
| ui 验收 48 | S3 `AgentConversationView.dom.test.ts` 一条组合用例；S5 `lab-agent-ui.e2e.ts` 看 Lab 场景 |

## 验证

- 合入前：`bun run test:affected --since master`；nb-harness、nb-agent-ui、neuro-book 三包 typecheck；e2e 三个文件 `bots-chat`、`agent-conversation`、`lab-agent-ui`（三份产物先构建）。
- 开工前在起点上把这三个 e2e 文件各跑一遍记作基线（`lab-agent-ui` 有已知原有失败，见记忆）。
- 实施中改动后只重跑覆盖改动的文件与失败项。
- 真实页面：交付前在开发服务上的 bot 主对话里各打一次 `/reload`、`/clear`，看线的样子与运行中被拒的说明。
- 不验证：真实服务商的提示词缓存命中率（缓存从哪起重算由服务商按前缀定，只验请求内容）。

## 测试分工

不拆子代理写 e2e：任务不大，主会话（或派的 coder）连同实现一起写。

## 不做与风险

- 不做：`/new` 别名（待定 3）、换 Profile 时取开场（待定 4）、清空前的确认（待定 5）、会话档的 `/clear`。
- 旧版本打不开新日志：`log/validate.ts` 对表外的内核事件判坏，写过 `reloaded`、`contextCleared` 的会话回到旧版应用打不开。与以往加内核事件一致，不做降级；在交付说明里写明。
- 清空不结算路径上的异步提问（runtime 输出 132）：模型之后看不到提问的上下文，回答照旧进缓冲区，读起来可能突兀；接受，有实际问题再定。
- S1 依赖 t17 合入后的 `accept()` 与闸门；t17 若推迟，S1 不先开。

## 待定（2026-12-01 开发者：六条都按推荐）

1. **运行中是拒绝还是推迟到下一个边界**。背景：`compact` 运行中受理、在下一个边界做；`reload`、`clear` 若推迟，要在运行里插 path 事件，暂停的运行还会被当成“接着跑过”。候选：拒绝（`running`）/ 推迟。推荐拒绝：语义简单，用户停一下再发即可。Spec 已按拒绝写。
2. **`/reload` 要不要画线**。候选：画 / 不画、只提示一句。推荐画：重取是日志里的事实，回看时知道从哪起开场换了。Spec 已按画写。
3. **bot 档要不要 `/new` 作 `/clear` 的别名**。背景：开发者口头也叫 `/new`，但会话档的 `/new` 是新建会话，两档同名不同义。候选：只 `/clear` / 两个都列。推荐只 `/clear`，bot 档输入 `/new` 按普通文字发出（现状）。
4. **换 Profile 不取开场（原有缺口，探针第 5 条）**。候选：t22 顺手让 `changeProfile` 之后也调 `load` / 另开 Task。推荐另开：牵涉换 Profile 时扩展装上的时序（t17 刚改过），不混进本 Task。
5. **`/clear` 要不要确认**。推荐不要：旧消息还在、可以看，模型那边丢的上下文用户能从界面上读到；bot 档以快为先。Spec 已按不确认写。
6. **清空后重写结果提示**。背景见关键设计 2：带 `result` 会话头的会话清空后，`notice{result-requested}` 不会再写。候选：`contextCleared` 重置 `resultRequested`（下一次运行边界重写一次）/ 不管（`clear` 在界面上只有 bot 档用）。推荐重置，并在 runtime 输出 132 补一句“带结果要求的会话，之后的运行重新提示一次”。
