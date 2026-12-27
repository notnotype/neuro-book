---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: agent.mcp-server
owners:
  - nbook.mcp-server
---

# 外部 Agent 经 MCP 使用 NeuroBook 的工具

## 目标与非目标

Codex、Claude Code 这类外部 Agent 经 MCP 连上正在运行的 NeuroBook，列出并调用开放的工具，读写作品；本插件同时向浏览器窗口提供本地服务与本机活跃实例的查看、重启与有序停止（输出 12、14）。MCP 部分是 [`agent.external`](external.md) 之上很薄的一层：能调哪些工具、外部会话、审批、并发与写入都归它，这里只定怎么连上、工具与结果在 MCP 里长什么样、网页为什么连不上，以及“外部 Agent”设置页的本地服务总控台与接法。

不承诺：

- 不是 MCP 客户端：NeuroBook 去连别人的 MCP 服务是另一个能力。
- 不提供 MCP 的资源、提示词、采样与补全；只有工具。
- 不做本机认证：本机的任何进程都能连（同 [`runtime.server-host`](../runtime/server-host.md) 的已知限制）。审批拦的是照规矩用工具的 Agent，不防本机的恶意进程：能在本机跑命令的程序本来就能直接改文件。
- 不提供撤销：哪些写入能还原见 [`agent.external`](external.md) 的已知限制。
- 不通知工具清单的变化：插件启停之后，客户端重新列一次才看到。
- 不让用户自己在终端里开的外部 Agent 的对话出现在 NeuroBook 里；由 NeuroBook 启动的见 [`agent.external-sessions`](external-sessions.md)。

## 术语与参与者

- **外部 Agent、外部会话、开放工具、调用号**：见 [`agent.external`](external.md)。
- **入口**：`nbook.mcp-server` 在应用的 HTTP 端口上的一个地址 `/api/nbook.mcp-server/mcp`。
- **转发命令**：`nbook mcp`，把标准输入输出上的 MCP 转给入口，见 [`runtime.cli`](../runtime/cli.md) 输出 27。
- **绑定**：一条连接的工具调用缺省落到哪本作品。

## 输入与前置条件

- 应用在运行，`nbook.agent` 与 `nbook.mcp-server` 都启用。
- 入口收 `POST`，正文是 MCP 的 JSON-RPC；协议版本 2026-07-28 与 2025 的各版都认。`GET`、`DELETE` 得 405。
- 地址参数：`client`（客户端名，1 到 64 个字符、不含控制字符，可省）、`project`（作品的 id、短名或目录的绝对路径，可省）、`discovered`（转发命令用：作品是从工作目录认出来的，没登记时按没绑处理）。
- 设置：`nbook.agent/externalCalls`（总开关）、`nbook.agent/externalApprovalMode`（[`agent.permissions`](permissions.md) 输出 31）。

## 输出与可观察行为

1. **每个请求自带身份。** 服务端不保存连接：客户端名与绑定从每个请求的地址读，应用重启之后客户端接着发请求就能用，不必重新连接。客户端名取地址的 `client`，没写就是 `mcp`；不看协议里自报的名字（旧协议的后续请求不带它，换协议版本就会换成另一个外部会话）。只有调用工具才建立外部会话，连接、列清单与 `guide` 不建。
2. **绑定。** 地址给了 `project` 就绑那一本，与同名客户端经命令行绑同一本书时是同一个外部会话。没给时不绑：带书的工具要写 `project` 参数，文件工具要写 `projects://<短名>/…`，`project://` 得 `no-project`。给了却找不到这本书时，工具清单照常给出，每次调用得失败 `project-not-found`。
3. **网页连不上。** 请求带 `Origin` 头一律得 403，不论来源是不是应用自己的页面；`Host` 的核对同 [`runtime.server-host`](../runtime/server-host.md)。
4. **对话凭据。** `Authorization: Bearer <凭据>` 是 NeuroBook 发给一场外部对话的（[`agent.external-sessions`](external-sessions.md)）：客户端名（按那场对话的引擎写 `Codex` 或 `Antigravity`）、作品与外部会话只按凭据定，不看地址参数；请求 `_meta` 里的 `callId`（或引擎侧同轮唯一下发的在途工具条目号）用来对上那场对话里的工具卡。认不出或已作废的凭据、别的写法一律得 401，不按普通连接处理。
5. **工具清单。** 列出全部开放工具与一个 `guide`。名字用工具的对外名，`.` 换成 `_`（`canon.edit` 列成 `canon_edit`）；换完同名的几个都不列，写诊断 `mcp-tool-name-conflict`。说明原样；参数 schema 是这条连接实际校验用的那一份：没绑书时，带书的工具的 `project` 列为必填。效果固定为读的标只读。总开关关着时照样列出。
6. **`guide`。** 没有参数，交回绑定的作品、作品的规则文件正文与作品、写作两份指引（[`agent.external`](external.md) 输出 14）。不写任何东西，不受总开关影响。
7. **连接时的说明。** 服务端的说明文字写绑了哪本书（或没绑）、地址写法、审批设成先问时写入会等用户批准、先调 `guide`；写代码、运行命令、读写文件用客户端自己的工具，世界设定与剧情账优先用这里的，不要直接修改作品的 `.nbook/` 目录。
8. **调用。** 每次调用由服务端生成新的调用号，客户端重复发同样的调用就是两次调用。校验、审批、并发、执行与诊断按 [`agent.external`](external.md)。
9. **结果。** 成功交文字；图片另交图片内容。失败交 `isError`，文字第一行是失败码。超限的结果文字截短，末尾写产物的地址，可以用 `read` 读到全文。工具有结构化值时（与命令行结果里的 `details` 是同一份），以 JSON 作第二段文字交出，成功与失败都一样；有的工具文字只写摘要，数据都在这里（`canon_history` 的文字只有条数）。
10. **等待批准。** 工具调用的应答一律是事件流，没有结果时每 15 秒发一次保活（响应头随第一次发出），客户端不会因为长时间收不到字节而断开。请求带了进度标识时另外每 10 秒发一条进度，文字写在等用户在 NeuroBook 里批准。
11. **取消。** 连接断开、新协议关流、旧协议的 `notifications/cancelled` 都取消那次调用：在等批准的撤下审批卡、不执行，在排队的离队，已在执行的不打断。旧协议的取消是另一个请求，按 `initialize` 应答里给的 `Mcp-Session-Id` 与请求号找到原来的调用；取消请求没带这个头时不取消任何调用。这个头只用来配对取消，服务端不验证它，应用重启后照样能用。
12. **设置页。** 设置左栏“外部 Agent”页（`place: "external"`）自上而下叠放五个分区：
    - **本地服务**（page 分区 `nbook.mcp-server.local-service`，`order: 0`）：首屏标题右侧常驻“刷新”按钮（单实例态同样可主动刷新），卡片展示当前窗口所连本地服务的来源（桌面版托管服务、命令行启动服务、系统后台服务或开发服务）、实际监听地址与端口（默认端口组 4217/4218 因占用顺延时标明）、进程号、运行时长与状态根摘要（后续刷新失败时保留上次状态并紧接显示失败提示与“重试”入口）；桌面窗口附着外部实例（`mode: "external"`，排除崩溃后选“稍后”的 `abandoned` 态）时提供绑定当前 `runId` 的一键“切换为桌面托管”（[`runtime.desktop-shell`](../runtime/desktop-shell.md) 输出 42，有在跑的工作时列出并二次确认），所有形态均提供“重启服务”（无托管者或安全模式时停用并写明原因），普通浏览器或桌面附着外部实例时另给带确认的“停止服务”（按 `runForm` 区分命令行服务与系统后台服务确认文案）；任一操作在途或确认框打开时其它动作按钮进入互斥禁用。当同用户发现目录里经 `hello` 实时验活存在其它状态根上的运行中实例时，展开“本机其它运行中的实例”卡片（单实例正常运行时整张卡片隐藏），列出各实例的来源、实际地址、进程号、运行时长（或“正在停止”）与状态根摘要，支持打开其页面或按 `runId` 温和停止（带在跑的工作确认门禁）。
    - **后台运行与外部接入**（page 分区 `nbook.agent.external`，`order: 2`）：`nbook.agent` 的外部调用总开关（`externalCalls`）与“它们要写入时”（`externalApprovalMode`，写“都放手”（缺省）、“执行前先问”），总开关关着时后一项停用、写明原因，选的值留着、再开时照旧；桌面壳窗口内同卡整合“关闭最后一个窗口后留在系统托盘”（`nbook.desktop/closeLastWindow`），并在壳安装事实报告 `terminalCommand: true`（Windows 正式安装版且使用缺省状态根，区别于“高级 → 桌面版”分区里始终列出的原始配置项）时同卡展示“在终端里使用 nbook”（`nbook.desktop/terminalCommand`）开关。
    - **外部对话（Codex 与 Antigravity）**（`order: 5`、`order: 6`，[`agent.external-sessions`](external-sessions.md) 输出 22）。
    - **外部 Agent 接法**（page 分区 `nbook.mcp-server`，`order: 20`）：总开关关着时收起；显示当前所连本地服务摘要，选作品（缺省当前打开的，可以不绑）；Codex、Antigravity CLI 与 Claude Code 各一段配置，按所选作品与连接方式（地址或 `nbook` 命令）写好，能复制。仅当窗口在桌面壳内、当前服务端运行在平台缺省状态根（`defaultStateRoot: true`），且满足安装事实支持并已开启“在终端里使用 nbook”或正附着外部同版本实例（`mode: "external"`）时，连接方式缺省选中自动跟随端口的 `nbook` 命令（`nbook mcp`）；普通浏览器与非缺省状态根上的实例一律缺省选中“地址”。在非缺省状态根实例上用户切换到 `nbook` 命令时，按需调用 `commandTarget` 取得当前状态根路径并在三段命令中显式前置 `--state-root <目录>`（取不到路径时保留在“地址”档并给出错误提示，绝不生成指向缺省状态根的裸命令）。当前服务发生了默认端口组顺延且用户选在“地址”档时给出提醒。地址里的主机与端口取窗口此刻的来源。Codex 的配置带 `tool_timeout_sec = 360` 与 `default_tools_approval_mode = "approve"`：写入只在 NeuroBook 的审批卡上问一次，Codex 自己不再问；不带这项时 `codex exec` 一律不调没标只读的工具。Antigravity CLI 的配置生成 `agy mcp add` 命令。
13. **本地服务远程合同与窗口状态源。** 远程合同 `nbook.mcp-server/local-service`（版本 1，提供方：服务端；只允许 `browser` 调用方，经内核 RPC WebSocket 的同源回环 `Origin` 校验保护，不暴露免 `Origin` 核对的 HTTP 停服路由），浏览器端由 `nbook.mcp-server` 入口提供窗口级单一状态源 `localServiceStateKey` 供设置页与工作台状态栏共用（进入分区、窗口重获焦点、连接恢复及停服或接管完成时统一刷新，在途刷新期间收到失效请求自动补拉）：
    - `overview({})`：交回当前服务端（`current`：`runId`、`pid`、`supervisorPid`、`version`、`kind`、`runForm`、`startedAt`、`url`、`httpPort`、`rpcPort`、`portShifted`、`defaultStateRoot`、缩写后的 `stateRootLabel`、`restartAvailable`、`restartUnavailableReason`，其中 `restartAvailable` 为真时 `restartUnavailableReason` 为 `null`）与经 `hello` 验活且清理了崩溃残留后的本机其它状态根活跃实例列表 `others`；不向通用总览暴露未经用户选择的完整文件系统路径；
    - `commandTarget({})`：交回 `{defaultStateRoot, stateRoot}`，仅当 `defaultStateRoot` 为假时返回当前实例的状态根绝对路径供 `nbook` 命令显式附带 `--state-root`；
    - `restartCurrent({force})`：转调 `serverRestartKey`，在跑的工作挡住时交回 `{ok: false, code: "work-running", work}`；
    - `stopCurrent({force})`：转调 `serverInstanceKey.requestStop({force})`，同样带在跑的工作门禁，通过后服务端先交回 `{ok: true}` 再进入有序停止序列；
    - `stopInstance({runId, force})`：只在服务端重新验活的 `others` 里按 `runId` 定位目标状态根（拒绝停止自身 `cannot-stop-self`，不存在为 `not-found`），经本用户 `0o600` 的认领套接字发送 `{"type":"stop","runId","force"}`，在跑的工作挡住时交回 `work-running`，旧版实例不支持时交回 `stop-unsupported`；请求受理后按目标 `runId` 等待至多 10 秒确认其放下认领（已换代时不追停继任者），超过 10 秒仍在排空时交回 `stop-timeout`（发现表中该实例仍显示为 `stopping`）；从不接收浏览器传入的任意路径或数字进程号直接发信号。

## 状态与转换

无持久状态。时序与寿命：

- 同一客户端名、同一作品的所有连接是同一个外部会话，写入调用互相排队。
- 审批卡的寿命不长于发起它的那个请求。
- 应用停止时，在等批准的调用立即以 `agent-stopping` 结束；在执行的按 HTTP 的排空规则等。

## 副作用与数据

外部会话与产物按 [`agent.external`](external.md) 落盘。本插件自己不写任何数据。

## 失败与恢复

| # | 情形 | 表现 |
|---|---|---|
| 1 | 带 `Origin` | HTTP 403，`origin-not-allowed` |
| 2 | 带认不出或已作废的 `Authorization` | HTTP 401，`credential-invalid` |
| 3 | 正文不是 JSON、过大 | HTTP 415 或 JSON-RPC 错误、413 |
| 4 | 没有这个工具 | `isError`，`not-external-tool` |
| 5 | 总开关关着 | `isError`，`external-disabled`，文字请用户在设置里打开 |
| 6 | `nbook.agent` 或 `nbook.mcp-server` 停用 | 入口不在，HTTP 404 或 503；经转发命令时按“没有在运行或不可用”报 |
| 7 | `nbook.agent` 正在停止 | `isError`，`agent-stopping` |
| 8 | 拒绝、到期等审批的结局 | `isError`，码见 [`agent.external`](external.md) 输出 18 |
| 9 | 应用没开 | 直连地址时客户端报连接失败；经转发命令时见 [`runtime.cli`](../runtime/cli.md) 输出 27 |

## 边界与兼容

- **owner**：`nbook.mcp-server` 只做 MCP 与 `nbook.agent` 的外部调用服务之间的翻译，不判规则、不读写作品。`nbook.mcp` 这个 id 留给 MCP 客户端插件。
- 工具的对外名是公开接口：改名会让用户写过的放行配置失效。
- 信任边界：请求来自本机任意进程，地址参数与工具参数都不可信，只经外部调用的校验进入系统。

## 验收与 Smoke

1. 官方 MCP 客户端连入口，列出的工具含 `read`、`grep`、`glob`、`write`、`edit`、`canon_read`、`guide`，不含 `shell`。
2. 绑了书：`read project://…` 交回正文；`edit` 改一处、批准后文件改变，来源是外部会话。
3. 没绑书：清单里 `canon_read` 的 `project` 是必填，不写得 `invalid-arguments`；`read projects://<短名>/…` 成功。
4. 新旧两代协议各走一遍验收 1、2。
5. 带 `Origin`（含应用自己的页面来源）得 403，工具没有执行；没有 `Origin` 的照常。
6. 带认不出的 `Authorization` 得 401；带对话凭据时，地址里写别的客户端名与作品也不起作用。
7. 写入弹审批卡；拒绝并写附言，客户端得 `user-denied` 与附言，文件没变。
8. 等批准时客户端取消或断开，卡片消失；之后再点批准不会执行。两个旧协议客户端用同一个请求号各有一次在途调用，一个取消不影响另一个。
9. 等批准时带进度标识的客户端收到进度；不带进度标识的请求也先收到响应头与保活。
10. 应用重启之后，同一个客户端实例接着调用成功，外部会话 id 不变。
11. `read` 一张图片，客户端收到图片内容。
12. 地址给了不存在的作品：能列工具，调用得 `project-not-found`。
13. 设置页：换作品、换连接方式，三段配置跟着变；复制出来的与显示的相同。缺省外部写入不出卡，改成“执行前先问”后出卡；关掉总开关，接法收起、“它们要写入时”停用，调用得 `external-disabled`；再打开，总开关不标“改过”，“它们要写入时”还是原来选的。
14. 本地服务总控台与多实例管理：单实例桌面托管下首屏显示当前服务信息、“本机其它运行中的实例”隐藏；另起一个其它状态根的 CLI 实例后，`overview` 列出它，设置页展开“本机其它运行中的实例”并可按 `runId` 温和停止（有在跑的工作时先拦截确认、确认后停止，停止后列表收起）。

Smoke：真实应用加样例作品，用官方客户端列工具、读正文、改正文。

## 实现合同

- **公开入口**：HTTP 路由 `/api/nbook.mcp-server/mcp`；`nbook/plugins/mcp-server/shared/contracts`（入口路径 `MCP_ENDPOINT_PATH`、地址 `mcpUrl`、缺省客户端名、工具超时，以及本地服务分区 id `LOCAL_SERVICE_SECTION` 与远程合同 `localServiceContract`），转发命令、设置页与工作台状态栏都用这一份。
- **owner 与依赖方向**：`nbook.mcp-server` 依赖 `nbook.agent` 的服务 `externalAgentKey`（工具、`guide`、调用）与宿主的 HTTP 路由点、诊断、时钟，另可选依赖 `serverInstanceKey`、`serverRestartKey` 与 `userDirectoriesKey` 提供 `localServiceContract`；协议、版本协商与流式应答归官方 SDK `@modelcontextprotocol/server`，每个请求一个无状态的服务端实例。设置页的接法只读 `nbook.agent` 的总开关；外部调用与桌面后台开关由 `nbook.agent` 的 `ExternalAccessPage.vue` 画。命令行 `src/cli/mcp.ts` 只依赖入口地址，不依赖插件内部。
- **关键不变量**：
  - 服务端不存连接：身份与绑定每个请求从地址读；旧协议的会话头只用来配对取消，服务端不记、不验证（输出 1、11，`mcp-server.test.ts`“应用重启”“旧协议的取消没带 Mcp-Session-Id”）。
  - `Origin` 与 `Authorization` 在进 SDK 之前就拒绝（输出 3、4，`mcp-server.test.ts`“入口的核对”）。
  - 工具调用的应答一律是事件流，等批准时随第一次保活发出响应头（输出 10，“等批准时响应头与保活照发”）。
  - 换名后撞名的工具都不列，诊断每个工具只写一次（输出 5，`backend/handler.test.ts`）。

## 证据

- 批准依据：开发者 2026-12-20 的答复，见 [w00072 t01 计划](../../../.agents/works/w00072-mcp-server/tasks/t01-design-and-impl/plan.md)；Codex 配置带 `default_tools_approval_mode`（输出 12）依据开发者 2026-12-22 在事项 68 的决定。
- 批准依据：输出 7、12 的说明与两档依据开发者 2026-12-25 的决定（解除 Agent 与 Bot 的多余限制，“全套放开”），经 Orca 协调者转达。
- 实现入口：[`handler.ts`](../../../packages/neuro-book/src/plugins/mcp-server/backend/handler.ts)、[`local-service.ts`](../../../packages/neuro-book/src/plugins/mcp-server/backend/local-service.ts)、[`tools.ts`](../../../packages/neuro-book/src/plugins/mcp-server/backend/tools.ts)、[`cancels.ts`](../../../packages/neuro-book/src/plugins/mcp-server/backend/cancels.ts)、[`plugin.ts`](../../../packages/neuro-book/src/plugins/mcp-server/backend/plugin.ts)、[`contracts.ts`](../../../packages/neuro-book/src/plugins/mcp-server/shared/contracts.ts)、[`client-configs.ts`](../../../packages/neuro-book/src/plugins/mcp-server/web/client-configs.ts)、[`LocalServicePage.vue`](../../../packages/neuro-book/src/plugins/mcp-server/web/components/LocalServicePage.vue)、[`McpServerPage.vue`](../../../packages/neuro-book/src/plugins/mcp-server/web/components/McpServerPage.vue)、[`mcp.ts`](../../../packages/neuro-book/src/cli/mcp.ts)
- 合同测试：[`mcp-server.test.ts`](../../../packages/neuro-book/src/plugins/mcp-server/mcp-server.test.ts)（真实服务端、官方 MCP 客户端，新旧两代协议）、[`local-service.test.ts`](../../../packages/neuro-book/src/plugins/mcp-server/local-service.test.ts)（真实多实例发现、在途工作门禁与按 `runId` 停止）、[`handler.test.ts`](../../../packages/neuro-book/src/plugins/mcp-server/backend/handler.test.ts)、[`client-configs.test.ts`](../../../packages/neuro-book/src/plugins/mcp-server/web/client-configs.test.ts)、[`LocalServicePage.dom.test.ts`](../../../packages/neuro-book/src/plugins/mcp-server/web/components/LocalServicePage.dom.test.ts)、[`McpServerPage.dom.test.ts`](../../../packages/neuro-book/src/plugins/mcp-server/web/components/McpServerPage.dom.test.ts)、[`locales.test.ts`](../../../packages/neuro-book/src/plugins/mcp-server/locales.test.ts)、[`mcp.test.ts`](../../../packages/neuro-book/src/cli/mcp.test.ts)
- Smoke：[`external-approvals.e2e.ts`](../../../packages/neuro-book/e2e/external-approvals.e2e.ts)（`bun run test:e2e`，生产构建、真实 Chrome，官方 MCP 客户端写入、页面出卡与设置页）、[`local-service.e2e.ts`](../../../packages/neuro-book/e2e/local-service.e2e.ts)（本地服务总控台、多实例有序停止、状态栏按需胶囊与接管）
