---
schema: nbook.task/v2
taskId: t50-subagent-card-fold-timing
status: active
updated: 2026-12-09
---

# 子代理卡片的完成态与这一轮收起的时机

## 目标与范围

子代理完成时卡片先画出已完成再随这一轮收起；这一轮不再收起、展开、再收起地闪动（t44 诊断时看到的两点，开发者 2026-12-09 定要修）

合同：[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 33、36（回执还没交进会话的也算进行中）；[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 22（活动变化立即推）。计划：[`plan.md`](plan.md)。

## 当前状态

2026-12-09 完成，合入 master。开发者确认计划后，实现派 Sonnet coder（`4b00b6af1`：`PushThrottle.triggerNow`，子树在后代活动变化时立即推），会话宿主一侧由主会话改。

- **计划前提有误，实施时修订**（[`plan.md`](plan.md) 的“实施时的修订”）：提醒被会话受理后，任务要到 `wait` 开头清理时才移出，“还列着”不等于“回执没交进会话”。改成远程 `jobs` 带 `awaitingReceipt`，与后台任务清单列不列共用 `receiptOutstanding`（`ad4902276`）；行为与开发者确认的一致。
- **实现审查**：Sonnet，阻断 0、重要 2、建议 5（[`evidences/impl-review.txt`](evidences/impl-review.txt)），处理在 `509cd961a`：
  - 1（重要，`awaitingReceipt` 在回执被受理时就放手，可能早于“在跑”帧到窗口）：接受取舍。受理时那次 `jobsChanged` 离任务结束那次不到 250 ms、被节流推迟，晚于运行开始；带探针 30 遍没有出现。Spec 措辞改成“回执交进会话之后才收起，回执唤起的那次运行并进同一轮，跑完再收起”。
  - 2（写入结果未知时一直展开）：写进 Spec 作已知限制。
  - 3（窗口规则没有单测）：抽成 `activeCallsOf` 并补用例，变异（去掉 `awaitingReceipt` 一支）失败。
  - 4（立即推送没有下限）：不改。活动只含状态、运行、待处理与压缩，一次运行翻几次；收益小。
  - 5（`receiptOutstanding` 对在跑的也返回真）、6（活动初值）：照改。
  - 7（测试与注释细节：重复的清零语句、对照段残留计时）：不改，不影响区分。
- **效果**：验收 2 带探针 30 遍（[`evidences/probe-30.txt`](evidences/probe-30.txt)），30 遍都是运行中 → 完成 → 收起，没有收起再展开，“完成”停留 254–585 ms（假模型；真实使用还要加一次模型请求）。修之前 17 遍看不到完成、3 遍闪动。
- **验证**：`agent` 插件目录 868 过、12 跳过、0 失败（审查修正后再跑 `session-host`、`subagents`、`jobs`、`subagent-tree`、`task-rows`）；typecheck、`governance:check`、`docs:check` 通过；e2e `agent-subagents` 与 `agent-conversation` 共 41 条通过。变异：`triggerNow` 换回节流、`awaitingReceipt` 恒假、`receiptOutstanding` 把已受理算进去、`activeCallsOf` 去掉回执一支，各有用例失败。
- 途中一次 typecheck 报 101 个 nb-agent-ui 场景的类型错误，是 worktree 里的增量缓存过期，清掉 `node_modules/.cache/tsbuildinfo` 后 0 个。

## 下一步

无。
