---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: bots.view
owners:
  - nbook.bots
---

# bot 在消息视图里

## 目标与非目标

打开作品的窗口里，用户在右栏的“消息”视图（[`agent/conversation.md`](../agent/conversation.md) 输出 2）里和 bot 说话、批它要做的事；书房里点案头的看板娘，从右边滑出同一个聊天（同一份输出 54）。`nbook.bots` 给消息视图当归属插件（同一份输出 53）：bot 一页的联系人、打开主对话、记“看到”都经它；聊天区与会话是同一个，档位按会话的归属定（输出 52）。

不承诺：

- 不新建、不换、不分叉 bot 的会话；不改写历史（编辑、重试、从此处分支、分支树、归档）；出错或中断后的“继续”不算改写历史，照常有（[`agent/conversation.md`](../agent/conversation.md) 输出 9）。
- 第二行不写 bot 具体在做什么，只写在跑、等你处理（开发者 2026-11-20 定，等后端有活动摘要再补）。
- 日程不在这里。未读线与按天的线由聊天区画（[`agent/conversation.md`](../agent/conversation.md) 输出 55），这里只给“看到”的位置。
- 人设与记忆怎样进提示词、在哪里看和改不在这里，见 [`memory.md`](memory.md)；消息视图里没有记忆的查看。

## 术语与参与者

- **主对话**、**持有**：见 [`main-conversation.md`](main-conversation.md)。
- **看到**：用户看过的位置，主对话日志的一个 seq，只进不退（[`main-conversation.md`](main-conversation.md) 输出 7）。
- **联系人**：bot 一页的一行，一个 bot 一个。

## 输入与前置条件

- `nbook.bots` 的浏览器入口（`onStartup` 激活）向 `agent.sessionOwners` 贡献一条 `nbook.bots.main`，实现 `SessionOwnerProvider`（`agent/shared/contracts.ts`）。
- 依赖：远程服务 `nbook.bots/bots`（[`bots.md`](bots.md) 输出 7）、头像路由（同一份输出 9）。

## 输出与可观察行为

1. （planned）入口启动即订阅 `botsChanged` 再取 `list()`（`onResync` 重取），消息视图没打开时联系人与未读照样更新。订阅或 `list()` 失败时 `state` 是 `failed` 加码，bot 一页写原因与“重试”（调 `reload`：订阅还在只重读，订阅失败就重新订阅）。
2. 联系人：（planned）`list()` 的每一项一个，`{id, name, avatar, unread, seenSeq, last, sessionId}`；`seenSeq` 是“看到”的位置，`unread` 为 null 时也为 null；`avatar` 是头像路由的地址（带头像版本 `?v=<头像版本>`，[`bots.md`](bots.md) 输出 7：换了头像地址就变，浏览器不拿旧图）；`sessionId` 是主对话的 id（`bot-<id>`），主对话还是 `none` 时为 null。另有 `unavailable`：主对话的持有状态是 `unavailable`（[`main-conversation.md`](main-conversation.md) 输出 10）时是不可用的原因（输出 7 的文字），否则为 null。另有 `pinnedAt`，照抄 `list()` 项的置顶值（[`bots.md`](bots.md) 输出 24）。联系人按 `list()` 的次序交出，即 bot 建的先后；bot 一页与侧轨的显示次序由消息视图排（[`agent/conversation.md`](../agent/conversation.md) 输出 53）。bot 一页一行写头像、名字、时间、第二行（在跑时蓝字“正在回复…”，等你处理时黄字“等你处理”，按会话树的根算：子代理在跑或在等也算；平时是最后一句话）、未读数。（planned，取代上一句的第二行）第二行按“等你点头、在做、有新话、最近一句”的次序只写最要紧的一样：派出去的活（[`agent/conversation.md`](../agent/conversation.md) 输出 83）有等你的，警示色写“等你点头：<那件活的标题>”，不止一件写“等你点头 N 件”，主对话自己在等你时不另写字、写最后一句话，由那一行亮起表示（[`agent/conversation.md`](../agent/conversation.md) 输出 82，开发者 2026-12-30 定）；不然有在做的，蓝字写“在做 N 件事”，只有一件写它的当前一步，只有主对话在回复写“正在回复…”；不然是最后一句话（有未读时它就是新话）。头像上的在做标记与左边的未读点照常在（未读几条由读屏名说），所以第二行没写到的也不会漏；点这一行总是打开主对话。窄版头像列里联系人头像有未读时右上角一个点，有等你处理的事时点是黄色。
3. 点联系人：调 `open(id)`，即 `ensureMain`；取到后消息视图的聊天区打开主对话（bot 档：白纸面板头第一行是圆角方头像与名字，等你处理的事在输入框上方收成一行，等批准时发话进排队、批完再送到、不算拒绝挂着的事项）。没有模型、取不到时的画面见 [`agent/conversation.md`](../agent/conversation.md) 输出 53。`ensureMain` 得 `bot-unavailable` 时交回的失败详情是 `{code, profile, problem?}`，消息视图的 `open` 把它按输出 7 写成文字交回，聊天区按联系人不能用处理（输出 7 的文字、同一个盖层、联系人变回能用时自己恢复），不当成普通的打开失败；联系人带 `unavailable` 时聊天区怎样盖、怎样自己恢复，同样见那里。
4. 看到：消息视图交来的 seq 交给 `markSeen`；只在有未读、交的位置超过已存的“看到”时交；未读还没数完（`unread` 为 null）时先记下、等数完再交；联系人列表每次更新都按记下的位置重判一次：交的时候列表还没跟上，不用等下一条消息；（planned）交失败了也靠列表更新重交。（planned）几个窗口共用服务端的一份。
5. 计数：（planned）消息视图的计数（面板头标题后、入口角标）与状态栏的“N 条新消息”都是联系人未读的合计（[`agent/conversation.md`](../agent/conversation.md) 输出 2、53）；书房案头看板娘的角标是它代表的那个联系人的未读（同一份输出 54）。
6. 名字与头像跟着变：`botsChanged` 推来新名字或新的头像版本时，联系人行、窄版头像列、bot 档的面板头换成新的名字与头像，书房案头的看板娘换成新名字（案头画的是品牌形象，不画 bot 头像）；之前取图失败过的地址在换回来时重新取，不用刷新页面、不用重开消息视图；正开着的主对话不重开。新建、删除与置顶同样经 `botsChanged` 跟着变：新建的 bot 出现在联系人里，删除的消失，`pinnedAt` 换成新值，不用刷新页面、不用重开消息视图。
7. **不可用的原因。** 联系人的 `unavailable` 与 `open` 得 `bot-unavailable` 时的原因，按 `code` 写（`<key>` 是 bot 的 Profile 的 key）：

   | `code` | 文字 |
   |---|---|
   | `unknown-profile` | 找不到岗位 Profile <key> |
   | `profile-unavailable` | 岗位 Profile <key> 不可用：<原因>（原因按 `problem.code` 写：`tools-missing` 写“缺少工具 <id>、…”，`extensions-missing` 写“缺少扩展 <id>、…”，带的 id 列表取 `problem` 里的，运行时判出、不带 id 的只写“缺少工具”；别的码写“<码>”；没有 `problem` 时只写前半句。文字归 `nbook.bots`，不借用 Profile 页的） |
   | `profile-invalid` | 岗位 Profile <key> 装不起来 |
8. **置顶。** 贡献实现的 `setPinned(id, pinned)` 调远程 `setPinned`（[`bots.md`](bots.md) 输出 24）：成功交回 `{ok: true}`；失败交回 `{ok: false, code}`，`code` 是远程的失败码（`unknown-bot`、`storage-failed`）或通道的码。不先改本地的联系人：`pinnedAt` 等 `botsChanged` 推来再变。入口停止之后，消息视图那一侧的调用得 `provider-stopped`（[`agent/conversation.md`](../agent/conversation.md) 输出 53）。
9. **宿主提醒。** 贡献实现的 `reminders(ownerId)` 读服务端随 bot 数据推来的状态（[`bots/memory.md`](memory.md) 输出 11），给出“人设已变”（带“重新载入”动作）与“记忆有问题”（无动作），文字短句；状态变了即变，不用刷新页面。入口停止时没有提醒。

10. **添一位 Bot**（planned，开发者 2026-12-20 定稿）：贡献实现另给 `presets()` 与 `create(presetId)`：前者转调远程 `presets`，后者转调远程 `create`，名字取预设的名字（预设名已合名字规则，[`bots.md`](bots.md) 输出 20–22），不另起名。消息视图名单顶上一行的加号（[`agent/conversation.md`](../agent/conversation.md) 输出 57；“会话”视图的“Bot 对话”一段同，输出 82）贴着它往下开一个浮层，右边对齐加号：列可用的预设，一个一行，写名字（预设没有头像与说明可交，行首画名字的首字），点一个就用它建；正在建时那一行转圈、别的行不可点；建好之后那一行接着转圈，等新 bot 出现在联系人里（`botsChanged`）再关掉浮层、在聊天区打开它的主对话；超过 10 秒还没出现时停下转圈，写“建好了，但还没出现在名单里”。建失败时浮层留着，在那一行下面写原因（失败码的文字归 `nbook.bots`），可以再点。读不到预设时写原因与“重试”；没有可用的预设时写“没有可用的预设”。没有 `presets`、`create` 的提供者不出加号。“自己写一个”不在这一版。
11. **几场聊天与人设、记忆。** 贡献实现另给 `chats` 与 `files(id)`：前者把 [`chats.md`](chats.md) 的远程方法与 `chatsChanged` 交给名单与委托单，主聊天的未读仍是输出 5 的那个数；后者交出这位 bot 的 `persona.md` 与目录的地址，bot 不在时为 null。画法见 [`delegates.md`](delegates.md)。

## 状态与转换

联系人一段：读联系人中 → 加载中；读不到 → 原因与重试；读到了、一个都没有 → “还没有 bot”；读到了 → 联系人。

时序与寿命：订阅随浏览器入口，入口停止时释放。

## 副作用与数据

不另存数据：看到的位置存在服务端（[`main-conversation.md`](main-conversation.md)）。

## 失败与恢复

| 情况 | 界面怎样 | 用户怎么办 |
|---|---|---|
| 订阅或 `list()` 失败 | bot 一页写原因与“重试” | 重试 |
| `ensureMain` 失败（`owner-mismatch`、`session-busy`、`log-corrupt` 等） | 聊天区盖原因与“重试” | 按原因处理后重试 |
| bot 不可用（`bot-unavailable`，或联系人带 `unavailable`） | 聊天区盖输出 7 的原因与“重试”，不显示主对话 | 修好或装回岗位 Profile；目录变化后自己恢复，不必点重试 |
| 置顶或取消置顶失败 | 消息视图发通知（[`agent/conversation.md`](../agent/conversation.md) 输出 53），次序不变 | 重试 |
| `markSeen` 失败 | 不提示，计数照旧；下一次看到时再交（（planned）联系人列表更新时也再交） | 无 |

## 边界与兼容

公开接口只有贡献 `nbook.bots.main`（`agent.sessionOwners`）。阶段 ① 的 bot 视图（`nbook.bots.chat`）删掉：它没有随发布版本带出去，布局记录里留着的标签按 [`workbench/views.md`](../workbench/views.md) 输出 20 在恢复时直接摘掉。

## 验收与 Smoke

1. 开发服务、配好模型：右栏消息视图的头像列点星璃，面板头是“星璃”与圆角方头像；发一句得到回复；她要改文件时输入框上方收成一行提示、点开停靠区可批准，输入框仍可用；这时再发一句，话进待发消息队列（不算拒绝挂着的审批），审批仍在；批准后文件改好、排队的话接着送到。
2. 她等你批准时切到别的会话，点状态栏的活动条目，消息视图打开她的主对话、回到 bot 档。
3. 窗口没有焦点时到的回复记为未读：头像列的名称写“星璃，1 条未读”，状态栏写“1 条新消息”；窗口拿回焦点后清零。
4. 书房：点案头的看板娘，右边滑出她的主对话，书房不压暗；看着时到的回复不算未读；窗口失焦时到一条回复，关上面板后看板娘右上角“1”、气泡写那句话；拿回焦点再打开，角标清零；在面板里拖选一句话，面板不动。
5. 两个窗口：一个开着消息视图、停在星璃的主对话，另一个在设置的“Bot”页改名并换头像；第一个窗口的头像列里的这个联系人、面板头随即是新名字与新头像，主对话不重开。
6. 星璃的岗位 Profile 是用户级 Profile，消息视图停在她的主对话：删掉那个 Profile 的文件，聊天区换成“找不到岗位 Profile <key>”与“重试”，主对话的消息与输入框不在；放回文件，不点任何东西，聊天区回到她的主对话、能发话。再删一次，在盖层上点“重试”，得到同样的原因；放回文件，不点任何东西，仍回到主对话。对照：普通的打开失败（`session-busy`）的盖层不自己重试。
7. 两个窗口都开着消息视图，有两个都还没回过话的 bot：在第一个窗口里置顶先建的那个，两个窗口的 bot 一页与侧轨都随即把她排在最前；在第二个窗口里取消置顶，两处随即回到置顶之前的次序（后建的在前）。
8. 星璃的主对话开着：改她的人设文件，状态栏的提醒块出现“人设已变”，点“应用”后消失；记忆文件写坏时出现没有动作的记忆提醒。

Smoke：[`bots-chat.e2e.ts`](../../../packages/neuro-book/e2e/bots-chat.e2e.ts)；验收 6 由 bots 的插件测试（服务端那半：真实 `nbook.agent`，删、放用户级 Profile 的文件）与消息视图模型的测试（聊天区那半）合起来覆盖，没有 e2e：e2e 的状态根是全新的，首次启动只建得出用岗位 Profile 的星璃。验收 5 是 `e2e/bot-settings.e2e.ts`。验收 7 是 `e2e/bots-chat.e2e.ts`。

## 实现合同

- **公开入口**：贡献 `nbook.bots.main`（`agent.sessionOwners`，实现 `SessionOwnerProvider`，见 [`agent/conversation.md`](../agent/conversation.md) 输出 53）；没有别的公开符号。
- **owner 与依赖方向**：`nbook.bots` 的浏览器入口持有联系人列表与“看到”的交付（`web/store.ts`），经远程服务 `nbook.bots/bots` 读写；消息视图、书房入口与聊天区归 `nbook.agent`，它只经贡献点用这里的实现，不认识 bot。
- **关键不变量**：
  - 先订阅再取列表，失败时状态带码，重试按订阅在不在分两条路（输出 1，`bots.test.ts`“bot 视图的数据”）。
  - “看到”只在有未读、超过已存的位置、未读数完之后交，列表更新时重判（输出 4，同上）。

## 证据

- 批准依据：[提案：NeuroBook 的 bot](../../proposals/neurobot.md) 第四节第 11 小节；[w00043 t15](../../../.agents/works/w00043-neurobot/tasks/t15-messages-view/README.md) 的决定 1–7 与[阶段 ② 的计划](../../../.agents/works/w00043-neurobot/tasks/t15-messages-view/plan-2.md)；开发者 2026-11-22 让晋升，逐句核对见 t15 的[晋升核对](../../../.agents/works/w00043-neurobot/tasks/t15-messages-view/evidences/promotion-check-disposition.md)。名字与头像跟着变（输出 2 的头像版本、输出 6、验收 5）：[w00043 t21](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/README.md) 的“决定”，开发者 2026-12-02 批准晋升，逐句核对见 w00043 t21 的 [`evidences/promotion-check-front.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-check-front.txt)。bot 不可用的显示（输出 2、3 的相关句，输出 7、验收 6）：开发者 2026-12-01 的决定（[w00043 t09](../../../.agents/works/w00043-neurobot/tasks/t09-bot-memory/README.md) 的“决定”），开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。新建、删除与置顶（输出 2 与 6 的相关句、输出 8、失败表的置顶一行、验收 7）：开发者 2026-12-02 的决定（[w00043 t30](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/README.md) 的“决定”1–9）与 [t30 计划](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/plan.md)第 3 稿；开发者 2026-12-03 批准晋升，逐句核对见 w00043 t30 的 [`evidences/promotion-check-front.txt`](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/evidences/promotion-check-front.txt)，补测见 [`promotion-tests.txt`](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/evidences/promotion-tests.txt)。
- 批准依据：bot 档的出错或中断后“继续”（总则一条）依据开发者 2026-12-12 在 [w00043 t35](../../../.agents/works/w00043-neurobot/tasks/t35-error-continue/README.md) 的决定（方向、五项待确认与两项审查引出的调整），逐句核对见 [`promotion-check.txt`](../../../.agents/works/w00043-neurobot/tasks/t35-error-continue/evidences/promotion-check.txt)。
- 批准依据：输出 9 与验收 8依据开发者 2026-12-13 在 [w00043 t36](../../../.agents/works/w00043-neurobot/tasks/t36-bot-health-and-approval/README.md) 的决定 1–4 与两轮实现审查的处理。
- 批准依据：输出 3 与验收 1（等批准时发话排队不算拒绝、面板头与一行待处理提示）依据开发者 2026-12-28 拍板的[Bot 面板融合清单](../../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t07-fidelity-bot-chat-delegates/fusion.md)“开发者定下的五条”。
- 实现入口：[`web/plugin.ts`](../../../packages/neuro-book/src/plugins/bots/web/plugin.ts)（贡献与联系人映射）、[`web/store.ts`](../../../packages/neuro-book/src/plugins/bots/web/store.ts)（订阅、列表、“看到”，`ensureMain` 的不可用详情）、[`web/unavailable-text.ts`](../../../packages/neuro-book/src/plugins/bots/web/unavailable-text.ts)（输出 7 的文字）；输出 6：[`web/plugin.ts`](../../../packages/neuro-book/src/plugins/bots/web/plugin.ts)（头像地址带版本）、nb-agent-ui 的 [`AgentMessagesList.vue`](../../../packages/nb-agent-ui/src/vue/messages/AgentMessagesList.vue)、[`AgentMessagesSegment.vue`](../../../packages/nb-agent-ui/src/vue/messages/AgentMessagesSegment.vue)、[`AgentConversationHead.vue`](../../../packages/nb-agent-ui/src/vue/head/AgentConversationHead.vue)（联系人行、头像列、面板头）、agent 的 [`DeskCompanion.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/DeskCompanion.vue)（书房案头）；输出 2、8 的 `pinnedAt` 与 `setPinned`：`web/plugin.ts`；显示次序由 agent 的 [`web/contact-order.ts`](../../../packages/neuro-book/src/plugins/agent/web/contact-order.ts) 排；[`reminders.ts`](../../../packages/neuro-book/src/plugins/bots/web/reminders.ts)
- 合同测试：[`bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)“bot 视图的数据”（输出 1、4，失败与恢复）与“bot 视图的不可用”（输出 2、3、7）、[`web/unavailable-text.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/unavailable-text.test.ts)（输出 7）；验收 6 的聊天区那半在 agent 的 [`web/messages-model.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/messages-model.test.ts) 与 [`session-host.test.ts`](../../../packages/neuro-book/src/plugins/agent/session-host.test.ts)；视图一侧见 [`agent/conversation.md`](../agent/conversation.md) 的合同测试；输出 2 的头像版本与输出 6：[`bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)“bot 视图的数据”、nb-agent-ui 的 [`AgentMessages.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/messages/AgentMessages.dom.test.ts)与 [`AgentConversationView.dom.test.ts`](../../../packages/nb-agent-ui/src/vue/AgentConversationView.dom.test.ts)、agent 的 [`DeskCompanion.dom.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/components/DeskCompanion.dom.test.ts)；输出 2 的 `pinnedAt` 与次序、输出 6 的新建与删除、输出 8：`bots.test.ts` 的“置顶”一组（真实内核、两个窗口）；输出 8 的 `provider-stopped` 在 agent 的 [`web/owner-providers.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/owner-providers.test.ts)，新建与删除的出现与消失见 `e2e/bot-settings.e2e.ts`、`bots-chat.e2e.ts`；[`reminders.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/reminders.test.ts)、[`bots-health.e2e.ts`](../../../packages/neuro-book/e2e/bots-health.e2e.ts)
- Smoke：[`bots-chat.e2e.ts`](../../../packages/neuro-book/e2e/bots-chat.e2e.ts)（验收 1–4、7）；验收 5：[`bot-settings.e2e.ts`](../../../packages/neuro-book/e2e/bot-settings.e2e.ts)
