---
schema: nbook.task/v2
taskId: t60-chapter-arrange-ui
status: done
updated: 2026-12-18
---

# 章节编排界面与编辑一拍、编辑视角窗口

## 目标与范围

完成 NeuroBook `w00039` 剧情系统第二版 Phase 2B（最后一棒）：

1. **章与卷活页夹 + 世界成对写及撤销补偿（`plot.beats` 输出 17）**：在 `packages/neuro-book/src/plugins/plot/backend/binder.ts` 与远程合同 `nbook.plot/beats` 实现章/卷的新建、改名（含五位编号章节文件名同步）、调序、跨卷移章与安全删章/删卷（含正文或生效正文讲述拒收 `chapter-not-empty`、含章的卷拒收 `volume-not-empty`）；删除仅含细纲或失联正文讲述的章时，按「世界先清讲述 -> 活页夹后删章」成对写入，撤销按相反顺序补偿，并补齐 `canon.reloadBinder()` 即时同步与真实后端单测。
2. **「编辑视角」窗口与章节编排完整组件接入真实数据（`plot.chapter-arrange` & `plot.beat-editor`）**：基于 `t54` 26 轮评审定稿原型移植完整 `StoryBeatArrange`、`StoryBeatArrangePovEdit` 与 7 个子组件（`Card`、`Dock`、`HLanes` 横向多视角、`RailGutter` 纵向视角线、`Ruler` 底部/侧边章号条、`Side` 侧栏含未讲拍与视角、`ThreadOverlay` 按标签穿线）及 `ChapterArrangePage` 壳组件，全部接入 `PlotBeatsSharedStore`、`plot/core/beats/*`、`useRealBeatEditHost` 与活页夹成对写。
3. **页面/命令/统一「故事」侧栏注册与双页联动收口（`plot.author-ui`）**：注册 `nbook.plot.arrange` 页面（`restore: true`）、`nbook.plot.open-arrange` 命令与统一「故事」侧栏入口（紧随「因果网」之后），打通「因果网 ↔ 章节编排」双向选中、跳转、讲述修改不触发因果网重排（`shapeSafe: true`）与跨页共用撤销栈。
4. **全套测试、门禁与视觉实机验收**：补齐 `chapter-arrange.dom.test.ts` 与星瑕样本真实浏览器 `e2e/plot-chapter-arrange.e2e.ts`，连同 `nb-canon`、`plot`/`canon` 单测与 Vitest、三段 `typecheck`、生产 `build && build:e2e`、`plot-author`/`plot-causal-net`/`plot-chapter-arrange` E2E、1280×800 实机读图核查、`governance:check --since master` 与 `docs:check` 全部通过。

合同：

- [`docs/specs/plot/chapter-arrange.md`](../../../../../docs/specs/plot/chapter-arrange.md)
- [`docs/specs/plot/beat-editor.md`](../../../../../docs/specs/plot/beat-editor.md)
- [`docs/specs/plot/beats.md`](../../../../../docs/specs/plot/beats.md)
- [`docs/specs/plot/author-ui.md`](../../../../../docs/specs/plot/author-ui.md)

## 当前状态

2026-12-18 已在分支 `feat/w00039-t56-plot-beats`（worktree `.worktree/w00039-t56-plot-beats`，HEAD `5042baa8d`）完成 P1–P4 全部实现、门禁验收与实机读图核查，完整交付清册见 [`evidences/t60-handback.md`](evidences/t60-handback.md)。

## 下一步

整套剧情系统第二版（`t56` 内核、`t58` 剧情插件、`t59` 因果网图、`t60` 章节编排与双页联动）已在分支 `feat/w00039-t56-plot-beats` 全绿就绪，待开发者审查并批准合入 `master` 与发版测试。
