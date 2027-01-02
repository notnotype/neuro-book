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
- **中间编辑区**：第一轮两稿打回（feedback 第 10 条）。功能清单 [features-canon.md](features-canon.md) 主人已全要（feedback 第 12 条）；R2 三席盲评（`canon-edit-r2`）主人已回：认可丙第一眼最好看，但和现版设计差太远，要求分析原因并融合各稿所长出体验版（feedback 第 13 条）。正派单一 Gemini Neon 合成 `artifacts/canon-edit-r3/app/`（守现版全宽档案抬头+一体状态带+宽屏双列骨架，取丙的透亮白纸卡明暗与彩色小圆章，融甲/乙/丙交互精华），成稿上板供主人体验。体验报告在 [walk-canon.md](walk-canon.md)。
- **分屏卡、切换闪**：原因在 [perf-canon.md](perf-canon.md)，由这边改，范围与起点在 [perf-shell-brief.md](perf-shell-brief.md)，等 Claude 额度重置（2027-01-04 23:00）后开工。
- **右上角的场景按钮**：**真机验收通过（2027-01-01）**。位置已定（feedback 第 9、11 条），定稿在 artifacts/scene-actions-r2/app/。四个场景已全部合进预览分支 `w76-writing-scene-preview`（`7cb9a0138b`，4984 实机验收通过），`w76-scene-actions` 也同步了 E2E 选择器修补（`34a5512af1`）。两处延后项已分别落账：英文 1440 宽因果网头栏重叠并入因果场景周围控件改造；窄于 800px 的双视图上下分并入分屏提速。待随合并预览一起请示合入 `master`。
- **因果场景**：图的画法锁住，只重做周围控件。功能清单 [features-causal.md](features-causal.md) 主人已全要（feedback 第 12 条）；R1 三席 Gemini Neon 盲评稿（`artifacts/causal-controls-r1/{a,b,c}/`）已全部过 Gate 1 目检并发布评审板 `causal-controls-r1`（v1），同步收掉英文 1440 头栏重叠，等主人拍板后融合出 R2。走查报告在 [walk-causal.md](walk-causal.md)，操作清单在 [operations-causal.md](operations-causal.md)。
- 每份稿子都要说清和别的场景怎么连：从哪来、做完去哪、回不回得去。

## 下一步

收齐设定（`canon-edit-r2`）与因果（`causal-controls-r1`）各 3 席盲评稿，经 Gate 1 亲眼核验后分别上 `nbdev` 评审板给主人拍板。真机从预览基线开分支，IDE 模式不动。
