---
标签: [state:local, state:inject]
验证入口: BotPanelShowcase
别名: ["副聊天标题栏", "Subchat Bar"]
---

# SubchatBar

Bot 副聊天消息区顶部的极轻上下文标题流（[`fidelity.md`](../../../../../../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t07-fidelity-bot-chat-delegates/fidelity.md) T11），仅在打开副聊天时由 `ConversationHost` 放进 `AgentConversationView` 的 `#stream-top` 插槽，主聊天不渲染。

## 布局与交互

- 位于消息区内容列最上方，高至少 `35px`，底有一道与正文列等宽的 `1px` `var(--divider)` 发丝线，绝非第二层工具条；切换主/副聊天时顶部面板头所有图标与按钮坐标零变化，高度变化只发生在消息区内。
- 宽窄屏统一与主内容列左对齐显示“所属 Bot 名（可点击回到主聊天） / 副聊天标题（`12.5px` / `600` 字重，超长省略）”，轻巧的“改名”按钮紧跟标题旁、悬停或聚焦时清晰显现。
- 点击“改名”原地切换为单行 `Input`（选中原名），`Enter` 或失焦提交，`Esc` 放弃并把焦点放回“改名”按钮；改名失败在栏下方轻显错误说明。

## 数据

属性 `view: SubchatBarView`；事件 `openMain`、`rename(title)`。

## 状态与动效

- 按钮背景与文字色按 `--motion-fast` / `--ease-layout` 过渡；减弱动效时关闭过渡。

## 隐藏通道理由

`state:local`：就地改名编辑态与输入草稿。`state:inject`：界面翻译端口（`useAgentPageText`）。
