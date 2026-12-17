---
schema: nbook.task/v2
taskId: t05-bilibili-x-media-fulltext
status: planned
updated: 2026-12-17
---

# B站页内扫码(WBI) + X静默GraphQL + 媒体防盗链缓存与RSS全文提取

## 目标与范围

落地 0 后台浏览器弹窗、本机与服务器完全同构的 B 站/X 登录态 Feed 采集插件，补齐受控防盗链图片本地缓存代理与 RSS 全文提取，并在渠道管理页接通扫码/Cookie 配置与真图/真正文渲染。

## 交付内容

1. **`cosmos.storage` v3 迁移与 `cosmos.media` 受控媒体缓存代理**
   - 干净升级 SQLite Schema 至 v3（`PRAGMA foreign_keys = OFF/ON` 12 步安全表重建 + `PRAGMA foreign_key_check` 核验），新增 `media_assets` 表，扩展 `sources.kind` 与 `items.source_kind` 支持 `bilibili`、`x`，为 `items` 增加 `platform_meta_json`；
   - 新增 `cosmos.media` 插件：受控图片入库校验 `http(s)`、光栅图片 MIME 与魔数（拒绝 SVG/HTML）、5 MiB 流式体积上限、超时及 SSRF 防线（初始主机与逐跳重定向校验），自动为 `hdslb.com`/`bilibili.com` 与 `twimg.com`/`x.com` 补齐防盗链 `Referer`；
   - 仅暴露只读 `GET /api/cosmos.media/assets/:id`，严禁任意 URL 开放代理。
2. **RSS 全文正文提取与封面图缓存（`cosmos.collectors.rss`）**
   - 新增 `fulltext.ts`，使用 `parse5` 在正文过短（`< 240` 字或截断词）或缺少封面图时按限速抓取 `webUrl`（2 MiB/超时/SSRF 防护），提取干净多段正文及 `og:image`/正文首图入库 `cosmos.media`；失败时优雅回退原摘要。
3. **`cosmos.collectors.bilibili`（纯 HTTP WBI + 页内二维码扫码，0 浏览器）**
   - 实现零依赖离线 SVG QR 编码器（`qr-svg.ts`）、`POST /auth/qrcode` + `GET /auth/poll` 扫码状态机、`SESSDATA`/`bili_jct`/`buvid3`/`refresh_token` 加密存入 `cosmos.secrets`（绝不落库明文或日志），支持探活与登出；
   - 实现标准 WBI 签名（按 UTC 日缓存 `img_key`/`sub_key`）与首页推荐（`rcmd`）+ 关注动态（`dynamic`）双流采集、防盗链高清封面入库及官方 AI 视频总结（`/x/web-interface/view/conclusion/get`）拉取。
4. **`cosmos.collectors.x`（纯 HTTP GraphQL 双流 + 强制防风控熔断，0 浏览器）**
   - `auth_token`/`ct0` 与可选代理加密存入 `cosmos.secrets`（永不回显明文），支持 `For You`（`HomeTimeline`）与 `Following`（`HomeLatestTimeline`）双流解析（含长推 `note_tweet`、引用推文与图文/视频封面入库）；
   - 强制低频轮询（≥30 分钟），遇 HTTP `401`/`403`/`429` 或业务码 `226`/`32`/`64`/`88`/`326` 立即熔断暂停并在 `cosmos.watchdog` 与渠道面板柔和提醒，零死循环重试。
5. **前端接入（渠道面板 + 真图/真正文渲染）**
   - 新增 `BilibiliChannelCard` 与 `XChannelCard`（均配同名 `.md` 契约），接入 `ChannelsPanel` 与 `workbench` 同步/探针链路；
   - 升级 `HeroFeature`、`MagazineCard` 与 `ArticleReader` 渲染本地 `cosmos.media` 封面与多图（无图退回纯排版卡，消除占位 SVG），展示 B 站视频元信息/AI 导读与 X 推文互动/引用结构，同步补齐 `zh-CN` / `en-US` 文案目录。

## 验证与门禁结果

- 代码合入点：`0477e63ed`（`feat(cosmos): w00068 t05 B 站页内扫码(WBI)、X 静默 GraphQL、受控媒体缓存与 RSS 全文提取`）
- `bun run --cwd packages/cosmos typecheck`（`tsc-native` + `vue-tsc-web` + `vue-tsc-browser-test`）：通过（0 错）
- `bun run --cwd packages/cosmos build`（服务端 + 前端）：通过
- `bun run governance:check`：通过（0 failures, 0 warnings）
- `bun run docs:check`：通过（0 failures, 0 warnings, 56 files）
- `bun run test:affected --package cosmos --with-consumers --package scripts`：全部通过
  - `cosmos` Bun 测试：129 pass / 0 fail（23 files，含 v2->v3 迁移、media 防盗链与 SSRF、RSS 全文提取、B 站扫码+WBI+AI 导读、X GraphQL+401/226 熔断、凭据防泄漏）
  - `cosmos` Vitest DOM 测试：32 pass / 0 fail（4 files，含 `CosmosChannelsAndMedia.dom.test.ts`）
  - `scripts` Vitest 测试：264 pass / 0 fail（26 files）
- 试玩服 `cosmos-live-preview-1`（`127.0.0.1:4600`）实测：
  - `GET /` 与 `GET /api/runtime/health` 均返回 HTTP 200；
  - `~/.local/share/cosmos-preview` 原有 7 个 RSS 源完整保留；
  - 手动触发少数派（`src_48b677115d4649acb6df`）实时采集：`fetched: 10, updated: 10`，成功拉出 72 段（4684 字）与 76 段（6904 字）完整正文，并经 `/api/cosmos.media/assets/:id` 返回 HTTP 200 真实 PNG/JPEG 封面图（首页 30 张卡片中已有 8 张带本地缓存封面图）。

## 当前状态

2026-12-17 已完成全部实现、离线测试、门禁验证、合入本地 `master` 及 `4600` 试玩服刷新验证。

## 下一步

无（已结单）。
