---
schema: nbook.task/v2
taskId: t36-select-readonly-no-chevron-space
status: done
updated: 2026-12-09
---

# Select 只读时收掉箭头的位置

## 目标与范围

Select 只读时不画箭头，也不再给箭头留位置。w00039 t54 第 15 轮 `r15-lib`（主会话推荐不改、理由是切换只读时宽度不变，开发者选了改）。

合同：组件文档 `Select.md` 的“只读”；没有 Spec 条目（`docs/specs/ui/forms.md` 输出 28 只管只读的交互）。

## 当前状态

2026-12-09 完成，分支 `feat/w00063-t35-t36-r15-lib` 合入 master（`7ae0f4c5f`）。

- 只读时箭头不渲染（原来是 `invisible` 占位），值那一格去掉给箭头让的右内边距，文字可以用到触发器的右内边距；`w-full` 或定宽的触发器宽度不变，宽度随内容的触发器切换只读时窄一个箭头。

## 证据

- 只读矩阵里 Select 的用例改成断言只读时没有箭头、改回可编辑后有箭头；同批 4 个文件 156 条过，nb-ui 类型检查过。

## 下一步

无。
