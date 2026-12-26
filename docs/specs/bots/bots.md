---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: bots.bots
owners:
  - nbook.bots
---

# bot 与预设

## 目标与非目标

给 NeuroBook 一个常驻的 bot：它有名字、人设和自己的目录，和用户在一条主对话里长期聊下去（主对话见 [`main-conversation.md`](main-conversation.md)）。bot 按插件交出的预设建出来，建出来以后是用户数据。用户在设置窗口的“Bot”页改 bot 的名字、换头像、改主对话的审批模式、跳到 bot 岗位的 Profile，并从那里打开人设与记忆（输出 10–19）。用户还能在“Bot”页从可用的预设新建 bot、删除 bot（输出 20–23、26），并在消息视图里置顶 bot（输出 24）。

不承诺：

- 缺省 bot 的 id 在首次启动时固定为 `lyra`（输出 4）；之后新建的 bot 的 id 由服务端分配（输出 22），用户不能指定。新建只从可用的预设建，没有空白的 bot。
- 删除的 bot 在界面上不能恢复：墓碑里的文件与主对话的日志留在磁盘上，没有清理入口，每删一个多一份（已知限制）。
- 删除只停下主对话正在跑的这一轮：这一轮以 `async` 派出、还在跑的子代理与后台命令不随它停，照常跑完、照常要审批，要停去后台任务清单（[`agent/subagents.md`](../agent/subagents.md) 输出 16、[`agent/jobs.md`](../agent/jobs.md) 输出 7）；被删 bot 的子会话照旧能从任务清单打开、在里面发话（已知限制）。
- 头像在消息视图里怎样画（[`view.md`](view.md)）、人设与记忆怎样进提示词、`bots://` 方案与写授权（[`memory.md`](memory.md)）、日程，不在这里。
- 预设更新以后不覆盖已经建出来的 bot。
- 星璃岗位是给星璃的：配别的人设（第三方预设或用户把 `persona.md` 改成别的角色）时，提示词里的真典与星璃会与人设冲突，要别的人设的预设自带岗位 Profile。第三方预设绑写作助手当岗位时，人设与记忆经缺省布局一起进系统块（[`memory.md`](memory.md) 输出 5），没有星璃那样的摆法与自带人设（已知限制）。
- 不经本 Spec 的方法改了 bot 目录里的头像文件（例如在资源管理器里替换）时，`list()` 的头像版本到下一次启动才跟上，这之前消息视图可能还显示旧图（已知限制）。
- 换头像或恢复预设头像删旧用户头像的几个文件时，中途失败可能已删掉一部分（包括新旧扩展名相同时撤回后旧头像也不在），回执仍是 `write-failed`，`list()` 与 `botsChanged` 照磁盘上实际的文件（已知限制）。
- bot 目录里有名为 `avatar-user.*` 的目录时换头像、恢复预设头像都得 `write-failed`（已知限制）。搬迁时遇到这样的目录，迁移 0001（[`runtime/state-migrations.md`](../runtime/state-migrations.md) 输出 10）把它改名成 `avatar-user-<扩展名>.moved`，迁移日志与诊断给出新位置；搬迁之后才出现的这样的目录，要在系统的文件管理器里处理：bot 目录搬出 `user://` 之后资源管理器的用户资产根下看不到它，“Bot”根下浏览器又不能删头像位置的条目，不为清它放宽 `bots://` 的授权。
- “Bot”页不设等用户的期限（[`main-conversation.md`](main-conversation.md) 输出 8 的值以后加在“想改稿子时”下面）。“Bot”页没有置顶，那一排 bot 不按置顶与最近消息排（输出 26）。

## 术语与参与者

- **bot**：常驻的员工，有身份（名字、头像）、人设、自己的目录与一条主对话。
- **预设**：插件交出的模板，建 bot 时用一次。
- **岗位 Profile**：bot 所用的 Profile，定义工具与岗位；人设与记忆来自 bot 目录（经槽交给 Profile），Profile 也可以自带一份人设，只在槽里没有人设时用（输出 3）。
- **可用的预设**：声明被平台接受、而且声明的文件都在、都合规的预设。
- **预设头像**：建 bot 时从预设复制进 bot 目录的 `avatar.<扩展名>`（输出 5）。
- **用户头像**：用户在“Bot”页换上的头像，bot 目录里的 `avatar-user.<扩展名>`；有它时显示它，没有时显示预设头像。
- **头像版本**：头像路由此刻会给出的那份图的 ETag 值（不带引号）；路由给不出图时为 null。
- **删除标记**：bot 目录里的 `.removed.json`。它在，这个 bot 就算已删除（输出 23）；只看在不在，不读内容。
- **墓碑**：删除做完后 bot 目录改成的 `<状态根>/bots/.removed-<bot id>/`，里面的文件原样留着。
- **置顶**：用户在消息视图里把一个 bot 固定在前面（输出 24）；**置顶值**（`pinnedAt`）是一个数，越大越晚置顶，只用来比先后，不是时刻。

## 输入与前置条件

- 贡献点 `bots.presets`：插件在清单里声明预设，贡献 id 就是预设 id（以插件 id 开头，例如 `nbook.bots.lyra`）

  ```ts
  interface BotPresetDeclaration {
      name: string;        // 同 bot 名字的规则：1–40 个码点、不含控制字符、首尾没有空白（原样成为 bot 的名字）
      avatar: string;      // 插件包里的图片文件（png、jpg、jpeg、webp），不大于 1 MiB
      profile: string;     // Profile 的 key
      persona: string;     // 插件包里的一个 Markdown 文件（.md），不大于 256 KiB
      memorySeed?: string; // 插件包里的一个目录：至多 200 个普通文件、合计不大于 4 MiB，不含链接
  }
  ```

  路径相对插件包的根，用 `/` 分段，不能有空段、`.`、`..`，不能越出插件包。内置插件的文件在应用包里（源码运行与安装包用同一套查找），第三方插件的在它的插件包目录里。
- 第三方作者声明预设用插件 SDK 的子路径 `@notnotype/nb-plugin-sdk/bots`：助手 `botPreset(id, declaration)` 交出一条顶层贡献，贡献点常量 `BOT_PRESETS_POINT`，类型 `BotPresetDeclaration`；字段与上面的形状一致。这个子路径只有这几样，不带 `nbook.bots` 的远程合同。
- 依赖：`nbook.agent`（`agentKey`）、状态根、插件存储。
- 建、删、置顶的入口是远程服务 `nbook.bots/bots` 的 `presets`、`create`、`remove`、`setPinned`（输出 20–24）。删除另依赖 `agentKey` 的 `running()` 与以用户的身份停下运行（[`agent/sessions.md`](../agent/sessions.md) 输出 21），分配 id 依赖 `header`（同一份输出 28）。
- bot 的名字：去掉首尾空白之后 1–40 个字符（按码点数），不含控制字符（Unicode 的 Cc 类，含换行与制表）。
- 写头像与改名的入口：

  | 入口 | 形状 | 成功时 |
  |---|---|---|
  | 远程方法 `rename({botId, name})` | `name` 是字符串，至多 1000 个字符（超过的是通道的 `invalid-input`） | `{name}`：存下的名字（去掉了首尾空白） |
  | `PUT /api/nbook.bots/avatar/<bot id>` | multipart 表单，字段 `file` 是图片 | 200，`{avatar: {version, custom: true}}` |
  | `DELETE /api/nbook.bots/avatar/<bot id>` | 无请求体 | 200，`{avatar: {version, custom: false}}` |

- “Bot”页依赖：设置窗口的 page 分区（[`settings/settings-window.md`](../settings/settings-window.md)）、`nbook.agent/sessions` 的 `snapshot`、`frames`、`changeSettings` 与 `profiles`（“岗位”一行取 Profile 的名字）（[`agent/sessions.md`](../agent/sessions.md)）、命令 `nbook.settings.open` 与 Profile 页认 `focus`（[`agent/profile-settings.md`](../agent/profile-settings.md) 输出 30）；“人设与记忆”一组另依赖 `bots://` 方案已登记（`nbook.agent` 的资源地址）与命令 `nbook.editor.open`、`nbook.files.reveal`（[`workbench/editor.md`](../workbench/editor.md)、[`workbench/files-explorer.md`](../workbench/files-explorer.md)）。可选依赖：窗口的作品绑定（有它才显示“人设与记忆”，输出 18）与工作台通知（这一组的命令失败时用）。

## 输出与可观察行为

1. 预设的声明照平台的贡献点规则校验（[`runtime/plugins.md`](../runtime/plugins.md)）：结构不合的平台不接受；同一个预设 id 有两份声明时两份都不接受。被接受的声明，`nbook.bots` 在接收时核对文件：不在、越出插件包、不是普通文件、超出大小或数量的，这个预设不可用，写诊断 `bots.preset-invalid`（带插件、预设 id 与原因）；别的预设不受影响。
2. `nbook.bots` 自带缺省预设 `nbook.bots.lyra`：名字“星璃”，岗位 Profile 是 `nbook.bots.companion`，人设是星璃的人设文件，没有记忆种子。人设文件是改写版：不写与用户已经相处了多久、处在什么阶段，不点名 bot 的记忆目录里不一定存在的具体文件；已建的 bot 目录里的 `persona.md` 不动。另自带通用预设 `nbook.bots.general`：名字“助手”，岗位 Profile 是 `nbook.bots.general`（输出 30），人设是“相处方式”空模板（输出 32），没有记忆种子，头像是圆角对话气泡里三个点。
3. `nbook.bots` 经 `agent.profiles` 交出内置岗位 Profile `nbook.bots.companion`：工具与 Agent 模式同主创（`nbook.agent.main`；声明里同样按 id 引用模式扩展 `nbook.agent.modes`，[`agent/contributions.md`](../agent/contributions.md) 输出 26；`shell` 照主创是可选、缺省装上；（planned）另有日程的四个工具 `nbook.schedule.list`、`add`、`update`、`remove`，同样可选、缺省装上，[`schedule.md`](schedule.md) 输出 4）。人设与常驻记忆是官方槽位 `persona`、`memory`，由 `nbook.bots` 的扩展只在归属 bot 的会话里交内容（[`memory.md`](memory.md) 输出 5）。它的模板把两个槽摆好：系统块是 Profile 的 `system`（岗位各节）、槽 `persona`、其余稳定的槽；接着一条 user 消息依次是槽 `memory` 与开场槽 `opening`；之后同缺省布局（已提交的轮、进行中的这一轮、会变的槽，[`harness/profile.md`](../harness/profile.md) 输出 1）。改了模板，Profile 的 `version` 升一版。用别的 Profile 的 bot，两个槽摆在哪由那个 Profile 定（[`memory.md`](memory.md) 输出 5）。`nbook.bots` 另交出岗位 Profile `nbook.bots.general`（输出 30），布局同上；星璃的起手式见输出 31。

   这个岗位 Profile 就是“星璃”岗位，以下各段是它的合同：

   - **身份与声明。** key 仍是 `nbook.bots.companion`（key 一经发布不换，提示词与名字的改动靠升 `version`，见“同 key 升版本”一段）；名字“星璃”；不标 `hidden`，书里的普通会话也能选它，新建会话先选时它与别的 Profile 同列（次序见 [`agent/conversation.md`](../agent/conversation.md) 输出 1），Profile 设置页里它排在可选的那一组、不在“后台”一组（[`agent/profile-settings.md`](../agent/profile-settings.md) 输出 2）。工具与 Agent 模式同主创；子代理的允许与推荐都是 `nbook.agent.adhoc`；Skill 白名单 `all`，表情包白名单只有 `builtin.lyra`；声明里按 id 引用规则文件扩展 `nbook.agent.rules`（[`agent/builtin-profiles.md`](../agent/builtin-profiles.md) 输出 20）。（planned）规则文件进开场的规则照 [`agent/builtin-profiles.md`](../agent/builtin-profiles.md) 输出 4、5，bot 的主对话（没有书）里也读用户的 `user://AGENTS.md`。
   - **系统块的节。** 星璃岗位的系统提示词自己写，不与主创共用节，由这些节（提示词标签名）组成：思考与输出 `meta_thinking`（真典只在思考与工具调用里，对外开口的只有星璃）、记忆与回想 `meta_memory`、日常与创作 `meta_daily`、对话格式 `meta_format`、`lyra_persona`（只在人设槽里没有人设时出现）、`role`、`work`、`writing`、产品规矩（含标签 `addresses`，写明文件写成 `方案://路径`、中间产物放 `session://`、不熟悉的方案读 `docs://agent/addresses.md`，工具的用法说明与主创一样只在生效工具集里有对应工具时渲染）。结构测试只锁标签名、槽的位置与工具，不锁措辞；产品规矩的措辞可以与主创不同，但上面三处写法两边都要有。提示词里不点名 bot 的记忆目录里不一定存在的具体文件（`INDEX.md`、`master.md`、编号手记、`diary/`）。
   - **哪些节出现，按槽的内容与会话头的主项目定。** `lyra_persona`（内容是缺省预设的人设文件，输出 2）只在人设槽没有内容时出现；`meta_memory` 只在记忆槽有内容时出现；两者都看槽此刻有没有内容，不看会话有没有归属。`role` 在会话有主项目时写陪 Master 写这本书、书的文件在 `project://`，没有主项目时写不绑定某一本书、没有 `project://`；`work` 里“在书里写作时先读相关设定与前文”一条与整节 `writing`（含剧情账什么时候用，只在生效工具集里有 `eval` 时）只在有主项目时出现。结果，三种会话：

     | 会话 | 人设槽 | 记忆槽 | `lyra_persona` | `meta_memory` |
     |---|---|---|---|---|
     | bot 的主对话（`persona.md` 有内容） | 有 | 有 | 否 | 是 |
     | 书里的会话、别的没有归属的会话 | 无 | 无 | 是 | 否 |
     | bot 主对话的 fork（到它第一次压缩、`/reload`、`/clear` 之前） | 有（沿用 fork 时日志里的快照） | 有 | 否 | 是 |

   - **书里的会话。** 没有归属：不带人设与记忆槽，`bot://` 得 `no-owner-root`；星璃不记得在 bot 的主对话里聊过的事；系统块里没有槽 `persona` 的内容，也没有 `slot-unplaced`。
   - **fork 与人设为空。** bot 主对话的 fork（`fork` 不受 `owned-session` 限制，[`main-conversation.md`](main-conversation.md) 输出 5）沿用 fork 时日志里的快照（[`memory.md`](memory.md) 输出 5），所以系统块里只有一份人设；其中 `bot://` 仍得 `no-owner-root`，`bots://<bot id>/…` 能读、写入得 `permission-denied`（[`memory.md`](memory.md) 输出 2）；到它第一次压缩、`/reload` 或 `/clear`，两个槽清空，`meta_memory` 消失，人设换成 `lyra_persona`，用户改过 bot 的人设时换前后的人设不同。bot 的 `persona.md` 不在或为空时人设槽没有内容，`lyra_persona` 照常出现，`meta_memory` 仍在（记忆槽总有内容，[`memory.md`](memory.md) 输出 5）。
   - **人设文件读不到。** 缺省预设的人设文件读不到（内置资源目录找不到，或读失败）时写诊断 `bots.lyra-persona-unreadable`。（planned）诊断带原因。岗位 Profile 照常交出，书里的会话没有 `lyra_persona`，bot 的主对话不受影响（人设走槽）。
   - 已知限制：bot 目录里的 `persona.md` 在盘上但读不出（例如不是 UTF-8）时，人设槽为空，岗位自带的星璃人设补位，用户自己写的角色会被悄悄换成星璃，直到文件改好；人设（岗位自带的那份）在书里的会话里排在三节元指令之后、`role` 之前，在 bot 的主对话里经槽排在岗位各节与工具说明之后，两处位置不同。
   - **同 key 升版本。** 已有的 bot 与主对话（记录、会话头与日志里的 Profile 都是这个 key）不改任何数据，下次打开时内核比对装配哈希，写一条 `profileChanged`（原因 `code-updated`）换上新版本，`nbook.bots` 不参与，不算换 Profile（[`main-conversation.md`](main-conversation.md) 输出 10）。换上之后：下一次请求的系统块就是新写法（提示词缓存失效一次）；人设与记忆槽的快照、压缩摘要、历史里的旧轮不变（快照只在 [`memory.md`](memory.md) 状态与转换表里的时刻重取）；新的 Skill 与表情包白名单从下一次请求起生效；`nbook.agent.rules` 这个会话里还没有开场片，到下一次压缩、`/reload` 或 `/clear` 才读规则文件；Profile 设置里按这个 key 存的模型、`profiles://nbook.bots.companion/` 下的笔记原样在；已有 bot 的 `persona.md` 是用户数据，不动，所以已有的 bot 与新建的 bot、书里的会话的人设可以不同，没有“从预设重置”。
4. 启动：`nbook.bots` 自己的缺省预设声明交到接收方之后（这时它交出的岗位 Profile 已交给 `nbook.agent`），在后台读 bot 记录、持有已有的主对话（[`main-conversation.md`](main-conversation.md) 输出 2），这一步不看缺省预设的文件是否可用。一个 bot 都没有时，等缺省预设的文件核对有了结果：可用就建 bot `lyra`，不可用就写诊断 `bots.default-preset-missing`、不建。缺省预设的声明由 `nbook.bots` 自己交出，平台不接受它是发版缺陷。建 bot 不需要模型。
5. 建 bot：
   1. 在 `<状态根>/bots/` 下建暂存目录 `.staging-<随机>/`，把人设复制成 `persona.md`、头像复制成 `avatar.<原扩展名，小写>`、记忆种子复制进 `memory/`（没有种子时建一个空的 `memory/`），最后写创建凭据 `.created.json`（格式版本、bot id 与这次要写的 bot 记录）；
   2. 把暂存目录改名成 `<bot id>/`；
   3. 照凭据写 bot 记录，再读回确认。

   启动时，`<bot id>/` 在、记录不在：凭据读得懂、bot id 对得上，就是上次改名之后没写下记录的那份，照凭据补写记录，不再复制；没有凭据或读不懂的目录不登记、不覆盖，写诊断 `bots.directory-unknown`。`.staging-*` 里有凭据或是空的，是没做完的复制，删掉；别的不动。记录写下之后不再复制，bot 目录里的文件归 bot 自己演进。bot id 是 `[a-z0-9-]`、1–40 个字符。
6. bot 记录：`{id, name, preset, profile, createdAt}`，`profile` 是建时预设的岗位 Profile。bot 必须能用它：它不能用时 bot 不可用，主对话不打开，也不换成别的 Profile（[`main-conversation.md`](main-conversation.md) 输出 10）。`name` 经 `rename` 改（输出 10），`profile` 经 `setProfile` 换（输出 33），别的字段建好以后不变；用户头像不记在记录里，以 bot 目录里有没有用户头像文件为准。主对话的 id 由 bot id 定（[`main-conversation.md`](main-conversation.md) 输出 1），不另存；所用的模型、推理档、审批模式都以主对话的会话设置为准，不在记录里另存。记录读不懂（损坏、版本不认识）时不当成没有 bot：不建新的，写诊断 `bots.record-unreadable`。

   记录逐项校验：一项读不懂只让那个 bot 不能用，写诊断 `bots.record-item-invalid`，别的 bot 照常；那一项原样留在记录里，之后的写入不改写它，也不因此当成没有 bot。id 读得出的照样在 `list()` 里（名字读不出时用 id），主对话是 `unavailable{code: "record-invalid"}`，能删除，改名得 `storage-failed`；id 读不出的不列；有项、却没有一项读得出 id 时按整份读不懂处理（上一段）。记录可以带 `runtime: {kind, …}`，说这个 bot 由哪种运行时跑：没有它是 NeuroBook 自己的 Agent；不认识的 `kind` 让这个 bot 不能用（`unavailable{code: "unsupported-runtime"}`），`runtime` 里的内容原样留着。项里多出来的字段不算读不懂，原样留着。
7. 远程服务 `nbook.bots/bots`，版本 2（planned：版本 2 的 `list()` 项多了必有的 `last`，版本 1 的客户端读不了；之前是版本 1），服务端提供，调用方 `browser`：
   - `list()` → `[{id, name, main, unread, latestSeq, seenSeq, last}]`，`main` 是主对话的持有状态（[`main-conversation.md`](main-conversation.md) 输出 3），`unread`、`latestSeq`、`seenSeq` 见同一份的输出 7；
   - `last` 是最后一条计数消息的摘要 `{text, at}`：持有之后在线收到计数消息就换；补数时“看到”之后那段里有计数消息取最后一条，那段是空的就从日志尾部往前找（（planned）至多 200 条，找不到、没有持有时为 null）。（planned）不存记录。摘要：只取文字块，表情写法换成“[表情]”，转义的表情写法（`\:lyra/开心:`）去掉反斜杠、照字面留着，空白折叠成一个空格，按码点取前 80 个、超了加“…”；没有文字时有图片写“[图片]”，否则写“[消息]”；（planned）Markdown 标记原样留着（已知限制）；
   - `ensureMain({botId})`：见 [`main-conversation.md`](main-conversation.md) 输出 1；
   - 事件 `botsChanged`：`list()` 的结果变了时推一份新的。先订阅后取 `list()`，`onResync` 重取。
   - 版本 3：`ensureMain` 会得 `session-incomplete`（[`main-conversation.md`](main-conversation.md) 输出 9），旧窗口照通道的规则得 `version-changed`。
   - 版本 4：`list()` 的项多了必有的 `profile`（记录里岗位 Profile 的 key，“Bot”页的“岗位”一行用它）与 `avatar: {version, custom}`（`version` 是头像版本；`custom` 是按输出 9 的先后找到的第一个头像文件是不是用户头像，不合规的用户头像也算，“恢复预设头像”能删掉它），多了方法 `rename`（输出 10）；版本 3 的客户端照通道的规则得 `version-changed`。
   - 在版本 4 之上再升一版（版本 5）：`list()` 项的 `main` 多了 `{state: "unavailable", code, profile, problem?}`，`ensureMain` 多了失败码 `bot-unavailable`（[`main-conversation.md`](main-conversation.md) 输出 3、10）；版本 4 的客户端照通道的规则得 `version-changed`。
   - 版本 6：`list()` 的项多了必有的 `pinnedAt`（输出 24），多了方法 `presets`（输出 20）、`create`（输出 21）、`remove`（输出 23）与 `setPinned`（输出 24）；版本 5 的客户端照通道的规则得 `version-changed`。
   - 版本 7：`list()` 的项多了必有的 `health: {personaChanged, memory}`（人设与记忆的状态，[`memory.md`](memory.md) 输出 11）：`personaChanged` 是布尔，磁盘上的人设与主对话取快照时的不同；`memory` 是记忆问题的数组，元素是 `unreadable`、`frontmatter`、`incomplete`，按这个先后列出，没有问题为空数组；主对话没被持有时是没有问题。状态变了推 `botsChanged`；版本 6 的客户端照通道的规则得 `version-changed`。
   - 版本 8：多了几场聊天的方法 `chats`、`createChat`、`openChat`、`setFolded`、`removeChat` 与事件 `chatsChanged`，`markSeen` 收可选的 `chatId`、多了失败码 `unknown-chat`，`list()` 的项多了必有的 `chats`（都见 [`chats.md`](chats.md)），`main` 的 `unavailable` 多了两个 `code`（输出 6）；版本 7 的客户端照通道的规则得 `version-changed`。
   - 版本 9：多了方法 `setProfile`（输出 33）；版本 8 的客户端照通道的规则得 `version-changed`。
   - `list()` 按 bot 记录的先后交出：新建的在末尾（启动时照创建凭据补写的同样在末尾），删除的拿掉，置顶与最近消息不改变这个次序（显示次序由消息视图排，[`agent/conversation.md`](../agent/conversation.md) 输出 53）。

   不认识的 `botId` 得 `unknown-bot`。
8. 内置插件显示名表登记 `nbook.bots`（“bot”）。
9. **头像。** `GET /api/nbook.bots/avatar/<bot id>`：只给 bot 记录里有的 bot；在 bot 目录里按 `avatar.png`、`.jpg`、`.jpeg`、`.webp` 找，逐段核对、不跟链接；类型按文件开头的字节判定，判不出的、超过 1 MiB 的都得 404。安全头同表情包的取图路由（`Content-Security-Policy: sandbox`、`nosniff`），别的网页来的请求得 403；`cache-control: no-cache` 加 ETag，同一个 ETag 回 304。先按 `avatar-user.webp`、`.png`、`.jpg` 找用户头像，没有再找预设头像；找到的第一个文件决定结果（它不合规就是 404，不再往下找）；地址上的查询参数（例如 `?v=<头像版本>`）不影响结果。
10. **改名。** `rename({botId, name})`：去掉首尾空白之后按名字的规则（“输入与前置条件”）核对，不合得 `invalid-name`（详情 `{problem, detail}`：`problem` 是 `empty`、`too-long` 或 `control`，页面按它写原因；`detail` 是说明），记录不变；合了就以读改写只改这个 bot 的 `name`，交回 `{name}`。与存着的名字相同时不写、不推。后台任务读完记录之前到的等它，同 `ensureMain`。插件存储写不了、记录读不懂时得 `storage-failed`（详情 `{detail}`），名字不变。交回 `{name}` 时 `list()` 已是新名字、`botsChanged` 已推出。
11. **换头像。** `PUT /api/nbook.bots/avatar/<bot id>`，表单字段 `file`：
    - 只收 PNG、JPEG、WebP，类型按文件开头的字节判定，不信请求里写的类型；不核对图片的尺寸；
    - 失败：记录里没有的 bot 得 404 `unknown-bot`；不是 multipart 表单、没有 `file` 字段得 400 `invalid-upload`；文件超过 1 MiB 得 413 `too-large`（请求体在接收时就限长，超了不整个读进内存）；类型判不出得 415 `unsupported-type`；写不进去得 500 `write-failed`（详情写哪一步与错误码，不带服务端路径；完整路径与原因进诊断 `bots.avatar-write-failed`）；启动时 bot 记录读不到、或 bot 目录不在、不是目录、经过链接（含容器本身）时同样得 500 `write-failed`，不动文件；跨站请求同输出 9 得 403；
    - 写成 bot 目录里的 `avatar-user.<webp|png|jpg>`（扩展名按判出的类型），bot 目录里同一时刻至多一个用户头像文件。先整个写进暂存文件、再改名就位，路由不会读到半个文件；任何一步失败时，用户头像仍是写之前的样子（原来有的还在、原来没有的仍没有）；请求在就位之前被取消的同样不改；
    - 成功交回 `{avatar: {version, custom: true}}`，这时 `list()` 已是新的头像版本、`botsChanged` 已推出。
12. **恢复预设头像。** `DELETE /api/nbook.bots/avatar/<bot id>`：删掉这个 bot 的用户头像文件，之后路由给预设头像；本来就没有用户头像时什么都不做，照样成功。成功交回 `{avatar: {version, custom: false}}`（预设头像也不在时 `version` 为 null），这时 `list()` 与 `botsChanged` 已是新的。失败：404 `unknown-bot`；删不掉得 500 `write-failed`，用户头像照旧（部分删除见开头的已知限制）；记录读不到、bot 目录不是真实目录同输出 11 得 500 `write-failed`；回包与诊断同输出 11；跨站请求得 403。
13. **并发。** 同一个 bot 的头像写入（换、恢复）按到达的先后一个一个做，后做的盖掉先做的；每个请求交回自己那次做完时的结果。改名经插件存储的条件保存，几个窗口同时改同一个 bot，后写下的赢，各自交回自己存下的名字，`botsChanged` 最后推出的是最后写下的那个。改名与换头像互不等待。
14. **“Bot”页。** `nbook.bots` 的浏览器入口贡献设置窗口的 page 分区 `nbook.bots`：标题“Bot”、图标 `i-lucide-bot`、放在固定的“Bot”一页（`place: "bots"`）的最上面，下面接着是“岗位”等几组（[`agent/profile-settings.md`](../agent/profile-settings.md)），只有用户层（`layers: ["user"]`），搜索词按界面语言给出（中文“头像”“名字”“人设”“记忆”“岗位”“审批模式”，英文同义）。没有绑定作品的窗口（书房）里照样列出、可用；绑定作品的窗口在“本作品”标签下照设置窗口的规则停用（[`settings/settings-window.md`](../settings/settings-window.md) 输出 8）。页面不读写设置文件，不看这一层能不能写（`context.writable`），不报未保存。
    - 顶上一排是 `list()` 的 bot，一个 bot 一格：小圆头像与名字，后面跟着“添一位”。方向键、Home、End 移动并选中，只有当前项在 Tab 序列里；放不下时折行。第一次打开选中第一个；选中的 bot 不在了时回到第一个。
    - 下面一张卡片是选中的 bot，自上而下：身份（输出 15、16）、岗位与“想改稿子时”两行（输出 17）、人设与记忆一行（输出 18）、右下角的删除（输出 26）。
    - bot 列表读取中时是加载占位；订阅或 `list()` 失败时写原因与“重试”（重新订阅、重读，同 [`view.md`](view.md) 输出 1）；一个 bot 都没有时写“还没有 bot”。
15. **身份。** 一个圆头像加名字框，名字框下面一行留给失败的原因：
    - 头像是按钮（可访问名称“更换头像”），图是头像路由带头像版本的地址；取不到图时画名字的第一个字；右下角常驻一个相机角标（外观见组件 `BotIdentity` 的说明）。
    - 名字框是这一页的标题，显示存着的名字，框里不截断输入。失去焦点或按回车时提交：去掉首尾空白后是空的，不存，框里回到存着的名字；与存着的名字相同时不发请求；不合名字的规则（按码点数超过 40 个、含控制字符）的不发请求，在失败原因一行写原因、框里回到存着的名字；其余调 `rename`，等结果时框里是提交的名字，成功不提示，失败时框里回到存着的名字。在名字框里按 Esc 放弃这次编辑、回到存着的名字，不关设置窗口。页面卸载时还没提交的改动按失去焦点处理。别处改了名字（`botsChanged`）时：名字框没有焦点就换成新名字；有焦点时不动框里的字，提交时与最新存着的名字比较。
    - 失败原因一行：平时没有字；改名、换头像、恢复预设头像失败时写“名字没有保存：<原因>”“头像没有换上：<原因>”或“没有恢复预设头像：<原因>”，读屏念出、不移焦点；下一次改名、换头像或恢复开始时清掉，换选中的 bot 时清掉。
16. **换头像的流程。**
    - 点头像（或聚焦后按回车、空格）出菜单：“上传图片…”“恢复预设头像”。没有用户头像（`custom` 为假）时“恢复预设头像”停用。写入进行中头像按钮停用（`aria-disabled`，焦点仍能回到它上面，菜单打不开）。
    - “上传图片…”打开系统的选文件框，只列 PNG、JPEG、WebP。选中的文件超过 20 MiB、类型不是这三种、浏览器解不出、或超过 4000 万像素时不往下走，失败原因一行写明是哪一种。
    - 解得出就开模态对话框“调整头像”：一块方形的取景区，中间是圆形取景框。打开时图片居中、短边刚好填满取景框。拖动图片换位置；滑块缩放，1 到 3 倍（1 是短边刚好填满取景框），缩放以取景框中心为准；图片总是盖满取景框，拖不出空白。焦点在取景区时方向键移动图片。点遮罩不关。按钮“取消”“使用”；取消或 Esc 关掉对话框，头像不变，焦点回到头像按钮。
    - “使用”：把取景框外接的正方形按原图的像素画成 256×256 的图，编成 WebP（浏览器编不出 WebP 时用 PNG），关掉对话框，以输出 11 上传，焦点回到头像按钮。上传中头像按钮标为进行中（`aria-busy`）；成功后换成新头像；失败时头像不变，失败原因一行按失败码写原因（太大、格式不对、写不进去、连不上）。
    - “恢复预设头像”：不先确认，以输出 12 删掉用户头像；进行中与失败同上传。
17. **主对话。** 两行，标题在左、控件在右。模型与推理档不在这页，在对话里选。
    - 岗位：标题“岗位”，控件是下拉，列出 Profile 目录里不标“后台”的岗位（自己建的也在），选着的是 bot 记录里的那个；选了别的就调 `setProfile`（输出 33），回执之前显示这次选的并停用，失败时回到原来的、原因写在这一行下面。说明写选着的岗位的介绍。下拉旁边的按钮“看这个岗位”执行 `nbook.settings.open {section: "nbook.agent.profiles", focus: <岗位 Profile 的 key>}`，同一页下面的“岗位”一组点开它、滚到眼前（[`agent/profile-settings.md`](../agent/profile-settings.md) 输出 30）；工具、Skill、表情包都在那里改。Profile 解析不到时下拉里照写 Profile 的 key，仍能换成别的。
    - 审批模式：标题“想改稿子时”，都放手（默认）、执行前先问两档，名字与旧值的显示同对话里的审批模式菜单（[`agent/conversation.md`](../agent/conversation.md) 输出 8）。值是这个 bot 主对话自己的会话设置 `core.approvalMode`，与对话里的选择器是同一份：这里改了，对话里跟着变；对话里或别的窗口改了，这里跟着变，不用重开页面。
    - 页面显示一个 bot 时先对它调 `ensureMain`（主对话还没建的这时建出来），取到后读主对话的快照、订阅它的帧；离开页面或换选中的 bot 时退订。取的过程中审批模式一行是占位、不能操作。`ensureMain` 失败或审批模式控件取不到时，这一行只写原因与“重试”（重新调 `ensureMain`）：原因在这一行下面整行宽、会折行，控件位只留“重试”。得 `bot-unavailable` 时原因按 [`view.md`](view.md) 输出 7 写。页面开着时 `botsChanged` 推来这个 bot 的主对话是 `unavailable`：放下审批模式控件（退订主对话的帧，不再引用它），这一行写同样的原因与“重试”；之后推来它不再是 `unavailable` 时自己重新调一次 `ensureMain`，不用点。
    - 写入：选了就经 `changeSettings` 写（每次一个新的 `commandId`），回执之前显示这次选的值；失败时回到会话里的实际值，经设置窗口的写入失败通知报出（[`settings/settings-window.md`](../settings/settings-window.md) 输出 14 的 `reportWriteFailure`，项名写“主对话的审批模式”），结果未知时按“可能没有保存”报。会话不能写（只读、日志损坏）时停用，停用的原因写会话交来的原因。
18. **人设与记忆。** 一行两个按钮：“改人设”执行 `nbook.editor.open {address: "bots://<bot id>/persona.md", mode: "permanent"}`；“在目录里看”执行 `nbook.files.reveal {address: "bots://<bot id>", expand: true}`，定位并展开这个 bot 的目录，`persona.md` 与 `memory/` 都在下面（不直接定位 `memory/`：旧版本建出的 bot 与用户删过的没有它；地址不带末尾的 `/`；命令收挂载方案的地址见 [`workbench/files-explorer.md`](../workbench/files-explorer.md) 的命令表）。命令做成后设置窗口关上，打开的东西就在眼前（[`settings/settings-window.md`](../settings/settings-window.md) 的 `leave`）；窗口里有没保存的改动时先问。命令失败时窗口留着，发工作台通知写原因。只在绑定作品的窗口里显示（那里有编辑器与资源管理器）；没有绑定作品的窗口（书房）里这一行不显示，别的照常。
19. **几个窗口。** 几个窗口同时开着“Bot”页时，一处改的名字、头像经 `botsChanged` 到别处，主对话的审批模式经会话的帧到别处；消息视图里的名字与头像怎样跟着变见 [`view.md`](view.md) 输出 6。
20. **可用的预设。** 远程方法 `presets()` → `[{id, name, plugin}]`：此刻可用的预设：缺省预设 `nbook.bots.lyra` 排第一，其余内置预设（插件 id 是 `nbook.bots`）次之，第三方预设最后，各组内按插件 id、再按预设 id 排；缺省预设不可用时列表里没有它，其余的顺序不变；`name` 是预设声明的名字，`plugin` 是交出它的插件 id。只读，没有事件，调用方每次要用时现取。`GET /api/nbook.bots/preset-avatar/<预设 id>` 给可用预设的头像文件：类型按文件开头的字节判定、大小上限、安全头、跨站的请求得 403、`cache-control` 与 ETag，都同输出 9；不是可用预设的 id、文件不在或判不出类型得 404。
21. **新建 bot。** 远程方法 `create({preset, name})` → `{botId}`：
    - `name` 是字符串，至多 1000 个字符（超过的是通道的 `invalid-input`）；去掉首尾空白之后按名字的规则核对，不合得 `invalid-name`（详情同 `rename`，输出 10）。可以与已有的 bot 重名。
    - `preset` 不是此刻可用的预设时得 `unknown-preset`。
    - bot id 由服务端分配（输出 22），照输出 5 的步骤建：人设、头像、记忆种子从这个预设复制，记录的 `name` 是这次给的名字（去掉首尾空白），`preset`、`profile` 取这个预设。中途被杀照输出 5 的第二段恢复。
    - 不在建时建主对话：新 bot 的主对话是 `none`，等 `ensureMain`（[`main-conversation.md`](main-conversation.md) 输出 1）。预设的岗位 Profile 这时不能用也照样建出，主对话照 [`main-conversation.md`](main-conversation.md) 输出 10 记不可用。
    - 交回 `{botId}` 时 `list()` 的末尾已有它、`botsChanged` 已推出，`bots://<bot id>` 已能列出（[`memory.md`](memory.md) 输出 1）。
    - 插件存储写不了、bot 记录读不懂时得 `storage-failed`（详情 `{detail}`）；分配不出 id（输出 22）、复制预设的文件或把暂存目录改名就位出错时得 `create-failed`（详情 `{detail}`，不带服务端路径）。失败时 `list()` 不变；目录已就位、记录没写下的，下次启动照输出 5 补写记录，这个 bot 那时出现。
22. **新 bot 的 id。** 取预设 id 最后一段（`nbook.bots.lyra` 取 `lyra`），只留 `a`–`z`、`0`–`9` 与 `-`，截到前 36 个字符，得基名；剩下是空的时基名是 `bot`。依次试 `<基名>`、`<基名>-2`、`<基名>-3`……，取第一个同时满足三条的：
    1. bot 记录里没有它；
    2. `<状态根>/bots/` 下没有名为 `<id>` 或 `.removed-<id>` 的项（目录、文件都算）；
    3. 读主对话 `bot-<id>` 的会话头得 `session-not-found`（[`agent/sessions.md`](../agent/sessions.md) 输出 28）；读得到，或得 `log-corrupt`、`needs-migration`、`session-incomplete`，都算这个 id 用过。

    所以删除过的 bot 的 id（含没开过主对话就删掉的）不再分配，新 bot 不会接手旧 bot 的主对话。读会话头得别的码（例如 `storage-failed`、`unavailable`）、`<状态根>/bots/` 读不了、拼出的 id 不合 bot id 的规则（输出 5）时，这次 `create` 得 `create-failed`（详情带码），不再往下试。
23. **删除 bot。** 远程方法 `remove({botId})` → `{}`。删除是移出、保留：bot 从 `list()` 与 `bots://` 里消失，bot 目录改成墓碑，几场聊天的日志与它们派出的子会话留在会话库里；几场聊天都退役（[`agent/sessions.md`](../agent/sessions.md) 输出 38），之后没有任何一方能让它们再运行；没有恢复的入口。按顺序：
    1. 核对：不在得 `unknown-bot`；只剩这一个 bot 得 `last-bot`；bot 记录读不懂、插件存储读不了得 `storage-failed`（详情 `{detail}`）。都不改动。
    2. 等这个 bot 已经排着的头像写入做完（输出 13）。
    3. 主对话这时有运行（在跑，或在等用户批准、回答）：以用户的身份停下这一轮（[`agent/sessions.md`](../agent/sessions.md) 输出 21），缓冲区里排着的话一并清掉。没有运行时不打开主对话。停不下时得 `remove-failed`（详情 `{step: "abort", detail}`）。
    4. 写下删除标记；bot 目录已经不在（记录在、目录被删掉）时先建出空目录再写，之后照常改成墓碑。写不下时得 `remove-failed`（详情 `{step: "mark", detail}`）。

    写下删除标记是提交点。在它之前出错（第 1–4 步），bot 照旧在 `list()` 里、能 `ensureMain`，第 3 步已经停下的那一轮不恢复。在它之后不再回头：下面每一步出错都只写诊断 `bots.remove-failed`（带 bot id 与步骤），照样往下做、交回成功，磁盘上没做完的留给下次启动：
    5. bot 从 `list()` 与 `bots://` 里拿掉、推 `botsChanged`；这之后它的 `ensureMain`、`markSeen`、`setPinned`、`rename` 得 `unknown-bot`，头像路由与头像写入得 404；不再数它的未读。先让主对话退役，再停下它派出去还在跑的子代理与后台任务，然后放掉它的持有；副聊天逐场照做，做完删掉它们的聊天记录（[`chats.md`](chats.md) 输出 11、12）。会话不在、打不开的没有可退役的，算做成，不是 `nbook.bots` 的会话不动，都写 `bots.session-retire-skipped`（会话不在时不写）；停不下的写 `bots.session-work-left`，它们的结果也叫不醒已退役的会话。有一场退役不了时写 `bots.main-retire-failed` 或 `bots.chat-retire-failed`，照样往下做，第 8 步留给下次启动。
    6. 从 bot 记录里删掉它。删不掉时停在这里，第 8 步留给下次启动；第 7 步不再补做，置顶记录里留下的那一项读时忽略，下一次写置顶时清掉（输出 24）。
    7. 从置顶记录里删掉它（输出 24）。删不掉只写诊断：留下的那一项读时忽略。
    8. 把 bot 目录改名成墓碑。

    交回 `{}` 时 `list()` 已没有它、`botsChanged` 已推出。启动时，bot 目录里有删除标记的 bot 算已删除，不进 `list()`、不持有主对话、不挂 `bots://`：bot 记录里还有它就先删掉（删不掉写 `bots.remove-failed`，这次启动照样不交出它，下次启动再收拾），删掉了或记录里本来没有就让它的几场聊天退役（同第 5 步），有一场退役不了时写 `bots.remove-failed`（步骤 `retire`）、目录留到下次启动；都退役了就把目录改成墓碑，写 `bots.removed-recovered`（info）；改不成墓碑时写 `bots.remove-failed`（步骤 `tombstone`），这个 bot 照样不交出，下次启动再试。所以任何一步之间进程被杀，下次启动都是已删除，不复活、不留半个。
24. **置顶。** `list()` 的项带 `pinnedAt: number | null`，没置顶为 null。远程方法 `setPinned({botId, pinned})` → `{pinnedAt}`：
    - `pinned` 为真：没置顶时记下一个置顶值、交回它；已置顶时不动、交回原值（再置顶不挪位置）。为假：置顶的取消、交回 null；没置顶时不动、交回 null。值没变时不写、不推。
    - 新的置顶值比现有的都大：同一毫秒里连着置顶两个、时钟回拨时，仍是后置顶的值大。
    - 置顶记在插件存储的应用级记录 `bots-pinned` 里，几个窗口共用一份，重启后还在。这条记录读不懂（损坏、版本不认识）时当成没有置顶，写诊断 `bots.pinned-unreadable`，下一次置顶或取消时重写它；读不了时同样当成没有置顶，写 `bots.pinned-failed`。记录里有、bot 记录里没有的项不交出。
    - 失败：`unknown-bot`；插件存储写不了、bot 记录读不懂时得 `storage-failed`（详情 `{detail}`），置顶不变。交回时 `list()` 已是新值、`botsChanged` 已推出。
    - 谁按置顶排、怎样画见 [`agent/conversation.md`](../agent/conversation.md) 输出 53；`list()` 的次序与“Bot”页的那一排不按它排（输出 7、26）。
25. **建、删、置顶的先后。** `create`、`remove`、`setPinned` 在服务端排成一条，前一个交回之后才开始下一个，都先等后台任务读完记录（同 `rename`）：两处同时新建得到不同的 id；建与删不交错；删除之后到的置顶得 `unknown-bot`，不会把删掉的 bot 写回置顶记录。改名不排进这一条，规则同输出 13：建、删只增减自己那一个 bot，不盖掉同时完成的改名，改名的回执之后不会再推出旧名字。与主对话、头像写入、停止的先后见“时序与寿命”。
26. **“Bot”页的新建与删除。**
    - 新建入口：那一排末尾的“添一位”，不在方向键序列里。一个 bot 都没有时，“还没有 bot”下面有主按钮“新建 bot”。
    - 新建窗口（不挡页面）：打开时取一次 `presets()`；取的过程中写“正在读取预设…”，取失败写原因与“重试”，没有可用的预设时“新建”停用并写原因。所选预设的头像画在名字框旁；只有一个预设时不画单选，多个时每个预设一个单选项（写预设名，有同名的预设时另写来源插件）。名字框预填所选预设的名字，用户改过之后换预设不再覆盖。预设头像取不到时画名字的第一个字。按“新建”调 `create`：名字不合规则（同输出 15 的规则）时原因写在窗口的状态行、焦点回到名字框；`create` 的别的失败按失败码写原因在状态行；失败时窗口都不关。成功时关窗口，选中新 bot。名字改过或没选列表里第一个预设（缺省预设可用时就是它）时关窗，先问是否放弃没保存的修改。有两个内置预设时单选组对所有人出现，缺省仍选星璃。
    - 删除入口：卡片右下角一个写着名字的按钮（“删掉星璃…”），删的总是选中的那个。只剩一个 bot 时它可以聚焦、点了不动，悬停提示与说明写“至少保留一个 bot”。
    - 确认框：要删的 bot 在打开时定下，标题“删除“<名字>”？”，说明“对话与记忆会从 NeuroBook 中移除，无法在应用内恢复。如果正在回复或等你处理，会先停下。”（后半句总是写），确认键“删除”。确认后调 `remove`，进行中删除按钮标为忙（`aria-busy`）、不能再点，这个 bot 的详情不能编辑，直到回执；删成时直到列表里不再有它。
    - 删完：被删的仍选中时改选第一个、焦点到它；等回执时用户已经选了别的，选中不变，焦点到被删那一格的下一格，没有下一格就到上一格。建完与删完的选中和焦点都等列表（`botsChanged`）跟上之后再定：回执先到时等列表里出现或不再有这个 id；页面卸载或又发起了别的新建、删除时，前一次的这一步作废；等的期间用户自己选了别的一格时，选中与焦点留在用户选的那一格。别的窗口删掉选中的 bot 时照输出 14 回到第一个。
    - 删除失败：删的是选中的 bot 时，身份组的失败原因一行（输出 15）写“删除失败：<原因>”；等回执时用户换选了别的 bot 时发工作台通知写同一句（书房的窗口里同样发）。
    - 那一排按 `list()` 的次序，不按置顶与最近消息排，不画置顶。
27. **构建核对并带上预设文件。** `nbooke build`、`nbooke dev` 与示例构建走同一个构建函数，对每条 `bots.presets` 声明在构建时做输出 1 的文件核对，并把声明的文件带进产物（预设的文件只在声明里出现、不在别处登记，不带的话产物里没有它们，装上后预设不可用）：
    - 先核对、全部通过才复制：声明的形状与名字照输出 1 与“输入与前置条件”，`persona`、`avatar`、`memorySeed` 的扩展名、大小、数量、普通文件、不含链接、不越出插件包，与运行时是同一份规则；贡献 id 须以插件 id 加 `.` 开头。任何一条不合，构建失败，问题的位置是这条贡献，文字写明预设 id、字段（`persona`、`avatar` 或 `memorySeed`）与原因。别的预设不因此漏掉核对：这几项与输出 28 的重复 id、路径规则对所有预设一起核对，一次列全；有一条不合就不复制，所以要复制之后才判的两项（输出 28 的打包范围与同一路径冲突）这一轮不报，改好再构建时才报。
    - 通过的文件按声明的相对路径原样复制到产物的同一位置。
    - 不核对 `profile` 指向的 Profile 是否存在：它由别的插件交出，构建时看不到。
28. **构建期才查的几条。** 这几条运行时本来不会碰到（装上的包里没有这类形状），只在构建时核对，都使构建失败并写明预设 id 与原因：
    - 同一个预设 id 有两份声明（运行时两份都不接受，输出 1）。
    - 记忆种子目录里没有文件（复制之前判）。
    - 预设要带的任一文件（人设、头像、种子目录里的每个文件）路径的某一段是 `node_modules` 或 `.git`：`nbooke pack` 与安装不会带上，装上后的预设会少文件，所以落下一个就失败，种子目录里正常文件混着这类文件也一样。判据是复制之后按 `nbooke pack` 与安装带文件的同一套规则数得出来的文件；问题按字段报，一个字段落下多个文件时最多列 5 个，再写共几个。
    - 预设要带的文件（人设、头像、种子目录里的每个文件）的路径合在一起不合上传文件名的规则（含 Windows 保留名、冒号、只差大小写的两个名字）：所有预设一起核对，两条预设的文件只差大小写也算；同一路径（例如两条预设共用一个头像、人设放在种子目录里）是同一个文件，只算一次。
    - 产物里同一路径已有文件（例如 Skill 的打包产物）：字节相同当作同一份，不同则冲突失败，不看它是谁写的。
29. **开发循环同样带文件。** `nbooke dev` 的构建就是输出 27、28 的同一个构建函数：改了预设的文件或声明，下一轮构建与安装后预设按新的文件可用；构建失败的问题照常打印。装上之后预设仍照输出 1 在运行时核对。
30. **通用助手岗位。** `nbook.bots` 经 `agent.profiles` 交出内置岗位 Profile `nbook.bots.general`，显示名“通用助手”（预设名是“助手”）。声明：不标 `hidden`（书里的普通会话也能选，Profile 设置页里在可选的一组，有审批行与 Skill 一节）；有描述与图标；工具与 Agent 模式同星璃；子代理的允许与推荐都是 `nbook.agent.adhoc`；Skill 白名单 `all`；没有表情包白名单；引用规则文件扩展 `nbook.agent.rules`。提示词不自称写作助手、没有写作的段落，称呼用“用户”，不含“Master”与章节、设定、大纲一类词；有人设槽与记忆槽，布局同星璃，记忆引导照常出现；系统块不会因为它而出现 `slot-unplaced`。星璃与写作助手的提示词不因此改变。
31. **起手式。** 星璃与通用助手两个岗位的声明各带三条起手式（只有中文，岗位文字不翻译，[`agent/contributions.md`](../agent/contributions.md) 输出 21），bot 的第一屏显示它们（[`agent/conversation.md`](../agent/conversation.md) 输出 75）；点了填进输入框、不直接发送。给星璃加起手式不改变它的提示词。
32. **助手的人设模板。** 预设“助手”的人设初始是“相处方式”空模板：只有标题与三条（语气、做事、称呼），不含名字、不含注释；新建的 bot 目录里的 `persona.md` 与内置文件一致。用户给它改名之后模型不会自动知道新名字（已知限制，星璃同）。预设的名字不要求唯一：同一个预设可以建多个同名 bot，名字框每次都预填“助手”。

33. **换岗位。** 远程方法 `setProfile({botId, profile})` → `{profile}`：给已建好的 bot 换岗位 Profile。人设、记忆、头像、名字与聊天记录都不动；换过之后的回复用新岗位的工具与提示词，历史留着。
    1. 与记录里的相同时不写、不推；目标岗位不能用时得 `bot-unavailable`（详情同 [`main-conversation.md`](main-conversation.md) 输出 10 的 `{code, profile, problem?}`）。旧岗位不能用不妨碍换：这正是换掉它的办法。
    2. 主聊天或任何一场副聊天正在回复、在等审批时得 `busy`，不排队等。
    3. 主对话已持有时先让它换过去，换不成得 `switch-failed`（详情 `{code}`）；再把 `profile` 写进 bot 记录，这是提交点，写不下得 `storage-failed`，主对话换回原来的。
    4. 写下之后开着的副聊天跟着换；关着的主对话、副聊天下次打开时按记录换（[`main-conversation.md`](main-conversation.md) 输出 11、[`chats.md`](chats.md) 输出 3）。所以在哪一步中断，下次启动都以记录为准。

    交回成功时 `list()` 已是新岗位、`botsChanged` 已推出。与 `create`、`remove`、`setPinned` 排在同一条里（输出 25）。

## 状态与转换

| bot 的状态 | 进入 | 离开 |
|---|---|---|
| 不存在 | 初始；记录写下之前 | 记录写下 |
| 已建 | bot 记录写下 | 写下删除标记（输出 23） |
| 已删除 | 写下删除标记（输出 23） | 终态：不复活，id 不再分配（输出 22） |

头像：

| 头像 | 进入 | 离开 |
|---|---|---|
| 预设头像（`custom` 为假） | 建 bot；恢复预设头像成功 | 换头像成功 |
| 用户头像（`custom` 为真） | 换头像成功 | 恢复预设头像成功 |

时序与寿命：

- 激活里不读写会话（[`agent/contributions.md`](../agent/contributions.md) 输出 3）。后台任务从 `nbook.bots` 自己的预设接收方收到缺省预设的声明时开始：这时它交出的岗位 Profile 已交给 `nbook.agent`、能解析，调 `agentKey` 不等自己的激活。
- 预设的文件核对是异步的：撤回之后才查完的结果作废，不把撤回了的预设记成可用，也不盖掉同一个 id 后来发布的那份。
- `nbook.bots` 的停止信号一到，后台任务不再开始新的工作、不再排重试；在途的建 bot 与持有做完一步后停下，迟到交回的持有立即放掉。服务端停止时 `nbook.agent` 同时开始停止、照它的规则关闭会话，不等 `nbook.bots` 放掉持有（[`agent/sessions.md`](../agent/sessions.md) 输出 14、24）。
- 后台任务读到记录之前，`list()` 交回空表，读到、建好之后推 `botsChanged`；这之前到的 `ensureMain` 等它，读完、建完再查 bot。
- `rename` 与头像写入（换、恢复）同样等后台任务读完记录。改名、换头像、恢复预设头像交回成功时，`list()` 已是新值、`botsChanged` 已推出：调用方拿到回执之后不会再收到旧值。
- `nbook.bots` 的停止信号到时还没开始的头像写入（排着队的、请求体还没收完的）得 503 `unavailable`，不等前面的写入、不读完请求体；之后到的同样。已经开始的做完这一次（就位或失败）再停。改名在停止之后照通道的规则得 `unavailable`。
- 启动时后台任务读完记录之后算出每个 bot 的头像版本；这之前 `list()` 是空表，不会交出没算过的版本。
- 启动时后台任务先按删除标记收拾上次没删完的 bot（输出 23），再交出列表、持有主对话；读完 bot 记录之后读置顶记录：读完之前 `list()` 的 `pinnedAt` 都是 null、`setPinned` 等它，读到置顶时推一次 `botsChanged`。
- `create`、`remove`、`setProfile`、`setPinned` 交回成功时，`list()` 已是新值、`botsChanged` 已推出，同改名：调用方拿到回执之后不会再收到旧值。
- 删除与主对话：删除第 5 步之前已经开始的 `ensureMain` 先做完，第 5 步排在它后面放掉持有；第 5 步之后的 `ensureMain` 得 `unknown-bot`，主对话的 `session-busy` 重试随之取消。删除交回之后不会再持有这个 bot 的主对话。
- 删除与头像写入：删除第 2 步之前排着的头像写入先做完；第 2 步之后到的等删除，删除做完得 404 `unknown-bot`，提交点之前失败的照常做。
- 删除与改名不互相等待：第 5 步之后开始的改名得 `unknown-bot`；之前已经在写的改名可能照常交回成功，这时列表里已经没有这个 bot。
- `nbook.bots` 的停止信号到后，建、删、置顶这一条不再开始下一个：停止开始之后、停完之前到的调用得通道的 `unavailable`，停完、服务撤回之后得 `not-provided`；已经排着或在途、因停止放手的得 `provider-error`（`unavailable` 是通道的码，处理里交不出，同 [`main-conversation.md`](main-conversation.md) 停止时的 `ensureMain`）。在途的新建每试一个 id 之前看信号，已停止就放手、不建；在途的删除在提交点之前看到信号就放手，bot 原样；在提交点之后看到的只把 bot 从 `list()` 里拿掉（第 5 步，不再停运行，`nbook.agent` 也在停），磁盘上的第 6–8 步留给下次启动。服务端的停止等这一条在途的那一步做完，再等头像写入（上面一条）。

## 副作用与数据

- **bot 目录的位置整批改了：** 本 Spec 里所有 `<状态根>/bots/…` 的路径（含不带 `<状态根>/` 前缀的 `bots/…` 写法；bot 目录、暂存目录、头像写入的暂存文件、墓碑、建 bot 与分配 id 时读的容器目录）在迁移 0001 之前的版本里都是 `<状态根>/user/bots/…`，同一批文件也是 `user://bots/…`；现在在状态根下的 `bots/`，不再属于 `user://`，`user://bots/…` 不再是这批文件的别名。旧位置的数据由迁移 0001 在启动时搬过来（[`runtime/state-migrations.md`](../runtime/state-migrations.md) 输出 10、11）；业务代码只认新位置，不兼容旧位置。
- bot 记录在 `nbook.bots` 的插件存储里（应用级，不按作品），记录格式版本 1，不认识的版本不改写。改名不改记录的格式版本。
- bot 目录 `<状态根>/bots/<bot id>/`：`persona.md`、`avatar.<扩展名>`、`memory/`；暂存目录 `<状态根>/bots/.staging-<随机>/`。用户头像 `avatar-user.<webp|png|jpg>`，至多一个；头像写入的暂存文件 `<状态根>/bots/.upload-<随机>`，写完改名或失败时删掉，启动时把留下的 `.upload-*` 删掉。
- 主对话存在 `nbook.agent` 的会话库里（[`agent/sessions.md`](../agent/sessions.md)）。
- 删除标记 `<bot id>/.removed.json`：删除的提交点写下（有创建凭据时由 `.created.json` 改名而来），启动时只看在不在。墓碑 `<状态根>/bots/.removed-<bot id>/`：人设、记忆、头像与凭据原样留着；以 `.` 开头，启动时不当成 bot 目录、不报 `bots.directory-unknown`，不挂 `bots://`，头像路由不认；不清理，只增不减（已知限制，见“目标与非目标”）。删除不动 `nbook.agent` 的会话库：主对话日志与子会话原样留着。
- 置顶记录 `bots-pinned`：`nbook.bots` 插件存储里的应用级记录（不按作品），格式版本 1，按 bot id 记置顶值；读不懂的在下一次写入时重写（输出 24）。没有这条记录就是没有置顶。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `unknown-bot` | 没有这个 bot | 重新 `list()` |
| `bots.preset-invalid`（诊断） | 预设的文件不合，不可用 | 插件作者按原因改 |
| `bots.default-preset-missing`（诊断） | 缺省预设不可用，没有建 bot | 查 `nbook.bots` 的安装 |
| `bots.record-unreadable`（诊断） | bot 记录读不懂（读到的、或建 bot 写记录时碰到的） | 查状态根；不自动重建 |
| `bots.avatar-stale-upload`（诊断） | 头像写入的暂存文件（`<状态根>/bots/.upload-*`，不在 bot 目录里）删不掉：启动时清理留下的删不掉，或写入失败、取消后删不掉 | 查状态根的权限；不影响头像 |
| `bots.avatar-undo-failed`（诊断） | 换头像删旧扩展名失败、撤回新文件也失败 | 头像按实际在的文件算；查状态根 |
| `bots.avatar-unreadable`（诊断） | 头像文件在、读不了 | 这个 bot 的头像版本为 null（按取不到算），别的照常；查文件权限 |
| `bots.avatar-request-failed`（诊断） | 服务端与浏览器都用这一个码。服务端：停止时被拒的头像写入，之后处理以错误结束；浏览器：头像请求发不出去，或头像路由交回认不出的失败码 | 无需处理；浏览器那边头像照旧 |
| `bots.avatar-receipt-unreadable`（诊断，浏览器） | 头像写入成功，但回执里读不出头像 | 无需处理：头像跟着 `botsChanged` 换 |
| `bots.avatar-write-failed`（诊断） | 头像写入失败，带完整路径与原因 | 查 bot 目录的权限与磁盘 |
| `bots.directory-unknown`（诊断） | bot 目录在、记录不在，又没有读得懂的创建凭据 | 查状态根；不自动登记 |
| `bots.create-failed`（诊断） | 建 bot 没做成：`<bot id>/` 已经在了（不覆盖），或记录没写下；`create` 复制或就位出错时同样写，带完整路径 | 查状态根；下次启动再试 |
| `bots.record-failed`（诊断） | 插件存储读写失败（区别于读不懂） | 查存储；下次启动再试 |
| `bots.start-failed`（诊断） | 后台任务出了意外的错（例如复制预设文件时读写出错） | 按诊断里的原因查；下次启动再试 |
| `bots.builtin-missing`（诊断） | 应用的安装里没有 `nbook.bots` 的内置资源目录，缺省预设随之不可用 | 查安装 |
| `bots.lyra-persona-unreadable`（诊断） | 星璃岗位自带的人设文件（缺省预设的人设文件）读不到，（planned）带原因（输出 3） | 查安装；bot 的主对话不受影响，书里的会话没有这份人设 |
| `invalid-name` | `rename` 的名字去掉首尾空白后是空的、超过 40 个字符或含控制字符；`create` 同样 | 改名字再提交；“Bot”页在失败原因一行写出，新建窗口写在状态行 |
| `storage-failed` | `rename`、`setProfile` 时插件存储写不了或记录读不懂，名字与岗位不变；`remove`、`setPinned` 同样，什么都不改；`create` 时 `list()` 不变，目录已就位的下次启动补出这个 bot（输出 21） | “Bot”页写原因；查存储后重试 |
| `busy` | `setProfile` 时有一场聊天正在回复或等审批 | “Bot”页写原因；等它说完或先停下再换 |
| `bot-unavailable` | `setProfile` 要换的岗位不能用，详情同主对话的不可用 | “Bot”页写原因；先修好那个岗位或换别的 |
| `switch-failed` | `setProfile` 时主对话换不过去，详情 `{code}`；什么都没变 | “Bot”页写原因；重试 |
| `bots.main-profile-not-switched`、`bots.chat-profile-not-switched`（诊断） | 某场聊天还用着旧岗位，带会话与码 | 无需处理：下次打开再换 |
| `unknown-preset` | `create` 的预设此刻不可用（撤回了或文件不合） | 重新取 `presets()` |
| `create-failed` | `create` 没做成：分配不出 id（输出 22）或复制、就位出错；详情 `{detail}`。远程方法的码，区别于启动时的诊断 `bots.create-failed` | 告诉用户原因；查状态根后重试 |
| `last-bot` | 要删的是最后一个 bot | 不能删；先新建一个 |
| `remove-failed` | 删除在提交点之前失败（输出 23），详情 `{step, detail}`：`abort` 是停不下在跑的一轮，`mark` 是写不下删除标记；bot 原样可用 | 告诉用户原因；`abort` 可等这一轮结束或手动停下后重试 |
| `bots.remove-failed`（诊断） | 删除在提交点之后某一步没做成（带 bot id 与步骤），或启动时有删除标记的 bot 删不掉记录、有会话退役不了、改不成墓碑 | 查插件存储与状态根；下次启动接着做 |
| `bots.main-retire-failed`（诊断） | 删除第 5 步主对话退役不了，带码 | 无需处理：下次启动再退役 |
| `bots.session-retire-skipped`（诊断） | 删除时会话打不开或不是 `nbook.bots` 的，没有退役，带会话 id 与码 | 无需处理 |
| `bots.session-work-left`（诊断） | 删除时会话派出去的有停不下的，带会话 id 与它们的 id | 去后台任务清单停下 |
| `bots.remove-mark-unreadable`（诊断） | 启动时查不清某个 bot 目录有没有删除标记（权限、I/O），带 bot id 与错误码：这次跳过这个目录，已登记的照旧交出，未登记的不登记 | 查目录权限；下次启动再查 |
| `bots.remove-mark-failed`（诊断） | 删除时写不下删除标记（提交点之前），带完整路径与原因；回执是 `remove-failed`，bot 原样 | 查 bot 目录的权限与磁盘后重试 |
| `bots.removed-recovered`（诊断，info） | 启动时做完了上次没删完的 bot | 无需处理 |
| `bots.pinned-unreadable`（诊断） | 置顶记录读不懂，当成没有置顶 | 下一次置顶或取消时重写；无需处理 |
| `bots.pinned-failed`（诊断） | 置顶记录读不了，当成没有置顶 | 查插件存储 |
| `invalid-upload`（400） | 换头像的请求不是 multipart 表单或没有 `file` | 调用方修正请求 |
| `too-large`（413） | 换头像的文件超过 1 MiB | 缩小后再传（“Bot”页传的是 256×256 的小图，正常碰不到） |
| `unsupported-type`（415） | 换头像的文件不是 PNG、JPEG、WebP | 换格式 |
| `write-failed`（500） | 头像文件写不进、改名或删除失败（头像照旧，部分删除见开头的已知限制）；记录读不到；bot 目录不是真实目录 | 查 bot 目录的权限与磁盘后重试 |
| `unavailable`（503） | `nbook.bots` 正在停止，头像写入没有开始；停止开始之后、停完之前到的建、删、置顶（通道交回；已排着或在提交点之前放手的得 `provider-error`，“时序与寿命”） | 服务端起来后重试 |
| `cross-site`（403） | 别的网页来的头像写入（宿主先拦下的不允许的来源是 403 `origin-not-allowed`） | 不处理 |

## 边界与兼容

- 公开接口：贡献点 `bots.presets` 的声明形状、远程服务 `nbook.bots/bots` 版本 9（输出 7）、Profile `nbook.bots.companion`；头像路由的 `PUT`、`DELETE` 与它们的回执与失败码（输出 11、12），设置分区 id `nbook.bots`（输出 14）；预设头像路由（输出 20），删除标记与墓碑的文件名（输出 23）、置顶记录 `bots-pinned` 的格式（输出 24）；插件 SDK 的子路径 `/bots`（“输入与前置条件”），它是 `engines.neurobook` 兼容范围内的承诺，只放 `botPreset`、`BOT_PRESETS_POINT` 与 `BotPresetDeclaration`，字段以后加要在宿主特性里登记 `bots.presets/<字段>`。
- 信任边界：浏览器是用户本人；远程方法不收会话身份。头像写入只认同源页面：跨站的请求拒绝，类型按文件内容判定，大小在接收时限住。

## 验收与 Smoke

1. 全新的状态根启动：建出 bot `lyra`，目录里有 `persona.md` 与头像（还有空的 `memory/`），`list()` 里它的主对话是 `none`；再启动不再建、不覆盖 `persona.md` 的改动。改名之后、写记录之前进程被杀：下次启动照凭据补写记录，不再复制，没有第二个 bot；同一处放一个没有凭据的 `lyra/` 目录时不登记、有诊断。缺省预设的头像不在了：已有的 bot 照常持有主对话。安装包形态（解出的应用包）里同样建得出来。
2. 经真实的插件安装装一个第三方插件，带一个合法的预设和一个人设文件越出插件包的预设：合法的可用，越界的有诊断，缺省 bot 照常建。
3. 真实浏览器、打开作品的窗口：设置里打开“Bot”页，把名字改成“小璃”并回车，消息视图头像列与面板头随即写“小璃”；上传一张 1200×800 的 PNG，在“调整头像”里拖到右边、放大到 2 倍后“使用”，bot 目录里出现 256×256 的 `avatar-user.webp`，消息视图里的头像换成新图（地址带新的版本）；“恢复预设头像”后 `avatar-user.*` 不在、头像回到预设；在页面上把审批模式改成“执行前先问”，对话里的审批模式控件随即是“执行前先问”，再在对话里把审批模式改成“都放手”，页面上随即是“都放手”；点“看这个岗位”，同一页下面“岗位”一组里点开了“星璃”。重启服务端后名字与头像照旧。
4. 真实浏览器、书房：点齿轮打开设置，“Bot”页列出、可用，有身份、岗位与“想改稿子时”，没有“人设与记忆”；名字改空后失去焦点，框里回到原名、没有请求；选一个 30 MiB 的文件，不开“调整头像”，失败原因一行写明太大。
5. 真实内核与 `nbook.agent`：状态根里预先放一个主对话 `bot-lyra-2` 与一个 `bots/lyra-3/` 目录，从缺省预设新建两次，得 `lyra-4`、`lyra-5`，名字都可以是“星璃”。删掉还没开过主对话的 `lyra-5`，再新建不得 `lyra-5`。删除 `lyra-4`：`list()` 里没有它，目录成了墓碑，`bots://lyra-4` 是 `not-found`，主对话日志的字节不变；重启后不复活。主对话里有一轮由用户经远程发话开启、正在跑时删除：这一轮先停下，再删。删到只剩一个时得 `last-bot`。停不下与写不下删除标记时得 `remove-failed`，bot 照样能 `ensureMain`；提交点之后删记录失败时交回成功、`list()` 没有它，重启后删完、不交出。写下删除标记之后、删掉记录之后各造一次进程被杀，重启后都是已删除。置顶一个、重启后还在；删掉它之后置顶记录里的残项不交出。
6. 真实浏览器：“Bot”页点“添一位”，窗口的名字框是“星璃”，改成“小星”后新建，那一排末尾出现“小星”并选中；点“删掉小星…”，确认框写着会先停下，确认后那一排没有它、选中第一个；只剩一个 bot 时删除按钮点了不开确认框。
7. 真实浏览器：消息视图开着新建的 bot 的主对话时，在设置里删掉她：消息视图回到“选一个 bot 开始聊天”；重启服务端、重新加载页面后恢复上次停在的会话，盖“找不到这个 bot。”，不能发话。
8. **从旧位置升级。** 状态根是旧版本留下的布局（bot 目录在 `user/bots/`，含缺省 bot、用户改过的人设与记忆、一个删除 bot 留下的墓碑与一个 `avatar-user.png/` 残留目录）：起服务端，迁移 0001 之后 `list()` 里有缺省 bot，`bots://lyra/persona.md` 读得到、头像路由 200，改过的人设与记忆逐字节在原处，墓碑不进 `list()`、不挂 `bots://`，`user/bots` 不在，bot 插件没有在旧位置建空容器；迁移失败（例如 `user/bots` 与非空的 `bots` 并存）时服务端不启动，不会出现“bot 登记着、文件找不到”（[`runtime/state-migrations.md`](../runtime/state-migrations.md) 验收 1、3）。
9. **书里的星璃会话。** 真实内核与 `nbook.agent`：在有主项目的作品里新建 Profile 为 `nbook.bots.companion` 的普通会话：第一次请求的系统块有 `meta_thinking`、`meta_daily`、`meta_format`、`lyra_persona`（内容是缺省预设的人设文件）与 `project://`，没有 `meta_memory`、槽 `persona` 的内容与 `slot-unplaced`；`read bot://persona.md` 得 `no-owner-root`。没有主项目的会话里没有 `project://` 的那句，也没有 `writing`。
10. **同 key 升版本后已有主对话照常。** 旧版本的岗位 Profile 写下的主对话，同一个状态根用新版本重新持有：照 [`main-conversation.md`](main-conversation.md) 验收 8；另外，第一次请求的系统块有 `meta_memory`、没有 `lyra_persona`（人设槽里仍是 bot 目录里那份），请求里有表情包列表；`nbook.agent.rules` 在 `/reload` 之前没有内容，`/reload` 之后读到 `user://AGENTS.md`；Profile 设置里这个 key 的模型、`profiles://nbook.bots.companion/` 下的文件原样在；fork 出的会话下次打开同样只多一条 `code-updated`。
11. **bot 主对话的 fork。** 建 bot 与主对话：系统块有 `meta_memory`、没有 `lyra_persona`，人设槽有内容。`fork` 主对话：fork 的系统块里人设只有槽里那一份、有 `meta_memory`、没有 `lyra_persona`；`reload` 之后槽清空、`lyra_persona` 出现、`meta_memory` 消失。另一例：建 bot 时 `persona.md` 写成空的，系统块里 `lyra_persona` 出现、`meta_memory` 仍在。

12. **第三方构建预设。** 一个第三方插件用 `botPreset` 声明预设，带头像、人设与有两个文件的记忆种子目录：`nbooke build` 成功，产物里有这些文件，清单的 `hostFeatures` 含 `bots.presets`，用这个产物作插件包装上后 `presets()` 里有它。分别造这些坏输入，构建都失败并写明预设 id 与字段：缺头像、人设越出插件包、名字首尾有空白、预设 id 不以插件 id 开头、记忆种子是空目录、种子里有 `node_modules` 目录下的文件、同一预设 id 两份声明；产物里已有同路径文件时，字节相同通过、不同失败。
13. **构建与运行时同一份规则。** 同一张坏输入表（缺文件、越界、链接、扩展名、超限、名字与路径形态）分别喂给构建与运行时的核对，两边都判不可用、字段一致；表里只在构建时才判的几条（输出 28）不喂运行时。
14. **命令返回值读不懂。** 见 [`agent/conversation.md`](../agent/conversation.md) 输出 69；这里的作者场景是：示例 bot 插件的斜杠命令返回读不懂的效果时，用户看到“结果没有显示”并被指向检查或更新插件，服务端诊断写明命令名与摘要。
15. **通用预设。** 真实内核与 `nbook.agent`：从预设“助手”新建 bot，bot 目录里有头像与“相处方式”人设，记录的 `profile` 是 `nbook.bots.general`；它的主对话第一次请求的系统块不含“写作助手”“Master”，有人设槽的内容与记忆引导；`presets()` 依次是星璃、助手、第三方预设；再建一个同名的“助手”成功；书里新建 Profile 为 `nbook.bots.general` 的普通会话，有审批行。安装包里 `package/bots/general/` 下有头像与人设。真实浏览器：“Bot”页新建窗口出现单选组，缺省选中星璃、名字框预填“星璃”，切到“助手”后预填“助手”。

Smoke：`packages/neuro-book/src/plugins/bots/` 的插件测试；验收 3、4 是 `e2e/bot-settings.e2e.ts`。验收 5 是插件测试，验收 6 是 `e2e/bot-settings.e2e.ts`，验收 7 是 `e2e/bots-chat.e2e.ts`。

## 实现合同

- **公开入口**：`nbook/plugins/bots/shared/contracts`（贡献点 `presetsPoint` 与 `BotPresetDeclaration`、远程合同 `botsContract` 与 `BotItem`、`COMPANION_PROFILE`、`mainSessionId`；声明形状、名字规则、文件上限与 `botPreset` 助手定义在叶子 `nbook/plugins/bots/shared/preset`，`contracts` 原样再导出，插件 SDK 的 `/bots` 只再导出它）；构建核对与运行时共用叶子 `nbook/plugins/bots/backend/preset-files`（文件核对，失败时带字段名），插件 SDK 的构建（`plugin-sdk/bots-build.ts`）依赖这两个叶子，不依赖 `botsContract`；星璃岗位 Profile 读人设与记忆槽有没有内容，只经 `nbook/plugins/bots/backend/memory-contract` 的 `memoryContract`（扩展 `nbook.bots.memory` 的读取导出 `persona`、`memory`，以 `optional` 依赖读，[`memory.md`](memory.md) 输出 5）。
- **owner 与依赖方向**：`nbook.bots` 的服务端入口（`backend/plugin.ts`）持有预设表、bot 记录与创建流程、主对话的持有与远程服务；经 `agentKey` 用 `nbook.agent`，经插件存储记 bot 记录，经平台的插件包查询找第三方预设的文件；`nbook.agent` 不依赖 `nbook.bots`，会话头的 `owner` 只是它给归属插件留的一个字段（[`agent/sessions.md`](../agent/sessions.md) 输出 23）；岗位 Profile 在这个服务端入口交出，依赖 `nbook.agent` 的 `shared/contracts`（工具清单、模式扩展与规则扩展的 id），不 import `memory.ts` 的实现。
- **关键不变量**：
  - 激活里不读写会话、建 bot 先暂存后就位：后台任务从自己的缺省预设声明交到接收方时开始，建 bot 与核对文件都在它里面；建 bot 先在暂存目录里做完全部复制、写下创建凭据，再改名成 `<bot id>/`，最后写记录并读回，任何一步之后被杀，下次启动都能补完或不登记，不留两份（输出 4、5，`bots.test.ts`“bot 输出 5”、`backend/service.test.ts`）；删除以写下删除标记为提交点，之前出错 bot 原样、之后每步出错只写诊断、照样往下，被杀后下次启动按标记收拾，建、删、置顶在服务端排成一条（输出 23、25，`bots.test.ts`“新建与删除 bot”、`backend/service.test.ts`）。
  - 预设的文件核对按代次：撤回之后才查完的结果作废，不复活、也不盖掉同一个 id 后来发布的那份（输出 1，`backend/presets.test.ts`）。
  - 记录读不懂（损坏、版本不认识、bot id 不合规则）时整份当读不懂：不建新的、不登记、不改写原数据（输出 6，`bots.test.ts`）；停止信号一到就封住：不开始新的工作、不排重试，迟到交回的持有立即放掉（“时序与寿命”，`backend/main.test.ts`）。
  - 头像写入：先整个写进暂存文件（`bots/.upload-*`）再改名就位，路由读不到半个文件，失败时用户头像仍是写之前的样子；同一个 bot 的头像写入排队、一个一个做，改名与头像写入互不等待；改名、换头像、恢复预设头像的回执交回时，`list()` 与 `botsChanged` 已是新值（输出 10–13、“时序与寿命”，`backend/avatar.test.ts`、`bots.test.ts`“bot 的改名与头像”、`backend/service.test.ts`）。
  - 星璃岗位的哪些节出现，只看人设槽与记忆槽此刻有没有内容，不看会话有没有归属：bot 主对话的 fork（没有归属、沿用快照）里只有一份人设，槽清空后换成岗位自带的人设（输出 3，`bots.test.ts`“星璃岗位”的验收 11 与“读取导出”用例）；提示词与声明的改动只靠升 `version`、key 不换，已有 bot 与主对话下次打开时由内核写一条 `code-updated`、数据不动（输出 3 的“同 key 升版本”，`bots.test.ts` 的验收 10，旧版本由 `backend/testing/legacy-companion.ts` 写日志）。

## 证据

- 批准依据：[提案：NeuroBook 的 bot](../../proposals/neurobot.md)（2026-11-18 接受）第四节第 3、4、12 小节与 2026-11-19 的决策记录；[w00043 t06](../../../.agents/works/w00043-neurobot/tasks/t06-main-conversation/README.md) 的决定与设计审查的处理；开发者 2026-11-20 批准晋升为 `implemented`，逐句核对后晋升（[核对处理](../../../.agents/works/w00043-neurobot/tasks/t06-main-conversation/evidences/promotion-check-disposition.md)）；岗位 Profile 装日程工具（输出 3，planned）见提案 2026-11-18 的决策记录与 [w00043 t10](../../../.agents/works/w00043-neurobot/tasks/t10-schedule/README.md)。“Bot”页、改名与换头像（输出 9 的用户头像句、输出 10–19、验收 3、4）：开发者 2026-11-30 定的范围与评审板第 1 轮的决定（[w00043 t21](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/README.md) 的“决定”），开发者 2026-12-02 批准晋升，逐句核对见 w00043 t21 的 [`evidences/promotion-check-back.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-check-back.txt)、[`promotion-check-front.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-check-front.txt)，补测见 [`promotion-tests-back.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-tests-back.txt)、[`promotion-tests-front.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-tests-front.txt)。人设与记忆做成官方槽位、岗位 Profile 的模板摆好两个槽（输出 3）、没有种子时建空的 `memory/`（输出 5 与验收 1）见 [`memory.md`](memory.md) 的批准依据；bot 必须能用它的 Profile（输出 6、输出 7 的版本 5、输出 17 的 `bot-unavailable` 一句）见 [`main-conversation.md`](main-conversation.md) 的批准依据；这几处开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。新建、删除与置顶（输出 7 的版本 6 与次序、输出 20–26、状态表的“已删除”、“时序与寿命”与失败表的新行、验收 5–7）：开发者 2026-12-02 的决定（[w00043 t30](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/README.md) 的“决定”1–9）与 [t30 计划](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/plan.md)第 3 稿；提案第三节把新建与删除 bot 列在“多 bot”路线里，见提案 2026-12-02 的决策记录；开发者 2026-12-03 批准晋升，逐句核对见 w00043 t30 的 [`evidences/promotion-check-back.txt`](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/evidences/promotion-check-back.txt)、[`promotion-check-front.txt`](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/evidences/promotion-check-front.txt)，补测见 [`promotion-tests.txt`](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/evidences/promotion-tests.txt)。bot 目录从 `user://` 搬到状态根下的 `bots/`（副作用与数据的第一条、目标与非目标里头像残留目录的一条、验收 8）：开发者 2026-12-01 在 [w00043 t09 的设计](../../../.agents/works/w00043-neurobot/tasks/t09-bot-memory/README.md)里的决定与 [w00043 t27 的“决定”](../../../.agents/works/w00043-neurobot/tasks/t27-state-migrations/README.md)1 至 3（开发者的）：兼容旧设计的搬迁不写进业务代码，由统一的状态迁移做；残留的 `avatar-user.*` 目录改名、不删（按推荐，开发者没另说）。
- 批准依据：第三方作者的预设构建、核对与 `/bots`（输出 27–29、验收 12–14）依据开发者 2026-12-12 在 [w00043 t37](../../../.agents/works/w00043-neurobot/tasks/t37-plugin-author-bots/README.md) 的决定与[作者体验报告](../../../.agents/works/w00043-neurobot/research/2026-12-12-bot-experience/author.txt)。
- 批准依据：星璃岗位（输出 2、3 的各段、输出 17 的“星璃”、验收 3 的名字、验收 9–11、失败表的 `bots.lyra-persona-unreadable`）依据开发者 2026-12-03、2026-12-07 在 [w00043 t31](../../../.agents/works/w00043-neurobot/tasks/t31-lyra-profile/README.md) 的决定。
- 批准依据：“Bot”页的一排 bot 与一张详情卡、岗位接在同一页、右键菜单撤掉（输出 14、17、18、26，验收 3、4、6 的说法）：开发者 2026-12-22 对设置定稿 `set-rest` v5 的答复（“整体过八页”），经 Orca 协调者转达（[w00066 t15](../../../.agents/works/w00066-workbench-redesign/tasks/t15-ide-finish/settings-impl.md)）。
- 批准依据：输出 7 的版本 7依据开发者 2026-12-13 在 [w00043 t36](../../../.agents/works/w00043-neurobot/tasks/t36-bot-health-and-approval/README.md) 的决定 1–4 与两轮实现审查的处理。
- 批准依据：通用预设“助手”与通用助手岗位（输出 2、3 的两处补充、输出 20 的排序、输出 26 的新建窗口、输出 30 至 32、验收 15）依据开发者 2026-12-14 在 [w00043 t38](../../../.agents/works/w00043-neurobot/tasks/t38-bot-onboarding/README.md) 的决定 1 至 9（决定 3：通用预设叫“助手”；决定 4 经设计审查改为岗位不设 hidden；决定 8：头像取草稿 a，圆角对话气泡里三个点），逐句核对见 [`promotion-check.txt`](../../../.agents/works/w00043-neurobot/tasks/t38-bot-onboarding/evidences/promotion-check.txt)。
- 批准依据：输出 17 的审批模式两档依据开发者 2026-12-25 的决定（解除 Agent 与 Bot 的多余限制，“全套放开”），经 Orca 协调者转达。
- 实现入口：[`backend/plugin.ts`](../../../packages/neuro-book/src/plugins/bots/backend/plugin.ts)（服务端入口、远程服务）、[`backend/bots.ts`](../../../packages/neuro-book/src/plugins/bots/backend/bots.ts)（启动与 bot 列表）、[`backend/create.ts`](../../../packages/neuro-book/src/plugins/bots/backend/create.ts)（建 bot 与创建凭据）、[`backend/presets.ts`](../../../packages/neuro-book/src/plugins/bots/backend/presets.ts)（预设的文件核对）、[`backend/store.ts`](../../../packages/neuro-book/src/plugins/bots/backend/store.ts)（bot 记录）、[`backend/pinned.ts`](../../../packages/neuro-book/src/plugins/bots/backend/pinned.ts)（置顶记录）、[`backend/main.ts`](../../../packages/neuro-book/src/plugins/bots/backend/main.ts)（主对话的持有；删除时停下运行与放掉持有）、[`backend/profile.ts`](../../../packages/neuro-book/src/plugins/bots/backend/profile.ts)（岗位 Profile）、[`backend/memory-contract.ts`](../../../packages/neuro-book/src/plugins/bots/backend/memory-contract.ts)（读取导出的契约）、[`builtin/lyra/persona.md`](../../../packages/neuro-book/src/plugins/bots/builtin/lyra/persona.md)（缺省预设的人设文件）、[`shared/contracts.ts`](../../../packages/neuro-book/src/plugins/bots/shared/contracts.ts)；换头像与改名、“Bot”页：[`backend/avatar.ts`](../../../packages/neuro-book/src/plugins/bots/backend/avatar.ts)（头像路由的读写与排队）、[`web/plugin.ts`](../../../packages/neuro-book/src/plugins/bots/web/plugin.ts)（分区声明与页面入口）、[`web/page-host.ts`](../../../packages/neuro-book/src/plugins/bots/web/page-host.ts)、[`web/settings-page.ts`](../../../packages/neuro-book/src/plugins/bots/web/settings-page.ts)（页面模型）、[`web/avatar-http.ts`](../../../packages/neuro-book/src/plugins/bots/web/avatar-http.ts)、[`web/avatar-crop.ts`](../../../packages/neuro-book/src/plugins/bots/web/avatar-crop.ts)、[`web/failure-text.ts`](../../../packages/neuro-book/src/plugins/bots/web/failure-text.ts)、[`web/memory-actions.ts`](../../../packages/neuro-book/src/plugins/bots/web/memory-actions.ts)、[`web/components/BotSettingsPage.vue`](../../../packages/neuro-book/src/plugins/bots/web/components/BotSettingsPage.vue)、[`BotStrip.vue`](../../../packages/neuro-book/src/plugins/bots/web/components/BotStrip.vue)（顶上一排 bot 与右键菜单）、[`NewBotDialog.vue`](../../../packages/neuro-book/src/plugins/bots/web/components/NewBotDialog.vue)、[`BotIdentity.vue`](../../../packages/neuro-book/src/plugins/bots/web/components/BotIdentity.vue)、[`BotMainGroup.vue`](../../../packages/neuro-book/src/plugins/bots/web/components/BotMainGroup.vue)、[`BotMemoryGroup.vue`](../../../packages/neuro-book/src/plugins/bots/web/components/BotMemoryGroup.vue)、[`AvatarCropDialog.vue`](../../../packages/neuro-book/src/plugins/bots/web/components/AvatarCropDialog.vue)
- 合同测试：[`bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)（真实内核与 `nbook.agent`，输出 1–7、20–25 与验收 1、2、5）、[`backend/presets.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/presets.test.ts)（输出 1）、[`backend/service.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/service.test.ts)（输出 4、21–25、时序与寿命）、[`backend/main.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/main.test.ts)（停止的先后、删除时停下运行与放掉持有）、[`backend/pinned.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/pinned.test.ts)（输出 24 的置顶记录）；星璃岗位（输出 2、3 的各段、验收 9–11）：`bots.test.ts` 的“星璃岗位”一组与“读取导出”用例（旧版本的岗位 Profile 由 [`backend/testing/legacy-companion.ts`](../../../packages/neuro-book/src/plugins/bots/backend/testing/legacy-companion.ts) 写日志），输出 17 与验收 3 的名字另见 `web/settings-page.test.ts`、[`e2e/bot-settings.e2e.ts`](../../../packages/neuro-book/e2e/bot-settings.e2e.ts)；输出 3 的模板与两个槽、输出 5 的空 `memory/`、输出 7 的版本 5：`bots.test.ts`（“人设与常驻记忆”的验收 1、6，bot 验收 1，按版本 4 调得 `version-changed`）；输出 17 的 `bot-unavailable` 一句：[`web/settings-page.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/settings-page.test.ts)、[`bot-settings-page.dom.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/bot-settings-page.dom.test.ts)；输出 9 的用户头像句、输出 10–13、失败表的头像与改名诊断：[`backend/avatar.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/avatar.test.ts)（头像路由与输出 20 的预设头像路由）、[`shared/contracts.test.ts`](../../../packages/neuro-book/src/plugins/bots/shared/contracts.test.ts)（名字规则）、`bots.test.ts`（“改名与头像”）、`backend/service.test.ts`（时序与寿命）；输出 14–19、26：[`web/settings-page.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/settings-page.test.ts)、[`web/page-declaration.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/page-declaration.test.ts)、[`web/avatar-crop.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/avatar-crop.test.ts)、[`web/avatar-http.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/avatar-http.test.ts)、[`web/failure-text.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/failure-text.test.ts)、`web/bot-settings-page.dom.test.ts`、[`e2e/bot-settings.e2e.ts`](../../../packages/neuro-book/e2e/bot-settings.e2e.ts)（验收 3、4、6）、[`e2e/bots-chat.e2e.ts`](../../../packages/neuro-book/e2e/bots-chat.e2e.ts)（验收 7）；没有用例：失败表的 `bots.avatar-undo-failed`（真实运行时造不出，见 [`promotion-tests-back.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-tests-back.txt)）；输出 14 的导航顺序与窄于 600px 时收成下拉、输出 16 的回车与空格开菜单：`e2e/bot-settings.e2e.ts`（第二轮补测，见 [`promotion-tests-2.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-tests-2.txt)）；[`memory.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/memory.test.ts)
- 批准依据：几场聊天（输出 6 的逐项校验、输出 7 的版本 8）见 [`chats.md`](chats.md)；测试在 [`chats.test.ts`](../../../packages/neuro-book/src/plugins/bots/chats.test.ts)（“bot 记录”一组）与 `bots.test.ts`（按版本 7 调得 `version-changed`）。
- 第三方预设（输出 27–29、验收 12–14，w00043 t37 晋升）：实现在 [`plugin-sdk/bots-build.ts`](../../../packages/neuro-book/plugin-sdk/bots-build.ts)、[`backend/preset-files.ts`](../../../packages/neuro-book/src/plugins/bots/backend/preset-files.ts)、[`shared/preset.ts`](../../../packages/neuro-book/src/plugins/bots/shared/preset.ts)、[`src/sdk/bots.ts`](../../../packages/neuro-book/src/sdk/bots.ts)；测试在 [`plugin-sdk/build-plugin.test.ts`](../../../packages/neuro-book/plugin-sdk/build-plugin.test.ts)（bot 预设一组，含问题位置、二次构建、根目录文件）、[`plugin-sdk/bots-build.test.ts`](../../../packages/neuro-book/plugin-sdk/bots-build.test.ts)、[`plugin-sdk/pack.test.ts`](../../../packages/neuro-book/plugin-sdk/pack.test.ts)（仓库外用 SDK 包构建）、共用坏输入表 [`backend/testing/bad-presets.ts`](../../../packages/neuro-book/src/plugins/bots/backend/testing/bad-presets.ts)、示例场景 [`11-bot-preset.test.ts`](../../../packages/neuro-book/plugin-sdk/examples/scenarios/11-bot-preset.test.ts)；验收 14 的通用链路见 `agent/conversation.md` 验收 18。逐句核对见[核对记录](../../../.agents/works/w00043-neurobot/tasks/t37-plugin-author-bots/evidences/promotion-check.txt)，第三方冒烟见[冒烟记录](../../../.agents/works/w00043-neurobot/tasks/t37-plugin-author-bots/evidences/third-party-smoke.txt)。
- Smoke：[`bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)（真实内核、真实 `nbook.agent`、本机假端点）；验收 3、4、6：[`e2e/bot-settings.e2e.ts`](../../../packages/neuro-book/e2e/bot-settings.e2e.ts)，验收 7：[`e2e/bots-chat.e2e.ts`](../../../packages/neuro-book/e2e/bots-chat.e2e.ts)（真实浏览器）
