---
schema: nbook.task/v2
taskId: t17-switch-label
status: done
updated: 2026-12-09
---

# Switch 带文字

## 目标与范围

Switch 加 label 与文字位置，和 Checkbox 的 label 一致；点文字也切换。w00039 t54 第 12 轮 r12-lib 的 switch-label

合同：组件文档 `Switch.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，合入 master。

- `Switch` 加 `label` 与 `labelPosition`（`start`、`end`，缺省 `end`）：有文字时根是 `<label>`，点文字也切换，开关经 `aria-labelledby` 以文字为名字（给了 `ariaLabel` 时以它为准），透传属性落在根上；没有文字时根仍是开关本身（单根，不改现有调用方拿到的 `$el`）。Lab：带文字、文字在前、带文字禁用；单测加带文字。

## 证据

- nb-ui 与应用类型检查过；`components.test.ts`、`readonly-matrix.test.ts`、`field-names.test.ts` 135 条过（新加带文字一条）。

## 下一步

无。
