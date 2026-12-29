---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: feedback.protocol
owners:
  - nb-site-feedback-contract
---

# 反馈：收件协议

## 目标与非目标

定义 NeuroBook 应用与官方站反馈模块之间的两件事：应用取正在进行的问卷，用户确认后提交不带账号与安装标识的答卷。它是两边共用的合同：应用一侧何时取、怎样邀请与作答见 [`feedback.surveys`](surveys.md)，服务端怎样出题、保存与汇总见 [`site.feedback`](../site/feedback.md)。

不承诺：

- 没有安装标识、账号标识、设备标识；请求不带登录凭据。但不承诺“无法关联”：答卷带着服务端日与用户选择附上的环境，用的人少时，可能与同一天的统计上报、或同一个人交的别的答卷对上；进程日志里有请求到达的时刻（日志至多留 7 天，见 [`site.operations`](../site/operations.md) 输出 8）。
- 取问卷清单不带任何参数：服务端不知道是谁在取，也不替应用挑问卷；邀请谁由应用在本机判断。
- 上报方的真实性无法验证：同一个人交几份、伪造的答卷，只能靠限流与大小上限挡。
- 诊断报告还不在本协议里；以后加进来时走同一个模块的新地址。Agent 报告的问题与用户的反馈见输出 13 到 22：应用一侧见 [`feedback.issue-reports`](issue-reports.md) 与 [`feedback.messages`](messages.md)。

## 术语与参与者

- **问卷**：一份发布出去的题目，见下文的问卷格式。发布之后内容不再变（截止时间除外，见 [`site.feedback`](../site/feedback.md)）。
- **答卷**：用户对一份问卷的作答，加上用户同意附上的环境。
- **答卷编号**：应用为一份答卷生成的随机串，只用于重发去重；不同的答卷用不同的编号。
- **收件地址**：遥测写入口所在的地址（[`telemetry.protocol`](../telemetry/protocol.md)）；本协议的两个地址与遥测的写入口在同一个主机名下。

- **报告**：Agent 记下的一份问题报告；**报告编号**（`reportId`）只用于重发去重，写法同答卷编号。
- **反馈**：用户确认发出的一份文字；**反馈编号**（`messageId`）只用于重发去重，写法同答卷编号。

## 输入与前置条件

两个地址都在收件地址的 `/feedback/v1/` 下，不需要也不接受登录凭据，不回应跨域预检：它们不给网页用。

`GET /feedback/v1/surveys`：不带查询参数（带了的忽略），不带请求体。

`POST /feedback/v1/responses`：请求体是 JSON，至多 64 KiB；`Content-Type` 与 `Content-Encoding` 的要求同 [`telemetry.protocol`](../telemetry/protocol.md) 的输入一节，不符按 `invalid_response` 拒收。

问卷格式（`GET /feedback/v1/surveys` 回应里的每一项）：

| 字段 | 取值 |
|---|---|
| `id` | 1 到 64 个字符，只含小写字母、数字、`-` |
| `title` | 1 到 80 个字符 |
| `intro` | 0 到 1000 个字符的纯文字，可含换行 |
| `closesAt` | 截止时刻，UTC，严格写成 `YYYY-MM-DDTHH:MM:SSZ`（不带小数秒与别的时区写法），例如 `2026-12-31T16:00:00Z` |
| `audience` | 邀请条件，见下表；每一项都可省，省了就不按它筛 |
| `questions` | 1 到 20 道题，见下表；文字题的 `maxLength` 加起来至多 6000 |

`audience`：

| 字段 | 取值 | 应用怎样判断 |
|---|---|---|
| `appVersion` | `{"min": 版本?, "max": 版本?}`，写成 `主.次.修订` 三段（不带预发布与构建后缀），两端都含 | 应用版本去掉预发布与构建后缀之后，按三段数字比较在这个范围里（所以 `0.19.0-canary.3` 当作 `0.19.0`） |
| `os` | `windows`、`macos`、`linux` 的非空列表 | 本机系统是其中之一 |
| `locale` | `zh-CN`、`en-US`、`other` 的非空列表 | 界面语言是其中之一 |
| `channel` | `canary`、`preview`、`stable` 的非空列表 | 发行渠道是其中之一 |
| `minInstallDays` | 0 到 365 的整数 | 安装满这么多天 |

题目（`questions` 的每一项）共有的字段：`id`（1 到 32 个字符，只含小写字母、数字、`_`、`-`，同一份问卷里不重复）、`kind`、`prompt`（1 到 300 个字符）、`required`（布尔）。按 `kind` 另有：

| `kind` | 另有的字段 | 答案的取值 |
|---|---|---|
| `single` 单选 | `options`：2 到 10 项 `{id, label}`，`id` 的规则同题目的 `id`、同一题里不重复，`label` 1 到 100 个字符 | 一个选项的 `id` |
| `multi` 多选 | `options` 同上；`maxChoices`：1 到选项个数的整数 | 1 到 `maxChoices` 个不重复的选项 `id` 组成的数组 |
| `rating` 评分 | `lowLabel`、`highLabel`：各 0 到 30 个字符，标在 1 分与 5 分两端 | 1 到 5 的整数 |
| `text` 文字 | `maxLength`：1 到 2000 的整数 | 1 到 `maxLength` 个字符的字符串；不含 U+0000 到 U+001F 里除换行（U+000A）与制表（U+0009）之外的字符，去掉首尾空白后不能为空 |

列表型的取值（`audience` 的各项、选项）不含重复。一份问卷按紧凑的 UTF-8 JSON 写出时至多 64 KiB，所以清单至多 320 KiB 加外壳。本 Spec 里的字符数都按 Unicode 码点计；所有字符串都要是合格的 Unicode（不含单独的代理码点），不合格按取值不对拒收。

答卷（`POST /feedback/v1/responses` 的请求体）：

| 字段 | 取值 |
|---|---|
| `surveyId` | 问卷的 `id` |
| `responseId` | 22 到 64 个字符的随机串，只含大小写字母、数字、`_`、`-` |
| `answers` | 对象，键是题目的 `id`，值按上表；没答的题不出现；必答的题必须出现 |
| `environment` | 可省；`{"appVersion": 语义化版本号（至多 32 个字符）, "channel": 同上表, "form": desktop、cli 之一, "os": windows、macos、linux、other 之一, "locale": zh-CN、en-US、other 之一}`，五项都要有 |

报告与反馈的两个地址同在 `/feedback/v1/` 下，内容类型、编码与凭据的规则同上；请求体上限：`/feedback/v1/messages` 为 64 KiB，`/feedback/v1/issues` 为 **128 KiB**（装得下写满上限的 `format: 2` 整批）：

`POST /feedback/v1/issues` 的请求体（同时兼容 `format: 1` 与 `format: 2`）：

| 字段 | 取值 |
|---|---|
| `format` | 整数，`1` 或 `2` |
| `reports` | 数组：`format: 1` 为 1 到 16 项，`format: 2` 为 1 到 6 项，每项是一份对应版本的报告 |

一份 `format: 1` 报告（老版本应用，规则完全不变）：

| 字段 | 取值 |
|---|---|
| `reportId` | 写法同 `responseId` |
| `tool` | 1 到 64 个码点 |
| `issue` | 1 到 500 个码点 |
| `profile` | 1 到 64 个字符，只含小写字母、数字、`.`、`_`、`-` |
| `environment` | 同答卷的 `environment`，必填 |

一份 `format: 2` 报告：

| 字段 | 取值 |
|---|---|
| `reportId` | 写法同 `responseId` |
| `tool` | 1 到 64 个码点 |
| `issue` | 1 到 2000 个码点 |
| `category` | 必填枚举：`tool`、`ui`、`cli`、`provider`、`canon`、`plot`、`agent`、`doc`、`other` 之一 |
| `errorCode` | 可省；1 到 64 个码点（如 `write-failed`、`EPERM`） |
| `expected` | 可省；1 到 500 个码点（预期行为） |
| `steps` | 可省；1 到 800 个码点（触发/复现步骤） |
| `recentErrors` | 可省；0 到 5 项的数组，每项为 `{"tool": 1..64 码点, "code": 1..64 码点, "ageSec": 0..86400 的整数}`（严禁参数、路径或正文） |
| `profile` | 1 到 64 个字符，只含小写字母、数字、`.`、`_`、`-` |
| `environment` | 同答卷的 `environment`，必填 |

`POST /feedback/v1/messages` 的请求体：

| 字段 | 取值 |
|---|---|
| `format` | 整数，现在只有 `1` |
| `messageId` | 写法同 `responseId` |
| `category` | `problem`、`suggestion`、`other` 之一 |
| `title` | 1 到 100 个码点 |
| `body` | 1 到 5000 个码点 |
| `contact` | 可省；1 到 200 个码点 |
| `environment` | 可省；同答卷的 `environment` |

码点数按原样算（应用发出前已去掉首尾空白）。

## 输出与可观察行为

1. **取问卷。** `GET /feedback/v1/surveys` 得到 200 与 `{"serverTime": 服务端此刻（同 `closesAt` 的写法）, "surveys": [问卷…]}`：应用用 `serverTime` 与本机时钟的差来判断截止，不只凭本机时钟。清单里是所有已发布、截止时刻还没到、还没收满的问卷，至多 5 份，按发布时间从早到晚。没有时是空数组。响应带 `Cache-Control: no-store`。
2. **记入答卷。** 合格的答卷得到 201 与 `{"duplicate": false}`。
3. **重发去重。** 同一份问卷下同一个 `responseId` 再次到达时不重复记入，得到 200 与 `{"duplicate": true}`；重发的内容与第一次不同时仍按重发处理，记入的是第一次。去重在这份问卷的答卷被删除之前一直有效（[`site.feedback`](../site/feedback.md) 输出 9）。
4. **问卷不在。** `surveyId` 没有对应的已发布问卷（从没有过、还是草稿、已被删除）时回 404 `survey_not_found`。
5. **问卷已结束。** 问卷已关闭或截止时刻已过时回 410 `survey_closed`，答卷不记入；结束之前已经记入的答卷，用同一个编号重发仍得到输出 3 的 200，所以回应丢失后的重发不会把已交上的答卷说成没交上。
6. **问卷收满。** 一份问卷记入的答卷达到上限（[`site.feedback`](../site/feedback.md) 输出 10）后，新的答卷回 409 `survey_full`，不记入；收满的问卷不出现在输出 1 里。管理员放宽上限之后它重新出现。
7. **不合格的答卷。** 结构或取值不合上面的表（多出不认识的字段、答了问卷里没有的题、必答题没答、取值不合题型）时整份拒收，回 400 `invalid_response` 与 `field`：出问题的字段，嵌套的写点分路径（例如 `answers.q3`、`environment.os`）；请求体读不成 JSON 对象、或内容类型与编码不对时为 null。
8. **凭据被忽略。** 带了 Cookie 或 `Authorization` 头的请求照常处理，这些头不被读取、不被记录。
9. **限流。** 同一来源在短时间内请求过多时回 429 与 `Retry-After`（整数秒）；被限流的请求不记入。
10. **过大。** 请求体超过 64 KiB 回 413 `payload_too_large`。这个上限独立于格式：应用按紧凑的 UTF-8 JSON 写答卷（不把字符转义成 `\uXXXX`），按格式作答的答卷这样写出总在上限之内；别的写法可能超出，按 413 处理。
11. **失败的响应体。** 失败的回应是 `{"code": 码}`，`invalid_response` 另带 `field`。
12. **校验的先后。** 一份答卷有几处问题时按下面的顺序判，先遇到的决定回应：内容类型或编码不对（400）；取不到来源地址（503）；被限流（429）；请求体过大（413）；请求体不是 JSON 对象，或 `surveyId`、`responseId` 缺了或不合写法（400）；问卷不在（404）；同一个编号已记入过（200 重发）；问卷已结束（410）；问卷收满（409）；其余字段（400）。每个来源每小时新答卷的额度（[`site.feedback`](../site/feedback.md) 输出 12）在这些都判过、确定要记入时才判，超出回 429、不记入；所以重发已记入的编号与被拒收的答卷不占这个额度。

13. **记入报告。** `POST /feedback/v1/issues` 整批的外壳合格时得到 200 与 `{"results": [{"reportId", "status", "field"?}…], "retryAfter"?: 秒}`，`results` 与 `reports` 一一对应、顺序相同。`status` 是 `recorded`（记入）、`duplicate`（这个编号已记入过，不重复记入；内容不同时仍按重发处理）、`invalid`（这一份不合上表，带 `field`：整批里的路径 `reports.<序号>.<字段>`，例如 `reports.0.tool`，其余写法同输出 7）、`deferred`（这一份合格但这次没记入：每个来源每小时的报告额度用完；`retryAfter` 给出再试前要等的秒数）。一批里有的不合格、有的额度用完时各自标出，其余照常记入。
14. **整批不合格。** 请求体不是 JSON 对象、`format` 不是认识的版本（`1` 或 `2`）、`reports` 不是合格长度的数组（`format: 1` 为 1 到 16 项，`format: 2` 为 1 到 6 项）、或外壳有不认识的字段时，整批回 400 `invalid_batch` 与 `field`。
15. **报告的校验先后。** 内容类型或编码不对（400）；取不到来源地址（503）；请求次数被限流（429）；请求体过大（413）；外壳（输出 14）；收件端已满（输出 22）；然后逐份：字段不合（`invalid`）、编号已记入过（`duplicate`）、每小时额度（`deferred`）、记入。
16. **记入反馈。** 合格的反馈得到 201 与 `{"duplicate": false}`；同一个 `messageId` 再次到达得到 200 与 `{"duplicate": true}`，记入的是第一次。
17. **不合格的反馈。** 字段不合上表时回 400 `invalid_message` 与 `field`：请求体读不成 JSON 对象时 `field` 为 null；`format` 不认识时 `field` 为 `"format"`；其余写出问题的字段名。
    校验的先后：内容类型或编码不对（400）；取不到来源地址（503）；请求次数被限流（429）；请求体过大（413）；字段（400）；编号已记入过（200 重发）；收件端已满（503 `storage_full`）；每小时额度（429）；记入。所以重发已记入的编号总得到重发的 200。
18. **反馈的额度。** 每个来源每小时记入的新反馈有额度（[`site.feedback`](../site/feedback.md)）；超出回 429 `rate_limited` 与 `Retry-After`，不记入。重发已记入的编号与不合格的反馈不占额度。
19. **去重的寿命。** 报告与反馈的编号在那一份被删除之前一直有效；删除之后用同一个编号再交按新的处理。
20. **凭据与来源地址。** 同输出 8；不保存来源地址（[`site.feedback`](../site/feedback.md)）。
21. **失败的响应体。** 同输出 11；`invalid_batch`、`invalid_message` 另带 `field`。
22. **收件端已满。** 报告或反馈那张表达到份数或字节上限时，`issues` 整批、`messages` 那一份回 503 `storage_full` 与 `Retry-After: 3600`，不记入。一批报告记入到一半越过上限时，这一批照常记完（上限可以被一批超出至多 16 份）。限流的 `Retry-After` 是到这个来源的时间窗结束还要等的秒数。
23. **装得下。** `format: 1` 下 16 份按上表上限的报告（简述 500 个码点）按紧凑 UTF-8 JSON 写出在 64 KiB 之内；`format: 2` 下 6 份按上表上限的报告（简述 2000、预期 500、步骤 800、错误码 64 与 5 条近期失败记录）即使全部取最坏 3 字节汉字（约 76 KiB）或 4 字节码点（约 100 KiB），按紧凑 UTF-8 JSON 写出仍在 128 KiB 之内；应用保证发出的各字段不超过对应码点上限（[`feedback.issue-reports`](issue-reports.md) 输出 5）。

## 状态与转换

无会话、无握手；每个请求独立。

时序与寿命：

- 应用在收到 201 或 `duplicate` 为真的 200 之前不能认为答卷已被记入；没有收到回应时用同一个 `responseId` 重发是安全的。
- 取到的问卷在它的截止时刻之前可以作答；问卷也可能被提前关闭，那时提交得到 410。应用拿着的问卷清单可能比服务端旧，以提交时的回应为准。
- 发布之后问卷的题目与选项不变，所以按取到的那一份作答、在它结束之前提交，题目总对得上。

## 副作用与数据

见 [`site.feedback`](../site/feedback.md)。

## 失败与恢复

| 码 | HTTP | 含义 | 应用怎么办 |
|---|---|---|---|
| `invalid_response` | 400 | 答卷的结构或取值不对 | 丢弃这份答卷，不重发 |
| `survey_not_found` | 404 | 没有这份已发布的问卷 | 丢弃答卷，按问卷已结束处理（不再列出） |
| `survey_full` | 409 | 问卷收满 | 丢弃答卷；问卷不算结束，下一次取清单时以清单为准 |
| `survey_closed` | 410 | 问卷已结束 | 丢弃答卷，按问卷已结束处理 |
| `payload_too_large` | 413 | 请求体过大 | 丢弃这份答卷；报告同 `invalid_batch`（拆成每批一份再发） |
| `rate_limited` | 429 | 来源被限流 | 等 `Retry-After` 秒后用同一个编号重发 |
| `unavailable` | 503 | 反馈模块的库不可写，或取不到来源地址 | 退避后用同一个编号重发 |
| `invalid_batch` | 400 | 报告整批的外壳不对（输出 14） | `field` 是 `format` 时退避重发；其余拆成每批一份再发，单发仍被拒的标被拒（[`feedback.issue-reports`](issue-reports.md) 输出 12） |
| `invalid_message` | 400 | 反馈的字段不对 | 回到草稿，不重发（[`feedback.messages`](messages.md) 输出 11） |
| `storage_full` | 503 | 收件端已满（输出 22） | 等 `Retry-After` 秒后用同一个编号重发 |
| 其余 5xx、连不上、不认识的码或读不出的响应体（包括没有 `code` 的 404） | — | 服务端不可用，或地址配错、服务端换回了没有反馈模块的版本 | 退避后用同一个编号重发 |

应用按响应体里的 `code` 与 HTTP 状态一起判：两者都对得上这张表才按那一行处理，对不上的（例如路由没人接时没有 `code` 的 404，或码与状态不一致）按最后一行处理。

`GET /feedback/v1/surveys` 失败时应用保留上一次取到的清单（[`feedback.surveys`](surveys.md)）。

## 边界与兼容

- 地址带 `v1`；不兼容的改动用新的路径，旧路径保留到旧版本的应用不再使用。
- 以后要加题型、邀请条件或问卷字段时：应用遇到不认识的 `kind` 或 `audience` 里不认识的条件，跳过整份问卷（不邀请、不列出）；问卷与题目里别的不认识的字段忽略。所以服务端可以先发带新题型的问卷，旧应用只是看不到它。清单与回执的外壳里不认识的字段同样忽略，服务端可以往里加字段。
- 忽略不认识的字段只对不影响答案合格与否的字段成立：凡是会改变答案合格条件的变化（例如多选加最少选几项、文字加最少字数）都用新的 `kind`，不往已有题型上加字段。
- 已知的邀请条件里出现不认识的取值（例如 `locale` 里有 `ja-JP`）时，这个取值当作不匹配；一份问卷有任何字段不合本格式（取值越界、缺字段）时只跳过这一份，清单里别的问卷照常。
- 答卷一侧不放宽：服务端只收它认识的字段。所以给答卷加字段时先让服务端升级到认识它，再发带这个字段的应用；顺序反了、或服务端换回上一个版本时，带新字段的答卷被整份拒收，应用按 `invalid_response` 丢弃。
- 信任边界：服务端把答卷的每个字段都当不可信输入；应用把问卷的文字当纯文字显示，不当作 Markdown 或 HTML。

## 验收与 Smoke

1. 发布一份问卷后能取到它；交一份答卷后关闭问卷：取不到它，用已记入的编号重发得到重发的 200，用新编号提交得到 410。
2. 份数上限设为 1：交一份后问卷从清单里消失，新编号得到 409；放宽上限后它回到清单里。
3. 报告：一批三份，一份 `issue` 为空、一份已记入过、一份新的：回 200，三项依次是 `invalid`、`duplicate`、`recorded`；报告额度设为 1 时再交两份新的，第一份 `recorded`、第二份 `deferred` 并带 `retryAfter`。
4. 反馈：交一份得到 201；回执丢失后重发得到 `duplicate` 为真的 200；报告表的份数上限设为当前份数时，交一批新报告得到 503 `storage_full`，反馈照常记入。

Smoke：合同测试包里取问卷与提交一份答卷的用例。

## 实现合同

- **公开入口**：合同包 `@notnotype/nb-site-feedback-contract`。主入口给服务端与测试：两个地址的回应与失败体的 schema、管理接口的请求与回应；`./constants` 给两边的界面：地址常量、失败码、各项上限，以及校验规则 `surveyIssues`、`responseIssues`（问卷与答卷合不合格只由这两个函数判）。
- **owner 与依赖方向**：合同包运行时只依赖 TypeBox；反馈模块、官方站入口、合同测试与应用的问卷插件依赖它；官方站前端与应用的窗口只从 `./constants` 取。
- **关键不变量**：
  - 服务端收答卷与应用提交前核对用的是同一个 `responseIssues`，发布前与应用取清单时判问卷用同一个 `surveyIssues`（`rules.test.ts`、`feedback-ingest.test.ts`、`sender.test.ts`）。
  - 服务端的回应体严格按 schema 写出（合同测试核对）；应用读回应时只取认识的字段，外壳里多出的忽略（`fetcher.test.ts`、`sender.test.ts`）。
  - 明确的结果要状态码与 `code` 都对得上失败表；对不上的一律按结果不明重发（`sender.test.ts`）。
  - 报告与反馈的字段规则只有 `message-rules.ts` 的 `reportIssues`、`messageIssues` 一份：服务端收件与应用发送前核对用同一个函数，错误的字段路径写成 `reports.<序号>.<字段>`（`message-rules.test.ts`、`feedback-issues.test.ts`、`feedback-messages.test.ts`）。

## 证据

- 实现入口：[`message-rules.ts`](../../../packages/nb-site-feedback-contract/src/message-rules.ts)、[`inbox.ts`](../../../packages/nb-site-feedback/src/inbox.ts)、[`index.ts`](../../../packages/nb-site-feedback-contract/src/index.ts)、[`constants.ts`](../../../packages/nb-site-feedback-contract/src/constants.ts)、[`ingest.ts`](../../../packages/nb-site-feedback/src/ingest.ts)
- 合同测试：[`feedback-issues.test.ts`](../../../packages/nb-site-contract-tests/src/feedback-issues.test.ts)、[`feedback-messages.test.ts`](../../../packages/nb-site-contract-tests/src/feedback-messages.test.ts)、[`message-rules.test.ts`](../../../packages/nb-site-feedback-contract/src/message-rules.test.ts)、[`feedback-ingest.test.ts`](../../../packages/nb-site-contract-tests/src/feedback-ingest.test.ts)、[`rules.test.ts`](../../../packages/nb-site-feedback-contract/src/rules.test.ts)、[`contract.test.ts`](../../../packages/nb-site-feedback-contract/src/contract.test.ts)、[`sender.test.ts`](../../../packages/neuro-book/src/plugins/feedback/sender.test.ts)、[`fetcher.test.ts`](../../../packages/neuro-book/src/plugins/feedback/fetcher.test.ts)
- Smoke：[`plugin.test.ts`](../../../packages/neuro-book/src/plugins/feedback/plugin.test.ts) 的验收 1（应用对着真实反馈模块取清单、交答卷、重发去重）
- 批准依据：[本机统计、遥测与反馈](../../proposals/telemetry-stats-feedback.md)（决策记录 2026-11-24“调查问卷的初步设想”）；开发者 2026-11-30 在会话里同意问卷的七条推荐（[w00053 t04](../../../.agents/works/w00053-telemetry-feedback-stats/tasks/t04-surveys/README.md)）
