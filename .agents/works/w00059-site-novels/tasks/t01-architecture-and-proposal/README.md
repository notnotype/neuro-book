---
schema: nbook.task/v2
taskId: t01-architecture-and-proposal
status: active
updated: 2026-12-03
---

# 站群蓝图与小说站完整设计提案

## 目标与范围

完成 `neurobook.net` 四板块站群顶层架构与官方小说站（`novels.neurobook.net`）的完整设计讨论，并起草正式设计提案（`docs/proposals/`），覆盖：

- 站群域名、OIDC 接入（含 `role`/资料投影与封禁同步取舍）、`nb-site-server` 新 Surface 与独立前端形态；
- 作品 / 分卷 / 章节 / 草稿工作区与不可变发布修订（版本管理、改稿、回滚与防膨胀策略）；
- 章节稳定身份、跨卷/卷内调序与发错章补救语义；
- 稳定段落锚点（`paragraph_key`）与改稿后的三阶段段落评论迁移与脱离兜底机制；
- 统一评论底座：第一版必须包含的**作品评论、章节评论、段落评论**（盖楼、计数、软删除、作者与管理员治理、限流），以及与未来“作品圈子”/论坛的边界；
- 统一上传管线（第一版 M1：在线编辑 + `.txt`/`.md` 批量与自动拆章预览确认；预留 NeuroBook `.zip` 项目包与客户端 OAuth 增量直推）；
- NeuroBook Markdown 方言发布净化（剥离 `<comment>` 批注、防 XSS）、存储分层（`novels.db` + `BlobStore`）、Nginx 与条款合规影响。

合同：行为合同未变——本 Task 只做架构讨论与提案定稿，不改代码，不改既有 `implemented` Spec；提案获批后再另拆 ADR、`planned` Spec、前端设计评审与实现 Task。

## 当前状态

2026-12-03 已起草正式提案 [`docs/proposals/site-novels.md`](../../../../../docs/proposals/site-novels.md) 并登记在 [`docs/proposals/README.md`](../../../../../docs/proposals/README.md)，随后完成两路独立只读设计审查：
- 细节与边界审查（GPT `@review`）：[`evidences/design-review-r1-detail.txt`](evidences/design-review-r1-detail.txt)（阻断 6、重要 13、建议 3，共 22 条）；
- 拉远看架构审查（空白上下文 `reviewer` 子代理）：[`evidences/design-review-r1-zoomout.md`](evidences/design-review-r1-zoomout.md)（P1 7 条、P2 3 条，共 10 条）。

已逐条核实源码与 Spec 并将全部有效发现吸收进提案修订稿，等待开发者审阅提案定稿并拍板第七节待定项。

## 审查发现核实与处理摘要（r1）

- **身份与 OIDC 撤权边界（细节 1、2、7、8；拉远 1）**：放弃按 `userId` 查状态与借用 `skipConsent` 的设计；改为在 `nb-site-identity` 新增独立一方能力字段 `first_party_session_introspect`，由换码绑定派生 `grantId` 并经 `POST /api/identity/v1/oauth/first-party/session-check` 统一检验授权有效、未封禁、角色与最新条款同意；补齐 30 分钟多标签页 state、回调 `iss`/`sub` 核对、可信内部端点映射与跨模块管理员实时复核的真实边界。
- **多库备份与封面还原（细节 6；拉远 2、3）**：取消脆弱的“固定 14 天延迟 GC”；明确 `backup` 顺序为业务库先于 `identity.db` 防止恢复后账号自增 ID 错主，快照附带 `novels.blobs.json` 清单并用同盘硬链接池 `backups/_blobs/` 保护引用，实现零额外空间倍率下的可独立校验还原。
- **按需装配与拆分所有权（细节 16、17；拉远 5）**：未设 `NB_SITE_NOVELS_URL` 时不装配 `novels` 模块、不建库、不改变既有 3 模块就绪与备份合同；补齐 Nginx 第三张证书、SNI/Host 隔离、上传路由头继承与旧镜像回滚防护清单。
- **`unlisted` 访问控制与 OG 安全头（细节 3、15；拉远 4）**：固定单一 `/novels/:workId?key=<token>` 入口一次性兑换作品范围签名短期 Cookie 后 303 至干净 URL（防令牌入应用日志与 Referer 泄露），正文/目录/封面/计数/评论/OG 共享统一可见性判定与安全头中间件。
- **草稿/目录并发与回滚不变量（细节 4、5、9、10；拉远 6、7）**：新增独立 `draft_version`、`toc_version` 与发布 `idempotencyKey`；区分 `published_revision_id` 与 `latest_revision_id`；段评绑定 `origin_revision_id` + `origin_text_hash`，回滚按原文本哈希校验重挂并保证事务后零悬空 `attached`；常规迁移改为“高置信匹配、歧义宁脱不错挂”，具体相似度阈值留作内部实现。
- **三类评论与双维限流（细节 11）**：拆分评论者自删、作者隐藏、管理员移除三独立状态位（自删不可被恢复逆转），发段评校验当前修订防错挂，明确气泡计数口径（只计可见评论，不计占位），登录用户维度与 IP 维度分治限流（核实 `nb-site-rate-limit` 只收 IP 字面量）。
- **导入暂存、1 核 VPS 容量与方言共享（细节 12、13、14、18、19、20、21、22；拉远 8、9、10）**：增加并发导入解析槽、128 MB 暂存上限、停止前中断钩子、单次直接发布上限（200 章）与事务外预计算；拆章绝不静默丢弃章前文本并提供按需单章预览；前置抽出零前端依赖的 `@notnotype/nb-markdown-core` 共享方言与计字，批注畸形失败关闭、`rendered_html` 按 `sanitizer_version` 可重建；移除 M1 不用的嵌套分卷预留字段与未入首版的举报工单；补齐法律条款构建/运行版本配对与注销留存规则。

## 下一步

1. 开发者审阅修订后的 `docs/proposals/site-novels.md` 并确认第七节待定项；
2. 提案定稿（`status: accepted`）后，拆出后续 Task：ADR、`planned` Spec（`site.novels`、`site.novels-comments` 及 `site.operations`/`site.oauth-provider` 增补）、`@notnotype/nb-markdown-core` 抽包、前端 `design-review`、后端/前端/部署实现。
