# 第 1 片：新形状、先后键、主序与读取换算

本片是一次性的形状切换：`StoryChange` 的旧字段一去，引擎、世界、线、时间、服务与测试都要同时跟上，所以不再细拆。片内可以分几次本地提交，但每次提交 nb-canon 的 `bun test` 与 `bun run typecheck` 都要过；做不到就只在片尾提交一次。

## 做什么

1. **形状**（`src/core/schema.ts`、新 `src/core/limits.ts`）：照 plan.md“关键设计”第一节。`Point` 的 `line` 不写时：`initial` 是主线，`before`、`after` 是所指变更的线（model 输入表）。存下时主线的 `line` 省略（现有规则）。`causedBy` 的 schema 先改成 `{change, note?}[]`，旧的互斥校验删掉（因果的其余写入规则在第 2 片）。时间说法加 `quote`（`nb-time/src/statements.ts` 同步，`validateStatements` 只查原话非空、无换行、不超过 200 码元，`lowerStatement` 跳过它）。
2. **键**（`src/order/keys.ts`）：`keyBetween(a, b)`。算法：A、B 读成 `n/62^len` 的小数（没有 A 是 0，没有 B 是 1）；对 L = 1..256，在 `(A·62^L, B·62^L)` 里取整数，有就取最接近 `(A+B)/2·62^L` 的，平局取小，写成 L 位 62 进制（这时它不会是 62 的倍数：若是，L−1 位时已经有解）；到 256 仍没有时返回 `order-exhausted`。`isValidKey`：非空、只含 62 个字符、不以 `0` 结尾、不超过 256。
3. **同时组与主序**（`src/order/groups.ts`、`main-order.ts`）：照 model 输出 42、43、44，先不做“并入读取位置的讲述”（第 4 片），`edge` 讲述在本片当作不是候选。比较用的先后：线视图里有先后的变更按键排出名次，同时组取组内最小名次。主序：候选讲述按（章序下标、`order`、讲述 id 的数值部分）排，耐心排序加上界二分（`tails[k] <= v` 往后放），前驱取当时 `tails[lo-1]`。补叙与预叙按输出 43 判。章末尾：按章序走主序讲述、维护所讲先后的最大值，某章没有主序讲述时等于上一章；开头按输出 44 第一、二项（第三项在第 4 片）。`resolve` 处理五种读取位置与 `position-invalid`（那一拍不存在、没有先后或不在线视图里）、`chapter-not-found`。
4. **点**（`src/order/points.ts`）：照 plan.md。核对点比较时点与条目出场都走它；落空进待处理 `point-lost`（带对象与原因），核对点不比较，条目当作从头就有。核对点没给 `place` 时按 model 输出 45 第三条在写入时算一次存下（要正文的发生点，复用 `world/tellings.ts` 的定位）。
5. **引擎**（`src/engine/incremental.ts`、`reference.ts`、`types.ts`、`views.ts`、`pending.ts`）：照 plan.md。删掉 `progress`、`plannedAt`、`PlanProgress`、计划兑现与拆出的一切。`ChangedAt.at`、`UpcomingNamespace.from` 改成 `{change 的键与线}` 或点（project 输出 32、model 输出 37 的 planned 句）。待处理的排序（model 输出 16 planned 句）：带先后的按四元组、带发生点的其后按章序与段、没有排序位置的最后；去掉“章已删除”。
6. **世界**（`src/world/world.ts`）：删前史补位（`placePrehistory`、`changeKey`、`tailKeys`）。写入请求的 `at` 本片先只认直接写的键（`invalid-at`、`order-taken`）与不写；相对位置在第 2 片。章序调整只改换算（model 输出 3）。就地改、记一笔的剧情变化本片落点按“读取位置换算出的点”：点是 X 之后就排在 X 紧后面、X 之前排在 X 紧前面、初值点排在线视图最前（revisions 输出 8 planned 句的前半），**读回核对暂时照现行在新变更之后的那一点读**（现行已实现的说法），第 4 片换成在读取位置读。写入时“已写”的检查改成“定了、已记账、有先后”（revisions 输出 3 第 6、11、12 条 planned 句）；本片新建变更的 `booked` 由写入者给，自动记账在第 3 片。
7. **线与时间**：`lines/table.ts` 的全序改按键（计划线的去除在第 6 片，本片只把 `kind === "plan"` 的判断换成“没记账”以保持编译与现有用例的含义）；`time/network.ts` 事件按模式成员（time 输出 1、17）；`time/state.ts` 的对不上按键、同时组不比（time 输出 5，给 `placementMismatches` 加可选的同组判断）；删 `time/prehistory.ts`。
8. **日志**：`src/node/log.ts` 的 `LOG_FORMAT = 3`；格式 1、2 本片暂走现有“不认识的格式，只读”。
9. **服务读取**（`src/service/`）：只做编译与含义不变的跟进：`changes` 的顺序改按键、没有先后的在最后按 id；`before` 按换算的点；去掉 `kind`、进展、剧情线的筛选（新筛选在第 8 片）。`pending` 分组缓存键用换算后的点。
10. **测试迁移**：`tests/fixtures/world.ts` 的 `chapter(id, key)` 改成生成一个按（章下标、key）单调的先后键，并给变更补一条该章的细纲讲述（`order` 按 key 排）——这样现有按“第 N 章开头、末尾”断言的用例含义不变。专测被删行为的用例（计划部分兑现、前史排序、章已删除、`rekeyed`）删掉，由新用例取代（model 场景 3→13、6 改写）。`tests/sample/`、`src/sample/convert.ts`（把原型样本换成写入请求的样本工具，不是用户数据迁移）按新形状映射：原型的已写是定了、已记账，计划是定了、没记账，未排章不写 `at`，兑现与拆出照提案对应表合成。
11. **规模脚本**：`scripts/scale.ts` 与应用 `scripts/perf/canon-scale.ts` 改成 project 输出 14 的新形状（每章 20 拍：15 拍定了、已记账、有正文讲述，5 拍定了、没记账、只有细纲讲述，`order` 显式给），去掉计划兑现；先打印造出的讲述数核对形状。应用的 `src/plugins/canon/testing/*.ts` 同步换形状，canon 后端测试能跑。

## 不变量

- 键只在发布时生成，存进修订；重放不重新生成。
- 引擎结果与整本重算逐字相同（差分测试）；主序与换算不读正文。
- 两种模式换算到同一点。

## 测试

新：`tests/order-keys.test.ts`（性质：随机两个合格键之间生成的键严格在中间且合格式；对长度不超过 2 的所有候选暴力核“最短、最近中点、平局取小”；空世界第一个是 `V`；逼到 256 得 `order-exhausted`）、`tests/main-order.test.ts`（场景 12；性质：n ≤ 12、键随机有重复、随机同时组，对暴力枚举全部子序列核主序集合、分类、各章开头末尾；不变式：各章末尾随章序不降、开头不晚于末尾）、`tests/points.test.ts`（落空两种原因、比较次序“之前 < 自身 < 之后”）。改：`differential.test.ts` 生成器加挪键、去键、改确定度与已记账、改章序；`model.test.ts` 场景 4、6；`time.test.ts` 场景 2、4。

## 验证

```bash
cd packages/nb-canon && bun test && bun run typecheck
CANON_DIFF_SEEDS=40 bun test tests/differential.test.ts
bun scripts/scale.ts
cd ../neuro-book && bun scripts/perf/canon-scale.ts && bun test src/plugins/canon/backend src/plugins/canon/two-process.test.ts
```

开工前在分支起点先跑两份规模脚本记基线（`cat /proc/loadavg` 低于 14）。变异检查：注释掉引擎里“被指的变更改键时指向它的核对点、出场变脏”，差分测试要失败。

提交边界：本片全部改动一次（或几次各自全绿）提交；证据 `evidences/s1-scale.txt` 写原样命令与数值。
