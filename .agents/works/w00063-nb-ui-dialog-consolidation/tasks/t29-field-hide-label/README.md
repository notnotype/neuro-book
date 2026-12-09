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

2026-12-09 完成，一批做在分支 `feat/w00063-t24-t34-lib-batch`（t24 到 t33 十个 Task 各一个提交，worktree `.worktree/w00063-t24-t34-lib-batch`）。全批的验证与审查记在 t24 的“证据”。Field 加 `hideLabel`：标签只给读屏（`sr-only`），控件仍有名字，`required` 照常传给控件，不画可见的标签与必填星；给了它 `layout="inline"` 与 `label-extra` 不起作用。Field.md 同步。

## 证据

- field-names 测试加一条；Lab 加 hide-label 场景。

## 下一步

无。
