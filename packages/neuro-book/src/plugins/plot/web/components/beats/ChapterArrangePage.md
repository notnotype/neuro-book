---
标签: [state:local, state:inject]
---

# ChapterArrangePage

章节编排工作台编辑页容器组件（对应 `docs/specs/plot/chapter-arrange.md`）。

## 职责

- 接入工作台编辑器页状态（排法方向、单轴/多视角布局、作者开合过的侧栏）和窗口级 `PlotBeatsSharedStore`。
- 负责未开作品空态、首次读取失败（`ReadFailure` + 重试）、初次加载中提示，以及世界离线或只读时的降级横幅与只读穿透。
- 就绪后在铺满的画布区域内渲染 `StoryBeatArrange`，并将“因果网”跳转动作转交宿主页面命令。
