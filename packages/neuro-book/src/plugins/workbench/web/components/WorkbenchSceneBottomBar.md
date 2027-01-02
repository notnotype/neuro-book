---
标签: [state:inject]
别名: ["场景最底细栏", "Scene Bottom Bar"]
---

# WorkbenchSceneBottomBar

场景模式底部的 28px 细栏（[`ui/workbench-shell.md`](../../../../../../../docs/specs/ui/workbench-shell.md) 输出 46）：落在 `WorkbenchSurface` 的 `statusbar` 叶子中，与 IDE 模式的 [`WorkbenchStatusBar`](WorkbenchStatusBar.md) 互斥挂载，确保 IDE 状态栏零像素变动。只展示传入的状态与入口，只发事件；命令执行与状态查询归宿主。

## 布局

- 单行高 28px（随叶子铺满），文字 12px（`--text-xs`），所有按钮高 24px、内嵌焦点环（`.nb-ui-focus-ring-inset`）。面与顶线消费 `--shell-chrome-surface` 与 `--shell-chrome-line`（卡片外壳下透明直接露 `--shell-ground`，平铺外壳下走 `--bg-panel` 与 `--divider`）。
- 左端干净留空（不渲染空占位或残余分隔线；账号头像、设置齿轮与日夜切换已统一迁至顶栏右上角）。
- 右端（`padding-inline-end: 12px`，间距 6px）：最左为按需静默提示（有后台任务或工作流运行/待确认/未看失败时显示活动提示、有未读通知时显示带 6px 强调色小点的铃铛；无事时不挂载不占宽，且右段右对齐使旁边按钮零挪位），其后依次为禅模式（仅在声明了 `zen` 的写作场景传入；未打开正文时禁用且 `aria-label` 与 `title` 保持“禅模式（原因）”格式）、写作统计（`statsAvailable` 为真时渲染）与底部面板开关（`aria-pressed="!panelHidden"`，带 `data-shell-focus-target="panel-toggle"`）。
- 窄窗口响应：容器宽 `< 720px` 时（经 CSS `@container` 查询，不依赖窗口宽度），右端按钮隐藏文字标签收为 24×24 纯图标（`aria-label` 与 `title` 保留完整说明），`390×844` 下无横向溢出。

## 交互

- 点禅模式发 `toggle-zen`，点写作统计发 `open-stats`，点底部面板开关发 `toggle-panel`，点静默活动提示发 `open-activity`，点未读通知铃铛发 `open-notifications`。

## 数据

```ts
type SceneBottomBarZen = {
    readonly disabledReason: string | null;
};

type SceneBottomBarActivity = {
    readonly kind: "tasks" | "workflow";
    readonly label: string;
    readonly title: string;
    readonly icon: string;
    readonly spin?: boolean;
    readonly tone?: "info" | "warn" | "error";
};

type Props = {
    /** 当前场景支持禅模式时传入；其余场景为 null，不画禅模式入口。 */
    zen?: SceneBottomBarZen | null;
    /** 写作统计命令已登记时为真；未安装统计插件时为假，不画统计入口。 */
    statsAvailable?: boolean;
    /** 底部面板是否收起；默认 true。 */
    panelHidden?: boolean;
    /** 布局未就绪时禁用面板开关；默认 false。 */
    panelToggleDisabled?: boolean;
    /** 后台任务或工作流运行/待确认/未看失败时的静默提示；无事为 null。 */
    activity?: SceneBottomBarActivity | null;
    /** 未读通知条数；为 0 时不画铃铛。 */
    unreadNotifications?: number;
};

type Emits = {
    (event: "toggle-zen"): void;
    (event: "open-stats"): void;
    (event: "toggle-panel"): void;
    (event: "open-activity", kind: "tasks" | "workflow"): void;
    (event: "open-notifications"): void;
};
```

没有插槽、没有 expose；attrs 落在根 `<footer>` 上。

## 隐藏通道理由

- `state:inject`：经 `useWorkbenchText()` 取宿主注入的翻译端口。
