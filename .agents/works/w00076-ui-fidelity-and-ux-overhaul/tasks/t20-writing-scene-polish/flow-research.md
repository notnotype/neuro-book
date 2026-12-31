# 写作整条流程现状与别家做法调研

> 调查范围：最新真机代码 `w76-writing-scene-preview`（只读）、`w00076/t20` 已有定稿与反馈、相关规范与提案、旧版 `inline.editor` 记录，以及五家外部产品的官方文档。不改仓库，不设计第 5 步写正文管线本身。

## 先说结论

1. **六步流程目前“头尾有零件，中间两处大断层”**：第 1 步（建章）做好了；第 2、3 步（写整块粗纲 → 点一下整理成细纲）真机里**还没有**（只有 r13 设计稿）；第 4 步（改细纲）停在旧式弹窗表单；第 5 步（写正文）代码已写初版但藏在标题“更多”菜单里，没接进写作流；第 6 步（校对）只做到**单处选中改写**，做不到“一口气圈几处一起交给 AI 改”。最痛的两处断层在 **3→4（粗纲改后再整理会串位、原话与条目谁算数）** 和 **5→6（整章落盘后直接变死水、没有接续校对与多处圈改）**。
2. **正文里现在挤了 6 套 AI 改字入口，必须合并收敛**：建议收成**两套改字 + 一套找问题**——整章/按拍成章以后全归写正文管线（留空位）；局部改稿统一合成一套**「行内编辑器」**（选中改写、单条/多条批注改写、多处圈选一起改共用同一套草稿审阅与一步撤回，预设统一只填字）；章节体检只找毛病，把实锤引文直接喂给“圈出来”清单；写作助手只管聊大纲、改设定和跨章大改。
3. **校对想“一次圈几处、一起改、逐处收”，底子已经有了大半**：批注系统（`comments.ts`）天生支持多处圈选、带意见、落盘和“标为已处理”；中文句级对照引擎（`draft-hunks.ts`）也能逐处勾收；旧版 `inline.editor` 验证过把多个选区芯片塞进底部输入栏一次发给短上下文 Agent。现在缺的是把“多处圈选/多条批注 → 一次发给行内编辑器 → 回到正文逐处收拒”串起来，以及修掉“改一个字整份体检就消失”的坑。
4. **别家怎么抄**：网文工具（Sudowrite、NovelCrafter）在官方文档里都**没查到**“一次圈多处不连续正文再一起改”；文档工具（Google Docs、Word）强在页边卡片和“收完自动跳下一处”；真正跑通“圈几处 → 一起改 → 逐处收/拒 → 不行整轮退”的是 **Cursor**，但代码按行红绿堆叠不能照搬到中文小说，必须改成中文词句级原位对照 + 先草稿后落盘。
5. **打字机动画别让正文乱跳**：整段重写/续写用**前端匀帧节拍器 + 锁死最小高度/浮层承载**演平滑流式出字；零星改几个词**不要整段重打**，而是原地只把被换的词淡出划掉、新词短促展开（总时长封顶 ~1.5 秒）；任意点击/空格一键播完，系统开“减少动态”直接静默到位。

---

## 一、六步写作流程现状表

> 状态口径：`做好了` = 真机可用；`半成品` = 有代码但与流程/规范未接通；`只有定稿/规范` = 无真机实现；`没有` = 空白。详细文件与行号见**附录 A**。

| 步骤 | 作者在哪里做 | 真机做到哪 | 上一步怎么带到下一步 | 断在哪里（痛点） |
|---|---|---|---|---|
| **1. 开作品、新建章** | 书架打开作品；左侧目录或欢迎页点“新建章” | **做好了**（`use-outline-edit.ts:209`、`WelcomePage.vue:87`） | 建完自动打开空白章；右栏“本章剧情”随 `activeDocument` 自动跟章（`ChapterCheatView.vue:76`） | 新建章若没开右栏，大片空白让作者发慌；真机里“写作提醒”(`ChapterVellum`) 还没从右缘删干净（待与 r13 合并） |
| **2. 右栏写粗纲** | 右栏“本章剧情”的「草稿」卡，一整块直接打字 | **只有定稿**（`chapter-plot-r13/a`；真机还是旧版表单式“记一拍” `ChapterCheatView.vue:280`） | 跟着当前章走；本地人名高亮复用正文规则（规划中） | 后端**没有**存“整块粗纲原话”的记录，只存单条拍；`instructions.ts` 也缺读接口 |
| **3. 点一下整理成细纲** | 「草稿」卡点「整理」，模型把一块字拆成条带人物/因果/伏笔 | **只有定稿与审查**（无后端协议与模型接口；`plot/shared/model.ts` 只是一问一答） | 粗纲原话 + 已有条目及出处 + 本章人物/伏笔/前两章 → 结构化条目 | **3→4 大断层（见下）**：缺真实流式进度；缺“出处映射”防串位；缺存前数值变动预览 |
| **4. 作者改细纲** | 「条目」卡直接点字改、增删排序、答问号，或回草稿改字局部重整理 | **部分做好了**（旧式弹窗改拍 `StoryBeatNetEdit` 有，直接改字与双卡联动没有） | 存进剧情写入 `nb-canon`，`inlineChapterSource`（`inline-chapter.ts:62`）实时把拍/知情/伏笔喂给编辑器与管线 | 改拍仍要弹大表单（违背已定原则）；草稿原话与已存拍谁算数、删原话不悄悄删拍的规则未落地 |
| **5. 细纲+上下文写正文（留空位）** | 现藏在标题“更多”→「写这一章」弹窗，写完在独立运行视图点「采用」 | **半成品**（`nbook.writing` 已启用，但规范仍标 `planned`，且未接上写作流入口） | **4→5 怎么接**：细纲定好后应直接把「拍 + 不能说破 + `pipelineBrief`」递给写正文管线，不再让作者另填弹窗（现 `StartDraftDialog.vue:39` 已能预填未写拍） | **5→6 大断层（见下）**：入口藏太深；采纳后整章覆盖落盘直接变“死水”，无校对衔接；写完后细纲里的拍也没挂回正文段落 |
| **6. 校对：圈出来用行内编辑器改** | 通读稿纸，把不好的地方圈出来，交给行内编辑器改完逐处收 | **只做了单处改写**（选区浮卡 `MarkdownInlineAi.vue` + 单条批注改写；**没有**多处圈改、底部短会话行内 Agent、打字机动画） | 选中一段或点单条批注 → 浮卡生成 → 按句勾收 → 采纳进正文一步 `Ctrl+Z` | **不能一口气圈几处一起改**；改写对照挤在最高 230px 的浮卡里；体检结果不能点跳正文或转改写；真机前 4 条预设仍是点了直接发车（需改成只填字） |

### 重点看两处关键交接

- **3 → 4 交接（粗纲整理成细纲 → 作者继续改）**：粗纲是一整块自然语言，AI 拆成多条后，作者会做两件事——直接改某条细纲的字，或者回粗纲插一句/删一句再点「整理」。如果按“第几行对应第几拍”，插一句话就会让后面所有拍全部串位、挂错因果和伏笔。交接必须立三条规矩：① 每条细纲记着它来自粗纲哪几个字，再整理时把**已有拍号 + 现状 + 出处**一起交给 AI，只增改不动旧身份；② 粗纲删了某句话时，已存拍先保留并问作者收不收，不悄悄删；③ 整理结果先当草稿，涉及人物存款/关系等设定数值改动，存进剧情前先列出来让作者勾选。
- **5 → 6 交接（写正文管线出稿 → 作者进校对）**：这次不设计写正文管线内部，但接口要留干净。**进第 5 步前**：管线只读系统拼好的“细纲拍列表 + 本章不能说破 + 剧情简报”（不要再把“章节作用”塞进写手提示词，文风实验室已证实冲突）。**出第 5 步后**：正文落回稿纸时，不能只静默替换全文了事——至少要留三个接点：① 保留退路（纸顶整轮撤回 + 版本历史）；② 若管线审修阶段自带了“没修完的硬伤/拿不准的句子”，直接以正文标记/批注落到稿纸上，作者一进来就能看到“哪里可能要改”；③ 顺手把这一章写好的正文交给行内校对态，让作者边读边把不满意的地方圈出来。

---

## 二、正文里 6 套“AI 改字”入口盘点与合并建议

| 入口 | 改草稿还是直接落盘 | 怎么退 | 互相撞上会怎样 |
|---|---|---|---|
| **1. 选中改写框**（选区菜单 / `Ctrl+J` 有选区） | **先改草稿**（内存 `inline-draft.ts`，采纳才写编辑器并自动保存） | 采纳前 Esc 零痕；采纳后 8 秒撤回条或 `Ctrl+Z` 一步退 | 和 2、3 共用单例，开新的直接清掉旧草稿；**撞上 5 或 6 改了磁盘且动到选区，草稿立刻无声作废消失** |
| **2. Ctrl+J 续写 / 文末带子 / `/` 起稿** | 同上（`inline-draft.ts` 的 `insert` 模式） | 同上 | 同上；同时和规范里规划的 6（写正文管线）抢空章/文末/斜杠入口 |
| **3. 按批注改写**（批注卡魔棒按钮） | 同上（本质是把单条批注意见填进 1，不自动发） | 同上；原批注保留由作者手删/标已处理 | 同上；只能一条一条发，草稿开着时批注浮层被锁死（`MarkdownMenus.vue:420`） |
| **4. 章节体检**（`ChapterCheck.vue`） | **只查不改**（产 `CheckFinding[]`，不动正文） | 无需退 | **致命痛点**：只要 1/2/3/5/6 任意一套改了一个字并保存，整份体检立刻标 `stale` 隐藏所有结果，改第一处后面全看不见 |
| **5. 写作助手改稿**（星璃工具写文件） | **直接落盘**（写磁盘 + 记入 `nbook.history`），编辑器无历史重载 | 纸顶「助手改过 · 撤回这一轮」（按行三方合并）或版本历史；**不能 `Ctrl+Z`** | 撞上作者未保存输入且在同一段/相邻段时弹磁盘冲突；撞上 1/2/3 直接废掉草稿；撞上 6 会顶掉纸顶撤回按钮（只认最新一轮） |
| **6. 将来的写正文管线**（`nbook.writing`） | **先出独立候选快照**（存 `runs.sqlite`），点采用走 `server_file_commit` 整章覆盖落盘 | 采用前随便丢；采用后走纸顶「助手改过 · 撤回这一轮」（`revert.ts:84` 已认领）或版本历史 | 跑的期间正文被作者或 5 改了，采用时弹“正文已变是否替换”，确认会整章盖掉中间改动（版本历史可找回） |

**合并建议（从 6 套收成 3 件事）**：
- **合成一套「行内编辑器」（吞掉 1 + 3 + 局部 2）**：选中改写、单条/多条批注改写、多处圈选一起改，以及光标处顺手补一句，全归同一套行内编辑与草稿审阅底座；统一“先草稿、逐处收拒、一步 `Ctrl+Z`”（不再像旧版 `inline.editor` 那样跳过审阅直接写磁盘），预设点了统一只填字。
- **把大段/按拍起稿留给将来的 6（写正文管线）**：砍掉开发者不喜欢的文末“继续写 Ctrl+J”按钮，按拍成章以后全部归 6，不和行内编辑器叠两套起稿。
- **把 4（章节体检）降成“发现问题源”，喂给行内编辑器**：不另做改稿入口，把带实锤引文的体检发现直接变成可点击跳转、可一键“加入待改/转批注”的圈选来源；修完一处只把那一条划掉，不把其余未改段的发现整页蒸发。
- **5（写作助手）退守全局**：只负责聊大纲、改设定、跨章大改，不和行内编辑器抢校对一章的活。

---

## 三、校对：批注与体检能直接复用什么？能不能一次圈几处？

- **结论：v2 真机现在完全不能“一次圈好几处一起交给 AI”**。`inline-draft.ts` 只能钉住一个连续选区；批注只能单条点「按批注改写」；章节体检的发现甚至点不动。
- **但批注的底层几乎现成能用**（`nb-markdown/src/editor/comments.ts`）：
  - 已经支持行内跨段批注、整块批注、重叠批注、`body`（修改要求）、`quote`（原文摘录）、`segments`（精准位置）和 `done`（标为已处理，文件留底、正文隐藏）；`listComments(doc)` 0.1ms 就能按正文顺序列出全章所有未处理批注。
  - 而且批注会随 Markdown 保存，作者校对到一半合上电脑，明天回来圈过的几处还在。
- **章节体检能直接拿来“自动帮你圈”**（`plot/core/checks/run.ts`）：
  - 每条 `CheckFinding` 的 `quotes[]` 已经由纯代码核对过原文（模型乱编的引文已被过滤），只要补上“在编辑器里按引文定位高亮 + 一键转批注或加入待改清单”，就能把写穿帮、早泄底、违背约束自动圈到正文里。
- **旧版已经探过“多处圈选一起发”的路**（`55-inline-editor-agent/README.md`）：
  - 选中一段点“加入 AI 引用”往底部输入框塞一枚 `[[章节#L12-L18]]` 芯片，连圈两三处再写一句总指令一次发给短上下文的 `inline.editor` Agent（还能跨两处做“承接”）。
- **推测/建议（供后续设计参考）**：把“批注”和“行内待改清单”打通——**随手圈一处写意见 = 加批注，或者不写单独意见直接“加入待改”**；底部行内编辑器能一键拉取“当前勾选的 N 处圈选 / 未处理批注”连同正文一起交给 AI，AI 返回多处补丁后回到正文**逐处对照、逐处收拒**，收下的批注自动标 `done`。

---

## 四、别家怎么做“圈几处、一起改、逐处收”

> 全部核对官方文档；查不到多选区批量改的均如实标“没查到”。详细出处见**附录 B**。

| 产品与官方文档 | 怎么做 | 好在哪 | 放到写小说里哪不合适 |
|---|---|---|---|
| **Sudowrite**<br>[Quick Edit](https://docs.sudowrite.com/using-sudowrite/quick-edit) / [Rewrite](https://docs.sudowrite.com/using-sudowrite/rewrite) | **单选区**：Quick Edit（`Ctrl/⌘+K`，≤1000 词）正文原地划删除线对照，支持收/拒/再调；Rewrite（≤6000 词）在右侧出多张候选卡。**没查到**一次圈多处不连续正文一起改。 | Quick Edit 自动带 Story Bible 且原地划线，改单句心流很短。 | 一次只能改一处，校对一整章要反复选中等生成；Rewrite 把稿扔侧栏，眼睛来回跳且不能按句挑着收。 |
| **NovelCrafter**<br>[Text Replacement](https://www.novelcrafter.com/help/docs/write/text-replacement-prompts) / [Write](https://www.novelcrafter.com/help/docs/write) | **单选区**（≥4 词）弹替换菜单，生成后给 Apply / Retry / Discard / Section（另存一块方便拼稿）；多处修改靠 Chat 手动 `+ Context`。**没查到**正文内圈多处一起改并逐处收。 | Section“留作备选拼着用”很懂作者只想要 AI 其中两句的心理。 | 依然是逐处改、无句级 diff 勾选；Chat 要作者自己挑上下文，和我们“系统定上下文”冲突。 |
| **Google Docs**<br>[Suggesting Mode](https://support.google.com/docs/answer/6033474) | 正文原地彩色标记+删除线，右侧页边一一对应挂建议卡，可逐卡点 ✓/✕，也可「审阅建议的修改」先预览成稿再全收/全拒。 | “先看干净预览再决定”和页边卡片列表清晰，适合几十处修改一起过。 | 没有“先圈几处让 AI 统一改”的前半段；长小说满屏红绿删改+侧边长卡会打碎语感判断。 |
| **Microsoft Word**<br>[Track Changes](https://support.microsoft.com/en-us/office/track-changes-in-word-197ba630-0f5f-4a8e-9a77-3712475e806a) | 审阅区可切“所有标记 / 简单标记（页边红线）/ 无标记”；审阅窗格计数跳转，点接受/拒绝**自动跳下一处**，支持全收/全拒。 | 「简单标记」平时不脏稿纸；点完一处自动跳下一处，校对整章节奏极顺。 | 审阅栏和公文气太重；中文小说逐字下划线叠批注很刺眼；同样无 AI 批量生成环节。 |
| **Cursor**<br>[Inline Edit](https://cursor.com/docs/inline-edit) / [Agent Review](https://cursor.com/docs/agent/agent-review) | 单块 `Cmd+K` 原地 diff；多处可多次 `Cmd+K/L` 塞引用进 Agent 一次改完，再用 Review 条快捷键（`Alt+J/K` 跳转、逐块 Keep/Undo 或 Keep All）审阅，支持按轮 Restore Checkpoint。 | **唯一跑通“圈多处→一起改→逐处跳着收→整轮可退”的闭环**，交互最高效。 | 代码按行红绿上下堆叠，放到中文小说（一段是一行）会整段变红变绿看不出改了哪几个词；且默认先写磁盘再审阅，对小说作者太吓人。 |

---

## 五、打字机动画与可复用的现有代码

### 怎么演才好看又不烦人（工程与体验建议，属设计推演）

1. **怎么不让下面的正文乱跳**：
   - **能不动正文流就不动**：若在浮层里边生成边看（像现 `MarkdownAiReview.vue`），正文一行都不会挪。
   - **在正文原地演替换时**：开演前先按**原段落高度锁一个 `min-height`**（只涨不缩，避免删字瞬间下面正文猛往上蹿）；高度真的超了时，用滚屏补偿保持视口上方不动，只让超出部分往下长，且作者一动滚轮就立刻停掉自动跟底。
2. **整段替换 vs 零星改几个字，必须分两种演法**：
   - **整段替换 / 续写**：走**前端平滑打字机节拍器**（把后端一块块来的 chunk 进队列，`requestAnimationFrame` 均匀吐字，落后越多每帧吐得越快，末尾挂柔和光标，新字带 ~80ms 淡入墨迹感）。
   - **零星改几个字（一句话换两三个词）**：**绝不把整段清空重打！**先用 `draft-hunks.ts` 算出具体改了哪几处，未动的字稳稳留在原地；只把原词淡出划删除线，紧挨着把新词像快笔补写一样短促打出来（多处改动按先后错峰掠过，总时长封顶 ≤ 1.5 秒），落定后亮一下极淡底色再淡出（复用 `nb-inline-draft-accepted`）。
3. **嫌慢怎么跳过**：点击正在演的区域、按 `Space` / `Enter`，或点角落一枚轻按钮「跳过动画」，立刻把剩余已到文本一步铺全（不取消这次改稿；按 `Esc` 才停止模型生成）。另外动画队列设**总时长硬上限**（例如审阅入场 ≤ 1.5 秒），长段自动加速追平。
4. **系统开启「减少动态」（`prefers-reduced-motion: reduce`）**：关掉逐字节拍与光标闪烁，按块/整段静默直接显示，采纳高亮闪动归零。

### 现有代码里能直接复用的流式与对照部件（简表，细目见附录 C）

- **后端真流式推送**：`inline-ai/backend/plugin.ts:35-55,79`（`onDelta`、取消信号、短缓存键）。
- **前端按帧合批与跟底**：`markdown/.../inline-ai/session.ts:175-182`（rAF 每帧最多绘一次）；`MarkdownAiReview.vue:100-116,133-152`（手滚松开自动跟底、流式光标、减动态）。
- **中文句级 diff 引擎**：`nb-markdown/src/editor/draft-hunks.ts:1-137`（自动吞掉 ≤2 字碎片、按句合并 hunk，可直接拿来做多处对照和判断“零星改 vs 整段换”）。
- **ProseMirror 无痕草稿与一步撤回**：`nb-markdown/src/editor/inline-draft.ts:1-447`（不进撤销栈、保护原文不被误改、`closeHistory` 单步撤回、采纳淡色闪亮 `markdown.css:638`）——**需扩展**为支持多个不连续范围。
- **增量块级流式渲染**：`nb-markdown/src/display/MarkdownDisplay.vue:47-84` & `renderer.ts:1-60`（头尾未变块复用 DOM + 超过 8ms 自动节流）。
- **注意还没写的两块**：提案里写的整章原地草稿 `chapter-draft.ts` 经核查**仓库里还没有**；能把网络 chunk 拆成丝滑逐字吐出的**前端打字机节拍器**也还没有。

---

## 附录

### 附录 A：六步流程真机代码与规范核查明细

> 路径基址：真机代码在 `/home/notnotype/orca/workspaces/neuro-book/w76-writing-scene-preview/`；定稿与反馈在 `/home/notnotype/CodeRepository/neuro-book/.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t20-writing-scene-polish/`。

1. **第 1 步（开作品、新建章）**
   - 欢迎页建章入口：`packages/neuro-book/src/plugins/projects/web/components/WelcomePage.vue:87`
   - 命令面板建章并打开：`packages/neuro-book/src/plugins/canon/web/commands.ts:56,103`（`nbook.canon.new-chapter`）
   - 左侧目录建章（末尾/卷里/某章后）：`packages/neuro-book/src/plugins/canon/web/components/chapters/use-outline-edit.ts:209-218,472,494`、`ChaptersView.vue:747`
   - 右栏自动跟章：`packages/neuro-book/src/plugins/plot/web/components/beats/ChapterCheatView.vue:76-89`
   - 写作提醒尚未从真机移除：`packages/neuro-book/src/plugins/plot/web/plugin.ts:51-53,838-839`（`CHAPTER_VELLUM_SHEET` 仍与 `CHAPTER_CHEAT_VIEW` 并存）
2. **第 2 步（右栏写粗纲）**
   - 现真机右栏仍是“只读拼接细纲 + 逐条表单记一拍”：`ChapterCheatView.vue:126-135,280-335,468-506`
   - 后端写作指示合同有 `put`/`current`，缺按章读取方法：`packages/neuro-book/src/plugins/plot/shared/instructions.ts:41-46`
   - 已定设计稿：`artifacts/chapter-plot-r13/a/index.html`（双卡：草稿卡 + 条目卡，支持叠着/上下摆/浮起来，另条分支正在进真机）
3. **第 3 步（点一下整理成细纲）**
   - 无现成实现；审查核查记录见 `chapter-plot-review.md` 第 1–2 节（串位、已有拍并入、三份数据归属、流式进度缺失、`plot/shared/model.ts` 为单次 `ask`）
4. **第 4 步（作者改细纲）**
   - 现有拍写入与共用撤销栈：`ChapterCheatView.vue:244-273,338-378`（点编辑弹出 `StoryBeatNetEdit` 浮窗，572–615 行）
   - 细纲向下游供数：`packages/neuro-book/src/plugins/plot/web/beats/inline-chapter.ts:24-93`（`inlineChapterSource` 实时输出 `beats / knowing / foreshadows`）
5. **第 5 步（细纲+上下文写正文，本次留空位）**
   - 已注册启用：`packages/neuro-book/src/manifest.ts:51,59`、`src/server/plugins.ts:112`、`src/web/plugins.ts:98`
   - 浏览器入口（仅标题“更多”菜单与命令面板，未接空章/文末/斜杠）：`packages/neuro-book/src/plugins/writing/web/plugin.ts:51-67`、`StartDraftDialog.vue:39`（已自动预填未写拍）
   - 顶缘胶囊与看稿/采用：`DraftCapsule.vue:63-86`、`DraftArtifact.vue:76-128`、`DraftActions.vue:25-56`
   - 落盘与历史认领：`packages/neuro-book/src/plugins/writing/web/session.ts:174-224`、`writing/backend/pipeline.ts:343-446`、`history/backend/revert.ts:84`（认领 `actor.source === "nbook.writing"`）
   - 规范状态仍为 `planned`：`docs/specs/writing/pipeline.md:4`（输出 1 规划路由空章/文末/斜杠入口，经核查 `plugins/markdown/` 内目前 0 处引用 `nbook.writing`）
   - 与文风实验室冲突项：`chapter-model.md`“求证结果”指出 `plugins/writing/backend/prompt-compiler.ts` 拼入 `BEAT_ROLE` 会导致写手编译器报错，后续接通第 5 步时须移除
6. **第 6 步（校对与行内编辑）**
   - 选区改写浮卡与预设：`MarkdownInlineAi.vue:163-168,195-248`、`MarkdownAiPrompt.vue`、`MarkdownAiReview.vue`、`presets.ts:6-13`（注：`MarkdownInlineAi.vue:166` 中 `completes: false` 的 4 条预设目前仍是点了直接 `session.generate()`，需改为只填字）
   - Ctrl+J / 文末 / 斜杠 / 批注转改写接线：`MarkdownMenus.vue:217-220,264-288,386-515`、`MarkdownCommentCard.vue:199,221`
   - 批注多条数据结构：`packages/nb-markdown/src/editor/comments.ts:33-133`（`CommentInfo`、`listComments`、`done` 已处理标志）
   - 章节体检现状：`packages/neuro-book/src/plugins/plot/web/components/beats/ChapterCheck.vue:115-156`（仅展示 `describe` 与 `blockquote`，无点击事件；`phase === "stale"` 时折叠隐藏）、`plot/core/checks/run.ts:229-352`（`quotesHold` 核验引文）
   - 写作助手直接落盘与纸顶撤回：`packages/neuro-book/src/plugins/agent/backend/resources.ts:232`（经 `files.write`）、`editor/web/documents/store.ts:10-12`（按段合并/磁盘冲突）、`markdown/.../inline-ai/safety.ts:60-127`（纸顶撤回只跟踪最新一组）
   - 草稿作废逻辑：`packages/nb-markdown/src/editor/inline-draft.ts:208-244`（`mapped()` 检测原文被外部无历史事务改到即返回 `EMPTY`）及 `MarkdownControl.vue:606`（切文档 `leave()` 直接 `closeInlineDraft`）
   - 旧版底部行内编辑器参考：`packages/neuro-book-legacy/.agents/tasks/55-inline-editor-agent/README.md`（`NovelPromptBar.vue` + `inline.editor` profile，支持 `references: InlineEditReference[]` 多选区芯片 `[[path#L12-L18]]`，但当时采用直接修改磁盘无逐处审阅）

### 附录 B：别家产品官方来源核对记录

1. **Sudowrite**
   - Quick Edit（`Ctrl/⌘+K`，≤1000 词，原地删除线对比、Accept/Reject/Refine，读取 Story Bible）：`https://docs.sudowrite.com/using-sudowrite/quick-edit`
   - Rewrite（≤6000 词，右侧 History 卡片多变体）：`https://docs.sudowrite.com/using-sudowrite/rewrite`
   - 多选区批量圈改：官方文档中**没查到**该能力。
2. **NovelCrafter**
   - Text Replacement Prompts（高亮 ≥4 词弹出，含 Expand/Rephrase/Shorten 及自定义）：`https://www.novelcrafter.com/help/docs/write/text-replacement-prompts`
   - Write 与 Scene Beats（`/` 菜单写拍，产出提供 Apply / Retry / Discard / Section 拼稿；Chat 用 `+ Context` 手选上下文）：`https://www.novelcrafter.com/help/docs/write`
   - 正文多处不连续圈选批量改写并逐处收：官方文档中**没查到**该能力。
3. **Google Docs**
   - Suggesting Mode（原地变色/删除线 + 右侧建议卡逐处 ✓/✕ +「工具 → 审阅建议的修改」预览成稿及全部接受/拒绝）：`https://support.google.com/docs/answer/6033474`
4. **Microsoft Word**
   - Track Changes & Reviewing Pane（所有标记 / 简单标记 / 无标记切换；审阅窗格列清单计数；点接受/拒绝自动跳下一处；支持全部接受/拒绝）：`https://support.microsoft.com/en-us/office/track-changes-in-word-197ba630-0f5f-4a8e-9a77-3712475e806a`
5. **Cursor**
   - Inline Edit（`Cmd/Ctrl+K` 局部原地 diff，以及把选中代码直接作为引用发进 Agent 输入框）：`https://cursor.com/docs/inline-edit`
   - Agent Review（多处/多文件变更后底部/侧边 Review 浮条，`Alt+J/K` 上下跳 hunk，逐处 Keep/Undo 或整文件 Keep All / Reject All，以及对话轮次 Restore Checkpoint）：`https://cursor.com/docs/agent/agent-review`

### 附录 C：现有代码可复用流式/草稿/动效清单

| 模块（文件与行号） | 已有能力 | 拿来做新版行内编辑器时的改法/缺口 |
|---|---|---|
| `inline-ai/backend/plugin.ts:35-55,79` | 真流式 `onDelta(at, text)`、`AbortSignal`、`cacheRetention: "short"`、按作品分区 `meta.session` | 若升级为支持多选区/短会话的行内 Agent，可复用同样的流式事件框架与缓存键策略 |
| `markdown/.../inline-ai/session.ts:175-182` | `requestAnimationFrame` 合帧，一帧最多刷一次，防高频 chunk 卡顿 | 可直接在它前面插一个“打字机平滑队列”，按字符速率匀帧吐出并支持点击跳过 |
| `nb-markdown/src/editor/inline-draft.ts:1-447` | ProseMirror 纯装饰态草稿、`filterTransaction` 护原文、`closeHistory` 单步撤销、采纳亮色闪动（`markdown.css:638-646`） | **缺口**：当前是单区间 `{from, to}` 且不把新稿画进正文 DOM；校对“圈几处一起改”需扩展为多区间 `DraftRegion[]`，每个区间各自挂 `hunks` 并能跳着逐处收拒 |
| `nb-markdown/src/editor/draft-hunks.ts:1-137` | 基于 `@notnotype/nb-ui/diff` 的中文按句合并 hunk（吞 ≤2 字碎片、40 字/句末切块） | **直接复用**：不仅能算逐处收拒的 hunk，还能按改动占比自动判定走“零星词替换动画”还是“整段打字机动画” |
| `markdown/.../inline-ai/MarkdownAiReview.vue:100-116,133-152,236-305` | 限高滚动盒、自动跟底+手滚松开、流式闪烁光标、`@media (prefers-reduced-motion: reduce)` | 流式光标样式与跟底防抢滚动可直接复用；正文原地展示时需补高度锁定/滚屏锚定 |
| `markdown/.../float/MarkdownFloat.vue:112-160` | `ResizeObserver` 贴选区定位、避开正文行下小字（`clearOfNotes`）、滚动平移不抖 | 若保留单处快捷浮卡或底部条之上的定位提示，直接复用 |
| `nb-markdown/src/display/MarkdownDisplay.vue:47-84` & `renderer.ts:1-60` | 流式 Markdown 按顶层块比对复用 DOM、解析超 8ms 自适应节流、末块插流式光标 | 适合用在底部行内编辑器展开预览或长段流式卡片中 |
| `writing/web/components/DraftArtifact.vue:76-128` & `draft-view.ts:1-58` | 整章 `live` 流式文本展示、段内交织 diff + 折叠未改段 + 留住原句楷体印记 | 适合第 5 步写正文管线大稿对照；局部行内改稿还是 `draft-hunks.ts` 的可勾选 hunk 更顺手 |
| `nb-markdown/src/editor/comments.ts:91-133` | `listComments(doc)` 0.1ms 列全章未处理批注、精确 `segments`、`done` 状态 | **直接复用**为“圈出多处”的持久化数据结构 |
