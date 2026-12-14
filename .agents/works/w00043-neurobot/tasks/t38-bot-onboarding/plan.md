# w00043 t38 实施计划：新用户上手

状态：草稿 4，待开发者确认；按第二轮设计审查的处理（[evidences/design-review-r2-disposition.txt](evidences/design-review-r2-disposition.txt)）由草稿 3 修改，第一轮的处理（[design-review-disposition.txt](evidences/design-review-disposition.txt)）仍有效。草稿 4 不再交第三轮设计审查，直接出评审板，实现审查时核对。细节在 [plan/design.md](plan/design.md)（每片的文件、签名、行号、助手提示词与声明、起手式）、[plan/spec-draft.md](plan/spec-draft.md)（Spec 改动草稿）、[plan/tests.md](plan/tests.md)（验收映射、变异检查、e2e 清单）。需求来源：`research/2026-12-12-bot-experience/{user,daily,author}.txt`。

术语：**预设**指新建 bot 时可选的一张卡（名字、头像、岗位、人设的组合）；**岗位**指 bot 背后的 Profile（决定提示词与工具）；**bot 档**指右栏、浮窗、书房里直接聊某个 bot 的界面（`ctx.interaction.placement === "dock"`，`canCreate: false`，`session-host.ts:2565`）；**会话档**指普通的 Agent 会话界面；**第一屏**指一个会话还没有任何消息时画的欢迎视图；**封面**指消息宿主里盖在对话上的 `ContactCover`；**角色行**指每条消息上面写谁说的那一行（头像、名字、时间、状态标记，`AgentConversationTurn.vue:273-290`）；**身份**指 bot 的名字与头像（`SessionView.identity`，S3 新增）。

## Context

第一次打开 NeuroBook 的用户会遇到几类障碍。编号沿用草稿 1：P1（桌面猫入口）已移出本 Task，从 P2 起。

| 编号 | 问题 | 核实后的缺口（文件:行） | 本 Task 处理 |
|---|---|---|---|
| P2 | 右栏里的星璃看着和普通会话一样 | 会话打开后头部已经显示名字与头像（`session-host.ts:2553-2554`）。真缺口：角色行写 “Assistant”、星标图标、模型标签；bot 的空会话只有“还没有消息”。封面期间头部是前一个会话或“新对话”（`MessagesHost.vue:231-236`），这一项不做，见“不做与风险” | 角色行、第一屏（S4、S5） |
| P3 | 右栏首屏空白，不知道说什么 | `showWelcome` 要求 `canCreate`（`AgentConversationView.vue:277`），bot 档永远不画第一屏；`welcomeOf`（`agent/web/plugin.ts:676-681`）在 Profile 元数据未到时退回写作助手的起手式（`session-host.ts:2189`） | bot 档第一屏只画身份与起手式，不画最近对话（S4） |
| P4 | 自定义模型接不通 | 本地服务没有模板（`nb-models/src/config/shapes.ts:19` 的三个空白模板都带密钥）；搜索只匹配名字、id、地区（`AddProviderDialog.vue:71`）；vLLM 的窗口字段没读（`nb-harness/src/models/listing.ts:258-270`）；缺窗口的模型开关灰着、没有就地入口（`ModelRow.vue:75-91`） | S6、S7 |
| P5 | 气泡里是技术词 | 角色行 “You/Assistant”，摘要 “N 次请求”“调用了 N 次工具”（`nb-agent-ui/src/locales/zh-CN.ts`） | 换措辞（S1）；bot 档隐藏模型标签与用量行（S5，评审板 Q1、Q2） |
| P6 | 新建 bot 只有一个岗位 | 预设只有星璃，岗位只有伴侣 `nbook.bots.companion`；写作助手提示词无条件写“你是写作助手” | 通用岗位“通用助手”与预设“助手”（S8、S9） |

范围归属（对研究条目）：条目 1、2（新用户找不到星璃、桌面猫）移出，并入将来的新手用户引导 Task；3 在 S5（没有模型的文案）与 S4（岗位不可用时第一屏的起手式）；4a、4b 在 S6，4c 在 S7，4d 是决定 1（不绑角色）；5 在 S4；6 在 S1 与 S5；7 的“N 次请求”在 S1，其余记后续；11、14 归 t39；12、19 至 21 t36 已做，22 有意不做；8、9、10、13、16a、16d、17、18 不在本 Task；16f（删除 bot 后右栏的头仍写旧标题）随头部替身撤掉，并入新手用户引导。

## 技术选型

无新库。第一屏复用 `AgentWelcome`；身份用 `SessionView` 上一个可选字段 `identity`（数据 `session-host` 已有）；头像回退抽成 nb-agent-ui 的一个共用组合函数 `useBrokenAvatar`；通用岗位沿用 `agentProfile` 声明与 `bots.presets` 贡献点；本机服务做成第四个空白模板，复用 `addProvider` 现有的 `auth` 推导。否决：`ctx.partner`（头部已有数据）；头部替身 `headAs`（右栏的头在封面之外，只换标题与头像时菜单、动作仍作用于上一个会话，missing 步骤还会把内部 id 写到头上，两轮审查在这一处连出五条问题，收范围撤掉）；给 `addProvider` 加 `auth` 入参加伪行；本机服务做成非空白模板（要改 `sourcesFor` 与模板路由）；从 `profile.ts` 导出提示词常量给助手共用（星璃的常量带“Master”与写作例子）。

## 关键设计

逐项文件与签名见 design.md，这里只列决定：

1. **共用件（S3）**：`useBrokenAvatar`（换掉 Head 与联系人列表两份内联写法，角色行与第一屏用它）；`SessionView.identity`（bot 名字与头像，角色行与第一屏读它，不读 `title`）。
2. **bot 档第一屏（S4）**：`showWelcome` 放宽为“无消息、不在加载、有欢迎视图，且（`canCreate` 或会话带 identity）”；有 identity 时画头像、名字、起手式，不画最近对话（规则只在 `AgentWelcome` 一处）；副标题用不含“指令”的新句；岗位不可用时起手式不可点，起手式一块的头部换成已有的恢复动作按钮；起手式随目录晚到时头像名字不动（顶对齐）；不新增动效。`welcomeOf` 抽成纯函数，owned 会话的起手式只取它自己岗位的，目录未到给空，不退回写作助手。
3. **角色行（S5）**：助手一侧，bot 档写 bot 名加头像，会话档写会话的 Profile 名（缺才写“助手”）；用户一侧写“我”；bot 档的模型标签与每轮用量行显隐由评审板 Q1、Q2 定。
4. **没有模型的文案**：`conversation.messages.noModel.body` 改成带 `{{name}}` 的句子。
5. **S1 措辞**：计数词重定，每个词只指一样东西：工具调用统一叫“操作”，模型回复次数写“模型回了 N 次”，不用“轮”与“请求”；对照表见 design.md。
6. **本机服务（S6）**：第四个空白模板 `blank-local`，免密钥；第二步名称预填模板名、地址预填 Ollama 的端口，地址下面一行小字列三个服务的缺省端口；固定 `auth: none`，服务端开了密钥要到连接里改（已知限制）。
7. **窗口（S7）**：vLLM 读 `max_model_len`；LM Studio、Ollama 无窗口，记已知限制（Ollama 添加后每个模型都缺窗口，要逐个补）；缺窗口的行里“缺上下文窗口”做成按钮，打开编辑对话框并聚焦窗口字段。不做“添加后默认启用”。
8. **通用助手岗位与预设（S8、S9）**：岗位 `nbook.bots.general`，显示名“通用助手”，预设仍叫“助手”；不设 hidden；声明补 `description`、`icon`、`agents`、`skills`（同星璃），不写 `stickers`；提示词自己写一份，称呼“用户”，不含“Master”与写作例子。新建对话框的缺省排序放在服务端 `presets()`：缺省预设第一，其余内置次之，第三方最后；对话框不改。
9. **起手式**：两个岗位都带 starters，仅中文（Spec 规定岗位文字不翻译），原文见 design.md 末节；星璃改的是声明，不影响提示词，VERSION 仍 "4"。

## Spec 与文档改动

见 [plan/spec-draft.md](plan/spec-draft.md)。涉及 `docs/specs/ui/agent-conversation-view.md`（用法档表 372 行、310-312 行、258、281、536 行的示例词）、`docs/specs/agent/conversation.md`（输出 41、51、52）、`docs/specs/bots/bots.md`（输出 2、3、20，新建对话框 182 行）、`docs/specs/models/service.md`（30、157、236 行与输出 19、25）、`docs/specs/models/settings-pages.md`（38、39、102 行）。`bots/view.md` 的联系人卡条目已撤；草稿 3 的头部替身条目已撤。CHANGELOG 三处（`neuro-book`、`nb-agent-ui`、`nb-harness`）与 `BRAND.md` 见 design.md S9、S7。`AgentWelcome.md`、`AgentConversationView.md`、`AgentConversationTurn.md` 随组件改。

## 切片

每片独立可合；S2 的稿定了才做 S5 的显隐与 S9 的头像。

| 切片 | 内容 | 界面稿 |
|---|---|---|
| S1 | 措辞与角色标签的词：locales、既有用例、文档里的示例，不动数据 | 不需要，纯文案 |
| S2 | 评审板与“助手”头像候选，只出稿不写产品代码；开发者定 Q1 至 Q4 | 本片就是稿 |
| S3 | 共用件：`useBrokenAvatar`（换掉两份内联写法）、`SessionView.identity` 与宿主填充 | 不需要 |
| S4 | bot 档第一屏：放宽条件、身份与起手式、岗位不可用态、`welcomeOf` 抽出、星璃起手式 | 见 S2 |
| S5 | 角色行（bot 名加头像、会话档 Profile 名）、bot 档显隐、没有模型文案 | 见 S2 |
| S6 | 本机服务模板、搜索提示语、分组名、端口小字 | 不需要，沿用对话框 |
| S7 | vLLM 窗口与行内“补窗口”按钮 | 不需要，沿用行 |
| S8 | 通用助手岗位：声明、提示词、布局、三处登记、测试 | 不需要 |
| S9 | 助手预设：声明、内置资源与头像、`presets()` 排序、打包与既有测试、BRAND、CHANGELOG | 头像见 S2 |
| S10 | 收口：Spec 晋升核对、e2e、governance:check、docs:check | 无 |

界面改动遵守：界面不写解释内部处理的话；动效不新增，沿用现有切换，减弱动效回退；每片做完在开发服务上点一遍真实页面，截图用亮色。

## 评审板（S2）

一张板，四题加状态。先定义名词：**角色行**见术语；**模型标签**是角色行里写助手所用模型名的小徽标（`acv-badge--model`）；**每轮用量行**是每轮回复末尾写用时、tokens、上下行、缓存、费用的那一行（`.acv-usage`）；bot 档与会话档见术语，会话档不受 Q1 至 Q3 影响。

- **Q1 bot 档隐藏每轮用量行吗。** 候选：只在 bot 档隐藏（推荐）；两档都隐藏；不改。推荐理由：bot 的用户在聊天，不在调模型；全局隐藏会让写作助手的用户失去逐轮用量。注明：隐藏只管这一行，bot 档底部状态栏仍显示上下文、用量与费用（缺省项，`status-line.ts:42-44`），本 Task 不动；板上放一张带状态栏的完整截图并标注。改动文件标签（轮末左侧）不受影响。
- **Q2 bot 档隐藏模型标签吗。** 候选：只在 bot 档隐藏（推荐）；两档都隐藏；不改。推荐理由同上；注明状态栏的模型项缺省不显示，输入框工具栏仍有模型选择器。
- **Q3 角色行写什么。** 只管助手一侧（用户一侧 S1 已定“我”）。候选：bot 名加 bot 头像（推荐，与头部、第一屏的身份一致，成本是一个条件分支）；只换文字（bot 名）不画头像；不改，此时角色行写会话的 Profile 名，bot 档里是“星璃”“通用助手”，与 bot 自己的名字不一定一致（例如叫“小星”的 bot 仍写“星璃”）。
- **Q4 助手头像。** 候选三张，256x256 实底 webp，缩到 20 至 30 像素的圆里仍可辨，亮暗两种底上都要看：a 圆角对话气泡里三个点（推荐，最中性，不与星璃的星形撞）；b 圆形简笔机器人脸；c 罗盘。三张都要在 20、30 像素下与星璃头像并排放。

状态与尺寸：尺寸四种——右栏约 360 宽、浮窗 460x340、书房面板、英文 390 宽。状态：加载中；岗位不可用（输入框上方提示卡加第一屏，起手式不可点、头部写恢复动作按钮）；bot 第一屏带起手式；bot 第一屏没有起手式（目录未到或用户自建岗位）；起手式晚到的前后两张；头像加载失败的第一屏与角色行；长名字（40 个字符）的第一屏与角色行；暗色主题（头像三候选与第一屏）；角色行的显隐对照（Q1、Q2 各一对）；会话档角色行写会话 Profile 名；“新对话选 Profile”的三项并列（写作助手、星璃、通用助手）；有两个预设的新建对话框，中英文，另放连建两个“助手”的重名状态（名字规则不要求唯一）；没有模型的封面带名字（沿用现有封面）。封面期间的头部不出稿（照现状）。静态稿从现有组件截图起步，不另起样式；设计顾问用 Opus 子代理，一份给设计顾问的图不超过 4 张。

## 验收映射

见 [plan/tests.md](plan/tests.md)。

## 验证

- 先在 master 对要跑的 e2e 文件跑基线，再改；已知原有失败按 e2e 已知清单核对行号。
- 日常 `bun run test:affected`；typecheck 三段分跑，vue-tsc 加内存上限。
- 收口 e2e 清单见 tests.md：`bots-chat`、`models`、`agent-conversation`、`agent-profiles`、`bot-settings`、一个工作台冷启动，另视改动面加，共 6 个，加 `lab-agent-ui`（Lab 场景登记）为 7 个，不超过 8 个；超过要写 `NB_E2E_WIDE`。
- 新内置岗位与预设：跑 bots 插件测试；不新增插件，`server.test.ts` 不改；安装布局核对落在 `scripts/pack-app.test.ts:62`。
- 合入前 `governance:check`、`docs:check`；重验证前看负载。

## 不做与风险

不做：桌面猫入口与新用户找星璃（并入新手用户引导）；**封面期间的头部**（右栏里正在打开某个 bot 或选联系人时，头部仍显示前一个会话或“新对话”，菜单与动作仍作用于它；并入新手用户引导的 Task 一起设计，那时再决定头部是整体换成联系人视图还是别的做法）；添加后绑角色；添加后默认启用；检测本机服务的网络探测；LM Studio 原生接口读窗口、Ollama 的 `/api/show` 读窗口（记后续）；名字占位与改名后模型不知道新名字（与星璃一样是已知限制，记后续）；岗位文字英文版；通用 bot 自定义头像；条目 10（选择器里叫星璃的岗位，本 Task 又添一个“通用助手”，岗位名与 bot 名不同的问题并入新手用户引导）、改动文件标签的“+3”、bot 记忆变更的弱提示（记后续）；头部改读 `identity`（记后续）。

已知限制：本机服务固定 `auth: none`，服务端开了密钥要到连接里改；Ollama 添加后每个模型都缺窗口、要逐个补；`identity` 为 null 的窗口（联系人列表没读完或读失败）里 bot 档不画第一屏、角色行按会话档画；同预设可建多个同名 bot。

风险：1. 第一屏条件放宽，会话档空态用例先跑基线；2. 新岗位漏进打包，安装版没有助手预设，由 `pack-app.test.ts` 兜底；3. 起手式只有中文，英文界面里是中文句子，与写作助手一致；4. 两个预设让新建对话框的单选组对所有人出现，已知并写进 Spec；5. 会话档角色行改写 Profile 名，对所有 nb-agent-ui 的使用方可见，写进 `nb-agent-ui/CHANGELOG.md`；6. 起手式在岗位不可用态不可点，会话档同样生效。

## 草稿 4 相对草稿 3 改了什么

- 收范围：撤掉头部替身 `headAs` 整套（视图属性、`ConversationHost` 下传、`messages-model` 的计算、`PendingContact` 补头像、对应用例与评审板状态），封面期间头部照现状，记进“不做与风险”。
- 岗位显示名改“通用助手”（预设仍是“助手”），声明补 `description`、`icon`、`agents`、`skills`；会话档角色行写会话 Profile 名。
- S1 计数词重定：工具调用统一叫“操作”（含子调用与同类分组），模型回复次数写“模型回了 N 次”；每个词写明数的是什么；词表补 `toolGroup.generic`，同步清单补 `AgentConversationView.dom.test.ts:613`、`AgentChainBlock.md:13`、e2e 两处与 Spec 三处示例。
- bot 档第一屏：副标题按实际画出的内容判断（`recent` 在 `AgentWelcome` 内一处过滤，去掉 `show-recent`）；岗位不可用时起手式不可点并给出恢复动作；起手式晚到时头像名字不动；新增“不含指令”的副标题句。
- 动效：不新增，删去草稿 3 里“加 `nb-ui-switch`”与“不播入场”自相矛盾的那句。
- 头像回退：抽成 `useBrokenAvatar`，两份现有内联写法一起换；失败按传入的地址判断。
- 新增 `SessionView.identity`，角色行与第一屏读它，不读 `title`；身份只有这一个来源（草稿 3 的 `AgentWelcomeView.identity` 撤掉）。
- 评审板：Q1“显隐”拆成“每轮用量行”与“模型标签”两题（Q1、Q2），“角色行”（Q3）先定义，加助手头像（Q4）；状态补无起手式、头像加载失败、岗位不可用、长名字、暗色主题、起手式晚到、新对话选 Profile；去掉封面几种状态。
- 助手提示词自己写一份（不导出星璃的常量），写进 design.md；人设空模板去掉 HTML 注释；声明与测试按两层拆（声明在 `bots.test.ts`，审批行与 Skill 一节在 agent 插件的 `profile-view.test.ts`）。
- 要随实现改的清单补 `pack-app.test.ts:62`、`agent-profiles.e2e.ts:147-187`、`bot-settings.e2e.ts:553-578`、`BRAND.md:21`、`nb-harness` 的 CHANGELOG。
- Spec 草稿编号改正（K 并进 service.md 输出 25，“三个空白模板”的说法随改处处列出）；本机服务模板：名称预填、地址与端口小字三者一致、固定 `auth: none` 与 Ollama 缺窗口记已知限制。
- 缺省预设排首位放到服务端 `presets()`，内置先于第三方，对话框不改；对齐 `bots.md:182` 的关窗确认；切片由 8 片改为 10 片。
