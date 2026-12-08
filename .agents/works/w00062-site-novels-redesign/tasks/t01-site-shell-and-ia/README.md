---
schema: nbook.task/v2
taskId: t01-site-shell-and-ia
status: active
updated: 2026-12-08
---

# 站点外壳与信息架构：路由、布局、品牌、动效、与账号站统一

## 目标与范围

定小说站的信息架构与站点外壳：路由与按区域的布局、顶栏与页脚、用户菜单、品牌标识与网站图标、页面切换与加载动效、移动端导航，以及与账号站共用的布局件。各页面内容在 t02 到 t05 定，本 Task 只给它们一个占位。

合同：改 [`site.novels`](../../../../../docs/specs/site/novels.md) 的前端路由与外壳部分；`/novels/:workId` 与 `/novels/:workId/chapters/:chapterId` 两条路径由服务端 SEO 模块处理，保持不变。

## 已定决策

会话确认（开发者 2026-12-08）：

1. **顶栏**：左侧 NeuroBook 标识加“小说”，导航“首页、分类”（排行榜以后再加，不放空入口）；中间常驻搜索框，回车进 `/search`；右侧书架图标、“写作”按钮、头像菜单（用户中心、阅读历史、创作中心、管理、外观、退出；未登录时为“登录”）。顶栏在首页、分类、搜索、详情、作者主页、用户中心、创作中心作品列表、管理页常驻，切页只过渡内容区。
2. **创作中心**：`/studio` 作品列表与站点共用顶栏；进某部作品的工作台（目录树加稿面）换成工作台自己的紧凑顶栏，稿面占满高度，进出有过渡。
3. **用户中心**：地址 `/me`，布局照账号站 `/account/profile`（左导航加右侧分节卡片）；分节为账号资料（只读，编辑跳账号站）、书架、阅读历史、我的评论、小说站设置（阅读偏好、作者公开主页信息）。
4. **章节阅读器**沿用 w00059 t05 第 7 条：沉浸式，不带站点顶栏。

## 直接修（不提问）

- 网站图标与顶栏标识换成 NeuroBook 品牌（`nb-site-web/src/assets/neurobook-mark.svg`、`favicon.svg`），替掉红底“NB”占位。
- 按区域的嵌套布局路由：外壳常驻，只过渡内容区；上线版 `/studio`、`/admin` 切换时顶栏跟着消失的问题由此消除。
- 路由级加载反馈：顶部细进度条加各页骨架，不出现整页空白。

## 当前状态

2026-12-08 已截线上现状（本地 `.local/agent/works/w00062-site-novels-redesign/tasks/t01-site-shell-and-ia/shots/`）：阅读器稿面在 1440 宽只有约 450px；首页为单列书目卡加三个下拉筛选。

2026-12-08 Gemini 画完第 1 轮原型（Lab `NovelsShell`，草稿 `packages/neuro-book/src/plugins/lab/web/drafts/w00062-t01/`，已合进 master）。主会话复核：约束 grep 干净；Playwright 走过首页、分类、详情、阅读器、用户中心、创作中心、工作台、管理页、未登录登录、404、手机两种导航，无 pageerror 与控制台报错，切页时顶栏是同一节点。第 1 轮评审板已发布，四题：手机导航、切页动效、账号站换成顶栏加左侧分节导航、外壳定稿。

原型里要在实现时改的（已列进评审板“直接修”）：

- 说明给的账号站参照图是 t09 的旧版；账号站在 w00037 t14 已改成全高侧栏加分节子页面 `/account/<分节>`。用户中心照这个改成子页面 `/me/<分节>`，原型的一页滚动不沿用。
- nb-ui `Drawer` 同时给 `title` 与 `#header` 插槽时不渲染读屏标题（`packages/nb-ui/src/components/feedback/Drawer.vue` 第 115 到 127 行），控制台报 `DrawerContent requires a DrawerTitle`；在 nb-ui 修。
- nb-ui `Button` 不能当链接用，原型的外链手写了 `<a>`；实现前查 nb-ui 有没有链接按钮，没有就补。

## 下一步

1. 读第 1 轮答复，把决定写进“已定决策”。
2. 定共享布局件的落点：倾向新建只依赖 nb-ui 的站点包（暂名 `nb-site-ui`），加进 `nb-site-server/src/architecture.test.ts` 的包清单与两个前端包各自 `boundary.test.ts` 的白名单；品牌与账号站链接这类官方站专有的东西不进 nb-ui。
3. 写 `plan.md`，改 Spec，派 `coder` 实现两站迁移，派 `reviewer` 审查。
