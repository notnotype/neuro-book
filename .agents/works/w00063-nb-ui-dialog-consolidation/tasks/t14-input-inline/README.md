---
schema: nbook.task/v2
taskId: t14-input-inline
status: active
updated: 2026-12-09
---

# Input、Textarea 加像文字的外观

## 目标与范围

Input、Textarea 加 inline 外观：平时像正文（透明底、透明边占位），悬停显淡底，聚焦才是带框的输入框，排版不跳；标题级文字就地编辑用。w00039 t54 第 12 轮 r12-lib 的 input-inline

合同：组件文档 `Input.md`、`Textarea.md`；没有 Spec 条目。

## 当前状态

2026-12-09 代码、文档、单测与 Lab 场景已提交在分支 `feat/w00063-t14-input-inline`，待负载降下来后跑 nb-ui 与应用的类型检查和新加的 e2e，过了再合入 master。

- `Input`、`Textarea` 加 `variant="inline"`：平时透明、文字与容器同一条左边线（透明边框占位，左右留白用负外边距抵掉），悬停铺 5% 底，聚焦才有边框、底与光晕；字号、字重、行高与颜色从容器继承；出错时平时也描红边；`Textarea` 的 inline 不可拖拽缩放。样式在 `styles.css` 的 `.nb-ui-control-inline`。Lab：`Input` 的 inline、inline-invalid，`Textarea` 的 inline；e2e：`lab-nb-ui` 加“像正文的输入框”。

## 下一步

跑完验证（`/tmp/run-verify-rest.sh` 与 Lab e2e 队列）后写证据、合入；合入时 `lab-nb-ui.e2e.ts` 末尾与 Lab fixtures 和别的 Task 都在追加，按两边都保留解冲突。
