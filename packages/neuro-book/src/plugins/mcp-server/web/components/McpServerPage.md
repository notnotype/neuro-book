---
标签: [state:local, state:inject]
标题: 外部 Agent 接入配置
别名: ["接入配置", "MCP 设置", "外部 Agent 设置页", "External agents"]
---

# McpServerPage

设置窗口“外部 Agent → 接入配置”独立子页（[`agent/mcp-server.md`](../../../../../../../docs/specs/agent/mcp-server.md) 输出 12）：选好作品与连接方式（无底槽 `ChoiceGroup`：`本地地址` / `nbook 命令`），把 Codex、Antigravity CLI、Claude Code 各自的接入配置复制走。配置按此刻的选择现算，复制出来的与显示的是同一份文字。外部读写总开关关着时，顶部显示明确提示与“开启读写权限”快捷按钮，下方配置区保持收起。

## 布局

- 总开关关着（`enabled === false`）时：顶部展示状态提示卡（说明外部读写总开关当前已关闭，传入 `onEnable` 时附带“开启读写权限”主按钮），下方配置区收起。
- 总开关开着时：四组 [`SettingsGroup`](../../../../ui/settings/SettingsGroup.md)：第一组是“接到哪本书”下拉与“怎么连”独立选块（`ChoiceGroup`），各占一行；下面 Codex、Antigravity CLI 与 Claude Code 各一组（带品牌标志），标题右边写放在哪里和定宽防跳宽“复制 / 已复制”按钮，卡片里是等宽配置。长地址任意处折行，不横向滚动。

## 交互

- 总开关关着时整段收起，打开后按高度展开。
- “接到哪本书”缺省是窗口打开的那本；可以选“不指定作品”。书架读完之前只有这两项，读不到时行下写出来，已有的选择照常能用。
- “怎么连”仅在桌面窗口使用缺省状态根且终端已可用 `nbook` 命令（或正附着缺省状态根上的外部实例）时（`preferCommand && defaultStateRoot`）默认选中“nbook 命令”；普通浏览器或非缺省状态根一律默认选中“地址”。用户亲手切换后不再被后续属性更新覆盖。当当前服务运行在非缺省状态根（`defaultStateRoot === false`）且用户切换到“nbook 命令”时，按需读取当前实例状态根并在生成的 Codex、Antigravity CLI 与 Claude Code 命令中显式附带 `--state-root`（读不到路径时保留在“地址”档并给出错误提示，绝不生成指向默认根的裸命令）。当选在“地址”且当前服务发生过默认端口组顺延（`portShifted` 为真）时，行下状态槽提示端口组顺延；未顺延但已知当前服务身份（`serviceLabel`）时显示当前地址指向的服务。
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
    /** 桌面窗口在缺省状态根上已可用 `nbook` 命令或附着外部实例时优先默认“nbook 命令”；缺省 false。 */
    preferCommand?: boolean;
    /** 当前服务是否使用平台缺省状态根；为假时命令方式需附带 `--state-root`，缺省 true。 */
    defaultStateRoot?: boolean;
    /** 预解析的非缺省状态根路径（测试与夹具可直接传入）；缺省 null。 */
    commandStateRoot?: string | null;
    /** 切换到命令方式且 `defaultStateRoot === false` 时按需读取当前状态根路径；读不到返回 null。 */
    loadCommandTarget?: () => Promise<string | null>;
    /** 当前服务发生了默认端口组顺延时在“地址”档提示顺延；缺省 false。 */
    portShifted?: boolean;
    /** 当前地址对应的服务身份摘要（如“桌面版托管服务 · 127.0.0.1:4217”）；缺省 null。 */
    serviceLabel?: string | null;
    /** 外部总开关关闭时的一键开启回调；未提供时仅显示说明文字。 */
    onEnable?: () => Promise<void> | void;
    /** 设置窗口给每页的上下文：这一页用不到。 */
    context?: unknown;
};
```

没有事件、插槽与 expose。元素钩子：`data-mcp-server-page`、`data-mcp-disabled-notice`、`data-mcp-enable`、`data-mcp-project`、`data-mcp-connection`、`data-mcp-config`（值是客户端）、`data-mcp-copy`。

## 状态

“复制”与“已复制”叠在同一格里，按钮不变宽，两种字以 `--motion-fast` 淡入淡出。“怎么连”行下的状态说明走 `SettingsActionRow` 常驻状态槽（`--motion-move` / `--ease-layout`），不额外插入横幅。配置换内容时直接换：用户要读的就是新内容，过渡只会挡住它。

## 隐藏通道理由

`state:inject`：翻译端口。
