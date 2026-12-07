---
schema: nbook.task/v2
taskId: t05-explorer-folder-motion
status: done
updated: 2026-12-07
---

# 资源管理器展开收起动画重叠（PR 271，要在 VirtualTree 上重做）

## 目标与范围

资源管理器（与共用同一棵树的设定树）展开收起时，子项不盖住相邻行。PR 271 合不进现在的实现，按它的方案在 `nb-tree` 的 `VirtualTree` 上做。

合同：`docs/specs/ui/virtual-tree.md` 输出 12、`docs/specs/workbench/files-explorer.md` 的“行的样子”（已改）。

## 当前状态

- 2026-12-07 完成：master 合并提交 0bbfa8c85。用的是 Danieldexter 在 PR 271 评论里给出的移植提交（他们 fork 上的 dfc96e06e，把 sevenfate 的方案搬到 `VirtualTree`），`cherry-pick` 保留原作者，变更记录写两位。它不是 PR，GitHub 不会自动标记任何东西。
- 复现：组件换回改动前，移植带来的逐帧用例量到短目录与 120 章的活页夹开合都有重叠帧，最多 28px（一整行）；改后 6 组采样重叠帧全为 0。
- 行为变化：几处目录同时开合（例如“全部收起”）现在直接换，不放进出动画。
- 验证：`nb-tree` 类型检查与 28 条测试、设定与资源管理器 vitest 438 条、`canon-entry-tree-drag` e2e 5 条、`vue-tsc`（web、browser-test）通过。`files-explorer` e2e 32 条过 31 条：`:758` 停在右键菜单被裁的断言（改动前同样），临时跳过那一行后其余断言通过。
- 偶发失败的对照：整份第一遍里 `files-explorer:1498`（当前对话跟随）失败过 1 次（`inView(mountA)` 连续 15 秒为真）。之后在 t05 合入前（e661a5979）与现在的产物上交替各跑那一组 15 遍，1498 两边都没再失败；连同之前的运行，带修法 30 遍失败 1 次。新动画的结束帧就是布局位置，按代码推断它不能让行长时间停在错位上，原因没查到。
- 同一轮对照里带修法的第 3 遍 `files-explorer:1719` 失败 1 次：用例开头要求对话输入框还没画出来，实得已经画着，发生在任何树操作之前，与本次改动无关。
- `lab-explorer` e2e 通过。

## 下一步

无。
