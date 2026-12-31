/**
 * 设计 token 名单。
 *
 * 值的事实源是 `src/tokens.css` 与 `src/theme.css`（后者装与 Tailwind 主题键同名的字体、字号、行高），
 * 这里只登记名字与分组，用途有两个：给消费方一个可枚举的契约，以及给测试一条「两个文件是否声明齐全」的兜底断言。
 *
 * 与 `colorway/colorway-contract.ts` 的分工：那边是**随配色变化的颜色**，这边是**主题可以覆盖的形状与节奏**。
 * 两处交界：`--elevation-*` 是常量公式，但公式里引用了随主题变的 `--shadow-color`；语法着色（`nbThemeSyntaxTokens`）
 * 是颜色，却不进配色契约：它的缺省全由配色变量推导，配色不用各写一份，主题想要自己的色板时才改判。
 */

/** 排版：界面字体、字号刻度、行高、字重 */
export const nbTypographyTokens = [
    "--font-ui",
    "--font-mono",
    "--text-2xs",
    "--text-xs",
    "--text-sm",
    "--text-md",
    "--text-lg",
    "--text-xl",
    "--leading-tight",
    "--leading-ui",
    "--leading-reading",
    "--weight-normal",
    "--weight-medium",
    "--weight-strong",
] as const;

/** 间距：4 的倍数，七级刻度（控制区内边距默认 --space-4/--space-5，面板间距默认 --space-6） */
export const nbSpacingTokens = [
    "--space-1",
    "--space-2",
    "--space-3",
    "--space-4",
    "--space-5",
    "--space-6",
    "--space-7",
    "--space-8",
] as const;

/**
 * 圆角：控件、按钮三档（`Button`、`IconButton` 按尺寸取）、行内小标记、成块的标签、面板、菜单、胶囊、文字提示。
 * 阅读区用 0 或 2px，不走这些档；行内文字链接的焦点环收角、命中词标亮这类“比控件更小”的圆角取 `--radius-inline`，成块的标签取 `--radius-tag`。
 */
export const nbRadiusTokens = [
    "--radius-control",
    "--radius-button-sm",
    "--radius-button-md",
    "--radius-button-lg",
    "--radius-inline",
    "--radius-tag",
    "--radius-panel",
    "--radius-menu",
    "--radius-pill",
    "--radius-tooltip",
] as const;

/** 层级：阴影只给真正浮起的元素，且必须由 --shadow-color 推导 */
/** `--elevation-menu` 是菜单与下拉的投影，缺省等于 `--elevation-popover`，主题可以单独收小；`--shadow-float*` 是轻浮窗与拖拽抬升的三层立体投影。 */
export const nbElevationTokens = [
    "--elevation-flat",
    "--elevation-paper",
    "--elevation-popover",
    "--elevation-menu",
    "--elevation-dialog",
    "--shadow-float",
    "--shadow-float-dragging",
] as const;

/** 动效：prefers-reduced-motion 时有位移的时长降为 0，`--motion-fast`、`--motion-base` 留给颜色与透明度（设计语言“六、无障碍”） */
export const nbMotionTokens = ["--motion-fast", "--motion-base", "--motion-enter", "--motion-reveal-in", "--motion-reveal-hold", "--motion-reveal-out", "--motion-move", "--motion-layout", "--motion-dialog", "--motion-dialog-leave", "--ease-layout", "--ease-spring", "--ease-loop", "--ease-dialog-leave"] as const;

/** 滚动条：自绘滑块与原生细滚动条共用的颜色（三档）与自绘滑块的粗细 */
export const nbScrollbarTokens = ["--scrollbar-thumb-mix", "--scrollbar-thumb-hover-mix", "--scrollbar-thumb-active-mix", "--scrollbar-w"] as const;

/** 六组 token 的合集 */
export const nbDesignTokens = [
    ...nbTypographyTokens,
    ...nbSpacingTokens,
    ...nbRadiusTokens,
    ...nbElevationTokens,
    ...nbMotionTokens,
    ...nbScrollbarTokens,
] as const;

export type NbDesignToken = typeof nbDesignTokens[number];

/*
 * ── 主题层 ──────────────────────────────────────────────────────────────────
 * 上面六组是设计 token。下面三组是**主题层基线**：主题负责填的变量，
 * 默认取值同样在 src/tokens.css 的 :root 里（--font-display 在 src/theme.css），主题在 :root[data-nb-theme="<id>"] 覆盖。
 *
 * 分成两批登记而不是合成一张表，是因为它们回答的问题不同：
 * nbDesignTokens 回答「这个刻度叫什么」，nbThemeTokens 回答「主题能改什么」。
 * 加载器用后者判断一个主题的 declares 是不是在重复声明已有变量。
 */

/** 展示字体、正文字体、字距、控件与容器的尺寸刻度：主题最直观的「密度」维度 */
export const nbThemeMetricTokens = [
    "--font-display",
    "--font-prose",
    "--tracking-ui",
    "--control-h-sm",
    "--control-h-md",
    "--control-h-lg",
    "--control-px",
    "--menu-item-h",
    "--menu-item-font",
    "--menu-pad",
    "--panel-p",
    "--stack-gap",
    "--radius-control-lg",
    "--radius-dialog",
    "--radius-dialog-compact",
    "--radius-window",
    "--border-w",
] as const;

/** 装饰：渐变面、内阴影、抬起阴影、焦点环。全关就是「低 chrome」那一档 */
export const nbThemeDecorTokens = [
    "--surface-raise",
    "--inset-shadow",
    "--elevation-raised",
    "--focus-ring",
    "--focus-outline",
    "--focus-outline-width",
    "--focus-outline-offset",
    "--button-primary-shadow",
    "--button-primary-shadow-hover",
    "--button-primary-shadow-active",
    "--button-secondary-shadow-hover",
    "--button-danger-shadow-hover",
] as const;

/**
 * 角色映射：控件的面用哪个配色变量、描边用不用色、分隔靠线还是靠底色。
 * 这是主题决策不是颜色决策——没有这一层，「低 chrome」这类主题只能靠改组件来表达。
 */
export const nbThemeRoleTokens = [
    "--control-surface",
    "--control-outline",
    "--control-outline-hover",
    "--control-knob",
    "--button-surface",
    "--button-outline",
    "--panel-surface",
    "--panel-outline",
    "--sidebar-surface",
    "--shell-tool-surface",
    "--toolbar-surface",
    "--overlay-surface",
    "--dialog-surface",
    "--dialog-surface-nested",
    "--overlay-blur",
    "--overlay-sheen",
    "--overlay-item-active",
    "--strip-surface",
    "--divider",
    "--status-warning-accent",
] as const;

/** 交互反馈：拖动边界的悬停线、拖放的落点高亮。主题决定线是实线还是发光、两端缩不缩、高亮多深。 */
export const nbThemeFeedbackTokens = [
    "--sash-line-color",
    "--sash-line-size",
    "--sash-line-inset",
    "--sash-line-radius",
    "--sash-line-glow",
    "--drop-area-fill",
    "--drop-area-border",
    "--layout-scrim",
    "--layout-sector-fill",
    "--layout-sector-line",
    "--layout-sector-active-fill",
    "--layout-sector-active-line",
    "--layout-slot-border",
    "--layout-slot-fill",
    "--layout-merge-fill",
    "--layout-merge-border",
    "--layout-merge-border-width",
    "--layout-card-radius",
    "--layout-card-shadow",
] as const;
/**
 * 语法着色：代码里各种成分的颜色，源码编辑器按它着色。缺省由配色变量推导（`tokens.css`）；主题改判时只写成配色变量的
 * 引用或 `color-mix()`，不写字面色。
 */
export const nbThemeSyntaxTokens = [
    "--syntax-comment",
    "--syntax-keyword",
    "--syntax-string",
    "--syntax-number",
    "--syntax-type",
    "--syntax-tag",
    "--syntax-attribute",
    "--syntax-regexp",
    "--syntax-variable",
    "--syntax-punctuation",
] as const;

/**
 * 光学表面与稿面：浮窗、弹层、辅助玻璃表面与宣纸稿面的 L1 公共令牌，
 * 供 `.nb-surface-glass-elevated` / `.nb-surface-glass-subtle` / `.nb-surface-paper` 消费。
 */
export const nbThemeSurfaceTokens = [
    "--glass-bg",
    "--glass-bg-subtle",
    "--glass-blur",
    "--glass-border",
    "--glass-rim",
    "--glass-sheen",
    "--paper-surface",
    "--paper-shadow",
    "--surface-elevated",
    "--surface-subtle-on-paper",
] as const;

/** 写作与 Diff 语义：柔和玫瑰/青瓷语义底色与高亮标记，亮暗自适应。 */
export const nbThemeDiffTokens = [
    "--diff-del-bg",
    "--diff-del-mark",
    "--diff-add-bg",
    "--diff-add-mark",
] as const;

/**
 * 思考星空：对话里选模型浮层的思考控件（nb-agent-ui 的 `AgentThinkingSky`）画在画布上的颜色，按三套画分组（`armillary`、
 * `river`、`eclipse`）。画布经 `getComputedStyle` 读它们，亮暗各一套。
 */
export const nbThemeSkyTokens = [
    "--sky-paper",
    "--sky-text",
    "--sky-text-eclipse",
    "--sky-mark",
    "--sky-armillary-ink",
    "--sky-armillary-gold",
    "--sky-armillary-hot",
    "--sky-armillary-red",
    "--sky-armillary-core",
    "--sky-armillary-pip",
    "--sky-armillary-gilt-deep",
    "--sky-armillary-gilt-shine",
    "--sky-armillary-nebula-1",
    "--sky-armillary-nebula-2",
    "--sky-armillary-nebula-3",
    "--sky-armillary-nebula-4",
    "--sky-river-dim",
    "--sky-river-ink",
    "--sky-river-gold",
    "--sky-river-hot",
    "--sky-river-bright",
    "--sky-river-red",
    "--sky-river-star",
    "--sky-river-star-soft",
    "--sky-river-dust",
    "--sky-river-silk-1",
    "--sky-river-silk-2",
    "--sky-river-silk-3",
    "--sky-river-glow-1",
    "--sky-river-glow-2",
    "--sky-river-glow-3",
    "--sky-river-glow-4",
    "--sky-river-ember-1",
    "--sky-river-ember-2",
    "--sky-river-ember-3",
    "--sky-eclipse-ink",
    "--sky-eclipse-star",
    "--sky-eclipse-dust",
    "--sky-eclipse-gold",
    "--sky-eclipse-deep",
    "--sky-eclipse-glint",
    "--sky-eclipse-own",
    "--sky-eclipse-red",
    "--sky-eclipse-ember",
    "--sky-eclipse-aura",
    "--sky-eclipse-rail",
    "--sky-eclipse-tick",
    "--sky-eclipse-idle",
    "--sky-eclipse-hoop",
    "--sky-eclipse-pip",
    "--sky-eclipse-corona-inner",
    "--sky-eclipse-corona-outer",
    "--sky-eclipse-disc",
    "--sky-eclipse-flash",
    "--sky-eclipse-flash-core",
    "--sky-eclipse-dial-1",
    "--sky-eclipse-dial-2",
    "--sky-eclipse-dial-3",
    "--sky-eclipse-dial-shadow",
    "--sky-eclipse-moon-1",
    "--sky-eclipse-moon-2",
    "--sky-eclipse-moon-3",
] as const;

/** 主题层基线的合集 */
export const nbThemeTokens = [
    ...nbThemeMetricTokens,
    ...nbThemeDecorTokens,
    ...nbThemeRoleTokens,
    ...nbThemeSurfaceTokens,
    ...nbThemeDiffTokens,
    ...nbThemeSkyTokens,
    ...nbThemeFeedbackTokens,
    ...nbThemeSyntaxTokens,
] as const;

export type NbThemeToken = typeof nbThemeTokens[number];

/** 库已经占用的全部变量名（设计 token + 主题层基线）。主题的 declares 不能与它们重名。 */
export const nbReservedTokens = [...nbDesignTokens, ...nbThemeTokens] as const;
