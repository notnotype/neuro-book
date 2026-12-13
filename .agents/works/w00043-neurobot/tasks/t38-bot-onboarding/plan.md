# w00043 t38 实施计划：新用户上手

状态：草稿，待开发者确认。细节在 [plan/design.md](plan/design.md)（模块与数据流）、[plan/spec-draft.md](plan/spec-draft.md)（Spec 改动草稿）、[plan/tests.md](plan/tests.md)（验收映射、变异检查、e2e 清单）。需求来源：`research/2026-12-12-bot-experience/{user,daily,author}.txt`。

## Context

第一次打开 NeuroBook 的用户会遇到六类障碍。下面的“问题清单”按用户走过的顺序排，每条写现状（从代码与 Spec 读到的位置）、前序 Task 是否已解、本 Task 的处理。

| 编号 | 问题 | 现状（已核实） | 前序是否已解 | 本 Task 处理 |
|---|---|---|---|---|
| P1 | 桌面上的小猫不像是入口 | `DeskCompanion.vue` 经 `projects.desk` 贡献，画的是品牌 `NeuroBookMood` 小猫（t03 第 22 条批准的 星璃 小猫形态），与 bot 头像不是同一张图，这是设计；缺的是“能点”的暗示：没有悬停反馈，也没有首次提示 | 否 | 悬停时换心情并出一句气泡；`contact.sessionId === null`（从没聊过）时首屏弹一次问候气泡，点关或点开后不再出现。不改小猫形象 |
| P2 | 右栏里的星璃看着和普通会话一样 | bot 档与会话档只差 ctx：`session-host.ts:2554` 带 identity 头像，`:2565` 的 `canCreate: !owned`、`placement: owned ? "dock" : "wizard"`；类型里没有“这是谁”的字段，头部只能显示会话标题，`ContactCover` 盖住期间头部没有替身 | 否 | 新增 `ctx.partner`（名字、头像、简介，纯绘制数据），头部与封面期间的替身都读它 |
| P3 | 右栏首屏空白，不知道说什么 | `AgentView` 的 `showWelcome` 要求 `canCreate`（`AgentConversationView.vue:277`），bot 档 `canCreate: false` 所以永远不出 `AgentWelcome`；`plugin.ts:676` 的 `welcomeOf` 只服务会话档 | 否 | bot 档空会话时也出欢迎：头像、名字、起手式；通用首屏（消息宿主里没选联系人时）多一张“星璃”联系人卡 |
| P4 | 自定义模型接不通 | 见下表“接入缺口” | t35 只解了出错后的继续，不涉及接入 | 逐条补，见 S4 |
| P5 | 气泡里是技术词 | `nb-agent-ui/src/locales/zh-CN.ts` 的 role、process、metrics 段与 `process-summary.ts` 输出“工具调用”“Turn”“token”这类词；`AgentConversationTurn.vue` 直接显示 | 否 | 改文案为用户语言，不改数据；技术词留在“详情”展开里（t36 已有的展开入口） |
| P6 | 新建 bot 只有一个岗位 | `presets.ts` 只有星璃，岗位 Profile 只有伴侣（`profile.ts` 的 `COMPANION`，`VERSION = "4"`）和写作助手（`nbook.agent.main`）；写作助手提示词无条件写“你是写作助手”并带写作段，不能用作通用 | 否 | 新增隐藏 Profile 与通用预设，见 S5 |

P4 接入缺口（均从代码核实）：

1. 75 个模板里没有本地服务（Ollama、LM Studio、vLLM）；`BLANK_TEMPLATES`（`nb-models/src/config/shapes.ts:19`）三个空白模板要密钥才能建。
2. `AddProviderDialog.vue:71` 的 `matches()` 只搜名字，搜不到提示语与分组名。
3. `nb-harness/src/models/listing.ts` 约 242-269 行：vLLM、LM Studio 的上下文窗口字段没读，而规则是“不默填猜测值”，结果窗口为空、压缩阈值算不出来。
4. 添加供应商后，模型默认没启用，要进编辑对话框再启用，多绕一步。
5. 添加后四个角色（light、fast、main、deep）全空，用户要自己去角色页绑。

范围归属（对研究条目）：第 11、14 条归 t39；第 12、19 至 21 条 t36 已做（22 条有意不做）；第 13、17、18、8、9、16a、16d 不在本 Task，记为后续。

## 技术选型

不引入新库。`ctx.partner` 是 `nb-agent-ui` 类型的加法；通用预设沿用现有 `bots.presets` 贡献点与 Profile 注册；本地服务做成一个新模板条目，复用 `addProvider`。窗口字段读取沿用 listing 里已有的逐源解析。

## 关键设计

详见 [plan/design.md](plan/design.md)，这里只列决定：

1. `ctx.partner` 是可选字段，缺省时与现状完全一致；会话档不传。bot 档由 `session-host.ts` 从 `identity` 填。
2. 欢迎屏的显示条件从“`canCreate` 且无消息”改为“无消息且有 `welcome`”：会话档行为不变（它本来 `canCreate` 为真），bot 档新出现。bot 档的起手式来自 Profile 的 `starters`，缺省则只显示头像与名字。
3. 星璃联系人卡只在消息宿主的通用首屏出现，不进 bot 档，避免自己介绍自己。
4. 本地服务模板：`baseUrl` 预填 `http://localhost:11434/v1`，无密钥，其余字段不默填；不新增“检测本机服务”的网络探测。
5. 添加成功后默认启用该供应商列出的模型，并且仅当四个角色全未绑定时，把第一个可用模型绑到 main，其余角色保持空（回退到 main 的既有规则不变）。这条要开发者确认，见待确认 Q1。
6. 通用 Profile 新建为隐藏岗位 `nbook.bots.general`，不在 Profile 选择器里露出，只由预设引用；提示词不含“写作助手”，也没有写作段。名字只能经 persona 文本告诉模型，所以通用预设带一个 persona 模板。
7. 技术词替换只改 locales 与 `process-summary.ts` 的输出文字，键名不变，英文同步。

## Spec 与文档改动

草稿在 [plan/spec-draft.md](plan/spec-draft.md)。涉及：`docs/specs/ui/agent-conversation-view.md`（用法档表、空态）、`docs/specs/agent/conversation.md`（欢迎屏条件）、`docs/specs/bots/bots.md`（通用预设、桌面猫入口）、`docs/specs/bots/view.md`（联系人卡、首屏）、`docs/specs/models/service.md`（本地服务模板、添加后启用与绑定）、`docs/specs/models/settings-pages.md`（搜索范围、添加结果反馈）。新条目编号在写 Spec 时顺延（bots 从 27、agent/conversation 从 67、models/service 从 26 起，写时再核）。CHANGELOG 的 `[Unreleased]` 补一条用户可见改动。`DeskCompanion.md`、`AgentWelcome.md`、`AgentConversationTurn.md` 并列文档随组件一起改。

## 切片

每片独立可合；S2 依赖 S5 的头像资源之外无硬依赖，建议按 S1、S2、S3、S4、S5、S6 的顺序做。

| 切片 | 内容 | 界面稿 |
|---|---|---|
| S1 | 气泡去技术词（P5）：locales、`process-summary.ts`、两种语言 | 不需要，纯文案，沿用现有组件 |
| S2 | bot 档 `ctx.partner` 与首屏欢迎、头部替身、星璃联系人卡（P2、P3） | 需要静态稿：头部替身、bot 首屏、联系人卡三处是新版面 |
| S3 | 桌面猫悬停与首次问候（P1） | 需要静态稿：气泡位置与出现时机；小猫本身不改 |
| S4 | 模型接入（P4）：模板、搜索、窗口字段、启用与绑定 | 添加结果的反馈条需要稿；其余沿用现有对话框 |
| S5 | 通用预设与 Profile（P6） | 不需要，新建对话框里多一张预设卡，沿用现有卡片 |
| S6 | 收口：Spec 晋升核对、CHANGELOG、全部 e2e | 无 |

所有界面改动遵守：界面不写解释内部处理的话（解释写进注释与 Spec）；状态变化要有动效（气泡出入、欢迎屏淡入、反馈条滑入），并用减弱动效偏好回退；每片做完在开发服务上点一遍，英文 390 宽场景各截一张。静态稿按 design-review 在 Lab 草稿区出，交开发者拍板外观后再实施；S2、S3、S4 的稿合成一轮评审板。

## 验收映射

见 [plan/tests.md](plan/tests.md)：每条拟新增 Spec 条目对应的用例、断言与变异检查。

## 验证

- 先在 master 上对要跑的 e2e 文件跑一遍基线，再改；已知原有失败按 e2e 已知清单核对行号。
- 日常：`bun run test:affected`；类型：三段分别跑 typecheck，vue-tsc 加内存上限。
- 收口 e2e 清单见 tests.md，不超过 8 个文件，超过要写 `NB_E2E_WIDE`。
- 新增内置 Profile 与预设后，跑 bots 插件测试与 `server.test.ts`（它写死插件名单与内置资源）；碰到 `pack-app.ts` 复制的内置目录，要核对打包产物里含新文件。
- 合入前 `governance:check`，重验证前先看负载（loadavg 低于 14 并稳定）。

## 不做与风险

不做：改小猫形象；检测本机服务的网络探测；为四个角色各自推荐模型；第 13、17、18、8、9、16a、16d 条；通用 bot 的自定义头像上传。

风险：

1. 欢迎屏条件放宽可能影响会话档的空态用例，tests.md 列了先跑的基线。
2. 添加后自动绑定角色改了用户配置，只在全空时做，且结果在反馈条里说清做了什么（待确认 Q1）。
3. 新增 Profile 要进打包，漏了 `pack-app.ts` 的复制则安装版没有通用预设，只在源码里能跑。
4. 问候气泡打扰：只出一次，且有关闭键（待确认 Q2）。

## 待确认

术语：**预设**指新建 bot 时可选的一张卡（名字、头像、岗位、人设的组合）；**岗位**指 bot 背后的 Profile（决定提示词与工具）；**角色**指模型设置里的 light、fast、main、deep 四个“用途槽”，每个槽绑一个模型。

Q1 添加供应商后是否自动绑定角色。
背景：现在添加后四个槽全空，用户要自己去角色页，新用户常卡在这里；自动绑定会改用户配置。
候选：(a) 只在四槽全空时把第一个可用模型绑到 main，反馈条里写明；(b) 不自动绑，只在反馈条里放“去绑定”按钮；(c) 四个槽都绑同一个模型。
推荐 (a)：全空时没有可丢的配置，绑一个槽就能立刻开聊；其余槽按既有规则回退到 main，不需要全绑。

Q2 首次问候气泡是否主动弹出。
背景：小猫默认安静，问候气泡会在桌面上主动出现，可能打扰；不弹则入口全靠悬停，新用户悬停之前就可能不知道能点。
候选：(a) 仅从没聊过的用户弹一次，点关或点开后不再出现；(b) 不弹，只做悬停反馈；(c) 每次启动都弹到聊过为止。
推荐 (a)：对象正是最需要提示的人，且一次性；(c) 会变成打扰。

Q3 通用预设的名字与头像。
背景：星璃 是有形象的伴侣；通用预设给想要“普通助手”的用户，名字与头像是品牌与产品调性，不是实现细节。
候选：(a) 名字“助手”，头像用中性简笔图标；(b) 沿用星璃形象换名字；(c) 名字与头像都由用户新建时填，无默认图。
推荐 (a)：与星璃区分清楚，不给人“又一个星璃”的错觉，且无需新增美术资源以外的机制；头像草稿可在 S2 的评审板里一并出。

Q4 通用 Profile 是新建还是复用写作助手改条件。
背景：写作助手提示词无条件说“你是写作助手”并带写作段，直接给通用预设用会让模型自称写作助手。
候选：(a) 新建隐藏 Profile `nbook.bots.general`；(b) 改写作助手提示词，让写作段只在项目打开时出现，再复用。
推荐 (a)：(b) 会改动正在使用的写作助手的行为，影响面大；(a) 只增不改，写作助手不变。
