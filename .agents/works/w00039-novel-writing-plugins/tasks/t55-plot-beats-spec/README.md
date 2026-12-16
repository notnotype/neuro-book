---
schema: nbook.task/v2
taskId: t55-plot-beats-spec
status: active
updated: 2026-12-16
---

# 剧情侧第二版的 Spec：以拍为单位的因果网与章节编排

## 目标与范围

把已接受的[剧情侧第二版提案](../../../../../docs/proposals/world-engine-plot-beats.md)（ADR [0073](../../../../../docs/adr/0073-plot-beat-order-is-a-per-line-key.md)、[0074](../../../../../docs/adr/0074-plot-beat-certainty-replaces-plan-and-written.md)）写成 Spec：按提案“对 Spec 的预期改动”改 `docs/specs/canon/` 与 `docs/specs/plot/` 里受影响的条目（改动的条目标 planned），新建拍、因果网图、章节编排三份 Spec。来源是 [t54](../t54-plot-ui-redesign/README.md) 的 26 轮评审与十一段原型。

开发者 2026-12-16 对提案的十条待定项回“都同意，审查完后直接开始实施”：Spec 写完、审查处理后直接写实施计划并开工，不再停下确认；本该开发者确认的点记进 Work 的[待确认清单](../../pending-confirmations.md)。

不做：总览页、全书目标表、人物分页、故事侧栏（另开 Task 先出原型）。

## 当前状态

2026-12-16 开工。分两段写：先内核（canon 的 model、revisions、worldlines、time、project、components、agent-tools），再剧情插件与界面（plot 各份、canon/author-ui、新建三份）。

## 下一步

1. 内核 Spec 改写，Sonnet 快速审查（碰日志与数据格式）。
2. 剧情插件与界面 Spec，前后端各派审查。
3. 写实施计划（含画布选型对照），拆实现 Task。
