---
schema: nbook.task/v2
taskId: t18-button-xs-link
status: done
updated: 2026-12-09
---

# Button 加 xs 档与强调色文字按钮

## 目标与范围

Button 加 24 像素的 xs 档（与 IconButton、SegmentedControl 的 xs 同高）与强调色文字按钮（“+ 关联未回收伏笔”那种）。w00039 t54 第 12 轮 r12-lib 的 button-xs

合同：组件文档 `Button.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，合入 master。

- `Button` 加 `xs` 档（定值 24px，同 `IconButton`、`SegmentedControl` 的 `xs`）与 `accent` 变体（强调色的文字按钮，同 `IconButton` 的 `accent`；Task 名里的“link”没有用，与已有的变体名对齐）。Lab：xs、accent；单测加两条。

## 证据

- nb-ui 与应用类型检查过；`components.test.ts`、`token-consumption.test.ts` 124 条过（新加 xs 与 accent 一条）。

## 下一步

无。
