---
schema: nbook.task/v2
taskId: t15-field-compact
status: done
updated: 2026-12-09
---

# Field 加小号标签与标签在左

## 目标与范围

Field 加小号标签（12 像素、次要色、与控件间距收小）与标签在控件左边的一行摆法（可给标签列宽，几行对齐）。w00039 t54 第 12 轮 r12-lib 的 field-compact

合同：组件文档 `Field.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，合入 master。

- `Field` 加 `size`（`sm` 标签 12px、次要色、与控件间距 4px）、`layout="inline"`（标签在左，两列网格按第一条基线对齐，控件与描述包在第二列）与 `labelWidth`（标签列宽）；inline 时不画 `label-extra`。Lab：`Field` 的 small、inline；单测 `field-names.test.ts` 加 inline；e2e：`lab-nb-ui` 加“字段的小号标签与标签在左”。

## 证据

- nb-ui 与应用类型检查过；nb-ui 表单单测 86 条过（新加标签在左一条）。
- e2e：`lab-nb-ui` 的“字段的小号标签与标签在左”（小号标签 12px、离控件 4px；标签列 40px 加列距 8px，控件从 48px 起，标签落在控件上下沿之间）负载 12 时过。

## 下一步

无。
