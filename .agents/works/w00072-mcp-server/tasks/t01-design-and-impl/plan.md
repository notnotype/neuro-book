# 计划：MCP 服务端、开放编辑工具、外部写入的审批

## 1. Context

开发者 2026-12-20：“我们的 MCP 好像还没有做，那就先做 MCP。这是请外部 Agent 进来当 BOT（不仅仅是 BOT，而是当 session 用）的前提条件。”问外部 Agent 改稿子是不是只走 NeuroBook 的工具、能审批、能撤销，答：“就是我们 Neuro book 内部的编辑工具啥的，也给这个外部 Agent 提供一份就行了。”

要得到的结果：Codex、Claude Code 连上正在运行的 NeuroBook，列出并调用读、找、写、改正文的工具与已开放的设定、剧情、作品工具；写入按用户的权限规则判，要问的在 NeuroBook 里出审批卡。

合同：新 Spec [`agent/mcp-server.md`](../../../../../docs/specs/agent/mcp-server.md)（planned，写在 Work 分支上，合入时进 `master`）与 [`agent.external`](../../../../../docs/specs/agent/external.md)、[`agent.permissions`](../../../../../docs/specs/agent/permissions.md)、[`runtime.cli`](../../../../../docs/specs/runtime/cli.md) 的（planned）条目。w00035 决定 8（另做插件、另建 Work）照做；决定 9（外部写入不过审批）由开发者 12-20 的答复取代。

约束：代码与 Spec 都在分支 `notnotype/w72-mcp-server` 上，合入要开发者点头；不推送、不发版；重任务用 `scripts/cli/heavy.ts --slots 1` 一次一个。

### 核对过的事实

| 事实 | 出处 |
|---|---|
| 内核的审批只在一次模型运行里发生，事项写进会话日志；外部调用没有运行、不写日志，没有现成的等用户通道 | `nb-harness/src/kernel/run/interaction.ts`、`external/call.ts` |
| 审批的判定是一个独立的函数（`ApproveHook`），只要调用、等级、模式与会话上下文，不依赖运行；只有 `auto` 会调模型 | `nb-harness/src/kit/approval/hook.ts` |
| `write` 整份覆盖、不核对基线；`edit` 的替换在 `new_string` 含 `old_string` 时再跑一次会再改一次；文件写入接口没有请求 id | `kit/tools/write.ts`、`edit.ts`、`files/shared/contracts.ts` |
| `nbook tool call` 在链路中断时自动用同一个调用号重发一次 | `src/cli/tool.ts` |
| HTTP 端口已拒绝非回环 `Host` 与不认识的 `Origin` 的写请求，`idleTimeout` 为 0；端口被占时成对加 100 顺延 | `nb-host/src/http/dispatch.ts`、`runtime.server-host` |
| 排空在途的 HTTP 与 RPC 请求上限 20 秒，超时算停止失败；宿主有 `stopping` 钩子，与封闭接纳同一个同步段 | `src/server/start.ts` |
| 工作台有页面浮层贡献点（`workbench.overlays`），首页与工作台页都挂；对话里停靠审批的组件是 `AgentDock` | `workbench/shared/overlays.ts`、`nb-agent-ui` |
| 正文文件的改动在应用里没有撤销（nb-history 未接入，w00048 未开工），自己的 Bot 也一样；设定与剧情能按修订还原 | `packages/neuro-book/src` 里没有 nb-history 的使用方 |

## 2. 技术选型

- **MCP 服务端**：官方 SDK v2 `@modelcontextprotocol/server`（Apache-2.0，稳定线）的 `createMcpHandler`：每个 HTTP 请求一个无状态的实例，同一个入口同时服务 2026-07-28 与 2025 的协议，正好不需要服务端会话，应用重启后客户端接着发请求就行。用低层 `Server` 与 `setRequestHandler`，工具的参数是现成的 JSON Schema，不写 Zod（SDK 自己带 zod，是它的依赖）。否决 v1 `@modelcontextprotocol/sdk`：带 express 等一串依赖，且不支持新协议；否决手写：两代协议的协商与流式应答不该自己维护。
- **stdio**：自己写一个转发（`nbook mcp`），不另起一套服务端：一行一条 JSON-RPC，逐条 POST 给 HTTP 入口，把 JSON 或 SSE 应答写回标准输出。SSE 解析用 `eventsource-parser`（SDK 的依赖，直接列出）。
- **测试客户端**：官方 `@modelcontextprotocol/client`（devDependency）。

## 3. 关键设计

### 3.1 开放编辑工具：`plugins/agent/shared/points.ts`、`backend/builtin/index.ts`

声明字段 `external` 从 `true` 扩成 `true | "once"`：

- `true`：原来的承诺，同一调用标识再执行不重复写入（读工具天然满足）；
- `"once"`：能外部调用，但不承诺重发安全：标明是重发的调用不执行。

| 工具 | 结论 | 理由 |
|---|---|---|
| `read`、`grep`、`glob` | `true` | 只读 |
| `write`、`edit-replace` | `"once"` | 重发会盖掉期间别人的修改，或再插入一次 |
| `edit`（hashline） | 不开 | 要服务商的语法约束；两条 `edit` 给外面的名字相同 |
| `shell` | 不开 | 外部 Agent 自己有 shell；经 NeuroBook 等于把任意命令交给本机任何进程，重发也不安全 |
| `ask`、`switch_mode` | 不开 | 外部会话没有对话与模式，外部 Agent 有自己的提问 |
| `eval`、子代理、任务、表情、网页、页面引导 | 不开 | 依赖运行、窗口或嵌套调用；外部 Agent 自己有 |

`call` 的输入加可选 `resend: true`：工具是 `"once"` 且带它时不执行，交回 `{status: "error", code: "resend-refused"}`，文字写“先读回，确实没写进去再去掉 --call-id 重新调用”。命令行自动重发与用户给 `--call-id` 时都带 `resend`；不加服务端的调用记录（w00035 设计审查两轮都在那套机制上出问题）。MCP 入口的调用号由服务端每次新生成，不存在重发。

重发且等级不是 `read` 时，没有得到批准的结局一律换成 `unknown-outcome`：这一次没执行，上一次可能写了。

远程合同 `nbook.agent/external` 升到版本 2：旧 `nbook` 配新应用时不带 `resend`，会把 `write`、`edit` 执行两遍。代价是两边要一起更新，写进 CHANGELOG。

### 3.2 外部写入的审批：`backend/external/approvals.ts`、`call.ts`

**判定**用与内核同一个 `ApproveHook`（`createAgentRuntime` 把它一并交出），不另写规则。传入：外部会话的上下文、这次的等级、审批模式、这个会话记住的放行。`read` 恒为 undefined，所以没有 Agent 模式的闸门；`model` 给一个调用即失败的实现，外部会话的审批模式只有两档，走不到审批模型。钩子抛错按拒绝算（`intercept-failed`），与内核一致。

**审批模式**取新设置 `nbook.agent/externalApprovalMode`：`ask`（缺省，每次询问）或 `allow-writes`（放行写入）。不给 `auto`：审批模型判的依据是用户亲手打的字，外部会话里没有；不给 `yolo`：它连写用户设置都不问。

**等用户**：`ExternalApprovals` 在内存里记待批准的事项（会话、客户端、作品、工具、参数、来源、`remember`、提出时刻）。应答是批准、本会话都批准、拒绝（可带附言）。“本会话都批准”记在内存里，按外部会话、应用重启即清：外部会话的 id 永久不变，写进盘里等于永久放行。“以后都允许”走现有的用户规则。

- 记住的内容按内核的形状存：有 `remember` 对象时存对象本身（进 `rememberedRules`），没有时存工具 id（进 `remembered`）；`info.tool` 用 nb-harness 导出的 `toolInfo`。
- 应答“本会话都批准”在服务端顺带批准同一会话、同一工具、同一条记住内容的其余事项；`remember: false` 的事项拒绝这种应答。
- 客户端名写进外部会话的会话头（id 是哈希，查不回名字），审批卡与以后的历史用它显示。

**先后**（`ExternalCalls.#run`）：

1. 到达即排队取会话锁（顺序不变）。锁内：激活、校验参数、求等级、判定。
2. 放行的直接执行；拒绝的交回 `rule-denied` 等码。
3. 要问的：**放掉锁**再等用户，免得一张没人理的卡挡住这个会话后面的读。批准后重新排到队尾取锁，再核对一次总开关与工具还在，然后执行。等待期间持有会话（包装与会话头不释放）。
4. 等待在以下任一情形结束，都不执行：用户拒绝（`user-denied`，附言交给外部 Agent）；满 5 分钟没人应答（`approval-expired`）；调用方取消或断开（`call-cancelled`，卡片撤下）；总开关被关（`external-disabled`）；应用正在停止（`agent-stopping`）。

“没人在界面前”就是上面的 5 分钟到期：不自动放行、不留着以后执行；文字请外部 Agent 告诉用户打开 NeuroBook 再试。窗口在等待期间打开，也能看到并应答。

**停止**：宿主加能力 `serverStoppingKey`（`onStopping(listener)`），在 `src/server/start.ts` 的 `stopping` 钩子里与封闭接纳同一同步段触发；`nbook.agent` 据此置停止标志并立即结束全部等待，之后的询问也立即以 `agent-stopping` 结束（停止时还在排队的写入会走到这里），不让一张卡拖满 20 秒排空。`nbook.agent` 自己的 `stop()` 置同一个标志。

**适用范围**：`nbook tool call` 与 MCP 走同一个 `call`，都过审批；只给 MCP 加的话，外部 Agent 换成命令行就绕过去了。`nbook project create/add/check --fix` 同样要批准。命令行等待时在标准错误写一句“等你在 NeuroBook 里批准”：合同加事件不值得，命令行发出写入类调用 2 秒没有结果就写这句。

### 3.3 审批卡：`plugins/agent/web/`、`nb-agent-ui`

- 新远程合同 `nbook.agent/external-approvals`（提供方 `server`，调用方 `browser`）：`list`、`preview`、`resolve`，事件 `changed`。参数里超过 4 KiB 的文字截短并注明字数，改前改后看预览；预览过大复用 `PreviewTokens` 与 `previewChunk`。
- 浮层 `nbook.agent.external-approvals`：两个内置页面右下角、状态栏上方，有事项时出现，宽至多 480px，内容是现成的 `AgentDock`（审批向导、改前改后、三个放行选项、附言、翻页、收成一条）。不抢焦点，有读屏播报。
- 来源写“「Codex」在《星瑕》：……”：`PendingInputView.source` 加可选 `kind: "external"`，标题换一句文案，不给“打开子会话”。
- 事项换成视图的代码从 `session-host.ts` 的 `pendingView` 抽出审批那一支共用，“为什么问”、卡片标题与记住按钮的规则因此与对话里一致。
- 不新画界面，不另开评审板；截图放进 Task 交付，开发者看了要改再改。

### 3.4 给 MCP 插件的本地服务：`plugins/agent/shared/contracts.ts`

`externalAgentKey`（服务端位置）：`open`、`tools`、`call(input, {signal, onWaiting})`、`context`，与远程合同同一份实现。多出的两样是远程合同给不了的：图片（`images`，不受单条消息上限限制）与等待审批的回告。远程合同遇到图片时只交文字，说明用 `nbook path` 取本机路径。

### 3.5 插件 `nbook.mcp-server`：`plugins/mcp-server/`

`nbook.mcp` 留给 w00036 的客户端。服务端入口只做翻译，不判规则、不碰文件。

**地址**：`POST http://127.0.0.1:<端口>/api/nbook.mcp-server/mcp?client=codex&project=xingxia`。

**请求进来先核对**（在 SDK 之前）：

1. 带 `Origin` 的一律 403：MCP 客户端不是网页。宿主那层放行本应用页面的来源，这里更严，应用里显示的第三方网页内容也发不了。
2. 带 `Authorization` 的一律 401：留给 3.6 的会话凭据。现在就拒绝，以后启用时不会有“带着凭据却被当成普通连接”的旧行为。
3. `Content-Type` 与正文上限由 SDK 管（415、413）。

**连接是谁、绑哪本书**：每个请求自带，服务端不存连接。

- 客户端名取地址里的 `client`，没有就是 `mcp`。长度与控制字符在 `ExternalSessions.open` 里查。只有 `tools/call` 才 `open`；列清单与 `guide` 按作品算，不建会话。
- `project` 是作品的 id、短名或目录。绑了书：与命令行同一个外部会话（键是客户端名与作品 id）。没绑：会话键用新的一类 `unbound`（`open` 现在两样都空会得 `missing-key`），带书的工具 `project` 必填，文件工具写全局地址 `projects://<短名>/…`。作品找不到：工具清单照给，每次调用交回说明，不让整个服务连不上。

**工具**：名字取对外名，`canon.edit` 换成 `canon_edit`（各家模型接口只收字母、数字、`_`、`-`）；换完撞名的都不列并记诊断。只读的标 `readOnlyHint`。说明原样，参数用 `declarationFor` 按有没有绑书给出的那一份（没绑时 `project` 必填）。另加一个 `guide`：交回 `context` 的作品、规则文件与两份写作指引。`initialize` 的 `instructions` 写绑了哪本书、地址写法、写入可能要等用户批准、先调 `guide`。

**结果**：文字原样；图片交图片内容；失败为 `isError`，文字开头带码；不交 `structuredContent`（有的客户端会拿它代替文字）。超限的结果照 `agent.external` 输出 10 存成产物，文字末尾写产物地址，用 `read` 读得到。

**等待与取消**：等用户批准期间，请求带了进度标识就每 10 秒发一条进度“等你在 NeuroBook 里批准”。取消认三样：连接断开、新协议的关流、旧协议的 `notifications/cancelled`。旧协议里取消是另一个请求，所以在 `initialize` 的应答里给一个随机的 `Mcp-Session-Id`，按（它、请求号）找到在途的调用；服务端不验证、不保存它，重启后旧的照样能用。没带这个头的取消不配对；请求号区分数字与字符串；同号可以有两个在途，结束即删。

`createMcpHandler` 传 `responseMode: "sse"`：缺省在没有中途消息时连响应头都不发，Node 客户端 300 秒整断开，正好撞上 5 分钟的等待。

### 3.6 留给“外部 Agent 当会话用”

不实现，但下面的位置已定，下一步只加不改：

- **凭据**：NeuroBook 启动外部程序时生成随机令牌，只经环境变量交给它（两家的配置都支持从环境变量取请求头），请求带 `Authorization: Bearer <令牌>`。令牌只在内存里存哈希，对应一个会话，程序退出即作废，重启后全部失效。“一次性”是一次启动一个，不是一个请求一个：无状态协议下每个请求都要带它。
- **归属**：带令牌的请求只按令牌定会话，忽略地址里的 `client` 与 `project`；令牌无效得 401，不退回普通连接。
- **执行**：MCP 插件只认 3.4 的服务。那时由服务按会话选执行方式：外部会话走现在的 `ExternalCalls`，对话会话走把工具调用与审批写进那场对话日志的另一条（w00035 t01 决定 2 的 B）。MCP 这一层不变，卡片与审批由对话自己画，不进 3.3 的浮层。

### 3.7 `nbook mcp`：`src/cli/mcp.ts`

`nbook mcp [--client <名>] [--project <引用或目录>]`，作品取法同其它连接类命令（含从当前目录认出）。逐条转发：

- 每条请求现查实例地址（认领套接字的 `hello`），所以应用换端口、重启之后下一条请求就接上。
- 应用没开：`initialize` 之外的请求也不让客户端掉线——`tools/call` 交回 `isError` 的结果“NeuroBook 没有在运行，请打开它再试”，其余交回 JSON-RPC 错误。
- 链路在应答之前断了：不重发，交回“不知道有没有写进去，先读回确认”。
- `notifications/cancelled` 中止对应的那次转发；标准输入结束时中止全部并退出。

### 3.8 设置

- AI 分类加一页“外部 Agent（MCP）”（`nbook.mcp-server` 的浏览器入口）：一段说明、作品选择（缺省当前打开的那本，可选不绑）、连接方式（地址，或 `nbook` 命令）、Codex 与 Claude Code 各一段带复制按钮的配置。Codex 那段带 `tool_timeout_sec = 360`：它的缺省 60 秒短于等待批准的 5 分钟。
- 总开关 `externalCalls` 沿用；新设置 `externalApprovalMode` 排在它后面。两项在页上也能改。

## 4. Spec 与文档

| 文件 | 改什么 |
|---|---|
| `docs/specs/agent/mcp-server.md` | 新建，planned |
| `docs/specs/agent/external.md` | 审批、`"once"`、`resend`、`unbound`、首批开放工具，（planned） |
| `docs/specs/agent/permissions.md` | 外部会话的审批模式与记住的范围，（planned） |
| `docs/specs/agent/contributions.md` | `external` 的取值，（planned） |
| `docs/specs/runtime/cli.md` | `nbook mcp`、等待批准的提示、`--call-id`，（planned） |
| `docs/specs/runtime/server-host.md` | `serverStoppingKey`，（planned） |
| `docs/specs/README.md` | 注册表一行 |
| 随包 Skill `neuro-book`、`CHANGELOG.md` | 写入可能等批准；Unreleased 条目 |

## 5. 切片

| 片 | 内容 | 验证 |
|---|---|---|
| S1 | 3.1 与 `resend`，命令行跟着改 | `external.test.ts`、`cli/external.test.ts` |
| S2 | 3.2 审批与停止 | 新 `approvals.test.ts`、`external.test.ts`、`server.test.ts` |
| S3 | 3.4、3.5 | 新 `mcp-server.test.ts`（真实服务端、官方客户端两代协议） |
| S4 | 3.7 | 新 `cli/mcp.test.ts`（真实子进程） |
| S5 | 3.3、3.8 的界面 | dom 测试、一条 e2e |
| S6 | 真客户端走通、Spec 核对、文档 | 官方客户端脚本、Codex 至多三次 |

## 6. 验收映射

| Spec | 覆盖 |
|---|---|
| `agent.mcp-server` 验收 1 到 4（列工具、读写、两代协议） | `mcp-server.test.ts` |
| 验收 5、6（网页拦截、凭据占位） | `mcp-server.test.ts` |
| 验收 7 到 9（审批、拒绝、到期、取消、停止） | `external.test.ts`、`mcp-server.test.ts` |
| 验收 10（重启后接着用）、11（应用没开） | `mcp-server.test.ts`、`cli/mcp.test.ts` |
| 验收 12（审批卡）、13（设置页） | dom 测试、`e2e/external-approvals.e2e.ts` |
| `agent.external` 新增验收（重发不执行、锁不被卡住） | `external.test.ts` |

## 7. 验证

样例作品（星瑕）上，用官方客户端对真实服务端走：列工具、读正文、改正文、触发审批、批准、拒绝、还原一次设定写入、重启应用后接着调。再用已登录的 Codex 短试，至多三次。不碰真实作品。

未验证的边界：Windows、macOS；Claude Code 只生成配置，用它真跑一次不在授权里写明，不做。

## 8. 不做与风险

- 不做本机认证：本机任何进程都能连，与现有的 RPC 与 `nbook` 一致；审批缺省每次询问，拦的是照规矩用工具的 Agent，不防本机恶意进程。
- 不做正文的撤销：正文历史另立一件事，自己的 Bot 现在也没有；设定、剧情能按修订还原。这里只保证每次写入经文件服务的记账者带出来源与改前改后的内容，并用测试守住。
- 不做工具清单变化的通知：插件启停后客户端要重连才看到新清单。
- 风险：用户没复制超时配置时，Codex 60 秒就放弃等待；这时卡片撤下、不执行，用户会看到卡片自己消失。
