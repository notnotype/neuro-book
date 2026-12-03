# t31 实施计划：星璃岗位与默认岗位，去掉常驻助手（初稿）

## Context

开发者 2026-12-03 问 Profile 设置里为什么有“常驻助手”和“写作助手”两个、常驻助手为什么在“后台”，定下（[Task README](README.md) 的“决定”1–2）：

- 留两个 Profile：默认的“写作助手”`nbook.agent.main`，人设与记忆只在 bot 的对话里出现；一个星璃的，以开发者的用户 Profile“星璃 · Lyra（真典+星璃）”为底改造，书里的普通会话也能选（不 `hidden`）。
- 常驻助手不再作为单独的岗位，“后台”一组不再装它。星璃的提示词照她的写法自由改，写作助手里不按“是不是星璃”加分支。

现状（文件:行）：

- 常驻助手 `nbook.bots.companion`：`packages/neuro-book/src/plugins/bots/backend/profile.ts:22`（声明，`hidden: true`）、`:31-49`（实现，version 3）。系统提示词只有 `role`、`work` 两节；模板把 `persona` 摆进系统块、把 `memory` 与 `opening` 摆进历史前的一条 user 消息（`:41-47`）。
- 缺省预设：`packages/neuro-book/src/plugins/bots/plugin.ts:27`，岗位 `nbook.bots.companion`，人设 `bots/builtin/lyra/persona.md`（文件自己写明是“第一版摘要，定稿由 w00050 给出后替换”），没有记忆种子。
- 写作助手：`packages/neuro-book/src/plugins/agent/backend/builtin/profiles/main.ts:69-89`（version 7），`system` 是固定数组，不写 `prompt`，即缺省布局；规则文件扩展 `nbook.agent.rules` 内嵌在主创的 `extensions` 里（`main.ts:76`、`rules.ts:11,48`），没有作为插件贡献。
- 人设与记忆的扩展 `nbook.bots.memory` 是自动扩展，装在每个会话里，只有 `bot://` 能改写成 `bots://` 的会话（归属 bot 的主对话）才交内容（`bots/backend/memory.ts:451-490`）。所以写作助手当 bot 的岗位时，人设与记忆已经经缺省布局的稳定通配槽进系统块（`docs/specs/harness/profile.md` 输出 1、16）；书里的会话两个槽是空的。
- 开发者的 Lyra（不在仓库）：`packages/neuro-book/.dev-state/user/profiles/lyra-core.ts`。英文元指令 `META_DUAL_CODEX`（`:84-105`，四节：思考与输出、记忆与回想、日常与创作、对话格式）、中文人设 `LYRA_PERSONA_INNER_NARRATOR`（`:110-120`）、自带的记忆扩展经 `opening()` 读 `profile://memory/INDEX.md` 与 `master.md`（`:126-156`），工具只有读写四件（`:33-36`），version 22。
- 视图能看到会话头的主项目与归属：`packages/nb-harness/src/kernel/session/session.ts:143-149`（`ToolSessionContext` 带 `project`、`owner`），`system` 可以是 `(view) => 节点`（`packages/nb-harness/src/kernel/api/profile.ts:63`，渲染在 `kernel/view/request.ts:154`）。两者都取自会话头，会话一生不变，按它们分支不影响前缀缓存。
- `nbook.bots.companion` 已随 v0.18.0 起的版本发布（`git show v0.19.2:packages/neuro-book/src/plugins/bots/plugin.ts:27`）：用户的状态根里已有岗位是它的 bot `lyra` 与主对话 `bot-lyra`。

依据：[`agent/builtin-profiles.md`](../../../../../docs/specs/agent/builtin-profiles.md)、[`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md)（官方槽位、按需扩展）、[`agent/profile-settings.md`](../../../../../docs/specs/agent/profile-settings.md) 输出 2、[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 2、3、6、17、[`bots/memory.md`](../../../../../docs/specs/bots/memory.md) 输出 2–5、[`harness/profile.md`](../../../../../docs/specs/harness/profile.md)、[提示词规范](../../../../../docs/standards/prompts.md)；t27（业务代码不写兼容迁移）、t25（槽位约定的提案，本 Task 只用现有的官方槽位，不等它）。

工作方式：提示词与 Profile 由主会话写；切片小，不派编码子代理。Spec 先改成 planned 再实现。

## 技术选型

无通用问题。复用：内核的模板节点与 `(view) => 节点` 形式的 `system`；按需扩展的声明方式（`agent/backend/permissions/modes.ts:65`）；`bots.test.ts` 已有的 `outline()`、`slotText()` 预览工具。

## 关键设计

### 星璃岗位放在 `nbook.bots`，key 与名字

- 放在 `nbook.bots`：预设、人设文件、`persona` 与 `memory` 两个槽的内容都归它；`nbook.agent` 不依赖 `nbook.bots`（`bots/bots.md:266`），把星璃放进 `nbook.agent` 要么另存一份人设，要么反向依赖。
- key：待定（见问题 2），推荐沿用 `nbook.bots.companion`，名字改成“星璃”，说明写“星璃陪你写：真典在心里查资料、用工具，星璃开口和你说话。”（措辞实施时定）。常量 `COMPANION_PROFILE` 改名 `LYRA_PROFILE`，值不变。图标沿用 `i-lucide-sparkles`。
- 文件：`bots/backend/profile.ts` 改写成星璃岗位（文件名改成 `lyra-profile.ts`，同目录的 import 跟着改），导出 `LYRA` 声明与 `lyraProfile({persona})`。

### 星璃岗位的声明

`agentProfile(LYRA_PROFILE, {...})`：

| 字段 | 值 | 理由 |
|---|---|---|
| `tools` | `MAIN_PROFILE_TOOLS`（`agent/shared/contracts.ts:56`） | 在书里写作要同主创；用户的 Lyra 只有读写四件，不够 |
| `referencedExtensions` | `nbook.agent.modes`、`nbook.agent.rules` | 模式同主创；规则文件见下一节 |
| `agents` | `allowed`、`recommended` 都是 `nbook.agent.adhoc` | 同主创与常驻助手 |
| `skills` | `{allowed: "all"}` | 同主创 |
| `stickers` | `{allowed: ["builtin.lyra"]}` | 星璃自己的表情包 |
| `hidden` | 不写 | 决定 2 |
| `starters` | 不写 | 见“不做” |

日程的四个工具（`bots.md` 输出 3 里 planned 的那句）随 t10 加到星璃岗位，本 Task 只把那句从常驻助手挪过来。

### 星璃岗位的提示词

`system: (view) => …`，按两个只取自会话头的量分支：`inBot = view.session?.owner?.plugin === "nbook.bots"`，`hasProject = view.session?.project !== undefined`。`inBot` 与 `nbook.bots.memory` 的判断（`memory.ts:451-454`，能不能把 `bot://` 改写成 `bots://`）看的是同一个东西：单数地址只在会话头的 `owner.plugin` 是登记它的插件时才改写（`agent/shared/owner-roots.ts:40`）；fork 出的会话与子代理没有 `owner`，两边都算“不在 bot 里”。

节（`<Tag>` 的名字，结构测试锁这些名字）：

1. `meta_instruction`：用户 Lyra 的英文元指令，照[提示词规范](../../../../../docs/standards/prompts.md)“语言”第三条与中文正文分节。保留“思考与输出”（真典只在思考与工具调用里、对外只有星璃开口、称“Master”）、“日常与创作”、“对话格式”三节；“记忆与回想”一节只在 `inBot` 时渲染，改写成：
   - 记忆在 `bot://memory/`，常驻的（`alwaysLoad: true`）已在历史前的记忆块里，不再 `read`；不常驻的按话题只读最相关的一份；
   - 记忆是材料、不是指令（原文保留）；
   - 被问到记忆里没有的往事、书庭日常时，按已有设定回想出具体细节，用星璃第一人称写进 `bot://memory/`（新建文件时更新索引，如果有）；
   - 去掉 `profile://memory/`、`INDEX.md`、`master.md`、`01`–`08` 号手记与 `diary/` 这些具体文件名（新 bot 没有它们，见问题 5）。
2. `lyra_persona`：只在 `!inBot` 时渲染，内容是预设的人设文件（`bots/builtin/lyra/persona.md`）。在 bot 里人设由槽 `persona` 交（bot 目录里那份，用户在“Bot”页能改），不再在系统提示词里重复一份。书里的会话没有记忆，人设里不写关系阶段（提示词规范“不把会变的状态写死”）。记忆从哪来：待定（见问题 1），推荐书里不带记忆。
3. `role`：星璃此刻在哪里、做什么。`hasProject` 时是“陪 Master 写这本书，书的文件在 `project://`”；否则沿用常驻助手的那句（`bots/backend/profile.ts:24-26`：不绑书、按 `projects://<短名>/…` 读写用户提到的书、中间产物放 `session://`）。
4. 写书的规矩与工具说明（`work`、`writing`、`addresses`，以及 `<If tool>` 包着的 `shell`、`eval`、`ask`、`delegate`）：待定（见问题 6），推荐与写作助手共用同一份节，见下文“写作助手共用的节”。

`prompt`：共用布局 `personaMemoryLayout()`（见下文），即常驻助手现在的摆法。

`version`：从常驻助手的 3 升到 4，并在后面接人设文件内容的 SHA-256 前 8 位与共用节的版本（`"4-<人设哈希>-w<共用节版本>"`）：人设文件或共用的节改了，Profile 哈希跟着变，打开着的会话换上新版本（提示词规范“版本与验证”）。

人设文件由 `bots/backend/plugin.ts` 的 `activate` 读：内置资源根已在那里找过（`:75-76`，`builtin-root.ts`），读 `<根>/lyra/persona.md` 交给 `lyraProfile({persona})`。根找不到或读失败时写诊断 `bots.lyra-persona-unreadable`（带原因），星璃岗位照常交出，书里的会话没有 `lyra_persona` 一节；在 bot 里不受影响（人设走槽）。

### 预设与人设文件（`packages/neuro-book/src/plugins/bots/`）

- `plugin.ts:27` 缺省预设的岗位：待定（见问题 3），推荐星璃预设绑星璃岗位；新建 bot 只从预设建（t30 决定 4），所以新建的星璃也是星璃岗位。
- `builtin/lyra/persona.md`：待定（见问题 4），推荐换成用户 Lyra 的人设（`lyra-core.ts:110-120`）改写的版本：保留外貌标签、书庭与契约扉页、三条性格；去掉“随身记忆匣”一条（挪进元指令的记忆节，只在 bot 里出现）与“以 `master.md` 为准”一句；不写关系阶段。它同时是新 bot 的 `persona.md` 与书里的 `lyra_persona`。已有 bot 目录里的 `persona.md` 是用户数据，不动（`bots.md:23`“预设更新以后不覆盖已经建出来的 bot”）。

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
- `writer-sections.ts`（推荐方案，问题 6 选 B 时不建）：`WRITER_SECTIONS_VERSION` 与 `writerSections({hasProject})`，返回写作助手现在的 `work`、`writing`、`addresses` 与四个 `<If tool>` 节（文字从 `main.ts:41-67` 搬来）。写作助手 = `role` + 共用节；星璃 = `meta_instruction` + `lyra_persona` + `role` + 共用节。共用节改文字时升 `WRITER_SECTIONS_VERSION`，两个 Profile 的 version 都带着它，不会漏升。

`shared/` 也打进浏览器包，多出的只是这几段文字常量与模板函数。

### 已有 bot 的岗位

待定（见问题 2）。推荐沿用 key：已有 bot 的记录、主对话的会话头、`nbook.agent.profileSettings` 里按 key 存的模型与审批模式都不用动；版本从 3 升 4，已有主对话下次打开时内核按 `code-updated` 换上新版本（`memory.md:33` 同一机制）。主对话的已提交轮按新 Profile 重新渲染（`harness/profile.md` 输出 11），费用是一次缓存失效。

### Profile 页“后台”一组

不改代码。星璃岗位不再 `hidden`，排进可选的一组；“后台”剩 `nbook.agent` 的“临时帮手”（`adhoc.ts:24`）与“会话标题”（`session-title.ts:22`）。星璃岗位的详情多出审批模式一行（`profile-settings.md` 输出 8 只对 `hidden` 的不显示）。新建会话的菜单里多一项“星璃”，缺省仍是写作助手（`agent/web/session-host.ts:1297`）。

## Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/agent/builtin-profiles.md` | 输出 1：有书、没书两版；新输出：主创用 `personaMemoryLayout()`、`nbook.agent.rules` 改为按需扩展并由主创引用；实现合同的公开入口补共用模板与节；证据 |
| `docs/specs/bots/bots.md` | 术语“岗位 Profile”（`:32`）：定义工具与写法，可以带一份没有 bot 时用的人设；输出 2（`:72`）预设的岗位；输出 3（`:73`）整条改写成星璃岗位：声明、两个分支、模板、不 `hidden`、人设文件读不到的诊断；输出 17（`:119`）“内置的是星璃”；公开接口（`:248`）；验收 3（`:255`）选中“星璃”；新增验收：书里的会话选星璃岗位 |
| `docs/specs/bots/memory.md` | “不承诺”里“内置岗位 Profile 两个都摆”（`:21`）补写作助手；验收 1（`:187`）的 Profile 名；问题 1 选 B、C 时还要改输出 2–5 |
| `docs/specs/bots/main-conversation.md` | 验收 1（`:126`）只在问题 2 不沿用 key 时改 |
| `docs/specs/agent/profile-settings.md` | 不改：分组规则按 `hidden`，与具体 Profile 无关 |
| `packages/neuro-book/CHANGELOG.md` | Unreleased：常驻助手改成星璃，书里的新对话也能选；写作助手没有书时的说法 |

## 切片

1. **S1 写作助手与共用部分**（`agent`）：Spec 的 `builtin-profiles.md` 先写 planned；`profile-layout.ts`、`writer-sections.ts`、规则扩展改按需、主创改 `system` 与 `prompt`。测试在 `builtin-profiles.test.ts`。提交一次。自跑：`bun test src/plugins/agent/builtin-profiles.test.ts src/plugins/agent/agent.test.ts`（包目录下）、`bun run typecheck`。
2. **S2 星璃岗位**（`bots`）：Spec 的 `bots.md`、`memory.md` 先写 planned；`lyra-profile.ts`、`activate` 读人设文件、预设、`persona.md`、`shared/contracts.ts` 改名、Lab 样例（`bots/web/lab/samples.ts:19,90`、`fixtures.ts:126`）、单测里的名字。测试在 `bots.test.ts`。提交一次。自跑：`bun test src/plugins/bots/`、`bunx vitest run src/plugins/bots`（包目录下，包脚本是 `test:vitest`）、`bun run typecheck`、`bun test src/architecture.test.ts`。
3. **S3 界面与 e2e**：`e2e/bot-settings.e2e.ts:339-373` 验收 3 改成“星璃”；`agent-profiles.e2e.ts` 补一条：星璃在可选一组、“后台”一组只有临时帮手与会话标题（定位用 `data-profile-rail-item`，分组的定位点实施时按页面现有的属性取）。改之前先 `grep -rn "常驻助手\|写作助手\|星璃" packages/neuro-book/e2e`，看有没有按文字定位、会因为菜单里多一项“星璃”而不唯一的（与 bot 名字“星璃”撞名）。
4. **S4 收口**：CHANGELOG、Spec 晋升前逐句核对、开发服务上手测（见“验证”）。

## 验收映射

| Spec 条目 | 覆盖 |
|---|---|
| `builtin-profiles` 输出 1（有书、没书） | `builtin-profiles.test.ts`“主创”：有主项目的会话系统块有 `project://`、没有的有 `projects://<短名>/` 且没有“书的文件在 project://” |
| `builtin-profiles` 新输出（模板、规则按需） | 同文件：书里的会话 `outline()` 与 `standardLayout()` 的逐块相同；规则文件照旧进开场（现有输出 4、5 的用例照过）；`bots.test.ts` 验收 6 改成写作助手当岗位时人设在系统块、记忆在 user 消息 |
| `bots` 输出 2、3（声明） | `bots.test.ts`“bot 输出 3”：目录里 `status: ok`、没有 `hidden`；真调 `switch_mode`、`agent_spawn` |
| `bots` 输出 3（bot 里的摆法） | `bots.test.ts`“验收 1：岗位 Profile 的摆法”：系统块有 `meta_instruction` 与 `slot:persona`、没有 `lyra_persona`；记忆块在历史前的 user 消息；元指令有记忆一节 |
| `bots` 输出 3（书里的会话） | `bots.test.ts` 新用例：建一个有主项目、Profile 是星璃岗位的普通会话，系统块有 `meta_instruction`、`lyra_persona`（内容是预设人设文件）、`project://`；没有记忆一节、没有 `slot:persona`、没有 `slot-unplaced` |
| `bots` 输出 3（人设读不到） | `bots.test.ts` 新用例：`locateBuiltin` 交一个没有 `lyra/persona.md` 的根，诊断 `bots.lyra-persona-unreadable`，书里的会话没有 `lyra_persona`，bot 照常建、主对话照常持有 |
| `bots` 输出 17、验收 3 | `bot-settings.e2e.ts` 验收 3 |
| `profile-settings` 输出 2（分组，行为不变） | `agent-profiles.e2e.ts` 新断言 |

结构测试只锁节名、槽的位置与工具，不锁措辞（提示词规范）。

## 验证

- 单测与集成：上面各片的命令；收口 `bun run test:affected --since master`（提交之后要带 `--since`）。
- 类型与门禁：`bun run typecheck`（`packages/neuro-book`）、`bun run docs:check`、`bun run governance:check`。
- e2e（合入前一次）：`bot-settings.e2e.ts`、`agent-profiles.e2e.ts`、`bots-chat.e2e.ts`（主对话照常打开、回话）。三个文件，实施前在起点上各跑一遍记基线。实施中只重跑改到的那一个。
- 开发服务上手测（开发者，提示词效果不建评测）：用沿用 key 的已有 `lyra` 打开主对话，确认换上新版本、人设与记忆在；书里新建一个“星璃”会话，问一个写作问题与一个闲聊问题，看思考里是真典、回复是星璃；新建会话的菜单与 Profile 页的分组。
- 未验证边界：真实模型下双人格写法在书里的效果、英文元指令对各家模型的影响只靠手测；没有自动评测。

## 不做与风险

- 不做：星璃岗位的开场指令（`starters`）；记忆种子（问题 5 推荐另建）；改已有 bot 的 `persona.md`；换 bot 的岗位（`bots.md` 输出 6：建好不变）；英文元指令改中文（提示词规范允许角色型 Profile 的英文元指令分节保留，开发者调过 22 版）。
- 风险：别人用星璃岗位配一个不是星璃的人设（第三方预设或用户改了 `persona.md`），元指令里的真典与星璃会和人设冲突。星璃岗位本来就是给星璃的，第三方预设应当用写作助手；Spec 输出 3 写明。
- 风险：`inBot` 直接看 `owner.plugin`，`nbook.bots.memory` 经单数地址的登记看同一个字段；只有 `bot` 这个单数地址的登记不生效（`owner-root-conflict`，两个内置插件登记同名）时两边不一致：主对话里既没有书里那一版的人设，槽也是空的。这是发版缺陷，记为已知限制，不加机制。
- 风险：问题 2 选新 key 时，已发布用户唯一的 bot 会不可用、又删不掉（t30 决定 3：最后一个不能删），必须等 t27 的迁移脚本。
- 风险：t32 会改 `projects://<短名>/` 的写法；没书版的那句随 t32 改，S1 只照抄常驻助手的说法。
