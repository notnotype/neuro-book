---
标签: [state:local, state:inject, env:portal, env:global]
别名: ["状态栏", "Status Bar"]
---

# WorkbenchStatusBar

工作台底部 28px 的状态栏（[`ui/workbench-shell.md`](../../../../../../../docs/specs/ui/workbench-shell.md) 外壳一输出 11）：左边是当前项目名或“未打开项目”，以及布局记录的问题（读不到时正在用默认布局；修改没保存上时给出原因与重试、放弃）；右边是贡献的条目、按需浮现的本地服务状态胶囊（仅在桌面附着外部 CLI 服务、本机多实例并跑或当前作品历史锁被另一实例占用时渲染；单实例正常运行时完全隐藏）、通知铃铛（[`workbench/notifications.md`](../../../../../../../docs/specs/workbench/notifications.md) 输出 17）与面板的显示与隐藏按钮。不显示假数据。文字经注入的翻译端口取。

## 布局

单行，高 28px，文字 12px，按钮高 24px，左组可收缩、内容过长时截断，右组固定贴右。`390×844` 下项目名先截断，问题提示与按钮保持可点。面取 `--shell-chrome-surface`（缺省 `--bg-panel`），顶部分隔线取 `--shell-chrome-line`（缺省 `--divider`），卡片外壳里两者透明（[`ui/workbench-shell.md`](../../../../../../../docs/specs/ui/workbench-shell.md) 输出 38），文字取 `--shell-chrome-text`。按钮几乎填满这一条，焦点画成按钮里面的一圈内嵌焦点线（`focusRing="inset"`）。右组里本地服务胶囊、铃铛与面板按钮之间 4px；服务胶囊含 6px 状态圆点与 `tabular-nums` 标签，点击以 `AnchoredPopover` 在上方右对齐弹出摘要与快捷操作；铃铛是 14px 的图标，不变色，有没看过的通知时右上角一个 6px 的强调色点，点外圈 1.5px 的状态栏底色把它和铃铛分开。

## 交互

- 本地服务胶囊在 `localService` 为 `null` 时不挂载任何节点。非空时点击切换 `AnchoredPopover` 开关；按 Escape 关闭浮层并将焦点还给胶囊按钮；在浮层与胶囊之外按下指针时关闭浮层且不抢焦点。
- 浮层内可点“切换为桌面托管”（`adopt-local-service`）或“本地服务设置…”（关闭浮层并发出 `open-local-service-settings`）。

## 状态

浮层打开与收起消费 `AnchoredPopover` 的 `.nb-ui-popover-motion` 过渡；胶囊数字采用 `font-variant-numeric: tabular-nums`，文本变化不引起数字列抖动。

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
    /** 按需显示的本地服务/多实例/历史锁提示；单实例正常态为 null（零渲染）。 */
    localService?: StatusBarLocalService | null;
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

- `state:local`：本地服务快捷浮层的开关状态。
- `state:inject`：经 `useText()` 取宿主注入的翻译端口，项目名占位、面板按钮、问题提示与本地服务按钮文字都在本插件的目录（命名空间 `nbook.workbench`，`../../locales/`）；`AnchoredPopover` 同时读取浮层层级注入。
- `env:portal`：`AnchoredPopover` 将本地服务快捷浮层传送到 `body`。
- `env:global`：本地服务浮层打开期间在 `document` 上监听 Escape 与外部 `pointerdown`，关闭或组件卸载时立即解除。

## 不支持

不提供条目贡献点（状态栏条目由宿主经 `items` 传入）；不直接执行命令、不读写远程状态。
