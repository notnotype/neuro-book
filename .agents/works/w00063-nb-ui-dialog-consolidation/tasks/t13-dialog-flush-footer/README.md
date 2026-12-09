---
schema: nbook.task/v2
taskId: t13-dialog-flush-footer
status: done
updated: 2026-12-09
---

# 窗口去掉面板内边距，页脚能禁用确认

## 目标与范围

FloatingWindow、ModalDialog 加 flush（面板内边距与行间距归零，横带、左栏能贴到窗边）；默认页脚能禁用确认按钮（不连带挡关闭与改大小）；footer 插槽拿到按钮该不该铺满整行。w00039 t54 第 12 轮 r12-lib 的 dialog-flush、dialog-footer

合同：组件文档 `ModalDialog.md`（布局、默认页脚）、`FloatingWindow.md`、`DialogSurface.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，合入 master。

- `FloatingWindow`、`ModalDialog` 加 `flush`（面板不留白，标题栏与页脚带上原来的留白、位置不变，正文贴满窗宽）与 `confirmDisabled`（只禁用默认页脚的确认按钮）；`footer` 插槽多给 `fillsRow`。设计语言“对话框不是三段式盒子”第 1 条加编辑器型窗口属性带的例外（w00039 t54 r12-band）。Lab：`FloatingWindow` 的 `flush` 场景。单测：`ModalDialog.test.ts` 加 confirmDisabled 与 fillsRow；e2e：`lab-nb-ui` 加“编辑器型窗口（flush）”。

## 证据

- nb-ui 与应用类型检查过；`feedback` 目录单测 132 条过（新加 confirmDisabled 与 fillsRow 一条）。
- e2e：`lab-nb-ui` 的“编辑器型窗口（flush）”（属性带贴满窗口边框以内；标题与最右的页脚按钮离窗边的距离与普通窗口相同；保存禁用、取消照常关窗）负载 12 时过。第一次失败是用例拿属性带和含 1px 边框的外框比，改成和内沿比。

## 下一步

无。
