---
标签: [state:local, state:inject, state:shared-write, io:rpc, env:global, env:portal]
---

# PlotCanvasOverlay

全书剧情准全屏沉浸大画布浮层（挂载在 `workbench.overlays`）。写正文时一键呼出，在工作台顶层展开 `92vw × 88vh` 居中画布，不打乱底层编辑器标签与分屏布局。

## 职责与交互

- **三视图切换**：顶栏单行分段切换「因果网」「章节编排」「双视图对照」，双视图下通过 `@notnotype/nb-layout` 的 `Splitter` 左右并排渲染真实 `StoryBeatNet` 与 `StoryBeatArrange`，共用同一个 `PlotBeatsSharedStore`，点击一侧拍卡另一侧同步选中高亮。
- **载体会话升级**：顶栏右侧提供「移至标签页」（转为常规编辑器标签页或双分屏）与「右分屏对照」（在当前正文右侧分屏打开对应视图）。
- **无痛返回光标**：当焦点不在输入框、且没有编辑一拍窗口或其它上层弹窗/菜单打开时，按 `Esc` 立刻关闭浮层并将焦点交回呼出前的正文编辑器；编辑一拍窗口打开时按 `Esc` 优先关闭编辑窗口，不误关大浮层。

## 状态与过渡

- 打开与关闭经 Vue `Transition` 过渡（透明度与轻微缩放，使用 `--motion-fast` 与 `--ease-out`）；在 `prefers-reduced-motion: reduce` 下取消缩放位移，仅保留显隐切换。
