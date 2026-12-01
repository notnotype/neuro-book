---
schema: nbook.task/v2
taskId: t52-layout-editor-wysiwyg
status: done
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

已完成（2026-12-01），合入 master（`1bd39fd54`）：
- Spec：输出 55 加“富文本照模块的用户视图画”，48 写明视图标签在主文字里写标题（master `e08d98123`、`24123bafe`、`20dd45ef4`）；已晋升。
- 实现：`ChipContext.emptyHint`（空值写提示，状态 `empty`，读屏与浮层写“还没填”）；`RichContext.layout`（`viewContext` 给只读入口、`emptyHint`），整块摆的视图标签挂真实界面（`data-chip-view="live"`），`<Fields>` 照旧写标题（节点视图拿不到 inject 的入口）；框与名字用 `data-chip-name` 加伪元素；Lab 场景 `EntryRichInput` 的 `layout`。
- 与计划不同：编辑器里挂组件的那层本来就是 `inert`，“写入按钮不可用、悬停写原因”做不到，改成整块只读、点了是选中（Spec 照此写）。
- 审查（Sonnet）：重要 3、建议 5，处理见 `evidences/impl-review-triage.txt`。
- 验证：web 类型检查、`entry-chip` 单测、`EntryRichInput` 55 条、`entry-page`“照用户视图画”、Lab 场景检查都过；变异（不挂真实界面、宿主不给 layout、只读换可写）各被抓到；e2e `canon-layout-edit` 9 条全过，`canon-layouts`、`canon-tags` 只挂已知的 canon-tags:221；开发服务上点过编辑版式（亮色截图看过框、名字、空值占位，没有页面错误）。

## 下一步

无。后续：`<Fields>` 在编辑版式里挂真实字段表要把入口做成属性传进去（现在经 inject），另开再做。
