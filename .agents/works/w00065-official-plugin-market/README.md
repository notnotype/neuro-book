---
schema: nbook.work/v1
workId: w00065-official-plugin-market
issueId: null
status: active
updated: 2026-12-11
---

# 官方插件市场：服务端与市场协议

## 目标

在官方站上建 NeuroBook 官方插件市场：作者发布、审核与扫描、按 nbook.marketplace 格式出索引与封禁，并定下客户端与市场之间、作者与市场之间的协议（含签名与评级）。客户端已在 w00038 做完。

## 来由

开发者 2026-12-11 提出“官方市场的实现和市场协议可以开任务做了”。[w00037](../w00037-official-site/README.md) 第一版有意不做市场（其 t01 第 5 条），账号站已于 2026-12-01 上线；[w00038](../w00038-plugin-distribution/README.md) 的市场客户端已做完，官方市场在客户端里预先配好、显示“尚未开放”。

## 已有基础

- 客户端合同：[`runtime.plugin-marketplace`](../../../docs/specs/runtime/plugin-marketplace.md)（索引格式 `nbook.marketplace/v1`、封禁、按 id 安装时官方优先）、[`runtime.plugin-sources`](../../../docs/specs/runtime/plugin-sources.md)（包说明、sha256、宿主特性）。官方市场地址已定为 `https://market.neurobook.net/nbook-marketplace.json`（w00038 第 20 条）。
- 决策：[ADR 0068](../../../docs/adr/0068-plugin-distribution-sources-and-marketplaces.md) 第 3、4 条：官方站按同一格式出索引，客户端只有一套；签名、发布者认证与评级的字段已预留，算法、密钥、信任根与评级口径随官方市场另定。
- 作者侧：`nbooke pack` 出插件包与包说明，模板带 GitHub Release 工作流（w00038 t05）。
- 服务端：`packages/nb-site-*` 的微服务底座、账号与对外 OIDC（w00037 t05 到 t08）、部署（t13）。
- 调研：[w00032 插件市场调研](../w00032-agent-integration/research/2026-10-30-plugin-marketplace-survey.md)。

## Task

| Task | 内容 |
|---|---|
| [t01](tasks/t01-requirements-and-protocol/README.md) | 需求与市场协议讨论，产出提案 |
| [t02](tasks/t02-market-server/README.md) | 官方市场服务端模块 |
| [t03](tasks/t03-client-index-signature/README.md) | 客户端校验官方索引的签名 |
| [t04](tasks/t04-market-site-frontend/README.md) | 官方市场站的前端（设计评审；已合入本地 master） |
| [t05](tasks/t05-plugin-page-ui-redo/README.md) | NeuroBook 插件界面的 UI 重做与优化（设计评审；已合入本地 master） |
| [t06](tasks/t06-account-status-lookup/README.md) | 账号站按用户查封禁位的接口，市场据此冻结（done，已合入本地 master） |
| [t07](tasks/t07-ingest-sandbox/README.md) | 收录子进程的系统级隔离（未开工） |
| [t08](tasks/t08-market-public-catalog/README.md) | 市场服务端补充：公开目录接口与展示字段（t04 完整公开页的前置；done） |

推进顺序（自主推进）：t03，t02，之后 t04、t05（要开发者在评审板上作答）。本该开发者决定的点记在[待确认清单](pending-confirmations.md)。
