---
schema: nbook.task/v2
taskId: t09-r9-motion-and-anti-slop
status: planned
updated: 2026-12-17
---

# R9 专业动效与反 AI Slop 定案：Fluid Workbench vs Spatial Magazine

## 目标与范围

按 NeuroBook UI 规范清零所有左/上装饰边框等 AI slop，推出 2 套空间构图真正有本质差异、全状态机与转场动画丝滑流畅的旗舰版供主人最终定案，签字后交 master Claude 复刻 Phase 2 真实 Vue 3 页面

合同：纯 UI 原型评审，不改既有产品行为合同。

## R9 最终签字答复结算（2026-12-17）

依据 `review` 答复 `20261217T063938110Z-e660d6c8`（`spatial-layout-direction=base-b-adopt-a` / `anti-slop-motion-states=redo-motion-polish` / `phase2-signoff=signoff-phase2`），开发者正式签字定稿并批准启动 Phase 2 真实 Vue 3 编码，核心决定如下：

1. **空间构图与融合方向（`spatial-layout-direction=base-b-adopt-a`）**：以方案 B（Spatial Magazine，62/38 头版 + 非对称数字期刊）为骨架，吸收方案 A（Fluid Workbench）的流体微动效与控件精细度；彻底移除方案 B 中贴在卡片/弹层顶边缘、过细且被圆角裁切留出空白间隙的进度线，确保零 AI slop。
2. **全状态机与微交互持续打磨（`anti-slop-motion-states=redo-motion-polish`）**：开发者备注“再看看还有什么细节可以继续优化”，要求在 Phase 2 落地真实 Vue 3 编码时持续审视并打磨全场景状态机、转场动效与控件微交互细节。
3. **Phase 2 正式签字启动（`phase2-signoff=signoff-phase2`）**：正式签字定稿，移交 master Claude 在 `w00068-cosmos-foundation` 下按定案融合版启动 Phase 2 真实 Vue 3 页面实装，对接 `nb-layout`/`nb-ui` 与 Phase 3 真实后端 API。

## 当前状态

2026-12-17 R9 最终签字答复已采纳结单（`signoff-phase2`），设计原型评审阶段完成。

## 下一步

在 `w00068-cosmos-foundation` 下新建 Phase 2 任务（`p2-spatial-magazine-ui`），按 R9 融合定案启动 `packages/cosmos` 真实 Vue 3 页面实装。
