# t09 设计审查第 3 轮的处理

审查对象：第三稿（`c4081f220`）的 `plan.md` 与 Spec。审查者：Claude Opus（`design-review-r3-opus.txt`，2 条），omp `@review`（`design-review-r3-omp.txt`，4 条）。omp 那份因上游连报 524 超时，跑满 120 分钟后被截停；续跑只补报告，没有第 5 条。

| 来源 | 结论 | 处理 |
|---|---|---|
| Opus 1、omp 3：持有后先推 `held`、开始数未读，再判；从 `unavailable` 重判时先推 `opening` | 成立，要改（两份说的是同一处时序） | 计划 S5 写明 `#hold` 的顺序：先订阅帧、再读快照判定，判过能用才 `#holds.set`、推 `held`、开始数未读、记 `main-opened`；从 `unavailable` 重判时不推 `opening`；`untrack` 只在数完时覆盖冻结的计数。Spec `bots/main-conversation.md` 输出 10 补“持有后先判、判过才算持有”一段，状态转换去掉 `unavailable → opening`，验收 7 的两次 `ensureMain` 补断言未读与 `botsChanged`。“Bot”页只在变成 `held` 或 `none` 时自动重开（S6） |
| Opus 2：三处 Spec 仍写“人设在开场里” | 成立，要改 | `bots/main-conversation.md` 验收 7 与 `agent/conversation.md` 输出 65、66 改为“岗位 Profile 的槽位”；计划第 4 节补一行 |
| omp 1：`open` 的结果按“联系人在这之后更新过”作废，首次打开会作废自己 | 成立，要改 | 计划 S6：作废只看现有序号 `asking`；回执到时联系人带 `unavailable` 就进不可用步、不附着；首次点联系人只附着一次，进 S6 的浏览器测试 |
| omp 2：分流加在 `host.open` 会被 contact-opener 自己再次命中；恢复与重借走 `openHere` | 成立，要改 | 计划 S6：`host.open` 不加分流；contact-opener 加 `openSession(id)`，只有 `focus-session` 的有归属分支与消息视图宿主的 `restore` 改走它；重借不改（联系人不可用时已 `detach()`） |
| omp 4：“必需工具声明在、实现没交出”进不了 `tools-missing` | 成立，要改 | 夹具改成“岗位必需、声明为 `foreground`”（照 `agent/agent.test.ts` 输出 4）；Spec 验收 7 与计划验收映射同改 |

第 3 轮是审查轮数上限。第 3 轮的 6 条都是 S5、S6 里的时序与接线细节，没有动到方向（官方槽位、bot 必须绑定 Profile、目录与快照两处判定）；改法都落到了具体的函数与入口。是否不再做第 4 轮设计审查、直接实施并由实现审查兜底，交开发者决定。
