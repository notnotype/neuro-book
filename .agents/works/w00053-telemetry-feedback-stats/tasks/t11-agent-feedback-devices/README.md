---
schema: nbook.task/v2
taskId: t11-agent-feedback-devices
status: active
updated: 2026-12-09
---

# 主动反馈：Agent 上报 harness 问题与代写反馈、帮助菜单的反馈入口、官方站收件

## 目标与范围

Agent 用 write 往虚拟地址写 harness 问题与反馈草稿，存本机并上传官方站；用户在帮助菜单主动反馈；官方站反馈模块收件与后台

合同：提案 [主动反馈](../../../../../docs/proposals/active-feedback.md)（draft）；接受后新建 `feedback/reports.md` 与一份在 ADR 0062 二级、三级之间新开一档的 ADR，改 `feedback.protocol`、`site.feedback` 等，清单见提案第六节。

## 决定

- 2026-12-09 开发者：Agent 用 `write` 往虚拟地址写，既报 harness 问题、也替用户提交反馈，开发者在官方站收到；harness 问题第一版就上传官方站，和 omp 一样 Agent 直接写、存本机。代写的反馈仍按 2026-11-23 的决定每次由用户确认。
- 2026-12-09 开发者（看过草稿）：设备的方案按插件取（`feedback://issue`、`feedback://draft`），不用统一的 `device://`；官方站不自动删除收到的报告与反馈；其余照推荐（提案决策记录同日一条）。
- 2026-12-09 开发者（第一轮设计审查之后）：不用 `write` 写设备地址，改为两个普通工具 `report_issue`、`feedback_draft`，“工具定义记得要简洁一点”；设备方案名与 Profile 设备白名单作废。

## 当前状态

2026-12-09 提案草稿写好（e08076abd），第一轮设计审查完成：后端 14 条、前端 11 条、拉远看 5 条，没有阻断（evidences/design-review-r1-*.txt）。拉远看第 1 条与后端 B1、B2、前端 F1 指向同一件事：`write` 拦截设备地址要改 nb-harness 的审批判定、write 的结果与 details.files、nb-agent-ui 的 write 卡片，而 `agent.tools` 加 Profile 的 `tools.optional` 已有同样的能力；这质疑开发者 12-09 的“依附 write”，交开发者定。开发者选两个工具；提案按它与其余发现重写为第二稿（文件改名 active-feedback.md），逐条处理见 evidences/design-review-r1-triage.txt。第二轮（后端 14 条、前端 13 条，没有阻断，evidences/design-review-r2-*.txt）全部处理进第三稿，逐条见 design-review-r2-triage.txt；主要变化：报告的同意加上与问卷相同的前提（基础统计开着、告知之后）、设置挪到反馈插件自己的页、脱敏改为只做一次并先按已知值换、草稿归属与版本、取消发送同问卷、官方站份数与字节上限和备份轮换、ADR 改为新开一档。等开发者接受。没有代码改动。调研要点（omp 的 `xd://report_issue` 怎么做、现有资源地址与 Profile 声明）写在提案第三节。

## 下一步

1. 开发者接受提案（第三稿）；要再审就开第三轮（同一对象最多三轮）。
2. 写 ADR（改 0062 二级的定义）与 `feedback.reports` 等 Spec；新界面走设计评审出静态稿。
3. 实施分三段：用户从帮助菜单反馈（窗口、`/messages`、后台一页），再 `feedback_draft`，最后 `report_issue`、同意与上传、ADR 与隐私政策。
3. 实施计划（`implementation-planning`），应用、官方站两边分片。
