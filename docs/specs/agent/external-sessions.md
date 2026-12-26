---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: agent.external-sessions
owners:
  - nbook.agent
---

# 外部对话：在 NeuroBook 里和 Codex 说话

## 目标与非目标

NeuroBook 启动用户电脑上装好、登录好的官方 Codex，把它当一场对话来用：对话画在 NeuroBook 自己的消息界面里，读写作品走 NeuroBook 的工具（[`agent.mcp-server`](mcp-server.md)），改设定与剧情留下来源。它也用自带的命令与补丁工具直接在这台电脑上干活：写代码、运行命令、改作品目录里的文件。花的是用户自己的 Codex 额度。

不承诺：

- 不与内置 Agent 的会话混放：外部对话有自己的视图与列表，不进会话列表、不挂在 Bot 下、不出现在资源管理器的会话视图里。
- 没有内置 Agent 的这些能力：Profile、Skill、Bot 记忆、回退、编辑重发、分支、运行中插话与排队、附件、上下文详情、费用。
- 不与“模型”页的服务商混在一起：外部对话的模型来自用户的 Codex 账号，不需要密钥，也不出现在内置 Agent 的模型清单里。
- 额度只经用户本机官方 Codex 的接口读，不直接请求任何网址，不抓网页，不绕过登录。
- 不替用户安装或登录 Codex，不读、不存它的登录凭据。
- 不限制 Codex 自己的工具：线程不设沙箱（`danger-full-access`）、从不询问（`approvalPolicy: "never"`），它的命令与补丁以本用户的权限直接生效，不经 NeuroBook 的审批，也没有改动来源与撤销；NeuroBook 不另做自检与事后监控。用户在 Codex 里装的 MCP、技能、钩子与全局 `AGENTS.md` 照样生效。
- 第一版只有 Codex。

## 术语与参与者

- **外部对话**：NeuroBook 启动的一场 Codex 对话，对应一个 Codex 线程，有消息、标题与自己的记录。与[外部会话](external.md)不是一回事：外部会话没有消息，只承载工具调用的来源；每场外部对话有一个自己的外部会话。
- **轮**：用户发一句到 Codex 答完、停下或出错。
- **条目**：Codex 一轮里的一段回复、一次思考或一次工具调用。
- **记录**：NeuroBook 为外部对话存的事件，按先后编号（`seq`，从 1 起）。界面只按它画。
- **思考等级**：Codex 对每个模型各报一组支持的等级与一个缺省等级；名字由 Codex 定，以后会有新的。
- **额度窗口**：套餐在一段时间里能用多少。多长、有几个随套餐不同，由 Codex 报。
- **对话凭据**：NeuroBook 发给一个 Codex 线程的随机口令，放在 MCP 请求的 `Authorization` 头里，只在内存里。

## 输入与前置条件

- `nbook.agent` 与 `nbook.mcp-server` 都启用；本机能找到 `codex`，且它已登录。
- 设置 `nbook.agent/codexPath`（用户层，字符串，缺省空）：Codex 可执行文件的绝对路径；空时在 `PATH` 里找。
- 设置 `nbook.agent/codexModel`、`nbook.agent/codexEffort`（用户层，字符串，缺省空）：新对话默认的模型与思考等级；空是没有定，跟着 Codex 自己的配置。
- 远程合同 `nbook.agent/external-chats`（版本 1，服务端提供，浏览器调用）。
- 一句话最长 200000 个字符，不能只有空白。标题去掉两端空白后 1 到 200 个字符。

## 输出与可观察行为

1. **先看能不能用。** `prepare` 找到并启动 Codex、核对登录，交回能用（带模型清单与用户在 Codex 配置里写的模型、思考等级）或失败码（见“失败与恢复”）。已在运行时直接核对登录；程序的位置换了而没有对话在跑时，改用新的那个。没登录时不建线程。
2. **新建。** `create` 建一场空的外部对话，可绑一本已登记的作品（找不到得 `project-not-found`），绑定之后不能改；不启动 Codex。会话头写 `runtime: "codex"`，可带 `caller`（派出它的会话 id；第一版没有入口会写它，列表原样交回）。
3. **发一句。** `send` 先把用户的话写进记录、把对话标成在跑，应答，再开线程、交给 Codex；之后的失败写成这一轮出错，不丢用户的话。对话正在跑时得 `running`；归档的得 `archived`。没有标题时取这句话的第一行，最多 40 个字符。
4. **回复是流式的。** 回复与思考边到边写进记录，同一段每 100 毫秒至多写一条；一段说完时写下全文。停止、出错、进程崩溃时，已经到的部分都留着。
5. **只认自己的线程。** Codex 派的子代理用别的线程，它们的条目不进这场对话的记录，它们的一轮结束也不算这场对话的一轮结束。
6. **模型与思考等级。** 依次看这场对话选的、设置里的默认、用户 Codex 配置里写的、清单的缺省项，取第一个账号用得了的；思考等级同样依次看，取第一个所选模型支持的，都没有时用这个模型的缺省等级。每一轮都把两样明确交给 Codex；模型没有思考等级时不带等级。用自己配置的服务商、没有清单可核对时，照 Codex 的配置。
   - 新对话第一次说话时，实际用的两样写进会话头定下来：之后改设置里的默认只影响新对话。
   - `configure` 换这场对话的两样，下一轮起用；在跑时也能换，不影响正在跑的那一轮。重启后还在。
   - `create` 可以带上还没建对话时就选好的。选了还没说话的那两样和没发出去的字一样存在本机，刷新后还在；带着它建了对话就清掉。
7. **停止。** `stop` 请 Codex 中断这一轮，并撤下这场对话在等的审批（没有执行）。10 秒没有收口就按已停止记下，之后到的这一轮的条目不再收。没有在跑时什么也不做。
8. **接着聊。** 应用重启、Codex 空闲关掉或崩溃之后再发话，用原来的线程续上，Codex 记得前文。原线程在 Codex 那边已经没有了时，这一轮出错 `thread-gone`；记录还在，可以看、不能再聊。
9. **记忆隔离。** 每次开或续线程，先关掉这个线程的记忆（`thread/memoryMode` 为 `disabled`），并让线程不读用户的 Codex 记忆；关不掉时不发话，这一轮出错 `memory-not-isolated`。
10. **NeuroBook 的工具。** 线程的 MCP 配置带入口地址与对话凭据，凭据经标准输入交给 Codex，不出现在命令行与环境变量里。NeuroBook 的 MCP 起不来时线程不开，这一轮出错 `tools-unavailable`。
11. **工具卡。** Codex 调 NeuroBook 的工具时，请求带的条目号与它自己的条目对上，对话里只有一张卡，写着真实的工具、结果与失败码。带不来条目号时按没有对上处理：卡照画，只是没有工具标识。Codex 自带工具的调用也画卡。
    - **工作目录**：绑了作品的对话是作品目录，没绑的、作品已移出书架的是用户主目录。每次开或续线程都重新取，作品搬过地方时用新的。
    - **给 Codex 的说明**：帮作者写小说，也写代码、给出并运行终端命令、操作这台电脑；世界设定与剧情账优先用 NeuroBook 的工具，账本才前后一致；提醒它不要直接改作品的 `.nbook/`。
12. **审批。** 只管 NeuroBook 工具的写入，缺省不问（[`agent.permissions`](permissions.md) 输出 31）。判定、等待、到期（5 分钟）同 [`agent.external`](external.md) 输出 18，作用域收窄到这一场外部对话：选“本会话都批准”只对这一场有效，同一本书上的另一场与终端里的 Codex 照问；应用重启后重新问。审批与它的结局（批准、拒绝与附言、到期、取消）写进记录。
13. **审批卡在哪。** 对话正开着的窗口里，卡在对话的输入框位置；别的窗口与没开着这场对话的窗口里，是页面底部的审批卡（[`agent.external`](external.md) 输出 20），标题写 Codex 与作品名。哪一处先答都算，别处随之消失。
14. **列表。** `list` 交回全部外部对话：标题、作品、在跑与否、在等批准与否、上一轮是否出错或中断、有没有没看过的回复、归档与否、最近活动时间。改标题、归档、恢复不影响记录；在跑时归档与删除得 `running`。
15. **没看过的回复。** 一轮结束后，在有窗口看到（对话开着且可见）之前算没看过；`seen` 只进不退。
16. **删除。** 删掉 NeuroBook 里的记录，找不回；Codex 自己历史里的那一份不动，确认框里写明。
17. **读记录。** `read` 按 `seq` 分页交回，一页不超过 256 KiB（单条超过时单独成页）；订阅 `log` 从订阅起收到之后的每一条，断线重连后按最后的 `seq` 补读，不重不漏。
18. **在跑的工作。** 在跑的外部对话报给宿主（[`runtime.server-host`](../runtime/server-host.md) 的“在跑的工作”），关应用前会问。
19. **入口。** 视图“Codex”（`nbook.agent.external-chats`）默认在右栏、自己一个容器；命令“和 Codex 说话”（`nbook.agent.open-codex`）在两种模式里都能打开它，场景模式画不出它时切到 IDE 模式。有没看过的回复时入口带角标，写有几场。
20. **视图。** 标题区写当前对话的标题，点开是列表：搜索、按作品或全部、显示已归档的，行菜单有改名、归档或恢复、删除。新对话在发出第一句时才建立，绑定窗口开着的作品。没发出去的字按对话存着；重新打开页面回到上次开着的那一场。
21. **用不了时。** 视图打开时先核对能不能用；没装、自己填的程序位置无效、没登录、没启动成功时输入框锁住、模型下拉停用且不写上次的模型名，上方一张卡写原因和怎么办，带“重试”；没装时有官方安装说明；没装、位置无效与没启动成功时有“填写程序位置”（打开设置里的 Codex 一段）。设置里换了程序位置，看过 Codex 的窗口随即重新核对，对话与设置页写的一致。已有的对话照样能看。
22. **管理。** 设置窗口“外部 Agent”页最上面是 Codex 一段（分区 `nbook.agent.codex`）：能不能用、程序的路径与版本、登录的账号与套餐、程序的位置、新对话默认的模型与思考等级、额度。打开时查一次，“重新检查”在没有对话在跑时重启 Codex 再查，刚更新的版本、刚换的账号才认得到。选着的模型或等级用不了时仍写着它，并说新对话实际会用哪个；模型没有思考等级时等级停用并说明。这里查到能用，对话里的提示随之收起。
23. **额度。** `overview` 经 Codex 的 `account/rateLimits/read` 现取，交回每个额度窗口用了百分之几、多长、什么时候重置；个别模型另算的单列，带它的名字。界面每个窗口一条进度，写已用的百分比、还有多久重置与重置的时刻，窗口按长短起名（5 小时、每周、30 天）。没有取到、账号没有套餐额度各写一句，能再刷新；额度取不到不影响说话。
24. **对话里的入口。** 输入框旁的下拉列出账号用得了的模型，下面是所选模型支持的思考等级，不支持的模型没有这一项；末项打开设置里的 Codex 一段。“Codex 额度”按钮打开弹层，打开时取一次最新的，能刷新，Esc 关上。

## 状态与转换

| 当前 | 事件 | 结果 |
|---|---|---|
| 空闲 | `send` | 在跑 |
| 在跑 | Codex 答完 | 空闲，结局 `completed` |
| 在跑 | `stop` | 空闲，结局 `stopped` |
| 在跑 | Codex 报错，或开线程失败 | 空闲，结局 `failed` 带码 |
| 在跑 | Codex 进程意外退出 | 空闲，结局 `interrupted` |
| 在跑 | 应用停止或崩溃 | 下次启动时补记 `interrupted` |

时序与寿命：

- 全部外部对话共用一个 Codex 进程。没有一场在跑满 10 分钟就关掉它；下次发话再起。
- 应用停止时结束整棵 Codex 进程树；应用被强行结束时进程树也随之结束。
- 对话凭据随线程每次开或续重新发，进程结束、对话删除时作废。
- 同一场对话的记录按 `seq` 严格先后，用户的话在这一轮的任何条目之前。

## 副作用与数据

- 记录在状态根的 `agent/external-chats/<对话 id>/`：`header.json`（格式版本 1）与 `events.jsonl`（一行一条，只追加）。末尾写了一半的行在下次启动时丢掉；读不懂的会话头不列出、不改写、写诊断。会话头里的 `model`、`effort` 是这场对话定下的模型与思考等级，可以没有。
- 账号的邮箱、套餐与额度只在窗口里显示，不存盘、不进诊断。
- Codex 自己的线程存档在用户的 Codex 目录里，NeuroBook 不直接写它；这些线程会出现在用户的 Codex 历史里。
- 工具结果的文字超过 32 KiB 时记录只留开头。

## 失败与恢复

`prepare` 的失败与一轮出错的原因用同一组码：

| # | 码 | 触发 | 界面上说 |
|---|---|---|---|
| 1 | `invalid-path` | `codexPath` 填了，但它不是能运行的文件；不退回去用 `PATH` 里的 | 自定义 Codex 路径无效：改对或清空它；给“填写程序位置”与重试 |
| 1 | `not-installed` | `codexPath` 空着，`PATH` 里找不到 Codex | 没找到 Codex：装好并登录一次再来；给官方说明与重试 |
| 2 | `not-logged-in` | 没有账号，或请求得 401 | 在终端运行 `codex login`；给重试 |
| 3 | `usage-limit` | 套餐额度用完或限流 | 额度用完了；知道时写什么时候恢复 |
| 4 | `model-unavailable` | 账号用不了这个模型 | 请在输入框里换一个模型 |
| 5 | `tools-unavailable` | NeuroBook 的 MCP 起不来 | NeuroBook 的工具没有接上 |
| 6 | `memory-not-isolated` | 线程的记忆关不掉 | 这一版 Codex 不能单独关掉记忆，请更新 Codex |
| 7 | `thread-gone` | 要续的线程不在了 | 这场对话在 Codex 那边已经没有了，请新开一场 |
| 8 | `network` | 连不上 Codex 的服务 | 检查网络后再发一次 |
| 9 | `start-failed` | 进程起不来或握手失败 | Codex 没有启动成功；给重试 |
| 10 | `failed` | 其余 | 写出 Codex 的原话 |

合同失败码：`not-found`、`running`、`archived`、`project-not-found`、`invalid-title`、`agent-stopping`。任何一种失败都不丢已有记录，直接再发一句就是重试。

## 边界与兼容

- **owner**：`nbook.agent` 管进程、线程、记录、审批与合同；`nbook.mcp-server` 只按凭据认出对话（[`agent.mcp-server`](mcp-server.md) 输出 4）。
- **信任边界**：Codex 发来的都按外部输入解析，认不出的通知忽略，认不出的请求回错误；它来要的命令与补丁一律同意（从不询问时本不该来），MCP 服务器向用户提问回拒绝，其余的提问回不支持。Codex 与终端里直接运行的 `codex` 一样可信。
- **协议**：依赖 `codex app-server` 的 `thread/memoryMode/set`，它要握手声明实验接口。模型清单取自 `model/list`，额度取自 `account/rateLimits/read`，模型与思考等级随 `turn/start` 的 `model`、`effort` 交出。在 codex-cli 0.166.0 上核对过。
- **已知限制**：Windows 与 macOS 没有实机验过；Codex 的 Code Mode 里跑的脚本不作为条目发出来，界面只看得到它调的工具；用户在 Codex 里续聊同一线程时，多出来的轮不补进记录；Codex 自己的工具不经 NeuroBook，`.nbook/` 控制目录的保护（[`agent.builtin-tools`](builtin-tools.md)）管不到它，只在给它的说明里写明不要直接改，说明不是强制；额度只在打开弹层、打开设置页与刷新时取，不会自己更新；子代理用的模型由 Codex 定。

## 验收与 Smoke

1. 建一场绑作品的对话、发一句：流式回复、读正文的工具卡、审批设成“执行前先问”时改正文的审批卡带改前改后；批准前文件不变，批准后改变，对话里一张卡写着成功。
2. 同样先问时拒绝并写附言：文件不变，Codex 收到附言，记录里有这次拒绝。
3. 同样先问时两场对话同在一本书上：在一场选“本会话都批准”，另一场再写仍然问。
4. 说到一半停止：半截回复留着、标已停止；审批在等时停止，卡消失、文件不变。
5. 重启应用后：记录与之前一字不差，再发一句续的是原来的线程，且又关了一次记忆。
6. 说到一半杀掉 Codex 进程：标已中断，再发一句能续上。应用在一轮中被强行结束：下次启动标已中断。
7. 没装、自己填的位置无效、没登录、额度用完、模型不可用、工具没接上、线程没了：各得对应的说法；没登录时不建线程。
8. 子代理的回复与它的一轮结束不影响主对话。
9. 归档、恢复、改名、删除；在跑时归档与删除被拒。
10. 一个窗口在看、另一个窗口没开：回复结束后列表上没有没看过的标记；都没开着时有。
11. 应用停止后没有残留的 Codex 进程；空闲 10 分钟后进程关掉，再发话照常。
12. 选模型与思考等级：新对话里先选、对话中途换、重启后，交给 Codex 的都是选的那两样；没有思考等级的模型不带等级、界面上没有这一项；改设置里的默认只影响新对话；新对话里选好还没说话，刷新后还在。
13. 设置里的 Codex 一段：能用时写着版本、账号、额度窗口；没装、没登录、额度没取到、API 密钥账号各有说法；登录后重新检查就好了，对话里的提示随之收起。
14. 从输入框旁打开额度弹层：看得到每个窗口用了多少、什么时候重置；刷新拿到新的数。
15. 线程的沙箱是 `danger-full-access`、从不询问，工作目录是绑定作品的目录，没绑作品时是用户主目录；续线程时同样如此，而且又关了一次记忆。

Smoke：生产构建、真实 Chrome 与假的 `codex app-server` 走完验收 1、4、5、12 到 14；本机登录的真 Codex 走一次“列出文件、改一句、批准”。

## 实现合同

- **公开入口**：`nbook/plugins/agent/shared/external-chats`（远程合同 `nbook.agent/external-chats`、记录与列表的形状、失败码）；`nbook/plugins/agent/shared/contracts` 的服务 `externalAgentKey`（MCP 入口按凭据认出对话）。
- **owner 与依赖方向**：`nbook.agent` 持有 Codex 进程、线程、记录与合同的提供方（`backend/external-chats/`）和视图（`web/external-chats.ts`）；工具执行与审批复用[外部会话](external.md)的那一套，`nbook.mcp-server` 只依赖 `externalAgentKey`，不知道 Codex。对话画面用 `@notnotype/nb-agent-ui`，它不知道 Codex。
- **关键不变量**：
  - 界面上写的模型与思考等级就是交给 Codex 的：两边用同一个 `resolveRuntime`（输出 6，`chats.test.ts`“先看这场选的”、`external-chats-view.test.ts`“新对话里先选好”）。
  - 关掉线程的记忆成功之前不交给 Codex 任何话（输出 9，`chats.test.ts`“每次开线程先关掉它的记忆再交话”“记忆关不掉就不发话”）。
  - 用户的话先落记录再开线程，任何失败都不丢它（输出 3，`chats.test.ts`“先记用户的话再记回复”“失败各有说法”）。
  - 只收自己线程的条目与收口（输出 5，`chats.test.ts`“子代理线程的回复与它的一轮结束都不进来”）。
  - 审批与“本会话都批准”的作用域是一场对话，不是客户端名（输出 12，`external-chats.test.ts`“本会话都批准只对这一场有效”）。
  - 应用停止后没有残留的 Codex 进程（验收 11，`external-chats.test.ts`“重启应用”）。

## 证据

- 批准依据：开发者 2026-12-22 的四条决定（独立的对话、照官方原版直接启动并隔离记忆、放开经审批改正文、界面复用）；不设沙箱、工作目录是作品目录、说明放开写代码与命令依据开发者 2026-12-25 的决定（解除 Agent 多余限制，记忆隔离保留）；输出 6、22 到 24 依 2026-12-24 的派单 Item 124（选模型与思考等级、独立管理、合规读取额度），具体设计待开发者确认，设计见 [w00074 t01](../../../.agents/works/w00074-external-agent-sessions/tasks/t01-eval-and-prototype/design.md)。
- 实现入口：[`external-chats.ts`](../../../packages/neuro-book/src/plugins/agent/shared/external-chats.ts)、[`chats.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/chats.ts)、[`codex.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/codex.ts)、[`process.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/process.ts)、[`rpc.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/rpc.ts)、[`store.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/store.ts)、[`remote.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/remote.ts)、[`external-chats.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-chats.ts)、[`external-chat-messages.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-chat-messages.ts)、[`codex-status.ts`](../../../packages/neuro-book/src/plugins/agent/web/codex-status.ts)、[`CodexPage.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/CodexPage.vue)、[`CodexUsage.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/CodexUsage.vue)、[`ExternalChatsHost.vue`](../../../packages/neuro-book/src/plugins/agent/web/ExternalChatsHost.vue)、[`ExternalChatsPanel.vue`](../../../packages/neuro-book/src/plugins/agent/web/ExternalChatsPanel.vue)
- 合同测试：[`chats.test.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/chats.test.ts)、[`external-chats.test.ts`](../../../packages/neuro-book/src/plugins/agent/external-chats.test.ts)、[`external-chats-view.test.ts`](../../../packages/neuro-book/src/plugins/agent/external-chats-view.test.ts)、[`external-chat-messages.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-chat-messages.test.ts)、[`CodexPage.dom.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/components/CodexPage.dom.test.ts)、[`codex-usage-text.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/codex-usage-text.test.ts)
- Smoke：[`external-chats.e2e.ts`](../../../packages/neuro-book/e2e/external-chats.e2e.ts)（生产构建、真实 Chrome 与假的 `codex app-server`）。本机登录的 codex-cli 0.166.0 于 2026-12-23 在服务端一层走过一次：列出文件、改一句、批准后文件改变，进程重开后续聊记得前文。
