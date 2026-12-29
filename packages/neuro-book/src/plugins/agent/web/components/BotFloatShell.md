---
标签: [state:local]
标题: QQ 式双栏独立沟通浮窗壳
别名: ["双栏对话浮窗", "QQ float shell"]
---

# BotFloatShell

对话视图独立浮窗态的 QQ 式双栏暖纸外壳（[`ui/workbench-layout.md`](../../../../../../../docs/specs/ui/workbench-layout.md) 输出 51）：宽窗（`≥ 640px`，默认 `840×620px`）左侧常驻 236px 暖纸搭子与聊天名单栏、右侧为完整聊天主区；拉窄至 `< 640px` 时自动优雅退回单栏，左名单收成左上角抽屉开关按需滑出，并支持一键“停靠回右栏”。

## 布局

- **宽窗态（`width ≥ 640px`）**：横向双栏。左栏宽 236px（`--bg-sidebar` 暖底 + 1px `--divider` 右分界线，不套双层边框），顶部留 36px 可拖动标题带（`data-window-drag`）；右主区 `flex: 1; min-width: 0`（`--panel-surface` 暖白纸面）承载完整聊天流与输入框。
- **窄窗态（`width < 640px`）**：自动切单栏（`data-float-mode="narrow"`）。左栏收起，对话头最左端出现抽屉按钮（`data-float-roster-toggle`，有其他搭子等你处理时右上角亮克制暖橙提示点），右主区借 `--acv-head-inset-start` 给该按钮留出精确位置；点开后左侧名单以浮层抽屉（`min(264px, calc(100% - 48px))`、`--elevation-dialog` 投影）配轻遮罩盖在对话上，选完、点遮罩或按 `Escape` 自动收起。
- 当宿主未自带停靠按钮（例如独立浮窗场景或 Lab）且 `dockable` 为真时，右上角头带中显示一键“停靠回右栏”按钮（`data-float-dock`），同步经 `--acv-head-inset-end` 为聊天头留位。

## 交互

- 顶栏左、右两侧空白均标 `data-window-drag`，可拖动整扇浮窗移动。
- 窄窗态抽屉开关带 `aria-expanded`、`aria-controls`；打开抽屉后按 `Escape` 或点遮罩关闭抽屉并把焦点还回抽屉按钮。
- 窗口从窄拖宽回到 `≥ 640px` 时自动关闭临时抽屉并恢复常驻双栏。

## 数据

```ts
type Props = {
    /** 为 false 时透传插槽内容、不画双栏壳（供宿主在停靠态与浮窗态之间切换时不卸载聊天区）；缺省 true。 */
    active?: boolean;
    /** 窄窗退回单栏的宽度阈值（px）；缺省 640。 */
    narrowBelow?: number;
    /** 宽窗态左名单栏宽度（px）；缺省 236。 */
    sidebarWidth?: number;
    /** 左栏顶头可拖区域文案（如“搭子与聊天”）；必填。 */
    sidebarTitle: string;
    /** 窄窗态打开名单抽屉按钮的可访问名；必填。 */
    openRosterLabel: string;
    /** 窄窗态关闭名单抽屉按钮的可访问名；必填。 */
    closeRosterLabel: string;
    /** 是否有其他搭子等你处理（窄窗态在抽屉按钮右上角亮提示点）；缺省 false。 */
    waitingOthers?: boolean;
    /** 是否由本壳层绘制右上角“停靠回右栏”按钮（工作台浮窗自带时传 false）；缺省 false。 */
    dockable?: boolean;
    /** “停靠回右栏”按钮提示与可访问名；`dockable` 为真时生效。 */
    dockLabel?: string;
    /** 外部显式给定容器宽（px，供测试或定宽场景使用）；不给时用 ResizeObserver 测量自身。 */
    containerWidth?: number | null;
};

type Model = {
    /** 窄窗态左侧抽屉是否展开；可选受控。 */
    drawerOpen: boolean;
};

type Emits = {
    (event: "dock"): void;
    (event: "update:narrow", narrow: boolean): void;
};

type Slots = {
    /** 左侧常驻名单或窄窗抽屉里的内容（通常是 `AgentMessagesList`）。 */
    sidebar(): unknown;
    /** 右侧完整聊天主区（通常是 `ConversationHost` 与 `ContactCover`）。 */
    default(): unknown;
};
```

没有 expose；attrs 落在根节点。可观察属性：`[data-bot-float-shell]`、`[data-float-mode="wide" | "narrow"]`、`[data-float-sidebar]`、`[data-float-main]`、`[data-float-roster-toggle]`、`[data-float-drawer]`、`[data-float-dock]`。

## 状态

- 抽屉滑入与遮罩淡入使用 `--motion-move` / `--motion-fast` 与 `--ease-layout`；减弱动效时取消位移与过渡。

## 不支持

- 不持有会话状态、不另建 `SessionHost`；所有会话与外部 Agent 状态完全由宿主经插槽共享。

## 隐藏通道理由

- `state:local`：容器宽度的 `ResizeObserver` 测量值与抽屉按钮焦点归还引用。
