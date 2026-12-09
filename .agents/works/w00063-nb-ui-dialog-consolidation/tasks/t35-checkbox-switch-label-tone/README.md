---
schema: nbook.task/v2
taskId: t35-checkbox-switch-label-tone
status: done
updated: 2026-12-09
---

# Checkbox、Switch 的文字加次要色一档

## 目标与范围

Checkbox、Switch 带的文字可以用次要色，调用方不再写样式盖组件的颜色。w00039 t54 第 15 轮 `r15-lib`（编辑场景窗口拖动条里的“日常”要和旁边的“场景”同为次要色，原先由窗口写一条样式盖掉组件的颜色）。

合同：组件文档 `Checkbox.md`、`Switch.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，分支 `feat/w00063-t35-t36-r15-lib` 合入 master（`7ae0f4c5f`）。开发者在 w00039 t54 评审板 v14 的 `r15-lib` 选了这条。

- `Checkbox`、`Switch` 加 `labelTone`：`main`（缺省，正文色）与 `secondary`（`--text-secondary`，和 `Field` 的小号标签同一档）；`Checkbox` 的说明文字照旧是 `--text-muted`，`Switch` 没有 `label` 时不起作用。名字不用 `tone`：`Badge`、`Banner` 的 `tone` 是状态色，同一个词不表示两种意思。

## 证据

- nb-ui 表单契约、只读矩阵、字段命名与组件总测 4 个文件 156 条过（新加文字色一条；把 `Switch` 的次要色分支改坏时这条失败，已恢复）；nb-ui 类型检查过。

## 下一步

无。w00039 t54 草稿里“日常”的盖色样式在第 16 轮换成 `labelTone="secondary"`。
