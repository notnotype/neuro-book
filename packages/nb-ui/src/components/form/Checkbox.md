---
标签: [state:inject]
---

# Checkbox

`Checkbox` 是带 nb-ui 视觉样式和表单语义连接的单个复选框。它用原生 checkbox 承担浏览器键盘与表单行为，再以 18px（小号 15px）的主题化方框视觉层呈现选中、未选中和半选状态；组件既可由 `label` 提供文字，也可用默认 slot 完全替换标签内容；都不给时只画方框（例如列表行首的勾选框），名字经 `ariaLabel` 或外层 `Field` 的标签给出。

## 布局

根节点是可点击的 `label`，内部横向排列视觉 checkbox 和文字列。视觉 checkbox 按 `size`：`md`（缺省）18×18px、圆角 6px、文字 `--text-sm`；`sm` 15×15px、圆角 5px、文字 `--text-xs`，给紧凑的行（窗口的拖动条、表格行）用。方框落在标签第一行的竖直中线上（按继承来的行高算；行高比方框矮时上下各探出一点，照样居中），有 description 或标签换行时仍对齐第一行；默认插槽里的内容自己换了字号或行高时，方框仍按根的行高对齐，要对齐就把字号与行高写在根上（`class`）；文字列包含标签和可选的 description；标签很长时文字列可以随父级宽度换行，复选框本身不会被压扁。没有 `label`、`description` 与默认插槽时不画文字列，根节点只有方框，方框也不按行高下移。`390×844` 下不改变结构，描述继续位于标签下方。

真实 `<input type="checkbox">` 是屏幕阅读器可见但视觉隐藏的 peer 元素（`sr-only`，绝对定位）。根节点是定位上下文，隐藏的原生 input 跟着 label 走，聚焦它不会让外层的滚动容器跟着滚动（例如放在 nb-layout 的 `Splitter` 一格里的滚动列表）；真实浏览器验收见 `packages/nb-ui/e2e/checkbox.spec.ts`。视觉层依据 `modelValue` 与 `indeterminate` 显示勾号或短横，并依据 `Field` 上下文接收 id、required、invalid 和描述关联。

外观：文字缺省是正文色，`labelTone: "secondary"` 时是次要色（`--text-secondary`，和旁边的小标签、`Field` 的小号标签同一档；说明文字照旧是更淡的 `--text-muted`），不用调用方写样式盖。未选中是面板色底加 1.5px 的细边框，悬停时边框加深。选中与半选是 `--accent-main` 的平涂实底（不再有渐变与投影），勾号和短横取 `--text-inverse`。勾与短横画在同一个 12×12 的画布里（`sm` 缩到 10×10），画布与方框的几何中心重合（w00066 t17 定稿：偏差 0）。焦点是隔一道缝的实线外环（outline，宽 `--focus-outline-width`、缝 `--focus-outline-offset`），不改方框的边色；出错时环与边都是 `--status-danger`。底色、边色与环色的变化走 `--motion-fast`。按下时方框缩小到 0.92，禁用时不缩。

## 交互

- 点击整个 label 或使用原生 checkbox 的键盘操作切换选中状态，组件发出布尔值 `update:modelValue`。
- 当 `modelValue` 为 `"indeterminate"` 或 `indeterminate` 为 true 时显示半选短横，并把 `aria-checked` 设为 `mixed`。
- 获得原生 input 焦点时发出 `focus`，键盘聚焦时方框外画焦点环。
- `disabled` 时原生 input 不可操作，label 显示禁止光标并降低不透明度。
- `required` 传给原生 input；若外层有 `Field`，字段的 required 也会生效。

## 数据

```ts
type CheckboxProps = {
    /** 选中值；可用 "indeterminate" 表示半选；不给时组件自己记勾选（初值未勾选）。 */
    modelValue?: boolean | "indeterminate";
    /** 强制显示半选；与 modelValue === "indeterminate" 取或，默认 false。 */
    indeterminate?: boolean;
    /** 无默认 slot 时的文字；默认空字符串。 */
    label?: string;
    /** 标签下方的说明文字；默认空字符串。 */
    description?: string;
    /** 原生 input 的可访问名称；没有缺省值。只画方框时由它或外层 Field 的标签给名字。 */
    ariaLabel?: string;
    /** 原生 input id；空字符串时优先使用 Field 提供的 id，默认空字符串。 */
    id?: string;
    /** 原生 input name；空字符串时不设置 name，默认空字符串。 */
    name?: string;
    /** 禁用原生 checkbox；默认 false。 */
    disabled?: boolean;
    /** 原生 required；也会与 Field 的 required 合并，默认 false。 */
    required?: boolean;
    /** 出错外观与 aria-invalid；默认 false，与 Field 上下文的出错取或。 */
    invalid?: boolean;
    /** 只读：可以聚焦、写 aria-readonly，点击与空格不切换；默认 false（docs/specs/ui/forms.md 输出 28）。 */
    readonly?: boolean;
    /** 尺寸：md 18px 方框、--text-sm 的字；sm 15px 方框、--text-xs 的字；默认 "md"。 */
    size?: "sm" | "md";
    /** 文字的颜色：main 正文色，secondary 次要色；默认 "main"。 */
    labelTone?: "main" | "secondary";
};

type CheckboxEmits = {
    /** 原生 checkbox change 后发出；payload 始终是 boolean。 */
    (event: "update:modelValue", value: boolean): void;
    /** 原生 input 获得焦点时发出。 */
    (event: "focus", event: FocusEvent): void;
};

type CheckboxSlots = {
    /** 自定义标签内容；提供该 slot 后替换 label 的文字。 */
    default?: () => unknown;
};
```

`modelValue` 是受控值：组件根据它决定真实 input 的 `checked` 和视觉状态，不在内部保存选中值。组件不提供 expose API。未声明 attrs 会落到根 `label`，不是稳定的 input 属性透传合同；需要设置 input 的 id、name 或 required 应使用对应 props。

当 `indeterminate` 保持 true 时，点击事件仍只发出 boolean；父组件若要让控件离开半选态，需要自行更新 `indeterminate` 或传入新的 `modelValue`。

## 状态

- **默认/未选中**：显示空的视觉 checkbox。
- **选中**：`modelValue === true` 且未处于半选时显示白色勾号。
- **只画方框**：没有 `label`、`description` 与默认插槽时不显示任何文字（旧版会把勾选值写成 `true`、`false` 当文字，0.5 起去掉）；名字来自 `ariaLabel`，放在 `Field` 里时来自字段标签（经 `inputId` 与 `<label for>`），两样都没有时原生框没有可访问名称。
- **半选**：显示短横并设置 `aria-checked="mixed"`，真实 checkbox 不视为 checked；`indeterminate` prop 与字符串值任一成立即进入该状态。
- **字段错误**：从 `Field` 注入 invalid 时设置 `aria-invalid`、`aria-describedby` 并应用错误样式。
- **禁用**：不可点击、视觉降低不透明度，原生 change 不发更新事件；父组件仍可改变受控值。
- **只读**（`readonly`）：可以聚焦，输入框写 `aria-readonly`；点击与空格（原生复选框把空格变成点击）都不切换、不发出变化；光标不变成手形。
- **出错**（`invalid` 或 Field 的出错）：写 `aria-invalid`，方框描红，勾选时也压过选中色；在出错的 `CheckboxGroup` 里只描红、不写 `aria-invalid`（出错写在组上）。
- **没给 `modelValue`**：勾选记在组件里，原生框与发出的值一致；受控而调用方不采纳变化时，原生框摆回当前值。
- 加载中、空数据：没有这些状态。

## 不支持

- 不支持多选组管理、全选联动或数组值；这些逻辑应由父组件组合多个实例。
- 不提供自定义图标 slot、错误 slot 或 loading 状态。
- 不直接写入 store、浏览器存储或网络。

## 隐藏通道理由

`state:inject`：组件通过 `useFieldContext()` 可选读取外层 `Field` 提供的 `inputId`、`required`、`aria-describedby` 和 `invalid`。这些值描述的是同一字段的语义关联，由字段容器集中生成并在树内传递；若改成要求每个 checkbox 重复接收一组 props，label、错误文案与原生 input 的关联容易分叉。没有 `Field` 时 composable 返回 null，组件仍可独立使用；组件不读取共享 store。
