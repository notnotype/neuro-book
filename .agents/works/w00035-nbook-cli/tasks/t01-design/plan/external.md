# 分文件：连接、外部调用、命令行、Skill 与 MCP（主计划第 2 节）

切片 S1、S2、S3、S6 用。事实编号同主计划。

## 连接实例：`packages/neuro-book/src/cli/instance.ts`

- `connect(stateRoot)`：`queryInstance` 在认领套接字上问 `hello`（决定 6：套接字只用来找实例）。`ready` 时连 `rpcUrl`；`starting` 等至多 60 秒（同 `start` 输出 7）；没有实例 `no-instance`（以 1 退出，提示 `nbook start` 或打开桌面版）；`stopping` 为 `instance-busy`；不应答 `instance-unresponsive`。开发服务的实例照常连（与 `start` 不同）。
- 节点描述 `{id: 随机, kind: "tui", role: "client", project: null, client: "nbook-cli"}`，不带项目绑定：要作品的调用由服务端的服务自己取租约（同 `withBook`）。
- 版本（吸收独立设计）：`hello.version` 与本命令不同时不拒绝，在标准错误写一行警告，`--json` 的结果对象加 `warnings: [{code: "version-differs", running, installed}]`（`runtime.cli` 输出 1 只要求标准输出一个对象，F21）。真正的拦截交给远程合同的版本核对：调用得到 `version-changed` 或 `wire-version` 时以 1 退出、码 `version-mismatch`，带运行中与已装的版本，提示用与实例同版本的 `nbook`（桌面版用户见主计划第 7 节，PATH 上的脚本总与桌面同版本）。`restart` 的严格判断不变。
- 不自动拉起实例。

## 外部会话与外部调用：`src/plugins/agent/backend/external/`、`shared/external.ts`

新远程合同 `nbook.agent/external` 版本 1，提供方 `server`，调用方 `tui`（MCP 插件开工时加 `server`）：

```ts
open({client: {name, version?}, cwd: string | null, project: string | null, session: string | null, fresh: boolean})
  -> {session, project: {id, name, path} | null, created}
tools({session}) -> {items: [{id, name, description, parameters, returns?, effect, group?, book}]}
call({session, tool, args}) -> {status: "ok" | "error", code?, text, details?, effect}
context({session}) -> {project, rules: [{address, path, exists, text?}], guide: {work, writing}}
resolve({session, address}) -> {path}
```

- `open`：按键 `(客户端名, cwd 真实路径, 项目 id)` 在登记表 `<状态根>/agent/external/sessions.json`（加锁替换）里找外部会话；没有或已归档就经 `agentKey.create` 建：Profile `nbook.agent.external`（`hidden`、`defaultTools: false`、工具表为空，只给 `ToolSessionContext.profile` 一个名字），`initial` 存 `{client, cwd}`，标题“外部 · <客户端> · <目录名>”。给了 `session` 直接用（须是外部 Profile 的会话，否则 `not-external-session`）；`fresh` 另起一个。这个参数形状就是 ADE 要的调用上下文（客户端、作品、会话提示），以后不改。
- `call`（决定 2 的 A）：`hold(session)` 持有引用 → 查工具是否开放（否则 `not-external-tool`）→ 取会话的工具声明（同会话装配的 `#declaration` 与 `requireBook`，事实 37）→ 导出的 `argumentProblems` 校验（`invalid-arguments`）→ 判定出口 `admitExternal(call)`（第一版恒放行，记一条诊断；审批做时接这里）→ `AgentTools.create(id, ToolSessionContext)` 取包装 → 合成 `ToolContext`：`signal` 接远程调用的取消，`callId` 与 `invocation` 同一个随机 UUID，`initial` 取会话的，`read` 恒为 undefined，`leafMoves` 为 0，没有 `ask`、`invoke`、`within` → `execute` → 追加调用记录 → 释放。实现每会话每工具建一次，缓存在外部会话记录上，会话关闭时 `dispose`。
- 调用记录：`sessions://<会话>/home/external/calls.jsonl`，每行 `{at, client, tool, effect, args（截到 4 KiB）, status, code?}`；`external/` 是宿主写的子目录（同 attachments、artifacts、jobs 的保护）。
- 开放的判据只在服务端：声明有 `external: true`，且没有 `invokes`、`foreground`、`finish`、`codeCallable: false`；有标记却不满足的记诊断 `external-unsupported`、不开放。第一批：canon 四个工具与 `canon` 对象方法、剧情的方法、`nbook.projects` 的六个（分文件 projects）。
- 不变量：不写内核日志、不改内核（只多一个导出）；同一工具的外部调用与模型调用走同一个包装与提供方，撤回、5 秒宽限照旧。
- 来源：沿用 `{kind: "agent", session: <外部会话>}`（事实 17、21），界面按会话的 Profile 认出是外部。外部 Agent 自己的文件工具直接改的文件由文件监视记为 `{kind: "external"}`，以后 nb-history 按“外部会话活跃期间、工作目录在书里”推断归属（事实 41），归 w00048。
- 已知缺口（Work README 决定 9）：`tool call` 的写入、作品管理的写入、外部 Agent 直接改文件、已有的 `plugin install` 与 `skill init`，都不经 NeuroBook 的审批，只受外部 Agent 自己的权限提示约束。

## 命令行：`packages/neuro-book/src/cli/`

| 命令 | 要实例 | 对应 |
|---|---|---|
| `status` | 否 | `hello`；结果 `{ok, running, instance?, project?}` |
| `project list`、`project info <引用>` | 是 | 工具 `nbook.projects.list`、`info`（别名，分文件 projects） |
| `project create <书名> [--parent --description --color]`、`project add <目录>` | 是 | 工具 `create`、`add` |
| `project check [<引用或目录>] [--fix]` | `check` 不要；`--fix` 要 | 工具 `check`、`fix`；离线时进程内跑内置检查 |
| `tool list [--group <组>]`、`tool describe <工具>` | 是 | `tools` |
| `tool call <工具> [<JSON>] [--args-file <文件或 ->]` | 是 | `call` |
| `session [--new]` | 是 | `open`；打印会话 id 与在 NeuroBook 里打开它的地址 |
| `context`、`path <地址>`、`docs [<地址>]` | 是 | `context`、`resolve`、`nbook.files/schemes` 读 `docs://` |
| `integrate <claude\|codex> [--dir <目录>] [--force]` | 否 | 下文 Skill |
| `service install\|uninstall\|status` | 否 | 分文件 service-token |

- 要实例的命令共用 `--project`、`--session <id>`（或 `NBOOK_SESSION`）、`--client <名>`（或 `NBOOK_CLIENT`；都没有时按已知环境变量认 Claude Code、Codex，认不出记 `shell`，各客户端设哪些变量 S3 实测）。
- 工具名：完整 id、交给服务商的名字（`canon_read`）或对象方法 `canon.<方法>` 都认，`list` 显示最短的那个。
- 输出：文本模式标准输出是工具结果文字（模型会看到的那段）；`--json` 为 `{ok, tool, status, code?, text, details?, effect, session, project, warnings?}`。工具失败以 1 退出、带工具的码；`invalid-arguments` 以 2 退出。结果里的图片写进 `tmp://` 并打印路径（第一批工具没有图片）。写请求断线得到 `unknown-outcome` 时，说明里写“先读回确认再重试”。
- 帮助与错误中文，结果对象只加字段（`runtime.cli` 边界与兼容）。

## Skill 与分发（S6）

- 位置：应用包里 `agent-skill/neuro-book/`（`SKILL.md`、`references/cli.md`），`scripts/pack-app.ts` 打进包。
- `nbook integrate claude` 装到 `~/.claude/skills/neuro-book`，`codex` 装到 `~/.agents/skills/neuro-book`，`--dir` 自定；规则与失败码照 nbstory 输出 16、17（事实 27），代码来自新小包 `nb-skill-install`。不叫 `skill install`：`nbook skill` 已是 NeuroBook 自己的 Skill（事实 12）。
- frontmatter 只写 `name`、`description`（事实 30、31）；不写 `allowed-tools`：外部 Agent 自己的权限提示是审批缺口下唯一的人工关口。
- 正文要点：先 `nbook status`、`nbook context`；在作品目录里工作或写 `--project`；领域操作用 `tool list/describe/call`，写入前先读取拿版本；作品管理用 `nbook project …`；正文用自己的文件工具直接改，在内容文件夹、活页夹里增删文件后跑 `nbook project check --fix`；地址对照与 `nbook path`；写入不经 NeuroBook 审批，改设定、建作品前按用户的意思确认；不替用户装插件；失败码与处理。工具清单不抄进 Skill（以 `tool list` 为准），Skill 里不出现具体工具 id，只举 `canon_read` 一例（可由测试 grep 守住）。

## MCP 插件的映射（以后的 Work，粗）

| MCP | 对应 |
|---|---|
| `tools/list` | `tools`：`name` 用最短名（MCP 允许 `.`，事实 34），`inputSchema` 原样，`outputSchema` 取 `returns`，`annotations.readOnlyHint` 取 `effect === "read"`（所以 `check` 与 `fix` 拆开） |
| `tools/call` | `call`：`text` → `content` 文字，`details` → `structuredContent`，`status: "error"` → `isError: true` |
| 会话 | stdio 每个客户端一个进程，正好一个外部会话；HTTP 用 `open` 交回的会话 id 当显式句柄（事实 34） |
| 作品 | 启动参数或工作目录定，进程内不变，`tools/list` 不随连接变 |

传输两种都能接同一合同：插件在 HTTP 端口挂 Streamable HTTP（要来源核对与令牌，S9 的令牌可复用），或 `nbook mcp` 作 stdio 桥接到 RPC。哪种先做由 MCP 的 Work 定。

## 不堵 ADE

ADE 时 NeuroBook 先 `open` 一个外部会话，把 `NBOOK_SESSION`、`NBOOK_PROJECT`、`NBOOK_CLIENT` 放进它拉起的外部 Agent 的环境，外部 Agent 里的 `nbook` 调用落在这个会话上；嵌入视图先按会话读 `calls.jsonl`。决定 2 的 B（内核加“宿主发起的工具调用”，进日志、对话视图出工具卡片、`eval` 能用）等 ADE 需要嵌入视图时一起设计，改日志格式与内核时序，按深入审查。ADE 由 NeuroBook 自己拉起外部 Agent，可以在 `admitExternal` 上接审批，不受第一版缺口影响。`nbook.agent/external` 的合同不用改。
