---
标签: [state:local, state:inject, state:shared-write, io:rpc, env:global, env:portal]
---

# PlotCanvasOverlay

全书剧情准全屏沉浸大画布浮层（挂载在 `workbench.overlays`）。写正文时一键呼出，在工作台顶层展开 `92vw × 88vh` 居中画布，不打乱底层编辑器标签与分屏布局。

## 职责与交互

- **三视图切换与单层融合顶栏**：单视图模式（因果网或章节编排）下快照就绪后不另画第二行外框头，而是把 `variant="pill"` 三视图切换胶囊与「移至标签页」「右分屏对照」「关闭」通过子视图的 `#head-start` / `#head-end` 插槽融合进 `44px` 单层顶栏（仍携带 `data-plot-canvas-head`）；双视图对照模式下顶部保留 `38px` 轻总栏，左右两栏子视图启用 `compactHead`（`34px` 透明发丝轻条），并通过 `@notnotype/nb-layout` 的 `Splitter` 并排渲染真实 `StoryBeatNet` 与 `StoryBeatArrange`，共用同一个 `PlotBeatsSharedStore` 双向同步选中。
- **章节编排的侧栏**：单视图里作者开合过以后，切视图、关掉浮层再呼出都照旧（控制器的 `arrangeSideOpen`）；双视图对照里总是先收着，在那里开合不影响单视图。
- **载体会话升级**：顶栏右侧提供「移至标签页」（转为常规编辑器标签页或双分屏）与「右分屏对照」（在当前正文右侧分屏打开对应视图）。
- **无痛返回光标**：当焦点不在输入框、且没有编辑一拍窗口或其它上层弹窗/菜单打开时，按 `Esc` 立刻关闭浮层并将焦点交回呼出前的正文编辑器；编辑一拍窗口打开时按 `Esc` 优先关闭编辑窗口，不误关大浮层。

## 状态与过渡

- 遮罩、圆角、外边与阴影统一消费主题令牌 `--overlay-bg`、`--glass-border`、`--radius-dialog` 与 `--elevation-dialog`，亮暗主题均不发白起雾；在 `prefers-reduced-transparency: reduce` 与 `prefers-contrast: more` 下取消遮罩模糊。
- 打开与关闭经 Vue `Transition` 过渡：入场对 `opacity`、`transform` 消费 `--motion-dialog` 与 `--ease-layout`，退场消费 `--motion-dialog-leave` 与 `--ease-dialog-leave`；在 `prefers-reduced-motion: reduce` 下取消缩放位移，保留 `--motion-fast` 透明度淡入淡出。
