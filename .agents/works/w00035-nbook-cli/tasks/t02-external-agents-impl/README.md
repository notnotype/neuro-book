---
schema: nbook.task/v2
taskId: t02-external-agents-impl
status: done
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
- S2 交回四个提交（到 `41cf6f6ee`）；实现审查（Sonnet，10 条：重要 4、建议 6，[报告](evidences/impl-review-s2.txt)、[处理](evidences/impl-review-s2-disposition.txt)）：第 1 条改 Spec 贴实现（`2d78d6726`，缺 `project` 与内部会话一致得 `invalid-arguments`），其余交 coder 在 S2 分支上修（`6e0cfa6cc`、`ffe6932d2`，三处变异各有用例抓住），合并进 Work 分支（`bbf4b6514`）；合并后大范围测试 agent、canon、plot 与 nb-harness 内核的三条失败都是负载超时（架构测试在 master 上同样超时，`--timeout 60000` 下照过）。
- S6 Skill 安装与 `nbook integrate` 并回（`b71e99989`）。S3 `nbook tool`、`session`、`context`、`path`、`docs` 与重发并回（`3b388848b`）；冷启动一次调用中位 696 毫秒（负载约 20，超计划的 500 毫秒线，收口时低负载复测再议常驻连接）。S4 作品管理工具与 `findProject` 并回（`ac8323417`）；S3、S4 各写了一份外部调用，交 S5 第 0 步并成一份。
- S7 桌面 PATH 交回三个提交；前端、后端两份实现审查（[前端](evidences/impl-review-s7-frontend.txt)、[后端](evidences/impl-review-s7-backend.txt)、[处理](evidences/impl-review-s7-disposition.txt)），Spec 贴实现（`90f76bc4f`，设置项总是列出），修正在做。S5 检查与修复在做。
- S7 修正（[报告](evidences/fix-s7-report.txt)）并回（`f0741b0cd`）；S5 检查与修复并回（`378e6f7f3`、`cd1947a3c`），S3、S4 的两份外部调用并成 `invokeTool`。master 并进 Work 分支（`9a9937a0a`）后整包验证。
- 收口实现审查（命令行一侧 11 条，[报告](evidences/impl-review-closeout.txt)、[处理](evidences/impl-review-closeout-disposition.txt)）修到 `cf1bf5ca6`（[报告](evidences/fix-closeout-report.txt)）：`--parent` 只收目录、`--session` 与对不上的 `--project` 报用法错、`--fix` 后仍有错误以 1 退出、实例不应答时退回离线检查、点开头的未列入项照报但不自动加入。变更记录 `20054e523`。
- 晋升前逐条核对（Opus，[报告](evidences/promotion-check.txt)）：1 条没实现改 Spec、6 类出入同步进 Spec（`136f7d05e`，[对照](evidences/spec-sync-applied.txt)）、测试缺口由 Sonnet 补齐（`5d85d9bc1`、`0977f1171`，每条做过变异），顺带去掉身份检查里不可达的分支（`55aa53624`）。
- 2026-12-15 完成：合入 master（`19becef0a`），Spec 晋升（`bebe5395a`，12 份；`agent/external.md` 整份转 implemented，Windows 真机场景在 Smoke 行注明待跑），[收口验证](evidences/closeout-verify.txt)；低负载下 `nbook tool call` 冷启动中位 336 毫秒（[测量](evidences/latency-low-load.txt)），不做常驻连接。

## 下一步

（已完成）留给后续与开发者：
- Windows 真机：“在终端里使用 nbook”的 13 项手动清单（[fix-s7-report](evidences/fix-s7-report.txt) 末尾）；`nbook service` 在 npm 装的包上；Claude Code、Codex 真实发现并使用随包 Skill。
- 已知限制：外部调用没有审批（Work 决定里记的缺口）；本机任何进程都能连 RPC 调外部工具；`project_fix` 不带 `project` 时按会话所属作品修，绕过按作品的规则；断线时只读命令不自动重发。
- MCP 提供者插件（Work 决定的第二步）与 ADE 方向另开 Work。
