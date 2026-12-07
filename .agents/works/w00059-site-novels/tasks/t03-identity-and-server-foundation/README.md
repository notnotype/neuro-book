---
schema: nbook.task/v2
taskId: t03-identity-and-server-foundation
status: planned
updated: 2026-12-03
---

# 账号一方派生会话检验与 nb-site-server 按配置装配及备份升级

## 目标与范围

实现 site.oauth-provider 输出 18（first_party_session_introspect 与 session-check 端点及撤权矩阵）与 site.operations 输出 13-15（NB_SITE_NOVELS_URL 按配置装配、停止前中断钩子、先业务库后账号库顺序备份与硬链接 Blob 池、条款版本核对）及黑盒合同测试

合同：[`site.oauth-provider`](../../../../../docs/specs/site/oauth-provider.md)（输出 18、验收 23 `planned`）与 [`site.operations`](../../../../../docs/specs/site/operations.md)（输出 13–15、验收 7 `planned`）；依据 [ADR 0065](../../../../../docs/adr/0065-official-site-subdomain-expansion-and-first-party-auth.md)。

## 当前状态

2026-12-03 经 nbdev 新建，尚未开工。

## 下一步

编写实施计划 `plan.md`，先补齐黑盒合同测试，再在 `nb-site-identity` 与 `nb-site-server` 实现一方派生会话检验、按配置显式装配、停止前中断钩子、跨库顺序备份与硬链接 Blob 池、法律条款版本核对。
