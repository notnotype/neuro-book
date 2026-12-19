---
schema: nbook.task/v2
taskId: t09-agent-qa-failures
status: done
updated: 2026-12-19
---

# Agent 与问答的失败投影

## 目标与范围

nb-story 领域工具给 `details.code`；问答回放按 `code`、`kind` 取文案；nb-agent-ui 的工具失败文案由宿主按码提供；`problems()` 接诊断（t03 计划矩阵 M5、M11、M13）。做法与“不做”见 [plan.md](plan.md)。

合同：[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 的“失败的工具调用”，[`agent/builtin-tools.md`](../../../../../docs/specs/agent/builtin-tools.md) 的失败，[`story/qa.md`](../../../../../docs/specs/story/qa.md) 的工具结果与记录，[`story/viewer.md`](../../../../../docs/specs/story/viewer.md) 的问答页，[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) 的 `ToolCallView`。

## 当前状态

2026-12-19 完成。实现、Spec 与变更记录已写完，审查意见已处理。类型检查与单测全过；e2e 只有一条没过，在基点检出上同因失败，见“验证”。

## 审查

一轮，8 条，改了 4 条。一条是真缺陷：内核给中止后没收尾的调用写的是“结果未知”加 `aborted`，码表只看码，写成了“已取消”；现在宿主拿得到调用的状态，结果未知一律写要先核对。另外补上文件工具与内核共有的码、缺的测试，计划里“网页按码取文字”的说法改准。

不改的：

- 切到别的会话再切回来，同一条认不出的事件会再记一次诊断：合同只保证同一个打开的会话里不重复。
- `invalid-request` 说成“Agent 给的参数不合要求”：服务商退回请求时略偏，影响很小。
- 一问没有存下来时，`nbstory ask --json` 的 `notSaved.message` 仍是中文：记进“待确认”。
- Spec 里输出 77、78 排在 70 之前：编号没有重复，不为顺序挪动。

## 待确认

- 领域自己的失败码（一百多个）没有给用户的一句，工具详情里只有写给模型看的原文，英文界面里也是中文。
- 一问没有存下来时的原因（`notSaved.message`）仍是中文，归 t04。

## 验证

审查修正之后的代码（最后一次改源码 18:13，这一轮 18:15 启动），日志在 `/tmp/w31/t09/`：

- 类型检查：nb-agent-ui、nb-story、cosmos、应用包都通过。
- 单测与组件测试：nb-agent-ui 397 条加 339 条、nb-story 389 条、应用包 `src/plugins/agent` 1002 条加 148 条，全过。
- e2e：nb-story 的 `qa` 14 条全过；应用包 `agent-conversation`、`agent-subagents`、`lab-agent-ui` 132 条过、1 条没过。
- 没过的是 `agent-conversation.e2e.ts:1168`（挂载点不存在的地址）：定位 `[data-editor-group-active] [role='alert']` 命中两个元素。页面写对了“不存在”，多出来的是编辑区常驻的空提示区，由 w00061 的 `8cbea02be` 加入，已在合并基点里，本分支没改编辑器。归为原有的用例没跟上，按边界不改；停在这一行，后面的“标签能关掉”两句没有执行到。在基点 `ae3ee3c2e` 的检出上跑同一条，同一行、同样因命中这两个元素失败。

## 下一步

本 Task 没有剩下的事。失败投影的 t06 到 t12 都已完成；分支 `notnotype/w31-failure-migration` 已合并 master（`2493bb378`），等合入。合并后的整体检查：

- 类型检查：应用包、cosmos、nb-story、nb-agent-ui、dev-panel、nb-host、nb-runtime 都通过；`governance:check`、`docs:check` 通过。
- `test:affected`：本分支引入的两处已改（见 [t08](../t08-platform-failures/README.md) 的“验证”）。还没过的在基点 `ae3ee3c2e` 上同样失败：`architecture.test.ts` 的 `shelf-page.ts`，Lab 场景登记两条（24 个剧情编排组件没有场景、`WorldStatus` 的空输入），`nb-site-web` 入口块 90.52 KB 超过 90 KB，`ProvidersPage` 的协议检测（只在整批跑时）。
- e2e：`account-shelf`、`bookshelf`、`onboarding`、`projects`、`plugins` 23 条全过。各 Task 自己的 e2e 也在合并后重跑过，结果在各自的“验证”。
- 本 Task 的 e2e 合并后重跑：nb-story 的 `qa` 14 条全过；`agent-conversation`、`agent-subagents` 除已知的 `:1168` 外全过；`lab-agent-ui` 首轮连着 5 条等不到 Lab 页面就绪、按上限停下，整份重跑 91 条全过，归为负载。
- `release:smoke` 通过，见 [t08](../t08-platform-failures/README.md) 的“验证”。
