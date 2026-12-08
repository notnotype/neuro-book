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

2026-12-08 开发者确认计划、要求编排模式实施（主会话派 coder 子代理编码、审 diff、跑验证）。计划经快速审查（Sonnet，14 条，[design-review-r1.txt](evidences/design-review-r1.txt)）后修订：开关改用启动参数、后到的停止取消重启、`nbook start` 父进程经标准输入转发停止、标记一次性且认领后才读、协议版本不升、Spec 清单补全。第 8 条（抢救只覆盖编辑器）记为已知限制，Agent 草稿的抢救提供者留作后续。Spec 已在 master 改好（server-host、plugin-install、cli、desktop-shell、browser-host、stall-watchdog，提交 679e1dc70、ca26ecfa7）。

- S1 服务端：分支提交 e7b8519b4（coder Sonnet 写，主会话审 diff 并自跑 nb-host `start.test.ts` 18 例、应用 `restart`/`restart-marker`/`plugins`/`config`/`browser-bootstrap` 5 个文件 34 例全过）。`test:affected --typecheck` 唯一失败是 `src/server/dev/watch.test.ts`，master 上同样失败（监视列表多了 nb-markdown-core），与本 Task 无关。
- S2 三个宿主：分支提交 f03663961（`nbook start` 父子进程）、d153dbe9f（桌面壳）、472d73f58（开发服务）、9552c42fd（测试注释）。主会话审 diff，自跑 cli、supervise、shell、owned-server、dev supervisor、dev run 6 个文件 89 例全过。coder 做了三处变异检查。没验证：Electrobun 适配层（`desktop/src/bun/index.ts`、`views/shell/index.html` 的“重启没有成功”分支，只过了 tsc）、Windows 上的 `ipc` 与标准输入停止。`window-catalogs.test.ts` 一条在负载 20 时超时，单独重跑通过。
- S3 窗口与插件页：已派 coder，进行中。

## 下一步

开发者确认计划后开 worktree，按 plan.md 的 S1 到 S4 实施。
