---
schema: nbook.task/v2
taskId: t04-novels-backend-and-comments
status: planned
updated: 2026-12-03
---

# 小说站后端模块（合同、发布、导入、三类评论与段评迁移）与黑盒合同测试

## 目标与范围

按 site.novels 与 site.novels-comments 实现 @notnotype/nb-site-novels-contract 与 @notnotype/nb-site-novels（OIDC BFF、作品/封面、目录版本重排、草稿乐观并发与不可变修订回滚、unlisted 票据、两步 .txt/.md 导入、方言发布净化、三类评论与段评迁移、双维限流、OG 与审计）及黑盒合同测试

合同：[`site.novels`](../../../../../docs/specs/site/novels.md) 与 [`site.novels-comments`](../../../../../docs/specs/site/novels-comments.md)；依据 [ADR 0065](../../../../../docs/adr/0065-official-site-subdomain-expansion-and-first-party-auth.md)、[ADR 0066](../../../../../docs/adr/0066-official-site-novels-content-and-comment-model.md)。

## 当前状态

2026-12-03 经 nbdev 新建，尚未开工（依赖 `t02` 与 `t03`）。

## 下一步

在 `t02` 与 `t03` 就绪后，编写实施计划 `plan.md`，验收先行实现 `@notnotype/nb-site-novels-contract`、`@notnotype/nb-site-novels` 与黑盒合同测试并晋升 Spec。
