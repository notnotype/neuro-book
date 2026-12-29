---
标签: [state:local, state:inject]
别名: ["读写作品", "后台运行与外部接入", "外部 Agent 的读写权限", "External Access Settings"]
---

# ExternalAccessPage

设置窗口“外部 Agent → 读写作品”子页上半段（[`agent/mcp-server.md`](../../../../../../../docs/specs/agent/mcp-server.md) 输出 12）：外部 Agent 读写总开关、全站唯一一处外部写入两档审批（`执行前先问` / `都放手`）、桌面壳窗口里的关窗行为与终端 `nbook` 命令开关，以及底部可展开的全站已记住权限规则清单（支持人话可读与逐条撤回）。只在用户层。

## 布局

单张 [`SettingsGroup`](../../../../ui/settings/SettingsGroup.md) 卡片：
- 常驻两行：让 Codex、Antigravity、Claude Code 读写作品（开关），它们要写入时（无底槽独立选块 `ChoiceGroup`：`执行前先问`、`都放手`）。
- 在桌面壳窗口里（`desktopSettings` 非空）跟在下方显示“关掉最后一个窗口时”（`ChoiceGroup`：`留在系统托盘` / `退出 NeuroBook`），以及安装事实允许管理 PATH 时（`showTerminalCommand` 为真）显示“在终端里能用 nbook”。浏览器窗口里后两行不渲染。
- 配置服务已声明 `nbook.agent/permissionRules` 时，卡片底部附带可展开的“已记住的规则（N 条）”折叠区（`Collapsible`）：展开后说明规则只管经 NeuroBook 工具读写作品的调用、不管外部程序自带命令，逐行以人话展示已记住规则并提供“撤回”按钮。`390×844` 下各行自适应换行，无水平溢出。

## 状态

总开关关着时外部调用一律被拒绝，“它们要写入时”的选块停用，原因收在标题后的图标里；存着的值不动，再打开照旧。行状态与选块切换消费 `--motion-fast` / `--ease-layout`，规则区展开与收起经 `Collapsible` 消费 `--motion-move` / `--ease-layout`，整组无入场位移。

## 数据

```ts
type Props = {
    context: SettingsPageContext;
    settings: SettingsService;
    /** 桌面壳窗口里传入 `nbook.desktop` 的配置服务；浏览器窗口里为 null 或不传。 */
    desktopSettings?: SettingsService | null;
    /** 当前桌面安装可管理用户 PATH 上的 `nbook` 命令时为 true；缺省 false。 */
    showTerminalCommand?: boolean;
};
```

没有事件、插槽与 expose，attrs 落在根元素上。元素钩子：`data-external-access-settings`、`data-external-permission-rules`、`data-external-rules-toggle`、`data-external-rule-item`、`data-external-rule-revoke`。

## 隐藏通道理由

- `state:local`：已记住规则折叠区的开合与撤回在途索引。
- `state:inject`：经 `useAgentPageText()` 与 `useText()` 取宿主注入的翻译端口，文字在 `nbook.agent` 的 `settingsPages.external.*`，桌面项文字在 `nbook.desktop` 的目录。
