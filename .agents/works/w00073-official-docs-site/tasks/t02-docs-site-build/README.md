---
schema: nbook.task/v2
taskId: t02-docs-site-build
status: in-progress
updated: 2026-12-22
---

# 官方文档站真站搭架与首批稳定页迁入

## 目标与范围

按 t01 定稿（ui-review `r3-final`）与主人拍板，用 VitePress（Markdown 嵌 Vue 3）加 Tailwind CSS v4 搭独立文档站：一比一移植 r3-final 外壳，迁入 `.local/docs-site-content/` 的 25 篇稳定页，正文小组件直接用 NeuroBook 真组件与浏览器里的 nb-canon，配齐 AI 与 Agent 入口（复制 Markdown、在 ChatGPT、Claude、Gemini 中打开、每页 .md、llms.txt、llms-full.txt、sitemap、在线 Skill）。未完成或仍在重构的功能只留空占位。

不在范围：真实部署上线、推送、合入 master。部署目标主人已在事项 #69 定为 GitHub Pages，本 Task 只落工作流文件与子路径兼容。

合同：文档站是独立静态站，不改产品行为合同；外观以 r3-final 为唯一标准。

## 当前状态

分支 `notnotype/w74-docs-site`（worktree `w74-docs-site`），包 `packages/docs-site`：

- 5b2bd7849：工程骨架与外壳移植（六分区顶栏、黄金分栏首屏与烫金光丝三联舞台、卷目带、Skill 命令条、浮岛左目录、本章目录与阅读进度、回到顶部、专注阅读、书卷页尾、昼夜主题、霞鹜文楷 GB 屏幕版与细滚动条）；25 篇稳定页与 15 个待实装占位页迁入；小组件与 AI 等价块配对门禁（dev 与 build 不配对即失败，18 对全过）；构建写出每页 .md、llms.txt、llms-full.txt、skill.md、`/.well-known/agent-skills/index.json` 与 sitemap（排除占位页）。
- 518ca78bf：T6 两个小组件（边读边变、蛋糕账本）接真实 nb-canon 浏览器重放。
- 验收：`bun e2e/shots.ts` 在 1440×900 亮暗与 390×844 下对首页、T6、R1、一个占位页量得控制台与页面错误、水平溢出、斜体、左侧色条全为 0；T6 断言引擎算出 21,500 与 19,800。截图在主工作区 `.local/docs-site-shots/w74-slice1-2/`，typecheck、bun test 通过，`governance:check` 无失败。

实现里的取舍：

- 页面链接里旧文件名（`/guides/G7-canon-entries`）改成去编号的地址；`/guides/plot-ledger` 与 `/build/publish-market` 原文链到但没有正文，建成占位页 G10 与 B9（编号是临时取的）。
- 首页 Skill 命令条改成真能跑的命令（把 skill.md 存进各家 Skill 目录），原型里的 `claude skill add` 并不存在；页尾许可写 AGPL-3.0（原型写的 MIT 与仓库不符）。
- WorldService 不在 nb-canon 的浏览器入口里，文档站用 Vite 别名按源码路径引入；ChatGPT 链接用 t01 实测过的 `chat.openai.com/?hint=search&q=`。

- 6a0e8f006：nb-canon 新出口 `./service`（世界服务与读视图，导入闭包不到 `node:*`、`bun:*`，由 architecture.test 守住）；分段日志与归纳缓存改用不依赖 `node:path` 的路径拼接（与 posix、win32 对拍）。文档站去掉 `#nb-canon-service` 别名与 path-browserify。
- d833f3f99：
  - GitHub Pages：`DOCS_BASE`、`DOCS_SITE_ORIGIN` 决定 base 与站点地址，AI 文件、sitemap（带 lastmod）、skill.md、“在 AI 中打开”与正文写死的站点地址随之换；首页另写 `index.md`；`.github/workflows/docs-site.yml`（手动或 master 相关包改动触发，base 取自 configure-pages，上传带 `.well-known`）。只落文件，未推送、未触发。
  - ⌘K 接 Pagefind 全文检索（中文分词、高亮摘要、方向键、Esc、空态、暗色、子路径）；构建时索引页数对不上稳定页数即失败；交互小组件不进索引，进的是隐藏着的等价块。
  - 其余 16 个小组件全部换成交互版；接真实包的：条目三视图与 T6 走 nb-canon `./service`，时间约束走 nb-time，审批卡红绿对照用 nb-ui `./diff`，A1 与页顶 AI 按钮共用 `ai-links.ts`。
  - 等价门禁：构建核对每份等价块原样写进 .md 与 llms-full.txt；`tests/widget-equivalence.test.ts` 核对正文用到的 18 处小组件都有交互版、交互版显示的事实都原样在等价块里（引擎算的数在测试里用同一份引擎再算，改一格数字测试即失败，已变异验证）。按交互版改写了 14 页的等价块。
- 验收（d833f3f99）：根路径与 `DOCS_BASE=/neuro-book/` 两种 build 通过、`e2e/check-links.ts` 两种都 0 断链（约 4,700 条）；docs-site typecheck、`bun test` 23 条通过；nb-canon `bun test` 与 typecheck 通过（差分测试在负载 50 时超时一次，单独复跑 9 条全过）；`governance:check`、`docs:check` 无新增失败与警告。`bun e2e/shots.ts` 在子路径构建上跑 1440 亮暗与 390 三档、16 个页面、54 张小组件图加 14 张交互后截图与三档 ⌘K：控制台与页面错误、水平溢出、小组件溢出、斜体、左侧色条全为 0，引擎、取本站文件与检索的交互断言全过。截图在主工作区 `.local/docs-site-shots/w74-slice3/`。预览服务与浏览器均已停。

实现里的取舍（本轮）：

- 等价块以交互版为准改写：条目三视图原稿的魔力上限 4,000 与样书不符，改成引擎算出的 12,000（26%）；A1 原稿写 ChatGPT 走 chatgpt.com、Gemini 复制提示词，与页顶真实实现不符，按实现改为 chat.openai.com 与复制整页 Markdown。
- 进度条与次数点是应用 canon 插件的内置标签，文档站不依赖应用包，在 `xingxia-world.ts` 照抄了两条声明（注释写明出处，应用改描述写法要同步）。
- 时间约束的「几天」只给 2–9 与 2–4 两档、知情矩阵的筛选按当前位置算、地址改写只认四种方案：交互范围都收在等价块能逐条写出来的范围里。
- GitHub Pages 不能给 .md 设响应头，`.md` 的 canonical 与 noindex 头在这种部署下做不了。

## 下一步

1. 主人：在仓库 Settings → Pages 把 Source 设为 GitHub Actions，决定何时推送并合入 master（合入后工作流按 master 改动触发，或手动运行）。没有自定义域名时站点在 `https://notnotype.github.io/neuro-book/`；正文与 AI 文件里的 `docs.neurobook.net` 会在构建时换成实际地址。
2. 主人（可选）：是否要配 `docs.neurobook.net` 自定义域名（配了以后工作流自动按根路径构建）。
3. 15 个占位页随对应功能实装后补正文；文档正文许可按主人要求维持 AGPL-3.0。
