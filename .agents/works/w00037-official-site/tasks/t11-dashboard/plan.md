# w00037 t11 统计看板：查询接口与适配器 实施计划

起草时主工作区 master 是 `e772b9d86`（说明里写的 `0575dc80c` 之后又进了两个文档提交，代码没变）。Work 的 worktree `.worktree/w00037-official-site`（分支 `feat/w00037-official-site`）的 HEAD `a729103ea` 已在 master 里，开工时先快进到 master。Spec、Task 记录读主工作区的。文中“探针”是起草时在 `/tmp/w00037-t11-plan/lab/` 跑的一次性脚本（Bun 自带的 SQLite，迁移用仓库里的 `0001_init.sql`），数字在第 11 节“探针”。

2026-12-01 按前后端两份设计审查（各 12 条）修订过一轮，主会话的取舍已并进正文；每条怎么处理见末节“设计审查的处理（2026-12-01）”。修订前的版本留在 `/tmp/w00037-t11-plan/plan.before-review.md`。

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

**工作方式。** 主会话写统计模块、合同包与前端适配器（含纯逻辑单测与包内测试）；合同测试由主会话写（它们决定接口合同）；浏览器 e2e 与 fixture 交 Sonnet 子代理（第 8 节）。本计划的末节有 8 条要先定的事（第 7 条主会话已定），正文按每条的推荐写；改了推荐时先改本计划再开工。

**没做的一步。** implementation-planning 要求含架构取舍时另请一个只拿到目标的子代理独立出一版设计再对照。本计划由一个子代理起草，没有再派子代理；主会话审本计划时按需补这一步。

## 2. 技术选型

| 问题 | 选用 | 理由 | 否决 |
|---|---|---|---|
| 查询参数的解析 | 手写：读 `URLSearchParams`，逐个键按规则判，报出不合规则的键名 | 与反馈模块管理接口同一种写法（`packages/nb-site-feedback/src/admin.ts:142-158`）：同一个键给了几次、多出不认识的键都要报键名，`c.req.query()` 只给第一个值、看不见 `__proto__` | 用合同包的 TypeBox 查询 schema 做 `Value.Check`：多出的键在错误里的 `instancePath` 是父路径，报不出键名（t06 探针 9 同类结论） |
| 日期与 ISO 周 | 统计模块已有的 `src/days.ts`（`serverDayAt`、`formatServerDay`、`isoWeekMonday`、`isoWeekMondayOf`、`formatIsoWeek`），补一个 `parseServerDay` | 已有、已测，UTC 整数运算 | 引入日期库：只要几行整数运算 |
| 活跃数与留存的计算 | 读聚合表的原始份数，在 JS 里按 Spec 输出 2 的条件求和（后缀和） | 探针：400 天的源数据 2.4 毫秒、JS 计算 2.7 毫秒；条件“`first`、`more` 或不小于 k”在 SQL 里要按窗口展开、不好读 | 改聚合加“预算好的活跃数”列：要迁移，且同一天的数会随窗口内后来的日子变 |
| 缓存 | 不缓存 | 前端发的请求都在 10 毫秒以内（第 11 节）；数随聚合每 10 分钟变，缓存要跟游标失效 | 按聚合游标缓存：没有收益 |
| 响应 schema | 合同包里用 TypeBox 写、响应用 `additionalProperties: false`（照反馈合同包的 `strictObject`） | 合同测试与前端 fixture 用 `Value.Check` 核对，多带字段也拦下 | — |
| 问身份的解析 | 统计模块自己写一份 `identityOf`（照 `packages/nb-site-feedback/src/admin.ts:82-96`） | 已定：模块自己声明、自己解析 | 抽一个共用小包（像 `nb-site-rate-limit` 那样）：它要认识账号模块的回答形状，等于绕过 ADR 0059 决策 2 依赖账号的合同，t07 计划 3.11 已否 |
| 前端的响应校验 | 适配器手写最少的检查（单位、段长、认识的分档名、`manifestKnown`、数组），认不出就当 `malformed` 并在控制台写一条原因 | 浏览器代码只许导入合同包的 `./constants`，不带 TypeBox（`packages/nb-site-web/tests/boundary.test.ts:35-36`） | 在浏览器里跑 TypeBox 校验：多 20 KB 左右（t10 B5 量过） |

## 3. 关键设计

### 3.1 接口的形状（参数、缺省值、响应）

六个接口都在 `TELEMETRY_API_PREFIX`（`/api/telemetry/v1`）下，只有 `GET`。按末节第 1 条的推荐：日期参数都可省，省略时按服务端日（模块时钟）算；跨度用“截止加长度”给，前端只发长度，不需要知道服务端今天是哪天。

| 接口 | 参数（都是查询串，全部可省，除注明） | 限制 | 缺省 |
|---|---|---|---|
| `overview` | `day`（`YYYY-MM-DD`） | 合法日历日，不早于 `1970-01-02`（前一天也要能写成 `YYYY-MM-DD`） | 服务端今天 |
| `series/active` | `to`（`YYYY-MM-DD`）、`days`（整数） | `days` 1 到 400；`to - days + 1` 不早于 `1970-01-01` | `to` 今天，`days` 28 |
| `series/retention` | `to`（`YYYY-Www`）、`weeks`（整数） | `weeks` 1 到 26；`to` 是存在的 ISO 周；第一个安装周的周一不早于 `1970-01-01` | `to` 是今天所在周的上一周（最后一个满了的周），`weeks` 4 |
| `series/online` | `to`（UTC 时刻，`toISOString()` 的写法）、`hours`（整数） | `hours` 1 到 336（14 天）；`to - hours` 不早于 `1970-01-01T00:00:00.000Z` | `to` 是当前心跳段的起点（只含已经结束的段），`hours` 24 |
| `breakdown` | `dimension`（必填）、`day` | `dimension` 是下面的维度之一；`day` 同 `overview` 的下界 | `day` 今天 |
| `errors` | `to`、`days`、`appVersion`（可选） | `days` 1 到 7；`to - days + 1` 不早于 `1970-01-01`；`appVersion` 合协议 `appVersion` 的写法或是 `other` | `to` 今天，`days` 1，不按版本筛 |

`series/online` 的 `to` 向下取整到段的起点；窗口是 `[to - hours, to)`。未来的日期照收，没有数据就是空。同一个键给了几次、多出不认识的键、取值不合规则（含上面的下界）：400 `validation_failed`，`fields` 是这些键名（`site.accounts` 输出 22 的形状）；跨度越过下界时报截止与长度两个键里给了的那些。`days`、`weeks`、`hours` 的写法 `^[1-9][0-9]{0,3}$` 再判范围。下界的理由：`formatServerDay`、`formatIsoWeek` 与 `toISOString()` 对 1970 年以前、尤其公元 0 年前后的值给出不合 `ServerDay`、`IsoWeek`、`Instant` 写法的串（审查实测 `formatServerDay` 得 `-000002-11`、`formatIsoWeek` 得 `00-1-W28`），响应会不合自己的 schema；上界不用管，往后推的日子都写得成四位年份。

`breakdown` 的维度（`BREAKDOWN_DIMENSIONS`）与聚合维度的对应：`version`→`app_version`、`channel`、`form`、`os`（系统：`os_version` 按第一个 `-` 之前的前缀合计，前缀是 `windows`、`macos`、`linux` 的各成一行，其余一律归 `other`，不让以后出现的前缀单列）、`osVersion`（`os_version` 原样；原样的 `other` 与 `os` 的 `other` 同名，各自只在自己的维度里出现）、`arch`、`locale`、`region`、`noticeSeen`→`notice_seen`。`os` 与 `osVersion` 两个都给是末节第 2 条的推荐。

**分段（输出 6）。** 每个响应的 `segments` 按清单版本分段、按版本从小到大：读每日上报与心跳的聚合按匿名档版本（`anonymousManifest`），`errors` 按使用档版本（`usageManifest`）。接口不跨段相加。

**哪些版本得到一段。** 一个版本只要在这次请求读的范围里有任何一行，就得到一段；`segments` 为空数组当且仅当读的范围里一个版本都没有。按接口：

| 接口 | 读的范围（有一行就出段） |
|---|---|
| `overview` | `telemetry_daily_activity` 在 `[day-27, day]` 的行（28 天窗口，已含前一天）；`telemetry_daily_count` 在 `day` 的行（与前者出自同一批上报，写出来免得实现只看一张表）；`onlineSegment` 不为 `null` 时，`telemetry_heartbeat` 在那一段的行 |
| `series/active` | `telemetry_daily_activity` 在 `[to-days-26, to]` 的行，含只在回看的 27 天里有、输出范围里没有上报的版本（这时它的 `days` 里每天 `daily` 为 0、`weekly`、`monthly` 可以不为 0） |
| `series/retention` | `telemetry_daily_cohort` 在 3.2 表的日期范围里、`install_week` 是要的周之一的行 |
| `series/online` | `telemetry_heartbeat` 在 `[from, to)` 的行 |
| `breakdown` | `telemetry_daily_count` 在 `day`、那一维（`os` 读 `os_version`）的行 |
| `errors` | `telemetry_usage_count`（`reports` 维度）与 `telemetry_usage_error` 在 `[from, to]` 的行；给了 `appVersion` 时只看那个版本的行 |

**服务端不认识的清单版本。** 聚合表里的版本是写入时“实际按它校验的生效版本”，回滚到只认识较早版本的程序后，库里可以有这个程序不认识的版本（相邻版本可互换，`site.operations` 输出 7）。看板不因此失败：每段带 `manifestKnown`；服务端认识的版本照清单补零（下面的 `forms`、`buckets`、`crashes`、`upgrade`），不认识的版本那一段只给读到的取值、不补零，`buckets` 按名字的字典序。活跃数与留存的算法不看清单版本（`days_since_last` 的编码是存储层的，见 3.2），不认识的版本照算。

**没有数据与零（输出 7）。** 一个日子（`series/active` 的一天）在任何一个版本里有每日上报，它就出现在**每一段**里，没有这个版本的上报的段给 0；所有版本都没有上报的日子不出现。所以 `daily` 为 0 只在“别的版本这一天有上报、本版本没有”时出现，前端相加后不会是 0。这样前端按名字把几段加起来时是对的：活跃数对每份上报是线性的（每份是否计入只看它自己的 `daysSinceLast` 与位置），只要每段列的日子相同，各段相加等于把所有上报放在一起算（第 3.2 节的推导）。留存的安装周、在线的心跳段同理：任何一段有，就每段都列。`overview` 的窗口、前一天与心跳段是固定的几个位置，每段都给。

**口径（输出 8）。** 每个响应带 `unit`（`"reports"` 或 `"heartbeats"`）；`overview` 另带 `denominator: "daily_reports"`（开启比例的分母），它的心跳段另带自己的 `unit: "heartbeats"`。

响应形状（合同包 `src/dashboard.ts`；`Count` 是非负整数，`ServerDay` 是 `YYYY-MM-DD`，`IsoWeek` 是 `YYYY-Www`，`Instant` 是到毫秒的 UTC 时刻）。每段都带 `manifestKnown: boolean`，下面写成 `Seg<…>`：

```ts
OverviewResponse = {unit: "reports", denominator: "daily_reports", day: ServerDay, previousDay: ServerDay /* day 的前一天 */,
  onlineSegment: {unit: "heartbeats", start: Instant, end: Instant} | null /* 最近一个已经结束的心跳段，按请求时的服务端时钟；day 不是服务端今天时为 null */,
  segments: Seg<{anonymousManifest: Version, reports: Count /* 那一天的每日上报 */, usageEnabled: Count,
             windows: [{days: 1, active: Count, fresh: Count}, {days: 7, …}, {days: 28, …}],
             previous: {active: Count, fresh: Count} /* previousDay 全天的 1 日活跃与新增 */,
             online: {beats: Count, forms: Record<string, Count>} | null /* onlineSegment 为 null 时为 null */}>[]}
ActiveSeriesResponse = {unit: "reports", from: ServerDay, to: ServerDay,
  segments: Seg<{anonymousManifest: Version, days: {day: ServerDay, daily: Count, weekly: Count, monthly: Count, fresh: Count}[]}>[]}
RetentionResponse = {unit: "reports", from: IsoWeek, to: IsoWeek, weeksAfter: [1, 2, 4, 8],
  segments: Seg<{anonymousManifest: Version, cohorts: {week: IsoWeek, start: ServerDay /* 那一周的周一 */, fresh: Count,
             retained: (Count | null)[] /* 与 weeksAfter 一一对应 */}[]}>[]}
OnlineResponse = {unit: "heartbeats", from: Instant, to: Instant, segmentMinutes: 15,
  segments: Seg<{anonymousManifest: Version, points: {start: Instant, beats: Count, forms: Record<string, Count>}[]}>[]}
BreakdownResponse = {unit: "reports", day: ServerDay, dimension: BreakdownDimension,
  segments: Seg<{anonymousManifest: Version, reports: Count, rows: {value: string, reports: Count}[], rest: {reports: Count} | null}>[]}
ErrorsResponse = {unit: "reports", from: ServerDay, to: ServerDay, appVersion: string | null,
  segments: Seg<{usageManifest: Version, buckets: string[] /* 这一版的分档名，从小到大 */, reports: Count /* 带使用段的份数 */,
             errors: {owner: string, code: string, reports: Count, buckets: Record<string, Count>}[],
             rest: {reports: Count /* 合并掉的各行份数之和，见下 */, buckets: Record<string, Count>} | null,
             crashes: Record<string, Count>, upgrade: Record<string, Count>}>[]}
```

- `forms` 列出那一版匿名档心跳 `form` 的全部取值，没有的给 0（输出 4 的“按运行形态分”）。`buckets`、`crashes`、`upgrade` 列出那一版的全部取值，没有的给 0。`upgrade` 与 `crashes` 一样按取值记录，不写死三个键：以后的清单给 `upgrade` 加一个取值时，严格的 schema 不跟着失败。不认识的版本这几项只有读到的取值（上文）。
- `breakdown` 的 `rows` 按份数从多到少、同数按取值；`errors` 的行同样。
- `rest` 是输出 5 的“少于 5”合计；没有被合并的格子时为 `null`。小格子的范围按末节第 3 条：`breakdown` 的行与 `errors` 的行（`owner` 与 `code` 一对）合并；分档分布（每行的 `buckets`、`crashes`、`upgrade`）不合并，Spec 输出 5 写成明文。门槛 5 在每一段里各自判。
- 两处 `rest.reports` 的含义不同：`breakdown` 里每份上报在一维上只有一个取值，`rows` 与 `rest` 之和等于这一段的 `reports`；`errors` 里一份上报可以带几个错误项，`rest.reports` 是**合并掉的各行份数之和**，同一份上报带几个被合并的错误时计几次，可以大于这一段的 `reports`（聚合表里没有去重后的份数）。合同包 schema 的注释与 Spec 输出 5 写明；页面上这一行写“其余错误”，不写“少于 5 份”，也不给占比（3.7）。
- `retained` 为 `null`：那一周（W+n）还没过完（它的周日不早于服务端今天）；过完了而没有上报为 0。`null` 只取决于周，同一个安装周在每段的同一位置一致。
- `errors` 只有带使用段的上报（`telemetry_usage_count` 的 `reports` 维度）；没有使用段的每日上报不进分母（t06 第 2 片保证“使用档版本与使用段同在同不在”）。
- `overview` 的 `onlineSegment` 与 `day` 参数无关：按请求时的服务端时钟取“当前心跳段的前一段”，`end` 是当前段的起点；`day` 不是服务端今天时整项为 `null`（各段的 `online` 也为 `null`）。

失败：`{"error":{"code":…,"fields":[…]?}}`，码与状态见 `DASHBOARD_FAILURE_STATUS`；程序错误 500 `internal`（同反馈的管理接口，`packages/nb-site-feedback/src/admin.ts:357-360`）。所有响应带 `Cache-Control: no-store`。

### 3.2 每个接口读哪张表、怎样算

聚合表的形状在 `packages/nb-site-telemetry/migrations/0001_init.sql:80-161`。不需要新迁移：算这些所需的列都在。

| 接口 | 读的表与列 | 读的日期范围 |
|---|---|---|
| `overview` 活跃、新增与前一天 | `telemetry_daily_activity`（`server_day`、`manifest_anonymous`、`days_since_last`、`reports`） | `[day-27, day]`（前一天在其内） |
| `overview` 份数与开启 | `telemetry_daily_count` 的 `total` 与 `usage_enabled = 'true'` | `day` |
| `overview` 最近一个已结束的心跳段 | `telemetry_heartbeat` 按 `(manifest_anonymous, form)` 求和 | 那一个段号；`onlineSegment` 为 `null` 时不读 |
| `series/active` | `telemetry_daily_activity` | `[to-days-27+1, to]`（至多 427 天） |
| `series/retention` | `telemetry_daily_cohort`，`install_week IN (要的周)`、`install_week <> 'older'` | `[第一个周一-7, 最后一个周一+8×7+6]` |
| `series/online` | `telemetry_heartbeat` 按 `(segment, manifest_anonymous, form)` 求和（跨 `app_version`） | `[to-hours, to)` 换成段号 |
| `breakdown` | `telemetry_daily_count` 的一个 `dimension`（`os` 读 `os_version` 再按前缀合计） | `day` |
| `errors` | `telemetry_usage_error`（`owner`、`code`、`count_bucket`）与 `telemetry_usage_count`（`reports`、`crashes`、`upgrade`），`appVersion` 给了时加 `app_version = ?` | `[to-days+1, to]` |

`days_since_last` 的编码：`first`=0，1 到 28 原值，`more`=29（`0001_init.sql:19`）；交叉表里 8 到 29 合成 8（`0001_init.sql:103-110`）。这套编码是存储层的：写入时由 `src/validate.ts` 的 `DAYS_SINCE_LAST_FIRST`、`DAYS_SINCE_LAST_MORE` 换成整数、迁移的 CHECK 守着，交叉表的封顶是 `src/aggregate.ts` 的 `COHORT_DAYS_CAP`。`activity.ts` 直接导入这三个常量（`COHORT_DAYS_CAP` 改为导出），不另写一份；文件头写一句“编码按清单第 1 版、存储层统一；出了改 `daysSinceLast` 取值的清单版本，要连同迁移、`validate.ts` 与这里一起改”。

**活跃数（输出 2）。** 截至 D 的 N 日活跃，窗口里第 k 天（k 从 1 起）是 `e = D-N+k`，那天计入的份数是 `c₀(e) + Σ_{v≥k} c_v(e)`（`more`=29 不小于任何 k≤28）。每天先算后缀和 `S_e[k] = Σ_{v=k}^{29} c_v(e)`，于是一个窗口是 N 次查表。`daily` 就是那天的份数（k=1 时每份都计入）。新增是窗口里 `c₀` 的和。`overview` 的 `previous` 是 `previousDay` 那一天的 1 日活跃（那天的份数）与新增（那天的 `c₀`），出自同一次读。实现放纯函数 `activeCounts(countsByDay, day, windows)`（3.3），按版本分开算。各段相加的推导：每份上报计不计入只取决于它自己的日子与 `daysSinceLast`，计数是逐份相加，所以按任意分组分开算再相加，与放在一起算相同；条件是各段列出的日子一致（3.1“没有数据与零”）。审查者用随机对拍核过（`/tmp/review-w00037-t11-design/exp/sim.ts`，2000 轮、三个窗口、三段拆分，与 Spec 的逐份条件 0 处不一致）。

**留存（输出 3）。** 安装周 W 的新增：交叉表里 `install_week = W`、`days_since_last = 0` 的份数（读的范围从 W 的周一往前 7 天起，容下发送方本地周与 UTC 周的错位）。第 n 周（n 为 1、2、4、8）的留存：W+n 那一周的周一到周日，按“截至周日的 7 日活跃”算，第 k 天（周一为 1）计入 `c₀ + Σ_{v≥k} c_v`，交叉表的封顶档 8 不小于任何 k≤7，所以封顶不影响结果（t06 计划 3.2 已按这个算法设计交叉表）。这个算法假定“前一份就在窗口内”：周内第 k 天一份 `daysSinceLast` 小于 k 的上报不计入（它的前一份在这一周之前），这是 Spec 输出 2 的条件本身，不是缺陷，`activity.test.ts` 写成用例。`installWeek` 满 12 周发 `older`，第 8 周在其内。安装周按发送方本机的 ISO 周、日子按 UTC，在周的边界上会差一天：Spec 写明。

**在线（输出 4）。** 按段号求和；有心跳的段出现，`forms` 补齐取值（认识的版本）。

**分维度与小格子（输出 5）。** 每段：取那一天该维度的全部 `(value, reports)`；`os` 先按前缀合计；`reports < 5` 的合并进 `rest`；`reports` 字段是这一段那一天的 `total`。`errors` 的行同样按 `reports < 5` 合并，`rest.reports` 是合并掉的各行份数之和（3.1）。

**同一次读到的各维度彼此对得上（时序）。** 一个请求的全部读放在一个同步的 `db.transaction(...)`（普通的 DEFERRED，只读）里，问身份的 `await` 在它之前，事务里没有 `await`。聚合一批也是同一条连接上的同步事务，所以一次读不会落在一批的中间（`packages/nb-site-telemetry/src/aggregate.ts:13`）。写这个事务是为了把“读在同一个快照里”写成代码里看得见的约束，`architecture.test.ts` 另有文字守卫（3.3）。`overview` 的今天、前一天与心跳段都在这一个事务里读，所以“昨天全天”与今天的数出自同一个快照。

**库不可用（输出 1、失败表）。** 读出 `isDbUnavailable(error)`（`packages/nb-site-telemetry/src/store.ts:168-170`）为真的错误时回 503 `unavailable` 并记一行 `telemetry.dashboard_db_unavailable`（warn，带 `dbCode`）。WAL 下别的进程占着写锁不挡读（探针 b），所以写入口回 503 的那种状况下看板照常回 200：这正是“读不被阻塞”。

**数据量与限制。** 第 11 节探针与审查者的复量（同一份迁移、同样的最坏数据：每天每段 64 个版本、错误表每天 64 版本乘 31 个拥有者乘 6 档）：前端实际发的请求（`overview`、28 天活跃、4 周留存、24 小时在线、一天的分维度与错误）都在 10 毫秒左右；400 天的活跃 5 毫秒左右；60 周的交叉表扫描 18 到 27 毫秒（所以 `weeks` 上限定 26，要扫的约 35 周）；**7 天的错误 89 到 133 毫秒**（起草时按 1 天乘 7 估成约 70 毫秒是错的：`GROUP BY` 在主键顺序之外要建临时 B 树，不按天线性）；**14 天的在线 105 到 126 毫秒**；28 天的错误 374 到 511 毫秒（所以 `days` 上限定 7）。都同步执行、不分块。7 天错误与 14 天在线两处超过 100 毫秒（`aggregate.ts` 的批按“事件循环停不超过约 100 毫秒”定），期间写入口与登录要等；VPS 比桌面慢，可能到 200 到 400 毫秒。上限维持 7 天与 14 天：只在伪造的上报撑满版本上限、且管理员主动拉长范围时出现，外部不能触发，前端只拉 1 天与 24 小时；降到错误 4 天（约 50 到 70 毫秒）换来的只是这种窄场景少停几十毫秒，按已知限制写进模块头与 Task 记录（“窄场景选简单改法”）。第 5 片用测量脚本在本机按 7 天、14 天的窗口直接复量（不按 1 天外推），数字写进 Task 记录。

### 3.3 `packages/nb-site-telemetry/`：查询接口

新增：

- `src/dashboard.ts`：`createDashboardApp(options: {queries: DashboardQueries; clock: {now(): number}; log: TelemetryLog; whoami: (request: Request) => Promise<Response>}): Hono`。每个请求：设 `Cache-Control: no-store`；问身份（3.4）；解析查询参数（3.1 的表，缺省按 `clock.now()` 的服务端日）；调 `queries`；`onError` 把业务拒绝转成错误体，`isDbUnavailable` 转成 503，其余记 `telemetry.unhandled_error`（只带错误类型）回 500 `internal`。路由用合同包的 `DASHBOARD_PATHS`。`overview` 的 `onlineSegment` 由这里按同一次 `clock.now()` 算出段号交给查询（`day` 不是那一刻的服务端日时传 `null`）。
- `src/dashboard-queries.ts`：`createDashboardQueries(db: Database): DashboardQueries`，语句在这里准备一次；六个方法收已解析的整数参数（服务端日、段号、周一），回合同包的响应类型；每个方法体是一个 `db.transaction(...)`。按 3.1“哪些版本得到一段”收集版本集合；补零用的取值表按版本从合同包的 `ANONYMOUS_MANIFESTS`、`USAGE_MANIFESTS` 取，取不到的版本 `manifestKnown: false`、只给读到的取值（不解引用 `undefined`）。
- `src/activity.ts`：纯函数 `activeCounts`、`cohortRetention`、`mergeSmallCells(rows, min)`、`osFamily(value)`。没有库、没有时钟。编码常量从 `validate.ts`、`aggregate.ts` 导入（3.2）。
- `src/identity.ts`：`identityOf(answer: Response): Promise<"admin" | "user" | "anonymous" | "unavailable">`，规则照 `packages/nb-site-feedback/src/admin.ts:82-96`：状态码不是 200、读不成 JSON、形状不认识的一律 `unavailable`，不当作匿名。
- `scripts/measure-dashboard.ts`：造第 11 节的最坏数据，对六个查询各计时 5 次（`errors` 按 `days=7`、`series/online` 按 `hours=336` 量），打印最小、最大值；照 `scripts/measure-ingest.ts` 的写法。

修改：

- `src/index.ts`：`TelemetryModuleOptions` 加 `readonly whoami: (request: Request) => Promise<Response>`；`site` 由 `new Hono()`（`src/index.ts:98`）换成 `createDashboardApp(...)`；文件头第 6 行“要问账号模块的事……由适配器作为参数传进来”改成现在的说法。
- `src/days.ts`：加 `parseServerDay(text): number | null`（合法日历日、且服务端日不小于 0 才回；`overview`、`breakdown` 另判前一天不小于 0）。
- `src/aggregate.ts`：`COHORT_DAYS_CAP` 改为导出。
- `src/architecture.test.ts`：照 `clientAddress` 守卫的写法（去掉注释后按源码文字找）加两条，各带反例：`dashboard-queries.ts` 与 `activity.ts` 里不出现 `_raw`（看板只读聚合，原始上报不该进任何响应）；`dashboard-queries.ts` 里不出现 `await`（读在一个同步事务里）。
- `src/testing/module.ts`：`createTestModule` 加可选的 `whoami`，缺省回管理员。
- `AGENTS.md`：“源码分工”加查询接口一条（四个新文件各干什么、计算放纯函数、读在一个事务里、编码常量的来处）。

权限的先后：问身份在解析参数之前，所以匿名带坏参数得 401、不是 400（与反馈的管理接口相同，`packages/nb-site-feedback/src/admin.ts:111-116`）。

要守的不变量与看守它们的测试：

| 不变量 | 看守 |
|---|---|
| 读之间没有 `await`（同一快照） | `architecture.test.ts` 的文字守卫 |
| 账号模块不可用、回答读不懂都回 503，不放行 | 包内 `dashboard.test.ts` 问身份的七种回答 |
| 只经问身份判权限，不看同意门槛（`site.accounts` 输出 10 写明别的模块的接口不在门槛之列） | D2 |
| 不读写原始表（看板只读聚合） | `architecture.test.ts` 的文字守卫 |
| 不认识的清单版本不让看板失败 | `dashboard-queries.test.ts` 往聚合表插 `manifest_anonymous`、`manifest_usage` 为 99 的行：六个查询照常回，那一段 `manifestKnown: false`、只有读到的取值，其余段照常补零 |

`dashboard-queries.test.ts` 另有（直接往聚合表插行）：第 2 版的行进第二段、每段列同样的日子；只在回看的 27 天里有行的版本也出段（`series/active` 与 `overview`）；`overview` 的 `day` 没有任何上报而前几天有时段不为空、`reports` 0、7 日与 28 日活跃不为 0；`overview` 的心跳段只出现在心跳里的版本也出段；`day` 不是服务端今天时 `onlineSegment` 与各段 `online` 为 `null`。

### 3.4 `packages/nb-site-server/src/modules.ts`：装配

`telemetry.create` 给 `createTelemetryModule` 加 `whoami: (request) => context.whoami(request)`，与反馈模块同一种写法（`modules.ts:95`）；第 47-51 行的注释加一句“站点地址上的看板接口问身份经入口的转接”。转接在建完全部实例之后才接上、之前回 503（`src/whoami.ts:7-8`），请求只在受理之后到，所以正常请求总在接上之后。

### 3.5 `packages/nb-site-telemetry-contract/`：合同

新增：

- `src/dashboard-constants.ts`（不导入 TypeBox）：`DASHBOARD_PATHS`（相对前缀：`overview`、`activeSeries`、`retentionSeries`、`onlineSeries`、`breakdown`、`errors`），`DASHBOARD_FAILURE_CODES = ["validation_failed", "unauthenticated", "forbidden", "unavailable"] as const`（第一个带 `fields`）与类型、`DASHBOARD_FAILURE_STATUS`，`BREAKDOWN_DIMENSIONS`、`ACTIVE_WINDOWS = [1, 7, 28]`、`RETENTION_WEEKS_AFTER = [1, 2, 4, 8]`、`SMALL_CELL_MIN = 5`、`HEARTBEAT_SEGMENT_MINUTES = 15`、`DASHBOARD_LIMITS`（3.1 表里的上下限与缺省）、`DASHBOARD_UNITS`。名字以合同包定的为准：t10 计划 3.2 的 `TELEMETRY_FAILURE_CODES` 是建议名，统计合同包里已有写入口的 `INGEST_ERROR_CODES`，看板这组叫 `DASHBOARD_*` 免得混。
- `src/dashboard.ts`（TypeBox）：六个响应 schema 与六个查询 schema（查询 schema 给合同测试拼参数、给文档看；模块不拿它校验，见技术选型）、`DashboardErrorBody`；`Static` 类型同名导出。`errors` 的 `rest.reports` 在 schema 的说明里写“合并掉的各行份数之和，同一份上报可计多次”。
- `src/schema.ts`：`strictObject`、`nullable`、`literalUnion`，照 `packages/nb-site-feedback-contract/src/schema.ts`，不从包入口转出。
- `src/dashboard.test.ts`：每个响应 schema 收一份合格样例、拒多余的键、拒负数与错的日期写法；`upgrade` 收第四个取值（按取值记录）。

修改：`src/constants.ts` 加 `export * from "./dashboard-constants"` 与 `export type * from "./dashboard"`；`src/index.ts` 加两行转出；`src/constants.test.ts` 第 47 行附近加断言能到的文件里有 `dashboard-constants.ts`（现有的“不导入 TypeBox”检查自动覆盖它）；`AGENTS.md` 第 10 行“现在只有路径前缀”改成现在的内容。

`./constants` 子路径已经有（`package.json` 的 `exports`），`nb-site-web/vite.config.ts` 里也已经没有统计合同包的无副作用声明（第 37 行的注释写明两个合同包都只从 `./constants` 导入）：t10 交接里“加 `./constants` 代替那条声明”已在 t10 B5 审查第 12 条做完，本 Task 只要把新常量放进不导入 TypeBox 的文件。

### 3.6 `packages/nb-site-contract-tests/`：合同测试

新文件 `src/telemetry-dashboard.test.ts`，辅助 `src/testing/dashboard.ts`（`dashboardRequest(url, jar, path, query)`：补站点 `Host`，回 `JsonResponse`；`signInDashboardAdmin` 照 `testing/feedback.ts:279` 的 `signInFeedbackAdmin`）。普通用户照 `feedback-admin.test.ts:153-162` 的做法经注册码注册（发码前管理员要先补交同意）。每组在 `beforeAll` 里起进程、建账号、登录、发上报、拨钟、跑 `aggregate`；用例只发看板请求、断言。所有成功响应先 `Value.Check(合同包的 schema, body)`。

起进程与造数的约定：

- 每组起进程带 `IDENTITY_SITE_ENV` 与大额度 `NB_SITE_TELEMETRY_RATE_LIMIT: "100000"`（照 `telemetry-ingest.test.ts:41` 的 `LARGE_LIMIT`）：缺省每来源 10 分钟 600 次，D5、D10 单组上报多，D15 在持锁期间还要发六个请求。
- 版本号写 `LATEST_ANONYMOUS_MANIFEST.version`、`LATEST_USAGE_MANIFEST.version`，不写死 1：样例上报缺省用最新版本（`testing/telemetry.ts:67`），合同包加第 2 版时用例不跟着失败。
- 会话 30 天、问身份不延长会话（`site.accounts` 输出 7）：一组一个进程、登录放在 `beforeAll`，组内累计拨钟不超过 30 天（D3 9 天、D9 8 天、D12 至多 20 天）。

| 编号 | 用例 | 对应 |
|---|---|---|
| D1 | 匿名调六个接口各得 401 `unauthenticated`；普通用户各得 403 `forbidden`；错误体过 `DashboardErrorBody` | 输出 1；验收 4 |
| D2 | `create-admin` 建的管理员还没补交同意：六个接口照常 200。六个响应在 `beforeAll` 里、这个管理员为造普通用户补交同意**之前**取下，用例只断言取下的结果（补交之后再取就空过了） | 输出 1（门槛不管统计接口） |
| D3 | 第 1 天 `first`、第 2 天 `daysSinceLast` 1、第 9 天 7（拨钟记入）：`series/active?to=<第9天>&days=9` 里第 2 天 `weekly` 1、第 9 天 `weekly` 1、`monthly` 1 | 验收 1；输出 2 |
| D4 | 同一天两份不同的上报：那天 `daily` 2；`overview?day=` 的 1 日窗口 `active` 2 | 验收 2 |
| D5 | 当天 5 份 `windows-11`、2 份 `linux`：`breakdown?dimension=os` 只有 `windows` 一行 5、`rest` 2；`dimension=osVersion` 同理 | 验收 3；输出 5 |
| D6 | 中间隔一天没有上报：那天不在 `series/active` 里；有上报而没有 `first` 的那天 `fresh` 为 0；再拨一天、不发上报：`overview` 的段不为空、`reports` 0、1 日 `active` 0、7 日与 28 日 `active` 不为 0，`previous` 是前一天的数 | 输出 7；3.1“哪些版本得到一段” |
| D7 | 记入 N 份、跑 `aggregate`：`overview` 当天 `active` 是 N | Smoke（本 Spec 与 `site.telemetry-ingest` 的“记入后在聚合里看到”） |
| D8 | 同一份每日上报发两次、跑 `aggregate`：那天 `daily` 1 | `telemetry.protocol` 验收 1“聚合里只算一份” |
| D9 | 记入一份、跑 `aggregate`、读那天的 `daily`；拨到第 8 天、跑 `purge`、再读：都是 1 | `site.telemetry-ingest` 验收 1“聚合数不变” |
| D10 | 带使用段的上报若干：`errors` 的分母、行、`rest`（两个少见错误在同一份上报里时 `rest.reports` 计 2）、`crashes`、`upgrade`、`buckets` 补 0；只带匿名档的上报不进分母；`appVersion` 筛选 | 输出 5、7；接口表 `errors` |
| D11 | 三次心跳落在同一段、一次在下一段：`series/online` 两段 3 与 1，`forms` 补齐；当前段不在缺省的窗口里。再拨钟 15 分钟让第二段结束：`overview` 的 `onlineSegment` 是第二段的起止、各段 `online.beats` 之和 1；`overview?day=<昨天>` 的 `onlineSegment` 为 `null` | 输出 4 |
| D12 | 安装周 W 的 `first` 两份；W+1 周内一份 `daysSinceLast` **7**（周内哪一天都计入：k 至多 7）；拨到 W+2 的周一：`series/retention` 里 W 的 `fresh` 2、第 1 周 1、第 2 周 `null`（还没过完） | 输出 3 |
| D13 | 参数：`days=401`、`weeks=27`、`hours=337`、`days=8`（`errors`）、不认识的键、重复的键、`dimension=foo`、`day=2026-02-30`、`day=1970-01-01`（前一天越过下界）、`series/active?to=1970-01-01&days=2`：400 `validation_failed`，`fields` 是那个键（跨度越界时是给了的截止与长度） | 失败表 `validation_failed` |
| D14 | 每个响应带 `unit`，`overview` 带 `denominator` 与心跳段的 `unit`；响应头 `Cache-Control: no-store` | 输出 8 |
| D15 | `holdWriteLock(telemetry)` 期间六个接口照常 200（写入口这时回 503，C14） | 时序“读不被阻塞” |

D3、D12 要拨钟跨天、跨周：一组一个进程，按 `advanceClock` 返回的当前时间算日期，不假定今天是周几（照 `telemetry-ingest.test.ts:49-60` 的 `weekdayOf`、`isoWeekStarting`）。D12 的 W+1 那份用 `daysSinceLast` 7 而不是更小的数：留存按“截至周日的 7 日活跃”算，周内第 k 天的 `daysSinceLast` 小于 k 时不计入（3.2），用小的数时用例随星期几成败。输出 6（版本分段）在合同测试里只能验“只有最新一版时恰好一段、`anonymousManifest` 是 `LATEST_ANONYMOUS_MANIFEST.version`、`manifestKnown` 为真”；多段与不认识的版本在包内测（3.3 的 `dashboard-queries.test.ts`）。

**C19 改走接口**（`src/adjacent-version.test.ts:97-153`）：

- 本版本：起进程带 `IDENTITY_SITE_ENV`，先 `create-admin`；记入 5 份带 `HANDOVER_APP_VERSION` 的上报、跑 `aggregate`，登录后读 `breakdown?dimension=version`，那一行 5（份数要不少于 5，否则被小格子合并）。
- 上一个版本：再记 5 份、跑 `aggregate`；之后照旧做重发、新记入、拨 8 天跑两个任务。
- 停掉上一个版本，用本版本在同一个数据目录上再起（同样带 `IDENTITY_SITE_ENV`）、登录、读：合计 10。上一个版本还没有看板接口也不影响：读都在本版本上。这一步同时验了“删除之后聚合数不变”。
- 读法：显式传 `day`（重起的进程时钟没有拨过），读记入那天与次日两天，把 `HANDOVER_APP_VERSION` 那一行（不满 5 时是 `rest`）的份数相加：旧写法对所有服务端日求和，对跨 UTC 午夜免疫，只读一天的话上一个版本的 5 份落到次日时会读到 5，与“覆盖写而非累加”的缺陷分不开。用例注释写明这两天里只有这一个应用版本的上报，所以 `rest` 只会是它。
- 登录与读看板放在与现有断言相同的 `skipIf(withoutIngest || withoutJobs)` 条件下，沿用 `NB_SITE_PREVIOUS_*` 的跳过标记，不让“上一个版本没有这项能力”时整组崩。
- 用例头注释写一句：重起的本版本两个任务 `initialDelayMs` 为 0，启动即跑 `aggregate` 与 `purge`；上一个版本在 +8 天写进的那份会被这次 `aggregate` 算进 +8 天，不碰所读的两天，所读的两天在上一个版本的 `runJob` 里已经算完，所以读的时候不用等这次任务（免得以后有人为“稳定”加等待）。

删除 `src/testing/aggregate.ts`；`src/boundary.test.ts:35` 的 `SQLITE_FILES` 去掉它；`AGENTS.md:19` 的允许清单行与 `AGENTS.md:50` 的底座接口行删掉，底座接口表加 `testing/dashboard.ts` 一行。`telemetry-ingest.test.ts:13-16` 的文件头改成“聚合的数在 `telemetry-dashboard.test.ts` 经看板接口读”。

### 3.7 `packages/nb-site-web/`：适配器与视图模型

新增 `src/pages/admin/dashboard/adapter.ts`：纯函数，响应进、视图模型出，认不出时抛 `UnreadableAnswer`（带一句原因：哪个字段、哪个值）。认不出的情形：`unit` 不对；某段 `manifestKnown` 为假；分档名、崩溃或升级的取值不认识；缺数组；`segmentMinutes` 不是 15；几段的 `retained` 在同一位置有的为 `null` 有的不为 `null`；`overview` 的 `onlineSegment` 或某段 `online` 为 `null`（前端只发缺省请求，服务端这时总会给）。`source.ts` 接住它，`console.warn` 一行“`<路径>` 的回答看不懂：<原因>”（照 `src/http/core.ts:137` 的写法，只进控制台，不进界面文字），回 `{ok: false, failure: {kind: "malformed", status: 200}}`，面板显示“服务的回答看不懂”。不认识的清单版本让那一块看不懂是已知限制（第 9 节），第 1 版时不会发生。

**几段相加的规则。** 按末节第 4 条的推荐，每个适配器先把 `segments` 按名字相加，再转视图模型：

| 响应 | 按什么对齐 | 怎样相加 |
|---|---|---|
| `overview` | `windows` 按 `days` 找（不按下标）；`previous`；`online.beats` | 求和；`forms` 不用（页面不按形态显示），不读 |
| `series/active` | `days[].day` | `daily`、`weekly`、`monthly`、`fresh` 求和 |
| `series/retention` | `cohorts[].week` | `fresh` 与 `retained` 逐位求和；`null` 必须各段一致（上面），一致时结果为 `null` |
| `series/online` | `points[].start` | `beats` 求和；`forms` 不读 |
| `breakdown` | `rows[].value` | 求和；`rest` 有一段不为 `null` 就有，`reports` 求和 |
| `errors` | `errors[]` 按 `owner` 与 `code`；`buckets`、`crashes`、`upgrade` 按取值名 | 求和；`rest` 同上，`buckets` 按名字求和 |

`DashboardToday` 的 `manifestVersion: number` 改成 `manifestVersions: readonly number[]`（`overview` 里出现的匿名档版本），徽章写“清单 v1”或“清单 v1、v2”，没有数据时不显示。

- **今天的四个数**：`today()` 只发 `overview` 一个请求，没有部分失败（末节第 7 条，主会话已定）。`active`、`fresh` 取各段 1 日窗口之和；`usageShare` 是 `Σ usageEnabled / Σ reports`，`Σ reports` 为 0 时 `null`。活跃与新增的说明行写“昨天全天 N”，N 是各段 `previous.active`（新增是 `previous.fresh`）之和（末节第 8 条的甲，等开发者确认）：今天的数是截至此刻的部分日子，北京时间上午减昨天全天会是很大的负数，所以不再写差值。“当前在线”是各段 `online.beats` 之和，说明行写那一段的起止时刻，按看的人的本地时间写成“14:00 到 14:15”（与 `model.ts` 的 `localTime` 同一种写法），不写“最近 15 分钟”：这一段是最近一个**已经结束**的段，数据比此刻旧 15 到 30 分钟。视图模型：去掉 `activeChange`、`freshChange`、`onlineWindowMinutes`，加 `activeYesterday`、`freshYesterday`（数）、`onlineFrom`、`onlineTo`（毫秒）。
- **活跃图**：`active(range)` 发 `series/active?days=<range>`；`from`、`to` 取响应的，`days` 由各段相加。
- **在线图**：`online()` 发 `series/online`（缺省 24 小时）；`segmentMinutes` 取响应的并核对是 15，`segmentCount = (to - from) / 段长`（缺省时 96），不写死。fixture 里现在是 30 分钟、48 段（`e2e/fixtures/dashboard.ts:58`），改成 15。
- **版本、系统**：`breakdown(dimension)` 发 `breakdown?dimension=version|os`。`BreakdownRow` 加 `value: string`（服务端的取值；`rest` 行为空串），适配器只给取值、不查文案；页面的 `breakdownBars` 把 `data-site-share-bar` 的键取 `value`（`rest` 行仍是 `rest`），文字由页面按维度与取值查文案：系统 `admin.dashboard.systems.names.{windows,macos,linux,other}`（Windows、macOS、Linux、其他），版本的 `other` 写 `admin.dashboard.versions.other`（其他版本），其余版本号原样。键不随语言、文案变。`rest` 是“少于 5 份”那行。`BreakdownDimension` 改取合同包的类型。
- **留存**：`retention()` 发 `series/retention?weeks=4`（`RETENTION_SHOWN_WEEKS`）；`week` 取响应的 `start`（周一），`retained` 原样。
- **错误、崩溃、升级**：`problems()` 发 `errors`（缺省今天）。错误的五档对分档名 `1`、`2-4`、`5-9`、`10-49`、`50+`（分档 `0` 合法但只计份数、不进五档，见第 10 节的对不上）；崩溃的四格：`none`=`0`、`once`=`1`、`few`=`2-4`、`many`=`5-9`+`10-49`+`50+`（对着现有文字“5 次以上”）；升级按 `none`、`succeeded`、`failed` 三个取值读，多出的取值当看不懂。`Problems` 加 `rest?: {reports, bins}`。
  - `ErrorsTable.vue` 在最后画一行 `rest`：行头一格跨拥有者与码两段，文字“其余错误”（新键 `admin.dashboard.errors.rest`），用正文字体、不用等宽小字（拥有者那段只有 56 像素宽，放不下）；份数是 `rest.reports`；占比一格空着（`rest.reports` 是几行份数之和，可以超过当天份数，算出的占比没有意义）；分档横条照常画。末节第 3 条若改成不合并错误行，这一项去掉。
  - `DashboardPage.vue` 的错误块：“没有数据”改成“没有行且没有 `rest`”（`errors.length === 0 && rest === undefined`），`errorsEmptyText` 同样；只看 `errors.length` 时，早期每行都少于 5 份、全进了 `rest`，错误块会写“今天没有错误”把错误藏起来（使用档第 1 版每个拥有者只收 `other` 一个码，行少、份数小，这正是上线初期的常态）。

**`DASHBOARD_REQUESTS`（前端请求的完整路径，测试分工的约定）。** `source.ts` 的 `DASHBOARD_PATHS` 改名 `DASHBOARD_REQUESTS`（与合同包的 `DASHBOARD_PATHS` 同名会混），键与方法同名、值是带查询串的完整路径，由合同包的 `TELEMETRY_API_PREFIX` 与 `DASHBOARD_PATHS` 拼：

| 键 | 值 |
|---|---|
| `today` | `/api/telemetry/v1/overview` |
| `active(range)` | `/api/telemetry/v1/series/active?days=<range>`（7、28、90） |
| `online` | `/api/telemetry/v1/series/online` |
| `breakdown(dimension)` | `/api/telemetry/v1/breakdown?dimension=<version 或 os>` |
| `retention` | `/api/telemetry/v1/series/retention?weeks=4` |
| `problems` | `/api/telemetry/v1/errors` |

改名与上表的值由主会话在第 1 片之后、派 e2e 子代理之前单独提交（第 5 节第 1b 片）：它波及 6 个文件 66 处（`fake-api.ts`、`DashboardPage.dom.test.ts`、`dashboard-answers.ts`、`tests/dashboard.test.ts`、`source.ts`、`dashboard.e2e.ts`），是机械改名，那时回答仍是视图模型的形状、行为不变。子代理开工时这个导出已经在 Work 分支上。

修改：

- `source.ts`：文件头重写；上面的改名；`DashboardSource` 的方法签名不变；接住 `UnreadableAnswer` 并写控制台。
- `model.ts`：文件头与 `DashboardToday` 的注释去掉“t11 的适配器……这里不认识它们”“不在 `overview` 里”的过渡说法；`DashboardToday` 照上面改；`BreakdownRow.value`；`Problems.rest`；不再用的 `formatChange` 删掉。
- `DashboardPage.vue`：徽章用 `manifestVersions`、加 `data-site-dashboard-manifests`；四个数的数值与说明各加 `data-site-figure-value`、`data-site-figure-note`；说明行改成“昨天全天 N”与在线的起止；`breakdownBars` 的键取 `value`、文字按取值查文案；错误块的空判断；去掉第 162-166 行“由 t11 再核”的那句。
- `ErrorsTable.vue`：`rest` 行（上面），每行加 `data-site-error-row`（`<owner>/<code>`，合计行 `rest`）；`RetentionTable.vue` 每行加 `data-site-retention-cohort="<周一>"`。
- `src/pages/admin/locales/zh-CN.json`：删 `change`、`noYesterday`、`onlineWindow`；加 `yesterday`（“昨天全天 {{count}}”）、`onlineSpan`（“{{from}} 到 {{to}}”）、`errors.rest`（“其余错误”）、`systems.names.*`、`versions.other`、`manifestSeparator`（“清单 v1、v2”的连接）。
- `src/testing/dashboard-answers.ts`：数据改成合同形状的响应（类型用合同包的 `import type`），按 `DASHBOARD_REQUESTS` 回答。
- `tests/dashboard.test.ts`：第 323-341 行的“路径在 Spec 的接口表里”改成“请求的路径都由合同包的 `DASHBOARD_PATHS` 拼成”；`dashboard-answers.ts` 的每份响应过合同包 schema 的 `Value.Check`（`tests/` 可以用 TypeBox；类型过得了的数据在日期、周、时刻的写法上仍可能不合法）；加适配器的用例：上面“认不出的情形”各一条、相加规则表各一行、两段 `retained` 一段 `null` 一段有数、`windows` 打乱顺序仍按 `days` 取。
- `tests/catalog.test.ts:5、25`：写死的四个码换成合同包的 `DASHBOARD_FAILURE_CODES`（从 `./constants` 导入）。
- `src/pages/admin/DashboardPage.dom.test.ts`：改用新的 `dashboard-answers.ts`（第 38-61 行的 `DATA` 是视图模型形状，整份换掉）；第 185-190 行“在线图读屏按数据的分段写”的 30 分钟那半条没法用合同表达，删掉，改由适配器用例覆盖“`segmentMinutes` 不是 15 时看不懂”；第 219-246、250 行两条让 `series/online` 失败的用例只换路径常量（今天那块不再请求 `series/online`，数值不变）；加“错误全部少于 5 份时错误块 `ready`、只有 `rest` 一行”“今天那块只发 `overview`”。
- 回归（不改，只跑）：`src/site.dom.test.ts`、`src/pages/LoginPage.dom.test.ts`（经 `testing/site-harness.ts` 用 `dashboardBodies(EMPTY_DASHBOARD)` 回答管理员落点的看板请求，漏一条路径就落到 `unexpected`）。

## 4. Spec 与文档改动

- `docs/specs/site/telemetry-dashboard.md`：
  - 输入：接口表的参数列照 3.1 改写（参数名、缺省、上下限；`breakdown` 加 `osVersion`，`os` 写明按系统合计、其余前缀归 `other`）；`overview` 一行的输出加“前一天全天的 1 日活跃与新增，最近一个已经结束的心跳段的心跳次数（按运行形态分）”；加一句“查询串里多出的键、重复的键、不合规则的值回 `validation_failed`，`fields` 是这些键名”。
  - 输出 1：加“只看问身份的回答，不看 [`site.accounts`](accounts.md) 输出 10 的同意门槛”；“响应带 `Cache-Control: no-store`”；失败的响应体同 `site.accounts` 输出 22。
  - 输出 2：加一句“`series/active` 只列有上报的日子，每天给日、7 日、28 日活跃与新增”。
  - 输出 3：写明第 n 周是安装周之后第 n 个 ISO 周（周一到周日，按服务端日），按那一周最后一天的 7 日活跃算；那一周还没过完时没有值；安装周取发送方本机的周，与服务端日的周在边界上可能差一天。
  - 输出 4：心跳段 15 分钟；缺省的窗口只含已经结束的段；“当前在线”是最近一个已经结束的段，按请求时的服务端时钟，与 `overview` 的日期参数无关，日期不是今天时没有这一项。
  - 输出 5：写明合并的范围（`breakdown` 的行与 `errors` 的行，不含崩溃、升级与错误次数的分档分布）、门槛在每个清单版本里各自判、没有被合并的格子时没有合计那行；`errors` 的合计是合并掉的各行份数之和，一份上报可计多次。
  - 输出 6：每日上报与心跳按匿名档的版本分段，错误按使用档的版本分段；一个版本在这次读的范围里有任何一行就得到一段（按接口列出范围）；一个日子（安装周、心跳段）只要有一段有数据，每段都列出它，没有的给 0；服务端不认识的版本仍成段，标明不认识、只给读到的取值。
  - 输出 8：写明字段名 `unit`、`denominator`，`overview` 的心跳段自带 `unit`。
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
| 1b 前端路径表 | 3.7 的 `DASHBOARD_REQUESTS` 改名与取值（机械，回答形状不变） | `bun run --cwd packages/nb-site-web typecheck`；`bun run --cwd packages/nb-site-web test`；`grep -rn DASHBOARD_PATHS packages/nb-site-web` 只剩合同包的导入 |
| 2 纯计算 | 3.3 的 `activity.ts`、`days.ts` 的 `parseServerDay`；先写 `activity.test.ts`（Spec 验收 1、2 的三份与两份、留存的 `null` 与 0、封顶档、`more`、周内第 k 天 `daysSinceLast` 小于 k 不计入、小格子的合并与 `null`、`osFamily` 的未知前缀归 `other`）与 `days.test.ts`（`1970-01-01` 收、`1969-12-31` 与 `0000-01-01` 拒），看它失败再写实现 | `bun run --cwd packages/nb-site-telemetry test src/activity.test.ts src/days.test.ts`。变异：条件 `v >= k` 改成 `v > k`；`first` 不计入；门槛 `< 5` 改成 `<= 5`；`parseServerDay` 去掉下界，各让一条用例失败 |
| 3 接口 | 先写合同测试 3.6 的 D1 到 D15（不含 C19），跑一遍看全是 404；再写 3.3 其余、3.4；包内 `dashboard.test.ts`（问身份的七种回答照 `nb-site-feedback/src/admin.test.ts:24-39`、库忙 503、程序错误 500、参数表含下界）、`dashboard-queries.test.ts`（3.3 列的各条）与 `architecture.test.ts` 的两条守卫 | `bun run test:affected --files --typecheck`；改了入口与模块，再去掉 `--files` 跑一次（`docs/testing/README.md` 第 143 行）。变异：问身份读不懂时放行（包内用例失败）；去掉“每段都列”（`dashboard-queries.test.ts` 失败）；段的集合只看 `day` 那天（D6 与包内用例失败）；不认识的版本照清单补零（包内用例 500 或失败）；`days` 上限改 401（D13 失败）；`os` 不按前缀合计（D5 失败）；`dashboard-queries.ts` 里加一个 `await`、读一次 `telemetry_daily_raw`（两条守卫失败） |
| 4 相邻版本与例外 | 3.6 的 C19、删 `aggregate.ts` 与两处例外、`telemetry-ingest.test.ts` 文件头 | `bun run --cwd packages/nb-site-contract-tests test`；按包说明“对着别的实现跑”用 `build:previous` 打基准提交的程序跑 `src/adjacent-version.test.ts`（基准就是开工时的 master，那时还没有看板接口：正好验“读都在本版本上”） |
| 5 测量 | `scripts/measure-dashboard.ts`；数字写进 Task 记录与 `dashboard-queries.ts` 文件头 | `bun packages/nb-site-telemetry/scripts/measure-dashboard.ts`。明显超过第 3.2 节的数（例如 7 天错误或 14 天在线过 200 毫秒）时先停下来回到本计划，不加缓存 |
| 6 前端 | 3.7 其余：先写 `tests/dashboard.test.ts` 的适配器用例看它失败，再改 | `bun run test:affected --files --typecheck`（`nb-site-web` 的测试是 `bun test && vitest run`，含 `site.dom.test.ts`、`LoginPage.dom.test.ts`）；`bun run --cwd packages/nb-site-web typecheck`。变异：崩溃的 `many` 漏加 `50+`；错误块的空判断只看 `errors.length`；不按名字相加只取第一段；`windows` 按下标取；`breakdownBars` 的键取文字，各让一条用例失败 |
| 7 收口 | 第 4 节的 Spec 与文档、晋升、注册表；e2e 合入前清单（第 7 节） | `bun run test:affected --since master --typecheck`；`bun run docs:check --since master`；`bun run governance:check --since master` |

第 1b 片之后可以派 e2e 子代理的第一段（第 8 节）；它只改 `nb-site-web/e2e/`、`tests/e2e-fixtures.test.ts`，与第 2 到 5 片不撞文件。

## 6. 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| `site.telemetry-dashboard` 输出 1 | D1、D2；包内 `dashboard.test.ts`（账号模块 503 与读不懂的回答、统计库忙 503） |
| 输出 2 | `activity.test.ts`；D3、D4、D6（`overview` 的 `previous`） |
| 输出 3 | `activity.test.ts`（留存、周内第 k 天的条件）；D12；前端 `tests/dashboard.test.ts`（`start` 当 `week`、`null` 的相加） |
| 输出 4 | D11（`series/online` 与 `overview` 的心跳段）；前端适配器（在线起止、段长核对）；e2e（今天那块的在线说明） |
| 输出 5 | `activity.test.ts`；D5、D10；e2e（系统的“少于 5 份”行、错误的“其余错误”行、错误全部合并时错误块不空） |
| 输出 6 | `dashboard-queries.test.ts`（两段、每段列同样的日子、回看里才有的版本、不认识的版本）；D3、D6、D14 的单段；前端适配器（相加、`manifestKnown`、徽章）；e2e（两个版本的徽章与各块相加） |
| 输出 7 | D6、D10；`dashboard-queries.test.ts`；t10 的视图模型用例照旧 |
| 输出 8 | D14；面板上的口径文字（“今日上报”“心跳次数”“今日上报里”）t10 已有，适配器核 `unit`（认不出当 `malformed`，前端用例） |
| 时序（读不被阻塞、各维度对得上） | D15；`dashboard-queries.ts` 的读事务与 `architecture.test.ts` 的“没有 `await`”守卫 |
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
- 真实冒烟：`bun run --cwd packages/nb-site-web test:e2e --project real`；`e2e/real/site.e2e.ts:34-36` 的“落定”改成精确状态：空库时今天那块 `ready`（四个数为 0），其余八块 `empty`。这比“`ready` 或 `empty`”多抓一类“适配器把空读成别的状态”的错。
- 手工：`nbdev dev start` 起官方站的开发服务（或按 `nb-site-web` 包说明起 `serve` 加 `vite`），往写入口发几份上报、经测试控制入口跑 `aggregate`，用亮色截一张看板交主会话看。

**形状对得上靠什么。** 真实冒烟在空库上只碰到路径、单位与外层字段（`segments` 为空，读不到 `days[]`、`points[]`、`rows[]` 里的字段名）。内层字段对得上靠两头传递：合同测试核服务端的响应过合同包的 schema，`e2e-fixtures.test.ts` 与 `tests/dashboard.test.ts` 核 fixture 与组件测试的回答过同一份 schema，适配器用例与 e2e 用这些 fixture。传递成立的前提是 fixture 覆盖每个字段：`rest` 非空、`retained` 含 `null`、两段版本、`overview` 的 `previous` 与 `online`；第 8 节要求子代理对着 schema 逐字段核。真实冒烟里造上报看到非零的数仍不做（第 9 节）。

**合入前跑一次的 e2e 清单**：`e2e/dashboard.e2e.ts`、`e2e/real/site.e2e.ts`、`e2e/admin-lists.e2e.ts`（共用管理外壳与假接口，`fake-api.ts` 改了）、`e2e/login.e2e.ts`（第 318-329 行登录后落在看板、走同一个假接口，`afterEach` 断言没有未预期的请求）。四个文件，不到 8 个。开工前在起点上各跑一遍记作基线。

**实施中改了什么只重跑什么**：改适配器或页面只跑 `dashboard.e2e.ts`；改 `fake-api.ts` 加跑 `admin-lists.e2e.ts` 与 `login.e2e.ts`；改统计模块的接口加跑真实冒烟。

**留下的未验证边界**：账号模块不可用时的 503 只在包内（黑盒造不出账号库读不了，同反馈）；统计库读失败的 503 只在包内（用 DELETE 日志模式加另一连接的 `BEGIN EXCLUSIVE` 造出真实的 `SQLITE_BUSY`，探针 b；WAL 下造不出，这本身是想要的行为）；多个清单版本与不认识的版本只在包内与前端（服务端只认识第 1 版）；VPS 上的耗时没量。

## 8. 测试分工

**主会话**：合同包测试、统计模块包内测试、合同测试（D1 到 D15、C19：它们决定接口合同）、前端适配器与 dom 测试、第 1b 片的路径表改名、最终验证与变异。

**Sonnet 子代理（`coder`，`model: sonnet`）**，自己的 worktree（从 Work 分支开），只改 `packages/nb-site-web/e2e/` 与 `tests/e2e-fixtures.test.ts`，不读主会话的实现，照本节与第 3.1、3.7 节写。请求路径只用 `DASHBOARD_REQUESTS`（3.7 的表，第 1b 片已在 Work 分支上）。

第一段（第 1b 片合入 Work 分支之后）：

- `e2e/fixtures/dashboard.ts` 改成合同形状的响应（照 3.1），保留现有的数据特征：近 28 天两天没有上报（`MISSING_DAYS`）；在线有两段没有心跳。去掉“一天有上报而日活跃为 0”（`ZERO_DAY`）：一天有上报时它的日活跃至少是那天的份数（k=1 时每份都计入），真实服务给不出这一天；改成“一天有上报而新增为 0”。页面上显示的其余数与现在相同（例如今日活跃 1248）。
- `DASHBOARD_FIXTURES` 列表的单位是“一个 schema 加一份取值”（同一个 schema 可以有几份：空库、两段版本、`days=7|28|90`、错误全部合并等），`tests/e2e-fixtures.test.ts` 加统计的一组：每份过 `Value.Check`、一个反例；“清单完整”只对以响应为名的导出对账，`LAST_DAY`、`MISSING_DAYS` 这类辅助值与按范围分的字典不入名单，不把检查改松。对着 schema 逐字段核 fixture 覆盖了第 7 节“形状对得上”列的字段。
- `fake-api.ts` 的 `DASHBOARD_BODIES` 按 `DASHBOARD_REQUESTS` 的路径回答合同形状的响应。
- 迁移 `e2e/dashboard.e2e.ts` 里直接读 fixture 或内联造回答的用例（适配器上线后它们拿到视图模型形状会显示“看不懂”，这是用例要改，不是产品缺陷）：
  - 第 134-149 行“鼠标停在活跃图上”：`dashboardActive[28].from`、`.days` 改读合同形状（`segments[].days`；fixture 可另导出一个把合同响应摊平成逐日列表的辅助函数供用例读）；“为 0 的那天写 0”这一半随 `ZERO_DAY` 去掉（真实数据给不出），其余期望不变。
  - 第 255 行起“近 28 天只有一天有数”：`sparse` 改成合同形状的 `series/active` 响应。
  - 第 291 行起“版本与错误多了在面板里滚”：`versions`、`problems` 改成合同形状的 `breakdown`、`errors` 响应（`rows[].value`、`segments`）。
  - 第 275 行起“留存显示最近四个安装周”：合同只会回 `weeks=4` 的四行，fixture 给四行。
  - 期望里“较昨日 +36”“最近 5 分钟”这类今天那块的说明文字按 3.7 改成“昨天全天 N”与在线的起止；其余期望不动。
- 新用例（下表），这时会失败。

第二段（第 6 片之后）：跑 `dashboard.e2e.ts`、`admin-lists.e2e.ts`、`login.e2e.ts`、真实冒烟，修用例；每条新用例按“看什么”一栏写的变异各做一次，确认会失败再交回；把失败归成产品缺陷、用例写错、环境三类交回摘要，完整输出留在文件里；跑前看负载，不与主会话的构建、测试同时跑。

新 e2e 用例：

| 用例 | 看什么 |
|---|---|
| 今天的四个数取自 `overview` | fixture 里 1、7、28 日窗口的值互不相同，`previous` 与今天不同。`[data-site-figure="active"] [data-site-figure-value]` 是各段 1 日 `active` 之和；`[data-site-figure-note]` 是“昨天全天 N”，N 是各段 `previous.active` 之和；新增同理；`online` 的值是各段 `online.beats` 之和，说明是 `onlineSegment` 起止的本地时刻“HH:mm 到 HH:mm”（期望在页面里用 `new Date(…).getHours()` 按页面的时区算，不写死时区）。变异：取 7 日窗口、把 `previous` 当今天，各让用例失败 |
| 今天那块只发一个请求 | 打开看板后假接口收到的请求里 `overview` 一次、没有 `series/active?days=2`；只让 `series/online` 回 503：在线块 `failed`，今天块 `ready` |
| 两个清单版本 | `overview`、`series/active?days=28`、`breakdown?dimension=os`、`errors` 的响应都带第 1、2 两段：`[data-site-dashboard-manifests]` 写“清单 v1、v2”；今日活跃、活跃图提示框里某一天、系统某一行、错误某一行都是两段之和。变异：只取第一段 |
| 系统按家族、带“少于 5 份” | `[data-site-dashboard-panel="systems"] [data-site-share-bar]` 的键是 `windows`、`macos`、`linux`、`rest`，各行文字是 Windows、macOS、Linux、少于 5 份（键与文字都断言）。变异：键取文字 |
| 错误的合计行与崩溃的四格 | `[data-site-error-row="rest"]` 写“其余错误”、份数是 `rest.reports`、占比一格空；这一行的行头 `scrollWidth <= clientWidth`（不被截断）。崩溃 `[data-site-share-bar="many"]` 的占比是 `5-9`、`10-49`、`50+` 三档之和除以合计，fixture 里三档各不为 0 且互不相同。变异：漏加 `50+` |
| 错误全部少于 5 份 | `errors` 回 `errors: []`、`rest` 非空：错误块 `ready`，只有 `[data-site-error-row="rest"]` 一行。变异：空判断只看 `errors.length` |
| 回答看不懂 | 让 `errors` 回一个 `unit` 不对的 200：错误、崩溃、升级三块 `failed`，原因是“服务的回答看不懂，请稍后再试”，其余六块 `ready` |
| 不认识的清单版本 | 让 `errors` 回一段 `manifestKnown: false`：错误、崩溃、升级三块“看不懂”，其余 `ready` |
| 留存按周一 | 行数 4，各行 `[data-site-retention-cohort]` 是响应里各安装周的 `start`（周一）而不是 `week`。变异：取 `week` |

沿用的属性（t10 已有，不改名）：`data-site-page`、`data-site-dashboard-range`、`data-site-dashboard-panel`、`data-site-panel-state`（`loading`、`empty`、`failed`、`ready`）、`data-site-panel-body`、`data-site-panel-content`、`data-site-panel-more`、`data-site-panel-retry`、`data-site-figure`、`data-site-chart`、`data-chart-appearance`、`data-site-share-bar`（键改为服务端的取值，3.7）、`data-site-error-swatch`、`data-site-dashboard-summary`。新加的：`data-site-dashboard-manifests`、`data-site-figure-value`、`data-site-figure-note`、`data-site-error-row`、`data-site-retention-cohort`（第 3.7 节）。

## 9. 不做与风险

**不做**：立即事件的查询（末节第 5 条）；`usageEnabled` 的分维度（`overview` 的开启比例已给）；按新的办法重算 7 天内的聚合；缓存；导出与自定义查询（Spec 的非目标）；多清单版本的分段界面（末节第 4 条）；真实冒烟里造上报看到非零的数（合同测试已从接口端到端覆盖；真实冒烟只核前后端对得上，第 7 节写明只到外层）；“当前在线”显示还在进行中的那一段。

**风险**：

- **伪造的上报让查询变慢。** 版本撑满 64 个时，7 天错误 89 到 133 毫秒、14 天在线 105 到 126 毫秒（审查者复量，第 3.2 节），同步执行期间写入口与登录要等；只在管理员拉长范围时发生，前端缺省的请求在 10 毫秒左右。兜底：`scripts/measure-dashboard.ts` 量的是这种最坏数据、按 7 天与 14 天的窗口直接量（第 5 片核对它造出了 64 个版本乘 2 种形态、31 个拥有者乘 6 档）。
- **不认识的清单版本让前端那一块看不懂。** 服务端对不认识的版本照常回（3.1），前端遇到 `manifestKnown: false` 或不认识的分档名时那一块显示“回答看不懂”。第 1 版时不会发生；出第 2 版时发版顺序是先发认识它的前端与服务端、再让客户端上报第 2 版，回滚时看板相应几块会看不懂。到那时再按末节第 4 条设计分段的版式。
- **“少于 5”只有一格时可推出那一格。** 某天只有 `linux` 少于 5 时，`rest` 等于它，看的人从没列出的取值里能猜出是哪一个。Spec 的目的（不显示到单份）仍成立：值只能缩小到“没列出的几个之一”；不另加机制。
- **小格子按段判。** 第 2 版上线的过渡期，同一个取值在两段里各少于 5、加起来不少于 5，前端相加后仍只在“少于 5 份”里。接受。
- **安装周与服务端周的错位。** 发送方的 ISO 周按本机时区，服务端按 UTC：周一凌晨的上报可能被算进相邻的周。写进 Spec 输出 3。
- **e2e 的 fixture 由子代理改写。** 第 8 节列了要迁移的用例与要改的期望；列表之外页面显示的数要与现有用例的期望一致，不一致时子代理交回，不改用例迁就。
- **C19 依赖 `create-admin` 与登录。** 上一个版本不碰账号库以外的东西；本版本两次起进程都在同一个数据目录上，账号库里的管理员一直在。

## 10. 读代码时发现的对不上

- `.agents/works/w00037-official-site/tasks/t06-telemetry-ingest/plan.md:90,92`：说 `overview` 与 `series/active` 从 `telemetry_daily_cohort` 读；实现另有不带安装周的 `telemetry_daily_activity`（`packages/nb-site-telemetry/migrations/0001_init.sql:94-101`、`src/aggregate.ts:90-92`），本计划读它。
- 同一计划 `plan.md:429` 的“400 天活跃数约 50 毫秒”量的是交叉表加 `GROUP BY`（`/tmp/w00037-t06-plan/lab/p4-size.ts:37`）；读 `telemetry_daily_activity` 是 2.4 毫秒（探针 a）。t11 README 第 29 行照旧引用 50 毫秒。
- `plan.md:70,73,95` 与 t11 README 第 28 行按旧的 `os`、`os_major` 两列问“系统含不含大版本”；设计审查第 5 条之后只剩 `os_version` 一列（`0001_init.sql:35`），问题变成“按前缀合计还是原样”。
- t10 README 第 106 行“可以给 telemetry 合同包加 `./constants` 子路径，代替 `vite.config.ts` 里那条”：已经做完（合同包 `package.json` 的 `exports`、`vite.config.ts:37`、t10 计划第 792 行）。
- `packages/nb-site-web/e2e/fixtures/dashboard.ts:48,58`、`src/testing/dashboard-answers.ts:29,31`：在线是 30 分钟一段、“当前在线”是最近 5 分钟；Spec 与协议的心跳段是 15 分钟（`docs/specs/site/telemetry-ingest.md:28`、`docs/specs/telemetry/client.md:57`），当前在线只能是最近一个已经结束的 15 分钟段。
- `packages/nb-site-web/e2e/fixtures/dashboard.ts:19,27`：`ZERO_DAY` 是“有上报而日活跃为 0”的一天，真实服务给不出（第 8 节改掉）。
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
| 在线 14 天按段与形态求和 | 2688 | 94.7 到 146.7；审查者复量 104.9 到 126.4 |
| 在线 24 小时 | 192 | 5.4 到 7.7；审查者复量 5.1 到 5.5 |
| 错误 28 天按拥有者、码、分档求和 | 186 | 400.7 到 502.5；审查者复量 374 到 511 |
| 错误 7 天（审查者量，起草时没量） | — | 88.7 到 132.8 |
| 错误 1 天 | 186 | 9.4 到 9.9；审查者复量 7.9 到 9.2 |
| b DELETE 日志模式，另一连接 `BEGIN EXCLUSIVE` 时读 | — | 立即 `SQLiteError`，`errno` 5、`SQLITE_BUSY`；WAL 下同样的锁，读照常 |

审查者的复量脚本在 `/tmp/review-w00037-t11-design/exp/errprobe.ts`（同一份迁移、同样的数据形状，每项 7 次）。

## 12. 要主会话或开发者定的事

**1. 日期参数怎样给、截止日期缺省是什么。**
- 背景：Spec 的接口表写“起止日期”“起止的安装周”“起止时间”，没写参数名与缺省。前端要“今天”“近 28 天”“近 24 小时”，服务端日是 UTC、取自服务端的时钟。
- 候选 A：参数都可省，缺省按服务端日；跨度用“截止加长度”（`to` 加 `days`、`weeks`、`hours`），前端只发长度（3.1 的表）。Spec 接口表改写参数列。
- 候选 B：照 Spec 的“起止”，`from`、`to` 都由前端按自己的时钟算出 UTC 日期发出；服务端只给 `to` 一个缺省。
- 推荐 A：看的人的时钟不准时 B 会差一天（UTC 零点前后，“今天”成了服务端的明天，四个数全是 0）；A 的请求路径不随日期变，组件测试与假接口按固定路径回答，不用固定浏览器时钟；合同测试照样显式传日期。代价是改 Spec 的参数名（还是 `planned`、没有使用方）。设计审查后补了日期的下界（`1970-01-01`，3.1），不改这条的取舍。

**2. “系统”这一维给什么。**
- 背景：聚合里只有 `os_version`（系统与大版本合成一个取值，`windows-11`、`macos-15`、`linux` 等）。看板的“系统”面板定稿是 Windows、macOS、Linux 三行；小格子在服务端合并，前端拿到合并后的结果再按前缀合计会把“少于 5”里的那几格漏掉，所以合计只能在服务端做。t06 设计审查第 5 条记过“按前缀合计，交 t11”。
- 候选 A：`dimension=os` 按前缀合计（`windows`、`macos`、`linux`，其余前缀一律 `other`），另给 `dimension=osVersion` 原样；面板用 `os`。
- 候选 B：只给按前缀合计的 `os`。
- 候选 C：只给原样的 `os_version`，面板显示大版本。
- 推荐 A：面板照定稿；大版本的分布聚合里本来就有，多一个取值几乎没有成本，以后要看“还有多少 Windows 10”时不用再改接口。

**3. “少于 5”合并的范围。**
- 背景：输出 5 说“分维度的结果里，份数小于 5 的格子……合并”。按维度分的份数（`breakdown`）显然在内；错误按 `owner` 与 `code` 一对分的行算不算分维度，崩溃、升级与错误的次数分档要不要合并，Spec 没写。t10 的注释说份数少的崩溃、升级失败“正是要看的”（`model.ts:268-271`）。
- 候选 A：`breakdown` 的行与 `errors` 的行合并；分档分布（崩溃、升级、每行错误的次数分档）不合并。
- 候选 B：只合并 `breakdown` 的行。
- 候选 C：所有分出来的格子都合并，含分档。
- 推荐 A：错误行是“按一个维度分的份数”，照 Spec 字面；分档是固定的、公开的几档，一格里少于 5 份说明不了是哪个安装，合并掉反而看不见少数严重的崩溃。代价：错误表多一行“其余错误”（它的数是合并掉的各行份数之和，一份上报可计多次，所以不叫“少于 5 份”、不给占比，3.1、3.7），错误块的“没有数据”要连这一行一起看；上线初期错误行几乎都少于 5 份，错误表多半只有这一行，看不到是哪些拥有者出错。选 B 时这一行与相应的空判断都不加，代价是错误表会列出只有一两份的拥有者与码。

**4. 几个清单版本怎样显示。**
- 背景：Spec 输出 6 要求接口按版本分段、不相加；提案写“看板按版本分段显示”（`telemetry-stats-feedback.md:153`）；t10 的版式只有一个“清单 v1”徽章，没有分段的版式。现在只有第 1 版。协议规定已有名字的含义在以后的版本里不变，所以按名字相加的数是对的（3.2 的推导），改了分档表的版本会换新名字，不会被加进旧名字里。
- 候选 A：适配器按名字把各段相加，徽章列出出现的版本（“清单 v1、v2”）；认不出的分档名、服务端标明不认识的段当作回答看不懂（已知限制，第 9 节）。出第 2 版、尤其改了分档表时，再按那时的情况设计分段的版式。
- 候选 B：现在就做分段的版式（每块面板按版本分行或分页签），要走一轮设计评审。
- 候选 C：只显示最新版本那一段，徽章注明另有旧版本。
- 推荐 A：第 1 版只有一段，A 与 B 现在看起来一样；C 在升级过渡期会少算还没升级的安装。

**5. 立即事件要不要一个查询。**
- 背景：立即事件已经聚合进 `telemetry_event_count`；提案说它“只用于发版后尽早看到异常”（`telemetry-stats-feedback.md:103`），看板 Spec 的六个接口与 t09 的定稿里都没有它。
- 候选 A：本 Task 不做，Spec 的“不承诺”写一句；以后要看时另开 Task，先出设计稿。
- 候选 B：本 Task 加第七个接口 `events`（按日、版本、种类、码的条数），页面不加面板。
- 推荐 A：没有使用方的接口没人看、也没人核对它的口径；接口只追加，以后加不受影响。

**6. 查询范围的上限。**
- 背景：Spec 只给了活跃 400 天、在线 14 天两个上限。最坏输入下（伪造的上报撑满版本数），28 天的错误同步要 374 到 511 毫秒，期间写入口与登录都在等（第 11 节）。
- 推荐（本计划按它写）：留存至多 26 周、错误至多 7 天，在线照 Spec 的 14 天；7 天错误（89 到 133 毫秒）与 14 天在线（105 到 126 毫秒）在最坏输入下都过 100 毫秒，记为已知限制（3.2 写了不降到 4 天的理由）；前端只用 4 周、1 天、24 小时。要更长的范围时先改成分块读，再放宽。这条只是数，不改产品结果；列在这里是因为它是 Spec 里新增的公开限制。

**7. 今天那一块怎样取数（主会话已定，2026-12-01）。**
- 定了：把今天那块要的数并进 `overview`（前一天全天的 1 日活跃与新增；最近一个已经结束的心跳段的起止与心跳次数，按运行形态分），前端只发一个请求，没有部分失败（3.1、3.7）。“最近一个已结束的段”按请求时的服务端时钟算，与 `day` 参数无关，`day` 不是服务端今天时为 `null`：这回答了起草时“最近一段的在线跟着 `day` 走会别扭”的顾虑。起草时的“三个请求、一个失败整块失败、一起重试”整套删掉。
- 由此还定了：“当前在线”的说明行写那一段的起止时刻（“14:00 到 14:15”），不写“最近 15 分钟”（数据比此刻旧 15 到 30 分钟）。

**8. 今日活跃与新增的说明行写什么（交开发者确认）。**
- 背景：t10 的说明行是“较昨日 ±N”（今天减昨天）。今天的数是截至此刻的部分日子：服务端日按 UTC，北京时间 8 点才开始新的一天，上午的今日活跃很小，减昨天全天会是很大的负数（例如“较昨日 −1,100”），读起来像出了事故。
- 候选甲：说明行改写“昨天全天 N”（N 是前一天的数），不写差值。
- 候选乙：保留差值，Spec 写明比的是“今天至今”对“昨天全天”。
- 候选丙：四个数改成显示昨天全天的数，差值比前天（两个都是完整的一天）。
- 推荐甲（本计划按它写：文案键 `admin.dashboard.yesterday`、e2e 期望按甲）：两个数并排、口径各自清楚，不需要读的人自己意识到今天还没过完；乙的读数在一天的前半段总是误导；丙看不到今天的数，而“今天有没有人在用”正是这块要回答的。选乙时恢复 `change`、`noYesterday` 两个键与 `activeChange`、`freshChange`（由 `overview` 的今天减 `previous` 算），e2e 改回差值；选丙时 `overview` 要再加前天的数。

## 13. 设计审查的处理（2026-12-01）

审查：后端、前端各一个 Sonnet（报告在 `/tmp/review-w00037-t11-design/report-backend.txt`、`report-frontend.txt`，实验脚本在同目录的 `exp/`）。逐条对照计划与仓库代码核实，归类按 reviewing Skill 的“处理结果”。24 条全部成立并改了正文（“成立，要改”24 条；其中前端 3、6 两条由主会话的取舍 1 一并消解；另有三处子项按取舍不做，写在对应行里）。

| 编号 | 归类 | 怎么改 |
|---|---|---|
| 后端 1 | 成立，要改 | 3.1 加“哪些版本得到一段”的定义与按接口的读取范围表；D6 加“今天没有上报而前几天有”；`dashboard-queries.test.ts` 加回看里才有的版本、只在心跳里的版本 |
| 后端 2 | 成立，要改 | 3.1 加“服务端不认识的清单版本”：照常成段、带 `manifestKnown`、只给读到的取值不补零；`upgrade` 改成按取值记录；3.3 不变量表加一行与包内用例（版本 99）；前端遇到时那一块看不懂，写进第 9 节已知限制与发版顺序。没取审查推荐的“跳过并记 warn”：跳过会让各块少算这一版的安装，且看的人看不到 |
| 后端 3 | 成立，要改 | D12 的 W+1 那份改用 `daysSinceLast` 7，写明周内哪天都计入；3.2 写明“周内第 k 天小于 k 不计入”是 Spec 的条件，`activity.test.ts` 加这条 |
| 后端 4 | 成立，要改 | D2 的六个响应在管理员补交同意之前取下（核实：`feedback-admin.test.ts:153-155` 发码前先补交同意）；版本号用 `LATEST_*`；起进程带大额度（`telemetry-ingest.test.ts:41`）；组内累计拨钟不超过 30 天：都写进 3.6 的“起进程与造数的约定” |
| 后端 5 | 成立，要改 | 实跑 `exp/days.ts` 复现（`-000002-11`、`00-1-W28`）；3.1 各参数加 1970 年的下界与理由，`parseServerDay` 收下界；D13、`days.test.ts` 加越界的用例与变异 |
| 后端 6 | 成立，要改 | 3.2、第 9、11 节与 12.6 换成审查者实测的 7 天错误 89 到 133 毫秒、14 天在线 105 到 126 毫秒；上限维持 7 天并写理由（只在伪造数据加管理员拉长范围时出现，降到 4 天收益小）；测量脚本按 7 天、14 天窗口直接量 |
| 后端 7 | 成立，要改 | 3.1 写明 `errors` 的 `rest.reports` 是合并掉的各行份数之和、可大于当段份数；合同 schema 注释与 Spec 输出 5 写明，分档分布不合并写成 Spec 明文；页面写“其余错误”、不给占比；D10 加同一份上报两个合并项计 2 |
| 后端 8 | 成立，要改 | 核实编码常量已在 `validate.ts:41-43`、封顶在 `aggregate.ts:73`；`activity.ts` 直接导入（`COHORT_DAYS_CAP` 改为导出）并在文件头写明编码是存储层的、改取值要连迁移一起改。没照审查放进合同包、加 `moreCode` 参数：编码由迁移与写入口定，不随清单版本，放合同包反而暗示每版可以不同 |
| 后端 9 | 成立，要改 | C19 读记入那天与次日两天相加（对跨午夜免疫）；本版本两次起进程带 `IDENTITY_SITE_ENV`，登录与读看板放在现有 `skipIf` 条件下；用例头注释写明重起时任务立即运行为什么不影响读数 |
| 后端 10 | 成立，要改 | 核实 `e2e/fixtures/dashboard.ts:19,27` 的 `ZERO_DAY`；第 8 节改成“有上报而新增为 0”，提示框用例去掉“为 0 的那天写 0”；3.1 写明 `daily` 为 0 只在别的版本那天有上报时出现；第 10 节加一条 |
| 后端 11 | 成立，要改 | 按主会话取舍 3：“当前在线”说明行写最近一个已结束段的起止，不写“最近 15 分钟”；Spec 输出 4 写明；不做显示进行中的段（第 9 节不做） |
| 后端 12 | 成立，要改 | 核实 `architecture.test.ts` 已有 `clientAddress` 的文字守卫；3.3 加“没有 `_raw`”“没有 `await`”两条带反例的守卫，不变量改成表并逐条列看守；第 3 片加对应变异 |
| 前端 1 | 成立，要改 | 核实 `DashboardPage.vue:168-169` 只看 `errors.length`、`usage.ts:13` 第 1 版每个拥有者只收 `other`；3.7 改成“没有行且没有 `rest`”；dom 测试、e2e“错误全部少于 5 份”与第 6 片变异 |
| 前端 2 | 成立，要改 | 核实 `dashboard.e2e.ts:95-102、137、257-262、292-301` 读 fixture 或内联视图模型形状；第 8 节逐条列出要迁移的用例与改动的期望，删掉“现有用例的期望不用改”；dom 测试的 `DATA` 与 30 分钟那半条写进 3.7 的修改清单 |
| 前端 3 | 成立，要改（由取舍 1 消解） | 今天那块不再请求 `series/online`，与在线块不再共用请求；`DashboardPage.dom.test.ts:219-250` 两条只换路径常量、数值不变；删掉“只让 `series/online` 回 503 时两块 failed”那条 e2e，换成“今天块 `ready`、在线块 `failed`” |
| 前端 4 | 成立，要改 | 3.7 列出 `DASHBOARD_REQUESTS` 的键与完整路径；新增第 1b 片由主会话在派子代理前提交改名（核实波及 6 个文件 66 处），子代理开工时导出已存在 |
| 前端 5 | 成立，要改 | 按主会话取舍 8：`BreakdownRow` 加 `value`，`data-site-share-bar` 的键取值、文字由页面按取值查文案；e2e 键与文字都断言，加“键取文字”的变异 |
| 前端 6 | 成立，要改（由取舍 1、2、3 消解） | (a)(d) 随“只发一个 `overview`”消失；(b) 按取舍 2 改写“昨天全天 N”并加 12.8 交开发者；(c) 按取舍 3 写起止时刻 |
| 前端 7 | 成立，要改 | 核实 `ErrorsTable.vue` 拥有者一段 56 像素宽、`overflow: hidden`；`rest` 行行头跨两段、用正文字体，占比一格空（口径见后端 7）；e2e 加 `scrollWidth <= clientWidth` |
| 前端 8 | 成立，要改 | (a)(b) 3.7 加“几段相加的规则”表（按 `days` 对齐 `windows`、`retained` 的 `null` 须一致、不读 `forms`；`segmentMinutes` 取响应并核对、段数按起止算）；(c) `UnreadableAnswer` 带原因、`source.ts` 写控制台；(d) 按取舍 5 写进第 9 节已知限制与发版顺序 |
| 前端 9 | 成立，要改 | 核实 `login.e2e.ts:318-329` 落在看板且 `afterEach` 查未预期请求；合入前清单加它（四个文件），改 `fake-api.ts` 时加跑；`site.dom.test.ts`、`LoginPage.dom.test.ts` 列为第 6 片回归 |
| 前端 10 | 成立，要改 | 真实冒烟改成精确状态（今天 `ready`、其余八块 `empty`）；第 7 节写明“形状对得上”靠合同测试与 fixture 过同一 schema 两头传递、空库只核到外层。(3) 在冒烟里造数仍不做，同意审查 |
| 前端 11 | 成立，要改 | 核实账号组按导出键对账（`e2e-fixtures.test.ts:12-16`）；第 8 节写明名单单位是“schema 加一份取值”、辅助值不入名单；`tests/dashboard.test.ts` 给 `dashboard-answers.ts` 的各份加 `Value.Check` |
| 前端 12 | 成立，要改 | 第 8 节新用例表逐条加判别条件与变异（窗口值互不相同、留存断言 `start` 而非 `week`、崩溃三档各不为 0、看不懂时其余六块 `ready`、两个版本覆盖四个接口），要求子代理每条做一次变异 |
