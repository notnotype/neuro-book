---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: agent.external
owners:
  - nbook.agent
---

# 外部 Agent 调用工具

## 目标与非目标

让不在 NeuroBook 里的 Agent（Claude Code、Codex 等）在终端里用 `nbook` 命令调用 NeuroBook 的工具：读写作品与设定、管理作品。应用在运行时，外部调用与应用内 Agent 走同一套工具、同一条写入通道与同一种来源记录，写入过同一套权限规则与审批（输出 18）；外部 Agent 看到的是工具的结果，不是应用内的对话。

明确不承诺：

- 不是应用内 Agent 的另一个入口：外部会话没有对话、没有 Profile 提示词、不运行模型，也不出现在会话列表里。
- 不提供应用外的第三方进程直接调用任意工具：只有声明开放的工具可调，调用方式只有本 Spec 的远程合同。
- 不在服务端保存调用结果与调用记录；结果丢了（链路断开）靠重发同一调用号与读回确认补救，不靠服务端查询。
- 不做认证：本地进程均可调用，保护随认证插件的现状（见 [`runtime.server-host`](../runtime/server-host.md) 的已知限制）。
- 不改工具本身的合同；各工具的行为以它们各自的 Spec 为准（例如 [`canon.agent-tools`](../canon/agent-tools.md)、[`runtime.projects`](../runtime/projects.md)）。
- 命令行的各子命令与退出码见 [`runtime.cli`](../runtime/cli.md)；本 Spec 只写远程合同与外部会话的行为。

## 术语与参与者

- **外部 Agent**：在终端里调用 `nbook` 的 Agent 进程或人。
- **客户端名**：调用方自报的名字（命令行 `--client` 或环境变量 `NBOOK_CLIENT`），只用于区分外部会话，不是身份认证；认不出的客户端都记作 `shell`，共用一个会话。
- **外部会话**：`nbook.agent` 为一对 (客户端名, 作用域) 建立的会话，id 形如 `external-` 加 16 位十六进制，相同的 (客户端名, 作用域种类, 作品 id 或工作目录真实路径) 总得到同一个 id。它只承载工具调用的来源与产物，没有对话。
- **作用域**：外部会话绑定一本作品（`project`），或没有作品时绑定调用方的工作目录（`cwd`，写作品的工具此时要求显式给出 `project` 参数）。
- **开放工具**：工具声明里标了 `external: true` 的工具，且声明里没有 `invokes`、`foreground`、`finish`，也没有 `codeCallable: false`。只有开放工具能被外部调用。
- **调用号**（`callId`）：外部 Agent 给一次调用起的编号，满足 `^[A-Za-z0-9_-]{8,64}$`。同一个调用号重发等于重新执行同一次调用。
- **调用标识**（`invocation`）：`<外部会话 id>:<调用号>`；写入层按它去重。
- **外部调用合同**：远程合同 `nbook.agent/external`（版本 1，提供方 `server`，调用方 `tui`）：方法 `open`、`tools`、`call`、`context`、`resolve`。命令行经实例认领的 `hello` 找到实例，再以 `tui` 身份经 RPC 调用。
- **并发等级**：开放工具对一次调用声明的 `shared`（可与同类并行）或 `exclusive`（独占）；没声明的按 `exclusive`。

## 输入与前置条件

- 应用在运行，且认领它的状态根上有 `nbook.agent` 提供外部调用合同（否则见失败码 `agent-unavailable`）。
- 设置 `nbook.agent/externalCalls`（用户层，布尔，缺省开）：关闭时 `call` 一律失败 `external-disabled`；`open`、`tools`、`context`、`resolve` 不受影响。该设置显示在“外部 Agent”页，写入的审批方式（输出 18）排在它下面。
- `open` 的输入：客户端名、作用域（作品引用或绝对工作目录）。
- `call` 的输入：外部会话 id、工具 id 或提供方名、参数对象、调用号，可选取消。参数对象的形状由工具的参数 schema 决定。

## 输出与可观察行为

1. **建立与找回外部会话（`open`）。** 输入客户端（名字与可选版本；名字带控制字符、看不见的排版字符或只有空白时得 `invalid-client`）、工作目录、作品引用（可空）、已有的外部会话 id（可空）；返回外部会话 id、作品信息（作品 id、名字与路径，或无作品）与 `created`（只在这一次真的新建了会话时为真）。作品引用写法同 [`runtime.projects`](../runtime/projects.md) 输出 25：id、短名或绝对路径，路径落在作品目录里也算那一本；找不到得 `project-not-found`。作品不空时键是（客户端名、作品 id），在作品里进子目录仍是同一个会话；作品为空时键是（客户端名、工作目录的真实路径）；两者都没有得 `missing-key`。同一 (客户端名, 作用域) 重复 `open` 得到同一个会话，不新建第二个。给了已有的会话 id 时不按作用域找，只核对它是外部会话（否则 `not-external-session`），返回它绑定的作品，`created` 为假。同时到达的几个 `open` 合并成正在进行的那一次建立，只有发起建立的那一个得到 `created: true`，其余得到同一个 id 与 `created: false`。建立遇到 `session-busy`（同一会话正被别处写入）时按 50、100、200、400、800 毫秒退避重试，仍失败则原样返回该失败码；会话记录没写完整、补不好时得 `session-incomplete`；`nbook.agent` 正在停止时得 `agent-stopping`。
2. **外部会话的归属。** 外部会话的 `owner` 是 `nbook.agent` 自己（`{plugin: "nbook.agent", id: <会话 id>}`）；任何方法收到的会话若不是外部会话，失败 `not-external-session`。外部会话不出现在会话列表里；对它做归档、改 Profile、回退、切分支都失败 `owned-session`（见 [`agent.sessions`](sessions.md)）。
   外部对话（[`agent.external-sessions`](external-sessions.md)）每一场另有自己的外部会话，键是对话的 id，不与同名客户端在同一本书上的外部会话合用，所以记住的批准也不通用。
3. **外部会话的 Profile。** 外部会话使用隐藏的内置 Profile，没有任何缺省工具：它只提供来源与归属，不让外部 Agent 获得任何本来没有开放的工具（见 [`agent.builtin-profiles`](builtin-profiles.md)）。
4. **工具清单（`tools`）。** 只列开放工具，每项含工具 id、提供方名（命令行用的短名）、所属插件、说明、参数 schema、返回说明（可有）、效果等级（声明为固定值时给该值，按参数求值时给 `varies`）、分组（可有）与是否按作品使用的标记。所属插件未启用的工具不列出。
5. **调用（`call`）的校验顺序。** 依次检查：设置 `externalCalls` 是否开（`external-disabled`）、调用号格式（`invalid-call-id`）、会话 id 的形状（`not-external-session`）、工具是否开放（`not-external-tool`，诊断里写明原因 `external-unsupported`；工具不存在时不排队，只先核对会话归属，再给这个码）。这几项不用等，失败都不执行工具、不占并发位。之后进入同一会话的锁排队（输出 7），拿到锁才读会话头核对归属（`not-external-session`），再按 schema 校验参数：参数不合格以 `status: "error"`、`code: "invalid-arguments"` 的结果交回（不是合同失败，回话含前几处问题的位置与原因），工具不执行，但这一步已经排过队、占过并发位。工具在排队期间被撤回（插件停用）同样得 `not-external-tool`。
6. **效果等级按本次参数求出。** 按参数求等级的函数抛错时用工具声明里的等级，并记一条诊断；应用内 Agent 同样（`nbook.agent` 的工具层先吞掉求值的异常，内核按 `exec` 兜底的那一步走不到，见 [`harness.runtime`](../harness/runtime.md) 的工具执行输出）。
7. **并发。** 同一外部会话内，`shared` 的调用并行，`exclusive` 的调用独占：独占调用等在它之前已开始的调用全部结束，它之后到达的调用等它结束。排队严格先到先得，不插队；排队中的调用被取消时直接离队、不执行，该调用得 `call-cancelled`（取消它的调用方多半已断开，看不到）。没声明并发等级的调用按 `exclusive`。不同外部会话互不影响。
8. **执行上下文。** 外部调用没有对话：工具里的“向用户提问”“调用别的工具”“在子上下文里运行”都不可用（开放工具的判据已排除依赖它们的声明），读取会话内状态的 `read` 总得到空。工具看到的来源是 `{kind: "agent", session: <外部会话 id>}`，与应用内 Agent 的来源形状一致，写入的修订里按它归因；调用号不在来源里，只在写入的请求 id 里（输出 11）。
9. **结果。** 返回 `{status, code?, text, details?, effect, truncated?, artifact?}`：`status` 是 `ok` 或 `error`，失败时 `code` 是工具给的错误码，`text` 是工具回话；`effect` 是这一次按参数算出的等级。工具抛出的异常按工具失败返回，`code` 为 `tool-threw`，不让调用失败成链路错误。
10. **大结果。** 编码后超过 512 KiB 的结果存为会话的产物（地址 `sessions://<会话>/home/artifacts/…`），回话里的 `text` 截成 64 KiB 并带 `truncated: true` 与 `artifact` 地址，`details` 丢弃；小结果原样返回。
11. **写入的去重。** 工具的写入按请求 id `agent:<外部会话 id>:<调用标识>` 提交；同一调用号重发时写入层认出请求 id，不重复写（内容相同返回原结果；换了内容得 `request-id-reused`，由写入通道的幂等合同决定）。服务端不另存调用结果。
12. **声明义务。** 标了 `external: true` 且效果不总是 `read` 的工具，声明承诺：用同一个调用标识重新执行不会重复写入。这一条由工具的 Spec 与测试保证，不由外部调用层检查。
13. **取消与超时。** 调用方断开或取消时，排队中的调用离队；已在执行的调用不被打断，结果丢弃，调用方不知道是否生效，要读回确认（见 [`runtime.cli`](../runtime/cli.md) 的 `unknown-outcome`）。
14. **上下文（`context`）。** 返回外部会话绑定的作品、作品的规则文件（每项含地址、本机路径、是否存在，存在时含正文，正文超过 32 KiB 时截到 32 KiB，按字符边界）与作品和写作两份指引的正文（不是地址）；不含对话内容。
15. **地址解析（`resolve`）。** 把一个资源地址（如 `projects://<短名>/…`、`sessions://…`）解析成本机文件路径；只读，不受设置 `externalCalls` 影响。不能解析时按原因失败：地址写法不对 `invalid-address`，地址要作品而会话没有 `no-project`，没有这个地址对应的东西 `not-found`，不允许外部读取 `address-denied`。
16. **诊断。** 效果不是 `read` 的 `call` 写一条诊断 `external-call`：会话、工具、调用号、状态与错误码；不写参数与结果。`read` 的调用不写。
17. **设置关闭的即时性。** 设置关闭后新到的 `call` 立即失败；已经在执行或排队的调用不受影响，继续完成。在等批准的立即以 `external-disabled` 结束，不执行。
18. **审批。** 参数校验之后、执行之前，按 [`agent.permissions`](permissions.md) 输出 31 判定，命令行与 MCP 的调用一样；审批模式缺省是都放手，不问。放行的直接执行；规则拒绝的得 `rule-denied`。要问用户的，在 NeuroBook 的每个窗口里出一张审批卡（输出 20），调用等着：
    - 等待时不占会话锁，同一会话的其它调用照常；批准后重新排队，轮到时再核对一次总开关与工具，然后执行。
    - 批准后执行；拒绝得 `user-denied`，用户的附言写在回话里。
    - 满 5 分钟没有人应答得 `approval-expired`，回话请外部 Agent 告诉用户打开 NeuroBook 处理后再试。没有窗口开着时一样：不自动放行，也不留着以后执行；等待期间打开的窗口能看到这张卡并应答。
    - 调用方取消或断开得 `call-cancelled`；应用停止得 `agent-stopping`。
    - 应用开始停止之后才走到询问的调用不出卡，立即得 `agent-stopping`。
    - 除了批准，每一种结局都表示这一次调用没有执行工具，审批卡随之消失；之后到达的应答不起作用。
    - 选“本会话都批准”时，同一外部会话里等着的、同一工具且记住的范围相同的其它审批一起批准。
    - 等级不是 `read` 的调用带 `resend: true`（输出 19）而没有得到批准时，以上各码都换成 `unknown-outcome`：这一次没有执行，但上一次可能已经写了，回话写明原因并请调用方先读回。
19. **重发与不承诺重发安全的工具。** `call` 的输入可带 `resend: true`，表示这是用同一调用号再发一次。声明写 `external: "once"` 的工具照常开放，但带 `resend` 时不执行，得 `status: "error"`、`code: "resend-refused"`，回话请调用方先读回，确认没有写进去再去掉调用号重新调用。`external: true` 的工具带 `resend` 照常执行。输出 12 的承诺只对 `external: true`。
20. **审批卡。** 有外部调用在等批准时，书架页与工作台页的底部居中、状态栏上方出现停靠的审批卡（右下角是通知与收起的写作助手，会盖住它），内容与按钮同对话里的审批（[`agent.conversation`](conversation.md) 输出 11、12、63、73），标题写是哪个客户端、哪本作品。“本会话都批准”在这里写成“本次运行期间都批准”：它的范围是这个客户端名在这本作品上的全部调用，到应用重启为止。客户端名随建会话记进它的日志。几张时一次显示一张，能翻页，能收成一条；不抢焦点，出现时有读屏播报。一个窗口应答了，别的窗口随之消失。[外部对话](external-sessions.md)的审批在正开着那场对话的窗口里画在对话里，不在这里重复。
21. **没有作品也没有工作目录。** `open` 两样都不给时按客户端名建立一个不绑作品的外部会话，取代 `missing-key`。
22. **图片。** 工具交回的图片不进远程合同的结果，回话写明有几张、用 `nbook path` 取本机路径；应用内的调用方（[`agent.mcp-server`](mcp-server.md)）拿得到图片。
23. **写入留下的依据。** 外部调用经文件工具改文件时，文件服务的记账者收到这次写入的来源（外部会话与调用标识）与改前改后的内容，与应用内 Agent 的写入是同一条通道。
24. **清单按会话给。** `tools` 里的参数 schema 是那个会话实际校验用的一份：没有作品时带书的工具的 `project` 列为必填。

## 状态与转换

| 当前 | 事件 | 结果 |
|---|---|---|
| 无外部会话 | `open` | 建立，返回 id |
| 有外部会话 | `open`（同作用域） | 返回同一个 id |
| 排队 | 前面的调用结束、并发规则允许 | 开始执行 |
| 排队 | 调用方取消 | 离队 |
| 执行 | 工具返回或抛错 | 结果返回，释放并发位 |
| 外部调用开 | 设置改为关 | 新 `call` 失败 `external-disabled`，在途不受影响 |

## 副作用与数据

- 外部会话以普通会话的形态落盘在会话库里（没有对话条目，只有归属与产物），应用重启后同一 (客户端名, 作用域) 找回同一个会话。
- 工具的写入照常经各自的写入通道，修订里的来源是外部会话（调用号在写入的请求 id 里，不在来源里）。
- 大结果的产物放在会话的产物目录里，随会话保留；不另设清理。
- 服务端不记录调用的参数与结果，只有 `external-call` 诊断。

## 失败与恢复

下表是本合同给出的失败码；工具自己的失败码（如 `canon_write` 的各种写入失败、`invalid-arguments`）原样透传。

| # | 码 | 触发 | 回话与恢复 |
|---|---|---|---|
| 1 | `external-disabled` | 设置 `externalCalls` 关 | 说明在哪里打开；不执行 |
| 2 | `not-external-session` | 会话不是外部会话，或不存在 | 先 `open`；不执行 |
| 3 | `invalid-call-id` | 调用号不符合格式 | 说明格式；不执行 |
| 4 | `not-external-tool` | 工具不存在、未开放，或声明里有不允许的字段 | 回话提示运行 `nbook tool list` 看可用的开放工具（合同失败不带详情）；标了 `external` 却不合判据时诊断带 `external-unsupported` |
| 5 | `invalid-arguments` | 参数不符合 schema（以 `status: "error"` 的结果交回，不是合同失败） | 回话含前几处问题的位置与原因；不执行 |
| 6 | `session-busy` | 建立会话时同一会话正被写入且重试用尽 | 稍后重试 |
| 7 | `owned-session` | 对外部会话做归档等会话管理操作 | 外部会话由 `nbook.agent` 管理 |
| 8 | （并入第 5 条） | 无作品的作用域下带书的工具缺 `project`：声明里 `project` 必填，按第 5 条的 `invalid-arguments` 拒绝，同没有所属书的内部会话（[`agent.permissions`](permissions.md) 输出 29） | 按回话补上 `project` 重试 |
| 9 | `project-not-found` | `project` 找不到 | 回话提示运行 `nbook project list` 看已登记的作品 |
| 10 | `missing-key` | `open` 既没有作品也没有工作目录 | 带上工作目录或作品重试（命令行不会发出这样的请求，映射成 `usage`） |
| 11 | `session-incomplete` | `open` 时会话的记录没写完整、实例补不好 | 请用户看一下 NeuroBook 的诊断 |
| 12 | `agent-stopping` | `nbook.agent` 正在停止 | 稍后重试（命令行映射成 `agent-unavailable`） |
| 13 | `call-cancelled` | 排队中的 `call` 被取消，没有执行 | 可以重发 |
| 14 | `invalid-address`、`no-project`、`not-found`、`address-denied` | `resolve` 的地址写法不对、要作品而会话没有、没有这个地址对应的东西、不允许外部读取 | 按回话改地址 |
| 15 | `rule-denied`、`user-denied`、`approval-expired`、`intercept-failed` | 规则拒绝、用户拒绝、没人应答、判定出错（都以 `status: "error"` 的结果交回） | 没有执行；按回话换个做法，或请用户处理后再试 |
| 16 | `resend-refused` | 重发了 `external: "once"` 的工具（以结果交回） | 这一次没有执行；先读回确认，确实没写进去再去掉调用号重新调用 |
| 17 | `unknown-outcome` | 重发的写入调用没有得到批准（以结果交回） | 上一次可能已经写了；先读回确认 |

调用方断开、超时或应用重启发生在 `call` 之后时，调用方不知道是否生效：用同一调用号重发是安全的（写入按请求 id 去重），或先读回确认。命令行把这类情形统一报 `unknown-outcome`（见 [`runtime.cli`](../runtime/cli.md)）。

## 边界与兼容

- **owner**：`nbook.agent`。远程合同的传输、认领与重连属于 [`runtime.server-host`](../runtime/server-host.md)；工具声明字段 `external` 属于 [`agent.contributions`](contributions.md)；命令行属于 [`runtime.cli`](../runtime/cli.md)。
- **合同版本**：远程合同 `nbook.agent/external` 为版本 2（相对版本 1：重发要标明、`open` 的语义与错误码都变了）；调用方与实例版本不同时是否继续，由命令行按 [`runtime.cli`](../runtime/cli.md) 的版本差异规则处理：旧的 `nbook` 连新应用（或反过来）得到版本不符，要一起更新，不能带着旧的重发规则写文件。
- **首批开放工具**：设定工具 `canon_lookup`、`canon_tree`、`canon_read`、`canon_write` 与剧情的方法，以及作品管理的 `project_list`、`project_info`、`project_check`、`project_create`、`project_add`、`project_fix`（见各自 Spec）。另有内置的 `read`、`grep`、`glob`（`external: true`）与 `write`、`edit`（替换写法，`external: "once"`，[`agent.builtin-tools`](builtin-tools.md)）。其它工具默认不开放；`shell`、`ask`、`switch_mode`、hashline 写法的 `edit` 不开放。
- **已知限制**：本地的任何进程都能调用外部合同，保护随认证插件的现状；`read` 总得到空，依赖会话内状态的工具不能开放；大结果的产物没有单独的清理；服务端不保存结果，丢结果靠重发或读回。能不能撤销与自己的 Agent 相同：设定与剧情的写入能按修订还原；正文等文件的写入目前在应用里不能还原，只留下输出 23 的依据。审批不是安全边界：调用方的身份是自报的，本机的恶意进程能绕过它。

## 验收与 Smoke

1. **建立与找回。** 同一客户端名、同一作品两次 `open` 得到同一个会话 id（`external-` 加 16 位十六进制），应用重启后仍相同；换客户端名或换作品得到不同的 id。
2. **并发 `open`。** 同时发 5 个相同的 `open`，只建立一个会话，5 个调用都拿到同一个 id。
3. **不出现在列表。** 外部会话不出现在会话列表里；对它归档、改 Profile、回退、切分支都得到 `owned-session`。
4. **只列开放工具。** `tools` 的结果只含开放工具；某个工具的声明里加 `invokes` 后它从清单里消失，调用它得到 `not-external-tool`。
5. **校验顺序与不执行。** 关闭设置后 `call` 得到 `external-disabled` 且没有写入；打开后坏调用号得到 `invalid-call-id`（同时给了不是外部会话的会话 id 也先得这个码）；参数缺必填项得到 `status: "error"`、`code: "invalid-arguments"` 的结果，工具没有被执行。
6. **读写锁。** 两个 `shared` 调用并行执行；一个 `exclusive` 调用等先到的调用结束，后到的调用等它结束；排队中的调用被取消后不执行，也不挡后面的调用。
7. **大结果。** 一个返回约 1 MiB 文字的开放工具：结果带 `truncated: true` 与 `artifact` 地址，`text` 不超过 64 KiB，`details` 缺省；地址能读到完整内容。
8. **重发不重复写。** 同一调用号两次调用 `canon_write`，作品里只多一条修订；第二次的回话是写入层的幂等回话。
9. **来源。** 外部调用写下的修订，来源是外部会话，调用号只出现在写入的请求 id 里。
10. **工具抛错。** 工具抛出异常时返回 `status: error`、`code: tool-threw`，调用本身不失败。
11. **设置关闭的即时性。** 一次长调用执行中把设置关掉：它正常完成；之后新的 `call` 失败。
12. **审批。** `ask` 下 `write project://…`：出一张卡，等待期间同一会话的 `read` 照常返回；批准后文件写入，拒绝、到期、取消、关总开关、停止应用各得对应的码且文件没变。用户规则拒绝 `write` 时不出卡，得 `rule-denied`；缺省的 `yolo` 下不出卡。写 `session://` 不出卡。
13. **记住。** 选“本会话都批准”后同一外部会话再写不问，换客户端名照问，重启应用后照问。
14. **重发。** `edit` 把“甲”换成“甲乙”，再带 `resend: true` 发一次：得 `resend-refused`，文件里只有一个“乙”；`canon_write` 带 `resend: true` 照验收 8；`canon_write` 批准并写入后带 `resend: true` 再发、用户拒绝，得 `unknown-outcome` 而不是 `user-denied`。
15. **停止。** 有卡在等、另有一个写入还在排队时停止应用：两个调用都得 `agent-stopping`，停止不等满排空上限，退出码 0。
16. **依据。** 外部 `write` 批准后，文件服务的记账者收到的来源是这个外部会话，带改前与改后的内容。

Smoke：真实应用在运行时，用 `nbook tool call` 写一条设定、再 `nbook tool call` 读回，核对修订来源。

## 实现合同

- **公开入口**：`nbook/plugins/agent/shared/external`（远程合同 `agentExternalContract`、调用号与会话 id 的格式、结果上限常量、开放判据 `externalProblem`）；命令行经实例认领的 `hello` 以 `tui` 调用方调用。`nbook/plugins/agent/shared/external-approvals`（远程合同 `externalApprovalsContract`，窗口的审批卡用）；`nbook/plugins/agent/shared/contracts` 的服务 `externalAgentKey`（应用内的调用方用，即 MCP 入口）。
- **owner 与依赖方向**：`nbook.agent` 持有外部会话与 `nbook.agent/external` 的提供方（`backend/external/`：`sessions.ts` 建立与找回会话、`lock.ts` 会话读写锁、`call.ts` 校验与执行、`remote.ts` 合同五个方法的装配、`approvals.ts` 与 `approvals-remote.ts` 等批准与审批事项、`agent.ts` 应用内的服务）；浏览器入口的 `web/external-approvals.ts` 与 `ExternalApprovals.vue` 是审批卡；执行复用同一个工具包装（`AgentTools`）与 nb-harness 的 `kernel/tool-call`，不另写一套。工具声明字段 `external` 由贡献点定义（`agent.contributions`），各开放工具的行为归各自的插件；命令行（`src/cli/external.ts`、`tool.ts`）只依赖合同，不依赖 `nbook.agent` 的内部。
- **关键不变量**：
  - 一个外部会话上的工具执行只受 `SessionLock` 约束：`shared` 并行、`exclusive` 独占、先到先得不插队，排队中的取消当场离队（输出 7，`backend/external/lock.test.ts`、`external.test.ts`“会话锁”“到达顺序”）。
  - 服务端不存结果、不按调用号去重：重发的去重只靠写入层按请求 id `agent:<会话>:<invocation>` 认出（输出 11，`canon/agent-external.test.ts`“同一个调用号重发不重复写入”）。
  - 同一 (客户端名, 作用域) 总得到同一个会话 id，并发 `open` 只有一个建立（输出 1，`backend/external/sessions.test.ts`、`external.test.ts`“二十个并发的 open”）。
  - 编码后超过 512 KiB 的结果转成产物，`text` 只留 64 KiB 的头（输出 10，`external.test.ts`“结果超过上限”）。
  - 等批准的寿命不长于调用：取消、断开、关总开关、服务端开始停止都当场撤下审批事项、结束调用、不执行（输出 17、18，`external-approvals.test.ts`）。

## 证据

- 批准依据：[w00035 t01 计划（草稿 5，2026-12 定稿）](../../../.agents/works/w00035-nbook-cli/tasks/t01-design/plan.md)与同目录开发者决定；审批、重发、审批卡与图片（输出 17 到 24 等）依据 [w00072 t01 计划](../../../.agents/works/w00072-mcp-server/tasks/t01-design-and-impl/plan.md)（开发者 2026-12-20 的答复）。
- 实现入口：[`call.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external/call.ts)、[`lock.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external/lock.ts)、[`remote.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external/remote.ts)、[`sessions.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external/sessions.ts)、[`approvals.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external/approvals.ts)、[`approvals-remote.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external/approvals-remote.ts)、[`agent.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external/agent.ts)、[`external-approvals.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-approvals.ts)、[`external.ts`](../../../packages/neuro-book/src/plugins/agent/shared/external.ts)、[`external.ts`](../../../packages/neuro-book/src/cli/external.ts)、[`tool.ts`](../../../packages/neuro-book/src/cli/tool.ts)
- 合同测试：[`external.test.ts`](../../../packages/neuro-book/src/plugins/agent/external.test.ts)、[`call.test.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external/call.test.ts)、[`lock.test.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external/lock.test.ts)、[`sessions.test.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external/sessions.test.ts)、[`external-approvals.test.ts`](../../../packages/neuro-book/src/plugins/agent/external-approvals.test.ts)、[`ExternalApprovals.dom.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/components/ExternalApprovals.dom.test.ts)、[`external.test.ts`](../../../packages/neuro-book/src/cli/external.test.ts)、[`agent-external.test.ts`](../../../packages/neuro-book/src/plugins/canon/agent-external.test.ts)
- Smoke：[`external.test.ts`](../../../packages/neuro-book/src/cli/external.test.ts)（`bun test src/cli/external.test.ts`，真实实例上 `nbook tool call` 写一条设定再读回）、[`agent-external.test.ts`](../../../packages/neuro-book/src/plugins/canon/agent-external.test.ts)、[`external-approvals.e2e.ts`](../../../packages/neuro-book/e2e/external-approvals.e2e.ts)（生产构建、真实 Chrome 上的审批卡）
