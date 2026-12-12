# t35 视图部分（切片 3）：packages/nb-agent-ui/src/vue/ 与 Lab 场景

属于 [plan.md](../plan.md) 的 3.5。开工前读 ui-development Skill、components.md、nb-ui 的 ui-development-spec 与各组件的并列 `.md`。

## V1 输入框

- `ComposerView.resume`（types.ts 第 521 行）由 `boolean` 改成 `ResumeState | null`，`ResumeState = "interrupted" | "error" | "error-fix" | "error-wait"`（transcript.md T1）。
- **缺省显式为 null**：`createAgentContext` 的 composer 缺省（context.ts 第 45 到 49 行）补 `resume: null`；`AgentConversationComposer.vue` 第 232 行的 `resuming` 写 `resume != null`（旧宿主、测试不给字段时 `undefined` 也不进继续态）。迁移清单：`AgentConversationComposer.dom.test.ts` 第 439、561 行的 `resume: true` 改 `"interrupted"`；Lab 的 `AgentConversationComposerFixture.vue`、`composer-host.ts`、`view.scenes.ts`、`composer.scenes.ts`（目录 `packages/neuro-book/src/plugins/lab/web/fixtures/nb-agent-ui/`）；session-host（第 2489 行）。
- 占位文字按档（新键在 `composer.` 下，zh-CN 与 en-US 同批写，过 `locales.test.ts`）：

  | `resume` | zh-CN | en-US |
  |---|---|---|
  | `interrupted` | 照旧 | 照旧 |
  | `error` | 上一轮出错了。按回车继续，或输入内容后发送 | The last turn failed. Press Enter to continue, or type to send a new message |
  | `error-fix` | 上一轮出错了。处理后按回车继续，或输入内容后发送 | The last turn failed. Fix it, then press Enter to continue, or type to send a new message |
  | `error-wait` | 请求太频繁。稍等片刻按回车继续，或输入内容后发送 | Too many requests. Wait a moment, then press Enter to continue, or type to send a new message |

  与留着的话同时：三档出错共用一句 `placeholderResumeHeldError`，“上一轮出错了，排队的话已暂停。按回车继续”（The last turn failed and your queued messages are paused. Press Enter to continue）；不再分“处理后”（窄场景，不值得再加两个键）。英文过长时沿用现有截断规则，悬停给全文。
- 发送键换成继续（图标与大小不变）、空着回车发 `run.continue`、写了字照常发送，与中断相同（[`ui/agent-conversation-view.md`](../../../../../../docs/specs/ui/agent-conversation-view.md)“输入框与待处理区”）。发送键的标题与读屏文字同占位文字的动作。
- 数据属性：`data-resume` 挂在 `AgentConversationComposer` 上，值是 `resume` 的四种字符串，没有继续态时不带。
- `run.continue` 被拒（session-host `case "run.continue"` 现在没有留着的话时直接 `await remote.start(...)` 并丢掉结果）：按已有 `conversation.continue.failed` 把失败码放进提示（`startProblem` 的 `read-only`、模型解析失败，以及 `already-running`），补一例。

## V2 重发行（新组件 `AgentRetryNotice.vue`，配 `.md`、dom 测试，目录 `vue/stream/`）

- 位置：最新一轮、`ctx.run.status` 是运行中、`ctx.run.retry !== null` 且 `retry.cause !== null` 时，画在助手一侧块的末尾；视图不自己判断“这是不是最新一轮”以外的状态。
- 单独成组件，自己读 `ctx.now`（宿主每秒换 `ctx`）：`AgentConversationTurn.vue` 第 48 到 61 行有意把 `ctx.now` 隔成 `now` 计算量，宿主每秒换 `ctx` 时整轮不重算，倒计时不能直接写在 turn 模板里。时间走 `ctx.now`，不另起定时器；秒数算法与状态栏共用一个纯函数。
- 内容：提醒色小字、转圈图标；等待中（`resumeAt` 不为 null）“原因，N 秒后重发（第 a/m 次）”，在途（`resumeAt` 为 null）“原因，正在重发（第 a/m 次）”；文案键见 transcript.md T3。**这一行从第一次重发起一直留到这一轮有结果**，不随请求在途而卸载，所以不闪、气泡高度不跳，e2e 也不用靠拉长 `retry-after` 才看得到。
- 消失：下一条回复、第一个流式增量、收口、停止（transcript.md T2）。刷新重连后按快照恢复。
- 可达性与动效：`role="status"`，只在出现和原因变化时播报，秒数与次数 `aria-hidden`；秒数与次数用 `tabular-nums`；出现与消失淡入淡出用现有 token，减弱动效下直接出现；同名 `.md` 写出现、消失、减弱动效三态的令牌与时长。
- 数据属性：`data-retry-notice`，带 `data-attempt`、`data-max`、`data-phase`（`waiting` 或 `sending`）。
- 状态栏的“重发 a/m，N 秒后”保留（这一轮滚出视口时它是唯一提示），与这一行是同一个数据。

## V3 继续之后，同一气泡里的画法

继续是没有新用户消息的运行，它的助手消息并进上一次失败的那一组（`conversation-turns.ts` 的 `splitIntoTurnGroups` 第 268 到 279 行、`resolveStatus` 第 640 到 668 行、`isOutcome` 第 194 行；行号来自前端审查，实施时先读）。要写定的画法：
- 同一组里，旧错误块在“这一组又有了新的助手消息”时收进过程区，不留在结果位；新回复、新的重发行在后面。
- 折叠摘要的告警（`turnAlert`）只在出错块是这一组最后一个非系统块时才标红；继续成功后摘要不再标红，继续中（运行中）也不标。
- 写进 Spec（`ui/agent-conversation-view.md` 的分轮视图一节）；`conversation-turns.test.ts` 喂 `[user, error, assistant(新)]` 看 `blocks`、`status`、`alert`；Lab 登记场景 `error-continue-running`（旧错误块加重发行加流式新回复）。

## V4 Lab 场景

登记：`host-resume` 加出错三档各一例；等重发（等待中、在途、`cause` 为 null 不画）；继续之后同组；英文版的 390 宽场景各一个（占位文字与重发行在 390 宽下的折行与截断）。新文件放进草稿区后碰一下 `component-index.ts`（仓库记忆“Lab 新文件要碰一下索引”）。
