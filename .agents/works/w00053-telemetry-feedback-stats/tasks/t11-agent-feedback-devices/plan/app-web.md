# 应用窗口、卡片、设置页（S5、S6、S7、S8、S11）

调研（2026-12-10，Explore）：`feedback/web/plugin.ts`、`invite.ts`（`WORKBENCH_OVERLAYS_POINT` 贡献，id `nbook.feedback.survey`）、`dialog-host.ts`、`settings-page.ts`；帮助菜单项在 `projects/web/plugin.ts` 与 `workbench/web/titlebar/menu-items.ts`（`COMMANDS_POINT`、`WORKBENCH_TITLEBAR_MENU_POINT`）；Lab 草稿 `lab/web/drafts/w00053-t11/` 的 import 已核：`model.ts` 只依赖 `Environment` 类型，`FeedbackWindow.vue` 经 props 取状态、不 inject、不依赖原型的 store。

## S5 窗口

- **搬**：`FeedbackWindow.vue`（1788 行）搬到 `feedback/web/components/FeedbackWindow.vue` 并拆成：`FeedbackWindow.vue`（外壳与页签）、`ComposeStep.vue`（信笺）、`PreviewStep.vue`（清样）、`DraftsTab.vue`、`SentTab.vue`、`IssuesTab.vue`，每个组件一份同名 `.md`（先写 `.md`）。拆分的理由：一个文件 1788 行超出可读范围，且四页各有自己的状态；样式随组件走。
- **改**：数据来源从 props 里的原型 store 换成两个 composable（`useMessages()`、`useIssues()`）：先订阅 `messagesChanged` 再读 `messages()`，断开重连后重读；调用远程方法的结果决定界面（`stale` 显示冲突提示，`taken` 等）。`model.ts` 的纯函数（`validateDraft`、`countCodePoints`、字数阈值）搬到 `shared/messages.ts`，服务端也用同一份校验；原型专用的 `PrototypeSurvey*`、`StoreInspector`、`settings-bridge.ts` 不搬。
- **文案**：`copy.ts` 的中英文写进 `locales/zh-CN.json`、`en-US.json`（现有 `feedback` 命名空间；加键先查同名分组，见记忆“插件文案键的两个坑”），原型的 `copy.ts` 不搬。
- **入口**：`web/plugin.ts` 加 `COMMANDS_POINT`（`nbook.feedback.open`，进命令面板，不绑快捷键）与 `WORKBENCH_TITLEBAR_MENU_POINT`（group `help`、section `1_help`、order 3）；新的 overlay 贡献 `nbook.feedback.window`；打开时已有窗口就切页签与选中项。三个入口各落在哪一页见 Spec 输出 18。
- **属性**：`plan.md` 第 8 节的 `data-feedback-*`。
- **Lab**：`feedback/web/lab/fixtures.ts` 登记产品场景（窗口 12 个场景：空白、确认、草稿、已发送含正在发送、冲突、退回、满额、联网前提不成立、英文窄屏各一），夹具 `FeedbackWindowFixture.vue` 用真实组件加内存里的假远程；草稿区原型保留到本段合入后，由 S6 删去（评审板里的链接在 master 上仍可用：先确认评审板的 Lab 链接指向的组件名，必要时留着原型）。
- **测试**：dom 测试管页脚状态行的出错顺序、字数阈值、折叠原文、行内放弃确认、焦点回到第一个不合字段；`feedback-messages.e2e.ts`（子代理，验收 4）。

## S6 设置页改名与段 A 收口

- `settings-page.ts`：页声明 `FEEDBACK_SECTION` 的标题由“问卷”改“反馈”；页内 `SurveySettingsPage.vue` 上方留给发送设置一行（S11 才加）。
- 删除 Lab 草稿里已搬走的文件，或留作评审板的链接目标（见上）；`CHANGELOG` 的 `[Unreleased]` 加条目；晋升核对（Spec 输出逐条对测试）。

## S7 卡片与 `agent.toolCards`

- **贡献点**：`agent/shared/points.ts` 加 `toolCardsPoint`（实现必填、`idPrefix: "plugin"`、只收内置插件、只接受浏览器入口，声明 `{tool, presentation: "node"|"line"}`，`tool` 必须是贡献插件自己的工具 id）；`agent/web/plugin.ts` 把收到的贡献并进 `baseContributions`，按工具 id 认（`nb-agent-ui` 现在按视图名认：`ToolRendererBase.toolNames` 与 `toolNamePrefix`，冲突检查在 `registry.ts`；对话里的每次调用要带着工具 id，实施第一步核对它现在是否带）。`subagent-renderers.ts` 的登记写法是参照。
- **卡片**：`FeedbackDraftCard.vue`（`node`：标题、正文前两行、“审阅”；状态 `draft`、`pending`、`sent`、`missing` 由卡片按草稿编号问远程；高度不随状态变）、`ReportIssueLine.vue`（`line`：“向开发者报告了一个问题”，展开看工具与脱敏后的简述）；搬 `FeedbackToolCards.vue` 与它的场景。
- **测试**：`nb-agent-ui` 的登记冲突与未登记工具的缺省画法；`agent/web` dom 测试：真实 `feedback_draft` 的调用画出 `node` 卡片，切开思维链，失败的调用画失败的样子（风险 3 的兜底）；`architecture.test.ts` 的依赖方向。

## S11 设置行与问题记录页

- `SurveySettingsPage.vue` 上方加 `IssueSettingRow`：用 `SettingsActionRow` 包 `SegmentedControl`（两个选项，没问过时都不选），前提不成立时选项不可用、原因写在行里；**没有恢复默认与修改圆点**（Spec 输出 8）。`SettingsRow` 缺关闭重置入口（评审板 v4 的库缺口），本片用 `SettingsActionRow`，需要时另开 Task 给 `SettingsRow` 加属性。
- `IssuesTab.vue`：报告列表、全部清空（先确认）、页顶的发送设置与询问页（`unasked` 时是选择，两个按钮写同一个设置）；前提不成立的原因。
- 询问通知与草稿提醒由 `invite.ts` 同一套订阅事件发出：`tone`、常驻、动作；动作点了打开窗口对应的页。
- 测试：dom 测试管设置行没有重置、选项不可用的原因、询问页与设置页同步；`feedback-issues.e2e.ts`（子代理，验收 4）。
