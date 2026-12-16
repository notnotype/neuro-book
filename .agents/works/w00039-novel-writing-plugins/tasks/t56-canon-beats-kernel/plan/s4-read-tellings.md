# 第 4 片：读取位置的讲述与讲述读取

依据 model 术语“读取位置的讲述”、输出 20、25 到 27、29、43、44；revisions 输出 8、9、22 到 25 的 planned 句与场景 2、8、12；model 场景 16。

## 写

- 就地改的剧情变化、记一笔（`recordDelta`）、语义档记一笔（`recordNote`）、一次改几处（`editEntries` 剧情意图）新建的变更：定了、已记账（第 3 片的缺省），带一条读取位置的讲述：作者写的来源 `ui`，Agent 与后台任务 `note`，`anchor` 是请求 id，章是读取位置的章，`edge` 是开头或末尾。`order`：末尾排本章最后（最大加一，没有为 1）；开头排在本章已有 `edge: start` 之后、别的之前，后面的各加一（派生改动）。
- 落点（第 1 片已按换算点）保持；读取位置本身是 `initial` 时 `intent-not-allowed`。
- 读回核对改在读取位置读（与创作修改相同）；删掉“在新变更之后的那一点读”的旧路径（`world/edits.ts`、`world/entry-edits.ts` 的读回与 `previewEdit` 的 `route: {kind: "change", at}`，`at` 改为生成的键并带 `line`）。
- 写入请求新写带 `edge` 的讲述、或改已有这类讲述的 `edge`、来源、章、`anchor` 时拒收 `invalid-telling`；原样留着的不算。

## 读

- `mainOrder` 加“并入读取位置的讲述”（model 输出 43 第五条）与“第 N 章开头”第三项（输出 44）。并入的讲述不影响最长一串、不判补叙预叙。
- `tellings` 读取（`service/reads.ts`）另可给线：每条讲述带章里第几、“章已不在”；候选讲述带主序、补叙或预叙，读取位置的讲述带并入与否。
- 提示 `telling-chapter-missing`（细纲讲述的章不在章序里）、`telling-order-mismatch`（同章两条能定位的正文讲述 `order` 与发生点先后相反，给后一条）。
- 本章涉及的条目（输出 20）：这条线视图里在这一章有讲述（含失联的正文、细纲、读取位置的讲述）、属于这个模式的成员的变更，加讲述在这一章的核对点。
- 在场（输出 29）：先后上两点之间（前不含、后含）、这个模式的成员里有先后、套上的；`involves` 与参与者的出场写入检查按“它的先后上已出场，没有先后的不查”。

## 启用前的位置标第几章（components 输出 6）

第 1 片把启用前的提示退成了“稍后才生效”（`render/entry.ts`）。本片有了读取位置换算后恢复“第 N 章起生效”：N 是这条线上第一个章末尾已在启用那条变更之后的章，用主序的章末尾换算二分查找；没有这样的章时仍写“稍后才生效”。`tests/rendering.test.ts`、`tests/components.test.ts` 改回按章号断言，另加一条“启用的变更没有讲述”得“稍后才生效”。

## 测试

`tests/edits.test.ts`、`tests/entry-edits.test.ts`：model 场景 16（末尾、开头、开头再记一笔、重讲不影响、Agent 的 `note`）、revisions 场景 2 与 12（新书第一次记一笔、子线上排在切口紧后面）、场景 8 的 planned 句；`tests/main-order.test.ts` 的性质测试加入随机的读取位置讲述，加不变式“在某章开头或末尾写下新拍后，按同一位置读回含它”；`tests/tellings.test.ts` 加两种新提示与分类；`tests/cast.test.ts` 场景 8 的 planned 句。

## 验证

```bash
cd packages/nb-canon && bun test && bun run typecheck
CANON_DIFF_SEEDS=40 bun test tests/differential.test.ts
bun scripts/scale.ts
cd ../neuro-book && bun scripts/perf/canon-scale.ts
```

**完整写入路径的预算验收**：派生链到本片齐了。规模脚本加 s1“规模脚本”表第 4 行的形状，按 project 输出 14 逐项验收（打开、随机读、按计划模式第一次读、发布一次记账、改常出场条目的初值），数值与负载写进 `evidences/scale.txt`。发布超过 100 毫秒时本片就把主序改成按章增量（只重算这次写入碰到的章及之后的末尾与开头），再量一次。

## 第 2 片留下的

- `world/landing.ts` 的 `landingKey` 还用普通 `keyBetween`，不走 `placeInGap`：在同一章开头或末尾一再记一笔会不重键地变长到 `order-exhausted`。本片接读取位置的讲述时改走 `placeInGap`，`tests/rekey.test.ts` 加“同一章末尾连记 2 万笔”一种。
- 发布性能：第 2 片的 `canon-scale.ts --first-told` 最新一章记账中位 522 毫秒（默认路径 221）。采样里 `timeGroups`（每次整份并查集）与 `mainOrder` 在第一次讲到时排先后、因果检查、核对点缺省位置、引擎里各算一遍。先让同一次写入共用一份 `timeGroups` 与候选世界的主序，再按上面的“完整写入路径的预算验收”量，仍超再做主序按章增量。
