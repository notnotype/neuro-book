---
schema: nbook.task/v2
taskId: t14-input-inline
status: done
updated: 2026-12-09
---

# Input、Textarea 加像文字的外观

## 目标与范围

Input、Textarea 加 inline 外观：平时像正文（透明底、透明边占位），悬停显淡底，聚焦才是带框的输入框，排版不跳；标题级文字就地编辑用。w00039 t54 第 12 轮 r12-lib 的 input-inline

合同：组件文档 `Input.md`、`Textarea.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，合入 master。

- `Input`、`Textarea` 加 `variant="inline"`：平时透明、文字与容器同一条左边线（透明边框占位，左右留白用负外边距抵掉），悬停铺 5% 底，聚焦才有边框、底与光晕；字号、字重、行高与颜色从容器继承；出错时平时也描红边；`Textarea` 的 inline 不可拖拽缩放。样式在 `styles.css` 的 `.nb-ui-control-inline`。Lab：`Input` 的 inline、inline-invalid，`Textarea` 的 inline；e2e：`lab-nb-ui` 加“像正文的输入框”。

## 证据

- nb-ui 与应用（`tsconfig.web.json`）类型检查过；nb-ui 表单单测 85 条过。
- e2e：`lab-nb-ui` 的“像正文的输入框”（文字与容器左边线差 0；悬停有底、聚焦有边，框的大小不变；出错平时描红边；Textarea 不可拖拽）负载 9 时过。

## 下一步

无。
