# 调研：中文网文作者实际怎么写细纲、怎么想一章的作用

> 资料：晋江连载作者帖（2016–2024）、阅文作家专区、番茄官方公告、墨咕官网、GitHub 开源 AI 网文项目、NovelCrafter / Sudowrite / Plottr / Scrivener 官方文档。未查到项均直说，不编造。

## 结论先行

1. **手写与 AI 细纲本质不同**：手写细纲是“滚动备忘”（只细到眼前 5–10 章，单章一句话到 300–500 字，只钉事件、留白对白）；AI 细纲是“施工约束”（单章 200–1000+ 字，拆 3–6 个场景卡并写死出场范围与“这章不能说破”）。
2. **章节作用偏节奏/情绪词且多为复合**：网文常用**铺垫/蓄势、过渡、爽点、高潮、期待感、钩子**；好章常同时承担 2–3 种作用，单一作用反易被判拖沓；**钩子**是每章结尾标配，不是独立章型。
3. **主流工具里 Beat 与细纲多非同一份，且改正文后均不自动同步**：NovelCrafter、Sudowrite 都拆成“大纲摘要”与“写作拍/场景块”，改正文后需手改或 AI 覆盖重摘；Plottr 单向导出；番茄/起点/墨咕未查到独立 Beat 或自动同步机制。
4. **对照 `chapter-model.md`**：钩子单列、读者变化优先、文档式行内输入站得住；**“细纲与拍只存一份”“1 主 + 至多 1 次作用及 6 个分类词”“手写写完想自动认拍”**三处有偏差，建议改。

---

## 1. 细纲长什么样：手写 vs 用 AI

- **手写**：字数跨度大——极简 1–3 行，标准 100–300 字，防卡文派 300–500 字（[晋江 #612198](https://bbs.jjwxc.net/showmsg.php?board=17&boardpagemsg=922&id=612198)、[#841831](https://bbs.jjwxc.net/showmsg.php?board=17&boardpagemsg=42319&id=841831)）；格式多为纯文本或列表，强调“前详后略”滚动只写近期 5–10 章，写太细会“丧失新鲜感”甚至弃坑（[阅文创作学堂](https://write.qq.com/portal/content/21468363608648201?feedType=1&lcid=)、[晋江 #418300](https://bbs.jjwxc.net/showmsg.php?board=17&boardpagemsg=54057&id=418300)、[#1443731](https://bbs.jjwxc.net/showmsg.php?board=17&boardpagemsg=28595&id=1443731)），且开写后极常拆章、并章（[晋江 #481514](https://bbs.jjwxc.net/showmsg.php?board=17&boardpagemsg=58137&id=481514)）。*注：男频白金大神原始逐章细纲属保密资产，公开渠道未查到一手全文。*
- **用 AI**：单章 200–1000+ 字、强字段化并拆 3–6 个场景卡，把模糊节点改成“谁在哪做什么、有何变化”，并加“严禁抢跑/这章不能说破”等负约束，否则模型易提前写掉后续高潮或漂移（[Sudowrite Blog](https://sudowrite.com/blog/your-outline-sucks-heres-how-to-use-sudowrite-beats-to-fix-it/)、[ai-novel-writer](https://github.com/KKKenChow/ai-novel-writer/blob/main/workflow/novel_workflow.py)、[oh-story](https://github.com/zenstory-ai/oh-story-claudecode/blob/main/skills/story-long-write/references/flow-outline.md)）。

**手写真实例子（AI 普及前连载作者原帖）**：
1. **章名骨架 + 百字流水**（[晋江 #58777](https://bbs.jjwxc.net/showmsg.php?board=18&id=58777)）：先列章名“1、不是联谊的联谊 / 2、酒后乱性”，开写前拉成百字“第一章：写攻受怎么相识……辩论赛……同一帮会……约饭局”；实写后原 1、2 章间多拆两章。
2. **极简两句 vs 先事件不写对白**（[晋江 #492269](https://bbs.jjwxc.net/showmsg.php?board=17&boardpagemsg=57788&id=492269)）：1 楼“第一章：男女主相遇，发生矛盾，大打出手”；3 楼“男主对女主表示……他受够女主了。等码字的时候，再想男主具体会怎么说话”。
3. **一句话 / 百字 3–5 点 / 500 字防卡文**（[晋江 #841831](https://bbs.jjwxc.net/showmsg.php?board=17&boardpagemsg=42319&id=841831)、[#612198](https://bbs.jjwxc.net/showmsg.php?board=17&boardpagemsg=922&id=612198)）：#841831“一句话或一百字以上塞 3-5 个剧情点”；#612198“500 字能保证想卡文都卡不住，细纲要根据正文发展经常微调”。

**用 AI 真实例子（GitHub 开源实战项目）**：
1. **爽点标签 + 密集动作数值**（43 万字连载 [xindoo/ai-novel-lab](https://github.com/xindoo/ai-novel-lab/blob/main/%E7%AB%A0%E8%8A%82%E5%A4%A7%E7%BA%B2.md)）：标“爽点：技术碾压+反客为主”，下接 200 字硬事件“张伟刁难‘手写红黑树’……5分钟完成……性能提升30%”。
2. **多字段 + 禁说破 + 逐拍编号**（[oh-story 样例](https://github.com/zenstory-ai/oh-story-claudecode/blob/main/demo/%E9%95%BF%E7%AF%87/%E8%AE%A9%E4%BD%A0%E7%AE%A1%E8%B4%A6%E5%8F%B7%EF%BC%8C%E4%BD%A0%E9%AB%98%E7%87%83%E6%B7%B7%E5%89%AA%E7%82%B8%E5%85%A8%E7%BD%91/%E5%A4%A7%E7%BA%B2/%E7%BB%86%E7%BA%B2_%E7%AC%AC001%E7%AB%A0.md)）：单章含字数目标（2226 字）、“这章不能说破：100万粉丝任务的完成结果……本章只立任务”、章首/尾钩子、7 条事件及逐拍标签（`【起因·铺垫】`）。
3. **3–6 张结构化场景卡**（[ai-novel-writer](https://github.com/KKKenChow/ai-novel-writer/blob/main/workflow/novel_workflow.py)）：仅截本章 1 行大纲，强制生成含“地点与出场人物 / 核心冲突 / 情绪走向 / 结尾钩子”的场景卡，并跑角色时间锁防偷跑。

---

## 2. 作者怎么说“这一章的作用”

- **常用词**：偏情绪与商业追读——**爽点**（[阅文爽点课](https://write.qq.com/portal/content/5370482804614801?feedType=1&lcid=)）、**期待感 / 期待错位 / 目标流**（乌贼阅文课，[阅文列表](https://write.qq.com/portal/article?page=42&content=%E6%B8%B8%E6%88%8F)）、**拉扯情绪 / 悬念 / 吊点钩子**（[阅文专栏](https://write.qq.com/portal/columnlist?columeid=97748294901484844)）、**铺垫 / 过渡 / 踩点 / 立人设 / 伏笔**（[晋江 #2263114](https://bbs.jjwxc.net/showmsg.php?board=17&boardpagemsg=2823&id=2263114)、[阅文问答](https://write.qq.com/ask/qamenvx)）、**松章 vs 重戏**（[oh-story](https://github.com/zenstory-ai/oh-story-claudecode/blob/main/skills/story-long-write/references/flow-outline.md)）。“纯交代设定”是编辑大忌：“读者并不是为了看说明文而来”（[阅文创作学堂](https://write.qq.com/portal/content/21468363608648201?feedType=1&lcid=)）。
- **一个还是几个**：**通常是 2–3 个复合作用**。“某个八百字段落作用仅仅只有一个……往往就拖沓了；不拖沓的都是一边展人设一边给信息，一边走感情线一边铺垫后文”（[晋江 #2263114](https://bbs.jjwxc.net/showmsg.php?board=17&boardpagemsg=2823&id=2263114)）。
- **用来干什么**：排废段防水字数（[阅文问答](https://write.qq.com/ask/qamenvx)）、控连载节奏防连着平淡掉追读、给 AI 分阶段控节奏。

---

## 3. 软件里的 Beat 与细纲、同步方式与吐槽

| 软件 | Beat 与细纲关系 | 改正文后怎么跟 | 用户最常抱怨 |
| --- | --- | --- | --- |
| **NovelCrafter** | **分开**：Plan 的 Scene Summary（~80 词，喂 `storysofar`）≠ 编辑器 `/` 的 Scene Beats（[Outline](https://www.novelcrafter.com/help/docs/plan/the-outline-view)、[Beat](https://www.novelcrafter.com/help/faq/write/scene-beat-vs-continue-writing)） | 不自动同步；手改或 AI `Summarize Scene`（官文警告**覆盖原摘要**，[FAQ](https://www.novelcrafter.com/help/faq/plan/update-scene-summaries)） | 长篇逐拍太累；批量导 beat 麻烦；不手动更 Summary/Codex 就漂移（*Reddit 直抓 403，据检索摘要*：[1fg1hkv](https://www.reddit.com/r/WritingWithAI/comments/1fg1hkv/does_novelcrafter_take_into_account_whats_written/)、[1c22d6c](https://www.reddit.com/r/WritingWithAI/comments/1c22d6c/is_there_a_way_to_import_scene_beats_into/)） |
| **Sudowrite** | **分开**：Story Bible Outline ≠ Draft 的 **Scenes**（2025 年取代旧 Beats，[Blog](https://sudowrite.com/blog/your-outline-sucks-heres-how-to-use-sudowrite-beats-to-fix-it/)、[Docs](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/outline/3owKyHXUm1bCdp41b2Npjk)） | 不自动回写；手动点 **Update** 更章摘；衔接靠 Continuity 读前 25 章（[Docs](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/chapter-continuity/4KL8gFeLZQ6GSBjDWtSbV6)） | 大纲写细干扰、写粗漂移/无视 Story Bible；整章生成抢跑收尾；积分不透明（*同上摘要*：[1hh77qu](https://www.reddit.com/r/WritingWithAI/comments/1hh77qu/can_someone_help_me_with_sudowrite_ive_imported/)、[14oqkg7](https://www.reddit.com/r/WritingWithAI/comments/14oqkg7/first_attempt_with_sudowrite_story_engine/)） |
| **Plottr** | **无正文编辑器**；Timeline 上 Scene Cards 可套 Beat 模板（[Cards](https://docs.plottr.com/article/57-timeline-scene-cards)、[Templates](https://docs.plottr.com/article/60-timeline-scene-templates)） | **不同步**；导 Scrivener 单向，FAQ 明说不支持同步（[Export FAQ](https://docs.plottr.com/article/66-exporting)） | 进 Scrivener 改稿后 Plottr 立刻过时，像“记两套账”，大修弃用（*摘要*：[1pib4y3](https://www.reddit.com/r/scrivener/comments/1pib4y3/is_anyone_running_scrivener_and_plottr/)） |
| **Scrivener** | **无独立 Beat**；Binder/Corkboard/Outliner 共享同一份 Synopsis（[Blog](https://www.literatureandlatte.com/blog/integrating-scriveners-binder-corkboard-and-outliner)） | 不自动同步；手改或分屏+Snapshot（*摘要*：[1h2a7pa](https://www.reddit.com/r/scrivener/comments/1h2a7pa/sidebyside_outline_and_prose_view/)） | 大改稿后 Synopsis 靠人肉维护易脱节；跨端需手动同步 |
| **番茄 / 起点助手 / 墨咕（原墨者）** | **均未查到独立 Beat**；番茄有作品大纲+AI 开书/大纲（[公告](https://fanqienovel.com/writer/zone/article/7327136545129906238)）；起点/墨咕主打云同步、快照/版本、纠错/违规词（[阅文](https://www.yuewen.com/app/?type=appzj)、[墨咕](https://www.mogugu.co/)） | **均未查到“改正文自动同步细纲”功能** | 大纲偏纯文本、分屏与调序笨重；云同步冲突/丢稿焦虑；AI 同质化与限流担忧（[smzdm](https://post.m.smzdm.com/p/a95gz67p/)、[woshipm](https://www.woshipm.com/ai/6277725.html)、[36kr](https://m.36kr.com/p/2629986980072712)） |

---

## 4. 对照 `chapter-model.md`：站得住 vs 该改的

- **站得住**：① 钩子单列到结尾，不混进整章类型；② “读完这一章，读者应该……”（读者变化）比静态标签更能对齐思路；③ 行内文档式打字、拒绝填表卡片，以及手写/AI 两种详略与“防乱编/禁泄密”差异；④ 零散想法归手记。
- **不对 / 建议改**：
  1. **“细纲就是按顺序写下来的拍，不另存一份”风险大**（第 3 节）：混淆了**写前计划**（可极简到整章一句，且写中常脱纲/拆章）与**写后事实摘要**（给后续 AI/查漏用）。强合一份会导致自动识别覆盖原计划（NovelCrafter 专发警告）或拆章后失真。**改法**：允许整章一句话不强拆拍；把“写后摘要/核对”作为独立只读视图或确认后同步，不静默覆盖；补“未写完的拍顺移下一章”的拆章能力。
  2. **“每章 1 主 + 至多 1 次作用”与 6 个分类词不贴网文**（第 2 节）：好章普遍复合 2–3 种作用；且“对话交锋”“交代设定”是写作手法/反面教材，不是章节作用。**改法**：以“读者变化/本章推进”为主文案；标签改用网文节奏词（**铺垫、过渡、爽点、高潮、收尾/结算**，支持多选，或简化为**松/蓄/爆**），删掉“交代设定”“对话交锋”。
  3. **“纯手写写完想让系统自动认出写了哪些拍”缺依据**（第 4 节）：手写作者写完基本不回头维护拍表，真正痛点是**防吃书查前文**；强需求写后反推摘要的是 **AI 续写上下文**。**改法**：把“写后自动摘要/提取”定位为防吃书与 AI 记忆同步，不假设手写作者要补拍清单。
