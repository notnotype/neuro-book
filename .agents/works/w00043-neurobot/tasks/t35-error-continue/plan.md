# w00043 t35 实施计划（草稿）：bot 出错后接着聊

状态：草稿，子代理 2026-12-12 写；未交开发者确认。依据代码与 Spec 读的是 master 13fcebd92。
探针结论写在“附：探针”一节（真实内核），标“从代码推断”的是没跑过的。

## 1. Context

问题（research/2026-12-12-bot-experience/daily.txt“503 与重复消息”）：模型端连续回 503 时，缺省重试 10 次约 56 秒后放弃，
气泡写“网络连接出错，请稍后重试”，界面上没有“重试”也没有“继续”；用户只能重打一遍，内核 `mergeAdjacentUsers`
把两次的话拼成一条 user 消息发给模型（模型以为用户连说两遍）。同一种“最后一条是用户话、没有回复”的状态，服务端重启中断后
界面给“继续”，继续时那句话只发一次。

开发者 2026-12-12 已定（“同意，就这么走”）：
1. 重试用完、运行出错结束后给用户“继续”，走现有的继续通路，同一句话只发一次；bot 档不放开“重试”（bot 档不改写历史照旧）。
2. 错误文案按真实原因写（服务端繁忙 503/529 与网络断开分开），重发进度放进气泡。
3. 缩短等待。

依据：docs/specs/harness/runtime.md 输出 4、8、62–69、104、106、108、117；docs/specs/agent/conversation.md 输出 9、15、18、25、50、52；
docs/specs/ui/agent-conversation-view.md“输入框与待处理区”；docs/specs/agent/run-guards.md 设置表与输出 4；docs/specs/harness/models.md 输出 18；
docs/specs/bots/view.md 非目标。

### 现状（核实过的事实）

- 出错收口写什么：loop.ts 不再重发时写 `modelFailed{request, kind, status?, message?, partial?, usage}`（最后一条，不带 `retry`）、
  `turnEnded{reason: "error"}`、`runEnded{reason: "error", error: {kind, code?}}`，同一个写入批（runtime 输出 8）；`runEnded.error` 不带 `status`，
  `status` 只在 `modelFailed` 里。收口批同时关门（`wakeGate{open:false}`，输出 117），会话回到空闲（快照 `idle`）。探针 P1 核实。
- 内核其实已经能接着跑出错的那一轮：`start`（commands.ts `startCommand` → `continueDrafts(…, "any")` → permissions.ts `continuableEnded`）
  接受叶子上最后一次对话运行以 `error`、`aborted`、`interrupted` 收口且最后一轮没以 `completed` 结束的，开一次没有新输入的“继续”运行
  （`runStarted{by}`、`turnStarted{inputId: null}`）。这正是 runtime 输出 4 的合同；run-guards 输出 4（`cost-limit` 后“调高上限后 `start` 接着跑”）
  已经依赖它。探针 P1：503 收口后 `start` 成功，第三次请求里 user 只有一条“你好”。
- `resume` 不接着跑出错的：`releaseWhileIdle` 用 `continueDrafts(…, "interrupted")`，runtime 输出 106 明写“被停止与出错的运行不接着跑，要接着跑用 `start`”。
  这条排除在 t14 计划里只有一句结论，没有记录的理由（w00043 t14 plan.md 第 54 行）。
- 界面为什么不给“继续”：nb-agent-ui 的 kernel-transcript.ts 只记 `interrupted`（`runEnded.reason === "interrupted"`），session-host 的
  `composer.resume` 与“继续”的合并路径都只看它；出错收口不触发。`run.continue` 在没有留着的话时走的就是 `remote.start`
  （session-host.ts `case "run.continue"`），所以只要界面认出“出错可继续”，现有通路直接可用。
- 出错文案：classify.ts 把 408/502/503/504/52x 归 `network`，529 归 `provider`（可重发），流中断（无状态码）归 `network`；
  转录器按 `runEnded.error.kind/code` 取 `harness.error.*` 文案，不看状态码（omp-failures.test.ts 的归类表）。
- 重发进度：快照 `status.retry = {attempt, max, resumeAt}`（runtime 输出 65），转录器原样放进 `KernelRun.retry`，只有 AgentStatusBar 画
  “重发 3/10，1 秒后”；等重发期间每次失败都写带 `retry` 的 `modelFailed{kind, status?}`，转录器丢掉它的半截，不留原因。
- 等待：`nbook.agent/modelRetries` 缺省 10（0–20）；`nbook.models/streamFirstEventTimeoutSeconds` 与 `streamIdleTimeoutSeconds` 缺省 300（0–3600）。
  首事件超时由 omp.ts 自己计时，到时交回 `network`、码 `first-event-timeout`、`retryable: true`（models 输出 18），内核照普通可重发失败重发。
  所以模型端一直不出第一个事件时，最坏要 11 × 300 秒 + 退避（0.5+1+2+4+8+8×5 ≈ 55.5 秒）≈ 56 分钟才收口。这一档是从代码算的，核实了
  缺省值、超时的 `retryable`、重发不看码这三处，没有实跑一小时。缺省值的来历：10 次照 omp，300 秒是 pi-ai 的代码常量（w00032 t27 README 第 28 行、plan.md 第 162 行）。

### 工作方式与约束

内核改动小（一条 `resume` 规则、一条首事件超时的重发上限），主要在 nb-agent-ui 与应用的 session-host。内核那两处碰运行收口与重发时序，
实施后按“快速审查”派一个 Sonnet reviewer；界面部分派前端 reviewer。e2e 用 `packages/neuro-book/e2e/support/agent-endpoint.ts` 的假端点
（已支持 `{status: 503}`）。不调真实模型。

## 2. 技术选型

无通用问题。倒计时、文案插值沿用 nb-agent-ui 已有的 `ctx.now` 与 `agentRef(key, params)`。

## 3. 关键设计

### 3.1 什么时候给“继续”（规则，内核与界面同一个判据）

推荐：界面给“继续”的条件 = 内核 `start` 能接着跑的条件里“出错”与“中断”两种：
叶子上最后一次对话运行（只压缩的运行不算）以 `error` 或 `interrupted` 收口，且它的最后一轮没以 `completed` 结束。

- 只给最后一轮：内核只接着跑叶子上的 `lastChat`；之后又有一次正常结束的运行，前面出错的那轮就不再可继续。界面跟内核同一个判据，不另造。
- 不按 `retryable` 筛、所有出错都给：不可重发的几类恰恰是用户能在外面修好再接着跑的（`quota` 充值、`auth` 改密钥、`cost-limit` 调高上限——
  run-guards 输出 4 已经这样写、`no-model` 绑模型）。没修就点继续，代价是一次立即失败的请求（`no-model` 这类在 `start` 受理前就以码拒绝，
  不发请求），按现有 `conversation.continue.failed` 说明。区分在文案上做（3.4）：这几类的文案说“改好后按回车继续”。
- `context_overflow`：内核已经自己压缩重发过一次才收口；用户 `/compact` 或 `/clear` 之后继续是唯一的接着跑办法，所以照给。注意 `/clear` 会清掉
  `lastChat`（kernel-state.ts 的 `contextCleared`），清空之后不再可继续，界面同步（转录器已有这一句）。
- `result-missing` 这类“轮已 completed、运行 error”的不给（内核也不接）。
- 被用户停止（`aborted`）的：本 Task 不动，仍不给“继续”（开发者只定了出错；停止是用户主动的，conversation 输出 9 只给中断）。

### 3.2 出错后用户直接发新话

推荐：不变，仍是新的一轮（`send`），与“中断后写了字走 `send`”（conversation 输出 9）一致。理由：
- 模型侧看到的与“先续那一轮再插话”相同：两条相邻的 user 被 `mergeAdjacentUsers` 拼成一条（“你好⏎⏎新话”）。区别只在日志里是新的一轮还是同一轮，
  先续再插话要两步指令、多一个竞态（合并路径里已有的 `runResult` 判断），换不来模型侧的差别。
- 重复的根因是用户没有别的路只能重打；出错后输入框占位写“按回车继续”、发送键换成继续之后，用户不需要重打。写了不同的话就该是新话。
- 不做 daily.txt 的 C（同文去重）与 D（拼接处加系统注记），开发者已经选了 A。

有留着的话时（conversation 输出 50 的表）：出错与中断同样处理——“合并”先 `start` 再合并发；“保留”“按排队顺序”走 `resume{mode}`，
需要 3.3 的内核改动，内核先接着跑出错的那轮再放行。

### 3.3 packages/nb-harness/src/kernel/run/（内核）

两处，都很小。

(a) `commands.ts` 的 `releaseWhileIdle`：用户的 `resume`（以及空闲时的 `release`）也接着跑出错收口的运行。
- 现在 `continueDrafts(host, issuer, "interrupted")`；改成第三个参数按发出者取：用户取 `"interrupted-or-error"`，会话、宿主仍是 `"interrupted"`。
  `continueDrafts` 的 `which` 加这一种：`last.end` 是 `interrupted` 或 `error` 时可接；`aborted` 仍只给 `start`。
- 为什么只放开用户：会话与宿主的 `resume` 是程序发的（子代理 `agent_send` 不带话时“能 `start` 就先 `start`，再 `resume`”），它们要接着跑出错的
  已有 `start` 可用；让它们的 `resume` 也自动续出错的运行，可能在服务商故障时形成程序间的重试环。权限表（输出 108）不变：`resume` 本来就是
  “用户全部”。门（输出 117）不变：用户的 `resume` 开起运行就开门，已在列。
- 推迟的 `resume`（输出 104，“不接着跑刚收口的这次运行”）不变。
- 不改：`start` 的合同（输出 4）已覆盖出错；`recover.ts` 与出错收口批（`end`）不改。

(b) 首事件超时的重发上限（见 3.6 的数字）：`retry.ts` 加 `FIRST_EVENT_TIMEOUT_RETRIES = 1`，与 `EMPTY_REPLY_RETRIES` 同一类写法；
`retryDelay(response, retries, policy)` 之外，`loop.ts` 对话请求的重发分支与 `model-call.ts` 的 `modelCaller` 循环各记一个“连续首事件超时的次数”，
码是 `first-event-timeout` 且已重发过 `FIRST_EVENT_TIMEOUT_RETRIES` 次时不再重发、按输出 8 收口；有一次不是这个码的失败或有回复写下就清零。
`modelFailed.retry.max` 照写 `policy.maxRetries`：按首事件超时的上限另算分母会让界面上的“第 n/max 次”跳动；首事件超时不再重发时直接收口，界面最后看到的是出错块，不需要分母准确。
- 理由：首事件超时一次已经等了整整一个超时（推荐 120 秒）；同一服务连续两次两分钟不开口，再等 9 次只是把用户卡在“生成中”。快速失败的 503 不受影响。
- 不改 `classify.ts`：`kind` 是跨包合同（`runResult`、子代理卡片、nb-story 的归类都读它），重发判断也不看 `kind`；界面按 `status` 细分就够（3.4）。

### 3.4 packages/nb-agent-ui/src/kernel-transcript.ts（转录器）

(a) 可继续：把 `interrupted()` 换成 `continuable(): "interrupted" | "error" | null`（导出类型同名改），按 3.1 的判据算：
- 记“叶子上最后一次对话运行”的 `{end, lastTurnCompleted}`，照内核 kernel-state.ts `reducePathKernel` 的 `lastChat` 写法：`runStarted` 只在
  `kind !== "compact"` 时开新的一条；`turnStarted` 把 `lastTurnCompleted` 置假；`turnEnded` 按 `reason === "completed"` 置；`runEnded` 只在
  `runId` 对得上时记 `end`；`contextCleared` 清空。`turnEnded` 要从 `IGNORED` 里拿出来。
- 现有代码的一处偏差要一起改：只压缩的运行 `runStarted` 与 `runEnded` 都会把 `interrupted` 清成假（第 698、709 行）；内核的 `lastChat` 不看
  只压缩的运行。改后“出错 → `/compact` → 继续”能用（`context_overflow` 的正路）。
- `continuable()` 为 `"error"` 时还要求 `run().status === "idle"`（运行中不给），与现在 `resume` 的用法一致。

(b) 出错原因带状态码：转录器在 `modelFailed`（`purpose` 是 `turn`）时记下最后一次失败 `{kind, status?, code?}`：带 `retry` 的记成“在重发的原因”，
不带的记成“收口的原因”；`runEnded{error}` 合成错误块时，`error.kind` 与记下的收口原因一致就用它的 `status` 选文案。不改 `runEnded` 的数据
（不改日志格式）：两条在同一个写入批里，路径重建与实时帧都先读到 `modelFailed`。
- `errorText(error, pinned, status)` 的选法（新键在 `harness.error` 下，zh-CN 与 en-US 都加）：
  | 条件 | 键 | 文案（zh-CN 草稿） |
  |---|---|---|
  | `network` 且 status 503，或 `provider` 且 status 529 | `overloaded` | 模型服务繁忙（{{status}}），这次没有回复。 |
  | `network` 且 status 502、504、52x | `gateway` | 模型服务的网关出错（{{status}}），这次没有回复。 |
  | `network` 且 status 408 | `requestTimeout` | 模型服务处理超时（408），这次没有回复。 |
  | `network` 且没有 status（流中断、连接被重置） | `disconnected` | 和模型服务的连接断了，回复没有收完。 |
  | `provider` 且 status 500 | `providerStatus` | 模型服务出错（{{status}}）。 |
  | `rate_limit` | 原 `rateLimit` 改文案 | 模型服务请求太频繁。 |
  | `quota` | 原键改文案 | 模型服务的额度已用完。充值或换个模型后可以继续。 |
  | `auth` | 原键改文案 | 模型服务的密钥缺失或无效。在设置里改好后可以继续。 |
  | 码 `first-event-timeout` | 原 `kernel.error.firstEventTimeout` 改文案 | 模型服务一直没有开始回复。 |
  其余（`context_overflow`、`local`、各个码）不变。错误块不写“按回车继续”：它是历史，之后的运行正常结束后它仍在，那时这句就错了；
  “按回车继续”只写在输入框的占位文字里（3.5），它跟着 `continuable()` 出现与消失。要用户先处理的几类写“改好后可以继续”，与现有 `costLimit`“调高上限后可继续”同一写法。
- `ErrorMessageView` 不改形状（`message` 是 Text，带参数的引用照样放得进去）；`retryable` 保留（AgentRawView 在用）。

(c) 重发的原因进 `run().retry`：`KernelRun.retry` 由 `JsonValue | null` 改成
`{attempt: number; max: number; resumeAt: number; cause: {kind: string; status?: number; code?: string} | null} | null`；`cause` 取记下的“在重发的原因”，
只在对话请求重发时有（压缩与审批的重发 `phase` 不变、`purpose` 不是 `turn`，`cause` 为 null）。`runStarted`、`assistant`、`runEnded` 时清掉。

### 3.5 packages/nb-agent-ui/src/vue/（视图）

(a) 输入框：`ComposerView.resume: boolean` 改成 `resume: "interrupted" | "error" | null`（调用方：session-host，Lab 的 composer-host.ts、view.scenes.ts、composer.scenes.ts 三处，一起改）。
`AgentConversationComposer.vue` 的 `resuming` 读 `resume !== null`；占位文字按原因分：
- `error`：`composer.placeholderResumeError`“上一轮出错了。按回车继续，或输入内容后发送”；与留着的话同时：`placeholderResumeHeldError`
  “上一轮出错了，排队的话已暂停。按回车继续”。
- `interrupted` 照旧。发送键换成继续、空着回车发 `run.continue`、写了字照常发送，与中断相同（ui/agent-conversation-view.md 第 345、348、352 行那几条）。
- 发送键的标题与读屏文字同占位文字的动作（已有规则）。

(b) 气泡里的重发进度：`AgentConversationTurn.vue` 在这一轮是最新一轮、`turn.status === "running"`、`ctx.run.retry !== null` 时，在助手一侧的块末尾
画一行（新组件 `AgentRetryNotice.vue` 配同名 `.md`，或直接在 turn 里一个块，按组件规范定）：提醒色小字、转圈图标、
“<原因>，{{seconds}} 秒后重发（第 {{attempt}}/{{max}} 次）”，`seconds` 用 `ctx.now` 现算（与状态栏同一个算法，抽成一个纯函数共用）。
原因短语（`harness.retry.*`）：`overloaded`“模型服务繁忙（503）”、`gateway`“网关出错（502）”、`disconnected`“连接断了”、`rateLimit`“请求太频繁”、
`firstEventTimeout`“模型服务没有开始回复”、其余“请求失败”。键的选法与 3.4(b) 共用一张表（同一个函数给错误块与重发行，各取各的键组）。
- 数据属性：这一行 `data-retry-notice`，带 `data-attempt`、`data-max`；e2e 只认它，不认文字之外的元素类型。
- 重发等完、下一次请求开始后 `retry` 去掉（runtime 输出 65），这一行消失；不做“已重发 n 次”的常驻记录（次数与原因在请求查看器里有）。
- 状态栏的“重发 3/10，1 秒后”保留：这一轮滚出视口时它是唯一的提示；两处同一个数据，不会对不上。
- 进动效：出现与消失淡入淡出，用现有 token；减弱动效下直接出现（仓库记忆“界面不写说明、要有动效”）。

### 3.6 等待的缺省值（nbook.models、nbook.agent 设置）

推荐（bot 与普通会话不分开，理由在后）：

| 设置 | 现在 | 推荐 | 依据 |
|---|---|---|---|
| `nbook.models/streamFirstEventTimeoutSeconds` | 300 | 120 | pi-ai 的说明写 100、120 秒（t27 计划第 162 行）；推理模型隐藏思考时第一个内容事件会晚到，不压到 60 |
| 首事件超时的连续重发 | 跟 `modelRetries`（10） | 至多 1 次（3.3 b） | 一次超时已等满 120 秒 |
| `nbook.agent/modelRetries` | 10 | 5 | 快速失败（503）的退避 0.5+1+2+4+8 = 15.5 秒、共 6 次请求；现在 56 秒 |
| 退避（0.5 秒翻倍、封顶 8 秒）与 `retry-after` 上限 5 分钟 | — | 不变 | 不是等太久的来源 |
| `streamIdleTimeoutSeconds` | 300 | 不变 | 中途卡住时气泡里已有半截文字，不是“什么都没有”；没有证据，不顺手改 |

结果：一直 503：约 16 秒后出错气泡加“继续”（现在 56 秒）；模型端一直不开口：2 × 120 + 0.5 ≈ 4 分钟（现在约 56 分钟），期间气泡里写
“模型服务没有开始回复，… 秒后重发（第 1/5 次）”，停止键一直可用。

不分 bot 与普通会话：两个设置都是用户层全局设置，分档要么加 Profile 字段、要么加第二组设置，换来的差别只在缺省值；等待长的根因是首事件超时，
两档相同；两档都有了“继续”，失败早一点的代价都只是按一次回车。子代理与后台会话没人看着，重试次数少一点意味着更早以出错交回父会话，
父会话可以 `agent_send` 或 `start` 再跑（子代理合同已有），可以接受；这一条写进“风险”。

改缺省值的影响：没改过这两个设置的用户随新缺省生效（设置只存改过的值，从代码推断，实施时在 settings store 核对一次）；改过的不动。
要搜按旧缺省写的测试与文档（`agent.test.ts` 里有 `streamFirstEventTimeoutSeconds`、memory-store 的 300、run-guards 表），按“给已有接口改缺省值时先搜调用方”。

### 3.7 packages/neuro-book/src/plugins/agent/（应用）

- `web/session-host.ts`：`composer.resume` 取 `target.transcript.continuable()`；`continueRun` 合并路径里 `idle && transcript.interrupted()` 改成
  `continuable() !== null`（出错与中断都先 `start`）；`case "run.continue"` 不用改（没有留着的话时本来就走 `start`）。
- 不加新的远程方法；不改 `nbook.bots`。bot 档的 `canMutateHistory` 照旧为假，“重试”消息操作在 bot 档仍不出现。
- `locales/` 不动（文案都在 nb-agent-ui 包里）；`shared/settings.ts` 改 `modelRetries` 缺省；`plugins/models/shared/settings.ts` 改首事件超时缺省。

### 3.8 普通会话

推荐普通会话同样得到“继续”，三条理由：
1. 同一个转录器、同一个输入框，分档要专门写“bot 才给”，而中断后的“继续”本来两档都有，出错不给反而不一致。
2. “继续”与“重试”做的事不同：重试是回退到那次请求之前再跑（`rewind` + `start`，开新分支，之前做过的工具调用要重做）；继续接在出错处跑，
   工具已成功的结果留着（探针 P4：工具成功后 503，`start` 之后不重放工具）。出错前已经改过文件的那一轮，继续才是对的；想换个回答时用重试。
3. 普通会话出错同样会遇到“重打一遍被拼接”的问题。
两者并存：重试仍是消息上的操作（只有可改写历史的档有），继续在输入框（两档都有）。不在错误块上另放按钮（见待确认 2）。

## 4. Spec 与文档改动

全文草稿见同目录 spec-diff.txt。摘要：
- harness/runtime.md：输出 106 用户的 `resume` 也接着跑出错的；输出 62 加首事件超时连续至多重发 1 次；验收两条。
- agent/run-guards.md、models/service.md：`modelRetries` 10 → 5，首事件超时 300 → 120。
- agent/conversation.md：输出 9 扩到出错（规则同 runtime 输出 4，被停止的不算，普通会话与 bot 相同）；输出 15、18 原因与气泡里的重发；输出 50 表的一行；输出 52 补“继续不算改写历史”；验收两条。
- ui/agent-conversation-view.md：`composer.resume` 改成原因、`run.retry` 的形状、气泡里的重发行、错误块文字来源；验收两条。
- bots/view.md：非目标补一句。
- 组件说明：`AgentConversationComposer.md`、`AgentConversationTurn.md`（与新组件的 `.md`，如果单独成组件）同步。
- CHANGELOG `[Unreleased]`：出错后可继续、错误按原因写、重发进度进气泡、缺省等待缩短（用户可见）。

## 5. 切片

1. 内核（3.3）：`commands.ts` 的 `resume` 规则；`retry.ts`、`loop.ts`、`model-call.ts` 的首事件超时上限。测试写在 `run/buffer.test.ts`（`start`、`resume`
   在出错叶子上的四种发出者）与 `run/retry.test.ts`（真实 OMP 加本机端点的 503 用完后 `start`、首事件超时两次收口）。提交 1。
   自跑：`bun test packages/nb-harness/src/kernel/run/buffer.test.ts packages/nb-harness/src/kernel/run/retry.test.ts packages/nb-harness/src/kernel/run/control.test.ts`，
   再 `bun run test:affected`。
2. 转录器（3.4）：`continuable()`、`lastChat` 的镜像、原因记录、`errorText` 按状态码、`run().retry.cause`；文案键 zh-CN 与 en-US。测试在
   nb-agent-ui 的 kernel-transcript 测试（按事件序列喂：503 收口、只压缩的运行之后、`/clear` 之后、`result-missing`、带 retry 的 503 之后的 `run()`）。提交 2。
3. 视图（3.5）：输入框的 `resume` 原因与占位、气泡里的重发行（组件、`.md`、Lab 场景：`host-resume` 加一个出错的、新加“等重发”的 turn 场景）。
   dom 测试。提交 3。
4. 应用（3.7）与缺省值（3.6）：session-host 接 `continuable()`；两个设置的缺省；按旧缺省写的测试与文档。`session-host.test.ts` 补出错的一例
   （输出 50 表的那一行）。提交 4。
5. e2e（6、7 节列的两条）与 Spec 晋升、CHANGELOG。提交 5。

每片做完派审查按“快速审查”（切片 1）与前端审查（切片 3）。

## 6. 验收映射

| Spec 条目 | 测试 |
|---|---|
| runtime 输出 4（出错可 `start`，那句话只发一次） | `run/retry.test.ts` 新例：真实 OMP 适配器、本机端点 503 用完，`start` 后最后一次 HTTP 请求的 user 只有一条“你好”（探针 P1 的形状） |
| runtime 输出 4（工具成功后出错，继续不重放工具） | `run/buffer.test.ts` 新例：测试模型、`toolStarted` 只有一次、续跑请求以工具结果结尾（探针 P4） |
| runtime 输出 106（用户 `resume` 续出错的；会话、宿主不续） | `run/buffer.test.ts`：出错叶子上用户 `resume` 写 `runStarted`+`turnStarted{inputId:null}`；会话身份 `resume` 得 `nothing-to-resume`；被停止的叶子上用户 `resume` 不续（回归） |
| runtime 输出 62（首事件超时上限） | `run/retry.test.ts`：测试模型连续两次 `first-event-timeout` 共两次请求、以该码收口；超时、503、超时三次都重发；`ctx.model` 一例 |
| run-guards 设置表缺省 | `agent.test.ts` 读缺省值的那一例改数 |
| conversation 输出 9（出错给继续、只最后一轮、`/clear` 后不给、只压缩后仍给） | nb-agent-ui kernel-transcript 测试四例；`session-host.test.ts`“继续”一例；e2e `bots-chat.e2e.ts` 新例 |
| conversation 输出 18（原因分开写） | kernel-transcript 测试：503、529、502、无状态码 network、quota、auth 各一例断言文案键 |
| conversation 输出 15、ui“等重发”行 | kernel-transcript 测试（`run().retry.cause`）；`AgentConversationTurn` dom 测试（行的出现、秒数、消失）；e2e `bots-chat.e2e.ts` 新例里断言 `data-retry-notice` |
| conversation 输出 50 表（留着的话加出错） | `session-host.test.ts` 表的那一行加出错一例（合并走 `start` 再 `send{replaces}`；保留走 `resume{keep}`） |
| conversation 输出 52、bots/view 非目标 | e2e `bots-chat.e2e.ts` 新例里断言没有“重试”消息操作 |
| 普通会话同样有继续 | e2e `agent-conversation.e2e.ts` 新例 |
| ui 验收（`resume: "error"` 占位、重发行） | `AgentConversationComposer` 与 `AgentConversationTurn` 的 dom 测试；Lab 场景截图 |

e2e 新例的形状（假端点 `/script` 排 `{status: 503}`，设置写 `nbook.agent/modelRetries: 1` 让重发 1 次就用完，等待 0.5 秒，不靠真实长等）：
- `bots-chat.e2e.ts`：“t35：503 用完后继续”。排 503、503、文字回复；对星璃说“你好”；等 `[data-retry-notice]`（第 1/1 次）出现；等出错块文字含“繁忙（503）”；
  断言占位文字是出错那句、消息上没有“重试”；空着回车；等回复；读 `/requests`，最后一次请求的 user 里“你好”只出现一次。
- `agent-conversation.e2e.ts`：“t35：普通会话出错后继续”。同上的端点脚本，断言继续后回复出现、那句话只发一次，“重试”消息操作仍在。
（`[data-retry-notice]` 只出现约 0.5 秒，断言它会因负载不稳；推荐在这一例把重发等待拉长：排 `{status: 503}` 时端点带 `retry-after: 3` 头，
退避取两者大的，行会显示约 3 秒。需要给 `fakeEndpoint` 的 `{status}` 回复加可选 `headers`，一行改动。）

## 7. 验证

- 单元与合同：切片里的命令；`bun run test:affected`（看负载，低于 14 再跑）。
- e2e 合入前跑一次：`bots-chat.e2e.ts`、`agent-conversation.e2e.ts`、`lab-agent-ui.e2e.ts`（Lab 场景改了），3 个文件。开工前在起点各跑一遍记基线。
  实施中只重跑改动覆盖的那一个文件里的新例与失败项。
- 真实页面：交付前在 `nbdev dev start` 起的开发服务上，模型指向假端点，点一遍 bot 档与普通会话的出错、等重发、继续（仓库记忆“交付界面前在开发服务上点一遍”）。
- 未验证边界：真实服务商的 529 与 Anthropic 接口的状态码是否原样到 `status`（omp-failures.test.ts 只测了 openai-completions 的 529）；首事件超时 120 秒对
  隐藏思考的推理模型是否够（没有真实模型数据）。

## 8. 测试分工

小任务，主会话自己写，不派 e2e 子代理。

## 9. 不做与风险

不做：
- 被用户停止的运行给“继续”（不在开发者的决定里）。
- 同文去重、拼接处加系统注记（daily.txt C、D）。
- 改 `classify.ts` 的归类或加新的错误类别。
- 错误块上的“继续”按钮（待确认 2）。
- `streamIdleTimeoutSeconds` 的缺省。
- bot 与普通会话分开的重试设置。

风险：
- 子代理与后台会话重试次数少了：服务商抖动超过约 16 秒时它们更早以出错交回。兜底：父会话的 `agent_send`/`start` 能接着跑（runtime 输出 4，
  `run/buffer.test.ts` 已有的用例覆盖子会话出错后父会话 `start`——实施时核对确有这一例，没有就补）。
- 转录器镜像内核的 `lastChat`，两边判据可能分叉（例如以后内核加新的收口方式）。兜底：kernel-transcript 测试里对每种收口方式各喂一遍，
  并加一条“界面给继续 ⇔ 真实内核 `start` 不得 `nothing-to-continue`”的对照测试：用真实内核（nb-harness 的 `createTestSession`）跑出五种叶子，
  把日志喂给转录器，比较 `continuable() !== null` 与 `start` 的结果（排除 `aborted`，界面不给但内核接）。
- 文案里的状态码对用户是否有用：保留在括号里，主要给反馈问题时用；若开发者觉得吵可去掉（待确认 3）。

## 待确认（交开发者）

1. 缺省值：`modelRetries` 10 → 5、首事件超时 300 → 120 秒、首事件超时连续至多重发 1 次。三个数字都是推荐值，依据在 3.6；影响所有会话（含子代理、后台）。
2. 错误块上要不要再放一个“继续”按钮：推荐不放，只用输入框（占位文字加发送键换成继续，与中断一致）。放的好处是更显眼；代价是同一个动作两处入口，
   而错误块是历史（之后的运行正常结束后按钮要消失或变灰），还要在 bot 档说明这不是“重试”。
3. 文案里带状态码（“模型服务繁忙（503）”）：推荐带，方便用户反馈与对照服务商状态页；嫌吵可以只在悬停里给。
4. 用户的 `resume` 放开到出错的（3.3 a）：只影响“有留着的话又出错”时选了“保留”“按排队顺序”的继续。不放开的替代是界面两步（先 `start` 再 `resume`），
   有竞态，推荐放开。
5. 被用户停止的那一轮仍不给“继续”（不在本 Task）：要不要另开 Task。

## 附：探针（真实内核，2026-12-12）

位置：detached worktree `.worktree/w00043-t35-probe`（master 13fcebd92），文件 `packages/nb-harness/src/kernel/run/zz-t35-probe.test.ts`，不提交，已删 worktree。
命令：`cd packages/nb-harness && bun test src/kernel/run/zz-t35-probe.test.ts`，6 例全过（负载 12.5 时跑）。完整输出存为 /tmp/w00043-t35/probe-output.txt。
P1–P3、P5、P7 用真实 OMP 适配器（openai-completions）打本机 Bun.serve 端点；P4、P6 用测试模型。注入时钟，不真等。

- P1（重试 1 次，端点 503、503、文字）：收口批是 `modelFailed{kind: network, status: 503, message}`、`turnEnded{error}`、`runEnded{error: {kind: network}}`
  （不带 status）、`wakeGate{open:false, cause: error}`；快照 `{state: "idle"}`。用户 `resume` 得 `nothing-to-resume`；`start` 成功，写
  `runStarted{kind: chat}`、`turnStarted{inputId: null}`，回复“好了”；三次 HTTP 请求的 user 都只有一条“你好”；门随 `start` 重开（`cause: user`）。
- P3（重试 0 次）：出错后再 `send`“你好”，第二次 HTTP 请求的 user 是“你好⏎⏎你好”（拼接复现）。
- P5：529 → `kind: provider, status: 529`；402 → `kind: quota, status: 402`；两者 `runEnded.error` 都不带 status；`start` 都能接着跑（端点改回正常后完成）。
- P4：工具调用成功、下一次请求失败收口后 `start`，续跑的请求消息是 user、assistant、tool（从工具结果接着），`toolStarted` 全程只有 1 次。
- P6：出错收口后用户 `resume` 在没有留着的话时得 `nothing-to-resume`（同 P1，印证输出 106 现状）。
- P7：503 带 `retry-after: 3` 时 `modelFailed.retry.delayMs` 为 3000（`retryAfterMs` 不看状态码），e2e 可用它让重发行停留约 3 秒。
