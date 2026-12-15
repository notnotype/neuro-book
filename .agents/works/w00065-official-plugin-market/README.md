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

## 上线记录

2026-12-15 开发者授权后部署到 dmit（`market.neurobook.net`）。做法是 `packages/nb-site-server/deploy/README.md` 的“启用官方插件市场”，下面只记这一次特有的事实。

- 镜像 `nb-site:7efe7c450`（提交 7efe7c450，`NB_SITE_RELEASE=1` 构建，`smoke:image` 通过），升级前的线上镜像是 `nb-site:7212f9066`。主机上两者都留着，换回上一版把 `/srv/nb-site/.env` 的 `NB_SITE_IMAGE` 改回去再 `docker compose up -d`；回退不回滚库，账号库已应用迁移 0006（`site.operations` 输出 7，相邻版本可互换）。
- 升级前备份 `20261215T030302285Z`（`/srv/nb-site/data/backups/`），旧 compose 与 `.env` 在 `/srv/nb-site/ops/*.before-market-20261215`，Nginx 备份在 `/root/etc-nginx-before-market-*.tar.gz`、`/root/nb-site.conf.before-market`、`/root/task128-preflight.conf.before-market`。
- 第 1 代签名钥：公钥 `ed25519:/UeeDMmz7CqRrk0RIwxCO7hEh0HPvIiBaEhbu6lUAlg=`，私钥在主机 `/srv/nb-site/secrets/market-signing-key.pem`（0400），开发机 `~/.local/nb-site-secrets/` 另存一份离线副本（不进仓库、不进数据目录备份；开发者可以挪走）。
- 冒烟（2026-12-15 实测）：`/health/ready` 的 `market` 模块 ready、`lastSignedAt` 有值、`lastPublishError` 为 null；首页与深链 200；公开目录 200；线上索引与签名用 `nb-plugin-format` 的 `verifySignature` 对上述公钥验过（keyId、哈希、签名都对，有效期七天）；`/auth/login` 跳到账号站且 client_id 正确；同一地址并发超限回 429，dmit 公网地址同一分钟内 200。
- 还没做：用真实作者账号走一遍登录、登记插件、发布、客户端安装（开发者手动冒烟）；应用侧 `officialMarket.live` 改为 true 随下一个应用版本发出（已在 `plugin-platform-profile.ts` 填第 1 代公钥）。
