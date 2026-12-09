# t01 实施计划：两站外壳与账号资料页

状态：开发者 2026-12-09 确认（范围 A、头像甲），实施中。进展记在 [Task 记录](README.md)。

## Context

外壳与用户中心 2026-12-08 定稿（[Task 记录](README.md)决定 1 到 18）。定稿稿面在 `packages/neuro-book/src/plugins/lab/web/drafts/w00062-t01/`：小说站 `NovelsShell` 的 `r4-*`、账号站 `SiteAccountShell` 的 `r5-account-profile*` 与 `r4-account-sessions`、内容列居中、切页 `fade-through`。草稿只作外观与交互依据，代码按正式规范重写，不搬运。

写计划时查到、定稿时没看到的事实：

1. 账号头像是用户填的外站网址，两站内容安全策略是 `img-src 'self' data:`（`nb-site-server/src/web.ts:53`），线上显示不出来；草稿用的是本地示例图。
2. 小说站拿到的登录信息只有 id、用户名、显示名、角色；书架、阅读历史、我的评论、作者公开主页、分类都没有后端接口（t06）。
3. 账号站入口块 gzip 87.48 KB，上限 90 KB。
4. 小说站体积测试只量入口那一个文件（约 13 KB）；连它静态引入的块约 110 到 117 KB，90 KB 的上限一直没守住。
5. w00063 t02（nb-ui 弹窗整合）改过两站的对话框与页面，2026-12-09 已合入 master（`2ab175415`），本计划从它之后开分支。

## 开发者已确认（2026-12-09）

1. **范围 A，外壳先上，用户中心随数据走。** 本轮做账号站全部（外壳、五节版式、资料页）与小说站外壳。小说站只放现在能用的入口：首页、搜索框、“写作”、头像菜单（创作中心、管理、外观、退出）。分类、书架、用户中心、阅读历史、手机底部标签栏等 t04、t06 有了页面与数据再出现。
2. **头像甲，账号站放行 https 图片**（`img-src 'self' data: https:`，只改账号站）。资料页与侧栏菜单显示真头像；已知代价是浏览器会向用户自己填的外站请求图片，对方能看到访问者地址。现在只有本人看得到自己的头像（管理页与授权页只画首字）；以后要给别人看头像时，这条要重新评估。合同允许的 `http://` 头像和打不开的图回退到首字。
3. 小说站的头像菜单本轮只显示首字（登录信息里没有头像）。

## 技术选型

下面的落点由主会话定。

| 问题 | 选用 | 理由；否决项 |
|---|---|---|
| 两站共用代码放哪 | 新建 private 源码包 `packages/nb-site-shell` | 见下表 |
| 过渡 | Vue `<Transition>` 与 nb-ui 时长 token | 现有机制够用 |
| 菜单、按钮、徽标 | nb-ui 现有组件 | 不另写基础零件 |

| 候选 | 新增 | 每站多装 | 否决理由 |
|---|---|---|---|
| 进 nb-ui | 10 个组件进公开库 | 0 | nb-ui 随 nb-story 发布；官方站品牌与 `vue-router` 不该进去，改一次外壳要重测 10 个直接使用者 |
| 小说站依赖账号站包 | 账号站开 6 个子路径 | 1 | 应用当库用 |
| 两站各一份 | 0 | 0 | 同一件事写两份 |
| **`nb-site-shell`（选）** | 1 包、5 个子路径 | 1 工作区包 | 代价：两站白名单、摇树配置与文档各加一项；组件进不了应用的 Lab |

独立设计（只给目标的 Opus 子代理）得出同一结论，报告在本地 `reports/independent-design-shared-shell.md`，下文的坑多数来自它。

## 关键设计

### `packages/nb-site-shell`（新包）

运行时依赖只有 nb-ui，`vue`、`vue-router` 为对等依赖。文字全部由属性传入，包里没有文案目录。子路径按“落进哪个代码块”切，互不导入：

| 子路径 | 内容 |
|---|---|
| `./brand` | `BrandMark`、`BrandLockup`、`mark.svg`、`favicon.svg` 原件 |
| `./transition` | `PageTransition` |
| `./shell` | `SiteTopBar`、`SiteAvatar`、`AvatarMenu`、`SectionLayout`、`SectionNavGroup`、`SectionNavLink`、`SectionCard`、`PageHeader` |
| `./appearance` | 外观菜单项的生成与识别（纯 TS） |
| `./tailwind.css` | 本包的 `@source`；不能 scoped 的全局规则 |

- `./appearance` 抽自账号站现有的 `pages/appearance-menu.ts`（不是草稿里只给 Lab 用的 `appearance.ts`），文字改由调用方传入。
- 过渡类挂在插槽根元素上、属于调用方的作用域，这部分样式不能 scoped；组件测试要断言类落在插槽根上。
- 其余组件样式用 `<style scoped>`，类名前缀 `nb-site-`，只用 nb-ui token；每个组件带同名 `.md`；可调尺寸用 CSS 变量；对外定位点用 `data-nb-site-*`。
- `SectionLayout` 只做全高侧栏摆法（232px、`--bg-sidebar`、`--divider`，内容列在右侧区域居中，856px 加两侧 48px；管理页取 1112px 与“区域宽减 32px”中较小者，1366px 宽的屏幕上表格才放得下），720px 以下变顶部横滑标签并带横向渐隐提示。居中容器摆法本轮没有调用方，不写，版式与导航项分成不同组件，以后只加摆法。
- `PageTransition`：旧页 `--motion-fast` 淡出，新页延后同样时长、用 `--motion-enter` 淡入。两页叠在原位，离开页设 `inert`。容器高度的切换与回到顶部放在同一刻：旧页已全透明、新页还没开始淡入（`after-leave`）；此前按旧页高度，此后按新页。Task 记录里写的是“一开始就按新页定高”，那样从长页切到短页时浏览器会先截断滚动位置，旧页在淡出途中跳一下，所以改在这一刻。减弱动效只留短淡化，新页同样等旧页淡完（草稿原来不设延迟，审查实测会让新页在可见状态下跳动，2026-12-09 改）；旧页在场时进入页不接收点击与聚焦。nb-ui 不清零 `--motion-base` 与 `transition-delay`，要组件自己写。发出 `after-leave`。容器要接上 `flex: 1` 的高度链。
- 接线：根 `package.json` 的 `workspaces`、`bun.lock`；`nb-site-server/src/architecture.test.ts` 的 `ALLOWED`；本包 `tests/boundary.test.ts`（只许 nb-ui、vue、vue-router）。

### `packages/nb-site-web`

- `pages/SiteShell.vue` 保留文件与懒加载块身份（构建测试按它认块），改为组合 `SectionLayout`、两组导航、`AvatarMenu`；`pages/admin/AdminNav.vue` 改用共用导航零件。现有 `data-site-*` 定位点全部保留。`SiteShell.vue` 里的两条行为随版式搬进共用组件、不能丢：手机宽把当前标签滚进横排（只动那一排的 `scrollLeft`），账号菜单与触发按钮同宽。按类名选元素的测试（`account.e2e.ts`、`admin-lists.e2e.ts`、`SiteShell.dom.test.ts`）一起改。
- 过渡分两层：外壳层按**路由名**换键（账号五节是同一路由名，页面实例与已取到的列表不能丢），管理页之间由它过渡；`AccountPage.vue` 内部按分节用 `PageTransition`，替掉现在的 `account-fade`。回到顶部挪到 `after-leave`（见上）。
- `pages/account/AccountSection.vue`：页标题移到卡外（24px `--font-display`），状态行规则不变，卡片用 `SectionCard`。
- `ProfileSection.vue` 按 `SiteAccountShellProfile` 重做：身份区（72px 头像、28px 名字、`@用户名 · 加入时间`、管理员标记、楷体签名，随编辑预览）；“更换”就地展开头像网址行；表单分“公开资料”“仅自己可见”；只有“保存”是主按钮。保存、校验与错误反馈逻辑（`form-feedback.ts`）不改。校验规则仍引 `nb-site-identity-contract/constants`。
- 访客入口不带新包的 `./shell`；入口版式与 `PaperSheet` 不动。
- `tests/boundary.test.ts` 放行新包（先在 `AGENTS.md` 写理由）；`vite.config.ts` 的 `moduleSideEffects` 加新包；`app.css` 导入 `tailwind.css`；`tests/build.test.ts` 加“入口闭包不含 `nb-site-shell/src/shell/`”。
- 头像：`createWebHandler` 的策略按站点传入，只有账号站放行 `https:`。

### `packages/nb-site-novels-web`

- **先改体积测试**：改成量入口的静态导入闭包，记下改动前数字。目标是守住 90 KB：首页改成懒加载路由，头像菜单（只给登录用户）懒加载。做完仍超出时不自行放宽，报实测数字请开发者定。
- 路由改成嵌套布局：站点布局（顶栏、会话提示条、页脚）常驻，只过渡内容区；阅读页与工作台是另一层，不套站点顶栏（`meta` 决定，取代 `hideChrome`）。七个页面不再各自套 `AppShell`，`App.vue` 的整页 `out-in` 过渡删掉。章节翻页动效不动。
- 顶栏：品牌加“小说”、首页、常驻搜索框、“写作”、头像菜单或“登录”。未登录者保留顶栏上的外观按钮。会话各状态（待同意、封禁、不可达）的提示与操作照旧。720px 以下照草稿的手机形态：品牌、搜索图标（点开成一条）、头像菜单或“登录”；“首页”由品牌承担，“写作”由菜单里的“创作中心”承担。
- 搜索框回车进 `/search?q=`，先复用 `LibraryPage` 的列表（页面要改成从地址读 `q`）；t03 再重做。`robots.txt` 不变。
- 工作台换紧凑顶栏（返回创作中心、书名、头像菜单），页面主体不动（t05 重做）。
- 路由懒加载时顶部细进度条；404 套新外壳。登录失败页是服务端拼的 HTML（`nb-site-novels/src/auth/oidc.ts`），套不了前端外壳，只补内联样式让版式一致。
- 品牌与 `favicon.svg` 换成正式印章；两站测试各自核对 `favicon.svg` 与包内原件逐字节相同。
- 新增 `tests/boundary.test.ts` 与 `AGENTS.md`（现在没有）。

## Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/site/novels.md` | 输出新增“站点外壳与导航”（路由、常驻与沉浸、会话提示、切页与减弱动效），验收新增一条 |
| `docs/specs/site/accounts.md` | 资料页的呈现与头像显示规则 |
| `docs/specs/site/operations.md` | 网页安全头按站点区分 |
| `packages/nb-ui/docs/design-language.md` 的“七、动效” | 整页导航用先淡出再淡入 |
| `nb-site-server/AGENTS.md`、`docs/modules/monorepo-boundaries.md` | 包表补新包与小说站三包（现在漏写） |

## 切片

先后：S1 → S2 → S3；S4 在 S1 后与 S2、S3 并行，另开 worktree（`--from feat/w00062-t01-site-shell`），做完合回 Work 分支。每片一个 Sonnet 编码子代理，主会话审 diff、自己跑验证后合入 Work 分支。过渡与嵌套路由最没把握，S2、S4 合入前各派一次前端审查（Sonnet `reviewer`）。

| 片 | 内容 | 自跑验证 |
|---|---|---|
| S0 | 开 Work 分支与 worktree；受影响测试与账号站 e2e 跑基线 | 见“验证” |
| S1 | 新包、接线、组件测试 | 新包 `test`、`typecheck`；`nb-site-server` 架构测试 |
| S2 | 账号站外壳与分节版式；切页 e2e 要在过渡中途采样透明度 | 账号站 `typecheck`、`test`、`test:e2e` 受影响文件 |
| S3 | 资料页与头像放行 | 同上；加 `nb-site-server` 的 `web.test.ts` |
| S4 | 小说站体积测试、外壳、路由、品牌、测试；浏览器测试设施从零搭 | 小说站 `typecheck`、`test`、新增 e2e |
| S5 | Spec 与文档、整体前端审查、真实浏览器走查与截图 | 见“验证” |

## 验收映射

| 条目 | 覆盖 |
|---|---|
| `site.novels` 新输出（外壳常驻、沉浸页、会话提示） | `novels-app.dom.test.ts`、小说站新增 e2e |
| 切页先淡出再淡入、减弱动效、落定后只剩一页 | 账号站一条 `reducedMotion: "no-preference"` 的 e2e；`PageTransition` 组件测试 |
| 长页与短页互切时，内容与页脚不在可见状态下跳动 | 同一条 e2e 量位置；主会话 8 倍慢放看帧 |
| 账号分节切换不重取列表 | `AccountPage.dom.test.ts` 现有用例 |
| 资料页保存、校验、待补邮箱 | `AccountPage.dom.test.ts`、`account.e2e.ts` |
| 管理列表页表格占满高度 | `admin-lists.e2e.ts` 现有用例 |
| 入口体积与分块 | 两站 `tests/build.test.ts` |
| 依赖方向 | 架构测试与三份 `boundary.test.ts` |

## 测试分工

任务不到“主会话与测试子代理并行”的规模：每片的编码子代理连测试一起写。要保住的定位点：`data-site-shell`、`data-site-account-nav`、`data-site-account-nav-dot`、`data-site-account-section`、`data-site-account-section-title`、`data-site-account-save`、`data-site-account-email-pending`、`data-site-form-status`、`data-site-page`；小说站 `data-novels-brand`、`data-novels-login`、`data-novels-session-rail`。两页叠放期间定位点会有两份，e2e 辅助函数先改成等过渡落定。

小说站新增最小 Playwright（假接口）：顶栏切页保持同一节点且落定后只有一页；390px 不横向溢出；阅读页与工作台没有站点顶栏。

## 验证

- `bun run test:affected --package nb-site-shell --package nb-site-web --package nb-site-novels-web --package nb-site-server --typecheck`
- 账号站 e2e（合入前一次）：`account`、`admin-lists`、`dashboard`、`surveys`、`back-forward-cache`、`login`；实施中只重跑改到的。
- `bun run --cwd packages/nb-site-server build:image --no-docker`（主工作区或干净克隆里）。
- 真实浏览器：两站在宽屏、2560px、390px，亮暗两色下走一遍切页、菜单、资料保存；截图交开发者看。
- 未验证边界：真实账号站与小说站联调、线上部署。发版与部署不在本计划内，另行授权。

## 不做与风险

- 不做：用户中心各节、分类页、各页内容与骨架屏（t02 到 t05 重画时做）、居中容器版分节导航、nb-ui 的 `Drawer` 读屏标题与链接按钮（本轮用不到）、`Badge`、次按钮、输入框底色的上游评估。
- 风险：Tailwind 扫不到新包时图标静默消失，两站构建测试各查一条本包专有样式；摇树配置漏了会把外壳带进访客入口，由构建测试拦；账号站入口余量只剩 2.5 KB，资料页新增文案进入口目录，超了就把账号页文字移出入口。
