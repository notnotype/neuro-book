---
标签: [state:inject]
别名: ["后台运行与外部接入", "外部 Agent 的读写权限", "External Access Settings"]
---

# ExternalAccessPage

设置窗口“外部 Agent”页里的“后台运行与外部接入”一组（[`agent/mcp-server.md`](../../../../../../../docs/specs/agent/mcp-server.md) 输出 12），排在本地服务总控台下方。只在用户层。

## 布局

单张 [`SettingsGroup`](../../../../ui/settings/SettingsGroup.md) 卡片：
- 常驻两行：让 Codex、Antigravity、Claude Code 读写作品（开关），它们要写入时（都放手、执行前先问）。
- 在桌面壳窗口里（`desktopSettings` 非空）跟在下方显示“关掉最后一个窗口时”（退出 NeuroBook / 留在系统托盘，后台照常运行），以及安装事实允许管理 PATH 时（`showTerminalCommand` 为真）显示“在终端里能用 nbook”。浏览器窗口里没有桌面壳设置，后两行不渲染。`390×844` 下各行沿用 [`SettingsFieldRow`](../../../../ui/settings/SettingsFieldRow.md) 的自适应换行。

## 状态

总开关关着时外部调用一律被拒绝，“它们要写入时”的控件停用，原因收在标题后的图标里；存着的值不动，再打开就照旧。行状态与开关切换沿用 `SettingsFieldRow` 与底层控件自身的过渡（`--motion-fast` / `--ease-layout`），整组无额外入场位移。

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

没有事件、插槽与 expose，attrs 落在根元素上。

## 隐藏通道理由

- `state:inject`：经 `useAgentPageText()` 取宿主注入的翻译端口，文字在 `nbook.agent` 的 `settingsPages.external.*`，桌面项文字在 `nbook.desktop` 的目录。
