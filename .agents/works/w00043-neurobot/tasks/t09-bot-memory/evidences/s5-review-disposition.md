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

## omp `@review`（S3+S5，审 `55733ce95`）

报告 `s35-review-omp.txt`，6 条（重要 2、建议 4），与 Opus 的 4 条不重叠。

| 条 | 结论 | 处理 |
|---|---|---|
| 1 岗位 Profile 把 `foreground` 工具列为必需时，空闲关闭后 `ensureMain` 推 `held`、下一次运行又不可用 | 成立，接受取舍 | 只在配错的 Profile 上出现（这个 bot 本来就用不了），修要另算 bot 会话的工具集；`main-conversation.md` 已知限制写明 |
| 2 `persona.md` 是指到挂载点外的链接时列出里没有，被当成没有人设，刷新悄悄覆盖两个槽 | 成立，要改 | 同 S3 Sonnet 第 3 条对 `memory` 的改法：列出里没有时再 `readPath`，`not-found` 才算没有，别的失败走不取快照、保留两个槽、`extensionFailed` |
| 3 目录通知派发中途退订的监听者同一轮仍被调用 | 成立，要改 | 调用前核对 `catalogListeners.has(listener)` |
| 4 文件名里的 `"`、`&` 让 `source` 属性断开 | 成立，要改 | 属性按内核 `Tag` 同样转义，标签预算按转义后的字节算 |
| 5 超限拦截对不写文件、但交出同形 `details.files` 的工具也触发 | 成立，要改 | 只认内置写入工具（`write`、`edit`，含 `eval` 里经同一链的调用），工具 id 从合同取 |
| 6 同进程 `changeProfile` 会得 `owned-session`，但 `SessionApi` 类型里没有这个码 | 成立，接受取舍 | 只影响编译期按码判断，`rewind` 等原有同样缺口；不改 |

修正在 `808169614`（agent：派发中途退订的不再调）、`0dee6780c`（bots：人设按 `readPath` 的码判、`source` 转义与按转义后字节计预算、超限拦截只认内置写入工具），Opus coder，[修正报告](s35-fix-report.txt)；四条在修正前的 HEAD 上都复现了，五个变异抓到。为复用转义规则，nb-harness 把 `escapeAttribute` 经 `@notnotype/nb-harness/prompt` 导出；agent 的 contracts 新增 `BUILTIN_WRITE_TOOLS`。Spec 补转义与退订（`memory.md` 输出 5、上限表，`agent/sessions.md` 输出 33）。
