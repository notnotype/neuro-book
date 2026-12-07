---
schema: nbook.task/v2
taskId: t04-novels-backend-and-comments
status: done
updated: 2026-12-07
---

# 小说站后端模块（合同、发布、导入、三类评论与段评迁移）与黑盒合同测试

## 目标与范围

按 site.novels 与 site.novels-comments 实现 @notnotype/nb-site-novels-contract 与 @notnotype/nb-site-novels（OIDC BFF、作品/封面、目录版本重排、草稿乐观并发与不可变修订回滚、unlisted 票据、两步 .txt/.md 导入、方言发布净化、三类评论与段评迁移、双维限流、OG 与审计）及黑盒合同测试

合同：[`site.novels`](../../../../../docs/specs/site/novels.md) 与 [`site.novels-comments`](../../../../../docs/specs/site/novels-comments.md)；依据 [ADR 0065](../../../../../docs/adr/0065-official-site-subdomain-expansion-and-first-party-auth.md)、[ADR 0066](../../../../../docs/adr/0066-official-site-novels-content-and-comment-model.md)。

## 当前状态

2026-12-07 已完成实现、独立审查、全部审查发现修复与验证（分支 `feat/w00059-site-novels`，实现提交 `9141f62a37`，审查修复提交 `4f135de47b`）：

- 新增 `@notnotype/nb-site-novels-contract`（零 TypeBox 运行时常量 `./constants` 与全量 TypeBox Schema）与 `@notnotype/nb-site-novels`（OIDC BFF、作品与封面、卷/章/目录版本、草稿乐观并发、不可变修订与一键回滚、撤回重发、两步 `.txt`/`.md` 导入、NeuroBook 方言发布净化与批注失败关闭对账、三类评论与段评迁移、管理员治理与不可变审计、SEO/OG/robots/sitemap、备份脱敏与物理清理）。
- `nb-site-identity` 暴露进程内 `oauthBackchannel` 并经 `nb-site-server` 挂载 `novels` surface（`/api/novels/v1`、`/auth`、`/novels`、`/robots.txt`、`/sitemap.xml`）及 `prepareNovelsBackupCopy` / `listNovelsBackupBlobs`。
- 独立模型（Claude Sonnet）实现审查归档于 [`evidences/impl-review-sonnet.txt`](evidences/impl-review-sonnet.txt)；全部 8 项 Blocker（B1–B8）、18 项 Important（I1–I18）与 10 项 Minor（M1–M10）均已修复并补齐单元与黑盒合同回归测试。
- 验证结果（2026-12-07，基于 `4f135de47b`）：
  - `typecheck`：`nb-site-novels-contract`、`nb-site-novels`、`nb-site-server`、`nb-site-contract-tests` 全部 0 错误。
  - 单元测试：`nb-site-novels-contract`（6 pass）、`nb-site-novels`（14 pass）、`nb-site-server`（201 pass）。
  - 黑盒合同测试：`nb-site-contract-tests` 的 `novels.test.ts`（5 pass / 130 expect）、`boundary.test.ts`、`oauth-first-party.test.ts`、`operations.test.ts` 全绿；根 `docs:check` 与 `governance:check` 0 失败。

## 下一步

推进 `t06-novels-web-and-deploy`（`nb-site-novels-web` 前端实现、条款与管理台更新、镜像构建与三 Host smoke）。
