# w00043 t38 实施计划：新用户上手

状态：草稿 3，待开发者确认；按设计审查的处理（[evidences/design-review-disposition.txt](evidences/design-review-disposition.txt)）由草稿 2 修改。细节在 [plan/design.md](plan/design.md)（每片的文件、签名、行号）、[plan/spec-draft.md](plan/spec-draft.md)（Spec 改动草稿）、[plan/tests.md](plan/tests.md)（验收映射、变异检查、e2e 清单）。需求来源：`research/2026-12-12-bot-experience/{user,daily,author}.txt`。

术语：**预设**指新建 bot 时可选的一张卡（名字、头像、岗位、人设的组合）；**岗位**指 bot 背后的 Profile（决定提示词与工具）；**bot 档**指右栏、浮窗、书房里直接聊某个 bot 的界面（`ctx.interaction.placement === "dock"`，`canCreate: false`，`session-host.ts:2565`）；**会话档**指普通的 Agent 会话界面；**第一屏**指一个会话还没有任何消息时画的欢迎视图；**封面**指消息宿主里盖在对话上的 `ContactCover`。

## Context

第一次打开 NeuroBook 的用户会遇到几类障碍。编号沿用草稿 1：P1（桌面猫入口）已移出本 Task，从 P2 起。草稿 2 对 P2、P3 的判断被审查推翻，这里按代码重新核实后的缺口重写。

| 编号 | 问题 | 核实后的缺口（文件:行） | 本 Task 处理 |
|---|---|---|---|
| P2 | 右栏里的星璃看着和普通会话一样 | 会话打开后头部已经显示名字与头像：`SessionView.title` 与 `avatar` 对 owned 会话已由 identity 填好（`session-host.ts:2553-2554`，`types.ts:214`）。真缺口三处：封面期间头部是前一个会话或“新对话”（`ContactCover` 与 `ConversationHost` 是兄弟，`MessagesHost.vue:231-236`）；气泡角色行写 “Assistant”、星标图标、模型标签；bot 的空会话只有“还没有消息” | 不加 `ctx.partner`；头部替身、角色行、第一屏各补各的（S3、S4） |
| P3 | 右栏首屏空白，不知道说什么 | `showWelcome` 要求 `canCreate`（`AgentConversationView.vue:277`），bot 档永远不画第一屏；`welcomeOf`（`agent/web/plugin.ts:676-681`）取最近 3 个会话加 `profileKey()` 的起手式，Profile 元数据未到时退回写作助手（`session-host.ts:2189`） | bot 档第一屏只画身份与起手式，不画最近对话（S3） |
| P4 | 自定义模型接不通 | 本地服务没有模板（`BLANK_TEMPLATES` 的三个空白模板都带密钥，`templates.ts:49-69`）；搜索只匹配名字、id、地区（`AddProviderDialog.vue:71`）；vLLM 的窗口字段没读（`listing.ts:258-270`）；缺窗口的模型开关灰着、没有就地入口（`ModelRow.vue:75-91`） | S5、S6 |
| P5 | 气泡里是技术词 | 角色行 “You/Assistant”，摘要 “N 次请求”“调用了 N 次工具”（`nb-agent-ui/src/locales/zh-CN.ts`） | 换措辞（S1），bot 档隐藏模型标签与用量行（S4，待确认 Q1） |
| P6 | 新建 bot 只有一个岗位 | 预设只有星璃，岗位只有伴侣 `nbook.bots.companion`（`profile.ts`，VERSION "4"）；写作助手提示词无条件写“你是写作助手” | 通用预设“助手”与岗位 `nbook.bots.general`，不设 hidden（S7） |

范围归属（对研究条目）：条目 1、2（新用户找不到星璃、桌面猫）移出，并入将来的新手用户引导 Task；3 在 S4（没有模型的文案与头部）；4a 在 S5，4b 在 S5，4c 在 S6，4d 是决定 1（不绑角色）；5 在 S3；6 在 S1 与 S4；7 的“N 次请求”在 S1，其余记后续；11、14 归 t39；12、19 至 21 t36 已做，22 有意不做；8、9、10、13、16a、16d、17、18 不在本 Task。

## 技术选型

无新库。第一屏复用 `AgentWelcome`；头部替身用 `nb-agent-ui` 的一个通用 `headAs` 属性，数据由 agent 插件的消息宿主持有；通用岗位沿用 `agentProfile` 声明与 `bots.presets` 贡献点；本地服务做成第四个空白模板，复用 `addProvider` 现有的 `auth` 推导。否决：`ctx.partner`（头部已有数据，且封面期间 ctx 不属于 bot）；给 `addProvider` 加 `auth` 入参加伪行（多一个入口，不如让模板决定）；本地服务做成非空白模板（要改 `sourcesFor` 与模板路由）。

## 关键设计

逐项文件与签名见 design.md，这里只列决定：

1. **bot 档第一屏**：`AgentWelcomeView` 加可选 `identity {name, avatar?}`；`showWelcome` 改为“无消息、不在 loading、有欢迎视图，且（`canCreate` 或带 identity）”；bot 档不画“最近对话”与“查看全部”，只有头像、名字、起手式。`welcomeOf` 抽成纯函数，owned 会话的起手式只取它自己岗位的，元数据未到时给空数组，不退回写作助手。
2. **头部替身**：`AgentConversationView` 加通用 `headAs?: {title, avatar?, icon?} | null`，有值时替换标题与头像并隐藏返回与新建按钮。数据由 `MessagesHost` 经 `messages-model.ts` 算出：正在打开取联系人的名字与头像（`PendingContact` 补 `avatar`），选联系人页写“全部 bot”加机器人图标。浮窗与书房伴侣里封面盖住头部，不用处理。
3. **bot 档气泡角色行**：助手侧写 bot 的名字加头像，用户侧写“我”；模型标签与每轮用量行在 bot 档不画（待确认 Q1、Q2）。
4. **没有模型的文案**：`conversation.messages.noModel.body` 改成带 `{{name}}` 的句子，说明是谁要用模型才能回话。
5. **S1 措辞**（只换词，键名不变）：见 design.md 的词表。
6. **本地服务**：第四个空白模板 `blank-local`，地址预填 `http://localhost:11434/v1`（Ollama 端口，对话框内常量），`auth` 经现有 `template.access === "keyless"` 推导为 none，模型类型不明时由空白模板规则自动加入。
7. **窗口**：vLLM 读 `/v1/models` 行里的 `max_model_len`；LM Studio 与 Ollama 的 `/v1/models` 没有窗口，不另发请求，记已知限制。缺窗口的行里“缺上下文窗口”做成按钮，打开编辑对话框并聚焦窗口字段。不做“添加后默认启用”：来源模型本来就按来源值启用（`members.ts:94`），只有缺窗口的不启用。
8. **助手预设与岗位**：`GENERAL_PROFILE = "nbook.bots.general"`，不设 hidden（有审批行与 Skill 一节，与星璃一致）；工具与扩展同伴侣；提示词不含“写作助手”；不做名字占位。新建对话框缺省选星璃，列表里星璃在前；两个预设时单选组首次出现，是本意。
9. **起手式**：两个岗位都带 starters，仅中文（Spec 规定岗位文字不翻译），原文见 design.md 的“起手式与人设空模板”；星璃改的是声明，不影响提示词，VERSION 仍 "4"。

## Spec 与文档改动

见 [plan/spec-draft.md](plan/spec-draft.md)。涉及 `docs/specs/ui/agent-conversation-view.md`（用法档表 372 行、310-311 行）、`docs/specs/agent/conversation.md`（输出 41、51、52）、`docs/specs/bots/bots.md`（输出 2、3、20，新建对话框 182 行）、`docs/specs/models/service.md`（输出 19、25、26）、`docs/specs/models/settings-pages.md`（输出 3 及窗口入口）。`bots/view.md` 草稿 2 里的联系人卡条目已撤。CHANGELOG 的 `[Unreleased]` 与 `nb-agent-ui/CHANGELOG.md:30` 各补一条。`AgentWelcome.md`、`AgentConversationView.md`、`AgentConversationTurn.md` 随组件改。

## 切片

每片独立可合，顺序见下；S2 的稿定了才做 S3、S4、S7 的界面部分。

| 切片 | 内容 | 界面稿 |
|---|---|---|
| S1 | 措辞与角色标签：locales 与既有用例，不动数据 | 不需要，纯文案 |
| S2 | 评审板与“助手”头像候选，只出稿不写产品代码；开发者定 Q1、Q2 与头像 | 本片就是稿 |
| S3 | bot 档第一屏：`identity`、`show-recent`、`welcomeOf` 抽出、星璃起手式 | 见 S2 |
| S4 | 头部替身、bot 档角色行与隐藏、没有模型文案 | 见 S2 |
| S5 | 本地服务模板与搜索提示语、分组名 | 不需要，沿用对话框 |
| S6 | vLLM 窗口与行内“补窗口”按钮 | 不需要，沿用行 |
| S7 | 助手预设与岗位、起手式、新建对话框缺省与排序 | 头像见 S2 |
| S8 | 收口：Spec 晋升核对、CHANGELOG、e2e、governance:check | 无 |

界面改动遵守：界面不写解释内部处理的话；状态变化用现有切换过渡，首次挂载不播入场（design-language 规则 4），减弱动效回退；每片做完在开发服务上点一遍真实页面，截图用亮色。

## 评审板（S2）

一张板，覆盖：右栏约 360 宽、浮窗 460x340、书房面板、英文 390 宽四种尺寸；加载中；没有模型（岗位不可用提示加第一屏，及带名字的封面）；bot 第一屏带起手式；头部替身的正在打开与选联系人两种；角色行的名字加头像、模型标签与用量行显与隐的对照；“助手”头像三个候选（256x256，缩到 20 至 30 像素的圆里仍可辨）；有两个预设的新建对话框（中英文）。从现有组件截图起步，不另起样式；设计顾问用 Opus 子代理（Gemini 无额度）；一份给设计顾问的图不超过 4 张。

## 验收映射

见 [plan/tests.md](plan/tests.md)。

## 验证

- 先在 master 对要跑的 e2e 文件跑基线，再改；已知原有失败按 e2e 已知清单核对行号。
- 日常 `bun run test:affected`；typecheck 三段分跑，vue-tsc 加内存上限。
- 收口 e2e 不超过 8 个文件：`bots-chat`、`models`、`agent-conversation`、一个工作台冷启动，另视改动面加；超过要写 `NB_E2E_WIDE`。
- 新内置岗位与预设：跑 bots 插件测试；不新增插件，`server.test.ts` 不改；核对安装布局里 `locateBuiltinBots` 能找到 `general`。
- 合入前 `governance:check`；重验证前看负载。

## 不做与风险

不做：桌面猫入口与新用户找星璃（并入新手用户引导）；添加后绑角色；添加后默认启用；检测本机服务的网络探测；LM Studio 原生接口读窗口（记后续）；名字占位与改名后模型不知道新名字（与星璃一样是已知限制，记后续）；岗位文字英文版；通用 bot 自定义头像；条目 10（选择器里叫星璃的岗位）、改动文件标签的“+3”、bot 记忆变更的弱提示（记后续）。

风险：1. 第一屏条件放宽，会话档空态用例先跑基线；2. 新岗位漏进打包，安装版没有助手预设，核对安装布局；3. 起手式只有中文，英文界面里是中文句子，与写作助手一致；4. 两个预设让新建对话框的单选组对所有人出现，已知并写进 Spec。

## 待确认

两项要开发者定（定义、候选、理由见 design.md 末节；板上会给对照）：

- Q1 显隐：bot 档里每轮用量行（用时、tokens、上下行、缓存、费用）与角色行的模型标签是否隐藏。推荐只在 bot 档隐藏，会话档不变，用量仍可从状态栏的用量项查看。候选：全局隐藏；不改。
- Q2 角色行：bot 档助手侧写 bot 的名字加头像、用户侧写“我”。推荐照此做。候选：只换文字不画头像；不改。

## 草稿 3 相对草稿 2 的改动

- 撤 `ctx.partner`，改为现有数据加两处最小补充（`identity` 与 `headAs`），P2 缺口按核实结果重写。
- bot 档第一屏不画最近对话；草稿 2 的“星璃联系人卡”整个撤掉（依赖倒挂，默认 bot 被删或有多个时没定义）。
- 头部替身的数据归消息宿主，用例改到 agent 插件。
- 两个岗位补起手式，`welcomeOf` 不再在元数据未到时退回写作助手。
- S1 按真实词表重写；显隐改动列为待确认。
- 本地服务由“名字模板”改为第四个空白模板，预填 Ollama 端口；去掉“添加后默认启用”，改为 vLLM 读窗口与行内补窗口。
- “助手”岗位不设 hidden（决定 4 里“隐藏”作废），不做名字占位，写出人设空模板；新建对话框缺省星璃。
- 资源目录改为 `bots/builtin/`；S4 清单补三处登记、槽摆放与 Spec 输出编号。
- 切片从 5 片改为 8 片，评审板范围按前端 8 扩大。
