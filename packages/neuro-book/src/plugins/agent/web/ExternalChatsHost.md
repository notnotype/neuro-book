---
标签: [state:local, state:inject, env:global]
标题: 外部 Agent 视图
别名: ["外部对话", "外部 Agent", "Codex", "Antigravity", "External agents"]
---

# ExternalChatsHost

右栏的“外部 Agent”视图（[`agent/external-sessions.md`](../../../../../../docs/specs/agent/external-sessions.md)）：和电脑上装好的官方 Codex 或 Antigravity（ACP）说话，读写作品走 NeuroBook 的工具与审批。画法就是内置对话的 [`AgentConversationView`](../../../../../nb-agent-ui/src/vue/AgentConversationView.md)，数据是另一份：不列内置会话，内置的会话列表里也没有它。列表、记录与动作都在插件级的 `external-chats.ts`，视图卸载再挂上还在原处。

## 布局

- 对话的头接管面板头的标题区：左边“新建”，中间当前引擎图标与标题，点标题弹出 [`ExternalChatsPanel`](ExternalChatsPanel.md)。面板头不给位置时（浮动窗、标签条）头画在内容顶上。
- 没有开着对话时是第一屏：写当前所选引擎的名字、最近三场、打开了作品时另有三条开场指令；输入框上方是一行等宽的引擎分段切换（`Codex` / `Antigravity`），选中已有对话后收起。
- 审批替换输入框的位置，画着改前改后；这场对话画着时，页面底部的审批卡不再出它的事项。

## 交互

- 新建只是回到第一屏并把焦点放进输入框；新对话里用输入框上方的分段控件切换引擎，发出第一句才按所选引擎建对话并绑窗口打开的作品。
- 输入框右边是当前引擎的模型下拉，里面有所选模型的思考等级，不支持的没有这一项，末项打开设置里对应引擎的那一段；左边是 `+`（添加图片）与额度按钮（打开 [`CodexUsagePopover`](components/CodexUsagePopover.md)）。换模型与思考等级从下一轮起用，在跑时也能换。支持粘贴、拖入与选择 PNG/JPEG/GIF/WebP 图片（单张不超过 25 MB，单次最多 8 张），所选引擎或模型不支持看图时挡住发送并提示原因，图文草稿与模型切换保持可用；没有模式与非图片附件，`@`、`$`、`/` 原样发给外部程序；在跑时不能再发，可以停。
- 当前引擎用不了时输入框上方是提示卡：没找到程序时有重试、安装说明、填写程序位置，别的按失败原因给重试与位置入口；新对话下输入框上方的引擎切换照常可点，能切去另一个引擎。视图每次重新画出来或切换引擎，没成过的会再问一次。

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

## 状态

新对话与已有对话切换时，输入框上方的引擎分段切换随之出现或收起；分段滑块位移消费 `SegmentedControl` 内置的 `--motion-*` 令牌。

## 隐藏通道理由

- `state:inject`：经 `useAgentPageText()` 取宿主注入的翻译端口。
- `env:global`：听 `document` 的 `visibilitychange`。页面切到后台时答完的回复算没看过，这件事只有页面知道；卸载时取消。
