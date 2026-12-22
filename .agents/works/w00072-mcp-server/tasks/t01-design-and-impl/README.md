---
schema: nbook.task/v2
taskId: t01-design-and-impl
status: active
updated: 2026-12-22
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

2026-12-22，S6 的收尾验收跑完，停在提交点。分支末提交 `da092a346`，工作树干净，没有残留进程。还差两件：等开发者定 Codex 配置那一项，再补齐 Spec 晋升前缺的测试并晋升，之后请示合入。

12-22 这一轮：

- 样例作品星瑕上实测（官方 MCP 客户端，浏览器探针点批准）：`canon_write` 建人物 e39（修订 r30）→ `canon_revert` 还原（修订 r31）→ 读 e39 得 `not-found`；两次写入都出卡。停掉开发服务再起来（同一端口）：老客户端没重连就接着读通，新客户端读通，写入重新出卡（本次运行期间的批准已清掉），批准后写入。
- 实测发现并修了一处（`fb4f76b15`）：MCP 丢掉了工具的结构化值，`canon_history`、`canon_query` 这类只在文字里写条数的工具经 MCP 拿不到数据。现在结构化值以 JSON 作第二段文字交出，与命令行的 `details` 同一份；Spec 输出 9 已改，加了测试并做过变异。
- 另见：设定还原的审批卡标题是“调用工具 revert”，设定插件没给 `canon_revert` 登记卡片说法，应用内的 Bot 同样，不在这次范围。
- 整份 `cli.test.ts` 77 条全过。
- `test:affected`：锁文件有改动，它选中了整个仓库 51 项。锁文件只新增了几项（MCP SDK 与 eventsource-parser，自带的 zod 装在嵌套目录），原有包的版本没变，所以只跑了改到代码的包：nb-harness、scripts 通过；nb-agent-ui 1 条失败，是 S5 给 `AgentDock` 加的两个覆盖变量没登记，已补（`28ef63e4c`）；neuro-book 的 vitest 1979 条全过，`test:bun` 7725 条里 14 条失败。这 14 条里 12 条是负载超时（跑的时候另一个会话在跑整仓测试，负载 12 到 29），低负载下逐个文件重跑全过；1 条是遥测使用档的拥有者名单缺 `nbook.mcp-server`，第 2 版还没随任何发行版发出，直接补进第 2 版（`a8cba8c7e`，官方站部署时要带上这版合同）；1 条是 `cli/instance.test.ts` 排除 `nbook.agent` 的场地起不来，因为新插件依赖 agent，与 bots 同理，那里和 4 个 workbench e2e 的排除项都补上了（`da092a346`），`workbench-float.e2e.ts` 17 条复跑通过，其余 3 个 e2e 没跑。
- Spec 逐句核对见 [promotion-check.txt](evidences/promotion-check.txt)：`agent.external`、`contributions` 的（planned）条目基本都有用例；`mcp-server` 有十来句没有直接的测试（缺省客户端名、只调工具才建会话、名字冲突诊断、总开关关着照样列、连接说明的三项、几种失败经 MCP 的样子），`permissions` 输出 31 的“改模式下一次生效”与 `server-host` 停止监听者抛错各缺一条。都还没晋升。

12-21 那一轮：

S5 补完（`0a3520597`）：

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

1. 等开发者定 Codex 配置要不要带 `default_tools_approval_mode = "approve"`，定了改 `client-configs.ts`、测试与 Spec 输出 12。
2. 按 `evidences/promotion-check.txt` 末尾的清单补测试，再把各 Spec 的（planned）改掉、`mcp-server.md` 改 `implemented`，写实现合同与证据。
3. 合入前：变基到最新 master（锁文件或包有变就 `bun install`）、`governance:check`、`docs:check`、受影响测试；剩下 3 个排除 agent 的 workbench e2e 跑一遍；然后请示开发者合入。
