---
schema: nbook.task/v2
taskId: t15-field-compact
status: active
updated: 2026-12-09
---

# Field 加小号标签与标签在左

## 目标与范围

Field 加小号标签（12 像素、次要色、与控件间距收小）与标签在控件左边的一行摆法（可给标签列宽，几行对齐）。w00039 t54 第 12 轮 r12-lib 的 field-compact

合同：组件文档 `Field.md`；没有 Spec 条目。

## 当前状态

2026-12-09 代码、文档、单测与 Lab 场景已提交在分支 `feat/w00063-t15-field-compact`，待负载降下来后跑 nb-ui 与应用的类型检查和新加的 e2e，过了再合入 master。

- `Field` 加 `size`（`sm` 标签 12px、次要色、与控件间距 4px）、`layout="inline"`（标签在左，两列网格按第一条基线对齐，控件与描述包在第二列）与 `labelWidth`（标签列宽）；inline 时不画 `label-extra`。Lab：`Field` 的 small、inline；单测 `field-names.test.ts` 加 inline；e2e：`lab-nb-ui` 加“字段的小号标签与标签在左”。

## 下一步

跑完验证（`/tmp/run-verify-rest.sh` 与 Lab e2e 队列）后写证据、合入；合入时 `lab-nb-ui.e2e.ts` 末尾与 Lab fixtures 和别的 Task 都在追加，按两边都保留解冲突。
