---
schema: nbook.task/v2
taskId: t01-design-and-impl
status: active
updated: 2026-12-20
---

# 设计与实现：MCP 服务端、开放编辑工具、外部写入的审批

## 目标与范围

外部 Agent（Codex、Claude Code）经 MCP 连上正在运行的 NeuroBook，用和自己的 Bot 同一套的工具读写作品；写入过同一套权限规则与审批卡。实施计划见 [plan.md](plan.md)。

非目标：NeuroBook 启动外部程序、把它当会话用（只留好凭据与归属的位置）；正文文件的撤销（w00048）；MCP 客户端（w00036）。

合同：新 Spec `docs/specs/agent/mcp-server.md`（planned），与 `agent.external`、`agent.permissions`、`agent.contributions`、`runtime.cli`、`runtime.server-host` 的（planned）条目，都写在 Work 分支上，合入时进 `master`。

## 授权与限制（开发者与总管 2026-12-20）

- 设计过一次独立的 Opus 审查，改完直接开工；只有改变产品结果、权限范围的取舍才停下来问，一次问完。
- 都在分支 `notnotype/w72-mcp-server`（worktree `orca/workspaces/neuro-book/w72-mcp-server`）上做，合入要开发者点头；不推送、不发版。
- 只用样例作品；已登录的 Codex 最多三次短试。

## 当前状态

2026-12-20：设计与 Spec 过了 Opus 审查，[13 条](evidences/design-review-1.txt)全部采纳并改完（[处理](evidences/design-review-1-disposition.txt)），开工 S1。

## 下一步

按计划的切片 S1 到 S6 实施。
