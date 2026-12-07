---
schema: nbook.task/v2
taskId: t05-explorer-folder-motion
status: active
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
- 没归清的一次失败：第一遍整份运行时 `files-explorer:1498`（当前对话跟随）失败 1 次，之后同样的修法下 14 遍全过；改动前只跑过 1 遍（通过），没有做交替对照。

## 下一步

无。1498 再出现时先做改动前后交替对照。
