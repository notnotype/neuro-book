# t35 转录器部分（切片 2）：packages/nb-agent-ui/src/kernel-transcript.ts 及相邻文件

属于 [plan.md](../plan.md) 的 3.4。转录器只读日志与状态帧，不改日志格式。

## T1 `continuable()` 取代 `interrupted()`

- 签名：`continuable(): ResumeState | null`，`ResumeState = "interrupted" | "error" | "error-fix" | "error-wait"`（界面直接用它当 `composer.resume`，见 [view.md](view.md)）。`interrupted()`（第 161 行）与它的导出类型同名改掉；调用方只有 session-host（第 1542、2489 行）。
- 判据按 plan.md 3.1：记“叶子上最后一次对话运行”的 `{end, lastTurnCompleted, code}`，照内核 `kernel-state.ts` 的 `reducePathKernel` 的 `lastChat` 写：`runStarted` 只在 `kind !== "compact"` 时开新的一条；`turnStarted` 把 `lastTurnCompleted` 置假；`turnEnded` 按 `reason === "completed"` 置（要从 `IGNORED` 里拿出来）；`runEnded` 只在 `runId` 对得上时记 `end` 与 `error.code`；`contextCleared` 清空。
- 出错档还要求 `run().status === "idle"`；不在不继续码表里；再按码分 `error` / `error-fix` / `error-wait`（plan.md 3.1 的表，码表放 `continue-codes.ts`，导出给对照测试）。
- 偏差一并修：第 698、709 行只压缩的运行的 `runStarted` 与 `runEnded` 会把 `interrupted` 清成假，内核的 `lastChat` 不看只压缩的运行。改后“出错、`/compact`、继续”可用，但计划与 Spec 不把它当正路（内核限制见 kernel.md“已知限制”）。
- 快照与增量两条路都比 `continuable()`：`expectConsistent` 现在比 `interrupted()`，改比它。状态帧先于路径事件到达（刷新重连）与反过来，各一例。

## T2 原因：按请求号对应、读时现算

- 模型失败的原因记录 `{request, kind, status?, code?, retry: boolean}`，来源是 `modelFailed`。`modelFailed` 没有 `purpose`（events.ts 第 238 到 249 行），按 `request` 回查最近的 `modelStarted` 的 `purpose`；回查不到（拦截层不调 `next`，没有 `modelStarted`）按对话请求处理，不为此改日志格式。压缩与审批请求的失败不进原因记录，`cause` 为 null。
- 收口原因：`runEnded{error}` 合成错误块时取“这次运行里最后一条对话请求的 `modelFailed`”，要求它在同一个写入批里或紧邻在前，且 `error.kind` 与它一致才用它的 `status`；运行收口读后即清，`runStarted` 也清。上下文溢出分支先写一条不带 `retry` 的 `modelFailed` 再压缩续跑（loop.ts 第 340 到 349 行），不是收口原因：只有 `runEnded` 前最后一条才算。喂“运行 A 以 503 收口、运行 B 以不经过对话请求的 network 码出错”必须读不到 A 的 503。
- `run().retry.cause` 在 `run()` 读的时候现算，不在 `applyStatus`（第 959 到 966 行）里合：取当前运行里最近一条带 `retry` 的对话请求 `modelFailed`。status 帧先到而事件后到时，`cause` 先是 null、事件到了就有，所以重发行在 `cause` 为 null 时**不画**（等有原因再出现，不先写“请求失败”再换）；刷新重连先快照后路径同理。`status.retry` 的字段当不可信输入校验数字类型，不用 `toJsonValue` 原样放进已声明形状的类型。
- 重发进度保留到有结果：`KernelRun.retry`（types.ts 第 290 行）改成 `{attempt: number; max: number; resumeAt: number | null; cause: Cause | null} | null`，`Cause = {kind: string; status?: number; code?: string}`。第一条带 `retry` 的对话请求 `modelFailed` 起开一段“重发中”，`resumeAt` 取 status 帧的值，帧里没有（请求在途）时为 null；这一段在这次运行里出现下一条 `assistant`、第一个流式增量、`runEnded`（含停止）、`runStarted` 时结束。`attempt`、`max` 取最近一条带 `retry` 的 `modelFailed`（首事件超时是 1 和 1，见 kernel.md K2）。
- 这个形状改动由 `ctx.run.retry` 传到视图；AgentStatusBar 现有的“重发 3/10，1 秒后”在 `resumeAt` 为 null 时写“正在重发”，其余不变。

## T3 文案：键与表

键的归属（`harness.error.*` 的全部使用处，实施时逐处核对）：
- 旧适配器 `harness.ts` 第 100 到 112 行的 `ERROR_KEYS` 与 `modelErrorText`（第 290 行用它合成旧 harness 的错误消息）、`SubagentsEntry.vue` 第 9、121 行用 `modelErrorText` 写子代理的失败原因（没有输入框，只写原因）、`index.ts` 第 43 行导出、`locales/zh-CN.ts` 第 336 到 342 行与 `en-US.ts` 第 344 到 350 行的定义、`locales.test.ts` 第 205 到 211 行锁快照、`harness.test.ts` 第 52、56 行与 `harness.contract.test.ts` 第 165 行、`kernel-transcript.test.ts` 第 450 行。
- **这些旧键与 `modelErrorText` 一律不改。** 转录器的错误块与重发行改用新键组，`kernel-transcript.ts` 第 186 到 192 行的 `ERROR_KEYS` 换成新表，第 450 行那条用例迁到新键。`kernel.error.*`（第 196 到 208 行）只有转录器与测试在用，原地改文案。
- 新键两套，由同一张表生成，`locales.test.ts` 逐对断言一一对应：`harness.cause.<名>` 是不带句号的短语（重发行用），`harness.causeLine.<名>` 是整句（错误块用）。错误块只写原因，不写“按回车继续”（错误块是历史，之后运行正常结束它仍在）；下一步只在输入框占位里写（view.md V1）。
- 选法：一个纯函数 `causeKey(kind, status, code)`，错误块与重发行共用；测试里每个键恰好被某组输入选中。

| 条件 | 名 | zh-CN 短语 | en-US 短语 |
|---|---|---|---|
| `network` 且 503，或 `provider` 且 529 | `overloaded` | 模型服务繁忙（{{status}}） | The model service is busy ({{status}}) |
| `network` 且 502、504、52x | `gateway` | 模型服务的网关出错（{{status}}） | The model service gateway failed ({{status}}) |
| `network` 且 408 | `requestTimeout` | 模型服务处理超时（{{status}}） | The model service timed out ({{status}}) |
| `network` 且没有状态码 | `disconnected` | 和模型服务的连接断了 | The connection to the model service dropped |
| `provider`，带任意状态码（含 500、4xx、内容拦截） | `providerStatus` | 模型服务出错（{{status}}） | The model service failed ({{status}}) |
| `provider`，没有状态码 | `provider` | 模型服务出错 | The model service failed |
| `rate_limit`，带状态码 | `rateLimit` | 模型服务请求太频繁（{{status}}） | Too many requests to the model service ({{status}}) |
| `rate_limit`，没有状态码 | `rateLimitPlain` | 模型服务请求太频繁 | Too many requests to the model service |
| `quota` | `quota` | 模型服务的额度已用完 | The model service quota is used up |
| `auth` | `auth` | 模型服务的密钥缺失或无效 | The model service key is missing or invalid |
| `context_overflow` | `contextOverflow` | 对话太长，超出了模型能读的长度 | The conversation is longer than the model can read |
| 码 `empty-reply` | `emptyReply` | 模型没有返回内容 | The model returned nothing |
| 码 `first-event-timeout` | `firstEventTimeout` | 模型服务一直没有开始回复 | The model service did not start responding |
| `local`、其余 | `local` | 这次运行出错了 | This run failed |

- 不写“这次没有回复”：529 或流中途的 overloaded 事件可能带半截回复（`partial` 会落成助手气泡），否定句与气泡矛盾；整句只是短语加句号。
- `kernel.error.firstEventTimeout`（错误块整句，码 `first-event-timeout` 优先于类别）改为“模型服务一直没有开始回复。需要更长时间时，可在设置里调大等待第一个事件的时限。”与英文“The model service did not start responding. If it needs longer, raise the first-event timeout in settings.”；`locales.test.ts` 第 218 行同步。`kernel.error.costLimit`、`toolCallLoop`、`emptyReply`、`thinkingLoop` 文案不变。
- 重发行的整句（view.md V2 用）：等待中 zh “{{cause}}，{{seconds}} 秒后重发（第 {{attempt}}/{{max}} 次）”，en “{{cause}}, retrying in {{seconds}} s (attempt {{attempt}}/{{max}})”；在途 zh “{{cause}}，正在重发（第 {{attempt}}/{{max}} 次）”，en “{{cause}}, retrying (attempt {{attempt}}/{{max}})”。`cause` 为 null 的压缩与审批请求重发不画这一行。
- `retryable`（AgentRawView 在用）保留。

## 转录器测试

按事件序列喂（真实内核 `createTestSession` 出日志，测试已在用）：503 收口、只压缩的运行之后、`/clear` 之后、`result-missing`、被停止、之后又有一次正常结束的运行、每种不继续码；带 `retry` 的 503 之后的 `run()`，status 帧与事件两种到达顺序。对照测试与否定断言的变异办法见 [tests.md](tests.md)。
