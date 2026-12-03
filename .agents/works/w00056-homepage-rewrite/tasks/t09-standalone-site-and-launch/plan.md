# t09 独立静态官网构建工程与 neurobook.net 生产发布：实施计划

## 1. Context

- **为什么做**：[t06](../t06-product-homepage/README.md)（锁定暗夜圣殿 + 昼景方案 A「推窗见光」）与 [t08](../t08-commercial-polish/README.md)（商业审查 Step 1+2 精修，已提交至 `w00056-t06/drafts` @ `05c2d1b1a1`）已完成全部设计、文案与交互定稿。开发者 2026-12-03 批准进入部署上线阶段，需要把当前寄生在 Component Lab 草稿区的页面打造成可独立静态构建、商业级 SEO/性能达标、下载清单自动同步并托管于 `https://neurobook.net/` 的正式官网。
- **依据与前置约束**：
  - [w00037 t13 部署记录](../../../w00037-official-site/tasks/t13-deploy-and-cutover/README.md)（开发者 2026-12-01 定：`account.neurobook.net` 为账号/OAuth 正式站，`telemetry.neurobook.net` 为遥测写入口，主域名 `neurobook.net` 宣传页做好后由主机 Nginx 直接发静态页）；
  - [`site.operations`](../../../../../docs/specs/site/operations.md) 与隐私政策部署前置（反向代理 `access_log off`，错误日志至多留 3 天）；
  - 包边界与产物门禁：`packages/neuro-book/src/architecture.test.ts`、`packages/neuro-book/scripts/check-dist.ts`、`packages/nb-site-web/tests/boundary.test.ts`；
  - 第 34 轮双路商业审查报告（归档于 `.local/agent/works/w00056-homepage-rewrite/tasks/t06-product-homepage/reports/r34-commercial-audit/`）；
  - 独立设计交叉对照：已由只读子代理 `T09IndependentDesign` 独立完成架构比选（结论与本计划高度一致，采纳其 `src/site/web/` 落点、去 Lab 静态宿主、构建期同步 `release-manifest.json`、先合 `t07` 再重放草稿的建议；Nginx 侧比选后决定复用 `127.0.0.1:31444` 的 `server_name` 块，避免触碰全局 `stream.d` SNI 分流表）。
- **生产主机现状（2026-12-03 实测与 t13 记录）**：
  - `neurobook.net`（`64.186.225.48`，DMIT 1 核 2 GB Ubuntu 24.04，Nginx `1.29.4`）当前返回 `HTTP/2 301 → https://account.neurobook.net/`；
  - `neurobook.net` 的 Let's Encrypt ECC 证书（`/etc/nginx/nb-site/tls/neurobook.net.{crt,key}`）、80 端口 ACME 验证块、443 SNI 映射与每日 cron 续期**全部已就绪**；
  - 注意：当前开发机 `~/.ssh/config` 未直接配置 `64.186.225.48`（t12/t13 记录为经 `pc-notype` 连接 `dmit`），切流操作前需确认传输/SSH 路径并另取生产授权。

## 2. 技术选型与包落点对比

### 共用代码与官网构建落点比选

`HomepageSanctum.vue` 除活书桌外的全部模块仅依赖 `vue`、`@notnotype/nb-ui`、`@lobehub/icons-static-svg` 与 13 张本地 WebP（`795.5 KB`）；但核心卖点 `HomepageDesk.vue` 直接/传递依赖 **71 个 `nbook/...` 内部模块**（覆盖 `workbench`、`editor`、`explorer`、`markdown`、`agent` 真实前端）及 5 组 Lab 夹具模块。

| 候选方案 | 新公开导出数 | 新增包 / 依赖变动 | 维护成本与已知缺陷 |
|---|---:|---|---|
| **方案 1（推荐）：留在 `packages/neuro-book/src/site/web/`，独立 `vite.site.config.ts` 产出 `dist/site/`** | **0** | **0 新包、0 新工作区依赖**；复用现有依赖与构建链 | 仅需剥离 5 组 Lab 夹具（约 200 行独立内存宿主）并在 `tailwind.product.css` 加 `@source not "../site"`；自然受 `architecture.test.ts` 保护（`has("web")=true, pluginOf=null` 禁止后端/Lab/测试库导入），与产品 `dist/web/` 双向隔离 |
| 方案 2（新独立小包 `packages/nb-homepage` + 抽共用宿主小包） | **+15 至 +40**（需对外暴露工作台、编辑器、资源管理器浏览器胶水） | 新建 **2 个**工作区包，同步改根 workspace 与多包白名单 | 为单一官网把应用内部 7 个插件的前端状态强行公开成稳定 API，违背 `monorepo-boundaries.md`；若不抽包则只能退化为假截图，丢失核心活书桌体验 |
| 方案 3（并入 `packages/nb-site-web` 账号站前端） | `neuro-book` 需暴露 **≥8–12** 内部桶出口 | `nb-site-web` 新增 **7 个**工作区包 + TipTap/Monaco/Lobe 依赖，破坏 `boundary.test.ts` | 污染账号/OAuth 安全边界与入口 gzip 预算，违背开发者已定的“宣传页由 Nginx 独立静态托管”方向 |

### 通用问题选型

- **静态构建与打包**：沿用仓库已有 Vite 8 + Rolldown（`packages/neuro-book/vite.site.config.ts`），不引入 Nuxt/Astro/VitePress 第二套构建框架。
- **HTML 预渲染与 SEO 注入**：用仓库自带 Bun 运行轻量构建后脚本 `scripts/site/prerender.ts`（配合 Vue `renderToString` 或无头静态输出 + 元数据模板）生成 `/`、`/download/index.html`、`/404.html`、`/robots.txt`、`/sitemap.xml`，不引入额外 SSR 框架。
- **第三方许可收集**：沿用 `packages/neuro-book/vite.config.ts` 已启用的 Vite 原生 `build.license: { fileName: ".vite/license.json" }`，构建后汇总生成 `/THIRD-PARTY-NOTICES.txt` 与 `/LICENSE`（附 AGPL-3.0-only 及对应 tag 源码链接）。
- **字体策略**：英文装饰衬线复用 `@notnotype/nb-ui/themes/nbook/assets/fonts/fraunces-latin.woff2`（OFL）；中文大标题（仅首屏与 6 幕标题约 90 个去重汉字）通过 `uv run --with fonttools --with brotli pyftsubset` 从本机正版 OFL `SourceHanSerifCN-SemiBold.otf` 切出单份极小静态 WOFF2（约 15–25 KB，附 OFL 许可），正文继续沿用零加载成本系统宋体栈（待开发者确认是否启用该中文标题子集，不启用则全站纯系统宋体栈）。
- **下载清单同步**：构建脚本 `scripts/site/sync-release-manifest.ts` 在 CI / 发布前调用 GitHub Releases API 并解析 `SHA256SUMS` 与 `SHA256SUMS-macos` 生成静态 `src/site/web/release-manifest.json`（入库一份最新快照作离线构建兜底）；**禁止浏览器运行时直连 GitHub API**（规避国内网络不可达、限流与隐私外连）。
- **静态托管与回滚**：沿用主机已有 Nginx `1.29.4` + 目录软链原子切换（`/srv/nb-site-static/releases/<tag-sha>/` + `ln -sfn` → `/srv/nb-site-static/current`），零新增常驻进程或容器内存占用。

## 3. 关键设计

### 3.1 `packages/neuro-book/src/site/web/`（正式官网源码，彻底脱离 Lab）

- **入口与路由**：
  - `index.html`：独立生产 HTML 模板，含完整 `<title>`、`meta description`、`canonical`、`og:*`/`twitter:card`、`favicon.svg` + `apple-touch-icon`、`SoftwareApplication` JSON-LD、同步外部脚本 `/appearance.js`（首帧防夜/昼闪烁，严格兼容 `script-src 'self'`，零内联可执行脚本）。
  - `main.ts`、`App.vue`：极简原生路径分发（`/` 首页、`/download` 官方下载中心、其余路径渲染轻量 404 回首页视图），不再挂载 Lab 外壳与 `vue-router` 全量依赖（或仅保留轻量 `history.pushState` / `<a href="/download">`，确保 `/` 与 `/download` 均能作为独立静态预渲染页面被直接刷新与爬虫抓取）。
  - `tailwind.site.css`：官网独立 Tailwind v4 入口（遵循 ADR 0028 `@layer theme, base, components, utilities;`），仅 `@source "./"` 及实际用到的工作台/组件路径，绝不扫 `plugins/lab`。
- **迁入组件与去 Lab 化**：
  - 从 `w00056-t06/drafts` 迁入正式定稿的 `HomepageSanctum.vue`、`SanctumScene.vue`、`ShowcaseCanon.vue`、`ShowcaseTwoTrees.vue`、`ShowcaseAgent.vue`、`ShowcasePlugins.vue`、`ShowcaseSovereignty.vue`、`ShowcaseFaq.vue`、`ArtifactFinale.vue`、`DeskPlaybill.vue`、`ChapterRail.vue`、`DeskSpotlight.vue`、`GildedMarks.vue`、`ActSeal.vue`、`GiltButton.vue`、`HomepageDesk.vue` 及 13 张本地 WebP（`795.5 KB`）。
  - **彻底删除** `r19` 对照分支（`ArtifactLyra`/`World`/`Ecosystem` 与 `astrolabe.webp`/`inkstick.webp`/`brass-tile.webp`）及 `HomepageDraft`/`HomepageOpening` 历史草稿。
  - **去 Lab 宿主（`site-desk-host.ts`）**：用 ~200 行纯前端内存实现替换 `HomepageDesk.vue` 原先引用的 5 组 Lab 夹具（`lab-event-sink.ts`、`lab-editor-menus.ts`、`memory-files.ts`、`fixtures/nb-agent-ui/{host,data,domain-tools}.ts`、`@notnotype/nb-agent-ui/lab`），使 `src/site/web/` 对 `plugins/lab/` 与 `plugins/*/web/lab/` 保持 **0 导入**。
  - **版本号单一真相源**：`site-links.ts` 不再手写 `"0.19.2"`，优先读取 `release-manifest.json` 的 `version`/`tag`，兜底引用 `nbook/shared/product`（`PRODUCT_VERSION`、`PRODUCT_STAGE`、`BUN_ENGINE`）。
  - **Lab 预览兼容**：`plugins/lab/web/drafts/w00056-t06/` 下保留薄层 `*Fixture.vue` 单向引用 `nbook/site/web/*`，不破坏现有 Lab 场景与 `index.dom.test.ts`。
  - **26 厂商图标内联**：`ShowcaseSovereignty.vue` 中的 26 个单色 SVG 图标经 Vite 转为内联 data URI / 单一 SVG sprite，消除 26 次小文件并发请求。

### 3.2 首屏工作台懒加载、`<main>` 与 `<h1>` 文档大纲隔离

- **静态首帧 + 异步活工作台**：
  - `HomepageSanctum.vue` 不再静态导入 `HomepageDesk.vue`，改为 `defineAsyncComponent(() => import("./HomepageDesk.vue"))`。
  - 首屏 `0ms` 在 `SanctumScene` 的 `#desk` 插槽默认渲染 `DeskFacade.vue`（按精确 `deskBox` 几何比例铺放预生成的暗/昼双帧高清静态工作台 WebP，尺寸锁死确保 `CLS = 0`；不加载 TipTap/ProseMirror/Monaco/`nb-agent-ui`）。
  - 触发挂载条件（任一满足即静默预取并在就绪后无缝切换为真实 `HomepageDesk`）：① 页面滚动推进 `dive >= 0.25`；② 用户点击「直接试写工作台」或悬浮/点击书桌区域；③ 宽屏首屏稳定后的 `requestIdleCallback`（移动端 390px 默认按需点击「展开交互试写」加载，节省移动流量与主线程）。
- **语义化与 `<h1>` 隔离（零改动产品代码）**：
  - 全页内容包裹于 `<main>`，页头导航与 `ArtifactFinale` 页脚分别位于 `<header>` / `<footer>` 地标，预渲染与首屏 DOM 严格只有唯一 `<h1>`（`每一个世界，都从一行字开始。`）。
  - `HomepageDesk.vue` 挂载后，在其自身宿主容器上用极轻的 `MutationObserver` 将编辑器演示正文内由示例 Markdown 渲染出的 `h1` 元素补加 `role="presentation"`（不改 `nb-markdown` 产品源码，不影响源码视图的 `# ` 与视觉排版），彻底杜绝 3 个工作台示例标题混入官网标题大纲。

### 3.3 官方下载中心 `/download` 与发布清单同步

- **`scripts/site/sync-release-manifest.ts`**：
  - 读取 `https://api.github.com/repos/notnotype/neuro-book/releases`（默认最近 10 个非草稿发布），解析最新版的 `tag_name`、`published_at`、`html_url`、`assets`，自动下载并校验 `SHA256SUMS` 与 `SHA256SUMS-macos` 将确切 SHA-256 绑定到每个安装包（`NeuroBook-win-x64-Setup.zip`、`NeuroBook-win-x64-portable.zip`、`NeuroBook-macos-arm64.dmg`）。
  - 针对 macOS 尽力而为构建机制（`desktop-macos-build.yml` 失败时最新 Release 可能暂缺 DMG）：清单同时记录 `latestWithMacos` 或明确缺包状态（按开发者确认的策略展示）。
  - 绑定精确 AGPL 对应源码归档 URL（`https://github.com/notnotype/neuro-book/archive/refs/tags/<tag>.tar.gz` 与源码树 `<tag>` 链接）。
  - 写入静态 `src/site/web/release-manifest.json`（含严格 schema 校验，异常时拒绝覆写）。
- **`DownloadPage.vue`（`/download` 独立页面）**：
  - 自动检测访客操作系统与架构（Windows / macOS Apple Silicon / macOS Intel / Linux），高亮推荐安装包同时开放全平台手动切换；
  - 展示精确版本号、发布日期、阶段（`canary`/`preview`/`stable`）、MB 体积、官方直链、一键复制 SHA-256（诚实剪贴板反馈）与核验命令；
  - 醒目折叠说明 Windows SmartScreen 与 macOS Gatekeeper 未签名首次启动放行步骤；
  - 明确列出 CLI 安装方式（Bun `>=1.4.4`）、Linux 桌面包现状（暂未提供原生桌面包，可用 CLI）与 AGPL-3.0-only 源码/第三方许可入口；
  - 首页首屏与页脚主 CTA「下载桌面端（vX.Y.Z）」指向站内 `/download`（保留一键直链与 GitHub Releases 备用入口），转化路径更短更可信。

### 3.4 构建脚本、门禁与产物校验

- **`packages/neuro-book/vite.site.config.ts`**：
  - 根指向 `src/site/web`，输出 `dist/site/`，`assetsDir: "assets"`，`target: BROWSER_TARGETS`，配置 `manualChunks` 将 `HomepageDesk`（编辑器/Agent）与 `Monaco` 彻底拆到按需 chunk，主入口 chunk 严格与工作台物理隔离；
  - 启用 `build.license: { fileName: ".vite/license.json" }`；
  - `packages/neuro-book/package.json` 新增 `build:site`、`preview:site`、`check:site`、`sync:site-release` 脚本；
  - `packages/neuro-book/src/web/tailwind.product.css` 增加 `@source not "../site";`。
- **`packages/neuro-book/scripts/check-site-dist.ts`（产物门禁 `check:site`）**：
  - 断言 `dist/site/` 存在 `index.html`、`download/index.html`、`404.html`、`robots.txt`、`sitemap.xml`、`og-card.png`（1200×630）、`THIRD-PARTY-NOTICES.txt`、`LICENSE`；
  - 断言 **0 Lab 标记**（复用 `DEVELOPMENT_MARKERS`）、**0 本机绝对路径**、**首屏入口 JS 不含 ProseMirror / TipTap / Monaco / `marked`**；
  - 断言首屏入口 JS gzip 体积与总首屏关键资源预算（目标：首屏入口 JS gzip ≤ 90 KB，首屏图片总计在懒加载下 ≤ 550 KB）；
  - 断言所有 `dist/site/*.html` 都有 `<title>`、`meta[name=description]`、`link[rel=canonical]`、`meta[property="og:image"]` 与唯一 `<h1>`；
  - 同步在 `scripts/check-dist.ts` 断言桌面产品 `dist/web/` 不含 `src/site/` 标记（双向防串扰）。

### 3.5 VPS Nginx 静态部署与原子回滚（`packages/nb-site-server/deploy/`）

- 新增入库模板 `packages/nb-site-server/deploy/nginx/homepage.conf` 与文档节（`packages/nb-site-server/deploy/README.md` 新增“宣传首页（`neurobook.net`）静态发布与回滚”）：
  - **不改动全局 `stream.d` SNI 映射**，不改动 `account.neurobook.net`（`31444`）与 `telemetry.neurobook.net`（`31446`）和 80 端口 ACME 块；
  - 仅将 `/etc/nginx/conf.d/nb-site.conf` 中现有的 `neurobook.net` 301 `server` 块替换为独立静态站点 `server` 块（同听 `127.0.0.1:31444 ssl proxy_protocol`，沿用已有 `/etc/nginx/nb-site/tls/neurobook.net.{crt,key}`）；
  - 隐私与安全头对齐 `account.neurobook.net`：
    - `access_log off;`
    - `error_log /var/log/nginx/nb-site/homepage-error.log warn;`（自动受现有 `/etc/logrotate.d/nb-site` 的 3 天轮转保护）
    - `Strict-Transport-Security: max-age=31536000`
    - `X-Content-Type-Options: nosniff`、`Referrer-Policy: same-origin`、`Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'`（注：`blob:` 给活书桌图片预览，`data:` 给内联 SVG 图标）
    - `/assets/` 设 `Cache-Control: public, max-age=31536000, immutable`；HTML / `robots.txt` / `sitemap.xml` 设 `Cache-Control: no-cache`；
    - 启用 `gzip on` + `gzip_static on`（构建期同时预压缩 `.gz`，降低 1 核 VPS 实时压缩 CPU 消耗）；
    - `error_page 404 /404.html;`；精确路由 `/` → `/index.html`，`/download` → `/download/index.html`；
  - 主机目录布局：`/srv/nb-site-static/releases/<timestamp>-<sha>/`（保留近 3 份，超额清理），通过 `ln -sfn <releaseDir> /srv/nb-site-static/current.next && mv -Tf /srv/nb-site-static/current.next /srv/nb-site-static/current` 实现零中断原子发布与 1 秒原子回滚。

## 4. Spec 与文档改动

- `packages/nb-site-server/deploy/README.md`：追加 `neurobook.net` 静态官网目录结构、首次部署、原子发布与回滚命令。
- `packages/nb-site-server/deploy/nginx/homepage.conf`：新增静态官网 Nginx 模板。
- `packages/neuro-book/AGENTS.md`：补充 `src/site/web/` 目录约定与 `build:site` / `check:site` 门禁说明。
- 不修改任何产品运行行为 Spec（`site.operations`、`account.`、`telemetry.` 行为合同不变）。

## 5. 切片与执行顺序

### 前置收口（需开发者确认）
- **切片 0（分叉合流）**：将已验证完成的 `feat/w00056-t07-tab-reopen-with`（`86e451d41`）合入 `master`（使 `master` 具备右键「用其它编辑器重新打开」的 `tabId` 支持），随后基于最新 `master` 用 `nbdev worktree new w00056 t09` 创建干净实现 worktree `.worktree/w00056-t09-standalone-site`（分支 `feat/w00056-t09-standalone-site`）。

### 本地工程切片（可自主执行，不动远端与生产）
- **切片 1（迁出源码 + 去 Lab 宿主 + 独立 Vite 构建）**：对应 3.1、3.4。将定稿组件与 13 张资产迁入 `packages/neuro-book/src/site/web/`，剥离 `r19` 与 5 组 Lab 依赖，建 `vite.site.config.ts`、`tailwind.site.css`、`tailwind.product.css` 排除规则与 Lab 薄层 Fixture。
  - 自跑验证：`bun run --cwd packages/neuro-book build:site`、`bun test src/architecture.test.ts src/plugins/lab/web/component-index-model.test.ts`、`vitest run src/plugins/lab/web/fixtures/index.dom.test.ts`。
- **切片 2（首屏工作台懒加载 + `<main>`/`<h1>` 隔离 + 字体/SVG 内联）**：对应 3.2。新增静态 `DeskFacade.vue`（暗/昼高清关键帧 WebP）、异步拆包 `HomepageDesk.vue`、编辑器演示 `<h1>` 隔离、26 图标内联、按确认决定接入中文标题 WOFF2 子集。
  - 自跑验证：`build:site` 检查产物 chunk 分裂（入口不含 ProseMirror/Monaco），真浏览器测冷加载 LCP/CLS/INP 与首屏/试写切换。
- **切片 3（`/download` 页面 + `sync-release-manifest.ts` + 预渲染 SEO/OG/许可门禁）**：对应 3.3、3.4。完成 GitHub Releases 清单同步脚本、`/download` 页、静态预渲染（`/`、`/download`、`/404.html`、`robots.txt`、`sitemap.xml`、1200×630 `og-card.png`、`THIRD-PARTY-NOTICES.txt`、`LICENSE`）及 `check:site` 门禁。
  - 自跑验证：`bun run --cwd packages/neuro-book check:site`、`bun run --cwd packages/neuro-book build:web && bun run --cwd packages/neuro-book check:dist`、`NODE_OPTIONS="--max-old-space-size=4096" bun run --cwd packages/neuro-book typecheck`、`vite preview` 真浏览器端到端验收（夜/昼/390×844/离线禁外网/CSP 0 违规/Console 0 错误）。
- **切片 4（Nginx 部署模板与一键打包脚本）**：对应 3.5。新增 `packages/nb-site-server/deploy/nginx/homepage.conf`、预压缩 `.gz` 生成与产物打包脚本、更新 `deploy/README.md`，并在本地用 `nginx` 或静态服务验证路由、缓存头、404 与安全头。

### 生产发布切片（每步单取开发者明确授权）
- **切片 5（主分支合入与生产切流）**：
  1. 开发者审查预览并授权后，合入 `feat/w00056-t09-standalone-site` 到 `master`；
  2. 按开发者指定的 SSH/传输通道上传静态产物包到 VPS `/srv/nb-site-static/releases/<ts>-<sha>/` 并切换 `current` 软链；
  3. 打包备份 `/etc/nginx` → 将 `/etc/nginx/conf.d/nb-site.conf` 的 `neurobook.net` 301 块换为 `homepage.conf` 静态块 → `nginx -t` → `systemctl reload nginx`；
  4. 外部真实域名验证：`https://neurobook.net/`、`/download`、`/robots.txt`、`/sitemap.xml`、`/THIRD-PARTY-NOTICES.txt`、404、响应头（HSTS/CSP/Cache-Control/gzip）、真浏览器打开实测，同时核对 `https://account.neurobook.net/` 与 `https://telemetry.neurobook.net/` 零回归、`/var/log/nginx/nb-site/` 无访问日志。

## 6. 验收映射

| 验收目标 | 覆盖方式 |
|---|---|
| 产品 `dist/web/` 不含 `src/site/` 或 Lab，官网 `dist/site/` 不含 Lab/绝对路径 | `packages/neuro-book/scripts/check-dist.ts` + `scripts/check-site-dist.ts` + `src/architecture.test.ts` |
| 官网预渲染 HTML 具备唯一 `<h1>`、`<main>`、SEO/OG/JSON-LD、`robots.txt`、`sitemap.xml` | `scripts/check-site-dist.ts` 静态 HTML 断言 + 真浏览器 DOM 检查 |
| 首屏 0ms 清晰、首屏入口 chunk 不含 ProseMirror/Monaco、零 CLS 切换活工作台 | `scripts/check-site-dist.ts` chunk 扫描 + 真浏览器 `vite preview` 性能与交互实测（1440×900 夜/昼 + 390×844） |
| `/download` 准确呈现最新版本、MB 大小、真实 SHA-256、未签名放行说明与 AGPL 源码链接 | `scripts/site/sync-release-manifest.test.ts` 单测 + 真浏览器 `/download` 实测（含剪贴板拒绝回退） |
| 严格 CSP 下零控制台错误、零外链依赖（禁外网模拟下页面与字体/图标完整呈现） | 真浏览器 `vite preview` 带生产 CSP 头与网络拦截验证 |
| 线上 `neurobook.net` 正常服务且 `account.` / `telemetry.` / ACME 零受影响、零访问日志 | 切片 5 外部 `curl -sI` + 浏览器实测 + VPS 错误日志目录核对 |

## 7. 验证

- **实施中增量验证**：
  - 每片改动后仅跑对应测试：`bun test src/architecture.test.ts src/plugins/lab/web/component-index-model.test.ts`、`bun test src/site/`、`bun run build:site && bun run check:site`。
- **合入前全量验收门禁（跑一次）**：
  - `bun run --cwd packages/neuro-book build:site && bun run --cwd packages/neuro-book check:site`
  - `bun run --cwd packages/neuro-book build:web && bun run --cwd packages/neuro-book check:dist`
  - `bunx --cwd packages/neuro-book vitest run src/plugins/lab/web/fixtures/index.dom.test.ts`
  - `NODE_OPTIONS="--max-old-space-size=4096" bun run --cwd packages/neuro-book typecheck`（不与 Chromium 并行）
  - 针对 `dist/site/` 起本地静态服务（注入与 `homepage.conf` 一致的 CSP/缓存头），在真实无头 Chromium 中跑 `/` 与 `/download` 全量交互、LCP/CLS/INP、无外网离线字体/图标加载、夜/昼/390×844 截图肉眼复核。
  - 主工作区 `bun run docs:check && bun run governance:check`。
- **明确未验证边界**：
  - 真实 iOS Safari / Android 物理手机触控手感需上线后用真机抽查；
  - GitHub Release 自动触发部署流水线（若启用）在首次真实发版前仅以手动触发验证。

## 8. 测试分工

本任务测试范围集中（官网构建门禁、清单同步单测与静态预览浏览器验收），由主会话统一实施与验收，不拆分子代理写测试。

## 9. 不做与风险

- **不做**：
  - 不在静态宣传站加用户登录态、Cookie 或遥测埋点（零跟踪，无需另立网站隐私弹窗）；
  - 不在 `neurobook.net` 与 `account.neurobook.net` 之间合并容器或改写 `nb-site-server`；
  - 不做英文版国际化宣传页（当前仅中文，与 `account.neurobook.net` 一致）；
  - 不碰 VPS 上无关的 `llmlint` 过期证书与 `v2ray-agent`。
- **主要风险与对策**：
  - **风险 1：`HomepageDesk` 去 Lab 化遗漏事件或菜单** → 在真实 `vite preview` 完整跑通首屏俯冲、剧目切换、编辑器输入、选区菜单与右键切换源码，确保行为与 `t08` 验收版一致。
  - **风险 2：1 核 2 GB VPS 磁盘与 CPU 受限** → 静态产物预计总计仅 ~2–4 MB（含 `.gz`），保留 3 版不足 15 MB；Nginx `gzip_static on` 零实时压缩开销，且零常驻进程内存占用。
  - **风险 3：Nginx 配置误伤 `account.` / `telemetry.` / `xray`** → 不改 `stream.d`；改动前整包备份 `/etc/nginx`；修改后必须先 `nginx -t` 通过才 `reload`，失败立即恢复备份。
  - **风险 4：本机直连 VPS 通道未在 `~/.ssh/config` 登记** → 生产切流前由开发者确认 SSH 主机/跳板方式或由我交付完整自包含产物包 + 10 行上线脚本由开发者在 `pc-notype` 执行。
