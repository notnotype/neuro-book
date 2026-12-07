---
schema: nbook.task/v2
taskId: t02-markdown-core-extract
status: active
updated: 2026-12-07
---

# 抽出零前端依赖的 nb-markdown-core 方言词法与计字包

## 目标与范围

按 ADR 0066 将纯 TS 的 NeuroBook Markdown 方言词法、批注识别与写作字数统计抽入零 Vue/Tiptap 依赖的 @notnotype/nb-markdown-core，供桌面端、nb-canon 与小说站共用真相源

合同：行为合同未变（纯内部抽包共享，不改变 [`workspace.markdown-dialect`](../../../../../docs/specs/workspace/markdown-dialect.md) 与 [`workbench.editor`](../../../../../docs/specs/workbench/editor.md) 输出 27 的字数与语法口径）；依据 [ADR 0066](../../../../../docs/adr/0066-official-site-novels-content-and-comment-model.md) 决策 4。

## 当前状态

2026-12-07 已激活（`active`），独立实现 worktree 为 `.worktree/w00059-site-novels`（分支 `feat/w00059-site-novels`）；实施计划见 [`plan.md`](plan.md)，进入计划审查。

## 下一步

执行 `plan.md` 独立设计审查（Claude Sonnet），处理意见后按切片 1–3 实施并验证。
