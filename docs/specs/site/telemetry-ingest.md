---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: site.telemetry-ingest
owners:
  - nb-site-telemetry
---

# 官方站：统计的写入

## 目标与非目标

官方站的统计模块接收 NeuroBook 应用按 [`telemetry.protocol`](../telemetry/protocol.md) 发来的三种上报，短期保存原始上报，并把它们算成可以长期保留的聚合数。看板怎样读聚合见 [`site.telemetry-dashboard`](telemetry-dashboard.md)。

不承诺：

- 不识别、不去重“同一个安装”；数的是上报份数。
- 不保证挡住伪造的上报：只有限流与大小上限。
- 原始上报满 7 天后不可恢复；聚合不能再按新的办法重算 7 天以前的数据。
- 不保存来源地址。
- 上报很少的日子不隐藏单份上报：某一天只有一份每日上报时，那一天的聚合就是这一份的全部字段，只少了上报编号，并随聚合长期保留。看板把少于 5 的格子合并显示（[`site.telemetry-dashboard`](telemetry-dashboard.md)），存放的内容不合并。

## 术语与参与者

- **原始上报**：一份被记入的每日上报或立即事件的全部字段，加它的服务端日。
- **聚合**：按服务端日与若干字段分组后的份数。
- **心跳段**：UTC 时间按 15 分钟切出的一段。
- **发送方**：按协议发上报的应用实例。

## 输入与前置条件

- 三个写入口见 [`telemetry.protocol`](../telemetry/protocol.md)。
- 配置：原始上报的保留天数 `NB_SITE_TELEMETRY_RETENTION_DAYS`（2 到 7 的整数，缺省 7）、每个来源每 10 分钟的请求数 `NB_SITE_TELEMETRY_RATE_LIMIT`（1 到 1000000 的整数，缺省 600）、聚合任务的间隔 `NB_SITE_TELEMETRY_AGGREGATE_INTERVAL_SECONDS`（60 到 86400 的整数，缺省 600）。不合格时的问题词见 [`site.operations`](operations.md)。
- 定时任务（名字给 [`site.operations`](operations.md) 输出 11 的测试控制入口用）：`aggregate` 按聚合任务的间隔跑，`purge` 每 10 分钟跑一次；两个都在服务启动后立即先跑一次。
- 部署前置：写入口所在的反向代理不记访问日志；它的错误日志不带客户端地址，或单独成文件并在 3 天内轮转。这两项由部署负责，见 [`site.operations`](operations.md)。

## 输出与可观察行为

1. **按协议回应。** 三个写入口的回应、去重、丢弃与拒绝照 [`telemetry.protocol`](../telemetry/protocol.md) 的输出 1 到 11。
2. **记入的日期。** 每日上报与立即事件按记入那一刻（读完请求体、写进库的时候）的服务端日记入；心跳按那一刻所在的心跳段记入。请求体里没有、也不接受发送方声明的日期。
3. **原始上报的寿命。** 原始上报在记入满保留天数后被删除：记入日早于“今天减保留天数”的原始上报查不到。删除每天至少执行一次；删除之前先把这些上报算进聚合。聚合出错时仍按期删除：那几份上报不进聚合，进程记一行错误，这一次删除任务以失败结束；只是库一时写不进（被别的进程占着、磁盘满、只读）时这一轮不删，下一轮再来。删除之后，它们的内容（包括上报编号）不留在库文件里；有别的读者（例如正在做的备份）拿着删除之前的快照时，至迟在它放开之后的下一次删除任务结束时不留。
4. **心跳只累加。** 一次心跳只让它所在心跳段、清单版本、应用版本、运行形态与种类（`activity`；清单版本 1 的心跳没有这个字段，记为 `active`，planned）对应的计数加一，不留单条记录。
5. **聚合。** 聚合任务把还在保留期内的原始上报算成聚合：按服务端日的份数，以及与版本、渠道、运行形态、系统版本、架构、语言、大区、`usageEnabled`、`noticeSeen` 各自交叉的份数，另有按 `daysSinceLast` 的份数（活跃数与新增用），以及安装所在周与 `daysSinceLast` 二者交叉的份数（留存用；这个交叉里超过 7 天的 `daysSinceLast` 合成一档，免得能按安装周把同一个安装的上报日一天天连起来）；使用档按服务端日、应用版本与错误码的份数与分档分布；立即事件按服务端日、应用版本、运行形态、种类与错误码的条数。同一天的聚合可以重复计算，结果相同。
6. **聚合带版本。** 聚合按清单版本分开存：分档表不同的两个版本不合并成一个数。
7. **聚合的寿命。** 聚合长期保留；原始上报被删除之后，那一天的聚合不再变化。
8. **不留来源地址。** 进程的日志、原始上报、聚合、错误信息里都没有来源地址与转发头；限流用的来源地址只在内存里，时间窗过去之后至迟在下一次删除任务（每 10 分钟一次）时清掉，之后没有新请求时也一样。
9. **限流。** 每个来源每 10 分钟至多 600 个请求（三个写入口合计，额度可配）；超出的请求回 429，不记入。内容类型或编码不对的请求在计入额度之前就被拒，不占额度；其余的请求都计入，包括后来被判 400、413 的。10 分钟按对齐的时间窗算（每小时的 0、10、20 分起），所以跨两个窗口的 10 分钟里至多可以到两倍。IPv6 的来源按前 64 位算作一个。IPv6 另按前 48 位合计，额度是单个来源的 16 倍。同一个窗口里的来源超过 10 万个时，新出现的来源一律 429。来源地址取不到时回 503 `unavailable`，不与其它请求共用额度。
10. **与登录隔离的降级。** 统计模块的库不可写时，三个写入口回 503，账号模块的接口不受影响。库被别的进程占着写时写入口立即回 503，不等锁。
11. **聚合的取值个数有上限。** 每个服务端日里，每日上报与立即事件各自至多 64 个不同的应用版本进聚合，之后新出现的记成 `other`；每个心跳段同样。它只限制伪造的上报能让聚合长多大，不保证当天的真实版本都排在前面。

## 状态与转换

原始上报：记入 → 保留期内（参与聚合）→ 删除。

时序与寿命：

- 一份上报被记入之后，在下一次聚合任务跑完时出现在聚合里：两次聚合的开始相隔一个聚合间隔加上一次的用时；服务重启之后同样成立。
- 聚合任务与写入并发时，写入不被阻塞超过 1 秒。
- 重启服务不丢已记入的原始上报、聚合与心跳计数；去重在重启后仍然有效。

## 副作用与数据

- 原始上报、聚合、心跳计数、去重用的上报编号都落在统计模块的库里；原始上报与上报编号不进备份。
- 备份进行中被强行结束时，没写完的那一份里可能还带着原始上报，留到下一次备份开始时才清掉（[`site.operations`](operations.md) 输出 6）。
- 用备份恢复之后库里没有上报编号：恢复之前记入过的上报再重发，会被当作新的一份。协议的 48 小时去重只在同一份没被恢复过的数据上成立。
- 库里不存来源地址、Cookie、请求头。

## 失败与恢复

| 码 | HTTP | 含义 | 发送方怎么办 |
|---|---|---|---|
| `unavailable` | 503 | 统计模块的库不可写，或取不到来源地址（部署的可信代理配置有误） | 按协议退避重发 |

其余码见 [`telemetry.protocol`](../telemetry/protocol.md)。

## 边界与兼容

- 对外的只有协议规定的三个写入口；聚合的存放形状不是公开合同。
- 保留天数是配置，只能在 2 到 7 之间：重发去重靠原始上报，少于 2 天撑不住协议的 48 小时；多于 7 天要先改条款。改小之后超出的原始上报在下一次删除时清掉。
- 能换回去的版本都带着删除任务与备份时的清空：从第一个部署的版本起就有，以后的版本不能去掉，否则换回去之后原始上报不再到期、备份里带着原始上报。
- 服务端日取自主机的时钟。时钟被往回拨过一天以上时，已经删过原始上报的日期可能再收到上报，那一天的聚合会再变；本 Spec 的保证都以时钟不大幅回拨为前提。

## 验收与 Smoke

1. 记入一份每日上报，把服务的时钟拨到 8 天后并触发删除：原始上报查不到，那一天的聚合数不变。
2. 同一个心跳段里发 3 次 `active` 心跳与 1 次 `open` 心跳：那一段 `active` 的计数是 3、`open` 的是 1，库里没有可分辨的单条记录；清单版本 1 的一次心跳记进 `active`。
3. 触发限流、发一份过大的请求、发一份不合格的上报之后，检查进程的输出：没有来源地址。
4. 让统计模块的库不可写：写入口回 503，同时账号的登录接口正常。

Smoke：合同测试包里三个写入口各记入一份（C1、C7、C8）与备份不带原始上报（C16）的用例；“记入后在聚合里看到”是 `telemetry-dashboard.test.ts` 的 D7，“删除之后聚合数不变”是同文件的 D9。

## 实现合同

- 公开入口：`@notnotype/nb-site-telemetry` 的 `createTelemetryModule`（三个写入口、`aggregate` 与 `purge` 两个任务、关闭）、`parseTelemetryConfig`、`telemetryMigrations`、`prepareTelemetryBackupCopy`、`TELEMETRY_INGEST_PREFIX`；字段表、分档表与报文的 schema 在 `@notnotype/nb-site-telemetry-contract`。
- owner 是 `nb-site-telemetry`；它只依赖统计的合同包与 TypeBox，由进程入口 `nb-site-server` 经适配器装配，不反向依赖入口（包的架构用例守着）。
- 读完请求体之后只取一次时间，校验用的服务端日与记入的时刻出自这一次；写入是同步事务、不跨 `await`，库忙时不等锁。
- 聚合一批与推进游标在同一个事务里，一批取游标之后的行、到实际取到的最后一行为止；删除之前的聚合以到期行的最大编号为上界，聚合出错照删，库写不进时整轮不删。
- 业务连接开着 `secure_delete`，删除之后在事务外做截断检查点（这一轮删过就做，后面出错也做）；备份副本同样开着 `secure_delete`，先聚合再清空两张原始表。

## 证据

- 批准依据：[本机统计、遥测与反馈](../../proposals/telemetry-stats-feedback.md)、[官方站重写](../../proposals/official-site-rewrite.md)、[ADR 0062](../../adr/0062-telemetry-tiers-by-identifiability.md)
- 实现入口：[`packages/nb-site-telemetry/src/index.ts`](../../../packages/nb-site-telemetry/src/index.ts)
- 合同测试：[`packages/nb-site-contract-tests/src/telemetry-ingest.test.ts`](../../../packages/nb-site-contract-tests/src/telemetry-ingest.test.ts)、[`packages/nb-site-contract-tests/src/telemetry-dashboard.test.ts`](../../../packages/nb-site-contract-tests/src/telemetry-dashboard.test.ts)、[`packages/nb-site-contract-tests/src/adjacent-version.test.ts`](../../../packages/nb-site-contract-tests/src/adjacent-version.test.ts)
- Smoke：[`packages/nb-site-contract-tests/src/telemetry-ingest.test.ts`](../../../packages/nb-site-contract-tests/src/telemetry-ingest.test.ts)
