---
schema: nbook.plan/v1
task: w00035 t01-design
status: draft
updated: 2026-12-15
---

# 计划草稿 3：外部 Agent 经 nbook 操作 NeuroBook

在草稿 2 上按设计审查第 1 轮的处理意见（[报告](evidences/design-review-1.txt)、[处理](evidences/design-review-1-disposition.txt)，下文“处理 N”）改写。核实过的事实：初稿 1 的见 [evidences/plan1-facts.txt](evidences/plan1-facts.txt)（“事实 N”），草稿 2 的见 [evidences/plan2-facts.txt](evidences/plan2-facts.txt)（“F N”），这一稿新加的见 [evidences/plan3-facts.txt](evidences/plan3-facts.txt)（“G N”）。细节在四份分文件里，派子代理时给正文加它那一片的分文件。

## 术语

| 词 | 意思 |
|---|---|
| 外部 Agent | 用户在本机跑的 Claude Code、Codex 一类客户端，经 shell 调 `nbook` |
| 实例 | 状态根上已认领、在跑的服务端（桌面版、`nbook start`、开发服务起的都算） |
| 外部会话 | 服务端给外部 Agent 建的后台会话（`background: true`，隐藏的内置 Profile `nbook.agent.external`），给工具一个会话身份 |
| 外部调用 | `nbook tool call` 或它的别名让服务端在外部会话的上下文里执行一个 `agent.tools` 工具，不经模型、不经内核运行循环 |
| 开放的工具 | 声明写了 `external: true`、且不依赖内核运行时上下文的工具 |
| 作品管理工具 | `nbook.projects` 贡献的 `nbook.projects.list/info/create/add/check/fix` |
| 调用号 | 客户端给每次外部调用生成的 UUID（`callId`），同一个调用号重发得到同一个结果 |

## Context

- 目标（Work README 已定的事 7–9）：外部 Agent 的体验尽量接近内部 Agent；先把 `nbook` 做完整并配 Skill，之后另做 MCP 服务端插件；审批第一版不做。
- 开发者 2026-12-15 的决定 1–6 见 [Task README](README.md)。这一稿的变化：
  - **决定 4 撤出本 Work**（处理 1，待开发者知悉）：令牌挡不住伪造 `Origin` 的本机进程（`Origin` 是请求头，任何进程都能写），只防“误连”。本机进程都能调 RPC 仍是 `runtime.server-host` 已列的已知限制（G18），防护归“鉴权是可选的内置插件”那条线。
  - 按主会话推荐先写进（开发者还没答，答了不同再改）：PATH 第一版只做 Windows；人在终端用 `nbook project …` 也落在外部会话上，不另开直连的路（外部会话是后台会话，列表缺省不列，代价见分文件 external）。
- 现状：`nbook` 只有 `start`、`plugin …`、`restart`、`skill init`（事实 1、2、12）；内核没有宿主直接执行工具的入口（事实 15），`nbook.agent` 的工具包装能在任意 `ToolSessionContext` 下执行（事实 37）。
- 依据：`runtime.cli`、`runtime.server-host`、`runtime.projects`、`runtime.desktop-shell`、`runtime.desktop-update`、`agent.sessions`、`agent.contributions`、`agent.permissions`、`workspace.resources`。
- 约束：只做设计；不设计审批；不堵 ADE。

## 技术选型

| 问题 | 选用 | 理由；否决 |
|---|---|---|
| 命令行解析 | 现有 commander | 已在用 |
| 连实例 | 认领套接字 `hello` 找实例，调用走内核 RPC，命令行当 tui 客户端 | 决定 6；否决在认领套接字上加调用（事实 35） |
| RPC 链路 | nb-host `shared/socket.ts` 的 `createSocketLink` 加 nb-runtime 客户端节点 | 与浏览器同一套（事实 46，S1 先核对 Bun 下可用）；否决手写帧 |
| 参数校验、读写等级、结果归一 | 把内核私有的 `argumentProblems`、`effectOf`、`normalizeResult` 经 nb-harness 已有出口 `./kernel/helpers` 导出 | 外部与模型调用同一份规则（G12）；否决在应用里抄一份 |
| Skill 安装 | 复制 nbstory 的安装函数（约 100 行）进应用，两边的测试跑 `neuro-book-test-support` 里同一份场景表 | 数字见下；否决新小包 `nb-skill-install`、否决依赖 nb-story（整包，事实 48） |
| 系统服务 | 直接写 systemd 用户单元 | 一个文件；否决跨平台服务库（推断没有在 Bun 下稳定维护的，S8 前再查） |
| 改 Windows 用户 PATH | TS 纯函数算新值；固定 PowerShell 脚本只做读、比较后写、广播 `WM_SETTINGCHANGE` | 拼接规则只有一份且被测（处理 3）；广播不在壳主线程（处理 2，`win32.ts` 的跨线程死锁）；否决 `setx`（F12）、.NET `SetEnvironmentVariable`（F14） |
| 终端里的 nbook 与桌面更新 | `nbook` 由安装版的 Bun 运行时，在通道根的 `nbook-install.lock` 上取共享锁 | 复用壳登记“在用”的同一把锁（G1–G3）；否决复制 bun.exe 到别处（约 100 MB、且 `server\` 下的文件同样在 `app\` 里） |

**Skill 安装放哪（处理 16(b)）。** 新小包：工作区包 +1；npm 发布单元 +1（nb-story 以源码发布，依赖的工作区包都要发，`RELEASE_PACKAGES` 11 个变 12 个，G6），按 ADR 0029 决策 6 要开发者另作决定；公开导出约 4 个（安装函数、目标目录、错误类、目录表）；nb-story 改 2 处调用（G5）并随之发版；nbstory 用户多装 1 个包，应用用户 0 个（应用把依赖打进 bundle）。复制：包 0、导出 0、发布 0；代码两份各约 100 行；漂移由一份场景表守住（装、未变、不同要 `--force`、`--force` 替换并删多余文件、目标是文件或链接、用户目录不是绝对路径、暂存目录的清理，约 8 条），两边测试各跑一遍（G7）。代码只有一百行、半年内没有第三个使用者，复制的总代价更小，也不新增要开发者拍板的发布。出现第三个使用者时再抽包。

## 关键设计

### 1. 体验由什么构成

同初稿 1 第 1 节的表，作品管理一行为“`nbook.projects` 的工具，内外同一份”。外部 Agent 拿到：开放的领域工具（设定、剧情、作品管理）经 `nbook tool` 与别名；`nbook context` 给主创的工作方式与写作约束、规则文件；`nbook path`、`nbook docs`。

### 2. 连接与外部调用 → [plan/external.md](plan/external.md)

`src/cli/instance.ts` 按决定 6 找实例。服务端新远程合同 `nbook.agent/external`（`open`、`tools`、`call`、`context`、`resolve`），方法各自声明读写（处理 8）。要点：

- 外部会话的 id 由键算出（处理 4）：作品内取（客户端、作品），作品外取（客户端、工作目录），加代次；`open` 直接按这个 id 建，撞到已有的核对会话头后复用。建成后台会话（处理 5）。
- `call` 带调用号：服务端拿它当 `invocation`，同一个调用号重发得到同一个结果；在途的并入；声明 `exclusive` 的工具在同一外部会话上串行（处理 8）。
- 执行照内核：参数校验、读写等级、结果归一用内核导出的同一份函数；超过上限的结果全文存成产物（处理 14）。
- 每次调用一个记录文件 `home/external/calls/<调用号>.json`，经文件服务写，有条数上限；`external` 进宿主写的子目录名单（处理 10）。
- `nbook.agent` 设置“允许外部 Agent 调用”（缺省开，关了得 `external-disabled`），`tools` 带所属插件（处理 15）。
- 工具包装按会话的持有计数缓存，持有全部释放即 `dispose`（处理 17(a)）。

### 3. 作品管理工具与检查 → [plan/projects.md](plan/projects.md)

- 声明与实现在 `nbook.projects`（F1–F4）。六个工具都 `external: true`；只读的 `list`、`info`、`check` 写 `defaultForAll`，写入的 `create`、`add`、`fix` 只进主创的 `optional`（G17）；都交 `subjects`（处理 6）。
- `check` 只读：在线、离线都用同一个按磁盘只读的实现；工具只接已登记的作品，未登记目录的 `path` 只在命令行进程内的离线路径上用（处理 7）。`fix` 只认已登记的作品，在线、经工具收到的 `services.resources.call(ctx)` 按会话写（G14，处理 7）；离线没有 `fix`。
- `nbook project …` 是别名，经第 2 节的 `call` 调。

### 4. 内置 Agent

同草稿 2：初稿 S7 的三件事（内置 Agent 的 shell PATH、主创提示词一句、`docs://agent/nbook.md`）都删；内部 Agent 直接拿到作品管理工具，主创另有写入的三个（第 3 节），写入走内部审批。Work README 决定 6 前半作废由主会话标注。

### 5. 作品怎么指定

`--project` → `NBOOK_PROJECT` → 从当前目录往上找 `.nbook/project.json`（已登记才用）→ 没有。作品管理工具不用 `book` 标记，由命令行按同一顺序补 `project`；`project check <未登记目录>` 走命令行进程内的检查。

### 6. 服务形态 → [plan/service.md](plan/service.md)

`start` 不变；不加 `serve`；`service install|uninstall|status`（先 Linux），单元加启动次数上限，`status` 核对 `ExecStart` 指向的文件还在；环境变量不搬，写进已知限制并在 `install` 的输出里提示（处理 13）；加 `status`。

### 7. 桌面版把 nbook 放上 PATH → [plan/desktop-path.md](plan/desktop-path.md)

照桌面快捷方式（输出 33）。配置项 `terminalCommand` 缺省**关**，向导“桌面”步这一行初值开、走过这一步时写开：新装经向导是开，升级上来的老用户是关（处理 12(a)，G23）。只对正式标识、安装版、缺省状态根的运行生效，测试标识不写不删（处理 12(b)，G4）。脚本的频道目录按本次运行的通道根取（12(d)），`.cmd` 照 cmd-shim 的退出写法（12(c)，G19）。`Path` 编辑见技术选型。**桌面更新**（处理 11）：安装版 Bun 运行的 `nbook` 在 `nbook-install.lock` 上取共享锁、持到进程退出，壳因此把它算作“在用”，有它在时不发起换上、更新留到下一次启动；壳正在发起换上时 `nbook` 立即以 `desktop-updating` 退出，不占着程序文件。取舍见分文件与待确认 1。

## Spec 与文档改动

- `runtime.cli`：子命令表（`status`、`project …`、`tool …`、`session`、`context`、`path`、`docs`、`integrate`、`service …`）、“不承诺”删掉作品管理与状态、连接与版本警告、失败码（`not-external-tool`、`not-external-session`、`external-disabled`、`call-id-conflict`、`check-failed`、`desktop-updating`、`unsupported-platform`、工具码透传）、结果对象与验收。**冲突**（G18，处理 17(b)）：输出 8 的 `version-mismatch` 只留给 `start`、`restart`，工具调用用新码 `instance-version-differs`（补救是用与实例同版本的 `nbook`）；退出码 2 与 `usage` 只给命令行用法（含 `tool call` 的参数不是合法 JSON），服务端判的 `invalid-arguments` 以 1 退出。
- 新 `docs/specs/agent/external.md`（`agent.external`，登记进注册表）：外部会话的键、id 与代次、后台会话下的列表、发话、fork、换 Profile、归档；合同 `nbook.agent/external` 与读写分类、调用号；开放的判据与设置开关；调用记录；来源；结果上限；已知缺口。
- `agent.sessions`：:18 “只有浏览器能经远程服务调用”改为列出 `nbook.agent/external` 的 tui 调用方。`agent.contributions` 输出 30 声明字段 `external`；`agent.resources` 宿主写的子目录加 `external/`；`agent.builtin-profiles`：外部 Profile、主创的 `optional` 加三个作品管理写工具。
- `runtime.projects`：作品管理工具、`check` 合同、贡献点 `projects.checks`、离线路径；输出 1 的登记补一句“登记即把目录交给 Agent 的文件工具”（`add`）。`workspace.folder-kinds`：清单检查项。`canon.agent-tools` 与剧情工具的 Spec：哪些开放给外部。
- `runtime.server-host` :191 已知限制补一句：外部调用合同同样对本机进程开放，防护随鉴权插件。
- `runtime.desktop-shell`（归 w00046）：输出 25 加 `terminalCommand`、新输出“终端里的 nbook”、输出 34 第 3 步加一行、失败表、验收。`runtime.desktop-update`（归 w00046）：术语“安装的使用与换上”加上安装版 Bun 运行的 `nbook`，失败表加“`nbook` 在用时不换上”。**与 w00046 协调**：输出 33、34 还是 planned、待晋升核对（F11），开工前在 w00046 README 记一行“w00035 S7 改 desktop-shell 输出 25、34 并新增一条，改 desktop-update 的术语与失败表”。
- 文档：随包 Skill（`agent-skill/neuro-book/`）。

## 切片

| 片 | 内容 | 节 | 自跑验证 |
|---|---|---|---|
| S1 | 连接底座、`status`、版本警告；先核对 `createSocketLink` 在 Bun 下可用 | 2 | `bun test src/cli` |
| S2 | 外部会话与外部调用（服务端）、`external` 字段与设置、nb-harness 三个导出、`AgentTools` 单个工具的声明入口、canon 与剧情的第一批标记 | 2 | agent 插件测试（真实服务端内核与真实 canon 工具）、nb-harness 测试 |
| S3 | `tool`、`session`、`context`、`path`、`docs`；量一次调用的耗时 | 2、5 | `bun test src/cli` |
| S4 | 作品管理工具 `list/info/create/add` 与 `nbook project` 别名 | 3、5 | projects 插件测试、`cli.test.ts` |
| S5 | 检查：贡献点、两项内置检查、`check`/`fix`、离线路径 | 3 | projects、files 插件测试、`cli.test.ts` |
| S6 | 应用里的 Skill 安装、共用场景表、随包 Skill、`integrate` | 2 | `src/cli` 与 nb-story 的 Skill 安装测试、`pack-app.test.ts` |
| S7 | 桌面版把 `nbook` 放上 PATH（Windows）、命令行登记在用这份安装 | 7 | 核心判定与 `Path` 编辑的单测、命令行取锁的测试、向导 dom 测试、`desktop-first-run` e2e；Windows 真机交开发者 |
| S8 | `service`（Linux） | 6 | 单元文件内容的单测、真实 `systemctl --user` 手动核对 |

每片一个提交。S2 碰会话与工具执行、S7 的命令行取锁碰桌面更新的时序：快速审查。S7 的壳与注册表部分快速审查、向导那一行走前端审查。

## 验收映射

新条目写进 Spec 后填编号；先按场景：连接、`no-instance`、版本警告（S1，`cli.test.ts` 真实进程）；同一键并发 20 次 `open` 得到同一个 id、外部会话不在缺省列表里、同一调用号重发得到同一结果、`exclusive` 串行、开放判据、参数校验、`effect` 函数抛错按 `exec`、超限结果存成产物、取消、来源、调用记录与上限、设置关掉得 `external-disabled`、提供方撤回后包装释放（S2，真实 canon 工具）；命令行端到端调 `canon_read`、`canon_write`（S3）；作品管理四命令经别名与主创各调一次、主创调 `create` 走审批、没有写工具的 Profile 看不到 `create`、按书的拒绝规则挡住 `fix`（S4、S5）；检查在线、离线一致，插件检查离线 `skipped`，`fix` 接未登记目录被拒（S5）；场景表两边都过，`integrate` 装、未变、冲突（S6）；开关切换后脚本与 `Path` 项出现、消失，其它项与值类型不变，测试标识不写，命令行持锁时壳不换上、壳持独占时命令行以 `desktop-updating` 退出（S7）。

## 验证

- 合入前：`bun test src/cli`、agent、projects、files、desktop 核心、nb-harness、nb-story 的 Skill 安装测试；`release:smoke` 加一步“装好的包里 `nbook status --json`、`nbook tool list --json`”；e2e 只跑 S7 改到的 `desktop-first-run` 与 `settings`。
- 实施中只重跑改到的那组。
- 未验证边界：真实 Claude Code、Codex 装上 Skill 后能否自己找到它（手测清单含“Codex 新会话问‘改一下设定’”，处理 16(a)）；Windows 上的 `Path`、广播、Git Bash 与中文用户名、命令行持锁时桌面更新的表现（交开发者在 pc-notype 的安装版上验）；`service` 的 macOS、Windows；客户端环境变量的识别。

## 不做与风险

- 不做：审批（只在 `call` 里留一个恒放行的判定出口）；本机令牌（处理 1）；第三方插件工具的 `external` 要用户逐个勾选（处理 15，记已知限制，同审批缺口）；在作品的 AGENTS.md 里写指引（会改用户的书）；eval、子代理与页面引导的外部版；`stop`；项目模板；外部会话在对话视图里的展示（B，留给 ADE）；macOS 与 Linux 的 PATH。
- 已知限制：本机任何进程都能连 RPC 端口，因而能调外部调用合同与已有的 tui 合同（server-host 已列，G18；处理 1 核对过，外部调用合同没有让暴露面实质变大：canon、files、projects 的合同今天已允许 tui）。真正的防护是鉴权插件。
- 风险：每次 `nbook` 都要起 Bun、连 RPC（S3 先量，超 500 毫秒再议常驻连接）；有人给依赖 `read` 的工具标 `external`（判据与 `read` 恒返回 undefined 的函数兜底，S2 用真实工具测）；外部调用绕过内核时与内核行为分叉（三个函数共用、`exclusive` 串行、结果上限，S2 逐条测）；桌面 PATH 的已知限制（卸载清不掉、与 npm 全局 `nbook` 的先后、已开的终端要重开）写进 Spec。

## 待开发者确认

1. **终端里的 `nbook` 开着时桌面更新推迟。** 背景：更新器换上时要替换安装目录，正在运行的 `bun.exe` 换不掉；以前只有壳算“在用”，终端里经 PATH 跑着的 `nbook start`（以后还有 MCP 的 stdio 桥，Claude Code 开着就一直在）不算，壳照常发起换上，换上程序等约 5 分钟后失败、还原，用户只看到“更新没有完成”（G1）。改法：这些 `nbook` 也登记在用（G2、G3），壳启动时看到有人在用就不换、更新留到下一次启动。代价：开着长驻的 `nbook` 时更新一直推迟，壳只写日志，不提示是谁占着（共享锁认不出持有者）。候选：A 照此；B 另加提示“终端里有 NeuroBook 命令在运行，关掉后重启以完成更新”（要在 `nbook` 侧另写一个能被认出的标记）。推荐 A：短命令不影响；长驻的 `nbook start` 本来就与桌面共用一个实例，用户关掉它的时机自己清楚；B 等真遇到再加。
