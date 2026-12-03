---
schema: nbook.task/v2
taskId: t31-lyra-profile
status: planned
updated: 2026-12-03
---

# 星璃岗位与默认岗位：去掉常驻助手

## 目标与范围

开发者 2026-12-03：Profile 留两个，一个星璃的（以用户 Profile“星璃 · Lyra（真典+星璃）”为底改造，书里的普通会话也能选），一个默认的（写作助手，人设与记忆只在 bot 的对话里出现）；常驻助手去掉，“后台”分组不再装它。

起因：开发者问 Profile 设置里为什么有“常驻助手”和“写作助手”两个、常驻助手为什么在“后台”。现状：常驻助手 `nbook.bots.companion`（`bots/backend/profile.ts`）是 2026-11-19 为星璃预设新建的内置岗位，不绑书、带 `persona`、`memory` 槽，标 `hidden` 只为不进“新对话”的选择，被 Profile 页按 `hidden` 一起归进“后台”一组（`agent/profile-settings.md` 输出 2）。写作助手 `nbook.agent.main` 给书里的普通会话。“星璃 · Lyra（真典+星璃）”是开发者 11-18 写在开发状态根的用户 Profile（`user/profiles/lyra.profile.tsx`、`lyra-core.ts`，不在仓库里）：双人格写法（真典管思考与工具、星璃管对外），自带记忆扩展。

合同：预计改 [`agent/builtin-profiles.md`](../../../../../docs/specs/agent/builtin-profiles.md)（写作助手按有书、没书写；新增星璃岗位）、[`bots/bots.md`](../../../../../docs/specs/bots/bots.md)（预设的岗位）、[`bots/memory.md`](../../../../../docs/specs/bots/memory.md)、[`agent/profile-settings.md`](../../../../../docs/specs/agent/profile-settings.md)（“后台”一组）；已有 bot 记录里的岗位改指新 Profile，按“不兼容旧设计或统一迁移脚本”交 [t27](../t27-state-migrations/README.md)。

## 决定

1. 开发者 2026-12-03：“留两个：一个星璃的，一个默认的。如果维护起来更好看，留两个也是可以的。或者留一个：可以配置人格和记忆”；“也就是在某本书的普通会话里用真典＋星璃的写法”。主会话按“留两个”定：星璃的提示词可以照她的写法自由改，不在默认岗位里加条件分支。
2. 星璃岗位在书里的普通会话也能选（不 `hidden`）。

## 当前状态

2026-12-03 经 nbdev 新建，决定已记；待写计划。

## 下一步

1. 写计划与待定问题（星璃岗位在没有 bot 的普通会话里记忆放哪、人设怎么来；写作助手没书时的提示词；Profile 页分组；迁移），交开发者确认。
