---
标签: []
别名: ["表单定值", "定值小块", "Choice Group"]
---

# ChoiceGroup

`ChoiceGroup` 用于表单、设置项与浮层里的离散定值单选（例如明暗外观、正文字体、代理方式、写入意图、格式选择）。它没有统一底槽，每一项是分开的独立小块：未选中时轻退为浅底细框，选中时单独浮起为亮纸片并描一圈克制的强调色边。

与同类零件的分工：表单里少量离散值且选项无长说明用 `ChoiceGroup`；带说明或需竖排的单选用 `RadioGroup`；动态多选项、排序或时间窗用 `Select`；界面内容换看法用 `ViewSwitch`。详见[同类零件的分工](../../../docs/ui-development-spec.md#42-同类零件的分工)与[`docs/specs/ui/forms.md`](../../../../docs/specs/ui/forms.md)。

## 布局

- 根节点没有外框与底槽，默认 `inline-flex flex-wrap items-center` 排列，项间 `var(--space-3)`（6px），窄屏下整块自然换行、不截字也不横向溢出；`fullWidth` 时占满父容器等宽排开。
- 尺寸档：
  - `sm`：高 `--control-h-sm`，水平内边距 `10px`，字号 `--text-xs`，圆角 `--radius-control`；
  - `md`（默认，与 `Input`、`Select` 同高）：高 `--control-h-md`，水平内边距 `12px`，字号 `--text-sm`，圆角 `--radius-button-md`；
  - `touch`：高 44px（定值，不取主题密度），水平内边距 `14px`，字号 `--text-md`，圆角 `--radius-button-md`。
- 状态外观：
  - 未选中：`.nb-ui-choice-idle`（`--bg-sidebar` 底色与柔和边框），文字 `--text-secondary`，图标 `--text-muted`；
  - 悬停（未选中、非禁用、非只读）：浅叠层加微深边框，文字转 `--text-main`；
  - 选中：`.nb-ui-plate-lift`（亮纸面、强调色柔和边框与轻抬升投影），文字 `--text-main` 加粗（`--weight-strong`），图标转 `--accent-main`；
  - 出错（`invalid` 或 `Field` 上下文出错）：每块外框以 `--status-danger` 描红，根写 `aria-invalid="true"`。
- **零布局跳动**：标签使用 `.nb-ui-bold-stable` 预占粗体宽度，计数使用 `tabular-nums`，边框始终占 `var(--border-w)`；切换选中时旁边每一项的位置与宽度不变。

## 交互

- 完整遵守表单控件统一合同（[`docs/specs/ui/forms.md`](../../../../docs/specs/ui/forms.md) 输出 26–28）：
  - 放在 `Field` 组形态（`group: true`）里时，根节点承接 `id`、`aria-labelledby`、`aria-describedby`、`aria-required`、`aria-invalid`；不经 `Field` 也可通过 props 独立设置。
  - `modelValue` 可选，不传、为 `undefined` 或不匹配任何选项时安全显示为全未选中，Tab 停在第一个启用项；当前值对应禁用项时同样停在第一个启用项；整组停用时无停靠点。
- 根节点为 `role="radiogroup"`，每项为 `role="radio"`，写 `aria-checked` 与 roving `tabindex`。
- 键盘支持 `ArrowLeft`、`ArrowRight`、`ArrowUp`、`ArrowDown`、`Home`、`End` 循环移动并选中（跳过禁用项），同时移动焦点。
- 只读（`readonly`）：根写 `aria-readonly="true"`，可聚焦；点击与方向键都不发出 `update:modelValue`，方向键仅移动焦点；悬停不变色、按下不缩放。
- 禁用（`disabled`）：整组透明降至 45%，所有选项禁用且不可聚焦；单项禁用（整组未禁用时）透明降至 35% 并跳过键盘漫游。
- 焦点环默认 `outer`（`.nb-ui-focus-ring-offset`），贴边容器可传 `focusRing="inset"`。

## 状态

状态过渡均消费 `--motion-fast` 与 `--ease-layout`（属性限定 `background-color, border-color, color, box-shadow, transform, opacity, outline-color`，不使用 `transition-all`）：

- 未选中 ↔ 悬停 ↔ 选中：底色、边框色、柔和投影与文字/图标色按 `--motion-fast` 过渡；各块位置与宽度不变。
- 按下：非禁用、非只读时缩放至 `0.975`，`prefers-reduced-motion: reduce` 下收为无缩放。
- 出错：每块描红边，不改外框几何。
- 空选项：不渲染选项块，根组保留。
- 加载：无内置加载状态。

## 数据

```ts
export type ChoiceGroupValue = string | number | boolean | null;
export type ChoiceGroupSize = "sm" | "md" | "touch";

export type ChoiceGroupOption = {
    /** 选项值；必填，应唯一 */
    value: ChoiceGroupValue;
    /** 可见标签；仅有图标时可省略，此时应传 title 作为可访问名称 */
    label?: string;
    /** 前置线条图标类名（i-lucide-*） */
    iconClass?: string;
    /** 可选计数，等宽数字渲染 */
    count?: number | string;
    /** 是否禁用该项；默认 false */
    disabled?: boolean;
    /** 原生 title 与可访问名称；默认回退到 label */
    title?: string;
    /** 透传到按钮的 data-testid */
    testId?: string;
};

type ChoiceGroupProps = {
    /** 当前选中值；可选、受控 */
    modelValue?: ChoiceGroupValue;
    /** 选项列表 */
    options: readonly ChoiceGroupOption[];
    /** 组的可访问名称；空时不写 aria-label */
    ariaLabel?: string;
    /** 尺寸档；默认 "md" */
    size?: ChoiceGroupSize;
    /** 占满父容器宽度；默认 false */
    fullWidth?: boolean;
    /** 整组禁用；默认 false */
    disabled?: boolean;
    /** 只读；默认 false */
    readonly?: boolean;
    /** 出错状态与描红外观；与 Field 上下文取或 */
    invalid?: boolean;
    /** 必填；与 Field 上下文取或 */
    required?: boolean;
    /** 补充描述元素 id（空格分隔），与 Field 描述拼接 */
    describedby?: string;
    /** 焦点环样式："outer"（默认）或 "inset" */
    focusRing?: FocusRingStyle;
    /** 单项覆盖类（经 cn() 合并） */
    itemClass?: string;
    /** 选中项覆盖类（经 cn() 合并） */
    activeItemClass?: string;
};

type ChoiceGroupEmits = {
    (event: "update:modelValue", value: ChoiceGroupValue): void;
};

type ChoiceGroupSlots = {
    /** 选项前缀插槽，传入时替代 iconClass */
    "option-prefix"?(props: {option: ChoiceGroupOption; selected: boolean}): unknown;
};
```

## 不支持

- 不支持多选（多选用 `CheckboxGroup`）。
- 不支持带长说明行的选项（请使用 `RadioGroup`）。
- 不支持“只移焦点、回车才选”的手动激活模式。
