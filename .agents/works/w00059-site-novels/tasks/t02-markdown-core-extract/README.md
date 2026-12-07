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

2026-12-07 已激活（`active`），独立实现 worktree 为 `.worktree/w00059-site-novels`（分支 `feat/w00059-site-novels`）；已完成第一轮整体视角设计审查（Claude Sonnet，证据 [`evidences/design-review-holistic-sonnet.txt`](evidences/design-review-holistic-sonnet.txt)；两路细节审查 `claude -p --model sonnet` 与 `omp -p --model @review` 均在 300s 截停未产出正文），7 条已核实意见已全部吸收修订至 [`plan.md`](plan.md)（收窄为 `.` 与 `./marked` 2 个子路径、去 TipTap 内部名、`defaultMarkdownLexing()`、补 3 份 Spec 实现合同链接、共享 `dialect.ts` 正则源、显式文档与测试固定无损词法不保证批注保密、补充 ADR 0029 决策 6 与提版联动记入 `pending-confirmations.md`）。进入切片 1–3 实施。

## 下一步

在 `.worktree/w00059-site-novels` 按切片 1–3 实施 `@notnotype/nb-markdown-core` 抽包、消费方迁移、发布清单与文档/Spec 链接更新，串行验证并启动后台实现审查。
