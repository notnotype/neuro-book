---
标签: [state:inject]
别名: ["外部 Agent 的读写权限", "External Access Settings"]
---

# ExternalAccessPage

设置窗口“外部 Agent”页里的“读写权限”一组（[`agent/mcp-server.md`](../../../../../../../docs/specs/agent/mcp-server.md) 输出 12），在外部对话引擎管理分区与接法之间。只在用户层。

## 布局

两行：让 Codex、Antigravity、Claude Code 读写作品（开关），它们要写入时（都放手、执行前先问）。

## 状态

总开关关着时外部调用一律被拒绝，“它们要写入时”的控件停用，原因收在标题后的图标里；存着的值不动，再打开就照旧。

## 数据

```ts
type Props = {context: SettingsPageContext; settings: SettingsService};
```

## 隐藏通道理由

- `state:inject`：经 `useAgentPageText()` 取宿主注入的翻译端口，文字在 `nbook.agent` 的 `settingsPages.external.*`。
