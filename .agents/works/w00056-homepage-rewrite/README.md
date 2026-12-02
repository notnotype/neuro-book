---
schema: nbook.work/v1
workId: w00056-homepage-rewrite
issueId: null
status: active
updated: 2026-12-02
---

# 官网首页重写

## 目标

重写官网宣传首页（原定 `blog.notnotype.com/neuro-book/official/`；2026-12-01 随 w00037 t13 改为上线到主域名 `https://neurobook.net/`）：换上 2026-09 定稿的品牌，照实讲 v2 的现状与愿景，用滚动叙事讲一个故事，做出高级感；先定故事与脚本，再定动效语言与分镜，关键一幕做原型验证，然后实现与上线。

## 背景（2026-11-26 查）

- 现在的首页是另一个仓库 `agent-design-template` 里 landing-v2（React）的构建产物，副本在 [`docs/archived/vitepress/public/official/`](../../../docs/archived/vitepress/public/official/index.html)；源码在本机与 GitHub 的 notnotype 名下都没搜到，重写等于从零做。它讲的是 0.10.x 的功能（世界引擎、剧情工坊、承诺系统、写作工作室、llmlint）与旧的下载方式，没用上 2026-09 定稿的品牌（[`brand/logo/`](../../../brand/logo/README.md)、[`brand/mascot/`](../../../brand/mascot/README.md)）。
- 同域名的根路径 `/neuro-book/` 是 0.10.x 的 VitePress 文档站（源在 `docs/archived/vitepress/`）；部署流程在 w00017 t43 重组仓库时删了，线上是最后一次部署的样子。应用里“帮助 > 文档”用的地址 `notnotype.github.io/neuro-book/` 会跳到那里。
- 与 [w00037](../w00037-official-site/README.md) 的账号服务站（`account.neurobook.net`）分工：2026-12-01 开发者定主域名 `neurobook.net` 留给本 Work 的宣传首页（做好后由 VPS Nginx 直接发静态页），老地址 `blog.notnotype.com/neuro-book/official/` 以后视情况跳转。

## 范围

首页按产品介绍做，另有几页自由发挥的页面（例如书庭）。文档站要不要按 v2 重建另议。

## Task

| Task | 内容 |
|---|---|
| [t01](tasks/t01-story-and-motion-design/README.md) | 首页的故事、脚本与动效设计：定位、基调、流程与三个方案共用的决定（进行中） |
| [t02](tasks/t02-paper-study-scheme/README.md) | 方案 A 书房《一部长篇的一生》（已搁置：第 1 轮脚本被否） |
| [t03](tasks/t03-starsea-library-scheme/README.md) | 方案 B 星海书庭《书庭的一夜》（已搁置：第 1 轮脚本被否） |
| [t04](tasks/t04-words-to-worlds-scheme/README.md) | 方案 A+B《从文字到世界》（已搁置：第 1 轮脚本被否） |
| [t05](tasks/t05-writers-codex/README.md) | 《执笔者之书》：整页一本书，史诗、神圣、西幻（改作自由页面之一，暂缓） |
| [t06](tasks/t06-product-homepage/README.md) | 产品介绍首页：第 19 轮路线 C 离案 4 幕 Apple 级 Sticky 滚动影院重构（6 组影棚微距资产 + 3D 透视 + Canvas 光学）已发 `review v19`（待评审与合入） |
| [t07](tasks/t07-tab-reopen-with/README.md) | 标签右键菜单加上“用其它编辑器重新打开”（已在独立 worktree 完成实现与单测/e2e 验证，待授权合入 `master`） |
