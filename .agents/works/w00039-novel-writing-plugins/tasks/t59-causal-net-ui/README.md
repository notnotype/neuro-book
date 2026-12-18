---
schema: nbook.task/v2
taskId: t59-causal-net-ui
status: done
updated: 2026-12-18
---

# 因果网图界面

## 目标与范围

完成 NeuroBook `w00039` 剧情系统第二版 Phase 2A：

1. **后端画布摆放私有存储（`plot.beats` 输出 22）与远程合同**：在 `packages/neuro-book/src/plugins/plot/` 后端按作品私有存储读写因果网手摆顺序（`crossOrder`）与无先后拍自由坐标（`freePositions`），支持按线重置与清理已删拍/场，补齐 `elkjs` 预构建与拍单字段编辑组合函数。
2. **共用世界桥接、真修订撤销栈与「编辑一拍」共用窗口（`plot.beat-editor`）**：建立窗口级单例 `PlotBeatsSharedStore`、`canon-bridge.ts` 浏览器真实视图桥接、以及 `useRealBeatEditHost` + `StoryBeatNetEdit` + `StoryBeatNetTimeField`，供本阶段因果网图与下一棒 `t60` 章节编排共享。
3. **因果网图完整页面接入（`plot.causal-net`）**：基于 `t54` 26 轮评审定稿原型移植完整 `StoryBeatNet` 画布与 10 个子组件、ELK 分层排版引擎与侧栏/全书轨/查找/拖拽/内联编辑交互，全部接通真实 `nb-canon` 读写与摆放存储；注册 `nbook.plot.causal-net` 页面、`nbook.plot.open-causal-net` 命令与统一「故事」侧栏入口。
4. **测试与实机验收**：补齐后端摆放单测、`beat-editor.dom.test.ts`、`causal-net.dom.test.ts` 与星瑕样本真机 `e2e/plot-causal-net.e2e.ts`，同步更新侧栏断言，全套门禁通过。

合同：

- [`docs/specs/plot/causal-net.md`](../../../../../docs/specs/plot/causal-net.md)
- [`docs/specs/plot/beat-editor.md`](../../../../../docs/specs/plot/beat-editor.md)
- [`docs/specs/plot/beats.md`](../../../../../docs/specs/plot/beats.md)
- [`docs/specs/plot/author-ui.md`](../../../../../docs/specs/plot/author-ui.md)

## 当前状态

2026-12-18 已在分支 `feat/w00039-t56-plot-beats`（worktree `.worktree/w00039-t56-plot-beats`，HEAD `c441ba59c`）完成 P1–P4 全部实现与门禁验收，详单与交接接口见 [`evidences/t59-handback.md`](evidences/t59-handback.md)。

## 下一步

交由下一棒 `t60`（章节编排界面）直接复用 `plot/web/beats/` 共用层（`PlotBeatsSharedStore`、`useRealBeatEditHost`、`StoryBeatNetEdit`），并补齐「编辑视角」窗口与章卷成对写。
