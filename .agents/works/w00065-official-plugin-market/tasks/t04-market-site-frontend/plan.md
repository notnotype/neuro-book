# 官方市场站前端：实施计划

## Context

market.neurobook.net 的网页：公开浏览（精选、分类目录、搜索与筛选、详情、作者主页）、作者控制台、管理区。设计已由开发者在评审板两轮定下（[README](README.md) 的“开发者已定”与两轮答复；稿在 `artifacts/review/r2/`，方向 A 与 B 的完整稿 `direction-a.html`、`direction-b.html`，骨架取 A，从 B 取：精选跨页、待批准组头对照框、来源变更划线、发布者名三块名牌、详情页贡献规格条、精选管理槽位板、宋体标题与粗分隔线、分类目录页）。

后端接口都已就绪：公开目录与精选、管理区列表在 [`site.market`](../../../../../docs/specs/site/market.md) 输出 22 到 37（t08 合入，实现在 `packages/nb-site-market`）；作者与管理接口早已有。合同包 `packages/nb-site-market-contract` 给路径表 `MARKET_PATHS`、常量与响应 schema。本 Task 不改服务端合同；发现缺口记 followups，不在这里补。

前置与约束：

- 公开页上线排在应用开放官方市场之后或同时（第 1 轮已记），上线开关与部署不在本 Task。
- 服务端已有市场前端的挂载点：`NB_SITE_MARKET_WEB_DIR`（`packages/nb-site-server/src/config.ts`）、按主机分派（`site.ts`）、严格 CSP（不放行外站图片，所以插件图标只能是名字首字方形字标，不引外图）。
- 市场错误体是 `{error: "<码>", message}`（字符串码），与账号站的 `{error:{code}}` 不同，按小说站 `src/http/api.ts` 的写法做，不复用账号站的 `core.ts`。
- 界面规范：[ui-development](../../../../skills/ui-development/SKILL.md)、`docs/standards/code/components.md`、nb-ui 的 `ui-development-spec.md` 与 `design-language.md`；界面不写解释内部处理的话、要有动效、状态变化不推动周围内容（设计评审里已逐个核过）。字体：开发者 2026-12-12 说“黑体这个规范可以删掉”，所以宋体标题与粗分隔线按评审定稿做。

## 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| 构建与路由 | Vite 8、Vue 3.5、vue-router 5、Tailwind 4，照 `nb-site-novels-web` 的配置 | 另起一套工具链 |
| 组件 | nb-ui（Table、Tabs、Select、Dialog 等）加 `nb-site-shell` 外壳；拖动排序用 nb-layout 现有的可排序列表 | 手写拖动 |
| 请求 | 自写薄封装 `src/http/api.ts`（照小说站：`fetch` 同源带凭据、`ApiResult`、字符串码） | 复用账号站 core、引入请求库 |
| 路径与类型 | 合同包 `@notnotype/nb-site-market-contract`（`/constants` 取常量，`.` 入口 `import type`） | 前端自己抄一份 |
| 测试 | bun test 跑纯逻辑，vitest + happy-dom 跑组件，Playwright 配假接口跑 e2e（照小说站的目录与脚本） | 在 Lab 里做站点页面 |

“待批准队列”没有现成零件（nb-ui 的 Table 不支持勾选与行展开），手写分组列表。

## 关键设计

### `packages/nb-site-market-web`（新包）

- **目录**：`src/{pages,components,layouts,http,session,locales,host}`、`tests/`、`e2e/`、`build/dev-proxy.ts`；`package.json` 照 `nb-site-novels-web`（scripts：dev、build、preview、test、test:dom、test:e2e、typecheck）。
- **路由**（`createWebHistory`）。插件 id 是 `发布者.名字`，带点；服务端 `web.ts` 对“最后一段带扩展名”的缺失路径回 404 而不回退到 `index.html`（设计审查 F1，用真实 `createWebHandler` 复现），所以详情类路由把 id 拆成两段 `/:publisher/:name`，不改服务端。`/auth`、`/packages`、`/api` 由模块先匹配，页面路径不用这几个前缀：

| 区域 | 路径 | 页面 |
|---|---|---|
| 公开 | `/` | 首页：精选跨页（为空时整块不画）、分类入口、最近更新 |
| 公开 | `/categories` | 分类目录页（序号、点线、计数） |
| 公开 | `/plugins` | 列表：`q`、`category`、`tag`、`sort`、`page` 在查询串里，按固定顺序写、省略缺省值 |
| 公开 | `/plugins/:publisher/:name` | 详情：两栏，主列版本表，右栏安装与元信息，贡献规格条 |
| 公开 | `/publishers/:name` | 作者主页，卡片同 `/plugins` |
| 控制台 | `/console`、`/console/plugins/:publisher/:name` | 我的插件、发布者名三块名牌、登记插件；单个插件的状态行、版本表与操作 |
| 管理 | `/admin`（待批准）、`/admin/plugins`（按 id 查插件）、`/admin/featured`、`/admin/bans`、`/admin/publishers`、`/admin/delisted`、`/admin/problems`、`/admin/name-alerts`、`/admin/audit` | 管理员多出的分区，侧栏切换；`/admin/plugins` 的查询结果跳到控制台插件页，管理员在那里撤下、下架、恢复、释放 |
| 其它 | 任何别的路径 | 未找到页（带回首页的链接，`noindex`） |

每页设 `document.title`；控制台与管理区加 `noindex`。

- **会话状态**：照小说站 `app-context.ts` 的六态：加载中、匿名、已登录、条款待补（`consent_required`）、被封（`account_banned`）、不可用（`unavailable` 或网络错误）。各态的页面表现、写操作中途 401、环保护、退出登录等见 [plan/details.md](plan/details.md) 的“会话与失败”。登录一律整页跳转 `location.assign("/auth/login?next=…")`（`/auth` 不是前端路由），`next` 取 `pathname + search` 并整体编码。
- **公开页读 `/me`**（评审定稿的顶栏在公开页画登录态：已登录显示“作者控制台”加头像菜单，匿名显示“登录”）：首屏绘制之后读一次，不阻塞内容，顶栏右端先占定宽位再填，所以不位移；匿名时 401 是正常结果。公开内容不依赖它的结果，`/me` 失败页面照常。
- **公开页的数据**：只用 `/catalog/*`。首页并行读精选、分类、列表第一页；精选或分类失败不拖垮整页，各块各自画错误行。每个响应成功带 `Cache-Control: public, max-age=60`，前端不自己再缓存，所以查询串要稳定（浏览器缓存按完整地址命中）。**首页**在精选与分类两个响应都落定（成功、空、失败）之前，只显示一个定高的首屏骨架，落定后一起淡入；精选失败按空处理、只记诊断，不画错误行（否则错误行把下面顶下去）；最近更新单独读、画在下面，失败时画一行带重试的错误。**搜索**是提交式（回车或点按钮，不做边输边搜），列表请求可取消、用序号丢弃旧响应；`rate_limited` 时按 `Retry-After` 停用重试并显示倒计时，保留旧结果。
- **安装入口**：主按钮是 `nbook://install?source=official:<id>`（链接写法以 [`runtime.plugin-sources`](../../../../../docs/specs/runtime/plugin-sources.md) 输出 22 到 24 为准，实施时对一遍），旁边复制 `official:<id>` 的图标按钮；`installable` 为假的插件按钮停用并写原因（被封禁或没有可装版本）。
- **插件图标**：字标取显示名首字，没有显示名（控制台与管理区的响应里没有）时取 id 里点之后的第一个字母，按插件 id 取固定色（纯函数，单测）。
- **精选管理（槽位板）**：4 个槽位含空位；评审稿没有“保存”按钮，所以每次操作（添加、移出、换序、改编辑语失焦）即时提交一次整表 `PUT`，操作排队串行，每次用上一次返回的 `revision`；`review_stale` 时重新读取并丢弃排队中的操作、提示一句。拖动用 nb-layout 的 `SortableList`（已含键盘路径），空槽在它之外画；添加的候选来自公开目录搜索（`PUT` 要求新加的插件公开可见）；满 4 个时“添加”停用并写“已满 4 个”；编辑语按码位计数；已失效的项标“已失效”，可保留可移出。
- **待批准队列**：按插件分组的定高行；组头在发布者名与仓库所有者不一致时放并排对照框；来源变更项旧路径划线、箭头指向新路径。接口细节照合同：批准不带理由，请求体只有版本号清单；版本的待批理由含“来源”时先批来源，该版本的复选框置灰并写“先批准来源”（清单里有一个不能批整批失败）；拒绝逐版本、必填理由，不做批量拒绝；队列项没有显示名，组头不画中文名。列表类（审计与三个管理列表）翻页带响应里的 `anchor`。
- **状态与合同对应**：版本表只画五种版本状态，“检查中”画在插件状态行；`nextManualCheckAt` 非空时“立即检查”停用并显示何时可用；版本数标签来自 `versionCounts`。
- **文案**：简体中文，`src/locales/zh-CN.json`，经 `nb-ui/text-port` 注册；错误码到文案有覆盖测试（照小说站的 `tests/catalog.test.ts`）。

### `packages/nb-site-shell`（改，范围收窄）

设计审查 F2：外壳包的子目录与导出是封闭名单（`boundary.test.ts` 的 `SECTIONS`、`exports`、AGENTS.md 子路径表），组件文字要改成属性、类名与定位点要改前缀，卡片里的小说字段几乎每块都有；搬“定高卡片”要重写小说站约 85 处 e2e 引用和 4 处 dom 选择器。所以：只把**摘要行**（`DiscoverSummaryRow`，依赖只有两处文字）移进外壳（新开 `./discover` 子路径，同时改 `SECTIONS`、`exports`、AGENTS.md），文字改成属性；**卡片留在小说站**，市场包自己写 `PluginCard`（定高、字标、名称与版本、说明、分类与标签）。这与评审答复里“摘要行与定高卡片移进外壳”不同，理由与取舍记在待确认清单；两站稳定后若要抽共用骨架另开 Task。移摘要行放在公开页那一片里做，不挡骨架。

### 接入服务端与镜像

根 `package.json` workspaces 加包、`bun.lock`；新包的守卫（`tests/boundary.test.ts`、设计守卫）：市场合同的 `constants.ts` 没有 `export type *`，要给它补上（照小说合同末尾那几行），前端才只从 `./constants` 取值与类型；许可名单加 `nb-layout/vue`、`nb-layout/style.css`、`nb-layout/text`；控制台与管理区路由、`SortableList` 一律动态导入，`tests/build.test.ts` 量访客入口闭包的 gzip 上限（含 Fraunces 约 125 KB 的字体算不算在内要写明）；`vite.config.ts` 带 `assetsInlineLimit` 对 woff2 关闭内联；`legal-manifest.json` 按小说站的做法随产物复制并核对 `termsVersion`；`packages/nb-site-server/src/architecture.test.ts` 的白名单；`image/build.ts` 与 `image/Dockerfile` 加 `market-web` 构建（含法务清单复制）与 `NB_SITE_MARKET_WEB_DIR=/app/market-web`；`packages/nb-site-server/AGENTS.md` 的包表、`docs/modules/monorepo-boundaries.md`、部署手册 `deploy/README.md` 的市场一节（`NB_SITE_TRUSTED_PROXIES` 必配、两个外部地址冒烟、回滚）。

## Spec 与文档改动

- 新 Spec `docs/specs/site/market-web.md`（`site.market-web`，先 planned）：路由与访问规则、各页可观察行为、安装入口、精选管理、待批准队列、空态与失败态、响应式与键盘；失败码到文案归 `site.market`，这里只链接。登记到 `docs/specs/README.md` 的注册表。
- `site.market` 目标与非目标里“公开浏览网页的画法（前端另定）”改成链接到新 Spec。
- 实施完成后晋升 `implemented`，补实现合同与证据。

## 切片

| 片 | 内容 | 自跑验证 |
|---|---|---|
| 0 | 写 `site.market-web`（planned）：每页列“接口、请求体、成功后刷新什么、失败码各自的呈现”，登记注册表，改 `site.market` 一行链接；交设计审查，审查通过再开第 1 片 | `docs:check`、`governance:check` |
| 1 | 新包骨架、构建与接入（workspaces、镜像、架构白名单、法务清单、守卫）、`http/api.ts`（带 `signal` 与取消）、会话六态、外壳与路由占位、错误码文案；**加一条真实 `createWebHandler` 的用例**：对 `/plugins/发布者/名字`、`/console`、`/admin/featured` 回 200 且是 `index.html` | 包内 `bun test`、`typecheck`、`nb-site-server` 的 `architecture.test.ts` 与 `market-surface.test.ts` |
| 2 | 公开页：首页、分类目录、列表与筛选、详情、作者主页；摘要行移进外壳；每页同时在 1440 与 390 两种视口自查；派 coder 写第一段 e2e（公开页） | dom 测试按页、纯逻辑 bun test；开发服务上点一遍，`nbdev shot` 两种视口 |
| 3 | 控制台：发布者名、登记插件、插件页与版本表、各项操作、管理员在同一页的版本；第二段 e2e | 同上 |
| 4 | 管理区各分区；第三段 e2e | 同上 |
| 5 | 全部 e2e 回归、失败归类、Spec 晋升与文档 | 按覆盖改动的文件跑 e2e，governance、docs 检查 |

每片完成后提交。

## 验收映射

| 判据 | 覆盖 |
|---|---|
| `site.market-web` 各页行为（写 Spec 时编号） | 组件 dom 测试；e2e 覆盖：匿名浏览与搜索、详情安装入口与复制、控制台登记与立即检查冷却、管理员批准与精选替换（含 `review_stale`） |
| 公开页内容不依赖登录；公开目录响应不带 Set-Cookie | 前端 e2e：`/me` 回 401 或失败时公开页照常；Set-Cookie 与公开目录限流引用服务端已有断言（`packages/nb-site-market/src/routes/catalog.test.ts`、`market-catalog.test.ts`） |
| 精选为空整块不画且不位移 | e2e 量几何：精选以下第一个块的 `boundingBox().y` 在加载完成后不再变化（首页在精选与分类落定前只有定高骨架） |
| 错误码文案覆盖 | `tests/catalog.test.ts` 式的测试 |
| 构建产物体积、访客入口不带控制台与管理区的块 | `tests/build.test.ts` 式的上限 |
| 含点的插件 id 深链接与刷新 | 切片 1 的真实 `createWebHandler` 用例；e2e 里一条经 `nb-site-server` 构建产物的直达用例 |
| 搜索提交式、429 呈现 | e2e：假接口回 `rate_limited`，旧结果保留、重试停用到倒计时结束 |

## 验证

合入前：包内 `bun test`、`bun run test:dom`、`typecheck`；`nb-site-server` 的 `architecture.test.ts`、`market-surface.test.ts`；`bun run test:affected --typecheck`；e2e 只跑本包 `e2e/` 的文件；`governance:check`、`docs:check`。未验证的边界：真实 Nginx 链路与真实 OIDC 登录（只在上线前手工冒烟）。

## 测试分工

大型任务：主会话写页面与单测；Playwright e2e 交 Sonnet `coder` 在自己的 worktree 里黑盒写，分三段（切片 2、3、4 各做完后派一段，用例先于实现的部分先写会失败）。约定（只规定挂在哪个组件上，不写死元素类型）：

- 每页根 `data-market-page`（值为路由名）；会话状态在应用根 `data-session`（`loading`、`anonymous`、`authenticated`、`consent_required`、`banned`、`unavailable`）。
- 各块三态：块根 `data-block`（值为块名）加 `data-state`（`loading`、`ready`、`empty`、`error`）；重试按钮 `data-retry`（值为块名）；`rate_limited` 时 `data-retry-after`（秒）。
- 卡片 `data-plugin-card`（值为插件 id）；安装按钮 `data-install-button`、复制 `data-copy-install`；筛选与排序控件 `data-filter`（值为 `q`、`category`、`tag`、`sort`）。
- 版本行 `data-version-row`（值为版本号，`data-state` 为状态）；立即检查 `data-check-now`（冷却中 `data-cooldown`）；登记表单 `data-register-form`。
- 待批准：组 `data-queue-group`（值为插件 id）、项 `data-queue-item`（值为版本号或 `source`）、批准 `data-approve`、拒绝 `data-reject`、对照框 `data-owner-compare`。
- 精选槽位 `data-featured-slot`（值为 0 到 3，空位带 `data-empty`）、添加 `data-featured-add`、移出 `data-featured-remove`。

## 不做与风险

- 不做：下载量与排序、评分评论、作者自荐精选、定时上下架、CORS、多语言切换（只有简体中文）。
- 风险：移动小说站组件可能牵动它的 Lab 文档与测试，所以放第 1 片先试；严格 CSP 下不能用外站字体与图片，字体用站内文件或系统字体；管理区 9 个分区的工作量集中在第 4 片，做不完按分区拆提交；汉字宋体靠系统字体，没有 CJK 宋体的设备显示为系统缺省字体（已知限制，写进 Spec），标题字重不超过 500；公开页 200 响应有 60 秒缓存，管理员改精选后公开页最多晚一分钟。
