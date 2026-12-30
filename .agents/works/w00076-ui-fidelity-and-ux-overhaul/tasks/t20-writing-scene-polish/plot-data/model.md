# 《星瑕》真实剧情数据模型与界面取数说明

> 数据来源：用真实引擎 `writeCanonSample({plot: true, story: true, tags: true, modules: true})` 从 `packages/nb-canon/src/sample/xingxia-prototype.json` 与 `packages/neuro-book/src/server/dev/xingxia*.ts` 生成后，经 `WorldService` + `CanonReadView` + `plugins/plot/core/*` 读取接口导出（详见同目录 [`chapters.json`](chapters.json) 与 [`stats.md`](stats.md)）。全书实际为 **5 章、41 条生效拍**（另 1 条已撤销 `c26`），其中第 1–2 章已写正文，第 3–5 章只有细纲计划。

## 一、先说结论（给设计者）

1. **真正常有的数据**（每章都有料，值得占主面积）：
   - **拍的骨架与因果**：一句话 `text`（41/41）、前因 `causedBy`（29/41，1–3 章 16/22）、反查后果（22/41）、已写/未写状态（1–3 章 14 已写 / 8 细纲）、涉及条目 `involves`（28/41）。
   - **人、变化与秘密**：参与的人 `cast`（1–3 章 15/22）、设定变化 `patches`（1–3 章 11/22，含存款、魔力、样子、态度、知情、目标状态变更）；人物的**目标、关系/态度/称呼、有效知情**在 1–3 章均完整存在（星瑕、星瑾、彗均有数据，含冲突、隐秘、误信、忘记）。
   - **伏笔与读者已知**：6 条伏笔覆盖未埋/已埋/呼应/已回收/放弃/久未提；读者已知随第 1、2 章正文揭示真实推进（第 1 章末知 2 条秘密，第 2 章末再加 1 条怀疑）。
   - **上一章末尾**：第 2、3 章有真实正文尾段（600 / 434 字）。
2. **样例里稀疏或全空的数据**（UI 必须支持缺省隐藏，绝不能画成必填空壳）：
   - **全空（0/41 或 0 条）**：拍的**描述 `description`**、**前因“为什么” `causedBy.note`**、**时间 `when`**、**地点 `where` / `beatScene.place`**、**设想态 `idea`**、**场景条件 `nbook.plot.scene`**、**开端/结尾标记**、**章节写作指示 `InstructionSnapshot`**、**已定决策与约束**（9 条决策全是 `pending`，0 条 `decided` / `constraints`）。
   - **极稀疏**：**所属的场 `inScene`** 仅 2/41（第 1 章 1 场《第 1 章早餐》含 2 拍，其余拍均未归场）、**标签 `labels`** 仅 3/41、**讲述视角 `tellingPerspective`** 仅 3/41、**补叙 `flashback`** 2 拍 / **预叙 `foreshadow`** 3 拍、**同拍多讲** 2 拍（且都在同章内，跨章另讲 0 拍）。
3. **当前界面拿不到的东西（须补接口或接线）**：
   - **写作指示（写法页核心）**：`nbook.plot/instructions` 只有 `put` / `current`，**后端缺少 `get` 接口**，浏览器无法直接读取（只能经 `brief()` 间接拼成纯文本）。**目标字数**目前也只存在前端内存 `WeakMap`，未持久化。
   - **上一章末尾**：`nbook.canon/world` 未暴露 `chapterText`；前端当前只能靠点一次 `brief()` 拿到（且 `chapter-loop.ts` 还把 `previous` 段滤掉了），或另走文件服务读上一章 `.md`。
   - **涉及本章的决策与约束**：后端 `nbook.plot/world.decisionsFor` 已实现但未接到 `PlotAuthorClient`；且它未并入本章秘密知识点，导致挂在秘密上的 `d8`（第 3 章到期）和 `d9` 会漏掉（`composeBrief` 并了才不漏）。
   - **设定变化的前后值（旧值 → 新值）**：原始 `patches` 已在 `beatsStore.snapshot.changes` 里，但 `canon-bridge.ts` 把它压成了 `"星瑕.panel.存款"` 裸串，且 `PlotAuthorClient.canonRead` 未开放 `origins` 方法，前端拿不到旧值→新值与字段显示名。
   - **在场人物的目标、态度与称呼**：`nbook.plot/author` 的 `person` / `goals` 接口**后端与客户端都有**，只是 `useChapterReads`（`chapter-reads.ts`）目前只调了 `ledger`、`beforeWriting`、`secrets`，没去调 `person` / `goals`；同理 `CheatBeat` 只取了第 1 条前因文字，丢了多前因、`why`、后果与补叙标记。

## 二、核心概念关系（一段话）

**章**只排活页夹顺序与正文，本身不拥有剧情；章里按 `order` 排的是一条条**讲述（Telling）**，每条讲述指向一条**拍（StoryChange）**，并可附带视角、分场、揭示与伏笔节点标注（同一拍可讲多次，也可不讲成暗线；写没写、以及该讲述是主序、补叙还是预叙，都由内核根据正文定位与拍的全书先后键 `at` 实时**推出**，不手工勾选）。**场（BeatScene）**是作者把同一世界线上连续的几拍归成的一组，可跨章、也可缺省不归场；**在场的人**由本章各拍的 `cast` 合出。**拍**是故事里的最小事件单元，带着指向更早拍的**前因（causedBy）**（**后果**由全书前因反向**推出**），并携带改变世界的**设定变化（patches）**——**人物**在某一章开头/末尾的状态、目标、对彼此的态度与称呼、以及**知情**，全部由初值叠加上截止该位置的设定变化（再叠加 `presentLearns` 与隐秘目标规则）**推出**；**知识点（秘密）**的“读者已知”由已落到正文的 `reveal` 讲述**推出**；**伏笔**是独立条目，它的阶段、上次提起与久未提由各条讲述上的 `node` 标注**推出**；**决策**挂在条目、地址、拍或章上，是否涉及本章与是否到期由挂点、范围 `scope` 与章序**推出**。

```text
活页夹(卷/章) ──按 order 排──▶ 讲述(Telling: 正文/细纲, 视角, reveal/node 标注) ──推──▶ 写没写 / 补叙 / 读者已知 / 伏笔阶段
                                      │ 指向 (多对一)
                                      ▼
场(BeatScene, 可空) ◀─inScene─ 拍(StoryChange: 一句话, at, cast, causedBy, patches) ──反查──▶ 后果
                                      │ patches + presentLearns
                                      ▼
                          条目世界(人物 / 知识点 / 目标 / 伏笔) ◀──挂点(about)── 决策(Decision)
```

## 三、第 1–3 章真实样例速览（空项均实标“样例没有”）

| 维度 | 第 1 章《好哥哥真难当》（650 字，已写） | 第 2 章《用钱说话》（434 字，已写） | 第 3 章（无标题，0 字，待写） |
|---|---|---|---|
| **故事讲述 / 独立拍** | 13 条讲述 / 11 拍（7 已写 + 4 细纲含前史 `c11` 与旧细纲 `c12`–`c14`；`c34` 讲 3 次含 2 补叙 1 预叙） | 11 条讲述 / 8 拍（7 已写 + 1 旧细纲 `c22`；`c35` 讲 4 次；`c32` 预叙、`c37` 补叙） | 3 条细纲讲述 / 3 拍（`c33` 预叙、`c28`、`c36`；回溯线 `l1` 另有 1 拍 `c39`） |
| **场 / 视角 / 标签** | 1 场《第 1 章早餐》（仅 `c18`、`c34`）；3 拍标视角“星瑕”；标签：日常(2)、秘密(1) | 场/视角/标签：样例均没有 | 场/视角/标签：样例均没有 |
| **描述 / 时间 / 地点 / 前因为什么** | **样例没有** | **样例没有** | **样例没有** |
| **典型设定变化（patches）** | 星瑕.样子→原身、魔力 3200→3110、随身物品+《如何做个好哥哥》；星瑾.态度 note | 星瑕.存款 41800→31800→11800→11500、样子→哥哥；星瑾.知情+误信(`c32`)；目标→受挫(`c37`) | 主线 3 拍无 patches（`l1` 上 `c39` 改星瑾知情为 `knows`） |
| **在场人物（目标 / 态度称呼 / 知情）** | **星瑕、星瑾、彗**（另有彗在 `c21` 仅提及）：星瑕目标 3 条（2 进行 1 达成）、对星瑾称“星瑾”；星瑾目标 1 条（进行，与星瑕冲突）、对星瑕称“哥哥”（态度：还在生气）；星瑾对“做过魔法少女”为 `forgot` | **星瑕、星瑾**：本章末星瑾目标“弄清哥哥那几年去了哪”由 `active` 变为 `blocked`（注：`c32` 因先后键在 `c28` 之后属预叙，星瑾 `misbelieves` 到第 3 章末才生效） | **星瑕、星瑾**：星瑾目标已 `blocked`，本章末对“软禁”为 `misbelieves`（“哥哥那几年不想回家”） |
| **本章伏笔** | 埋下：星瑾不吃煎蛋、彗的五条建议、被划掉的第五条（已放弃） | 埋下+呼应：那张卡；埋下：淡金色的头发；回收：彗的五条建议 | 计划回收：那张卡；计划埋下：彗做的魔偶；**久未提**：星瑾不吃煎蛋（隔 2 章） |
| **涉及决策与约束** | 涉及 `d7`（面板数值未定）+ `d8`（若并秘密）；**已定决策与约束：样例没有** | 同第 1 章（均 `pending`，0 条到期） | `d7`、`d8`（**本章到期**）、`d9`（父母身份，候选 2 项）；已定约束：样例没有 |
| **读者已知（写本章前 → 写完后）** | 前：无 → 后：知“哥哥就是星瑕”“做过魔法少女” | 前：知 2 条 → 后：新增怀疑“那几年哥哥是被软禁” | 前：知 2 条 + 怀疑 1 条 → 后：未落正文故不变（计划明说“父母没有死”） |
| **写作指示 / 上一章末尾** | 写作指示：**样例没有**；上一章末尾：无（第一章） | 写作指示：**样例没有**；上一章末尾：600 字正文尾段 | 写作指示：**样例没有**；上一章末尾：434 字正文尾段 |

## 四、每项数据的读取接口与界面缺口

| 数据项 | 后端 / 核心函数 | 远程接口（RPC） | 界面现状 | 拿不到 / 要补什么 |
|---|---|---|---|---|
| 章内按序讲述、分场、视角、写没写、补叙/预叙、另讲在哪章 | `chapterTellingsView`（`plot/core/beats/read.ts`）、`listTellings`（`nb-canon`） | `nbook.canon/world`：`changes`、`tellings`、`records`、`chapters` | **已拿到**（`beatsStore.snapshot` 与 `BeatState`） | `chapter-cheat.ts` 未读取 `flashback`、`alsoToldIn`、多讲述合并与分场分组 |
| 拍的一句话、描述、前因、确定度、时间、地点、场、标签、参与者 | `StoryChange`、`beatPlace`、`beatLabels`、`beatLook` | 同上 + `canon/world.time` | **已拿到**（`beatsStore.snapshot`） | `CheatBeat` 只投影第 1 条前因文字，丢了 `causedBy.note`、多前因、后果、`description`、`cast` 完整角色（`mentioned`/`as`） |
| 拍的后果 | `lineChainIndex(view).effectsByBeat` | 无需新 RPC（前端反查 `snapshot.changes`） | 可算未接 | 在前端 `chapter-cheat.ts` 从 `snapshot.changes` 建反查表即可 |
| 拍的设定变化（旧值 → 新值 + 字段显示名） | `view.origins` + `view.fields`（参考 `core/brief/parts.ts` 的 `planItems`） | `nbook.canon/world.origins`、`components` | **拿不全** | `canon-bridge.ts` 把 patches 压成裸路径串；`PlotAuthorClient.canonRead` 缺 `origins`；需开放 `origins` 或在后端给单章拍变化摘要 |
| 在场人物的目标、对彼此态度与称呼 | `personGoals`、`attitudesOf`、`authorGoals`（`plot/core/author/goals.ts`） | `nbook.plot/author`：`person`、`goals` | **接口有，界面没调** | `useChapterReads` 未调用 `client.call("person", ...)`（注意 `goals` 只含主要角色，非主要角色要走 `person`） |
| 在场人物知情 & 读者已知 | `personKnowing`、`secretsTable`、`readerKnowing` | `nbook.plot/author`：`secrets`、`person`；`plot/world.reader` | **基本拿到** | `secrets` 只含保密/绝密档；要区分“写本章前（上一章末）”与“本章末”的读者已知，需按上一章末再读一次或由 `secrets` 的 `reader.knows/suspects.chapter` 推导 |
| 伏笔节点与阶段 | `authorLedger`（`plot/core/author/ledger.ts`） | `nbook.plot/author.ledger` | **已拿到** | `useChapterReads` 已调，但 `chapterForeshadows` 丢了 `stage` 与“全部节点轨迹”，直接从 `ledger` 行取出即可 |
| 涉及本章的决策与约束 | `involvedDecisions`（`core/decisions.ts`）、`beforeWriting` | `nbook.plot/world`：`decisionsFor`、`beforeWriting`；`plot/author.decisions` | **拿不全** | `PlotAuthorClient` 未接 `decisionsFor`；且后端 `decisionsFor` 未把本章涉及的秘密知识点传给 `involvedDecisions`，会漏掉 `d8`/`d9`（须补 `extraEntries`） |
| **写作指示（写法页）** | `PlotStore` 表 `plot-instruction`（`InstructionSnapshot`） | `nbook.plot/instructions`（目前仅 `put`/`current`） | **拿不到** | **后端必须新增 `nbook.plot/instructions.get({chapter})`**，并接到 `PlotAuthorClient`；若要持久化“目标字数”，需扩展快照或章元数据 |
| **上一章末尾正文** | `previousTailOf(view, ch, 600)`（`core/brief/index.ts`） | 仅间接包在 `nbook.plot/world.brief` | **不能直接拿** | `canon/world` 无 `chapterText`；需在 `plot/author` 或 `plot/beats` 补轻量的上一章末尾读取，或让前端经 `nbook.files/project` 读上一章 `.md` 截尾 |
