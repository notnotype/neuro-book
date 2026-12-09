---
schema: nbook.task/v2
taskId: t22-select-readonly-look
status: done
updated: 2026-12-09
---

# Select 只读时有锁定的样子

## 目标与范围

Select 的 readonly 外观：虚线边、底色下沉一点、不画下拉箭头，可聚焦不可展开（forms.md 输出 28 不变）。w00039 t54 第 13 轮 r13-lib

合同：组件文档 `Select.md` 的“交互”只读一条；没有 Spec 条目。

## 当前状态

2026-12-09 完成，分支 `feat/w00063-t22-select-readonly-look` 合入 master。开发者在 w00039 t54 评审板 v13 的 `r13-lib` 选了这条。

- `Select` 只读时是锁着的样子：虚线边、底色比字段下沉一点（`--text-main` 5% 叠在 `--control-surface` 上）、字用次要色、下拉箭头隐藏但仍占位（切换只读宽度不变）；悬停不加深边（`styles.css` 的悬停规则排除 `aria-readonly`）。仍可聚焦（forms.md 输出 28 不变）。

## 证据

- nb-ui `readonly-matrix.test.ts` 与 `popup` 目录 63 条过（只读一条加了虚线边与箭头隐藏、改回可编辑后恢复）；nb-ui 类型检查过。外观在草稿的编辑窗口里看（默认落章）。

## 下一步

无。
