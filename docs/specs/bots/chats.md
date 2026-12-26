---
schema: nbook.spec/v1
kind: behavior
status: planned
capability: bots.chats
owners:
  - nbook.bots
---

# 一个 bot 的几场聊天

## 目标与非目标

一个 bot 可以同时有几场聊天：一场主聊天（就是它的主对话，[`main-conversation.md`](main-conversation.md)）和若干副聊天。几场共用同一个 bot 的人设与记忆，各有各的历史、设置与“看到”。这里给出副聊天的身份、记录、新开、收起、打开、看到、未读与删除，与它们和删除 bot 的先后。

不承诺：

- 聊天不绑书：记录里留着 `project`，第一版恒为 null，作品照主对话的规则用参数指明。
- 主聊天不能收起、不能删除，也不能换成别的一场。
- 不把一场聊天的历史合并、搬到另一场；删掉的聊天没有恢复入口，日志留在会话库里。
- 界面（聊天清单、入口、派出的会话）在 [`delegates.md`](delegates.md)。
- 日程发到哪一场不在这里（[`schedule.md`](schedule.md)）。
- 已知限制：
  - 副聊天的未读按“正常完成、有回复的运行”数，主聊天按最终回复的条数数；一次运行里有几条最终回复时两者差几条。
  - 会话索引只留最近 20 次运行，更早的数不到（输出 6 的 `unreadMore`）。
  - 退役之后、会话索引跟上之前进程被杀时，这一场重启后还列着，但发话得 `session-retired`；打开一次索引就跟上，`chats` 随之不列它。
  - 副聊天的“在等你”只看打开着的会话：等你处理的会话必定开着；留着的话只在会话开着时算（[`agent/sessions.md`](../agent/sessions.md) 输出 15）。

## 术语与参与者

- **聊天**：归属这个 bot 的一个根会话，会话头 `owner` 是 `{plugin: "nbook.bots", id: <bot id>}`。**主聊天**是主对话；其余是**副聊天**。
- **聊天 id**：主聊天是 `main`；副聊天是 `c<序号>`，序号从 1 起、每个 bot 各数各的，删掉的不复用。
- **聊天记录**：`nbook.bots` 插件存储里的应用级记录 `bot-chats`，存全部 bot 的副聊天。主聊天不进记录，永远在。
- **在用的聊天**：主聊天，与记录里 `phase` 是 `active` 的副聊天。

## 输入与前置条件

- 远程方法都在 `nbook.bots/bots`（[`bots.md`](bots.md) 输出 7）。每个方法都先等后台任务读完记录；不在的 bot 得 `unknown-bot`。
- `title` 去掉首尾空白，空的当作没有给，至多 200 个字符。
- 依赖：`agentKey` 的 `create`、`header`、`entry`、`activity` 与三个监听（[`agent/sessions.md`](../agent/sessions.md) 输出 23–28、36、37）。

## 输出与可观察行为

1. **身份。** 主聊天的会话 id 是 `bot-<bot id>`，副聊天是 `bot-<bot id>.c<序号>`。聊天 id 与会话 id 在记录里分开存，调用方不从会话 id 推聊天 id。副聊天的归属后果同主对话（[`main-conversation.md`](main-conversation.md) 输出 5）：不进会话列表，`rewind`、`switchBranch`、`archive`、`changeProfile` 得 `owned-session`；标题就是会话的标题，`setTitle` 照常。
2. **列出。** `chats({botId})` 交回一组，主聊天在第一个，其余按最后一条消息从新到旧、没有消息的按建的时间排在一起比。每项：
   - `chatId`、`sessionId`、`title`（没有为 null；主聊天恒为 null，界面用 bot 的名字）、`folded`、`project`（null）、`createdAt`（主聊天为 null）；
   - `unread`、`unreadMore`、`seenSeq`、`latestSeq`、`last`（输出 6）；
   - `activity`：这一场自己的 `idle`、`running`、`waiting`（在等用户，或有只有用户能放行的留着的话）；
   - `dispatched: {running, waiting}`：这一场派出的会话（各级后代）里在跑的与在等用户的个数；
   - `health`：这一场的人设与记忆状态，形状同 [`bots.md`](bots.md) 输出 7 的 `health`（[`memory.md`](memory.md) 输出 11）；没打开的副聊天是没有问题；
   - `main`：主聊天的持有状态，副聊天为 null；`unavailable`：不能用时是 `{code}`，能用为 null。码是这一场的（输出 9），或整个 bot 不能用时 bot 的那一个（[`main-conversation.md`](main-conversation.md) 输出 10、[`bots.md`](bots.md) 输出 6）。

   正在新开的不列，删除了的不列。算它们都不打开会话。
3. **新开。** `createChat({botId, title?})` → `{chatId, sessionId}`。Profile 用 bot 记录里的，bot 换岗位之后这一场跟着换（开着的当场换；关着的下次打开时换，排在引起这次打开的那句话之前；没换成的写诊断 `bots.chat-profile-not-switched`，下次打开再换）；模型、推理档、审批模式、只读与 Agent 模式抄主聊天此刻的，之后各改各的；主聊天还没建时用新会话的缺省。交回时 `chats` 里已有它、`chatsChanged` 已推出。每个 bot 至多 100 场副聊天，满了得 `too-many-chats`；bot 不能用得 `bot-unavailable`（[`main-conversation.md`](main-conversation.md) 输出 10）。
   - 先在记录里占下序号，再建会话、写标题与设置，最后才算在用；中途失败的不留在记录里，写诊断 `bots.chat-create-failed`，得 `chat-create-failed`，占掉的序号不再用。已经建出来的会话留在会话库里，不进任何列表。
   - 序号从记录里的下一个起，会话库里已有同 id 会话的跳过，所以不会把以前删掉的聊天认回来。
   - 中途进程被杀：下次启动从断的那一步接着做完，不多建一场；会话 id 被别的会话占着、或参数对不上时不改那个会话，照上面算失败。
4. **收起。** `setFolded({botId, chatId, folded})` → `{folded}`：几个窗口共用，重启后还在；收起的照常能发话、照常数未读。没变时不写、不推。主聊天得 `main-chat`，这一场不能用得 `chat-unavailable`。
5. **打开。** `openChat({botId, chatId})` → `{sessionId}`：只核对这一场在用、能用，交回会话 id；整个 bot 不能用时得 `bot-unavailable`；主聊天同 `ensureMain`。副聊天不持有：没有引用、没有运行 30 秒后会话关闭（[`agent/sessions.md`](../agent/sessions.md) 输出 6）；服务端启动不打开副聊天。副聊天每次实际打开写诊断 `bots.chat-opened`（info，带 bot、聊天、会话 id、事件数与毫秒数），超过 2,000 毫秒另写 `bots.chat-open-slow`（warning）。
6. **未读与看到。** `markSeen({botId, chatId?, through})` → `{seenSeq}`：不带 `chatId` 或是 `main` 时同主对话（[`main-conversation.md`](main-conversation.md) 输出 7）；带副聊天的 id 时记那一场自己的“看到”，只进不退，`through` 截到 `latestSeq`，几个窗口共用、重启后还在。几场的“看到”互不影响。副聊天的计数取自会话索引（[`harness/session.md`](../harness/session.md) 输出 22），不打开会话：
   - `unread`：`runs` 里正常完成、有回复（`line` 与 `seq` 都有）、回复的 `seq` 大于“看到”的运行数；`unreadMore`：索引留着的 20 次全在“看到”之后、更早的可能还有时为 true，界面写成“20+”；主聊天恒为 false；
   - `latestSeq`：最近一次这样的运行的 `seq`，没有时等于 `seenSeq`；`last`：它的首句与收口时刻 `{text, at}`，首句按 [`bots.md`](bots.md) 输出 7 的摘要规则整理，没有为 null；
   - 索引读不到时 `unread` 为 null。
7. **变化。** 事件 `chatsChanged` 的载荷是 `{botId}`：这个 bot 的 `chats` 结果变了时推，由索引与活动引起的两次之间至少隔 1 秒。先订阅后取 `chats`，`onResync` 重取。
8. **bot 一层的合计。** `list()` 的项带 `chats: {count, unreadOthers, waiting, dispatched: {running, waiting}}`：`count` 是副聊天数，`unreadOthers` 是有未读的副聊天数，`waiting` 是自己在等用户的聊天数（含主聊天），`dispatched` 是全部聊天的合计。`list()` 的 `unread`、`last` 仍只说主聊天。变了推 `botsChanged`。
9. **读不懂的一项。** 聊天记录逐项校验：一项读不懂只让那一场不能用，写诊断 `bots.chat-record-invalid`，不影响别的聊天与别的 bot，原样留在记录里、不改写。聊天 id 与会话 id 读得出的照样列出，`unavailable` 是 `{code: "record-invalid"}`；带有不认识的 `backend` 的是 `{code: "unsupported-backend"}`。这样的一场 `openChat` 得 `chat-unavailable`，写不了 bot 的目录，能删除。整份记录读不懂或读不了时只有主聊天，写诊断 `bots.chats-unreadable`，新开、收起与删除得 `storage-failed`，不改写它。
10. **写记忆。** 在用的聊天都能写自己 bot 的 `persona.md` 与 `memory/`（[`memory.md`](memory.md) 输出 2）；正在新开的、删除了的、不能用的与聊天派出的子会话只读。
11. **删除。** `removeChat({botId, chatId})` → `{}`：主聊天得 `main-chat`，不在得 `unknown-chat`。交回时 `chats` 里已没有它、`chatsChanged` 已推出；它在跑的一轮、它派出去还在跑的子代理与后台任务都已停下，之后没有任何一方能让它再运行（提醒、回执、唤起、直接发话都得 `session-retired`）；会话日志与它派出的会话留在会话库里，读得到、能从它分叉。按顺序：
    1. 让会话退役（[`agent/sessions.md`](../agent/sessions.md) 输出 38），这是提交点。退役不了时什么都没变，得 `chat-remove-failed`，写诊断 `bots.chat-retire-failed`。会话不在或打不开时没有可退役的，往下做，打不开的写 `bots.session-retire-skipped`；聊天记录里这一项写着别处的会话 id 时不去动那个会话。
    2. 记录里改成 `removing`，推 `chatsChanged`。
    3. 停下它派出去的，停不下的写 `bots.session-work-left`。
    4. 从记录里拿掉。第 1 步之后出错只写诊断 `bots.chat-remove-failed`，交回成功，剩下的留给下次启动。
12. **与删除 bot 的先后。** `createChat`、`setFolded`、`removeChat` 与新建、删除、置顶 bot 排在同一条上（[`bots.md`](bots.md) 输出 25）：删除 bot 之后到的得 `unknown-bot`；之前到的先做完，随后跟着 bot 一起删：每一场都照输出 11 退役、停下派出去的，再拿掉这个 bot 的聊天记录。有一场退役不了、或聊天记录读不了时，记录与 bot 目录的删除标记都留着，下次启动从头再做一遍。

## 状态与转换

副聊天的记录：`creating` →（会话建好、设置写好）→ `active` →（会话退役）→ `removing` →（收拾完）→ 不在记录里。`creating` 失败直接离开记录。启动时 `creating` 的接着新开，`removing` 的接着删除，收拾 bot 不在的那些聊天（bot 记录里有读不出 id 的一项时不收拾：没主的可能正是它的）。记录还是 `active`、会话已经退役的，是退役之后、写下 `removing` 之前断的：`chats` 不列它，写不了 bot 的目录，启动时接着删除。

时序与寿命：

- 后台任务读完聊天记录之后才交出 `list()`：`chats`、写授权从一开始就按记录判。
- 启动时补做的新开与删除排在同一条上，不挡住 `list()` 与主对话。
- `nbook.bots` 停止时：没开始的不再开始；在途的一步做完就放手，记录停在那个 `phase`，下次启动接着做。

## 副作用与数据

- 聊天记录 `bot-chats`，格式版本 1：每个 bot 一项 `{nextSeq, chats: [{chatId, sessionId, createdAt, folded, project, phase}]}`。
- 副聊天的“看到”与主聊天存在同一条记录 `bots-seen` 里，键是 `<bot id>/<聊天 id>`；主聊天的键仍是 bot id。
- 从只有主对话的版本升级不改写任何会话与记录：没有 `bot-chats` 就是没有副聊天。装回那个版本时副聊天看不到，日志留着。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `unknown-chat` | 这个 bot 没有这场聊天，或已删除 | 重取 `chats` |
| `main-chat` | 主聊天不能收起、不能删除 | 不给入口 |
| `too-many-chats` | 副聊天满了 100 场 | 先删几场 |
| `chat-create-failed` | 没建成，详情 `{code}` 是断在哪一步交回的码 | 告诉用户，可以再试 |
| `chat-remove-failed` | 会话退役不了，这一场原样在、能用，详情 `{code}` 是退役交回的码 | 告诉用户，可以再试 |
| `chat-unavailable` | 这一场不能用，详情 `{code}` 同输出 9 | 告诉用户；可以删除 |
| `bot-unavailable` | bot 不能用，详情同 [`main-conversation.md`](main-conversation.md) 输出 10 | 告诉用户原因 |
| `storage-failed` | 聊天记录或“看到”读写不了 | 可以再试 |

## 边界与兼容

- 公开接口：上面的远程方法、事件与 `chats` 项的形状；聊天 id 与会话 id 的规则。
- 信任边界：归属由 `agentKey` 按插件盖章，别的插件建不出归属 bot 的会话；写授权按记录里在用的聊天判，不看会话 id 的样子，也不看会话头，所以自己起一个像 `bot-lyra.c9` 的会话 id 得不到写权限。

## 验收与 Smoke

1. 老状态根（有主对话、有未读、有置顶，没有 `bot-chats`）升级后启动：主对话升级前日志的全部字节是升级后日志的前缀；同一个 seq 区间读出的对话逐条相同；`list()` 的 `unread`、`last`、`seenSeq`、`pinnedAt` 与升级前相同；`chats` 只有主聊天。
2. 新开一场：会话 `bot-lyra.c1` 归属 `lyra`、Profile 是 bot 的，设置与主聊天此刻相同，之后改主聊天不影响它；不进会话列表；它写 `bot://memory/a.md` 不问，它派的子代理写得 `permission-denied`。
3. 占下序号之后进程被杀：重启后只有一场 `c1`、能用，再开得 `c2`。预置只有会话头的 `bot-lyra.c1`：补成完整会话。
4. 重启后副聊天不打开（没有 `bots.chat-opened`）；副聊天跑完一轮、没有订阅，30 秒后关闭；`chats` 的 `unread` 是 1、`last` 是那一轮的首句，算的过程中没有打开它；带 `chatId` 的 `markSeen` 之后为 0，主聊天的未读不变，重启后仍是 0。
5. 两个窗口：一个 `setFolded`，另一个收到 `chatsChanged` 后读到新值；主聊天的 `setFolded`、`removeChat` 得 `main-chat`；第 101 场得 `too-many-chats`。
6. 记录里一场读不懂、一场带不认识的 `backend`：这两场不能用，同一个 bot 的别的一场与别的 bot 照常，之后的写入不改写它们。
7. 新开与删除 bot 同时到：结束后这个 bot 名下没有在用的聊天，也没有没退役的会话。
8. 副聊天空闲、它派出的后台子代理在跑，这时删除它：子代理停下，它的日志里没有新的 `runStarted`；之后给它发话得 `session-retired`，读日志照常；重启后也一样。退役之后、写下 `removing` 之前进程被杀：重启后 `chats` 里没有它，剩下的几步做完。删除 bot 时主对话同样。

Smoke：`packages/neuro-book/src/plugins/bots/chats.test.ts`、`retire.test.ts`（真实内核、真实 `nbook.agent`、本机假端点）。

## 证据

- 批准依据：[w00066 t19 设计](../../../.agents/works/w00066-workbench-redesign/tasks/t19-bot-multichat/design.md) 第二、六、八节；第十节四条按开发者的答复，由实现这一片的派工说明转达。
- 实现入口：[`backend/chats.ts`](../../../packages/neuro-book/src/plugins/bots/backend/chats.ts)（记录、新开、删除、未读与 `chats`）、[`backend/retire.ts`](../../../packages/neuro-book/src/plugins/bots/backend/retire.ts)（退役）、[`backend/unread.ts`](../../../packages/neuro-book/src/plugins/bots/backend/unread.ts)（“看到”）、[`backend/scheme.ts`](../../../packages/neuro-book/src/plugins/bots/backend/scheme.ts)（写授权）、[`backend/plugin.ts`](../../../packages/neuro-book/src/plugins/bots/backend/plugin.ts)（远程方法）、[`web/side-chats.ts`](../../../packages/neuro-book/src/plugins/bots/web/side-chats.ts)（窗口侧的数据，界面见 [`delegates.md`](delegates.md)）。
- 合同测试：[`chats.test.ts`](../../../packages/neuro-book/src/plugins/bots/chats.test.ts)（测试名标着验收编号）；删除与退役（输出 11、12，验收 7、8）：[`retire.test.ts`](../../../packages/neuro-book/src/plugins/bots/retire.test.ts)。验收 1 的老状态根由上一版的代码生成，来历见 [`testing/fixtures/pre-chats/README.md`](../../../packages/neuro-book/src/plugins/bots/testing/fixtures/pre-chats/README.md)。
- Smoke：`chats.test.ts`；内存与耗时的探针（2026-12-22，本机，10 场各 10,014 条事件、日志各 4.36 MB，同一进程里堆回收后读数）：堆 49.7 MB，开一场后 61.6 MB，十场都开着 166.1 MB，每场约 11.6 MB；打开一场 615 毫秒，其余九场同时打开 3,226 毫秒（负载约 370，耗时只作上限参考）。全关着时 `list()` 1.8 毫秒，11 项的 `chats()` 7.8 毫秒。在设计定的 300 MB 之内，不做检查点快照。
