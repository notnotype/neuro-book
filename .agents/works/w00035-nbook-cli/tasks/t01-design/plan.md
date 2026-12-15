---
schema: nbook.plan/v1
task: w00035 t01-design
status: draft
updated: 2026-12-15
---

# 计划草稿 4：外部 Agent 经 nbook 操作 NeuroBook

在草稿 3 上按设计审查第 2 轮的处理意见（[报告](evidences/design-review-2.txt)、[处理](evidences/design-review-2-disposition.txt)，下文“第 2 轮第 N 条”）改写；“处理 N”指第 1 轮的处理（[处理](evidences/design-review-1-disposition.txt)）。核实过的事实：初稿 1 的见 [evidences/plan1-facts.txt](evidences/plan1-facts.txt)（“事实 N”），草稿 2、3 的见 [plan2-facts](evidences/plan2-facts.txt)（“F N”）、[plan3-facts](evidences/plan3-facts.txt)（“G N”），这一稿新加的见 [evidences/plan4-facts.txt](evidences/plan4-facts.txt)（“H N”）。细节在四份分文件里，派子代理时给正文加它那一片的分文件。

## 术语

| 词 | 意思 |
|---|---|
| 外部 Agent | 用户在本机跑的 Claude Code、Codex 一类客户端，经 shell 调 `nbook` |
| 实例 | 状态根上已认领、在跑的服务端（桌面版、`nbook start`、开发服务起的都算） |
| 外部会话 | 服务端给外部 Agent 建的有归属的会话（`owner` 是 `{plugin: "nbook.agent", id: external-<键的哈希>}`，隐藏的内置 Profile `nbook.agent.external`），给工具一个会话身份 |
| 外部调用 | `nbook tool call` 或它的别名让服务端在外部会话的上下文里执行一个 `agent.tools` 工具，不经模型、不经内核运行循环 |
| 开放的工具 | 声明写了 `external: true`、且不依赖内核运行时上下文的工具 |
| 作品管理工具 | `nbook.projects` 贡献的 `nbook.projects.list/info/create/add/check/fix` |
| 调用号 | 客户端给每次外部调用生成的 id（`callId`）；服务端拼上会话 id 当 `invocation`，同一调用号重发不重复写入（由写入层保证，服务端不存结果） |

## Context

- 目标（Work README 已定的事 7–9）：外部 Agent 的体验尽量接近内部 Agent；先把 `nbook` 做完整并配 Skill，之后另做 MCP 服务端插件；审批第一版不做。
- 开发者 2026-12-15 的决定 1–6 见 [Task README](README.md)。决定 4 撤出本 Work（处理 1，已列为待开发者知悉）；PATH 只做 Windows、终端里的 `nbook` 也落在外部会话上，按主会话推荐写进。
- **这一稿做减法**（第 2 轮第 1–5 条是结构问题，见处理）：外部会话改用 `owner`（照 bot 主对话），删掉代次、`generations.json`、`fresh` 与 `session --new`、`background: true`；删掉服务端的调用记录、结果缓存与同号重发去重，连带删掉 `call-id-conflict`、`HOST_WRITTEN` 加名、记录的条数上限与产物回收。核实了第一批写工具在写入层不会因同一请求再做一次而重复写入（H5、H8），所以调用号只作 `invocation`。并发照内核的读写锁（H7）。
- 现状：`nbook` 只有 `start`、`plugin …`、`restart`、`skill init`（事实 1、2、12）；内核没有宿主直接执行工具的入口（事实 15），`nbook.agent` 的工具包装能在任意 `ToolSessionContext` 下执行（事实 37，H16）。
- 依据：`runtime.cli`、`runtime.server-host`、`runtime.projects`、`runtime.plugin-channel`、`runtime.desktop-shell`、`runtime.desktop-update`、`agent.sessions`、`agent.contributions`、`agent.permissions`、`harness.session`、`bots.main-conversation`、`canon.revisions`。
- 约束：只做设计；不设计审批；不堵 ADE。

## 技术选型

| 问题 | 选用 | 理由；否决 |
|---|---|---|
| 命令行解析 | 现有 commander | 已在用 |
| 连实例 | 认领套接字 `hello` 找实例，调用走内核 RPC，命令行当 tui 客户端 | 决定 6；否决在认领套接字上加调用（事实 35） |
| RPC 链路 | nb-host `createSocketLink` 加 nb-runtime 客户端节点 | 与浏览器同一套（事实 46，S1 先核对 Bun 下可用） |
| 参数校验、读写等级、结果归一、并发 | 内核私有的 `argumentProblems`、`effectOf`、`normalizeResult` 与 `NestedLock` 经 nb-harness 已有出口 `./kernel/helpers` 导出 | 外部与模型调用同一份规则（G12、H7）；否决在应用里抄一份；否决把 `exclusive` 的工具排除出第一批（写工具全是 `exclusive`，H6） |
| 外部会话的复用 | 以键算出的 id 加 `owner` 建，撞到 `session-exists` 读会话头 | 同 bot 主对话的 `ensureMain`（H1、H2）；否决代次（第 2 轮第 1、2 条） |
| Skill 安装 | 复制 nbstory 的安装函数（约 100 行）进应用，两边的测试跑同一份场景表 | 同草稿 3（G5–G7）；否决新小包、否决依赖 nb-story |
| 系统服务 | 直接写 systemd 用户单元 | 一个文件；否决跨平台服务库 |
| 改 Windows 用户 PATH | TS 纯函数算新值；固定 PowerShell 脚本只做读、比较后写、广播 | 同草稿 3；否决 `setx`（F12）、.NET `SetEnvironmentVariable`（F14） |
| 终端里的 nbook 与桌面更新 | `nbook` 在 `nbook-cli-use.lock` 与 `nbook-install.lock` 上各取共享锁 | 后一把挡换上（G1–G3），前一把让壳认出原因并通知（第 2 轮第 7 条）；否决复制 bun.exe |

## 关键设计

### 1. 体验由什么构成

同初稿 1 第 1 节的表，作品管理一行为“`nbook.projects` 的工具，内外同一份”。外部 Agent 拿到：开放的领域工具（设定、剧情、作品管理）经 `nbook tool` 与别名；`nbook context` 给主创的工作方式与写作约束、规则文件；`nbook path`、`nbook docs`。

### 2. 连接、外部会话与外部调用 → [plan/external.md](plan/external.md)

- `src/cli/instance.ts` 按决定 6 找实例；连接层的每种失败映射到一个命令行码（第 2 轮第 11 条，H11）。
- 新远程合同 `nbook.agent/external`（`open`、`tools`、`call`、`context`、`resolve`），方法各自声明读写。
- **外部会话**：键是（客户端、作品）或（客户端、工作目录），JSON 数组编码后取哈希；会话 id 与 `owner.id` 都是 `external-<哈希>`。`open` 以这个 id 建，得 `session-exists` 就读会话头、归属对上即复用；并发由内核的 `session-exists` 定胜负，不加锁。有归属的会话不进列表、不能归档或换 Profile（H2），所以没有“换代”这回事。回收记已知限制（H4）。
- **外部调用**：调用号按固定字符集与长度校验（`invalid-call-id`），`invocation` 取 `<会话>:<调用号>`；校验、等级、结果归一用内核导出的函数；每个外部会话一把 `NestedLock`，`shared` 持读、`exclusive` 持写；结果超限存产物。服务端不存结果：重发时写入层去重（canon、剧情按 `agent:<会话>:<invocation>` 的请求 id，H5；`add` 按路径、`create` 得 `exists`，H8）。Spec 给 `external: true` 的写工具定一条声明义务：同一 `invocation` 再执行不重复写入。
- **不做调用记录**：排障靠服务端诊断 `external-call`（不记参数与结果）。理由见分文件。
- `nbook.agent` 设置“允许外部 Agent 调用”（缺省开，关了得 `external-disabled`），`tools` 带所属插件。工具包装按会话的持有计数缓存，持有全部释放即 `dispose`。

### 3. 作品管理工具与检查 → [plan/projects.md](plan/projects.md)

- 声明与实现在 `nbook.projects`（F1–F4）。六个工具都 `external: true`；只读的 `list`、`info`、`check` 写 `defaultForAll`，写入的 `create`、`add`、`fix` 只进主创的 `optional`（G17）；都交 `subjects`。
- **`project` 参数由服务端解析**（第 2 轮第 8 条）：接引用或绝对路径，纯函数 `findProject` 按登记时的真实路径逐字比（H17），作品里的子目录就是整本书；命令行离线时只读打开登记表、用同一个函数（H10）。工具得 `project-not-found` 而参数是目录时，命令行改走进程内检查这个目录。
- `check` 只读、按磁盘读，在线与离线一份实现；`fix` 只在线、只对已登记的作品，经工具收到的 `services.resources.call(ctx)` 按会话写（G14）。
- `nbook project …` 是别名，经第 2 节的 `call` 调。

### 4. 内置 Agent

同草稿 3：内部 Agent 直接拿到作品管理工具，主创另有写入的三个，写入走内部审批。

### 5. 作品怎么指定

`--project` → `NBOOK_PROJECT` → 从当前目录往上找 `.nbook/project.json`（已登记才用）→ 没有。作品管理工具不用 `book` 标记，命令行按同一顺序补 `project`。

### 6. 服务形态 → [plan/service.md](plan/service.md)

同草稿 3：`start` 不变；不加 `serve`；`service install|uninstall|status`（先 Linux）；加 `status`。

### 7. 桌面版把 nbook 放上 PATH → [plan/desktop-path.md](plan/desktop-path.md)

照桌面快捷方式（输出 33）。配置项 `terminalCommand` 缺省关、向导里初值开（见“待开发者知悉”）。只对正式标识、安装版、缺省状态根生效。这一稿的变化：

- **桌面更新**（第 2 轮第 7 条）：`nbook` 另在 `nbook-cli-use.lock` 上取共享锁；壳取安装独占失败后对它试一次独占，认出“终端里的 nbook 在用”时不换并通知“<版本> 已下载。终端里的 nbook 正在运行，关掉它以后再打开 NeuroBook 时安装”（与输出 6 对齐，H12）；取锁抛错时 `nbook` 照常运行并警告（H15）。
- PowerShell 指定 UTF-8 输出并去掉 BOM（H13）；`nbook.cmd` 用 CRLF；写 `Path` 失败发一条工作台通知（第 2 轮第 10 条）。

## Spec 与文档改动

- `runtime.cli`：子命令表（`status`、`project …`、`tool …`、`session`、`context`、`path`、`docs`、`integrate`、`service …`）、“不承诺”删掉作品管理与状态、连接与版本警告、`--args-file -`。失败码（第 2 轮第 11 条）：新增 `not-external-tool`、`not-external-session`、`external-disabled`、`invalid-call-id`、`unknown-outcome`、`agent-unavailable`、`instance-error`、`denied`、`instance-version-differs`、`check-failed`、`desktop-updating`、`unsupported-platform`，工具码透传（列出 `invalid-arguments`、`project-required`、`project-not-found`、`exists`）；`no-instance` 放宽到所有要实例的命令；`instance-unresponsive` 的补救对外部调用写“重试或请用户看一下 NeuroBook”；警告码 `version-differs`、`install-lock-failed`。冲突处理同草稿 3（G18）：`version-mismatch` 只留给 `start`、`restart`；退出码 2 与 `usage` 只给命令行用法。
- 新 `docs/specs/agent/external.md`（`agent.external`，登记进注册表）：外部会话的键、id 与归属、复用与并发 `open`、有归属带来的行为、回收的已知限制；合同 `nbook.agent/external` 与读写分类；调用号的格式与 `invocation`；并发；开放的判据与 `external` 写工具的声明义务；设置开关；来源；结果上限；诊断；已知缺口。
- `agent.sessions`：:18 “只有浏览器能经远程服务调用”改为列出 `nbook.agent/external` 的 tui 调用方；输出 23 补一句“`nbook.agent` 自己建的外部会话归属 `nbook.agent`”。`agent.contributions` 输出 30 声明字段 `external` 与声明义务。`agent.builtin-profiles`：外部 Profile、主创的 `optional` 加三个作品管理写工具。设置项 `nbook.agent/externalCalls` 与 `modeWriteAction` 同处登记，文案键中英两份。
- `runtime.projects`：作品管理工具、`project` 参数的解析（引用或路径，子目录即整本）、`check` 合同、贡献点 `projects.checks`、离线路径；输出 1 补“登记即把目录交给 Agent 的文件工具”。`workspace.folder-kinds`：清单检查项。`canon.agent-tools` 与剧情工具的 Spec：哪些开放给外部。
- `runtime.server-host` :191 已知限制补一句：外部调用合同同样对本机进程开放，防护随鉴权插件。
- `runtime.desktop-shell`、`runtime.desktop-update`（归 w00046，开工前在 w00046 README 记一行）：见分文件 desktop-path 的“Spec”。
- 文档：随包 Skill（`agent-skill/neuro-book/`）。
- 草稿 3 列过、这一稿不再改的：`agent.resources` 的宿主写子目录（不加 `external/`）。

## 切片

| 片 | 内容 | 节 | 自跑验证 |
|---|---|---|---|
| S1 | 连接底座、`status`、版本警告与连接层失败映射；先核对 `createSocketLink` 在 Bun 下可用 | 2 | `bun test src/cli` |
| S2 | 外部会话（`owner`）与外部调用（服务端）、`external` 字段与设置、nb-harness 四个导出、`AgentTools.declarationFor`、canon 与剧情的第一批标记 | 2 | agent 插件测试（真实服务端内核与真实 canon、剧情工具）、nb-harness 测试 |
| S3 | `tool`、`session`、`context`、`path`、`docs`、重发；量一次调用的耗时 | 2、5 | `bun test src/cli` |
| S4 | 作品管理工具 `list/info/create/add`、`findProject` 与 `nbook project` 别名 | 3、5 | projects 插件测试、`cli.test.ts` |
| S5 | 检查：贡献点、两项内置检查、`check`/`fix`、离线路径 | 3 | projects、files 插件测试、`cli.test.ts` |
| S6 | 应用里的 Skill 安装、共用场景表、随包 Skill、`integrate` | 2 | `src/cli` 与 nb-story 的 Skill 安装测试、`pack-app.test.ts` |
| S7 | 桌面版把 `nbook` 放上 PATH（Windows）、命令行的两把锁、壳认出原因并通知 | 7 | 核心与 `Path` 编辑的单测、取锁与 `applyAtStartup` 的测试、向导 dom 测试、`desktop-first-run` e2e；Windows 真机交开发者 |
| S8 | `service`（Linux） | 6 | 单元文件内容的单测、真实 `systemctl --user` 手动核对 |

每片一个提交。S2 碰会话与工具执行、S7 碰桌面更新的跨进程时序：快速审查。S7 的壳与注册表部分快速审查、向导那一行与通知文字走前端审查。

## 验收映射

新条目写进 Spec 后填编号；先按场景：

- S1：连接、`no-instance`、版本警告、`not-provided` 与 `unavailable` 的映射（`cli.test.ts` 真实进程，停用 `nbook.agent` 的实例）。
- S2（真实 canon、剧情工具）：同一键并发 20 次 `open` 得到同一个 id、会话头带 `owner`、不在列表里；外部会话 `archive`、`changeProfile` 得 `owned-session`；`--session` 给 fork 出来的会话得 `not-external-session`；只有会话头的旧会话补成完整的；`callId` 格式不合得 `invalid-call-id`；同一调用号连发两次 `canon_write` 只有一次修订、第二次 `repeated`；两个会话用同一调用号各自写入；`exclusive` 与 `shared` 交叠时 `shared` 不插队、排队的 `exclusive` 被取消即出队；开放判据、参数校验、`effect` 函数抛错按 `exec`、超限结果存成产物、取消、来源、诊断 `external-call`、设置关掉得 `external-disabled`、提供方撤回后包装释放。
- S3：命令行端到端调 `canon_read`、`canon_write`；断开链路后同号重发只写一次；`--args-file -`；引号被吞时的提示；`--timeout`。
- S4、S5：作品管理四命令经别名与主创各调一次；主创调 `create` 走审批；没有写工具的 Profile 看不到 `create`；外部 `create` 同号再发得 `exists`；`findProject` 各情形；内部会话里规则挡住 `fix`；检查在线、离线一致；子目录查整本；插件检查离线 `skipped`；`--fix` 接未登记目录得 `project-not-found`。
- S6：场景表两边都过，`integrate` 装、未变、冲突。
- S7：开关切换后脚本与 `Path` 项出现、消失，其它项与值类型不变；测试标识不写；命令行持锁时壳不换上并通知、只有别的壳时不通知；壳持独占时命令行以 `desktop-updating` 退出；锁打不开时照常运行带警告；BOM 与中文段落；`Path` 写失败的通知。

## 验证

- 合入前：`bun test src/cli`、agent、projects、files、desktop 核心、nb-harness、nb-story 的 Skill 安装测试；`release:smoke` 加一步“装好的包里 `nbook status --json`、`nbook tool list --json`”；e2e 只跑 S7 改到的 `desktop-first-run` 与 `settings`。
- 实施中只重跑改到的那组。
- 未验证边界：真实 Claude Code、Codex 装上 Skill 后能否自己找到它；Windows 上的 `Path`、广播、Git Bash 与中文用户名、命令行持锁时桌面更新的表现与通知、`findProject` 的大小写（交开发者在 pc-notype 的安装版上验）；`service` 的 macOS、Windows；客户端环境变量的识别；外部会话在界面里打开的样子（H3 从 Spec 推断，S2 实测）。

## 不做与风险

- 不做：审批（只在 `call` 里留一个恒放行的判定出口）；本机令牌（处理 1）；调用记录与服务端去重；`fresh`、`session --new`；清理外部会话的入口；第三方插件工具的 `external` 要用户逐个勾选；在作品的 AGENTS.md 里写指引；eval、子代理与页面引导的外部版；`stop`；项目模板；外部会话在对话视图里的展示（B，留给 ADE）；macOS 与 Linux 的 PATH。
- 已知限制：本机任何进程都能连 RPC 端口，因而能调外部调用合同（server-host 已列，G18）；外部会话按键累积、不能归档，等会话目录的通用清理（H4）；第三方写工具不守 `external` 的声明义务时重发可能写两次；外部写入不按用户的审批规则判（决定 9）。
- 风险：每次 `nbook` 都要起 Bun、连 RPC（S3 先量，超 500 毫秒再议常驻连接）；有人给依赖 `read` 的工具标 `external`（判据与恒返回 undefined 的 `read` 兜底，S2 用真实工具测）；外部调用绕过内核时与内核行为分叉（四个导出共用，S2 逐条测）；同一调用号的两次同时在途只对 `exclusive` 的写工具有会话锁兜底（第一批都是，H6、H9）；桌面 PATH 的已知限制写进 Spec。

## 待开发者知悉

1. **“在终端里使用 nbook”的缺省值与决定 3 不同。** 决定 3 写“缺省开”。计划里设置项缺省关，首次启动向导里这一行初值开、走过这一步时写开：新装经向导的用户是开，升级上来的老用户与跳过向导的是关。理由（处理 12(a)）：`Path` 是持久的全局环境、卸载清不掉，升级的用户没见过向导（G23），不该升级后被悄悄改 PATH；配置项只有一个缺省值，要区分新装与升级只能这样（G23）。

## 待开发者确认

无新增。草稿 3 的待确认 1（终端里的 `nbook` 开着时桌面更新推迟）已按第 2 轮第 7 条的处理定为“推迟并通知原因”。
