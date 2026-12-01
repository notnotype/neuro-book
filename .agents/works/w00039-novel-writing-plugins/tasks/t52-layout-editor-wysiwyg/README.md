---
schema: nbook.task/v2
taskId: t52-layout-editor-wysiwyg
status: planned
updated: 2026-12-01
---

# 编辑版式所见即所得

## 目标与范围

编辑版式的富文本照模块的用户视图画：视图标签挂真实组件（只读），空值写字段的提示而不是“未知”

来源：开发者 2026-12-01 的反馈。计划见 [`plan.md`](plan.md)，顾问意见见 `evidences/designer-gemini.txt`。

合同：[`canon/author-ui.md`](../../../../../docs/specs/canon/author-ui.md)（t51 输出 38、41、43；t52 输出 48、55）。

## 决定

1. 开发者看过计划要点后要求先看静态稿（2026-12-01）：在 Lab 草稿区出稿、发评审板，定了再实施。
2. 静态稿定稿（2026-12-01，t51 评审板 `review` 第 1 轮 `t52-layout` 答“是”，没有附言）：编辑版式按草稿 `lab/web/drafts/w00039-t52/LayoutEditDraft` 画——视图标签挂真实组件、外面一圈虚线框、名字压在框线上；值的小块空着时写字段的提示，悬停浮出字段名。

## 当前状态

静态稿已定，待实施。

## 下一步

按 `plan.md` 实施：只读视图上下文、空值写提示、块的框与名字；Spec 输出 48、55；前端审查后合入。排在 t50 第 2 片合入之后。
