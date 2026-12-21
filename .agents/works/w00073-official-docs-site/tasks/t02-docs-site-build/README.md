---
schema: nbook.task/v2
taskId: t02-docs-site-build
status: in-progress
updated: 2026-12-21
---

# 官方文档站真站搭架与首批稳定页迁入

## 目标与范围

按 t01 定稿（ui-review `r3-final`）与主人拍板，用 VitePress（Markdown 嵌 Vue 3）加 Tailwind CSS v4 搭独立文档站：一比一移植 r3-final 外壳，迁入 `.local/docs-site-content/` 的 25 篇稳定页，正文小组件直接用 NeuroBook 真组件与浏览器里的 nb-canon，配齐 AI 与 Agent 入口（复制 Markdown、在 ChatGPT、Claude、Gemini 中打开、每页 .md、llms.txt、llms-full.txt、sitemap、在线 Skill）。未完成或仍在重构的功能只留空占位。

不在范围：部署（DMIT 还是 GitHub Pages 上线前问主人）、推送、合入 master。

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

## 下一步

1. 其余 16 个小组件目前显示等价块（静态版），按 t01 `widgets.md` 的优先级逐个接 nb-ui、nb-agent-ui 与 canon 真组件（首页与教程优先：T1、T4、T5、T7、T8）。
2. 全文检索接 Pagefind（现在 ⌘K 只搜卷目）；.md 响应头的 canonical 与 noindex 随部署方式配置。
3. 主人拍板：部署目标；文档正文的许可（AGPL 还是另给 CC BY-SA）；是否给 nb-canon 加 `./service` 浏览器可用出口以替代别名。
