---
标签: [state:local, state:inject, env:global]
别名: ["浮层壳", "轻浮窗", "停靠抽屉", "Floating Shell"]
---

# FloatingShell

`FloatingShell` 是 L2 轻量、无风格偏见的浮层交互壳，用于承接工作区内的伴写轻浮窗（FA-1）、右缘悬浮呼吸停靠抽屉（FA-2）以及收起态的角落扩展位（`nb-pet` 精灵或呼吸小胶囊）。它不预设标题栏结构、页脚按钮或关闭确认流，内容布局完全交给调用方在 L3 自由排布；与 [`FloatingWindow`](FloatingWindow.md) 的区别在于：后者承载设置、对象编辑等带标准标题/页脚/脏表单守卫的窗口，而 `FloatingShell` 只管三态几何、拖拽与视口钳制、光学表面默认外观与宿主让位通知。

## 布局

- **`float`（默认轻浮窗）**：固定定位，未拖放且未传入受控 `position` 时锚定在视口右下角（默认距右 `22px`、距底 `18px`）；宽由 `width` 决定（默认 `372px`，窄处收窄：没拖过时让出 `floatRight` 与左侧 `viewportMargin`，拖过后左右各让 `viewportMargin`）。默认消费 L1 `.nb-surface-glass-elevated` 与 `--radius-window`，不设默认内边距；所有圆角、尺寸、底色与内边距均可通过外部 `class`（经 `cn()` 合并）覆盖。
- **`dock`（右缘悬浮呼吸抽屉）**：固定在视口右缘，与上、右、下三边保留 `dockInset`（默认 `14px`）呼吸留白；上沿额外让出 `topInset`（例如宿主顶栏高度）；宽为 `dockWidth`（默认 `372px`，窄屏下收窄到左右各留 `dockInset`）。通过 `dockedWidth` 暴露值与 `update:dockedWidth` 事件把需要让出的右侧总宽度（`dockWidth + dockInset * 2`）告知宿主，让宿主工作区平滑让位以实现 0 遮挡。
- **`collapsed`（收起态 / `nb-pet` 扩展位）**：主壳体保持挂载（保留内部输入与滚动状态）但以 `--ease-spring` 缩放淡出并置为 `inert` 与 `aria-hidden="true"`；收起锚点容器固定在 `collapsedCorner`（默认 `"bottom-right"`）距边缘 `collapsedOffset`（默认 `18px`），通过 `#collapsed` 插槽为 `nb-pet` 插件或自定义胶囊提供零侵入挂载点；未传 `#collapsed` 时渲染一颗默认可访问胶囊按钮。
- `390×844` 窄屏下，`float` 与 `dock` 的宽度都按视口宽减去两侧边距自动收窄，不贴边、不水平溢出。

## 交互

- **拖拽与视口钳制（`float` 模式）**：当 `draggable` 为 `true`（默认）且处于 `float` 模式时，按住 `#header` 区域或壳内任意标有 `[data-floating-drag-handle]` 的元素并移动即可实时拖拽（按下其中的 `button`、`input`、`textarea`、`select`、`a`、`[role="button"]`、`[data-interactive]`、`[data-no-drag]` 不触发拖拽）。
- 拖拽过程中给壳体打上 `data-dragging="true"`，样式切至 `--shadow-float-dragging` 并关闭位置 transition 以保证 1:1 跟手；坐标实时按 `[viewportMargin, window.innerWidth - width - viewportMargin]` 与 `[Math.max(viewportMargin, topInset + viewportMargin), window.innerHeight - height - viewportMargin]` 钳制，防止拖出视口。挂载时与宿主换 `position` 时同样钳制：恢复来的位置可能是在更大的窗口里存的。
- 视口尺寸变化（`window` `resize`）时，已拖放的 `float` 位置自动重新钳制到视口安全范围内。
- 壳体向内容树提供 `NB_POPOVER_Z_INDEX`，确保壳内打开的 `Select`、`DropdownMenu`、`Popover` 等局部浮层始终显示在壳体之上。

## 数据

```ts
export type FloatingShellMode = "float" | "dock" | "collapsed";
export type FloatingShellPosition = {x: number; y: number};
export type FloatingShellCorner = "bottom-right" | "bottom-left" | "top-right" | "top-left";

interface FloatingShellProps {
    /** 受控三态模式（支持 v-model:mode）；默认 "float" */
    mode?: FloatingShellMode;
    /** float 模式下的受控左上角坐标；未给或 null 时组件内部管理并默认锚定右下角 */
    position?: FloatingShellPosition | null;
    /** float 模式宽度（px 数字或 CSS 长度）；默认 372 */
    width?: number | string;
    /** float 模式高度（px 数字或 CSS 长度）；默认不设，由内容或 class 决定 */
    height?: number | string;
    /** dock 模式宽度（px）；默认 372 */
    dockWidth?: number;
    /** dock 模式距视口上/右/下边缘的呼吸边距（px）；默认 14 */
    dockInset?: number;
    /** 宿主顶部固定栏让位高度（px），同时用于 float 顶部钳制与 dock 顶距；默认 0 */
    topInset?: number;
    /** 宿主底部固定栏让位高度（px），同时用于 float 底部钳制、dock 底距与 bottom-* 收起停靠位；默认 0 */
    bottomInset?: number;
    /** float 拖拽与视口缩放时的边缘安全边距（px）；默认 12 */
    viewportMargin?: number;
    /** float 未拖拽时的初始右距（px）；默认 22 */
    floatRight?: number;
    /** float 未拖拽时的初始底距（px）；默认 18 */
    floatBottom?: number;
    /** collapsed 态的停靠角；默认 "bottom-right" */
    collapsedCorner?: FloatingShellCorner;
    /** collapsed 态距角落两边的间距（px）；默认 18 */
    collapsedOffset?: number;
    /** 是否允许在 float 模式下拖拽；默认 true */
    draggable?: boolean;
    /** 壳体区域的可访问名称（aria-label）；默认空字符串 */
    label?: string;
    /** 默认收起胶囊的展开按钮文案/读屏名；缺省取 nb-ui 语言目录 */
    expandLabel?: string;
    /** #header 包裹容器的附加 class（经 cn() 合并）；默认空字符串 */
    headerClass?: string;
    /** #collapsed 锚点容器的附加 class（经 cn() 合并）；默认空字符串 */
    collapsedClass?: string;
    /** 覆盖默认叠放层级；缺省取 NB_Z_INDEX.sidePanel */
    zIndex?: number;
}

interface FloatingShellEmits {
    /** 模式切换时发出（配合 v-model:mode） */
    (event: "update:mode", value: FloatingShellMode): void;
    /** 拖拽或视口钳制改变 float 坐标时发出 */
    (event: "update:position", value: FloatingShellPosition): void;
    /** 右缘停靠需让出宽度变化时发出（dock 时为 dockWidth + dockInset * 2，其余模式为 0） */
    (event: "update:dockedWidth", value: number): void;
    /** 拖拽开始时发出当前位置 */
    (event: "drag-start", value: FloatingShellPosition): void;
    /** 拖拽结束时发出最终位置 */
    (event: "drag-end", value: FloatingShellPosition): void;
}

interface FloatingShellSlots {
    /** 可选顶栏区：自动标为 [data-floating-drag-handle] 以承接 float 拖拽 */
    header?: (props: {mode: FloatingShellMode; dragging: boolean; setMode: (next: FloatingShellMode) => void}) => unknown;
    /** 主内容区：无预设内边距与边框，由调用方自由排布 */
    default?: (props: {mode: FloatingShellMode; dragging: boolean; setMode: (next: FloatingShellMode) => void}) => unknown;
    /** 收起态自定义内容（如 nb-pet 精灵插件或呼吸小胶囊）；不传时渲染默认展开胶囊 */
    collapsed?: (props: {mode: FloatingShellMode; expand: (target?: "float" | "dock") => void; setMode: (next: FloatingShellMode) => void}) => unknown;
}
```

扩展面：
- **slots**：`header`、`default`、`collapsed`。
- **expose**：`dockedWidth`（只读计算值，宿主可读以计算让位）、`dragging`、`position`、`clampPosition()`、`resetPosition()`、`setMode(next)`。
- **attrs**：关闭自动继承，外部 `class` 经 `cn()` 合并到主壳体 `<aside>`，其余未声明 attrs 与 `style` 透传到主壳体 `<aside>`。

## 状态

- **默认（`float`）**：浮于视口右下角或上次拖拽位置，应用 `.nb-surface-glass-elevated`。
- **拖拽中（`data-dragging="true"`）**：关闭位置 transition，投影切为 `--shadow-float-dragging`（`--motion-fast`），禁止文字选中。
- **停靠（`dock`）**：以 `--motion-move` 与 `--ease-spring` 过渡到右缘呼吸抽屉形态，指针拖拽停用，汇报 `dockedWidth`。
- **收起（`collapsed`）**：主壳体以 `--motion-move` 与 `--ease-spring` 缩放淡出并置为 `inert`、`aria-hidden="true"`，角落展示 `#collapsed` 插槽或默认展开胶囊；`dockedWidth` 归 0。
- **减弱动效（`prefers-reduced-motion: reduce`）**：所有位置与缩放过渡收敛为仅透明度淡入淡出（`--motion-base`）或直接到位。
- **禁用 / 只读 / 加载 / 出错**：壳体本身不定义业务语义状态，由内部插槽内容自行表达。

## 不支持

- 自己不画窗口边缘缩放手柄：要缩放的宿主在默认插槽里放绝对定位的手柄层（例如 `@notnotype/nb-layout/vue` 的 `FloatWindowHandles`），尺寸经 `width`、`height`、`position` 受控传回；拖动中宿主可以直接写壳元素的样式并置 `data-dragging="true"` 关掉尺寸过渡。写作助手（`nbook.agent` 的 `WritingCompanion`）是这样做的。
- 不提供模态遮罩、脏表单关闭确认或标题/页脚模板；需要标准对话框/表单窗口请使用 [`FloatingWindow`](FloatingWindow.md) 或 [`ModalDialog`](ModalDialog.md)。
- 不负责持久化位置与模式；持久化由宿主通过监听 `update:mode` 与 `update:position` 接入应用存储层。

## 隐藏通道理由

- `state:local`：在调用方未受控传入 `position` 时持有本次会话内的拖拽坐标，以及拖拽进行中的瞬态标志，组件销毁即丢失。
- `state:inject`：通过 `useUiText()` 读取默认收起胶囊的展开文案（调用方传入 `expandLabel` 或自定义 `#collapsed` 时不依赖）；向内容树 `provide(NB_POPOVER_Z_INDEX)` 保证壳内弹出菜单与下拉不被壳体遮挡。
- `env:global`：监听 `window` 的 `resize`（用于视口变化时重新钳制 `float` 坐标）以及拖拽期间的 `pointermove`/`pointerup`/`pointercancel`，所有监听均在结束或组件卸载（`onBeforeUnmount`）时清理。
