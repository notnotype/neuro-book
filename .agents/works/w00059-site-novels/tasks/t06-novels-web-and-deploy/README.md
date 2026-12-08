---
schema: nbook.task/v2
taskId: t06-novels-web-and-deploy
status: done
updated: 2026-12-08
---

# 小说站前端实现（nb-site-novels-web）、条款更新、容器压测与上线部署

## 目标与范围

实现 @notnotype/nb-site-novels-web、同步更新 nb-site-web 法律条款与注销留存政策、扩展镜像构建与三 Host smoke、在生产等价容器下验证容量与导入上限并完成 Nginx/证书与上线切换

合同：[`site.novels`](../../../../../docs/specs/site/novels.md)、[`site.novels-comments`](../../../../../docs/specs/site/novels-comments.md) 与 [`site.operations`](../../../../../docs/specs/site/operations.md)（输出 13–15、验收 7）。

## 当前状态

2026-12-08 已完成 `t06` 全部实现、两轮独立深度审查整改、法律条款最终日期定稿（`2026-12-08`）、ADR 0067 补录、合入 `master`（`e7c6cb713`）并推送远端，以及生产 VPS（`64.186.225.48`）上的两步 OAuth 引导、证书签发、独立 Nginx 接入与 `https://novels.neurobook.net` 线上验收；相关行为规范（`site.novels`、`site.novels-comments` 及 `site.operations`/`site.oauth-provider` 增量条目）已全部晋升为 `implemented`。

### 实现分支提交栈（`feat/w00059-site-novels`，`232ea0a721..af6aa17f69`）

1. `a3dd5bcb58` — `t06` Slice 0：补齐合同与后端接口缺口。
2. `1010656610` — `t06` Slices A–C：实现 `@notnotype/nb-site-novels-web`（书库、作品详情、卷轴/单页/对开阅读器与居中/左齐章扉、段评抽屉、创作工作台、导入与版本历史弹窗、站内治理页）。
3. `be56249289` — `t06` Slice D：`nb-site-web` 管理员 OAuth 客户端页新增 `firstPartySessionIntrospect` 开关与关闭前确认弹窗。
4. `1ac8959748` — `t06` Slice D（独立条款提交）：`terms.md` / `privacy.md` 与 `deploy/env.example` 升版至 `2026-12-07`。
5. `52b0bc334d` — `t06` Slice D：`nb-site-server` 镜像打入 `novels-web`、校对双份 `legal-manifest.json` 逐字节一致、三 Host `smoke:image` 与独立 `deploy/nginx/nb-site-novels.conf` 等部署模板。
6. `d6339860e9` — `t06` Slice D：真 Chromium 1440px/390px 明暗视觉与 CSP 自检后的工具栏网格收口及非 JSON 200 失败关闭处理。
7. `3ad5c72c12` — `t06` Slice E：修复 R1 独立审查阻断与重要项。
8. `53ab8c8d3d` — `t06` Slice E（独立条款提交）：`privacy.md` 对齐真实 Cookie 名、有效期、软删除留存口径与本地存储字段。
9. `8de1e9e619` / `2fa58b5eae` / `29a0e25f3c` — `t06` Option A：按定稿 Lab R1–R3 全部 6 份静态稿还原 `@notnotype/nb-site-novels-web`，清零未定义旧 CSS 变量并完成真 Chromium 视觉审计。
10. `5afe17153a` — `t06` R2 后端整改：修复 `gpt-6.2-sol` 独立深审全部 15 项重要与 2 项建议（YAML frontmatter/双语净化、重复 OAuth 参数拒绝、按流 OIDC Cookie、UTF-8 暂存配额、非公开票据事务复核、短段迁移上下文、停机中止、缓存与 404 中性壳、封面回收、备份清理与运维注销手册）。
11. `0997332093` — `t06` R2（独立条款提交）：`privacy.md` 同步登记按流 OIDC Cookie 与人工注销匿名化占位口径。
12. `af6aa17f69` — `t06` R2 前端 Option A 整改：修复 Sonnet 独立深审全部 5 项阻断与 21 项重要项（切章排干保存与加载锁、离开守卫与 TOC-only 刷新、`AlertDialog` 开关与目标解耦、真实测高分页、视口固定段评抽屉、分页章评与 409 迁稿、隐藏评论恢复、幂等键与取消暂存、无 `inject` 错误格式化）并补齐 DOM 回归测试。

### 验证与证据

- 设计计划与计划审查：[`plan.md`](plan.md)、[`evidences/design-review-sonnet.txt`](evidences/design-review-sonnet.txt)。
- R1 独立实现审查（Claude Sonnet）：[`evidences/impl-review-sonnet.txt`](evidences/impl-review-sonnet.txt)。
- R2 独立深度审查与全量整改验证：[`evidences/impl-review-r2-gpt62-backend.txt`](evidences/impl-review-r2-gpt62-backend.txt)、[`evidences/impl-review-r2-sonnet-frontend.txt`](evidences/impl-review-r2-sonnet-frontend.txt)、[`evidences/remediation-r2-verification.txt`](evidences/remediation-r2-verification.txt)。
- 1 vCPU / `768m` / `--read-only` 容器容量与在线备份压测：[`evidences/container-capacity-stress.txt`](evidences/container-capacity-stress.txt)。
- Option A 静态稿还原与真 Chromium 视觉验收：[`evidences/visual-audit-option-a.txt`](evidences/visual-audit-option-a.txt)。
- 最新一轮全量验证（`af6aa17f69` 之后）：
  - `nb-site-novels-web`：`typecheck` 0 错误；`bun test` 8/8 通过；`test:dom` 8/8 通过；`build` 0 警告，入口 chunk gzip `13.51 kB`（`<= 90 KB`）。
  - 真 Chromium 实测：390×844 滚屏段评抽屉固定在视口内、1280×860 超长段真实测高分 5 页零裁字、创作台已隐藏评论恢复渲染正常。
  - `nb-site-web`：`typecheck` 0 错误；`bun test` 139/139 通过；`build` 0 警告。
  - `nb-site-server`：`NB_SITE_RELEASE=1 bun run build:image && bun run smoke:image` 通过（3-Host + 在线备份 + 锁冲突 + 优雅停机）。
  - 架构检查：`packages/nb-site-server/src/architecture.test.ts` + `tests/architecture.test.ts` 21/21 通过。
- 生产上线验收：[`evidences/production-deploy-verification.txt`](evidences/production-deploy-verification.txt)（`nb-site:e7c6cb713` 4 模块 healthy、三主机隔离 404、OIDC 302 授权跳转、4 模块在线备份 `20261208T063626398Z`、真 Chromium 线上访问零错误）。

## npm 首发与后续维护

- 2026-12-08：`@notnotype/nb-markdown-core@0.1.0` 已成功首发至 npm（shasum `20da8b7a96b0a2af3c2c0e716cbd8984957652c5`）；按 ADR 0067，请在 npm 包设置中配置 GitHub Actions Trusted Publishing，并在下一次发布 `@notnotype/nb-markdown` 前同步提升其版本号。
