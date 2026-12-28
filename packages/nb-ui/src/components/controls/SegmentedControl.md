---
标签: []
---

# SegmentedControl

`SegmentedControl` 用紧凑的互斥选项在少量固定模式之间切换，例如列表/网格或显示范围。它将当前选项表现为一组 radio 按钮，并以滑动指示块强调选中项；它不承载对应的内容面板。

`SegmentedControl` 换模式：内容还是同一份，换个看法；也用于表单里三项以内、选项没有说明的单选。换去处用 `Tabs`，带说明或要竖排的单选用 `RadioGroup`；其余见[同类零件的分工](../../../docs/ui-development-spec.md#42-同类零件的分工)。

## 布局

根节点是一道浅槽（`.nb-ui-trough`：半透明描边加 7% 正文色的底，圆角 `--radius-control`）。各段等宽，选中指示块位于选项下方，宽度与一段相同、按整段平移。前缀（图标或调用方画的内容）、标签、可选提醒点与可选计数在同一项内排列；前缀、标签、提醒点与计数之间是 6px 间距，高度由调用方内容自己控制（建议不超过 14px，段高不随它撑开）。提醒点是 6px 圆点（缺省 `--status-danger`，可选 `warning`、`info`、`accent`），用于提示该分段下有未完成或出错项；它不单独改写段高，并把提醒文字拼入选项的可访问名称与悬停提示。整组的高度对齐同档控件：`sm` 等于 `--control-h-sm`，与同档的 `Button`、`Select`、`IconButton` 放在一行时同高；`md` 等于 `--control-h-md`，与输入框、常规按钮并排时用（表单里的分段用这一档）；`xs` 是 24px，与 `IconButton` 的 `xs` 同高；`touch` 是触控档，整组高 44px（定值，不取主题令牌），每段的点按区上下补到 44px，标签字号取 `--text-md`；`keys` 外观下每键高 44px。

`variant="keys"` 不同：没有底座、指示块与分隔线，键铺满一行、等宽、键与键之间 8px；每个键高 40px、分隔线色的细框、圆角 `--radius-menu`、底是面板色，文字 `text-base`、等宽数字。悬停时没选中的键底换成 `--bg-hover`；选中的描 `--accent-main`、加一层 10% 的强调色底，数字取强调色、加粗；底色、边框与文字的变化走 `--motion-fast`。用于 1 到 5 分这类等距刻度（问卷的评分）。不支持 `wrap`，同时给时退回 `solid`。语义、键盘、只读、停用与别的外观相同。

指示块是槽里的一张纸（`.nb-ui-trough-paper`：`--bg-panel` 加 `--elevation-raised` 与一圈 0.5px 的细影），选中项文字取正文色（w00066 t17 定稿，原来是 `--accent-main` 实底；实底只留给左栏选中与主按钮）。纸与各段的圆角从槽推出：`max(2px, --radius-control − 2px − --border-w)`，与槽同心。切换时指示块的平移与变宽过渡取 `--motion-move` 与 `--ease-layout`，连续滑向目标项。相邻两项之间有一条细竖线分隔；选中项两侧的竖线隐去，不和指示块叠在一起。

段宽规则：

- 宽度随内容（缺省）：每段取最宽一段的自然宽度，组宽是段数乘以最宽一段，再加内边距与边框；每段标签完整显示。
- 给了宽度（`fullWidth` 占满父容器，或宿主给根节点定宽）：各段平分这个宽度，标签放不下时截断。
- 父级比组的自然宽度窄：组不超出父级，各段一起收窄，标签截断而不撑开布局。

不按各段自己的宽度排：指示块的宽度与位移按「一段」计算，段宽不一时它对不上选中项。`wrap` 时不适用上面的等宽规则：各段按自己标签的宽度排，一行放不下就整段换到下一行，没有滑动指示块，选中项自己画同样的纸；段与段之间靠 2px 间距分开，不画竖线（换行后行尾的竖线会悬着）。只有单独一段就比容器宽时，这一段仍收窄、截断标签。

### 浮起的外观（`variant="raised"`）

浅轨道（`--text-main` 6% 的底、无描边），当前项是一块浮起的面板色（`--bg-panel` 加 `--elevation-raised`），字用 `--accent-text`，不铺满蓝，没有分隔竖线；滑动、段宽与键盘都同默认外观。给有序档位这类“不是在换模式”的选择用（思考档），不用于换模式。

- 不支持 `wrap` 与 `count`：任一同时给出时退回默认外观（换行时各段自己画选中底，计数徽章挤占浮起那块的留白，两者在浮起的外观下没有画法）。
- 三个主题下都要读得出当前项：`--elevation-raised` 在 editorial 是 `none`，当前项只靠面板色与轨道的明度差与强调色字区分；暗色下面板色比轨道亮。验收看三个主题 × 亮暗的截图表。

### 跟随来的当前值（`inherited`）

当前值只是“跟随”某个默认来的、不是用户明确选的时，`inherited` 把当前项画成强调色细框（滑块退成 55% 强调色的 1px 内框、透明底，字用 `--accent-text`），默认与浮起的外观都适用。只改外观：`aria-checked` 仍为真，读屏会说“已选中”，所以调用方要用 `describedby` 说明这是跟随来的（例如“跟随主力的默认：高”）。点当前项或用方向键选中它都照常发出 `update:modelValue`，调用方借此把它钉成明确选择；`inherited` 与 `wrap` 同时给出时选中项只改字色，没有细框。

在 `390×844` 下默认不换行；若段数乘以最宽一段超过可用空间，标签会截断，应设置 `wrap` 或缩短选项文字。`fullWidth` 只改变组宽度，不会改变每项均分指示块的计算方式。

## 交互

- 点击启用的选项时发出 `update:modelValue`；值由父组件持有，组件不维护选择状态。
- 按下选项时该项缩小到 0.96；只读和禁用时不缩。
- 禁用选项不会响应点击或键盘导航。方向键 Right/Down 前进，Left/Up 后退，Home/End 跳到首/末个启用项；移动会循环并发出新值，同时把焦点移到目标选项。
- `modelValue` 不对应任何选项时（例如当前尺寸是手动拖出来的、不属于任何预设）一个都不选中，键盘进入时停在第一个启用项；对应的是停用项时同样停在第一个启用项；方向键向后从第一项、向前从最后一项开始。
- 焦点环画在整道槽外：隔一道缝的实线（`.nb-ui-focus-ring-offset-within`），各段自己不画；方向键即选中，焦点所在就是那张纸。只读时方向键只移焦点、纸不动，焦点所在的段另画一圈内嵌焦点线。`keys` 外观没有槽，每个键自己画外环。
- 键盘保持 radio 组的约定：方向键移动即选中。需要避免连续写入的调用方自己对 `update:modelValue` 做合并（思考档的选择器停 200 毫秒才写），组件不提供“只移焦点、回车才选”的模式。
- 每个选项使用 `role="radio"`、`aria-checked` 和选中项 roving tabindex；根节点为 `role="radiogroup"`，可通过 `ariaLabel` 命名；放在 `Field` 的组形态里时，根拿字段的 `id`，经 `aria-labelledby` 以字段标签为名、`aria-describedby` 接字段说明（docs/specs/ui/forms.md 输出 27）。不写 `aria-pressed`（它是切换按钮的状态，与单选的 `aria-checked` 冲突）。
- 只读（`readonly`）：根写 `aria-readonly`，选项照常可聚焦；点击不发出变化，方向键只把焦点移到相邻项、不改选中；悬停不变色、按下不缩。停用（`disabled`）：各项停用，不进 Tab 顺序（docs/specs/ui/forms.md 输出 28）。
- `title` 优先作为选项基础可访问名称和悬停提示，否则使用 `label`；给了 `indicator` 时，把 `indicator.label` 拼到选项的 `aria-label` 与 `title` 末尾，视觉圆点标记 `aria-hidden="true"`，读屏一次念出选项名与提醒原因，不重复播报。选项本身的 `iconClass` 是装饰性图标，不进入可访问名称；`option-prefix` 插槽的内容同样不会被计入名称（名称只取 `title` 或 `label`），所以只有图标没有文字的选项仍要给 `title`。

## 数据

```ts
export type SegmentedControlValue = string | number | boolean | null;
export type SegmentedControlSize = "xs" | "sm" | "md" | "touch";
export type SegmentedControlVariant = "solid" | "raised" | "keys" | "pill";
export type SegmentedControlIndicatorTone = "danger" | "warning" | "info" | "accent";
export type SegmentedControlIndicator = {
    /** 提醒点颜色语义；默认 "danger" */
    readonly tone?: SegmentedControlIndicatorTone;
    /** 读屏与悬停可见的提醒说明（必填，确保不只靠颜色传达状态） */
    readonly label: string;
};

export type SegmentedControlOption = {
    /** 右侧计数；默认不显示 */
    count?: number | string;
    /** 是否禁用该选项；默认 false */
    disabled?: boolean;
    /** 装饰图标 class；默认不显示 */
    iconClass?: string;
    /** 可选提醒点（带读屏文字）；默认不显示 */
    indicator?: SegmentedControlIndicator;
    /** 可见标签；省略或空字符串时只显示图标，这时应给 title 作可访问名称 */
    label?: string;
    /** 透传到按钮的数据测试标识；默认 undefined */
    testId?: string;
    /** 原生 title 与可访问名称；默认回退到 label */
    title?: string;
    /** 选项值；必填，应唯一 */
    value: SegmentedControlValue;
};

type SegmentedControlProps = {
    /** 当前选中值；必填、受控 */
    modelValue: SegmentedControlValue;
    /** 选项；必填，顺序决定显示顺序 */
    options: SegmentedControlOption[];
    /** radio 组可访问名称；默认空字符串（空时不设置 aria-label） */
    ariaLabel?: string;
    /** 项目尺寸：xs 24px、sm 取 --control-h-sm、md 取 --control-h-md、touch 44px；默认 "sm" */
    size?: SegmentedControlSize;
    /** 是否允许选项换行；默认 false；为 true 时不显示滑动指示块 */
    wrap?: boolean;
    /** 是否占满父容器宽度；默认 false */
    fullWidth?: boolean;
    /** 整组停用；默认 false */
    disabled?: boolean;
    /** 只读：可聚焦、交互不改值；默认 false */
    readonly?: boolean;
    /** 出错：外框描红、写 aria-invalid，与 Field 上下文的出错取或；默认 false */
    invalid?: boolean;
    /** 外观：solid 浅槽里的纸，raised 浅轨道加浮起的当前项，keys 分开的等宽按键，pill 极简胶囊/顶导场景切换条；默认 "solid" */
    variant?: SegmentedControlVariant;
    /** 当前值是跟随来的、不是明确选的：当前项只画细框；默认 false */
    inherited?: boolean;
    /** 补充说明的元素 id（空格分隔），与 Field 的说明拼在一起写进 aria-describedby；默认空 */
    describedby?: string;
    /** 必填：写 aria-required，与 Field 上下文的必填取或；默认 false */
    required?: boolean;
    /** 滑动指示块外观覆盖类（经 cn() 合并）；默认空字符串 */
    indicatorClass?: string;
    /** 选项按钮通用外观覆盖类（经 cn() 合并）；默认空字符串 */
    itemClass?: string;
    /** 选中项按钮外观覆盖类（经 cn() 合并）；默认空字符串 */
    activeItemClass?: string;
};

type SegmentedControlEmits = {
    /** 用户选择另一个启用项时发出其 value */
    (event: "update:modelValue", value: SegmentedControlValue): void;
};

type SegmentedControlSlots = {
    /**
     * 选项前缀：画在标签前，取代 iconClass 的图标；不写时退回 iconClass。
     * 给带真实颜色的色块、头像、图片这类 iconClass 画不了的前缀用。
     */
    "option-prefix"?(props: {option: SegmentedControlOption; selected: boolean}): unknown;
};
```

只有 `option-prefix` 一个插槽，没有 `expose` API。插槽对每个选项各调用一次，选中状态变化时随之重画；它不改变段的几何。外部传入的 `class` 经 `cn()` 合并到根分组 `<div>` 上，可安全覆盖圆角、内边距、背景与描边；指示块、选项与选中项分别可通过 `indicatorClass`、`itemClass`、`activeItemClass` 经 `cn()` 覆盖，便于实现极简胶囊或顶导场景切换条。其余未声明的 attribute 与 `style` 透传到根分组 `<div>` 上。选中状态严格使用 `option.value === modelValue` 比较；值应唯一，且需与支持的原始类型一致。

## 状态

- 默认：匹配 `modelValue` 的选项被标为选中并显示指示块；没有匹配项时不显示选中项或指示块。
- 禁用：单个禁用选项降低透明度并不可激活、不可由方向键选中。
- 空选项：不显示按钮或指示块，根组仍存在。
- 整组停用：整组降到 45% 透明度（同 `RadioGroup`），各项不可激活；各项不再各自变淡，选中块上的字仍读得出。
- 只读：外观与可编辑相同，只是悬停与按下没有反馈。
- 出错：外框用 `--status-danger` 描红。
- 跟随来的（`inherited`）：当前项只画细框，其余同选中。
- 提醒点（`option.indicator`）：标签右侧画 6px 语义色圆点（出现/消失直接切换，不改段高），同时把 `indicator.label` 拼进 `aria-label` 与 `title`。
- 加载：组件没有加载状态。

## 不支持

- 不支持“只移焦点、回车才选”的手动激活：radio 组没有这个约定，选中会带来写入时由调用方合并。
- `variant="raised"` 不支持 `wrap` 与 `count`（见上）。
- 不支持多选、动态搜索、替换整个选项（只有前缀位置有插槽）或在组件内保存选择。
- 不支持在 `wrap` 模式下显示连续滑动指示块。
- `count` 仅展示为计数，不隐含数据过滤或状态语义。

## 已知偏差

- 按键后聚焦目标选项时，组件以 `String(option.value)` 查找 DOM 项；当启用项使用不同类型但字符串表示相同的值（例如 `1` 和 `"1"`）时，焦点可能落到另一项。避免在同一组内混用这种可碰撞的值。
