# t35 内核部分（切片 1）：packages/nb-harness/src/kernel/

属于 [plan.md](../plan.md) 的 3.3。内核只有两处改动，外加一处测试模型的补丁与几条现有用例的改写。碰运行收口与重发时序，实施后按“快速审查”派 Sonnet reviewer。

## K1 用户的 `resume` 与 `release` 也接着跑出错的运行

- `commands.ts` 的 `continueDrafts`（第 304 行）：`which` 加一种 `"interrupted-or-error"`，`last.end` 是 `interrupted` 或 `error` 时可接；`aborted` 仍只给 `start`。`releaseWhileIdle`（第 340 行，`resume` 与 `release` 共用）按发出者取：用户 `"interrupted-or-error"`，会话与宿主仍 `"interrupted"`。
- 实跑核对（一次性 worktree，只改这三处，约 3 行）：整个 `packages/nb-harness` 的测试只有两条原有用例反向失败，见 [tests.md](tests.md) 的“要改写的现有用例”。
- 只放开用户的理由（改写，原理由“防重试环”不成立：会话与宿主本来就能用 `start` 接着跑自己开的出错运行，runtime 输出 4）：宿主的 `release` 要的是“用留着的话开新运行”，不是“重放刚失败的请求”。日程在出错收口后对留着的话 `release` 至多 3 次（[`bots/schedule.md`](../../../../../../docs/specs/bots/schedule.md) 输出 10 的表，第 117 行）；放开宿主会让每次放行先重发一遍失败的请求。会话的 `resume` 同理。这条理由写进 `continueDrafts` 的注释与 Spec，免得以后有人为了“对称”统一掉。权限表（输出 108）与门（输出 117）不变。
- 用户在出错叶子上 `resume{mode}` 或 `release` 时，先接着跑出错那一轮，放行出来的话在这一轮完成后另开一轮（实跑：`turnStarted` 的 `inputId` 依次是旧轮、`null`、放行的话）。这与中断时一致（输出 106 “先接着跑它”）。
- 推迟的 `resume`（输出 104，压缩进行中收到的）不变：收口后 `deferredRun` 用放行出来的话开新运行，不接着跑出错那一轮；空闲时同一个 `resume` 会接着跑。这个时机差写进 Spec 输出 104 与 106（界面在压缩中不给继续，只有过期窗口、插件或脚本会撞上）。
- 不改：`start`（输出 4 已覆盖出错）、`recover.ts`、出错收口批。

## K2 首事件超时连续至多重发 1 次（开发者 2026-12-12 决定：缺省仍 300 秒）

- `retry.ts`：加 `FIRST_EVENT_TIMEOUT_RETRIES = 1`；`retryDelay(response, retries, policy)` 加第四个参数 `timeouts`（这次之前已连续几次首事件超时），码是 `first-event-timeout` 且 `timeouts >= FIRST_EVENT_TIMEOUT_RETRIES` 时交回 null（不重发，按输出 8 收口）。码来自模型端口交回的 `error.code`（models.md 输出 18）。
- 计数 `firstEventTimeouts` 是局部变量，在三个重发出口与写下回复处维护（行号是 master dda96036e 的）：
  - `loop.ts` 普通可重发失败（第 359 到 365 行）：本次码是 `first-event-timeout` 加一，否则清零。
  - `loop.ts` 空回复重发（第 369 到 377 行，独立分支，不经上一个出口）：重发前清零。
  - `loop.ts` 溢出压缩成功后重发（第 346 到 357 行，`continue` 不经重发分支）：清零。
  - 写下回复（第 379 到 381 行，与 `retries`、`emptyRetries` 同处）：清零。
  - `model-call.ts` 的 `modelCaller`（第 190 行的 `for` 循环）：局部变量按每次 `ctx.model` 调用各记，不放进 run 级变量，否则压缩方法连发两个请求会互相算进去。
- `modelFailed.retry` 的 `attempt`、`max`：首事件超时的重发写“连续超时次数与它的上限”，即 `attempt: 1`、`max: Math.min(policy.maxRetries, 1)`，与空回复重发写自己的计数与上限（loop.ts 第 372、376 行）同一先例；其余失败仍写总重发次数与 `policy.maxRetries`。界面于是看到“第 1/1 次”，第二次连续超时直接以出错块收口，不会让用户等着不存在的第 2 次。退避仍按总重发次数 `retries` 算。
- 不改 `classify.ts`、`models.md` 输出 18 的码与 `retryable`；超时仍是 `network`、`retryable: true`。
- 缺省值：`nbook.agent/modelRetries` 10 改 5（`shared/settings.ts`）；`nbook.models/streamFirstEventTimeoutSeconds` 与 `streamIdleTimeoutSeconds` 不动（300）。

## K3 测试模型

`testing/model.ts` 的 `Reply`（第 14 到 32 行）加可选 `code?: string`，第 75 行 `fail` 分支的 `error` 带上它。这样 `buffer.test.ts` 与 `retry.test.ts` 能写出“连续两次 `first-event-timeout`”（还要 `retryable: true`）。

## 已知限制（写进 Spec 与计划“不做与风险”，不改机制）

- 开发者 2026-12-12 决定：`anthropic-messages` 在 pi-ai 内层自带写死的重发（`providers/anthropic.ts` 的 `PROVIDER_MAX_RETRIES = 10`，无开关，503、529 都在内），不写 `modelFailed`、气泡的次数不动。一直 503 时一次外层尝试发 11 个 HTTP 请求、累计退避约 46 秒（实测），缺省 5 次重发共 6 次外层，约 5 分钟才出错。`openai-completions`（`maxHttpAttempts: 1`）不受影响，外层 6 次约 16 秒。上游调研见 [evidences/pi-ai-anthropic-retry.txt](../evidences/pi-ai-anthropic-retry.txt)：本机 18.14.0 与上游 v19.5.1 都没有关掉或改次数的选项；调研列的做法 A（在 `omp.ts` 的 `counted` fetch 包装里对可重发的 5xx、429 响应改写成带超长 `retry-after` 的同状态响应，让提供方立刻抛原错误，实测只发 1 个请求）无新依赖、改动局限在 `omp.ts`，但靠一个未文档化的“头超上限就放弃”行为，要在包装里先记下真实的 `retry-after` 给适配器用。本 Task 按开发者决定只记已知限制，要不要做 A 另交开发者。
- 流中途空闲超时没有码，照旧按 `modelRetries` 重发，最坏 6 × 300 秒约 30 分钟，每次重发丢掉半截回复重新生成。本 Task 不改（“缩短等待”只覆盖首事件与快速失败）。
- 单轮长任务溢出后：出错时那一轮已 `turnEnded{error}` 提交，运行内的自动压缩有“步切点”，出错后空闲时手动 `/compact` 只剩“轮切点”，摘要类方法可能把整轮包括用户原话压成摘要（compact.ts 第 89 到 112 行、kit/compaction/cuts.ts 第 19 到 23 行，从代码推断，未实测）。计划不把“出错、`/compact`、继续”当正路宣传；转录器仍修“只压缩的运行不该清掉可继续”的偏差（transcript.md）。
- 缺省重发缩短、出错即关门（输出 117）后，无人值守的运行（后台任务提醒的唤起、bot 日程开的运行）抖动超过十几秒更常停在“等用户”；日程对留着的话有补救（至多 3 次放行），带唤起的提醒没有。接受取舍；t10 日程开工时再看要不要按运行开启者给更大的 `maxRetries`（`host.retry` 现在拿不到运行上下文，要改合同，不在本 Task）。CHANGELOG 写明。
