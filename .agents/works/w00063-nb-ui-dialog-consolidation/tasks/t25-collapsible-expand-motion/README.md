---
schema: nbook.task/v2
taskId: t25-collapsible-expand-motion
status: done
updated: 2026-12-09
---

# CollapsibleCard 与 CollapsibleRow 加展开过渡

## 目标与范围

两者的正文用 v-if 直接挂卸，没有高度过渡，违反“状态变化有动效”；复用 Collapsible 的高度过渡，减弱动效时只淡入淡出，同步两份 .md 的“状态”。来源：w00053 t11 第 1 轮原型（report_issue 行与 feedback_draft 卡片展开）

2026-12-09 扩大范围（w00053 t11 评审板 v3 的 `r2-lib` 选了 `collapsible`）：`CollapsibleCard` 的 `icon` 改为可选；正文可以贴边（包 `CodeBlock` 时不出双框）；箭头改成转角过渡，不是两个图标互换。

合同：组件同名 `.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，一批做在分支 `feat/w00063-t24-t34-lib-batch`（t24 到 t33 十个 Task 各一个提交，worktree `.worktree/w00063-t24-t34-lib-batch`），合入 master 前的验证见下。CollapsibleCard、CollapsibleRow 的正文走 `Collapsible` 的高度与透明度过渡（减弱动效只淡入淡出，首次挂载不播入场）；CollapsibleCard 的 `icon` 可选，加 `flush`（正文贴边，上沿一条分隔线，下角随圆角裁），箭头是一个转 90 度的图标。两份 .md 同步。

## 证据

- components.test 加卡片与行各一条；nb-agent-ui 全量 288 条过（调用方不受影响）；Lab 加卡片 no-icon 场景。
- nb-ui 全量 Vitest、nb-ui 与 neuro-book 的类型检查、Lab 夹具挂载测试、架构测试与 SDK 测试、`governance:check` 的结果记在 t24 的“证据”一节。

## 下一步

无。
