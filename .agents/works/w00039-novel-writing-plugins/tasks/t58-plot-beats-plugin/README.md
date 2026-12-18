---
schema: nbook.task/v2
taskId: t58-plot-beats-plugin
status: done
updated: 2026-12-18
---

# 剧情插件第二版：一场戏、视角、标签、检查与 Agent 工具

## 目标与范围

剧情插件改到第二版语义，并加上拍之上的一层：一场戏、视角、标签、检查、剧情插件的写入组合与 Agent 工具；删掉第一版故事编排界面与剧情线种类。因果网图与章节编排界面在 t59、t60。范围与切法见 [计划](plan.md)。

合同：[`plot.beats`](../../../../../docs/specs/plot/beats.md)（新建）与其余 `plot/` Spec 的 planned 句、[`canon.agent-tools`](../../../../../docs/specs/canon/agent-tools.md) 输出 23b、23f。

## 当前状态

2026-12-18 全部 S1–S7 完成并结项。执行位置：`.worktree/w00039-t56-plot-beats`，分支 `feat/w00039-t56-plot-beats`（接在 `t56` 提交 `9bbbe9431` 后，本轮不合入 `master`），最终 HEAD `e6af147ce`（共 9 个提交：`40b9d4dcb` → `c4f3ba8d1` → `3583cb1a3` → `51c60044c` → `fd3313649` → `232b65096` → `bada74b1a` → `5d95e04f9` → `e6af147ce`）。

全量收口验证通过：`nb-canon` 1186 pass + typecheck 0；`neuro-book` 三段 typecheck 0、剧情/设定 Vitest 52 文件 430 pass、架构与 `core/beats` 42 pass、`nb-time` 与 `neuro-book` `test:affected` 全部清零；`plot-scale.ts` 7 个作者方法首次/热读全部达标；8 个收口 e2e（`plot-author` 8/8 全绿、`canon-author`/`canon-layouts`/`canon-tags`/`canon-world-kinds` 全绿，其余 4 项与 `t56` 8c 基线逐条一致，零新增失败）；`governance:check` 与 `docs:check` 零失败。完整记录与留给 `t59`/`t60` 的接口交接清单见 [evidences/s1-s7-handback.md](evidences/s1-s7-handback.md)。

## 下一步

1. 已结项（分支 `feat/w00039-t56-plot-beats` HEAD `e6af147ce` 交接给后续 `t59` 因果网图与 `t60` 章节编排/编辑窗口）。
2. 待 `t59`/`t60` 决定是否合并前统一合入 `master` 时，一并晋升 `t56`/`t58` 已实现的 Spec `planned` 条款、清理 `revisions.md` 对已删 `edits-differential.test.ts` 的链接并更新 `CHANGELOG.md`。

## t56 留给本 Task 的

- 应用 `canon.test.ts`“诊断经项目内接口登记”的最后一句在 t56 第 8a 段从 `page.complete === true` 放宽为“非剧情插件的诊断都算得出”（剧情插件的 `nbook.plot.fs.*` 诊断还读旧形状）；剧情插件改完后恢复成 `complete === true`。
- 第一版作者工作台的因果提示旧算法搬到了 `plot/core/author/causal.ts`（原 canon `shared/causal.ts`），改写或删除；Agent `changes` 的 `causal` 筛选由剧情插件登记 `canonCausalChecksKey`（`nbook.canon/causal-checks`）的提供方接上 `isolated`、`rootless`、`danglingWritten`。
- 应用 `xingxia.test.ts`“带剧情数据的星瑕样本（--plot）”在 t56 第 8b 段起失败：剧情插件的提供方还是旧形状（`provider-error`）；剧情插件改完后转绿。
