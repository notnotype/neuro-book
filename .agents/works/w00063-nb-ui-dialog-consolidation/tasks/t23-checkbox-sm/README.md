---
schema: nbook.task/v2
taskId: t23-checkbox-sm
status: done
updated: 2026-12-09
---

# Checkbox 加小号

## 目标与范围

Checkbox 加 size：sm 是 15 像素的方框、12 像素的字，md 是现在的 18 像素。w00039 t54 第 13 轮 r13-lib

合同：组件文档 `Checkbox.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，分支 `feat/w00063-t23-checkbox-sm` 合入 master。开发者在 w00039 t54 评审板 v13 的 `r13-lib` 选了这条。

- `Checkbox` 加 `size`：`sm` 15px 方框、圆角 4px、字 `--text-xs`、间距收小；缺省 `md` 不变（18px）。Lab 加小号场景。

## 证据

- nb-ui 表单单测 88 条过（新加尺寸一条）；nb-ui 类型检查过。

## 下一步

无。
