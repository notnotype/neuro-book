---
schema: nbook.plan/v1
task: w00035 t01-design
status: draft
updated: 2026-12-15
---

# 设计初稿：外部 Agent 经 nbook 操作 NeuroBook

调研事实（带出处）另见 /tmp/w00035-t01/facts.txt，下文写“事实 N”。

## 术语

| 词 | 本计划里的意思 |
|---|---|
| 外部 Agent | 用户自己在本机跑的 Claude Code、Codex 一类客户端，经 shell 调 `nbook` |
| 实例 | 状态根上已认领、在跑的 NeuroBook 服务端（桌面版、`nbook start` 或开发服务起的都算） |
| 外部会话 | 服务端为外部 Agent 建的一个普通 Agent 会话，Profile 是新的内置 `nbook.agent.external`；给工具一个会话身份（`sessionId`、所属作品、`session://`、`tmp://`），让写入有来源、用户在会话列表里找得到 |
| 外部调用 | 外部 Agent 经 `nbook tool call` 让服务端在外部会话的上下文里执行一个 `agent.tools` 工具，不经模型、不经内核的运行循环 |
| 开放的工具 | 声明里写了 `external: true`、且不依赖内核运行时上下文的 `agent.tools` 工具 |
| tui 客户端 | 内核 RPC 拓扑里的非浏览器客户端种类（事实 10、36）；命令行以它的身份连 RPC 端口 |

## Context

- 开发者 2026-12-15 定（Work README 已定的事 7、8、9）：外部 Agent 的体验尽量接近内部 Agent；先把 `nbook` 做完整并配 Skill，之后另做 MCP 服务端插件；审批第一版不做。作品管理子命令沿用决定 1 到 6。
- 现状：`nbook` 只有 `start`、`plugin …`、`restart`、`skill init`（事实 1、2、12）；工具只在内核运行循环里由模型回复驱动执行，没有“宿主直接执行工具”的入口（事实 15）；但 `nbook.agent` 的工具包装与内核无关，能在任意 `ToolSessionContext` 下执行（事实 37），第一批要开放的设定、剧情工具不用 `read`、`ask`、`invoke`（事实 47）。
- 依据：`runtime.cli`、`runtime.server-host`、`runtime.projects`、`agent.contributions` 输出 24、29、`agent.permissions` 输出 29、`agent.resources`、`workspace.resources` 的写入来源、命令提案方案 6（默认关闭、显式开放，事实 40）。
- 约束：只做设计；不设计审批；ADE（NeuroBook 无头调外部 Agent）不在范围，但不能被堵死。

## 技术选型

| 问题 | 选用 | 理由；否决 |
|---|---|---|
| 命令行解析 | 现有 commander（`src/cli/main.ts`） | 已在用；不另引 |
| 命令行连实例 | 认领套接字只做发现（`hello` 取 `rpcUrl`、状态、版本），调用走内核 RPC，命令行当 tui 客户端 | RPC 已有合同版本、取消、`{project}` 租约与调用方盖章；否决“认领套接字上加调用请求”：它的处理器只能同步应答、客户端缺省 3 秒等（事实 35），长调用要改 nb-host 的认领协议 |
| RPC 链路 | nb-host `shared/socket.ts` 的 `createSocketLink` + nb-runtime 的客户端节点（事实 46，实施时先核对 Bun 下可用） | 与浏览器同一套；否决手写 WebSocket 帧 |
| 参数校验 | 从 nb-harness 导出内核同一个 `argumentProblems`（事实 38） | 外部调用与模型调用拒同样的参数；否决在 nbook.agent 里另写一份 |
| Skill 安装 | 把 nbstory 的 `installSkill`（事实 27）抽成新小包 `nb-skill-install`，nb-story 与应用都用 | 数字：新增 1 个包、1 个导出，两边各多装 1 个零依赖小包，不用写已知缺陷说明。否决应用依赖 nb-story（多装 openai、clack 等整包，事实 48）；否决复制一份（两份约 120 行加测试要同步） |
| 系统服务 | 直接写 systemd 用户单元、launchd plist、Windows 计划任务 | 三家各一个文件或一条命令；否决引入跨平台服务库（npm 上没有在 Bun 下稳定维护的，推断，S8 前再查一次） |

## 关键设计

### 1. 体验由什么构成（问题 1）

| 部分 | 内部 Agent | 外部 Agent 怎么拿到 | 给不了或不给 |
|---|---|---|---|
| 领域工具（设定、剧情） | `agent.tools` | `nbook tool list/describe/call`，同一份声明与实现 | — |
| 文件读写、搜索、shell | 内置 read/write/edit/grep/glob/shell | 用外部 Agent 自己的；直接改作品目录 | 不开放：重复且 shell 是执行档；外部写入来源是“外部”（见第 10 节） |
| eval 与全局对象 `canon` | CodeAct | 对象方法逐个作为工具开放（`canon.<方法>`）；批量时外部 Agent 自己写 shell 循环 | eval 本身：要内核的嵌套调用（`invoke`），第一版不给 |
| 地址方案 | `project://` 等单数地址 | 结果文字照原样带地址；`nbook path <地址>` 换成真实路径；`nbook context` 写明对照 | — |
| 提示词：工作方式、写作约束 | 主创的 WORK、WRITING 常量（事实 42） | `nbook context` 打印同两个常量，Skill 让 Agent 先跑它 | 身份与语气（各客户端自己的系统提示词） |
| 规则文件 | `user://AGENTS.md`、`project://AGENTS.md` | 书的那份：外部 Agent 在作品目录里启动时自己读（事实 32）；用户的那份：`nbook context` 给出路径与内容 | — |
| 文档 | `docs://` | `nbook docs [地址]` | — |
| 子代理、模式、提问、待办、表情包、记忆 | 扩展与内置工具 | 用外部 Agent 自己的 | 不给 |
| 页面引导（ui 对象） | `foreground` 工具 | — | 要窗口，第一版不给；留给 ADE |
| 审批 | 审批钩子 | 外部 Agent 自己的权限提示 | 已知缺口（第 10 节） |

### 2. 连接实例（问题 5）：`packages/neuro-book/src/cli/instance.ts`

- `connect(stateRoot)`：`queryInstance` 问 `hello`。`ready` 连 `rpcUrl`；`starting` 等至多 60 秒（同 `start` 输出 7）；没有实例 `no-instance`（以 1 退出，提示 `nbook start` 或打开桌面版）；`stopping` 为 `instance-busy`；不应答 `instance-unresponsive`。开发服务的实例照常连（开发与测试要用），与 `start` 不同。
- 节点描述 `{id: 随机, kind: "tui", role: "client", project: null, client: "nbook-cli"}`，不带项目绑定：要作品的调用都由服务端的服务自己取租约（同 `withBook`）。
- 版本：不比 `hello.version`；调用得到 `version-changed` 时报 `version-mismatch`，带运行中与已装的版本（桌面版自动更新后，全局装的 `nbook` 常比实例旧）。
- 不自动拉起实例（决定 2 的写法推广到所有要实例的命令）。

### 3. 外部会话与外部调用（问题 3）：`src/plugins/agent/backend/external/`、`shared/external.ts`

新远程合同 `nbook.agent/external` 版本 1，提供方 `server`，调用方 `tui`（MCP 插件开工时加 `server`）：

```ts
open({client: {name, version?}, cwd: string | null, project: string | null, session: string | null, fresh: boolean})
  -> {session, project: {id, name, path} | null, created}
tools({session}) -> {items: [{id, name, description, parameters, returns?, effect, group?, book}]}
call({session, tool, args}) -> {status: "ok" | "error", code?, text, details?, effect}
context({session}) -> {project, rules: [{address, path, exists, text?}], guide: {work, writing}}
resolve({session, address}) -> {path}
```

- `open`：按键 `(客户端名, cwd 真实路径, 项目 id)` 在登记表 `<状态根>/agent/external/sessions.json`（加锁替换）里找外部会话，没有或已归档就经 `agentKey.create` 建：Profile `nbook.agent.external`（`hidden`、`defaultTools: false`、工具表为空，只用来给 `ToolSessionContext.profile` 一个名字），`project` 按第 4 节，`initial` 存 `{client, cwd}`，标题“外部 · <客户端> · <目录名>”。`session` 给出时直接用（须是外部 Profile 的会话，否则 `not-external-session`）；`fresh` 另起一个。
- `call`：`hold(session)` 持有引用（sessions 输出 24）→ 查工具是否开放（否则 `not-external-tool`）→ 取会话的工具声明（同会话装配的 `#declaration` 与 `requireBook`，事实 37）→ 用导出的 `argumentProblems` 校验（`invalid-arguments`）→ `AgentTools.create(id, ToolSessionContext)` 取包装 → 合成 `ToolContext`：`signal` 接远程调用的取消，`callId` 与 `invocation` 同一个随机 UUID，`initial` 取会话的，`read` 恒为 undefined，`leafMoves` 为 0，没有 `ask`、`invoke`、`within` → `execute` → 追加一行调用记录 → 释放。实现每会话每工具建一次、缓存在外部会话记录上，会话关闭时 `dispose`。
- 调用记录：`sessions://<会话>/home/external/calls.jsonl`，每行 `{at, client, tool, effect, args（截到 4 KiB）, status, code?}`；`external/` 是宿主写的子目录（同 attachments、artifacts、jobs 的保护）。
- 开放的判据只在服务端：声明有 `external: true`，且没有 `invokes`、`foreground`、`finish`、`codeCallable: false`；有标记却不满足的记诊断 `external-unsupported`、不开放。
- 不变量：外部调用不写内核日志、不改内核（只多一个导出）；同一工具的外部调用与模型调用走同一个包装与提供方，撤回、5 秒宽限照旧。
- 代价：外部会话在对话视图里没有消息（调用只在 `calls.jsonl`）；依赖 `read` 的工具开放不了。两者留给待确认第 1 项。

### 4. 作品怎么指定（问题 4）

命令行按顺序取：`--project <短名或 id>` → 环境变量 `NBOOK_PROJECT` → 从当前目录往上找 `.nbook/project.json`（事实 43），找到且已登记就用（没登记提示 `nbook project add`）→ 没有。取到的作品作为外部会话的所属作品，于是 `project://` 成立、带 `book` 标记的工具与绑书会话一样；没有时外部会话不绑书，`project` 参数必填（permissions 输出 29，`requireBook` 照用）。外部 Agent 在作品目录里启动是推荐用法（Skill 写明），它自己的文件工具与 `AGENTS.md` 也自然对上。

### 5. 命令行：`packages/neuro-book/src/cli/`（问题 2）

推荐两者并存，只维护一套领域工具：领域能力只写成 `agent.tools`，命令行用通用的 `tool` 组交出，不逐个写子命令；作品管理、检查、服务这类给人也给 Agent 用、要交互确认、离线也能跑的，写专门子命令，直接调 `nbook.projects/projects`（调用方已含 tui，事实 45），不做成工具（决定 1：内部 Agent 也用 shell 调它）。主会话“只维护一套工具”的倾向对领域工具成立；对作品管理不成立，理由同上。

| 命令 | 要实例 | 对应 |
|---|---|---|
| `status` | 否 | `hello`；结果 `{ok, running, instance?, project?}` |
| `project list`、`project info <引用>` | 是 | `list`、`shelf` |
| `project create <书名> [--parent --description --color]`、`project add <目录>` | 是 | `create`、`register` |
| `project check [<引用或目录>] [--fix]` | 无实例时只跑内置检查；`--fix` 要实例 | 第 6 节 |
| `tool list [--group <组>]`、`tool describe <工具>` | 是 | `tools` |
| `tool call <工具> [<JSON>] [--args-file <文件或 ->]` | 是 | `call` |
| `session [--new]` | 是 | `open`；打印会话 id 与在 NeuroBook 里打开它的地址 |
| `context`、`path <地址>`、`docs [<地址>]` | 是 | `context`、`resolve`、`nbook.files/schemes` 读 `docs://` |
| `integrate <claude\|codex> [--dir <目录>] [--force]` | 否 | 第 8 节 |
| `service install\|uninstall\|status` | 否 | 第 7 节 |

- `tool`、`session`、`context`、`path` 共用选项 `--project`、`--session <id>`（或 `NBOOK_SESSION`）、`--client <名>`（或 `NBOOK_CLIENT`；都没有时按已知环境变量认 Claude Code、Codex，认不出记 `shell`。各客户端设哪些变量是推断，S5 实测）。
- 工具名：完整 id、交给服务商的名字（`canon_read`）或对象方法 `canon.<方法>` 都认，`list` 显示最短的那个。
- 输出：文本模式标准输出是工具结果文字（模型会看到的那段，体验一致）；`--json` 为 `{ok, tool, status, code?, text, details?, effect, session, project}`。工具失败以 1 退出、带工具的码；`invalid-arguments` 以 2 退出。结果里的图片写进 `tmp://` 并打印路径（第一批工具没有图片）。
- 帮助与错误是中文，结果对象只加字段（`runtime.cli` 边界与兼容）。

### 6. `check` 的扩展：`src/plugins/projects/`

- 问题的形状：`{code, path, severity: "error" | "warning" | "info", message, fixable}`；有 `error` 时以 1 退出、码 `check-failed`。
- 贡献点 `projects.checks`（`nbook.projects` 拥有）：声明 `{title, description?}`，实现在项目位置的入口 `{run(ctx) -> issues; fix?(ctx, issues) -> {fixed, left}}`，`ctx` 给作品根与只读文件接口，`fix` 经文件服务写（来源是系统）。远程合同 `nbook.projects/checks`：`check({project, fix})`，服务端取租约后汇总各贡献。
- 内置两项：`nbook.projects` 查身份文件与登记；`nbook.files` 查文件夹清单（不合法、条目名、未列入、缺失，事实 44），可修的是“加入未列入项”“移除缺失条目”两种已有的清单编辑。二者的判定写成不依赖运行时的纯函数，命令行无实例时在进程内直接跑，插件贡献的检查报 `skipped`（原因“应用没有运行”）。活页夹章节与清单一致性由剧情插件以后贡献。

### 7. 服务形态（README 要讨论的问题）

- `start` 不变。不加 `serve`：系统服务直接跑 `nbook start --no-open`（父进程已处理 77 重启，事实 2 输出 14）；`serve` 与 `start --no-open` 差别只在已有实例时打不打开浏览器，不值得一个新命令。
- `service install [--yes]`：Linux 写 `~/.config/systemd/user/neuro-book.service`（`ExecStart=<bun> <nbook.js> start --no-open --state-root <根>`，`Restart=on-failure`）并 `enable --now`；`uninstall` 反之；`status` 报单元状态与 `hello`。macOS（LaunchAgent）与 Windows（登录时运行的计划任务）同一形状，未实测前以 `unsupported-platform` 拒绝。缺省状态根之外的根，单元名带哈希。
- 与桌面版：同一状态根上谁先认领谁跑，另一方连上它（桌面不接管，事实 39）；服务起不来时（桌面已在跑）`nbook start` 以 0 退出，单元显示未运行，`service status` 写明原因。
- 加 `status`（外部 Agent 先用它判断实例在不在）。`stop` 不加（认领协议已预留，事实 7）。

### 8. Skill 与分发（问题 6）

- 位置：应用包里 `agent-skill/neuro-book/`（`SKILL.md`、`references/cli.md`），`scripts/pack-app.ts` 打进包。
- `nbook integrate claude` 装到 `~/.claude/skills/neuro-book`，`codex` 装到 `~/.agents/skills/neuro-book`，`--dir` 自定；规则与失败码照 nbstory 输出 16、17（事实 27）。不叫 `skill install`：`nbook skill` 已是 NeuroBook 自己的 Skill（事实 12），同组放两种 Skill 会混；`integrate` 以后也写 MCP 配置。
- frontmatter 只写 `name`、`description`（两家都认，事实 30、31）；名字要自明（Codex 0.176 起初始清单只给名字）。不写 `allowed-tools`：让外部 Agent 自己的权限提示覆盖每次 `nbook` 调用，这是审批缺口下唯一的人工关口。
- 正文要点：先 `nbook status`、`nbook context`；在作品目录里工作或写 `--project`；领域操作用 `tool list/describe/call`，写入前先读取拿版本；正文用自己的文件工具直接改，在内容文件夹、活页夹里增删文件后跑 `nbook project check --fix`；地址对照与 `nbook path`；写入不经 NeuroBook 审批，改设定、建作品前按用户的意思确认；不替用户装插件（`plugin install` 也不经审批）；失败码与处理。工具清单不抄进 Skill，以 `tool list` 为准（随装的插件变）。
- 决定 6 的另一半：主创提示词加一句提到 `nbook` 并指向新文档 `docs://agent/nbook.md`；内置 Agent 的 shell 环境 PATH 前面加 `<状态根>/bin`，服务端启动时在那里写 `nbook` 启动脚本（指向本次运行的 Bun 与 `server/nbook.js`，Windows 另写 `.cmd`），桌面版里内置 Agent 也调得到。

### 9. MCP 插件的映射（问题 7，粗）

| MCP | 第 1 步的对应 |
|---|---|
| `tools/list` | `tools`：`name` 用最短名（MCP 允许 `.`，事实 34），`inputSchema` 原样，`outputSchema` 取 `returns`，`annotations.readOnlyHint` 取 `effect === "read"` |
| `tools/call` | `call`：`text` → `content` 文字，`details` → `structuredContent`，`status: "error"` → `isError: true` |
| 会话 | stdio 每个客户端一个进程，正好一个外部会话；HTTP 用 `open` 交回的会话 id 当显式句柄（MCP 没有协议层会话，事实 34） |
| 作品 | 启动参数或工作目录定，进程内不变，所以 `tools/list` 不随连接变 |
| `resources` | `docs://` 与 `project://` 经 `resolve` 与文件服务读，可后做 |
| `prompts` | `context` 的 WORK、WRITING，可后做 |

传输两种都能接同一合同：插件在 HTTP 端口挂 Streamable HTTP（要来源核对与鉴权，见待确认第 5 项），或 `nbook mcp` 作 stdio 桥接到 RPC。哪种先做由 MCP 的 Work 定；本设计只保证合同与传输无关。

### 10. 审批缺口与来源（问题 8）

- 缺口落点：(1) `tool call` 的写入：`canon_write`、canon 对象的写方法、剧情的 `writeGoal`、`writeForeshadow`、`writeSecret`（事实 47）；(2) `project create`、`add`、`check --fix`；(3) 外部 Agent 自己的文件工具直接改作品目录（本来就不经 NeuroBook）；(4) 已有的 `plugin install`、`skill init`。审批模式、规则、只读与计划模式都不作用于外部会话；唯一的关口是外部 Agent 自己的权限设置。
- 来源：外部调用与内部 Agent 用同一个来源 `{kind: "agent", session: <外部会话>}`（文件经会话绑定的资源视图，事实 21；设定修订的写入者 `{kind: "agent", session}`，事实 17），不新增来源种类；界面上按会话的 Profile 认出是外部。外部 Agent 直接改的文件由文件监视记为 `{kind: "external"}`（事实 21），以后 nb-history 可按“外部会话活跃期间、工作目录在书里”推断归属（同 shell 的推断归属，事实 41），归 w00048。命令行作品管理经 tui 调用，文件服务记为写作者 `{kind: "user"}`（事实 21）。

### 11. 不堵 ADE

ADE 时 NeuroBook 先 `open` 一个外部会话，把 `NBOOK_SESSION`、`NBOOK_PROJECT`、`NBOOK_CLIENT` 放进它拉起的外部 Agent 的环境，外部 Agent 里的 `nbook` 调用就落在这个会话上；嵌入的视图按会话读 `calls.jsonl`（或待确认第 1 项的 B）。第 1 步的合同不用改。

## Spec 与文档改动

- `docs/specs/runtime/cli.md`：子命令表、“不承诺”、连接实例与版本、新失败码（`not-external-tool`、`not-external-session`、`check-failed`、`unsupported-platform`、工具失败码透传），各命令的结果对象与验收场景。
- 新 `docs/specs/agent/external.md`（`agent.external`）：外部会话、登记表、合同 `nbook.agent/external`、开放的判据、调用记录、来源、已知缺口；登记进 Spec 注册表。
- `docs/specs/agent/contributions.md`：输出 30，声明字段 `external`。
- `docs/specs/agent/resources.md`：宿主写的子目录加 `external/`。
- `docs/specs/agent/builtin-profiles.md`：外部 Profile；主创提示词提 `nbook`。`docs/specs/agent/builtin-tools.md`：shell 的 PATH。
- `docs/specs/runtime/projects.md`：`check` 合同与贡献点。`docs/specs/workspace/folder-kinds.md`：清单检查项。`docs/specs/canon/agent-tools.md` 与剧情的工具 Spec：哪些开放给外部。
- 文档：`docs://agent/nbook.md`；随包 Skill。

## 切片

| 片 | 内容 | 节 | 自跑验证 |
|---|---|---|---|
| S1 | 连接底座与 `status`；先核对 `createSocketLink` 在 Bun 下可用 | 2 | `bun test src/cli` |
| S2 | `project list/info/create/add` | 5 | 同上 |
| S3 | 检查：纯函数、贡献点、远程合同、`--fix`、离线路径 | 6 | `bun test src/cli` 与 projects、files 插件测试 |
| S4 | 服务端外部会话与外部调用、`external` 字段、nb-harness 导出校验函数、第一批标记 | 3、10 | agent 插件测试（真实服务端内核） |
| S5 | `tool`、`session`、`context`、`path`、`docs`；量一次调用的耗时 | 4、5 | `bun test src/cli` |
| S6 | `nb-skill-install` 小包、随包 Skill、`integrate` | 8 | 小包测试、`pack-app.test.ts` |
| S7 | 内置 Agent：PATH 启动脚本、提示词一句、`docs://agent/nbook.md` | 8 | builtin-profiles、builtin-tools 测试 |
| S8 | `service`（先 Linux） | 7 | 真实 `systemctl --user` 的手动核对，单元文件内容的单测 |
| S9 | （待确认第 5 项）RPC 令牌 | 待确认 5 | nb-host 与 server-host 测试 |

每片一个提交；S4 碰会话与工具执行，按快速审查；S9 碰安全边界，按快速审查。

## 验收映射

新条目写进 Spec 后再填编号；先按场景列：连接与 `no-instance`（S1，`cli.test.ts` 真实进程）；作品管理四命令（S2，同）；检查离线与 `--fix`（S3，同加插件测试）；外部调用的开放判据、`requireBook`、参数校验、取消、来源为外部会话、调用记录、提供方撤回（S4，agent 插件测试，用真实的 canon 工具，不用替身）；命令行端到端调 `canon_read`、`canon_write`（S5，`cli.test.ts` 起真实服务端与项目子进程）；`integrate` 的装、未变、冲突（S6）；内置 Agent shell 里 `nbook status` 可用（S7）。

## 验证

- 合入前：`bun test src/cli`、agent 与 projects、files 插件测试、`release:smoke` 加一步“装好的包里 `nbook status --json`、`nbook tool list --json`”。e2e 不涉及界面，不跑浏览器 e2e。
- 实施中只重跑改到的那组。
- 未验证边界：真实 Claude Code、Codex 装上 Skill 后的使用效果（交开发者手测，给清单）；macOS、Windows 的 `service`；客户端环境变量的识别。

## 不做与风险

- 不做：审批；eval 与子代理的外部版；页面引导；`stop`；项目模板；外部会话的对话视图展示（待确认第 1 项）。
- 风险：每次 `nbook` 调用都要起 Bun、连 RPC、`open`，外部 Agent 连调几十次时慢（S5 先量，超 500 毫秒再议常驻连接）；全局 `nbook` 与桌面实例版本不一致（按 `version-changed` 报清楚）；以后有人给依赖 `read` 的工具标 `external`，结果静默变（S4 的测试用真实工具核对 `read` 为 undefined 时的结果，判据里的排除项由测试守着）；Codex 隐式触发只看名字，Skill 可能不被选中（Skill 名自明，README 写 `$neuro-book`）。

## 待开发者确认

1. **外部调用怎么执行。** 背景：内核没有宿主直接执行工具的入口（事实 15）。候选：A 本计划的做法，`nbook.agent` 在外部会话上下文里直接执行工具包装，不写内核日志，调用记在 `calls.jsonl`；B 内核加“宿主发起的工具调用”，调用像模型调用一样进日志、对话视图出工具卡片、`eval` 也能用，但改日志格式与内核时序（深入审查级）。推荐 A，B 等 ADE 需要嵌入视图时一起设计；理由：A 只多一个导出，第一批工具不受影响（事实 47）。
2. **开放哪些工具。** 候选：整份 `agent.tools` 交出；或声明 `external: true` 显式开放（命令提案方案 6 的“默认关闭”，事实 40）。推荐显式开放，第一批：canon 的四个工具与 `canon` 对象方法、剧情的方法；不开放内置文件与 shell、eval、提问、模式、子代理、任务、页面引导、联网搜索、反馈（外部 Agent 有自己的，或依赖内核）。
3. **外部会话怎么认。** 候选：每次调用新建；按（客户端、工作目录、作品）自动复用；必须先 `nbook session` 再显式传 id。推荐自动复用，`NBOOK_SESSION` 可覆盖、`session --new` 另起；理由：shell 调用之间外部 Agent 不稳定地保留环境变量（推断），工作目录最稳。
4. **外部写入记成什么来源。** 候选：沿用 `{kind: "agent", session}`，靠会话的 Profile 认出外部；或新增来源种类（改 `workspace.resources` 的来源、canon 的写入者结构，属数据格式变更）。推荐沿用。
5. **本机认证。** 背景：RPC 端口对不带 `Origin` 的本机进程都放行，已是 `server-host` 的已知限制（事实 9）；外部调用让同机别的用户也能改设定，但文件服务已同样暴露。候选：接受现状、记已知限制；或服务端在状态根写只给本用户读的令牌文件，非浏览器的 RPC 升级必须带它（S9，也给以后 MCP 的 HTTP 传输用）。推荐做 S9，但不挡 S1 到 S8。
6. **服务形态。** 推荐：不加 `serve`；`service install/uninstall/status` 注册 `nbook start --no-open`，Linux 先做；加 `status`；没有实例一律 `no-instance`，不自动拉起。
7. **命令名。** 外部 Agent 接入入口叫 `nbook integrate <claude|codex>`（避开 NeuroBook 自己的 `nbook skill`）；领域工具组叫 `nbook tool`。
8. **桌面版用户没有 `nbook`。** 背景：桌面壳不碰命令行，Spec 里没搜到把 `nbook` 放上 PATH 的条目（事实 39）。推荐：内置 Agent 的 shell PATH 本 Work 做（S7，决定 1 依赖它）；桌面的“安装命令行”（把 `<状态根>/bin` 加进用户 PATH）记到 w00046，不在本 Work。
