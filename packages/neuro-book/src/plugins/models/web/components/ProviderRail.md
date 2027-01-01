---
标签: [state:local, state:inject, env:portal]
---

# ProviderRail

“服务商与模型”页左侧的第二层服务商名单（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 1、11、12）：透明底、零竖线、零横线，行高（36px）、圆角（`--radius-control`）与项内间距向设置窗口左侧目录靠拢，选中态用浮起的暖白纸片（`--panel-surface` 加轻描边影）明确区分于左侧目录的强调色实底，避免同级竞争。

## 布局

- 宽容器（父容器 `> 740px`）：180px 定宽侧栏。顶部组列出“全部模型”（行尾显示全部服务商已启用的模型总数，读屏描述念“N 个模型在用”）以及页内子视图（“默认模型”“保护与压缩”，“默认模型”有提醒且不在该子视图时行尾显示 6px 危险红点），下方靠留白与安静分组标题“服务商”分开（不画横线）后列出每家服务商（20px [`ProviderIcon`](ProviderIcon.md)、单行截断名称、右侧诚实状态：正常显示已启用数且读屏念“N 个模型在用”，缺密钥/未登录显警告图标，环境变量未设/登录失效/额度用完/拉取失败/测试失败显错误图标，悬停 `Tooltip` 读原因，读屏只念一次不重复）。底部唯一一枚 `Button`（`variant="secondary"`、“添加服务商”）。
- 窄容器（父容器 `≤ 740px`）：自动收成顶部一行切换条，左侧是 nb-ui `Select`（“全部模型”、页内子视图与各家服务商，带状态色点与数量/原因描述），右侧是“添加服务商”按钮。

## 交互

- 点击侧栏项（或在窄屏下拉选中）发 `select(id)`（`"all"` 或服务商 id）。
- 侧栏列表支持键盘漫游：`ArrowUp`、`ArrowDown`、`Home`、`End` 切换选中项并同步移动焦点；焦点在某服务商项上按 `Delete` 触发 `remove(id)`（只读时不触发，`Backspace` 不触发）；按 `Shift+F10` 或 `ContextMenu` 键呼出该项的右键菜单。
- 右键点击任意服务商项弹出 nb-ui `ContextMenu`：重命名、更换图标、复制一份、认证/代理与请求头、分隔线、删除这家服务商…（危险色调）。菜单关闭（除点外面外）后焦点归还到对应项。
- 点“添加服务商”发 `add`。

## 数据

```ts
defineProps<{
    providers: readonly SnapshotProvider[];
    /** 当前选中的 id（服务商 id、`"all"` 或 `"sub:<id>"`）。 */
    selected: string;
    subViews?: readonly SettingsSubViewItem[];
    checks?: ReadonlyMap<string, CheckState>;
    disabled?: boolean;
}>();
defineEmits<{
    (e: "select", id: string): void;
    (e: "select-sub", id: string): void;
    (e: "add"): void;
    (e: "rename", id: string): void;
    (e: "change-icon", id: string): void;
    (e: "duplicate", id: string): void;
    (e: "open-advanced", id: string): void;
    (e: "remove", id: string): void;
}>();
defineExpose<{focusItem(id: string): void; focusAdd(): void}>();
```

钩子：服务商项带 `data-provider-item="<id>"` 与 `data-provider-toggle`，状态标带 `data-provider-rail-status` 与 `data-tone`，全部模型项带 `data-provider-all`，添加服务商按钮带 `data-provider-add`。

## 隐藏通道理由

- `state:local`：右键菜单的开关、坐标与目标服务商 id。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：`ContextMenu`、`Select` 与 `Tooltip` 传送到 `body`。
