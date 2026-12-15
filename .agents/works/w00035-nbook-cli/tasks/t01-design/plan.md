---
schema: nbook.plan/v1
task: w00035 t01-design
status: accepted
updated: 2026-12-15
---

# 计划草稿 5：外部 Agent 经 nbook 操作 NeuroBook

定稿（草稿 5，按设计审查第 3 轮处理修订；主会话把三个工具执行函数改为由 nb-harness 公开、不在应用里另写；开发者 2026-12-15 答“直接开工”）（[报告](evidences/design-review-3.txt)、[处理](evidences/design-review-3-disposition.txt)，下文“第 3 轮第 N 条”）。更早的审查：第 2 轮（[报告](evidences/design-review-2.txt)、[处理](evidences/design-review-2-disposition.txt)，“第 2 轮第 N 条”）、第 1 轮（[处理](evidences/design-review-1-disposition.txt)，“处理 N”）。核实过的事实：[plan1-facts](evidences/plan1-facts.txt)（“事实 N”）、[plan2-facts](evidences/plan2-facts.txt)（“F N”）、[plan3-facts](evidences/plan3-facts.txt)（“G N”）、[plan4-facts](evidences/plan4-facts.txt)（“H N”）；这一稿新核对的行号直接写在分文件里。细节在四份分文件里，派子代理时给正文加它那一片的分文件。

## 术语

| 词 | 意思 |
|---|---|
| 外部 Agent | 用户在本机跑的 Claude Code、Codex 一类客户端，经 shell 调 `nbook` |
| 实例 | 状态根上已认领、在跑的服务端（桌面版、`nbook start`、开发服务起的都算） |
| 外部会话 | 服务端给外部 Agent 建的有归属的会话（`owner` 是 `{plugin: "nbook.agent", id: external-<键的哈希>}`，隐藏的内置 Profile `nbook.agent.external`，没有工具），只给工具一个会话身份 |
| 外部调用 | `nbook tool call` 或别名让服务端在外部会话的上下文里执行一个 `agent.tools` 工具，不经模型、不经内核运行循环 |
| 开放的工具 | 声明写了 `external: true`、且不依赖内核运行时上下文的工具 |
| 作品管理工具 | `nbook.projects` 贡献的 `nbook.projects.list/info/create/add/check/fix` |
| 调用号 | 客户端给每次外部调用生成的 id（`callId`）；服务端拼上会话 id 当 `invocation`，写入层据此去重，服务端不存结果 |

## Context

- 目标（Work README 已定的事 7–9）：外部 Agent 的体验尽量接近内部 Agent；先把 `nbook` 做完整并配 Skill，之后另做 MCP 服务端插件；审批第一版不做。
- 开发者 2026-12-15 的决定 1–6 见 [Task README](README.md)。决定 2 的“调用记录”与决定 4 的令牌已改，见末尾“待开发者知悉”；PATH 只做 Windows、终端里的 `nbook` 也落在外部会话上，按主会话推荐写进。
- 现状：`nbook` 只有 `start`、`plugin …`、`restart`、`skill init`（事实 1、2、12）；内核没有宿主直接执行工具的入口（事实 15），`nbook.agent` 的工具包装能在任意 `ToolSessionContext` 下执行（事实 37，H16）。不改内核的行为；nb-harness 只多一个入口 `./kernel/tool-call`（三个工具执行函数从 `run/tools.ts` 原样搬出并公开，内核与外部调用共用）。
- 约束：只做设计；不设计审批；不堵 ADE。

## 技术选型

| 问题 | 选用 | 理由；否决 |
|---|---|---|
| 连实例 | 认领套接字 `hello` 找实例，调用走内核 RPC，命令行当 tui 客户端 | 决定 6；否决在认领套接字上加调用：处理器只能同步应答、客户端缺省等 3 秒（事实 35） |
| RPC 链路 | nb-host `createSocketLink` 加 nb-runtime 客户端节点 | 与浏览器同一套（事实 46，S1 先核对 Bun 下可用） |
| 参数校验、读写等级、结果归一、会话锁 | 前三个由 nb-harness 公开：把 `run/tools.ts` 里的 `argumentProblems`、`effectOf`、`normalizeResult` 搬进新模块 `kernel/tool-call.ts`，内核循环改为从它导入，经新入口 `@notnotype/nb-harness/kernel/tool-call` 交出（公开名 `toolArgumentProblems`、`toolEffect`、`normalizeToolResult`）；会话锁由 nbook.agent 自己写读写锁 | 在应用里抄一份（同一件事两份实现，靠对照测试守一致，主会话否决）；放进 `./kernel/helpers`（定位是只用公开接口写成的 helper，第 3 轮第 4 条）；导出 `NestedLock`（只属于嵌套调用，不是会话级的锁） |
| 外部会话的复用 | 以键算出的 id 加 `owner` 建；`open` 在进程内按 id 单飞，`session-busy` 退避后读会话头 | 内核对并发建会话的输家给 `session-busy`，bot 主对话靠串行才成立（第 3 轮第 1 条）；否决代次（第 2 轮第 1、2 条） |
| Skill 安装 | 复制 nbstory 的安装函数（约 100 行，G5）进应用，两边的测试跑同一份场景表（G7） | 新小包要随 nb-story 发布到 npm，已发布包名单再加一个（G6）；依赖 nb-story 会多装 openai、clack 等整包（事实 48） |
| 系统服务 | 直接写 systemd 用户单元 | 一个文件；否决跨平台服务库 |
| 改 Windows 用户 PATH | TS 纯函数算新值；固定 PowerShell 脚本只做读、比较后写、广播 | 否决 `setx`（截断 1024 字符、展开 `%VAR%`，F12）、.NET `SetEnvironmentVariable`（把 `REG_EXPAND_SZ` 改成 `REG_SZ`，F14） |
| 终端里的 nbook 与桌面更新 | `nbook` 在 `nbook-cli-use.lock` 与 `nbook-install.lock` 上各取共享锁 | 后一把挡换上（G1–G3），前一把让壳认出原因并通知（第 2 轮第 7 条）；否决复制 bun.exe |

## 关键设计

### 1. 体验由什么构成

| 部分 | 内部 Agent | 外部 Agent 怎么拿到 | 给不了或不给 |
|---|---|---|---|
| 领域工具（设定、剧情） | `agent.tools` | `nbook tool list/describe/call`，同一份声明与实现 | — |
| 作品管理 | `nbook.projects` 的工具 | 同一批工具，`nbook project …` 是别名，内外一份 | 写入的三个只进主创的 `optional` |
| 文件读写、搜索、shell | 内置工具 | 外部 Agent 自己的，直接改作品目录；写入来源是 `{kind: "external"}` | 不开放：重复，且 shell 是执行档 |
| eval 与全局对象 `canon` | CodeAct | 对象方法逐个作为工具（`canon.<方法>`）；批量时自己写 shell 循环 | eval：要内核的嵌套调用（`invoke`） |
| 地址方案 | 单数地址 `project://` 等 | 结果文字照原样带地址；`nbook path <地址>` 换成真实路径；`nbook context` 写明对照 | — |
| 提示词 | 主创的 WORK、WRITING 常量（事实 42） | `nbook context` 打印同两个常量，Skill 让 Agent 先跑它 | 身份与语气（各客户端自己的） |
| 规则文件 | `user://AGENTS.md`、`project://AGENTS.md` | 书的那份：在作品目录里启动时自己读（事实 32）；用户的那份：`nbook context` 给路径与内容 | — |
| 文档 | `docs://` | `nbook docs [地址]` | — |
| 子代理、模式、提问、待办、记忆、页面引导 | 内置工具与扩展 | 用外部 Agent 自己的 | 不给（页面引导要窗口，留给 ADE） |
| 审批 | 审批钩子 | 外部 Agent 自己的权限提示 | 已知缺口 |

### 2. 连接、外部会话与外部调用 → [plan/external.md](plan/external.md)

- `src/cli/instance.ts` 按决定 6 找实例；连接层的每种失败映射到一个命令行码（第 2 轮第 11 条，H11）。
- 新远程合同 `nbook.agent/external`（`open`、`tools`、`call`、`context`、`resolve`），方法各自声明读写。
- **外部会话**：键是（客户端、作品）或（客户端、工作目录），JSON 数组编码后取哈希；会话 id 与 `owner.id` 都是 `external-<哈希>`。Profile 声明 `defaultTools: false`、工具为空（第 3 轮第 3 条）。**`open` 在进程内按会话 id 单飞**，`session-busy` 退避后读会话头复用（第 3 轮第 1 条）；**四个方法每次都先读会话头校验归属**，不是外部会话得 `not-external-session`，`project`、`owner` 取自会话头（第 3 轮第 2 条）。有归属的会话不进列表、不能归档或换 Profile（H2）。回收记已知限制（H4）。`nbook session` 只打印会话 id、作品与是否新建（第 3 轮第 9 条）。
- **外部调用**：调用号按固定字符集与长度校验（`invalid-call-id`），`invocation` 取 `<会话>:<调用号>`；校验、等级、结果归一由 nbook.agent 自己的函数做；**每个外部会话一把自写的读写锁**，`shared` 持读、`exclusive` 持写，取消用自己的错误类型，只管外部路径内部串行（第 3 轮第 4 条）；结果超限存产物。服务端不存结果：重发时写入层去重（canon、剧情按 `agent:<会话>:<invocation>` 的请求 id，H5；`add` 按路径、`create` 得 `exists`，H8）。Spec 给 `external: true` 的写工具定一条声明义务：同一 `invocation` 再执行不重复写入。
- **重发**：自动重发只用于链路意外中断与通道的 `timeout`；`--timeout` 取消的写调用一律 `unknown-outcome`、不重发，Skill 写“先读回”（第 3 轮第 6 条）。
- **不做调用记录**：排障靠服务端诊断 `external-call`（不记参数与结果）；理由见分文件。
- `nbook.agent` 设置“允许外部 Agent 调用”（缺省开，关了得 `external-disabled`），`tools` 带所属插件。工具包装按会话的持有计数缓存，持有全部释放即 `dispose`。

### 3. 作品管理工具与检查 → [plan/projects.md](plan/projects.md)

- 声明与实现在 `nbook.projects`（F1–F4）。六个工具都 `external: true`；只读的 `list`、`info`、`check` 写 `defaultForAll`，写入的 `create`、`add`、`fix` 只进主创的 `optional`（G17）；都交 `subjects`。
- **`project` 参数由服务端解析**（第 2 轮第 8 条）：接引用或绝对路径，纯函数 `findProject` 按登记时的真实路径逐字比（H17），作品里的子目录就是整本书；命令行离线时只读打开登记表、用同一个函数（H10）。工具得 `project-not-found` 而参数是目录时，命令行改走进程内检查这个目录。
- `check` 只读、按磁盘读，在线与离线一份实现；`fix` 只在线、只对已登记的作品，经工具收到的 `services.resources.call(ctx)` 按会话写（G14）。
- `nbook project …` 是别名，经第 2 节的 `call` 调。

### 4. 内置 Agent

内部 Agent 直接拿到作品管理工具，不经 shell 调 `nbook`；主创另有写入的三个（`optional`），写入走内部审批。内置 Agent 的 shell PATH、主创提示词加一句 `nbook`、`docs://agent/nbook.md` 都不做；Work README 决定 6 的前半因此作废，由主会话标注。

### 5. 作品怎么指定

`--project` → `NBOOK_PROJECT` → 从当前目录往上找 `.nbook/project.json`（已登记才用）→ 没有。作品管理工具不用 `book` 标记，命令行按同一顺序补 `project`。

### 6. 服务形态 → [plan/service.md](plan/service.md)

`start` 不变；不加 `serve`（系统服务直接跑 `nbook start --no-open`）；`service install|uninstall|status`（先 Linux），单元加启动次数上限，`status` 核对 `ExecStart` 指向的文件还在；环境变量不搬，写进已知限制并在 `install` 的输出里提示（处理 13）；加 `status`。

### 7. 桌面版把 nbook 放上 PATH → [plan/desktop-path.md](plan/desktop-path.md)

照桌面快捷方式（输出 33）。配置项 `terminalCommand` 缺省关、向导里初值开（见“待开发者知悉”）。只对正式标识、安装版、缺省状态根生效。

- **桌面更新**（第 2 轮第 7 条）：`nbook` 另在 `nbook-cli-use.lock` 上取共享锁；壳取安装独占失败后对它试一次独占，认出“终端里的 nbook 在用”时不换并通知（与输出 6 对齐，H12）；取锁抛错时 `nbook` 照常运行并警告（H15）；**任何一把锁得 null 按“壳正在换上”处理**，放掉已取到的、以 `desktop-updating` 退出（第 3 轮第 5 条）。
- PowerShell 指定 UTF-8 输出并去掉 BOM（H13）；`nbook.cmd` 用 CRLF；写 `Path` 失败发一条工作台通知（第 2 轮第 10 条）。

## Spec 与文档改动

- `runtime.cli`：子命令表（`status`、`project …`、`tool …`、`session`、`context`、`path`、`docs`、`integrate`、`service …`）、“不承诺”删掉作品管理与状态、连接与版本警告、`--args-file -`、失败码与警告码（清单在分文件 external“失败码”，含 `session-busy`）。
- 新 `docs/specs/agent/external.md`（`agent.external`，登记进注册表）：外部会话的键、id、归属与没有工具的 Profile；单飞的并发 `open`；每次调用的归属校验；回收的已知限制；合同 `nbook.agent/external` 与读写分类；调用号与 `invocation`；会话锁的并发合同（自己写全，不引 harness 输出 98）；开放的判据与声明义务；设置开关；来源；结果上限；诊断；已知缺口。
- `agent.sessions`：:18 “只有浏览器能经远程服务调用”改为列出 `nbook.agent/external` 的 tui 调用方；输出 23 补一句“`nbook.agent` 自己建的外部会话归属 `nbook.agent`”。`agent.contributions` 输出 30 声明字段 `external` 与声明义务。`agent.builtin-profiles`：外部 Profile、主创的 `optional` 加三个作品管理写工具。设置项 `nbook.agent/externalCalls` 与 `modeWriteAction` 同处登记，文案键中英两份。
- `runtime.projects`：作品管理工具、`project` 参数的解析、`check` 合同、贡献点 `projects.checks`、离线路径；输出 1 补“登记即把目录交给 Agent 的文件工具”。`workspace.folder-kinds`：清单检查项。`canon.agent-tools` 与剧情工具的 Spec：哪些开放给外部。
- `harness.runtime`（或 nb-harness 的入口说明）：新入口 `./kernel/tool-call` 的三个函数，行为引工具执行的现有输出条目，不复述。
- `runtime.server-host` :191 已知限制补一句：外部调用合同同样对本机进程开放，防护随鉴权插件。
- `runtime.desktop-shell`、`runtime.desktop-update`（归 w00046，开工前在 w00046 README 记一行）：见分文件 desktop-path 的“Spec”。
- 文档：随包 Skill（`agent-skill/neuro-book/`）。不改 `agent.resources` 的宿主写子目录（不加 `external/`）。

## 切片

| 片 | 内容 | 节 | 自跑验证 |
|---|---|---|---|
| S1 | 连接底座、`status`、版本警告与连接层失败映射；先核对 `createSocketLink` 在 Bun 下可用 | 2 | `bun test src/cli` |
| S2 | 外部会话（`owner`、外部 Profile、单飞 `open`、归属校验）与外部调用（nb-harness 搬出并公开三个工具执行函数、自写的会话读写锁）、`external` 字段与设置、`AgentTools.declarationFor`、canon 与剧情的第一批标记 | 2 | agent 插件测试（真实服务端内核与真实 canon、剧情工具） |
| S3 | `tool`、`session`、`context`、`path`、`docs`、重发；量一次调用的耗时 | 2、5 | `bun test src/cli` |
| S4 | 作品管理工具 `list/info/create/add`、`findProject` 与 `nbook project` 别名 | 3、5 | projects 插件测试、`cli.test.ts` |
| S5 | 检查：贡献点、两项内置检查、`check`/`fix`、离线路径 | 3 | projects、files 插件测试、`cli.test.ts` |
| S6 | 应用里的 Skill 安装、共用场景表、随包 Skill、`integrate` | 2 | `src/cli` 与 nb-story 的 Skill 安装测试、`pack-app.test.ts` |
| S7 | 桌面版把 `nbook` 放上 PATH（Windows）、命令行的两把锁、壳认出原因并通知 | 7 | 核心与 `Path` 编辑的单测、取锁与 `applyAtStartup` 的测试、向导 dom 测试、`desktop-first-run` e2e；Windows 真机交开发者 |
| S8 | `service`（Linux） | 6 | 单元文件内容的单测、真实 `systemctl --user` 手动核对 |

每片一个提交。S2 碰会话与工具执行、S7 碰桌面更新的跨进程时序：快速审查。S7 的壳与注册表部分快速审查、向导那一行与通知文字走前端审查。

## 验收映射

新条目写进 Spec 后填编号；先按场景（S2、S3 的逐条用例在分文件 external“测试”）：

- S1：连接、`no-instance`、版本警告、连接层失败映射（`cli.test.ts` 真实进程，含停用 `nbook.agent` 的实例）。
- S2（真实 canon、剧情工具）：并发 20 次 `open` 按码断言；四个方法传非外部会话 id 得 `not-external-session`；外部 Profile 工具集为空；校验、等级、结果归一用 nb-harness 公开的同一份函数；读写锁不插队、取消出队；同一调用号连发只写一次；其余见分文件。
- S3：端到端调 `canon_read`、`canon_write`；断链后同号重发只写一次；`--timeout` 不重发；`--args-file -`；`nbook session` 的输出。
- S4、S5：作品管理四命令经别名与主创各调一次；主创调 `create` 走审批；没有写工具的 Profile 看不到 `create`；外部 `create` 同号再发得 `exists`；`findProject` 各情形；内部会话里规则挡住 `fix`；检查在线、离线一致；子目录查整本；插件检查离线 `skipped`；`--fix` 接未登记目录得 `project-not-found`。
- S6：场景表两边都过，`integrate` 装、未变、冲突。
- S7：开关切换后脚本与 `Path` 项出现、消失，其它项与值类型不变；测试标识不写；命令行持锁时壳不换上并通知、只有别的壳时不通知；壳持安装独占、或正探测 `nbook-cli-use.lock`（得 null）时命令行以 `desktop-updating` 退出且不留锁；锁打不开时照常运行带警告；BOM 与中文段落；`Path` 写失败的通知。

## 验证

- 合入前：`bun test src/cli`、agent、projects、files、desktop 核心、nb-story 的 Skill 安装测试；`release:smoke` 加一步“装好的包里 `nbook status --json`、`nbook tool list --json`”；e2e 只跑 S7 改到的 `desktop-first-run` 与 `settings`。
- 实施中只重跑改到的那组。
- 未验证边界：真实 Claude Code、Codex 装上 Skill 后能否自己找到它；Windows 上的 `Path`、广播、Git Bash 与中文用户名、命令行持锁时桌面更新的表现与通知、`findProject` 的大小写（交开发者在 pc-notype 的安装版上验）；`service` 的 macOS、Windows；客户端环境变量的识别；浏览器里对外部会话发话的行为（H3 从 Spec 推断，S2 实测，不做界面）。

## 不做与风险

- 不做：审批（只在 `call` 里留一个恒放行的判定出口）；本机令牌（处理 1）；调用记录与服务端去重；`fresh`、`session --new`；清理外部会话的入口；按会话 id 打开外部会话的地址；第三方插件工具的 `external` 要用户逐个勾选；在作品的 AGENTS.md 里写指引；eval、子代理与页面引导的外部版；`stop`；项目模板；外部会话在对话视图里的展示（ADE）；macOS 与 Linux 的 PATH。
- 已知限制：本机任何进程都能连 RPC 端口，因而能调外部调用合同（server-host 已列，G18）；外部会话按键累积、不能归档，等会话目录的通用清理（H4）；第三方写工具不守 `external` 的声明义务时重发可能写两次；外部写入不按用户的审批规则判（决定 9）；在浏览器里对外部会话发话时模型只能回文字。
- 风险：每次 `nbook` 都要起 Bun、连 RPC（S3 先量，超 500 毫秒再议常驻连接）；有人给依赖 `read` 的工具标 `external`（判据与恒返回 undefined 的 `read` 兜底，S2 用真实工具测）；同一调用号的两次同时在途只对 `exclusive` 的写工具有会话锁兜底（第一批都是，H6、H9）；桌面 PATH 的已知限制写进 Spec。

## 待开发者知悉

1. **“在终端里使用 nbook”的缺省值与决定 3 不同。** 决定 3 写“缺省开”。计划里设置项缺省关，首次启动向导里这一行初值开、走过这一步时写开：新装经向导的用户是开，升级上来的老用户与跳过向导的是关。理由（处理 12(a)）：`Path` 是持久的全局环境、卸载清不掉，升级的用户没见过向导（G23），不该被悄悄改 PATH；配置项只有一个缺省值，只能这样区分。
2. **决定 2 的“调用记在外部会话目录”没有做。** 外部调用不写调用记录，只留服务端诊断 `external-call`（会话、工具、调用号、状态与码，不记参数与结果）。理由（第 2 轮第 3–5 条）：记录只剩排障一个用途，却要一个宿主写的子目录、条数上限、每次调用两次文件事件与产物回收；写入的来路已在世界的修订与文件历史里（来源带外部会话）。ADE 做“内核记录调用、出工具卡片”（决定 2 的 B）时由内核日志承担。
3. **决定 4（本机认证令牌）撤出本 Work。** 理由（处理 1）：令牌挡不住带伪造 `Origin` 的本机进程，做了是假的防护；本机进程都能连 RPC 端口仍是 server-host 已列的已知限制，防护归到“鉴权是可选的内置插件”那条线。
