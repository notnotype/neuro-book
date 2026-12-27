---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: telemetry.protocol
owners:
  - nb-site-telemetry-contract
---

# 遥测：上报协议与收集清单

## 目标与非目标

定义 NeuroBook 应用与官方站统计模块之间的三种上报：每日上报、在线心跳、立即事件，以及哪些字段、哪些取值可以出现在里面（收集清单）。它是两边共用的合同：应用一侧何时发见 [`telemetry.client`](client.md)，服务端收到后怎么处理见 [`site.telemetry-ingest`](../site/telemetry-ingest.md)。

不承诺：

- 没有安装标识、账号标识、设备标识；任何上报都不带登录凭据。
- 不承载用户写的内容、文件名、路径、模型服务的地址。
- 诊断报告、反馈、问卷不在本协议里。
- 上报方的真实性无法验证。

## 术语与参与者

- **收集清单**：本 Spec 的字段表与取值表，分两档各带一个整数版本：匿名档、使用档。它的机器可读形式在合同包里，带每个字段与取值的中英文说明；两处不一致时以本 Spec 为准。
- **上报编号**：发送方为一份每日上报或一条立即事件生成的随机串，只用于重发去重；不同的上报用不同的编号。
- **服务端日**：服务端按 UTC 算的日期。
- **分档**：把一个数映射到固定的几个区间之一；发出去的是区间的名字。

## 输入与前置条件

三个写入口在遥测写入口地址下，请求体是 JSON，至多 16 KiB；不需要也不接受登录凭据。请求的 `Content-Type` 是 `application/json`（媒体类型本身按不分大小写的精确比较，可带参数），不带 `Content-Encoding`（或为 `identity`），否则按 `invalid_report` 拒收。写入口不回应跨域预检：它不给网页用。

`POST /v1/daily`：

| 字段 | 档 | 取值 |
|---|---|---|
| `manifest` | — | `{"anonymous": 整数, "usage": 整数?}`，发送方所用清单的版本 |
| `reportId` | — | 22 到 64 个字符的随机串，只含大小写字母、数字、`_`、`-` |
| `appVersion` | 匿名 | 语义化版本号，至多 32 个字符 |
| `channel` | 匿名 | `canary`、`preview`、`stable` |
| `form` | 匿名 | `desktop`、`cli` |
| `osVersion`、`arch` | 匿名 | 系统与它的大版本合成的一个取值（见下文的取值表）；`x64`、`arm64`、`other` |
| `locale` | 匿名 | 界面语言（见下文的取值表），其余 `other` |
| `region` | 匿名 | 八个大区之一（见下文的取值表），由发送方从本机时区换算；换算不出时发 `other` |
| `daysSinceLast` | 匿名 | `first`、1 到 28 的整数、`more` |
| `installWeek` | 匿名 | 形如 `2026-W48` 的周（ISO 周）；安装满 12 周后发 `older`。只收“服务端日往前两天那一天”所在周往前 13 周、到服务端日所在周往后 1 周之间的周，之外的按取值不合格拒收；下限按往前两天算，48 小时内的重发（输出 2）不会因为跨了周被拒 |
| `usageEnabled` | 匿名 | 布尔 |
| `noticeSeen` | 匿名 | `wizard`、`workbench`、`settings` |
| `usage` | 使用 | 见下表；只在使用档打开时出现 |

`usage`（第一版只有“稳定性”一类）：

| 字段 | 取值 |
|---|---|
| `errors` | 至多 50 项 `{owner, code, count}`：`owner` 是应用自带插件的 id（名单在合同包的清单里，随使用档的版本发布），其余 `other`；同一对 `owner` 与 `code` 至多出现一次；`code` 是使用档清单里这个 `owner` 名下列出的错误码（码表在合同包的清单里），清单里没有的由发送方记成 `other`；`owner` 为 `other` 时 `code` 只能是 `other`；`count` 是次数分档 |
| `crashes` | 次数分档 |
| `upgrade` | `none`、`succeeded`、`failed` |

次数分档（版本 1）：`0`、`1`、`2-4`、`5-9`、`10-49`、`50+`。

匿名档版本 1 的取值表：

| 字段 | 取值 |
|---|---|
| `osVersion` | `windows-10`、`windows-11`、`windows`（别的大版本）；`macos-13`、`macos-14`、`macos-15`、`macos-26`、`macos-27`、`macos`（别的大版本）；`linux`（内核版本不收）；`other` |
| `locale` | `zh-CN`、`en-US`、`other` |
| `region` | `east-asia`、`southeast-asia`、`south-asia`、`europe`、`north-america`、`latin-america`、`middle-east-africa`、`oceania`、`other` |

`POST /v1/heartbeat`：`manifest`、`appVersion`、`form`，匿名档版本 2 起另有 `activity`：`open`（应用开着）、`active`（这一段里有用户操作）。版本 1 的心跳没有这个字段，服务端按 `active` 记（版本 1 的应用只在有操作时发）。同一个发送方在一个心跳段里两种各至多一次由发送方保证，服务端不能核对。匿名档版本 2 相对版本 1 只新增了这一个字段（变更种类 `fields`）。

使用档版本 2 相对版本 1 只在 `owner` 的名单里加了五个自带插件 `nbook.account`（官方站账号）、`nbook.onboarding`（首次引导）、`nbook.history`（改动记账与撤回）、`nbook.inline-ai`（稿纸行内 AI 改写与起稿）与 `nbook.mcp-server`（外部 Agent 的 MCP 服务端）；版本 3 相对版本 2 加了 `nbook.book-opening`（一起开书）与 `nbook.roleplay`（扮演）；版本 4 相对版本 3 加了 `nbook.export`（作品导出）、`nbook.radar`（扫榜情报）、`nbook.search`（全书查找）、`nbook.workflow`（工作流）与 `nbook.writing`（章节写作管线）。新增拥有者名下的 `code` 都只有 `other`（变更种类 `values`）；字段、次数分档与立即事件不变。

`POST /v1/event`：`manifest`、`reportId`、`appVersion`、`form`、`kind`（`crash`、`upgrade_failed`）、`code`（使用档清单里为这个 `kind` 列出的码，其余 `other`；可省）。每日上报与立即事件的编号各自去重，互不相干。立即事件属于使用档：`manifest.usage` 必填（缺了按 `manifest` 不合格拒收，`field` 是 `manifest.usage`），`kind` 与 `code` 按使用档的版本校验；使用档版本比服务端新时照服务端认识的最新版本处理，不丢弃整条。

## 输出与可观察行为

1. **每日上报的回应。** 合格的每日上报得到 200 与 `{"serverDay": 服务端日, "duplicate": 布尔, "dropped": [被丢弃的字段名]}`。`serverDay` 是这份上报被记入的日期，形如 `2026-11-24`（UTC）。
2. **重发去重。** 同一个 `reportId` 在 48 小时内再次到达时不重复记入，回应里 `duplicate` 为真，`serverDay` 是第一次记入的日期。重发的内容与第一次不同时仍按重发处理，记入的是第一次。48 小时之后、服务端删除那份原始上报之前再到达的同一个编号，也可能被当作重发。服务端用备份恢复过数据时的例外见 [`site.telemetry-ingest`](../site/telemetry-ingest.md) 的“副作用与数据”。
3. **不认识的字段。** 清单里没有的字段被丢弃并列在 `dropped` 里，其余字段照常记入。嵌套的字段写点分路径（`manifest.x`、`usage.x`、`usage.errors.x`，数组里的不带下标、不重复列）。
4. **不合格的值。** 清单里有的字段取值不在表内时，整份上报被拒，回 400 与 `invalid_report` 及出问题的字段名。
5. **清单版本。** 服务端认识的每个版本各按自己的字段表与分档表校验与记入；`manifest` 里的版本比服务端认识的新时，匿名档的字段照服务端认识的最新版本处理（多出来的字段按输出 3），使用档整段丢弃并列在 `dropped` 里。
6. **使用档的出现。** `usage` 只在 `usageEnabled` 为真时被接受；为假却带了 `usage` 的上报被拒（`invalid_report`）。
7. **心跳的回应。** 合格的心跳得到 204，没有响应体。
8. **立即事件的回应。** 合格的立即事件得到 202，响应体与输出 1 同形；重发去重同输出 2。
9. **凭据被忽略。** 带了 Cookie 或 `Authorization` 头的请求照常处理，这些头不被读取、不被记录。
10. **限流。** 同一来源在短时间内请求过多时回 429 与 `Retry-After`；被限流的请求不记入。
11. **过大。** 请求体超过 16 KiB 回 413。
12. **失败的响应体。** 失败的回应是 `{"code": 码}`；`invalid_report` 另带 `field`：出问题的字段，嵌套的写点分路径（例如 `usage.errors.3.code`），请求体读不成 JSON 对象、或内容类型与编码不对时为 null。`usage.errors` 里同一对 `owner` 与 `code` 重复时指向后出现的那一项；取值随另一个字段而定的字段（`code`），决定它的那个字段不合格时指向决定它的字段。`Retry-After` 是整数秒。
13. **校验的先后。** 一份上报有几处问题时按下面的顺序判，先遇到的决定回应：内容类型或编码不对（400）；取不到来源地址（503）；被限流（429）；请求体过大（413）；请求体不是 JSON 对象；`manifest` 不合格（版本不是正整数，或是服务端不认识的更旧版本）；带了 `usage` 而 `usageEnabled` 不为真，或带了 `usage` 而没给 `manifest.usage`；按生效版本的字段表逐个字段判，缺了或取值不在表内就拒收。使用档版本比服务端新时整段丢弃、不看它的内容，但前一项照判。

## 状态与转换

无会话、无握手；每个请求独立。

时序与寿命：

- 发送方在收到每日上报的 200 之前不能认为它已被记入；没有收到回应时用同一个 `reportId` 重发是安全的。
- 发送方拿上一次成功回应里的 `serverDay` 算下一份的 `daysSinceLast`（服务端日相减）；从未成功过时发 `first`。一份上报的 `daysSinceLast` 在组成时算好，隔了服务端日才送达时不重算；按 `daysSinceLast` 算的活跃数因此可能少计这一份。
- 同一个发送方在同一个服务端日里至多一份每日上报被记入由发送方保证，服务端不能核对。

## 副作用与数据

见 [`site.telemetry-ingest`](../site/telemetry-ingest.md)。

## 失败与恢复

| 码 | HTTP | 含义 | 发送方怎么办 |
|---|---|---|---|
| `invalid_report` | 400 | 取值不在清单内或结构不对 | 丢弃这一份，不重发 |
| `payload_too_large` | 413 | 请求体过大 | 丢弃这一份 |
| `rate_limited` | 429 | 来源被限流 | 等 `Retry-After` 秒后用同一个编号重发 |
| 5xx 或连不上 | — | 服务端不可用 | 退避后用同一个编号重发 |

输出 12、13 约束进入写入口处理的请求。声明的请求体远超输出 11 的上限时（例如超过进程的传输层上限），请求可能在进入写入口之前就被拒，得到不带响应体的 413，也不按输出 13 的先后；发送方照 `payload_too_large` 处理。

## 边界与兼容

- 收集清单是公开合同，带中英文的字段说明；应用里的收集项说明与官网的“我们收集什么”由它生成。
- 清单的变更分三种，各自提高所属档的版本：只加取值或改说明；新增字段或改分档表；使用档新增类别。分档表改了算新的版本，不与旧版本的数混在同一个序列里。已有的取值与分档名字的含义在以后的版本里不变：要改含义就换一个新名字。
- 匿名档版本比服务端新的上报按服务端认识的最新版本记入（输出 5）。所以改了分档表、或加了取值的新版本，要先让服务端升级到认识它，再发带这个版本的应用；顺序反了时，用到新名字的上报会被整份拒收，只用到旧名字的记进旧版本的序列：名字的含义不变，所以数不会错，只是新版本的那一段少了这些份。把服务端换回上一个版本时同样如此。
- 匿名档版本 2 起心跳带 `activity`：要先让官方站升级到认识版本 2，再发带它的应用。已知限制：官方站换回不认识版本 2 的版本、或应用先于官方站发布时，旧服务端按它认识的最新版本（1）处理，把 `activity` 当作不认识的字段丢弃，“开着”的心跳因此被记成版本 1 的“有操作”，事后分不开。
- 使用档的新版本也要先让官方站升级到认识它，再发带它的应用。顺序反了时：使用段整段被丢弃（输出 5），匿名档照常记入，那一天的使用统计不会补发；立即事件照服务端认识的最新版本处理，不丢。
- 写入口的路径带 `v1`；不兼容的改动用新的路径，旧路径保留到旧版本的应用不再上报。
- 信任边界：服务端把每个字段都当不可信输入。

## 验收与 Smoke

1. 同一份每日上报发两次：两次都是 200，第二次 `duplicate` 为真，聚合里只算一份。
2. 带一个清单里没有的字段：200，`dropped` 里有它，其余字段被记入。
3. `usageEnabled` 为假却带 `usage`：400。
4. 使用档版本比服务端新：200，`dropped` 里有 `usage`，匿名档字段被记入。

Smoke：合同测试包里对三个写入口各发一份合格上报的用例。

## 实现合同

- 公开入口：`@notnotype/nb-site-telemetry-contract`。包入口交出写入口的路径、请求体上限、成功状态、失败码与状态（`INGEST_PATHS`、`INGEST_MAX_BODY_BYTES`、`INGEST_SUCCESS_STATUS`、`INGEST_ERROR_CODES`、`INGEST_ERROR_STATUS`），响应与失败体的 schema（`DailyResponse`、`EventResponse`、`IngestError`），收集清单的各版本（`ANONYMOUS_MANIFESTS`、`USAGE_MANIFESTS`、`LATEST_ANONYMOUS_MANIFEST`、`LATEST_USAGE_MANIFEST`）与三种上报的 schema（`dailyReportSchema`、`heartbeatReportSchema`、`eventReportSchema`）；`./constants` 子路径只交出路径常量与类型，不带 TypeBox。
- owner 是 `nb-site-telemetry-contract`，只依赖 TypeBox。接收方 `nb-site-telemetry`（[`site.telemetry-ingest`](../site/telemetry-ingest.md)）与发送方 `nbook.telemetry`（[`telemetry.client`](client.md)）都只经它认识协议；发送方的窗口一侧只取 `./constants`。
- 清单的版本号从 1 起连续，每个版本标着相对上一版的变更种类，发布出去的版本是冻住的对象。
- 清单里每个字段与每个枚举取值都带中英文说明，说明表与 schema 的取值逐个对得上。

## 证据

- 批准依据：[本机统计、遥测与反馈](../../proposals/telemetry-stats-feedback.md)、[ADR 0062](../../adr/0062-telemetry-tiers-by-identifiability.md)
- 实现入口：[`packages/nb-site-telemetry-contract/src/index.ts`](../../../packages/nb-site-telemetry-contract/src/index.ts)
- 合同测试：[`packages/nb-site-telemetry-contract/src/manifest.test.ts`](../../../packages/nb-site-telemetry-contract/src/manifest.test.ts)、[`packages/nb-site-telemetry-contract/src/ingest.test.ts`](../../../packages/nb-site-telemetry-contract/src/ingest.test.ts)、[`packages/nb-site-contract-tests/src/telemetry-ingest.test.ts`](../../../packages/nb-site-contract-tests/src/telemetry-ingest.test.ts)、[`packages/nb-site-contract-tests/src/telemetry-dashboard.test.ts`](../../../packages/nb-site-contract-tests/src/telemetry-dashboard.test.ts)、[`packages/neuro-book/src/plugins/telemetry/sender.test.ts`](../../../packages/neuro-book/src/plugins/telemetry/sender.test.ts)
- Smoke：[`packages/nb-site-contract-tests/src/telemetry-ingest.test.ts`](../../../packages/nb-site-contract-tests/src/telemetry-ingest.test.ts)
