---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: site.feedback
owners:
  - nb-site-feedback
---

# 官方站：反馈模块

## 目标与非目标

官方站的反馈模块给两种人用：给管理员出题、发布与关闭问卷、看汇总与逐份答卷；给 NeuroBook 应用按 [`feedback.protocol`](../feedback/protocol.md) 取问卷、交答卷。它是官方站的第三个模块，与账号、统计并列（[`site.operations`](operations.md)）。诊断报告以后也收进这个模块。它还收 Agent 报告的问题与用户的反馈，给管理员看与删除（输出 19 到 25）。

不承诺：

- 数的是答卷份数，不是人数。不承诺“无法关联”，理由见 [`feedback.protocol`](../feedback/protocol.md) 的不承诺。
- 挡不住伪造的答卷与一人多交：只有限流、大小上限与每份问卷的份数上限。结果只作参考；刷进来的答卷由管理员逐份删除。
- 不保存来源地址；答卷只记到服务端日，库里不存到达的时刻与先后。进程日志按 [`site.operations`](operations.md) 输出 8 每个请求一行、带时刻，所以日志留着的那几天里，答卷到达的大致时刻可以从日志推出来。
- 逐份答卷在问卷结束满保留天数后删除，不可恢复；汇总长期保留。
- 管理操作不写审计记录（[`site.admin`](admin.md) 的审计在账号模块里）；以后要写时另加。
- 管理员身份在每个请求执行之前问一次（经账号模块，见输入一节）；问过之后、写入之前身份被撤销的，这一次操作照常生效：两个库做不到同一个事务。
- 用户认不出、也取不回自己交的那一份：答卷不带能证明“是我交的”的东西，所以不能按用户的请求找出并删除他的那一份；管理员可以按内容删除。
- 每晚的备份不带逐份答卷与答卷编号（同统计模块的原始上报），只带问卷与汇总（planned：另带报告与反馈，见副作用与数据）。所以用备份恢复之后逐份答卷没有了、恢复之前记入过的答卷再重发会被当作新的一份；备份之后做过的删除、关闭、改截止会被撤销，已删除的问卷会回来，要人工再处理一次。
- 管理接口与统计看板一样只认“问身份”给出的角色，不另查条款同意（[`site.accounts`](accounts.md) 输出 10 的同意门槛只管账号模块的接口）。
- 不做按答案跳题、不做多语言的同一份问卷：要给两种语言的用户发，就出两份、各按 `audience.locale` 筛。
- 问卷答卷与用户反馈不做导出；Agent 报告的管理端支持按当前筛选条件导出（受单次导出上限限制，见接口表与输出 24）。

## 术语与参与者

- **问卷**、**答卷**、**答卷编号**：见 [`feedback.protocol`](../feedback/protocol.md)。
- **草稿**、**已发布**、**已关闭**：问卷的三种状态，见“状态与转换”。
- **结束时刻**：问卷被关闭的时刻与它的截止时刻中较早的那个；还没关闭、也没过截止时刻的问卷没有结束时刻。
- **汇总**：每道题的计数：单选与多选是每个选项被选的次数，评分是 1 到 5 各几次；每道题另有作答的份数（多选一份可以选几项、选答题可以不答，所以不能从选项的次数推出；文字题只有这一个数）；另有整份问卷的答卷份数。
- **管理员**：同 [`site.admin`](admin.md)。

## 输入与前置条件

- 应用用的两个地址见 [`feedback.protocol`](../feedback/protocol.md)，在收件地址（遥测写入口的主机名）下。
- 发布第一份问卷之前，官方站的隐私政策要先写明问卷收什么、留多久（“主动反馈与问卷”一节）；这是部署前置，由部署的人负责。
- 管理接口在站点地址的 `/api/feedback/v1/admin/` 下，请求与响应是 JSON，请求体至多 128 KiB（超过时回 `validation_failed`，`fields` 为空）；成功与失败的响应形状、分页参数与 `anchor` 同 [`site.admin`](admin.md)。响应都带 `Cache-Control: no-store`。要求管理员身份：身份由账号模块的“问身份”端点（[`site.accounts`](accounts.md) 输出 7）判定。改状态的请求要带与站点地址相同的来源头，规则同 [`site.accounts`](accounts.md) 的输入一节，不符回 `forbidden_origin`。

| 接口 | 作用 |
|---|---|
| `GET surveys` | 分页列出全部问卷：`id`、标题、状态、创建与发布时间、截止与结束时刻、答卷份数与上限；按创建时间倒序。分页参数、`anchor` 与响应形状同 [`site.admin`](admin.md)，另带 `counts.publishedActive`：已发布且没结束的份数 |
| `POST surveys` | 新建一份草稿，请求体是问卷格式里除 `id` 之外的字段，可以不带（得到一份空草稿），回新问卷的 `id` |
| `GET surveys/:id` | 一份问卷：问卷格式的全部字段、状态、几个时间、答卷份数与上限、`revision`（草稿每改一次加一）、`publishedActive`（同上）、`responsesDeletedAt`（逐份答卷按输出 9 删除的时刻，没删时为 null）、`responsesRetainUntil`（问卷已结束、答卷还没删时，按结束时刻与保留天数算出的删除时刻，否则为 null） |
| `PUT surveys/:id` | 整份替换草稿的内容（字段同 `POST surveys`，另带读到的 `revision`），回新的 `revision` |
| `POST surveys/:id/publish` | 发布草稿，请求体带读到的 `revision` |
| `PATCH surveys/:id` | 改已发布问卷的截止时刻或答卷上限，请求体 `{"closesAt": 时刻?, "maxResponses": 整数?}` |
| `POST surveys/:id/close` | 关闭已发布的问卷 |
| `DELETE surveys/:id` | 删除问卷，连同它的答卷与汇总 |
| `GET surveys/:id/results` | 汇总 |
| `GET surveys/:id/responses` | 分页列出逐份答卷：答卷编号、服务端日、每题的答案、附上的环境；参数 `page`、`pageSize`（1 到 100）、`anchor` |
| `DELETE surveys/:id/responses/:responseId` | 删除一份答卷 |
| `GET reports` | 分页列出报告：报告编号、服务端日、工具、简述、Profile、环境，以及 `format`（`1` 或 `2`）与 `format: 2` 诊断字段（`category`、`errorCode`、`expected`、`steps`、`recentErrors`；老记录或未填项为 `null`）；参数 `tool`（精确匹配）、`category`（精确匹配，9 项枚举之一）、`appVersion`（精确匹配）、`from`、`to`（服务端日，含两端）、`page`、`pageSize`（1 到 100）、`anchor`；按服务端日倒序、同一天按报告编号排 |
| `GET reports/summary` | 参数同上（不分页）：按工具汇总的份数，按份数倒序，至多 200 个工具（超出的截断；工具名由上报方任选，不设上限会让响应与管理页没有界） |
| `GET reports/export` | 参数同上（不分页）：按当前筛选导出报告（按服务端日倒序、同一天按报告编号排，单次至多 5000 份），回 `items`、`total`、`truncated` 与 `limit` |
| `DELETE reports/:reportId` | 删除一份报告 |
| `POST reports/delete` | 按请求体里的筛选（同 `GET reports` 的 `tool`、`category`、`appVersion`、`from`、`to`，至少给一项）删除，回删掉的份数 |
| `GET messages` | 分页列出反馈：反馈编号、服务端日、类别、标题、正文、联系方式、环境、已读；参数 `category`、`from`、`to`、`contact`（包含这段文字，不分大小写）、`unread`（只列未读）、分页同上 |
| `PATCH messages/:messageId` | 改已读，请求体 `{"read": 布尔}` |
| `DELETE messages/:messageId` | 删除一份反馈 |
| `GET usage` | 报告与反馈两张表各自的份数与字节数、上限 |

- 问卷的字段规则同 [`feedback.protocol`](../feedback/protocol.md) 的问卷格式；`id` 由服务端随机生成，一经分配永不再分配给别的问卷（删除之后也不）。草稿可以没有截止时刻；发布时必须有，且不晚于发布时刻之后 90 天。每份问卷有自己的答卷上限，新建时取下面配置的缺省值。草稿只按上界与写法校验：长度、个数与取值的上界、id 与选项不重复、文字上限合计、紧凑写出至多 64 KiB 照问卷格式；必填与下限不查（标题、题干、选项文字可以是空的，单选可以少于 2 个选项，题目可以是 0 道，可以没有截止时刻）。发布时按问卷格式完整校验，回 `validation_failed` 时带全部出问题的字段。
- 配置（不合格时的问题词见 [`site.operations`](operations.md)）：

| 配置 | 变量 | 缺省 | 含义 |
|---|---|---|---|
| 答卷保留天数 | `NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS` | 180 | 问卷结束后逐份答卷再留几天，7 到 180 的整数（不少于应用重发待发答卷的 7 天） |
| 取问卷的额度 | `NB_SITE_FEEDBACK_RATE_LIMIT` | 120 | 每个来源每 10 分钟取问卷的次数，1 到 1000000 的整数 |
| 交答卷的额度 | `NB_SITE_FEEDBACK_POST_LIMIT` | 30 | 每个来源每 10 分钟交答卷的请求数（含重发），1 到 1000000 的整数 |
| 提交额度 | `NB_SITE_FEEDBACK_SUBMIT_LIMIT` | 10 | 每个来源每小时记入的新答卷份数，1 到 1000000 的整数 |
| 答卷上限的缺省值 | `NB_SITE_FEEDBACK_MAX_RESPONSES` | 5000 | 新建问卷时的答卷上限，1 到 100000 的整数 |
| 报告额度 | `NB_SITE_FEEDBACK_ISSUE_LIMIT` | 60 | 每个来源每小时记入的新报告份数，1 到 1000000 的整数 |
| 交报告的请求额度 | `NB_SITE_FEEDBACK_ISSUE_POST_LIMIT` | 30 | 每个来源每 10 分钟交报告的请求数（含重发），1 到 1000000 的整数 |
| 反馈额度 | `NB_SITE_FEEDBACK_MESSAGE_LIMIT` | 5 | 每个来源每小时记入的新反馈份数，1 到 1000000 的整数 |
| 交反馈的请求额度 | `NB_SITE_FEEDBACK_MESSAGE_POST_LIMIT` | 30 | 每个来源每 10 分钟交反馈的请求数（含重发），1 到 1000000 的整数 |
| 报告表上限 | `NB_SITE_FEEDBACK_ISSUE_MAX_ROWS`、`NB_SITE_FEEDBACK_ISSUE_MAX_MIB` | 100000、200 | 报告的份数与字节数（MiB）上限，先到哪个算哪个；1 到 10000000、1 到 100000 的整数 |
| 反馈表上限 | `NB_SITE_FEEDBACK_MESSAGE_MAX_ROWS`、`NB_SITE_FEEDBACK_MESSAGE_MAX_MIB` | 20000、100 | 反馈的份数与字节数（MiB）上限，同上 |

- 定时任务（名字给 [`site.operations`](operations.md) 输出 11 的测试控制入口用）：`purge` 每 10 分钟跑一次，服务启动后立即先跑一次。
- 部署前置同 [`site.telemetry-ingest`](telemetry-ingest.md)：收件地址所在的反向代理不记访问日志，错误日志不带客户端地址或在 3 天内轮转。

## 输出与可观察行为

1. **权限。** 管理接口：“问身份”回匿名时得 `unauthenticated`；不是管理员得 `forbidden`；账号模块不可用时得 `unavailable`，不当作匿名放行。改状态的操作在生效的那一刻再确认一次身份（同 [`site.admin`](admin.md) 输出 1）。
2. **发布。** 只有草稿能发布；发布时按问卷格式完整校验（至少 1 道题、有截止时刻、截止时刻晚于此刻且不晚于此刻之后 90 天），不合格回 `validation_failed` 与出问题的字段。已发布且没结束的问卷已有 5 份时回 `too_many_published`。发布之后应用立即能取到它。
3. **发布后不改内容。** 已发布与已关闭的问卷，`PUT` 回 `not_draft`；已发布的只能用 `PATCH` 改截止时刻（晚于此刻、不晚于发布时刻之后 90 天）与答卷上限（不小于已记入的份数），已关闭的不能改。
4. **关闭。** 关闭已发布的问卷之后，应用取不到它，新的答卷得到 410；已关闭的不能重新发布。关闭草稿回 `not_published`。截止时刻一到，问卷照关闭处理（不必有人点关闭），列表里的状态显示为已关闭。
5. **删除。** 任何状态的问卷都能删除。删除之后它的定义、逐份答卷与汇总都查不到；应用再交它的答卷得到 404。删除后的内容不留在库文件里；有别的读者拿着删除之前的快照时，至迟在它放开之后的下一次 `purge` 结束时不留（同 [`site.telemetry-ingest`](telemetry-ingest.md) 输出 3）。
6. **记入答卷。** 按 [`feedback.protocol`](../feedback/protocol.md) 的输出 2 到 12 回应。记入的是问卷 `id`、答卷编号、服务端日、每题的答案与附上的环境；不记时刻、来源地址与请求头。
7. **汇总。** `GET surveys/:id/results` 给出汇总，每道题按它在问卷里的顺序；文字题只给条数，内容在逐份答卷里看。汇总随每份答卷的记入立即更新。
8. **逐份答卷。** `GET surveys/:id/responses` 按服务端日倒序、同一天里按答卷编号排序列出（不按到达的先后）；文字照原样返回，由管理面板当作纯文字显示。翻页的 `anchor` 是基准那一刻的服务端日，页码越界的规则同 [`site.admin`](admin.md) 输出 10：带着 `anchor` 的请求不看基准日之后记入的答卷；基准日当天后到的答卷按编号排进去，可能让后面的页多出或重复一份（库里不存到达的先后，见不承诺）。
9. **答卷的寿命。** 逐份答卷在问卷的结束时刻之后满保留天数被删除，答卷编号随之删除；删除之前的汇总不变，之后 `GET surveys/:id/results` 照旧给出，`GET surveys/:id/responses` 得到空列表并标明已删除。删除至迟在到期后的下一次 `purge` 结束时完成，删除后的内容不留在库文件里。
10. **份数上限。** 一份问卷记入的答卷达到它的上限后，新的答卷得到 409 `survey_full`，应用取清单时不再给出它；重发已记入的编号照常得到重发的 200。管理员放宽上限或删除答卷之后，份数低于上限时它重新出现在清单里。
11. **不留来源地址。** 进程的日志、答卷、汇总、错误信息里都没有来源地址与转发头；限流用的来源地址只在内存里，时间窗过去之后至迟在下一次 `purge` 时清掉。
12. **限流。** 每个来源每 10 分钟至多取 120 次问卷、交 30 次答卷（两者分开算，额度可配，与统计模块的额度各算各的）；另外每个来源每小时至多记入 10 份新答卷（重发已记入的编号不算）。超出任一额度的请求回 429，不记入。时间窗、IPv6 的合并与来源过多时的处理同 [`site.telemetry-ingest`](telemetry-ingest.md) 输出 9。内容类型或编码不对的请求不占额度。
13. **与别的模块隔离的降级。** 反馈模块的库不可写（包括磁盘写满）时，交答卷回 503 `unavailable`，管理接口里改状态的请求回 `unavailable`；只读的请求（取问卷、管理接口的查询）照常回应，库被别的进程占着写时也读得到。账号与统计模块不受影响。库被别的进程占着写时立即回 503，不等锁。
14. **删除一份答卷。** 删除之后这份答卷查不到，汇总（含整份问卷的份数）减去它，所以收满的问卷低于上限后重新出现在清单里（输出 10），答卷编号随之删除（用同一个编号再交按新的答卷处理）；删除后的内容不留在库文件里。答卷已按输出 9 删除时回 `not_found`。
15. **草稿的版本。** `PUT` 与发布带的 `revision` 不是这份草稿现在的版本时回 409 `stale_revision`，不改动：免得在旧页面上发布别人刚改过的题目。
16. **管理面板：问卷列表**。管理面板多一页“问卷”，用管理面板的通用表格；工具条写“已发布 n / 5”（`publishedActive`）与主操作“新建问卷”（新建一份空草稿后进出题页）。点草稿进出题页，点已发布、已关闭的进结果页。
17. **管理面板：出题**。只给草稿：左边编辑，右边是它在应用作答对话框里的样子，随编辑实时变、不可操作。自动保存：同一时刻只有一个保存在途，期间的改动合进下一次，用上一次回应的 `revision`；保存状态、发布前没合规则的项、`stale_revision` 写在页头同一格里，不推动编辑区。`stale_revision` 之后不再自动保存、不能发布，内容仍能选中复制，“重新读出”取回服务端那一份。发布先等在途的保存完成，再按问卷格式完整校验，出错的字段在各自控件下预留的那一行写原因；已发布且没结束的已有 5 份时“发布”不可用并写原因。发布成功后转到结果页。问卷与答卷里的文字一律当纯文字显示。
18. **管理面板：结果**。先是份数与上限、截止或结束、逐份答卷留到哪天（或已删除），再是每道题的汇总（单选、多选、评分画同一种颜色的分布条，分母是这道题作答的份数，评分另给均分；文字题只给作答份数），逐份答卷默认收起，展开时才取第一页。删除单份、关闭、删除问卷都要确认，成功后重取份数与汇总。

19. **记入报告与反馈。** 按 [`feedback.protocol`](../feedback/protocol.md) 输出 13 到 22 记入，额度见配置；只记服务端日，不记到达的时刻与来源地址。
20. **不自动删除。** 报告与反馈不按时间删除，`purge` 不删它们；只有管理员经管理接口删除。删除后的内容不留在库文件里（同输出 14 的做法），编号随之删除。
21. **上限。** 一张表的份数或字节数达到上限时，新的报告或反馈得到 `storage_full`，不删旧的；删除之后低于上限即恢复收件。
22. **批量删除。** `POST reports/delete` 没有筛选项时回 `validation_failed`，不删；删除分块进行（每块 5000 份一个事务，块与块之间让出，不长时间占住写库），回实际删掉的份数（可能与之前查到的 `total` 不同：其间有新记入或删除；块之间新记入且符合筛选的一并删掉）；中途进程停下时已提交的块不回滚，用量与剩下的报告始终对得上，再删一次即可删完。
    `GET reports`、`GET messages` 的分页、`anchor` 与越界同逐份答卷（输出 8）：`anchor` 是基准那一刻的服务端日，`total` 是符合筛选、不晚于基准日的份数。
23. **已读。** 反馈的已读是这份反馈的状态，所有管理员看到同一个。
24. **管理面板：Agent 的报告。** 管理面板多一页“Agent 的报告”：上方是按工具汇总的份数与两张表的用量，下方是通用表格；筛选提供问题类别下拉、工具与应用版本输入框、服务端日范围；列表行兼容 `format: 1` 与 `format: 2`（展示类别与错误码线索，老记录留空或标横线）；点一份（或键盘聚焦简述回车）打开只读详情框看简述全文与完整元信息（报告编号、服务端日、格式版本、问题类别、工具、错误码、Profile、环境，以及存在时的复现步骤、预期行为与近期失败工具清单），可复制 Markdown 摘要、复制原始 JSON 或删除；工具条支持按当前筛选条件（含 `category`）经 `GET reports/export` 导出全部命中报告为 Markdown 或 JSON（均含 `format: 2` 结构化字段，空列表时禁用，超出单次导出上限时在界面提示缩小筛选范围）；“删除符合筛选的报告”只在有筛选时可用，确认时写明大约会删几份（`GET reports` 的 `total`），删完显示实际删掉的份数。文字一律当纯文字显示。
25. **管理面板：用户反馈。** 管理面板多一页“用户反馈”：通用表格，按类别、日期、未读筛，按联系方式搜；点一份看全文、自动标已读，能改回未读、能删除。文字一律当纯文字显示。

## 状态与转换

| 状态 | 进入 | 离开 |
|---|---|---|
| 草稿 | `POST surveys` | 发布 → 已发布；删除 |
| 已发布 | 发布 | 关闭或截止时刻到 → 已关闭；删除 |
| 已关闭 | 关闭、截止时刻到 | 删除 |

答卷：记入 → 保留（问卷结束前与结束后保留天数内）→ 删除。汇总从问卷删除之前一直在。

时序与寿命：

- 发布、关闭、改截止时刻与上限、删除在回应之后立即反映在应用取到的清单与提交的回应里。
- 同一份问卷上并发的两个管理操作按生效先后（各自在写入前再问一次身份，之后在同一个库事务里判状态并写入）：先到的关闭之后，后到的 `PATCH` 回 `not_published`；先到的删除之后，后到的任何操作回 `not_found`。
- 一份答卷的记入与汇总的更新在同一次写入里：不存在“答卷记入了、汇总没加上”的情况。份数上限按这次写入时的份数判，并发的提交不会让份数超过上限。
- 重启服务不丢问卷、答卷、汇总；去重在重启后仍然有效。

## 副作用与数据

- 数据目录里多一个库文件与它的锁（[`site.operations`](operations.md) 的布局，planned）：问卷、答卷、汇总都在里面。
- 每晚的备份带着这个库的问卷与汇总，备份时去掉逐份答卷与答卷编号（同 [`site.telemetry-ingest`](telemetry-ingest.md) 对原始上报的做法），所以备份里没有答卷的文字。
- 报告与反馈随库进每晚的备份，按备份的轮换（[`site.operations`](operations.md) 的“备份保留份数”）在删除后再做满那么多次备份之后从备份里消失（每晚一次、缺省 7 份时约 7 天）。从备份恢复之后，恢复点之后记入的报告与反馈没有了、做过的删除被撤销，要人工再删一次。
- 库里不存来源地址、Cookie、请求头、答卷到达的时刻。
- 输出 5、9、14 的删除都按同一个口径算“不留在库文件里”：删除那一刻之后的下一次 `purge` 结束时，主库与日志文件里都没有被删的内容；有别的读者拿着删除之前的快照时，至迟在它放开之后的下一次 `purge` 结束时。

## 失败与恢复

| 码 | HTTP | 含义 | 管理面板怎么办 |
|---|---|---|---|
| `unauthenticated` | 401 | 没有登录 | 去登录 |
| `forbidden` | 403 | 不是管理员 | 无 |
| `forbidden_origin` | 403 | 来源头不对 | 从站点页面发起 |
| `not_found` | 404 | 没有这份问卷 | 刷新列表 |
| `validation_failed` | 400 | 问卷内容或参数不合规则；另带 `fields`（出问题的字段，同 [`site.admin`](admin.md) 的失败表） | 按 `fields` 改正对应的字段 |
| `not_draft` | 409 | 已发布或已关闭的问卷不能整份替换 | 关闭后新建一份 |
| `not_published` | 409 | 不是已发布的问卷，不能关闭或改截止时刻 | 无 |
| `stale_revision` | 409 | 草稿在读到之后被改过 | 重新读出草稿，看过再改或发布 |
| `too_many_published` | 409 | 已发布且没结束的问卷已有 5 份 | 先关闭一份 |
| `unavailable` | 503 | 反馈模块的库不可写，或账号模块不可用 | 稍后重试 |

应用用的两个地址的码见 [`feedback.protocol`](../feedback/protocol.md)。

## 边界与兼容

- 对外的是 [`feedback.protocol`](../feedback/protocol.md) 的两个地址与上面的管理接口；库的存放形状不是公开合同。
- 保留天数只能在 7 到 180 之间：多于 180 天要先改隐私政策。改小之后超出的答卷在下一次 `purge` 时删除。
- 能换回去的版本都带着 `purge` 任务与备份时的清空：从第一个带反馈模块的版本起就有，以后的版本不能去掉；部署过带反馈模块的版本之后，不再换回没有反馈模块的版本（那样的版本不删到期的答卷）。
- 管理面板把问卷与答卷里的文字一律当纯文字显示；它们来自不可信的提交方。

## 验收与 Smoke

1. 新建草稿、发布、应用取到、交两份答卷（一份带环境、一份不带）、关闭：汇总与逐份答卷都对得上，关闭后再交得到 410。
2. 关闭问卷，把服务的时钟拨到保留天数之后并触发 `purge`：逐份答卷查不到，汇总不变；同一个编号再交得到 410。
3. 同一来源在一小时里交第 11 份新答卷得到 429；管理员删掉其中几份后，汇总随之减少。
4. 触发限流、交一份过大的答卷、交一份不合格的答卷之后检查进程的输出：没有来源地址。
5. 让反馈模块的库不可写：交答卷回 503、取问卷照常，账号的登录与统计的写入口正常。
6. 两个来源同时交最后一个名额：只有一份记入，另一份得到 409；记入的那一份回执丢失后重发，得到重发的 200。

7. 报告与反馈：交一批报告与一份反馈，管理接口按工具筛到报告、汇总份数对得上，按联系方式搜到反馈；把时钟拨到一年后触发 `purge`：都还在；按工具批量删除报告后 `GET usage` 的份数随之减少；不带筛选的批量删除得到 `validation_failed`。
8. 报告表的份数上限设为当前份数：新报告得到 `storage_full`，删掉一份后恢复记入；做一次备份，备份里有报告与反馈。

Smoke：合同测试包里出题、发布、取到、提交、看汇总的用例。

## 实现合同

- **公开入口**：模块包 `@notnotype/nb-site-feedback` 的 `createFeedbackModule`（两个 mount：站点地址上的管理接口与写入口主机上的两个应用地址）、`feedbackMigrations`、`parseFeedbackConfig`、`prepareFeedbackBackupCopy`，由官方站入口 `nb-site-server` 的 `src/modules.ts` 装配；管理面板在 `nb-site-web` 的问卷三页（路由 `admin-surveys`、`admin-survey-edit`、`admin-survey`）。
- **owner 与依赖方向**：模块包依赖自己的合同包与限流包 `@notnotype/nb-site-rate-limit`，身份经入口交入的“问身份”转接（账号模块输出 7），不直接依赖账号模块；入口依赖它；前端只经 HTTP 与合同包的 `./constants`。
- **关键不变量**：
  - 记入一份答卷在一个库事务里按固定先后判（不在、重复、已结束、已收满、不合格、每小时额度）再写，汇总在同一个事务里加（`store.test.ts`、`feedback-ingest.test.ts`）。
  - 库、日志与错误里不留来源地址；限流的来源只在内存里（`feedback-ingest.test.ts`）。
  - 备份去掉逐份答卷与答卷编号（`operations.test.ts`）。
  - 改状态的管理操作在写入前再问一次身份；账号模块不可用时回 `unavailable`，不当作匿名（`admin.test.ts`）。
  - 报告与反馈的记入同样在一个库事务里按固定先后判再写；批量删除报告分块进行（每块 5000 份一个事务，块间让出），汇总至多列 200 个工具，按筛选导出单次至多返回 5000 份并标明截断（`inbox.test.ts`、`admin.test.ts`、`feedback-admin.test.ts`）。

## 证据

- 实现入口：[`inbox.ts`](../../../packages/nb-site-feedback/src/inbox.ts)、[`index.ts`](../../../packages/nb-site-feedback/src/index.ts)、[`admin.ts`](../../../packages/nb-site-feedback/src/admin.ts)、[`ingest.ts`](../../../packages/nb-site-feedback/src/ingest.ts)、[`store.ts`](../../../packages/nb-site-feedback/src/store.ts)、[`modules.ts`](../../../packages/nb-site-server/src/modules.ts)、[`SurveyEditPage.vue`](../../../packages/nb-site-web/src/pages/admin/SurveyEditPage.vue)
- 合同测试：[`feedback-issues.test.ts`](../../../packages/nb-site-contract-tests/src/feedback-issues.test.ts)、[`feedback-messages.test.ts`](../../../packages/nb-site-contract-tests/src/feedback-messages.test.ts)、[`inbox.test.ts`](../../../packages/nb-site-feedback/src/inbox.test.ts)、[`feedback-admin.test.ts`](../../../packages/nb-site-contract-tests/src/feedback-admin.test.ts)、[`feedback-ingest.test.ts`](../../../packages/nb-site-contract-tests/src/feedback-ingest.test.ts)、[`operations.test.ts`](../../../packages/nb-site-contract-tests/src/operations.test.ts)、[`store.test.ts`](../../../packages/nb-site-feedback/src/store.test.ts)、[`admin.test.ts`](../../../packages/nb-site-feedback/src/admin.test.ts)、[`SurveyEditPage.dom.test.ts`](../../../packages/nb-site-web/src/pages/admin/SurveyEditPage.dom.test.ts)、[`SurveyResultsPage.dom.test.ts`](../../../packages/nb-site-web/src/pages/admin/SurveyResultsPage.dom.test.ts)、[`surveys.e2e.ts`](../../../packages/nb-site-web/e2e/surveys.e2e.ts)
- Smoke：[`site.e2e.ts`](../../../packages/nb-site-web/e2e/real/site.e2e.ts) 的问卷一条（真实的 `nb-site serve`：新建、出题、刷新后还在、发布、到结果页）
- 批准依据：[本机统计、遥测与反馈](../../proposals/telemetry-stats-feedback.md)、[官方站重写](../../proposals/official-site-rewrite.md)；开发者 2026-11-30 在会话里同意问卷的七条推荐（[w00053 t04](../../../.agents/works/w00053-telemetry-feedback-stats/tasks/t04-surveys/README.md)）
