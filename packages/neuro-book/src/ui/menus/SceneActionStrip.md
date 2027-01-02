---
标签: []
别名: ["场景动作条", "Scene Action Strip"]
---

# SceneActionStrip

场景模式主画布头栏最右端的动作条（[`ui/workbench-shell.md`](../../../../docs/specs/ui/workbench-shell.md) 输出 46）：承接原本摆在顶栏右上角的场景动作（如写作景“本章剧情”、设定景“待处理”等）。纯受控组件：只渲染传入的动作列表并发出 `run`，不读 store、不执行命令。

## 布局

- 水平单行排列（`inline-flex`，按钮间距 `4px`），不收缩。
- 左侧可选一条 `1px × 13px` 细竖线（`divider` 为真时画出），与主画布内部工具（如编辑器工具）轻呼吸分隔。
- 每枚按钮高 `27px`、圆角 `--radius-button-md`（`8px`）、图标 `14×14px`、字号 `12.5px` / `font-weight: 500`：
  - 完整态（`compact: false`）：左右内边距 `9px`，图标与文字间距 `5px`。带计数槽的按钮（`hasBadge: true`）最小宽 `100px`，计数为 `0` 时槽位保持占宽、`opacity: 0`，确保 `0` 至 `99` 条变化 `0px` 位移。
  - 纯图标态（`compact: true`）：隐藏文字标签，左右内边距 `7px`、最小宽 `30px`（带计数槽最小宽 `54px`），保留安静微点与计数徽标，完整名称仍在 `aria-label` 与 `title` 里。
- 写作“本章剧情”等带 `dot: true` 的动作：在关闭态（`pressed !== true`）且无数字计数时，于图标右上角（`top: -2px; right: -3px`）绘制静态 `6×6px` 强调色微点（`--accent-main` + `1.5px` 底色描边环），绝对定位，显隐引起 `0px` 宽度变化。
- `floating: true`（作为浮放层落在无打开标签的空白编辑器画布右上角时）：保持透明底（不画额外卡片阴影，贴合空白纸面），仅将微点描边环变量切为 `--panel-surface` 使其与纸面自然融合。
- 整体不可选（`user-select: none`）。

## 交互

- 点击或键盘 `Enter` / `Space` 触发 `run(id)`；禁用态（`disabledReason !== null`）不触发。
- `aria-pressed` 仅在 `pressed !== null` 时输出（`true` / `false`），普通动作按钮不输出该属性。
- `aria-label` 与 `title` 优先使用传入的 `ariaLabel`（由宿主合成含状态/原因的完整中英文读屏名）；未传入时不可用态回退为“标题，原因”（保留动作标题），其余回退到 `title`（带计数时附计数）。
- 右侧视图处于轻浮窗态（`pressed === true && floating === true`）时，图标切换为 `floatIcon ?? "i-lucide-picture-in-picture-2"`，同时在按钮上标出 `data-scene-action-form="float"`（停靠为 `"dock"`，关闭为 `"closed"`）。

## 数据

```ts
type Props = {
    /** 当前场景要在主画布头右端画出的动作。 */
    actions: ReadonlyArray<SceneActionItem>;
    /** 纯图标紧凑态（窄栏 340–460px 及以下只留图标，保留微点与计数）；缺省 false。 */
    compact?: boolean;
    /** 左侧是否画一条 1px×13px 轻呼吸分隔竖线；缺省 false。 */
    divider?: boolean;
    /** 是否作为浮放承接位画在无标签栏主画布右上角；缺省 false。 */
    floating?: boolean;
};

type Emits = {
    /** 点了某枚动作按钮：交出它的 id。 */
    (event: "run", id: string): void;
};
```

无 slots、expose；attrs 落在根元素上。每枚按钮带 `data-scene-action="<id>"`，计数带 `data-scene-action-badge`，安静微点带 `data-scene-action-dot`。

## 状态与过渡

- 常态：透明底、`--text-secondary`。
- 悬停：`--bg-hover`、`--text-main`。
- 按下（`aria-pressed="true"`，停靠与浮窗两种开态均亮）：`--accent-bg`、`--accent-text`，图标着 `--accent-main`；强制颜色模式下加轮廓。
- 带正计数且未按下：图标着 `--status-warning`、文字 `--text-main`，计数着 `--status-warning-bg` / `--status-warning`。
- 禁用：`opacity: 0.45`，不可点击，`title` 写原因。
- 过渡：仅 `background-color` 与 `color` 消费 `--motion-fast` / `--ease-layout`；`prefers-reduced-motion: reduce` 时取消过渡。

## 不支持

- 不执行命令、不读公开状态、不自行决定是否收进“⋯”（场景动作永不收进编辑器“⋯”菜单）。
