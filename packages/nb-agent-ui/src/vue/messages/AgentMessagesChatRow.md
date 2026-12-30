---
标签: [state:inject, env:portal]
别名: ["名单里的对话行", "Messages chat row"]
---

# AgentMessagesChatRow

`AgentMessagesList` 里一场不归任何联系人的对话（docs/specs/agent/external-sessions.md“旧的外部对话”）：和联系人混排，行高、头像格与时间列都对齐。

## 布局与交互

- 画成 [`AgentSessionRow`](../AgentSessionRow.md)：引擎的图标是徽章，标题与时间；今天的第二行写来源（引擎的名字），在跑另写“运行中”，更早的只有一行。等批准的整行亮起，不写字。没有标题写“未命名会话”。
- 有没看过的回复时徽章左边固定的一格里一个点（`data-row-unread`），读屏读“有没看过的回复”。
- 点行发 `session.select`；当前开着的行是微微抬起的一张纸，写 `aria-current`。
- 行尾“更多”（`data-messages-chat-more`）悬停、聚焦或菜单开着时露出，时间让位，触屏上一直露着。菜单是改名、归档，`deletable` 时加“删除…”；组件只发动作，改名的小窗与删除的确认归宿主。

## 数据

```ts
type AgentMessagesChatRowProps = {
    chat: MessagesLooseChat;
    selected?: boolean;
    now: number;
    locale?: AgentLocale;
};
type AgentMessagesChatRowEmits = {
    /** `session.select`、`session.rename`、`session.archive`、`session.delete`。 */
    (e: "action", action: AgentViewAction): void;
};
```

行的按钮带 `data-session="<对话 id>"`，宿主据此把改名的小窗贴在它上面。

## 状态

未读的点出现与消失、“更多”与时间交替都淡入淡出（`--motion-fast`），减少动效时直接换。

## 不支持

- 不置顶、不展开：下面没有别的聊天。

## 隐藏通道理由

`state:inject`：翻译端口（`provideAgentText`）。`env:portal`：“更多”的菜单（nb-ui `DropdownMenu`）渲染到 `body`。
