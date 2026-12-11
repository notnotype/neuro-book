---
schema: nbook.task/v2
taskId: t02-market-server
status: active
updated: 2026-12-11
---

# 官方市场服务端模块

## 目标与范围

在官方站上加市场模块：账号接入、发布者名与仓库登记、收录与自动检查、首发审核、下架与封禁、索引生成与签名、可开关的副本存放。网页前端在 t04。

合同：[`site.market`](../../../../../docs/specs/site/market.md)（planned）、[`site.operations`](../../../../../docs/specs/site/operations.md) 输出 16；[官方插件市场提案](../../../../../docs/proposals/official-plugin-market.md)、[ADR 0071](../../../../../docs/adr/0071-official-plugin-market-artifacts-and-signed-index.md)。

## 当前状态

2026-12-11 开发者定：[plan.md](plan.md) 第 12 节的 K 项都按推荐（Spec 要改的地方见第 4 节）；账号状态查询接口与子进程系统级隔离另开 [t06](../t06-account-status-lookup/README.md)、[t07](../t07-ingest-sandbox/README.md)。计划审过两轮、Spec 已改（S0）。实施在分支 `feat/w00065-official-plugin-market`：S3 做完（`da5b47d55`），S1 由子代理在另一个分支上做。

- 计划：[plan.md](plan.md)，切片细节在 `plan/`。
- 计划审查（Sonnet）：[plan-review-r1.txt](evidences/plan-review-r1.txt)，阻断 2、重要 17、建议 7；[逐条处理](evidences/plan-review-r1-handling.txt)：改 25 条、部分改 1 条。
- 只拿到目标的独立设计：[design-alt.txt](evidences/design-alt.txt)，对照在计划第 11 节。
- 深入审查（Opus）：[plan-review-r2-opus.txt](evidences/plan-review-r2-opus.txt)，阻断 1、重要 7、建议 7，全部改进计划。omp 的一份还在后台跑。
- S3 验证：官方站四个包受影响的测试与类型检查通过；子进程基线内存见 [worker-baseline-memory.txt](evidences/worker-baseline-memory.txt)。

## 下一步

1. 合入 S1，做 S2、S4 到 S8。
2. omp 的审查报告回来后对照当前计划处理，修正单独提交。

上线前要开发者亲自做的事列在 [plan.md](plan.md) 第 12 节末尾，不挡开发。
