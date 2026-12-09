---
schema: nbook.task/v2
taskId: t50-subagent-card-fold-timing
status: planned
updated: 2026-12-09
---

# 子代理卡片的完成态与这一轮收起的时机

## 目标与范围

子代理完成时卡片先画出已完成再随这一轮收起；这一轮不再收起、展开、再收起地闪动（t44 诊断时看到的两点，开发者 2026-12-09 定要修）

合同：[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 33、36（回执还没交进会话的也算进行中）；[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 22（活动变化立即推）。计划：[`plan.md`](plan.md)。

## 当前状态

2026-12-09 经 nbdev 新建；计划写好，等开发者确认要点。

## 下一步

开发者确认计划后实施（一片），验收 2 带探针 30 遍数闪动与完成先于收起。
