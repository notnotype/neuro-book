# w00037 t11 统计看板：查询接口与适配器 实施计划

起草时主工作区 master 是 `e772b9d86`（说明里写的 `0575dc80c` 之后又进了两个文档提交，代码没变）。Work 的 worktree `.worktree/w00037-official-site`（分支 `feat/w00037-official-site`）的 HEAD `a729103ea` 已在 master 里，开工时先快进到 master。Spec、Task 记录读主工作区的。文中“探针”是起草时在 `/tmp/w00037-t11-plan/lab/` 跑的一次性脚本（Bun 自带的 SQLite，迁移用仓库里的 `0001_init.sql`），数字在第 11 节“探针”。

## 1. Context

**为什么做。** t06 把上报算进了聚合，t10 把看板页面、图表与视图模型做好了，但没有读聚合的接口：看板现在按 Spec 的路径直取、把回答当视图模型（`packages/nb-site-web/src/pages/admin/dashboard/source.ts:1-10`），真实服务上 404，各块显示“服务的回答看不懂”。本 Task 做三件事：

1. 统计模块的六个只读查询接口（`site.telemetry-dashboard`），连同它们在合同包里的 schema；
2. 前端的适配器：把响应转成 t10 定的视图模型，换掉 `source.ts` 的直取，把看板接到真实数据；
3. 合同测试补齐三条一直等着“能从外面读聚合”的黑盒验收，删掉 `nb-site-contract-tests` 里临时直读聚合表的例外。

**依据。** `docs/specs/site/telemetry-dashboard.md`（`planned`，本 Task 实现并晋升）；`docs/specs/site/telemetry-ingest.md`（聚合的算法、批与游标）；`docs/specs/telemetry/protocol.md`（字段与取值、“已有名字的含义不变”）；`docs/specs/site/accounts.md` 输出 7（问身份）、输出 10（同意门槛不管别的模块的接口）、输出 22（错误形状）；`docs/specs/site/operations.md` 输出 7（相邻版本）、输出 11（测试控制入口）；ADR 0059；t06 计划 3.2、3.8 与两节审查处理；t10 计划 3.2、3.5、D8 与“B5 实现审查的处理”。

**已定的事（不推翻）。**

- 问身份：账号模块导出 `whoami(request) => Promise<Response>`；统计模块自己声明这个函数形状、自己解析状态、账号 id、角色与 503；进程入口的适配器转接（t07 计划 3.11，开发者 2026-11-24 追认）。ADR 0059 不改。
- `errors` 的维度是 `owner` 与 `code` 一对。
- 读到的是“各维度彼此对得上、最近记入的可能还没算进去”的数；不做“按天发布”。
- 页面、图表与视图模型归 t10 且已完成；本 Task 可以改视图模型，连同页面一起改（t10 计划 3.5“与 t11 的分界”）。图表库、版式与配色不动。

**工作方式。** 主会话写统计模块、合同包与前端适配器（含纯逻辑单测与包内测试）；合同测试由主会话写（它们决定接口合同）；浏览器 e2e 与 fixture 交 Sonnet 子代理（第 8 节）。本计划的末节有 7 条要先定的事，正文按每条的推荐写；改了推荐时先改本计划再开工。

**没做的一步。** implementation-planning 要求含架构取舍时另请一个只拿到目标的子代理独立出一版设计再对照。本计划由一个子代理起草，没有再派子代理；主会话审本计划时按需补这一步。

## 2. 技术选型

| 问题 | 选用 | 理由 | 否决 |
|---|---|---|---|
| 查询参数的解析 | 手写：读 `URLSearchParams`，逐个键按规则判，报出不合规则的键名 | 与反馈模块管理接口同一种写法（`packages/nb-site-feedback/src/admin.ts:142-158`）：同一个键给了几次、多出不认识的键都要报键名，`c.req.query()` 只给第一个值、看不见 `__proto__` | 用合同包的 TypeBox 查询 schema 做 `Value.Check`：多出的键在错误里的 `instancePath` 是父路径，报不出键名（t06 探针 9 同类结论） |
| 日期与 ISO 周 | 统计模块已有的 `src/days.ts`（`serverDayAt`、`formatServerDay`、`isoWeekMonday`、`isoWeekMondayOf`、`formatIsoWeek`），补一个 `parseServerDay` | 已有、已测，UTC 整数运算 | 引入日期库：只要几行整数运算 |
| 活跃数与留存的计算 | 读聚合表的原始份数，在 JS 里按 Spec 输出 2 的条件求和（后缀和） | 探针：400 天的源数据 2.4 毫秒、JS 计算 2.7 毫秒；条件“`first`、`more` 或不小于 k”在 SQL 里要按窗口展开、不好读 | 改聚合加“预算好的活跃数”列：要迁移，且同一天的数会随窗口内后来的日子变 |
| 缓存 | 不缓存 | 最重的默认请求在 10 毫秒以内（第 11 节）；数随聚合每 10 分钟变，缓存要跟游标失效 | 按聚合游标缓存：没有收益 |
| 响应 schema | 合同包里用 TypeBox 写、响应用 `additionalProperties: false`（照反馈合同包的 `strictObject`） | 合同测试与前端 fixture 用 `Value.Check` 核对，多带字段也拦下 | — |
| 问身份的解析 | 统计模块自己写一份 `identityOf`（照 `packages/nb-site-feedback/src/admin.ts:82-96`） | 已定：模块自己声明、自己解析 | 抽一个共用小包（像 `nb-site-rate-limit` 那样）：它要认识账号模块的回答形状，等于绕过 ADR 0059 决策 2 依赖账号的合同，t07 计划 3.11 已否 |
| 前端的响应校验 | 适配器手写最少的检查（单位、认识的分档名、数组），认不出就当 `malformed` | 浏览器代码只许导入合同包的 `./constants`，不带 TypeBox（`packages/nb-site-web/tests/boundary.test.ts:35-36`） | 在浏览器里跑 TypeBox 校验：多 20 KB 左右（t10 B5 量过） |

## 3. 关键设计

### 3.1 接口的形状（参数、缺省值、响应）

六个接口都在 `TELEMETRY_API_PREFIX`（`/api/telemetry/v1`）下，只有 `GET`。按末节第 1 条的推荐：日期参数都可省，省略时按服务端日（模块时钟）算；跨度用“截止加长度”给，前端只发长度，不需要知道服务端今天是哪天。

| 接口 | 参数（都是查询串，全部可省，除注明） | 限制 | 缺省 |
|---|---|---|---|
| `overview` | `day`（`YYYY-MM-DD`） | 合法日历日 | 服务端今天 |
| `series/active` | `to`（`YYYY-MM-DD`）、`days`（整数） | `days` 1 到 400 | `to` 今天，`days` 28 |
| `series/retention` | `to`（`YYYY-Www`）、`weeks`（整数） | `weeks` 1 到 26；`to` 是存在的 ISO 周 | `to` 是今天所在周的上一周（最后一个满了的周），`weeks` 4 |
| `series/online` | `to`（UTC 时刻，`toISOString()` 的写法）、`hours`（整数） | `hours` 1 到 336（14 天） | `to` 是当前心跳段的起点（只含已经结束的段），`hours` 24 |
| `breakdown` | `dimension`（必填）、`day` | `dimension` 是下面的维度之一 | `day` 今天 |
| `errors` | `to`、`days`、`appVersion`（可选） | `days` 1 到 7；`appVersion` 合协议 `appVersion` 的写法或是 `other` | `to` 今天，`days` 1，不按版本筛 |

`series/online` 的 `to` 向下取整到段的起点；窗口是 `[to - hours, to)`。未来的日期照收，没有数据就是空。同一个键给了几次、多出不认识的键、取值不合规则：400 `validation_failed`，`fields` 是这些键名（`site.accounts` 输出 22 的形状）。`days`、`weeks`、`hours` 的写法 `^[1-9][0-9]{0,3}$` 再判范围。

`breakdown` 的维度（`BREAKDOWN_DIMENSIONS`）与聚合维度的对应：`version`→`app_version`、`channel`、`form`、`os`（系统：`os_version` 按第一个 `-` 之前的前缀合计，`windows`、`macos`、`linux`、`other`）、`osVersion`（`os_version` 原样）、`arch`、`locale`、`region`、`noticeSeen`→`notice_seen`。`os` 与 `osVersion` 两个都给是末节第 2 条的推荐。

**分段（输出 6）。** 每个响应的 `segments` 按清单版本分段、按版本从小到大：读每日上报与心跳的聚合按匿名档版本（`anonymousManifest`），`errors` 按使用档版本（`usageManifest`）。接口不跨段相加。

**没有数据与零（输出 7）。** 一个日子（`overview` 的窗口、`series/active` 的一天、`breakdown` 的那一天）在任何一个版本里有每日上报，它就出现在**每一段**里，没有这个版本的上报的段给 0；所有版本都没有上报的日子不出现。这样前端按名字把几段加起来时是对的：活跃数对每份上报是线性的（每份是否计入只看它自己的 `daysSinceLast` 与位置），只要每段列的日子相同，各段相加等于把所有上报放在一起算（第 3.2 节的推导）。留存的安装周、在线的心跳段同理：任何一段有，就每段都列。

**口径（输出 8）。** 每个响应带 `unit`（`"reports"` 或 `"heartbeats"`）；`overview` 另带 `denominator: "daily_reports"`（开启比例的分母）。

响应形状（合同包 `src/dashboard.ts`；`Count` 是非负整数，`ServerDay` 是 `YYYY-MM-DD`，`IsoWeek` 是 `YYYY-Www`，`Instant` 是到毫秒的 UTC 时刻）：

```ts
OverviewResponse = {unit: "reports", denominator: "daily_reports", day: ServerDay,
  segments: {anonymousManifest: Version, reports: Count /* 那一天的每日上报 */, usageEnabled: Count,
             windows: [{days: 1, active: Count, fresh: Count}, {days: 7, …}, {days: 28, …}]}[]}
ActiveSeriesResponse = {unit: "reports", from: ServerDay, to: ServerDay,
  segments: {anonymousManifest: Version, days: {day: ServerDay, daily: Count, weekly: Count, monthly: Count, fresh: Count}[]}[]}
RetentionResponse = {unit: "reports", from: IsoWeek, to: IsoWeek, weeksAfter: [1, 2, 4, 8],
  segments: {anonymousManifest: Version, cohorts: {week: IsoWeek, start: ServerDay /* 那一周的周一 */, fresh: Count,
             retained: (Count | null)[] /* 与 weeksAfter 一一对应 */}[]}[]}
OnlineResponse = {unit: "heartbeats", from: Instant, to: Instant, segmentMinutes: 15,
  segments: {anonymousManifest: Version, points: {start: Instant, beats: Count, forms: Record<string, Count>}[]}[]}
BreakdownResponse = {unit: "reports", day: ServerDay, dimension: BreakdownDimension,
  segments: {anonymousManifest: Version, reports: Count, rows: {value: string, reports: Count}[], rest: {reports: Count} | null}[]}
ErrorsResponse = {unit: "reports", from: ServerDay, to: ServerDay, appVersion: string | null,
  segments: {usageManifest: Version, buckets: string[] /* 这一版的分档名，从小到大 */, reports: Count /* 带使用段的份数 */,
             errors: {owner: string, code: string, reports: Count, buckets: Record<string, Count>}[],
             rest: {reports: Count, buckets: Record<string, Count>} | null,
             crashes: Record<string, Count>, upgrade: {none: Count, succeeded: Count, failed: Count}}[]}
```

- `forms` 列出那一版匿名档心跳 `form` 的全部取值，没有的给 0（输出 4 的“按运行形态分”）。`buckets`、`crashes` 列出那一版的全部分档名，没有的给 0。
- `breakdown` 的 `rows` 按份数从多到少、同数按取值；`errors` 的行同样。
- `rest` 是输出 5 的“少于 5”合计；没有被合并的格子时为 `null`。小格子的范围按末节第 3 条：`breakdown` 的行与 `errors` 的行（`owner` 与 `code` 一对）合并；分档分布（每行的 `buckets`、`crashes`、`upgrade`）不合并。门槛 5 在每一段里各自判。
- `retained` 为 `null`：那一周（W+n）还没过完（它的周日不早于服务端今天）；过完了而没有上报为 0。
- `errors` 只有带使用段的上报（`telemetry_usage_count` 的 `reports` 维度）；没有使用段的每日上报不进分母（t06 第 2 片保证“使用档版本与使用段同在同不在”）。

失败：`{"error":{"code":…,"fields":[…]?}}`，码与状态见 `DASHBOARD_FAILURE_STATUS`；程序错误 500 `internal`（同反馈的管理接口，`packages/nb-site-feedback/src/admin.ts:357-360`）。所有响应带 `Cache-Control: no-store`。

### 3.2 每个接口读哪张表、怎样算

聚合表的形状在 `packages/nb-site-telemetry/migrations/0001_init.sql:80-161`。不需要新迁移：算这些所需的列都在。

| 接口 | 读的表与列 | 读的日期范围 |
|---|---|---|
| `overview` 活跃与新增 | `telemetry_daily_activity`（`server_day`、`manifest_anonymous`、`days_since_last`、`reports`） | `[day-27, day]` |
| `overview` 份数与开启 | `telemetry_daily_count` 的 `total` 与 `usage_enabled = 'true'` | `day` |
| `series/active` | `telemetry_daily_activity` | `[to-days-27+1, to]`（至多 427 天） |
| `series/retention` | `telemetry_daily_cohort`，`install_week IN (要的周)`、`install_week <> 'older'` | `[第一个周一-7, 最后一个周一+8×7+6]` |
| `series/online` | `telemetry_heartbeat` 按 `(segment, manifest_anonymous, form)` 求和（跨 `app_version`） | `[to-hours, to)` 换成段号 |
| `breakdown` | `telemetry_daily_count` 的一个 `dimension`（`os` 读 `os_version` 再按前缀合计） | `day` |
| `errors` | `telemetry_usage_error`（`owner`、`code`、`count_bucket`）与 `telemetry_usage_count`（`reports`、`crashes`、`upgrade`），`appVersion` 给了时加 `app_version = ?` | `[to-days+1, to]` |

`days_since_last` 的编码：`first`=0，1 到 28 原值，`more`=29（`0001_init.sql:19`）；交叉表里 8 到 29 合成 8（`0001_init.sql:103-110`）。

**活跃数（输出 2）。** 截至 D 的 N 日活跃，窗口里第 k 天（k 从 1 起）是 `e = D-N+k`，那天计入的份数是 `c₀(e) + Σ_{v≥k} c_v(e)`（`more`=29 不小于任何 k≤28）。每天先算后缀和 `S_e[k] = Σ_{v=k}^{29} c_v(e)`，于是一个窗口是 N 次查表。`daily` 就是那天的份数（k=1 时每份都计入）。新增是窗口里 `c₀` 的和。实现放纯函数 `activeCounts(countsByDay, day, windows)`（3.3），按版本分开算。各段相加的推导：每份上报计不计入只取决于它自己的日子与 `daysSinceLast`，计数是逐份相加，所以按任意分组分开算再相加，与放在一起算相同；条件是各段列出的日子一致（3.1“没有数据与零”）。

**留存（输出 3）。** 安装周 W 的新增：交叉表里 `install_week = W`、`days_since_last = 0` 的份数（读的范围从 W 的周一往前 7 天起，容下发送方本地周与 UTC 周的错位）。第 n 周（n 为 1、2、4、8）的留存：W+n 那一周的周一到周日，按“截至周日的 7 日活跃”算，第 k 天（周一为 1）计入 `c₀ + Σ_{v≥k} c_v`，交叉表的封顶档 8 不小于任何 k≤7，所以封顶不影响结果（t06 计划 3.2 已按这个算法设计交叉表）。`installWeek` 满 12 周发 `older`，第 8 周在其内。安装周按发送方本机的 ISO 周、日子按 UTC，在周的边界上会差一天：Spec 写明。一个安装周在任何一段里有交叉表的行就出现。

**在线（输出 4）。** 按段号求和；有心跳的段出现，`forms` 补齐取值。

**分维度与小格子（输出 5）。** 每段：取那一天该维度的全部 `(value, reports)`；`os` 先按前缀合计；`reports < 5` 的合并进 `rest`；`reports` 字段是这一段那一天的 `total`。

**同一次读到的各维度彼此对得上（时序）。** 一个请求的全部读放在一个同步的 `db.transaction(...)`（普通的 DEFERRED，只读）里，问身份的 `await` 在它之前，事务里没有 `await`。聚合一批也是同一条连接上的同步事务，所以一次读不会落在一批的中间（`packages/nb-site-telemetry/src/aggregate.ts:13`）。写这个事务是为了把“读在同一个快照里”写成代码里看得见的约束，以后有人在读里加了 `await` 会撞到事务。

**库不可用（输出 1、失败表）。** 读出 `isDbUnavailable(error)`（`packages/nb-site-telemetry/src/store.ts:168-170`）为真的错误时回 503 `unavailable` 并记一行 `telemetry.dashboard_db_unavailable`（warn，带 `dbCode`）。WAL 下别的进程占着写锁不挡读（探针 b），所以写入口回 503 的那种状况下看板照常回 200：这正是“读不被阻塞”。

**数据量与限制。** 第 11 节探针：最坏输入（每天每段 64 个版本、错误表每天 64 版本乘 31 个拥有者乘 6 档）下，默认请求都在 10 毫秒以内；400 天的活跃 5 毫秒左右；60 周的交叉表扫描 18 到 27 毫秒（所以 `weeks` 上限定 26，要扫的约 35 周）；14 天的在线 95 到 147 毫秒；28 天的错误 400 到 500 毫秒（所以 `days` 上限定 7，最坏约 70 毫秒）。都同步执行、不分块：14 天在线超过 100 毫秒只在伪造的上报撑满版本上限时出现，且只在管理员拉 14 天时发生，按已知限制写进模块头与 Task 记录（“窄场景选简单改法”）。第 5 片用测量脚本在本机复量，数字写进 Task 记录。

### 3.3 `packages/nb-site-telemetry/`：查询接口

新增：

- `src/dashboard.ts`：`createDashboardApp(options: {queries: DashboardQueries; clock: {now(): number}; log: TelemetryLog; whoami: (request: Request) => Promise<Response>}): Hono`。每个请求：设 `Cache-Control: no-store`；问身份（3.4）；解析查询参数（3.1 的表，缺省按 `clock.now()` 的服务端日）；调 `queries`；`onError` 把业务拒绝转成错误体，`isDbUnavailable` 转成 503，其余记 `telemetry.unhandled_error`（只带错误类型）回 500 `internal`。路由用合同包的 `DASHBOARD_PATHS`。
- `src/dashboard-queries.ts`：`createDashboardQueries(db: Database): DashboardQueries`，语句在这里准备一次；六个方法收已解析的整数参数（服务端日、段号、周一），回合同包的响应类型；每个方法体是一个 `db.transaction(...)`。
- `src/activity.ts`：纯函数 `activeCounts`、`cohortRetention`、`mergeSmallCells(rows, min)`、`osFamily(value)`。没有库、没有时钟。
- `src/identity.ts`：`identityOf(answer: Response): Promise<"admin" | "user" | "anonymous" | "unavailable">`，规则照 `packages/nb-site-feedback/src/admin.ts:82-96`：状态码不是 200、读不成 JSON、形状不认识的一律 `unavailable`，不当作匿名。
- `scripts/measure-dashboard.ts`：造第 11 节的最坏数据，对六个查询各计时 5 次，打印最小、最大值；照 `scripts/measure-ingest.ts` 的写法。

修改：

- `src/index.ts`：`TelemetryModuleOptions` 加 `readonly whoami: (request: Request) => Promise<Response>`；`site` 由 `new Hono()`（`src/index.ts:98`）换成 `createDashboardApp(...)`；文件头第 6 行“要问账号模块的事……由适配器作为参数传进来”改成现在的说法。
- `src/days.ts`：加 `parseServerDay(text): number | null`（合法日历日才回）。
- `src/testing/module.ts`：`createTestModule` 加可选的 `whoami`，缺省回管理员。
- `AGENTS.md`：“源码分工”加查询接口一条（四个新文件各干什么、计算放纯函数、读在一个事务里）。

权限的先后：问身份在解析参数之前，所以匿名带坏参数得 401、不是 400（与反馈的管理接口相同，`packages/nb-site-feedback/src/admin.ts:111-116`）。

要守的不变量：

- 读之间没有 `await`（同一快照）；
- 账号模块不可用、回答读不懂都回 503，不放行；
- 只经问身份判权限，不看同意门槛（`site.accounts` 输出 10 写明别的模块的接口不在门槛之列）；
- 不读写原始表（看板只读聚合；原始上报不该出现在任何响应里）。

### 3.4 `packages/nb-site-server/src/modules.ts`：装配

`telemetry.create` 给 `createTelemetryModule` 加 `whoami: (request) => context.whoami(request)`，与反馈模块同一种写法（`modules.ts:95`）；第 47-51 行的注释加一句“站点地址上的看板接口问身份经入口的转接”。转接在建完全部实例之后才接上、之前回 503（`src/whoami.ts:7-8`），请求只在受理之后到，所以正常请求总在接上之后。

### 3.5 `packages/nb-site-telemetry-contract/`：合同

新增：

- `src/dashboard-constants.ts`（不导入 TypeBox）：`DASHBOARD_PATHS`（相对前缀：`overview`、`activeSeries`、`retentionSeries`、`onlineSeries`、`breakdown`、`errors`），`DASHBOARD_FAILURE_CODES = ["validation_failed", "unauthenticated", "forbidden", "unavailable"] as const`（第一个带 `fields`）与类型、`DASHBOARD_FAILURE_STATUS`，`BREAKDOWN_DIMENSIONS`、`ACTIVE_WINDOWS = [1, 7, 28]`、`RETENTION_WEEKS_AFTER = [1, 2, 4, 8]`、`SMALL_CELL_MIN = 5`、`HEARTBEAT_SEGMENT_MINUTES = 15`、`DASHBOARD_LIMITS`（3.1 表里的上下限与缺省）、`DASHBOARD_UNITS`。名字以合同包定的为准：t10 计划 3.2 的 `TELEMETRY_FAILURE_CODES` 是建议名，统计合同包里已有写入口的 `INGEST_ERROR_CODES`，看板这组叫 `DASHBOARD_*` 免得混。
- `src/dashboard.ts`（TypeBox）：六个响应 schema 与六个查询 schema（查询 schema 给合同测试拼参数、给文档看；模块不拿它校验，见技术选型）、`DashboardErrorBody`；`Static` 类型同名导出。
- `src/schema.ts`：`strictObject`、`nullable`、`literalUnion`，照 `packages/nb-site-feedback-contract/src/schema.ts`，不从包入口转出。
- `src/dashboard.test.ts`：每个响应 schema 收一份合格样例、拒多余的键、拒负数与错的日期写法。

修改：`src/constants.ts` 加 `export * from "./dashboard-constants"` 与 `export type * from "./dashboard"`；`src/index.ts` 加两行转出；`src/constants.test.ts` 第 47 行附近加断言能到的文件里有 `dashboard-constants.ts`（现有的“不导入 TypeBox”检查自动覆盖它）；`AGENTS.md` 第 10 行“现在只有路径前缀”改成现在的内容。

`./constants` 子路径已经有（`package.json` 的 `exports`），`nb-site-web/vite.config.ts` 里也已经没有统计合同包的无副作用声明（第 37 行的注释写明两个合同包都只从 `./constants` 导入）：t10 交接里“加 `./constants` 代替那条声明”已在 t10 B5 审查第 12 条做完，本 Task 只要把新常量放进不导入 TypeBox 的文件。

### 3.6 `packages/nb-site-contract-tests/`：合同测试

新文件 `src/telemetry-dashboard.test.ts`，辅助 `src/testing/dashboard.ts`（`dashboardRequest(url, jar, path, query)`：补站点 `Host`，回 `JsonResponse`；`signInDashboardAdmin` 照 `testing/feedback.ts:279` 的 `signInFeedbackAdmin`）。普通用户照 `feedback-admin.test.ts` 的做法经注册码注册。每组在 `beforeAll` 里起进程、建账号、登录、发上报、拨钟、跑 `aggregate`；用例只发看板请求、断言。所有成功响应先 `Value.Check(合同包的 schema, body)`。

| 编号 | 用例 | 对应 |
|---|---|---|
| D1 | 匿名调六个接口各得 401 `unauthenticated`；普通用户各得 403 `forbidden`；错误体过 `DashboardErrorBody` | 输出 1；验收 4 |
| D2 | `create-admin` 建的管理员还没补交同意：六个接口照常 200 | 输出 1（门槛不管统计接口） |
| D3 | 第 1 天 `first`、第 2 天 `daysSinceLast` 1、第 9 天 7（拨钟记入）：`series/active?to=<第9天>&days=9` 里第 2 天 `weekly` 1、第 9 天 `weekly` 1、`monthly` 1 | 验收 1；输出 2 |
| D4 | 同一天两份不同的上报：那天 `daily` 2；`overview?day=` 的 1 日窗口 `active` 2 | 验收 2 |
| D5 | 当天 5 份 `windows-11`、2 份 `linux`：`breakdown?dimension=os` 只有 `windows` 一行 5、`rest` 2；`dimension=osVersion` 同理 | 验收 3；输出 5 |
| D6 | 中间隔一天没有上报：那天不在 `series/active` 里；有上报而没有 `first` 的那天 `fresh` 为 0 | 输出 7 |
| D7 | 记入 N 份、跑 `aggregate`：`overview` 当天 `active` 是 N | Smoke（本 Spec 与 `site.telemetry-ingest` 的“记入后在聚合里看到”） |
| D8 | 同一份每日上报发两次、跑 `aggregate`：那天 `daily` 1 | `telemetry.protocol` 验收 1“聚合里只算一份” |
| D9 | 记入一份、跑 `aggregate`、读那天的 `daily`；拨到第 8 天、跑 `purge`、再读：都是 1 | `site.telemetry-ingest` 验收 1“聚合数不变” |
| D10 | 带使用段的上报若干：`errors` 的分母、行、`rest`、`crashes`、`upgrade`、`buckets` 补 0；只带匿名档的上报不进分母；`appVersion` 筛选 | 输出 5、7；接口表 `errors` |
| D11 | 三次心跳落在同一段、一次在下一段：`series/online` 两段 3 与 1，`forms` 补齐；当前段不在缺省的窗口里 | 输出 4 |
| D12 | 安装周 W 的 `first` 两份、W+1 周内一份 `daysSinceLast` 3：`series/retention` 里 W 的 `fresh` 2、第 1 周 1、第 2 周还没过完时为 `null` | 输出 3 |
| D13 | 参数：`days=401`、`weeks=27`、`hours=337`、`days=8`（`errors`）、不认识的键、重复的键、`dimension=foo`、`day=2026-02-30`：400 `validation_failed`，`fields` 是那个键 | 失败表 `validation_failed` |
| D14 | 每个响应带 `unit`，`overview` 带 `denominator`；响应头 `Cache-Control: no-store` | 输出 8 |
| D15 | `holdWriteLock(telemetry)` 期间六个接口照常 200（写入口这时回 503，C14） | 时序“读不被阻塞” |

D3、D12 要拨钟跨天、跨周：一组一个进程，按 `advanceClock` 返回的当前时间算日期，不假定今天是周几（照 `telemetry-ingest.test.ts:49-60` 的 `weekdayOf`、`isoWeekStarting`）。输出 6（版本分段）在合同测试里只能验“只有第 1 版时恰好一段、带 `anonymousManifest: 1`”：服务端只认识一个版本；多段的拼法在包内测（3.3 的 `dashboard-queries.test.ts` 直接往聚合表插第 2 版的行）。

**C19 改走接口**（`src/adjacent-version.test.ts:97-153`）：

- 本版本：先 `create-admin`；记入 5 份带 `HANDOVER_APP_VERSION` 的上报、跑 `aggregate`，登录后读 `breakdown?dimension=version&day=<那天>`，那一行 5（份数要不少于 5，否则被小格子合并）。
- 上一个版本：再记 5 份、跑 `aggregate`；之后照旧做重发、新记入、拨 8 天跑两个任务。
- 停掉上一个版本，用本版本在同一个数据目录上再起、登录、读同一天：那一行 10。上一个版本还没有看板接口也不影响：读都在本版本上。这一步同时验了“删除之后聚合数不变”。
- 显式传 `day`：重起的进程时钟没有拨过。

删除 `src/testing/aggregate.ts`；`src/boundary.test.ts:35` 的 `SQLITE_FILES` 去掉它；`AGENTS.md:19` 的允许清单行与 `AGENTS.md:50` 的底座接口行删掉，底座接口表加 `testing/dashboard.ts` 一行。`telemetry-ingest.test.ts:13-16` 的文件头改成“聚合的数在 `telemetry-dashboard.test.ts` 经看板接口读”。

### 3.7 `packages/nb-site-web/`：适配器与视图模型

新增 `src/pages/admin/dashboard/adapter.ts`：纯函数，响应进、视图模型出，认不出时抛 `UnreadableAnswer`（单位不对、分档名不认识、缺数组）。`source.ts` 接住它回 `{ok: false, failure: {kind: "malformed", status: 200}}`，面板显示“服务的回答看不懂”。

- **几段相加**：按末节第 4 条的推荐，每个适配器先把 `segments` 按名字相加（同一天、同一个取值、同一个分档名），再转视图模型；`DashboardToday` 的 `manifestVersion: number` 改成 `manifestVersions: readonly number[]`（`overview` 里出现的匿名档版本），徽章写“清单 v1”或“清单 v1、v2”，没有数据时不显示。
- **今天的四个数**：`today()` 并发发三个请求：`overview`、`series/active?days=2`、`series/online`。`active`、`fresh`、`usageShare` 取 `overview` 的 1 日窗口（`usageShare` 是 `usageEnabled / reports`，`reports` 为 0 时 `null`）；`activeChange`、`freshChange` 是今天减昨天，昨天取 `series/active` 里 `to-1` 那一天，不在时为 `null`；`online` 是 `series/online` 的最后一段（起点等于 `to - 15 分钟` 的那一点，不在就是 0），`onlineWindowMinutes` 是 15。**三个里有一个失败，整块失败**：理由是 t10 的面板只有一个状态（`DashboardPanel.vue:25`），部分显示要给每个数加状态，是新设计；原因取第一个失败的（按上面的顺序），重试三个一起重发。三个请求里 `series/online` 与在线面板的请求相同，不合并（各自重试、各自状态）。
- **活跃图**：`active(range)` 发 `series/active?days=<range>`；`from`、`to` 取响应的，`days` 由各段相加。
- **在线图**：`online()` 发 `series/online`（缺省 24 小时）；`segmentMinutes` 15、`segmentCount` 96。fixture 里现在是 30 分钟、48 段（`e2e/fixtures/dashboard.ts:58`），改成 15。
- **版本、系统**：`breakdown(dimension)` 发 `breakdown?dimension=version|os`。系统的取值换成文字：`admin.dashboard.systems.names.{windows,macos,linux,other}`（Windows、macOS、Linux、其他）；版本的 `other` 写 `admin.dashboard.versions.other`（其他版本）。`rest` 是“少于 5 份”那行。`BreakdownDimension` 改取合同包的类型。
- **留存**：`retention()` 发 `series/retention?weeks=4`（`RETENTION_SHOWN_WEEKS`）；`week` 取响应的 `start`（周一），`retained` 原样。
- **错误、崩溃、升级**：`problems()` 发 `errors`（缺省今天）。错误的五档对分档名 `1`、`2-4`、`5-9`、`10-49`、`50+`（分档 `0` 合法但只计份数、不进五档，见第 10 节的对不上）；崩溃的四格：`none`=`0`、`once`=`1`、`few`=`2-4`、`many`=`5-9`+`10-49`+`50+`（对着现有文字“5 次以上”）；升级原样。`Problems` 加 `rest?: {reports, bins}`，`ErrorsTable.vue` 在最后画一行“少于 5 份”（末节第 3 条若改成不合并错误行，这一项去掉）。

修改：

- `source.ts`：文件头重写；`DASHBOARD_PATHS` 改名 `DASHBOARD_REQUESTS`（带查询串的完整路径，组件测试与假接口按它回答），路径由合同包的 `TELEMETRY_API_PREFIX` 与 `DASHBOARD_PATHS` 拼；`DashboardSource` 的方法签名不变。
- `model.ts`：文件头去掉“t11 的适配器……这里不认识它们”的过渡说法；`DashboardToday` 照上面改；`Problems.rest`。
- `DashboardPage.vue`：徽章用 `manifestVersions`、加 `data-site-dashboard-manifests`；四个数的数值与说明各加 `data-site-figure-value`、`data-site-figure-note`；去掉第 162-166 行“由 t11 再核”的那句。
- `ErrorsTable.vue`：`rest` 行，加 `data-site-error-row`（`<owner>/<code>`，合计行 `rest`）；`RetentionTable.vue` 每行加 `data-site-retention-cohort="<周一>"`。
- `src/pages/admin/locales/zh-CN.json`：上面几条新文字；“清单 v1、v2”的连接用 `admin.dashboard.manifestSeparator`。
- `src/testing/dashboard-answers.ts`：数据改成合同形状的响应（类型用合同包的 `import type`），按 `DASHBOARD_REQUESTS` 回答。
- `tests/dashboard.test.ts`：第 323-341 行的“路径在 Spec 的接口表里”改成“请求的路径都由合同包的 `DASHBOARD_PATHS` 拼成”；加适配器的用例（第 6 节）。
- `tests/catalog.test.ts:5、25`：写死的四个码换成合同包的 `DASHBOARD_FAILURE_CODES`（从 `./constants` 导入）。
- `src/pages/admin/DashboardPage.dom.test.ts`：改用新的 `dashboard-answers.ts`；加“今天的三个请求有一个失败时整块失败、重试三个一起发”。

## 4. Spec 与文档改动

- `docs/specs/site/telemetry-dashboard.md`：
  - 输入：接口表的参数列照 3.1 改写（参数名、缺省、上限；`breakdown` 加 `osVersion`，`os` 写明按系统合计）；加一句“查询串里多出的键、重复的键、不合规则的值回 `validation_failed`，`fields` 是这些键名”。
  - 输出 1：加“只看问身份的回答，不看 [`site.accounts`](accounts.md) 输出 10 的同意门槛”；“响应带 `Cache-Control: no-store`”；失败的响应体同 `site.accounts` 输出 22。
  - 输出 2：加一句“`series/active` 只列有上报的日子，每天给日、7 日、28 日活跃与新增”。
  - 输出 3：写明第 n 周是安装周之后第 n 个 ISO 周（周一到周日，按服务端日），按那一周最后一天的 7 日活跃算；那一周还没过完时没有值；安装周取发送方本机的周，与服务端日的周在边界上可能差一天。
  - 输出 4：心跳段 15 分钟；缺省的窗口只含已经结束的段。
  - 输出 5：写明合并的范围（末节第 3 条定）、门槛在每个清单版本里各自判、没有被合并的格子时没有“少于 5”那行。
  - 输出 6：每日上报与心跳按匿名档的版本分段，错误按使用档的版本分段；一个日子（安装周、心跳段）只要有一段有数据，每段都列出它，没有的给 0。
  - 输出 8：写明字段名 `unit`、`denominator`。
  - 加“实现合同”与“证据”三行，`status: implemented`（第 7 片，逐条核对之后）。
- `docs/specs/site/telemetry-ingest.md`：验收与 Smoke 一节第 91 行“‘记入后在聚合里看到’的黑盒用例等看板……（planned）”改成指向 `telemetry-dashboard.test.ts`；证据的合同测试加它。
- `docs/specs/telemetry/protocol.md`：证据的合同测试加 `telemetry-dashboard.test.ts`（验收 1 的“聚合里只算一份”）。
- `docs/specs/README.md`：第 270 行那一行从“已获批准但尚未实现”挪到已实现的那张表，说明列不变。
- 末节第 5 条（立即事件不做查询）若按推荐：`telemetry-dashboard.md` 的“不承诺”加一句“立即事件已聚合，看板第一版不读”。
- 包说明：`packages/nb-site-telemetry/AGENTS.md`（3.3）、`packages/nb-site-telemetry-contract/AGENTS.md`（3.5）、`packages/nb-site-contract-tests/AGENTS.md`（3.6）。
- Task 记录（主工作区）：t11 README 写当前状态、链接本计划、记下测量数字；标题“查询接口与图表”改成“查询接口与适配器”（第 10 节）。

## 5. 切片

每片一个提交；合同测试先写、看它失败再实现。验证命令在 worktree 根执行。

| 片 | 内容（关键设计） | 自跑验证 |
|---|---|---|
| 1 合同 | 3.5 全部 | `bun run test:affected --files --typecheck`；`bun run --cwd packages/nb-site-telemetry-contract test`。变异：把 `dashboard-constants.ts` 改成从 `./dashboard` 导入一个值，`constants.test.ts` 失败 |
| 2 纯计算 | 3.3 的 `activity.ts`、`days.ts` 的 `parseServerDay`；先写 `activity.test.ts`（Spec 验收 1、2 的三份与两份、留存的 `null` 与 0、封顶档、`more`、小格子的合并与 `null`、`osFamily`），看它失败再写实现 | `bun run --cwd packages/nb-site-telemetry test src/activity.test.ts src/days.test.ts`。变异：条件 `v >= k` 改成 `v > k`；`first` 不计入；门槛 `< 5` 改成 `<= 5`，各让一条用例失败 |
| 3 接口 | 先写合同测试 3.6 的 D1 到 D15（不含 C19），跑一遍看全是 404；再写 3.3 其余、3.4；包内 `dashboard.test.ts`（问身份的七种回答照 `nb-site-feedback/src/admin.test.ts:24-39`、库忙 503、程序错误 500、参数表）与 `dashboard-queries.test.ts`（第 2 版的行进第二段、每段列同样的日子） | `bun run test:affected --files --typecheck`；改了入口与模块，再去掉 `--files` 跑一次（`docs/testing/README.md` 第 143 行）。变异：问身份读不懂时放行（包内用例失败）；去掉“每段都列”（`dashboard-queries.test.ts` 失败）；`days` 上限改 401（D13 失败）；`os` 不按前缀合计（D5 失败） |
| 4 相邻版本与例外 | 3.6 的 C19、删 `aggregate.ts` 与两处例外、`telemetry-ingest.test.ts` 文件头 | `bun run --cwd packages/nb-site-contract-tests test`；按包说明“对着别的实现跑”用 `build:previous` 打基准提交的程序跑 `src/adjacent-version.test.ts`（基准就是开工时的 master，那时还没有看板接口：正好验“读都在本版本上”） |
| 5 测量 | `scripts/measure-dashboard.ts`；数字写进 Task 记录与 `dashboard-queries.ts` 文件头 | `bun packages/nb-site-telemetry/scripts/measure-dashboard.ts`。超过第 3.2 节的数时先停下来回到本计划，不加缓存 |
| 6 前端 | 3.7 全部：先写 `tests/dashboard.test.ts` 的适配器用例看它失败，再改 | `bun run test:affected --files --typecheck`（`nb-site-web` 的测试是 `bun test && vitest run`）；`bun run --cwd packages/nb-site-web typecheck`。变异：崩溃的 `many` 漏加 `50+`；今天的三个请求一个失败时仍显示其余两个；不按名字相加只取第一段，各让一条用例失败 |
| 7 收口 | 第 4 节的 Spec 与文档、晋升、注册表；e2e 合入前清单（第 7 节） | `bun run test:affected --since master --typecheck`；`bun run docs:check --since master`；`bun run governance:check --since master` |

第 1 片之后可以派 e2e 子代理的第一段（第 8 节）；它只改 `nb-site-web/e2e/`、`tests/e2e-fixtures.test.ts`，与第 2 到 5 片不撞文件。

## 6. 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| `site.telemetry-dashboard` 输出 1 | D1、D2；包内 `dashboard.test.ts`（账号模块 503 与读不懂的回答、统计库忙 503） |
| 输出 2 | `activity.test.ts`；D3、D4 |
| 输出 3 | `activity.test.ts`（留存）；D12；前端 `tests/dashboard.test.ts`（`start` 当 `week`） |
| 输出 4 | D11；前端适配器（最后一段当“当前在线”） |
| 输出 5 | `activity.test.ts`；D5、D10；e2e（系统与错误的“少于 5 份”行） |
| 输出 6 | `dashboard-queries.test.ts`（两段、每段列同样的日子）；D3 的单段；前端适配器（相加、徽章）；e2e（两个版本的徽章） |
| 输出 7 | D6、D10；`dashboard-queries.test.ts`；t10 的视图模型用例照旧 |
| 输出 8 | D14；面板上的口径文字（“今日上报”“心跳次数”“今日上报里”）t10 已有，适配器核 `unit`（认不出当 `malformed`，前端用例） |
| 时序（读不被阻塞、各维度对得上） | D15；`dashboard-queries.ts` 的读事务（代码审查） |
| 失败表 `validation_failed` | D13；包内参数表 |
| `unauthenticated`、`forbidden` | D1 |
| `unavailable` | 包内 `dashboard.test.ts`（问身份 503、统计库忙） |
| 验收 1 到 4 | D3、D4、D5、D1 |
| Smoke | D7 |
| `site.telemetry-ingest` 验收 1“聚合数不变” | D9；C19 的第三步 |
| `site.telemetry-ingest` Smoke“记入后在聚合里看到” | D7 |
| `telemetry.protocol` 验收 1“聚合里只算一份” | D8 |
| `site.operations` 输出 7（C19 的聚合累加） | `adjacent-version.test.ts` |

## 7. 验证

**端到端。**

- 合同测试：`bun run --cwd packages/nb-site-contract-tests test src/telemetry-dashboard.test.ts src/telemetry-ingest.test.ts`，起真实进程、真实账号模块。
- 相邻版本：第 4 片的命令。
- 浏览器（假接口）：`bun run --cwd packages/nb-site-web test:e2e --project fake e2e/dashboard.e2e.ts`。
- 真实冒烟：`bun run --cwd packages/nb-site-web test:e2e --project real`；`e2e/real/site.e2e.ts:34-36` 的“落定”去掉 `failed`：接口有了，面板只该是 `ready` 或 `empty`。这是唯一核对“前端发的路径与参数、适配器读的形状，与真实服务对得上”的地方。
- 手工：`nbdev dev start` 起官方站的开发服务（或按 `nb-site-web` 包说明起 `serve` 加 `vite`），往写入口发几份上报、经测试控制入口跑 `aggregate`，用亮色截一张看板交主会话看。

**合入前跑一次的 e2e 清单**：`e2e/dashboard.e2e.ts`、`e2e/real/site.e2e.ts`、`e2e/admin-lists.e2e.ts`（共用管理外壳与假接口，`fake-api.ts` 改了）。三个文件，不到 8 个。开工前在起点上各跑一遍记作基线。

**实施中改了什么只重跑什么**：改适配器或页面只跑 `dashboard.e2e.ts`；改 `fake-api.ts` 加跑 `admin-lists.e2e.ts`；改统计模块的接口加跑真实冒烟。

**留下的未验证边界**：账号模块不可用时的 503 只在包内（黑盒造不出账号库读不了，同反馈）；统计库读失败的 503 只在包内（用 DELETE 日志模式加另一连接的 `BEGIN EXCLUSIVE` 造出真实的 `SQLITE_BUSY`，探针 b；WAL 下造不出，这本身是想要的行为）；多个清单版本只在包内与前端（服务端只认识第 1 版）；VPS 上的耗时没量。

## 8. 测试分工

**主会话**：合同包测试、统计模块包内测试、合同测试（D1 到 D15、C19：它们决定接口合同）、前端适配器与 dom 测试、最终验证与变异。

**Sonnet 子代理（`coder`，`model: sonnet`）**，自己的 worktree（从 Work 分支开），只改 `packages/nb-site-web/e2e/` 与 `tests/e2e-fixtures.test.ts`，不读主会话的实现，照本节与第 3.1、3.7 节写：

- 第一段（第 1 片合入 Work 分支之后）：`e2e/fixtures/dashboard.ts` 改成合同形状的响应（照 3.1），保留现有的数据特征（近 28 天两天没有上报、一天有上报而日活跃为 0；在线有两段没有心跳），并让页面上显示的数与现在相同（例如今日活跃 1248、较昨日 +36），现有用例的期望不用改；`DASHBOARD_FIXTURES` 列表（名字、合同 schema、值）；`tests/e2e-fixtures.test.ts` 加统计的一组，照账号那组写（每份过 `Value.Check`、清单完整、一个反例）；`fake-api.ts` 的 `DASHBOARD_BODIES` 按 `DASHBOARD_REQUESTS` 的路径回答；新用例（下表），这时会失败。
- 第二段（第 6 片之后）：跑 `dashboard.e2e.ts`、`admin-lists.e2e.ts`、真实冒烟，修用例，把失败归成产品缺陷、用例写错、环境三类交回摘要，完整输出留在文件里；跑前看负载，不与主会话的构建、测试同时跑。

新 e2e 用例：

| 用例 | 看什么 |
|---|---|
| 今天的四个数取自三个请求 | `[data-site-figure="active"] [data-site-figure-value]` 是 `overview` 的 1 日活跃；`[data-site-figure-note]` 是“较昨日 +N”（N 是今天减 `series/active?days=2` 的昨天）；`online` 是 `series/online` 最后一段的心跳数，说明“最近 15 分钟” |
| 今天三个请求里只让 `series/online` 回 503 | `[data-site-dashboard-panel="today"]` 的 `data-site-panel-state` 是 `failed`，`[data-site-dashboard-panel="online"]` 也是 `failed`，别的 `ready`；点今天那块的 `[data-site-panel-retry]`，假接口收到三个请求各一次，恢复正常后两块 `ready` |
| 两个清单版本 | 假接口的响应带第 1、2 两段：`[data-site-dashboard-manifests]` 写“清单 v1、v2”；今日活跃是两段之和 |
| 系统按家族、带“少于 5 份” | `[data-site-dashboard-panel="systems"] [data-site-share-bar]` 的键是 `windows`、`macos`、`linux`、`rest`，文字是 Windows、macOS、Linux、少于 5 份 |
| 错误的合计行与崩溃的四格 | `[data-site-error-row="rest"]` 写“少于 5 份”；崩溃 `[data-site-share-bar="many"]` 的占比是 `5-9`、`10-49`、`50+` 三档之和除以合计 |
| 回答看不懂 | 让 `errors` 回一个 `unit` 不对的 200：错误、崩溃、升级三块 `failed`，原因是“服务的回答看不懂，请稍后再试” |
| 留存按周一 | `[data-site-retention-cohort]` 的值是响应里各安装周的 `start`，最近四个 |

沿用的属性（t10 已有，不改名）：`data-site-page`、`data-site-dashboard-range`、`data-site-dashboard-panel`、`data-site-panel-state`（`loading`、`empty`、`failed`、`ready`）、`data-site-panel-body`、`data-site-panel-content`、`data-site-panel-more`、`data-site-panel-retry`、`data-site-figure`、`data-site-chart`、`data-chart-appearance`、`data-site-share-bar`、`data-site-error-swatch`、`data-site-dashboard-summary`。新加的：`data-site-dashboard-manifests`、`data-site-figure-value`、`data-site-figure-note`、`data-site-error-row`、`data-site-retention-cohort`（第 3.7 节）。

## 9. 不做与风险

**不做**：立即事件的查询（末节第 5 条）；`usageEnabled` 的分维度（`overview` 的开启比例已给）；按新的办法重算 7 天内的聚合；缓存；导出与自定义查询（Spec 的非目标）；多清单版本的分段界面（末节第 4 条）；真实冒烟里造上报看到非零的数（合同测试已从接口端到端覆盖；真实冒烟只核前后端对得上）。

**风险**：

- **伪造的上报让查询变慢。** 14 天在线、7 天错误在版本撑满 64 个时同步 70 到 150 毫秒（第 3.2 节），只在管理员拉长范围时发生。兜底：`scripts/measure-dashboard.ts` 量的是这种最坏数据（第 5 片核对它造出了 64 个版本乘 2 种形态、31 个拥有者乘 6 档）。
- **“少于 5”只有一格时可推出那一格。** 某天只有 `linux` 少于 5 时，`rest` 等于它，看的人从没列出的取值里能猜出是哪一个。Spec 的目的（不显示到单份）仍成立：值只能缩小到“没列出的几个之一”；不另加机制。
- **小格子按段判。** 第 2 版上线的过渡期，同一个取值在两段里各少于 5、加起来不少于 5，前端相加后仍只在“少于 5 份”里。接受。
- **安装周与服务端周的错位。** 发送方的 ISO 周按本机时区，服务端按 UTC：周一凌晨的上报可能被算进相邻的周。写进 Spec 输出 3。
- **e2e 的 fixture 由子代理改写。** 页面显示的数要与现有用例的期望一致；不一致时子代理交回，不改用例迁就（第 8 节）。
- **C19 依赖 `create-admin` 与登录。** 上一个版本不碰账号库以外的东西；本版本两次起进程都在同一个数据目录上，账号库里的管理员一直在。

## 10. 读代码时发现的对不上

- `.agents/works/w00037-official-site/tasks/t06-telemetry-ingest/plan.md:90,92`：说 `overview` 与 `series/active` 从 `telemetry_daily_cohort` 读；实现另有不带安装周的 `telemetry_daily_activity`（`packages/nb-site-telemetry/migrations/0001_init.sql:94-101`、`src/aggregate.ts:90-92`），本计划读它。
- 同一计划 `plan.md:429` 的“400 天活跃数约 50 毫秒”量的是交叉表加 `GROUP BY`（`/tmp/w00037-t06-plan/lab/p4-size.ts:37`）；读 `telemetry_daily_activity` 是 2.4 毫秒（探针 a）。t11 README 第 29 行照旧引用 50 毫秒。
- `plan.md:70,73,95` 与 t11 README 第 28 行按旧的 `os`、`os_major` 两列问“系统含不含大版本”；设计审查第 5 条之后只剩 `os_version` 一列（`0001_init.sql:35`），问题变成“按前缀合计还是原样”。
- t10 README 第 106 行“可以给 telemetry 合同包加 `./constants` 子路径，代替 `vite.config.ts` 里那条”：已经做完（合同包 `package.json` 的 `exports`、`vite.config.ts:37`、t10 计划第 792 行）。
- `packages/nb-site-web/e2e/fixtures/dashboard.ts:48,58`、`src/testing/dashboard-answers.ts:29,31`：在线是 30 分钟一段、“当前在线”是最近 5 分钟；Spec 与协议的心跳段是 15 分钟（`docs/specs/site/telemetry-ingest.md:28`、`docs/specs/telemetry/client.md:57`），当前在线只能是最近一个 15 分钟段。
- `packages/nb-site-web/src/pages/admin/dashboard/model.ts:224-225`：错误的次数只有五档（1 到 50 以上）；使用档的次数分档有 `0`，错误项的 `count` 也收 `0`（`packages/nb-site-telemetry-contract/src/manifest/usage.ts:23`、`:130-134`）。发送方不会发（只记出现过的错误），适配器把 `0` 档只算进份数。
- `docs/proposals/telemetry-stats-feedback.md:153` 写“分档表带版本，看板按版本分段显示”；t10 的看板只有一个“清单 v1”徽章（`DashboardPage.vue:213`），没有分段的版式。见末节第 4 条。
- `docs/proposals/telemetry-stats-feedback.md:103` 写立即事件“只用于发版后尽早看到异常”；看板 Spec 与 t09 定稿都没有读它的地方。见末节第 5 条。
- t11 README 第 8 行标题“统计看板：查询接口与图表”，第 20 行的范围已按 t10 D8 改成接口与适配器。
- `docs/specs/site/telemetry-dashboard.md:39` 的 `breakdown` 维度表没有 `usageEnabled`，而聚合有这一维（`aggregate.ts:68`）；`overview` 的开启比例已覆盖它，不算缺口，只是没写明。

## 11. 探针

脚本在 `/tmp/w00037-t11-plan/lab/`（`probe.ts`、`busy.ts`），库建在同目录，用仓库的 `0001_init.sql`；每项计时 5 次，单位毫秒。数据：430 天的活跃表每天 30 行；交叉表每天 15 个安装周乘 9 档；心跳最后 14 天每段 64 个版本乘 2 种形态；错误表最后 28 天每天 64 个版本乘 31 个拥有者乘 6 档。

| 项 | 读到的行 | 毫秒 |
|---|---|---|
| a 活跃 427 天 | 12810 | 2.3 到 2.6；JS 算 400 天三个窗口 2.7 |
| 交叉表 60 周的日子 | 56835 | 17.9 到 26.8 |
| 在线 14 天按段与形态求和 | 2688 | 94.7 到 146.7 |
| 在线 24 小时 | 192 | 5.4 到 7.7 |
| 错误 28 天按拥有者、码、分档求和 | 186 | 400.7 到 502.5 |
| 错误 1 天 | 186 | 9.4 到 9.9 |
| b DELETE 日志模式，另一连接 `BEGIN EXCLUSIVE` 时读 | — | 立即 `SQLiteError`，`errno` 5、`SQLITE_BUSY`；WAL 下同样的锁，读照常 |

## 12. 要主会话或开发者定的事

**1. 日期参数怎样给、截止日期缺省是什么。**
- 背景：Spec 的接口表写“起止日期”“起止的安装周”“起止时间”，没写参数名与缺省。前端要“今天”“近 28 天”“近 24 小时”，服务端日是 UTC、取自服务端的时钟。
- 候选 A：参数都可省，缺省按服务端日；跨度用“截止加长度”（`to` 加 `days`、`weeks`、`hours`），前端只发长度（3.1 的表）。Spec 接口表改写参数列。
- 候选 B：照 Spec 的“起止”，`from`、`to` 都由前端按自己的时钟算出 UTC 日期发出；服务端只给 `to` 一个缺省。
- 推荐 A：看的人的时钟不准时 B 会差一天（UTC 零点前后，“今天”成了服务端的明天，四个数全是 0）；A 的请求路径不随日期变，组件测试与假接口按固定路径回答，不用固定浏览器时钟；合同测试照样显式传日期。代价是改 Spec 的参数名（还是 `planned`、没有使用方）。

**2. “系统”这一维给什么。**
- 背景：聚合里只有 `os_version`（系统与大版本合成一个取值，`windows-11`、`macos-15`、`linux` 等）。看板的“系统”面板定稿是 Windows、macOS、Linux 三行；小格子在服务端合并，前端拿到合并后的结果再按前缀合计会把“少于 5”里的那几格漏掉，所以合计只能在服务端做。t06 设计审查第 5 条记过“按前缀合计，交 t11”。
- 候选 A：`dimension=os` 按前缀合计（`windows`、`macos`、`linux`、`other`），另给 `dimension=osVersion` 原样；面板用 `os`。
- 候选 B：只给按前缀合计的 `os`。
- 候选 C：只给原样的 `os_version`，面板显示大版本。
- 推荐 A：面板照定稿；大版本的分布聚合里本来就有，多一个取值几乎没有成本，以后要看“还有多少 Windows 10”时不用再改接口。

**3. “少于 5”合并的范围。**
- 背景：输出 5 说“分维度的结果里，份数小于 5 的格子……合并”。按维度分的份数（`breakdown`）显然在内；错误按 `owner` 与 `code` 一对分的行算不算分维度，崩溃、升级与错误的次数分档要不要合并，Spec 没写。t10 的注释说份数少的崩溃、升级失败“正是要看的”（`model.ts:268-271`）。
- 候选 A：`breakdown` 的行与 `errors` 的行合并；分档分布（崩溃、升级、每行错误的次数分档）不合并。
- 候选 B：只合并 `breakdown` 的行。
- 候选 C：所有分出来的格子都合并，含分档。
- 推荐 A：错误行是“按一个维度分的份数”，照 Spec 字面；分档是固定的、公开的几档，一格里少于 5 份说明不了是哪个安装，合并掉反而看不见少数严重的崩溃。代价：错误表多一行“少于 5 份”（前端 `ErrorsTable.vue` 加一行，3.7）。选 B 时这一行不加。

**4. 几个清单版本怎样显示。**
- 背景：Spec 输出 6 要求接口按版本分段、不相加；提案写“看板按版本分段显示”（`telemetry-stats-feedback.md:153`）；t10 的版式只有一个“清单 v1”徽章，没有分段的版式。现在只有第 1 版。协议规定已有名字的含义在以后的版本里不变，所以按名字相加的数是对的（3.2 的推导），改了分档表的版本会换新名字，不会被加进旧名字里。
- 候选 A：适配器按名字把各段相加，徽章列出出现的版本（“清单 v1、v2”）；认不出的分档名当作回答看不懂。出第 2 版、尤其改了分档表时，再按那时的情况设计分段的版式。
- 候选 B：现在就做分段的版式（每块面板按版本分行或分页签），要走一轮设计评审。
- 候选 C：只显示最新版本那一段，徽章注明另有旧版本。
- 推荐 A：第 1 版只有一段，A 与 B 现在看起来一样；C 在升级过渡期会少算还没升级的安装。

**5. 立即事件要不要一个查询。**
- 背景：立即事件已经聚合进 `telemetry_event_count`；提案说它“只用于发版后尽早看到异常”（`telemetry-stats-feedback.md:103`），看板 Spec 的六个接口与 t09 的定稿里都没有它。
- 候选 A：本 Task 不做，Spec 的“不承诺”写一句；以后要看时另开 Task，先出设计稿。
- 候选 B：本 Task 加第七个接口 `events`（按日、版本、种类、码的条数），页面不加面板。
- 推荐 A：没有使用方的接口没人看、也没人核对它的口径；接口只追加，以后加不受影响。

**6. 查询范围的上限。**
- 背景：Spec 只给了活跃 400 天、在线 14 天两个上限。最坏输入下（伪造的上报撑满版本数），28 天的错误同步要 400 到 500 毫秒，期间写入口与登录都在等（第 11 节）。
- 推荐（本计划按它写）：留存至多 26 周、错误至多 7 天，在线照 Spec 的 14 天（最坏 95 到 147 毫秒，记为已知限制）；前端只用 4 周、1 天、24 小时。要更长的范围时先改成分块读，再放宽。这条只是数，不改产品结果；列在这里是因为它是 Spec 里新增的公开限制。

**7. 今天那一块的三个请求部分失败怎样显示。**
- 背景：“较昨日”“当前在线”不在 `overview` 里，今天那块要合并三个请求（t10 计划 3.5、t10 README 第 156 行）。
- 推荐（本计划按它写）：一个失败整块失败、重试三个一起发，理由是 t10 的面板只有一个状态。另一种是把 `overview` 扩成直接给昨天的数与最近一段的心跳，只发一个请求、没有部分失败，但 `overview` 的内容与在线接口重复。主会话认为后者更好时改 3.1 的 `OverviewResponse` 与 3.7，其余不变。
