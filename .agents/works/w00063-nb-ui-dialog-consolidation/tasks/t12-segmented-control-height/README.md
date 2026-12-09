---
schema: nbook.task/v2
taskId: t12-segmented-control-height
status: done
updated: 2026-12-09
---

# SegmentedControl 与同档控件同高

## 目标与范围

SegmentedControl 的 xs、sm、md 整体高度等于 --control-h-xs/sm/md 对应档（实测 sm 32、xs 30，比同档 Select、Button 高 2 到 4 像素）；修按钮高度算式，查调用方与 e2e

合同：组件文档 `packages/nb-ui/src/components/controls/SegmentedControl.md` 的“布局”；没有 Spec 条目。

## 当前状态

2026-12-09 完成，分支 `feat/w00063-t12-segmented-control-height` 合入 master。

- 量到的问题：nbook 下 `SegmentedControl` 的 `sm` 整组高 32、`xs` 高 30，同档的 `Select`、`Button` 是 28（段高按 `--control-h-sm` 减一档间距算，漏了根的 2px 内边距与上下边框）；没有记录的理由。w00039 t54 第 12 轮的对照找出来，评审板 v12 列为直接修。
- 改法：`sm` 整组高等于 `--control-h-sm`，`xs` 是定值 24px（同 `IconButton` 的 `xs`）；段高是它减去根的 2px 内边距与上下边框。`SegmentedControl.md` 的“布局”写明。85 处调用变矮（`sm` 36 处矮 4px，`xs` 49 处矮 6px）；搜过调用方，没有按旧高度写死尺寸的。
- Lab：`IconButton` 加 `xs` 场景。

## 证据

- 单测：nb-ui `readonly-matrix.test.ts`、`components.test.ts` 125 条过。
- e2e：`lab-nb-ui.e2e.ts` 新加“同档控件同高”（`sm` 档 Button、IconButton、Select、SegmentedControl 一样高，`xs` 档 IconButton 与 SegmentedControl 一样高），负载 11 时过。头两次在负载 31 时等不到 Lab 就绪（冷启动编译慢，用例连开 6 个场景），给这条用例放宽到 3 分钟。

## 下一步

无。
