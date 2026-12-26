---
标签: [state:local, state:inject]
标题: 外部 Agent 的接法
别名: ["MCP 设置", "外部 Agent 设置页", "External agents"]
---

# McpServerPage

设置窗口“外部 Agent”页的下半段（[`agent/mcp-server.md`](../../../../../../../docs/specs/agent/mcp-server.md) 输出 12）：选好作品与连接方式，把 Codex、Claude Code 各自的接入配置复制走。配置按此刻的选择现算，复制出来的与显示的是同一份文字。能不能读写、写入要不要先问，是 `nbook.agent` 的设置，由它的分区排在同一页的上半段；这里只看总开关开没开。

## 布局

三组，用 [`SettingsGroup`](../../../../ui/settings/SettingsGroup.md)：第一组是“接到哪本书”下拉与“怎么连”分段，各占一行；下面 Codex 与 Claude Code 各一组，标题右边写放在哪里和“复制”，卡片里是等宽的配置。长地址任意处折行，不横向滚动。

## 交互

- 总开关关着时整段收起，打开后按高度展开。
- “接到哪本书”缺省是窗口打开的那本；可以选“不指定作品”。书架读完之前只有这两项，读不到时行下写出来，已有的选择照常能用。
- “怎么连”在宿主标明终端已可用 `nbook` 命令时（`preferCommand` 为真）默认选中“nbook 命令”，其余环境默认选中“地址”；用户亲手切换后不再被后续属性更新覆盖。当选在“地址”且当前服务发生过端口顺延（`portShifted` 为真）时，行下状态槽提示改选“nbook 命令”可自动跟随端口变化；未顺延但已知当前服务身份（`serviceLabel`）时显示当前地址指向的服务。
- 换作品、换连接方式，两段配置立刻跟着变。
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
    /** 终端 `nbook` 命令已启用或当前连接着命令行实例时优先默认“nbook 命令”；缺省 false。 */
    preferCommand?: boolean;
    /** 当前服务发生了端口顺延时在“地址”档提示顺延；缺省 false。 */
    portShifted?: boolean;
    /** 当前地址对应的服务身份摘要（如“桌面版托管服务 · 127.0.0.1:4217”）；缺省 null。 */
    serviceLabel?: string | null;
    /** 设置窗口给每页的上下文：这一页用不到。 */
    context?: unknown;
};
```

没有事件、插槽与 expose。元素钩子：`data-mcp-server-page`、`data-mcp-project`、`data-mcp-connection`、`data-mcp-config`（值是客户端）、`data-mcp-copy`。

## 状态

“复制”与“已复制”叠在同一格里，按钮不变宽，两种字以 `--motion-fast` 淡入淡出。“怎么连”行下的状态说明走 `SettingsActionRow` 常驻状态槽（`--motion-move` / `--ease-layout`），不额外插入横幅。配置换内容时直接换：用户要读的就是新内容，过渡只会挡住它。

## 隐藏通道理由

`state:inject`：翻译端口。
