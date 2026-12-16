---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: canon.revisions
owners:
  - nb-canon
---

# 世界引擎：修订、发布与还原

## 目标与非目标

作者与 Agent 都能改世界，所以每一次写入（作者在界面上保存、Agent 的一次写入、一章的记账、后台任务的结果、章序调整）都是一次修订：原子发布、版本加一、过期报冲突、存改前与改后的值、发布时算好“带来的变化”、能还原。本能力定义写入请求、校验、预览与发布、冲突、就地改、改动记录与还原。对象与计算见 [`canon.model`](model.md)；写入怎样排队、落盘、独占见 [`canon.project`](project.md)。

不承诺：

- 经文件改设定（导出、旁车、块标记、导入）：第一版没有这条路（[ADR 0039](../../adr/0039-world-engine-segmented-revision-log.md)）。
- 按任意历史版本重新计算；还原只承诺“恢复成改前的值”。
- 多人协作与分支合并。
- 恢复的旧值按 schema 版本升级：第一版没有升级函数（[`canon.components`](components.md) 输出 11）。
- 还原时检查后面的修订是否“读过”被还原的值：依赖只按写入的地址算（输出 12）；还原后重算，后面因此套不上的进待处理。（planned）补偿仍要守住几条跨对象的规则（输出 11 列出），守不住时拒收这次还原、说明挡着的是什么，不替作者改别的对象。

## 术语与参与者

- **修订**：一次发布的写入，改动记录里的一条。
- **写入请求**：要发布的内容：一组对象的新值，加上谁、为什么、基于哪个版本。
- **版本**：世界的整数版本号，空世界是 0，每次发布加一。
- **预览**：对写入请求做发布时的全部计算，不发布。
- **带来的变化**：一次修订让世界有了哪些可见的变化：待处理的增减、相关值的改前改后、让后面哪些记录套不上。发布时算好、存进修订。
- **创作修改与剧情变化**：创作修改改的是设定本身（初值或给出这个值的那条记录），所有位置都跟着变；剧情变化是在某个位置上新记一条剧情变更，只影响之后。
- **就地改**：在某个读取位置上看到的值上直接改，由程序按来历决定写回哪条记录。
- **补偿修订**：还原时发布的修订，把被还原的修订改过的东西恢复成改前的值。
- **依赖**：后面的修订建立在被还原的修订之上（输出 12）。
- **请求 id**：调用方给一次写入请求取的稳定 id，用来在断线后查结果、防止重复发布。

## 输入与前置条件

**写入请求**

| 项 | 意思 |
|---|---|
| `requestId` | 调用方生成的稳定 id（输出 16） |
| `by` | 作者、Agent 会话（带会话 id）、后台任务（带任务名）或系统 |
| `what` | 种类：`opening`（开局）、`plan`（提计划；planned：规划，写设想或没记账的拍）、`bookkeeping`（记账）、`edit`（作者保存）、`creative`（Agent 的创作修改）、`resolve`（处理待处理）、`suggest`（给正文建议）、`revert`（还原）、`reorder`（章序调整） |
| `title`、`why` | 一句标题；可选的原因 |
| `chapter` | 可选，这次写入关于哪一章 |
| `baseVersion` | 写入者读到的版本 |
| `puts` | 一组 `{ref: {kind, id}, after}`：对象的新值，`after` 为空表示删除（哪些对象能删见输出 20）；新建对象的 id 由程序生成，请求里用临时 id，发布后给出对照 |
| `reads` | 可选，读到的值，随修订存下，不参与校验（就地改、记一笔与回写的要求见输出 19） |
| `notes` | 可选，附注（例如记账时“没建条目”的名字） |
| `authorizations` | 可选，这次请求里需要作者来源的决策转换与修改各一项：`{decision, transition, source}`（输出 21） |
| `adjust`（planned） | 可选，作者显式的“接前因并调整”：`{moves, follow?}`。`moves` 是预览给出的、本能力要挪的剧情变更 id 的列表；`follow` 是写入者追加的挪动，每项 `{changes, after}`：把 `changes`（剧情变更 id 的列表，按写的先后）挪到变更 `after` 紧后面（输出 28）。没有这一项的写入遇到因晚于果整次拒收 |

**存下来的修订**（世界日志的持久化格式，见 [`canon.project`](project.md)）：`{id, version, requestId, requestDigest, time, by, what, title, why?, chapter?, baseVersion, ops, notes?, reverts?, impact, idMap?, authorizations?, refs?}`。`idMap` 是请求里的临时 id 到程序生成的 id 的对照（重发同一个请求时原样返回）；临时 id 写成 `tmp:` 开头，可以出现在同一个请求里的引用位置上（[`canon.components`](components.md) 输出 18），发布时换成生成的 id。`requestDigest` 是原始写入请求去掉 `baseVersion` 与 `authorizations` 以后的规范 JSON 的 SHA-256，与授权的 `binds.request` 同一算法（输出 21），所以存下的授权事后能核对绑的就是这次修订；还原修订存的是还原请求 `{revert, withDependents, requestId, by, title?}` 的摘要，重发还原按它判断（输出 16）。`refs` 是这次修订新写或改过的引用，`[{path, target: {kind, id}}]`，发布时按当时的登记算好存下；依赖与改动记录按条目筛（输出 12、14）只读这份，不按当前的登记重算。 `impact` 里“让后面哪些变更套不上”分两份：`broken` 是主线上的变更 id；可选的 `brokenOn: [{line, change}]` 是别的世界线上的（只有主线的作品没有这一项，[`canon.worldlines`](worldlines.md) 输出 17）。（planned）`impact` 另有两项可选的列表：`moved`，这次写入按输出 28 挪了先后的剧情变更 id（本能力挪的与 `adjust.follow` 的）；`unplaced`，第一次讲到却没排上先后的 `{change, reason}`（输出 27）；条数都不超过这次修订改的对象数（输出 33）。

- `ops` 的每项是 `{ref, kind: "create", after}`、`{ref, kind: "modify", fields}`、`{ref, kind: "delete", before}`，或章序调整的 `{kind: "chapters", before, after}`（两份章 id 的列表）。
- `fields` 的每项是 `{path, before?, after?}`：没有 `before` 表示改之前这个字段不存在，没有 `after` 表示改之后不存在；JSON 的 `null` 是“未知”，与“不存在”不同。
- 路径的写法：对象的键用 `.键`，不是标识符的键（例如以地址为键的 `initBasis`）写 `["键"]`；有 id 的列表（主文字的块、列表字段的元素、实例字段声明、讲述）用 `[id]`，不用下标，顺序变了另记一个叶子 `<列表的路径>#order`，值是 id 的列表；没有 id 的数组（别名、补丁、连接、提示、参与者、标注、决策挂的对象、候选、约束；planned：另有前因 `causedBy`、决策的几组拍 `groups`）整体是一个叶子。
- 修改只存变了的叶子。`impact` 是带来的变化（输出 6）。

**由程序转成写入请求的几种写法**：就地改（输出 8）、记一笔（输出 9）、文字替换（输出 10）、Agent 交回改过的一块（[`canon.rendering`](rendering.md) 输出 12）、还原（输出 11）、章序调整（输出 13）。

**先后的写法**（planned）：写入请求里剧情变更的 `at` 可以直接写先后键（[`canon.model`](model.md) 输出 41），也可以写相对位置，发布时换成生成的键存下（输出 26）：`{after: 变更 id}`（紧后面）、`{before: 变更 id}`（紧前面）、`{edge: "start" | "end"}`（这条变更所在线的视图的最前、最后）；变更 id 可以是同一请求里的临时 id。不写 `at` 表示没有先后（已有的变更不写 `at` 是去掉先后）。

## 输出与可观察行为

1. **原子发布。** 一个写入请求要么整个发布、版本加一，要么整个拒收、世界不变。跨条目的修改（转账两边）在同一次修订里。
2. **存改前与改后。** 新建存整份新值，删除存整份旧值，修改只存变了的叶子的改前与改后；命名空间里的值带类型版本。
3. **写入时校验。** 发布前在当前世界上检查，任何一项不过就整次拒收（`validation-failed`），详情逐条列出（码、对象、路径、说明）：
   - 引用的条目存在、没删除，已写的剧情变更在它的安放上已出场（前史的安放之间也比先后）；剧情变更对命名空间的数据字段打补丁时，它在安放上已启用、没去掉（`启用` 字段本身、初值与创作修改不受限）；（planned：“已写的剧情变更在它的安放上”改为“已记账、有先后的剧情变更在它的先后上”，按 [`canon.model`](model.md) 输出 45 比出场点；没有先后的不查出场与启用）
   - 字段在声明里、值的类型与范围对得上（[`canon.components`](components.md) 输出 14、15）；同一个对象（含同一个临时 id）在一次请求里只写一次（`id-taken`）；写的对象不存在又没用临时 id 时拒收（`not-found`）；
   - 条目树与身份同一的约束（[`canon.model`](model.md) 输出 23）；`lines` 指向剧情线条目（planned：删除这半句，`lines` 去掉）；
   - （planned：删除，兑现链与种类不再存在）连接与种类对得上：`fulfills` 只能从已写变更指向计划；`replaces`、`splitFrom` 只能从计划指向计划，`splitFrom` 的 `by` 是一条指向同一计划的 `fulfills` 变更；不能指向自己；`replaces` 不成环，一个计划同时最多被一个生效的计划替代；
   - 剧情变更的因果边（[`canon.model`](model.md) 输出 39，`invalid-causal`，带对象、下标与原因，planned）：本次新增或改绑的前因指向存在且非 `undone` 的剧情变更（不含自身与重复项），完整候选图（含补偿还原，同时组算一个点）不形成有向环，前因不在后果所在线的子孙线或旁支线上；因只能早于果（输出 28，`causal-inverted`）；
   - 新写、改过、或从待定转为生效的已写剧情变更，在它的安放上能套上（含约束，在一条变更的补丁全部套完之后检查）。计划不查这一项与上面的出场：套不上的按计划模式进待处理（[`canon.model`](model.md) 输出 16）；（planned：“已写”改为“定了、已记账、有先后”，“在它的安放上”改为“在它的先后上”；“计划”改为“定了、没记账或没有先后的”；设想不查、不套用，也不进待处理（[`canon.model`](model.md) 输出 40）；本能力按输出 28 挪了先后的变更不算改过，挪后套不上的照输出 4 列出）
   - 原样留着的补丁不因为“不适用”拒收：被这次请求写到的已写剧情变更里，一处补丁同时满足下面五条时不报问题，也不查它的依据：写入前这条变更已经存在，并且是已写、生效的（planned：定了、已记账、生效的）；它的安放与所在的线没变（planned：先后与所在的线没变）；把补丁按内容比，这处补丁在新的补丁列表里出现的次数不超过写入前（多出来的照新写的查）；不适用的原因是字段不在生效的字段里、命名空间已去掉或在安放上没启用；写入前它就已经不适用，或者这次请求改了它指着的条目上的那个模块。这样字段被去掉、模块被去掉、类型改了字段以后，旧的剧情变更还能改别的地方；从同一条变更里拿掉“启用”那一处、让后面的补丁落空的，照新写的拒收。分叉的 `carry` 同理：只查新写或改过的项，前提同前两条（写入前已写、生效，安放与切口没变），父线也要没变（planned）；
   - 来源为正文的讲述（含条目的 `retold`），原句确实在那一章的正文里（正文由宿主提供，[`canon.project`](project.md) 的输入）；
   - 每个数有依据：讲述里的原文（原句存在，且按中文与阿拉伯数字的常规读法能从原文里读出这个数，加减取绝对值）、由某个核对点推出的差额（程序复算相等）、作者给的，或补丁上标“估计”；都没有就拒收；
   - 主文字的每一块过白名单，块的规则成立（[`canon.rendering`](rendering.md) 输出 1 到 3）；
   - 新写或改过的讲述合乎形状：正文讲述有章、原句非空且不含换行，`nth` 不大于原句在那一章出现的次数（`invalid-telling`）；（planned）另照输出 30：章里第几、细纲转正文、正文讲述不换章；
   - （planned）新写或改过的确定度、已记账与先后：设想的变更不已记账（`invalid-certainty`，输出 29）；先后键合乎格式（`invalid-at`）、不与别的剧情变更的键相同（`order-taken`），相对位置指向的变更存在且有先后（`invalid-at`，输出 26）；一句话非空、不含换行、不超过 200 个码元，描述不超过 20 000 个码元，“为什么”不超过 1000 个码元，前因不超过 100 项（`invalid-change`）；
   - （planned）新写或改过的先后上的点（核对点的 `place`、条目的 `appears`）所指的变更有先后、在点那条线的视图里；核对点没给 `place` 时按 [`canon.model`](model.md) 输出 45 算，算不出时拒收（`invalid-point`）。所指的变更不存在归引用的校验（`ref-invalid` 的 `change-missing`，[`canon.components`](components.md) 输出 18），不报 `invalid-point`；
   - （planned）决策的几组拍（[`canon.model`](model.md) 输出 48，`invalid-candidates`、`candidate-certainty`）与拍板、重新打开（输出 31）；插件记录（同一 Spec 输出 47，`record-kind-unknown`、`record-version-unsupported`、`record-invalid`，输出 32）；
   - 新写或改过的引用（[`canon.components`](components.md) 输出 18，`ref-invalid`）、标注（[`canon.model`](model.md) 输出 28，`mark-kind-unknown`、`mark-version-unsupported`、`mark-invalid`）、参与者（同一 Spec 输出 29，`invalid-cast`）、叙述（输出 30，`narration-with-patches`、`narration-without-telling`）、决策挂的对象（输出 33，`invalid-about`）与决策的转换（“状态与转换”，`invalid-transition`）都合乎规则；
   - 需要作者来源的决策转换与修改带了来源、来源校验通过（输出 21；缺来源与来源不对不归入 `validation-failed`，见失败表）。
4. **对后面的影响。** 这次写入让后面已有的剧情变更套不上的，不拒收，列进预览与带来的变化（“这次修改会让第 7 章的 2 条套不上”），这些问题记在这次修订名下（它们的根因，[`canon.model`](model.md) 输出 22），可以直接还原它。
5. **预览。** 对写入请求做输出 3、4、6 的全部计算，不发布：返回校验结果与带来的变化。受影响的条目在这次写入所在章末尾（没有章时在缺省读取位置）的样子（planned）。预览只对它基于的版本有效。在同一份读取输入（[`canon.model`](model.md) 输出 36）上，预览算出的带来的变化与随后发布存下的逐字相同（语义档的归纳文字除外）；中间有别的修订发布或读取输入变了，以发布时算出并存下的为准。
6. **带来的变化。** 发布时计算并存进修订：在哪（结构化的位置：章 id、开头或末尾）；这次让哪些待处理消失、新出现了哪些；相关地址（条目 id 加路径）在这次写入所在位置的改前与改后的值（语义档已归纳时写归纳的文字；还没归纳时写起点与之后事件的条数 `{notReduced: true, anchor, events}`，不写拼起来的全文：全文随事件变长，每次修订存一份会让日志随章数按平方变大）；让后面哪些记录套不上；改了版式的模块（[`canon.model`](model.md) 输出 38）另记一项，只记条目 id 与命名空间，不存版式原文，加模块、去掉模块不算改了版式。只存结构化的位置与地址，章名、条目名、字段显示名在显示时按当时的章序与声明格式化。回执、保存后的提示、改动记录都读存下来的这一份，不重算这些值。待处理的增减只算本能力自己的待处理（[`canon.model`](model.md) 输出 16 里插件的诊断与提示不算），按实际模式。
7. **版本冲突。** `puts` 里的对象在 `baseVersion` 之后被别的修订改过（新建、修改或删除），整次拒收（`version-conflict`），详情列出这次请求涉及的全部对象，标出哪些被改过、它们现在的值。没被改过的对象不算冲突，即使世界版本已经前进了。
8. **就地改。** 调用方给出读取位置、地址、新值、读到的值与来历，以及意图（缺省为创作修改）。发布前重算这个位置的值，与读到的不同就拒收（`value-conflict`）。按来历的形状路由：

   | 这个值来自 | 创作修改写回 | 剧情变化 |
   |---|---|---|
   | 只有初值 | 改初值 | 在这个位置新记一条变更 |
   | 某条变更的赋值、整段替换、增块（之后没有加减、事件） | 改那条变更里的那个补丁（增块改的是它带的值） | 同上 |
   | 某条变更的增元素带的值 | 拒收（`accumulated-value`）；改那个补丁带的值（planned） | 同上 |
   | 列表元素或它的子字段（planned） | 元素完全来自初值、这条线上没有任何变更碰过它（增删这个元素 id、整表赋值、改它下面的地址，没撤销的都算，不看先后；从父线带过来的也算），改初值里的这个元素；否则拒收（`validation-failed`，细项 `element-from-change`，`reason` 列出碰过它的变更） | 同上 |
   | 初值或赋值之后又有加减（几笔累出来的数） | 拒收（`accumulated-value`），详情给出来历（经远程调用时只给步数 `steps`，来历用 `origins` 分页读，[`canon.model`](model.md) 输出 37）；改其中某一笔（改那条变更本身：读出对象、换掉那个补丁的值，照普通写入预览与发布，版本冲突按输出 7），或记一笔 | 记一条加减（新值减读到的值） |
   | 语义档（起点加事件） | 改起点（初值或那次赋值给的起点）；有事件时拒收（`accumulated-value`）；起点由核对点给出时拒收（同一码），改那个核对点（planned） | 记一条赋值，成为新的起点 |
   | 值不完整 | 拒收（`incomplete-field`） | 只接受赋值 |
   | 命名空间没启用、已去掉、只读或类型不在 | 拒收（`field-unavailable`） | 同左 |

   - 剧情变化落在读取位置：开头位置落在本章最前，末尾位置落在本章最后；读取位置是初值时不接受剧情变化（`intent-not-allowed`）。剧情变化的读回核对在新变更之后的那一点读，不在读取位置读：开头位置读的是本章所有记录之前的状态，读不到刚记下的值（planned）。（planned：落点改为“读取位置先换算成先后上的点（[`canon.model`](model.md) 输出 44）：点是‘X 之后’时新变更排在 X 紧后面，是‘X 之前’时排在 X 紧前面（键按输出 26 生成），是初值点（这条线上这一章与之前各章还没有主序上的讲述，例如新书第一次记一笔）时排在这条线视图的最前面，同输出 26 的 `{edge: "start"}`（子线上是切口紧后面）；读取位置本身是初值时不接受剧情变化（`intent-not-allowed`）；新变更定了、已记账（输出 29），带一条读取位置的讲述（[`canon.model`](model.md) 术语表）：写入者是作者时来源是界面 `ui`，Agent 与后台任务写的来源是手记 `note`，`anchor` 都是这次写入的请求 id；章是读取位置所在的章，`edge` 是读取位置的开头或末尾；末尾位置的章里第几排在本章最后（已有最大的加一，没有时是 1），开头位置的排在本章已有的、`edge` 为 `start` 的讲述之后、别的讲述之前（排在它后面的讲述的 `order` 各加一，同一次修订里改）。这条讲述写下时总能并入讲述主序（[`canon.model`](model.md) 输出 43），所以剧情变化的读回核对在读取位置读，与创作修改相同，读得到刚记下的值；读回核对写在新变更之后的旧写法作废”）
   - 读取位置写了线就按那条线（写了主线就按主线），不写线才按那一章讲的线（[`canon.worldlines`](worldlines.md) 输出 12）；读值、来历、排序键、安放与核对都用同一条线，存下来的安放里不写主线（planned）。（planned：“排序键、安放”改为“先后键与变更的 `line`”）就地改与记一笔读的是实际模式；按计划模式读到的块不能回写（[`canon.rendering`](rendering.md) 输出 12）。
   - 发布后的值不等于调用方给的新值时整次拒收并说明原因（`result-mismatch`，例如“你改的那一笔是 +10，差额是 −800”）。
   - 结果另外列出后面改过同一地址的记录（加减的会跟着变，赋值与整段替换的不会，要看一眼）；被改的那段文字在初值或别的变更里也原样出现的地方（由调用方决定要不要一起改）（planned）。
9. **记一笔。** 给出读取位置、数值字段、增减、原因与读到的值：等于意图为剧情变化的一次加减，落在这个位置。
10. **文字替换。** 公开函数 `replaceOnce` 把长文本或一块里的 A 换成 B：A 在当时的值里必须恰好出现一次；没找到得 `replace-not-found`，出现多次得 `replace-not-unique`。一次改几处（输出 25）的 `replace` 就是“把 A 换成 B”，按替换后的值照输出 8 路由（planned）。
11. **还原。** 还原一次修订，是发布一次补偿修订：把它改过的对象与字段恢复成改前的值；它新建的对象真正删除；没有 id 的数组里它新加的元素，只移除这些元素（改之后的数组以改之前的为开头，多出来的就是它加的），别的元素保持现状。补偿修订本身也能还原（等于重做）。还原后重算，后面因此套不上的进待处理，根因是这次补偿修订。整章撤销就是还原那一章的记账修订；作者在本章自己记的一笔是别的修订，不在内。
    - （planned）**补偿守住的规则。** 补偿不做输出 3 的其余校验（套不上、出场、依据、原句、声明上的规则都不查，套不上的照上面进待处理），但补偿后的世界要满足下面几条跨对象的规则：因果边不成环、前因不在子孙线或旁支线上、因只能早于果（`invalid-causal`、`causal-inverted`，[`canon.model`](model.md) 输出 39）；先后键不与别的剧情变更相同（`order-taken`）；设想不已记账（`invalid-certainty`）；决策各组的确定度与决策状态相合（`invalid-candidates`、`candidate-certainty`，[`canon.model`](model.md) 输出 48）；已有的分叉照旧可建、子线的记录不越界（`invalid-fork`、`line-out-of-bounds`，[`canon.worldlines`](worldlines.md) 输出 3、14）。只查这次补偿改到的对象与跟它们直接相连的（边的另一端、同一决策、以它为切口或触发处的分叉）。不满足时整次拒收（`validation-failed`，同上各码），世界不变；每条细项另带 `blockedBy`：最近改过另一端对象的修订（从新到旧），说明是后来的哪次写入挡着。补偿不替作者挪先后、改确定度或撤回记账：作者先用普通写入去掉挡着的东西（解除那条前因或挪开那一拍、撤回记账、挪开分叉的切口），或先还原 `blockedBy` 列出的修订，再还原这一次。连同依赖一起还原（输出 12）时，按整次补偿后的世界查。
12. **依赖。** 后面的修订满足任一条，就依赖被还原的修订：改过同一个地址，或其中一个地址是另一个的前缀（状态到字段、列表元素与子键，记录到字段）；在引用位置上（[`canon.components`](components.md) 输出 18）引用了它新建的对象（条目、剧情变更、决策、世界线），或改过它新建的列表元素、讲述；与它的记录属于同一组兑现（[`canon.model`](model.md) 输出 13）（planned：删除这一项，兑现链不再存在）。只往没有 id 的数组里加元素的修改互不依赖。（planned）引用位置的对象另有插件记录（[`canon.components`](components.md) 输出 27）；改过同一条插件记录的修订按“同一个地址”算（记录到载荷里的路径）。跨世界线的依赖见 [`canon.worldlines`](worldlines.md)。依赖取传递闭包。有依赖时不单独还原，拒收（`has-dependents`），详情从新到旧列出依赖的修订；调用方可以请求把它们连同这次一起还原，程序从后往前算补偿，作为一次修订发布。不会覆盖后面的修改。
13. **章序调整。** 宿主给出的章序与世界里最近一次记下的不同时，世界发布一次 `reorder` 修订，操作是 `{kind: "chapters", before, after}`。打开时重放到它，记下这份章序；计算按宿主当前给的章序。它不能单独还原（`not-revertable`）：章序的真相在活页夹，改章序在活页夹里改。（planned）章序调整不改任何剧情变更的先后，只改读取位置的换算（[`canon.model`](model.md) 输出 3、44）。
14. **改动记录。** 按版本从新到旧列出修订：谁、种类、标题、时间、带来的变化的摘要、能不能还原（不能的给原因：有依赖、章序调整）。能按章、按条目、按写入者筛；按条目筛时，改过这个条目的修订与新写或改过指向它的引用的修订都算。
15. **修订不可变。** 发布后的修订不再改；改错了用新的修订改，或还原它。
16. **请求 id。** 同一个世界里，带同一个 `requestId` 的写入请求最多发布一次：再次提交时不重复发布，返回第一次的结果（修订 id、版本、id 对照）；内容与第一次不同（按 `requestDigest` 判，重开项目后同样；回写按交回的那一块判）时拒收（`request-id-reused`）。调用方可以按 `requestId` 查这次写入有没有发布、发布成了哪次修订（[`canon.project`](project.md) 的 `outcome`）。
17. **待定转生效。** 处理待处理时把一条待定的剧情变更改成生效，按新写的生效变更完整校验（输出 3）；不过就整次拒收。同一次修订可以同时改它的补丁与 `held` 说明。
18. **排序键。**（planned：删除，由输出 26 的先后键取代；前史没有了，按时间给前史排序的规则一并去掉）前史的变更没给 `order` 时，按它的时间范围的最早时间排进已有前史（[`canon.time`](time.md) 输出 7）：插在按 `order` 排的前史里、最后一件有绝对的最早时间且不晚于它的那件之后；比可比的都早，插在最早的那件可比的之前；它自己没有绝对的最早时间，或已有前史里没有可比的，放在前史最后；`order` 取相邻两处前史安放（变更、核对点与出场）的中数，中数不严格落在两者之间（数用尽了）时拒收（`invalid-time`），要写入者显式给 `order`。写入请求没给排序键时，程序按第一条正文讲述的原句在本章第一次出现的位置算；没有正文讲述的，排在本章最前（剧情变化落在开头位置时，键是本章现有最小的键减一）或最后（本章现有最大的键加一），写入时算好存下。给已有记录补上第一条正文讲述时，排序键改为这处讲述的位置，并写进带来的变化。
19. **必须带读到的值。** 就地改与记一笔的入参必须带 `read: {value, version}`，`value` 与现在算出的值不同就拒收（输出 8）；没有这个键（列表元素没写的子字段）与 `null` 都算未知、按相同比；回写带读取时的版本（[`canon.rendering`](rendering.md) 输出 12）。直接给对象新值的写入（`puts`）只按输出 7 判冲突。
20. **删除。** 条目不真正删除：删除是给它加墓碑标记的一次修改，其余字段原样保留，还原就去掉标记。（planned）插件记录同条目，见输出 32。剧情变更不删除，只撤销。决策不删除，不再要的转成放弃。核对点、正文建议可以删除。还原新建对象的修订时，那些对象真正删除（因为有依赖时不能单独还原，删的时候没有别的记录引用它们）。对条目、剧情变更或决策给 `after` 为空时拒收（`not-deletable`）。
21. **作者来源。** 决策里需要作者来源的转换与修改（[`canon.model`](model.md)“状态与转换”），写入请求在 `authorizations` 里各带一项授权 `{decision, transition, source}`：`decision` 是决策 id（同一请求里新建的写临时 id），`transition` 是转换（如 `pending→decided`；只改字段时为 `edit`），`source` 是 `{author, via: "message"|"confirm", id, session?, quote, range?, time, binds, signature}`：作者身份、作者的一条消息或界面上的一次确认、它的 id、会话、原文摘要、引用的范围、时间、它授权的修改与宿主的签名。`binds` 是 `{project, requestId, request, decision, transition, fields}`：项目、写入请求的 `requestId`、整份请求的摘要、与这一项相同的决策与转换、授权的字段的摘要。签名覆盖除 `signature` 以外的全部字段。
    - **转换的写法**：`new→pending` 不要授权；要授权的是 `new→decided`、`pending→decided`、`pending→dropped`、`decided→pending`、`dropped→pending`、`decided→superseded`，以及已定决策里只改字段的 `edit`（与 [`canon.model`](model.md)“状态与转换”逐行对应）；还原产生的一律是 `revert`（见下）。
    - **按请求原样计算**：`request` 是写入请求去掉 `authorizations` 与 `baseVersion` 以后取规范的 JSON 再取 SHA-256，同一请求里任何别的对象改了，授权就失效；`fields` 是这条决策在写入请求里的 `{status, conclusion, reason, risks, constraints, marks, scope, about, supersededBy}` 中出现的那些键组成的对象（不论这次改没改），取规范的 JSON 再取 SHA-256。两者都按请求原样（临时 id 换成正式 id 之前）算，宿主签发时与本能力校验时口径相同，所以同一请求里新建、互相引用的对象不受 id 替换影响。
    - **浏览器确认签发边界（轻量暂缓版）**（planned）：宿主打开世界时注入项目标识 `project` 与进程内临时 HMAC 签名密钥（不落盘进 `.nbook/world/`，避免进入 Git 与磁盘密钥管理复杂度；持久化密钥、离线复验与对抗无沙箱本机代码的 OS 权限隔离明确暂缓，待有真实多方隔离需求时再升级）。当调用方经世界远程服务发起需要作者来源的决策转换或还原，且宿主确认调用方位于浏览器（`RemoteConsumer.location === "browser"`）、附带界面确认元数据（`authorConfirm`，与显式 `authorizations` 互斥，且核对本次确认所基于的预览版本/对象基线）时，宿主按请求原样计算 `binds` 并用进程内密钥签发 `via: "confirm"` 后交世界校验；服务端等非浏览器调用方不可走该确认通道，仍受 `author-source-required` 护栏约束（该机制防普通 Agent 工具误写，不承诺抵挡已获准执行的同权限无沙箱任意本地代码）。
    - **签发由宿主做**：宿主判断作者确实说了、确认了这件事，再按将要发出的请求填 `binds` 并签名；`via: "confirm"` 时宿主把要授权的修改原样给作者看过。
    - **本能力只校验**：发布前（与预览时）对每个需要来源的转换或修改，找到授权里对应的一项：先按规范的 JSON 逐字比来源里的 `binds` 与本能力按请求原样算出的 `binds`，不一致整次拒收（`author-source-invalid`）；一致再把来源交给宿主提供的校验（[`canon.project`](project.md) 的输入，同步调用），它只验签名，不通过、或宿主没提供校验，同样整次拒收。需要来源却没有对应的授权，整次拒收（`author-source-required`）。因为 `binds` 含 `requestId` 与改后值的摘要，同一个来源不能用到另一次请求、另一条决策或另一个结论上；同一请求按 `requestId` 重发（输出 16）不算重用。用不上的授权（没有对应的转换或修改）、同一条决策同一个转换出现两项，都整次拒收（`author-source-invalid`，详情 `authorization-unused`、`authorization-duplicate`）；决策的转换本身不在状态表里时报的是转换不合法（`invalid-transition`），不报它的授权用不上。宿主签发时用本能力导出的同一个函数算 `binds`；`project` 是宿主打开世界时给的项目标识，宿主没给时按没有校验处理（一律不通过），不按空的项目标识比。
    - **出处与授权分开**：决策上存的 `source` 是出处，只由本能力在接受一项授权时写成那一项的来源；写入请求里给的决策对象带着原来的 `source` 原样不动，不算授权、不校验；改了它整次拒收（`source-not-writable`）。所以从 `object` 取整份待定决策、只改候选再写回，不需要来源。
    - **还原**：补偿把决策的字段（连同 `source`）恢复成改前的值，恢复回来的 `source` 是那时的出处；补偿不受 `source-not-writable` 限制，也不把这次还原的授权写进 `source`。补偿里这条决策与改前不同（任何需要来源的字段、状态，或被补偿真正删掉）时，还原请求要带授权（[`canon.project`](project.md) 的 `revert`），每条受影响的决策一项，`transition` 一律写 `revert`。还原的 `binds.request` 是 `{revert: 修订 id, withDependents, requestId, by, title}` 的规范 JSON 的 SHA-256；`fields` 由本能力按补偿后的值算好给出：对还原请求做预览（[`canon.project`](project.md) 的 `preview` 也收还原请求），或者不带授权直接还原得到 `author-source-required`，两者都列出需要的每一项 `{decision, transition: "revert", fields}`，宿主照抄。这些授权存在补偿修订的 `authorizations` 里。
    - 授权随修订存进日志；作者的原话与结论在意思上是否相符，由宿主负责，本能力不判断。
22. **就地改与记一笔的预览。** `previewEdit` 收与就地改（输出 8）、记一笔（输出 9）、语义档的记一笔（输出 23）相同的输入，只算不发布：按同样的规则路由，返回 `route`、预览的修订（操作与带来的变化，同输出 5）与后面改过同一地址的记录（同输出 8 的结果）（planned）。`route` 是一个会再加种类的联合，现在有四种：`{kind: "init"}` 改初值；`{kind: "patch", change, patch}` 改那条变更里的第 `patch` 个补丁；`{kind: "change", at}` 在这个安放新记一条变更（planned：`at` 是生成的先后键，另带 `line`）；`{kind: "entry"}` 改条目对象本身（输出 25 的新建、移动、模块的加去、删除与恢复，planned）。世界层会拒收的输入（输出 8、9、23 与写入校验）返回与写入相同的失败；只读、别人持有独占、正在停止这些服务的状态预览不判断，由调用方按 `status` 与独占的事件另行处理（planned）。同一份读取输入（[`canon.model`](model.md) 输出 36）上，预览之后用同样的输入写入，发布的修订的操作与带来的变化与预览的逐字相同；中间世界变了，以写入时的为准（planned）。预览不看也不记请求 id：请求 id 用没用过，预览的结果都一样，同一个请求 id 随后可以用于写入；预览的修订带的是调用方给的请求 id。
23. **语义档的记一笔。**（planned）`recordNote` 给出读取位置、语义档字段的地址、一句发生了什么与读到的值：在这个位置记一条剧情变更，变更的文字与给这个字段的事件都是这句话；落点与排序键同输出 8 的剧情变化（开头位置落在本章最前，末尾位置落在本章最后）。字段不是语义档时拒收（`validation-failed`，细项 `type-mismatch`）；读取位置是初值时拒收（`intent-not-allowed`）；读到的值与此刻不同时拒收（`value-conflict`）；命名空间没启用、只读或类型不在时拒收（`field-unavailable`）。已知限制：语义档读到的值含归纳的文字，归纳在读与写之间补上时这次写入会得到 `value-conflict`，重读再记即可（产品接上小模型时改成比起点与事件）。
24. **就地改、记一笔与请求 id。** 就地改、记一笔、语义档的记一笔按输出 16 对待请求 id：同一个请求 id 再提交同样的输入，返回第一次的结果，不因为值已经变了而得到 `value-conflict`；输入与第一次不同时拒收（`request-id-reused`）。比的是调用方给的输入，不是程序合成的写入请求（planned）；读取位置先规整到它所在的线再比（写明那一章讲的线与不写线是同一个输入），对象里键的先后不影响比较（planned）。

25. **一次改几处。**（planned）`editEntries` 收一批对条目的操作（1 到 50 项），合成一个写入请求、发布成一次修订；全部生效或整批拒收（输出 1）。输入：请求 id、写入者、`what`（`edit` 作者保存或 `creative` Agent 的创作修改）、读到的世界版本（只在全部是新建时可以不给）、可选的读取戳、标题与原因、意图（缺省创作修改）、读取位置（缺省最后一章末尾，没有章时是初值）与操作。

    | 操作 | 做什么 | 创作修改 | 剧情变化 |
    |---|---|---|---|
    | `create` | 新建条目（临时 id；名字、种类、分组、上级、出场、马甲、别名、一句话、启用的类型与初值、主文字的块） | 条目对象，排在同层最后 | 同左 |
    | `set`、`replace` | 改一个地址的值；`replace` 是把当时的值里恰好出现一次的 A 换成 B（输出 10） | 照输出 8 的路由；带了读到的值时比（`value-conflict`） | 记一条补丁 |
    | `add`、`note` | 精确档的一次加减、语义档的一句事件 | 不能用（`op-not-in-intent`） | 记一条补丁 |
    | `listAdd`、`listRemove` | 列表加一个元素（id 缺省按 `i` 加序号生成，避开这个列表在初值与全部变更里用过的、这一批里刚分配的；新加的块同样按 `b` 加序号；以引用为键的列表 id 就是被引用条目，不带 `label`，别的列表元素带 `label`）、去掉一个元素 | 加进初值；只去掉完全来自初值、没被变更碰过的（输出 8 的规则），否则 `element-from-change` | 记一条补丁 |
    | `aliases`、`addBlock`、`removeBlock` | 别名的增删、主文字的块的增删 | 同列表 | 记补丁；增块不写插在哪时放在这个位置上最后一块之后 |
    | `component` | 加或去一个模块：加的字段先都是未知（再填上给的）；去掉是标记，数据留着；去掉过的再加是去掉标记。加的时候可以带这个实例自己的字段声明（`declare`，类型要允许实例字段；去掉过的再加时照 `fieldAdd` 加在留着的数据上）；给的初值只能写到这个模块生效的字段（固定的与这一项声明的），写到别的键上 `unknown-field`；去掉时不能带初值与声明 | 条目对象 | 同左 |
    | `fieldAdd`、`fieldRename`、`fieldRemove`、`fieldRestore` | 在一个实例上新增一个字段声明（可带初值）、改显示名、去掉、恢复（[`canon.components`](components.md) 输出 4、22、23）。新增时可以给 id：给了就用它，已经占着时 `id-taken`；没给按显示名生成，避开占着的 | 条目对象 | 同左 |
    | `place` | 移动：上级、分组、种类、同层顺序（放在某项之后取两者的中数，落不进两者之间时拒收 `order-exhausted`，不整层重编号）、出场（planned：先后上的点，[`canon.model`](model.md) 输出 45）、马甲 | 条目对象 | 同左 |
    | `delete`、`restore` | 加墓碑、去墓碑（输出 20） | 条目对象 | 同左 |
    | `layout` | 改一个模块的版式（[`canon.model`](model.md) 输出 38）：`{entry, type, source}`，`source` 规范化后存下（同主文字的块）；写 `null` 是恢复默认：存进类型此刻默认版式的副本，类型没写默认时去掉这一项 | 条目对象 | 不能用（`op-not-in-intent`） |

    - 剧情变化：这一批对已有数据的补丁按操作的顺序合成落点上的一条新剧情变更（`involves` 是涉及的条目），落点与排序键同输出 8；结构的操作（新建、模块、移动、删除与恢复）不分意图。
    - 同一批里两项改同一处，或一个地址在另一个下面（字段与它的元素、元素与它的子字段；删除与恢复是整个条目），拒收（`duplicate-address`）；同一个列表加几项、同一段主文字加几块不算同一处。新建条目时同一个模块类型列两次同样拒收（`duplicate-address`）；两项新建用同一个临时 id 拒收（`id-taken`），不让后一项盖掉前一项。
    - 字段声明的四个操作：指到类型固定的字段拒收（`field-fixed`）；没有这个实例声明、去掉已经去掉的、恢复没去掉的拒收（`field-missing`）；类型不允许实例字段、显示名重复、上限的指向不对分别是 `fields-not-declarable`、`label-taken`、`field-referenced`（[`canon.components`](components.md) 输出 23）；改名、去掉、恢复的地址就是字段的地址，与同一批里对这个字段的别的操作按同一处算（`duplicate-address`）；同一批里新增的字段，初值只能在新增它的那一项里给（`created-in-batch`）。新建条目的 `create` 里，各模块同样可以带 `declare`。
    - 这一批新建的条目、新加的模块、新加的元素，初值只能在建它的那一项里给，后面的项不能再改它（`created-in-batch`）；值里可以写 `{ref: "tmp:…"}` 引用新建的条目，上级也可以写它的临时 id，发布时按 `idMap` 换掉（输出 16）。
    - 主文字的块（planned）：系统不替写入方切块，`create` 的主文字、`addBlock` 与对块的 `set` 给的原文各是一块，里面可以有几段。`addBlock` 的 `after` 写 `null` 是放在最前（两种意图都是），不写是放在最后；同一批里落在同一处的几项按写的先后排。改设定时删初值的块，任何一条线上没撤销的变更碰过它就拒收（`element-from-change`，`reason` 列出变更）：补丁的地址是它，或增块的补丁以它为锚点；初值是各条线共用的。不写 `after` 的与写了的混在一批里时，两种意图排出来的顺序相同（剧情变化里“放在最后”是这个位置上此刻的最后一块之后，算上这一批前面加在末尾的）。还原一次加了初值块的修订时，后面的剧情变更以那一块为地址或锚点的算依赖（输出 12）。已删除的条目上加块、删块拒收（`field-unavailable`，带 `op`）。块的原文没过校验（[`canon.rendering`](rendering.md) 输出 1）时，那条校验细项另带 `op`（第几项）。
    - 版式：地址是 `$component[<类型 id>].layout`，在模块的地址 `$component[<类型 id>]` 下面，同一批里去掉这个模块又写它的版式算同一处（`duplicate-address`）；这一批新加的模块不能改版式（`created-in-batch`：新加时已经带着默认版式）。条目不存在 `not-found`，已删除 `field-unavailable`（带 `op`），类型没登记 `component-unknown`，条目上没有这个模块或已去掉 `element-missing`。超过 5 万个 UTF-16 码元拒收（`block-too-large`）。新写的版式按块过写入检查（[`canon.rendering`](rendering.md) 输出 1，没登记的标签的基线见同一 Spec 输出 24），与这个模块原来存的、类型默认版式里逐字相同的块不查；问题的说明带整段版式里的行与列，路径指到这一项。版式没有读回核对。
    - 读回核对：每项改了值的都在候选世界上读回（剧情变化在新变更之后的那一点，创作修改在读取位置；planned：剧情变化也在读取位置，见输出 8），对不上整批拒收（`result-mismatch`，带序号 `op`）；核对与校验都通过的候选才追加进日志，拒收时日志、版本、请求 id 与事件都不动。
    - 读取戳 `{version, input}`：给了就要求世界版本没变、读取输入的摘要（[`canon.model`](model.md) 输出 36）以 `input` 开头；不满足时整批拒收（`stale-read`），详情列出之间的修订（id、标题、写入者），版本没变而输入变了时写明。在写队列里、判过请求 id 之后比；正文的摘要不比。
    - 数的依据：写入者是 Agent 时，写进初值、这次新写或改了值的精确档的数，依据记作者给的（`initBasis`；Agent 照作者的话给设定填数，开发者 2026-12-02 定）；作者与任务不补，任务写的数照旧要依据（输出 3）。改设定写回某条剧情变更、换掉了那一处的数时（值变了才换，同值写回不动），那一笔的依据一并换成作者给的，不论写入者：原来的依据（例如原文引用）说的是旧数。记账不走 `editEntries`。
    - 失败带序号：项级的失败（`value-conflict`、`accumulated-value`、`incomplete-field`、`field-unavailable`、`result-mismatch`）带 `op`，校验细项的 `path` 写 `ops[2]` 这样的序号。
    - 结果：修订、`idMap`、各项的 `route`（输出 22）、后面改过这些地址的记录。请求 id 按输出 16 对待，比的是调用方给的整份输入。`previewEntries` 收同样的输入，只算不发布，不比读取戳；与随后的写入同一份方案（输出 5）。
    - 就地改、记一笔与语义档的记一笔（输出 8、9、23）是一项操作的批，路由与读回核对相同；各自的请求 id 判断（输出 24）与缺省标题照旧。

26. **先后键的生成**（planned）。依据 [ADR 0073](../../adr/0073-plot-beat-order-is-a-per-line-key.md) 决策 1。
    - 写入请求里的相对位置在发布时换成键（[`canon.model`](model.md) 输出 41）：`{after: X}` 取 X 的键与全书（所有剧情变更，不分线）里比它大的最小键之间的一个新键；`{before: X}` 取全书里比 X 小的最大键与 X 之间；`{edge: "start"}` 在主线上等于写主线视图里先后最早那一条的 `{before}`，在子线上等于 `{after: 切口}`（子线自己的记录只能晚于切口，[`canon.worldlines`](worldlines.md) 输出 3）；`{edge: "end"}` 等于这条变更所在线视图里最晚那一条的 `{after}`；主线视图里一条有先后的也没有时，两者都取全书最大的键之后（全书没有键时取 `V`）。
    - **键怎样生成**：取两个邻居 A、B 之间（没有 A 时下界当作空串，即小数 0；没有 B 时上界当作小数 1）的分数索引：在比 A 大、比 B 小、合乎格式（不以 `0` 结尾）的键里取最短的；最短的有几个时取最接近 A、B 两数中点的那个，一样近时取较小的。所以生成只看两个邻居，预览与发布在同一世界上得到同一个键。
    - 同一请求里几项指向同一个空隙时，按它们在 `puts` 里的先后排，先写的在前。相对位置可以指向同一请求里的变更（临时 id），按指向的先后依次换算；互相指成环、X 不存在或没有先后时拒收（`invalid-at`）。
    - 生成的键不与任何别的剧情变更的键相同；两个合乎格式的不同键之间总有合乎格式的键，生成只在会超过 256 个字符时失败，整次拒收（`order-exhausted`），要写入者换一个位置或先挪开邻居。直接写的键格式不对（含以 `0` 结尾）时拒收（`invalid-at`），与别的剧情变更的键相同时拒收（`order-taken`）。
    - 不整书重排：一次写入只改它写到的剧情变更与本能力按输出 27、28 排或挪的剧情变更的键。

27. **第一次讲到时排先后**（planned）。依据 [ADR 0073](../../adr/0073-plot-beat-order-is-a-per-line-key.md) 决策 2。一次写入让一条剧情变更有了第一条正文或细纲讲述（写入前它一条也没有；读取位置的讲述不算，它的变更在写下时已有先后），而写入后它没有先后时，本能力在同一次修订里给它排先后。它所在的线记作 L：
    - **首选位置**：把这条新讲述放进讲述顺序之前，L 的讲述主序（[`canon.model`](model.md) 输出 43）上、讲述顺序排在这条新讲述之前的讲述所讲的变更里，先后最晚那一条紧后面；没有这样的变更时，排在 L 视图的最前面（同输出 26 的 `{edge: "start"}`，子线上是切口紧后面）。
    - **合法范围**：晚于下界、早于上界。下界是这几样里最晚的一样：它已有先后的普通前因（[`canon.model`](model.md) 输出 39；跨世界线的不比）、它的 `involves` 与参与者的出场点所指的那一拍、L 是子线时 L 的切口。上界是它已有先后的普通后果里最早的那一条。
    - 首选位置在范围里就用它；早于下界时排在下界那一拍紧后面，晚于上界时排在上界那一拍紧前面（键按输出 26 生成）。下界不早于上界时没有合法位置：讲述照写，先后留空，修订的 `impact.unplaced` 记 `{change, reason: "no-legal-position"}`，不挪别的变更。这条讲述的章不在章序里时同样不排，原因是 `chapter-not-in-order`。
    - 一次写入里有几条变更都是第一次讲到时，按各自新讲述的讲述顺序依次排，后排的算首选位置与范围时看得到先排的键。
    - 只排这一次：之后改章序、挪讲述、再讲一次都不改先后。写入请求给了 `at`（剧情插件按一场戏的跨度先算好的）时不排。

28. **因只能早于果，接前因并调整**（planned）。依据 [ADR 0073](../../adr/0073-plot-beat-order-is-a-per-line-key.md) 决策 3 与提案第四部分第 2 节“前因与硬规则”。
    - 写入以后，凡是这次新写或改绑的边、端点的先后或所在线这次变了、端点的“同时”说法这次变了的普通因果边（[`canon.model`](model.md) 输出 39），前因的先后不早于后果就是**倒置**；同一同时组、同一条决策里不同组的候选、没有先后的一端不算。不论两端的生效状态与确定度。
    - **一个前因的挪动组**：取一个前因 C 的全部倒置的边，从这些边的后果起，沿后果的方向（谁以它为普通前因）在各自所在线的视图里走，并带上走到的变更的同时组成员；只收先后不晚于 C 的变更（同时组里晚于 C 的成员不收，也不从它接着走）。收到的变更合成一组，按原来的先后整体挪到 C 紧后面（C 与全书里比 C 大、不在这一组里的最小键之间，键按输出 26 依次生成），组内的相对先后不变。几条倒置共用一个前因时同在一组，没有谁先谁后。
    - **本能力的挪动**：反复取此刻还有倒置的前因里先后最早的那个，挪它的组，直到没有倒置。挪动只把变更往后挪，组里收全了不晚于 C 的后果，所以挪完不产生新的倒置，每一轮去掉 C 的全部倒置，必然结束；挪过的变更后一轮看得到新键，同一条变更可能被挪几次，按最后的键存。
    - **一次写入的步骤**（预览与发布同一套）：先按请求写好各对象，显式的 `at` 照输出 26 换成键，第一次讲到的照输出 27 排；再做本能力的挪动；再按 `adjust.follow` 的先后逐项挪：每项把 `changes` 按写的先后挪到此刻 `after` 紧后面（`after` 可以是刚挪过的变更）；再做一次本能力的挪动（追加的挪动可能造成新的倒置）。两次本能力的挪动挪到的变更合起来是**本能力要挪的变更**；连同 `follow` 挪的，键都写进同一次修订，`impact.moved` 列出它们。
    - 写入请求没带 `adjust`（含 Agent 的批量写、还原的补偿）而第一次本能力的挪动要挪东西（也就是有倒置）时整次拒收（`validation-failed` 的 `causal-inverted`），详情列出每条倒置的边与本能力要挪的变更。
    - 带 `adjust` 的写入是作者显式的“接前因并调整”：本能力在写入队列里按当前版本把上面的步骤重算一遍，本能力要挪的变更与 `adjust.moves` 按集合相同就照挪，不同就整次拒收（`adjust-mismatch`，详情给出重算的结果），要重新预览。`follow` 由写入者负责、照写的做，本能力不判它为什么挪；它的变更要存在、有先后（`invalid-at`），它们与本能力挪的变更都按输出 7 判版本冲突。
    - 挪过先后的变更（本能力挪的与 `follow` 挪的）不算这次改过的变更：不按输出 3 查它们在新先后上套不套得上，挪后让它们或后面的变更套不上的照输出 4 列进带来的变化。
    - 要挪的变更（含 `follow` 的）里有分叉的切口、触发处或结束点时整次拒收（`causal-inverted`，原因 `fork-anchor`）；挪完以后经同时组成环时拒收（`invalid-causal` 的 `cycle`）；挪到已结束的线的结束点之后、或子线的记录挪到切口之前时照 [`canon.worldlines`](worldlines.md) 输出 3 拒收（`line-ended`、`line-out-of-bounds`）；挪的变更连同这次写的对象超过输出 33 的上限时 `too-large`。
    - 预览（输出 5）给出倒置的边、本能力要挪的变更与全部挪后的先后（带了 `follow` 的按它算），带不带 `adjust` 都给；带了 `adjust` 时另写明 `moves` 与重算的合不合。调用方照抄进 `adjust.moves` 再写。
    - 一场戏的跨度、同时组在先后上挨着、挪走以后一场只剩一拍要散场，是剧情插件的规则，本能力不判；剧情插件要跟着挪的（例如挪的那一组落进别的场的跨度时整组挪到那一串之后，[`plot.beats`](../plot/beats.md) 输出 6）写成 `follow`，散场写成同一请求里的记录与标注的改动。

29. **已记账的写入**（planned）。依据 [ADR 0074](../../adr/0074-plot-beat-certainty-replaces-plan-and-written.md) 决策 3。
    - 新建的定了的剧情变更：写入种类是 `opening`、`bookkeeping` 的，以及就地改、记一笔、语义档的记一笔与一次改几处的剧情变化新建的，没写 `booked` 时记为已记账；别的写入新建的照请求写的。
    - 一次写入以后，一条剧情变更定了、没记账、有来源是正文的讲述，而写入前它不是“定了、有来源是正文的讲述”（这次新写了正文讲述或把细纲讲述转成正文，或这次由设想改成定了，含拍板时本能力改的，输出 31）时，本能力在同一次修订里把它记为已记账（“记账”）。作者撤回记账以后，这一拍照旧定了、有正文讲述，之后的写入不再自动记账。
    - 作者“记为已发生”或撤回，就是改 `booked` 的普通写入。设想的变更已记账、已记账的改成设想都拒收（`invalid-certainty`）；这一条与决策的规则（`candidate-certainty`，输出 31）同时违反时只报后者。

30. **讲述的写入**（planned）。
    - **章里第几**：正文与细纲的讲述写入时没给 `order`：能定位到发生点的正文讲述，排在同一章里发生点在它之前的最后一条能定位的正文讲述之后，没有这样的讲述时排在这一章最前（`edge` 为 `start` 的读取位置讲述仍在它前面，输出 8），同一章里排在它后面的讲述的 `order` 各加一（同一次修订里改）；其余（细纲、定位不到的正文）排在同一章已有讲述之后（最大的加一，没有时是 1）。读取位置的讲述按输出 8 排。上限 1 000 000 同样管本能力加一以后的值：写入者给的、或本能力排出、加一以后的 `order` 超过上限时整次拒收（`invalid-telling`，原因 `order-out-of-range`）。旧格式转换时的编号由转换命令定，不走这一条。
    - **细纲转正文**：讲述的来源只能从 `outline` 改成 `chapter`，章不变、id 不变（[`canon.model`](model.md) 输出 25）；改成别的来源、从正文改回细纲、改来源的同时改章，都拒收（`invalid-telling`，原因 `source-change`）。
    - **不给 id 的转正文**：写入请求给一条剧情变更新加一条不带 id 的正文讲述，而按这次请求写完以后，这条变更在同一章里恰好有一条细纲讲述（这次请求原样留着的）时，两条合成一条：留细纲那条的 id 与章里第几，来源、原句与 `nth` 用新的；标注合并，同一种类两边都有时取新写的那条的，别的种类两边的都留。写完以后同一章里有几条细纲讲述时拒收（`telling-ambiguous`，详情列出候选的讲述 id），要写入者给 id；一条也没有时照新建。
    - **正文讲述不换章**：来源是正文的讲述改 `chapter` 拒收（`invalid-telling`，原因 `written-telling-moved`）；同一章里只改 `order` 照常。细纲讲述可以换章。

31. **拍板与重新打开决策**（planned）。决策的几组拍见 [`canon.model`](model.md) 输出 48。
    - 有 `groups` 的决策转成已定时必须有 `chosen`，指向其中一组（否则 `invalid-transition`）；本能力在同一次修订里把选中那一组的变更改成定了，选中的变更有正文讲述的照输出 29 记账。
    - 转回待定（重新打开）时，本能力在同一次修订里把选中那一组的变更改回设想并清空 `chosen`；其中有已记账、或有来源为正文的讲述的变更时拒收（`invalid-transition`，详情列出这几条变更）。
    - 决策各组里的变更（含落选的备选）不能由写入请求直接改确定度，写完以后要与决策状态相合（[`canon.model`](model.md) 输出 48，`candidate-certainty`）；改决策的 `groups`（待定时可以改）把一条变更加进某一组时，它要是设想（`invalid-candidates`）。
    - 本能力这样加的改动记进这次修订的 `ops`，受影响的变更按输出 7 判版本冲突；作者授权的 `binds` 只按请求原样算，不含这些改动（输出 21）。还原这次修订时它们一起恢复。

32. **插件记录的写入**（planned）。插件记录见 [`canon.model`](model.md) 输出 47，引用 `{kind: "record", id}`。
    - 新建用临时 id；`kind` 建了以后不能改。删除是给它加墓碑 `deleted` 的一次修改，可同时写 `mergedInto`；`after` 为空时拒收（`not-deletable`）；恢复是去掉墓碑。还原新建它的修订时它真正删除（输出 20）。
    - 新写或改过的记录：种类已登记且可用（`record-kind-unknown`）、`version` 等于登记的版本（`record-version-unsupported`）、载荷过登记的 schema 且按规范的 JSON 不超过 64 KiB（`record-invalid`）、载荷里声明为引用的路径合乎 [`canon.components`](components.md) 输出 27（`ref-invalid`）；`mergedInto` 只和墓碑同用，指向存在、同种类、没删除、不是自己的记录（`record-invalid`）。种类不可用或版本对不上的记录，写它一律拒收（同一码）。

33. **一次修订的大小**（planned）。一次修订改的对象（新建、修改、删除，含本能力按输出 27、28、30、31 加的）不超过 2000 个；超过时整次拒收（`too-large`，详情写要改几个与上限），不拆成几次写。日志一行另有 [`canon.project`](project.md) 输出 3 的 4 MiB 上限。

## 状态与转换

- 写入请求的结局只有两种：发布（得到修订 id 与版本、新建对象的 id 对照）或拒收（得到失败码与详情）。拒收不改世界、不占版本号。断线时结局未知，按 `requestId` 查（输出 16）。
- 发布按 [`canon.project`](project.md) 的单写者排队；同一时刻只有一次发布在算。预览不排队，读的是它基于的版本。
- 一个预览结果、一个读取结果，都只对它的版本有效；拿旧版本的读取结果去写，按输出 7、8 判冲突。

## 副作用与数据

- 每次发布在世界日志末尾追加一行（[`canon.project`](project.md)）；改动记录就是日志本身，不另存。
- 删除的对象与被覆盖的旧值留在日志里，还原要用。彻底清除不在第一版。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `validation-failed` | 校验不过，详情逐条列出（`entry-missing`、`not-appeared`、`component-disabled`、`unknown-field`、`type-mismatch`、`constraint-violated`、`number-out-of-range`、`invalid-asset-path`、`element-missing`、`quote-not-found`、`number-without-basis`、`basis-mismatch`、`invalid-line`、`invalid-link`（planned：删除）、`invalid-causal`（planned）、`causal-inverted`、`invalid-at`、`order-taken`、`invalid-change`、`invalid-certainty`、`invalid-point`、`invalid-candidates`、`candidate-certainty`、`telling-ambiguous`、`record-kind-unknown`、`record-version-unsupported`、`record-invalid`（这一串 planned，输出 3、26 到 32）、`invalid-tree`、`id-taken`、`not-found`、`unknown-value`、`carried-value`、`component-unknown`、`component-version-unsupported`、`field-redeclare-mismatch`、`invalid-telling`、`ref-invalid`、`mark-kind-unknown`、`mark-version-unsupported`、`mark-invalid`、`invalid-cast`、`narration-with-patches`、`narration-without-telling`、`invalid-about`、`invalid-transition`、`replace-not-found`、`replace-not-unique`，一次改几处的 `duplicate-address`、`element-from-change`、`created-in-batch`、`op-not-in-intent`、`order-exhausted`，以及 [`canon.rendering`](rendering.md) 的 MDX 问题与 [`canon.worldlines`](worldlines.md) 的线的问题） | 按详情改请求 |
| `author-source-required` | 决策的转换或修改需要作者来源，请求里没有；详情列出需要的每一项 `{decision, transition, fields}` | 请作者在对话里说或在界面上确认，再带宿主签发的来源写 |
| `author-source-invalid` | 带的作者来源校验不通过（签名不对、`binds` 与实际不一致、宿主没提供校验） | 不要自己造来源；按上一行重新取 |
| `source-not-writable` | 写入请求改了决策上存的出处 `source` | 出处不能直接写；要授权就放进 `authorizations` |
| `version-conflict` | 要改的对象在读取之后被改过 | 重读，看过当前值后再写 |
| `value-conflict` | 就地改或回写时，读到的值已经不是现在算出的值 | 重读再改 |
| `accumulated-value` | 就地改了一个几笔累出来的数，或有事件的语义档 | 改其中一笔，或记一笔 |
| `incomplete-field` | 以创作修改改不完整的字段 | 先处理根因，或以剧情变化赋值 |
| `field-unavailable` | 改的字段在这个位置没启用、已去掉、只读或类型不在 | 先启用、加回或换回插件 |
| `intent-not-allowed` | 在初值上记剧情变化 | 改成创作修改，或换位置 |
| `result-mismatch` | 发布后的值不等于调用方要的值 | 看说明，换一条记录改 |
| `replace-not-found`、`replace-not-unique` | `replaceOnce` 的 A 没找到或不唯一 | 给更长、唯一的 A |
| `has-dependents` | 还原的修订有依赖 | 连同依赖一起还原，或不还原 |
| `not-revertable` | 章序调整不能还原 | 在活页夹里改章序 |
| `request-id-reused` | 同一个请求 id 带了不同的内容 | 换一个请求 id |
| `stale-read` | 一次改几处带的读取戳过期：之间有新修订，或读取的输入变了（输出 25） | 重读再写 |
| `not-deletable` | 删除条目或剧情变更 | 条目加墓碑，剧情变更撤销 |
| `adjust-mismatch`（planned） | 带 `adjust` 的写入，按当前版本重算的本能力要挪的剧情变更与 `adjust.moves` 不同（输出 28）；详情给出重算的结果 | 重新预览，看过以后带新的列表再写 |
| `too-large`（planned） | 一次修订要改的对象超过 2000 个（输出 33） | 分成几次各自完整的写入，或缩小这次改动 |
| `order-exhausted`（planned：另用于先后键） | 生成的先后键会超过 256 个字符（输出 26） | 换一个位置，或先挪开相邻的拍 |

## 边界与兼容

- 公开接口：写入请求与修订的形状（修订存进世界日志）、失败码与详情的形状（码、对象、路径、说明）。
- 修订里未知的字段原样保留。新增的 `what` 种类对旧读者显示为“其它”。

## 验收与 Smoke

1. **两人同时改。** 作者与 Agent 都在版本 10 读了星瑕。Agent 先改了星瑕的外观（版本 11）；作者接着保存星瑕的存款（基于 10）：存款这次只改星瑕，星瑕在 11 被改过，作者得到 `version-conflict`，详情给出外观的当前值。作者若改的是星瑾，不冲突，正常发布为版本 12。
2. **就地改。** 第 45 章“染成黑色”设了发色。作者在第 50 章末尾把发色改成“深棕”：改的是第 45 章那条变更的补丁，初值不动，第 44 章末尾仍是银白。作者在第 50 章把存款从 41800 改成 41000：存款初值之后有几笔加减，得到 `accumulated-value` 与来历；勾“剧情变化”后在第 50 章末尾记一条 −800。（planned）这条 −800 带一条第 50 章、`edge` 为 `end` 的界面讲述，读回核对在第 50 章末尾读，得到 41000；不带请求 id 重发同样的输入时读到的值已是 41000，得到 `value-conflict`。
3. **还原与依赖。** 第 3 章的记账（修订 A）新建了“守护之星”，第 4 章的记账（修订 B）给它加了一条持有记录。还原 A 得到 `has-dependents`，列出 B；请求连同 B 一起还原：一次补偿修订，B 的记录与 A 的条目一起消失；再还原这次补偿，两者都回来。
4. **预览就是回执。** 记账先预览再发布，中间没有别的修订：预览里的“带来的变化”与发布后修订里存的逐字相同。
5. **数的依据。** Agent 记“花了两千”，补丁 −2000，讲述原句含“两千”：通过。原句写“三千五”、补丁 −3500：通过。原句里没有这个数、也没标估计：`validation-failed`，`number-without-basis`。
6. **断线重试。** 发布时连接断了，调用方不知道成没成：按请求 id 查，已发布就拿到那次修订；再提交同一个请求不会多出一次修订。
7. **作者来源。** Agent 带一个自己拼的 `source`（签名不对）把决策转成已定：`author-source-invalid`，世界不变。Agent 把一份为“决策 A 定为结论 X”签发的合法来源，原样附到决策 B 上、或把 A 的结论改成 Y、或用在另一次请求里，或同一个 `requestId` 下只把新建的 `tmp:k` 的内容换掉：都是 `author-source-invalid`。还原一次改过两条已定决策的修订：先预览这次还原，按列出的两项签发，再带授权还原成功。同一请求里新建知识点 `tmp:k` 与挂在它上面的已定决策 `tmp:d`，来源按请求原样签：发布成功。之后 Agent 取出这条决策重新打开后的整份对象、只改候选写回：不需要来源，出处不变。宿主按作者的一条消息签发来源后，同一请求发布成功，改动记录里这次修订带着来源；之后 Agent 不带来源还原这次修订：`author-source-required`；作者带来源还原，决策回到待定。
8. **预览与写入一致。** 存款只在初值设过：`previewEdit` 改成 30000、意图是创作修改，`route` 是 `init`，预览的操作只有条目初值这一个字段；随后用同样的输入 `editInPlace`，修订的操作与带来的变化与预览相同（planned）。存款是初值加三笔加减：同样的预览得到 `accumulated-value`。意图是剧情变化、位置是第 3 章末尾：`route` 是在第 3 章最后新记一条变更（planned）。对语义档的“现在的态度”在第 2 章末尾 `recordNote` 一句“把卡推了回去”：多一条第 2 章最后的变更，字段多一条事件；位置是初值时得到 `intent-not-allowed`（planned：位置是初值 `initial` 时才是；第 2 章末尾换算出初值点时照常记下，见场景 12）。就地改成功以后，用同一个请求 id 与同样的输入再提交一次：返回第一次的修订，不多出修订；换一个新值再用这个请求 id 得到 `request-id-reused`。存款是几笔累出来的：读出“订蛋糕”那条变更，把它的 −300 改成 −2000，照普通写入预览与发布，第 2 章末尾的存款少 1700；读出以后别的修订改过这条变更，发布得到 `version-conflict`。
9. **接前因并调整**（planned）。主线上 B 的先后早于 A，B 后面还有以 B 为前因的 B2（先后也早于 A），与 B 写成同时的 B′（先后也早于 A；同时组里晚于 A 的成员不挪）。Agent 给 B 接上前因 A 的普通写入：整次拒收 `causal-inverted`，详情列出 A→B 与要挪的 B、B′、B2。作者在界面上“接前因并调整”：预览列出这三条与挪后的先后；带 `adjust` 写入，三条整体挪到 A 紧后面，相对先后不变，`impact.moved` 列出它们；之间别的修订又给 B 加了一个后果 B3（先后也早于 A）时，同样的 `adjust` 得到 `adjust-mismatch`。要挪的变更里有一条分叉的切口时拒收（原因 `fork-anchor`）。同一次写入给 B 与另一拍 D（也早于 A）都接上前因 A：两条倒置共用 A，B、B′、B2、D 按原来的先后一起挪到 A 紧后面，与两条边在请求里的先后无关。剧情插件发现挪过去的 B 落在一场戏 S（两拍 S1、S2）的跨度里，带 `follow: [{changes: [S1, S2], after: B2}]` 预览：S1、S2 排在 B2 之后；S1 的后果 S3 原来排在 S1 与 A 之间、现在早于 S1，第二次本能力的挪动把 S3 挪到 S1 紧后面，预览的本能力要挪的变更多了 S3；照抄这份 `moves` 与 `follow` 写入成功。
10. **第一次讲到时排先后**（planned）。新书规划：三拍都没有先后。作者把第一拍讲进第 1 章（细纲讲述）：它排在主线最前面；第二拍讲进第 2 章：排在第一拍紧后面；第三拍以第二拍为后果、讲进第 1 章第一拍之前：首选位置是视图最前面，早于上界（第二拍），用它。再建一拍 D，前因是第二拍、后果是第一拍、讲进第 3 章：下界不早于上界，讲述照写，D 没有先后，`impact.unplaced` 写 `no-legal-position`。之后把第 3 章挪到第 1 章之前（改章序）：已排的先后都不变。
11. **细纲转正文**（planned）。一拍在第 5 章有一条细纲讲述（`order` 2）。记账写正文时给这一拍加一条不带 id 的正文讲述：合成一条，讲述 id 与 `order` 不变，来源变成正文，这一拍记为已记账。同一拍在第 5 章有两条细纲讲述时同样的写入被拒（`telling-ambiguous`，列出两条 id）。把这条已写的讲述改到第 6 章：拒收（`invalid-telling`，`written-telling-moved`）。

12. **新书第一次记一笔**（planned）。只有两章、一拍也没讲过的新书，作者在第 1 章末尾记一笔存款 +100：第 1 章末尾换算出初值点，新变更排在主线视图最前面，带一条第 1 章、`edge` 为 `end` 的界面讲述并入主序；第 1 章末尾读回得到 +100 以后的值，第 1 章开头仍是初值。读取位置写 `initial` 时同样的剧情变化得到 `intent-not-allowed`。在一条还没讲过任何拍的子线上第 3 章末尾记一笔：新变更排在切口紧后面，不越界。
13. **还原被后来的写入挡住**（planned）。修订 R1 以“接前因并调整”把 B2 挪到 C 之后；之后修订 R3 给 B2 接上前因 H（H 的先后在 B2 的旧位置与新位置之间）。单独还原 R1：B2 回到旧位置会早于 H，整次拒收（`causal-inverted`），细项的 `blockedBy` 列出 R3；先还原 R3（或解除 H→B2）再还原 R1，成功。拍板修订 R 把一组设想拍改成定了，之后其中一拍讲进正文、自动记账：单独还原 R 得到 `invalid-certainty`；作者先撤回那一拍的记账，再带作者来源还原 R（输出 21），决策回到待定、那组拍回到设想。

Smoke：不适用——本能力没有独立的运行入口，由 [`canon.project`](project.md) 的 Smoke 一并覆盖。

## 实现合同

- **公开入口**：`@notnotype/nb-canon`：`World`（`publish`、`preview`、`revert`、`previewRevert`、`reorder`、`dependents`、`requested`）、`WriteRequestSchema`、`RevisionSchema`、`WriteFailure`、`WriteResult`、`editInPlace`、`recordDelta`、`replaceOnce`、`editEntries`、`previewEntries`、`EntryEdits`、`EntryOp`、`authorizationBinds`；`@notnotype/nb-canon/node` 的 `WorldService`；应用侧 `canonWorldContract` 的同名方法。
- **owner 与依赖方向**：`World` 持有写入校验、冲突、带来的变化、还原与依赖、作者授权的核对；`WorldService` 持有排队、落盘与独占（[`canon.project`](project.md)）；宿主注入时钟、摘要与作者来源的签名校验，并签发来源。`nb-canon` 只校验授权，不签发；不依赖应用包。
- **关键不变量**：
  - 一个写入请求要么整个发布、版本加一，要么整个拒收、世界不变、不占版本号（输出 1）：[`revisions.test.ts`](../../../packages/nb-canon/tests/revisions.test.ts)“失败的请求不改世界、不占版本号”。
  - 版本冲突按对象判，没被改过的对象即使世界版本前进了也不冲突（输出 7）：[`revisions.test.ts`](../../../packages/nb-canon/tests/revisions.test.ts)“两人同时改：改过的对象报冲突并给出当前值，没改过的对象不冲突”。
  - 同一个请求 id 最多发布一次，内容不同拒收，重放日志后同样成立（输出 16）：[`revisions.test.ts`](../../../packages/nb-canon/tests/revisions.test.ts)“同一个请求 id 再提交返回第一次的结果，不多出修订；内容不同得到 request-id-reused；重放后照样”。
  - 还原是发布一次补偿修订；有依赖时不单独还原，补偿本身可以再还原（输出 11、12）：[`revisions.test.ts`](../../../packages/nb-canon/tests/revisions.test.ts)“还原新建条目的修订：后面引用了它的修订是依赖，不单独还原；连同依赖一起还原后都消失，再还原补偿又回来”。
  - 作者来源的 `binds` 由内核比对，不信宿主的校验结果（输出 21）：[`decisions.test.ts`](../../../packages/nb-canon/tests/decisions.test.ts)“签名校验对什么都答通过时，挪到另一条决策照样被拒：binds 是内核比的；没有校验时一律不通过；用不上的、重复的授权都拒收”。

## 证据

- 批准依据：[作者视角的世界引擎内核（第一版）](../../proposals/world-engine-kernel.md)第四部分第 5、8 节；[ADR 0037](../../adr/0037-world-engine-story-change-log.md)；[ADR 0039](../../adr/0039-world-engine-segmented-revision-log.md)；w00039 Work README 决定表 2026-11-02（修订只存变了的字段、带来的变化在发布时算好存进修订、几笔累出来的数不直接改、有依赖时不单独还原）；剧情侧：作者视角的世界引擎：剧情侧（第一版）（`docs/proposals/world-engine-plot-side.md`）第四部分第 4、11 节；ADR 0041（`docs/adr/0041-world-engine-kernel-mechanisms-plot-plugin-semantics.md`）。开发者 2026-11-06 批准晋升为 `implemented`。planned 条目的依据：[作者视角的世界引擎：剧情侧第二版](../../proposals/world-engine-plot-beats.md)（2026-12-16 接受）第四部分第 2 节、第五部分与第七部分的结论；[ADR 0073](../../adr/0073-plot-beat-order-is-a-per-line-key.md)；[ADR 0074](../../adr/0074-plot-beat-certainty-replaces-plan-and-written.md)。
- 实现入口：[`world.ts`](../../../packages/nb-canon/src/world/world.ts)、[`entry-edits.ts`](../../../packages/nb-canon/src/world/entry-edits.ts)（一次改几处，就地改的路由与读回核对也在这里）、[`edits.ts`](../../../packages/nb-canon/src/world/edits.ts)、[`authorization.ts`](../../../packages/nb-canon/src/world/authorization.ts)
- 合同测试：[`revisions.test.ts`](../../../packages/nb-canon/tests/revisions.test.ts)（真实 `World` 与真实登记，日志靠真实重放）、[`edits.test.ts`](../../../packages/nb-canon/tests/edits.test.ts)、[`entry-edits.test.ts`](../../../packages/nb-canon/tests/entry-edits.test.ts)（输出 25）、[`edits-differential.test.ts`](../../../packages/nb-canon/tests/edits-differential.test.ts)（单项入口与 t37 之前的实现逐字相同，有意不同的三处另写断言）、[`decisions.test.ts`](../../../packages/nb-canon/tests/decisions.test.ts)
- Smoke：不适用——没有独立的运行入口，由 [`canon.project`](project.md) 的 Smoke 一并覆盖。
