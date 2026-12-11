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

2026-12-11 实施计划写好并审过一轮，**没有写任何代码**。停在这里等开发者决定：计划里发现 Spec 有几处原话做不到或会出问题（[plan.md](plan.md) 第 4 节，不读代码也能看）。

- 计划：[plan.md](plan.md)，切片细节在 `plan/`。
- 计划审查（Sonnet）：[plan-review-r1.txt](evidences/plan-review-r1.txt)，阻断 2、重要 17、建议 7；[逐条处理](evidences/plan-review-r1-handling.txt)：改 25 条、部分改 1 条。
- 只拿到目标的独立设计：[design-alt.txt](evidences/design-alt.txt)，对照在计划第 11 节。
- 修订后的计划还没有再审。

## 下一步

1. 开发者答复 [plan.md](plan.md) 第 12 节的 K2 到 K9、K11（K1、K10 已照推荐定，见[待确认清单](../../pending-confirmations.md)）。
2. 按答复改计划；修订后的计划做一次深入审查（开审前报预算）。
3. S0 改 Spec，之后按计划第 6 节实施。S1 要从 t03 的分支继续（`nb-plugin-format` 在那里），所以最好先合入 t03。

上线前要开发者亲自做的事列在 [plan.md](plan.md) 第 12 节末尾，不挡开发。
