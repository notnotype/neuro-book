---
标签: [state:local, state:inject, env:portal, env:timer]
标题: 插件页原型（r2 两栏）
别名: ["插件页两栏", "插件管理 r2", "w00038 r2"]
---

# PluginsTwoPaneSettingsView

w00038 t03 切片 7 + t04 切片 5 第 2 轮可交互原型：参照 `ProvidersPage`（模型设置）与 `ProfileSettingsPage`（Profile 设置）重排为左右两栏的 `fill` 页面。数据全部由 `model.ts` 纯函数驱动，确认框直接复用第 1 轮的 `PluginsConfirmDialog.vue`。

## 布局

- 左栏 `PluginsTwoPaneRail`（196px，右侧 1px `--divider` 分割线，不画外框卡片，不随详情滚动）：
  - 顶部“市场”项（图标 + 名称 + 已启用可用市场插件总数），照搬 `ProviderRail` 的“全部模型”；下方一条两端留边距的水平分割线；
  - 中段可滚动分组列表：有待处理项时先“需处理”（封禁 → 问题 → 可更新，与 `computeAttentionSummary().total` 一致），再“第三方”（检查失败排最前，其余按 id），最后“内置”（按 id）；每行等高（`--control-h-sm`），行尾 22px 定宽状态列与分组计数同列对齐；
  - 底部固定操作区：有可更新插件时显示“全部更新”与等宽数字计数，下方常驻“检查更新”与“+ 安装插件…”。
- 右栏内容区（自己纵向滚动，`max-width: 720px`，两侧留内边距防止焦点环被裁）：
  - 选中第三方插件：图标、显示名、唯一主徽标（按 待生效 → 封禁 → 问题 → 可更新 → 已固定 → 检查失败 → 只有不兼容的新版本 排序）、第二行 `id · v版本` 与其余次要状态、启用开关、更多菜单（固定在此版本/取消固定、卸载）；下方为说明文字与按内容显隐的分节（封禁、问题、更新、来源、贡献，无内容不画）；
  - 选中内置插件：图标、显示名、“内置”徽标、第二行 `id · v版本` 与说明文字，无任何操作；
  - 选中“市场”：顶部 `市场` 标题、“市场源”一节（含“添加市场…”第三方警告对话框与移除确认对话框）与“浏览”一节（搜索、有 2 个及以上可用市场时才出现的范围筛选、等高结果列表与空态）。
- 右栏底部常驻生效提示栏（上边线仅在右栏内部，不与左栏竖线相交）：常态淡色提示“所有变化在下一次启动后生效”；存在待生效变化时切换为警告色并出现“立即重启”按钮，行高锁定 `--control-h-sm` 不跳动。
- 容器宽度 ≤ 600px（`@container (max-width: 600px)`）：左栏隐藏，右栏顶部收成 `Select` 下拉（“市场”排第一，各项带状态说明与语调色点）加“+ 安装”按钮，以及紧凑的“检查更新 / 全部更新”行。

## 数据

```ts
type Props = {
    /** 初始选中项："market" 或插件 id；默认 "inkworks.scene-cards"。 */
    initialSelection?: string;
    /** 初始样本预设："default" | "clean"；默认 "default"。 */
    preset?: "default" | "clean";
    /** 挂载时直接打开安装输入对话框；默认 false。 */
    initialInstallOpen?: boolean;
    /** 安装输入对话框初始文字；默认 ""。 */
    initialSourceInput?: string;
    /** 市场浏览初始搜索词；默认 ""。 */
    initialSearchQuery?: string;
    /** 模拟网络操作延迟（毫秒）；默认 520。 */
    networkDelayMs?: number;
    /** 远程来源“获取”阶段的模拟延迟（毫秒）；默认 1200 以便点击取消获取。 */
    stageDelayMs?: number;
};
```

emits：`select(target)`、`action(name, detail)`，供 Lab 事件面板记录交互。
expose：`openInstallWith(value)`、`triggerBan()`、`resetWorld()`，供夹具 `LabFixtureControls` 驱动。

## 状态

- **左栏条目悬停 / 选中**：`background-color` 过渡（`--motion-fast` `--ease-layout`），使用 `--overlay-item-active` 半透明叠色；方向键漫游不做位移动效。
- **左栏列表重排（更新完成、封禁置顶）**：`<TransitionGroup>` 对 `transform`（`--motion-move` `--ease-layout`）与 `opacity`（`--motion-fast` `--ease-layout`）过渡；首次挂载不播入场；`prefers-reduced-motion: reduce` 下取消位移。
- **右栏切换（插件 ↔ 插件 ↔ 市场）**：复用 `.nb-ui-switch`（`out-in`，`opacity` + 短横移，`--motion-fast` `--ease-layout`）。
- **左栏“全部更新”按钮显隐**：无更新时随 `opacity`（`--motion-fast` `--ease-layout`）淡出收起；位于可滚列表下方，不推动列表项与右栏内容。
- **底部重启提示栏（常态 ↔ 待生效 ↔ 正在重启）**：图标与文字 `color` 过渡（`--motion-fast` `--ease-layout`）；行高锁定 `min-height: var(--control-h-sm)`，“立即重启”按钮显隐不改高度。
- **安装输入对话框 → 统一确认框交接**：安装对话框复用 `ModalDialog` 原生展开/收回动效；获取期间锁定遮罩但保留“取消获取”；失败原因与详情写入预留的固定高度提示区，外框不变；获取成功后先关闭安装框，等待 `closed` 事件再打开 `PluginsConfirmDialog`。
- **市场浏览结果 ↔ 空态**：结果区锁定 `min-height: 240px`，复用 `.nb-ui-switch`（`out-in`）原地过渡。
- **封禁通知浮层**：`sticky` + `height: 0` 叠加在右上角，经 `transform` + `opacity`（`--motion-enter` `--ease-layout`）入场，退场用 `--motion-fast` `--ease-dialog-leave`，不推动文档流。

## 隐藏通道理由

- `state:local`：纯内存世界状态、选中项、批量更新剩余队列、表单输入、定时器与对话框开合。
- `state:inject`：内部消费 nb-ui 控件（`Input`、`Select`、`ModalDialog`、`DropdownMenu`、`EmptyState`、`InfoTip`、`Notification`、`Tooltip`、`Switch`、`Badge`、`Button`、`IconButton`、`Spinner`）的翻译端口与浮层传送目标。
- `env:portal`：来自 `ModalDialog`、`DropdownMenu`、`Select`、`InfoTip`、`Tooltip`。
- `env:timer`：用 `window.setTimeout` 模拟远程获取、检查更新、逐个更新与市场刷新延迟，支持取消并在卸载时清理全部定时器。
