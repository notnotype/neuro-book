# 05 开源件调研：文档站能直接用什么

查询日期 2026-12-20。星数、许可证、最近推送来自 `gh api repos/<owner>/<repo>`，版本与发布日期来自 `npm view`。没看到的地方明说"没查到"。
结论先放在最后一节"结论表"，前面是证据。

## 1. 站点框架

| 框架 | 最新发布 | 许可 / 星数 | 在 Markdown 里写 Vue | 外观自由度 | 备注 |
|---|---|---|---|---|---|
| VitePress 1.6.4 / 2.0.0-alpha.21 | 1.6.4：2025-08-05；2.0 alpha.21：2026-10-25 | MIT / 1.86 万 | 原生支持：每个 .md 编译成 Vue 单文件组件，可直接写 `<MyDemo/>`，可全局注册 | 很高：默认主题可整个换掉，自己写布局 | 2.0 还是 alpha，但主干 2026-12-07 仍在提交 |
| Nuxt Content 3.17 / Docus 5.15 | 2026-11-17 / 2026-11-25 | MIT / 3684、3142 | 用 MDC 语法 `::comp{prop="x"}`，不是标准 Markdown，用到的组件要全局或放 `components/content/` | 中：Docus 外观靠 Nuxt UI，想自画要绕开主题 | 要静态产物用 `nuxi generate`；Content 3 会把 SQLite 用 WASM 载入浏览器 |
| Starlight 0.43.3（Astro） | 2026-12-11 | MIT / 9770 | 用 MDX + `@astrojs/vue` 岛屿，要写 `client:load` 之类指令；不是 Vue 原生 | 中：靠覆盖组件，Astro 另有一套模板语言 | 内置 Pagefind 搜索，生态好；但我们的小组件是 Vue，要多一层 Astro |
| VuePress 2.0.0-rc.33 | 2026-11-25 | MIT / 2834 | 原生 Vue（和 VitePress 同族） | 高 | 一直是 rc，生态靠 vuepress-theme-hope（2540 星，2026-12-17 仍推送）；比 VitePress 小 |
| Fumadocs 17.0.3 | 2026-12-20 | MIT / 13867 | 不支持：官方写"The documentation framework for React"，框架列出 Next.js、React Router、TanStack Start、Waku、Astro，没有 Vue/Nuxt | — | 没有 Vue 版（只看了官方文档首页，没发现 Vue 相关页面） |

来源：[VitePress 在 Markdown 里用 Vue](https://vitepress.dev/guide/using-vue)、[Nuxt Content MDC](https://content.nuxt.com/docs/files/markdown)、[Nuxt Content 静态部署](https://content.nuxt.com/docs/deploy/static)、[Docus 介绍](https://docus.dev/en/getting-started/introduction)、[@astrojs/vue](https://docs.astro.build/en/guides/integrations-guide/vue/)、[Fumadocs 文档](https://www.fumadocs.dev/docs)、各仓库 `gh api`。

### 对 Vite 与 Tailwind v4 的支持（实查）
- VitePress 2.0.0-alpha.21 依赖 `vite ^8.3.4`、`vue ^3.5.43`、`@vitejs/plugin-vue ^6`、shiki 4；1.6.4 还停在 `vite ^5.4`。主干 package.json 是 vite ^8.4.1。Vite 8 用 Rolldown 打包，所以 2.0 能直接吃到新构建速度，1.x 不行。（`npm view vitepress@next dependencies`）
- Tailwind v4：`@tailwindcss/vite` 4.3.5 的 peer 写 `vite ^5.2||^6||^7||^8`，所以 VitePress 1.x 与 2.0 都能装。接法是把 `tailwindcss()` 放进 VitePress 配置的 `vite.plugins`，样式写在自己主题的 css 里。社区文章 [Using Tailwind in VitePress](https://paulvandermeijs.pages.dev/articles/2025/06/using-tailwind-in-vitepress) 给出了这套接法，并提醒 Tailwind 的 preflight 重置样式会碰到 VitePress 默认主题。我们自己写主题，不用默认主题，这个冲突基本不存在。（我没在本机装 Tailwind 实测，只查了依赖与文章。）
- VitePress 官方文档说明：纯 Markdown 部分会从 JS 里剔除、不水合，只有动态部分计入体积；所有 Vue 用法必须能服务端渲染；组件名要带连字符或 PascalCase，否则会被包进 `<p>` 引起水合不一致。

### 中文搜索（官方文档 + 本机实测）
- VitePress 本地搜索用 MiniSearch：[默认对中日文用 `Intl.Segmenter` 分词](https://vitepress.dev/reference/default-theme-search)，可用 `miniSearch.options.tokenize` 换掉。MiniSearch 7.2.0（MIT，6241 星），最近推送 2025-09-16，更新不勤，但够用。
- Pagefind 1.6.0（MIT，5634 星，2026-11-01 发布）：[官方文档](https://pagefind.app/docs/multilingual/)写明支持中文分词（页面标 `zh`），不做词干；分词要用 extended 版，`npx pagefind` 默认就是。

### 本机实测：中文搜索
在最小站里（4 页中文，`lang: zh-CN`）：
- **Pagefind 1.6.0**：`bunx pagefind --site <产物目录>` 约 0.02 秒建好索引，识别为 `zh-cn`。在 Node 里加载生成的索引，搜“分词”“搜索”“齿轮”“点击发布”都命中正确页面；“交互演示”“计数”搜不到，正是因为它们在 `<llm-only>` 里、人看的 HTML 里本来就没有（符合预期）。它按整页 HTML 建索引，默认把页头页脚也算进去，要加 `data-pagefind-body` 限定正文。
- **MiniSearch 7.2.0 + `Intl.Segmenter`**（VitePress 本地搜索的默认做法，我用同样的分词在 Node 里复现，不是在 VitePress 页面里点出来的）：“分词”“搜索”“齿轮”“发布”命中正确。但 Node 的分词把“文档站”拆成单字“文|档|站”，多词查询是“或”关系，所以“文档站的搜索”把含“的”的无关页也搜出来，会有噪声。
- 结论：两者都能用。Pagefind 分词更像样、索引分片按需下载，页面多时体积友好；VitePress 本地搜索零配置、界面现成，但我们自己画外观时要自己写搜索框，两者都要自己写框（Pagefind 也可用它的 `@pagefind/default-ui` 或自己调用 JS 接口，如上面我在 Node 里的调法）。

### 推荐
**VitePress**（先用 1.6.4 稳定版还是 2.0 alpha，见下面的取舍）。理由：
1. 唯一"标准 Markdown + 原生 Vue 组件"的一条路：`<MyDemo/>` 直接写，不用 MDC 或 Astro 岛屿指令。
2. 主题可整个换：我们自己画外观，用 `theme/index.ts` 自己写布局最省事。
3. 静态产物、自带 sitemap 配置、本地搜索（含中文分词）。
4. 和我们仓库技术栈一致（Vue 3 + Vite），Vite 8 / Tailwind v4 都兼容。
5. 周边插件多（llms、demo、mermaid、分组图标等，见第 2 节）。
风险：2.0 仍是 alpha（alpha.18 到 alpha.21 约每月到每两月一版，仍无稳定版）。取舍：先在 1.6.4 起手，或直接上 2.0 alpha 并锁版本。1.6.4 是 2025-08-05 发布的，已有 16 个多月没有新的稳定版，主要精力在 2.0。**这一点建议开发者拍板**，我倾向锁版本直接上 2.0 alpha.21（因为我们要的东西不碰它的边角，且贴合 Vite 8）。
第二选择：VuePress 2（rc，生态小）；Starlight 在搜索和 llms 上最省心，但小组件要写成 Astro 岛屿，和我们的 Vue 库多一层。Nuxt Content/Docus 太重（Nuxt 全家桶 + WASM SQLite），自由画外观要绕开 Nuxt UI。

## 2. VitePress 插件与演示块

### 2.1 vitepress-plugin-llms 实测（本机最小站，VitePress 2.0.0-alpha.21 + 插件 1.15.0）
插件：[okineadev/vitepress-plugin-llms](https://github.com/okineadev/vitepress-plugin-llms)，MIT，423 星，2026-12-17 仍推送，npm 1.15.0（2026-11-10 发布）。README 称 Vite、Vue.js、Vitest、Rolldown 等站在用（我没逐站核对）。

它做三件事（看了 README 与 dist 源码）：
1. 构建时把每页 .md 处理后放到站点根，生成 `llms.txt`（目录，带 frontmatter 的 `description`）和 `llms-full.txt`（全文合集）。
2. 提供全局组件 `CopyOrDownloadAsMarkdownButtons`：复制本页 Markdown、下载、"在 ChatGPT / Claude 打开"。标签文字可用 `themeConfig.llms` 改成中文（实测已改）。
3. 提供 `<llm-only>`（只给模型看）和 `<llm-exclude>`（只给人看）两个标签。

按钮的真实行为（读源码）：复制 = 在浏览器里 `fetch` 本页对应的 .md 再写剪贴板，所以必须已部署出 .md。"在 AI 里打开" = 打开 `https://chatgpt.com/?hints=search&prompt=` 或 `https://claude.ai/new?q=`，后面接一句固定英文"Read from <本页 .md 地址> so I can ask questions about it."。**默认只有 ChatGPT 和 Claude，没有 Gemini**；`aiProviders` 可在自己写界面时用 `useCopyOrDownloadAsMarkdownButtons()` 传入（类型注释里的例子就是加 Gemini `https://gemini.google.com/app?q=`，我没验证 Gemini 页面是否真接受 `q` 参数）。固定那句提示词不能改，要改就自己写 `openInAI`（几行代码）。因为 AI 站点要能访问到 .md，部署前（或本机）用不了。

**实测：组件在生成的 .md 里变成什么**（`bun add` 默认不信任脚本，构建 4 到 6 秒）：

| 源文件写法 | 生成的 .md |
|---|---|
| 单独一行 `<MyDemo />` | 整个消失，不留痕迹 |
| `<StepBox :n="1">` 里面紧贴写文字（标签与文字之间没有空行） | **标签连同里面的文字一起消失**（实测"点左下角的齿轮"丢了） |
| 同上，但标签前后各空一行 | 标签消失，**文字保留**（"点右上角发布…"留下） |
| 普通 HTML 块 `<div>…</div>` | 整块消失 |
| `<UnknownThing/>`（没注册的组件） | 消失；构建照样通过，没有报错 |
| `::: tip` 容器 | 原样保留 `::: tip …` 写法 |
| `<llm-only>` 里的文字，不隔空行 | **丢了**（文字被当成 HTML 一起删，和 README 示例不一致，应是插件的坑） |
| `<llm-only>` 前后与内部都隔空行 | 标签去掉，文字保留，可以放我们写的说明 |
| `<llm-exclude>…</llm-exclude>`（隔空行包住 `<MyDemo/>`） | 整段删除 |
| 行内 `<llm-only>一句话</llm-only>` | 保留"一句话" |
| `index.md`（首页） | 默认不进 llms.txt（`excludeIndexPage` 默认真） |

原因（源码 `createMarkdownProcessor`）：先按标签展开/删除，再因 `stripHTML` 默认开启，把所有 HTML 节点整个删除；不隔空行时整个块是一个 HTML 节点，展开后的文字也被一起删。

**怎样换成我们写的文字说明（推荐写法）**：
```md
<llm-exclude>

<MyDemo />

</llm-exclude>

<llm-only>

（交互演示：一个按钮，每点一次计数加一。）

</llm-only>
```
注意标签前后与内部都要空行。更省事的做法是写一个我们自己的 `Demo` 包装组件，在 Markdown 里统一写成上面的形式，并加一条检查：生成的 .md 里不能出现孤立的"演示"位置而没有文字说明（见第 5 节）。教程步骤类组件把正文放在空行隔开的 Markdown 里，自然能留进 llms 文件。
其他选项：`stripHTML: false` 可保留 HTML 原文（我没试，会把 Vue 标签留给模型，不推荐）；`ignoreFiles` 可排除页面。我没试 `transform` 类钩子，README 里没看到自定义组件替换的专用钩子。

### 2.2 其他 VitePress 插件（npm 查询 2026-12-20）
| 包 | 用途 | 许可 / 版本 / 最近发布 | 评价 |
|---|---|---|---|
| [vitepress-demo-plugin](https://github.com/zh-lx/vitepress-demo-plugin) | Markdown 里 `::: demo` 渲染源码与预览，支持 Vue/React/HTML | MIT / 1.8.1 / 2026-12-06 / 221 星 | 活跃；样式和交互是它自带的，要对齐我们外观得改很多；源码展示后 llms 文件里会是什么没实测 |
| vitepress-demo-preview | 同类 | npm 上查不到此包名（E404），没查到 | 不考虑 |
| [@nolebase/*](https://github.com/nolebase/integrations)（enhanced-readabilities、git-changelog、page-properties 等） | 阅读设置、页面最后修改、页面属性 | MIT / 2.21.1 / 2026-10-14 / 323 星 | 套件多，可挑单个用；`git-changelog` 能给每页显示最近修改，可作"过时"线索 |
| [vitepress-plugin-mermaid](https://github.com/emersonbottero/vitepress-plugin-mermaid) | 渲染 Mermaid | MIT / 2.0.17 / 2024-09-24 / 180 星 | 两年没发版，VitePress 2 兼容性没查；建议自己用 mermaid 写 20 行组件 |
| [vitepress-plugin-group-icons](https://github.com/yuyinws/vitepress-plugin-group-icons) | 代码组图标 | MIT / 1.8.2 / 2026-11-11 | 用得上的小件 |
| vitepress-plugin-tabs | 标签页 | MIT / 0.9.1 / 2026-07-11 | 可选 |
| [vitepress-sidebar](https://github.com/jooy2/vitepress-sidebar) | 目录自动生成 | MIT / 270 星 / 2026-11-05 推送 | 我们目录手写也行，可选 |

### 2.3 别人家的站怎么做演示块
只列了目录和读过的文件（`gh api repos/.../contents`），没把整站跑起来：
- **Reka UI**（[unovue/reka-ui](https://github.com/unovue/reka-ui) 的 `docs/.vitepress/plugins/ComponentPreview.ts`）：自写 markdown-it 规则，Markdown 里写 `<ComponentPreview name="..."/>`，插件自动给页面补上 `<script setup>` 导入同名演示 Vue 文件，并把该文件源码当代码块展示；另有 `docs/components/Steps.vue`（编号步骤）、`Callout.vue`、`DemoContainer.vue` 等自家组件。**做法值得照抄**：演示 = 一个真实的 .vue 文件，页面里引用它，源码展示由同一个文件生成，不会演示与代码不一致。
- **Element Plus**（`docs/.vitepress/plugins/demo.ts`）：自写 `:::demo` 容器，容器内放演示文件路径，渲染预览并把源码 URL 编码传给组件；自己处理了异步高亮的占位问题（说明自写要踩坑）。
- **VueUse**（`packages/.vitepress/plugins/markdownTransform.ts` 等）：用 markdown 变换在页面里自动插入组件与示例，没细读。
- **Vue 官方文档**（[vuejs/docs](https://github.com/vuejs/docs) 的 `.vitepress/theme/components`）：组件主要是首页、赞助、偏好开关（选项式/组合式），演示靠外链 play.vuejs.org，没有通用演示容器。
- UnoCSS、Vite、Rolldown：只看到目录（config、theme 等），没发现专门的演示容器，没深查。
- 结论：这些大站都是自写小插件，没有人统一用某个演示插件。我们 `::: demo` 这类需求，自写几十行（参考 Reka 的做法）比引入 vitepress-demo-plugin 更好对齐外观；vitepress-demo-plugin 可当功能参考。

## 3. 截图、标注、亮暗两套、动图视频、图示

### 3.1 工具一览（查询 2026-12-20）
| 工具 | 干什么 | 许可 / 版本 / 最近 | 适合我们吗 |
|---|---|---|---|
| [Playwright](https://github.com/microsoft/playwright) | 开真实应用、截图、录视频、`colorScheme` 切亮暗 | Apache-2.0 / 1.66.1 / 2026-12-17 / 10.3 万星 | **直接用，自己写截图脚本**。仓库已在用 |
| Playwright `toHaveScreenshot` | 重截后和已提交的基准图比对，超出容差就失败；`--update-snapshots` 更新 | 同上 | **“图过时了能发现”的现成办法**：基准图按平台命名（如 chromium-linux），要固定在同一 CI 环境；可设 `maxDiffPixels`、`threshold`（默认 0.2）、`stylePath` 隐藏易变元素（官方文档 [test-snapshots](https://playwright.dev/docs/test-snapshots)） |
| [shot-scraper](https://github.com/simonw/shot-scraper) | 命令行 + YAML 批量截图，基于 Playwright | Apache-2.0 / PyPI 1.12 / 2026-09-14 / 2642 星 | Python 工具，仓库是 Bun/TS，不如直接写 Playwright 脚本；思路（一份清单重截全部）可借 |
| [heroshot](https://github.com/omachala/heroshot) | 点选元素定义截图，自带标注（箭头、方框、圆圈标号）、亮暗变体、一键重跑 | MIT / npm 0.19.4 / 2026-06-28 / 81 星 | 功能对口但很新、星少，**半年没推送**，没实测；标注样式也要跟我们外观一致，不如自己写。作参考 |
| docsum | 你提到的名字 | 没搜到（搜索结果里没有同名项目） | 不考虑 |
| [Argos](https://github.com/argos-ci/argos) | 视觉回归服务，`@argos-ci/playwright` 上传截图做评审 | MIT（服务端开源，另有托管服务）/ 8.3.1 / 2026-12-18 / 680 星 | 是“页面截图差异评审”，对文档图“过时检测”过重；Playwright 自带比对够用 |
| [storycap](https://github.com/reg-viz/storycap) | 给 Storybook 每个故事截图 | MIT / 5.0.1 / 2024-09-04 | 我们不用 Storybook，不考虑 |
| Percy / Chromatic | 托管的视觉评审服务 | Percy CLI 仓库无许可字段；Chromatic CLI MIT，但服务是商用 SaaS（价格没查） | 不考虑（要账号、数据外传） |

### 3.2 本机实测：Playwright 脚本画标注、亮暗两套、录视频
用 `playwright-core@1.66.1` 加本机已有的 Chromium 无头外壳跑了一个小脚本（页面是我写的两按钮页）：
- **标注**：用 `page.evaluate` 往页面里插“红框 + 编号圆点”元素再截图，亮暗两张都得到 480x240 的 PNG，编号与红框位置正确（我看了图）。**坑**：标注元素要加 `pointer-events:none`，否则它盖住按钮，后面的 `click` 会等 30 秒超时（我第一次就踩了）。这套做法是 40 行代码的事，推荐自己写，目标元素用 `data-*` 定位。
- **亮暗两套**：`browser.newContext({ colorScheme: 'light' | 'dark' })` 各截一张，文件名加 `-light`/`-dark`，页面里用 `<picture>` 或 CSS 按主题切换（切换写法没实测）。
- **录视频**：`recordVideo: { dir, size }`，关闭上下文后得到 `.webm`，实测编码为 VP9。首次要下载 Playwright 自己的 ffmpeg（约 2.2 MB，`playwright install ffmpeg`），否则 `newPage` 就报错。Playwright 测试配置里 `video.show.actions` 可在视频上高亮每一步操作并显示动作标题（官方文档 [videos](https://playwright.dev/docs/videos)，没实测）。
- 截图前等可观察状态（元素出现、字体载入），不按固定时长等；仓库测试规范同样要求。

### 3.3 动图与短视频
| 工具 | 说明 | 许可 / 版本 |
|---|---|---|
| Playwright 录像 + ffmpeg | 录 `.webm` 后用 ffmpeg 转 mp4 或裁剪；网页里直接用 `<video autoplay muted loop playsinline>` 播 webm/mp4，比 GIF 小得多 | Apache-2.0；本机 ffmpeg 已装（许可按构建，LGPL 或 GPL，没细查） |
| [vhs](https://github.com/charmbracelet/vhs) | 写 `.tape` 脚本录**终端**操作，输出 gif/mp4/webm | MIT / v0.12.0 / 2026-12-19 / 2.16 万星；本机没装（依赖 ffmpeg 与 ttyd） |
| asciinema | 录终端为文本回放 | GPL-3.0（播放器另算），不优先 |
| [Remotion](https://github.com/remotion-dev/remotion) | 用 React 做视频 | **不是开源许可**：个人、3 人以内营利公司、非营利可免费，更大的公司要买（LICENSE.md 原文）。我们是 Vue，不考虑 |
| Screen Studio 一类 | 手动录屏美化 | 商用桌面软件，没查，不进自动化流程 |
结论：网页操作演示用“Playwright 脚本 + 录像”，终端演示用 vhs，都可以放进同一条“重新生成素材”命令。

### 3.4 图示
| 工具 | 许可 / 版本 | 用法 |
|---|---|---|
| [Mermaid](https://github.com/mermaid-js/mermaid) | MIT / 13.0.0 / 2026-12-16 / 9.2 万星；包体积约 16 MB（解压后） | 浏览器端渲染，写在代码块里、文本即真相源；每页懒加载，别进首屏。预渲染用 `@mermaid-js/mermaid-cli` 12.2.0（MIT，需无头浏览器） |
| [D2](https://github.com/terrastruct/d2) | MPL-2.0 / v0.12.0 / 2026-12-19 / 2.6 万星 | 命令行预渲染成 SVG；版本仍是 0.x；本机没装；可选 |
| [Excalidraw](https://github.com/excalidraw/excalidraw) | MIT / @excalidraw/excalidraw 0.18.1 / 2026-04-20 / 13.8 万星 | 手绘风；包很大（解压 46 MB），适合在站外画好导出 SVG 当图片放进去，不嵌编辑器 |
| markmap | MIT / 0.18.13 | 思维导图，用得上再说 |
建议：流程与关系图用 Mermaid（文本、可 diff、可被 AI 读），复杂示意图手画 SVG 或 Excalidraw 导出。`vitepress-plugin-mermaid` 两年没发版（见 2.2），自己写一个 Mermaid 组件更稳。

## 4. 教程类小组件

体积栏是我用 `bun build --minify` 加 gzip 在本机量的（只量了四个），其余写 npm 的解压体积（不是下载体积）。

| 需求 | 现成件 | 许可 / 版本 / 最近发布 | 体积 | 判断 |
|---|---|---|---|---|
| 滚动讲解 | [scrollama](https://github.com/russellsamora/scrollama) + [vue-scrollama](https://www.npmjs.com/package/vue-scrollama) | MIT / 3.2.0（2022-06）/ 3.0.1（2026-02-27，Vue 3.5 peer） | scrollama 压缩 5.8 KB、gzip 2.5 KB | 底层库 2022 年后没发版（仓库 2025-11 有推送），但它只做“滚到哪一步”的触发，够稳；也可用 VueUse 的 `useIntersectionObserver` 自己写 30 行，少一个依赖 |
| 前后对比滑块 | [img-comparison-slider](https://github.com/sneas/img-comparison-slider)（Web Component） | MIT / 8.0.7（2026-01-29）/ 884 星 | 压缩 11.3 KB、gzip 3.6 KB | Vue 里直接当自定义元素用（要给 Vue 配 `isCustomElement`）；官方 Vue 包 `@img-comparison-slider/vue` 停在 2023，不用 |
| 标注热点图 | 没找到可用的 Vue 3 件（`vue-hotspot` 2021 年后没更新） | — | — | **自己写**：图 + 绝对定位的编号点 + 悬浮或点击出说明，数据是 JSON，30 到 60 行；可与第 3 节的“脚本画标注”共用同一份坐标 |
| 步骤跟做 | 没有必要引库 | — | — | **自己写**：`Steps`/`Step` 组件（Reka UI 文档站的 `Steps.vue` 只是带计数器的容器，可参考）；进度记在 `localStorage` 即可。仓库的 nb-ui 已有 Reka UI（2.12.0），其 `Stepper` 可借 |
| 可折叠答案 | 原生 `<details>`，或 Reka UI `Collapsible`/`Accordion` | Reka UI MIT / 2.12.0 / 2026-11-27 / 7014 星 | 已在仓库依赖里 | 直接用，自己套样式。原生 `<details>` 在 llms 生成的 .md 里按源码推断会被当 HTML 删掉（没单独实测），要用 `<llm-only>` 补答案文字 |
| 时间轴滑块 | Reka UI `Slider` | 同上 | 同上 | 直接用：滑块值映射到“第 N 步状态”，状态用组件自己的数据驱动 |
| 引导式弹窗导览 | [driver.js](https://github.com/kamranahmedse/driver.js) | MIT / 1.14.0 / 2026-11-13 / 2.7 万星 | 压缩 47 KB、gzip 15 KB | 这是在真实页面上画高亮与气泡，文档里一般用不上；要做产品内引导时再看。**Shepherd.js 是 AGPL-3.0，不要用** |
| 图片放大 | [medium-zoom](https://github.com/francoischalifour/medium-zoom) | MIT / 1.1.2 / 2026-10-25 | 压缩 9.2 KB、gzip 3.5 KB | 可选，几十行自己写也行 |
| 动效 | [motion-v](https://github.com/motiondivision/motion-vue) MIT / 2.14.1 / 2026-12-13；GSAP 许可为自家“Standard no charge license”（不是 MIT，npm 许可字段原文） | — | motion-v 解压 0.6 MB | 文档站动效不多，先用 CSS；真要时间线动画再评估 |
结论：真正值得引的只有 scrollama（滚动讲解）和 img-comparison-slider（对比）；其余用仓库已有的 Reka UI 或自己写。

## 5. 检查类

### 5.1 本机实测：VitePress 自己查什么
- **内部死链**：构建失败（`Found dead link /guide/nope … 1 dead link(s) found`，退出码 1）。**页内锚点不检查**（`/guide/a#no-such` 没报）。
- **缺失图片**：引用不存在的图片文件，构建失败（Rolldown 报 Module not found）。
- **没注册的组件**（`<UnknownThing/>`）：构建照样通过，没有警告。这个必须自己查。
- 外部链接：VitePress 不检查。

### 5.2 现成件
| 件 | 做什么 | 许可 / 版本 / 最近 | 判断 |
|---|---|---|---|
| [lychee](https://github.com/lycheeverse/lychee) | 扫 Markdown/HTML 里的外链与内链，Rust 单文件 | Apache-2.0（仓库许可字段）/ 4224 星 / 2026-12-15 | 外链检查首选；本机没装，没实测；放成每周定时任务，不卡每次构建（外链会偶发失败） |
| [linkinator](https://github.com/JustinBeckwith/linkinator) | 爬已构建的站点检查所有链接 | MIT / 8.1.0 / 2026-08-29 / 1299 星 | npm 包；是否检查页内锚点没查，没实测 |
| [Vale](https://github.com/vale-cli/vale) | 文风与术语检查（中文规则支持情况没查） | MIT / 6555 星 / 2026-12-19 | 想统一用词时再看 |
| [Doc Detective](https://github.com/doc-detective/doc-detective) | 从文档里的步骤自动跑真实操作，验证文档说的还成立 | **AGPL-3.0** / 5.21.0 / 2026-12-20 / 142 星 | 想法对口，但许可是 AGPL 且包很大（解压约 50 MB），不引入 |
| `@nolebase/vitepress-plugin-git-changelog` | 页面显示最后修改时间 | MIT / 2.21.1 | 只是显示，不算检测 |

### 5.3 自己写的部分（小脚本，放仓库 scripts 下）
1. **组件引用检查**：扫 Markdown 里的 Vue 标签（大写开头或带连字符），对照主题里 `app.component` 注册表与 `<script setup>` 导入，找不到就失败。VitePress 自己不会报，实测过。
2. **演示块必有文字说明**：每个 `<MyDemo/>` 必须成对出现 `<llm-only>` 段（空行写法，见 2.1），脚本检查或直接检查生成的 .md。
3. **文档过时检测**：现成工具里没有好用的。办法是组合：(a) 截图用 `toHaveScreenshot` 基准图，重截后差异超限就失败；(b) 每页 frontmatter 写 `verified: 日期` 与它描述的源码目录，脚本比较该目录自那天以后的 git 提交数，超过阈值就列出清单（我没找到现成实现，查了 docsum、Doc Detective 等，要自己写）；(c) 文档里写的命令与界面文案，用脚本跑一遍或在应用里查文案键。

## 6. 结论表

| 要什么 | 直接用哪个 | 自己写哪些 | 为什么 |
|---|---|---|---|
| 站点框架 | **VitePress**（2.0.0-alpha.21 锁版本，或稳定的 1.6.4，**请开发者拍板**） | 自己的主题（布局、导航、搜索框） | Markdown 里原生写 Vue；自由换主题；静态产物；依赖 Vite 8，Tailwind v4 的 Vite 插件支持 Vite 8；MIT；主干 2026-12-07 仍在提交 |
| Tailwind v4 接入 | `@tailwindcss/vite` 4.3.5 放进 VitePress 的 `vite.plugins` | 主题样式 | 不用默认主题就没有 preflight 冲突（没在本机装 Tailwind 实测） |
| 中文搜索 | **Pagefind 1.6.0**（备选 VitePress 本地搜索） | 搜索框界面 | 实测中文能分词命中；本地搜索的分词在 Node 实测会把“文档站”拆成单字，多词查询偏噪 |
| sitemap | VitePress 内置 `sitemap: { hostname }`（实测生成） | 无 | 零成本 |
| llms.txt / llms-full.txt / 每页 .md | **vitepress-plugin-llms 1.15.0** | 页面里用 `<llm-only>` 写演示的文字说明（空行写法） | 实测可用；没有说明的组件会静默消失；`stripHTML` 会把不隔空行的 llm-only 一并删掉 |
| 复制 Markdown / 在 AI 里打开 | 插件的组件或 `useCopyOrDownloadAsMarkdownButtons` | 按钮界面（含 Gemini、中文提示词） | 默认只有 ChatGPT、Claude，提示词固定英文，要自己写界面并传 `aiProviders` |
| 演示容器 | 无（`vitepress-demo-plugin` 仅作参考） | 几十行 markdown-it 插件：引用 .vue 演示文件并展示同一份源码 | Reka UI、Element Plus 都是自写；这样外观完全可控 |
| 截图重截 | **Playwright** 脚本（仓库已有 playwright-core） | 截图清单、数据准备、标注函数 | 实测可行；heroshot 对口但年轻、半年未推送 |
| 过时发现 | Playwright `toHaveScreenshot` 基准比对 | 页面登记“验证日期 + 对应源码”的脚本 | 现成方案里没找到文档过时检测 |
| 图上标注（箭头、编号） | 无 | 注入标注元素的函数（实测 40 行，注意 `pointer-events:none`） | 与我们外观一致，坐标可与热点图共用 |
| 亮暗两套图 | Playwright `colorScheme` | 命名与 `<picture>` 切换 | 实测两张都出 |
| 动图、短视频 | Playwright 录像（VP9 webm）+ ffmpeg；终端用 vhs | 一条“重做素材”命令 | 比 GIF 小；Remotion 许可不适合，不用 |
| 图示 | **Mermaid**（MIT，13.0.0） | 一个懒加载组件 | `vitepress-plugin-mermaid` 两年没发版 |
| 滚动讲解 | scrollama + vue-scrollama（或 VueUse 自写） | 讲解组件的样式 | 小、稳定 |
| 前后对比 | img-comparison-slider（Web Component） | 薄封装 | 小；官方 Vue 包已停更 |
| 步骤、热点图、可折叠答案、时间轴滑块 | 仓库已有的 Reka UI（Collapsible、Slider、Stepper） | 步骤与热点图组件 | 没有可靠的现成 Vue 3 件；自写量小 |
| 死链检查 | VitePress 内置（内部链接） + lychee（外链，定时） | 页内锚点检查（内置不查） | 实测内置会让构建失败 |
| 组件引用检查 | 无 | 一个扫描脚本 | 实测未注册组件静默通过 |

### 要开发者拍板或留意
1. **VitePress 2.0 alpha 还是 1.6.4**：见第 1 节。2.0 在 Vite 8 上，1.6.4 在 Vite 5。
2. 自己写的演示与 llms 说明必须配套检查，否则复制出去的 Markdown 会缺内容。
3. “在 AI 里打开”要求 .md 能被公网访问；上线前本机看不到真实效果；Gemini 的 `?q=` 参数是否生效我没验证。
4. 没查到或没做的：Tailwind 在 VitePress 里的实际构建、`vitepress-demo-plugin` 对 llms 输出的影响、lychee/vale 实跑、Percy/Argos/Chromatic 价格。
