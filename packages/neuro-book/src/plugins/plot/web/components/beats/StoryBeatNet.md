---
标签: [state:local, env:global, env:timer, env:portal]
---

# StoryBeatNet

因果网图主画布组件（对应 `docs/specs/plot/causal-net.md`）。在一张全书大图上按世界线与先后关系绘制拍、一场戏块、因果线、跨线与远距引用节点、时间标尺、全书轨、查找栏、侧栏（结果 / 大纲 / 检查 / 这一拍）与停靠式「编辑一拍」共用窗口。

## 数据与副作用边界

- **输入与嵌入槽**：窗口级 `PlotBeatsSharedStore`（真实 `nb-canon` 世界快照、串行写入队列、真修订撤销栈与 `nbook.plot/beats` 画布摆放持久化），以及初始世界线、方向、只读态与可选 `embedded` / `compactHead` / `active`；提供 `#head-start` 与 `#head-end` 具名插槽，供 `PlotCanvasOverlay` 单视图浮层融合成单层 `44px` 顶栏，或在双视图对照中以 `34px` 透明轻条呈现。`hub` 为真时改画因果景的岛头（查找、`#hub-tools` 插槽、横纵、检查、这一拍、撤销重做、更多、记一拍），左边让出 `--hub-start-pad`；`active` 为假（枢纽切到其它页签）时推迟后台重排与跨页签跟随选中，并收起传送到顶层的浮层；`line` 换了画布跟着换线；`actor` 给每一拍的知情，画在拍卡、场卡的行与“这一拍”里。分段器统一使用 `variant="raised"`，检查计数收敛为轻徽标与琥珀提醒点。
- **写入**：建拍、改一句话、删拍、接/解前因、写为什么、合场/加场/出场的全部修改均经 `plot/core/beats/` 组合后交由 `store.runWorldWrite` 发布；手摆列内顺序、无先后拍的自由坐标与重新整理经 `store.runPlacementWrite` 存入私有摆放存储。
- **排版**：ELK 分层排版在 Web Worker（非浏览器环境自动退化为内联模块）中异步运行，并按世界线、方向、`shapeVersion` 与「只留这些」缓存。
- **共用编辑窗口**：通过 `useRealBeatEditHost` 驱动 `StoryBeatNetEdit`，与后续章节编排页面共用一套选中、撤销与编辑状态。
