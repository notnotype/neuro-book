# 融合清单代码与合同依据（`flow-fusion-evidence.md`）

配套文档：[flow-fusion.md](flow-fusion.md)。本文记录真机代码核对依据、并行分支快照、后端缺口盘点与后续同步修改的规格/测试清单，供实装者与审查者查阅。

## 核对快照

- 主线代码基线：`notnotype/w74-t03-fusion` / `master`（`22d57a54dd`）
- 评审定稿：主仓 `.agents/works/w00074-external-agent-sessions/tasks/t03-external-in-main-chat/artifacts/r6-review/m.html`（`index.html` 对应 `r6-flow` 与 `r6-external`，2026-12-28 开发者答 `ok`；`r6-think` 另由动效任务基于墨色波纹与星空主题推进）
- 任务输入文档：同目录 `README.md`、`features.md`、`research.md`，格式参照 `.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t05-workbench-shell-slot-slimming/right-fusion.md`（其中“开发者已定的”第 2 条已于 2026-12-28 确认旧外部对话的过渡折叠组与合并退场路径，故直接沿用不再重问）与 `.agents/skills/design-review/fidelity.md` 的“融合清单”一节
- 只读并行分支 1：`w76-t14-polish`（`f32e50b146`，99 files changed，“服务商与模型”设置页返工收尾）
- 只读并行分支 2：`w74-t02-agy-writing`（`009a8a7f5e`，34 files changed，Antigravity 写作模式已完成待合入）

---

## 一、选模型浮层与思考档现状核对

- **核心组件**：
  - `packages/nb-agent-ui/src/vue/composer/AgentRoleModelPicker.vue` 与 `AgentRoleModelPicker.md`
  - `packages/nb-agent-ui/src/vue/composer/AgentConversationComposer.vue`（输入框工具栏、`/model` 斜杠命令路由至 `rolePickerRef.openPicker(argsText)`、发图门禁 `sendBlockedReason`）
  - `packages/nb-agent-ui/src/composer-effort.ts` 与 `packages/nb-agent-ui/src/types.ts`（`ComposerEffortView`、`ComposerRoleView`、`ComposerModelView`、`ComposerGroupView`）
- **数据装配**：
  - `packages/neuro-book/src/plugins/agent/web/model-options.ts`（`providerIconRef`、`modelGroups`、`modelOptions`、`roleOptions`）
  - `packages/neuro-book/src/plugins/agent/web/session-host.ts`（`effortViewFor`、`followOf`、`model.set`、`thinking.set`、`thinking.reset`、`modelGapMessage`）
  - `packages/nb-models/src/contract/shapes.ts`（`SnapshotRoleSchema` 已含 `description` 字段；`ModelRowSchema` 含 `contextWindow`、`vision`、`reasoning`、`efforts`、`thinking`、`price`，**尚无 `starred` / 常用标星、最近用过记录与模型短脾气 `note` 字段**）
  - `packages/neuro-book/src/plugins/models/locales/zh-CN.json`（内置角色 `tiny`、`fast`、`main`、`deep`、`compaction` 已有中文 `description`；`roleOptions` 与 `ComposerRoleView` 目前未透传 `description`）
- **真机已验证关键机制（融合时必须保留）**：
  - 思考档状态机：`effortView.kind`（`none` / `fixed` / `levels`）、`canOff`（`off === "disable"` 区分能真关闭与最低档）、`verified`（未验证梯级问号提示）、`source`（`session` / `role` / `model` / `null`）、`follow`（回退目标）。
  - 防抖与防回跳：`THINKING_SETTLE_MS = 200`、`THINKING_RELEASE_MS = 1500`、`flushPending()`（换角色/模型或卸载前冲刷）、`cancelPending()`（点还原时取消在途）、重选跟随档钉成明确选择。
  - 键盘与滚动：`navigables()` 串联搜索框、组头、行与“显示全部”；清空搜索时焦点兜底回 `lastGroup` 组头；切模型库页调用 `revealCurrentModel()`；`Esc` 关浮层焦点回 `triggerRef`；`onFocusOut` 在 `Tab` 走出传送到 `body` 的面板时关闭；`AnchoredPopover` 自动翻转防溢出。
  - 图标解析：`AgentIcon` + `providerIconRef` 支持内置键、用户上传图 URL 与首字母回退。
  - 大组折起：`BIG_GROUP = 30`、`WINDOW_ROWS = 10`（融合后按稿子收紧大组默认显示数并保留“展开全部”）。
- **外部模型在现有代码里的位置**：
  - 独立于 `AgentRoleModelPicker`，位于 `packages/neuro-book/src/plugins/agent/web/external-chats.ts`（喂给无角色的 `AgentModelPicker.vue`，仅有 `id`、`name`、`supportsImages` 与 `efforts`）。
  - `packages/neuro-book/src/plugins/agent/shared/external-chats.ts` 的 `CodexModelSchema` 仅含 `id`、`name`、`efforts`、`defaultEffort`、`isDefault`、`supportsImages`，**无 `contextWindow`、`price`、`enabled`、`starred`、`note`**。

---

## 二、聊到一半换模型与 Bot 接入外部 Agent 现状核对

- **内置会话与 `nb-harness`**：
  - `packages/nb-harness/src/kernel/session/agent-host.ts`、`packages/nb-harness/src/kernel/session/session.ts`：当前仅支持 `create` / `open` / `close` / `fork` / `compact` 等接口，**尚无从外部对话受控导入历史消息、附件与工具卡的入口**。
  - `packages/nb-harness/src/kernel/api/host.ts` 与 `compaction/compact.ts`：压缩仅在运行状态报 `phase: "compacting"`，无细分阶段进度事件。
  - `packages/neuro-book/src/plugins/agent/web/session-host.ts`：`model.set` 仅在内置会话内调用 `changeSettings({model})`；无跨边迁移与切换痕迹事件。
- **外部会话后端**：
  - `packages/neuro-book/src/plugins/agent/backend/external-chats/chats.ts`、`codex.ts`、`antigravity.ts`、`antigravity-driver.ts`、`driver.ts`、`store.ts`、`media.ts`。
  - 当前 `ExternalChats`（`chats.ts`）按单场外部对话存 `agent/external-chats/<id>/`（`header.json`、`events.jsonl`、`media/`），支持单引擎内 `configure({chat, pick})` 改模型与思考等级（下一轮生效），**不支持跨引擎迁移、不支持导入/注入历史摘要、不支持绑定 Bot 归属**。
  - `packages/neuro-book/src/plugins/agent/backend/external/sessions.ts`：外部会话固定用 `EXTERNAL_PROFILE = "nbook.agent.external"`，`owner` 固定为 `{plugin: "nbook.agent", id: session}`，因此目前**不持有 Bot 的 `owner`，也无法访问 `bot://` 人设与记忆根**。
- **Bot 人设与记忆机制**：
  - `packages/neuro-book/src/plugins/bots/backend/profile.ts`（星璃岗位 `nbook.bots.companion`，人设与记忆经槽位注入）、`packages/neuro-book/src/plugins/bots/backend/memory.ts`（`RESIDENT_LIMIT = 32 KiB`、`LABELS_LIMIT = 8 KiB`，读取 `bots://<botId>/persona.md` 与 `memory/` 常驻片段）。
  - `packages/neuro-book/src/plugins/agent/backend/external-chats/codex.ts` 的 `threadParams` 经 `developerInstructions` 注入系统说明，并强制 `thread/memoryMode/set` 为 `disabled`（外部记忆隔离）。
  - `packages/neuro-book/src/plugins/agent/backend/external-chats/antigravity.ts` 的 `acpSessionParams` 经 `systemPrompt` / `_meta.antigravity.systemPrompt.append` 注入系统说明。
  - 据此可经官方系统说明参数注入 Bot 人设与常驻记忆快照，并扩展该场外部对话的 MCP 凭据与会话归属以开放对应 `bot://` 工具读写。
- **前端未读与待审批现状**：
  - `packages/neuro-book/src/plugins/agent/web/activity.ts`（`nbook.agent.activity` 状态栏条目）只订阅 `agentSessionsContract.events.activityChanged`（仅内置会话）。
  - `packages/neuro-book/src/plugins/agent/web/external-chats.ts` 与 `plugin.ts`（`EXTERNAL_CHATS_VIEW`）单独算 `externalChats.unread` 角标；`ExternalApprovals.vue` 在未查看该外部对话时弹出页面底部浮卡。

---

## 三、没接模型与用不了现状核对

- **“还没有模型”判定**：
  - `packages/neuro-book/src/plugins/agent/web/model-gate.ts` 的 `hasModelOf` 只检查 `modelsSnapshot`（`needsModel`）与 `profileSettings` 的 `model`，**完全未检查 Codex / Antigravity 是否已登录可用**，导致仅登录外部 Agent 时仍进空门。
- **4 个出现位置核对**：
  - IDE 右栏：`packages/neuro-book/src/plugins/agent/web/MessagesHost.vue`（经 `ContactCover.vue` 渲染 `ModelDoor.vue` 与 `ConnectPanel.vue`，区分星璃立绘与其它 Bot 头像）。
  - 写作景浮窗：`packages/neuro-book/src/plugins/agent/web/components/WritingCompanion.vue`（已接 `ContactCover` + `ModelDoor` + `ConnectPanel`）。
  - 书房案头：`packages/neuro-book/src/plugins/agent/web/components/DeskCompanion.vue`（已接 `ContactCover` + `ModelDoor` + `ConnectPanel`）。
  - **编辑区整页对话（缺陷已核实）**：`packages/neuro-book/src/plugins/agent/web/plugin.ts` 第 1364 行 `if (position === "page" || props.context === null) return focusable(position, h(ConversationHost, ...))`，未包 `ContactCover` / `ModelDoor`；结果同时触发 `AgentWelcome.vue`（`blocked.actions` 渲染“添加服务商”）与 `AgentConversationComposer.vue` 的 `AgentNoticeCard.vue`（再渲染一个“添加服务商”），正是 `README.md` 记录的双按钮真机问题。
- **接上模型面板**：
  - `packages/neuro-book/src/plugins/models/web/components/connect/ConnectPanel.vue`、`PickProvider.vue`、`AllProviders.vue`、`ProviderKeyForm.vue`、`ConnectFailureNote.vue`、`ModelQuestions.vue`，规格见 `docs/specs/models/connect.md`。
  - `AllProviders.vue` 目前“别的接法”顶上有 `LOCAL_TARGET`（本机模型）、`RELAY_TARGET`（中转站）、`CHATGPT_TARGET`（对话旁 `chatgpt` 为 `null` 停用写“还没做好”），**不含 Codex / Antigravity**。
- **故障提示现状**：
  - `packages/neuro-book/src/plugins/agent/web/model-notice.ts` + `packages/nb-agent-ui/src/vue/composer/AgentNoticeCard.vue`：仅处理解析失败（`no-model`、`role-unbound`、`no-credentials`、`unknown-model`），在输入框上方画悬浮提示卡，同时 `AgentConversationComposer.vue` 在 `availability.status !== "ready"` 时将编辑器设为 `readonly`（`const readonly = computed(() => props.ctx.availability.status !== "ready" || !props.ctx.interaction.canSend)`）。
  - 外部对话失败码见 `packages/neuro-book/src/plugins/agent/shared/external-chats.ts`（13 个码，含 `not-installed`、`invalid-path`、`not-logged-in`、`usage-limit`、`model-unavailable`、`tools-unavailable`、`memory-not-isolated`、`thread-gone`、`network`、`start-failed`、`failed`、`image-unsupported`、`project-unavailable`）。
  - 内置发话后的 401 / 额度用完等运行期失败目前走 `transcript` 错误消息与 `resume: "error-fix" | "error-wait"`，尚未收进输入框内嵌眉区，也没有“一键借笔”备选模型推荐。

---

## 四、设置里的“外部 Agent”页现状核对

当前 `place: "external"`（注册见 `packages/neuro-book/src/plugins/settings/shared/sections.ts`）由两家插件线性堆叠 5 个分区：

1. **`order: 0` · `LOCAL_SERVICE_SECTION`**（`packages/neuro-book/src/plugins/mcp-server/web/plugin.ts` → `LocalServicePage.vue`）：当前服务形态（桌面/命令行/服务/开发）、地址/端口、PID、运行时长、状态根标签、`portShifted` 顺延警告、桌面版 `adoptServer` 接管外置服务、`restartCurrent`（含 `safe-mode`/`notSupervised` 禁用说明）、`stopCurrent`（外置或浏览器时）、`others` 其它实例列表（含版本差异、`openInstanceUrl` 打开页面、`stopInstance`）、以及带运行中任务清单的 `AlertDialog` 二次确认。
2. **`order: 2` · `EXTERNAL_SECTION`**（`packages/neuro-book/src/plugins/agent/shared/settings.ts` → `ExternalAccessPage.vue`）：`externalCalls` 总开关、`externalApprovalMode`（`yolo` / `ask` 两档，兼容旧值 `allow-writes` 显示为 `ask`）、以及仅桌面版显示的 `closeLastWindow` 与（当 `showTerminalCommand` 为真时）`terminalCommand`。
3. **`order: 5` · `CODEX_SECTION`** 与 **`order: 6` · `ANTIGRAVITY_SECTION`**（`packages/neuro-book/src/plugins/agent/web/components/CodexPage.vue` + `CodexUsage.vue`）：状态徽章、官方安装说明按钮（`not-installed` 时）、“重新检查”（`overview({reconnect: true})`）、账号与套餐（支持 `chatgpt` / `google` / `gcp` / `api-key` / `other`）、路径设置（`codexPath` / `antigravityPath`）、新对话默认模型与思考等级下拉（`codexModel` / `codexEffort` / `antigravityModel` / `antigravityEffort`）、以及 `CodexUsage.vue` 额度进度条。
4. **`order: 20` · `MCP_SERVER_SECTION`**（`packages/neuro-book/src/plugins/mcp-server/web/components/McpServerPage.vue`）：选作品（含加载失败态）、连接方式（`SegmentedControl` 切 `address` / `command`，`defaultStateRoot` 为假时按需调用 `loadCommandTarget` 附带 `--state-root`，取不到绝不渲染裸命令；带 `portShifted` 与 `serviceLabel` 说明）、Codex / Antigravity / Claude Code 配置与定宽防跳宽复制按钮（含复制失败提示）。

**核出的关键差异与冲突**：
- **权限与审批冲突**：`docs/specs/agent/permissions.md` 输出 22 与输出 31（2026-12-25 开发者定）已全站取消 4 档审批与独立的“动手前先问”设置页，界面统一只留两档（`yolo`“都放手” / `ask`“执行前先问”），且外部审批只有全局 `nbook.agent/externalApprovalMode`；用户层 `nbook.agent/permissionRules` 全站共用一份（目前在“高级 → 其它”编辑），且只作用于 NeuroBook 工具，不管外部程序原生 shell/文件工具（`docs/specs/agent/external-sessions.md` 目标与非目标）。
- **额度数据结构**：`packages/neuro-book/src/plugins/agent/backend/external-chats/codex.ts`（`usageOf` 经 `account/rateLimits/read`）返回主限额 + `rateLimitsByLimitId` 按模型子限额；`antigravity.ts`（`acpUsageOf` 经 `agy usage --json`）返回多个模型组（`groups`）各自的 5 小时与每周额度桶；`codex-usage-text.ts` 按真实 `minutes` 命名窗口；`CodexUsage.vue` 处理 `state: "ready" | "none" | "failed"` 与 `api-key` / `gcp` 无套餐说明。
- **轻量探测与进程启动**：`process.ts` 的 `locateExecutable` 可纯文件系统查安装与路径；`antigravity-driver.ts` 的 `agy login --status`、`agy usage --json` 为短命令（`runCliCommand`）；但现有 `prepare()` 与 `overview()` 在 Codex 与 Antigravity 侧都会拉起长驻 `codex app-server` / `agy acp` 进程来取 `account` 与 `catalog`（空闲 10 分钟关闭），尚无不启重进程的轻量检测与持久化模型清单缓存。
- **登录/登出能力**：现有 `externalChatsContract` 无登录/登出 RPC，`docs/specs/agent/external-sessions.md` 目标与非目标写有“不替用户安装或登录外部程序，不读、不存它的登录凭据文件”。
- **缺口配置项**：无每家外部 Agent 的启用/停用开关、无逐模型启用开关/标星/默认思考档配置、无本地清单缓存及上次拉取时间落盘。

---

## 五、底部状态栏现状核对

- **组件与贡献点**：
  - `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchStatusBar.vue`
  - `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchItemStrip.vue`
  - `packages/neuro-book/src/plugins/workbench/shared/items.ts`（`WORKBENCH_STATUSBAR_ITEMS_POINT`）
  - `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchShell.vue`（第 1579 行挂载 `WorkbenchStatusBar`）
- **现状核实**：
  - 右侧结构依次为：`WorkbenchItemStrip`（`rightItems`，仅支持文本 + 12px 图标 + `Tooltip` 或点击执行命令，**不支持进度条与点击展开交互弹层**）→ 按需显示的 `localService` 胶囊（内置 `AnchoredPopover` 弹层）→ 通知铃铛与未读红点 → 底栏显隐按钮。
  - 当前外部 Agent 额度入口在 `packages/neuro-book/src/plugins/agent/web/plugin.ts` 第 1538 行的 `usageButton`（挂在独立 `EXTERNAL_CHATS_VIEW` 输入框工具栏 `after-add`，弹 `CodexUsagePopover.vue`），底部状态栏没有任何额度入口。
  - 因此把额度迁到状态栏右侧时，需参照 `localService` 在 `WorkbenchStatusBar` 增加带迷你进度条与 `AnchoredPopover` 的右侧额度位（或扩展状态栏自定义弹出项能力），并移除输入框上的 `usageButton`。

---

## 六、两处只读并行分支的精确核对与先后关系

### 1. `w76-t14-polish`（提交 `f32e50b146`，只读核查）

- **已做好的可复用底座**：
  - `packages/neuro-book/src/ui/settings/page-chrome.ts` 新增 `SettingsSubViewChannel` / `SettingsSubViewItem`；
  - `packages/neuro-book/src/plugins/settings/web/components/SettingsWindow.vue` 已在 `place === "models"` 上实现 `data-fill` 布局与 `Teleport` 托管左栏常驻子视图（`subViewTarget`）；
  - `packages/neuro-book/src/plugins/models/web/components/ProviderRail.vue`（180px 透明底、36px 行高、暖白纸片选中态、≤ 740px 自动收成顶部 `Select`）、`ModelRow.vue`（38px 行高、零行间横线、短 ID 自适应）、`ModelsFilterPopover.vue`、`ProviderConnection.vue` 等已成套落地。
- **需注意的文案冲突**：
  - `w76-t14-polish` 修改了 `packages/nb-agent-ui/src/locales/zh-CN.ts` 第 220–235 行，把选择器第一页标签 `composer.model.roles` 从 `"角色"` 改为 `"默认模型"`，把 `unbound` 改为 `"没选模型"`，`specialist` 改为 `"专门的活"`。
  - 本任务定稿与不变原则要求选择器第一页固定叫 `"按角色"`、第二页叫 `"全部模型"`；实装第 1 批时需将 `composer.model.roles` / `composer.model.models` 统一为 `"按角色"` / `"全部模型"`（设置页标题“默认模型”不受影响）。
- **先后关系**：第 3 批“外部 Agent”三栏设置页排在 `w76-t14-polish` 合入之后，将 `SettingsWindow.vue` 里写死给 `place === "models"` 的 `subView` 通道泛化支持 `place === "external"`，复刻一致的视觉与响应式断点。

### 2. `w74-t02-agy-writing`（提交 `009a8a7f5e`，只读核查）

- **已做好的改动**：
  - 在 `packages/neuro-book/src/plugins/agent/shared/external-chats.ts` 新增 `AntigravityMode`（`"writing"` 默认 / `"developer"`）、`writing-role-unavailable` 失败码，并在 `prepare` / `overview` / `create` / `ChatItem` 加上 `mode` 字段；
  - 在 `packages/neuro-book/src/plugins/agent/backend/external-chats/antigravity-driver.ts` 与 `writing-role.ts` 实现了单进程空闲替换的 `neurobook-writer` 托管角色（屏蔽 Antigravity 默认编程身份与自带工具，仅保留 NeuroBook MCP 工具并注入 `AGENTS.md`），最新提交 `009a8a7f5e` 已化简为单进程空闲替换；
  - 在 `ExternalChatsHost.vue` 新对话顶上增加了模式分段切换，在 `codex-status.ts` 加了 `prepare({force})` 与 `sync()` 防并发竞态。
- **核心冲突与先后关系**：
  - 其核心设计（默认关掉 Antigravity 自带工具、界面露模式切换）与本任务 `README.md` 不变原则（“不做写作模式；外部 Agent 自带的工具留着，界面不提”）正面冲突，已列入 `flow-fusion.md` 问题 1 请开发者决策。
  - 因 `w74-t02-agy-writing` 大幅改写了 `antigravity-driver.ts`（706 行）、`chats.ts`（406 行）与 `codex-status.ts`，本任务第 4、5 批涉及外部会话驱动与编排层的后端开发必须等 `w74-t02-agy-writing` 合入（或明确放弃）之后再动工，避免重度合并冲突。

---

## 七、后续实施需同步更新的规格、提案与测试清单

- **需修订的规格与提案**：
  - `docs/specs/agent/external-sessions.md`：更新“目标与非目标”（取消“不与内置会话混放”“不出现在内置模型清单”“不接入 Bot”）、输出 6、19、20、22、23、24，新增轻量检测、模型清单缓存、跨边交接、Bot 归属与状态栏额度合同；若问题 3 选 A，修订“不替用户登录外部程序”条款。
  - `docs/specs/agent/conversation.md`：更新输出 42（提示卡改停笔借笔眉区）、输出 79（整页对话补齐第一屏、外部 Agent 纳入“已有模型”判定）、跨边切换痕迹与能力裁切。
  - `docs/specs/models/connect.md`：更新输出 3（“别的接法”加入外部 Agent 分组、对话旁 ChatGPT 账号登录解禁）。
  - `docs/specs/agent/permissions.md`：若问题 2 选 A，更新输出 22/31 补齐“已放行规则”可视化撤回入口说明；若选 B/C 则按决定同步修订。
  - `docs/specs/ui/workbench-shell.md`：补底部状态栏右侧外部 Agent 额度位与弹层合同。
  - `docs/proposals/dialogue-os-and-custom-scenes.md`：修订 7.2 节中“外部 Agent 双视图舞台切换”写法，与主对话融合对齐。
- **受影响的主要 e2e 与组件测试（各批实施时同步调整）**：
  - `packages/nb-agent-ui/src/vue/composer/AgentConversationComposer.dom.test.ts`（模型选择器与思考档交互）
  - `packages/neuro-book/src/plugins/agent/web/components/CodexPage.dom.test.ts`、`ExternalAccessPage.dom.test.ts`、`ContactCover.dom.test.ts`、`WritingCompanion.dom.test.ts`、`DeskCompanion.dom.test.ts`、`packages/neuro-book/src/plugins/mcp-server/web/components/LocalServicePage.dom.test.ts`、`McpServerPage.dom.test.ts`
  - `packages/neuro-book/e2e/no-model.e2e.ts`、`packages/neuro-book/e2e/external-chats.e2e.ts`、`packages/neuro-book/e2e/agent-conversation.e2e.ts`、`packages/neuro-book/e2e/models.e2e.ts`
