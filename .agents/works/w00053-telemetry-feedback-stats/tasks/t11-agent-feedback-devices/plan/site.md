# 官方站与合同包（S1 到 S3）

依据 `feedback.protocol` 输出 13 到 23、`site.feedback` 输出 19 到 25。现有结构的调研（2026-12-10，Explore）：合同包 `packages/nb-site-feedback-contract/src`（`limits.ts`、`failure-codes.ts`、`rules.ts` 的 `responseIssues`、`environmentIssues`、`response.ts` 的 `EnvironmentSchema`、`admin.ts`、`path-constants.ts`）、模块 `packages/nb-site-feedback/src`（`ingest.ts`、`store.ts`、`migrations/0001_init.sql`、`purge.ts`、`backup.ts`、`config.ts`、`admin.ts`、`index.ts`）、限流包 `packages/nb-site-rate-limit`、面板 `packages/nb-site-web`。仓库里没有 `checkResponse` 这个名字，对应物是 `responseIssues`。

## S1 `packages/nb-site-feedback-contract/src`

- `limits.ts`：加 `ISSUE_BATCH_MAX = 16`、`ISSUE_TOOL_MAX = 64`、`ISSUE_TEXT_MAX = 500`、`ISSUE_PROFILE_MAX = 64`、`MESSAGE_TITLE_MAX = 100`、`MESSAGE_BODY_MAX = 5000`、`MESSAGE_CONTACT_MAX = 200`、`MESSAGE_CATEGORIES`、`FORMAT_VERSION = 1`；单位按码点。
- `rules.ts`：纯函数 `issueBatchIssues(value)`（外壳：对象、`format`、`reports` 1 到 16 项、不认识的字段；返回 `{field}` 或 null）、`issueReportIssues(report)`（单份）、`messageIssues(value)`。复用 `environmentIssues`、`responseIdentity` 的编号写法。码点数按原样算。控制字符规则同 `feedback.messages` 输入（标题与联系方式不含控制字符；正文只允许换行与制表符；报告简述同标题）。
- `failure-codes.ts`：`invalid_batch`、`invalid_message`、`storage_full` 进入收件失败码。
- `path-constants.ts`：`FEEDBACK_PATHS` 加 `issues`、`messages`；`FEEDBACK_ADMIN_PATHS` 加 `reports`、`reportsSummary`、`reportsDelete`、`messages`、`usage`。
- `response.ts`、`admin.ts`：回应与管理接口的 TypeBox 形状（报告项、反馈项、筛选查询、用量）。`PageQuery` 只有分页，报告与反馈各自再加筛选参数的 schema；`anchor` 前缀沿用 `d`（服务端日）。
- 测试：表驱动，每个字段的边界（0、上限、上限加一、控制字符、孤立代理项）、外壳每种坏法、`装得下`（16 份简述各 500 个码点的紧凑 UTF-8 JSON 小于 64 KiB，含最长的 `environment` 与 `profile`）。

## S2 `packages/nb-site-feedback`

- **迁移**：`migrations/0002_issues_messages.sql`，在 `migrations.ts` 登记；只往前、不含 `PRAGMA`、`ATTACH`、`VACUUM`（`packages/nb-site-server/AGENTS.md`）。
  - `feedback_issue(report_id PRIMARY KEY, day, tool, issue, profile, environment_json, bytes) WITHOUT ROWID`，`tool` 与 `day` 各一个索引（筛选与汇总）。
  - `feedback_message(message_id PRIMARY KEY, day, category, title, body, contact, environment_json, read, bytes) WITHOUT ROWID`，`day`、`read` 各一个索引。
  - 报告表另有 `app_version` 列（记入时从环境里取出）与 `(app_version)`、`(day DESC, report_id)` 两个索引：管理接口按应用版本精确筛、按服务端日倒序同一天按编号排，没有列就只能逐行解 JSON。反馈表同理建 `(day DESC, message_id)`。
  - `feedback_usage(kind PRIMARY KEY, rows, bytes)`：份数与字节的计数，随记入与删除在同一个事务里加减（同 `feedback_tally` 的做法），避免每次收件 `COUNT(*)`。迁移里要播种 `('issue',0,0)`、`('message',0,0)` 两行（没有初值，加减的 `UPDATE` 命中不了行，计数永远是 0）。
- **`store.ts`**：加 `recordIssues(batch, now)` 与 `recordMessage(message, now)`，事务用现有的 `immediate()`；两个地址的先后不同，各自逐字照 Spec 实现：报告（输出 15）是外壳、收件端已满（`storage_full`）、再逐份判字段、重发、每小时额度、记入；反馈（输出 17）是字段、编号已记入过（200 重发）、收件端已满、每小时额度、记入，所以重发已记入的反馈在表满时仍得 200。表驱动测试各给一行。字节按存下的各列的 UTF-8 长度加固定开销估，上限判“已有加这次是否超过”，一批记到一半越过上限时照常记完（输出 22）。
  - **一批多份的额度**：`nb-site-rate-limit` 的 `check` 给的 `commit` 用捕获的计数加 1，批内先连 `check` 16 次再 `commit` 16 次只会多记 1，每小时额度形同虚设（缺省 30 个请求每 10 分钟，每请求 16 份，约 2880 份每小时，对 Spec 的 60 份）。所以逐份严格依次做“`check`、记入、`commit`”，中间不插别的 `check`、`commit`、`sweep`（限流包的约束）；`check` 不过的这份标 `deferred`、`retryAfter` 取它给的秒数。事务回滚时已 `commit` 的计数多记，量有限（一批至多 16），接受。限流包不改。测试：额度为 5 时一批 16 份得到 5 份 `recorded`、11 份 `deferred`，再来一批仍是 `deferred`。
- **`ingest.ts`**：加两个路由，前置检查（内容类型、`admit` 取来源并计请求额度、64 KiB）复用现有函数；外壳不合回 `invalid_batch` 与 `field`；报告整批被请求额度限流时整批 429，单份额度用完时标 `deferred` 与 `retryAfter`；回应体按输出 13、16。两种限流器各用自己的键（`issueLimiter`、`messageLimiter`），额度来自 `config.ts`。限流器共四个（报告额度、报告请求额度、反馈额度、反馈请求额度），都要放进 `index.ts` 的定时 `sweep` 数组，否则长跑后键数涨到上限。
- **失败回应**：现有路由的 `jsonOnly`、`invalid` 回的是 `invalid_response`；两个新地址要回 `invalid_batch`、`invalid_message`，所以前置检查复用、错误码映射另写一份，不改答卷那边的行为（合同测试里加“答卷地址的回应不变”一格）。
- **`config.ts`**：加 Spec 配置表里的 8 个环境变量与校验范围（`NB_SITE_FEEDBACK_ISSUE_LIMIT` 等，缺省 60、30、5、30、100000 与 200 MiB、20000 与 100 MiB）。
- **`purge.ts`、`backup.ts`**：不改；测试证明 `purge` 不删两张新表、备份保留它们（现有备份只在副本里 `DELETE feedback_response`）。
- **`admin.ts`**：按 `site.feedback` 输出 19 到 25 的接口表加 `GET reports`、`GET reports/summary`、`DELETE reports/:id`、`POST reports/delete`（无筛选回 `validation_failed`，一个事务删、回实删份数）、`GET messages`、`PATCH messages/:id`、`DELETE messages/:id`、`GET usage`。删除要让内容不留在库文件里：沿用 `purge.ts` 的 WAL 截断做法，删除后调一次。查询：`tool` 精确匹配、`contact` 的“包含”用 `LIKE ... ESCAPE`，把 `%`、`_`、`\` 先转义；`pageSize` 至多 100，`anchor` 走索引，没有无界扫描。批量删除按 Spec 在一个事务里完成：S2 用 10 万行的库量一次，超过 1 秒就回头改 Spec 为分批（改前先说明收件在这段时间被挡住）。
- **测试**：store 单测（事务顺序、两种上限、`usage` 的加减、重发不占额度、删除后同编号按新的处理）；合同测试交子代理（第 8 节第 1 段）。

## S3 `packages/nb-site-web`

- `router.ts` 在 `/admin` 下加 `reports`、`messages`；`pages/admin/AdminNav.vue` 的 `NAV` 加两项“Agent 的报告”“用户反馈”。
- 页面：`ReportsPage.vue`（上方按工具汇总与两张表的用量，下方 `DataTable`；工具与应用版本是输入框，日期是范围；“删除符合筛选的报告”只在有筛选时可用，确认写明大约删几份即 `total`，删完显示实删份数）、`MessagesPage.vue`（按类别、日期、未读筛，联系方式搜索；点一份看全文并标已读，能改回未读、能删除）。文字一律当纯文字（不用 `v-html`）。
- 查询状态：`pages/admin/list-query.ts` 本来就是任意多字段的 `ListSchema`（`oneOf`、`matching`、`searchText`、`readListState`），两页直接声明自己的 schema，不改它；日期范围按“服务端日（UTC）”输入与显示，标签写明，不按浏览器本地日。`AdminListFrame` 只有 `head`（`PageHeader` 的单行 meta）、默认、`foot` 三个槽，放不下“汇总带加筛选控件”：本片第一步在 `ReportsPage` 里把汇总带放在 `AdminListFrame` 之外、筛选控件放进默认槽顶部，读 `UsersPage.vue` 确认；放不下再给 `AdminListFrame` 加一个 `toolbar` 槽（同时改 `site.admin` 的面板条目）。
- `http/feedback-admin.ts` 加客户端函数；e2e 的 `fake-api.ts` 加两组夹具，夹具用合同包的 `issueReportIssues`、`messageIssues` 检查每份。
- 测试：dom 测试管筛选与批量删除的可用条件；`reports-messages.e2e.ts`（子代理，1440 与 1024 两个宽度）；`e2e/real/` 真实进程冒烟（主会话）：收一份报告与一份反馈、筛、标已读、删。
