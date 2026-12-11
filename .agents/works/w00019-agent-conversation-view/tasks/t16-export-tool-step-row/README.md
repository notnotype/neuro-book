---
schema: nbook.task/v2
taskId: t16-export-tool-step-row
status: done
updated: 2026-12-11
---

# nb-agent-ui 导出单独的工具行 AgentToolStepRow

## 目标与范围

w00053 t11 的 report_issue 一行 Lab 场景借整轮来摆；nb-agent-ui 的 lab 入口导出 AgentToolStepRow，场景改用它

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-11 实现完成，已合入本地 master（未 push）：nb-agent-ui 的 `lab` 入口导出 `AgentToolStepRow` 与类型 `ToolStep`；反馈插件 `report_issue` 一行的 Lab 场景改为单独摆这一行（展开状态由场景记，不再靠定时器点开）。`AgentToolStepRow.md` 的验证入口补了这条。
验证：nb-agent-ui 与 neuro-book 的 typecheck 退出码 0；nb-agent-ui vitest 288 通过；Lab 挂载测试、架构测试与反馈、工作台 vitest 通过；governance:check、docs:check（对 master）退出码 0。没有在真实浏览器里看这几个场景的截图。

## 下一步

合入 master 需要开发者授权；合入后可用 `nbdev shot` 看 `report-issue-line` 的几个场景。

合入时补：新导出让 Lab 要求 `AgentToolStepRow` 有场景，已登记六个（`nb-agent-ui` 夹具的 `parts.scenes.ts`）。另修了 t11 的 `FeedbackWindow`、`IssuesTab` dom 测试里的偶发失败：点击辅助只让出一轮微任务，重试、放弃这类经远端调用结算的动作没结算完下一次点击就落空（master 上同一文件四次里失败三次）；辅助改为再让出一个宏任务后十次全过。
