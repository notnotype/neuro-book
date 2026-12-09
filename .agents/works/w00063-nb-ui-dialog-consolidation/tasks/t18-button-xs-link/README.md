---
schema: nbook.task/v2
taskId: t18-button-xs-link
status: active
updated: 2026-12-09
---

# Button 加 xs 档与强调色文字按钮

## 目标与范围

Button 加 24 像素的 xs 档（与 IconButton、SegmentedControl 的 xs 同高）与强调色文字按钮（“+ 关联未回收伏笔”那种）。w00039 t54 第 12 轮 r12-lib 的 button-xs

合同：组件文档 `Button.md`；没有 Spec 条目。

## 当前状态

2026-12-09 代码、文档、单测与 Lab 场景已提交在分支 `feat/w00063-t18-button-xs-link`，待负载降下来后跑 nb-ui 与应用的类型检查和新加的 e2e，过了再合入 master。

- `Button` 加 `xs` 档（定值 24px，同 `IconButton`、`SegmentedControl` 的 `xs`）与 `accent` 变体（强调色的文字按钮，同 `IconButton` 的 `accent`；Task 名里的“link”没有用，与已有的变体名对齐）。Lab：xs、accent；单测加两条。

## 下一步

跑完验证（`/tmp/run-verify-rest.sh` 与 Lab e2e 队列）后写证据、合入；合入时 `lab-nb-ui.e2e.ts` 末尾与 Lab fixtures 和别的 Task 都在追加，按两边都保留解冲突。
