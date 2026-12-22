---
schema: nbook.task/v2
taskId: t01-verify-and-implement
status: active
updated: 2026-12-22
---

# 核实正式登录路线并实现 ChatGPT 登录

## 目标与范围

服务商页加“用 ChatGPT 登录”，登录后 Bot、一起开书等经 `nbook.models` 取模型的地方都能用用户的 ChatGPT 订阅额度。先核实 OpenAI 给开源应用的正式登录（[核实结论](verification.md)），能走通就按[计划](plan.md)实现。非目标：OMP 里别家的登录（Claude、Antigravity、Gemini）一律不启用；不改用 Codex 的 client；不重做设置页外观（定稿另有人画）。

合同：`docs/specs/models/service.md`、`docs/specs/models/settings-pages.md`（本 Task 修改）。

## 授权与限制

Orca 协调者 2026-12-22 转达主人 12-20 的要求。代码在分支 `notnotype/w72-chatgpt-oauth`（worktree `orca/workspaces/neuro-book/w72-chatgpt-oauth`），合入要主人点头；不推送；真实登录由主人点同意，Agent 不登；令牌不进日志、诊断与测试材料；实现后派独立审查。

## 当前状态

核实完成：正式路线（动态注册，无需审核与 client secret）今天可用，推荐走它；与 OMP 的 Codex 登录差别见核实页。按计划实施中。

## 下一步

实现、测试、独立审查，写主人照着点的步骤。
