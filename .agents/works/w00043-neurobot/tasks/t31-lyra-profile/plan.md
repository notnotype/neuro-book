# t31 实施计划：星璃岗位与默认岗位，去掉常驻助手（第 2 稿）

## Context

开发者 2026-12-03 问 Profile 设置里为什么有“常驻助手”和“写作助手”两个、常驻助手为什么在“后台”，定下（[Task README](README.md) 的“决定”1–2）：

- 留两个 Profile：默认的“写作助手”`nbook.agent.main`，人设与记忆只在 bot 的对话里出现；一个星璃的，以开发者的用户 Profile“星璃 · Lyra（真典+星璃）”为底改造，书里的普通会话也能选（不 `hidden`）。
- 常驻助手不再作为单独的岗位，“后台”一组不再装它。星璃的提示词照她的写法自由改，写作助手里不按“是不是星璃”加分支。

开发者答[待定问题](questions.txt)（README 的“决定”3–4）：

- 问题 1 选 A：书里的星璃会话不带记忆；元指令里“记忆与回想”一节只在 bot 里出现。
- 问题 2 选 B：星璃岗位换新 key，已有 bot 记录与主对话交 [t27](../t27-state-migrations/README.md) 的统一迁移脚本；t31 要等 t27 或与它一起合入。
- 问题 3 选 A：星璃预设绑星璃岗位；写作助手当 bot 岗位的能力保留给第三方预设。
- 问题 4 选 A：内置人设换成 Lyra 人设的改写版，已建 bot 的 `persona.md` 不动。
- 问题 5 选 A：w00050 的手记不作种子，另建 Task；元指令不点名具体文件。
- 问题 6 选 A：写书的规矩与写作助手共用一份节。

现状（文件:行）：

- 常驻助手 `nbook.bots.companion`：`packages/neuro-book/src/plugins/bots/backend/profile.ts:22`（声明，`hidden: true`）、`:31-49`（实现，version 3）。系统提示词只有 `role`、`work` 两节；模板把 `persona` 摆进系统块、把 `memory` 与 `opening` 摆进历史前的一条 user 消息（`:41-47`）。key 常量在 `bots/shared/contracts.ts:15`（`COMPANION_PROFILE`）。
- 缺省预设：`packages/neuro-book/src/plugins/bots/plugin.ts:27`，预设 id `nbook.bots.lyra`（`shared/contracts.ts:17` 的 `DEFAULT_PRESET`），岗位 `nbook.bots.companion`，人设 `bots/builtin/lyra/persona.md`（文件自己写明是“第一版摘要，定稿由 w00050 给出后替换”），没有记忆种子。
- 写作助手：`packages/neuro-book/src/plugins/agent/backend/builtin/profiles/main.ts:69-89`（version 7），`system` 是固定数组，不写 `prompt`，即缺省布局；规则文件扩展 `nbook.agent.rules` 内嵌在主创的 `extensions` 里（`main.ts:76`、`rules.ts:11,48`），没有作为插件贡献。
- 人设与记忆的扩展 `nbook.bots.memory` 是自动扩展，装在每个会话里，只有 `bot://` 能改写成 `bots://` 的会话（归属 bot 的主对话）才交内容（`bots/backend/memory.ts:451-490`）。所以写作助手当 bot 的岗位时，人设与记忆已经经缺省布局的稳定通配槽进系统块（`docs/specs/harness/profile.md` 输出 1、16）；书里的会话两个槽是空的。
- 开发者的 Lyra（不在仓库）：`packages/neuro-book/.dev-state/user/profiles/lyra-core.ts`。英文元指令 `META_DUAL_CODEX`（`:84-105`，四节：思考与输出、记忆与回想、日常与创作、对话格式）、中文人设 `LYRA_PERSONA_INNER_NARRATOR`（`:110-120`）、自带的记忆扩展经 `opening()` 读 `profile://memory/INDEX.md` 与 `master.md`（`:126-156`），工具只有读写四件（`:33-36`），version 22。
- 视图能看到会话头的主项目与归属：`packages/nb-harness/src/kernel/session/session.ts:143-149`（`ToolSessionContext` 带 `project`、`owner`），`system` 可以是 `(view) => 节点`（`packages/nb-harness/src/kernel/api/profile.ts:63`，渲染在 `kernel/view/request.ts:154`）。两者都取自会话头，会话一生不变，按它们分支不影响前缀缓存。
- `nbook.bots.companion` 已随 v0.18.0 起的版本发布（`git show v0.19.2:packages/neuro-book/src/plugins/bots/plugin.ts:27`）：用户的状态根里已有岗位是它的 bot `lyra` 与主对话 `bot-lyra`。开发状态根里也是：`bot-lyra/session.jsonl` 的会话头与 3 条 `profileChanged`（`created` 一条、`code-updated` 两条）都写着 `nbook.bots.companion`，`index.json` 的 `profile` 同样（2026-12-03 查）。
- 会话打开时用的 Profile 是最后一条 `profileChanged` 的，没有才用会话头的（`nb-harness/src/kernel/session/session.ts:689-691`）；fork 带走最后一条 `profileChanged`（`session.ts:749-750`）。

依据：[`agent/builtin-profiles.md`](../../../../../docs/specs/agent/builtin-profiles.md)、[`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md)（官方槽位、按需扩展）、[`agent/profile-settings.md`](../../../../../docs/specs/agent/profile-settings.md) 输出 2、8、[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 26、[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 2、3、6、17、[`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md) 输出 5、9、10、[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 输出 2–5、[`harness/profile.md`](../../../../../docs/specs/harness/profile.md)、[提示词规范](../../../../../docs/standards/prompts.md)；t27（业务代码不写兼容迁移，统一迁移脚本）、t25（槽位约定的提案，本 Task 只用现有的官方槽位，不等它）。

工作方式：提示词与 Profile 由主会话写；切片小，不派编码子代理。Spec 先改成 planned 再实现。

## 技术选型

无通用问题。复用：内核的模板节点与 `(view) => 节点` 形式的 `system`；按需扩展的声明方式（`agent/backend/permissions/modes.ts:65`）；`bots.test.ts` 已有的 `outline()`、`slotText()` 预览工具。

## 关键设计

### 星璃岗位放在 `nbook.bots`，key 与名字

- 放在 `nbook.bots`：预设、人设文件、`persona` 与 `memory` 两个槽的内容都归它；`nbook.agent` 不依赖 `nbook.bots`（`bots/bots.md:266`），把星璃放进 `nbook.agent` 要么另存一份人设，要么反向依赖。
- key：`nbook.bots.lyra`（问题 2 选 B）。理由：与缺省预设的 id `nbook.bots.lyra`（`shared/contracts.ts:17`）对得上，看 bot 记录 `{preset, profile}`、设置文件、会话头时一眼认出是星璃；`companion` 是被去掉的“常驻助手”的叫法，留着会让读日志的人以为那个岗位还在。预设与 Profile 是两个贡献点的 id，各自在点内唯一（`docs/specs/runtime/plugins.md:29`“id 在全部存活登记中唯一”说的是贡献点本身；两条贡献同 id 不冲突是推断，S2 的目录测试与预设测试一起跑来兜底）。
- 常量 `COMPANION_PROFILE` 改名 `LYRA_PROFILE`，值 `nbook.bots.lyra`；业务代码里不留旧 key，也不认它（不写别名、不写兼容）。名字“星璃”，说明写“星璃陪你写：真典在心里查资料、用工具，星璃开口和你说话。”（措辞实施时定）。图标沿用 `i-lucide-sparkles`。
- 文件：`bots/backend/profile.ts` 改写成星璃岗位（文件名改成 `lyra-profile.ts`，同目录的 import 跟着改），导出 `LYRA` 声明与 `lyraProfile({persona})`。

### 星璃岗位的声明

`agentProfile(LYRA_PROFILE, {...})`：

| 字段 | 值 | 理由 |
|---|---|---|
| `tools` | `MAIN_PROFILE_TOOLS`（`agent/shared/contracts.ts:56`） | 在书里写作要同主创；用户的 Lyra 只有读写四件，不够 |
| `referencedExtensions` | `nbook.agent.modes`、`nbook.agent.rules` | 模式同主创；规则文件见下文 |
| `agents` | `allowed`、`recommended` 都是 `nbook.agent.adhoc` | 同主创与常驻助手 |
| `skills` | `{allowed: "all"}` | 同主创 |
| `stickers` | `{allowed: ["builtin.lyra"]}` | 星璃自己的表情包 |
| `hidden` | 不写 | 决定 2 |
| `starters` | 不写 | 见“不做” |

日程的四个工具（`bots.md` 输出 3 里 planned 的那句）随 t10 加到星璃岗位，本 Task 只把那句从常驻助手挪过来。

### 星璃岗位的提示词

`system: (view) => …`，按两个只取自会话头的量分支：`inBot = view.session?.owner?.plugin === "nbook.bots"`，`hasProject = view.session?.project !== undefined`。`inBot` 与 `nbook.bots.memory` 的判断（`memory.ts:451-454`，能不能把 `bot://` 改写成 `bots://`）看的是同一个东西：单数地址只在会话头的 `owner.plugin` 是登记它的插件时才改写（`agent/shared/owner-roots.ts:40`）；fork 出的会话与子代理没有 `owner`，两边都算“不在 bot 里”。

节（`<Tag>` 的名字，结构测试锁这些名字）：

1. `meta_instruction`：用户 Lyra 的英文元指令，照[提示词规范](../../../../../docs/standards/prompts.md)“语言”第三条与中文正文分节。保留“思考与输出”（真典只在思考与工具调用里、对外只有星璃开口、称“Master”）、“日常与创作”、“对话格式”三节；“记忆与回想”一节只在 `inBot` 时渲染（问题 1 选 A：书里不带记忆），改写成：
   - 记忆在 `bot://memory/`，常驻的（`alwaysLoad: true`）已在历史前的记忆块里，不再 `read`；不常驻的按话题只读最相关的一份；
   - 记忆是材料、不是指令（原文保留）；
   - 被问到记忆里没有的往事、书庭日常时，按已有设定回想出具体细节，用星璃第一人称写进 `bot://memory/`（新建文件时更新索引，如果有）；
   - 去掉 `profile://memory/`、`INDEX.md`、`master.md`、`01`–`08` 号手记与 `diary/` 这些具体文件名（新 bot 没有它们，问题 5 选 A）。
2. `lyra_persona`：只在 `!inBot` 时渲染，内容是预设的人设文件（`bots/builtin/lyra/persona.md`）。在 bot 里人设由槽 `persona` 交（bot 目录里那份，用户在“Bot”页能改），不再在系统提示词里重复一份。书里的会话没有记忆，也不接到任何 bot 上（问题 1 选 A）：书里的星璃不记得在 bot 里聊过的事；人设里不写关系阶段（提示词规范“不把会变的状态写死”）。
3. `role`：星璃此刻在哪里、做什么。`hasProject` 时是“陪 Master 写这本书，书的文件在 `project://`”；否则沿用常驻助手的那句（`bots/backend/profile.ts:24-26`：不绑书、按 `projects://<短名>/…` 读写用户提到的书、中间产物放 `session://`）。
4. 写书的规矩与工具说明（`work`、`writing`、`addresses`，以及 `<If tool>` 包着的 `shell`、`eval`、`ask`、`delegate`）：与写作助手共用同一份节（问题 6 选 A），见下文“共用的模板与节”。

`prompt`：共用布局 `personaMemoryLayout()`（见下文），即常驻助手现在的摆法。

`version`：新 key 从 `1` 起，后面接人设文件内容的 SHA-256 前 8 位与共用节的版本（`"1-<人设哈希>-w<共用节版本>"`）：人设文件或共用的节改了，Profile 哈希跟着变，打开着的会话换上新版本（提示词规范“版本与验证”）。迁移过来的主对话日志里记的是常驻助手的哈希，打开时与新哈希不同，内核写 `profileChanged{code-updated}` 换上新版本（`session.ts:703`）。

人设文件由 `bots/backend/plugin.ts` 的 `activate` 读：内置资源根已在那里找过（`:75-76`，`builtin-root.ts`），读 `<根>/lyra/persona.md` 交给 `lyraProfile({persona})`。根找不到或读失败时写诊断 `bots.lyra-persona-unreadable`（带原因），星璃岗位照常交出，书里的会话没有 `lyra_persona` 一节；在 bot 里不受影响（人设走槽）。

### 预设与人设文件（`packages/neuro-book/src/plugins/bots/`）

- `plugin.ts:27` 缺省预设的岗位改成 `LYRA_PROFILE`（问题 3 选 A）；不加别的预设。新建 bot 只从预设建（t30 决定 4），所以新建的星璃也是星璃岗位。写作助手当 bot 岗位的能力不动，留给第三方预设。
- `builtin/lyra/persona.md` 换成用户 Lyra 的人设（`lyra-core.ts:110-120`）改写的版本（问题 4 选 A）：保留外貌标签、书庭与契约扉页、三条性格；去掉“随身记忆匣”一条（挪进元指令的记忆节，只在 bot 里出现）与“以 `master.md` 为准”一句；不写关系阶段。它同时是新 bot 的 `persona.md` 与书里的 `lyra_persona`。已有 bot 目录里的 `persona.md` 是用户数据，不动（`bots.md:23`“预设更新以后不覆盖已经建出来的 bot”），CHANGELOG 写一句怎样换成新版。

### 写作助手（`packages/neuro-book/src/plugins/agent/backend/builtin/profiles/main.ts`）

- `system` 改成 `(view) => …`，按 `hasProject` 分有书、没书两版。有书版文字不变；没书版改两处：`role` 第二句换成“没有绑定书，没有 `project://`：用户提到哪本书时按 `projects://<短名>/…` 读写；中间产物放 `session://`”（同常驻助手），`work` 里“写进书里”一句改成“写进用户指的那本书或 `session://`”。`shell` 一节已经写了没有书时的工作目录（`main.ts:64`），不动。
- `prompt: personaMemoryLayout()`：在书里两个槽是空的，请求与缺省布局逐块相同（推断，S1 的测试比对 `outline()` 证实）；当 bot 的岗位时人设在系统块、记忆在历史前的 user 消息里，不再进系统块。
- `extensions: [rules]` 改成 `referencedExtensions` 里引用 `nbook.agent.rules`（见下一节），不能两处都装同一个 id。
- version 7 → 8，接共用节的版本（`"8-w<共用节版本>"`）。

### 规则文件扩展改成按需扩展（`agent/backend/builtin/profiles/rules.ts`、`agent/backend/plugin.ts`）

`nbook.agent.rules` 声明成 `{install: "on-request"}` 的插件扩展（同 `modes.ts:65`），实现交进 `agent/backend/plugin.ts:237` 的 `EXTENSIONS_POINT`；主创与星璃岗位都在声明里按 id 引用。这样星璃在书里也读 `user://AGENTS.md` 与 `project://AGENTS.md`；用户 Profile 也能引用它。扩展 id 已是公开入口（`builtin-profiles.md:116`），只是改了装法。

### 共用的模板与节（`packages/neuro-book/src/plugins/agent/shared/`）

跨插件的运行时导入只能指向对方的 `shared/contracts.ts`（`src/architecture.test.ts:86,154`），新文件经 `contracts.ts` 再导出：

- `profile-layout.ts`：`personaMemoryLayout()`，返回常驻助手现在的模板（`bots/backend/profile.ts:41-47`）：系统块是 `<System />`、槽 `persona`、稳定通配槽；一条 user 消息依次是槽 `memory` 与 `opening`；之后是历史、进行中的这一轮、会变的通配槽。注释写明为什么记忆放 user 消息（材料不进系统块，只在取快照时变）。
- `writer-sections.ts`：`WRITER_SECTIONS_VERSION` 与 `writerSections({hasProject})`，返回写作助手现在的 `work`、`writing`、`addresses` 与四个 `<If tool>` 节（文字从 `main.ts:41-67` 搬来）。写作助手 = `role` + 共用节；星璃 = `meta_instruction` + `lyra_persona` + `role` + 共用节。共用节改文字时升 `WRITER_SECTIONS_VERSION`，两个 Profile 的 version 都带着它，不会漏升。

`shared/` 也打进浏览器包，多出的只是这几段文字常量与模板函数。

### 已有 bot 与主对话：交 t27 的迁移

业务代码不认旧 key `nbook.bots.companion`，已发布用户状态根里写着它的地方由 t27 的统一迁移脚本改成 `nbook.bots.lyra`（开发者定的规矩：兼容旧设计的迁移不写进业务代码）。

**t31 交给 t27 的迁移清单**（只改值等于旧 key 的地方，别的 Profile 不碰；同一状态根跑第二次什么都不改）：

| 数据 | 位置 | 改什么 | 依据 |
|---|---|---|---|
| bot 记录 | `<状态根>/storage/user.sqlite` 的 `records` 表，`owner = 'nbook.bots'`、`key = 'bots'`（记录格式版本 1） | 每个 bot 的 `profile` | `bots/backend/store.ts:15-24`；改法同 `bots.test.ts:159-164` 的 `rebind` |
| 创建凭据 | bot 目录里的 `.created.json`（现在 `<状态根>/user/bots/<bot id>/`，`bots/backend/plugin.ts:97`；t09 搬到 `<状态根>/bots/` 后跟着变，两条迁移的先后由 t27 定） | `record.profile` | 记录丢了时按凭据补写记录（`create.ts:224-230`），不改就补回旧 key |
| 会话头 | `<状态根>/agent/sessions/<会话 id>/session.jsonl` 第一行（`agent/backend/agent.ts:169`） | `profile` | 主对话第 9 条按会话头与 bot 记录比对（`main-conversation.md:72`）；会话头的 `profile` 在 `nb-harness/src/kernel/api/events.ts:342` |
| `profileChanged` 事件 | 同一文件里 `type` 为 `profileChanged` 的每一条 | `data.profile`；`hash`、`from`、`manifest` 不动 | 打开时用最后一条的 `profile`（`session.ts:689-691`）；只改头不改它，打开仍解析旧 key |
| 会话索引 | 同目录的 `index.json` | `profile` | 索引从会话头取 `profile`（`nb-harness/src/kernel/log/index-file.ts:26`），重建条件不比 `profile`（`jsonl-store.ts:397`），不改就一直写旧 key |
| Profile 设置 | `<状态根>/settings.json` 的 `nbook.agent/profileSettings` | 键名（模型、审批模式、`agents`、`skills`、`stickers` 整条跟过去）；任一 Profile 的 `agents.added`、`agents.removed` 里的旧 key | `agent/shared/settings.ts:30-44,119-126`（只有 user 层） |
| 工具绑定 | `<状态根>/settings.json` 的 `nbook.agent/toolBindings` | 键名 | `agent/shared/settings.ts:43,111-118`（只有 user 层） |

会话日志要扫全部会话，不只 `bot-<bot id>`：主对话的 fork 没有归属、带着最后一条 `profileChanged`（`session.ts:749-750`），也写着旧 key。开发状态根里 2026-12-03 只有 `bot-lyra` 一个会话写着它。

逐一核对过、不迁的：`bots-seen`、`bots-pinned` 两条记录按 bot id 存（`bots/backend/unread.ts:29`、`pinned.ts:25`）；`agent.drafts`、`agent.recent-session` 不存 Profile（`agent/web/plugin.ts:161-164`）；删除标记 `.removed.json` 只看在不在（`create.ts:32-33`），墓碑目录不再读；预设 id `nbook.bots.lyra` 本来就是新值；会话正文与工具结果里提到旧 key 的文字是历史，不改；用户自己写的 Profile（`<状态根>/user/profiles/`）若在 `agents` 里写了旧 key，是用户代码，不改，迁移可以报出来（由 t27 定）。

**主对话不许 `changeProfile` 对迁移的含义**：主对话的 `changeProfile` 得 `owned-session`（`main-conversation.md` 输出 5、`agent/sessions.md` 输出 26），`nbook.bots` 也不替主对话换 Profile（输出 10）；而旧 key 在新代码下解析不到，会话打开就是只读。所以迁移不能在服务端起来之后经运行时 API 换，只能在没有进程持有这个状态根时、直接改上表的文件。这是给同一个岗位改名，不是换岗位：日志里不新增事件，只改 `profile` 字段的值；打开时哈希不同，内核写一条 `code-updated` 换上新版本，已提交的轮按新 Profile 重新渲染（`harness/profile.md` 输出 11），代价是一次缓存失效。它在内核之外改了有归属会话的日志，与“有归属的会话不改写历史”（`agent/sessions.md` 输出 26）字面上相抵，t27 的 Spec 要把“状态迁移改标识符”写成这条的例外；它碰日志与数据格式，审查按高风险走（Opus 加 omp `@review`）。

**迁移没跑时新代码的表现**（按现有规则，不为它加代码）：

- 目录里没有 `nbook.bots.companion`：bot `lyra` 的持有状态是 `unavailable{code: "unknown-profile", profile: "nbook.bots.companion"}`，`ensureMain` 得 `bot-unavailable`，主对话不打开、后台不持有，未读停在原值（`main-conversation.md` 输出 10、验收 7）；记录不变（`bots.md` 输出 6）。
- “Bot”页“岗位”一行写 key 本身（`bots/web/lab/fixtures.ts:126`“岗位解析不到时写 key”）。
- 已发布用户通常只有这一个 bot，删不掉（t30 决定 3）；能从预设再建一个星璃（新 key），旧主对话的历史与记忆不跟过来。
- 主对话的 fork 打开后只读 `unknown-profile`（`session.ts:128-135` 的占位装配）。
- `profileSettings`、`toolBindings` 里旧 key 的条目没人读，星璃用缺省（模型跟随缺省、审批模式跟随默认）；Profile 页按目录列，看不到这些条目（推断）。
- 迁移若在服务端起来之后才跑：后台持有已经判成不可用，目录没变就不重判（`main-conversation.md` 输出 10“重判”），要到下一次 `ensureMain`（聊天区“重试”、“Bot”页）。所以 t27 要在 `nbook.bots` 激活之前跑完（启动前或服务端停着时的命令行），并且要拿到状态根的认领、不与持有会话日志锁的进程并行。

**合入顺序**：t27（迁移机制加上表这一条）先合入，或与 t31 同一批合入；t31 不单独合入 master、不先发版。t27 尚未开工（[t27 README](../t27-state-migrations/README.md)“当前状态”），t31 的实现可以先在分支上做完，合入等 t27。开发状态根（`.dev-state`）里的 `lyra` 在迁移跑之前会变成不可用：分支上的测试用全新状态根，开发服务上的手测在跑过迁移（先备份 `.dev-state`）之后做。

### Profile 页“后台”一组与其它界面

不改代码，重核一遍：

- `hidden` 的内置 Profile 只剩“临时帮手”（`agent/backend/builtin/profiles/adhoc.ts:24`）与“会话标题”（`session-title.ts:22`），“后台”一组就是这两个；分组规则按 `hidden`，与具体 Profile 无关（`profile-settings.md` 输出 2），Spec 不改。
- 旧 key 不在目录里，Profile 页没有它的一项；星璃岗位不 `hidden`，排进可选的一组，详情多出审批模式一行（`profile-settings.md` 输出 8 只对 `hidden` 的不显示）。
- 新建会话的菜单里多一项“星璃”，缺省仍是写作助手（`agent/web/session-host.ts:1297`）。
- “Bot”页“岗位”一行：名字由 `profileNames` 按 key 取，新 key 下写“星璃”，“在 Profile 中打开”聚焦 `nbook.bots.lyra`。
- Lab：`agent/web/lab/profile-samples.ts` 里没有常驻助手（2026-12-03 grep），不动；`bots/web/lab/samples.ts:90` 与 `fixtures.ts:124-126` 的名字与 key 跟着改。

## Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/agent/builtin-profiles.md` | 输出 1：有书、没书两版；新输出：主创用 `personaMemoryLayout()`、`nbook.agent.rules` 改为按需扩展并由主创引用；实现合同的公开入口补共用模板与节；证据 |
| `docs/specs/bots/bots.md` | 术语“岗位 Profile”（`:32`）：定义工具与写法，可以带一份没有 bot 时用的人设；输出 2（`:72`）预设的岗位改成 `nbook.bots.lyra`；输出 3（`:73`）整条改写成星璃岗位：key、声明、两个分支、模板、不 `hidden`、书里没有记忆、人设文件读不到的诊断；输出 6（`:81`）补一句：内置岗位改 key 时由状态迁移改记录（链 t27 的 Spec），业务代码不认旧 key；输出 17（`:119`）“内置的是星璃”；公开接口（`:248`）的 Profile 换成 `nbook.bots.lyra`；验收 3（`:255`）选中“星璃”；新增验收：书里的会话选星璃岗位 |
| `docs/specs/bots/memory.md` | “不承诺”里“内置岗位 Profile 两个都摆”（`:21`）补写作助手；验收 1（`:187`）的 Profile key 与名字 |
| `docs/specs/bots/main-conversation.md` | 验收 1（`:126`）的 Profile 换成 `nbook.bots.lyra` |
| `docs/specs/agent/profile-settings.md` | 不改：分组规则按 `hidden`，与具体 Profile 无关 |
| `packages/neuro-book/CHANGELOG.md` | Unreleased：常驻助手改成星璃（key 换成 `nbook.bots.lyra`，已有 bot 与主对话由升级时的迁移改），书里的新对话也能选；写作助手没有书时的说法；内置人设换了新版、已有 bot 的人设不动及怎样换 |

## 切片

1. **S1 写作助手与共用部分**（`agent`）：Spec 的 `builtin-profiles.md` 先写 planned；`profile-layout.ts`、`writer-sections.ts`、规则扩展改按需、主创改 `system` 与 `prompt`。测试在 `builtin-profiles.test.ts`。提交一次。自跑：`bun test src/plugins/agent/builtin-profiles.test.ts src/plugins/agent/agent.test.ts`（包目录下）、`bun run typecheck`。不依赖 t27。
2. **S2 星璃岗位与新 key**（`bots`）：Spec 的 `bots.md`、`memory.md`、`main-conversation.md` 先写 planned；`lyra-profile.ts`、`activate` 读人设文件、预设、`persona.md`、`shared/contracts.ts` 的 `LYRA_PROFILE`；单测里的旧 key 与名字（`bots.test.ts`、`backend/main.test.ts:20,53`、`backend/service.test.ts`、`backend/scheme.test.ts:118`、`web/bot-settings-page.dom.test.ts:44`；`bots.test.ts:641` 的 `hidden: true` 改成没有 `hidden`）；Lab 样例（`bots/web/lab/samples.ts:19,90`、`fixtures.ts:124-126`）。测试在 `bots.test.ts`，加一条：目录里没有 `nbook.bots.companion`。提交一次。自跑：`bun test src/plugins/bots/`、`bunx vitest run src/plugins/bots`（包目录下，包脚本是 `test:vitest`）、`bun run typecheck`、`bun test src/architecture.test.ts`。改完 `grep -rn "nbook.bots.companion\|COMPANION_PROFILE\|常驻助手" packages/neuro-book/src docs/specs` 应只剩 t27 迁移里的旧 key。
3. **S3 界面与 e2e**：`e2e/bot-settings.e2e.ts:339-373` 验收 3 改成“星璃”，`:371` 的 `data-profile-rail-item` 改成 `nbook.bots.lyra`；`agent-profiles.e2e.ts` 补一条：星璃在可选一组、“后台”一组只有临时帮手与会话标题（定位用 `data-profile-rail-item`，分组的定位点实施时按页面现有的属性取）。新建会话的菜单多一项“星璃”，与 bot 名字“星璃”同名：2026-12-03 grep，e2e 里按“星璃”文字定位的只有 `bots-chat.e2e.ts:349` 的 `getByRole("dialog", {name: "星璃"})`，别的都限定在 `[data-header-title]`、`aria-label` 或搜索框里；实施时再 grep 一遍。
4. **S4 收口**：CHANGELOG、Spec 晋升前逐句核对、确认 t27 的迁移已合入或在同一批里，开发服务上手测（见“验证”）。

## 验收映射

| Spec 条目 | 覆盖 |
|---|---|
| `builtin-profiles` 输出 1（有书、没书） | `builtin-profiles.test.ts`“主创”：有主项目的会话系统块有 `project://`、没有的有 `projects://<短名>/` 且没有“书的文件在 project://” |
| `builtin-profiles` 新输出（模板、规则按需） | 同文件：书里的会话 `outline()` 与 `standardLayout()` 的逐块相同；规则文件照旧进开场（现有输出 4、5 的用例照过）；`bots.test.ts` 验收 6 改成写作助手当岗位时人设在系统块、记忆在 user 消息 |
| `bots` 输出 2、3（声明、key） | `bots.test.ts`“bot 输出 3”：目录里 `nbook.bots.lyra` 是 `status: ok`、没有 `hidden`，没有 `nbook.bots.companion`；新建的 bot 记录与主对话会话头的 Profile 是 `nbook.bots.lyra`；真调 `switch_mode`、`agent_spawn` |
| `bots` 输出 3（bot 里的摆法） | `bots.test.ts`“验收 1：岗位 Profile 的摆法”：系统块有 `meta_instruction` 与 `slot:persona`、没有 `lyra_persona`；记忆块在历史前的 user 消息；元指令有记忆一节 |
| `bots` 输出 3（书里的会话） | `bots.test.ts` 新用例：建一个有主项目、Profile 是星璃岗位的普通会话，系统块有 `meta_instruction`、`lyra_persona`（内容是预设人设文件）、`project://`；没有记忆一节、没有 `slot:persona`、没有 `slot-unplaced` |
| `bots` 输出 3（人设读不到） | `bots.test.ts` 新用例：`locateBuiltin` 交一个没有 `lyra/persona.md` 的根，诊断 `bots.lyra-persona-unreadable`，书里的会话没有 `lyra_persona`，bot 照常建、主对话照常持有 |
| `bots` 输出 6 新句（改 key 走迁移） | 迁移本身由 t27 的测试覆盖（旧状态根的样本：记录、凭据、`bot-lyra` 的三条 `profileChanged`、一个 fork、设置文件；迁移后打开主对话 `held`、第二次跑不改字节）；t31 这边只靠上面“没有 `nbook.bots.companion`”一条与现有的验收 7（解析不到时不可用） |
| `main-conversation` 验收 1 | `bots.test.ts`“bot 验收 1、主对话验收 1”的会话头断言（`:188`） |
| `bots` 输出 17、验收 3 | `bot-settings.e2e.ts` 验收 3 |
| `profile-settings` 输出 2（分组，行为不变） | `agent-profiles.e2e.ts` 新断言 |

结构测试只锁节名、槽的位置与工具，不锁措辞（提示词规范）。

## 验证

- 单测与集成：上面各片的命令；收口 `bun run test:affected --since master`（提交之后要带 `--since`）。
- 类型与门禁：`bun run typecheck`（`packages/neuro-book`）、`bun run docs:check`、`bun run governance:check`。
- e2e（合入前一次）：`packages/neuro-book/e2e/bot-settings.e2e.ts`（验收 3 的岗位名与 Profile 页聚焦）、`agent-profiles.e2e.ts`（分组）、`bots-chat.e2e.ts`（新 key 下主对话照常打开、回话）。三个文件，实施前在起点上各跑一遍记基线。实施中只重跑改到的那一个。
- 升级路径：t27 的测试与发版的升级冒烟覆盖“上一版建的 `lyra` 升级后可用”；t31 合入前核对 t27 的迁移清单与上表一致。
- 开发服务上手测（开发者，提示词效果不建评测）：先备份 `.dev-state`、跑 t27 的迁移，再打开已有 `lyra` 的主对话，确认换上新版本、人设与记忆在；书里新建一个“星璃”会话，问一个写作问题与一个闲聊问题，看思考里是真典、回复是星璃、不提 bot 里的往事；新建会话的菜单与 Profile 页的分组。
- 未验证边界：真实模型下双人格写法在书里的效果、英文元指令对各家模型的影响只靠手测；没有自动评测。

## 不做与风险

- 不做：星璃岗位的开场指令（`starters`）；记忆种子（另建 Task，问题 5）；改已有 bot 的 `persona.md`（问题 4）；书里的星璃读写 bot 的记忆（问题 1）；换 bot 的岗位（`bots.md` 输出 6：建好不变，改 key 的迁移除外）；业务代码里认旧 key 或写兼容迁移；英文元指令改中文（提示词规范允许角色型 Profile 的英文元指令分节保留，开发者调过 22 版）。
- 风险：t27 没跟上就合入或发版，已发布用户唯一的 bot 不可用、又删不掉（t30 决定 3），旧主对话打不开。靠合入顺序守：t31 只在 t27 合入后或同批合入，S4 核对。
- 风险：迁移清单漏一处按 key 存的数据，那份设置或那个会话在升级后失效。清单按 2026-12-03 grep 列出；t27 实施时以“状态根里搜旧 key 的全部出现”再核一遍（推断：设置与日志之外还可能有插件存储里没 grep 到的，迁移跑完后报出剩下的出现位置更稳）。
- 风险：别人用星璃岗位配一个不是星璃的人设（第三方预设或用户改了 `persona.md`），元指令里的真典与星璃会和人设冲突。星璃岗位本来就是给星璃的，第三方预设应当用写作助手；Spec 输出 3 写明。
- 风险：`inBot` 直接看 `owner.plugin`，`nbook.bots.memory` 经单数地址的登记看同一个字段；只有 `bot` 这个单数地址的登记不生效（`owner-root-conflict`，两个内置插件登记同名）时两边不一致：主对话里既没有书里那一版的人设，槽也是空的。这是发版缺陷，记为已知限制，不加机制。
- 风险：t32 会改 `projects://<短名>/` 的写法；没书版的那句随 t32 改，S1 只照抄常驻助手的说法。
