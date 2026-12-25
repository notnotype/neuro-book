---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: bots.main-conversation
owners:
  - nbook.bots
---

# bot 的主对话

## 目标与非目标

每个 bot 有一条常驻的主对话：用户不开、不切，`nbook.bots` 在服务端建它、持有它，浏览器只经远程方法拿到它的会话 id。主对话是一个普通的 Agent 会话，会话头带归属，靠压缩维持长度。

不承诺：

- 服务端重启后不自动接着跑被中断的那一轮，等用户点继续。
- （planned：删除，由输出 8 取代）等用户的事项没有期限，到点不会自己结算。
- 主对话不绑作品，`project://` 不可用。设定等作品相关的工具用 `project` 参数指明哪本书（[`canon.agent-tools`](../canon/agent-tools.md) 输出 27），文件类工具用 `projects://<短名>/…`。
- 第一版只量打开耗时，不做检查点快照与按窗口取历史；重新装配的耗时不量。
- 主对话能不能写（只读、日志损坏）以会话自己的快照为准，bot 服务不另报（bot 的 Profile 不能用除外，见输出 10）；只读解除时没有推送，要重取快照才知道。持有中日志写失败（`log-broken`）后，要重启服务端才能恢复。
- 界面（bot 视图、头像）不在这里，见 [`view.md`](view.md)；这里只给未读数与“看到”的位置（输出 7）。
- 删除 bot 不删主对话的日志：日志与它派出的子会话原样留在会话库里，仍不进会话列表（[`agent/sessions.md`](../agent/sessions.md) 输出 25）；新建的 bot 不会接手它（[`bots.md`](bots.md) 输出 22），从会话 id 进它的入口盖“找不到这个 bot”（[`agent/conversation.md`](../agent/conversation.md) 输出 53）。
- 主对话一直用 bot 记录里的 Profile，用户在“Bot”页换岗位时才换（输出 11）。Profile 不能用时 bot 不可用（输出 10），不自动换成别的兜底。同一个 key 的 Profile 升版本不算换 Profile（输出 10）。
- 已知限制：
  - 持有时会话换不到记录里的 Profile（写不进日志等，输出 11）时，“持有后”的几行看的是会话实际用的那个，与“目录里”的几行可能不同，到下一次持有再换。
  - 持有后的只读是会话此刻的状态：Profile 回来时会话若还开着（不可用之后还没空闲关闭），内核重新装配做完之前读到的快照仍是只读，bot 仍记不可用；要重开才恢复的（打开时就解析不到、缺工具）要等会话空闲关闭。两种都到下一次目录变化、`ensureMain`（聊天区的“重试”、“Bot”页）才重判，不为它定时重试。
  - 岗位 Profile 把一个声明为 `foreground` 的工具列为必需时，bot 的主对话永远拿不到它（[`agent/contributions.md`](../agent/contributions.md) 输出 4），这个 bot 实际用不了：目录照样是 `ok`，第一次运行得 `tools-missing` 后记不可用；会话空闲关闭后 `ensureMain` 重开得到不是只读的快照，会再推 `held`，下一次运行又变回不可用。不为这种配错的 Profile 另算工具集。
  - 目录没有变化而解析从失败变成成功（例如提供方第一次激活失败、第二次成功）时不自动恢复，到下一次目录变化或 `ensureMain` 才恢复。

## 术语与参与者

- **主对话**：一个 bot 的常驻会话，会话头 `owner` 是 `{plugin: "nbook.bots", id: <bot id>}`。
- **持有**：`nbook.bots` 经 `agentKey.hold` 拿着主对话的引用，会话因此不会空闲关闭（[`agent/sessions.md`](../agent/sessions.md) 输出 24）。
- **bot 的 Profile**：bot 记录里的 `profile`（[`bots.md`](bots.md) 输出 6）。**不可用**：bot 的 Profile 不能用（输出 10），这时主对话不打开、不持有。

## 输入与前置条件

- 远程方法 `ensureMain({botId})` → `{sessionId}`（服务 `nbook.bots/bots`，[`bots.md`](bots.md) 输出 7）。
- 依赖：`agentKey` 的 `header`、`create`（带 `owner`）、`hold`（[`agent/sessions.md`](../agent/sessions.md) 输出 23–28）；`profiles()` 与 `onProfilesChanged`（同一份输出 33）。

## 输出与可观察行为

1. 主对话的 id 是 `bot-<bot id>`。`ensureMain({botId})` 幂等，按顺序：
   1. 已持有就直接交回；
   2. 读会话头（不打开会话）：会话在、`owner` 是这个 bot 时去持有（输出 2）；会话在、`owner` 不是这个 bot 时得 `owner-mismatch`，不打开、不改动那个会话；
   3. 会话不在时建它：Profile 是 bot 记录里的 `profile`，`owner` 的 `id` 是 bot id，没有主项目；建时得 `session-exists`（别处刚建了）就回到第 2 步。

   交回 `{sessionId}` 时已经持有它。同一个 bot 的并发 `ensureMain` 串行，后到的交回同一个结果。会话头读不懂（`log-corrupt` 等）时交回那个码，不当成会话不在。第 1 步之前先按输出 10 判 bot 能不能用，不可用时得 `bot-unavailable`，后面几步都不做；持有之后按输出 10 再判一次。bot 删除之后（[`bots.md`](bots.md) 输出 23 第 5 步起）`ensureMain` 得 `unknown-bot`，不读会话头、不建、不持有。
2. 持有：后台任务（[`bots.md`](bots.md) 的“时序与寿命”）对每个已建的 bot（先按输出 10 判能不能用，不可用的记 `unavailable`、不读会话头）先读会话头，主对话在、归属对时调 `hold`；还没有主对话的等 `ensureMain`；归属不对的记 `failed{code: "owner-mismatch"}`。持有到 `nbook.bots` 停止。`hold` 得 `session-busy` 时每 5 秒重试；别的码记进状态（输出 3），下一次 `ensureMain` 再试。
3. 主对话的持有状态随 `list()` 交回、变了推 `botsChanged`：

   | 状态 | 含义 |
   |---|---|
   | `{state: "none"}` | 还没建 |
   | `{state: "opening"}` | 正在建或打开 |
   | `{state: "held"}` | 已持有 |
   | `{state: "failed", code}` | 没能持有：`header`、`create`、`hold` 交回的码，或 `owner-mismatch` |
   | `{state: "unavailable", code, profile, problem?}` | bot 不可用（输出 10）：`code` 是原因，`profile` 是 bot 的 Profile 的 key，`problem` 是 Profile 目录给的原因（有才带） |

   `held` 只说明会话开着、被持有；会话是不是只读（例如 Profile 解析不到）、日志有没有损坏，看会话的快照与状态帧（[`agent/sessions.md`](../agent/sessions.md)）。Profile 不能用报 `unavailable`（输出 10），不再以只读的 `held` 出现（输出 10 的已知限制除外）。
4. （已删除）
5. 归属的后果按 [`agent/sessions.md`](../agent/sessions.md)：主对话不进会话列表，它派的子代理也不进（输出 25）；`rewind`、`switchBranch`、`archive` 得 `owned-session`（输出 26）；子代理与 fork 出来的会话没有归属。用户在主对话里发话照常走 `send`，可以带 `settlePending: "deny"`（输出 27）。`changeProfile` 同样得 `owned-session`（同一份输出 26）。
6. 长会话的指标：`hold` 实际打开了会话（不是复用已开的）时写一条诊断 `bots.main-opened`（info），带事件数（快照的 `head`）与打开耗时（会话表执行这次打开的时长，毫秒）；超过 2,000 毫秒时另写 `bots.main-open-slow`（warning）。重试的等待不算进耗时；刚由 `ensureMain` 建出来的会话已经开着，不记。
7. **未读与看到。** 计数消息是主对话里一次模型回复的最终那一条（`assistant` 事件里不带工具调用的；中间调工具的几条不算）。“看到”是一个日志 seq，每个 bot 一份，存在 `nbook.bots` 的插件存储（`bots-seen`，应用级），几个窗口共用，只进不退：
   - `list()` 的项带 `unread`（“看到”之后的计数消息数）、`latestSeq`（最新一条计数消息的 seq，没有未读时等于 `seenSeq`）、`seenSeq`；持有主对话、数完之前 `unread` 为 null；
   - 持有之后先订阅日志帧、再从“看到”之后读日志补数，按 seq 去重；之后每来一条计数消息推一次 `botsChanged`；补数失败写诊断 `bots.unread-failed`，`unread` 留在 null；
   - 远程方法 `markSeen({botId, through})` → `{seenSeq}`：`through` 截到 `latestSeq`，比已存的小时不动；`unknown-bot`；存储写不了得 `storage-failed`，记录读不懂时重写它；
   - 按 seq 算：有归属的会话不改写历史（[`agent/sessions.md`](../agent/sessions.md) 输出 26），seq 在当前路径上只增不减。
8. （planned）**等用户的期限。** 主对话缺省 30 分钟（[`agent/sessions.md`](../agent/sessions.md) 输出 31）：每次持有成功（含刚建出来的），以固定的 `commandId` `bot-pending-timeout-<bot id>` 经主对话的 `changeSettings` 写 `{core: {pendingTimeoutMs: 1800000}}`。第一次真的写下；之后同一个 `commandId` 只交回第一次的结果（[`harness/session.md`](../harness/session.md) 输出 17），所以用户之后改的值不会被盖掉，这个版本之前建的主对话在下一次持有时补上。写不进（只读、日志损坏等）时写诊断 `bots.pending-timeout-failed`（带码），持有照样成功，下一次持有再试。期限在设置页里怎样改不在这里。
9. **主对话只有会话头。** 持有得 `session-incomplete`（上次建到一半留下的旧日志，[`agent/sessions.md`](../agent/sessions.md) 输出 32）时，`ensureMain` 照第 3 步建一次，Profile 用会话头里写着的那个（bot 可能换过岗位）：与会话头对上就补成完整的会话，再去持有，持有后按输出 11 换成记录里的；对不上、会话头里的 Profile 已经没有了，或这次建仍得 `session-incomplete` 时交回 `session-incomplete`，不再循环，文件不动。后台持有得到它时记 `failed{code: "session-incomplete"}`，下一次 `ensureMain` 再试。
10. **bot 必须能用它的 Profile。** 主对话只用 bot 的 Profile；它解析不到或装配不了时 bot 不可用，主对话不打开，`nbook.bots` 也不替主对话换 Profile。Profile 摆不摆人设与记忆的槽不影响能不能用（[`memory.md`](memory.md) 输出 5）。
    - 判定：按表的顺序取第一个符合的，`code` 是原因。“目录里”只看 Profile 目录（`agentKey.profiles()`，[`agent/contributions.md`](../agent/contributions.md) 输出 7、8），在读会话头之前判；目录里状态是 `error` 的（用户级 Profile 这次打包失败、继续用上一次的包）算能用。“建”看建主对话的结果。“持有后”指每次持有成功之后读一次主对话的快照：实际打开的、复用已经开着的、刚建出来的都算。

      | `code` | 什么时候 |
      |---|---|
      | `unknown-profile` | 目录里没有这个 key；建得 `unknown-profile`；持有后快照只读、原因是 `unknown-profile` |
      | `profile-unavailable` | 目录里这一项的状态是 `unavailable`（`problem` 照抄目录给的原因）；持有后快照只读、原因是 `tools-missing`（`problem` 为 `{code: "tools-missing"}`） |
      | `profile-invalid` | 建得 `profile-invalid`；持有后快照只读、原因是 `dependency-missing` |

      快照只读的别的原因（`reassembly-failed`，宿主重新装配时出错）不算 Profile 不能用：照输出 3 是 `held`，会话自己显示只读。快照读不到时这一次按能用算（只少这一次检查）。

      持有后先判、判过才算持有：`hold` 成功之后先订阅主对话的帧、再读快照判定，判出不可用就放掉这次的持有、记 `unavailable`，其间不推 `held`、不开始数未读、不写 `bots.main-opened`；判过能用才推 `held`。从 `unavailable` 重新判定的过程中状态停在 `unavailable`，不推 `opening`：离开 `unavailable` 的转换都是判过的结果。
    - 不可用时：持有状态是 `unavailable`（输出 3）；`ensureMain` 得 `bot-unavailable`，详情同状态里的 `{code, profile, problem?}`；后台任务不打开。持有后才看出来的，放掉这次的持有。
    - 持有中：`nbook.bots` 订阅主对话的帧，收到上表三种只读原因的诊断帧时重读快照、照表再判；所以持有中运行发现缺工具、Profile 热更新后装配不了，同样变成不可用。
    - 已持有时变成不可用（目录变了，或上一条）：放掉持有，退订帧，不再跟主对话的日志数未读，`unread`、`latestSeq`、`last` 停在放掉之前的值，恢复持有后新一轮补数完成之前也照旧显示这份；正在补的未读这一轮作废，结果不再计入；会话按空闲规则关闭（[`agent/sessions.md`](../agent/sessions.md) 输出 6）。
    - 重判：`nbook.bots` 经 `agentKey.onProfilesChanged`（[`agent/sessions.md`](../agent/sessions.md) 输出 33）在目录每次变化之后对每个 bot 重判一次，与 `ensureMain` 排在同一条链上（输出 1）：不可用的变成能用时照输出 2 去持有已有的主对话（还没建的回到 `none`，等 `ensureMain`），持有之后照输出 7 重新补数；已持有的变成不可用时照上一条放掉；只重判不可用的与已持有的，别的状态（`none`、`opening`、`failed`）不因目录变化重试（目录通知也来自工具与扩展的发布、撤回，`failed` 的主对话每次重试都要整份回放日志），等下一次 `ensureMain`。`ensureMain` 每次都重判，不沿用上一次的结论。持有后与持有中重判时读快照失败，这一次按能用算，写诊断 `bots.main-snapshot-unreadable`（带 bot id 与码）。
    - 别处换不了 Profile：主对话的 `changeProfile` 得 `owned-session`（输出 5），只有 `nbook.bots` 自己能换（输出 11）。
    - 同一个 key 的 Profile 升了版本不算换 Profile：打开主对话时内核发现装配变了，自己写一条 `profileChanged`（原因 `code-updated`）换上新版本，`nbook.bots` 不参与，bot 记录、会话头与持有状态不变；这不是 `changeProfile`，不受 `owned-session` 拦。历史、压缩摘要与人设、记忆槽的快照不因此变（[`bots.md`](bots.md) 输出 3 的“同 key 升版本”）。
11. **岗位以 bot 记录为准。** 换岗位（[`bots.md`](bots.md) 输出 33）时已持有的主对话当场换。每次持有成功之后，快照里会话用的 Profile 与 bot 记录的不同，就先换成记录里的（[`agent/sessions.md`](../agent/sessions.md) 输出 40），再按输出 10 判：记录里的 Profile 没有了是 `unknown-profile`，装不起来是 `profile-invalid`。别的原因没换成（正在回复、日志写不进去）时写诊断 `bots.main-profile-not-switched`，照会话现在的样子持有，下次持有再换。会话头里的 Profile 仍是建它那时的，不改。

## 状态与转换

持有状态（输出 3）的转换：`none` →（`ensureMain`）→ `opening` → `held` | `failed`；`failed` →（下一次 `ensureMain`）→ `opening`。启动时后台任务把已有主对话的 bot 从 `none` 带到 `opening`。任何状态 →（判出不可用，输出 10）→ `unavailable`；`unavailable` →（目录变化或 `ensureMain` 后判出能用）→ `held` | `failed`，还没有主对话的 → `none`；判定过程中不经过 `opening`。

时序与寿命：

- `ensureMain` 交回时主对话已持有；之后浏览器订阅它的帧与发指令走 `nbook.agent/sessions`。
- `nbook.bots` 停止时放掉全部持有（[`bots.md`](bots.md) 的“时序与寿命”）。服务端停止时 `nbook.agent` 同时在停，照 [`agent/sessions.md`](../agent/sessions.md) 输出 14 按 `interrupted` 关闭会话，持有不推迟关闭，之后的 `release()` 什么都不做（输出 24）。停止期间到的 `ensureMain` 得通道的 `unavailable`；已经在途的，封住之后得 `provider-error`。
- 服务端重启后，被中断的运行在打开主对话时照会话的恢复以 `interrupted` 收口，不自动接着跑。
- 目录变化的通知到达时 `profiles()` 已是新的目录（[`agent/sessions.md`](../agent/sessions.md) 输出 33）；重判排在这个 bot 的链上，在它之前到的 `ensureMain` 先做完。持有状态变成 `unavailable` 时已经放掉持有，推出的 `botsChanged` 里是新状态。
- 删除 bot（[`bots.md`](bots.md) 输出 23）：主对话这时有运行（在跑，或在等用户批准、回答）时，`nbook.bots` 以用户的身份停下这一轮（[`agent/sessions.md`](../agent/sessions.md) 输出 21 的 `asUser`），缓冲区里排着的话一并清掉，再写删除标记；没有运行时这一步不打开主对话。写下删除标记之后让它退役，没打开的先打开，之后不再运行。
- 删除与 `ensureMain`、后台持有：退役与放掉持有排在这个 bot 的同一条链上（输出 1），在它之前已经开始的 `ensureMain` 与重判先做完，之后的 `ensureMain` 得 `unknown-bot`；`session-busy` 的重试随之取消，迟到的持有立即放掉。删除之后不再持有这个 bot 的主对话、不再数它的未读，`list()` 里没有它。
- 启动时用户级 Profile 可能还没打包好（目录里还没有它），用它的 bot 先记 `unavailable{code: "unknown-profile"}`；打包好、目录变化之后照输出 10 重判，不用重启。

## 副作用与数据

主对话存在 `nbook.agent` 的会话库里：`<状态根>/agent/sessions/bot-<bot id>/`，会话头带 `owner`。`nbook.bots` 不另存主对话的数据。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `owner-mismatch` | 会话库里已有同 id 的会话，但不归这个 bot | 不自动处理；告诉用户，由用户决定 |
| `unknown-bot` | 没有这个 bot；bot 已删除 | 重新 `list()` |
| `session-incomplete` | 主对话只有会话头，按 bot 记录的参数补不上（输出 9） | 告诉用户；文件原样保留 |
| `bot-unavailable` | bot 的 Profile 不能用（输出 10），详情 `{code, profile, problem?}` | 告诉用户原因；Profile 回来、目录变化之后状态自动恢复，再调 `ensureMain` 也会重判 |
| `session-busy`、`log-corrupt`、`log-broken` 等 | `header`、`create`、`hold` 的码（[`agent/sessions.md`](../agent/sessions.md)） | 按状态里的码说明；`ensureMain` 再试，`log-broken` 要重启服务端 |

## 边界与兼容

- 公开接口：远程方法 `ensureMain` 与持有状态的形状；主对话的 id 规则 `bot-<bot id>`。持有状态多了 `unavailable`、`ensureMain` 多了 `bot-unavailable`，远程服务升版本（[`bots.md`](bots.md) 输出 7）。
- 信任边界：浏览器是用户本人；主对话的 `owner` 只有 `nbook.bots` 建得出（[`agent/sessions.md`](../agent/sessions.md) 输出 23）。

## 验收与 Smoke

1. 全新的状态根启动：`list()` 里 `lyra` 的主对话是 `none`，没有 `bots.main-opened`。经远程调 `ensureMain`：建出 `bot-lyra`，会话头 `owner` 是 `{plugin: "nbook.bots", id: "lyra"}`，Profile 是 `nbook.bots.companion`，状态 `held`；并发两次交回同一个 id；不在会话列表里。同一个状态根重启、不调 `ensureMain`：后台任务重新持有它，状态 `held`，有一条 `bots.main-opened`。
2. 会话库里预先有一个 id 为 `bot-lyra`、不归它的会话（带没收口的运行）：后台任务与 `ensureMain` 都得 `owner-mismatch`，那个会话的日志字节不变。
3. 用户在主对话里等审批时带 `settlePending: "deny"` 发一句：审批以 `deny` 结算，bot 接着处理这句话；远程 `rewind` 得 `owned-session`。
4. 重启后冷打开的耗时（注入时钟）恰好超过 2,000 毫秒：有 `bots.main-open-slow`，事件数是快照的 `head`；另一个调用方先打开、`hold` 复用时不记。
5. （planned）全新的状态根里 `ensureMain` 建出主对话：快照里 `pendingTimeoutMs` 是 1800000；远程把它改成 600000 后重启、重新持有：仍是 600000，日志里只有一条 `bot-pending-timeout-lyra` 的 `commandAccepted`；预先放一个没有这条设置的旧主对话，持有后是 1800000。
6. 状态根里预先放一个只有会话头、`owner` 是 `lyra` 的 `bot-lyra`：启动后后台持有记 `failed{code: "session-incomplete"}`；`ensureMain` 补成完整的会话并持有，状态 `held`。会话头里的 Profile 与 bot 记录不同时 `ensureMain` 得 `session-incomplete`，只建一次，文件字节不变。
7. bot `lyra` 的记录里的 Profile 改成用户级 Profile `user.writer`（状态根里还没有它的文件）：启动后 `list()` 里主对话是 `unavailable{code: "unknown-profile", profile: "user.writer"}`，没有 `bots.main-opened`，`bot-lyra` 不在会话库里；`ensureMain` 得 `bot-unavailable`。写进 `user.writer` 的文件：不调 `ensureMain`，状态回到 `none`；`ensureMain` 建出主对话并持有，第一次请求里人设与常驻记忆照岗位 Profile 的槽位摆放出现（[`memory.md`](memory.md) 输出 5）；远程与同进程视图上的 `changeProfile` 得 `owned-session`、日志不变。删掉 `user.writer` 的文件：状态变成 `unavailable`、持有放掉，`unread` 不变，空闲 30 秒后会话关闭；放回文件：状态回到 `held`、快照不是只读。另一个状态根：已有主对话的 bot 的岗位 Profile 由测试插件交出、它的入口这次激活失败（目录里是 `ok`、解析不到）：后台持有后记 `unavailable{code: "unknown-profile"}`；不推进时钟紧接着调两次 `ensureMain`，复用还开着的会话，两次都得 `bot-unavailable`，`list()` 里的未读与最后一句不变，`botsChanged` 没有推过 `held` 与 `opening`。再一个：岗位 Profile 把一个声明为 `foreground` 的工具列为必需（bot 的主对话拿不到这类工具，[`agent/contributions.md`](../agent/contributions.md)），先断言目录里是 `ok`、主对话 `held`，发一句话，这次运行得 `tools-missing` 之后状态变成 `unavailable{code: "profile-unavailable"}`、持有放掉。
8. **岗位 Profile 升版本后重新持有。** 同一个状态根里，先用旧版本的岗位 Profile（同 key）建 bot、对话两轮、压缩一次、`/reload` 一次，关掉；再用新版本的岗位 Profile 起：主对话 `held`；日志里 `profileChanged` 多且只多一条，原因 `code-updated`、`from` 是旧哈希、装配清单是新的，会话头与建会话时的那条不变；人设与记忆两个槽与关掉之前逐字相同；压缩摘要与旧轮还在，下一次请求里历史部分与旧请求的前缀逐块相同；`nbook.bots` 没有写任何别的数据（bot 记录、会话头的 Profile 不变）。

Smoke：`packages/neuro-book/src/plugins/bots/` 的插件测试（真实内核、真实 `nbook.agent`、本机假端点）。

## 实现合同

- **公开入口**：`nbook/plugins/bots/shared/contracts`（远程合同 `botsContract` 的 `ensureMain`、`markSeen`、`list` 与 `MainState`、`BotItem`，`mainSessionId`）。
- **owner 与依赖方向**：`nbook.bots` 的服务端入口持有主对话的持有与未读；经 `agentKey` 的 `header`、`create`、`hold` 用 `nbook.agent`（[`agent/sessions.md`](../agent/sessions.md) 输出 23–28）；`nbook.agent` 与 nb-harness 内核不认识 bot，只提供会话头的 `owner` 与持有。
- **关键不变量**：
  - 同一个 bot 的 `ensureMain` 与后台持有排成一条链：并发的依次跑，后到的看到已持有就交回同一个结果，只 `hold` 一次（输出 1，`backend/main.test.ts`）。
  - 先读会话头再决定建还是持有：会话在而 `owner` 不是这个 bot 时得 `owner-mismatch`，不打开、不改动；读不懂的会话头不当成会话不在（输出 1、2，`bots.test.ts`“主对话验收 2”、`backend/main.test.ts`）。
  - 持有到 `nbook.bots` 停止：`session-busy` 每 5 秒重试，别的码记进状态、不排重试，停止信号之后不再重试、迟到的持有立即放掉（输出 2，`backend/main.test.ts`）。
  - 打开耗时只算实际打开的那一次，复用已开的与重试的等待不记（输出 6，`backend/main.test.ts`）。
  - 未读只数最终回复、按 seq 算，“看到”只进不退，存在插件存储里、重启后照样数出来（输出 7，`bots.test.ts`“主对话的未读”）。

## 证据

- 批准依据：同一个 key 的 Profile 升版本不算换 Profile（输出 10 的一条、验收 8）依据开发者 2026-12-03、2026-12-07 在 [w00043 t31](../../../.agents/works/w00043-neurobot/tasks/t31-lyra-profile/README.md) 的决定。
- 批准依据：[提案：NeuroBook 的 bot](../../proposals/neurobot.md)（2026-11-18 接受）第四节第 5、7 小节与 2026-11-19 的决策记录；[w00043 t06](../../../.agents/works/w00043-neurobot/tasks/t06-main-conversation/README.md) 的决定与设计审查的处理；未读与看到（输出 7）见 [w00043 t15](../../../.agents/works/w00043-neurobot/tasks/t15-messages-view/README.md)；开发者 2026-11-20 批准晋升为 `implemented`，逐句核对后晋升（[核对处理](../../../.agents/works/w00043-neurobot/tasks/t06-main-conversation/evidences/promotion-check-disposition.md)）。；输出 8 的期限（planned）见提案 2026-11-30 的决策记录与 [w00043 t10](../../../.agents/works/w00043-neurobot/tasks/t10-schedule/README.md)；主对话只有会话头（输出 9、验收 6）依据 [w00043 t17](../../../.agents/works/w00043-neurobot/tasks/t17-kernel-review-followups/README.md) 第 6 条的方案，开发者 2026-11-30 选推荐，2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。bot 必须能用它的 Profile（输出 10、验收 7，取代输出 4）依据开发者 2026-12-01 的决定（[w00043 t09](../../../.agents/works/w00043-neurobot/tasks/t09-bot-memory/README.md) 的“决定”）；能不能用只看 Profile 能否解析与装配、不看人设与记忆的槽摆没摆，依据同日“人设与常驻记忆改为官方槽位”的决定；开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。删除 bot 时的主对话（“不承诺”的相关条、输出 1 与“时序与寿命”的相关句）：开发者 2026-12-02 的决定（[w00043 t30](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/README.md) 的“决定”2、6）与 [t30 计划](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/plan.md)第 3 稿；开发者 2026-12-03 批准晋升，逐句核对见 w00043 t30 的 [`evidences/promotion-check-back.txt`](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/evidences/promotion-check-back.txt)、[`promotion-check-front.txt`](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/evidences/promotion-check-front.txt)，补测见 [`promotion-tests.txt`](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/evidences/promotion-tests.txt)。
- 实现入口：[`backend/main.ts`](../../../packages/neuro-book/src/plugins/bots/backend/main.ts)（`ensureMain`、持有、指标，不可用的判定与重判；删除时停下运行、放掉持有、之后的 `ensureMain` 得 `unknown-bot`）、[`backend/bots.ts`](../../../packages/neuro-book/src/plugins/bots/backend/bots.ts)（目录变化时逐个 bot 重判）、[`backend/unread.ts`](../../../packages/neuro-book/src/plugins/bots/backend/unread.ts)（未读与看到）、[`backend/plugin.ts`](../../../packages/neuro-book/src/plugins/bots/backend/plugin.ts)（远程服务）、[`shared/contracts.ts`](../../../packages/neuro-book/src/plugins/bots/shared/contracts.ts)；会话头归属与持有在 [`agent/backend/agent.ts`](../../../packages/neuro-book/src/plugins/agent/backend/agent.ts) 与 nb-harness 的 [`kit/sessions/table.ts`](../../../packages/nb-harness/src/kit/sessions/table.ts)
- 合同测试：[`bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)（输出 1–7 与验收 1–3；输出 7 是“主对话的未读”；删除后主对话日志原样、新 bot 不接手它，在“新建与删除 bot”一组）、[`backend/main.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/main.test.ts)（输出 1–3、6 与时序与寿命，删除时的停止与放掉持有）、[`backend/service.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/service.test.ts)（启动先后）；验收 3 的 `owned-session` 在 `bots.test.ts`，`settlePending` 的结算由 [`agent/sessions.test.ts`](../../../packages/neuro-book/src/plugins/agent/sessions.test.ts)（输出 27）与 nb-harness 的 [`kernel/run/interaction.test.ts`](../../../packages/nb-harness/src/kernel/run/interaction.test.ts)（验收 16）守住；验收 4 的耗时口径在 `backend/main.test.ts`（输出 6）；输出 9 与验收 6 在 `bots.test.ts`（“主对话输出 9、验收 6”）与 `backend/main.test.ts`（输出 9）；输出 10 的同 key 升版本与验收 8 在 `bots.test.ts`（“星璃岗位”一组里的“main-conversation 验收 8、bots 验收 10”）；输出 10 与验收 7 在 `bots.test.ts`（“主对话输出 10、验收 7”的三条与“持有后先判”）、`backend/main.test.ts`（判定表、持有后先判、重判）、[`backend/unread.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/unread.test.ts)（不可用时未读冻结）与 `backend/service.test.ts`（目录变化的订阅与重判）；`changeProfile` 得 `owned-session` 另见 `agent/sessions.test.ts`（输出 26）
- Smoke：[`bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)（真实内核、真实 `nbook.agent`、本机假端点）
