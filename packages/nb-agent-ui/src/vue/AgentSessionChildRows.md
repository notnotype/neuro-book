---
标签: [state:inject]
别名: ["子会话行"]
---

# AgentSessionChildRows

会话面板里挂在父会话下的子会话，只给 [`AgentSessionPanel`](AgentSessionPanel.md) 用。每个子会话画成一行 [`AgentSessionRow`](AgentSessionRow.md)（`data-session`），比父会话往里缩一层，说明在悬停提示里。子会话自己还有子会话时，行首有折叠开关（`data-panel-children`），展开后再往里缩一层。

## 数据

属性 `nodes`（`nestSessions` 的子树）、`selectedId`、`expanded`（`Record<string, boolean>`，面板持有）、`label`（父会话的标题，组的读屏名称）、`listId`（组元素的 id，父会话行的开关用 `aria-controls` 指它）、`idPrefix`（面板给的 id 前缀，往里一层的组用它拼 id：同一页面上两个面板展开同一个父会话时 id 不重复）、`now`（时间列按它算）、`level`（第几层，父会话直接的子会话是 1）。事件 `select`（会话 id）、`toggle`（会话 id）。

## 隐藏通道理由

`state:inject`：翻译端口，由面板提供。
