---
schema: nbook.task/v2
taskId: t33-textarea-bare-leading
status: done
updated: 2026-12-09
---

# Textarea bare 行高可配

## 目标与范围

bare 的行高写死 20px，写正文要 1.7 以上，靠样式顺序覆盖碰巧成立；改成字号行高随容器（同 inline）或加属性，缺省不变。来源：w00053 t11 评审板 v3 的 r2-lib（反馈窗口自由设计对照，对照报告在本地 designer/r2/compare.txt）

合同：组件同名 `.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，一批做在分支 `feat/w00063-t24-t34-lib-batch`（t24 到 t33 十个 Task 各一个提交，worktree `.worktree/w00063-t24-t34-lib-batch`），合入 master 前的验证见下。Textarea 加 `lineHeight`（CSS line-height 的值，行内样式，压过 `size` 的行高，自动长高按它算行数）；缺省不变。Textarea.md 同步。

## 证据

- form-controls 合同测试加断言；Lab 加 bare-loose 场景。
- nb-ui 全量 Vitest、nb-ui 与 neuro-book 的类型检查、Lab 夹具挂载测试、架构测试与 SDK 测试、`governance:check` 的结果记在 t24 的“证据”一节。

## 下一步

无。
