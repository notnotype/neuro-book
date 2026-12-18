---
标签: [state:local, env:global, env:timer, env:portal]
---

# StoryBeatNet

因果网图主画布组件（对应 `docs/specs/plot/causal-net.md`）。在一张全书大图上按世界线与先后关系绘制拍、一场戏块、因果线、跨线与远距引用节点、时间标尺、全书轨、查找栏、侧栏（结果 / 大纲 / 检查 / 这一拍）与停靠式「编辑一拍」共用窗口。

## 数据与副作用边界

- **输入**：窗口级 `PlotBeatsSharedStore`（真实 `nb-canon` 世界快照、串行写入队列、真修订撤销栈与 `nbook.plot/beats` 画布摆放持久化），以及初始世界线、方向与只读态。
- **写入**：建拍、改一句话、删拍、接/解前因、写为什么、合场/加场/出场的全部修改均经 `plot/core/beats/` 组合后交由 `store.runWorldWrite` 发布；手摆列内顺序、无先后拍的自由坐标与重新整理经 `store.runPlacementWrite` 存入私有摆放存储。
- **排版**：ELK 分层排版在 Web Worker（非浏览器环境自动退化为内联模块）中异步运行，并按世界线、方向、`shapeVersion` 与「只留这些」缓存。
- **共用编辑窗口**：通过 `useRealBeatEditHost` 驱动 `StoryBeatNetEdit`，与后续章节编排页面共用一套选中、撤销与编辑状态。
