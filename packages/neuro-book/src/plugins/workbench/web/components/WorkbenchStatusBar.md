---
标签: [state:local, state:inject, env:portal, env:global]
别名: ["状态栏", "Status Bar"]
---

# WorkbenchStatusBar

工作台底部 28px 的状态栏（[`ui/workbench-shell.md`](../../../../../../../docs/specs/ui/workbench-shell.md) 外壳一输出 11）：左边是当前项目名或“未打开项目”，以及布局记录的问题（读不到时正在用默认布局；修改没保存上时给出原因与重试、放弃）；右边依次是贡献的条目、按需浮现的外部 Agent 额度胶囊（仅在至少一家外部程序已启用且已登录时渲染；纯用自接 API 的用户完全不显示）、按需浮现的本地服务状态胶囊（仅在桌面附着外部 CLI 服务、本机多实例并跑或当前作品历史锁被另一实例占用时渲染；单实例正常运行时完全隐藏）、通知铃铛（[`workbench/notifications.md`](../../../../../../../docs/specs/workbench/notifications.md) 输出 17）与面板的显示与隐藏按钮。不显示假数据。文字经注入的翻译端口取。

## 布局

单行，高 28px，文字 12px，按钮高 24px，左组可收缩、内容过长时截断，右组固定贴右。`390×844` 下项目名先截断，外部额度胶囊自动收短为「品牌图标 + 百分比」（隐藏简名与迷你进度条，不把铃铛与面板按钮挤出视口），问题提示与按钮保持可点。面取 `--shell-chrome-surface`（缺省 `--bg-panel`），顶部分隔线取 `--shell-chrome-line`（缺省 `--divider`），卡片外壳里两者透明（[`ui/workbench-shell.md`](../../../../../../../docs/specs/ui/workbench-shell.md) 输出 38），文字取 `--shell-chrome-text`。按钮几乎填满这一条，焦点画成按钮里面的一圈内嵌焦点线（`focusRing="inset"`）。

右组里外部额度胶囊、本地服务胶囊、铃铛与面板按钮之间 4px：
- **外部额度胶囊**：含 13px 品牌标志、简名、28×4px 迷你进度条（按量计费无进度条时省略）与 `tabular-nums` 百分比/状态短词；≥80% 转 `--status-warning`，100% 转 `--status-danger`。点击以 `AnchoredPopover` 在上方右对齐弹出**固定外框尺寸**（`min(320px, 100vw - 16px)` 宽、`min(300px, 100vh - 56px)` 高）的双家总览弹层：38px 固定顶栏（标题 + 手动刷新图标按钮）、内部纵向细滚动条主体（同时展示 Codex 与 Antigravity 各自的真实模型组/时间窗、重置倒计时或按量/未登录/失败说明）、36px 固定底栏（更新时间 +「去外部 Agent 管理…」按钮）。
- **本地服务胶囊**：含 6px 状态圆点与 `tabular-nums` 标签，点击以 `AnchoredPopover` 在上方右对齐弹出摘要与快捷操作。
- **通知铃铛**：14px 的图标，不变色，有没看过的通知时右上角一个 6px 的强调色点，点外圈 1.5px 的状态栏底色把它和铃铛分开。

## 交互

- 外部额度胶囊在 `externalQuota` 为 `null` 时不挂载任何节点。点击展开弹层时收起本地服务浮层（若开着）并发出 `refresh-external-quota` 按需拉取最新额度；弹层内可点刷新按钮（`refresh-external-quota`）或底部「去外部 Agent 管理…」（关闭弹层并发出 `open-external-quota-settings`）。
- 本地服务胶囊在 `localService` 为 `null` 时不挂载任何节点。点击切换 `AnchoredPopover` 开关并收起外部额度浮层（若开着）；浮层内可点“切换为桌面托管”（`adopt-local-service`）或“本地服务设置…”（关闭浮层并发出 `open-local-service-settings`）。
- 任一浮层打开期间，按 Escape 关闭当前浮层并将焦点还给对应胶囊按钮；在浮层与胶囊之外按下指针时关闭浮层且不抢焦点。

## 状态

浮层打开与收起消费 `AnchoredPopover` 的 `.nb-ui-popover-motion` 过渡；额度弹层外框宽高固定，刷新旋转与状态切换零尺寸跳变；进度条宽度按 `--motion-move` 与 `--ease-layout` 过渡；胶囊与弹层数字采用 `font-variant-numeric: tabular-nums`，文本变化不引起数字列抖动。

## 数据

```ts
type StatusBarProblem = {
    /** 哪条记录，`retry`、`discard` 原样带回。 */
    record: string;
    /** unread：读不到或受保护，正在用默认布局；unsaved：有修改没保存上。 */
    kind: "unread" | "unsaved";
    /** 失败码，显示时换成可读的原因（不认识的码原样显示）。 */
    code: string;
};

type StatusBarLocalService = {
    readonly kind: "external-cli" | "external-service" | "multi-instance" | "history-locked";
    readonly label: string;
    readonly title: string;
    readonly summary: string;
    readonly canAdopt?: boolean;
    readonly adopting?: boolean;
    readonly error?: string | null;
};

type Props = {
    /** 当前项目的显示名；没有绑定项目为 null。 */
    project: string | null;
    /** 面板是否隐藏：决定右边按钮是“显示面板”还是“隐藏面板”。 */
    panelHidden: boolean;
    /** 面板按钮不可用（布局还没读完）；默认 false。 */
    panelToggleDisabled?: boolean;
    /** 布局记录的问题；默认无。有修改没保存上的优先显示。 */
    problems?: ReadonlyArray<StatusBarProblem>;
    /** 贡献的条目；默认无。 */
    items?: StripEntry[];
    /** 通知中心里没看过的条数；默认 0。大于 0 时铃铛带点，名称写“通知：N 条没看过”。 */
    unreadNotifications?: number;
    /** 按需显示的外部 Agent 额度胶囊与双家总览弹层数据；没有已启用且已登录的外部程序时为 null（零渲染）。 */
    externalQuota?: StatusBarExternalQuota | null;
    /** 按需显示的本地服务/多实例/历史锁提示；单实例正常态为 null（零渲染）。 */
    localService?: StatusBarLocalService | null;
    /** 浮层避让边界元素（缺省 null，即浏览器视口）。 */
    popoverBoundary?: Element | null;
};

type Emits = {
    /** 点了面板按钮；宿主按 `panelHidden` 执行显示或隐藏（显示面板同时清除收起）。 */
    (event: "toggle-panel"): void;
    (event: "retry", record: string): void;
    (event: "discard", record: string): void;
    /** 点了有命令的条目。 */
    (event: "run-item", itemId: string): void;
    /** 点了铃铛；宿主打开“通知”视图。 */
    (event: "open-notifications"): void;
    /** 点开外部额度弹层或点弹层内的手动刷新按钮。 */
    (event: "refresh-external-quota"): void;
    /** 点了外部额度弹层底部的“去外部 Agent 管理…”。 */
    (event: "open-external-quota-settings"): void;
    /** 点了本地服务浮层里的“切换为桌面托管”。 */
    (event: "adopt-local-service"): void;
    /** 点了本地服务浮层里的“本地服务设置…”。 */
    (event: "open-local-service-settings"): void;
};
```

- 面板按钮带 `data-shell-focus-target="panel-toggle"`：外壳隐藏面板时把焦点交给它。
- 问题提示带 `role="status"`，出现与变化时由读屏播报；整条状态栏不是 live region。
- 没有 slots、expose；attrs 落在根 `<footer>` 上。

## 隐藏通道理由

- `state:local`：外部 Agent 额度总览弹层与本地服务快捷浮层的开关状态。
- `state:inject`：经 `useText()` 取宿主注入的翻译端口，项目名占位、面板按钮、问题提示、外部额度弹层与本地服务按钮文字都在本插件的目录（命名空间 `nbook.workbench`，`../../locales/`）；`AnchoredPopover` 同时读取浮层层级注入。
- `env:portal`：`AnchoredPopover` 将外部额度总览弹层与本地服务快捷浮层传送到 `body`。
- `env:global`：任一浮层打开期间在 `document` 上监听 Escape 与外部 `pointerdown`，关闭或组件卸载时立即解除。

## 不支持

不提供条目贡献点（状态栏条目由宿主经 `items` 传入）；不直接执行命令、不读写远程状态、不在挂载时自发拉起外部进程。
