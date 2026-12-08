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
- S3 窗口与插件页：分支提交 6a2189ad7、86ab524ea、cdd79fefc，主会话改一条文案 3cc5384af。主会话审 diff、看了 Lab 三张截图，自跑插件页 dom 测试 36 例全过。`server-projects.test.ts` 的 3 条在负载 40 以上超时，低负载（约 9）下整份 9 条全过。
- S4 收口：
  - e2e：`app-package.e2e.ts` 改成在插件页点“立即重启”（a16197d3e、b28a5ce19：重启那几秒旧页面的警告不算，重启前与新页面上要求没有警告）。`plugins`、`browser-host` 两个文件 23 条通过；`app-package` 第一轮 `beforeAll` 卡在 `bun add -g`（直连 npm 被限速，单独计时 300 秒没动），加 `prox` 后通过（[e2e-app-package-r3.txt](evidences/e2e-app-package-r3.txt)）。
  - 实现审查：后端与前端各一个 Sonnet（[impl-review-backend-r1.txt](evidences/impl-review-backend-r1.txt)、[impl-review-frontend-r1.txt](evidences/impl-review-frontend-r1.txt)）。R3（子进程环境用例换掉快照也能过）不改：父进程不加载模型服务的代码已从结构上守住这条；其余（R1 进程启动早期的 Ctrl-C 以 1 结束、R2 手动运行 `--serve-child` 会误开按钮、F1 自动重新加载没有回退、F3 补场景 18 的真实编辑器 e2e 等）已由 coder 修完（9f01cbc30、a684504ef、a9599fba7、aed56985e、317005429；F3 加了场景 18 的 e2e：关自动保存、两个页面、真实编辑器；R1、R2、F1 到 F4 各做了变异检查）。主会话抽查 diff，Spec 按实现对齐（379a3c5f8：插件页文案、5 秒回退）。
  - 最后一轮验证（[final-verification.txt](evidences/final-verification.txt)）：11 个单测文件 162 例、插件页 dom 38 例、`app-package`（经 `prox`）、`plugins`、`browser-host` 三个 e2e 文件 25 例全过；开发服务上手点一遍，4.5 秒自动回到新进程（[dev-after-restart.png](evidences/dev-after-restart.png)）。

## 合入

2026-12-08 合入 master（`33deaa1f0`）。合入前 `git merge-tree` 试算无冲突，master 在分支之后的 30 个提交与分支没有共同改动的文件、没有新 workspace 包，本 Task 的 Spec 只有本 Task 自己的提交。

## 没验证的

- 桌面壳的 Electrobun 适配层（“重启没有成功”的对话框文案，只过了 tsc），要开发者在桌面版上点一次。
- Windows：`nbook start` 父子进程的 IPC、标准输入停止与信号，只做了代码核对。
- 插件页焦点落点只在 dom 测试里验证。

## 下一步

无。t02 完成：2026-12-08 开发者同意合入，合并提交 `33deaa1f0`；之后在 master 上把 server-host 的“重启请求”、cli 输出 14 与场景 10、desktop-shell 输出 36、browser-host 输出 13 与场景 18 晋升为已实现，补了实现合同与证据（逐条对过用例）。desktop-shell 场景 22 标“待桌面版实测”。plugin-install 整份仍是 planned，输出 12 随它晋升。
