---
schema: nbook.task/v2
taskId: t02-restart-now
status: planned
updated: 2026-12-08
---

# 插件页的立即重启

## 目标与范围

安装、启停、卸载、升级插件后可以在插件页立即重启 NeuroBook：桌面版、nbook start、开发服务各自重新拉起服务端，窗口自动重载；重启前问在跑的工作

合同：改 [`runtime.server-host`](../../../../../docs/specs/runtime/server-host.md)、[`runtime.plugin-install`](../../../../../docs/specs/runtime/plugin-install.md)、[`runtime.browser-host`](../../../../../docs/specs/runtime/browser-host.md)、[`runtime.desktop-shell`](../../../../../docs/specs/runtime/desktop-shell.md)、[`runtime.cli`](../../../../../docs/specs/runtime/cli.md)；依据 [ADR 0068](../../../../../docs/adr/0068-plugin-distribution-sources-and-marketplaces.md) 决策 6。

## 执行位置

`.worktree/w00038-t02-w00038-plugin-distribution`，分支 `feat/w00038-t02-w00038-plugin-distribution`（w00038 的 Work 分支，后续 Task 也在这条分支上做）。

## 当前状态

2026-12-08 开发者确认计划、要求编排模式实施（主会话派 coder 子代理编码、审 diff、跑验证）。计划经快速审查（Sonnet，14 条，[design-review-r1.txt](evidences/design-review-r1.txt)）后修订：开关改用启动参数、后到的停止取消重启、`nbook start` 父进程经标准输入转发停止、标记一次性且认领后才读、协议版本不升、Spec 清单补全。第 8 条（抢救只覆盖编辑器）记为已知限制，Agent 草稿的抢救提供者留作后续。下一步派 coder 做 S1。

## 下一步

开发者确认计划后开 worktree，按 plan.md 的 S1 到 S4 实施。
