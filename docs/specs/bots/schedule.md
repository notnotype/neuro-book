---
schema: nbook.spec/v1
kind: behavior
status: planned
capability: bots.schedule
owners:
  - nbook.schedule
---

# 日程与周期任务

## 目标与非目标

内置插件 `nbook.schedule` 让用户、Agent 与别的插件给一个会话或一个 bot 排日程：到点时，它以宿主的身份往目标会话的输入缓冲区发一条消息（[`harness/runtime.md`](../harness/runtime.md) 输出 85、121、122），消息带来源，不算用户的话。一次性的是提醒，周期的是周期任务；提醒就是一段让 bot 用自己的口吻提醒用户的提示词。

不承诺：

- 日历式的直接提醒（不调模型、直接显示）、系统通知。
- 到点开的一轮在单独的任务会话里跑：消息就进目标会话，重活由目标里的 Agent 自己派子代理（[`agent/subagents.md`](../agent/subagents.md)）。
- 条目上改等用户的期限：日程发的消息都带 30 分钟（输出 8），目标会话自己设了期限时以会话的为准（[`harness/runtime.md`](../harness/runtime.md) 输出 123）。
- 按条目的用量与费用统计。
- 目标删除：`nbook.agent` 没有删除会话；有了之后按“目标没了”处理（输出 13）。
- 已知限制：`result: "required"` 的子会话被注入后不调收尾工具，以 `result-missing` 收口；`questions: "caller"` 的子会话里同步提问交给父 Agent，父 Agent 不在等，挂到期限为止。
- 已知风险：本机进程照旧可信。目标装了 `shell` 时，无人值守的一轮会照审批模式执行命令；“全部放行”下没有关卡（提案第四节第 13 小节）。

## 术语与参与者

- **条目**：一条日程，一次性的或周期的（输出 1）。
- **目标**：条目往哪里发：一个会话（`{kind: "session", id}`），或一个 bot（`{kind: "bot", id}`，发进它的主对话，[`main-conversation.md`](main-conversation.md)）。
- **计划时刻**：条目这一次该发的 UTC 瞬间（毫秒）。
- **一次发出**：一个条目在一个计划时刻的投递，从记下“该发”的快照起，到它的消息被处理完（输出 8、10）。
- **确认过**：条目当前的提示词与目标经用户写下或确认（输出 3）；确认过的条目发出的消息带 `userAuthored`。
- **建的人**、**改的人**：`{kind: "user"}`、`{kind: "session", id}`（会话里的 Agent）、`{kind: "plugin", plugin}`。

## 输入与前置条件

条目：

```ts
interface ScheduleEntry {
    id: string;                           // UUID，服务生成
    name: string;                         // 单行，去掉首尾空白后 1–40 个字符，不含控制字符
    trigger:
        | {kind: "once"; at: number}      // 计划时刻，UTC 毫秒
        | {kind: "cron"; expr: string};   // 5 段 cron，至多 120 个字符（输出 2）
    zone: string;                         // IANA 时区名，至多 64 个字符
    target: {kind: "session"; id: string} | {kind: "bot"; id: string};
    prompt: string;                       // 去掉首尾空白后非空，UTF-8 至多 4096 字节
    mode: "followup" | "steer";           // 缺省 followup：等这一轮做完
    paused: null | {by: Author; reason: "user" | "target-archived" | "target-missing"};
    confirmed: boolean;
    createdBy: Author;
    updatedBy: Author;
    createdAt: number;
    updatedAt: number;
    revision: number;                     // 每次改动加 1，从 1 起
}
type Author = {kind: "user"} | {kind: "session"; id: string} | {kind: "plugin"; plugin: string};
```

- 全部条目至多 100 条（含已发出的一次性条目，输出 15）。
- 依赖：`nbook.agent` 的 `agentKey`（按调用方盖章，[`agent/sessions.md`](../agent/sessions.md) 输出 21）、`nbook.bots` 的 `ensureMain`（[`main-conversation.md`](main-conversation.md) 输出 1）、插件存储、cron 库 croner（主版本 11）。
- 时钟：服务用注入的时钟，测试能拨。

## 输出与可观察行为

1. **校验。** 新建与修改都整条校验，任一项不合就什么都不写：名字不合得 `invalid-name`；时区不是运行时认得的 IANA 名得 `invalid-zone`；提示词为空或超长得 `invalid-prompt`；cron 不合得 `invalid-trigger`（`detail` 带库给的原因）；一次性的 `at` 不晚于此刻得 `time-passed`；周期的从此刻起一次都不会到得 `never-fires`；到了 100 条得 `too-many-entries`；目标会话不在或 bot 不在得 `target-missing`。
2. **周期的写法与夏令时。** `expr` 是 croner 的 5 段写法（分、时、日、月、周；`mode: "5-part"`），不收秒与年；周的 0 与 7 都是星期日，日与周同时限定时按“或”（croner 缺省，同 Vixie cron），可写 `L`、`#`、`W` 与英文缩写。计划时刻在条目的时区里按 croner 的 `fixedTimeRule: "no-wildcard"` 算：
   - **定时的**（分与时两段都不含 `*`、`?` 与步长，列表与范围也算，例如 `30 2 * * *`、`0 9,21 * * 1-5`）：夏令时回拨重复的本地时刻只在第一次到；跳过的本地时刻顺延到这一天缺口之后的第一个时刻（伦敦 `30 1 * * *` 在春季跳表那天是 UTC 01:00，即当地 02:00）。
   - **按间隔的**（分或时含 `*`、`?` 或步长，例如 `*/15 * * * *`）：重复的时段两遍都到；跳过的时刻不补。
   - 下一个计划时刻从上一个计划时刻往后算，不从此刻算（输出 14 靠它数错过的次数）。
   - **最小间隔**：保存时从此刻起取接下来 100 个计划时刻，相邻两个相差小于 5 分钟的得 `interval-too-short`。
3. **确认。** 用户经界面新建或修改的条目是确认过的；Agent 与插件新建的是没确认的，界面标“待你确认”，用户点“确认”（`confirm`）后才算。之后 Agent 或插件改了提示词或目标，确认作废；改时间、名字、模式或暂停不影响确认。用户改任何一项都使条目确认过。
4. **Agent 的日程工具。** 四个工具，各做一件事（`effect`：`schedule_list` 是读，其余是写，照审批判）：

   | id | 交给模型的名字 | 参数 |
   |---|---|---|
   | `nbook.schedule.list` | `schedule_list` | 无 |
   | `nbook.schedule.add` | `schedule_add` | `name`、`trigger`（`{at}` 是带时区偏移的 ISO 8601 时刻，或 `{cron}`）、`zone?`（缺省服务端所在的时区）、`prompt`、`mode?` |
   | `nbook.schedule.update` | `schedule_update` | `id`、`revision`，加要改的 `name?`、`trigger?`、`zone?`、`prompt?`、`mode?`、`paused?` |
   | `nbook.schedule.remove` | `schedule_remove` | `id`、`revision` |

   - 目标只能是调用它的会话：`add` 的目标就是它；这个会话是某个 bot 的主对话（会话头 `owner` 是 `nbook.bots` 的这个 bot）时目标记成这个 bot。`list` 只列目标是它的条目（主对话还列目标是这个 bot 的），每条带 `id`、`revision`、名字、触发、时区、下一次、状态、是否确认过、建的人与提示词。
   - 目标是它、由这个会话自己建的条目能改能删；目标是它的其余条目（用户、插件或别的会话建的）只能改 `paused`，别的改动与删除得 `not-allowed`。不是它的条目得 `not-found`，不说明存在与否。
   - `revision` 与当前不同得 `conflict`，结果里带当前的条目，模型重读再改。
   - 失败写成工具结果的 `details.code`，码同“失败与恢复”。
5. **给插件的服务。** `nbook.schedule` 提供按调用方门面的服务 `scheduleKey`（[`runtime/services.md`](../runtime/services.md) 输出 12）：`list()`、`add(draft)`、`update({id, expectRevision, patch})`、`remove({id, expectRevision})`，目标可以是任何会话或 bot。建的人、改的人是 `{kind: "plugin", plugin: 调用方}`，由门面填；只看得到、改得了自己建的条目，别的得 `not-found`。新建的是没确认的（输出 3）。这个服务不是权限关：插件本来就能经 `agentKey` 往会话发话。
6. **远程服务。** `nbook.schedule/schedule`，版本 1，服务端提供，调用方 `browser`，都以用户的身份：
   - `list()` → `{entries: EntryView[]}`：不带提示词，带 `next`（下一个计划时刻，暂停或不会再到时为 null）、`last`（上一次发出的结果，输出 16）、`status`（输出 16）与目标的显示名（bot 名、会话标题；查不到时为 null）；
   - `get({id})` → 完整的条目加同样的几项；
   - `add(draft)`、`update({id, expectRevision, patch})`、`remove({id, expectRevision})`、`confirm({id, expectRevision})`：成功交回改后的条目（`remove` 交回 `{}`）；`expectRevision` 与当前不同得 `conflict`，`detail` 带当前的条目；
   - `preview({trigger, zone})` → `{next: number[]}`：从此刻起至多 3 个计划时刻，校验失败的码同输出 1；
   - 事件 `scheduleChanged`：条目、状态或下一次变了时推 `list()` 的新结果。先订阅后取 `list()`，`onResync` 重取。
7. **到点。** 一个条目到了计划时刻，在这个服务的单写者队列里依次判：
   1. 条目已删除或暂停：什么都不做。
   2. 解析目标：bot 调 `ensureMain` 取主对话的会话 id；会话读会话头与索引。目标不在（`session-not-found`、`unknown-bot`）时条目暂停（`reason: "target-missing"`）；目标会话已归档时条目暂停（`reason: "target-archived"`）。两种都不发，撤销归档后由用户手动恢复。
   3. 同一条目上一次发出还没完（输出 11）：不发，记“目标忙，已跳过”。
   4. 循环守卫或费用上限停着（输出 12）：不发，记“等你处理”。
   5. 记下“该发”（输出 8），再发。
8. **发出。** 先把这一次的输入快照写进插件存储：计划时刻、解析好的目标会话 id、正文、来源、模式、期限与 `commandId`；之后补发只用快照，中途改了条目或目标也不会两边各发一次。`commandId` 是 `schedule:` 加 `[条目 id, 目标会话 id, 计划时刻]` 的 JSON 编码的 SHA-256（小写十六进制）。经 `agentKey` 以宿主身份发（`send`，模式是条目的）：
   - 来源 `{plugin: "nbook.schedule", label: 条目名, ref: 条目 id, at: 计划时刻, zone: 条目的时区, userAuthored: 确认过}`，`plugin` 由门面盖章（[`agent/sessions.md`](../agent/sessions.md) 输出 21）；模型看到的来源行由内核按它写（[`harness/runtime.md`](../harness/runtime.md) 输出 122）；
   - 期限 `pendingTimeoutMs: 1800000`（30 分钟），目标会话设了期限时以会话的为准（[`harness/runtime.md`](../harness/runtime.md) 输出 123）。
9. **发送失败。** `send` 的失败按码处理，都写进这一次的状态：
   - `no-model`、`no-credentials`、`unknown-model`、`role-unbound`：模型设置有变化时再发，另外每 5 分钟再试一次；
   - `read-only`：每 5 分钟读一次目标的快照，变成可写时再发；
   - 通道的 `unavailable`、`timeout`、`unknown-outcome` 与 `session-busy`、`log-broken`：按 1、2、4、8、16、30 分钟退避重发，之后每 30 分钟一次；
   - 其余码（例如 `input-rejected`、`not-allowed`）：不再发，记“发送失败”与码。

   重发都用快照与同一个 `commandId`。周期条目的下一个计划时刻到了还没发成，这一次记“发送失败”（码是最后一次的），下一次照常；一次性条目重试满 24 小时记“发送失败”。
10. **发出之后。** 发成之后跟着这条话，直到它开的那一轮收口：

    | 看到的 | 日程怎么做 | 条目的状态 |
    |---|---|---|
    | 话被取走，那一轮正常收口 | 这一次结束 | 正常 |
    | 话留着，`heldBy` 是用户（用户停止时留下的） | 不放行，等用户 | 等你继续 |
    | 话留着，原因是出错收口，码是 `tool-call-loop` 或 `cost-limit` | 不放行 | 等你处理 |
    | 话留着，原因是出错收口的其它码 | 放行自己排的、还留着的话（`release`，宿主只能放行自己排的）；同一次发出至多放行 3 次，再出错记“发送失败”与码 | 正常，第 4 次起发送失败 |
    | 话留着，原因是空闲时开不起运行（`{queued: "idle", code}`） | 按输出 9 同一个码的等待，等到了放行 | 同输出 9 |
    | 话被用户取消（`inputRemoved{reason: "cancelled"}`） | 这一次结束 | 被取消 |
    | 话在用户停止时被清掉（`reason: "aborted"`），或它开的那一轮被中止 | 这一次结束 | 被中止 |
    | 那一轮以出错收口 | 这一次结束 | 出错，带码 |

    服务端重启后按存储里的这一次接着跟（读目标的快照与日志），不重发已经发成的。
11. **目标忙时不叠。** 到点时同一条目上一次发出还在“该发”、发送中、在目标的缓冲区里（就绪或留着）、或它开的那一轮还没收口，这一次不发，记“目标忙，已跳过”和计划时刻；还在按输出 9 重试的，那一次先记“发送失败”，这一次照常发。
12. **守卫停着时不发。** 目标此刻空闲、最近一次收口的运行以出错收口、码是 `tool-call-loop` 或 `cost-limit` 时，这一次不发，记“等你处理”：守卫只在用户的新话时解除（[`agent/run-guards.md`](../agent/run-guards.md) 输出 10），发了也是立刻又停。目标正在跑时照常发。
13. **目标的状态。**

    | 目标的状态 | 日程怎么做 |
    |---|---|
    | 已归档 | 条目暂停，状态“目标已归档”；撤销归档后由用户手动恢复 |
    | 不在（会话或 bot 没了，例如 bot 被删除，[`bots.md`](bots.md) 输出 23） | 条目暂停，状态“目标没了” |
    | 换了 Profile | 照常发；Profile 装没装日程工具只影响 Agent 能不能排 |
    | 只读（Profile 解析不到或用户设的） | 按输出 9 的 `read-only` |
    | 绑了作品、那部作品没打开 | 照常发（`projects://` 会为它取租约，[`workspace/resources.md`](../workspace/resources.md)） |

14. **错过的。** 服务端没在运行、或计时器晚醒（系统休眠、改时钟）时，计划时刻会过去而没发。服务启动时与每次计时器醒来时，从条目上一次处理到的计划时刻往后数到此刻：
    - 过去不到 10 分钟的计划时刻照常发（只是晚了）；
    - 周期条目更早错过的不逐个补：至多数最近 7 天内的，合成一次补发，计划时刻与 `commandId` 用最后一个错过的；正文前加一段固定的话：“（这条日程错过了 N 次，最后一次原定 <本地时刻> <时区>；那时 NeuroBook 没在运行。）”，状态记“错过”；
    - 一次性条目错过 10 分钟以上、7 天以内，发一条：正文前加“（这条日程原定 <本地时刻> <时区>，那时 NeuroBook 没在运行，现在晚了 <时长>。先告诉用户错过了，再看原来的事现在还要不要做：）”；错过 7 天以上的不发，只记“错过”；
    - 补发同样经过输出 7 的判定。
15. **暂停、删除与在途的发出。** 条目暂停或删除时，它这一次还在目标缓冲区里没被取走的话由日程撤回（宿主身份 `remove` 自己排的），记“已撤回”；已经开了一轮的不停。改条目不影响在途的这一次（快照）。一次性条目发出后状态是“已发出”，再经过 7 天自动删除；改成将来的时刻会再发一次。
16. **状态。** `list()` 与界面每条一个状态，按先后取第一个成立的：

    | 状态 | `status` | 条件 |
    |---|---|---|
    | 目标没了、目标已归档 | `target-missing`、`target-archived` | `paused.reason` 是这两个 |
    | 暂停 | `paused` | `paused.reason` 是 `user` |
    | 等你继续、等你处理 | `awaiting-continue`、`awaiting-user` | 上一次发出停在输出 10 的这两行，或输出 12 跳过 |
    | 发送失败、出错 | `send-failed`、`errored` | 上一次的结果是它（带码） |
    | 被取消、被中止、已撤回 | `cancelled`、`aborted`、`withdrawn` | 上一次的结果是它 |
    | 目标忙，已跳过 | `skipped-busy` | 最近一个计划时刻因输出 11 跳过 |
    | 错过 | `missed` | 最近一次是补发，或一次性条目错过 7 天以上 |
    | 已发出 | `delivered` | 一次性条目发过了 |
    | 正常 | `ok` | 其余 |

    “待你确认”另标，与状态并存。每条的上一次结果 `last` 是 `{plannedAt, outcome, code?, missed?}`：`outcome` 取 `delivered`（这一次正常结束）、`awaiting-continue`、`awaiting-user`、`send-failed`、`errored`、`cancelled`、`aborted`、`withdrawn`、`skipped-busy`、`missed`（一次性条目错过 7 天以上、没发）之一；`code` 是出错、发送失败与等你处理时的码；`missed` 是补发时合进来的错过次数（输出 14），只在补发的那一次有。还没处理过任何计划时刻时 `last` 为 null。每个条目另留最近 20 次的结果。
17. **入口。** 消息视图的聊天头右列有日程按钮（时钟图标），排在子代理入口前面（贡献 `agent.headActions`，`show: "when"`，[`agent/contributions.md`](../agent/contributions.md) 输出 27）：有归属的会话（bot 的主对话）总在；普通会话在它是哪个条目的目标时在，否则只在聊天头的“更多”菜单里有“日程”。有待你确认的条目时按钮右上角一个黄点。点按钮从聊天区右边滑出日程抽屉，盖在聊天上，不压暗别处；`Esc` 或再点按钮收起，焦点回到按钮。命令 `nbook.schedule.open` 打开当前对话的抽屉。
18. **列表。** 抽屉顶上是“这个对话”“全部”两页（缺省“这个对话”：目标是当前会话，或当前会话是 bot 主对话时目标是这个 bot）。每条等高、固定两行：第一行名字，名字后是状态（待你确认黄字，后面跟一个“确认”小按钮；上次出错红字；暂停中灰字）；第二行写下一次与重复规则（“全部”页另写目标），出错时第二行换成原因。右边一格只放启用开关（开关是 `paused` 的反面）。点一行打开它的表单。底部是“新建”。没有条目时写“还没有日程”与“新建”。
19. **表单。** 在抽屉里就地打开，左上角回列表：
    - 一次与重复同一张表，顶上切换。一次：日期与时刻。重复：先选每天、每周或自定义（cron），每天是一个时刻，每周是勾星期加一个时刻，自定义是 cron 文本；下面一行淡字写 `preview` 算出来的下一次与时区。
    - 其余字段：名字、提示词、目标（缺省是打开抽屉的对话；可以换成别的 bot 或会话，选择器列全部 bot 与未归档的会话，带搜索）、“她在忙的时候”（缺省“等这一轮做完”，即 `followup`；另一项“插进这一轮”即 `steer`）、时区（缺省是浏览器的时区）。
    - 校验不过时只把出错的框标红，原因写在页脚左边，保存不可用。编辑时页脚左边有“删除”，删除先确认。
    - 保存撞上 `conflict` 时不覆盖：表单上方写“这条日程刚被改过”，给“看最新的”（载入当前的，丢掉这次的改动）与“仍用我的”（以当前的 `revision` 再存）。
20. **内置插件显示名。** 显示名表登记 `nbook.schedule`（“日程”）。界面上日程发出的话照宿主消息的显示：待发消息列表与消息流里是带来源标签的一条（planned：原叫“排队区”），标签是条目名（宿主取 `source.label`，[`agent/conversation.md`](../agent/conversation.md) 输出 48、[`ui/agent-conversation-view.md`](../ui/agent-conversation-view.md) 的“输入框与待处理区”）。
21. **诊断。** 发送失败、放行失败、存储读写失败、目标解析失败各写一条诊断（`schedule.send-failed`、`schedule.release-failed`、`schedule.storage-failed`、`schedule.target-failed`），带条目 id、计划时刻与码；同一条目同一个码 10 分钟内只写一次。

## 状态与转换

一次发出的状态：

| 状态 | 进入 | 离开 |
|---|---|---|
| 该发 | 输出 7 第 5 步写下快照 | 发成 → 在缓冲区；失败 → 重试中或结束 |
| 重试中 | 输出 9 可重试的码 | 发成 → 在缓冲区；放弃 → 结束（发送失败） |
| 在缓冲区 | `send` 成功、话没被取走 | 被取走 → 在跑；被取消、清掉 → 结束；留着 → 按输出 10 |
| 在跑 | 话被取走 | 那一轮收口 → 结束 |
| 结束 | 输出 10 各行 | — |

时序与寿命：

- 条目的改动、到点判定、发出与结果都排进同一条单写者队列：同一个条目不会同时有两次发出在判定；用户与 Agent 同时改同一条，后到的按 `revision` 得 `conflict`。
- 计时器只挂最早的下一个计划时刻，另外至多 60 秒醒一次重算：系统休眠或改了时钟之后，至多晚 60 秒发现，按输出 14 处理。
- 写下快照之后才 `send`：进程在两者之间退出，重启时用快照与同一个 `commandId` 补发，内核按 `commandId` 只受理一次（[`harness/session.md`](../harness/session.md) 输出 17）。
- 启动：后台任务在 `nbook.agent` 与 `nbook.bots` 可用之后开始，先补发停在“该发”与“重试中”的，再接着跟“在缓冲区”“在跑”的，最后按输出 14 数错过的；激活不等它。
- 停止：不再开始新的发出；在途的 `send` 交回之前停的，下次启动按快照补发。

## 副作用与数据

`nbook.schedule` 的插件存储，应用级（`scope: "user"`），不按作品放：

| 记录 | 版本 | 内容 | 上限 |
|---|---|---|---|
| `entries` | 1 | `{entries: ScheduleEntry[]}` | 100 条，1 MiB |
| `deliveries` | 1 | 每个条目：上一次处理到的计划时刻、在途的一次（快照与状态）、最近 20 次的结果 | 1 MiB |

删除条目同时删掉它在 `deliveries` 里的一项。记录读不懂（损坏、版本不认识）时不当成没有条目、不覆盖，写诊断 `schedule.storage-failed`，服务不发任何消息，界面写原因。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `invalid-name`、`invalid-zone`、`invalid-prompt`、`invalid-trigger` | 字段不合（输出 1、2） | 改正后再存 |
| `time-passed` | 一次性的时刻不晚于此刻 | 换一个将来的时刻 |
| `never-fires` | cron 不会再到 | 改写法 |
| `interval-too-short` | 相邻两次不到 5 分钟 | 放宽间隔 |
| `too-many-entries` | 已有 100 条 | 删掉不用的 |
| `target-missing` | 目标会话或 bot 不在 | 换目标 |
| `not-found` | 没有这一条，或调用方看不到它 | 重新 `list` |
| `not-allowed` | Agent 改别人建的条目（输出 4） | 只改 `paused`，或请用户改 |
| `conflict` | `revision` 不是最新的；`detail` 带当前的条目 | 重读再改 |
| `storage-failed` | 插件存储读写失败或记录读不懂 | 看诊断；记录损坏要人处理 |

## 边界与兼容

- 公开接口：远程服务 `nbook.schedule/schedule` 版本 1、服务 `scheduleKey`、四个工具的 id 与参数、码表；合同放在 `nbook/plugins/schedule/shared/contracts`。
- 信任边界：浏览器是用户本人；Agent 只能给自己所在的会话排（输出 4），读过外部内容的会话因此不能给别的会话埋一条周期提示词；来源的 `plugin` 由 `nbook.agent` 盖章，别的插件冒充不了日程。确认过的条目发出的消息才算用户的授权（[`harness/host-kit.md`](../harness/host-kit.md) 输出 13）。
- 回滚：整个插件可以删掉；存储里的记录留着不读。

## 验收与 Smoke

1. 注入时钟。用户经远程建一条“每天 09:00、`Europe/London`”的周期条目，目标是 `lyra`：确认过；拨到 09:00，主对话日志里多一条 `inputQueued`，`by` 是宿主、`source` 是 `{plugin: "nbook.schedule", label, ref: 条目 id, at: 计划时刻, zone: "Europe/London", userAuthored: true}`，`pendingTimeoutMs` 是 1800000；给模型的请求里这条话前面是来源行。
2. 在写下快照之后、`send` 之前结束进程，重启：补发一次；在 `send` 受理之后、记下结果之前结束进程，重启：补发得到 `replayed`，日志里只有一条 `commandAccepted`。
3. 主对话里的 Agent 用 `schedule_add` 建一条：目标是 `lyra`、没确认，界面标“待你确认”；Agent 改它的提示词后用户确认、Agent 再改提示词：确认作废；Agent 删用户建的条目得 `not-allowed`；用户与 Agent 带同一个 `revision` 先后改同一条，后到的得 `conflict`。
4. 每 15 分钟一条，目标在等一个审批：下一次到点记“目标忙，已跳过”；审批 30 分钟到期（内核的 `expired`）后这一轮收口，再下一次照常发。
5. 目标的运行以 `tool-call-loop` 收口、空闲：到点不发，状态“等你处理”；用户发一句话后下一次照常发。宿主消息开的运行以别的码出错收口、话留着：日程放行它，第 4 次出错记“发送失败”。用户在停止菜单选保留待发消息的“停止”后（planned：原写“停止，排队的留着”）：不放行，状态“等你继续”。
6. 服务端停 3 小时（拨时钟）后启动：每小时一次的条目合成一次补发，正文前写错过 3 次；一次性条目错过 2 小时，发一条说明错过的；错过 8 天的不发、记“错过”。
7. 夏令时：`Europe/London`、`30 1 * * *` 在 2027-03-28 的计划时刻是 UTC 01:00，2027-10-31 只有 UTC 00:30 一次；`*/30 1 * * *` 在 2027-10-31 到三次。
8. 目标会话归档后到点：条目暂停、状态“目标已归档”，不发；撤销归档后不自动恢复。
9. （e2e）消息视图开着星璃：聊天头有日程按钮；打开抽屉，新建“每周一 9 点”的条目，淡字写出下一次；保存后列表里一行、开关开着；关掉开关是暂停；Agent 建的条目显示“待你确认”，点“确认”后消失；删除要确认。

Smoke：`packages/neuro-book/src/plugins/schedule/` 的插件测试（真实内核、真实 `nbook.agent` 与 `nbook.bots`、本机假端点、注入时钟）。

## 证据

- 批准依据：[提案：NeuroBook 的 bot](../../proposals/neurobot.md)（2026-11-18 接受）第四节第 6、7、11 小节与决策记录（2026-11-18 各项、2026-11-30“等用户的期限随日程一起做”）；界面照 [w00043 t03](../../../.agents/works/w00043-neurobot/tasks/t03-web-design/README.md) 的决定 19、20、24；cron 库选型与入口位置见 [w00043 t10](../../../.agents/works/w00043-neurobot/tasks/t10-schedule/README.md)。
