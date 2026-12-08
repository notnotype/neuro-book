---
schema: nbook.work/v1
workId: w00059-site-novels
issueId: null
status: done
updated: 2026-12-08
---

# 官方小说站（novels.neurobook.net）

## 目标

在 neurobook.net 站群蓝图下建设官方小说站（novels.neurobook.net）：按完整设计规划版本修订、调序、作品/章节/段落评论、多源上传与 OIDC 接入，第一版实现最小核心上传、管理、阅读与互动闭环。

## 关联基础

- 官方账号与 OAuth 站（`account.neurobook.net`）及 `nb-site-server` 模块化底座：[w00037-official-site](../w00037-official-site/README.md)、[ADR 0059](../../../docs/adr/0059-official-site-one-process-split-ready-modules.md)、[ADR 0061](../../../docs/adr/0061-official-site-sqlite-file-per-module.md)、[`site.oauth-provider`](../../../docs/specs/site/oauth-provider.md)、[`site.operations`](../../../docs/specs/site/operations.md)。
- 静态宣传官网（`neurobook.net`）：[w00056-homepage-rewrite](../w00056-homepage-rewrite/README.md)。
- 设计提案与架构决策：[`docs/proposals/site-novels.md`](../../../docs/proposals/site-novels.md)（`accepted`，2026-12-03 定稿）、[ADR 0065](../../../docs/adr/0065-official-site-subdomain-expansion-and-first-party-auth.md)、[ADR 0066](../../../docs/adr/0066-official-site-novels-content-and-comment-model.md)、[ADR 0067](../../../docs/adr/0067-nb-markdown-core-publish-source-package.md)。
- 行为合同（`implemented`）：[`site.novels`](../../../docs/specs/site/novels.md)、[`site.novels-comments`](../../../docs/specs/site/novels-comments.md)、[`site.operations`](../../../docs/specs/site/operations.md) 与 [`site.oauth-provider`](../../../docs/specs/site/oauth-provider.md)。
- 自主推进待确认清单：[`pending-confirmations.md`](pending-confirmations.md)。

## 站群长期设想（开发者 2026-12-03）

`neurobook.net` 站群规划承载四块业务（主域名留给静态宣传页）：

1. **OAuth 与账号中心**：`account.neurobook.net`（已上线）。
2. **小说网站**：`novels.neurobook.net`（本 Work）。
3. **Skill / 插件 / Profile 市场**：未来独立子域（如 `market.neurobook.net`）。
4. **论坛**：未来独立子域（如 `forum.neurobook.net`），作品圈子随后续规划推进。

## 已定决策（开发者 2026-12-03）

1. **域名与身份**：小说站使用独立子域 `novels.neurobook.net`，经 `account.neurobook.net` 标准 OIDC（授权码 + S256 PKCE）登录并维护站内 BFF 会话；不塞入 `account.` 子域。
2. **后端进程与边界**：按 ADR 0059 / ADR 0061 新增独立模块包与合同包（`nb-site-novels-contract`、`nb-site-novels`）、独立 `novels.db` SQLite 与抽象 `BlobStore`（第一版落本地数据目录、可切 S3/R2），前期作为新 `Surface` 装入现有 `nb-site-server` 容器，零新增常驻进程内存；随时可单拆进程/容器或换语言重写。
3. **设计深度与第一版切片（M1 + 完整评论互动）**：
   - 按完整长期架构设计（作品、分卷、章节、不可变修订快照与版本管理、章节调序/换卷、段落稳定锚点与改稿段评迁移、多源导入、Markdown 方言安全净化、未来 NeuroBook 客户端增量直推与世界观设定卡联动）；
   - **第一版上传范围（M1）**：作品 CRUD + 封面上传 + 在线新建/编辑/改稿章节 + `.txt`/`.md` 文件上传导入（含多文件导入与整本 `.txt` 编码探测、自动拆章、预览确认后入库）；NeuroBook `.zip` 项目包导入与客户端直推留后续。
   - **第一版互动范围**：第一版即包含**作品评论、章节评论、段落评论**（统一评论底座，支持回复/删除/管理与段评气泡计数）；**作品圈子**放以后再做。
4. **公开访问与创作准入**：`public` 作品免登录可读，`unlisted` 凭链接可读，`draft` 仅作者可读；已登录账号可直接上传与发布（靠既有注册码准入 + 管理员事后下架与审计日志兜底）；把创作方式 / AI 参与度标注作为作品一等字段公开展示。

## Task

| Task | 状态 | 内容 |
|---|---|---|
| [t01](tasks/t01-architecture-and-proposal/README.md) | `done` | 站群蓝图与小说站完整设计提案（含两路独立设计审查、ADR 0065/0066 与 `planned` Spec 定稿） |
| [t02](tasks/t02-markdown-core-extract/README.md) | `done` | 抽出零前端依赖的 `@notnotype/nb-markdown-core` 方言词法与计字包（[`plan.md`](tasks/t02-markdown-core-extract/plan.md)） |
| [t03](tasks/t03-identity-and-server-foundation/README.md) | `done` | 账号一方派生会话检验与 `nb-site-server` 按配置装配及备份升级（[`plan.md`](tasks/t03-identity-and-server-foundation/plan.md)） |
| [t04](tasks/t04-novels-backend-and-comments/README.md) | `done` | 小说站后端模块（合同、发布、导入、三类评论与段评迁移）与黑盒合同测试（[`plan.md`](tasks/t04-novels-backend-and-comments/plan.md)） |
| [t05](tasks/t05-novels-web-design-review/README.md) | `done` | 小说站前端设计评审（书库、详情、沉浸阅读与段评抽屉、创作工作台，3 轮 12 题定稿） |
| [t06](tasks/t06-novels-web-and-deploy/README.md) | `done` | 小说站前端实现（`nb-site-novels-web`）、条款定稿（`2026-12-08`）、镜像与 3-Host smoke、容器压测、两轮独立深度审查整改与生产 VPS 上线验收全部完成 |

## 上线与收口记录

- 2026-12-08：`feat/w00059-site-novels` 合入 `master`（`e7c6cb713`）并推远端，`oauth-provider.md` / `operations.md` 证据三处链接已恢复；生产 VPS 完成两步 OAuth 引导与 `https://novels.neurobook.net` 上线验收。
