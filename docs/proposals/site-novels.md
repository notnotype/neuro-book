---
schema: nbook.proposal/v1
status: draft
created: 2026-12-03
decided: null
supersedes: []
superseded-by: null
specs: []
adrs: []
---

# 官方站扩展蓝图与官方小说站（novels.neurobook.net）

## 一、问题

NeuroBook 官方站群目前已完成两块基础上线：主域名 `neurobook.net` 托管静态宣传首页（[w00056](../../.agents/works/w00056-homepage-rewrite/README.md)），`account.neurobook.net` 运行账号中心、管理后台、遥测/反馈与对外 OpenID Connect（OIDC）服务（[w00037](../../.agents/works/w00037-official-site/README.md)、[官方站重写](official-site-rewrite.md)）。

面向长期生态，`neurobook.net` 需要承载四块互相关联的业务：

1. **OAuth 与账号中心**（`account.neurobook.net`，已上线）；
2. **小说网站**（`novels.neurobook.net`，作者发布与读者阅读、评论互动）；
3. **Skill / 插件 / Profile 市场**（未来独立子域，如 `market.neurobook.net`）；
4. **社区与论坛**（未来独立子域，如 `forum.neurobook.net`，含未来的作品圈子）。

当前缺少两份明确的设计合同：

- **站群级衔接**：后续业务子域如何接入 `account.neurobook.net` 的 OIDC（面对 Cookie 不跨子域、1 小时 access_token 无刷新令牌、账号中心撤权事件传播、条款升版门槛、管理员权限与封禁复核、以及多库备份恢复一致性），以及如何在 1 核 2 GB、剩余约 7.6 GB 磁盘的生产 VPS 上扩展新板块而不拖累既有账号站、又不锁死未来拆容器或换语言重写的路径；
- **小说站完整设计与第一版边界**：如何把小说站的长期能力（作品、分卷、章节、草稿与不可变修订双层版本模型、带并发版本保护的调序与发错章补救、绑定原修订的段评迁移与历史区兜底、作品/章节/段落三类统一评论、多源上传、NeuroBook Markdown 方言安全净化与封面对象存储）一次设计到位，同时切出可快速落地的第一版最小核心实现（MVP）。

## 二、目标与非目标

### 目标

1. **确立四板块站群蓝图与第一个业务子域范式**：小说站使用独立子域 `novels.neurobook.net`，通过 `account.neurobook.net` 标准 OIDC（授权码 + S256 PKCE）完成登录，并建立一套可被未来市场、论坛复用的「独立子域 + OIDC + 可撤权 BFF 会话 + 显式授权的一方状态接口」接入模式。
2. **延续模块化可拆分边界，且不拖累未启用方**：按 [ADR 0059](../adr/0059-official-site-one-process-split-ready-modules.md) 与 [ADR 0061](../adr/0061-official-site-sqlite-file-per-module.md)，新增独立合同包、模块包与独立数据库 `novels.db`，第一版先装入现有 `nb-site-server` 容器作为新 `Surface` 运行以节省内存；未启用小说站时完全不装配模块、不建库、不改变既有账号站的启动/就绪/备份合同；不跨库访问，黑盒合同测试保障后续可无痛拆进程或换语言重写。
3. **按完整长期架构设计小说数据与内容管道**：
   - **可变草稿工作区 + 不可变发布修订**双层模型，草稿、修订、目录各自具备乐观并发版本控制与幂等保护，支持在线改稿、历史版本查看与一键回滚；
   - 章节路由与一切互动绑定永久不可变的 `chapter_id`，支持跨卷/卷内自由调序、插章、撤回草稿、软删除与发错章补救；
   - **不可变修订绑定 + 稳定段落锚点 `paragraph_key`**，改稿重发时对高置信匹配的段落平滑迁移评论，证据不足或删改过度时一致进入历史区并保留原句摘录与原修订引用，宁可脱离、绝不错挂；
   - **统一评论底座**同时承载作品评论、章节评论与段落评论，正文、封面、计数、评论与 OG 共享统一的访问权限判定；
   - **统一上传管线**支持在线编辑、`.txt`/`.md` 批量与整本自动拆章预览确认导入，全链路带内存/磁盘/事务预算保护，并面向未来的 NeuroBook `.zip` 与客户端直推保持扩展空间；
   - 发布时复用于纯 TS 的 NeuroBook 方言词法与计字口径，强制剥离 `<comment>` 批注与原始 HTML 脚本，输出可按净化规则版本重建的安全 HTML，并通过 `BlobStore` 管理封面文件与可独立还原的备份清单。
4. **第一版（MVP）交付最小核心闭环**：
   - 作品 CRUD（含封面上传、连载状态、可见性 `draft`/`unlisted`/`public`、创作方式 / AI 参与度标注）；
   - 上传与编辑（M1）：在线新建/编辑/改稿发布、章节调序与换卷、轻量版本历史列表与一键回滚、`.txt`/`.md` 多文件上传与整本 `.txt` 编码探测 + 自动拆章 + 预览确认导入；
   - 公开阅读：书库列表、作品详情与目录、沉浸章节阅读页（安全 Markdown 渲染、段评气泡计数、轻量 SEO/OG 元信息）；
   - 互动：第一版即包含**作品评论、章节评论、段落评论**（两层回复、软删除占位、作者置顶/隐藏、双维限流）；
   - 治理：管理员下架/恢复作品、删除/恢复评论及不可变审计日志。

### 非目标（第一版不做，但架构预留）

- **作品圈子、独立论坛本体、Skill / 插件 / Profile 市场本体**：留待后续独立 Work 推进。
- **用户举报工单系统**：第一版不建前台“举报提交”入口与工单队列；管理员治理视图先提供按作品/评论检索与处置、以及处置审计日志（举报入口留待后续迭代）。
- **高级社区与发现能力**：书架收藏、点赞/推荐、书单、作者关注与站内信、排行榜、全文搜索（SQLite FTS5）、评论编辑器富文本/图片上传、阅读进度跨设备云同步（第一版用浏览器 localStorage 记进度）。
- **高级创作与生态直连**：NeuroBook 作品 `.zip` 包导入、`.epub` 导入/导出、NeuroBook 桌面/Web 客户端 OAuth 设备码一键推送、世界观 `lorebook` 防剧透设定卡联动、定时发布、可视化版本逐行 Diff 界面、多作者合著、多人实时协同编辑。
- **商业化与分发**：付费章节、打赏、DRM 防盗、S3/R2 远程对象存储驱动（第一版 `BlobStore` 落本机数据目录）、完整 SSR 服务端正文渲染（第一版做 HTML meta / OG 注入与 sitemap）。
- **开放公众无门槛注册与发布前人工审核**：沿用 `account.neurobook.net` 既有注册码准入与管理员事后下架兜底。

## 三、当前行为与证据

以下事实均于 2026-12-03 核查仓库源码、Spec 与部署记录：

1. **生产格局与资源限制**（`packages/nb-site-server/deploy/`、[w00037 t13](../../.agents/works/w00037-official-site/tasks/t13-deploy-and-cutover/README.md)）：
   - 主机为 DMIT 1 核 / 2 GB 内存 VPS，2026-12-01 清理旧镜像后根分区约剩 7.6 GB（注意 ADR 0059 起草时按 2 核 / 2 GB 估算，实际主机更紧）；
   - Nginx 443 端口经 `stream` 层按 SNI 分流至本机监听端口（`127.0.0.1:31444`、`31446`），不记访问日志、错误日志保留 3 天；
   - `nb-site` 容器限制 `mem_limit: 768m`、`read_only: true`、`tmpfs: /tmp:size=64m`、`stop_grace_period: 19s`（公式为停止时限 10 秒 + 2 秒 × (模块数 + 1) + 1 秒，启用第 4 个模块后调至 21 秒）；
   - `nb-site.conf` 当前全局 `client_max_body_size 1m`，且 Nginx 默认会缓冲请求体至临时文件，需在 `novels` 虚拟主机针对对应上传路径明确配置上限与代理缓冲；
   - `bun:sqlite` 为同步调用（`packages/nb-site-server/src/db/open.ts`），所有模块共用一个进程事件循环，单次长事务或重 CPU 解析会直接阻塞同进程内的账号登录与遥测上报。
2. **进程入口、备份与架构守卫**（`packages/nb-site-server/src/`、`packages/nb-site-contract-tests/src/operations.test.ts`）：
   - `Surface` 当前为 `"site" | "ingest"`，按请求 `Host` 分流；应用日志会去掉 URL 查询串但**保留请求路径 `http.request.path`**（`site.ts:118-135`）；
   - 网页静态分发（`web.ts`）目前只支持单套 `NB_SITE_WEB_DIR` 挂在 `site` 入口，安全头（含 CSP `img-src 'self' data:`）挂在静态文件处理器上，**不会自动覆盖模块自行返回的动态 HTML 或 Blob 响应**；
   - `serve` 按 `SITE_MODULES` 持锁、迁移、建实例与挂就绪检查；`operations.test.ts:81` 精确断言默认就绪的 3 个模块；`close()` 在 HTTP 排空**之后**才被调用；
   - `nb-site backup` 逐模块顺序对 `<module>.db` 执行 `VACUUM INTO`，按 `NB_SITE_BACKUP_KEEP`（**按份数**，缺省 7 份，不按天数）轮换；现有机制**不保证跨库同一瞬间的快照一致性**，也不复制库外二进制文件（Blob）；
   - `architecture.test.ts` 对官方站所有包的 `dependencies` / `devDependencies` 实施严格白名单检查，并禁止源码与 SQL 迁移出现 `ATTACH`。
3. **身份、OAuth 与限流现状**（[`site.accounts`](../specs/site/accounts.md)、[`site.oauth-provider`](../specs/site/oauth-provider.md)、[`site.admin`](../specs/site/admin.md)、`packages/nb-site-identity/src/`、`packages/nb-site-rate-limit/src/index.ts`）：
   - 会话 Cookie `__Host-nbsite.session_token` 无 `Domain` 属性，不向其它子域发送；账号 ID 为 SQLite `AUTOINCREMENT` 正整数（`0001_init.sql:22`）；
   - 对外 OIDC 支持授权码 + S256 PKCE、`RS256` `id_token` + JWKS、`/userinfo` 返回 `sub`、`preferred_username`、`name`、`email`、`email_pending`；**明确不返回 `role` 与 `picture`，不支持 refresh token（access_token 1 小时到期），不支持单点登出**；
   - 账号侧的撤销事件（`site.oauth-provider` 输出 8、`src/session.ts`、`src/oauth/revoke.ts`）包含：封禁、改角色、重置密码、自己改密码、结束全部会话、结束发令牌的那次单会话、撤销授权、停用客户端——其中重置密码、改密码、结束单会话与条款升版**都不会把账号状态变为 `banned`**；
   - `oauthClient.skipConsent` 可在管理后台 `PATCH /admin/oauth-clients/:id` 自由开关（`admin/oauth-clients.ts:213`），它只是授权页的交互开关，不代表后台查他人资料的权限；
   - `nb-site-web` 的法律正文版本随镜像构建校验（`build/legal-docs.ts`），而运行时门槛由环境变量 `NB_SITE_IDENTITY_TERMS_VERSION` 决定，两者在升级与回滚时必须成对管理；
   - `@notnotype/nb-site-rate-limit` 的 `createRateLimiter` 强制校验键必须是规范 IPv4/IPv6 字面量，传入用户 ID 字符串会直接抛 `TypeError`（`index.ts:83-89`）。
4. **NeuroBook 本地作品、切章与 Markdown 现状**（[`runtime.projects`](../specs/runtime/projects.md)、[`workspace.folder-kinds`](../specs/workspace/folder-kinds.md)、[`workspace.markdown-dialect`](../specs/workspace/markdown-dialect.md)、`packages/nb-markdown/`、`packages/nb-canon/src/grammar/parse.ts`、`packages/nb-story/src/ingest/text.ts`）：
   - 本地 `binder.xml` 支持顶层 `<chapter>` 与**可嵌套**的 `<group>` 混排，且 `<group>` 当前没有稳定 ID；
   - `@notnotype/nb-markdown` 整包 `dependencies` 含 `@notnotype/nb-ui`、`@tiptap/*`，但子路径 `@notnotype/nb-markdown/marked` 本身是纯 TS 入口（`vue` 在 `peerDependencies`），`@notnotype/nb-canon` 正在后端消费它；桌面字数统计（`packages/neuro-book/src/plugins/markdown/shared/word-count.ts`）有独立规范的口径（链接地址、图片说明、代码、方言标签、批注）；
   - 现有 `packages/nb-story/src/ingest/text.ts` 已有中文网文章标题识别逻辑（排除“第三回合”“第一节课”等误判），但它会静默丢弃章前文本，不能直接按原样用于作者发布。

## 四、方案

### 4.1 站群顶层架构：四板块分工与演进路径

`neurobook.net` 站群按业务域划分清晰的子域，统一锚定 `account.neurobook.net` 的不可变主体标识 `(issuer, user_id)`（当前单签发者下即数字 `userId`）：

| 域名 | 定位与职责 | 形态与前端 | 身份接入方式 |
|---|---|---|---|
| `neurobook.net` | 官方静态宣传页与下载中心 | 主机 Nginx 直发纯静态（已上线） | 无登录；顶部导航导流至各业务子域 |
| `account.neurobook.net` | 账号、社交登录、OIDC 签发者、管理后台、遥测/反馈管理 | `nb-site-server` (`site` Surface) + `nb-site-web` SPA（已上线） | 一方主会话 `__Host-nbsite.session_token` |
| `telemetry.neurobook.net` | 应用遥测与反馈上报入口 | `nb-site-server` (`ingest` Surface)（已上线） | 匿名 / 无登录 |
| `novels.neurobook.net` | 官方小说站（本提案） | 第一版：`nb-site-server` (`novels` Surface，显式启用) + `nb-site-novels-web`；未来可拆独立容器 | 标准 OIDC + 可撤权 BFF 会话 + 独立授权的一方检验端点 |
| `market.neurobook.net` | 未来：Skill / 插件 / Profile 市场 | 独立模块包与独立前端；上线安全扫描时单拆容器 | 同小说站范式 |
| `forum.neurobook.net` | 未来：社区论坛与作品圈子 | 自研模块或自托管开源论坛（如 Discourse / Flarum） | 同标准 OIDC；小说站通过作品关联外链打通 |

**跨板块长期协作不变量**：

- **零跨库 JOIN**：每个业务板块只读写自己的 SQLite 文件与对象存储前缀，用 `user_id`（OIDC `sub` 整数值，与部署配置里的固定 `issuer` 绑定）表达归属，本地维护可刷新的公开作者投影表 `author_profiles`；
- **创作者空间可扩展**：四个板块共用同一个数字 `userId` 与规范化小写 `username`，未来可按 `/u/:username` 聚合展示同一位作者的作品、Skill/插件/Profile 与社区动态；
- **跨库恢复防错主不变量**（针对多 SQLite 顺序备份可能存在的跨库时间差）：
  - `identity.db` 的 `"user"(id)` 严格依赖 `AUTOINCREMENT` 发号；备份与恢复流程规定：**严禁将较新的 `novels.db` 与更早时间点的 `identity.db` 混拼恢复**（必须从同一份带时间戳的快照目录恢复全部启用模块，或只独立回滚 `novels.db` 而不回滚 `identity.db`）；
  - 同一份快照内 `nb-site backup` 规定备份顺序为**先 `novels.db`（及其它业务库）、最后 `identity.db`**——这样同一快照里 `identity.db` 的时间点**不早于** `novels.db`，不会出现 `novels.db` 里存在 `identity.db` 尚未创建的 `user_id` 从而在恢复后被后续注册撞号抢占所有权的问题；恢复说明中明确写明此顺序与校验步骤（`max(works.author_user_id, comments.user_id) <= identity.sqlite_sequence("user")`）。

### 4.2 包划分、按需装配与拆分路径

遵循 [ADR 0059](../adr/0059-official-site-one-process-split-ready-modules.md)，新增以下工作区包，并同步更新 `packages/nb-site-server/src/architecture.test.ts` 与 `docs/modules/monorepo-boundaries.md`：

| 包名 | 职责 | 允许的工作区依赖 |
|---|---|---|
| `@notnotype/nb-site-novels-contract` | 小说站全部 HTTP 路径、错误码、字段规则、枚举与请求/响应 TypeBox schema；提供 `./constants` 子路径给前端 | 无（运行时只许 `typebox`） |
| `@notnotype/nb-markdown-core`（零前端依赖轻量抽出，见 4.9 节） | 从 `@notnotype/nb-markdown` 与 `word-count.ts` 抽出的纯 TS 方言词法、批注解析与写作字数统计，供桌面端、`nb-canon` 与 `nb-site-novels` 共享同一份真相源 | 无（仅 `marked`、`marked-cjk-friendly`、`entities`） |
| `@notnotype/nb-site-novels` | 小说模块服务端实现：Hono 子应用（API + OIDC BFF 认证路由 + Blob 分发 + HTML OG 元信息注入）、SQLite 迁移、发布白名单净化器、`.txt`/`.md` 编码识别与拆章器、段评迁移算法、`BlobStore` 抽象 | `nb-site-novels-contract`、`nb-site-rate-limit`、`nb-markdown-core`；**不依赖** `nb-site-identity`、`nb-markdown`、`vue`、`@tiptap/*` |
| `@notnotype/nb-site-novels-web` | `novels.neurobook.net` 独立前端（Vue 3 + Vite + vue-router + `nb-ui` + Tailwind 4） | `nb-site-novels-contract`、`nb-ui`、`nb-markdown-core`（前端字数预览）；不许模块实现包与 `nb-site-server` |

**进程入口（`nb-site-server`）的显式启用与隔离策略**：

- `Surface` 扩展为 `"site" | "ingest" | "novels"`；
- 新增可选配置项 `NB_SITE_NOVELS_URL`（HTTPS 根地址，主机名不得与 `NB_SITE_URL`、`NB_SITE_TELEMETRY_URL` 相同）与 `NB_SITE_NOVELS_WEB_DIR`（前端产物目录，镜像内设 `/app/novels-web`）；
- **禁用即不装配（而非空跑第 4 个库）**：
  - 当 `NB_SITE_NOVELS_URL` **未设置**时，`serve`、`migrate`、`backup` 的活动模块集合仅为 `[identity, telemetry, feedback]`：不取 `novels.lock`、不建 `novels.db`、`/health/ready` 仍只报告原三个模块，彻底保证未启用小说站的部署与既有 `operations.test.ts` 零破坏，且未来将小说站拆到独立进程时原容器关掉 `NB_SITE_NOVELS_URL` 即可真正释放 `novels.lock` 与备份所有权；
  - 当 `NB_SITE_NOVELS_URL` **已设置**时，`novels` 加入活动模块集合（`serve` / `migrate` / `backup` 同步生效），启动时强校验小说站必填配置（OIDC 客户端 ID/密钥、会话密钥等），缺项或半配即以 `config_invalid` 拒绝启动；
  - **停用后的历史数据保护**：若生产曾启用小说站后因故临时撤下 `NB_SITE_NOVELS_URL`，运维手册明确说明停用期间常规 `backup` 不再拷贝 `novels.db`（数据留在磁盘，不自动删除），如需保留备份须在撤下前先跑一次完整备份或由新接管进程负责备份。
- **独立拆分交接顺序**：未来拆到独立容器或换语言服务时，必须保证任何时刻对 `novels.db` 与 `blobs/novels/` **只有唯一写者**：停用原容器里的 `NB_SITE_NOVELS_URL`（释放 `novels.lock` 与定时清理任务）→ 迁移或挂载 `novels.db` 与 `blobs/novels/` 给独立服务（由它独立持锁、跑定时任务与独立备份）→ 切换 Nginx `novels.neurobook.net` 的 `proxy_pass`。所有 HTTP 路由、OIDC 流程、黑盒合同测试和前端零改动。

### 4.3 身份接入、可撤权 BFF 会话与一方检验边界

由于 `novels.neurobook.net` 与 `account.neurobook.net` 处于不同子域，且 `site.accounts` 明确要求 `__Host-nbsite.session_token` 不跨子域共享，小说站通过标准 OIDC 建立本地 BFF 会话，同时补齐**派生会话撤权语义**与**显式权限边界**：

1. **OIDC 登录与回调生命周期闭合**：
   - 在 `account.neurobook.net` 登记机密客户端（回调地址 `https://novels.neurobook.net/auth/callback`）；
   - 访客点登录 → `GET /auth/login?next=<站内相对路径>` 生成 PKCE (`S256`)、`state`、`nonce` 存入 `oidc_states`（**30 分钟 TTL**，避免用户在账号站走完“登录 10 分钟 + 补交条款 10 分钟”后回到小说站时 state 已过期），并种浏览器绑定 Cookie `__Host-nbnovels.oidc_state`（`HttpOnly; Secure; SameSite=Lax; Path=/auth/callback`，支持多标签页按 state ID 或固定容量数组绑定，最多保留最近 5 个待完成 state）；
   - 回调 `GET /auth/callback`：
     - 校验浏览器绑定 Cookie、回调 `iss` 与配置的公网 `issuer` 精确一致、`state` 在有效期内且**单事务原子消费一次**（重复回调或已过期/错误回调不破坏已有合法会话，落到小说站友好错误页并提供一键重新发起登录）；
     - 服务端用 `client_secret_basic` + `code_verifier` 换取 `access_token`、`id_token`（与授权派生标识，见第 2 条）；
     - 校验 `id_token`（RS256 JWKS、`iss`、`aud`、`nonce`、`exp`），再调 `/userinfo` 并**强校验 `userinfo.sub === id_token.sub`**；
     - 建立本地 BFF 会话（**有效期 14 天**，不无限续期；绑定本次授权在账号侧的授权会话锚点，见第 2 条），刷新 `author_profiles`，种下 `__Host-nbnovels.session_token`（`HttpOnly; Secure; SameSite=Lax; Path=/`）并 302 回 `next`（仅允许以单 `/` 开头的同源相对路径，拒绝 `//` 与外域）；
   - 登出 `POST /auth/logout`（强制核对同源 `Origin` 防 CSRF）删除本域 BFF 会话并清 Cookie，同时尽力调用账号侧撤销本次授权记录（不结束用户在 `account.neurobook.net` 上的主会话，与 `site.oauth-provider` 不承诺单点登出一致）；
   - **可信内部传输边界**：服务端到 `account` 的回程请求默认直连公网 `issuer`；若因容器发夹回环受限，允许通过部署期环境变量 `NB_SITE_NOVELS_OIDC_INTERNAL_URL` 指定受信内网地址——该配置**仅映射固定的已知路径**（token、userinfo、jwks、一方检验端点），禁止从请求 `Host` 或回调参数推导目标地址，严格禁止跟随 HTTP 重定向（`redirect: "manual"`）并设短超时（如 3 秒），公网 `issuer` 校验与浏览器重定向始终使用公开 `NB_SITE_URL`。同进程运行若走内部函数桥（与 `whoami` 同理），必须经过与 HTTP 完全相同的客户端鉴权路径。

2. **派生会话撤权语义与一方检验端点（解决“账号未封禁但会话/密码/条款已变”的缺口）**：
   - **设计核心**：小说站每次写操作或管理操作复核的，**不是**只看“这个 userId 有没有被封”，而是向账号模块校验**“支撑这次小说站 BFF 会话的那次一方授权是否仍有效，且账号当前满足最新站点条款”**；
   - **一方客户端显式能力标记（与 `skipConsent` 解耦）**：
     - 绝不把管理后台可随意切换的交互开关 `skipConsent` 当作后台查询授权；
     - 在 `nb-site-identity` 的客户端配置/表中增加独立的、仅由站点部署配置或专属管理动作授予的显式能力字段 `first_party_session_introspect`（布尔，缺省 `false`，与 `skipConsent` 完全独立；未来其它第三方客户端即便设为免确认也绝不会获得此能力；同时补充更新 [ADR 0059](../adr/0059-official-site-one-process-split-ready-modules.md) 决策 5 的跨模块受控端点约定）；
   - **新增窄端点（在 `nb-site-identity` 中）**：
     - 在一方客户端换码成功时，`nb-site-identity` 在自己的库里为该次授权记下不可猜测的派生会话凭证（或复用一个可被 `endSession` / `endAllSessions` / `endOtherSessionsRevokingAllOAuth` / `revokeOAuthForClient` 同步吊销的 `identity_first_party_grant` 行，生命周期最长 14 天，与该客户端绑定），换码响应或专属一方交换接口返回不透明 `grant_id` 给小说站保存（绝不返回给浏览器）；
     - 检验端点：`POST /api/identity/v1/oauth/first-party/session-check`（HTTP Basic `client_secret_basic` 鉴权，仅接受未停用、机密且具 `first_party_session_introspect = true` 能力的客户端；请求体为 `{"grantId": "..."}`，不接受任意遍历的裸数字 `userId`！）；
     - 该端点只检验属于该客户端的 `grantId`，并同事务/同查询核对以下全部条件：
       1. `grant` 存在、未过期、未被撤权；
       2. 账号未被封禁（`banned !== 1`）；
       3. 账号满足当前 `termsVersion` 同意门槛（`!consentRequiredIn(...)`）；
     - **完整撤权矩阵（账号侧事件自动吊销 `grant`）**：
       - 账号被封禁、改角色、管理员重置密码、用户自己改密码、管理员结束全部会话、客户端被停用 → 立即吊销该账号/客户端名下全部 `grant`；
       - 账号侧单个登录会话手动登出/到期 → 仅影响在该会话中发出的 OAuth 短令牌，**明确约定不连锁踢掉小说站 BFF 会话**（或者由开发规格二选一固定：默认不连锁单次登出，保证“账号中心安全退出/改密/封禁/改角色/条款升版”全部生效，同时避免用户在账号中心顺手关掉主会话导致写作半途丢登录）；
       - 客户端换密钥后旧密钥调检验端点立即 401，但已颁发的 `grant` 对持新密钥的同一客户端继续有效。
     - 响应形状：
       - 有效：`{"active": true, "user": {"id": 数字, "username": 字符串, "displayName": 字符串, "role": "user" | "admin"}}`；
       - 需补交条款：`{"active": false, "reason": "consent_required"}`（小说站引导用户回 `account.neurobook.net` 重新走 OIDC 触发补签条款）；
       - 已撤权/封禁/过期：`{"active": false, "reason": "revoked" | "banned" | "expired"}`（小说站立即删除本地 BFF 会话并清 Cookie，返回 401/403）。
   - **复核频率与失效窗口（明确写清保证边界，不伪称跨进程事务原子）**：
     - **纯读公开/链接内容**：只读 `novels.db` 的 `author_profiles`，零跨模块调用；
     - **作者专属读（草稿/工作台）与普通写操作（建书、存草稿、发章、导入、发/删评论）**：距离上次 `session-check` 超过 **60 秒**（可配，默认 60 秒以平衡 1 核 VPS 延迟与撤权时效）时同步复核；`identity` 不可达时返回 503 `unavailable`；
     - **管理员处置操作（下架/恢复作品、删/恢复他人评论）**：先完成请求体解析与参数校验，**紧邻进入 `novels.db` 写事务前强制做一次实时 `session-check`**（不走缓存），若本次复核到拿锁间隔超时（如 > 2 秒）则拒绝提交；明确记录跨模块架构下的已知边界——该实时复核将降权/封禁到生效的竞态窗口压到毫秒级，但因分库分事务，不等同于账号模块 `adminWrite` 里的单库同事务原子检查；
     - 每次成功复核顺带刷新 `author_profiles` 的 `username` 与 `display_name`。
   - **头像与隐私安全**：第一版小说站不加载用户自填外部 `avatar` URL（防止向第三方图床泄露读者 IP，保持 CSP `img-src 'self' data: blob:` 严格封闭），作者名旁采用基于 `userId` 的确定性首字印章徽章。

### 4.4 小说领域模型：草稿工作区、不可变修订与并发版本控制

核心原则：**目录元信息与正文物理分表；草稿、修订、目录各自具备单调并发版本；发布修订严格不可变。**

```mermaid
erDiagram
  author_profiles ||--o{ works : "author_user_id"
  works ||--o{ volumes : "work_id"
  works ||--o{ chapters : "work_id"
  volumes ||--o{ chapters : "volume_id (nullable)"
  chapters ||--o| chapter_drafts : "working draft (draft_version)"
  chapters ||--o{ chapter_revisions : "immutable history"
  chapter_revisions ||--o{ chapter_revision_blocks : "ordered blocks"
  works ||--o{ comments : "work/chapter/paragraph"
  chapters ||--o{ comments : "chapter_id (nullable)"
  blobs ||--o{ works : "cover_blob_id"
```

关键表与核心不变量（第一版仅建本版实际使用的列，不提前固化未定型的外部同步树映射字段；SQLite `ALTER TABLE ADD COLUMN` 可无痛增补可空列）：

1. **`works`（作品表）**：
   - `id`（不可变正整数 `AUTOINCREMENT` 主键，URL 锚点 `/novels/:workId`）、`author_user_id`；
   - 元数据：`title`（1–80 码点）、`subtitle`（0–120 码点）、`synopsis`（0–2000 码点）、`cover_blob_id`（可空）、`theme_color`（`#rrggbb` 可空，无封面时自动排版封面）、`language`（缺省 `zh-CN`）、`category`（预留枚举/短词）、`ai_disclosure`（必填枚举：`human` 原创手写 | `ai_assisted` AI 辅助 | `ai_generated` AI 生成）、`content_rating`（缺省 `all_ages` | `mature`）、`license`（缺省 `all_rights_reserved`）；
   - 状态与控制：`serial_status`（`ongoing` | `completed` | `hiatus` | `dropped`）、`visibility`（`draft` | `unlisted` | `public` | `removed`）、`unlisted_token_hash` + `unlisted_token_version`（仅存分享令牌摘要或高熵令牌与重置版本号，见 4.7 节统一访问控制）、`comments_enabled`（布尔，缺省 true）、`removed_reason`；
   - 目录并发版本：`toc_version`（整数，从 1 递增；任何建卷/删卷/建章/删章/重排/移章/批量导入都校验并递增 `toc_version`，防止双标签页用旧目录覆盖新排序）；
   - 聚合统计（明确口径，在对应写事务内原子维护，并提供可全量重算校验函数）：
     - `word_count`：仅计入该作品下 `deleted_at IS NULL AND status = 'published'` 章节的当前发布版正文字数之和；
     - `published_chapter_count`：`deleted_at IS NULL AND status = 'published'` 的章节数；
     - `last_chapter_published_at`：取当前所有 `deleted_at IS NULL AND status = 'published'` 章节的 `MAX(published_at)`（首次公开发布时间，撤回/软删最后发布的章时按剩余已发布章重算，单纯改错别字或回滚历史修订不刷榜顶上首页）；
   - 时间与软删除：`created_at`、`updated_at`、`deleted_at`。
2. **`work_tags`（作品标签表）**：`(work_id, tag)` 复合主键，每部作品至多 10 个标签，单标签 1–24 码点（规范化去首尾空白）。
3. **`volumes`（分卷表）**：
   - `id`、`work_id`、`title`（1–80 码点）、`synopsis`（0–500 码点）、`sort_order`（作品内从 0 递增）、`created_at`、`updated_at`、`deleted_at`；
   - **明确顶层目录展示与上下章翻页统一排序**：未分卷章节（`volume_id IS NULL`）按 `sort_order` 排在最前（作为“序章/未分卷”组），随后按 `volumes.sort_order` 依次排列各卷及其卷内章节 `chapters.sort_order`；目录页与阅读页上下章导航必须调用同一排序查询函数，绝不分裂。删除分卷时默认将其下未删章节移至顶层未分卷组尾部（并递增 `toc_version`），不连带误删章节。
4. **`chapters`（章节主表，只存元数据与指针，不存正文）**：
   - `id`（不可变正整数 `AUTOINCREMENT` 主键，URL 锚点 `/novels/:workId/chapters/:chapterId`）、`work_id`、`volume_id`（可空，必须同属 `work_id` 且未软删）、`sort_order`、`kind`（`chapter` | `prologue` | `epilogue` | `interlude` | `notice`）；
   - `title`（已发布时为当前发布修订标题，未发布时取草稿标题）、`status`（`draft` | `published` | `hidden`）；
   - **区分两个修订指针（消除撤回后的语义歧义）**：
     - `published_revision_id`：**当前对外公开展示的修订**；严格满足不变量——`status === 'published'` 时**必非 `NULL`**，`status !== 'published'`（含撤回为草稿）时**必为 `NULL`**；
     - `latest_revision_id`：**该章历史上最近一次已冻结的修订**（撤回为草稿时保持不变，作为后续恢复发布或再次改稿时的段评对齐基准）；
   - `revision_count`、`word_count`（`published_revision_id` 的字数，未发布时为 0）、`published_at`（首次发布时间，撤回后重发保持原值不刷榜）、`last_revised_at`、`created_at`、`updated_at`、`deleted_at`。
   - **作品可见性与章节发布态独立建模**：在 `draft` 作品下发布章节（或批量导入选择“已发布”）只改变章节自身的 `status = 'published'`，**绝不隐式把 `works.visibility` 从 `draft` 改为 `public`**；读者可见性始终由 `works.visibility` 与 `chapters.status` 共同判定。
5. **`chapter_drafts`（可变草稿工作区表，带独立并发版本）**：
   - `chapter_id`（主键，1 对 1 对应 `chapters`）、`draft_version`（正整数，每次成功保存/发布同步/回滚覆盖都严格 +1）、`title`、`content_md`（正文源文本）、`author_note`（作者的话，0–2,000 码点，不计字数）、`base_revision_id`（该草稿最初基于哪次发布修订编辑，仅作前端提示）、`updated_at`；
   - **乐观并发保护与幂等发布**：
     - 保存草稿 `PUT /chapters/:id/draft` 必须携带 `expectedDraftVersion`（或标准 `If-Match`），服务端在写事务中校验匹配后原子写入并递增 `draft_version`；不匹配时回 409 `draft_conflict` 并返回最新 `draft_version` 与时间戳，前端保留本地输入交作者决定覆盖或刷新，彻底消除双标签页静默互相覆盖；
     - 发布 `POST /chapters/:id/publish` 必须显式指定 `expectedDraftVersion`（确保“所见即所发”，冻结的正是作者确认的那一版草稿，不被后台自动保存偷换）以及可选 `idempotencyKey`（在 `chapter_publish_idempotency` 表按 `(chapter_id, idempotency_key)` 留存 24 小时成功结果，网络超时重试不重复生成新修订或二次迁移段评）。
6. **`chapter_revisions`（不可变发布修订表）**：
   - `id`、`chapter_id`、`version_no`（章内从 1 递增，`(chapter_id, version_no)` 唯一）、`title`、`content_md`（原始 Markdown，仅作者可见）、`author_note`、`content_sha256`、`word_count`、`edit_summary`（0–200 码点）、`source_kind`（`manual` | `import` | `rollback`）、`migration_mode`（`auto` | `reset`）、`rollback_of_revision_id`（回滚时记录目标修订 ID）、`sanitizer_version`（本次渲染所用净化器版本号，见 4.9 节可重建缓存）、`created_by_user_id`、`created_at`；
   - **不可变不变量**：正文源文本 `content_md`、标题、字数与 `paragraph_key` 分配写入后永不修改。回滚到旧版本 `v_k` 时新建一条 `v_(n+1)`（`source_kind = 'rollback'`），历史版本线单调递增。
   - **撤回与回滚对草稿的明确规则**：
     - **撤回为草稿（Unpublish）**：只把 `chapters.status` 置为 `draft`、`published_revision_id` 置为 `NULL`（保留 `latest_revision_id`），**不覆盖作者当前的 `chapter_drafts`**；
     - **一键回滚（Rollback）**：默认要求显式传 `expectedDraftVersion` 与 `overwriteDraft: true`（或若草稿有未发布修改则提示作者确认后同步覆写草稿并递增 `draft_version`），避免回滚公开版后草稿栏仍留着旧错稿误导作者。
7. **`chapter_revision_blocks`（修订可评论块表）**：
   - `revision_id`、`block_index`（0 起递增）、`paragraph_key`（章内稳定短标识，如 `p_<8位随机base36>`，绝不复用给无关段落）、`block_kind`（`paragraph` | `blockquote` | `list_item` | `callout` | `bilingual` | `heading` | `non_commentable`）、`commentable`（布尔）、`text_hash`（归一化纯文本 SHA-256）、`plain_text`、`rendered_html`（服务端净化后的安全 HTML 片段，可按 `sanitizer_version` 离线/按需重建，重建过程绝不改变 `block_index`、`paragraph_key` 与 `plain_text`）。

### 4.5 章节稳定身份、调序与发错章补救

1. **URL 与外部引用稳定**：阅读路径固定为 `/novels/:workId/chapters/:chapterId`，改书名、改章名、换卷、调顺序均不改变既有 URL 与评论归属。
2. **带并发版本保护的调序与跨卷移动**：
   - `PUT /api/novels/v1/works/:workId/volumes/order`：携带 `expectedTocVersion` 与全量有效 `volumeIds[]`；
   - `PUT /api/novels/v1/works/:workId/chapters/order`：携带 `expectedTocVersion` 与 `{ ungrouped: chapterId[], volumes: [{ volumeId, chapterIds[] }] }`，在单事务中校验 `toc_version`、校验集合与作品当前未删卷/章严格一一对应（拒绝跨作品 ID）、重写 `volume_id` 与连续 `sort_order` 并递增 `toc_version`；
   - `POST /api/novels/v1/chapters/:id/move`：同样携带 `expectedTocVersion`，校验目标卷归属与位置，在单事务内调整并递增 `toc_version`。
3. **发错章的 3 种完整补救机制**：
   - **发错位置/分错卷**：直接拖动调序或跨卷移动，URL 与全部评论原样保留；
   - **多发/误发整章**：
     - **撤回为草稿（Unpublish）**：`status -> draft`、`published_revision_id -> NULL`（保留 `latest_revision_id` 与全部评论）；若后续恢复发布（重发原草稿或修改后发布），以 `latest_revision_id` 为基准执行迁移，未变段落的评论立即原样恢复可见；
     - **软删除章节**：标记 `deleted_at`，对外 404，保留审计与数据完整性；
   - **发错内容后原地重写**：草稿粘贴正确正文并重新发布时，提供复选框**「视为全新章节内容（不迁移旧段评）」**（`migrationMode = "reset"`），跳过文本匹配，将原所有 `attached` 段评干净转入 `detached` 历史区，不挂到无关新段落上。

### 4.6 绑定原修订的段评锚点与高置信迁移合同

**核心产品合同（比“强行把每条评论挂上去”更重要的是“绝不错挂”）**：

1. **段评的不可变出生证明**：每条段落顶层主评写入时，除记录 `current_paragraph_key` 与 `anchor_state`（`attached` | `detached`）外，永久冻结记录：
   - `origin_revision_id`（评论发表时读者实际看到的修订 ID）；
   - `origin_paragraph_key`（原修订里的段落键）；
   - `origin_text_hash`（原段落归一化文本哈希）；
   - `anchor_quote`（基于**已净化公开纯文本**截取的原句摘录，约 80 码点，绝不包含任何 `<comment>` 批注内容）。
   - 楼内回复不单独存锚点状态，始终严格沿用顶层主评的 `anchor_state` 与 `current_paragraph_key`。
2. **每次发布事务结束后的强不变量**：
   - 本章所有 `target_type = 'paragraph' AND parent_id IS NULL` 的评论，凡 `anchor_state = 'attached'`，其 `current_paragraph_key` **必须存在于新发布修订 $R_{\text{new}}$ 的 `commentable = 1` 块集合中**；其余一律一致处于 `anchor_state = 'detached'`。绝不允许出现“状态为 `attached` 却指向不存在或不可评块”的悬空评论。
3. **迁移模式与可验证合同（把相似度启发式留为内部可演进策略，公开合同聚焦可检验边界）**：
   - **比较基准 $R_{\text{base}}$**：取本次发布前章节的 `latest_revision_id`（首次发布无基准，所有新块生成新 `paragraph_key`）。
   - **`migrationMode === "reset"`**：$R_{\text{new}}$ 全部块分配全新 `paragraph_key`；本章所有原 `attached` 段评统一转为 `detached`。
   - **回滚（`source_kind === "rollback"` 恢复至目标修订 $R_{\text{target}}$）**：
     - $R_{\text{new}}$ 沿用 $R_{\text{target}}$ 的块结构与 `paragraph_key`；
     - 首先，凡现有 `attached` 段评其 `current_paragraph_key` 不在 $R_{\text{new}}$ 可评块集合中（例如发错章或后续改稿新增段落上产生的评论），一律转为 `detached`；
     - 其次，扫描本章所有 `detached` 段评：仅当该评论的 `origin_paragraph_key` 出现在 $R_{\text{new}}$ 可评块集合中，**且该块在 $R_{\text{new}}$ 中的 `text_hash === origin_text_hash`（可证明与读者当初评论的是同一句文字，避免中间版本改写复用同一 key 造成错挂）** 时，自动重挂回 `attached` 并置 `current_paragraph_key = origin_paragraph_key`。
   - **常规改稿（`migrationMode === "auto"`）**：
     - **阶段 1 — 唯一精确文本与上下文锚定（高置信核心）**：对归一化纯文本哈希在旧/新可评块序列上做保序精确匹配；对于**同章内出现多次的完全相同短段**（例如连续或临近的多个“嗯。”）且增删导致存在多个等长 LCS 歧义时，结合前后紧邻唯一锚点与局部上下文判断——**无法唯一确认对应关系时，不凭任意平局规则强行归位，明确判为证据不足而脱离至历史区**（宁可脱离、绝不错挂）；
     - **阶段 2 — 局部窗口内小改与拆合（受保序约束与单章复杂度封顶）**：在相邻高置信锚点切出的局部窗口内，当窗口规模在有界上限内（如 `oldGap.length * newGap.length <= 2500`，超出则说明整段大改直接跳过模糊匹配转入脱离，彻底防止 $O(N^2)$ 卡死事件循环），采用严格保序的动态规划或受序约束匹配处理小幅润色（1 对 1）与单次清晰拆/合段（并优先检查拆合与 1 对 1 的整体最优得分，防止低质量 1 对 1 抢占拆段）；所有计算在**进入 SQLite 写事务之前**完成，事务内只做版本核对与结果落库；
     - **阶段 3 — 脱离兜底**：未匹配旧块名下的 `attached` 段评全部转 `detached`，未匹配新块生成全新 `paragraph_key`。
   - **注意**：具体字符 n-gram 阈值与局部打分系数属于可替换实现细节，在 Spec 阶段只固化上述可观察黑盒合同（精确未改段保留、大改/歧义段宁脱不错挂、重锚不变量、`reset` 全脱、回滚按 `origin_text_hash` 安全归位）。

### 4.7 统一三类评论底座、权限与 `unlisted` 访问控制

第一版即实现**作品评论、章节评论、段落评论**三类互动，统一落在 `comments` 表与同一套访问判定和治理管道中：

1. **所有读取入口共用的访问判定规则（补齐 `unlisted` 访问边界）**：
   - 作品详情、目录、章节正文、封面 Blob、段评计数、三类评论列表、发评论、OG 元信息注入，全部调用同一函数 `authorizeWorkRead(work, chapter?, actor, accessGrant)`：
     - `public` 作品：作品元数据与封面公开可读；章节内容与章节/段落评论还必须要求 `chapter.status === 'published' AND chapter.deleted_at IS NULL`；
     - `draft` 作品或草稿/撤回/软删章节：仅作者本人可预览（封面与元信息亦同），其余主体一律 404；
     - `removed` 作品：对外一律 404（含封面与 OG），仅作者可见下架提示、管理员可见治理详情；
     - **`unlisted` 作品（采用“一次性入口兑换短期凭据”模型，彻底解决令牌进日志与 Referer 泄露）**：
       - 作者拿到的分享链接固定为单一路径形式 `/novels/:workId?key=<token>`（现有 `site.ts` 日志天然剥离查询串，确保 `token` 绝不进入应用请求日志；Nginx 对 `novels` 同样关闭访问日志）；
       - 访客打开 `/novels/:workId?key=<token>` 时，服务端校验 `token` 与作品当前的 `unlisted_token_hash` 匹配，种下一枚作用域绑定该作品与 `unlisted_token_version` 的签名 `HttpOnly; Secure; SameSite=Lax; Path=/` 短期访问 Cookie（例如 24 小时，最多携带若干最近访问的 unlisted 作品票据），并以 `303 See Other` + `Cache-Control: no-store` + `Referrer-Policy: no-referrer` 重定向至**不含 `?key=` 的干净地址 `/novels/:workId`**；
       - 后续该作品的目录、章节正文、封面 Blob、段评计数、评论列表以及登录往返（OIDC 登录期间保留此票据 Cookie）全部自动凭此 Cookie 放行，API URL 与浏览器地址栏均不再暴露 `?key=`；
       - 作者一旦重置分享令牌（`unlisted_token_version + 1`）或把作品切回 `draft` / 管理员下架，所有旧票据立即失效，且所有非 `public` 资源的响应一律带 `Cache-Control: private, no-store`，封面不因公开缓存策略或仅凭内容哈希绕过权限。
2. **评论目标、层次与提交校验**：
   - `target_type`：`work` | `chapter` | `paragraph`；
   - **严格两层扁平结构**：顶层主评（`parent_id IS NULL`）+ 楼内回复（`parent_id = 顶层主评 ID`，可带 `reply_to_comment_id` 与 `reply_to_user_id`）；服务端强校验回复必须与顶层主评属于同一 `work_id`、`chapter_id`、`target_type`，且目标顶层主评未被删除/隐藏/移除、作品 `comments_enabled === true`；
   - **发段评绑定修订版本**：提交段落评论请求必须携带读者当前阅读的 `revisionId` 与 `paragraphKey`；服务端在写事务内校验该 `revisionId` 仍是章节当前的 `published_revision_id` 且 `paragraphKey` 为该修订的 `commentable = 1` 块——若恰逢作者刚改稿导致修订已过期，明确回 409 `revision_outdated` 提示前端刷新章节，防止评论落到刚被改掉的错位锚点上；
   - **纯文本正文**：1–2,000 码点（渲染为纯文本，不解析任何 HTML）。
3. **分离三类删除/隐藏状态位（解决管理员恢复误掀作者隐藏或评论者自删的冲突）**：
   - 不再用单一互斥的 `state` 枚举，而是拆分为三个独立状态字段：
     - `deleted_by_author_at`（评论者自删时刻，一经自删**不可被作者或管理员恢复**）；
     - `hidden_by_work_author_at`（作品作者隐藏时刻，仅作品作者可隐藏/取消隐藏）；
     - `removed_by_admin_at`（管理员移除时刻，仅管理员可移除/恢复，每次记录审计）；
   - **统一可见性函数** `isCommentVisible(row)`：`deleted_by_author_at IS NULL AND hidden_by_work_author_at IS NULL AND removed_by_admin_at IS NULL`；
   - **展示与占位规则**：
     - 顶层主评若不可见但底下存在至少一条 `isCommentVisible` 的楼内回复：返回脱敏占位（不返正文与编辑/原因敏感信息，只标明状态类型如 `deleted`/`hidden`/`removed`），保持楼内回复不断裂；若无可见回复则直接过滤；
     - 楼内回复若不可见则直接过滤；
   - **统一计数口径（气泡、列表、历史区共用同一查询条件）**：
     - `GET /api/novels/v1/chapters/:id/paragraph-counts` 返回的 `counts[paragraph_key]` 与 `detachedCount` 严格统计**可见评论总数**（该段/历史区下 `isCommentVisible = true` 的顶层主评 + 所属该主评的 `isCommentVisible = true` 的楼内回复），**不计入脱敏占位与任何已删/隐藏/移除的评论**；如此确保气泡数字 > 0 时点开必然存在可见内容，不会出现“显示 1 条点开是空的”割裂。
4. **可见性与权限矩阵**：

| 场景 | 游客（未登录） | 普通登录用户 | 作品作者 | 站点管理员 |
|---|---|---|---|---|
| `public` 作品 / 已发布章 | 可读正文、封面与三类可见评论 | 可读；可发评论、自删评论 | 另可置顶主评、隐藏/取消隐藏评论、开关评论 | 另可全局移除/恢复评论（记审计，不逆转自删与作者隐藏） |
| `unlisted`（持有效分享票据） | 可读正文、封面与三类可见评论 | 可读；**允许发评论**（支持内测 Beta 逐段挑刺） | 同上；转 `public` 前可自行隐藏/清理内测评论 | 同上 |
| `draft` 作品或草稿/撤回章 | 404 | 404 | 可预览；不可新建评论 | 仅管理元数据可见 |
| `removed`（已下架） | 404 | 404 | 可见下架状态与原因；不可新建评论 | 可查看并恢复（记审计） |

5. **双维限流与 CSRF 防护**：
   - IP 维度直接复用 `@notnotype/nb-site-rate-limit`（传入规范 `clientAddress`）；
   - 登录账号维度在 `nb-site-novels` 内建独立的有界内存窗口计数器（按整数 `userId` 键，绝不把 `userId` 传给只接受 IP 字面量的 `nb-site-rate-limit`）；
   - 两个维度分别校验（防单账号换 IP 刷屏，也防同出口 IP 批量换号刷屏），超限回 429 `rate_limited` 与 `Retry-After`；
   - 所有状态变更接口强制校验同源 `Origin`。

### 4.8 统一上传与导入管线（M1 落地，带完整暂存生命周期与资源预算）

所有内容写入统一收口到同一套服务端业务函数，第一版（M1）交付在线写作与 `.txt`/`.md` 两步导入：

1. **通道 1（第一版）：在线逐章写作与改稿**
   - 创建空白章节 → 携带 `expectedDraftVersion` 自动保存/手动保存至 `chapter_drafts` → 携带 `expectedDraftVersion` (+ `idempotencyKey`) 发布/更新发布至 `chapter_revisions`；
   - 前端实时显示字数（经 `@notnotype/nb-markdown-core` 与后端、桌面端同口径）。
2. **通道 2（第一版）：`.txt` / `.md` 上传解析与预览确认导入**
   - **资源与并发闸门（读取请求体之前先拿名额）**：
     - 全站同时在途解码/解析的导入请求上限（例如 2 个并发槽），超限立即回 429/503，防止并发读满 `768m` 容器内存或打爆单核 CPU；
     - 同步检查用户级与全站暂存容量配额（每用户最多 3 个活跃暂存会话、全站暂存磁盘上限 **128 MB**），接收流按实际写入字节实时累加，超过单次请求上限（15 MB）或剩余暂存配额立即中止读流并删除残余文件，回 413 `payload_too_large`；
     - **显式停止信号传递**：`nb-site-server` 在 `ModuleContext` 中向模块暴露停止信号（或在排空前触发 `onStopRequested`），收到停止信号时立即中止在途大文件上传读取，无需等到排空结束后 `close()` 才释放。
   - **第一步 `POST /api/novels/v1/works/:workId/imports/preview`**（`multipart/form-data`，支持单文件或最多 500 个 `.txt`/`.md` 文件）：
     - **编码探测**：先查 UTF-8 / UTF-16LE / UTF-16BE BOM；无 BOM 时先用 `TextDecoder("utf-8", {fatal: true})` 严格解码，失败则回退 `gb18030`（带非替换字符告警标记：若解码出现异常替换字符 `U+FFFD` 则在预览响应显式标出 `encodingWarning` 让作者核对，不静默存乱码）；统一换行符为 LF；
     - **模式与无静默丢弃原则**：
       - **多文件模式**：每文件一章，按 `workspace.folder-kinds` 完整中文自然排序规则排序（标题相同时按原文件名字典序稳定破平局），标题优先取 `.md` 首个 H1（记录是否把 H1 剥离作标题）或去扩展名文件名；
       - **单文件 `.txt` 自动拆章模式**（支持 `splitMode: "auto" | "single"`）：参考 `packages/nb-story/src/ingest/text.ts` 的反误判规则（如排除“第三回合”“第一节课”、句末标点不作标题、支持“第一卷 xxx 第一章 xxx”同行解析、最长 40 字标题），**绝不静默丢弃章前文本**——首个章标题之前的非空文本自动归入明确标出的「序言/前言（章前文本）」预览项，空章标出警告但由作者勾选保留、合并或剔除；
     - **暂存状态机**：`import_sessions` 严格按状态机流转：`receiving` → `ready` → `committing` → `committed`（或 `aborted`/`expired`）。先落暂存文件 `<dataDir>/novels/staging/<importId>.json` 后原子写 `ready`；定时任务与启动扫描只清理已过 TTL（30 分钟）且不处于 `committing` 的会话，绝不误删正在提交的文件；服务启动时清理一切残留的 `receiving`/孤儿文件；暂存目录不进入 `backup`；
     - 响应返回 `importId`、探测编码与告警、分卷/章节目录摘要（临时项 id、来源文件/行范围、标题、字数、前 120 字摘录、告警标签），另提供按需单章全文预览接口 `GET /api/novels/v1/works/:workId/imports/:importId/items/:itemId`（方便作者在合并/剔除前核对整章内容，无需首屏打回十几 MB 全文）。
   - **第二步 `POST /api/novels/v1/works/:workId/imports/:importId/commit`**：
     - 携带 `expectedTocVersion`、`idempotencyKey` 与作者确认后的操作列表（改名、剔除、与上一章合并、调序、目标分卷、导入后状态 `draft` | `published`）；
     - 服务端原子将 `import_sessions.state` 从 `ready` 切换为 `committing`（防重复提交竞态；若已 `committed` 且 `idempotencyKey` 相同则直接重放成功结果）；
     - 合并后重新校验每章是否超出单章上限（100,000 码点）以及作品总章数上限；
     - **事务外预计算 + 分批有界写事务（保护同进程事件循环）**：
       - 若导入选择 `draft`：单事务或分批写入草稿；
       - 若导入选择直接 `published`：单次提交的直接发布上限设为有界值（例如单次导入直接发布至多 **200 章**，超过 200 章的大全本导入固定先落为 `draft` 再由工作台分批发布，避免一次同步解析与写入 2,000 章锁死单核事件循环拖垮同进程 `account` 服务）；全部 Markdown 净化与块生成都在写事务**之外**分片让出事件循环（`await yieldToEventLoop()`）计算完毕，写事务内只做版本核对与有界 `INSERT`，完成后置 `committed` 并删除暂存文件。
3. **未来通道预留（不在第一版建死字段）**：
   - **通道 3（未来 V1.1）：NeuroBook `.zip` 包导入**：届时在明确本地 `binder.xml` 嵌套 `<group>` 究竟采用“有提示扁平化”还是扩展分卷树模型、以及如何赋予稳定卷标识后，再通过新增迁移添加所需可空映射列；
   - **通道 4（未来）：NeuroBook 客户端一键直推**：待桌面端设备码/OAuth 流程与同步冲突合同定稿后，再新增 `source_project_id` / `source_chapter_key` 映射列并复用同一套发布修订与段评迁移管道。

### 4.9 共享 NeuroBook 方言词法与可重建的安全发布净化

为了既保证桌面端与小说站对批注剥离、方言识别与字数口径**只有一份真相源**，又严格维持 `nb-site-server` 的零前端依赖白名单，同时确保未来修正 XSS 规则后历史章节也能无痛升级渲染结果：

1. **抽出零前端依赖的 `@notnotype/nb-markdown-core`**：
   - 核查代码可见 `@notnotype/nb-markdown/marked` 已是纯 TS 入口（`nb-canon` 已在后端消费），`word-count.ts` 也仅依赖方言常量与 `entities`；
   - 将纯 TS 的 Markdown 词法（`marked` + `marked-cjk-friendly`）、方言/批注标签识别与写作字数统计抽到零 Vue/Tiptap 依赖的 `@notnotype/nb-markdown-core`，由 `nb-markdown`、`nb-canon`、`nb-site-novels` 与 `nb-site-novels-web` 共同依赖（具体抽包可作为独立前置 Task 完成；若第一版暂缓抽包，则明确标注小说站字数以“净化后公开可见文本”为准而不承诺与桌面端严格一致——**本提案推荐前置抽出轻量 `@notnotype/nb-markdown-core`，从根上消除双份实现分叉**）。
2. **单一安全净化管线（所有派生输出同源生成）**：
   - 发布时从 `content_md` 先经过统一 AST/Token 净化管线，生成一份**仅含公开安全内容的结构化块树**，再由这同一份安全结构同时派生：
     - `rendered_html`（阅读页渲染）；
     - `plain_text`（段评对齐与 `anchor_quote` 截取来源）；
     - `word_count`（对外展示字数）与作品/章节公开摘录；
   - 如此彻底杜绝“正文净化掉了批注，但摘录或 `anchor_quote` 却从原稿截取而泄露批注”的旁路；作者专属草稿/修订编辑接口与公开阅读接口严格分离响应契约，公开接口永不返回 `content_md`。
3. **隐私防泄漏与白名单重建规则（禁止放行未知原始属性）**：
   - 剥离文件头 YAML frontmatter；
   - 剥离 `<comment ...>正文</comment>` 与旧写法 `<inline-comment ...>正文</inline-comment>`（含块级、行内、嵌套与 HTML 实体编码场景）：保留被批注正文，彻底丢弃 `body` 批注意见；**失败关闭原则**：若遇到疑似畸形/未闭合的 `<comment` / `<inline-comment` 标签导致无法可靠区分正文与批注，**不把它当普通 HTML 转义后公开发布**，而是在发布校验阶段明确报错提示作者修正，防止作者批注意外曝光；
   - **严格白名单重建 HTML（不透传原标签原属性）**：只允许由净化器重建明确列出的安全标签与类型化属性（CommonMark/GFM 基础元素、`<br>`、`<ruby>`/`<rt>`、`<mark>`、`<sup>`/`<sub>`、经严格枚举校验的 `<div data-nb-block="bilingual|callout|align">` 与 `data-align="center|right|justify"`、受限于固定安全色值字面量校验的文本色类/样式），所有未列在白名单的标签（含 `<html>...</html>` 可渲染块）一律转义为纯文本；链接 `href` 经 URL 解析规范化后仅允许 `http:`、`https:`、`mailto:`，强制追加 `rel="noopener noreferrer ugc"`；第一版外部图片不输出 `<img>`（降级为纯文本链接/说明，防止读者 IP 泄露给第三方图床）；
   - **`rendered_html` 可重建不变量**：每条 `chapter_revisions` 记录 `sanitizer_version`；`rendered_html` 视为基于不可变 `content_md` 与固定 `paragraph_key` 产出的可重建缓存产物。未来若修复净化器安全漏洞或升级方言渲染，可通过管理命令/迁移任务按 `sanitizer_version` 重新生成受影响修订的 `rendered_html`（严格保留原 `block_index` 与 `paragraph_key`），历史章节立即生效。

### 4.10 存储分层、可独立还原的备份、容器与反向代理运维

1. **单机容量预算与存储分层（正视 1 核 2 GB / 7.6 GB 现实约束）**：
   - **明确生产容量护栏**：现有机型 1 核 / 2 GB 内存、剩余 ~7.6 GB 根分区，生产中 `novels.db` + 7 份全量备份意味着每 100 MB 活跃数据库将占用约 **800 MB** 备份空间（实测容量边界必须在上线前写入运维手册与监控告警）。因此第一版配置显式站点级/用户级配额保护（例如默认单账号作品数/总字数与全站磁盘可用空间水位保护：数据目录所在分区剩余空间低于安全阈值如 1 GB 时，拒绝新上传与导入并打告警日志，绝不把宿主机根分区写爆影响同机 `account` 与 Nginx）；待业务增长至数百 MB 级数据量时，通过扩容 VPS 磁盘或挂载对象存储/独立数据卷平滑过渡。
   - **封面二进制与安全校验**：封面 PNG/JPEG/WebP（单张 ≤ 5 MB）不存 SQLite BLOB，经 `BlobStore` 写入 `<NB_SITE_DATA_DIR>/blobs/novels/<前两位>/<sha256>`。服务端不只查魔数，还须校验图片容器头部结构与最大分辨率/像素上限（例如 ≤ 4096×4096，拒绝解压炸弹与 SVG/多义文件），响应强制附带准确 `Content-Type`、`X-Content-Type-Options: nosniff`、`Content-Security-Policy: default-src 'none'; sandbox`、`Cross-Origin-Resource-Policy: same-origin`，并经 4.7 节统一权限判定后分发（非 `public` 封面一律 `Cache-Control: private, no-store`）。
   - **可独立还原的备份与快照引用感知 GC（替代脆弱的“固定 14 天延迟 GC”）**：
     - `nb-site backup` 启用 `novels` 时：
       1. 严格按顺序先拷贝 `novels.db`（via `VACUUM INTO`，经 `prepareBackupCopy` 清空 `import_sessions` 与过期 OIDC state），最后拷贝 `identity.db`（确保快照内账号 ID 不落后于作品引用，见 4.1 节）；
       2. 为本次快照在快照目录内生成一份 `novels.blobs.json` 清单（记录该份 `novels.db` 快照引用的全部 `sha256` 对象哈希），并在同磁盘共享的去重备份对象池 `<NB_SITE_DATA_DIR>/backups/_blobs/<前两位>/<sha256>` 中使用硬链接（跨文件系统时退回复制）保留这些不可变对象，最后校验快照清单中的对象全部存在后才原子 `rename` 发布本次快照目录；
       3. 备份目录仍保持 0 倍额外正文/封面冗余（硬链接不占双份空间），但**任意一份留存的快照都严格自包含、可独立校验并完整还原到空数据目录**，不再受 `NB_SITE_BACKUP_KEEP` 调大或 cron 漏跑天数的脆弱假设影响；
       4. 在线 `blobs/novels/` 的 GC 与备份池 `backups/_blobs/` 的 GC 各自按实际引用回收：备份 `prune` 删掉过期快照后，清理不再被任何现存快照清单引用的 `_blobs` 硬链接；在线 `purge` 在未引用宽限期后清理 `blobs/novels/` 中的未引用文件（因备份池已有硬链接保护，在线删除绝不影响历史快照）。
     - 未来需要异地容灾时，直接把快照目录与 `_blobs` 同步至异地对象存储（如 S3/R2 或 restic 仓库），`BlobStore` 接口保持不变。
2. **容器、Nginx 虚拟主机、证书与回滚闭环**：
   - `compose.yml`：启用 `novels` 模块时，按 `nb-site-server/AGENTS.md` 公式（10 秒 + 2 秒 × (4 + 1) + 1 秒），`stop_grace_period` 调至 `21s`；
   - **Nginx 完整交付清单（与回滚配对）**：
     - DNS 新增 `novels.neurobook.net` 记录；80 端口配置 ACME 挑战与 HTTPS 跳转，acme.sh 独立签发并自动续期第三张证书；
     - `stream-map.conf` 将 `novels.neurobook.net` 映射至 `127.0.0.1:31444`；
     - 新增独立虚拟主机配置 `novels.conf`（不与 `account` 共用默认 `server_name` 兜底，严格核对 `Host` 与 SNI，外部禁止访问 `/health/*`、内部运维端口与非小说前缀），沿用 `access_log off`、错误日志 3 天轮转、HSTS；
     - 上传路由精准 `location` 配置：`location ~ ^/api/novels/v1/works/[0-9]+/cover$` 设 `client_max_body_size 6m`，`location ~ ^/api/novels/v1/works/[0-9]+/imports/preview$` 设 `client_max_body_size 16m` 与匹配的代理超时/缓冲配置，**显式继承**全部代理来源头（`X-Forwarded-For`、`X-Forwarded-Proto`、`Host`），避免 Nginx `location` 块重写 `proxy_set_header` 丢头；
     - **回滚防护**：若需换回尚未支持 `novels` Surface 的旧版镜像，必须先在 Nginx 关闭或返回 503 维护页给 `novels.neurobook.net` 虚拟主机，防止小说域名流量落入旧镜像的默认账号站 SPA。
3. **镜像构建、法律条款配对与相邻版本兼容**：
   - `packages/nb-site-server/image/build.ts` 增加构建 `nb-site-novels-web` 到 `dist/image/novels-web/`，镜像内设 `NB_SITE_NOVELS_WEB_DIR=/app/novels-web`；镜像 `smoke.ts` 扩展验证 `account`、`telemetry`、`novels` 三个正式 Host 的正反向路由隔离；
   - **法律条款版本与回滚配对**：上线小说站前更新 `nb-site-web` 的服务条款与隐私政策（补充用户原创声明、公开作品/评论托管展示、违规下架规则，以及账号注销时公开作品/历史评论/备份/作者投影的明确处置与留存政策，不承诺超出备份轮换周期的即时全盘抹除）；`nb-site-server` 启动或构建时校验法律正文构建版本与 `NB_SITE_IDENTITY_TERMS_VERSION` 一致，防止回滚旧镜像出现“提交新版版本号却展示旧版法律正文”的错配；
   - 相邻版本兼容性测试（`adjacent-version.test.ts`）按版本能力显式声明待测矩阵，验证旧镜像无小说配置平滑升级、启用小说后回退停用、以及再升级恢复的完整运维路径。

### 4.11 前端信息架构、轻量 SEO/OG 与安全头

`packages/nb-site-novels-web` 作为独立前端包（复用 `@notnotype/nb-ui` 与 NeuroBook 纸张/墨色视觉体系），第一版核心页面为 5 组，开工实现前先按仓库 `design-review` 流程出静态稿与评审板由开发者拍板外观与交互：

1. **书库首页（`/`）**：顶部品牌导航（含返回 `neurobook.net` 官网、登录/用户菜单、创作中心入口）、最近更新公开作品流（书卡展示封面/自动排版封面、书名、作者、简介、字数、连载状态、AI 标注）、按连载状态与简单关键词筛选。
2. **作品详情页（`/novels/:workId`）**：作品头区（封面、书名、作者、字数、状态、标签、创作方式标注、简介、“开始阅读”按钮）、分卷与章节目录、**作品评论区**（两层回复、作者置顶/隐藏）。
3. **沉浸阅读页（`/novels/:workId/chapters/:chapterId`）**：极简阅读画布（字号/行距/页宽/明暗主题调节、目录抽屉、上下章快捷翻页与键盘导航、浏览器本地阅读进度记住）、**段尾段评气泡计数 + 侧边/底部段评抽屉**（点击段落展开该段评论与回复，展示“原句摘录”）、章节末尾作者的话 + **章节评论区**（含折叠的「已修改段落的历史评论」区）。
4. **创作工作台（`/studio`、`/studio/works/:workId`、`/studio/chapters/:chapterId`）**：我的作品列表、新建/编辑作品信息与封面上传（含 `unlisted` 分享链接生成与重置）、目录编排（建卷、章节调序/换卷、撤回/软删）、**`.txt`/`.md` 批量与拆章导入向导（上传 → 预览校准改名/单章全文查看/合并/剔除 → 确认导入）**、章节在线编辑器（带并发版本冲突提示的草稿保存、发布/更新发布弹窗含“改稿备注”与“发错章不迁移段评”选项、版本历史列表与一键回滚）。
5. **最小管理视图（`/moderation`，仅管理员可见）**：按作品/评论检索与处置列表（下架/恢复作品、移除/恢复评论、查看不可变处置审计日志；不含未纳入首版的举报工单队列）。

**轻量 SEO/OG 注入与统一安全头合同**：

- `novels` Surface 对 `GET` 与 `HEAD` 请求 `/novels/:workId` 及 `/novels/:workId/chapters/:chapterId` 的浏览器 HTML 导航（按 `Accept` 含 `text/html` 分流，响应必须带 `Vary: Accept`）：
  - 调用 4.7 节同一访问判定函数：
    - 仅当目标作品为 `public` 且（若是章节路径）该章节归属该作品、`status === 'published'` 且未软删时，才将按插入上下文严格转义（文本节点 / 双引号属性 / URL 分别转义）的 `<title>`、`<meta name="description">`、`<meta property="og:title|description|image|type">` 与 `<link rel="canonical">`（始终基于配置的公网 `NB_SITE_NOVELS_URL`，绝不带 `?key=` 或请求 `Host`）注入 `index.html` 模板；
    - 对于 `draft` / `unlisted` / `removed` 或公开作品下的草稿/撤回/错配章节：绝不注入任何书名、章名或简介，返回通用占位元信息 + `<meta name="robots" content="noindex, nofollow">` + `Cache-Control: private, no-store`（不存在或无权限的静态导航由前端展示 404/权限页，或按合同返回 404 HTML）；
  - **统一安全头**：模块自行生成的动态 HTML 页面（含 OG 注入页与登录错误页）必须经与静态前端处理器**同一套安全头中间件**（CSP、HSTS、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy`），不遗漏任何自定义路由；定制 HTML 响应不设永久缓存（公开页可用短缓存或 `no-cache`，仅带内容哈希的 `/assets/*` 设长期不可变缓存）；
- 提供 `/robots.txt` 与动态 `/sitemap.xml`（仅列 `public` 作品与其中已发布章，带合理缓存与条数分页）。

### 4.12 备选方案与取舍

1. **段落评论锚点与迁移策略**：
   - *备选 A：直接用段落下标（`index = 0, 1, 2`）绑评论*。章首增删一段即整章错位；放弃。
   - *备选 B：正文里嵌 HTML 锚点注释（`<!-- p:abc -->`）*。破坏纯文本/Markdown 可读性且粘贴易丢；放弃。
   - *选择：每条段评永久绑定原修订 `origin_revision_id` + `origin_text_hash` + 稳定 `paragraph_key`，高置信迁移、证据不足宁可脱离至历史区绝不错挂*。把具体相似度启发式留为内部可演进实现，不锁死在公开合同里。
2. **管理员权限与撤权同步方案**：
   - *备选 A：给 `site.oauth-provider` 加 refresh token 并扩展 `/userinfo` 返回 `role`*。改动面大，既容易向第三方暴露内部角色，且已有探针表明库默认刷新令牌不随封禁/改密自动失效；放弃。
   - *备选 B：仅按 `userId` 查 `active/banned` + 借用 `skipConsent` 当权限开关*。无法承接重置密码、结束全部会话、条款升版等撤权事件，且把交互开关错当成跨账号查询授权；已在审查后放弃。
   - *选择：新增与 `skipConsent` 独立的一方能力开关，由账号模块颁发绑定该次授权的 `grantId`，小说站经 `POST /api/identity/v1/oauth/first-party/session-check` 复核授权有效性、账号状态与最新条款*。
3. **Markdown 方言词法与字数共享**：
   - *备选 A：在 `nb-site-novels` 里另写一套独立解析与字数代码*。会导致批注剥离与字数口径和桌面端分叉，后续抽包还可能改变已发布作品的用户可见字数；已在审查后放弃。
   - *备选 B：后端直接依赖 `@notnotype/nb-markdown`*。其清单携带 `@notnotype/nb-ui` 与 `@tiptap/*`，违反 `nb-site-server` 依赖白名单；放弃。
   - *选择：前置抽出零前端依赖的轻量 `@notnotype/nb-markdown-core`，共享方言词法、批注解析与写作字数；`nb-site-novels` 在其上维护独立的发布安全白名单净化器，且 `rendered_html` 支持按 `sanitizer_version` 重建*。
4. **备份与封面 Blob 一致性**：
   - *备选：只对 `novels.db` 做 `VACUUM INTO`，靠固定 14 天延迟 GC 兜底封面*。`NB_SITE_BACKUP_KEEP` 按份数保留不按天数，漏跑或调大份数即破坏恢复，且备份目录无法独立还原到空目录；已在审查后放弃。
   - *选择：备份顺序锁定为业务库先于 `identity.db`，同时为每份快照写入 `novels.blobs.json` 清单并用同盘硬链接对象池 `backups/_blobs/` 保护引用，实现零额外空间倍率下的可独立校验还原*。
5. **导入预览传输方式**：
   - *备选：无状态预览，确认时把十几 MB 全文再 JSON 发回服务端*。来回双传、前端内存重且易触碰超时；放弃。
   - *选择：有界并发闸门 + 状态机受控暂存会话（30 分钟 TTL、限额同步占位、按需单章预览、提交原子消费、不进备份）*。

## 五、影响

- **数据**：仅在启用 `NB_SITE_NOVELS_URL` 时，数据目录新增 `novels.db`（及 `-wal`、`-shm`）、`novels.lock`、`blobs/novels/`、`novels/staging/`（临时目录，不进备份）以及备份池 `backups/_blobs/`。既有 `identity.db`、`telemetry.db`、`feedback.db` 结构除 `nb-site-identity` 新增一方派生授权与能力标记迁移外不变。
- **接口**：
  - 新增 `novels.neurobook.net` 整套 `/api/novels/v1/*` 与 `/auth/*` 公开合同；
  - `nb-site-identity` 向后兼容地追加一方客户端能力字段 `first_party_session_introspect` 与 `POST /api/identity/v1/oauth/first-party/session-check` 端点（不改现有第三方 OIDC 端点与 `/userinfo` 响应）；
  - `nb-site-server` 扩展 `Surface`（新增按配置启用的 `novels`）与停止前通知钩子，未配 `NB_SITE_NOVELS_URL` 时行为、就绪项与备份清单与现行完全一致。
- **安全**：
  - 涉及外部上传（封面二进制与分辨率校验、15 MB 文本流式限额与并发闸门）、用户生成富文本（Markdown 方言白名单重建、批注失败关闭防泄漏）、`unlisted` 短期票据兑换（防令牌入日志与 Referer 泄露）、三类公开评论与独立三态删除模型、OIDC 派生会话撤权传播与双维限流；
  - 上线开放前须同步更新 `account.neurobook.net` 的服务条款、隐私政策与账号注销数据留存规则，并成对升级 `NB_SITE_IDENTITY_TERMS_VERSION`。
- **迁移、发布与回滚**：
  - `novels.db` 从 0001 起纯 SQL 向前迁移；`identity.db` 新增向前兼容的纯 SQL 迁移；
  - 升级前按既定流程用运行中的旧版本跑 `nb-site backup`；启用小说站时 `compose.yml` 的 `stop_grace_period` 调至 `21s`；DNS、acme.sh 证书与 Nginx `novels.conf` 同步交付；
  - 故障回滚至不支持 `novels` 的旧镜像前，先在 Nginx 关闭 `novels.neurobook.net` 虚拟主机，并确保法律条款版本与回滚镜像正文匹配；不影响 `account.neurobook.net` 与 `telemetry.neurobook.net` 正常运行。
- **仓库**：新增工作区包（`nb-markdown-core`、`nb-site-novels-contract`、`nb-site-novels`、`nb-site-novels-web`），更新 `nb-site-server` 依赖白名单、镜像构建与三 Host `smoke.ts`、`nb-site-contract-tests` 合同测试、`docs/modules/monorepo-boundaries.md` 与 [ADR 0059](../adr/0059-official-site-one-process-split-ready-modules.md) 决策 5 备注。

## 六、对 Spec 的预期改动

提案获批后，预计新建或修订以下 Spec（先写 `planned`；Spec 聚焦黑盒输入、状态、错误与可观察结果，不把内部启发式算法写死成合同）：

1. **新建 `docs/specs/site/novels.md`（capability: `site.novels`，owner: `nb-site-novels`）**：
   - 黑盒定义作品、分卷、章节、草稿并发版本与幂等发布、不可变修订与回滚、带 `toc_version` 的目录调序/换卷/发错章补救、`unlisted` 凭据兑换与全资源访问控制、`.txt`/`.md` 并发有界暂存预览/单章查看/确认导入与无静默丢弃规则、封面校验与分发、发布净化（含批注保密失败关闭与安全 HTML 可重建）、OIDC BFF 会话与撤权/条款复核、轻量 SEO/OG 注入与安全头、双维限流与错误码；
   - 配套黑盒验收场景：匿名/登录/作者/管理员四角色读与写、双标签页并发保存/调序冲突、导入中断与重放、撤权事件传播、`unlisted` 重置失效、重启与备份完整恢复。
2. **新建 `docs/specs/site/novels-comments.md`（capability: `site.novels-comments`，owner: `nb-site-novels`）**：
   - 黑盒定义作品/章节/段落三类统一评论模型、两层回复与目标一致性校验、发段评绑定修订防过期错挂、三态独立软删除与脱敏占位、可见计数口径（气泡/列表/历史区一致）、改稿段评迁移可观察不变量（精确未改段保留、歧义/大改宁脱不错挂、`reset` 全脱、回滚按原文本哈希安全归位、事务后无悬空 `attached` 评论）、作者与管理员治理审计、双维限流与黑盒验收场景。
3. **增量修订 `docs/specs/site/operations.md`（`site.operations`）**：
   - 新增按 `NB_SITE_NOVELS_URL` 显式启用的 `novels` Surface 与活动模块清单语义（未配时零影响）、`NB_SITE_NOVELS_WEB_DIR`、跨库备份顺序（业务库先于 `identity.db`）与快照 Blob 清单/硬链接池恢复验收、三 Host 路由隔离、停止前取消在途上传钩子与停止宽限更新。
4. **增量修订 `docs/specs/site/oauth-provider.md`（`site.oauth-provider`）与 [ADR 0059](../adr/0059-official-site-one-process-split-ready-modules.md)**：
   - 追加独立于 `skipConsent` 的一方客户端能力 `first_party_session_introspect`、一方派生授权 `grantId` 与 `POST /api/identity/v1/oauth/first-party/session-check` 的请求/响应、撤权矩阵、客户端停用/换密钥与同进程/跨进程等价验收；同步补充 ADR 0059 决策 5 的一方跨模块端点授权边界。
5. **上线前同步修订法律条款文档与校验**：更新 `nb-site-web` 服务条款与隐私政策（含 UGC、评论治理与注销留存规则），增加条款构建版本与运行版本一致性核对。

## 七、待定项

以下 3 处局部取舍请在审阅本提案定稿时一并拍板：

1. **未登录用户（游客）看评论的可见范围**：
   - **推荐**：`public` 作品下，游客**可看全部作品评论、章节评论与段落评论**（发评论时引导去登录）；`unlisted` 作品持有效分享票据时同样可读、登录后可评；正文、封面、计数与全部评论共用同一访问判定。
   - 备选：游客只能看正文，看评论也要登录。
2. **第一版评论是否允许评论者编辑已发评论？**
   - **推荐**：第一版**只支持评论者自删（且自删不可被作者或管理员的恢复操作逆转），不支持编辑**（避免处理“已编辑”标记与置顶后调包攻击）。
   - 备选：允许发表后 5 分钟内编辑一次。
3. **生产默认容量与导入硬上限（须在生产等价容器与代理压测验证后定终值，不未经实测直接上调）**：
   - **提案初始验收上界**：单章正文 **100,000 码点**、单次导入请求 **15 MB** / 最多 **500 文件**或 **2,000 章**（单次导入直接发布至多 **200 章**，超过先落草稿再分批发布）、单部作品第一版 **5,000 章**、封面单图 **5 MB**（≤ 4096×4096 像素）、全站活跃暂存上限 **128 MB**、单核并发导入解析槽 **2**。
   - 另有单机账号侧联动细项供确认：**用户在 `account.neurobook.net` 仅点击“退出当前账号中心单次会话”时，是否连锁登出 `novels.neurobook.net` 的 BFF 会话？**（提案默认**不连锁单次登出**，仅在封禁、改角色、改密/重置密码、结束全部会话、客户端停用、条款升版时撤权小说站会话，避免用户在账号中心顺手登出导致写作丢会话；若希望严格单点连锁登出，可在写 Spec 时开启）。

## 八、决策记录

- 2026-12-03，开发者：明确 `neurobook.net` 站群长期包含四块能力——小说网站、OAuth 站（已完成）、Skill/插件/Profile 方向、论坛；当前安排小说上传与阅读功能，设计按复杂完整规划，实现先做最小核心功能。
- 2026-12-03，开发者：确定小说站使用独立子域 `novels.neurobook.net`（走 `account.neurobook.net` OIDC 登录）。
- 2026-12-03，开发者：确定后端作为 `nb-site-server` 的新模块先行同进程部署（按 ADR 0059/0061 保持独立包与独立 SQLite，随时可拆进程）。
- 2026-12-03，开发者：确定第一版上传范围采用 **M1**（在线新建/编辑/改稿章节 + `.txt`/`.md` 批量上传与整本 `.txt` 编码探测、自动拆章、预览确认导入）。
- 2026-12-03，开发者：确定第一版即包含**作品评论、章节评论、段落评论**三类互动；**作品圈子**留待以后再做。
- 2026-12-03，开发者：确定公开访问与准入策略——`public` 免登录可读、`unlisted` 凭链接可读、`draft` 仅作者可读；已登录账号即可上传发布（管理员事后下架兜底）；创作方式 / AI 参与度标注作为作品一等字段公开展示。
- 2026-12-03，开发者：确认按修订/版本管理、调序与发错章补救、段评迁移与统一评论底座方案起草正式提案。
- 2026-12-03，设计审查修订（两路独立只读审查：GPT `@review` 细节/边界审查 + 空白上下文架构审查）：按核实通过的发现全面修订提案，补齐派生会话撤权语义与独立一方能力标记、按配置显式装配模块、跨库备份顺序与快照 Blob 硬链接池、`unlisted` 票据兑换防泄露、草稿/目录独立乐观版本与幂等发布、回滚段评原哈希验证与悬空不变量、三态独立评论软删除与双维限流、导入并发闸门与分批发布、共享 `@notnotype/nb-markdown-core` 与可重建 `rendered_html`、移除未定型的嵌套分卷预留字段、收口非首版举报入口与 Nginx/法律条款回滚清单。
