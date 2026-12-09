---
schema: nbook.task/v2
taskId: t29-field-hide-label
status: done
updated: 2026-12-09
---

# Field 加 hideLabel

## 目标与范围

标签只给读屏、必填照常（label 为空时输入框没有名字、必填星也消失）；同步 Field.md。来源：w00053 t11 评审板 v3 的 r2-lib（反馈窗口自由设计对照，对照报告在本地 designer/r2/compare.txt）

合同：组件同名 `.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，一批做在分支 `feat/w00063-t24-t34-lib-batch`（t24 到 t33 十个 Task 各一个提交，worktree `.worktree/w00063-t24-t34-lib-batch`），合入 master 前的验证见下。Field 加 `hideLabel`：标签只给读屏（`sr-only`），控件仍有名字，`required` 照常传给控件，不画可见的标签与必填星；给了它 `layout="inline"` 与 `label-extra` 不起作用。Field.md 同步。

## 证据

- field-names 测试加一条；Lab 加 hide-label 场景。
- nb-ui 全量 Vitest、nb-ui 与 neuro-book 的类型检查、Lab 夹具挂载测试、架构测试与 SDK 测试、`governance:check` 的结果记在 t24 的“证据”一节。

## 下一步

无。
