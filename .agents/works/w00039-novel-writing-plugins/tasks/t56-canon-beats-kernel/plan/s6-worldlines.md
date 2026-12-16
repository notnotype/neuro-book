# 第 6 片：世界线

依据 worldlines 输出 1 到 6、10、12 到 14、17 到 20 的 planned 句，场景 10、11；revisions 输出 11 的分叉部分；ADR 0074 决策 6、7。

## 改法

- `lines/table.ts`：线由“定了、生效的分叉”定义，存在不分模式；`exists` 只给一个布尔；删计划线、`line-planned`、`binder-line-planned`、`plan-not-visible`、`effectiveLine` 的计划回退；不可建只剩日志里本来就有的情形（章序调整与删章不再让线不可建）。
- 视图（`lines/set.ts`）：父线视图里有先后、键不晚于切口的变更，与点不晚于切口的核对点（落空的留在自己的线上），加父线带过去的值；没有先后的父线变更不进子线；本线上没越界的与没有先后的。合成的带过去事件排在切口之后、“切口之后”的核对点之后（第 1 片四元组的约定；来历里 `key` 取切口的键，见交回摘要）。带过去只取已记账的。
- 越界（`world/line-rules.ts`）：子线记录的键不晚于切口拒收 `line-out-of-bounds`，没有先后的不越界；已结束的线键晚于 `endAt` 的新记录 `line-ended`。
- 分叉校验（`world/forks.ts`）：只对定了的分叉查；切口、触发处是父线视图里定了、有先后的变更（可以是叙述）；`endAt` 有先后，之后去掉它的先后拒收；让已有分叉不可建的写入（挪先后、去先后、换线、切口或触发处改成设想）拒收。删兑现计划分叉的那条例外。
- 受影响的线（`lines/affected.ts`）：“已写记录”读作已记账，只改没记账、设想或没先后的不改变实际结果；父线上一条变更的键跨过某子线切口也算线的结构变更。
- 预览新建定了的分叉时列出父线视图里先后晚于切口、没有带章讲述的变更（按先后），不复制（worldlines 输出 20）。预览的波及面改按输出 10 的 planned 句。
- 波及面（`world/blast.ts`）：按 worldlines 输出 10 的 planned 句补第 1 片删掉进展与计划之后的新字段。
- 还原补偿守分叉：已有分叉照旧可建、子线不越界（`invalid-fork`、`line-out-of-bounds`），并入第 3 片的 `revert-guard.ts`。

## 测试

`tests/worldlines.test.ts`：删场景 2、9 的旧用例，加场景 10、11，场景 1 与其余条目按新形状改写；子线上的就地改落在切口紧后面（输出 19）；读取位置的线（输出 12）；章讲的线与讲述（输出 13）；改分叉与改线归属的预览波及面（输出 10）；补偿被分叉挡住带 `blockedBy`。`tests/lines-differential.test.ts` 的生成器加挪键跨切口、分叉改设想。

## 验证

```bash
cd packages/nb-canon && bun test && bun run typecheck
bun test tests/lines-differential.test.ts
bun scripts/scale.ts
cd ../neuro-book && bun scripts/perf/canon-scale.ts && bun scripts/perf/canon-scale.ts --fork
```

`--fork` 按 s1“规模脚本”表第 6 行建 3 条子线，先核对打印的子线数与各线的拍数，再按 project 输出 14 最后一句验收每条线另算一次的时间。

## 第 2 片留下的

- 子线上第一次讲到时排先后（下界含子线切口，revisions 输出 27）第 2 片没写测试，本片在 `tests/first-told.test.ts` 补一条。
- 第 3 片留下的：“待定决策的拍不在同一条线上”拒收已实现、没有测试（要造第二条线），本片在 `tests/decisions.test.ts` 补。
