---
标签: [state:local, state:inject]
标题: 外部 Agent 设置页
别名: ["MCP 设置", "External agents"]
---

# McpServerPage

设置窗口 AI 分类里的“外部 Agent”页（[`agent/mcp-server.md`](../../../../../../../docs/specs/agent/mcp-server.md) 输出 12）：选好作品与连接方式，把 Codex、Claude Code 各自的接入配置复制走。配置按此刻的选择现算，复制出来的与显示的是同一份文字。外部 Agent 能不能写、要不要问，是 `nbook.agent` 的两项设置：配置层不让别的插件写它们，所以这里只显示现状，按钮把用户带到那两项所在的分区。

## 布局

从上到下：一行“写入”（现状与“更改”按钮）；“作品”下拉与“连接方式”分段，各占设置窗口的一行；Codex 与 Claude Code 两段配置，各有标题、放在哪里、右边的“复制”，下面是等宽的代码框。代码框里的长地址任意处折行，不横向滚动。`390×844` 下行里的控件按 `SettingsActionRow` 的规则落到标题下面，代码框占满宽度。

## 交互

- “作品”缺省是窗口打开的那本；可以选“不指定作品”。书架读完之前只有这两项，读不到时行下写出来，已有的选择照常能用。
- 换作品、换连接方式，两段配置立刻跟着变。
- “复制”成功后按钮写“已复制”，到这一段配置变了、或复制了另一段为止；失败时在代码框下面写一句，请用户手动复制（代码可选中）。

## 数据

```ts
type Props = {
    /** 外部 Agent 的写入现在怎么处理：总开关关着、每次询问、放行写入。 */
    access: "off" | "ask" | "allow-writes";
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
type Emits = {
    /** 点了“更改”：宿主打开那两项设置所在的分区。 */
    "change-access": [];
};
```

没有插槽与 expose。元素钩子：`data-mcp-server-page`、`data-mcp-access`、`data-mcp-project`、`data-mcp-connection`、`data-mcp-config`（值是客户端）、`data-mcp-copy`。

## 状态

“复制”与“已复制”叠在同一格里，按钮不变宽，两种字以 `--motion-fast` 淡入淡出。代码框的文字换内容时直接换：用户要读的就是新内容，过渡只会挡住它。

## 隐藏通道理由

`state:inject`：翻译端口。
