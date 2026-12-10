---
标签: [state:local, state:inject]
别名: ["会话视图外框", "SessionsFrame"]
---

# SessionsFrame

会话视图在树之外的部分（[`workbench/files-explorer.md`](../../../../../../../docs/specs/workbench/files-explorer.md) 的“会话视图”）：“全部”的搜索框与底栏、两种范围的空态、取不到时的“重试”。树本身由默认插槽给。受控零件：状态经 props 进来，动作经事件交给宿主。

## 数据

```ts
type Props = {
    /** 会话视图的状态（`sessions/view-state.ts`）；null 时不是会话视图，原样画插槽。 */
    state: SessionsViewState | null;
};

type Emits = {
    (event: "search", query: string): void;
    (event: "retry"): void;
    (event: "new-conversation"): void;
    (event: "view-all"): void;
};
```

## 状态

根元素写 `data-session-scope`。

| 情形 | 画什么 |
|---|---|
| 有会话 | 插槽里的树；“全部”时下面一行底栏 |
| “开着的”没有会话 | “没有开着的对话”，按钮“新对话”“查看全部”（`data-session-empty="open"`） |
| “全部”首批或搜索在取 | 居中的转圈与文字 |
| “全部”首批或搜索没取成 | 居中一行弱化字加文字按钮“重试”（`data-session-error="initial"`、`"search"`），不用危险色 |
| “全部”一个会话也没有 | “还没有会话”，按钮“新对话”（`data-session-empty="all"`） |
| 搜索没有结果 | “没有匹配的会话”，按钮“清除搜索”（`data-session-empty="search"`） |
| 没有会话来源 | 只有空态的句子，没有按钮 |

底栏固定一行高（`data-session-footer`）：在取（`loading`，转圈）、没取成（`error`，文字加“重试”，`data-session-error="more"`）、还有（`progress`，“已显示 X / Y”）、到底（`done`）。几种状态同高，换状态不推动树。

没取成的文字在常驻的 `role="alert"` 里播报一次，恢复后在 `role="status"` 里说一句；都不抢焦点。状态之间只过渡 `opacity`（`--motion-fast`、`--ease-layout`）。

按钮带 `data-session-action`：`new`、`view-all`、`clear-search`、`retry`。按“重试”后焦点交给搜索框。

## Lab 场景

组件库里的 `SessionsFrame`：开着的（有、没有、Agent 未启用）、全部（还有下一批、到底）、首批与下一批的在取和没取成、空、搜索命中与没结果，另一个英文场景。
