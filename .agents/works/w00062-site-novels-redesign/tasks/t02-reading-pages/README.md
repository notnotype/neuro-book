---
schema: nbook.task/v2
taskId: t02-reading-pages
status: active
updated: 2026-12-09
---

# 阅读：书籍详情、书首页与章节阅读器

## 目标与范围

重做读者读书的三处：书籍详情页（作品页，含目录与作品评论）、章节阅读器（连续滚动、横排分页、双页对开、段评抽屉、目录抽屉、阅读设置）、章末评论。外壳、顶栏与页脚用 [t01](../t01-site-shell-and-ia/README.md) 做好的 `nb-site-shell`，本 Task 不动。

开发者 2026-12-08 试用上线版的原话要点：阅读界面太小，移动端没做到位；按钮等没复用 nb-ui（`ReaderPage.vue` 17 处、`CommentThreadList.vue` 10 处裸 `<button>`）；动效、加载没做好。

合同：行为见 [`site.novels`](../../../../../docs/specs/site/novels.md) 输出 14（阅读页呈现）；本 Task 定稿后改它。

## 已定决策

开发者 2026-12-09（会话）：

1. **详情页重点**：继续阅读最显眼。头区主按钮有阅读记录时是“继续阅读 第N章”，没有时是“开始阅读”；其次是简介与加入书架；目录默认展开最新几章、其余卷折叠；评论放在目录下面、默认收起。
2. **阅读区放大**：桌面纸面随屏加宽（约 960），正文列宽三档可调（640 到 760），字号与行距沿用现有设置；手机纸面铺满无边。两侧留给段评抽屉并栏。
3. **读者数据**：稿面画“加入书架”“续读位置”，实现先不放，等 [t06](../t06-api-revamp/README.md) 的接口。

开发者 2026-12-09，第 1 轮评审板（`review` v1）的答复：

4. **详情页用单列纵排（版式 A）**：头区在上、目录三列铺满、评论在目录下面默认收起。版式 B（桌面两栏）不要。
5. **手机阅读器用沉浸式（B，点中部唤出上下栏）**，推荐的常驻细条（A）没被采纳。开发者另说：还可以做得更沉浸；要求阅读器抽成可复用组件，并且正文展示不能只支持 txt，最重要的是支持带方言的 Markdown，以后可能做交互式阅读（HTML 等），甚至兼容 EPUB、MDX；目前只需要兼容带方言的 Markdown。
6. **阅读器控件要优化**：调整文字、听书（预留）、设置、翻页等要做好，要哪些工具先调研。
7. **阅读器桌面形态这一轮不定稿**（`approve-reader-desktop` 答“否”）：先调研，再继续完善，第 2 轮再评。

## 当前状态

2026-12-09 开工。现状截图（本地 `.local/agent/works/w00062-site-novels-redesign/tasks/t02-reading-pages/shots/now/`，1440 与 390 两种宽，用小说站 e2e 的假接口）：

- 详情页 1440 宽内容只有约 870 宽，两章的目录占不满，下面一大片空；
- 阅读器 1440 宽纸面约 750、正文列约 580，两边是空底色；390 宽纸面右边露一条约 20 像素的底色；
- 假接口没有评论与阅读记录，段评气泡、抽屉与续读的现状要在草稿里按真实数据另画。

草稿 worktree：`.worktree/w00062-t02-drafts`（分支 `w00062-t02/drafts`），草稿目录 `packages/neuro-book/src/plugins/lab/web/drafts/w00062-t02/`。

已知缺陷（t01 实现时发现，原有问题）：`nb-site-novels-web` 的 `ReaderPage.vue` 在 `onBeforeUnmount` 里调 `persistReadingPosition`，这时路由已经是下一页，函数直接返回，离开阅读页时最后的阅读位置没存。本 Task 重做阅读器时一起修。

## 下一步

- 第 2 轮已评审板 v2 发出（草稿已合入 master，Lab 组件 `NovelsReaderApp`，场景前缀 `r2-`；拆成 `reader/` 下的纯逻辑 `reader-core.ts`、纸面 `NovelsReaderStage`、上下栏 `NovelsReaderChrome`、设置、进度、目录、听书条）。走查：Playwright 点了翻页热区、横滑、字号重排页数、进度跳转与回到刚才位置、目录换章、段评气泡、桌面键盘，无 pageerror 与控制台报错；`bun run typecheck`、fixtures dom 测试、架构测试都过。待答六题：手机沉浸方式、四个面板、听书位先显示还是不显示（推荐不显示）、分页热区、方言块画法、桌面形态。
- 库缺口已开 w00063 t20（触控 44px 档、Progress 发丝档、Kbd 不强制等宽）；段评并栏推开不改库，实现时用 nb-layout 的 `Splitter`。
- 实现计划要吸收的点（Gemini 报告核实过的服务端与样式表偏差、`ReaderSource` 扩展卡点、听书的 Web Speech 限制）见本地 `.local/.../designer/report-r2.md`。答复回来后记决定，写 `plan.md`。
