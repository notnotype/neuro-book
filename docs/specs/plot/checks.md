---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: plot.checks
owners:
  - plot 插件
---

# 剧情：写完以后的检查

## 目标与非目标

一章写完以后，要查出穿帮（不该知道的人说出、做出了这件事）、视角越界、提前泄底、违反写作指示与决策、正文里冒出来的没记录的事。要判断文字的，由程序先圈候选，再让记账 Agent 回答窄问题（引原句）；泄底另开一次不知道真相的“试读”。本能力定义候选怎样圈、各层问什么、预算与优先、试读的材料、答案的校验与保存、结果怎样成为待处理，以及几个账本视图。程序能确定的检查在各自的 Spec 里（[`plot.knowledge`](knowledge.md)、[`plot.foreshadowing`](foreshadowing.md)、[`plot.goals`](goals.md)、[`plot.decisions`](decisions.md)），不在这里。

不承诺：

- 自动改正文。
- 提示词的措辞与用哪个模型：本能力定问题的结构与给模型的材料；措辞是领域提示词，随实现改。
- 检查在写作流程里什么时候跑、谁来跑：随写作流程与 Agent 工具另行定义；本能力给出“对第 N 章跑一次检查”的入口与它的结果。
- 缺省上限的最终数字：本 Spec 给的是缺省值，用样章量过以后再定。

## 术语与参与者

- **窄问题**：只问一件事、要求引原句的问题，由记账 Agent 回答。
- **层**：窄问题按查什么分的几类（输出 2）。
- **试读**：另开一次便宜模型的调用，只给与问题有关的原文、不给真相，问读者会怎么猜（输出 4）。
- **一次检查**：对某条线上的第 N 章跑一遍各层与试读，结果存成一条检查记录（输出 7）。
- **记账 Agent、试读模型**：宿主提供的两个模型调用：给问题与材料，返回结构化的答案。

## 输入与前置条件

- 世界（某个版本）、第 N 章与它讲的线、第 N 章的当前正文与上一章的正文、写作指示快照、写手实际拿到的那份上下文与写手的自陈（[`plot.brief`](brief.md) 输出 11、15）。自陈记录的形状是 `{report: {names, unsure, deviations}, brief: 上下文的文字}`，由写作任务写手写完时交回；写完以后世界已经变了，重拼出来的不是写手当时那份，所以上下文随自陈存。没有自陈的章（作者自己写的）照跑，上下文与自陈都写“没有”，不报 `nbook.plot.check.unreportedInvention`（没有写手）。
- 宿主提供记账 Agent 与试读模型的调用；没有时不能检查（`plot-check-unavailable`）。
- 检查记录存在插件的项目记录里（[`storage.persistence`](../storage/persistence.md)，`scope: project`）。每章当前的写作指示快照与写手的自陈也由宿主经剧情插件的接口存成插件的项目记录（每章各一份，新的替换旧的）；它们变了，插件报告新的诊断数据版本。检查与有效性的判断都读这一份。

本能力登记的诊断（都是版本 1，`label` 用表里的名字；读检查记录算出）：

| 诊断 | 名字 | 级别 | 稳定键 |
|---|---|---|---|
| `nbook.plot.check.possibleSlip` | 可能穿帮 | `pending` | `objects`：[知识点]；`line`；`range`（那一章）；`detail`（段的身份） |
| `nbook.plot.check.earlyReveal` | 提前泄底 | `pending` | `objects`：[知识点]；`range`（那一章） |
| `nbook.plot.check.unrecordedKnowing` | 正文里有人知道却没有记录 | `pending` | `line`；`range`（那一章）；`detail`（原句的 SHA-256） |
| `nbook.plot.check.unreportedInvention` | 写手新编了没说 | `pending` | 同上 |
| `nbook.plot.check.instructionViolated` | 违反写作指示 | `pending` | `range`（那一章）；`detail`（规则项，按段的规则项另带段的身份） |
| `nbook.plot.check.forkSuspected` | 疑似回溯没记 | `pending` | `line`；`range`（那一章）；`detail`（段的身份） |
| `nbook.plot.check.unasked` | 有没问的 | `hint` | `range`（那一章） |
| `nbook.plot.check.noSuspense`、`nbook.plot.check.noReaderQuestion` | 试读缺材料、缺问题 | `hint` | `objects`：[知识点] |
| `nbook.plot.check.badQuote` | 引文对不上 | `hint` | `range`（那一章） |
| `nbook.plot.check.stale` | 检查要重跑 | `hint` | `range`（那一章） |

## 输出与可观察行为

1. **本章涉及的知识点。** 用 [`plot.knowledge`](knowledge.md) 输出 10 里“写完以后的集合”（它包含写之前给简报的那些）；不在集合里的不问，由新事实层兜底。
2. **各层的候选与问法。** 候选由程序圈出，每个候选一个窄问题；每个问题写明要引原句（段与原文），答不出就答“看不出”：
   - 候选的位置是段的故事位置：普通章是第 N 章章末（所以本章里才得知的人不算候选，他得知之前就当真的言行问不到，是取舍），补叙段是声明的安放（与写手上下文同一个口径，[`plot.brief`](brief.md) 输出 14；planned：补叙段是声明的那一拍之前，那一拍读不出时退回本章开头，同 [`plot.brief`](brief.md) 输出 2）。有效知情按段讲的线读。“本章已写变更”按段算：讲述的发生点落在这一段的（包括安放在别处的补叙），加安放在本章、本章没有发生点的（归这条线的每一段）。（planned：第二部分改为“加在本章只有读取位置的讲述（[`canon.model`](../canon/model.md) 输出 43）、没有正文讲述发生点的变更”；“安放在别处的补叙”读作补叙讲述，“本章已写变更”读作本章已记账的拍）
   - **在场层**：涉及本章、保密档以上的 K × 本章已写变更里在场、对 K 的有效知情是 `unaware`、`suspects`、`forgot`、`misbelieves` 或没有行的人。在场取 `cast` 里 `present` 的，只有 `label` 没有条目的也算（没有知情行）；没记 `cast` 的变更不提供候选，条数记进记录，随 `nbook.plot.check.unasked` 给出。问“某某有没有说出或做出把这件事当真的言行（包括试探、质问、回避、施压）”；误信的另问“有没有与他的误信矛盾的言行”（另算一个候选），题面写明误信的来源（知情行的“谁告诉的”“怎么知道”）。
   - **叙述层**：视角方式是第一人称或有限视角时，涉及本章、保密以上、视角人物不知道或误信的 K。问“叙述有没有写出视角人物不知道、看不到的这件事”。
   - **伏笔物件层**：本章已写变更涉及、或正文里出现了某个已埋未回收伏笔的物件时，每个物件一问，只问事实：动了没有、原句、动之前与之后是什么样（正文没写清就答“没写清”）、谁动的；题面写明伏笔在本章开头的阶段、读者在本章之前见没见过这个物件。前提还成不成立由程序判断（[`plot.foreshadowing`](foreshadowing.md) 输出 7）。
   - **时间层**：每章固定一问：本章有没有时间倒回或跳回。
   - **读者层**：见输出 4。
3. **固定的一次调用。** 写作指示层与新事实层每章合成一次调用：整章正文，标明各段的线与段落范围，材料是各段那一份写手上下文（[`plot.brief`](brief.md) 输出 14），不占输出 5 的配额。答案是结构化的：固定的规则项各一条——按段的：视角越界（每段一条：章的视角人物，按那一段的线读他的知情）；按章的：结尾停在 `ending`（只看整章末尾）、“不写的”每一项、涉及本章的已定决策的每条文字约束、涉及本章的每条待定决策（[`plot.decisions`](decisions.md) 输出 4）——每条 `{item, answer: "yes" | "no" | "unclear", quotes}`；另有新事实的列表（有人按世界里没有记录的事行动；不在自陈、也不在世界里的新名字、数值、设定），每条带引文，整章最多 30 条，超出的记“未列：N 条”。规则项缺了的算“未答”，让这次检查标“不完整”，并列出是哪几项；超出 30 条的只记条数，不算不完整。新事实按引文所在的段判“世界里有没有”、归那一段的线；引文跨段的，按第一处引文所在的段；一条引文含换行、跨了段的，按它第一行所在的段。
4. **试读。** 只对涉及本章、保密以上、读者在上一章末尾还没到 `knows`，而且有安放在本章之后、生效的揭示计划（带 `explicit` 的 `nbook.plot.reveal` 的计划，兑现与否都算）或本章之后已有对它 `explicit` 的揭示的 K 做（planned：“揭示计划”改为本章之后的章里、定了没写的拍的讲述上指向 K 的 `explicit` 揭示；按章序判“本章之后”）：
   - 材料按问题选、不按答案选：K 是某个悬念的答案（[`plot.foreshadowing`](foreshadowing.md) 输出 3）时，取这个悬念从第一章起所有生效节点所在的段（包括误导与呼应），加上一章与本章的全文，按活页夹章序、到本章为止；K 没有悬念连着时，只给上一章与本章的全文，结果标“材料只有前后两章”，并给提示 `nbook.plot.check.noSuspense`（建议建一个悬念）。
   - 题面是 K 的 `读者问题`（[`plot.knowledge`](knowledge.md) 输入）；K 没有写读者问题时不做试读，给提示 `nbook.plot.check.noReaderQuestion`。读者问题里出现了 K 的一句话描述原文时同样不做，给同一提示。题面、材料里都不出现 K 的命题、条目 id 与世界里的真相；悬念与伏笔的名字只给作者看，不进题面。
   - 问“你觉得是谁（是什么）、有多确定（确定、强烈倾向、有点怀疑、看不出）、哪几句让你这样想”。
   - 试读的答案再交记账 Agent 判一个窄问题：这个答案与 K 的命题一致、部分一致、还是不一致。这一次的输入只有试读的结构化答案与 K 的命题，它的结果不回给试读。一致或部分一致、而确定程度是“确定”或“强烈倾向”时，报提前泄底（输出 8）。
   - 每章最多 3 次试读（缺省），按输出 5 的价值排；超出的记“未问”，可以按输出 5 补问。
5. **预算与优先。** 窄问题每章最多 20 个（缺省，不含试读与固定的一次调用），按价值排：读者层（绝密）、读者层（保密）、叙述层、在场层（绝密）、在场层（保密）、伏笔物件层、时间层；同一层按知识点、人的 id。超出的不合并，记成“未问：N 条”并列出。作者要求补问时，补问的几条记进这一章记录的“补问清单”，按同样的规则问；补问清单也是重新圈候选的输入（预算之外再加清单里仍是候选的那几条）。清单经入口的 `followUps` 给：给了就替换，不给沿用记录里的，空数组清空；不是候选的 id 忽略。带 `followUps` 时，输入摘要与上一条记录相同的调用沿用它的答案，不再调模型；不带时全部重问。
6. **答案的校验。** 每个答案的引文由程序核对：原文必须在本章正文里（试读的引文在给它的材料里）；对不上的，这个答案按“看不出”处理，并给提示 `nbook.plot.check.badQuote`。答“有”“动了”与规则项答 `yes` 的，至少要有一条有效引文，否则同样处理；含换行的逐行核对，每行都要对得上；一条引文至少要有一行不少于 4 个码点才算有效（否则把一句话拆成单字就能混过去），夹一行短的不算错；答案只给原文，落在哪一段由程序定位。
7. **检查记录。** 一次检查存一条记录，键是章：每段的线与段落范围、各次模型调用的问题与答案、试读的材料清单与答案、未问与未列的条目，以及每一次模型调用的完整输入（题面、给它的全部材料原文、自陈、写作指示）的摘要（规范的 JSON 再取 SHA-256）与插件版本。同一章再跑一次，新记录替换旧的。记录有效，当且仅当：按现在的世界与正文重新圈出候选、重新拼出每一次模型调用的输入，得到的调用集合与每一次输入的摘要都与记录相同（所以本章、上一章、试读用到的更早的段落、插件存的写手上下文、自陈与写作指示、补问清单、候选与题面里写明的事实，任何一样变了都算变了；写手上下文不随世界重拼，见输入；候选的条件都按第 N 章的位置取，本章之后的世界变了，只有改了这些条件的结果才算变了）；否则过期，这一章的检查结果不再报，给提示 `nbook.plot.check.stale`（“检查要重跑”）。检查记录变了，插件报告新的诊断数据版本（[`canon.model`](../canon/model.md) 输入的“诊断的计算”）；判断有效与否读的是世界与正文，不读这份数据版本本身。实现可以先比各项依赖的摘要（摘要存在插件的项目记录里，重启后不用重拼）、不同时才重拼，结果必须与重拼相同；这项校验的耗时要按 [`canon.project`](../canon/project.md) 输出 14 的规模量。比摘要时还要抽样复核：每张新视图按章轮流重拼几章，与摘要的结论不符时按重拼的结论，这条记录之后不再走摘要，并记一条诊断。
8. **结果成为待处理**（诊断，级别 `pending`，读检查记录算出；第 N 章的结果从第 N 章章末起才报，章首还没有）：
   - `nbook.plot.check.possibleSlip`：在场层或叙述层答“有”；同一章、同一段、同一知识点的几条合成一项，列出各层、人与原句；
   - `nbook.plot.check.earlyReveal`：试读报出提前泄底；附上挂在 K 上（挂点是 K 或 K 上的地址）的读者守卫与决策（[`plot.decisions`](decisions.md) 输出 3、7）；
   - `nbook.plot.check.unrecordedKnowing`：新事实层报出有人按没有记录的事行动；
   - `nbook.plot.check.unreportedInvention`：新事实层报出不在自陈、也不在世界里的新名字、数值、设定；
   - `nbook.plot.check.instructionViolated`：写作指示层报出视角越界、结尾没停住、写了“不写的”；
   - `nbook.plot.check.forkSuspected`：时间层答“有”，而本章没有分叉；
   - 决策的两项（`nbook.plot.decision.constraintViolated`、`nbook.plot.decision.decidedInText`）在 [`plot.decisions`](decisions.md) 里，读同一份记录。
   同一个键的几条合成一条，合并项进 `params`。只提示的：`nbook.plot.check.unasked`（未问、未列、没记 `cast` 的条数）、`nbook.plot.check.noSuspense`、`nbook.plot.check.badQuote`、`nbook.plot.check.stale`。作者对这些诊断的处理按内核的规则落成决策、绑定诊断的版本（[`canon.model`](../canon/model.md) 输出 35）。
9. **账本视图。** 读取：
   - 保密账本：每个保密以上的知识点，在给定的线与位置上谁知道、谁误信、谁怀疑，读者从哪一段起怀疑、知道；
   - 读者现在知道什么：最新一章末尾读者的程度不是 `unaware` 的知识点；
   - 改揭晓章的依赖：对知识点 K，哪些计划带指向 K 的揭示（planned：哪些定了、没写的拍上带指向 K 的揭示，带它们讲述所在的章）、哪些悬念以 K 为答案（连同它们的节点）、哪些决策挂在 K 上（含读者守卫）、哪些章的写作指示快照的文字里出现了 K 的名字。
10. **费用的记录。** 一次检查记下模型调用的次数（窄问题、固定的一次、试读、判一致）与用量，回执读这一份。
11. **检查的单位是章里的一段线。** 第 N 章分段讲几条线时（[`canon.worldlines`](../canon/worldlines.md) 输入），在场层、叙述层、伏笔物件层、时间层按段各做一次：每段用它讲的线与它的段落范围，引文必须落在这一段里。写手上下文只给固定的一次调用：窄问题的材料是那一段的正文加题面里写明的事实（20 个问题各带一份上下文，每章多十万字输入）。读者层（试读）与固定的一次调用按整章做。一章里同一条线可以有几段；段的身份是“这条线在本章里第几次出现”（例如 `main#2`），只在本章段的线序变了时才变，起始段号只放在发现的 `params` 里给作者看。

## 状态与转换

| 检查记录 | 怎样进入 | 诊断 |
|---|---|---|
| 没有 | 本章没跑过检查 | 不报本 Spec 的诊断 |
| 有效 | 跑完一次，输出 7 的条件都成立 | 按输出 8 报 |
| 过期 | 重新拼出的模型调用或它们的输入与记录不同 | 只报 `nbook.plot.check.stale` |

- 一次检查用开始时的世界版本与正文；检查进行中世界或正文变了，记录照存，按输出 7 判过期。

## 副作用与数据

- 检查记录存在插件的项目记录里；同一章只留最新一条。模型调用的输入输出不另存。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `plot-check-unavailable` | 宿主没提供记账 Agent 或试读模型的调用 | 配好模型角色后再跑 |
| `plot-check-failed` | 模型调用失败或答案的结构不对，这次检查没有存；详情带错误类别、上游 HTTP 状态码（如有）与到此为止的用量；服务端诊断 `plot.model.failed` 另记脱敏后的上游错误摘要 | 重跑；多次失败看模型角色的配置与服务端诊断 |
| `plot-check-busy` | 这一章的检查正在跑 | 等它结束，或取消 |
| `plot-check-cancelled` | 被取消，或入口停止，这次检查没有存 | 重跑 |
| `line-not-found` | 这一章讲的线读不到（不存在、不可建） | 改活页夹或世界线 |
| `chapter-empty` | 这一章没有正文 | 写完再跑 |
| `chapter-not-found` | 活页夹里没有这一章 | 改活页夹，或换一章 |
| `storage-unavailable` | 插件的项目记录读不出来（检查、写作指示、自陈都用不了）；不当作“没跑过” | 看插件诊断里的存储错误，修好后重启项目 |
| 输出 8 的各项 | 待处理与提示 | 改正文或记录，或标“有意为之” |

## 边界与兼容

- 公开接口：“对第 N 章跑一次检查”的入口与它的结果、检查记录的形状（插件的项目记录，带版本）、诊断的 id 与键、账本视图的结果形状。远程合同 `nbook.plot/checks`（项目实例提供）：`run`（等到完成才返回；调用方断开或中止不影响检查，结果照存）、`cancel`、`status`（是否在跑、最近一次失败）、`record`（记录、它有效不有效，与有效时报出的发现：同输出 8 的判定，按本章讲的每条线算、按稳定键合并，每条带诊断的级别、对象的名字、逐条引文、作者处理它的已定决策；过期时没有发现）、`putSelfReport`、三个账本。模型调用经 `nbook.models`（[`models.service`](../models/service.md)），模型角色由实现定，失败码按它的解析结果。
- 检查记录的形状变了时升版本；旧版本的记录不读，按“没有”处理。
- 插件停用时，检查记录照常存着，诊断不可用（[`canon.model`](../canon/model.md) 输出 34）。

## 验收与 Smoke

1. **卫兵认出勇者。** 第 4 章卫兵（对“勇者左手有星形的疤”没有知情）在场，正文里卫兵盯着旅人的左手说“你是勇者吧”：在场层问到，答“有”并引原句，进一条 `nbook.plot.check.possibleSlip`。正文改成卫兵只是例行盘问：重跑以后消失；改了正文没重跑时，只有 `nbook.plot.check.stale`。
2. **试读与泄底。** 悬念“谁杀了男爵”以“管家是凶手”为答案，揭示计划在第 20 章。第 12 章写了管家擦拭沾血的手套：试读拿到悬念的全部节点（含指向园丁的误导）与第 11、12 章全文，题面是“谁杀了男爵”，材料里没有答案的命题；它答“管家，强烈倾向”，判一致，进一条 `nbook.plot.check.earlyReveal`，附上第 20 章之前的读者守卫。
3. **预算。** 第 7 章有 25 个候选：问 20 个，按价值排，其余 5 个记“未问：5 条”；固定的一次调用照跑。
4. **新事实。** 正文里小梅说“十一点在桥头见”，而世界里没有这个约定、自陈里也没写：`nbook.plot.check.unrecordedKnowing`；写手的自陈里写了这一条时，不报。
5. **引文对不上。** 一个答案引的原句不在正文里：按“看不出”处理，提示 `nbook.plot.check.badQuote`。

Smoke：不适用——由剧情插件的包测试（记账 Agent 与试读模型用按合同对过的替身）与真实模型的评测覆盖。

## 实现合同

- **公开入口**：远程合同 `plotChecksContract`（`nbook.plot/checks`）的 `putSelfReport`、`run`、`cancel`、`status`、`record`、`secretLedger`、`readerKnown`、`revealDependencies`；记录形状 `CheckRecordSchema`、`SelfReportSchema`；模型网关 `plotModelContract`（`nbook.plot/model`，只认本插件的项目入口）；服务端入口 `plotServerPlugin`。
- **owner 与依赖方向**：插件持有候选、预算、题面、校验、记录、有效判定与账本；项目入口持有落盘的表（经存储服务的项目记录）与运行状态；服务端入口经 `nbook.models` 解析角色并替项目入口调模型，模型只在服务端进程。内核不依赖本插件。
- **关键不变量**：
  - 记录有效当且仅当按现在的世界与正文重算、调用集合与输入摘要都相同（输出 7）：[`run.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/run.test.ts)“本章之后的世界变了，记录仍有效；条件变了才过期；检查进行中世界变了，记录照存、判过期”。
  - 走摘要的结论等于全量重拼的结论（输出 7）：[`source.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/source.test.ts)“任何序列上，走摘要的结论等于全量重拼的结论，记录跨步留存”。
  - 引文由程序核对，对不上的按看不出处理（输出 6）：[`run.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/run.test.ts)“引的原句不在正文里：按看不出，提示；空引文、太短的引文同样；含换行的逐行核对”。
  - 给界面与 Agent 的发现和待处理里的是同一份判定，作者处理过的带那条决策（输出 7、8）：[`findings.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/findings.test.ts)“引文逐条给、对象带名字、要处理的在提示前面；同一处的几件新事合成一条”。
  - 窄问题每章最多 20 个，按价值排（输出 5）：[`candidates.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/candidates.test.ts)“25 个候选问 20 个，按价值排，其余记没问；补问清单里仍是候选的不占预算，不是候选的忽略”。
  - 试读只给与问题有关的原文、不给真相（输出 4）：[`trial.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/trial.test.ts)“材料是悬念的全部节点所在的段（含误导）加上一章与本章全文，按章序；题面是读者问题；请求里没有命题、id、伏笔名”。

## 证据

- 批准依据：作者视角的世界引擎：剧情侧（第一版）（`docs/proposals/world-engine-plot-side.md`）第四部分第 13 节；ADR 0041（`docs/adr/0041-world-engine-kernel-mechanisms-plot-plugin-semantics.md`）；开发者 2026-11-04 定读者层改用单独的试读；2026-11-05 定按第三轮推荐（试读的材料按问题选、写作指示层与新事实层另有预算）与上限先定缺省值。开发者 2026-11-06 批准晋升为 `implemented`。
- 实现入口：[`plan.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/plan.ts)、[`run.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/run.ts)、[`source.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/source.ts)、[`dependencies.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/dependencies.ts)、[`checks.ts`](../../../packages/neuro-book/src/plugins/plot/backend/checks.ts)、[`server.ts`](../../../packages/neuro-book/src/plugins/plot/backend/server.ts)
- 合同测试：[`run.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/run.test.ts)（真实 `World`；模型用脚本化的替身）、[`plan.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/plan.test.ts)、[`candidates.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/candidates.test.ts)、[`trial.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/trial.test.ts)、[`source.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/source.test.ts)、[`dependencies.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/dependencies.test.ts)、[`checks.test.ts`](../../../packages/neuro-book/src/plugins/plot/backend/checks.test.ts)（真实存储服务）、[`server.test.ts`](../../../packages/neuro-book/src/plugins/plot/backend/server.test.ts)、[`plot.test.ts`](../../../packages/neuro-book/src/plugins/plot/plot.test.ts)（真实项目子进程、`nbook.models` 与本机假端点）
- Smoke：不适用——由剧情插件的包测试（模型用按合同对过的替身）与真实模型的评测覆盖。
