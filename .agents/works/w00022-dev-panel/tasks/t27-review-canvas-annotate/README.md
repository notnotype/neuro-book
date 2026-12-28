---
schema: nbook.task/v2
taskId: t27-review-canvas-annotate
status: active
updated: 2026-12-28
---

# 评审画布：一条顶栏、统一标注、放大看图

## 目标与范围

评审板的图尽量大；任何稿件都能框起来标注，Agent 与开发者用同一套标注

需求与验收见 [plan.md](plan.md)。本包是开发工具，不改 `docs/specs/`；合同在 `packages/dev-panel/docs/`。

## 当前状态

2026-12-28 合入本地 `master` 并换到 4400，开发者同意“换，新设计之后再接着改”。三轮实装：一条顶栏、统一标注、Agent 标注、放大看图；图更大、去重复；浏览器返回只关最上面一层。

已知没覆盖：旧评审板自己做的看图层，按返回仍会离开；页面脚本用 `addEventListener` 接的看图层，发布时认不出；页面没有暗色样式时，暗色下题末“其他”那行看不清。

## 下一步

评审流程的新设计见 [t29](../t29-review-flow-redesign/README.md)，定了在这版上接着改。
