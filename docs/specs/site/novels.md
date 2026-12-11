---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: site.novels
owners:
  - nb-site-novels
---

# 官方站：小说站（发布、导入与阅读）

## 目标与非目标

为 `novels.neurobook.net` 提供作者创作管理、多源导入与读者公开阅读能力：用户经 `account.neurobook.net` 的 OpenID Connect 登录后，可创建和管理作品、上传封面、在线编写并发布章节、调整分卷与章节顺序、查看版本历史与一键回滚、批量上传 `.txt`/`.md` 或整本拆章预览导入；读者无需登录即可阅读 `public` 作品，凭有效分享链接可读 `unlisted` 作品；管理员可下架或恢复作品并记录审计。评论与段落评论锚点迁移见 [`site.novels-comments`](novels-comments.md)，进程装配、配置与备份见 [`site.operations`](operations.md)，一方派生会话检验见 [`site.oauth-provider`](oauth-provider.md)。

不承诺：

- 不承诺跨子域共享 `account.neurobook.net` 的会话 Cookie。
- 不承诺第一版支持 NeuroBook `.zip` 项目包导入、`.epub` 导入导出、桌面端一键直推、定时发布、逐行可视化 Diff、多作者合著或实时协同编辑。
- 不承诺第一版支持点赞推荐、排行榜、关注与粉丝、全文检索（FTS5）、付费阅读或章节正文外部图片直连；阅读位置的跨设备同步不含滚动偏移与页码，也不提供离线删除队列（输出 21）。
- 不承诺第一版提供前台用户举报工单系统；管理员处置依托检索与审计记录。
- 不承诺在发布前对每部作品或章节进行人工预审；采用已登录创作加管理员事后下架兜底。
- 不承诺跨模块管理员处置与账号中心变更在同一个数据库事务内原子生效（实时复核把竞态窗口压到短窗口，见状态与转换）。

## 术语与参与者

- **作者**：登录后的账号用户，对自己创建的作品拥有编辑、发布、调序、导入、重置分享链接与删除权。
- **读者（游客 / 登录用户）**：浏览公开作品或持有效分享票据浏览未公开列表作品的访问者。
- **管理员**：在账号中心具有 `admin` 角色且未被封禁的用户，可对全站作品执行下架、恢复与查阅审计。
- **作品可见性**：`draft`（仅作者可见）、`unlisted`（不进公开列表，作者与持有效分享票据者可读）、`public`（公开可读并进入目录与站点地图）、`removed`（管理员下架，对外不可见）。
- **草稿工作区**：某章节作者原地修改的可变文本区，带单调递增的草稿版本 `draftVersion`，保存草稿不生成历史修订。
- **发布修订**：作者显式发布、导入发布或回滚时冻结的一份不可变历史版本，章内版本号从 1 单调递增。
- **目录版本（`tocVersion`）**：作品下分卷与章节编排状态的单调递增整数版本，用于并发重排与导入冲突检测。
- **分享票据**：访问 `unlisted` 作品分享入口 `/novels/:workId?key=<令牌>` 后由服务端兑换的、绑定该作品与令牌版本号的短期签名浏览器 Cookie。
- **导入暂存会话**：两步式 `.txt`/`.md` 导入的中间状态，保存解析后的章节预览并在确认提交后消费删除。

## 输入与前置条件

### 配置（环境变量，启用 `NB_SITE_NOVELS_URL` 时必填项才生效）

| 配置 | 变量 | 必填 | 含义 |
|---|---|---|---|
| 小说站地址 | `NB_SITE_NOVELS_URL` | 启停开关 | 对外 HTTPS 根地址，不带路径，主机名不得与 `NB_SITE_URL`、`NB_SITE_TELEMETRY_URL` 相同 |
| 小说站前端目录 | `NB_SITE_NOVELS_WEB_DIR` | 否 | 绝对路径，含可读 `index.html`（规则同 `NB_SITE_WEB_DIR`） |
| OIDC 客户端编号 | `NB_SITE_NOVELS_OIDC_CLIENT_ID` | 启用时必填 | 在 `account.neurobook.net` 登记的具备 `first_party_session_introspect` 能力的机密客户端 ID |
| OIDC 客户端密钥 | `NB_SITE_NOVELS_OIDC_CLIENT_SECRET` | 启用时必填 | 对应客户端密钥 |
| 会话签名密钥 | `NB_SITE_NOVELS_SESSION_SECRET` | 启用时必填 | 至少 32 个 Unicode 码点，用于本域 BFF 会话与分享票据签名 |
| OIDC 内网基地址 | `NB_SITE_NOVELS_OIDC_INTERNAL_URL` | 否 | 受信部署配置，服务端回程请求账号站时仅映射固定端点路径，不改变公网 `issuer` 校验与浏览器跳转 |
| 写复核缓存秒数 | `NB_SITE_NOVELS_SESSION_CHECK_TTL_SEC` | 否 | 1 到 3600 的整数，缺省 60 |

### 公开与管理 HTTP 接口（全部挂在 `novels` 入口）

认证与浏览器入口：

| 入口 | 作用 |
|---|---|
| `GET /auth/login?next=<相对路径>` | 发起 OIDC 授权码 + S256 PKCE 登录 |
| `GET /auth/callback` | 校验状态与回调，换码并建立 14 天 BFF 会话 |
| `POST /auth/logout` | 删除本域 BFF 会话并清 Cookie，尽力通知账号侧撤权（需同源 `Origin`） |
| `GET /api/novels/v1/me` | 读取当前登录会话概要与作者投影（含笔名与简介，输出 23）；未登录回 401 |
| `GET /novels/:workId`、`GET /novels/:workId/chapters/:chapterId`（含 `HEAD`） | 浏览器导航页与轻量 SEO/OG 注入；当 `unlisted` 入口带 `?key=<令牌>` 时兑换分享票据并 303 重定向至不含 `key` 的地址 |
| `GET /robots.txt`、`GET /sitemap.xml` | 搜索引擎规则与公开作品站点地图 |

作品、封面、分卷、章节、修订与导入接口（均在 `/api/novels/v1/` 下）：

| 类别 | 接口 | 权限 |
|---|---|---|
| 公开/授权读 | `GET works`、`POST works/resume`、`GET works/:workId`、`GET works/:workId/toc`、`GET works/:workId/cover`、`GET chapters/:chapterId` | 书库列表仅返回 `public`；`POST works/resume` 是只读的批量水合，游客可用（输出 18）；单作品、目录、封面与章节按统一可见性判定 |
| 用户中心（均需登录，输出 20 到 23） | `GET me/summary`、`GET me/bookshelf`、`GET/PUT/DELETE me/bookshelf/:workId`、`GET me/reading-history`、`GET me/reading-sync`、`PUT me/reading-positions`、`DELETE me/reading-positions`、`DELETE me/reading-positions/:workId`、`PUT me/reader-prefs`、`GET me/comments`、`PATCH me/author-profile` | 登录用户，只能操作自己的数据；同步写入另有账号维度限流（输出 21） |
| 作者公开主页 | `GET authors/:username`；`GET works?author=<用户名>` | 游客可用，输出 23 |
| 创作作品管理 | `GET studio/works`、`POST works`、`PATCH works/:workId`、`DELETE works/:workId`、`POST works/:workId/unlisted-token/rotate`、`PUT works/:workId/cover`、`DELETE works/:workId/cover` | 作者 |
| 分卷与调序 | `POST works/:workId/volumes`、`PATCH volumes/:volumeId`、`DELETE volumes/:volumeId`、`PUT works/:workId/volumes/order`、`PUT works/:workId/chapters/order`、`POST chapters/:chapterId/move` | 作者（带 `expectedTocVersion`） |
| 章节、草稿与版本 | `POST works/:workId/chapters`、`GET chapters/:chapterId/draft`、`PUT chapters/:chapterId/draft`、`POST chapters/:chapterId/publish`、`POST chapters/:chapterId/unpublish`、`DELETE chapters/:chapterId`、`GET chapters/:chapterId/revisions`、`GET chapters/:chapterId/revisions/:revisionId`、`POST chapters/:chapterId/revisions/:revisionId/rollback` | 作者（保存/发布/回滚带 `expectedDraftVersion`） |
| 两步导入 | `POST works/:workId/imports/preview`、`GET works/:workId/imports/:importId/items/:itemId`、`POST works/:workId/imports/:importId/commit`、`DELETE works/:workId/imports/:importId` | 作者 |
| 治理 | `GET admin/works`、`POST admin/works/:workId/remove`、`POST admin/works/:workId/restore`、`GET admin/audit-logs` | 管理员 |

### 字段与数量上限（默认验收上界，上线前经生产等价压测复核）

- 作品：`title` 1–80 码点、`subtitle` 0–120 码点、`synopsis` 0–2,000 码点、`themeColor` 为 `#rrggbb` 或空、`aiDisclosure` 必填且仅取 `human | ai_assisted | ai_generated`、`serialStatus` 仅取 `ongoing | completed | hiatus | dropped`、`visibility` 作者仅可设 `draft | unlisted | public`、`tags` 最多 10 个且单标签 1–24 码点；单部作品第一版最多 5,000 章。
- 封面：仅收 PNG、JPEG、WebP，单张至多 5 MB，分辨率至多 4096×4096 像素；拒绝 SVG、伪装扩展名与解压结构异常的图片。
- 章节：标题 1–80 码点、单章正文至多 100,000 码点、作者的话 0–2,000 码点、改稿备注 0–200 码点、`kind` 取 `chapter | prologue | epilogue | interlude | notice`。
- 导入：单次预览请求至多 15 MB、最多 500 个 `.txt`/`.md` 文件或拆出最多 2,000 章；单次确认直接发布至多 200 章（超出只能以 `draft` 导入后再分批发布）；每用户最多 3 个活跃暂存会话、全站活跃暂存上限 128 MB、全站并发导入解析槽 2。
- 所有状态变更 HTTP 请求须满足同源 `Origin` 校验（缺头或与 `NB_SITE_NOVELS_URL` 源不一致一律拒绝）。

## 输出与可观察行为

1. **OIDC 登录与本地会话。** `GET /auth/login` 生成 S256 PKCE、`state`（30 分钟有效）与 `nonce`，绑定浏览器 Cookie（支持同浏览器多标签页并发发起，最多保留 5 个待完成 state）并 302 跳转至账号中心授权端点。`GET /auth/callback` 校验浏览器绑定、回调 `iss` 与配置一致、单次原子消费 `state`、用机密客户端凭证换取令牌、验证 `id_token` 签名与声明并核对 `userinfo.sub === id_token.sub`，随后建立 14 天 BFF 会话（`__Host-nbnovels.session_token`，`HttpOnly; Secure; SameSite=Lax; Path=/`）、刷新本地作者投影并 302 回同源相对路径 `next`（拒绝外域与 `//`）。过期、重复或错误回调不破坏已有合法会话，落到可重新发起登录的错误页。`POST /auth/logout` 删除本域会话并清 Cookie，不结束用户在账号中心的主会话。
2. **派生会话撤权与条款复核。** 公开与有效票据读操作不调用账号模块。作者专属读（草稿/工作台）与普通写操作在距上次复核超过 `NB_SITE_NOVELS_SESSION_CHECK_TTL_SEC`（缺省 60 秒）时，调用 [`site.oauth-provider`](oauth-provider.md) 的一方派生会话检验端点；若返回 `revoked`、`banned` 或 `expired`，立即删除本地 BFF 会话并清 Cookie，分别回 401 `unauthenticated` 或 403 `account_banned`；若返回 `consent_required`，拒写并回 403 `consent_required` 引导重新登录补签条款；账号模块不可达时回 503 `unavailable`。管理员处置在请求解析校验完成后、进入本地写事务前强制实时复核（不走缓存），并要求复核返回 `role === "admin"`；复核完成后若超过 2 秒才进入写事务则放弃提交并回 503 `unavailable`。
3. **统一访问控制与 `unlisted` 票据兑换。** 作品详情、目录、封面、章节正文、OG 元信息（以及 [`site.novels-comments`](novels-comments.md) 的全部评论与计数入口）共用同一访问判定：
   - `public` 作品公开可读元数据与封面；其下章节仅当 `status === "published"` 且未软删时对外可读；
   - `draft` 作品或草稿/撤回/软删章节仅作者可见，其余主体回 404；
   - `removed` 作品对外（含封面与 OG）一律 404，仅作者可见下架状态与原因、管理员可见治理详情；
   - `unlisted` 作品访问 `/novels/:workId?key=<令牌>` 且令牌校验通过时，服务端种下绑定该 `workId` 与当前 `unlistedTokenVersion` 的短期签名 Cookie，并以 `303 See Other`、`Cache-Control: no-store`、`Referrer-Policy: no-referrer` 重定向至不含 `key` 的 `/novels/:workId`；后续目录、章节、封面、评论、计数及 OIDC 登录往返均凭该 Cookie 放行。令牌错误或已重置时拒绝并回 404；作者重置令牌或将作品改回 `draft` / 管理员下架后，旧票据立即失效。非 `public` 资源的响应一律带 `Cache-Control: private, no-store`。
4. **作品管理与聚合口径。** 登录用户可新建、编辑、软删除自己的作品，并显式填写 `aiDisclosure`。作品 `visibility` 与章节 `status` 独立：在 `draft` 作品下发布章节不会把作品自动变为 `public`。作品列表、详情与统计返回的 `wordCount` 为其下未删且 `status === "published"` 章节的当前发布版正文字数之和，`publishedChapterCount` 为对应章节数，`lastChapterPublishedAt` 为这些章节首次发布时间 `publishedAt` 的最大值（撤回或软删最后发布的章时重算；改错别字或回滚历史修订不刷新该时间）。
5. **封面上传、安全校验与分发。** 上传封面按字节流校验大小上限、图片格式结构与像素尺寸，去重存入对象存储并替换作品封面引用。`GET /api/novels/v1/works/:workId/cover` 经输出 3 访问判定后返回原始图片字节，响应必带准确 `Content-Type`、`X-Content-Type-Options: nosniff`、`Content-Security-Policy: default-src 'none'; sandbox` 与 `Cross-Origin-Resource-Policy: same-origin`；仅凭内容哈希或旧缓存不得绕过作品权限。
6. **分卷、统一目录排序与带版本保护的重排。** 作品可建任意分卷，也允许章节不归属任何分卷（`volumeId: null`）。目录列表与阅读页上下章导航共用同一排序：未分卷章节按 `sortOrder` 排在最前，其后按分卷 `sortOrder` 依次排列各卷及其卷内章节 `sortOrder`。删卷时不删除其下章节，默认将未删章节移至未分卷组尾部。建卷、删卷、重排卷序、重排全书章节与单章跨卷移动均须校验 `expectedTocVersion`（且校验卷/章归属本作品、全量重排集合与当前未删项完全一致），在单事务内更新顺序并递增 `tocVersion`；版本不匹配回 409 `toc_conflict`。
7. **草稿乐观并发与不可变修订发布。** 每章拥有独立 `chapter_drafts` 与递增 `draftVersion`。保存草稿 `PUT /chapters/:id/draft` 必须带 `expectedDraftVersion`，匹配才覆盖并使 `draftVersion + 1`，冲突回 409 `draft_conflict` 并带最新 `draftVersion` 与时间戳，不覆盖对方内容。发布 `POST /chapters/:id/publish` 必须带 `expectedDraftVersion`（确保冻结的是客户端所见草稿），支持 `migrationMode: "auto" | "reset"` 与可选 `idempotencyKey`（同一 `idempotencyKey` 24 小时内重放返回原结果，不重复建修订或二次迁移段评）。发布成功后新增不可变修订（`versionNo` 递增）、将章节 `status` 置为 `published` 并同步更新 `publishedRevisionId` 与 `latestRevisionId`。
8. **撤回、软删与一键回滚。** 撤回 `POST /chapters/:id/unpublish` 将章节 `status` 置为 `draft`、`publishedRevisionId` 置为 `null`（对外 404），但保留 `latestRevisionId` 与草稿内容；软删章节对外 404 并重算作品聚合。作者可查看本章版本历史列表与单版只读预览，并调用 `POST /chapters/:id/revisions/:revisionId/rollback`（须带 `expectedDraftVersion`）一键回滚：服务端追加一条新版本号的不可变修订（`sourceKind: "rollback"`，内容取自目标修订），同步更新草稿并递增 `draftVersion`，同时触发 [`site.novels-comments`](novels-comments.md) 的回滚重锚规则。
9. **NeuroBook 方言发布净化、批注保密与字数一致。** 发布冻结修订时，服务端按与桌面端共享的纯 TS 方言词法与写作字数规则解析正文：
   - 剥离文件头 YAML frontmatter；
   - 剥离 `<comment ...>正文</comment>` 与旧写法 `<inline-comment ...>正文</inline-comment>`（含块级、行内、嵌套与实体编码），保留被批注正文、彻底丢弃批注意见；遇到无法可靠闭合或畸形的批注候选时采用**失败关闭**，拒绝发布并回 422 `malformed_comment_tag`，绝不当普通 HTML 转义公开；
   - 仅按白名单重建安全标签与类型化属性（CommonMark/GFM 基础元素、`<br>`、`<ruby>`/`<rt>`、`<mark>`、`<sup>`/`<sub>`、`bilingual`/`callout`/`align` 块与安全颜色字面量）；`<html>...</html>` 可渲染块与所有非白名单标签一律转义为纯文本；链接经 URL 规范化仅放行 `http:`、`https:`、`mailto:` 并附 `rel="noopener noreferrer ugc"`；正文中的外部图片不输出 `<img>`（降级为纯文本说明或链接）；
   - 公开阅读块 HTML、纯文本、段评原句摘录与公开字数全部由这同一份安全公开块树派生，公开接口永不返回原始 `contentMd`。历史修订保留原 `contentMd` 与 `sanitizerVersion`，未来升级安全规则时可在不改变段落标识的前提下重建安全 HTML。
10. **两步 `.txt`/`.md` 上传预览与确认导入。**
    - 预览 `POST /works/:workId/imports/preview` 在读流前先取得并发解析槽与用户/全站暂存配额，流式累计字节，超限即中止读流并回 413 `payload_too_large`；收到服务停止信号时立即中断在途读取；
    - 编码探测优先识别 UTF-8 / UTF-16LE / UTF-16BE BOM，无 BOM 时严格 UTF-8 解码，失败回退 `gb18030`；出现解码替换字符 `U+FFFD` 时返回 `encodingWarning` 提示作者核对；
    - 多文件模式按 [`workspace.folder-kinds`](../workspace/folder-kinds.md) 中文自然排序（平局按原文件名字典序）；单文件 `.txt` 自动拆章排除“第三回合”“第一节课”及句末标点等误判，**绝不静默丢弃章前文本**（归入显式标注的前言预览项），空章与含批注章节均标告警；
    - 预览响应仅返回 `importId`、编码信息与章节摘要（含来源范围、字数、前 120 字摘录与告警）；作者可通过 `GET .../imports/:importId/items/:itemId` 按需查看任意候选章全文；
    - 确认 `POST /works/:workId/imports/:importId/commit` 须带 `expectedTocVersion` 与可选 `idempotencyKey`，支持改名、剔除、与上一章合并、调序、选目标分卷与初始状态（`draft` 或 `published`，其中直发上限 200 章）；合并后重新校验每章字数上限与全书总章数上限；提交原子消费该 `importId` 并删除暂存文件，重复提交相同 `idempotencyKey` 重放结果，重复提交不同键回 409 `import_already_committed`。
11. **轻量 SEO/OG 注入、站点地图与统一安全头。** `GET`/`HEAD` 访问 `/novels/:workId` 或 `/novels/:workId/chapters/:chapterId` 且 `Accept` 含 `text/html` 时，响应必带 `Vary: Accept` 与与静态页面一致的安全头（CSP、HSTS 由代理加、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy`）。仅当输出 3 判定为公开可读（公开作品；若是章节路径还须章节归属该作品且已发布未删）时，才按文本/属性/URL 各自上下文严格转义后注入 `<title>`、`<meta name="description">`、`og:*` 与基于配置公网地址生成的 `<link rel="canonical">`（不含 `?key=`）；其余情形一律不泄露书名、章名与简介并带 `noindex, nofollow` 与 `Cache-Control: private, no-store`。`/sitemap.xml` 仅列出 `public` 作品与其中已发布章。
12. **管理员处置与审计。** 管理员可按筛选检索全站作品，执行下架（记录必填或可选原因，作品立即变为 `removed`）与恢复（恢复至下架前可见性或明确指定目标可见性），每次处置与不可变审计记录在同一本地写事务内提交；审计记录包含操作者账号 ID、动作、目标作品 ID、时间与脱敏参数。
13. **双维限流与磁盘水位保护。** 建书、上传封面、导入预览、发布章节与重置链接等写接口同时受 IP 维度（经规范来源地址）与登录账号维度（按 `userId`）分别限流，任一超限回 429 `rate_limited` 与 `Retry-After`。数据目录所在分区剩余空间低于安全阈值时拒绝新封面上传与导入暂存，回 507 `storage_low` 并记录告警日志。
14. **作品详情页与阅读页。** 阅读器本身是共享包 [`nb-reader`](../../adr/0069-nb-reader-shared-reader-package.md)，站点只提供章节数据、评论与登录；渲染只信任服务端净化后的块 HTML，阅读器不再净化。
    - 公开书库首页（`/`）直接呈现筛选栏与双列书目卡。
    - 14a 手机沉浸：手机宽度（容器不超过 720 像素）默认只有正文；顶栏与底栏悬浮在正文上方，唤出与收起不推动正文（首块位置不变），页面不横向滚动。点正文中间唤出栏，栏开着时点正文先收栏。
    - 14b 手机的底栏有五个入口：目录、进度、外观、Aa、听书。目录、进度、Aa 各打开一块底部面板；外观按钮不开面板，在跟随、浅色、深色之间轮换；听书暂不可用，灰显。栏收起时不可聚焦也不可读（`inert` 与 `aria-hidden`）。评论在顶栏，手机上以底部抽屉打开。
    - 14c 点击判定：选区存在时先清选区、不翻页；点评论气泡或链接按各自的动作处理、不翻页；栏已开时先收栏；其余按位置判定。手机分页模式把正文区三等分，左三分之一翻上一页、右三分之一翻下一页、中间唤出栏；横向滑动翻页，竖向或过短的拖动不翻页。桌面分页靠两侧箭头与键盘（`←` `→` `Space` `PageUp` `PageDown`，`Alt+←` `Alt+→` 换章，`Esc` 收面板）；焦点在按钮、链接等控件上时空格交给控件。正文里的链接：`http` 与 `https` 在新标签页打开，`mailto` 交给浏览器处理，其它协议不放行。
    - 14d 阅读偏好（全站一份，存在浏览器本地 `nb-site-novels.reader-prefs`）：阅读方式（连续滚动、单页分页、双页对开）、字号（16、17、19、21）、行距（1.65、1.85、2.05、2.2）、段距（紧凑、标准、宽松）、字体（宋体、楷体、黑体）、桌面正文列宽（640、700、760）、章扉版式（居中典籍、左齐轻书）、是否显示段评气泡。读取兼容旧版只有四个字段的存档，字段缺失或取值不认识时逐项回缺省；旧存档里已有的宋体、黑体取值仍有效，缺省是宋体。宋体与楷体的字体随站点内置，读者的设备上没有也能显示同一副字面；字体只在进入阅读页后按需下载，且只下载当前页面用到的字所在的部分，访客入口与别的页面不为它多下载；字体没到位或下载失败时先用系统自带的字体显示，到位后阅读器重新排版，阅读位置不丢。黑体用系统自带的字体，不内置。内置字体都以本站地址的 woff2 文件提供，在站点的内容安全策略下每个字片都能加载；它们按 SIL Open Font License 1.1 分发，站点在 `/font-licenses.txt` 以纯文本提供两款字体的版权行与许可全文，界面上不放说明或链接。外观（跟随、浅色、深色）归站点外观，阅读页里改它就是改全站外观，偏好里不再另存一份；阅读位置只存在浏览器本地，不上传，按章记录，换章与离开页面（含 `pagehide` 与页面转入后台）时落盘。
    - 14e 方言块完整呈现：`bilingual`、`callout`、`align`、颜色标记、注音、引用与标题在亮色与深色下文字对比度不低于 4.5。分页只按块装页：每个块恰好出现在一页，任何块都不被拆开，放不下就整块移到下一页；单块比整页还高时独占一页并在页内滚动；末页留出作者的话与章末操作的高度，放不下时末块移到新页，仍放不下才页内滚动；每页内容都不被裁切。
    - 14f 桌面：纸面宽 960 像素，正文列宽三档 640、700、760；段评以并栏打开（宽 380），打开与关闭前后正文列宽不变、只平移；视口至少 1160 像素且未开并栏时双页对开可用，开并栏或视口变窄自动落回单页，手机恒为单页。双页对开读到章末时有“本章完”收尾屏（作者的话、评论入口、下一章按钮）：正文页数为奇数时在最后一对的右叶，为偶数时再翻一次到一对只有收尾的章末对（左叶收尾、右叶空白纸）；章末对不算正文页，页数读数与阅读位置都不含它。
    - 14g 详情页：单列，主动作最醒目——有本地阅读位置且该章仍已发布时是“继续阅读 第N章”（N 与阅读页章扉用同一个取数来源，标题没有章序时只写“继续阅读”），否则是“开始阅读”；目录按卷折叠，默认只展开最新一卷；作品评论放在目录下方，默认收起，标题带条数，点开才显示列表。
    - 14h 状态与动效：章节加载中、章不存在、章不可读时舞台给对应占位；`409 revision_outdated` 提示刷新并保留草稿；所有状态提示落在常驻定高的位置、不推动周围内容。入场、切章与翻页动效尽量只动 `transform` 与 `opacity` 并尊重 `prefers-reduced-motion`（滚动模式下并栏开合的 `padding-right` 过渡是已知例外）。
    - 已知限制：详情页目录没有“展开本卷较早的 N 章”；站点界面文字目前只有简体中文；阅读位置只记到块与段落，不含滚动偏移；听书入口灰显。

15. **站点外壳与导航。** 除沉浸页（阅读页 `/novels/:workId/chapters/:chapterId` 与写作台 `/studio/works/:workId`）外，所有页面共用一个站点外壳：顶栏、会话提示条（登录状态变化、条款复核等）与页脚在换页时保持不动，只有中间的页面内容切换。沉浸页不带外壳，自己管顶部。顶栏从左到右是品牌、搜索框、写作入口与头像菜单；游客没有头像菜单，改为登录按钮；头像只显示昵称首字（不加载账号站头像图）。头像菜单列出创作中心、（管理员才有）管理、外观与退出。视口宽度不超过 720 像素时搜索框收成顶栏上的一个按钮，点开后占满顶栏；极窄宽度下品牌后缀与昵称先让位，不出现横向滚动。页面内容与顶栏左缘对齐。
16. **搜索。** 搜索入口只有顶栏的一个搜索框。提交后跳 `/search?q=<词>`，结果页的词只从地址读取，后退、前进与直接打开同一个地址都回到同一批结果；提交空词回到不带词的结果；在结果页里改筛选条件不滚回页顶。搜索只匹配作品卡上看得到的字段：标题、简介与作者的对外名（笔名，没设时取账号显示名，见输出 23；大小写不敏感，包含即命中）；副标题与作者用户名不参与匹配，命中的词在卡上标亮（输出 19）。
17. **切页、加载与会话提示。** 切页用淡出再淡入：旧页先淡出，新页等旧页淡出完再淡入，两页不同时可见；旧页淡出期间与新页入场期间都不可点（`inert`），切换后滚回页顶；点链接到加载慢的页面时，顶部有一条加载进度条，不另弹提示。系统开启减弱动效（`prefers-reduced-motion`）时过渡缩成很短的淡入淡出，新页仍等旧页退场。点退出只结束本站会话（输出 1），不离开小说站；在写作台与管理页上点退出，先回首页再退出，写作台有未保存内容、用户在确认里选了留下时，这次退出也不做。
18. **继续阅读批量水合。** `POST /api/novels/v1/works/resume`，请求体 `{items: [{workId, chapterId}]}`，最多 20 项，超出或形状不对回 400 `bad_request`；游客可用，只读，不占写入限流，响应带 `Cache-Control: private, no-store`。浏览器只在本地存阅读位置，这个接口一次取回书名、作者显示名、封面与章名。结果保持请求顺序，同一 `workId` 重复时只取第一项；作品不是 `public`、已下架或已删，或章不属于该作品、未发布，该项直接不出现在结果里，不报错。每项返回 `workId`、`title`、`authorName`、`themeColor`、`hasCover`、`coverUrl`、`chapterId`、`chapterTitle`、`chapterIndex`（该章在作品已发布章的阅读顺序里的序号，从 1 起，顺序与输出 6 的目录排序相同）与 `publishedChapterCount`。
19. **首页与搜索页的列表。** 首页、搜索页与标签页共用一套作品列表：按最近更新平铺，书目是发丝线分隔的目录条目；排序、连载状态（连载中、已完结、暂停更新、已弃坑）与创作标注（人工原创、AI 辅助、AI 生成）收进“筛选”入口，桌面是浮层、窄屏是抽屉，入口上标出非默认项个数；标签与非默认的筛选各以一枚可移除的条件显示在摘要行，搜索词不是条件，只写在页面标题里（“搜索“词””）；有任何条件时摘要行最右有“清除筛选”。摘要行定高，条件增减不推动下方列表；加载中的骨架条目与真实条目等高。搜索无结果时给“清除筛选”与“修改搜索词”（聚焦顶栏搜索框），列表请求失败给错误与重试。本机有阅读记录且地址不带搜索词与标签时，列表上方显示“继续阅读”条：最近读的一部带“继续阅读”按钮直达那一章，其余在读的书（最多 20 部）收在“其余 N 部”下拉里；书名、作者、封面与章名由输出 18 一次取回，接口没有返回的作品不显示、也不删本机记录，接口失败时整条不出现；可移除当前这一部（只删本机记录）并撤销；没有记录时整条不出现，水合前后条的外框高度不变（桌面 100px、窄屏 136px）。

20. **书架。**登录用户可把公开作品加入、移出自己的书架，`PUT` 与 `DELETE me/bookshelf/:workId` 幂等；每人至多 500 条，满了再加回 409 `shelf_full`；非公开、已下架或不存在的作品加入回 404。`GET me/bookshelf` 按加入时间倒序分页，每项是作品摘要加 `addedAt`、`readChapterIndex`（该作品的有效阅读位置所在章的序号，没有为 `null`）与 `publishedChapterCount`，前端以后者大于前者判“有更新”。作品之后变成不可见时条目保留、列表里不出现。`GET me/bookshelf/:workId` 回 `{inBookshelf}`，详情页的“加入书架”据此显示；游客点击该按钮引导登录。
21. **阅读位置与偏好的跨设备同步。**登录用户的阅读位置与阅读偏好存在账号里，本机存储仍是阅读器的即时存储，游客不调任何同步接口。规则：
    - 只同步 `chapterId`、`paragraphKey`、`blockIndex` 与 `updatedAt`，不含 `scrollTop`、`pageIndex`；
    - `updatedAt` 以客户端写入时刻（毫秒）为准，服务端对晚于 `now + 5 分钟` 的值按 `now` 记；两端按“`updatedAt` 严格大者胜，相等时服务端胜”合并，逐作品一行；
    - 删除是软删：服务端保留删除标记，比较时刻取 `COALESCE(deleted_at, updated_at)`，标记时刻不早于记录时刻，使另一台设备能知道“这条被删了”；标记保留 90 天，写入时顺手清理；
    - 每人至多 300 条有效记录（有效记录加标记合计也受同一上限），超出时丢最旧的（刚推的那条就是最旧的时，它回 `stale`）；`PUT me/reading-positions` 每次至多 20 条，块序号 `blockIndex` 至多 100 万，逐条按上述规则合并并回每条结果；
    - 阅读偏好整份按时间取新，只校验形状与大小（至多 16 个键，键名与值的类型受限，整份至多 2 KB），不按枚举校验取值，阅读器读取时逐字段回退缺省；本机在同步采用了别处的偏好后，已打开的阅读器与设置页会重读，不会把旧值整份推回；
    - 登录确认后客户端拉 `GET me/reading-sync`（有效记录、近 90 天删除标记与偏好）并与本机逐项合并，本机有而服务端没有或更新者推上去，这是游客本机记录并入账号的唯一时机；阅读时按作品合并推送，持续阅读时每个标签页至多每 10 秒推一次，页面转入后台时用 `keepalive` 冲刷且不排在慢请求后面；推失败不影响阅读；同一浏览器的另一个标签页换了账号或退出时，这个标签页在推送前核对本机存档的属主，不一致就丢掉待推的并重新确认会话，不把位置记到新账号名下；
    - 删除历史（单条或清空）先调服务端，成功后才删本机；离线失败只提示失败，不做离线删除队列；首页继续阅读条上的移除先收起再调服务端，服务端失败时记录在下一次拉取时回到本机，不弹错；退出前最多等 3 秒让待推的位置推完；
    - 同步写入按账号每分钟 60 次、按来源地址每分钟 600 次限流，超出回 429 `rate_limited`，客户端当作推失败。
22. **阅读历史与我的评论。**`GET me/reading-history` 分页返回有效阅读位置对应的公开作品，项含作品摘要、章节标题、`paragraphKey` 与 `updatedAt`，不可见作品不出现；`GET me/comments` 分页返回本人未删除的评论，项含作品与章节标题、`anchorQuote` 与创建时间；`GET me/summary` 返回书架本数、在读作品数、评论数与公开作品数。游客的历史只出现在首页“继续阅读”条（本机，输出 18 与 19）；完整历史页只在登录后的用户中心里。
23. **笔名与作者公开主页。**作者的**对外名**是笔名（至多 24 个码点，去首尾空白，空串视为未设）、没设时取账号显示名、再没有取用户名；作品卡、详情页、搜索、批量续读、SEO 与管理页的作者列都用对外名，评论仍显示账号显示名。`PATCH me/author-profile` 设置 `{penName, bio}`，简介至多 160 个码点，两者都是纯文本，除换行外的控制字符被拒；登录时刷新账号投影不覆盖这两项。`GET authors/:username` 对游客开放，返回对外名、简介、公开作品数、总字数与最近更新；该账号没有任何公开作品，或用户名不存在，都回同一个 404 `not_found`，不暴露用户名是否存在。没有“公开主页”开关：有公开作品就有主页。`GET works?author=<用户名>` 在书库列表上加作者过滤，沿用排序与分页。
26. **写作台的富文本编辑器与外壳。** 作者工作台 `/studio/works/:workId` 的写作视图用 NeuroBook 的富文本编辑器（`@notnotype/nb-markdown/editor`）编辑正文，取代原生文本框；目录总表、作品设置、导入与版本历史对话框的外观不变。
    - 26a 存与读：草稿仍存 Markdown 文本（`contentMd`），经编解码器读写；作者没改过的块写回原字节，不被重新排版；编辑器写不出 Markdown 时不交出新稿、不自动保存，状态轨提示，保存与发布禁用。站点只开批注、提示块、对齐、双语、注音、文字标记六种方言与核心语法，不带 frontmatter；不提供图片、贴图、`html` 嵌入的入口，粘贴进来的图片不上传、`<img>` 只留替代文字；链接只认 `http`、`https`、`mailto`；读到不认识的写法时以原样块显示、字节保留。
    - 26b 工具：固定工具条常驻稿面上方（撤销重做、块类型、粗体、斜体、删除线、文字颜色、列表、引用、提示块、对齐、批注、链接、更多）；空行输入 `/` 唤出块插入菜单，选中文字不弹浮动条。批注意见在卡片里读写，卡片头标明“私有批注”只有作者自己看得到，删除批注保留被批注的文字；窄屏同样可读写。快捷键：`Ctrl/⌘+B`、`I`、`Shift+S`、`E`、`K`、`Alt+M`（批注），`Ctrl/⌘+S` 立即保存，`Ctrl/⌘+\` 折叠目录树，编辑器与页面间不重复触发。
    - 26c 字数与上限：状态轨的字数与发布时的口径一致（输出 9 的 `countWords`，被批注的正文计入、意见不计）；正文上限 100,000 个码点，达 80% 起状态轨显示“当前 / 上限”，超出时保存与发布禁用并以危险色标出。
    - 26d 保存状态与冲突：已保存、未保存、保存中、保存失败可重试、远端已更新、写不出在状态轨原位切换，不推动稿面；输入后约 1.5 秒无新输入自动保存，输入法组字期间顺延到组字结束；切章、发布、离开页面前先保存，失败则留在原章。远端已更新（409 `draft_conflict`）时给“载入”（确认后丢弃本地输入，重读草稿）与“覆盖”两个动作，冲突期间不自动保存。发布被拒回 `malformed_comment_tag`（输出 9）时，状态轨给出提示，不再给“定位第 N 行”。
    - 26e 桌面外壳：顶栏、目录树、状态轨落在页面底色上，三块之间不用分隔线与实底分格；顶栏左为返回、书名与目录树开关，中为写作、目录总表（带章数）、作品设置，右为版本历史、保存草稿、发布本章（唯一主按钮）、当前章的“更多”（预览、撤回、删除）与头像；容器宽不超过 1100 像素时目录总表里带图标的次要动作（新建卷、导入）收成图标按钮，不超过 860 像素时写作视图的版本历史去掉版本号、保存草稿收成图标按钮，三栏的标签组始终居中、不压住左右两侧的控件；目录树按卷折叠，当前章以浮起的纸笺标出，状态只标“有未发布改动”与从未发布的草稿章，章字数在当前章常显、其余章悬停或聚焦才显；目录树折叠进入专注态时稿面由 720 像素平滑加宽到 760 像素。
    - 26f 手机（容器不超过 720 像素）：顶栏单行 52 像素，左为目录抽屉按钮与书名下拉（写作、目录总表、作品设置、返回创作中心），右为保存、发布与“更多”（版本历史、预览、账号）；目录在左抽屉里，卷与章的行高 44 像素；格式工具条贴在稿面底部，横向滑动，软键盘弹出时贴在键盘上沿、稿面底部留出同样高度；斜杠菜单、色板、批注卡、链接卡与方言编辑条不被工具条与屏幕边缘遮住；页面不横向滚动。
    - 已知限制：真机软键盘与输入法组合输入的行为按浏览器而定；不提供图片与表格入口；从 Word 或网页粘贴富文本时的结构取决于编辑器的粘贴解析，没有逐一验证；对齐编辑条在对齐块滚出屏幕顶之外时不跟随；站点界面文字目前只有简体中文。

## 状态与转换

| 对象 | 状态 | 转换 |
|---|---|---|
| 作品 `visibility` | `draft`、`unlisted`、`public`、`removed` | 作者可在 `draft`/`unlisted`/`public` 间切换；管理员可将任意未删作品置为 `removed` 或恢复 |
| 章节 `status` | `draft`、`published`、`hidden` | 创建为 `draft`（`publishedRevisionId = null`）；发布/回滚 → `published`（`publishedRevisionId` 非空）；撤回 → `draft`（`publishedRevisionId = null`，`latestRevisionId` 保留） |
| 导入暂存会话 | `receiving` → `ready` → `committing` → `committed` / `aborted` / `expired` | 仅 `ready` 可进入 `committing`；TTL 清理只删过期且非 `committing` 的会话；进程启动清一切残留 `receiving` 与孤儿文件 |

时序与寿命：

- OIDC `state` 有效 30 分钟且单次消费；本域 BFF 会话最长有效 14 天，不因浏览读请求无限延长；分享票据默认有效 24 小时，但作品重置 `unlisted` 令牌、切回 `draft` 或被管理员下架后立即作废。
- 账号侧发生封禁、改角色、自己改密码、管理员重置密码、管理员结束全部会话或停用客户端时，对应派生授权立即失效（见 [`site.oauth-provider`](oauth-provider.md)）：普通写与作者读操作至迟在下一个复核周期（缺省 60 秒）被拒并清除本域会话；管理员处置在进入写事务前实时被拒；账号中心退出单次会话不撤权小说站 BFF 会话。
- 同一章节并发保存草稿或并发发布时，只有携带当前 `draftVersion` 的请求成功，其余回 409 `draft_conflict`；同一作品并发重排或导入提交时，只有携带当前 `tocVersion` 的请求成功，其余回 409 `toc_conflict`。
- 重启服务后，已保存草稿、已发布修订、作品封面与未过期的本域 BFF 会话照常有效；未提交的导入暂存会话若处于 `ready` 且未过期仍可提交，处于 `receiving` 的在启动扫描时清理。
- 服务端到账号站的 OIDC/检验请求，若配置了 `NB_SITE_NOVELS_OIDC_INTERNAL_URL`，仅请求固定端点路径、禁止跟随 HTTP 重定向并设 3 秒超时，绝不以请求 `Host` 或回调参数构造目的地。

## 副作用与数据

- 结构化数据落在 `<数据目录>/novels.db`（WAL 模式，独立迁移，禁止 `ATTACH` 其它库）；封面等二进制对象经抽象 `BlobStore` 落在 `<数据目录>/blobs/novels/<前两位>/<sha256>`；导入暂存落在 `<数据目录>/novels/staging/`，不进入备份。
- 定时清理任务（任务名供测试控制入口调用）：`purge` 清理过期的 OIDC state、过期 BFF 会话、24 小时前的发布幂等记录、过期且非 `committing` 的导入暂存及孤儿文件，并清理宽限期后不再被在线库引用的封面文件（不影响备份对象池里的历史快照引用）。
- 备份副本经 `prepareBackupCopy` 清空导入暂存与过期 state，并与快照封面清单一同保护（见 [`site.operations`](operations.md)）。
- 账号中心发生人工注销时，须按上线前同步更新的隐私政策处置本模块中的作者投影、私密草稿、公开作品与历史备份留存。

## 失败与恢复

| 码 | HTTP | 含义 | 调用方怎么办 |
|---|---|---|---|
| `unauthenticated` | 401 | 未登录、会话过期或已被账号侧撤权 | 引导重新经 OIDC 登录 |
| `account_banned` | 403 | 账号已被封禁 | 清除本地登录态并提示 |
| `consent_required` | 403 | 站点条款已升级，需先在账号中心补交同意 | 引导重新登录补签条款 |
| `forbidden` | 403 | 非作者、非管理员或来源头 `Origin` 不合法 | 拒绝操作 |
| `not_found` | 404 | 作品、分卷、章节、修订、封面、暂存会话或作者主页不存在或无权访问 | 展示不存在提示 |
| `bad_request` | 400 | 字段长度、枚举、排序集合或请求格式不合规则 | 按字段修正后重试 |
| `draft_conflict` | 409 | `expectedDraftVersion` 落后于服务端当前草稿版本 | 保留本地输入并提示刷新或确认覆盖 |
| `toc_conflict` | 409 | `expectedTocVersion` 落后于服务端当前目录版本 | 刷新目录后重试 |
| `import_already_committed` | 409 | 该导入暂存会话已被提交或正在提交 | 查看已导入章节，勿重复提交 |
| `payload_too_large` | 413 | 上传文件或导入请求超出大小/数量上限 | 缩小文件或拆批上传 |
| `unsupported_media_type` | 415 | 封面格式/结构非法或导入文件扩展名不支持 | 更换合规图片或文本文件 |
| `malformed_comment_tag` | 422 | 正文含无法可靠闭合或解析的 `<comment>` / `<inline-comment>` 批注，按失败关闭拒绝发布 | 修正批注标签后再发布 |
| `shelf_full` | 409 | 书架已满 500 本 | 提示先移出几本 |
| `rate_limited` | 429 | 触发 IP 维度或账号维度限流（附 `Retry-After`） | 等待后重试 |
| `storage_low` | 507 | 数据分区可用空间低于安全水位 | 暂停上传并通知运维 |
| `unavailable` | 503 | 账号模块检验不可达、实时复核超时、导入解析槽已满，或库正被占用；未预料的程序错误回 HTTP 500，正文 `error` 仍是 `unavailable` | 稍后重试 |

## 边界与兼容

- 公开合同是上表列出的 HTTP 路径、字段与上限、错误码、访问判定与安全头；不承诺内部数据库表结构、内部渲染库细节或暂存 JSON 格式。
- 作品与章节的 URL 锚点 `/novels/:workId`、`/novels/:workId/chapters/:chapterId` 一经发布不随标题、分卷与顺序变化。
- 信任边界：所有上传的 `.txt`/`.md`、Markdown 正文、封面字节、查询参数、回调参数与 `Host`/`Origin` 头均为不可信输入；模块与账号站间仅通过受控 HTTP（或同鉴权进程内桥）通信，不直接读取 `identity.db`。
- 拆分兼容：所有验收场景均通过黑盒 HTTP 与外部进程生命周期验证，拆为独立进程或换语言重写时公开合同不变。

## 验收与 Smoke

1. **端到端创作与公开阅读闭环**：通过 OIDC 登录建立本域会话 → 创建 `public` 作品并上传合规 PNG 封面 → 在线新建章节保存草稿并发布 → 匿名游客可浏览书库、作品详情、目录、封面与净化后的章节正文，且响应含安全头与正确 OG 元信息。
2. **OIDC 撤权与条款门槛传播**：登录后持本域 Cookie 正常写草稿；在账号中心分别执行重置密码、结束全部会话、封禁再解封、提高条款版本后，经测试控制拨钟过复核 TTL，验证小说站写请求与作者读请求被拒（含 `consent_required`），管理员降权后处置接口实时被拒；另验账号中心仅退出单次会话不踢掉小说站会话、小说站登出不结束账号中心会话。
3. **`unlisted` 全资源隔离与重置失效**：创建 `unlisted` 作品与已发布章并上传封面；无票据访问详情、目录、章节、封面与 OG 一律 404 且不泄露书名；访问 `/novels/:workId?key=<正确令牌>` 收到 303 + `no-store` + `no-referrer` 跳至干净 URL 并种票据，随后全资源可读且进程日志不含令牌原文；重置令牌后旧票据立即全部失效。
4. **双标签页并发冲突与幂等发布**：两客户端持同一 `draftVersion` 保存草稿，先到者胜、后到者得 409 `draft_conflict` 且正文未丢；同章节发布带 `idempotencyKey` 重复发送两次，只生成 1 条修订；两客户端持同一 `tocVersion` 跨卷调序，先到者胜、后到者得 409 `toc_conflict`。
5. **批注保密与 XSS 净化**：发布含块级/行内/嵌套 `<comment>`、旧写法 `<inline-comment>`、YAML frontmatter、`<html><script>`、恶意 `javascript:` 链接与外部图片的章节，验证阅读 HTML、纯文本与摘录均不含批注意见与脚本，合法 `<ruby>`/`<bilingual>`/`<align>` 正确呈现；提交未闭合 `<comment` 标签时被拒回 422 `malformed_comment_tag`。
6. **两步 `.txt`/`.md` 导入与资源边界**：分别导入 GB18030 整本 `.txt`（含章前文本、“第三回合”正文与空章）与多文件 `.md`（含“第三章”“第十二章”），核对预览保留前言且排序正确、单章预览可读、合并/改名/剔除后确认落库且重复提交不建双份；超 200 章要求直发被拒或限落草稿；并发超槽或上传中途服务收到 `SIGTERM` 时及时中止并清理孤儿暂存。
7. **管理员下架/恢复、重启与备份恢复**：管理员下架作品后对外详情/封面/OG/站点地图均立即 404，审计表有不可变记录，恢复后恢复可读；服务重启及从备份副本还原到空数据目录后，作品、修订与封面均可完整读取。

8. **站点外壳与切页**：游客与登录用户打开首页、搜索、详情页，顶栏品牌、搜索框、头像菜单与页脚在切页前后是同一批元素；旧页与新页在任一采样时刻不同时可见；旧页淡出期间点击旧页上的链接不触发导航；窄屏（320 到 720 像素）顶栏不出现横向滚动；搜索结果地址带词，后退回到上一批结果；管理员的头像菜单有“管理”，普通用户没有；沉浸页没有站点外壳。

9. **首页、搜索与继续阅读**：首页列表筛选取全枚举并带非默认项个数，点条件只移除这一项；搜索结果标亮标题、简介与作者显示名里的命中词，副标题与用户名不参与；预置本机阅读记录时继续阅读条显示最近一部与“其余”下拉，水合前后条高与列表位置不变，没有记录与有记录两种情况下列表位置差等于条高加间距；接口不返回的作品不显示也不删本机记录，批量接口 503 时整条不出现；搜索页与带标签的首页没有该条；窄屏 390 像素首页、搜索页与继续阅读条各状态不横向溢出。

24. **两台设备同步与删除。**设备甲读到第 5 章后推送，设备乙登录拉取后本机记录为第 5 章；乙随后读到第 6 章推送，甲再拉取得到第 6 章；甲在用户中心删除该作品历史后，乙再拉取时本机记录随之删除而不是推回；两台设备的时钟相差几分钟时，仍以写入时刻先后为准，晚于服务端 5 分钟以上的时间戳被按服务端时间记；并发推同一作品，终态是 `updatedAt` 最大的那一条。
25. **主页 404 不暴露用户名。**存在但没有公开作品的账号与根本不存在的用户名，`GET authors/:username` 的状态码、响应体与响应头一致；该账号发布第一部公开作品后立即有主页，作品全部下架或改回草稿后主页回到 404。

26. **写作台编辑器。** 桌面 1440 像素与手机 390 像素两种视口（编辑与批注、斜杠菜单与工具条、冲突、外壳两种视口都测；方言字节保真、超限禁用、切章与离开页面前先保存只测桌面）：打开一章，在编辑器里输入、加粗、插入提示块与批注（写意见），自动保存后读草稿的 `contentMd` 是对应的方言写法且未改动的段落字节不变；输入 `/` 选块、固定工具条各按钮可用；含 `<html>`、图片、脚注、数学的草稿读入后不丢字节；写入含 100,001 个码点的正文时保存与发布禁用；另一标签页先保存使本页得到 409，状态轨给出“载入”与“覆盖”，选“载入”后本地输入被丢弃并重读，选“覆盖”后草稿为本页内容；切章与离开页面前先保存；手机视口软键盘上抬时工具条贴键盘、浮层不被遮、页面不横向滚动。

Smoke：合同测试包里起真实进程覆盖 OIDC 登录、建书发章、导入预览提交与公开读的端到端用例。

## 实现合同

- 公开入口：`@notnotype/nb-site-novels` 导出 `createNovelsModule`、`prepareNovelsBackupCopy` 与配置校验入口；前端 `@notnotype/nb-site-novels-web` 仅从 `@notnotype/nb-site-novels-contract/constants` 读取公开常量与上限；跨进程/同进程一方会话检验统一经 `nb-site-identity` 的 `POST /api/identity/v1/oauth/first-party/session-check` 与 `session-revoke`。
- owner 为 `nb-site-novels`（后端与 SEO）及 `nb-site-novels-web`（前端）；模块不反向依赖 `nb-site-server`，不直接访问 `identity.db`。
- 关键不变量：1) 批注清洗走失败关闭（非法/未闭合 `<comment>`/`<inline-comment>` 拒发 `422 malformed_comment_tag`）；2) 草稿更新受 `draftVersion` 乐观锁保护，发布走 `idempotencyKey` 幂等落库，目录重排与导入提交受 `tocVersion` 保护；3) 封面按 SHA-256 去重落盘，软删除通过 `deleted_blobs` + `purge` 零引用复查回收，严禁直接删共享文件；4) `v-html` 只在 `nb-reader` 的 `ReaderBlockHtml.vue` 一处（它渲染服务端净化后的块 HTML、自己不净化），`nb-site-novels-web` 全包零 `v-html`（两处守卫测试锁定）。
- 写作台编辑器（输出 26）：编辑器组件 `StudioEditor` 以 `@notnotype/nb-markdown/editor` 的 `codecFor` 读写 `contentMd`，站点方言只含批注、提示块、对齐、双语、注音、文字标记与核心语法；扩展组用开关关掉图片上传、`![](…)` 输入规则、表情与 frontmatter（站点不带 frontmatter，`---` 是分割线），链接协议由扩展组的 `linkProtocols`（`SITE_LINK_PROTOCOLS`）守住，链接卡与粘贴清洗用同一个 `isAllowedHref`，宿主事务带 `MARKDOWN_HOST_TRANSACTION`；写不出 Markdown 时 `flush()` 返回 `unwritable`，页面不交出新稿也不保存。字数用 `countWords(text, BUILTIN_DIALECT_TABLE)`，上限按码点（`countCodePoints`）计，超限时 `saveDraft` 直接返回、不发请求。保存状态机留在 `StudioWorkPage.vue`（`draft`、`draftDirty`、`draftEditSeq`、`draftLoadSeq`、`saveDrainPromise`、`draftConflict`）：保存的写入目标只取稿面所属的章，载入别章失败时 `activeChapterId` 回到稿面所属章。壳在容器宽不超过 720 像素时走手机形态（`use-studio-layout.ts`）。编辑器栈（TipTap、ProseMirror、`nb-markdown`）只在写作台块里，不进访客入口与版式的闭包，`tests/build.test.ts` 机检入口闭包 gzip 不超 90 KB 与写作台块的体积上限。

## 证据

- 批准依据：[官方站扩展蓝图与官方小说站](../../proposals/site-novels.md)、[ADR 0065](../../adr/0065-official-site-subdomain-expansion-and-first-party-auth.md)、[ADR 0066](../../adr/0066-official-site-novels-content-and-comment-model.md)
- 实现入口：[`packages/nb-site-novels/src/index.ts`](../../../packages/nb-site-novels/src/index.ts)、[`packages/nb-site-novels-web/src/site.ts`](../../../packages/nb-site-novels-web/src/site.ts)、[`packages/nb-reader/src/index.ts`](../../../packages/nb-reader/src/index.ts)（阅读器共享包）、[`packages/nb-site-novels-web/src/components/studio/StudioEditor.vue`](../../../packages/nb-site-novels-web/src/components/studio/StudioEditor.vue)、[`packages/nb-site-novels-web/src/pages/StudioWorkPage.vue`](../../../packages/nb-site-novels-web/src/pages/StudioWorkPage.vue)（写作台）
- 合同测试：[`packages/nb-site-contract-tests/src/novels.test.ts`](../../../packages/nb-site-contract-tests/src/novels.test.ts)、[`packages/nb-site-novels/src/content/sanitizer.test.ts`](../../../packages/nb-site-novels/src/content/sanitizer.test.ts)、[`packages/nb-site-novels/src/covers-and-imports.test.ts`](../../../packages/nb-site-novels/src/covers-and-imports.test.ts)、[`packages/nb-site-novels-web/src/novels-app.dom.test.ts`](../../../packages/nb-site-novels-web/src/novels-app.dom.test.ts)、[`packages/nb-site-novels-web/tests/design-guards.test.ts`](../../../packages/nb-site-novels-web/tests/design-guards.test.ts)、[`packages/nb-site-novels-web/e2e/shell.e2e.ts`](../../../packages/nb-site-novels-web/e2e/shell.e2e.ts)、[`packages/nb-site-novels-web/src/shell.dom.test.ts`](../../../packages/nb-site-novels-web/src/shell.dom.test.ts)、[`packages/nb-site-novels-web/tests/build.test.ts`](../../../packages/nb-site-novels-web/tests/build.test.ts)、[`packages/nb-reader/src/pagination.test.ts`](../../../packages/nb-reader/src/pagination.test.ts)、[`packages/nb-site-novels-web/src/novels-app.dom.test.ts`](../../../packages/nb-site-novels-web/src/novels-app.dom.test.ts)、[`packages/nb-site-novels-web/e2e/reader.e2e.ts`](../../../packages/nb-site-novels-web/e2e/reader.e2e.ts)、[`packages/neuro-book/e2e/lab-nb-reader.e2e.ts`](../../../packages/neuro-book/e2e/lab-nb-reader.e2e.ts)、[`packages/nb-site-novels-web/e2e/discover.e2e.ts`](../../../packages/nb-site-novels-web/e2e/discover.e2e.ts)、[`packages/nb-site-novels-web/src/library.dom.test.ts`](../../../packages/nb-site-novels-web/src/library.dom.test.ts)、[`packages/nb-site-novels-web/src/discover-resume.dom.test.ts`](../../../packages/nb-site-novels-web/src/discover-resume.dom.test.ts)、[`packages/nb-site-novels/src/me/reading.test.ts`](../../../packages/nb-site-novels/src/me/reading.test.ts)、[`packages/nb-site-novels-web/src/host/reading-sync.dom.test.ts`](../../../packages/nb-site-novels-web/src/host/reading-sync.dom.test.ts)、[`packages/nb-site-novels-web/src/host/account-sync.dom.test.ts`](../../../packages/nb-site-novels-web/src/host/account-sync.dom.test.ts)、[`packages/nb-site-novels-web/src/author.dom.test.ts`](../../../packages/nb-site-novels-web/src/author.dom.test.ts)、[`packages/nb-site-novels-web/e2e/me.e2e.ts`](../../../packages/nb-site-novels-web/e2e/me.e2e.ts)、[`packages/nb-site-novels-web/e2e/author.e2e.ts`](../../../packages/nb-site-novels-web/e2e/author.e2e.ts)、[`packages/nb-site-novels-web/src/studio-work-page.dom.test.ts`](../../../packages/nb-site-novels-web/src/studio-work-page.dom.test.ts)、[`packages/nb-site-novels-web/src/components/studio/StudioEditor.dom.test.ts`](../../../packages/nb-site-novels-web/src/components/studio/StudioEditor.dom.test.ts)、[`packages/nb-site-novels-web/tests/build.test.ts`](../../../packages/nb-site-novels-web/tests/build.test.ts)、[`packages/nb-site-novels-web/e2e/studio-editor.e2e.ts`](../../../packages/nb-site-novels-web/e2e/studio-editor.e2e.ts)、[`packages/nb-site-novels-web/e2e/shell.e2e.ts`](../../../packages/nb-site-novels-web/e2e/shell.e2e.ts)
- Smoke：[`packages/nb-site-contract-tests/src/novels.test.ts`](../../../packages/nb-site-contract-tests/src/novels.test.ts)、[`packages/nb-site-server/image/smoke.ts`](../../../packages/nb-site-server/image/smoke.ts)
