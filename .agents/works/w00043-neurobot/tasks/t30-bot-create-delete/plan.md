# t30 实施计划：设置里新建与删除 bot（初稿）

## Context

开发者 2026-12-02 要“用户在设置界面新建 bot”。现状是第一版只有一个 bot：首次启动按缺省预设建出星璃（`lyra`），没有新建、删除的入口（[提案](../../../../../docs/proposals/neurobot.md)第 114 行；[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 第 18、23 行），但记录、目录、主对话 id、未读、`bots://` 挂载点、远程 `list()` 都已按多个 bot 设计（`backend/store.ts` 存数组、`mainSessionId(botId)`、`bots-seen` 按 bot id 存）。“Bot”页（t21）已有左列加详情的版式。

本计划把“新建”做成正式能力，并给出“删除”的推荐做法；删不删、数据怎样处理等会改产品结果的点写在待定问题里（主会话另交的 `questions.txt`，下文写“待定（见问题 N）”并给推荐）。

- 合同：改 [`bots/bots.md`](../../../../../docs/specs/bots/bots.md)（新增条目标 planned）、[`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md)、[`bots/view.md`](../../../../../docs/specs/bots/view.md)、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 53、54、[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 的已知限制、[`bots/schedule.md`](../../../../../docs/specs/bots/schedule.md)（planned，只补一句）。
- 已接受的提案第三节把“新建与删除 bot”放在“多 bot”路线里（`neurobot.md` 第 288 行）、第四节第 4 小节写第一版没有新建删除（第 114 行）：按规则只在提案末尾追加决策记录，正文不改。
- 约束：不写兼容迁移进业务代码（t27、开发者 2026-12-01）；本计划不改记录格式版本，旧版本应用读新记录照常（推荐方案下 `preset` 仍必填，见问题 4）。
- 写法参照 t21 的计划。

## 技术选型

无新的通用问题。名字规则沿用 `normalizeBotName`（`shared/contracts.ts`）；确认框用 nb-ui 的 `AlertDialog`（同 Profile 页的删除，`agent/web/components/ProfileSettingsPage.vue:204`）；新建对话框照 `NewProfileDialog.vue` 的模式写。不加依赖。

## 关键设计

### `packages/neuro-book/src/plugins/bots/shared/contracts.ts`

- `botsContract` 升到 6（加方法；通道按版本整数比对，旧窗口得 `version-changed`，同 `projects` 加方法时升版的做法，`runtime/projects.md:118`）：
  - `presets()` → `[{id, name, plugin}]`：此刻可用的预设，按插件 id、预设 id 排序。`effect: "read"`。不推事件：对话框每次打开时取一次（预设随插件装卸变，次数很少）。
  - `create({preset, name})` → `{botId}`：`name` 同 `rename` 的输入上限 1000。失败码 `unknown-preset`（不在可用表里）、`invalid-name`（同 `rename` 的详情）、`storage-failed`、`create-failed`（详情 `{detail}`）。交回时 `list()` 已有它、`botsChanged` 已推出。
  - `remove({botId})` → `{}`：失败码 `unknown-bot`、`last-bot`（若问题 3 选“不能删最后一个”）、`storage-failed`、`remove-failed`（详情 `{detail}`）。交回时 `list()` 已没有它、`botsChanged` 已推出。
- 预设头像在对话框里要不要画见问题 8；要画就加只读路由 `GET /api/nbook.bots/preset-avatar/<preset id>`，安全头与类型判定复用头像路由（`backend/avatar.ts`）。
- `DEFAULT_BOT` 仍只用于首次启动（bots.md 输出 4 不变）。

### `packages/neuro-book/src/plugins/bots/backend/`

**bot id 的分配（`create.ts` 新函数 `allocateBotId`）**：待定（见问题 6），推荐由服务端生成、不让用户填：取预设 id 最后一段（`nbook.bots.lyra` → `lyra`），只留 `[a-z0-9-]`、截到 36 个字符，空了用 `bot`；依次试 `<基名>`、`<基名>-2`、`<基名>-3`…，取第一个同时满足三条的：记录里没有；`<状态根>/user/bots/` 下没有同名项（含文件）；`agentKey.header("bot-<id>")` 得 `session-not-found`（别的码，包括 `log-corrupt`，都算占用）。理由：删除推荐保留主对话日志（问题 2），新 bot 若沿用旧 id 会经 `ensureMain` 第 2 步认领旧主对话（`main-conversation.md` 输出 1：`owner` 只比 `{plugin, id}`）。按“三处都空”判，不需要另存墓碑表。

**建（`bots.ts` 的 `BotService.create`）**：
- 等 `#loaded`（同 `rename`）；记录读不到（`#unreadable`）得 `storage-failed`。
- 名字按 `normalizeBotName` 核对（问题 5 定是否允许重名；推荐允许）。
- 预设从 `PresetTable.get(preset)` 取，不在得 `unknown-preset`；`PresetTable` 加 `list()` 交出可用表给 `presets()`。
- 复用现有 `createBot(files, preset, botId, now)`（暂存、凭据、改名、写记录、读回），只把记录的 `name` 换成用户给的名字（`createBot` 加可选的 `name` 参数，凭据里的记录随之）。所以中途被杀的恢复沿用 bots.md 输出 5 第二段，不另写。
- 建好后：算这个 bot 的头像版本、更新 `#bots`、`changed()`、`#recordsChanged()`（`bots://` 根跟着出现新挂载点）；`bots-seen` 里同 id 的旧项删掉（`UnreadTracker` 加 `forget(botId)`）。主对话不在建时建：状态 `none`，等 `ensureMain`（“Bot”页显示它时就会调，bots.md 输出 17）。
- 新 bot 的 Profile 是预设的 `profile`；不可用时 bot 照样建出、主对话记 `unavailable`（main-conversation.md 输出 10），不在建时拦。

**删（`BotService.remove`）**：数据处理待定（见问题 2），下面是推荐的“移出、保留”做法：
1. 排进记录写入链（见下面“并发”），等 `#loaded`；不在得 `unknown-bot`。若问题 3 选不能删最后一个，此时只剩它得 `last-bot`。
2. 在这个 bot 的头像写入队里占一个位（`AvatarWrites.reserve`），等它前面的写入做完。
3. 主对话：在 `MainConversations` 这个 bot 的链上排一步 `retire(bot)`：封住这个 bot（之后的 `ensure`、`recheck` 直接得 `unknown-bot`、不排重试），主对话在跑或等你处理时先 `agentKey.session(id).abort({commandId: "bot-remove-<id>-<随机>"})`（待定，见问题 9；做法同 `agent/backend/task-rows.ts:189`），失败只写诊断 `bots.remove-abort-failed`、照常往下；再放掉持有、退订帧，清掉状态。`UnreadTracker.untrack` 后 `forget`。
4. 在 bot 目录里把 `.created.json` 改名成 `.removed.json`（同一个目录里的原子改名；没有凭据的旧目录直接写一份 `.removed.json`）。这是“正在删”的标记，防下一步之后被杀时启动恢复照凭据把它补登记回来（`create.ts` 的 `recoverBots` 认 `.created.json`）。
5. 从记录里删掉它（`BotStore.remove`，条件保存，同 `rename` 的写法，`unknown-outcome` 以重读为准）。
6. 把 `<id>/` 改名成 `.removed-<id>-<时间戳>/`（以 `.` 开头，`recoverBots` 跳过；`bots://` 不挂；头像路由不认）。
7. 更新 `#bots`、`#avatars`，`changed()`、`#recordsChanged()`，交回。

启动恢复（`recoverBots` 增两条）：`<id>/` 里有 `.removed.json`、记录里没有它 → 照第 6 步改名；记录里还有它 → 照第 5、6 步做完。所以任何一步之后被杀，下次启动都是“已删除”，不复活、不留半个。

主对话日志（`agent/sessions/bot-<id>/`）、它派的子会话都不动：`nbook.agent` 没有删除会话（`agent/sessions.md:127`），有归属的会话也不能归档（输出 26）。它们不在会话列表里（输出 25），所以界面上看不到；按问题 6 的 id 规则不会被新 bot 认领。

**并发与停止**：
- 建与删排成服务级的一条写入链（`BotService` 里一个 Promise 链）：两个窗口同时建不会撞同一个 id，建与删不交错。改名仍走存储的条件保存、不进这条链：删除之后到的改名在 `store.rename` 里得 `unknown-bot`（现有 `BotMissing` 分支）。
- `ensureMain` 在删除之后得 `unknown-bot`；在删除之前已经排在这个 bot 链上的照常做完，`retire` 排在它后面，所以不会出现删除后又持有。
- 删除与头像写入：第 2 步占位，之前排着的写入做完再删；之后到的写入在 `known(botId)` 处得 404 `unknown-bot`。
- 停止：停止信号之后到的 `create`、`remove` 照通道规则得 `unavailable`；已经开始的做完当前这一步就停（同 bots.md“时序与寿命”对建 bot 的规则），没做完的部分由下次启动的恢复收尾。
- 后台任务的首次建 bot 与 `create` 不会并发：`create` 等 `#loaded`。

**诊断**：`bots.remove-abort-failed`、`bots.remove-failed`（第 4–6 步出错，带 bot id 与步骤）、`bots.removed-recovered`（info，启动时做完了上次的删除）。

### `packages/neuro-book/src/plugins/bots/web/`

- `store.ts`（联系人）不变：联系人就是 `list()` 的映射，新建、删除经 `botsChanged` 自动跟上。次序沿用 `list()` 的记录次序（建的先后），待定（见问题 7）。
- `settings-page.ts`（页面模型）：加 `presets()`、`create(preset, name)`、`remove(botId)`；建成后选中新 bot；删成后选中第一个、焦点到它（同 Profile 页 profile-settings.md 输出 23）；被别的窗口删掉时已有的“选中的 bot 不在了回到第一个”（bots.md 输出 14）照用。
- `BotRail.vue`：底部加“新建 bot”按钮，同 `ProfileRail.vue:79`（不进左栏的方向键序列）；窄版下拉旁加同一个按钮，同 Profile 页输出 1。`BotRail.md` 里“也没有‘新建’”一句改掉。
- 新组件 `NewBotDialog.vue`（加同名 `.md` 与 Lab 场景）：预设列表（单选）与名字框；选预设时名字框预填预设名（用户改过就不再覆盖）；“新建”在名字不合规则时停用并原位写原因；失败码按 `failure-text.ts` 写原因。外观待定（见问题 8）。
- 删除入口：详情底部一行“删除 bot”（危险样式按钮），点了开 `AlertDialog`，标题“删除 <名字>？”，说明按问题 2 的结果写（推荐方案：“她的对话与记忆会从 NeuroBook 里移除，界面上不能恢复。”）。问题 3 选不能删最后一个时，只剩一个 bot 时按钮停用、悬停写原因。删除进行中按钮标 `aria-busy`，失败写在身份组的失败原因一行（“没有删除：<原因>”）。

### `packages/neuro-book/src/plugins/agent/`：消息视图与书房

- 消息视图选中的联系人被删除（联系人列表里不再有它、聊天区开着它的主对话）：退订、回到“选一个 bot 开始聊天”（locale 已有 `pickBot`）。现有 Spec 只写了书房面板“联系人消失时关面板”（conversation.md 第 167 行），消息视图没写；实施时先在 `web/messages-model.ts` 与 `session-host.ts` 核对现状（推断：没有专门处理），按 Spec 补。
- 书房看板娘“代表谁”（conversation.md 输出 54）规则不改：第一个归属插件的第一个联系人，即最早建的、还在的 bot。删掉它时代表换成下一个；面板开着时按已有的“联系人消失时关面板”关上。问题 7 选别的规则时这里另改。
- 状态栏“N 条新消息”与“打开第一个有未读的联系人”不用改：已是合计与按列表次序。

### 内置资源（问题 4 选“加空白预设”时）

- `builtin/blank/`：`persona.md`（人设模板：几行说明告诉用户在这里写性格与口吻）与一个通用头像；`descriptor.contributions` 加 `nbook.bots.blank`，名字“新 bot”（暂定，文案交开发者），Profile 同星璃 `nbook.bots.companion`。首次启动仍只建星璃。

## Spec 与文档改动

- `bots/bots.md`：“不承诺”删掉第 18 行与第 23 行的“不新建、删除 bot”，改写成“缺省 bot 的 id 在首次启动时固定为 `lyra`；之后新建的由服务端分配”；术语加“删除标记”；新增输出 20–2x（planned）：`presets()`、`create`、`remove` 与它们的失败、bot id 的分配规则、删除的步骤与启动恢复、建与删的并发与停止、“Bot”页的新建与删除；输出 7 加版本 6 一句；状态表“已建 → 已删除”；失败表加 `unknown-preset`、`create-failed`（远程码，区别于诊断 `bots.create-failed`）、`remove-failed`、`last-bot`（视问题 3）与三个诊断；“副作用与数据”加 `.removed-<id>-<时间戳>/`；验收加 5（建、删、中途被杀）与 6（e2e：页面上建、删）；“边界与兼容”的版本号改 6。
- `bots/main-conversation.md`：“不承诺”加“删除 bot 不删主对话的日志”；输出 1 加“bot 删除后 `ensureMain` 得 `unknown-bot`”；“时序与寿命”加删除与在途 `ensureMain` 的先后。
- `bots/view.md`：“不承诺”第 16 行“第一版只有一个 bot”删掉；输出 2 写明联系人按 `list()` 的次序；输出 6 后加“新建、删除跟着变”。
- `agent/conversation.md`：输出 53 加“选中的联系人从列表里消失时”一句；输出 54 视问题 7。
- `bots/memory.md`：已知限制加一句：`.removed-*` 目录在 `user://bots/` 下看得到（到 t27 搬出 `user://` 为止）。
- `bots/schedule.md`（planned）：输出 13 的“bot 没了”补“bot 被删除”的例子，不改规则。
- `docs/proposals/neurobot.md`：末尾决策记录追加一行（开发者 2026-12-02 要新建 bot，以及问题的答复）。
- Work README 的决定与 Task 表、t27 README（`.removed-*` 随 bot 目录一起搬）：主会话在 master 上写。

## 切片

| 片 | 内容 | 关键设计 | 自跑验证（在 `packages/neuro-book` 下） |
|---|---|---|---|
| S1 | 合同 v6；`PresetTable.list`；id 分配；`create`；空白预设（视问题 4） | shared、backend 建 | `bun test src/plugins/bots`；`bun run typecheck` |
| S2 | `remove`：退役主对话、删除标记、记录、改名、启动恢复、写入链与停止 | backend 删 | 同上 |
| S3 | 页面模型、`BotRail` 的新建按钮、`NewBotDialog`、删除按钮与确认框、Lab 场景与 `.md` | web | `bun run test:vitest src/plugins/bots`；`e2e/lab-scenes.e2e` |
| S4 | 消息视图选中的联系人消失；看板娘（视问题 7） | agent web | `bun run test:vitest src/plugins/agent/web`；`e2e/bots-chat.e2e` |
| S5 | `e2e/bot-settings.e2e.ts` 加验收 6 | e2e | 见“验证” |

每片一个提交。问题 2、3 未答时 S1、S3 的新建部分可以先开，S2 与删除界面等答复。收口 `bun run test:affected --since master`（根目录）。

## 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| bots 新输出：`presets()`、`create` 与失败码、名字 | `bots.test.ts`（真实内核与 `nbook.agent`，远程调用）；`backend/service.test.ts` |
| bots 新输出：id 分配（记录、目录、会话头三处占用） | `bots.test.ts`：预先放一个 `bot-lyra-2` 的会话与一个 `lyra-3/` 目录，建两次得 `lyra-4`、`lyra-5`；删掉 `lyra-4` 再建不得 `lyra-4` |
| bots 新输出：删除与启动恢复 | `bots.test.ts`：删后 `list()` 没有、目录改名、`bots://` 挂载点 `not-found`、会话日志字节不变、重启不复活；`backend/service.test.ts`：在第 4、5 步之后各造一次“进程被杀”（用真实文件与存储，在步骤之间抛出），重启后都是已删除 |
| bots 新输出：并发与停止 | `backend/service.test.ts`：两个并发 `create` 得不同 id；删除与在途 `ensureMain`、头像写入的先后；停止后得 `unavailable` |
| main-conversation 删除后 `ensureMain` 得 `unknown-bot` | `backend/main.test.ts` |
| bots 输出 14 的新建、删除界面 | `web/settings-page.test.ts`、`web/bot-settings-page.dom.test.ts`；Lab 场景 |
| conversation 输出 53 联系人消失 | `agent/web/messages-model.test.ts` |
| bots 验收 6、view 输出 2 次序 | `e2e/bot-settings.e2e.ts` |

## 验证

- 合入前一次：`e2e/bot-settings.e2e`、`e2e/bots-chat.e2e`、`e2e/settings.e2e`、`e2e/lab-scenes.e2e`、`e2e/agent-messages-rail.e2e`（多个联系人进头像列），共 5 个。开工前在起点上各跑一遍记基线。
- 实施中只重跑改动覆盖到的文件与失败项。
- 新加的总在的内置数据（空白预设）先搜 e2e 里按文字“星璃”“新 bot”定位的地方，免得撞名。
- 交付前在开发服务上点一遍：建一个、在消息视图里和她说一句、删掉、重启服务端确认不复活；截图用亮色。
- 未验证边界：Windows 上目录改名遇到占用（编辑器开着 `bots://<id>/persona.md`）会失败，只能靠 `remove-failed` 的错误路径单测，没有真实 Windows 验证。

## 测试分工

本 Task 中等，e2e 可由主会话写；要派子代理时用下列属性（沿用 t21 已有的，新加的如下）：

| 属性 | 在哪 | 可观察状态 |
|---|---|---|
| `data-bot-create` | 左列底部与窄版的“新建 bot” | 停用时 `disabled` |
| `data-new-bot-dialog` | 新建对话框根 | 打开即存在 |
| `data-new-bot-preset="<preset id>"` | 每个预设选项 | 选中 `aria-checked="true"` |
| `data-new-bot-name` | 名字框 | 值 |
| `data-new-bot-error` | 对话框里的原因 | 文字 |
| `data-bot-remove` | 详情底部的删除按钮 | 停用时 `aria-disabled`；进行中 `aria-busy` |
| `data-bot-remove-dialog` | 删除确认框 | 打开即存在 |

## 不做与风险

- 不做：恢复已删除的 bot（推荐方案下数据在 `.removed-*` 里，以后可加）；删除会话的能力（`nbook.agent`）；改已建 bot 的 Profile（main-conversation.md 不承诺）；按 bot 动态声明视图、bot 之间的对话（提案第三节）。
- **`.removed-*` 只增不减**：每删一个留一份目录与一份会话日志，没有清理入口；量小，记为已知限制。
- **编辑器里开着被删 bot 的人设**：挂载点没了，保存得 `not-found`；不做特殊提示（推断现有编辑器会报保存失败，实施时核一次）。
- **t27 搬迁**：bot 目录搬出 `user://` 时要连 `.removed-*` 一起搬，记进 t27。
- **t10 日程**：还没实现；按 schedule.md 输出 13，目标 bot 被删后到点时 `ensureMain` 得 `unknown-bot`，条目暂停为“目标没了”；id 不复用保证它不会发进新 bot。
- **改 `.created.json` 的含义**：恢复逻辑多认一种标记，`service.test.ts` 已有的“补写记录”用例要一起跑，防回退。
