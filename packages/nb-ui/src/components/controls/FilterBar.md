---
标签: [state:local, state:inject]
别名: ["单行筛选", "浮纸筛选条", "Filter Bar"]
---

# FilterBar

`FilterBar` 是无底槽的单行浮纸筛选条：每项带线条图标与可选计数，始终只占一行、不折行、不横向溢出；放不下的项自动收进末端“更多”下拉菜单（“更多”按钮与菜单项均带线条图标）。当选中一个被收起的项时，末端“更多”原地浮起并显影为该选中项，前排各项的数量、位置与宽度保持不变。

## 布局

- 根节点为单行 `flex-nowrap` 容器，无背景槽、无外边框，项间 `var(--space-1)`（2px），`width: 100%; min-width: 0; max-width: 100%`。
- 尺寸档：
  - `sm`（默认）：高 `--control-h-sm`（与同排 `Select sm`、`Switch sm` 同高），字号 `--text-xs`，圆角 `--radius-control`；
  - `md`：高 `--control-h-md`，字号 `--text-sm`，圆角 `--radius-button-md`；
  - `touch`：高 44px（定值），字号 `--text-md`，圆角 `--radius-button-md`。
- 每项由 16×16 线条图标、零跳动标签（`.nb-ui-bold-stable`）与可选等宽计数（`tabular-nums`）组成；未选中透明底（预留 `var(--border-w)` 透明边），悬停显 6% 正文色轻底，选中浮起 `.nb-ui-plate` 亮纸片且图标转为 `--accent-main`。
- **单行打包与前排零挪位**（`filter-bar-pack.ts`）：
  - 组件在根内维护不可见测量层（`aria-hidden="true" inert`，不含交互角色或 `id`），实测各项以选中态渲染的宽度以及“更多”按钮的宽度；
  - 全部放得下时不显示“更多”；
  - 放不下时，按收起集合里最宽一项的“更多显影宽”与“更多闲置宽”的最大值预留末端宽度，再确定前排可见项数 `k`；该计算与当前选中值无关，因此无论点选前排或“更多”菜单中的任何一项，前排各项既不增删也不移动。
  - 若极窄容器连首项加“更多”也超过可用宽，保底保留首项并允许按钮收缩省略文字，确保单行不横向溢出。
- **0 条隐藏（`hideEmpty`）**：开启后，`count === 0` 且当前未选中的项不渲染（也不计入“更多”）；若用户当前正好停在该项上（例如叠加其他筛选后条数归零），该项保留以免脚下踏空。
- **数字防跳动**：同组存在计数时，数字槽消费 `tabular-nums` 并按组内最大数字位数预留最小宽度（至少 `2ch`），数字变化时不推动右侧相邻项。
- **“更多”菜单**：基于浮层基座 `.nb-ui-popover-surface` 与 `.nb-ui-menu-surface`（消费 `usePopoverLayer` 与 `usePopupScroll`），每项为 `role="menuitemradio"`，左侧始终保留该项的线条图标（选中时转为 `--accent-main`），右侧显示勾选标记与等宽计数。

## 交互

- 根节点为 `role="group"`，提供 `aria-label`（来自 `ariaLabel`）。
- 前排每项为原生 `<button type="button">` 写 `aria-pressed="true" | "false"`；“更多”按钮写 `aria-haspopup="menu"`、`aria-expanded`，并在显影收起项时同步给出清晰的可访问名称。
- **键盘导航**：前排可见项与末端“更多”按钮构成一套 roving tabindex 序列：
  - `ArrowLeft` / `ArrowRight`、`Home` / `End` 在所有启用的可见按钮之间循环移动焦点；
  - `Enter` / `Space` 选中当前聚焦的筛选项或展开“更多”菜单；
  - 焦点在“更多”按钮上按 `ArrowDown` 直接打开菜单并把焦点移入菜单项；
  - 菜单内支持 `ArrowUp` / `ArrowDown`、`Home` / `End`、`Enter`、`Escape`，选中或按 `Escape` 关闭后焦点归还“更多”按钮（点外部关闭时不抢焦点）。
- 焦点环默认 `outer`（`.nb-ui-focus-ring-offset`），贴边工具栏可传 `focusRing="inset"`。

## 状态

所有状态变化过渡均消费 `--motion-fast` / `--motion-base` 与 `--ease-layout`（不使用 `transition-all`）：

- 未选中 ↔ 悬停 ↔ 选中：背景色、发丝边框、柔和投影、文字与图标色按 `--motion-fast` 过渡；宽度与周围项位置不变。
- “更多”展开 / 收起：浮层消费 `.nb-ui-popover-motion`，箭头旋转按 `--motion-base` 过渡；`prefers-reduced-motion: reduce` 下箭头与按压缩放取消位移/旋转。
- 禁用：整组停用时透明降至 45%、全部按钮与菜单不可操作；单项禁用时透明降至 35% 并跳过键盘漫游。
- 只读：按钮与“更多”菜单均不可改值，可聚焦浏览。
- 空选项：不渲染按钮与“更多”，根容器保留。

## 数据

```ts
export type FilterBarValue = string | number | boolean | null;
export type FilterBarSize = "sm" | "md" | "touch";

export type FilterBarOption = {
    /** 筛选项值；必填，应唯一 */
    value: FilterBarValue;
    /** 筛选项名称；必填 */
    label: string;
    /** 线条图标类名（i-lucide-*）；建议每项必传 */
    iconClass?: string;
    /** 计数；开启 hideEmpty 时 count === 0 且未选中会被隐藏 */
    count?: number;
    /** 是否禁用；默认 false */
    disabled?: boolean;
    /** 原生 title 与可访问名称补充；默认回退到 label */
    title?: string;
    /** 透传到按钮的 data-testid */
    testId?: string;
};

type FilterBarProps = {
    /** 当前选中值；受控 */
    modelValue: FilterBarValue;
    /** 筛选项列表；顺序决定前排优先顺序 */
    options: readonly FilterBarOption[];
    /** 筛选条的可访问名称 */
    ariaLabel?: string;
    /** 尺寸档；默认 "sm" */
    size?: FilterBarSize;
    /** 隐藏 count === 0 且未选中的项；默认 false */
    hideEmpty?: boolean;
    /** “更多”按钮文案覆盖；默认取 nb-ui 本地化文案 */
    moreLabel?: string;
    /** “更多”按钮闲置态图标；默认 "i-lucide-ellipsis" */
    moreIconClass?: string;
    /** 整组禁用；默认 false */
    disabled?: boolean;
    /** 只读；默认 false */
    readonly?: boolean;
    /** 焦点环样式："outer"（默认）或 "inset" */
    focusRing?: FocusRingStyle;
    /** 单项覆盖类（经 cn() 合并） */
    itemClass?: string;
    /** 选中项覆盖类（经 cn() 合并） */
    activeItemClass?: string;
};

type FilterBarEmits = {
    (event: "update:modelValue", value: FilterBarValue): void;
};
```

## 不支持

- 不支持多选（如需多条件叠加请使用 `CheckboxGroup` 或独立开关）。
- 不支持多行折排：超出单行宽度的项一律收进末端“更多”。

## 隐藏通道理由

`state:local`：“更多”菜单展开态与实测溢出可见数仅属于组件内部交互与布局计算。`state:inject`：未传 `moreLabel` 时经 `useUiText()` 读取本地化的“更多”及菜单读屏名称。
