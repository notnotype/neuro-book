# t04 用户中心与作者公开主页：实施计划

## Context

小说站要有 `/me`（账号资料、书架、阅读历史、我的评论、小说站设置）与 `/authors/<用户名>`。版式已在 t01 定稿，作者主页由本 Task 第 1 轮评审定。读者数据（书架、阅读位置、阅读偏好）、作者笔名与简介、我的评论、几个计数目前后端都没有。决定见 [README](README.md#已定决策)：阅读历史与偏好登录后存账号并跨设备同步；笔名独立；主页地址用账号用户名；没有主页开关；评论署名不变；游客历史只在首页继续阅读条。

依据 Spec：[`site.novels`](../../../../../docs/specs/site/novels.md)（要去掉“不承诺书架收藏、云端跨设备阅读进度同步”）。

## 技术选型

无新库。合同用现有 TypeBox 合同包 `nb-site-novels-contract`；存储用现有 `bun:sqlite` 与迁移机制；同步是自写的小协议（见下），不引入 CRDT、同步库：数据是“每本书一条位置、整份偏好”，按更新时间取新者即可。

## 关键设计

### 数据（`packages/nb-site-novels/src/migrations.ts`，只在末尾追加迁移）

- `author_profiles` 加 `pen_name TEXT`（可空）、`bio TEXT NOT NULL DEFAULT ''`。登录时刷新账号投影的那条 `INSERT … ON CONFLICT`（`auth/session.ts`）不得覆盖这两列。**对外作者名** = `pen_name` 非空则取它，否则 `display_name`；`works/helpers.ts` 的 `authorSummaryFromRow`、搜索 haystack、`seo/routes.ts`、批量续读、管理页的作者列都改走同一个取名函数。
- `bookshelf_items(user_id, work_id, added_at)`，主键 `(user_id, work_id)`，索引 `(user_id, added_at DESC)`。每人至多 500 条，满了加书回 `shelf_full`（409）。只能加公开作品；作品之后变成不可见时条目保留、列表里不出（与批量续读一致）。
- `reading_positions(user_id, work_id, chapter_id, paragraph_key, block_index, updated_at, deleted_at)`，主键 `(user_id, work_id)`。只同步 `chapterId`、`paragraphKey`、`blockIndex`、`updatedAt`；`scrollTop`、`pageIndex` 依赖设备版面，不同步。每人至多 300 条有效记录，超出时丢最旧的。删除是软删（写 `deleted_at`），保留 90 天后在写入时顺手清；这是为了让另一台设备知道“这条被删了”而不是把它当成没同步过的本机记录推回来。
- `reader_prefs(user_id PRIMARY KEY, prefs TEXT, updated_at)`：整份 JSON，字段与取值就是 `nb-reader` 的 `ReaderPrefs`（`prefs.ts`），服务端按合同里同一份枚举校验，大小上限 2 KB；整份按 `updated_at` 取新。

### 同步语义（本 Task 风险最大的一块）

本机存储（`host/storage.ts`）仍是阅读器的即时存储，同步层只在它和服务端之间搬数据：

1. **时间戳以客户端写入时刻为准**，服务端校正：晚于服务端 `now + 5 分钟` 的按 `now` 记。两端都是“`updatedAt` 大者胜”，相等时服务端胜。
2. **推**：阅读器写本机记录后，若已登录，按作品去抖 3 秒推 `PUT /me/reading-positions`（批量，至多 20 条）；页面隐藏（`pagehide`）时用 `keepalive` 的 fetch 冲刷。偏好改动同样去抖后推 `PUT /me/reader-prefs`。推失败不影响阅读，下次变更或下次会话开始时再推。
3. **拉与合并**：会话确认已登录时（应用启动、登录回调回来）拉 `GET /me/reading-sync`：返回有效记录与近 90 天的删除标记。逐作品比较：服务端新则写入本机（不带 `scrollTop`、`pageIndex`）；服务端删除标记晚于本机记录则删本机记录；本机有而服务端没有或比服务端新则推上去。偏好同理整份比较。
4. **删除**：用户中心移除一条历史、清空历史，都先调服务端（`DELETE /me/reading-positions/:workId`、`DELETE /me/reading-positions`），成功后再删本机；离线失败就提示失败，不做离线删除队列（已知限制）。
5. **游客**：不调任何同步接口，行为与 t03 现状一致。登录时第 3 步把本机记录并进账号，这是唯一的“并入”动作。
6. **限流**：同步写入按账号每分钟 60 次计，超出回 `rate_limited`，客户端当作推失败。

首页继续阅读条与历史页的数据来源：登录后的历史页读服务端分页接口（见下）；首页条仍读本机（同步在会话开始时已把服务端记录合进本机）。

### 接口（合同在 `nb-site-novels-contract`，全部登录后可用，除非写明；路径前缀同现有）

| 接口 | 作用 |
|---|---|
| `GET /me/bookshelf?offset&limit` | 书架：作品摘要加 `addedAt`、`readChapterIndex`（来自阅读位置，没有为 null）、`publishedChapterCount`；“有更新”由前端比较两者得出 |
| `GET /me/bookshelf/:workId` | `{inBookshelf}`；详情页用 |
| `PUT` / `DELETE /me/bookshelf/:workId` | 加入、移出，幂等 |
| `GET /me/reading-history?offset&limit` | 历史页的水合分页：项形状同 `ReadingResumeItem` 加 `updatedAt`、`paragraphKey` |
| `GET /me/reading-sync` | 同步拉取：有效记录、删除标记、偏好（含各自 `updatedAt`） |
| `PUT /me/reading-positions` | 批量推，至多 20 条，逐条按取新规则合并，回每条的结果 |
| `DELETE /me/reading-positions/:workId`、`DELETE /me/reading-positions` | 删一条、清空 |
| `PUT /me/reader-prefs` | 推偏好 |
| `GET /me/comments?offset&limit` | 我的评论，项含作品与章节标题、`anchorQuote`（评论表已存）、创建时间 |
| `GET /me/summary` | 计数：书架本数、在读作品数（有效阅读位置数）、评论数、公开作品数 |
| `PATCH /me/author-profile` | `{penName: string \| null, bio}`；笔名至多 24 字，简介至多 160 字，纯文本，去首尾空白，不收换行以外的控制字符 |
| `GET /authors/:username`（游客可访问） | 笔名（对外作者名）、简介、公开作品数、总字数、最近更新；没有公开作品或用户名不存在统一回 `author_not_found` 404 |
| `GET /works?author=<用户名>` | 现有列表加作者过滤，沿用排序与分页 |

`GET /me` 的响应加 `author: {penName, bio}`，设置页据此预填。资料页原稿的“读过章节”没有数据来源，改成“在读作品”（见 `/me/summary`）。

### 前端（`packages/nb-site-novels-web`）

- 路由：`/me`（重定向到 `/me/profile`）与 `/me/<分节>`，`/authors/:username`，都套站点外壳；`/me/*` 未登录走登录。分节布局件用 t01 已抽出的共享件。页面在 `pages/me/`，每节一个组件；作者主页 `pages/AuthorPage.vue`。
- 复用：书目条目用 t03 的 `components/discover/DiscoverCard.vue`（加“隐藏作者名”的 prop）；封面 `WorkCover.vue`。
- 同步层：`host/reading-sync.ts`（纯逻辑：合并、去抖、冲刷）与会话变化的挂接；阅读器与偏好的写入点只加一次回调，不改阅读逻辑。
- 详情页“加入书架”按钮（t02 稿已画）：游客点击引导登录；状态用 `GET /me/bookshelf/:workId`，操作乐观更新、失败回滚。
- 作者名链接：`DiscoverCard`、详情页头区、`DiscoverResume` 里的作者名链到 `/authors/<用户名>`。
- 设置页：去掉“公开主页”开关与主页路径段，笔名与简介接 `PATCH /me/author-profile`；阅读偏好直接是阅读器偏好的同一份。

## Spec 与文档改动

`docs/specs/site/novels.md`：目标与非目标去掉书架与跨设备进度的“不承诺”；路由表加上述接口；输出加书架、阅读位置同步（含合并、删除、上限）、阅读偏好、我的评论、笔名与作者主页；输出 16 的搜索范围改为笔名（没设取显示名）；验收加“两台设备同步与删除”“主页 404 不暴露用户名”。`site.operations` 里若列了备份范围，核对新表。

## 切片

1. **合同与后端**（Sonnet coder + 合同测试，`nb-site-contract-tests`）：迁移、取名函数改造、书架、笔名与作者主页接口、我的评论与计数。
2. **后端：阅读同步**（同上，单独一片，因为风险最大）：阅读位置、删除标记、偏好、限流；真实多进程并发推的测试，两台设备的合并与删除用例。
3. **前端：用户中心与作者主页**（第 1 轮评审定稿后）：路由、各节、作者主页、详情页书架按钮、作者名链接。
4. **前端：同步层**。
5. **e2e**（另派）与 Spec 晋升。

片 1、2 可与评审并行；片 3 要等作者主页定稿。

## 验收映射

Spec 条目随写，实施时补编号。落点：合同测试覆盖接口与同步语义；`library.dom.test.ts` 风格的 dom 测试覆盖各节与同步层的合并纯函数；e2e 新增 `me.e2e.ts`、`author.e2e.ts`，并改 `discover.e2e.ts`（作者名成链接）。

## 验证

合入前：`nb-site-novels`、`nb-site-contract-tests`、`nb-site-novels-web` 的单元与 dom 测试；e2e 只跑 `me`、`author`、`discover`、`shell`、`reader` 五个文件；`docs:check`、`governance:check`、类型检查。

## 不做与风险

- 不做关注、粉丝、排行榜；不做离线删除队列；不同步 `scrollTop`、`pageIndex`。
- 笔名与简介没有管理员处置入口，先记为已知限制，后续并入管理页。
- 同步涉及数据格式与跨设备一致性，切片 2 完成后做**深入审查**（按开发者规则先报计划与预算）。
- 去抖写入在窗口关闭时靠 `keepalive` 尽力冲刷，丢最后一次位置可接受。
- 笔名不要求唯一，存在冒名可能；先不处理。
