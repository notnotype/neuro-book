# 收下正文以后记账：调研与方案

> 给作者和产品决策者看：先看下面这半页结论就够拍板；后面是逐条技术方案、代码与规范依据，以及《星瑕》第 2、3 章真实数据走查。

---

## 半页结论

1. **为什么现在收下正文后还显示“3 条未写”？**
   系统里一条节拍算不算“已写”，不是按开关存的，而是看这条节拍有没有挂上一条**正文里的原句**，且那句此刻还在正文里。现在点“收下”只把稿写进了 Markdown 文件，没有人去把节拍和正文句子对上号；细纲页因为偷看了写作服务的收稿记录才显示“写完了”，目录和粗纲页看的是世界引擎，两边就对不上。
2. **收下正文以后怎么记账（A + B 合成一条后台流程）**
   收下正文后，写作服务发出 `onAccepted` 信号，自动在后台启动一条 `nb-workflow` 流程（`记账 · 第 N 章`），自动进“后台任务”和“工作流”列表，平时不弹窗、不抢焦点：
   - **只调 1 次主力模型**（把编号正文、本章未写节拍、涉及的精简设定快照一次送进去，省一半时间和费用），同时产出 **A（节拍对哪一句）** 和 **B（设定、知情、伏笔、人物目标、因果要怎么更新）**。
   - **程序逐字核对**，不盲信模型：原句必须能在正文里按字面找到并自动标第几次出现；数值必须能在原文里读出且排除“大概、左右”等约数；冲突和因果倒置靠世界引擎 `preview` 提前拦住。
   - **一次原子写入，一步全退**：把 A 和 B 里有把握的改动合成 **1 次世界修订**（`what: "bookkeeping"`）写进去，立刻让目录圆环、粗纲页、下一章细纲全部同步；它不进作者自己的剧情 Ctrl+Z 撤销栈，但点一下通知里的「撤回」就能把整次记账干净退回，不伤作者自己改的别的内容。
3. **平时不打扰，拿不准的才问（最多 3 条）**
   - 全部有把握：右上角轻提示一句“第 N 章已记账：对上 X 条节拍，更新 Y 处设定 [看明细] [撤回]”，几秒后自动收进通知中心。
   - 有矛盾或重大拿不准（如外貌颜色撞车、金额没写明、人物生死/绝密揭示/新建条目）：矛盾项记成引擎原生的“待定（`held`）”，其余放进工作流确认卡，**一章最多问 3 条**，每条引原句、给两个按钮，点通知或后台任务“等你处理”去拍板；不新增任何常驻栏位。
4. **待拍板项：改成“先列出来等点头再写”差在哪？**
   总管建议**先写能退、拿不准才问**（上面这套）。若改成“每次都先列清单等点头”，区别只在写入前多一道人工门：优点是零先斩后奏；缺点是收下正文后目录会一直卡在“3 条未写”，打断连写下一章的心流，也偏离“场景模式下设定和因果交给 Agent 维护”的定位。折中办法是 **A（标已写）永远自动落盘，只把开关留给 B**。
5. **校对（章节体检）怎么接**
   章节体检现在已经能查穿帮、提前泄底、违反写作指示与决策、伏笔物件异动、没记的新事（最多约 27 次模型调用），但结果目前只是一串不能点的文字、也没进后台任务。建议**收下后由作者手动点一下再跑**（太贵不自动跑），包进 `nb-workflow` 后台任务；利用现有的“正文标记（`note` 虚线）”直接画在稿纸对应原句上，补齐“按区间打开行内编辑器并预填病灶要求”的接口，就能在稿纸上点一句直接圈进改写框。
6. **分三步实装，第 1 步做完闭环就通**
   - **第 1 步**：接通后台流程 + A（节拍对原句标已写，顺带让原挂在节拍上的设定/伏笔/揭示自动生效）+ 一句话通知与一键撤回 → **闭环立刻打通**。
   - **第 2 步**：在同一次模型调用里打开 B（新事实、设定、核对点、知情、伏笔、目标、因果）+ 拿不准确认卡（≤3 条）+ 手写章手动入口 + 整稿 Ctrl+Z 联动提醒。
   - **第 3 步**：章节体检进工作流 + 稿纸虚线标记 + 一键转行内编辑器改稿。

---

## 一、现状盘点：“已写”的定义、写入字段、失联规则与现成能力

### 1.1 系统里“已写”到底由什么决定

- **“已写”是读时推导，不单独存字段**（`docs/specs/canon/model.md` 输出 46；`docs/specs/plot/beats.md` 术语“拍的样子”）：
  - 代码出处：`packages/neuro-book/src/plugins/plot/core/beats/read.ts:132-155`（`writtenBeatIdSet`、`beatLook`）。
  - 一条剧情变更（拍）被判定为 `written`，必须同时满足：
    1. 确定度为“定了”（`certainty !== "idea"`，缺省即 `settled`）；
    2. 未撤销、非落选备选（`status !== "undone"` 且不在 `discardedBeatIds` 中）；
    3. `told` 数组里**至少有一条讲述**是 `source === "chapter"` 且当前正文中能定位到（`located.kind === "found"`）。
- **“已写（`written`）”与“已记账（`booked`）”互相独立，但在写入时自动联动**：
  - `written` 只决定界面展示（目录小圆环与“N 条未写”、粗纲页节拍状态、因果网卡片外观）；
  - `booked: true` 决定该拍的补丁是否进入世界引擎的“实际模式”设定折叠（`docs/specs/canon/model.md` 输出 40；`packages/nb-canon/src/world/certainty.ts:16-43`）。
  - 联动规则（`docs/specs/canon/revisions.md` 输出 29；`certainty.ts:34-43` `autoBookings`）：当一次写入使一条“定了”的拍**首次**拥有 `source: "chapter"` 讲述时，内核在同一次修订里自动置 `booked: true`；但作者之后手动撤回 `booked` 或原句失联时，不会再被自动改回。
- **当前“目录/粗纲写 3 条未写、细纲写都写进了”的原因**（`/tmp/w76-loop/report.md` 没做的第 2 条）：
  - 左侧目录（`packages/neuro-book/src/plugins/plot/web/beats/chapter-digest.ts:30-47`）和粗纲页（`packages/neuro-book/src/plugins/plot/web/beats/chapter-items.ts:107`）严格读世界快照里 `telling.writtenEffective === true`；
  - 细纲页（`packages/neuro-book/src/plugins/plot/web/beats/chapter-write.ts:57-60`）额外叠加了 `nbook.writing` 的 `SettledDraft.beats`（靠 `draftPresent(probes, body)` 检查那一稿还在不在正文里）。
  - 只要记账流把 `source: "chapter"` 讲述写进世界，三处立刻统一。

### 1.2 写入正文讲述需要哪些字段

依据 `docs/specs/canon/model.md`“讲述”表、`docs/specs/canon/revisions.md` 输出 3 / 29 / 30，以及 `packages/nb-canon/src/world/telling-writes.ts:47-218`：

| 层级 | 字段 | 要求与说明 |
|---|---|---|
| 讲述（`told[]` 项） | `source` | 必填 `"chapter"` |
| | `chapter` | 必填，章 id（如 `"2"`、`"3"`）；正文讲述创建后不能换章（`written-telling-moved`） |
| | `quote` | 必填，非空、**不含换行符**，且按字面必须存在于该章当前正文，否则校验拒收 `quote-not-found` |
| | `nth` | 可选，1-based；原句在本章出现多次时指定第几处，超次拒收 `invalid-telling`；出现多次不给 `nth` 会取第 1 处并报 `duplicate-quote` 提示 |
| | `order` | 可选，1..1,000,000；不给时内核按正文发生点自动排到同章上一条能定位的正文讲述之后，并顺延后续讲述记入 `impact.shifted`（`telling-writes.ts:183-195`） |
| | `id` | **细纲转正文的关键**：保留原细纲讲述的 `id` 将 `source` 从 `"outline"` 改为 `"chapter"`（同章、保留 `order` 和 `marks`、`anchor` 可留）；若不带 `id` 且同章恰好留着 1 条原样未动的细纲讲述，内核自动合并（`telling-writes.ts:79-96`），但同章有 >=2 条细纲讲述时会拒收 `telling-ambiguous` |
| | `marks` | 可选，保留原有视角 `nbook.plot.tellingPerspective`、伏笔节点 `nbook.plot.node`、揭示 `nbook.plot.reveal` 等 |
| 修订请求（`WriteRequest`） | `what` | 填 `"bookkeeping"`（内核 `bookNewChange` 对新建的定了的拍自动置 `booked: true`，`certainty.ts:16-21`） |
| | `by` | `{kind: "task", task: "nbook.writing.record"}`（`packages/nb-canon/src/core/schema.ts:452`） |
| | `requestId` | 稳定幂等键，如 `record:${commitId}`（断线/崩溃重跑绝不重复发布，`canon/revisions.md` 输出 16） |
| | `chapter`、`baseVersion`、`title`、`why`、`notes`、`puts` | `puts` 可同批写多条变更、条目、核对点、待定决策与插件记录，上限 2000 对象（`canon/revisions.md` 输出 33） |

### 1.3 原句失联怎么算

代码出处：`packages/nb-canon/src/world/tellings.ts:36-85`（`paragraphsOf`、`occurrencesIn`、`TellingLocator`）；规范：`docs/specs/canon/model.md` 输出 24、26。

- **切段口径**：按 `/\r?\n/u` 切行 → 每行 `.trim()` → 过滤空行，从 1 起编号。
- **字面定位**：逐段用 `paragraph.text.indexOf(quote)` 不重叠递进查找（**不做标点/引号/空白归一化**），按段序、段内 UTF-16 偏移排第 `1..N` 处。
- **四种失联原因（`LostReason`）**：`quote-not-found`（改了一个字就找不到）、`nth-exceeds`（出现次数变少）、`chapter-missing`（章被删）、`text-unavailable`（读不到正文）。
- **失联后果**：不进“待处理”，进 `telling-lost` 提示；**不撤回 `booked`**（实际模式设定不断裂）；该拍界面从“已写”退回“未写”（`chapter-items.ts:116` 标 `lost`），读者知情与伏笔阶段不再计入该失联讲述（`plot/knowledge.md` 输出 6）。原句改回来时自动重新生效。

### 1.4 现成的写入函数、事件与 Agent 工具哪些能直接用

| 类别 | 现成能力与出处 | 能否直接用于记账流程 |
|---|---|---|
| **收稿触发信号** | `writingPipelineKey.onAccepted(listener)` & `acceptedDrafts(project, {since})`（`plugins/writing/shared/contracts.ts:496-502`、`backend/pipeline.ts:539`）；浏览器侧另有 `writingPipelineContract.events.settled` | **直接用**。`DraftCommittedReceipt` 已带 `commitId, project, runId, chapterId, chapterPath, snapshotId, savedBytesHash, historyGroupId, placement, cut, beats: WrittenBeat[]`，且同一次运行重复收下不重复触发 |
| **稿件存活判定** | `draftProbes`、`draftPresent`、`splitChapter`（`plugins/writing/shared/landing.ts`） | **直接用**，可判断作者是否 Ctrl+Z 撤掉了刚收的稿 |
| **工作流宿主** | `workflowHostKey`（`plugins/workflow/shared/contracts.ts`）：`durable` 分步持久、`concurrencyKey` 互斥、`write` 步骤 `reconcilingWriteKey` 未决写围栏、`flow.ask` 人工门、`note` 进后台任务与工作流列表、`workflowRunsUiKey.contribute` 挂运行图插槽 | **直接用** |
| **工作流子代理执行器** | `workflow/backend/plugin.ts:44-119` 已接 `agent.startTask({profile, input, project, background: true})` | **不建议作为主路径**（详见下节）：`agent/backend/agent.ts:405-408` 会把全局 `approvalMode` 套给后台任务会话，容易卡审批弹窗；且 Agent 逐个调写工具会拆出多次修订，破坏“一次全退”与成本控制 |
| **世界引擎核心读写** | `canonWorldContract`（`publish`、`preview`、`revert`、`outcome`、`revision`、`changes`、`tellings`、`object`、`entries`、`chapters`）与 `nb-canon` 的 `readNumbers`（`packages/nb-canon/src/core/numerals.ts`） | **直接用**。服务端 `write` 步骤直接调 `canonWorldContract.publish` 发 `what: "bookkeeping"` 的单次原子修订，最干净 |
| **剧情纯函数** | `writtenBeatIdSet`、`beatLook`、`chapterTellingsView`（`plot/core/beats/read.ts`）、`WriteStage`（`plot/core/beats/helpers.ts`）；`plot/core/beats/tellings.ts` 仅有作者手工编排细纲的函数，**没有“细纲转正文”组合函数** | 读取函数直接用；需新增一个薄的 `composeBookkeeping` 纯函数组装 `puts` |
| **Agent eval `canon` 方法**（`canon/agent-tools.md` 23a–23h） | 读：`chapters`、`changes`（支持 `causal` 筛）、`records`、`decisions`、`foreshadowing`、`secrets`、`goals`、`brief`、`viewpoint`、`checkRecord`；写：`canon_write`、`canon.edit`、`writeChanges`、`writeDecisions`、`writeGoal`、`writeForeshadow`、`writeSecret`、`revert`、`runCheck` | 适合写作助手对话里人工补记/查账；其中 `writeChanges` / `writeGoal` / `writeForeshadow` / `writeSecret` 在代码里写死了 `what: "creative"`（`agent-orchestration.ts:154`、`agent-plot.ts:99`）且各自发布一次修订，故自动后台记账直接走 `canonWorldContract.publish` 更好 |
| **前端回执与撤销** | `nbook.canon.open-receipt`（修订回执页）、`RevertHost.vue`（依赖冲突还原弹窗，`canon/web/plugin.ts:450`）、`notificationsKey`（通知中心） | **直接用** |

---

## 二、A 怎么做：节拍对上正文并标成“已写”

### 2.1 对齐机制：编号切段 + 模型给映射 + 程序逐字核对

吸取粗纲拆节拍的经验（`/tmp/w76-loop/split-plan.md`）与审查教训（`/tmp/w266-review/report.md` 第 11 条段号错位、重复行）：

1. **程序切段编号**：复用 `nb-canon` 的 `paragraphsOf(body)`（与内核 `TellingLocator` 100% 同口径），把本章正文编成 `P1, P2, ..., Pn`（去掉 frontmatter，由 `splitChapter(raw).body` 截取）。
2. **输入清单**：只送“本章当前讲的线”上的节拍（`chapterTellingsView`），明确标出哪些已经有了生效正文讲述（附上已有原句，防重复对齐）、哪些还是 `outline` 未写，以及每条拍的 `id`、`text`、`description`、`cast`、已有 `patches`/`marks`。
3. **模型结构化输出**（强制 `answer` 工具调用，见 `workflow/backend/steps.ts:69`）：
   - `beatMatches[]`: `{beatId, status: "written" | "partial" | "unwritten", quotes: [{para: number, quote: string, role?: "primary" | "extra"}]}`
   - `newEvents[]`: 正文写了但节拍里没有、且产生设定/知情/伏笔/因果影响的事件（与 B 共享）。
4. **程序逐字核对（零信任模型）**：
   - **段号防错位**：遇到 `para <= 0` 或 `para > paragraphs.length` 不盲目顺移，先在该项放弃段号提示、全章字面检索；若整份回答出现 `para === 0` 且所有段号整体偏 1，直接判格式异常丢弃或重试（避开 `w266-review` 第 11 条的整份错段坑）。
   - **同拍去重**：按 `(beatId, quote)` 去重。
   - **字面验证与截短保活**：
     - `quote` 去掉首尾空白、禁止包含 `\n`（含换行则拆行取最长的有效行）；
     - 先在 `P{para}` 精确 `indexOf`；未命中时在 `P{para-2}..P{para+2}` 内先做精确查找，再做轻度标点归一（中英文引号/破折号/多余空格）定位起止下标，**把正文里对应下标的原始字面切片取出来作为最终 `quote`**（绝不把模型改写过的字写进世界）；
     - **长度护栏**：有效字符至少 6 个非空白码点（除非整段本身更短，则取整段），防止模型吐出“好”“嗯”这种到处撞车的短词；过长（如超过 40 字）时尽量截在第一个完整分句（10~35 字），提高后续改稿时的存活率；
     - **自动算 `nth`**：用 `countOccurrences` / `occurrencesIn` 算出这个 `quote` 在整章正文里出现过几次、当前命中是第几次，只要出现次数 > 1 就自动填 `nth`，从根源消灭 `duplicate-quote` 提示。

### 2.2 四种特殊情况怎么处理

| 情况 | 处理策略 | 规范/代码依据 |
|---|---|---|
| **原句对不上**（模型编造、跨段拼凑、找不到字面） | 丢弃该条匹配，**绝不强标已写**；原细纲讲述原样保留为未写；在运行产物和通知备注里写“1 条原句没对上，留为未写”，作者可点重跑或手动编辑 | `canon/revisions.md` 输出 3（`quote-not-found` 本来就会被内核整批拒收） |
| **一条节拍散在几处** | 默认每拍每章取 **1 处最核心的发生句**，把原细纲讲述就地转正文（保留 `id`、`order` 与原有 `marks`）；只有当分散的几处分别承载**不同的伏笔节点/揭示标注**或模型明确标记多处关键发生点时，才追加第 2 条 `source: "chapter"` 讲述（最多 3 条）。目录与粗纲页已原生按 `beatId` 去重，点节拍跳第一处 | `plot/beats.md` 术语“讲 N 次”；`chapter-digest.ts:39`；`chapter-items.ts:107` |
| **正文写了节拍里没有的事** | ① 纯描写/过场寒暄、不改设定不连因果：**不建拍**，不把节拍表灌成流水账；② 有实质设定变化、新伏笔/知情/目标或因果意义的未计划事件：由 B 新建 `certainty: "settled", booked: true`（冲突时 `held`）的拍并挂该处正文讲述，不填 `order` 由内核按正文发生点自动插进章内顺序 | `telling-writes.ts:183-195`；吸取 `w266-review` 第 15 条“拆多细”教训 |
| **节拍没写到**（含半截稿未写到后半段） | 原 `outline` 讲述**原样不动**、不置 `booked`；目录和粗纲页如实显示“还剩 N 条未写”，细纲页按钮自动显示“继续写正文”，下次接着写时写作管线把剩余节拍交写手 | `writing/pipeline.md` 输出 2；`plot/web/beats/chapter-write.ts:91` |

### 2.3 正文后续变动时怎么跟着变

1. **收下后 Ctrl+Z 整稿退掉（并保存）**：
   - **情况 A（记账还没写盘）**：记账 `write` 步骤发布前先读最新磁盘正文并用 `draftPresent(probes, body)` 核对；发现那稿已经被退掉了，直接**中止不写入**（运行收口为 `abandoned` 或说明“草稿已撤回，跳过记账”），零污染。
   - **情况 B（记账已经写盘）**：作者 Ctrl+Z 保存后，内核 `TellingLocator` 自动把刚写的讲述标为 `telling-lost`，目录/粗纲页会回到“未写”；**但内核不会自动撤回 `booked` 和 B 写进的设定补丁**（`canon/model.md` 输出 26、40）。
   - **应对**：前端（或服务端文件监听）观察到某次最近记账对应的 `commit` 满足 `draftPresent` 从 `true` 变为 `false`（且距记账不久或正文回退到写前哈希）时，弹一条轻提示：“第 N 章刚才收的稿已撤回，要一起撤回它的记账吗？[撤回记账] [留着]”。**不静默自动还原**，避免误把作者整段重写当成撤回；点一下即调用 `world.revert(bookkeepingRevisionId)` 全部退干净。
2. **作者收下后又手改了几个字**：
   - 没改到 `quote` 那 10~30 个字：讲述持续有效，零影响。
   - 刚好改到了 `quote` 里的字：该条讲述变 `telling-lost`，但 `booked` 仍为 `true`、设定不断裂。**不自动调模型重跑记账**；可在本章剧情里对该条“失联”节拍提供一个轻量动作（或下次记账时程序用字符相似度在同段内自动匹配新句，更新已有讲述的 `quote` 且保持 `id` 不变，这是内核允许的操作，`canon/model.md` 输出 25）。
3. **再写下半章（半截稿续写 / 分段写完一章）**：
   - 半截稿（`receipt.cut === true`）收下时，照常触发记账，只对半截里实际写出来的节拍转正文并更新对应设定，没写到的留作 `outline`。
   - 下半章收下时，再次触发记账：程序把**本章已生效的正文讲述列表**（已标已写的拍 + 已有补丁）连同本次新追加的正文边界传给模型，明确告知“以下 N 条已经记过账、不要重复记或重复扣款，只处理剩余未写节拍与新写段落里的新变化”。

### 2.4 作者自己手写、没走“写正文”的章怎么记账？何时触发不打扰？

手写章不会触发 `writingPipelineKey.onAccepted`，且自动保存（`editor/web/auto-save.ts`）高频触发，**绝不能挂在保存事件上自动跑模型**。采用两层克制触发：

1. **显式入口（默认主力，零打扰）**：在“本章剧情 → 粗纲/细纲页”的“更多”菜单里提供「整理本章记账」；若本章有正文且存在“未写节拍”或“正文与上次记账时变化超过 100 字”，在粗纲页底栏安静地给一个次按钮「对一下节拍」（风格同粗纲页底栏，不新增常驻栏位）。
2. **低打扰离章提醒（不自动扣费）**：当作者在没有 `onAccepted` 记录的章里累计手写新增 ≥ 300 字、保存并**切去别的章**时，若该章还有未写节拍，在通知中心或本章剧情给一条极轻的可关闭提示：“第 N 章写了 1,200 字，要对齐节拍并记账吗？[记账]”（设置里可另留一个默认关闭的“离开手写章时自动记账”选项）。

---

## 三、B 怎么做：设定与因果更新的来源、核对、拿不准判定与撤销隔离

### 3.1 六大更新来源与“程序 vs 模型”分工

| 更新来源 | 对应世界对象/数据结构 | 程序就能定 | 需要模型判断 |
|---|---|---|---|
| **① 节拍原定变化** | 拍上已有的 `patches`、`cast`、`marks`（`presentLearns`）与讲述上的 `reveal`/`node` | **大部分由程序定**：A 把细纲讲述转正文后，内核自动置 `booked: true`，原定变化自动生效；`marks` 随原讲述 `id` 保留 | 判断正文是否写偏（例如计划给 1 万、正文写了 2 万，需修正补丁） |
| **② 正文新冒出的事实与设定** | 精确档 `set`/`add`、核对点 `check`、语义档 `note`、主文字块、别名、少量必要新条目 | 校验数字依据（`readNumbers`）、约数词拦截、正负号语境核对、现值比对（防自消）、`world.preview` 校验范围/下限/出场 | 从正文抽取新数值、新状态、态度变化事件、核对点原句，以及识别与旧设定的语义矛盾（如发色冲突） |
| **③ 知情**（`plot.knowledge`） | 拍上 `nbook.plot.presentLearns`、人物 `know.知情` 补丁（`程度/他以为的/怎么知道/谁告诉的`）、讲述上 `nbook.plot.reveal` | 传话链（`relayBroken`）与完整性（`knowingIncomplete`）由剧情诊断核验；人物缺 `know` 模块时程序可自动补启用 | 判断正文里谁得知/误信/怀疑了哪个已有知识点，以及读者是否被暗示或明说 |
| **④ 伏笔**（`plot.foreshadowing`） | 讲述上 `nbook.plot.node`（`plant/echo/payoff/mislead`）；必要时新建伏笔条目 | 核对伏笔 id 存在、未删除；阶段推进由 `plot/core/foreshadowing.ts` 自动重算 | 判断正文哪句呼应/回收/埋下了哪个已有伏笔 |
| **⑤ 人物目标**（`plot.goals`） | 拍上补丁 `{op: "set", at: {entry: goalId, path: "goal.状态"}, value: "achieved" \| "blocked" \| "dropped"}` | 核对目标 id、持有者在场、枚举合法 | 判断本章情节是否让某人物已有目标达成、受挫或放弃 |
| **⑥ 因果**（`causedBy`、`standalone`） | 拍上 `causedBy: [{change, note?}]`、`standalone: true` | `world.preview` 校验无环、同线可达、**因早于果**（`causal-inverted`）；倒置或非法边自动剔除转待定，不阻塞整批发布 | 为新拍或缺少前因的已写拍接上本章或近几章已写拍的前因与一句“为什么” |

### 3.2 吸取拆节拍审查教训（`/tmp/w266-review/report.md`）的四条硬防线

1. **防线一：基准现值必须排除本拍自身补丁（避开 `w266-review` 第 1 条）**
   二次记账或修正某条已写拍时，比较“字段有没有变”必须读**本章开头（`{kind: "chapter", chapter, edge: "start"}`）或该拍之前（`{kind: "before", change}`）**的基准值，绝不用章末已套完本拍补丁的值去比，否则模型给出相同变化会被误判成“没变”而整批抹掉。
2. **防线二：数值、约数与语境三重核对（避开 `w266-review` 第 10 条）**
   - 先用 `nb-canon` 的 `readNumbers(quote)`（`packages/nb-canon/src/core/numerals.ts`）验原文确实含该数；
   - 约数词拦截表补全：`大概、大约、估计、左右（含中间隔单位如“三万块左右”）、上下、差不多、几百/几千/几万、一点、些许`——命中约数时**绝不当准数写入**，若正文没写准数只留文字或标成拿不准；
   - 语境与符号校验：涉及钱/数值的 `add` 要求原句有量词或财务/计量语境（防止“一个人”“三年”“千万别去”被抽成 1、3、10,000,000），并核对支出/收入方向与 `add` 正负号一致；
   - **优先用核对点（`Check`）处理余额/总量**：正文写明“余额 19,800”直接写核对点，让内核自己算出差额和嫌疑区间，比让模型口算减法可靠得多。
3. **防线三：非核心路人不随便建条目**
   正文里随手冒出的“蛋糕店店员”“路人”不新建人物条目，记在修订 `notes` 附注或 `cast: [{label: "店员", role: "present"}]`（内核原生支持临时人物 `label`，`canon/model.md` 输出 29）。新建条目一律归入“拿不准”或高门槛确认。
4. **防线四：因果边只顺接、不强挪（遵循 `canon/agent-tools.md` 输出 23c）**
   后台记账绝不带 `adjust` 自动挪拍；经 `world.preview` 发现某条建议的 `causedBy` 触发 `causal-inverted`，自动把那条边摘出来放进待确认，不让一条因果边把整章记账整批拒收。

### 3.3 “拿不准”怎么判定（什么直接写，什么拦下来问）

每条变动都必须附带经过字面核对的原句 `quote`；程序按两层规则分流：

- **直接写入（高置信、可逆、无矛盾）**：
  - A 的全部原句已核对节拍（`outline → chapter`）；
  - 已有节拍原定补丁未写偏的（随自动 `booked: true` 生效）；
  - 原句有明确准数依据且无冲突的 `add`/`set` 与核对点 `Check`；
  - 语义档事件 `note`（追加事件，不覆盖旧值）；
  - 已有伏笔的 `echo` 呼应、已有知识点的 `hint` 暗示、已有目标的 `blocked`/`achieved`、经 `preview` 校验通过的顺向 `causedBy`。
- **拦下来问作者（每章硬顶最多 3 条，按严重度排序）**：
  1. **设定直接矛盾（最高优，落成 `status: "held"`）**：模型报出语义冲突（如银白长发写成淡金色）或 `world.preview` 报 `cannot-apply`（如存款扣穿下限）、`check-mismatch`（核对点对不上）。写成内核原生的 `status: "held", held: {reason: "conflict", note, against}`（不生效、不覆盖旧设定），列入待问清单。
  2. **高风险重大变更**：人物生死变更、改名/马甲揭穿、核心关系逆转、给 `topSecret` 绝密挂 `explicit` 揭示、把已有主线伏笔标为 `payoff` 回收（非原节拍已定好的）、新建永久条目（新人物/新地点/新知识点/新伏笔）。
  3. **模糊数值 / 模型自报低置信 / 因果倒置**：如正文没写蛋糕价钱但余额少了 2000，或因果边与现有先后倒置。
- 超出 3 条的低优先级拿不准项：**一律不写进设定、不弹窗问**，只记在运行产物与修订 `notes` 里备查。

### 3.4 怎么保证一次全退掉，且和作者自己的撤销不打架

- **1 次原子修订**：整次记账的 A（节拍转正文）+ B（高置信设定/知情/伏笔/目标/因果/核对点 + 冲突 `held` 拍）全部打进**同 1 个 `WriteRequest`**（`what: "bookkeeping"`, `by: {kind: "task", task: "nbook.writing.record"}`, `chapter`），经 `canonWorldContract.publish` 发布成 **1 条世界修订 `rev_xxx`**（呼应 `docs/specs/canon/revisions.md` 输出 11：“整章撤销就是还原那一章的记账修订；作者在本章自己记的一笔是别的修订，不在内”）。
- **与作者撤销栈天然隔离**：
  - 编辑器 Ctrl+Z 管 Markdown 文本（TipTap / `nbook.history`）；
  - 剧情界面 Ctrl+Z 管 `PlotBeatsSharedStore.past[]`（`packages/neuro-book/src/plugins/plot/web/beats/shared-store.ts:392`），**只压入作者自己在界面上发起的 `runWorldWrite`**；
  - 后台记账走服务端 `canonWorldContract.publish`，**绝不压入 `past[]`**，作者按 Ctrl+Z 不会误撤后台记账，后台记账也不会破坏作者的撤销历史。
- **一键退回记账与依赖保护**：
  - 点「撤回」调 `world.revert(rev_xxx, false)`。
  - 若作者之后只改了别的章/别的字段：无地址重叠依赖，一键 100% 退干净，作者的改动分毫不伤。
  - 若作者随后恰好手改了同一字段/对象：内核按地址依赖（`canon/revisions.md` 输出 12）返回 `has-dependents` 并列出后续修订，直接复用现有 `RevertHost.vue` 确认弹窗（`packages/neuro-book/src/plugins/canon/web/plugin.ts:450`），让作者明明白白选“连同依赖一起退”或“取消”，绝不静默覆盖作者改动。

---

## 四、作者看到什么：低打扰界面设计与“先列后写”方案对比

### 4.1 平时尽量不打扰，不新增常驻栏位

全部复用现有界面位点，**零新增常驻面板/侧栏/顶栏按钮**：

| 阶段 | 作者看到什么 | 所在现有界面位点 |
|---|---|---|
| **后台运行中** | 一行进度 `记账 · 第 3 章`，作者照常看稿或翻去下一章，不弹窗不抢焦点 | 底部状态栏与底部面板「后台任务」「工作流」列表（`nbook.workflow` 自动投影，`workflow/host.md` 输出 12） |
| **记账完成（零拿不准）** | 轻通知一句：`第 3 章已记账：3 条节拍已标已写，更新 2 处设定、1 条伏笔` + **[看明细]** **[撤回]**（几秒后收进通知中心）；同时左侧目录圆环与粗纲页自动刷新为“节拍都写了” | 通知中心 `notificationsKey`（同 `writing/web/plugin.ts:78-105`）；明细跳已有修订回执页 `nbook.canon.open-receipt` |
| **记账完成 + 有拿不准（1~3 条）** | 轻通知一句：`第 2 章已记账，另有 2 处拿不准需确认` + **[去确认]** **[撤回]**；后台任务/工作流该行状态变为“等你处理”（badge +1） | 通知中心 + 底部「后台任务 / 工作流」；点「去确认」打开已有的**工作流运行页**（`WorkflowRunPage`），通过 `workflowRunsUiKey.contribute` 挂记账专属 `artifact` + `actions` 插槽（与写作的 `DraftArtifact`/`DraftActions` 同机制，`workflow/web/components/WorkflowRunPanel.vue:105-115`） |
| **确认卡长什么样** | 最多 3 张卡片，每张只有四样：① 哪类问题（设定冲突 / 估算数 / 新建条目）；② 正文原句（可点跳回稿纸）；③ 一句话说明矛盾或变化；④ 两个明确按钮（如「按正文改设定」/「保留旧设定」，或「记进去」/「忽略」）。答完点「确定」发一次补充修订并收口运行；也可直接「跳过」保留现状 | `WorkflowRunPage` 插槽（无需新开专门页面）；其中写成 `status: "held"` 的冲突拍同时也自然出现在现有「待处理」视图（`nbook.canon.show-pending`），点哪边处理都同步消掉 |

### 4.2 对比：如果 B 改成“先列出来等作者点头再写”，差在哪？

开发者待拍板：B 是按上面的**方案甲（直接写入、可一键全退、拿不准才问）**，还是**方案乙（先列全量清单，等作者点头才写入）**。两者的具体差异如下：

| 维度 | 方案甲：直接写 + 一次可退 + 拿不准才问（本方案默认） | 方案乙：先列清单等作者点头再写 |
|---|---|---|
| **流程结构** | `read → model → verify → write(确定项) → [若有拿不准≤3条] ask → write(确认项)` | `read → model → verify → preview → ask(全量清单，强制暂停) → write(勾选的项)` |
| **作者心流** | 收下正文 → 几秒后目录变“节拍都写了” → 直接写下一章；大多数章 **0 次额外点击** | 每次收下正文后，工作流必卡在“等你处理”，目录仍写“3 条未写”，**每章至少多点开一次运行图、审一遍清单再点确认** |
| **连写多章的影响** | 第 2 章收下后几秒世界就更新，马上写第 3 章细纲能直接拿到第 2 章的结果 | 作者若忘点第 2 章的“同意”，第 3 章简报读不到第 2 章的设定与因果更新，闭环第 8 步断链 |
| **与开发者原则契合度** | 契合原话“场景模式下，这个写作闭环不涉及设定和因果。因果和设定让 agent 去维护” | 把设定和因果的审核重新推回给了场景模式的作者，增加心智负担 |
| **误写风险与纠错成本** | 极小概率漏判成“有把握”的错账会在作者不看通知时混进世界，靠“看明细 + 一键撤回”或体检事后兜底 | 零先斩后奏，每笔入账必经作者眼，出错时无需发补偿修订 |
| **实现成本** | 低：已有回执页（`open-receipt`）看全量明细，确认卡只需支持 ≤3 条简单二选一 | 中高：需在运行图插槽里做完整的可逐项勾选/展开编辑的提案预览表 |
| **折中选项（丙）** | **A（节拍标已写）永远自动落盘**（程序逐字核对原句、零幻觉，立刻解决“3 条未写”不一致），只给 B 加一个设置开关「记账自动更新设定（默认开 / 改为写前确认）」 | 兼顾两派偏好，且在代码上只是 `write` 步骤前多一个条件 `if (askBeforeWrite) await flow.ask(...)`，改造成本很低 |

---

## 五、花费、调用合并与异常/并发处理

### 5.1 一章大约几次调用、多少字进出、能否合成一次

- **结论：强烈推荐合成 1 次主调用（A + B 一次结构化产出）**，使用 `main` 角色，不走多轮对话式 `subagent`（`capabilities: {subagent: false, tool: false}`，与 `writing.pipeline` 同思路）。
  - **为什么合成 1 次**：A 和 B 读的是同一份编号正文与同一份世界快照；拆两次不仅把正文和设定传两遍（token 与耗时翻倍），还容易出现 A 刚把某句对上了旧拍、B 又把同一句当新事件重复建拍的割裂。
  - **为什么不走多轮 `subagent`**：多轮调 `canon.*` eval 工具通常需要 3~6 轮往返（读章、读拍、查条目、分批写），输入上下文反复重传会膨胀到 25,000~50,000 tokens，延迟 30~90 秒，还会产生多次零散修订。
- **单章典型规模估算**（按常规 3,000 中文字章节；《星瑕》第 2 章正文仅 450 字，花费更小）：

| 项 | 字数估算（中文） | Token 估算 | 备注 |
|---|---|---|---|
| System 提示词 + Schema | ~1,200 字 | ~1,000 | 走 `workflow` 的 `promptCacheKey`（`steps.ts:557`），同书连续记账可命中缓存 |
| 本章编号正文（`P1..Pn`） | ~3,000 字 | ~2,500 | 去掉 frontmatter；半截续写时标明已记账区间 |
| 本章节拍 + 近 2 章已写拍摘要 | ~1,000 字 | ~800 | 供对齐和接因果，不传全书历史 |
| 精简设定快照 | ~1,500~2,500 字 | ~1,500 | **按正文+节拍命中名字/别名裁剪**，只传字段名、类型、现值 + 未回收伏笔 + 本章知识点 + 在场人物目标 |
| **单次输入合计** | **~6,700~7,700 字** | **~5,800 tokens** | 按 3000 字章计；《星瑕》第 2 章实测级输入约 ~3,000 tokens |
| **单次输出合计** | **~800~1,800 字** | **~1,000~1,500 tokens** | 纯结构化 JSON（对齐表 + 补丁 + 拿不准项，不写长散文） |
| **调用次数** | **常规 1 次**（硬顶 `limits.calls = 2`） | — | 第 2 次仅在首轮 `preview` 遇可自修结构错误或需查未命中的陌生条目时触发，常规为 0 |

### 5.2 失败、停下、应用重启、并发再收一稿怎么办

| 场景 | 处置方式 | 托底机制出处 |
|---|---|---|
| **模型失败**（没配模型、401、429、断网、返回乱码） | 零写入、正文不动。没配模型时不报错打扰，只在后台任务/日志略过；可重试错误宿主自动有界重发最多 2 次，仍失败标 `failed` 并附原因与「重试」按钮 | `workflow/host.md` 输出 10；`workflow/backend/steps.ts:681` |
| **作者点“停下”** | 宿主触发 `AbortSignal` 中止在途模型请求，变 `paused`，零写入；可随时「接着做」或「放弃」。若恰在 `write` 步骤发出瞬间点停下，宿主持久化未决写围栏等收口或下次对账 | `workflow/host.md` 输出 7；`steps.ts:169-185, 382-395` |
| **应用重启** | ① 重启时正在跑的记账流变为 `interrupted`，**绝不后台自动重跑扣费**，作者可点「接着做」（已完成读/模型步从 `runs.sqlite` 账本复用不重花钱）；② 若崩在 `publish` 已落盘但工作流未记步，下次重入凭 `reconcilingWriteKey` 带同一 `requestId: "record:<commitId>"` 调 `publish`/`outcome`，内核幂等返回原修订，绝不写两遍；③ 若收稿后还没来得及启动记账就崩了，重启后比对 `acceptedDrafts` 发现未记账收稿，仅给轻提示「补记」而不静默扣费 | `workflow/host.md` 输出 1、2、7、8；`canon/revisions.md` 输出 16；`writing/shared/contracts.ts:502` |
| **同时又收下一稿** | ① **不同章**：`concurrencyKey = "record:chapter:<chapterId>"`，完全并行，世界写入队列串行排队且版本冲突按对象判，互不阻塞；② **同一章再收一稿**（如半截续写、或精修替换）：若旧记账还在 `read`/`model` 步（尚未写盘），先 `stop` + `abandon` 旧运行，再按最新 `commitId` 与完整正文新开一次（省钱防旧账覆盖新稿）；若旧记账已在 `write` 步，等它结算后再针对新稿增量记账；③ 若写入前世界被作者手动改过导致 `version-conflict`，工作流用新版本**纯代码重算一次 `compose` + `preview`**（不重调模型！）重试 1 次，仍冲突才标失败交作者 | `workflow/host.md` 输出 1；`canon/revisions.md` 输出 7 |

---

## 六、校对（章节体检）怎么接、怎么联动稿纸与行内编辑器

### 6.1 章节体检现在能查什么、结果长什么样

- **能查的 6 层内容**（`docs/specs/plot/checks.md` 输出 2–4；`packages/neuro-book/src/plugins/plot/core/checks/plan.ts`、`run.ts`）：
  1. **在场层**（`nbook.plot.check.possibleSlip`）：在场人物对保密以上知识点不知情/怀疑/忘了/误信，正文是否露出知道或与误信矛盾的言行；
  2. **叙述层**（`possibleSlip`）：第一人称/有限视角下是否写出视角人物看不到、不知道的保密内容；
  3. **读者试读层**（`earlyReveal`）：`fast` 便宜模型盲读（只给悬念相关段落+前后两章，绝不给真相）+ `main` 判一致，查是否提前泄底；
  4. **伏笔物件层**（`objectTouchedInText`）：已埋未回收伏笔的敏感物件是否被移动/损毁；
  5. **时间层**（`forkSuspected`）：正文是否有时间倒回/跳回但未记分叉；
  6. **固定 1 次调用**：视角越界、结尾停点、禁忌“不写的”（`instructionViolated`）、违反决策约束（`constraintViolated`、`decidedInText`）、没记录的新知情（`unrecordedKnowing`）、写手新编未报的新名字/数值/设定（`unreportedInvention`）。
- **结果形状**：`plotChecksContract.record` 返回 `{status: "none" | "valid" | "stale", record, findings: CheckFinding[]}`，每条 `CheckFinding` 为 `{diagnostic, label, level: "pending" | "hint", line?, objects: [{kind, id, name}], params, quotes: string[], handledBy?: string}`（`plot/shared/checks.ts:116-125`）。
- **现状局限**：
  - 入口藏在“本章剧情 → 粗纲页 → 更多 → 写前简报与体检”（`ChapterCheatView.md:14`）；
  - `ChapterCheck.vue:149-151` 把 `item.quotes` 画成普通不可点的 `<blockquote>`，点不到正文；
  - 执行托管在 `plot/backend/checks.ts` 内存 `Map` 中，**没有接进 `nb-workflow` 和“后台任务”**；
  - 单章预算上限高达 `20 窄问题 + 1 固定 + 3 试读 + 3 判一致 = 27 次` 模型调用，耗时长、花费高。

### 6.2 怎么接进闭环、从稿纸点到句子、交给行内编辑器改

1. **触发时机**：**不随收稿自动跑**（花费和耗时太高），保留为作者显式点一下触发；**且建议排在记账完成之后**（体检的在场层、物件层、新事实层都依赖记账写好的 `cast` 与已写变更）。入口放在两处现有位置：收稿/记账完成通知的次动作「顺手体检」、以及本章剧情现有的「章节体检」行（不再藏进“更多”深处，或在细纲页“节拍都写了”时自然露出“体检本章”）。
2. **并入 `nb-workflow`**：把 `plotChecksContract.run` 登记为流程 `nbook.plot.check-chapter`（`concurrencyKey: "check:chapter:<chapterId>"`，`note: "第 N 章"`），复用 `flow.map` 把窄问题叠成 `batch` 节点，自动进「后台任务」与「工作流」运行图，作者能看进度、能随时停下。
3. **稿纸上直接标出毛病 + 点句子进行内编辑器**：
   - 复用现有正文标记贡献点 `markdown.annotations`（`packages/neuro-book/src/plugins/markdown/shared/annotations.ts:39-43`、`web/contracts.ts`），由 `nbook.plot` 贡献一类 `channel: "note", level: "warning"` 的标记（“体检发现”）：在 `CheckFinding` 命中的原句下画虚线 + 行下短提示（如“星瑾此时不知情”）；
   - 鼠标悬停/点击弹出已有的 `AnnotationCard`，展示病灶说明，直接给两个按钮：
     - **「改这句」**：自动选中该句并打开行内编辑器（`task: "rewrite"`），把病灶说明预填进修改框（如“星瑾此时还不知道这件事，去掉她提前知情的暗示”），作者确认或微调要求后回车即出打字机改稿；如果作者此时已经圈着别的句子，则直接把它追加圈进本轮多处改稿（契合 `writing-flow.md` “边读边圈几处一起改”）；
     - **「标为有意为之」**：走现有诊断决策（`canon/model.md` 输出 35），把该条移出待处理，虚线当即消失。
   - 同时在 `ChapterCheck.vue` 的每条发现原句上也加点击：点原句滚到稿纸并亮柔光，点旁边的「改这句」同样进行内编辑器。

### 6.3 确切差哪些接口（逐项对照代码）

| 状态 | 能力 / 接口 | 代码出处 | 说明 |
|---|---|---|---|
| **已有** | 按章与 `spot` 跳到正文并亮柔光 | `nbook.canon.open-chapter`（`canon/web/plugin.ts:440-447`、`canon/web/beat-spot.ts`）、`EditorHandle.revealHit`（`markdown/web/components/MarkdownControl.vue:1117`） | 已有完整链路，可直接用于体检引文跳转 |
| **已有** | 稿纸行下虚线 + 悬停小卡 | `markdown.annotations`（`channel: "note", level: "warning"`、`AnnotationProvider`、`AnnotationCard`，`markdown/shared/annotations.ts`、`markdown/web/contracts.ts`） | 已有全套宿主调度与 UI，不需改编辑器渲染底座 |
| **已有** | 选区圈选、多处圈选与预填要求 | `MarkdownInlineAi.vue:346-360` 内部暴露 `open({task: "rewrite", instruction})`、`session.circle()` | 逻辑已实现，但未对外暴露 |
| **缺口 1（关键）** | **外部按源码区间打开行内改写的公开接口** | 需补在 `editor/shared/contracts.ts`（`EditorHandle`）或 `inline-ai` 命令中 | 目前 `MarkdownInlineAi.open` 只在 `MarkdownMenus.vue:86` 内部调用。需新增 `openInlineRewrite({rawStart, rawEnd, instruction?, append?: boolean})`（及对应命令 `nbook.markdown.inline-rewrite-range`）：把源码偏移映射到 ProseMirror 选区、滚进视野，再调 `aiLayer.open({task: "rewrite", instruction})`（若已处于 `prompt` 态且 `append: true` 则 `circle()` 合并圈选） |
| **缺口 2** | **`CheckFinding` 引文携带精确段号与偏移** | `plot/shared/checks.ts:116-125`、`plot/core/checks/findings.ts` | 目前 `quotes` 只有 `string[]`，同章重复短句会定位模糊；需补充可选 `spots?: {paragraph, offset, quote}[]`（与 `ChapterBeatSpot` 同形状），供跳转与 `AnnotationProvider` 精确定位 |
| **缺口 3** | **`AnnotationCard` 支持多动作或直调命令** | `markdown/shared/annotations.ts:75` | 目前 `AnnotationCard.items[].open` 只能放 1 个动作；扩展可选 `actions?: Array<{title, command, args?}>` 即可并排放「改这句」与「有意为之」 |
| **缺口 4** | **`nbook.writing` 收稿时把写手上下文交存 `SelfReport`** | `writing/backend/pipeline.ts` → `plotChecksContract.putSelfReport` | 目前 `nbook.writing` 移除了三栏自陈，但未把写手实际拿到的 `pipelineBriefText` 存给 `plot/checks`，导致体检固定调用拿不到写手当时上下文（`checks.md` 输入）；收稿时顺手存一份 `{chapter, report: {names:[], unsure:[], deviations:[]}, brief: pipelineBriefText}` 即可 |
| **缺口 5** | **体检接入 `nb-workflow` 流程** | `plot/backend/checks.ts` → `workflowHostKey.register` | 目前体检自管 `running` Map，不在「后台任务」与「工作流」里；包一层轻量 `nbook.plot.check-chapter` 流程即可统一 |

---

## 七、用《星瑕》第 2、3 章真实数据走一遍

以下所有章节正文、条目、字段现值、节拍、秘密、伏笔、目标、决策与因果边均直接取自仓库真实样本：`packages/nb-canon/src/sample/xingxia-prototype.json`、`packages/neuro-book/src/server/dev/xingxia.ts`、`xingxia-plot.ts`、`xingxia-story.ts`、`e2e/support/chapter-writing.ts`。

### 7.1 例子一：《星瑕》第 2 章《用钱说话》（展示完整 A + B + 冲突拦问 + 漏写保留）

**写前世界基准（第 1 章末尾，真实数据）**：
- `星瑕`：`character.身体 = "女"`、`character.样子 = "原身"`、`look.外貌 = "银白长发及腰，浅灰蓝的眼睛，个子娇小"`、`panel.存款 = 41,800`、`panel.魔力 = 3,110`（3200 - 90）。
- `星瑾`：`character.态度` 起点 `"生哥哥的气"` + 第 1 章事件 `"不吃煎蛋，说‘晚上不用等我’"`；对秘密 `k3`（“那几年哥哥是被软禁”，保密档 `secret`）无知情行；目标 `g4`（“弄清哥哥那几年去了哪”）状态 `active`。
- 已有伏笔：`f3`（“彗的五条建议”，第 1 章已埋 `plant`）。
- 写前细纲节拍（样本 Item 5 `pl8`）：计划给星瑾 **10,000** 零花钱（原定补丁 `panel.存款 -10,000`）、订草莓蛋糕、星瑾不领情**把卡推回来**。

**第 2 章真实正文关键段落**（`xingxia-prototype.json` Item 6 `ch2`，经 `paragraphsOf` 编号）：
- `P2`：`下午她出了一趟门。先去银行办了一张卡，存进两万联邦币，又绕到街角那家蛋糕店。……她订了一个草莓蛋糕，店员问要不要写字，她想了半天，写了“给星瑾”。`
- `P3`：`回家前，她在楼道的镜子里把淡金色的长发拢进帽子，重新罩上滤镜。哥哥的样子回来了。`
- `P7`：`星瑾没去碰那张卡。她看着蛋糕上的字，看了很久。`
- `P10`：`“你走的那几年，一个电话都没有。”她的声音很平，“现在回来了，给我两万块，就当什么都没发生过？”`
- `P11`：`她回了房间，门又关上了。蛋糕在桌上放到半夜，奶油塌了一角。`
- `P12`：`星瑕坐在餐桌边，手机亮了一下，是消费提醒：余额 19,800。`
- `P13`：`她这才想起来，蛋糕店的价目表，她根本没看。`
- `P14`：`第二条，好像也不太对。`

**收下正文后，后台记账流程（1 次主力模型调用 + 程序核对 + 1 次原子修订）执行结果**：

1. **A（节拍对原句，标已写）**：
   - 办卡存钱 → 字面命中 `P2`“先去银行办了一张卡，存进两万联邦币”（全章 1 次，无需 `nth`）→ `outline` 转 `chapter`，自动 `booked: true`；
   - 订草莓蛋糕 → 字面命中 `P2`“她订了一个草莓蛋糕，店员问要不要写字，她想了半天，写了‘给星瑾’。” → 转 `chapter`；
   - 回家前变回哥哥 → 字面命中 `P3`“重新罩上滤镜。哥哥的样子回来了。” → 转 `chapter`；
   - 星瑾拒卡回房 → 字面命中 `P10`“‘你走的那几年，一个电话都没有。’她的声音很平” → 转 `chapter`；
   - **未写到的节拍**：“星瑾把卡推回来”在正文里没发生（`P7` 明确写“星瑾没去碰那张卡”）→ **保持 `outline` 不标已写**（与真实样本里 `pl9` 留到第 3 章完全一致！）。
2. **B（直接写入同一修订的高置信更新）**：
   - 补丁修正：正文 `P2` 写了“存进两万联邦币”，`readNumbers` 核对 `20000` 通过 → 把原定 `-10,000` 修正为 `星瑕.panel.存款 add -20000`（`basis: quote`）；
   - 核对点：`P12` → 新建 `Check(星瑕.panel.存款, 19800, quote: "星瑕坐在餐桌边，手机亮了一下，是消费提醒：余额 19,800。")`；
   - 精确档：`P3` → `星瑕.character.样子 set "哥哥"`；
   - 语义档：`P10` → `星瑾.character.态度 note "没碰那张卡，说‘你走的那几年，一个电话都没有’"`；
   - 知情与读者揭示：`P10` → `星瑾.know.知情 listAdd {id: k3, 程度: "misbelieves", 他以为的: "哥哥那几年不想回家，也不想管她"}`，讲述挂 `reveal(k3, "hint")`；
   - 已有伏笔节点：`P14`“第二条，好像也不太对” → 挂 `node(f3, "payoff")`；
   - 已有目标状态：`P11`“她回了房间，门又关上了” → `g4.goal.状态 set "blocked"`；
   - 因果：`拒卡回房` 接前因 `[办卡存钱, 兄妹关系变差]`、`变回哥哥` 接前因 `[订蛋糕]`（均经 `preview` 验证早于果）。
3. **拦下来问作者的拿不准项（共 2 条，≤3 条上限）**：
   - **第 1 条（设定冲突 → 已先落为 `status: "held"`，不覆写旧值）**：原句 `P3`“把淡金色的长发拢进帽子”与 `星瑕.look.外貌`（“银白长发及腰”）冲突 → 问：「按正文改成淡金色，还是保留银白（稍后改正文）？」（正好对应原样本 Item 6 `c18` 标 `held`、Item 8 作者拍板的真实流程！）
   - **第 2 条（无准数 + 核对点差额）**：原句 `P2` 订草莓蛋糕未写价钱、`P12` 余额 `19,800` 比 `41,800 - 20,000 = 21,800` 少了 `2,000` → 问：「草莓蛋糕没写价钱，按余额 19,800 反推花了 2,000，要记为 -2,000 吗？」
   - （正文里顺带提到的“街角蛋糕店”“那张卡”若本次不建条目，只在修订 `notes` 记备注，不超 3 问。）
4. **作者看到的通知**：
   - `第 2 章已记账：4 条节拍已标已写，更新 3 处设定、1 条知情、1 个目标；另有 2 处拿不准 [去确认] [看明细] [撤回]`

### 7.2 例子二：《星瑕》第 3 章（空章走完“写正文 → 收下 → 记账 → 第 4 章承接”完整闭环）

**写前真实状态**（`xingxia-plot.ts`、`xingxia-story.ts`、`e2e/support/chapter-writing.ts`）：
- 章节文件 `manuscripts.binder/00003-.md` 为空；
- 主线上恰好有 **3 条未写节拍**（目录和粗纲页当前正显示“3 条未写”）：
  1. `星瑾把卡推回来`（`outline`，讲述已挂 `node(f2, "payoff")`“那张卡”，前因是第 2 章 `refused`）；
  2. `揭开父母的下落`（`r4`，`outline`，讲述已挂 `reveal(k4, "explicit")`绝密“父母没有死”，`cast: [星瑕]`，前因是前史 `disaster`）；
  3. `星瑾在自己房间发现那只魔偶`（`n3`，`outline`，讲述已挂 `node(f4, "plant")`“彗做的魔偶”，`cast: [星瑾]`，前因是前史 `escaped`）。
- 另有：到期决策 `d1`（“什么时候让星瑾知道那几年的事”，`due: "3"`）；子线 `重来的那个晚上` 上还有 1 条第 3 章细纲拍（“这一次星瑕没拿出卡，先说了那几年的事”）。

**走通闭环的真实流转**：
1. **写正文并收下**：作者在细纲页点「写正文」，写手根据上述 3 条主线节拍生成第 3 章正文，作者点「收下」→ 服务端写盘 `00003-.md`，发出 `onAccepted(receipt)`（`receipt.chapterId = "3"`，`receipt.cut = false`，`receipt.beats` 含这 3 条拍）。
2. **后台自动记账（只按第 3 章当前讲的主线查，绝不碰子线那条拍）**：
   - **A 对齐并就地转正文**：模型返回这 3 条拍在刚写出的第 3 章正文里的对应原句，程序逐字校验并补 `nth`，保留原细纲讲述的 `id` 将 `source` 从 `"outline"` 改为 `"chapter"`。
   - **内核与剧情层自动连锁生效（零额外模型调用）**：
     - 3 条拍全部自动 `booked: true`；
     - 原挂在讲述上的 3 条标注自动从“计划”变为“生效正文讲述”：伏笔 `f2`（那张卡）自动变为**已回收**、伏笔 `f4`（彗做的魔偶）自动变为**刚埋下**、读者对绝密 `k4`（父母没有死）的知情自动变为 **`knows`**；
     - 左侧目录第 3 章立刻从 **“3 条未写”** 刷新为 **“节拍都写了”**，与细纲页彻底一致！
   - **B 补充提取**：检查新正文里是否写了额外设定变化（例如推回的卡有没有写星瑕收回两万、星瑾发现魔偶后对 `k5`“软禁处留着的是魔偶”有没有产生 `suspects`、是否顺带让星瑾知道了 `k3` 并触及第 3 章到期的决策 `d1`）。若有确定的态度/知情变化直接同批写入；若出现重大冲突或绝密偏差则进 ≤3 条确认卡。
3. **半截稿场景验证**：若作者写完第 1 条“把卡推回来”就点「停下」并收下半截稿（`receipt.cut === true`），记账流只把第 1 条转成正文讲述（伏笔 `f2` 回收），第 2、3 条保持 `outline`，目录实时变成“2 条未写”，细纲页按钮变为“继续写正文”。续写完下半章再收下时，记账流只对齐剩下的第 2、3 条，不会重复处理第 1 条。
4. **第 4 章承接**：第 4 章已有细纲拍 `p4a`（“星瑕替星瑾开家长会……”，前因正是第 3 章“星瑾把卡推回来”）。第 3 章记账一落盘，第 4 章的细纲与写前简报就在实际模式里完整继承第 3 章的新状态，闭环第 8 步走通。

---

## 八、分步实装计划（每步可单独试、单独退）

| 步 | 做什么 | 独立验证与回退方式 | 闭环状态 |
|---|---|---|---|
| **第 1 步：骨架 + A（节拍对齐标已写）** | ① 在 `nbook.writing`（或 `nbook.plot` 服务端）登记 `nb-workflow` 流程 `nbook.writing.record`（`durable`、`concurrencyKey: "record:chapter:<id>"`、`note: 章名`），订阅 `writingPipelineKey.onAccepted`；<br>② 写纯函数 `composeBookkeeping`（按 `paragraphsOf` 编号、核对字面原句与 `nth`、保留 `id` 细纲转正文）并经 `canonWorldContract.publish` 发 `what: "bookkeeping"` 原子修订；<br>③ 接一句话完成通知 +「看明细」（`open-receipt`）+「撤回」（`revert`），加同章再收稿时中止旧流重跑的并发处理 | 用《星瑕》第 3 章跑 `chapter-write` 假端点：收下后目录从“3 条未写”变“节拍都写了”，点撤回回到“3 条未写”；关掉 `onAccepted` 订阅即可单独退回，不影响写正文 | **这一步做完，写作闭环就通了**（已写同步、原定补丁/伏笔/揭示生效、下一章细纲接得上） |
| **第 2 步：B（设定与因果更新）+ 拿不准确认卡 + 手写章入口** | ① 扩展第 1 步的同一份单次模型 schema，加入新事实、数值补丁、核对点、知情、伏笔、目标、因果输出；<br>② 加程序四道防线（排除自身补丁的基准现值、约数/语境/符号核对、临时人物不建条目、`world.preview` 预检冲突与因果倒置）；<br>③ 冲突落 `held`，其余拿不准项（≤3 条）走 `flow.ask` 并在 `WorkflowRunPage` 插槽挂极简确认卡；<br>④ 补“整稿 Ctrl+Z 撤回后提醒是否撤回记账”和“手写章手动触发/离章轻提示” | 用《星瑕》第 2 章真实正文跑单测与真机：验证存款 -20000、核对点 19800、态度、知情、目标推进 1 次修订入账，“淡金色长发”自动标 `held` 弹出确认卡，一键撤回全部复原且不碰作者撤销栈；开关关掉 B 即退回第 1 步纯 A | 完整自动记账闭环（含手写章与拿不准确认） |
| **第 3 步：校对（章节体检）接工作流 + 稿纸标线 + 行内编辑器联动** | ① `nbook.writing` 收稿时把 `pipelineBriefText` 存给 `plotChecksContract.putSelfReport`；<br>② `CheckFinding` 补精确 `spots`；把体检包成 `nbook.plot.check-chapter` 工作流进后台任务；<br>③ `ChapterCheck.vue` 原句可点击跳正文，并注册 `markdown.annotations` 的 `note/warning` 体检虚线标记；<br>④ 暴露 `openInlineRewrite` 公开接口，并在 `AnnotationCard` / 体检行加「改这句」，一键圈进行内编辑器预填病灶要求 | 单独在已有体检记录的章节验证：点稿纸虚线/体检原句 → 滚到原句 → 点「改这句」自动圈选并填好改写要求；可单独开关或回退，与记账流程解耦 | 写完 → 记账 → 体检 → 稿纸圈改全链路贯通 |

---

## 九、没查到 / 需后续核实项

- **拆节拍分支上的代码细节**：`/tmp/w76-loop/split-plan.md` 与 `/tmp/w266-review/report.md` 提到的 `plugins/plot/core/split/answer.ts` 和 `compose.ts` 在另一个分支（`w76-266-split-beats`）上，本 worktree（`w76-267-write-prose`）中**没查到**该目录；第 2 步实装时如两条线已合并，可直接复用其中的约数词表与相似度辅助函数，避免重复造轮子。
- **真实模型输出稳定性与实际 token 计费**：本 worktree 未连真实模型测试，第五节的字数与 token 为按常规 3,000 字章节与《星瑕》第 2 章实测长度的估算，实装第 1、2 步后需按闭环计划用真实模型跑通两章实测耗时与准确度。
