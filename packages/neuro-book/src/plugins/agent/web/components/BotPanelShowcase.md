---
标签: [state:local, state:inject]
别名: ["Bot 面板展示台", "Bot 面板整体画布"]
---

# BotPanelShowcase

完整 Bot 面板整体大画布验收视图：把左侧三层可展开 Bot 名单（`AgentMessagesList`）、面板头 `星璃 | 聊天 / 委托单 / 记忆与文件`（`BotFaceSwitch`）、中间真实对话流与 3 路派活批活条（`AgentConversationView` + `SubagentBatchCard`）、副聊天 35px 极轻标题流（`SubchatBar`）、委托单（`AgentDelegates`）、记忆与文件页（`BotFilesPane`）、底部派活汇总条（`AgentWorkTray`）与停靠展开态批准卡 / 提问卡（`AgentDock` + `AgentApprovalWizard` / `AgentQuestionWizard`）装进同一块整屏画布里，全部采用真实产品组件而非模拟静图，供 Component Lab 与 `nbdev` 直嵌评审板整块验收。

## 布局

采用 `fill` 画布模式（默认嵌入高度 `800px`），整体左右分栏：左侧 268px 暖底三层名单（宽于 760px 展开，窄容器自动收起或经开关折叠），右侧独立圆角白纸面板（`--panel-surface`、`--radius-panel: 16px`），与主应用 Agent 景一致。

## 场景与交互

支持 7 个入口场景，且挂上后全部交互均为真实可点：

1. `approval`：完整 Bot 面板 + 底部展开态长文修改批准卡（《第42章_残炉.md》多段清样对比，可测舒展滚动高度、行内/两栏无底槽切换、拒绝理由输入、收起回一行汇总条再展开、以及批准/拒绝动作）。
2. `approval-third-party`：完整 Bot 面板 + 第三方插件工具批准卡（`mcp__github__find` 常显插件来源与完整工具 ID、参数不折叠、永久授权写明完整工具名）。
3. `question`：完整 Bot 面板 + 底部展开态提问卡（4 个完整大块选项、数字键 1–4 快捷选择、二次点击取消选中、填“其他”自动清空预设项）。
4. `running`：完整 Bot 面板 + 3 路派活批活条与底部“2 件在做”汇总条。
5. `files`：面板头切至“记忆与文件”。页面是真机的 `BotFilesPane` 与 `createBotFiles`，只有磁盘换成内存（`showcase-files.ts`，照文件服务的合同：带基线的条件写、写完推变化）：能检索、开抽页、就地改、保存后目录的摘要与时间跟着变。
6. `files-empty`：同上，这位 Bot 还没有共享记忆。
7. `subchat`：完整 Bot 面板 + 副聊天“第二卷时间线核对”，消息区最顶部展示 35px 极轻上下文条，支持就地改名与点 Bot 名回主聊天，切换时面板头按钮零像素位移。

输入框是 `AgentConversationComposer` 的全部能力：模式、审批、模型角色与思考档、上下文圆环、附件、`@` 引用、`$` Skill、`/` 命令、停止、插话与排队（`showcase-conversation.ts` 扮演宿主）。这里没有模型：发出去后停在“正在思考”，不编回复。头的右端切换分轮与原始两种视图。

左侧名单支持展开/收起三层、搜索过滤 Bot 与聊天标题、切换主聊天与副聊天；面板头支持实时在“聊天 / 委托单 / 记忆与文件”之间切换。

## 数据

属性 `scene`（场景标识，缺省 `"approval"`）、`renderers?`（可选的 Markdown / 提示词编辑器渲染器端口）。

## 隐藏通道理由

`state:local`：组件内持有演示用对话消息、展开态、当前页签与审批/提问状态，仅用于交互式整屏验收。`state:inject`：翻译端口（`useText` / `useAgentPageText`），由 Lab 夹具注入。
