---
schema: nbook.task/v2
taskId: t01-archived-child-sessions
status: active
updated: 2026-12-07
---

# 归档主对话后子会话不进顶层（#273，PR 274）

## 目标与范围

父会话被归档或不在当前范围时，它的子会话不在顶层列出（会话面板、右轨、第一屏的最近对话）。审过后合入 PR 274，保留原提交。

合同：`docs/specs/agent/conversation.md` 输出 38、41 已写明，行为合同不改。

## 当前状态

- 2026-12-07 开工。PR 274 的改法是：父会话不在服务端返回的列表里时，子会话连同后代都不列出。父会话缺席的原因查过：被归档、是后台会话（子会话不继承 `background`）、有归属（整棵树已在服务端滤掉）、索引读不出。子会话沿用父会话的作品，不会只有父会话在别的作品。前两种按 Spec 本就不该在顶层列出。

- 完成：master 合并提交 f049c21f6，PR 274 的原提交 40c4c7755 保留在内（推送 master 后 GitHub 会把 PR 标为已合并）。冲突只在 CHANGELOG；另加一个提交补 issue 与贡献者链接。
- 验证（Work 分支）：`tsc`、`vue-tsc`（web、browser-test）通过；`test:bun --changed=master` 402 过、`test:vitest --changed=master` 7 过；去掉修法时新增断言失败。e2e `agent-messages-rail`、`agent-subagents`、`agent-conversation` 65 条过 63 条；`agent-messages-rail:724`、`:784` 失败，把 `session-list.ts` 换回改动前重新构建后同样失败，是 master 原有的。
- 合同不变（conversation.md 输出 38、41 原本就这么写）。
- 已知限制：单独归档过的子会话（只可能来自修复前的数据，或模式装不上时程序自动归档的）在父会话没归档时，会话面板的“显示已归档”里不再列出；从父会话进子会话仍能恢复。父会话的索引读不出时，它的子会话不列出。

## 下一步

无。
