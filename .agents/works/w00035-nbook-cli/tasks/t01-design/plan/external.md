# 分文件：连接、外部调用、命令行、Skill 与 MCP（主计划第 2 节）

切片 S1、S2、S3、S6 用。事实编号同主计划（事实 N、F N、G N）。

## 连接实例：`packages/neuro-book/src/cli/instance.ts`

- `connect(stateRoot)`：`queryInstance` 在认领套接字上问 `hello`（决定 6）。`ready` 时连 `rpcUrl`；`starting` 等至多 60 秒（同 `start` 输出 7）；没有实例 `no-instance`（以 1 退出，提示 `nbook start` 或打开桌面版）；`stopping` 为 `instance-busy`；不应答 `instance-unresponsive`。开发服务的实例照常连（与 `start` 不同）。
- 节点描述 `{id: 随机, kind: "tui", role: "client", project: null, client: "nbook-cli"}`，不带项目绑定：要作品的调用由服务端的服务自己取租约（同 `withBook`）。
- 版本：`hello.version` 与本命令不同时不拒绝，标准错误写一行警告，`--json` 的结果对象加 `warnings: [{code: "version-differs", running, installed}]`（F21）。调用得到 `version-changed` 或 `wire-version` 时以 1 退出、码 `instance-version-differs`（不用 `version-mismatch`：`runtime.cli` 输出 8 的那个码补救是停掉实例，G18），带两边的版本，提示用与实例同版本的 `nbook`（桌面版用户经 PATH 上的脚本总与桌面同版本）。`restart` 的严格判断不变。
- 不自动拉起实例。

## 合同 `nbook.agent/external`：`src/plugins/agent/shared/external.ts`

版本 1，提供方 `server`，调用方 `tui`（MCP 插件开工时加 `server`）。每个方法声明 `effect`（G16）：

```ts
open({client: {name, version?}, cwd: string | null, project: string | null, session: string | null, fresh: boolean})   // write
  -> {session, project: {id, name, path} | null, created}
tools({session}) -> {items: [{id, name, plugin, description, parameters, returns?, effect, group?, book}]}             // read
call({session, callId, tool, args})                                                                                   // write
  -> {status: "ok" | "error", code?, text, details?, effect, truncated?, artifact?}
context({session}) -> {project, rules: [{address, path, exists, text?}], guide: {work, writing}}                       // read
resolve({session, address}) -> {path}                                                                                 // read
```

`effect` 在 `tools` 里是声明的固定值或 `"varies"`（按参数算的），在 `call` 的结果里是这次按参数算出的值。

## 外部会话：`src/plugins/agent/backend/external/sessions.ts`

- **键**（处理 14(a)）：`project` 不为空时是（客户端名、作品 id）：在作品里 `cd` 进子目录仍是同一个会话；为空时是（客户端名、工作目录）。工作目录取 `realpath.native`，Windows 上再转小写（盘符与 8.3 短名经 `realpath.native` 展开，推断，Windows 验收核对）。认不出的客户端都记 `shell`，它们共用一个会话，来源混在一起，写进 Spec。
- **id**（处理 4，G9、G22）：`external-<sha256(客户端名 | 键的第二项 | 代次) 的前 16 位十六进制>`。`open` 直接以这个 id 经 `agentKey.create` 建（Profile `nbook.agent.external`、`background: true`、`initial: {client, cwd}`、`project`），得 `session-exists` 时只读会话头核对 Profile、项目与 `background`：对上就复用；对不上（被换过 Profile）或会话已归档，代次加 1 再建。同一个 id 只有会话头的旧会话由内核补成完整的（sessions.md 输出 32）。进程内按 id 串行 `open`，并发首次到达只建一次（验收：同一键并发 20 次得到同一个 id）。
- **代次**：`<状态根>/agent/external/generations.json`（`{<键的哈希>: 代次}`，加锁替换，只在加代次时写，没有记录是 0）。`fresh` 就是代次加 1。不再有草稿 2 的会话登记表：会话由 id 找。
- 给了 `session`：须是 Profile 为 `nbook.agent.external` 的会话，否则 `not-external-session`。
- **后台会话下的行为**（处理 5，G10）：列表缺省不列（`list({background: true})` 能列出，`nbook session` 打印 id 与在 NeuroBook 里打开它的地址）；在界面里打开它照常能发话：外部 Profile 没有工具，提示词说明“这是外部 Agent 调用 NeuroBook 工具的记录，要继续请回到那个 Agent”，模型只能回答文字，不另加拦截；fork 出来的是前台会话、Profile 仍是外部的，`--session <它>` 照样被接受，调用记录不随 fork 复制（只复制日志）；换了 Profile 的，按键 `open` 时换代新建，`--session <它>` 得 `not-external-session`；归档的按键 `open` 时换代新建。
- **日志**：外部调用不写对话事件。外部会话的日志只有内核自己写的：会话头、第一批，打开时 Profile 内容变了补的 `profileChanged{code-updated}`。会话的“最后活动”不随外部调用变（已知限制）。

## 外部调用：`src/plugins/agent/backend/external/call.ts`

`call` 的步骤（决定 2 的 A）：

1. 设置 `nbook.agent/externalCalls` 为关时得 `external-disabled`（处理 15，G20；缺省开）。
2. 调用号：在途表里有同一个 `(会话, callId)` 的并入它；记录文件 `calls/<callId>.json` 已结算的，参数相同交回记下的结果，参数不同得 `call-id-conflict`；记录是“进行中”而在途表里没有（上次服务端在执行中退出）的得 `unknown-outcome`，不重做。
3. `hold(session)`，持有计数加 1。
4. 工具开放判据（只在服务端）：声明有 `external: true`，且没有 `invokes`、`foreground`、`finish`、`codeCallable: false`；不满足得 `not-external-tool`；有标记却不满足的记诊断 `external-unsupported`。
5. 取这个会话里这个工具的声明：`AgentTools` 新增公共方法 `declarationFor(id, session: BookSession): ToolDeclaration | undefined`，与 `forSession` 共用同一段单个工具的算法（`#declaration` 加 `book` 工具的 `requireBook`，G11），不再自己拼（处理 14(d)）。
6. `argumentProblems` 校验（`invalid-arguments`），`effectOf` 算这次的等级（`effect` 函数抛错按 `exec`），都是内核导出的同一份（G12，处理 14(b)）。
7. 判定出口 `admitExternal(call)`：第一版恒放行，记一条诊断；审批做时接这里。
8. 写记录文件“进行中”（下文），再 `execute`。声明 `concurrency: "exclusive"` 的工具在同一外部会话上经一条进程内队列串行，`shared` 的并行（处理 8(b)）。
9. 合成的 `ToolContext`（处理 14(c)，G13）：`signal` 接远程调用的取消；`callId` 与 `invocation` 都是客户端的调用号，于是 canon、剧情写入的幂等键 `agent:<会话>:<invocation>` 对同一调用号的重发天然去重；`sessionId`；`initial` 取会话的；`read` 是恒返回 `undefined` 的函数；`leafMoves` 为 0；没有 `ask`、`invoke`、`within`。
10. 结果经 `normalizeResult` 收成工具结果（抛错与返回不是工具结果都按工具失败、码 `tool-failed`）。编码后超过 512 KiB（链路单条上限 1 MiB，G16）时全文经 `services.artifacts.save` 存成产物，`text` 截到前 64 KiB 并带 `truncated: true` 与 `artifact` 地址，`details` 超限时去掉。图片写进 `tmp://` 交回路径（第一批工具没有图片）。
11. 结算记录文件、释放持有。

- **包装缓存**（处理 17(a)，G11）：进程内 `Map<会话, {holds, wrappers: Map<工具, 包装>}>`，包装经 `AgentTools.create(id, ToolSessionContext)` 建，`ToolSessionContext` 是 `{sessionId, profile: "nbook.agent.external", project, background: true}`。持有计数归 0 时立即 `dispose` 这个会话的全部包装（外部调用没有跨调用的状态，不留到 30 秒的空闲关闭）；提供方撤回时照常走包装自己的撤回与 5 秒宽限。
- **调用记录**（处理 10，G15）：`sessions://<会话>/home/external/calls/<callId>.json`，一次调用一个文件，经文件服务以 `expect: "absent"`、`createParents` 先建“进行中”`{at, client, tool, effect, args（截到 4 KiB）, argsHash, status: "running"}`，结算时以它为基线整文件替换成带 `status`、`code?`、`text`（截到 64 KiB）、`details?`（不超过 16 KiB 才记）、`truncated?`、`artifact?` 的结果；正文超过 64 KiB 的，结算时把全文存成产物、记下地址。同一调用号重发交回的是记录里的这份（正文可能比第一次交回的短，带产物地址），Spec 写明。并行的调用各写各的文件，没有追加。上限：一个会话超过 1000 个记录时，按 `at` 删掉最早的 100 个（删除同样经文件服务）。`external` 加进 `HOST_WRITTEN`（`host-written.ts:9`，名单唯一一份），补“Agent 写 `home/external/…` 与它的大小写、短名变体被拒”的测试。
- **来源**：沿用 `{kind: "agent", session: <外部会话>, entry: <调用号>}`（事实 17、21，G14）：`entry` 指向的是调用记录，不是日志条目；历史界面按 `entry` 找工具卡片会找不到，ADE 做 B 时一起处理。外部 Agent 自己的文件工具直接改的文件记为 `{kind: "external"}`，归属推断归 w00048（事实 41）。
- **不变量**：不改内核运行循环（只多三个导出）；同一工具的外部调用与模型调用走同一个包装与提供方。
- **已知缺口**（Work README 决定 9）：`tool call` 与作品管理的写入、外部 Agent 直接改文件、已有的 `plugin install` 与 `skill init`，都不经 NeuroBook 的审批；第三方插件写了 `external: true` 的工具缺省就开放，用户能用总开关关掉全部外部调用，不能逐个关（处理 15）。

## 命令行：`packages/neuro-book/src/cli/`

| 命令 | 要实例 | 对应 |
|---|---|---|
| `status` | 否 | `hello`；结果 `{ok, running, instance?, project?}` |
| `project list`、`project info <引用>` | 是 | 工具 `nbook.projects.list`、`info`（分文件 projects） |
| `project create <书名> [--parent --description --color]`、`project add <目录>` | 是 | 工具 `create`、`add` |
| `project check [<引用或目录>] [--fix]` | `check` 不要；`--fix` 要 | 工具 `check`、`fix`；离线时进程内跑 |
| `tool list [--group <组>]`、`tool describe <工具>` | 是 | `tools`；列出读写与所属插件 |
| `tool call <工具> [<JSON>] [--args-file <文件或 ->] [--call-id <UUID>] [--timeout <秒>]` | 是 | `call` |
| `session [--new]` | 是 | `open` |
| `context`、`path <地址>`、`docs [<地址>]` | 是 | `context`、`resolve`、`nbook.files/schemes` 读 `docs://` |
| `integrate <claude\|codex> [--dir <目录>] [--force]` | 否 | 下文 Skill |
| `service install\|uninstall\|status` | 否 | 分文件 service |

- 要实例的命令共用 `--project`、`--session <id>`（或 `NBOOK_SESSION`）、`--client <名>`（或 `NBOOK_CLIENT`；都没有时按已知环境变量认 Claude Code、Codex，认不出记 `shell`，S3 实测各客户端设哪些变量）。
- 工具名：完整 id、交给服务商的名字（`canon_read`）或对象方法 `canon.<方法>` 都认，`list` 显示最短的那个。
- **调用号与重发**（处理 8）：没给 `--call-id` 时命令行生成一个。链路在结果前断开时，命令行重连一次、用同一个调用号重发；仍拿不到结果以 1 退出、码 `unknown-outcome`，说明里给出调用号：“用 `--call-id <它>` 重发会得到同一个结果，不会再执行一次”。`--timeout` 到点取消调用，写工具同样按 `unknown-outcome` 报并给出调用号；不给不设上限。
- 输出：文本模式标准输出是工具结果文字；`--json` 为 `{ok, tool, status, code?, text, details?, effect, truncated?, artifact?, callId, session, project, warnings?}`。工具失败以 1 退出、带工具的码（含 `invalid-arguments`）；参数不是合法 JSON、缺参数这类命令行用法错误以 2 退出、码 `usage`（G18，处理 17(b)）。
- 帮助与错误中文，结果对象只加字段（`runtime.cli` 边界与兼容）。

## Skill 与分发（S6）

- 位置：应用包里 `agent-skill/neuro-book/`（`SKILL.md`、`references/cli.md`），`scripts/pack-app.ts` 打进包。
- `nbook integrate claude` 装到 `~/.claude/skills/neuro-book`，`codex` 装到 `~/.agents/skills/neuro-book`，`--dir` 自定；规则与失败码照 nbstory 输出 16、17（事实 27）。代码：把 `packages/nb-story/src/cli/skill.ts` 里可共用的约 100 行（G5）复制成 `src/cli/skill-install.ts`，Skill 名改成参数；场景表放 `packages/neuro-book-test-support/src/skill-install-cases.ts`，nb-story 的 `skill.test.ts` 与应用的测试各对自己的实现跑一遍（主计划技术选型）。文件头写明“与 nb-story 的同名函数是两份，改一处另一处跟着改，场景表守住”。不叫 `skill install`：`nbook skill` 已是 NeuroBook 自己的 Skill（事实 12）。
- frontmatter 只写 `name`、`description`（事实 30、31）；不写 `allowed-tools`。`description` 写足触发词（处理 16(a)）：NeuroBook、nbook、小说、作品、设定、剧情、章节、写作工作区，以及“当前目录里有 `.nbook/`”；Codex 0.176 起初始清单不给描述（事实 31），验收手测清单加一条“Codex 在作品目录里新开会话，问‘改一下某个设定’时能找到并用上这份 Skill”。
- 正文要点：先 `nbook status`、`nbook context`；在作品目录里工作或写 `--project`；领域操作用 `tool list/describe/call`，写入前先读取拿版本；断线拿到 `unknown-outcome` 时用同一个 `--call-id` 重发；作品管理用 `nbook project …`；正文用自己的文件工具直接改，在内容文件夹、活页夹里增删文件后跑 `nbook project check`，有可修的再 `--fix`；地址对照与 `nbook path`；写入不经 NeuroBook 审批，改设定、建作品前按用户的意思确认；不替用户装插件；失败码与处理。工具清单不抄进 Skill，只举 `canon_read` 一例（测试 grep 守住）。

## MCP 插件的映射（以后的 Work，粗）

| MCP | 对应 |
|---|---|
| `tools/list` | `tools`：`name` 用最短名（事实 34），`inputSchema` 原样，`outputSchema` 取 `returns`，`annotations.readOnlyHint` 取 `effect === "read"` |
| `tools/call` | `call`：调用号由桥生成；`text` → `content` 文字，`details` → `structuredContent`，`status: "error"` → `isError: true` |
| 会话 | stdio 每个客户端一个进程，正好一个外部会话；HTTP 用 `open` 交回的会话 id 当显式句柄（事实 34） |
| 作品 | 启动参数或工作目录定，进程内不变 |

传输两种都能接同一合同：插件在 HTTP 端口挂 Streamable HTTP（要来源核对与鉴权，归 MCP 的 Work 与鉴权插件），或 `nbook mcp` 作 stdio 桥。stdio 桥由安装版 Bun 运行时同样登记在用（主计划第 7 节），Claude Code 开着时桌面更新推迟（待确认 1）。

## 不堵 ADE

ADE 时 NeuroBook 先 `open` 一个外部会话，把 `NBOOK_SESSION`、`NBOOK_PROJECT`、`NBOOK_CLIENT` 放进它拉起的外部 Agent 的环境；嵌入视图先按会话读 `external/calls/`。决定 2 的 B（内核加“宿主发起的工具调用”，进日志、出工具卡片、`eval` 能用）等 ADE 需要嵌入视图时一起设计，按深入审查。ADE 可以在 `admitExternal` 上接审批。`nbook.agent/external` 的合同不用改。
