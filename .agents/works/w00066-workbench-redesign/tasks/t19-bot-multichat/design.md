# Bot 多场聊天与派出的会话：设计稿

状态：第 1 稿，待独立审查。只定数据、接口与行为，界面外观另有人画（t15 的 `.local/ide-finish/bots`），这里只列界面要的数据与操作。Spec 改动只写成本文第九节的草案，不动 `implemented` 的正文。

依据：开发者 2026-12-20 的原话与两次选择（“改，和 Orca 一样”“单独一个视图”），以及随后的补充：每个 Bot 有一场主聊天，平时只看 Bot 和主聊天、不用展开，在主聊天里就能操作派出去的会话；别的聊天是想要的人才开；另有一份独立的会话列表；主聊天一直在、删不掉，现有主对话直接当主聊天，没指定去处的提醒和日程都落到它。

文中“从代码推断”“未验证”的地方，实现切片开工前要先跑探针。

## 一、当初为什么只要一条，现在还成不成立

“一个 bot 一条主对话”来自 [提案：NeuroBook 的 bot](../../../../../docs/proposals/neurobot.md) 第四节第 1、5、7、10 小节。逐条看：

| 当初的理由 | 原文出处 | 现在 | 对多场聊天的含义 |
|---|---|---|---|
| 不轮换：主对话一直写下去、靠压缩，不按周期开新会话接力（轮换要搬会话私有的文件、设置、批准记忆，第二次轮换丢第一段摘要） | 第 1 小节“一条不轮换的主对话” | 成立 | 它反对的是“用新会话接替旧会话”，不反对“同时有几场”。主聊天照旧不轮换；别的聊天也不轮换、各自压缩 |
| 有归属的会话不改写历史（重试两周前那条会让叶子退回去，之后的日程落到旁支上） | 第 5 小节“改写历史在服务层拒绝” | 成立 | 所有聊天都有归属、都可能是日程的目标，同样拒绝 `rewind`、`switchBranch`、`archive`、`changeProfile` |
| 主对话不绑作品（切书时上下文与权限都要跟着换） | 第 5 小节“不绑作品” | 对主聊天成立 | 理由针对“一条会话跟着窗口换书”。一场聊天开时定一本书、之后不换，不触发这条理由（第五节） |
| 记忆只许主对话写（挡住读过外部内容的子代理、别的会话直接写长期记忆） | 第 9、10 小节“谁能写” | 部分成立 | 要挡的是“不是 bot 本人”的会话。同一个 bot 的几场聊天都是 bot 本人、用户直接在对话，划进同一个信任域；子代理、fork、别的 bot 照旧只读 |
| “本会话都批准”就等于对这个 bot 一直有效，不另设“按 bot 记住” | 第 7 小节末句 | 不再成立 | 多场之后“本会话都批准”只管这一场。第一版接受这个代价，不加“按 bot 记住”；用户要全 bot 生效就写审批规则 |
| 浏览器不建主对话、id 由 bot id 定，崩溃不会多出一个 | 第 5 小节“会话 id 与建立” | 成立 | 新聊天沿用：先写聊天记录、再按记录里的 id 建会话，崩溃后照记录补建或收掉（第二节） |
| 长会话先量：打开 98,667 条事件要 1,140 ms、堆增 105 MB，持有的会话不会空闲关闭 | 第三节“长会话”、第 5 小节“长会话先量” | 成立，而且更要紧 | 只持有主聊天，别的聊天不持有、按普通会话空闲关闭（第六节） |

结论：没有一条理由要求“只能有一条”；会被打破的只有“本会话都批准等于按 bot 记住”，以及写授权的判断方式（按会话 id 等于 `bot-<bot id>`）。下面的方案保住其余各条。

参考 Orca：协调者是一个身份，派出的 worker 在单独的列表里，worker 的提问、升级与完工回到协调者的收件箱，协调者能查看、回复、停掉。对应到这里：bot 是身份，主聊天是协调者的终端，派出的会话是 worker，回执提醒是 `worker_done`，停靠区里的待批事项是升级。不同的是我们的派发已经有现成的子代理机制（[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md)），不另造一套。

## 二、聊天的身份与生命周期

### 1. 身份

- **聊天** = 一个归属这个 bot 的会话。会话头的 `owner` 仍是 `{plugin: "nbook.bots", id: <bot id>}`，几场聊天同一个 `owner`。
  - 依据：`owner.id` 只能是 `[A-Za-z0-9._-]`、内核不解释（[`harness/session.md`](../../../../../docs/specs/harness/session.md) 输出 25）；`bot://` 的改写、人设与记忆两个槽、列表排除、`owned-session` 拦截都按 `owner` 认 bot。`owner.id` 不变，这几样对新聊天自动成立，nb-harness 与 `nbook.agent` 不用为“是哪场聊天”改动。
  - 代价：从会话头看不出是哪场聊天，要查 `nbook.bots` 的聊天记录。只有 `nbook.bots` 需要知道，可以接受。
- **聊天 id**：`main` 是主聊天；别的聊天 `c<序号>`（`c1`、`c2`……，每个 bot 自己数，删了不复用）。聊天 id 与会话 id 分开存，不从会话 id 里解析（bot id 本身可以带 `-`，解析会有歧义；也给外部 Agent 留位置，第八节）。
- **会话 id**：主聊天仍是 `bot-<bot id>`，不动；别的聊天是 `bot-<bot id>.c<序号>`（`.` 在 bot id 里不会出现，bot id 只有 `a`–`z`、`0`–`9`、`-`，[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 22；会话 id 允许 `.`，`nb-harness` 的 `SESSION_ID`）。id 由记录里的序号定，建会话得 `session-exists` 时照主对话的做法读会话头再决定（[`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md) 输出 1）。
- **聊天记录**：`nbook.bots` 插件存储里一份 `bot-chats`（应用级），每个 bot 一项：`{nextSeq, chats: [{chatId, sessionId, createdAt, folded, project, removing}]}`。主聊天不写进记录，永远隐含存在。标题不存在这里，用会话自己的标题（一个真相源）。

### 2. 操作

| 操作 | 远程方法（`nbook.bots/bots` 升一版） | 行为 |
|---|---|---|
| 列出 | `chats({botId})` → `[{chatId, sessionId, title, folded, project, unread, last, state, dispatched}]`，事件 `chatsChanged({botId})` | 主聊天总在第一项；其余按最近消息倒序。`state` 同主对话的持有状态，但非主聊天只有 `none`、`idle`、`running`、`waiting`、`unavailable`（不持有，第六节）。`dispatched` 见第七节 |
| 新开 | `createChat({botId, title?, project?})` → `{chatId, sessionId}` | 按第 3 条的顺序建；Profile 用 bot 记录里的 Profile；建好后把主聊天此刻的会话设置（模型、推理档、审批模式、只读、Agent 模式、等用户的期限）一次性抄进新会话，之后各改各的（与子代理取父会话设置同一个做法，[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 3） |
| 改名 | 走会话的 `setTitle`（`owned-session` 不拦它） | 主聊天不能改名：`setTitle` 照收，但聊天列表里主聊天总显示 bot 名（界面规则，见第十节的问题清单） |
| 收起 | `setFolded({botId, chatId, folded})` | 只改记录里的 `folded`，几个窗口共用。收起的聊天照常收日程、照常数未读，只是不在 bot 下面常显。主聊天不能收起（得 `main-chat`） |
| 删除 | `removeChat({botId, chatId})` | 见第 4 条。主聊天得 `main-chat`，不能删 |
| 打开 | 主聊天仍是 `ensureMain`；别的聊天 `openChat({botId, chatId})` → `{sessionId}` | 非主聊天不持有，打开只是校验它在、交回会话 id；浏览器照常订阅 |

失败码新增：`unknown-chat`、`main-chat`、`too-many-chats`（每个 bot 至多 100 场，与日程条目上限同量级，防止误点或脚本刷出几千场）。

### 3. 新开的顺序（崩溃安全）

1. 在 bot 的链上（与 `ensureMain`、删除同一条，[`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md) 输出 1）领序号，把 `{chatId, sessionId, removing: false, creating: true}` 写进记录。
2. 经 `agentKey.create` 建会话（带 `owner`、Profile、`project`）。得 `session-exists` 时读会话头：`owner` 是这个 bot 就当已建；不是就得 `owner-mismatch`，记录里这项删掉。
3. 抄设置（经 `changeSettings`，固定的 `commandId` `bot-chat-settings-<bot id>-<chatId>`，重复执行只交回第一次的结果）。
4. 去掉 `creating`，推 `chatsChanged`。

启动时记录里 `creating` 的项照第 2–4 步补做；补不成写诊断 `bots.chat-create-failed`，这项删掉、会话日志（如果建出来了）留在磁盘。代价：崩溃留下的半截会话不进任何列表，只占磁盘，和删除 bot 的处理一致。

### 4. 删除（移出、保留，与删除 bot 同一个口径）

1. 核对：主聊天得 `main-chat`；不在得 `unknown-chat`。
2. 记录里这项标 `removing: true`，推 `chatsChanged`（界面立刻拿掉）。这是提交点。
3. 停下这场聊天和它的全部后代的运行：聊天本身以用户身份 `abort`（缓冲区清掉）；它派出、还在跑的后台任务经任务中心以用户身份停（[`agent/jobs.md`](../../../../../docs/specs/agent/jobs.md) 输出 9–11 的 `killJob`），子会话里还在跑的运行同样停。
4. 让会话**退役**（新接口，第七节缺口 6）：之后这场会话收不到 `send`、`start` 与带唤起的提醒，读照常。
5. 以它为目标的日程改成发主聊天（第四节）。
6. 从记录里删掉这项。

日志与派出的子会话原样留在会话库里，会话视图里仍能看到这些子会话，标“所属聊天已删除”（第七节）。没有恢复入口。

为什么要退役而不是只停：后台子代理收口时，任务中心给根会话发**带唤起**的回执提醒，“发送方不管会话开没开”（[`agent/jobs.md`](../../../../../docs/specs/agent/jobs.md) 输出 14）。只停不退役的话，删掉的聊天里有一个漏网的后台任务（或用户事后在会话视图里给子会话追问、它跑完回执），被删的聊天就会被唤起、开一轮、花钱。**删除 bot 今天就有同一个缺口**：删除只停主对话那一轮（[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 23 第 3 步），`async` 派出的后台子代理照常跑完、回执唤起已删 bot 的主对话（从 Spec 推断，未验证）。退役接口一并修它。

### 5. 原来那条主对话变成什么（老数据升级）

原来的主对话**就是**主聊天：id 还是 `bot-<bot id>`，会话头、日志、未读“看到”的位置（`bots-seen`）、置顶、健康提醒都不动，不搬任何文件，不写迁移。

- 老状态根启动后：`chats({botId})` 只有主聊天一项；`bot-chats` 不存在时读作“没有别的聊天”。
- `list()` 的每项照旧带主对话的 `main`、`unread`、`last`（照旧是主聊天的），另加 `chats` 的摘要（第七节）。
- 远程服务升版本，旧窗口照通道规则得 `version-changed` 重载；没有数据层面的不兼容。
- 一句话都不会丢的依据：升级不碰会话库，不改 `bot-<bot id>` 的任何字节；验收里用字节比对守住（第十一节切片 A 的验收 1）。

## 三、几场聊天同时写同一份记忆

现状：记忆是 `bots://<bot id>/` 下的普通文件，经文件服务写；常驻部分在会话建立、压缩、`/reload`、`/clear` 时取快照（[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 输出 5）。

### 1. 谁能写

写授权从“会话 id 等于 `bot-<bot id>`”改成“会话 id 是这个 bot 的某场在用的聊天”（主聊天或记录里不在 `removing` 的聊天）。`nbook.bots` 在内存里维护 bot → 聊天会话 id 的集合，授权函数同步查它（现在的 `authorizeBots` 本来就是同步比字符串）。子代理、fork、别的 bot、退役的聊天照旧只读。

代价：读过外部内容的副聊天也能写常驻记忆，注入面从 1 场变成 N 场。和现状同一个已知风险（[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 已知限制第 1 条），不新增种类。

### 2. 怎么不互相盖掉

按写法分开看（从 [`agent/builtin-tools.md`](../../../../../docs/specs/agent/builtin-tools.md) 输出 5、10 与表推断）：

| 写法 | 并发下的行为 | 处理 |
|---|---|---|
| `edit`（行锚） | 行锚带标记，文件被别处改过后锚对不上、这次失败，模型重读再改 | 已经安全 |
| `edit`（replace） | `old_string` 匹配不上就失败 | 已经安全；匹配得上则只换那一段，不盖别处 |
| `write` 覆盖已有文件 | 后写的整份盖掉先写的 | **要补** |
| `shell` 直接写 | 不经文件服务 | 不管（现状同） |

推荐：`write` 覆盖一个已存在的 `bot://` 文件时，要求这个会话上一次读到它（`read` 的结果，或自己上一次 `write`）之后文件没变；变了就得 `stale-write`，结果提示“这个文件在别处改过了，先 `read` 再改，或用 `edit`”。只管 `bot://`（`nbook.bots` 的写入扩展里判，或经方案登记的写前检查，实现前先探针确认哪个入口拿得到“这个会话上次读到的标记”）。

- 依据：几场聊天同写一份记忆是这次新引入的并发；`edit` 两种写法已经自带冲突检测，补上 `write` 就闭合了。
- 代价：模型偶尔多读一次。用户在编辑器里改不受影响（用户不经这个判断）。
- 备选：所有会话、所有地址的 `write` 都要求先读（Claude Code 的做法）。更彻底，但改的是全部会话的工具行为，影响面大，这次不做，记进后续。

另在记忆槽的说明（[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 输出 5 的第 1 段）加一句：“几场聊天共用这些文件，改已有文件用 `edit`”。

### 3. 别的聊天记下的事，这一场什么时候看得到

| 内容 | 什么时候看得到 |
|---|---|
| 不常驻的记忆文件 | 立刻：模型 `read`、`grep` 时读的是磁盘 |
| 常驻部分（人设与 `alwaysLoad` 文件） | 这一场下一次压缩、`/reload`、`/clear` 时进提示词（现状规则，不变：每次请求重读会让整段对话的缓存失效） |
| 新增：变更提醒 | 一场聊天经 `write`、`edit` 写成功 `bot://memory/` 下的文件后，`nbook.bots` 给同一个 bot 的其余在用聊天各发一条**不唤起**的提醒（宿主身份，[`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md) 输出 112），写“聊天「<标题>」改了记忆：<地址列表>”。同一场聊天的提醒在被取走之前合并成一条（同一个 `key`，后来的替换前面的）。下一次模型请求时带上 |

- 依据：提醒附在请求末尾，不动前面的提示词，不破坏缓存；不唤起，不会因为别处写记忆而花钱。
- 代价：没打开的聊天发提醒要打开它（写日志）。只发给 30 天内有过活动的聊天，更早的到它下一次压缩、`/reload` 自然看到。
- 用户在编辑器里改记忆不发提醒（现状的“人设已变”提醒照旧只管人设）。

## 四、日程、周期任务、提醒与通知落到哪一场

| 来源 | 落到哪 | 依据与代价 |
|---|---|---|
| 日程目标是 bot（`{kind: "bot", id}`，现有条目全是这种） | 主聊天 | 现状不变；“没指定去处的落主聊天”是开发者定的 |
| 日程目标是某场聊天（新增 `{kind: "bot", id, chat: <chatId>}`） | 那场聊天 | 只有显式指定才这样 |
| 副聊天里的 Agent 用 `schedule_add` 排 | 缺省主聊天；参数 `here: true` 才落这一场 | 开发者说平时只看主聊天，提醒落到常看的地方。这放宽了“目标只能是自己所在的会话”（[`bots/schedule.md`](../../../../../docs/specs/bots/schedule.md) 输出 4）：同一个 bot 的聊天算一个信任域（与第三节写记忆同一个划法），所以放宽到“自己所在的 bot 的主聊天”，不能排给别的 bot、别的会话 |
| 副聊天的 `schedule_list` | 列目标是这一场的条目，加目标是这个 bot（主聊天）的 | 主聊天照旧列目标是 bot 的；副聊天要看到自己排到主聊天的条目 |
| 目标聊天被删除 | 条目改发主聊天，状态记一次“原聊天已删除，改发主聊天” | 不暂停：提醒的正文本身带着要说的事，丢了比落错地方更糟 |
| 后台任务的回执、子代理的提问提醒 | 派它的那场聊天（内核按 `caller` 定，不变） | 谁派谁收。聊天退役后回执丢弃，写诊断（第七节缺口 6） |
| 插件经 `scheduleKey` 或 `agentKey` 给 bot 发的通知 | 目标写 bot 就是主聊天 | 同第一行 |
| 未读与系统通知（窗口标题、状态栏“N 条新消息”） | 按聊天分别数；bot 联系人的数字是主聊天的未读，加上“别的聊天有未读”的标记与合计 | 界面怎么画由 t15 定，数据都给（第十节） |

日程视图“全部”页的目标列要能写“星璃 · 聊天「<标题>」”。

## 五、聊天能不能绑一本书

推荐：**主聊天永远不绑；新开的聊天可以在开的时候选一本书，之后不能换**，缺省不绑。

- 做法：`createChat` 收 `project`，建会话时作为主项目（会话本来就有主项目这一项，[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 1）。绑了书的聊天里 `project://` 可用、作品的规则文件生效、设定工具缺省就是这本书；`bot://` 与记忆照常（按 `owner`）。
- 依据：当初不绑的理由是“切书时上下文与权限都要跟着换”（第一节）。开时定、之后不换，没有这个问题；用户在一本书的窗口里和 bot 谈这本书时不用每次说“哪本书”。
- 代价：多一个选项；书被删除或移走后，这场聊天的 `project://` 读不到，按现有“主项目不在”的会话处理（与普通会话一样，从 Spec 推断，未验证）。第一版可以先不做，`project` 字段先留着恒为 null，等界面要了再开。
- 不选“照旧只用 `project` 参数”的理由：它对主聊天仍然够用，所以主聊天不变；只是给副聊天多一个选择。

这一条交开发者定（第十节问题 1）。

## 六、同时常开几场：内存、打开耗时与休眠

数据：一条 98,667 条事件的会话打开 1,140 ms、堆增 105 MB（负载约 24 时，提案第三节）；打开时从头归约、事件全部常驻内存。持有的会话不会空闲关闭（[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 24）。

推荐：**只持有主聊天**，别的聊天不持有。这就是“休眠”，不另做一套。

- 副聊天按普通会话的规则：没有引用、没有运行、30 秒没有调用就关闭（同上输出 6）；浏览器打开它、日程发进去、提醒唤起时再打开。
- 启动时只打开主聊天（现状），N 场聊天不增加启动耗时。
- 副聊天的未读与最后一句**不打开会话就能算**：用会话索引的 `runs`（最近 20 次运行的收口，含 `endedAt` 与那次运行的最后一句 `line`，[`harness/session.md`](../../../../../docs/specs/harness/session.md) 输出 22）。未读 = “看到”时刻之后收口、带 `line` 的运行数（一次运行恰好以一条不带工具调用的回复结束，与主聊天按消息数的口径基本一致）；超过 20 显示“20+”。“看到”对副聊天存运行的 `endedAt`，与主聊天的 seq 分开存。索引变了靠 `sessionsChanged`（同上输出 35）。
  - 代价：口径与主聊天不完全一样（被中断、出错收口的运行也有 `line` 时会算进去，实现时按 `reason` 只数正常完成的）；`last` 用 `line`（120 字的首句）而不是主聊天的 80 字摘要。
  - 依据：不为数未读把每场聊天都打开、订阅（订阅持有引用，会让会话一直开着）。
- 量：副聊天每次实际打开写诊断 `bots.chat-opened`（事件数、耗时），超过 2,000 ms 另写 `bots.chat-open-slow`，与主对话同口径（[`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md) 输出 6）。
- 估算（主 Agent 估算，未实测）：同时开着的只有用户正看着的几场加正在跑的几场。按每场几千到一两万条事件，单场几 MB 到十几 MB，打开几十到两百毫秒；10 场同时开着在 100 MB 量级，可以接受。到不可接受时再做检查点快照（提案第 14 小节第 5 条），不预先做。
- 上限：每个 bot 至多 100 场（第二节），防误操作；不按内存设上限。

## 七、派出去的会话

### 1. 是什么

“聊天派发会话”就是现有的子代理：聊天里的 Agent 用 `agent_spawn`（多数用 `async: true`）派出子会话，结果以回执回到派它的聊天（[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md)、[`agent/jobs.md`](../../../../../docs/specs/agent/jobs.md) 输出 13、14）。不另造“派发”的概念。

### 2. 归哪个 Bot、哪场聊天

不在子会话上另存归属，**由祖先链算出**：子会话会话头的 `caller` 一路往上，到有 `owner` 的根就是那场聊天（根的会话 id → 聊天记录 → 聊天 id），`owner.id` 就是 bot。

- 依据：`caller` 链与“有归属的根”今天已经在算（会话列表的排除、`ancestors` 的 `owner`，[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 25、[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 25）。“默认绑定到这个 bot”因此天然成立：子会话不能脱离派它的根。
- 代价：中间祖先的索引丢了时算不出（现有已知限制）；这类子会话在会话视图里归“未知来源”。

### 3. 会话视图要列什么、从哪取

会话视图（开发者选的“单独一个视图”）列**派出去的会话**：所有 bot 的所有聊天派出的子会话与更深的后代。普通会话（书里的对话）不在这里，它们照旧在资源管理器与会话列表里。是否也把普通会话并进这个视图交开发者定（第十节问题 2）。

每一行：

| 字段 | 来源 |
|---|---|
| 标题、Profile 名与图标 | 会话索引（`tree` 的 `name`、`profile`、`profileIcon`） |
| 属于哪个 bot（名字、头像）、哪场聊天（标题，已删除时标“所属聊天已删除”；bot 已删除时标“所属 bot 已删除”） | 新查询（缺口 1）给出根会话 id 与 `owner.id`，再对 `nbook.bots` 的 `list()`、`chats()` 查名字 |
| 父会话（孙会话时） | `parent` |
| 状态：在跑、等你处理、等父 Agent、空闲 | `tree` 的 `state` |
| 等你处理的事项数（审批、提问、模式切换） | 新字段（缺口 2） |
| 最近一次运行的收口与一行结果 | `runs` 的最后一项（`reason`、`line`、`endedAt`） |
| 最近活动时间、花费 | `updatedAt`、`spend` |
| 绑的书 | 会话的项目（与派它的聊天相同） |

筛选：按 bot、按聊天、按状态（在跑 / 等你 / 已结束）。排序：最近活动倒序。

### 4. 在主聊天里能做的事与缺的接口

| 操作 | 现在有没有 | 缺什么 |
|---|---|---|
| 看：这场聊天派出的会话与状态 | 有：`tree({sessionId})` 与 `treeChanged`（[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 21、22） | 主聊天要看**这个 bot 所有聊天**派出的时，没有按 bot 取的查询（缺口 1） |
| 批准、回答：子会话等用户的审批、提问、模式切换 | 有：后代的待处理事项停在祖先会话的停靠区、在哪答都行（[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 34） | 只覆盖本聊天的后代。主聊天要答副聊天派出的会话的事项，需要停靠区能收“同一个 bot 别的聊天的后代”（缺口 3） |
| 停：停一个派出的会话 | 部分有：`killJob`（停任务）、会话的 `abort`（停一个会话） | 没有“连它的后代一起停”（父会话中止只连带前台等着的子代理，[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 16）（缺口 4） |
| 追问：给派出的会话补一句，让结果回到聊天 | 部分有：用户可以在子会话里直接发话，但那是用户开的运行，结果不回到派它的聊天；Agent 用 `agent_send` 才会登记任务、回执回去 | 浏览器不能以父会话的身份发（会话身份只经同进程，插件也不能冒充会话，[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 2、21）（缺口 5） |
| 让 bot 自己去追问、去停 | 有：在聊天里对 bot 说，bot 用 `agent_send`、`kill`、`wait` | 只对本聊天派出的（`not-owner`，同上输出 9）。主聊天的 bot 要管副聊天派出的会话时同样受限（缺口 3 的另一半） |
| 删聊天或 bot 后不再被唤起 | 没有 | 缺口 6 |

缺口清单（都落在 `nbook.agent`，`nbook.bots` 只调用）：

1. **按归属取派出的会话。** `nbook.agent/sessions` 的 `page` 加 `owned: {plugin, id?}`：交回归属这个插件（与这个 id）的根的全部后代（不含根本身），每项是 `page` 的摘要加 `root`（根会话 id）、`ownerId`、`parent`、`depth`。`agentKey` 同样有。变化沿用 `sessionsChanged`。不为取数打开会话（读索引与关系表，同 `tree`）。
2. **等用户的事项数。** `tree` 与上一条的项加 `pending: {approvals, questions, modeRequests}`。只算打开着的会话（等用户的会话必定开着，不打开别的）。
3. **同一个 bot 的聊天共管后代。** 两半：
   - 停靠区：bot 档的对话视图除了本会话的后代，再收同一个 `owner` 的别的根的后代的事项（标来源聊天）。数据源是缺口 1 的查询加缺口 2 的计数，事项内容照现有的按会话取。
   - Agent 工具：`agent_send`、`agent_answer`、`kill`、`wait` 的 `not-owner` 判断放宽为“对方的根与自己的根同一个 `owner`、且自己是这个 `owner` 的主聊天”。只有主聊天能管别的聊天派出的，副聊天之间不互管（开发者说在主聊天里操作）。代价：放宽了一条权限边界，理由同第三节的信任域。
4. **停一棵。** 远程 `abortTree({sessionId})`：以用户身份停这个会话与它全部后代正在跑的运行、停掉它们名下的后台任务；缓冲区按用户的停止规则留着（`heldBy` 是用户）。
5. **以父会话的身份追问。** 远程 `followUp({sessionId, message})`：只对父会话是有归属的会话（聊天）的子会话可用，由 `nbook.agent` 以父会话的身份发（同 `agent_send` 带 `message`、`async`：登记任务，回执回到父会话），调用记录写明“用户经界面代发”。不开放给任意会话，免得浏览器能冒充任何会话。
6. **退役。** `agentKey.retire(sessionId)`：只有归属插件能对自己的会话调（门面按调用方核对 `owner.plugin`）。日志写一条 `retired`；之后 `send`、`start`、`resume`、`release` 得 `session-retired`；发给它的提醒不进缓冲区、不唤起，写诊断 `agent.notice-to-retired`（带来源与摘要）；读、订阅、`log`、`fork` 照常。退役不能撤销。`nbook.bots` 删聊天、删 bot 都调它。
   - 依据：第二节第 4 条讲的唤起问题；删除 bot 今天就有这个缺口。
   - 代价：内核或 `nbook.agent` 多一个状态。放在内核（新事件）还是 `nbook.agent`（会话索引标记、在服务层拦）在计划里定；倾向服务层，因为发提醒的任务中心与 `send` 都在 `nbook.agent` 这一层经过，内核不用认识“退役”。

### 5. 删了聊天或 Bot，派出的会话怎么办

- 删除时：它们正在跑的运行与后台任务被停下（第二节第 4 条第 3 步）；日志留着。
- 之后：会话视图照旧列出，标“所属聊天已删除”或“所属 bot 已删除”，能打开看、能 fork；能不能再发话——它们自己没退役，用户在里面直接发话可以开一轮，但结果回不到已退役的父聊天（回执丢弃并写诊断）。界面上对这类会话不出“追问”按钮（缺口 5 本来也只对父会话是在用聊天的可用）。
- 不级联退役子会话：子会话是普通会话，用户可能还要接着用它的结果。
- 删除 bot 时它全部聊天一起退役，主聊天也退役（修现有缺口）。

## 八、给外部 Agent（Codex 等）留位置

那边由事项“NeuroBook 用上自己的 AI 订阅”的评估在做，这里只保证数据不堵死：

- **bot 记录**加可选的 `runtime`：缺省（没有这一项）就是 NeuroBook 自己的 Agent；以后外部 bot 写 `{kind: "external", provider: "codex", …}`。外部 bot 的 `profile` 可以为 null（现在必有）。这次只在 Spec 草案里预留语义，不写代码：读到不认识的 `runtime` 时这个 bot 记不可用（`code: "unsupported-runtime"`），不当成记录读不懂、不影响别的 bot。
- **聊天记录**的 `sessionId` 是“这场聊天在 NeuroBook 会话库里的会话”。外部 bot 的聊天以后可以改成 `{backend: "external", ref: <外部线程 id>}`，所以聊天 id 不从会话 id 推导（第二节第 1 条）。
- **记忆**：外部 bot 也用 `bots://<id>/` 目录（外部 Agent 经 `nbook` 命令读写文件，[`agent/external.md`](../../../../../docs/specs/agent/external.md)）。写授权以后要加“这个外部 bot 的外部会话”一类调用方，这里不定。
- **派出的会话**：外部 bot 派的东西不一定是 NeuroBook 会话。会话视图的行以“会话”为单位，外部的工作以后作为另一种来源并进来，查询接口（缺口 1）不为它变形。

## 九、Spec 草案（不改 `implemented` 的正文）

下面是各 Spec 预期的改动要点。开发者定了第十节之后，另开一份 `docs/specs/bots/chats.md`（`draft`）承载第二、六节，其余以 `(planned)` 增量写进各自的 Spec。

| Spec | 改动要点 |
|---|---|
| 新 `bots/chats.md` | 聊天的身份、记录、新开、改名、收起、删除、打开、上限；副聊天的未读口径；`bots.chat-opened` 指标；验收见第十一节切片 A、B |
| [`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md) | 术语“主对话”改称“主聊天”（界面文字，id 与远程方法名不变）；删除 bot 时调退役；“删除 bot 不删主对话的日志”一条补“并退役” |
| [`bots/memory.md`](../../../../../docs/specs/bots/memory.md) | 输出 2 的“这个 bot 的主对话”改为“这个 bot 的在用聊天”；输出 5 说明加一句；新增“写入后通知别的聊天”；新增 `write` 的 `stale-write`；已知限制里“写授权认的是会话 id”扩到聊天集合 |
| [`bots/bots.md`](../../../../../docs/specs/bots/bots.md) | 远程服务升一版：`chats`、`createChat`、`openChat`、`setFolded`、`removeChat`、`chatsChanged`；`list()` 项加 `chats: {count, unreadOthers, dispatched: {running, waiting}}`；输出 6 加可选 `runtime`；输出 23 删除 bot 调退役 |
| [`bots/schedule.md`](../../../../../docs/specs/bots/schedule.md) | 目标加 `{kind: "bot", id, chat}`；输出 4 放宽到“所在 bot 的主聊天”，`here` 参数；目标聊天删除后改发主聊天 |
| [`bots/view.md`](../../../../../docs/specs/bots/view.md) | 联系人加聊天清单与派出会话的摘要；`open` 能指定聊天 |
| [`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) | `page` 的 `owned` 筛选（缺口 1）；`abortTree`、`followUp`（缺口 4、5）；`retire` 与 `session-retired`（缺口 6） |
| [`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) | `tree` 项加 `pending`（缺口 2）；`not-owner` 对主聊天放宽（缺口 3） |
| [`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) | 停靠区收同一个 `owner` 别的根的后代（缺口 3）；`agent.sessionOwners` 的 `open` 能带聊天 id |
| [`agent/jobs.md`](../../../../../docs/specs/agent/jobs.md) | 回执的去向是退役会话时丢弃、写诊断 |

## 十、要开发者定的

见 Task README 的“要开发者定的”。

## 十一、切片、验收与先后

先后：A → B → C、D（可并行）→ E → F。A、B 是地基；E 依赖 B 的退役与 A 的聊天记录；F 可以随时插，也可以不做。每片都先写 Spec 增量（`planned`），再实现，后端切片按快速审查，B、E 碰会话生命周期与权限边界，按深入审查。

### 切片 A：聊天记录与主聊天（`nbook.bots`）

范围：聊天记录、`chats`、`createChat`、`openChat`、`setFolded`、改名、写授权改为聊天集合、副聊天的未读、指标；不含删除（B）。

验收：
1. 老状态根（有 `bot-lyra`、有未读、有置顶、有健康提醒、没有 `bot-chats`）：升级后起服务端，`bot-lyra` 目录逐字节不变，`chats` 只有主聊天，`list()` 的 `unread`、`last`、`seenSeq` 与升级前相同。
2. `createChat`：建出 `bot-lyra.c1`，会话头 `owner` 是 `lyra`、Profile 是 bot 的；模型、审批模式与主聊天此刻相同，之后改主聊天不影响它；不在会话列表里；`bot://memory/a.md` 写入不问，子代理写得 `permission-denied`。
3. 第 1 步之后杀进程：重启后补建完成，只有一个 `c1`；同一个 bot 再建得 `c2`。
4. 重启后不打开副聊天（没有 `bots.chat-opened`）；副聊天里跑完一轮，`chats` 的 `unread` 是 1、`last` 是那一轮的首句，不打开会话算出；`markSeen` 之后清零，重启后仍是 0。
5. `setFolded` 在两个窗口间同步；主聊天 `setFolded`、`removeChat` 得 `main-chat`；第 101 场得 `too-many-chats`。

### 切片 B：退役与删除（`nbook.agent` + `nbook.bots`）

验收：
1. 副聊天 `async` 派一个子代理后删除聊天：子代理被停；之后人为让子会话再跑完一轮，回执不进已删聊天、它的日志在删除之后没有新的运行，有 `agent.notice-to-retired`。
2. 删除 bot：它的主聊天与副聊天都退役；同样的后台子代理场景不唤起任何一场。（修现有缺口，先写成失败的测试复现。）
3. 退役后 `send` 得 `session-retired`，读、`log`、`fork` 照常；日志字节除了 `retired` 一条之外不变。
4. 删除到提交点之后杀进程：重启后这场聊天不在 `chats`，退役与日程改向补做完。

### 切片 C：记忆并发

验收：
1. 两场聊天：A 写 `bot://memory/x.md`，B 的下一次请求末尾有“聊天「A」改了记忆：bot://memory/x.md”，B 前面的提示词与上一次请求逐块相同（缓存不坏）；B 没有被唤起。
2. B 先 `read` x，A 再改 x，B `write` x 得 `stale-write`；B 重新 `read` 后 `write` 成功。用户在编辑器里改 x 之后 B 的 `write` 同样得 `stale-write`。
3. A 在 30 秒内连写三次，B 只收到一条合并的提醒。

### 切片 D：日程落点

验收：
1. 副聊天里 `schedule_add` 不带 `here`：条目目标是 `lyra`，到点进主聊天；带 `here: true`：进副聊天。
2. 副聊天的 `schedule_list` 列出两条；主聊天只列目标是 bot 的那条。
3. 删除副聊天后，目标是它的条目到点进主聊天，状态有一次“原聊天已删除，改发主聊天”。
4. 现有日程的验收（[`bots/schedule.md`](../../../../../docs/specs/bots/schedule.md) 验收 1–8）照过。

### 切片 E：派出的会话（`nbook.agent` 接口 + `nbook.bots` 摘要）

验收：
1. 两个 bot、各两场聊天、各派两层子代理：`page({owned: {plugin: "nbook.bots"}})` 列出全部后代、不含聊天本身，每项 `root`、`ownerId` 对；按 `id` 筛只列这个 bot 的；不打开任何会话。
2. 副聊天派出的子会话等审批：主聊天的停靠区出现这个事项并标来源聊天；在主聊天批准，子会话继续。另一个 bot 的事项不出现。
3. 主聊天的 Agent 对副聊天派出的子会话 `agent_send` 成功；副聊天对主聊天派出的得 `not-owner`；别的 bot 的得 `not-owner`。
4. `abortTree` 停下子会话和它的孙会话的运行与后台任务。
5. `followUp` 发一句：子会话开一轮，跑完回执进派它的聊天；对普通会话的子会话得 `not-allowed`。
6. `list()` 项的 `dispatched` 计数随状态变化推 `botsChanged`。

### 切片 F（可选）：聊天绑书

验收：`createChat({project})` 的聊天里 `project://` 可用、作品规则文件生效、`bot://` 照常；主聊天没有这个选项；书删除后打开这场聊天按“主项目不在”处理。

## 十二、界面需要的数据与操作（给 t15）

- Bot 列表一项：名字、头像、主聊天的未读与最后一句、别的聊天有没有未读（合计）、派出的会话在跑几个、等你几个、置顶、不可用的原因。
- 展开 Bot：聊天清单（主聊天第一，其余按最近消息），每场标题、未读、最后一句、状态、是否收起、绑的书；操作：新开（可选标题、可选书）、改名、收起 / 展开、删除（确认框写明会停下这场聊天与它派出的会话）。
- 主聊天里：派出的会话一栏（本 bot 全部聊天派出的），每项标题、来源聊天、状态、等你几项、一行结果；操作：打开、停（一棵）、追问、批准与回答（在停靠区）。
- 会话视图：第七节第 3 条的列与筛选；操作同上，加 fork。
- 日程表单的目标选择器：bot（主聊天）或某场聊天。
