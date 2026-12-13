---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: ui.agent-conversation-view
owners:
  - packages/nb-agent-ui
  - packages/nb-ui
---

# Agent 对话视图

## 目标与非目标

目标：提供一个纯受控的 Agent 对话视图 `AgentConversationView`，覆盖会话顶栏、消息流、输入框上方待处理区、输入框、状态栏、面板与弹窗。消息流按注意力分层：运行中 Agent 说出的话与人机交互控件常显、思维链默认折叠；已结束的轮次整轮收起，翻看历史时只看到最终回复与改动文件；长对话仍然易读；另提供逐条消息的原始视图用于调试。视图的数据全部由宿主传入，用户意图全部以 action 交给宿主执行；工具渲染、消息操作、顶栏动作、面板、待处理区、状态栏条目和输入框命令都通过注册表扩展。视图在 Component Lab 中以确定性 fixture 完成验证。

非目标：

- 不包含会话数据层：不订阅 SSE、不调用接口、不持久化任何数据，也不定义后端接口。
- 视图本身不包含会话栏、Inline AI 和模型请求查看器。包另外提供会话列表组件（见“会话列表”），由宿主摆在左栏、下拉或弹窗里；模型请求查看器 `AgentRequestTrace` 也由本包提供，合同在 [`agent/request-trace.md`](../agent/request-trace.md) 的“查看器”。
- 不包含“当前任务清单”面板：它独立于本视图，另行规划；消息流里只显示每一次任务清单调用。
- 不接入主页面；主页面切换与旧组件删除属于后续工作。
- 不实现插件加载；注册表的插件入口等插件运行时（`runtime.plugins`）定型后再接。

功能基线见[提案附录 A](../../../packages/neuro-book-legacy/docs/proposals/agent-conversation-view.md#附录-a功能基线)，本规范覆盖其中全部 61 项；交互方式以本规范为准。

## 术语与参与者

- **宿主**：向视图提供 ctx、服务与注册表，并执行视图发出的 action 的调用方。在 Lab 中是 fixture。
- **ctx**：视图渲染所需的只读领域数据，可以完整表示为 JSON。
- **服务**：视图需要调用的纯函数能力，例如 HTML 消毒、附件地址解析、输入框触发菜单解析。
- **action**：视图发出的用户意图，按 `type` 区分。视图不关心宿主如何执行。
- **纯界面状态**：只影响呈现、不需要持久化也不影响会话数据的状态，例如弹窗开关、面板展开、思维链折叠、输入框中尚未发送的文字。它由视图自己持有。
- **轮次（turn）**：从一条用户消息开始，到下一条非 steer 用户消息之前结束的一组消息。第一条用户消息之前的消息组成一个没有用户消息的开场轮次。
- **准则**：Message[] 对用户透明，开发者看分轮视图能反推出消息序列；同时注意力集中在主要信息上。
- **常显层**：始终可见的内容：用户消息、Agent 说出的 content（运行结束后只留最终回复）、人机交互控件、信息条目、分隔线、steer、错误。
- **思维链**：两个常显条目之间的思考、普通工具调用及其结果、系统提示词，以及运行结束后并入的中间 content。默认折叠成一行摘要。
- **人机交互控件**：需要用户关注或回应的工具调用，由工具渲染器声明为 `node` 呈现：提问、切换模式、任务清单、Workflow。
- **信息条目**：系统提醒，淡色一行，可点开看全文；运行中常显，整轮收起时收在过程里（验收 1）。**插进来的消息**（`source: "custom"`）是另一类：不收进过程，见“分轮视图”。
- **附注**：宿主挂在一条助手消息上的补充信息（例如问答回复里没核实的出处），显示在这条消息的文字之后，由宿主登记的条目渲染器画；没有登记或渲染出错时显示为淡色一行。
- **最终回复**：轮次中最后一条正文非空、且其后再无工具调用的 assistant 消息。
- **步骤**：思维链中的一项，可以是一次工具调用、一段思考、一段并入的中间 content 或一条系统提示词。
- **工具组**：思维链中连续出现、同属“探查”类别的工具调用。
- **摘要行**：代表一条思维链或整轮过程的一行：开头一个种类图标，接一句像人说的概括（是否思考、读了和改了几个文件、其余操作次数），失败次数以危险色附在末尾，最后是折叠箭头。它是过程入口，宽度随内容、淡色，注意力低于正文；运行中图标换成转圈、概括换成正在执行的那一步。
- **轮末汇总**：每轮末尾的一行，左边是改动文件条（没改文件不显示），右边是用量（用时、tokens、输入、输出、缓存读取、费用；单价未知时不显示费用）。
- **结果节点**：工具渲染器声明为结果、以 `node` 呈现且调用成功的工具调用，例如问答里交答案的收尾工具。被退回（出错）的那几次属于过程，在思维链里显示为一行，不画 `node` 组件；全部被退回时这一轮没有结果区。
- **结果与过程**：结果是一轮末尾连续的最终回复、错误与结果节点；其余内容都是过程。
- **整轮收起**：已结束的轮次把过程收成一行整轮摘要，只露出结果与轮末汇总。
- **按天的线**：`ctx.dividers.day` 为真时，每一轮之前与上一条有日子的轮不在同一个日历日时画一条，第一条有日子的轮之前总有一条。一轮的日子取它第一条 `timestamp` 大于 0 的消息（一轮跨零点时线在轮前；整轮都没有时间的不画）；按本地时区的日历日写：与 `now` 同一天写“今天”（晚于 `now` 的也写今天），前一天“昨天”，同一年写月日，否则加上年。线只在轮与轮之间，不进轮内（画法见组件 `AgentStreamDivider` 的同名 .md）。
- **未读线**：`ctx.dividers.unreadFrom` 指向已加载的一条消息时，含它的那一轮之前画“以下是新消息”，与按天的线区分开（强调色）；同一轮之前两条都有时日子在上。指向的消息不在已加载的消息里时不画，翻到更早一页、它加载进来后才画。视图不因它滚动。原始视图不画这两种线。
- **角色**：消息的说话者，现在是用户与 Agent；登记在注册表里，为第三种角色预留。
- **原始视图**：一条消息对应一个块、按时间顺序平铺的调试视图。
- **注册表**：各扩展点登记项的集合，内置功能与插件使用同一套登记方式。
- **渲染器**：注册表中负责把某类数据画出来的登记项。
- **宿主组件**：宿主或插件登记在注册表里的组件（工具的 `node` 组件与详细内容组件，以及后续的条目、面板、状态栏条目）。它们收到 ctx、服务、界面语言与各自的数据，只通过 action 表达用户意图。

## 输入与前置条件

### Props 与事件

```ts
type AgentConversationViewProps = {
    /** 只读领域数据；可完整 JSON 化。 */
    ctx: AgentConversationContext;
    /** 纯函数能力。 */
    services: AgentConversationServices;
    /** 扩展点注册表；内置功能也登记在这里。 */
    registry: AgentViewRegistry;
    /** 消息流视图模式；可选受控，缺省由视图自持，初始为 "turns"。 */
    viewMode?: "turns" | "raw";
    /** 弹窗与浮层的渲染目标；false 表示就地渲染（Lab 使用）。 */
    teleportTarget?: string | false;
    /** 界面语言，只在宿主没有注入翻译端口时起作用；缺省 "zh-CN"（见“边界与兼容”）。 */
    locale?: "zh-CN" | "en-US";
    /** 宿主注入的渲染组件；缺哪个用包内的缺省实现（见“失败与恢复”）。 */
    renderers?: {markdown?: Component; promptEditor?: Component; promptTextView?: Component; form?: Component};
    /** 输入框下面的状态栏；缺省 false。宿主有自己的用量显示时不要（见“状态栏”）。 */
    statusBar?: boolean;
    /** 顶栏的新建会话按钮；缺省 false。 */
    newSession?: boolean;
    /** 是否显示顶栏；缺省 true。宿主页面自有标题时传 false（见“顶栏”）。 */
    header?: boolean;
    /** 运行中过程的展开方式；缺省 "collapsed"（见“展开与折叠”）。 */
    processDisclosure?: "collapsed" | "live";
    /** 输入框版式；缺省 "stacked"（见“输入框与待处理区”的单行版式）。 */
    composerLayout?: "stacked" | "inline";
    /** 把顶栏的三列送到视图之外（见“顶栏”）；缺省 null，画在内容顶上。 */
    headTargets?: {start: HTMLElement; title: HTMLElement; end: HTMLElement; anchor: HTMLElement} | null;
    /** 会话列表开着没有；可选受控，缺省由视图自持。 */
    sessionsOpen?: boolean;
    /** 没选会话时顶栏的图标：新会话会用的 Profile。 */
    draftProfile?: {name: string; icon: string} | null;
    /** 没有消息时的第一屏（见“消息”的空状态）；不给时写“还没有消息”。 */
    welcome?: {title?: string; recent: {id: string; title: string; at: number}[]; total: number; starters: {text: string; icon?: string}[]};
    /** 顶栏右列最后画“关闭”：宿主把对话放在可关的面板里时用；缺省 false。 */
    closable?: boolean;
};

type AgentConversationViewEmits = {
    (e: "action", action: AgentViewAction): void;
    (e: "update:viewMode", mode: "turns" | "raw"): void;
    (e: "update:sessionsOpen", open: boolean): void;
    /** 点了顶栏的“关闭”。 */
    (e: "close"): void;
    /** 输入框里按了 Esc（补全菜单开着、输入法组字时不发）：宿主可以拿它关掉放对话的面板。 */
    (e: "escape"): void;
};
```

视图对外暴露两个方法：`focusComposer()` 聚焦输入框，`scrollToLatest()` 滚动到最新内容。插槽只有两个，往顶栏的固定位置放东西：`sessions`（会话列表的内容，作用域给 `close`）与 `head-trailing`（顶栏右列最前面，宿主的入口）；别的扩展一律通过注册表。包公开的组件是这个视图、状态栏（`AgentStatusBar`，宿主的状态栏设置页用它画预览）、会话列表（见“会话列表”）、模型目录窗口（见“模型目录”）与模型请求查看器（见 [`agent/request-trace.md`](../agent/request-trace.md)）；视图里的零件（轮次、输入框等）不是宿主接口。

### ctx 的组成

| 部分 | 内容 |
|---|---|
| `session` | 当前会话的标题、摘要、Profile 名称与图标、头像（`avatar`，可选，bot 的主对话给）、状态、后台摘要状态；子会话另有祖先路径 `path`（见“顶栏”）；未选择会话时为 `null` |
| `availability` | `ready`、`loading`、`empty`、`unselected`、`archived`、`profile-unavailable`、`load-error` 之一，附用户可读说明和可执行的恢复动作；可选的标题 `title` 与图标 `icon`，提示卡用（见“输入框与待处理区”） |
| `interaction` | 当前允许的操作：发送、运行中补充说明（steer）、运行中排队（followup）、回答提问、修改历史、停止、停止并清空排队（`stopClearing: {count} | null`，`count` 是会被清掉的条数）、宿主正在执行一次继续（`continuing`，这时发送键与排队区的“继续”不可用，编辑器照常可写）、登记附件、修改模型与模式、归档、恢复、宿主有没有管理模型的地方、宿主做了的输入框命令（`commands`）与触发字符（`triggers`，没列的不打开菜单）、能不能给上下文详情与分支树；插件的命令 `slashCommands`（见“输入框与待处理区”） |
| `run` | 运行状态 `idle`、`running`、`waiting`、`stopping`，当前运行阶段文案，正在运行的轮次，等重发时的 `retry: {attempt; max; resumeAt: number | null; cause?: {kind; status?; code?} | null} | null`（`resumeAt` 为 null 表示请求在途；`cause` 可选，没给按 null） |
| `messages` | 已加载的全部消息，按时间顺序排列，包含运行中尚未落盘的内容（见下文“消息”） |
| `history` | 是否还有更早的消息、是否正在加载、加载错误 |
| `branches` | 按消息 id 索引的分支切换信息：当前第几个、共几个 |
| `editing` | 正在编辑的历史消息：消息 id、完整原文、原文是否仍在加载 |
| `pendingInputs` | 等待用户回答的提问与审批，含题目、选项、表单规格；来自后代会话的带来源 `source: {sessionId, name, icon}`，异步提问带 `async: true`（带 `source` 或 `async` 的进停靠区，其余是阻塞的，替换输入框、状态栏的“等你批准”只看阻塞的；见“输入框与待处理区”）；（planned）到期的事项由宿主换成占位 `{id, expired: {title: Text}}`，见“输入框与待处理区” |
| `activeCalls` | 进行中的调用的 `invocation`（宿主算，集合没变不换引用）；含这些调用的轮次不自动收起 |
| `dockState` | 停靠区的界面状态，宿主放回（动作 `dock.state`），与 `wizardState` 分开 |
| `workflows` | 按工具调用 id 索引的 Workflow 运行状态：阶段、当前动作、等待中的问题、结果 |
| `workspaceChanges` | 待审阅的文件变更分组、每组的 diff 状态、加载与错误 |
| `composer` | 可选模型（各带分组名与用不了的原因，可选）与当前模型、思考档位、Agent 模式、排队中的消息（条目形状见“输入框与待处理区”的排队区）、已登记的会话附件、模型是否支持图片、输入框中附件（图片与文件）的上传状态（就绪的带附件目标）、已发送内容（供输入历史使用）、粘贴分档设置、草稿（文字加版本号；版本号变化时视图用它替换输入框内容） |
| `usage` | 上下文用量与上限、累计 tokens、缓存读写、缓存命中率、累计费用、费用显示币种。上下文用量取最近一次模型请求的输入（含缓存读写，同 OMP 的口径），运行中是上一次请求的值 |
| `connection` | 连接状态与是否需要用户操作 |
| `reminders` | （planned）可选：宿主提醒的数组，每项 `{id, text, action?: {label, disabled?, busy?}}`，画在状态栏的提醒块里（见“状态栏”）；不给等于空 |
| `panels` | 附件列表页、关联 Agent、系统提示、会话列表页、分支树、上下文检查数据 |
| `now` | 宿主提供的当前时间，用于显示运行中的用时 |
| `dividers` | 可选：`day` 为真时轮次之间画按天的线；`unreadFrom` 是未读线起点的消息 id（见“分轮视图”）；不给时两种线都不画 |
| `extensions` | 按插件 id 分区的数据，供插件登记的渲染器读取 |

### 消息

```ts
type MessageView =
    | {kind: "user"; id: string; timestamp: number; intent: "normal" | "steer";
       blocks: ContentBlockView[]; contentOmitted: boolean;
       delivery?: "pending" | "unknown";
       author?: {label: Text; icon: string}}   // 别的会话发来的话（父 Agent），缺省是用户
    | {kind: "assistant"; id: string; timestamp: number;
       status: "streaming" | "done" | "stopped" | "interrupted" | "error";
       text: string; thinking: string; model: string; usage?: UsageView;
       toolCalls: ToolCallView[]; error?: string; contentOmitted: boolean;
       annotations?: MessageAnnotationView[]}
    | {kind: "system"; id: string; timestamp: number;
       source: "prompt" | "reminder" | "compaction" | "branch_summary" | "custom"
             | "reloaded" | "context_cleared";   // 重取开场、清空上下文的线
       label: string; text: string;
       modelVisible?: boolean}                    // 只对 custom：模型看不到时为 false
    | {kind: "error"; id: string; timestamp: number; message: string; retryable: boolean};

// 附注：宿主挂在助手消息上的补充信息。customType 匹配条目渲染器；text 是没有渲染器或渲染出错时显示的一句。
type MessageAnnotationView = {customType: string; text: string; details?: JsonValue};

type ToolCallView = {
    id: string; name: string;
    /** `denied`：没有执行（用户或规则拒绝、还没开始就停了）。`unknown`：开始了但不知道有没有执行完，要用户核对。说明在 `note`。 */
    status: "streaming" | "running" | "success" | "error" | "invalid" | "denied" | "unknown";
    note?: Text;
    args: JsonValue; result?: ToolResultView; error?: string;
    invocation?: string;   // 这次调用的唯一身份（harness 适配器从 toolStarted 取）
    children?: ToolCallView[];   // 它在执行中经代码调的工具（嵌套调用，harness/runtime.md 输出 90），按受理的先后
    startedAt?: number;          // 开始执行的时刻，毫秒
    argsPreview?: true;          // 参数里有字符串只给了预览（嵌套调用的长字符串被内核截短，harness/runtime.md 输出 96）：读写的文件照算，增删行数与 diff 不给
    approvedBy?: Text;           // 放行来源，宿主写好的一句（例如“放行：会话自己的目录”）；harness 适配器经选项 approvalTextOf 取
};

// 待处理事项的公共字段（审批、提问、模式切换都有）
type PendingInputCommon = {
    source?: {sessionId: string; name: string; icon: string};   // 来自后代会话
    async?: true;                                                 // 异步提问
    within?: {tool: string};                                      // 嵌套调用的事项：是哪个工具里的调用
};
```

字段名可以在实现时调整，语义以本节为准；调整后在晋升 `implemented` 时回写本规范。

### 服务

- `resolveMarkdownAsset(src, signal)`（可选）：把回复里 Markdown 图片的地址换成可显示的地址，返回地址与释放函数；不提供时图片只显示说明。Markdown 的渲染与净化由宿主注入的 Markdown 显示组件负责，视图不插入 HTML。
- `resolveAttachmentUrl(locator, variant)`（可选）：返回附件的缩略图或原图地址；返回空或不提供时附件不可用。
- `resolveTriggerMenu(context)`（可选；不提供时 `/` 之外的触发字符不打开菜单，`/` 命令照常，正文中间的 `/` 只提示命令要写在开头）：按输入框中的触发字符、已输入文字以及触发字符是否位于开头返回候选菜单。候选可以分组、可以禁用；逐级进入的候选确认后按新的查询继续。数据未到时返回加载中，到达后宿主换一个新函数。`/` 位于正文开头时菜单由视图按登记的输入框命令列出，不调用它。

### 注册表

每个登记项有 `id`（同一扩展点内唯一）、排序值，以及可选的显示条件（以 ctx 为输入）。各扩展点另有专属字段：

| 扩展点 | 专属字段 |
|---|---|
| 角色 | 图标与名称；色调（强调色或中性色） |
| 工具渲染器 | 匹配的工具名或名称前缀；类别（`explore`、`mutate`、`interact`、`other`）；图标与名称；单行摘要（调用出错时也会调用，可以写出失败原因）；探查组的合并摘要（`explore` 必有，收到这一组里它处理的各次调用，含出错与运行中的）；对文件的影响；diff 行（改文件的工具给出，没有专用详细内容组件时详情画成 diff）；展开后的详细内容组件；呈现层级（思维链中的一行 `line`、思维链中的卡片 `card`、常显的交互控件 `node`）；`node` 的专用组件；是否算本轮结果（只对 `node`）；按调用定层级 `presentationOf(call)`（参数生成完才调用，之前按缺省层级；内置的 `bash` 条目用它，`shell` 带 `async` 时是 `node`，画宿主注入的 `renderers.backgroundCommand`，没注入时画通用卡片） |
| 条目渲染器 | 匹配的消息类型与系统条目来源，或附注的 `customType`；内容组件。视图现在只按 `customType` 读取附注 |
| 消息操作 | 适用的消息类型，可再按单条消息判断（例如尚未确认送达的用户消息不能编辑、重试或分支）；图标与名称；点击后发出的 action |
| 顶栏动作 | 图标与名称；角标数；点击后发出 action 或打开某个面板；是否允许常驻顶栏 |
| 面板 | 面板组件；打开方式（顶部浮层或弹窗） |
| 待处理区条目 | 条目组件 |
| 状态栏条目 | 条目组件 |
| 输入框命令 | 命令名、说明、参数提示 |
| 输入框触发字符 | 触发字符；菜单通过服务解析 |
| 输入框工具栏按钮 | 图标与名称；放在正文前还是工具栏里；点击后发出的 action，或者往编辑器插入的触发字符（打开它的菜单，不发 action） |

工具名匹配：精确工具名优先于名称前缀；前缀互相包含时取最长的那个，与登记顺序无关。两个渲染器声明相同的工具名或相同的前缀、两个条目渲染器声明相同的 `customType` 时构造失败（见“失败与恢复”）。

宿主组件收到 `ctx`、`services`、`locale`（当前界面语言）与各自的数据（工具组件是这次调用，条目组件是这条附注与它所在的消息），只发出 `action`，由视图原样交给宿主。

宿主注入的渲染组件之外，还可以注入 `markdownPreview(text)`：Markdown 文字折叠时露出的那一行纯文字怎么取。不注入时用包内的缺省规则，只去掉常见的强调、代码、链接与块标记，强调按 CommonMark 的写法认（与展开后的显示一致）。注入的函数出错时这一行按缺省规则显示。

Markdown 扩展在本规范中只预留，不要求实现。

内置工具的类别：

| 类别 | 工具 |
|---|---|
| `explore` | `read`、`web_fetch`、`web_search`、`subject_rag_search`、`get_session`、`get_agent`、`get_agent_profile` 以及名称以 `list_` 开头的查询类工具 |
| `mutate` | `write`、`edit`、`apply_patch`、`subject_memory_update`、`subject_event_append` |
| `interact` | `request_user_input`、`switch_mode` |
| `other` | `task_create`、`task_set_status`、`run_workflow`、`bash`、`execute_sql`、Agent 协作类工具、`report_result`，以及所有未登记的工具 |

表中 `subject_rag_search`、`get_session`、`get_agent`、`get_agent_profile`、`subject_memory_update`、`subject_event_append` 是 NeuroBook 自己的工具，由 NeuroBook 宿主登记，类别与呈现同表；其余是通用的 harness 工具，由视图内置登记。

内置工具中以 `node` 呈现（常显的人机交互控件）的是 `request_user_input`、`switch_mode`、`task_create`、`task_set_status`、`run_workflow`；其余 `interact` 与 `other` 工具以 `card` 呈现在思维链里，`explore` 与 `mutate` 以 `line` 呈现。

### 前置条件

- ctx 与服务都由宿主提供，视图不自行取数。
- 注册表在传入前已构造完成；构造时同一扩展点出现重复 `id` 即报错（见“失败与恢复”）。
- 视图可用宽度不小于 360px；验收宽度为 390px 与 1200px。

## 输出与可观察行为

### 布局

自上而下依次为：顶栏、消息流、待处理区、输入框、状态栏。顶栏、待处理区、输入框和状态栏固定，消息流占据剩余高度并独立滚动。面板以顶栏下方的浮层打开，会话面板、模式菜单与输入框同宽，分支树和上下文检查器以不挡页面的浮动窗口打开（开着时再点入口只把它提到最上）。内容变多时，待处理区先折叠为一行，消息流高度最后让位。

顶栏、气泡右边、输入框、向导、弹层、状态栏用同一组左右边距（12px）；宽时内容列上限 800px 居中。顶栏与消息流、消息流与输入框之间没有横线；消息流离开顶部后顶端 16px 渐隐，在顶部时不渐隐。

### 顶栏

- 三列，高 32px，标题按整行的宽度居中；两侧至少放得下自己的内容，放不下时标题先截断。
- 左列：子会话（`session.path` 不空）是返回，只有图标，发出 `session.select`，带父会话（`path` 的最后一项）；顶层会话且 `newSession` 为真是新建，发出 `session.create`；没选会话时空着。不画祖先的路径。
- 中列：Profile 图标（子会话是子代理的；`session.avatar` 给了时换成头像图片，（planned）图片读不出来时换回 Profile 图标）与会话标题，标题为空写“未命名会话”；没选会话时写“新对话”，图标是 `draftProfile` 的。悬停标题显示会话摘要。宿主给了 `sessions` 插槽时标题是按钮，点开会话列表（`sessionsOpen`）。
- 右列：`head-trailing` 插槽、常驻的顶栏动作（不超过两个）、溢出菜单，`closable` 时最后是“关闭”。溢出菜单固定包含“原始视图”切换项；没选会话时没有溢出菜单。
- 登记的顶栏动作：允许常驻（`pinnable`）的按 `order` 取前两个放在顶栏，其余与不允许常驻的收进溢出菜单，排在内置项之后、“原始视图”之前；`when` 为假的不显示；角标写在名字后。点了发出它的 action。目标是面板的顶栏动作在面板实现之前构造注册表即失败。
- 送到视图之外：给了 `headTargets` 时三列分别送进 `start`、`title`、`end`，内容顶上不画顶栏；`title` 在宿主的按钮里，只放图标与文字，会话列表锚在 `anchor` 上，按下由宿主经 `sessionsOpen` 转来。`headTargets` 来了又走时顶栏不重建，开着的会话列表与菜单不丢。
- `header` 为 false 时不显示顶栏；原始视图的切换入口随之没有，宿主要切换时用受控属性 `viewMode`。

### 分轮视图

- 版式沿用旧 `AgentSidebarView` 的对话气泡：每个说话者一行角色行（头像、角色名、模型、时间、状态，右端操作条），下面是缩进 24px 的内容。气泡版式不区分角色，头像与名称取自角色注册表；Agent 的头像优先用会话 Profile 的图标。
- 一轮依次显示：用户消息；Agent 一侧的过程（按时间顺序的常显条目与思维链）与结果；轮末汇总。最终回复之后的分隔线显示在轮末汇总下方；轮中的压缩分隔线在整轮收起时也显示，放在整轮摘要行与结果之间。
- **插进来的消息**：`source: "custom"` 的系统消息按日志顺序单独成一项，不算进任何一轮的过程与“N 次操作”：在两轮之间时夹在两轮之间；在一轮中间时把这一轮在它的位置拆成两组，前一组以它之前最后的文字回复为结果（按“最终回复”的规则；以工具调用收尾时没有结果，收起后只有整轮摘要）、可以单独整轮收起，后一组重新出一次助手的角色行（没有内容的后一组不出）、各算各的整轮摘要与轮末汇总。前一组里还有在跑的工具调用时它算运行中，不收起；“最新一轮出错或被停止时默认展开”里的最新一轮，不因为后面只跟着插进来的消息而变。已知限制：插进来的消息不进读屏的播报区（助手的回复同样不播报）。画成信息条目那一行（图标、标签、正文首行），点开后全文在下面一张轻量卡片里（淡框、不铺底色）；`modelVisible` 为假时标签后挂“仅你可见”（图标加文字）。正文为空时这一行不可点开。
- **整轮收起**：轮次结束（完成、出错、被停止）且有过程时，过程收成一行整轮摘要，例如“过程 · 14 次操作 · 6 次请求 · 读了 7 个文件，改了 2 个 · 1 次失败”，下面只露出结果与轮末汇总；请求次数是这一轮模型回复的条数，provider 丢弃后重试的请求不算。点击摘要展开，过程挂在从摘要图标垂下的竖线上、缩进一级。运行中与等待回答的轮次不收起。结果节点不计入整轮摘要的操作次数；结果之后跟着压缩或分支摘要的分隔线时，结果仍露出，夹在分隔线之间或之后的信息条目留在结果区。
- **常显层**：
  - 最终回复用完整气泡（Markdown），它的附注画在气泡里、正文下方。中间 content 的附注随它所在的那一行展开显示；没有文字的消息的附注作为一行独立显示在这条消息之后。运行中的中间 content 用轻一级的气泡常显；运行结束后并入所在位置的思维链，常显层只留最终回复。
  - 人机交互控件以卡片常显，并把思维链切开。任务清单每次调用都显示：新建时完整列出；更新时列出变化的项和进度，可展开看这一刻的完整清单。Workflow 卡片运行中显示当前动作。
  - 系统提醒显示为淡色一行（标签加正文第一行），点击在下方展开全文（Markdown，淡色小字）；`compaction` 与 `branch_summary` 以分隔线显示，带摘要正文或压缩详情时点击标签在线下展开。`reloaded` 与 `context_cleared` 也以分隔线显示，标签分别是“已重新读取规则文件”（适配器给了 `pinned` 的 bot 档写“已重新读取人设与记忆”）“已清空上下文”，没有可展开的内容；对话里还没有轮次时线单独成行，不放进助手的气泡；整轮收起时同压缩分隔线一样显示，结果仍露出。压缩详情（`SystemMessageView.compaction`）只显示有的字段：方法与模型、压缩前后 token（标“估算”）、花费、用到的要求、放回了什么、保留最近几轮原文或省略了几条工具结果、摘要全文；没有调模型的写“没有调用模型”。
  - steer 以带“补充说明”标记的浅色条显示在发生的位置。
  - 错误以危险色气泡显示；被停止时末尾显示“已停止”。错误块的文字由适配器按原因给（[`agent/conversation.md`](../agent/conversation.md) 输出 18），视图不加“重试”或“继续”按钮。
  - 等重发：最新一轮在跑、`run.retry` 与它的 `cause` 都不为 null（没给也算 null）时，助手一侧的块末尾一行提醒色小字（转圈图标）：原因、几秒后重发、第几次；请求在途时写“正在重发”；原因按 `cause` 的 `kind`、`status`、`code` 取（同错误块的分法）。`cause` 为 null 或没给（压缩、审批的请求在重发，或原因还没到）时不画。这一行从第一次重发起留到这一轮有结果，不随请求在途而卸载；播报区（`role="status"`）在这一轮运行期间常驻，这一行在里面出现；运行收口或停止时随这一轮卸载，没有淡出；单独读 `ctx.now`，不让整轮每秒重算。减弱动效时不做淡入淡出。
  - 继续之后：继续是没有新用户消息的运行，它的助手消息并进上一次失败的那一组；同一组里旧错误块在这一组又有新的助手消息时收进过程区，不留在结果位；继续后又出错、还没有答案时，较早的错误块同样收进过程区，结果位只留最后一个错误块；折叠摘要的告警只数失败的工具调用，不数错误块：出错停在这里时摘要不因错误块变红，继续成功后也不变。
- **思维链**：两个常显条目之间的内容合成一条，默认折叠为摘要行，例如“思考 · 读了 7 个文件，改了 2 个 · 另有 3 次操作 · 1 次失败”；没有 content 的连续 assistant 消息合在同一条里。运行中的思维链摘要行显示转圈，并换成正在执行的那一步。点击展开后逐项显示：
  - 连续的 `explore` 工具合成一个工具组，组头显示合并摘要（如“读了 5 个文件，搜索了 2 次”），点击展开逐项；思考与消息边界夹在其间时并入组内；
  - 每个 `mutate` 工具单独一行，显示目标和增删统计；
  - `card` 呈现的工具（命令、SQL、协作等）以可展开卡片显示；
  - 并入的中间 content 按 Markdown 渲染在浅底小气泡里，用正文色；
  - 思考折叠时露出第一行纯文字（去掉 Markdown 标记，去完是空的往下找，首尾相接的几段粗体小标题只露出第一段），点击展开全文（Markdown）；
  - 系统提示词显示为一行，点开看全文；
  - 两条 assistant 消息之间有一道细分隔，让人能数出消息边界。
  - 每一次工具调用（单行、组内一项、出错单独露出的一项、卡片）都能点开看详情：渲染器登记了详情组件时用它（内置：`read` 为带行号的文件内容，`edit`、`write`、`apply_patch` 为 diff，`bash`、`execute_sql` 为命令与输出）；没有登记的工具显示原始参数 JSON、结果正文与结构化结果 JSON，开发者据此对照底层调用。出错时错误信息在最上方；有详情组件但出错且没有结果时附上原始参数。代码块超过最大高度时内部滚动，长行在块内横向滚动。调用带 `approvedBy` 时，详情的最后一行用小字写它：不论详情走哪一支（出错、结果还没到、详情组件、通用的参数与结果）都在详情末尾，卡片里父调用与子调用的详情各画各的；放不下时换行、不截断，出现时淡入；没有时不留这一行。
- 工具组在运行中保持折叠，组头实时显示正在执行的那一项；组内有工具出错时，出错项单独露出。
- 卡片最多嵌套一层。
- **轮末汇总**：只占一行，放不下时换行。改动文件条注意力低于回复气泡：它按路径合并本轮改动过的文件，每个文件一枚按内容宽度的小标签（只有细分隔线描边，文字用次级色），写文件名与增删行数，同名文件带上级目录，完整路径在悬停提示里；点击发出 `file.openDiff`，超过 5 个时其余收成“+N”；没改文件时不显示。同一行靠右是用量，显示用时、tokens、输入、输出、缓存读取与费用，悬停显示明细。
- 消息操作图标常显在角色行右端，颜色弱；有多个分支时分支切换在操作条最前。Agent 一侧的操作作用于结果所在的消息；结果是结果节点时，复制发出 `tool.copy`（答案在工具参数里）。时间显示在角色行。
- 面板拉宽时每轮限宽 800px 居中，避免正文行过长。
- 有子调用的调用：子调用读过、改过的文件按子调用自己的状态算进思维链摘要与轮末改动（父调用失败时，已经写成的照样列出），与别的调用的文件一起去重；子调用不算进步骤数、“另有几次操作”与失败次数。以 `card` 呈现时，卡片副标题在工具摘要后面接子调用的计数（例如“调用了 30 次工具 · 读了 28 个文件，改了 2 个”），运行中写已调用的次数与正在调的那一个（等审批的也算）；卡片收起时，改文件、出错、被拒、`unknown` 的子调用作为卡片下方紧随的缩进行列出，展开后正文下面列出全部子调用。子调用一律以 `line` 呈现，点开是它自己的详情。父调用有结果而子调用没有的，子调用显示为 `unknown`。
- 运行中、已经开始执行的卡片（不只有子调用的）在副标题里、工具摘要后面写已用时，从开始执行算起（`startedAt`，含等审批的时间），结束后不写；不放在头部右侧，跑完时右侧的状态图标与箭头不挪位置。

### 展开与折叠

| 轮次状态 | 整轮默认 |
|---|---|
| 运行中、等待回答 | 不收起，过程全部显示 |
| 正常结束 | 自动收起 |
| 出错或被停止 | 最新一轮展开，较早的收起 |
| 从历史加载 | 收起 |

- 用户手动展开或收起过某轮后，该轮不再跟随自动规则。
- 思维链默认折叠，运行中也不自动展开。`processDisclosure` 为 `live` 时例外：运行中与等待回答的轮次里，思维链与工具组默认展开，逐步列出每一步，卡片与思考仍折叠；用户点过的以用户为准；轮次结束后回到默认折叠。
- 整轮收起后再展开时，其中各段回到默认的展开状态。
- 以上都是纯界面状态，切换会话时清空。
- 运行结束时整轮自动收起，Agent 一侧会变短。若用户不在底部，视口顶部正在读的内容保持在原位；正在读的内容就在被收起的过程里时，改以该轮最终回复为锚点保持其在视口中的位置。若键盘焦点位于将被收起的过程内，焦点移到整轮摘要行。

### 原始视图

`viewMode` 为 `raw` 时，消息按时间顺序逐条显示：每条消息一个块，工具调用依附于所属 assistant 消息，系统条目全部可见，不做轮次折叠和工具合并。工具调用的子调用列在它下面。切换视图模式不改变消息数据与滚动到最新的状态。

### 历史与滚动

- 停在底部时跟随新内容；用户向上滚动离开底部后不再跟随，消息流底部出现“回到最新”按钮，点击后回到底部并恢复跟随。
- 视口上方或正在阅读的内容高度变化时（整轮收起、插入更早一页），视口中的内容位置不动。用户点开或收起某一项引起的变化以这一项为锚点，即使原本停在底部也不把它推走。
- 滚动到接近顶部，或内容不足一屏时，发出 `history.loadPrevious`。还有更早内容时消息流顶部有一行“更早的内容”，也可以点击加载；加载中显示加载指示，失败时显示错误与重试。最早一个轮次的用户消息尚未加载时，这一行就是它的开头标记，更早一页加载后与之合并。
- 切换会话后直接定位到最新内容，恢复跟随。
- 发出消息或命令后（来自输入框，或宿主组件发出的 `composer.submit`、`command.run`）回到最新内容并恢复跟随，即使此前正在往上翻阅。
- 没有消息时：`availability` 为 `loading` 显示加载中；给了 `welcome` 时显示第一屏，否则显示“还没有消息”；其余状态的说明与恢复动作在输入框上方的横幅里，不在消息流里重复。
- 第一屏：在消息区里竖直居中，宽不超过 460px，自上而下三块。
    - 欢迎：图标、标题（`welcome.title`，不给时写“开始一段对话”）、一句说明，说明随下面两块有没有变。
    - 最近对话：至多 3 张卡片，每张写标题（为空写“未命名会话”）与时间（写法同会话列表），点了发出 `session.select`；标题行右边“查看全部（N）”打开会话列表（有 `sessions` 插槽时才有）。`recent` 为空时这一块不画。
    - 试试这些：至多 3 条，每条图标（强调色）加指令，单行截断、悬停显示全文；标题行右边写“点击填入输入框”。点了发出 `composer.fill {text}` 并聚焦输入框。`starters` 为空时这一块不画。

### 消息

- 用户消息区分普通与 steer；显示图文内容块和附件；正文被省略时显示“仅显示预览”。文字按输入框的文字写法显示，引用、技能与选区是标签；图片、文件附件与粘贴块按输入框的方式显示：附件条加正文里的 `#N` 标签，粘贴块默认折叠。点击标签与卡片的结果与输入框相同（见“输入框与待处理区”）；文字之外的旧附件块照常显示，点击图片同样打开原图预览、点击文件发出 `attachment.open`。点击文字里表情的图打开同一个预览，标题写表情名与表情包的显示名，带复制写法（[agent/stickers.md](../agent/stickers.md) 输出 46）。
- 宿主注入了“只有表情”的判断时，一条用户消息的文字块去掉空白后只剩 1 到 3 个表情写法、没有附件、正文没有被省略，就不画气泡（就地编辑时照常），内容照常经文字视图显示（[`agent/stickers.md`](../agent/stickers.md) 输出 45）；没有注入时照常画气泡。
- 投递状态为 `unknown` 的用户消息显示文字说明：“可能已发送，重新发送可能产生重复”，并提供“重新发送”和“移除”。
- 编辑历史消息时，消息就地变为编辑器（和输入框同一个注入的编辑器），支持 `@` 引用；插图随附件；原文仍在加载时只读。补充说明不能编辑、重试或分支：它插在一轮中间，没有对应的回退目标。
- assistant 消息流式生成时显示光标；被停止时显示“已停止”，不显示内部错误原文。
- 回复与思考里的 Markdown：点击引用发出 `reference.open`，点击外链发出 `link.open`，由宿主决定怎么打开；点击图片、表情的图打开原图预览（纯界面行为；表情的规则见 [agent/stickers.md](../agent/stickers.md) 输出 46）。

### 输入框与待处理区

- 回车发送。运行中（含等待回答与停止中）：回车在 `interaction` 允许补充说明时为 steer，否则在允许排队时为 followup，否则不发送；Ctrl/⌘+回车只在允许排队时为 followup。两者都不允许时运行中仍可输入，发送按钮禁用并提示运行结束后发送。`/` 命令不受这两项限制。运行中且输入为空时，发送按钮变为停止。Shift+Tab 切换 Agent 模式。发送后输入框不自行清空，宿主受理后给出新版本的空草稿。
- 输入框下方是工具栏：左边是“这一轮能做什么”，依次为 `+` 菜单（添加附件与可用的 `@`、`$`、`/` 触发符）、Agent 模式与审批模式两个控件（Agent 模式点一下切下一种，Shift+Tab 相同；审批模式是下拉；各自没给时不显示；模式不是第一种时审批模式控件变淡，全部放行保留红色，见 [`agent/modes.md`](../agent/modes.md) 输出 11）、登记的工具栏按钮；右边是“谁来答、发出去”，依次为模型与思考档位（同一个控件，一行文字，思考档位用强调色；没有可选的模型与思考档位时不显示）与发送/停止。展开按钮在外框右上角，发送上方；窄屏时两个模式只留图标。单行版式的控件仍在一行里，展开按钮在发送旁边。展开后输入框占视图高度的大部分，回车换行，Ctrl/⌘+回车发送（运行中允许排队时为 followup，否则按回车的规则），发送按钮仍按回车的规则发送。
- 单行版式（`composerLayout: "inline"`）：正文与控件同一行，依次是前置的登记按钮、编辑器、控件（模式、模型与思考档位、上下文大小、其余登记按钮、展开、发送）。正文长高时只有编辑器长高，控件留在右下、对着最后一行；输入框窄于 520px 时控件整排折到正文下面，前置按钮留在正文前。上下文大小是一个圆环加百分比，70% 起警告色、90% 起危险色，超过窗口时满格并写实际百分比，数字在提示里；只在单行版式里画，`usage` 不知道上限或还没有用量时不画。宿主允许登记附件时（单行没有附件条的位置）退回两层。
- 带角色的选择器：`composer.roles` 非空时，模型与思考档位的下拉换成按钮加面板。按钮写“选的是谁 · 实际用的模型 · 档位”，直接选模型时不重复（实际用的模型取 `composer.effectiveModel`）。面板贴着输入框、同宽、高度固定，分“角色”“模型库”两页，切页不跳。
  - **思考档控件常驻**，在面板底部、两页都在：分段按钮（档位多于五个或面板窄于 400 像素时用缩写）。模型不能调档（`none`、`fixed`）时不画档位而写一句原因；模型能关闭思考（`off` 为 `disable`）时多一个“关闭”段；档位未经验证（`verified` 为假）时标出。分段是单选：方向键移动即选中。会话没选档时，高亮的是继承来的档（细轮廓，来源写“角色”或“模型”），旁边有“跟随”动作回到继承；选档的写入合并 200 毫秒，只发最后一次。
  - **角色页**：`models` 里 key 为空串的一项（跟随默认），梯度角色一组、专精角色另起一组，每行有角色图标，绑定了模型时还有服务商图标；用不了的角色仍能选，选了不关面板。窄于 480 像素的容器画一列，否则两列（容器查询）。
  - **模型库页**：搜索显示名、组名与 key，按组列出，组头带服务商图标，右侧能力图标、窗口、输入与输出单价；用不了的不能选，选了关面板。超过 30 个的大组默认只展开当前选中项附近（上下各 10 行），其余折叠，“显示全部 N 个”展开；搜索时不折叠。
  - **键盘**：打开后焦点在搜索框，向下进入组头与行的同一个序列（组头与行各一步，Home、End 到首尾），回车选中，Esc 关闭并还焦点；有“管理模型…”时在底部。图标由宿主按键解析（`renderers.icons`），没有解析到时画首字母块；宿主也可以直接给图片地址（`ComposerIcon` 的 `{kind: "url", src, fallback?}`，例如用户上传的服务商图标），原样显示、不经解析，图片出不来时画 `fallback` 的首字母。服务商图标按服务商实例取：同一模板的两个实例可以各有各的图标（[`models/settings-pages.md`](../models/settings-pages.md) 输出 19）。
- 模型解析不了（`availability` 为 `profile-unavailable`）时选择器仍可用，用户才能在这里改；别的不可用状态下不可用。
- 模型下拉：同组的模型右侧写组名（不同服务商的同名模型分得清）；用不了的模型灰掉、不能选，悬停看原因；宿主不收附件时不标“不支持图片”。`interaction.canManageModels` 为真时末尾有“管理模型…”，发出 `model.manage`。
- 带弹层的工具栏按钮（例如“表情”）：可以登记在 `+` 的后面（单行版式里并入前置按钮）；点了在按钮旁开一个弹层（下方放不下翻到上方），里面是登记的组件，组件可以把一段文字插在编辑器的光标处并关上弹层；关上后焦点回编辑器、光标不动，焦点已经到了别处（点了别的控件）时不抢回来；按钮按下时不夺焦点，再点一下关上；输入框只读或不能发送时按钮禁用。
- 带触发字符的工具栏按钮（例如“插入引用”插 `@`）：编辑器聚焦到末尾，前一个字不是空白或标点时先补一个空格，再插入触发字符并打开它的菜单。
- 输入以 `/` 开头且命令名与已登记的输入框命令一致时，发出 `command.run`；否则按普通文字发送。宿主在 `interaction.commands` 里列出自己做了的内置命令时，没列出的内置命令不显示、也不算已登记：输入 `/new` 按普通文字发给模型（有意的取舍：以前这些命令发出去被宿主丢弃，是死入口）。内置命令 `reload` 的说明是“重新读取规则文件”（`interaction.canCreate` 为假的 bot 档写“重新读取人设与记忆”）；`clear` 的说明是“清空模型看到的上下文，旧消息留在这里”。
- 宿主另可给 `interaction.slashCommands: {name, description: Text, argsHint?: Text}[]`（插件的命令，[`agent/conversation.md`](../agent/conversation.md) 输出 68）：列在内置命令之后；名字与视图内置命令目录里某条相同的项不列；名字与列出的命令一致的输入算已登记的命令，发出 `command.run`。`interaction.commands` 不变。
- 触发字符（`@`、`$`、`/` 及登记的其他字符）打开候选菜单，菜单内容来自 `services.resolveTriggerMenu`；菜单项可以带行尾的状态图标（`status {iconClass, label}`，同一个菜单有一项带它时每行都留出这一列，指针停在图标上显示意思）；`/` 位于正文开头时改为列出登记的输入框命令，显示说明与参数提示。方向键选择，回车或 Tab 确认，Escape 关闭。
- 输入框的内容始终是一段文字：引用、技能、选区、命令、图片、文件附件与粘贴块按统一的文字写法保存（见组件文档 `PromptEditor.md` 的“文字写法”），在输入框里显示为整体的标签或块，光标跨过和退格删除都按一整个算。输入框与历史消息的就地编辑共用这个编辑器。
- 图片与文件（PDF、txt 等）可以用“添加附件”选择、粘贴或拖入：输入框上方的附件条显示缩略图或卡片，正文在插入处留 `#N` 标签；图片一套编号，文件与粘贴块另一套。每个附件显示上传中、已就绪、失败三种状态，失败可重试或移除；会话不能登记附件时拒绝添加并在输入框上方说明原因。模型不支持图片时不拒绝：能力只作提示，发送时按实际解析的模型换成一行字。发给模型时图片保留在文字中的位置；文件以附件路径给模型，由模型按需读取。
- 粘贴文字按大小分三档：小段原样插入；中等的在粘贴处成为默认折叠的粘贴块（展开后可以直接编辑内容），以 `<paste>` 标签包起来发给模型，也可配置为放到开头、粘贴处只留位置标记；特别大的转为文件附件。阈值与放置方式可配置。Ctrl/⌘+Shift+V 粘贴原文，不分档。
- 空输入框里按上方向键调出上一条已发送的内容；Ctrl+R 搜索已发送的内容。
- 点击输入框里的标签：引用发出 `reference.open`，图片打开原图预览（纯界面行为），文件发出 `attachment.open`，技能发出 `skill.open`。
- 有待回答的提问或待批准的审批时，向导替换输入框的位置：放在消息流内容末尾、粘在底部，往上滚时浮在内容上，贴底时不盖最后一条；输入框隐藏但不卸载；最高占视图的 60%，内容内部滚动；表面和其它浮层相同；可以收起成一条小条（写等什么、第几个，没有批准按钮）。审批逐个处理，显示工具、目标与预览（`DiffView`，或命令的等宽代码块，或 nb-form 的展示态），按钮是批准、本会话都批准、以后都允许、拒绝，附言框写了字就是拒绝；事项的 `remember` 为 `false` 时没有“本会话都批准”与“以后都允许”。审批事项的 `reason` 是宿主写好的“为什么问”，显示为内容区的第一行（标题行的工具与目标之下、命令与预览之前），放不下时换行、不截断，随内容区滚动；事项的 `always` 为 `false` 时只少“以后都允许”（[`agent/permissions.md`](../agent/permissions.md) 输出 28 的“规则询问”一行）；停靠区的事项同样。一批里点“以后都允许”时，记住范围相同、`always` 为 `false` 的事项不跟着选（留给用户逐个定），“本会话都批准”照旧跟着选。翻到下一项时焦点所在的按钮在这一项没有，焦点回到向导容器。提问向导支持单选、多选、“其他答案”、表单（nb-form 编辑态）、多题切换、终止本轮。未提交的答案是纯界面状态，只在当前批次内保留。带 `within` 的事项，向导标题与收起的小条（停靠区的也是）写明是哪个工具里的调用（例如“eval 里的调用”），批量与“第几个”照旧；后代会话里代码发起的提问取不到来源，不写（已知限制）。
- `composer.resume` 是 `"interrupted"`、`"error"`、`"error-fix"` 或 `"error-wait"` 时占位文字说明上次运行被中断或上一轮出错（后两种分别写“处理后”“稍等片刻”）、回车继续，发送按钮换成继续（图标 `>>>`，大小不变）；空着发送发出 `run.continue`，写了字照常发送。为 null 或没有给时没有这一态（旧写法的布尔值改为 `ResumeState | null`，缺省显式 null）。
- 排队区的条目是 `{id, text, delivery, author?: {label: Text; icon: string}, editable?: boolean, removable?: boolean, held?: {reason: Text}}`：没有 `author` 的是用户自己的话；`editable` 缺省为真，决定有没有编辑；`removable` 缺省为真，决定有没有取消（为假时没有，例如只有发送方能撤回的提醒）；`held` 表示留着，原因文案由宿主按留着的原因写好。每条一行，按缓冲区的顺序：用户自己的标签是“补充说明”“排队”，别的发出者的标签是它的显示名与图标（颜色、宽度与截断见组件说明）。
- 有留着的条目时，列表上面多一行头行：暂停图标（提醒色）、“已暂停 N 条”、第一条留着的原因（原因不止一种时后面加“等”），右端“继续”（发出 `run.continue`）；头行只管留着的条目，原因文字先截断、“继续”保留。留着的行与就绪的行画法不同（见组件说明），读屏读作“已暂停：<正文>”；头行出现与条数变化经视图的 `role="status"` 区播报。留着的行不受“最多 3 条”的限制，就绪的行超出时收成“还有 N 条”，点开后全部列出。`availability` 不是 `ready`、不允许发送、运行在停止中或宿主正在继续（`interaction.continuing`）时，“继续”不可用（`aria-disabled`，仍可聚焦），悬停说明原因；点“继续”后焦点回编辑器。运行中也可能有留着的条目（例如宿主开的运行不放行用户停止时留下的），这时头行照样有“继续”，发送键与占位文字按运行中的规则。
- 占位文字与发送键：空闲时，有中断（或出错）的运行又有留着的条目时占位文字是“上次运行已中断，排队的话已暂停。按回车继续”（出错的三种共用一句合起来的占位“上一轮出错了，排队的话已暂停。按回车继续”）；只有留着的条目时是“按回车继续排队的话，或输入新消息一起发”；两种情况发送按钮都是继续，标题与读屏文字同占位文字的动作，空着发送发出 `run.continue`，写了字照常发送（宿主据此放行）。
- 停止的第二个选项：`interaction.stopClearing` 不为空（缓冲区里有用户自己的话，就绪或留着）且停止按钮出现时，停止按钮右边接一段下拉箭头，与停止按钮拼在一起，随停止按钮出现与消失；箭头是独立的按钮（读屏名“更多停止方式”，`aria-haspopup="menu"`、`aria-expanded`，可用 Tab 到达），打开 nb-ui 的 `DropdownMenu`，只有一项“停止并清空排队（N 条）”，选中发出 `composer.stop {clearQueue: true}`，焦点回到编辑器。点停止按钮本身仍发出 `composer.stop`。停止进行中箭头用 `aria-disabled` 不可用、保留焦点；运行收口或 `stopClearing` 变空时菜单自己关上。
- `availability` 不是 `ready` 时，输入框上方显示对应的横幅和恢复动作，输入框只读。
- 提示卡：`availability` 为 `profile-unavailable` 时，上一条的横幅画成一张提示卡：图标（`icon`，没给时是提示图标）、标题（`title`，没给时只有说明）、说明（`message`）与恢复动作，第一个动作是主按钮。卡用浮层的表面与阴影，占原来那行横幅的位置（停靠区之下、输入框之上），不叠在消息上，消息区随之变矮，贴底滚动不受影响。别的状态（`archived`、`load-error`，以及 `ready` 时不拦发送的模型能力提示）保留一行：图标、说明与动作。
- 输入框的占位文字按顺序取第一个：`availability` 不是 `ready` 且有说明时写原因（有 `title` 写 `title`，否则写 `message`）；`composer.resume` 不为 null 时写中断或出错后回车继续（同时有留着的条目时写两者合起来的那句）；空闲且有留着的条目时写继续排队的话；运行中按能怎样发送写；其余是普通的占位。
- 待处理区依次显示已登记条目；内置条目为 Workflow 待回答、工作区变更、排队消息。
- 停靠区：消息流与输入框之间的一块，放 `async: true` 的提问与带 `source` 的事项（后代会话的审批、提问、模式切换请求）。内容与同步向导相同（`AgentWizardFrame` 的 `docked` 变体），不替换输入框；是单独的组件，出现与事项变化时不移动焦点（焦点已在停靠区里时，翻页、收起、展开之后放回对应的按钮），播报经视图层常驻、视觉隐藏的 `role="status"` 区（文字带来源）。`ctx.interaction.placement` 为 `dock` 时阻塞的事项也进停靠区、没有同步向导：答完一个时焦点在停靠区里的，放到停靠区的容器上，都答完回输入框，换了会话不算答完；“本会话都批准”或“一直批准”一并提交同一会话里同一记住范围的其余审批（向导里是顺带选上，停靠区一次一个，所以由视图补）。一次一个事项：标题行有“第 n / m 个”与上一个、下一个（提问事项另接“第 k / j 题”，换事项时从第一题开始），每个单独提交（`input.submit` 带 `sessionId`），没有“全部拒绝”“终止本轮”。能收起成一条，写有几个与第一个的前半句。最高为对话视图高度的 40%（视图根节点是尺寸容器），内容区内滚动；在排队消息与可用性提示的上面。带 `source` 的标题写“子代理「名字」要……”，图标换成 `source.icon`，标题行有打开子会话的按钮（`session.select {sessionId}`）；后代会话的模式切换请求不带 `approval`（宿主不知道那个会话的审批模式），向导不问审批模式、批准不改它。标题放不下时省略号截断，计数与按钮固定在右边（同步向导同样）。同步向导出现时停靠区收成一条，排在向导下面；同步向导消失后回到用户原来的展开或收起。阴影只留很轻的一层、圆角同输入框（nb-ui 设计语言“停靠的面不用浮层的阴影档”），收起与展开相同。元素钩子 `data-agent-dock`，与同步向导的 `data-agent-wizard` 分开。
- `user` 消息带 `author` 时，头像与名称用它，不用“用户”角色。harness 适配器的选项 `authorOf(by)` 由宿主给，把路径事件上的 `by` 换成 `author`；不给时都是用户。
- harness 适配器的选项 `approvalTextOf({by, cause})` 由宿主给，把 `toolStarted.approval` 与 `nestedToolStarted.approval`（[`harness/runtime.md`](../harness/runtime.md) 输出 17、96）换成调用的 `approvedBy`；交回 `undefined` 或不给时没有这一行。`cause` 是审批的来源，与待处理事项的 `source`（来自后代会话）是两回事；视图不解释 `cause`，文案由宿主写。
- （planned）过期：`pendingInputs` 的一项可以是占位 `{id, expired: {title: Text}}`（宿主写好的工具与目标或第一题），画在它原来的位置（向导或停靠区）：一行“已过期 · <title>”加“知道了”（发出 `interaction.dismissExpired {id}`），不算等你处理、不替换输入框，状态栏的“等你批准”不数它；什么时候去掉由宿主定（[`agent/conversation.md`](../agent/conversation.md) 输出 62）。harness 适配器把 `toolResult` 的码 `expired`、`expired-run` 换成调用的 `denied` 与各自的 `note`（“你不在，到期未批准”“你不在，这次没有再问”），不归到“被规则拒绝”。
- harness 适配器把路径上的 `reloaded`、`contextCleared`（[`harness/runtime.md`](../harness/runtime.md) 输出 131、132）各合成一条系统消息，`source` 分别是 `reloaded`、`context_cleared`，`text` 为空；它们不是计数消息。
- harness 适配器标出计数消息：`countedSeq(消息 id)` 对由不带工具调用的 `assistant` 事件合成的消息给事件的 seq，其余（模型失败时的半截文字、停止时补的空回复、正在生成的、带工具调用的）为 null；之后被标成停止的那条仍算。选项 `pinned()` 为真时，压缩失败出固定会话的说法（见“用法档”），在合成那一刻读；宿主要在应用路径之前给出。
- harness 适配器的乐观消息按受理它的 `commandId` 确认（`input`、`steer` 事件带 `commandId`），不按到达的先后：留着的话先跑时，先到的是旧话。排队消息从快照与缓冲区事件读，每条带发出者、状态与原因（[`harness/runtime.md`](../harness/runtime.md) 输出 103）。宿主合并留着的话发出的那一条，乐观显示在消息流末尾；`user` 消息可带 `ahead?: number`，由适配器按“这条消息受理时放行出来、还没被取走的条数”现算，取走一条少一条，视图写“前面还有 N 条”；乐观消息在实时事件与按路径重建时都按 `commandId` 清掉。合并的那一条结果未知时，“重新发送”沿用原来的 `commandId` 与参数（含 `replaces`）；空着按继续发出的合并被明确拒绝时，不把合并的文字放回输入框，只说明原因。路径上宿主发出的 `input`、`steer` 同样经 `authorOf(by)` 换成 `author`（宿主取 `source.label`）。

### 用法档

宿主用同一个视图组件画两种对话；差别只在 `ctx` 的取值，按会话给：同一个视图里从普通会话切到 bot 的主对话，档位跟着变（消息视图就是这样用，[`agent/conversation.md`](../agent/conversation.md) 输出 53）。`ctx.interaction` 的 `placement`（缺省 `wizard`）与 `canCreate`（缺省 true）不给时就是会话档。

| 项 | 会话档（通用的对话视图） | bot 档（bot 的主对话，[`bots/view.md`](../bots/view.md)） |
|---|---|---|
| 顶栏 | Profile 图标与会话标题；顶层会话可以有新建（`newSession`）与会话列表（`sessions` 插槽） | bot 的名字与头像（`session.title`、`session.avatar`）；`interaction.canCreate` 为假：不画新建 |
| 第一屏 | 没有消息时画第一屏（`welcome`） | `canCreate` 为假：给了 `welcome` 也不画，没说过话就是空的聊天（第一屏的“最近对话”会把聊天换成别的会话） |
| 待处理事项 | `interaction.placement` 缺省：阻塞的由向导替换输入框 | `placement: "dock"`：都在停靠区，输入框照常可用；换了会话不算答完 |
| 改写历史 | 宿主按 `interaction.canMutateHistory` 给 | `canMutateHistory`、`canOpenTree` 为假：编辑、重试、从此处分支、分支树都不显示 |
| 命令 | 宿主做了的都列 | `interaction.commands` 只有 `compact`、`plan`、`mode`、`reload`、`clear` |
| 发送 | 运行中回车是补充说明、Ctrl/⌘+回车排队 | 同左；宿主照 [`agent/conversation.md`](../agent/conversation.md) 的固定会话处理（带 `settlePending`） |
| 分隔线 | 不给 `dividers`：没有按天与未读的线 | 两种都画（[`agent/conversation.md`](../agent/conversation.md) 输出 55） |
| 文案 | 压缩失败写“……或者开一个新会话” | 宿主给 harness 适配器 `pinned`：写“……可以换一个压缩模型再试” |

Lab 两档各一个场景（`AgentConversationView` 的 `bot` 场景是 bot 档）。

### 状态栏

输入框下面一行小字。左边先是数据项（缺省只有上下文圆环与百分比：点击打开上下文检查器，90% 起变红），后面是提醒：运行阶段与用时（不写具体哪一步）、等重发、等你批准或回答、费用告警、断线时的连接状态（需要操作时提供重连）。右边是数据项，缺省是累计 tokens、输入、输出、缓存命中、费用，图标与轮末用量相同，明细在悬停。Agent 模式与审批模式不在状态栏标出，看工具栏的两个控件。没选会话时不画数据项（上下文圆环、tokens 与费用），提醒项（断线）照常。

**可选项、次序与边**：上面的数据项可以由用户开关、排序、换边。状态栏有一份目录，每项有 `id`、缺省的一侧（`left`、`right`）、标题、说明、缺省显隐与来源：内置四项是 `context`（左，缺省开，上下文圆环与百分比）、`usage`（右，开，累计、输入、输出、缓存命中合成一项）、`cost`（右，开）、`model`（右，关，模型与推理档，一行文字）；宿主经注册表的 `statusItems` 再加自己的项（带 `side`、`title`、`description?`、`defaultVisible?`，缺省关）。视图的属性 `statusLine` 是用户设置 `{order?: string[]; visible?: Record<string, boolean>; side?: Record<string, "left" | "right">}`（`order` 是用户排过的 id 次序，可以不全；`visible` 是用户改过的显隐；`side` 是用户换过的边；都只记改过的），不给等于空对象。解算：每一项在 `side[id] ?? 目录的一侧`，每一侧先放 `order` 里出现的、按它的先后，再放没出现的、按目录顺序；显隐取 `visible[id] ?? 缺省`；目录里没有的 id 忽略（来源的插件被停用后设置照样留着，回来时生效）。空设置解出的就是上一段写的状态栏。提醒类（运行阶段与用时、等你批准或回答、等重发、费用超过告警线、断线）不在目录里，总显示、不受设置影响。窄时先收右边、从前往后，右边收完再收左边的数据项、从后往前，都收进右边最前面的“…”，悬停按呈现顺序写它们的文字（上下文写百分比或绝对数，宿主的项只有标题）；提醒量自然宽、不收，都收完还放不下时左边整块裁掉多出的部分。上下文收起后不能从状态栏打开上下文检查器：左边从后往前收，上下文缺省在左边第一位，最后才收。

**窄时**：规则见上一段末尾（先右后左，提醒不收）。收起与否只看状态栏自己的宽度；量到宽度 0 的项（宿主的组件还在加载、没有内容）不占位，不参与计数。

**宿主提醒**（planned）：提醒块里除断线与费用告警外，宿主可以经 `ctx.reminders` 再给出别的提醒，画法一致：警示色、不因窄而收起、宽度计入保留宽度。有 `action` 的提醒整块是一个按钮，点击发内置动作 `reminder.act {id}`；`disabled` 时点击无效、不排队，读屏读作禁用，`busy` 时显示忙碌、不可重复触发。出现与消失只做透明度过渡，不做宽度动画，减弱动效偏好下无过渡；提醒出现或消失时，状态栏里常驻的读屏提示区播报一句（出现读 `text`，消失读“已处理”）；提醒按钮有焦点时它消失，焦点回到输入框。每块外层带 `data-status-reminder="<id>"`，带动作的按钮带 `data-status-reminder-action`，禁用时同属性加 `aria-disabled`。运行中（`run.status` 不是 `idle`）时提醒照常显示、动作由宿主置为禁用；被拒的结果用与 `/reload` 相同的通知文字（[`agent/conversation.md`](../agent/conversation.md) 输出 65），不改输入框。

**右键菜单**：在状态栏上右键，弹出勾选菜单，列出目录里全部的项（插件的项标“插件”），勾选状态是当前的显隐，最后一项“状态栏设置…”。点一项发出 `statusLine.toggle {id}`（宿主改设置），“状态栏设置…”发出 `statusLine.openSettings`。没有 `statusLine` 能力的宿主（不处理这两个 action）不受影响：视图只是多画一个菜单，`statusLine` 属性与这两个 action 都是可选的，不给 `statusLine` 时不弹菜单。

### 会话列表

会话列表是包导出的独立组件，不在视图里；宿主把它放在左栏、下拉或弹窗里。会话列表弹窗的列表部分就是它。

```ts
type AgentSessionListItem = {
    id: string;
    title: string;                 // 空串时显示“未命名会话”
    description?: string;          // 第二行的补充说明，宿主写好，例如“3 轮 · 图当目录”
    updatedAt: number;             // 最近活动的时刻（毫秒）
    status: "idle" | "running" | "waiting" | "interrupted" | "error";   // 宿主按自己的状态映射；waiting 是等用户批准或回答
    note?: {text: string; icon?: string};                   // 需要注意的一句，提醒色，在说明那一行的右侧
};
// 属性：items、selectedId、state（"ready" | "loading" | "error"，缺省 ready）、errorMessage?、now、locale?（同视图）、
// header?（是否显示标题行与新建按钮，缺省显示）、labels?（覆盖标题、新建、加载中、空、出错、重试、未命名的文字）
```

- 每行固定两行，所有行等高：标题（单行截断）与时间同一行；第二行总在，左边是说明，右边依次是提醒（提醒色小字）与状态，运行中是转圈加“运行中”，已中断与出错是标记。宽度不够时说明先截完，提醒再截断。选中的行用强调色浅底并标为当前项。状态除颜色外都有文字。
- 加载中、空列表与出错同一版式：居中的圆底图标加一句说明；加载中的图标是转圈，出错时说明下面有“重试”。
- 时间按本地时区的日历日写：与 `now` 同一天写时刻，前一天写“昨天”，同一年写月日，否则加上年；`updatedAt` 晚于 `now` 时按同一天写。宿主要定期更新 `now`。
- 点一行（含已选中的）发出 `session.select`，点新建发出 `session.create`；出错时点“重试”发出 `sessions.refresh`。列表不持有展开状态：放在下拉里时，由宿主收到选中或新建后关下拉。
- 加载中、空、出错三种状态都保留标题行与新建按钮。
- 是导航式列表：每行一个按钮、Tab 逐行经过，不做方向键漫游。

### 模型目录

`AgentModelCatalog` 是从很大的模型目录里挑几个模型的窗口（不挡页面；勾选了还没加入的模型时关窗先问是否放弃，点窗口外面不关），宿主在自己的设置里用（不在对话视图里）。数据（服务商、模型、密钥状态、哪些已选过）全由宿主给，选好的引用经 `pick` 交回。

- 左栏是“全部”与各服务商：能用的在前（自定义的、密钥有值的最前），每家一个密钥状态圆点与模型数；用不了的（要登录而变量没值、云凭据链）排在分隔线后、变暗。右栏顶上一个搜索框，下面是模型表：模型（显示名与 `服务商/模型名`）、接口、上下文、推理、图片、单价（未知写“未知”，不写成免费）。
- 搜索按 `服务商/模型名` 与显示名，分精确、连续子串、模糊三层；左栏显示各家的命中数。一次最多画 200 行，多了写还有几个。
- 勾选多个后“加入候选”；已选过的写“已添加”、用不了的服务商的模型不能勾。点用不了的服务商时右栏是说明页：要设哪个环境变量、是否只能登录、目录里有几个模型。“添加自定义服务商…”发出 `add-provider`，表单由宿主做。
- 窄于 720px 先去掉接口列，窄于 560px 再去掉推理与图片列；窄于 640px 时左栏收成顶上的下拉。

### 面板与窗口

- 附件面板：网格浏览、搜索、翻页、原图预览、插入到输入框（纯界面行为）。
- 关联 Agent：上下游列表、状态，点击切换到对应会话。
- 系统提示：打开时请求加载，Markdown 渲染，刷新。
- 会话面板 `AgentSessionPanel`：搜索、作品范围、过滤菜单（Profile、已归档；选了的条件是过滤按钮上的条数，有没有选高度都不变）、按日期分组，每行带 Profile 图标。新建、归档、恢复、改名发 action，选 Profile 与改名的输入框归宿主。组件独立导出，宿主决定放在下拉还是侧栏。
- 会话面板的子会话：条目加 `parentId?`、`childCount?`、`childWaiting?`、`dimmed?`（个数与提醒由宿主按未过滤的会话算好）。条目带 `parentId` 且父会话也在条目里时，子会话挂在父会话下，跟父会话在同一个日期组。父会话第二行右边“N 个子代理”是折叠开关，是与打开会话的按钮并列的兄弟按钮（`aria-expanded`、`aria-controls`），左边不留空槽；子会话列表是嵌在父会话行下的列表，每个一行（图标、标题、说明、状态），图标对齐父会话的标题。父会话行的“N 个子代理”与“子代理等你处理”用 `childCount`、`childWaiting`。展开有三种来源：用户手动展开或收起；`selectedId` 的祖先、`childWaiting` 为真的、属性 `expandFor?: string[]` 列出的子会话的祖先会自动展开，自动只在这些输入变化时生效一次，之后手动的优先；展开记录受控（属性 `expanded` 与事件 `update:expanded`），由宿主持有，面板关掉再打开还在。宿主的过滤命中子会话时把它的祖先一并交进条目（祖先带 `dimmed: true`，弱化显示，读屏说明它只是上级）；父会话不在条目里的子会话不列出。`AgentSessionList` 不变。
- 分支树：顶栏菜单打开，`interaction.canOpenTree` 为真才有入口；打开时发 `tree.refresh`，关掉时发 `tree.closed`，数据在 `panels.sessionTree`。内部节点（模型请求、轮次边界）穿过去，只显示用户的话、回复与工具；过滤有默认、不含工具、只看用户、全部。两种视图共用搜索与选中，写节点数与分叉数，图标按说话的人着色：
  - 列表（缺省）：竖着一行一个节点，分叉处缩进线，线按分支着色；当前路径的字亮、别的暗，当前那行有底色，有分叉的行写几条分支，分支的开头能收起。上下键选，左右键收起展开，回车切换。
  - 图：节点是小块，线连起来，当前路径强调色，别的分支各一种颜色；排列方向可调，缺省从上往下，也可以从左往右。分叉节点上有“‹ 1/3 ›”，点一下把选中换到另一条分支，先看再切。方向键沿时间走到父节点或孩子，垂直于时间的方向换分支。节点超过 1,500 个时说明并让用列表。
  - 底部写选中的节点与 id（点了复制）、“切换到这条分支”：已在当前路径或不能改写时不可点。切换后关闭。
- 上下文检查器：组成（下一次请求各块的估算、窗口与压缩线）、缓存（本会话与最近一次的命中率、累计用量；服务商不报缓存时说明，不写 0%）、系统提示词（展开时才发 `systemPrompt.load`）、扩展的槽、诊断、刷新。视图持有开关：打开时发 `context.refresh`，关掉时发 `context.closed`，宿主放掉数据；换会话时关掉。`interaction.canInspectContext` 为真时才有入口：状态栏的圆环与缓存命中、顶栏菜单。数据在 `panels.contextInspection`，算不出时 `state` 为 `unavailable` 并带原因。不做缓存时间线与请求选择。

### action

| 分组 | action |
|---|---|
| 会话 | `session.create {profileKey?}`、`session.select {sessionId}`、`session.rename {sessionId, title}`、`session.archive {sessionId}`、`session.restore {sessionId}`、`sessions.query {query}`、`sessions.refresh`、`view.close` |
| 消息 | `message.copy {messageId}`、`message.editStart {messageId}`、`message.editCancel`、`message.editSubmit {messageId, text}`、`message.retry {messageId}`、`message.branchFrom {messageId}`、`message.resend {messageId}`、`message.dismiss {messageId}`、`branch.switch {messageId, direction}`、`tool.copy {toolCallId}`、`history.loadPrevious`、`history.refresh` |
| 引用与文件 | `reference.open {target}`、`link.open {href}`、`file.openDiff {path, toolCallId}`、`attachment.open {target}`、`skill.open {name}` |
| 输入框 | `composer.submit {text, delivery}`（`delivery` 为 `prompt`、`steer` 或 `followup`；附件都写在文字里，不另带）、`composer.stop`（可带 `clearQueue: true`）、`composer.draftChanged {text}`、`composer.fill {text}`（把一段文字换进输入框，宿主换草稿并加版本）、`composer.attachmentAdded {localId, kind, file}`（`kind` 为 `image` 或 `file`）、`composer.attachmentRetry {localId}`、`composer.attachmentRemoved {localId}`、`command.run {name, argsText}`、`menu.opened {trigger}`、`menu.selected {trigger, id}`（确认了宿主菜单里的一项，标签已经插入；宿主据此做插入之外的事，例如问要不要初始化 Skill） |
| 运行设置 | `mode.set {mode}`、`model.set {modelKey}`、`thinking.set {level}`、`model.manage`、`runtime.reset` |
| 审批与提问 | `input.submit {batchKey, resolutions, sessionId?}`（`batchKey` 是事项 id，一个事项一条；`resolutions` 是 `{kind: "approval", decision, note?}` 或 `{kind: "question", answer: {text, data}}`；`sessionId` 是事项所在的会话，带 `source` 的事项提交时有）、`input.cancelRun`、`input.resync`、`wizard.state {state}`（向导的界面状态，宿主放回 `ctx.wizardState`）、`dock.state {state}`（停靠区的界面状态，宿主放回 `ctx.dockState`）、（planned）`interaction.dismissExpired {id}`（收起过期的占位） |
| 中断与排队 | `run.continue`、`queued.edit {id}`、`queued.remove {id}` |
| 审批模式 | `approval.set {mode}` |
| 恢复 | `availability.act {action}`、`connection.reconnect` |
| 状态栏 | `statusLine.toggle {id}`、`statusLine.openSettings`（见“状态栏”）、（planned）`reminder.act {id}`（宿主提醒的动作） |
| 面板数据 | `attachments.query {search, offset}`、`linkedAgents.refresh`、`systemPrompt.load {refresh}`、`tree.activate {entryId}`、`tree.copyId {entryId}`、`context.selectTrace {traceId}`、`context.refresh` |
| 工作区变更 | `changes.select {path}`、`changes.accept {path}`、`changes.acceptAll`、`changes.refresh`、`changes.openInbox` |
| Workflow | `workflow.submit {runId, answers}`、`workflow.cancel {toolCallId}` |
| 插件 | `type` 为 `<插件 id>:<名称>`，负载由插件自行定义 |

## 状态与转换

本能力不引入持久状态。视图自持的纯界面状态包括：每个轮次是否被手动展开或收起、思维链、工具组、卡片与步骤的展开状态、面板与弹窗开关、输入框文字与图片的本地编辑、提问向导的未提交答案、视图模式（未受控时）、滚动吸底状态。

| 状态 | 事件 | 结果 |
|---|---|---|
| 轮次运行中 | 运行正常结束 | 中间 content 并入思维链，整轮收起，只露出结果与轮末汇总；按锚点规则保持阅读位置 |
| 已结束的轮次 | 用户点击整轮摘要行 | 切换收起状态，并标记为已手动操作 |
| 轮次运行中 | 运行进入等待 | 提问控件常显，提问向导替换输入框 |
| 轮次运行中 | 运行出错或被停止 | 错误或“已停止”常显在末尾 |
| 任意思维链 | 用户点击摘要行 | 切换折叠状态 |
| 任意 | `ctx.session` 的会话变化 | 清空全部纯界面状态，定位到最新内容 |
| 输入框只读（`availability` 非 `ready`） | `availability` 变为 `ready` | 输入框可编辑，横幅消失 |
| 视图模式 `turns` | 从溢出菜单选择“原始视图” | 变为 `raw`，发出 `update:viewMode` |

同一 action 可以重复发出，视图不去重；是否幂等由宿主决定。视图在发出 `composer.submit` 后不清空输入框；宿主受理提交后提供一个文字为空的新版本草稿，视图据此清空。这样提交失败时文字不会丢失。

## 副作用与数据

无副作用。视图不读写浏览器存储、不发起网络请求、不读写剪贴板、不自行计时轮询；复制、上传、持久化草稿等都通过 action 交给宿主。运行中用时依据 `ctx.now` 计算，因此在 Lab 中可以确定性回放。弹窗与浮层渲染到 `teleportTarget` 指定的位置，目标不存在时就地渲染。

## 失败与恢复

- 注册表构造时同一扩展点出现重复 `id`，或两个工具渲染器声明相同的工具名或前缀，或两个条目渲染器声明相同的 `customType`：构造失败并报出冲突的扩展点和 `id`、工具名或 `customType`，不静默覆盖。
- 某个渲染器渲染时抛错：只有该项降级为通用卡片并显示“此内容无法显示”，视图其余部分继续工作；错误通过开发诊断输出。工具渲染器的摘要、合并摘要、文件影响或 diff 回调抛错时，该项按通用渲染器的写法显示，没有 diff 时退回原始参数与结果。条目组件抛错时这条附注退回默认的淡色一行。
- 工具没有匹配的渲染器：使用通用渲染器，类别为 `other`。
- ctx 中引用了不存在的数据（例如 `branches` 指向不存在的消息）：忽略该引用，不报错。
- 宿主没有注入 Markdown 显示组件或提示词编辑器：用包内的缺省实现，Markdown 按纯文字显示，输入框退化为普通文本框（没有标签、附件与粘贴块）。
- 宿主注入了翻译端口却没有登记本包的目录：本包的文字显示为键名，由宿主的翻译引擎报缺键；不悄悄换成包内的中文。
- `services.resolveAttachmentUrl` 返回空或没有提供：附件显示“不可用”占位，不发起请求。
- `availability` 为 `load-error` 或 `profile-unavailable`：显示说明和恢复动作，消息流仍可阅读，输入框只读。
- 提交后宿主一直没有提供新版本草稿：输入框保持原文，由宿主通过 `availability` 或消息的 `delivery` 状态告知结果。

## 边界与兼容

- 视图是 `packages/nb-agent-ui` 包，建在 nb-ui 之上；Markdown 显示与提示词编辑器由宿主注入。数据层、接口调用与持久化属于宿主，当前宿主只有新应用 Component Lab 的场景；包里另有把 harness 会话日志与事件合成视图消息的适配器，供宿主使用。数据层的后续方案见[数据层后续提案](../../../packages/neuro-book-legacy/docs/proposals/agent-session-data-layer.md)。
- 视图不依赖旧应用 `packages/neuro-book-legacy`；旧组件的行为不受本规范约束。
- 顶层视图的能力标签只有 `state:local`、`state:inject`（宿主注入的渲染组件）与 `env:portal`；各渲染器与子组件的标签为空或只有 `state:local`，符合[组件规范](../../standards/code/components.md)。
- 视觉取值遵循 [nb-ui 设计语言](../../../packages/nb-ui/docs/design-language.md)与 [UI 开发规范](../../../packages/nb-ui/docs/ui-development-spec.md)，明暗两种主题都要满足对比度要求。
- 注册表中对插件稳定的部分，在 `runtime.plugins` 定型后另行确认；在此之前，注册表形状可以随内置需要调整。
- 界面文字在本包自带的消息目录里（命名空间 `nb-agent-ui`，源语言 zh-CN，经 `@notnotype/nb-agent-ui/locales` 导出），按[界面语言与消息目录](i18n.md)显示：宿主注入了翻译端口时登记这份目录，语言以端口为准，`locale` 属性不起作用；没有注入时视图、会话列表与模型目录按 `locale`（缺省 zh-CN）用缺省端口，单独挂载的内部零件用中文。分轮规则、注册表与 harness 适配器产出的文字是文字引用，显示时才翻译。宿主与插件登记的文字写中英两份或文字引用。
- 折叠的思维链不渲染其内部步骤，保证长会话的渲染开销与展开的内容量成正比。
- 消息流的根元素带 `data-nb-agent="skip"`，应用内 Agent 的界面快照不列消息内容（[`agent/page-agent.md`](../agent/page-agent.md) 输出 3）；输入框、待处理区、状态栏与会话列表不带。

## 验收与 Smoke

1. Given 一个已结束轮次，含 12 次普通工具调用（8 次读取、2 次改文件）、3 次任务清单调用、2 条系统提醒与若干中间 content，When 以分轮视图显示，Then 可见的只有用户消息、一行整轮摘要（写明 15 次操作、读了 8 个文件，改了 2 个）、最终回复，以及同一行里列出两个文件的改动文件条和用量；任务清单、系统提醒、思维链与中间 content 都收在整轮摘要里。
2. Given 同一轮次，When 点击整轮摘要行，Then 过程按时间顺序展开：3 张任务清单卡片、2 条淡色提醒、被它们切开的几条思维链摘要行；When 再点击一条思维链的摘要行，Then 它逐项展开，连续读取合为工具组，改文件各占一行，并入的中间 content 以 Markdown 显示，消息之间有边界。
3. Given 一个运行中的轮次，When 显示，Then 中间 content 常显，思维链保持折叠，最后一条思维链的摘要行显示转圈和当前执行的那一步；When 运行正常结束，Then 中间 content 并入思维链，整轮收起；When 用户随后展开它，Then 之后的自动规则不再改变它。
4. Given 用户向上滚动阅读，When 下方运行中的轮次结束并整轮收起，Then 视口中可见内容的位置不跳动；When 随后用户从输入框发出一条消息，Then 回到最新内容并恢复跟随。
5. Given 运行进入等待，When 显示，Then 提问控件常显，提问向导替换输入框；提交答案发出 `input.submit`。
6. Given 最新一轮运行出错或被停止，When 显示，Then 该轮展开，末尾显示错误或“已停止”，不显示内部英文错误原文；较早的出错轮次收起时错误仍露出。
7. Given 从历史加载的多个轮次，When 显示，Then 全部整轮收起；向上滚动加载更早一页后，可见内容位置不变。
8. Given 运行中的探查工具组，When 组内工具依次执行，Then 组保持折叠，组头显示当前执行项；某项出错时该项单独露出，所在思维链的摘要行计入失败次数。
9. Given 溢出菜单，When 选择“原始视图”，Then 消息逐条显示、系统条目全部可见，发出 `update:viewMode`；再次选择回到分轮视图。
10. Given 投递状态未知的用户消息，When 显示，Then 有文字说明及“重新发送”“移除”，分别发出 `message.resend` 与 `message.dismiss`。
11. Given 允许补充说明与排队的运行中输入框，When 输入文字后回车、Ctrl/⌘+回车、清空后点击按钮，Then 依次发出 `delivery` 为 `steer` 的 `composer.submit`、`delivery` 为 `followup` 的 `composer.submit`、`composer.stop`。
12. Given 已登记的 `compact` 命令，When 输入 `/compact 保留人物设定` 并发送，Then 发出 `command.run {name: "compact", argsText: "保留人物设定"}`；输入未登记的 `/foo` 时按普通文字发送。
13. Given 插件登记的新工具渲染器（类别 `explore`），When 该工具连续调用两次，Then 它们并入同一工具组，旧有分派代码无需修改。
14. Given 两个 `id` 相同的顶栏动作，When 构造注册表，Then 构造失败并指出冲突项。
15. Given 一个渲染时抛错的渲染器，When 显示对应工具，Then 该项降级为通用卡片，其余消息正常显示。
16. Given `availability` 为 `archived`，When 显示，Then 输入框只读，横幅提供恢复动作，点击发出 `availability.act`。
17. Given 390 × 844 视口，When 依次查看各 Lab 场景，Then 无横向滚动，顶栏标题区域不小于 160px，核心操作都能完成。
18. Given 明暗两种主题，When 查看各 Lab 场景，Then 文字与背景对比度满足 nb-ui 规范。
19. Given Lab 时间线回放一次完整的 ReAct 运行，When 从头播放与直接跳到同一步，Then 两者界面一致。
20. Given 已结束的一轮，结果工具先被退回一次、再交成功一次，其后跟着一条压缩分隔线，When 以分轮视图显示，Then 整轮收起后答案卡片仍露出，被退回的那次收在过程里，整轮摘要的操作次数不含交成功的那次；助手一侧的复制发出 `tool.copy`。
21. Given 宿主登记的 `node` 与详细内容组件，When 显示并点击其中的出处，Then 组件收到 ctx、服务与界面语言，发出的 `reference.open` 到达宿主；点击消息里的图片打开原图预览，宿主收不到预览 action。
22. Given `processDisclosure` 为 `live` 的运行中轮次，When 工具依次执行，Then 思维链与工具组展开、逐步列出每一步；When 运行结束，Then 整轮照常收起。
23. Given 运行中、`interaction` 既不允许补充说明也不允许排队，When 输入文字后回车或 Ctrl/⌘+回车，Then 不发出 `composer.submit`，输入框可继续输入，发送按钮禁用；只允许补充说明时 Ctrl/⌘+回车不发送；输入已登记的 `/` 命令时照常发出 `command.run`；`waiting` 与 `stopping` 时同运行中。
24. Given 没有可选模型与思考档位、`header` 为 false、也不提供 `resolveAttachmentUrl` 与 `resolveTriggerMenu` 的宿主，When 显示，Then 没有顶栏与模型下拉，附件显示不可用占位且点击不报错，输入 `@` 不打开空菜单；消息流为空且 `availability` 为 `loading` 时显示加载中。
25. Given 两个工具渲染器声明同一工具名，When 构造注册表，Then 构造失败并指出工具名；前缀 `list_` 与 `list_x_` 同时登记时 `list_x_items` 匹配后者，与登记顺序无关。

26. Given 五个会话（选中、运行中、已中断、出错、带提醒），When 显示会话列表，Then 每行有标题、说明、时间、状态与提醒，各行等高；点一行（含已选中的）发出 `session.select`，点新建发出 `session.create`；时间按日历日写今天的时刻、昨天、月日、年月日。
27. Given 会话列表处于加载中、空、出错，When 显示，Then 各有对应的说明且保留标题行与新建按钮；出错时点重试发出 `sessions.refresh`；`header` 为 false 时没有标题行；`labels` 覆盖包内文字。
28. Given 最终回复带一条已登记 `customType` 的附注，When 整轮收起，Then 宿主组件画在回复气泡里，收到 ctx、服务、界面语言、这条附注与消息，点出处发出的 `reference.open` 到达宿主；附注在中间文字上时随那一行展开显示，在没有文字的消息上时作为独立一行；没登记的 `customType` 与抛错的组件都显示为淡色一行；两个条目渲染器声明同一 `customType` 时构造失败。
29. Given 结果工具退回一次再交成功，When 展开整轮，Then 被退回的那次是思维链里的一行，宿主的 `node` 组件只出现一次，退回前后的过程是同一条思维链；全部被退回时这一轮没有结果区；运行结束时仍没有结果的结果调用同样是一行。Given 回复之后依次是压缩分隔线与系统提醒，Then 回复仍在结果区。
30. Given 思考第一行是 `**Finding X**`、`## X` 或两段粗体首尾相接，When 思考折叠，Then 露出去掉标记的文字，首尾相接的只露出第一段；行内代码里的星号、`snake_case`、`读取_章节_摘要`、`#伏笔` 保留；宿主注入了 `markdownPreview` 时用它。
31. Given 一个 `explore` 渲染器在一组里处理了三次调用，When 显示组头，Then 它的合并摘要收到这三次调用、可以按参数写（例如“读了第 33–37 章”）；合并摘要抛错时退回“调用了 3 次”。
32. Given 单行版式、带“插入引用”前置按钮（触发字符 `@`）的输入框，When 显示，Then 前置按钮在正文前、控件在同一行；正文以中文结尾时点按钮，Then 正文变成“原文 @”且引用菜单打开，没有发出插件 action；允许登记附件时退回两层。上下文用量 21%、75%、95%、120% 依次是普通、警告、危险、危险（写 120%），没有用量或不知道上限时不画。
33. Given 模型下拉里有两家的同名模型、其中一家用不了，`canManageModels` 为真，When 打开，Then 两项右侧各写服务商，用不了的那项灰掉并写原因，末尾“管理模型…”发出 `model.manage`。
34. Given 模型目录（能用、没值、要登录、云凭据链的服务商各一），When 打开，Then 左栏分两段；搜 `gpt` 只剩命中，勾两个后“加入候选”按勾选先后交回引用并关闭；已选过的写“已添加”不能勾；点要登录的服务商右栏写明要设的变量。
35. Given 宿主注入了英文的翻译端口、视图的 `locale` 是 zh-CN，When 显示，Then 视图与其中的 nb-ui 控件都是英文；端口换成中文后不重新挂载就变成中文。没有注入时 `locale` 为 en-US 显示英文，不传显示中文；单独挂载的内部零件显示中文。
36. Given 登记了三个允许常驻的顶栏动作与一个不允许常驻的，When 显示，Then 顶栏放 `order` 最小的两个，另两个在溢出菜单里、排在“原始视图”之前；点溢出菜单里的一项发出它的 action；登记一个目标是面板的顶栏动作时构造注册表失败。
37. Given 一次 `eval` 调用带三个子调用（读成功、写成功、写被拒）且父调用 `error`，When 显示，Then 思维链摘要算上读与写成功的两个文件、轮末改动列出写成的那个；折叠的卡片副标题写计数，下面列出写成的与被拒的两行（被拒的写出目标文件）；原始视图在这次调用下列出三个子调用。
38. Given 排队区有两条留着、一条就绪的条目（留着的原因不同），When 显示，Then 头行写“已暂停 2 条”与第一条的原因加“等”，留着的两行不受 3 条限制；点头行的“继续”与空着回车都发出 `run.continue`，写了字回车发出 `composer.submit`；`availability` 不是 `ready` 时“继续”不可用；中断与留着同时成立时占位文字是合起来的那句；390 宽的英文场景里原因先截断、“继续”完整。
39. Given 运行中、`interaction.stopClearing` 为 `{count: 3}`，When 用 Tab 到下拉箭头、回车、选“停止并清空排队（3 条）”，Then 发出 `composer.stop {clearQueue: true}`、焦点回到编辑器；点停止按钮本身发出不带 `clearQueue` 的 `composer.stop`；停止进行中箭头 `aria-disabled`；输入框里有字时箭头与停止按钮一起不出现。
40. （已删除）提醒在排队区与消息流里的样子由宿主用已有的字段写好（`author`、`editable: false`、`held`，系统消息 `source: "reminder"`），视图没有为它新增的行为，见 [`agent/conversation.md`](../agent/conversation.md) 输出 51。
41. Given `ctx.interaction.placement` 为 `dock`、一个阻塞的提问，When 显示，Then 提问在停靠区、没有同步向导、输入框可见可用；不给时提问由向导替换输入框。Given 停靠区里同一会话的两个 `write` 审批、一个 `shell` 审批与一个后代会话的 `write` 审批，When 第一个选“本会话都批准”，Then 发出两条 `input.submit`：第一个与另一个同会话的 `write`。Given 焦点在停靠区里、答完的事项被宿主去掉，Then 焦点放到停靠区的容器上，都答完回到输入框。
42. Given `session.avatar`，When 显示顶栏，Then 中列是头像图片、没有 Profile 图标；不给时照旧是图标。
43. Given `dividers.day` 为真、三轮分别在前天 23:50（跨到昨天 00:10 才结束）、昨天、今天，When 以分轮视图显示，Then 三轮之前依次是两天前的月日、“昨天”、“今天”，跨零点的那一轮只在轮前有一条；第一条消息没有时间的轮按下一条有时间的算；消息时间晚于 `now` 写“今天”；`unreadFrom` 指向第三轮里的回复时，第三轮之前是“今天”再“以下是新消息”；指向不在已加载消息里的 id 时没有未读线；原始视图两种都没有。Given 不给 `dividers`，Then 渲染与改动前相同。
44. Given harness 适配器的 `pinned()` 为真，When 一次只压缩的运行失败（系统条目），Then 是固定会话的说法；为假或不给时是“……或者开一个新会话”。`countedSeq` 对最终回复给 seq，对带工具调用的、半截文字、补的空回复给 null。
45. Given 一个审批事项带 `reason: "审批模式是“每次询问”"`、另一个带 `always: false`、第三个带 `remember: false`，When 向导依次显示，Then 第一个的第一行是这句、在标题行之下、命令与预览之前，有批准、本会话都批准、以后都允许、拒绝；第二个没有“以后都允许”、有“本会话都批准”；第三个两个都没有；停靠区里的同样三个事项结果相同。另一批两个事项记住范围相同、第二个带 `always: false`：在第一个点“以后都允许”后第二个仍未选；焦点在第一个的“以后都允许”上按 Enter 翻到第二个后，焦点仍在向导里。
46. Given harness 适配器给了 `approvalTextOf`，日志里一次 `write` 的 `toolStarted.approval` 带 `cause`、一次 `eval` 的子调用的 `nestedToolStarted.approval` 带 `cause`、一次调用只有 `by: "user"`、一条旧日志的调用只有 `by: "mode:allow-writes"`，When 展开这四次调用的详情，Then 前三次的最后一行是 `approvalTextOf` 交回的文字，它对旧调用交回 `undefined`、旧调用没有这一行；不给 `approvalTextOf` 时都没有。带 `cause` 而出错的调用、带 `cause` 而结果还没到的调用，最后一行同样是那句。
47. （planned）Given `pendingInputs` 里一个阻塞的审批换成占位 `{id, expired: {title: "写 project://a.md"}}`、日志里一次调用的结果码是 `expired`、另一次是 `expired-run`，When 渲染，Then 原向导的位置是一行“已过期 · 写 project://a.md”与“知道了”、输入框可用，点“知道了”发出 `interaction.dismissExpired`；两次调用都是 `denied`，说明分别是“你不在，到期未批准”“你不在，这次没有再问”；停靠区（`placement: "dock"`）里同样。
48. Given harness 适配器读到的路径是两轮对话、一条 `contextCleared`、再一轮，When 以分轮视图显示，Then 前两轮照常、第二轮的结果之后是“已清空上下文”的分隔线，第二轮整轮收起时线仍在、结果仍露出；`reloaded` 画成“已重新读取规则文件”的线；两种线都不能展开，`countedSeq` 对它们给 null；`interaction.commands` 列了 `reload`、`clear` 时 `/` 菜单显示这两条与新的说明。
49. Given `composer.resume` 为 `"error"`、`"error-fix"` 或 `"error-wait"`，When 显示，Then 占位文字是各自那句、发送键是继续，空着回车发出 `run.continue`；同时有留着的条目时是合起来的那句；不给 `resume` 字段时没有继续态。
50. Given 最新一轮在跑、`run.retry = {attempt: 2, max: 5, resumeAt: now+3000, cause: {kind: "network", status: 503}}`，When 显示，Then 气泡末尾一行“模型服务繁忙（503），3 秒后重发（第 2/5 次）”，时间每秒减；`resumeAt` 变 null 时同一行变“正在重发”，不卸载；这一轮有结果后这一行消失。
51. （planned）Given `ctx.reminders` 先是空、再给一块带动作的“人设改过了”（动作“应用”）与一块不带动作的记忆提醒，When 显示，Then 两块都在提醒块里、有警示色与各自的 `data-status-reminder`，窄宽（390）放不下时后面的块被省略号截断、不收进“…”、不挤掉右侧的上下文用量；点第一块发出 `reminder.act` 且带它的 `id`；不带动作的那块不是按钮。Given 动作 `disabled`，Then 按钮 `aria-disabled`、点击不发出动作；`busy` 时点击同样不发出。Given 提醒从数组里去掉，Then 读屏提示区有“已处理”，`prefers-reduced-motion` 下没有过渡类；按钮有焦点时去掉，焦点回到输入框。Given 数组一直为空，Then 提醒块里没有任何宿主提醒的元素。

Smoke：分轮、摘要、发送规则与注册表有单元测试（`packages/nb-agent-ui` 的 `bun run test`，第 13、14、15、20、23、25、28 到 31、34 条的搜索）；第 21、22、24、26 到 29、32 到 35 条另有挂载测试（`*.dom.test.ts`）与 e2e；消息流随时间变化的行为与输入框由新应用的 `bun run test:e2e -- lab-agent-ui` 覆盖（第 4、7、9、10、11 条及“历史与滚动”），全部 Lab 场景的手机宽度巡检在 `lab-scenes.e2e.ts`。第 18 条没有单独的自动检查：颜色都取 nb-ui 的文字与背景 token，对比度由 token 保证。

## 实现合同

- **公开入口**：`@notnotype/nb-agent-ui`（核心，纯 TS：视图合同、注册表、`createAgentContext`、输入框动作、harness 适配器与转录器）、`./vue`（渲染层：对话视图、会话列表、模型目录窗口）、`./locales`（目录）、`./lab` 与 `./lab-sources`（Lab 用）、`./tailwind.css`。视图里的零件不是宿主接口。
- **owner 与依赖方向**：`packages/nb-agent-ui` 拥有；核心只依赖 `@notnotype/nb-ui/text`，渲染层只依赖 `vue`、`@notnotype/nb-ui` 与核心；Markdown、输入框与翻译由宿主注入，不引用宿主源码。宿主的接线在 `nbook.agent` 的 `web/session-host.ts`。
- **关键不变量**：
  - 分轮视图能从 `Message[]` 反推，过程默认收在整轮摘要里，运行中与结束后的展开规则不互相覆盖（`conversation-turns.test.ts`、`process-summary.test.ts`、`AgentConversationView.dom.test.ts`）。
  - 界面只经 ctx、服务与 action 与宿主交互，工具渲染器、条目渲染器与面板都经注册表，同名冲突时构造失败（`registry.test.ts`）。
  - 核心与渲染层的导入边界：核心不引 Vue，两层都不引宿主源码（`boundary.test.ts`）。
  - 转录器按内核事件还原消息，不丢锚点与路径，分支与回退目标据此选取（`kernel-transcript.test.ts`、`harness.contract.test.ts`）。
  - 翻译端口换了不重新挂载就跟着变，两套目录的键与占位符一致（`text.dom.test.ts`、`locales.test.ts`）。
  - 两种用法档只差 ctx 的取值，不给新字段时渲染与改动前相同；轮与轮之间的线只看消息与 `ctx.dividers`，`now` 每秒变不重算出不同的线；适配器标出的计数消息与 bots 的未读同一口径（`stream-dividers.test.ts`、`kernel-transcript.test.ts`、`AgentConversationView.dom.test.ts`）。

## 证据

- 批准依据：[Agent 对话视图重做提案](../../../packages/neuro-book-legacy/docs/proposals/agent-conversation-view.md)（2026-09-28 accepted）；开发者 2026-10-21 定单独成包 `nb-agent-ui`、做完整版（[w00019](../../../.agents/works/w00019-agent-conversation-view/README.md)）。t36 的对话面板改版（顶栏三列、返回、送到面板头的标题区、去掉横线与顶端渐隐、第一屏与 `composer.fill`、状态栏没选会话时、模型不可用的提示卡与占位）：[w00032 t36 计划](../../../.agents/works/w00032-agent-integration/tasks/t36-conversation-panel-redesign/plan.md)，开发者 2026-11-16 确认（t36 决定 1、9，依 t29 决定 5 到 11）。；状态栏的可选项、窄时收起与右键菜单依据 [w00032 t37 计划](../../../.agents/works/w00032-agent-integration/tasks/t37-status-line-customization/plan.md)，开发者 2026-11-17 确认（t37 决定 1–3）；“状态栏”的分边、窄时规则与去掉模式标记依据 [w00032 t38](../../../.agents/works/w00032-agent-integration/tasks/t38-status-line-sorting/README.md) 决定 1、3，开发者 2026-11-18 确认；缓冲区条目的就绪与留着、放行、继续与停止的两个选项（本 Task 加的条目）依据 [提案：输入缓冲区](../../proposals/agent-input-buffer-states.md)（2026-11-18 接受）与 [w00043 t14](../../../.agents/works/w00043-neurobot/tasks/t14-input-buffer-states/README.md)，逐句核对后晋升（[核对处理](../../../.agents/works/w00043-neurobot/tasks/t14-input-buffer-states/evidences/promotion-check-disposition.md)）。用法档、停靠档、头像、`closable`、轮与轮之间的线与固定会话的说法：[w00043 t15](../../../.agents/works/w00043-neurobot/tasks/t15-messages-view/README.md) 的决定 3–9。；消息流的 skip 标记（边界与兼容，planned）依据 [w00033 t03 计划](../../../.agents/works/w00033-page-agent/tasks/t03-ui-guide/plan.md)（开发者 2026-11-26 确认）；过期的占位与说明（planned，验收 47）见 [w00043 t10](../../../.agents/works/w00043-neurobot/tasks/t10-schedule/README.md)。
- 批准依据：`reloaded`、`context_cleared` 两种线、内置命令 `reload` 与 `clear` 的说明、bot 档的命令（验收 48）依据开发者 2026-11-30 对 [w00043 t22](../../../.agents/works/w00043-neurobot/tasks/t22-reload-and-clear/README.md) 的决定；开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。
- 批准依据：审批向导的第一行与记住类按钮、翻页焦点、工具详情的放行来源与 `approvalTextOf`（视图数据的 `approvedBy`、消息与向导里的相关句、验收 45、46）依据 [提案：Agent 审批简化](../../proposals/agent-approval-simplification.md) 与 [w00043 t13](../../../.agents/works/w00043-neurobot/tasks/t13-approval-simplification/README.md)（开发者 2026-11-30 选“审批来源在视图层只收宿主写好的文字”），开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。；插件命令清单的（planned）句子依据 [w00032 t47](../../../.agents/works/w00032-agent-integration/tasks/t47-agent-slash-commands/README.md)（开发者 2026-12-07 定）
- 批准依据：插进来的消息（“分轮视图”里的拆组与画法、视图数据的 `modelVisible`）依据开发者 2026-12-09 在 [w00032 t49](../../../.agents/works/w00032-agent-integration/tasks/t49-slash-command-result-display/README.md) 的决定，逐句核对见 [`evidences/promotion-check.txt`](../../../.agents/works/w00032-agent-integration/tasks/t49-slash-command-result-display/evidences/promotion-check.txt)。
- 出错后继续与重发行（视图数据 `run.retry`、`composer.resume` 的出错三态、分轮视图的重发行与继续之后、验收 49、50，w00043 t35 晋升）：实现在 [`kernel-transcript.ts`](../../../packages/nb-agent-ui/src/kernel-transcript.ts)、[`conversation-turns.ts`](../../../packages/nb-agent-ui/src/conversation-turns.ts)、[`vue/composer/AgentConversationComposer.vue`](../../../packages/nb-agent-ui/src/vue/composer/AgentConversationComposer.vue)；测试在 [`kernel-transcript.test.ts`](../../../packages/nb-agent-ui/src/kernel-transcript.test.ts)、[`conversation-turns.test.ts`](../../../packages/nb-agent-ui/src/conversation-turns.test.ts)、[`vue/composer/AgentConversationComposer.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/composer/AgentConversationComposer.dom.test.ts)；[核对记录](../../../.agents/works/w00043-neurobot/tasks/t35-error-continue/evidences/promotion-check.txt)。
- 批准依据：出错后继续与重发行（视图数据 `run.retry`、`composer.resume` 的出错三态、分轮视图的重发行与继续之后、验收 49、50）依据开发者 2026-12-12 在 [w00043 t35](../../../.agents/works/w00043-neurobot/tasks/t35-error-continue/README.md) 的决定（方向、五项待确认与两项审查引出的调整），逐句核对见 [`promotion-check.txt`](../../../.agents/works/w00043-neurobot/tasks/t35-error-continue/evidences/promotion-check.txt)。
- 实现入口：[`packages/nb-agent-ui/src/index.ts`](../../../packages/nb-agent-ui/src/index.ts)、[`vue/index.ts`](../../../packages/nb-agent-ui/src/vue/index.ts)、[`kernel-transcript.ts`](../../../packages/nb-agent-ui/src/kernel-transcript.ts)、宿主接线 [`web/session-host.ts`](../../../packages/neuro-book/src/plugins/agent/web/session-host.ts)；顶栏三列与送到面板头：[`AgentConversationHead.vue`](../../../packages/nb-agent-ui/src/vue/head/AgentConversationHead.vue)；第一屏：[`AgentWelcome.vue`](../../../packages/nb-agent-ui/src/vue/stream/AgentWelcome.vue)；提示卡：[`AgentNoticeCard.vue`](../../../packages/nb-agent-ui/src/vue/composer/AgentNoticeCard.vue)；`composer.fill`：[`composer-actions.ts`](../../../packages/nb-agent-ui/src/composer-actions.ts)；轮与轮之间的线：[`stream-dividers.ts`](../../../packages/nb-agent-ui/src/stream-dividers.ts)、[`AgentStreamDivider.vue`](../../../packages/nb-agent-ui/src/vue/stream/AgentStreamDivider.vue)；重取与清空的线与命令说明：`kernel-transcript.ts`、[`conversation-turns.ts`](../../../packages/nb-agent-ui/src/conversation-turns.ts)、[`vue/builtin-composer.ts`](../../../packages/nb-agent-ui/src/vue/builtin-composer.ts)；放行来源与审批的第一行：`kernel-transcript.ts`（`approvalTextOf`）、[`vue/tools/AgentToolDetail.vue`](../../../packages/nb-agent-ui/src/vue/tools/AgentToolDetail.vue)、[`vue/wizard/AgentWizard.vue`](../../../packages/nb-agent-ui/src/vue/wizard/AgentWizard.vue)、[`wizard.ts`](../../../packages/nb-agent-ui/src/wizard.ts)；插件的命令 `slashCommands`：[`AgentConversationComposer.vue`](../../../packages/nb-agent-ui/src/vue/composer/AgentConversationComposer.vue)；出错后继续与重发行（w00043 t35）：[`kernel-transcript.ts`](../../../packages/nb-agent-ui/src/kernel-transcript.ts)、[`conversation-turns.ts`](../../../packages/nb-agent-ui/src/conversation-turns.ts)、[`vue/composer/AgentConversationComposer.vue`](../../../packages/nb-agent-ui/src/vue/composer/AgentConversationComposer.vue)；w00043 t35：不继续码表 [`continue-codes.ts`](../../../packages/nb-agent-ui/src/continue-codes.ts)、重发行 [`AgentRetryNotice.vue`](../../../packages/nb-agent-ui/src/vue/stream/AgentRetryNotice.vue)（契约 [`AgentRetryNotice.md`](../../../packages/nb-agent-ui/src/vue/stream/AgentRetryNotice.md)）
- 合同测试：[`packages/nb-agent-ui`](../../../packages/nb-agent-ui/src) 的单元与挂载测试（`bun run test`）、[`session-host.test.ts`](../../../packages/neuro-book/src/plugins/agent/session-host.test.ts)；e2e：[`lab-agent-ui.e2e.ts`](../../../packages/neuro-book/e2e/lab-agent-ui.e2e.ts)、[`agent-conversation.e2e.ts`](../../../packages/neuro-book/e2e/agent-conversation.e2e.ts)、[`lab-scenes.e2e.ts`](../../../packages/neuro-book/e2e/lab-scenes.e2e.ts)；顶栏、第一屏、占位与状态栏（没选会话）：[`AgentConversationView.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/AgentConversationView.dom.test.ts)、[`AgentConversationComposer.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/composer/AgentConversationComposer.dom.test.ts)、[`AgentStatusBar.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/composer/AgentStatusBar.dom.test.ts)、[`status-line.test.ts`](../../../packages/nb-agent-ui/src/status-line.test.ts)、[`composer-actions.test.ts`](../../../packages/nb-agent-ui/src/composer-actions.test.ts)；Lab 场景：顶栏、第一屏、提示卡各自单独摆，视图里的 `no-session`、`welcome-*`、`child-session`、`model-notice-*`；状态栏的分边与窄时：[`status-line.test.ts`](../../../packages/nb-agent-ui/src/status-line.test.ts)（`collapsedItems`、`side`）、`AgentStatusBar.dom.test.ts`（挂着时换边、先右后左、提醒不收）、`lab-agent-ui.e2e.ts`“状态栏的可选项”；排队区、继续与停止的第二个选项：[`kernel-transcript.test.ts`](../../../packages/nb-agent-ui/src/kernel-transcript.test.ts)、[`AgentQueuedMessages.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/composer/AgentQueuedMessages.dom.test.ts)、[`AgentConversationComposer.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/composer/AgentConversationComposer.dom.test.ts)，`lab-agent-ui.e2e.ts`（验收 38、39）；重取与清空的线（验收 48）：`kernel-transcript.test.ts`（真实内核的 `reload`、`clear`）、[`conversation-turns.test.ts`](../../../packages/nb-agent-ui/src/conversation-turns.test.ts)、`AgentConversationView.dom.test.ts`、`lab-agent-ui.e2e.ts`，bot 档的命令表在 `session-host.test.ts`；审批的第一行与放行来源（验收 45、46）：[`AgentWizard.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/wizard/AgentWizard.dom.test.ts)、[`AgentDock.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/wizard/AgentDock.dom.test.ts)、[`wizard.test.ts`](../../../packages/nb-agent-ui/src/wizard.test.ts)、[`AgentToolDetail.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/tools/AgentToolDetail.dom.test.ts)、`kernel-transcript.test.ts`、`AgentConversationView.dom.test.ts`（eval 卡片里父子调用各画各的）、`lab-agent-ui.e2e.ts`（长句换行、不横向溢出）；插件的命令：`AgentConversationView.dom.test.ts`、`lab-agent-ui.e2e.ts` 的 `plugin-commands` 场景；出错后继续与重发行（w00043 t35）：[`kernel-transcript.test.ts`](../../../packages/nb-agent-ui/src/kernel-transcript.test.ts)、[`conversation-turns.test.ts`](../../../packages/nb-agent-ui/src/conversation-turns.test.ts)、[`vue/composer/AgentConversationComposer.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/composer/AgentConversationComposer.dom.test.ts)；w00043 t35：[`AgentRetryNotice.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/stream/AgentRetryNotice.dom.test.ts)、[`kernel-transcript.test.ts`](../../../packages/nb-agent-ui/src/kernel-transcript.test.ts)（与内核的对照，快照与增量两路；不继续码表与内核 `noContinueCodes` 相等）
- Smoke：[`conversation.llm.test.ts`](../../../packages/neuro-book/src/plugins/agent/conversation.llm.test.ts)（`test:llm`，真实模型）
