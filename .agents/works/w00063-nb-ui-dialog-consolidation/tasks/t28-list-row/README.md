---
schema: nbook.task/v2
taskId: t28-list-row
status: done
updated: 2026-12-09
---

# 新组件 ListRow

## 目标与范围

两行的列表行：标题、副行、右列、行末菜单，悬停底色；可带分组标题；先写同名 .md，替掉 w00053 t11 草稿里三套自造的行。来源：w00053 t11 评审板 v3 的 r2-lib（反馈窗口自由设计对照，对照报告在本地 designer/r2/compare.txt）

合同：组件同名 `.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，一批做在分支 `feat/w00063-t24-t34-lib-batch`（t24 到 t33 十个 Task 各一个提交，worktree `.worktree/w00063-t24-t34-lib-batch`），合入 master 前的验证见下。新组件 `ListRow`（标题、副行、右列 `meta`、行末 `actions`；`interactive` 整行可点（伪元素铺满，操作浮在上面不触发）、`bleed` 悬停外扩、`divider`；窄到放不下时右列与操作落到第二行）与 `ListGroup`（标题、数量、右端操作、`role=list` 以标题命名）。同名 .md 先写；入口、SDK 清单与 README 已登记。

## 证据

- components.test 各加一条；Lab 加 ListRow 四个场景与 ListGroup 两个场景，390 宽看过。
- nb-ui 全量 Vitest、nb-ui 与 neuro-book 的类型检查、Lab 夹具挂载测试、架构测试与 SDK 测试、`governance:check` 的结果记在 t24 的“证据”一节。

## 下一步

无。
