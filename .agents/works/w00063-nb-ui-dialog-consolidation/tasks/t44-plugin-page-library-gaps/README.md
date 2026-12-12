---
schema: nbook.task/v2
taskId: t44-plugin-page-library-gaps
status: planned
updated: 2026-12-12
---

# nb-ui：插件页重做要的三处库改动（徽标 info 档、AlertDialog 宽档、DescriptionList 值插槽）

## 目标与范围

w00065 t05 的设计要用：Badge 加 info 档；AlertDialog 加 size 宽档（480）并让按钮等宽（ModalDialog 加 footerFill）；DescriptionList 加值插槽。其它使用方外观不变，同步同名 .md、Lab 场景与 nb-ui 的 e2e

合同：不改行为合同（nb-ui 是库，行为写在同名 .md）；新增的都是可选项，缺省时其它使用方的外观与行为不变。依据 w00065 t05 的 `plan.md`“计划审查后的修订”与 `pending-confirmations.md` 第 18、19 行。

## 当前状态

2026-12-12：实现在分支 `feat/w00063-t44-plugin-page-library-gaps`（worktree `.worktree/w00063-t44-plugin-gaps`）提交 d11441732：Badge `info` 档；AlertDialog `size="wide"`（480px）与 ModalDialog `footerFill`（DialogSurface、`footerFillsRow` 加强制参数）；DescriptionList `value` 插槽与 `DescriptionItem.key`；同名 .md、CHANGELOG、单元测试、Lab 场景（`subject-fixture` 让 slotPresets 转发插槽参数）、nb-ui e2e 夹具 `alert-wide` 与用例。类型检查、governance、docs、nb-ui 全量单测与 Lab 夹具测试已过；待办：e2e（`dialog-surfaces`、`lab-scenes`）等负载降下来再跑，实现审查（Sonnet）进行中。

## 下一步

处理审查意见，跑 e2e，合入 master；然后开 w00065 t05 的 S0。
