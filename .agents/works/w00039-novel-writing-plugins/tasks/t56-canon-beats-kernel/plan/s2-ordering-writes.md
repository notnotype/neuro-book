# 第 2 片：写入时的先后与讲述

依据 revisions 输出 3（planned 各句）、7、26 到 28、30、33，model 输出 39、41、45 第三条。代码放 `src/world/ordering.ts`、`src/world/telling-writes.ts`，由 `World.#publish` 的预解析与派生改动两段按 plan.md 的顺序调用；预览（`preview`）走同一套。开工前先在主工作区把 plan.md“Spec 与文档改动”里 `adjust.follow` 那一句补进 revisions 输出 28。

## 派生改动的出口

`World.#derive(ref, after)`：表里换成新对象；对象已在 `ops` 里时按改前改后重算那一项，不在时追加 `modify` 并记进 `changed`；改前改后相同的去掉（只删它自己那一项，见 plan.md 关于下标 −1 的说明）。现有 `#rewriteChange` 到本片只剩一处调用（缺省 `carry`；前史补位那处随第 1 片删了），改用它。派生改动受 revisions 输出 7 的版本冲突（被挪的、被加一的讲述所在变更、自动记账与决策改到的都算），检查放在派生段末尾（plan.md）；`binds` 不含它们（输出 21）。

## 相对位置的预解析（输出 26）

照 plan.md“关键设计”的预解析：在 `fillDefaults` 与形状校验之前，请求侧的 `at` 联合（键、`{after}`、`{before}`、`{edge}`，可指同请求里的临时 id）换成键。邻居在**全书**键序（`key-index`）里找；`{edge}` 按变更所在线的视图（子线 `{edge: "start"}` 等于 `{after: 切口}`，主线视图空时取全书最大键之后，全书空是 `a0`）。同一空隙几项按 `puts` 先后用 `keysBetween` 一起生成，`{after: X}` 与 `{before: Y}` 落在同一空隙时也按 `puts` 先后。锚点是同请求里改了 `at` 的已有变更时用改后的键；锚点在本请求里被去掉先后、或要等第一次讲到才有先后的，都算没有先后，拒收 `invalid-at`。生成一律走 `order/rekey.ts`（下一节），得 `order-exhausted` 时整次拒收。

## 局部重键（输出 26）

`placeInGap(index, lo, hi, n, exclude?)`：`lo`、`hi` 是全书键序里这个空隙两侧的下标（可以在两端之外，表示排在最前、最后），`n` 是这批新键的条数，`exclude` 是要挪的那一组（输出 28，先从键序里拿掉再算空隙与段）。

1. 先 `keysBetween(A, B, n)`；都不长于 24 就返回，`rekeyed` 为空。
2. 否则 `w = 1, 2, 4, …, 256, 500`：段是空隙左边 `min(w, 左边剩下的)` 条与右边同样多条，段外紧前、紧后两个键（到头时为 `null`）之间 `keysBetween` 生成“段长 + n”个键；都不长于 12 就用这一段，两边都到头也停；`w = 500` 仍长于 12 时用这一段。
3. 按原先后依次分配：左段、这批新的、右段。有长于 256 的、或段里的变更数加上这次修订已改的对象数超过 2000 时返回 `order-exhausted`（输出 33 的计数由调用方传进来）。
4. 返回新键与 `rekeyed`（段里每条的 id 与新键）；调用方把新键写进 `key-index` 的写时副本，后面的批看得到。

调用方（预解析、第一次讲到时排先后、挪动）对 `rekeyed` 里的已有变更走 `#derive` 改 `at`；这次请求写的变更直接换掉请求里的键；按输出 28 挪过的留在 `moved`；其余的 id 进 `impact.rekeyed`（去重，同一条被重键几次只记一次，存最后的键）。派生对象的版本冲突检查（plan.md）跳过只因重键改到的变更；之后的写入按 `index.touched` 照常看得到它们被改过。还原（第 3 片）生成补偿时跳过 `impact.rekeyed` 里的变更的 `at`，依赖计算（输出 12）也不把这些 `at` 算作改过的地址。

**阈值写成常量**：`REKEY_TRIGGER = 24`、`REKEY_TARGET = 12`、`REKEY_SIDE_MAX = 500`，放 `src/core/limits.ts`，注释链接 revisions 输出 26。

## 讲述（输出 30）

- 没给 `order` 的正文讲述：按发生点插在同章最后一条发生点在它前面的能定位正文讲述之后，没有时排在本章最前（`edge: start` 的读取位置讲述仍在前，第 4 片），后面的讲述 `order` 各加一（改到别的变更时走 `#derive`）；细纲与定位不到的正文排在本章已有之后。加一后超过 1 000 000 拒收 `invalid-telling`（`order-out-of-range`）。
- 细纲转正文：同一 id 只允许 `outline → chapter`、同章；其余 `source-change`；正文讲述改章 `written-telling-moved`。
- 不给 id 的转正文：写完后同章恰好一条原样留着的细纲讲述时合成（留 id 与 `order`，标注按种类合并，新写的优先）；几条时 `telling-ambiguous` 列候选；没有就新建。

## 第一次讲到时排先后（输出 27）

写入前没有正文或细纲讲述、写入后有、且没有先后的变更：合法范围的下界取普通前因、`involves` 与参与者出场点所指的那一拍、子线切口里最晚的，上界取普通后果里最早的；首选位置在范围外时夹到边界紧旁；下界不早于上界时不排，`impact.unplaced` 记 `no-legal-position`；章不在章序里记 `chapter-not-in-order`。请求给了 `at` 的不排。

**算法**（几条同次排、后排的看得到先排的键）：同一次写入里只在写入后的候选世界（待排的拍还没有键）上算一次主序，再按讲述顺序扫一遍，维护“扫到此处为止主序讲述所讲的变更里最晚的键”（变更自己的键）。扫到一条待排拍的新讲述时，首选位置是这个键紧后面（与全书下一个键之间）；排在首选位置的拍把自己的键并入这个最大值（它紧接在最大值之后，等于接在主序末尾）。被夹到边界的拍可能不在主序上：遇到它时对它之后的部分重算一次主序再接着扫（少见，不进热路径）。不在每排一拍后整份重算。性质测试拿“每排一拍就在更新后的世界上整份重算主序”的朴素实现对照（n ≤ 10 的随机章、讲述、前因与待排拍，固定种子）；两者不同时以朴素实现为准改算法。

## 因只能早于果（model 输出 39，revisions 输出 28）

- `causedBy` 的写入校验照 model 输出 39：按改前改后 `change` 集合的差分判新增（`missing`、`undone`、`self`、`duplicate`），完整候选图判环（同时组缩成一个点），前因在子孙线或旁支线上拒收（`line-unreachable`）；读取时给每条前因分类（普通、跨世界线、够不着）。
- 倒置的检测只看输出 28 第一条列的边；挪动组按第二条从后果沿“谁以它为普通前因”在各自线视图里走、带同时组成员、只收不晚于 C 的；整组用 `placeInGap`（空隙是 C 与全书里比 C 大且不在组里的最小键之间，`exclude` 是这一组）一起生成；反复挪最早的 C；再按 `adjust.follow`；再挪一次。`follow` 一项的 `after` 也在它的 `changes` 里、或 `changes` 有重复时拒收 `invalid-at`。没带 `adjust` 而第一次挪动非空：`causal-inverted`，详情列边与要挪的变更。带 `adjust`：本能力要挪的与 `moves` 按集合比，不同 `adjust-mismatch`。挪到的变更含分叉切口、触发处、结束点：`causal-inverted`（`fork-anchor`）；挪后越界、已结束照 worldlines 输出 3。挪过的变更不算改过（不查套上），套不上的照输出 4 列进带来的变化；`impact.moved` 列出全部。
- `WriteRequestSchema` 加 `adjust?: {moves, follow?}`；预览结果另给倒置的边、要挪的变更与挪后的先后。

## 核对点的缺省位置（model 输出 45 第三条）

第 1 片的算法挪进派生段：所有键定下之后（第二次挪动之后）、自动记账之前，在那时的候选世界上按主序算；`invalid-point` 照第 1 片。

## 上界（输出 3、33）

`invalid-change`：一句话非空、无换行、≤ 200，描述 ≤ 20 000，“为什么”≤ 1000，前因 ≤ 100；修订改的对象（含派生）> 2000 时 `too-large`。

## 测试

新 `tests/rekey.test.ts`：都经 `World` 发布（每批 50 拍，相对位置或第一次讲到时排先后），周围先有 200 条别的变更：

- 四种插入模式各 2 万次：同一空隙接连插入（上邻居不变，接在上一条后面，即“结局先排、从头往后写”）、同一空隙前插（下邻居不变，每次紧贴它之后）、全书追加与全书前插（`{edge}`）、两个空隙交替各 1 万次。每种都不得 `order-exhausted`，全书最长的键不长于 24（仓库外用 4.0.0 模拟过，四种都是 24；追加、前插是 4，不触发重键）；全书键序逐条严格递增、与每次写入前的相对先后一致（按 id 比对整份顺序，抽每 500 次一查）。
- 修订里的派生改动条数：触发重键的修订，`ops` 里改 `at` 的变更数等于“这次写的 + `moved` + `impact.rekeyed`”，`impact.rekeyed` 不含这次请求写的与挪过的、没有重复；记下 2 万次里每次重键的 `rekeyed` 条数，断言最大不超过 1000、平均不超过 300（模拟值：同一空隙接连插入平均 228、最多 228，前插平均 2，交替平均 53、最多 256），并打印分布。
- 取段：手工造“空隙两侧都是长键、再往外才有短的”的世界，断言段长按 1、2、4 翻倍、停在第一个能让整段不长于 12 的段；两边一边到头时只往另一边扩；造“每边 500 条都放不下”的世界（直接写的长键挤满），断言照用并不长于 256，再挤到超过 256 时 `order-exhausted`；这次修订已有 1990 个对象时重键要改 20 条得 `order-exhausted`（不是 `too-large`）。
- 重键不改先后：触发重键前后，同一读取位置读到的值逐字相同；`impact.rekeyed` 里的变更不进 `moved`、不触发 `causal-inverted`（重键段里有一条因果边，两端都被重键）。
- 版本冲突与还原：另一路写入在重键前读到的版本上改 `impact.rekeyed` 里的一拍得 `version-conflict`；这次写入本身不因为段里的变更在 `baseVersion` 之后被改过而冲突。还原触发重键的那次修订：新写的拍删掉，`impact.rekeyed` 里的键保持现状，之后改过它们的 `at` 的修订不算依赖（不得 `has-dependents`）。
- 预览与发布逐字相同（含 `impact.rekeyed`）。

新 `tests/first-told.test.ts`（revisions 场景 10、11；几条同次排的先后；夹到边界后后面的拍；`chapter-not-in-order`；对朴素实现的性质测试）；`tests/causal.test.ts` 改写为新形状并加 revisions 场景 9（含 `follow` 引出第二次挪动、`adjust-mismatch`、`fork-anchor`、`follow` 自指与重复得 `invalid-at`）、model 场景 11；`tests/revisions.test.ts` 加相对位置（临时 id、同一空隙几项的先后：两项 `{after: X}` 先写的在前、两项 `{before: Y}` 先写的在前、`{after: X}` 与 `{before: X 的下一个}` 混写按 `puts` 先后、成环、锚点没先后）、`too-large`、`#derive` 对不在 `ops` 里且改前改后相同的对象不误删别的操作、派生对象的版本冲突（另一路修订改过同章别的拍的讲述后，带旧 `baseVersion` 往章首插一条正文讲述得 `version-conflict`，列出被加一的那几拍）；预览与发布逐字相同的用例覆盖带 `adjust` 的写入（revisions 输出 5）；`tests/points.test.ts` 的核对点缺省位置加“同一请求里新建拍与它的核对点、拍靠第一次讲到时排先后”。

## 验证

```bash
cd packages/nb-canon && bun test && bun run typecheck
CANON_DIFF_SEEDS=40 bun test tests/differential.test.ts
bun scripts/scale.ts
cd ../neuro-book && bun scripts/perf/canon-scale.ts
```

规模脚本本片起按 s1“规模脚本”表的第 2 行造数据（2 万拍全走第一次讲到时排先后，含“结局先排、从头往后写”），先核对打印的各类数量、最长的键（不长于 24）与重键次数、`impact.rekeyed` 的条数分布，再记发布中位数。
