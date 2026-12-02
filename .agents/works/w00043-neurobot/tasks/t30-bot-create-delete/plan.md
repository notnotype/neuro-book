# t30 实施计划：设置里新建与删除 bot，联系人置顶与按最近消息排（第 3 稿）

## Context

开发者 2026-12-02 要“用户在设置界面新建 bot”。现状是第一版只有一个 bot：首次启动按缺省预设建出星璃（`lyra`），没有新建、删除的入口（[提案](../../../../../docs/proposals/neurobot.md)第 114 行；[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 第 18、23 行），但记录、目录、主对话 id、未读、`bots://` 挂载点、远程 `list()` 都已按多个 bot 设计（`backend/store.ts` 存数组、`mainSessionId(botId)`、`bots-seen` 按 bot id 存）。“Bot”页（t21）已有左列加详情的版式。

开发者已答的决定见 [Task README](README.md) 的“决定”1–8，本稿照它写：

- 新建、删除都做；只从现有预设建（现在只有星璃，建出来是又一个星璃），不加“空白”预设。
- 删除是“移出、保留”：记录删掉，目录改名藏起，主对话日志原样留着；界面上不能撤销；不给 `nbook.agent` 加删除会话。
- 最后一个 bot 不能删。
- 删除时这个 bot 在跑或在等批准：确认后先停下这一轮再删，确认框写明。
- 名字：对话框预填预设名、可改、允许重名。id：服务端按预设短名加序号生成（`lyra-2`），不复用。
- 消息视图里能置顶，置顶的在前，其余按最近消息排；书房看板娘不加“设为看板娘”，仍按现有规则。
- 界面不出静态稿，照 Profile 页的新建与删除做法，做完截图给开发者看。

第 3 稿按设计审查改（后端 Opus 10 条、前端 Sonnet 13 条，处理见 `/tmp/w00043-t30/review/disposition-r1.txt`，主会话存进 `evidences/`）：删除用用户身份停下在跑的一轮、定提交点、被删 bot 的主对话从任何入口都不再打开、id 分配避开墓碑与存储错误、建删只增量改列表、“Bot”页左列按建的先后、删除入口挪进详情头、焦点与回执乱序。

合同：改 [`bots/bots.md`](../../../../../docs/specs/bots/bots.md)、[`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md)、[`bots/view.md`](../../../../../docs/specs/bots/view.md)、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 53、54、57，[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 的已知限制，[`bots/schedule.md`](../../../../../docs/specs/bots/schedule.md)（planned，只补一句）；先写成 planned，再实现。已接受的提案第三节把“新建与删除 bot”放在“多 bot”路线里（`neurobot.md` 第 288 行）、第四节第 4 小节写第一版没有新建删除（第 114 行）：只在提案末尾追加决策记录，正文不改。

约束：不写兼容迁移进业务代码（t27、开发者 2026-12-01）。bot 记录格式不改版本；置顶另存一条新记录（见“次序与置顶”），不需要迁移。写法参照 t21 的计划。

## 技术选型

无新的通用问题。名字规则沿用 `normalizeBotName`（`shared/contracts.ts`）；确认框用 nb-ui 的 `AlertDialog`，目标在打开时定下（同 `agent/web/components/ProfileSettingsPage.vue:101-116` 的 `removeTarget`）；新建对话框照 `NewProfileDialog.vue` 的写法；右键菜单用 nb-ui 的 `ContextMenu`，触发与焦点归还照 `models/web/components/ProviderRail.vue:62-100`（右键、`ContextMenu` 键、Shift+F10 打开，Esc、Tab 关闭时焦点回到那一行）。消息列表重排的过渡用 Vue 的 `TransitionGroup` 移动类。不加依赖。

## 关键设计

### 次序与置顶

**现状（文件:行）**：

- `nbook.bots` 服务端 `list()` 按记录次序交出（`backend/bots.ts:83-84`），记录新加的追加在末尾（`backend/store.ts:64-65`），所以现在的次序是建的先后。
- 浏览器入口的联系人是 `list()` 的逐项映射，不排序（`bots/web/store.ts:61-75`、`bots/web/plugin.ts:60-71`）。
- 消息视图按提供者表逐段取 `provider.contacts`，段内照原次序（`agent/web/messages-model.ts:76-89`）；nb-agent-ui 的列表与侧轨不排序（`AgentMessagesList.md:66`“联系人按宿主给的顺序”；`AgentMessagesSegment.vue:60`）。侧轨 bot 一组放不下时末位并成“+N”（`AgentMessagesSegment.md:16、19`）。
- 书房看板娘取“按提供者表的次序，第一个有联系人的归属插件的第一个联系人”（`agent/web/components/DeskCompanion.vue:53-60`，conversation.md 输出 54）；状态栏“N 条新消息”点进去取第一个有未读的联系人（`agent/web/plugin.ts:494-500`）。
- `last` 是最后一条计数消息（主对话里 bot 的最终回复，`backend/unread.ts:38`）的摘要与时间；没有持有、补数还没完成时为 null（bots.md 输出 7）。

**谁算次序：`nbook.agent` 的消息视图。** 归属插件的 `contacts` 仍按插件自己的次序交出（`nbook.bots` 是建的先后，不变）；只有消息视图 bot 一页与侧轨 bot 一组按“显示次序”重排。“Bot”页左列不跟着排（见“bots/web/”）。理由：

- 提供者的次序不变，看板娘的现有规则（第一个联系人）照字面成立，仍是最早建的、还在的 bot（见下面“看板娘”），不必给 `SessionOwnerProvider` 另加“代表谁”。
- 次序是消息视图的显示规则，写在它的 Spec（conversation.md 输出 53）里；nb-agent-ui 照旧“不排序”，不把置顶的概念放进排序逻辑。
- 只有 `nbook.agent` 用，函数放 `agent/web/contact-order.ts`，不进跨插件的 `shared/contracts.ts`。

函数 `orderContacts<T extends {pinnedAt: number | null; last: {at: number} | null}>(items: readonly T[]): T[]`：

1. 置顶的（`pinnedAt` 不为 null）在前，之间按 `pinnedAt` 从大到小（后置顶的在上）；
2. 其余有 `last` 的按 `last.at` 从晚到早；
3. 没有 `last` 的在最后，之间按传入次序倒过来（新建的在前，刚建的 bot 不沉到侧轨的“+N”里）；
4. 以上相等时保持传入的次序（稳定排序）。

**置顶之间按置顶的先后**，不按最近消息：置顶是用户指定位置的手段，置顶的几个位置不随消息跳动，侧轨上它们的头像位置固定，想调到最上面就取消再置顶。

**置顶存在哪：`nbook.bots` 插件存储里一条新记录 `bots-pinned`**（应用级 `scope: "user"`、`locality: "shared"`，同 `bots-seen` 的写法，`backend/unread.ts:29`）：格式版本 1，`{pinned: Record<bot id, 置顶值>}`，键用 `BOT_ID_PATTERN`。不放进 bot 记录：记录的 schema 是 `additionalProperties: false`、版本 1（`backend/store.ts:15-24`），加字段要升版本并迁移旧记录；新记录不在时就是没有置顶，旧版本应用不读它，不需要迁移与兼容代码。不放在 `nbook.agent`：置顶属于“这个 bot”，跟着 bot 的建删走。

**服务端（`backend/pinned.ts` 新文件，`PinnedBots`）**：

- 启动时后台任务读完 bot 记录后读这条记录；读不懂（损坏、版本不认识）当成没有置顶、写诊断 `bots.pinned-unreadable`，下一次写入重写它（同 `bots-seen`，main-conversation.md 输出 7）。打不开写 `bots.pinned-failed`，同样当成没有置顶。
- 记录里有、bot 记录里没有的 id 读时忽略，不清理（`pinnedAt` 按 `#bots` 映射，多出的不进 `list()`；id 不复用，见“bot id 的分配”）。
- 置顶值只用来比先后，不承诺是时刻：取 `max(clock.now(), 现有最大值 + 1)`，严格递增，同一毫秒连置两个、时钟回拨、测试里不推进的 `ManualClock` 都保持“后置顶的在上”。
- 远程方法 `setPinned({botId, pinned})` → `{pinnedAt: number | null}`：`pinned` 为真且已置顶时不动、交回原值（再置顶不挪位置，想挪到最上面先取消）；为假且没置顶时不动。失败码 `unknown-bot`、`storage-failed`（详情 `{detail}`；后台任务读不到 bot 记录时也是它，同 `rename`，`bots.ts:101-104`）。写经存储的条件保存，排进写入链（见“并发与停止”），所以置顶不会在删除之后又写回一条。交回时 `list()` 已是新值、`botsChanged` 已推出。
- `BotItem` 加必有的 `pinnedAt: number | null`。

**几个窗口怎样同步**：服务端一份，`botsChanged` 推整张列表（`backend/plugin.ts:164`），每个窗口的消息视图从推来的 `pinnedAt` 与 `last` 重算次序；两个窗口拿到的数据相同，次序相同。不做先改后核的乐观更新：菜单项按此刻的 `pinnedAt` 写“置顶”或“取消置顶”，选了之后等推送换次序。

**合同（`agent/shared/contracts.ts`）**：`OwnerContact` 加必有的 `pinnedAt: number | null`；`SessionOwnerProvider` 加 `setPinned(id, pinned): Promise<{ok: true} | {ok: false; code: string}>`。这个接口不在插件 SDK 的公开面里（`src/sdk/surface.test.ts:94` 的 `./agent` 只有 `points.ts`），只有 `nbook.bots` 实现，所以直接加必有成员。`gatedProvider`（`agent/web/owner-providers.ts:11-28`）转发它，提供者停了交回 `provider-stopped`。`nbook.bots` 的 `createOwnerProvider` 把 `pinnedAt` 映射进联系人、`setPinned` 调远程。

**消息视图（`agent/web/messages-model.ts`）**：`sections` 每段的联系人经 `orderContacts` 排；`MessagesContact`（nb-agent-ui）加 `pinned: boolean`。加 `pinContact(key, pinned)`：找到段与联系人后调 `provider.setPinned`，失败时发 warning 通知“没有置顶：<原因>”或“没有取消置顶：<原因>”（`notificationsKey`，`agent/web/plugin.ts:211` 已经取到）。状态栏“N 条新消息”点进去改按显示次序找第一个有未读的（`plugin.ts:494-500` 用同一个排好的列表），让“第一个”与用户看到的一致。

**入口（nb-agent-ui）**：

- `AgentMessagesList` 的联系人行与 `AgentMessagesSegment` 侧轨 bot 一组的头像：右键、`ContextMenu` 键、Shift+F10 打开 nb-ui `ContextMenu`，一项“置顶”或“取消置顶”（`i-lucide-pin` / `i-lucide-pin-off`）；发新事件 `pin-contact: [key, pinned]`，经外框 `AgentMessages.vue` 转发（`AgentMessages.md` 的事件表一起改）。搜索中的行同样可以置顶。
- 焦点按联系人 key 找回：重排会让被搬动的聚焦节点丢焦点（审查者用真实浏览器探针测过，`/tmp/w00043-t30/review/scratch/probe-focus.mjs`），菜单选了“置顶”之后菜单卸载、焦点也落到 body（ProviderRail 只在 Esc、Tab 时归还，`ProviderRail.vue:80-84`）。两处统一：重排前与菜单关闭时记下焦点所在的联系人 key（`data-messages-contact` / `data-strip-contact`），post flush 后在新位置 `focus({preventScroll: true})`；菜单关闭的任何原因（含选了菜单项）都走它，点到别处时焦点已随用户走，不抢；头像被收进“+N”时落到“+N”。
- 置顶的行在时间前面画一个淡色的小图钉（出现与消失淡入淡出）；“已置顶”用只给读屏的隐藏文字，不写 `aria-label`（行的读屏名由名字、时间、最后一句话、未读拼成，写 `aria-label` 会盖掉它们）。侧轨头像不画标记（位置不够），`contactLabel()` 加“已置顶”。
- 重排过渡只给消息列表的联系人行：行区里夹着段间的状态块，把联系人行单独包进 `TransitionGroup`；只在行集没变、不在搜索、不是首次补数完成（`last` 从全 null 到有值）时用移动过渡，其余直接换。侧轨直接换位，不做过渡（它的放得下几个由 `fitSegment` 按高度截断，又在展开收起的 FLIP 里，离场头像与两套 FLIP 互相干扰）。减少动效时时长令牌为 0，移动自动不做。
- 文案：nb-agent-ui 的 zh-CN、en-US 各加“置顶”“取消置顶”“已置顶”（`locales.test.ts` 查对称）。
- `MessagesContact.pinned` 是必有字段：Lab 的 `AgentMessagesFixture`、`messages.scenes.ts`、草稿 `desk-lyra.ts` 的数据一起补。Lab 登记“收到回复后次序变化”与“置顶”场景。
- 组件文档 `AgentMessagesList.md`、`AgentMessagesSegment.md` 的“不支持”里“不排序”保留，另写菜单、事件、标记与焦点。

**看板娘**：规则不改，提供者的 `contacts` 仍按记录次序，所以“第一个有联系人的归属插件的第一个联系人”仍是最早建的、还在的 bot（记录追加在末尾，`backend/store.ts:64-65`）；不随置顶与最近消息变。Spec 输出 54 加半句：这里的次序是归属插件给的次序，不是消息视图的显示次序。例外是启动恢复补登记的目录（bots.md 输出 5）追加在末尾，它的 `createdAt` 可能更早；“最早建的”指记录里的先后，不按 `createdAt` 重排（推断这种情况只在改名后没写下记录时出现，量极小）。

**已知限制**：

- 启动时持有与补数完成之前 `last` 为 null，列表先按建的先后倒序，补完之后重排一次（不做过渡）。
- 用户发的话不改次序：`last` 只认 bot 的最终回复（`backend/unread.ts:38`），她回了才往上挪。
- 侧轨的“+N”上没有被收起的 bot 的未读与等你处理标记（现有 nb-agent-ui 行为，bot 多到放不下才出现），本 Task 不改。

### `packages/neuro-book/src/plugins/bots/shared/contracts.ts`

- `botsContract` 升到 6（加方法、`BotItem` 加必有字段；通道按版本整数比对，旧窗口得 `version-changed`，同 `projects` 加方法时升版的做法，`runtime/projects.md:118`）。版本号在第一片升，后面几片在同一个未合入的分支里往版本 6 上加方法：
  - `presets()` → `[{id, name, plugin}]`：此刻可用的预设，按插件 id、预设 id 排序。`effect: "read"`。不推事件：对话框每次打开时取一次。
  - `create({preset, name})` → `{botId}`：`name` 同 `rename` 的输入上限 1000。失败码 `unknown-preset`、`invalid-name`（同 `rename` 的详情）、`storage-failed`、`create-failed`（详情 `{detail}`）。交回时 `list()` 已有它、`botsChanged` 已推出。
  - `remove({botId})` → `{}`：失败码 `unknown-bot`、`last-bot`、`storage-failed`、`remove-failed`（详情 `{step, detail}`）。交回成功时 `list()` 已没有它、`botsChanged` 已推出。
  - `setPinned`、`BotItem.pinnedAt`：见上一节。
- 预设选项带头像：加只读路由 `GET /api/nbook.bots/preset-avatar/<preset id>`，安全头与类型判定复用头像路由（`backend/avatar.ts`）。
- `DEFAULT_BOT` 仍只用于首次启动（bots.md 输出 4 不变）。

### `packages/neuro-book/src/plugins/bots/backend/`

**bot id 的分配（`create.ts` 新函数 `allocateBotId`）**：服务端生成，不让用户填。取预设 id 最后一段（`nbook.bots.lyra` → `lyra`），只留 `[a-z0-9-]`、截到 36 个字符，空了用 `bot`；依次试 `<基名>`、`<基名>-2`、`<基名>-3`…，取第一个同时满足三条的：

1. 列表里没有；
2. `<状态根>/user/bots/` 下既没有 `<id>`，也没有删除留下的墓碑 `.removed-<id>`（含文件）；
3. `agentKey.header("bot-<id>")` 得 `session-not-found`；得 `log-corrupt`、`needs-migration`、`session-incomplete` 算占用。

理由：删除保留主对话日志，新 bot 沿用旧 id 会经 `ensureMain` 第 2 步认领旧主对话（`main-conversation.md` 输出 1：`owner` 只比 `{plugin, id}`）；没开过主对话就删掉的 bot 只剩墓碑能证明 id 用过，所以墓碑名固定为 `.removed-<id>`、能反推出 id。不另存用过的 id。

停下而不是一直试：`header` 得别的码（`storage-failed`、`unavailable` 等）或目录读不了时，这次 `create` 以 `create-failed`（详情带码）失败；拼出的 id 不合 `BOT_ID`（`^[a-z0-9-]{1,40}$`，`shared/contracts.ts:28`；基名 36 加序号最多到 `-999`）时同样 `create-failed`；每试一个之前看停止信号，已停止就交回 `unavailable`。所以存储出错不会让写入链卡死、拖住停止。

**建（`bots.ts` 的 `BotService.create`）**：

- 排进写入链；等 `#loaded`（同 `rename`）；记录读不到（`#unreadable`）得 `storage-failed`。
- 名字按 `normalizeBotName` 核对，允许与已有 bot 重名（各处都按 id 认 bot）。
- 预设从 `PresetTable.get(preset)` 取，不在得 `unknown-preset`；`PresetTable` 加 `list()` 交出可用表给 `presets()`。
- 复用现有 `createBot(files, preset, botId, now)`（暂存、凭据、改名、写记录、读回），只把记录的 `name` 换成用户给的（`createBot` 加可选的 `name` 参数，凭据里的记录随之）。中途被杀的恢复沿用 bots.md 输出 5 第二段，不另写。
- 建好后只增量改列表：读回只用来确认这一条写下了，`#bots` 追加这一条、`#avatars` 加这一个的头像，不拿读回的整份替换（改名不进写入链，`bots.ts:99-116`；整份替换会把这期间完成的改名盖回旧名，违反 bots.md“时序与寿命”里改名回执之后不再推旧值的承诺）。再 `changed()`、`#recordsChanged()`（`bots://` 根出现新挂载点）。主对话不在建时建：状态 `none`，等 `ensureMain`（“Bot”页显示它时就会调，bots.md 输出 17）。
- 新 bot 的 Profile 是预设的 `profile`；不可用时 bot 照样建出、主对话记 `unavailable`（main-conversation.md 输出 10），不在建时拦。

**删（`BotService.remove`）**：提交点是“写下删除标记”。之前只做可放弃的事，出错时 bot 原样可用；之后不再回头，出错也删完。

提交点之前：

1. 排进写入链，等 `#loaded`；`#unreadable` 时得 `storage-failed`；不在得 `unknown-bot`；只剩它得 `last-bot`。
2. 在这个 bot 的头像写入队里占一个位（`AvatarWrites.reserve`，`AvatarWrites` 由 `plugin.ts:103` 注入 `BotService`），等它前面的写入做完；`begin()` 交回假（停止信号到了）按停止收口、交回 `unavailable`。这个位在 `finally` 里放，任何出口都放（漏放时 `onStop` 的 `avatarWrites.idle()` 等不到）。
3. 停下在跑的一轮：`agent.running()` 含 `bot-<id>` 时，用 `agentKey.session("bot-<id>", {asUser: true}).abort({commandId: "bot-remove-<id>-<随机>"})`；不含时不调，免得为了“没有运行”冷打开整份日志、补写恢复事件。必须用用户身份：门面缺省的发出者是宿主（agent/sessions.md 输出 21），内核只让宿主停自己开的运行（`nb-harness/src/kernel/run/permissions.ts:41-45`），主对话的轮次多是用户经远程发话开的，宿主身份会得 `not-allowed`；用户能停任何运行，缺省清空缓冲区，正好去掉排着的话。（`agent/backend/task-rows.ts:189` 用的是 `nbook.agent` 内部的 `table.view`，不经门面，不能照抄。）推断：等批准时这一轮没结束，算在 `running()` 里，实施时核一次。停不下（用户身份下只剩 `log-broken`、`session-closed` 这类）时交回 `remove-failed`（步骤 `abort`），不删：确认框承诺了先停下。
4. **提交点**：在 bot 目录里把 `.created.json` 改名成 `.removed.json`（同一目录里的原子改名）；没有凭据的旧目录直接新建一个空的 `.removed.json`。恢复只看这个文件在不在、不读内容，所以写一半的文件同样算标记。这一步失败交回 `remove-failed`（步骤 `mark`），bot 原样可用。

提交点之后（每步出错只写 `bots.remove-failed`，带 bot id 与步骤，照样往下做内存部分并交回成功；剩下的磁盘动作交下次启动的恢复）：

5. 内存：在 `MainConversations` 这个 bot 的链上排一步 `retire(bot)`：封住这个 bot（之后的 `ensure`、`recheck` 直接得 `unknown-bot`，取消它的忙碌重试）；`running()` 还含它时（步骤 3 之后用户又发了一句）再用用户身份停一次，失败只写诊断；放掉持有、退订帧，清掉状态。`UnreadTracker.untrack` 后 `forget`。`#bots` 过滤掉这一条、`#avatars` 删掉这一个，`changed()`、`#recordsChanged()`。
6. 从记录里删掉它（`BotStore.remove`，条件保存，同 `rename` 的写法，`unknown-outcome` 以重读为准）。失败时停在这里，不做第 7、8 步：恢复看到 `<id>/.removed.json` 会从这一步接着做。
7. 从 `bots-pinned` 里删掉它；失败只写诊断（留下的项读时忽略），照常往下。
8. 把 `<id>/` 改名成 `.removed-<id>/`（以 `.` 开头，`recoverBots` 跳过；`bots://` 不挂；头像路由不认）。id 不复用，墓碑不会重名。
9. 交回。

**启动恢复（`recoverBots` 改两处）**：

- 现有循环对记录里有的目录直接 `continue`（`create.ts:91`）；改成对每个 `<id>/` 都先看 `.removed.json`。在：记录里有它就删记录，删不掉写 `bots.remove-failed`、这次启动不交出、不持有它（视为已删除，磁盘下次再收拾）；记录里没有（或删掉了）就改名成 `.removed-<id>/`，写 `bots.removed-recovered`（info）。
- 不碰 `bots-pinned`（这时 `PinnedBots` 还没读，残留项读时忽略）。

任何一步之后被杀，下次启动都是“已删除”，不复活、不留半个。

主对话日志（`agent/sessions/bot-<id>/`）、它派的子会话都不动：`nbook.agent` 没有删除会话（`agent/sessions.md:127`），有归属的会话也不能归档（输出 26）。它们不在会话列表里（输出 25）；按 id 规则不会被新 bot 认领；按会话 id 的入口不再把主对话打开成能发话的对话（见“agent/：消息视图与书房”）。

**并发与停止**：

- 建、删、置顶排成服务级的一条写入链（`BotService` 里一个 Promise 链）：两个窗口同时建不会撞同一个 id，建与删不交错，置顶不会落在删除之后。改名仍走存储的条件保存、不进这条链：删除之后到的改名在 `store.rename` 里得 `unknown-bot`（现有 `BotMissing` 分支）；建、删只增量改 `#bots`，所以不会盖掉并发完成的改名。
- `ensureMain` 在删除之后得 `unknown-bot`；删除之前已经排在这个 bot 链上的照常做完，`retire` 排在它后面，所以不会删除后又持有。
- 删除与头像写入：第 2 步占位，之前排着的写入做完再删；之后到的写入在 `known(botId)` 处得 404 `unknown-bot`。
- 停止的先后：停止信号到后，写入链不再开始下一个任务，在途任务在每一步之前看信号：提交点之前看到就放掉占位、交回 `unavailable`；提交点之后只做第 5 步的内存部分，磁盘留给下次启动。`onStop` 改成 `main.seal()` → 等写入链在途的一步（新的 `bots.idleWrites()`）→ `avatarWrites.idle()` → `bots.stop()` → `unread.stop()` → `main.stop()`（现有顺序见 `plugin.ts:104-111`）。`main.seal()` 之后排进去的 `retire` 只做内存部分（封、清状态），不调 `agentKey`（`nbook.agent` 也在停）。
- 后台任务的首次建 bot 与 `create` 不会并发：`create` 等 `#loaded`。

**诊断**：`bots.remove-failed`（带 bot id 与步骤：提交点之后的步骤，以及恢复里删不掉记录）、`bots.removed-recovered`（info，启动时做完了上次的删除）、`bots.pinned-unreadable`、`bots.pinned-failed`；第 5 步里第二次停下失败写 `bots.remove-abort-failed`。

### `packages/neuro-book/src/plugins/bots/web/`

- `store.ts`（联系人）不变：联系人就是 `list()` 的映射，新建、删除、置顶经 `botsChanged` 自动跟上；次序仍是记录次序。
- `settings-page.ts`（页面模型）：左列按页面模型的列表次序，也就是建的先后，不排序、不画置顶（开发者只定了消息视图按最近消息排；设置页是“选一个改它的设置”的目录，行在手下换位置会点错）。加 `presets()`、`create(preset, name)`、`remove(botId)`。
  - 回执与推送谁先到没有保证（`settings-page.ts:138` 的注释），列表只来自推送（`store.ts:61-80`）：建、删的回执交回成功后，等列表里出现或不再有这个 id，再定选中与焦点；页面卸载或又发起别的写入时作废。
  - 建成后选中新 bot。删的是当前项时选中左列第一个、焦点到它（同 Profile 页 profile-settings.md 输出 23）；删的不是当前项（右键删的别的行）时选中不变，焦点回到被删那一行的下一个邻居，没有就上一个。被别的窗口删掉时已有的“选中的不在了回到第一个”（bots.md 输出 14）照用。
  - 失败：删当前项的失败写身份组的失败行（`FailureLine.action` 加 `remove`，“没有删除：<原因>”）；右键删别的行的失败走通知，因为失败行只写选中的 bot（`settings-page.ts:201-202`）。通知在页面入口激活时解析（可选依赖，取不到只写诊断），不再放在 `memoryActions` 里（那里在书房与没绑作品的窗口提前交回 null，`bots/web/plugin.ts:154-161`，通知取不到）。`failure-text.ts` 的 `REASONS` 补 `last-bot`、`unknown-preset`、`create-failed`、`remove-failed`。
- `BotRail.vue`：底部加“新建 bot”按钮，同 `ProfileRail.vue:79`（不进左栏的方向键序列）；窄版下拉旁加同一个按钮，同 Profile 页输出 1。`onKeydown` 加 target 守卫，只管左栏的项（同 `ProviderRail.vue:88-90`），菜单键的处理放在守卫之后。右键菜单照 `ProviderRail` 只有一项“删除 bot…”（只剩一个时 `disabled` 加 `title`“至少留一个 bot”），打开同一个确认框，目标是被右键的那一行。行的增删用淡入淡出的进场离场。`BotRail.md` 里“也没有‘新建’”一句改掉。
- 新组件 `NewBotDialog.vue`（加同名 `.md` 与 Lab 场景）：照 `NewProfileDialog.vue:32-64` 的写法：“新建”可用，提交后名字不合规则时原因写在 `status`、焦点回名字框；失败码按 `failure-text.ts` 写原因。预设：打开时取一次，取的过程中写“正在读取”，取失败写原因加“重试”，空表时“新建”停用、写原因；只有一个预设时不画单选，只画它的头像与名字框；多个时画单选（头像加名字），来源插件只在有同名预设时写；选预设时名字框预填预设名（用户改过就不再覆盖）。预设头像取不到时用 `BotAvatar` 的首字回退。
- 删除入口照 Profile 页：详情头（身份组，与名字、头像同一区域）一个垃圾桶图标按钮（同 `ProfileDetail.vue:52`），点了开 `AlertDialog`，目标在打开时定下，标题“删除 <名字>？”，说明“她的对话与记忆会从 NeuroBook 里移除，界面上不能恢复。如果她正在回复或在等你批准，会先停下。”（后半句总是写：决定 6 要写明，设置窗口不订阅这个 bot 的运行状态，按需显示要多一份订阅）。只剩一个 bot 时 `aria-disabled="true"` 加 `aria-describedby` 写“至少留一个 bot”，保持可聚焦、点了不动（ui-development-spec 第 5 节第 8 条，不用原生 `disabled`）。删除进行中按钮标 `aria-busy`。
- Lab：`BotRail`、`NewBotDialog` 的场景加英文与 390 宽。

### `packages/neuro-book/src/plugins/agent/`：消息视图与书房

- 次序、置顶的模型与通知、状态栏的“第一个有未读”：见“次序与置顶”。
- **开着的联系人被删**：现状不处理。消息视图的 `selected` 取 `host.owner`，`pickBot` 要 `sessionId` 为 null（`web/messages-model.ts:99-107`）；书房只在 `contact` 变成 null 时关面板（`components/DeskCompanion.vue:110-112`），多 bot 后删掉代表的那个，`contact` 换成下一个、不为 null，面板照开、还能往已删 bot 的主对话里发话。两处都改成按联系人 key 判：开着的会话的归属（`host.owner`）对应的联系人在读完的列表里不在了，就 `opener.cancel()`、`host.detach()`；消息视图回到“选一个 bot 开始聊天”（locale 已有 `pickBot`），书房同时关面板（看板娘随后代表下一个）。
- **按会话 id 进被删 bot 的主对话**：现状找不到联系人时直接 `host.open(id)`（`web/contact-opener.ts:254-269`），被删 bot 的主对话会被当普通有归属会话打开、输入框可用，远程 `send` 不看归属插件认不认（sessions.md 输出 26）。改成：`openSession` 找不到 `sessionId` 对上的联系人时，经插件级归属表（`web/plugin.ts:468-485` 的 `sessionOwners.ownerOf`）读会话头的 `owner`；`owner.plugin` 是已登记的归属插件、它的联系人已读完（`state` 不是 `loading` 与 `failed`），而其中没有 `owner.id` 时，盖现有的“找不到这个 bot。”（`ContactCover.vue:17、49` 的 `missing`），不订阅、不 `host.open`。覆盖所有经 `openSession` 的入口：`focus-session`（状态栏条目、请求页、子代理卡片头上祖先路径的根、后台任务清单的“打开”）、恢复上次停在的会话；书房面板同一个 opener。子会话照旧能打开（只认主对话），见“不做与风险”。
- 书房看板娘：规则不改（见“次序与置顶”的“看板娘”）。

## Spec 与文档改动

新增与改动的条目都标 planned。

- `bots/bots.md`：
  - “不承诺”第 18、23 行的“不新建、删除 bot”改写成“缺省 bot 的 id 在首次启动时固定为 `lyra`；之后新建的由服务端分配”；术语加“删除标记”“墓碑”“置顶”。
  - 输出 7：版本 6 一句；项多了 `pinnedAt`；方法表加 `presets`、`create`、`remove`、`setPinned`。
  - 新增输出 20 `presets()` 与预设头像路由；21 `create`、名字、失败码；22 bot id 的分配（墓碑、只认 `session-not-found` 为空、其余失败停下）；23 删除：提交点之前与之后、用户身份停下在跑的一轮、`last-bot`、启动恢复；24 置顶（`setPinned`、置顶值严格递增、`bots-pinned` 记录与读不懂时的处理）；25 建、删、置顶的写入链、只增量改列表、停止；26 “Bot”页：新建按钮与对话框、详情头的删除按钮与确认框、左列按建的先后、右键菜单的删除、回执后等列表跟上再定选中与焦点。
  - 状态表加“已建 → 已删除”；失败表加 `unknown-preset`、`create-failed`（远程码，区别于诊断 `bots.create-failed`）、`remove-failed`、`last-bot` 与四个诊断；“副作用与数据”加 `.removed.json`、`.removed-<id>/` 与 `bots-pinned`；“边界与兼容”的版本号改 6。
  - 验收加 5（建、删、提交点前后出错、中途被杀后重启）、6（e2e：页面上建、删，最后一个不能删）、7（e2e：开着被删 bot 的对话时删除，消息视图回到选 bot，重启后恢复上次的会话得“找不到这个 bot”）。
- `bots/main-conversation.md`：“不承诺”加“删除 bot 不删主对话的日志”；输出 1 加“bot 删除后 `ensureMain` 得 `unknown-bot`”；“时序与寿命”加删除与在途 `ensureMain` 的先后、删除时用用户身份先停下在跑的一轮。
- `bots/view.md`：“不承诺”第 18 行“第一版只有一个 bot”删掉；输出 2 加 `pinnedAt`、写明联系人按建的先后交出（显示次序由消息视图排）；输出 6 后加“新建、删除、置顶跟着变”；新增输出 8（`setPinned` 的实现与失败交回）；验收加 7（两个窗口：一处置顶，另一处消息视图的次序随即变）。
- `agent/conversation.md`：
  - 输出 53：`OwnerContact` 加 `pinnedAt`，`SessionOwnerProvider` 加 `setPinned`；加“显示次序”一段（规则同 `orderContacts`）与置顶入口（右键、键盘、失败通知、焦点跟着联系人）；加“开着的联系人从列表里消失时”；“按会话 id 进主对话的入口”加“归属插件里找不到这个联系人时盖‘找不到这个 bot’”；状态栏的“第一个有未读的联系人”按显示次序。
  - 输出 54：“代表谁”加半句：按归属插件给的次序，不是显示次序；“联系人消失时关面板”改成“面板开着的联系人不在列表里时关面板”。
  - 输出 57：“收着”的 bot 一组、“展开”的 bot 列表写按显示次序。
  - 验收加 17（两个 bot：置顶的在前；另一个收到回复后排到没置顶的最前；侧轨同序）。
- `bots/memory.md`：已知限制加一句：`.removed-*` 目录在 `user://bots/` 下看得到（到 t27 搬出 `user://` 为止）。
- `bots/schedule.md`（planned）：输出 13 的“bot 没了”补“bot 被删除”的例子，不改规则。
- `docs/proposals/neurobot.md`：末尾决策记录追加一行（开发者 2026-12-02 要新建 bot，以及决定 1–8）。
- nb-agent-ui 组件文档 `AgentMessages.md`、`AgentMessagesList.md`、`AgentMessagesSegment.md`，bots 的 `BotRail.md`、新 `NewBotDialog.md`：随组件改。
- Work README 的决定与 Task 表、t27 README（`.removed-*` 随 bot 目录一起搬）：主会话在 master 上写。

## 界面顾问意见的取舍

omp `@designer` 2026-12-02 看了界面方案（[意见原文](evidences/designer-advice.txt)，7 条），主会话取舍如下，S4–S6 照做：

1. 置顶入口：展开列表的联系人行悬停或聚焦时露出“更多”按钮（`…`，同会话页的行），菜单与右键相同；侧轨头像的悬停提示写“<名字>，已置顶”。用户主动置顶或取消置顶后把那一行滚进视野；收到消息引起的重排不滚动。移动过渡用 `--motion-move` 配 `--ease-layout`，图钉淡入淡出用 `--motion-fast`。置顶组与其余之间的分隔线不加（图钉已足够区分）。
2. “找不到这个 bot。”在消息视图里的盖层加主按钮“全部 bot”（同 `pick-bot` 的回到列表）；书房面板只留关闭。英文改为 “This bot couldn't be found.”。
3. “Bot”页空态（没有 bot 时）加主按钮“新建 bot”；删除进行中删除按钮转圈、不能再点，这个 bot 的详情置忙、不能编辑，直到回执。
4. 删除按钮带悬停提示：平时“删除”，最后一个时“至少保留一个 bot”；按钮在身份头右上角，窄宽下名字框让位（`flex: 1; min-width: 0`）。
5. 新建对话框：打开与换预设时名字框全选；单个预设也成对显示头像与名字；读取中与失败时给接近表单的最小高度；窄版下拉旁的按钮写短文案“新建”/“New”，可访问名称仍是“新建 bot”。
6. 删除确认框：标题 `删除“{{name}}”？` / `Delete "{{name}}"?`，确认键“删除”/“Delete”，正文“对话与记忆会从 NeuroBook 中移除，无法在应用内恢复。如果正在回复或等你处理，会先停下。”/“Conversation and memory will be removed from NeuroBook and can't be restored in the app. If it's replying or waiting for you, that turn will stop first.”（不写“她”，“等你处理”与全站一致）。
7. 文案：失败写“置顶失败：{{reason}}”“取消置顶失败：{{reason}}”“删除失败：{{reason}}”（英文 `Couldn't pin/unpin/delete: {{reason}}`）；置顶词“置顶/取消置顶/已置顶”对 “Pin/Unpin/Pinned”；读取写“正在读取预设…”/“Loading presets…”；停用提示“至少保留一个 bot”/“Keep at least one bot”。

## omp 设计审查的取舍

omp `@review` 审第 2 稿，12 条（阻断 3、重要 7、建议 2；[原文](evidences/design-review-omp.txt)）。第 1、2、3、7、11 条与 Opus、Sonnet 审查重叠，第 3 稿已处理。其余：

- 第 5 条（头像写入在取得写入位后重判 bot 在不在；`forget` 在提交后、不被已接纳的 `markSeen` 写回）、第 6 条（`unavailable` 是通道保留码，处理器不能交回；停止时封写入链、等在途提交与占位释放）、第 8 条（建 bot 的失败结构化区分）、第 7 条补充（基名加序号不超 `BOT_ID_PATTERN` 长度）：S1、S2 照做。
- 第 9 条：`bots-pinned` 读不懂（损坏、版本不认识）时照 `bots-seen` 按 revision 重置；读失败不当缺记录；写入时滤掉已删除的 id：S3 照做。
- 第 10 条：`agent.sessionOwners` 的提供者可能不是 `nbook.bots`（手写清单能交实现）：接收边界把缺的 `pinnedAt` 归一成 null，`setPinned` 是可选能力，没有时不出置顶入口：S3、S4 照做。
- 第 4 条后半（另一窗口在停止收口期间直接经 `nbook.agent/sessions` 发话开出下一轮）：接受取舍，记为已知限制，不加准入封锁。
- 第 12 条：恢复用例沿用 `bots.test.ts` 的同状态根重启写法，能用真实子进程在提交点后退出就用。

## 切片

| 片 | 内容 | 关键设计 | 自跑验证（在 `packages/neuro-book` 下） |
|---|---|---|---|
| S1 | 合同升 6；`PresetTable.list`、`presets()`、预设头像路由；id 分配；`create`；写入链与 `idleWrites` | bots shared、backend 建 | `bun test src/plugins/bots`；`bun run typecheck` |
| S2 | `remove`：提交点前后、用户身份停下、删除标记、记录、墓碑、启动恢复、`last-bot`、停止先后 | backend 删 | 同上 |
| S3 | 置顶服务端：`bots-pinned`、`setPinned`、`pinnedAt`；`orderContacts`；`OwnerContact`、`SessionOwnerProvider`、`gatedProvider`、`createOwnerProvider`；消息模型排序与 `pinContact`；状态栏取第一个有未读 | 次序与置顶（服务端与合同） | `bun test src/plugins/bots src/plugins/agent/shared`；`bun run test:vitest src/plugins/agent/web`；`bun run typecheck`；`bun test src/architecture.test.ts` |
| 顾问 | S4、S5 之前：请 omp `@designer` 看界面方案（消息列表与侧轨的置顶菜单与图钉、“Bot”页的新建与删除、新建对话框），`prox omp … --model @designer` 后台跑、只出意见，主会话取舍后再做 | — | — |
| S4 | nb-agent-ui：列表与侧轨的右键菜单、`pin-contact`（经 `AgentMessages` 转发）、图钉与读屏文字、焦点按 key 找回、列表行的移动过渡、文案；Lab 场景与 fixture | 次序与置顶（入口） | nb-agent-ui 的 dom 测试；`e2e/lab-agent-ui.e2e` |
| S5 | “Bot”页：页面模型（建、删、回执后等列表）、`BotRail` 的新建按钮、守卫与右键删除、`NewBotDialog`、详情头的删除按钮与确认框、通知通道、失败码表；Lab 场景与 `.md` | bots web | `bun run test:vitest src/plugins/bots`；`e2e/lab-scenes.e2e` |
| S6 | 开着的联系人被删（消息视图、书房）；按会话 id 进被删 bot 的主对话；看板娘的次序核对用例 | agent web | `bun run test:vitest src/plugins/agent/web`；`bun test src/plugins/agent/session-host.test.ts`；`e2e/bots-chat.e2e` |
| S7 | e2e：bots 验收 6、7，view 验收 7，conversation 验收 17 | e2e | 见“验证” |

每片一个提交。S3 依赖 S1 的写入链；S4 与 S1–S3 无代码依赖，可以并行（在顾问意见之后）。收口 `bun run test:affected --since master`（根目录）。

## 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| bots 输出 20、21 | `bots.test.ts`（真实内核与 `nbook.agent`，远程调用）；`backend/service.test.ts` |
| bots 输出 22 | `bots.test.ts`：预先放一个 `bot-lyra-2` 的会话与一个 `lyra-3/` 目录，建两次得 `lyra-4`、`lyra-5`；建 `lyra-4` 后不调 `ensureMain` 就删，再建不得 `lyra-4`；`service.test.ts`：`header` 总交回 `storage-failed` 时 `create` 交回 `create-failed`、写入链不卡（随后的 `setPinned` 照常交回） |
| bots 输出 23 | `bots.test.ts`：删后 `list()` 没有、目录成墓碑、`bots://` 挂载点 `not-found`、会话日志字节不变、重启不复活、只剩一个得 `last-bot`；在跑时删除先停下（真实会话，假模型挂住一轮，这一轮由用户经远程发话开启）；没在跑时删除不打开会话（没有 `bots.main-opened`）；`backend/service.test.ts`：提交点之前出错（停不下、写标记失败）交回 `remove-failed` 且 bot 照常能 `ensureMain`；提交点之后删记录失败交回成功、`list()` 没有、重启后删完且不交出；第 4、6 步之后各造一次“进程被杀”（真实文件与存储，在步骤之间抛出），重启后都是已删除 |
| bots 输出 24 | `bots.test.ts`：置顶、取消、重复置顶不改值、`ManualClock` 不推进时连置两个仍是后置顶的在上、删除后得 `unknown-bot`、重启后还在、记录读不懂时当没有并重写 |
| bots 输出 25 | `backend/service.test.ts`：两个并发 `create` 得不同 id；建的头像计算挂住期间完成一次改名，最后推出的是新名字；删除与在途 `ensureMain`、头像写入、置顶的先后；删除占着头像位时停止、删除第 3 步进行中停止，服务端都能停下；停止后得 `unavailable` |
| bots 输出 26、验收 6 | `web/settings-page.test.ts`（回执先于推送到达时，删后焦点与建后选中仍对；右键删非当前项选中不变）、`web/bot-settings-page.dom.test.ts`（书房窗口里右键删失败有通知）；Lab 场景；`e2e/bot-settings.e2e.ts` |
| bots 验收 7 | `e2e/bots-chat.e2e.ts` |
| main-conversation 删除后 `ensureMain` 得 `unknown-bot` | `backend/main.test.ts` |
| conversation 输出 53 显示次序 | `agent/web/contact-order.test.ts`（置顶先后、`last` 为 null 时新建的在前、相等时稳定）；`agent/web/messages-model.test.ts` |
| conversation 输出 53 置顶入口、失败通知与焦点 | nb-agent-ui `AgentMessagesList`、`AgentMessagesSegment` 的 dom 测试（键盘 Shift+F10 置顶后焦点仍在那一行或那个头像，对“焦点丢失”做变异）；`messages-model.test.ts` |
| conversation 输出 53 开着的联系人消失、按会话 id 进被删 bot 的主对话 | `agent/web/messages-model.test.ts`（删的是开着的、删的不是开着的）；`session-host.test.ts`（按会话 id：归属插件里没有这个联系人时盖 `missing`、不打开） |
| conversation 输出 54 看板娘 | `DeskCompanion` 的 dom 测试：第二个联系人置顶且有更新的 `last`，看板娘仍代表第一个；面板开着时删掉它代表的那个，面板关上 |
| conversation 验收 17、view 验收 7 | `e2e/bots-chat.e2e.ts` |

## 验证

- 合入前一次：`e2e/bot-settings.e2e`、`e2e/bots-chat.e2e`、`e2e/settings.e2e`、`e2e/lab-scenes.e2e`、`e2e/lab-agent-ui.e2e`、`e2e/agent-messages-rail.e2e`、`e2e/agent-messages-float.e2e`（侧轨在浮动窗里），共 7 个。开工前在起点上各跑一遍记基线。
- 实施中只重跑改动覆盖到的文件与失败项。
- 多个 bot 进了 e2e 后，先搜按文字“星璃”与 `nbook.bots/lyra` 定位的地方：新建的 bot 也叫“星璃”，按文字定位会不唯一。右键菜单项按 `[data-menu-panel] [role=menuitem]` 加文字找。
- 交付前在开发服务上点一遍：建一个、在消息视图里和她说一句（看她排到上面、过渡与焦点）、置顶另一个、开着新建的那个的对话时在设置里删掉她（看消息视图回到选 bot）、重启服务端确认不复活；截图用亮色，给开发者看“Bot”页、新建对话框、删除确认框、消息视图的列表与侧轨。
- 未验证边界：Windows 上目录改名遇到占用（编辑器开着 `bots://<id>/persona.md`）会失败，只能靠提交点之后的 `bots.remove-failed` 与恢复的单测，没有真实 Windows 验证。

## 测试分工

本 Task 中等，e2e 由主会话写；要派子代理时用下列属性（沿用已有的 `data-messages-contact`、`data-strip-contact`、`data-bot-rail-item`、`data-messages-missing`，新加的如下）：

| 属性 | 在哪 | 可观察状态 |
|---|---|---|
| `data-bot-create` | 左列底部与窄版的“新建 bot” | 停用时 `disabled` |
| `data-new-bot-dialog` | 新建对话框根 | 打开即存在 |
| `data-new-bot-preset="<preset id>"` | 每个预设选项（多于一个预设时） | 选中 `aria-checked="true"` |
| `data-new-bot-name` | 名字框 | 值 |
| `data-bot-remove` | 详情头的删除按钮 | 停用时 `aria-disabled="true"`；进行中 `aria-busy` |
| `data-bot-remove-dialog` | 删除确认框 | 打开即存在 |
| `data-contact-pinned` | 消息列表的联系人行、侧轨头像 | 置顶时存在 |

新建对话框的原因按 `Dialog` 的 `status` 行读（同 NewProfileDialog）。次序按这几处元素在 DOM 里的先后断言。

## 不做与风险

- 不做：恢复已删除的 bot（数据在 `.removed-*` 里，以后可加）；删除会话的能力（`nbook.agent`）；改已建 bot 的 Profile（main-conversation.md 不承诺）；拖动排序；“设为看板娘”；“Bot”页的置顶；会话一页的置顶；按 bot 动态声明视图、bot 之间的对话（提案第三节）。
- **删除不停它派出的后台工作**（已知限制）：只停主对话当前这一轮；`async` 派出的子代理与后台 `shell` 命令不随父会话中止（agent/subagents.md 输出 16、jobs.md 输出 7），照常跑完、照常弹审批；要停去后台任务清单。被删 bot 的子会话照旧能从任务清单打开、能在里面发话（只拦主对话）。`agentKey` 没有停某个会话的后台任务的方法，不为它加。
- **`.removed-*` 只增不减**：每删一个留一份目录与一份会话日志，没有清理入口；量小，记为已知限制。
- **编辑器里开着被删 bot 的人设**：挂载点没了，保存得 `not-found`；不做特殊提示（推断现有编辑器会报保存失败，实施时核一次）。
- **t27 搬迁**：bot 目录搬出 `user://` 时要连 `.removed-*` 一起搬，记进 t27。`bots-pinned` 在插件存储里，不在搬迁范围。
- **t10 日程**：还没实现；按 schedule.md 输出 13，目标 bot 被删后到点时 `ensureMain` 得 `unknown-bot`，条目暂停为“目标没了”；id 不复用（含没开过主对话的，靠墓碑）保证它不会发进新 bot。
- **改 `.created.json` 的含义**：恢复逻辑多认一种标记，`service.test.ts` 已有的“补写记录”用例要一起跑，防回退。
- **列表随消息跳动**：没置顶的 bot 收到回复就挪到前面，侧轨头像跟着换位；置顶是用户固定位置的办法。过渡与焦点要在开发服务上看一遍（e2e 关了动效）。

## 待定

无。
