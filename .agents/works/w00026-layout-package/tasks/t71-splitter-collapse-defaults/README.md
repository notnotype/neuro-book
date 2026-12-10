---
schema: nbook.task/v2
taskId: t71-splitter-collapse-defaults
status: done
updated: 2026-12-10
---

# Splitter 收起策略的阈值与恢复尺寸可以不填

## 目标与范围

独立 Splitter 面板的收起策略里，收起、展开两个拖动阈值给缺省值，restoreSize 缺省取面板的缺省尺寸；只用按钮开关的面板不用再填用不上的值。来源 w00039 t54 第 17 轮 r17-lib（开发者 2026-12-10 选了这条）。

合同：组件文档 `packages/nb-layout/src/vue/Splitter.md`（收起一段）；Spec `ui/nested-grid` 输出 18 的“缺省值见 Splitter”不变。

## 当前状态

2026-12-10 完成，分支 `feat/w00026-t71-splitter-collapse-defaults` 合入 master（`5a6ee4199`；`ad34f8cc1`、`20d6f0d59`）。

- `SplitterCollapseState` 的 `collapseThreshold`、`expandThreshold` 可选，缺省 24px；`restoreSize` 可选，缺省取面板的 `defaultSizePx`，也没有时按能展开的最小尺寸。缺省只在 `sashPanelsOfConfig` 补一次。
- 以前独立 `Splitter` 这条路没有补缺省：类型要求必填，绕过类型漏写时拖动的阈值比较恒为假、收不起来，文档却写着“缺省 24px”。
- `panelBounds`、`ariaMax` 的参数收窄成只读收起状态与尺寸，网格与独立两种面板都满足。
- 变更记录 `[Unreleased]` 补一条；API 报告重生成（`index.api.txt`）。

## 证据

- 新加用例 `splitter.dom.test.ts`“收起策略只写 collapsedSize 与 collapsed”：理想尺寸 126 不收起、124 收起；Enter 恢复到 `defaultSizePx` 200。去掉阈值缺省、去掉恢复尺寸缺省各变异一次，都失败，已恢复。
- nb-layout `bun run test`：bun test 732 条、vitest 21 个文件 414 条过；`bun run typecheck`（含示例）过；`api:check` 过。
- 只放宽类型，包外没有读这三个字段的代码（在 packages 里搜过，旧应用与构建产物除外）。

## 下一步

无。w00039 t54 草稿里对应的写法在下一轮原型里去掉。
