# 应用窗口、卡片、设置页（S5 到 S8、S11）

调研（2026-12-10，Explore）：`feedback/web/plugin.ts`、`invite.ts`（`WORKBENCH_OVERLAYS_POINT` 贡献，id `nbook.feedback.survey`）、`dialog-host.ts`、`settings-page.ts`；帮助菜单项在 `projects/web/plugin.ts` 与 `workbench/web/titlebar/menu-items.ts`；Lab 草稿 `lab/web/drafts/w00053-t11/`：`model.ts` 只依赖 `Environment` 类型，`FeedbackWindow.vue` 经 props 取状态。设计审查（2026-12-10，两位 Sonnet）的处理见 `evidences/plan-review-r1-triage.txt`。

## S5 窗口

**会话控制器**：原型的“窗口会话控制器”在夹具 `FeedbackWindowFixture.vue`（445 行处理器）与 `model.ts` 的 reducer 里，窗口组件本身只收 props。产品里把它们换成一个 composable `useFeedbackSession(remote)`（`web/session.ts`），窗口外壳创建并 `provide`，六个子组件 `inject` 取用，子组件自己不直接碰远程；`remote` 是一个窄接口 `FeedbackRemote`（摘要、读草稿、保存、确认等），产品传真实远程，Lab 夹具传内存里的假实现（所以子组件不带 `io:` 标签，Lab 能挂）。控制器持有：当前页签、选中的草稿、预览步、提交中、确认框、焦点请求、页脚状态行的内容。

**输入与保存**（原型的输入框由同步的整份 state 受控，保存只是 420 ms 的假指示，换成异步带版本的远程后会丢字并误报冲突）：
- 草稿字段以**本地缓冲**为准，输入立即改缓冲；服务端回来的值只在“别处改过”时覆盖缓冲；
- **串行保存队列**：同一时刻至多一个 `saveDraft` 在途，每次带上一次回复的版本，在途期间的改动合并成下一次；
- **回声识别**：自己写入引起的 `messagesChanged` 按版本号识别、不算冲突；只有版本号高于自己最近一次回复、且内容不同才算别处改过，提示“这份草稿在别处改过”并给“重新载入”；
- 点“下一步”、关窗、切页签前**冲刷**保存队列；冲刷失败时留在原处，页脚状态行写“没有保存下来”；
- “已自动保存”只在最后一次保存完成后亮起；保存失败与断线重连各有页脚文案。

**搬与拆**：`FeedbackWindow.vue`（1788 行）拆成：`FeedbackWindow.vue`（外壳、页签、页脚）、`ComposeStep.vue`、`PreviewStep.vue`、`DraftsTab.vue`、`SentTab.vue`、`IssuesTab.vue`，每个一份同名 `.md`（先写 `.md`）。拆的理由：超出可读范围，四页各有状态。样式随组件走。校验与上限**不另搬一份**：窗口直接用合同包 `nb-site-feedback-contract/rules`（中立入口，问卷对话框已这样用），原型 `model.ts` 的 `validateDraft`、`countCodePoints` 不搬；原型专用的 `PrototypeSurvey*`、`StoreInspector`、`settings-bridge.ts` 不搬。

**结果页**：点“发送”调 `confirm(id, version, environment)`，等它回 `outcome`（最多 8 秒，后端 S4），按 `recorded`、`uncertain`、`returned` 画 Spec 输出 21 的结果页；等待期间窗口可以关、页签不禁用，“发送”按钮显示进行中。

**环境**：预览与确认用窗口自己取的环境（`web/environment.ts` 已有，问卷用的同一份），确认时一并交给服务端；与已有的 `environment.*` 文案键共用，不重复定义。

**“AI 助手起草”标记**：草稿有永久的来源字段 `origin`（`agent` 或 `user`），标记按 `origin` 显示，归用户之后仍在（内容是 AI 起草的）；刷新不丢。这与 Spec 输出 19 的“打开后随归属消失”不同：同次改 Spec 19，并记入待确认。

**时间**：显示用本机时区（`Intl.DateTimeFormat`），不截 ISO 字符串；已发送行只显示日期。

**入口**：`web/plugin.ts` 加 `COMMANDS_POINT`（`nbook.feedback.open`，进命令面板，不绑快捷键，`effect` 与文案键照 `projects/web/plugin.ts` 的 `nbook.help.welcome`）与 `WORKBENCH_TITLEBAR_MENU_POINT`（group `help`、section `1_help`、order 3，现有欢迎 1、文档 2，无冲突）；新的 overlay 贡献 `nbook.feedback.window`；命令的实现在没有浮层窗口时回 `unavailable`，在 `invite.ts` 的入口也能走（它的早返回路径要核对）。已有窗口时再触发只切页签与选中项。

**文案**：`copy.ts` 的中英文写进 `locales/zh-CN.json`、`en-US.json`（加键先查同名分组，见记忆“插件文案键的两个坑”）；原型里函数式文案（`confirms.clearIssuesTitle(count)` 等）改成带占位的字符串与 `t()`；宽度按语言写死的地方改为随内容。

**Lab**：`feedback/web/lab/fixtures.ts` 登记产品场景：把原型的 17 个窗口场景搬过来，加冲突（“这份草稿在别处改过”）、被退回（“需修改”）两个原型没有的场景，窄屏英文场景保留原型的四个。夹具 `FeedbackWindowFixture.vue` 用 `useFeedbackSession` 加内存假远程。原型草稿目录在 S6 删掉；评审板里的 Lab 链接指向草稿组件名，发布记录里的旧链接随之失效，所以 S6 先核对 v1 到 v4 的链接，删前在 Task README 记一笔。

**属性**：`plan.md` 第 8 节的 `data-feedback-*`；与问卷对话框已有的同名属性（`data-feedback-summary`、`-raw`、`-env-toggle`、`-result`、`-cancel`）同页重名，所以 e2e 辅助一律先限定在 `[data-feedback-window]` 里找。

**键盘与焦点**：`raise()` 已有窗口时把焦点落在当前页签；关窗前冲刷；确认框关闭后焦点回到触发它的行；字段错误时焦点回第一个不合的字段（Spec 输出 19）。

**测试**：dom 测试管页脚状态行的出错顺序、字数阈值、折叠原文、行内放弃确认、焦点回到第一个不合字段、保存队列（连续输入不误报冲突、回声不算冲突、冲刷、保存失败）；`feedback-messages.e2e.ts`（子代理，验收 4）。

## S6 设置页改名与段 A 收口

- `settings-page.ts`：页声明 `FEEDBACK_SECTION` 的标题由“问卷”改“反馈”，同时改描述与图标、`builtin-names.test.ts:39` 的插件显示名；`e2e/support/feedback.ts:164` 的 `hasText: "问卷"` 定位改成按页 id 找；设置页上方给发送设置一行留位（S11 才加）。
- 删除 Lab 草稿里已搬走的文件（先核对评审板链接，见 S5）；`CHANGELOG` 的 `[Unreleased]` 加条目；晋升核对（Spec 输出逐条对测试）。

## S7 卡片与 `agent.toolCards`

- **nb-agent-ui 必须改**（设计审查第 7 条，已读代码确认）：`ToolCallView`（`nb-agent-ui/src/types.ts:48`）只有视图名 `name`，不带工具 id；`kernel-transcript.ts` 四处都是 `name: toolName(call.tool)`，渲染器按视图名匹配（`resolveTool`）。Spec `agent.conversation` 输出 71 要求“按工具 id 认”，所以：`ToolCallView` 加 `toolId`、四处填充、`resolveTool` 先按 id 再按视图名、`checkToolNames` 加 id 维度的冲突检查（`registry.ts:365-373` 附近）。这是本片第一个提交，带 `nb-agent-ui` 的测试。
- **贡献点**：`toolCardsPoint` 放进新文件 `agent/shared/tool-card-point.ts`（照 `status-item-point.ts`；`agent/shared/points.ts` 是服务端贡献点、被 SDK 转出，不放那里）：声明 `{tool, presentation: "node"|"line"}`，`tool` 必须是贡献插件自己的工具 id，只收内置插件、只接受浏览器入口。
- **接入**：`agent/web/plugin.ts` 里 `baseContributions` 是静态数组（:723），晚激活的 `nbook.feedback` 的卡片收不到；改成照 `statusItems` 写进 `positionRegistry` 的 `computed`（:801）。`{load()}`（加 `sessionId`）与 `ToolRendererEntry`、`ToolComponentProps` 之间写一层适配；贡献声明不合或 `load` 失败时记诊断 `tool-card-invalid`、`tool-card-failed`（Spec 28）；注册表遇到重复名会抛异常，不能在 `computed` 里抛：先过滤出不冲突的再注册，冲突的记诊断。
- **卡片**：`FeedbackDraftCard.vue`（`node`：标题、正文前两行、“审阅”）、`ReportIssueLine.vue`（`line`）；状态 `draft`、`pending`、`sent`、`missing` 来自一个共享的摘要订阅（`useDraftIndex()`，窗口外也只订阅一次），每张卡按编号在内存里查，不每张各调一次远程；高度不随状态变；搬 `FeedbackToolCards.vue` 与它的场景。
- **测试**：`nb-agent-ui` 的按 id 解析与冲突；`agent/web` dom 测试：真实 `feedback_draft` 的调用画出 `node` 卡片，切开思维链，失败的调用画失败的样子，晚激活的贡献也出现；`architecture.test.ts`。

## S8 通知的前端部分

- `invite.ts` 同一套订阅事件发出邀请、草稿提醒、询问：`tone`、常驻、动作。**回告**：点动作、点关闭、被通知中心挤出三处都调 `noticeSettled(kind)`（`onClose` 只覆盖点关闭，另两处各自挂）；服务端据此交下一条。动作点了打开窗口对应的页（Spec 输出 18）。
- 测试：dom 测试（三处回告各一格）；`telemetry-notice.e2e.ts`、`feedback-surveys.e2e.ts` 照跑。

## S11 设置行与问题记录页

- `SurveySettingsPage.vue` 上方加 `IssueSettingRow`：`SettingsActionRow` 包 `SegmentedControl`（两个选项，没问过时都不选），前提不成立时选项不可用、原因写在行里；没有恢复默认与修改圆点（Spec 输出 8）。`SettingsActionRow` 的同名 `.md` 声明“不对应任何配置项”，要改成允许绑定一个设置项的三态值（没问过、自动发送、不发送）并同步文档；`SettingsRow` 缺关闭重置入口的库缺口按评审板 v4 的打算另开 Task，本片不用它。
- `IssuesTab.vue`：报告列表、全部清空（先确认）、页顶的发送设置与询问页（没问过时是选择，两个按钮写同一个设置）；前提不成立的原因。
- 测试：dom 测试管设置行没有重置、选项不可用的原因、询问页与设置页同步；`feedback-issues.e2e.ts`（子代理，验收 4）。
