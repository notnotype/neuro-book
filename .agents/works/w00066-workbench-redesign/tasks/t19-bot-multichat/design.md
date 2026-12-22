# Bot 多场聊天与派出的会话：设计稿

状态：第 2 稿，已按独立审查（[`evidences/design-review-opus.txt`](evidences/design-review-opus.txt)，25 条）改过，逐条处理见 [`evidences/design-review-disposition.md`](evidences/design-review-disposition.md)。只定数据、接口与行为；界面外观另有人画（t15 的 `.local/ide-finish/bots`），这里只列界面要的数据与操作（第十二节）。Spec 改动只写成第九节的草案，不动 `implemented` 的正文。

依据：开发者 2026-12-20 的原话与两次选择（“改，和 Orca 一样”“单独一个视图”），以及随后的补充：每个 Bot 有一场主聊天，平时只看 Bot 和主聊天、不用展开，在主聊天里就能操作派出去的会话；别的聊天想要的人才开；另有一份独立的会话列表；主聊天一直在、删不掉，现有主对话直接当主聊天，没指定去处的提醒和日程都落到它。

文中标“从代码推断”“未验证”的，实现切片开工前先跑探针。

## 一、当初为什么只要一条，现在还成不成立

“一个 bot 一条主对话”来自 [提案：NeuroBook 的 bot](../../../../../docs/proposals/neurobot.md) 第四节。逐条看：

| 当初的理由 | 出处 | 现在 | 对多场聊天的含义 |
|---|---|---|---|
| 不轮换：一直写下去、靠压缩，不按周期开新会话接力 | 第 1 小节 | 成立 | 它反对“用新会话接替旧会话”，不反对“同时有几场”。主聊天照旧不轮换，副聊天也不轮换 |
| 有归属的会话不改写历史（重试旧消息让叶子退回去，之后的日程落到旁支） | 第 5 小节 | 成立 | 所有聊天都有归属，同样拒绝 `rewind`、`switchBranch`、`archive`、`changeProfile` |
| 主对话不绑作品（切书时上下文与权限都要跟着换） | 第 5 小节 | 对主聊天成立 | 理由针对“一条会话跟着窗口换书”；副聊天开时定书、之后不换不触发它（第五节，第一版推荐不做） |
| 记忆只许主对话写（挡住读过外部内容的会话直接写长期记忆） | 第 9、10 小节 | 部分成立 | 要挡的是“不是 bot 本人”的会话。几场聊天都是 bot 本人、用户直接在对话，划进同一个信任域；子代理、fork、别的 bot 照旧只读。代价：注入面从 1 场变成 N 场（第三节） |
| 日程工具只能给自己所在的会话排（读过外部内容的会话不能给别的会话埋持久的周期提示词） | 第 13 小节、第 6 小节 | 成立 | 副聊天里 bot 自己排的日程缺省落它自己，不落主聊天（第四节；第十节问题 1） |
| “本会话都批准”就等于对这个 bot 一直有效，不另设“按 bot 记住” | 第 7 小节 | 不再成立 | 多场之后它只管这一场。第一版接受，不加“按 bot 记住”；要全 bot 生效写审批规则 |
| 浏览器不建主对话、id 由 bot id 定，崩溃不多出一个 | 第 5 小节 | 成立 | 新聊天沿用：先写记录、再按记录里的 id 建会话（第二节） |
| 长会话先量：98,667 条事件打开 1,140 ms、堆增 105 MB；持有的会话不空闲关闭 | 第三节、第 5 小节 | 成立且更要紧 | 只持有主聊天（第六节） |

结论：没有一条要求“只能一条”。会被打破的是“本会话都批准等于按 bot 记住”、写授权的判断方式（会话 id 等于 `bot-<bot id>`），以及浏览器端“一个归属方只有一场对话”的假设（第二节第 6 条）。

参考 Orca：协调者是一个身份，worker 在单独的列表里，worker 的提问、升级与完工回到协调者，协调者能看、回、停。对应到这里：bot 是身份，主聊天是协调者的终端，派出的会话是 worker（现有的子代理），回执是 `worker_done`，停靠区里的待批事项是升级。不同的是 Orca 的协调者能替任何 worker 回话；我们的内核按“具体哪个父会话”认人（第七节第 4 条），所以主聊天的代管走用户身份，不走 bot 身份。

## 二、聊天的身份与生命周期

### 1. 身份

- **聊天** = 一个归属这个 bot 的会话。会话头 `owner` 仍是 `{plugin: "nbook.bots", id: <bot id>}`，几场聊天同一个 `owner`。
  - 依据：服务端按 `owner` 认 bot 的几样对新聊天自动成立：`bot://` 改写、人设与记忆两个槽、会话列表排除、`owned-session` 拦截（[`harness/session.md`](../../../../../docs/specs/harness/session.md) 输出 25、[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 25、26、[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 输出 3、5）。
  - 不自动成立的：浏览器端的归属提供者按 `owner` 认“联系人”、每个联系人只有一个“看到”（第 6 条，审查第 1 条）；服务端的写授权按会话 id（第三节第 1 条）。
- **聊天 id**：`main` 是主聊天；别的 `c<序号>`，每个 bot 自己数，删了不复用。聊天 id 与会话 id 分开存，不从会话 id 解析（bot id 可以带 `-`；也给外部 Agent 留位置，第八节）。
- **会话 id**：主聊天仍是 `bot-<bot id>`；副聊天 `bot-<bot id>.c<序号>`（bot id 只有 `a`–`z`、`0`–`9`、`-`，[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 22；会话 id 允许 `.`，`nb-harness` `kernel/log/validate.ts` 的 `SESSION_ID`）。
- **聊天记录**：`nbook.bots` 插件存储 `bot-chats`（应用级），每个 bot 一项 `{nextSeq, chats: [{chatId, sessionId, createdAt, folded, project, phase}]}`，`phase` 是 `creating`、`active`、`removing`。主聊天不写进记录，永远隐含存在。标题用会话自己的标题。记录逐项校验：一项读不懂只让那一场不可用并写诊断，不连累别的聊天与别的 bot（审查第 18 条）。

### 2. 操作

| 操作 | 远程方法（`nbook.bots/bots` 升一版） | 行为 |
|---|---|---|
| 列出 | `chats({botId})` → `[{chatId, sessionId, title, folded, project, unread, seenSeq, latestSeq, last, activity, dispatched}]`，事件 `chatsChanged({botId})` | 主聊天第一项；其余按最近消息倒序。`activity` 是 `idle`、`running`、`waiting`（自己在等用户）；主聊天另带持有状态（现有 `main`）。`dispatched` 见第七节 |
| 新开 | `createChat({botId, title?})` → `{chatId, sessionId}` | 第 3 条。Profile 用 bot 记录里的；建好后把主聊天此刻的会话设置（模型、推理档、审批模式、只读、Agent 模式、等用户的期限）抄进新会话，之后各改各的（同子代理取父会话设置，[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 3） |
| 改名 | 会话的 `setTitle`（`owned-session` 不拦它） | 主聊天在界面上总显示 bot 名，不给改名入口 |
| 收起 | `setFolded({botId, chatId, folded})` | 只改记录，几个窗口共用。收起的照常收日程、数未读，只是不在 bot 下常显。主聊天得 `main-chat` |
| 打开 | 主聊天 `ensureMain`；副聊天 `openChat({botId, chatId})` → `{sessionId}` | 副聊天不持有，只校验它在、没退役，交回会话 id |
| 看到 | `markSeen({botId, chatId?, through})` | 缺省是主聊天，行为不变；带 `chatId` 记那一场的“看到”（seq，只进不退），存在 `bots-seen` 的同一份存储里按聊天分开 |
| 删除 | `removeChat({botId, chatId})` | 第 4 条；主聊天得 `main-chat` |

新增失败码：`unknown-chat`、`main-chat`、`too-many-chats`（每个 bot 至多 100 场，防误操作）。

### 3. 新开（崩溃安全）

新开、删除聊天与删除 bot 排在同一条按 bot 的链上（审查第 17 条：现在 `ensureMain` 在按 bot 的链上，删除 bot 在全局写入链 `#serial` 上，并不是同一条；实现时把删除 bot 的核对到提交点挪进按 bot 的链，或让聊天的新开、删除也走 `#serial`，计划里二选一）。删除 bot 开始后，这个 bot 的 `createChat` 得 `unknown-bot`（同 `ensureMain` 的做法）。

1. 领序号，把 `{chatId, sessionId, phase: "creating"}` 写进记录。
2. `agentKey.create`（带 `owner`、Profile）。
   - 得 `session-exists`：读会话头，`owner` 与 Profile 都对就当已建；不对得 `owner-mismatch`，删记录项。
   - 得 `session-incomplete`：同主对话输出 9，用记录里的参数再建一次，对不上写诊断、删记录项、文件不动（审查第 14 条）。
3. 抄设置（`changeSettings`，固定 `commandId` `bot-chat-settings-<bot id>-<chatId>`）。
4. `phase` 改成 `active`，推 `chatsChanged`。

启动时 `creating` 的项照第 2–4 步补做，补不成写 `bots.chat-create-failed`、删记录项；建出来的半截会话留在磁盘，不进任何列表（与删除 bot 同口径）。

### 4. 删除（移出、保留；退役是提交点）

1. 核对：主聊天得 `main-chat`；不在得 `unknown-chat`。这之前出错什么都不改。
2. **退役**（`agentKey.retire`，第七节缺口 6）。这是提交点：退役落盘之后不再回头，后面每一步出错只写诊断、照样往下做，没做完的下次启动补。先退役是为了在停运行、停任务之前就关上一切唤起，中途崩溃也不会被回执唤起（审查第 4 条）。
3. 记录 `phase` 改成 `removing`，推 `chatsChanged`（界面立刻拿掉）。
4. 停下它派出、还在跑的后台任务与子会话里的运行（以用户身份，[`agent/jobs.md`](../../../../../docs/specs/agent/jobs.md) 输出 9–11 的 `killJob`；子会话的运行用缺口 4 的 `abortTree`）。聊天自己的运行已由退役停下。
5. 删记录项。

启动时：记录里有、会话已退役的项按删除补做第 3–5 步。日志与派出的子会话留在会话库里，没有恢复入口。日程怎么改投见第四节（到点时解析，不改条目）。

删除 bot（[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 23）同样在提交点之后退役它的全部聊天（从聊天记录重新枚举），主聊天也退役。

**现有缺口**（从 Spec 与代码推断，未验证；切片 B 先写成失败的测试复现）：删除 bot 时主对话**空闲**、它 `async` 派出的后台子代理还在跑——删除不停这些任务，它们照常跑完、花钱；收口时任务中心给根会话发带唤起的回执（[`agent/jobs.md`](../../../../../docs/specs/agent/jobs.md) 输出 14），已删 bot 的主对话被唤起开一轮。主对话删除时**在跑**的情形，现有的 abort 会关上唤起门，不唤起（审查第 6 条）。退役与第 4 步一并修。

### 5. 原来那条主对话变成什么（老数据升级）

原来的主对话**就是**主聊天：id 还是 `bot-<bot id>`，会话头、日志、“看到”（`bots-seen` 里按 bot 存的那一份就是主聊天的）、置顶、健康提醒都不动，不搬文件、不写迁移。

- 老状态根启动：`chats({botId})` 只有主聊天；没有 `bot-chats` 读作没有别的聊天。`list()` 的 `main`、`unread`、`last` 照旧是主聊天的。
- 远程服务 `nbook.bots/bots` 与 `nbook.agent/sessions` 各升一版（后者因 `retire`、`abortTree`、`followUp`、`page` 的新筛选与新失败码 `session-retired`），旧窗口照通道规则得 `version-changed` 重载（审查第 12 条）。
- 回退：删过聊天之后不支持装回旧版本（旧版本读不懂退役的落盘形状，形状在切片 B 的计划里定，届时写清旧版本读到的后果）；没删过聊天时回退无损，副聊天在旧版本里看不到、日志留着。
- 一句不丢的依据：升级不碰会话库。打开会话本来就会追加装配变化、重写索引，所以验收写成“升级前日志的全部字节是升级后日志的前缀，之后只多出列举的事件种类；升级前后按同一个 seq 区间读出的对话消息逐条相同”（审查第 11 条）。

### 6. 浏览器端按会话认聊天（缺口 7）

现在浏览器的归属提供者（[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 53 的 `SessionOwnerProvider`）按 `owner.id` 认联系人，`seen`、`seenOf`、`reminders` 都只带联系人 id（`agent/web/contact-opener.ts:328-331`、`session-host.ts:489-503`、`owner-providers.ts:60`）。副聊天与主聊天同 `owner`，照现状打开副聊天会把副聊天的 seq 当成主聊天的“看到”交上去（只进不退，主聊天的未读被错误清掉），未读线、状态栏提醒、子会话头上“点根回主对话”也都挂错（审查第 1 条）。

改法：提供者的 `seen`、`seenOf`、`reminders` 改成带 `{ownerId, sessionId}`；`open` 能带聊天；子会话头的祖先路径点根回到**那场聊天**（根会话 id 就是它）。这是 `nbook.agent` 浏览器入口与 `nbook.bots` 浏览器入口一起改，放在切片 A。

## 三、几场聊天同时写同一份记忆

现状：记忆是 `bots://<bot id>/` 下的普通文件，经文件服务写；常驻部分在会话建立、压缩、`/reload`、`/clear` 时取快照（[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 输出 5）。

### 1. 谁能写

写授权从“会话 id 等于 `bot-<bot id>`”改成“会话 id 是这个 bot 的一场 `active` 的聊天”。`authorizeBots` 现在是不带状态的纯函数（`bots/backend/scheme.ts:46-50`），改成闭包，同步查 `nbook.bots` 内存里 bot → 聊天会话 id 的集合。子代理、fork、别的 bot、退役的聊天只读。

代价：读过外部内容的副聊天也能写常驻记忆，注入面从 1 场变成 N 场。与现状同一个已知风险（[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 已知限制第 1 条），不新增种类，但面更大，所以列进第十节问题 1。

### 2. 怎么不互相盖掉

| 写法 | 并发下 | 处理 |
|---|---|---|
| `edit`（行锚）、`edit-replace` | 写回时核对这次调用读到的基线、陈旧行锚按引擎规则拒绝（[`agent/builtin-tools.md`](../../../../../docs/specs/agent/builtin-tools.md) 输出 11、12） | 已经安全 |
| `write` 覆盖已有文件 | 后写的整份盖掉先写的 | **补 `stale-write`** |
| `shell` 直接写 | 不经文件服务 | 不管（现状同） |

`stale-write`：`write` 覆盖一个已存在、真实落点在某个 `bots://<bot id>/` 下（按解析后的落点判，含全局地址与经链接写，审查第 20 条）的文件时，要求这个会话上一次读到它（`read` 的结果，或自己上一次 `write`）之后文件没变；变了得 `stale-write`，提示“这个文件在别处改过了，先 `read` 再改，或用 `edit`”。哪个入口拿得到“这个会话上次读到的标记”先探针。

- 依据：几场聊天同写一份记忆是这次新引入的并发；`edit` 两种已自带核对，补上 `write` 就闭合了。
- 代价：模型偶尔多读一次；用户在编辑器里改不受影响。
- 备选：所有地址的 `write` 都要求先读。影响全部会话，这次不做。

记忆槽的说明（[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 输出 5 第 1 段）加一句“几场聊天共用这些文件，改已有文件用 `edit`”。

### 3. 别的聊天记下的事，这一场什么时候看得到

| 内容 | 什么时候看得到 |
|---|---|
| 不常驻的记忆文件 | 立刻：`read`、`grep` 读的是磁盘 |
| 常驻部分 | 这一场下一次压缩、`/reload`、`/clear`（现状，不变：每次请求重读会让缓存失效） |
| 新增：变更提醒 | 一场聊天经 `write`、`edit` 写成功（按真实落点判）`memory/` 下的文件后，`nbook.bots` 给同一个 bot **此刻打开着**的其余聊天各发一条**不唤起**的提醒（宿主身份，[`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md) 输出 112），写“聊天「<标题>」改了记忆：<地址>”；同一场在取走之前合并成一条（同一个 `key`，后来的替换前面的）。没打开的聊天不为此打开（审查第 21 条）：`nbook.bots` 给它记一个“自上次取快照以来改过的地址”，在它下一次被打开时补发一条 |

- 依据：提醒附在请求末尾，不破坏缓存；不唤起，不因别处写记忆花钱。
- 用户在编辑器里改记忆不发提醒（人设另有“人设已变”的提醒，第 4 条）。

### 4. 人设与记忆的提醒

[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 输出 11 的两种提醒按会话给：每场打开着的聊天各自登记人设指纹、各自检查（指纹本来就在取快照时按会话登记）；副聊天没打开时不检查。浏览器按会话取（第二节第 6 条）。

## 四、日程、提醒与通知落到哪一场

前提：`nbook.schedule` 还没实现（[`bots/schedule.md`](../../../../../docs/specs/bots/schedule.md) 是 `planned`，w00043 t10 开发者 2026-11-30 定“可以先不做，或者最后做”）。所以这一节是对那份 `planned` 草案的改写，切片 D 跟 t10 一起做，不单独排（审查第 7 条）。

| 来源 | 落到哪 |
|---|---|
| 用户在日程表单里排、目标选 bot（没指定聊天） | 主聊天 |
| 插件经 `scheduleKey` 给 bot 排 | 主聊天 |
| 目标显式选某场聊天 `{kind: "bot", id, chat}` | 那场聊天 |
| 主聊天里的 bot 用 `schedule_add` | 主聊天（目标记成 bot） |
| 副聊天里的 bot 用 `schedule_add` | **它自己所在的那场**（目标记成 `{kind: "bot", id, chat}`）。保住提案第 13 小节“只能给自己所在的会话排”；用户想改到主聊天就在表单里改目标（推荐，第十节问题 1） |
| 副聊天的 `schedule_list` | 目标是这一场的条目 |

- **认主聊天**：现行草案按会话头 `owner` 认“主对话”，副聊天同 `owner` 会被当成主对话。改成“会话 id 等于 `nbook.bots` 交出的主聊天 id”。
- **到点解析，不改条目**：`{kind: "bot", id, chat}` 到点时经 `nbook.bots` 的服务端接口 `resolveChat(botId, chatId)` → 会话 id 或“已删除”；已删除就落主聊天，状态记一次“原聊天已删除，改发主聊天”。不由 `nbook.bots` 改条目：`scheduleKey` 只让插件改自己建的条目，而且改目标会让“确认”作废（[`bots/schedule.md`](../../../../../docs/specs/bots/schedule.md) 输出 3、5）。
- **快照补发撞上退役**：输入快照里是解析好的会话 id，补发得 `session-retired` 时按上一条改投主聊天，记同样的状态。失败码表加这一行。
- **权限**：条目的改与删照现行“这个会话自己建的”；主聊天改不了副聊天建的条目，用户在日程视图里都能改。

通知：

| 来源 | 落到哪 |
|---|---|
| 后台任务回执、子代理提问提醒 | 派它的那场聊天（内核按 `caller` 定）；聊天退役后不送达（第七节缺口 6） |
| 未读、窗口标题、状态栏“N 条新消息” | 按聊天分别数；bot 联系人的数字是主聊天的未读，另给“别的聊天有未读”的合计 |
| “等你处理” | bot 一层合计：主聊天、副聊天自己在等的，与它们派出的会话在等的（审查第 24 条；按根的 `owner` 聚合，数据见缺口 8） |

## 五、聊天能不能绑一本书

推荐：**第一版不做，照旧用 `project` 参数**；数据上 `createChat` 留 `project` 字段、恒为 null。

- 以后要做时的做法：开时选一本书、之后不换，作为会话的主项目；`project://`、作品规则文件生效，`bot://` 照常。主聊天永远不绑。
- 推迟的依据：开发者说平时只看主聊天，副聊天是少数人的需求；绑书的副聊天读的是作品内容、又能写常驻记忆和全部聊天共享，放大第三节的注入面；书删除后会话的行为没有验证过。
- 代价：在书的窗口里和副聊天谈这本书时仍要说“哪本书”。

## 六、同时常开几场：内存、打开耗时与休眠

数据：98,667 条事件的会话打开 1,140 ms、堆增 105 MB（负载约 24 时，提案第三节）；打开时从头归约、事件全部常驻内存。持有的会话不空闲关闭（[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 24）。

推荐：**只持有主聊天**，副聊天不持有——这就是休眠，不另做一套。

- 副聊天按普通会话：没有引用、没有运行、30 秒没有调用就关闭（同上输出 6）；浏览器打开、日程发进、回执唤起时再打开。启动只打开主聊天，N 场不增加启动耗时。
- **副聊天的未读不打开会话也能算**：会话索引的 `runs`（最近 20 次收口，[`harness/session.md`](../../../../../docs/specs/harness/session.md) 输出 22）加一项 `seq`（那次运行最后一条回复的 seq），未读 = `seq` 大于这一场“看到”的、正常完成且带 `line` 的运行数，超过 20 显示“20+”；`last` 用 `line`。“看到”与主聊天同是 seq（审查第 3 条）。
  - 要的接口：`agentKey` 按 id 读有归属的会话的索引条目、服务端的索引变化与活动监听（缺口 8；现在 `agentKey.list()` 不列有归属的会话、`agentKey` 上没有 `page`、`sessionsChanged` 只给远程，审查第 2、13 条）。
  - 代价：口径是“正常完成的运行数”，与主聊天的“最终回复条数”基本一致；`last` 是 120 字的首句，主聊天是 80 字摘要。
- 量：副聊天每次实际打开写 `bots.chat-opened`（事件数、耗时），超过 2,000 ms 另写 `bots.chat-open-slow`，与主对话同口径。
- 估算（主 Agent 估算，未实测）：同时开着的只有正看着与正在跑的几场；单场几千到一两万条事件，几 MB 到十几 MB。切片 A 跑一次探针：10 场各 1 万条事件同时打开，记堆增量与打开耗时写回本节；超过预算（暂定 300 MB）再做检查点快照（提案第 14 小节第 5 条）。
- 上限：每个 bot 100 场；不按内存设上限。

## 七、派出去的会话

### 1. 是什么

“聊天派发会话”就是现有的子代理：聊天里的 bot 用 `agent_spawn`（多用 `async: true`）派出子会话，结果以回执回到派它的聊天（[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md)、[`agent/jobs.md`](../../../../../docs/specs/agent/jobs.md) 输出 13、14）。不另造“派发”。

### 2. 归哪个 Bot、哪场聊天

由祖先链算，不另存：子会话的 `caller` 一路往上到有 `owner` 的根，根的会话 id → 聊天，`owner.id` → bot（`caller` 链与“有归属的根”今天已在算：[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 25、[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 25）。“默认绑定到这个 bot”因此天然成立。

已知限制：中间祖先的索引丢了时链断开，断开处以下的会话照现状回到普通会话列表，不进会话视图（审查第 16 条）。

### 3. 会话视图列什么、从哪取

会话视图列**派出去的会话**：所有 bot 的所有聊天派出的子会话与更深的后代。书里的普通对话不在这里，照旧在资源管理器与会话列表（是否并进来见第十节问题 4）。

| 字段 | 来源 |
|---|---|
| 标题、Profile 名与图标 | 索引（同 `tree` 的 `name`、`profile`、`profileIcon`） |
| bot（名字、头像）、聊天（标题；已删除标“所属聊天已删除”，bot 已删除标“所属 bot 已删除”） | 缺口 1 给出 `root` 与 `ownerId`，再对 `nbook.bots` 的 `list()`、`chats()` 查名字；查不到就是已删除 |
| 父会话（孙会话时） | `parent` |
| 状态：在跑、等你处理、等父 Agent、空闲 | `state` |
| 等你处理的事项数 | 缺口 2 |
| 最近一次运行的收口与一行结果 | `runs` 最后一项 |
| 最近活动、花费、所在的书 | `updatedAt`、`spend`、项目 |

筛选：bot、聊天、状态；最近活动倒序。

### 4. 在主聊天里能做的事

开发者要的是“在主聊天里就能操作派出去的会话”。审查指出（第 8、15 条）：内核按**具体哪个父会话**认人——`agent_answer` 只收会话头 `caller` 那个父会话的回答（[`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md) 输出 41），父会话停下留着的话只有它能放行，回执回“启动它的会话”，模式收紧按发话的父会话。让主聊天里的 **bot** 替副聊天管它派出的会话，这几处都要改内核的身份模型。所以推荐：**主聊天里的代管走用户身份（界面上的操作），不放宽 bot 的 Agent 工具**。bot 自己仍只管本聊天派出的（第十节问题 2）。

| 操作（用户在主聊天的界面里） | 现在 | 缺什么 |
|---|---|---|
| 看：这个 bot 全部聊天派出的会话 | 只有按单个根的 `tree` | 缺口 1 |
| 批准、回答子会话等用户的事项 | 停靠区收本会话后代的事项（[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 34） | 主聊天的停靠区收同一个 `owner` 别的根的后代（缺口 3）。答的身份是用户，本来就是用户能答的那类事项，不碰 `caller` 提问 |
| 停（连后代一起） | `killJob`、单个会话的 `abort`；父会话中止只连带前台等着的子代理（[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 16） | 缺口 4 |
| 追问，结果回到派它的聊天 | 用户能在子会话里直接发，但结果不回聊天 | 缺口 5 |
| 答子会话交给父 Agent 的提问（`questions: "caller"`） | 只有父会话的 bot 能答；用户在子会话里也能直接答（[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 15） | 不另加：界面上标“在等派它的聊天回答”，给“去那场聊天”与“打开子会话直接答”两个入口 |
| 删聊天或 bot 后不再被唤起 | 没有 | 缺口 6 |

### 5. 缺口清单

全部落在 `nbook.agent`（缺口 6 的一部分在 nb-harness），`nbook.bots` 只调用。

1. **按归属取派出的会话。** 远程与 `agentKey` 都加查询（`agentKey` 上现在没有 `page`，这是新方法，不是加参数）：`owned({plugin, id?})` 交回归属的根的全部后代（不含根），每项是会话摘要加 `root`、`ownerId`、`parent`、`depth`、`state`、`pending`。不为取数打开会话（读索引与关系表，同 `tree`）。远程变化沿用 `sessionsChanged`（[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 35）。
2. **等用户的事项数。** `tree` 与缺口 1 的项加 `pending: {approvals, questions, modeRequests}`。只算打开着的会话（等用户的会话必定开着）。
3. **停靠区收同一个归属方别的根的后代。** bot 档的对话视图里，主聊天除了本会话的后代，再收同一个 `owner` 的别的根的后代的事项，标来源聊天。数据源是缺口 1 加 2，事项内容照现有按会话取。副聊天只收自己的后代。
4. **停一棵。** 远程 `abortTree({sessionId})`：以用户身份停这个会话与全部后代正在跑的运行、停掉它们名下的后台任务；缓冲区按用户停止的规则留着。
5. **追问并把结果交回派它的聊天。** 远程 `followUp({sessionId, message})`：先以**用户身份**在子会话里发（作者、授权、循环守卫都按用户的话算，审查第 15 条），再由 `nbook.agent` 把这次运行登记成**真父会话**（`caller.id`）名下的任务，回执照常回到那场聊天（复用 `agent_send` 对“用户自己开的运行，插话时登记一个归调用方的任务”的做法，[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 10）。只对父会话是在用聊天的子会话可用，否则 `not-allowed`。
6. **退役。** `agentKey.retire(sessionId)`，只有归属插件能对自己的会话调（门面核对 `owner.plugin`），幂等，不可撤销。审查第 5 条指出服务层拦不全：日志里已有的带唤起提醒，内核会在“重新装配做完、会话回到能开运行时”自己唤起（[`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md) 输出 116）；未答的异步提问不随中止结算、事后应答会开新运行（同上输出 42、43）；子会话的提问提醒也带唤起。所以退役**落在内核**：一条会话级事件，在同一个受理批里停下在跑的运行、清掉缓冲区、撤回全部待发提醒、把未答的异步提问按过期结算；之后内核永久拒绝开运行（`send`、`start`、`resume`、`release`、`resolve`、`enqueue`、提醒受理都得 `session-retired`，三个唤起判定点都不开运行）。`nbook.agent` 的任务中心送回执遇到 `session-retired` 按现有“永久送不了”记 `job-receipt-undeliverable`（`agent/backend/jobs/delivery.ts:284-290`，不进可重试的那一类），不另起诊断。读、订阅、`log`、`fork` 照常。
7. **归属提供者按会话认聊天。** 第二节第 6 条。
8. **`agentKey` 读有归属的会话的索引与活动。** `agentKey` 按 id 读索引条目（含 `runs`，至少归属插件自己的会话）、服务端的索引变化监听与活动监听（活动项带根的 `owner`）。`nbook.bots` 据此刷新 `chatsChanged` 与 `botsChanged`，节流同 `sessionsChanged`（至少隔 1 秒）。

### 6. 删了聊天或 Bot，派出的会话怎么办

- 删除时：正在跑的运行与后台任务被停（第二节第 4 条第 4 步）；日志留着。
- 之后：会话视图照旧列出，标“所属聊天已删除”或“所属 bot 已删除”，能打开看、能 fork；用户在里面直接发话可以开一轮，但回执送不到已退役的聊天。界面对这类会话不出“追问”（缺口 5 本来就不允许）。
- 不级联退役子会话：它们是普通会话，用户可能还要用它们的结果。

## 八、给外部 Agent（Codex 等）留位置

那边由事项“NeuroBook 用上自己的 AI 订阅”的评估在做，这里只保证数据不堵死。审查第 18 条指出：bot 记录的 schema 是 `additionalProperties: false`、`profile` 必填（`bots/backend/store.ts:14-24`），多一个字段整份记录读不懂、所有 bot 一起不可用。所以“不写代码就能留位”不成立，要在切片 A 里改读取：

- **bot 记录**逐项校验（一项不合只让那个 bot 不可用、写诊断）；加可选的开放对象 `runtime`：没有这一项是 NeuroBook 自己的 Agent；不认识的 `runtime.kind` 让这个 bot 不可用（`code: "unsupported-runtime"`）。`profile` 仍必填，外部 bot 落地时再放开。
- **聊天记录**的 `sessionId` 是“这场聊天在会话库里的会话”；外部 bot 的聊天以后可以加 `backend: {kind: "external", ref}`，聊天 id 不从会话 id 推导。读到不认识的 `backend` 的项按“这一场不可用”处理。
- **记忆**：外部 bot 也用 `bots://<id>/`（外部 Agent 经 `nbook` 命令读写文件，[`agent/external.md`](../../../../../docs/specs/agent/external.md)）。写授权以后加“这个外部 bot 的外部会话”一类调用方，这里不定。
- **派出的会话**：外部的工作以后作为会话视图的另一种来源并进来，缺口 1 的查询不为它变形。

## 九、Spec 草案（不改 `implemented` 的正文）

开发者定了第十节之后，新开 `docs/specs/bots/chats.md`（`draft`）承载第二、六节，其余以 `(planned)` 增量写进各自的 Spec。

| Spec | 改动要点 |
|---|---|
| 新 `bots/chats.md` | 聊天的身份、记录、新开、改名、收起、看到、删除、打开、上限；副聊天的未读口径；`bots.chat-opened`；与删除 bot 的先后 |
| [`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md) | 界面称“主聊天”（id 与方法名不变）；删除 bot 退役主聊天；`list()` 的 `unread` 仍是主聊天的 |
| [`bots/memory.md`](../../../../../docs/specs/bots/memory.md) | 输出 2“主对话”改为“在用的聊天”；输出 5 说明加一句；新增写入后的变更提醒；`stale-write`；输出 11 按会话；已知限制按聊天集合改写 |
| [`bots/bots.md`](../../../../../docs/specs/bots/bots.md) | 远程升版：`chats`、`createChat`、`openChat`、`setFolded`、`removeChat`、`markSeen` 带 `chatId`、`chatsChanged`；`list()` 项加 `chats: {count, unreadOthers, waiting, dispatched: {running, waiting}}`；输出 6 逐项校验与可选 `runtime`；输出 23 退役全部聊天、删除开始后封住 `createChat` |
| [`bots/schedule.md`](../../../../../docs/specs/bots/schedule.md)（planned 草案，随 w00043 t10） | 目标加 `{kind: "bot", id, chat}`；按会话 id 认主聊天；副聊天的 `schedule_add` 落自己；到点经 `resolveChat` 解析，已删除落主聊天；`session-retired` 改投 |
| [`bots/view.md`](../../../../../docs/specs/bots/view.md) | 联系人加聊天清单、合计未读与“等你处理”、派出会话摘要 |
| [`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) | 缺口 1、4、5、6、8；远程升版与 `session-retired` |
| [`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) | `tree` 项加 `pending`；`followUp` 登记任务的规则 |
| [`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) | 输出 53 的提供者按会话认聊天（缺口 7）；输出 34 主聊天的停靠区收同一个归属方的后代（缺口 3） |
| [`agent/jobs.md`](../../../../../docs/specs/agent/jobs.md) | 回执遇到退役按永久送不了 |
| [`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)、[`harness/session.md`](../../../../../docs/specs/harness/session.md) | 退役事件与 `session-retired`；索引 `runs` 加 `seq` |

## 十、要开发者定的

1. **副聊天能做多少事。** 推荐：副聊天能写记忆（包括每场都会读的常驻记忆），这样“共用一份记忆”才成立；但副聊天里 bot 自己排的提醒落在它自己那场，不落主聊天——你说“没指定去处的落主聊天”，这条对你在日程里排的、插件排的都成立，只有 bot 在副聊天里自己排的例外。原因：读过网页或外部文字的那场聊天，不该能往你天天看的主聊天里埋一条每天自动跑的指令。代价：副聊天里说“明天提醒我”，提醒出现在那场副聊天里（收起了也会冒未读），要落主聊天得你在日程里改一下。
2. **主聊天里管派出去的会话，到哪一步。** 推荐：你在主聊天的界面上能看全部、能停、能批准、能追问（追问的结果回到派它的那场聊天）；但主聊天里的 bot 自己只管它这场派出去的，不替副聊天去管。代价：你对 bot 说“去看看副聊天派的那个任务”它做不到，要你点界面。要它也能做，得改内核“谁是父会话”的规则，工作量大一截。
3. **副聊天的动静冒到 bot 这一层多少。** 推荐：任何一场聊天或它派出去的会话在等你批准、回答，bot 头像上都亮“等你处理”；副聊天的新消息只给一个小点、不进 bot 的未读数字（数字只算主聊天）。
4. **第一版做多大。** 推荐：聊天绑书不做（照旧对话里说哪本书）；会话视图只列派出去的会话，书里的普通对话不并进来；日程落点跟着日程本身（w00043 t10）一起做，不单独做。

## 十一、切片、验收与先后

先后：**A0 → A → B → E**；C 可在 A 之后任何时候；D 跟 w00043 t10。A0、B、E 碰会话生命周期、身份与权限边界，按深入审查；A、C 按快速审查。每片先写 Spec 增量（`planned`）再实现。

### 切片 A0：`nbook.agent` 与内核的前置接口

范围：缺口 8（`agentKey` 读有归属的索引条目、索引与活动监听）、索引 `runs` 加 `seq`、缺口 7（归属提供者按会话认聊天）。

验收：
1. `agentKey` 按 id 读到 `bot-lyra` 的索引条目（含 `runs[].seq`），不打开会话；`agentKey.list()` 照旧不列它。
2. 旧索引没有 `seq` 时读作没有，打开会话后补上。
3. 归属方有两场同 `owner` 的会话：浏览器打开第二场、读到底，第一场的“看到”不变；第二场的未读线按它自己的“看到”画；第二场的子会话头点根回到第二场。先在未改的代码上跑，确认第一场的“看到”被推进（断言会失败）。

### 切片 A：聊天记录与主聊天（`nbook.bots`）

范围：聊天记录（逐项校验）、`chats`、`createChat`、`openChat`、`setFolded`、`markSeen` 带聊天、写授权改为聊天集合、副聊天的未读、`bots.chat-opened`、bot 记录逐项校验与 `runtime`、内存探针。

验收：
1. 老状态根（有 `bot-lyra`、有未读、有置顶、有健康提醒、没有 `bot-chats`）：升级后起服务端，`bot-lyra` 升级前日志的全部字节是升级后日志的前缀、之后只多出列举的事件种类；同一个 seq 区间读出的对话消息逐条相同；`list()` 的 `unread`、`last`、`seenSeq` 与升级前相同。变异：升级代码里故意改写一条旧事件，断言失败。
2. `createChat`：建出 `bot-lyra.c1`，`owner` 是 `lyra`、Profile 是 bot 的；设置与主聊天此刻相同，之后改主聊天不影响它；不在会话列表；写 `bot://memory/a.md` 不问；子代理写得 `permission-denied`。
3. 第 1 步之后杀进程：重启补建，只有一个 `c1`；再建得 `c2`。预置只有会话头的 `bot-lyra.c1`：补成完整会话。
4. 重启后副聊天不打开（没有 `bots.chat-opened`）；副聊天跑完一轮、窗口退订，30 秒后（注入时钟）不在打开着的句柄里；`chats` 的 `unread` 是 1、`last` 是那一轮的首句，算的过程中没有打开它；带 `chatId` 的 `markSeen` 之后清零，主聊天的未读不变，重启后仍是 0。
5. `setFolded` 两个窗口同步；主聊天的 `setFolded`、`removeChat` 得 `main-chat`；第 101 场得 `too-many-chats`。
6. bot 记录里一个 bot 带不认识的 `runtime.kind`：它不可用（`unsupported-runtime`），别的 bot 照常。
7. 探针：10 场各 1 万条事件同时打开，堆增量与耗时写回第六节。

### 切片 B：退役与删除（内核 + `nbook.agent` + `nbook.bots`）

验收（先在没有退役的代码上跑，确认会失败）：
1. **现有缺口复现**：主对话空闲、`async` 子代理（测试插件登记、由测试控制何时收口）在跑时删除 bot：删除后子代理被停；对照组主对话在跑时删除，现状就不唤起。删除之后主对话日志里没有新的 `runStarted`。
2. 退役之后：以宿主身份发一条 `wake: true` 的提醒、`send`、对退役前留下的未答异步提问 `resolve`、退役前已在日志里待发的带唤起提醒在重新打开后——各自断言没有新的 `runStarted`，且有对应的 `session-retired` 或诊断。
3. 回执在退役后收口：走 `job-receipt-undeliverable`，只一条诊断。
4. 读、`log`、`fork` 照常；日志除退役那一条外字节不变。
5. 退役落盘后、`removing` 写下前杀进程：重启后这场聊天不在 `chats`，第 3–5 步补做完，日志里没有新的 `runStarted`。
6. 删除 bot 与 `createChat` 并发：结束后这个 bot 名下没有未退役的会话。

### 切片 C：记忆并发

验收：
1. 两场都开着：A 写 `bot://memory/x.md`，B 的下一次请求末尾有“聊天「A」改了记忆：bot://memory/x.md”，前面的提示词与上一次请求逐块相同；B 没有被唤起。用全局地址 `bots://lyra/memory/x.md` 写同样触发。
2. B 关着时 A 写：B 不被打开；B 下次打开后的第一次请求带补发的提醒。
3. B 先 `read` x，A 改 x，B `write` x 得 `stale-write`；重读后成功。用户在编辑器里改 x 之后同样得 `stale-write`。经一个指向 x 的链接写也判。
4. A 连写三次，B 只收到一条合并的提醒。
5. 副聊天开着时改人设：那一场的状态栏出现“人设已变”，主聊天的提醒不受它的“应用”影响。

### 切片 D：日程落点（随 w00043 t10）

验收：
1. 副聊天里 `schedule_add`：目标是 `{kind: "bot", id: "lyra", chat: "c1"}`，到点进副聊天；主聊天里的进主聊天。
2. 副聊天的 `schedule_list` 只列它的；主聊天只列目标是 bot 的。
3. 删除副聊天后，目标是它的条目到点进主聊天，状态有一次“原聊天已删除，改发主聊天”，条目的“确认”不变。
4. 输入快照写下后删除聊天、补发得 `session-retired`：改投主聊天。

### 切片 E：派出的会话

验收：
1. 两个 bot、各两场聊天、各派两层子代理：`owned({plugin: "nbook.bots"})` 列出全部后代、不含聊天本身，`root`、`ownerId` 对；带 `id` 只列这个 bot 的；过程中没有打开任何会话。
2. 副聊天派出的子会话等审批：主聊天的停靠区出现它并标来源聊天；在主聊天批准，子会话继续；另一个 bot 的不出现；副聊天的停靠区不出现主聊天派出的。
3. `abortTree` 停下子会话、孙会话的运行与后台任务。
4. `followUp`：子会话里这句的作者是用户；跑完回执进派它的那场聊天（不是主聊天）；对普通会话的子会话、对父聊天已删除的得 `not-allowed`。
5. 主聊天的 bot 对副聊天派出的子会话 `agent_send` 仍得 `not-owner`（推荐方案下不放宽）。
6. `list()` 项的 `dispatched` 与 `waiting` 随状态变化推 `botsChanged`。

## 十二、界面需要的数据与操作（给 t15）

- Bot 一项：名字、头像、主聊天的未读与最后一句、别的聊天有未读的标记、“等你处理”的合计（含副聊天与派出的会话）、派出的会话在跑几个、置顶、不可用的原因。
- 展开 Bot：聊天清单（主聊天第一，其余按最近消息），每场标题、未读、最后一句、在跑 / 等你、是否收起；操作：新开（可选标题）、改名、收起 / 展开、删除（确认框写明会停下这场聊天与它派出的会话、不能恢复）。
- 主聊天里：派出的会话一栏（本 bot 全部聊天派出的），每项标题、来源聊天、状态、等你几项、一行结果；操作：打开、停（一棵）、追问、批准与回答（停靠区）；在等派它的聊天回答的，给“去那场聊天”。
- 会话视图：第七节第 3 条的列与筛选；操作同上，加 fork。
- 日程表单的目标选择器：bot（主聊天）或某场聊天。
