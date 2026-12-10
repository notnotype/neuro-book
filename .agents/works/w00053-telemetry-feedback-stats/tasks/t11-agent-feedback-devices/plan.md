# t11 主动反馈：实施计划

细节按区域拆在 [plan/site.md](plan/site.md)（官方站与合同包）、[plan/app-backend.md](plan/app-backend.md)（应用服务端）、[plan/app-web.md](plan/app-web.md)（应用窗口、卡片、设置页）。本文是总览：范围、选型、切片、验收映射、验证、测试分工、风险。

## 1. Context

开发者收不到两类信息：Agent 在用户机器上遇到的 harness 问题，以及用户想说的话。提案 [主动反馈](../../../../../docs/proposals/active-feedback.md)（2026-12-09 接受）与 [ADR 0070](../../../../../docs/adr/0070-agent-issue-reports-tier.md) 定了方案：两个工具 `report_issue`（记报告，同意一次后自动发）与 `feedback_draft`（存草稿，用户审阅后发），帮助菜单的反馈窗口，官方站反馈模块多两个收件地址与两页后台。

依据：Spec（planned）[`feedback.messages`](../../../../../docs/specs/feedback/messages.md)、[`feedback.issue-reports`](../../../../../docs/specs/feedback/issue-reports.md)，以及 `feedback.protocol` 输出 13 到 23、`site.feedback` 输出 19 到 25、`agent.contributions` 输出 28、`agent.conversation` 输出 71、`agent.permissions`、`agent.builtin-profiles`、`ui/workbench-shell` 里标 planned 的条目。界面已按三轮设计评审定稿（评审板 v4，Task README 的“决定”），原型在 Lab 草稿区 `drafts/w00053-t11/`（已在 master）。

开发者已确认（README“决定”，不在此重复）：两个普通工具而非设备地址；三段的 Spec 一起写、分段实现分段晋升；官方站不自动删除；缺省额度与上限；窗口单栏浮动、信笺写反馈、清样确认、字段错误在页脚、“正在发送”在已发送页顶。

工作方式：本 Task 太大，建议按分段拆成三个 Task（下节“分段与 Task”，开发者在待确认里定）；拆之前全部切片仍记在本 Task。代码在 worktree 里做；Spec、计划、Task 记录在 master 上写。

## 分段与 Task

| 段 | 内容 | 切片 | 晋升 |
|---|---|---|---|
| A 用户反馈 | 官方站收两个地址（报告与反馈一并建）、后台两页、应用的草稿与反馈、窗口、帮助菜单 | S1 到 S6 | `feedback.messages`（不含工具、卡片、提醒）、`feedback.protocol` 输出 16 到 21、`site.feedback` 反馈相关 |
| B Agent 代写反馈 | `feedback_draft`、`agent.toolCards`、卡片、草稿提醒、常驻通知的先后 | S7、S8 | `feedback.messages` 余下部分、`agent.contributions` 输出 28、`agent.conversation` 输出 71、`agent.builtin-profiles` |
| C Agent 报告 | `report_issue`、脱敏、同意与询问、自动发送、问题记录页与设置行、ADR 与隐私政策 | S9 到 S12 | `feedback.issue-reports`、`feedback.protocol` 输出 13 到 15 与 22 到 23、`site.feedback` 报告相关、`agent.permissions` |

## 2. 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| 请求、超时、不跟随重定向、有上限读、建立连接前失败的分类 | 复用 `feedback/backend/request.ts`（`request`、`failedBeforeConnect`、`parseJson`） | 另写一份 |
| 待发、重发、退避、`Retry-After`、“发出过” | 只把纯辅助抽成 `backend/retry.ts`（退避、`Retry-After` 夹紧、定时器），答卷、反馈、报告三个发送器各自照 `ResponseSender` 的结构写、共用 `request.ts` 与 `retry.ts`（S4）。三种结算与过期不同，且都靠 `store.update` 的条件写保证“取消与发送谁先写下谁赢” | 抽通用 `outbox`（设计审查：参数装不下条件写、三种过期、批量发送与随机延迟）；整份复制（退避的细节会分叉） |
| 校验规则的两端共用 | 合同包 `nb-site-feedback-contract` 的 `rules.ts` 加纯函数，应用与官方站同一份（同答卷的做法） | 两端各写 |
| 前台窗口的挑选与通知先后 | 抽出 `backend/window-slot.ts`（`WindowSlot`、合格判定从 `inviter.ts` 移出）与新的 `backend/notices.ts`（独占判条件、选窗口、交出；先后队列：询问、草稿提醒、问卷邀请） | 各通知各自找窗口（先后规则无处放） |
| 脱敏 | 手写纯函数 `backend/redact.ts`，表驱动测试；没有现成库能按“已登记的项目根与名称”换 | 通用 PII 库（不认识本机的项目与状态根） |
| 窗口 UI | 搬 Lab 草稿的 `FeedbackWindow.vue`（拆成六个组件）与 `copy.ts`，数据源换成 `useFeedbackSession` 加远程合同；校验用合同包的 `rules` | 重写（草稿已定稿且审过）；原型的 `model.ts` 再搬一份校验（两份规则） |

## 3. 关键设计（总览）

- **合同包与官方站**：见 plan/site.md。
- **应用服务端**：`nbook.feedback` 新增两条用户层记录（`feedback.messages`、`feedback.issues`，都是 `shared`），两个工具，`outbox`、`notices`、`redact`，远程合同加两个服务；见 plan/app-backend.md。
- **应用窗口**：反馈窗口是 `workbench.overlays` 的一个贡献，帮助菜单项与命令，`agent.toolCards` 贡献点（`nbook.agent`）与两种卡片，“反馈”设置页；见 plan/app-web.md。
- **不变量**：存储写入先于工具的结果交回；确认即定下（待发的内容与编号不再变）；窗口只显示与编辑，真相在服务端插件里，但输入以本地缓冲为准、保存串行并带版本（app-web S5）；窗口收摘要不收全文（一条记录最大约 1 MB，逼近 RPC 帧上限）；脱敏只在记下时做一次，存下的就是发出的全文。

## 4. Spec 与文档改动

- 已写：`feedback.messages`、`feedback.issue-reports`（2026-12-10，界面定稿）。
- 本 Task 实施中随晋升改：各 Spec 的 `（planned）` 标记、实现合同与证据；`docs/specs/README.md` 的注册表。
- 新写：ADR 0070 已有；隐私政策（官方站的“主动反馈与问卷”一节、两份条款换版本，S12）、遥测说明的“不收集”与收集清单（S12）、`CHANGELOG` 的 `[Unreleased]`（每段合入前）。

## 5. 切片

| 片 | 内容 | 自跑验证 |
|---|---|---|
| S1 | 合同包：报告与反馈的规则、常量、失败码、路径、管理接口形状 | 包内 `bun test`、`typecheck`、`constants.test.ts` |
| S2 | 官方站模块：迁移 0002、store、两个收件地址、配置、管理接口 | store 单测；合同测试 `feedback-issues.test.ts`、`feedback-messages.test.ts`（子代理）；`operations.test.ts` 备份一格 |
| S3 | 管理面板两页与导航 | dom 测试；`reports-messages.e2e.ts`（子代理，fake-api）；`e2e/real/` 冒烟 |
| S4 | 应用：抽 `retry.ts`、`window-slot.ts`；两条记录（草稿、待发与已发送）；反馈的服务与发送；issues 方法的空桩 | `sender.test.ts` 全过；`messages` 单测；服务端插件级 smoke（验收 1、3） |
| S5 | 应用窗口：会话控制器、写反馈、确认、草稿页、已发送页、命令与帮助菜单、Lab 场景 | dom 测试；Lab 挂载测试；e2e（验收 4） |
| S6 | 段 A 收口：设置页改名“反馈”、CHANGELOG、晋升核对 | `docs:check`；段 A 的 e2e 清单 |
| S7 | `nb-agent-ui` 按工具 id 认；`agent.toolCards` 贡献点；`feedback_draft`；卡片；Profile `optional` | 工具与归属的服务端插件级测试（验收 2）；`nb-agent-ui` 与 `agent/web` dom 测试；卡片的 e2e 随本片（段 B） |
| S8 | 草稿提醒；`notices.ts` 先后；通知的前端回告 | `notices` 单测；服务端插件级测试；`telemetry-notice.e2e.ts`、`feedback-surveys.e2e.ts` 照跑 |
| S9 | `redact.ts` 与它的表驱动测试 | 验收 2 的正反例表 |
| S10 | `report_issue`、报告记录、会话限额与去重、过期、工具目录的只读导出 | 单测；服务端插件级测试 |
| S11 | 同意与询问、自动发送、格式版本、设置行、问题记录页 | 单测；验收 1、3、4（报告） |
| S12 | ADR 落地文档、隐私政策、遥测说明、晋升核对 | `docs:check`；官方站 `NB_SITE_RELEASE=1` 构建 |

依赖：S1 → S2 → S3；S1 → S4 → S5 → S6（S5 的“Agent 遇到的问题”页靠 S4 的空桩先挂上，S11 才填数据）；S7 依赖 S5；S8 依赖 S7；S9 独立可早做；S10 依赖 S4、S9；S11 依赖 S8、S10；S12 最后。S3 与 S4 互不依赖，可并行（子代理写测试时见第 8 节）。段 A 的合入前 e2e 不含 S7 的卡片用例。

## 6. 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| `feedback.protocol` 输出 13 到 23、验收 3、4 | `nb-site-contract-tests` 的 `feedback-issues.test.ts`、`feedback-messages.test.ts`：校验先后表、`duplicate`、`deferred` 与 `retryAfter`、`storage_full`、额度；合同包表驱动单测（装得下：16 份最大简述） |
| `site.feedback` 输出 19 到 25、验收 7、8 | 同上加 `feedback-admin.test.ts`；`operations.test.ts`；`reports-messages.e2e.ts` |
| `feedback.messages` 输出 1 到 16、验收 1 到 3 | 服务端插件级测试（真实收件端、手动时钟、真实存储，同 `feedback.surveys` 的做法） |
| `feedback.messages` 输出 17 到 23、验收 4 | dom 测试管版式与页脚状态行；`feedback-messages.e2e.ts` |
| `feedback.issue-reports` 输出 1 到 6、验收 2 | `redact.test.ts`（表驱动：Spec 验收 2 的每一行加第二轮审查的反例）；`report_issue` 的服务端插件级测试 |
| `feedback.issue-reports` 输出 7 到 16、验收 1、3、4 | 服务端插件级测试（发送、过期、格式版本）；`feedback-issues.e2e.ts`（询问与撤回） |
| `agent.contributions` 输出 28、`agent.conversation` 输出 71 | `nb-agent-ui` 的按 id 解析与冲突测试；`agent/web` 的卡片 dom 测试（真实 `feedback_draft` 调用、晚激活的贡献也出现）；`architecture.test.ts` |
| `feedback.issue-reports` 输出 7、8、14 到 17 | `IssuesTab` 与设置行的 dom 测试；`issues.test.ts`（改成不发送、改回自动发送、格式版本升高、卡片）；`notices.test.ts`（输出 15 的先后） |
| `agent.permissions` 的 `read` 例外、`agent.builtin-profiles` 输出 21、`ui/workbench-shell` 帮助菜单项 | 工具声明的断言与会话工具集的测试（主创有 `feedback_draft`、临时帮手没有、临时帮手 `optional` 里有 `report_issue`）；菜单项的 dom 测试 |

## 7. 验证

- **开工前基线**：在分支起点跑 `sender.test.ts`、`inviter.test.ts`、`plugin.test.ts`、`feedback-surveys.e2e.ts`、`telemetry-notice.e2e.ts`、官方站 `surveys.e2e.ts`，记原有失败。
- **端到端**：S2 之后本机起 `nb-site serve` 用 curl 交一批报告与一份反馈；S5 之后在开发服务上点主路径（写、确认、发送、断开收件端看“已保存，稍后自动发送”）；S11 之后让 Agent 真调 `report_issue`（`nbdev dev start` 的开发服务；真实模型调用要先问开发者）。
- **合入前跑一次的 e2e**（共 7 个文件）：应用 `feedback-messages.e2e.ts`、`feedback-issues.e2e.ts`、`feedback-surveys.e2e.ts`（共用的 `window-slot` 与通知先后改了）、`telemetry-notice.e2e.ts`；官方站 `reports-messages.e2e.ts`、`surveys.e2e.ts`、`admin-lists.e2e.ts`（导航改了）。目的：消除“共用的窗口挑选与通知先后改动是否破坏问卷邀请”和“管理面板导航改动”的不确定性。
- **实施中改动后**：只重跑覆盖改动的文件。
- **未验证的边界**：生产收件地址（t13 才有）、收件端前面的反向代理、第三方插件工具名落到 `plugin` 的真实路径、Windows 上路径脱敏的真机。

## 8. 测试分工

- **主会话写**：业务代码；合同包与 store 的单测；`outbox`、`notices`、`redact`、两条记录的服务端插件级测试；窗口与卡片的 dom 测试。
- **Sonnet 子代理**（自己的 worktree，从 Work 分支开，只改测试、辅助函数与 Lab 场景，只照 Spec 与本节写、不读实现；分三段派）：
  1. S1 之后：`feedback-issues.test.ts`、`feedback-messages.test.ts`、`feedback-admin.test.ts` 对 reports 与 messages 的部分，加 `testing/feedback.ts` 的辅助。
  2. S5 之后：`feedback-messages.e2e.ts`、`e2e/support/feedback.ts` 里反馈窗口的辅助。
  3. S3 开工时：`reports-messages.e2e.ts` 与 `fake-api.ts` 的报告、反馈部分；S11 之后：`feedback-issues.e2e.ts`。
- **e2e 判定点与属性**（主会话照它实现、子代理照它写）：

| 判定点 | 属性 |
|---|---|
| 窗口与当前页签 | `data-feedback-window`；页签 `data-feedback-tab="compose\|drafts\|sent\|issues"`，选中的加 `aria-selected` |
| 写反馈 | 标题 `data-feedback-title`、正文 `data-feedback-body`、类别 `data-feedback-category`（选项的值在 `data-value`）、联系方式 `data-feedback-contact`、环境勾选 `data-feedback-env-toggle`；“AI 助手起草”`data-feedback-ai-badge`；页脚状态行用对话框自带的 `data-dialog-status`；保存状态 `data-feedback-save-state="saving\|saved"` |
| 确认页 | 摘要 `data-feedback-summary`，行 `data-feedback-summary-row="<字段名>"`；原文 `data-feedback-raw`（折叠时加 `data-collapsed`）；去向 `data-feedback-destination` |
| 结果页 | `data-feedback-result="recorded\|uncertain"` |
| 草稿行、已发送行、正在发送行 | `data-feedback-draft="<草稿编号>"`（只在 DOM 里，不显示）、`data-feedback-sent="<反馈编号>"`、`data-feedback-pending="<反馈编号>"`；取消与放弃 `data-feedback-cancel`、`data-feedback-abandon` |
| 报告行与询问页 | `data-feedback-issue="<报告编号>"` 加 `data-status`；`data-feedback-issue-setting="unasked\|auto\|never"`；选择按钮 `data-feedback-issue-choice="auto\|never"` |
| 通知 | 询问与草稿提醒按 `[data-notification-stack] [role='status']` 加标题定位，同 `feedback-surveys.e2e.ts` |
| 卡片 | `data-feedback-card="draft\|issue"`，草稿卡的状态 `data-state="draft\|pending\|sent\|missing"`，审阅 `data-feedback-card-review` |

## 9. 不做与风险

- 不做：附件、回复与工单、崩溃自动诊断、资源地址的 Profile 选择（提案非目标）。
- 风险 1：**`retry.ts` 抽辅助会动到已晋升的问卷发送**。兜底：`sender.test.ts`（516 行）与 `feedback-surveys.e2e.ts` 先过再接新用途，单独提交。
- 风险 2：**脱敏认不出项目登记表里的值**。`projectsKey`（`shared/projects.ts:142`）读代码可用；真缺口是依赖的 `required` 取舍、项目标题要 `readMetadata` 并缓存、测试场地没有 agent 与 projects 插件（测试辅助要补）。读不到已知值时这份标“不发送”（Spec 输出 5 的核对），不静默发。
- 风险 6：**窗口的输入与异步保存**（设计审查阻断项）：本地缓冲、串行保存、回声识别、冲刷，dom 测试按键序列覆盖（app-web S5）。
- 已知限制（写进 Spec 的“不承诺”）：报告的会话限额与去重按存下的报告计数，清空、过期、被挤掉后会重置，fork 与子会话各算各的。
- 风险 3：**`agent.toolCards` 是新贡献点**，要动 `nbook.agent` 与 `nb-agent-ui` 的登记冲突检查；兜底测试用真实的 `feedback_draft` 调用画出卡片，不是测试自造的工具。
- 风险 4：**会话标题**（草稿来源）要从会话头读，会话已删除时写“来自一次已删除的对话”：S7 实测读不到时的表现。
- 风险 5：官方站两张新表的上限与备份：`purge` 不删它们要有测试（拨时钟一年）。

## 10. 待确认

1. 是否按分段拆成三个 Task（A：t11 留下；B、C 另开）。推荐拆：一个 Task 十二片、跨应用与官方站，单个 diff 和审查都过大；拆开后各段能独立晋升。
2. 抽 `outbox.ts` 而不是复制（风险 1）：推荐抽，先过问卷测试再接。
3. “AI 助手起草”标记按草稿的来源字段显示，归用户之后仍在（改 Spec 输出 19）；推荐，理由：内容是 AI 起草的，来源是事实，不随归属变；原型靠窗口本地的 `claimedDraftId`，刷新就丢。
4. 触发入口时已有一份没动过的空白用户草稿，直接打开它而不新建（改 Spec 输出 1）：推荐，免得空白草稿累积到 20 份。
5. 确认发送：`confirm` 等第一次发送尝试结算，最多 8 秒，再画结果页；超时按“已保存，稍后自动发送”。
