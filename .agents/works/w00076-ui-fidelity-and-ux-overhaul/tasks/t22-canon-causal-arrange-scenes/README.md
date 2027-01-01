---
schema: nbook.task/v2
taskId: t22-canon-causal-arrange-scenes
status: active
updated: 2027-01-01
---

# 场景模式：设定、因果、编排三个场景的盘点与优化

## 目标与范围

从作者什么时候来这一页、要做什么决定出发，先盘点三个场景的现状，再按主人定的先后逐个出设计稿、实装。只改场景模式，IDE 模式不动。

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

主人原话与每轮处理在 [feedback.md](feedback.md)，盘点在 [audit.md](audit.md)。先做设定场景。

- **设定目录**：设计完成。定稿是 artifacts/canon-tree-r3/app/（默认放法，“常用”是图鉴旁边一张小卡）。底部的定位、紧凑、全收保留。新建表单和右键菜单实装时用现成的改。
- **中间编辑区**：第一轮两稿都打回（feedback 第 10 条）。先审功能清单 [features-canon.md](features-canon.md)，审过再重新设计；并排一律用现成的 NBLayout 分屏。体验报告在 [walk-canon.md](walk-canon.md)。
- **分屏卡、切换闪**：原因在 [perf-canon.md](perf-canon.md)，由这边改，范围与起点在 [perf-shell-brief.md](perf-shell-brief.md)，等 Claude 额度重置（2027-01-04 23:00）后开工。
- **右上角的场景按钮**：位置已定（feedback 第 9 条），定稿在 artifacts/scene-actions-r2/app/。写作和顶栏 Home 已做好（`fe508b77d3`）；设定、因果、编排三处在分支 `w76-scene-actions`（`76f0c97456`）做完，Sonnet 审过，交 Home 并进预览；回执与审查在 artifacts/scene-actions-impl/。还剩：窄于 800px 的双视图上下分，和分屏提速一起做；暗色、写入后计数跟随等并进预览后补查。
- **因果场景**：图的画法锁住，只重做周围控件。走查完成（[walk-causal.md](walk-causal.md)，[operations-causal.md](operations-causal.md)），功能清单 [features-causal.md](features-causal.md) 等主人审。
- 每份稿子都要说清和别的场景怎么连：从哪来、做完去哪、回不回得去。

## 下一步

等主人审设定、因果两份功能清单，审过再派设计。真机从 `fe508b77d3` 开分支，IDE 模式不动。
