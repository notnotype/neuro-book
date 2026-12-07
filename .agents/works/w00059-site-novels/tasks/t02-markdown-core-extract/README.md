---
schema: nbook.task/v2
taskId: t02-markdown-core-extract
status: planned
updated: 2026-12-03
---

# 抽出零前端依赖的 nb-markdown-core 方言词法与计字包

## 目标与范围

按 ADR 0066 将纯 TS 的 NeuroBook Markdown 方言词法、批注识别与写作字数统计抽入零 Vue/Tiptap 依赖的 @notnotype/nb-markdown-core，供桌面端、nb-canon 与小说站共用真相源

合同：行为合同未变（纯内部抽包共享，不改变 [`workspace.markdown-dialect`](../../../../../docs/specs/workspace/markdown-dialect.md) 与 [`workbench.editor`](../../../../../docs/specs/workbench/editor.md) 输出 27 的字数与语法口径）；依据 [ADR 0066](../../../../../docs/adr/0066-official-site-novels-content-and-comment-model.md) 决策 4。

## 当前状态

2026-12-03 经 nbdev 新建，尚未开工。

## 下一步

在 `w00059` 独立实现分支（worktree）写实施计划 `plan.md` 后，抽出 `@notnotype/nb-markdown-core`，迁移 `nb-markdown`、`nb-canon` 与 `word-count.ts` 消费，更新 `architecture.test.ts` 与 `monorepo-boundaries.md` 并跑通全部相关测试。
