---
schema: nbook.task/v2
taskId: t11-agent-feedback-devices
status: active
updated: 2026-12-10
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
- 2026-12-09 开发者（评审板 v1）：
  1. `r1-pending-place=sent-tab`：点了“发送”还没送达的放在“已发送”页顶上，分组叫“正在发送”；“草稿（n）”只数草稿；取消发送、被判不合格的回到草稿页。
  2. `r1-go-ahead=false`：不照这一版写 Spec，附言“这个反馈对话框的表单不是很好看”，问 w00039 t54 提的“让 Gemini 不参考 NeuroBook、用 Tailwind 独自画表单”采纳了没有。下一轮先对反馈窗口做一次自由设计对照（design-review 的“自由设计对照”），再按对照改原型。
- 2026-12-09 开发者（评审板 v3，第 2 轮，全照推荐）：
  1. `r2-compose=letter`：写反馈照自由设计的信笺画法（标题像主题行、正文无框占满、类别与“AI 助手起草”同一行、联系方式与环境退到底部细线之后、页脚左侧“已自动保存”）。
  2. `r2-preview=proof`：发送前确认照清样画法（键值摘要、环境两列、去向一行、原文缺省收起、展开后折行）。
  3. `r2-error-place=footer`：提交后才知道的字段错误照现行规范写在页脚状态行，不放宽 UI 开发规范“表单与无障碍”第 7 条；窄窗口靠 w00063 t24 补状态行。
  4. `r2-lib`：改 11 项组件：`CodeBlock` 折行、新 `DescriptionList`、新 `ListRow`、`Field` 隐藏标签、窄窗口状态行与原因里的动作、页脚左侧放按钮、对话框标题字重 600、`Tabs` 贴边与纯数字计数、`Textarea` bare 行高、`Button` 读主题的按钮变量、`CollapsibleCard` 图标可选与正文贴边；不改 `Badge` 字重、不加 `Input` 底线外观。
  5. `r2-theme=true`：按钮光晕、复选渐变、饱和蓝这些材质另开主题 Task，挑几个页面比过再定。

第 3 轮答复（2026-12-10，评审板 v4）：

  6. `r3-go=true`：这版界面定稿，进入 Spec 与实施计划。第 3 轮的四条直接修（已发送记完整时间、退回原因改字不清、“正在发送”与“待发送”叫法统一、字段错误写页脚）与六条库缺口按评审板上的打算处理。

## 当前状态

2026-12-09：提案接受，ADR 0070 与 Spec（planned）写完，没有代码改动。两轮设计审查的报告与处理在 evidences/design-review-r1-*.txt、design-review-r2-*.txt。site.admin 没有改：两页的列表参数写在 `site.feedback` 自己的管理接口表里，形状沿用 `site.admin`。bots 的 Spec 没有改：星璃岗位复用主创的工具表（`bots/backend/profile.ts` 的 `MAIN_PROFILE_TOOLS`）。Spec 审查一轮（一位 Sonnet，19 条：阻断 1、重要 15、建议 3）全部改进 Spec，见 evidences/spec-review-r1*.txt。

设计评审第 1 轮（2026-12-09）：Gemini（omp `@designer`）在草稿 worktree 画了数据驱动的原型，Lab 草稿区 `drafts/w00053-t11/`（`FeedbackWindow` 15 个场景、`FeedbackSettingsView` 5 个、`FeedbackToolCards` 4 个），已合进 master。主会话复核：typecheck、Lab 挂载测试、架构测试都过；Playwright 走完 24 个场景与主路径（发送的三种结果、认领、取消与放弃待发、选自动发送、卡片审阅、设置页），没有 pageerror 与控制台报错。评审板 v1 问两题（待发送放哪一页、照这一版写进 Spec），列了七条直接修。组件复盘核实两条库缺口，开在 w00063：t24 窄对话框没有提交错误的位置、t25 `CollapsibleCard`/`CollapsibleRow` 展开没有过渡；Gemini 报的其余几条（`AlertDialog` 事件先后、`Select` 没有 xs、`Badge` 间距、`FloatingWindow` 的 `dirty`、`SidePanel`）是已写明的用法或口味，不改。

设计评审第 2 轮（2026-12-09）：Gemini 在仓库外只用 Tailwind 自由设计了反馈窗口（说明、页面、截图、报告与对照在本地 `designer/r2/`）；Sonnet 子代理拿零件清单对 nb-ui（`compare.txt`），我在代码里核过了关键几条：`CodeBlock` 不折行、对话框标题字重 700 和 tokens 的规则矛盾（标题 13px）、`Field` 没有隐藏标签、主题的 `--button-surface`/`--button-outline` 没人读、没有键值清单与两行列表行零件。评审板 v3 问五题：写反馈用信笺画法、确认页用清样、字段错误放字段下（要放宽 UI 开发规范“表单与无障碍”第 7 条）还是页脚、改哪些组件（13 项多选）、材质另开主题 Task。

设计评审第 3 轮（2026-12-09）：第 2 轮选中的库改动（w00063 t24 到 t33，一个分支批量做完）已合进 master 与 `t11/drafts`；t34 暂缓，并进 w00064 t02 的材质对照（读 `--button-surface` 会改掉默认主题下所有次按钮）。Gemini 按两轮决定重画原型（信笺写反馈、清样确认、错误在页脚、已发送顶上“正在发送”、去版本号与编号等），用上 `DescriptionList`、`ListRow`、`ListGroup`、`CodeBlock` 折行、`Field` 隐藏标签、`Textarea` 行高、页脚左侧按钮、`Tabs` 贴边与纯数字计数；新增 `drafts`、`preview-narrow-english` 两个场景，共 26 个。主会话复核：typecheck、Lab 挂载测试、架构测试都过；截图看了写反馈、确认、已发送、问题记录、草稿与 390 英文确认页；Playwright 走写反馈到发送的主路径，没有 pageerror 与控制台报错。评审板 v4 问一题（界面定稿），列了四条直接修与六条库缺口（`CodeBlock` 无记号强调、`ListRow` 行内展开与首行对齐、`Tabs` 无计数页签底线、`Textarea` bare 出错外观、`SettingsRow` 关闭恢复默认、`FloatingWindow` 标题间距为口味不改）。Gemini 报告与截图在本地 `designer/r3/`。

实施计划（2026-12-10）：[plan.md](plan.md) 与 plan/ 下三份（官方站、应用服务端、应用窗口）；界面定稿后补进 `feedback.messages` 输出 17 到 23 与 `feedback.issue-reports` 输出 7、8。设计审查一轮（两位 Sonnet，后端 17 条：阻断 3、重要 11、建议 3；前端 22 条：阻断 1、重要 14、建议 7），处理见 evidences/plan-review-r1-triage.txt，计划已按它改（拆记录、放弃通用 outbox、窗口的异步保存、nb-agent-ui 按工具 id 认等）。待确认清单在 Work 目录的 pending-confirmations.md。

实施进度（2026-12-10）：S1 合同包、S2 官方站收件与管理接口、S4 应用服务端（草稿与待发的两条记录、`MessageSender`、`MessageService`、远程合同、对账）已在 Work 分支提交（最新 a6f803895）；变异检查：对账、中断尝试按发出过算、Retry-After 都有用例兜底。S3 管理面板与合同测试各由一个子代理在做，回来后审 diff 再合入。下一片 S5 窗口。

实现完成（2026-12-10，Work 分支 `feat/w00053-t11-active-feedback`，未合入 master）：A 用户反馈（S1 到 S6）、B Agent 代写反馈（S7、S8）、C Agent 问题报告（S9 到 S12）三段都做完。验证：typecheck、governance:check 退出码 0；vitest 反馈、设置、agent、Lab 夹具、架构 324 通过；bun 测试反馈与内置 Profile 444 通过；nb-agent-ui 342；nb-site-feedback 93；合同 132；合同测试的反馈文件 158；e2e 应用 25 与官方站 50 通过（M-1、M-2 与最后几个测试提交之前跑的，之后由 dom 测试覆盖，未重跑 e2e）。
实现审查（三份：后端、官方站、前端，共 31 条）与 Spec 晋升前核对（19 条非 ok）都已处理，报告在 evidences/impl-review-*.txt 与 promotion-check.txt，处理见待确认清单；Spec 晋升草稿见 [evidences/spec-promotion-draft.md](evidences/spec-promotion-draft.md)，没有应用。

合入（2026-12-10，开发者许可合并与 push）：Work 分支并入 master 后 fast-forward 合入本地 master；Spec 已晋升（见待确认清单最后一行）；推送前的 CI 检查见下一条记录。合并前在 Work 分支上抓到一处自己的问题：`report_issue` 一行的 Lab 场景绕过 scene-kit 引 Lab 夹具，架构测试报错，已改为 scene-kit 加导出；其余失败（plugin-sdk 构建、sdk 导出面、`watch.test`、`TelemetryWizardStep`）master 上同样存在。

部署（2026-12-11，w00062 会话经开发者确认）：官方站的反馈与问题报告收件随 `nb-site:7212f9066` 上线；计划 S12 欠的隐私政策两节已补、两份条款换到 2026-12-11（24cef6de1），见[部署记录](../../../w00062-site-novels-redesign/evidences/production-deploy-2026-12-11.txt)。“先部署官方站、再发应用”的前一半已满足。

## 下一步

1. 库缺口已另开 Task 并做完（2026-12-11，分支 `feat/w00053-library-gaps`，未合入）：w00053 t12 `SettingsRow` 恢复默认开关（不做）、t13 通知的被移除回调、t14 标题栏菜单在 `closed` 之后再执行命令，w00019 t16 导出 `AgentToolStepRow`；`CollapsibleCard` 窄屏溢出是 w00063 t41（已建）。
2. 保留 Lab 草稿文件直到评审板链接核对完。
