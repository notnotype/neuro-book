/**
 * 组件之间共用的取值词表。各组件只声明自己能渲染的子集（`type InputSize = Extract<ControlSize, "sm" | "md">`），
 * 不另写字面量：同一个意思只有一个名字，`default` 与 `md`、`error` 与 `danger` 这类同义写法不再出现。
 * 规则见 `docs/ui-development-spec.md` 的“取值词表”一节。
 */

/**
 * 控件尺寸档。面板宽度（例如 `DialogSize`）是另一套刻度，不用它。
 * `touch` 是触控档，点按区定值 44px（手指的约束，不随主题密度变）；能渲染它的组件在自己的类型里列出。带文字输入的控件在这一档用不小于 16px 的字，
 * iOS Safari 聚焦更小的字时会放大整页。
 */
export type ControlSize = "2xs" | "xs" | "sm" | "md" | "lg" | "touch";

/** 语调：颜色传达的语义。`neutral` 是不带语义的缺省档；组件不渲染的档不进它的类型。 */
export type Tone = "neutral" | "accent" | "info" | "success" | "warning" | "danger";

export type Orientation = "horizontal" | "vertical";

/** 浮层相对锚点的方位与对齐。 */
export type Side = "top" | "right" | "bottom" | "left";
export type Align = "start" | "center" | "end";

/**
 * 浮层为什么请求关闭（`request-close` 的参数）。各浮层只发自己有的那几种：
 * `escape` 按 Esc；`outside` 点遮罩或浮层外面；`close-button` 标题栏的关闭按钮；`cancel` 页脚的取消按钮；
 * `select` 选了菜单里的一项；`tab` 用 Tab 离开菜单。
 */
export type OverlayCloseReason = "escape" | "outside" | "close-button" | "cancel" | "select" | "tab";
