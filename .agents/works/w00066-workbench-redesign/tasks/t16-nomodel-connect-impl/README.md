---
schema: nbook.task/v2
taskId: t16-nomodel-connect-impl
status: active
updated: 2026-12-20
---

# “还没有模型”装进真实工作台：接上模型与四步教学

## 目标与范围

把主人选定的“还没有模型”定稿装进真实工作台：第一屏、选一家、填密钥、选模型、七种接不上的说法、接上后的教学与“帮助”里再学一遍；接入流程与失败分类和新手引导共用一份。

合同：[`models/connect.md`](../../../../../docs/specs/models/connect.md)、[`models/service.md`](../../../../../docs/specs/models/service.md) 输出 30 到 32、[`onboarding/first-run.md`](../../../../../docs/specs/onboarding/first-run.md) 输出 7、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 76 与 79 到 81。做法见 [`plan.md`](plan.md)。

## 当前状态

2026-12-20：Spec 已写成 planned；计划过了一次独立审查（[`evidences/plan-review.md`](evidences/plan-review.md)，17 条），意见已改进计划与 Spec。改动前的 e2e 基线（`bots-chat`、`onboarding`）23 条全过。代码分支 `notnotype/w66-nomodel-impl`，从切片 A 开始写。

## 下一步

按 `plan.md` 的切片 A 到 G 实施；合入要主人点头。
