---
标签: [state:inject, env:portal]
别名: ["会话过滤", "Panel filter"]
---

# AgentPanelFilter

会话面板的过滤按钮与菜单，只给 [`AgentSessionPanel`](AgentSessionPanel.md) 用：面板自己画搜索行时在搜索框右端，搜索收进宿主的标题行时跟着去那里。

## 布局与交互

24px 的图标按钮（`data-panel-filter`），选了几个条件写在角上，不改变按钮大小。点开是 nb-ui `DropdownMenu`，菜单项由面板给，选了发 `select`。

## 数据

```ts
type AgentPanelFilterProps = {items: readonly DropdownMenuItemData[]; active: number};
type AgentPanelFilterEmits = {(e: "select", id: string): void};
```

## 隐藏通道理由

`state:inject`：翻译端口，由面板提供。`env:portal`：菜单渲染到 `body`。
