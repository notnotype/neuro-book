---
schema: nbook.task/v2
taskId: t08-market-public-catalog
status: planned
updated: 2026-12-12
---

# 市场服务端补充：公开目录接口与展示字段

## 目标与范围

为 t04 的完整公开页补服务端与格式：匿名目录接口、分类与标签字段（清单、包说明、nbooke pack、索引）、首次收录时刻、精选表、索引 repository 改写钉住的来源、作者控制台与管理区的列表合同缺口

合同：改 [`site.market`](../../../../docs/specs/site/market.md)（公开目录接口、首次收录时刻、精选、管理区列表、作者列表字段）、[`runtime.plugin-manifest`](../../../../docs/specs/runtime/plugin-manifest.md)（可选的 `categories`、`keywords`）、[`runtime.plugin-sources`](../../../../docs/specs/runtime/plugin-sources.md)（包说明加这两个字段，`nbooke pack` 抄入）、[`runtime.plugin-marketplace`](../../../../docs/specs/runtime/plugin-marketplace.md)（首次收录时刻可选字段、客户端可忽略）。

## 来由

[t04](../t04-market-site-frontend/README.md) 第 1 轮评审板（2026-12-12）：开发者定做完整公开页，数据取自新的匿名目录接口，分类由作者在清单里声明、取自固定表，作者主页按发布者名，首屏含管理员维护的精选。Opus 顾问核对出现有合同的缺口：

- 匿名只能读 `/meta`、索引、签名与 `/packages/*`；`GET /plugins/:id` 要登录且只给所有者或管理员；
- 分类与标签从清单到索引全线没有来源；检查器只留白名单里的包说明字段，作者多写的会丢；
- 索引条目的 `repository` 是作者包说明里自填的值，没有换成市场钉住的来源；
- 库里有 `first_included_at`，索引不写；
- `/me` 的插件摘要没有各状态的版本数；“立即检查”的冷却（5 分钟）合同里没给；
- 管理区没有发布者、已下架插件、副本有问题的版本三种列表。

## 当前状态

2026-12-12：Spec 草案已提交（`site.market` 输出 22 到 37、场景 10 到 13、分类表；manifest、plugin-sources、plugin-marketplace 各补字段），待确认第 21、22 条；实施计划已写：[plan.md](plan.md)（细节在 `plan/`），Opus 复核后提出的 9 处 Spec 修订已改。下一步设计审查（Sonnet），处理后实施。

计划没有另做“独立设计”：内存快照对 FTS 的取舍有实测（2000 个插件每次查询约 2ms），分类表放合同包，理由写在计划里。

## 下一步

1. 设计审查（计划加 Spec），处理。
2. 按计划切片 1 到 8 实施；合同测试 `market-catalog.test.ts` 分两段派 Sonnet `coder`。
