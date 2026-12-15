# 分文件：连接、外部会话、外部调用、命令行、Skill 与 MCP（主计划第 2 节）

切片 S1、S2、S3、S6 用。事实编号同主计划（事实 N、F N、G N、H N）。

## 连接实例：`packages/neuro-book/src/cli/instance.ts`

- `connect(stateRoot)`：`queryInstance` 在认领套接字上问 `hello`（决定 6）。`ready` 时连 `rpcUrl`；`starting` 等至多 60 秒（同 `start` 输出 7）；没有实例 `no-instance`（以 1 退出，提示 `nbook start` 或打开桌面版）；`stopping` 为 `instance-busy`；不应答 `instance-unresponsive`（提示“稍后重试，仍不行请用户看一下 NeuroBook”）。开发服务的实例照常连。
- 节点描述 `{id: 随机, kind: "tui", role: "client", project: null, client: "nbook-cli"}`，不带项目绑定：要作品的调用由服务端的服务自己取租约（同 `withBook`）。
- 版本：`hello.version` 与本命令不同时不拒绝，标准错误写一行警告，`--json` 的结果对象加 `warnings: [{code: "version-differs", running, installed}]`（F21）。调用得到 `version-changed` 或 `wire-version` 时以 1 退出、码 `instance-version-differs`（不用 `version-mismatch`，G18），提示用与实例同版本的 `nbook`。`restart` 的严格判断不变。
- 不自动拉起实例。

### 连接层失败到命令行码（审查第 2 轮第 11 条，H11）

| 远程结果 | 命令行码 | 提示 |
|---|---|---|
| `not-provided` | `agent-unavailable` | 这个实例上没有 Agent 插件（没装、停用，或以安全模式运行） |
| `unavailable`（含激活失败、正在停止） | `agent-unavailable` | 带原因；稍后重试 |
| `denied` | `denied` | 实例拒绝了这个客户端 |
| `version-changed` | `instance-version-differs` | 见上 |
| `provider-error` | `instance-error` | 请用户看一下 NeuroBook 的诊断 |
| 读与写的链路中断、`timeout`、`unknown-outcome` | 先按下文“重发”处理；仍失败为 `unknown-outcome` | 带调用号 |

都以 1 退出。

## 合同 `nbook.agent/external`：`src/plugins/agent/shared/external.ts`

版本 1，提供方 `server`，调用方 `tui`（MCP 插件开工时加 `server`）。每个方法声明 `effect`（G16）：

```ts
open({client: {name, version?}, cwd: string | null, project: string | null, session: string | null})   // write
  -> {session, project: {id, name, path} | null, created}
tools({session}) -> {items: [{id, name, plugin, description, parameters, returns?, effect, group?, book}]} // read
call({session, callId, tool, args})                                                                      // write
  -> {status: "ok" | "error", code?, text, details?, effect, truncated?, artifact?}
context({session}) -> {project, rules: [{address, path, exists, text?}], guide: {work, writing}}           // read
resolve({session, address}) -> {path}                                                                    // read
```

`effect` 在 `tools` 里是声明的固定值或 `"varies"`，在 `call` 的结果里是这次按参数算出的值。草稿 3 的 `fresh` 删掉（理由见“外部会话”末条）。

## 外部会话：`src/plugins/agent/backend/external/sessions.ts`

照 bot 主对话的建法（`bots/main-conversation.md` 输出 1–3）：会话有归属，没有代次。

- **键**：`project` 不为空时是（客户端名、作品 id），在作品里 `cd` 进子目录仍是同一个会话；为空时是（客户端名、工作目录）。工作目录取 `realpath.native`，Windows 上再转小写（推断，Windows 验收核对）。认不出的客户端都记 `shell`，共用一个会话，写进 Spec。
- **id 与归属**：`h = sha256(JSON.stringify([客户端名, "project" | "cwd", 作品 id 或工作目录]))` 的前 16 位十六进制（JSON 数组编码，`a|b`+`c` 与 `a`+`b|c` 不撞，审查第 2 轮第 2 条）。会话 id 与 `owner.id` 都是 `external-<h>`，`owner.plugin` 是 `nbook.agent`：`nbook.agent` 自己建，不经门面（H1），id 合规（G22、H1）。
- **`open`**：以这个 id 建会话（Profile `nbook.agent.external`、`owner`、`initial: {client, cwd}`、`project`），不带 `background`。得 `session-exists` 时读会话头（不打开）：`owner` 是同一个就复用；不是得 `not-external-session`（同 id 却不归它，实际只会是有人手造的目录）。并发首次到达的几次由内核的 `session-exists` 定胜负，输的那几次读会话头后复用，不需要进程内的锁（同 bot 主对话的 `ensureMain`）。只有会话头的旧会话由内核按同参数补成完整的（sessions.md 输出 32）；参数不同得 `session-incomplete`，原样交回。
- **给了 `session`**（`--session`、`NBOOK_SESSION`）：读会话头，`owner.plugin` 是 `nbook.agent` 且 `owner.id` 以 `external-` 开头才接受，否则 `not-external-session`。
- **归属带来的行为**（H2、H3）：列表与“开着的对话”不列；归档、换 Profile、回退、切分支一律 `owned-session`，所以“换过 Profile”“已归档”两种情形不会出现，代次整套不要；无人值守，去掉 `foreground` 工具（本来也不开放）。`nbook session` 打印会话 id 与在 NeuroBook 里打开它的地址：按有归属的会话在消息视图里打开（bot 档：能读、能发话，不能改写历史）。外部 Profile 没有工具，提示词说明“这是外部 Agent 调用 NeuroBook 工具时用的会话，要继续请回到那个 Agent”，模型只能回答文字。fork 出来的会话没有归属，`--session <它>` 得 `not-external-session`。
- **日志**：外部调用不写对话事件，日志只有内核自己写的（会话头、第一批、Profile 内容变了补的 `profileChanged{code-updated}`）。“最后活动”不随外部调用变（已知限制）。
- **不做 `fresh`、`session --new`**：外部会话不带对话，“换一个干净的会话”只换来源里的会话 id，没有用处；ADE 要几个会话时由 NeuroBook 在进程内按自己的键建，不经这个合同。
- **回收**（审查第 2 轮第 11 条，H4）：每个（客户端、作品或工作目录）留一个会话目录，有归属所以不能归档，也不在列表里。不另加入口，写进已知限制：随以后会话目录的通用清理一起处理（在 docs/specs 下没搜到现成的清理）。

## 外部调用：`src/plugins/agent/backend/external/call.ts`

`call` 的步骤（决定 2 的 A）。服务端不存调用结果、不按调用号去重：去重交给写入层（H5、H8）。

1. 设置 `nbook.agent/externalCalls` 为关时得 `external-disabled`（G20，缺省开）。
2. 校验 `callId`：`^[A-Za-z0-9_-]{8,64}$`，不符得 `invalid-call-id`（命令行先按同一规则判，用法错误以 2 退出）。`invocation` 取 `<外部会话 id>:<callId>`：内核规定 `invocation` 全局唯一（harness/runtime.md 输出 87），加会话前缀后两个会话用同一个调用号也不撞。
3. 取包装（下文“包装缓存”），持有计数加 1。
4. 开放判据（只在服务端）：声明有 `external: true`，且没有 `invokes`、`foreground`、`finish`、`codeCallable: false`；不满足得 `not-external-tool`；有标记却不满足的记诊断 `external-unsupported`。
5. 取这个会话里这个工具的声明：`AgentTools` 新增公共方法 `declarationFor(id, session: BookSession)`，与 `forSession` 共用单个工具的算法（`#declaration` 加 `book` 工具的 `requireBook`，G11）。
6. `argumentProblems` 校验（`invalid-arguments`），`effectOf` 算这次的等级（`effect` 函数抛错按 `exec`），都是内核导出的同一份（G12）。
7. 判定出口 `admitExternal(call)`：第一版恒放行；审批做时接这里。
8. **并发**（第 2 轮第 6 条，选“照内核的读写锁语义”）：每个外部会话一把 `NestedLock`（内核私有类，H7，经 `./kernel/helpers` 导出，与上面三个函数一起），`shared` 持读、`exclusive` 持写，先到先排、排在 `exclusive` 后面的 `shared` 不插队，排队时被取消的当场出队；没声明 `concurrency` 的按 `exclusive`（tools.ts:282）。否决“把 exclusive 的工具排除出第一批”：canon 与剧情的写工具全是 `exclusive`（H6），排掉就没有写工具了。
9. 合成的 `ToolContext`（G13）：`signal` 接远程调用的取消；`callId` 是客户端的调用号，`invocation` 见第 2 步；`sessionId`；`initial` 取会话的；`read` 是恒返回 `undefined` 的函数；`leafMoves` 为 0；没有 `ask`、`invoke`、`within`。
10. 结果经 `normalizeResult` 收成工具结果（抛错与返回不是工具结果都按 `tool-failed`）。编码后超过 512 KiB（链路单条上限 1 MiB，G16）时全文经 `services.artifacts.save` 存成产物，`text` 截到前 64 KiB 并带 `truncated: true` 与 `artifact` 地址，`details` 超限时去掉。
11. 释放锁与持有。

- **重发为什么安全**（第 2 轮第 3–5 条的核实结论：是）：第一批写工具在写入层都不会因同一请求再做一次而重复写入。canon 的 `canon_write`、对象方法 `edit`、`revert`、`writeChanges`、`writeDecisions` 与剧情的 `writeGoal`、`writeForeshadow`、`writeSecret` 的请求 id 都是 `agent:<会话>:<invocation>`，世界按它只发布一次，重发得第一次的结果（`repeated`），内容不同得 `request-id-reused`（H5）；`nbook.projects` 的 `add` 按真实路径幂等，`create` 排他建目录、重发得 `exists`（H8），`fix` 修完再跑只剩修不了的项。所以同一调用号重发不重复写入，交回的可能是第一次的结果，也可能是说明“已经做过”的失败（`exists`、`request-id-reused`），Skill 写明遇到这两种先读回。同一调用号的两次同时在途时，写工具都是 `exclusive`，第二次在锁上排到第一次结束之后，再由写入层去重；`shared` 的写工具没有这层保护，第一批没有（H6）。读工具重发就是重做。
- **`external` 的声明义务**：Spec 写明，给可能写入的工具（`effect` 不恒为 `read`）标 `external: true`，就承诺同一 `invocation` 再执行一次不重复写入。第三方工具不守的，重发可能写两次，记已知限制（同审批缺口）。
- **包装缓存**（G11）：进程内 `Map<会话, {holds, wrappers}>`，包装经 `AgentTools.create(id, ToolSessionContext)` 建，`ToolSessionContext` 是 `{sessionId, profile: "nbook.agent.external", project, owner}`。持有计数归 0 时立即 `dispose` 这个会话的全部包装；提供方撤回时照常走包装自己的撤回与 5 秒宽限。
- **不做调用记录**（第 2 轮第 3–5 条的二选一，选“整个不做”）：记录只剩排障一个用途，而它要一个宿主写的子目录（`HOST_WRITTEN` 加名、大小写与短名变体的保护）、条数上限、每次调用两次文件事件、产物回收，排障的价值抵不上；写入的来路已在世界的修订与文件历史里（来源带外部会话，见下）。排障靠服务端诊断：`admitExternal` 放行写调用时记一条 `external-call`（会话、工具、调用号、状态与码，不记参数与结果）。
- **来源**：沿用 `{kind: "agent", session: <外部会话>, entry: <调用号>}`（事实 17、21，G14）：`entry` 没有对应的日志条目，历史界面找不到工具卡片，ADE 做 B 时一起处理。外部 Agent 自己的文件工具直接改的文件记为 `{kind: "external"}`，归属推断归 w00048（事实 41）。
- **不变量**：不改内核运行循环（只多四个导出）；同一工具的外部调用与模型调用走同一个包装与提供方。
- **已知缺口**（Work README 决定 9）：`tool call` 与作品管理的写入、外部 Agent 直接改文件、已有的 `plugin install` 与 `skill init`，都不经 NeuroBook 的审批，也不按用户在 NeuroBook 里设的审批规则判；第三方插件写了 `external: true` 的工具缺省就开放，用户只能用总开关关掉全部外部调用。

## 命令行：`packages/neuro-book/src/cli/`

| 命令 | 要实例 | 对应 |
|---|---|---|
| `status` | 否 | `hello`；结果 `{ok, running, instance?, project?}` |
| `project list`、`project info <引用或目录>` | 是 | 工具 `nbook.projects.list`、`info`（分文件 projects） |
| `project create <书名> [--parent --description --color]`、`project add <目录>` | 是 | 工具 `create`、`add` |
| `project check [<引用或目录>] [--fix]` | `check` 不要；`--fix` 要 | 工具 `check`、`fix`；离线或未登记时进程内跑 |
| `tool list [--group <组>]`、`tool describe <工具>` | 是 | `tools`；列出读写与所属插件 |
| `tool call <工具> [<JSON>] [--args-file <文件或 ->] [--call-id <号>] [--timeout <秒>]` | 是 | `call` |
| `session` | 是 | `open`；打印会话 id 与打开它的地址 |
| `context`、`path <地址>`、`docs [<地址>]` | 是 | `context`、`resolve`、`nbook.files/schemes` 读 `docs://` |
| `integrate <claude\|codex> [--dir <目录>] [--force]` | 否 | 下文 Skill |
| `service install\|uninstall\|status` | 否 | 分文件 service |

- 要实例的命令共用 `--project`、`--session <id>`（或 `NBOOK_SESSION`）、`--client <名>`（或 `NBOOK_CLIENT`；都没有时按已知环境变量认 Claude Code、Codex，认不出记 `shell`，S3 实测各客户端设哪些变量）。
- 工具名：完整 id、交给服务商的名字（`canon_read`）或对象方法 `canon.<方法>` 都认，`list` 显示最短的那个。
- **参数**（审查第 2 轮第 9 条）：`<JSON>`、`--args-file <文件>` 或 `--args-file -`（从标准输入读）。JSON 解析失败以 2 退出、码 `usage`；内容形如 `{key:`（引号被吞掉）时提示“PowerShell 或 cmd 吞掉了引号，改用 `--args-file -` 从标准输入传参数”。`tool describe` 的示例直接写成 `--args-file -` 的形式。
- **调用号与重发**：没给 `--call-id` 时命令行生成一个（UUID）。链路在结果前断开、或得到 `unknown-outcome`、`timeout` 时，命令行重连一次、用同一个调用号重发（读写都这样：写入层去重，读重做）；仍拿不到结果以 1 退出、码 `unknown-outcome`，说明里给出调用号：“先读回确认；要再试就用 `--call-id <它>`，不会重复写入”。`--timeout` 到点取消调用，按 `unknown-outcome` 报并给出调用号；不给不设上限。
- 输出：文本模式标准输出是工具结果文字；`--json` 为 `{ok, tool, status, code?, text, details?, effect, truncated?, artifact?, callId, session, project, warnings?}`。工具失败以 1 退出、带工具的码（含 `invalid-arguments`、`project-required`、`project-not-found`）；命令行用法错误以 2 退出、码 `usage`（G18）。
- 帮助与错误中文，结果对象只加字段（`runtime.cli` 边界与兼容）。

## Skill 与分发（S6）

- 位置：应用包里 `agent-skill/neuro-book/`（`SKILL.md`、`references/cli.md`），`scripts/pack-app.ts` 打进包。
- `nbook integrate claude` 装到 `~/.claude/skills/neuro-book`，`codex` 装到 `~/.agents/skills/neuro-book`，`--dir` 自定；规则与失败码照 nbstory 输出 16、17（事实 27）。代码：把 `packages/nb-story/src/cli/skill.ts` 里可共用的约 100 行（G5）复制成 `src/cli/skill-install.ts`，Skill 名改成参数；场景表放 `packages/neuro-book-test-support/src/skill-install-cases.ts`，两边的测试各对自己的实现跑一遍。文件头写明“与 nb-story 的同名函数是两份，改一处另一处跟着改，场景表守住”。不叫 `skill install`：`nbook skill` 已是 NeuroBook 自己的 Skill（事实 12）。
- frontmatter 只写 `name`、`description`（事实 30、31）。`description` 写足触发词：NeuroBook、nbook、小说、作品、设定、剧情、章节、写作工作区，以及“当前目录里有 `.nbook/`”；验收手测清单加“Codex 在作品目录里新开会话，问‘改一下某个设定’时能找到并用上这份 Skill”。
- 正文要点：先 `nbook status`、`nbook context`；在作品目录里工作或写 `--project`；领域操作用 `tool list/describe/call`，写入前先读取拿版本；**参数一律用 `--args-file -` 从标准输入传**（Windows 上 PowerShell 会吞掉 JSON 里的引号，两行例子）；得到 `unknown-outcome`、`exists`、`request-id-reused` 时先读回再决定，要重试就带同一个 `--call-id`；得到 `desktop-updating` 时稍后重试；作品管理用 `nbook project …`；正文用自己的文件工具直接改，在内容文件夹、活页夹里增删文件后跑 `nbook project check`，有可修的再 `--fix`；地址对照与 `nbook path`；写入不经 NeuroBook 审批，改设定、建作品前按用户的意思确认；不替用户装插件；失败码与处理。工具清单不抄进 Skill，只举 `canon_read` 一例（测试 grep 守住）。

## MCP 插件的映射（以后的 Work，粗）

| MCP | 对应 |
|---|---|
| `tools/list` | `tools`：`name` 用最短名（事实 34），`inputSchema` 原样，`outputSchema` 取 `returns`，`annotations.readOnlyHint` 取 `effect === "read"` |
| `tools/call` | `call`：调用号由桥生成，重发规则同命令行；`text` → `content` 文字，`details` → `structuredContent`，`status: "error"` → `isError: true` |
| 会话 | stdio 每个客户端一个进程，正好一个外部会话；HTTP 用 `open` 交回的会话 id 当显式句柄（事实 34） |
| 作品 | 启动参数或工作目录定，进程内不变 |

传输两种都能接同一合同：插件在 HTTP 端口挂 Streamable HTTP（来源核对与鉴权归 MCP 的 Work 与鉴权插件），或 `nbook mcp` 作 stdio 桥。stdio 桥由安装版 Bun 运行时同样登记在用（主计划第 7 节）。

## 不堵 ADE

ADE 时 NeuroBook 在进程内建外部会话（键由它定），把 `NBOOK_SESSION`、`NBOOK_PROJECT`、`NBOOK_CLIENT` 放进它拉起的外部 Agent 的环境。决定 2 的 B（内核加“宿主发起的工具调用”，进日志、出工具卡片、`eval` 能用）等 ADE 需要嵌入视图时一起设计，按深入审查；那时调用的记录由内核日志承担，不回头补调用记录。ADE 可以在 `admitExternal` 上接审批。`nbook.agent/external` 的合同不用改。
