---
schema: nbook.work/v1
workId: w00035-nbook-cli
issueId: null
status: done
updated: 2026-12-15
---

# nbook 命令行：作品管理、服务形态与给 Agent 用的子命令

## 目标

设计随应用发布的 nbook 命令行的整体形态：作品管理（nbook project）、前台启动与后台服务（nbook start、nbook serve、注册成系统服务的那一个）、t15 定的 nbook skill init，以及应用内与外部 Agent 怎样知道并使用它。来源：w00032 t16 讨论（2026-10-30）。

## 已定的事

### `nbook project`（[w00032 t16](../w00032-agent-integration/tasks/t16-command-bridge/README.md) 讨论，开发者 2026-10-30 确认）

1. 一个命令行同时给用户、应用内的 Agent 与外部 Agent（Claude Code、Codex 等）用；应用内的 Agent 也在 shell 里调用 `nbook`，不另做工具。（后半句被 2026-12-15 的 [t01 决定 1](tasks/t01-design/README.md) 取代：作品管理登记成 Agent 工具，内部 Agent 直接调工具，`nbook project` 是它的别名。）用途例子：用户让 Agent 新建一个作品；检查作品是否规范。
2. 第一批子命令：`list`、`info <短名或 id>`、`create <书名> [--parent --description --color]`（规则同书架页的新建，[`runtime.projects`](../../../docs/specs/runtime/projects.md) 输出 14）、`add <目录>`（登记已有目录）、`check [<短名、id 或目录>] [--fix]`。移出书架不进第一批。写操作要求应用在运行（登记表归服务端管；2026-12-15 改为认领套接字只用来找实例、调用走 RPC，见 [t01 决定 6](tasks/t01-design/README.md)），没运行时报 `no-instance` 并提示 `nbook start`；`check` 只读目录，可以离线。照 `nbook` 的全局 `--json` 输出结构化结果与失败码。
3. `check` 可扩展：`nbook.projects` 查身份文件与登记，文件夹类型查清单（XML 不合法、条目名、未列入项、缺失条目），剧情插件这类插件经贡献点登记自己的检查（例如活页夹章节与清单是否一致）；每条问题带码、路径、严重程度、能否自动修复；`--fix` 只做确定安全的修复，缺省只报告。
4. 项目模板（旧应用的 `--template`）先不做，等剧情插件定了默认布局再加。
5. 旧应用 `workspace node …` 那组（内容节点的新建、解析、按类型的 frontmatter schema）不搬：新应用的内容规范是文件夹类型，经文件服务的操作自动同步清单，外部增删造成的不同步由 `check --fix` 兜底。
6. 让 Agent 知道这个命令：~~内置 Profile 的提示词里一两句话提到它并指向 `docs://` 下的说明~~（前半随 [t01 决定 1](tasks/t01-design/README.md) 作废：内部 Agent 直接调工具，用法在工具说明里）；外部 Agent 另给一份 Skill（同 nb-story 的 `nbstory`）。第一版 Skill 只能由用户 `$` 触发（w00032 t15），不能只靠 Skill。

旧应用参照：`packages/neuro-book-legacy/server/workspace-files/workspace-command.ts`（`workspace project create/ensure/validate`、`workspace node new/state/parse/validate/schema`，输出 `nbook.workspace-cli/v1`）与 `assets/reference/agent/workspace-tool-use.md`。

### 其它来源

- `nbook skill init <id> [--yes]`：Skill 依赖的初始化，w00032 t15 已定。
- `nbook plugin` 里把单个 Skill 自动包成只含它的插件，供上架市场：[w00038](../w00038-plugin-distribution/README.md) 决定 10（w00032 t25，2026-10-30）。
- 现有命令行合同：[`runtime.cli`](../../../docs/specs/runtime/cli.md)（`nbook start` 前台运行、插件子命令离线写登记表）。

### 外部 Agent 操作 NeuroBook（开发者 2026-12-15 在 w00043 会话里定）

7. 目标：外部 Agent（Codex、Claude Code 等）能操作 NeuroBook，使用体验尽可能接近 NeuroBook 内部的 Agent。这是本 Work 的主线，作品管理那批子命令是其中一部分。
8. 路线分两步：先把 `nbook` 命令行做完整，并配一份 Skill 给外部 Agent 用；之后另做一个新插件，提供 MCP 服务端，外部 Agent 经 MCP 连上运行中的 NeuroBook。后者与 [w00036](../w00036-mcp/README.md)（NeuroBook 作为 MCP 客户端去连别的服务）方向相反，不并进那个 Work，开工时另建 Work。
9. 审批先不做：外部 Agent 经命令行或 MCP 发起的写入，第一版不过 NeuroBook 的审批，记为已知缺口（见下文“已知缺口”）。

### 后续方向（开发者 2026-12-15 提出，未建 Work）

- MCP 提供者：新插件把同一套 `external` 工具经 MCP 交给外部 Agent（开发者 2026-12-15 定的第二步），另建 Work。
- ADE 方向：NeuroBook 以无头模式调用外部 Agent，外部 Agent 作为一个视图嵌入 NeuroBook。开发者的理由：这样用的是用户自己在本机运行的 Codex、Gemini 等官方客户端，不违反它们订阅的服务条款。开工时另建 Work。

## 已知缺口

- 外部 Agent 的写入没有审批（决定 9）：不弹 NeuroBook 的审批卡，也不按用户在 NeuroBook 里设的审批规则判；只受外部 Agent 自己的审批约束。

## 要讨论的问题

（2026-12-15 已由 [t01 的计划](tasks/t01-design/plan.md) 与决定 1–6 回答，留作历程。）

- 服务形态：`nbook start`（前台，终端拥有服务的寿命）、`nbook serve` 与注册成系统服务的子命令各是什么、哪个负责注册系统服务；与桌面外壳的关系。
- 子命令连运行中实例的协议（认领套接字上的请求形状）、没有实例时的行为。
- 命令行与 `nbook.projects` 远程服务的对应，`check` 的贡献点形状。
- “接近内部 Agent 的体验”具体指什么：命令行是逐个功能写子命令，还是把内部 Agent 的工具清单（`agent.tools`）整体经命令行交出，让命令行、Skill 与以后的 MCP 共用同一套工具；外部调用的作品怎样指定（同没有所属书的会话，每次写 `project`，或启动时绑一本书）；外部调用的写入在历史里记成什么来源。

## Task

| Task | 内容 | 状态 |
|---|---|---|
| [t01](tasks/t01-design/README.md) | 设计：外部 Agent 经命令行、Skill 操作 NeuroBook 的计划（三轮设计审查后定稿） | 完成 |
| [t02](tasks/t02-external-agents-impl/README.md) | 实施：按 t01 的计划做 S1–S8 | 完成 |
