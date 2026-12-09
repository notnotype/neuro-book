---
schema: nbook.task/v2
taskId: t32-tabs-flush-count
status: done
updated: 2026-12-09
---

# Tabs 加贴边与纯数字计数

## 目标与范围

加 flush：首项文字与内容左缘对齐；计数可以不带灰底药丸、只是弱色等宽数字；同步 Tabs.md。来源：w00053 t11 评审板 v3 的 r2-lib（反馈窗口自由设计对照，对照报告在本地 designer/r2/compare.txt）

合同：组件同名 `.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，一批做在分支 `feat/w00063-t24-t34-lib-batch`（t24 到 t33 十个 Task 各一个提交，worktree `.worktree/w00063-t24-t34-lib-batch`），合入 master 前的验证见下。Tabs 加 `flush`（首个标签没有左内边距，文字与内容左缘对齐）与 `plainCount`（计数只是弱色等宽数字，不带药丸）。Tabs.md 同步；`adapt` 的测量仍按带内边距的宽度，只让让位提早几像素。

## 证据

- components.test 加一条；Lab 加 flush-plain-count 场景。
- nb-ui 全量 Vitest、nb-ui 与 neuro-book 的类型检查、Lab 夹具挂载测试、架构测试与 SDK 测试、`governance:check` 的结果记在 t24 的“证据”一节。

## 下一步

无。
