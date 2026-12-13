# t39 关键设计细节

本文件是 [plan.md](../plan.md) 第 3 节的展开，按片写。代码位置是 master 当日的行号。界面部分标明哪些需要先出静态稿、哪些照现有组件改。

## 0. 界面改动要不要出稿

都不需要先给开发者看静态稿，理由：没有新组件、新版式、新状态。

| 改动 | 性质 | 需要稿？ |
|---|---|---|
| S1 去掉被停止时的角色行标签 | 删一处重复文字，末尾那一行是现有的 | 否 |
| S2 叫法、占位、头行文字 | 只换文字；叫法本身是待确认 1，不是版式问题 | 否（词由开发者定，不用图） |
| S3 清空后文字回到输入框 | 输入框内容变化，没有新控件 | 否 |
| S4 用时口径 | 数字变小，没有界面变化 | 否 |
| S5 列表少一行 | 少一行；行离开用资源管理器已有的列表过渡 | 否 |

界面里不新增任何解释内部处理的说明文字：不写“已为你放回输入框”之类，文字回到输入框这件事本身就是反馈；不写“主对话不在这里显示”。状态变化的动效：S3 里排队行离开、输入框出现文字都走已有的行为（排队区的行进出是现有的过渡，输入框内容变化不加动效）；S5 的行出现与消失沿用会话视图已有的行过渡；S1 去掉标签不需要过渡。开发服务上的点验（见 plan.md 第 7 节）要把这几处在不减弱动效的浏览器里点一遍。

## S1 被停止时“已停止”只写一次

现状：

- 角色行的状态标签：`nb-agent-ui/src/vue/stream/AgentConversationTurn.vue:141-149` 的 `statusLabel` 在 `stopped` 时返回“已停止”，`:280` 画成 `acv-badge--state`。
- 末尾一行：`:342-344`，`turn.status === 'stopped'` 时方块图标加“已停止”，样式 `.acv-stopped`（`:560-572`）。
- 文档里两处都写了：`AgentConversationTurn.md:16`（“出错、已停止也在这里”）与 `:20`（“被停止时末尾显示已停止”）；Spec 在 [`ui/agent-conversation-view.md`](../../../../../../docs/specs/ui/agent-conversation-view.md) 的角色行一条（“状态”）与第 264、322 行（“被停止时末尾显示已停止”）。

设计：`statusLabel` 的 `stopped` 分支返回空串（`running`、`waiting`、`error` 不动），角色行的 `v-if="statusLabel"` 随之不画。保留末尾那一行：它出现在停下的位置，整轮收起时仍露出（它在 `acv-blocks` 里、过程之外），而且被停止没有第二处内容要写（出错的标签与错误块文字不同，所以出错不改）。

为什么不留标签、删末尾：末尾那一行是 Spec 与已有 e2e 认的位置（`agent-conversation.e2e.ts` 里还有 `getByText("已停止")` 的计数断言，压缩那条要 0 个）；标签离停止点远，长回复里看不到。

要核的：`Spinner` 的 `label` 仍读 `statusLabel`，只在 `running` 时画，不受影响；`turn.status` 的 `data-status` 属性不动（e2e 与样式有人读）。

## S2 叫法统一

现状（nb-agent-ui 的 `locales/zh-CN.ts`，英文在 `en-US.ts`）：

- 补充说明：`step.steer`（`:120`）、`composer.sendRunning`（`:198`）、`composer.queued.steer`（`:263`）、占位 `placeholderRunning`、`placeholderRunningSteer`（`:175-176`）。
- 排队：`composer.sendQueued`（`:199`）、`composer.queued.followup`（`:264`）、`placeholderRunning`、`placeholderRunningQueue`（`:177`）。
- 总称：`composer.queued.label`“排队中的消息”（`:262`，读屏名）、`composer.stopClearing`“停止并清空排队（{{count}} 条）”（`:187`）、`composer.placeholderHeld`“按回车继续排队的话，或输入新消息一起发”（`:180`）、`placeholderResumeHeld`、`placeholderResumeHeldError`（`:181`、`:185`）里的“排队的话已暂停”、`composer.queued.held`“已暂停 {{count}} 条”（`:275`）。
- neuro-book：`agent/locales/zh-CN.json:113-122` 的“继续时怎么发留着的话”与两个选项“保留原插话与排队”“按排队顺序”；英文同目录。

设计（按待确认 1 的推荐 A；选别的方案只换下表右列）：

| 键 | 现在 | 改成 |
|---|---|---|
| `composer.sendQueued`、`composer.queued.followup` | 排队 | 稍后发送 |
| `composer.placeholderRunning` | 回车补充说明，Ctrl+回车排队 | 回车补充说明，Ctrl+回车稍后发送 |
| `composer.placeholderRunningQueue` | 回车排队，运行结束后发送 | 回车稍后发送，运行结束后发出 |
| `composer.stopClearing` | 停止并清空排队（N 条） | 停止并清空待发消息（N 条） |
| `composer.queued.label` | 排队中的消息 | 待发消息 |
| `composer.queued.held` | 已暂停 N 条 | 已暂停 N 条待发消息 |
| `composer.placeholderHeld` | 按回车继续排队的话，或输入新消息一起发 | 按回车发出暂停的待发消息，或输入新消息一起发 |
| `placeholderResumeHeld`、`placeholderResumeHeldError` | …排队的话已暂停… | …待发消息已暂停… |
| 设置 `resumeMode` 的两个选项与描述 | 保留原插话与排队；按排队顺序；排队区里留着的话 | 保留原补充说明与稍后发送；按先后逐条发送；待发消息里留着的话 |

不改：`delivery: "steer" | "followup"` 与 `composer.stop{clearQueue}` 等 action 与字段名、`data-queued="steer|followup"` 属性、`aliases`（`AgentQueuedMessages.md` 的别名保留“排队消息”“排队区”供检索）。

英文同步：Add note、Send later、pending messages（现有 `stopClearing: "Stop and clear the queue ({{count}})"`、`held: "{{count}} paused"` 一并改）。头行与占位在 390 宽要放得下：头行原因先截断、“继续”保留，是现有规则；改完头行文字更长，S2 要在 Lab 的英文场景与 390 宽截图里核对头行没有被挤掉“继续”（`ui-development` 第三节第 7 条）。

P4 的复核：探针（[evidences/stop-probe.txt](../evidences/stop-probe.txt)）里停止后待发消息都是暂停，`continuable()` 为 null，所以占位走 `placeholderHeld`，这一句的词是问题所在；继续之后待发消息为空，占位回到普通。报告里“继续完成之后占位仍旧”没复现。S2 写一条组件测试：有暂停的话时占位是上面那句，暂停清空后（宿主给空的 `queued`、`resume` 为 null）回到“输入消息，回车发送”。测试过了就不追；真的复现再回头查，不预先猜原因。

按字面量搜全仓再改：`排队`、`补充说明`、`停止并清空`、`已暂停`、`排队的话`，范围是 `packages/nb-agent-ui`、`packages/neuro-book/src/plugins/agent`、`packages/neuro-book/src/plugins/lab`、`packages/neuro-book/e2e`、`docs/specs`。已知有字面量的测试：`AgentConversationComposer.dom.test.ts:652-695`、`AgentQueuedMessages.dom.test.ts`、`session-host.test.ts`、`agent-conversation.e2e.ts:542-575`、`lab-agent-ui.e2e.ts:612-627`。

## S3 停止并清空把话还回来

### 读实现确认的时序（不是按名字推断）

真实内核探针（[evidences/stop-probe.txt](../evidences/stop-probe.txt)，脚本在同文件）：

1. 点下去那一刻内核登记停止（`recordStop`，`nb-harness/src/kernel/run/commands.ts:443`），清空范围是登记那一刻缓冲区里的全部条目；真正删除发生在运行收口的批里，每条写一条 `inputRemoved{reason:"aborted"}`（`run/settle.ts:122-131`）。工具还在跑时，运行状态是 `stopping`，转录器里的待发消息仍在（探针 2：两条都还在）。
2. 停止中又排的话不在范围里，收口后日志里是 `inputConsumed`，不被清掉（探针 2）。
3. `abort` 的结果在收口批写下受理记录之后才交回；探针 2 里结果到达时，转录器里的待发消息已经是空（帧先于指令结果到达）。
4. 缓冲区条目的发出者：用户自己的没有 `by`（`kernel-transcript.ts:392-412` 的 `queuedOf` 把 `kind: "user"` 的 `by` 丢掉），别人的有。宿主的 `stopClearingOf`（`web/session-host.ts:1417-1421`）也按这个判，N 是全部条数。

### 设计

`web/session-host.ts` 的 `composer.stop` 分支（`:2262-2270`）改成：

```
case "composer.stop":
case "input.cancelRun": {
    if (target === null) return;
    stopRequestedAt = deps.now(); bump();
    const clearing = action.type === "composer.stop" && action.clearQueue === true;
    // 点下去那一刻用户自己的话（按缓冲区顺序，含就绪与暂停）：内核的清空在收口批里，之后转录器里已经没有它们
    const own = clearing ? ownQueuedTexts(target) : [];
    const result = await remote.abort({sessionId: target.id, commandId: commandId(), ...(clearing ? {} : {keepQueue: true})});
    if (clearing && result.ok && result.value.aborted && own.length > 0) restoreToDraft(target, own);
    return;
}
```

- `ownQueuedTexts`：`target.transcript.queue()` 里 `by === undefined` 且文字去空白后不空的，取 `text`。
- `restoreToDraft`：这些文字用空一行连成一段（与合并继续时各条之间的写法一致），接进草稿；已有草稿时仍照 `queued.edit` 的规则（`:2299`，用一个换行接在后面）。当前会话还是 `target` 时用 `setDraft` 并 `bump()`，让输入框拿到新版本；用户已切到别的会话时，读那个会话存着的草稿（`deps.drafts.read`）接上再 `deps.drafts.write`，不丢。草稿的持久化走已有的 `noteDraft`，不另写。
- 输入框回到文字后焦点：菜单关上时焦点已回编辑器（`AgentConversationComposer.vue` 的 `closeAutoFocus`），不再动。
- Lab 夹具 `plugins/lab/web/fixtures/nb-agent-ui/composer-host.ts:165-169` 的 `composer.stop` 同样在 `clearQueue` 时把用户自己的话放进 `composer().draft`，让 Lab 与 e2e 看得到。

### 取舍与已知限制

- 不改内核的 `abort` 返回值（nb-harness 公开接口，提版代价；对“话还回来”只多一个理论窗口）。备选是让 `abort` 交回被清掉的条目 id，窗口为零，但要改远程合同 `nbook.agent/sessions` 的 `abort` 与升版，不为一个毫秒窗口做。
- 两个窗口：(a) 点下去到登记停止之间被取走（补充说明在步骤边界插进了运行）的话，既在对话里又回到输入框；(b) 同一间隙新排的话被清掉但没还。两者都是毫秒级，且结果只是多一段文字或少还一段文字；写进 Spec 的已知限制，不加机制。
- 附件不随文字回来：待发消息里的附件现有“取出来改”（`queued.edit`）也只还文字，这里沿用，记已知限制。
- 别的发出者的话（提醒、父 Agent 发来的）清掉就是清掉，不还给用户。
- 其它窗口：只有点的那个窗口的草稿会得到文字，别的窗口里的列表随日志帧更新为空。

## S4 用时只算运行自己跑的时间

### 现状

`conversation-turns.ts:760-765`：`durationMs = end - start`，`start` 是这一轮第一条有真实时间的消息，`end` 是最后一条消息的时间（运行中是 `now`）。一轮里的出错后继续、停止后继续、重启后继续都是在同一轮里新开一次运行：`start` 命令写 `runStarted` 加 `turnStarted{inputId: null}`（`nb-harness/src/kernel/run/commands.ts:314-329`），不新增用户消息，所以空档整个算进了用时。

重启的情形更偏：服务端被杀时没有收口事件，重开会话时补写 `runEnded{reason:"interrupted"}`（`run/recover.ts:84-87`），它的时间戳是重开那一刻，不是进程停下的那一刻。

### 设计

转录器 `nb-agent-ui/src/kernel-transcript.ts`（跟帧与按路径重建共用同一个归约，两路都要给同样的结果，测试沿用 `expectConsistent`）：

1. 记下上一次对话运行的结束时刻 `endedAt`：`runEnded` 的 `at`；reason 是 `interrupted` 时改取这次运行里最后一个事件的时间（重开补写的收口不是它停下的时刻）。压缩运行（`runKind === "compact"`）不参与，与现有 `lastChat` 的做法一致。
2. 在一次接着跑的开始（`runStarted` 之后第一个 `turnStarted` 的 `inputId` 为 null，或 `runResumed`），而且上一次运行不是正常结束（reason 是 interrupted、error、aborted）时，空档 = 这次开始的 `at` − `endedAt`，挂在这次运行开出的第一条消息上，字段 `idleBeforeMs`（新增，可选，类型在 `types.ts` 的各消息视图上）。开新一轮的话（用户在出错之后又打了新话）本轮起点已经是新话的时间，不挂空档，否则会多扣。
3. `computeMetrics`（`conversation-turns.ts:725-770`）把这一轮 `group` 里各条消息的 `idleBeforeMs` 加起来，从 `end - start` 里扣掉，扣后不小于 0；运行中的用时（`end = now`）同样扣。

用时仍是“按消息开始时间的近似”，扣的是运行之间的空档，等你批准与回答的时间不扣（运行没停，Spec 的用时里本来就含它）。

实施第一步是真实内核探针：用可注入时钟的 `createTestSession` 走三条路径——出错后继续、停止后继续、重启（`closeSession` 加重开）后继续，打印 `runEnded`、`runStarted`、`turnStarted` 与消息的时间，确认第 1、2 条的取点；探针结果写进证据，与上面不符时改计划。

旧适配器 `nb-agent-ui/src/harness.ts` 不改（不再接新会话）。已有会话刷新后用时变小，属于修正，不迁移。

## S5 “开着的”不列有归属的会话树

现状：

- 来源在 `agent/web/explorer-conversations.ts:25-30`，`open` 直接是插件传进去的 `openSessions`（`agent/web/plugin.ts:459`、`:1166`）；`page` 按作品分批，已按 `agent/sessions.md` 输出 25 排除有归属的。
- 归属表 `ownerTable`（`plugin.ts:484`）是普通 `Map`，会话打开时才读头；`ownedTree`（`:503-511`）会查祖先链，判断会话是否在有归属的树里，`focus-session` 用它决定打开到消息视图。
- Spec：`agent/conversation.md` 输出 72 说开着的对话与 `focusedSession` 同一来源；`workbench/files-explorer.md:213` 只写“开着的”列开着的对话。

设计：

- `explorerConversations` 的 `open` 在插件里包一层：`() => openSessions.value.filter((item) => !ownedTreeKnown(item.sessionId))`，不动 `openSessions`、`focusedSession` 与消息视图。
- 归属判断要在计算属性里同步读：把已查到的结果放进一个 `shallowReactive` 的 `Map<string, boolean>`（会话 id 到“在有归属的树里”），`open` 读它；对没查过的 id 发一次 `ownedTree(id)`，查到后写进表，计算属性随之重算。没查到时先显示（普通会话不被拖慢，主对话在头读到前的几十毫秒里会闪一下，读到后行离开，沿用会话视图的行过渡）。会话头的归属建会话时定下、不会变，所以只查一次，表不需要失效（`ownerTable` 的注释已经这样写）。
- `ownedTree` 读不到头时当没有归属（现有约定），保持。
- 当前对话是主对话时：`OpenConversation.current` 的那一项被过滤掉，会话视图没有“当前”行，这是预期；资源管理器自己的“当前对话”来自公开状态（`explorer/web/controller.ts:367` 的 `options.current`，即 `focusedSession`），不经过这里。“跟随当前对话”要找行时找不到，该不滚动也不报错，这一条从代码推断、未验证，S5 测试要覆盖（主对话是当前对话时视图不抛错、“新对话”按钮照常）。

纯函数 `withoutOwned(open, ownedOf)` 放在 `explorer-conversations.ts`，单测直接测它；插件里的接线用 `bots-chat.e2e.ts` 的一条看住（在 bots 的主对话开着时，会话视图里没有它）。
