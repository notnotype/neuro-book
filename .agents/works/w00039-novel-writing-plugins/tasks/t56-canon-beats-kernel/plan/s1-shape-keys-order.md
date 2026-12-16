# 第 1 片：新形状、先后键、主序与读取换算

本片是一次性的形状切换：`StoryChange` 的旧字段一去，引擎、世界、线、时间、服务与测试都要同时跟上，所以不再细拆。片内可以分几次本地提交，但每次提交 nb-canon 的 `bun test` 与 `bun run typecheck` 都要过；做不到就只在片尾提交一次。

## 做什么

1. **形状**（`src/core/schema.ts`、新 `src/core/limits.ts`）：照 plan.md“关键设计”第一节（插件记录不在本片）。`Point` 的 `line` 不写时：`initial` 是主线，`before`、`after` 是所指变更的线（model 输入表）。存下时主线的 `line` 省略（现有规则）。`causedBy` 的 schema 先改成 `{change, note?}[]`，旧的互斥校验删掉（因果的其余写入规则在第 2 片）。时间说法加 `quote`（`nb-time/src/statements.ts` 同步，`validateStatements` 只查原话非空、无换行、不超过 200 码元，`lowerStatement` 跳过它）。
2. **键**（`src/order/keys.ts`、`key-index.ts`）：nb-canon 加依赖 `fractional-indexing` 4.0.0（写死版本，`prox bun install`）。`keyBetween`、`keysBetween`、`isValidKey` 照 plan.md“技术选型”的包法：`isValidKey` 按 model 输出 41 逐条查（62 个字符、不超过 256、头是字母、长度不短于头定的整数部分、不是单独的 `A` 加 26 个 `0`、小数部分不以 `0` 结尾）；生成结果超过 256 返回 `order-exhausted`。`key-index.ts` 是全书键序（plan.md），本片就地改的落点要用它。
3. **同时组与主序**（`src/order/groups.ts`、`main-order.ts`）：照 model 输出 42、43、44 与 plan.md 的判据，先不做“并入读取位置的讲述”（第 4 片），`edge` 讲述在本片当作不是候选。比较用的先后：线视图里有先后的变更按键排出名次，最长不降串里同时组取组内最小名次。主序：候选讲述按（章序下标、`order`、讲述 id 的数值部分）排，耐心排序加上界二分（`tails[k] <= v` 往后放），前驱取当时 `tails[lo-1]`。补叙与预叙按输出 43 判。章末尾：按章序走主序讲述、维护所讲变更**自己的键**的最大值，某章没有主序讲述时等于上一章；开头按输出 44 第一、二项（第一项同样用变更自己的键；第三项在第 4 片）。`resolve` 处理五种读取位置与 `position-invalid`（那一拍不存在、没有先后或不在线视图里）、`chapter-not-found`。
4. **点**（`src/order/points.ts`）：照 plan.md。核对点比较时点与条目出场都走它；落空进待处理 `point-lost`（带对象与原因），核对点不比较，条目当作从头就有。写入时新写或改过的点所指的变更要有先后、在点那条线的视图里，否则 `invalid-point`（revisions 输出 3）；所指变更不存在归引用校验。核对点没给 `place` 时按 model 输出 45 第三条算一次存下（要正文的发生点，复用 `world/tellings.ts` 的定位）：本片在写好各对象之后、在写入后的候选世界上算；第 2 片把它挪进派生段的固定位置（所有键定下之后）。那一章不在章序里时 `invalid-point`。
5. **引擎**（`src/engine/incremental.ts`、`reference.ts`、`types.ts`、`views.ts`、`pending.ts`）：照 plan.md。删掉 `progress`、`plannedAt`、`PlanProgress`、计划兑现与拆出的一切。`ChangedAt.at`、`UpcomingNamespace.from` 改成 `{change 的键与线}` 或点（project 输出 32、model 输出 37 的 planned 句）；`origins` 的每步同样带变更的键与线、核对点的点。待处理的排序（model 输出 16 planned 句）：带先后的按四元组、带发生点的其后按章序与段、没有排序位置的最后；去掉“章已删除”。
6. **世界**（`src/world/world.ts`、`blast.ts`）：删前史补位（`placePrehistory`、`changeKey`、`tailKeys`）。写入请求的 `at` 本片先只认直接写的键（`invalid-at`、`order-taken`）与不写；相对位置在第 2 片。章序调整只改换算（model 输出 3）。就地改、记一笔的剧情变化本片落点按“读取位置换算出的点”：点是 X 之后就排在 X 与 `key-index` 里 X 的下一个键之间、X 之前排在上一个键与 X 之间、初值点排在线视图最前（revisions 输出 8 planned 句的前半），**读回核对暂时照现行在新变更之后的那一点读**（现行已实现的说法），第 4 片换成在读取位置读。写入时“已写”的检查改成“定了、已记账、有先后”（revisions 输出 3 第 6、11、12 条 planned 句）；本片新建变更的 `booked` 由写入者给，自动记账在第 3 片。`blast.ts` 删掉计划进展与计划两项（导入的 `PlanProgress`、`engine.progress`、`kind === "plan"` 的筛选），第 6 片补 worldlines 输出 10 的新字段。
7. **线与时间**：`lines/table.ts` 的全序改按键（计划线的去除在第 6 片，本片只把 `kind === "plan"` 的判断换成“没记账”以保持编译与现有用例的含义）；`time/network.ts` 事件按模式成员（time 输出 1、17）；`time/state.ts` 的对不上按键、同时组不比（time 输出 5，给 `placementMismatches` 加可选的同组判断）；删 `time/prehistory.ts`。
8. **日志**：`src/node/log.ts` 的 `LOG_FORMAT = 3`；格式 1、2 本片暂走现有“不认识的格式，只读”。
9. **服务读取**（`src/service/`）：只做编译与含义不变的跟进：`changes` 的顺序改按键、没有先后的在最后按 id；`before` 按换算的点；去掉 `kind`、进展、剧情线的筛选（新筛选在第 8 片）。`pending` 分组缓存键用换算后的点。
10. **测试迁移**：`tests/fixtures/world.ts` 的 `chapter(id, key)` 改成生成一个按（章下标、key）单调的先后键（用 `keysBetween` 生成，不手写），并给变更补一条该章的细纲讲述（`order` 按 key 排）——这样现有按“第 N 章开头、末尾”断言的用例含义不变。专测被删行为的用例（计划部分兑现、前史排序、章已删除、`rekeyed`）删掉，由新用例取代（model 场景 3→13、6 改写）。`tests/fixtures/legacy-edits.ts` 与 `tests/edits-differential.test.ts` 删掉：它们逐字比对 t37 前后两种实现，新形状下落点是键、读回在第 4 片改到读取位置，两边不可能再相同，且它们导入的 `Placement`、`positionRank` 本片删除；“单项入口与批量同路由、同读回”的行为由 `tests/edits.test.ts` 与第 4 片的读回用例守。`tests/sample/`、`src/sample/convert.ts`（把原型样本换成写入请求的样本工具，不是用户数据迁移）按新形状映射：原型的已写是定了、已记账，计划是定了、没记账，未排章不写 `at`，兑现与拆出照提案对应表合成。应用的 `src/plugins/canon/testing/*.ts` 同步换形状，canon 后端测试能跑。
11. **规模脚本**：见下节。

## 规模脚本

`scripts/scale.ts` 与应用 `scripts/perf/canon-scale.ts` 改成 project 输出 14 的新形状（约 1000 章，每章 20 拍：15 拍定了、已记账、有正文讲述，5 拍定了、没记账、只有细纲讲述；每章 2 个核对点），去掉计划兑现。造的数据随片加形状，脚本先打印每类的数量（拍、按来源分的讲述、带前因的、同时组、读取位置的讲述、记录、子线、全书最长的键），对不上就停，再量：

| 从第几片起 | 加的形状 | 走到的路径 |
|---|---|---|
| 1 | 每章 20 拍的键由 `keysBetween(全书最大键, null, 20)` 生成，讲述 `order` 显式给 | 基线：显式键的发布、主序、读取换算 |
| 2 | 每章 20 拍整批不给 `at`、不给 `order`；3 成拍带 `causedBy`（一半前因在前几章）；5% 带 `gap: {min: 0, max: 0}` 的起点 `after`；每章 1 拍写 `{after: 本章已有的一拍}`；**结局先排、从头往后写**：开局先建结局一拍并给它 `{edge: "end"}`，此后各章的拍都靠第一次讲到时排先后，落在“上一拍之后、结局之前”这同一个空隙 | 预解析、第一次讲到时排先后（2 万拍全走它）、局部重键、讲述章里第几、因早于果、同时组、核对点缺省位置 |
| 3 | 15 拍不写 `booked`；每 50 章一次决策拍板 | 自动记账、决策组 |
| 4 | 每 10 章一次读取位置的记一笔，开头与末尾各半 | 读取位置的讲述、主序的并入、章开头第三项、读回 |
| 5 | 每章 1 条插件记录（测试种类），被一拍的标注引用 | 记录的校验、引用与依赖 |
| 6 | `--fork` 建 3 条子线，切口分布在前、中、后段 | 每条线另算一次（project 输出 14 最后一句） |

nb-canon `scripts/scale.ts` 从第 2 片起另加一段键长：经 `World` 发布，`{edge: "end"}` 连写 2 万拍、另一份世界 `{edge: "start"}` 连写 2 万拍、第三份世界先排结局再从头往后写 2 万拍（每拍第一次讲到时排先后，落在上一拍与结局之间；每批 50 拍），都不得 `order-exhausted`，打印最长的键（前两份库层面是 4 个字符，第三份不长于 24）、重键次数与每次 `impact.rekeyed` 条数的最大值与平均，并记第三份的发布中位数（含重键的那几批单列）。

## 不变量

- 键只在发布时生成，存进修订；重放不重新生成。
- 引擎结果与整本重算逐字相同（差分测试）；主序与换算不读正文。
- 两种模式换算到同一点。

## 测试

新：

- `tests/order-keys.test.ts`：`isValidKey` 与“库收不收它作邻居”在 62 个字符组成的随机串上一致（fast-check，固定种子，`numRuns` 500）；随机两个合法键之间生成的键严格在中间、合法；`keysBetween` 给出 n 个严格递增、都在中间的键；Spec 里的例子逐个照对（`a0`、`a0V`、`a1`、`Zz`、`b00`、三项 `a0G`、`a0V`、`a0l`）；往后追加、往前插各 2 万次最长 4 个字符（约 11 毫秒）；同一空隙接连插入的两个下限（只测 `keys.ts`、不经局部重键：上邻居不变 1270 次、下邻居不变 1524 次不超过 256，见 plan.md 的长键；经 `World` 的有界性在第 2 片的 `rekey.test.ts`）；邻居长到 256 附近时得 `order-exhausted`。
- `tests/main-order.test.ts`：场景 12；叙述拍进主序（model 输出 30）；同时组两拍键不同、跨章讲时章末点取所讲变更自己的键；性质：n ≤ 10、键随机有重复、随机同时组，对暴力枚举全部子序列核主序集合、分类、各章开头末尾，并断言“前面最近的主序讲述所讲的先后相同”的非主序讲述不出现（fast-check 固定种子，`numRuns` 200；超过快速类 200 毫秒的预算时把 n 降到 8，不放宽预算）；不变式：各章末尾随章序不降、开头不晚于末尾。
- `tests/points.test.ts`：落空两种原因；比较次序“之前 < 自身 < 之后 < 带过去的合成事件”；`invalid-point`（点所指没先后、不在视图；核对点缺省位置时章不在章序）；核对点缺省位置三种（取主序上的前一拍、本章没有这样的讲述取章开头、讲述没有发生点取章开头）；确定性用例：核对点与条目出场指向一拍，改它的键、去掉它的键、让它离开线视图、改成设想，各自在同一位置读，结果等于整本重算。

改：`differential.test.ts` 生成器加挪键、去键、改确定度与已记账、改章序；`model.test.ts` 场景 4、6，`origins` 每步的键与线；`time.test.ts` 场景 2、4 与 time 输出 7 的反向断言（写入一条带时间、不写 `at`、没有讲述的变更，先后留空，不按时间排）；`revisions.test.ts` 加“先挪章序，所有变更的 `at` 逐字不变，同一读取位置读到的值变”（revisions 输出 13）。

## 验证

```bash
cd packages/nb-canon && bun test && bun run typecheck
CANON_DIFF_SEEDS=40 bun test tests/differential.test.ts
bun scripts/scale.ts
cd ../neuro-book && bun scripts/perf/canon-scale.ts && bun test src/plugins/canon/backend src/plugins/canon/two-process.test.ts
bun test src/plugins/canon   # 只在本片收尾跑一次，输出存到仓库外的临时文件，定预计红的清单（见下）
```

开工前在分支起点先跑两份规模脚本记基线（`cat /proc/loadavg` 低于 14）。变异检查：注释掉引擎里“被指的变更改键时指向它的核对点、出场变脏”，`points.test.ts` 的确定性用例要失败（差分在缺省种子下不保证杀得死）。

预计红的清单：跑一遍应用 `src/plugins/canon` 的测试，红的文件逐个打开确认原因是“按旧形状读写、第 8 片才改”，写进 `evidences/s1-red.txt`（文件与原因）；预计是 plan.md“切片”一节列的那些。不是这个原因的红在本片修。

提交边界：本片全部改动一次（或几次各自全绿）提交；证据 `evidences/scale.txt` 写原样命令与数值（基线）。
