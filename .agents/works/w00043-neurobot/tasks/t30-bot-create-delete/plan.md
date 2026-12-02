# t30 实施计划：设置里新建与删除 bot，联系人置顶与按最近消息排（第 2 稿）

## Context

开发者 2026-12-02 要“用户在设置界面新建 bot”。现状是第一版只有一个 bot：首次启动按缺省预设建出星璃（`lyra`），没有新建、删除的入口（[提案](../../../../../docs/proposals/neurobot.md)第 114 行；[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 第 18、23 行），但记录、目录、主对话 id、未读、`bots://` 挂载点、远程 `list()` 都已按多个 bot 设计（`backend/store.ts` 存数组、`mainSessionId(botId)`、`bots-seen` 按 bot id 存）。“Bot”页（t21）已有左列加详情的版式。

开发者已答的决定见 [Task README](README.md) 的“决定”1–8，本稿照它写：

- 新建、删除都做；只从现有预设建（现在只有星璃，建出来是又一个星璃），不加“空白”预设。
- 删除是“移出、保留”：记录删掉，目录改名藏起，主对话日志原样留着；界面上不能撤销；不给 `nbook.agent` 加删除会话。
- 最后一个 bot 不能删。
- 删除时这个 bot 在跑或在等批准：确认后先停下这一轮再删，确认框写明。
- 名字：对话框预填预设名、可改、允许重名。id：服务端按预设短名加序号生成（`lyra-2`），取记录、目录、会话库三处都没有的号，不复用。
- 消息视图里能置顶，置顶的在前，其余按最近消息排；书房看板娘不加“设为看板娘”，仍按现有规则。
- 界面不出静态稿，照 Profile 页的新建与删除做法，做完截图给开发者看。

合同：改 [`bots/bots.md`](../../../../../docs/specs/bots/bots.md)、[`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md)、[`bots/view.md`](../../../../../docs/specs/bots/view.md)、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 53、54、57，[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 的已知限制，[`bots/schedule.md`](../../../../../docs/specs/bots/schedule.md)（planned，只补一句）；先写成 planned，再实现。已接受的提案第三节把“新建与删除 bot”放在“多 bot”路线里（`neurobot.md` 第 288 行）、第四节第 4 小节写第一版没有新建删除（第 114 行）：只在提案末尾追加决策记录，正文不改。

约束：不写兼容迁移进业务代码（t27、开发者 2026-12-01）。bot 记录格式不改版本；置顶另存一条新记录（见“次序与置顶”），不需要迁移。写法参照 t21 的计划。

## 技术选型

无新的通用问题。名字规则沿用 `normalizeBotName`（`shared/contracts.ts`）；确认框用 nb-ui 的 `AlertDialog`（同 Profile 页的删除，`agent/web/components/ProfileSettingsPage.vue:204`）；新建对话框照 `NewProfileDialog.vue` 的模式写；右键菜单用 nb-ui 的 `ContextMenu`，触发与焦点归还照 `models/web/components/ProviderRail.vue:62-100`（右键、`ContextMenu` 键、Shift+F10 打开，Esc、Tab 关闭时焦点回到那一行）。列表重排的过渡用 Vue 的 `TransitionGroup` 移动类。不加依赖。

## 关键设计

### 次序与置顶

**现状（文件:行）**：

- `nbook.bots` 服务端 `list()` 按记录次序交出（`backend/bots.ts:83-84`），记录新加的追加在末尾（`backend/store.ts:64-65`），所以现在的次序是建的先后。
- 浏览器入口的联系人是 `list()` 的逐项映射，不排序（`bots/web/store.ts:61-75`、`bots/web/plugin.ts:60-71`）。
- 消息视图按提供者表逐段取 `provider.contacts`，段内照原次序（`agent/web/messages-model.ts:76-89`）；nb-agent-ui 的列表与侧轨不排序（`AgentMessagesList.md:66`“联系人按宿主给的顺序”；`AgentMessagesSegment.vue:60`）。侧轨 bot 一组放不下时末位并成“+N”（`AgentMessagesSegment.md:16、19`）。
- 书房看板娘取“按提供者表的次序，第一个有联系人的归属插件的第一个联系人”（`agent/web/components/DeskCompanion.vue:53-60`，conversation.md 输出 54）；状态栏“N 条新消息”点进去取第一个有未读的联系人（`agent/web/plugin.ts:494-500`）。
- “Bot”页左列直接用页面模型的列表次序（`bots/web/settings-page.ts:159-175`，选中的不在了回到第一个）。
- `last` 是最后一条计数消息（主对话里 bot 的最终回复，`backend/unread.ts:38`）的摘要与时间；没有持有、补数还没完成时为 null（bots.md 输出 7）。

**谁算次序：`nbook.agent` 的消息视图，规则放在 `agent/shared/contracts.ts`。** 归属插件的 `contacts` 仍按插件自己的次序交出（`nbook.bots` 是建的先后，不变）；消息视图 bot 一页与侧轨 bot 一组按“显示次序”重排；“Bot”页左列用同一个函数排。理由：

- 提供者的次序不变，看板娘的现有规则（第一个联系人）照字面成立，仍是最早建的、还在的 bot（见下面“看板娘”），不必给 `SessionOwnerProvider` 另加“代表谁”。
- 次序是消息视图的显示规则，写在它的 Spec（conversation.md 输出 53）里；nb-agent-ui 照旧“不排序”，不把置顶的概念放进排序逻辑。
- “Bot”页在 `nbook.bots` 里，跨插件的运行时导入只能指向对方的 `shared/contracts.ts`（`src/architecture.test.ts:3、86、154`），`bots/web/plugin.ts:14` 已经从那里导入；所以函数放 `agent/shared/contracts.ts`，两处同一份。

函数 `orderContacts<T extends {pinnedAt: number | null; last: {at: number} | null}>(items: readonly T[]): T[]`：

1. 置顶的（`pinnedAt` 不为 null）在前，之间按 `pinnedAt` 从晚到早（后置顶的在上）；
2. 其余有 `last` 的按 `last.at` 从晚到早；
3. 没有 `last` 的在最后；
4. 以上相等时保持传入的次序（稳定排序），所以没有消息的按建的先后。

**置顶之间按置顶的先后（推荐）**，不按最近消息。理由：开发者最初说“能指定”，置顶是用户指定位置的手段；按置顶时间排时置顶的几个位置不随消息跳动，侧轨上它们的头像位置固定，想调到最上面就取消再置顶。按最近消息排时置顶的几个也会跳，用户就没有办法固定次序。

**置顶存在哪：`nbook.bots` 插件存储里一条新记录 `bots-pinned`**（应用级 `scope: "user"`、`locality: "shared"`，同 `bots-seen` 的写法，`backend/unread.ts:29`）：格式版本 1，`{pinned: Record<bot id, 置顶时刻（毫秒）>}`，键用 `BOT_ID_PATTERN`。不放进 bot 记录：记录的 schema 是 `additionalProperties: false`、版本 1（`backend/store.ts:15-24`），加字段要升版本并迁移旧记录，违背“不写迁移进业务代码”；新记录不在时就是没有置顶，旧版本应用不认识这个键、不读它，所以不需要迁移，也不用兼容代码。不放在 `nbook.agent`：“Bot”页要读同一份，跨插件读别人的存储没有通道；置顶属于“这个 bot”，跟着 bot 的建删走。

**服务端（`backend/pinned.ts` 新文件，`PinnedBots`）**：

- 启动时后台任务读完 bot 记录后读这条记录；读不懂（损坏、版本不认识）当成没有置顶、写诊断 `bots.pinned-unreadable`，下一次写入重写它（同 `bots-seen`，main-conversation.md 输出 7）。打不开写 `bots.pinned-failed`，同样当成没有置顶。
- 记录里有、bot 记录里没有的 id 读时忽略，不清理（删除时已删；删除那一步失败留下的不影响，id 不复用）。
- 远程方法 `setPinned({botId, pinned})` → `{pinnedAt: number | null}`：`pinned` 为真且已置顶时不动、交回原时刻（再置顶不挪位置，想挪到最上面先取消）；为假且没置顶时不动。时刻取服务端的 `clock`（`backend/plugin.ts:70`）。失败码 `unknown-bot`、`storage-failed`（详情 `{detail}`）。写经存储的条件保存，排进建与删的写入链（见下面“并发与停止”），所以置顶不会在删除之后又写回一条。交回时 `list()` 已是新值、`botsChanged` 已推出。
- `BotItem` 加必有的 `pinnedAt: number | null`。

**几个窗口怎样同步**：服务端一份，`botsChanged` 推整张列表（`backend/plugin.ts:164`），每个窗口的消息视图、“Bot”页都从推来的 `pinnedAt` 与 `last` 重算次序；两个窗口拿到的数据相同，次序相同。页面不做先改后核的乐观更新：菜单项按此刻的 `pinnedAt` 写“置顶”或“取消置顶”，选了之后等推送换次序。

**合同（`agent/shared/contracts.ts`）**：`OwnerContact` 加必有的 `pinnedAt: number | null`；`SessionOwnerProvider` 加 `setPinned(id, pinned): Promise<{ok: true} | {ok: false; code: string}>`。这个接口不在插件 SDK 的公开面里（`src/sdk/surface.test.ts:94` 的 `./agent` 只有 `points.ts`），只有 `nbook.bots` 实现，所以直接加必有成员。`gatedProvider`（`agent/web/owner-providers.ts:11-28`）转发它，提供者停了交回 `provider-stopped`。`nbook.bots` 的 `createOwnerProvider` 把 `pinnedAt` 映射进联系人、`setPinned` 调远程。

**消息视图（`agent/web/messages-model.ts`）**：`sections` 每段的联系人经 `orderContacts` 排；`MessagesContact`（nb-agent-ui）加 `pinned: boolean`。加 `pinContact(key, pinned)`：找到段与联系人后调 `provider.setPinned`，失败时发 warning 通知“没有置顶：<原因>”或“没有取消置顶：<原因>”（`notificationsKey`，`agent/web/plugin.ts:211` 已经取到）。状态栏“N 条新消息”点进去改按显示次序找第一个有未读的（`plugin.ts:494-500` 用同一个排好的列表），让“第一个”与用户看到的一致。

**入口（nb-agent-ui）**：

- `AgentMessagesList` 的联系人行与 `AgentMessagesSegment` 侧轨 bot 一组的头像：右键、`ContextMenu` 键、Shift+F10 打开 nb-ui `ContextMenu`，一项“置顶”或“取消置顶”（`i-lucide-pin` / `i-lucide-pin-off`）；发新事件 `pin-contact: [key, pinned]`。Esc、Tab 关闭时焦点回到那一行或那个头像。搜索中的行同样可以置顶。
- 置顶的行在时间前面画一个淡色的小图钉，读屏名加“已置顶”；侧轨头像不画标记（位置不够）。
- 次序变化时行与头像用 `TransitionGroup` 移动过渡，减少动效时直接换。
- 组件文档 `AgentMessagesList.md`、`AgentMessagesSegment.md` 的“不支持”里“不排序”保留，另写菜单、事件与标记。

**“Bot”页（`bots/web/`）**：页面模型的 `bots` 经 `orderContacts` 排，左列照这个次序；“选中的不在了回到第一个”就是显示次序的第一个。`BotRail` 照 `ProviderRail` 加右键菜单：“置顶”或“取消置顶”、分隔线、“删除 bot…”（只剩一个时停用，`title` 写“至少留一个 bot”），删除项打开详情底部同一个确认框。失败经可选的通知（`bots/web/plugin.ts:162-165` 已取）写原因。

**看板娘**：规则不改，提供者的 `contacts` 仍按记录次序，所以“第一个有联系人的归属插件的第一个联系人”仍是最早建的、还在的 bot（记录追加在末尾，`backend/store.ts:64-65`）；不随置顶与最近消息变。Spec 输出 54 加半句：这里的次序是归属插件给的次序，不是消息视图的显示次序。例外是启动恢复补登记的目录（bots.md 输出 5）追加在末尾，它的 `createdAt` 可能更早；“最早建的”指记录里的先后，不按 `createdAt` 重排（推断这种情况只在改名后没写下记录时出现，量极小）。

**已知限制**：

- 启动时持有与补数完成之前 `last` 为 null，列表先按建的先后，补完之后重排一次。
- 用户发的话不改次序：`last` 只认 bot 的最终回复（`backend/unread.ts:38`），她回了才往上挪。

### `packages/neuro-book/src/plugins/bots/shared/contracts.ts`

- `botsContract` 升到 6（加方法、`BotItem` 加必有字段；通道按版本整数比对，旧窗口得 `version-changed`，同 `projects` 加方法时升版的做法，`runtime/projects.md:118`）。版本号在第一片升，后面几片在同一个未合入的分支里往版本 6 上加方法：
  - `presets()` → `[{id, name, plugin}]`：此刻可用的预设，按插件 id、预设 id 排序。`effect: "read"`。不推事件：对话框每次打开时取一次。
  - `create({preset, name})` → `{botId}`：`name` 同 `rename` 的输入上限 1000。失败码 `unknown-preset`、`invalid-name`（同 `rename` 的详情）、`storage-failed`、`create-failed`（详情 `{detail}`）。交回时 `list()` 已有它、`botsChanged` 已推出。
  - `remove({botId})` → `{}`：失败码 `unknown-bot`、`last-bot`、`storage-failed`、`remove-failed`（详情 `{detail}`）。交回时 `list()` 已没有它、`botsChanged` 已推出。
  - `setPinned`、`BotItem.pinnedAt`：见上一节。
- 预设选项带头像：加只读路由 `GET /api/nbook.bots/preset-avatar/<preset id>`，安全头与类型判定复用头像路由（`backend/avatar.ts`）。
- `DEFAULT_BOT` 仍只用于首次启动（bots.md 输出 4 不变）。

### `packages/neuro-book/src/plugins/bots/backend/`

**bot id 的分配（`create.ts` 新函数 `allocateBotId`）**：服务端生成，不让用户填。取预设 id 最后一段（`nbook.bots.lyra` → `lyra`），只留 `[a-z0-9-]`、截到 36 个字符，空了用 `bot`；依次试 `<基名>`、`<基名>-2`、`<基名>-3`…，取第一个同时满足三条的：记录里没有；`<状态根>/user/bots/` 下没有同名项（含文件）；`agentKey.header("bot-<id>")` 得 `session-not-found`（别的码，包括 `log-corrupt`，都算占用）。理由：删除保留主对话日志，新 bot 沿用旧 id 会经 `ensureMain` 第 2 步认领旧主对话（`main-conversation.md` 输出 1：`owner` 只比 `{plugin, id}`）。按“三处都空”判，不另存用过的 id。

**建（`bots.ts` 的 `BotService.create`）**：

- 排进写入链；等 `#loaded`（同 `rename`）；记录读不到（`#unreadable`）得 `storage-failed`。
- 名字按 `normalizeBotName` 核对，允许与已有 bot 重名（各处都按 id 认 bot）。
- 预设从 `PresetTable.get(preset)` 取，不在得 `unknown-preset`；`PresetTable` 加 `list()` 交出可用表给 `presets()`。
- 复用现有 `createBot(files, preset, botId, now)`（暂存、凭据、改名、写记录、读回），只把记录的 `name` 换成用户给的（`createBot` 加可选的 `name` 参数，凭据里的记录随之）。中途被杀的恢复沿用 bots.md 输出 5 第二段，不另写。
- 建好后：算头像版本、更新 `#bots`、`changed()`、`#recordsChanged()`（`bots://` 根出现新挂载点）；`bots-seen` 里同 id 的旧项删掉（`UnreadTracker` 加 `forget(botId)`）。主对话不在建时建：状态 `none`，等 `ensureMain`（“Bot”页显示它时就会调，bots.md 输出 17）。
- 新 bot 的 Profile 是预设的 `profile`；不可用时 bot 照样建出、主对话记 `unavailable`（main-conversation.md 输出 10），不在建时拦。

**删（`BotService.remove`）**：

1. 排进写入链，等 `#loaded`；不在得 `unknown-bot`；只剩它得 `last-bot`。
2. 在这个 bot 的头像写入队里占一个位（`AvatarWrites.reserve`），等它前面的写入做完。
3. 主对话：在 `MainConversations` 这个 bot 的链上排一步 `retire(bot)`：封住这个 bot（之后的 `ensure`、`recheck` 直接得 `unknown-bot`、不排重试）；主对话在跑或等你处理时先 `agentKey.session(id).abort({commandId: "bot-remove-<id>-<随机>"})`（做法同 `agent/backend/task-rows.ts:189`），失败只写诊断 `bots.remove-abort-failed`、照常往下；再放掉持有、退订帧，清掉状态。`UnreadTracker.untrack` 后 `forget`。
4. 在 bot 目录里把 `.created.json` 改名成 `.removed.json`（同一目录里的原子改名；没有凭据的旧目录直接写一份 `.removed.json`）。这是“正在删”的标记，防下一步之后被杀时启动恢复照凭据把它补登记回来（`create.ts` 的 `recoverBots` 认 `.created.json`）。
5. 从记录里删掉它（`BotStore.remove`，条件保存，同 `rename` 的写法，`unknown-outcome` 以重读为准）。
6. 从 `bots-pinned` 里删掉它；失败只写 `bots.remove-failed`（步骤 `pinned`），不让删除失败（留下的项读时忽略）。
7. 把 `<id>/` 改名成 `.removed-<id>-<时间戳>/`（以 `.` 开头，`recoverBots` 跳过；`bots://` 不挂；头像路由不认）。
8. 更新 `#bots`、`#avatars`，`changed()`、`#recordsChanged()`，交回。

启动恢复（`recoverBots` 增两条）：`<id>/` 里有 `.removed.json`、记录里没有它 → 照第 7 步改名；记录里还有它 → 照第 5–7 步做完。任何一步之后被杀，下次启动都是“已删除”，不复活、不留半个。

主对话日志（`agent/sessions/bot-<id>/`）、它派的子会话都不动：`nbook.agent` 没有删除会话（`agent/sessions.md:127`），有归属的会话也不能归档（输出 26）。它们不在会话列表里（输出 25），界面上看不到；按 id 规则不会被新 bot 认领。

**并发与停止**：

- 建、删、置顶排成服务级的一条写入链（`BotService` 里一个 Promise 链）：两个窗口同时建不会撞同一个 id，建与删不交错，置顶不会落在删除之后。改名仍走存储的条件保存、不进这条链：删除之后到的改名在 `store.rename` 里得 `unknown-bot`（现有 `BotMissing` 分支）。
- `ensureMain` 在删除之后得 `unknown-bot`；删除之前已经排在这个 bot 链上的照常做完，`retire` 排在它后面，所以不会删除后又持有。
- 删除与头像写入：第 2 步占位，之前排着的写入做完再删；之后到的写入在 `known(botId)` 处得 404 `unknown-bot`。
- 停止：停止信号之后到的 `create`、`remove`、`setPinned` 照通道规则得 `unavailable`；已经开始的做完当前这一步就停（同 bots.md“时序与寿命”对建 bot 的规则），没做完的由下次启动的恢复收尾。
- 后台任务的首次建 bot 与 `create` 不会并发：`create` 等 `#loaded`。

**诊断**：`bots.remove-abort-failed`、`bots.remove-failed`（第 4–7 步出错，带 bot id 与步骤）、`bots.removed-recovered`（info，启动时做完了上次的删除）、`bots.pinned-unreadable`、`bots.pinned-failed`。

### `packages/neuro-book/src/plugins/bots/web/`

- `store.ts`（联系人）不变：联系人就是 `list()` 的映射，新建、删除、置顶经 `botsChanged` 自动跟上；次序仍是记录次序（见“次序与置顶”）。
- `settings-page.ts`（页面模型）：`bots` 经 `orderContacts` 排；加 `presets()`、`create(preset, name)`、`remove(botId)`、`setPinned(botId, pinned)`；建成后选中新 bot；删成后选中显示次序的第一个、焦点到它（同 Profile 页 profile-settings.md 输出 23）；被别的窗口删掉时已有的“选中的不在了回到第一个”（bots.md 输出 14）照用。
- `BotRail.vue`：底部加“新建 bot”按钮，同 `ProfileRail.vue:79`（不进左栏的方向键序列）；窄版下拉旁加同一个按钮，同 Profile 页输出 1；右键菜单见“次序与置顶”。`BotRail.md` 里“也没有‘新建’”一句改掉。
- 新组件 `NewBotDialog.vue`（加同名 `.md` 与 Lab 场景）：预设列表（单选，头像加名字加来源插件）与名字框；默认选中第一个预设；选预设时名字框预填预设名（用户改过就不再覆盖）；“新建”在名字不合规则时停用并原位写原因；失败码按 `failure-text.ts` 写原因。
- 删除入口：详情底部一行“删除 bot”（危险样式按钮），点了开 `AlertDialog`，标题“删除 <名字>？”，说明“她的对话与记忆会从 NeuroBook 里移除，界面上不能恢复。如果她正在回复或在等你批准，会先停下。”（后半句总是写：设置窗口不订阅这个 bot 的运行状态，按需显示要多一份订阅）。只剩一个 bot 时按钮停用、悬停写“至少留一个 bot”。删除进行中按钮标 `aria-busy`，失败写在身份组的失败原因一行（“没有删除：<原因>”）。

### `packages/neuro-book/src/plugins/agent/`：消息视图与书房

- 次序、置顶的模型与通知、状态栏的“第一个有未读”：见“次序与置顶”。
- 消息视图选中的联系人被删除（联系人列表里不再有它、聊天区开着它的主对话）：退订、回到“选一个 bot 开始聊天”（locale 已有 `pickBot`）。现有 Spec 只写了书房面板“联系人消失时关面板”（conversation.md 输出 54），消息视图没写；实施时先在 `web/messages-model.ts` 与 `session-host.ts` 核对现状（推断：没有专门处理），按 Spec 补。
- 书房看板娘：规则不改（见“次序与置顶”的“看板娘”）。删掉它代表的那个时换成下一个；面板开着时按已有的“联系人消失时关面板”关上。

## Spec 与文档改动

新增与改动的条目都标 planned。

- `bots/bots.md`：
  - “不承诺”第 18、23 行的“不新建、删除 bot”改写成“缺省 bot 的 id 在首次启动时固定为 `lyra`；之后新建的由服务端分配”；术语加“删除标记”“置顶”。
  - 输出 7：版本 6 一句；项多了 `pinnedAt`；方法表加 `presets`、`create`、`remove`、`setPinned`。
  - 新增输出 20 `presets()` 与预设头像路由；21 `create`、名字、失败码；22 bot id 的分配；23 删除的步骤、`last-bot`、先停下在跑的一轮、启动恢复；24 置顶（`setPinned`、`bots-pinned` 记录与读不懂时的处理）；25 建、删、置顶的写入链与停止；26 “Bot”页的新建按钮与对话框、删除按钮与确认框、左列按显示次序与右键菜单。
  - 状态表加“已建 → 已删除”；失败表加 `unknown-preset`、`create-failed`（远程码，区别于诊断 `bots.create-failed`）、`remove-failed`、`last-bot` 与五个诊断；“副作用与数据”加 `.removed-<id>-<时间戳>/` 与 `bots-pinned`；“边界与兼容”的版本号改 6。
  - 验收加 5（建、删、中途被杀后重启）、6（e2e：页面上建、删，最后一个不能删）、7（e2e：“Bot”页右键置顶，左列与消息视图的次序跟着变）。
- `bots/main-conversation.md`：“不承诺”加“删除 bot 不删主对话的日志”；输出 1 加“bot 删除后 `ensureMain` 得 `unknown-bot`”；“时序与寿命”加删除与在途 `ensureMain` 的先后、删除时先停下在跑的一轮。
- `bots/view.md`：“不承诺”第 18 行“第一版只有一个 bot”删掉；输出 2 加 `pinnedAt`、写明联系人按建的先后交出（显示次序由消息视图排）；输出 6 后加“新建、删除、置顶跟着变”；新增输出 8（`setPinned` 的实现与失败交回）；验收加 7（两个窗口：一处置顶，另一处消息视图的次序随即变）。
- `agent/conversation.md`：
  - 输出 53：`OwnerContact` 加 `pinnedAt`，`SessionOwnerProvider` 加 `setPinned`；加“显示次序”一段（规则同 `orderContacts`）与置顶入口（右键、键盘、失败通知）；加“选中的联系人从列表里消失时”；状态栏的“第一个有未读的联系人”按显示次序。
  - 输出 54：“代表谁”加半句：按归属插件给的次序，不是显示次序。
  - 输出 57：“收着”的 bot 一组、“展开”的 bot 列表写按显示次序。
  - 验收加 17（两个 bot：置顶的在前；另一个收到回复后排到没置顶的最前；侧轨同序）。
- `bots/memory.md`：已知限制加一句：`.removed-*` 目录在 `user://bots/` 下看得到（到 t27 搬出 `user://` 为止）。
- `bots/schedule.md`（planned）：输出 13 的“bot 没了”补“bot 被删除”的例子，不改规则。
- `docs/proposals/neurobot.md`：末尾决策记录追加一行（开发者 2026-12-02 要新建 bot，以及决定 1–8）。
- nb-agent-ui 组件文档 `AgentMessagesList.md`、`AgentMessagesSegment.md`，bots 的 `BotRail.md`、新 `NewBotDialog.md`：随组件改。
- Work README 的决定与 Task 表、t27 README（`.removed-*` 随 bot 目录一起搬）：主会话在 master 上写。

## 切片

| 片 | 内容 | 关键设计 | 自跑验证（在 `packages/neuro-book` 下） |
|---|---|---|---|
| S1 | 合同升 6；`PresetTable.list`、`presets()`、预设头像路由；id 分配；`create`；写入链 | bots shared、backend 建 | `bun test src/plugins/bots`；`bun run typecheck` |
| S2 | `remove`：退役主对话（先停下）、删除标记、记录、改名、启动恢复、`last-bot`、停止 | backend 删 | 同上 |
| S3 | 置顶服务端：`bots-pinned`、`setPinned`、`pinnedAt`；`orderContacts`；`OwnerContact`、`SessionOwnerProvider`、`gatedProvider`、`createOwnerProvider`；消息模型排序与 `pinContact`；状态栏取第一个有未读 | 次序与置顶（服务端与合同） | `bun test src/plugins/bots src/plugins/agent/shared`；`bun run test:vitest src/plugins/agent/web`；`bun run typecheck` |
| S4 | nb-agent-ui：列表与侧轨的右键菜单、`pin-contact`、图钉、重排过渡；Lab 场景 | 次序与置顶（入口） | nb-agent-ui 的 dom 测试；`e2e/lab-agent-ui.e2e` |
| S5 | “Bot”页：页面模型（建、删、置顶、排序）、`BotRail` 的新建按钮与右键菜单、`NewBotDialog`、删除按钮与确认框、Lab 场景与 `.md` | bots web | `bun run test:vitest src/plugins/bots`；`e2e/lab-scenes.e2e` |
| S6 | 消息视图选中的联系人消失；看板娘的次序核对用例 | agent web | `bun run test:vitest src/plugins/agent/web`；`e2e/bots-chat.e2e` |
| S7 | e2e：bots 验收 6、7，view 验收 7，conversation 验收 17 | e2e | 见“验证” |

每片一个提交。S3 依赖 S1 的写入链；S4 与 S1–S3 无代码依赖，可以并行。收口 `bun run test:affected --since master`（根目录）；S3 碰了 `agent/shared/contracts.ts`，当片跑 `src/architecture.test.ts`。

## 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| bots 输出 20、21 | `bots.test.ts`（真实内核与 `nbook.agent`，远程调用）；`backend/service.test.ts` |
| bots 输出 22 | `bots.test.ts`：预先放一个 `bot-lyra-2` 的会话与一个 `lyra-3/` 目录，建两次得 `lyra-4`、`lyra-5`；删掉 `lyra-4` 再建不得 `lyra-4` |
| bots 输出 23 | `bots.test.ts`：删后 `list()` 没有、目录改名、`bots://` 挂载点 `not-found`、会话日志字节不变、重启不复活、只剩一个得 `last-bot`；在跑时删除先停下（真实会话，假模型挂住一轮）；`backend/service.test.ts`：第 4、5 步之后各造一次“进程被杀”（真实文件与存储，在步骤之间抛出），重启后都是已删除 |
| bots 输出 24 | `bots.test.ts`：置顶、取消、重复置顶不改时刻、删除后得 `unknown-bot`、重启后还在、记录读不懂时当没有并重写 |
| bots 输出 25 | `backend/service.test.ts`：两个并发 `create` 得不同 id；删除与在途 `ensureMain`、头像写入、置顶的先后；停止后得 `unavailable` |
| bots 输出 26、验收 6、7 | `web/settings-page.test.ts`、`web/bot-settings-page.dom.test.ts`；Lab 场景；`e2e/bot-settings.e2e.ts` |
| main-conversation 删除后 `ensureMain` 得 `unknown-bot` | `backend/main.test.ts` |
| conversation 输出 53 显示次序 | `agent/shared` 的 `orderContacts` 单测（置顶先后、`last` 为 null、相等时稳定）；`agent/web/messages-model.test.ts` |
| conversation 输出 53 置顶入口与失败通知 | nb-agent-ui `AgentMessagesList`、`AgentMessagesSegment` 的 dom 测试；`messages-model.test.ts` |
| conversation 输出 53 联系人消失 | `agent/web/messages-model.test.ts` |
| conversation 输出 54 看板娘按提供者次序 | `DeskCompanion` 的 dom 测试：第二个联系人置顶且有更新的 `last`，看板娘仍代表第一个 |
| conversation 验收 17、view 验收 7 | `e2e/bots-chat.e2e.ts` |

## 验证

- 合入前一次：`e2e/bot-settings.e2e`、`e2e/bots-chat.e2e`、`e2e/settings.e2e`、`e2e/lab-scenes.e2e`、`e2e/lab-agent-ui.e2e`、`e2e/agent-messages-rail.e2e`、`e2e/agent-messages-float.e2e`（侧轨在浮动窗里），共 7 个。开工前在起点上各跑一遍记基线。
- 实施中只重跑改动覆盖到的文件与失败项。
- 多个 bot 进了 e2e 后，先搜按文字“星璃”与 `nbook.bots/lyra` 定位的地方：新建的 bot 也叫“星璃”，按文字定位会不唯一。
- 交付前在开发服务上点一遍：建一个、在消息视图里和她说一句（看她排到上面）、置顶另一个、删掉新建的、重启服务端确认不复活；截图用亮色，给开发者看“Bot”页、新建对话框、删除确认框、消息视图的列表与侧轨。
- 未验证边界：Windows 上目录改名遇到占用（编辑器开着 `bots://<id>/persona.md`）会失败，只能靠 `remove-failed` 的错误路径单测，没有真实 Windows 验证。

## 测试分工

本 Task 中等，e2e 由主会话写；要派子代理时用下列属性（沿用已有的 `data-messages-contact`、`data-strip-contact`、`data-bot-rail-item`，新加的如下）：

| 属性 | 在哪 | 可观察状态 |
|---|---|---|
| `data-bot-create` | 左列底部与窄版的“新建 bot” | 停用时 `disabled` |
| `data-new-bot-dialog` | 新建对话框根 | 打开即存在 |
| `data-new-bot-preset="<preset id>"` | 每个预设选项 | 选中 `aria-checked="true"` |
| `data-new-bot-name` | 名字框 | 值 |
| `data-new-bot-error` | 对话框里的原因 | 文字 |
| `data-bot-remove` | 详情底部的删除按钮 | 停用时 `aria-disabled`；进行中 `aria-busy` |
| `data-bot-remove-dialog` | 删除确认框 | 打开即存在 |
| `data-contact-pinned` | 联系人行、侧轨头像、“Bot”页左列的项 | 置顶时存在 |
| `data-contact-menu-pin` | 右键菜单里的“置顶”或“取消置顶” | 文字 |

次序按这几处元素在 DOM 里的先后断言。

## 不做与风险

- 不做：恢复已删除的 bot（数据在 `.removed-*` 里，以后可加）；删除会话的能力（`nbook.agent`）；改已建 bot 的 Profile（main-conversation.md 不承诺）；拖动排序；“设为看板娘”；会话一页的置顶；按 bot 动态声明视图、bot 之间的对话（提案第三节）。
- **`.removed-*` 只增不减**：每删一个留一份目录与一份会话日志，没有清理入口；量小，记为已知限制。
- **编辑器里开着被删 bot 的人设**：挂载点没了，保存得 `not-found`；不做特殊提示（推断现有编辑器会报保存失败，实施时核一次）。
- **t27 搬迁**：bot 目录搬出 `user://` 时要连 `.removed-*` 一起搬，记进 t27。`bots-pinned` 在插件存储里，不在搬迁范围。
- **t10 日程**：还没实现；按 schedule.md 输出 13，目标 bot 被删后到点时 `ensureMain` 得 `unknown-bot`，条目暂停为“目标没了”；id 不复用保证它不会发进新 bot。
- **改 `.created.json` 的含义**：恢复逻辑多认一种标记，`service.test.ts` 已有的“补写记录”用例要一起跑，防回退。
- **列表随消息跳动**：没置顶的 bot 收到回复就挪到前面，侧轨头像跟着换位；置顶是用户固定位置的办法。过渡要在开发服务上看一遍（e2e 关了动效）。

## 待定

无。
