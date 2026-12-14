# w00043 t38 实施计划：新用户上手

状态：草稿 2，待开发者确认；按开发者 2026-12-14 的四条决定（见 Task README）由草稿 1 修改。细节在 [plan/design.md](plan/design.md)（模块与数据流）、[plan/spec-draft.md](plan/spec-draft.md)（Spec 改动草稿）、[plan/tests.md](plan/tests.md)（验收映射、变异检查、e2e 清单）。需求来源：`research/2026-12-12-bot-experience/{user,daily,author}.txt`。

术语：**预设**指新建 bot 时可选的一张卡（名字、头像、岗位、人设的组合）；**岗位**指 bot 背后的 Profile（决定提示词与工具）。

## Context

第一次打开 NeuroBook 的用户会遇到几类障碍。下面的“问题清单”按用户走过的顺序排，每条写现状（从代码与 Spec 读到的位置）、前序 Task 是否已解、本 Task 的处理。编号沿用草稿 1 与 README：P1（桌面猫入口）已移出本 Task，所以从 P2 起。

| 编号 | 问题 | 现状（已核实） | 前序是否已解 | 本 Task 处理 |
|---|---|---|---|---|
| P2 | 右栏里的星璃看着和普通会话一样 | bot 档与会话档只差 ctx：`session-host.ts:2554` 带 identity 头像，`:2565` 的 `canCreate: !owned`、`placement: owned ? "dock" : "wizard"`；类型里没有“这是谁”的字段，头部只能显示会话标题，`ContactCover` 盖住期间头部没有替身 | 否 | 新增 `ctx.partner`（名字、头像、简介，纯绘制数据），头部与封面期间的替身都读它 |
| P3 | 右栏首屏空白，不知道说什么 | `AgentView` 的 `showWelcome` 要求 `canCreate`（`AgentConversationView.vue:277`），bot 档 `canCreate: false` 所以永远不出 `AgentWelcome`；`plugin.ts:676` 的 `welcomeOf` 只服务会话档 | 否 | bot 档空会话时也出欢迎：头像、名字、起手式；通用首屏（消息宿主里没选联系人时）多一张“星璃”联系人卡 |
| P4 | 自定义模型接不通 | 见下方“接入缺口” | t35 只解了出错后的继续，不涉及接入 | 逐条补，见 S3 |
| P5 | 气泡里是技术词 | `nb-agent-ui/src/locales/zh-CN.ts` 的 role、process、metrics 段与 `process-summary.ts` 输出“工具调用”“Turn”“token”这类词；`AgentConversationTurn.vue` 直接显示 | 否 | 改文案为用户语言，不改数据；技术词留在“详情”展开里（t36 已有的展开入口） |
| P6 | 新建 bot 只有一个岗位 | `presets.ts` 只有星璃，岗位 Profile 只有伴侣（`profile.ts` 的 `COMPANION`，`VERSION = "4"`）和写作助手（`nbook.agent.main`）；写作助手提示词无条件写“你是写作助手”并带写作段，不能用作通用 | 否 | 新增隐藏 Profile 与通用预设“助手”，见 S4 |

P4 接入缺口（均从代码核实）：

1. 75 个模板里没有本地服务（Ollama、LM Studio、vLLM）；`BLANK_TEMPLATES`（`nb-models/src/config/shapes.ts:19`）三个空白模板要密钥才能建。
2. `AddProviderDialog.vue:71` 的 `matches()` 只搜名字，搜不到提示语与分组名。
3. `nb-harness/src/models/listing.ts` 约 242-269 行：vLLM、LM Studio 的上下文窗口字段没读，而规则是“不默填猜测值”，结果窗口为空、压缩阈值算不出来。
4. 添加供应商后，模型默认没启用，要进编辑对话框再启用，多绕一步。

添加后四个角色（light、fast、main、deep）全空、要用户去角色页绑，这一条开发者定为先不动（见不做）。

范围归属（对研究条目）：第 11、14 条归 t39；第 12、19 至 21 条 t36 已做（22 条有意不做）；第 13、17、18、8、9、16a、16d 不在本 Task，记为后续。

## 技术选型

不引入新库。`ctx.partner` 是 `nb-agent-ui` 类型的加法；通用预设沿用现有 `bots.presets` 贡献点与 Profile 注册；本地服务做成一个新模板条目，复用 `addProvider`。窗口字段读取沿用 listing 里已有的逐源解析。

## 关键设计

详见 [plan/design.md](plan/design.md)，这里只列决定：

1. `ctx.partner` 是可选字段，缺省时与现状完全一致；会话档不传。bot 档由 `session-host.ts` 从 `identity` 填。
2. 欢迎屏的显示条件从“`canCreate` 且无消息”改为“无消息且有 `welcome`”：会话档行为不变（它本来 `canCreate` 为真），bot 档新出现。bot 档的起手式来自 Profile 的 `starters`，缺省则只显示头像与名字。
3. 星璃联系人卡只在消息宿主的通用首屏出现，不进 bot 档，避免自己介绍自己。
4. 本地服务模板：`baseUrl` 预填 `http://localhost:11434/v1`，无密钥，其余字段不默填；不新增“检测本机服务”的网络探测。
5. 添加成功后默认启用该供应商列出的模型；不绑任何角色，不新增反馈条，用户在供应商页直接看到模型已启用。
6. 通用 Profile 新建为隐藏岗位 `nbook.bots.general`，不在 Profile 选择器里露出，只由预设引用，不改写作助手的提示词（只增不改）；提示词不含“写作助手”，也没有写作段。名字只能经 persona 文本告诉模型，所以通用预设带一个 persona 模板。
7. 通用预设名“助手”，头像是中性简笔头像，随 S2 的评审板出稿，定稿后随 S4 入库。
8. 技术词替换只改 locales 与 `process-summary.ts` 的输出文字，键名不变，英文同步。

## Spec 与文档改动

草稿在 [plan/spec-draft.md](plan/spec-draft.md)。涉及：`docs/specs/ui/agent-conversation-view.md`（用法档表、空态）、`docs/specs/agent/conversation.md`（欢迎屏条件）、`docs/specs/bots/bots.md`（通用预设）、`docs/specs/bots/view.md`（联系人卡、首屏）、`docs/specs/models/service.md`（本地服务模板、添加后启用、窗口字段）、`docs/specs/models/settings-pages.md`（搜索范围）。新条目编号在写 Spec 时顺延（bots 从 27、agent/conversation 从 67、models/service 从 26 起，写时再核）。CHANGELOG 的 `[Unreleased]` 补一条用户可见改动。`AgentWelcome.md`、`AgentConversationTurn.md` 并列文档随组件一起改。

## 切片

每片独立可合，按 S1 到 S5 的顺序做；S4 要用 S2 评审板定稿的头像。

| 切片 | 内容 | 界面稿 |
|---|---|---|
| S1 | 气泡去技术词（P5）：locales、`process-summary.ts`、两种语言 | 不需要，纯文案，沿用现有组件 |
| S2 | bot 档 `ctx.partner` 与首屏欢迎、头部替身、星璃联系人卡（P2、P3） | 需要静态稿：头部替身、bot 首屏、联系人卡三处是新版面；同一板里出“助手”的简笔头像 |
| S3 | 模型接入（P4）：本地服务模板、搜索范围、窗口字段、添加后默认启用 | 不需要：对话框与供应商页沿用现有组件，没有新版面 |
| S4 | 通用预设“助手”与隐藏 Profile（P6） | 不需要，新建对话框里多一张预设卡，沿用现有卡片；头像见 S2 的稿 |
| S5 | 收口：Spec 晋升核对、CHANGELOG、全部 e2e | 无 |

所有界面改动遵守：界面不写解释内部处理的话（解释写进注释与 Spec）；状态变化要有动效（欢迎屏淡入、头部替身过渡），并用减弱动效偏好回退；每片做完在开发服务上点一遍，英文 390 宽场景各截一张。静态稿按 design-review 在 Lab 草稿区出，交开发者拍板外观后再实施。

## 验收映射

见 [plan/tests.md](plan/tests.md)：每条拟新增 Spec 条目对应的用例、断言与变异检查。

## 验证

- 先在 master 上对要跑的 e2e 文件跑一遍基线，再改；已知原有失败按 e2e 已知清单核对行号。
- 日常：`bun run test:affected`；类型：三段分别跑 typecheck，vue-tsc 加内存上限。
- 收口 e2e 清单见 tests.md，不超过 8 个文件，超过要写 `NB_E2E_WIDE`。
- 新增内置 Profile 与预设后，跑 bots 插件测试与 `server.test.ts`（它写死插件名单与内置资源）；碰到 `pack-app.ts` 复制的内置目录，要核对打包产物里含新文件。
- 合入前 `governance:check`，重验证前先看负载（loadavg 低于 14 并稳定）。

## 不做与风险

不做：

- 桌面猫入口（P1：悬停提示与首次问候气泡）：开发者 2026-12-14 定，并入将来的新手用户引导 Task（尚未建）；本 Task 不改 `DeskCompanion`，也不改小猫形象。
- 添加供应商后不自动绑角色，也不出“已绑定”反馈条：开发者 2026-12-14 定“先不动”；新用户添加后仍要自己去角色页绑，留给新手用户引导。
- 检测本机服务的网络探测；为四个角色各自推荐模型；第 13、17、18、8、9、16a、16d 条；通用 bot 的自定义头像上传。

风险：

1. 欢迎屏条件放宽可能影响会话档的空态用例，tests.md 列了先跑的基线。
2. 新增 Profile 要进打包，漏了 `pack-app.ts` 的复制则安装版没有通用预设，只在源码里能跑。
3. 添加后默认启用会改动已有的添加流程用例的预期（原先添加后模型是未启用的），S3 先搜这类断言一起改。

## 待确认

无。
