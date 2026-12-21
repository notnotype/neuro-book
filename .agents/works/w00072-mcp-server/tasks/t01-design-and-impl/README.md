---
schema: nbook.task/v2
taskId: t01-design-and-impl
status: active
updated: 2026-12-21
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

2026-12-21，额度重置后接着做，停在提交点（上下文到七成）。S1 到 S5 做完；S6 做了一半。分支已变基到 master（`97c335802`），工作树干净，没有残留进程。分支末提交 `de2354128`。

S5 补完（`a47daf5a8`）：

- 应用包的 vue-tsc（web 与浏览器测试两份）、后端 tsc 都通过；变基后后端 tsc 复查通过。
- 新加 `mcp-server/locales.test.ts`、`web/client-configs.test.ts`（Codex 那段用 `Bun.TOML` 读回）、`McpServerPage.dom.test.ts` 6 条；两个组件的 Lab 场景（`McpServerPage` 7 个、`ExternalApprovals` 4 个），`nbdev shot` 宽窄两档量不出溢出、裁字与过小目标；`e2e/external-approvals.e2e.ts` 2 条（生产构建、真实 Chrome、官方 MCP 客户端：卡底部居中、不抢焦点、拒绝带附言文件不变、批准后改变；设置页现状与“更改”跳到运行可靠性）。
- 复跑 S5 动过的：`session-host.test.ts` 201、`architecture` 64、`convention-keys` 6、`builtin-names` 2、`server.test` 26、Lab 夹具登记 11，都通过。
- 开发服务真实页面（不减弱动效）上走了一遍：进场 140ms 淡入加上移；拒绝、批准、本次运行期间都批准；焦点在卡里答完还给原来的元素。改了三处：设置页根元素多出的 `context` 属性、配置段右缘与设置行控件对齐、页名改成“外部 Agent”（导航里原来被截断，MCP 进搜索关键词）。
- 发现淡出在主线程忙时被 Vue 的兜底计时截掉后半段，只截最后几十毫秒，没改，记进 nb-ui 设计语言“踩过的坑”第 89 条。
- 首次启动的欢迎向导开着时，审批卡在它的遮罩下面、点不到，这是 `.md` 里定的层级：对话框在卡之上，关掉再答。

S6 做了的：

- Codex 短试三次用完（不登录、不换号，只在命令里临时加 MCP 配置）。第 1 次：缺省模型不支持 ChatGPT 账号，没到模型。第 2 次：列出 34 个工具、`read` 成功；`edit` 被 Codex 自己拦下（`codex exec` 的审批是 never，没标只读的 MCP 工具一律不调），请求没到 NeuroBook。第 3 次加 `default_tools_approval_mode = "approve"`：读、改、再读确认都通，NeuroBook 页面出卡、批准后写入（[截图](evidences/s6-codex-card.png)）。
- CHANGELOG 改写（`55644abce`）：去掉“不经审批”，写 MCP 接入、审批、能撤销与不能撤销的、旧 `nbook` 要一起更新。
- 新依赖不用手登记：第三方声明按打包实际用到的模块收；MCP SDK 是 Apache-2.0、`eventsource-parser` 是 MIT，都带许可文件。
- `governance:check` 通过（补登记了文案目录），`docs:check` 通过。

没做没验的：

- 样例作品上还原一次设定写入、重启应用后接着用（`mcp-server.test.ts` 测过重启后接着用，还原没走过）。
- 整份 `cli.test.ts`；变基后受影响测试没整批复跑（只复查了后端 tsc）。
- Spec 逐句核对与晋升（`agent.mcp-server` 与 external、permissions、contributions、cli、server-host 的（planned）条目）。
- Claude Code 只生成配置，没真跑；Windows、macOS 没验。

要开发者定的：

- Codex 的配置要不要带 `default_tools_approval_mode = "approve"`：不带时 `codex exec` 调不了写入工具，交互的 Codex 会先在 Codex 里问一次、再在 NeuroBook 里问一次；带上就只在 NeuroBook 问。设置页现在生成的配置没带。

## 下一步

1. 等开发者定 Codex 配置那一项，定了改 `client-configs.ts` 与它的测试、Spec 输出 12。
2. 样例作品上用官方客户端还原一次设定写入（`canon_revert`），重启开发服务后同一配置接着用。
3. 整份 `cli.test.ts` 与 `bun run test:affected`（套 `timeout`、逐个文件看）；涉及外部写入的测试场地要写 `"nbook.agent/externalApprovalMode": "allow-writes"`，否则会等没人点的卡。
4. Spec 逐句核对晋升，证据写 `evidences/promotion-check.txt`；README 登记行。
