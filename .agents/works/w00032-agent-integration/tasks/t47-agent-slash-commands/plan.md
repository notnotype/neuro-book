# t47 计划：Agent 输入框的自定义斜杠命令

第 5 版，2026-12-07。三轮设计审查（快速审查，后端、前端各一个 Sonnet；报告在 `evidences/design-review-*.txt`）之后，开发者决定缩小第一版（[README](README.md) 的决定 11）：插件命令只在空闲时执行、时限至多 60 秒、没有“等运行结束”与取消，浏览器里按发送处理。之后不再做设计审查，靠每片的实现审查。各轮的处理见文末。

## Context

开发者 2026-12-07：Agent 输入框的 `/` 命令要有注册点。命令能改会话（像 `compact`、`new`），也能执行一段逻辑、把结果写进会话，比 Skill 更底层、能力更大。决定（README 的“开发者的决定”）：

1. 插件的命令挂在 Agent 扩展上，经 `agent.extensions` 贡献；第一版只给插件。
2. 内置命令由 `nbook.agent` 在宿主登记，与扩展的命令进同一份清单（名字、说明、bot 档规则同一套），不受 Profile 排除插件扩展的影响；改会话的内置命令与扩展命令走同一个 `runSlashCommand`，`/new`、`/model` 照现在在浏览器里做（决定 7，取代第 2 版“迁成内置扩展的命令”）。
3. 第一版不给命令调模型（决定 8）；命令写进会话的内容第一版不在对话里显示（决定 9）；两件事另开 Task。
4. 没有会话时只认 `/new`、`/model`，`/plan`、`/mode` 照现在记下、第一次发送时提交，其余说明“还没有对话”；没有 Agent 模式的会话里 `/plan`、`/mode` 打出来按普通文字发出。
5. 第一版缩小（决定 11）：插件命令只在会话空闲时执行，运行中打出来说明“运行中不能执行 /名字”；时限缺省 30 秒、至多 60 秒；没有“等运行结束”与取消；浏览器里按发送处理，回车即清空，结果与失败在输入框上方说明一句。内置命令不受影响，运行中照常可用。

依据：[`harness/extensions.md`](../../../../../docs/specs/harness/extensions.md)、[`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)（指令按 `commandId` 幂等、单写者队列、收件箱、输出 104 的收口）、[`harness/session.md`](../../../../../docs/specs/harness/session.md) 输出 12、17、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 20、22、30、52、65、66、[`agent/modes.md`](../../../../../docs/specs/agent/modes.md) 输出 12、[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) 的输入框。参照 pi 的 `registerCommand`。

术语：内核的 `CommandMap`、`commandId` 叫“指令”；斜杠命令在代码里叫 `slashCommand`，界面文字叫“命令”。“宿主命令”是 `nbook.agent` 登记的内置命令，“扩展命令”是插件扩展登记的。

## 技术选型

无通用问题。命令名的解析沿用 nb-agent-ui 的 `resolveSubmission`；交回值的校验用已有的 TypeBox；派生 id 里的参数摘要用 `node:crypto` 的 sha256（内核已在用 `node:crypto`）。

## 切片 0 探针结果（[`evidences/probes-slice0.txt`](evidences/probes-slice0.txt)）

| 探针 | 结果 | 对计划的影响 |
|---|---|---|
| P1a 只压缩的运行中到达的外部事实 | 收口后没写出，下一次运行的第一个边界才写出 | 证实缺口 |
| P1b 最后一次模型请求进行中到达 | 运行收口后没写出 | 证实缺口 |
| P1c 同 P1b，然后关会话重开 | 整条丢了：收件箱只在内存里 | 现有的数据丢失问题，切片 1a 单独修 |
| P2a 反应（队列项里）`await compact` | 卡住 | 证实处理函数不能在队列项里执行 |
| P2b 队列外、运行中 `await compact` | 立即交回 `next-boundary` | 队列外执行可行 |
| P3a 同一个 `commandId` 重开后再发 `setTitle`；同 id 不同参数 | `replayed: true`、日志不变；`command-id-conflict` | 派生 id 在重启后照样幂等 |
| P3b 同一个幂等键的 `emit` 重开后再写 | 只有一条 | 自动幂等键重启后照样去重 |
| P6 会话刚打开时打 `/compact` | 输入框在加载时只读（`availability` 不是 `ready`），没有空档 | 第 2 版“加载中”的前提不成立，去掉 |

## 关键设计

### 两个来源，一份清单（`nb-harness/src/kernel/api/host.ts`、`extension.ts`）

- **扩展命令**：`defineExtension` 加 `slashCommands: {name, description, argsHint?, sessions?, timeoutMs?, run(args, ctx)}[]`。`name` 合 `^[a-z][a-z0-9-]{0,31}$`；`description`、`argsHint` 是文字值；`sessions` 是 `unowned`（缺省）、`owned`、`all`；`timeoutMs` 缺省 30 秒、上限 60 秒。`run` 交回 `undefined`、`{value?: JSON}` 或 `{reject: {code, text?}}`。
- **宿主命令**：`SessionEnv.slashCommands = {reservedNames: string[]; host: HostSlashCommand[]}`。`HostSlashCommand = {name, sessions?, requires?: 扩展 id, timeoutMs?, run(args, ctx: HostSlashCtx)}`：`requires` 写了的只在那个扩展生效时登记（`plan`、`mode` 写 `nbook.agent.modes`）。宿主命令不属于任何扩展，不受 `pluginExtensions` 排除、不受插件撤回影响。说明文字在浏览器（nb-agent-ui 已有的内置命令目录），内核不需要。
- **命令表现算**：不在装配时定死。每次执行与读快照时，按此刻生效的扩展（`mount` 成功、没撤回；撤回在 `Mounts.revoke` 那一刻就算，同输出 57）与宿主命令的 `requires` 算出命令表。登记的诊断在全部 `mount` 完成之后、每次重新装配之后各写一次：Profile 与它内联的扩展写了 `slashCommands` 写 `slash-command-source` 并忽略；名字不合规则写 `bad-slash-command-name`；先按会话头有没有 `owner` 套 `sessions`，再查重名；名字在 `reservedNames`（宿主命令与浏览器命令 `new`、`model` 的名字）里的扩展命令丢掉，写 `slash-command-reserved`；撞名（两个扩展之间，或同一个扩展里 `sessions` 重叠的两条）都丢掉，写 `slash-command-conflict`。
- **快照**：`slashCommands: {name, extension: string | null, plugin: string | null, description?, argsHint?}[]`，宿主命令 `extension` 为 null、没有文字；按“宿主命令在前（照登记顺序），扩展命令按名字”排。

### 执行：`SessionApi.runSlashCommand`（`session/slash.ts` 新文件、`session/session.ts`）

放在 `session/` 而不是 `dispatch/`：执行要读运行状态（`RunControl`），内核的目录边界不让 `dispatch/` 依赖 `run/`（`architecture.test.ts`）。

1. 只收用户发出：经 `as()` 以会话或宿主身份发得 `not-allowed`。`argsText` 按 UTF-8 至多 32 KiB，否则 `args-too-large`。
2. 同一个 `commandId` 还在执行时等同一个结果，参数不同得 `command-id-conflict`；在本会话打开期间已有确定结果的（成功、`slash-command-rejected`、`slash-command-threw`、`slash-command-invalid-output`、`unknown-slash-command`、`running`）交回同一个结果并标 `replayed`，会话关闭时丢掉这份记录（最近 128 条）。超时、`leaf-changed`、`extension-revoked`、`session-closed` 不记，再发重新执行。
3. 装上与重新装配期间到达的等它们做完（在队列之外等，不占队列项）。这一步里会话被关闭得 `session-closed`。
4. 查本会话此刻的命令表，没有得 `unknown-slash-command`；`read-only`、`log-broken`、`session-closed` 照原样；同一个会话里同名命令还在执行得 `slash-command-busy`（不同名的可以并行）。**扩展命令**还要求此刻没有运行在进行、叶子上也没有暂停的运行（同 `reload`、`clear` 的前提，runtime 输出 133），否则得 `running`（`detail` 带 `runId`）；宿主命令没有这条前提，`compact` 照它自己的规则在运行中受理。
5. 记下此刻的叶子与命令所属扩展的定义对象（`defineExtension` 交回的那个；宿主命令没有），建 `AbortController`：时限、会话关闭、句柄坏、所属扩展失效（运行中撤回、空闲时撤回、换 Profile 或重新装配把它摘下或换成另一份定义）时触发。触发点：运行中撤回在 `session.ts` 的 `notifyAssemblyChanged` 现有分支；空闲时的撤回、换 Profile、重新装配在 `reassembleOnce` 与换 Profile 的路径上、`unmountAll` 之前，对将被摘下或换掉的扩展的在途命令触发。宿主命令不受扩展失效影响。
6. 在队列之外调 `run`。
7. `run` 交回、抛错或 `signal` 触发（三者先到的）即收口：上下文封住，之后的会话指令交回 `{ok: false, code: "slash-command-closed"}`（上下文方法的结果类型是内核指令的结果加这一种；不用 `aborted`，它已是工具结果的码），`emit`、`set` 写诊断 `late-result-dropped`；`busy` 随收口释放（处理函数不理 `signal`、还在跑时，同名命令可以再执行一份，已知限制）。时限得 `slash-command-timeout`，扩展失效或换掉得 `extension-revoked`，会话关闭得 `session-closed`；收口之前已经受理的会话指令不撤回。
8. 成功交回时写入收集到的 `emit`、`set`（下一节），**等这一批写下（或判出不写）之后**再交回：成功值 `{value: JSON | null, written: boolean}`，判出叶子变了得 `leaf-changed`、所属扩展失效得 `extension-revoked`；`value` 按 UTF-8 至多 16 KiB，否则 `slash-command-invalid-output`。

### 扩展命令的上下文 `SlashCtx` 与宿主命令的 `HostSlashCtx`（`api/ctx.ts`）

- 共有：`name`、`commandId`、`signal`、`session`（会话 id、Profile、项目）、`settingsOf(扩展 id)`（那组设置此刻的值，只读；宿主命令的 `/plan`、`/mode` 用它读当前模式），会话指令 `compact`、`reload`、`clear`、`fork`、`setTitle`、`changeSettings`，以用户身份发出，交回内核原样的结果。
- 派生指令 id：`${commandId}:${方法名}:${参数的 sha256 前 16 位}:${同方法同参数的第几次}`；处理函数调用的先后变了，同一个调用仍得同一个 id；重新执行时参数不同的调用是新的指令。
- 扩展命令另有：`state`、`settings`（每次读当前叶子上的值）、`read`、`model`（会话此刻解析到的模型，解析不到时为 null）、`tools`（会话此刻的工具清单）、`resources`、`spend`，`emit`、`set` 只能写自己的事件与片，`changeSettings` 只改自己这组设置。宿主命令的 `changeSettings` 可以改任意组（`plan`、`mode` 改模式扩展的设置）。
- 先后：`emit`、`set` 在 `run` 交回后才写，晚于处理函数里当场受理的会话指令（例如先 `emit` 再 `clear`，日志里是 `contextCleared` 在前）；写进作者文档。
- 不给：调模型（决定 8）、等运行结束（决定 11）、发话与入队（发话交回 `submit` 效果，走浏览器的发送路径）、应答、回退、切分支、换 Profile、归档、中止、改缓冲区。插件是受信任代码（ADR 0022），这些是约定与防死锁，不是安全边界。

### 命令的写入与收件箱（`session/slash.ts`、`dispatch/mount.ts`、`run/loop.ts`、`run/settle.ts`）

- `run` 成功交回后，收集的 `emit`、`set` 作为一个写入批。没声明的事件或片、值不能被 JSON 如实表示时整批不写，得 `slash-command-invalid-output`。没写幂等键的 `emit` 依次带 `${commandId}:e${序号}`：重新执行时，同一序号的 `emit` 内容不同也不再写（已知限制，写进作者文档；要按内容去重的自己写键）。
- 收件箱的条目带来源（切片 1a 已做：`{drafts, source}`，经 `SessionCore.takeInbox` 取出，写它的扩展已不参与的丢掉）。扩展命令只在空闲时开始；它在 `run` 里调 `compact` 开了运行、交回时会话正在运行的，收集的写入进收件箱，条目另带记下的叶子，写出那一刻再判叶子（不在当前叶子的祖先链上就丢掉，写 `late-result-dropped`）；这时命令的成功值 `written` 为 false、`deferred: true`，浏览器说明一句“/名字 的结果会在这次运行之后写入”。空闲时排进队列，等那一项写完再交回。
- **收口时写出（切片 1a，已做）**：收件箱里还没写出的条目并进收口批，排在 `runEnded` 之后、推迟放行开下一次运行之前；收口批写下途中到达的，没开下一次运行时在收口那一项里接着写到取空。句柄坏时丢掉的也留诊断。

### 内置命令（`agent/backend/slash-commands.ts` 新文件、`web/session-host.ts`）

| 命令 | 来源 | 在哪执行 | `sessions` | 浏览器的说明与放回 |
|---|---|---|---|---|
| `compact` | 宿主命令 | 服务端 `runSlashCommand` | all | 照输出 20（运行中受理的说明、被拒的码、结果未知不重发） |
| `reload` | 宿主命令 | 服务端 | all | 照输出 65 |
| `clear` | 宿主命令 | 服务端 | owned | 照输出 66 |
| `fork` | 宿主命令 | 服务端，交回 `{sessionId}` | unowned | 照输出 30（运行中被拒放回、结果未知用同一个指令 id） |
| `rename` | 宿主命令 | 服务端 | unowned | 照输出 30（没写标题说明） |
| `plan`、`mode` | 宿主命令，`requires: nbook.agent.modes` | 服务端；没有会话时浏览器记下模式 | all | 照 modes 输出 12；`/plan 文字` 切成后浏览器照普通发送发出 |
| `new`、`model` | 浏览器命令（名字在 `reservedNames`） | 浏览器，同现在 | `new` unowned、`model` all | 照输出 30 |

- 浏览器按命令名把结果映射回现在各自的说明与放回（`slash-command-timeout` 加进 `session-settings.ts` 的 `UNKNOWN_OUTCOME`：超时按结果未知，`/fork` 重发用同一个指令 id）（`compactCommand`、`forkCommand`、`contextCommand`、`renameCommand`、`planCommand`、`modeCommand` 里调远程的那一行换成 `runSlashCommand`）。宿主命令被内核指令拒绝时交回 `slash-command-rejected`，`detail` 是 `{code: 内核的码, detail?: 内核的详情}`，浏览器按 `detail.code` 查现在的码表（`COMPACT_REJECT_KEYS` 等）；`/compact` 成功时 `value` 带内核交回的 `{scheduled, runId?}`，`/fork` 带 `{sessionId}`；`slash-command-busy` 说明“/名字 还在执行”。远程合同给 `slash-command-rejected` 声明详情 schema。输出 20、30、65、66 与 modes 输出 12 的行为不变（modes 输出 12 的“没有模式的会话里没有这两条”除外）。`HOST_COMMANDS`、`OWNED_COMMANDS` 两张名单删掉，改从快照算。内置的岗位 Profile 引用了模式扩展（`bots/backend/profile.ts`），bot 会话里照旧有 `/plan`、`/mode`。
- `/mode`：服务端用 `settingsOf` 读当前模式（没参数切下一种），按 key 与 zh-CN、en-US 两种显示名匹配（显示名改成 shared 里两端共用的 `LocaleMap`），名字不对时 `reject{code: "unknown-mode", detail: {options}}`，浏览器照现在的说明列出可选项。没有会话时浏览器用同一份 `LocaleMap` 匹配，记下模式。
- 服务端现在不拒绝 bot 会话的 `fork`、`setTitle`，只靠浏览器名单挡；迁移后由登记规则挡。

### 扩展命令在浏览器里

- nb-agent-ui：`interaction.commands`（内置命令名，`string[]`）不变；加可选的 `interaction.slashCommands?: {name, description: Text, argsHint?: Text}[]`，列在内置命令之后，`resolveSubmission` 把它们也算作已登记。宿主给的清单里与视图内置命令目录同名的项不列（服务端也不会登记它）。只加字段，nb-agent-ui 不出破坏性改动，nb-story 的 QaPage、官网的演示宿主、Lab 夹具不用改。不走视图注册表的 `commands` 点：那是视图自带的内置命令目录，插件命令是宿主按会话给的数据，跟着会话变。视图合同的 `interaction` 字段表加这一项。
- 宿主从快照取扩展命令（`extension !== null`）自己存一份（nb-agent-ui 的 `applySnapshot` 不存它），文字引用没写 `ns` 的补成所属插件；收到 `profileChanged` 日志帧时重取。
- **清单可能旧**：宿主收到 `composer.submit`、文字以 `/名字` 开头（名字合 `^[a-z][a-z0-9-]{0,31}$`）而名字不在清单里时，先不走 `submit()`（它第一行就清草稿），等重取清单：重取期间再到的 `composer.submit` 忽略；重取后有这条命令就按命令执行，没有就照常按文字发出；重取失败时文字留在输入框、说明读不到命令清单。
- **执行**：像发送一样，回车后照 `acceptSubmission` 清空输入框（文字进不进上方向键的历史同输出 29：命令不算）；输入框上方说明“正在执行 /名字”。结果到了：说明还是这一句时换成结果的说明，被别的说明盖掉了就不再改。用户已换到别的会话时结果的说明与界面效果都丢掉。
- **结果的说明**：成功时有 `notice` 效果就显示它，否则清掉说明；失败时说明带命令名与原因（输入框已清空，不放回）：

  | 码 | 说明 |
  |---|---|
  | `running` | 运行中不能执行 /名字 |
  | `unknown-slash-command` | 这个会话没有 /名字（并重取清单） |
  | `slash-command-busy` | /名字 还在执行 |
  | `slash-command-rejected` | 命令给的 `text`；没有时“/名字 没有执行” |
  | `slash-command-threw`、`slash-command-invalid-output`、`invalid-result` | /名字 出错了 |
  | `slash-command-timeout`、结果未知 | /名字 的结果未知，可以再执行一次（再执行同会话、同名、同参数的命令用同一个指令 id，有了确定结果或换了会话之后不再沿用） |
  | `leaf-changed` | 对话变了，/名字 没有写进去 |
  | `extension-revoked` | /名字 所在的插件已停用 |
  | `args-too-large` | 参数太长 |
  | 其余（`read-only` 等） | 照现在的码表 |

- 界面效果（`value` 按 TypeBox 校验，不合或 `kind` 不认识都按失败、码 `invalid-result`）：`{kind: "open-session", sessionId}`、`{kind: "submit", text}`、`{kind: "notice", text}`。`submit` 作为一条新消息发出，不动输入框与附件，也不触发“继续”：`session-host.ts` 的 `submit()` 拆出不碰草稿与附件的发送部分供它用；投递方式按效果到达那一刻的状态（空闲时开运行，运行中照回车的投递方式）；被拒时只说明，不放进输入框。效果只作用于发起命令的会话。
- 参数是输入框的文字写法：命令名之后的原文，粘贴块与附件标签按写法原样进 `args`，附件本身不随命令上传（已知限制，写进作者文档）。
- 没有会话时浏览器只认内置命令的名字（静态清单）：`/new` 照常；`/model` 同现在（选择器停用）；`/plan`、`/mode` 记下模式；其余说明“还没有对话”，不发请求、不新建会话。

## Spec 与文档改动

- `harness/extensions.md`：输出 20 的收口写出；输出 35–39 改成本版（声明、来源、登记、`SlashCtx`、处理函数之外没有入口）；删掉第 2 版的输出 40（显示）。
- `harness/runtime.md`：输出 135–140（135 两个来源，136 执行与收口，137 写入，138 重发，139 收件箱在收口时写出，140 快照；第 4 版的 141 取消去掉）；只写可观察的行为，实现的做法与理由移到计划与代码注释；输出 128 里“句柄坏的那一刻不会有正在执行的处理函数”补上斜杠命令的处理函数（触发 signal、写入丢弃）；失败码表加 `args-too-large`，`slash-command-busy` 改成同名命令。
- `agent/conversation.md`：输出 68 两个来源与内置命令，输出 69 插件命令的执行与放回；第 2 版的 69–72 并掉。
- `agent/modes.md` 输出 12：照第 2 版。
- `ui/agent-conversation-view.md`：`interaction.slashCommands` 一句；删掉第 2 版的“加载中”与适配器显示两句；注册表那一行恢复原样。
- 组件文档：`AgentConversationComposer.md`（插件命令列在内置命令之后）；视图 Spec 的 `interaction` 字段表加 `slashCommands`，去掉第 4 版的 `runningCommand`、`command.cancel` 与验收 49。
- `agent/contributions.md`：扩展可以带命令，宿主命令的名字保留（等别的会话提交后补）。
- 远程合同 `nbook.agent/sessions` 不升版本：只加方法与快照字段（合同注释的规则）。

## 切片

0. 探针（已做）。
1a. **收件箱在收口时写出**（现有问题，单独提交）：收件箱条目带来源，收口那一项里写出；测试照 P1a–P1c，用 JSONL 存储重开核对；`mount` 的外部事实在收口后写出、扩展被摘下后丢掉。
1. **内核**：命令表现算与登记诊断、`runSlashCommand`（扩展命令只在空闲时）、两种上下文、派生 id、收口与封住（含空闲撤回、换 Profile、重新装配时触发）、写入、快照。`nb-harness` 里用真实会话测：运行中、只压缩中、等审批时执行；命令里等会话指令；命令执行中回退、切分支、撤回扩展、换成新版本、关会话、句柄坏；同名命令并行得 `busy`、不同名可以并行；超时后再调会话指令得 `aborted`；重发与重开后重发。
2. **应用接线**：远程方法与快照字段（`runSlashCommand` 经句柄表的 `#use` 持会话引用，不让空闲会话在执行中被关；它不在内核的 `commandErrors`、`CommandMap` 里，远程合同另写它的码表）、宿主命令的登记（`slash-commands.ts`）、`reservedNames`、文字引用补命名空间与键检查测试。
3. **内置命令迁移**：浏览器六个命令函数改调 `runSlashCommand`、按码映射，删两张名单；`/mode` 显示名两端共用。现有 `session-host.test.ts` 与 `agent-conversation.e2e.ts` 里命令的用例照过。
4. **扩展命令在浏览器里**：nb-agent-ui 的 `slashCommands` 字段、执行的说明与码表、界面效果（拆出发送部分）、清单重取、Lab 场景（插件命令列在内置命令之后，中英文）。
5. **测试插件**：一条插件命令写 conv 事件再交回 `submit`，端到端走一遍。

每片单独提交。切片 1a 与 1 之后各派实现审查（快速审查：一个 Sonnet）。

## 验收映射

Spec 条目编号定稿后补。至少：每个失败码一条内核测试；P1a–P1c 三种情形写出与重开不丢；“命令里等压缩不卡住”；“执行中被回退、撤回、换版本、关会话”各一条；“超时后会话指令得 aborted”；“派生 id 不随调用先后变”；“重发得 replayed、超时不记”；现有命令的用例迁过来后照过。

## 验证

- 内核：`nb-harness` 的会话测试（真实日志、真实队列），加 `app-neutral.test.ts`。
- 应用：`session-host.test.ts`（真实内核与本机端点）、`architecture.test.ts`、nb-agent-ui 输入框的 dom 测试、`agent-conversation.e2e.ts` 里命令那几条与 `lab-agent-ui.e2e.ts`；开工前在起点上各跑一遍记作基线，合入前跑一次，之后只重跑改动覆盖的。

## 不做与风险

- 不做：命令调模型、命令写的内容在对话里显示（各开一个 Task，决定 8、9）；插件命令在运行中执行、等运行结束、取消（决定 11）；参数补全；用户级命令；命令套命令；交互式提问；命令在服务端发话（用 `submit` 效果）。
- 风险：扩展命令在队列外跑，和运行、回退、撤回交错；由切片 1 的真实内核测试兜底。
- 已知限制：处理函数自己的外部副作用在重发时可能重复；重新执行时同序号的自动键 `emit` 不再写；不理 `signal` 的处理函数收口后还在跑时，同名命令可以再执行一份（这三条写进作者文档）。插件装上到会话重新装配之前，服务端还没有这条命令，打出来按普通文字发出（与服务端一致）。命令写给模型的 conv 事件用户在对话里看不到（决定 9，t49 之前在作者文档里提醒）。

## 设计审查的处理（第 1 轮）

后端报告记作 B，前端记作 F，编号同报告。归类：要改 / 接受取舍 / 由决定 7–9 消掉。

| 发现 | 归类 | 处理 |
|---|---|---|
| B1 `ctx.complete` 没有记账机制 | 由决定 8 消掉 | 第一版不给，另开 Task |
| B2 超时、撤回后命令仍能改会话；忙槽何时释放 | 要改 | 收口即封住上下文，会话指令得 `aborted`，`busy` 随收口释放 |
| B3 空闲时撤回判不出；任何重新装配都触发太宽；新版本替换判不出 | 要改 | 按扩展对象判（摘下或换成别的对象）；宿主命令不受影响 |
| B4 收口后写出放在哪一项 | 要改 | 放进收口那一项、`#finish` 之前；关闭不另写出 |
| B5 收件箱条目要带来源；叶子判祖先链；输出 128 那句 | 要改 | 条目带 `origin`，写出那一项里重判；输出 128 补一句 |
| B6 `pluginExtensions` 排除会排掉内置命令 | 由决定 7 消掉 | 内置命令由宿主登记 |
| B7 `waitForIdle` 醒来时可能已在下一次运行 | 要改 | 改成 `waitForRun()`，语义写清，`running` 现读 |
| B8 幂等记录缓存哪些、活多久 | 要改 | 只记确定结果，按会话、随关闭丢弃 |
| B9 派生 id 按调用序号会对错号 | 要改 | 方法名加参数摘要加同调用的第几次 |
| B10 `mount` 失败、已撤回的扩展的命令仍登记 | 要改 | 只登记生效的扩展 |
| B11 每会话一个忙槽会挡住 `/compact` | 要改 | 只挡同名命令 |
| B12 会话、宿主身份也能执行 | 要改 | 只收用户 |
| B13 不必升合同版本；缺参数与结果的上限 | 要改 | 不升版本；`argsText` 32 KiB、`value` 16 KiB |
| B14、F14 `/mode 显示名` 按哪种语言 | 要改 | key 加两种语言的显示名，`LocaleMap` 两端共用 |
| B15 Spec 里写了实现参数与没定义的组合 | 要改 | Spec 只写可观察的行为，128 条写成“会话打开期间” |
| B16 命令不能在服务端发话 | 接受取舍 | 用 `submit` 效果走浏览器原来的发送路径（乐观消息、附件、被拒放回都在那条路上） |
| F1 `/new`、`/model` 经服务端往返 | 由决定 7 消掉 | 照现在在浏览器里做 |
| F2 没有会话时 `/model` 本来做不了事 | 由决定 7 消掉 | 行为照现在 |
| F3 打开选择器的请求没设计 | 由决定 7 消掉 | 不经服务端，输入框的捷径不动 |
| F4、F5 `custom` 系统消息没有渲染途径、会被整轮收起折进过程 | 由决定 9 消掉 | 第一版不显示，另开 Task |
| F6 统一放回规则没写清 | 要改 | 只用于扩展命令，清空、正在执行、放回条件、记录何时清写清 |
| F7 统一放回改变了现有命令的行为（7 处） | 要改 | 内置命令照现在各自的说明与放回，按命令名映射 |
| F8 “加载中”前提不成立；真正的空档在重新装配后 | 要改 | 去掉加载中；收到 `profileChanged` 重取清单，余下记为已知限制 |
| F9 `interaction.commands` 改形状波及多处、要升版本 | 要改 | 改成只加 `slashCommands` 字段，不改原字段 |
| F10 清单何时重取没有通知 | 要改 | 同 F8 |
| F11 失败码名不一致；超时被当成确定失败 | 要改 | 统一用 Spec 的码；超时按结果未知，不放回 |
| F12 新文案 | 要改 | 说明带命令名；不解释内部清单；内置命令的文案键不动 |
| F13 组件文档与视图 Spec 的验收、动作表没列进改动 | 要改 | 列进“Spec 与文档改动”，实现时照改 |

## 设计审查的处理（第 2 轮）

报告：[`evidences/design-review-r2-backend.txt`](evidences/design-review-r2-backend.txt)（记作 B）、[`evidences/design-review-r2-frontend.txt`](evidences/design-review-r2-frontend.txt)（记作 F）。

| 发现 | 归类 | 处理 |
|---|---|---|
| B1 收口批里下一次运行与 `runEnded` 同批，收件箱写不到“收口批之后” | 要改（核实属实） | 并进收口批，排在 `runEnded` 之后、推迟放行之前 |
| B2、F2 宿主命令读不到当前模式 | 要改 | 上下文加只读的 `settingsOf(扩展 id)` |
| B3 装配时登记与 `mount` 失败、撤回、`requires` 不能同时成立 | 要改 | 命令表现算，诊断在装上与重新装配后写 |
| B4 撤回以“从装配摘下”为准与输出 57 不一致；换版本按包装判不出 | 要改 | 撤回那一刻即失效；按定义对象判 |
| B5 收口后 `busy` 释放可能并行两份；挂着的 `waitForRun` | 要改一半 | `waitForRun` 以 `aborted` 完成；并行两份记为已知限制（要等处理函数真正结束会让不理 `signal` 的命令永久占住名字） |
| B6 `aborted` 不在指令的失败码里 | 要改 | 上下文方法的结果类型写明 |
| B7 自动 `emit` 键在重新执行时丢掉内容不同的事件 | 接受取舍 | Spec 收窄为已知限制；要按内容去重的自己写键 |
| B8 modes 草稿引用不存在的 conversation 输出 70 | 要改 | 改成输出 68 |
| B9 Spec 里写了做法与理由 | 要改 | 移到计划与注释 |
| B10 同一扩展同名且 `sessions` 重叠没定义 | 要改 | 按撞名，两条都丢 |
| B11 远程调用方的超时 | 不成立（核实） | 远程调用平时没有时限，只在插件激活期间有（`nb-runtime/src/remote/node.ts`） |
| B12 没有模型时 `ctx.model` | 要改 | 为 null |
| （核对里的补充）第二个窗口的同名命令得 `busy`，浏览器映射里没有 | 要改 | 说明“/名字 还在执行” |
| F1 内置命令的内核码被包进详情，码表查不到；`/compact` 的 `scheduled` | 要改 | `detail.code` 是内核的码，浏览器按它查；`value` 带内核的值；声明详情 schema |
| F3 `submit` 照字面会清掉执行中打的字 | 要改 | 作为新消息发出，不动输入框；投递方式按到达时 |
| F4 “正在执行”占说明槽、并行、切回丢失、没有取消 | 要改 | 执行中输入框只读、发送键换“取消”，按会话记状态，不占说明位；加 `cancelSlashCommand` |
| F5 插件变化后清单不更新，命令被当话发出 | 要改一半（核实：空闲重新装配会写 `profileChanged`） | 名字不在清单里时发出前先重取一次；装上到重新装配之间服务端也没有这条命令，按普通文字发出与服务端一致 |
| F6 没有会话时“改从快照算”无快照 | 要改 | 没有会话时用内置命令的静态清单 |
| F7 失败码到文案没有表；执行过的失败不该放回；`kind` 不认识的矛盾；`reject.text` 类型 | 要改 | 加码表；执行中文字本来就留在输入框；`kind` 不认识按失败；`text` 是文字值 |
| F8 没有会话时 `/model` 写成“照常” | 要改 | 写成“同现在（选择器停用）” |
| F9 三条通道，没写理由与浏览器侧重名 | 要改 | 写明不走注册表的理由；与内置同名的不列 |
| F10 新文案：没有下一步、缺转圈与英文场景、缺验收 | 要改 | 结果未知的说明写下一步；执行中带转圈；Lab 加中英文场景；视图 Spec 加验收 |

## 切片 1a 实现审查的处理

报告：[`evidences/impl-review-1a.txt`](evidences/impl-review-1a.txt)（一个 Sonnet，3 条）。

| 发现 | 归类 | 处理 |
|---|---|---|
| 1 收口批写下途中到达的外部事实被之后受理的指令抢先（审查者在真实运行时复现） | 要改 | 没开下一次运行时在收口那一项里写到取空，删掉 `#flushInbox`；用例改成“排在这时才受理的 send 前面”，变异检查抓得到（`f29c0fb3c`） |
| 2 句柄坏时丢掉不留诊断 | 要改 | 逐条写 `late-result-dropped`（同 `mount` 里句柄已坏时） |
| 3 缺“runEnded 之后、下一次运行之前”的先后用例，几条收口路径没覆盖 | 要改一半 | 补“收口批开了下一次运行”的先后用例；停止、出错、交出结果都走同一个 `settleBatch`，不逐条补 |

## 设计审查的处理（第 3 轮）

报告：[`evidences/design-review-r3-backend.txt`](evidences/design-review-r3-backend.txt)（B）、[`evidences/design-review-r3-frontend.txt`](evidences/design-review-r3-frontend.txt)（F）。

| 发现 | 归类 | 处理 |
|---|---|---|
| B1 收口途中进收件箱的写入搁着；命令拿到 `next-boundary` | 由切片 1a 与决定 11 消掉 | 1a 已在收口那一项里写空；插件命令只在空闲时开始 |
| B2 失效信号挂在 `Mounts.revoke` 上，空闲撤回、没写 `mount` 的扩展、换 Profile 与重新装配收不到（核实属实：`session.ts` 只在运行中调） | 要改 | 在 `reassembleOnce` 与换 Profile 的 `unmountAll` 之前对将被摘下或换掉的扩展触发 |
| B3 收口后 `waitForRun()` 立刻完成、`running` 仍真，循环空转 | 由决定 11 消掉 | 不提供“等运行结束” |
| B4 取消在等装配期间落空 | 由决定 11 消掉 | 不提供取消 |
| B5 `emit`、`set` 晚于命令里当场生效的会话指令，没写 | 要改 | 写进计划与作者文档 |
| B6 空闲时入队后才判出不写，命令却已交回成功 | 要改 | 等那一项写完再交回，按码返回 |
| B7 应用接线缺持引用与单独的码表 | 要改 | 写进切片 2 |
| B8 Spec 三处对不上：modes 12 的说法、残留的实现句、诊断与 `aborted` 撞名 | 要改 | 照改；收口后的码改成 `slash-command-closed` |
| F1 超时被当确定失败，`/fork` 重发多建会话（核实属实） | 要改 | `slash-command-timeout` 加进 `UNKNOWN_OUTCOME` |
| F2 执行中切走会话，草稿清不掉、只读卡住 | 由决定 11 消掉 | 回车即清空，没有只读 |
| F3 重取清单的位置、并发与失败没定 | 要改 | 宿主收到 `composer.submit` 时、清草稿之前；重取期间忽略再次提交；失败时文字留着并说明 |
| F4 `submit` 效果不能复用 `submit()` | 要改 | 拆出不碰草稿与附件的发送部分，不触发“继续” |
| F5 只读与现有只读来源、取消键的关系没定 | 由决定 11 消掉 | 没有只读与取消 |
| F6 参数里的粘贴块与附件标签 | 接受取舍 | 原样进 `args`，附件不随命令上传，记为已知限制 |
| F7 扩展的 `reject` 没 `text` 时没有说明 | 要改 | 码表里给缺省说明 |
| F8 视图合同字段表、modes 12、“同名不列”没对齐 | 要改 | 照改 |
| F9 执行状态只在发起窗口 | 由决定 11 消掉 | 没有执行状态 |

## 切片 1 实现审查的处理

一个 Sonnet，8 条（重要 1、建议 7），报告在 [`evidences/impl-review-1.txt`](evidences/impl-review-1.txt)；修正在 `da478c834`，四处修正各做了变异，用例都失败。

| 发现 | 处理 |
|---|---|
| 1 写坏的声明（不是数组、项是 null）让命令表抛错，装配失败或重新装配进只读 | 改：先判数组与对象，不合的记 `bad-slash-command-name` 跳过；补用例 |
| 2 关闭后用同一个 `commandId` 重发得记下的成功 | 改：关闭后先得 `session-closed`；补进关闭的用例 |
| 3 收口时先触发信号后封住，信号监听里的 `emit` 被静默丢掉 | 改：先封住再触发；补进时限的用例 |
| 4 `timeoutMs` 为 0、负数、NaN 立刻超时 | 改：不是正数按缺省 30 秒；补用例 |
| 5 `ctx.session` 展开时只求一次值 | 改：展开之后再定义成 getter |
| 6 收件箱条目按有没有 `leaf` 分来源、诊断文案、`run` 脱离对象调用、`fits` 算两次 | 文案、调用方式、`fits` 改；按 `leaf` 分来源不改（字段注释写明了，只有两种来源） |
| 7 写入的队列项不看只读 | 不改，记为已知限制：只读是指令与运行的闸门，命令交回晚于会话进只读的窄情况 |
| 8 测试缺口 | 补了撞名的码与上面四条；其余（只读、开始时句柄已坏、128 条逐出、派生 id 与先后无关等）不补：都是一行判断或已有相邻用例覆盖同一路径 |

## 收口审查的处理（切片 2 到 5）

两个 Sonnet：后端（切片 2、5）5 条（重要 2、建议 3），前端（切片 3、4）10 条（重要 1、建议 9）；报告在 [`evidences/impl-review-2-backend.txt`](evidences/impl-review-2-backend.txt)、[`evidences/impl-review-2-frontend.txt`](evidences/impl-review-2-frontend.txt)。修正在 `f714a387e`，五处修正各做了变异，用例都失败。

| 发现 | 处理 |
|---|---|
| 后端 1 命令里的 `ctx.fork()` 走内核自己的视图，绕过会话表的 `forked` 回调，fork 出的会话不进关系表 | 改：命令里的会话指令经 `SessionEnv.sessions.get` 取宿主给的这个会话的视图发出；测试的会话工具与宿主世界给了只认自己的 `sessions.get`；补 `subagents.test.ts` 一条 |
| 后端 2 `runSlashCommand` 的码表对 `log-broken` 不收详情 | 改：打开会话的码优先（同 `commandErrorsOf`）；补进已有的同码用例 |
| 后端 3 会话表“执行期间持引用”没有用例 | 不补：与其它指令同一个 `#use` 包装，补用例要跨过空闲关闭的真实时长 |
| 后端 4 `slashDetailsMatchKernel` 只核对键 | 不改：内核的拒绝详情类型是 `JsonValue`，收窄只为这条核对不值 |
| 后端 5 模式次序三处各写一份 | 改：`modes.ts` 用共用的 `AGENT_MODE_ORDER`；浏览器的 `MODE_OPTIONS` 带图标，留着 |
| 前端 1 插件命令的路径缺用例 | 补：结果未知沿用指令 id、表外的只读码、重取期间改了草稿；其余（换会话丢弃、`open-session`、`later`、steer 投递）不补，同一条分支已有相邻用例 |
| 前端 2 表外的码显示“发送失败” | 改：只读照通用说明，其余写码（`history.failed`） |
| 前端 3 内置命令的 `slash-command-busy` 没有专门说明；快照到之前的兜底名单在没有模式的会话里列 `/plan` | 不改：都要在一次请求在途或快照到之前的极短窗口里再按，收益小 |
| 前端 4 重取期间改了草稿仍发出旧文字 | 改：重取回来草稿变了就作废这次回车 |
| 前端 5 `scopedText` 比 `isText` 松 | 改：用 nb-ui 的 `isText`、`isTextRef` |
| 前端 6 插件停用后不重取清单 | 改：`extension-revoked` 也重取 |
| 前端 7 组件文档没提插件命令 | 改：菜单一句补上 |
| 前端 8 重取期间没有界面回应 | 不改：重取是一次快照请求，Spec 已定期间不处理回车 |
| 前端 9 错误说明缺下一步 | 改：参数太长、读不到清单两句写下一步；其余是结果状态，不改 |
| 前端 10 换会话后仍沿用结果未知的指令 id | 改：换会话时清掉（`pendingFork`、`pendingContextCommand` 是原有写法，不在本次范围） |
