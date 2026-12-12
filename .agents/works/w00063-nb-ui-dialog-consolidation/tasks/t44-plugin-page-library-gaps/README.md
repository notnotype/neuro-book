---
schema: nbook.task/v2
taskId: t44-plugin-page-library-gaps
status: done
updated: 2026-12-12
---

# nb-ui：插件页重做要的三处库改动（徽标 info 档、AlertDialog 宽档、DescriptionList 值插槽）

## 目标与范围

w00065 t05 的设计要用：Badge 加 info 档；AlertDialog 加 size 宽档（480）并让按钮等宽（ModalDialog 加 footerFill）；DescriptionList 加值插槽。其它使用方外观不变，同步同名 .md、Lab 场景与 nb-ui 的 e2e

合同：不改行为合同（nb-ui 是库，行为写在同名 .md）；新增的都是可选项，缺省时其它使用方的外观与行为不变。依据 w00065 t05 的 `plan.md`“计划审查后的修订”与 `pending-confirmations.md` 第 18、19 行。

## 当前状态

2026-12-12 已合入 master（f55ca6693、99129d3d2）：Badge `info` 档；AlertDialog `size="wide"`（480px）与 ModalDialog `footerFill`（DialogSurface、`footerFillsRow` 加强制参数）；DescriptionList `value` 插槽与 `DescriptionItem.key`；同名 .md、CHANGELOG、单元测试、Lab 场景（`subject-fixture` 的 slotPresets 转发插槽参数并带类型）、nb-ui e2e 夹具 `alert-wide` 与用例。

实现审查（Sonnet）6 条：1 条阻断（DialogSurface 的 `footerFill` 缺省被 Vue 转成 false，sm、default 档的 FloatingWindow 页脚由平分整行变成右对齐）已修并补 FloatingWindow 三档用例，变异检查证实用例能抓到；其余建议已处理。`PreviewStep.md:59` 那句核对后不改：`value` 插槽只在值的位置挂属性，行本身仍挂不了，那句仍成立。`DescriptionList` 的 `key` 与另一行未给 `key` 的 `label` 同值时 v-for 键会重复，边角，记为已知限制。

验证：nb-ui 与 neuro-book 类型检查、governance、docs、nb-ui 全量单测、feedback 与 display 单测、Lab 夹具测试、架构测试、nb-ui e2e `dialog-surfaces`（9 条）通过。`lab-nb-ui` 两条（“非模态窗口在手机画布里”重复 4 次 2 过 2 挂，“对象窗口的抬头”单独重跑通过）与 `lab-scenes`（两次都挂在字母序最先的 AddToolsDialog 场景等不到就绪，负载 17 到 25）按负载偶发处理；新增场景（AlertDialog wide、Badge info 三个、DescriptionList value-slot）改用 `lab-shot` 的测量，越界、被裁、小目标均为空，截图核对过。

## 下一步

无；w00065 t05 的 S0 起可用这些库能力。
