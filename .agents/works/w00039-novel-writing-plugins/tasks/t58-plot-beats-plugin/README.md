---
schema: nbook.task/v2
taskId: t58-plot-beats-plugin
status: active
updated: 2026-12-17
---

# 剧情插件第二版：一场戏、视角、标签、检查与 Agent 工具

## 目标与范围

剧情插件改到第二版语义，并加上拍之上的一层：一场戏、视角、标签、检查、剧情插件的写入组合与 Agent 工具；删掉第一版故事编排界面与剧情线种类。因果网图与章节编排界面在 t59、t60。范围与切法见 [计划](plan.md)。

合同：[`plot.beats`](../../../../../docs/specs/plot/beats.md)（新建）与其余 `plot/` Spec 的 planned 句、[`canon.agent-tools`](../../../../../docs/specs/canon/agent-tools.md) 输出 23b、23f。

## 当前状态

2026-12-17 开工（Orca 派单接力）。执行位置：`.worktree/w00039-t56-plot-beats`，分支 `feat/w00039-t56-plot-beats`（接在 t56 后，本轮不合入）。起点 `84d6d286c`：应用后端类型检查 382 处错误，几乎全在 `plot/`。计划写好，Sonnet 审查中。

## 下一步

1. 审查意见处理后按 [计划](plan.md) 的 S1 到 S7 派编码子代理。

## t56 留给本 Task 的

- 应用 `canon.test.ts`“诊断经项目内接口登记”的最后一句在 t56 第 8a 段从 `page.complete === true` 放宽为“非剧情插件的诊断都算得出”（剧情插件的 `nbook.plot.fs.*` 诊断还读旧形状）；剧情插件改完后恢复成 `complete === true`。
- 第一版作者工作台的因果提示旧算法搬到了 `plot/core/author/causal.ts`（原 canon `shared/causal.ts`），改写或删除；Agent `changes` 的 `causal` 筛选由剧情插件登记 `canonCausalChecksKey`（`nbook.canon/causal-checks`）的提供方接上 `isolated`、`rootless`、`danglingWritten`。
- 应用 `xingxia.test.ts`“带剧情数据的星瑕样本（--plot）”在 t56 第 8b 段起失败：剧情插件的提供方还是旧形状（`provider-error`）；剧情插件改完后转绿。
