# t39 关键设计细节

本文件是 [plan.md](../plan.md) 第 3 节的展开，按片写（S0 内核、S1 到 S5 界面与宿主）。代码位置是 master 当日的行号。界面部分标明哪些需要先出静态稿、哪些照现有组件改。

## 0. 界面改动要不要出稿

都不需要先给开发者看静态稿，理由：没有新组件、新版式、新状态。

| 改动 | 性质 | 需要稿？ |
|---|---|---|
| S1 去掉被停止时的角色行标签 | 删一处重复文字，末尾那一行是现有的 | 否 |
| S2 叫法、占位、头行文字 | 只换文字；词已由开发者 2026-12-14 定，不是版式问题 | 否（不用图） |
| S0 内核第二次停止的清空 | 没有界面 | 否 |
| S3 清空时文字回到输入框 | 输入框内容变化，没有新控件 | 否 |
| S4 用时口径 | 数字变小，没有界面变化 | 否 |
| S5 列表少一行 | 少一行；行离开用资源管理器已有的列表过渡 | 否 |

界面里不新增任何解释内部处理的说明文字：不写“已为你放回输入框”之类，文字回到输入框这件事本身就是反馈；不写“主对话不在这里显示”。状态变化的动效：S3 里排队行离开、输入框出现文字都走已有的行为（排队区的行进出是现有的过渡，输入框内容变化不加动效）；S5 的行出现与消失沿用会话视图已有的行过渡；S1 去掉标签不需要过渡。开发服务上的点验（见 plan.md 第 7 节）要把这几处在不减弱动效的浏览器里点一遍。

## S0 内核：后到的停止升级成清空

### 现状（读实现，探针 4 在当前 master 上复现）

- `abortCommand`（`nb-harness/src/kernel/run/commands.ts:443`）同步读下范围（缓冲区全部条目的 id）与是否保留，交给 `control.recordStop`。
- `recordStop`（`run/control.ts:119-123`）：没有停止记录时建一条（`by`、`keep`、`scope`、`commands`）；已有时只把新指令的 `commandId` 挂进 `commands`，`keep` 与 `scope` 不更新。Spec（`harness/runtime.md` 输出 30）明写“两个发出者先后停同一次运行，以先受理的为准”，所以这是合同如实执行，不是实现偏差。
- 收口批（`run/settle.ts:122-131`）：范围里 `stop.keep` 为假且发出者能取消的写 `inputRemoved{by, reason:"aborted"}`，范围里其余就绪的写 `inputHeld{cause:{end:"aborted"}, heldBy}`；每个 `commands` 项各写一条 `commandAccepted`。
- 后果：先 Esc（或停止键，`input.cancelRun` 与 `composer.stop` 缺省都带 `keepQueue`）、运行还在 `stopping`，再点“停止并清空”：第二次得 `aborted: true`，话全部留成暂停。界面拦不全：停止菜单只在状态帧已到时置灰（`AgentConversationComposer.vue:248、781`），多窗口、帧到达前的点击、Esc 之后立刻点菜单都走得到。

### 设计

- `StopRecord`（`run/settle.ts:17-26`）：去掉 `keep`，加 `clears: {by: Issuer; scope: readonly string[]}[]`（可变数组，与 `commands` 一样在收口批开始组之前才会被改）。`by`、`scope` 仍是第一次受理的：`runEnded.stoppedBy`、留着的话的 `heldBy`、哪些就绪的话留成暂停都按它。
- `recordStop` 的入参改成 `{by, keep, scope}`。没有记录时：建记录，`keep` 为假时 `clears = [{by, scope}]`，为真时空。已有记录时：挂 `commands`；`keep` 为假时再往 `clears` 记一项 `{by, scope}`（这一次受理那一刻的缓冲区条目），`keep` 为真时什么都不记。
- 收口批：一条缓冲区里的话被清掉，当且仅当 `clears` 里有一项的 `scope` 含它的 id 且这一项的发出者 `canRemove`（`run/permissions.ts:38`）；`inputRemoved.by` 是那一项的发出者（`byField`）。第一次受理范围里没被清掉的就绪的话照旧 `inputHeld{heldBy: 第一次的发出者}`；只在后到的范围里、没被清掉的就绪的话（后到的发出者无权取消它，例如宿主只能取消自己排的）落到 `rest`，按收口原因留着、不带 `heldBy`（它们不是第一次停止的范围，与输出 30“范围之后才到的话按各自的发出者处理”一致）。
- 不动：停止进行中收口批已开始组（`#settling`）之后到的 `abort` 仍得 `{aborted: false}`、不写日志；后到的 `abort` 的 `commandAccepted` 仍写进同一批、交回 `{aborted: true}`；`abort{runId}` 点名的不是在跑的那次时仍不动缓冲区。
- 取舍：不把后到的范围并进第一次的 `scope`、也不把 `by` 换成后到的：两个发出者权限不同（`canRemove`），并成一个会让宿主的第一次停止替用户清空、或让用户的第二次停止替宿主留着；清空表逐项带发出者，各人只清自己能清的。不做“保留也升级”：保留从不删话，后到的保留不撤销已有的清空。

### 要改的 Spec 与测试

- `docs/specs/harness/runtime.md` 输出 30（第 96 行）把“两个发出者先后停同一次运行，以先受理的为准：清空与否、`heldBy`、`runEnded.stoppedBy` 都按它；后到的 `abort` 不改变它们，它的 `commandAccepted` 同样写进收口批，交回与第一个相同的 `{aborted: true}`。”改成：两个发出者先后停同一次运行，`runEnded.stoppedBy`、留着的话的 `heldBy` 按先受理的；清空按各次受理累加：后到的不带 `keepQueue` 的 `abort` 再把它受理那一刻缓冲区里它能取消的话也清掉（`inputRemoved.by` 是它），先受理的是清空时后到的保留不改变；后到的 `abort` 的 `commandAccepted` 同样写进收口批，交回 `{aborted: true}`。第 286 行“记下此刻缓冲区里的条目与停的人”的说明跟着看一遍。验收 13 末句“用户随后 `abort{keepQueue}` 同一次运行不改变它”仍成立，保留；新增验收 27（见 spec-and-tests.md）。
- 真实内核用例（`buffer.test.ts`，与现有“停止留着”那组并排；都用 `createTestSession` 与真实 `abort`，不用替身）：
  1. 用户 `abort{keepQueue:true}`，停止进行中（工具还在跑）再 `abort`（缺省）：运行收口后缓冲区为空，两条话各有 `inputRemoved{reason:"aborted"}`，`runEnded.stoppedBy` 是用户，两次都得 `{aborted:true}`、各一条 `commandAccepted`。这条就是探针 4 的脚本，实施前先看它在改前失败。
  2. 反过来先缺省后保留：仍清空，后到的保留不撤销。
  3. 两次之间又排了一条话：它在第二次的范围里，被清掉；第二次之后才排的不在范围里，按输出 104 处理（留着）。
  4. 宿主先清空自己开的运行、用户后到的缺省停止：用户能取消的全清（含宿主第一次留成暂停的用户的话）；反过来用户先保留、宿主后到的缺省停止：只清宿主自己排的，用户的话仍是 `heldBy` 用户。
  5. 变异：把 `recordStop` 里“后到的往 `clears` 记一项”去掉，用例 1 要失败；去掉 `canRemove` 的发出者核对（用后到的发出者替第一次的），用例 4 要失败。
- 还要做的：提案 `docs/proposals/agent-input-buffer-states.md` 的“八、决策记录”末尾追加一条（只追加，不改第 69 行正文），指向输出 30。nb-harness 的 CHANGELOG 一条。

## S1 被停止时“已停止”只写一次

现状：

- 角色行的状态标签：`nb-agent-ui/src/vue/stream/AgentConversationTurn.vue:141-149` 的 `statusLabel` 在 `stopped` 时返回“已停止”，`:280` 画成 `acv-badge--state`。
- 末尾一行：`:342-344`，`turn.status === 'stopped'` 时方块图标加“已停止”，样式 `.acv-stopped`（`:560-572`）。
- 文档里两处都写了：`AgentConversationTurn.md:16`（“出错、已停止也在这里”）与 `:20`（“被停止时末尾显示已停止”）；Spec 在 [`ui/agent-conversation-view.md`](../../../../../../docs/specs/ui/agent-conversation-view.md) 的角色行一条（“状态”）与第 264、322 行（“被停止时末尾显示已停止”）。

设计：`statusLabel` 的 `stopped` 分支返回空串（`running`、`waiting`、`error` 不动），角色行的 `v-if="statusLabel"` 随之不画。保留末尾那一行：它出现在停下的位置，整轮收起时仍露出（它在 `acv-blocks` 里、过程之外），而且被停止没有第二处内容要写（出错的标签与错误块文字不同，所以出错不改）。

为什么不留标签、删末尾：末尾那一行是 Spec 与已有 e2e 认的位置（`agent-conversation.e2e.ts` 里还有 `getByText("已停止")` 的计数断言，压缩那条要 0 个）；标签离停止点远，长回复里看不到。

要核的：`Spinner` 的 `label` 仍读 `statusLabel`，只在 `running` 时画，不受影响；`turn.status` 的 `data-status` 属性不动（e2e 与样式有人读）。

## S2 叫法统一

开发者 2026-12-14 定（plan.md Context 的名词表）：补充说明不变；Ctrl/⌘+回车发的改叫“稍后发送”；两种合起来叫“待发消息”。英文：补充说明 Add note（发送键）与 Note（列表标签）不变；稍后发送 Send later；待发消息 pending messages。只改文案，不加解释文字。

### 文案键（改什么、从什么到什么）

nb-agent-ui 的 `src/locales/zh-CN.ts` 与 `en-US.ts`（行号是 master 当日的，中文行/英文行）：

| 键 | 行 | 中文：现在 → 改成 | 英文：现在 → 改成 |
|---|---|---|---|
| `composer.placeholderRunning` | 175 / 184 | 回车补充说明，Ctrl+回车排队 → 回车补充说明，Ctrl+回车稍后发送 | Enter to add a note, Ctrl+Enter to queue → Enter to add a note, Ctrl+Enter to send later |
| `composer.placeholderRunningQueue` | 177 / 186 | 回车排队，运行结束后发送 → 回车稍后发送，运行结束后发出 | Enter to queue until the run ends → Enter to send later, after the run ends |
| `composer.placeholderHeld` | 180 / 189 | 按回车继续排队的话，或输入新消息一起发 → 按回车发出暂停的待发消息，或输入新消息一起发 | Enter sends the paused messages; or add one → Enter sends the pending messages; or add one |
| `composer.placeholderResumeHeld` | 181 / 190 | 上次运行已中断，排队的话已暂停。按回车继续 → 上次运行已中断，待发消息已暂停。按回车继续 | Interrupted, messages paused. Enter to continue → Interrupted, pending messages paused. Enter to continue |
| `composer.placeholderResumeHeldError` | 185 / 194 | 上一轮出错了，排队的话已暂停。按回车继续 → 上一轮出错了，待发消息已暂停。按回车继续 | The last turn failed and your queued messages are paused. Press Enter to continue → The last turn failed and your pending messages are paused. Press Enter to continue |
| `composer.stopClearing` | 187 / 196 | 停止并清空排队（{{count}} 条） → 停止并清空待发消息（{{count}} 条） | Stop and clear the queue ({{count}}) → Stop and clear pending messages ({{count}}) |
| `composer.sendQueued`（只许稍后发送时的发送键标题） | 199 / 208 | 排队 → 稍后发送 | Queue → Send later |
| `composer.queued.label`（列表的读屏名） | 262 / 270 | 排队中的消息 → 待发消息 | Queued messages → Pending messages |
| `composer.queued.followup`（行标签） | 264 / 272 | 排队 → 稍后发送 | Queued → Send later |
| `composer.queued.held`（头行） | 267 / 275 | `held` → 改名 `held_other`：已暂停 {{count}} 条 → 已暂停 {{count}} 条待发消息 | `held` → 拆成 `held_one`：`{{count}} pending message paused`、`held_other`：`{{count}} pending messages paused`（英文带数量的键写 `_one`、`_other`，见 `en-US.ts` 首行注释） |

两处对齐要求（设计审查 F6）：`composer.queued.held` 不在 `locales.test.ts` 的旧表（LEGACY）里，走“旧表之外的键”那条检查（`locales.test.ts:442-457`）：中文有 `_other` 才算带数量，此时英文必须写 `_one` 与 `_other`；中文若仍写无后缀的 `held`，检查失败，而且按 `zh-CN.ts` 文件头（1-7 行）的说明，带 `count` 时中文取不到自己的无后缀键、会显示英文的 `_other`（中文界面串英文）。所以中英两份必须一起改。`composer.stopClearing` 同样带 `{{count}}`，但英文括号写法“Stop and clear pending messages (1)”不分单复数，保持不拆（中文无后缀、英文无后缀，检查通过）；实施者不要顺手拆。

不改的键：`step.steer`（120 / 123）、`composer.placeholderRunningSteer`、`composer.sendRunning`（补充说明 / Add note）、`composer.queued.steer`（补充说明 / Note）、`composer.queued.heldItem`（已暂停：{{text}}）、`composer.sendAfterRun`（运行结束后发送）。

neuro-book agent 插件的 `src/plugins/agent/locales/zh-CN.json` 与 `en-US.json`（两个文件行号相同）：

| 键 | 行 | 中文：现在 → 改成 | 英文：现在 → 改成 |
|---|---|---|---|
| `resumeMode.title` | 112 | 继续时怎么发留着的话 → 继续时怎么发暂停的待发消息 | Sending held messages when you continue → Sending paused messages when you continue |
| `resumeMode.description` | 113 | 停下或出错后排队区里留着的话，点继续或回车时怎么发 → 停下或出错后暂停的待发消息，点继续或回车时怎么发 | How messages paused in the queue after a stop or an error are sent when you press Continue or Enter → How pending messages paused after a stop or an error are sent when you press Continue or Enter |
| `resumeMode.choices.keep.title` | 119 | 保留原插话与排队 → 保留原补充说明与稍后发送 | Keep steers and queued messages as they were → Keep notes and send-later messages as they were |
| `resumeMode.choices.followups.title` | 122 | 按排队顺序 → 按先后逐条发送 | Send in queue order → Send one by one, in order |
| `tasks` 分组里会话状态文字的 `held` 一档（与 `replying`、`approval`、`question` 并列） | 960 | 有留着的话等你放行 → 有暂停的待发消息等你放行 | Held messages waiting for you to release → Paused pending messages waiting for you to release |
| 留着的原因 `held.idle` | 470 | 空闲时排的 → 空闲时发的 | Queued while idle → Sent while idle |

`resumeMode.choices.merge.title`（合并一起发）不改。`agent/shared/settings.ts` 里的设置键与取值（`"merge" | "keep" | "followups"`）不改。

### 要一起改的字面量（文件:行，master 当日）

Spec（先改 Spec 再实施，清单与每句改法见 [spec-and-tests.md](spec-and-tests.md) 第 1 节）：`agent/conversation.md` 58、108（“在排队消息与可用性提示的上面”，写的是列表）、127、132、133、134、135、137、144、148、149（“（planned）Ctrl/⌘+回车排队”）、314（验收 5 用的是“排着的话”，不含“排队”二字，按“排着”“留着的话”也要搜）、317；`ui/agent-conversation-view.md` 118、129、327、328（“运行中允许排队时为 followup”）、349、350、351、352、355、356、357、363、376、450、515、527、543、544、545、584（验收索引里的“排队区”）；`bots/schedule.md` 164、225（引号里复述旧停止菜单措辞“停止，排队的留着”）；`agent/skills.md` 24（“排队中的话在‘看上下文’的预览里看不到 Skill 正文”，用户读得到）。`agent/subagents.md` 85 的“回答已排队”说的是子代理应答排进运行，不是待发消息，不改。

组件同名 `.md` 与说明（界面叙述改叫法，别名保留旧词供检索）：`AgentQueuedMessages.md` 3（别名保留“排队消息”“排队区”，另加“待发消息”）、8、12、14、15、50；`AgentConversationComposer.md` 8、14、16、31、32、34、82、83、85、93（先逐行读再改：“允许排队时”这类讲投递方式的写“允许稍后发送时”，字段名 `canQueue`、`followup` 不改）；`AgentConversationView.md` 155；`vue/README.md` 13；`AgentNoticeCard.md` 14。

nb-agent-ui 测试：

- `locales.test.ts`：125、127、131、183、185 改成新词；另把没钉的 `composer.placeholderHeld`、`placeholderResumeHeld`、`placeholderResumeHeldError`、`composer.stopClearing`、`composer.queued.held`（英文的 `_one`、`_other` 两条）钉上；再加一条“两种语言的用户可见目录里不含‘排队’、‘排着’与 queue（键名除外）”的断言。
- neuro-book 的 `src/plugins/agent/locales.test.ts`：对 `locales/zh-CN.json`、`locales/en-US.json` 做同样的断言（上面表里的三处“排队”、英文的 queue、Queued），并把 `resumeMode` 三项的 `description` 也钉上（`agent/shared/settings.test.ts` 已断言三项标题）。
- `AgentConversationComposer.dom.test.ts`：553、562、584、627 的占位字面量，652、659 的停止菜单名“停止并清空排队（N 条）”。
- `AgentQueuedMessages.dom.test.ts`：45 的用例名、48 的标签期望（`["补充说明", "排队", "日程"]` 改成 `["补充说明", "稍后发送", "日程"]`）、55、57、97 的“已暂停 N 条”改成“已暂停 N 条待发消息”。
- `AgentConversationView.dom.test.ts`：668、674（只许排队时发送键标题写“排队”改“稍后发送”）。

neuro-book：

- `agent/shared/settings.test.ts`：23、28 的三项名（`["合并一起发", "保留原补充说明与稍后发送", "按先后逐条发送"]`）。
- `agent/session-host.test.ts`：298、361、370、392、432、462 里的描述与等待提示用了旧词，不影响断言，S2 顺手改，S3 在 432 附近加新用例。
- e2e：`agent-conversation.e2e.ts` 506 的用例名、524 与 554 的“已暂停 N 条”（改成“已暂停 N 条待发消息”）、525 的占位正则（`上次运行已中断，排队的话已暂停` 改成 `上次运行已中断，待发消息已暂停`）、542 的用例名、574 的菜单名（`停止并清空待发消息（1 条）`）；`lab-agent-ui.e2e.ts` 305、597、612 的用例名，620 与 627 的菜单名（`停止并清空待发消息（2 条）`），642 的 `3 paused`（改成 `3 pending messages paused`）。
- Lab 场景标签（只开发者看）：`composer.scenes.ts` 44、55、217，`view.scenes.ts` 401 里的“排队”改“待发消息”或“稍后发送”（按上下文：说两种合起来用“待发消息”，只说第二种用“稍后发送”）；Lab 固件注释里的“排队”不动。

不改：`composer-actions.ts` 与各处代码注释里的“排队”“排队区”“留着的话”（理由见 plan.md 的名词表后一段）；`nb-agent-ui/README.md` 132 的 `canQueue`；已接受提案里的旧叫法。

### 头行与占位放得下

头行文字变长（多了“待发消息”），S2 要在 Lab 的英文场景（`view.scenes.ts` 503 的“留着的话（英文）”）与 390 宽截图里核对原因先截断、“继续”仍完整露出（`ui-development` 第三节第 7 条；现有规则是原因先截断、“继续”保留）。占位的新句子比旧句子长约三个字，单行占位放不下时省略号，沿用现有的“占位文字比宽度长：单行，不折行”场景（`index.ts` 257）看一眼。

### P4 的复核

探针（[evidences/stop-probe.txt](../evidences/stop-probe.txt)）里停止后待发消息都是暂停，`continuable()` 为 null，所以占位走 `placeholderHeld`，这一句的词是问题所在；继续之后待发消息为空，占位回到普通。报告里“继续完成之后占位仍旧”没复现。S2 写一条组件测试：有暂停的话时占位是上面那句，暂停清空后（宿主给空的 `queued`、`resume` 为 null）回到“输入消息，回车发送”。测试过了就不追；真的复现再回头查，不预先猜原因。

## S3 停止并清空把话还回来

### 读实现确认的时序（不是按名字推断）

真实内核探针（[evidences/stop-probe.txt](../evidences/stop-probe.txt) 的探针 2、[evidences/draft3-probes.txt](../evidences/draft3-probes.txt) 的探针 3、4）：

1. 点下去那一刻内核登记停止（`recordStop`，`nb-harness/src/kernel/run/commands.ts:443`），清空的是登记那一刻服务端缓冲区里的条目；真正删除发生在运行收口的批里，每条写一条 `inputRemoved{reason:"aborted"}`（`run/settle.ts:122-131`）。工具还在跑时，运行状态是 `stopping`，转录器里的待发消息仍在。
2. 停止中又排的话不在范围里，收口后是 `inputConsumed`，不被清掉。
3. 收口批里的帧顺序（探针 3）：`runEnded`、每条被清的话一条 `inputRemoved`（按缓冲区顺序）、`commandAccepted`、`wakeGate`，然后状态帧 `idle`。用户停的，`inputRemoved` 的 data 里没有 `by`。
4. 缓冲区条目的发出者：用户自己的没有 `by`（`queuedOf`，`nb-agent-ui/src/kernel-transcript.ts:392-412`，`by.kind === "user"` 时不带），别人的有。`stopClearingOf`（`web/session-host.ts:1417-1421`）也按这个判，N 是全部条数。
5. `abort` 结果与帧的先后：探针里（同进程）帧先于结果；产品里帧走订阅、结果走 RPC 响应，没有合同保证（设计审查 F3）。设计不依赖这个先后。

### 设计

还话以日志帧为准，不再在点击时拍快照（点击到内核登记之间服务端缓冲区可能已变：先前的草稿 2 在这里有两个窗口，设计审查 F2）。

`web/session-host.ts`：

- `Current`（`:419` 起）加 `clearing: boolean`：本窗口在这个会话上发起了“停止并清空”、还没了结。
- `composer.stop` 分支（`:2262-2270`）：

```
case "composer.stop":
case "input.cancelRun": {
    if (target === null) return;
    stopRequestedAt = deps.now(); bump();
    const clearing = action.type === "composer.stop" && action.clearQueue === true;
    if (clearing) target.clearing = true;
    const result = await remote.abort({sessionId: target.id, commandId: commandId(), ...(clearing ? {} : {keepQueue: true})});
    // 没停下任何运行（空闲、已在收口）或调用失败：清空不会发生，不再等帧。结果未知时同样不还。
    if (clearing && !(result.ok && result.value.aborted)) target.clearing = false;
    else endClearingWhenIdle(target);
    return;
}
```

- `processFrame`（`:679-689`）在 `target.transcript.applyEvent(event)` 之前：事件是 `inputRemoved`、`data.reason === "aborted"`、`target.clearing` 为真时，从 `target.transcript.queue()` 按 `data.id` 找出这一条；它没有 `by`（用户自己的）且文字去空白后不空，就记下；`applyEvent` 之后把记下的文字交给 `restoreToDraft(target, text)`。别的发出者的话（有 `by`）、别的原因的移除（`reason` 不是 `aborted`，例如用户在列表里点取消、“取出来改”）都不还。
- `endClearingWhenIdle`：`target.clearing` 在 `abort` 已返回 `aborted: true` 并且转录器的运行状态回到 `idle` 时清掉。后者放进 `afterChange`（`:713`，每处理完一帧都走）与 `abort` 返回处各查一次，谁后到谁清（帧与结果的先后不定）。收口批里 `inputRemoved` 都在状态帧 `idle` 之前（探针 3），所以标记活到所有要还的话都处理完。重连、换会话会换掉 `Current`，标记随之消失。
- `restoreToDraft(target, text)`：与 `queued.edit`（`:2293-2302`）抽成同一个 `appendToDraft`：`setDraft(draftText === "" ? text : `${draftText}\n${text}`)` 后 `bump()`，一条一条接，多条话的分隔与顺序就是帧的顺序（缓冲区顺序），单个换行（设计审查 F4：不再另用空一行）。`target` 不是当前会话时不会收到这些帧（`processFrame` 对已不是当前的会话直接返回，`:685`），见已知限制。
- 输入框回到文字后焦点：菜单关上时焦点已回编辑器（`AgentConversationComposer.vue` 的 `closeAutoFocus`），不再动。
- Lab 夹具 `plugins/lab/web/fixtures/nb-agent-ui/composer-host.ts:165-169` 的 `composer.stop` 同样在 `clearQueue` 时把用户自己的话放进 `composer().draft`（夹具没有内核，直接做，拼接规则与宿主一致），让 Lab 与 e2e 看得到。

### 为什么这样

- 先“停止”后“停止并清空”：S0 之后第二次受理会把话清掉并写 `inputRemoved`，本窗口收到帧就还；不会出现“话还回输入框、同一批话还在暂停列表里”的重复。
- 别的窗口发起的清空：本窗口没有 `clearing`，不还；它的列表随帧变空，话在发起的那个窗口的草稿里。
- 点击到登记之间别的原因取走或新排的话：以内核真正删掉的为准，不会多还或少还。
- 内核没清的话（别的发出者的话）本来就不是用户自己的，不还、也不会误还。

### 已知限制

- 不改内核 `abort` 的返回值（nb-harness 公开接口，提版代价），也不让它带被清的条目 id。
- 点了清空后，收口前切到别的会话：这个窗口不再处理旧会话的帧，话被清掉而不还。窗口是“等工具收口的几秒内又切走”。
- `abort` 结果未知（连接断开）而清空其实已发生：重连按快照重建，没有 `inputRemoved` 帧，不还；结果未知时话多半还在列表里。
- 附件不随文字回来：待发消息里的附件现有“取出来改”也只还文字，沿用。
- 只有点的那个窗口的草稿得到文字。

## S4 用时只算运行自己跑的时间

### 现状

`conversation-turns.ts:760-765`：`durationMs = end - start`，`start` 是这一轮第一条有真实时间的消息，`end` 是最后一条消息的时间（运行中是 `now`）。一轮里的出错后继续、停止后继续、重启后继续都是在同一轮里新开一次运行：`start` 命令写 `runStarted` 加 `turnStarted{inputId: null}`（`nb-harness/src/kernel/run/commands.ts:328`），不新增用户消息，所以空档整个算进了用时。

重启的情形更偏（探针 5）：服务端被杀时没有收口事件，重开会话时补写的整个批（`recover.ts:73-87`：未配对的工具结果、`modelFailed{interrupted}`、`turnEnded`、`runEnded{interrupted}`）共用重开那一刻的时间戳（`dispatch/core.ts:488`，一批只取一次 `clock.now()`），崩溃前最后一个事件是更早的时间。转录器里 `modelFailed{interrupted}` 合成的消息（`kernel-transcript.ts:755`）的时间戳也是重开那一刻。

### 设计

转录器 `nb-agent-ui/src/kernel-transcript.ts`（跟帧与按路径重建共用同一个归约，两路都要给同样的结果，测试沿用 `expectConsistent`）：

1. 取点（审查 F5）：在 `notePath`（对每个路径事件都先于分发调用）里记两个时间：这次运行里最近一个路径事件的时间 `runLastAt`、和比它早的最近一个不同时间 `runPrevAt`（`runStarted` 重置为它自己的时间）。只记 `scope === "path"` 的事件，不记 session 级事件：重开时会写一条 session 级 `profileChanged`（也是重开时刻，探针 5），而且按路径重建拿不到 session 级事件，两路才一致。`runEnded` 到达时，上一次运行的结束时刻 `endedAt`：`reason` 是 `interrupted` 时取 `runPrevAt`（时间戳严格早于 `runEnded` 的最后一个路径事件；没有更早的取运行开始），其他原因（`error`、`aborted`、`finished`……）取 `runEnded` 自己的时间。压缩运行（`runKind === "compact"`）不参与，与现有 `lastChat` 的做法一致。
2. 在一次接着跑开始时，空档 = 这次 `runStarted` 的 `at` − `endedAt`：`runStarted` 处（`lastChat` 被新运行覆盖之前，`kernel-transcript.ts:773`）读上一次对话运行的 `lastChat.end`，是 `interrupted`、`error`、`aborted` 才算空档，先暂记；紧随其后的 `turnStarted` 的 `inputId` 为 null 才确认（带话开新一轮的丢掉暂记）。确认后记成待挂的 `pendingIdleMs`，由下一条进入 `logged` 的消息带走，字段 `idleBeforeMs`（新增，可选，类型在 `types.ts` 的各消息视图上）；运行收口时清掉没带走的。带走的方式：把 `kernel-transcript.ts` 里 15 处 `logged.push` 收成一个 `pushMessage` 出口（只此一处读写 `pendingIdleMs`），不在每个分支各写一遍。开新一轮的话（用户在出错之后又打了新话，`turnStarted` 带 `inputId`）本轮起点已经是新话的时间，不挂空档，否则会多扣。
3. `computeMetrics`（`conversation-turns.ts:725-770`）把这一轮 `group` 里各条消息的 `idleBeforeMs` 加起来，从 `end - start` 里扣掉，扣后不小于 0；运行中的用时（`end = now`）同样扣。状态栏的运行计时（`AgentStatusBar.vue:47`）本来就是单次运行口径（`startedAt` 在 `runStarted` 设、`runEnded` 清），所以“状态栏计时是单次运行、轮用时是各次运行之和”，两者不矛盾，Spec 里写明（设计审查 F10）。

用时仍是“按消息开始时间的近似”，扣的是运行之间的空档，等你批准与回答的时间不扣（运行没停，Spec 的用时里本来就含它）。

### 测试（真实内核，三条路径各一条）

- 出错后继续：测试模型脚本里让一次请求失败、`clock.advance` 一段空档后 `start`；停止后继续：`abort`、`advance`、`start`；两条都用 `createTestSession` 与可注入时钟，断言 `idleBeforeMs` 等于空档，`computeMetrics` 得到的用时不含它。
- 崩溃后继续（daily 发现 5 第 2 条“0:18”就是这条路径）：用 nb-harness 现成的 `kill -9` 夹具（`packages/nb-harness/tests/kernel/fixtures/crash-session.ts`，`in-tool` 模式，调用方式照 `nb-harness/src/kernel/run/control.test.ts:568-591` 的 `crash()`），父进程用自己的 `TestClock` 先推进一段再 `createTestSession({store, open, clock})` 重开，再 `start`。夹具路径从 nb-agent-ui 的测试里用 `@notnotype/nb-harness/package.json` 的目录推出；推不出时把子进程那一小段（约 30 行）抄成 nb-agent-ui 自己的测试夹具，不让测试里写死相对路径。断言：`idleBeforeMs` = 续跑开始 − 崩溃前最后一个路径事件的时间（不是重开时刻）；合成的 interrupted 消息不被误当作续跑的第一条消息。
- 优雅关闭后重开（`TestSession.reopen()` 就是 `closeSession` 加 `openSession`，探针 6）：另写一条，记录“被中断的运行在最后一个事件之后的时间不计入”这条已知限制。
- 这些都过 `expectConsistent`（跟帧与按路径重建一致）。合成消息的 `conversation-turns.test.ts` 另测：带 `idleBeforeMs` 的扣除、扣到不小于 0、新话不扣。变异：把中断取点改回 `runEnded` 的时间，崩溃那条要失败。
- 前提也钉住：`control.test.ts` 的“崩溃与恢复”里加一条断言，恢复批的事件时间戳等于重开时刻、崩溃前的事件更早（S4 的取点依赖它，内核改了这个行为时要看到）。

旧适配器 `nb-agent-ui/src/harness.ts` 不改（不再接新会话）。已有会话刷新后用时变小，属于修正，不迁移。

## S5 “开着的”不列有归属的会话树

### 现状

- 来源在 `agent/web/explorer-conversations.ts:25-30`，`open` 直接是插件传进去的 `openSessions`（`agent/web/plugin.ts:459`、`:1166`）；`page` 按作品分批，已按 `agent/sessions.md` 输出 25 排除有归属的。
- 宿主 `SessionHost.owner`（`session-host.ts:368`、`:2638`，`undefined` 是还没读到，`null` 是没有归属）与载入时取的祖先链（`Current.ancestors`，`:426、:1280-1290`；祖先里 `owner` 有值说明在有归属的树里）已经同步可读；插件另有按 id 异步读的 `ownerTable`/`ownedTree`（`plugin.ts:484-511`，`focus-session` 用它决定打开到消息视图），它把读失败也当作“没有归属”，不能当终值用。
- 资源管理器侧：`session-list.ts:222` 的 `opened = source.open()` 就是“开着的”的行表，行与当前对话同一刻出现；`controller.ts:880-885` 的 `followRow` 在“开着的”里找不到行时直接返回、不清 `followPending`。
- Spec：`agent/conversation.md` 输出 72 说开着的对话与 `focusedSession` 同一来源；输出 59 与 `workbench/files-explorer.md:218` 写“当前对话换了会话：‘开着的’里展开它并滚进视野”。

### 设计

- `SessionHost` 新增 `ownedTree: ComputedRef<boolean | undefined>`（`session-host.ts:368` 旁，实现在 `:2638` 的 `owner` 旁，同样读 `revision`）：当前会话 `owner` 是对象为 `true`；`owner === null` 时看祖先：祖先已读到（成功读到、哪怕是空数组）则 `ancestors.at(-1)?.owner !== undefined`；`owner` 或祖先还没读到、或祖先读失败（`:1290` 的失败分支）为 `undefined`；没有会话为 `undefined`。祖先读到的标记记在 `Current` 上（新增一个布尔），不靠“数组为空”判断。祖先读到（或读失败）之后要补一次 `bump()`（`:1289-1290` 的两个分支之后；载入末尾的 `afterChange` 是否 bump 实施时核对，不指望它），否则 `ownedTree` 的计算属性不重算。
- 插件里 `explorerOpen = computed(() => openSessions.value.filter((item) => !ownedByHost(item.sessionId)))`，`ownedByHost(id)` 遍历 `hosts` 里 `sessionId.value === id` 的宿主，有一个报 `ownedTree.value === true` 就是有归属。纯函数 `withoutOwnedTrees(open, isOwned)` 放在 `conversation-focus.ts`（与 `openConversations` 并排），插件的 `open` 传 `() => explorerOpen.value`。不改 `openSessions` 本身、`focusedSession`、消息视图与 `focus-session`。
- `undefined`（判不出归属）当没有归属、先显示，不缓存成终值：宿主每次载入重算，瞬时读失败不会让主对话永远留在列表里。bot 的主对话通常由 `focus-session` 打开，归属表（`ownerTable`）已先读到，宿主创建时 `owner: owners.known(id)` 就有值，几乎不会先显示再收起；普通会话的头读取是同一次载入里的几毫秒，不改变显示。
- 跟随当前对话：`followRow`（`controller.ts:880`）在 `scope() === "open"` 且找不到行时也清掉 `followPending`（原来只有“全部”清）。“开着的”的行表与当前对话是同一个来源，找不到行就是被过滤了，不会稍后才出现；不清的话每次 `rows` 变化都会再进 `follow()` 空转。当前对话有归属时不展开、不滚动、不发 `scrollRequest`。
- Spec：`workbench/files-explorer.md:218` “跟随当前对话”加“当前对话有归属时不在‘开着的’里，不展开也不滚动”，验收 44 写成可测断言；`agent/conversation.md` 输出 59 的“资源管理器据此标出与跟随”补一句同样的限定；输出 72 去掉“两者不会对不上”，改成“开着的对话”给资源管理器时不含有归属的会话树，`focusedSession` 不受影响。`plugin.ts:455` 的注释同步改（“两处都读它，不会对不上”这一不变量被有意打破）。
- 当前对话是主对话时：`OpenConversation.current` 的那一项被过滤掉，会话视图没有“当前”行，这是预期；资源管理器自己的“当前对话”来自公开状态（`explorer/web/controller.ts:367` 的 `options.current`，即 `focusedSession`），不经过这里。“新对话”按钮照常。

### 测试

- `conversation-focus.test.ts` 加 `withoutOwnedTrees`：有归属的去掉、有归属的会话的子会话（宿主 `ownedTree` 为真）去掉、`undefined` 先显示、读到真后收起、没有归属保留、当前对话被去掉后其余项仍给出且不抛错。用真实的 `SessionHost`（`session-host.test.ts` 已有 `world()`）造 `ownedTree` 三态：归属表预置、归属晚到、祖先读失败，不用只返回固定值的替身。
- explorer 的跟随用例：照 `explorer/mounted.test.ts:150` 的 `mountedWorld({current, follow})`，给 `testing/world.ts` 加可选的 `conversations`（假来源，`open` 是响应式列表）；当前对话换成不在 `open` 里的会话时 `scrollRequest` 不发、`followPending` 清掉；换回普通会话时照常展开与滚动。
- `bots-chat.e2e.ts` 加一条：主对话开着时会话视图“开着的”里没有它、普通会话（用现有的建会话辅助）仍在；新开 bot 对话那一刻不闪（行从没出现过）。`files-explorer-sessions.e2e.ts` 回归；`files-explorer.e2e.ts` 里已有的“跟随当前对话”用例（`followConversation`）要在改后仍过。
