---
schema: nbook.task/v2
taskId: t36-bot-health-and-approval
status: done
updated: 2026-12-13
---

# bot 的状态与审批说清楚：人设记忆失效提示、注定失败的写入不先审批、写设定的审批卡与结果

## 目标与范围

见 research/2026-12-12-bot-experience 的 user.txt 条目 12、19–21 与 daily.txt 的审批（发现 7）、人设记忆（发现 8）两节。六个问题（P1 到 P6）与各自的现状、处理见 [plan.md](plan.md) 的“问题清单”；t13、t34、t35 已解决的部分不重做；条目 22 不做。

合同（计划里要改的 Spec，草稿全文在 [plan/spec-draft.md](plan/spec-draft.md)，都标 planned）：[`bots/memory.md`](../../../../../docs/specs/bots/memory.md)、[`bots/view.md`](../../../../../docs/specs/bots/view.md)、[`agent/permissions.md`](../../../../../docs/specs/agent/permissions.md)、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md)、[`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md)、[`canon/agent-tools.md`](../../../../../docs/specs/canon/agent-tools.md)。

## 当前状态

2026-12-13：计划草稿 1（Sonnet 写），[plan.md](plan.md) 加 [plan/](plan/) 三份细节；未经审查，未实施，没有改产品代码。四片：S1 文件方案的拒绝原因、S2 批准前检查（canon 没指明书）、S3 审批卡与结果行（canon_write）、S4 人设与记忆的状态项。计划末尾有四项待确认。

决定（开发者 2026-12-13，计划第 10 节“待确认”四项都选推荐）：

1. 人设、记忆没生效的提示用警示提醒，同断线、费用告警：不收起、警示色，点了重新载入。要给对话视图开“宿主提醒”的口子。不用状态栏数据项，因为它窄时先收起、能被关掉、不显眼。
2. “已变”只看人设文件；记忆只报读不了、格式坏、放不全，不报“已变”。bot 自己写记忆不催用户重新载入，重新载入会让提示词缓存失效。
3. 写设定没指明书的必败调用：会话没有所属作品时，把 `project` 参数声明成必填，由内核现成的参数校验在审批前拒绝，不加新码、不加机制。开工先核实声明随会话变化不影响日志；不成立就回到审批前检查的做法。
4. 审批卡上“以后都允许”的实际范围是整个写设定工具、所有书、所有会话、永久有效。不收窄、卡上不加说明，写进 Spec 的已知限制。

2026-12-13：计划草稿 2（Sonnet 写，按设计审查与上面四项决定重写）：[plan.md](plan.md) 加 [plan/](plan/) 三份细节；六片 S1 核实与文件拒绝原因、S2 必填声明、S3 宿主提醒口子、S4 人设与记忆的状态、S5 审批卡、S6 结果行与折叠行。决定 3 的前提已读代码核实成立（plan/design.md 第 0 节）；未实施，没有改产品代码。

设计审查（前后端各一位 Sonnet）共 25 条：[前端](evidences/design-review-frontend.txt)、[后端](evidences/design-review-backend.txt)、[处理](evidences/design-review-disposition.txt)。
5. 计划草稿 2（`a91a0aef8`）主会话接受。决定 3 的前提核实成立：日志只记工具的 id 与版本，不记参数格式，见 plan/design.md 第 0 节。草稿 2 末尾的三项由主会话定：
   - 只有“人设已变”的提醒带“应用”动作。记忆读不了、格式坏、放不全的提醒不带动作，因为重新载入修不好。
   - 已有的无书会话升级后，下一次请求多一条“工具变了”的提示。接受，不写迁移。
   - 文案在 Lab 走查时定。

   B5 做成闭包里的指纹表：会话打开时按日志登记，信号结束时清理；只存人设指纹，重启后打开会话时重建。实现审查时核对它是否守住“扩展状态由日志归约”。
6. 第一段（分支 `w00043-t36/health-approval`）：Spec 已写进 master 并标 planned（`7bd801f89`）。三片代码各自提交，到 `f2ebf6e01`：
   - S1 拒绝原因（`8a440b74d`）；
   - S2 没有所属作品的会话里书参数必填（`13328a5c8`）；
   - S3 宿主提醒口子（`5f2a5ef0b`）。

   五个 e2e 文件 157 条，155 条通过：一条是已知原有失败，一条是新用例的断言写错，改后通过。新断言都做了变异检查。与计划不同的有两处：
   - 宿主提醒放不下时自己先被压缩，给左边第一项与“…”留位；
   - 重新载入没有单做函数，`contextCommand` 加了 `fromInput` 参数。

   实现审查前后端各一位 Sonnet，固定在 `f2ebf6e01` 审；第二段 S4–S6 同时在实施。

7. 第二段到 `be4673329`：S4 人设与记忆的状态提醒（`e6c8f04db`）、S5 审批卡（`77e70d669`）、S6 结果行与折叠行（`be4673329`）。实施报告见 [impl-report-1](evidences/impl-report-1.txt)、[impl-report-2](evidences/impl-report-2.txt)，变异记录见 [mutations](evidences/mutations.txt)。与计划不同的有两处：
   - 整轮收起后的摘要行也写“改了设定”，所以 `TurnMetrics` 也加了必填的 `phrases`；
   - 条目名只在 `details.project` 等于窗口绑定的书时可点，旧记录没有这个字段就不可点。

   第一段审查的修正交一位 coder 在分支上做；第二段实现审查前后端各一位 Sonnet，固定在 `be4673329` 审。

   第二段实现审查共 18 条（[前端](evidences/impl-review-2-frontend.txt) 10、[后端](evidences/impl-review-2-backend.txt) 8，两条重合），[处理](evidences/impl-review-2-disposition.txt)：除一条记后续外都改，Spec 部分在晋升时改。人设不是合法 UTF-8 时按“读不了”处理、不报“已变”，主会话定。

   第一段审查的修正到 `9bd34fe78`（[报告](evidences/fix-report-1.txt)）。与处理意见不同的一处：bots 的提供者没有“检查结果回来”的信号，忙碌留到提醒消失，受理后 15 秒提醒还在就放开并提示“重新读取没有生效”。已知限制：窄到极限时，没有动作的第二块宿主提醒只剩一个字符宽。第二段审查的修正已派出。

8. 收口：第二段审查的修正到 `4be4e3059`（[报告](evidences/fix-report-2.txt)）。晋升前逐条核对（[报告](evidences/promotion-check.txt)）没有没实现的条目；缺断言的补在 `ba9b3af09`（[报告](evidences/fix-report-3.txt)）。审批卡文字的翻译失败原是插件激活闭包里的代码、测不到，主会话抽成 `translatedApproval` 并补用例（`7d84aea9d`）。两句措辞贴实现（文件被拒的结构性出口、减弱动效）。[收口验证](evidences/closeout-verify.txt)：test:affected 与 8 个 e2e 文件只有原有失败。合入 master，Spec 晋升为已实现（t36 的 planned 标记全部去掉，证据一节补批准依据、实现入口与合同测试）。

## 下一步

无，已完成。留给后续的有两件：nb-agent-ui 按内置工具 id 选审批卡的画法（第二段前端审查 F10），改成由宿主给画法要动对话视图的公开接口；条目名过长时的省略号只在 Lab 截图里看过，没有自动化断言。
