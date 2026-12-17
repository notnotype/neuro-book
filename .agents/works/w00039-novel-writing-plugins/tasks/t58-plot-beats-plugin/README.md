---
schema: nbook.task/v2
taskId: t58-plot-beats-plugin
status: planned
updated: 2026-12-16
---

# 剧情插件第二版：一场戏、视角、标签、检查与 Agent 工具

## 目标与范围

待补充。

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-16 经 nbdev 新建，尚未开工。

## 下一步

待补充。

## t56 留给本 Task 的

- 应用 `canon.test.ts`“诊断经项目内接口登记”的最后一句在 t56 第 8a 段从 `page.complete === true` 放宽为“非剧情插件的诊断都算得出”（剧情插件的 `nbook.plot.fs.*` 诊断还读旧形状）；剧情插件改完后恢复成 `complete === true`。
- 第一版作者工作台的因果提示旧算法搬到了 `plot/core/author/causal.ts`（原 canon `shared/causal.ts`），改写或删除；Agent `changes` 的 `causal` 筛选由剧情插件登记 `canonCausalChecksKey`（`nbook.canon/causal-checks`）的提供方接上 `isolated`、`rootless`、`danglingWritten`。
- 应用 `xingxia.test.ts`“带剧情数据的星瑕样本（--plot）”在 t56 第 8b 段起失败：剧情插件的提供方还是旧形状（`provider-error`）；剧情插件改完后转绿。
