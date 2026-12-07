---
schema: nbook.task/v2
taskId: t47-agent-slash-commands
status: done
updated: 2026-12-07
---

# Agent 输入框的自定义斜杠命令

## 目标与范围

开发者 2026-12-07：Agent 输入框的 `/` 命令要有注册点。命令可以改变会话（像 `compact`、`new` 这类），也可以执行一段代码逻辑、把结果写进会话。自定义斜杠命令比 Skill 更底层，能力也更大。

合同：待定。会改 [`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md)（“斜杠命令的贡献点由各自的能力定义”一句）、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 22、30、52，以及 [`harness/extensions.md`](../../../../../docs/specs/harness/extensions.md) 与 [`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)（命令跑在会话所在的进程里）。

## 现状（2026-12-07 调研）

- 宿主命令写死在 `packages/neuro-book/src/plugins/agent/web/session-host.ts` 的 `HOST_COMMANDS`（普通会话）与 `OWNED_COMMANDS`（bot 会话）里，浏览器收到 `command.run` 后逐个分派，调远程会话指令。
- nb-agent-ui 已有 `ComposerCommandEntry`（名称、说明、参数提示）与 `/` 菜单，宿主经 `interaction.commands` 给出可用的名字；视图这层不用大改。
- nb-harness 的会话指令（`kernel/api/host.ts` 的 `CommandMap`）已有 `send`、`enqueue`、`notice`、`compact`、`reload`、`clear`、`fork`、`rewind`、`abort`、`changeSettings`、`setTitle` 等。扩展能写自己的事件（`conv`、`ext`），`render` 决定给模型看的文字，状态由日志归约，回退、fork、重启之后都对。
- nb-agent-ui 的对话记录现在跳过所有扩展事件（`kernel-transcript.ts` 的 `isExtensionEvent`）：命令写进会话的结果目前在界面上看不到，要补一种显示。
- 参照：pi 的 `registerCommand(name, {description, getArgumentCompletions?, handler(args, ctx)})`。`ctx` 只在命令里有新建、分叉、跳转分支、压缩、`waitForIdle`（放在事件处理函数里会死锁）；`sendMessage` 写自定义消息（`display`、`triggerTurn`、投递方式 steer、followUp、nextTurn），`appendEntry` 写不进模型上下文的状态。

## 开发者的决定（2026-12-07）

1. 命令挂在 Agent 扩展上：`defineExtension` 里登记，只有装了这个扩展的会话才有这条命令；命令能读扩展状态、写扩展自己的事件。插件经现有的 `agent.extensions` 贡献。
2. 现在写死在宿主里的 `/compact`、`/new`、`/fork`、`/rename`、`/model`、`/plan`、`/mode`、`/reload`、`/clear` 一起迁过来，变成内置扩展登记的命令，只留一条执行路径；bot 会话能用哪些命令也由同一套规则决定。
3. 第一版只给插件（含内置），用户级 Profile、用户扩展里不能写命令；用户要时写本地插件。

4. （计划第 2 版的待确认）没有会话时只认 `/new`、`/model`，由浏览器照清单直接做；其余命令提示“还没有对话”，`/plan`、`/mode` 照现在先记下、第一次发送时提交。
5. 命令能调模型（`ctx.complete`），费用记进会话。
6. 接受 modes 输出 12 的变化：没有 Agent 模式的会话里没有 `/plan`、`/mode`，打出来按普通文字发出。
7. （设计审查之后，2026-12-07）内置命令由 `nbook.agent` 在宿主登记，与扩展的命令进同一份清单，不受 Profile 排除插件扩展的影响；改会话的内置命令走同一个 `runSlashCommand`，`/new`、`/model` 照现在在浏览器里做。取代决定 2 的“变成内置扩展登记的命令”。起因：后端审查 B6（`pluginExtensions` 排除会连内置命令一起排掉）、前端审查 F1–F3（纯界面命令经服务端往返）。
8. （同上）第一版不给命令调模型，另开 Task；取代决定 5。起因：后端审查 B1（内核没有带会话记账的单次请求）。
9. （同上）命令写进会话的内容第一版不在对话里显示，另开 Task。起因：前端审查 F4、F5（运行中写的那一行会被整轮收起折进过程，渲染器匹配没有实现途径）。
10. （2026-12-07）确认计划第 4 版，含插件命令执行中的交互：输入框保留原文、只读，发送键换成带转圈的“取消”，执行状态按会话记；同意第 3 轮审查在后台跑、同时开工切片 1a（开发者：“可以，按这个推进”）。
11. （2026-12-07，第 3 轮设计审查之后）缩小第一版：插件命令只在会话空闲时执行（运行中打出来提示运行中不能执行）、时限最长 60 秒、不提供“等运行结束”；浏览器里插件命令按发送处理，回车即清空输入框，结果与失败在输入框上方说明一句，不做只读与取消（取代决定 10 里的执行中交互）。内置命令不受影响。之后不再做设计审查，靠每片的实现审查。起因：三轮设计审查（30、22、17 条）在“插件命令执行中的浏览器状态”与“运行中、写入流程之外执行的时序”上每轮都有新问题。

## 当前状态（2026-12-07）

- 完成：合入 master `eb20b4128`（合入前把 master 并进分支 `9d3e2ddc1`，分支 worktree 已删）；Spec 晋升 `dbcfaa616`（去掉斜杠命令条目的 planned，conversation、modes、agent-conversation-view 补实现入口与合同测试；harness 两份整份仍是 planned）。收口实现审查两份（后端、前端各一个 Sonnet）的处理与逐句核对在 `plan.md` 末尾与 `evidences/promotion-check.txt`。收口验证：nb-harness 与 nb-agent-ui 的类型检查与测试、neuro-book `tsc`/`vue-tsc`、受影响的 bun 与 vitest 测试、四份 e2e 通过；失败项逐条复核为负载或原有偶发（Lab 冷启动未就绪 19 条、服务端子进程停止超时、explorer 改名偶发，单独重跑或对照 master 都过）；并 master 后再跑类型检查、agent 与 bots 测试、四份 e2e，4 条在负载 50 以上挂在“正在打开”，负载 9 时重跑通过，master 对照同样通过。
- 执行位置（已删）：`.worktree/w00032-t47-slash-commands`，分支 `feat/w00032-t47-slash-commands`（一次性探针已挪出 worktree，源码副本在 `evidences/probe-t47.test.ts.txt`）。
- 切片 1a 提交 `fc405bb62`：收件箱条目带来源，经 `SessionCore.takeInbox` 取出（写它的扩展已不参与的丢掉、写 `late-result-dropped`）；收口批在 `runEnded` 之后带上收件箱里排着的外部事实；收口批写下途中到达的，在 `#finish` 没开下一次运行时排一项写出。验证：新增 4 条用例（只压缩的运行、最后一步之后到达且 JSONL 重开后还在、`runEnded` 反应里到达、撤回后丢掉）；nb-harness 整包 1256 条通过（负载约 13），`tsc` 通过；三处变异（去掉收口批的写出、收口后的补写、撤回过滤）各有用例失败，恢复后通过。实现审查（一个 Sonnet，3 条）处理完：收口批写下途中到达的在收口那一项里写空（`f29c0fb3c`），处理见 plan.md 末尾。
- 切片 5 提交 `a1cc5ad85`（端到端）：e2e 测试插件 `test.slash-command` 的 `/note`（写一条给模型看的事件，交回 `submit` 效果）；`e2e/agent-slash-commands.e2e.ts` 在真实浏览器里从菜单选中、执行，核对笔记进了模型请求、交回的话作为新消息发出、拒绝显示插件给的话，一遍通过（负载约 22）。
- 切片 4 提交 `c2ad9d384` 等（插件命令在浏览器里）：nb-agent-ui 加 `interaction.slashCommands`（列在登记的命令之后，同名不列）；`session-host.ts` 的 `pluginCommand`（清空输入框、“正在执行”说明只在还是它时被换掉、结果未知沿用指令 id、界面效果按 TypeBox 校验、文字引用补命名空间）、`deliver()` 从 `submit()` 拆出、`/名字` 不在清单里先重取（`retryWithFreshList`）；新文案 `conversation.slash.*`（中英）；Lab 场景 `plugin-commands`（只留中文：输入框夹具不认 `labLocale`）。验证：dom 1 条、宿主 4 条、Lab e2e 1 条（另跑了相邻的“空闲”一条）；`vue-tsc` 通过；五处变异各有用例失败。
- 切片 3 提交 `9e542e9d6`、`a2a0c1867`（内置命令迁移）：浏览器的 compact、reload、clear、fork、rename、plan、mode 改调 `runSlashCommand`，宿主命令转交的拒绝摊平成内核的码、照原码表说明；`slash-command-timeout` 进 `UNKNOWN_OUTCOME`；命令清单取自快照（快照到之前与没有会话时沿用原两张名单），没有模式的会话里没有 `/plan`、`/mode`（modes 输出 12 的 planned 句）；模式显示名改用 `AGENT_MODE_NAMES`，删了 locales 里三个旧键。验证：`session-host.test.ts` 159 条（迁移了 4 个按方法名注入故障的代理到 `runSlashCommand`，改写“没有模式的会话”一条到新规则）、`agent-conversation.e2e.ts` 与 `bots-chat.e2e.ts` 48 条通过；`tsc`、`vue-tsc`（web、browser-test）通过；三处变异各有用例失败。
- 切片 2 提交 `1eefdfde3`、`87db13ca0`（应用接线）：`backend/slash-commands.ts` 的宿主命令（compact、reload、clear 只在有归属的会话、fork、rename、plan、mode 要模式扩展）与保留名 `new`、`model`；远程方法 `runSlashCommand` 与码表（合同不升版本）；快照的扩展命令补文字引用的命名空间；会话表视图执行期间持引用；模式显示名 `AGENT_MODE_NAMES` 放进 shared（浏览器在切片 3 改用它）。验证：`sessions.test.ts` 2 条经远程的用例、`slash-commands.test.ts` 1 条真内核用例；nb-harness 受影响 708 条、neuro-book 受影响 2441 条通过（`workspace-files.test.ts` 一条全量时偶发失败，单独连跑三遍都过，与本改动无关）；`tsc` 与 `vue-tsc`（web）通过；五处变异各有用例失败。插件扩展的贡献 id 要在插件 id 之下（与插件同名时没装上，用例里踩过）。
- 切片 1 提交 `e02424d03`（内核）：`api/slash.ts` 的公开类型、`session/slash.ts` 的命令表（现算）与登记诊断、`runSlashCommand`、两种上下文、收口与写入；收件箱条目可带命令开始时的叶子，写出前再判。验证：`session/slash.test.ts` 18 条；nb-harness 内核 640 条通过，`tsc` 通过（含 neuro-book 后端与 nb-agent-ui）；16 处变异各有用例失败，恢复后通过。与计划不同的两处：文件放在 `session/`（目录边界不让 `dispatch/` 依赖 `run/`）；宿主命令的名字也算保留（extensions 输出 37 补了半句）。没有用例的一处：收件箱写出前判叶子（运行中回退、切分支、清空都被拒，到不了），留作防御。实现审查（一个 Sonnet，8 条）处理完：`da478c834`，处理见 plan.md 末尾；内核 642 条通过。
- 切片 0 探针做完，结论在 [plan.md](plan.md) 的“切片 0 探针结果”。发现一个现有问题：运行在最后一个边界之后收口时，收件箱里的外部事实不写出，关会话时丢失（`mount` 今天就会丢），排成切片 1a 单独修。
- Spec 草稿已在 master 上（`93cbf0a86`，都标 planned）。
- 两轮设计审查做完（第 1 轮后端 16、前端 14，第 2 轮后端 12、前端 10，都没有阻断；报告在 `evidences/design-review-*.txt`，处理见 [plan.md](plan.md) 末尾），第 3 轮之后开发者决定缩小第一版（决定 11），计划改成第 5 版、Spec 草稿照改，不再做设计审查；下一步切片 1（内核）。

## 下一步

无。后续能力另开 Task：命令调模型并记费用（t48）、命令写进会话的内容在对话里显示（t49）。
