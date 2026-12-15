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

- planned Spec 已提交（`c2f76cc93`，计划小节到条目编号见 [evidences/spec-map.txt](evidences/spec-map.txt)）；实现中与 Spec 的出入攒在 [evidences/spec-sync.txt](evidences/spec-sync.txt)，晋升时同步。
- S1 连接底座与 `status` 并回 Work 分支（`45fefacf9`）；S8 `nbook service`（Linux）并回（`05a112191`，真实 `systemctl --user` 装、查、卸走过一遍）。
- S2 交回四个提交（到 `41cf6f6ee`）；实现审查（Sonnet，10 条：重要 4、建议 6，[报告](evidences/impl-review-s2.txt)、[处理](evidences/impl-review-s2-disposition.txt)）：第 1 条改 Spec 贴实现（`2d78d6726`，缺 `project` 与内部会话一致得 `invalid-arguments`），其余交 coder 在 S2 分支上修。S6 Skill 安装在做。

## 下一步

S1、S2 交回后主会话审 diff、自跑验证、并回 Work 分支，S2 按快速审查；之后 S3（依赖 S1、S2）、S4、S6、S7 可并行，S5 在 S4 之后，S8 随时。
