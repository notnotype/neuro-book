---
标签: [state:inject, env:portal]
别名: ["名单里的对话行", "Messages chat row"]
---

# AgentMessagesChatRow

`AgentMessagesList` 里一场不归任何联系人的对话（docs/specs/agent/external-sessions.md“旧的外部对话”）：和联系人混排，行高、头像格与时间列都对齐。

## 布局与交互

- 头像的位置是一枚 18px 的引擎图标（34px 的格子，不描边、不填色）；首行是标题与时间，第二行平时写来源（引擎的名字），在跑写“运行中”，等批准写“等你处理”（警示色）。没有标题写“未命名会话”。
- 有没看过的回复时第二行右端一个强调色的点，读屏读“有没看过的回复”。
- 点行发 `session.select`；当前开着的行底色凸显、写 `aria-current`。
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
