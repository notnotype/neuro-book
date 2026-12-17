# 第 6 片交回与处理（2026-12-17）

Sonnet 编码子代理实现，提交 `138dbe67c`（nb-canon 源码）、`f94e57b75`（新用例与第 2、3 片遗留用例）、`1908a4aab`（应用侧跟上线表合同）、`8af3ca88c`、`a45de2aab`（变异补的用例）、`e65ebce88`（规模脚本分开数继承与子线自己的拍）。规模追加在 [scale.txt](scale.txt) 的“第 6 片收尾”。

- 线表：线只由定了、生效的分叉定义，存在不分模式；子线只继承父线视图里有先后、不晚于切口的记录；计划线、`line-planned`、`binder-line-planned` 去掉。
- 分叉校验：把已有分叉的切口或触发处改成设想、去掉结束点的先后都拒收 `invalid-fork`。
- 还原补偿：守住“已有的分叉照旧可建、子线记录不越界”，细项带 `blockedBy`（定义线的分叉与它的切口、触发处）；Spec revisions 输出 11 原已写。
- 波及面 `blast` 换成 `outOfBounds`、`sharedPast`、`unreachable`、`untold`、`chapters`（worldlines 输出 10、20）。
- 前几片遗留：子线没有自己讲述时章末读不到带过去的值（第 1 片）已修；子线上第一次讲到时排先后的下界（第 2 片）、待定决策的拍跨线（第 3 片）补了用例。
- 变异 11 处全杀死（两处第一次存活，补用例后杀死：first-told 子线下界、affected 的没有先后的子线记录）。

## 偏差与去向

| 偏差 | 处理 |
|---|---|
| 子线上读切口那章之后的章开头、章末尾，位置抬到带过去的合成事件之后（`afterCarry`、`MainOrder.lastChapterThrough`），Spec 没写 | 补进 worldlines 输出 6 的 planned 句；记进待确认 |
| 世界线类补偿问题的 `detail.forks` | 内部用来算 `blockedBy`，接受 |
| 设想分叉也分到线 id | 与输出 14 一致（设想不定义线，但写入时 `tmp:` 照常换成正式 id），接受 |
| 挪切口让子线记录越界：写入接受、成待处理；把子线记录挪到切口之前：拒收 | 与 worldlines 输出 3、19 一致 |
| `untold` 只数带章的讲述 | 与输出 20 一致 |
| `lines-differential` 生成器按 id 排序取记录：`view.records.changes` 在增量视图与重建视图里迭代顺序不同 | 生成器的做法接受；读取结果的列表顺序是否受影响排进第 8 片核对（输出 8 要求逐字相同） |
| 子线上发布一次记账中位约 290 毫秒（预算 100；t34 旧实现 185） | 并进收口后的发布性能 Task；嫌疑之一：`afterCarry` 每次章位置换算都把主序扫一遍（`lastChapterThrough` 是线性的） |
| 应用 plot 插件的类型错误 353 到 380（还在用去掉的 mode 参数） | t58 |

## 复跑结果

- nb-canon `bun test`：1152 过 0 败，退出 0；`bun run typecheck` 退出 0。
- 差分 `CANON_DIFF_SEEDS=40`：43 过 0 败，退出 0；线差分 `CANON_LINE_SEEDS=40`：44 过 0 败，退出 0。
- 应用 canon backend 与两进程测试：20 过 0 败，退出 0。
