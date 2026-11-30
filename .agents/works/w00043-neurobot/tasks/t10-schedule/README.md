---
schema: nbook.task/v2
taskId: t10-schedule
status: planned
updated: 2026-11-30
---

# 日程与周期任务（`nbook.schedule`）

## 目标与范围

[bot 提案](../../../../../docs/proposals/neurobot.md)第四节第 6 小节：
- `nbook.schedule` 插件：条目（cron 库选型、时区、最小间隔、用户确认）、三种排法（Agent 只能排自己所在的会话、日程视图、插件服务）、到点往目标会话的缓冲区发宿主消息（规则见 [缓冲区提案](../../../../../docs/proposals/agent-input-buffer-states.md)）、输入快照与幂等键、目标忙时跳过、出错后放行自己排的、过时的自己取消、发送失败、目标的状态表、错过与补发、日程视图；
- 宿主消息的含义：来源盖章、给模型的来源行、审批模型的材料按发出者分四类（用户亲手打的字、用户写下或确认过的条目、派你的 Agent 写的、其余宿主的）、循环守卫只认用户的新话、宿主消息开的一轮的期限；
- 等用户的期限（开发者 2026-11-30 定随本 Task 做）：内核的审批与同步提问可以带期限，到期按 `expired` 结算，之后这次运行不再询问，用户的话解除；期限是会话的核心设置（主对话缺省 30 分钟，普通会话不设，子会话继承父会话），宿主消息带的期限在会话没设时生效（日程 30 分钟）。bot 设置页里改期限归 t21。

合同（2026-11-30 写成 planned）：新建 [`bots/schedule.md`](../../../../../docs/specs/bots/schedule.md)；改 `harness/` 的 runtime、session、profile、host-kit，`agent/` 的 permissions、run-guards、sessions、subagents、builtin-tools、conversation、contributions，`ui/agent-conversation-view.md`，`bots/` 的 main-conversation 与 bots，`workbench/commands.md`。逐条见 [plan.md](plan.md) 的 Context。

计划：[plan.md](plan.md)（草稿）。

依赖：t14（已完成）、t06、t15（t07 已搁置，界面并入 t15）；日程视图的设计在 t03。t17 也改内核的 `kernel/run`，谁后开工谁先变基。

来源：w00043 的 [Task 规划](../../README.md#task-规划)（2026-11-18 按已接受的 [bot 提案](../../../../../docs/proposals/neurobot.md) 与 [缓冲区提案](../../../../../docs/proposals/agent-input-buffer-states.md) 重排）。

## 当前状态

2026-11-10 经 nbdev 新建；2026-11-18 改成往缓冲区注入宿主消息，单独的任务会话与工具清单不做。

2026-11-30：Spec 已写成 planned（提交 `106b805c8`；`bots/schedule.md` 输出 16 的 `status` 与 `last.outcome` 取值补在 `1060b3023`）；cron 库选 croner 11（比较见计划的“技术选型”）；计划草稿写好，等开发者确认计划与文末四项待定（日程入口、来源行的时区、子会话继承消息期限、来源行与提醒的格式）。没有改产品代码。

2026-11-30 开发者答四项待定：(1) 日程入口选 A，聊天头图标按钮，经新贡献点 `agent.headActions`；(2) 来源行的时区：“设置里可以加个时区”，改为在设置里加时区，取代计划推荐的“发出者自带 `zone`”，Spec 与计划要按此改；(3) 子代理继承期限：开发者问“子代理等用户是什么情况”，已在会话里解释，待再答；(4) 来源行格式选 B，新行照写、提醒不动。

**2026-11-30 开发者：“日程可以先不做，或者最后做。优先把核心功能做好。”** 本 Task 推迟到 w00043 最后（t11 之前），等用户的期限随它一起推迟。已提交的 planned Spec 留着不撤。

## 下一步

0. 推迟中。重新开工时先按上面的答复改 Spec 与计划（时区改设置项、问清第 3 项），再走下面几步。
1. 开发者确认计划与四项待定；按答复改 Spec 与计划。
2. 计划前后端分开派审查（后端 S1–S4、S6 一份，前端 S5、S7 一份）。
3. t06、t15 合入后开 worktree `.worktree/w00043-t10`，按 S1 起实施；S1 开工前查 t06 是否已写提案要的 ADR，没有就先写。
