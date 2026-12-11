---
schema: nbook.task/v2
taskId: t02-market-server
status: done
updated: 2026-12-11
---

# 官方市场服务端模块

## 目标与范围

在官方站上加市场模块：账号接入、发布者名与仓库登记、收录与自动检查、首发审核、下架与封禁、索引生成与签名、可开关的副本存放。网页前端在 t04。

合同：[`site.market`](../../../../../docs/specs/site/market.md)（implemented）、[`site.operations`](../../../../../docs/specs/site/operations.md) 输出 16；[官方插件市场提案](../../../../../docs/proposals/official-plugin-market.md)、[ADR 0071](../../../../../docs/adr/0071-official-plugin-market-artifacts-and-signed-index.md)。

## 当前状态

2026-12-11 做完并合入本地 master（合并提交 `ba5d61b0f`）。[`site.market`](../../../../../docs/specs/site/market.md) 逐条核对后晋升 implemented，operations 输出 4、16 与命令表、配置表里市场相关的（planned）已去掉。账号状态查询接口与子进程系统级隔离另开 [t06](../t06-account-status-lookup/README.md)、[t07](../t07-ingest-sandbox/README.md)。

- 计划：[plan.md](plan.md)，切片细节在 `plan/`。
- 计划审查：Sonnet [plan-review-r1.txt](evidences/plan-review-r1.txt)，Opus [plan-review-r2-opus.txt](evidences/plan-review-r2-opus.txt)，omp [plan-review-r2-omp.txt](evidences/plan-review-r2-omp.txt)（超时截停，[处理](evidences/plan-review-r2-omp-handling.txt)）；独立设计 [design-alt.txt](evidences/design-alt.txt)。
- 实现审查（快速审查，一个 Sonnet）：[impl-review-sonnet.txt](evidences/impl-review-sonnet.txt)，处理见 [impl-review-sonnet-handling.txt](evidences/impl-review-sonnet-handling.txt)：改 9 条、接受 1 条。没有用深入审查。
- 验证：nb-site-market 70 条单测；官方站四个包及消费者的受影响测试与类型检查全过；干净克隆构建镜像加 smoke（含市场一轮）通过；应用包受影响测试只有 `sdk.test.ts` 两条原有失败（master 上同样失败），资源管理器一条超时在低负载下单独重跑通过。内存见 [image-memory.txt](evidences/image-memory.txt)、[worker-peak-memory.txt](evidences/worker-peak-memory.txt)。

## 与计划的出入

- 登录与会话抽成 `nb-site-bff`，共用格式搬进 `nb-plugin-format`（计划 S1、S2）；S2 没有写固定哈希的单测，会话 cookie 名按模块分。
- S4：`publishNow` 同步完成；S5：检查并发 4 个插件、账号间公平，下载名额全站 1 个；子进程内存上限 400 MiB（计划写 320，合法大包实测峰值 355）。
- S6：官方站命令加了分组与选项；`import-bans` 不要求服务停着；作者下架的理由不记。S7：副本下载在主进程；填副本的循环在发布后也跑；名单外主机只记告警。
- 实现审查后的改动：304 不当作失败；进行中再点“立即检查”并入同一次（`restart()` 专给改地址与批准来源）；限流窗口改为每分钟；去掉会话密钥配置；带 `+` 的版本跳过；索引最低一档先每个插件只留一个版本。
- Spec 按核对改成贴实现的地方：见 [pending-confirmations](../../pending-confirmations.md) 第 12 到 17 项。

## 下一步

无。上线前要开发者亲自做的事（OIDC 客户端登记、服务器上生成第一把签名钥并把公钥填进应用的公钥表、域名、证书、Nginx 与 Compose）列在 [plan.md](plan.md) 第 12 节末尾；网页前端与应用界面见 t04、t05（要开发者在评审板上作答）。
