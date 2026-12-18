---
schema: nbook.task/v2
taskId: t09-settings-center-v2
status: planned
updated: 2026-12-18
---

# Cosmos 设置中心 2.0 全面升级（字体排版 / nb-markdown 编辑器 / 多套纸墨主题 / 网络代理分流 / 数据维护）

## 目标与范围

将 Cosmos 设置中心全面升级为 7 分组 2.0 工作区：复用 `@notnotype/nb-markdown` 公开导出实现记忆文档富文本/源码双模编辑器、新增界面字体排版与精读/画廊密度偏好、扩展 5 套昼夜纸墨主题与动效偏好（联动安全 HTML 沙箱）、落地全局与分渠道网络代理分流（SecretStore 加密凭据 + 回环铁律 + 一键测速）以及数据存储统计/缓存清理/全渠道同步历史/记忆备份导出，合入本地 `master` 并刷新 `4600` 预览服务。

合同：延续 R11-B 双浮岛与 R12-B 主浮岛全幅设置工作区视觉规范，扩展 `cosmos.network` / `cosmos.media` / `cosmos.workbench-shell` 后端接口与 `cosmos.settings` 持久化偏好，零破坏性变更。

## 当前状态

2026-12-18 已完成设置中心 2.0 全栈升级并快进合入本地 `master`（功能提交 `0dac0fe03`），刷新 `4600` 实时预览服务并实机验收通过。

### 交付内容
- **复用 `@notnotype/nb-markdown` 升级记忆文档编辑器**：
  - 在 `packages/cosmos` 中登记 `@notnotype/nb-markdown/locales` 目录并通过 `defineAsyncComponent` 按需加载 `MemoryRichEditor.vue`（打包独立 chunk `MemoryRichEditor-*.js`，不进入首屏包体）；只走 `@notnotype/nb-markdown` 公开导出（`./language`、`./editor`、`./host`、`./chip`、`./markdown.css`、`./locales`）；
  - 替换 `SettingsProfileSection.vue` 原有 `<Textarea>`，提供纸墨风格极简工具栏（H1–H3、加粗、斜体、行内代码、无序/有序列表、引用、代码块、内联链接条、撤销/重做）与「所见即所得 / Markdown 源码」双模切换；
  - 支持顶部无缝切换编辑 `memory/PROFILE.md`、`memory/notes.md`、`memory/vocab.md`，完整保留脏态徽章、字数/行数统计、冲突提示、重新加载、`Ctrl+S` / `Cmd+S` 保存与一键追加提示。
- **字体与阅读排版设置（`shared/preferences.ts` + `SettingsAppearanceSection.vue`）**：
  - 全局界面字号档位：标准（14px）/ 舒展（15px，推荐默认）/ 宽松（16px），同步提升设置中心与画廊卡片正文字号比例；
  - 内置 4 组中英混排字体预设（现代无衬线、杂志衬线、书卷全衬线、清晰等宽）并支持输入任意本机已装字体名覆盖，内置即时排版预览条；
  - 支持精读正文字号（15px–22px 步进与滑块）、精读行高（1.6 / 1.75 / 1.9）、精读正文版宽（680px / 780px / 900px）与信息流卡片密度（舒展 / 紧凑）；
  - 通过 `cosmos.settings`（`ui.preferences`）持久化，并在 `boot.ts` 挂载前无闪烁应用至 CSS 变量。
- **5 套精选昼夜纸墨主题与动效偏好（`shared/palette.ts` + `shared/safe-html/sandbox.ts`）**：
  - 明暗策略支持跟随系统（`system`）/ 昼间（`light`）/ 夜间（`dark`）；
  - 昼间 3 套：`warm-paper`（温润沙白，默认）、`xuan-parchment`（宣纸暖羊皮）、`editorial-mist`（冷雾编辑室）；夜间 2 套：`warm-vinyl`（暖黑胶暗房，默认）、`deep-pine`（深松墨夜）；安全 HTML 简报沙箱（`SafeHtmlBriefFrame.vue`）同步跟随换色；
  - 动效偏好支持标准动效 / 减少动效，生效于 `--motion-*` 变量并可显式覆盖 `prefers-reduced-motion`。
- **网络与代理可视化配置与分渠道分流（`cosmos.network` + `SettingsNetworkSection.vue`）**：
  - 支持全局代理模式（跟随环境/系统 / 自定义代理 / 强制直连）与 HTTP / HTTPS / SOCKS5 / SOCKS4 协议（含零外部依赖 RFC 1928/1929 SOCKS5 隧道 `socks-fetch.ts`）；代理账号密码加密存入 `SecretStore`，页面与接口永不回显明文密码，未显式配置时兼容 `HTTP_PROXY` / `HTTPS_PROXY`；
  - B 站、X、RSS、媒体图片缓存四渠道接入 `fetchForChannel`，各自可选跟随全局 / 独立代理 / 强制直连（独立代理凭据同走 `SecretStore`）；
  - 守牢回环铁律：`127.0.0.1`、`localhost`、`::1` 在任何全局或渠道代理下恒定直连，保护本机 QQ LLBot；
  - 新增 `GET/PUT /api/cosmos.network/config` 与 `POST /api/cosmos.network/test` 一键出口测速接口，前端即时展示连通状态、脱敏代理 origin 与耗时（ms）。
- **数据与维护设置（`cosmos.media` + `cosmos.workbench-shell` + `SettingsMaintenanceSection.vue`）**：
  - 新增 `GET /api/cosmos.workbench-shell/maintenance/overview`、`GET /api/cosmos.workbench-shell/maintenance/memory-backup?format=json|markdown` 与 `GET /api/cosmos.media/stats`、`POST /api/cosmos.media/prune`；
  - 展示本机数据目录路径、SQLite（含 WAL）体积与条目计数、媒体缓存磁盘体积与条目数；支持一键清理过期或全部图片缓存（返回释放体积与清理文件数）、一键全渠道立即同步及近期脱敏同步历史/错误摘要，以及一键导出 `memory/` JSON/Markdown 备份。

### 验证证据
- `bun run governance:check`：0 failures / 0 warnings；`bun run docs:check`：0 failures / 0 warnings（57 files checked）；
- `bun run --cwd packages/cosmos typecheck`：3 份 tsconfig 全部 0 errors；`bun run --cwd packages/cosmos build`：server + web 成功（`MemoryRichEditor` 独立按需 chunk）；
- `bun run test:affected --package cosmos --with-consumers --package scripts --typecheck`：全绿（cosmos Bun 133 pass + Vitest 36 pass + scripts 264 pass，合计 433 pass / 0 fail）；
- Playwright 真实 Chrome 浏览器（`1440×900` 与 `1180×800`）逐页实测与逐张读图核验：覆盖 5 套纸墨主题、字号与自定义字体预览、`nb-markdown` 富文本/源码双模编辑与保存、网络代理配置与加密凭据不回显、数据维护统计与清理，确认 0 console/page/network 错误、0px 水平溢出、0 非对称边框与 `<hr>`、双浮岛 20px/22px 真圆角清晰；
- `4600` 实时试玩服务（`systemctl --user restart cosmos-live-preview-2`）：`http://127.0.0.1:4600/` 与 `/api/runtime/health` 均返回 HTTP 200，保留 `~/.local/share/cosmos-preview` 既有数据与 7 条 RSS 源，实机浏览器复验全设置子页与出口测速（`HTTP 200 · 747 ms`）均 0 报错。

## 下一步

无，任务结项。
