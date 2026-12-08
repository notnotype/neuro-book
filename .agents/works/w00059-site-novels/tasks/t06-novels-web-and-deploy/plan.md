# t06 实施计划（v2）：`@notnotype/nb-site-novels-web`、条款与管理台更新、镜像构建、三 Host Smoke 与生产上线前准备

- 所属 Work：`w00059-site-novels`
- Task：`t06-novels-web-and-deploy`
- 计划审查：已吸收独立模型（Claude Sonnet）设计审查全部意见（[`evidences/design-review-sonnet.txt`](evidences/design-review-sonnet.txt)：B1–B3、I1–I13、M1–M8）
- 合同真相源：
  - [`docs/specs/site/novels.md`](../../../../../docs/specs/site/novels.md)（已同步 `t05` 第 3 轮分页对开与双章扉决策）
  - [`docs/specs/site/novels-comments.md`](../../../../../docs/specs/site/novels-comments.md)
  - [`docs/specs/site/operations.md`](../../../../../docs/specs/site/operations.md)（输出 13–15）
  - [`t05-novels-web-design-review/README.md`](../t05-novels-web-design-review/README.md)（已定决策 #1–#19）
  - `packages/neuro-book/src/plugins/lab/web/drafts/w00059-t05/`（R1–R3 定稿静态稿）
- 授权边界：
  - **本轮自主执行并交付**：全部后端小补齐、前端实现、静态与 DOM 测试、构建与体积守卫、容器镜像构建与三 Host smoke、1 核 2 GB / `768m` 等价容器容量/并发导入实测、Nginx/Compose/cron 配置模板与注销运维手册更新、独立实现审查与文档证据归档。
  - **停在生产上线前，未经开发者明确授权绝不执行**：`git push`、将条款升版合入 `master`、向生产主机传输镜像/修改线上 `/etc/nginx`/签发线上证书/切换 `docker compose`、npm 发布。

---

## 0. Slice 0：前后端契约与小补齐（解决审查 B1、B2、B3、I2、I4、M1–M4）

在编写前端页面前，先在 `feat/w00059-site-novels` 分支上补齐 7 处后端与合同缺口并扩充合同测试：

1. **B1 评论治理与作者取消隐藏入口**：
   - 新增 `GET /api/novels/v1/studio/works/:workId/hidden-comments`（仅作品作者可调，`private, no-store`，游标分页）：返回该作品下被作者隐藏（`work_author_hidden_at IS NOT NULL` 且未被自删/管理员移除）的评论列表，含正文与目标章节信息，支持作者刷新后执行 `DELETE /comments/:commentId/hide` 取消隐藏。
   - 新增 `GET /api/novels/v1/admin/comments`（仅管理员实时复核，`private, no-store`，支持 `?status=removed|active|all`、`?workId=`、`?q=`、游标分页）：返回评论治理视图（已被作者自删的评论不返正文），使 `/admin` 的「评论治理」Tab 可直接搜索、预览、下架与恢复。
2. **B2 公开站群元数据接口**：
   - 新增免登录 `GET /api/novels/v1/meta`（`Cache-Control: public, max-age=300`），返回 `{siteUrl, termsUrl, privacyUrl, accountUrl, novelsUrl}`（由服务端 `NB_SITE_URL` / `NB_SITE_NOVELS_URL` 派生），前端绝不硬编码域名。
3. **B3 列表计数与范围边界**：
   - `WorkListResponse` 与 `CommentListResponse` 增加 `total: NonNegativeInt`（`WorkListResponse.total` 为当前筛选命中作品总数；`CommentListResponse.total` 为当前列表可见评论总条数，与 `paragraph-counts` 统计口径一致），支撑书库计数行与作品详情页「作品评论（N）」。
   - 明确声明目录总表**不包含**“批量排期 / 定时发布”（遵循 `site.novels` 明确不承诺定时发布，记入 `pending-confirmations.md`）。
4. **I2 `./constants` 导出纯类型**：
   - 在 `packages/nb-site-novels-contract/src/constants.ts` 参照 `nb-site-identity-contract/src/constants.ts` 增加 `export type * from "./works"`、`./chapters`、`./comments`、`./imports`、`./admin`、`./meta`（纯 TypeScript 类型擦除，零 TypeBox 运行时）。
5. **I4 `evaluateWorkAccess` 透传作者复核异常 & 回调错误页带回 `next`**：
   - `nb-site-novels/src/auth/session.ts`：当本地会话已确认访问者是作品作者本人时，若 `resolveSession(..., "checked")` 抛出 `consent_required` / `account_banned` / `unavailable`，直接透传对应错误码（不改写成 `not_found`），对齐 Spec 输出 2；非作者仍一律 404 不泄露存在性。
   - `nb-site-novels/src/auth/oidc.ts`：`oidcErrorPage()` 支持带上已净化的 `next` 参数供「重新发起登录」按钮使用；前端不建不可达的 `/auth/error` 路由。
6. **M1–M4 安全与缓存收口**：
   - `nb-site-server/src/web.ts` 与 `nb-site-novels/src/seo/routes.ts` 的 CSP `img-src` 放行 `blob:`（支持封面上传前本地预览）；
   - `nb-site-novels/src/seo/routes.ts`：按文件 `mtimeMs` 刷新 `index.html` 模板（避免换镜像/更新后残留旧产物引用），并确认非法 `?key=` 返回标准 404 HTML 中性页而非裸 JSON；
   - `nb-site-novels/src/imports/routes.ts`：并发解析槽满时对齐 Spec 返回 `503 unavailable`（保留 `Retry-After: 5`）。

---

## 1. 架构、包边界与 UI 规范（Slice A–C）

### 1.1 新增前端包 `@notnotype/nb-site-novels-web`（吸收 I1、I2、I3、M1、M5）

- **定位**：独立 Vue 3 + Vite + Tailwind v4 + `@notnotype/nb-ui` 应用，托管于 `nb-site-server` 的 `novels` surface（`NB_SITE_NOVELS_WEB_DIR`）。
- **配套清单登记（I1）**：
  - 根 `package.json` 的 `workspaces` 增加 `"packages/nb-site-novels-web"` 并更新 `bun.lock`；
  - `packages/nb-site-server/package.json` 的 `devDependencies` 增加 `"@notnotype/nb-site-novels-web": "workspace:*"`；
  - `packages/nb-site-server/src/architecture.test.ts`：`ALLOWED[SERVER].devDependencies` 增加 `NOVELS_WEB`，`NO_WEB_IMPORT` 同时拦截 `nb-site-web` 与 `nb-site-novels-web`；
  - `packages/nb-site-novels-web/src/locales/zh-CN.json` 建立完整中文文案目录（结构预留多语言），并在 `scripts/ci/message-catalogs.ts` 的 `CATALOG_DIRECTORIES` 登记；配 `tests/catalog.test.ts` 校验覆盖全部 `NOVELS_ERROR_CODES`。
- **依赖边界**：
  - `dependencies`：`@notnotype/nb-site-novels-contract`（前端源码仅从 `@notnotype/nb-site-novels-contract/constants` 导入常量、路径辅助与纯类型，绝不引入 TypeBox）、`@notnotype/nb-ui`、`vue`、`vue-router`。
  - 首帧明暗外观脚本采用独立静态文件 `src/public/theme-init.js`（受 `script-src 'self'` 保护，无内联脚本，M1）。
  - 开发代理 `build/dev-proxy.ts` 参照 `nb-site-web` 改写 `Origin`，覆盖 `/api/novels/v1`、`/auth` 及带 `?key=` 的 `/novels`（M5）。
- **条款清单边界（I3）**：
  - `nb-site-novels-web` 不跨包读取 `nb-site-web/src/legal/`；由 `packages/nb-site-server/image/build.ts` 在构建完 `web` 与 `novels-web` 后，将 `dist/image/web/legal-manifest.json` 拷贝至 `dist/image/novels-web/legal-manifest.json` 并校验两份一致。
- **体积预算**：复用 `nb-site-web/vite.config.ts` 的 `nb-ui` `treeshake` 与 `checks.pluginTimings: false`，保证 `vite build` 零 stderr 警告；公开入口 chunk gzip ≤ 90 KB，创作工作台与管理员治理台路由懒加载。

### 1.2 前端路由与会话/错误状态矩阵（吸收 I4）

- 前端 SPA 路由（与 `novelsPagePath`、`seo/routes.ts`、`sitemap.xml` 及 `unlistedSharePath` 100% 一致）：
  - `/`：公开书库首页
  - `/novels/:workId`：作品详情页（`?key=` 分享链接使用原生 `<a href>` 整页导航由后端兑换 303，M2）
  - `/novels/:workId/chapters/:chapterId`：沉浸阅读页
  - `/studio`：创作中心总览（`GET /studio/works`）
  - `/studio/works/:workId`：融合创作工作台（写作 / 目录总表 / 作品设置 / 已隐藏评论）
  - `/admin`：管理员治理台（作品治理 / 评论治理 / 不可变审计日志）
  - 兜底 `NotFoundPage`
- **完整会话与错误状态矩阵**：
  - `401 unauthenticated`：清除前端用户态，提供跳转 `/auth/login?next=<当前路径>`（匿名态不自动强跳公开页）；
  - `403 consent_required`：**保留已登录会话态**（不当匿名），展示前往 `meta.accountUrl` 补签条款的明确引导与刷新重试按钮；
  - `403 account_banned`：清除前端会话态，展示封禁说明与申诉联系提示；
  - `403 comments_disabled`：禁用评论输入框并提示「作者已关闭本作评论」；
  - `403 forbidden`：展示无权限说明（区分非作者/作品已下架不可编辑/非管理员）；
  - `409 draft_conflict` / `toc_conflict` / `import_already_committed` / `revision_outdated`：在常驻状态轨展示对应恢复操作，绝不丢失用户本地输入；
  - `413 payload_too_large` / `415 unsupported_media_type`：上传前先做前端大小与格式校验，后端拒绝时清晰提示；
  - `422 malformed_comment_tag`：常驻 40px 状态轨提示源文含未闭合或非法 `<comment>` / `<inline-comment>` 批注标签并阻止发布；
  - `429 rate_limited`：解析 `Retry-After` 并展示倒计时提示；
  - `503 unavailable`：**不视为已登出**，保留本地会话态与编辑内容并提示稍后重试；
  - `507 storage_low`：提示站点存储空间紧张，暂停新上传。

### 1.3 安全渲染、竞态保护与横排分页算法（吸收 I5、I6、I7、I8）

- **`v-html` 唯一出口与方言样式（I5）**：
  - 全包仅 `src/components/SanitizedBlockHtml.vue` 绑定 `v-html`（阅读页与历史修订只读预览共用；由 `tests/design-guards.test.ts` 守卫）。
  - 评论、简介、作者的话、`anchorQuote`、导入预览正文一律纯文本渲染。
  - 为 `nb-callout`、`nb-align`、`nb-bilingual`、`nb-footnote-ref`/`nb-footnote-def`、`nb-math-inline`/`nb-math-block`、表格、`nb-image-fallback`、任务列表提供完整亮/暗样式，并在 `SanitizedBlockHtml.vue` 对合法 `[data-color]` 安全映射文字颜色。
- **创作端并发与防丢稿（I6）**：
  - 单飞串行草稿保存队列（同一标签页最多 1 个在途 `PUT /chapters/:id/draft`，新输入合并排队）；
  - 发布前先等待在途保存完成并消费最新 `draftVersion`，每次发布与导入提交携带稳定 `idempotencyKey`（重试复用）；
  - `onBeforeRouteLeave` + `beforeunload` 拦截未保存离开；
  - `409 draft_conflict` 保留本地正文并提供「加载远端最新版」与「基于最新版本号覆盖保存」两个明确动作；
  - 关闭/取消导入对话框主动 `DELETE /works/:workId/imports/:importId` 释放单人 3 槽限额。
- **阅读端恢复与草稿暂存（I7）**：
  - `409 revision_outdated` 后刷新正文与段评计数：原 `paragraphKey` 仍在则保持锚点与草稿；若已消失则保留草稿并提示改发至「章节评论」；
  - 书库筛选、详情与切章采用递增请求号 + `AbortController` 丢弃过期响应；
  - 匿名用户点击「登录以发表」将评论草稿存入 `sessionStorage`（10 分钟过期），登录后回到原页自动回填。
- **真实测量横排分页与键盘焦点保护（I8）**：
  - 使用隐藏同宽排版测量容器读取每个渲染块的真实像素高度装页（替代静态稿按字数估算）：短段/表格/代码块/callout/ruby 不跨页，仅超长单段按块内行/字符切片拆页，段评气泡只挂于该段首片；字号或视口变化后按当前页首块 `paragraphKey`/`blockIndex` 重排并定位回原位置。
  - `ArrowLeft`/`ArrowRight` 监听前严格排除：`defaultPrevented`、`isComposing`、修饰键、任意浮层/抽屉/对话框打开，以及焦点位于 `INPUT`/`TEXTAREA`/`SELECT`/`[contenteditable]`/`[role="radiogroup"]`/`[role="radio"]`/`button` 时。

### 1.4 `t05` 19 条已定 UI 决策逐条验收映射（吸收 I9）

| 决策范围 | 落地页面 / 组件 | 验证方式 |
|---|---|---|
| 公开书库首页直入、极简顶栏、双列书目卡、筛选与计数行 | `LibraryPage.vue`、`AppShell.vue` | 浏览器 1440px / 390px + DOM 测试 |
| 作品详情页固定 36px 导航轨、2:3 封面/素纸护封、Tabs 切换目录（按卷折叠）与作品评论（带条数） | `WorkDetailPage.vue` | 浏览器 1440px / 390px + DOM 测试 |
| 书库/详情进章节轻量过渡、桌面去顶栏书房暖纸、连续滚动与可选单页/双页对开（≥1160px 默认对开，抽屉展开或窄屏退回单页，390px 恒单页） | `ReaderPage.vue`、`PagedReaderViewport.vue` | 浏览器 1440px / 1100px / 390px 实测 |
| 居中典籍章扉（默认）与左齐轻书扉，桌面与手机 `Aa` 浮层统一可切，滚动与分页首叶共用 | `ReaderSettingsPopover.vue`、`ChapterFolio.vue` | 桌面 + 390px 手机交互验证 |
| 页边段评气泡（桌面 28×28、对开对称外页白）、0 评段悬停/聚焦/轻点两段式入口、手机段评角标 ≥24×24 | `ReaderParagraphBlock.vue` | 键盘聚焦 + 鼠标悬停 + 390px 触控尺寸断言 |
| 段评抽屉（>1180px 并栏、≤1180px 覆盖、手机底抽屉）、三类评论两层回复、脱敏占位、改稿前历史段评（`?scope=detached`）、评论自删/置顶/隐藏与关评表现 | `CommentDrawer.vue`、`CommentThreadList.vue` | 复用 `nb-ui` `SidePanel` / 完整键盘焦点返回测试 |
| 键盘 `ArrowRight`/`ArrowLeft` 翻页与跨章切换、点击左右缘翻页、`prefers-reduced-motion` | `ReaderPage.vue` | 跨章过渡后目标章与页码断言 + Reduced Motion |
| 融合创作工作台（52px 三段等稳顶栏、280px 目录树 + `Ctrl+\` 折叠、390px 双行顶栏、常驻 40px 状态轨、分卷/章节 CRUD 与调序、撤回发布、封面/链接轮换/删除、已隐藏评论恢复、宽 `Dialog` 历史回滚、`size="xl"` 两步导入） | `StudioHomePage.vue`、`StudioWorkPage.vue`、`ChapterHistoryDialog.vue`、`ImportDialog.vue` | DOM 竞态测试 + 1440px / 390px 浏览器自检 |
| 管理员治理台（全站作品筛选/下架/恢复、评论治理搜索/下架/恢复、不可变审计日志） | `AdminModerationPage.vue` | 权限边界 + 全链路自检 |
| 零字面 hex（组件 scoped）、零 `cubic-bezier(`、零 `<Banner>` 位移、全量文案目录预留多语言 | 全包 | `tests/design-guards.test.ts` + `tests/catalog.test.ts` |

---

## 2. `nb-site-web` 联动、条款策略、镜像与部署模板（Slice D，吸收 I10–I12、M6–M8）

### 2.1 `nb-site-web` OAuth 客户端管理台（M6）
- `packages/nb-site-web/src/pages/admin/clients/ClientDialog.vue`：在表单字段、新建提交与 PATCH 差量中补齐 `firstPartySessionIntrospect`（仅 `type === "confidential"` 可勾选，`public` 自动禁用置 `false`）；当编辑已有客户端将其从 `true` 改为 `false` 时，弹出明确二次确认提示「关闭后将立即吊销该客户端名下全部一方派生会话」。
- `packages/nb-site-web/src/pages/admin/ClientsPage.vue` 与 `src/pages/admin/locales/zh-CN.json`：展示一方会话检验标识并更新测试。

### 2.2 条款与隐私政策策略（I10）
- **版本隔离**：为避免在上线窗口敲定前意外让 `master` 账号站热修提前触发全量老用户重新同意，条款正文升级与版本号（`terms.md` / `privacy.md` / `deploy/env.example`）在 `feat/w00059-site-novels` 分支上以**独立提交**存放，并在 `pending-confirmations.md` 明确列为「条款升版日期与注销口径（已公开发布作品与评论是匿名化还是删除）」待开发者拍板项；同时在 `deploy/README.md` 编写完整的人工注销小说站数据运维手册（覆盖 `author_profiles`、`works`、草稿、`comments`、封面引用与备份对象池）。
- 条款正文更新同时修订原稿中“官方站不接收作品内容”的表述、Cookie 与本地存储清单、公开作品可见范围、境外存放范围与每晚备份范围。

### 2.3 镜像构建、三 Host Smoke 与 1 核 768 MB 容量实测（I11、I12）
- `packages/nb-site-server/image/build.ts` & `Dockerfile`：
  - `build.ts` 依次构建 `server.js`、`nb-site-web`（`dist/image/web/`）与 `nb-site-novels-web`（`dist/image/novels-web/`），将 `dist/image/web/legal-manifest.json` 拷贝到 `dist/image/novels-web/legal-manifest.json` 并校验两处 `index.html` 与 `legal-manifest.json` 一致。
  - `Dockerfile` 增加 `COPY novels-web ./novels-web` 与 `ENV NB_SITE_NOVELS_WEB_DIR=/app/novels-web`。
- `packages/nb-site-server/image/smoke.ts` 与 `packages/nb-site-server/AGENTS.md`：
  - `STOP_GRACE_SECONDS` 更新为 `21`（4 模块公式 `10 + 2*(4+1) + 1`）。
  - 保留双 Host 向后兼容验证，新增三 Host 启用小说站验证段：`/health/ready` 4 模块、Host 隔离、`/novels/:workId` SEO 注入与 `/studio` SPA 回退、容器内 `nb-site backup` 成功、优雅停机退出码 0。
- **1 核 768 MB 容器容量压测（I12）**：
  - 在 `--cpus=1 --memory=768m --read-only --tmpfs /tmp:size=64m` 容器下运行压测脚本：并发 2 路 15 MB 单文件导入预览 + 封面上传 + 账号 `/whoami` + 200 章直发提交，期间持续轮询 `/health/ready` 与账号接口，记录 cgroup 峰值内存（`memory.peak` / `docker stats`）与接口延迟。
- **部署模板更新（I11）**：
  - `deploy/nginx/stream-map.conf`：新增 `NOVELS_HOST 127.0.0.1:31448;`。
  - `deploy/nginx/nb-site.conf`：80 端口 `server_name` 新增 `NOVELS_HOST`。
  - **独立新增 `deploy/nginx/nb-site-novels.conf`**（不让 `sed` 覆盖线上含首页的 `nb-site.conf`）：监听 `127.0.0.1:31448 ssl proxy_protocol`，配置 `gzip on`、`gzip_types`、`client_max_body_size 16m`、`proxy_read_timeout 60s`、`/health/` 404、`access_log off`、错误日志落 `/var/log/nginx/nb-site/novels-error.log`。
  - `deploy/cron/nb-site`：证书续期追加 `-d NOVELS_HOST`。
  - `deploy/compose.yml`：`stop_grace_period: 21s`。
  - `deploy/env.example` & `deploy/README.md`：补充 `NB_SITE_NOVELS_*` 配置块、首次启用两步顺序（先无小说站地址启动 → 建一方 OAuth 客户端 → 填环境变量重启）、独立 Nginx 启用与回滚步骤、人工注销小说站数据运维步骤。

---

## 3. 测试分工矩阵（吸收 I13）

| 层级 | 覆盖内容 | 执行命令 |
|---|---|---|
| 后端与合同回归（Slice 0） | `GET /meta`、`GET /studio/works/:id/hidden-comments`、`GET /admin/comments`、`total`、`evaluateWorkAccess` 透传 `consent_required`/503、503 解析槽满、SEO 模板刷新 | `nb-site-novels-contract` / `nb-site-novels` / `nb-site-server` / `nb-site-contract-tests` |
| 静态与目录守卫（Slice A） | 禁止字面 hex、`cubic-bezier(`、`<Banner>`、非白名单 `v-html`、TypeBox 运行时导入；全部 `NOVELS_ERROR_CODES` 文案覆盖；入口 gzip ≤ 90 KB & 零 stderr | `(cd packages/nb-site-novels-web && bun test)` |
| DOM 与交互测试（Slice B–C） | 串行保存与发布、409 冲突、幂等键复用、`revision_outdated`、过期响应丢弃、匿名草稿恢复、真实分页装页与键盘焦点守卫 | `(cd packages/nb-site-novels-web && bun run test:dom)` |
| `nb-site-web` 回归（Slice D） | `firstPartySessionIntrospect` 开关与关闭二次确认、法律条款测试 | `(cd packages/nb-site-web && bun run test && bun run typecheck)` |
| 镜像、三 Host Smoke 与压测（Slice D） | `build:image`、`smoke:image`（双 Host + 三 Host + SEO + SPA 回退 + 容器备份）、1 核 768 MB 并发导入容量压测 | `(cd packages/nb-site-server && bun run build:image && bun run smoke:image)` |
| 真实浏览器视觉自检（Slice D） | 实起 `nb-site` 进程经内置浏览器核验桌面 1440px 与手机 390px 亮/暗主题：书库、详情、沉浸阅读（滚动/单页/双页对开/双章扉/抽屉/跨章键盘）、创作台、治理台、OIDC 登录/登出与零 CSP 报错 | OMP `browser` 工具自检 |

---

## 4. 收口与上线前汇报（Slice E，吸收 M7、M8）

- 启动独立模型（Claude Sonnet）对 `t06` 实现做只读审查并修复全部发现；
- 归档 `t06` 设计与实现审查报告及实测数据；
- 回填 `docs/specs/site/{novels,novels-comments,operations}.md` 的证据节（晋升与生产上线等待开发者拍板）；
- 向开发者汇报完整交付清单、`pending-confirmations.md` 全部待拍板项（含条款升版日期与注销口径）、以及生产上线执行前核对表。
