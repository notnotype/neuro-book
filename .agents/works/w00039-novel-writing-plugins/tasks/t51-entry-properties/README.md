---
schema: nbook.task/v2
taskId: t51-entry-properties
status: planned
updated: 2026-12-01
---

# 条目属性对话框

## 目标与范围

把“移动到……”与“添加模块”合成一个两栏的“条目属性”对话框：种类、上级、分组、出场、马甲与模块的增删

来源：开发者 2026-12-01 的反馈。计划见 [`plan.md`](plan.md)，顾问意见见 `evidences/designer-gemini.txt`。

合同：[`canon/author-ui.md`](../../../../../docs/specs/canon/author-ui.md)（t51 输出 38、41、43；t52 输出 48、55）。

## 决定

1. 开发者看过计划要点后要求先看静态稿（2026-12-01）：在 Lab 草稿区出稿、发评审板，定了再实施。
2. 评审板第 1 轮（`artifacts/review`，草稿 `lab/web/drafts/w00039-t51`）：`t51-dialog` 同意按稿做（两栏，左栏种类、出场与可收起的“在设定里的位置”，右栏模块清单，取消勾选即去掉、行尾标记、页脚汇总、一次保存；390 宽换成“基本”“模块”两页）；`t51-title` 叫“条目属性”（2026-12-01）。

## 当前状态

静态稿已定（决定 2），实施中（分支 `t51/entry-properties`，worktree `.worktree/w00039-t51`）：
- Spec：`canon/author-ui.md` 输出 41 改写成条目属性，6、38、43 跟着改，仍标 planned（master `41172bd1a`）。
- 实现（`6f5b94637`）：新组件 `EntryPropertiesDialog`（取代 `AddComponentDialog`、`MoveDialog`，两者连同 dom 测试与 Lab 场景删掉）；`ComponentChecklist` 加 `removable`、`removing`（去掉了 `present` 事件与“恢复‘某某’”的写法）；`EntryPage` 的入口统一发 `properties`（带 `kind`、`appears`、`modules`），“＋”可读名“管理模块”、只要能写就出；宿主一次写入 `place` 加模块的增删。
- 验证：`typecheck` 过；dom 测试（`ComponentChecklist`、`NewEntryDialog`、`EntryPage`、`entry-page`、Lab 场景覆盖）114 条过。e2e 与前端实现审查进行中。

## 下一步

按 [`plan.md`](plan.md) 实施：Spec 先改，再 `ComponentChecklist` 的 `removable`、新对话框、宿主接上与 e2e。
