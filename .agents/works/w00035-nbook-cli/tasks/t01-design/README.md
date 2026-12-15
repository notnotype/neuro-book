---
schema: nbook.task/v2
taskId: t01-design
status: active
updated: 2026-12-15
---

# 设计：子命令清单、与运行中实例的关系、服务形态、检查的扩展

## 目标与范围

按 Work README 的“已定的事”与“要讨论的问题”出设计，写进 [`runtime.cli`](../../../../../docs/specs/runtime/cli.md) 的修订。

合同：只做设计，行为合同未变。

## 当前状态

2026-10-30 经 nbdev 新建。

2026-12-15：设计初稿 1（Opus 写，[plan.md](plan.md)，核实过的事实见 [evidences/plan1-facts.txt](evidences/plan1-facts.txt)）与一份只拿到目标的独立设计（Sonnet，[evidences/independent-design.txt](evidences/independent-design.txt)）。两份一致的部分：命令行、Skill 与以后的 MCP 共用同一份 `agent.tools` 工具，命令行用 `nbook tool list/describe/call` 交出，不逐个功能写子命令；用认领套接字找实例、经 RPC 以非浏览器客户端调用；外部会话；作品依次取 `--project`、`NBOOK_PROJECT`、当前目录。

决定（开发者 2026-12-15，答“其他都同意”，第 3 项另问后按主会话推荐定）：

1. 作品管理也登记成 Agent 工具（`nbook.projects.*`），`nbook project …` 只是它的别名，内外共用一份实现；内部 Agent 直接调工具、不经 shell。改写 Work README 决定 1 的后半。
2. 外部调用的执行方式选 A：`nbook.agent` 在外部会话的上下文里直接执行工具包装，不写内核日志，调用记在外部会话目录；内核记录调用、对话视图出工具卡片（B）等 ADE 时一起设计。
3. 桌面版把 `nbook` 放上 PATH 在本 Work 做，单独一片：照桌面快捷方式（`runtime.desktop-shell` 输出 33）的写法，首次启动向导与设置里加“在终端里使用 nbook”，缺省开；开着时壳把用随包 Bun 跑应用包 `server/nbook.js` 的启动脚本写到状态根下的固定目录，并确保它在用户 PATH 里（Windows 写当前用户环境变量；macOS、Linux 用 `~/.local/bin`）；只对安装版生效，判据同桌面快捷方式。已知限制：卸载清不掉这一项；与 npm 全局装的 `nbook` 谁先谁后看 PATH 顺序。
4. 本机认证做：非浏览器客户端连 RPC 要带状态根里只给本用户读的令牌，排在最后一片，不挡前面。
5. 其余按推荐：工具声明写 `external: true` 才对外开放，第一批是设定与剧情的工具与对象方法；外部会话按（客户端、工作目录、作品）自动复用，`NBOOK_SESSION` 可覆盖；外部写入的来源沿用 `{kind: "agent", session}`；不加 `nbook serve`，加 `nbook service`（先 Linux）与 `nbook status`；命令名 `nbook integrate`、`nbook tool`。
6. Work README 决定 2 的“经认领套接字连上运行中的实例”改为：认领套接字只用来找实例（`hello` 拿 RPC 地址、状态与版本），调用走 RPC（套接字的处理器只能同步应答、客户端缺省只等 3 秒）。

## 下一步

计划草稿 2（Opus，[plan.md](plan.md) 与 [plan/](plan/) 四份，新核实的事实见 [evidences/plan2-facts.txt](evidences/plan2-facts.txt)）已按决定 1–6 改写，交快速审查（一位 Sonnet；外部会话碰会话与工具执行，令牌碰安全边界）。草稿 2 新列的两项待确认在问开发者：macOS 的 PATH；人在终端用 `nbook project` 也落在外部会话上。

设计审查第 1 轮（Sonnet，17 条：重要 9、建议 8，[报告](evidences/design-review-1.txt)、[处理](evidences/design-review-1-disposition.txt)）都成立或部分成立。其中第 1 条：本机令牌挡不住伪造 `Origin` 的本机进程，主会话按处理意见把令牌一片撤出本 Work（改动决定 4，待开发者知悉）。计划草稿 3（Opus，[plan.md](plan.md) 与 [plan/](plan/) 四份，新事实见 [evidences/plan3-facts.txt](evidences/plan3-facts.txt)）已按处理意见改写，先按主会话推荐写进两项未答的待确认（macOS 不做 PATH；终端里的 `nbook` 也落在后台的外部会话上）；交第 2 轮快速审查。

设计审查第 2 轮（Sonnet，12 条加 1 条补充：重要 7、建议 5，[报告](evidences/design-review-2.txt)、[处理](evidences/design-review-2-disposition.txt)）：前 5 条都落在第 1 轮补上的“代次”与“调用号去重”上，按结构问题处理，拿掉这两套机制（外部会话改用 `owner`，去重交给写入层或明确为结果未知），改计划草稿 4。

计划草稿 4（Opus，新事实见 [evidences/plan4-facts.txt](evidences/plan4-facts.txt)）：外部会话用 `owner`，删掉代次、结果缓存与调用记录；核实第一批写工具在写入层按 `agent:<会话>:<invocation>` 只发布一次，调用号只作 invocation；`exclusive` 照内核的读写锁；命令行另用 `nbook-cli-use.lock`；写 Path 失败改为工作台通知（设置页没有按设置项显示运行状态的现成做法，主会话接受）。交第 3 轮（最后一轮）快速审查。

设计审查第 3 轮（Sonnet，9 条：重要 4、建议 5，[报告](evidences/design-review-3.txt)、[处理](evidences/design-review-3-disposition.txt)）：4 条重要都是局部缺口，不开第 4 轮，改成草稿 5 后交开发者决定是否开工。

计划定稿（草稿 5，Sonnet 按第 3 轮处理改写；主会话把参数校验、等级、结果归一三个函数改为由 nb-harness 从 `run/tools.ts` 搬出、经新入口 `./kernel/tool-call` 公开，不在应用里另写一份）。开发者 2026-12-15 答“直接开工”，审满三轮不开第 4 轮，实现审查按切片做。计划末尾“待开发者知悉”三条（PATH 设置项缺省关、向导里缺省开；调用记录没做；令牌撤出）已在会话里告知。
