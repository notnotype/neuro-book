---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: feedback.issue-reports
owners:
  - nbook.feedback
---

# 反馈：Agent 报告遇到的问题

## 目标与非目标

让 Agent 在用户机器上遇到 harness 问题时（工具的结果与说明对不上、能力用不了又说不清原因）随时调工具 `report_issue` 记一份报告，调完立即接着干活。报告存在本机，用户能看到全部原文；用户同意一次之后自动发给官方站，开发者在后台看到。分档与同意方式见 [ADR 0070](../../adr/0070-agent-issue-reports-tier.md)，收件格式见 [`feedback.protocol`](protocol.md) 的报告一节，服务端见 [`site.feedback`](../site/feedback.md)。

不承诺：

- 脱敏认不出没加引号的正文、相对路径与带空格的路径里在根目录之后的部分（例如书名做了文件夹名）；用户在被询问时能看到全部原文，之后自动发出的不再逐份看（ADR 0070 的后果）。
- 报告不带会话、项目、工具调用的参数与输出结果、模型；`recentErrors` 仅附带本会话近期至多 5 条失败工具的归一化工具名、短错误码与距今秒数，不含参数、输出、路径与正文。
- 不保证送达：待发满 7 天丢弃。
- 报告不带账号、设备或安装标识；不承诺“无法关联”，理由同问卷。
- 已知限制：会话限额与去重按本机存着的报告计数，用户清空、报告过期或被挤掉之后这个会话的计数随之回落，fork 出的会话与子会话各算各的。
- 已知限制：用户选了不发送之后，`report_issue` 仍在每个会话的工具集里，报告只留在本机；Profile 设置页那一行显示的是给模型的说明与等级“读”，看不出会被发出去。

## 术语与参与者

- **报告**：一次 `report_issue` 调用记下的一份：工具、简述、环境、报告编号与状态。
- **报告编号**：记下时生成的随机串，即协议里的 `reportId`，只用于重发去重。
- **待发的报告**：状态为“待发送”的报告。
- **发送设置**：“把 Agent 遇到的问题发给开发者”，取值没问过、自动发送、不发送。
- **前提**：发行构建、收件地址不为空、`NBOOK_TELEMETRY` 不是 `off`，遥测的“基础统计”开着，告知记录在这次运行开始之前就已写下；读法同 [`feedback.surveys`](surveys.md) 的“自动取清单与邀请的前提”。
- **合格窗口**：同 [`feedback.messages`](messages.md)。

## 输入与前置条件

- 工具 `report_issue`（`agent.tools`，id 的末段是 `report_issue`，交给模型的名字同；`effect` 为 `read`；`defaultForAll` 为真；`version` 为 `"2"`）：

| 参数 | 规则 |
|---|---|
| `tool` | 必填，出问题的工具名、`eval` 对象方法或内置模块名，去掉首尾空白后 1 到 64 个码点 |
| `category` | 必填，枚举 `tool`、`ui`、`cli`、`provider`、`canon`、`plot`、`agent`、`doc`、`other` 之一 |
| `issue` | 必填，去掉首尾空白后 1 到 2000 个码点 |
| `errorCode` | 可选，错误码或异常标识，去掉首尾空白后至多 64 个码点 |
| `expected` | 可选，预期行为，去掉首尾空白后至多 500 个码点 |
| `steps` | 可选，触发或复现步骤，去掉首尾空白后至多 800 个码点 |

  说明（交给模型的原文）：“工具的结果与说明对不上、或某个能力用不了又说不清原因时调用，给开发者记一份结构化问题报告。请写清触发动作、实际现象与错误码、预期行为和排查线索。误报没关系，调完接着做原来的事。不要写进作品正文、设定与对话原文。”
- 设置（用户层，`nbook.feedback`）：发送设置，初值没问过；在设置窗口“统计与隐私”页的“问卷与反馈”一组（[`feedback.surveys`](surveys.md) 输出 6），下文的设置页指它。
- 报告的格式版本：2（协议的 `format`）。

## 输出与可观察行为

1. **记下。** 合格的调用记下一份报告，回“已记下。”；记下的那次存储写入完成之后才交回。发送设置是不发送时记为“不发送”，否则记为“待发送”（前提不成立时也是，按输出 13 过期）。
2. **会话限额与去重。** 一个会话至多记 10 份；同一会话里脱敏后的简述与已有的一份相同时不另记，照样回“已记下。”。超过 10 份回 `session-limit`。
3. **工具字段。** `tool` 经内置白名单归一化：匹配工具目录（[`agent.contributions`](../agent/contributions.md) 输出 17）里某个内置插件（id 以 `nbook.` 开头）工具的 `providerName`、完整贡献 `id`、`<对象名>.<方法名>`、大小写/连字符变体或已登记的 `eval` 全局对象名时，写出规范名（全局对象方法写 `<对象名>.<方法名>`，普通工具写 `providerName`，对象名写对象名）；第三方插件的工具与对象方法一律记 `plugin`；命中静态内置模块白名单（如 `cli`、`provider`、`compaction`）或内置 CLI 子命令白名单（如 `nbook tool`、`nbstory query`，不放行自由参数）时写出规范小写名；都不是记 `other`。
4. **环境、Profile 与近期失败工具。** 每份带应用版本、发行渠道、运行形态、系统、界面语言（取值同 [`telemetry.client`](../telemetry/client.md)），与会话的 Profile key：内置 Profile（id 以 `nbook.` 开头）照写，其余记 `custom`。服务端插件另在内存中按会话维护一个至多 5 条的轻量环形队列（经 `agentKey.onToolFailed` 订阅工具失败结果 `toolResult` / `nestedToolResult`），仅保留 `{tool, code, at}`：`tool` 走输出 3 同套白名单归一化、`code` 仅保留符合短码词白名单（`^[A-Za-z0-9._-]{1,64}$`）的错误码（不合时退回状态词 `error`/`denied`/`blocked`/`unknown`），绝不存参数、输出、文件路径或正文；调用 `report_issue` 时自动快照换算为 `ageSec`（丢弃超过 86400 秒的记录）附进 `recentErrors`。
5. **脱敏。** 报告里的全部自由文本字段（`issue`、`errorCode`、`expected`、`steps`）与每条 `recentErrors[].code` 均在记下时经 `redact.ts` 单一出口脱敏一次，存下的就是将要发送的全文，界面显示的与发出的逐字相同。先按已知的值换，再按形状换：

   | 次序 | 找什么 | 换成 |
   |---|---|---|
   | 1 | 本机的主目录、状态根、系统临时目录、各已登记项目的根目录：原样、正反斜杠互换、`file://` 开头（含百分号编码）、Windows 路径的 WSL 写法 `/mnt/<小写盘符>/…`，不分大小写；根目录后面紧跟分隔符时，连同到下一个空白之前的部分一起换。几个根互相包含时先换最长的；根目录后面既不是分隔符也不是空白、标点或结尾时（例如 `/home/al` 之于 `/home/alice2`）不算匹配。根目录另按解析符号链接之后的真实路径再找一遍；Windows 路径另按 JSON 转义后的反斜杠成对写法再找；名字与路径按 Unicode 的 NFC 与 NFD 两种写法都找 | 依次为 `~`、`<state>`、`<tmp>`、`<project>`；后面有部分时再加 `/<path>` |
   | 2 | 各已登记项目的名称与短名（至少 2 个码点），不分大小写；不在已经换上的占位里找；某个项目的书名读不出时只少认这一项，不影响别的已知值与这份报告 | `<project>` |
   | 3 | 登录名：`/home/<名>`、`/Users/<名>`、`C:\Users\<名>`、`-Users-<名>-`、`~<名>` 里的那一段与反向域名里的那一段（只换名字这一段，余下的路径交给第 6 步） | `<user>` |
   | 3a | 邮箱：`<本地部分>@<域名>` | `<email>` |
   | 4 | 资源地址：方案是已注册的方案或单数地址，`://` 之后到下一个空白或 `)`、`]`、`"`、`'`、`` ` ``、`”`、`」` 之前 | 方案加 `://<path>` |
   | 5 | 网址：`http`、`https`、`ws`、`wss` 开头的，终点同第 4 步 | `<url>` |
   | 6 | 剩下的绝对路径：在行首、空白、引号或括号之后开始，盘符开头（`X:\`、`X:/`）、`\\` 开头、`/` 开头且至少两段的（含第 3 步换过名字的），到下一个空白之前（路径后紧跟的中文也一起换掉） | `<path>` |
   | 7 | 像密钥的串：前面是行首、空白或标点的 `sk-` 后接至少 16 个字母数字或 `_`、`-`；`Bearer` 之后的一段；单独成段的 32 个以上十六进制字符；单独成段、40 个以上、含数字与大小写字母的 Base64 字符 | `<secret>` |
   | 8 | 成对的中文双引号、直角引号、英文直双引号里超过 20 个码点的文字（英文撇号不算引号） | 引号加 `<引文>` |

   换完之后按字段截断并在截断时以“…”结尾：`issue` 至多 2000 个码点、`expected` 至多 500 个码点、`steps` 至多 800 个码点、`errorCode` 与 `recentErrors[].code` 至多 64 个码点。之后核对：任一字段里出现第 1、2 步的任何一个已知值（不分大小写）、或读不到项目登记表与运行时的这些值时，整份标“不发送”，原因“脱敏失败”，不存任何自由文本原文与近期错误列表。
6. **本机记录。** 报告存在反馈插件的一条用户层记录里，至多 100 份且总编码体积受 768 KiB 预算约束（远小于 1 MiB 存储与 RPC 上限）；满了时先删最旧的已发送、不发送或被拒的那份，全是待发时删最旧的待发。
7. **看报告。** 反馈窗口的“Agent 遇到的问题”（[`feedback.messages`](messages.md) 输出 2、17）列出全部报告，按记下的先后从新到旧：每份完整展示将要发出的内容（所见即所发）——工具名（等宽）、分类、错误码（有值时）、状态（待发送、已发送、不发送、被拒）、简述全文（至多 2000 字，纯文本折行）、预期行为、复现步骤、近期失败工具记录、环境一行（应用版本、发行渠道、运行形态、系统、界面语言）与记下的时刻，行末“删除”；兼容升级前留在本机的 `format: 1` 历史记录；脱敏失败的写“脱敏失败，未保存原文”；页顶有“全部清空”，先确认“清空全部 n 份问题报告？”。页顶有发送设置的当前取值（“已选择自动发送”“已选择不发送”，没问过时见输出 9 的选择）；前提不成立时写明原因（“此构建不发送”“已关闭（环境变量）”“基础统计已关”“还没看过发送说明”）。没有报告时写“还没有问题报告”。
8. **设置页。** “问卷与反馈”里，问卷下面是发送设置“Agent 碰到问题时”、“记下的问题”（几份、几份没发，“看看”打开“Agent 遇到的问题”）与“写给开发者”；没有工作台的窗口不给后两行。发送设置是两个选项“自动发给开发者”“不发”，没问过时两个都没选；前提不成立时选项不可用，原因写在这一行。这一行没有“恢复默认”与修改标记：“没问过”只在没人回答过时存在，回答之后不能回到它（报告格式升级的回退见输出 16）。
9. **询问。** 前提成立、发送设置是没问过、有待发的报告时，在一个合格窗口右下角发一条常驻通知：标题“要把 Agent 遇到的问题发给开发者吗？”，正文写有几份、不带哪些标识，动作“查看”。“查看”打开“Agent 遇到的问题”，页顶写“选了自动发送，下面这些和以后的都会发出”，下面是全部待发报告的原文，两个按钮“自动发送”“不发送”（询问页与设置页的选项是同一个设置，回答一处另一处随之更新）。
10. **回答。** 按了其中一个就写下发送设置（选自动发送时连同当时的报告格式版本）；在设置页改发送设置也算回答。写下之后，交出去的询问通知若还在，撤掉。关掉通知、没有按，不算回答。询问一次只交给一个窗口。
11. **再问。** 没问过时，上一次询问满 14 天、并且之后有了新的待发报告，才再问；上一次询问的时刻在把通知交给窗口时记下。没有合格窗口时不问，等有了再按本条判。
12. **发送。** 发送设置是自动发送、前提成立时，一份报告记下之后在 0 到 60 秒内随机一个时刻，把全部待发的按记下的先后分批发出（`format: 2` 每批至多 6 份，升级前留在本机的 `format: 1` 老记录单独按 `format: 1` 每批至多 16 份发，[`feedback.protocol`](protocol.md) 输出 13 起）。每份按回应：`recorded`、`duplicate` 标已发送；`invalid` 标被拒、不再发；`deferred` 留着。`deferred` 的按回应体里的 `retryAfter` 等。整批被限流、`storage_full`、`unavailable`、连不上、超时或不认识的回应：整批留着，按退避重试，`Retry-After` 头给出的最早下一次时刻存下，重启后照样等到那时。整批得到 `invalid_batch` 或 413：`field` 是 `format` 时（收件端还不认识这个版本）整批留着、按退避重试；其余情形把这一批拆成每批一份逐份再发一次，单独发仍被拒的标被拒，记一条诊断（不含简述）。
    除了记下新报告，下面几个时刻也各按同样的随机延迟发一次待发的：发送设置改成自动发送、服务端插件启动、前提从不成立变成成立。
13. **过期。** 待发的报告从记下起满 7 天丢弃（没问过的期间也算），不论有没有发出过请求。
14. **改成不发送。** 发送设置改成不发送时，待发的全部标“不发送”；改回自动发送时，标“不发送”的不再发，之后新记的照常发。
15. **常驻通知的先后。** 一个窗口里同一时刻至多一条反馈插件的常驻通知（问卷邀请、本 Spec 的询问、[`feedback.messages`](messages.md) 的草稿提醒）；遥测的告知记录还没写下时都先不发。要交一条通知时，合格窗口里已有一条反馈插件的常驻通知，就等它从那个窗口移除（用户按了动作或关掉、或被撤掉），再按各自的条件重新判；几条同时等着时依次是询问、草稿提醒、问卷邀请。等待的状态在服务端插件里，窗口刷新后按服务端插件的状态重判。
16. **字段新增。** 应用的报告格式版本高于同意时记下的版本时，发送设置是自动发送的回到没问过，按输出 9 再问；不发送的不动。收件端要先认识新版本，应用再发新版本（同 [`feedback.protocol`](protocol.md) 边界与兼容里答卷的先后）。
17. **卡片。** 对话里 `report_issue` 的调用画成一行“向开发者报告了一个问题”（`agent.toolCards` 的 `line`，[`agent.conversation`](../agent/conversation.md) 输出 71），展开看到记下的工具与脱敏后的简述；失败的调用照常画失败的样子。

## 状态与转换

报告：

| 状态 | 进入 | 离开 |
|---|---|---|
| 待发送 | 记下 | `recorded`、`duplicate` → 已发送；`invalid` → 被拒；改成不发送 → 不发送；满 7 天 → 删除 |
| 已发送、被拒、不发送 | 见上；脱敏失败、或记下时发送设置是不发送，直接进不发送 | 删除，或按输出 6 被挤掉 |

发送设置：没问过 →（回答）自动发送或不发送；两者之间用户在设置页随时改；格式版本升高时自动发送 → 没问过。

时序与寿命：

- 工具、报告的记录与发送都在服务端插件里；窗口断开重连后按服务端插件里的状态重画。
- 同一时刻至多一批在途；在途时记下的新报告等这一批有结果之后的下一批。
- 停止时先停发送再中止在途的请求；在途的那一批按结果不明处理，下次启动重发（服务端按编号去重）。
- 询问的通知交出之后窗口没显示出来（刚好被关掉或刷新）算漏掉这一次，按输出 11 等下一次。

## 副作用与数据

- 用户层存一条反馈插件的记录（不是问卷的 `feedback.state`，也不是 [`feedback.messages`](messages.md) 那一条）：报告（编号、记下的时刻、来源会话 id（只在本机，用于会话限额与去重，不发送）、工具、脱敏后的简述、环境、Profile、状态、有没有请求发出过）、上一次询问的时刻、同意时的报告格式版本、限流给出的最早下一次时刻。按 100 份与各字段上限，最大的一份小于这条记录的大小上限；每次改动一次写完。
- 网络：只有 [`feedback.protocol`](protocol.md) 的 `POST /feedback/v1/issues`。

## 失败与恢复

工具 `report_issue` 的失败：

| 码 | 含义 | 模型怎么办 |
|---|---|---|
| `invalid-report` | `tool`、`category`、`issue` 或可选诊断字段空、非法或超长 | 改了再调 |
| `session-limit` | 这个会话已记 10 份 | 不再报告，接着干活 |
| `storage-failed` | 本机存不下 | 不再报告，接着干活 |

发送：见输出 12、13；收件端回的不合格（`invalid`）记一条诊断，不含简述。

## 边界与兼容

- 公开入口：工具 `report_issue` 与发送设置；别的插件不读写报告。
- 报告的格式版本只增不减；升高时按输出 16 再问。
- 信任边界：简述与可选诊断字段来自模型，按纯文字保存、显示与发送。

## 验收与 Smoke

1. 服务端插件级（装配时注入发行标记与收件地址，对着测试进程里起的真实反馈模块；基础统计开着、告知在之前的运行写下）：会话调 `report_issue` 两次，第一次之后发出询问；回答自动发送之后两份在一批里发出，服务端记入两份；回执丢失后重启重发，服务端仍只有两份。
2. 脱敏的正反例：主目录是 `C:\Users\<名>` 时，`C:\Users\<名>\Documents\<书名>\第一章.md` 换成 `~/<path>`；项目根是 `D:\写作\我的 书` 时，`D:\写作\我的 书\正文\第一章.md` 换成 `<project>/<path>`；`projects://<短名>/设定/人物.md` 换成 `projects://<path>`；`http://192.168.1.5:8080/v1` 换成 `<url>`；`ask-form` 与 `nbook.agent.edit-replace` 不变；`sk-` 后 20 位换成 `<secret>`；“…（25 个字）…”换成引号加 `<引文>`；英文 `don't … it's` 不当作引号。
3. 前提不成立（基础统计关着）：调工具照样记下、回成功，不询问、不发送；“Agent 遇到的问题”写明原因。
4. 询问与再问（e2e）：前提成立，第一份报告出询问；关掉通知不选；13 天后的新报告不问；满 14 天的新报告再问；询问交给窗口一之后，在窗口二的设置页选“不发送”，窗口一的通知撤掉。

Smoke：场景 1 的服务端插件级测试。

## 实现合同

- **公开入口**：内置插件 `nbook.feedback` 的后端插件：工具 `report_issue`、记录 `feedback.issues`、设置项（`null`、`auto`、`never`）、询问通知；浏览器入口的“Agent 遇到的问题”页与设置页的发送设置行、`report_issue` 的一行卡片（`agent.toolCards`）。
- **owner 与依赖方向**：同 `feedback.messages`；脱敏只在 `redact.ts` 一个出口，调用方不自己拼脱敏后的文字。
- **关键不变量**：
  - 报告只在脱敏完成后写入本机与发出；脱敏失败时状态为 `never`、不发空报告（`redact.test.ts`、`issues.test.ts`）。
  - 脱敏认得的已知值包括真实路径、JSON 转义后的反斜杠、NFC 与 NFD 写法；项目标题读不到只跳过这一项（`redact.test.ts`）。
  - 上传按同格式分批（`format: 2` 每批至多 6 份，遗留 `format: 1` 每批至多 16 份）、0 到 60 秒随机延迟，结果不明的一律按发出过算、同编号重发（`issues-sender.test.ts`）。
  - 询问最多一次，再问间隔 14 天；`noticeSettled` 每条通知只回告一次（`inquiry.test.ts`、`notices.test.ts`）。

## 证据

- 实现入口：[`backend/issues.ts`](../../../packages/neuro-book/src/plugins/feedback/backend/issues.ts)、[`backend/issue-sender.ts`](../../../packages/neuro-book/src/plugins/feedback/backend/issue-sender.ts)、[`backend/redact.ts`](../../../packages/neuro-book/src/plugins/feedback/backend/redact.ts)、[`backend/known-values.ts`](../../../packages/neuro-book/src/plugins/feedback/backend/known-values.ts)、[`backend/inquiry.ts`](../../../packages/neuro-book/src/plugins/feedback/backend/inquiry.ts)、[`backend/notices.ts`](../../../packages/neuro-book/src/plugins/feedback/backend/notices.ts)、[`IssuesTab.vue`](../../../packages/neuro-book/src/plugins/feedback/web/components/IssuesTab.vue)
- 合同测试：[`issues.test.ts`](../../../packages/neuro-book/src/plugins/feedback/issues.test.ts)、[`issues-sender.test.ts`](../../../packages/neuro-book/src/plugins/feedback/issues-sender.test.ts)、[`redact.test.ts`](../../../packages/neuro-book/src/plugins/feedback/redact.test.ts)、[`inquiry.test.ts`](../../../packages/neuro-book/src/plugins/feedback/inquiry.test.ts)、[`notices.test.ts`](../../../packages/neuro-book/src/plugins/feedback/notices.test.ts)、[`issues.test.ts（web）`](../../../packages/neuro-book/src/plugins/feedback/web/issues.test.ts)、[`IssuesTab.dom.test.ts`](../../../packages/neuro-book/src/plugins/feedback/web/components/IssuesTab.dom.test.ts)、[`feedback-issues.test.ts`](../../../packages/nb-site-contract-tests/src/feedback-issues.test.ts)
- Smoke：[`feedback-issues.e2e.ts`](../../../packages/neuro-book/e2e/feedback-issues.e2e.ts)（真实应用与真实反馈模块：报告、询问、上传、过期）
- 批准依据：[主动反馈](../../proposals/active-feedback.md)（2026-12-09 接受）4.1 至 4.3；[ADR 0070](../../adr/0070-agent-issue-reports-tier.md)；开发者 2026-12-09 同意的能力地图与三条假设（[w00053 t11](../../../.agents/works/w00053-telemetry-feedback-stats/tasks/t11-agent-feedback-devices/README.md)）
