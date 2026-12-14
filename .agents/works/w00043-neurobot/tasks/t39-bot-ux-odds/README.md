---
schema: nbook.task/v2
taskId: t39-bot-ux-odds
status: done
updated: 2026-12-14
---

# bot 体验的零碎：停止并清空、重复的已停止、补充说明与排队的说法、续跑耗时、会话列表里的主对话

## 目标与范围

见 research/2026-12-12-bot-experience 的 user.txt 条目 14 与 daily.txt

合同：见 [plan.md](plan.md) 的“Spec 与文档改动”与 [plan/spec-and-tests.md](plan/spec-and-tests.md)。

## 当前状态

2026-12-13：计划草稿 1（Sonnet 写，`ad6c31473`）：[plan.md](plan.md) 加 [plan/](plan/) 两份细节，问题 P1–P8（P8 不做）；停止的两个真实内核探针见 [evidences/stop-probe.txt](evidences/stop-probe.txt)。

决定（开发者 2026-12-14，计划“待确认”）：

1. 叫法：补充说明不变；Ctrl+回车发的、等这一轮结束才发的改叫“稍后发送”；两种合起来叫“待发消息”（例如“已暂停 2 条待发消息”）。只改文案。
2. 资源管理器会话视图的“开着的”不列 bot 的主对话与它派的子会话，与“全部”一致（主会话按推荐定：主对话有自己的入口，只在来源上过滤，可逆）。

2026-12-14：计划草稿 2 已按上面的决定写成，前后端各一位 Sonnet 做了设计审查（十条，[evidences/design-review.txt](evidences/design-review.txt)），主会话的处理意见见 [evidences/design-review-disposition.txt](evidences/design-review-disposition.txt)。计划草稿 3 按处理意见改完：新增内核一片 S0（先停止后停止并清空时按清空处理，改 `harness/runtime.md` 输出 30），S3 改成按 `inputRemoved` 帧还话，S4 的取点与崩溃用例、S5 的归属判断与跟随都按审查改；新的真实内核探针见 [evidences/draft3-probes.txt](evidences/draft3-probes.txt)。待确认：无。

## 下一步

（以下为实施历程）主会话接受计划草稿 3（2026-12-14），不再交第二轮设计审查，实现审查时一并核对（S0 与 S3 用快速审查）。先在主工作区改 Spec（标 planned），再开分支 `w00043-t39/ux-odds` 从 S0 做起。

2026-12-14：Spec 已写进 master 并标 planned（`b6f483a34`，含 runtime.md 输出 30 的改写与提案决策记录的追加一行）。分支 `w00043-t39/ux-odds` 已开，第一段 S0 与 S3 交一位 coder 实施，交回后快速审查；第二段 S1、S2、S4、S5 随后。

第一段到 `d4a8efbc1`（[报告](evidences/impl-1-report.txt)，[变异](evidences/mutations-1.txt)）：S0 内核两次停止的清空按各次受理累加（`c86860735`），S3 停止并清空后把用户自己被清的话放回输入框（`2d0ee5d01`、`d4a8efbc1`）。与计划不同：`abort` 的结果多包一层，按实际形状判。Spec 输出 30 里“后到者无权取消、先受理范围又不含的话按收口原因留着”一句还没有用例，晋升前补。快速审查（一位 Sonnet，固定在 `d4a8efbc1`）与第二段 S1、S2、S4、S5 同时进行。

快速审查 7 条建议（[报告](evidences/impl-review-1.txt)，[处理](evidences/impl-review-1-disposition.txt)），Spec 两句已在 master 改。第二段到 `8090fcdc8`（[报告](evidences/impl-2-report.txt)，[变异](evidences/mutations-2.txt)）：S1 `01daf669a`、S2 `170ded48c`、S4 `ea5b3ac64`、S5 `29dd5b9e5`、`dea3d6be0`。与计划不同：优雅关闭时在跑的运行按 aborted 收口，计划里“优雅关闭多算用时”的限制不成立；资源管理器的跟随只在会话方案的根到了之后、找不到行时才放下（否则丢掉启动时的跟随）；S2 另改了计划漏列的两个测试与 Lab 夹具。第一段审查的修正与第二段实现审查同时进行。

第一段审查的修正到 `59926288a`（[报告](evidences/fix-1-report.txt)，[变异](evidences/mutations-3.txt)）：清空标记按每次 abort 的指令 id 记，在它的 commandAccepted 帧收掉；补了输出 30 那句的内核用例与真正停在“停止进行中”的宿主用例。plan/design.md 里 S3 的 `clearing: boolean` 等细节与实现不同，以代码为准。第二段实现审查 7 条（[报告](evidences/impl-review-2.txt)，[处理](evidences/impl-review-2-disposition.txt)）：续跑用时的四条漏网都出在“空档挂在消息上”，改成按各次运行的在跑区间求交。

第二轮修正到 `d3ef3df26`（[记录](evidences/fix-2-report.txt)，coder 写报告前因连接错误退出，主会话按提交与变异整理）。第三轮实现审查 8 条（[报告](evidences/impl-review-3.txt)，[处理](evidences/impl-review-3-disposition.txt)）：只做压缩的运行不算进轮用时、补两条钉住区间断开的用例、子会话判成有归属时资源管理器当场放下跟随，修正到 `b78a7b04d`（[报告](evidences/fix-3-report.txt)，[变异](evidences/mutations-5.txt)）。三轮审查到此为止。晋升核对（[报告](evidences/promotion-check.txt)）没有未实现的条目，三处 Spec 字面贴了实现，补了两条测试（[报告](evidences/fix-4-report.txt)）。

2026-12-14 完成：合入 master（`48e0d14de`），Spec 晋升（`887d8e919`），[收口验证](evidences/closeout-verify.txt)。

留给后续：
- 接着跑之后才打开的窗口读不到接着跑的那一刻，暂停那段算进用时（Spec 验收 56 的已知限制）；要修得让快照带上运行的接着跑时刻。
- 宿主把 `runSpans` 放进 ctx 的一跳没有单测。
- “运行中停服务（SIGINT）”那条用例在收口时没有补跑上。
