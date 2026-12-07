---
schema: nbook.task/v2
taskId: t03-identity-and-server-foundation
status: done
updated: 2026-12-07
---

# 账号一方派生会话检验与 nb-site-server 按配置装配及备份升级

## 目标与范围

实现 site.oauth-provider 输出 18（first_party_session_introspect 与 session-check 端点及撤权矩阵）与 site.operations 输出 13-15（NB_SITE_NOVELS_URL 按配置装配、停止前中断钩子、先业务库后账号库顺序备份与硬链接 Blob 池、条款版本核对）及黑盒合同测试

合同：[`site.oauth-provider`](../../../../../docs/specs/site/oauth-provider.md)（输出 18、验收 23 `planned`）与 [`site.operations`](../../../../../docs/specs/site/operations.md)（输出 13–15、验收 7 `planned`）；依据 [ADR 0065](../../../../../docs/adr/0065-official-site-subdomain-expansion-and-first-party-auth.md)。

## 当前状态

已完成（2026-12-07），实现位于分支 `feat/w00059-site-novels`（提交 `449fddd52` 实现切片 1–3、`b6fc1c83d` 吸收独立审查意见）；独立模型实现审查已归档至 [`evidences/impl-review-sonnet.txt`](evidences/impl-review-sonnet.txt)。

- 已验证：
  - `nb-site-identity-contract`（`bun test`：119 pass）、`nb-site-identity`（`typecheck` + `first-party.test.ts`：8 pass）、`nb-site-server`（`typecheck` + `bun test`：199 pass / 14 files）、`nb-site-web`（`vitest`：336 pass / 19 files）、`nb-site-contract-tests`（`oauth-first-party.test.ts`、`oauth-admin.test.ts`、`oauth-provider.test.ts`、`oauth-invalidation.test.ts`、`operations.test.ts` 全部通过）、`bun run docs:check` 与 `bun run governance:check` 零失败零警告。
- 审查吸收亮点：
  - 备份对象源根严格对齐 `<dataDir>/blobs/<module>/`；
  - 第三方 OAuth 换码前先走只读事务判断是否一方客户端，避免争抢账号库写锁；
  - `serve` 同时核对 `NB_SITE_WEB_DIR` 与 `NB_SITE_NOVELS_WEB_DIR` 的 `legal-manifest.json`，未启用小说站时忽略残留 `NB_SITE_NOVELS_WEB_DIR`；
  - `_blobs/` 入池循环每 32 项异步让出检查停止信号、跨盘原子复制不把整文件读进内存、孤儿残缺池对象自动重建。

## 下一步

已收口，进入 `t04-novels-backend-and-comments`。
