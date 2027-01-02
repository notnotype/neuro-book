---
标签: [state:inject, env:portal]
别名: ["对话改名与删除", "Session manage"]
验证入口: AgentSessionPanel
---

# SessionManage

给一场对话改名的小窗，与删除旧外部对话的确认框（docs/specs/agent/external-sessions.md“旧的外部对话”）。会话面板（`SessionPanelHost`）与 Bot 名单（`MessagesHost`）各放一份，两处的行菜单都经它。

## 布局与交互

- 改名：小窗贴在那一行下面，回车或“改名”确认；空标题不改。确认后名单重排，焦点掉到页面上时还给那一行。
- 删除：确认框写清删的是哪一场、对方那边的记录不受影响；确认后才发 `session.delete`。

## 数据

```ts
type SessionManageProps = {
    host: Pick<SessionHost, "act">;
    rowOf: (id: string) => HTMLElement | null;
    describe: (id: string) => {title: string; source: string} | null;
    renamed: () => Promise<void>;
};
type SessionManageExposed = {
    /** 收下 `session.rename`、`session.delete` 并交回 true；别的动作交回 false。 */
    handle(action: AgentViewAction): boolean;
};
```

## 隐藏通道理由

`state:inject`：文案（`useAgentPageText`）。`env:portal`：小窗与确认框渲染到 `body`。
