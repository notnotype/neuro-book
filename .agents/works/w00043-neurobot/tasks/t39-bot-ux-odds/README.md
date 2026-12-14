---
schema: nbook.task/v2
taskId: t39-bot-ux-odds
status: planned
updated: 2026-12-12
---

# bot 体验的零碎：停止并清空、重复的已停止、补充说明与排队的说法、续跑耗时、会话列表里的主对话

## 目标与范围

见 research/2026-12-12-bot-experience 的 user.txt 条目 14 与 daily.txt

合同：见 [plan.md](plan.md) 的“Spec 与文档改动”与 [plan/spec-and-tests.md](plan/spec-and-tests.md)。

## 当前状态

2026-12-13：计划草稿 1（Sonnet 写，`ad6c31473`）：[plan.md](plan.md) 加 [plan/](plan/) 两份细节，问题 P1–P8（P8 不做）；停止的两个真实内核探针见 [evidences/stop-probe.txt](evidences/stop-probe.txt)。

决定（开发者 2026-12-14，计划“待确认”）：

1. 叫法：补充说明不变；Ctrl+回车发的、等这一轮结束才发的改叫“稍后发送”；两种合起来叫“待发消息”（例如“已暂停 2 条待发消息”）。只改文案。
2. 资源管理器会话视图的“开着的”不列 bot 的主对话与它派的子会话，与“全部”一致（主会话按推荐定：主对话有自己的入口，只在来源上过滤，可逆）。

## 下一步

按上面的决定改成计划草稿 2，然后前后端各一位 Sonnet 做设计审查。
