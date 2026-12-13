---
schema: nbook.task/v2
taskId: t36-bot-health-and-approval
status: planned
updated: 2026-12-13
---

# bot 的状态与审批说清楚：人设记忆失效提示、注定失败的写入不先审批、写设定的审批卡与结果

## 目标与范围

见 research/2026-12-12-bot-experience 的 user.txt 条目 12、19–21 与 daily.txt 的审批（发现 7）、人设记忆（发现 8）两节。六个问题（P1 到 P6）与各自的现状、处理见 [plan.md](plan.md) 的“问题清单”；t13、t34、t35 已解决的部分不重做；条目 22 不做。

合同（计划里要改的 Spec，草稿全文在 [plan/spec-draft.md](plan/spec-draft.md)，都标 planned）：[`bots/memory.md`](../../../../../docs/specs/bots/memory.md)、[`bots/view.md`](../../../../../docs/specs/bots/view.md)、[`agent/permissions.md`](../../../../../docs/specs/agent/permissions.md)、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md)、[`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md)、[`canon/agent-tools.md`](../../../../../docs/specs/canon/agent-tools.md)。

## 当前状态

2026-12-13：计划草稿 1（Sonnet 写），[plan.md](plan.md) 加 [plan/](plan/) 三份细节；未经审查，未实施，没有改产品代码。四片：S1 文件方案的拒绝原因、S2 批准前检查（canon 没指明书）、S3 审批卡与结果行（canon_write）、S4 人设与记忆的状态项。计划末尾有四项待确认。

## 下一步

1. 主会话看待确认四项，定后按计划审查流程交审查。
2. 审查通过后按 S1 到 S4 的顺序实施；S4 开工第一步先核对 design.md 里标“待核”的几处。
