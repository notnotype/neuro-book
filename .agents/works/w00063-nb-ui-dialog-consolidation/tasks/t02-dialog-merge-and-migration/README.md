---
schema: nbook.task/v2
taskId: t02-dialog-merge-and-migration
status: active
updated: 2026-12-08
---

# 合并 Dialog 与 FloatingWindow、AlertDialog 改成成品、迁移调用处并加防错

## 目标与范围

按 [t01](../t01-dialog-family-review/README.md) 的决定改 nb-ui 的弹窗组件与 77 处调用：

- 合并 `Dialog` 与 `FloatingWindow`，缺省不挡页面；
- `AlertDialog` 改成能等结果的成品；
- `Drawer` 一律挡页面；
- 默认页脚与“有改动时点外面不关”改成内置行为。

开发者 2026-12-08 要求重点防止今后的 agent 再用错，所以计划除了改接口，还加了类型约束、`governance:check` 机检与开发构建警告，并改规范与组件文档。

计划：[plan.md](plan.md)。合同在各组件同名 `.md` 与 UI 开发规范的“同类零件的分工”，没有 `docs/specs/` 条目要改。

## 当前状态

计划草稿已写，等开发者确认；同时交 Sonnet 做前端设计审查。还没有建 worktree，没有改代码。

## 下一步

1. 开发者确认计划、设计审查处理完以后，建 worktree `.worktree/w00063-nb-ui-dialog-consolidation`（分支 `refactor/w00063-nb-ui-dialog-consolidation`），按切片 S1 开始。
