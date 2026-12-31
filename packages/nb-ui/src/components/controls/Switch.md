---
标签: [state:local]
---

# Switch

`Switch` 是一个紧凑的二态开关，用于表达单个布尔设置的启用/停用。它把轨道、滑块和无障碍 switch 语义封装在一起，支持受控值与由组件暂存的非受控初值；与复选框组不同，它只表示一个布尔值。

## 布局

开关是固定宽高的纯圆胶囊外槽（`--radius-pill`），里面一颗纯圆的纸球沿水平方向滑动（w00066 t17 定稿）。`sm`、`md`、`lg` 分别为 32×18px、44×24px、52×28px；球离槽边 3px（1px 透明描边加 2px 内边距），球径分别为 12px、18px、22px，滑行距离是宽减去两侧 3px 再减球径。关着时槽是 16% 的正文色，开着时是 `--accent-main`；球取 `--control-knob`（缺省面板色，nbook 暗色里是接近正文色的暖纸色，免得陷进槽里）。给了 `label` 时，根是 `<label>`：文字与开关横排、竖直居中，间距 `--space-4`，文字缺省是主文字色，`labelTone: "secondary"` 时是次要色（`--text-secondary`，和旁边的小标签同一档，同 `Checkbox`），字号跟开关的尺寸：`sm` 是 `--text-xs`（放在紧凑的行里，与旁边的小标签同一档），`md`、`lg` 是 `--text-sm`；`labelPosition` 决定文字在开关前（`start`，例如“暗拍 ◯”放在一行的右端）还是后（`end`，缺省，同 `Checkbox`）。给了 `description` 时文字成两行：标题下紧跟一行说明，字号 `--text-xs`、颜色 `--text-muted`、与标题隔 2px（同 `Checkbox` 的 `description`，两处写法保持一致）；说明可以随父级宽度换行，开关在整块文字旁竖直居中；整行两端对齐（文字推左、开关推右）由调用方给根 `class`（例如 `w-full justify-between`）。没有 `label` 时只有开关本身。

在 `390×844` 窄屏中尺寸保持不变；需要与文字组合时由父级控制间距和换行，开关自身不提供滚动或折行。

## 交互

- 点击开关在开启/关闭之间切换；受控模式下通过 `update:modelValue` 请求父组件回写，非受控模式下由上游原语暂存变化。
- 键盘激活行为、焦点移动与 `role="switch"` 的语义由 Reka Switch 原语负责；焦点是隔一道缝的实线外环（`.nb-ui-focus-ring-offset`，宽 `--focus-outline-width`、缝 `--focus-outline-offset`），不改描边色。
- `disabled` 为真时不可点击或键盘激活，轨道降低透明度。
- `name` 传给原语用于表单关联；`ariaLabel` 为开关提供可访问名称，没有缺省值：缺省的名称会盖过字段标签。放在 `Field` 里时，开关的 id 取字段上下文的 `inputId`，名字经 `<label for>` 来自字段标签，`aria-describedby` 与出错时的 `aria-invalid` 也来自上下文；不在 `Field` 里时由调用方给 `ariaLabel`，或给 `label`：点文字也切换，开关经 `aria-labelledby` 以这段文字为名字（`ariaLabel` 给了时以它为准）；给了 `description` 时说明经 `aria-describedby` 并入开关的描述，排在 `Field` 上下文的描述之后；没有 `label` 时调用方自己传的 `aria-describedby` 排在最前，不被盖掉。组件挂载或卸载时不主动转移焦点。禁用时文字一起降透明度、指针是禁止；只读时文字不画成可点。

## 数据

```ts
/** `compact` 是 36×21，给弹层里一行一个的开关用。 */
export type SwitchSize = "sm" | "md" | "lg" | "compact";

type SwitchProps = {
    /** 当前布尔值；传入时受控；默认 undefined（不传时使用 defaultValue） */
    modelValue?: boolean;
    /** 非受控初值；默认 false */
    defaultValue?: boolean;
    /** 是否禁用；默认 false */
    disabled?: boolean;
    /** 出错：写 aria-invalid，轨道描红；默认 false，与 Field 上下文的出错取或。 */
    invalid?: boolean;
    /** 只读：可以聚焦、写 aria-readonly，点击与空格不切换；默认 false（docs/specs/ui/forms.md 输出 28）。 */
    readonly?: boolean;
    /** 尺寸；默认 "md" */
    size?: SwitchSize;
    /** 原生表单名称；默认 undefined */
    name?: string;
    /** 可访问名称；没有缺省值，放在 Field 里时名字来自字段标签 */
    ariaLabel?: string;
    /** 开关旁的文字；默认空字符串（只有开关）。给了时根是 <label>，点文字也切换 */
    label?: string;
    /** 文字在开关前（start）还是后（end）；默认 "end" */
    labelPosition?: "start" | "end";
    /** 文字的颜色：main 主文字色，secondary 次要色；默认 "main"。没有 label 时不起作用 */
    labelTone?: "main" | "secondary";
    /** 文字下的一行说明；默认空字符串。没有 label 时不起作用 */
    description?: string;
};

type SwitchEmits = {
    /** 开关值变化时发出；受控使用时父组件持有最终状态 */
    (event: "update:modelValue", value: boolean): void;
};

type SwitchSlots = {};
```

`modelValue` 缺省时，组件把 `defaultValue` 传给上游并使用非受控状态；传入 `modelValue` 时由父组件控制当前状态。组件没有 slot 或 `expose` API。外部 `class` 经 `cn()` 合并到活动根节点（有 `label` 时为 `<label>`，无 `label` 时为 `SwitchRoot` 轨道）；其余未声明的 attribute 与 `style` 透传到活动根节点。

## 状态

- 默认：按当前布尔值显示关闭或开启轨道，滑块在对应位置。切换时球的位移走 `--motion-move` 与 `--ease-layout`，槽色走 `--motion-base`；焦点环的颜色淡入走 `--motion-base`。
- 禁用：不可交互并降低透明度；不会发出新的值事件。
- **只读**（`readonly`）：可以聚焦（Tab 与点击），写 `aria-readonly`；点击、空格与 Enter 都不切换，不发出 `update:modelValue`；光标不变成手形。
- **出错**（`invalid` 或 Field 的出错）：写 `aria-invalid`，轨道借那 1px 边框描红，尺寸不变。
- **没给 `modelValue`**：值记在组件里，初值是 `defaultValue`；只读与可编辑之间切换后照常显示与切换。
- 加载、空数据：没有这些状态，业务反馈由父级呈现。

## 不支持

- 不支持三态、混合态。说明行只有字符串，不支持插槽、链接或逐段样式（要这些的调用方自己拼，`Checkbox` 也是这样）。
- 不支持异步切换、请求、持久化或确认流程；`update:modelValue` 只报告用户的布尔值变化。
- 不支持通过 slot 替换轨道或滑块内容；尺寸和颜色只能使用组件现有 props 与主题。

## 上游边界

Reka UI 的 Switch 原语负责 switch 角色、受控/非受控值、键盘激活和表单语义。本组件承诺尺寸、轨道/滑块视觉状态、默认可访问名称与 `update:modelValue` 映射；其余未显式约束的 DOM 和交互细节以 Reka 上游为准。

`state:local` 的理由：未传 `modelValue` 时，`defaultValue` 后的开关状态由上游原语在组件实例内持有，销毁后丢失；传入受控值时状态归父组件所有。
