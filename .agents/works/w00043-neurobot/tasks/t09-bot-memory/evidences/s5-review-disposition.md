# t09 S5 实现审查的处理

审查对象：`caf401de7..55733ce95`。Opus（`s5-review-opus.txt`）4 条建议；omp `@review` 审 S3+S5，报告回来另行处理（快速审查）。

| 条 | 结论 | 处理 |
|---|---|---|
| Opus 1 `#ensure` 先查目录、后判封住：停止时 `agent.profiles()` 抛 `SessionTableStopping`，写出 `bots.start-failed` 等，目录恰好变了还会放掉持有 | 成立，要改 | `#availability` 之前判 `#sealed` |
| Opus 2 恢复持有后、新一轮数完之前未读与最后一句变 null，补数失败时一直 null | 成立，要改 | 新一轮没数完时显示冻结的那份；Spec 输出 10 写明 |
| Opus 3 “先订阅帧、再读快照”的先后靠两条链的 await 深度碰巧成立，替身测不出 | 成立，要改 | 有挂上之后才交回的订阅入口就用它；没有就在注释写明依赖，并加一条真实运行时的用例 |
| Opus 4 目录每次变化都对 `failed` 的 bot 重新 `hold`，打开阶段就失败的主对话每次整份回放日志 | 成立，要改 | 撤回主会话先前“`failed` 也重试”的决定：只重判不可用与已持有的，Spec 改写（`main-conversation.md` 输出 10 的“重判”） |
| S5 报告第 6 处：读快照失败不写诊断 | 主会话定补 | `#hold` 与帧触发的 `#recheck` 都写 `bots.main-snapshot-unreadable` |
| Opus 对第 3 处不一致：Spec 验收 7 写“`nbook.bots` 自己视图上的 `changeProfile`”，测试改成服务端视图加远程 | 记下 | 晋升核对时改措辞 |

## 修正

在分支 `w00043-t09/s5-fix`（`0fa1773ed`、`0ec40c01f`，Opus coder，[修正报告](s5-fix-report.txt)），omp 审完后并回 `w00043-t09/impl`。五个变异都抓到。第 3 条没有现成的“挂上之后才交回”的订阅入口（只有会话表的 `subscribeOpened`，给远程层用），加入口要改 agent 合同，改为注释写明依赖并加一条真实会话表的用例：抓得到把读快照挪到订阅之前，抓不到会话表订阅里多一两层微任务的退化，接受。诊断码在 `SessionUnavailable` 以外记 `"error"`；封住之后已持有的照旧交回 ok（沿用原行为）。
