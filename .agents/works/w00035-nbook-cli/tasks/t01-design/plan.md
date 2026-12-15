---
schema: nbook.plan/v1
task: w00035 t01-design
status: draft
updated: 2026-12-15
---

# 计划草稿 2：外部 Agent 经 nbook 操作 NeuroBook

在[初稿 1](plan.md) 上按开发者 2026-12-15 的决定 1–6（[Task README](README.md)）改写。核实过的事实：初稿 1 的见 [evidences/plan1-facts.txt](evidences/plan1-facts.txt)（下文“事实 N”），这一稿新加的见 [evidences/plan2-facts.txt](evidences/plan2-facts.txt)（下文“F N”）。细节拆在四份分文件里，派子代理时给正文加它那一片对应的分文件。

## 术语

| 词 | 意思 |
|---|---|
| 外部 Agent | 用户在本机跑的 Claude Code、Codex 一类客户端，经 shell 调 `nbook` |
| 实例 | 状态根上已认领、在跑的服务端（桌面版、`nbook start`、开发服务起的都算） |
| 外部会话 | 服务端给外部 Agent 建的普通 Agent 会话（隐藏的内置 Profile `nbook.agent.external`），给工具一个会话身份 |
| 外部调用 | `nbook tool call` 或它的别名让服务端在外部会话的上下文里执行一个 `agent.tools` 工具，不经模型、不经内核运行循环 |
| 开放的工具 | 声明写了 `external: true`、且不依赖内核运行时上下文的工具 |
| 作品管理工具 | `nbook.projects` 贡献的 `nbook.projects.list/info/create/add/check/fix` |

## Context

- 目标（Work README 已定的事 7–9）：外部 Agent 的体验尽量接近内部 Agent；先把 `nbook` 做完整并配 Skill，之后另做 MCP 服务端插件；审批第一版不做。
- 开发者 2026-12-15 定（t01 决定）：
  1. 作品管理登记成 Agent 工具，`nbook project …` 是它们的类型化别名，内部 Agent 直接调工具（取代 Work README 决定 1 的后半）。
  2. 外部调用用 A：`nbook.agent` 在外部会话上下文里直接执行工具包装，不写内核日志；B（内核记录调用、对话视图出工具卡片）留给 ADE。
  3. 桌面版把 `nbook` 放上 PATH，本 Work 单独一片。
  4. 本机令牌做，排最后一片。
  5. 其余按初稿推荐：`external: true` 显式开放；外部会话按（客户端、工作目录、作品）复用，`NBOOK_SESSION` 可覆盖；来源沿用 `{kind: "agent", session}`；不加 `serve`，加 `service`（先 Linux）与 `status`；命令名 `integrate`、`tool`。
  6. 认领套接字只用来找实例（`hello` 拿 RPC 地址、状态、版本），调用走 RPC。
- 现状：`nbook` 只有 `start`、`plugin …`、`restart`、`skill init`（事实 1、2、12）；内核没有宿主直接执行工具的入口（事实 15），但 `nbook.agent` 的工具包装能在任意 `ToolSessionContext` 下执行（事实 37）。
- 依据：`runtime.cli`、`runtime.server-host`、`runtime.projects`、`runtime.desktop-shell`、`agent.contributions` 输出 4、24、29，`workspace.resources` 的写入来源。
- 约束：只做设计；不设计审批；不堵 ADE。

## 技术选型

| 问题 | 选用 | 理由；否决 |
|---|---|---|
| 命令行解析 | 现有 commander | 已在用 |
| 连实例 | 认领套接字 `hello` 找实例，调用走内核 RPC，命令行当 tui 客户端 | 决定 6；否决在认领套接字上加调用（处理器只能同步应答、客户端缺省等 3 秒，事实 35） |
| RPC 链路 | nb-host `shared/socket.ts` 的 `createSocketLink` 加 nb-runtime 客户端节点 | 与浏览器同一套（事实 46，S1 先核对 Bun 下可用）；否决手写帧 |
| 参数校验 | 从 nb-harness 导出内核的 `argumentProblems` | 外部与模型调用拒同样的参数（事实 38） |
| Skill 安装 | 抽 nbstory 的 `installSkill` 成新小包 `nb-skill-install` | 新增 1 包 1 导出，零依赖；否决依赖 nb-story（整包，事实 48）、否决复制一份 |
| 系统服务 | 直接写 systemd 用户单元 | 一个文件；否决跨平台服务库（推断没有在 Bun 下稳定维护的，S8 前再查） |
| 改 Windows 用户 PATH | 固定 PowerShell 脚本按注册表键 API 读写 `HKCU\Environment` 的 `Path`，Bun FFI 广播 `WM_SETTINGCHANGE` | 保留值类型与 `%变量%` 引用（F13、F14）；否决 `setx`（截到 1024 字符、展开引用，F12）、否决 .NET `SetEnvironmentVariable`（把 `REG_EXPAND_SZ` 改成 `REG_SZ`，F14） |

## 关键设计

### 1. 体验由什么构成

同初稿 1 第 1 节的表，改两处：作品管理一行改为“`nbook.projects` 的工具，内外同一份”；“文件读写、shell”一行不变（外部 Agent 用自己的）。外部 Agent 拿到的是：开放的领域工具（设定、剧情、作品管理）经 `nbook tool` 与别名；`nbook context` 给主创的工作方式与写作约束、规则文件；`nbook path`、`nbook docs`。

### 2. 连接与外部调用 → [plan/external.md](plan/external.md)

`src/cli/instance.ts` 按决定 6 找实例；版本不同只警告，真正的拦截交给远程合同的版本核对（吸收独立设计）。服务端新远程合同 `nbook.agent/external`（`open`、`tools`、`call`、`context`、`resolve`），按决定 2 选 A 执行；调用记在外部会话目录的 `external/calls.jsonl`。命令行表、Skill、`integrate`、MCP 映射与 ADE 预留都在分文件。

### 3. 作品管理工具与检查 → [plan/projects.md](plan/projects.md)

- 声明放在 `nbook.projects` 插件：`agent.tools` 的 id 必须以贡献它的插件 id 开头（F1）。服务端入口 `projects/backend/plugin.ts` 已向 `nbook.http` 的贡献点交实现（F4），再向 `agent.tools` 交实现是同一种写法；`agentTool`、`TOOLS_POINT` 从 `@notnotype/nb-plugin-sdk/agent` 取，同 canon（F2），不违反“跨插件运行时导入只指向对方 `shared/contracts.ts`”（F3）。
- 六个工具：`list`、`info`、`create`、`add`、`check`（read）、`fix`（write），都 `defaultForAll`、`external: true`。`check --fix` 拆成独立的 `fix`：声明的 `effect` 是固定值，审批与 MCP 的 `readOnlyHint` 都能直接读。
- `nbook project …` 是别名：命令行把类型化参数换成工具参数，经第 2 节的 `call` 调；输出同 `tool call`。
- `check` 只有一份实现：每项检查是一个函数（`nbook.projects` 的身份与登记、`nbook.files` 的文件夹清单），在线时工具经贡献点 `projects.checks` 汇总全部检查；应用不在运行时，命令行在自己的进程里直接导入这两个内置检查函数跑（先例：`skill init` 在命令行进程里用 agent 插件的后端代码，F5；`src/cli/` 不受跨插件导入规则约束，F3），插件贡献的检查报 `skipped`。结果的文字由同一个 `checkReport` 生成，在线与离线输出一致。`fix` 要实例。

### 4. 内置 Agent（删掉初稿的 S7）

初稿 S7 的三件事（内置 Agent 的 shell PATH、主创提示词一句、`docs://agent/nbook.md`）都是为“内部 Agent 经 shell 用 `nbook`”准备的。决定 1 之后内部 Agent 直接拿到作品管理工具：工具集按 `defaultForAll` 自动带上（F6），用法写在工具说明里，写入走内部审批（比经 shell 更安全）。所以三件都删：

- shell PATH：内部 Agent 没有要经 shell 调的 `nbook` 命令了；`integrate`、`service` 这类是给人用的。
- 提示词一句与 `docs://agent/nbook.md`：工具说明已经自描述，再写一份会与工具声明两处维护。外部 Agent 的说明在随包 Skill 与 `nbook docs` 里。

Work README 决定 6 的前半（“内置 Profile 的提示词里一两句话提到它并指向 `docs://`”）随之作废，后半（外部 Agent 另给 Skill）保留，由主会话在 Work README 上标注。

### 5. 作品怎么指定

同初稿 1 第 4 节：`--project` → `NBOOK_PROJECT` → 从当前目录往上找 `.nbook/project.json`（已登记才用）→ 没有。作品管理工具不用 `book` 标记（`check`、`fix` 另接 `path`，可检查没登记的目录），由命令行按同一顺序补 `project`。

### 6. 服务形态与本机令牌 → [plan/service-token.md](plan/service-token.md)

`start` 不变；不加 `serve`；`service install|uninstall|status` 注册 `nbook start --no-open`（先 Linux）；加 `status`；不自动拉起实例。令牌（决定 4）：服务端每次启动在状态根写只给本用户读的令牌文件，不带 `Origin` 的 RPC 升级必须带它；最后一片，不挡前面。

### 7. 桌面版把 nbook 放上 PATH → [plan/desktop-path.md](plan/desktop-path.md)

照桌面快捷方式（`runtime.desktop-shell` 输出 33）：`nbook.desktop` 配置项“在终端里使用 nbook”（`terminalCommand`，缺省开），向导“桌面”步多一行，只对安装版且状态根来自缺省位置的运行生效（判据同输出 34 的安装事实，F8）。开着时壳把 `nbook.cmd` 与不带扩展名的 sh 脚本（Git Bash 用，F17、F18）写到 `<状态根>\bin\`，脚本用 `%LOCALAPPDATA%` 相对的路径调随包 Bun 跑 `app\Resources\app\neurobook\server\nbook.js`（路径随更新不变，F7），并把这个目录加到当前用户 `Path` 的末尾；关掉时删脚本、删这一项。第一版只做 Windows：Linux 没有桌面版（F10），macOS 见待确认 1。

## Spec 与文档改动

- `docs/specs/runtime/cli.md`：子命令表（`status`、`project …`、`tool …`、`session`、`context`、`path`、`docs`、`integrate`、`service …`）、“不承诺”删掉作品管理与状态、连接实例与版本警告、新失败码（`not-external-tool`、`not-external-session`、`check-failed`、`unsupported-platform`、工具失败码透传）、结果对象与验收场景。
- 新 `docs/specs/agent/external.md`（`agent.external`，登记进注册表）：外部会话与登记表、合同 `nbook.agent/external`、开放的判据、调用记录、来源、已知缺口。
- `docs/specs/agent/contributions.md`：输出 30，声明字段 `external`。`docs/specs/agent/resources.md`：宿主写的子目录加 `external/`。`docs/specs/agent/builtin-profiles.md`：外部 Profile（不再改主创提示词）。
- `docs/specs/runtime/projects.md`：作品管理工具、`check` 合同、贡献点 `projects.checks`、离线路径。`docs/specs/workspace/folder-kinds.md`：清单检查项。`docs/specs/canon/agent-tools.md` 与剧情工具的 Spec：哪些开放给外部。
- `docs/specs/runtime/server-host.md`：令牌文件（S9），已知限制那一条改写；`docs/specs/runtime/plugin-channel.md` 输出 2：不带 `Origin` 的升级要带令牌。
- `docs/specs/runtime/desktop-shell.md`（归 w00046）：输出 25 的配置项列表加 `terminalCommand`，新输出“终端里的 nbook”，输出 34 向导第三步加一行，失败表一行，验收一条。**与 w00046 协调**：w00046 t02 的输出 33、34 还是 planned、待晋升核对（F11），本片的改动在同一节里，开工前在 w00046 README 记一行“w00035 S7 改输出 25、34 并新增一条”，晋升核对时一起核。
- Work README：决定 6 前半作废的标注（第 4 节）。文档：随包 Skill（`agent-skill/neuro-book/`）。

## 切片

| 片 | 内容 | 节 | 自跑验证 |
|---|---|---|---|
| S1 | 连接底座、`status`、版本警告；先核对 `createSocketLink` 在 Bun 下可用 | 2 | `bun test src/cli` |
| S2 | 外部会话与外部调用（服务端）、`external` 字段、导出校验函数、canon 与剧情的第一批标记 | 2 | agent 插件测试（真实服务端内核与真实 canon 工具） |
| S3 | `tool`、`session`、`context`、`path`、`docs`；量一次调用的耗时 | 2、5 | `bun test src/cli` |
| S4 | 作品管理工具 `list/info/create/add` 与 `nbook project` 别名 | 3、5 | projects 插件测试、`cli.test.ts` |
| S5 | 检查：贡献点、两项内置检查、`check`/`fix` 工具、离线路径 | 3 | projects、files 插件测试、`cli.test.ts` |
| S6 | `nb-skill-install`、随包 Skill、`integrate` | 2 | 小包测试、`pack-app.test.ts` |
| S7 | 桌面版把 `nbook` 放上 PATH（Windows） | 7 | 核心判定与 `Path` 编辑的单测、向导 dom 测试、`desktop-first-run` e2e；Windows 真机验收交开发者 |
| S8 | `service`（Linux） | 6 | 单元文件内容的单测、真实 `systemctl --user` 手动核对 |
| S9 | 本机令牌 | 6 | nb-host 与 server-host 测试 |

每片一个提交。S2 碰会话与工具执行、S9 碰安全边界：快速审查。S7 的壳与注册表部分快速审查、向导那一行走前端审查。

## 验收映射

新条目写进 Spec 后填编号；先按场景：连接、`no-instance`、版本警告（S1，`cli.test.ts` 真实进程）；外部调用的开放判据、参数校验、取消、来源、调用记录、提供方撤回（S2，真实 canon 工具）；命令行端到端调 `canon_read`、`canon_write`（S3）；作品管理四命令经别名与内部 Agent 各调一次、内部调 `create` 走审批（S4）；检查在线、离线一致，插件检查离线 `skipped`，`fix` 要实例（S5）；`integrate` 装、未变、冲突（S6）；开关切换后脚本与 `Path` 项出现、消失，其它项与值类型不变（S7）；不带令牌的非浏览器连接被拒、浏览器不受影响（S9）。

## 验证

- 合入前：`bun test src/cli`、agent、projects、files、desktop 核心的测试；`release:smoke` 加一步“装好的包里 `nbook status --json`、`nbook tool list --json`”；e2e 只跑 S7 改到的 `desktop-first-run`（与 `settings`，加了配置项）。
- 实施中只重跑改到的那组。
- 未验证边界：真实 Claude Code、Codex 装上 Skill 后的效果（交开发者手测清单）；Windows 上写 `Path` 与新开终端能找到 `nbook`、Git Bash 里的 sh 脚本（交开发者在 pc-notype 的安装版上验）；`service` 的 macOS、Windows；客户端环境变量的识别。

## 不做与风险

- 不做：审批（只在 `call` 里留一个恒放行的判定出口）；eval、子代理与页面引导的外部版；`stop`；项目模板；外部会话在对话视图里的展示（B，留给 ADE）；macOS 与 Linux 的 PATH（见待确认 1）。
- 风险：每次 `nbook` 都要起 Bun、连 RPC（S3 先量，超 500 毫秒再议常驻连接）；有人给依赖 `read` 的工具标 `external`（S2 的测试用真实工具守判据）；用户在终端里敲 `nbook project …` 也落在一个“外部 · shell”会话上（见待确认 2）；桌面 PATH 的已知限制（卸载清不掉、与 npm 全局 `nbook` 的先后、已开的终端要重开、更新换上的几秒里调用失败）写进 Spec。

## 待开发者确认

1. **macOS 上把 `nbook` 放上 PATH 先不做。** 背景：决定 3 写“macOS、Linux 用 `~/.local/bin`”。查证：macOS 的缺省 PATH 只有 `/etc/paths` 与 `/etc/paths.d` 里的系统目录，没有 `~/.local/bin`（F16）；Linux 没有桌面版（F10），只有 npm 装的 `nbook`。候选：A 第一版只做 Windows，macOS 上这一行在设置与向导里隐藏（同桌面快捷方式、登录时打开在 macOS 上“没有”）；B macOS 写 `~/.local/bin/nbook`，并往 `~/.zprofile`（与已有的 `~/.bash_profile`）追加一段带标记的 `export PATH`（VS Code 手册的做法，F16），关掉时删那段；C 往 `/usr/local/bin` 放链接，要管理员密码。推荐 A：macOS 桌面版还是没在真机验证的预览；B 改用户的 shell 配置文件，关掉时要可靠地删回、用户改过的要避开，值得等 macOS 版转正时一起做。
2. **用户在终端里敲 `nbook project …` 也落在外部会话上。** 背景：别名经 `call` 执行，`call` 要一个外部会话；客户端认不出时记为 `shell`，于是会话列表里每个敲过命令的目录多一个“外部 · shell · <目录>”会话（没有消息，只有调用记录），作品管理的写入来源记为这个会话。候选：A 照此，一条路径；B 认不出客户端时别名直接调 `nbook.projects/projects` 远程服务，来源记为写作者本人（同书架页）。推荐 A：决定 1 要的是一份实现，B 让 `create`、`add` 在命令行上有两条执行路径。代价：Profile 的 `hidden` 只让选 Profile 的界面不列出它（`agent.contributions` 输出 7），会话列表里照样有这些会话；会话按（客户端、目录、作品）复用，一个目录只多一个。
