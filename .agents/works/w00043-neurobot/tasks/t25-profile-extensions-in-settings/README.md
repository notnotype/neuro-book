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

## 2026-12-01 扩大范围

开发者在 t09 的讨论里给出槽位与扩展的信息关系，本 Task 从“设置里装扩展”扩成“槽位与扩展的约定”提案：
1. NeuroBook 官方约定的槽位：Profile 作者与插件作者都认（现有 `opening`、`stickers`；t09 加 `persona`、`memory`；Skill 目录等以后的）；
2. Profile 可以引用插件提供、内核不认识的槽位：插件在就有内容，不在就没有；
3. 插件想给特定或全部 Profile 提供某个槽位的实现，Profile 作者安排到某处（现状：自动扩展装进全部、按需扩展由 Profile 点名、`<Slot name>` 与稳定通配槽安排位置；缺插件声明“想给哪些 Profile”、插件槽位的命名约定）；
4. 扩展经 reduce、on、intercept 等方式改上下文（开发者叫“Elm 扩展”），能用槽位的尽量不用；Profile 设置界面要能配置这类扩展。
现状调研见主会话 2026-12-01 的记录（槽名、摆放与丢弃、装配方式、表情包与 Skill 的进入方式、设置页现有项）。t09 只用到“官方槽位加缺省布局”，不等本 Task。

## 当前状态

2026-11-30 经 nbdev 新建，尚未开工。

## 下一步

按 docs/proposals/README.md 写提案，交开发者看。
