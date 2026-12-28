---
标签: []
别名: ["看法切换", "浮纸切换", "View Switch"]
---

# ViewSwitch

`ViewSwitch` 用于同一份内容在不同看法之间互斥切换（例如目录树 / 按分类、卡片 / 列表、行内 / 并排、拓扑图 / 时间线）。它不带灰底槽，各项直接排开，当前选中的项单独浮起为一块亮纸片；它不承载内容面板。

与同类零件的分工：换看法用 `ViewSwitch`，单行带图标并带“更多”溢出的筛选用 `FilterBar`，表单里离散定值选择用 `ChoiceGroup`，换去处用 `Tabs`；其余见[同类零件的分工](../../../docs/ui-development-spec.md#42-同类零件的分工)。

## 布局

- 根节点没有外框与底槽，默认 `inline-flex` 单行排开（`fullWidth` 时等宽铺满父容器），`max-width: 100%`，各项带 `min-width: 0`，窄屏不溢出。
- 间距：`xs` 与 `sm` 项间 `var(--space-1)`（2px），`md` 与 `touch` 项间 `var(--space-2)`（4px）。
- 尺寸与同档控件对齐：
  - `xs`：高 24px（同 `IconButton` 的 `xs`），字号 `--text-xs`，圆角 `--radius-control`；
  - `sm`（默认）：高 `--control-h-sm`，字号 `--text-xs`，圆角 `--radius-control`；
  - `md`：高 `--control-h-md`，字号 `--text-sm`，圆角 `--radius-button-md`；
  - `touch`：高 44px（定值，不取主题密度），字号 `--text-md`，圆角 `--radius-button-md`。
- 每项常态透明底并预留 `var(--border-w)` 透明边框；悬停显 6% 正文色轻底；选中态挂 `.nb-ui-plate`（亮纸面、真实发丝边框与柔影），文字用 `--text-main` 加粗（`--weight-strong`），图标转为 `--accent-main`，可选计数转为 `--accent-text`。
- **零布局跳动**：标签使用 `.nb-ui-bold-stable` 预占粗体宽度，计数使用 `tabular-nums` 且按组内最大数字位数预留最小宽度（至少 `2ch`），边框常态与选中态厚度一致；切换选中或数字在同量级内变化时，相邻每一项的位置与宽度均不变化。

## 交互

- 根节点为 `role="radiogroup"`，每项为 `role="radio"`，写 `aria-checked` 与 roving `tabindex`。
- `modelValue` 不匹配任何项或指向禁用项时，Tab 停在第一个启用项；整组停用时无停靠点。
- 键盘支持 `ArrowLeft`、`ArrowRight`、`ArrowUp`、`ArrowDown`、`Home`、`End` 在启用项之间循环移动，发出 `update:modelValue` 并同步移动焦点。
- 只读（`readonly`）：根写 `aria-readonly="true"`，选项仍可聚焦；点击不发出变化，方向键只移动焦点不改值；悬停无底色、按下不缩放。
- 禁用（`disabled`）：整组透明降至 45%，所有选项原生 `disabled`；单项禁用（整组未禁用时）该项透明降至 35% 且跳过键盘漫游。
- 焦点环按 `focusRing` 决定：默认 `outer`（`.nb-ui-focus-ring-offset`），贴边工具栏可传 `inset`（`.nb-ui-focus-ring-inset`）。
- 放在 `Field` 组形态里时，根自动承接 `id`、`aria-labelledby`、`aria-describedby`。
- `title` 优先作为选项的原生提示与可访问名称，未给时回退 `label`；仅有图标时应提供 `title`。

## 状态

状态过渡均消费 `--motion-fast` 与 `--ease-layout`（属性限定 `background-color, border-color, color, box-shadow, transform, opacity, outline-color`，不使用 `transition-all`）：

- 常态 ↔ 悬停：背景色与文字/图标色以 `--motion-fast` 过渡。
- 未选中 ↔ 选中：纸面底色、发丝边框、柔和投影与图标色以 `--motion-fast` 过渡；字重与宽度无跳动。
- 按下：非禁用、非只读时缩放至 `0.975`（`transform`），`prefers-reduced-motion: reduce` 下收为无缩放。
- 空选项：根组仍存在，不渲染按钮。
- 加载：无内置加载状态。

## 数据

```ts
export type ViewSwitchValue = string | number | boolean | null;
export type ViewSwitchSize = "xs" | "sm" | "md" | "touch";

export type ViewSwitchOption = {
    /** 选项值；必填，应唯一 */
    value: ViewSwitchValue;
    /** 可见标签；仅有图标时可省略，此时应传 title 作为可访问名称 */
    label?: string;
    /** 前置线条图标类名（i-lucide-*） */
    iconClass?: string;
    /** 可选计数，使用等宽数字渲染 */
    count?: number | string;
    /** 是否禁用该项；默认 false */
    disabled?: boolean;
    /** 原生 title 与可访问名称；默认回退到 label */
    title?: string;
    /** 透传到按钮的 data-testid */
    testId?: string;
};

type ViewSwitchProps = {
    /** 当前选中值；可选、受控 */
    modelValue?: ViewSwitchValue;
    /** 选项列表；顺序决定展示顺序 */
    options: readonly ViewSwitchOption[];
    /** 组的可访问名称；空时不写 aria-label */
    ariaLabel?: string;
    /** 尺寸档；默认 "sm" */
    size?: ViewSwitchSize;
    /** 占满父容器并等分宽度；默认 false */
    fullWidth?: boolean;
    /** 整组禁用；默认 false */
    disabled?: boolean;
    /** 只读：可聚焦但不改值；默认 false */
    readonly?: boolean;
    /** 补充描述元素 id（空格分隔） */
    describedby?: string;
    /** 焦点环样式："outer"（默认）或 "inset" */
    focusRing?: FocusRingStyle;
    /** 选项通用覆盖类（经 cn() 合并） */
    itemClass?: string;
    /** 选中项覆盖类（经 cn() 合并） */
    activeItemClass?: string;
};

type ViewSwitchEmits = {
    (event: "update:modelValue", value: ViewSwitchValue): void;
};

type ViewSwitchSlots = {
    /** 选项前缀插槽，传入时替代 iconClass */
    "option-prefix"?(props: {option: ViewSwitchOption; selected: boolean}): unknown;
};
```

## 不支持

- 不支持换行与溢出收纳：超过少量看法、或需要放不下时收进“更多”的筛选场景请使用 `FilterBar`。
- 不支持表单校验出错外观：表单离散定值请使用 `ChoiceGroup`。
