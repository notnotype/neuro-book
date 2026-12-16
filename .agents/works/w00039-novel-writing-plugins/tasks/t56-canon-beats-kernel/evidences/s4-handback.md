# 第 4 片交回与处理（2026-12-16）

Sonnet 编码子代理实现，提交 `459aca737`、`b14649c85`、`7aee397b0`。规模与发布栈采样追加在 [scale.txt](scale.txt) 的“第 4 片收尾”。

- 第 1 片留下的 21 个 `test.skip` 全部放开：20 个断言没动；`tests/edits.test.ts` 的辅助函数 `outcome` 比较 ops 时去掉 `anchor`（读取位置讲述的 `anchor` 是请求 id，revisions 输出 8，同一预览带不带请求 id 只差在这里）。
- 恢复“第 N 章起生效”，没有讲述时“稍后才生效”。
- 落点改走 `placeInGap`；“同一章末尾连记”只测 2000 笔（每笔整次发布，2 万笔超过 14 分钟），最长键 24、重键 18 次。接受：取段逻辑与第 2 片 2 万次的四种模式同一函数。
- 变异：章首讲述永不并入、`startOf` 忽略章首讲述、总是并入、在场忽略下界、关掉 `telling-order-mismatch`，都有用例失败；在场上界取 `<=` 是等价变异。

## 发布性能

改主序之前先采样（300 章 `--first-told`）：第一次讲到时排先后 41%、键索引 23%、引擎 22%、主序 16.5%、时间网络 14%；主序加时间组合计 25% 到 30%，不是大头，没做按章增量。做了两件：同一次写入共用时间组与主序（`order/changes-memo.ts`，按变更对象引用判同，依赖变更对象写入后深冻结）；键索引更新改归并。300 章中位 167 → 142 毫秒。

1000 章验收：默认形状“最新一章发布一次记账”中位 226 毫秒（t56 动工前 204，预算 100）；`--first-told` 458（第 3 片 538）；`--first-told` 打开 2115 毫秒，超预算 2000（第 3 片 1985）。

处理：发布超预算在 t56 前就有，t56 默认形状多约 10%；不挡 t56，t56 收口后另开 Task 做发布性能（第一次讲到时排先后的逐拍放置、时间网络重建、引擎增量），打开 2115 在第 8 片收尾再量一次。记进待确认清单。

## 应用侧

`s1-red.txt` 里归第 4 片的：`text-drafts`、`text-tab` 22 过转绿；`canon.test` 6 败降到 5 败，其中 4 条是旧形状 `at`（第 8 片）。

第 5 条“view-denied”（project 输出 24、场景 8）是第 1 片引入的回归：`positionWithin` 原来按章序比，第 1 片改成按先后比；空书里“第 2 章开头”与“第 3 章末尾”都换算到初值点，截到第 2 章开头的视图读第 3 章末尾被放行。放进第 5 片第一项修。

## 偏差与去向

| 偏差 | 处理 |
|---|---|
| 讲述读取带 `class`（main、flashback、foreshadow、merged、unmerged）与 `chapterMissing`，`TellingFilter.line` | 与 Spec project 输出 tellings 一行的 planned 一致；字段名在第 8 片写进远程合同 |
| `invalid-telling` 新原因 `reading-telling-forbidden`、`reading-telling-changed` | 第 8 片写进 Spec（revisions 输出 8 只写了 `invalid-telling`） |
| `PublishOptions.readingTellings`、`Engine.classify`、`landingAt` 取代 `landingKey` | 内部接口，接受 |
| `ChangeFilter` 没有 `told: none` | 第 8 片（s8 计划已有） |
| 差分测试生成器没加读取位置的讲述 | 第 8 片补（已补进 s8 计划） |
| 规模脚本默认形状不记读取位置的讲述（预生成的键会撞章末落点） | 接受，`--first-told` 里有 100 条 |
| 共用主序与归并之后没单独做变异，40 种子差分在共用之前跑的 | 主会话复跑 40 种子，见下 |

## 复跑结果

- nb-canon `bun test`：1125 过、0 跳过、0 败，退出 0；`bun run typecheck` 退出 0。
- 差分测试 `CANON_DIFF_SEEDS=40`（共用主序之后的 HEAD `7aee397b0`）：43 过 0 败，退出 0；canon 后端与两进程测试 18 过 0 败，退出 0。
