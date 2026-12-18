---
标签: [state:local, state:inject]
---

# CausalNetPage

因果网图工作台编辑页容器组件（对应 `docs/specs/plot/causal-net.md`）。

## 职责

- 接入工作台编辑器页状态（`CausalNetPageState`：当前世界线与排法方向）和窗口级 `PlotBeatsSharedStore`。
- 负责未开作品空态、首次读取失败（`ReadFailure` + 重试）、初次加载中提示，以及世界离线或只读时的降级横幅与只读穿透。
- 就绪后在铺满的画布区域内渲染 `StoryBeatNet`。
