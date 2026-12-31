---
标签: []
---

# Button

`Button` 是 nb-ui 的通用操作按钮，统一承载主操作、次操作、轻量操作和危险操作的视觉层级。它保留原生 `<button>` 的提交语义，也能用 `as` 渲染成按钮外观的链接；同时提供尺寸、满宽、图标与加载态；与 `IconButton` 不同，它的主要信息来自默认插槽文字。

## 布局

按钮是 `inline-flex`，内容水平居中并保持单行。`xs` 是定值 24px、字号 `--text-xs`（同 `IconButton`、`ViewSwitch` 的 `xs`），用在列表行与分区标题行里的小操作，不随主题变；`sm`、`md`、`lg` 的高度取主题的 `--control-h-sm`、`--control-h-md`、`--control-h-lg`，字号取 `--text-xs`、`--text-sm`、`--text-md`；`touch` 是触控档，定值 44px，字号、间距同 `lg`，圆角取 `--radius-button-lg`：44px 是手指的约束，不是密度偏好，不取主题令牌（任何主题的 `lg` 都不到 44px），手机与触控场景用它，调用方不再覆写高度或加一层 44px 的外壳；按钮内的图标和文字按间距排列。圆角取主题的 `--radius-button-sm`、`--radius-button-md`、`--radius-button-lg`（缺省 6、8、10px，nbook 是 10、12、12px），与同档的 `IconButton` 一致。按钮带 1px 透明边框，边框占位，各变体与状态之间尺寸不抖动。`block` 为 `true` 时按钮占满父容器宽度，否则宽度由插槽和图标内容决定。内容变长时按钮不会换行，父级负责提供可用宽度；组件自身不提供横向滚动。

`as` 渲染成链接时外观不变，另加 `no-underline`，不显示下划线。

在 `390×844` 的窄屏中，按钮仍保持所选尺寸和单行结构；需要全宽操作时使用 `block`，不要依赖按钮自动换行。

## 交互

- 点击按原生按钮语义触发；`type` 决定它是普通按钮、提交按钮还是重置按钮。
- `variant` 只改变材质与语义颜色：`primary` 为主操作，`secondary` 为次操作，`subtle` 为低强调操作，`danger` 为危险操作，`ghost` 为透明背景操作，`accent` 是强调色的文字按钮（透明底、`--accent-text` 的字，悬停铺一层强调色淡底；同 `IconButton` 的 `accent`），给列表末尾“+ 关联未回收伏笔”这类附带操作，`danger-ghost` 是透明底的危险操作（字色取 `--status-danger` 往正文色混 65%，悬停铺 12% 的危险色淡底，按下 20%），给评论治理里的“删除”“下架”这类行内操作；可恢复的操作（隐藏）不用它；`paper` 是纸面底加细描边的次按钮，给窗口与卡片里和文字并排的次要操作（“上传封面…”“还原”）；实底的 `danger` 留给对话框的确认键与设置页的危险区。缺省是 `secondary`：一块区域（对话框、面板头、工具条、一张卡片）至多一个主按钮，主按钮要写明 `variant="primary"`（[设计语言](../../../docs/design-language.md)“分组与层次”第 3 条）。
  - `primary` 是 `--accent-main` 实底配 `--text-inverse` 文字，悬停加深并带同色柔晕。`danger` 同理，取 `--status-danger`。投影全部取主题令牌：主按钮常态、悬停、按下分别是 `--button-primary-shadow`、`-hover`、`-active`，次按钮与危险按钮悬停时是 `--button-secondary-shadow-hover`、`--button-danger-shadow-hover`；要扁平按钮的主题或下游把它们写成 `none`。
  - `secondary` 常态是 `--text-main` 的淡色半透明底，没有边框；悬停与按下底色依次加深，悬停带柔晕。
  - `paper` 常态是 `--bg-panel` 底、12% 正文色的细描边与一层很浅的投影，悬停换成 `--bg-hover`。`sm` 的圆角取 `--radius-button-md`，其余尺寸照各自的档。
  - `subtle` 常态是更淡的半透明底，`ghost` 常态透明；两者悬停时淡入底板、文字转 `--text-main`。
- 按下时整体缩小到 0.975。`disabled` 或 `loading` 时不缩放，也不显示悬停阴影。
- `loading` 显示旋转加载图标，并把按钮置为原生 disabled；加载时不显示 `iconClass` 图标，也不接受点击。加载图标与 `iconClass` 图标同尺寸，带图标的按钮进入加载时宽度不变；没有图标的按钮多出图标与间距，宽度会变。加载时根节点带 `aria-busy="true"`。
- `disabled` 或 `loading` 时显示禁用样式、不可聚焦操作；两者都为假时保留可见焦点环和按下反馈。焦点缺省画隔一道缝的实线外环（outline，宽 `--focus-outline-width`、缝 `--focus-outline-offset`，不改边框、不叠光晕：文字按钮与危险文字按钮叠两层 box-shadow 时圆角处会描出一道内圈浅灰线，w00066 t17）；`focusRing="inset"` 时画内嵌焦点线，给填满所在的条、四周没有余地的按钮用（例如状态栏条目）。
- 键盘行为由原生 `<button>` 提供：聚焦后可用 Enter 或 Space 触发。组件出现或消失不主动移动焦点。
- `as` 不写时根是 `<button>`。写 `"a"` 或路由库的链接组件（`:as="RouterLink" :to="…"`）时根是链接：`href`、`to`、`target` 等经 attribute 透传，库不依赖路由库；不写 `type`；链接的键盘与中键、Ctrl 点击、复制链接地址都由链接自己提供，读屏念成“链接”。去另一页用它，不在按钮上写 `router.push`。
- 链接的禁用与加载（`disabled`、`loading`）没有原生 `disabled`：根节点写 `aria-disabled="true"` 与 `tabindex="-1"`（移出 Tab 顺序），鼠标点不到（`pointer-events: none`），键盘或程序触发的点击在捕获阶段被截断（取消默认跳转，截断同元素上后挂的监听，所以组件自己的导航监听也不执行）。

## 数据

```ts
export type ButtonVariant = "primary" | "secondary" | "subtle" | "danger" | "ghost" | "accent" | "danger-ghost" | "paper";
export type ButtonSize = "xs" | "sm" | "md" | "lg" | "touch";

type ButtonProps = {
    /** 视觉变体；默认 "secondary" */
    variant?: ButtonVariant;
    /** 尺寸；默认 "md"；"touch" 是定值 44px 的触控档 */
    size?: ButtonSize;
    /** 是否占满父容器宽度；默认 false */
    block?: boolean;
    /** 是否禁用；默认 false；与 loading 任一为 true 时不可操作；as 不是 button 时改写 aria-disabled */
    disabled?: boolean;
    /** 是否显示加载态并禁用按钮；默认 false */
    loading?: boolean;
    /** 图标 CSS class；默认空字符串 */
    iconClass?: string;
    /** 按钮末尾的按键提示，如 "↵"；画成跟着按钮字色的原生 `<kbd>` 键帽（`.nb-ui-kbd--inherit`），不进可访问名，禁用与加载时跟着按钮一起变淡；默认不给 */
    kbd?: string;
    /** 原生 button type；默认 "button"；as 不是 button 时不写 */
    type?: "button" | "submit" | "reset";
    /** 焦点画法；默认 "outer"（隔一道缝的实线外环），"inset" 画内嵌焦点线 */
    focusRing?: "outer" | "inset";
    /** 根元素或组件；默认 "button"；写 "a" 或链接组件得到按钮外观的链接 */
    as?: string | Component;
};

type ButtonEmits = {};

type ButtonSlots = {
    /** 按钮的文字或自定义内容；可选 */
    default?: () => unknown;
};
```

组件没有声明 Vue emits；点击、键盘等原生事件通过根元素（缺省 `<button>`）的原生事件与 attribute 使用。没有 `expose` API。外部传入的 `class` 经 `cn()`（`tailwind-merge`）与组件默认类合并，可安全覆盖圆角、高度、内边距与底色；其余未声明的 attribute 与 `style` 透传到根元素（`as` 是组件时由它再落到它渲染的元素）；slot 只有默认插槽，没有具名扩展口。

## 状态

- 默认：按 `variant`、`size` 渲染，可聚焦和点击。
- 禁用：`disabled` 为真时原生 disabled（`as` 不是 button 时是 `aria-disabled`，见“交互”），降低透明度，不触发点击；`primary`、`secondary`、`paper`、`danger`、`danger-ghost`、`accent` 禁用或加载时悬停不变底色。`primary` 与 `danger` 禁用时换成次按钮的禁用样子（8% 正文色底、正文色字，再淡到 40%，没有阴影与悬停变化）：实色淡到 40% 还像能点。链接形态同样。
- `disabled` 表示“前提不满足，现在不能点”。“正在进行”用 `loading`：加载中的主按钮保持淡化的原色（同时写了 `disabled` 也一样），看得出是哪一颗在进行；只写 `disabled` 表达进行中的主按钮会变成灰底。
- 加载：显示 spinner，`aria-busy` 为 `true`，同时按禁用态处理；默认插槽文字仍保留，因此加载按钮仍有可读名称。
- 触控档：`touch` 只有高度与字号、圆角随档位，状态与变体的画法不变。
- 只读、出错、空数据：按钮没有统一的只读、出错或空数据状态；业务状态由父组件通过文字、`variant` 或 `disabled` 表达。

## 不支持

- 不支持内置确认、请求、表单校验或异步任务管理；`loading` 只是外观与交互锁定，不会自动完成或取消任何任务。
- 不支持自动生成可访问名称。若默认插槽为空且没有其它可用名称，调用方必须自行提供合适的内容或 attribute。
- 不支持内置路由：`as` 只是换根元素，跳转由链接组件负责；没有 `href`、`to` 的 `as="a"` 不是链接，不要用。
- 不支持同时显示加载 spinner 与 `iconClass`；加载态会优先使用 spinner。
