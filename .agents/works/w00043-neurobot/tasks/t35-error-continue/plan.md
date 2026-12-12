# w00043 t35 实施计划（草稿 2）：bot 出错后接着聊

状态：草稿 2，2026-12-12 按计划审查的处理结果（[evidences/design-review-disposition.txt](evidences/design-review-disposition.txt)，23 条）与开发者的两项答复改写；未实施。依据代码读的是 master dda96036e，探针见 [evidences/kernel-probe.txt](evidences/kernel-probe.txt)。
与草稿 1 的主要差别：首事件超时缺省保持 300 秒（只限连续重发 1 次）；`tool-call-loop`、`thinking-loop` 等不给继续；原因按请求号对应、读时现算；重发行留到这一轮有结果；出错且写了字直接 `send`；错误块与输入框分用键。

细节拆在 `plan/`：[kernel.md](plan/kernel.md)（内核）、[transcript.md](plan/transcript.md)（转录器与文案）、[view.md](plan/view.md)（视图与 Lab）、[tests.md](plan/tests.md)（要改写的现有用例、映射、变异、对照测试、e2e）。派实施子代理时给本文件与它那一片。Spec 改动全文在 [spec-diff-draft.txt](spec-diff-draft.txt)。

## 1. Context

问题（research/2026-12-12-bot-experience/daily.txt“503 与重复消息”）：模型端连续回 503 时，缺省重试 10 次约 56 秒后放弃，气泡写“网络连接出错，请稍后重试”，界面上没有“重试”也没有“继续”；用户只能重打一遍，内核 `mergeAdjacentUsers` 把两次的话拼成一条 user 消息发给模型。同一种“最后一条是用户话、没有回复”的状态，服务端重启中断后界面给“继续”，继续时那句话只发一次。

开发者已定（2026-12-12，Task README“决定”）：
1. 出错收口后给“继续”，走现有的继续通路，同一句话只发一次；bot 档不放开“重试”。
2. 五项：(1) 缺省值改为模型重试 5 次，所有会话同一档（**首事件超时 120 秒已被决定 3 撤回：保持 300 秒，只把首事件超时的连续重发限到 1 次**）；(2) 错误块上不放“继续”按钮，继续只在输入框；(3) 原因文案带状态码；(4) 用户的 `resume` 放开到出错的运行，会话与宿主发的不放开；(5) 被用户停止的那一轮仍不给继续。
3. 计划审查引出两项（“都同意”）：首事件超时保持 300 秒、文案指向可调的设置；`anthropic-messages` 内层写死 10 次重发无开关，记已知限制并另查上游。

依据 Spec：`harness/runtime.md` 输出 4、8、62 到 69、104、106、107、114、117；`agent/conversation.md` 输出 9、15、18、50、52；`agent/run-guards.md` 输出 4、10；`ui/agent-conversation-view.md`“输入框与待处理区”；`harness/models.md` 输出 17、18 与失败表；`bots/view.md` 非目标；`bots/schedule.md` 输出 10、12。

现状（核实过）：出错收口批写 `modelFailed`（最后一条，不带 `retry`）、`turnEnded{error}`、`runEnded{error: {kind, code?}}`（不带 `status`）并关门，会话回空闲（探针 P1）。内核的 `start` 本来就能接着跑出错且最后一轮没完成的运行（`commands.ts` 第 304 到 337 行、`permissions.ts` 第 57 行 `continuableEnded`）；界面不给“继续”只因转录器只认 `interrupted`（`kernel-transcript.ts` 第 161、698 到 709 行）。用户的 `resume` 不接着跑出错的（`releaseWhileIdle` 用 `"interrupted"`，第 342 行；t14 计划里没有记录的理由）。

工作方式：内核改动小，主要在 nb-agent-ui 与应用的 session-host。内核两处碰运行收口与重发时序，实施后按“快速审查”派 Sonnet reviewer；视图部分派前端 reviewer。不调真实模型。

## 2. 技术选型

无通用问题。倒计时、文案插值沿用 nb-agent-ui 已有的 `ctx.now` 与 `agentRef(key, params)`。

## 3. 关键设计

### 3.1 什么时候给“继续”（内核与界面同一个判据）

叶子上最后一次对话运行（只压缩的运行不算）以 `error` 或 `interrupted` 收口，且最后一轮没以 `completed` 结束，会话空闲；再按码分档：

| 档 | 码 | 依据 |
|---|---|---|
| 不给继续，只能发新话、换设置或换模型 | `tool-call-loop` | 内核保证再失败：`start` 的 `turnStarted.inputId` 为 null 不解除守卫（`loop-guard.ts` 第 68 行），下一次请求在拦截层被拒（第 87、88 行），不发请求即以同一码收口；run-guards 输出 10；`guards.test.ts` 第 247 行 |
| | `thinking-loop` | models.md 失败表（第 112 行）：不重发，换说法或换模型再试；不是内核保证再失败，是按 Spec 的处理方式 |
| | `tools-missing` | 会话进只读（runtime 输出 15），`start` 得 `read-only`（`commands.ts` 第 162 行） |
| | `request-invalid` | 同一叶子算出同一个请求（从代码推断，`loop.ts` 第 321 行） |
| `error-fix`：给，占位写“处理后按回车继续” | `quota`、`auth`、`cost-limit`、`profile-failed`、`no-model`、`no-credentials`、`unknown-model`、`role-unbound`、`unsupported-content`、`endpoint-mismatch` | 用户能在外面修好；`cost-limit`：run-guards 输出 4，调高上限后 `start` |
| `error-wait`：给，占位写“稍等片刻按回车继续” | `rate_limit` | 窗口常以分钟计 |
| `error`：给 | 其余（`network`、`provider`、`context_overflow`、`first-event-timeout`、`empty-reply`、`internal`） | |

不继续码表的完整性：run-guards 一共两个守卫码，`tool-call-loop` 在表内，`cost-limit` 是“改好后可继续”（schedule.md 输出 12 把两者都列为“等你处理”，但只有 `tool-call-loop` 是用户不改任何设置也必然再失败）。码表放 nb-agent-ui 的 `continue-codes.ts`，转录器与对照测试共用；以后加守卫码时对照测试先红。`result-missing`（轮已 `completed`）内核与界面都不给；被停止（`aborted`）界面不给、内核接（决定 2(5)）。`/clear` 清掉 `lastChat`，之后不再可继续。

### 3.2 出错后用户写了字

出错且用户写了字（或有留着的话、模式是“合并”）时，直接 `send`（合并则 `send{replaces}`），**不先 `start`**：先 `start` 会重放用户已经想换掉的旧请求，还要先走一遍重发链（服务商此刻多半不稳）。模型侧看到的与“先续再插话”相同（相邻 user 被 `mergeAdjacentUsers` 拼成一条）。空着回车才 `start`，那句话只发一次。“保留”“按排队顺序”走 `resume{mode}`，内核先接着跑出错那一轮再放行（kernel.md K1）。中断时仍是先 `start` 再合并发，不变。不做 daily.txt 的 C（同文去重）与 D（拼接处注记）。

### 3.3 内核（切片 1）

详见 [plan/kernel.md](plan/kernel.md)：K1 用户的 `resume`、`release` 也接着跑出错的运行（理由改写：宿主的 `release` 要用留着的话开新运行）；K2 首事件超时连续至多重发 1 次（三个出口与 `modelCaller` 各自清零与计数，`retry.max` 写真实上限）；K3 测试模型 `Reply.code`；已知限制四条。

### 3.4 转录器与文案（切片 2）

详见 [plan/transcript.md](plan/transcript.md)：`continuable()` 取代 `interrupted()`；原因按请求号对应、收口原因读后即清、`run().retry.cause` 读时现算；重发进度留到有结果；新键组 `harness.cause.*`（短语）与 `harness.causeLine.*`（整句），旧 `harness.error.*` 与 `modelErrorText` 不动（子代理行等没有输入框的地方继续用）；带状态码的原因表与 en-US 全文。

### 3.5 视图（切片 3）

详见 [plan/view.md](plan/view.md)：`composer.resume` 改为 `ResumeState | null` 且缺省显式 null；占位文字四档；新组件 `AgentRetryNotice`（单独读 `ctx.now`、在途与等待两态不卸载）；继续之后同一气泡里旧错误块收进过程区；Lab 场景含英文 390 宽。

### 3.6 缺省值

| 设置 | 现在 | 改成 | 说明 |
|---|---|---|---|
| `nbook.agent/modelRetries` | 10 | 5 | 所有会话同一档（决定 2(1)） |
| `nbook.models/streamFirstEventTimeoutSeconds` | 300 | 不变 | 本机大模型长上下文预填充与先长时间思考的推理模型首字常要 150 秒以上，改 120 会次次失败 |
| 首事件超时的连续重发 | 跟 `modelRetries` | 至多 1 次 | kernel.md K2；文案指向可调的设置 |
| `streamIdleTimeoutSeconds`、退避、`retry-after` 上限 | | 不变 | 中途卡住仍按 `modelRetries` 重发，最坏约 30 分钟，已知限制 |

结果：`openai-completions` 一直 503：外层 6 次请求，退避 0.5+1+2+4+8，约 16 秒后出错（现在约 56 秒）；`anthropic-messages` 内层另有写死的 10 次重发（无开关），一次外层尝试 11 个 HTTP 请求、约 46 秒（实测）、共约 5 分钟，气泡的次数不动（已知限制；上游无开关，调研见 [evidences/pi-ai-anthropic-retry.txt](evidences/pi-ai-anthropic-retry.txt)，可行的做法 A 见 kernel.md，要不要做另交开发者）。模型端一直不开口：2 × 300 + 0.5 秒约 10 分钟（现在 11 × 300 + 约 55 秒约 56 分钟）。

影响：没改过设置的用户随新缺省生效（设置只存改过的值，实施时在 settings store 核对一次）；抖动超过十几秒的服务商更早收口，出错即关门（输出 117），无人值守的运行（后台任务提醒、bot 日程）更常停在等用户，CHANGELOG 写明，t10 再看（kernel.md 末节）。改缺省值前先搜调用方与按旧缺省写的测试与文档（`agent.test.ts`、run-guards 设置表）。

### 3.7 应用（切片 4）：packages/neuro-book/src/plugins/agent/

- `web/session-host.ts`：`composer.resume` 取 `transcript.continuable()`（第 2489 行）；`continueRun` 合并路径（第 1542 行）只在 `continuable() === "interrupted"` 时先 `start`，出错档按 3.2 直接 `send`；`case "run.continue"`（第 2171 行）把 `start` 被拒的码放进 `conversation.continue.failed`（第 1519、1576 行的做法）。
- 不加新的远程方法；不改 `nbook.bots`；bot 档 `canMutateHistory` 照旧为假。`shared/settings.ts` 改 `modelRetries` 缺省。`locales/` 不动（文案在 nb-agent-ui）。

### 3.8 普通会话

普通会话同样得到“继续”：同一个转录器与输入框，分档要专门写“bot 才给”；“继续”接在出错处跑、工具已成功的结果留着（探针 P4），“重试”是回退再跑、开新分支，两者并存（重试在消息上、只有可改写历史的档有；继续在输入框、两档都有）；普通会话同样会遇到“重打一遍被拼接”。

## 4. Spec 与文档改动

全文见 [spec-diff-draft.txt](spec-diff-draft.txt)。摘要：runtime 输出 62、65、104、106、107、114 与验收；run-guards 设置表（`modelRetries` 5）；models.md 失败表的 `first-event-timeout` 一行；conversation 输出 9、15、18、50、52 与验收；ui/agent-conversation-view（`composer.resume`、`run.retry`、重发行、继续后同组、错误块文字来源）；bots/view 非目标。组件说明：`AgentConversationComposer.md`、`AgentConversationTurn.md`、`AgentStatusBar.md`、新组件 `AgentRetryNotice.md`。CHANGELOG `[Unreleased]`：出错后可继续、错误按原因写、重发进度进气泡、缺省重试缩短（含“抖动超过十几秒会停下等你继续”）。

## 5. 切片

1. 内核（kernel.md）：K1 到 K3；改写 `buffer.test.ts` 第 590 行与 `wake.test.ts` 第 298 行及换叶子的两条，新例（tests.md）。自跑：`bun test packages/nb-harness/src/kernel/run`，再 `bun run test:affected`。提交 1，之后派快速审查。
2. 转录器（transcript.md）：`continuable()`、原因、`run().retry`、新键与表、`continue-codes.ts`、对照测试。提交 2。
3. 视图（view.md）：输入框、`AgentRetryNotice`、继续后同组、Lab 场景与 `.md`、dom 测试。提交 3，之后派前端审查（切片 2、3 一并）。
4. 应用与缺省值（3.6、3.7）：session-host、`modelRetries` 缺省、按旧缺省写的测试与文档。提交 4。
5. e2e、Spec 晋升、CHANGELOG。提交 5。

## 6. 验收映射

逐条映射、否定断言的变异办法与对照测试见 [plan/tests.md](plan/tests.md)。要点：runtime 输出 4、62、104、106、107、114 在 `run/buffer.test.ts`、`retry.test.ts`、`wake.test.ts`；conversation 输出 9、15、18、50 在 kernel-transcript 测试、对照测试、`AgentRetryNotice` 与输入框 dom 测试、`session-host.test.ts`；输出 52 与 bots/view 非目标在 `bots-chat.e2e.ts`；普通会话在 `agent-conversation.e2e.ts`。

## 7. 验证

见 tests.md“验证”：单元用切片命令加 `test:affected`（负载低于 14）；e2e 合入前 3 个文件（`bots-chat`、`agent-conversation`、`lab-agent-ui`），开工前先记基线；交付前在开发服务上点一遍；未验证边界写在 tests.md。

## 8. 测试分工

小任务，主会话自己写，不派 e2e 子代理。

## 9. 不做与风险

不做：
- 被用户停止的运行给继续；同文去重与拼接处注记；改 `classify.ts` 的归类或加错误类别；错误块上的继续按钮；`streamIdleTimeoutSeconds` 的缺省与流中途空闲超时的重发上限（最坏约 30 分钟，已知限制）；bot 与普通会话分开的重试设置；按运行开启者给无人值守的运行更大的重发上限（要改 `host.retry` 合同，t10 再看）；改 pi-ai 或在适配器里接管 `anthropic-messages` 的发送（已知限制；上游调研已有，做法 A 待开发者定）。
- 不把“出错、`/compact`、继续”当正路：出错后手动压缩只剩“轮切点”，摘要类方法可能把整轮包括用户原话压成摘要（kernel.md，从代码推断，未实测）；转录器只修“只压缩的运行清掉可继续”的偏差。

风险：
- 子代理与后台会话缺省重试变少，抖动超过约 16 秒更早以出错交回；兜底是父会话 `agent_send`/`start`（runtime 输出 4；实施时核对 `buffer.test.ts` 有子会话出错后父会话 `start` 的用例，没有就补）。无人值守的提醒与日程见 3.6。
- 转录器镜像内核 `lastChat`，判据可能分叉：兜底是对照测试（tests.md）。
- 带 `retry` 的 `modelFailed` 没有 `purpose`，按请求号回查 `modelStarted`，拦截层不调 `next` 时回查不到按对话请求处理（transcript.md T2）。
- 文案里的状态码对用户是否有用：保留在括号里，主要给反馈问题时用（决定 2(3)）。

## 附：处理结果到计划节的对照

| 处理 | 要改什么 | 落在 |
|---|---|---|
| F1 | `resume` 缺省显式 null，迁移 dom 测试 | view.md V1 |
| F2 | 重发行留到这一轮有结果，在途写“正在重发” | transcript.md T2、view.md V2 |
| F3 | `cause` 读时现算，校验 `status.retry` | transcript.md T2 |
| F4 | 收口原因按请求号对应，读后清 | transcript.md T2 |
| F5 | 错误块与输入框分用键，子代理行只写原因，`rate_limit` 有下一步 | plan.md 3.1、3.4，transcript.md T3，view.md V1 |
| F6 | 短语带真实状态码，provider 带码，不写“这次没有回复”，空回复写空回复 | transcript.md T3 表 |
| F7 | 出错且写了字直接 `send` | plan.md 3.2、3.7 |
| F8 | 不继续码表，fix 档，`run.continue` 被拒给反馈 | plan.md 3.1，view.md V1 |
| F9 | 继续后同组的画法、Lab 与测试 | view.md V3 |
| F10 | 对照测试、变异办法、快照与增量、重发行四路径、输入框三态 | tests.md |
| F11 | 倒计时独立组件、`role="status"`、`tabular-nums`、`.md` | view.md V2 |
| F12 | en-US 全文、英文 390 宽 Lab | transcript.md T3，view.md V1、V4 |
| B1 | 同 F8，`tool-call-loop` 不给继续 | plan.md 3.1 |
| B2 | 首事件超时保持 300 秒，连续重发 1 次，文案指向设置 | plan.md 3.6，kernel.md K2，transcript.md T3 |
| B3 | 已知限制，另查上游，不写“16 秒”的一概而论 | plan.md 3.6、9，kernel.md |
| B4 | 会反向失败的用例清单，Spec 106、107、114，`Reply.code` | tests.md，kernel.md K3 |
| B5 | “只放开用户”的理由改写，补宿主 `release` 回归 | kernel.md K1，tests.md |
| B6 | `retry.max` 写真实上限，三个出口清零，`modelCaller` 按调用记 | kernel.md K2 |
| B7 | 接受取舍，影响写明 | plan.md 3.6、9，kernel.md |
| B8 | 流中途空闲超时记已知限制 | plan.md 3.6、9，kernel.md |
| B9 | 按请求号回查 `modelStarted`，查不到按对话请求 | transcript.md T2 |
| B10 | 不把“出错、`/compact`、继续”当正路 | plan.md 9，kernel.md |
| B11 | 推迟的 `resume` 与空闲 `resume` 在出错叶子上的结果写进 Spec | kernel.md K1，spec-diff-draft.txt |
