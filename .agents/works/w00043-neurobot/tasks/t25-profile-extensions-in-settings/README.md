---
schema: nbook.task/v2
taskId: t25-profile-extensions-in-settings
status: planned
updated: 2026-11-30
---

# Profile 的扩展在设置里装（提案）

## 目标与范围

开发者 2026-11-30 提出：插件提供的槽（例如表情包、Skill 目录）现在要改代码才能装上，能不能在设置里装。槽是 Profile 提示词里的具名位置，由扩展经 `contribute` 交内容（[`harness/profile.md`](../../../../../docs/specs/harness/profile.md)）；一个 Profile 装哪些扩展写在 Profile 的声明里。设置里装就是给 Profile 页加“扩展”一节（同工具、Skill 的白名单），还要定：哪些扩展允许用户装、扩展交的槽没被模板摆位时放哪、与工具白名单的关系、对缓存的影响。

开发者选“先写提案，核心做完再实施”：本 Task 只写提案，实施排在 w00043 核心之后。

合同：提案阶段不改 Spec；预计改 [`agent/profile-settings.md`](../../../../../docs/specs/agent/profile-settings.md)、[`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md)、[`harness/profile.md`](../../../../../docs/specs/harness/profile.md)。

## 当前状态

2026-11-30 经 nbdev 新建，尚未开工。

## 下一步

按 docs/proposals/README.md 写提案，交开发者看。
