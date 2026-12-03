---
schema: nbook.task/v2
taskId: t09-standalone-site-and-launch
status: done
updated: 2026-12-03
---

# 独立静态官网构建工程与 neurobook.net 生产发布（Step 3–Step 6）

## 目标与范围

承接 [t08](../t08-commercial-polish/README.md) 完成的首页精修，落地商业站上限路线图的 **Step 3 – Step 6**，产出可直接部署至 `https://neurobook.net/` 的独立静态官网工程：

- **Step 3（独立静态官网构建包，脱离 Lab 外壳）**：新建独立构建入口（仅依赖公开 UI/品牌资产与预渲染静态 HTML），将工作台内示例 `<h1>` 从首页文档大纲隔离，补齐 `<title>`、`meta description`、OpenGraph/社交分享图、正式 favicon、`canonical`、`robots.txt`、`sitemap.xml`、`SoftwareApplication` JSON-LD、首页中文标题极小 WOFF2 字集（复用 `nb-ui` 已有 OFL `Fraunces` Latin 子集），以及 AGPL 对应源码与依赖许可构建门禁。
- **Step 4（首屏工作台懒加载 + Core Web Vitals 实测）**：首屏默认渲染轻量静态高保真关键帧，真实 `HomepageDesk` 拆为独立异步 chunk（近视口低优先级预取或用户点击“进入试写”挂载，带显式试写提示与退出开关）；在冷缓存与中低端手机实测 LCP ≤ 2.5s / INP ≤ 200ms / CLS ≤ 0.1 与 WCAG AA。
- **Step 5（自动同步的官方 `/download` 发布清单）**：基于 GitHub Releases 实际资产与 `SHA256SUMS` / `SHA256SUMS-macos` 在 CI 中自动生成版本化下载清单（含架构、包大小、校验和、签名状态与安装指引），避免手写版本号漂移与 macOS 缺包 404。
- **Step 6（`neurobook.net` 独立静态 vhost 原子切流）**：在 VPS Nginx 配置 `neurobook.net` 独立静态 root（HTTPS/HSTS、Brotli/Gzip、immutable hash、404、无访问日志对齐隐私政策），验证不触碰 `account.neurobook.net` OIDC 与 `telemetry.neurobook.net`，经开发者逐项授权后原子切流上线。

合同：行为合同未变（静态宣传站工程不修改 `account.neurobook.net` 身份接口与 `telemetry.neurobook.net` 遥测合同；如需埋点度量另立独立 Spec）。
前置依赖：[t08](../t08-commercial-polish/README.md) 定稿并完成分支收口。

## 当前状态

2026-12-03 已完成全部切片 0–5 并正式上线 `https://neurobook.net/`：

- 代码合入本地 `master`（合并提交 `c054d9dc7`，包含 `09cb8fed3c` 独立静态官网构建/懒加载活工作台/下载清单/预渲染门禁、`c6c7c10d28` Nginx 模板与原子部署脚本）；尚未 `git push` 至远端。
- VPS（`dmit` / `64.186.225.48`）静态产物已原子发布至 `/srv/nb-site-static/current -> /srv/nb-site-static/releases/20261203T041114Z-2962661`，`/etc/nginx` 全量备份保存于 `/root/nginx-backup-20261203T041119Z.tar.gz`，`/etc/nginx/conf.d/nb-site.conf` 已将 `neurobook.net` 切换为静态官网并经 `nginx -t && systemctl reload nginx` 生效。
- 外部 HTTPS、安全响应头、`gzip_static`、`account.neurobook.net` / `telemetry.neurobook.net` 零回归、VPS 零访问日志及真实无头 Chromium 线上实测均已通过。

## 下一步

本 Task 已收口。后续可选：经开发者授权后将 `master` 推送至远端，以及上线后在真实 iOS Safari / Android 物理手机上抽查触控体验。
