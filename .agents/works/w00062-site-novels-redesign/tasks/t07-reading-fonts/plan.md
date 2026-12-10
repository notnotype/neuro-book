# t07 实施计划：内置中文阅读字体

## Context

阅读设置的字体现在是“宋体 / 黑体”二选，宋体实际取系统的 Noto Serif CJK、思源宋体、苹果宋体等，用户机器上没有就退回别的字（`--font-display` 的回退链），不同平台长得不一样。开发者 2026-12-09 定：两款字体随 NeuroBook 桌面端与小说站内置，字体项改成宋体、楷体、黑体三选；核对许可、切片、桌面随包、站点按需加载。黑体仍用系统黑体（`--font-ui`），不内置。

## 技术选型

| 问题 | 选用 | 为什么、否决了什么 |
|---|---|---|
| 思源宋体来源 | npm 包 `@fontsource/noto-serif-sc`（OFL-1.1，Google Fonts 的切片，每个字重 102 片 woff2，400 字重合计约 4.7 MB） | 不把几十 MB 二进制提交进 Git；按 unicode-range 切好，浏览器只取页面用到的片。否决：自己用 pyftsubset 切（要自备字体源与流程，没有必要） |
| 霞鹜文楷来源 | npm 包 `lxgw-wenkai-screen-web` 的 `lxgwwenkaigbscreen`（1.530.0，字体 OFL-1.1、包 MIT，cn-font-split 切成 263 片、合计约 15 MB，只有常规字重，屏幕优化版，简体 GB 字符集） | 现成的切片与 CSS。否决：`@fontsource/lxgw-wenkai`（核对过，一个字重是整份 8.8 MB 不分片）；自己切（同上） |
| 字重 | 宋体取 400 与 700（正文与加粗、章名），楷体只有常规 | 楷体没有粗体，加粗由浏览器合成，章名在楷体下用常规字重；不引入 500、600，避免再翻倍体积 |
| 加载 | 字体 CSS 只在阅读器路由的懒加载块里引入（不进入口，不占访客入口的 gzip 上限）；`font-display: swap` | 缺省宋体首屏会先用回退字，字体到了再换，阅读器已监听 `document.fonts` 的 `loadingdone` 重排分页 |

## 关键设计

### packages/nb-reader

- 新增 `src/fonts.css`（导出为 `@notnotype/nb-reader/fonts.css`）：`@import` 宋体 400、700 的 `chinese-simplified-*.css` 与楷体的 `result.css`；包 `package.json` 加依赖 `@fontsource/noto-serif-sc`、`lxgw-wenkai-screen-web`（精确版本），在 `ACKNOWLEDGEMENTS.md` 加字体一节（名称、版本、许可、来源链接）；随字体带上的许可文本不删。
- `prefs.ts`：`ReaderFontFamily = "serif" | "kai" | "sans"`，`FONT_FAMILY_VALUES` 加 `kai`；旧存档的 `serif`、`sans` 照旧有效，不认识的值逐项回缺省（现有逻辑）。
- `ReaderStage.vue`：`--nb-reader-font-family` 三选：serif 取 `"Noto Serif SC"` 后接 `var(--font-display)`，kai 取 `"LXGW WenKai GB Screen"` 后接楷体系统回退（KaiTi、STKaiti、Kaiti SC）再接 `var(--font-display)`，sans 不变（`var(--font-ui)`）。具体 family 名以引入的 CSS 里声明的为准。
- `ReaderSettings.vue` 与 `locales`：字体项三个选项（宋体、楷体、黑体），文案进 zh-CN 与 en-US；`ReaderSettings.md`、`ReaderStage.md` 同步。
- 桌面端与站点各自在引入阅读器的地方引 `fonts.css`：`packages/nb-site-novels-web` 的阅读页（懒加载块）；`packages/neuro-book` 里用到 nb-reader 的地方（先查它在哪里用，只在阅读视图的块里引）。Lab 的阅读器场景同样要能显示。

### 站点服务端

- 静态资源响应头：字体文件是带哈希的构建产物，查 `nb-site-server` 对 `assets/` 的缓存头是否已是 `immutable`；不是就按现有规则补，并保持 3-Host smoke 与 SEO 路由不受影响。
- 站点 Spec 输出 14d 的字体一项改成“宋体、楷体、黑体”，并写明宋体与楷体随站点内置、按需加载、失败时回退系统字体。

### 桌面随包

- electrobun 随包的是前端构建产物，字体随构建输出进去；核对 `packages/neuro-book` 的构建输出里字体文件在、体积增加（预计约 25 MB 的 woff2，不可再压）写进交付说明；`desktop` 的发布冒烟与安装包大小门禁（如有）对得上。

## 切片

1. 引入依赖与 `fonts.css`，三选字体、设置项、文案、`.md`，nb-reader 单测（偏好取值、设置项、舞台字体变量）与 Lab 场景（三种字体）。
2. 站点与桌面接入、站点 Spec、`ACKNOWLEDGEMENTS.md`、缓存头核对、构建体积核对（入口 gzip 上限测试不变）。

## 验收映射

站点 Spec 输出 14d（字体项）→ nb-reader 的 `prefs.test.ts`、`ReaderSettings.dom.test.ts`；字体回退与重排 → `ReaderStage.dom.test.ts` 已有的 `loadingdone` 用例加一例；站点构建产物含字体文件与入口 gzip 不变 → `tests/build.test.ts`；真实浏览器里三种字体渲染不同 → e2e `reader.e2e.ts` 加一条（读 computed `font-family` 与 `document.fonts` 加载状态，不做截图比对）。

## 验证

`bun run typecheck`（nb-reader、nb-site-novels-web、neuro-book）、nb-reader 与站点前端 vitest、`governance:check`、`docs:check`、站点前端 `build.test.ts`；reader 与 shell 两个 e2e 文件；在 390 宽与桌面宽各截一张三种字体的阅读页对比（亮色）。未验证：真机弱网下首屏字体切换的观感。

## 不做与风险

- 不内置黑体；不做字体预加载与子集化到作品文本（切片已按字符频率分，够用）。
- 站点单页只会用到当前字体的切片；但楷体 263 片里常用字落在哪些片、首屏要拉多少片没有实测，实施时在真实浏览器里统计一章的请求数与字节，写进交付说明。
- 许可：两款字体都是 SIL OFL 1.1，允许随软件再分发与子集化；楷体的保留字体名条款允许重编译版继续使用“霞鹜”“LXGW”，包里已按此发布；仍在 `ACKNOWLEDGEMENTS.md` 写明来源与许可。
