---
schema: nbook.task/v2
taskId: t66-splitter-collapse-motion
status: planned
updated: 2026-12-09
---

# Splitter 收起展开时相邻面板一起过渡

## 目标与范围

独立 Splitter 程序收起、展开一块面板时只有这块走过渡，相邻吸收尺寸的面板第一帧就到终点：收起时被挤出根容器，展开时留一条空白（w00039 t54 第 8 轮探针：侧栏收起 canvas 一帧跳到 1597、sidebar 320 到 0 逐帧）。另补上下叠放、各自收到只剩标题行的分区用法与 Lab 场景（t54 侧栏要用）。开发者 2026-12-09：nb-layout 不好用就直接改。

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-09 经 nbdev 新建，尚未开工。

## 下一步

待补充。
