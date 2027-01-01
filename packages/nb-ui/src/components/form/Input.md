---
标签: [state:inject]
---

# Input

`Input` 是单行文本输入控件，统一提供 nb-ui 的尺寸、主题、原生输入约束和可选的前后缀/图标/清除入口。它始终以字符串作为模型值，即使 `type="number"` 也不会把输入转换成数字；与 `NumberInput` 的区别是它不提供步进按钮或数字步进逻辑。

## 布局

没有前后缀、框尾操作、图标或清除能力时，组件渲染一个全宽原生 input；启用任一扩展能力时，组件渲染带边框的控制容器，内部依次放置图标、prefix slot、可伸缩 input、清除按钮、suffix slot 与 trailing slot。输入区设置 `min-w-0`，因此长文本不会把扩展内容推出控制器。

`#suffix` 用于静态装饰、单位、状态徽标或提示图标，保留控件标准右内边距；`#trailing` 用于只管这一个框的操作按钮（例如“清除”“还原”“显示/隐藏”“保存”），收紧右内边距并自带项间小间距，让操作贴着框尾同心落位，不把框挤在外部顶短。

`size="sm"` 使用紧凑高度和字号；`size="md"`（缺省）使用标准高度。`size="touch"` 是触控档：高 44px（定值，不取主题的控件高度），字号取 16px 与 `--text-lg` 中大的那个（iOS Safari 聚焦小于 16px 的输入框会放大整页），清空按钮的点按区宽 44px；`inline` 不按 `size`。`390×844` 下扩展控件保持单行，输入文本在可伸缩区域内处理溢出。

`variant="bare"` 用在已经有外框的容器里原地编辑（例如浮层卡片里写一段注音、一条批注）：没有边框、底色、内阴影、圆角与左右内边距，聚焦时也不画高亮边框与光晕，只有光标；高度与字号仍按 `size`，与同一行的小按钮对齐。文字的左右留白由容器给。

`variant="inline"` 用在要就地编辑、平时又要像正文的字上（编辑窗口里当窗头的标题、标题下的一句话）：平时没有边框与底色，文字与容器里别的字在同一条左边线上；悬停时铺一层淡底（`--text-main` 5%），聚焦时才是字段（`--control-surface` 的底、`--focus-outline` 的边、`--focus-ring` 的光晕）。字号、字重、行高与颜色从容器继承，不按 `size`：放在标题里就是标题的样子。边框一直在（透明），左右留白用等量的负外边距抵掉，悬停、聚焦时文字不挪；容器左右要留出 `--space-4` 加边框宽的空，不要在这里裁切。框的宽度是容器宽加两侧借出的两截，写在元素的行内样式上，调用方的宽度类（`w-full` 等）不起作用；要限宽就限容器。

## 交互

- 输入或编辑原生 input 时发出 `update:modelValue`，payload 始终为字符串，保留用户输入的中间态。
- 原生 input 获得焦点时发出 `focus`。
- `clearable` 且当前字符串非空、未 disabled、未 readonly 时显示“清空输入”按钮；点击后先发出 `update:modelValue`（空字符串），再发出 `clear`。
- `disabled` 禁止输入并降低不透明度；`readonly` 保留值和焦点语义但不接受修改，同时隐藏清除按钮。
- `autofocus`、`autocomplete`、`inputmode`、`minlength`、`maxlength`、`step`、`min` 和 `max` 按原生 input 属性传入；组件不自行校验或转换这些约束。

## 数据

```ts
type InputType = "text" | "search" | "password" | "number";
type InputSize = "sm" | "md" | "touch";
type InputVariant = "default" | "bare" | "inline";

type InputProps = {
    /** 受控字符串值；默认 ""。 */
    modelValue?: string;
    /** 原生 input id；空时优先使用 Field 上下文 id，默认 ""。 */
    id?: string;
    /** 原生 input name；空时不设置 name，默认 ""。 */
    name?: string;
    /** 原生输入类型；默认 "text"。 */
    type?: InputType;
    /** 原生占位文字；默认 ""。 */
    placeholder?: string;
    /** 控件尺寸；默认 "md"。 */
    size?: InputSize;
    /** 外观；默认 "default"（带边框的字段）。"bare" 没有外框，"inline" 平时像正文、聚焦才是字段，见“布局”。 */
    variant?: InputVariant;
    /** 禁止输入；默认 false。 */
    disabled?: boolean;
    /** 只读输入；默认 false。 */
    readonly?: boolean;
    /** 原生 required；默认 false，并与 Field required 合并。 */
    required?: boolean;
    /** 出错外观与 aria-invalid；默认 false，与 Field 上下文的出错取或。 */
    invalid?: boolean;
    /** 清空按钮的读屏名称；默认“清空输入”，按显示语言覆盖。 */
    clearLabel?: string;
    /** 原生 autofocus；默认 false。 */
    autofocus?: boolean;
    /** 原生 autocomplete；默认 ""，空值不设置属性。 */
    autocomplete?: string;
    /** 前置图标 class；默认 ""；非空时启用扩展容器。 */
    iconClass?: string;
    /** 是否显示清空按钮；默认 false。 */
    clearable?: boolean;
    /** 原生 inputmode；默认 undefined。 */
    inputmode?: "none" | "text" | "decimal" | "numeric" | "tel" | "search" | "email" | "url";
    /** 原生 minlength；默认 undefined。 */
    minlength?: number;
    /** 原生 maxlength；默认 undefined。 */
    maxlength?: number;
    /** 原生 step；默认 undefined。 */
    step?: string;
    /** 原生 min；默认 undefined。 */
    min?: string;
    /** 原生 max；默认 undefined。 */
    max?: string;
};

type InputEmits = {
    /** 输入内容变化时发出；value 始终是字符串。 */
    (event: "update:modelValue", value: string): void;
    /** 原生 input 获得焦点时发出。 */
    (event: "focus", event: FocusEvent): void;
    /** 清空按钮触发时发出；紧跟在 update:modelValue("" ) 之后。 */
    (event: "clear"): void;
};

type InputSlots = {
    /** 输入区左侧内容；有内容时启用扩展容器。 */
    prefix?: () => unknown;
    /** 输入区右侧静态内容（单位、提示图标、状态徽标等）；有内容时启用扩展容器。 */
    suffix?: () => unknown;
    /** 框尾操作区（清除、还原、显示/隐藏等作用于当前框的按钮）；有内容时启用扩展容器并收紧右内边距。 */
    trailing?: () => unknown;
};
```

`modelValue` 是受控值：组件用它设置原生 input 的 value，不在内部复制一份输入值。没有传入 `modelValue` 时使用默认空字符串。组件没有 expose API。

组件通过 `useFieldContext()` 可选读取外层 `Field` 的 input id、required、`aria-describedby` 和 invalid；显式 `id`、`required` 优先或合并到该上下文。有前缀、后缀、框尾操作、图标或清除入口时活动根节点是扩展容器，其他情况下根节点是原生 input；外部 `class` 经 `cn()`（`tailwind-merge`）合并到活动根节点（可安全覆盖圆角、高度、宽度与底色），`aria-*` 与 `role` 落在原生 input 上，其余未声明 attrs 透传到活动根节点。

## 状态

- **默认/空值**：显示空 input 和 placeholder；`clearable` 在值为空时不显示按钮。
- **受控**：父组件通过 `modelValue` 决定输入值，输入事件只向外报告。
- **聚焦**：边框转 `--focus-outline`，外加 `--focus-ring` 光晕；悬停时边框换成主题的 `--control-outline-hover`（缺省与常态相同，nbook 加深）。只读和禁用时聚焦也不画这圈高亮。`bare` 聚焦时只有光标。`inline` 悬停铺淡底、聚焦才有边框与光晕，只读和禁用时两样都没有。
- **禁用**：原生 input 不可编辑，视觉降低不透明度，清空入口隐藏。
- **只读**：原生 input 保留值但不接受编辑，清空入口隐藏。
- **错误**：从 Field 收到 `invalid` 时控制器使用 `.nb-ui-control-invalid` 柔和出错外观（`--status-danger` 调和边框、极浅玫瑰底、0.5px 柔和内衬与 2px 平滑外环，悬停略深、聚焦扩至 3px 光晕，任意缩放下四边等粗、圆角连贯）并向 input 设置 `aria-invalid`、`aria-describedby`。`bare` 没有边框可以描红，只设 `aria-invalid`，出错外观由容器给。`inline` 出错时平时也带同款柔和红边与浅环。
- **加载中、空数据**：没有专用状态；加载/业务校验由宿主表达。

## 不支持

- 不支持将 `type="number"` 的值转换为 number、步进或边界钳制；需要这些行为使用 `NumberInput`。
- 不提供 debounce、异步校验、搜索请求或浏览器存储。
- 不提供自定义 input 元素 slot；prefix/suffix 只扩展输入两侧内容。
- `inline` 不和图标、清空按钮、前后缀一起用：它要像正文，旁边的装饰会让它看着像字段。

## 隐藏通道理由

`state:inject`：组件可选读取 `Field` 提供的字段语义上下文，复用容器生成的 id、required、错误关联和 invalid 状态，使标签、文案与原生 input 保持同一份可访问性关系。没有 Field 时返回 null，所有显式 props 仍可独立工作；组件不读取共享 store。

`state:inject`（翻译端口）：读宿主注入的翻译端口（`useUiText()`，`TEXT_PORT_KEY`）取清空按钮的缺省可访问名称，语言跟着端口走，换语言不重新挂载；没有宿主注入时用 nb-ui 的缺省端口（`zh-CN`，自带目录 `@notnotype/nb-ui/locales`）。调用方显式传 `clearLabel` 时以属性为准，不读端口。这类读屏名称与空态文案每个调用方都要有，逐处传属性不现实，所以由组件自己经端口取。
