---
schema: nbook.task/v2
taskId: t09-stats-view-redesign
status: active
updated: 2026-12-01
---

# 统计视图的入口与重新设计

## 目标与范围

统计视图（[t06](../t06-stats-plugin/README.md)）要有看得见的入口，并重新设计视图：数据更丰富、热力图不出横向滚动条、净增与模型用量的图更好看（参照 Claude Code `/stats`），评估是否引入图表库。

合同：[`stats.local`](../../../../../docs/specs/stats/local.md) 输出 13（仪表盘）、14（清除）要改；入口与新增的指标定稿后先改 Spec。

## 开发者反馈（2026-12-01）

- “统计现在好像没有入口啊，我还以为是在设置的那个面板可以打开直接看统计的。”现状：只有命令“打开统计”；设置窗口的“统计”页只有“清除全部统计数据”。
- 用命令打开后看到的问题：1. 可能数据不够丰富；2. 热力图有横向滚动条；3. 每日净增的图不好，是否需要新的库，例如 ECharts；4. 模型用量不好看，没有 Claude Code `/stats` 丰富（7 天、30 天用量，模型用量的热力图，各模型用量的折线图）。
- 要求派 Gemini 当顾问。

同一轮里另答了开发服务上“看不到统计数据”的原因（开发样本这几天净增都是 0；模型用量计入统计之后开发服务上没发过模型请求；当天字数只在跨午夜或关作品时交），并提议作品开着时也定时交当天字数，开发者还没答。

## 当前状态

按 design-review 流程：现状截图在本地 `.local/agent/works/w00053-telemetry-feedback-stats/tasks/t09-stats-view-redesign/shots/r0/`（Lab `StatsPage`、`StatsSettingsPage`，960、720 宽与暗色）；Gemini（omp `@designer`）的说明与回答在同目录的 `reports/`。

## 下一步

读 Gemini 的回答，取舍后先和开发者确认入口与注意力排序，再在 Lab 草稿区出静态稿。
