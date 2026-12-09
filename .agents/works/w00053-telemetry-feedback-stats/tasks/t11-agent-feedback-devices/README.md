---
schema: nbook.task/v2
taskId: t11-agent-feedback-devices
status: active
updated: 2026-12-09
---

# 主动反馈：Agent 上报 harness 问题与代写反馈、帮助菜单的反馈入口、官方站收件

## 目标与范围

Agent 用 write 往虚拟地址写 harness 问题与反馈草稿，存本机并上传官方站；用户在帮助菜单主动反馈；官方站反馈模块收件与后台

合同：提案 [主动反馈](../../../../../docs/proposals/active-feedback.md)（2026-12-09 接受）、[ADR 0070](../../../../../docs/adr/0070-agent-issue-reports-tier.md)；Spec（planned）[`feedback.messages`](../../../../../docs/specs/feedback/messages.md)、[`feedback.issue-reports`](../../../../../docs/specs/feedback/issue-reports.md)，另在 `feedback.protocol`、`site.feedback`、`feedback.surveys`、`agent.contributions`、`agent.conversation`、`agent.permissions`、`agent.builtin-profiles`、`ui/workbench-shell` 加了标 planned 的条目。

## 决定

- 2026-12-09 开发者：Agent 用 `write` 往虚拟地址写，既报 harness 问题、也替用户提交反馈，开发者在官方站收到；harness 问题第一版就上传官方站，和 omp 一样 Agent 直接写、存本机。代写的反馈仍按 2026-11-23 的决定每次由用户确认。
- 2026-12-09 开发者（看过草稿）：设备的方案按插件取（`feedback://issue`、`feedback://draft`），不用统一的 `device://`；官方站不自动删除收到的报告与反馈；其余照推荐（提案决策记录同日一条）。
- 2026-12-09 开发者（第一轮设计审查之后）：不用 `write` 写设备地址，改为两个普通工具 `report_issue`、`feedback_draft`，“工具定义记得要简洁一点”；设备方案名与 Profile 设备白名单作废。
- 2026-12-09 开发者：接受提案第三稿。同意能力地图（拆成 `feedback.messages` 与 `feedback.issue-reports` 两份新 Spec）与三条假设：三段的 Spec 一起写、分段实现分段晋升；反馈窗口的形态留给设计评审；官方站缺省数（报告每来源每小时 60 份、一批至多 16 份；反馈每小时 5 份；报告表 10 万份或 200 MiB；反馈表 2 万份或 100 MiB）。

- 2026-12-09 开发者（设计评审的注意力排序，会话里答“可以”，四条照推荐）：
  1. 反馈窗口是单栏浮动窗口，同问卷的作答窗口；顶部切换“写反馈｜草稿（n）｜已发送｜Agent 遇到的问题”。
  2. 从帮助菜单打开直接是一份空白的新反馈，光标在正文；从卡片的“审阅”打开那份草稿；从询问通知的“查看”打开“Agent 遇到的问题”，顶部是选择与全部待发原文。
  3. `feedback_draft` 的卡片：标题、正文前两行（弱色）、右边“审阅”。
  4. “反馈”设置页自上而下：发送设置一行、“邀请我参加问卷”、问卷列表。

## 当前状态

2026-12-09：提案接受，ADR 0070 与 Spec（planned）写完，没有代码改动。两轮设计审查的报告与处理在 evidences/design-review-r1-*.txt、design-review-r2-*.txt。site.admin 没有改：两页的列表参数写在 `site.feedback` 自己的管理接口表里，形状沿用 `site.admin`。bots 的 Spec 没有改：星璃岗位复用主创的工具表（`bots/backend/profile.ts` 的 `MAIN_PROFILE_TOOLS`）。Spec 审查一轮（一位 Sonnet，19 条：阻断 1、重要 15、建议 3）全部改进 Spec，见 evidences/spec-review-r1*.txt。

## 下一步

1. 新界面（反馈窗口、“Agent 遇到的问题”、反馈设置页）走设计评审出静态稿，定稿后补进 `feedback.messages`。
2. 实施分三段：用户从帮助菜单反馈（窗口、`/messages`、后台一页），再 `feedback_draft`，最后 `report_issue`、同意与上传、ADR 与隐私政策。
3. 实施计划（`implementation-planning`），应用、官方站两边分片。
