---
schema: nbook.task/v2
taskId: t30-dialog-footer-leading
status: done
updated: 2026-12-09
---

# 对话框页脚左侧放按钮

## 目标与范围

ModalDialog、FloatingWindow 的页脚能在左缘放“上一步”这类按钮，状态行只占剩下的宽度；同步两份 .md。来源：w00053 t11 评审板 v3 的 r2-lib（反馈窗口自由设计对照，对照报告在本地 designer/r2/compare.txt）

合同：组件同名 `.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，一批做在分支 `feat/w00063-t24-t34-lib-batch`（t24 到 t33 十个 Task 各一个提交，worktree `.worktree/w00063-t24-t34-lib-batch`），合入 master 前的验证见下。ModalDialog、FloatingWindow 加 `footer-leading` 插槽：页脚最左（窄框里在按钮行最左），带 `fillsRow` 参数；只给这个插槽也画页脚；状态行只占剩下的宽度。三份 .md 同步。

## 证据

- ModalDialog 与 FloatingWindow 测试各一条；Lab 加 footer-leading 场景。
- nb-ui 全量 Vitest、nb-ui 与 neuro-book 的类型检查、Lab 夹具挂载测试、架构测试与 SDK 测试、`governance:check` 的结果记在 t24 的“证据”一节。

## 下一步

无。
