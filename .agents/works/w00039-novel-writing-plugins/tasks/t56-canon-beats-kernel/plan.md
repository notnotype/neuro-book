# t56 实施计划：nb-canon 第二版内核

各片细节在 [`plan/`](plan/)：派子代理时给它本文与它那一片。审查（Sonnet 快速审查，15 条）的处理记在 [`evidences/plan-review-handling.md`](evidences/plan-review-handling.md)。

## Context

**为什么做**：剧情侧第二版提案（[`world-engine-plot-beats.md`](../../../../../docs/proposals/world-engine-plot-beats.md)，2026-12-16 接受）把剧情变更改成“拍”：从设想到定了到写了是同一个对象，先后是全书一个字符串键，章只属于讲述。t55 已按它改完内核七份 Spec（提交 `56cd3ffbc`，planned 条目），本 Task 把内核改过去，给 t58（剧情插件）、t59、t60（界面）打底。

**依据**：Spec `docs/specs/canon/` 的 model、revisions、worldlines、time、project、components、agent-tools 里的 planned 条目（t55 的改动 `git diff 2d3ebca7d 56cd3ffbc -- docs/specs/canon`，另加本计划审查后对先后键的改动）；[ADR 0073](../../../../../docs/adr/0073-plot-beat-order-is-a-per-line-key.md)（先后键、第一次讲到时排、因早于果、讲述主序换算）、[ADR 0074](../../../../../docs/adr/0074-plot-beat-certainty-replaces-plan-and-written.md)（确定度与已记账取代计划与已写）；[待确认清单](../../pending-confirmations.md) 2026-12-16 t55 各行（名字与上界、自动记账、`adjust`、点落空、插件记录、格式拒开、读取位置的讲述）。

**开发者已定**：十条待定项按推荐，“审查完直接实施”；先后键用分数索引字符串；旧格式 1、2 拒开，转换命令另立、不进插件业务代码（仓库规矩：兼容旧设计的数据迁移不写进插件业务代码）。审查 R1 之后主会话定：键的格式与生成改用 `fractional-indexing` 的方案（整数头加小数部分），Spec model 输出 41、revisions 输出 26 已随之改（见“技术选型”）。

**范围**：nb-canon 包，与应用 canon 插件的服务、写入、读取、Agent 工具、测试支撑、开发样例与作者界面的最小跟进。不做剧情插件语义（t58）、剧情界面（t59、t60）、中文时间读法与“第 N 天”的写法（t57）、旧格式转换命令（见下）。

**工作方式**：worktree `.worktree/w00039-t56-canon-beats-kernel`，分支 `feat/w00039-t56-canon-beats-kernel`；Spec 与 Task 记录只在主工作区改。按片提交，每片收尾时本片的验证命令全过才提交。

**分支与合入（要开发者点头的一项）**：新形状去掉 `kind`、`links`、`lines` 与安放，剧情插件有约 70 个文件、旧故事编排界面十来个文件按旧形状读写（`grep -rlE 'kind: "plan"|fulfills|Placement' packages/neuro-book/src/plugins/plot`）。推荐 t56 不单独合入 master：t58 接着在同一分支上做，t58 收口后一起合入（先例：2026-11-02 到 11-06 内核分支在 t29、t33、t34 期间不合）。理由：剧情插件的这些代码 t58 要按新语义重写，t56 先机械改一遍会被整体丢掉；而单独合入会让 master 上剧情插件与旧编排界面坏掉、且没有转换命令时旧世界打不开。代价：分支存活到 t58 结束，t56 收口的门禁只覆盖 nb-canon 与 canon 插件，剧情插件在分支上的类型错误与失败按清单豁免（“验证”一节）。不同意时的备选：t56 末尾加一片“剧情插件编译跟进”，机械改到能编译、按新语义删改失效的测试，约为第 8 片的工作量。

**转换命令另开 Task，不放 t56 末片**：它要把 `lines` 转成剧情插件的标签记录与标注（种类 `nbook.plot.label`、标注 `labels`，t58 才定形）；要一个格式 2 的读取器与旧全序，而新内核刻意不留旧读取；提案的对应表里兑现链合并、拆出改指有推断的成分，要先写转换的 Spec。建议在 t58 之后开“世界日志格式 2 到 3 的转换命令”，排在下一次发版之前：没有它，带 t56 的版本会让已有用户的世界打不开。

## 技术选型

| 问题 | 选用 | 理由 | 否决 |
|---|---|---|---|
| 先后键的格式与生成（model 输出 41、revisions 输出 26） | npm `fractional-indexing` 4.0.0（rocicorp，CC0，零依赖，纯 ESM；进 nb-canon 的 `dependencies`，写死版本）；`src/order/keys.ts` 包一层 | 往后追加、往前插都只让整数部分变长：实测各 2 万次最长 4 个字符（`c4BZ`、`XvoR`）；生成只看两个邻居 | 自写 BigInt“最短且最接近中点”的纯小数键（原计划与原 Spec）：顺序追加线性变长，约 1536 次超过 256 个字符（审查 R1） |
| 讲述主序（model 输出 43） | 自写耐心排序加上界二分，O(n log n)；参照原型 `story-beat-telling.ts` 的 `flashbacks` | 不降、同值不会并列在同一位置，所以“每个长度取末元素最小的那条、前驱取当时的末元素”正好等于 Spec 的“从结尾往前逐条比”；性质测试拿暴力枚举对照 | 无现成库值得引入 |
| 同时组 | 自写并查集 | 十几行 | — |
| 性质测试 | 仓库已有的 `fast-check` | 已是 nb-canon 的开发依赖 | — |

**之前否掉这个库的三条理由现在不成立**：一，格式（键带整数头、第一个键 `a0` 以 `0` 结尾）：Spec 已按库的格式改写，只有小数部分不以 `0` 结尾；二，没有长度上限、`midpoint` 不导出：上限由 `keys.ts` 包一层查，两键之间用 `generateKeyBetween`、同一空隙几项用 `generateNKeysBetween`，用不着 `midpoint`；三，平局规则（`1`、`4` 之间给 `3`）：Spec 不再规定“最接近中点、平局取小”，例子按库的实际输出写（在仓库外临时目录装 4.0.0 跑过）。

**包一层要补的（库不管）**：库的校验不查字符集（实测把 `a0#` 当合法邻居），校验函数也不导出，所以 `isValidKey` 自写，照 model 输出 41 逐条查；库遇到颠倒的两个邻居会悄悄交换、相等时抛错，`keyBetween` 只收全书有序数组里相邻的两个键并先断言 A < B；库没有上限，生成结果（N 项里任何一项）超过 256 个字符时返回 `order-exhausted`；库抛错只会因为违反前两条，按程序错误处理，不转成失败码。

原型（t54 草稿）只作算法参照：它用浮点键与整书重排，`placeOnFirstTelling` 的落点规则与 Spec 输出 27 不同，按重写估。

## 关键设计

### `packages/nb-canon/src/core/schema.ts`（第 1 片）

`StoryChangeSchema` 去掉 `kind`、`links`、`lines` 与安放；加 `certainty?: "idea"`（定了省略）、`booked?: true`、`at?: 键`、`line?`、`description?`；`causedBy` 改成 `{change, note?}[]`，去掉与 `standalone` 的互斥。存下的 `at` 只是键；写入请求里剧情变更的 `at` 另有请求侧的联合（键，或第 2 片起的 `{after}`、`{before}`、`{edge}`），发布时在形状校验之前换成键（第 2 片）。`TellingSchema` 加 `order?`、`edge?`。核对点 `place`、条目 `appears` 改成 `PointSchema`（`{kind: initial|before|after, change?, line?}`）。`ReadPositionSchema` 加 `before`、`after`。决策加 `groups?`、`chosen?`。时间说法加 `{kind: "quote", quote, basis}`。`ImpactSchema` 去掉 `rekeyed`，加 `moved`、`unplaced`。上界常量集中在一个文件（`core/limits.ts`）：200、20 000、1000、100、256、1 000 000、64 KiB、20 组、100 拍、2000 对象。`PlacementSchema`、`placementRank`、`positionRank`、`time/prehistory.ts` 删除。插件记录（`ObjectKindSchema` 的 `record`、`RecordSchema` 与按种类穷举的 `TABLE`、`OBJECT_SCHEMAS`、id 前缀）整体在第 5 片加，只加枚举会让穷举的表编译不过。

### `packages/nb-canon/src/order/`（新目录，第 1 片起）

- `keys.ts`：`keyBetween(a: string | null, b: string | null): string | "order-exhausted"`、`keysBetween(a, b, n): string[] | "order-exhausted"`、`isValidKey(key): boolean`，包法见“技术选型”。
- `key-index.ts`：全书剧情变更的键排好的数组（`[键, 变更 id]`，键相同按 id 数值），`prev(key)`、`next(key)`、写时复制、二分插入删除；挂在世界上随发布更新。第 1 片就要：就地改的落点要“全书里比 X 大的最小键”。
- `rekey.ts`（第 2 片）：局部重键（revisions 输出 26），`placeInGap(index, gapLo, gapHi, n)` 给出这批新键，长于 24 时取段重新生成，返回 `{keys, rekeyed: [变更 id, 新键][]} | "order-exhausted"`；纯函数，只读 `key-index`，细节见 [s2](plan/s2-ordering-writes.md)。预解析、第一次讲到时排先后与挪动三处生成键都走它，不直接调 `keysBetween`。
- `points.ts`：存下的点与读取用的点同一形状；引擎内部解析成可比较的四元组 `[键, 所指变更 id, 侧, 自己的 id]`。侧：“之前” −1，变更自身 0，“之后” +1，带过去的合成事件 +2（在切口之后、“切口之后”的核对点之后；核对点与合成事件的 id 不在同一编号空间，不能靠第 4 项分先后）。`resolvePoint(view, point)` 给出四元组或 `{lost: "unordered" | "not-in-view"}`；所指变更从线视图的全部记录取，不按模式成员取（输出 45：待定、设想不让点落空）。
- `groups.ts`：同时组（输出 42），判据照字面：说法是 `after`，`edge` 缺省或 `"start"`，`gap` 不是 `{word}` 且 `min`、`max` 都显式写成 0（缺省的不算，词表映射到零的词也不算），`of` 在线视图里有先后、不是 `undone`。
- `main-order.ts`：`mainOrder(view, chapters, groups)` 给出 `resolve(position) → 点 | "chapter-not-found" | "position-invalid"`、`chapterStart/End(ch)`、`classify(telling)`（主序、补叙、预叙、并入与否）。最长不降串的比较用同时组里最小的键；各章末尾的“前缀最大”与各章开头的“最早那一条”用变更自己的键（输出 44 说的是那条变更的先后）。各扫一遍。只读讲述、变更与章序，不读正文。
- 缓存挂在线视图上、按世界版本与章序，失效后整份重建，不做增量（约 2 万条讲述，估几毫秒；第 1 片量基线，第 4 片量完整路径）。

### `packages/nb-canon/src/engine/`（第 1 片）

引擎只认点，不再认章序：`entry`、`origins`、`pending` 等的位置参数换成已解析的点，`ChapterOrder` 从 `EngineInputs` 去掉（引擎内仍要章序的“本章涉及的条目”与待处理排序改由调用方给）。事件只收有键的成员（输出 40），按四元组排序；`OrderTie.version` 去掉。按计划模式：成员不再随位置变，删掉 `includedPlans`、`progressAt`、按集合缓存的 8 份覆盖层，改为每条线最多一份计划快照，第一次按计划读时在实际快照上以“定了、生效、没记账、有键”的变更为插入事件跑一次 `recompute`；发布时只累积改动，下次按计划读时合并重算。新增反查表“变更 → 指向它的核对点与出场”：被指的变更改键、失去键、离开视图、改确定度时，这些核对点与条目从新旧两点较早者起变脏（独立设计子代理指出的最易漏处）。`reference.ts` 同步改，`tests/differential.test.ts` 的生成器加入挪键、去键、改确定度与已记账、改章序。章序变化只让主序重算，不再整本重建引擎。

### `packages/nb-canon/src/world/`（第 1 到 6 片）

发布流程（`World.#publish`）改成三段，预览与发布同一套：

1. **预解析**（第 2 片，`world/ordering.ts`）：临时 id 换成正式 id 之后、逐项 `fillDefaults` 与形状校验之前，把请求里的相对 `at` 换成键。先把显式键放进 `key-index` 的写时副本（`invalid-at`、`order-taken`）；再按轮换算：每轮取锚点已有键的项，按（下邻居，上邻居）分组，同一空隙几项按 `puts` 先后用 `keysBetween` 一起生成（一批里有长于 24 的就走局部重键，见 [s2](plan/s2-ordering-writes.md)，重键改到的已有变更记下来留给派生段的 `#derive`）；锚点是同请求里还没键的项的留到下一轮；一轮没有进展而仍有剩下的，就是成环或锚点没有先后，拒收 `invalid-at`。现有代码在 `fillDefaults` 之后立刻做形状校验（`world.ts` 的 puts 循环），相对位置留到后面会被当作 `type-mismatch`。
2. **写好各对象**：现有的 `fillDefaults`、形状校验、版本冲突与 `ops`。
3. **派生改动**（顺序照 revisions 输出 28 的“一次写入的步骤”）：讲述的章里第几与细纲转正文（输出 30）→ 决策拍板与重新打开改候选拍的确定度（输出 31）→ 第一次讲到时排先后（输出 27）→ 本能力的挪动、`adjust.follow`、再挪一次（输出 28）→ 核对点没给 `place` 的缺省位置与 `invalid-point`（model 输出 45 第三条；放在所有键定下之后，主序按最终的键算）→ 自动记账（输出 29）→ 派生对象的版本冲突（见下）→ 修订大小（输出 33）。

派生改动可能落在请求没写到的对象上：把现有 `#rewriteChange` 换成通用的 `#derive(ref, after)`，不在 `ops` 里的追加 `modify` 并记进 `changed`。现有实现对不在 `ops` 里的对象 `findIndex` 得 −1：改前改后相同时 `ops.splice(-1, 1)` 会删掉最后一项无关的操作，不同时 `ops[-1] = …` 写到数组外；`#derive` 的单测覆盖“对象不在 `ops` 里且改前改后相同”不误删别的操作。**派生对象的版本冲突**：现有冲突检查在 puts 循环里按 `index.touched` 与 `baseVersion` 比，派生对象那时还没算出来；派生段结束后对“派生改到、不在 puts 里”的对象再查一次，失败结构沿用现有的（`changed: true`，`current` 是当前值，再补上 puts 里的项）。

新模块：`world/ordering.ts`（预解析、第一次讲到、挪动组）、`world/telling-writes.ts`、`world/certainty.ts`（记账与决策组）、`world/records.ts`、`world/revert-guard.ts`（还原补偿守的规则与 `blockedBy`，revisions 输出 11）。`blockedBy` 不靠 `index.touched`（它只记每个对象最后一次改动的版本，而且可能就是被还原的那次）：补偿失败时从被还原修订的版本之后往后扫修订表的 `ops`，收集改过另一端对象（及它所在决策、分叉）的修订，从新到旧；只在补偿失败时算。`world/blast.ts` 第 1 片先删掉计划进展与计划两项（`engine.progress`、`kind === "plan"`），第 6 片按 worldlines 输出 10 补新字段。已写或计划的分支判断（`keptAsWritten`、`toleratedPatches`、出场与套上的写入时检查）全部改按“定了、已记账、有先后”。

### `packages/nb-canon/src/lines/`、`world/forks.ts`、`world/line-rules.ts`（第 6 片）

线的存在不分模式；去掉计划线、`line-planned`、`plan-not-visible`、`binder-line-planned`；子线只继承切口之前（按键），没有先后的父线变更不进子线；越界按键判；分叉校验按“定了、有先后”；`affectedLines` 按已记账判实际结果；预览新建分叉时列出父线切口之后没有带章讲述的拍（worldlines 输出 20）。

### `packages/nb-canon/src/time/` 与 `packages/nb-time/src/`（第 1 片）

网络的事件改按模式成员取（time 输出 1、17）；“先后与时间对不上”按键，同一同时组的两件不比（time 输出 5，`placementMismatches` 加可选的“同组”判断，码不变）；只有原话的说法 `quote` 加在 `nb-time/src/statements.ts` 与校验里、不进网络（time 输出 9、18）。t57 并行改 nb-time：`quote` 的形状、校验与不进网络归 t56，t57 的读法只产出说法、不改这两处；`dayOne` 的存取与 `calendar-invalid` 归 t56（第 7 片），读法与查询结果里“第 N 天”的写法归 t57。

### `packages/nb-canon/src/node/`、`src/service/`（第 1、7、8 片）

`LOG_FORMAT` 改 3（第 1 片；在第 7 片之前旧格式暂走现有“不认识的格式只读”）。第 7 片加“需要转换”状态：打开时遇格式 1、2 不重放，除 `status` 以外都得 `world-format-outdated`（详情写格式、段与行），不发章序调整、不写诊断以外的任何文件；锁照现有打开路径在读完后释放。服务的读取改按点：`pending` 分组缓存的键用换算后的点，不用原始位置（`before`、`after` 与章位置可能落到同一点）。`changes` 的筛选与顺序（project 输出 31、37）、`tellings` 带线与主序分类、`presence` 按两点、视图令牌按点、`lines` 只给一个存在、`records` 读方法在第 8 片。

### `packages/neuro-book/src/plugins/canon/`（第 1、5、8 片）

第 1 片只做测试支撑跟进：`testing/world-fixtures.ts` 等、`scripts/perf/canon-scale.ts` 换新形状。第 5 片加贡献点 `canon.records`（`backend/points.ts` 照 `canon.marks` 的做法）。第 8 片：远程合同 `nbook.canon/world` 升到 3（`shared/contracts.ts`）；Agent 工具 `agent-orchestration.ts` 的 `changes`、`writeChanges`（含 `createRecord` 等四种）、`records`，`agent-core.ts` 的 `at` 认 `{before}`、`{after}`，说明 `shared/agent-object-docs.ts`；删去旧因果提示 `shared/causal.ts`（`unlinked`、`dangling`、`inverted` 不再有；`causal` 筛选留一个由剧情插件登记的判断入口，未登记时 `bad-edit`，t58 接上）；作者界面最小跟进（标记“设想、未发生”、位置按“一拍的章”、点落空的待处理），开发样例 `src/server/dev/xingxia*.ts` 直接按新形状写（不写转换代码）。

## Spec 与文档改动

- 先后键：model 输出 41（格式：整数头加小数部分）与 revisions 输出 26（生成、同一空隙几项一起生成、`invalid-at` 的格式细项）已按审查 R1 在主工作区改好（2026-12-16）。
- revisions 输出 28 已补（2026-12-16）：`adjust.follow` 一项的 `after` 出现在它自己的 `changes` 里、或 `changes` 有重复时拒收 `invalid-at`（审查 R15）。
- 局部重键已写进 revisions 输出 26（触发、取段、`impact.rekeyed`、版本冲突与还原、`order-exhausted`），连带输出 11、12、33、失败表、场景 14 与 model 输出 41（2026-12-16，见“不做与风险”的长键）。
- 实现中发现的出入按“交回摘要”里列的几处先在主工作区改 Spec 再实现（worldlines 输出 6 带过去的事件在先后上的位置与来历里的 `key`）。实现完成后各条目补实现合同与证据（先后键的实现合同写明照 `fractional-indexing` 4.0.0），晋升按 writing-specs 逐句核断言。
- `packages/nb-canon/README.md`、`AGENTS.md`：模块表加 `order/`，“改一条引擎规则”改写；去掉“前史”“计划”说法。
- t57 README 记一句 `quote` 与 `dayOne` 的归属；Work README 记分支决定与新开转换命令 Task。
- `CHANGELOG.md` 的 `[Unreleased]`：世界日志格式 3、旧世界需要转换（合入前写）。

## 切片

| 片 | 内容 | 关键设计 | 细节 |
|---|---|---|---|
| 1 | 新形状、先后键与全书键序、主序与读取换算、点与落空、引擎改按键、格式号 3、测试与规模脚本迁移；**量基线**（只有显式键的发布） | schema、order、engine、time、node、blast、canon 测试支撑 | [s1](plan/s1-shape-keys-order.md) |
| 2 | 写入：相对位置的预解析、讲述章里第几与细纲转正文、第一次讲到时排先后、因早于果与 `adjust`、核对点缺省位置、派生对象的版本冲突、上界与修订大小 | world/ordering、telling-writes | [s2](plan/s2-ordering-writes.md) |
| 3 | 确定度、已记账与自动记账、决策的几组拍、还原补偿守的规则 | world/certainty、revert-guard | [s3](plan/s3-certainty-decisions.md) |
| 4 | 读取位置的讲述与并入、读回在读取位置、讲述分类与两种提示、本章涉及的条目与在场按讲述和点；**完整写入路径的预算验收** | order/main-order、world/edits | [s4](plan/s4-read-tellings.md) |
| 5 | 插件记录：登记、存、校验、引用、合并、依赖、诊断、读方法 | components、world/records、canon 贡献点 | [s5](plan/s5-records.md) |
| 6 | 世界线：存在不分模式、只继承切口之前、越界与分叉按键、补偿守分叉、波及面 | lines、forks、blast | [s6](plan/s6-worldlines.md) |
| 7 | 旧格式拒开与“需要转换”状态、`dayOne` | node、service | [s7](plan/s7-format.md) |
| 8 | 服务读取与远程合同 3、Agent 工具、作者界面最小跟进、开发样例、e2e | service、canon 插件 | [s8](plan/s8-follow-up.md) |

每片自跑：`cd packages/nb-canon && bun test && bun run typecheck`。改到引擎或点的片另跑 `CANON_DIFF_SEEDS=40 bun test tests/differential.test.ts` 与 `bun scripts/scale.ts`。**每片**都跑一次应用的 `bun scripts/perf/canon-scale.ts`（第 6 片起加跑 `--fork`），数值追加进 `evidences/scale.txt`（片号、负载、原样命令、各项中位数）：第 1 片的数是基线，只量到显式键的发布；第 4 片派生链齐了，从这片起按 project 输出 14 验收完整路径。超预算时当片就把主序改成按章增量，不等收口。规模脚本造的数据随片加形状，见 [s1](plan/s1-shape-keys-order.md) 的“规模脚本”。改到应用的片另跑 `bun test src/plugins/canon` 与 `bun run test:vitest src/plugins/canon`。

**第 1 到 7 片期间预计红的应用测试**：应用里按旧形状读写的 Agent 工具、远程合同、作者界面与开发样例到第 8 片才改，这期间它们编译不过或失败：`agent-books.test.ts`、`agent-object.test.ts`、`agent-tools.test.ts`、`canon.test.ts`、`shared/causal.test.ts`、`web/` 下引用旧形状的 dom 测试与 `pending.test.ts`、`src/server/dev/xingxia.test.ts`。以第 1 片收尾时实跑的结果为准写进 `evidences/s1-red.txt`（文件与原因），之后每片只许这份清单里的文件红，清单只减不增；nb-canon 包内每片全绿。

## 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| model 输出 41、revisions 输出 26，场景 14 | `tests/order-keys.test.ts`（格式判定与库对照、严格在中间、追加与前插各 2 万次、`order-exhausted`）、`tests/rekey.test.ts`（局部重键：四种插入模式各 2 万次键长有界、取段、修订里的派生改动条数、还原与版本冲突）、`tests/revisions.test.ts`（相对位置、同一空隙几项、成环） |
| model 输出 30、42、43、44，场景 12 | `tests/main-order.test.ts`（含对暴力枚举的性质测试、叙述拍进主序、同时组跨章讲） |
| model 输出 45、待处理 `point-lost`、输出 14；revisions 输出 3 的 `invalid-point` | `tests/points.test.ts`（含核对点缺省位置三种与 `invalid-point`） |
| model 输出 5、40、46，场景 4、13 | `tests/certainty.test.ts`、`tests/model.test.ts` |
| model 输出 3，场景 6；revisions 输出 13 | `tests/model.test.ts`、`tests/revisions.test.ts`（先挪章序，所有变更的 `at` 逐字不变，同一读取位置读到的值变） |
| model 输出 37，project 输出 32 | `tests/model.test.ts`（`origins` 每步带键与线、核对点带点）、`tests/author-reads.test.ts`（`changedAt`） |
| model 输出 39，场景 11；revisions 输出 28，场景 9 | `tests/causal.test.ts` |
| revisions 输出 27、30，场景 10、11 | `tests/first-told.test.ts` |
| revisions 输出 29、31，model 输出 48，场景 14；revisions 场景 13 | `tests/certainty.test.ts`、`tests/decisions.test.ts` |
| revisions 输出 5、7（派生对象）、11（补偿守的规则）、33 | `tests/revisions.test.ts` |
| revisions 输出 8、9、22、23、25 的 planned 句，场景 2、8、12；model 场景 16 | `tests/edits.test.ts`、`tests/entry-edits.test.ts` |
| model 输出 20、26、29、34 的新提示，场景 8 | `tests/tellings.test.ts`、`tests/cast.test.ts` |
| model 输出 28、47，场景 15；revisions 输出 32；components 输出 26、27，场景 7 | `tests/records.test.ts`、`tests/references.test.ts` |
| worldlines 输出 1 到 6、10、12、13、14、17 到 20，场景 10、11 | `tests/worldlines.test.ts`、`tests/lines-differential.test.ts` |
| time 输出 1、5、7（反向）、9、14、15、17、18，场景 2、4、5 | `tests/time.test.ts` |
| project 输出 2、36，场景 9 | `tests/node-log.test.ts`、`tests/service.test.ts` |
| project 输出 14 | `scripts/scale.ts`、应用 `scripts/perf/canon-scale.ts`，数值进证据 |
| project 输出 24、29 到 31、33、35、37，场景 10、11 | `tests/author-reads.test.ts`、`tests/read-view.test.ts`、`tests/service.test.ts` |
| project 输出 34 | `tests/service.test.ts`（`registry.records` 进读取输入摘要、登记变化发 `inputChanged`） |
| project 输出 38 | 应用 `src/plugins/canon/canon.test.ts` |
| agent-tools 输出 16、23b、23c、23g，场景 6 中 canon 的部分 | 应用 `agent-object.test.ts`、`agent-books.test.ts` |
| model 输出 36（缓存不改结果） | `tests/differential.test.ts`、`tests/points.test.ts`（被指变更改键、去键、离开视图、改设想的确定性用例） |

## 验证

- **合入前（t58 收口时随分支一起）**：nb-canon `bun test`、`bun run typecheck`；应用 `bun run test:affected`；`governance:check`、`docs:check`；规模两份脚本（主线与 `--fork`）达到 project 输出 14；e2e 清单 11 个文件：`canon-author`、`canon-character`、`canon-write`、`canon-layouts`、`canon-layout-edit`、`canon-modules`、`canon-entry-tree-drag`、`canon-world-kinds`、`canon-tags`、`agent-approval-canon`、`lab-scenes`（canon 的 `revisions.scenes.ts`、`groups.scenes.ts` 改了），带 `NB_E2E_WIDE="t56 换了世界日志格式与剧情变更形状：确认 canon 作者界面、星瑕样本（canon-sample）、条目页与 Agent 审批在新形状上照常"`。不跑：`plot-author`（剧情插件，按豁免清单；第 8 片把“含计划”改叫“含未发生”，它的 272 到 284 行按设计变红，由 t58 改）、`page-agent-guide` 与 `workbench-*`（只定位 canon 的视图容器或排除了 canon 插件，不读世界内容）。开工前在分支起点各跑一遍记作基线。
- **t56 收口时**（不合入）：上面除剧情插件以外的部分。应用的类型检查分三段单独跑（`tsc-native --noEmit`、`vue-tsc -p tsconfig.web.json`、`vue-tsc -p tsconfig.browser-test.json`，负载高时 `NODE_OPTIONS=--max-old-space-size=6144`），输出存文件，报错只许落在豁免清单里：`src/plugins/plot/`、`src/plugins/lab/web/drafts/`、`src/server/dev/xingxia-plot.ts`、`scripts/perf/plot-scale.ts`、`e2e/plot-author.e2e.ts`。应用测试跑 `bun test src/plugins/canon src/server` 与 `bun run test:vitest src/plugins/canon`，剧情插件的失败不计。
- **实施中**：只重跑覆盖改动的测试；e2e 只在第 8 片跑，之后只重跑失败项与覆盖改动的文件。
- **未验证的边界**：旧世界转换（另开 Task）；剧情插件读新形状（t58）；每边 500 条仍放不下时的重键（各插入模式都没走到，见“不做与风险”的长键）。

## 测试分工

本 Task 以内核单测为主，主会话写。e2e 不新增；第 8 片可派一个 `coder`（Sonnet）在分支上跑上面 11 个 e2e 文件、修 canon 测试支撑与辅助函数、把失败按产品、用例、环境归类交回（只改 e2e 与辅助函数）。没有新的 `data-*` 约定。

## 不做与风险

- 不做：剧情插件语义与它的检查（含 `changes` 的 `causal` 筛选的实现）、剧情界面、旧故事编排界面的去留（t58 计划定）、中文读法与“第 N 天”写法、转换命令、内置“剧情线”种类与模块的删除（作者界面那一侧，随 t60）、“讲早了”。
- **规模**：每次发布都要算主序（第一次讲到、核对点缺省位置、读回都用）。由 `canon-scale.ts` 兜，脚本造的数据要走到新路径（前因、同时组、整批不给 `at` 与 `order`、读取位置的讲述、插件记录、多条子线），每片先打印各类数量核对再量；第 4 片起按完整路径验收，超预算时先把主序改成按章增量，再动别的。
- **点反过来依赖变更**：由差分测试与 `points.test.ts` 的确定性用例兜；变异检查（去掉反查表的变脏）用确定性用例判，差分的缺省 6 个种子不一定走到“恰好被指着的那一拍被挪”。
- **键被还原撞上**：挪走的旧键可能被后来的写入重新生成，还原挪动时得到 `order-taken` 加 `blockedBy`；`revisions.test.ts` 用真实的 `World.revert` 覆盖。
- **长键（已由局部重键解决，2026-12-16 主会话定）**：往后追加与往前插是对数增长（2 万次 4 个字符）；同一空隙里一再插入是线性变长，实测（库 4.0.0）上邻居不变、每次接在上一条后面 1270 次后超过 256，下邻居不变 1524 次。会撞到的真实写法：作者先给结局排了先后再从头往后写，每拍第一次讲到时都落在“上一拍之后、结局之前”。改法是 revisions 输出 26 的局部重键：生成的键长于 24 时，从空隙往两边按 1、2、4……条翻倍取段（每边至多 500），直到段外两键之间重新生成的整段都不长于 12。主会话最初的取段规则（扩到碰到长度不超过 8 的键为止）在仓库外模拟里不收敛：重键出来的短键成了离空隙很近的墙，余下的空间每轮按比例缩小，同一空隙 2 万次后最长 63 个字符、还在长；按“重新生成后不长于 12”取段，同一空隙接连插入、前插、两个空隙交替、随机、总挑最长键旁边插（各 2 万次，周围有 200 或 2 万条别的变更）最长都是 24，每次重键平均改 2 到 228 条，最多 512 条，除总挑最长键旁边插以外各跑 10 万次也是 24。剩下的风险：每边 500 条仍放不下时允许更长的键（不长于 256），各模式都没走到；还原更早的挪动可能与重键过的邻居换相对先后（Spec 写为已知限制）。
- **分支上剧情插件是坏的**：开发服务里剧情的诊断会得到 `unavailable`、旧编排页打不开；不在 t56 修。
