# README 用的图片

根 README（中、英）与应用包的 npm 页面引用这里的图片。标志与心情图都是品牌成品（[`brand/logo/06-production/`](../../../brand/logo/06-production/index.html)）的复制件，均不手改：要换标志造型或配色，改 [`brand/logo/tools/`](../../../brand/logo/README.md) 再重新导出、复制过来（同 [`packages/neuro-book/src/ui/brand/README.md`](../../../packages/neuro-book/src/ui/brand/README.md)）。

| 文件 | 来源 | 用法 |
| --- | --- | --- |
| `hero-zh.webp`、`hero-zh-dark.webp`、`hero-en.webp`、`hero-en-dark.webp` | 由 [`hero/template.html`](hero/template.html) 与 [`hero/render.ts`](hero/render.ts) 组合标语与真实界面截图渲染（2560×1280，2:1 WebP） | 根 README 首屏 2:1 Hero Banner（按 `prefers-color-scheme` 切换明暗） |
| `neurobook-lockup-horizontal-badge.svg` | 品牌成品 `svg/lockup/neurobook-lockup-horizontal-badge.svg` | 应用图标加字标，浅色底首选；用于根 README 顶栏与 npm 包页面 |
| `neurobook-lockup-horizontal-reversed.svg` | 品牌成品 `svg/lockup/neurobook-lockup-horizontal-reversed.svg` | 标志加字标，深色底；用于根 README 顶栏与 npm 包页面 |
| `neurobook-lockup-horizontal-color.svg` | 品牌成品 `svg/lockup/neurobook-lockup-horizontal-color.svg` | 历史保留，供已发布 npm 包页面外链兼容 |
| `mood-write.webp`、`mood-idea.webp` | 品牌成品 `png/moods/` 的 128 像素版 | 写插件与路线图章节旁的点缀 |
| `bookshelf.webp`、`workbench.webp`、`world-engine.webp`、`plot-secrets.webp` | 基于 0.19.1 生产构建与隔离样本（[`canon-sample.ts`](../../../packages/neuro-book/scripts/canon-sample.ts) 生成的《星瑕》及样本作品《长夜行》）截取的浅色界面，转 WebP | 核心能力展示与浅色 Hero 模板素材 |
| `bookshelf-dark.webp`、`workbench-dark.webp`、`world-engine-dark.webp`、`plot-secrets-dark.webp` | 同上样本在深色外观（`nbook.workbench/appearance: "dark"`）下截取的深色界面，转 WebP | 核心能力展示（深色模式切换）与深色 Hero 模板素材 |
| `world-engine-timeline.gif`、`world-engine-timeline-dark.gif` | 同上样本在 1280×740 下采集的时间线切换序列（最初 → 第 1 章末尾 → 第 2 章末尾 → 点击存款查看变更来历），经 `ffmpeg` 调色板优化输出（1080×624） | 世界引擎动态演示（按 `prefers-color-scheme` 切换明暗） |

## 重新渲染 Hero Banner

更新截图或调整文案后，在仓库根目录执行：

```sh
bun docs/images/readme/hero/render.ts
```

脚本会用 Playwright 以 2 倍像素比加载 `hero/template.html` 并经 `ffmpeg` 输出四张 WebP。

许可：这些图片不按 AGPL 提供，保留所有权利，见 [BRAND.md](../../../BRAND.md)（开发者 2026-12-01 定，取代 2026-10-27“随仓库按 AGPL 提供”的决定）。
