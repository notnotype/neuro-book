# t35 测试细则

属于 [plan.md](../plan.md) 的第 6 到 8 节。主表在 plan.md，这里写要改写的现有用例、否定断言的变异办法与新增的对照测试。

## 要改写的现有用例（实跑核对，2026-12-12）

办法：在一次性 worktree（detached，master dda96036e）只改 `commands.ts` 三处（kernel.md K1），跑整个 `packages/nb-harness` 的 `bun test src`：1113 通过、3 失败，其中 `kernel/log/store.test.ts` 的“最后一批截在任何一个字节处”是 5000 毫秒超时（负载 25 到 39 时跑的），单独重跑 53 例全过，与改动无关。真正反向失败的两条：

1. `kernel/run/buffer.test.ts` 第 590 行“输出 106：出错之后用户 resume 不接着跑出错的那一轮，用留着的话开新运行”：第 604 行断言 `turnStarted` 的 `inputId` 为 null 与否是 `[false, false]`，实得 `[false, true, false]`（旧轮、没有输入的继续、排着的话）。改写成新语义：用户 `resume` 先接着跑出错的那一轮，排着的话在其后另开一轮；同一例补会话身份对出错叶子 `resume` 得 `nothing-to-resume`、宿主身份对出错叶子 `release` 仍用留着的话开新运行（回归，对应 kernel.md K1 的理由）、被停止的叶子上用户 `resume` 不接着跑。
2. `kernel/run/wake.test.ts` 第 298 行“开门的入口……”：第 317 行断言门是 `{open: true, cause: "user"}`，实得 `{open: false, cause: "error"}`。原因是用户 `release` 在出错叶子上先接着跑出错那一轮，吃掉脚本里的“放行的处理了”，放行出来的话成了第二轮、脚本耗尽以 `error` 收口。改写：多排一条回复，并断言两轮的先后。

审查点名但**实跑仍通过**的两条：`wake.test.ts` 第 218 到 230 行与第 231 到 245 行（“用户的继续：只有……提醒”）。改动后它们走的是“接着跑出错那一轮”，不再是“没有可接着跑的运行但有待发提醒时开一次运行”的分支：把 `commands.ts` 第 351 行起的那个分支整个关掉（`if (false && …)`），这两条仍全过，只有第 298 行那条失败。所以 runtime 输出 114 末句的分支没有用例了。处理：这两条的叶子由 `{fail: "provider"}` 换成不可接着跑的（正常结束的、被停止的）叶子，保持“只带提醒开一轮没有输入的”；另在出错叶子上加一例“用户 `resume` 接着跑，提醒在第一个边界跟着带上”。

Spec 同步：runtime 输出 106、107（空闲时 `release` 同 106）、114 末句、104（推迟的 `resume`）；`release` 没有验收场景，补。测试模型 `Reply.code`（kernel.md K3）。

## 验收映射

| Spec 条目 | 测试 |
|---|---|
| runtime 输出 4：出错可 `start`，那句话只发一次 | `run/retry.test.ts` 新例：真实 OMP 适配器、本机端点 503 用完，`start` 后最后一次请求的 user 只有一条（探针 P1 的形状） |
| runtime 输出 4：工具成功后出错，继续不重放工具 | `run/buffer.test.ts` 新例：`toolStarted` 只有一次、续跑请求以工具结果结尾（探针 P4） |
| runtime 输出 106、107（用户续出错的；会话、宿主不续；被停止的不续） | `run/buffer.test.ts` 第 590 行改写加新例（见上） |
| runtime 输出 104：推迟的 `resume` 不接着跑出错那一轮 | `run/buffer.test.ts` 新例：压缩进行中（有留着的话）收到用户 `resume`，收口后用放行出来的话开新运行 |
| runtime 输出 114 末句 | `run/wake.test.ts` 两条换叶子加一例（见上） |
| runtime 输出 62：首事件超时连续至多重发 1 次，三个出口的清零、`modelCaller` 按调用各记 | `run/retry.test.ts`：测试模型连续两次 `first-event-timeout` 共两次请求、以该码收口；超时、503、超时三次都重发；超时、空回复、超时；超时、溢出压缩重发、超时；`ctx.model` 一例，两次调用互不累计；`retry.attempt/max` 为 1 和 1 |
| run-guards 设置表缺省（`modelRetries` 5） | `agent.test.ts` 读缺省值的那一例改数 |
| conversation 输出 9（出错给继续、只最后一轮、`/clear` 后不给、只压缩后仍给、不继续码、`error-fix`、`error-wait`） | kernel-transcript 测试（见 transcript.md）；对照测试；`session-host.test.ts`“继续”一例；e2e `bots-chat.e2e.ts` 新例 |
| conversation 输出 18（原因分开写） | kernel-transcript 测试：表里每个键恰好被某组输入选中（503、529、502、408、无状态码 network、provider 带码、rate_limit、quota、auth、empty-reply、first-event-timeout）；`locales.test.ts` 的新条目与一一对应 |
| conversation 输出 15、ui“等重发”行 | kernel-transcript 测试（`run().retry`，两种到达顺序）；`AgentRetryNotice` dom 测试按路径分例：重发成功后消失、最终出错后消失、用户停止后消失、刷新重连后恢复；在途与等待两态不卸载；`cause` 为 null 不画 |
| conversation 输出 50 表（留着的话加出错） | `session-host.test.ts`：合并 + 出错直接 `send{replaces}`、不先 `start`；保留 + 出错走 `resume{keep}`；`run.continue` 被拒（`read-only`、模型解析失败）有提示 |
| conversation 输出 52、bots/view 非目标 | e2e `bots-chat.e2e.ts` 新例断言没有“重试”消息操作（先变异） |
| 普通会话同样有继续 | e2e `agent-conversation.e2e.ts` 新例 |
| ui 验收（输入框三态、`resume` 缺省 null、重发行、继续后同组） | `AgentConversationComposer` dom 测试：`error`、`error-fix`、`error-wait`、加留着的话、不给 `resume` 字段、带文字不显示继续；`AgentStatusBar` 的“正在重发”；`conversation-turns.test.ts`；Lab 场景截图（含英文 390 宽） |

## 否定断言：先变异再信

这些断言容易空过（没被拦、没出现），每条写出变异办法，变异时用例必须变红（先提交再变异，恢复用 `git show HEAD:<文件> > <文件>`）：
- “`/clear` 之后不给继续”：删掉转录器 `contextCleared` 的清空。
- “被停止不给”“之后又有一次正常结束的运行不给”“最后一轮已 `completed` 不给”：删掉 `lastTurnCompleted` 与 `end === "error"` 的判断。
- “`tool-call-loop`、`thinking-loop` 等不给”：把码表清空。
- “没有重试消息操作”：e2e 里先在普通会话断言它在（同一份页面状态下），再在 bot 档断言不在。
- “会话身份 `resume` 不续出错的”：把 `which` 的按发出者取改成一律 `"interrupted-or-error"`。
- “`resume` 缺省不进继续态”：把判断改回 `!== null`。

## 对照测试：界面给继续 ⇔ 内核 `start` 能接着跑

放在 `kernel-transcript.test.ts`（它已用 `createTestSession`）。用真实内核跑出这些叶子：正常结束、中断、出错（503 用完）、被停止、出错后 `/clear`、出错后只压缩、出错后又一次正常结束、`result-missing`、每个不继续码。把日志喂给转录器，比较 `continuable() !== null` 与真实 `start` 是不是 `nothing-to-continue`（加上 `status`）。两处是有意的差异，按表登记在测试里：被停止的（内核接、界面不给）与不继续码表里的码（内核接、界面不给；其中 `tool-call-loop` 另断言真实内核 `start` 之后仍以该码收口、没有新的 `modelStarted`，对应 guards.test.ts 第 247 行）。以后内核加新的收口方式，这条测试先红。

## e2e

用 `packages/neuro-book/e2e/support/agent-endpoint.ts` 的假端点（已支持 `{status: 503}`），设置写 `nbook.agent/modelRetries: 1`，重发 1 次就用完。重发行留到有结果，所以不再靠拉长 `retry-after` 才能断言：
- `bots-chat.e2e.ts`“t35：503 用完后继续”：排 503、503、文字回复；对星璃说“你好”；等 `[data-retry-notice]` 出现、等出错块文字含“繁忙（503）”；断言 `data-resume="error"`、消息上没有“重试”；空着回车；等回复；读 `/requests`，最后一次请求里“你好”只出现一次。对照：写了字回车是新的一轮。
- `agent-conversation.e2e.ts`“t35：普通会话出错后继续”：同上，断言继续后回复出现、那句话只发一次、“重试”消息操作仍在。
- 跑之前先在起点跑这两个文件与 `lab-agent-ui.e2e.ts` 记基线。

## 验证

- 单元与合同：各切片的命令；合入前 `bun run test:affected`（负载低于 14 再跑）。
- e2e 合入前跑一次：`bots-chat.e2e.ts`、`agent-conversation.e2e.ts`、`lab-agent-ui.e2e.ts`，3 个文件（Lab 场景改了）。实施中只重跑改动覆盖的文件里的新例与失败项。
- 真实页面：交付前在 `nbdev dev start`（后台起）起的开发服务上，模型指向假端点，点一遍 bot 档与普通会话的出错、等重发、继续（含重发行在途与等待之间不闪）。
- 未验证边界：`anthropic-messages` 的内层重发与状态码是否原样到 `status`（探针只覆盖 `openai-completions`，omp-failures.test.ts 只测了 529）；缺省 300 秒首事件超时对各类模型是否合适（沿用现状，不新增风险）。
