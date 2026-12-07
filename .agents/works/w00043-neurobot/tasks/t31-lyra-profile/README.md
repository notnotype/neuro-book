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
3. 开发者 2026-12-03 答[待定问题](questions.txt)：书里的星璃会话不带记忆（问题 1 选 A）；岗位换新 key、已有 bot 记录与主对话交 [t27](../t27-state-migrations/README.md) 的统一迁移脚本（问题 2 选 B），t31 要等 t27 或与它一起合入。
4. 其余按推荐、开发者没另说：星璃预设绑星璃岗位，写作助手当 bot 岗位的能力保留给第三方预设（问题 3 A）；内置人设换成 Lyra 人设的改写版，已建 bot 的 `persona.md` 不动（问题 4 A）；w00050 的手记不作种子、另建 Task（问题 5 A）；写书的规矩与写作助手共用（问题 6 A）。

5. 2026-12-03 t27 规划者补了交给 t27 的迁移清单漏掉的一处：Profile 笔记目录 `<状态根>/agent/profiles/nbook.bots.companion/`（`profile://` 的落点），并进 t27 的 0002。

6. 开发者 2026-12-07 改决定 3 的第二句：星璃岗位沿用旧 key `nbook.bots.companion`，只改名字（“星璃”）、提示词与 `hidden`，不换 key、不迁移（t27 的 omp 审查数出：27 条里约 11 条、5 条阻断中的 4 条都只因原地改写会话日志、bot 记录、设置文件与笔记目录才有）。已有 bot 与主对话、Profile 设置里按 key 存的模型与审批模式、Profile 笔记目录都不动，下次打开时按现有的 Profile 版本机制换上新写法。t31 不再依赖 t27。取代决定 3 的“换新 key”，其余不变；plan.md 第 2 稿里换 key 与迁移的部分要改。

7. 开发者 2026-12-07 答第 4 稿的待确认 2：星璃在 bot 的主对话里也读用户级 `user://AGENTS.md`，要（用户级规矩在 bot 里也生效）。8. 开发者 2026-12-07 答待确认 1（新建会话的选择框）：同意先按现状，每次问（写作助手第一、回车选它）；以后嫌烦再改规则。

## 当前状态

2026-12-03 经 nbdev 新建；[计划](plan.md)初稿与[待定问题](questions.txt)（Opus 规划）已写、已答（决定 3、4），计划第 2 稿后，决定 6 改了 key，第 3 稿已按它改好（沿用旧 key，同 key 换版本，不迁移）。第 3 稿读代码发现：去掉 `hidden` 后每次“新建会话”会先弹“选择 Profile”（现有 Spec `agent/conversation.md` 输出 1：不隐藏且可用的 Profile 多于一个时先选），e2e 里约 10 处新建要处理选择框；计划按现有 Spec 做、不改规则，写进“待开发者确认”。

## 下一步

1. 计划第 4 稿已定（审查处理见 evidences）；写 planned Spec，派 coder 按 S1–S4。
