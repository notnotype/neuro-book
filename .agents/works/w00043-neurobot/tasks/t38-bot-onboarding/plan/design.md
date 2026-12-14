# t38 设计细节

回到 [plan.md](../plan.md)。路径均在 `packages/` 下，`neuro-book/src/plugins` 简写为 `plugins/`；行号都是 2026-12-14 在 master 上读代码核实的。草稿 2 里“待实现时核对”的项已全部在这里定下。

## S1 措辞与角色标签

键名不变，只换显示的词。词表按代码里真实显示的词重写（`nb-agent-ui/src/locales/zh-CN.ts`、`en-US.ts`）：

| 键 | 中文现在 | 中文改为 | 英文现在 | 英文改为 |
|---|---|---|---|---|
| `role.user` | You | 我 | You | 不变 |
| `role.assistant` | Assistant | 助手 | Assistant | 不变 |
| `process.requests` | N 次请求 | 想了 N 轮 | N request(s) | N round(s) of thinking |
| `process.children.called` | 调用了 N 次工具 | 做了 N 步 | 对应英文 | N step(s) |
| `process.children.calling` | 已调用 N 次 | 已做 N 步 | 对应英文 | N step(s) so far |
| `process.actions`（N 次操作）、`process.others` | | 不变 | | 不变 |

状态栏、上下文面板、请求查看器里的 tokens（`zh-CN.ts:468、539、593、740` 等）是开发者向的，不改。同步改：`nb-agent-ui/src/locales.test.ts:43-54`、`AgentConversationView.dom.test.ts:602、616`（断言“调用了 3 次工具”）、`AgentConversationTurn.md` 与 Spec 里引用旧词的示例。验收断言真实渲染出的 DOM 文字，不断言摘要函数的输出。

## S3 bot 档第一屏

现状：`AgentConversationView.vue:277` 的 `showWelcome = canCreate && messages.length === 0 && availability !== "loading" && welcome !== null`。bot 档 `canCreate: false`（`session-host.ts:2565`），永不画 `AgentWelcome`（在 `nb-agent-ui/src/vue/stream/`）。Spec `ui/agent-conversation-view.md:372` 与 `agent/conversation.md` 输出 52 写“bot 档没有新建与第一屏”，这一句要改。

改动：

1. `nb-agent-ui` 的 `AgentWelcomeView` 加可选 `identity?: {name: string; avatar?: string}`。
2. `showWelcome` 改为 `messages.length === 0 && availability !== "loading" && welcome !== null && (canCreate || welcome.identity !== undefined)`。会话档不受影响（它本来 `canCreate` 为真）。
3. `AgentConversationView` 给 `AgentWelcome` 传 `:show-recent="canCreate"`；`false` 时不画“最近对话”与“查看全部”，理由沿用 Spec 原句：点一张最近会话会把这条 bot 的聊天换走。
4. `AgentWelcome.vue`：标题为 `identity?.name ?? welcome.title ?? t("welcome.title")`；有 identity 时英雄区画头像 `<img>`（加载失败退回现有的星标徽章）；副标题沿用有无起手式的两句。
5. 动效：加载到第一屏的切换套 `Transition name="nb-ui-switch" mode="out-in"`；首次挂载不播入场（design-language 规则 4：第一屏现在也只有悬停过渡，不新增入场）。
6. `plugins/agent/web/plugin.ts:676-681` 的 `welcomeOf` 抽到新文件 `plugins/agent/web/welcome-of.ts` 成纯函数，便于单测。owned 会话：identity 取 `sessionOwners.identity(owner)`（`plugin.ts:496`）；起手式取 `host.sessionProfile()`（`session-host.ts:380`）对应岗位的 starters，元数据未到（返回 null）时给 `[]`，不走 `profileKey()` 的写作助手退回（`session-host.ts:2189`）；`recent` 为 `[]`，`total` 为 0。会话档逻辑不变。

不加 `ctx.partner`：会话头部已经由 `SessionView.title`、`avatar` 驱动。没有数据来源的简介（blurb）不做。

## S4 头部替身、角色行、没有模型的文案

### 头部替身

现状：`ContactCover` 是 `ConversationHost` 的兄弟（`MessagesHost.vue:231-236`）。盖着时，下面的会话是前一个会话（正在打开）或空（选联系人页，头部显示“新对话”）。靠右栏停靠时头部被传送进面板头，不被封面盖；浮窗与书房伴侣里头部被盖住，替身看不见，不处理。

1. `nb-agent-ui`：`AgentConversationView` 加 `headAs?: {title: string; avatar?: string; icon?: string} | null`，转给 `AgentConversationHead`。有值时替换标题与头像（`icon` 在没有头像时代替），并隐藏返回与新建按钮。这是通用能力，不含 bot 语义。
2. `plugins/agent/web/components/ConversationHost.vue` 加 `headAs` 属性并下传。
3. `plugins/agent/web/messages-model.ts` 加 `headAs: ComputedRef`：`pending` 非空时 `{title: pending.name, avatar: pending.avatar}`；选联系人页 `{title: t("conversation.messages.allBots"), icon: "i-lucide-bot"}`；其余 null。`MessagesHost` 把它传给 `ConversationHost`。
4. `contact-opener.ts`：`PendingContact`（`:59`）与 `FoundContact`（`:47`、`:110`）补 `avatar?`，取自 `OwnerContact.avatar`（`shared/contracts.ts:238`）；构造点 `:166、:196、:199、:210` 带上，`:313` 的 missing 分支只有 `name: owner.id`，不带。

### 没有模型的文案

`plugins/agent/locales/zh-CN.json:501` 的 `conversation.messages.noModel.body` 改为“{{name}} 要用模型才能回话。添加服务商之后回到这里就能聊。”，`en-US.json:501` 对应改为带 `{{name}}` 的英文（“{{name}} needs a model to reply. Add a provider, then come back here.”）。`ContactCover` 传 `pending.name`。没有测试或 Spec 引用旧句。

### bot 档角色行

`AgentConversationTurn.vue`：助手图标在 `:136-137`，头部标记在 `:277-279`，模型标签与用量行在 `:351-362`。当 `ctx.interaction.placement === "dock"`：

- 助手侧写 `session.title` 加 `session.avatar` 的 `<img>`；头像加载失败退回图标，与 Head 共用 `useBrokenAvatar`。
- 用户侧写“我”。
- 模型标签与每轮用量行不画（待确认 Q1、Q2）。
- 会话档除 S1 的措辞外不变。

## S5 本地服务模板

1. `nb-models/src/config/shapes.ts:19-23` 的 `BLANK_TEMPLATES`、`BLANK_API` 加第四项 `blank-local`；`templates.ts:49-69` 的空白模板此前一律 `access: "key"`，改为按 id 区分，`blank-local` 为 `keyless`。
2. 本地服务这条路径不新增 `auth` 入参：`addProvider`（`core.ts:863-886`）在 `:877` 已有 `auth: template.access === "keyless" ? "none" : "default"`，所以本模板添加出来就是 none；`sources.refresh` 在 `:884` 异步跑。`sourcesFor`（`core.ts:361-375`）的 `auto = kind === "chat" || (blank && !NON_CHAT_ID)` 对空白模板成立，所以模型类型不明（本地服务的 `/v1/models` 通常不带类型）时仍会自动加入。`effectiveBaseUrl` 对空白模板返回 null（`core.ts:226`，`:535` 同样受 `isBlankTemplate` 守卫），所以地址必须由用户或对话框预填提供。
3. `AddProviderDialog.vue`：`BLANK_KEY`（`:61`）扩成按模板；`choose()`（`:122`）清表单后，`blank-local` 预填 `http://localhost:11434/v1`（Ollama 的端口，写成对话框内常量，不是模板字段）；仍是第二步表单；密钥行因 `keyless` 显示现有的“不要密钥”徽章。
4. 名字“本机服务”/“Local server”，分组沿用“自定义”；提示语“Ollama、LM Studio、vLLM 等本机服务”；locale 键 `add.blank.local.{name,hint}`。
5. 搜索：`matches()`（`:71`）只搜名字、id、地区；加提示语与分组名，用现有字段。Spec settings-pages 输出 3 随改。
6. 要改的既有物：`lab/sample.ts:108`、`lab/fixtures.ts:105`、`providers.test.ts:98`（三个空白模板）、`AddProviderDialog.dom.test.ts:45`。
7. 否决：给 `addProvider` 加 `auth` 入参（要加伪行与对话框分支）；做成非空白模板（要改 `sourcesFor` 与模板路由）。

## S6 窗口

1. `nb-harness/src/models/listing.ts:258-270` 的 `openAiRow` 现读 `context_length ?? context_window`（`positive` 助手在 `:201`）；加 `positive(item.max_model_len)`。读不到仍留空，不猜（生产栈路由会省掉这个字段）。LM Studio 与 Ollama 的 `/v1/models` 没有窗口，不另发请求，记已知限制，后续可看 LM Studio 的原生 `/api/v0/models`。
2. 缺窗口的模型不启用：`enabledOf = entry?.enabled ?? windowOf(row) !== null`（`members.ts:94`）；`incomplete()` 在 `core.ts:678-683`。草稿 2 的“添加后默认启用”前提不成立，删掉。
3. 行内入口：`ModelRow.vue:75-91` 现为禁用的开关、Tooltip `models.incompleteTip`、橙色文字 `models.incomplete`（“缺上下文窗口”）和一个发出 `edit` 的齿轮。把橙色文字改成按钮，点了发出 `edit`，编辑对话框以 `[data-field="contextWindow"]`（`ModelEditDialog.vue:207-208` 的 `NumberInput`）为初始焦点（FloatingWindow 的 `initial-focus`）。提示文字沿用 `models.incompleteTip`。
4. 回归断言（带变异）：添加供应商不改任何角色绑定，全空仍全空（决定 1）。

## S7 助手预设与岗位

1. `plugins/bots/shared/contracts.ts:16` 旁加 `GENERAL_PROFILE = "nbook.bots.general"`。
2. 新文件 `plugins/bots/backend/general-profile.ts`：`GENERAL`（`agentProfile` 声明，名“助手”，不设 hidden，工具与引用扩展同伴侣：`MAIN_PROFILE_TOOLS`、`AGENT_MODES_EXTENSION`、`RULES_EXTENSION`，带 starters）与 `generalProfile()`。布局照伴侣 `profile.ts:148-155`：System（System 空槽、persona 槽、`*` 稳定槽）、User（memory 槽、opening 槽）、History、Turn，这样没有 `slot-unplaced`。记忆引导块是 `memory` 槽内容的一部分（`bots/backend/memory.ts:429-445`），摆了槽就自带，不另加一节。
3. 提示词系统文字：ROLE、WORK、ADDRESSES 与 shell、eval、ask、delegate 各段。需要共用的常量（`ADDRESSES`、`SHELL_NOTE`、`EVAL_NOTE`、`ASK_NOTE`、`DELEGATE_NOTE`、`WORK`）从 `profile.ts` 导出，文字一字不改（伴侣 VERSION 不受影响）。ROLE 草案：“你是用户的通用助手，常驻在一条长期的对话里，帮用户整理想法、查资料、起草文字、做事。你的名字与说话方式以人设为准，人设里没写时按对话里用户怎么称呼你。”不含“写作助手”，不含写作段。VERSION 起 "1"。
4. 登记三处（`plugins/bots/backend/plugin.ts`）：`activationEvents`（约 `:79`）、`contributions`（约 `:83`）、返回值里的 `[PROFILES_POINT]`（约 `:162`）。伴侣已登记的三处同样写法。
5. 预设：`plugins/bots/plugin.ts:27` 现有一项（`{capability: presetsPoint.id, id: DEFAULT_PRESET, declaration: {name: "星璃", avatar: "lyra/avatar.webp", profile: "nbook.bots.companion", persona: "lyra/persona.md"}}`），在它后面加一项 `{capability: presetsPoint.id, id: "nbook.bots.general", declaration: {name: "助手", avatar: "general/avatar.webp", profile: "nbook.bots.general", persona: "general/persona.md"}}`。预设 id 与星璃的 `DEFAULT_PRESET = "nbook.bots.lyra"`（`shared/contracts.ts:18`）同风格，取 `nbook.bots.general`，与岗位 id 同串但属于不同命名空间；`shared/contracts.ts` 旁加 `GENERAL_PRESET` 常量供对话框与测试引用。
6. 内置资源：`plugins/bots/builtin/general/{avatar.webp,persona.md}`（是 `bots/builtin/`，不是 `bots/backend/builtin/`）。`scripts/pack-app.ts:280-281` 复制整个目录，不改脚本；安装布局里用 `locateBuiltinBots` 核对找得到。头像 256x256 webp，缩到 20 至 30 像素的圆里仍可辨，取评审板上开发者定的那张。persona 原样复制，不做占位替换（`create.ts:66`）；`emptyBody`（`memory.ts:158-161`）会跳过空白文件，有标题的模板算有内容。
7. 新建对话框（`bots/web/components/NewBotDialog.vue`）现在取 `list[0]` 为缺省（`:84-90`），用 `options.length > 1` 决定画单选组，`dirty` 也基于 `options[0]`。改为把 `DEFAULT_PRESET`（星璃）排第一并缺省选中；`list()` 的顺序（按“插件 id、预设 id”排，`bots.md` 输出 20）不变，只在对话框里重排。两个预设时单选组对所有人出现，是本意，写进 Spec（`bots.md:182`）与评审板。
8. 星璃岗位补 starters：`profile.ts` 的 `COMPANION` 声明加 starters；它不影响提示词，所以 VERSION 保持 "4"（`profile.ts` 注释写明只有影响提示词的改动才升版本）。
9. 既有物要改：`bots.test.ts:853`（预设 toEqual 一项）、`bot-settings-page.dom.test.ts`（约 `:1083`）、`bots/web/lab/fixtures.ts`（已有 multiple 场景在 `:64`，再加“内置两个预设”场景，带真实头像）。`server.test.ts` 不改（没有新插件）。

### 起手式与人设空模板

起手式是用户点了就填进输入框、发给 bot 的话。按 Spec（`contributions.md` 输出 21）岗位文字与名字一样不翻译，产品里只出中文；英文版只放在这里，供评审板的英文态与以后用。

星璃（图标 `i-lucide-message-circle`、`i-lucide-book-open`、`i-lucide-bookmark`）：

- 中文：“今天过得怎么样？随便聊聊吧。”“我在写一本新书，先听我讲讲它是什么样的，再问我几个问题。”“以后聊天时请记住：我写东西更喜欢克制、不啰嗦的文风。”
- English: "How was your day? Let's just chat." "I'm working on a new book. Let me tell you about it, then ask me a few questions." "Remember this about me: I prefer a restrained, no-fluff writing style."

助手（图标 `i-lucide-list-checks`、`i-lucide-compass`、`i-lucide-mail`）：

- 中文：“帮我把脑子里零散的想法理成条理清楚的几点。”“我想了解一个我不熟悉的领域，先帮我列一份入门路线。”“帮我起草一封语气得体的邮件，我告诉你要说什么。”
- English: "Help me turn my scattered thoughts into a few clear points." "I want to learn an unfamiliar field. Start with a beginner's roadmap." "Help me draft a courteous email; I'll tell you what to say."

助手的人设空模板（`general/persona.md`，中文随产品，英文只作记录）：

```
# 相处方式

- 语气：平实、直接，先给结论再讲理由。
- 做事：先弄清我要什么再动手；不确定就说不确定，不编。
- 称呼：没有特别要求时，称呼我“你”，不加客套。

<!-- 改这里就能改变助手的相处方式，保存后下一次压缩、/reload 或 /clear 起生效 -->
```

```
# How we work together

- Tone: plain and direct; conclusion first, reasons after.
- Working style: understand what I want before acting; say when unsure, never make things up.
- Address: no special form of address unless I ask; no pleasantries.

<!-- Edit this to change how the assistant works with you; takes effect after the next compaction, /reload or /clear. -->
```

不含名字：用户改名后模型不知道新名字，与星璃相同，是已知限制，记后续。

## 评审板

见 plan.md“评审板”。板内状态逐项：加载中；没有模型（岗位不可用提示加第一屏、带名字的封面）；bot 第一屏带起手式；头部替身（正在打开、选联系人）；角色行名字加头像，及模型标签与用量行显隐对照；助手头像三候选；两预设的新建对话框，中英文。尺寸四种：右栏约 360 宽、浮窗 460x340、书房面板、英文 390 宽。动效沿用既有切换，不新增入场。静态稿从现有组件截图起步。

## 待确认项的定义

- 模型标签：角色行里写助手所用模型名的小徽标。每轮用量行：每轮回复末尾显示用时、tokens、上下行、缓存、费用的那一行（`AgentConversationTurn.vue:351-362`）。
- bot 档：`ctx.interaction.placement === "dock"` 的界面（右栏、浮窗、书房里的 bot）。会话档（普通 Agent 会话）不受 Q1、Q2 影响。
- Q1 推荐“只在 bot 档隐藏”：bot 的用户在聊天，不在调模型；细节仍在状态栏的用量项里。全局隐藏会让写作助手的用户失去逐轮用量。不改则 research 条目 6 的“技术词”问题只解一半。
- Q2 推荐名字加头像：与头部、第一屏的身份一致，成本只是 `AgentConversationTurn.vue` 里的一个条件分支。只换文字则头像在头部与第一屏之外不出现。
