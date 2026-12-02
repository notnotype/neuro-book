---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: site.telemetry-dashboard
owners:
  - nb-site-telemetry
---

# 官方站：统计看板

## 目标与非目标

给管理员：从 [`site.telemetry-ingest`](telemetry-ingest.md) 的聚合里读出几组固定的数，画成管理面板里的图。

不承诺：

- 没有自定义查询，没有导出。
- 数的是上报份数与心跳次数，不是人数；重装算新的安装，一人多台各算一份。
- 数字可以被伪造的上报抬高，只作趋势参考。
- 使用档的数只代表打开了使用统计的安装。
- 立即事件已聚合，看板第一版不读。

## 术语与参与者

- **活跃数**：某个日期窗口里“窗口内第一次上报”的份数，见输出 2。
- **新增**：`daysSinceLast` 为 `first` 的份数。
- **开启比例**：每日上报里 `usageEnabled` 为真的占比。

## 输入与前置条件

接口都在站点地址的 `/api/telemetry/v1/` 下，只读，要求管理员身份：身份由账号模块的“问身份”端点（[`site.accounts`](../site/accounts.md) 输出 7）判定。

| 接口 | 参数（查询串，都可省，除注明） | 作用 |
|---|---|---|
| `GET overview` | `day`（`YYYY-MM-DD`，缺省服务端今天） | 那一天、近 7 天、近 28 天的活跃数与新增，开启比例；前一天全天的 1 日活跃与新增；最近一个已经结束的心跳段的“开着”与“有操作”两种心跳次数（各按运行形态分） |
| `GET series/active` | `to`（日期，缺省今天）、`days`（1 到 400，缺省 28） | 每天的日活跃、7 日活跃、28 日活跃、新增 |
| `GET series/retention` | `to`（ISO 周 `YYYY-Www`，缺省上一个满了的周）、`weeks`（1 到 26，缺省 4） | 每个安装周在其后第 1、2、4、8 周的活跃份数与当周新增 |
| `GET series/online` | `to`（UTC 时刻，缺省当前心跳段的起点）、`hours`（1 到 336，缺省 24） | 窗口 `[to - hours, to)` 里每个心跳段两种心跳的次数；`to` 向下取整到段的起点 |
| `GET breakdown` | `dimension`（必填）、`day`（缺省今天） | 那一天按一个维度（`version`、`channel`、`form`、`os`、`osVersion`、`arch`、`locale`、`region`、`noticeSeen`）分的份数；`os` 按系统合计（Windows、macOS、Linux，其余归 `other`），`osVersion` 是系统与大版本的原样取值 |
| `GET errors` | `to`（日期，缺省今天）、`days`（1 到 7，缺省 1）、`appVersion`（可选） | 按拥有者加错误码（`owner` 与 `code` 一对）的份数与分档分布，崩溃与升级结果 |

查询串里多出的键、重复的键、不合规则的值回 `validation_failed`，`fields` 是这些键名。

## 输出与可观察行为

1. **权限。** “问身份”回匿名时得 `unauthenticated`；不是管理员得 `forbidden`；账号模块不可用时得 `unavailable`，不当作匿名放行。只看问身份的回答，不看 [`site.accounts`](accounts.md) 输出 10 的同意门槛。响应带 `Cache-Control: no-store`；失败的响应体同 [`site.accounts`](accounts.md) 输出 22。
2. **活跃数的算法。** 截至日期 D 的 N 日活跃数（N 为 1、7、28），是窗口 `[D-N+1, D]` 内满足下面条件的每日上报的份数：设它在窗口内的第 k 天（k 从 1 起），它的 `daysSinceLast` 是 `first`、`more`，或者数值不小于 k。`series/active` 只列有上报的日子，每天给日、7 日、28 日活跃与新增。
3. **新增与留存。** 新增是 `first` 的份数。留存接口对每个安装周给出：那一周的新增份数，与之后第 1、2、4、8 周里带这个安装周的每日上报的 7 日活跃数。安装周为 `older` 的上报不进留存。第 n 周是安装周之后第 n 个 ISO 周（周一到周日，按服务端日），按那一周最后一天的 7 日活跃算；那一周还没过完时没有值。安装周取发送方本机的周，与服务端日的周在边界上可能差一天。
4. **在线（改版 planned）。** 每个心跳段（15 分钟）里两种心跳各给一份 `{beats, forms}`：`open`（应用开着，含没人操作的）与 `active`（有用户操作）；`forms` 是按运行形态分的次数。清单版本 1 的心跳只有 `active` 那一种，它的 `open` 给 0；版本分段不相加（输出 6），所以这不会让两个版本的数混在一起。缺省的窗口只含已经结束的段。`overview` 的“当前在线”是最近一个已经结束的段，按请求时的服务端时钟，与它的日期参数无关；日期不是今天时没有这一项。
5. **小格子。** `breakdown` 与 `errors` 的行里，份数小于 5 的不给出取值，合并成一行“少于 5”的合计；崩溃、升级与错误次数的分档分布不合并。门槛在每个清单版本里各自判；没有被合并的行时没有合计那行。`errors` 的合计是合并掉的各行份数之和，一份上报可计多次。
6. **版本分段。** 清单版本不同的聚合分开返回，每段带它的清单版本；接口不把它们相加。每日上报与心跳按匿名档的版本分段，错误按使用档的版本分段；一个版本在这次读的范围里有任何一行就得到一段；一个日子（安装周、心跳段）只要有一段有数据，每段都列出它，没有的给 0。
7. **没有数据与零。** 某天没有任何上报时那天不出现在序列里；有上报而某一项为零时给出 0。
8. **口径标注。** 每个接口的响应带固定的说明字段：数的单位 `unit`（`reports` 或 `heartbeats`）、开启比例的分母 `denominator`（`daily_reports`）；`overview` 里的心跳段自带 `unit`。

## 状态与转换

无状态。

时序与寿命：

- 读到的是聚合任务最近一次算出的结果，可能比写入晚一个聚合间隔。
- 聚合任务运行期间的读不被阻塞。同一次读到的各个维度出自同一批算完的上报，彼此对得上；还在保留期内的日子，最近记入的上报可能还没算进去。

## 副作用与数据

无；只读。

## 失败与恢复

| 码 | HTTP | 含义 | 调用方怎么办 |
|---|---|---|---|
| `unauthenticated` | 401 | 没有登录 | 登录 |
| `forbidden` | 403 | 不是管理员 | 无 |
| `validation_failed` | 400 | 日期范围或维度不合规则 | 改参数 |
| `unavailable` | 503 | 账号模块或统计模块的库不可用 | 稍后重试 |
| `internal` | 500 | 程序自身的错误 | 稍后重试，仍失败就报告缺陷 |

## 边界与兼容

- 公开接口是上表的路径、参数与响应里的数的含义；只追加。
- 本能力只经“问身份”端点依赖账号模块，不读账号模块的库。

## 验收与 Smoke

1. 构造三份上报：第 1 天 `first`、第 2 天 `daysSinceLast` 为 1、第 9 天为 7。第 2 天的 7 日活跃是 1；第 9 天的 7 日活跃是 1；第 9 天的 28 日活跃是 1。
2. 两份不同“安装”的上报在同一天：日活跃是 2。
3. 某个系统当天只有 2 份上报：分系统的结果里它不单列，进“少于 5”。
4. 普通用户调任一接口得 `forbidden`。

Smoke：合同测试包 `telemetry-dashboard.test.ts` 的 D7（记入若干上报、跑聚合后读出当天的活跃数）。

## 实现合同

- 公开入口：`@notnotype/nb-site-telemetry` 的 `createTelemetryModule` 返回的 `site` 子应用（进程入口挂在 `TELEMETRY_API_PREFIX` 下）；问身份由入口的适配器以 `whoami` 选项传入。路径、失败码、维度、上限与单位在 `@notnotype/nb-site-telemetry-contract` 的 `DASHBOARD_PATHS`、`DASHBOARD_FAILURE_CODES`、`BREAKDOWN_DIMENSIONS`、`DASHBOARD_LIMITS`、`DASHBOARD_UNITS`；查询串、响应与错误体的 schema 是同包的 `OverviewQuery` 到 `ErrorsQuery`、`OverviewResponse` 到 `ErrorsResponse`、`DashboardErrorBody`。
- 问身份挂在六个路由上，不挂整个前缀：前缀下没人接的地址仍是入口的 404。问身份在解析查询串之前。
- 一个请求的全部读是一个同步只读事务，不跨 `await`，只读聚合表，不碰原始上报；活跃、留存与小格子的计算是没有库与时钟的纯函数。
- 前端 `nb-site-web` 的适配器按名字把各段相加后转成视图模型，只按合同包的类型读，不另查形状。

## 证据

- 批准依据：[本机统计、遥测与反馈](../../proposals/telemetry-stats-feedback.md)、[官方站重写](../../proposals/official-site-rewrite.md)、[ADR 0059](../../adr/0059-official-site-one-process-split-ready-modules.md)
- 实现入口：[`packages/nb-site-telemetry/src/dashboard.ts`](../../../packages/nb-site-telemetry/src/dashboard.ts)、[`packages/nb-site-web/src/pages/admin/dashboard/adapter.ts`](../../../packages/nb-site-web/src/pages/admin/dashboard/adapter.ts)
- 合同测试：[`packages/nb-site-contract-tests/src/telemetry-dashboard.test.ts`](../../../packages/nb-site-contract-tests/src/telemetry-dashboard.test.ts)、[`packages/nb-site-telemetry/src/activity.test.ts`](../../../packages/nb-site-telemetry/src/activity.test.ts)、[`packages/nb-site-telemetry/src/dashboard.test.ts`](../../../packages/nb-site-telemetry/src/dashboard.test.ts)、[`packages/nb-site-web/tests/dashboard.test.ts`](../../../packages/nb-site-web/tests/dashboard.test.ts)、[`packages/nb-site-web/e2e/dashboard.e2e.ts`](../../../packages/nb-site-web/e2e/dashboard.e2e.ts)
- Smoke：[`packages/nb-site-contract-tests/src/telemetry-dashboard.test.ts`](../../../packages/nb-site-contract-tests/src/telemetry-dashboard.test.ts)
