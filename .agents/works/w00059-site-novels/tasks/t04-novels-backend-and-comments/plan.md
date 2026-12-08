# t04 实施计划：小说站后端模块（合同、发布、导入、三类评论与段评迁移）与黑盒合同测试（修订版 v2）

> 本计划已吸收独立审查（Claude Sonnet，归档于 [`evidences/design-review-sonnet.txt`](evidences/design-review-sonnet.txt)）的全部 3 条 Blocker（B1–B3）与 17 条 Important（I1–I17）。

## 1. 目标、范围与非目标

**目标：** 按 [`site.novels`](../../../../../docs/specs/site/novels.md)、[`site.novels-comments`](../../../../../docs/specs/site/novels-comments.md)、[ADR 0065](../../../../../docs/adr/0065-official-site-subdomain-expansion-and-first-party-auth.md) 与 [ADR 0066](../../../../../docs/adr/0066-official-site-novels-content-and-comment-model.md)，实现并验证官方小说站全部后端能力：

1. **`@notnotype/nb-site-novels-contract`**：TypeBox 合同包（零工作区依赖，仅依赖 `typebox`；`./constants` 子入口零 TypeBox 运行时依赖，供未来前端打包校验）。
2. **`@notnotype/nb-site-novels`**：独立小说站后端模块包，涵盖：
   - 独立 SQLite 库 `<数据目录>/novels.db`（WAL 模式、独立迁移、零 `ATTACH`）；
   - 标准 OIDC Authorization Code + S256 PKCE BFF（`__Host-nbnovels.session_token`，14 天；多标签页最多 5 个 30 分钟单次 `state`；`jose` 验 RS256 `id_token`；回调强制校验 `iss`、通过一方检验端点补取 `role` 与 `grant_id`）；
   - 同源 `Origin` 与 `Content-Type` 中间件（覆盖 `/api/novels/v1` 与 `/auth` 全部非 `GET`/`HEAD` 请求，缺头/兄弟子域/`null` 一律拒回 403 `forbidden`）+ 分接口请求体大小上限；
   - 派生会话 60 秒复核缓存（作者专属读 + 普通写）+ 管理员写事务内单调时钟 2 秒门控与实时无缓存复核；
   - 统一访问控制（`draft | unlisted | public | removed`）与 `unlisted` `?key=<token>` 兑换短期签名 Cookie + `303 See Other` + `no-store` + `no-referrer`（令牌由 `sessionSecret` + `workId` + `unlistedTokenVersion` 经 HKDF/HMAC-SHA256 确定性派生，不存密文也不写明文）；
   - 作品 CRUD、软删、聚合重算（`wordCount` / `publishedChapterCount` / `lastChapterPublishedAt`）、封面上传纯字节全结构校验（PNG/JPEG/WebP 直到结束块 + WebP VP8X/VP8/VP8L 双查）与抽象 `BlobStore`（`<数据目录>/blobs/novels/<前2位>/<sha256>.<ext>`，严格对齐 `t03` 备份 `_blobs` 源根与 `site.novels`）；
   - 分卷、统一目录排序与 `expectedTocVersion` 乐观并发重排/跨卷移动；
   - 可变草稿 `chapter_drafts`（`expectedDraftVersion`）与不可变修订 `chapter_revisions`（公开标题一律取已发布修订标题；发布幂等键 24 小时；撤回、软删、一键回滚）；
   - 基于 `@notnotype/nb-markdown-core/marked` 的白名单发布净化器：对账源文每一个批注标签候选（含自闭合/空内容/跨空行/`<kbd>`/`<html>`/代码块内）均须被 `commentInline`/`commentBlock` 认领否则 422 `malformed_comment_tag` 失败关闭；白名单覆盖全部内置词法单元（含 `align` 的 `justify`、脚注、公式、`textMark`/`equalsHighlight`、`ruby`、`bilingual`、`callout`）；公开字数按通过批注对账的去批注源文调用 `countWords(..., BUILTIN_DIALECT_TABLE)` 保证与桌面端 100% 一致；对全部公开产物（HTML/纯文本/摘录/标题/作者的话/链接属性/图片说明）执行解码后防泄漏复扫；
   - 两步 `.txt`/`.md` 上传预览（流式 15 MB 原始字节限额、500 文件 / 2,000 章、BOM/UTF-8/GB18030 探测、中文自然排序、误判防护拆章 + 保留章前前言、按需单章查看、2 并发槽 + 读取总超时 + 预占配额 + `onStopping` 中断）与原子确认导入（直发上限 200 章、分批让出事件循环、`expectedTocVersion`、`idempotencyKey`）；
   - 三类评论（`work` / `chapter` / `paragraph`）、严格两层楼内回复、发段评绑定当前 `publishedRevisionId`（409 `revision_outdated`）、三态独立软删除（自删不可逆、作者隐藏与管理员移除互不覆盖；`placeholderReason` 固定优先级 `deleted > removed > hidden`）、脱敏占位与统一可见计数口径（含不可见楼主下的可见回复）、作者置顶（每目标最多 3 条可见置顶）；
   - 改稿重发与一键回滚的段落评论锚点迁移（事务外计算、块数/比较次数上限、最长递增子序列保序精确锚点 + 短段邻居佐证 + 双向唯一最优一对一模糊匹配、零悬空 `attached` 不变量、回滚按当前 `sanitizerVersion` 重净化并保持安全键映射 + `originTextHash` 重锚）；
   - 轻量 SEO/OG 注入（通过 `ModuleContext` 或配置读取 `NB_SITE_NOVELS_WEB_DIR/index.html`、`Vary: Accept`、`X-Frame-Options: DENY`、非公开回 `noindex, nofollow` + `private, no-store`）、`/robots.txt`、`/sitemap.xml`；
   - 管理员治理（作品下架/恢复禁止作者绕过、评论移除/恢复、触发器保护不可变审计日志）、IP + `userId` 双维先检后计限流、磁盘剩余空间安全水位（507 `storage_low`）、定时 `purge` 任务与备份钩子（`prepareBackupCopy` 同时清 `bff_sessions`/`oidc_states`/`import_*` + `backupBlobs`）。
3. **`@notnotype/nb-site-server` 装配与架构守卫**：
   - 在 `src/modules.ts` 登记按 `NB_SITE_NOVELS_URL` 启用的 `novels` 模块；
   - `ModuleContext` 增加 `readonly novelsWebDir?: string | null`（供 SEO 注入安全读取已解开符号链接的 `index.html`，无需模块自行重复校验路径）；
   - 更新 `src/architecture.test.ts`（登记 `nb-site-novels-contract`、`nb-site-novels`、`nb-markdown-core` 白名单；把 `nb-site-novels` 加入 `ATTACH` 扫描；补全同 `surface` 下前缀嵌套检查）；
   - 更新 `packages/nb-site-contract-tests/src/boundary.test.ts`（加入 `@notnotype/nb-site-novels-contract`）。
4. **`@notnotype/nb-site-contract-tests` 黑盒合同测试**：覆盖 `site.novels` 验收 1–7、`site.novels-comments` 验收 1–5 与 `site.operations` 验收 7（三 Host 隔离 + 备份还原封面可读）。

**非目标（留待 `t06` 或后续版本）：**
- 不实现 `@notnotype/nb-site-novels-web` 前端页面与管理界面（归 `t06`）；
- 不修改生产 Dockerfile / Nginx / systemd 与法律正文更新（归 `t06`）。

---

## 2. 架构与包边界设计

### 2.1 依赖白名单（`nb-site-server/src/architecture.test.ts` & `boundary.test.ts`）

- `@notnotype/nb-markdown-core`：工作区依赖空（运行时仅 `entities`、`marked`、`marked-cjk-friendly`，零 Vue/TipTap）；
- `@notnotype/nb-site-novels-contract`：`dependencies` 仅 `typebox`；公开入口 `.` 与 `./constants`（零 TypeBox 运行时依赖）；
- `@notnotype/nb-site-novels`：`dependencies` 为 `@notnotype/nb-site-novels-contract`、`@notnotype/nb-site-identity-contract`、`@notnotype/nb-site-rate-limit`、`@notnotype/nb-markdown-core`、`hono`、`typebox`、`entities`、`jose`（`jose@6.2.3` 已在仓库锁文件中存在，无需新引入外部生态）；
- `@notnotype/nb-site-server`：`dependencies` 新增 `@notnotype/nb-site-novels`、`@notnotype/nb-site-novels-contract`；
- `@notnotype/nb-site-contract-tests`：`dependencies` 新增 `@notnotype/nb-site-novels-contract`，同步更新 `src/boundary.test.ts` 的 `CONTRACTS` 与 `BASE_PACKAGES`。

### 2.2 挂载前缀与路由组织

`novels` 模块仅声明 `surfaces: ["novels"]`，挂载 5 个互不嵌套的精确前缀：
- `/auth`：OIDC BFF（`GET /login`、`GET /callback`、`POST /logout`；含统一兜底 404）；
- `/api/novels/v1`：全部 API（含统一兜底 404、同源 `Origin` 中间件、请求体大小限制、错误收口）；
- `/novels`：浏览器导航、轻量 SEO/OG 注入与 `?key=` 303 票据兑换（**不写兜底 404**，未命中路径调用 `next()` 回落到 `novelsWeb` SPA 回退）；
- `/robots.txt`（子应用路由 `/`）；
- `/sitemap.xml`（子应用路由 `/`）。

---

## 3. 数据库设计与事务边界（`migrations/0001_init.sql`）

- 迁移 SQL **严格不含任何 `PRAGMA`、`ATTACH`、`DETACH`、`VACUUM`、`COMMIT`/`ROLLBACK`**（遵守 `migrate.ts` 守卫）；
- 入口已为模块连接打开 WAL、`foreign_keys = ON` 与 `busy_timeout = 250`；模块 `create()` 仅额外执行 `db.exec("PRAGMA secure_delete = ON")`，保留 250ms `busy_timeout`；
- 业务连接只有一条，所有 `await`（包括 OIDC HTTP 请求、一方复核、流式读上传、净化与对齐重计算）必须发生在写事务之外！

核心表清单：
1. `author_profiles`：`user_id INTEGER PRIMARY KEY`、`username TEXT NOT NULL`、`display_name TEXT NOT NULL`、`role TEXT NOT NULL`、`updated_at INTEGER NOT NULL`。
2. `oidc_states`：`state_hash TEXT PRIMARY KEY`、`browser_bind_hash TEXT NOT NULL`、`nonce TEXT NOT NULL`、`code_verifier TEXT NOT NULL`、`next_path TEXT NOT NULL`、`created_at INTEGER NOT NULL`、`expires_at INTEGER NOT NULL`（全站活跃条数上限 10,000，超限按最旧驱逐 + `/auth/login` 加 IP 限流）。
3. `bff_sessions`：`session_hash TEXT PRIMARY KEY`、`user_id INTEGER NOT NULL`、`grant_id TEXT NOT NULL`、`last_checked_at INTEGER NOT NULL`、`created_at INTEGER NOT NULL`、`expires_at INTEGER NOT NULL`。
4. `works`：`id TEXT PRIMARY KEY`、`author_id INTEGER NOT NULL`、`title TEXT NOT NULL`、`subtitle TEXT NOT NULL DEFAULT ''`、`synopsis TEXT NOT NULL DEFAULT ''`、`theme_color TEXT`、`ai_disclosure TEXT NOT NULL`、`serial_status TEXT NOT NULL`、`visibility TEXT NOT NULL`、`pre_remove_visibility TEXT`、`remove_reason TEXT`、`removed_at INTEGER`、`removed_by INTEGER`、`comments_enabled INTEGER NOT NULL DEFAULT 1`、`tags_json TEXT NOT NULL DEFAULT '[]'`、`cover_blob_rel TEXT`、`cover_mime TEXT`、`cover_width INTEGER`、`cover_height INTEGER`、`unlisted_token_version INTEGER NOT NULL DEFAULT 1`（`unlisted` 令牌由 `sessionSecret + workId + unlistedTokenVersion` 经 HMAC-SHA256 确定性派生，不存密文；切回 `draft`、重置令牌或管理员下架时均递增 `unlisted_token_version`，确保旧票据永不复活）、`toc_version INTEGER NOT NULL DEFAULT 1`、`word_count INTEGER NOT NULL DEFAULT 0`、`published_chapter_count INTEGER NOT NULL DEFAULT 0`、`last_chapter_published_at INTEGER`、`created_at INTEGER NOT NULL`、`updated_at INTEGER NOT NULL`、`deleted_at INTEGER`。
5. `volumes`：`id TEXT PRIMARY KEY`、`work_id TEXT NOT NULL REFERENCES works(id)`、`title TEXT NOT NULL`、`sort_order INTEGER NOT NULL`、`created_at INTEGER NOT NULL`、`updated_at INTEGER NOT NULL`、`deleted_at INTEGER`。
6. `chapters`：`id TEXT PRIMARY KEY`、`work_id TEXT NOT NULL REFERENCES works(id)`、`volume_id TEXT REFERENCES volumes(id)`、`title TEXT NOT NULL`、`kind TEXT NOT NULL`、`sort_order INTEGER NOT NULL`、`status TEXT NOT NULL`、`published_revision_id TEXT`、`latest_revision_id TEXT`、`first_published_at INTEGER`、`created_at INTEGER NOT NULL`、`updated_at INTEGER NOT NULL`、`deleted_at INTEGER`。
7. `chapter_drafts`：`chapter_id TEXT PRIMARY KEY REFERENCES chapters(id)`、`title TEXT NOT NULL`、`kind TEXT NOT NULL`、`content_md TEXT NOT NULL`、`author_note TEXT NOT NULL DEFAULT ''`、`draft_version INTEGER NOT NULL DEFAULT 1`、`updated_at INTEGER NOT NULL`。
8. `chapter_revisions`：`id TEXT PRIMARY KEY`、`chapter_id TEXT NOT NULL REFERENCES chapters(id)`、`version_no INTEGER NOT NULL`、`source_kind TEXT NOT NULL`、`rollback_from_revision_id TEXT`、`title TEXT NOT NULL`、`kind TEXT NOT NULL`、`content_md TEXT NOT NULL`、`author_note TEXT NOT NULL DEFAULT ''`、`change_note TEXT NOT NULL DEFAULT ''`、`sanitizer_version INTEGER NOT NULL`、`word_count INTEGER NOT NULL`、`created_at INTEGER NOT NULL`、`UNIQUE(chapter_id, version_no)`（**公开接口的章节标题与作者的话一律从已发布修订读取，不从未发布草稿读取**）。
9. `chapter_revision_blocks`：`revision_id TEXT NOT NULL REFERENCES chapter_revisions(id)`、`block_index INTEGER NOT NULL`、`paragraph_key TEXT`、`commentable INTEGER NOT NULL`、`block_type TEXT NOT NULL`、`rendered_html TEXT NOT NULL`、`plain_text TEXT NOT NULL`、`text_hash TEXT NOT NULL`、`PRIMARY KEY(revision_id, block_index)` + 部分唯一索引 `UNIQUE(revision_id, paragraph_key) WHERE paragraph_key IS NOT NULL`。
10. `publish_idempotency`：`chapter_id TEXT NOT NULL`、`idempotency_key TEXT NOT NULL`、`revision_id TEXT NOT NULL`、`created_at INTEGER NOT NULL`、`expires_at INTEGER NOT NULL`、`PRIMARY KEY(chapter_id, idempotency_key)`（写入前先清过期同键行，避免未及时 purge 时主键冲突）。
11. `import_sessions`：`id TEXT PRIMARY KEY`、`work_id TEXT NOT NULL REFERENCES works(id)`、`author_id INTEGER NOT NULL`、`status TEXT NOT NULL`（`receiving | ready | committing | committed | aborted | expired`；预览 TTL 缺省 1 小时）、`mode TEXT NOT NULL`、`total_bytes INTEGER NOT NULL DEFAULT 0`、`encoding_detected TEXT`、`encoding_warning INTEGER NOT NULL DEFAULT 0`、`idempotency_key TEXT`、`result_json TEXT`、`created_at INTEGER NOT NULL`、`updated_at INTEGER NOT NULL`、`expires_at INTEGER NOT NULL`。
12. `import_items`：`id TEXT PRIMARY KEY`、`import_id TEXT NOT NULL REFERENCES import_sessions(id)`、`seq INTEGER NOT NULL`、`title TEXT NOT NULL`、`source_name TEXT NOT NULL`、`source_range TEXT NOT NULL`、`is_preface INTEGER NOT NULL DEFAULT 0`、`word_count INTEGER NOT NULL`、`excerpt TEXT NOT NULL`、`warnings_json TEXT NOT NULL DEFAULT '[]'`、`content_file TEXT NOT NULL`（服务端生成的安全随机文件名 `item_<seq>_<hex>.txt`，绝不用上传文件名）。
13. `comments`：`id TEXT PRIMARY KEY`、`work_id TEXT NOT NULL REFERENCES works(id)`、`chapter_id TEXT REFERENCES chapters(id)`、`target_type TEXT NOT NULL`、`parent_id TEXT REFERENCES comments(id)`、`reply_to_comment_id TEXT REFERENCES comments(id)`、`author_id INTEGER NOT NULL`、`body TEXT NOT NULL`、`origin_revision_id TEXT REFERENCES chapter_revisions(id)`、`origin_paragraph_key TEXT`、`origin_text_hash TEXT`、`anchor_quote TEXT`、`anchor_state TEXT`、`current_paragraph_key TEXT`、`pinned_at INTEGER`、`author_deleted_at INTEGER`、`work_author_hidden_at INTEGER`、`admin_removed_at INTEGER`、`admin_removed_by INTEGER`、`admin_remove_reason TEXT`、`created_at INTEGER NOT NULL`。
14. `admin_audit_logs`：`id INTEGER PRIMARY KEY AUTOINCREMENT`、`actor_user_id INTEGER NOT NULL`、`action TEXT NOT NULL`、`target_type TEXT NOT NULL`、`target_id TEXT NOT NULL`、`params_json TEXT NOT NULL`、`created_at INTEGER NOT NULL` + `BEFORE UPDATE`/`BEFORE DELETE` 触发器强制不可变（固定文案 `RAISE(ABORT, 'admin_audit_logs is immutable')`）。
15. `deleted_blobs`：`rel_path TEXT PRIMARY KEY`、`deleted_at INTEGER NOT NULL`（宽限期 24 小时，远大于备份耗时；重新引用同哈希封面时从本表移除；物理删除前复查 `works` 全表含软删作品无引用）。

---

## 4. 关键安全与算法细节（吸收全部审查意见）

### 4.1 同源 `Origin`、请求体上限与安全响应头

- **统一 `Origin` 校验（B1）**：`/api/novels/v1` 与 `/auth` 的全部非 `GET`/`HEAD` 请求强制校验 `c.req.header("Origin") === novelsOrigin`（缺头、兄弟子域、`null` 均回 403 `forbidden`）。
- **请求体大小与类型限制（I10）**：
  - 常规 JSON 写接口上限 512 KB（章节草稿保存接口上限 1 MB，兼容 100,000 中文码点 UTF-8 约 300 KB + JSON 转义）；
  - 封面 `PUT` 上限 5 MB（流式计数）；
  - 导入预览 `POST` 上限 15 MB（原始请求流先计字节再解析 multipart/form-data）。
- **非公开响应缓存头（I5）**：所有非 `public` 作品/章节的 API、封面、评论与页面响应强制 `Cache-Control: private, no-store`。

### 4.2 OIDC BFF、内网地址校验、派生会话复核与 `unlisted` 票据

- **绑定 Cookie 与多标签页（B3）**：
  - 使用 `__Host-nbnovels.oidc_bind` + `HttpOnly; Secure; SameSite=Lax; Path=/`（严格满足 `__Host-` 前缀要求 `Path=/` + `Secure` + 无 `Domain`）；
  - 若请求已携带合法的绑定 Cookie 值则**直接复用**，不覆盖已有值，保证多标签页并发发起都能共享同一浏览器绑定，并在同浏览器下保留最新 5 条有效 `oidc_states`；单测断言 `Set-Cookie` 属性完整合规。
- **OIDC 严格校验（I1, I2）**：
  - `NB_SITE_NOVELS_OIDC_INTERNAL_URL` 配置校验：必须合法 URL、无路径/查询串/片段/用户信息；`http:` 仅允许回环（`127.0.0.1`/`localhost`/`[::1]`）或私有网段，否则 `config_invalid`；
  - 所有回程请求（token、jwks、userinfo、session-check、session-revoke）统一禁用重定向（`redirect: "manual"`）、3 秒超时（`AbortSignal.timeout(3000)`）且响应体上限 256 KB；
  - 路由选择二选一不做隐式回退：一方端点在未配 `NB_SITE_NOVELS_OIDC_INTERNAL_URL` 时走 `context.firstPartyIdentity` 函数桥，配了内网地址时走内网 HTTPS/HTTP 固定路径；标准 OIDC 端点（token/jwks/userinfo）按 `internalUrl ?? publicIssuer` 的固定路径调用；
  - `GET /auth/callback`：强制要求 `iss === siteOrigin`（缺 `iss` 直接拒收）；事务内带 `browser_bind_hash` 与 `expires_at > now` 原子 `DELETE ... RETURNING` 消费 `oidc_states` 并在调令牌端点前提交事务；要求令牌响应含非空 `id_token`、`access_token`、`grant_id`；用 `jose`（固定 `algorithms: ["RS256"]`、`issuer: siteOrigin`、`audience: clientId`、使用 `currentDate: new Date(Date.now())` 对齐账号库系统时间签发，避免测试拨钟误杀）验 `id_token` 与 `nonce`；调 `userinfo` 校验 `userinfo.sub === id_token.sub`；立即调一次一方 `session-check` 校验 `grant_id` 并取得权威 `role`/`username`/`displayName`，写入 `bff_sessions` 与 `author_profiles`。
- **派生会话复核（I3）**：
  - 校验端点若返回 401/403（客户端凭据/能力配置错）→ 记 error 日志并回 503 `unavailable`，**不删除用户本地会话**；
  - 作者/管理员身份带来的全部读接口（工作台、草稿、修订、未公开作者视角、管理员列表/审计）均走复核；`consent_required` 对作者读与写一律回 403 `consent_required`；
  - 管理员写操作：进入写事务前强制无缓存复核并要求 `role === "admin"`；在拿到写锁的事务内用 `performance.now()` 核对 `elapsed <= 2000` ms 且本 `bff_sessions` 行仍存在，否则放弃提交回 503 `unavailable`。
- **访问控制与 `unlisted` 票据（I4, I5）**：
  - 作者编辑/可见性/重置链接接口对 `visibility === "removed"` 的作品一律拒回 403 `forbidden`（作者不能自行解封）；管理员对已 `removed` 作品重复下架时不覆盖 `pre_remove_visibility`；
  - `unlisted` 令牌确定性派生：`HMAC-SHA256(deriveKey(sessionSecret, "unlisted-token"), `${workId}:${unlistedTokenVersion}`).toString("base64url")`，比较用 `timingSafeEqual`；重置令牌、切回 `draft` 或管理员下架时递增 `unlisted_token_version` 使所有旧票据立即失效；
  - `?key=<token>` 在 `/novels/:workId` 与 `/novels/:workId/chapters/:chapterId` 上**不看 `Accept` 头**直接处理：有效则写有上限（最多 16 个作品，LRU 淘汰）的单一签名票据集合 Cookie `__Host-nbnovels.unlisted`（`HttpOnly; Secure; SameSite=Lax; Path=/`）并 `303 See Other` 到去 `key` 路径（`Cache-Control: no-store`、`Referrer-Policy: no-referrer`）；无效直接回 404，绝不把 `?key=` 交给 SPA。

### 4.3 方言发布净化、批注对账与字数口径（B2, I6, I7）

- **批注全量对账失败关闭（B2）**：
  - 在剥离 BOM 与 YAML frontmatter 后，先对源文以及 HTML 实体解码文本扫描所有 `<comment`、`</comment`、`<inline-comment`、`</inline-comment` 出现次数与字节位置；
  - 经 `defaultMarkdownLexing()` 词法化后，统计词法树中被 `commentInline` / `commentBlock` 合法认领的开/闭标签总数；
  - 若源文中存在任何未被 `commentInline` / `commentBlock` 认领的批注标签（包括空批注、仅换行批注、自闭合、跨空行、被 `<kbd>`/`<div>`/`<html>` 包裹、链接标题/引用定义/脚注/公式/代码块内的 `<comment>` 候选），**一律失败关闭，拒绝发布并回 422 `malformed_comment_tag`**（同时把代码块内也不允许 `<comment>` 的保守保密规则记录到 `pending-confirmations.md` 与 Spec 说明）。
- **完整白名单节点映射（I6）**：
  - 嵌套深度上限 32（超出以 400 `bad_request` 拒绝，防栈溢出）；
  - 块级白名单：`paragraph`、`heading`（1–6）、`blockquote`（含 `parseCalloutHead` 识别的 `callout`）、`list`/`list_item`、`code`、`table`、`hr`（`commentable = 0`）、`align`（含 `left|center|right|justify`）、`bilingual`、`commentBlock`（解包内部块，彻底丢弃 `body`/`id`）、`footnoteDef`（安全脚注列表渲染）、`mathBlock`（纯文本安全公式块 `<div class="nb-math-block">`）；
  - 非白名单 HTML（`html`、`rawHtmlBlock`、`htmlEmbed`）：**仅提取纯文本转义输出**（且前面已对账确认零批注标签），确保 `plainText` 与页面渲染完全一致；
  - 行内白名单：`text`、`escape`、`strong`、`em`、`del`、`codespan`、`br`、`htmlBreak`、`textMark`（`span`/`mark`/`sup`/`sub`，颜色经 `onlyColor` 校验）、`htmlMark`、`equalsHighlight`、`ruby`（`<ruby>base<rt>rt</rt></ruby>`，`plainText` 仅取 `base` 不计 `<rt>`）、`commentInline`（解包 `tokens`，彻底丢弃 `body`/`id`）、`link`（仅放行 `http:`/`https:`/`mailto:`，读子 `tokens` 不读 `link.raw`/`link.text` 也不透传 `link.title`）、`image`（不输出 `<img>`，仅由净化后的 alt 生成纯文本 `[图片: ...]`）、`footnoteRef`、`mathInline`、`rawHtmlInline`（纯文本转义）；
  - 未知 token 类型回 400 `bad_request`（不混入 422 `malformed_comment_tag`）。
- **防泄漏复扫**：对最终产出的每块 `renderedHtml`（实体解码后）、`plainText`、摘录，以及净化后的章节 `title` 与 `authorNote` 均复扫 `/<\/?(?:inline-)?comment\b/iu`，任一命中即 fail-closed 报错拒绝发布。
- **公开字数口径（I7）**：对已通过批注对账的源文直接调用 `countWords(contentMd, BUILTIN_DIALECT_TABLE)`，保证与桌面端字数 100% 一致（同步记录到 `pending-confirmations.md` 并对齐 `novels.md` 描述）。

### 4.4 段落评论锚点迁移与三态评论口径（I11, I12, I13）

- **迁移算法强化（I12, I11）**：
  - 纯文本为空的块不参与哈希/模糊复用（视为不可评或分配新键）；
  - 唯一哈希精确锚点：
    - 长度 < 8 码点的极短段不单独靠全局唯一哈希跨全文吸附，须至少一侧相邻块匹配或位于同一相邻区间；
    - 对所有精确锚点按新旧下标求**最长递增子序列（LIS）**，保证锚点单调不交叉，再按 LIS 锚点切分局部区间；
  - 局部区间内模糊匹配：
    - 块数或区间比较次数超出预算上限（如单章 > 4,000 块或单区间乘积 > 50,000 次比较）时跳过该区间模糊匹配，安全降级为 `detached`（I11）；
    - 采用**双向唯一最优（Mutual Best Match）一对一**匹配（2-gram Dice ≥ 0.72 且领先双方次优 ≥ 0.12，短于 6 码点不模糊匹配），防止两个旧块抢同一个键；
  - **回滚重净化（I12）**：一键回滚至历史修订 $R_{\text{target}}$ 时，使用当前 `CURRENT_SANITIZER_VERSION` 对 $R_{\text{target}}.content_md$ 重新净化；若新块数与块哈希序列与 $R_{\text{target}}$ 一致则沿用其 `paragraphKey`，否则以 $R_{\text{target}}$ 为基准执行精确哈希对齐，确保既不带回旧版净化器漏洞，又满足“仅当 `originParagraphKey` 存在且 `textHash === originTextHash` 时重锚”。
- **三态评论口径（I13）**：
  - `placeholderReason` 优先级：`author_deleted_at !== null` → `"deleted"` > `admin_removed_at !== null` → `"removed"` > `work_author_hidden_at !== null` → `"hidden"`；
  - `paragraph-counts`：`counts[paragraphKey]` 与 `detachedCount` 统计对应目标下**所有可见评论（可见顶层主评 + 所属该目标下全部可见楼内回复，即使顶层主评本身不可见而以脱敏占位展示）**，绝不计入任何脱敏占位或不可见评论；
  - `replyToCommentId` 指向不可见回复时，返回 `replyToCommentId: null` 且不返回对方昵称/摘要；
  - 置顶上限 3 条仅计当前可见的置顶主评；作者取消隐藏一条曾置顶但已超额的评论时，若当前可见置顶已满 3 条则自动清除该条的 `pinned_at` 保持 ≤ 3 条不变量；
  - 所有按 `commentId` 访问的接口均先查所属作品/章节并执行统一访问判定（无权回 404）；`detached` 讨论楼的楼内回复可经 `POST chapters/:chapterId/comments`（携带 `parentId`）或 `POST chapters/:chapterId/paragraphs/:paragraphKey/comments`（带原 `originParagraphKey` + `parentId`）回复，校验主评可见且归属该章。

### 4.5 导入、封面全结构解析与备份（I14, I15, I16, I17）

- **导入解析与资源保护（I17）**：
  - 2 个全站并发解析槽 + 单次读取总超时 30 秒 + 在拿槽前预占用户/全站配额（失败释放）；
  - 多文件 `multipart/form-data` 先经流式 byte counter 读完原始体（超过 15 MB 立即中止回 413 `payload_too_large`）再解析；暂存文件由服务端随机命名；
  - 直发 200 章提交时，每净化 10 章 `await yieldToEventLoop()` 让出事件循环（I11）；
  - 两次提交均不带 `idempotencyKey` 时第二次直接回 409 `import_already_committed`；`committing` 仅在单写事务内完成过渡（不单独跨事务留滞）。
- **封面全结构解析（I17, I15）**：
  - PNG：校验签名 + 遍历全部 chunk 直到 `IEND` + 校验每个 chunk 长度边界与 `IHDR` 宽高（1..4096）；
  - JPEG：校验 `SOI`（`FF D8`）→ 遍历全部段检查段长合法、读 `SOF0/1/2` 宽高（1..4096）→ 校验 `SOS` 与 `EOI`（`FF D9`）存在；
  - WebP：校验 `RIFF` 总长与 `WEBP` 标志；解析 `VP8 `、`VP8L` 与 `VP8X`（同时核对 `VP8X` 画布尺寸与内含 `VP8 `/`VP8L` 实际帧尺寸均 ≤ 4096）并校验全部 chunk 边界；
  - 先原子落盘到 `<dataDir>/blobs/novels/<前2位>/<sha256>.<ext>`，再提交数据库更新；清理旧封面等待 24 小时宽限期，且删盘前复查 `works` 全表（含软删）无引用。
- **SEO 注入（I14）**：
  - `ModuleContext` 透传已解开符号链接的 `novelsWebDir: string | null`；若未配置 `novelsWebDir`，`/novels/:workId` 与 `/novels/:workId/chapters/:chapterId` 在 HTML 请求下返回最小安全 HTML 外壳（含对应 OG/`noindex` 与全部安全头含 `X-Frame-Options: DENY`），确保不配前端目录时后端合同测试也能完整验证 SEO/OG 注入与安全头。

---

## 5. 实施切片与验证顺序

1. **切片 1**：`@notnotype/nb-site-novels-contract`（constants + schemas + 零 TypeBox 运行时测试 + contract 测试）；
2. **切片 2**：`@notnotype/nb-site-novels` 基础设施（迁移、配置、错误、日志、同源 `Origin` 中间件、双维限流、磁盘水位、OIDC BFF + 派生会话复核、`unlisted` 令牌、方言净化器 + 批注对账测试、封面全结构解析 + `BlobStore` 测试、备份与 `purge`）；
3. **切片 3**：`@notnotype/nb-site-novels` 业务路由（作品 CRUD/聚合、分卷/调序、章节/草稿/修订/回滚、两步导入解析与提交、三类评论/三态软删/段评迁移、SEO/OG/`robots.txt`/`sitemap.xml`、管理员治理与不可变审计）；
4. **切片 4**：`@notnotype/nb-site-server` 装配（`ModuleContext.novelsWebDir`、`modules.ts`、`architecture.test.ts`、`boundary.test.ts`）+ `@notnotype/nb-site-contract-tests` 黑盒合同测试（`novels.test.ts`、`novels-comments.test.ts`、`operations.test.ts` 验收 7）+ 全量验证与独立模型实现审查。
