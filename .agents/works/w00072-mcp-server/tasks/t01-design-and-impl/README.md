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

2026-12-20，应总管要求暂停（额度快满）。设计与 Spec 过了 Opus 审查，[13 条](evidences/design-review-1.txt)全部采纳（[处理](evidences/design-review-1-disposition.txt)）。S1 到 S4 做完并提交；S5 代码写完、已提交，界面只验了一部分；S6 没开始。分支工作树干净，没有残留进程。

测过的（逐个文件跑，都通过）：

- S1 到 S4：外部调用、审批与停止，`mcp-server.test.ts`（真实服务端、官方客户端的新旧两代协议），`cli/mcp.test.ts`，`cli/external.test.ts`，`server.test`、`architecture`、`convention-keys`。后三份是 S5 之前跑的。
- S5：后端 tsc；nb-agent-ui 的类型检查、文案与向导 dom 测试；`ExternalApprovals.dom.test.ts` 5 条；`external-approvals.test.ts` 15 条，含窗口数据层对真实服务端的应答、改前改后分段读、写用户规则、别的窗口先答。

没测的：

- 应用包的 vue-tsc：新写的两个 `.vue`（`ExternalApprovals.vue`、`McpServerPage.vue`）没有过类型检查。
- 设置页整页：没有 dom 测试、没有 Lab 场景，`client-configs.ts` 与两份文案也没有测试，没有在真实页面看过。
- 审批卡没有在真实页面看过；没有 e2e、没有截图。
- S5 动过 `session-host.ts`（审批视图换算抽到 `approval-view.ts`）和插件清单（`nbook.mcp-server` 加了浏览器入口），`session-host.test.ts`、`server.test`、`architecture`、`convention-keys`、`builtin-names` 还没复跑。
- 整份 `cli.test.ts`、`governance:check`、`docs:check`、发布包检查、Codex 真跑。

S5 里定的两处，Spec 已改：

- 审批卡放在底部居中，不放右下角：右下角是通知与收起的写作助手，会盖住卡。
- 设置页不能直接改总开关与审批方式：它们由 `nbook.agent` 声明，配置层拒绝别的插件写。页上写出现状，“更改”按钮打开那两项所在的分区。

## 下一步

1. 第一件事：跑应用包的 vue-tsc（`NODE_OPTIONS=--max-old-space-size=6144`），再逐个文件复跑上面列的、S5 动过而没复跑的几份测试，每份外面套 `timeout 300`。
2. 补 S5：`mcp-server/locales.test.ts`、`client-configs` 的测试、`McpServerPage` 的 dom 测试，两个组件的 Lab 场景；`e2e/external-approvals.e2e.ts` 一条；在开发服务上点一遍，亮色截图放进本 Task。
3. S6：样例作品上用官方客户端走通全程，含还原一次设定写入、重启后接着用；Codex 至多三次短试（还没用）；Spec 逐句核对晋升；CHANGELOG（写明旧 `nbook` 要与应用一起更新）；发布包与许可清单是否要登记新依赖；整份 `cli.test.ts`、`governance:check`、`docs:check`；变基到 master 后复查。
