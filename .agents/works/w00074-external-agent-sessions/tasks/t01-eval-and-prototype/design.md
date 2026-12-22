# 外部 Agent 当会话用：评估、试验与设计

2026-12-22。范围：NeuroBook 启动用户电脑上装好、登录好的官方程序（先 Codex），把它当会话用，对话画在我们自己的消息界面里；改稿只走 NeuroBook 的工具（经 w00072 的 MCP），能审批。这一份只交评估、最小试验和设计，没有产品代码，没有改 Spec。第 2 版按独立审查（[报告](evidences/design-review-opus.txt)，处理见 [design-review-disposition.md](evidences/design-review-disposition.md)）改过。

证据：[试验关键原始输出](evidences/experiment-output.txt)、[试验代码](evidences/prototype/)、截图 `evidences/codex-*.webp`。标“推断”的是读代码或文档得出、没有跑过的。

**用词**：本文的“外部对话”指 NeuroBook 启动的一场 Codex 对话（一个 Codex 线程，有对话、进会话列表）。w00072 的“外部会话”是另一个东西：没有对话、不进列表、同一客户端在同一本书上只有一个。两者在切片 A 的 Spec 里要写清关系。

## 一、结论先行

**推荐“各取一半”里偏我们这一半的做法：nb-agent-ui 不改，新写一层“外部对话宿主”（后端管进程、协议、收紧与自检、存自己的记录；网页端合成 nb-agent-ui 的视图数据）；Orca 只当参考资料，不搬代码。**

- 试验证明 nb-agent-ui 已经和协议无关：Codex 的实录经一个 175 行的适配器（`codex-transcript.ts`）就画出了流式回话、工具卡、审批卡、停止、重启续聊，包本身零改动。
- Orca 的聊天是 React + Electron：界面 `src/renderer/src/components/native-chat` 非测试代码约 16.4 万行（其中 .tsx 7.6 万），主进程聊天层 17.8 万行，Codex 适配 7.5 万行，和它自己的进程托管、信任、遥测模块缠在一起，搬过来等于移植一个产品。能借的是它踩过的坑（增量合并、错误分类、额度提示、杀进程树），按 MIT 许可小段参考。
- 工作量（推断，含测试另算）：第一版只做 Codex、作为独立的外部对话，新写约 3900 到 5200 行产品代码（下表除测试支撑一行之外相加），测试与假 app-server 同量级；改动集中在 `nbook.agent`、w00072 的 MCP 服务端和会话存储。8 个切片，约 3 到 4 周。“Bot 聊天派一场外部对话”不在这个数里，另开 Work。

## 二、三种做法比较

| | 复用 Orca | 只改 nb-agent-ui | 各取一半（推荐） |
|---|---|---|---|
| 界面 | 不能用：React 组件、Electron IPC | nb-agent-ui 现成，试验零改动 | 同左 |
| 协议适配 | 要从 `src/main/codex/app-server`（核心 5 个文件 1105 行）剥离对 `provider-process` 下约 10 个模块、`@orca/process-host`、`trust` 的依赖；结构化层 `codex/structured` 2.6 万行；事件模型是它自己的 timeline | 题目里的“小改 nb-agent-ui”不成立：要改的不在包里，在宿主与后端 | 自己写薄的 JSON-RPC 客户端（试验 81 行），按需参考 Orca |
| 风险 | 极大：两套数据模型、长期跟它的上游；外部产品的内部代码没有稳定接口 | 无法单独成立 | 主要在 Codex 协议变化与收紧（第四、六节） |

推荐做法要新写和要改的模块（行数为推断）：

| 模块 | 位置 | 新写 / 改 | 估计 |
|---|---|---|---|
| 进程托管：找可执行文件、查版本、起停、空闲关闭、崩溃重起；子进程环境白名单 | `nbook.agent` 后端新目录 | 新写 | 400–600 |
| 平台：Windows 的 `codex.cmd` 垫片、杀进程树、Windows 沙箱就绪检查与引导（`windowsSandbox/readiness`）、macOS 沙箱验证 | 同上 | 新写 | 300–500 |
| app-server 客户端：握手、超时、按 11 种服务端请求逐条回应、未知请求回错误 | 同上 | 新写（试验 `rpc.ts`） | 300–400 |
| 收紧与自检：生成配置；起进程后用 `config/read`、`configRequirements/read`、`experimentalFeature/list`、`remoteControl/status/read` 与 `thread/start` 回包核对生效值，不符不开 | 同上 | 新写 | 300 |
| 事件归一与自己的记录：落盘、按线程分路（子代理线程）、重启后重放、与 Codex 存档对账 | 同上 | 新写 | 500–700 |
| 会话存储与列表：外部对话存在哪（见第五节两种做法），列表、活动、在跑的工作、归档删除、未读 | `nbook.agent` 会话服务、内核或第二个来源 | 改 | 600–1000 |
| MCP 会话凭据：`Authorization` 认外部对话；`_meta.callId` 对工具卡；审批进这场对话、作用域只到这一场 | w00072 的 `mcp-server` 与 `agent.external` | 改（等 w00072 合入） | 300 |
| 网页端外部对话宿主：事件 → `ctx`、视图操作 → 远程指令 | `plugins/agent/web/` 新文件 | 新写（试验 `codex-transcript.ts`） | 500 |
| 新建入口、出错与就绪状态（没装、没登录、额度、沙箱没就绪、自检不过） | 同上 | 新写，先走界面评审 | 300 |
| 设置：启用、可执行文件路径、模型（按 `model/list`）、推理档、个人指令与技能带不带 | 设置页 | 新写 | 200–300 |
| 作品目录的事后发现：外部对话运行中作品出现非 NeuroBook 写入，停这一轮并告警 | 文件服务的外部改动监听 | 改 | 150 |
| nb-agent-ui | 可能补 Codex 原生条目（被拒的 `apply_patch`、计划更新）的渲染 | 小改或不改 | 0–150 |
| 测试支撑：按录下的 JSON-RPC 回放、能注入审批与出错的假 `codex app-server`（跨平台），e2e 用它 | 测试支撑 | 新写 | 400–600 |

不选“复用 `session-host.ts`”：它 2855 行，绝大部分是内核专有的（回退、分支、缓冲区、压缩、Profile、角色模型），加一条外部分支会把两套语义缠在一起；外部对话的操作面小得多，单写一个宿主更好读。代价是会话页按会话的运行时选宿主。

## 三、最小版长什么样（已试跑）

试验宿主扮演 NeuroBook：起用户已登录的 `codex app-server`，经 stdio 收发 JSON-RPC；起一个本地端点给 MCP 桥，作品、审批与写入都在宿主手里。样例作品是星瑕前 5 章的副本。

| 动作 | Codex 协议 | 试验结果 | 截图 |
|---|---|---|---|
| 开一场 | `thread/start`（`cwd` 空目录、`sandbox: read-only`、`approvalPolicy: untrusted`、显式 `model`） | 通过 | |
| 发一句、流式回话 | `turn/start`；`item/agentMessage/delta`、`item/started`、`item/completed`、`turn/completed` | 通过 | codex-streaming |
| 工具卡 | `mcpToolCall` 条目，适配成 `ToolCallView`，用内置 read、edit 的卡片 | 通过：列章节、读、改三张卡 | codex-done |
| 审批 | NeuroBook 的 MCP 端点把写入挂起，审批卡进 `pendingInputs`，批准后才写；Codex 对我们的 MCP 设 `default_tools_approval_mode="approve"`，它不再自己问 | 通过：卡带 diff，批准后第一章第一句真的改了 | codex-approval |
| 停止 | `turn/interrupt` | 通过：回复停在半截、标“已停止” | codex-stopped |
| 关掉再接着聊 | 杀掉 app-server，新起一个，`thread/resume` 交回历史，再 `turn/start` | 通过：模型记得刚才改了什么 | codex-resumed |

试验里看到的、设计要照着改的：

1. **调用能精确对上对话。** Codex 调 MCP 工具时，`tools/call` 的 `_meta` 带 `callId`（就是 Codex 条目 id）与 `x-codex-turn-metadata`（`thread_id`、`turn_id`）。审批卡和工具卡按它对，不用按参数猜。
2. **半截回复 Codex 不存。** 被停止那一轮重开后只剩用户那句。要留住半截回复与审批历史，NeuroBook 得存自己的记录。
3. **子代理的条目混在同一条流里。** Codex 派的子代理条目带另一个 `threadId`；试验的适配器与等待逻辑都没分线程，子代理的话混进了主对话，宿主还在子线程那一轮结束时就把进程关了。产品要按线程分路。
4. **用户自己的 Codex 设置会被带进来。** `thread/start` 交回的 `instructionSources` 是 `~/.codex/AGENTS.md`；收紧后 `skills/list` 仍有 15 个个人技能可见（审查后补测）。
5. **用户配置里的模型可能不可用。** 用户 `config.toml` 写的 `gpt-6-sol` 不在这个账号的 `model/list` 里；要按 `model/list` 选。
6. **`exec` 里跑的代码看不见。** Code Mode 下模型写的 JS 不作为条目发出来，只有它里面调的工具出条目。界面只能画“调了什么工具”。
7. **线程会出现在用户自己的 Codex 历史里**（非临时线程落在 `~/.codex/sessions/`），用户可能在那边续聊、改名或删掉；对账见第五节。

### 和自己的 Bot 比，它没有的

1. 回退、编辑重发、切分支：Codex 有 `thread/rollback`、`thread/fork`，第一版不接。
2. 运行中插话与排队：Codex 有 `turn/steer`，第一版不接，运行中只能停止。
3. NeuroBook 的 Profile、提示词、Skill、记忆：都不生效。写作指引经 `thread/start` 的 `developerInstructions` 或 MCP 的 `guide` 工具给。
4. 压缩：Codex 自己压，NeuroBook 画不出压缩分隔线，也不能“要求保留”。
5. 费用与请求查看器、上下文详情：走 ChatGPT 套餐，没有金额；只有 `thread/tokenUsage/updated` 与套餐额度百分比。
6. 子代理卡片、Workflow、eval 卡：没有对应。
7. 附件与图片：协议有 `localImage`，第一版不接。
8. 提醒、日程、宿主通知：没有通道。
9. 计划模式与模式切换：不接。
10. 模型向用户提问（`item/tool/requestUserInput`）：第一版明确回“不支持”，之后可接 NeuroBook 的提问卡。
11. 半截回复与审批历史：要 NeuroBook 自己存。

审批与撤销：审批复用 w00072 的判定与卡片，但作用域改成单场外部对话（w00072 的“本次运行期间都批准”是按客户端名加作品算的，照搬会让同一本书上的别的 Codex 对话一起放行）；对话没打开时卡出现在哪、到期时长与到期后给 Codex 的回话，切片 A 写定。撤销与自己的 Agent 相同：设定、剧情能按修订还原；**正文目前只留改前改后的依据，不能一键还原**（w00072 `agent.external` 已知限制，正文撤销在 w00048）。

## 四、自带的改文件、跑命令的工具能不能关干净

**关不干净。试验里的写入尝试都被挡住了，但证据比“绕不过”窄，保证要靠下面六层叠起来，每层写进实现合同并有测试。**

能关掉的（`-c` 配置覆盖，审查后补测用 `config/read` 核过生效值都是我们给的、来源 `sessionFlags`）：`features.shell_tool`、`unified_exec`、`view_image`、`apps`、`plugins`、`browser_use`、`computer_use`、`in_app_browser`、`image_generation`、`hooks`、`goals` 等；`web_search="disabled"`；用户自己配的 MCP 服务逐个 `mcp_servers.<名字>.enabled=false`（实测 `-c mcp_servers={}` 盖不掉，配置是合并的）。写错的功能名不报错、静默接受，所以必须自检。

关不掉的：

| 工具 | 为什么关不掉 | 实测 |
|---|---|---|
| `exec`（Code Mode） | 这一版所有模型都是 `code_mode_only`，MCP 工具也只能经 `exec` 调；关 `code_mode_host` 后我们的工具一起调不了（第 1 场） | 第 2 场模型自述用 JS 文件接口、子进程、`fetch` 都失败（原话 `undefined`、`ReferenceError: fetch is not defined`）。`exec` 的代码不发条目，失败原因看不到；`exec` 的能力边界没按 `codex-code-mode-host` 的文档或源码核实（推断它没有文件接口） |
| `apply_patch` | 没有开关 | 两次尝试（第 2 场、第 4 场子代理）都变成发给客户端的 `item/fileChange/requestApproval`，我们回 `decline`，没写成。两次目标都是工作目录里的试探文件；**作品目录（在工作目录外）一次都没被真正尝试写过**，“目录外的补丁也走客户端审批”是推断 |
| `collaboration.spawn_agent` 等子代理工具 | `multi_agent=false` 对 v2 子代理不起作用 | 第 2 场派不出是因为那场用了临时线程（`ephemeral`，没有存档），不是收紧；第 4 场在正常线程里真派出了子代理，它的 `apply_patch` 审批同样发到我们这里被拒。那场宿主在子线程结束时就关了进程，主线程之后会不会换法再试没观察到 |
| `list_mcp_resources`、`read_mcp_resource`、`wait`、`request_user_input` | 无开关 | 只读；只能读已启用的 MCP（只剩我们的）；提问按第三节第 10 条回不支持 |

六层：

1. **线程参数由我们定**：`sandbox: read-only`、`approvalPolicy: untrusted`、`approvalsReviewer: "user"`（`thread/start` 与每次 `turn/start` 都带，`-c approvals_reviewer="user"` 也加）。审批交给谁在 Codex 里可配（`user`、`auto_review`、`guardian_subagent`）；用户若开了自动审查，`apply_patch` 会被 Codex 自己批掉、直接写盘。试验时是用户缺省的 `user`，不是我们指定的（审查指出，已补测钉住后回包为 `user`）。
2. **Codex 来要的都拒**：按 11 种服务端请求逐条写回应：命令与补丁审批回 `decline`；权限申请（`item/permissions/requestApproval`）的回应没有 `decision` 字段，要给空授予或回错误，哪种是“失败即关”要实测（试验代码回错了形状，没触发过）；MCP 征询回拒绝；认不出的回 JSON-RPC 错误（试验代码回的是空成功，要改）。
3. **工作目录是空的临时目录**，作品目录不在里面，模型只能经 MCP 拿到作品。
4. **启动自检**：起进程后核对 `config/read` 里每个收紧键的生效值与来源、`configRequirements/read`（托管要求：允许的沙箱、审批策略、审批人、强制功能、托管 hooks，本机为空）、`experimentalFeature/list`（功能名都在且为关）、`remoteControl/status/read`（必须 `disabled`，运行中变了就停）、`thread/start` 回包的三个值；任何一项不符就不开对话、说清原因。版本不在已验证范围时提示。
5. **客户端纪律**：NeuroBook 永不调用 `command/exec`、`process/*`、`fs/` 写类接口、`thread/shellCommand`；会话凭据经环境变量交给 Codex，不放命令行（`/proc/<pid>/cmdline` 谁都能读）；子进程环境用白名单，不把 NeuroBook 自己的密钥交出去。
6. **事后发现**：外部对话运行期间，作品目录出现非 NeuroBook 的写入，立即停这一轮并告警。前五层都靠 Codex 守规矩，这一层不靠。

**最坏后果**：某层漏了，Codex 绕过 NeuroBook 直接改了章节文件：NeuroBook 里没有审批、没有修订记录，正文也不能一键撤销；第 6 层能让它当场停下并告诉作者是哪个文件。

没验到的：Windows、macOS 的沙箱（只在 Linux 上跑过；Windows 沙箱要先配置，没就绪时不开对话）；用 `apply_patch` 直接改作品绝对路径；读取方向（只读沙箱能读全盘，这一版没有能读文件的工具，没穷举）。补测放切片 B，按第五节的回放夹具加真机各一次。

## 五、进程、存储与出错

**进程归 NeuroBook 服务端的 `nbook.agent` 管**：按需启动，一场外部对话一个 app-server（试验做法；协议允许一个进程开多个线程，但 MCP 凭据写在进程配置里，一进程多线程要靠 `thread/start` 的 `config` 按线程覆盖，没验，切片 A 先验，能行就优先用它）。切片 B 先量单个 app-server 加 code-mode host 的常驻内存，定同时开着的上限与空闲关闭时长。空闲关掉后下次发话 `thread/resume`；NeuroBook 停止时杀进程树；进程意外退出时把运行中的一轮记为中断，用户点继续再续上。

**对话存两份，各管各的**：

- 模型上下文的真相在 Codex 自己的存档（`~/.codex/sessions/…`，用户的目录），NeuroBook 不写它。
- 界面显示的真相在 NeuroBook：会话头记运行时（`codex`）、Codex 线程 id、作品、标题；正文是归一后的事件记录（用户的话、回复、工具调用与结果、审批与决定、停止与出错）。打开时按自己的记录画，`thread/resume` 只用来续上模型。对账：Codex 那边多出来的轮（用户在 Codex 里续聊过）补进来并标“在 Codex 里继续过”；线程在那边被删，对话变只读并标出；改名不跟。
- **存在哪要在切片 A 定**，两条路都不小：(a) 写进内核会话库，会话头加 `runtime` 字段、事件由宿主写入、内核对这类会话拒绝开运行、回退与分支等得明确的码，白拿列表、归属树、活动、在跑的工作与 t19 的查询，代价是改内核的日志与索引合同；(b) 另开存储，列表、归属树、活动、搜索、归档删除、未读都要接第二个来源。倾向先评估 (a)。
- **记忆**：对这类线程设 `thread/memoryMode` 为 `disabled`（临时线程不支持，正常线程没试，切片 A 验），免得小说对话进用户自己的 Codex 记忆、他写代码的记忆被引用进小说。

**归属（审查后改）**：会话头的 `owner` 由建会话的插件盖章、建后不能改，带 `owner` 的会话连同子树不进会话列表（`agent/sessions.md` 输出 23、25）。所以：

- 第一版的外部对话**不带 `owner`**，作为普通会话进列表，运行时写在会话头另一个字段。
- 以后“挂到 Bot 下”有两种，都不靠改 `owner`：作为 **Bot 的一场聊天**，由 `nbook.bots` 建，对上 t19 第八节给外部 Agent 留的 `backend: {kind: "external"}`；或作为 **聊天派出的子会话**，不带 `owner`，`caller` 指向那场聊天，归属从祖先链算。后一种要走 t19 的整套子代理机制（派发入口、任务回执、父会话停止时 `turn/interrupt`、提问交给父聊天），量级不小于一个切片，另开 Work。
- 不堵死的最小要求写进切片 A：外部对话的会话头能带 `caller`，归属树与 t19 的 `owned()` 查询能把它算进去。

**出错怎么说（实测了前两种）**：

| 情况 | 怎么认出来 | 界面上说 |
|---|---|---|
| 没装 | 起进程得 `ENOENT`（Windows 要先解析 `codex.cmd`，否则会误报） | “没找到 Codex。装好并在终端里登录一次，再回来。”给官方安装说明的链接 |
| 没登录 | 开对话前先 `account/read`：`account: null`、`requiresOpenaiAuth: true`。不先查的话 `thread/start` 照样成功，发话后反复重连、最后 401 | “Codex 还没登录：在终端运行 `codex login`。”NeuroBook 自己不做登录 |
| 额度用完 | `account/rateLimits/read` 的 `usedPercent`、`resetsAt`；出错时 `codexErrorInfo` 为 `usageLimitExceeded` 或 `rateLimitExceeded`（协议定义，没触发过） | “Codex 这一档的额度用完了，大约某时恢复。”平时在状态栏画额度百分比（界面评审再定） |
| 模型不可用 | `model/list` 不含所选模型、或出错 `modelNotFound` | 换成 `model/list` 的缺省项并提示 |
| 自检不过、沙箱没就绪 | 第四节第 4 层 | 说清哪一项不符、怎么改，不开对话 |

## 六、风险

- **协议在变**：文档没把 app-server 整体标成实验性，但部分方法与字段要握手声明 `experimentalApi` 才给；生成的类型“只对应生成时那一版”。试验声明了 `experimentalApi` 并用了 `--experimental` 生成的类型，用到的字段里哪些属于实验面没理清；切片 B 用不带 `--experimental` 生成的类型对比，列出依赖的实验字段，纳入版本自检。用试验录下的 JSON-RPC 往来做回放测试的夹具，真模型测试只放 `*.llm.test.ts`。
- **条款**（第七节）。
- **收紧依赖实现纪律**：第四节六层少一层就可能写盘。
- **平台**：只在 Linux 上验过；NeuroBook 有 Windows 桌面版。
- **额度是用户自己的**：外部对话花的是用户的 ChatGPT 套餐额度，免费档每月有上限（试验账号用了 6%）。

## 七、以后接 Antigravity 与 Claude 要多做什么

**Antigravity**（账号已停用，只看文档，没登录、没试）：

- `agy acp` 起官方 ACP 服务，stdio 上的 JSON-RPC，登录与设置沿用 CLI 自己的（[CLI 的 ACP 页](https://antigravity.google/docs/cli/acp.md)，2026-12-22 读）。
- 要多做：一个通用的 ACP 客户端（`session/new`、`session/prompt`、`session/update`、`session/request_permission`、`session/cancel`、`session/load`，[ACP 协议总览](https://agentclientprotocol.com/protocol/overview)，同日读），可用官方 TypeScript SDK（许可没核）；ACP 事件到我们记录的归一；客户端不声明 `fs`、`terminal` 能力就不替它读写文件，但它自带的工具能不能关、权限怎么配要看它的权限文档（没读到细节，拿不准）。Orca 为它单写了一套方言（子会话、额度提示、执行器错误、工具参数键名），各家 ACP 实现差异不小，每家要一层方言，第四节的收紧要按它重做一遍。
- 条款：没找到 Antigravity 针对第三方客户端的条款原文。论坛上一条回复说本地经 ACP 包装 `agy` 合规、官方 ACP 服务是“官方支持的路径”，但回复人没标是 Google 员工（[讨论帖](https://discuss.ai.google.dev/t/clarification-request-is-local-ipc-pty-wrapping-of-agy-cli-for-open-standard-editor-bridges-e-g-acp-tos-compliant/175905)，同日读）。**拿不准。**

**Claude**（只写边界，不做）：

- 原文（[Claude Code 法律与合规](https://code.claude.com/docs/en/legal-and-compliance)，2026-12-22 读）：“Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users. Moreover, developers may not collect, store, or intermediate Claude.ai credentials or session tokens — sign-in to a Claude account must complete through Anthropic's own flow.” 同页又写这“does not … prevent an end user from signing in to the unmodified Claude Code binary with their own Claude subscription, including where a platform hosts Claude Code”；而“preinstalling or running Claude Code in your products or services (e.g. in hosted sandboxes or other agent infrastructure)”要接受商业条款，且不得改二进制、不得移除或限制它自带的登录方式、不得替用户付费或转售用量。用量上：“Advertised usage limits for Pro, Max, and Ultra plans assume ordinary, individual usage of Claude Code and the Agent SDK.”
- 边界：NeuroBook 不提供 Claude 账号登录、不碰用户的凭据或令牌、不自己拿订阅凭据发请求（包括不用 Agent SDK 带用户的订阅令牌）。只剩“启动用户自己装、自己登录的原版 `claude`”这一条路；条款的例子都是托管形态，本地启动算不算“在产品里运行”**拿不准**，页面给的询问渠道是 contact sales。
- 技术上要多做（推断，没试）：官方程序的双向 JSON 流（`claude -p --input-format stream-json --output-format stream-json`，Orca 的 `claude-stream-json-connection.ts` 走这条路）、限制内置工具与只用我们的 MCP 的启动参数、它的权限提示改由我们答；第四节的收紧要按它重做。

**Codex**：app-server 文档“Auth endpoints”一段（[app-server](https://learn.chatgpt.com/docs/app-server)，2026-12-22 读，原 `developers.openai.com/codex/app-server` 308 跳转到此）依次写：“If you've built a local or open-source application using Codex app-server authentication, you can continue using it”（后半句推荐改用 Sign in with ChatGPT，让用户能掌控、看到用量）；“App-server authentication has never been permitted for commercial or hosted services.”；“We launched Sign in with ChatGPT to support these use cases”（[Sign in with ChatGPT](https://developers.openai.com/siwc)）。NeuroBook 本地运行、AGPL-3.0 开源，落在第一句；商业或托管形态才落进第二句。

## 八、切片与先后

1. **A 合同**：新 Spec（或扩 `agent.external`）写“外部对话”：与 w00072 外部会话的关系、会话头的运行时与 `caller`、存储形态（第五节 (a)/(b)）、审批作用域与到期、收紧六层与 11 种请求的回应、出错说法。先验：一进程多线程能否按线程给 MCP 凭据、正常线程的 `memoryMode`。依赖 w00072 合入。
2. **B 后端运行时**：进程托管、app-server 客户端、收紧与自检、事件归一与记录；第四节没验到的补测（直接改作品绝对路径、权限申请的回应）；量内存。
3. **C 平台**：Windows 垫片、杀进程树、Windows 沙箱就绪与引导；pc-notype 实机验一次；macOS 能借机器再验。
4. **D 存储与列表**：按 A 定的形态接会话列表、活动、在跑的工作、归档删除、未读。
5. **E MCP 会话凭据**：`Authorization` 认外部对话、`_meta.callId` 对工具卡、审批进对话（改 w00072 的代码）。
6. **F 网页端**：先界面评审（新建入口、外部对话的标识、额度显示），再写外部对话宿主、设置、各种出错状态。
7. **G 续聊与恢复**：空闲关闭后续上、崩溃中断、半截回复、与 Codex 存档对账、作品目录的事后发现；e2e 用假 app-server，真 Codex 的 `*.llm.test.ts` 只在这里跑几次。
8. **H 回归与收口**：受影响测试、e2e、Spec 晋升。

另开 Work：Bot 聊天派外部对话（等 t19 定稿）、通用 ACP（Antigravity 等）、Claude（等条款问清）。

## 九、要主人定的

1. **NeuroBook 会不会有商业或托管形态**：Codex 文档说本地、开源应用可以继续这样用，但商业或托管服务从来不允许，要改走 Sign in with ChatGPT；Claude 要求在产品里运行它先接受商业条款，本地启动算不算没说死。若将来有官方站、付费功能或托管实例，那一形态下是不提供外部对话，还是到时换官方的接入方式？Claude 要不要现在就去问 Anthropic？
2. **能不能接受“关不掉、但被挡住”的保证程度**：Codex 自带的改文件工具和派子代理关不掉，我们靠六层（只读沙箱、钉死审批交给我们并一律拒、空工作目录、启动自检、客户端纪律、作品目录被外部改就当场停）挡；试验里的写入尝试都挡住了，但没试过直接改作品文件，Windows、macOS 没验。最坏情况是 Codex 直接改了某章：没有审批、没有修订记录、不能一键撤销，只能当场停下告诉你是哪个文件。接受这个程度先上，还是要等 Codex 出能关的开关？
3. **用户自己的 Codex 跟 NeuroBook 隔开多少**：现在用户的个人指令（`~/.codex/AGENTS.md`）和 15 个个人技能都会被带进对话；反过来，NeuroBook 的对话会出现在用户自己的 Codex 历史里，开着 Codex 记忆时还会进他的记忆。推荐全隔离（记忆关掉、个人指令与技能不带）；要保留哪样？
4. **第一版的外部对话放在哪**：A 作为独立的对话进会话列表（推荐，这次的估算就是它）；B 一开始就作为某个 Bot 的一场聊天或聊天派出的子会话（要等 t19 的多场聊天，另开 Work，工作量不小于一个切片）。
5. **外部 Agent 能不能改正文**：正文写入现在不能一键撤销（w00048 还没做），只留改前改后的依据。第一版是放开改正文（每次审批、能看 diff），还是先只开设定、剧情这类能还原的工具，等正文撤销做好再放开？
