---
schema: nbook.task/v2
taskId: t26-codeblock-wrap
status: done
updated: 2026-12-09
---

# CodeBlock 加折行与去外框

## 目标与范围

加 wrap：长行折行（pre-wrap，字号取 xs）；加去外框的用法，放进卡片时不出双框；同步 CodeBlock.md。来源：w00053 t11 评审板 v3 的 r2-lib（反馈窗口自由设计对照，对照报告在本地 designer/r2/compare.txt）

合同：组件同名 `.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，一批做在分支 `feat/w00063-t24-t34-lib-batch`（t24 到 t33 十个 Task 各一个提交，worktree `.worktree/w00063-t24-t34-lib-batch`），合入 master 前的验证见下。CodeBlock 加 `wrap`（pre-wrap、任意处断长串、字号 xs）与 `bare`（去边框与圆角，底色保留）；.md 同步。

## 证据

- components.test 加一条；Lab 加 wrap、wrap-bare 两个场景。
- nb-ui 全量 Vitest、nb-ui 与 neuro-book 的类型检查、Lab 夹具挂载测试、架构测试与 SDK 测试、`governance:check` 的结果记在 t24 的“证据”一节。

## 下一步

无。
