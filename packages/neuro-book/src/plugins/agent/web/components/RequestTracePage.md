---
标签: [state:inject]
别名: ["模型请求记录设置", "Request Trace Settings"]
---

# RequestTracePage

设置窗口“高级”页里的“模型请求记录”与“防它打转”两组（[`agent/request-trace.md`](../../../../../../../docs/specs/agent/request-trace.md) 的设置表、[`agent/run-guards.md`](../../../../../../../docs/specs/agent/run-guards.md)）。只在用户层。

## 布局

第一组四行：记不记、存不存原文、留几天、记不记请求头；组标题右边是“打开模型请求”。第二组一行：重复调用的阈值。

## 状态

记录关着时，下面三行的控件停用，原因收在标题后的图标里；存着的值不动，再打开记录就照旧。

## 数据

```ts
type Props = {context: SettingsPageContext; settings: SettingsService};

type Emits = {
    /** 关掉设置窗口、打开“模型请求”那一页。 */
    open: [];
};
```

## 隐藏通道理由

- `state:inject`：经 `useAgentPageText()` 取宿主注入的翻译端口，文字在 `nbook.agent` 的 `settingsPages.requests.*`。
