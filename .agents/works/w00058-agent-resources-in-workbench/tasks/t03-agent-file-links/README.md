---
schema: nbook.task/v2
taskId: t03-agent-file-links
status: done
updated: 2026-11-29
---

# Agent 在回复里用链接引用文件

## 目标与范围

Agent 在回复里提到的文件，用户点了就在编辑器里打开。

来源：w00058 Work 目标“Agent 回复里用链接引用文件”；t01 计划把它划给另开的 Task，开发者 2026-11-29 同意先开。

合同：会改 [agent/builtin-profiles.md](../../../../../docs/specs/agent/builtin-profiles.md)（主创与临时帮手的提示词），打开沿用 [agent/conversation.md](../../../../../docs/specs/agent/conversation.md) 输出 58 的改写规则，那份不改。

## 决定

| 日期 | 决定 |
|---|---|
| 2026-11-29 | 开发者：只改提示词，让回复里的文件写成 `[名字](地址)` 链接；消息显示不加“行内代码里的地址也能点”的兜底 |

## 当前状态

2026-11-29 完成，合入 master（`1f3c096c3`），Spec 加 [agent/builtin-profiles.md](../../../../../docs/specs/agent/builtin-profiles.md) 输出 19。

- 主创（版本 7）：资源地址一节加一句，回复里提到文件写成 `[名字](地址)`，地址同工具里用的。
- 临时帮手（版本 3）：写工具结果里的完整地址（`sessions://<会话 id>/home/…`）。它的单数地址只在自己的会话里成立，主创转给作者时若写 `session://`，会打开主创自己会话里的同名文件。
- 改前探针（[原文](evidences/probe-before.txt)）：6 次回复提到文件，全写成行内代码、加粗或裸文件名。改后：主创 8 次里 6 次跑完（[摘录](evidences/probe-after-main.txt)，2 次因提问工具没人答而超时），提到文件的都是链接；派子代理 2 次（[原文](evidences/probe-after-subagent.txt)），主创转述子代理的文件用的是子会话的完整地址。
- 验证：`builtin-profiles.test.ts`（结构测试，不锁措辞）；`test:affected --since master` 里只有 models 的 `ProvidersPage.dom.test.ts` 一条失败，与本改动无关，单独重跑 3/3 通过。
- 没做审查：改动只有两段提示词常量，效果由真实模型探针验证。
- 未验证：别的模型（只测了 deepseek-flash）；靠模型照做，显示上不兜底（开发者的决定），模型写成行内代码时仍点不了。

## 下一步

无。Work 只剩 `bot://`，等 `nbook.bots` 注册 `bots://`。
