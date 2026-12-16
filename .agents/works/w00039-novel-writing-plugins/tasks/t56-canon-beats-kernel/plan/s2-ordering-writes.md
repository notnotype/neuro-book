# 第 2 片：写入时的先后与讲述

依据 revisions 输出 3（planned 各句）、26 到 28、30、33，model 输出 39、41。代码放 `src/world/ordering.ts`、`src/world/telling-writes.ts`，由 `World.#publish` 的“派生改动”一段按 plan.md 的顺序调用；预览（`preview`）走同一段。

## 派生改动的出口

`World.#derive(ref, after)`：表里换成新对象；对象已在 `ops` 里时按改前改后重算那一项，不在时追加 `modify` 并记进 `changed`；改前改后相同的去掉。现有 `#rewriteChange` 的两处调用（缺省 `carry`）改用它。派生改动受 revisions 输出 7 的版本冲突（被挪的、被加一的讲述所在变更都算），`binds` 不含它们（输出 21）。

## 讲述（输出 30）

- 没给 `order` 的正文讲述：按发生点插在同章最后一条发生点在它前面的能定位正文讲述之后，没有时排在本章最前（`edge: start` 的读取位置讲述仍在前，第 4 片），后面的讲述 `order` 各加一（改到别的变更时走 `#derive`）；细纲与定位不到的正文排在本章已有之后。加一后超过 1 000 000 拒收 `invalid-telling`（`order-out-of-range`）。
- 细纲转正文：同一 id 只允许 `outline → chapter`、同章；其余 `source-change`；正文讲述改章 `written-telling-moved`。
- 不给 id 的转正文：写完后同章恰好一条原样留着的细纲讲述时合成（留 id 与 `order`，标注按种类合并，新写的优先）；几条时 `telling-ambiguous` 列候选；没有就新建。

## 先后键（输出 26）

相对位置 `{after}`、`{before}`、`{edge}`（可指同请求里的临时 id）在发布时换键：邻居在**全书**所有剧情变更的键里找（维护一份按键排好的数组，写时复制、二分插入），`{edge}` 按变更所在线的视图（子线 `{edge: "start"}` 等于 `{after: 切口}`，主线视图空时取全书最大键之后，全书空取 `V`）。同一空隙几项按 `puts` 先后；互指成环、指向不存在或没先后的拒收 `invalid-at`。

## 第一次讲到时排先后（输出 27）

写入前没有正文或细纲讲述、写入后有、且没有先后的变更：首选位置按主序（第 1 片的 `mainOrder`，用写入后的候选世界算），合法范围的下界取普通前因、`involves` 与参与者出场点所指的那一拍、子线切口里最晚的，上界取普通后果里最早的；在范围外夹到边界紧旁；下界不早于上界时不排，`impact.unplaced` 记 `no-legal-position`；章不在章序里记 `chapter-not-in-order`。几条按各自新讲述的讲述顺序依次排，后排的看得到先排的键。请求给了 `at` 的不排。

## 因只能早于果（model 输出 39，revisions 输出 28）

- `causedBy` 的写入校验照 model 输出 39：按改前改后 `change` 集合的差分判新增（`missing`、`undone`、`self`、`duplicate`），完整候选图判环（同时组缩成一个点），前因在子孙线或旁支线上拒收（`line-unreachable`）；读取时给每条前因分类（普通、跨世界线、够不着）。
- 倒置的检测只看输出 28 第一条列的边；挪动组按第二条从后果沿“谁以它为普通前因”在各自线视图里走、带同时组成员、只收不晚于 C 的；反复挪最早的 C；再按 `adjust.follow`；再挪一次。没带 `adjust` 而第一次挪动非空：`causal-inverted`，详情列边与要挪的变更。带 `adjust`：本能力要挪的与 `moves` 按集合比，不同 `adjust-mismatch`。挪到的变更含分叉切口、触发处、结束点：`causal-inverted`（`fork-anchor`）；挪后越界、已结束照 worldlines 输出 3。挪过的变更不算改过（不查套上），套不上的照输出 4 列进带来的变化；`impact.moved` 列出全部。
- `WriteRequestSchema` 加 `adjust?: {moves, follow?}`；预览结果另给倒置的边、要挪的变更与挪后的先后。

## 上界（输出 3、33）

`invalid-change`：一句话非空、无换行、≤ 200，描述 ≤ 20 000，“为什么”≤ 1000，前因 ≤ 100；修订改的对象（含派生）> 2000 时 `too-large`。

## 测试

新 `tests/first-told.test.ts`（revisions 场景 10、11；几条同次排的先后；`chapter-not-in-order`）；`tests/causal.test.ts` 改写为新形状并加 revisions 场景 9（含 `follow` 引出第二次挪动、`adjust-mismatch`、`fork-anchor`）、model 场景 11；`tests/revisions.test.ts` 加相对位置（临时 id、同一空隙几项的先后、成环）与 `too-large`；预览与发布逐字相同的用例覆盖带 `adjust` 的写入（revisions 输出 5）。

## 验证

```bash
cd packages/nb-canon && bun test && bun run typecheck
CANON_DIFF_SEEDS=40 bun test tests/differential.test.ts
cd ../neuro-book && bun scripts/perf/canon-scale.ts
```

规模脚本每章的写入要真的触发“第一次讲到时排先后”（本片起脚本里细纲讲述的 5 拍不给 `at`），核对发布中位数仍在 100 毫秒内。
