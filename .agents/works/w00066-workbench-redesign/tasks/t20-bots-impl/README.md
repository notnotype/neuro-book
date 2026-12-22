---
schema: nbook.task/v2
taskId: t20-bots-impl
status: active
updated: 2026-12-22
---

# 消息与 Bot 装进真实工作台（第一批）：名单、派出去的活、会话视图、侧轨与浮动窗

## 目标与范围

把 t15 选定的消息与 Bot 定稿里不依赖一个 Bot 多场聊天的部分装进真实工作台

合同：planned 增量在 [`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 2、37、43、57、82–84 与验收 29–32，[`bots/view.md`](../../../../../docs/specs/bots/view.md) 输出 2、10，[`ui/workbench-layout.md`](../../../../../docs/specs/ui/workbench-layout.md) 输出 50、51，[`workbench/views.md`](../../../../../docs/specs/workbench/views.md) 输出 21。做法见 [`plan.md`](plan.md)。派单 task_5da3f480ad68，分支 `notnotype/w66-t15-bots-impl`。

## 当前状态

2026-12-22 实现完成，在分支上的 5 个提交：3ea9ed69a（侧轨与名单）、b0961d11d（派出去的活与“会话”视图）、0fe4434cd（Lab 场景）、f729c8a97（收口修正、e2e、加号的 Lab 场景、变更记录）、6237f7437（nb-markdown 提示词编辑器换占位字当场重画）。没有合入 master。

- 验证：三个包（neuro-book、nb-agent-ui、nb-markdown）的类型检查、governance:check、docs:check 都过；`test:affected --since c09999a49` 失败 4 项：Lab 场景覆盖缺 AgentAddBot 已补上；nb-site-web 的 SurveyResultsPage 与 nb-story 的 ask 单独重跑通过（负载超时）；neuro-book 的 web/host/window“两个窗口互相独立”在 master 与分支上交替各跑 8 遍，master 也超时 1 遍，是负载下的原有问题。e2e：新增的 bots-dispatch 5 条全过（14 件活、看一件、追问与停掉、在另一个窗口答掉审批、“会话”视图、加到 12 个 Bot）；其中“看一件、追问”七次里挂过一次（追问没发出、卡回到清单，原因没查明），改成等看一件换完再点输入框后又连过 3 遍；右轨、浮动窗、会话、资源管理器等受影响的文件按失败项重跑过。
- 原有失败（在分支起点上复现过，或从代码推断不是本分支引入）：workbench-containers:969（起点 c09999a49 上同样差 19.6 像素）、agent-conversation:1159、agent-profiles:148，以及 agent-messages-float 两条拖窗头（测试外壳没有模型时“接上模型”盖住了窗头，从代码推断）。
- 和定稿不一样的地方、并排图：主工作区 `.local/w66-t15-bots-impl-shots/`（README 逐条写了）。Spec 跟着改了两处：“选一个 bot”的盖层只在上一个是 bot 时出现；看一件时停靠区让开。

## 下一步

主人看并排图与差异清单，点头后合入；合入前在最新 master 上变基并重跑 bots-dispatch 与右轨的 e2e。
