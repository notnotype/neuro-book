# 写作流程能力清单与底层盘点

依据代码基准：分支 `notnotype/w76-267-write-prose` 已快进至 `notnotype/w76-writing-scene-preview`（`9f9b0e64de`）。
依据产品定案：`writing-flow.md`（末两节）、`feedback.md` 第 50–69 条、以及最新裁决：**记账全部先列、作者点头才写**（设定变化、谁知道了什么、伏笔、新人物新地点一律先列单子，作者点头才写进世界，不分拿得准拿不准；**节拍标成已写仍自动**，原“拿不准的先列着”作废）。

---

## 一、逐项能力盘点

### 1. 多个版本（翻、再写一版、照这版说一句再改、用这一版、用了以后换回别的）

1. **现在有什么**
   - **数据与存储**：
     - 每次“写正文 / 再写一版 / 照这版说一句再改”是一次独立的 `nbook.workflow` 运行（`FAST_WRITING_FLOW_ID = "nbook.writing.fast"` / `QUALITY_WRITING_FLOW_ID = "nbook.writing.quality"` / `REFINE_SNAPSHOT_FLOW_ID = "nbook.writing.refine-snapshot"`，`packages/neuro-book/src/plugins/writing/backend/pipeline.ts:95-97`），并发键 `writing:chapter:<chapterId>`（`pipeline.ts:212`）。
     - 候选正文存在 `<状态根>/workflow/runs.sqlite` 的内容寻址表 `flow_snapshot_blobs` 中；每个 `DraftSnapshot` 含 `snapshotId / parentSnapshotId / round / label / contentHash / text / paragraphs / gate / cut / beats / createdAt`（`packages/neuro-book/src/plugins/writing/shared/contracts.ts:199-214`）。
     - 作者的采纳/退回决定单独记在 `<状态根>/writing/commits.sqlite` 的 `writing_commits` 与 `writing_dismissals` 两张表，全局各留最近 `MAX_COMMIT_RECEIPTS = 500` 条（`packages/neuro-book/src/plugins/writing/backend/commit-store.ts:10-29, 130-163`），对应 `SettledDraft = {run, chapterId, snapshotId, at, cut, tail?}`（`contracts.ts:320-329`）。
     - 历史版本保留上限：`nbook.workflow` 对**已结束运行每部作品每条流程仅保留最近 10 条**（`docs/specs/workflow/host.md` 输出 13），淘汰旧运行时同步清扫无活跃引用的孤儿大值；稿纸界面另加 `DRAFT_WAIT_MS = 7 天` 过滤（`packages/neuro-book/src/plugins/writing/web/chapters.ts:11`）。
   - **接口**：
     - 远程合同 `nbook.writing/pipeline`（`contracts.ts:535-617`）：`start`（支持 `instruction` 与 `revises: {run, snapshotId}`，`contracts.ts:392-395`）、`refineFromSnapshot`、`commitDraft`、`dismissDraft`、`listSettled` 与事件 `settled`。
     - 窗口侧 `ChapterDraft` 接口（`packages/neuro-book/src/plugins/inline-ai/shared/contracts.ts:227-249`）：`start`、`stop`、`step(by: 1 | -1)`（翻版）、`again(instruction)`（空串为再写一版，非空为照当前这版说一句再改，见 `chapter-drafts.ts:289-307`）、`accept`（收下）、`reject`（退回）、`details`（打开运行图）。
     - 关键筛选函数 `waitingRuns`（`packages/neuro-book/src/plugins/writing/web/chapters.ts:57-66`）：只列出 **`writtenAt(run) > last`（上一次收下/退回时刻 `last` 之后）** 的未决定运行，早的在前、一次一版。
   - **已露出的界面**：
     - 稿纸底部 `MarkdownAiChapter.vue` + `MarkdownAiBar.vue`：有 `1/N` 翻版箭头（`MarkdownAiBar.vue:132-136`，仅 `versions > 1` 显示）、刷新图标 `i-lucide-refresh-cw`（`MarkdownAiBar.vue:138`，无文字标签）、输入框“再说一句接着改”（`MarkdownAiBar.vue:129`）、“只看新稿”眼睛图标、“看每一步”工作流图标、“退回”与“收下”（`MarkdownAiBar.vue:137-143`）。
     - 正文渲染：`packages/nb-markdown/src/editor/chapter-draft.ts:52-75` 用 ProseMirror Widget Decoration 把稿画在正文末尾，走 `inline-draft.ts` 的**绿笔样式**（未切回平常墨色）。
     - 工作流运行图内：`DraftArtifact.vue:89-93` 有快照下拉框可看同一运行内 `v0/v1/v2` 的字面 diff；`DraftActions.vue:46-52` 有“回到初稿 / 复制 / 再精修 / 收下”。
2. **缺什么，动哪几层，代价评估**
   - **“用了以后换回别的”目前底层与界面双缺**：
     - 一旦调用 `commitDraft` 或 `dismissDraft`，`SettledDraft.at` 推进，`waitingRuns`（`chapters.ts:62-63`）立即把该章之前所有版次过滤掉，稿纸不再展示版本入口。
     - 即使从历史里重新找回旧版运行，目前 `commitDraft` 只针对精修链路（`#polishedIn`，`pipeline.ts:619-632`）能把正文里已落地的那一截原位替换掉；**平行的“第 1 版 / 第 2 版”之间没有绑定“同一批候选组的已落盘区间”**，直接对第 1 版再次调用 `commitDraft`（`placement: "append"`）会接在已落盘的第 2 版后面变成重复两份正文！
     - 且 `nbook.workflow` 的 10 条留存上限（`workflow/host.md` 输出 13）是**全书按流程算的**（不是按章算的）：如果作者写完 10 章或同章开了 8 版又写了 3 章，旧版的 `flow_snapshot_blobs` 会被清扫。
     - **改动层**：① `writing/backend/pipeline.ts` + `commit-store.ts`：引入“批次/候选组”或记录每章已采纳那截的 `runId/snapshotId` 与换版替换能力（若作者已手改则像 `#polishedIn` 一样报冲突或走差异对照）；② `workflow/backend/store.ts` 或 `writing/backend/commit-store.ts`：若要保证采纳后较长时间内仍可换版，需调整留存策略（按章保留或保活最近采纳批）；③ `writing/web/chapters.ts` + `chapter-drafts.ts` + `MarkdownAiChapter.vue`：放宽 `waitingRuns` 仅看未决定的限制，并提供“已用这一版，换回别的版”的状态与换版后的**重跑记账**联动（旧版对上的节拍会因正文替换由 `follow` 退回，再触发新记账）。
   - **去掉绿笔、改平常墨色**：动 `packages/nb-markdown/src/editor/chapter-draft.ts:56-75` 与 `inline-draft.ts`（区分整章起草与选区改稿的绘制样式）。
   - **翻版时看不到版次间差别与来源说明**：`ChapterDraftState` 目前只给 `version / versions / request`，不区分“直出重来”还是“基于第 1 版微调”、也不展示与上一版的字数/差异摘要。动 `writing/web/chapter-drafts.ts` 与 `inline-ai/shared/contracts.ts`。
   - **“照这版说一句再改”的局限**：底层目前是把整篇 `previousDraft` 喂给写手重吐整章（`prompt-compiler.ts:276`：“重新写一稿完整的，不要只交回改动的地方”），耗时长、费用等于重来一遍，而且不是局部改。
3. **真实状态清单**
   - 空（尚未生成任何版本）；
   - 正在起草（`phase: "writing"`，逐字流式，含 `starting` 提交前空窗）；
   - 正在审修（`phase: "reviewing"`，已有 `v0`，后台双尺+Tune 跑中）；
   - 停下一半（`cut: true`，含手动停下、断线、达到输出上限，可收下、可翻回、可再写一版）；
   - 失败但前有旧版（`missed !== null`，画面留着旧版，底条写本次失败原因，再试按本次要求）；
   - 首版即失败（`text === ""`，无稿可收，原因 + “再试一次”或“去设置”）；
   - 没接模型 / 密钥错 / 额度用完 / 上下文不足（启动前置拦截 `no-model / no-credentials / quota / context-insufficient`）；
   - 硬门未过（复读 / 死循环 / 思考泄漏，`hard-gate-failed`，无稿可收）；
   - 很多版（例如同章攒了 8 版：翻版器空间、哪版基于哪版、总字数、清扫上限撞到 10 条全局池）；
   - 生成/挑版期间作者改了前面正文（`append` 正常接尾；`replace` 触发 `confirm` 弹窗；换版替换已采纳稿时作者改过那一截会遇 `edited` / `baseline-changed`）；
   - 已用一版后想换回另一版（含换版后刚自动对上的节拍与未点头记账单怎么同步作废/重跑）。
4. **与其他功能的碰撞**
   - **行内编辑器的框**：`MarkdownMenus.vue:96-100` 与 `MarkdownAiChapter.vue:42,140-147` 现有规则是行内改稿打开时，整章的框收成底边 34px 药丸条（`STRIP_HEIGHT = 44`），行内框通过 `inset` 往上让 44px；如果新版整章版本栏常驻或更高，需要重新协商垂直让位，不能互盖。
   - **底边半圆小拉手**（`feedback.md` 第 61 条，分支 `w76-item256-inline-agent`）：拉手也在编辑区底边正中；挑版本时底边不能同时冒出“半圆拉手 + 版本条 + 撤回条”。
   - **“已写进正文”小条**（`MarkdownAiUndo.vue`）：用了一版后 8 秒内显露“已写进正文 · 对上 N 条节拍 [撤回正文] [撤回对上]”，与“换回别的版”入口和记账单提醒会同时抢编辑区底边正中。
   - **最底细栏与底部面板**（`feedback.md` 第 66 条）：最底细栏占 30px（外层窗体底），底部面板可从底栏展开并压缩稿纸高度，稿纸底部的浮条需随容器自适应且不能压住右下角写作助手胶囊。

---

### 2. 从另一版挑一段过来

1. **现在有什么**
   - **没有现成功能**。
   - 底层仅具备两个可复用砖块：
     - `DraftSnapshot.paragraphs` 已有稳定段落切分与区间偏移 `ParagraphSpan = {paraId, index, startOffset, endOffset, hash, lockedBy?}`（`writing/shared/contracts.ts:164-171`，`shared/hard-gate.ts`）；
     - `writing/web/draft-view.ts` 的 `draftView(before, after, keeps)` 已封装 `@notnotype/nb-ui/diff` 的 `diffRows`，能把两版按段对齐（`draft-view.ts:138-159`），但只用于运行图里的只读 `DraftArtifact.vue`，不支持选段合并。
2. **缺什么，动哪几层，代价评估**
   - **缺口（全栈）**：
     - **纯算法/数据层**（`writing/shared/`）：两版段落级对齐与“取甲版第 k 段换掉/插入当前版”的拼合逻辑；拼合后要生成一份合成新快照（或直接写入编辑器形成作者编辑事务），记录来源版次，并重新计算段落哈希。
     - **服务端/持久层**（`writing/backend/pipeline.ts` 或编辑器本地合成）：如果拼合发生在“用这一版”之前，需要在服务端登记为一份新候选快照（或前端以“混合稿”暂存并在采纳时落盘）；如果发生在“用了一版”之后，则退化为“打开另一版只读对比 → 把某段替换进当前稿纸正文（走编辑器单步可撤销事务，不经服务端写盘）”。
     - **界面层**：稿纸上怎么同时看另一版（抽屉、并排分屏、段旁换版弹层）并点选段落。
   - **代价评估**：
     - **纯逐段硬替换代价中等偏低**（如果两版结构大致对应，按段挑选替换是纯前端/纯文本操作，零模型费用）；
     - **如果要求跨段衔接顺滑**（比如甲版开头设了某个道具、乙版结尾没接上），纯替换会有衔接硬伤，要么交给作者手修/行内编辑器顺一下，要么多一次模型衔接调用（代价大且慢）。
3. **真实状态清单**
   - 只有 1 版（不可用/隐藏）；
   - 两版段落数悬殊（甲版 5 段、乙版 12 段，甚至叙事顺序调换，无法 1 对 1 对齐）；
   - 挑过来的段落在当前版已被作者手改过；
   - 从停在半截（`cut: true`）的版本里挑前半段；
   - 正在流式生成新一版时试图从旧版挑段；
   - 挑完后后悔（需要单步 Ctrl+Z 或恢复原版段落）。
4. **与其他功能的碰撞**
   - **右侧“本章剧情”岛**：1440px 屏下左目录 272px + 右岛 356px，中间稿纸只剩 ~800px，**放不下传统左右双栏并排全文对比**（再开对照就会把稿纸挤到 400px 以下）。
   - **行内编辑器选区菜单**：如果用正文选区来触发“换另一版的这一段”，会和选区菜单/改写框撞在一起。
   - **记账单**：换了某一段后，原先已对上的节拍原句可能失效（由 `follow` 退回）或引入新设定变化，需重新核对。

---

### 3. 记账单（写到与没写到的节拍 + 设定变化、谁知道了什么、伏笔、新人物新地点；点回原句、单独去掉、整张撤回）

> **最新产品规矩（2027-01-01 主人定案）**：
> - **节拍标成已写仍自动**（程序核对原句后自动将细纲讲述转为正文讲述）。
> - **设定变化、谁知道了什么、伏笔、新人物新地点，一律先列成单子，作者点头才写进世界，不分拿得准拿不准**（原“拿不准的先列着、有把握的直接写”方案作废）。

1. **现在有什么**
   - **已实现（仅限“节拍对上正文”）**：
     - 流程 `nbook.writing.record`（`packages/neuro-book/src/plugins/writing/backend/recorder.ts:227-269`）：收稿后 `writingPipelineKey.onAccepted` 自动触发（`writing/backend/plugin.ts:191-199`），作者手写章也可经 `nbook.writing/match` 手动触发。
     - 模型提示词 `RECORD_SYSTEM`（`plot/core/record/prompt.ts:1-23`）**只问“哪些已有节拍写进了正文、写在哪一句”**，返回逐行 JSON（`{"beat":"B1","at":段号,"quote":"..."}` 或 `{"beat":"B2","written":false}`）。
     - 核对与写入 `composeRecord`（`plot/core/record/compose.ts:52-111`）：把命中的细纲讲述原地转成正文讲述并标 `nbook.plot.matched`，带 `what: "bookkeeping"` 发布 1 次世界修订；**顺带让原已挂在该节拍上的 `patches` 因首次正文讲述自动 `booked: true` 生效**（`nb-canon/src/world/certainty.ts:34-43`）；某处补丁套不上时记进 `stuck` 跳过。
     - 跟随正文 `composeFollow`（`compose.ts:113-163`）与 `recorder.ts:323-387`：存盘停笔 4 秒后无模型追踪原句改字/删段/恢复。
     - 整张撤回 `ChapterRecorder.undo(run)`（`recorder.ts:171-205`）：调 `world.revert(revision)`，若后续仅自动跟随改过则一并退回，若作者手动改过同一处则报 `has-dependents`；并记入 `refused` 列表防止再次自动标回。
     - 持久化 `<状态根>/writing/matches.sqlite`（`writing/backend/match-store.ts:16-26`）：按章保留最近 20 次 `StoredMatch` 及最近 8 份历史正文 `ChapterTrail`。
     - 已露出的界面：仅一句纯文字汇总 + 按钮（`ChapterCheatView.vue` 底栏与 `MarkdownAiUndo.vue:52` 的“对上 N 条节拍 [撤回对上]”），**没有展开明细单子，没有逐条点回原句，没有单独去掉某条**。
   - **尚未实现（但已有局部代码/桩）**：
     - `writing/backend/pipeline.ts:670-706` 的 `triggerPostVerify` 只是 Phase 1 占位桩，仅截取前 3 段前 60 字伪造 `CandidateExtraction`，未调模型、未接世界引擎。
     - 正文里**新写出的**设定变化、谁知道了什么、伏笔推进/新伏笔、新人物、新地点：**完全没有抽取逻辑**（`docs/specs/writing/record.md`“不承诺”明确写着当前不做）。
     - 点回正文原句的跳转能力本身已有：`nbook.canon.open-chapter`（`canon/web/plugin.ts:440-447`）与 `EditorHandle.revealHit`（`markdown/web/components/MarkdownControl.vue:1117`）可直接复用。
2. **缺什么，动哪几层，代价评估**
   - **拆成两段语义（因“节拍自动标、其余全先列等点头”）**：
     - **A 段（节拍对上正文）**：现有 `nbook.writing.record` 已有基础；但注意一个**容易撞车的底层机制**：`nb-canon` 在节拍首次转正文讲述时会自动 `booked: true` 让节拍上原挂的 `patches` 立刻生效（`certainty.ts:34-43`）。若主人要求“**所有设定变化都必须作者点头才生效**”，则需决定：① 原来拆节拍时已挂在拍上的设定变化是否算“拆节拍时已经认过”直接生效，还是也要拦进单子等点头（若要拦，须改 `composeRecord` 在自动标已写时暂不激活未确认补丁或显式标 `booked: false`——需核对 `nb-canon` 是否允许已写拍不 `booked`，见 `docs/specs/canon/revisions.md` 输出 29）。
     - **B 段（设定变化 / 谁知道了什么 / 伏笔 / 新人物新地点候选抽取与审批单）**：
       - **抽取层**（`plot/core/record/`）：扩展提示词（与 A 合并 1 次模型调用以省一半费用，参见 `record-plan.md` 第五节）、扩展 `answer.ts` 解析多类行、增加数值/约数校验（复用 `nb-canon/src/core/numerals.ts` 的 `readNumbers`）与 `world.preview` 冲突检测（例如与已有外貌/设定冲突、存款扣穿、因果倒置）。
       - **审批单持久层与确认写入层**（`writing/backend/recorder.ts` + `match-store.ts` 或 `workflow` `flow.ask`）：存下整张候选单，支持作者“单独去掉某几条 / 修改一条 / 一键全部通过 / 全部放弃 / 写入后整张撤回”。
       - **界面层**：渲染记账单明细、每条可点击跳回正文原句（`revealHit`）、每条可单独去掉、以及极快的“一键点头确认”交互。
   - **代价评估**：
     - 合并到同 1 次模型调用里抽 B 的模型成本增加很小（每章约 +500–1000 输出 tokens）；
     - 真正的工作量与风险在**结构化核对与冲突处理**（准确识别数值/别名/已有条目映射、不把路人乱建成永久条目、以及确认写入时世界版本或正文已经变了怎么办）。
3. **专项核查：单子未点头时的持久化、失效，以及 `canon/revisions.md` 能否直接用**
   - **① 列着没点头时关掉应用，现有底层能不能存住？**
     - **能存住**，两条现成底座可选：
       1. **`nbook.workflow` 的 `flow.ask`（人工门）**：`workflow/backend/host.ts:329-348, 872-880, 1081-1086` 与 `docs/specs/workflow/host.md` 输出 4 明确保证：**`durable` 流程走到 `flow.ask` 后变为 `waiting`（“等回答”），持久化在 `<状态根>/workflow/runs.sqlite`，释放作品租约，无期限等待，应用重启后保持 `waiting` 且能继续读出 `shown` 载荷并提交 `answer`**（`plot/backend/split-flow.ts:94` 已经在用这一套存粗纲拆出的待写结果）。**注意限制**：`runs.sqlite` 位于本机状态根，不随作品目录跨机器迁移（`workflow/host.md`“不承诺”）；且若同一章的 `concurrencyKey = "writing:record:<chapterId>"` 一直占着 `waiting`，**同一章再跑记账**会撞 `already-active`（需先替换/放弃旧单），**但不会阻塞下一章**！
       2. **`writing/backend/match-store.ts`（`matches.sqlite`）或项目记录（`storage.persistence`, `scope: project`）**：若把“待确认记账单”作为独立表存进 `matches.sqlite`（或项目记录），则不受工作流 `concurrencyKey` 占用限制，关掉应用重启同样完整留存，且同一章可按最新正文刷新覆盖。
   - **② 列着没点头时“正文又改了”，怎么失效？**
     - 现有底层已有一半检测机制：
       - `writing/backend/pipeline.ts:2076-2083` 的 `#isCommitStale` 通过比对磁盘文件 `baseline.hash !== commit.savedBytesHash` 判过期，但太粗暴（改一个错别字就整单作废）；
       - `plot/core/record/quotes.ts` 的 `ProseTrail` + `stands`（`compose.ts:119-145`）已经能逐句跟踪正文改动（哪句还在、哪句改了几字、哪句被删）。
     - **实情**：如果单子挂在 `flow.ask` 或候选表里，正文改了后**现有底层不会自动把单子里某一条标灰或作废**，必须由记账服务在渲染/确认前用每条候选携带的 `quote` 对照当前正文：
       - 该条 `quote` 还在（或 `ProseTrail` 认出只是微调标点）→ 照常有效；
       - 该条 `quote` 被删或大改 → 仅把受影响的这几条标成“正文已改，原句不见了”（自动取消勾选或提示重算），不让改一个错别字就把整张 15 条单子全毁掉；
       - 若作者 Ctrl+Z 退掉了整章正文 → 整张单子直接失效收起。
   - **③ 列着没点头时“下一章已经开写”，现有底层会怎样？**
     - **并发上完全不阻塞**：`writing:chapter:<chapterId>` 与 `writing:record:<chapterId>` 均按章号隔离（`pipeline.ts:212`、`match.ts:15`），第 2 章记账单悬着没点头时，第 3 章照常能写粗纲、拆节拍、写正文、跑第 3 章自己的记账。
     - **语义上有真实断链**：第 3 章开写时调 `plotBrief.fetchPipelineBrief` 读的是**已发布的世界状态**；因为第 2 章的设定变化、知情、伏笔还没点头写进世界，**第 3 章写手拿不到第 2 章这些未确认的变更**（比如第 2 章余额变了、新人物出场了、某人得知了秘密，第 3 章简报里还看不到，直到作者点头写入）。同时，等第 3 章之后作者回头点第 2 章的头时，世界版本 `baseVersion` 已经前进，但只要第 3 章没改到**同一对象的同一地址**，`nb-canon` 的按对象版本冲突判定（`docs/specs/canon/revisions.md` 输出 7）**不会报 `version-conflict`**，仍可直接写入（不过确认写入前必须基于最新世界版本重算 `baseVersion` 并重跑一次 `world.preview` 核对无冲突）。
   - **④ 规范里已有的“候选差异经作者确认后发布”（`docs/specs/canon/revisions.md`）能不能直接用？**
     - **底层引擎协议能直接用大半，但不能零改造直接拿来当全部记账单的“一键通道”**，具体如下：
       - **能直接复用的**：
         1. `world.preview(WriteRequest)`（`canon/backend/remote.ts:174`、`revisions.md` 输出 5）：给定候选 `WriteRequest`，**零写入**返回完整校验结果、每处字段改前改后、会破坏后面哪几条拍（`impact.broken`）、待处理增减。
         2. `world.publish(WriteRequest)`（`canon/shared/contracts.ts:352`，`what: "bookkeeping"`，`by: {kind: "author"}` 或 `{kind: "task", name: "nbook.writing.record"}`）：单次原子发布，支持 `tmp:` 临时 id 同批新建人物/地点并在同批补丁里引用（`revisions.md` 输入表、`ops`），支持 `requestId` 幂等防重复发布，支持 `world.revert(revId)` 一步整张撤回（`revisions.md` 输出 11、12）。
         3. `authorConfirm` 浏览器确认签发通道（`canon/backend/remote.ts:188-198`、`revisions.md` 输出 21）：如果单子里包含受保护的决策转换（如拍板/放弃决策），浏览器点确认可直接走 `authorConfirm`。
       - **不能直接套、需要补一层适配的**：
         1. `WriteRequest` 本身不是面向作者阅读的“人类可读单子”，它是一包底层 `puts`（条目完整对象、补丁数组、讲述数组），**不支持“作者勾选/去掉其中某 1 条”后直接提交原 `WriteRequest`**——勾选变化后，程序必须按作者留下的子集**重新 `compose` 一份 `WriteRequest`** 再 `preview` + `publish`（而且去掉一个“新建人物”时，依赖它的 `cast` / `patches` 也要连带剔除，防止 `ref-invalid`）。
         2. `revisions.md` 输出 3 的校验对**冲突项**（如外貌与旧设定矛盾、存款扣穿下限）会**整批拒收 `validation-failed`**；只有显式把冲突那条转成 `status: "held"` 或由作者在单子上二选一（“改设定”覆盖初值 vs “忽略”），才能让其余 19 条顺利发布。
         3. `canon` 现有的 `preview` 结果没有内置持久化，也没有挂载“每条变更对应正文哪一句、跳回编辑器哪一行”的 UI 索引，这部分需要记账单模型自己带着 `quote` 和分组结构。
4. **真实状态清单**
   - 空（本章未写正文或未跑过记账）；
   - 正在跑（收稿后后台自动跑，或手写章手动触发）；
   - 停下一半 / 中断（应用退出或手动取消，零写入，可重跑）；
   - 失败 / 没接模型 / 回话读不出（`record-unreadable`、`record-world`、`record-refused`）；
   - 结果为空（全章纯日常描写，节拍全对上了且没有任何新设定/知情/伏笔/新人物变化——此时不应弹出一张空单子让作者白点一次头！）；
   - 很多条（例如 15 条节拍全对上 + 20 条设定/知情/伏笔/新人物变化，一屏装不下，滚动与批量筛选/勾选压力大）；
   - 单子悬着未点头期间：作者改了正文几个字（部分原句变了）、作者撤回了整稿、作者切去开了下一章、关掉应用再重新打开；
   - 点头写入时撞冲突（如外貌冲突、存款扣穿、或作者刚才手动改了同一人物字段导致 `version-conflict`）；
   - 点头写入后整张撤回（无依赖一键退；若作者之后又手改了同一字段则报 `has-dependents` 弹 `RevertHost.vue`）。
5. **与其他功能的碰撞**
   - **“已写进正文”小条**（`MarkdownAiUndo.vue`）：收稿后刚出现“已写进正文 [撤回正文]”，几秒后记账完成，若节拍自动标完 + 待点头记账单出来，两处都在提示“刚写完这章的结果”，必须区分清楚，不要叠成两条浮条。
   - **右栏“本章剧情”底栏**（`ChapterCheatView.vue` 的 `.cp-dock`）：目前底栏写着“对上 N 条节拍 [撤回对上]”，如果记账单也挤在右栏里，会和节拍列表/底栏主按钮（“写正文 / 继续写正文”）打架。
   - **底部面板与最底细栏**（`feedback.md` 第 66 条）：后台任务与通知都在底部面板/细栏，记账单在跑时进后台任务，跑完等人点头时工作流状态为“等你处理”（badge +1），如果作者切去下一章，需要靠底栏/通知把它领回来。

---

### 4. 从手写的正文补出节拍

1. **现在有什么**
   - **只有“对上已有节拍”，没有“从手写正文倒推新建节拍”**。
   - 现状代码：`writing/shared/match.ts:103-112` 的 `needsMatch` 只要正文不空且还有未写节拍，细纲页主按钮就换成“对上正文”（`plot/web/beats/chapter-write.ts:110`），手写完一章点它，调用 `nbook.writing.record`。
   - **致命空白**：当作者**没写粗纲也没建节拍、直接手写完一整章**时，`beats.length === 0`，`needsMatch` 返回 `false`（`match.ts:109`），`useChapterWrite.actions` 返回 `[]`（`chapter-write.ts:105`），连“对上正文”按钮都不出现！即使从菜单调 `record`，`material.ts` 查无未写节拍，返回 `prompt = null`，直接跳过不调模型（`recorder.ts:261`）。
2. **缺什么，动哪几层，代价评估**
   - **缺口**：
     - **模型与核心层**（`plot/core/record/` 或复用 `plot/core/split/` 的切拍提示词与校验）：需要新增“从正文倒推节拍”模式——输入是**编号后的完整手写正文** + 本章已有节拍（可能为空）+ 相关条目设定快照；模型抽出一组新节拍，每条必须绑定正文原句（`quote` + 段号），顺带抽出该拍附带的在场人物、地点、设定变化、知情、伏笔。
     - **确认与写入层**：与记账单共用同一套“先列出来、作者点头才写进世界”的单子（手写章的补节拍本身就是新增节拍 + 设定变化，必须过作者眼，或者新节拍与设定变化同列一张单子、可删改后一次发布）。
     - **界面入口**：本章正文不空但节拍为 0（或正文末尾多出大段未对应任何节拍的手写内容）时，在本章剧情节拍页/空态处提供显式入口（如“从正文补出节拍 / 整理本章记账”）。
   - **代价评估**：**中等，复用度高**。粗纲拆节拍（`plot/core/split/`）已经有全套节拍抽取、人物/设定核对、防幻觉规则；区别只是输入从“粗纲”换成“编号正文”、每条新节拍直接挂 `source: "chapter", quote` 而非 `nbook.plot.fromDraft`。1 次 `main` 模型调用即可和记账一起做完。
3. **真实状态清单**
   - 空章（正文为空，不触发）；
   - 纯手写无节拍（0 条节拍，手写了 2000 字）；
   - 混合章（前 3 条是节拍写的，后半章作者兴起手写了 1500 字没建节拍）；
   - 正在抽取 / 停下 / 失败 / 没接模型；
   - 正文太短或全是景物描写抽不出实质事件（结果为空）；
   - 抽出 12 条新节拍 + 若干设定变化（条数多，需要能快速删掉太碎的条目或合并）；
   - 抽取期间作者继续手改正文（同记账单，按 `quote` 校验失效）。
4. **与其他功能的碰撞**
   - **粗纲拆节拍**（`plot/split.md`）：粗纲页有“拆出节拍”，手写章无粗纲时作者容易困惑“粗纲拆节拍”和“从正文补节拍”的区别；需要按有无粗纲/有无正文自然区分，不要同时给出两个互相打架的主按钮。
   - **空章首次引导**（`ChapterFirstGuide.vue`）：`author-ui.md` 输出 33 规定没记过节拍的空章卡片下面有引导，作者直接手写完一章后它不应还催着“先去写粗纲”。

---

### 5. 改了节拍只重写那一段

1. **现在有什么**
   - **没有现成功能**。
   - 底层仅具备三个间接砖块：
     - 每条已写节拍在世界里都挂着正文原句 `telling.quote`（`nb-canon` 的 `StoryChange.told`），可通过 `TellingLocator` / `ProseSpot` 定位到它在正文里对应的那一段（`plot/web/beats/chapter-items.ts`）；
     - `nbook.inline-ai` 的 `rewrite` 远程接口（`inline-ai/shared/contracts.ts:39-60`）支持局部选区改写（`places: [{selection, before}]` + `after` + `instruction` + `beats/knowing/foreshadows` 本章参考），上限 4000 字；
     - `nbook.writing` 的 `Tune`（`writing/backend/prompt-compiler.ts:401-445`）支持 1–4 段的 `<BEFORE><SELECTION><AFTER>` 外科局部修补，带 `keepSpans` 保留与 `ADHERENCE=STRICT`。
2. **缺什么，动哪几层，代价评估**
   - **最大难点：一条节拍在正文里没有“起止边界”！**
     - 现在 `telling.quote` **只记录了 1 句核心原句**（通常 10–35 字，见 `record-plan.md` 2.1、`plot/core/record/prompt.ts`），并**没有记录这条节拍在正文里“从第几段第几字写到第几段第几字”**！一条节拍在正文里可能只占半段，也可能跨 3–6 段，还可能和相邻节拍交错穿插。
     - **如果直接按 `quote` 所在单段去重写**：跨多段的节拍只会改掉其中一段，剩下两段变成矛盾残留。
     - **改动层**：
       - **定位层**（难）：要么在记账时顺手记录每条节拍在正文里的段落区间 `[startPara, endPara]`（会随正文编辑漂移，需维护区间），要么在触发“改了节拍重写这一段”时，按相邻前后已写节拍的 `quote` 位置推算出“大约从上一拍之后到下一拍之前”的候选段落范围，**先在稿纸上圈出来让作者确认或拖拉调整范围**，再交给 `inline-ai` 或 `Tune` 重写。
       - **变更感知层**：当作者在节拍页改了一条**已写进正文**的节拍文字/设定变化时，记录“这条节拍与正文不同步（`dirty` / 改前 vs 改后）”，提供触发入口。
       - **执行层**：把改前节拍、改后节拍、框定的正文段落与前后文交给 `inline-ai`（走绿笔对照与逐处收退）或 `writing` 的 `Tune` 管线；收下后联动 `follow` / 记账更新该拍的新原句与设定变化。
   - **代价评估**：**中高**。不做精确全自动切段、改为“按 `quote` 估算邻段 + 让作者一眼看到圈了哪几段（可调）+ 走现有行内改稿的绿笔对照”，是唯一可控且不毁文气的做法；如果试图让模型自己猜跨段边界悄悄替换整章，风险和返工代价极高。
3. **真实状态清单**
   - 节拍未写进正文（无对应段落，直接走“写正文”而非重写）；
   - 节拍已写，但 `quote` 失联（作者之前大改过正文，找不到对应段，需让作者自己圈）；
   - 一条节拍跨了 4 段、或两三条节拍挤在同一个长段里（边界重叠）；
   - 连续改了 3 条节拍想一起重写（涉及多段、彼此间有衔接）；
   - 重写范围超过 `inline-ai` 4000 字上限；
   - 正在重写 / 停下 / 失败 / 没接模型；
   - 重写期间作者修改了正文或又改了一次节拍；
   - 重写完收下后，原句变了导致节拍需要重新对上正文。
4. **与其他功能的碰撞**
   - **行内编辑器（先标后改 / 绿笔对照）**：局部重写天然产出“新旧对照”，和行内编辑器共用同一套绿笔对照与收退最一致；但如果行内编辑器正挂着别的未收改动，会直接冲突（同一编辑器同时只有一轮，`inline-ai.md` 状态与转换）。
   - **节拍页改字逻辑**：`plot/author-ui.md` 输出 35 目前允许改已写节拍的一句话（不能挪章、不能移出），改完马上发修订写入世界，并无“暂存待重写”或“改了节拍提醒重写正文”的中间态。

---

### 6. 只写到某一条

1. **现在有什么**
   - **没有现成功能**。
   - 现状代码：
     - `writing/backend/pipeline.ts:836-845` 调 `plotBrief.fetchPipelineBrief({project, chapter, rest: true, targetWords})`，`rest: true` 只能按“本章全部还没写过的节拍”一锅端给写手（`docs/specs/writing/pipeline.md` 输出 2）。
     - `nbook.inline-ai` 里有一个**单拍起稿**能力（`task: "beat"`，斜杠菜单 `/` 选一拍或深度共创文末带子按拍续写，`inline-ai/shared/contracts.ts:41,47`、`MarkdownAiContinue.vue`），但那是一次只写 **1 条拍** 且走轻量 `inline-ai`（不走 `writing.pipeline` 的完整保密简报、文风、硬门与多版本）。
     - 写作管线 `StartWritingInput`（`writing/shared/contracts.ts:371-400`）没有 `throughBeatId` 或 `beatIds` 参数。
2. **缺什么，动哪几层，代价评估**
   - **缺口（全链路，但改动清晰、代价低）**：
     - **简报与细纲层**（`plot/core/outline/`、`plot/core/brief/`、`plot/backend/plugin.ts`）：`fetchPipelineBrief` 增加可选参数 `untilBeatId`（或 `beatIds`），只把从第一条未写拍到目标拍（含）的节拍、注释、在场人、秘密、伏笔纳入本章计划，并把目标拍后面的内容自然排除（且把目标拍作为本轮结尾停点提示写入 `endingAnchor` 或收尾指令，防止模型顺手往下写到下一拍）。
     - **管线输入层**（`writing/shared/contracts.ts`、`backend/pipeline.ts`）：`StartWritingInput` 增加可选 `untilBeatId?: string`，目标字数按“所选节拍占比”或允许作者留空由模型自然控制（避免总章 3000 字全砸在前 2 条拍里注水！）。
     - **界面层**（节拍页）：在某条未写节拍上提供“写到这里为止”的触发点，并在写前/写中明示“本次只写第 1–3 条（共 6 条）”。
   - **代价评估**：**低到中**。底层完全可行，最需要注意的坑是**目标字数缩放**与**收尾防溢出**（如果不告诉模型“写到第 3 条就收笔，不要碰后面的事”，模型常会接着往下编；如果仍传整章 3000 字目标给前 2 条拍，模型会严重注水）。
3. **真实状态清单**
   - 选中的那条本身已经写进正文（不可选或禁用）；
   - 前面还有更早的未写节拍，作者点了第 4 条（是从第 1 条未写拍写到第 4 条，还是跳过中间）；
   - 选了最后一条未写节拍（等价于写完剩下的全章）；
   - 写到第 3 条收下后，记账只把 1–3 条标成已写，第 4–6 条保持未写，此时“继续写正文”接着从第 4 条往后写；
   - 写到一半停下（只写到了第 2 条，变成半截稿）；
   - 模型写过头，把第 4 条的内容也提前写出来了（记账时第 4 条也会被对上，需如实反映）。
4. **与其他功能的碰撞**
   - **深度共创文末带子与斜杠菜单按拍起稿**（`MarkdownAiContinue.vue`、`MarkdownSlashMenu.vue`）：两者都是在写局部拍，但斜杠菜单按单拍走 `inline-ai`、不进写作管线多版本与硬门；“只写到某一条”走整章管线，两者心智容易混淆。
   - **半截稿的“继续写正文”**：写到第 3 条收下后正文是完整句尾，不是断在半句的 `cut: true`，后续接写应另起一段（`join: "paragraph"`），不能误判成接在同一句里。

---

### 7. 写之前交代一句

1. **现在有什么**
   - **后端接口已就绪，界面入口缺失**：
     - `StartWritingInput.instruction`（`writing/shared/contracts.ts:392`，上限 `WRITING_INSTRUCTION_MAX = 2000` 字）在**首次开写**时后端就完全支持！`pipeline.ts:419,884` 会把它存进 `PreparedContextPayload.instruction`，`prompt-compiler.ts:266` 渲染为 `## 作者对这一稿的要求\n${instruction}` 发给写手模型。
     - 本章目标字数 `target` 已有存储和入口（`plot/author-ui.md` 输出 36，“更多 → 本章作用与字数”，走 `nbook.plot/chapter-draft`）；作者注释已有节拍/场/整章三级（`nbook.plot.outlineNote`，`plot/outline.md` 输出 6）。
     - **但当前前端 `ChapterDraft.start({targetWords, review})`（`inline-ai/shared/contracts.ts:238`）与 `chapter-drafts.ts:276-282` 没有透传 `instruction`**！目前只有在**写完一版之后**，在底部 `MarkdownAiBar` 的输入框里才能写 `instruction` 走 `again(instruction)`（“照这版说一句再改”）。
2. **缺什么，动哪几层，代价评估**
   - **缺口（极小）**：
     - 前端签名 `ChapterDraft.start`（`inline-ai/shared/contracts.ts:238`）与 `chapter-drafts.ts:276-282`、`chapter-write.ts` 增加可选 `instruction?: string` 透传给 `session.start`；
     - 明确“临时交代一句”的生命周期：它只管**这一次开写**（以及随后“换一版”是否沿用，见 `chapter-drafts.ts:296`，目前 `again("")` 会沿用 `input.instruction`），**不存盘进世界/注释**，避免和持久化给写手看的“整章作者注释”混淆。
   - **代价评估**：**极低**，纯前端入口和参数透传，后端 0 改动即可通。
3. **真实状态清单**
   - 留空不写直接开写（最常见，必须不逼作者多点一步）；
   - 写了一句临时要求（如“这章短一点，多对话，别抒情”）并开写；
   - 写了一句很长的话（触达 2000 字上限）；
   - 交代的话与“不能说破的秘密”或“已有目标字数”冲突（例如设定字数 3000，交代“这章短一点 1000 字”——目前 `instruction` 不改 `targetWords`，硬门字数校验与 `Zone 3` 的“目标字数约 3000 字”会和作者的话打架！）；
   - 交代一句后开写失败 / 没接模型（原话必须保留，不能清空让作者重打）；
   - 写完第一版再点“换一版”（是否沿用/可修改刚才那句交代）。
4. **与其他功能的碰撞**
   - **整章作者注释**（`plot/outline.md` 输出 6）：注释是持久的、存进世界、过保密关卡（提到绝密名会整条扣下并提示）；“写前交代一句”是临时的、**当前代码 `prompt-compiler.ts:266` 没过保密名字关卡**，写错词可能绕过保密检查。
   - **本章目标字数**：若交代里写了字数，需明确两者优先级。
   - **审稿尺**：`compilePlotRulerPrompt` / `compileStyleRulerPrompt`（`prompt-compiler.ts:346-398`）**目前不读取 `instruction`**！如果作者开写时开启了“写完再审修”并交代“多对话、节奏快一点”，文风尺不知道这句临时交代，可能会误判成问题。

---

### 8. 照我的文风写

（完整现状、存储位置与发给模型的精确内容见下文 **【二、专题：文风】**，此处列能力维度。）

1. **现在有什么**
   - 后端已有完整的 `StyleSpec` + 7 槽位 `ChapterSlots` 体系（`writing/shared/contracts.ts:84-160`、`context-reader.ts:90-285`、`prompt-compiler.ts:36-256`），读取 `.nbook/project.json`、`.nbook/writing/charter.md`、`style-snapshot.md`、`style-overrides/<chapterKey>.md`、`notes-ai.json`。
   - **写作场景和设置窗口里目前完全没有文风配置界面**；除市场雷达立项开书会写 `notes-ai.json` 和 `project.json` 题材外，作者在应用内无处可设 `style-snapshot.md`、`style-overrides/`、`charter.md` 和 `contractOverrides`。
2. **缺什么，动哪几层，代价评估**
   - **缺口**：
     - **文件读写合同**（`writing/shared/` + `writing/backend/`）：目前 `context-reader.ts` **只有读，没有写服务/远程合同**！需要给前端开放读写 `.nbook/writing/style-snapshot.md`、`style-overrides/<chapterId>.md`、`charter.md`、`notes-ai.json` 的受控服务（仍严守 `notes-private.json` 零出站红线）。
     - **单章/单次覆盖透传**：`ChapterDraft.start` 目前不传 `contractOverrides`（节奏 `pace`、对白密度 `dialogue`、幽默 `humor`、风格标签 `style[1..2]`、紧贴程度 `adherence`），需补透传。
     - **“照我的文风写”若要从作者手写章节自动提取/学习文风**：目前**完全没有**从正文归纳 `style-snapshot.md`（立场/维度/忌讳/精选范文）的流程，需另建一次性分析工作流；而“让作者选几段自己的范文塞进 `excerpts`”则后端现成就能直接吃！
     - **界面层**：书籍级文风入口（适合放书籍信息或作品设置）+ 本章临时切风/节奏入口（写作前轻触）。
   - **代价评估**：
     - 把现有的 7 槽位 + 范文 + 忌讳做成可编辑入口：**中低**（后端读取与编译已全部写好并有完备单测）；
     - 做“喂几章旧稿自动提炼文风档案”：**中**（1 次模型分析流 + 作者审改落盘 `style-snapshot.md`）。
3. **真实状态清单**
   - 未配文风（走默认 `GENERAL` + `NATURAL` + 内置通用克制叙事提示词，`context-reader.ts:199-211`）；
   - 配了书籍级文风，但本章没设临时切风；
   - 本章设了临时切风（覆盖 `style-overrides/<chapterKey>.md`）；
   - 文风标签冲突或超 2 个（如同时选 `MINIMALIST` + `ORNATE` 或选了 3 个，后端前置拦截 `invalid-style-slots`，`prompt-compiler.ts:46-58`）；
   - 范文过长且模型上下文紧张（`prompt-compiler.ts:210-217` 自动静默裁掉整块 `excerpts`）；
   - 本章没有足够作者手写正文可抽样；
   - 损坏的 `notes-ai.json`（后端直接阻断 `project-unavailable`）。
4. **与其他功能的碰撞**
   - **书籍信息弹窗 / 作品设置**：书籍级文风归属全书设定，不应塞满右侧“本章剧情”卡；本章临时切风则与“写前交代一句”边界极近，容易做成两处重复输入框。
   - **开书契约里的“基调”**（`book-opening/web/landing.ts:62`、`xingxia-book.ts:34`）：目前存在世界引擎条目“开书底稿”里，**写作管线完全不读它**，两处基调可能各说各话。

---

### 9. 写完查毛病（章节体检）

1. **现在有什么**
   - **后端核心完整且已实现（`status: implemented`）**：
     - `plot/core/checks/plan.ts`、`run.ts`、`source.ts`、`plot/backend/checks.ts` 实现 6 层检查：在场层（穿帮 `possibleSlip`）、叙述层（视角越界）、读者试读层（便宜模型盲读查 `earlyReveal` 提前泄底）、伏笔物件层（`objectTouchedInText`）、时间层（`forkSuspected`）、固定 1 次调用（写作指示、决策约束、未记新知情 `unrecordedKnowing`、写手新编 `unreportedInvention`）。
     - 远程合同 `nbook.plot/checks`（`plot/shared/checks.ts`）：`run / cancel / status / record / putSelfReport` + 三个账本。
     - 检查记录存在项目存储里，带精确的依赖摘要失效判定（正文或相关世界一变就标 `stale`，“需要重新体检”）。
   - **已露出的界面**：
     - 藏在“本章剧情 → 更多 → 章节体检”（`ChapterCheatView.vue` + `ChapterCheck.vue:1-161`），展开在粗纲页下面。
     - 展示分类发现、`<blockquote>` 原句、没查全的提示、已处理条数与调用次数/费用。
2. **缺什么，动哪几层，代价评估**
   - **5 个确切缺口**（详见 `record-plan.md` 6.3 逐项对照）：
     1. **结果原句不能点、不标在稿纸上**：`ChapterCheck.vue:151` 只是纯 `<blockquote>`，`CheckFinding.quotes` 只有 `string[]` 没有段号与偏移 `spots`（`plot/shared/checks.ts:116-125`）；且未注册 `markdown.annotations` 提供者把毛病画成稿纸行下虚线/小卡。
     2. **不能一键转进行内编辑器改稿**：`MarkdownInlineAi.vue` 内部的 `open({task: "rewrite", instruction})` 未经 `EditorHandle` 或命令对外暴露（缺少 `openInlineRewrite({rawStart, rawEnd, instruction?, append?})`），`AnnotationCard` 也只支持单个 `open` 动作，不能并排放“改这句 / 有意为之”。
     3. **没进 `nb-workflow` 与“后台任务”**：`plot/backend/checks.ts:56` 用内存 `Map` 自管运行态，不显示在底部面板“后台任务 / 工作流”里，也看不到 20 多个窄问题的进度。
     4. **写手上下文未回存 `SelfReport`**：`nbook.writing` 采纳收稿后未调用 `plotChecksContract.putSelfReport` 交存写手实际拿到的简报文本，导致固定调用里的部分检查缺上下文。
     5. **成本与耗时高**：单章预算上限高达 `20 窄问题 + 1 固定 + 3 试读 + 3 判一致 = 27 次` 模型调用（`docs/specs/plot/checks.md` 输出 3–5），一次可能跑一两分钟，必须明确告知会计费、且绝不自动跑。
   - **代价评估**：**中**。检测引擎已经全部做好并过了合同测试；补齐工作流包装、引文定位 `spots`、稿纸标记和行内改稿联动，工作量集中在胶水层和 UI。
3. **真实状态清单**
   - 从未体检（`phase: "none"`，需提示会计费）；
   - 正在体检（`phase: "running"`，可取消；防双击误取消已有 `event.detail < 2`，`ChapterCheck.vue:28-30`）；
   - 体检通过（`phase: "valid"`, 0 发现）；
   - 通过但没查全（有 `unasked / noSuspense / noReaderQuestion / badQuote` 提示）；
   - 查出 N 项待处理（可能多达十余条）；
   - 过期（`phase: "stale"`，正文或剧情改过，旧发现不能展开，写“需要重新体检”）；
   - 失败 / 没接模型 / 本章无正文（`plot-check-unavailable / chapter-empty / plot-check-failed`）；
   - 某条发现已被作者标为“有意为之”（`handledBy !== undefined`，沉底计数）；
   - 作者按发现改完一句正文后：整份体检记录立即因正文变了而 `stale`——**这是设计必须考虑的真实问题**：查出 5 个毛病，改完第 1 个，剩下 4 个若瞬间全消失变成“需要重新体检”，体验会崩！
4. **与其他功能的碰撞**
   - **正文已有行下标记**（`plot/author-ui.md` 输出 28–29）：稿纸上已经有 `rust` 虚线（“谁还不知道”）和 `blue` 实线（“伏笔”）；体检毛病若再画虚线，颜色和层级不能跟它们撞，悬停卡片也不能互相遮挡。
   - **先标后改（批注）与行内编辑器**：查出 5 个毛病后，作者可能想把其中 3 处直接“加入先标后改 / 圈进底部行内编辑器一起改”，这与 `feedback.md` 第 61 条的批注/拉手高度交汇。
   - **记账单顺序**：体检的在场层、物件层、新事实层强依赖世界里的已写拍和设定；如果记账单还没点头写入就跑体检，体检会把刚写出的合理新事实全误报成“未记录的新事实”！

---

### 10. 没头绪时给几个方向

1. **现在有什么**
   - **完全没有**。在 `packages/neuro-book/src/plugins/plot/`、`writing/`、`inline-ai/` 中均未查到针对“本章写什么/粗纲写不出来时给出几个走向方向”的接口、提示词或界面。
   - 仅有的邻近能力：
     - `book-opening/backend/cocreate.ts` 是开书阶段的灵感星图，不面向单章剧情；
     - 写作助手（右下角对话 Bot `nbook.agent`）可以手动让它读 `canon.brief` / `canon.chapters` 后聊剧情方向，但没有结构化的“给 3 个方向、点一个直接填进粗纲或拆成节拍”闭环。
2. **缺什么，动哪几层，代价评估**
   - **缺口（全新能力，但独立干净）**：
     - **核心与流程层**（`plot/core/` + `plot/backend/`）：新建无会话工作流（如 `nbook.plot.brainstorm`），输入读上一章末尾正文、上一章已写拍、本章已有粗纲/只言片语、到期未定决策、久未提起伏笔、在场/主要人物当前目标与冲突（全部复用现有 `CanonReadView` 与 `plot/core/author/` 读取，**不泄密给写手无关，面向作者本身可看全知设定**）；1 次 `main` 模型调用产出 3–4 个差异化方向（每个方向含标题、2–3 句走向梗概、推进了哪条伏笔/目标或解决哪个到期决策）。
     - **界面层**：在粗纲空白或作者卡壳时触发，支持带一句倾向再出几个、选中一个直接填入粗纲框（可继续手改再拆节拍）。
   - **代价评估**：**低到中**（数据读取全是现成的，单次结构化模型调用，零世界写入副作用，只在作者选中时写入粗纲草稿）。
3. **真实状态清单**
   - 粗纲全空、刚新建的章（最主要入口）；
   - 粗纲写了半截卡住了（基于已有半截续出 3 个分支方向）；
   - 新书第 1 章没有任何前情与设定（只能靠书名/简介/开书契约出方向，容易空泛）；
   - 正在想方向 / 停下 / 失败 / 没接模型；
   - 给出的几个方向都不满意（说一句倾向换一批，如“不要反派突然出现，偏日常一点”）；
   - 选中一个方向时粗纲里原本已有手写的字（追加还是替换，不能静默覆盖）。
4. **与其他功能的碰撞**
   - **粗纲页空态首次引导**（`ChapterFirstGuide.vue`）：空章时粗纲页已有首次指引，不能和“给几个方向”堆出两层引导。
   - **粗纲自动保存与双窗口冲突**（`plot/author-ui.md` 输出 36）：填入粗纲框走现有 `chapter-draft` 自动存盘与撤销链路。
   - **右下角写作助手**：轻度给 3 个方向在粗纲页原地就能解决，深度讨论设定推演仍交写作助手，避免把粗纲页做成第二个聊天窗。

---

## 二、专题：文风（现状详查）

### 1. 作者现在能设什么、界面在哪
- **写作场景内**：**什么都设不了**。写作场景的“本章剧情”只有本章作用（铺垫/过渡/推进/爽点/高潮/收尾，且明确**不进写给模型的上下文**，`plot/author-ui.md` 输出 36）与目标字数，没有任何文风入口。
- **书籍信息 / 设置窗口内**：
  - `book-opening`（一起开书）里的“基调”（如“现代都市、治愈、克制”）存成了世界引擎里的条目 `开书底稿`（`book-opening/web/landing.ts:62`、`server/dev/xingxia-book.ts:34`），**不被 `nbook.writing` 读取**。
  - `book-opening/web/components/PactPage.vue:37,155` 的题材字段只影响开书契约，**未查到写入 `.nbook/project.json` 的 `classification`**。
  - 仅在 `radar`（市场雷达立项开书，`radar/web/dashboard-controller.ts:2168,2314`、`radar/backend/template-sections.ts:69-99`）里，立项时会写入 `project.json` 的题材分类以及 `.nbook/writing/notes-ai.json`（去竞品书名的纯创作原则）和 `.nbook/writing/notes-private.json`（私密对标手记）。
  - **其余文风文件（`style-snapshot.md`、`style-overrides/<chapterId>.md`、`charter.md`）与 7 槽位控制参数（`pace / dialogue / humor / adherence / style[1..2]`）目前在全应用内均无任何 UI 编辑入口**，只能手工编辑磁盘文件或由测试/Agent 传入 `contractOverrides`。

### 2. 存在哪（精确文件路径与格式）
由 `packages/neuro-book/src/plugins/writing/backend/context-reader.ts:99-106` 严格白名单读取（逐个 `lstat` + `realpath` 校验，拒绝软链，绝不 `readdir`）：

| 文件路径 | 格式 | 读什么 | 缺省值 |
|---|---|---|---|
| `.nbook/project.json` | JSON | `classification.genre`（或顶层 `genre`）、`classification.styleTags`（或顶层 `styleTags`，至多 2 个） | `genre: "GENERAL"`, `style: ["NATURAL"]` |
| `.nbook/writing/charter.md` | Markdown（≤2000 字） | `题材/主类/genre:`（优先于 `project.json`）+ 作品基调摘要全文 | 空串 |
| `.nbook/writing/style-snapshot.md` | 分节 Markdown | `style/文风标签:`（最多 2 个）；`## 立场`（≤600 字）；`## 维度/手法`（≤10 条）；`## 忌讳/红线`（`忌 -> 改用`，≤6 条）；`## 范文/例文`（≤3 段，每段 ≤1200 字）；`## 锚句/微锚句`（≤3 句，每句 ≤200 字） | 内置克制第三人称自然叙事立场、2 条维度、1 条忌讳、空范文 |
| `.nbook/writing/style-overrides/<chapterKey>.md` | Markdown（≤1200 字） | 本章临时切风增量 `scenePatch`（如“风雪夜盘问允许急促短句对答”） | `null` |
| `.nbook/writing/notes-ai.json` | JSON（≤256KB） | `scope: "book" \| "chapter"` 且 `enabled !== false` 的 AI 创作便签，最多取 20 条、每条 ≤600 字 | `[]` |
| `.nbook/writing/notes-private.json` | JSON | **物理隔绝，0 读取、0 出站** | — |

### 3. 发给模型的是什么（精确拼装，见 `prompt-compiler.ts:148-445`）
- **写手（Writer，通用模型档 `renderTarget: "general"`）**：
  - **System 提示词**：角色定位 + `## 叙事立场`（`stance`）+ `## 叙事维度与手法`（`axes`）+ `## 忌讳红线与替代写法`（`taboos`）+ `## 语感范文`（`excerpts`，若总长超上下文窗口 65% 会被优先整块裁掉，`prompt-compiler.ts:210-217`）。
  - **User 提示词**：
    1. **Zone 1（缓存稳定区）**：7 槽位控制头 `[MODE:EXPAND] [GENRE:...] [STYLE:tag1+tag2] [PACE:MEDIUM] [DIALOGUE:BALANCED] [HUMOR:0] [ADHERENCE:BALANCED]`（`formatControlHeader`，`prompt-compiler.ts:63-73`；`style` 严限 1–2 个互容标签，互斥对 `MINIMALIST+ORNATE / COLD_HARD+COZY_HEALING / SOLEMN+LIGHTHEARTED` 直接报错拒绝）+ `## 作品基调摘要`（`charterSummary`）+ 剧情简报（`pipelineBriefText`）+ 承重墙不变量。
    2. **Zone 2（易变区）**：`## 本章临时切风增量`（`scenePatch`）+ `## 作者创作便签`（`aiNotes`）+ 条件幽默条款（**仅当 `mode === "EXPAND"` 且 `humor >= 2` 或含轻快标签时注入**，严肃章 0 注入）+ 已有正文/上一稿/作者本次 `instruction`。
    3. **Zone 3（行动指令）**：目标字数、续写/改版指令、章末落点 `endingAnchor`。
- **写手（Cadenza / LoRA 档 `renderTarget: "cadenza_lora"`）**：极简系统词 + 最多 3 句 `microSentences` 语感锚句，零长范文。
- **文风审稿尺（`compileStyleRulerPrompt`，`prompt-compiler.ts:375-398`）**：只收 `[MODE:DETECT_AI]` 头 + 截断至 220 字的 `stance` + `taboos` + 同步的 `scenePatch` 豁免条款；**故意剥离长范文 `excerpts` 与幽默条款**。
- **局部修补（`compileTuneWindowPrompt`，`prompt-compiler.ts:401-445`）**：强制 `[MODE:REWRITE] [ADHERENCE:STRICT]`，带 240 字 `stance` + `scenePatch` + 禁用词，零幽默、零长范文。
- **注意**：`nbook.inline-ai`（选区改写/续写，`inline-ai/backend/prompt.ts`）**目前完全不读 `.nbook/writing/` 文风档案**！行内改稿和整章起草各自用不同的文风上下文，后期如不统一，行内改出来的段落口吻可能与整章文风漂移。
