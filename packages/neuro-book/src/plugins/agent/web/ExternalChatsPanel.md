---
标签: [state:local, state:inject, env:portal]
标题: 外部 Agent 的对话列表
---

# ExternalChatsPanel

“外部 Agent”视图里点标题弹出的对话列表：会话面板 [`AgentSessionPanel`](../../../../../nb-agent-ui/src/vue/AgentSessionPanel.md) 加上按引擎（Codex、Antigravity）过滤、改名的小浮层与删除的确认框。只列外部对话，每行带所属引擎的图标。

## 交互

- 选一场或新建：发 `opened`，下拉收起。改名、归档、按引擎过滤、删除不收下拉。
- 改名：小浮层贴在那一行下面，回车或“改名”确认；收起后焦点回到那一行。
- 删除：确认框里按这场对话的引擎写明找不回来、该程序自己历史里的那一份还在。在跑时删不掉，通知用户。

## 数据

```ts
type Props = {chats: ExternalChats};
type Emits = {opened: []};
```

没有插槽，不外露方法。

## 状态

加载、空、取不到都由 `AgentSessionPanel` 画。没看过的回复在标题前画一个点（出现与消失以 `--motion-fast` 淡入淡出）；正画着的那一场不画。

## 隐藏通道理由

- `state:inject`：翻译端口。
- `env:portal`：改名浮层与确认框传送到 `body`，经 nb-ui 的组件；目标不存在时的表现同它们。
