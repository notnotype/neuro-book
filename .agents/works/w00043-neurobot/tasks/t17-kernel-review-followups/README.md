---
schema: nbook.task/v2
taskId: t17-kernel-review-followups
status: done
updated: 2026-12-02
---

# t16 审查挖出的内核原有缺陷：真暂停误判、压缩先于受理、损坏后继续装扩展、占位装配解除只读、建会话早期漏放锁、只有会话头的日志、损坏后撤回、停止重入

## 目标与范围

跟进 [t16](../t16-kernel-narrow-window-defects/README.md) 两轮设计审查顺带查出、与 t16 的缺陷无关的内核原有缺陷，以及 t16 留作已知限制的“只有会话头的日志”（开发者 2026-11-22 定：t16 不扩范围，这些另建跟进）。审查报告与基线探针的结论见 t16 的 [第一轮](../t16-kernel-narrow-window-defects/evidences/design-review-omp.txt)、[第二轮](../t16-kernel-narrow-window-defects/evidences/design-review-r2-omp.txt)。

1. 回退后的真暂停被误判成中断：`rewind` 之后扩展在 `on.leafChanged` 里发一条路径事件，`leafSetBy` 被改掉，重开时补写 `runEnded{interrupted}`、关门（第二轮第 11 条；t16 的只读恢复继承同一判据）。
2. 运行中 `compact` 在受理批写下之前就交给运行边界，压缩方法可能已经开始执行，受理批随后写失败（第二轮第 14 条）。
3. 换 Profile 时装新扩展：第一个新扩展的 `mount` 写坏日志之后，后面的扩展照样装（第二轮第 17 条）。
4. 缺依赖的占位装配：Profile 找得到但缺扩展、以占位装配冷打开，补上依赖后的重新装配不重新解析原 Profile，就解除只读（第一轮第 12 条）。
5. 建会话在拿到存储句柄之后、失败收口之前调宿主资源，那里抛错时不放锁（第一轮第 3 条）；打开只有会话头的日志、解析 Profile 抛错时同样（第二轮第 13 条）。
6. 只有会话头的日志（t16 原第 4 处，留作 [`harness/session.md`](../../../../../docs/specs/harness/session.md) 的已知限制）：两轮审查对存储层发布与内核补完两种改法的全部发现（第一轮第 1、6、8、9、10、13、14 条，第二轮第 1–3、8–10、12、16 条）是设计这一条的输入；fork 补写的判断（目标被开着、只看有没有事件）一并处理。
7. 损坏会话上撤回扩展：撤回只排进重新装配，句柄坏了以后要么不摘下扩展、要么等运行退出点才摘，撤回已经返回、宿主释放了资源，扩展的回调、预览里的拦截还能被调到（第一轮第 15 条，第二轮第 4 条，第三轮第 1、5、6 条；三轮每轮都找出新路径，要整体设计“损坏之后由谁推进撤回”）。
8. 停止：损坏前已登记、收口批没写下的停止仍报成功；`abort` 在登记之后、记进在途表之前就发出状态帧，订阅者同键重入会写下两条受理记录（第二轮第 7 条，第三轮第 7 条）。

合同：[`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)、[`harness/session.md`](../../../../../docs/specs/harness/session.md)；第 6 条另牵 [`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 与 [`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md)。

## 当前状态

2026-11-22 经 nbdev 新建。

- 2026-11-30 开工（开发者要求编排模式、派 coder 并行）。第一段（Opus coder，分支 `w00043-t17/kernel-followups`，worktree `.worktree/w00043-t17`，提交 `26a325350`）：第 1、2、3、5（新建那一半）、8 条写成会失败的用例，6 条都因缺陷本身失败；第 4 条已由 `d2bbce5cd`（w00032 t46）与 `7f5dd99f2` 修掉，`harness/runtime.md` 已知限制里那句要删；第 5 条打开那一半已由 `7f5dd99f2` 修掉。报告：[evidences/stage1-report.txt](evidences/stage1-report.txt)。
- 第 6、7 条出了方案（报告末尾两节）。2026-11-30 开发者选“两条都按推荐”：
  - 第 6 条：`LogStore.create(header, firstBatch)` 一次写下会话头与第一批（临时文件加改名），改存储端口签名；存量只有会话头的日志打开时交 `session-incomplete`、不自动补；fork 同一指令 id 而起点不同得 `command-id-conflict`。
  - 第 7 条：日志坏了就经一处闸门让所有扩展失效，撤回交给 `mounts.detach` 直接清理、不等运行退出；坏会话上的预览照跑但不带扩展；撤回不等正在执行的扩展调用返回；坏了之后宿主自动关闭会话另立。
  第二段交回后，先把这两条写进 planned Spec，再派第三段实现。
- 第二段（Opus coder）修了第 1、2、3、5、8 条：`bd06ff43c`..`bf50f3602`，每条有变异检查（[记录](evidences/stage2-fix-report.txt)）。主 Agent 定：停止时收口批写失败交 `log-broken`（翻转 t14 一条用例的期望，依据 runtime 输出 30、33）；换 Profile 装上扩展时写坏日志交 `log-broken`；收口批写下、反应批写失败时 abort 仍交 `{aborted:true}`。
- 实现审查第一轮：Opus 6 条、omp 7 条（[Opus](evidences/impl-review-opus.txt)、[omp](evidences/impl-review-omp.txt)），去重 8 条全部属实，第三段修在 `749d8fb6d`..`79756d4d2`（[处理表](evidences/impl-review-disposition.md)，末尾列了 runtime.md、session.md 要改的字面，合入时一起改）。nb-harness 1117 通过，变异 12 个都被抓到；`test:affected` 只有负载下的超时，单独重跑都过。第二轮窄审查（[Opus](evidences/impl-review-r2-opus.txt)）3 条都出在“关闭等换 Profile 的装上”：两次装上并发、关闭先等装上再中止运行、第一个 mount 同步发起关闭；第四段修在 `b6abc8cd8`、`2083a5e4e`、`e22fc08e1`（[处理](evidences/r2-disposition.md)），装上一次只做一个，关闭改为先中止运行、再等装上、再摘下扩展。第三轮（[Opus](evidences/impl-review-r3-opus.txt)，审查上限）0 阻断 0 重要 4 建议，主 Agent 改了其中三条（`8587f13e1`：让出后重新受理前先查会话已关、队列写明受理项与下一项之间的时序、空格），“首个 mount 同步关闭”那条用例在新的关闭顺序下验不出登记先后，接受。
- 合入前验证（变基到 master 后）：nb-harness 1130 通过、typecheck、`test:affected --since master` 全过。2026-11-30 快进合入 master（`3eb42453a`）。第 1、2、3、5、8 条完成；runtime.md、session.md、extensions.md 要改的字面见两张处理表末尾，随后改。
- 2026-11-30 Spec 字面改完（`fb66d68b5`，Opus coder 按两张处理表与第三轮的一条，逐条对过代码）。对照中改正了处理表的一句：session 输出 17 的“受理中同键得 `command-id-conflict`”只在中止与别的指令之间成立，别的指令在队列里依次受理，后到的按受理记录重放或冲突。
- 第 6、7 条的 planned 条目写进 `harness/session.md`（输出 29–31 等）、`harness/runtime.md`（输出 128–130 等）、`harness/extensions.md`（输出 34）、`agent/sessions.md`（输出 32）、`bots/main-conversation.md`（输出 9），计划见 [plan.md](plan.md)（五片：存储一次写下、补与 fork 的判断、应用一侧、闸门、坏会话上的撤回）。核对代码后对方案的调整：视图拼槽今天只看“已撤回”，不经 `inactive`，闸门要另覆盖三处；`Mounts` 没有 `detach`，要新加；`writeAtomic` 分不出改名前后的失败；fork 不用在会话头加 `commandId`。待开发者定一处：损坏之后闸门是否包括 Profile 自己的处理函数、拦截与槽（推荐包括，Spec 已按推荐写）。

- 2026-12-01 第 7 条的待定（日志坏了之后，闸门是否也挡 Profile 自己的处理函数、拦截与槽）开发者同意推荐：一起挡，Profile 的模板照用（runtime 输出 128、extensions 输出 34 已按此写）。
- 2026-12-01 第 6 条第 1、2 片的快速审查：Opus 建议 5，omp `@review` 重要 2（fork 把首批损坏的目标当成功；fork 重发后目标索引没写时不登记父子关系）、建议 5。处理表 [evidences/impl6-review-disposition.txt](evidences/impl6-review-disposition.txt)：F1–F7 要改；Profile 声明的会话头值与旧版本打开过的只有会话头的日志两条写成已知限制（session.md“不承诺”已补）；新错误码与远程合同版本归第 3 片，第 1、2 片不单独先合入。修正与第 3 片派 Opus coder 在 `.worktree/w00043-t17b` 做。
- 2026-12-01 F1–F7 与第 3 片由 Opus coder 做完：`7cbe0343c`（存储加只读 `inspect`，fork 不把第一批坏了的目标当建好，只会被拒的新建先于宿主资源交回，判出结果就停读）、`d3cc17b41`（先算索引再动文件，持锁时清被杀留下的临时文件，真实目录同步失败的用例）、`18b20db8e`（agent 远程合同升 3，`startTask` 只读会话头核对、只有会话头的按参数补或 `task-conflict`，fork 按会话头登记父子关系）、`261073f63`（bots `ensureMain` 补一次、`MAIN_CODES` 加码、bots 合同升 3）。nb-harness 1142 通过，neuro-book agent、bots 五个文件全过，两包 typecheck 通过；`test:affected` 只有 store.test“最后一批截在任何一个字节处”5 秒超时（原有、怕负载，单独重跑 3 遍过）；变异 12 个全抓到。主 Agent 接受两处偏离：bots 合同也升到 3（旧窗口同样会把新码降成 `provider-error`）；web 的 UNOPENABLE 不加 `session-incomplete`（它只判 `header()`，只有会话头的会话头读得出）。Spec 跟进：session.md 接口加 `inspect`、输出 31 改措辞、加标题的已知限制，runtime 失败表补 fork 的两个码，sessions 验收 8 订阅改为 `provider-error`。交付报告 [evidences/fix-and-slice3-report.txt](evidences/fix-and-slice3-report.txt)。
- 2026-12-01 第二轮审查（Opus，建议 3）：2 条改（`63d53426c`），临时文件清理与大块内容读不了两条写成已知限制。变基到 master 后两包 typecheck、nb-harness 1145 通过；`test:affected` 的失败（nb-story 两个 cli 文件、architecture、server-projects、plugin-sdk pack、ProvidersPage）都是负载 17–19 下的超时，单独重跑全过。第 6 条合入 master（`7ccf4d664`）。接着第 7 条（切片 4、5）。
- 2026-12-01 第 7 条由 Opus coder 在 `.worktree/w00043-t17b`（分支 `w00043-t17/broken-gate`）实现：`bd5d2ba7a`（切片 4 闸门）、`42e2f65ac`（切片 5 撤回）。nb-harness 1152 通过，两包 typecheck 通过，八个变异全抓到；`test:affected` 的失败都在没碰的包、单独重跑或换回基点同样挂（server-projects 场景 14、15 三条待低负载确认）。主 Agent 接受一处偏离：转交 `detach` 只放在 onBroken 一处（与写失败同一同步步骤，之后 `pendingReassembly` 恒为空），另两处看到坏了只停下。Spec 跟进 runtime 输出 128：`reduce`、`render` 表照用，快照不加“失效”，关闭等卡住的 Profile 解析写成已知限制。交付报告 [evidences/item7-report.txt](evidences/item7-report.txt)。快速审查：Opus 先审，omp `@review` 后台。
- 2026-12-01 第 7 条审查：Opus 重要 1、建议 2，修正在分支 `w00043-t17/broken-gate-fix`（`d014a4fe1`、`b2ae71904`、`1e30ed1fa`，nb-harness 1156 通过，七个变异抓到）；omp `@review` 15 条（重要 13），处理表 [evidences/item7-review-omp-disposition.txt](evidences/item7-review-omp-disposition.txt)：第 2、4、9、13、14 条与压缩前看中止信号要改，第 5、6、7、8、10、12 条写成已知限制（宿主同步重入、同 id 两代并发、重复撤回、在途预览），第 11、15 条改 Spec。
- 2026-12-01 omp 那份的修正（Opus coder，分支 `w00043-t17/broken-gate-fix`）：第 2、13 条与压缩开头看中止信号（扩展先于 broken 状态帧失效，回调与外部写入看句柄，压缩链终点不再调方法）、第 4、9 条（撤回只等自己那个扩展的清理，`profilesChanged` 算出的旧扩展写之前登记进摘下计划）、第 14 条补测试；13 个变异全拦下（三个第一轮活的收紧了用例）。交付报告 [evidences/item7-omp-fix-report.txt](evidences/item7-omp-fix-report.txt)，报告里列的四处细粒度变化都不改 Spec。变基到 master 后两包 typecheck、nb-harness 1161 通过；server-projects 在负载 7 下 9 条全过（场景 14、15 的待确认结了）。第 7 条快进合入 master（`5dd0dd4b7`）。
- 2026-12-02 开发者批准晋升 `implemented`；逐句核对已派出（报告在 `/tmp/w00043-promo/`），按报告改 Spec 后补证据。
- 2026-12-02 Spec 晋升 `implemented`（逐句核对见 `evidences/promotion-check*.txt`；补测两组见 [A 组](../t09-bot-memory/evidences/promotion-tests-a.txt) 与 [B 组](../t09-bot-memory/evidences/promotion-tests-b.txt)，合入 master `958ec3d1b`、`5c0751b0b`，没查出产品缺陷）。提交 `cb391180f`、`c0f5c2c86`。说法不符按实现改：runtime 输出 37 与 `session-busy`、extensions 输出 34 跟上 `reduce`/`render`/`exports` 照用、sessions 输出 32 的远程订阅是 `provider-error`；“日志坏了时正在执行的调用输出丢掉”改为只说拦截（处理函数与写入同队列，坏的那一刻不会在执行）。

## 下一步

无。
