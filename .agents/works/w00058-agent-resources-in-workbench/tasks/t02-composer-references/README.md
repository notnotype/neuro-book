---
schema: nbook.task/v2
taskId: t02-composer-references
status: planned
updated: 2026-11-29
---

# Composer 引用与拖入 Agent 的资源

## 目标与范围

Composer 的 @ 菜单能引用会话、Profile 笔记、临时文件、Skill 等已注册方案里的文件；从资源管理器把这些文件拖进输入框成为引用。bot:// 等 nbook.bots 注册 bots:// 方案后再接（agentGlobalAddress 按会话 owner 展开）。

来源：Work 目标里 t01 之外的部分（t01 的“下一步”，开发者 2026-11-29 同意先开 Task）。

合同：会改 [agent/conversation.md](../../../../../docs/specs/agent/conversation.md) 输出 28（`@` 引用，现在只列项目里的文件，插入 `[名字](project://路径)`）与输出 31（附件的拖入）；引用的打开沿用 t01 晋升的输出 58 与 [workspace/markdown-dialect.md](../../../../../docs/specs/workspace/markdown-dialect.md) 输出 29。`bot://` 依赖 `nbook.bots` 注册 `bots://` 方案（[NeuroBot 提案](../../../../../docs/proposals/neurobot.md) 的记忆一节），现在代码里没有注册，不在本 Task 开工范围。

## 当前状态

2026-11-29 经 nbdev 新建，尚未开工。

## 下一步

开工前先查清现状再写计划：`@` 菜单的数据源（`find` 只查项目）怎样扩到挂载方案（列哪些方案、按当前会话与 Profile 过滤还是全列、写进消息的是单数地址还是全局地址）；资源管理器拖进 Composer 现在是什么行为（编辑组的拖放落点已有，输入框没有）；附件与引用的区别（拖入图片是附件还是引用）。会改变结果的几处列成问题交开发者定。
