# t56 实施计划：nb-canon 第二版内核

各片细节在 [`plan/`](plan/)：派子代理时给它本文与它那一片。

## Context

**为什么做**：剧情侧第二版提案（[`world-engine-plot-beats.md`](../../../../../docs/proposals/world-engine-plot-beats.md)，2026-12-16 接受）把剧情变更改成“拍”：从设想到定了到写了是同一个对象，先后是全书一个字符串键，章只属于讲述。t55 已按它改完内核七份 Spec（提交 `56cd3ffbc`，planned 条目），本 Task 把内核改过去，给 t58（剧情插件）、t59、t60（界面）打底。

**依据**：Spec `docs/specs/canon/` 的 model、revisions、worldlines、time、project、components、agent-tools 里的 planned 条目（全部改动 `git diff 2d3ebca7d 56cd3ffbc -- docs/specs/canon`）；[ADR 0073](../../../../../docs/adr/0073-plot-beat-order-is-a-per-line-key.md)（先后键、第一次讲到时排、因早于果、讲述主序换算）、[ADR 0074](../../../../../docs/adr/0074-plot-beat-certainty-replaces-plan-and-written.md)（确定度与已记账取代计划与已写）；[待确认清单](../../pending-confirmations.md) 2026-12-16 t55 各行（名字与上界、自动记账、`adjust`、点落空、插件记录、格式拒开、读取位置的讲述）。

**开发者已定**：十条待定项按推荐，“审查完直接实施”；先后键用分数索引字符串；旧格式 1、2 拒开，转换命令另立、不进插件业务代码（仓库规矩：兼容旧设计的数据迁移不写进插件业务代码）。

**范围**：nb-canon 包，与应用 canon 插件的服务、写入、读取、Agent 工具、测试支撑、开发样例与作者界面的最小跟进。不做剧情插件语义（t58）、剧情界面（t59、t60）、中文时间读法与“第 N 天”的写法（t57）、旧格式转换命令（见下）。

**工作方式**：worktree `.worktree/w00039-t56-canon-beats-kernel`，分支 `feat/w00039-t56-canon-beats-kernel`；Spec 与 Task 记录只在主工作区改。按片提交，每片收尾时本片的验证命令全过才提交。

**分支与合入（要开发者点头的一项）**：新形状去掉 `kind`、`links`、`lines` 与安放，剧情插件有约 70 个文件、旧故事编排界面十来个文件按旧形状读写（`grep -rlE 'kind: "plan"|fulfills|Placement' packages/neuro-book/src/plugins/plot`）。推荐 t56 不单独合入 master：t58 接着在同一分支上做，t58 收口后一起合入（先例：2026-11-02 到 11-06 内核分支在 t29、t33、t34 期间不合）。理由：剧情插件的这些代码 t58 要按新语义重写，t56 先机械改一遍会被整体丢掉；而单独合入会让 master 上剧情插件与旧编排界面坏掉、且没有转换命令时旧世界打不开。代价：分支存活到 t58 结束，t56 收口的门禁只覆盖 nb-canon 与 canon 插件，剧情插件在分支上的类型错误与失败按清单豁免（“验证”一节）。不同意时的备选：t56 末尾加一片“剧情插件编译跟进”，机械改到能编译、按新语义删改失效的测试，约为第 8 片的工作量。

**转换命令另开 Task，不放 t56 末片**：它要把 `lines` 转成剧情插件的标签记录与标注（种类 `nbook.plot.label`、标注 `labels`，t58 才定形）；要一个格式 2 的读取器与旧全序，而新内核刻意不留旧读取；提案的对应表里兑现链合并、拆出改指有推断的成分，要先写转换的 Spec。建议在 t58 之后开“世界日志格式 2 到 3 的转换命令”，排在下一次发版之前：没有它，带 t56 的版本会让已有用户的世界打不开。

## 技术选型

| 问题 | 选用 | 理由 | 否决 |
|---|---|---|---|
| 先后键生成（revisions 输出 26） | 自写 `src/order/keys.ts`：键读成 0 到 1 的 62 进制小数，用 BigInt 精确算，逐长度找区间里的整数、取最接近中点、平局取小 | Spec 规定纯小数键、不以 `0` 结尾、256 上限、全书第一个是 `V`、平局取小；约 50 行 | npm `fractional-indexing` 4.0.0（rocicorp，已读源码）：键带整数头（第一个键 `a0`，以 `0` 结尾，违反格式），无长度上限，`midpoint` 不导出；平局取大且只看首位：`"1"`、`"4"` 之间给 `3`（Spec 是 `2`），`"49"`、`"5"` 之间给 `4a`（Spec 是 `4Z`） |
| 讲述主序（model 输出 43） | 自写耐心排序加上界二分，O(n log n)；参照原型 `story-beat-telling.ts` 的 `flashbacks` | 不降、同值不会并列在同一位置，所以“每个长度取末元素最小的那条、前驱取当时的末元素”正好等于 Spec 的“从结尾往前逐条比”；性质测试拿暴力枚举对照 | 无现成库值得引入 |
| 同时组 | 自写并查集 | 十几行 | — |
| 性质测试 | 仓库已有的 `fast-check` | 已是 nb-canon 的开发依赖 | — |

原型（t54 草稿）只作算法参照：它用浮点键与整书重排，`placeOnFirstTelling` 的落点规则与 Spec 输出 27 不同，按重写估。

## 关键设计

### `packages/nb-canon/src/core/schema.ts`（第 1 片）

`StoryChangeSchema` 去掉 `kind`、`links`、`lines` 与安放；加 `certainty?: "idea"`（定了省略）、`booked?: true`、`at?: 键`、`line?`、`description?`；`causedBy` 改成 `{change, note?}[]`，去掉与 `standalone` 的互斥。`TellingSchema` 加 `order?`、`edge?`。核对点 `place`、条目 `appears` 改成 `PointSchema`（`{kind: initial|before|after, change?, line?}`）。`ReadPositionSchema` 加 `before`、`after`。决策加 `groups?`、`chosen?`；`ObjectKindSchema` 加 `record`，新增 `RecordSchema`（第 5 片）。时间说法加 `{kind: "quote", quote, basis}`。`ImpactSchema` 去掉 `rekeyed`，加 `moved`、`unplaced`。上界常量集中在一个文件（`core/limits.ts`）：200、20 000、1000、100、256、1 000 000、64 KiB、20 组、100 拍、2000 对象。`PlacementSchema`、`placementRank`、`positionRank`、`time/prehistory.ts` 删除。

### `packages/nb-canon/src/order/`（新目录，第 1 片起）

- `keys.ts`：`keyBetween(a: string | null, b: string | null): string | "order-exhausted"`、`isValidKey`。
- `points.ts`：存下的点与读取用的点同一形状；引擎内部解析成可比较的四元组 `[键, 所指变更 id, 侧, 自己的 id]`（变更自身侧 0，“之前” −1，“之后” +1，带过去的合成事件在切口之后、“切口之后”的核对点之后）。`resolvePoint(view, point)` 给出四元组或 `{lost: "unordered" | "not-in-view"}`；所指变更从线视图的全部记录取，不按模式成员取（输出 45：待定、设想不让点落空）。
- `groups.ts`：同时组（输出 42），只看线视图里有先后的变更与 `gap` 恰为零的起点 `after`。
- `main-order.ts`：`mainOrder(view, chapters, groups)` 给出 `resolve(position) → 点 | "chapter-not-found" | "position-invalid"`、`chapterStart/End(ch)`、`classify(telling)`（主序、补叙、预叙、并入与否）。各章末尾用主序上的前缀最大、各章开头按输出 44 三项取最晚，各扫一遍。只读讲述、变更与章序，不读正文。
- 缓存挂在线视图上、按世界版本与章序，失效后整份重建，不做增量（约 2 万条讲述，估几毫秒；第 1 片量）。

### `packages/nb-canon/src/engine/`（第 1 片）

引擎只认点，不再认章序：`entry`、`origins`、`pending` 等的位置参数换成已解析的点，`ChapterOrder` 从 `EngineInputs` 去掉（引擎内仍要章序的“本章涉及的条目”与待处理排序改由调用方给）。事件只收有键的成员（输出 40），按四元组排序；`OrderTie.version` 去掉。按计划模式：成员不再随位置变，删掉 `includedPlans`、`progressAt`、按集合缓存的 8 份覆盖层，改为每条线最多一份计划快照，第一次按计划读时在实际快照上以“定了、生效、没记账、有键”的变更为插入事件跑一次 `recompute`；发布时只累积改动，下次按计划读时合并重算。新增反查表“变更 → 指向它的核对点与出场”：被指的变更改键、失去键、离开视图时，这些核对点与条目从新旧两点较早者起变脏（独立设计子代理指出的最易漏处）。变脏起点取改前改后两点较早者。`reference.ts` 同步改，`tests/differential.test.ts` 的生成器加入挪键、去键、改确定度与已记账、改章序。章序变化只让主序重算，不再整本重建引擎。

### `packages/nb-canon/src/world/`（第 2 到 6 片）

发布流程（`World.#publish`）在“写好各对象”之后、校验之前加一段**派生改动**，预览与发布同一套，顺序照 revisions 输出 28：讲述的章里第几与细纲转正文（输出 30）→ 决策拍板与重新打开改候选拍的确定度（输出 31）→ 显式与相对 `at` 换成键（输出 26）→ 第一次讲到时排先后（输出 27）→ 本能力的挪动、`adjust.follow`、再挪一次（输出 28）→ 自动记账（输出 29）→ 修订大小（输出 33）。派生改动可能落在请求没写到的对象上：把现有 `#rewriteChange` 换成通用的 `#derive(ref, after)`，不在 `ops` 里的追加 `modify` 并记进 `changed`（现有实现对不在 `ops` 里的对象会写到下标 −1）。新模块：`world/ordering.ts`（相对位置、第一次讲到、挪动组）、`world/telling-writes.ts`、`world/certainty.ts`（记账与决策组）、`world/records.ts`、`world/revert-guard.ts`（还原补偿守的规则与 `blockedBy`，revisions 输出 11）。已写或计划的分支判断（`keptAsWritten`、`toleratedPatches`、出场与套上的写入时检查）全部改按“定了、已记账、有先后”。

### `packages/nb-canon/src/lines/`、`world/forks.ts`、`world/line-rules.ts`（第 6 片）

线的存在不分模式；去掉计划线、`line-planned`、`plan-not-visible`、`binder-line-planned`；子线只继承切口之前（按键），没有先后的父线变更不进子线；越界按键判；分叉校验按“定了、有先后”；`affectedLines` 按已记账判实际结果；预览新建分叉时列出父线切口之后没有带章讲述的拍（worldlines 输出 20）。

### `packages/nb-canon/src/time/` 与 `packages/nb-time/src/`（第 1 片）

网络的事件改按模式成员取（time 输出 1、17）；“先后与时间对不上”按键，同一同时组的两件不比（time 输出 5，`placementMismatches` 加可选的“同组”判断，码不变）；只有原话的说法 `quote` 加在 `nb-time/src/statements.ts` 与校验里、不进网络（time 输出 9、18）。t57 并行改 nb-time：`quote` 的形状、校验与不进网络归 t56，t57 的读法只产出说法、不改这两处；`dayOne` 的存取与 `calendar-invalid` 归 t56（第 7 片），读法与查询结果里“第 N 天”的写法归 t57。

### `packages/nb-canon/src/node/`、`src/service/`（第 1、7、8 片）

`LOG_FORMAT` 改 3（第 1 片；在第 7 片之前旧格式暂走现有“不认识的格式只读”）。第 7 片加“需要转换”状态：打开时遇格式 1、2 不重放，除 `status` 以外都得 `world-format-outdated`（详情写格式、段与行），不发章序调整、不写诊断以外的任何文件；锁照现有打开路径在读完后释放。服务的读取改按点：`pending` 分组缓存的键用换算后的点，不用原始位置（`before`、`after` 与章位置可能落到同一点）。`changes` 的筛选与顺序（project 输出 31、37）、`tellings` 带线与主序分类、`presence` 按两点、视图令牌按点、`lines` 只给一个存在、`records` 读方法在第 8 片。

### `packages/neuro-book/src/plugins/canon/`（第 1、5、8 片）

第 1 片只做编译与测试支撑跟进：`testing/world-fixtures.ts` 等、`scripts/perf/canon-scale.ts` 换新形状。第 5 片加贡献点 `canon.records`（`backend/points.ts` 照 `canon.marks` 的做法）。第 8 片：远程合同 `nbook.canon/world` 升到 3（`shared/contracts.ts`）；Agent 工具 `agent-orchestration.ts` 的 `changes`、`writeChanges`（含 `createRecord` 等四种）、`records`，`agent-core.ts` 的 `at` 认 `{before}`、`{after}`，说明 `shared/agent-object-docs.ts`；删去旧因果提示 `shared/causal.ts`（`unlinked`、`dangling`、`inverted` 不再有；`causal` 筛选留一个由剧情插件登记的判断入口，未登记时 `bad-edit`，t58 接上）；作者界面最小跟进（标记“设想、未发生”、位置按“一拍的章”、点落空的待处理），开发样例 `src/server/dev/xingxia*.ts` 直接按新形状写（不写转换代码）。

## Spec 与文档改动

- Spec：实现中发现的出入按“交回摘要”里列的几处先在主工作区改 Spec 再实现（worldlines 输出 6 带过去的事件在先后上的位置与来历里的 `key`）。实现完成后各条目补实现合同与证据，晋升按 writing-specs 逐句核断言。
- `packages/nb-canon/README.md`、`AGENTS.md`：模块表加 `order/`，“改一条引擎规则”改写；去掉“前史”“计划”说法。
- t57 README 记一句 `quote` 与 `dayOne` 的归属；Work README 记分支决定与新开转换命令 Task。
- `CHANGELOG.md` 的 `[Unreleased]`：世界日志格式 3、旧世界需要转换（合入前写）。

## 切片

| 片 | 内容 | 关键设计 | 细节 |
|---|---|---|---|
| 1 | 新形状、先后键、主序与读取换算、点与落空、引擎改按键、格式号 3、测试与规模脚本迁移；**量完整写入路径** | schema、order、engine、time、node、canon 测试支撑 | [s1](plan/s1-shape-keys-order.md) |
| 2 | 写入：相对位置、讲述章里第几与细纲转正文、第一次讲到时排先后、因早于果与 `adjust`、上界与修订大小 | world/ordering、telling-writes | [s2](plan/s2-ordering-writes.md) |
| 3 | 确定度、已记账与自动记账、决策的几组拍、还原补偿守的规则 | world/certainty、revert-guard | [s3](plan/s3-certainty-decisions.md) |
| 4 | 读取位置的讲述与并入、读回在读取位置、讲述分类与两种提示、本章涉及的条目与在场按讲述和点 | order/main-order、world/edits | [s4](plan/s4-read-tellings.md) |
| 5 | 插件记录：登记、存、校验、引用、合并、依赖、诊断、读方法 | components、world/records、canon 贡献点 | [s5](plan/s5-records.md) |
| 6 | 世界线：存在不分模式、只继承切口之前、越界与分叉按键、补偿守分叉 | lines、forks | [s6](plan/s6-worldlines.md) |
| 7 | 旧格式拒开与“需要转换”状态、`dayOne` | node、service | [s7](plan/s7-format.md) |
| 8 | 服务读取与远程合同 3、Agent 工具、作者界面最小跟进、开发样例、e2e | service、canon 插件 | [s8](plan/s8-follow-up.md) |

每片自跑：`cd packages/nb-canon && bun test && bun run typecheck`。改到引擎或点的片另跑 `CANON_DIFF_SEEDS=40 bun test tests/differential.test.ts` 与 `bun scripts/scale.ts`。第 1 片起每片跑一次完整路径 `cd packages/neuro-book && bun scripts/perf/canon-scale.ts`（第 6 片加 `--fork`）；改到应用的片另跑 `bun test src/plugins/canon` 与 `bun run test:vitest src/plugins/canon`。

## 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| model 输出 41、revisions 输出 26 | `tests/order-keys.test.ts`（性质：严格在中间、合格式、对短键暴力枚举核最短与最近中点）、`tests/revisions.test.ts` |
| model 输出 42、43、44，场景 12 | `tests/main-order.test.ts`（含对暴力枚举的性质测试） |
| model 输出 45、待处理 `point-lost`、输出 14 | `tests/points.test.ts` |
| model 输出 5、40、46，场景 4、13 | `tests/certainty.test.ts`、`tests/model.test.ts` |
| model 输出 3，场景 6 | `tests/model.test.ts` |
| model 输出 39，场景 11；revisions 输出 28，场景 9 | `tests/causal.test.ts` |
| revisions 输出 27、30，场景 10、11 | `tests/first-told.test.ts` |
| revisions 输出 29、31，model 输出 48，场景 14；revisions 场景 13 | `tests/certainty.test.ts`、`tests/decisions.test.ts` |
| revisions 输出 11（补偿守的规则）、33 | `tests/revisions.test.ts` |
| revisions 输出 8、9、22、23、25 的 planned 句，场景 2、8、12；model 场景 16 | `tests/edits.test.ts`、`tests/entry-edits.test.ts` |
| model 输出 20、26、29、34 的新提示，场景 8 | `tests/tellings.test.ts`、`tests/cast.test.ts` |
| model 输出 47，场景 15；revisions 输出 32；components 输出 26、27，场景 7 | `tests/records.test.ts` |
| worldlines 输出 1 到 6、14、17、18、20，场景 10、11 | `tests/worldlines.test.ts`、`tests/lines-differential.test.ts` |
| time 输出 1、5、9、14、17、18，场景 2、4、5 | `tests/time.test.ts` |
| project 输出 2、36，场景 9 | `tests/node-log.test.ts`、`tests/service.test.ts` |
| project 输出 14 | `scripts/scale.ts`、应用 `scripts/perf/canon-scale.ts`，数值进证据 |
| project 输出 24、29 到 32、37，场景 10、11 | `tests/author-reads.test.ts`、`tests/read-view.test.ts` |
| project 输出 38 | 应用 `src/plugins/canon/canon.test.ts` |
| agent-tools 输出 16、23b、23c、23g，场景 6 中 canon 的部分 | 应用 `agent-object.test.ts`、`agent-books.test.ts` |
| model 输出 36（缓存不改结果） | `tests/differential.test.ts` |

## 验证

- **合入前（t58 收口时随分支一起）**：nb-canon `bun test`、`bun run typecheck`；应用 `bun run test:affected`；`governance:check`、`docs:check`；规模两份脚本（主线与 `--fork`）达到 project 输出 14；e2e 清单 8 个文件：`canon-author`、`canon-character`、`canon-write`、`canon-layouts`、`canon-world-kinds`、`canon-tags`、`agent-approval-canon`、`lab-scenes`（canon 的 `revisions.scenes.ts`、`groups.scenes.ts` 改了）。开工前在分支起点各跑一遍记作基线。
- **t56 收口时**（不合入）：上面除剧情插件以外的部分。应用的类型检查分三段单独跑（`tsc-native --noEmit`、`vue-tsc -p tsconfig.web.json`、`vue-tsc -p tsconfig.browser-test.json`，负载高时 `NODE_OPTIONS=--max-old-space-size=6144`），输出存文件，报错只许落在豁免清单里：`src/plugins/plot/`、`src/plugins/lab/web/drafts/`、`src/server/dev/xingxia-plot.ts`、`scripts/perf/plot-scale.ts`、`e2e/plot-author.e2e.ts`。应用测试跑 `bun test src/plugins/canon src/server` 与 `bun run test:vitest src/plugins/canon`，剧情插件的失败不计。
- **实施中**：只重跑覆盖改动的测试；e2e 只在第 8 片跑，之后只重跑失败项与覆盖改动的文件。
- **未验证的边界**：旧世界转换（另开 Task）；剧情插件读新形状（t58）；长键的极端情形只量到 256 字符附近的随机读。

## 测试分工

本 Task 以内核单测为主，主会话写。e2e 不新增；第 8 片可派一个 `coder`（Sonnet）在分支上跑上面 8 个 e2e 文件、修 canon 测试支撑与辅助函数、把失败按产品、用例、环境归类交回（只改 e2e 与辅助函数）。没有新的 `data-*` 约定。

## 不做与风险

- 不做：剧情插件语义与它的检查（含 `changes` 的 `causal` 筛选的实现）、剧情界面、旧故事编排界面的去留（t58 计划定）、中文读法与“第 N 天”写法、转换命令、内置“剧情线”种类与模块的删除（作者界面那一侧，随 t60）、“讲早了”。
- **规模**：每次发布都要算主序（第一次讲到、读回都用）。第 1 片量完整路径；超预算时先把主序改成按章增量，再动别的。由 `canon-scale.ts` 兜，形状按 project 输出 14 的新形状（每章 15 拍已记账有正文讲述、5 拍没记账只有细纲讲述），先核对脚本真的造出这些讲述。
- **点反过来依赖变更**：由差分测试兜，生成器必须含挪键、去键；做一次变异（去掉反查表的变脏），差分要失败。
- **键被还原撞上**：挪走的旧键可能被后来的写入重新生成，还原挪动时得到 `order-taken` 加 `blockedBy`；`revisions.test.ts` 用真实的 `World.revert` 覆盖。
- **长键**：反复在同一空隙插入会让键变长；`order-keys.test.ts` 测到 256 时 `order-exhausted`，规模脚本加一项长键随机读。
- **分支上剧情插件是坏的**：开发服务里剧情的诊断会得到 `unavailable`、旧编排页打不开；不在 t56 修。
