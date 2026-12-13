---
schema: nbook.task/v2
taskId: t35-error-continue
status: planned
updated: 2026-12-12
---

# bot 出错后接着聊：出错结束给“继续”、按原因写文案、重发进度进气泡、缩短等待

## 目标与范围

重试用完后用户点继续即可接着跑，同一句话只发一次；见 research/2026-12-12-bot-experience 的 daily.txt“503 与重复消息”

合同：[`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)（用户的 `resume` 接着跑出错的运行、首事件超时重发）、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md)（出错后的继续、原因文案、重发进度）；计划 [plan.md](plan.md)，Spec 改动草稿 [spec-diff-draft.txt](spec-diff-draft.txt)。

## 当前状态

2026-12-12 经 nbdev 新建。依据：[体验报告](../../research/2026-12-12-bot-experience/daily.txt)的“503 与重复消息”。计划草稿 1（Opus 写），真实内核探针 [evidences/kernel-probe.txt](evidences/kernel-probe.txt)：内核的 `start` 本来就能接着跑以出错收口、最后一轮没完成的运行，界面不给“继续”只因转录器只认 `interrupted`。

决定：

1. 方向（开发者 2026-12-12“同意，就这么走”）：出错收口后给“继续”，不在 bot 档放开“重试”。
2. 计划的五项待确认（开发者 2026-12-12“这五项都按推荐同意”）：(1) 缺省值改为模型重试 5 次、首事件超时 120 秒、首事件超时连续最多重发 1 次，所有会话同一档；(2) 错误块上不放“继续”按钮，继续只在输入框（占位文字与发送键）；(3) 原因文案带状态码，例如“模型服务繁忙（503）”；(4) 用户的 `resume` 放开到出错的运行，会话与宿主发的不放开；(5) 被用户停止的那一轮仍不给继续，不另开 Task。
3. 计划审查（前端 12 条、内核 11 条，[前端](evidences/design-review-frontend.txt)、[内核](evidences/design-review-backend.txt)、[处理](evidences/design-review-disposition.txt)）引出两项，开发者 2026-12-12 答“都同意”：(1) 撤回决定 2(1) 的“首事件超时 120 秒”：本机大模型长上下文预填充与先长时间思考的推理模型首字常要 150 秒以上，120 秒会次次失败；改为保持 300 秒，只把首事件超时的连续重发限到 1 次，文案指向可调的设置；(2) anthropic-messages 的路径在 pi-ai 内层自带写死的 10 次重发（无开关），一直 503 时约 5.5 分钟才出错、气泡的次数不动：记已知限制，另查 pi-ai 上游。

4. 计划草稿 2（`f81312abe`）主会话接受，含它自补的几处：首事件超时重发的 `retry` 写“连续超时次数 / 上限”（1/1）；重发行在第一个流式增量时也清掉；错误块只写短原因，“改好后可以继续”由输入框占位承担；带留着的话时三种出错档共用一句占位；`thinking-loop` 按 models.md 失败表列入“不给继续”。
5. pi-ai 调研（[evidences/pi-ai-anthropic-retry.txt](evidences/pi-ai-anthropic-retry.txt)）：本机 18.14.0 与上游最新 v19.5.1 的 Anthropic 内层 10 次重发都没有开关。调研列的做法 A（在 fetch 包装里给可重发的回应加超长 `retry-after` 诱使提供方立刻抛错）靠未文档化的行为，主会话不采用；本 Task 只记已知限制，给上游提 issue 待开发者同意。
6. 上游（开发者 2026-12-12“这两点都同意”，[调研](evidences/pi-ai-issue-research.txt)）：给 can1357/oh-my-pi 提小 PR，让 Anthropic 提供方循环也认 `maxHttpAttempts`（不传时仍是 10 次）。主会话在仓库外准备改动、回归测试与正文草稿；开发者审过、亲自跑通复现、用自己的话改正文后用自己的账号提交（上游 CONTRIBUTING 要求）。不阻塞本 Task。
7. 实施进展（分支 `w00043-t35/error-continue`）：切片 1–4 已提交，到 `58c3a27fc`。内核审查 K1、K3–K5 已改；输入框提示文字被裁成半行的库问题已在 nb-markdown 修好（单行、放不下时省略号）；`modelRetries` 缺省值改为 5；出错后继续有 e2e，普通会话与 bot 各一条（503 带 `retry-after: 3`，话只发一次）。受影响测试的 7 条失败逐条归类，都是负载超时或原有失败。
8. 不给“继续”的码表：上一段让 nb-agent-ui 的核心在运行时依赖 nb-harness，推翻了“核心不依赖任何包”的边界。主会话改回该边界的现有做法：nb-agent-ui 自己写一份，nb-harness 只作开发依赖，用契约测试核对两份相等（[monorepo-boundaries](../../../../../docs/modules/monorepo-boundaries.md) 原有写法）。

## 下一步

进行中：码表改回、前端审查处理 1–9（[处理表](evidences/impl-review-frontend-disposition.txt)）。之后：在恢复的 bun.lock 上跑受影响测试；切片 5（Spec 晋升、已知限制 K2、K6、错误块不让摘要标红的 Spec 改动、CHANGELOG）；合入 master。
