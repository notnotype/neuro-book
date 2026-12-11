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

2026-12-11 实施计划写好并审过一轮，**没有写任何代码**。同日开发者定：[plan.md](plan.md) 第 12 节的 K 项都按推荐（Spec 要改的地方见第 4 节）；账号状态查询接口与子进程系统级隔离另开 [t06](../t06-account-status-lookup/README.md)、[t07](../t07-ingest-sandbox/README.md)。现在对修订后的计划做深入审查（Opus 与 omp，开发者同意了预算）。

- 计划：[plan.md](plan.md)，切片细节在 `plan/`。
- 计划审查（Sonnet）：[plan-review-r1.txt](evidences/plan-review-r1.txt)，阻断 2、重要 17、建议 7；[逐条处理](evidences/plan-review-r1-handling.txt)：改 25 条、部分改 1 条。
- 只拿到目标的独立设计：[design-alt.txt](evidences/design-alt.txt)，对照在计划第 11 节。
- 修订后的计划：深入审查进行中。

## 下一步

1. 处理深入审查的发现，改计划。
2. S0 改 Spec，之后按计划第 6 节实施。t03 已合入 master（`8c8494e65`），分支从 master 接着开。

上线前要开发者亲自做的事列在 [plan.md](plan.md) 第 12 节末尾，不挡开发。
