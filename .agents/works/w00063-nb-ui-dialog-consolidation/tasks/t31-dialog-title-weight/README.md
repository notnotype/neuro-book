---
schema: nbook.task/v2
taskId: t31-dialog-title-weight
status: done
updated: 2026-12-09
---

# 对话框标题字重改 600

## 目标与范围

.nb-ui-dialog-title 的 700 与 tokens 的“700 仅用于 20px 以上标题”矛盾（标题 13px），改 --weight-strong；逐个看受影响对话框的截图。来源：w00053 t11 评审板 v3 的 r2-lib（反馈窗口自由设计对照，对照报告在本地 designer/r2/compare.txt）

合同：组件同名 `.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，一批做在分支 `feat/w00063-t24-t34-lib-batch`（t24 到 t33 十个 Task 各一个提交，worktree `.worktree/w00063-t24-t34-lib-batch`），合入 master 前的验证见下。`.nb-ui-dialog-title` 的字重由 700 改 `--weight-strong`（600）。标题 13px，tokens 规定 700 只给 20px 以上；AlertDialog 共用同一类，一起变。

## 证据

- 样式单行改动，Lab 的对话框场景截图看过（t24 的三张图里标题已是 600）。
- nb-ui 全量 Vitest、nb-ui 与 neuro-book 的类型检查、Lab 夹具挂载测试、架构测试与 SDK 测试、`governance:check` 的结果记在 t24 的“证据”一节。

## 下一步

无。
