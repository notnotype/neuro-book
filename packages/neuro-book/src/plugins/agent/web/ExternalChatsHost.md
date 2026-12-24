---
标签: [state:local, env:global]
标题: Codex 视图
别名: ["外部对话", "Codex", "External chats"]
---

# ExternalChatsHost

右栏的“Codex”视图（[`agent/external-sessions.md`](../../../../../../docs/specs/agent/external-sessions.md)）：和电脑上装好的 Codex 说话，读写作品走 NeuroBook 的工具与审批。画法就是内置对话的 [`AgentConversationView`](../../../../../nb-agent-ui/src/vue/AgentConversationView.md)，数据是另一份：不列内置会话，内置的会话列表里也没有它。列表、记录与动作都在插件级的 `external-chats.ts`，视图卸载再挂上还在原处。

## 布局

- 对话的头接管面板头的标题区：左边“新建”，中间图标与标题，点标题弹出 [`ExternalChatsPanel`](ExternalChatsPanel.md)。面板头不给位置时（浮动窗、标签条）头画在内容顶上。
- 没有开着对话时是第一屏：最近三场、打开了作品时另有三条开场指令。
- 审批替换输入框的位置，画着改前改后；这场对话画着时，页面底部的审批卡不再出它的事项。

## 交互

- 新建只是回到第一屏并把焦点放进输入框；发出第一句才建对话，绑窗口打开的作品。
- 输入框右边是模型下拉，里面有所选模型的思考等级，不支持的没有这一项，末项打开设置里的 Codex 一段；左边是额度按钮，打开 [`CodexUsagePopover`](components/CodexUsagePopover.md)。换了从下一轮起用，在跑时也能换。没有模式、附件，`@`、`$`、`/` 原样发给 Codex；在跑时不能再发，可以停。
- 用不了时输入框上方是提示卡：没找到 Codex 时有重试、安装说明、填写程序位置，别的只有重试。视图每次重新画出来，没成过的会再问一次。

## 数据

```ts
type Props = {
    /** 工作台给的视图上下文：看不看得见、标题区。 */
    context: ViewContext;
    chats: ExternalChats;
    registry: AgentViewRegistry;
    renderers: AgentViewRenderers;
    services: AgentConversationServices;
};
```

没有事件、插槽，不外露方法。

## 隐藏通道理由

- `env:global`：听 `document` 的 `visibilitychange`。页面切到后台时答完的回复算没看过，这件事只有页面知道；卸载时取消。
