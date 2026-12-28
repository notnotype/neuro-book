---
schema: nbook.task/v2
taskId: t16-t16-scene-switch-polish
status: active
updated: 2026-12-28
---

# 场景/IDE 切换卡顿排查、顶栏落位、空白章提示与切景动画

## 目标与范围

排查场景与 IDE、因果与编排切换卡顿根因；补齐空白章节 placeholder；理顺顶栏按钮落位、圆角与 RP 显隐策略；提供多版本场景切换动画模拟演示上 nbdev 评审板

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

- 2026-12-28：已完成卡顿真机剖析、空白章节 Placeholder 实装与顶栏落位调研（分支 `notnotype/w76-t16-perf-blank`）。
- 2026-12-28 `switch-anim-review` v1 答复（`scene-anim`）：开发者指出几个版本里左边侧边栏都会跳动一下，看不出哪种更丝滑，且 `0.4×` 慢放不够，需加 `0.1×` 慢放。已退回重做 v2（统一同宽侧栏 0px 零跳动、前后双层真正重叠交叉、补 `0.1×` 极慢放与逐帧零跳动自检）。

## 下一步

1. 交付 `switch-anim-review` v2 上板复选；
2. 待开发者拍板卡顿优化取舍与顶栏落位方案后实装。
