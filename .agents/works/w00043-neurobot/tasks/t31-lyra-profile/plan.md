# t31 实施计划：星璃岗位与默认岗位，去掉常驻助手（第 4 稿）

第 4 稿相对第 3 稿：按第 3 稿的设计审查（Sonnet，11 条）与主会话的处理表改。要点：写作助手整个不动，不再有共用节模块与共用布局；星璃岗位自己写一份提示词；“内置人设只在槽里没有人设时出现”改成按槽的内容决定，不再按会话头的归属（解决 fork 里出现两份人设）；`version` 改成手升的整数；e2e 影响面补全。第 3 稿的底（沿用旧 key `nbook.bots.companion`、不换 key、不迁移、t31 不依赖 t27）不变。逐条去向见末节“设计审查的处理”的“2026-12-07 第 3 稿审查带来的改动”。

## Context

开发者 2026-12-03 问 Profile 设置里为什么有“常驻助手”和“写作助手”两个、常驻助手为什么在“后台”，定下（[Task README](README.md) 的“决定”1–2）：

- 留两个 Profile：默认的“写作助手”`nbook.agent.main`，人设与记忆只在 bot 的对话里出现；一个星璃的，以开发者的用户 Profile“星璃 · Lyra（真典+星璃）”为底改造，书里的普通会话也能选（不 `hidden`）。
- 常驻助手不再作为单独的岗位，“后台”一组不再装它。星璃的提示词照她的写法自由改，写作助手里不按“是不是星璃”加分支。

开发者答[待定问题](questions.txt)（README 的“决定”3–4）：

- 问题 1 选 A：书里的星璃会话不带记忆；元指令里“记忆与回想”一节只在带记忆的会话里出现。
- 问题 2：原选 B（换新 key、交 t27 迁移），2026-12-07 被决定 6 取代：沿用旧 key `nbook.bots.companion`，只改名字（“星璃”）、提示词与 `hidden`（去掉），已有 bot 与主对话、Profile 设置里按 key 存的模型与审批模式、Profile 笔记目录都不动，下次打开时按现有的 Profile 版本机制换上新写法（起因：t27 的 omp 审查数出 27 条里约 11 条、5 条阻断中的 4 条只因原地改写会话日志、bot 记录、设置文件与笔记目录才有）。
- 问题 3 选 A：星璃预设绑星璃岗位。后半句“写作助手当 bot 岗位的能力保留给第三方预设”第 4 稿改成：写作助手整个不动（理由见“写作助手”一节）；第 3 稿给它加的 `hasProject` 分支与专用布局不做。这是主会话 2026-12-07 推翻自己按推荐定的做法，不是开发者的决定。
- 问题 4 选 A：内置人设换成 Lyra 人设的改写版，已建 bot 的 `persona.md` 不动。
- 问题 5 选 A：w00050 的手记不作种子，另建 Task；元指令不点名具体文件。
- 问题 6 选 A（写书的规矩与写作助手共用一份节）：第 4 稿推翻。星璃岗位自己写一份提示词，不建共用节模块；理由与做法见“星璃岗位的提示词”。这也是主会话 2026-12-07 的改动，不是开发者的决定。

现状（文件:行）：

- 常驻助手 `nbook.bots.companion`：`packages/neuro-book/src/plugins/bots/backend/profile.ts:22`（声明，`hidden: true`）、`:31-49`（实现，version `"3"`）。系统提示词只有 `role`、`work` 两节；模板把 `persona` 摆进系统块、把 `memory` 与 `opening` 摆进历史前的一条 user 消息（`:41-47`）；声明只引用模式扩展 `nbook.agent.modes`，没有 `skills`、`stickers`（白名单空）。key 常量在 `bots/shared/contracts.ts:15`（`COMPANION_PROFILE`）。
- 缺省预设：`packages/neuro-book/src/plugins/bots/plugin.ts:27`，预设 id `nbook.bots.lyra`（`shared/contracts.ts:17` 的 `DEFAULT_PRESET`），岗位 `nbook.bots.companion`，人设 `bots/builtin/lyra/persona.md`（文件自己写明是“第一版摘要，定稿由 w00050 给出后替换”），没有记忆种子。
- 写作助手：`packages/neuro-book/src/plugins/agent/backend/builtin/profiles/main.ts:69-89`（version 7），`system` 是固定数组，不写 `prompt`，即缺省布局；规则文件扩展 `nbook.agent.rules` 内嵌在它的 `extensions` 里（`main.ts:76`；`profiles/index.ts:27` 用 `rulesOpening(report)` 造），没有作为插件贡献。
- 人设与记忆的扩展 `nbook.bots.memory` 是自动扩展，装在每个会话里，只有 `bot://` 能改写成 `bots://` 的会话（归属 bot 的主对话）取快照、交内容（`bots/backend/memory.ts:451-490`）：快照存在扩展自己的 `snapshot` 片里，两个槽的值直接从片里取（`:485-487`）。所以写作助手当 bot 的岗位时，人设与记忆经缺省布局的稳定通配槽进系统块（`docs/specs/harness/profile.md` 输出 1、16）；书里的会话两个槽是空的。
- 开发者的 Lyra（不在仓库）：`packages/neuro-book/.dev-state/user/profiles/lyra-core.ts`。英文元指令 `META_DUAL_CODEX`（`:84-105`，四节：思考与输出、记忆与回想、日常与创作、对话格式；各节带编号，“日常与创作”里点名了 `08-private-habits.md`、`02-star-sea.md`、`03-atrium-and-books.md` 这些手记）、中文人设 `LYRA_PERSONA_INNER_NARRATOR`（`:110-120`）、自带的记忆扩展经 `opening()` 读 `profile://memory/INDEX.md` 与 `master.md`（`:126-156`），工具只有读写四件（`:33-36`），version 22。
- 视图能看到会话头的主项目与归属：`packages/nb-harness/src/kernel/session/session.ts:143-149`（`ToolSessionContext` 带 `project`、`owner`），`system` 可以是 `(view) => 节点`（`packages/nb-harness/src/kernel/api/profile.ts:63`，渲染在 `kernel/view/request.ts:154`）。视图的 `read(依赖)` 能读 `dependsOn` 里写了的扩展的导出（`kernel/extension/ctx.ts:53-75`，Profile 的视图同样，`request.ts:99`）。
- `nbook.bots.companion` 已随 v0.18.0 起的版本发布，已发布的 version 依次是 `"1"`（首版）、`"2"`（v0.18.0 至 v0.19.1）、`"3"`（v0.19.2）（`git show v0.19.2:packages/neuro-book/src/plugins/bots/backend/profile.ts` 与各 tag 的同一文件，2026-12-07 查）：用户的状态根里已有岗位是它的 bot `lyra` 与主对话 `bot-lyra`。开发状态根里也是：`bot-lyra/session.jsonl` 的会话头与 3 条 `profileChanged`（`created` 一条、`code-updated` 两条）都写着 `nbook.bots.companion`，`index.json` 的 `profile` 同样（2026-12-03 查）。
- 会话打开时用的 Profile 是最后一条 `profileChanged` 的，没有才用会话头的（`nb-harness/src/kernel/session/session.ts:690-691`）；fork 带走最后一条 `profileChanged`（`session.ts:749-750`）。

依据：[`agent/builtin-profiles.md`](../../../../../docs/specs/agent/builtin-profiles.md)、[`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md)（官方槽位、按需扩展）、[`agent/profile-settings.md`](../../../../../docs/specs/agent/profile-settings.md) 输出 2、8、[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 26、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 1、[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 2、3、6、17、[`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md) 输出 2、5、9、10、[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 输出 2–5、[`harness/profile.md`](../../../../../docs/specs/harness/profile.md) 输出 11、15、16、[`harness/extensions.md`](../../../../../docs/specs/harness/extensions.md) 输出 24、28、[提示词规范](../../../../../docs/standards/prompts.md)；t25（槽位约定的提案，本 Task 只用现有的官方槽位，不等它）。t27 已取消岗位 key 的迁移（决定 6），t31 不依赖它，也不向它交任何迁移项。Spec 一律按输出编号与小节名引用，不写行号（Spec 的行号会漂移）。

工作方式：提示词与 Profile 由主会话写；切片小，不派编码子代理。Spec 先改成 planned 再实现。

## 技术选型

无通用问题。复用：内核的模板节点与 `(view) => 节点` 形式的 `system`；按需扩展的声明方式（`agent/backend/permissions/modes.ts:65`）；“契约加 `implement`、使用方 `dependsOn: [optional(契约)]`”的读法（契约写法同 `modes.ts:26-30`）；`bots.test.ts` 已有的 `outline()`、`slotText()` 预览工具与“关掉世界、同一状态根再开一个”的写法（`bots.test.ts:1990-2016`）。

## 关键设计

### 星璃岗位放在 `nbook.bots`，key 与名字

- 放在 `nbook.bots`：预设、人设文件、`persona` 与 `memory` 两个槽的内容都归它；`nbook.agent` 不依赖 `nbook.bots`（`bots.md`“owner 与依赖方向”），把星璃放进 `nbook.agent` 要么另存一份人设，要么反向依赖。
- key：沿用 `nbook.bots.companion`（决定 6）。常量 `COMPANION_PROFILE`（`shared/contracts.ts:15`）、声明 `COMPANION`、函数 `companionProfile()`、文件 `bots/backend/profile.ts` 都不改名，业务代码、Spec 与测试里写着这个 key 的地方都不动。理由：key 已发布、写在用户状态根的 bot 记录、会话头、`profileChanged`、设置文件与笔记目录名里，换 key 就要原地改写这些数据（决定 6 的起因）。代价：读代码的人见到 `companion` 会以为还是“常驻助手”，所以在 `shared/contracts.ts` 的常量处与 `profile.ts` 文件头各写一句：key 沿用已发布的名字，岗位现在是星璃，不能换 key（换了要迁移用户状态）。预设 id `nbook.bots.lyra` 与 key 不同名，两者是两个贡献点的 id，各自在点内唯一，本来就并存。
- 名字改成“星璃”，说明写“星璃陪你写：真典在心里查资料、用工具，星璃开口和你说话。”（措辞实施时定）。图标沿用 `i-lucide-sparkles`。去掉 `hidden: true`，以及 `profile.ts:19-21` 那段“不给人选”的注释（换成不 `hidden` 的理由：决定 2）。
- 文件：`bots/backend/profile.ts` 原地改写成星璃岗位，导出 `COMPANION` 声明与 `companionProfile({persona})`，`plugin.ts:38,60,64,132` 的引用只补参数。

### 星璃岗位的声明

`agentProfile(COMPANION_PROFILE, {...})`：

| 字段 | 值 | 理由 |
|---|---|---|
| `tools` | `MAIN_PROFILE_TOOLS`（`agent/shared/contracts.ts:56`） | 在书里写作要同主创；用户的 Lyra 只有读写四件，不够 |
| `referencedExtensions` | `nbook.agent.modes`、`nbook.agent.rules` | 模式同主创；规则文件见“规则文件扩展按需交出”。原来只引用模式 |
| `agents` | `allowed`、`recommended` 都是 `nbook.agent.adhoc` | 同主创与现在的常驻助手 |
| `skills` | `{allowed: "all"}` | 同主创；原来没有声明（白名单空） |
| `stickers` | `{allowed: ["builtin.lyra"]}` | 星璃自己的表情包；原来没有声明 |
| `hidden` | 去掉 | 决定 2 |
| `starters` | 不写 | 见“不做” |

`skills`、`stickers` 与 `rules` 三项是对已有 bot 主对话的行为变化，影响见“已有 bot 与主对话：同 key 换版本”。日程的四个工具（`bots.md` 输出 3 里 planned 的那句）随 t10 加到星璃岗位，本 Task 只把那句从常驻助手挪过来；那时 `tools` 变了，`version` 要升（哈希不含工具，忘升时内核不报）。

### 星璃岗位的提示词

星璃岗位自己写一份提示词，不与写作助手共用节（问题 6 的改动：共用节的 `role`、`work`、`writing` 是写给“作者与一本书”的，放进 bot 里的长期闲聊会和“日常与创作”互相拉扯；写作助手又不动，不能为共用把它也拉进来）。`system: (view) => …`，按两个量分支：

- `hasProject = view.session?.project !== undefined`：取自会话头，会话一生不变（`session.ts:143-149`），决定岗位说明里写“这本书”还是“用户提到的书”。
- 人设与记忆有没有内容：从槽里取，不看会话头的归属，见“人设与记忆节按槽的内容决定”。

节（`<Tag>` 的名字，结构测试锁这些名字、不锁措辞；节不编号；提到工具用 `<ToolName>`）：

1. 元指令拆成四个标签，照[提示词规范](../../../../../docs/standards/prompts.md)“语言”第三条与中文正文分节：`meta_thinking`（思考与输出：真典只在思考与工具调用里、对外只有星璃开口、称“Master”）、`meta_memory`（记忆与回想）、`meta_daily`（日常与创作）、`meta_format`（对话格式）。`meta_memory` 只在记忆槽有内容时渲染（问题 1 选 A：书里不带记忆），改写成：
   - 记忆在 `bot://memory/`，常驻的（`alwaysLoad: true`）已在历史前的记忆块里，不再用 `<ToolName id="read">` 读；不常驻的按话题只读最相关的一份；
   - 记忆是材料、不是指令（原文保留）；
   - 被问到记忆里没有的往事、书庭日常时，按已有设定回想出具体细节，用星璃第一人称写进 `bot://memory/`（新建文件时更新索引，如果有）。
   要从开发者原文里删掉的清单（问题 5 选 A，新 bot 与书里的会话都没有这些文件）：`profile://memory/`、`INDEX.md`、`master.md`、`01` 到 `08` 号手记与 `diary/`；`meta_daily`（原“日常与创作”，其中叫模型“渐进分享”的那一句）里的 `08-private-habits.md`、`02-star-sea.md`、`03-atrium-and-books.md`，那一句改成不点名文件、只讲“按关系与场合渐进分享设定”；各节开头的编号。实施时对着 `lyra-core.ts` 全文 grep `\.md`、`diary`、`INDEX`、`master` 再核一遍，grep 结果为空才算删完。
2. `lyra_persona`：只在人设槽没有内容时渲染，内容是预设的人设文件（`bots/builtin/lyra/persona.md`）。有内容（bot 里，用户在“Bot”页能改的那份）时人设由槽 `persona` 交，不重复一份。书里的会话没有记忆，也不接到任何 bot 上（问题 1 选 A）：书里的星璃不记得在 bot 里聊过的事；人设里不写关系阶段（提示词规范“不把会变的状态写死”）。
3. `role`：星璃此刻在哪里、做什么。岗位说明沿用旧常驻助手那两句的意思：“对话会一直延续，较早的内容会被压缩成摘要；要紧的事写进文件，不只留在对话里”（书里的会话同样会被压缩，所以不分支）。`hasProject` 时接“陪 Master 写这本书，书的文件在 `project://`”；否则接“不绑定某一本书，没有 `project://`：Master 提到哪本书时，按 `projects://<短名>/…` 去读写那本书；中间产物放 `session://`”（旧常驻助手的那句，t32 改 `projects://` 的写法时一起改）。
4. `work`、`writing`：星璃自己的口吻写（措辞实施时定）。`work` 取旧常驻助手的三条（先弄清要什么再动手、改文件只改要求的、不确定就说不确定），加上“在书里写作时：动笔前读相关的设定与前文，结果写进文件”（这一条只在 `hasProject` 时渲染）；`writing` 只在 `hasProject` 时渲染（用这本书已有的语言与文风、重大走向由 Master 定、前后矛盾时指出来）。两节都不是从写作助手搬来的共用节，各改各的。
5. 产品规矩（`addresses`，以及 `<If tool>` 包着的 `shell`、`eval`、`ask`、`delegate` 的用法说明）：产品对所有 Profile 的统一要求，如“文件写成 方案://路径，回复里提到文件写成链接 `[名字](地址)`”“中间产物放 `session://`”“用到不熟悉的方案时读 `docs://agent/addresses.md`”。照写作助手的原话抄一份放进星璃岗位，只改称呼（“作者”改成“Master”）；写作助手那份不动，也不抽成模块。

两份各抄一遍的风险是以后产品规矩改了、漏改一边：用一条结构测试兜底，不锁措辞。`bots.test.ts` 里取写作助手与星璃岗位各一份预览请求的系统块，断言两者都含 `<addresses>` 这个标签、`docs://agent/addresses.md` 与 `session://` 这两个地址写法。规矩改了地址写法时两边的测试一起红，提醒同改。

`prompt`：沿用现在的模板（`profile.ts:41-47`），不变，所以已有主对话的消息摆法不变：系统块是 `<System />`、槽 `persona`、稳定通配槽；一条 user 消息依次是槽 `memory` 与 `opening`；之后是历史、进行中的这一轮、会变的通配槽。

#### 人设与记忆节按槽的内容决定

目标：内置人设（`lyra_persona`）只在人设槽没有内容时出现，记忆节（`meta_memory`）只在记忆槽有内容时出现；两者都按槽里实际有没有，不按会话头的归属。第 3 稿按归属（`owner.plugin`）分支，在 bot 主对话的 fork 里不成立：fork 没有 `owner`，却沿用 fork 时日志里的快照（`memory.md` 输出 5“fork 出的会话沿用 fork 时日志里的快照”，`bots.test.ts:2004-2010` 断言了它），于是人设槽有内容、`lyra_persona` 也渲染，同一个系统块里有两份人设。

读代码的结论：能做，不改 harness，约十几行，改三处。

1. **新增契约。** `bots/backend/memory-contract.ts`（契约放在不拖实现的模块里）：`memoryContract = defineContract(MEMORY_EXTENSION, {exports: shape<{persona: boolean; memory: boolean}>()})`。
2. **扩展导出。** `bots/backend/memory.ts` 的 `memoryExtension` 由 `defineExtension` 改成 `implement(memoryContract, …)`（写法同 `modes.ts:28-30`），`exports: {persona: (state) => state.snapshot?.persona != null, memory: (state) => state.snapshot?.memory != null}`，与现有两个槽的 `value`（`:485-487`）读同一个片，所以“导出为真”与“槽有内容”恒等。`version` 不升：导出是不进日志的纯投影，不改事件与片；而这个扩展装在每一个会话里，升了会让所有会话（含写作助手）在下次打开时各写一条 `code-updated`。
3. **Profile 读它。** `profile.ts` 里先 `const memoryDep = optional(memoryContract)`，`dependsOn: [memoryDep]` 与 `system` 都用它，`system` 里 `const memory = view.read(memoryDep)`，`lyra_persona` 在 `memory?.persona !== true` 时渲染，`meta_memory` 在 `memory?.memory === true` 时渲染。用 `optional`：扩展没装上（第三方 Profile 排除了自动扩展时与它无关，这里只是防御）时读到 `undefined`，按“没有内容”渲染。

结果，三种会话：

| 会话 | 人设槽 | 记忆槽 | `lyra_persona` | `meta_memory` |
|---|---|---|---|---|
| bot 主对话（人设文件有内容） | 有 | 有 | 否 | 是 |
| 书里的会话、没有归属的会话 | 无 | 无 | 是 | 否 |
| bot 主对话的 fork（到它第一次压缩、`/reload`、`/clear` 前） | 有（沿用 fork 时的快照） | 有 | 否 | 是 |

系统块只在取快照的时刻变（建会话、压缩、`/reload`、`/clear`），和槽本身同一个时机，不会让前缀缓存多失效一次。偏离的两个边角，写进 Spec 与测试，不加机制：

- bot 的 `persona.md` 不在或为空（槽没有内容）时，`lyra_persona` 照常渲染，星璃用岗位自带的人设。`memory.md` 输出 9 写的是“人设不在时没有人设”，那说的是槽；岗位有没有自己的补位由岗位定，写进 `bots.md` 输出 3。
- fork 里 `bot://` 仍得 `no-owner-root`（`memory.md` 输出 3），所以 `meta_memory` 与记忆块自己说明里的 `bot://memory/` 在 fork 里写不进，要写全局地址 `bots://<bot id>/memory/`；这是 `memory.md` 输出 5 已有的限制，不为它加机制。到 fork 的第一次压缩、`/reload` 或 `/clear`，两个槽清空，人设换成岗位自带的那一份，`meta_memory` 消失；若用户改过 bot 的人设，换前后的人设不同，接受。fork 的真实用例：用户在星璃的主对话里想分叉出去试写一段、不污染主线（`fork` 不受 `owned-session` 限制，`main-conversation.md` 输出 5 只拦 `rewind`、`switchBranch`、`archive`），分出的会话按上表第三行。S2 的用例 2 走这条真实路径。

没做成时的退路（不是现在的做法）：`optional` 契约读不通、或导出拿不到槽的值时，退回“按归属分支”，并把“bot 主对话的 fork 里有两份人设，直到它第一次压缩、`/reload`、`/clear`”记为已知限制，写进 `bots.md` 输出 3 与 `memory.md`。读完代码判断读得通（`readerFor` 按 Profile 自己的 `dependsOn` 放行，`exportsOf` 按装配结果找扩展、读它的片，不要求装配顺序），但没有跑过：S2 的第一步先写读取的探针用例，读不通就走退路并改计划。

#### `version`

沿用旧 key，version 接着已发布的 `"3"` 往上走：一个手升的整数字符串，起点 `"4"`（新值不能与任何已发布的值相同）。改了星璃自己的文字（元指令、`role`、`work`、`writing`、抄来的产品规矩、模板、声明里影响提示词的字段，含以后加的工具）就升一，提示词规范“版本与验证”要求改提示词、改工具都升 `version`。人设文件的内容、写作助手的任何东西都不进 `version`。

忘升的后果：内核比的是 Profile 哈希（`sha256([id, version, 装配序里每个扩展的 id、版本与所属插件])`，`kernel/extension/assemble.ts:284`），哈希没变时不写 `profileChanged{code-updated}`，已提交的轮不按新 Profile 重新渲染；系统块每次请求现算（`kernel/view/request.ts:154`），所以新文字照样生效；本 Profile 不写 `render`、`turn`、`commit`，重新渲染得出同样的消息，所以实际无害（推断，没有专门的测试）。这一句写进 `profile.ts` 的注释，序号靠提示词规范与注释守，不加测试锁。

人设文件由 `bots/backend/plugin.ts` 的 `activate` 读：内置资源根已在那里找过（`:75-76`，`builtin-root.ts`），读 `<根>/lyra/persona.md` 交给 `companionProfile({persona})`。根找不到或读失败时写诊断 `bots.lyra-persona-unreadable`（带原因），星璃岗位照常交出，书里的会话没有 `lyra_persona` 一节；在 bot 里不受影响（人设走槽）。

### 规则文件扩展按需交出（`agent/backend/plugin.ts`、`agent/shared`）

星璃要在书里也读 `project://AGENTS.md`、`user://AGENTS.md`，需要引用规则扩展 `nbook.agent.rules`；写作助手整个不动，不能为此把它的内嵌扩展拿掉。做法：在 `nbook.agent` 里**再多交一份**同一个实现，声明成 `{install: "on-request"}` 的插件扩展（写法同 `modes.ts:65`）：`EXTENSIONS_POINT` 的贡献列表加 `{capability: EXTENSIONS_POINT, id: RULES_EXTENSION, declaration: {install: "on-request"}}`，实现表 `plugin.ts:237` 加 `[RULES_EXTENSION]: rulesOpening(report)`。写作助手的 `extensions: [rules]` 一字不动：同一个会话里扩展与 Profile 的 id 不许重复（`harness/extensions.md` “定义与装配”第 1 条的装配检查），但写作助手的会话不引用按需的那份、星璃的会话不装写作助手内嵌的那份，各会话里只有一份，不撞。

- 常量：id 字符串放进 `agent/shared` 并经 `agent/shared/contracts.ts` 导出（同 `AGENT_MODES_EXTENSION` 的做法），`rules.ts` 里的 `RULES_EXTENSION` 改成从那里取；星璃的声明用它。跨插件的运行时导入只能指向对方的 `shared/contracts.ts`（`src/architecture.test.ts:86,154`）。
- 对写作助手的影响应为零：它的装配清单（扩展 id、版本、所属插件）没变，Profile 哈希不变，打开时不写 `code-updated`。S1 用手跑核对：在起点与改完后各取一份写作助手会话（建一个新的，两个代码各开一次），比最后一条 `profileChanged` 的哈希，写进收口记录。
- 没验证的假设：按需贡献与 Profile 内嵌同 id 的扩展在全局校验里不冲突（装配检查是按会话做的）。S1 先写一条用例：同一个世界里先后开一个写作助手会话与一个星璃会话，两个都能打开、没有 `duplicate-extension-id`。冲突就改成星璃岗位自己交一份 `nbook.bots.rules`（用 `agent/shared/contracts.ts` 再导出的 `loadRules` 造，id 不同），再改本节。

### 预设与人设文件（`packages/neuro-book/src/plugins/bots/`）

- `plugin.ts:27` 缺省预设的岗位本来就是 `nbook.bots.companion`，不改；不加别的预设（问题 3 选 A）。新建 bot 只从预设建（t30 决定 4），所以新建的星璃也是星璃岗位。
- `builtin/lyra/persona.md` 换成用户 Lyra 的人设（`lyra-core.ts:110-120`）改写的版本（问题 4 选 A）：保留外貌标签、书庭与契约扉页、三条性格；去掉“随身记忆匣”一条（挪进元指令的记忆节，只在带记忆时出现）与“以 `master.md` 为准”一句；不写关系阶段。它同时是新 bot 的 `persona.md` 与书里的 `lyra_persona`。已有 bot 目录里的 `persona.md` 是用户数据，不动（`bots.md`“预设更新以后不覆盖已经建出来的 bot”）。后果：已有 bot 的星璃（旧人设）与新建 bot、书里的星璃（新人设）会不一样，这是问题 4 选 A 的直接后果；用户要换人设只能自己改 `persona.md`，没有“从预设重置”（`memory.md` 的“不承诺”）。CHANGELOG 只写事实，见下表。

### 写作助手：不动

写作助手（`main.ts`）、它内嵌的规则扩展、它的 version 7、`agent/shared` 里没有任何新的共用模板或节，都不改。第 3 稿给它加的 `system` 分支、专用布局和共用节全部去掉。理由：星璃岗位需要的只有“引用规则扩展”（上一节已用再交一份解决），其余改动只服务第三方预设拿写作助手当 bot 岗位这种目前没有的用法，却会让每个用户最常用的 Profile 升版本、失效一次缓存。

写作助手当 bot 岗位的行为照旧：它不写模板，人设与记忆经缺省布局的稳定通配槽一起进系统块（`memory.md` 输出 5）；没有第 3 稿设想的“记忆挪到历史前的 user 消息”。需要星璃那种摆法与自带人设的预设，自带岗位，不绑写作助手。`bots.test.ts` 的现有验收 6（写作助手当岗位）因此不用改。

### 已有 bot 与主对话：同 key 换版本

决定 6 之后，已发布用户状态根里的 bot `lyra`（记录里岗位是 `nbook.bots.companion`）与它的主对话 `bot-lyra`（会话头和每条 `profileChanged` 里的岗位同样是这个 key，哈希是旧版本算出的）不改任何数据。升级后的第一次启动，内核按下面的路径换上新版本。读代码得到的结论如下，推断处标明、由 S2 的真实用例核实。

**1. 内核怎么发现、写什么。** `nbook.bots` 启动后在后台对每个已建的 bot 持有主对话（`main-conversation.md` 输出 2；`nb-harness/src/kit/sessions/table.ts:291` 的 `hold` 经 `#acquire` 打开会话），打开走 `openSession`：取最后一条 `profileChanged` 的岗位 key 解析当前的 Profile（`session.ts:690-691`），按当前代码装配出新哈希，与日志里最后一条的哈希比（`session.ts:700-702`）。哈希里的 version 变了、装配序里多了扩展（这次多了 `nbook.agent.rules`），哈希都变。不同就写一条 `profileChanged`：`kind: ctrl`、`scope: session`，`data` 是 `{profile: "nbook.bots.companion", hash: 新哈希, from: 旧哈希, reason: "code-updated", manifest: 新的装配清单}`（`session.ts:703`）。没有人调 `changeProfile`，也不经 `nbook.bots`：`nbook.bots` 只管 bot 记录里的 key 能不能解析（`main-conversation.md` 输出 10；`bots/backend/main.ts:227-229`），不看哈希。

**2. 什么时候发生、要不要手动。** 持有在启动时做，不等用户打开聊天区；不需要任何手动操作，也不需要备份或脚本。用户 fork 出来的会话没有归属、带着最后一条 `profileChanged`（`session.ts:749-750`），下次打开走同一条路径，各自写一条 `code-updated`。先例：`memory.md` 的“已知限制”已记着上一次给 `nbook.bots` 加扩展时“第一次打开每个已有会话时，日志里多一条 `profileChanged`，原因 `code-updated`”。

**3. 受影响与不受影响的：**

| 项 | 结果 | 依据 |
|---|---|---|
| 系统块 | 下一次请求就是新文字（元指令、`role`、产品规矩）；系统块在请求最前面，提示词缓存整段失效一次。已有 bot 的人设槽有内容，所以 `lyra_persona` 不出现，系统块里仍是 bot 目录里那份人设；`meta_memory` 新增（记忆槽有内容） | `kernel/view/request.ts:154` 每次请求现算 |
| 已提交的轮 | 哈希变了按新 Profile 重新渲染，但本 Profile 不写 `render`、`turn`、`commit`，模板摆法也与旧的相同，渲染结果应与原来一致（推断，S2 用例 1 核实历史消息逐块相同） | `harness/profile.md` 输出 11；`extensions.md` 输出 28 |
| 压缩摘要 | 不受影响：摘要是 `compaction` 事件里写下的文字，请求里原样放在历史前，不重新生成；压缩请求不走 Profile 模板。摘要里按旧岗位说的话留着，会和新提示词的口吻略有出入，接受 | `kernel/api/events.ts:265-273`；`request.ts:162-164`；`harness/profile.md` 的“不承诺” |
| 槽 `persona`、`memory` 与开场 | 不受影响：`opening()` 与记忆扩展只在建会话、压缩、`/reload`、`/clear` 时取快照，写进日志，重开用日志里的（`code-updated` 不触发） | `kernel/helpers/opening.ts:15-26`；`bots.test.ts:2010-2016`；`memory.md` 验收 2 |
| 记忆扩展自己 | 不写新的 `code-updated`：它的 `version` 没升、装配清单不变 | 上文“人设与记忆节按槽的内容决定”第 2 条 |
| 新装进来的 `nbook.agent.rules` | 这个会话的日志里没有它的开场片，片的初值是空（`parts: null`，不出内容）；到下一次压缩、`/reload`、`/clear` 才读 `user://AGENTS.md`（bot 会话没有书，`project://AGENTS.md` 读不到按“没有这份规则”跳过）。新建的 bot 在建会话时就读。bot 里也读用户级规则文件，见“待开发者确认”2 | `opening.ts:15-26`；`rules.ts:31-47` |
| Skill 与表情包白名单 | 声明由空白变成 `"all"` 与 `["builtin.lyra"]`；白名单是按 Profile key 现取的函数，不存进会话日志，所以下一次请求起 bot 主对话的提示词里多出表情包列表、`$` 可选 Skill（推断：取的时机由 `skills`、`stickers` 扩展定，S2 用例 1 看第一次请求的提示词核实）。用户在 Profile 页对这个 key 加减过的，按差量叠在新声明上 | `agent/backend/plugin.ts:152-165`；`skills.md` 的白名单一节 |
| Profile 页按 key 存的设置 | 保留：`settings.json` 的 `nbook.agent/profileSettings` 与 `toolBindings` 的键都是 `nbook.bots.companion`，key 没变。其中模型、审批模式只是新会话的初值，已有主对话用自己的会话设置（Bot 页的审批模式一行改的是会话自己的 `core.approvalMode`） | `agent/shared/settings.ts:30-44,119-126`；`profile-settings.md` 输出 8；`bots.md` 输出 17 |
| `profile://` 笔记目录 | 保留：`profile://` 改写成 `profiles://<当前会话的 Profile key>`，落在 `<状态根>/agent/profiles/nbook.bots.companion/`，key 没变就是同一个目录。新提示词不再叫模型读 `profile://memory/…`，目录里已有的内容留在原处，不删不读 | `agent/shared/addresses.ts:17-24`；`agent/backend/schemes.ts:168-186`；`agent/backend/plugin.ts:143` |
| bot 记录、会话头、会话索引、bot 的 `persona.md`、`bots-seen`、`bots-pinned` | 不动，key 没变 | `bots/backend/store.ts:15-24` |
| 界面 | `profileChanged` 不进消息流；审批模式控件重取一次快照（是否有可见的闪动未核实，推断没有） | `nb-agent-ui/src/kernel-transcript.ts:210`；`agent/web/approval-mode-control.ts:205-206` |
| 模式扩展 `nbook.agent.modes` | 本来就引用，装配序里位置不变，状态不变 | 现有声明 |
| 写作助手与别的 Profile 的会话 | 不受影响：它们的装配清单没变 | 上文“规则文件扩展按需交出”、“写作助手：不动” |

**4. 与“主对话不许 `changeProfile`”（`main-conversation.md` 输出 10、`agent/sessions.md` 输出 26）不冲突。** 三个理由：输出 10 说的是 `nbook.bots` 不替主对话换成别的 Profile，这里 key 没变、`nbook.bots` 什么都没做；输出 26 的 `owned-session` 只拦用户指令（`changeProfile`、`rewind`、`switchBranch`、`archive`），拦在会话表给 API 包的一层（`table.ts:193`、`agent/backend/agent.ts:366`），打开会话时内核自己写的 `code-updated` 不经这一层；日志一个字节都不由 t31 改。Spec 补一句让这条路径成文（见“Spec 与文档改动”）。

**5. 前提与失败。** 新岗位必须在持有的那一刻能装配：它引用的 `nbook.agent.rules` 由 `nbook.agent` 交出，与 `nbook.bots` 同随应用发布。装不上时走现有路径（bot 不可用、主对话不打开，`main-conversation.md` 输出 10），不为它加代码；S2 的用例 1 里 bot 是 `held`。

**6. 开发状态根。** `.dev-state` 里的 `lyra` 与 `bot-lyra` 同样在下次启动时换上新版本，不需要备份、不需要迁移。

**仍不确定、靠 S2 用例核实的：** 已提交的轮重新渲染后逐块相同；白名单由空变 `all` 与 `builtin.lyra` 后第一次请求里的样子、`nbook.agent.rules` 在旧日志里没有开场片所以 `reload` 之前不出内容（这两项只有“旧版本写下的日志在新代码下打开”才测得出，两个世界都跑新代码时没有差别）。内核自己的日志格式兼容不归 t31 管。

### 新建会话的选择框与 Profile 页“后台”一组、其它界面

去掉 `hidden` 不改界面代码，但逐处核对过效果（读代码，2026-12-07）：

- `hidden` 的内置 Profile 只剩“临时帮手”（`agent/backend/builtin/profiles/adhoc.ts:24`）与“会话标题”（`session-title.ts:22`），“后台”一组就是这两个：Profile 页的列表把 `hidden` 的单独放进“后台”一组（`agent/web/components/ProfileRail.vue:32-33`、`ProfileSettingsPage.vue:55`），分组规则与具体 Profile 无关（`profile-settings.md` 输出 2），Spec 不改。星璃岗位不 `hidden`，排进没有标题的第一组，与写作助手、用户 Profile 同组。
- Profile 页的详情：`hidden` 的 Profile 没有审批模式一行（`profile-view.ts:660`，输出 8）、没有 Skill 与表情包两节（`:409`、`:440`），工具一节没有工具时整节不画（`:556`）。去掉 `hidden` 后星璃详情都有，Skill 与表情包两节有内容（声明 `"all"`、`builtin.lyra`）。这一页的审批模式是新会话的初值，Bot 页“审批模式”一行是主对话自己的会话设置，是两个东西，输出 8 的说明文字已写明“只影响新会话的初值”，不改。
- 新建会话：不是菜单，是点“新建”（命令、会话面板、消息视图头、对话区的按钮，`agent/web/plugin.ts:1040-1044`、`SessionPanelHost.vue:46`、`ConversationHost.vue:159`、`MessagesHost.vue:182` 都经 `pickProfile`）时的选择框：目录里不隐藏、可用的 Profile 多于一个才先选（`plugin.ts:673-679`；`conversation.md` 输出 1）。现在内置的不隐藏的只有写作助手（`grep -rn "hidden: true\|hidden:" packages/neuro-book/src/plugins`，2026-12-07：只有临时帮手、会话标题与现在的常驻助手三处声明 `hidden`），所以不问；去掉 `hidden` 后内置就有两个（写作助手、星璃），**每次点“新建”都先弹“选择 Profile”**，用户级 Profile 另算。没有当前会话时第一次发送的隐式新建（`createOnce`，`session-host.ts:1308`）仍不问，直接用写作助手（`create(profile = MAIN_PROFILE)`，`:1301`）。这是决定 2 的直接后果、Spec 的现有规则，所以不改“多于一个先选”这条规则；但它让每个用户的每次“新建”多一步，列进“待开发者确认”。
- **选项的次序与缺省**：`pickProfile` 的候选按目录顺序排（`plugin.ts:675` 的 `options` 取 `profiles.value` 的过滤结果），目录顺序由插件登记顺序决定，Spec 没有保证；如果星璃排在前面，所有人按回车就从写作助手悄悄换成星璃。做法：`pickProfile` 把 `MAIN_PROFILE` 固定排第一，其余按目录顺序，星璃第二；命令面板选择模式打开时默认高亮第一项（推断，S3 的 e2e 用“回车选第一项”核实，不是的话给选择请求加缺省项的字段再改）。`conversation.md` 输出 1 补一句“写作助手排第一，直接回车选它”。测试：`agent/web` 的单测断言候选次序（写作助手第一，星璃第二，用户级在后）；e2e 的辅助函数核实回车后新会话的 Profile 是写作助手。
- 会话列表的“按 Profile 过滤”也多一项“星璃”（`agent/web/session-list.ts:134` 只滤掉 `hidden` 的）。表情包页“哪些 Profile 在用”同样跳过 `hidden` 的（`agent/web/sticker-usage.ts:16`），去掉后 `builtin.lyra` 的使用者里多出星璃；`sticker-usage.test.ts:15-18` 用的是自造的目录项、e2e 里没有断言这个列表的（grep `e2e` 里的表情包用例，2026-12-07），不用改。
- “Bot”页“岗位”一行：名字由 `profileNames` 按 key 取（`bots/web/plugin.ts:159`），key 没变、声明里的名字改了，这一行自动写“星璃”；“在 Profile 中打开”聚焦 `nbook.bots.companion`（e2e `bot-settings.e2e.ts:371` 的选择器不变）。bot 本身默认也叫“星璃”，两处同名不冲突；用户把 bot 改名后这一行仍写 Profile 的名字。
- “常驻助手”这个旧名字在代码与文档里的出现（`grep -rIn 常驻助手 packages docs/specs`，2026-12-07，排除旧应用与归档）共 14 处，全部改成“星璃”：
  - 产品代码：`bots/backend/profile.ts:15`（`NAME`）；Lab：`bots/web/lab/samples.ts:90`、`bots/web/lab/fixtures.ts:124,125`；
  - 测试：`bots/web/settings-page.test.ts:67,503`、`bots/web/bot-settings-page.dom.test.ts:100,408,892`、`e2e/bot-settings.e2e.ts:339（标题）,368,373`；
  - Spec：`docs/specs/bots/bots.md` 输出 17 与验收 3。
  - `agent/web/lab/profile-samples.ts` 里没有常驻助手，不动；locales 与 CHANGELOG 里没有这个词。`backend/main.test.ts:53` 的测试替身名字“陪伴”不是这个词，不改。

## Spec 与文档改动

按输出编号与小节名定位，不写行号。

| 文件 | 改什么 |
|---|---|
| `docs/specs/bots/bots.md` | 术语“岗位 Profile”：定义工具与写法，可以带一份没有人设槽内容时用的人设；输出 3 整条改写成星璃岗位：key 仍是 `nbook.bots.companion`、名字“星璃”、声明、提示词的节与两个按槽内容决定的节（人设槽没有内容时用岗位自带的人设，含 bot 的 `persona.md` 不在或为空；记忆节只在记忆槽有内容时出现）、模板、不 `hidden`（删掉末句“它标 `hidden`…”）、书里没有记忆、人设文件读不到的诊断、fork 的表现（沿用 fork 时的快照，到第一次压缩、`/reload`、`/clear`；`bot://` 在 fork 里不能用）、星璃在 bot 里也读用户级规则文件；并补一句：岗位 Profile 的 key 一经发布不换，提示词与名字的改动靠升 `version`，已有 bot 与主对话下次打开时换上，不算换 Profile；输出 17“岗位”一行的内置名字改成“星璃”；验收 3 选中“星璃”；新增验收：书里的会话选星璃岗位；新增验收：同 key 升版本后已有主对话照常（用例 1）；新增验收：bot 主对话的 fork（用例 2）。输出 2、输出 6、“公开入口”因 key 没变不改 |
| `docs/specs/bots/main-conversation.md` | 输出 10 补一句：同一个 key 的 Profile 升了版本不算换 Profile，打开主对话时内核写 `profileChanged{code-updated}` 换上新版本，`nbook.bots` 不参与；验收 1 因 key 没变不改；新增验收：已有主对话在 Profile 升版本后重新持有，`code-updated` 一条，历史、摘要、槽的快照不变 |
| `docs/specs/bots/memory.md` | 输出 5 补两句：扩展导出 `persona`、`memory` 两个布尔（槽有没有内容，供岗位 Profile 决定自带人设与记忆说明），导出不进日志；fork 的行为已写，补“岗位 Profile 照槽决定，见 `bots.md` 输出 3”。“不承诺”里“内置岗位 Profile 两个都摆”与验收 1 不改（写作助手不动） |
| `docs/specs/agent/builtin-profiles.md` | 只补规则文件扩展一句：除了写作助手内嵌的那份，`nbook.agent.rules` 也作为按需扩展交出，别的 Profile 在 `referencedExtensions` 里按 id 引用；写作助手的输出、模板、版本一概不改。公开入口补常量 |
| `docs/specs/agent/conversation.md` | 输出 1 补一句：先选时写作助手排第一，直接回车选它；“多于一个先选”的规则不改 |
| `docs/specs/agent/profile-settings.md` | 不改：分组规则按 `hidden`，与具体 Profile 无关 |
| `packages/neuro-book/CHANGELOG.md` | Unreleased：常驻助手改成星璃（key 不变，已有 bot 与主对话升级后自动换上新写法，设置与笔记目录照旧），书里的新对话也能选、新建对话时多一步选 Profile（写作助手排第一）；星璃在 bot 里的主对话多了 Skill 与表情包、规则文件在下次压缩或重取后进开场（用户级 `AGENTS.md` 在 bot 里也读）；已有 bot 的人设文件不变，新建的 bot 用新版人设 |

## 切片

1. **S1 规则扩展按需交出与新建选择框的次序**（`agent`）：Spec 的 `builtin-profiles.md`、`conversation.md` 先写 planned；`agent/shared` 的常量与导出、`agent/backend/plugin.ts` 的按需贡献、`pickProfile` 的次序；先写“写作助手会话与星璃会话各开一次、没有 `duplicate-extension-id`”的探针用例（此时星璃岗位还没有，用一个只引用 `nbook.agent.rules` 的测试 Profile）。测试在 `agent.test.ts`、`agent/web` 的单测。提交一次。自跑：`bun test src/plugins/agent/agent.test.ts`、`bunx vitest run src/plugins/agent/web`（包脚本是 `test:vitest`）、`bun run typecheck`（包目录下）。手跑核对写作助手的 Profile 哈希前后不变（见“规则文件扩展按需交出”）。
2. **S2 星璃岗位、记忆契约与同 key 换版本**（`bots`）：Spec 的 `bots.md`、`memory.md`、`main-conversation.md` 先写 planned；第一步写读取契约导出的探针用例（见“人设与记忆节按槽的内容决定”的退路）；然后 `memory-contract.ts`、`memory.ts` 改 `implement`、`profile.ts` 原地改写（去 `hidden`、名字、元指令四个标签、`lyra_persona`、`role`、`work`、`writing`、抄来的产品规矩、`dependsOn`、`version "4"`）、`activate` 读人设文件、`persona.md`、`shared/contracts.ts` 与 `profile.ts` 文件头的两句注释；名字的改动（“常驻助手”改“星璃”）：`settings-page.test.ts:67,503`、`bot-settings-page.dom.test.ts:100,408,892`、Lab 样例（`bots/web/lab/samples.ts:90`、`fixtures.ts:124,125`）；`bots.test.ts:645` 的 `hidden: true` 改成断言没有 `hidden`。key 与其它测试、Lab 里写着 `nbook.bots.companion` 的地方都不动。测试在 `bots.test.ts` 与 `memory.test.ts`，用例（真实内核与真实 `nbook.agent`，不用替身）：
   - **用例 1 旧版本写下的日志，新代码打开**：不冻结文件，也不存二进制夹具（它会随 t27 的目录迁移与日志格式变化过期，也和 t27 的夹具互相耦合）。测试里自己定义一份旧版本的星璃岗位：声明（`agentProfile(COMPANION_PROFILE, {…})`，名字“常驻助手”、`hidden: true`、只引用模式扩展）与实现（`defineProfile`，key 同、`version: "3"`、旧 `role`、`work` 与旧模板），从 `git show v0.19.2:packages/neuro-book/src/plugins/bots/backend/profile.ts` 抄进测试文件。真实接口：`open(path, locate, {backend})`，`backend` 是给 `open` 新加的测试辅助参数，收 `createBotsBackendPlugin(locate)` 返回的 `PluginDefinition` 再返回一个改过的：把 `entries[0].contributions` 里 id 是 `nbook.bots.companion` 的那一项换成旧声明，把 `activate` 返回值里 `[PROFILES_POINT]` 的实现换成旧实现。**同一个状态根里开两次世界**（照 `bots.test.ts:1990-2016` 的写法）：第一个世界用换成旧定义的插件，建 bot（`botWith`）、对话两轮、压缩一次、`/reload` 一次，往 `profileSettings` 写这个 key 的模型与审批模式、往 `profile://` 写一个文件，记下此时的槽与第一次请求；`close(w)` 关掉；第二个世界用未改的 `createBotsBackendPlugin(locate)`，即登记新版本。产品代码不为测试加参数。断言：重新持有后 `bot-lyra` 是 `held`；日志里 `profileChanged` 多且只多一条，`reason: "code-updated"`、`profile` 是 `nbook.bots.companion`、`from` 是旧哈希、`hash` 是新哈希、新的 `manifest` 比旧的多 `nbook.agent.rules`，会话头与第一条 `created` 不变；槽 `persona`、`memory` 与第一世界相同（没有重新取快照）；系统块有 `meta_memory`、没有 `lyra_persona`，压缩摘要与历史里的旧轮还在，下一次请求里历史部分的消息逐块与旧请求的前缀相同、摘要原样；`nbook.agent.rules` 在 `reload` 之前不出内容、`reload` 之后读到 `user://AGENTS.md`；第一次请求的提示词里有表情包列表（白名单由空变 `builtin.lyra`）；`settings.json` 里这个 key 的设置原样在；`profile://` 的文件还在；对 fork 出的会话再开一次，也只多一条 `code-updated`。
   - **用例 2 bot 主对话的 fork（按槽决定，真实用例）**：建 bot 与主对话，取预览：系统块有 `meta_memory`、没有 `lyra_persona`，人设槽有内容。`fork` 主对话，取 fork 的预览：人设只出现一份（槽里那份，`lyra_persona` 没有）、有 `meta_memory`；`reload` 之后：槽清空、`lyra_persona` 出现、`meta_memory` 消失。再加一小段：建 bot 时 `persona.md` 写空，预览里 `lyra_persona` 出现、`meta_memory` 仍在。变异：把 `system` 里的判断换回按 `owner` 看，fork 那一段必须红。
   - **用例 3 书里的会话**：建一个有主项目、Profile 是星璃岗位的普通会话，系统块有 `meta_thinking`、`meta_daily`、`meta_format`、`lyra_persona`（内容是预设人设文件）、`project://`；没有 `meta_memory`、没有 `slot:persona`、没有 `slot-unplaced`。
   - **用例 4 人设读不到**：`locateBuiltin` 交一个没有 `lyra/persona.md` 的根，诊断 `bots.lyra-persona-unreadable`，书里的会话没有 `lyra_persona`，bot 照常建、主对话照常持有。
   - **用例 5 产品规矩两边都有**：写作助手与星璃岗位各取一份预览，系统块都含 `<addresses>`、`docs://agent/addresses.md`、`session://`。
   - `memory.test.ts`：契约导出的两个布尔：bot 会话里取快照前后、人设为空时、没有归属的会话里，各自的值与槽的有无一致。
   提交一次。自跑：`bun test src/plugins/bots/`、`bunx vitest run src/plugins/bots`（包目录下，包脚本是 `test:vitest`）、`bun run typecheck`、`bun test src/architecture.test.ts`。改完 `grep -rIn "常驻助手" packages/neuro-book/src packages/neuro-book/e2e docs/specs` 应为空。
3. **S3 界面与 e2e**：新建会话的选择框落在**所有**走 `pickProfile` 的路径：命令面板、右轨“新对话”按钮、会话面板、对话区按钮（不只命令面板里键入的那几处）。选择框在去掉 `hidden` 后必现：辅助函数里**确定地**等选择框出现，再按名字选“写作助手”（`expect` 它出现，不写成“出现时才选”：条件等待会与第一屏竞速，也会让漏改的地方空过）。辅助函数收成少数几个：`e2e/agent-chat.ts` 的 `newAgentSession`（命令面板路径，含 `files-explorer.e2e.ts:1227,1298`、`agent-subagents`、`page-agent`、`canon-write` ×2、`bots-chat` ×2、`agent-profiles.e2e.ts:132`、`agent-conversation.e2e.ts:94`、`support/page-agent-world.ts:116` 自己键入命令的写法都改成调它）、`agent-messages-rail.e2e.ts` 的 `createSession`（`:113-115`，被调 9 次：`:170,210,309,312,371,386,409,451,612`）与它直接点 `[data-messages-new-session]` 的两处（`:149`、`:399`）、`agent-conversation.e2e.ts:802` 直接点 `[data-messages-new-session]` 的一处。动手前 `grep -rn "data-messages-new-session\|newAgentSession\|新建 Agent 会话\|createSession" packages/neuro-book/e2e` 再核一遍，lab 里的（`lab-agent-ui.e2e.ts`）用自己的目录、实施时确认不经 `pickProfile`。`e2e/bot-settings.e2e.ts:339-373` 验收 3 改成“星璃”（`:371` 的选择器 key 不变）；`agent-profiles.e2e.ts` 补一条：星璃在可选一组、“后台”一组只有临时帮手与会话标题（定位用 `data-profile-rail-item`，分组的定位点实施时按页面现有的属性取），并核对“删除后回到第一项”（`:115` 的 `nbook.agent.main` 焦点）在多了星璃之后还成立；新增一条：点“新建”弹选择框、写作助手排第一、直接回车选到写作助手。新建的选择框里的“星璃”与 `bots-chat.e2e.ts:349` 的 `getByRole("dialog", {name: "星璃"})` 可能撞名：2026-12-07 grep，别的按“星璃”文字定位的都限定在 `[data-header-title]`、`aria-label` 或搜索框里；实施时再 grep 一遍，改了定位点先搜 e2e 辅助函数一起改再开大范围。
4. **S4 收口**：CHANGELOG、Spec 晋升前逐句核对、开发服务上手测（见“验证”）。

## 验收映射

| Spec 条目 | 覆盖 |
|---|---|
| `bots` 输出 3（声明、key、不 `hidden`） | `bots.test.ts`“bot 输出 3”（`:645` 附近）：目录里 `nbook.bots.companion` 是 `status: ok`、名字“星璃”、没有 `hidden`；新建的 bot 记录与主对话会话头的 Profile 仍是 `nbook.bots.companion`；真调 `switch_mode`、`agent_spawn` |
| `bots` 输出 3（bot 里的摆法、按槽决定） | `bots.test.ts`“验收 1：岗位 Profile 的摆法”（改）：系统块有 `meta_memory` 与 `slot:persona`、没有 `lyra_persona`；记忆块在历史前的 user 消息；用例 2 的前半段 |
| `bots` 输出 3（fork、人设为空） | 用例 2 |
| `bots` 输出 3（书里的会话） | 用例 3 |
| `bots` 输出 3（人设读不到） | 用例 4 |
| `bots` 输出 3（产品规矩两边一致） | 用例 5 |
| `bots` 输出 3 新句（同 key 升版本）、`main-conversation` 输出 10 新句与新验收 | 用例 1 |
| `memory` 输出 5 新句（导出） | `memory.test.ts` 新用例 |
| `main-conversation` 验收 1 | 不改；`bots.test.ts`“bot 验收 1、主对话验收 1”的会话头断言（`:188`）照过 |
| `bots` 输出 17、验收 3 | `bot-settings.e2e.ts` 验收 3（“星璃”） |
| `profile-settings` 输出 2（分组，行为不变） | `agent-profiles.e2e.ts` 新断言 |
| `conversation` 输出 1（先选、写作助手排第一） | `agent/web` 单测断言次序；`agent-profiles.e2e.ts` 新用例（回车选到写作助手）；其余 e2e 的新建会话经辅助函数各走一次选择框 |
| `builtin-profiles` 规则扩展按需交出 | S1 的探针用例（两种会话各开一次，没有 `duplicate-extension-id`）；星璃用例 1 里 `reload` 后读到 `user://AGENTS.md` |

结构测试只锁节名（标签名）、槽的位置与工具，不锁措辞（提示词规范）。

## 验证

- 单测与集成：上面各片的命令；收口 `bun run test:affected --since master`（提交之后要带 `--since`）。
- 类型与门禁：`bun run typecheck`（`packages/neuro-book`）、`bun run docs:check`、`bun run governance:check`。
- e2e（合入前一次）：`bot-settings.e2e.ts`（验收 3 的岗位名与 Profile 页聚焦）、`agent-profiles.e2e.ts`（分组、第一项焦点、新建选择框次序）、`bots-chat.e2e.ts`（升版本不涉及新状态根，主对话照常打开、回话）；加上因新建会话选择框改了的文件：`agent-messages-rail`（整个文件几乎每条用例都新建会话）、`agent-conversation`（含 `:802`）、`files-explorer`（经 `newAgentSession`，有已知的原有失败，基线要记行号）、`agent-subagents`、`page-agent`、`canon-write`（`agent-chat.ts` 与 `support/page-agent-world.ts` 是辅助函数，跟着用到它们的文件跑）。合计 9 个文件，超过 8 个，要写 `NB_E2E_WIDE="新建会话多一步选择 Profile 之后，各条新建路径（命令面板、右轨按钮、会话面板）的用例都仍能走到欢迎页"`。实施前在起点上各跑一遍记基线。实施中只重跑改到的那一个。
- 升级路径：S2 的用例 1 是主要证据。S4 再对开发状态根的拷贝（`cp -r`，不动原目录）开一次，看 `bot-lyra` 的日志尾多一条 `code-updated`、人设与记忆在。
- 写作助手不受影响：S1 手跑核对哈希（见“规则文件扩展按需交出”）。
- 开发服务上手测（开发者，提示词效果不建评测）：已有 `lyra` 的主对话在升级后照常、口吻换成新写法、不重复叙述旧事；书里新建一个“星璃”会话，问一个写作问题与一个闲聊问题，看思考里是真典、回复是星璃、不提 bot 里的往事；点“新建”时的选择框（写作助手排第一）与 Profile 页的分组；在星璃主对话里 fork 一支，看人设没有重复。
- 未验证边界：真实模型下双人格写法在书里的效果、英文元指令对各家模型的影响只靠手测；没有自动评测。已有长对话换新提示词后的口吻衔接（旧摘要与新系统块并存）只靠手测。契约读取与按需扩展同 id 的两处假设在 S1、S2 的探针用例里首次验证，计划里的做法是从代码推断的。

## 不做与风险

- 不做：星璃岗位的开场指令（`starters`）；记忆种子（另建 Task，问题 5）；改已有 bot 的 `persona.md`（问题 4）；书里的星璃读写 bot 的记忆（问题 1）；换 bot 的岗位（`bots.md` 输出 6：建好不变）；换 key 或迁移任何已有数据、业务代码里认旧 key（决定 6：key 没换，没有“旧”key）；英文元指令改中文（提示词规范允许角色型 Profile 的英文元指令分节保留，开发者调过 22 版）；改写作助手、建共用节或共用布局的模块；“从预设重置已有 bot 的人设”（用户只能手改 `persona.md`，如需要另建 Task）。
- 风险：去掉 `hidden` 让每次点“新建”都先弹选择框（见“新建会话的选择框…”一节），所有用户都多一步。是决定 2 与现有 Spec 的直接后果，计划按它做；开发者若嫌这一步多，要改的是 `conversation.md` 输出 1 的规则，备选见“待开发者确认”1，不是这个 Task 的范围，需另定。
- 风险：升级后已有 bot 的主对话在下一次请求就换上新系统块、多出 Skill 与表情包、缓存失效一次，对话口吻可能突然变；摘要与旧轮里的口吻留着。这是同 key 换版本的本意（决定 6），写进 CHANGELOG，手测看衔接。
- 风险：key 叫 `companion` 而岗位是星璃，读代码的人会被名字带偏。靠 `contracts.ts` 与 `profile.ts` 文件头的注释兜；是决定 6 为免迁移接受的代价。
- 风险：别人用星璃岗位配一个不是星璃的人设（第三方预设或用户改了 `persona.md`），元指令里的真典与星璃会和人设冲突。星璃岗位本来就是给星璃的；需要别的人设的预设自带岗位，Spec 输出 3 写明。第三方预设绑写作助手时，人设与记忆经缺省布局一起进系统块（写作助手的现状），没有星璃那种摆法，已知限制。
- 风险：bot 主对话的 fork 里 `bot://` 仍不能用，直到 fork 第一次压缩、`/reload` 或 `/clear`；到那时人设换成岗位自带的那份（见“人设与记忆节按槽的内容决定”）。已知限制，不加机制。
- 风险：产品规矩在星璃岗位里抄了一份，以后改了漏改一边；用例 5 只锁标签与地址写法，不锁措辞，措辞漏改靠改的人注意。是不建共用节的代价（共用节对 bot 不合适，写作助手又不动）。
- 风险：`nbook.agent.rules` 在 `nbook.agent` 里有两份（写作助手内嵌的、按需交出的），实现是同一个函数造的；以后改规则文件扩展的行为时两份一起变（同一份实现），但装配清单不同，改它的 `version` 会影响两边的哈希。靠 `rules.ts` 里一句注释提醒。
- 风险：t32 会改 `projects://<短名>/` 的写法；星璃 `role` 里没书的那句随 t32 改。
- 风险：version 序号靠人升，忘升时内核不报（哈希没变）；因为本 Profile 的系统块每次现算、不自定义渲染，实际无害（推断，没有专门的测试）。

## 待开发者确认

1. 去掉 `hidden` 之后每次点“新建”都多一步选 Profile（写作助手或星璃；写作助手排第一，回车选它）。按现有 Spec 的规则做。若嫌多，备选规则：（a）照现状，每次问；（b）给 Profile 加一个“不进新建选择、但仍在 Profile 页可选”的标记（不叫 `hidden`），星璃只在会话面板里另一条入口选，新建缺省仍是写作助手；（c）新建缺省仍是写作助手、选择框改成按住修饰键才弹。要选（b）或（c）要另改 `conversation.md` 输出 1 与界面代码。
2. 星璃在 bot 的主对话里也会读 `user://AGENTS.md`（用户写给写作助手的作者规矩，最多 32 KiB，进开场，下次压缩、`/reload`、`/clear` 起生效；注入语写“优先于上面的工作习惯”）。按现状这是引用规则扩展的直接结果，计划写成明确的行为：Spec 输出 3 与 CHANGELOG 都写“用户级与书级规矩都进开场”。若不要，改法是规则扩展按会话归属判断，有归属时只读 `project://`（bot 没有书，等于不读），要多改规则扩展与写作助手共享的那份实现，需另定。

低风险的内部命名不交开发者：`COMPANION`、`companionProfile()` 与文件名 `profile.ts` 沿用，与常量 `COMPANION_PROFILE` 一致（决定 6 只明说了常量，这里同理）。

## 设计审查的处理

第 3 稿尚未做设计审查（第 2 稿也没有）。第 3 稿定稿后派设计审查，审查意见回来后在这里按条写去向（采纳、不改及理由）。

### 2026-12-07 决定 6 带来的改动

相对第 2 稿，逐条落在哪里：

1. 去掉“已有 bot 与主对话：交 t27 的迁移”一节（迁移清单七行表、“迁移没跑时新代码的表现”、合入顺序）：整节删，换成“关键设计”里的“已有 bot 与主对话：同 key 换版本”。
2. 去掉对 t27 的依赖：Context 的问题 2 条、依据（t27 一行改成“已取消迁移，不依赖”）、切片 S1 的“不依赖 t27”、S4 的“确认 t27 的迁移已合入”、验证里的“升级路径：t27 的测试”与手测里“跑 t27 的迁移”、风险里的“t27 没跟上”与“迁移清单漏一处”两条。
3. 去掉换 key 的写法：“key 与名字”一节的 `nbook.bots.lyra`、`LYRA_PROFILE`、文件改名 `lyra-profile.ts`、导出 `LYRA`、`lyraProfile`，改成沿用旧 key 与全部旧标识符；`plugin.ts:27` 缺省预设的岗位“改成 `LYRA_PROFILE`”改成“不改”；`version`“新 key 从 1 起”改成三段式、序号从 4 起（“`version`”小节）。
4. Spec 改动：删去 `main-conversation.md` 验收 1 的改 key、`bots.md` 输出 2（`:71`）、输出 6（`:80`）的补句与公开接口（`:247`）的改 Profile key、`memory.md` 验收 1（`:187`）的 key；名字相关的保留（输出 17、验收 3）；新增输出 3 与 `main-conversation.md` 输出 10 的“同 key 升版本不算换 Profile”一句与对应验收；CHANGELOG 去掉“key 换成 `nbook.bots.lyra`、由升级时的迁移改”。
5. 验收映射：删“`bots` 输出 6 新句（改 key 走迁移）”一行；“`bots` 输出 2、3（声明、key）”一行里的“没有 `nbook.bots.companion`”与“新 key”断言删；新增“同 key 升版本”一行（用例 1、2）。
6. 切片 S2：删“所有写着旧 key 的测试与 Lab 文件”的改动与“目录里没有 companion”的断言，改成只改“常驻助手”这个名字的 14 处和 `bots.test.ts:645` 的 `hidden`；S2 的收尾 grep 从“应只剩 t27 迁移里的旧 key”改成“`常驻助手` 应为空”。
7. “不做与风险”：删“业务代码里认旧 key 或写兼容迁移”里的迁移除外说法与 t27 的两条风险；新增升级后口吻变化、key 名带偏读者、version 序号忘升三条风险，和新建会话多一步的风险。
8. 新增“后台一组与其它界面”里对新建会话选择框的核对（第 2 稿的“多一项、缺省仍是写作助手”不准）与 S3 对 10 处 e2e 新建会话的处理，以及“待开发者确认”一节。
9. 合入顺序不再受限：t31 可以独立合入、发版；开发状态根不需要备份。

### 2026-12-07 第 3 稿审查带来的改动

第 3 稿由 Sonnet 做了设计审查（11 条：重要 4、建议 7，[原文](evidences/design-review-sonnet.txt)），主会话读代码逐条核对后的处理见[处理表](evidences/design-review-disposition.txt)。逐条落在第 4 稿哪里：

1. **e2e 影响面漏列（改）**：“切片”S3 与“验证”的 e2e 清单补 `agent-messages-rail`（`createSession` 调 9 次与两处直接点按钮）、`agent-conversation.e2e.ts:802`、`files-explorer`（经 `newAgentSession`）；辅助函数确定地等选择框出现再选“写作助手”；清单 9 个文件，“验证”里写了 `NB_E2E_WIDE` 的理由。
2. **fork 里出现两份人设（改，真设计问题）**：新增“关键设计”的“人设与记忆节按槽的内容决定”：契约导出两个布尔、星璃的 `system` 读它；fork 的真实用例与退路写在同一小节；S2 用例 2。Spec 改动：`bots.md` 输出 3、`memory.md` 输出 5。
3. **共用节对 bot 不合适（改，推翻问题 6）**：“星璃岗位的提示词”自己写一份，`role` 沿用旧常驻助手的两句、`work` 与 `writing` 按星璃的口吻改、产品规矩抄一份；不建 `agent/shared` 的共用节与共用布局；规矩漏改一边靠 S2 用例 5。Context 里问题 3、问题 6 两条标明是主会话的改动、不是开发者的决定。
4. **元指令残留文件名、记忆节没有独立标签（改）**：“星璃岗位的提示词”第 1 条：拆成 `meta_thinking`、`meta_memory`、`meta_daily`、`meta_format` 四个标签，删除清单列出 `08-private-habits.md`、`02-star-sea.md`、`03-atrium-and-books.md` 等并要求 grep 核对，各节去编号、提到工具用 `<ToolName>`；测试按标签名断言（用例 1、2、3）。
5. **三段式 `version` 过度（改）**：“`version`”小节：手升的整数，起点 `"4"`，不含人设哈希与共用节版本；忘升无害，写进 `profile.ts` 注释。
6. **bot 里也读 `user://AGENTS.md`（改）**：写成明确的行为进“已有 bot 与主对话”表、`bots.md` 输出 3、CHANGELOG，列入“待开发者确认”2。
7. **用例 2 的旧代码夹具（改）**：S2 用例 1 改成测试里自己定义旧版本的声明与实现，同一状态根开两次世界、第二次用未改的插件（即登记新版本），不存夹具、不与 t27 耦合；用 `open` 新加的测试辅助参数包住 `createBotsBackendPlugin`，产品代码不为测试加参数。
8. **写作助手的改动超范围（不改，整个不动）**：“写作助手：不动”。去掉 `hasProject` 分支、`personaMemoryLayout()`、共用节与规则扩展的改法；星璃引用规则扩展改成“在 `nbook.agent` 里再交一份按需的”（“规则文件扩展按需交出”），写作助手的内嵌扩展与 version 不变。Spec 改动随之收窄（`builtin-profiles.md` 只补规则扩展一句，`memory.md` 的“不承诺”与验收 1 不改）。第三方预设绑写作助手时的表现记为已知限制（照现状，人设与记忆都进系统块）。
9. **新建选择框的次序（改）**：“新建会话的选择框…”一节的“选项的次序与缺省”：`pickProfile` 固定写作助手第一、星璃第二，`conversation.md` 输出 1 补一句，单测与 e2e 各一条；“待开发者确认”1 给出备选规则。
10. **CHANGELOG 的“怎样换成新版人设”（改）**：“Spec 与文档改动”表 CHANGELOG 一行改成“已有 bot 的人设文件不变，新建的 bot 用新版人设”；“预设与人设文件”写明没有“从预设重置”，“不做”里记另建 Task 的可能。
11. **Spec 行号漂移（改）**：全文对 Spec 一律按输出编号与小节名引用，不写行号；代码仍写文件:行。

另外两处主会话改第 4 稿时顺带更正（不是审查条目）：第 3 稿“Spec 与文档改动”表里 `memory.md` 的“不承诺”补写作助手一句，写作助手不动后删掉；验收映射里“`builtin-profiles` 输出 1 有书、没书两版”与“bots 验收 6 改成写作助手当岗位时人设在系统块、记忆在 user 消息”两行随写作助手不动删掉。
