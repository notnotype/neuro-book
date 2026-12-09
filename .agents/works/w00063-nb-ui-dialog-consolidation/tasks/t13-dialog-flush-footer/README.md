---
schema: nbook.task/v2
taskId: t13-dialog-flush-footer
status: active
updated: 2026-12-09
---

# 窗口去掉面板内边距，页脚能禁用确认

## 目标与范围

FloatingWindow、ModalDialog 加 flush（面板内边距与行间距归零，横带、左栏能贴到窗边）；默认页脚能禁用确认按钮（不连带挡关闭与改大小）；footer 插槽拿到按钮该不该铺满整行。w00039 t54 第 12 轮 r12-lib 的 dialog-flush、dialog-footer

合同：组件文档 `ModalDialog.md`（布局、默认页脚）、`FloatingWindow.md`、`DialogSurface.md`；没有 Spec 条目。

## 当前状态

2026-12-09 代码、文档、单测与 Lab 场景已提交在分支 `feat/w00063-t13-dialog-flush-footer`，待负载降下来后跑 nb-ui 与应用的类型检查和新加的 e2e，过了再合入 master。

- `FloatingWindow`、`ModalDialog` 加 `flush`（面板不留白，标题栏与页脚带上原来的留白、位置不变，正文贴满窗宽）与 `confirmDisabled`（只禁用默认页脚的确认按钮）；`footer` 插槽多给 `fillsRow`。设计语言“对话框不是三段式盒子”第 1 条加编辑器型窗口属性带的例外（w00039 t54 r12-band）。Lab：`FloatingWindow` 的 `flush` 场景。单测：`ModalDialog.test.ts` 加 confirmDisabled 与 fillsRow；e2e：`lab-nb-ui` 加“编辑器型窗口（flush）”。

## 下一步

跑完验证（`/tmp/run-verify-rest.sh` 与 Lab e2e 队列）后写证据、合入；合入时 `lab-nb-ui.e2e.ts` 末尾与 Lab fixtures 和别的 Task 都在追加，按两边都保留解冲突。
