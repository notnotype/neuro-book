---
schema: nbook.work/v1
workId: w00062-site-novels-redesign
issueId: null
status: active
updated: 2026-12-10
---

# 小说站逐页重做

## 目标

按页面重新出原型与评审、统一站点外壳与账号站、复用 nb-ui 与 NeuroBook 编辑器，修掉上线版的样式、路由、动效与接口问题

## 来源

[w00059](../w00059-site-novels/README.md) 上线的 `novels.neurobook.net` 由 Gemini 自主完成，开发者 2026-12-08 试用后列出的问题：

1. 网站图标不是 NeuroBook 品牌（现为红底“NB”占位，`nb-site-novels-web/src/assets/favicon.svg`）。
2. 阅读界面太小，移动端没做到位。
3. 按钮等组件样式不对：自写了一套样式，没复用 nb-ui（`ReaderPage.vue` 17 处、`CommentThreadList.vue` 10 处裸 `<button>`，另有 384 行 `styles/novels.css`）。
4. 新建本 Work 专门跟进小说站。
5. 编辑器改用 NeuroBook 的富文本编辑器，包含 NeuroBook 的部分 Markdown 方言。
6. 动效、渐变、界面切换、加载动画与 API 设计做得不好，不少动画没做。
7. 路由与布局不像标准商业网站：没有用户中心，书库、排行榜入口不好；`/studio`、`/admin` 切换时顶栏跟着一起消失（过渡包住了整个外壳）；布局与风格没和 `account.neurobook.net` 统一。

## 做法（开发者 2026-12-08 定）

逐页重新出稿：Gemini（omp `@designer`）在草稿 worktree 画可交互原型，主会话写说明、走查、出评审板；开发者定稿后派 `coder`（Sonnet）实现、`reviewer` 审查，主会话审 diff 与最终验证。

给 Gemini 的说明必须写明：只用 nb-ui 组件与 `nbook` 主题 token，不另写按钮、输入框等基础零件的样式，不写 hex；附组件清单与同名 `.md`、账号站外壳与账号页截图作参照。交回后主会话 grep 裸 `<button`、hex 色值与新增 CSS 行数，不达标打回。

## 页面清单

| 页面 | Task | 备注 |
|---|---|---|
| 站点外壳：顶栏、页脚、用户菜单、按区域的布局路由、品牌、页面切换与加载动效 | t01 | 其余各页都建在它上面，先定 |
| 阅读：书籍详情、书首页（目录）、章节阅读器、段评 | t02 | |
| 首页（推荐位预留，先平铺）、搜索、分类 | t03 | 三页共用一套作品列表 |
| 用户中心（对齐账号站 `/account/profile` 布局）、作者公开主页 | t04 | 作者主页为主会话补充 |
| 作者工作台：章节管理、富文本编辑器、导入、版本历史 | t05 | |
| 后端接口：搜索与分页、分类、读者数据 | t06 | 与前端各页并行 |
| 排行榜 | 暂不做 | 导航里不放空入口 |
| 管理员治理页、404、登录失败页 | 跟 t01 外壳一起改 | |

## 现状事实（2026-12-08 读代码）

- `GET /api/novels/v1/works` 把全部公开作品读进内存，再在 JS 里按 `q`、`tag` 过滤、按 offset 分页；数据多了撑不住。
- 没有固定分类，只有作者自填的 `tags`（最多 10 个）。
- 没有书架、阅读历史、关注等读者数据的接口。
- 服务端 `nb-site-novels/src/seo` 处理 `/novels/:workId` 与 `/novels/:workId/chapters/:chapterId` 的 `?key=` 与 SEO/OG：改前端路由要连带改服务端与 3-Host smoke。
- `nb-site-novels-web` 现在只依赖 contract 与 nb-ui；接 `nb-markdown/editor` 要先过 `nb-site-server` 架构测试的依赖白名单，编辑器只能在作者路由里懒加载（访客入口 gzip 上限 90 KB），产出的方言要与服务端净化器接受的一致（ADR 0066）。
- 账号站 `nb-site-web` 已有 `SiteShell.vue`、`neurobook-mark.svg`、`account/*Section.vue`。

## w00059 t05 定稿的去留（建议，待开发者确认）

编号指 [w00059 t05](../w00059-site-novels/tasks/t05-novels-web-design-review/README.md#已定决策) 的“已定决策”。

| 编号 | 内容 | 建议 |
|---|---|---|
| 1 | 全站沿用 `nbook` 配色，只在阅读稿面用力 | 保留 |
| 2 | 首页直接进书库、不放宣传 Hero | 重开（t03：要推荐位） |
| 3、8 | 详情页头区加目录、评论两个标签页及边界态 | 重开（t02：书籍详情与书首页） |
| 4 | 有评论的段落显示页边数字气泡 | 保留 |
| 5 | 读者端全链路适配 390px，工作台以桌面为主 | 保留（上线版没做到，是实现缺口） |
| 6 | 书库双列书目卡 | 重开（t03） |
| 7、19 | 阅读页去顶栏、并栏段评抽屉、纸面精修 | t02 复核：开发者反映阅读区太小 |
| 9、17 | 一体化工作台：左目录树加右稿面，可折叠，另有目录总表与作品设置 | 保留骨架；编辑器重开（t05） |
| 10、18 | 导入核对用宽屏 Dialog、零位移状态槽 | 保留 |
| 11 | 版本历史用独立宽 Dialog | 保留 |
| 13 | 入场、切章、横排分页、纸面精修四项动效 | 保留（上线版多半没做到） |
| 15 | 横排分页在宽屏默认双页对开 | 保留 |
| 16 | 两种章扉都支持，默认居中 | 保留 |

## 已定决策（开发者 2026-12-08，会话）

1. **分类**：建一套站方维护的固定分类，作品选一个主分类；作者自填的 tag 照旧用作细筛。字段与接口归 t06。
2. **用户中心第一版**：含书架与阅读历史（续读位置）；详情页与阅读器有“加入书架”。读者数据的表与接口归 t06。
3. **与账号站统一**：把顶栏、用户菜单、账号页式的左导航加分节卡片抽成两站共用的布局件（共享包或进 nb-ui，t01 定落点），账号站一起迁并回归它的测试。

## Task

| Task | 状态 | 内容 |
|---|---|---|
| [t01](tasks/t01-site-shell-and-ia/README.md) | `done` | 站点外壳与信息架构：路由、布局、品牌、动效、与账号站统一 |
| [t02](tasks/t02-reading-pages/README.md) | `done` | 阅读：书籍详情、书首页与章节阅读器 |
| [t03](tasks/t03-discovery-pages/README.md) | `done` | 首页、搜索与分类 |
| [t04](tasks/t04-user-center/README.md) | `done` | 用户中心与作者公开主页（对齐账号站） |
| [t05](tasks/t05-studio-and-editor/README.md) | `done` | 作者工作台：章节管理与 NeuroBook 富文本编辑器 |
| [t06](tasks/t06-api-revamp/README.md) | `done` | 后端接口整改：搜索分页、分类、读者数据 |
| [t07](tasks/t07-reading-fonts/README.md) | `done` | 内置中文阅读字体：思源宋体与霞鹜文楷 |
| [t08](tasks/t08-font-assets-cleanup/README.md) | `done` | 字体遗留：产物只发 woff2、随站带 OFL 全文，修小字片内联后被内容安全策略拦下 |

## 上线记录

- 2026-12-11：`nb-site:7212f9066` 部署到生产（t01 到 t08、w00063 t43，连同别的 Work 合入 master 的反馈与问题报告收件、条款 2026-12-11），见 [evidences/production-deploy-2026-12-11.txt](evidences/production-deploy-2026-12-11.txt)。登录后的路径待开发者手测。
