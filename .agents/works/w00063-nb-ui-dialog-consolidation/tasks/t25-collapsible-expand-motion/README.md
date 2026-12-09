---
schema: nbook.task/v2
taskId: t25-collapsible-expand-motion
status: planned
updated: 2026-12-09
---

# CollapsibleCard 与 CollapsibleRow 加展开过渡

## 目标与范围

两者的正文用 v-if 直接挂卸，没有高度过渡，违反“状态变化有动效”；复用 Collapsible 的高度过渡，减弱动效时只淡入淡出，同步两份 .md 的“状态”。来源：w00053 t11 第 1 轮原型（report_issue 行与 feedback_draft 卡片展开）

2026-12-09 扩大范围（w00053 t11 评审板 v3 的 `r2-lib` 选了 `collapsible`）：`CollapsibleCard` 的 `icon` 改为可选；正文可以贴边（包 `CodeBlock` 时不出双框）；箭头改成转角过渡，不是两个图标互换。

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-09 经 nbdev 新建，尚未开工。

## 下一步

待补充。
