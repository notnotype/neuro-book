---
schema: nbook.task/v2
taskId: t27-description-list
status: done
updated: 2026-12-09
---

# 新组件 DescriptionList

## 目标与范围

键值清单：键弱色、值主色、基线对齐、值可折行、一列或两列；先写同名 .md，Lab 登记四态与英文 390 场景。来源：w00053 t11 评审板 v3 的 r2-lib（反馈窗口自由设计对照，对照报告在本地 designer/r2/compare.txt）

合同：组件同名 `.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，一批做在分支 `feat/w00063-t24-t34-lib-batch`（t24 到 t33 十个 Task 各一个提交，worktree `.worktree/w00063-t24-t34-lib-batch`），合入 master 前的验证见下。新组件 `DescriptionList`：dl 语义、键弱色值主色、基线对齐、值保留换行并在任意处断长串、`columns` 1 或 2（容器窄于 360px 退成一列，按容器宽不按视口）、`labelWidth`、`empty` 值弱色。同名 .md 先写；入口、SDK 清单与 README 已登记。

## 证据

- components.test 加一条；Lab 加 default、two-columns、label-width、english-long、empty 五个场景，390 宽看过。
- nb-ui 全量 Vitest、nb-ui 与 neuro-book 的类型检查、Lab 夹具挂载测试、架构测试与 SDK 测试、`governance:check` 的结果记在 t24 的“证据”一节。

## 下一步

无。
