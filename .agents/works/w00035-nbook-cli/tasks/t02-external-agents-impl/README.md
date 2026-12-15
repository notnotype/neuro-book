---
schema: nbook.task/v2
taskId: t02-external-agents-impl
status: active
updated: 2026-12-15
---

# 实施：外部 Agent 经 nbook 命令行与 Skill 操作 NeuroBook

## 目标与范围

按 [t01 的定稿计划](../t01-design/plan.md)（与 [plan/](../t01-design/plan/) 四份）实施 S1–S8；开发者的决定见 [t01 README](../t01-design/README.md)。

合同：planned Spec 按计划的“Spec 与文档改动”写（新 `docs/specs/agent/external.md`，以及 runtime.cli、agent.sessions、agent.contributions、runtime.projects、runtime.desktop-shell 等的 planned 条目）。

## 当前状态

2026-12-15 开工（开发者答“直接开工”）。Work 分支 `w00035-t01/external-agents`（worktree `.worktree/w00035-t01`），各片从它开分支、做完并回。第一批三路并行：planned Spec（Sonnet，在 master 上写）；S1 连接底座与 `status`（Sonnet，`.worktree/w00035-t01-s1`）；S2 外部会话与外部调用（Sonnet，`.worktree/w00035-t01-s2`）。

## 下一步

S1、S2 交回后主会话审 diff、自跑验证、并回 Work 分支，S2 按快速审查；之后 S3（依赖 S1、S2）、S4、S6、S7 可并行，S5 在 S4 之后，S8 随时。
