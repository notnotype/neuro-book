---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: agent.run-guards
owners:
  - nbook.agent
  - nb-harness
---

# Agent 的运行保护

## 目标与非目标

让 Agent 能长时间无人值守：`nbook.agent` 经自己的 `agent.extensions` 贡献点默认装上两个扩展，一个管费用告警与上限，一个管重复的工具调用；并提供一组用户级设置，含模型请求重发的次数（重发本身见 [`harness/runtime.md`](../harness/runtime.md) 输出 62–69）与卡死超时（[`models.service`](../models/service.md)）。

不承诺：

- 费用上限是软上限：只在发请求前判断，最后一次可能超出。
- 单价未知的模型不计入费用，上限对它不起作用，只给一次提示（输出 5）。
- 登录型订阅服务商（配置带 `login` 标记，如 ChatGPT 订阅账号）走套餐额度，按量费用确知为 0 美元：不触发 `costWarned`、`cost-limit` 或 `costUnpriced`，令牌数照常统计；升级前旧会话里已记下的美元累计不改写。
- 换模型回退、等额度恢复；“说了要继续却停了”的检测；模型重复循环的纠偏提醒。
- 对话界面怎样显示这些事件不在这里定。

## 术语与参与者

- **费用累计**：内核按会话算的 `ctx.spend`（[`harness/runtime.md`](../harness/runtime.md) 输出 70），不分分支。
- **重复调用**：一条回复里的工具调用，与上一条回复逐个相同（工具 id 与参数相同，参数键的顺序不算，调用的顺序不算）。

## 输入与前置条件

设置项（[`settings/configuration.md`](../settings/configuration.md)）都只允许用户层，0 表示关闭或不设。前两项费用、重发次数与两个时限在 `nbook.agent` 贡献的 list 分区“花钱与重试”（“服务商与模型”页），派活与后台任务的四项在“聊天与派活”（“Bot”页），`toolLoopThreshold` 在“高级”页的“模型请求记录”里：

| 设置 | 缺省 | 范围 | 含义 |
|---|---|---|---|
| `nbook.agent/modelRetries` | 5 | 整数 0–20 | 模型请求失败后最多重发几次 |
| `nbook.agent/toolLoopThreshold` | 5 | 整数 0–100 | 连续多少次重复调用算循环 |
| `nbook.agent/warnCost` | 0 | 不小于 0，美元 | 费用告警线 |
| `nbook.agent/maxCost` | 0 | 不小于 0，美元 | 费用上限 |
| `nbook.models/streamFirstEventTimeoutSeconds` | 300 | 整数 0–3600 | 等第一个事件的时限；到时这次请求按可重发失败处理，连续超时至多重发 1 次（[`harness/runtime.md`](../harness/runtime.md) 输出 62）；本机大模型处理长上下文很慢时调大 |
| `nbook.models/streamIdleTimeoutSeconds` | 300 | 整数 0–3600 | 流中途没有事件的时限 |
| `nbook.agent/subagentDepth` | 3 | 整数 1–5 | 子代理最深几层（[`subagents.md`](subagents.md)） |
| `nbook.agent/subagentsPerSession` | 8 | 整数 1–16 | 一个会话同时在跑的子代理（同上） |
| `nbook.agent/backgroundJobs` | 16 | 整数 1–32 | 任务中心同时在跑的任务（[`jobs.md`](jobs.md)） |
| `nbook.agent/shellAutoBackground` | 60 | 整数 0–3600 | 前台的 `shell` 跑过这么多秒就转后台，0 为不转（[`builtin-tools.md`](builtin-tools.md) 输出 31） |

## 输出与可观察行为

默认装上：

1. 每个会话都装着 `nbook.agent.cost-guard` 与 `nbook.agent.loop-guard`，快照里状态 `active`。设置在每次判断时现读，改了立刻生效，不进 Profile 哈希。
2. `nbook.agent/modelRetries` 交给内核作重发的上限；改了下一次失败就生效。

费用：

3. 费用到告警线（`warnCost > 0` 且累计不小于它）时写 `costWarned{spent, limit}`。同一条线只告警一次；调高告警线后，到新的线再告警。
4. 费用到上限（`maxCost > 0` 且累计不小于它）时，下一次模型请求不发。对话请求的运行以 `error`、码 `cost-limit` 收口；调高或关掉上限后 `start` 接着跑。拦下不算花费：`ctx.spend` 不变，`runResult` 的 `usage.cost` 不会因此变成 null。预览（`phase` 为 `preview`）不被拦。
5. `warnCost` 或 `maxCost` 设了、会话第一次出现单价未知的请求时，写一次 `costUnpriced`。登录型订阅服务商（`provider.login` 非空，如 ChatGPT 订阅账号）的回复费用为 `0`（不视为单价未知），因此不累加美元费用，也不会触发 `costWarned`、`cost-limit` 或 `costUnpriced`；使用 API 密钥的服务商计费行为不变。升级前旧会话日志中已记录的美元费用不改写，之后的新请求按新规则记为 `0`。
6. 压缩与审批的请求到上限同样不发，按它们自己的失败处理（压缩换方法或失败，审批走现有退路）；下一个对话请求再以 `cost-limit` 收口。只压缩的运行结果是 `compaction-failed`，日志里那条 `modelFailed` 的码是 `cost-limit`。

重复调用：

7. 连续重复调用到阈值（`toolLoopThreshold > 0`）时，写 conv 事件 `redirected{tool, count, args}`，渲染成一段提醒，在请求里排在这一步的工具结果之后；`args` 是参数摘要，至多 400 字。计数从 0 重新开始。
8. 提醒之后同一组调用又连续重复到阈值，且这段重复里每步的工具结果（状态与文字）都相同：写 `stopped`，这一步的工具照常跑完，下一次模型请求不发，运行以 `error`、码 `tool-call-loop` 收口。结果有不同时只再提醒一次，不停。
9. 中途出现别的调用，或回复没有工具调用：计数与“提醒过”都清掉。
10. 停下之后，`start` 仍以 `tool-call-loop` 收口；用户发新话（开新的一轮，或 steer）后解除。（planned）只认用户本人的新话：开这一轮或被取走的插话的发出者是用户（[`harness/runtime.md`](../harness/runtime.md) 输出 85）才解除；会话或宿主发的话（例如日程，[`bots/schedule.md`](../bots/schedule.md) 输出 12）与提醒不解除，它们开的运行照样以 `tool-call-loop` 收口。
11. 回退与切分支后，计数与停止状态跟着新叶子走。
12. 预览不被拦。

13. 费用按会话树算：告警与上限比的是整棵会话树的累计——根会话与它所有后代之和（[`subagents.md`](subagents.md)），关着的会话取会话索引的花费（[`harness/session.md`](../harness/session.md) 输出 22），打开着的取它此刻的累计；fork 出来的会话照常计入，它复制来的用量会与来源会话重复计算（偏紧，不另扣除）。树里任何一个会话到上限，它的下一次模型请求都不发，以 `cost-limit` 收口。告警按会话记：每个会话看到的是树的累计，过线时各写一次。几个会话同时在发请求时，超出上限的至多是同时在途的请求。
14. `wait` 的重复调用：`wait`（[`jobs.md`](jobs.md)）交回的结果与上一条回复里的不同时不算重复、也不清计数；相同时照常计数。
15. 代码里的调用不计（planned）：`loop-guard` 只数模型直接发起的调用；代码经 `eval` 调的工具（[`harness/runtime.md`](../harness/runtime.md) 输出 90）不进计数，它们的上限是每次 eval 至多 2,000 个（同一 Spec 输出 99）。

## 状态与转换

无。

## 副作用与数据

两个扩展的事件都在会话日志里。`costWarned`、`costUnpriced` 是 session 作用域的 `ext` 事件；`redirected` 是 `conv` 事件；`stopped` 是 path 作用域的 `ext` 事件。

新增扩展改变 Profile 哈希：这个版本之前的会话打开时写一条 `profileChanged{code-updated}`，已提交的轮逐块一致。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `cost-limit` | 费用到上限，请求没发 | 调高或关掉 `maxCost` 后 `start`；界面：给“继续”，占位写“处理后按回车继续”（[`agent/conversation.md`](conversation.md) 输出 9） |
| `tool-call-loop` | 重复调用，提醒后仍没有改 | 用户发新话，或把阈值设 0；界面：不给“继续”，只能发新话（[`agent/conversation.md`](conversation.md) 输出 9） |

## 边界与兼容

事件与码只加不改。

## 验收与 Smoke

1. 真实内核上：一次 503 之后成功，上限恰好被第一次的费用用完，第二次不发，运行以 `cost-limit` 收口。
2. 真实内核上：这个版本之前写下的、费用已超上限的会话，打开后第一次请求就被拦下。
3. 真实项目子进程：新会话快照里两个扩展都是 `active`。
4. （planned）真实内核上：循环守卫停下后，宿主身份发一条话，开的运行以 `tool-call-loop` 收口、没有模型请求；用户再发一句，守卫解除、照常请求。

Smoke：`packages/neuro-book/src/plugins/agent/run-guards.llm.test.ts`（`test:llm`，真实模型）。

## 实现合同

- **公开入口**：扩展 id `nbook.agent.cost-guard`、`nbook.agent.loop-guard`（经 `agent.extensions` 贡献），扩展本身由 `@notnotype/nb-harness/kit/guards` 的 `costGuard`、`loopGuard` 按宿主给的 id 与设置建出：费用按会话树算（输出 13）由 `nbook.agent` 经 `costGuard` 的 `scope` 给出树的累计（`backend/subagents/tree-spend.ts`），`wait` 不算重复（输出 14）经 `loopGuard` 的 `waits` 给出工具 id；设置项见“输入与前置条件”；事件类型 `<扩展 id>/<名字>`。
- **owner 与依赖方向**：`nbook.agent` 的服务端入口，既贡献也接收这两个扩展；费用累计读内核的 `ctx.spend`（[`harness/runtime.md`](../harness/runtime.md) 输出 70），重发由内核做，`nbook.agent` 只交次数；两个超时设置属于 `nbook.models`，只是显示在 `nbook.agent` 的分区里。
- **关键不变量**：
  - 累计数在内核、按全部日志事件算，扩展不另记：旧会话打开时费用就是对的（nb-harness 的 `kit/guards/guards.test.ts`“验收 2”）。
  - 拦下的回复形状要完整、`cost` 写 0：缺字段时内核跳过这一层，请求照发；null 会让这次运行的费用总和变成未知（nb-harness 的 `kit/guards/guards.test.ts`“输出 4”）。
  - 设置在闭包里现读，不用扩展的 `settings` 字段：归约不读设置，所以不影响重放，也不进 Profile 哈希（`agent.test.ts`“运行保护的接线”）。
  - 只有用户的新话解除循环停止，`inputId` 为 null 的 `turnStarted`（`start`）不解除（nb-harness 的 `kit/guards/guards.test.ts`“输出 10”）。
  - 预览时两个拦截都一律往里走，否则预览算不到里面的拦截层（nb-harness 的 `kit/guards/guards.test.ts`“输出 4”“输出 12”）。

## 证据

- 批准依据：[w00032 t27](../../../.agents/works/w00032-agent-integration/tasks/t27-run-reliability/README.md) 的决定与[第二稿计划](../../../.agents/works/w00032-agent-integration/tasks/t27-run-reliability/plan.md)；开发者 2026-11-04 确认，同日批准晋升为 `implemented`。；输出 10 只认用户的新话（planned）见 [提案：NeuroBook 的 bot](../../proposals/neurobot.md) 第四节第 6 小节与 [w00043 t10](../../../.agents/works/w00043-neurobot/tasks/t10-schedule/README.md)。
- 批准依据：`modelRetries` 缺省 5、首事件超时的重发与失败表两行的界面处理依据开发者 2026-12-12 在 [w00043 t35](../../../.agents/works/w00043-neurobot/tasks/t35-error-continue/README.md) 的决定（方向、五项待确认与两项审查引出的调整），逐句核对见 [`promotion-check.txt`](../../../.agents/works/w00043-neurobot/tasks/t35-error-continue/evidences/promotion-check.txt)。
- 实现入口：[`backend/guards/index.ts`](../../../packages/neuro-book/src/plugins/agent/backend/guards/index.ts)、[`shared/settings.ts`](../../../packages/neuro-book/src/plugins/agent/shared/settings.ts)；nb-harness 的 [`kit/guards/cost-guard.ts`](../../../packages/nb-harness/src/kit/guards/cost-guard.ts)、[`loop-guard.ts`](../../../packages/nb-harness/src/kit/guards/loop-guard.ts)；`modelRetries` 缺省 5（w00043 t35）：[`shared/settings.ts`](../../../packages/neuro-book/src/plugins/agent/shared/settings.ts)
- 合同测试：nb-harness 的 [`kit/guards/guards.test.ts`](../../../packages/nb-harness/src/kit/guards/guards.test.ts)（真实内核）、[`agent.test.ts`](../../../packages/neuro-book/src/plugins/agent/agent.test.ts)（真实插件、设置与本机的 OpenAI 兼容端点）、[`retry.test.ts`](../../../packages/nb-harness/src/kernel/run/retry.test.ts)、[`spend.test.ts`](../../../packages/nb-harness/src/kernel/run/spend.test.ts)；`modelRetries` 缺省 5 与首事件超时的重发（w00043 t35）：[`agent.test.ts`](../../../packages/neuro-book/src/plugins/agent/agent.test.ts)、[`kernel/run/retry.test.ts`](../../../packages/nb-harness/src/kernel/run/retry.test.ts)
- Smoke：[`run-guards.llm.test.ts`](../../../packages/neuro-book/src/plugins/agent/run-guards.llm.test.ts)（`test:llm`，真实模型）
