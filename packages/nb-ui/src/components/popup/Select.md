---
标签: [state:local, state:inject, env:portal]
---

# Select

`Select` 是可主题化的单值下拉选择控件。它把选项的 label、描述、图标或状态点渲染到可滚动的 Reka Select 浮层中，支持受控字符串值、禁用选项、固定向上/向下或自动碰撞定位；与原生 `<select>` 不同，浮层内容属于组件库 DOM，可以统一应用 nb-ui 材质、尺寸和滚动条。

## 布局

触发器默认全宽，左侧显示当前选项的状态点/图标和 label，右侧显示旋转的下拉箭头。调用方传入 `class` 时，组件在类名层合并并让调用方的原子宽度类覆盖默认 `w-full`；其他 attrs 也显式落到触发器。组件的根不是单个元素，父组件的 `<style scoped>` 规则匹配不到触发器（`:deep()` 与全局样式可以），要定一个具体宽度用 `width`（数字按 px，行内样式，压过 `w-full` 与宽度类），它在 flex 行里仍会收缩，不想收缩时另加 `shrink-0`。选项是弹出列表共用的一行（`.nb-ui-menu-item`，行高 `--menu-item-h`、字号 `--menu-item-font`，除触控档外与触发器尺寸无关）；`description` 放在同一行右侧的次要文字，放不下时先截它，所有项一样高。勾与图标共用左侧一列：选中项画勾（替代它的图标或状态点），其它项画自己的图标或状态点，名称左边对齐；底色与字重不变；高亮（悬停与键盘当前项）是中性叠色。

`size="md"`（缺省）使用标准控件高度与字号，`size="sm"` 使用紧凑高度。`size="touch"` 是触控档：触发器高 44px、字号取 16px 与 `--text-lg` 中大的那个，展开的列表里每一行也是 44px、同样的字号。浮层与触发器相距 7px，留出触发器聚焦光圈的位置，默认按触发器宽度设置最小/固定宽度；长列表在内部视口滚动：项超过 8 个时视口截在第 9 项的中间、露出半项提示还能滚（按真实盒子量，分隔线与换行项照实计入），不超过 8 个时取自然高度；外框按可用空间夹紧，空间不够时视口跟着收矮；打开时停在选中项上。可滚动时显示可拖动的悬浮胶囊滑块。

`variant="inline"` 是嵌进别的字段外框里的小选择（“之后 ▾ 某一拍”）：没有外框与底，高 24px，圆角取 `--radius-inline` 与控件圆角减 2px 中大的那个，字号继承所在字段，宽度随内容；悬停铺 `--text-main` 8% 的底，打开时 12%，聚焦环同其它行内控件；箭头 12px。`size`（含 `touch`）在这个外观下不起作用；`invalid` 只写 `aria-invalid`，出错的外观由外层字段负责；`readonly` 只去掉箭头。浮层宽度至少 10rem，不夹成触发器那几十像素。

`390×844` 下触发器仍是一行，label/description 在选项内截断；浮层通过 Popper 碰撞避让收进视口，不锁定页面背景指针事件，也不锁定 body 滚动。

## 交互

- 点击或使用上游 Select 键盘操作打开、漫游和关闭选项浮层。
- 选择可用项时发出 `update:modelValue`，payload 是选项的 `value` 字符串；未知或非字符串的上游值回退为空字符串。
- 选项的 `value` 可以是空字符串（“不限”“未退役”）：`modelValue` 为 `""` 时触发器显示这一项的名称，永远没有占位，`required` 也永远满足（“没选”与“选了不限”在值上分不开）；选它发出 `""`。没有空值选项时 `""` 仍表示没选、显示占位。上游的 `SelectItem` 拒绝空串（空串在它那里是“清除选择”），组件内部把空串换成保留值 `__nb-ui:empty__` 再交给它，选项值不得等于这个保留值（等于时控制台警告）。这一路由组件自己画隐藏输入框提交 `name`（禁用时一并禁用），没有原生下拉框带来的浏览器自动填充与 `required` 校验。
- 收起的触发器上按字母或数字键直接选中匹配的项（同原生下拉框），只读时不改值。
- `dropdownDirection="up"` 固定从触发器上方打开，`"down"` 固定从下方打开，`"auto"`（默认）允许上游根据碰撞翻转；固定方向不允许侧向翻转。
- `disabled` 禁用触发器；选项自身的 `disabled` 禁止选择并降低不透明度。
- `hideCheckmark` 不画勾，不改变选择行为：选项都没有图标时不留左侧一列，有图标时选中项照常显示自己的图标；选中项在浮层里因此没有标记，只适合触发器本身已经显示当前值的场合。
- 触发器获得焦点时发出 `focus`。浮层收起（选中、Escape、点外面）后焦点丢着（在 body 上）时还给触发器；已经落到别的元素上的不抢。不用上游的还法：它不看焦点在哪就还，触发器的焦点环会闪一下。
- 浮层列表可滚动；拖动悬浮滑块时指针捕获在滑块上，松开、取消或视口卸载时结束，不监听窗口。

## 数据

```ts
export type SelectSize = "sm" | "md" | "touch";
export type SelectDirection = "auto" | "up" | "down";
export type SelectVariant = "field" | "inline";

export type SelectOption = {
    /** 主标签；必填。 */
    label: string;
    /** 发给 update:modelValue 的值；必填且应在 options 中唯一；可以是 ""（见“交互”），不得等于保留值 "__nb-ui:empty__"。 */
    value: string;
    /** 选项说明，显示在同一行右侧；默认 undefined。 */
    description?: string;
    /** i-lucide-* 图标 class；与 tone 同时给时画色点；默认 undefined。 */
    iconClass?: string;
    /** 前导列画一个这个语调的色点，颜色取主题状态色（neutral 用 --text-muted，accent 用 --accent-main，其余用 --status-*）；与 iconClass 同时给时色点优先；默认 undefined。 */
    tone?: "neutral" | "accent" | "info" | "success" | "warning" | "danger";
    /** 禁止选择该项；默认 undefined/false。 */
    disabled?: boolean;
};

type SelectProps = {
    /** 当前选项 value；受控字符串，默认 ""。 */
    modelValue?: string;
    /** 选项列表；必填。 */
    options: SelectOption[];
    /** 触发器 id；空时优先使用 Field 上下文 id，默认 ""。 */
    id?: string;
    /** 原生 name；空时不设置 name，默认 ""。有值为 "" 的选项时由组件自己提交真实的值（隐藏输入框）。 */
    name?: string;
    /** 没有匹配选项时的占位文字；默认 ""。 */
    placeholder?: string;
    /** 控件尺寸；默认 "md"。 */
    size?: SelectSize;
    /** 触发器的宽（数字按 px，或任意 CSS 长度）；不给就撑满父容器。 */
    width?: string | number;
    /** 浮层方向；默认 "auto"。 */
    dropdownDirection?: SelectDirection;
    /** 禁止打开和选择；默认 false。 */
    disabled?: boolean;
    /** required 语义；默认 false，并与 Field required 合并。 */
    required?: boolean;
    /** 出错外观与 aria-invalid；默认 false，与 Field 上下文的出错取或。 */
    invalid?: boolean;
    /** 只读：触发器可以聚焦、写 aria-readonly，不打开浮层；默认 false（docs/specs/ui/forms.md 输出 28）。 */
    readonly?: boolean;
    /** 是否隐藏选中勾选标记；默认 false。 */
    hideCheckmark?: boolean;
    /** 外观；默认 "field"。"inline" 见“布局”。 */
    variant?: SelectVariant;
};

type SelectEmits = {
    /** 选择变化时发出；value 是字符串，非字符串上游值回退为 ""。 */
    (event: "update:modelValue", value: string): void;
    /** 触发器获得焦点时发出。 */
    (event: "focus", event: FocusEvent): void;
};

type SelectSlots = {
    /** 触发器左侧内容；selected 是当前匹配的 SelectOption 或 undefined。 */
    leading?: (props: {selected: SelectOption | undefined}) => unknown;
};
```

`modelValue` 是受控值：组件把它传给 `SelectRoot`，选择后只发出 `update:modelValue`，不在组件内保存选中值。`options` 没有默认值且必须提供。组件不提供 `defaultValue`、`open` 或 `v-model:open`；浮层开关由上游 Select 内部维护。

组件没有 expose API，也没有默认 slot。组件显式关闭 attrs 自动继承：调用方的 `class` 经 `cn` 合并到触发器并可覆盖默认宽度，除 `class` 外的 attrs（例如 `aria-label`、`data-*`）转发到触发器；它们不会落到 Select 浮层或选项节点。`leading` slot 只替换触发器左侧状态点/图标区域，不替换选项列表。

## 状态

- **默认/空值**：触发器显示 placeholder；无匹配 `modelValue` 时也按空选择处理，选项列表仍可打开；`options=[]` 时没有选项行，也不显示自定义空状态。
- **已选值**：显示匹配选项的 label，并按 `tone` 色点优先、否则 `iconClass` 显示前导标识；浮层中该项显示勾选标记（除非 hideCheckmark）。
- **禁用**：触发器不可操作；单个 disabled 选项保留在列表中但不可选。
- **错误**：Field 的 invalid 上下文使触发器使用错误样式并设置 `aria-invalid`、`aria-describedby`；required 与字段上下文取逻辑或。
- **长列表**：浮层内部可滚动；内容超出视口时显示拖动滑块和渐隐提示。
- **只读**（`readonly`）：触发器可以聚焦（Tab 与点击都行），写 `aria-readonly`；Enter、空格、方向键、逐字查找与点击都不打开浮层、不改值；光标不变成手形。外观是锁着的样子：虚线边、底色比字段下沉一点（`--text-main` 5% 叠在 `--control-surface` 上）、字用次要色、不画下拉箭头，也不给箭头留位置（文字可以用到右边的内边距；宽度随内容的触发器切换只读时窄一个箭头），悬停不加深边；宿主要说明为什么锁着时在 `leading` 插槽放一把锁。浮层开合由组件持有、始终受控，挂载时只读、之后改成可编辑照常能打开；变成只读时关掉已开的浮层。
- 加载中、请求错误：没有这些状态，宿主通过 disabled、options 或外围状态表达。

## 不支持

- 不支持多选、搜索输入、异步加载、分页或自由文本创建；需要这些能力时由宿主组合。
- 不支持父组件控制 open 状态或自定义 Portal 目标。
- 不支持选项级 slot、footer、empty 或 loading slot；`leading` 只作用于触发器。
- 选择事件不执行命令、不写 store、不发请求，也不替宿主修改业务数据。

## 上游边界

Reka UI 的 Select 原语负责 combobox/listbox 角色、键盘漫游、Escape/outside dismiss、焦点生命周期、受控选中生命周期与 Portal；`usePopupScroll` 与内部零件 `PopupScrollbar` 负责视口的截断高度、渐隐和悬浮滑块，`usePopoverLayer` 负责浮层层级。本组件承诺选项数据映射、字符串模型事件、触发器 attrs/slot、方向设置、主题尺寸与浮层层级；上游未由本组件显式约束的定位、键盘和 aria 细节不属于稳定合同。

## 隐藏通道理由

- `state:local`：组件使用下拉浮层 composable 持有滚动条几何、滚动端点、拖拽状态与 ResizeObserver 观察结果。这些是本次浮层实例的临时呈现状态，组件销毁即丢失，不替代父组件的选中值。
- `state:inject`：浮层层级经 `usePopoverLayer` 通过 `NB_POPOVER_Z_INDEX` 可选读取 `ModalDialog` 的窗口层级，使窗口内下拉菜单压在窗口表面之上；未注入时回退到公共 popover 层级。Field 的字段语义上下文也通过 `useFieldContext` 可选读取，但不读取业务 store。
- `env:portal`：`SelectPortal` 将选项浮层移出触发器所在 stacking context，避免被表单或面板裁剪；组件不暴露自定义目标，目标与缺失目标行为遵循 Reka Portal。
