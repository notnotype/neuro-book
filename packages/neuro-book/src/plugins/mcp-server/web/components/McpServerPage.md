---
标签: [state:local, state:inject]
标题: 外部 Agent 的接法
别名: ["MCP 设置", "外部 Agent 设置页", "External agents"]
---

# McpServerPage

设置窗口“外部 Agent”页的下半段（[`agent/mcp-server.md`](../../../../../../../docs/specs/agent/mcp-server.md) 输出 12）：选好作品与连接方式，把 Codex、Antigravity CLI、Claude Code 各自的接入配置复制走。配置按此刻的选择现算，复制出来的与显示的是同一份文字。能不能读写、写入要不要先问，是 `nbook.agent` 的两项设置，由它的分区排在同一页的上半段；这里只看总开关开没开。

## 布局

四组，用 [`SettingsGroup`](../../../../ui/settings/SettingsGroup.md)：第一组是“接到哪本书”下拉与“怎么连”分段，各占一行；下面 Codex、Antigravity CLI 与 Claude Code 各一组，标题右边写放在哪里和“复制”，卡片里是等宽的配置。长地址任意处折行，不横向滚动。

## 交互

- 总开关关着时整段收起，打开后按高度展开。
- “接到哪本书”缺省是窗口打开的那本；可以选“不指定作品”。书架读完之前只有这两项，读不到时行下写出来，已有的选择照常能用。
- 换作品、换连接方式，三段配置立刻跟着变。
- “复制”成功后按钮写“已复制”，到这一段配置变了、或复制了另一段为止；失败时在配置下面写一句，请用户手动复制（文字可选中）。

## 数据

```ts
type Props = {
    /** 外部 Agent 的总开关开着；关着时整段收起。 */
    enabled: boolean;
    /** 应用此刻的来源，形如 `http://127.0.0.1:4217`。 */
    origin: string;
    /** 窗口打开着的作品；没有为 null。 */
    current: {readonly id: string; readonly title: string} | null;
    /** 读书架上的作品；读不到为 null。挂上时调一次。 */
    loadProjects: () => Promise<ReadonlyArray<{readonly id: string; readonly title: string}> | null>;
    /** 写系统剪贴板，交回成没成。 */
    copy: (text: string) => Promise<boolean>;
    /** 设置窗口给每页的上下文：这一页用不到。 */
    context?: unknown;
};
```

没有事件、插槽与 expose。元素钩子：`data-mcp-server-page`、`data-mcp-project`、`data-mcp-connection`、`data-mcp-config`（值是客户端）、`data-mcp-copy`。

## 状态

“复制”与“已复制”叠在同一格里，按钮不变宽，两种字以 `--motion-fast` 淡入淡出。配置换内容时直接换：用户要读的就是新内容，过渡只会挡住它。

## 隐藏通道理由

`state:inject`：翻译端口。
