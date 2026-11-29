---
schema: nbook.task/v2
taskId: t02-composer-references
status: active
updated: 2026-11-29
---

# Composer 引用与拖入 Agent 的资源

## 目标与范围

Composer 的 @ 菜单能引用会话、Profile 笔记、临时文件、Skill 等已注册方案里的文件；从资源管理器把这些文件拖进输入框成为引用。bot:// 等 nbook.bots 注册 bots:// 方案后再接（agentGlobalAddress 按会话 owner 展开）。

来源：Work 目标里 t01 之外的部分（t01 的“下一步”，开发者 2026-11-29 同意先开 Task）。

合同：会改 [agent/conversation.md](../../../../../docs/specs/agent/conversation.md) 输出 28（`@` 引用，现在只列项目里的文件，插入 `[名字](project://路径)`）与输出 31（附件的拖入）；引用的打开沿用 t01 晋升的输出 58 与 [workspace/markdown-dialect.md](../../../../../docs/specs/workspace/markdown-dialect.md) 输出 29。`bot://` 依赖 `nbook.bots` 注册 `bots://` 方案（[NeuroBot 提案](../../../../../docs/proposals/neurobot.md) 的记忆一节），现在代码里没有注册，不在本 Task 开工范围。

## 决定

| 日期 | 决定 |
|---|---|
| 2026-11-29 | 开发者：`@` 菜单在作品之外只加当前对话自己的（当前会话的 `home/`、当前 Profile 的笔记、当前会话的临时目录）；别的会话的文件从资源管理器拖进来 |
| 2026-11-29 | 开发者：引用写全局地址（`sessions://<id>/home/…`、`profiles://<Profile>/…`），fork、换 Profile 后仍指同一个文件 |
| 2026-11-29 | 开发者：从资源管理器拖进来的图片也是引用，不复制成附件 |
| 2026-11-29 | 开发者：资源管理器右键加“引用到对话” |

## 当前状态

2026-11-29 查清现状（`@` 只查作品的 `find`；挂载方案没有 `find`；资源树拖到输入框落到工作台的“打开文件”；输入框只接系统拖入的附件；引用原样发给模型、模型按地址读），开发者定了四条，写好[计划](plan.md)，等确认。

## 下一步

开发者确认计划后开 Work 分支，从第 1 片（挂载方案的 `find`）做起。
