# README 用的图片

根 README（中、英）与应用包的 npm 页面引用这里的图片。界面图由脚本从真实的应用里拍，不手工截、不修图；标志与心情图是品牌成品（[`brand/logo/06-production/`](../../../brand/logo/06-production/index.html)）的复制件，要换造型或配色，改 [`brand/logo/tools/`](../../../brand/logo/README.md) 再重新导出、复制过来（同 [`packages/neuro-book/src/ui/brand/README.md`](../../../packages/neuro-book/src/ui/brand/README.md)）。

## 重拍

在仓库根目录：

```sh
bun install
bun run --cwd packages/neuro-book build
bun docs/images/readme/capture.ts        # 全部界面图，亮暗各一套
bun docs/images/readme/hero/render.ts    # 四张 Hero 封面（hero-desk-*），用上一步的新版写作景 workbench
```

需要 Chrome（或 Chromium）与 `ffmpeg`。[`capture.ts`](capture.ts) 起生产构建的后端，作品是仓库自带的样本《星瑕》，状态根与作品都在系统临时目录里，拍完删掉，不碰用户自己的数据。模型的回复是写在脚本里的，不联网、不花钱；读写作品的工具调用是真的。

| 参数 | 作用 |
| --- | --- |
| `--only causal-net,agent` | 只拍这几张，名字见下表 |
| `--theme light` | 只拍一种外观 |
| `--app <目录>` | 换用另一个检出的 `packages/neuro-book`（要先构建好），用来预拍没合入的功能 |
| `--out <目录>` | 写到别处，不覆盖这里的图 |

一张失败不影响别的，最后列出失败的并以 1 退出，失败时的画面留在 `<out>/failed/`。这个检出还没有的功能（例如时间轴）会写明“跳过”，**跳过不算拍过**，定稿时输出里不应该有。机器忙时页面加载会超时，先等负载降下来。

拍完逐张看过再提交：字有没有被截断、有没有报错提示、亮暗是不是同一个画面、alt 写的和图上是不是一回事。README 改了某一节的说法，也要回来核对它的图。

## 清单

每张界面图都有亮、暗两份：`<名字>.<扩展名>` 与 `<名字>-dark.<扩展名>`，README 里用 `<picture>` 按 `prefers-color-scheme` 切换。

| 名字 | 格式与尺寸 | 画面 | 用在哪里 |
| --- | --- | --- | --- |
| `scenes` | GIF，1280×760 | 写作、设定、因果、编排、Agent 五景依次切换，再换到 IDE | “五景”一节 |
| `world-engine-timeline` | GIF，1280×760 | 人物档案卡从最早一处逐章往后换，再点开“存款”的来历 | “世界引擎”一节 |
| `story-timeline` | WebP，2880×1720 | 因果景第五个页签“时间轴”：自定义历法，选中一拍看它的时间与来处 | “故事时间”一节 |
| `causal-net` | WebP，2880×1280 | 因果景的因果网 | “因果、伏笔与知情”一节 |
| `foreshadowing`、`knowledge` | WebP，2480×1680 | 因果景的伏笔轴与知情表 | 同上，左右并排 |
| `inline-ai` | WebP，2880×1720 | 写作景里改一句，新旧逐字对照 | “写前简报、稿上改写、写后体检”一节 |
| `agent`、`codex` | WebP，2240×1520 与 2480×1680 | Agent 景里和星璃聊剧情；Codex 视图读一章 | “能动手的 Agent”一节，左右并排 |
| `roleplay` | WebP，2880×1720 | 扮演场景与右侧“此刻” | “扮演剧场”一节 |
| `bookshelf` | WebP，2880×1040 | 书房：今日字数、最近写到、作品卡片（“放在”一行的临时目录换成 `~/NeuroBook`） | “书房与开书”一节 |
| `workbench`、`world-engine` | WebP，2880×1720 | 写作景加“本章剧情”；人物档案卡 | `workbench` 用于 Hero 封面；`world-engine` 用于核心体验网格 |

其余图片：

| 文件 | 来源 | 用在哪里 |
| --- | --- | --- |
| `hero-desk-zh.webp`、`hero-desk-en.webp` 与各自的 `-dark` | [`hero/template.html`](hero/template.html) 经 [`hero/render.ts`](hero/render.ts) 渲染，2400×1260 | 根 README 首屏封面 |
| `hero-zh.webp`、`hero-en.webp` 与各自的 `-dark` | 旧版 2560×1280 横幅 | 已发布的 npm 页面与历史外链仍在引用，别删 |
| `neurobook-lockup-horizontal-badge.svg` | 品牌成品，应用图标加字标 | 浅色底的 README 顶栏与 npm 页面 |
| `neurobook-lockup-horizontal-reversed.svg` | 品牌成品，标志加字标 | 深色底的 README 顶栏 |
| `neurobook-lockup-horizontal-color.svg` | 品牌成品 | 已发布的旧 npm 页面还在引用，别删 |
| `mood-write.webp`、`mood-idea.webp` | 品牌成品 `png/moods/` 的 128 像素版 | “写插件”与“路线图”旁的点缀 |

`codex` 用的是测试里的假 Codex：协议、读文件的工具调用与界面是真的，模型名写成中性的“Codex”，回复是脚本里写好的一句。其余各处的 AI 回复同样是写好的示例。

## 许可

这些图片不按 AGPL 提供，保留所有权利，见 [BRAND.md](../../../BRAND.md)（开发者 2026-12-01 定，取代 2026-10-27“随仓库按 AGPL 提供”的决定）。
